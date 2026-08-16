import Matter from 'matter-js';

const { Bodies, Body, Constraint, World } = Matter;

// Hand-built creature: a torso with two hinged "leg" segments hanging off it.
// Each leg is driven by a hardcoded sine-wave torque so it visibly flails.
export function createCreature(world, { x = 400, y = 500 } = {}) {
  const torso = Bodies.rectangle(x, y, 120, 30, {
    friction: 0.8,
    render: { fillStyle: '#e0a458' },
  });

  const legWidth = 20;
  const legHeight = 90;

  const leftLeg = Bodies.rectangle(x - 30, y + legHeight / 2, legWidth, legHeight, {
    friction: 0.9,
    render: { fillStyle: '#c96f4a' },
  });

  const rightLeg = Bodies.rectangle(x + 30, y + legHeight / 2, legWidth, legHeight, {
    friction: 0.9,
    render: { fillStyle: '#c96f4a' },
  });

  const leftHip = Constraint.create({
    bodyA: torso,
    pointA: { x: -30, y: 15 },
    bodyB: leftLeg,
    pointB: { x: 0, y: -legHeight / 2 },
    stiffness: 1,
    length: 0,
  });

  const rightHip = Constraint.create({
    bodyA: torso,
    pointA: { x: 30, y: 15 },
    bodyB: rightLeg,
    pointB: { x: 0, y: -legHeight / 2 },
    stiffness: 1,
    length: 0,
  });

  World.add(world, [torso, leftLeg, rightLeg, leftHip, rightHip]);

  const driven = [
    { body: leftLeg, phase: 0 },
    { body: rightLeg, phase: Math.PI },
  ];

  const TORQUE_AMPLITUDE = 0.25;
  const FREQUENCY = 4; // radians/sec

  function update(elapsedSeconds) {
    for (const { body, phase } of driven) {
      body.torque = TORQUE_AMPLITUDE * Math.sin(elapsedSeconds * FREQUENCY + phase);
    }
  }

  return { torso, leftLeg, rightLeg, leftHip, rightHip, update };
}
