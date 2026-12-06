import './editor.css';
import { PRESETS, validateDesign, deriveJoints, DEFAULT_THICK, HEAD_RADIUS, cloneDesign } from '../sim/designs.js';
import { CreatureSim, specFor } from '../sim/creature.js';
import { randomGenome } from '../sim/genome.js';
import { makeTerrain } from '../sim/terrain.js';
import { envFor } from '../sim/challenges.js';
import { drawCreature } from './draw.js';

// The creature editor: draw a skeleton, see where the muscles go, give it a
// quick wiggle with a random brain, then hand it to evolution.

const MIN_THICK = 0.04;
const MAX_THICK = 0.4;
const SNAP = 0.05;          // grid snap (m)
const MIN_Y = 0.02;         // nodes can't sink below this
const HIT_NODE = 12;        // px
const MIN_BONE_LEN = 0.08;  // m
const WIGGLE_PERIOD = 4;    // s of sim time per random brain
const MAX_HISTORY = 200;

const COL = {
  bg: '#13213a',
  gridMinor: 'rgba(150, 190, 255, 0.07)',
  gridMajor: 'rgba(150, 190, 255, 0.15)',
  bone: '#5ee6c8',
  torso: '#86f0d8',
  edge: '#0a1426',
  joint: '#ffb547',
  node: '#ffffff',
  danger: '#ff6b6b',
  head: '#a6f5e3',
};

const TOOLS = [
  { id: 'draw', label: 'Draw bones', key: 'B', icon: '✎', hint: 'Press and drag to draw a bone. Start or end on a dot (or a bone) to connect.' },
  { id: 'move', label: 'Move', key: 'V', icon: '✥', hint: 'Drag dots around. Snaps to a 5 cm grid — hold Shift to place freely. Drop a dot on another to merge them.' },
  { id: 'delete', label: 'Delete', key: 'E', icon: '✕', hint: 'Click a bone or dot to delete it. Right-click deletes in any tool.' },
  { id: 'head', label: 'Head', key: 'H', icon: '☻', hint: 'Click a dot to put the head there. Click the head again to remove it.' },
  { id: 'thick', label: 'Thickness', key: 'W', icon: '⇕', hint: 'Scroll over a bone, or drag up / down on it, to make it thicker or thinner.' },
  { id: 'torso', label: 'Torso', key: 'T', icon: '◆', hint: 'Click a bone to make it the torso. The brain feels which way the torso is tilting.' },
];

let flatTerrain = null;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const round3 = (v) => Math.round(v * 1000) / 1000;

function el(tag, cls, attrs = {}, children = []) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v);
  }
  for (const c of children) if (c) e.append(c);
  return e;
}

