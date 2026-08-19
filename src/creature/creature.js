import Matter from 'matter-js';
import { createBrain } from './brain.js';
import { CATEGORY_GROUND, CATEGORY_CREATURE } from '../physics/collisionCategories.js';

const { Bodies, Body, Constraint, World } = Matter;

const TORQUE_SCALE = 0.5;
const TORSO_WIDTH = 120;
const TORSO_HEIGHT = 30;
// Multi-segment limb chains are floppier than the old single-rigid-leg
// bodies — a little air drag on each segment keeps them from swinging into
// unstable spins instead of reading as a jointed limb.
const SEGMENT_FRICTION_AIR = 0.05;
// How quickly an 'oscillate' segment's joint chases its brain-driven target
// length each tick — a fraction, not an instant snap, so it reads as a
// telescoping piston instead of a jittery teleport.
const OSCILLATE_LERP_RATE = 0.15;
// Torso tilt beyond this reads as "fallen over" for the torsoAngle sensory
// input's normalization — shared in spirit with fitness.js's stability
// penalty, which treats the same magnitude as a wipeout.
const MAX_TORSO_ANGLE = Math.PI / 2;
// Matter angular velocities for these bodies are typically well under a
// normal gait's sway; this brings that range into a usable pre-clamp scale
// without saturating on ordinary bobbing. Tunable — revisit if evolved gaits
// look numb (raise it) or twitchy/saturated (lower it) to this input.
const ANGVEL_SCALE = 5;

function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

const LEADER_TORSO_COLOR = '#ffe066';
const LEADER_LEG_COLOR = '#ffb703';
const INSPECT_COLOR = '#4fd1ff';
const INSPECT_LINE_WIDTH = 3;

// One random hue for the torso, one for all legs (shared across every leg on
// a creature, not per-leg — a different color per leg reads as noise rather
// than as "this is one creature"). This is what makes each creature visually
// distinct in a crowd instead of everything blending into the same two tones.
function clampLength(value, segment) {
  return Math.min(segment.maxLength, Math.max(segment.minLength, value));
}

function randomBodyColor() {
  const hue = Math.floor(Math.random() * 360);
  const saturation = 55 + Math.random() * 25;
  const lightness = 45 + Math.random() * 15;
  return `hsl(${hue}, ${saturation.toFixed(0)}%, ${lightness.toFixed(0)}%)`;
}

