import Matter from 'matter-js';
import { createPhysicsWorld } from './physics/engine.js';
import { createPopulation } from './population/population.js';
import { createRenderer } from './render/renderer.js';
import { createGridView } from './render/gridView.js';
import { drawFitnessGraph } from './render/fitnessGraph.js';
import { drawLeaderboardStrip } from './render/leaderboardStrip.js';
import { renderRunning, renderResults, renderReplay, flashBanner, renderHallOfFame } from './render/hud.js';
import { renderInspector, updateInspectorStats } from './render/inspector.js';
import { randomGenome, complexityOf, diversitySignature } from './genome/genome.js';
import { serializeGenome, deserializeGenome } from './genome/serialize.js';
import { nextGeneration } from './evolution/evolve.js';
import { FITNESS_MODES, scoreOf, formatScore } from './evolution/fitness.js';

const { Engine, Events, Render } = Matter;
const FIXED_DELTA = 1000 / 60;

const POPULATION_SIZE = 40;
const RUN_DURATION_SECONDS = 10;
const REPLAY_DURATION_SECONDS = 8;
const HALL_OF_FAME_SIZE = 5;
const FAST_FORWARD_GENERATIONS = 10;
const FAST_FORWARD_STEPS_PER_FRAME = 30;
const TRAIL_MAX_POINTS = 90;
const GRID_SIZE = 12;
const GRID_REASSIGN_TICKS = 36; // re-rank cadence for top/bottom (physics ticks, so it respects pause/speed)
const GRID_AUTO_CYCLE_INTERVAL_MS = 4000;
// Anti-convergence: if fewer than this fraction of the population has a
// distinct body plan (genome.js's diversitySignature) for this many
// generations running, temporarily boost mutation to shake things loose —
// see endGeneration().
const DIVERSITY_CRISIS_THRESHOLD = 0.15;
const DIVERSITY_CRISIS_STREAK_TRIGGER = 3;
const CRISIS_MUTATION_RATE = 0.3;
const CRISIS_STRUCTURAL_MULTIPLIER = 3;

const canvas = document.getElementById('world');
const hud = document.getElementById('hud');
const genBanner = document.getElementById('genBanner');
const fitnessCanvas = document.getElementById('fitnessGraph');
const leaderStripCanvas = document.getElementById('leaderStrip');
const hallOfFameEl = document.getElementById('hallOfFame');
const inspectorEl = document.getElementById('inspector');
const fitnessPanelEl = document.getElementById('fitnessPanel');
const diversityStatEl = document.getElementById('diversityStat');
const replayBtn = document.getElementById('replayBest');
const importGenomeBtn = document.getElementById('importGenomeBtn');
const importGenomeInput = document.getElementById('importGenomeInput');
const pauseBtn = document.getElementById('pauseBtn');
const fastForwardBtn = document.getElementById('fastForwardBtn');
const speedButtons = document.querySelectorAll('#controls button[data-speed]');
const cameraButtons = document.querySelectorAll('#controls button[data-camera]');
const fitnessModeButtons = document.querySelectorAll('#controls button[data-fitness]');
const creatureGridEl = document.getElementById('creatureGrid');
const gridControlsEl = document.getElementById('gridControls');
const gridFilterButtons = document.querySelectorAll('#gridControls button[data-grid-filter]');
const gridPrevBtn = document.getElementById('gridPrev');
const gridNextBtn = document.getElementById('gridNext');
const gridPageLabel = document.getElementById('gridPageLabel');
const gridAutoCycleBtn = document.getElementById('gridAutoCycle');

const { engine, getGroundY } = createPhysicsWorld();

let genomes = Array.from({ length: POPULATION_SIZE }, () => randomGenome());
let population = createPopulation(engine.world, genomes);
let generation = 1;
let genStartTimestamp = null;

// Scoped per fitness mode: a "best ever" of 4.2 under Efficiency and 812.0
// under Distance aren't the same kind of number, so mixing them into one
// running best would be misleading the moment the user switches modes.
let fitnessMode = 'balanced';
const bestEverByMode = Object.fromEntries(FITNESS_MODES.map((m) => [m, 0]));
const bestEverGenomeByMode = Object.fromEntries(FITNESS_MODES.map((m) => [m, null]));
const hallOfFameByMode = Object.fromEntries(FITNESS_MODES.map((m) => [m, []]));
const fitnessHistory = [];
let lastBestComplexity = null; // { limbs, segments } of the previous generation's best genome, for the novelty banner
let lowDiversityStreak = 0; // consecutive generations below DIVERSITY_CRISIS_THRESHOLD
let leaderTrail = [];

