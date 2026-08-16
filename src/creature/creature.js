import Matter from 'matter-js';
import { createBrain } from './brain.js';

const { Bodies, Body, Constraint, World } = Matter;

const TORQUE_SCALE = 0.03;
const TORSO_WIDTH = 120;
const TORSO_HEIGHT = 30;

// Builds a physics creature (torso + N genome-defined legs, each driven by its
// own tiny neural net) and gives every body in the creature a private
// collision group so creatures in a population never collide with each other.
export function createCreature(world, genome, { x = 400, y = 500 } = {}) {
  const group = Body.nextGroup(true);
  const collisionFilter = { group };

  const torso = Bodies.rectangle(x, y, TORSO_WIDTH, TORSO_HEIGHT, {
    friction: 0.8,
    collisionFilter,
    render: { fillStyle: '#e0a458' },
  });

  const legs = genome.body.legs.map((legGenome, i) => {
    const legCount = genome.body.legs.length;
    const xFrac = legCount === 1 ? 0 : (i + 0.5) / legCount - 0.5;
    const attachX = xFrac * TORSO_WIDTH;

    const leg = Bodies.rectangle(
      x + attachX,
      y + TORSO_HEIGHT / 2 + legGenome.height / 2,
      legGenome.width,
      legGenome.height,
      {
        friction: 0.9,
        collisionFilter,
        render: { fillStyle: '#c96f4a' },
      },
    );

    const hip = Constraint.create({
      bodyA: torso,
      pointA: { x: attachX, y: TORSO_HEIGHT / 2 },
      bodyB: leg,
      pointB: { x: 0, y: -legGenome.height / 2 },
      stiffness: 1,
      length: 0,
    });

    const brainStep = createBrain(genome.brain.legWeights[i]);
    const phaseOffset = legGenome.angleOffset;

    return { body: leg, hip, brainStep, phaseOffset };
  });

  World.add(world, [torso, ...legs.map((l) => l.body), ...legs.map((l) => l.hip)]);

  const startX = torso.position.x;
  let distanceTraveled = 0;
  let active = true;

  function update(elapsedSeconds) {
    distanceTraveled = torso.position.x - startX;
    if (!active) return;

    for (const leg of legs) {
      const jointAngle = leg.body.angle - torso.angle;
      const phase = elapsedSeconds * 4 + leg.phaseOffset;
      const output = leg.brainStep([jointAngle, Math.sin(phase), Math.cos(phase)]);
      leg.body.torque = output * TORQUE_SCALE;
    }
  }

  function stop() {
    active = false;
    for (const leg of legs) {
      leg.body.torque = 0;
    }
  }

  return {
    torso,
    legs,
    update,
    stop,
    get distanceTraveled() {
      return distanceTraveled;
    },
  };
}
