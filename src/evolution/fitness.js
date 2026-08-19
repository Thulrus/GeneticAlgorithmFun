// Pluggable fitness scoring: one place that turns "a creature's tracked
// stats" into "the number selection/ranking actually cares about," so every
// consumer (leader highlight, leaderboard strip, grid labels, generation
// selection, HUD) stays in agreement about who's winning and why.
export const FITNESS_MODES = ['balanced', 'distance', 'efficiency', 'height'];

export const FITNESS_LABELS = {
  balanced: 'Balanced',
  distance: 'Distance',
  efficiency: 'Efficiency',
  height: 'Height',
};

// Formats a raw score for display, since the modes live on very different
// numeric scales (world units vs. a small distance/energy ratio).
export function formatScore(mode, value) {
  return mode === 'efficiency' ? value.toFixed(2) : value.toFixed(1);
}

// Torso tilt below this reads as ordinary gait sway and isn't penalized;
// at/beyond this it reads as a wipeout. Shares its upper bound with
// creature.js's MAX_TORSO_ANGLE so "extreme tilt" means the same thing to a
// segment's senses as it does to the score judging the result.
const CALM_TILT = Math.PI / 6; // ~30 degrees
const WIPEOUT_TILT = Math.PI / 2; // ~90 degrees

// Single-axis terms live on very different scales (a several-hundred-unit
// distance vs. a small efficiency ratio), so they're weighted rather than
// summed raw — WEIGHT_EFFICIENCY is a first-pass tuning constant, adjusted
// against actual observed values rather than derived analytically.
const WEIGHT_DISTANCE = 1.0;
const WEIGHT_EFFICIENCY = 50.0;
const WEIGHT_STABILITY = 0.4;

function balancedScore(creature) {
  const distanceTerm = creature.distanceTraveled;
  const efficiencyTerm = creature.distanceTraveled / Math.max(1, creature.energyUsed);
  const tiltRatio = (creature.maxTiltAngle - CALM_TILT) / (WIPEOUT_TILT - CALM_TILT);
  const stabilityPenalty = Math.max(0, Math.min(1, tiltRatio));
  // Penalty scales with distance traveled (floored at 1) so a fast-but-
  // unstable gait loses more than a slow-but-unstable one, while a creature
  // that fell over after barely moving isn't double-punished — its near-zero
  // distance term already reflects that failure.
  return (
    WEIGHT_DISTANCE * distanceTerm +
    WEIGHT_EFFICIENCY * efficiencyTerm -
    WEIGHT_STABILITY * stabilityPenalty * Math.max(1, distanceTerm)
  );
}

export function scoreOf(creature, mode) {
  switch (mode) {
    case 'balanced':
      return balancedScore(creature);
    case 'efficiency':
      // Distance per unit of torque spent — rewards efficient gaits over
      // flailing ones that cover the same ground. Floored denominator so a
      // creature that barely moved (and barely tried) doesn't get an
      // artificially huge ratio from near-zero energy use.
      return creature.distanceTraveled / Math.max(1, creature.energyUsed);
    case 'height':
      return creature.peakHeight;
    case 'distance':
    default:
      return creature.distanceTraveled;
  }
}
