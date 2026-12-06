import { World, Vec2, Box, Circle, Chain, RevoluteJoint } from 'planck';
import { Brain } from './brain.js';
import { deriveJoints, DEFAULT_THICK, HEAD_RADIUS } from './designs.js';

export const DT = 1 / 60;
export const HIDDEN = 10;
const MORPH_SCALE = 0.22;   // how far (m) evolution may slide each node
const MIN_BONE = 0.1;
const DEFAULT_LIMIT = 1.25; // rad either side of rest pose
const MAX_SPEED = 40;       // m/s — beyond this the physics has glitched

// Everything about a design that genome sizes depend on.
export function specFor(design) {
  const joints = deriveJoints(design);
  const nIn = 2 + joints.length + design.bones.length + 4;
  return { nIn, nHidden: HIDDEN, nOut: joints.length, nNodes: design.nodes.length };
}

export function inputLabels(design) {
  const joints = deriveJoints(design);
  return [
    'clock sin', 'clock cos',
    ...joints.map((_, i) => `joint ${i + 1} angle`),
    ...design.bones.map((_, i) => `bone ${i + 1} touch`),
    'body tilt', 'spin', 'speed x', 'speed y',
  ];
}

// Node positions after this genome's body-shape mutations are applied.
export function morphedNodes(design, genome) {
  const nodes = design.nodes.map((n, i) => {
    if (!genome || !genome.morph) return { x: n.x, y: n.y };
    return { x: n.x + genome.morph[i * 2] * MORPH_SCALE, y: n.y + genome.morph[i * 2 + 1] * MORPH_SCALE };
  });
  // Keep bones from collapsing to nothing: if a morph squashed a bone, pull it back out.
  for (const bone of design.bones) {
    const a = nodes[bone.a];
    const b = nodes[bone.b];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < MIN_BONE) {
      const ox = design.nodes[bone.b].x - design.nodes[bone.a].x;
      const oy = design.nodes[bone.b].y - design.nodes[bone.a].y;
      const ol = Math.hypot(ox, oy) || 1;
      b.x = a.x + (ox / ol) * MIN_BONE;
      b.y = a.y + (oy / ol) * MIN_BONE;
    }
  }
  return nodes;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

const clamp1 = (v) => (v > 1 ? 1 : v < -1 ? -1 : v);

// One creature in its own private physics world, on its own copy of the
// terrain. Because every creature gets a fresh world built in exactly the
// same order, a simulation is perfectly reproducible: the replay you watch is
// the same run evolution scored.
export class CreatureSim {
  constructor(design, genome, env, terrain) {
    this.design = design;
    this.genome = genome;
    this.env = env;
    this.terrain = terrain;
    this.time = 0;
    this.steps = 0;
    this.maxSteps = Math.round(env.duration / DT);
    this.dead = false;
    this.deathCause = null;
    this.done = false;

    const world = new World({ gravity: { x: 0, y: -env.gravity } });
    this.world = world;

    const ground = world.createBody({ type: 'static' });
    ground.createFixture(new Chain(terrain.points.map((p) => new Vec2(p.x, p.y)), false), {
      friction: env.friction,
    });
    this.ground = ground;

    // ---- body ----
    const nodes = morphedNodes(design, genome);
    let minY = Infinity;
    let sumX = 0;
    for (const bone of design.bones) {
      const r = (bone.thick || DEFAULT_THICK) / 2;
      minY = Math.min(minY, nodes[bone.a].y - r, nodes[bone.b].y - r);
    }
    if (design.head >= 0) minY = Math.min(minY, nodes[design.head].y - HEAD_RADIUS);
    for (const n of nodes) sumX += n.x;
    const shiftX = -sumX / nodes.length;
    const shiftY = 0.03 - minY;
    for (const n of nodes) { n.x += shiftX; n.y += shiftY; }
    this.nodes = nodes;

    this.bones = design.bones.map((bone) => {
      const a = nodes[bone.a];
      const b = nodes[bone.b];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const r = (bone.thick || DEFAULT_THICK) / 2;
      const body = world.createBody({
        type: 'dynamic',
        position: new Vec2((a.x + b.x) / 2, (a.y + b.y) / 2),
        angle: Math.atan2(b.y - a.y, b.x - a.x),
        angularDamping: 0.05,
      });
      const fix = { density: 1, friction: env.friction, filterGroupIndex: -1 };
      body.createFixture(new Box(len / 2, r), fix);
      body.createFixture(new Circle(new Vec2(-len / 2, 0), r), fix);
      body.createFixture(new Circle(new Vec2(len / 2, 0), r), fix);
      return { body, halfLen: len / 2, r, touching: false };
    });

    this.headFixture = null;
    this.headBone = -1;
    if (design.head >= 0) {
      const bi = design.bones.findIndex((bn) => bn.a === design.head || bn.b === design.head);
      if (bi >= 0) {
        const bone = this.bones[bi];
        const local = design.bones[bi].b === design.head ? bone.halfLen : -bone.halfLen;
        this.headFixture = bone.body.createFixture(new Circle(new Vec2(local, 0), HEAD_RADIUS), {
          density: 0.6, friction: env.friction, filterGroupIndex: -1,
        });
        this.headBone = bi;
        this.headLocal = local;
      }
    }

    let totalMass = 0;
    let size = 0;
    for (const b of this.bones) { totalMass += b.body.getMass(); size += b.halfLen * 2; }
    size /= this.bones.length;
    this.totalMass = totalMass;

    const limit = design.jointLimit || DEFAULT_LIMIT;
    const torque = env.strength * totalMass * 9.8 * Math.max(0.35, size) * 0.9;
    this.joints = deriveJoints(design).map((j) => {
      const n = nodes[j.node];
      const joint = world.createJoint(new RevoluteJoint({
        enableMotor: true,
        maxMotorTorque: torque,
        motorSpeed: 0,
        enableLimit: true,
        lowerAngle: -limit,
        upperAngle: limit,
      }, this.bones[j.boneA].body, this.bones[j.boneB].body, new Vec2(n.x, n.y)));
      return { joint, limit, node: j.node };
    });

    const spec = specFor(design);
    this.spec = spec;
    this.brain = new Brain(genome.brain, spec.nIn, spec.nHidden, spec.nOut);
    this.freq = genome.freq;

    this.torso = this.bones[0].body;
    this.torsoAngle0 = this.torso.getAngle();
    this.startX = this.centerX();
    this.distance = 0;
    this.maxDistance = 0;
    this.maxClearance = 0;
    this.headTouched = false;
  }

