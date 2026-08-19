import { crossover, mutate, randomGenome, diversitySignature } from '../genome/genome.js';

const ELITE_FRACTION = 0.2;
// How much the elite pool can grow beyond the plain fitness cutoff to make
// room for niche protection below.
const NICHE_ELITE_MULTIPLIER = 1.5;
// Constant trickle of entirely fresh topologies every generation, regardless
// of how converged the population currently is — not just a crisis response.
const IMMIGRANT_FRACTION = 0.1;

function pickElite(elites) {
  return elites[Math.floor(Math.random() * elites.length)];
}

// Takes fitness-ranked genomes (best first) and produces the next
// generation: the single best genome survives unmutated (elitism), a slice
// of the population is fresh random genomes (see IMMIGRANT_FRACTION), and
// the rest are bred from random pairs of elites via crossover + mutation.
// `mutationRate`/`structuralMultiplier` pass straight through to mutate() —
// see main.js's diversity-crisis response, which temporarily boosts these.
export function nextGeneration(rankedGenomes, populationSize, { mutationRate = 0.15, structuralMultiplier = 1 } = {}) {
  const eliteCount = Math.max(2, Math.round(rankedGenomes.length * ELITE_FRACTION));
  const baseElites = rankedGenomes.slice(0, eliteCount);

  // Niche protection: a flat fitness cutoff lets one dominant body plan crowd
  // every other shape out of the mating pool before it's had a chance to be
  // refined. Guarantee the best individual of every distinct diversitySignature
  // (see genome.js) a spot among the elites too, up to a capped extra budget.
  const seenSignatures = new Set(baseElites.map((genome) => diversitySignature(genome)));
  const elites = [...baseElites];
  const nicheCap = Math.round(eliteCount * NICHE_ELITE_MULTIPLIER);
  for (const genome of rankedGenomes.slice(eliteCount)) {
    if (elites.length >= nicheCap) break;
    const signature = diversitySignature(genome);
    if (!seenSignatures.has(signature)) {
      seenSignatures.add(signature);
      elites.push(genome);
    }
  }

  const immigrantCount = Math.round(populationSize * IMMIGRANT_FRACTION);
  const genomes = [elites[0]];
  for (let i = 0; i < immigrantCount && genomes.length < populationSize; i++) {
    genomes.push(randomGenome());
  }
  while (genomes.length < populationSize) {
    const parentA = pickElite(elites);
    const parentB = pickElite(elites);
    genomes.push(mutate(crossover(parentA, parentB), mutationRate, structuralMultiplier));
  }

  return genomes;
}
