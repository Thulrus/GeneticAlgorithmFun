import Matter from 'matter-js';
import { createCreature } from '../creature/creature.js';
import { scoreOf } from '../evolution/fitness.js';

const { World } = Matter;

const SPACING = 180;
const START_X = 250;
const SPAWN_Y = 500;

// Spawns one creature per genome, spread out along x so a full population is
// visually distinct on screen (each creature also has a private collision
// group so they never physically collide with each other, see creature.js).
export function createPopulation(world, genomes) {
  const creatures = genomes.map((genome, i) => {
    const creature = createCreature(world, genome, { x: START_X + i * SPACING, y: SPAWN_Y });
    // Stashed for the click-to-inspect panel and genome export, which both
    // need to get from "a creature on screen" back to its genome.
    creature.genome = genome;
    return creature;
  });

  function update(elapsedSeconds) {
    for (const creature of creatures) {
      creature.update(elapsedSeconds);
    }
  }

  // Recolors whichever creature is currently in the lead (under the active
  // fitness mode) so progress reads at a glance instead of requiring the HUD
  // numbers to be parsed.
  function highlightLeader(mode = 'distance') {
    let leader = creatures[0];
    for (const creature of creatures) {
      if (scoreOf(creature, mode) > scoreOf(leader, mode)) leader = creature;
    }
    for (const creature of creatures) {
      creature.setLeader(creature === leader);
    }
    return leader;
  }

  function stop() {
    for (const creature of creatures) {
      creature.stop();
    }
  }

  // Removes every body/constraint this population added to the world, so the
  // next generation can spawn into a clean world (ground stays).
  function destroy() {
    for (const creature of creatures) {
      World.remove(
        world,
        [creature.torso, ...creature.segments.map((s) => s.body), ...creature.segments.map((s) => s.hip)],
      );
    }
  }

  function getFitnessRanked(mode = 'distance') {
    return creatures
      .map((creature, i) => ({
        id: i,
        genome: genomes[i],
        distance: creature.distanceTraveled,
        score: scoreOf(creature, mode),
      }))
      .sort((a, b) => b.score - a.score);
  }

  return { creatures, update, stop, destroy, getFitnessRanked, highlightLeader };
}