// 'evolving' runs the live generational loop; 'replaying' briefly swaps in a
// single hall-of-fame creature so it can be watched on its own, then resumes
// the generation that was interrupted.
let mode = 'evolving';
let savedGenomes = null;
let replayStartTimestamp = null;

let cameraMode = 'overview'; // 'overview' | 'leader' | 'grid'
let paused = false;
let fastForwarding = false;
let fastForwardRemaining = 0;

let gridFilter = 'top'; // 'top' | 'bottom' | 'all'
let gridPage = 0;
let gridAutoCycle = false;
let gridAutoCycleTimer = null;
let gridTickCounter = 0;

let inspected = null; // creature currently shown in the inspector panel, or null

function inspectedRank() {
  const ranked = [...population.creatures].sort((a, b) => scoreOf(b, fitnessMode) - scoreOf(a, fitnessMode));
  return ranked.indexOf(inspected) + 1;
}

function setInspected(creature) {
  if (!creature || inspected === creature) return;
  if (inspected) inspected.setInspected(false);
  inspected = creature;
  inspected.setInspected(true);
  // Full rebuild only happens on selection — see updateInspectorStats for
  // the cheap per-tick refresh of just the numbers that keep changing.
  renderInspector(
    inspectorEl,
    { creature: inspected, genome: inspected.genome, rank: inspectedRank(), generation },
    { onClose: clearInspected, onExport: () => exportGenome(inspected.genome) },
  );
}

function clearInspected() {
  if (!inspected) return;
  inspected.setInspected(false);
  inspected = null;
  renderInspector(inspectorEl, null);
}

function refreshInspector() {
  if (!inspected) return;
  updateInspectorStats(inspectorEl, { creature: inspected, rank: inspectedRank() });
}

// Downloads a genome as a JSON file the user can later reload via "Import
// Genome…" — either in this session or a future one.
function exportGenome(genome) {
  const json = JSON.stringify(serializeGenome(genome), null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `creature-gen${generation}-${Date.now()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function screenToWorld(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const bounds = mainRender.bounds;
  const scaleX = (bounds.max.x - bounds.min.x) / rect.width;
  const scaleY = (bounds.max.y - bounds.min.y) / rect.height;
  return {
    x: bounds.min.x + (clientX - rect.left) * scaleX,
    y: bounds.min.y + (clientY - rect.top) * scaleY,
  };
}

const CLICK_SELECT_RADIUS = 150; // world units — generous enough for a fast click, small enough to miss empty ground

canvas.addEventListener('click', (e) => {
  if (cameraMode === 'grid' || mode === 'replaying') return;
  const { x, y } = screenToWorld(e.clientX, e.clientY);

  let nearest = null;
  let nearestDistSq = Infinity;
  for (const creature of population.creatures) {
    const dx = creature.torso.position.x - x;
    const dy = creature.torso.position.y - y;
    const distSq = dx * dx + dy * dy;
    if (distSq < nearestDistSq) {
      nearestDistSq = distSq;
      nearest = creature;
    }
  }

  if (nearest && nearestDistSq <= CLICK_SELECT_RADIUS * CLICK_SELECT_RADIUS) {
    setInspected(nearest);
  } else {
    clearInspected();
  }
});

function resizeLeaderStrip() {
  const rect = leaderStripCanvas.getBoundingClientRect();
  leaderStripCanvas.width = rect.width;
  leaderStripCanvas.height = rect.height || 22;
}
window.addEventListener('resize', resizeLeaderStrip);
resizeLeaderStrip();

let overviewPanOffset = 0; // world units, user-controlled horizontal scroll while in overview mode

const mainRender = createRenderer(engine, canvas, {
  getTrackedBodies: () => {
    if (cameraMode === 'leader') {
      const leader = population.highlightLeader(fitnessMode);
      // Track the whole creature (not just the torso) so the frame is sized
      // to its actual silhouette, limbs included, instead of zooming in on
      // a single point and clipping everything around it.
      return [leader.torso, ...leader.segments.map((s) => s.body)];
    }
    return population.creatures.map((c) => c.torso);
  },
  getPadding: () => (cameraMode === 'leader' ? 320 : 150),
  getPanOffsetX: () => (cameraMode === 'overview' ? overviewPanOffset : 0),
  getLeaderTrail: () => leaderTrail,
  getGroundY,
});

// Overview mode: mouse wheel pans the camera left/right through the
// population instead of the fixed centroid lock it used to be stuck at.
// Scaled by the camera's current on-screen world-units-per-pixel so the pan
// speed feels consistent regardless of zoom level.
canvas.addEventListener(
  'wheel',
  (e) => {
    if (cameraMode !== 'overview') return;
    e.preventDefault();
    const bounds = mainRender.bounds;
    const worldPerPixel = (bounds.max.x - bounds.min.x) / canvas.clientWidth;
    const delta = e.deltaX !== 0 ? e.deltaX : e.deltaY;
    overviewPanOffset += delta * worldPerPixel;
  },
  { passive: false },
);

const gridView = createGridView(creatureGridEl, GRID_SIZE, {
  onSelect: setInspected,
  formatLabel: (creature, rank) => `#${rank} · ${formatScore(fitnessMode, scoreOf(creature, fitnessMode))}`,
  getGroundY,
});

