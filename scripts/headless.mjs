// Headless evolution run for tuning: node scripts/headless.mjs <design> <challenge> <gens> <pop>
import { presetById } from '../src/sim/designs.js';
import { challengeById, envFor } from '../src/sim/challenges.js';
import { makeTerrain } from '../src/sim/terrain.js';
import { CreatureSim } from '../src/sim/creature.js';
import { Evolution } from '../src/evo/evolution.js';

const [designId = 'biped', chId = 'sprint', gens = '30', pop = '60', rate = '0.05'] = process.argv.slice(2);
const design = presetById(designId);
const env = envFor(challengeById(chId));
const terrain = makeTerrain(env.terrain, env.terrainSeed);
const evo = new Evolution({ design, env, popSize: +pop, mutationRate: +rate });
const t0 = performance.now();
for (let g = 0; g < +gens; g++) {
  const results = evo.population.map((ind) => new CreatureSim(design, ind.genome, env, terrain).runToEnd());
  const s = evo.ingest(results);
  const dead = results.filter((r) => r.deathCause === 'glitch').length;
  if (g % 5 === 0 || g === +gens - 1) console.log(`gen ${s.gen} best ${s.best.toFixed(2)} med ${s.median.toFixed(2)} glitch ${dead} clades ${s.clades.length}  t=${((performance.now()-t0)/1000).toFixed(1)}s`);
  for (const e of s.events) console.log('   *', e.text);
}
// determinism check
const champ = evo.record.ind;
const again = new CreatureSim(design, champ.genome, env, terrain).runToEnd();
console.log('determinism', champ.fitness, again.fitness, champ.fitness === again.fitness);
