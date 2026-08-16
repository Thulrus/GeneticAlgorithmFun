import Matter from 'matter-js';

const { Engine, World, Bodies } = Matter;

export function createPhysicsWorld() {
  const engine = Engine.create();
  engine.gravity.y = 1;

  const ground = Bodies.rectangle(2000, 780, 4000, 60, {
    isStatic: true,
    friction: 0.9,
    render: { fillStyle: '#3a3a3a' },
  });

  World.add(engine.world, [ground]);

  return { engine, ground };
}
