import { BRAIN_INPUTS, BRAIN_HIDDEN, BRAIN_OUTPUTS } from '../genome/genome.js';

// Splits a flat weight vector into its named layers. Shared by createBrain
// (to run the net) and the inspector panel (to draw it), so the offset math
// for this layout only lives in one place.
export function splitWeights(weights) {
  let offset = 0;
  const w1 = weights.subarray(offset, (offset += BRAIN_INPUTS * BRAIN_HIDDEN));
  const b1 = weights.subarray(offset, (offset += BRAIN_HIDDEN));
  const w2 = weights.subarray(offset, (offset += BRAIN_HIDDEN * BRAIN_OUTPUTS));
  const b2 = weights.subarray(offset, (offset += BRAIN_OUTPUTS));
  return { w1, b1, w2, b2 };
}

// Tiny hand-rolled feedforward net: inputs -> tanh(hidden) -> tanh(output).
export function createBrain(weights) {
  const { w1, b1, w2, b2 } = splitWeights(weights);
  const hidden = new Float32Array(BRAIN_HIDDEN);

  return function step(inputs) {
    for (let h = 0; h < BRAIN_HIDDEN; h++) {
      let sum = b1[h];
      for (let i = 0; i < BRAIN_INPUTS; i++) {
        sum += inputs[i] * w1[h * BRAIN_INPUTS + i];
      }
      hidden[h] = Math.tanh(sum);
    }

    let out = b2[0];
    for (let h = 0; h < BRAIN_HIDDEN; h++) {
      out += hidden[h] * w2[h];
    }
    return Math.tanh(out);
  };
}
