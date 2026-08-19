// Genome format:
// {
//   body: {
//     limbs: [
//       {
//         attachFrac: number,          // torso attachment position, roughly [-0.5, 0.5]
//         segments: [                  // 1-3 segments, torso-out
//           { width, height, angleOffset, power, actuatorType }, ...
//         ],
//         weights: [ Float32Array(BRAIN_WEIGHT_COUNT), ... ],  // one brain per segment, same order
//       },
//       ...
//     ],
//   },
// }
// Body and brain live together per-limb (rather than as two top-level arrays
// kept in sync by index) so a limb's shape and its brain always move as one
// atomic unit through crossover and mutation — there's no parallel-array
// bookkeeping that can drift out of sync.
//
// Each segment has an actuatorType, either:
//   'rotate'    — a hinge: the brain drives torque, like a limb swinging at a joint.
//   'oscillate' — a piston: the brain drives the joint's own length in/out,
//                 like a telescoping limb. See creature.js for the mechanism.
// Both share the same brain shape: inputs
//   [primary, sin(phase), cos(phase), torsoAngle, torsoAngularVel,
//    parentLastOutput, groundContact]
// -> HIDDEN (tanh) -> actuation (tanh), where `primary` is jointAngle
// (relative to the segment's parent) for 'rotate' or normalized extension for
// 'oscillate' — kept interchangeable so actuatorType can flip via mutation
// without invalidating that segment's weights. `angleOffset` doubles as the
// segment's own phase offset (so segments further out on a limb can fall out
// of step with the ones closer to the torso), and `power` scales how hard
// that segment actuates, independent of any other segment on the creature.
// The last four inputs are what let a limb react to the rest of the creature
// instead of running open-loop off the clock alone: torsoAngle/torsoAngularVel
// give every segment a shared sense of "is the body tipping over right now,"
// parentLastOutput lets a segment react to what the segment above it on the
// same limb just did (0 for the segment attached directly to the torso), and
// groundContact tells a segment whether its own body is currently touching
// the ground. See creature.js for how each is computed and scaled.

export const BRAIN_INPUTS = 7;
export const BRAIN_HIDDEN = 5;
export const BRAIN_OUTPUTS = 1;
export const BRAIN_WEIGHT_COUNT =
  BRAIN_INPUTS * BRAIN_HIDDEN + BRAIN_HIDDEN + BRAIN_HIDDEN * BRAIN_OUTPUTS + BRAIN_OUTPUTS;

const MIN_LIMBS = 1;
const MAX_LIMBS = 6;
const MIN_SEGMENTS = 1;
const MAX_SEGMENTS = 3; // capped low deliberately — keeps chains from getting so floppy they read as broken physics
// Independent per-operator probability, checked once per genome per
// generation for each structural operator (add/remove limb, add/remove
// segment on a random limb, flip a segment's actuator type) — separate from
// and much rarer than the continuous parameter mutation below, since these
// change the body plan's topology/character rather than nudging a number.
// A multiplier > 1 (see mutate()) is how the anti-convergence "diversity
// crisis" response in main.js temporarily shakes things up harder.
const STRUCTURAL_MUTATION_RATE = 0.08;

const SEGMENT_BOUNDS = {
  width: [12, 28],
  height: [50, 120],
  angleOffset: [-0.9, 0.9],
  power: [0.4, 1.6],
};
const ATTACH_BOUNDS = [-0.5, 0.5];

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function randomWeights() {
  const weights = new Float32Array(BRAIN_WEIGHT_COUNT);
  for (let i = 0; i < weights.length; i++) {
    weights[i] = randRange(-1, 1);
  }
  return weights;
}

function randomSegment() {
  return {
    width: randRange(...SEGMENT_BOUNDS.width),
    height: randRange(...SEGMENT_BOUNDS.height),
    angleOffset: randRange(...SEGMENT_BOUNDS.angleOffset),
    power: randRange(...SEGMENT_BOUNDS.power),
    actuatorType: Math.random() < 0.5 ? 'rotate' : 'oscillate',
  };
}

// Random limbs start with a single segment (matching Phase 4's fixed-topology
// legs) — multi-segment limbs then emerge over generations via the
// addSegment structural mutation, so complexity is *discovered*, not handed
// to the initial population for free. `attachFrac` defaults to a random spot
// around the torso (used when mutation grows a brand new limb); randomGenome
// below passes an explicit evenly-spaced value instead, so gen-1 populations
// still look like Phase 4's evenly-fanned-out legs.
function randomLimb(attachFrac = randRange(...ATTACH_BOUNDS)) {
  return { attachFrac, segments: [randomSegment()], weights: [randomWeights()] };
}

export function randomGenome() {
  const limbCount = Math.floor(randRange(MIN_LIMBS + 1, MAX_LIMBS + 1)); // 2-6 limbs
  const limbs = Array.from({ length: limbCount }, (_, i) => {
    const attachFrac = limbCount === 1 ? 0 : (i + 0.5) / limbCount - 0.5;
    return randomLimb(attachFrac);
  });
  return { body: { limbs } };
}

// Total limb/segment/actuator-mix counts, for the HUD's leader complexity
// stat and the "new limb/joint evolved" banner — see main.js.
export function complexityOf(genome) {
  const limbs = genome.body.limbs.length;
  let segments = 0;
  let rotateCount = 0;
  let oscillateCount = 0;
  for (const limb of genome.body.limbs) {
    segments += limb.segments.length;
    for (const segment of limb.segments) {
      if (segment.actuatorType === 'oscillate') oscillateCount++;
      else rotateCount++;
    }
  }
  return { limbs, segments, rotateCount, oscillateCount };
}