// Builds a physics creature (torso + N genome-defined limbs, each a chain of
// 1-3 segments, each segment driven by its own tiny neural net) and gives
// every body in the creature a private collision group so creatures in a
// population never collide with each other.
export function createCreature(world, genome, { x = 400, y = 500 } = {}) {
  // `group` (unique + negative per creature) keeps a creature's own body parts
  // from colliding with each other. `category`/`mask` keeps different
  // creatures from colliding with each other while still landing on the
  // ground — without this, a shared population would physically shove one
  // another around, corrupting walk-cycle fitness. See collisionCategories.js.
  const group = Body.nextGroup(true);
  const collisionFilter = { group, category: CATEGORY_CREATURE, mask: CATEGORY_GROUND };

  const torsoColor = randomBodyColor();
  const legColor = randomBodyColor();

  const torso = Bodies.rectangle(x, y, TORSO_WIDTH, TORSO_HEIGHT, {
    friction: 0.8,
    collisionFilter,
    render: { fillStyle: torsoColor },
  });

  // Each limb is built torso-outward as a chain: segment 0 attaches to the
  // torso exactly like Phase 4's single-segment legs did, and every segment
  // after that attaches to the bottom of the one before it — so a limb with
  // 1 segment is physically identical to the old fixed-topology leg, and
  // limbs only get chain-jointed once mutation actually grows one.
  const segments = genome.body.limbs.flatMap((limbGenome) => {
    const attachX = limbGenome.attachFrac * TORSO_WIDTH;

    let parentBody = torso;
    let parentPointA = { x: attachX, y: TORSO_HEIGHT / 2 };
    let cursorY = y + TORSO_HEIGHT / 2;
    // The segment record for the previous segment built in this limb (null
    // for the first segment, which attaches to the torso, not a segment) —
    // lets each segment's brain read what the segment above it just did.
    let parentRecord = null;

    return limbGenome.segments.map((segmentGenome, segIndex) => {
      const isOscillate = segmentGenome.actuatorType === 'oscillate';
      // For 'rotate' segments the joint is pinned at length 0, exactly like
      // Phase 4's rigid legs. For 'oscillate' segments the joint instead
      // rests at a nonzero base length with room to extend/retract around
      // it — the segment spawns already offset by that gap so there's no
      // physics "pop" correcting an instant length change on the first tick.
      const baseLength = isOscillate ? segmentGenome.height * 0.4 : 0;
      const amplitude = segmentGenome.height * 0.5;

      const segment = Bodies.rectangle(
        x + attachX,
        cursorY + baseLength + segmentGenome.height / 2,
        segmentGenome.width,
        segmentGenome.height,
        {
          friction: 0.9,
          frictionAir: SEGMENT_FRICTION_AIR,
          collisionFilter,
          plugin: { groundContactCount: 0 },
          render: { fillStyle: legColor },
        },
      );

      const joint = Constraint.create({
        bodyA: parentBody,
        pointA: parentPointA,
        bodyB: segment,
        pointB: { x: 0, y: -segmentGenome.height / 2 },
        stiffness: 1,
        length: baseLength,
      });

      const brainStep = createBrain(limbGenome.weights[segIndex]);
      const phaseOffset = segmentGenome.angleOffset;
      const power = segmentGenome.power;
      const parent = parentBody; // captured before reassignment below, for jointAngle in update()

      cursorY += segmentGenome.height + baseLength;
      parentBody = segment;
      parentPointA = { x: 0, y: segmentGenome.height / 2 };

      const record = {
        body: segment,
        hip: joint,
        brainStep,
        phaseOffset,
        power,
        parent,
        parentRecord,
        lastOutput: 0,
        actuatorType: segmentGenome.actuatorType,
        baseLength,
        amplitude,
        minLength: Math.max(4, baseLength - amplitude),
        maxLength: baseLength + amplitude,
      };
      parentRecord = record;
      return record;
    });
  });

  World.add(world, [torso, ...segments.map((s) => s.body), ...segments.map((s) => s.hip)]);

  const startX = torso.position.x;
  let distanceTraveled = 0;
  let energyUsed = 0;
  // Vertical range of motion (lowest minus highest torso Y reached), not
  // "height above spawn" — most bodies actually settle *below* their spawn
  // point as legs absorb the initial fall, so a spawn-relative measure would
  // stay pinned near zero for almost the whole population and make the
  // Height fitness mode a near no-op. Range-of-motion instead rewards any
  // creature that visibly hops/bounces, spawn quirks aside.
  let minY = torso.position.y;
  let maxY = torso.position.y;
  // Worst tilt reached during the run, for the 'balanced' fitness mode's
  // stability penalty (see fitness.js) — tracked the same way as minY/maxY
  // above, unconditionally, so a creature that falls over and stops moving
  // still has its wipeout recorded rather than freezing mid-tilt.
  let maxAbsTorsoAngle = 0;
  let active = true;

  function update(elapsedSeconds) {
    distanceTraveled = torso.position.x - startX;
    minY = Math.min(minY, torso.position.y);
    maxY = Math.max(maxY, torso.position.y);
    maxAbsTorsoAngle = Math.max(maxAbsTorsoAngle, Math.abs(torso.angle));
    if (!active) return;

    // Shared across every segment this tick — torso state is the same for
    // all of them, and reading it once here (rather than per-segment) keeps
    // the cost of sensing independent of how many limbs/segments a creature
    // has evolved.
    const torsoAngle = clamp(torso.angle / MAX_TORSO_ANGLE, -1, 1);
    const torsoAngularVel = clamp(torso.angularVelocity * ANGVEL_SCALE, -1, 1);

    for (const segment of segments) {
      const phase = elapsedSeconds * 4 + segment.phaseOffset;
      // Same-tick cascade: since `segments` is always torso-to-tip ordered
      // within a limb, the parent segment (if any) has already run this tick
      // by the time its child reads `lastOutput` — this is live coordination,
      // not a one-tick-stale echo.
      const parentLastOutput = segment.parentRecord ? segment.parentRecord.lastOutput : 0;
      const groundContact = segment.body.plugin.groundContactCount > 0 ? 1 : 0;
      let output;

      if (segment.actuatorType === 'oscillate') {
        // Primary input is the joint's own current extension rather than an
        // angle — same input/output brain shape as 'rotate', just fed a
        // different first number, so a segment's weights stay meaningful if
        // actuatorType flips via mutation.
        const extension = (segment.hip.length - segment.baseLength) / segment.amplitude;
        output = segment.brainStep([
          extension,
          Math.sin(phase),
          Math.cos(phase),
          torsoAngle,
          torsoAngularVel,
          parentLastOutput,
          groundContact,
        ]);
        const target = clampLength(
          segment.baseLength + output * segment.amplitude * segment.power,
          segment,
        );
        segment.hip.length += (target - segment.hip.length) * OSCILLATE_LERP_RATE;
        segment.body.torque = 0;
      } else {
        const jointAngle = segment.body.angle - segment.parent.angle;
        output = segment.brainStep([
          jointAngle,
          Math.sin(phase),
          Math.cos(phase),
          torsoAngle,
          torsoAngularVel,
          parentLastOutput,
          groundContact,
        ]);
        segment.body.torque = output * TORQUE_SCALE * segment.power;
      }

      segment.lastOutput = output;
      energyUsed += Math.abs(output) * segment.power;
    }
  }

  function stop() {
    active = false;
    for (const segment of segments) {
      segment.body.torque = 0;
    }
  }

  let isLeader = false;

  // Recolors the creature to stand out as the current generation's leader
  // (or back to normal), so the front-runner is visually obvious at a glance.
  function setLeader(leader) {
    if (leader === isLeader) return;
    isLeader = leader;
    torso.render.fillStyle = leader ? LEADER_TORSO_COLOR : torsoColor;
    for (const segment of segments) {
      segment.body.render.fillStyle = leader ? LEADER_LEG_COLOR : legColor;
    }
  }

  let isInspected = false;

  // Outlines the creature (via Matter's per-body stroke, distinct from the
  // leader's fill recolor above) when the user has clicked it to inspect —
  // works in both the main render and the grid view, which reads the same
  // render.lineWidth/strokeStyle properties (see gridView.js's drawCell).
  function setInspected(inspected) {
    if (inspected === isInspected) return;
    isInspected = inspected;
    const lineWidth = inspected ? INSPECT_LINE_WIDTH : 0;
    torso.render.lineWidth = lineWidth;
    torso.render.strokeStyle = INSPECT_COLOR;
    for (const segment of segments) {
      segment.body.render.lineWidth = lineWidth;
      segment.body.render.strokeStyle = INSPECT_COLOR;
    }
  }

  return {
    torso,
    segments,
    update,
    stop,
    setLeader,
    setInspected,
    get distanceTraveled() {
      return distanceTraveled;
    },
    get energyUsed() {
      return energyUsed;
    },
    get peakHeight() {
      return maxY - minY;
    },
    get maxTiltAngle() {
      return maxAbsTorsoAngle;
    },
  };
}