function totalGridPages() {
  return Math.max(1, Math.ceil(population.creatures.length / GRID_SIZE));
}

// Ranks are always computed from current standings, even in "all" mode
// (where cell *assignment* is stable by population index, not re-sorted) —
// the label should still tell you where that creature currently stands.
function computeGridEntries() {
  const ranked = [...population.creatures].sort((a, b) => scoreOf(b, fitnessMode) - scoreOf(a, fitnessMode));
  const rankOf = new Map(ranked.map((c, i) => [c, i + 1]));

  if (gridFilter === 'top') {
    return ranked.slice(0, GRID_SIZE).map((creature) => ({ creature, rank: rankOf.get(creature) }));
  }
  if (gridFilter === 'bottom') {
    return ranked
      .slice(-GRID_SIZE)
      .reverse()
      .map((creature) => ({ creature, rank: rankOf.get(creature) }));
  }
  // 'all': page through creatures in stable population order so cells don't
  // reshuffle every tick as ranks fluctuate — literally "scrolling through".
  const pages = totalGridPages();
  gridPage = ((gridPage % pages) + pages) % pages;
  const start = gridPage * GRID_SIZE;
  return population.creatures
    .slice(start, start + GRID_SIZE)
    .map((creature) => ({ creature, rank: rankOf.get(creature) }));
}

function refreshGridAssignments() {
  gridView.setAssignments(computeGridEntries());
  const pages = totalGridPages();
  const isAll = gridFilter === 'all';
  gridPageLabel.textContent = isAll ? `${gridPage + 1} / ${pages}` : '—';
  gridPrevBtn.disabled = !isAll || pages <= 1;
  gridNextBtn.disabled = !isAll || pages <= 1;
  gridAutoCycleBtn.disabled = !isAll;
}

function stopGridAutoCycle() {
  if (gridAutoCycleTimer !== null) {
    clearInterval(gridAutoCycleTimer);
    gridAutoCycleTimer = null;
  }
}

function startGridAutoCycle() {
  stopGridAutoCycle();
  gridAutoCycleTimer = setInterval(() => {
    gridPage += 1;
    refreshGridAssignments();
  }, GRID_AUTO_CYCLE_INTERVAL_MS);
}

function setCameraMode(nextMode) {
  if (cameraMode === nextMode) return;
  cameraMode = nextMode;
  cameraButtons.forEach((b) => b.classList.toggle('active', b.dataset.camera === nextMode));
  // Switching what the camera tracks is a discontinuous jump (e.g. overview's
  // wide pack shot to leader's tight single-creature shot) — snap instead of
  // easing across it like normal per-frame jitter.
  mainRender.resetCamera();

  if (nextMode === 'grid') {
    Render.stop(mainRender);
    gridControlsEl.classList.add('visible');
    // The fitness trend and hall-of-fame gallery aren't essential while
    // watching individual creatures up close, and they'd otherwise sit on
    // top of (and hide) the grid's top rows — hide them for the duration.
    fitnessPanelEl.classList.add('grid-mode-hidden');
    hallOfFameEl.classList.add('grid-mode-hidden');
    gridView.setActive(true);
    gridTickCounter = 0;
    refreshGridAssignments();
    if (gridFilter === 'all' && gridAutoCycle) startGridAutoCycle();
  } else {
    Render.run(mainRender);
    gridControlsEl.classList.remove('visible');
    fitnessPanelEl.classList.remove('grid-mode-hidden');
    hallOfFameEl.classList.remove('grid-mode-hidden');
    gridView.setActive(false);
    stopGridAutoCycle();
  }
}

gridFilterButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    gridFilter = btn.dataset.gridFilter;
    gridPage = 0;
    gridFilterButtons.forEach((b) => b.classList.toggle('active', b === btn));
    if (gridFilter === 'all' && gridAutoCycle) startGridAutoCycle();
    else stopGridAutoCycle();
    if (cameraMode === 'grid') refreshGridAssignments();
  });
});

gridPrevBtn.addEventListener('click', () => {
  gridPage -= 1;
  refreshGridAssignments();
});

gridNextBtn.addEventListener('click', () => {
  gridPage += 1;
  refreshGridAssignments();
});

gridAutoCycleBtn.addEventListener('click', () => {
  gridAutoCycle = !gridAutoCycle;
  gridAutoCycleBtn.classList.toggle('active', gridAutoCycle);
  if (gridAutoCycle && gridFilter === 'all' && cameraMode === 'grid') startGridAutoCycle();
  else stopGridAutoCycle();
});

// Speeds >= 1x run multiple fixed-size physics steps per rendered frame
// (rather than one big scaled step), so joints stay stable at 2x/4x instead
// of exploding from an oversized delta. Speeds < 1x use timeScale instead,
// which shrinks the delta and is stable in the other direction.
let baseStepsPerFrame = 1;

speedButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const speed = Number(btn.dataset.speed);
    if (speed < 1) {
      engine.timing.timeScale = speed;
      baseStepsPerFrame = 1;
    } else {
      engine.timing.timeScale = 1;
      baseStepsPerFrame = speed;
    }
    speedButtons.forEach((b) => b.classList.toggle('active', b === btn));
  });
});

cameraButtons.forEach((btn) => {
  btn.addEventListener('click', () => setCameraMode(btn.dataset.camera));
});

function setFitnessMode(nextMode) {
  if (fitnessMode === nextMode) return;
  fitnessMode = nextMode;
  fitnessModeButtons.forEach((b) => b.classList.toggle('active', b.dataset.fitness === nextMode));

  // Everything mode-scoped needs an immediate repaint, not just on next tick
  // — otherwise switching modes looks like nothing happened until the next
  // physics step.
  drawFitnessGraph(fitnessCanvas, fitnessHistory.filter((h) => h.mode === fitnessMode));
  renderHallOfFame(hallOfFameEl, hallOfFameByMode[fitnessMode], startReplay);
  if (cameraMode === 'grid') refreshGridAssignments();
  refreshInspector();
}

fitnessModeButtons.forEach((btn) => {
  btn.addEventListener('click', () => setFitnessMode(btn.dataset.fitness));
});

pauseBtn.addEventListener('click', () => {
  paused = !paused;
  pauseBtn.classList.toggle('active', paused);
  pauseBtn.textContent = paused ? 'Resume' : 'Pause';
});

replayBtn.addEventListener('click', () => startReplay());

importGenomeBtn.addEventListener('click', () => importGenomeInput.click());

importGenomeInput.addEventListener('change', async () => {
  const file = importGenomeInput.files[0];
  importGenomeInput.value = ''; // allow re-selecting the same file later
  if (!file) return;

  try {
    const json = JSON.parse(await file.text());
    const genome = deserializeGenome(json);
    startReplay({ genome });
  } catch (err) {
    flashBanner(genBanner, `Couldn't load genome: ${err.message}`, 2500);
  }
});

fastForwardBtn.addEventListener('click', () => {
  if (fastForwarding || mode === 'replaying') return;
  fastForwarding = true;
  fastForwardRemaining = FAST_FORWARD_GENERATIONS;
  fastForwardBtn.disabled = true;
  fastForwardBtn.textContent = `Fast-forwarding… (${fastForwardRemaining} left)`;
});

