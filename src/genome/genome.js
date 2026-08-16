// Genome format:
// {
//   body: { legs: [ { width, height, angleOffset } ... ] },
//   brain: { legWeights: [ Float32Array(INPUTS*HIDDEN + HIDDEN + HIDDEN*OUTPUTS + OUTPUTS) ... ] }
// }
// One brain per leg: inputs [jointAngle, sin(phase), cos(phase)] -> HIDDEN (tanh) -> torque (tanh).

export const BRAIN_INPUTS = 3;
export const BRAIN_HIDDEN = 2;
export const BRAIN_OUTPUTS = 1;
export const BRAIN_WEIGHT_COUNT =
  BRAIN_INPUTS * BRAIN_HIDDEN + BRAIN_HIDDEN + BRAIN_HIDDEN * BRAIN_OUTPUTS + BRAIN_OUTPUTS;

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function randomLegWeights() {
  const weights = new Float32Array(BRAIN_WEIGHT_COUNT);
  for (let i = 0; i < weights.length; i++) {
    weights[i] = randRange(-1, 1);
  }
  return weights;
}

export function randomGenome() {
  const legCount = Math.floor(randRange(2, 7)); // 2-6 legs
  const legs = [];
  const legWeights = [];

  for (let i = 0; i < legCount; i++) {
    legs.push({
      width: randRange(12, 28),
      height: randRange(50, 120),
      angleOffset: randRange(-0.9, 0.9), // radians, spread around torso attachment
    });
    legWeights.push(randomLegWeights());
  }

  return {
    body: { legs },
    brain: { legWeights },
  };
}

const LEG_BOUNDS = {
  width: [12, 28],
  height: [50, 120],
  angleOffset: [-0.9, 0.9],
};

// Uniform crossover: leg count comes from a random parent, and each leg slot
// (body params + brain weights together, so a leg's brain always matches its
// own body) is inherited from one parent or the other.
export function crossover(genomeA, genomeB) {
  const legsA = genomeA.body.legs;
  const legsB = genomeB.body.legs;
  const legCount = Math.random() < 0.5 ? legsA.length : legsB.length;

  const legs = [];
  const legWeights = [];
  for (let i = 0; i < legCount; i++) {
    const fromA = legsA[i] && (!legsB[i] || Math.random() < 0.5);
    const sourceLegs = fromA ? legsA : legsB;
    const sourceWeights = fromA ? genomeA.brain.legWeights : genomeB.brain.legWeights;
    const idx = sourceLegs[i] ? i : sourceLegs.length - 1;
    legs.push({ ...sourceLegs[idx] });
    legWeights.push(sourceWeights[idx].slice());
  }

  return { body: { legs }, brain: { legWeights } };
}

function clamp(value, [min, max]) {
  return Math.min(max, Math.max(min, value));
}

// Small gaussian perturbations to body and brain params. `rate` is the
// per-gene probability of being perturbed at all.
export function mutate(genome, rate = 0.15) {
  const legs = genome.body.legs.map((leg) => {
    const mutated = { ...leg };
    for (const key of ['width', 'height', 'angleOffset']) {
      if (Math.random() < rate) {
        const span = LEG_BOUNDS[key][1] - LEG_BOUNDS[key][0];
        mutated[key] = clamp(leg[key] + gaussian() * span * 0.15, LEG_BOUNDS[key]);
      }
    }
    return mutated;
  });

  const legWeights = genome.brain.legWeights.map((weights) => {
    const mutated = weights.slice();
    for (let i = 0; i < mutated.length; i++) {
      if (Math.random() < rate) {
        mutated[i] = clamp(mutated[i] + gaussian() * 0.4, [-1, 1]);
      }
    }
    return mutated;
  });

  return { body: { legs }, brain: { legWeights } };
}

// Box-Muller transform for gaussian-distributed mutation steps.
function gaussian() {
  const u = 1 - Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
