// Body designs: a creature's skeleton, before evolution touches it.
//
// A design is a little graph: `nodes` are points (meters, y up, ground ~ y=0)
// and `bones` connect two nodes. Every bone becomes a rigid capsule in the
// physics world. Wherever two or more bones meet at a node, they're pinned
// together with a motorised hinge — those hinges are the "muscles" the brain
// learns to drive. `head` (a node index, or -1) gets a round head with eyes.
//
// Nothing here says HOW to walk. That part is evolution's problem.

export const PRESETS = [
  {
    id: 'biped',
    name: 'Biped',
    blurb: 'Two legs, a torso and a head. Looks easy. Isn’t.',
    nodes: [
      { x: 0, y: 1.05 },    // 0 hip
      { x: 0.02, y: 1.62 }, // 1 neck
      { x: -0.12, y: 0.56 },// 2 knee L
      { x: -0.08, y: 0.07 },// 3 ankle L
      { x: 0.14, y: 0.04 }, // 4 toe L
      { x: 0.12, y: 0.56 }, // 5 knee R
      { x: 0.1, y: 0.07 },  // 6 ankle R
      { x: 0.32, y: 0.04 }, // 7 toe R
    ],
    bones: [
      { a: 0, b: 1, thick: 0.22 },
      { a: 0, b: 2 }, { a: 2, b: 3 }, { a: 3, b: 4, thick: 0.08 },
      { a: 0, b: 5 }, { a: 5, b: 6 }, { a: 6, b: 7, thick: 0.08 },
    ],
    head: 1,
  },
  {
    id: 'quadruped',
    name: 'Quadruped',
    blurb: 'A four-legged critter with a neck. Gallop? Bound? Scoot?',
    nodes: [
      { x: -0.6, y: 0.8 },  // 0 hip
      { x: 0.55, y: 0.8 },  // 1 shoulder
      { x: 0.85, y: 1.1 },  // 2 head
      { x: -0.7, y: 0.42 }, // 3 back knee
      { x: -0.58, y: 0.05 },// 4 back foot
      { x: 0.62, y: 0.42 }, // 5 front knee
      { x: 0.55, y: 0.05 }, // 6 front foot
    ],
    bones: [
      { a: 0, b: 1, thick: 0.2 },
      { a: 1, b: 2, thick: 0.12 },
      { a: 0, b: 3 }, { a: 3, b: 4 },
      { a: 1, b: 5 }, { a: 5, b: 6 },
    ],
    head: 2,
  },
  {
    id: 'worm',
    name: 'Inchworm',
    blurb: 'Five segments, no legs. Has to get creative.',
    nodes: [
      { x: -1.0, y: 0.12 }, { x: -0.5, y: 0.12 }, { x: 0, y: 0.12 },
      { x: 0.5, y: 0.12 }, { x: 1.0, y: 0.12 }, { x: 1.25, y: 0.2 },
    ],
    bones: [
      { a: 0, b: 1, thick: 0.18 }, { a: 1, b: 2, thick: 0.2 }, { a: 2, b: 3, thick: 0.2 },
      { a: 3, b: 4, thick: 0.18 }, { a: 4, b: 5, thick: 0.14 },
    ],
    head: 5,
  },
  {
    id: 'kangaroo',
    name: 'Hopper',
    blurb: 'Big feet, long tail, tiny arms. Built to bounce?',
    nodes: [
      { x: 0, y: 0.85 },    // 0 hip
      { x: 0.35, y: 1.4 },  // 1 neck/head
      { x: -0.9, y: 0.3 },  // 2 tail tip
      { x: 0.25, y: 0.5 },  // 3 knee
      { x: -0.05, y: 0.08 },// 4 heel
      { x: 0.45, y: 0.04 }, // 5 toe
      { x: 0.5, y: 1.0 },   // 6 arm tip
    ],
    bones: [
      { a: 0, b: 1, thick: 0.26 },
      { a: 0, b: 2, thick: 0.1 },
      { a: 0, b: 3, thick: 0.16 }, { a: 3, b: 4 }, { a: 4, b: 5, thick: 0.09 },
      { a: 1, b: 6, thick: 0.07 },
    ],
    head: 1,
  },
  {
    id: 'spider',
    name: 'Tripod',
    blurb: 'A round body on three spindly legs. Nature never tried this.',
    nodes: [
      { x: -0.25, y: 0.9 }, { x: 0.25, y: 0.9 }, // 0,1 body
      { x: -0.8, y: 0.6 }, { x: -0.9, y: 0.0 },  // 2,3 left leg
      { x: 0.0, y: 0.45 }, { x: 0.05, y: 0.0 },  // 4,5 middle leg
      { x: 0.8, y: 0.6 }, { x: 0.9, y: 0.0 },    // 6,7 right leg
    ],
    bones: [
      { a: 0, b: 1, thick: 0.34 },
      { a: 0, b: 2, thick: 0.08 }, { a: 2, b: 3, thick: 0.07 },
      { a: 0, b: 4, thick: 0.08 }, { a: 4, b: 5, thick: 0.07 },
      { a: 1, b: 6, thick: 0.08 }, { a: 6, b: 7, thick: 0.07 },
    ],
    head: -1,
  },
  {
    id: 'wheel',
    name: 'Ring',
    blurb: 'Six hinged sides in a loop. Can a shape learn to roll?',
    nodes: Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      return { x: Math.cos(a) * 0.55, y: 0.6 + Math.sin(a) * 0.55 };
    }),
    bones: Array.from({ length: 6 }, (_, i) => ({ a: i, b: (i + 1) % 6, thick: 0.12 })),
    head: -1,
    jointLimit: 0.7,
  },
];

