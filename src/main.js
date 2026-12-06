import './style.css';
import { PRESETS, presetById, randomDesign, cloneDesign } from './sim/designs.js';
import { CHALLENGES, challengeById, envFor } from './sim/challenges.js';
import { makeTerrain } from './sim/terrain.js';
import { specFor } from './sim/creature.js';
import { randomGenome, genomeToJSON, genomeFromJSON } from './sim/genome.js';
import { Evolution } from './evo/evolution.js';
import { WorkerPool } from './evo/pool.js';
import { Stage } from './ui/stage.js';
import { BrainView } from './ui/brainview.js';
import { drawPoseThumb } from './ui/draw.js';
import { ProgressChart, LineageChart } from './ui/charts.js';
import { mountEditor } from './ui/editor.js';

const $ = (id) => document.getElementById(id);
const fmt = (v) => `${v.toFixed(2)} m`;

// ---------------------------------------------------------------- state
const S = {
  design: null,
  challenge: null,
  env: null,
  terrain: null,
  settings: null,
  evo: null,
  runId: 0,
  evoPaused: false,
  genTimes: [],
  progress: 0,
  watch: { mode: 'demo' },   // demo | live | pinned
  lastLoad: null,
  watchedGen: null,
  hofShown: 0,
  storyShown: 0,
  brainOpen: false,
  lockstep: false,
};

const pool = new WorkerPool();
const stage = new Stage($('stage'), { onSelect: onSelectCreature });
const brainView = new BrainView($('brain'));
const progressChart = new ProgressChart($('chart-progress'), { onPickGen: (g) => watchChampionOfGen(g) });
const lineageChart = new LineageChart($('chart-lineage'), { onPickGen: (g) => watchGenerationByNumber(g) });

// ---------------------------------------------------------------- experiments
function startExperiment({ design, challenge, settings, seedGenome = null, seedInfo = null }) {
  S.runId++;
  S.design = design;
  S.challenge = challenge;
  S.settings = settings;
  S.env = envFor(challenge, { strength: settings.strength, duration: settings.duration, headDeath: settings.headDeath });
  S.terrain = makeTerrain(S.env.terrain, S.env.terrainSeed);
  S.evo = new Evolution({
    design, env: S.env, popSize: settings.popSize, mutationRate: settings.mutationRate,
    evolveBody: settings.evolveBody, seedGenome,
  });
  S.genTimes = [];
  S.hofShown = 0;
  S.storyShown = 0;
  S.evoPaused = false;
  S.watchedGen = null;
  updatePauseButton();
  $('hof-list').innerHTML = '';
  $('story').innerHTML = '<li class="empty">Evolution is starting. Notable events will show up here.</li>';
  $('run-chip').textContent = `${design.name} · ${challenge.name}`;
  stage.setWorld(S.env, S.terrain);
  pool.configure(design, S.env);
  refreshStats();
  progressChart.update(S.evo.history, { unit: 'm' });
  lineageChart.update(S.evo.history, S.evo.clades);
  if (seedGenome) {
    S.watch = { mode: 'pinned' };
    watchSolo(seedGenome, 30, seedInfo?.title || 'Shared creature', seedInfo?.sub || '');
  } else {
    S.watch = { mode: 'live' };
    // Show generation 1 straight away (unscored) while the workers test it.
    const pop = S.evo.population;
    const entries = pop.slice(0, 40).map((ind) => ({
      design, genome: ind.genome, hue: S.evo.cladeOf(ind).hue, label: S.evo.cladeOf(ind).name,
    }));
    stage.load(entries, { mode: 'generation' });
    S.lastLoad = null;
    S.watchedGen = 1;
    setBanner('Generation 1', 'Random brains. None of them know how to move yet.');
  }
  updateLiveButton();
  evolveLoop(S.runId);
  const hash = location.hash;
  if (hash.startsWith('#s=') && !seedGenome) history.replaceState(null, '', location.pathname);
}

async function evolveLoop(runId) {
  while (runId === S.runId) {
    if (S.evoPaused || (S.lockstep && S.watch.mode === 'live' && S.evo.history.length && (S.watchedGen ?? 0) < S.evo.gen - 1)) {
      await new Promise((r) => setTimeout(r, 200));
      continue;
    }
    const t0 = performance.now();
    const results = await pool.evaluate(S.evo.population.map((i) => i.genome), (p) => { S.progress = p; });
    if (!results || runId !== S.runId) return;
    const summary = S.evo.ingest(results);
    S.genTimes.push(performance.now() - t0);
    if (S.genTimes.length > 12) S.genTimes.shift();
    onGeneration(summary);
    await new Promise((r) => setTimeout(r, 0));
  }
}

