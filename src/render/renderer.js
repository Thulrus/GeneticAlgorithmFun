import Matter from 'matter-js';

const { Render } = Matter;

export function createRenderer(engine, canvas, target) {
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

  if (target) {
    const ZOOM_WIDTH = 500; // world units visible across the canvas width
    Matter.Events.on(render, 'beforeRender', () => {
      const bounds = render.bounds;
      const aspect = render.options.height / render.options.width;
      const width = ZOOM_WIDTH;
      const height = ZOOM_WIDTH * aspect;
      const centerX = target.position.x;
      const centerY = target.position.y - 60;

      bounds.min.x = centerX - width / 2;
      bounds.max.x = centerX + width / 2;
      bounds.min.y = centerY - height / 2;
      bounds.max.y = centerY + height / 2;
    });
  }

  return render;
}