export const DEFAULT_THICK = 0.11;
export const HEAD_RADIUS = 0.17;

export function presetById(id) {
  return PRESETS.find((p) => p.id === id) || PRESETS[0];
}

export function cloneDesign(d) {
  return JSON.parse(JSON.stringify(d));
}

// Derive the hinge list from a design: at each node, the first bone touching
// it is the "anchor" and every other bone there is hinged to it.
export function deriveJoints(design) {
  const byNode = design.nodes.map(() => []);
  design.bones.forEach((bone, i) => {
    byNode[bone.a].push(i);
    byNode[bone.b].push(i);
  });
  const joints = [];
  byNode.forEach((boneIdx, node) => {
    for (let k = 1; k < boneIdx.length; k++) {
      joints.push({ node, boneA: boneIdx[0], boneB: boneIdx[k] });
    }
  });
  return joints;
}

// Problems that would stop a design from being simulated, or [] if it's fine.
export function validateDesign(design) {
  const problems = [];
  if (design.bones.length < 2) problems.push('Needs at least two bones.');
  if (deriveJoints(design).length < 1) problems.push('Bones must share at least one joint.');
  if (deriveJoints(design).length > 16) problems.push('At most 16 joints, please.');
  // connectivity
  if (design.bones.length) {
    const adj = design.nodes.map(() => []);
    for (const b of design.bones) { adj[b.a].push(b.b); adj[b.b].push(b.a); }
    const used = new Set(design.bones.flatMap((b) => [b.a, b.b]));
    const start = design.bones[0].a;
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length) for (const n of adj[stack.pop()]) if (!seen.has(n)) { seen.add(n); stack.push(n); }
    if ([...used].some((n) => !seen.has(n))) problems.push('All bones must be connected into one body.');
  }
  return problems;
}

// A random but plausible skeleton: a spine with some dangly limbs. For the
// "Surprise me" button.
export function randomDesign(rand = Math.random) {
  const nodes = [];
  const bones = [];
  const spineLen = 1 + Math.floor(rand() * 3);
  const y = 0.7 + rand() * 0.5;
  for (let i = 0; i <= spineLen; i++) nodes.push({ x: (i - spineLen / 2) * (0.35 + rand() * 0.25), y: y + (rand() - 0.5) * 0.2 });
  for (let i = 0; i < spineLen; i++) bones.push({ a: i, b: i + 1, thick: 0.14 + rand() * 0.14 });
  const limbCount = 2 + Math.floor(rand() * 3);
  for (let l = 0; l < limbCount; l++) {
    let from = Math.floor(rand() * nodes.length);
    const segs = 1 + Math.floor(rand() * 2);
    let px = nodes[from].x;
    let py = nodes[from].y;
    for (let s = 0; s < segs; s++) {
      const nx = px + (rand() - 0.5) * 0.6;
      const ny = Math.max(0.03, py - (0.25 + rand() * 0.35));
      nodes.push({ x: nx, y: ny });
      bones.push({ a: from, b: nodes.length - 1, thick: 0.06 + rand() * 0.06 });
      from = nodes.length - 1;
      px = nx; py = ny;
    }
  }
  const design = {
    id: 'custom', name: 'Mystery Beast', blurb: 'Randomly assembled.', nodes, bones,
    head: rand() < 0.7 ? spineLen : -1,
  };
  return design;
}
