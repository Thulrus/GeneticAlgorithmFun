import Matter from 'matter-js';
import { CATEGORY_GROUND, CATEGORY_CREATURE } from './collisionCategories.js';

const { Engine, World, Bodies } = Matter;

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

  return { engine, ground };
}
