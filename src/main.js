import Matter from 'matter-js';
import { createPhysicsWorld } from './physics/engine.js';
import { createPopulation } from './population/population.js';
import { createRenderer } from './render/renderer.js';
import { randomGenome } from './genome/genome.js';

const { Runner, Events } = Matter;

const POPULATION_SIZE = 40;
const RUN_DURATION_SECONDS = 10;

const canvas = document.getElementById('world');
const hud = document.getElementById('hud');
const { engine } = createPhysicsWorld();

const genomes = Array.from({ length: POPULATION_SIZE }, () => randomGenome());
const population = createPopulation(engine.world, genomes);

createRenderer(engine, canvas, {
  getTrackedBodies: () => population.creatures.map((c) => c.torso),
});

let runComplete = false;
let runStartTimestamp = null;

Events.on(engine, 'beforeUpdate', () => {
  if (runStartTimestamp === null) {
    runStartTimestamp = engine.timing.timestamp;
  }
  const elapsedSeconds = (engine.timing.timestamp - runStartTimestamp) / 1000;

  if (!runComplete && elapsedSeconds >= RUN_DURATION_SECONDS) {
    runComplete = true;
    population.stop();
    renderResults(population.getFitnessRanked());
  }

  if (!runComplete) {
    population.update(elapsedSeconds);
    renderTimer(RUN_DURATION_SECONDS - elapsedSeconds);
  }
});

function renderTimer(secondsLeft) {
  hud.innerHTML = `
    <h2>Generation running</h2>
    <div>${Math.max(0, secondsLeft).toFixed(1)}s remaining</div>
    <div>${POPULATION_SIZE} creatures</div>
  `;
}

function renderResults(ranked) {
  console.table(ranked);
  const top = ranked.slice(0, 8);
  hud.innerHTML = `
    <h2>Run complete</h2>
    <ol>
      ${top.map((r) => `<li>#${r.id}: ${r.distance.toFixed(1)}</li>`).join('')}
    </ol>
  `;
}

const runner = Runner.create();
Runner.run(runner, engine);
