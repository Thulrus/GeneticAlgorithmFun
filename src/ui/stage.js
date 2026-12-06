import { CreatureSim, DT } from '../sim/creature.js';
import { drawCreature } from './draw.js';

// The stage: replays creatures (re-simulating them exactly as evolution
// scored them) and draws the world around them.

const THEMES = {
  day: {
    skyTop: '#6fb6e6', skyBottom: '#fde7c4', sun: '#fff4d6', far: '#9fc3d6', near: '#7fae9c',
    ground: '#5b4636', groundTop: '#7cc36a', groundEdge: '#4e8f45', marker: 'rgba(255,255,255,0.85)', ink: '#1d2433', stars: false,
  },
  moon: {
    skyTop: '#05060f', skyBottom: '#1b2140', sun: '#cfe3ff', far: '#2a3050', near: '#3a4166',
    ground: '#6d6f7c', groundTop: '#b9bcc8', groundEdge: '#8d909d', marker: 'rgba(255,255,255,0.75)', ink: '#e9edf5', stars: true,
  },
  ice: {
    skyTop: '#9fd3f0', skyBottom: '#eef8ff', sun: '#ffffff', far: '#c4dff0', near: '#a9cfe6',
    ground: '#7fb2d4', groundTop: '#e9f6ff', groundEdge: '#b7dcf2', marker: 'rgba(40,70,100,0.8)', ink: '#1d2433', stars: false,
  },
  dusk: {
    skyTop: '#3d3b78', skyBottom: '#f4a77a', sun: '#ffd9a0', far: '#7a6390', near: '#5b5578',
    ground: '#3f3346', groundTop: '#8a6d8c', groundEdge: '#6b5170', marker: 'rgba(255,255,255,0.85)', ink: '#1d2433', stars: false,
  },
};

export function themeFor(env) {
  if (env.gravity < 4) return THEMES.moon;
  if (env.friction < 0.3) return THEMES.ice;
  if (env.terrain === 'steps' || env.terrain === 'hurdles') return THEMES.dusk;
  return THEMES.day;
}