function onGeneration(summary) {
  refreshStats();
  progressChart.update(S.evo.history, { unit: 'm', markGen: S.watchedGen });
  lineageChart.update(S.evo.history, S.evo.clades, { markGen: S.watchedGen });
  renderStory();
  renderHallOfFame();
  // First results in: if we're still showing the unscored gen 1, that's fine,
  // the frame loop picks up the newest generation once it finishes.
}

function refreshStats() {
  const evo = S.evo;
  if (!evo) return;
  $('stat-gen').textContent = String(evo.gen);
  $('stat-record').textContent = evo.record ? fmt(evo.record.fitness) : '—';
  if (S.genTimes.length) {
    const avg = S.genTimes.reduce((a, b) => a + b, 0) / S.genTimes.length;
    $('stat-rate').textContent = `${Math.round(60000 / avg)} gen/min`;
  } else {
    $('stat-rate').textContent = '—';
  }
}

// ---------------------------------------------------------------- watching
function setBanner(title, sub) {
  $('watch-title').textContent = title;
  $('watch-sub').textContent = sub;
}

function recordFlags(beforeGen) {
  const flags = [];
  const prev = S.evo.history[beforeGen - 2];
  if (prev && prev.record > 0.3) flags.push({ x: prev.record, label: `Best before gen ${beforeGen}: ${prev.record.toFixed(1)} m`, color: '#ffb547' });
  const rec = S.evo.record;
  if (rec && rec.gen > beforeGen && rec.fitness > 0.3) flags.push({ x: rec.fitness, label: `Future record (gen ${rec.gen}): ${rec.fitness.toFixed(1)} m`, color: '#5ee6c8' });
  return flags;
}

function watchGeneration(summary) {
  if (!summary.population) return false;
  const pop = [...summary.population].sort((a, b) => b.fitness - a.fitness);
  const TOP = 24;
  const chosen = pop.slice(0, TOP);
  const rest = pop.slice(TOP);
  const extra = Math.min(16, rest.length);
  for (let k = 0; k < extra; k++) chosen.push(rest[Math.floor((k / extra) * rest.length)]);
  const entries = chosen.map((ind) => {
    const c = S.evo.clades.get(ind.clade);
    const mutant = c.kind === 'mutant' && c.bornGen === summary.gen && ind === pop[0];
    return { design: S.design, genome: ind.genome, hue: c.hue, label: mutant ? `★ mutant ${c.name}` : c.name, fitness: ind.fitness, solid: mutant };
  });
  stage.load(entries, { mode: 'generation', flags: recordFlags(summary.gen) });
  S.watchedGen = summary.gen;
  S.lastLoad = { kind: 'gen', summary };
  const newRecord = summary.best >= summary.record - 1e-9 && S.evo.hallOfFame.some((h) => h.gen === summary.gen);
  const ahead = S.evo.gen - 1 - summary.gen;
  setBanner(`Generation ${summary.gen}`,
    `${chosen.length} of ${pop.length} creatures shown${newRecord ? ' · sets a new record!' : ''}${ahead > 1 ? ` · evolution has already reached gen ${S.evo.gen - 1}` : ''}`);
  return true;
}

function watchGenerationByNumber(gen) {
  const s = S.evo.history[gen - 1];
  if (!s) return;
  if (s.population) {
    S.watch = { mode: 'pinned' };
    watchGeneration(s);
    updateLiveButton();
  } else {
    watchChampionOfGen(gen);
  }
}

function watchChampionOfGen(gen) {
  const s = S.evo.history[gen - 1];
  if (!s) return;
  const c = S.evo.clades.get(s.champion.clade);
  S.watch = { mode: 'pinned' };
  watchSolo(s.champion.genome, c.hue, `Gen ${gen} champion · ${c.name}`, `Scored ${fmt(s.champion.fitness)}`);
  S.watchedGen = gen;
}

function watchSolo(genome, hue, title, sub) {
  const label = title.split('·').pop().trim();
  stage.load([{ design: S.design, genome, hue, label, solid: true }], { mode: 'solo', follow: 0, flags: [] });
  S.lastLoad = { kind: 'solo', genome, hue, title, sub };
  setBanner(title, sub);
  updateLiveButton();
}