  centerX() {
    let s = 0;
    let m = 0;
    for (const b of this.bones) {
      const mass = b.body.getMass();
      s += b.body.getWorldCenter().x * mass;
      m += mass;
    }
    return s / m;
  }

  sense() {
    const { brain, bones, joints, ground, torso } = this;
    const inp = brain.inputs;
    const phase = this.time * this.freq * Math.PI * 2;
    let k = 0;
    inp[k++] = Math.sin(phase);
    inp[k++] = Math.cos(phase);
    for (const j of joints) inp[k++] = j.joint.getJointAngle() / j.limit;
    this.headTouched = false;
    for (const b of bones) {
      let touch = false;
      for (let ce = b.body.getContactList(); ce; ce = ce.next) {
        if (ce.other === ground && ce.contact.isTouching()) {
          const c = ce.contact;
          if (this.headFixture && (c.getFixtureA() === this.headFixture || c.getFixtureB() === this.headFixture)) {
            this.headTouched = true;
            // A bone that touches only via its head doesn't count as a foot.
            if (c.getFixtureA() === this.headFixture || c.getFixtureB() === this.headFixture) continue;
          }
          touch = true;
        }
      }
      b.touching = touch;
      inp[k++] = touch ? 1 : 0;
    }
    const v = torso.getLinearVelocity();
    inp[k++] = wrapAngle(torso.getAngle() - this.torsoAngle0) / Math.PI;
    inp[k++] = clamp1(torso.getAngularVelocity() * 0.25);
    inp[k++] = clamp1(v.x * 0.25);
    inp[k++] = clamp1(v.y * 0.25);
  }

  step() {
    if (this.done) return;
    this.sense();
    const out = this.brain.run();
    for (let i = 0; i < this.joints.length; i++) {
      const j = this.joints[i];
      const target = out[i] * j.limit;
      const speed = (target - j.joint.getJointAngle()) * 10;
      j.joint.setMotorSpeed(speed > 12 ? 12 : speed < -12 ? -12 : speed);
    }
    this.world.step(DT, 8, 3);
    this.time += DT;
    this.steps++;

    // ---- bookkeeping ----
    let lowest = Infinity;
    for (const b of this.bones) {
      const v = b.body.getLinearVelocity();
      if (Math.abs(v.x) > MAX_SPEED || Math.abs(v.y) > MAX_SPEED || !Number.isFinite(v.x)) {
        this.die('glitch');
        return;
      }
      const p = b.body.getPosition();
      const reach = Math.abs(Math.sin(b.body.getAngle())) * b.halfLen + b.r;
      const clearance = p.y - reach - this.terrain.heightAt(p.x);
      if (clearance < lowest) lowest = clearance;
    }
    if (this.time > 0.5 && lowest > this.maxClearance) this.maxClearance = lowest;
    this.distance = this.centerX() - this.startX;
    if (this.distance > this.maxDistance) this.maxDistance = this.distance;

    if (this.env.headDeath && this.headTouched && this.time > 0.3) {
      this.die('head');
      return;
    }
    if (this.steps >= this.maxSteps) this.done = true;
  }

  die(cause) {
    this.dead = true;
    this.deathCause = cause;
    this.done = true;
  }

  fitness() {
    if (this.deathCause === 'glitch') return 0;
    if (this.env.goal === 'jump') return Math.max(0, this.maxClearance);
    return this.distance;
  }

  // Run to the end as fast as possible (used by the workers).
  runToEnd() {
    while (!this.done) this.step();
    return this.result();
  }

  result() {
    return {
      fitness: this.fitness(),
      distance: this.distance,
      maxClearance: this.maxClearance,
      dead: this.dead,
      deathCause: this.deathCause,
      time: this.time,
    };
  }
}
