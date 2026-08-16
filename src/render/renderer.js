import Matter from 'matter-js';

const { Render } = Matter;

const MIN_ZOOM_WIDTH = 500; // world units visible across the canvas width, closest zoom
const PADDING = 150; // world units of breathing room around the tracked bodies

export function createRenderer(engine, canvas, { getTrackedBodies } = {}) {
  const render = Render.create({
    canvas,
    engine,
    options: {
      width: window.innerWidth,
      height: window.innerHeight,
      wireframes: false,
      background: '#1a1a1a',
    },
  });

  Render.run(render);

  window.addEventListener('resize', () => {
    render.options.width = window.innerWidth;
    render.options.height = window.innerHeight;
    render.canvas.width = window.innerWidth;
    render.canvas.height = window.innerHeight;
  });

  if (getTrackedBodies) {
    render.options.hasBounds = true;
    Matter.Events.on(render, 'beforeRender', () => {
      const bodies = getTrackedBodies();
      if (!bodies || bodies.length === 0) return;

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const body of bodies) {
        minX = Math.min(minX, body.position.x);
        maxX = Math.max(maxX, body.position.x);
        minY = Math.min(minY, body.position.y);
        maxY = Math.max(maxY, body.position.y);
      }

      const bounds = render.bounds;
      const aspect = render.options.height / render.options.width;
      const width = Math.max(MIN_ZOOM_WIDTH, maxX - minX + PADDING * 2);
      const height = width * aspect;
      const centerX = (minX + maxX) / 2;
      const centerY = Math.min((minY + maxY) / 2, maxY) - 60;

      bounds.min.x = centerX - width / 2;
      bounds.max.x = centerX + width / 2;
      bounds.min.y = centerY - height / 2;
      bounds.max.y = centerY + height / 2;
    });
  }

  return render;
}
