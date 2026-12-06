import { specFor } from '../sim/creature.js';
import { randomGenome, cloneGenome, crossover, mutate } from '../sim/genome.js';
import { cladeName } from './names.js';

const MILESTONES = [1, 2, 5, 10, 15, 20, 30, 40, 50, 75, 100, 150, 200];

// The genetic algorithm. Knows nothing about physics. It hands out genomes,
// gets scores back, and breeds the next generation from the best of them.
//
// It also keeps the story: clades (lineages) are founded whenever a mutant
// clearly beats the all-time record, so you can watch a single lucky
// mutation sweep through the whole population.
export class Evolution {
  constructor({ design, env, popSize = 60, mutationRate = 0.05, evolveBody = true, seedGenome = null }) {
    this.design = design;
    this.env = env;
    this.spec = specFor(design);
    this.popSize = popSize;
    this.mutationRate = mutationRate;
    this.evolveBody = evolveBody;
    this.gen = 1;
    this.nextId = 1;
    this.nextClade = 1;
    this.clades = new Map();
    this.history = [];
    this.record = null;
    this.hallOfFame = [];
    this.events = [];
    this.milestoneIdx = 0;
    this.peakShare = new Map();

    this.population = [];
    for (let i = 0; i < popSize; i++) {
      let genome;
      if (seedGenome) {
        genome = cloneGenome(seedGenome);
        if (i > 0) mutate(genome, mutationRate, evolveBody);
      } else {
        genome = randomGenome(this.spec);
      }
      const hue = (i / popSize) * 360;
      const clade = this.newClade(null, hue, 1, seedGenome ? 'founder' : 'random');
      this.population.push({ id: this.nextId++, genome, clade: clade.id, parents: [], elite: false });
      if (seedGenome) break;
    }
    if (seedGenome) {
      // a shared-creature run: everyone descends from the one imported genome
      const c = this.population[0].clade;
      while (this.population.length < popSize) {
        const genome = cloneGenome(seedGenome);
        mutate(genome, mutationRate, evolveBody);
        this.population.push({ id: this.nextId++, genome, clade: c, parents: [], elite: false });
      }
    }
  }

  newClade(parent, hue, gen, kind) {
    const c = {
      id: this.nextClade++,
      name: cladeName(),
      hue: ((hue % 360) + 360) % 360,
      parent,
      bornGen: gen,
      kind,
    };
    this.clades.set(c.id, c);
    return c;
  }

  cladeOf(ind) {
    return this.clades.get(ind.clade);
  }

