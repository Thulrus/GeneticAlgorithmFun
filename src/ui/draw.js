import { morphedNodes } from '../sim/creature.js';
import { DEFAULT_THICK, HEAD_RADIUS } from '../sim/designs.js';

// Drawing helpers shared by the stage, the editor and the hall of fame.
// All functions expect `ctx` already transformed into world space
// (meters, y up), e.g. ctx.setTransform(ppm, 0, 0, -ppm, ox, oy).

export function cladeColors(hue, { dead = false } = {}) {
  if (dead) return { fill: 'hsl(220, 8%, 62%)', edge: 'hsl(220, 10%, 32%)', joint: 'hsl(220, 10%, 26%)' };
  return {
    fill: `hsl(${hue}, 72%, 62%)`,
    edge: `hsl(${hue}, 55%, 28%)`,
    joint: `hsl(${hue}, 60%, 20%)`,
  };
}

function capsule(ctx, x1, y1, x2, y2, r, fill, edge, edgeW) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = edge;
  ctx.lineWidth = r * 2 + edgeW * 2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.strokeStyle = fill;
  ctx.lineWidth = r * 2;
  ctx.stroke();
}

// sim: a CreatureSim. opts: { hue, alpha, ghost, dead, highlight, t }
export function drawCreature(ctx, sim, opts = {}) {
  const hue = opts.hue ?? 30;
  const dead = opts.dead ?? sim.dead;
  const col = cladeColors(hue, { dead });
  const px = opts.px || 0.02; // one screen pixel in meters
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;

  if (opts.highlight) {
    ctx.shadowColor = `hsla(${hue}, 100%, 70%, 0.9)`;
    ctx.shadowBlur = 18;
  }
  const edgeW = opts.ghost ? px * 0.5 : px * 1.6;
  // limbs first, torso (bone 0) last so it sits on top
  for (let i = sim.bones.length - 1; i >= 0; i--) {
    const b = sim.bones[i];
    const p = b.body.getPosition();
    const a = b.body.getAngle();
    const c = Math.cos(a) * b.halfLen;
    const s = Math.sin(a) * b.halfLen;
    const fill = i === 0 ? col.fill : col.fill;
    capsule(ctx, p.x - c, p.y - s, p.x + c, p.y + s, b.r, fill, col.edge, edgeW);
  }
  ctx.shadowBlur = 0;

  if (!opts.ghost) {
    ctx.fillStyle = col.joint;
    for (const j of sim.joints) {
      const an = j.joint.getAnchorA();
      ctx.beginPath();
      ctx.arc(an.x, an.y, Math.max(0.022, px * 2.2), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (sim.headBone >= 0) {
    const hb = sim.bones[sim.headBone].body;
    const hp = hb.getWorldPoint({ x: sim.headLocal, y: 0 });
    drawHead(ctx, hp.x, hp.y, HEAD_RADIUS, col, edgeW, {
      dead,
      ghost: opts.ghost,
      vx: sim.torso.getLinearVelocity().x,
      vy: sim.torso.getLinearVelocity().y,
      t: opts.t ?? sim.time,
    });
  }
  ctx.restore();
}

function drawHead(ctx, x, y, r, col, edgeW, { dead, ghost, vx = 0, vy = 0, t = 0 }) {
  ctx.fillStyle = col.edge;
  ctx.beginPath();
  ctx.arc(x, y, r + edgeW, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = col.fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  if (ghost) return;
  // googly eyes, looking where the creature is going (and wobbling a bit)
  const er = r * 0.36;
  const look = Math.atan2(vy, vx);
  const lookMag = Math.min(1, Math.hypot(vx, vy) * 0.6);
  for (const side of [-1, 1]) {
    const ex = x + side * r * 0.38 + r * 0.18;
    const ey = y + r * 0.22;
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = r * 0.08;
    ctx.beginPath();
    ctx.arc(ex, ey, er, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (dead) {
      ctx.beginPath();
      const d = er * 0.55;
      ctx.moveTo(ex - d, ey - d); ctx.lineTo(ex + d, ey + d);
      ctx.moveTo(ex - d, ey + d); ctx.lineTo(ex + d, ey - d);
      ctx.stroke();
    } else {
      const wob = Math.sin(t * 17 + side * 2) * 0.25;
      const px = ex + Math.cos(look + wob) * er * 0.45 * (0.4 + lookMag);
      const py = ey + Math.sin(look + wob) * er * 0.45 * (0.4 + lookMag) - er * 0.1;
      ctx.fillStyle = '#111';
      ctx.beginPath();
      ctx.arc(px, py, er * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// Draw a design's rest pose (optionally morphed by a genome) fitted into a
// box on a plain 2D canvas (screen coords). Used for thumbnails.
export function drawPoseThumb(ctx, design, genome, hue, x, y, w, h) {
  const nodes = morphedNodes(design, genome);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const pad = HEAD_RADIUS;
  for (const n of nodes) {
    minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
    minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
  }
  minX -= pad; maxX += pad; minY -= pad; maxY += pad;
  const s = Math.min(w / (maxX - minX), h / (maxY - minY));
  const ox = x + w / 2 - ((minX + maxX) / 2) * s;
  const oy = y + h / 2 + ((minY + maxY) / 2) * s;
  ctx.save();
  ctx.setTransform(ctx.getTransform().multiply(new DOMMatrix([s, 0, 0, -s, ox, oy])));
  const col = cladeColors(hue);
  const px = 1 / s;
  for (let i = design.bones.length - 1; i >= 0; i--) {
    const b = design.bones[i];
    const a = nodes[b.a];
    const c = nodes[b.b];
    capsule(ctx, a.x, a.y, c.x, c.y, (b.thick || DEFAULT_THICK) / 2, col.fill, col.edge, px * 1.2);
  }
  if (design.head >= 0) {
    const n = nodes[design.head];
    drawHead(ctx, n.x, n.y, HEAD_RADIUS, col, px * 1.2, {});
  }
  ctx.restore();
}
