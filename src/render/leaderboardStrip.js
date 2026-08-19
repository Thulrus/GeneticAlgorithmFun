// Draws every creature's relative standing as a dot on a thin horizontal
// strip, colored by rank. This keeps the "whole population moving at once"
// read alive even when the main camera is zoomed in tight on the pack (see
// renderer.js's MAX_ZOOM_WIDTH) rather than the old full-population fit.
import { scoreOf } from '../evolution/fitness.js';

const LEADER_COLOR = '#ffe066';
const MID_COLOR = '#7fb3ff';
const BACK_COLOR = 'rgba(255, 255, 255, 0.35)';
const TRACK_COLOR = 'rgba(255, 255, 255, 0.12)';

export function drawLeaderboardStrip(canvas, creatures, mode = 'distance') {
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);

  if (!creatures || creatures.length === 0) return;

  ctx.strokeStyle = TRACK_COLOR;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, height / 2);
  ctx.lineTo(width, height / 2);
  ctx.stroke();

  const scores = creatures.map((c) => scoreOf(c, mode));
  const min = Math.min(...scores, 0);
  const max = Math.max(...scores, 1);
  const span = Math.max(max - min, 1);

  const ranked = [...creatures].sort((a, b) => scoreOf(b, mode) - scoreOf(a, mode));
  const rankOf = new Map(ranked.map((c, i) => [c, i]));

  creatures.forEach((creature, i) => {
    const frac = (scores[i] - min) / span;
    const x = 4 + frac * (width - 8);
    const rank = rankOf.get(creature);
    const color = rank === 0 ? LEADER_COLOR : rank < creatures.length * 0.2 ? MID_COLOR : BACK_COLOR;
    const radius = rank === 0 ? 4 : 2.5;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, height / 2, radius, 0, Math.PI * 2);
    ctx.fill();
  });
}
