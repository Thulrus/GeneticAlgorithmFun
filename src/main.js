import Matter from 'matter-js';
import { createPhysicsWorld } from './physics/engine.js';
import { createPopulation } from './population/population.js';
import { createRenderer } from './render/renderer.js';
import { randomGenome } from './genome/genome.js';
import { nextGeneration } from './evolution/evolve.js';

const { Runner, Events } = Matter;

const POPULATION_SIZE = 40;
const RUN_DURATION_SECONDS = 10;

const canvas = document.getElementById('world');
const hud = document.getElementById('hud');
const { engine } = createPhysicsWorld();

let genomes = Array.from({ length: POPULATION_SIZE }, () => randomGenome());
let population = createPopulation(engine.world, genomes);
let generation = 1;
let genStartTimestamp = null;
let bestEver = 0;

createRenderer(engine, canvas, {
  getTrackedBodies: () => population.creatures.map((c) => c.torso),
});

Events.on(engine, 'beforeUpdate', () => {
  if (genStartTimestamp === null) {
    genStartTimestamp = engine.timing.timestamp;
  }
  const elapsedSeconds = (engine.timing.timestamp - genStartTimestamp) / 1000;

  if (elapsedSeconds >= RUN_DURATION_SECONDS) {
    endGeneration();
    return;
  }

  population.update(elapsedSeconds);
  renderTimer(RUN_DURATION_SECONDS - elapsedSeconds);
});

function endGeneration() {
  population.stop();
  const ranked = population.getFitnessRanked();
  console.table(ranked.map(({ id, distance }) => ({ id, distance })));
  bestEver = Math.max(bestEver, ranked[0].distance);
  renderResults(ranked);

  population.destroy();
  genomes = nextGeneration(
    ranked.map((r) => r.genome),
    POPULATION_SIZE,
  );
  population = createPopulation(engine.world, genomes);
  generation += 1;
  genStartTimestamp = null;
}

function renderTimer(secondsLeft) {
  hud.innerHTML = `
    <h2>Generation ${generation} running</h2>
    <div>${Math.max(0, secondsLeft).toFixed(1)}s remaining</div>
    <div>${POPULATION_SIZE} creatures</div>
    <div>Best ever: ${bestEver.toFixed(1)}</div>
  `;
}

function renderResults(ranked) {
  const top = ranked.slice(0, 8);
  hud.innerHTML = `
    <h2>Generation ${generation} complete</h2>
    <div>Best ever: ${bestEver.toFixed(1)}</div>
    <ol>
      ${top.map((r) => `<li>#${r.id}: ${r.distance.toFixed(1)}</li>`).join('')}
    </ol>
  `;
}

const runner = Runner.create();
Runner.run(runner, engine);
