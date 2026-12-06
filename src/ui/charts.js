// Canvas charts for the evolution sidebar: fitness progress + lineage "Muller plot".
// No dependencies. Both charts size themselves from CSS (the canvas' layout box),
// handle devicePixelRatio, coalesce redraws with requestAnimationFrame, and keep
// all hover state / tooltips on the canvas itself.

const MUTED = '#8b97b0';
const MINT = '#5ee6c8';
const AMBER = '#ffb547';
const CARD = '#161d2c';
const MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
const SANS = "'Space Grotesk', system-ui, -apple-system, 'Segoe UI', sans-serif";
const EMPTY_TEXT = 'Waiting for the first generation…';

// ---------------------------------------------------------------- helpers

function niceStep(span, target) {
  if (!(span > 0)) return 1;
  const raw = span / Math.max(1, target);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / mag;
  const nf = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10;
  return nf * mag;
}

function fmtNum(v) {
  const a = Math.abs(v);
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  return v.toFixed(a < 1 && a > 0 ? 2 : 1);
}

function fmtTick(v, step) {
  const dec = step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(step) - 1e-9));
  const s = v.toFixed(dec);
  return s === '-0' ? '0' : s;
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

// Tooltip box drawn on the canvas next to (px, py), kept inside the canvas.
// parts: [{ text, color?, swatch? }] drawn left to right on one line.
function drawTooltip(ctx, W, H, px, py, parts) {
  ctx.save();
  ctx.font = `11px ${MONO}`;
  ctx.textBaseline = 'middle';
  const padX = 8;
  const sw = 10;
  let tw = 0;
  for (const p of parts) tw += (p.swatch ? sw : 0) + ctx.measureText(p.text).width;
  const bw = Math.ceil(tw + padX * 2);
  const bh = 22;
  let bx = px + 12;
  if (bx + bw > W - 2) bx = px - 12 - bw;
  if (bx < 2) bx = Math.max(2, Math.min(W - bw - 2, px - bw / 2));
  let by = py - bh - 10;
  if (by < 2) by = py + 14;
  if (by + bh > H - 2) by = H - bh - 2;
  roundRect(ctx, bx + 0.5, by + 0.5, bw, bh, 5);
  ctx.fillStyle = 'rgba(10, 14, 22, 0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();
  let x = bx + padX;
  const cy = by + bh / 2 + 0.5;
  for (const p of parts) {
    if (p.swatch) {
      ctx.fillStyle = p.swatch;
      ctx.beginPath();
      ctx.arc(x + 3.5, cy, 3.5, 0, Math.PI * 2);
      ctx.fill();
      x += sw;
    }
    ctx.fillStyle = p.color || '#e6ebf5';
    ctx.fillText(p.text, x, cy);
    x += ctx.measureText(p.text).width;
  }
  ctx.restore();
}

