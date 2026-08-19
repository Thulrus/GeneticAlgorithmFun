// Grid cells intentionally do NOT use Matter's built-in Render (which draws
// every body in the world that falls within a camera's bounds — including
// neighboring creatures, since the population all shares one physics world).
// Instead each cell is a plain 2D canvas that manually draws only the bodies
// belonging to its one assigned creature, so cells stay clean even when
// creatures are standing right on top of each other in world-space.
const CELL_PADDING = 90; // world units of breathing room around the creature
const MIN_VIEW_WIDTH = 260; // closest zoom, so a balled-up creature isn't tiny
const BACKGROUND = '#141414';
const GROUND_FILL = '#2c2c2c';
const GROUND_LINE_COLOR = 'rgba(255, 255, 255, 0.4)';
const GRID_SPACING = 100; // world units between dim background grid lines
const GRID_COLOR = 'rgba(255, 255, 255, 0.05)';
// Same rationale as the main renderer's CAMERA_EASE: a creature's limbs move
// every tick, which used to reframe the cell's tight-fit camera every tick
// too (jerky pan/zoom). Easing toward the target keeps it smooth.
const CAMERA_EASE = 0.12;
const GROUND_MARGIN_ABOVE = 40; // world units of ground kept visible above the floor line
const GROUND_MARGIN_BELOW = 60; // world units of ground kept visible below the floor line

export function createGridView(container, cellCount, { groundY = 780, getGroundY, onSelect, formatLabel } = {}) {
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
    const camera = { x: null, y: null, width: null };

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

    cells.push({ wrap, canvas, ctx, label, assigned, camera });
  }

  // entries: array of { creature, rank }, length <= cellCount. Cells beyond
  // the given entries are hidden (e.g. fewer than a full page left in "all").
  function setAssignments(entries) {
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const entry = entries[i];
      const nextCreature = entry ? entry.creature : null;
      if (nextCreature !== cell.assigned.creature) {
        // New (or no) creature in this cell — snap the camera instead of
        // easing from wherever the previous occupant was.
        cell.camera.x = null;
        cell.camera.y = null;
        cell.camera.width = null;
      }
      cell.assigned.creature = nextCreature;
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
    const { canvas, ctx, assigned, camera } = cell;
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
    // Local ground height under this creature specifically — terrain isn't
    // flat everywhere, so a cell framing a creature out on a bump/slope
    // should reserve space around *that* height, not one global constant.
    const localGroundY = getGroundY ? getGroundY((minX + maxX) / 2) : groundY;

    // Always keep the floor in frame — without this, a creature curled up
    // well above the ground (or simply mid-stride) could frame out the
    // ground line entirely, making it look like it's floating in a void.
    minY = Math.min(minY, localGroundY - GROUND_MARGIN_ABOVE);
    maxY = Math.max(maxY, localGroundY + GROUND_MARGIN_BELOW);

    // Fit the creature's full bounding box inside the cell's aspect ratio —
    // sizing the view from X-extent alone (as before) let tall/sprawled
    // poses get clipped top or bottom whenever they were taller than what
    // that width implied at this cell's aspect ratio.
    const requiredWidth = maxX - minX + CELL_PADDING * 2;
    const requiredHeight = maxY - minY + CELL_PADDING * 2;
    const cellAspect = height / width; // view height / view width must match this
    const targetWidth = Math.max(MIN_VIEW_WIDTH, requiredWidth, requiredHeight / cellAspect);
    const targetX = (minX + maxX) / 2;
    const targetY = (minY + maxY) / 2;

    // Ease the camera toward its target each frame rather than snapping —
    // see CAMERA_EASE — so per-tick limb movement doesn't jerk the pan/zoom.
    if (camera.x === null) {
      camera.x = targetX;
      camera.y = targetY;
      camera.width = targetWidth;
    } else {
      camera.x += (targetX - camera.x) * CAMERA_EASE;
      camera.y += (targetY - camera.y) * CAMERA_EASE;
      camera.width += (targetWidth - camera.width) * CAMERA_EASE;
    }

    const viewWidth = camera.width;
    const viewHeight = viewWidth * cellAspect;
    const originX = camera.x - viewWidth / 2;
    const originY = camera.y - viewHeight / 2;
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

    // Filled ground band (not just a hairline) so the floor reads clearly
    // even at a small grid cell's scale — the bounding box always includes
    // localGroundY (see above), so this is effectively always drawn. Drawn
    // flat at this cell's local height rather than following the actual
    // slope — an acceptable shortcut given terrain is deliberately mild, so
    // a flat band under a gentle grade still reads fine at this scale.
    if (localGroundY <= originY + viewHeight) {
      const gy = toY(localGroundY);
      ctx.fillStyle = GROUND_FILL;
      ctx.fillRect(0, Math.max(0, gy), width, height - Math.max(0, gy));
      ctx.strokeStyle = GROUND_LINE_COLOR;
      ctx.lineWidth = 2;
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
