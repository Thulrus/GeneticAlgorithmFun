import Matter from 'matter-js';
import { CATEGORY_GROUND, CATEGORY_CREATURE } from './collisionCategories.js';

const { Engine, World, Bodies, Body, Vertices, Events } = Matter;

const FLAT_GROUND_Y = 780;
// The flat zone is deliberately wide enough to cover the entire 40-creature
// spawn span (population.js spawns from x=250 to x=7270) plus margin, so
// every creature in a generation is evaluated on identical, fair ground —
// only the ground *beyond* where anything actually competes gets varied.
const FLAT_ZONE_START = -500;
const FLAT_ZONE_END = 9000;
const TERRAIN_END = 30000;
const KEYPOINT_SPACING = 200;
const STEP_RANGE = 25; // max world-units a keypoint can step from the previous one
const BUMP_RANGE = 60; // max world-units a keypoint may stray from FLAT_GROUND_Y
const GAP_WIDTH = [60, 90]; // world-units, small enough to be hop-clearable
const GROUND_DEPTH = 2000; // how far below the surface each terrain body extends, well past anything that could tunnel through

function randRange(lo, hi) {
  return lo + Math.random() * (hi - lo);
}

function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

// Builds the terrain profile: a flat run (fair start for every creature),
// then a bounded random walk of gentle bumps/slopes out to TERRAIN_END, with
// one small gap somewhere well past the flat zone. Returns the keypoints
// (for getGroundY interpolation) and the physics bodies built from them.
function buildTerrain() {
  const keypoints = [{ x: FLAT_ZONE_END, y: FLAT_GROUND_Y }];
  for (let x = FLAT_ZONE_END + KEYPOINT_SPACING; x <= TERRAIN_END; x += KEYPOINT_SPACING) {
    const prevY = keypoints[keypoints.length - 1].y;
    const nextY = clamp(
      prevY + randRange(-STEP_RANGE, STEP_RANGE),
      FLAT_GROUND_Y - BUMP_RANGE,
      FLAT_GROUND_Y + BUMP_RANGE,
    );
    keypoints.push({ x, y: nextY });
  }

  // Pick one gap, well clear of the flat zone, by widening one keypoint pair.
  const gapCandidates = keypoints.filter((k) => k.x > FLAT_ZONE_END + 3000);
  const gapIndex = gapCandidates.length
    ? keypoints.indexOf(gapCandidates[Math.floor(Math.random() * gapCandidates.length)])
    : -1;
  if (gapIndex > 0 && gapIndex < keypoints.length - 1) {
    const gapWidth = randRange(GAP_WIDTH[0], GAP_WIDTH[1]);
    keypoints[gapIndex + 1].x = keypoints[gapIndex].x + gapWidth;
  }

  const bodies = [];

  // Flat zone: one plain rectangle, unchanged from before terrain existed —
  // this is the only ground every creature is actually evaluated against
  // each generation, so its physics stay exactly as they were.
  bodies.push(
    Bodies.rectangle(
      (FLAT_ZONE_START + FLAT_ZONE_END) / 2,
      FLAT_GROUND_Y + 30,
      FLAT_ZONE_END - FLAT_ZONE_START,
      60,
      {
        isStatic: true,
        friction: 0.9,
        collisionFilter: { category: CATEGORY_GROUND, mask: CATEGORY_CREATURE },
        render: { fillStyle: '#3a3a3a' },
      },
    ),
  );

  // Varied zone: one convex quad per keypoint pair (skip the gap pair, if
  // any, to leave a real hole with no ground body underneath).
  for (let i = 0; i < keypoints.length - 1; i++) {
    if (i === gapIndex) continue;
    const p0 = keypoints[i];
    const p1 = keypoints[i + 1];
    const verts = Vertices.create(
      [
        { x: p0.x, y: p0.y },
        { x: p1.x, y: p1.y },
        { x: p1.x, y: p1.y + GROUND_DEPTH },
        { x: p0.x, y: p0.y + GROUND_DEPTH },
      ],
      null,
    );
    const body = Body.create({
      isStatic: true,
      friction: 0.9,
      collisionFilter: { category: CATEGORY_GROUND, mask: CATEGORY_CREATURE },
      render: { fillStyle: '#3a3a3a' },
      vertices: verts,
    });
    bodies.push(body);
  }

  function getGroundY(x) {
    if (x <= FLAT_ZONE_END) return FLAT_GROUND_Y;
    if (x >= keypoints[keypoints.length - 1].x) return keypoints[keypoints.length - 1].y;
    for (let i = 0; i < keypoints.length - 1; i++) {
      const p0 = keypoints[i];
      const p1 = keypoints[i + 1];
      if (x >= p0.x && x <= p1.x) {
        const t = (x - p0.x) / (p1.x - p0.x);
        return p0.y + (p1.y - p0.y) * t;
      }
    }
    return FLAT_GROUND_Y;
  }

  return { bodies, getGroundY };
}

// Ground contact is tracked here (once, world-level) rather than per-creature
// because creatures are destroyed and recreated every generation but the
// engine lives for the whole app session — a per-body listener would need to
// be torn down and re-registered every ~10 seconds for 40+ creatures. This
// listener instead reads collisionFilter.category, so it works unmodified no
// matter how many ground bodies exist (relevant once terrain is more than one
// rectangle) and needs no per-creature bookkeeping at all.
function markGroundContact(pair, delta) {
  const { bodyA, bodyB } = pair;
  if (bodyA.collisionFilter.category === CATEGORY_GROUND && bodyB.collisionFilter.category === CATEGORY_CREATURE) {
    bodyB.plugin.groundContactCount = (bodyB.plugin.groundContactCount || 0) + delta;
  } else if (bodyB.collisionFilter.category === CATEGORY_GROUND && bodyA.collisionFilter.category === CATEGORY_CREATURE) {
    bodyA.plugin.groundContactCount = (bodyA.plugin.groundContactCount || 0) + delta;
  }
}

export function createPhysicsWorld() {
  const engine = Engine.create();
  engine.gravity.y = 1;

  const { bodies: groundBodies, getGroundY } = buildTerrain();
  World.add(engine.world, groundBodies);

  // +1/-1 deltas (not a boolean flag) so a segment resting on the ground at
  // more than one contact point doesn't flicker to "not touching" when Matter
  // separates and re-pairs individual contact points within the same tick.
  // Category-based, so it works unmodified against however many ground
  // bodies the terrain is made of.
  Events.on(engine, 'collisionStart', (event) => {
    for (const pair of event.pairs) markGroundContact(pair, +1);
  });
  Events.on(engine, 'collisionEnd', (event) => {
    for (const pair of event.pairs) markGroundContact(pair, -1);
  });

  return { engine, groundBodies, getGroundY };
}