function watchRace() {
  const hof = S.evo?.hallOfFame || [];
  if (hof.length < 2) { toast('Need a few record-breakers first. Let evolution run a little longer.'); return; }
  const n = Math.min(6, hof.length);
  const picks = [];
  for (let k = 0; k < n; k++) {
    const idx = Math.round((k / (n - 1)) * (hof.length - 1));
    if (!picks.includes(hof[idx])) picks.push(hof[idx]);
  }
  const entries = picks.map((h, k) => ({
    design: S.design, genome: h.genome, hue: (200 + k * (300 / picks.length)) % 360, label: `Gen ${h.gen}`, solid: true,
  }));
  S.watch = { mode: 'pinned' };
  stage.load(entries, { mode: 'race', flags: [] });
  S.lastLoad = { kind: 'race', entries };
  setBanner('Race of champions', `Record holders from ${picks.length} points in history, racing side by side.`);
  updateLiveButton();
}

function reloadLast() {
  const L = S.lastLoad;
  if (!L) return;
  if (L.kind === 'gen') watchGeneration(L.summary);
  else if (L.kind === 'solo') watchSolo(L.genome, L.hue, L.title, L.sub);
  else if (L.kind === 'race') { stage.load(L.entries, { mode: 'race', flags: [] }); }
}

function goLive() {
  S.watch = { mode: 'live' };
  updateLiveButton();
  const latest = S.evo?.history[S.evo.history.length - 1];
  if (latest) watchGeneration(latest);
}

function updateLiveButton() {
  $('btn-live').classList.toggle('hidden', S.watch.mode !== 'pinned');
}

function onSelectCreature(i) {
  updateBrainTitle();
}

function updateBrainTitle() {
  const e = stage.entries[stage.focusIdx];
  $('brain-title').textContent = e ? `Brain · ${e.label || 'creature'}` : 'Brain';
}

// ---------------------------------------------------------------- frame loop
let lastT = performance.now();
let boardT = 0;
let toastShownFor = null;
function frame(t) {
  const dt = Math.min(0.1, (t - lastT) / 1000);
  lastT = t;
  stage.update(dt);
  stage.render();

  if (S.brainOpen) brainView.draw(stage.focusSim);
  if (S.watch.mode === 'live' && S.watchedGen === 1 && !S.lastLoad && S.evo && S.evo.gen > 3) {
    setBanner('Generation 1', `Random brains. Meanwhile, evolution has already reached gen ${S.evo.gen - 1}. Press “Newest gen” to skip ahead.`);
  }

  // replay progress bar
  const dur = S.env ? S.env.duration : 15;
  $('replay-progress').firstElementChild.style.width = `${Math.min(100, (stage.time / dur) * 100)}%`;

  boardT += dt;
  if (boardT > 0.15) {
    boardT = 0;
    renderLiveBoard();
    updateBrainTitle();
  }

  // what to show next?
  if (stage.finished && S.watch.mode !== 'demo') {
    const held = stage.wallTime - stage.finishedAt;
    if (toastShownFor !== stage.sims && S.lastLoad?.kind === 'gen') {
      toastShownFor = stage.sims;
      showResultToast(S.lastLoad.summary);
    }
    const latest = S.evo?.history[S.evo.history.length - 1];
    if (held > 2.2) {
      if (S.watch.mode === 'live') {
        let next = S.lockstep && S.lastLoad ? S.evo.history[S.watchedGen] : latest;
        if (next && !next.population) next = latest;
        if (next && next.gen !== S.watchedGen) watchGeneration(next);
        else if (latest && latest.gen !== S.watchedGen && !S.lockstep) watchGeneration(latest);
        else if (latest && held > 4) watchGeneration(latest);
        else if (!latest) setBanner('Generation 1', `Testing every creature… ${Math.round(S.progress * 100)}%`);
      } else if (S.watch.mode === 'pinned') {
        reloadLast();
      }
      hideResultToast();
    }
  } else if (stage.finished && S.watch.mode === 'demo' && stage.wallTime - stage.finishedAt > 1) {
    startDemo();
  }
  requestAnimationFrame(frame);
}

function renderLiveBoard() {
  const el = $('live-board');
  if (S.watch.mode === 'demo' || !stage.sims.length || stage.sims.length < 2) { el.innerHTML = ''; return; }
  const st = stage.standings().slice(0, 6);
  el.innerHTML = `<div class="title">${S.lastLoad?.kind === 'race' ? 'Race standings' : 'Live standings'}</div>` + st.map((s, k) => `
    <div class="row${s.sim.dead ? ' dead' : ''}">
      <span class="rank">${k + 1}</span>
      <span class="dot" style="background:hsl(${s.entry.hue},75%,62%)"></span>
      <span class="name">${escapeHtml(s.entry.label || '')}</span>
      <span class="val">${s.score.toFixed(1)}</span>
    </div>`).join('');
}

