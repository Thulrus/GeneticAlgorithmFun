// A challenge is an environment + a definition of "good".
// Evolution doesn't know the rules. It only ever sees the final score.

export const CHALLENGES = [
  {
    id: 'sprint', name: 'Sprint', icon: '→',
    blurb: 'Get as far to the right as possible in 15 seconds. Any method counts.',
    env: { terrain: 'flat', goal: 'distance' },
  },
  {
    id: 'upright', name: 'No Faceplants', icon: '☺',
    blurb: 'Same race, but touching the ground with your head ends your run.',
    env: { terrain: 'flat', goal: 'distance', headDeath: true },
  },
  {
    id: 'hills', name: 'Rolling Hills', icon: '∿',
    blurb: 'The ground starts to undulate, and it gets worse the further you go.',
    env: { terrain: 'hills', goal: 'distance' },
  },
  {
    id: 'stairs', name: 'Staircase', icon: '⌐',
    blurb: 'An endless staircase. The steps keep getting taller.',
    env: { terrain: 'steps', goal: 'distance', duration: 20 },
  },
  {
    id: 'hurdles', name: 'Hurdles', icon: '⊓',
    blurb: 'Bumps every few meters, each one taller than the last.',
    env: { terrain: 'hurdles', goal: 'distance', duration: 20 },
  },
  {
    id: 'moon', name: 'Moon Sprint', icon: '☾',
    blurb: 'One-sixth gravity. Walking is overrated up here.',
    env: { terrain: 'flat', goal: 'distance', gravity: 1.62 },
  },
  {
    id: 'ice', name: 'Ice Rink', icon: '❄',
    blurb: 'Almost no friction. Good luck pushing off anything.',
    env: { terrain: 'flat', goal: 'distance', friction: 0.06 },
  },
  {
    id: 'jump', name: 'High Jump', icon: '↑',
    blurb: 'Score = the highest your entire body gets off the ground.',
    env: { terrain: 'flat', goal: 'jump', duration: 10 },
  },
];

export const ENV_DEFAULTS = {
  terrain: 'flat',
  goal: 'distance',
  gravity: 9.8,
  friction: 0.9,
  duration: 15,
  headDeath: false,
  strength: 1,
  terrainSeed: 7,
};

export function challengeById(id) {
  return CHALLENGES.find((c) => c.id === id) || CHALLENGES[0];
}

export function envFor(challenge, overrides = {}) {
  return { ...ENV_DEFAULTS, ...challenge.env, ...overrides };
}

export function fitnessUnit(env) {
  return 'm';
}
