// A tiny feed-forward neural network: inputs -> hidden (tanh) -> outputs (tanh).
// Weights live flat in a Float32Array so they're cheap to copy, mutate, and
// post between threads. Biases are folded in via a constant-1 input and a
// constant-1 hidden unit.

export function brainSize(nIn, nHidden, nOut) {
  return (nIn + 1) * nHidden + (nHidden + 1) * nOut;
}

export class Brain {
  constructor(weights, nIn, nHidden, nOut) {
    this.w = weights;
    this.nIn = nIn;
    this.nHidden = nHidden;
    this.nOut = nOut;
    this.inputs = new Float64Array(nIn);
    this.hidden = new Float64Array(nHidden);
    this.outputs = new Float64Array(nOut);
  }

  run() {
    const { w, nIn, nHidden, nOut, inputs, hidden, outputs } = this;
    let k = 0;
    for (let h = 0; h < nHidden; h++) {
      let s = 0;
      for (let i = 0; i < nIn; i++) s += inputs[i] * w[k++];
      s += w[k++];
      hidden[h] = Math.tanh(s);
    }
    for (let o = 0; o < nOut; o++) {
      let s = 0;
      for (let h = 0; h < nHidden; h++) s += hidden[h] * w[k++];
      s += w[k++];
      outputs[o] = Math.tanh(s);
    }
    return outputs;
  }
}