function showResultToast(summary) {
  const el = $('result-toast');
  const isRecord = S.evo.hallOfFame.some((h) => h.gen === summary.gen);
  el.innerHTML = `${isRecord ? '<div class="record">★ New record</div>' : ''}
    <div class="big">${summary.best.toFixed(2)} m</div>
    <div class="small">best of generation ${summary.gen}</div>`;
  el.classList.remove('hidden');
}
function hideResultToast() {
  $('result-toast').classList.add('hidden');
}

// ---------------------------------------------------------------- story & hall of fame
function renderStory() {
  const list = $('story');
  const evs = S.evo.events;
  if (S.storyShown === 0 && evs.length) list.innerHTML = '';
  for (let i = S.storyShown; i < evs.length; i++) {
    const e = evs[i];
    const li = document.createElement('li');
    li.className = e.type;
    const c = e.clade ? S.evo.clades.get(e.clade) : null;
    li.innerHTML = `<span class="g">gen ${e.gen}</span>${c ? `<span class="dot" style="background:hsl(${c.hue},75%,62%)"></span>` : ''}<span class="t">${escapeHtml(e.text)}</span>`;
    li.addEventListener('click', () => watchChampionOfGen(e.gen));
    list.prepend(li);
  }
  S.storyShown = evs.length;
  while (list.children.length > 150) list.lastChild.remove();
}

function renderHallOfFame() {
  const list = $('hof-list');
  const hof = S.evo.hallOfFame;
  for (let i = S.hofShown; i < hof.length; i++) {
    const h = hof[i];
    const c = S.evo.clades.get(h.clade);
    const card = document.createElement('div');
    card.className = 'hof-card';
    card.title = `Replay generation ${h.gen}'s record holder`;
    const cv = document.createElement('canvas');
    card.append(cv);
    card.insertAdjacentHTML('beforeend', `<div class="g"><span>gen ${h.gen}</span><span class="v">${h.fitness.toFixed(1)} m</span></div><div class="n" style="color:hsl(${c.hue},75%,70%)">${escapeHtml(c.name)}</div>`);
    card.addEventListener('click', () => {
      S.watch = { mode: 'pinned' };
      watchSolo(h.genome, c.hue, `Gen ${h.gen} record holder · ${c.name}`, `Scored ${fmt(h.fitness)}`);
      S.watchedGen = h.gen;
    });
    list.prepend(card);
    requestAnimationFrame(() => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const r = cv.getBoundingClientRect();
      cv.width = r.width * dpr;
      cv.height = r.height * dpr;
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawPoseThumb(ctx, S.design, h.genome, c.hue, 4, 4, r.width - 8, r.height - 8);
    });
  }
  S.hofShown = hof.length;
  while (list.children.length > 60) list.lastChild.remove();
}

// ---------------------------------------------------------------- demo (behind the setup dialog)
function startDemo() {
  const design = presetById('biped');
  const env = envFor(challengeById('sprint'), { duration: 6 });
  const terrain = makeTerrain('flat', 7);
  stage.setWorld(env, terrain);
  const spec = specFor(design);
  const entries = Array.from({ length: 10 }, (_, i) => ({
    design, genome: randomGenome(spec), hue: (i * 36) % 360, label: '', solid: i < 3,
  }));
  stage.load(entries, { mode: 'demo', ghostAlpha: 0.5 });
  setBanner('Generation 0', 'Random brains, no idea what to do.');
}

// ---------------------------------------------------------------- setup dialog
const setup = {
  designId: 'biped',
  custom: null,
  surprise: null,
  challengeId: 'upright',
};

function selectedDesign() {
  if (setup.designId === 'custom') return setup.custom;
  if (setup.designId === 'surprise') return setup.surprise;
  return presetById(setup.designId);
}