Events.on(engine, 'beforeUpdate', () => {
  if (paused) return;

  if (mode === 'replaying') {
    if (replayStartTimestamp === null) {
      replayStartTimestamp = engine.timing.timestamp;
    }
    const elapsedSeconds = (engine.timing.timestamp - replayStartTimestamp) / 1000;

    if (elapsedSeconds >= REPLAY_DURATION_SECONDS) {
      endReplay();
      return;
    }

    population.update(elapsedSeconds);
    trackLeaderTrail(population.creatures[0]);
    renderReplay(hud, {
      secondsLeft: REPLAY_DURATION_SECONDS - elapsedSeconds,
      distance: population.creatures[0].distanceTraveled,
      bestEver: bestEverByMode[fitnessMode],
    });
    if (cameraMode === 'grid') gridView.refreshLabels();
    refreshInspector();
    return;
  }

  if (genStartTimestamp === null) {
    genStartTimestamp = engine.timing.timestamp;
  }
  const elapsedSeconds = (engine.timing.timestamp - genStartTimestamp) / 1000;

  if (elapsedSeconds >= RUN_DURATION_SECONDS) {
    endGeneration();
    return;
  }

  population.update(elapsedSeconds);
  const leader = population.highlightLeader(fitnessMode);
  trackLeaderTrail(leader);
  if (!fastForwarding) {
    renderRunning(hud, {
      generation,
      secondsLeft: RUN_DURATION_SECONDS - elapsedSeconds,
      runDuration: RUN_DURATION_SECONDS,
      populationSize: POPULATION_SIZE,
      leaderScore: scoreOf(leader, fitnessMode),
      bestEver: bestEverByMode[fitnessMode],
      fitnessMode,
      leaderComplexity: complexityOf(leader.genome),
    });
    drawLeaderboardStrip(leaderStripCanvas, population.creatures, fitnessMode);
    refreshInspector();

    if (cameraMode === 'grid') {
      gridView.refreshLabels();
      // 'all' mode assignment is stable-by-index (no re-ranking needed); top
      // and bottom need periodic re-ranking as standings change, but not
      // every single tick or cells would swap content constantly.
      if (gridFilter !== 'all') {
        gridTickCounter += 1;
        if (gridTickCounter >= GRID_REASSIGN_TICKS) {
          gridTickCounter = 0;
          refreshGridAssignments();
        }
      }
    }
  }
});

function trackLeaderTrail(leader) {
  leaderTrail.push({ x: leader.torso.position.x, y: leader.torso.position.y });
  if (leaderTrail.length > TRAIL_MAX_POINTS) leaderTrail.shift();
}

function updateHallOfFame(genomeEntry) {
  const fame = hallOfFameByMode[genomeEntry.mode];
  fame.push(genomeEntry);
  fame.sort((a, b) => b.score - a.score);
  fame.length = Math.min(fame.length, HALL_OF_FAME_SIZE);
  if (genomeEntry.mode === fitnessMode) renderHallOfFame(hallOfFameEl, fame, startReplay);
}