  // Called with the current population's results (same order as population).
  // Records stats + story, then replaces `population` with the next generation.
  // Returns the summary of the generation that was just evaluated.
  ingest(results) {
    const pop = this.population;
    pop.forEach((ind, i) => {
      ind.fitness = results[i].fitness;
      ind.result = results[i];
    });
    const sorted = [...pop].sort((a, b) => b.fitness - a.fitness);
    const best = sorted[0];
    const gen = this.gen;
    const events = [];

    // --- new record? maybe a new clade ---
    if (!this.record) {
      this.record = { fitness: best.fitness, gen, ind: best };
      this.hallOfFame.push(snapshot(best, gen));
    } else if (best.fitness > this.record.fitness + 1e-9) {
      const old = this.record.fitness;
      const margin = Math.max(Math.abs(old) * 0.05, 0.25);
      if (best.fitness > old + margin && !best.elite) {
        const parent = this.cladeOf(best);
        const c = this.newClade(parent.id, parent.hue + 70 + Math.random() * 150, gen, 'mutant');
        // the breakthrough individual founds the new clade
        best.clade = c.id;
        events.push({
          gen, type: 'clade', clade: c.id,
          text: `A mutant smashed the record by ${(((best.fitness - old) / Math.max(0.01, Math.abs(old))) * 100).toFixed(0)}%. Its lineage is now called ${c.name}.`,
        });
      }
      this.record = { fitness: best.fitness, gen, ind: best };
      this.hallOfFame.push(snapshot(best, gen));
    }
    while (this.milestoneIdx < MILESTONES.length && this.record.fitness >= MILESTONES[this.milestoneIdx]) {
      const m = MILESTONES[this.milestoneIdx++];
      if (this.env.goal === 'distance' && m >= 2) {
        events.push({ gen, type: 'milestone', text: `First creature to travel ${m} m.` });
      } else if (this.env.goal === 'jump' && m <= 5) {
        events.push({ gen, type: 'milestone', text: `First creature to clear ${m} m off the ground.` });
      }
    }

    // --- clade census ---
    const counts = new Map();
    for (const ind of pop) counts.set(ind.clade, (counts.get(ind.clade) || 0) + 1);
    for (const [cid, n] of counts) {
      const share = n / pop.length;
      const prevPeak = this.peakShare.get(cid) || 0;
      const c = this.clades.get(cid);
      if (share >= 0.5 && prevPeak < 0.5 && gen > 1) {
        events.push({ gen, type: 'takeover', clade: cid, text: `${c.name} now makes up ${Math.round(share * 100)}% of the population.` });
      }
      if (share > prevPeak) this.peakShare.set(cid, share);
    }
    for (const [cid, peak] of this.peakShare) {
      if (peak >= 0.3 && !counts.has(cid) && !this.clades.get(cid).extinct) {
        const c = this.clades.get(cid);
        c.extinct = gen;
        events.push({ gen, type: 'extinct', clade: cid, text: `The last ${c.name} has died out. Once ${Math.round(peak * 100)}% of the population.` });
      }
    }

    const fit = sorted.map((s) => s.fitness);
    const q = (p) => fit[Math.min(fit.length - 1, Math.floor(p * (fit.length - 1)))];
    const summary = {
      gen,
      best: fit[0],
      p10: q(0.1),
      median: q(0.5),
      p90: q(0.9),
      worst: fit[fit.length - 1],
      record: this.record.fitness,
      clades: [...counts.entries()],
      champion: snapshot(best, gen),
      population: pop.map((ind) => ({ id: ind.id, genome: ind.genome, clade: ind.clade, fitness: ind.fitness, elite: ind.elite, result: ind.result })),
      events,
    };
    this.history.push(summary);
    // Only the latest few generations keep their full population around.
    if (this.history.length > 4) delete this.history[this.history.length - 5].population;
    this.events.push(...events);

    this.population = this.breed(sorted);
    this.gen++;
    return summary;
  }

  breed(sorted) {
    const n = this.popSize;
    const next = [];
    const elites = Math.max(1, Math.round(n * 0.05));
    for (let i = 0; i < elites && i < sorted.length; i++) {
      const p = sorted[i];
      next.push({ id: this.nextId++, genome: cloneGenome(p.genome), clade: p.clade, parents: [p.id], elite: true });
    }
    const pick = () => {
      let bestInd = null;
      for (let k = 0; k < 3; k++) {
        const c = sorted[Math.floor(Math.random() * sorted.length)];
        if (!bestInd || c.fitness > bestInd.fitness) bestInd = c;
      }
      return bestInd;
    };
    while (next.length < n) {
      const a = pick();
      let genome;
      const parents = [a.id];
      if (Math.random() < 0.5) {
        const b = pick();
        genome = b === a ? cloneGenome(a.genome) : crossover(a.genome, b.genome, this.spec);
        parents.push(b.id);
      } else {
        genome = cloneGenome(a.genome);
      }
      mutate(genome, this.mutationRate, this.evolveBody);
      next.push({ id: this.nextId++, genome, clade: a.clade, parents, elite: false });
    }
    return next;
  }
}

function snapshot(ind, gen) {
  return { id: ind.id, gen, genome: ind.genome, fitness: ind.fitness, clade: ind.clade, result: ind.result };
}