function renderSetupCards() {
  const wrap = $('design-cards');
  wrap.innerHTML = '';
  const add = (id, design, title, desc, special = false) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `pick${setup.designId === id ? ' on' : ''}${special ? ' special' : ''}`;
    const cv = document.createElement('canvas');
    b.append(cv);
    b.insertAdjacentHTML('beforeend', `<div class="t">${escapeHtml(title)}</div><div class="d">${escapeHtml(desc)}</div>`);
    b.addEventListener('click', () => {
      if (id === 'build') { openEditor(); return; }
      if (id === 'surprise' && setup.designId === 'surprise') setup.surprise = randomDesign();
      setup.designId = id;
      renderSetupCards();
    });
    wrap.append(b);
    requestAnimationFrame(() => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const r = cv.getBoundingClientRect();
      cv.width = r.width * dpr; cv.height = r.height * dpr;
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (design) drawPoseThumb(ctx, design, null, id === 'surprise' ? 290 : 30 + PRESETS.findIndex((p) => p.id === id) * 47, 6, 6, r.width - 12, r.height - 12);
      else {
        ctx.strokeStyle = '#5ee6c8'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        const cx = r.width / 2; const cy = r.height / 2;
        ctx.beginPath(); ctx.moveTo(cx - 14, cy); ctx.lineTo(cx + 14, cy); ctx.moveTo(cx, cy - 14); ctx.lineTo(cx, cy + 14); ctx.stroke();
      }
    });
  };
  for (const p of PRESETS) add(p.id, p, p.name, p.blurb);
  if (!setup.surprise) setup.surprise = randomDesign();
  add('surprise', setup.surprise, 'Surprise me', setup.designId === 'surprise' ? 'Click again to reroll.' : 'A randomly assembled beast.', true);
  if (setup.custom) add('custom', setup.custom, setup.custom.name || 'Your creature', 'Your own design.', true);
  add('build', null, 'Build your own', 'Draw a skeleton in the editor.', true);

  const d = selectedDesign();
  $('setup-summary').innerHTML = `<b>${escapeHtml(d?.name || '')}</b> attempting <b>${escapeHtml(challengeById(setup.challengeId).name)}</b>`;

  const cw = $('challenge-cards');
  cw.innerHTML = '';
  for (const c of CHALLENGES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `pick${setup.challengeId === c.id ? ' on' : ''}`;
    b.innerHTML = `<div class="ic">${c.icon}</div><div class="t">${escapeHtml(c.name)}</div><div class="d">${escapeHtml(c.blurb)}</div>`;
    b.addEventListener('click', () => {
      setup.challengeId = c.id;
      const env = envFor(c);
      $('s-dur').value = env.duration;
      $('s-head').checked = env.headDeath;
      syncOutputs();
      renderSetupCards();
    });
    cw.append(b);
  }
}

function syncOutputs() {
  $('o-pop').textContent = $('s-pop').value;
  $('o-mut').textContent = `${Math.round($('s-mut').value * 100)}%`;
  $('o-str').textContent = `${(+$('s-str').value).toFixed(1)}×`;
  $('o-dur').textContent = `${$('s-dur').value} s`;
}
for (const id of ['s-pop', 's-mut', 's-str', 's-dur']) $(id).addEventListener('input', syncOutputs);

function openSetup() {
  if (!S.evo) {
    const env = envFor(challengeById(setup.challengeId));
    $('s-dur').value = env.duration;
    $('s-head').checked = env.headDeath;
  }
  renderSetupCards();
  syncOutputs();
  $('setup-cancel').classList.toggle('hidden', !S.evo);
  $('setup').showModal();
}

$('setup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const design = selectedDesign();
  $('setup').close();
  startExperiment({
    design: cloneDesign(design),
    challenge: challengeById(setup.challengeId),
    settings: readSettings(),
  });
});
$('setup-cancel').addEventListener('click', () => $('setup').close());
$('setup').addEventListener('cancel', (e) => { if (!S.evo) e.preventDefault(); });

function readSettings() {
  return {
    popSize: +$('s-pop').value,
    mutationRate: +$('s-mut').value,
    strength: +$('s-str').value,
    duration: +$('s-dur').value,
    evolveBody: $('s-body').checked,
    headDeath: $('s-head').checked,
  };
}

let editorHandle = null;
function openEditor() {
  const dlg = $('editor-dialog');
  const start = setup.custom || cloneDesign(selectedDesign() || presetById('biped'));
  dlg.showModal();
  editorHandle = mountEditor($('editor-host'), start, {
    onDone(design) {
      setup.custom = design;
      setup.designId = 'custom';
      closeEditor();
      renderSetupCards();
    },
    onCancel() { closeEditor(); },
  });
}
function closeEditor() {
  editorHandle?.destroy();
  editorHandle = null;
  $('editor-dialog').close();
}
$('editor-dialog').addEventListener('cancel', (e) => { e.preventDefault(); closeEditor(); });

