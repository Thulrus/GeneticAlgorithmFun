import { crossover, mutate } from '../genome/genome.js';

const ELITE_FRACTION = 0.2;

function pickElite(elites) {
  return elites[Math.floor(Math.random() * elites.length)];
}

// Takes fitness-ranked genomes (best first) and produces the next
// generation: the single best genome survives unmutated (elitism), the rest
// are bred from random pairs of elites via crossover + mutation.
export function nextGeneration(rankedGenomes, populationSize) {
  const eliteCount = Math.max(2, Math.round(rankedGenomes.length * ELITE_FRACTION));
  const elites = rankedGenomes.slice(0, eliteCount);

  const genomes = [elites[0]];
  while (genomes.length < populationSize) {
    const parentA = pickElite(elites);
    const parentB = pickElite(elites);
    genomes.push(mutate(crossover(parentA, parentB)));
  }

  return genomes;
}