function endGeneration() {
  population.stop();
  const ranked = population.getFitnessRanked(fitnessMode);

  const best = ranked[0].score;
  const avg = ranked.reduce((sum, r) => sum + r.score, 0) / ranked.length;
  fitnessHistory.push({ gen: generation, best, avg, mode: fitnessMode });
  drawFitnessGraph(fitnessCanvas, fitnessHistory.filter((h) => h.mode === fitnessMode));

  if (best > bestEverByMode[fitnessMode]) {
    bestEverByMode[fitnessMode] = best;
    bestEverGenomeByMode[fitnessMode] = ranked[0].genome;
  }
  const fame = hallOfFameByMode[fitnessMode];
  const lowestFame = fame[fame.length - 1];
  if (fame.length < HALL_OF_FAME_SIZE || best > lowestFame.score) {
    updateHallOfFame({ genome: ranked[0].genome, score: best, generation, mode: fitnessMode });
  }

  // Cheap always-on convergence readout (see genome.js's diversitySignature)
  // — this used to be purely informational; it now also feeds the diversity
  // -crisis mutation boost below, closing the loop between "we can see the
  // population converging" and "something actually pushes back."
  const distinctPlans = new Set(genomes.map(diversitySignature)).size;
  diversityStatEl.textContent = `Body plans: ${distinctPlans} distinct (of ${genomes.length})`;

  const diversityFraction = distinctPlans / genomes.length;
  if (diversityFraction < DIVERSITY_CRISIS_THRESHOLD) {
    lowDiversityStreak += 1;
  } else {
    lowDiversityStreak = 0;
  }
  const triggerCrisis = lowDiversityStreak >= DIVERSITY_CRISIS_STREAK_TRIGGER;
  if (triggerCrisis) lowDiversityStreak = 0; // reset so the boost is a one-shot kick, not a permanent state

  // Compares this generation's best body plan against the previous
  // generation's best to spot growth events — tracked every generation
  // (even fast-forwarded ones) so the comparison never skips a beat, but
  // only actually announced when the banner is visible anyway.
  const complexity = complexityOf(ranked[0].genome);
  let bannerText = `Generation ${generation} complete — breeding generation ${generation + 1}…`;
  if (lastBestComplexity) {
    if (complexity.limbs > lastBestComplexity.limbs) {
      bannerText = `🦵 New limb evolved! — ${bannerText}`;
    } else if (complexity.segments > lastBestComplexity.segments) {
      bannerText = `🦴 New joint evolved! — ${bannerText}`;
    }
  }
  lastBestComplexity = complexity;
  if (triggerCrisis) {
    bannerText = `⚠️ Diversity crashing — mutation boosted! — ${bannerText}`;
  }

  if (!fastForwarding) {
    renderResults(hud, { generation, ranked, avg, bestEver: bestEverByMode[fitnessMode], fitnessMode });
    flashBanner(genBanner, bannerText, triggerCrisis ? 2200 : 1600);
  }

  population.destroy();
  clearInspected();
  genomes = nextGeneration(
    ranked.map((r) => r.genome),
    POPULATION_SIZE,
    triggerCrisis ? { mutationRate: CRISIS_MUTATION_RATE, structuralMultiplier: CRISIS_STRUCTURAL_MULTIPLIER } : undefined,
  );
  population = createPopulation(engine.world, genomes);
  generation += 1;
  genStartTimestamp = null;
  leaderTrail = [];
  overviewPanOffset = 0;
  mainRender.resetCamera();
  if (cameraMode === 'grid') refreshGridAssignments();

  if (fastForwarding) {
    fastForwardRemaining -= 1;
    fastForwardBtn.textContent = `Fast-forwarding… (${fastForwardRemaining} left)`;
    if (fastForwardRemaining <= 0) {
      fastForwarding = false;
      fastForwardBtn.disabled = false;
      fastForwardBtn.textContent = 'Fast-forward 10 gens';
    }
  }
}

function startReplay(entry) {
  const genomeToReplay = entry ? entry.genome : bestEverGenomeByMode[fitnessMode];
  if (!genomeToReplay || mode === 'replaying') return;
  mode = 'replaying';
  savedGenomes = genomes;
  replayStartTimestamp = null;
  leaderTrail = [];

  population.stop();
  population.destroy();
  clearInspected();
  population = createPopulation(engine.world, [genomeToReplay]);
  overviewPanOffset = 0;
  mainRender.resetCamera();
  if (cameraMode === 'grid') refreshGridAssignments();

  replayBtn.textContent = 'Watching replay…';
  replayBtn.disabled = true;
}

function endReplay() {
  population.stop();
  population.destroy();
  clearInspected();

  genomes = savedGenomes;
  population = createPopulation(engine.world, genomes);
  savedGenomes = null;
  genStartTimestamp = null;
  leaderTrail = [];
  overviewPanOffset = 0;
  mainRender.resetCamera();
  mode = 'evolving';
  if (cameraMode === 'grid') refreshGridAssignments();

  replayBtn.textContent = 'Replay Best';
  replayBtn.disabled = false;
}

function loop() {
  const stepsPerFrame = fastForwarding ? FAST_FORWARD_STEPS_PER_FRAME : baseStepsPerFrame;
  for (let i = 0; i < stepsPerFrame; i++) {
    Engine.update(engine, FIXED_DELTA);
  }
  // Grid cells draw themselves (see gridView.js) rather than via Matter's
  // Render loop, so they need an explicit per-rendered-frame draw call.
  if (cameraMode === 'grid') gridView.render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