function drawEmpty(ctx, W, H) {
  ctx.save();
  ctx.fillStyle = MUTED;
  ctx.font = `12px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(EMPTY_TEXT, W / 2, H / 2);
  ctx.restore();
}

// Gen ticks along the bottom of a plot.
function drawGenAxis(ctx, L, T, pw, ph, g0, g1) {
  ctx.save();
  ctx.font = `10.5px ${MONO}`;
  ctx.fillStyle = MUTED;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  const span = Math.max(1, g1 - g0);
  const step = Math.max(1, niceStep(span, Math.max(2, Math.floor(pw / 64))));
  const y = T + ph + 5;
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 1;
  for (let g = Math.ceil(g0 / step) * step; g <= g1; g += step) {
    const x = L + ((g - g0) / span) * pw;
    if (x < L + 10 || x > L + pw - 6) continue;
    ctx.beginPath();
    ctx.moveTo(Math.round(x) + 0.5, T + ph);
    ctx.lineTo(Math.round(x) + 0.5, T + ph + 3);
    ctx.stroke();
    ctx.fillText(String(g), x, y);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(139,151,176,0.75)';
  ctx.fillText('gen', L, y);
  ctx.restore();
}

function drawMarker(ctx, x, T, ph) {
  ctx.save();
  const xx = Math.round(x) + 0.5;
  ctx.strokeStyle = 'rgba(10,14,22,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(xx, T);
  ctx.lineTo(xx, T + ph);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.beginPath();
  ctx.moveTo(xx - 4, T - 1);
  ctx.lineTo(xx + 4, T - 1);
  ctx.lineTo(xx, T + 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// Index in a gen-ascending history whose gen is nearest to g.
function nearestIndex(history, g) {
  let lo = 0;
  let hi = history.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (history[mid].gen <= g) lo = mid;
    else hi = mid;
  }
  return Math.abs(history[hi].gen - g) < Math.abs(history[lo].gen - g) ? hi : lo;
}

// ---------------------------------------------------------------- base

class CanvasChart {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = opts;
    this.W = 0;
    this.H = 0;
    this.dpr = 1;
    this.raf = 0;
    this.mouse = null; // {x, y} in CSS px, or null
    this.destroyed = false;

    this._onMove = (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
      this.schedule();
    };
    this._onLeave = () => {
      this.mouse = null;
      this.onLeave();
      this.schedule();
    };
    this._onClick = (e) => {
      const r = this.canvas.getBoundingClientRect();
      const gen = this.genAt(e.clientX - r.left, e.clientY - r.top);
      if (gen != null && this.opts.onPickGen) this.opts.onPickGen(gen);
    };
    canvas.addEventListener('pointermove', this._onMove);
    canvas.addEventListener('pointerleave', this._onLeave);
    canvas.addEventListener('click', this._onClick);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (this.destroyed) return;
        this.invalidate();
        this.schedule();
      });
    }
    // subclasses call this.resize() once their own fields exist
  }

  resize() {
    if (this.destroyed) return;
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const W = r.width;
    const H = r.height;
    const bw = Math.max(1, Math.round(W * dpr));
    const bh = Math.max(1, Math.round(H * dpr));
    if (this.canvas.width !== bw || this.canvas.height !== bh || dpr !== this.dpr || W !== this.W || H !== this.H) {
      this.W = W;
      this.H = H;
      this.dpr = dpr;
      this.canvas.width = bw;
      this.canvas.height = bh;
      this.invalidate();
      this.draw(); // synchronous: resizing clears the canvas
    }
  }

  schedule() {
    if (this.raf || this.destroyed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
    });
  }

  draw() {
    if (this.destroyed) return;
    if ((window.devicePixelRatio || 1) !== this.dpr) {
      this.resize();
      return;
    }
    const { ctx, W, H, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (W < 20 || H < 20) return;
    this.render(ctx, W, H);
  }

  destroy() {
    this.destroyed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ro.disconnect();
    this.canvas.removeEventListener('pointermove', this._onMove);
    this.canvas.removeEventListener('pointerleave', this._onLeave);
    this.canvas.removeEventListener('click', this._onClick);
  }

  // overridden
  invalidate() {}
  onLeave() {}
  genAt() { return null; }
  render() {}
}

// ---------------------------------------------------------------- ProgressChart

export class ProgressChart extends CanvasChart {
  constructor(canvas, opts = {}) {
    super(canvas, opts);
    this.history = [];
    this.unit = 'm';
    this.markGen = null;
    this.cacheKey = '';
    this.cols = null;
    this.canvas.style.cursor = 'crosshair';
    this.resize();
  }

  update(history, { unit = 'm', markGen = null } = {}) {
    this.history = history || [];
    this.unit = unit;
    this.markGen = markGen;
    this.schedule();
  }

  invalidate() { this.cacheKey = ''; }

  _frame() {
    const L = 46, R = 10, T = 8, B = 20;
    return { L, T, pw: Math.max(1, this.W - L - R), ph: Math.max(1, this.H - T - B) };
  }

  // Downsample to at most one column per pixel; cached per (length, last gen, width).
  _columns(pw) {
    const h = this.history;
    const N = h.length;
    const key = `${N}|${h[N - 1].gen}|${Math.floor(pw)}`;
    if (key === this.cacheKey) return this.cols;
    const C = Math.min(N, Math.max(2, Math.floor(pw)));
    const gen = new Float64Array(C);
    const best = new Float64Array(C);
    const rec = new Float64Array(C);
    const p10 = new Float64Array(C);
    const p90 = new Float64Array(C);
    const med = new Float64Array(C);
    let lo = 0;
    let hi = -Infinity;
    for (let c = 0; c < C; c++) {
      const a = Math.floor((c * N) / C);
      const b = Math.max(a + 1, Math.floor(((c + 1) * N) / C));
      let bb = -Infinity, rr = -Infinity, q9 = -Infinity, q1 = Infinity, mm = 0;
      for (let i = a; i < b; i++) {
        const s = h[i];
        if (s.best > bb) bb = s.best;
        if (s.record > rr) rr = s.record;
        if (s.p90 > q9) q9 = s.p90;
        if (s.p10 < q1) q1 = s.p10;
        mm += s.median;
      }
      gen[c] = h[(a + b - 1) >> 1].gen;
      best[c] = bb; rec[c] = rr; p10[c] = q1; p90[c] = q9; med[c] = mm / (b - a);
      if (q1 < lo) lo = q1;
      if (rr > hi) hi = rr;
      if (bb > hi) hi = bb;
    }
    if (!isFinite(hi)) hi = 1;
    let yMax = hi > 0 ? hi * 1.08 : hi + 0.08 * Math.max(1, hi - lo);
    if (yMax - lo < 1e-6) yMax = lo + 1;
    this.cols = { C, gen, best, rec, p10, p90, med, yMin: lo, yMax, g0: h[0].gen, g1: h[N - 1].gen };
    this.cacheKey = key;
    return this.cols;
  }

  _hoverIndex() {
    if (!this.mouse || this.history.length < 2) return -1;
    const { L, T, pw, ph } = this._frame();
    const { x, y } = this.mouse;
    if (x < L - 6 || x > L + pw + 6 || y < T - 4 || y > T + ph + 4) return -1;
    const h = this.history;
    const g0 = h[0].gen;
    const g1 = h[h.length - 1].gen;
    const g = g0 + Math.min(1, Math.max(0, (x - L) / pw)) * (g1 - g0);
    return nearestIndex(h, g);
  }

  genAt() {
    const i = this._hoverIndex();
    return i < 0 ? null : this.history[i].gen;
  }

  render(ctx, W, H) {
    const h = this.history;
    if (h.length < 2) return drawEmpty(ctx, W, H);
    const { L, T, pw, ph } = this._frame();
    const d = this._columns(pw);
    const { C, yMin, yMax, g0, g1 } = d;
    const gspan = Math.max(1e-9, g1 - g0);
    const X = (g) => L + ((g - g0) / gspan) * pw;
    const Y = (v) => T + (1 - (v - yMin) / (yMax - yMin)) * ph;
    const unit = this.unit ? ` ${this.unit}` : '';

    // y grid + labels
    ctx.save();
    ctx.font = `10.5px ${MONO}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const step = niceStep(yMax - yMin, Math.max(2, Math.min(5, Math.floor(ph / 34))));
    for (let v = Math.ceil(yMin / step) * step; v <= yMax + 1e-9; v += step) {
      const y = Math.round(Y(v)) + 0.5;
      const zero = Math.abs(v) < step * 1e-6;
      ctx.strokeStyle = zero ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(L, y);
      ctx.lineTo(L + pw, y);
      ctx.stroke();
      ctx.fillStyle = MUTED;
      ctx.fillText(fmtTick(v, step) + unit, L - 6, y);
    }
    ctx.restore();
    drawGenAxis(ctx, L, T, pw, ph, g0, g1);

    ctx.save();
    ctx.beginPath();
    ctx.rect(L - 1, T - 2, pw + 2, ph + 4);
    ctx.clip();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // p10..p90 band
    ctx.beginPath();
    for (let c = 0; c < C; c++) ctx.lineTo(X(d.gen[c]), Y(d.p90[c]));
    for (let c = C - 1; c >= 0; c--) ctx.lineTo(X(d.gen[c]), Y(d.p10[c]));
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, T, 0, T + ph);
    grad.addColorStop(0, 'rgba(94,230,200,0.22)');
    grad.addColorStop(1, 'rgba(94,230,200,0.10)');
    ctx.fillStyle = grad;
    ctx.fill();

    // record (dashed step)
    ctx.beginPath();
    ctx.moveTo(X(d.gen[0]), Y(d.rec[0]));
    for (let c = 1; c < C; c++) {
      const x = X(d.gen[c]);
      ctx.lineTo(x, Y(d.rec[c - 1]));
      ctx.lineTo(x, Y(d.rec[c]));
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // median
    ctx.beginPath();
    for (let c = 0; c < C; c++) ctx.lineTo(X(d.gen[c]), Y(d.med[c]));
    ctx.strokeStyle = MINT;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // best
    ctx.beginPath();
    for (let c = 0; c < C; c++) ctx.lineTo(X(d.gen[c]), Y(d.best[c]));
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // watched-generation marker
    if (this.markGen != null && this.markGen >= g0 && this.markGen <= g1) drawMarker(ctx, X(this.markGen), T, ph);

    // legend
    this._legend(ctx, L + 6, T + 4);

    // hover
    const i = this._hoverIndex();
    if (i >= 0) {
      const s = h[i];
      const x = X(s.gen);
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, T);
      ctx.lineTo(Math.round(x) + 0.5, T + ph);
      ctx.stroke();
      for (const [v, col] of [[s.median, MINT], [s.best, AMBER]]) {
        ctx.beginPath();
        ctx.arc(x, Y(v), 4, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = CARD;
        ctx.stroke();
      }
      ctx.restore();
      drawTooltip(ctx, W, H, x, Math.min(Y(s.best), this.mouse.y), [
        { text: `Gen ${s.gen}`, color: '#ffffff' },
        { text: ' · ', color: MUTED },
        { text: `best ${fmtNum(s.best)}${unit}`, swatch: AMBER },
        { text: ' · ', color: MUTED },
        { text: `median ${fmtNum(s.median)}${unit}`, swatch: MINT },
      ]);
    }
  }

  _legend(ctx, x, y) {
    ctx.save();
    ctx.font = `10.5px ${SANS}`;
    ctx.textBaseline = 'middle';
    const items = [
      { label: 'best', kind: 'dot', color: AMBER },
      { label: 'median', kind: 'dot', color: MINT },
      { label: 'record', kind: 'dash', color: 'rgba(255,255,255,0.6)' },
    ];
    let w = 8;
    for (const it of items) w += 12 + ctx.measureText(it.label).width + 10;
    w -= 4;
    roundRect(ctx, x, y, w, 17, 4);
    ctx.fillStyle = 'rgba(22,29,44,0.78)';
    ctx.fill();
    let cx = x + 7;
    const cy = y + 8.5;
    for (const it of items) {
      if (it.kind === 'dot') {
        ctx.fillStyle = it.color;
        ctx.beginPath();
        ctx.arc(cx + 3.5, cy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = it.color;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(cx - 1, cy + 0.5);
        ctx.lineTo(cx + 9, cy + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      cx += 12;
      ctx.fillStyle = MUTED;
      ctx.fillText(it.label, cx, cy);
      cx += ctx.measureText(it.label).width + 10;
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------- LineageChart

export class LineageChart extends CanvasChart {
  constructor(canvas, opts = {}) {
    super(canvas, opts);
    this.history = [];
    this.clades = new Map();
    this.markGen = null;
    this.layoutKey = '';
    this.lay = null;
    this.hoverId = null;
    this.canvas.style.cursor = 'crosshair';
    this.resize();
  }

  update(history, clades, { markGen = null } = {}) {
    this.history = history || [];
    this.clades = clades || new Map();
    this.markGen = markGen;
    this.schedule();
  }

  invalidate() { this.layoutKey = ''; }

  onLeave() { this._setHover(null); }

  _setHover(id) {
    if (id === this.hoverId) return;
    this.hoverId = id;
    if (this.opts.onHoverClade) this.opts.onHoverClade(id);
  }

  _frame() {
    const L = 34, R = 8, T = 6, B = 20;
    return { L, T, pw: Math.max(1, this.W - L - R), ph: Math.max(1, this.H - T - B) };
  }

  // Build the stacked, nested (Muller) layout. For every column and every clade
  // (in DFS order) we store the bottom of its lineage band (y0, as a 0..1 share)
  // and the lineage's total share (sub = own + all descendants). Each clade's
  // descendants are nested in the middle of its band, so a new mutant lineage
  // visibly grows out of its parent.
  _layout(pw, ph) {
    const h = this.history;
    const N = h.length;
    const key = `${N}|${h[N - 1].gen}|${this.clades.size}|${Math.floor(pw)}|${Math.floor(ph)}`;
    if (key === this.layoutKey) return this.lay;

    // --- tree + DFS order
    const ids = new Set(this.clades.keys());
    for (const s of h) for (const [cid] of s.clades) ids.add(cid);
    const kids = new Map();
    const roots = [];
    for (const id of ids) {
      const c = this.clades.get(id);
      const p = c ? c.parent : null;
      if (p == null || !ids.has(p)) roots.push(id);
      else {
        if (!kids.has(p)) kids.set(p, []);
        kids.get(p).push(id);
      }
    }
    const byId = (a, b) => a - b;
    roots.sort(byId);
    for (const arr of kids.values()) arr.sort(byId);
    const order = [];
    const parentIdx = [];
    const stack = [];
    for (let r = roots.length - 1; r >= 0; r--) stack.push([roots[r], -1]);
    while (stack.length) {
      const [id, pi] = stack.pop();
      const k = order.length;
      order.push(id);
      parentIdx.push(pi);
      const ch = kids.get(id);
      if (ch) for (let j = ch.length - 1; j >= 0; j--) stack.push([ch[j], k]);
    }
    const n = order.length;
    const idx = new Map(order.map((id, k) => [id, k]));

    // --- columns (≤ one per pixel)
    const C = Math.min(N, Math.max(2, Math.floor(pw)));
    const colIdx = new Int32Array(C);
    for (let c = 0; c < C; c++) colIdx[c] = Math.round((c * (N - 1)) / (C - 1));
    const g0 = h[0].gen;
    const g1 = h[N - 1].gen;
    const xs = new Float32Array(C);
    for (let c = 0; c < C; c++) xs[c] = ((h[colIdx[c]].gen - g0) / Math.max(1e-9, g1 - g0)) * pw;

    const y0 = new Float32Array(n * C);
    const sub = new Float32Array(n * C);
    const own = new Float32Array(n * C);
    const first = new Int32Array(n).fill(-1);
    const last = new Int32Array(n).fill(-1);
    const peak = new Float32Array(n);
    const peakCol = new Int32Array(n);
    const o = new Float32Array(n);
    const s = new Float32Array(n);
    const cur = new Float32Array(n);
    for (let c = 0; c < C; c++) {
      const sm = h[colIdx[c]];
      o.fill(0);
      let tot = 0;
      for (const [, cnt] of sm.clades) tot += cnt;
      tot = tot || 1;
      for (const [cid, cnt] of sm.clades) {
        const k = idx.get(cid);
        if (k !== undefined) o[k] = cnt / tot;
      }
      s.set(o);
      for (let k = n - 1; k > 0; k--) if (parentIdx[k] >= 0) s[parentIdx[k]] += s[k];
      let rootCur = 0;
      for (let k = 0; k < n; k++) {
        const p = parentIdx[k];
        let b;
        if (p < 0) { b = rootCur; rootCur += s[k]; }
        else { b = cur[p]; cur[p] += s[k]; }
        cur[k] = b + o[k] / 2;
        const j = k * C + c;
        y0[j] = b;
        sub[j] = s[k];
        own[j] = o[k];
        if (s[k] > 0) {
          if (first[k] < 0) first[k] = c;
          last[k] = c;
        }
        if (o[k] > peak[k]) { peak[k] = o[k]; peakCol[k] = c; }
      }
    }

    const lay = { n, C, order, parentIdx, idx, xs, y0, sub, own, first, last, peak, colIdx, g0, g1, labels: [] };
    lay.labels = this._placeLabels(lay, pw, ph);
    this.lay = lay;
    this.layoutKey = key;
    return lay;
  }

  // Own (non-descendant) region of clade k at column c, in share units: one
  // piece, or two equal halves around its nested descendants.
  _ownPieces(lay, k, c) {
    const j = k * lay.C + c;
    const b = lay.y0[j];
    const o = lay.own[j];
    const rest = lay.sub[j] - o;
    if (rest < 1e-6) return [[b, b + o]];
    return [[b, b + o / 2], [b + o / 2 + rest, b + lay.sub[j]]];
  }

  _ownContains(lay, k, c, lo, hi) {
    for (const [a, b] of this._ownPieces(lay, k, c)) if (a <= lo && b >= hi) return true;
    return false;
  }

  _placeLabels(lay, pw, ph) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `600 11px ${SANS}`;
    const out = [];
    const taken = [];
    const cand = [];
    for (let k = 0; k < lay.n; k++) if (lay.peak[k] >= 0.25) cand.push(k);
    cand.sort((a, b) => lay.peak[b] - lay.peak[a]);
    const colAtX = (x) => {
      // xs ascending
      let lo = 0, hi = lay.C - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (lay.xs[m] <= x) lo = m; else hi = m; }
      return [lo, hi];
    };
    for (const k of cand) {
      const c = this.clades.get(lay.order[k]);
      if (!c || !c.name) continue;
      const tw = ctx.measureText(c.name).width;
      if (tw + 8 > pw) continue;
      // candidate (column, piece) pairs ordered by thickness
      const cands = [];
      for (let col = Math.max(0, lay.first[k]); col <= lay.last[k] && col >= 0; col++) {
        for (const [lo, hi] of this._ownPieces(lay, k, col)) {
          const th = (hi - lo) * ph;
          if (th < 14) continue;
          cands.push([col, th, (lo + hi) / 2]);
          // also try hugging either edge of the piece, which survives tapering bands
          if (th >= 22) {
            const m = 9 / ph;
            cands.push([col, th - 0.5, lo + m], [col, th - 0.5, hi - m]);
          }
        }
      }
      cands.sort((a, b) => b[1] - a[1]);
      const halfH = 7 / ph;
      let placed = null;
      for (let t = 0; t < Math.min(cands.length, 240) && !placed; t++) {
        const [col, , cy] = cands[t];
        const cx = Math.max(tw / 2 + 4, Math.min(pw - tw / 2 - 4, lay.xs[col]));
        // every column under the text must hold the text's vertical extent
        const [, a] = colAtX(cx - tw / 2);
        const [b] = colAtX(cx + tw / 2);
        let ok = true;
        for (let q = a; q <= b && ok; q++) ok = this._ownContains(lay, k, q, cy - halfH, cy + halfH);
        if (!ok) continue;
        const box = [cx - tw / 2 - 3, cx + tw / 2 + 3, cy - halfH, cy + halfH];
        if (taken.some((r) => r[0] < box[1] && box[0] < r[1] && r[2] < box[3] && box[2] < r[3])) continue;
        taken.push(box);
        placed = { k, text: c.name, x: cx, y: cy };
      }
      if (placed) out.push(placed);
    }
    ctx.restore();
    return out;
  }

  // Path of clade k's lineage band in pixel space; smooth curves between columns.
  _bandPath(ctx, lay, k, L, T, pw, ph) {
    const C = lay.C;
    const a = Math.max(0, lay.first[k] - 1);
    const b = Math.min(C - 1, lay.last[k] + 1);
    const base = k * C;
    const Y = (v) => T + (1 - v) * ph;
    const smooth = pw / Math.max(1, b - a) > 3;
    ctx.beginPath();
    let px = L + lay.xs[a];
    let py = Y(lay.y0[base + a] + lay.sub[base + a]);
    ctx.moveTo(px, py);
    for (let c = a + 1; c <= b; c++) {
      const x = L + lay.xs[c];
      const y = Y(lay.y0[base + c] + lay.sub[base + c]);
      if (smooth) { const m = (px + x) / 2; ctx.bezierCurveTo(m, py, m, y, x, y); }
      else ctx.lineTo(x, y);
      px = x; py = y;
    }
    py = Y(lay.y0[base + b]);
    ctx.lineTo(px, py);
    for (let c = b - 1; c >= a; c--) {
      const x = L + lay.xs[c];
      const y = Y(lay.y0[base + c]);
      if (smooth) { const m = (px + x) / 2; ctx.bezierCurveTo(m, py, m, y, x, y); }
      else ctx.lineTo(x, y);
      px = x; py = y;
    }
    ctx.closePath();
  }

  _hit() {
    if (!this.mouse || this.history.length < 2 || !this.lay) return null;
    const { L, T, pw, ph } = this._frame();
    const { x, y } = this.mouse;
    if (x < L - 4 || x > L + pw + 4 || y < T || y > T + ph) return null;
    const lay = this.lay;
    const rx = Math.min(pw, Math.max(0, x - L));
    let lo = 0, hi = lay.C - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (lay.xs[m] <= rx) lo = m; else hi = m; }
    const c = rx - lay.xs[lo] < lay.xs[hi] - rx ? lo : hi;
    const v = 1 - (y - T) / ph;
    let k = -1;
    for (let q = lay.n - 1; q >= 0; q--) {
      const j = q * lay.C + c;
      if (lay.sub[j] > 0 && v >= lay.y0[j] && v <= lay.y0[j] + lay.sub[j]) { k = q; break; }
    }
    return { c, k, gen: this.history[lay.colIdx[c]].gen };
  }

  genAt() {
    const hit = this._hit();
    return hit ? hit.gen : null;
  }

  render(ctx, W, H) {
    const h = this.history;
    if (h.length < 2) {
      this._setHover(null);
      return drawEmpty(ctx, W, H);
    }
    const { L, T, pw, ph } = this._frame();
    const lay = this._layout(pw, ph);
    const hit = this._hit();
    const hk = hit && hit.k >= 0 ? hit.k : -1;
    this._setHover(hk >= 0 ? lay.order[hk] : null);

    // y labels
    ctx.save();
    ctx.font = `10.5px ${MONO}`;
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of [0, 0.5, 1]) ctx.fillText(`${v * 100}%`, L - 5, T + (1 - v) * ph);
    ctx.restore();
    drawGenAxis(ctx, L, T, pw, ph, lay.g0, lay.g1);

    // bands, painter's order (ancestors first; descendants nest on top)
    ctx.save();
    ctx.beginPath();
    ctx.rect(L, T, pw, ph);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.fillRect(L, T, pw, ph);
    ctx.lineJoin = 'round';
    const sep = pw / lay.C >= 2;
    for (let k = 0; k < lay.n; k++) {
      if (lay.first[k] < 0) continue;
      const c = this.clades.get(lay.order[k]);
      const hue = c ? c.hue : (lay.order[k] * 47) % 360;
      this._bandPath(ctx, lay, k, L, T, pw, ph);
      ctx.fillStyle = `hsl(${hue}, 70%, 60%)`;
      ctx.fill();
      if (sep) {
        ctx.strokeStyle = 'rgba(16,22,34,0.45)';
        ctx.lineWidth = 0.75;
        ctx.stroke();
      }
    }
    // soft vertical shading for depth
    const g = ctx.createLinearGradient(0, T, 0, T + ph);
    g.addColorStop(0, 'rgba(255,255,255,0.07)');
    g.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = g;
    ctx.fillRect(L, T, pw, ph);

    // hover highlight: dim everything, then re-light the hovered clade's own region
    if (hk >= 0) {
      ctx.fillStyle = 'rgba(16,22,34,0.55)';
      ctx.fillRect(L, T, pw, ph);
      const c = this.clades.get(lay.order[hk]);
      const hue = c ? c.hue : (lay.order[hk] * 47) % 360;
      ctx.save();
      this._bandPath(ctx, lay, hk, L, T, pw, ph);
      ctx.fillStyle = `hsl(${hue}, 78%, 64%)`;
      ctx.fill();
      // repaint its descendants (nested inside, contiguous in DFS order) dimmed
      for (let q = hk + 1; q < lay.n && this._isDesc(lay, q, hk); q++) {
        if (lay.first[q] < 0) continue;
        const cq = this.clades.get(lay.order[q]);
        this._bandPath(ctx, lay, q, L, T, pw, ph);
        ctx.fillStyle = `hsl(${cq ? cq.hue : 0}, 70%, 60%)`;
        ctx.fill();
        ctx.fillStyle = 'rgba(16,22,34,0.55)';
        ctx.fill();
      }
      if (!(hk + 1 < lay.n && lay.parentIdx[hk + 1] === hk)) {
        this._bandPath(ctx, lay, hk, L, T, pw, ph);
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
    if (this.markGen != null && this.markGen >= lay.g0 && this.markGen <= lay.g1) {
      drawMarker(ctx, L + ((this.markGen - lay.g0) / Math.max(1e-9, lay.g1 - lay.g0)) * pw, T, ph);
    }

    // labels
    ctx.save();
    ctx.font = `600 11px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1;
    for (const lb of lay.labels) {
      ctx.fillStyle = hk >= 0 && lb.k !== hk ? 'rgba(255,255,255,0.45)' : '#ffffff';
      ctx.fillText(lb.text, L + lb.x, T + (1 - lb.y) * ph + 0.5);
    }
    ctx.restore();

    if (hit) {
      const x = L + lay.xs[hit.c];
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, T);
      ctx.lineTo(Math.round(x) + 0.5, T + ph);
      ctx.stroke();
      ctx.restore();
      if (hk >= 0) {
        const j = hk * lay.C + hit.c;
        const c = this.clades.get(lay.order[hk]);
        const name = (c && c.name) || `Clade ${lay.order[hk]}`;
        const pct = (v) => (v > 0 && v < 0.01 ? '<1' : Math.round(v * 100));
        const parts = [
          { text: name, color: '#ffffff', swatch: `hsl(${c ? c.hue : 0}, 70%, 60%)` },
          { text: ` · ${pct(lay.own[j])}% at gen ${hit.gen}`, color: '#e6ebf5' },
        ];
        if (lay.sub[j] - lay.own[j] > 0.005) parts.push({ text: ` · lineage ${pct(lay.sub[j])}%`, color: MUTED });
        if (c && c.extinct && c.extinct <= hit.gen) parts.push({ text: ' · extinct', color: MUTED });
        drawTooltip(ctx, W, H, this.mouse.x, this.mouse.y, parts);
      } else {
        drawTooltip(ctx, W, H, this.mouse.x, this.mouse.y, [{ text: `Gen ${hit.gen}`, color: '#ffffff' }]);
      }
    }
  }

  _isDesc(lay, q, anc) {
    let p = lay.parentIdx[q];
    while (p >= 0) {
      if (p === anc) return true;
      p = lay.parentIdx[p];
    }
    return false;
  }
}