// ---------------------------------------------------------------- controls
$('btn-new').addEventListener('click', openSetup);
$('btn-about').addEventListener('click', () => $('about').showModal());
$('about-close').addEventListener('click', () => $('about').close());
$('about').addEventListener('click', (e) => { if (e.target === $('about')) $('about').close(); });
$('btn-live').addEventListener('click', goLive);
$('btn-skip').addEventListener('click', () => {
  if (!S.evo?.history.length) return;
  goLive();
});
$('btn-race').addEventListener('click', watchRace);
$('btn-step').addEventListener('click', () => {
  S.lockstep = !S.lockstep;
  $('btn-step').classList.toggle('on', S.lockstep);
  toast(S.lockstep ? 'Every gen: evolution now waits for each replay, so you can watch it learn step by step.' : 'Full speed: evolution races ahead and you watch the newest generation.');
});
$('btn-brain').addEventListener('click', () => toggleBrain());
$('brain-close').addEventListener('click', () => toggleBrain(false));
function toggleBrain(on = !S.brainOpen) {
  S.brainOpen = on;
  $('brain-panel').classList.toggle('hidden', !on);
  $('btn-brain').classList.toggle('on', on);
  updateBrainTitle();
}
$('btn-play').addEventListener('click', togglePlay);
function togglePlay() {
  stage.paused = !stage.paused;
  $('btn-play').textContent = stage.paused ? '▶' : '❚❚';
}
for (const b of $('speed-seg').querySelectorAll('button')) {
  b.addEventListener('click', () => {
    stage.speed = +b.dataset.speed;
    for (const o of $('speed-seg').querySelectorAll('button')) o.classList.toggle('on', o === b);
  });
}
$('btn-evo-pause').addEventListener('click', () => {
  S.evoPaused = !S.evoPaused;
  updatePauseButton();
});
function updatePauseButton() {
  $('btn-evo-pause').textContent = S.evoPaused ? '▶ Resume evolution' : '❚❚ Pause evolution';
}
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, dialog') || document.querySelector('dialog[open]')) return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  if (e.key === 'b') toggleBrain();
  if (e.key === 'r') watchRace();
  if (e.key === 'l') goLive();
});

// ---------------------------------------------------------------- sharing
async function encodeShare(obj) {
  const json = new TextEncoder().encode(JSON.stringify(obj));
  let bytes = json;
  let tag = 'j';
  if (typeof CompressionStream !== 'undefined') {
    const cs = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    bytes = new Uint8Array(await new Response(cs).arrayBuffer());
    tag = 'z';
  }
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return tag + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function decodeShare(str) {
  const tag = str[0];
  const b64 = str.slice(1).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  let bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (tag === 'z') {
    const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    bytes = new Uint8Array(await new Response(ds).arrayBuffer());
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

$('btn-share').addEventListener('click', async () => {
  const rec = S.evo?.record;
  if (!rec) { toast('Nothing to share yet. Wait for the first generation.'); return; }
  const c = S.evo.clades.get(rec.ind.clade);
  const payload = {
    v: 1, d: S.design, c: S.challenge.id, s: S.settings, g: genomeToJSON(rec.ind.genome),
    f: rec.fitness, n: c.name, gen: rec.gen,
  };
  const url = `${location.origin}${location.pathname}#s=${await encodeShare(payload)}`;
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied. Anyone who opens it can watch this champion and keep evolving it.');
  } catch {
    prompt('Copy this link:', url);
  }
});

async function tryLoadShared() {
  if (!location.hash.startsWith('#s=')) return false;
  try {
    const p = await decodeShare(location.hash.slice(3));
    const genome = genomeFromJSON(p.g);
    const challenge = challengeById(p.c);
    startExperiment({
      design: p.d, challenge, settings: { ...readSettings(), ...p.s }, seedGenome: genome,
      seedInfo: { title: `Shared creature · ${p.n}`, sub: `Gen ${p.gen} champion on ${challenge.name}, scored ${fmt(p.f)}. Its descendants are evolving now.` },
    });
    return true;
  } catch (err) {
    console.warn('bad share link', err);
    toast('That share link looks broken. Starting fresh.');
    return false;
  }
}

// ---------------------------------------------------------------- misc
let toastTimer = 0;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3800);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------------------------------------------------------------- boot
(async () => {
  startDemo();
  requestAnimationFrame(frame);
  if (!(await tryLoadShared())) openSetup();
})();
