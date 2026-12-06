// Evaluation worker: runs creature simulations flat out, no rendering.
import { CreatureSim } from '../sim/creature.js';
import { makeTerrain } from '../sim/terrain.js';

let ctx = null;

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'config') {
    ctx = { design: m.design, env: m.env, terrain: makeTerrain(m.env.terrain, m.env.terrainSeed), cfg: m.cfg };
  } else if (m.type === 'eval') {
    if (!ctx || ctx.cfg !== m.cfg) { // stale job from a previous experiment: answer so the pool's bookkeeping stays straight
      self.postMessage({ type: 'results', job: m.job, cfg: m.cfg, results: [] });
      return;
    }
    const results = m.genomes.map((g) => new CreatureSim(ctx.design, g, ctx.env, ctx.terrain).runToEnd());
    self.postMessage({ type: 'results', job: m.job, cfg: m.cfg, results });
  }
};
