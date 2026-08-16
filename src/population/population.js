import { createCreature } from '../creature/creature.js';

const SPACING = 350;
const START_X = 300;
const SPAWN_Y = 500;

// Spawns one creature per genome, spread out along x so a full population is
// visually distinct on screen (each creature also has a private collision
// group so they never physically collide with each other, see creature.js).
export function createPopulation(world, genomes) {
  const creatures = genomes.map((genome, i) =>
    createCreature(world, genome, { x: START_X + i * SPACING, y: SPAWN_Y }),
  );

  function update(elapsedSeconds) {
    for (const creature of creatures) {
      creature.update(elapsedSeconds);
    }
  }

  function stop() {
    for (const creature of creatures) {
      creature.stop();
    }
  }

  function getFitnessRanked() {
    return creatures
      .map((creature, i) => ({ id: i, distance: creature.distanceTraveled }))
      .sort((a, b) => b.distance - a.distance);
  }

  return { creatures, update, stop, getFitnessRanked };
}