// A cheap "shape fingerprint" for the population diversity readout: two
// genomes get the same signature iff they have the same multiset of per-limb
// (segment count + actuator-type pattern) — e.g. a limb with 2 segments
// where the first rotates and the second oscillates is "2:ro", distinct from
// "2:oo" or "2:rr" even though all three have the same segment count. This
// means the anti-convergence machinery in evolve.js is pressuring toward
// actuator variety, not just topology variety. Deliberately coarser than a
// full genome diff — meant to answer "how many visibly different body plans
// are alive right now," not to detect every genetic difference.
export function diversitySignature(genome) {
  return genome.body.limbs
    .map((limb) => `${limb.segments.length}:${limb.segments.map((s) => s.actuatorType[0]).join('')}`)
    .sort()
    .join('-');
}

function cloneLimb(limb) {
  return {
    attachFrac: limb.attachFrac,
    segments: limb.segments.map((segment) => ({ ...segment })),
    weights: limb.weights.map((weights) => weights.slice()),
  };
}

// Uniform crossover: limb count comes from a random parent, and each limb
// slot (its full segment chain + all those segments' brains together) is
// inherited whole from one parent or the other.
export function crossover(genomeA, genomeB) {
  const limbsA = genomeA.body.limbs;
  const limbsB = genomeB.body.limbs;
  const limbCount = Math.random() < 0.5 ? limbsA.length : limbsB.length;

  const limbs = [];
  for (let i = 0; i < limbCount; i++) {
    const fromA = limbsA[i] && (!limbsB[i] || Math.random() < 0.5);
    const source = fromA ? limbsA : limbsB;
    const idx = source[i] ? i : source.length - 1;
    limbs.push(cloneLimb(source[idx]));
  }

  return { body: { limbs } };
}

function clamp(value, [min, max]) {
  return Math.min(max, Math.max(min, value));
}

// Box-Muller transform for gaussian-distributed mutation steps.
function gaussian() {
  const u = 1 - Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function mutateSegment(segment, rate) {
  const mutated = { ...segment };
  for (const key of ['width', 'height', 'angleOffset', 'power']) {
    if (Math.random() < rate) {
      const [min, max] = SEGMENT_BOUNDS[key];
      mutated[key] = clamp(segment[key] + gaussian() * (max - min) * 0.15, [min, max]);
    }
  }
  return mutated;
}

function mutateWeights(weights, rate) {
  const mutated = weights.slice();
  for (let i = 0; i < mutated.length; i++) {
    if (Math.random() < rate) {
      mutated[i] = clamp(mutated[i] + gaussian() * 0.4, [-1, 1]);
    }
  }
  return mutated;
}

function mutateLimb(limb, rate) {
  let attachFrac = limb.attachFrac;
  if (Math.random() < rate) {
    const [min, max] = ATTACH_BOUNDS;
    attachFrac = clamp(attachFrac + gaussian() * (max - min) * 0.15, [min, max]);
  }
  return {
    attachFrac,
    segments: limb.segments.map((segment) => mutateSegment(segment, rate)),
    weights: limb.weights.map((weights) => mutateWeights(weights, rate)),
  };
}

// Small gaussian perturbations to every existing body/brain parameter (rate
// is the per-gene probability of being touched at all), plus a handful of
// independent low-probability structural operators that can grow/shrink the
// body plan or flip a segment's actuator type — see STRUCTURAL_MUTATION_RATE
// above. `structuralMultiplier` scales just the structural operators, for
// the diversity-crisis response in main.js.
export function mutate(genome, rate = 0.15, structuralMultiplier = 1) {
  const structuralRate = STRUCTURAL_MUTATION_RATE * structuralMultiplier;
  let limbs = genome.body.limbs.map((limb) => mutateLimb(limb, rate));

  if (Math.random() < structuralRate && limbs.length < MAX_LIMBS) {
    limbs = [...limbs, randomLimb()];
  }
  if (Math.random() < structuralRate && limbs.length > MIN_LIMBS) {
    const dropIndex = Math.floor(Math.random() * limbs.length);
    limbs = limbs.filter((_, i) => i !== dropIndex);
  }

  // Segments are always grown/shrunk at a limb's tip (the end furthest from
  // the torso) rather than an arbitrary point in the chain — that keeps a
  // limb a simple stack instead of needing to re-parent a whole sub-chain
  // when a middle segment disappears.
  limbs = limbs.map((limb) => {
    let { attachFrac, segments, weights } = limb;
    if (Math.random() < structuralRate && segments.length < MAX_SEGMENTS) {
      segments = [...segments, randomSegment()];
      weights = [...weights, randomWeights()];
    }
    if (Math.random() < structuralRate && segments.length > MIN_SEGMENTS) {
      segments = segments.slice(0, -1);
      weights = weights.slice(0, -1);
    }
    segments = segments.map((segment) =>
      Math.random() < structuralRate
        ? { ...segment, actuatorType: segment.actuatorType === 'rotate' ? 'oscillate' : 'rotate' }
        : segment,
    );
    return { attachFrac, segments, weights };
  });

  return { body: { limbs } };
}
