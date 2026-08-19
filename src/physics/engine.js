import Matter from 'matter-js';
import { CATEGORY_GROUND, CATEGORY_CREATURE } from './collisionCategories.js';

const { Engine, World, Bodies, Events } = Matter;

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

  const ground = Bodies.rectangle(9000, 780, 20000, 60, {
    isStatic: true,
    friction: 0.9,
    collisionFilter: { category: CATEGORY_GROUND, mask: CATEGORY_CREATURE },
    render: { fillStyle: '#3a3a3a' },
  });

  World.add(engine.world, [ground]);

  // +1/-1 deltas (not a boolean flag) so a segment resting on the ground at
  // more than one contact point doesn't flicker to "not touching" when Matter
  // separates and re-pairs individual contact points within the same tick.
  Events.on(engine, 'collisionStart', (event) => {
    for (const pair of event.pairs) markGroundContact(pair, +1);
  });
  Events.on(engine, 'collisionEnd', (event) => {
    for (const pair of event.pairs) markGroundContact(pair, -1);
  });

  return { engine, ground };
}