// Drop self-bones, duplicate bones and unused nodes; remap indices.
function normalize(d) {
  const seen = new Set();
  d.bones = d.bones.filter((b) => {
    if (b.a === b.b) return false;
    const k = b.a < b.b ? `${b.a},${b.b}` : `${b.b},${b.a}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const used = new Set();
  for (const b of d.bones) { used.add(b.a); used.add(b.b); }
  const map = new Map();
  const nodes = [];
  d.nodes.forEach((n, i) => {
    if (used.has(i)) { map.set(i, nodes.length); nodes.push(n); }
  });
  d.bones = d.bones.map((b) => ({ a: map.get(b.a), b: map.get(b.b), thick: b.thick ?? DEFAULT_THICK }));
  d.head = d.head >= 0 && map.has(d.head) ? map.get(d.head) : -1;
  d.nodes = nodes;
  return d;
}

function capsule(ctx, x1, y1, x2, y2, r, fill, edge, edgeW) {
  ctx.lineCap = 'round';
  if (edge) {
    ctx.strokeStyle = edge;
    ctx.lineWidth = r * 2 + edgeW * 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.strokeStyle = fill;
  ctx.lineWidth = r * 2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function pill(ctx, x, y, text, { bg = 'rgba(8, 14, 28, 0.78)', fg = '#e9edf5', font = '600 11px "Space Grotesk", system-ui, sans-serif' } = {}) {
  ctx.font = font;
  const w = ctx.measureText(text).width + 12;
  const h = 18;
  ctx.fillStyle = bg;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - w / 2, y - h / 2, w, h, 9);
  else ctx.rect(x - w / 2, y - h / 2, w, h);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
}

export function mountEditor(host, initialDesign, { onDone, onCancel } = {}) {
  // ---------- state ----------
  const src = cloneDesign(initialDesign || { nodes: [], bones: [], head: -1 });
  const d = {
    nodes: (src.nodes || []).map((n) => ({ x: +n.x, y: +n.y })),
    bones: (src.bones || []).map((b) => ({ a: b.a, b: b.b, thick: b.thick ?? DEFAULT_THICK })),
    head: src.head ?? -1,
  };
  if (src.jointLimit) d.jointLimit = src.jointLimit;
  normalize(d);
  let name = src.id === 'custom' && src.name ? src.name : 'My Creature';

  let tool = 'draw';
  let undoStack = [];
  let redoStack = [];
  let gesture = null;
  let hover = null;      // { type: 'node'|'bone', i, px, py }
  let pointer = null;    // { px, py, shift }
  let wiggle = null;     // { sim, camX, n }
  let dirty = true;
  let destroyed = false;
  let raf = 0;
  let wheelAcc = 0;
  let wheelT = 0;
  let toastTimer = 0;

  // view
  let W = 600;
  let H = 400;
  let dpr = 1;
  let ppm = 180;
  let ox = 300;
  let oy = 380;

  const snapshot = () => JSON.stringify({ nodes: d.nodes, bones: d.bones, head: d.head, jointLimit: d.jointLimit });
  function restore(s) {
    const o = JSON.parse(s);
    d.nodes = o.nodes; d.bones = o.bones; d.head = o.head;
    if (o.jointLimit) d.jointLimit = o.jointLimit; else delete d.jointLimit;
  }
  function pushUndo(s) {
    undoStack.push(s);
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack = [];
  }
  function commit(fn) {
    stopWiggle();
    const before = snapshot();
    if (fn(d) === false) { restore(before); return false; }
    normalize(d);
    if (snapshot() !== before) pushUndo(before);
    changed();
    return true;
  }
  function undo() {
    if (gesture || !undoStack.length) return;
    stopWiggle();
    redoStack.push(snapshot());
    restore(undoStack.pop());
    changed();
  }
  function redo() {
    if (gesture || !redoStack.length) return;
    stopWiggle();
    undoStack.push(snapshot());
    restore(redoStack.pop());
    changed();
  }

  function exportDesign() {
    const c = normalize(JSON.parse(snapshot()));
    const out = {
      id: 'custom',
      name: name.trim() || 'My Creature',
      blurb: 'Hand-built in the creature editor.',
      nodes: c.nodes.map((n) => ({ x: round3(n.x), y: round3(n.y) })),
      bones: c.bones.map((b) => ({ a: b.a, b: b.b, thick: round3(b.thick ?? DEFAULT_THICK) })),
      head: c.head,
    };
    if (c.jointLimit) out.jointLimit = c.jointLimit;
    return out;
  }

  // ---------- DOM ----------
  const root = el('div', 'ed-root');
  const toolbar = el('div', 'ed-toolbar');
  const toolBtns = {};
  const toolGroup = el('div', 'ed-group ed-tools', { role: 'toolbar', 'aria-label': 'Editing tools' });
  for (const t of TOOLS) {
    const b = el('button', 'ed-tool', { type: 'button', title: `${t.label} (${t.key})`, 'data-tool': t.id }, [
      el('span', 'ed-ico', { text: t.icon, 'aria-hidden': 'true' }),
      el('span', 'ed-lbl', { text: t.label }),
      el('kbd', 'ed-kbd', { text: t.key }),
    ]);
    b.addEventListener('click', () => setTool(t.id));
    toolBtns[t.id] = b;
    toolGroup.append(b);
  }
  const undoBtn = el('button', 'ed-btn ed-icon-btn', { type: 'button', title: 'Undo (Ctrl+Z)', 'aria-label': 'Undo', text: '↶' });
  const redoBtn = el('button', 'ed-btn ed-icon-btn', { type: 'button', title: 'Redo (Ctrl+Shift+Z)', 'aria-label': 'Redo', text: '↷' });
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);

  const presetSel = el('select', 'ed-select', { title: 'Replace the drawing with a starting skeleton', 'aria-label': 'Start from a preset' });
  presetSel.append(el('option', '', { value: '', text: 'Start from…' }));
  presetSel.append(el('option', '', { value: '__blank', text: 'Blank' }));
  for (const p of PRESETS) presetSel.append(el('option', '', { value: p.id, text: p.name }));
  presetSel.addEventListener('change', () => {
    const v = presetSel.value;
    presetSel.value = '';
    presetSel.blur();
    if (!v) return;
    if (v === '__blank') { clearAll(); return; }
    const p = PRESETS.find((x) => x.id === v);
    if (!p) return;
    commit((dd) => {
      const c = cloneDesign(p);
      dd.nodes = c.nodes.map((n) => ({ x: n.x, y: n.y }));
      dd.bones = c.bones.map((b) => ({ a: b.a, b: b.b, thick: b.thick ?? DEFAULT_THICK }));
      dd.head = c.head ?? -1;
      if (c.jointLimit) dd.jointLimit = c.jointLimit; else delete dd.jointLimit;
    });
    fit();
  });
  const clearBtn = el('button', 'ed-btn', { type: 'button', title: 'Erase everything', text: 'Clear' });
  clearBtn.addEventListener('click', clearAll);
  const flipBtn = el('button', 'ed-btn', { type: 'button', title: 'Flip the creature left ↔ right (F)', text: '⇋ Flip' });
  flipBtn.addEventListener('click', flip);

  const wiggleBtn = el('button', 'ed-btn ed-wiggle', { type: 'button', title: 'Try the body with random muscles (P)' });
  wiggleBtn.addEventListener('click', () => (wiggle ? stopWiggle() : startWiggle()));
  const shakeBtn = el('button', 'ed-btn ed-shake', { type: 'button', title: 'New random muscles (S)', text: '⟳ Shake' });
  shakeBtn.addEventListener('click', () => { if (wiggle) newSim(); });

  toolbar.append(
    toolGroup,
    el('div', 'ed-group', {}, [undoBtn, redoBtn]),
    el('div', 'ed-group', {}, [presetSel, clearBtn, flipBtn]),
  );

  const help = el('div', 'ed-help', {}, [
    el('strong', '', { text: 'Build a creature. ' }),
    document.createTextNode('Drag to draw bones. Where bones meet, a muscle forms. Evolution will figure out the rest.'),
  ]);

  const stage = el('div', 'ed-stage');
  const canvas = el('canvas', 'ed-canvas');
  const tip = el('div', 'ed-tip');
  const badge = el('div', 'ed-badge');
  const toast = el('div', 'ed-toast', { role: 'status', 'aria-live': 'polite' });
  const legend = el('div', 'ed-legend', {}, [
    el('span', 'ed-lg ed-lg-joint', { text: 'muscle' }),
    el('span', 'ed-lg ed-lg-torso', { text: 'torso' }),
    el('span', 'ed-lg ed-lg-node', { text: 'end' }),
  ]);
  stage.append(canvas, el('div', 'ed-stage-btns', {}, [wiggleBtn, shakeBtn]), legend, tip, badge, toast);

  const footer = el('div', 'ed-footer');
  const nameInput = el('input', 'ed-name', { type: 'text', maxlength: '40', spellcheck: 'false', 'aria-label': 'Creature name' });
  nameInput.value = name;
  nameInput.addEventListener('input', () => { name = nameInput.value; refreshUI(); });
  const stats = el('div', 'ed-stats');
  const problems = el('div', 'ed-problems');
  const cancelBtn = el('button', 'ed-btn', { type: 'button', text: 'Cancel' });
  const doneBtn = el('button', 'ed-btn ed-primary', { type: 'button', text: 'Use this creature' });
  cancelBtn.addEventListener('click', () => { destroy(); onCancel?.(); });
  doneBtn.addEventListener('click', () => {
    const out = exportDesign();
    if (validateDesign(out).length) return;
    destroy();
    onDone?.(out);
  });
  footer.append(
    el('label', 'ed-name-wrap', {}, [el('span', 'ed-name-lbl', { text: 'Name' }), nameInput]),
    el('div', 'ed-status', {}, [stats, problems]),
    el('div', 'ed-actions', {}, [cancelBtn, doneBtn]),
  );

  root.append(toolbar, help, stage, footer);
  host.replaceChildren(root);
  const ctx = canvas.getContext('2d');

  // ---------- coordinates ----------
  const sx = (x) => ox + x * ppm;
  const sy = (y) => oy - y * ppm;
  const wx = (px) => (px - ox) / ppm;
  const wy = (py) => (oy - py) / ppm;

  function fit() {
    let x0 = -1.5, x1 = 1.5, y0 = -0.18, y1 = 2.2;
    for (const n of d.nodes) {
      x0 = Math.min(x0, n.x - 0.35); x1 = Math.max(x1, n.x + 0.35);
      y1 = Math.max(y1, n.y + 0.35);
    }
    const xr = x1 - x0;
    const yr = y1 - y0;
    ppm = clamp(Math.min(W / xr, H / yr), 50, 230);
    ox = W / 2 - ((x0 + x1) / 2) * ppm;
    const spare = Math.max(0, H - yr * ppm);
    oy = H + y0 * ppm - spare * 0.3;
    dirty = true;
  }

  function snapPt(x, y, free) {
    if (!free) { x = Math.round(x / SNAP) * SNAP; y = Math.round(y / SNAP) * SNAP; }
    x = clamp(x, wx(8), wx(W - 8));
    y = clamp(y, MIN_Y, Math.max(MIN_Y, wy(8)));
    return { x: round3(x), y: round3(y) };
  }

  function hitNode(px, py, exclude = -1) {
    let best = -1;
    let bd = HIT_NODE;
    d.nodes.forEach((n, i) => {
      if (i === exclude) return;
      const dist = Math.hypot(sx(n.x) - px, sy(n.y) - py);
      if (dist < bd) { bd = dist; best = i; }
    });
    return best >= 0 ? best : null;
  }

  function projBone(i, px, py) {
    const b = d.bones[i];
    const A = d.nodes[b.a];
    const B = d.nodes[b.b];
    const ax = sx(A.x), ay = sy(A.y), bx = sx(B.x), by = sy(B.y);
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy || 1;
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
    const qx = ax + dx * t, qy = ay + dy * t;
    return { i, t, dist: Math.hypot(px - qx, py - qy), x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t };
  }

  function hitBone(px, py, exclude = -1) {
    let best = null;
    for (let i = 0; i < d.bones.length; i++) {
      if (i === exclude) continue;
      const p = projBone(i, px, py);
      const tol = Math.max(((d.bones[i].thick ?? DEFAULT_THICK) / 2) * ppm, 7) + 2;
      if (p.dist <= tol && (!best || p.dist < best.dist)) best = p;
    }
    return best;
  }

  function hitTest(px, py) {
    const n = hitNode(px, py);
    if (n != null) return { type: 'node', i: n };
    const b = hitBone(px, py);
    if (b) return { type: 'bone', i: b.i, proj: b };
    return null;
  }

  // ---------- actions ----------
  function setTool(id) {
    if (gesture) return;
    stopWiggle();
    tool = id;
    for (const [k, b] of Object.entries(toolBtns)) {
      b.classList.toggle('ed-on', k === id);
      b.setAttribute('aria-pressed', String(k === id));
    }
    tip.textContent = TOOLS.find((t) => t.id === id).hint;
    updateHover();
    dirty = true;
  }

  function clearAll() {
    commit((dd) => { dd.nodes = []; dd.bones = []; dd.head = -1; delete dd.jointLimit; });
  }

  function flip() {
    commit((dd) => { for (const n of dd.nodes) n.x = round3(-n.x); });
  }

  function deleteThing(h) {
    if (!h) return;
    commit((dd) => {
      if (h.type === 'node') {
        dd.bones = dd.bones.filter((b) => b.a !== h.i && b.b !== h.i);
        if (dd.head === h.i) dd.head = -1;
      } else {
        dd.bones.splice(h.i, 1);
      }
    });
    hover = null;
    updateHover();
  }

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('ed-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('ed-show'), 1800);
  }

  // Turn a drawing endpoint into a node index (creating / splitting as needed).
  function resolvePoint(dd, p) {
    if (p.node != null) return p.node;
    const idx = dd.nodes.push({ x: round3(p.x), y: round3(p.y) }) - 1;
    if (p.bone != null) {
      const bn = dd.bones[p.bone];
      const oldB = bn.b;
      bn.b = idx;
      dd.bones.push({ a: idx, b: oldB, thick: bn.thick });
    }
    return idx;
  }

  function drawTarget(px, py, free, from) {
    const n = hitNode(px, py, from.node ?? -1);
    if (n != null) return { node: n, x: d.nodes[n].x, y: d.nodes[n].y };
    const bh = hitBone(px, py, from.bone ?? -1);
    if (bh && bh.t > 0.06 && bh.t < 0.94) {
      const bn = d.bones[bh.i];
      if (from.node == null || (bn.a !== from.node && bn.b !== from.node)) return { bone: bh.i, x: bh.x, y: bh.y };
    }
    return snapPt(wx(px), wy(py), free);
  }

  // ---------- wiggle test ----------
  function startWiggle() {
    if (wiggle || gesture) return;
    if (validateDesign(exportDesign()).length) return;
    wiggle = { sim: null, camX: 0, n: 0, shown: '' };
    newSim();
    if (!wiggle) return;
    root.classList.add('ed-wiggling');
    refreshUI();
  }
  function newSim() {
    if (!wiggle) return;
    const des = exportDesign();
    try {
      if (!flatTerrain) flatTerrain = makeTerrain('flat', 1);
      wiggle.sim = new CreatureSim(des, randomGenome(specFor(des)), envFor({ env: {} }, { duration: 1e9 }), flatTerrain);
      wiggle.n++;
    } catch (err) {
      console.warn('Wiggle test failed', err);
      stopWiggle();
      showToast('Hmm, the physics refused that body. Try moving some dots.');
    }
  }
  function stopWiggle() {
    if (!wiggle) return;
    wiggle = null;
    root.classList.remove('ed-wiggling');
    dirty = true;
    refreshUI();
  }

  // ---------- UI refresh ----------
  function changed() {
    dirty = true;
    refreshUI();
  }

  function refreshUI() {
    const nb = d.bones.length;
    const nj = deriveJoints(d).length;
    stats.textContent = `${nb} bone${nb === 1 ? '' : 's'} · ${nj} joint${nj === 1 ? '' : 's'} (muscles)`;
    const probs = validateDesign(exportDesign());
    problems.replaceChildren();
    if (probs.length) {
      problems.className = 'ed-problems ed-bad';
      problems.textContent = probs.join(' ');
    } else {
      problems.className = 'ed-problems ed-ok';
      problems.textContent = d.head >= 0 ? 'Looks alive. Ready to evolve!' : 'Ready to evolve! (No head — that’s allowed.)';
    }
    doneBtn.disabled = probs.length > 0;
    undoBtn.disabled = !undoStack.length;
    redoBtn.disabled = !redoStack.length;
    wiggleBtn.disabled = !wiggle && probs.length > 0;
    wiggleBtn.textContent = wiggle ? '■ Stop test' : '▶ Wiggle test';
    wiggleBtn.classList.toggle('ed-on', !!wiggle);
    wiggleBtn.title = probs.length && !wiggle ? 'Fix the problems below first' : 'Try the body with random muscles (P)';
    shakeBtn.hidden = !wiggle;
    clearBtn.disabled = nb === 0;
    flipBtn.disabled = nb === 0;
  }

  // ---------- pointer input ----------
  function localPt(e) {
    const r = canvas.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  }

  function updateHover() {
    if (!pointer || gesture || wiggle) { hover = null; updateCursor(); return; }
    const h = hitTest(pointer.px, pointer.py);
    // only highlight things the current tool can act on
    let rel = h;
    if (h) {
      if ((tool === 'head' || tool === 'move') && h.type !== 'node') rel = null;
      if ((tool === 'thick' || tool === 'torso') && h.type !== 'bone') rel = null;
    }
    const key = rel ? `${rel.type}${rel.i}` : '';
    const oldKey = hover ? `${hover.type}${hover.i}` : '';
    hover = rel;
    if (key !== oldKey || tool === 'draw') dirty = true;
    updateCursor();
  }

  function updateCursor() {
    let c = 'default';
    if (wiggle) c = 'default';
    else if (gesture?.kind === 'move') c = 'grabbing';
    else if (gesture?.kind === 'thick') c = 'ns-resize';
    else if (tool === 'draw') c = 'crosshair';
    else if (hover) c = tool === 'move' ? 'grab' : tool === 'thick' ? 'ns-resize' : 'pointer';
    canvas.style.cursor = c;
  }

  function onPointerDown(e) {
    if (wiggle || gesture) return;
    const { px, py } = localPt(e);
    pointer = { px, py, shift: e.shiftKey };
    if (e.button === 2) { e.preventDefault(); deleteThing(hitTest(px, py)); return; }
    if (e.button !== 0) return;
    e.preventDefault();
    canvas.focus({ preventScroll: true });

    if (tool === 'draw') {
      let from;
      const n = hitNode(px, py);
      if (n != null) from = { node: n, x: d.nodes[n].x, y: d.nodes[n].y };
      else {
        const bh = hitBone(px, py);
        if (bh && bh.t > 0.06 && bh.t < 0.94) from = { bone: bh.i, x: bh.x, y: bh.y };
        else from = snapPt(wx(px), wy(py), e.shiftKey);
      }
      gesture = { kind: 'draw', from, to: from, sx0: px, sy0: py, moved: false };
    } else if (tool === 'move') {
      const n = hitNode(px, py);
      if (n == null) return;
      gesture = { kind: 'move', node: n, before: snapshot(), target: null };
    } else if (tool === 'delete') {
      deleteThing(hitTest(px, py));
      return;
    } else if (tool === 'head') {
      const n = hitNode(px, py);
      if (n == null) return;
      commit((dd) => { dd.head = dd.head === n ? -1 : n; });
      return;
    } else if (tool === 'thick') {
      const bh = hitBone(px, py);
      if (!bh) return;
      gesture = { kind: 'thick', bone: bh.i, before: snapshot(), startY: py, start: d.bones[bh.i].thick ?? DEFAULT_THICK };
    } else if (tool === 'torso') {
      const bh = hitBone(px, py);
      if (!bh) return;
      if (bh.i === 0) { showToast('That’s already the torso.'); return; }
      commit((dd) => { const t = dd.bones[0]; dd.bones[0] = dd.bones[bh.i]; dd.bones[bh.i] = t; });
      showToast('New torso set.');
      return;
    }
    if (gesture) {
      canvas.setPointerCapture?.(e.pointerId);
      hover = null;
      updateCursor();
      dirty = true;
    }
  }

  function onPointerMove(e) {
    const { px, py } = localPt(e);
    pointer = { px, py, shift: e.shiftKey };
    if (!gesture) { updateHover(); return; }
    const g = gesture;
    if (g.kind === 'draw') {
      if (!g.moved && Math.hypot(px - g.sx0, py - g.sy0) > 6) g.moved = true;
      g.to = drawTarget(px, py, e.shiftKey, g.from);
    } else if (g.kind === 'move') {
      const p = snapPt(wx(px), wy(py), e.shiftKey);
      d.nodes[g.node].x = p.x;
      d.nodes[g.node].y = p.y;
      g.target = hitNode(px, py, g.node);
      refreshUI();
    } else if (g.kind === 'thick') {
      const t = clamp(Math.round((g.start + (g.startY - py) * 0.0015) * 100) / 100, MIN_THICK, MAX_THICK);
      d.bones[g.bone].thick = t;
    }
    dirty = true;
  }

  function onPointerUp(e) {
    const g = gesture;
    if (!g) return;
    gesture = null;
    canvas.releasePointerCapture?.(e.pointerId);
    if (g.kind === 'draw' && g.moved && e.type === 'pointerup') {
      const a = g.from;
      const b = g.to;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (a.node != null && a.node === b.node) { /* nothing */ } else if (len < MIN_BONE_LEN) {
        showToast('Too short — bones need to be at least 8 cm long.');
      } else {
        commit((dd) => {
          const ia = resolvePoint(dd, a);
          const ib = resolvePoint(dd, b);
          if (ia === ib) return false;
          dd.bones.push({ a: ia, b: ib, thick: DEFAULT_THICK });
          return true;
        });
      }
    } else if (g.kind === 'move') {
      if (g.target != null && e.type === 'pointerup') {
        for (const b of d.bones) {
          if (b.a === g.node) b.a = g.target;
          if (b.b === g.node) b.b = g.target;
        }
        if (d.head === g.node) d.head = g.target;
        showToast('Merged.');
      }
      normalize(d);
      if (snapshot() !== g.before) pushUndo(g.before);
      changed();
    } else if (g.kind === 'thick') {
      if (snapshot() !== g.before) pushUndo(g.before);
      changed();
    }
    dirty = true;
    updateHover();
  }

  function onPointerLeave() {
    if (gesture) return;
    pointer = null;
    hover = null;
    dirty = true;
  }

  function onWheel(e) {
    if (wiggle || gesture) return;
    const { px, py } = localPt(e);
    const bh = hitBone(px, py);
    if (!bh) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    wheelAcc += e.deltaY * unit;
    if (Math.abs(wheelAcc) < 40) return;
    const steps = Math.trunc(wheelAcc / 40);
    wheelAcc -= steps * 40;
    const bone = d.bones[bh.i];
    const cur = bone.thick ?? DEFAULT_THICK;
    const next = clamp(Math.round((cur - steps * 0.01) * 100) / 100, MIN_THICK, MAX_THICK);
    if (next === cur) return;
    const now = performance.now();
    if (now - wheelT > 700) pushUndo(snapshot());
    wheelT = now;
    bone.thick = next;
    hover = { type: 'bone', i: bh.i };
    changed();
  }

  const onContextMenu = (e) => e.preventDefault();

  function onKey(e) {
    if (destroyed) return;
    const t = e.target;
    if (t && t.matches && t.matches('input, textarea, select, [contenteditable="true"]')) return;
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (mod) {
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (k === 'y') { e.preventDefault(); redo(); }
      return;
    }
    if (e.altKey || e.repeat) return;
    const tl = TOOLS.find((x) => x.key.toLowerCase() === k);
    if (tl) { e.preventDefault(); setTool(tl.id); return; }
    if (k === 'p') { e.preventDefault(); if (wiggle) stopWiggle(); else startWiggle(); }
    else if (k === 's' && wiggle) { e.preventDefault(); newSim(); }
    else if (k === 'f') { e.preventDefault(); flip(); }
    else if ((k === 'delete' || k === 'backspace') && hover) { e.preventDefault(); deleteThing(hover); }
  }

  canvas.tabIndex = 0;
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKey);

  const ro = new ResizeObserver(() => {
    const r = stage.getBoundingClientRect();
    const nw = Math.max(50, Math.round(r.width));
    const nh = Math.max(50, Math.round(r.height));
    const ndpr = window.devicePixelRatio || 1;
    if (nw === W && nh === H && ndpr === dpr) return;
    W = nw; H = nh; dpr = ndpr;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    fit();
  });
  ro.observe(stage);

  // ---------- rendering ----------
  function drawBackdrop(oxx) {
    ctx.fillStyle = COL.bg;
    ctx.fillRect(0, 0, W, H);
    const gy = oy;
    // grid
    const x0 = (0 - oxx) / ppm, x1 = (W - oxx) / ppm;
    const y1 = oy / ppm;
    ctx.lineWidth = 1;
    for (let i = Math.ceil(x0 * 10); i <= x1 * 10; i++) {
      const X = Math.round(oxx + (i / 10) * ppm) + 0.5;
      ctx.strokeStyle = i % 5 === 0 ? COL.gridMajor : COL.gridMinor;
      ctx.beginPath(); ctx.moveTo(X, 0); ctx.lineTo(X, gy); ctx.stroke();
    }
    for (let i = 1; i <= y1 * 10; i++) {
      const Y = Math.round(oy - (i / 10) * ppm) + 0.5;
      ctx.strokeStyle = i % 5 === 0 ? COL.gridMajor : COL.gridMinor;
      ctx.beginPath(); ctx.moveTo(0, Y); ctx.lineTo(W, Y); ctx.stroke();
    }
    // height labels
    ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(170, 200, 255, 0.35)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    for (let m = 1; m <= y1; m++) ctx.fillText(`${m} m`, 6, oy - m * ppm - 2);
    // ground
    const grd = ctx.createLinearGradient(0, gy, 0, H);
    grd.addColorStop(0, 'rgba(94, 230, 150, 0.22)');
    grd.addColorStop(1, 'rgba(94, 230, 150, 0.04)');
    ctx.fillStyle = '#122a2a';
    ctx.fillRect(0, gy, W, H - gy);
    ctx.fillStyle = grd;
    ctx.fillRect(0, gy, W, H - gy);
    ctx.strokeStyle = 'rgba(120, 235, 165, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
  }

  function drawEditHead(x, y, r, ghost) {
    if (ghost) {
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      return;
    }
    ctx.fillStyle = COL.edge;
    ctx.beginPath(); ctx.arc(x, y, r + 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = COL.head;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    const er = r * 0.3;
    for (const side of [-1, 1]) {
      const ex = x + side * r * 0.36 + r * 0.16;
      const ey = y - r * 0.45;
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#1a1a1a';
      ctx.lineWidth = Math.max(1, r * 0.07);
      ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(ex + er * 0.35, ey, er * 0.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  function renderEdit() {
    drawBackdrop(ox);
    const deg = d.nodes.map(() => 0);
    for (const b of d.bones) { deg[b.a]++; deg[b.b]++; }
    const hv = gesture ? null : hover;
    const delNode = tool === 'delete' && hv?.type === 'node' ? hv.i : -1;

    // bones (torso last so it sits on top)
    for (let i = d.bones.length - 1; i >= 0; i--) {
      const b = d.bones[i];
      const A = d.nodes[b.a], B = d.nodes[b.b];
      const x1 = sx(A.x), y1 = sy(A.y), x2 = sx(B.x), y2 = sy(B.y);
      const r = ((b.thick ?? DEFAULT_THICK) / 2) * ppm;
      const isHover = hv?.type === 'bone' && hv.i === i;
      const doomed = (tool === 'delete' && isHover) || (delNode >= 0 && (b.a === delNode || b.b === delNode));
      const glow = !doomed && ((isHover && tool !== 'draw') || (gesture?.kind === 'thick' && gesture.bone === i));
      if (glow) capsule(ctx, x1, y1, x2, y2, r + 5, tool === 'torso' ? 'rgba(255,181,71,0.45)' : 'rgba(255,255,255,0.28)', null, 0);
      capsule(ctx, x1, y1, x2, y2, r, doomed ? COL.danger : i === 0 ? COL.torso : COL.bone, COL.edge, 2);
      if (i === 0) {
        // subtle torso stripe
        ctx.save();
        ctx.setLineDash([4, 5]);
        ctx.strokeStyle = 'rgba(10, 20, 38, 0.45)';
        ctx.lineWidth = Math.max(1.5, Math.min(3, r * 0.4));
        ctx.lineCap = 'butt';
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.restore();
      }
    }

    // head
    if (d.head >= 0 && d.nodes[d.head]) {
      const n = d.nodes[d.head];
      const removing = tool === 'head' && hv?.type === 'node' && hv.i === d.head;
      ctx.globalAlpha = removing ? 0.45 : 1;
      drawEditHead(sx(n.x), sy(n.y), HEAD_RADIUS * ppm, false);
      ctx.globalAlpha = 1;
    }
    if (tool === 'head' && hv?.type === 'node' && hv.i !== d.head) {
      const n = d.nodes[hv.i];
      drawEditHead(sx(n.x), sy(n.y), HEAD_RADIUS * ppm, true);
    }

    // joints & nodes
    d.nodes.forEach((n, i) => {
      const x = sx(n.x), y = sy(n.y);
      const isHover = hv?.type === 'node' && hv.i === i;
      const big = tool === 'move' || isHover || (gesture?.kind === 'move' && gesture.node === i);
      if (deg[i] >= 2) {
        ctx.fillStyle = 'rgba(255, 181, 71, 0.22)';
        ctx.strokeStyle = i === delNode ? COL.danger : COL.joint;
        ctx.lineWidth = deg[i] >= 3 ? 3.5 : 2.5;
        ctx.beginPath(); ctx.arc(x, y, big ? 10 : 8.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = i === delNode ? COL.danger : COL.node;
      ctx.strokeStyle = COL.edge;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, big ? 5 : 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (isHover && tool !== 'delete') {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.stroke();
      }
    });

    // torso tag
    if (d.bones.length && (tool === 'torso' || d.bones.length > 1)) {
      const b = d.bones[0];
      const A = d.nodes[b.a], B = d.nodes[b.b];
      const mx = (sx(A.x) + sx(B.x)) / 2, my = (sy(A.y) + sy(B.y)) / 2;
      ctx.globalAlpha = tool === 'torso' ? 1 : 0.7;
      pill(ctx, mx, my, 'torso', { font: '600 10px "Space Grotesk", system-ui, sans-serif' });
      ctx.globalAlpha = 1;
    }

    // draw-tool hover on a bone: show where a branch would start
    if (tool === 'draw' && !gesture && hv?.type === 'bone' && pointer) {
      const p = projBone(hv.i, pointer.px, pointer.py);
      if (p.t > 0.06 && p.t < 0.94) {
        ctx.strokeStyle = COL.joint;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), 7, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // gesture previews
    const g = gesture;
    if (g?.kind === 'draw' && g.moved) {
      const x1 = sx(g.from.x), y1 = sy(g.from.y), x2 = sx(g.to.x), y2 = sy(g.to.y);
      const len = Math.hypot(g.to.x - g.from.x, g.to.y - g.from.y);
      const short = len < MIN_BONE_LEN;
      capsule(ctx, x1, y1, x2, y2, (DEFAULT_THICK / 2) * ppm, short ? 'rgba(255,107,107,0.35)' : 'rgba(94,230,200,0.38)', null, 0);
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.restore();
      for (const p of [g.from, g.to]) {
        const snapped = p.node != null || p.bone != null;
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), 4, 0, Math.PI * 2); ctx.fill();
        if (snapped) {
          ctx.strokeStyle = COL.joint;
          ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), 12, 0, Math.PI * 2); ctx.stroke();
        }
      }
      pill(ctx, x2 + 34, y2 - 18, short ? 'too short' : `${len.toFixed(2)} m`, { fg: short ? COL.danger : '#e9edf5' });
    } else if (g?.kind === 'move' && g.target != null) {
      const n = d.nodes[g.target];
      ctx.strokeStyle = COL.joint;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(sx(n.x), sy(n.y), 15, 0, Math.PI * 2); ctx.stroke();
      pill(ctx, sx(n.x), sy(n.y) - 28, 'merge');
    }

    // thickness readout
    const tb = g?.kind === 'thick' ? g.bone : tool === 'thick' && hv?.type === 'bone' ? hv.i : -1;
    if (tb >= 0 && d.bones[tb]) {
      const b = d.bones[tb];
      const A = d.nodes[b.a], B = d.nodes[b.b];
      const mx = (sx(A.x) + sx(B.x)) / 2, my = (sy(A.y) + sy(B.y)) / 2;
      pill(ctx, mx, my - ((b.thick ?? DEFAULT_THICK) / 2) * ppm - 18, `${Math.round((b.thick ?? DEFAULT_THICK) * 100)} cm thick`);
    }

    // empty state
    if (!d.bones.length && !g) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(233, 237, 245, 0.55)';
      ctx.font = '600 18px "Space Grotesk", system-ui, sans-serif';
      ctx.fillText('Press and drag anywhere to draw your first bone', W / 2, H * 0.42);
      ctx.font = '400 13px "Space Grotesk", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(139, 151, 176, 0.8)';
      ctx.fillText('…or pick a skeleton from “Start from…” above', W / 2, H * 0.42 + 26);
    }
  }

  function renderWiggle() {
    const w = wiggle;
    const sim = w.sim;
    sim.step();
    if (sim.dead || sim.time > WIGGLE_PERIOD) { newSim(); if (!wiggle) return; }
    const cx = w.sim.centerX();
    if (Number.isFinite(cx)) w.camX += (cx - w.camX) * 0.08;
    const oxw = ox - w.camX * ppm;
    drawBackdrop(oxw);
    ctx.setTransform(ppm * dpr, 0, 0, -ppm * dpr, oxw * dpr, oy * dpr);
    drawCreature(ctx, w.sim, { hue: 160, px: 1 / ppm });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const left = Math.max(0, Math.ceil(WIGGLE_PERIOD - w.sim.time));
    const txt = `Random brain #${w.n} · new one in ${left}s`;
    if (txt !== w.shown) {
      w.shown = txt;
      badge.replaceChildren(
        el('strong', '', { text: 'Wiggle test' }),
        el('span', '', { text: ` — ${txt}. These muscles are pure noise; evolution will do better.` }),
      );
    }
  }

  function frame() {
    if (destroyed) return;
    raf = requestAnimationFrame(frame);
    if (!wiggle && !dirty) return;
    dirty = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (wiggle) renderWiggle();
    else renderEdit();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelAnimationFrame(raf);
    clearTimeout(toastTimer);
    ro.disconnect();
    window.removeEventListener('keydown', onKey);
    wiggle = null;
    host.replaceChildren();
  }

  setTool('draw');
  refreshUI();
  raf = requestAnimationFrame(frame);

  return { destroy };
}
