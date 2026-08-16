import Matter from 'matter-js';
import { createPhysicsWorld } from './physics/engine.js';
import { createCreature } from './creature/creature.js';
import { createRenderer } from './render/renderer.js';

const { Runner, Events } = Matter;

const canvas = document.getElementById('world');
const { engine } = createPhysicsWorld();
const creature = createCreature(engine.world, { x: 400, y: 500 });

createRenderer(engine, canvas, creature.torso);

Events.on(engine, 'beforeUpdate', () => {
  creature.update(engine.timing.timestamp / 1000);
});

const runner = Runner.create();
Runner.run(runner, engine);
