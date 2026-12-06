import { mulberry32 } from './rng.js';

// Terrain is a polyline (x ascending) used both as a static chain in every
// physics world and for drawing. The first few meters are always flat so
// creatures get a fair start.

const START_X = -30;
const END_X = 600;
const FLAT_UNTIL = 2.5;

export const TERRAINS = {
  flat: { name: 'Flat' },
  hills: { name: 'Rolling hills' },
  rough: { name: 'Rough ground' },
  steps: { name: 'Staircase' },
  hurdles: { name: 'Hurdles' },
};

export function makeTerrain(type = 'flat', seed = 1) {
  const rand = mulberry32(seed);
  const pts = [{ x: START_X, y: 0 }, { x: FLAT_UNTIL, y: 0 }];

  if (type === 'hills') {
    const waves = Array.from({ length: 4 }, (_, i) => ({
      amp: (0.5 + rand()) * 0.35 / (i + 1),
      freq: (0.12 + rand() * 0.1) * (i + 1),
      phase: rand() * Math.PI * 2,
    }));
    const base = (x) => waves.reduce((s, w) => s + w.amp * Math.sin(x * w.freq + w.phase), 0);
    const b0 = base(FLAT_UNTIL);
    for (let x = FLAT_UNTIL + 0.4; x <= END_X; x += 0.4) {
      const ramp = Math.min(1, (x - FLAT_UNTIL) / 8);
      pts.push({ x, y: (base(x) - b0) * ramp * (1 + x / 60) });
    }
  } else if (type === 'rough') {
    let y = 0;
    for (let x = FLAT_UNTIL + 0.3; x <= END_X; x += 0.3 + rand() * 0.3) {
      const ramp = Math.min(1, (x - FLAT_UNTIL) / 6);
      y = y * 0.6 + (rand() - 0.5) * 0.28 * ramp;
      pts.push({ x, y });
    }
  } else if (type === 'steps') {
    let x = FLAT_UNTIL + 1.5;
    let y = 0;
    let i = 0;
    pts.push({ x, y });
    while (x < END_X) {
      const h = Math.min(0.32, 0.06 + i * 0.012);
      y += h;
      pts.push({ x, y });
      x += 0.9 + rand() * 0.5;
      pts.push({ x, y });
      i++;
    }
  } else if (type === 'hurdles') {
    let x = FLAT_UNTIL + 2;
    let i = 0;
    while (x < END_X) {
      const h = Math.min(0.42, 0.1 + i * 0.025);
      const w = 0.25;
      pts.push({ x, y: 0 }, { x: x + w * 0.25, y: h }, { x: x + w * 0.75, y: h }, { x: x + w, y: 0 });
      x += 3 + rand() * 1.5;
      i++;
    }
    pts.push({ x: END_X, y: 0 });
  } else {
    pts.push({ x: END_X, y: 0 });
  }

  const xs = new Float64Array(pts.map((p) => p.x));
  const ys = new Float64Array(pts.map((p) => p.y));

  function heightAt(x) {
    if (x <= xs[0]) return ys[0];
    let lo = 0;
    let hi = xs.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid; else hi = mid;
    }
    const t = (x - xs[lo]) / Math.max(1e-9, xs[hi] - xs[lo]);
    return ys[lo] + (ys[hi] - ys[lo]) * t;
  }

  return { type, seed, points: pts, heightAt };
}
