// Grid cells intentionally do NOT use Matter's built-in Render (which draws
// every body in the world that falls within a camera's bounds — including
// neighboring creatures, since the population all shares one physics world).
// Instead each cell is a plain 2D canvas that manually draws only the bodies
// belonging to its one assigned creature, so cells stay clean even when
// creatures are standing right on top of each other in world-space.
const CELL_PADDING = 90; // world units of breathing room around the creature
const MIN_VIEW_WIDTH = 260; // closest zoom, so a balled-up creature isn't tiny
const BACKGROUND = '#141414';
const GROUND_COLOR = 'rgba(255, 255, 255, 0.15)';
const GRID_SPACING = 100; // world units between dim background grid lines
const GRID_COLOR = 'rgba(255, 255, 255, 0.05)';

export function createGridView(container, cellCount, { groundY = 780, onSelect, formatLabel } = {}) {
  const defaultFormatLabel = (creature, rank) => `#${rank} · ${creature.distanceTraveled.toFixed(0)}`;
  const getLabel = formatLabel || defaultFormatLabel;
  const cells = [];

  for (let i = 0; i < cellCount; i++) {
    const wrap = document.createElement('div');
    wrap.className = 'grid-cell';

    const canvas = document.createElement('canvas');
    const label = document.createElement('div');
    label.className = 'cell-label';

    wrap.append(canvas, label);
    container.appendChild(wrap);

    const ctx = canvas.getContext('2d');
    const assigned = { creature: null, rank: null };

    wrap.addEventListener('click', () => {
      if (assigned.creature) onSelect?.(assigned.creature);
    });

    const observer = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      if (width > 0 && height > 0) {
        canvas.width = Math.round(width);
        canvas.height = Math.round(height);
      }
    });
    observer.observe(wrap);

    cells.push({ wrap, canvas, ctx, label, assigned });
  }

  // entries: array of { creature, rank }, length <= cellCount. Cells beyond
  // the given entries are hidden (e.g. fewer than a full page left in "all").
  function setAssignments(entries) {
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const entry = entries[i];
      cell.assigned.creature = entry ? entry.creature : null;
      cell.assigned.rank = entry ? entry.rank : null;
      cell.wrap.style.visibility = entry ? 'visible' : 'hidden';
    }
    refreshLabels();
  }

  function refreshLabels() {
    for (const cell of cells) {
      if (!cell.assigned.creature) continue;
      cell.label.textContent = getLabel(cell.assigned.creature, cell.assigned.rank);
    }
  }

  function setActive(active) {
    container.style.display = active ? 'grid' : 'none';
  }

  function drawCell(cell) {
    const { canvas, ctx, assigned } = cell;
    const { width, height } = canvas;
    if (width === 0 || height === 0) return;

    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, width, height);

    const creature = assigned.creature;
    if (!creature) return;

    const bodies = [creature.torso, ...creature.segments.map((s) => s.body)];

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const body of bodies) {
      for (const v of body.vertices) {
        if (v.x < minX) minX = v.x;
        if (v.x > maxX) maxX = v.x;
        if (v.y < minY) minY = v.y;
        if (v.y > maxY) maxY = v.y;
      }
    }

    // Fit the creature's full bounding box inside the cell's aspect ratio —
    // sizing the view from X-extent alone (as before) let tall/sprawled
    // poses get clipped top or bottom whenever they were taller than what
    // that width implied at this cell's aspect ratio.
    const requiredWidth = maxX - minX + CELL_PADDING * 2;
    const requiredHeight = maxY - minY + CELL_PADDING * 2;
    const cellAspect = height / width; // view height / view width must match this
    const viewWidth = Math.max(MIN_VIEW_WIDTH, requiredWidth, requiredHeight / cellAspect);
    const viewHeight = viewWidth * cellAspect;
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const originX = centerX - viewWidth / 2;
    const originY = centerY - viewHeight / 2;
    const scale = width / viewWidth;
    const toX = (x) => (x - originX) * scale;
    const toY = (y) => (y - originY) * scale;

    // Dim world-space grid, matching the overview renderer, so per-creature
    // motion in this cell reads against a fixed reference rather than a flat
    // background.
    ctx.strokeStyle = GRID_COLOR;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const firstGridX = Math.floor(originX / GRID_SPACING) * GRID_SPACING;
    for (let worldX = firstGridX; worldX < originX + viewWidth; worldX += GRID_SPACING) {
      const x = toX(worldX);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    const firstGridY = Math.floor(originY / GRID_SPACING) * GRID_SPACING;
    for (let worldY = firstGridY; worldY < originY + viewHeight; worldY += GRID_SPACING) {
      const y = toY(worldY);
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    if (groundY >= originY && groundY <= originY + viewHeight) {
      const gy = toY(groundY);
      ctx.strokeStyle = GROUND_COLOR;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(width, gy);
      ctx.stroke();
    }

    for (const body of bodies) {
      ctx.beginPath();
      body.vertices.forEach((v, i) => {
        const sx = toX(v.x);
        const sy = toY(v.y);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
      ctx.fillStyle = body.render.fillStyle;
      ctx.fill();
      // Mirrors the same render.lineWidth/strokeStyle convention the main
      // renderer's Matter.Render draws natively, so the inspected-creature
      // outline (see creature.js's setInspected) shows up here too.
      if (body.render.lineWidth) {
        ctx.lineWidth = body.render.lineWidth;
        ctx.strokeStyle = body.render.strokeStyle;
        ctx.stroke();
      }
    }
  }

  // Called once per animation frame (not per physics tick) while grid mode
  // is active — see main.js's loop().
  function render() {
    for (const cell of cells) {
      if (cell.assigned.creature) drawCell(cell);
    }
  }

  return { setAssignments, refreshLabels, setActive, render };
}
