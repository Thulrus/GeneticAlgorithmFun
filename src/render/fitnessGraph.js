// Draws best/average fitness per generation as a line chart onto a canvas
// embedded in the HUD. Autoscales to the visible window so early, small
// improvements are still readable instead of flatlining near the bottom
// once one big outlier generation sets the all-time max.
const BEST_COLOR = '#ffe066';
const AVG_COLOR = '#7fb3ff';
const AXIS_COLOR = 'rgba(255, 255, 255, 0.15)';
const GRID_COLOR = 'rgba(255, 255, 255, 0.06)';
const LABEL_COLOR = 'rgba(255, 255, 255, 0.55)';
const PADDING_LEFT = 34;
const PADDING = 10;
const VISIBLE_WINDOW = 30; // most recent N generations shown, older scroll off

export function drawFitnessGraph(canvas, history) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);

  if (history.length === 0) {
    ctx.fillStyle = LABEL_COLOR;
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('Waiting for generation 1…', PADDING_LEFT, height / 2);
    return;
  }

  const visible = history.slice(-VISIBLE_WINDOW);
  const maxValue = Math.max(...visible.map((h) => h.best), 1);
  const minValue = Math.min(...visible.map((h) => h.avg), 0);
  const valueSpan = Math.max(maxValue - minValue, 1);

  const innerWidth = width - PADDING_LEFT - PADDING;
  const innerHeight = height - PADDING * 2 - 14; // leave room for x-axis labels

  const xFor = (i) =>
    PADDING_LEFT + (visible.length === 1 ? innerWidth : (i / (visible.length - 1)) * innerWidth);
  const yFor = (value) => PADDING + innerHeight - ((value - minValue) / valueSpan) * innerHeight;

  // Horizontal gridlines + y-axis value labels.
  ctx.font = '10px system-ui, sans-serif';
  ctx.fillStyle = LABEL_COLOR;
  ctx.textAlign = 'right';
  const gridLines = 4;
  for (let g = 0; g <= gridLines; g++) {
    const value = minValue + (valueSpan * g) / gridLines;
    const y = yFor(value);
    ctx.strokeStyle = g === 0 ? AXIS_COLOR : GRID_COLOR;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PADDING_LEFT, y);
    ctx.lineTo(width - PADDING, y);
    ctx.stroke();
    ctx.fillText(value.toFixed(0), PADDING_LEFT - 6, y + 3);
  }

  // x-axis generation labels (first/last visible).
  ctx.textAlign = 'center';
  ctx.fillText(String(visible[0].gen), xFor(0), height - 4);
  if (visible.length > 1) {
    ctx.fillText(String(visible[visible.length - 1].gen), xFor(visible.length - 1), height - 4);
  }

  function drawLine(key, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    visible.forEach((point, i) => {
      const x = xFor(i);
      const y = yFor(point[key]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  drawLine('avg', AVG_COLOR);
  drawLine('best', BEST_COLOR);
}
