import Matter from 'matter-js';

const { Render } = Matter;

const MIN_ZOOM_WIDTH = 500; // world units visible across the canvas width, closest zoom
const MAX_ZOOM_WIDTH = 2200; // hard ceiling so a spread-out population never shrinks to specks
const PADDING = 150; // world units of breathing room around the tracked bodies

// Camera position/zoom ease toward their target each frame instead of
// snapping straight to it, so a single creature's limb jitter (which moves
// the tracked bounding box every tick) reads as a smooth follow instead of a
// shaky one. Lower = smoother/laggier, higher = snappier/jerkier.
const CAMERA_EASE = 0.1;

const MARKER_SPACING = 500; // world units between ground distance markers
const MARKER_COLOR = 'rgba(255, 255, 255, 0.18)';
const MARKER_LABEL_COLOR = 'rgba(255, 255, 255, 0.4)';
const TRAIL_COLOR = '255, 224, 102';

const GRID_SPACING = 100; // world units between dim background grid lines
const GRID_COLOR = 'rgba(255, 255, 255, 0.05)';

export function createRenderer(
  engine,
  canvas,
  { getTrackedBodies, groundY = 780, getGroundY, getLeaderTrail, resizeTo, getPadding, getPanOffsetX } = {},
) {
  // Default (no resizeTo passed): track the full window, as the main
  // fullscreen canvas does. Pass a DOM element (e.g. a grid cell wrapper) to
  // instead track that element's own box via ResizeObserver, so small tiled
  // canvases render crisply at their actual on-screen size instead of being
  // stretched from a fixed resolution.
  const initialWidth = resizeTo ? resizeTo.clientWidth || 300 : window.innerWidth;
  const initialHeight = resizeTo ? resizeTo.clientHeight || 200 : window.innerHeight;

  const render = Render.create({
    canvas,
    engine,
    options: {
      width: initialWidth,
      height: initialHeight,
      wireframes: false,
      background: '#1a1a1a',
    },
  });

  Render.run(render);

  function applySize(width, height) {
    if (width <= 0 || height <= 0) return;
    render.options.width = width;
    render.options.height = height;
    render.canvas.width = width;
    render.canvas.height = height;
  }

  if (resizeTo) {
    const observer = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      applySize(Math.round(width), Math.round(height));
    });
    observer.observe(resizeTo);
  } else {
    window.addEventListener('resize', () => applySize(window.innerWidth, window.innerHeight));
  }

  // Smoothed camera state, eased toward the raw target computed each frame
  // below (see CAMERA_EASE). Reset whenever the tracked subject changes
  // discontinuously (camera mode switch, new generation, replay) so the view
  // snaps instead of gliding across an unrelated jump.
  let camX = null;
  let camY = null;
  let camWidth = null;

  function resetCamera() {
    camX = null;
    camY = null;
    camWidth = null;
  }

  if (getTrackedBodies) {
    render.options.hasBounds = true;
    Matter.Events.on(render, 'beforeRender', () => {
      const bodies = getTrackedBodies();
      if (!bodies || bodies.length === 0) return;

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let sumX = 0;
      for (const body of bodies) {
        minX = Math.min(minX, body.position.x);
        maxX = Math.max(maxX, body.position.x);
        minY = Math.min(minY, body.position.y);
        maxY = Math.max(maxY, body.position.y);
        sumX += body.position.x;
      }

      const bounds = render.bounds;
      const aspect = render.options.height / render.options.width;
      const padding = getPadding ? getPadding() : PADDING;
      // Camera follows the pack's centroid and only zooms out enough to fit
      // the *typical* spread, capped at MAX_ZOOM_WIDTH — a population that
      // fans out over thousands of units no longer shrinks every creature to
      // a speck. Stragglers just fall outside the frame, which reads as
      // "pulling ahead," not as a broken camera.
      const targetWidth = Math.min(
        MAX_ZOOM_WIDTH,
        Math.max(MIN_ZOOM_WIDTH, maxX - minX + padding * 2),
      );
      const panOffsetX = getPanOffsetX ? getPanOffsetX() : 0;
      let targetX = sumX / bodies.length + panOffsetX;
      // Keep the pan within reach of the tracked bodies rather than letting
      // it drift into empty world forever.
      targetX = Math.min(maxX + targetWidth / 2, Math.max(minX - targetWidth / 2, targetX));
      const targetY = Math.min((minY + maxY) / 2, maxY) - 60;

      if (camX === null) {
        camX = targetX;
        camY = targetY;
        camWidth = targetWidth;
      } else {
        camX += (targetX - camX) * CAMERA_EASE;
        camY += (targetY - camY) * CAMERA_EASE;
        camWidth += (targetWidth - camWidth) * CAMERA_EASE;
      }

      const height = camWidth * aspect;

      bounds.min.x = camX - camWidth / 2;
      bounds.max.x = camX + camWidth / 2;
      bounds.min.y = camY - height / 2;
      bounds.max.y = camY + height / 2;
    });
  }

  // World-space overlays drawn in screen space: ground distance markers so
  // "how far" is readable visually, and a fading trail behind the current
  // leader so its motion is easy to track at a glance.
  Matter.Events.on(render, 'afterRender', () => {
    const ctx = render.context;
    const bounds = render.bounds;
    const scaleX = render.options.width / (bounds.max.x - bounds.min.x);
    const scaleY = render.options.height / (bounds.max.y - bounds.min.y);
    const toScreenX = (x) => (x - bounds.min.x) * scaleX;
    const toScreenY = (y) => (y - bounds.min.y) * scaleY;

    // Dim world-space grid so panning/zooming reads as motion rather than a
    // static scene. Drawn with destination-over so it lands behind bodies
    // (already opaque on the canvas) but through the transparent gaps.
    ctx.globalCompositeOperation = 'destination-over';
    ctx.strokeStyle = GRID_COLOR;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const firstGridX = Math.floor(bounds.min.x / GRID_SPACING) * GRID_SPACING;
    for (let worldX = firstGridX; worldX < bounds.max.x; worldX += GRID_SPACING) {
      const x = toScreenX(worldX);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, render.options.height);
    }
    const firstGridY = Math.floor(bounds.min.y / GRID_SPACING) * GRID_SPACING;
    for (let worldY = firstGridY; worldY < bounds.max.y; worldY += GRID_SPACING) {
      const y = toScreenY(worldY);
      ctx.moveTo(0, y);
      ctx.lineTo(render.options.width, y);
    }
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';

    const firstMarker = Math.floor(bounds.min.x / MARKER_SPACING) * MARKER_SPACING;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (let worldX = firstMarker; worldX < bounds.max.x; worldX += MARKER_SPACING) {
      const x = toScreenX(worldX);
      const groundScreenY = toScreenY(getGroundY ? getGroundY(worldX) : groundY);
      ctx.strokeStyle = MARKER_COLOR;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, groundScreenY - 10);
      ctx.lineTo(x, groundScreenY);
      ctx.stroke();
      ctx.fillStyle = MARKER_LABEL_COLOR;
      ctx.fillText(`${Math.round(worldX)}`, x, groundScreenY + 14);
    }

    if (getLeaderTrail) {
      const trail = getLeaderTrail();
      if (trail && trail.length > 1) {
        for (let i = 1; i < trail.length; i++) {
          const alpha = (i / trail.length) * 0.6;
          ctx.strokeStyle = `rgba(${TRAIL_COLOR}, ${alpha})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(toScreenX(trail[i - 1].x), toScreenY(trail[i - 1].y));
          ctx.lineTo(toScreenX(trail[i].x), toScreenY(trail[i].y));
          ctx.stroke();
        }
      }
    }
  });

  render.resetCamera = resetCamera;
  return render;
}
