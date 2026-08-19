// Pluggable fitness scoring: one place that turns "a creature's tracked
// stats" into "the number selection/ranking actually cares about," so every
// consumer (leader highlight, leaderboard strip, grid labels, generation
// selection, HUD) stays in agreement about who's winning and why.
export const FITNESS_MODES = ['distance', 'efficiency', 'height'];

export const FITNESS_LABELS = {
  distance: 'Distance',
  efficiency: 'Efficiency',
  height: 'Height',
};

// Formats a raw score for display, since the three modes live on very
// different numeric scales (world units vs. a small distance/energy ratio).
export function formatScore(mode, value) {
  return mode === 'efficiency' ? value.toFixed(2) : value.toFixed(1);
}

export function scoreOf(creature, mode) {
  switch (mode) {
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
