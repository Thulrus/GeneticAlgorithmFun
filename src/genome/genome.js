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