function hash(n) {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

export class Stage {
  constructor(canvas, { onSelect } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSelect = onSelect;
    this.entries = [];
    this.sims = [];
    this.speed = 1;
    this.paused = false;
    this.zoom = 1;
    this.cam = { x: 0, y: 1, ppm: 100 };
    this.acc = 0;
    this.selected = -1;
    this.focusIdx = -1;
    this.meta = {};
    this.flags = [];
    this.wallTime = 0;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom = Math.max(0.35, Math.min(3, this.zoom * Math.exp(-e.deltaY * 0.0012)));
    }, { passive: false });
    canvas.addEventListener('click', (e) => this.handleClick(e));
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.max(10, r.width);
    this.h = Math.max(10, r.height);
    this.dpr = dpr;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
  }

  setWorld(env, terrain) {
    this.env = env;
    this.terrain = terrain;
    this.theme = themeFor(env);
  }

  // entries: [{ design, genome, hue, label, solid, fitness }]
  // meta: { mode: 'generation'|'race'|'solo'|'demo', flags: [{x, label}] }
  load(entries, meta = {}) {
    this.entries = entries;
    this.meta = meta;
    this.sims = entries.map((e) => {
      const sim = new CreatureSim(e.design, e.genome, this.env, this.terrain);
      sim.prints = [];
      sim.wasTouching = sim.bones.map(() => false);
      return sim;
    });
    this.acc = 0;
    this.selected = meta.select ?? -1;
    this.focusIdx = 0;
    this.finishedAt = null;
    this.wallTime = 0;
    const f = this.sims[0];
    if (f && meta.snapCamera !== false) {
      this.cam.x = f.centerX();
      this.cam.y = this.terrain.heightAt(this.cam.x) + 1;
    }
  }

  get finished() {
    return this.sims.length > 0 && this.sims.every((s) => s.done);
  }

  get time() {
    return this.sims.length ? Math.max(...this.sims.map((s) => s.time)) : 0;
  }

  get focusSim() {
    return this.sims[this.focusIdx];
  }

  // Live standings, best first.
  standings() {
    const jump = this.env?.goal === 'jump';
    return this.sims
      .map((s, i) => ({ i, entry: this.entries[i], sim: s, score: jump ? s.maxClearance : s.distance }))
      .sort((a, b) => b.score - a.score);
  }

  update(dt) {
    if (!this.sims.length) return;
    this.wallTime += dt;
    if (!this.paused) {
      this.acc += Math.min(dt, 0.1) * this.speed;
      const t0 = performance.now();
      while (this.acc >= DT) {
        this.acc -= DT;
        for (const s of this.sims) {
          if (s.done) continue;
          s.step();
          // footprints: where a bone newly touches down
          for (let b = 0; b < s.bones.length; b++) {
            const bone = s.bones[b];
            if (bone.touching && !s.wasTouching[b]) {
              const p = bone.body.getPosition();
              const a = bone.body.getAngle();
              const dx = Math.cos(a) * bone.halfLen;
              const dy = Math.sin(a) * bone.halfLen;
              const x = dy < 0 ? p.x + dx : p.x - dx;
              s.prints.push({ x, t: s.time, b });
              if (s.prints.length > 300) s.prints.shift();
            }
            s.wasTouching[b] = bone.touching;
          }
        }
        if (performance.now() - t0 > 12) { this.acc = 0; break; } // too slow: drop frames, don't spiral
      }
      if (this.finished && this.finishedAt == null) this.finishedAt = this.wallTime;
    }
    // Who does the camera follow? The selected creature, else whoever's winning right now.
    if (this.selected >= 0 && this.sims[this.selected]) {
      this.focusIdx = this.selected;
    } else if (this.meta.follow != null) {
      this.focusIdx = this.meta.follow;
    } else {
      const st = this.standings();
      if (st.length) {
        // hysteresis so the camera doesn't flicker between two close runners
        const cur = this.sims[this.focusIdx];
        const leader = st[0];
        const curScore = cur ? (this.env.goal === 'jump' ? cur.maxClearance : cur.distance) : -Infinity;
        if (!cur || leader.score > curScore + 0.15) this.focusIdx = leader.i;
      }
    }
    const f = this.focusSim;
    if (f) {
      const tx = f.centerX() + (this.env.goal === 'jump' ? 0 : 0.8);
      const ty = Math.max(this.terrain.heightAt(tx) + 1.1, this.topY(f) - 1.2);
      const k = 1 - Math.exp(-dt * 3.5);
      this.cam.x += (tx - this.cam.x) * k;
      this.cam.y += (ty - this.cam.y) * k * 0.6;
    }
  }

  topY(sim) {
    let y = -Infinity;
    for (const b of sim.bones) y = Math.max(y, b.body.getPosition().y + b.halfLen);
    return y;
  }

  // world -> screen (css px)
  sx(x) { return (x - this.cam.x) * this.cam.ppm + this.w * 0.45; }
  sy(y) { return this.h * 0.62 - (y - this.cam.y) * this.cam.ppm; }

  handleClick(e) {
    if (!this.sims.length) return;
    const r = this.canvas.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const wx = (mx - this.w * 0.45) / this.cam.ppm + this.cam.x;
    const wy = (this.h * 0.62 - my) / this.cam.ppm + this.cam.y;
    let best = -1;
    let bestD = 0.25;
    this.sims.forEach((s, i) => {
      for (const b of s.bones) {
        const p = b.body.getPosition();
        const a = b.body.getAngle();
        const dx = Math.cos(a) * b.halfLen;
        const dy = Math.sin(a) * b.halfLen;
        const d = segDist(wx, wy, p.x - dx, p.y - dy, p.x + dx, p.y + dy) - b.r;
        if (d < bestD) { bestD = d; best = i; }
      }
    });
    this.selected = best === this.selected ? -1 : best;
    this.onSelect?.(this.selected);
  }

  render() {
    const { ctx, w, h, dpr } = this;
    const th = this.theme || THEMES.day;
    this.cam.ppm = Math.max(28, Math.min(260, (h / 5.2) * this.zoom));
    const ppm = this.cam.ppm;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // --- sky ---
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, th.skyTop);
    g.addColorStop(1, th.skyBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    if (th.stars) {
      for (let i = 0; i < 160; i++) {
        const x = ((hash(i) * w * 3 - this.cam.x * ppm * 0.02) % w + w) % w;
        const y = hash(i + 99) * h * 0.75;
        ctx.fillStyle = `rgba(255,255,255,${0.3 + hash(i + 7) * 0.7})`;
        ctx.fillRect(x, y, hash(i + 3) > 0.9 ? 2 : 1, hash(i + 3) > 0.9 ? 2 : 1);
      }
      // the Earth, hanging there
      ctx.fillStyle = '#4a86d8';
      ctx.beginPath(); ctx.arc(w * 0.8, h * 0.18, 34, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#6cc070';
      ctx.beginPath(); ctx.ellipse(w * 0.8 - 8, h * 0.18 - 6, 14, 9, 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(w * 0.8 + 12, h * 0.18 + 12, 9, 6, -0.3, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = th.sun;
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.arc(w * 0.78, h * 0.2, Math.min(w, h) * 0.07, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      this.drawClouds(ctx, w, h);
    }
    this.drawHills(ctx, w, h, th.far, 0.08, 0.5, 0.0035, 60);
    this.drawHills(ctx, w, h, th.near, 0.2, 0.62, 0.006, 40);

    // --- terrain ---
    const x0 = this.cam.x - (w * 0.45) / ppm - 1;
    const x1 = this.cam.x + (w * 0.55) / ppm + 1;
    const pts = this.terrain.points;
    ctx.beginPath();
    ctx.moveTo(this.sx(x0), h + 10);
    ctx.lineTo(this.sx(x0), this.sy(this.terrain.heightAt(x0)));
    for (const p of pts) if (p.x > x0 && p.x < x1) ctx.lineTo(this.sx(p.x), this.sy(p.y));
    ctx.lineTo(this.sx(x1), this.sy(this.terrain.heightAt(x1)));
    ctx.lineTo(this.sx(x1), h + 10);
    ctx.closePath();
    ctx.fillStyle = th.ground;
    ctx.fill();
    // grass/top layer
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(this.sx(x0), this.sy(this.terrain.heightAt(x0)));
    for (const p of pts) if (p.x > x0 && p.x < x1) ctx.lineTo(this.sx(p.x), this.sy(p.y));
    ctx.lineTo(this.sx(x1), this.sy(this.terrain.heightAt(x1)));
    ctx.lineJoin = 'round';
    ctx.strokeStyle = th.groundTop;
    ctx.lineWidth = Math.max(8, ppm * 0.18);
    ctx.stroke();
    // soil speckles
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let i = Math.floor(x0 * 3); i < x1 * 3; i++) {
      const x = i / 3 + hash(i) * 0.3;
      const y = this.terrain.heightAt(x) - 0.25 - hash(i + 0.5) * 1.6;
      ctx.beginPath(); ctx.arc(this.sx(x), this.sy(y), 1 + hash(i + 2) * 2.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    this.drawMarkers(ctx, x0, x1, th);
    for (const f of this.meta.flags || []) this.drawFlag(ctx, f, th);

    // --- footprints of the focused creature ---
    const focus = this.focusSim;
    if (focus && this.meta.mode !== 'demo') {
      for (const p of focus.prints) {
        const age = focus.time - p.t;
        ctx.fillStyle = `rgba(30,25,20,${Math.max(0.15, 0.55 - age * 0.02)})`;
        const y = this.terrain.heightAt(p.x);
        ctx.beginPath();
        ctx.ellipse(this.sx(p.x), this.sy(y) + 2, 4, 1.8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // --- creatures (world space) ---
    ctx.setTransform(ppm * dpr, 0, 0, -ppm * dpr, (w * 0.45 - this.cam.x * ppm) * dpr, (h * 0.62 + this.cam.y * ppm) * dpr);
    const px = 1 / ppm;
    const order = this.sims.map((_, i) => i);
    const solidOf = (i) => this.entries[i].solid || i === this.focusIdx || i === this.selected;
    order.sort((a, b) => (solidOf(a) ? 1 : 0) - (solidOf(b) ? 1 : 0) || (a === this.focusIdx) - (b === this.focusIdx));
    for (const i of order) {
      const s = this.sims[i];
      const e = this.entries[i];
      const solid = solidOf(i);
      drawCreature(ctx, s, {
        hue: e.hue,
        alpha: solid ? 1 : (this.meta.ghostAlpha ?? 0.3),
        ghost: !solid,
        highlight: i === this.focusIdx && this.meta.mode !== 'demo' && this.sims.length > 1,
        px,
        t: s.time,
      });
    }

    // --- labels (screen space) ---
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const tags = [];
    for (const i of order) {
      const e = this.entries[i];
      const s = this.sims[i];
      const show = e.label && (this.meta.mode === 'race' || i === this.focusIdx || i === this.selected);
      if (!show) continue;
      const score = this.env.goal === 'jump' ? s.maxClearance : s.distance;
      tags.push({ x: this.sx(s.centerX()), y: this.sy(this.topY(s) + 0.35), e, s, score });
    }
    // nudge overlapping name tags upward so they stay readable
    tags.sort((a, b) => b.y - a.y);
    const placed = [];
    for (const t of tags) {
      for (let guard = 0; guard < 12; guard++) {
        const hit = placed.find((p) => Math.abs(p.x - t.x) < 120 && Math.abs(p.y - t.y) < 24);
        if (!hit) break;
        t.y = hit.y - 24;
      }
      placed.push(t);
      this.drawTag(ctx, t.x, t.y, t.e.label, `${t.score.toFixed(1)} m`, t.e.hue, t.s.dead);
    }
  }

  drawClouds(ctx, w, h) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 7; i++) {
      const span = w + 300;
      const x = (((hash(i) * span - this.cam.x * this.cam.ppm * 0.05 + this.wallTime * 6 * (0.5 + hash(i + 1))) % span) + span) % span - 150;
      const y = h * (0.08 + hash(i + 4) * 0.3);
      const s = 0.6 + hash(i + 9);
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        ctx.ellipse(x + k * 26 * s, y + Math.sin(k * 2) * 6 * s, 30 * s, 16 * s, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawHills(ctx, w, h, color, parallax, base, freq, amp) {
    const off = this.cam.x * this.cam.ppm * parallax;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + 8; x += 8) {
      const X = (x + off) * freq;
      const y = h * base - (Math.sin(X) * 0.6 + Math.sin(X * 2.3 + 1.3) * 0.3 + Math.sin(X * 5.1 + 0.4) * 0.12) * amp
        + (this.cam.y - 1) * this.cam.ppm * parallax;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  }

  drawMarkers(ctx, x0, x1, th) {
    const jump = this.env.goal === 'jump';
    ctx.font = '600 12px "Space Grotesk", system-ui, sans-serif';
    ctx.textAlign = 'center';
    if (jump) {
      // height ruler at the start line
      const baseX = this.sx(-1.6);
      for (let m = 0.5; m <= 8; m += 0.5) {
        const y = this.sy(m);
        if (y < -20) break;
        ctx.strokeStyle = m % 1 === 0 ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.25)';
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.w, y); ctx.stroke();
        ctx.setLineDash([]);
        if (m % 1 === 0) {
          ctx.fillStyle = th.marker;
          ctx.fillText(`${m} m`, baseX, y - 4);
        }
      }
      return;
    }
    for (let m = Math.max(0, Math.ceil(x0)); m <= x1; m++) {
      const gy = this.terrain.heightAt(m);
      const X = this.sx(m);
      const Y = this.sy(gy);
      const major = m % 5 === 0;
      ctx.strokeStyle = th.marker;
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(X, Y + 2);
      ctx.lineTo(X, Y + (major ? 16 : 8));
      ctx.stroke();
      if (major) {
        ctx.fillStyle = th.marker;
        ctx.fillText(`${m} m`, X, Y + 30);
      }
    }
    // start line
    const sxp = this.sx(0);
    if (sxp > -20 && sxp < this.w + 20) {
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      const Y = this.sy(this.terrain.heightAt(0));
      for (let k = 0; k < 6; k++) {
        ctx.fillStyle = k % 2 ? 'rgba(30,30,30,0.5)' : 'rgba(255,255,255,0.8)';
        ctx.fillRect(sxp - 3, Y + 2 + k * 5, 6, 5);
      }
    }
  }

  drawFlag(ctx, f, th) {
    const jump = this.env.goal === 'jump';
    ctx.font = '600 12px "Space Grotesk", system-ui, sans-serif';
    if (jump) {
      const y = this.sy(f.x);
      ctx.strokeStyle = f.color || '#ffb547';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.w, y); ctx.stroke();
      ctx.fillStyle = f.color || '#ffb547';
      ctx.textAlign = 'left';
      ctx.fillText(f.label, 12, y - 6);
      return;
    }
    const X = this.sx(f.x);
    if (X < -100 || X > this.w + 100) return;
    const Y = this.sy(this.terrain.heightAt(f.x));
    const poleH = 70;
    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(X, Y - poleH); ctx.stroke();
    ctx.textAlign = 'left';
    const tw = ctx.measureText(f.label).width + 14;
    ctx.fillStyle = f.color || '#ffb547';
    ctx.beginPath();
    ctx.moveTo(X, Y - poleH);
    ctx.lineTo(X + tw, Y - poleH);
    ctx.lineTo(X + tw - 6, Y - poleH + 10);
    ctx.lineTo(X + tw, Y - poleH + 20);
    ctx.lineTo(X, Y - poleH + 20);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1d2433';
    ctx.fillText(f.label, X + 6, Y - poleH + 14);
  }

  drawTag(ctx, x, y, label, value, hue, dead) {
    ctx.font = '600 12px "Space Grotesk", system-ui, sans-serif';
    const text = `${label}  ${value}`;
    const tw = ctx.measureText(text).width + 16;
    const bx = Math.round(x - tw / 2);
    const by = Math.round(y - 26);
    ctx.fillStyle = 'rgba(15,20,32,0.82)';
    roundRect(ctx, bx, by, tw, 20, 10);
    ctx.fill();
    ctx.fillStyle = dead ? '#9aa' : `hsl(${hue}, 80%, 70%)`;
    ctx.beginPath(); ctx.arc(bx + 10, by + 10, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e9edf5';
    ctx.textAlign = 'left';
    ctx.fillText(text, bx + 18, by + 14);
    ctx.beginPath();
    ctx.moveTo(x - 5, by + 20); ctx.lineTo(x + 5, by + 20); ctx.lineTo(x, by + 26);
    ctx.fillStyle = 'rgba(15,20,32,0.82)';
    ctx.fill();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
