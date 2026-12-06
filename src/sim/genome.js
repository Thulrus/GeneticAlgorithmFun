import { brainSize } from './brain.js';
import { gaussian } from './rng.js';

// A genome is everything that gets inherited:
//   brain — every weight of the creature's neural network
//   freq  — how fast its internal clock ticks (Hz)
//   morph — per-node nudges to the skeleton (only used if body evolution is on)

export function randomGenome(spec, rand = Math.random) {
  const { nIn, nHidden, nOut, nNodes } = spec;
  const brain = new Float32Array(brainSize(nIn, nHidden, nOut));
  let k = 0;
  const s1 = 1.6 / Math.sqrt(nIn + 1);
  const s2 = 1.8 / Math.sqrt(nHidden + 1);
  for (let h = 0; h < nHidden; h++) for (let i = 0; i <= nIn; i++) brain[k++] = gaussian(rand) * s1 * (i < 2 ? 2.2 : 1);
  for (let o = 0; o < nOut; o++) for (let h = 0; h <= nHidden; h++) brain[k++] = gaussian(rand) * s2;
  return {
    brain,
    freq: 0.5 + rand() * 1.5,
    morph: new Float32Array(nNodes * 2),
  };
}

export function cloneGenome(g) {
  return { brain: g.brain.slice(), freq: g.freq, morph: g.morph.slice() };
}

// Crossover swaps whole neurons (a hidden unit's incoming weights, or an
// output unit's incoming weights) rather than individual numbers, so useful
// little circuits tend to survive the trip intact.
export function crossover(a, b, spec, rand = Math.random) {
  const { nIn, nHidden, nOut, nNodes } = spec;
  const brain = new Float32Array(a.brain.length);
  let k = 0;
  for (let h = 0; h < nHidden; h++) {
    const src = rand() < 0.5 ? a.brain : b.brain;
    for (let i = 0; i <= nIn; i++, k++) brain[k] = src[k];
  }
  for (let o = 0; o < nOut; o++) {
    const src = rand() < 0.5 ? a.brain : b.brain;
    for (let h = 0; h <= nHidden; h++, k++) brain[k] = src[k];
  }
  const morph = new Float32Array(nNodes * 2);
  for (let n = 0; n < nNodes; n++) {
    const src = rand() < 0.5 ? a.morph : b.morph;
    morph[n * 2] = src[n * 2];
    morph[n * 2 + 1] = src[n * 2 + 1];
  }
  return { brain, freq: rand() < 0.5 ? a.freq : b.freq, morph };
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// rate: chance each gene gets nudged. Returns how many genes changed.
export function mutate(g, rate, evolveBody, rand = Math.random) {
  let changed = 0;
  const w = g.brain;
  for (let i = 0; i < w.length; i++) {
    if (rand() < rate) {
      if (rand() < 0.08) w[i] = gaussian(rand) * 0.8; // occasional total rewrite of one connection
      else w[i] = clamp(w[i] + gaussian(rand) * 0.35, -4, 4);
      changed++;
    }
  }
  if (rand() < Math.min(0.5, rate * 4)) {
    g.freq = clamp(g.freq * Math.exp(gaussian(rand) * 0.15), 0.2, 3.5);
    changed++;
  }
  if (evolveBody) {
    for (let i = 0; i < g.morph.length; i++) {
      if (rand() < rate) {
        g.morph[i] = clamp(g.morph[i] + gaussian(rand) * 0.18, -1, 1);
        changed++;
      }
    }
  }
  if (changed === 0) {
    const i = Math.floor(rand() * w.length);
    w[i] = clamp(w[i] + gaussian(rand) * 0.35, -4, 4);
  }
  return changed;
}

// ---- share codes: genome <-> compact string ----

function f32ToB64(arr) {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
function b64ToF32(s) {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

export function genomeToJSON(g) {
  return { b: f32ToB64(g.brain), f: g.freq, m: f32ToB64(g.morph) };
}
export function genomeFromJSON(o) {
  return { brain: b64ToF32(o.b), freq: o.f, morph: b64ToF32(o.m) };
}
