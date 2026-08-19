// Pure render function for the click-to-inspect side panel: shows the
// selected creature's stats plus its body plan as a torso -> limb -> segment
// tree, and per segment a small node/edge diagram of that segment's brain
// (weight sign = color, magnitude = thickness/opacity) — so a viewer can see
// *why* a creature moves the way it does, not just that it does. This tree
// view is what makes multi-segment limbs (see genome.js) legible instead of
// just looking like an unexplained jumble of extra joints.
import { BRAIN_INPUTS, BRAIN_HIDDEN } from '../genome/genome.js';
import { splitWeights } from '../creature/brain.js';

const POS_COLOR = '#7fd97f';
const NEG_COLOR = '#ff8080';
const NODE_COLOR = '#e8e8e8';
const NODE_RADIUS = 4;

function drawBrainDiagram(canvas, weights) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);

  const { w1, w2 } = splitWeights(weights);
  const inputX = 12;
  const hiddenX = width / 2;
  const outputX = width - 12;
  const inputYs = Array.from({ length: BRAIN_INPUTS }, (_, i) => ((i + 1) * height) / (BRAIN_INPUTS + 1));
  const hiddenYs = Array.from({ length: BRAIN_HIDDEN }, (_, i) => ((i + 1) * height) / (BRAIN_HIDDEN + 1));
  const outputY = height / 2;

  function edge(x1, y1, x2, y2, w) {
    ctx.strokeStyle = w >= 0 ? POS_COLOR : NEG_COLOR;
    ctx.globalAlpha = Math.min(1, Math.abs(w));
    ctx.lineWidth = Math.min(3, 0.5 + Math.abs(w) * 2);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  for (let h = 0; h < BRAIN_HIDDEN; h++) {
    for (let i = 0; i < BRAIN_INPUTS; i++) {
      edge(inputX, inputYs[i], hiddenX, hiddenYs[h], w1[h * BRAIN_INPUTS + i]);
    }
    edge(hiddenX, hiddenYs[h], outputX, outputY, w2[h]);
  }

  ctx.fillStyle = NODE_COLOR;
  function node(x, y) {
    ctx.beginPath();
    ctx.arc(x, y, NODE_RADIUS, 0, Math.PI * 2);
    ctx.fill();
  }
  inputYs.forEach((y) => node(inputX, y));
  hiddenYs.forEach((y) => node(hiddenX, y));
  node(outputX, outputY);
}

// state: { creature, genome, rank, generation } or null to hide the panel.
export function renderInspector(container, state, { onClose, onExport } = {}) {
  if (!state) {
    container.classList.remove('visible');
    container.innerHTML = '';
    return;
  }

  container.classList.add('visible');
  const { creature, genome, rank, generation } = state;
  const limbs = genome.body.limbs;
  const segmentCount = limbs.reduce((sum, limb) => sum + limb.segments.length, 0);

  container.innerHTML = `
    <div class="inspector-header">
      <h3>Creature <span data-stat="rank">${rank ? `#${rank}` : ''}</span></h3>
      <button class="inspector-close" title="Close">✕</button>
    </div>
    <div class="stat-grid">
      <div><div class="stat-label">Distance</div><div class="stat-value" data-stat="distance">${creature.distanceTraveled.toFixed(1)}</div></div>
      <div><div class="stat-label">Limbs</div><div class="stat-value">${limbs.length}</div></div>
      <div><div class="stat-label">Segments</div><div class="stat-value">${segmentCount}</div></div>
      <div><div class="stat-label">Generation</div><div class="stat-value">${generation}</div></div>
    </div>
    <div class="inspector-limbs">
      ${limbs
        .map(
          (limb, limbIndex) => `
        <div class="inspector-limb">
          <div class="limb-label">Limb ${limbIndex + 1}${limb.segments.length > 1 ? ` · ${limb.segments.length}-segment chain` : ''}</div>
          ${limb.segments
            .map(
              (segment, segIndex) => `
            <div class="inspector-segment">
              <div class="segment-meta">Segment ${segIndex + 1} · ${segment.actuatorType === 'oscillate' ? '⇕ oscillate' : '⟳ rotate'} · power ${segment.power.toFixed(2)} · ${segment.width.toFixed(0)}×${segment.height.toFixed(0)} · ∠${segment.angleOffset.toFixed(2)}</div>
              <canvas class="segment-brain" width="220" height="56" data-limb="${limbIndex}" data-segment="${segIndex}"></canvas>
            </div>`,
            )
            .join('')}
        </div>`,
        )
        .join('')}
    </div>
    <button class="inspector-export">Export Genome</button>
  `;

  container.querySelectorAll('.segment-brain').forEach((canvas) => {
    const limbIndex = Number(canvas.dataset.limb);
    const segIndex = Number(canvas.dataset.segment);
    drawBrainDiagram(canvas, limbs[limbIndex].weights[segIndex]);
  });

  container.querySelector('.inspector-close').addEventListener('click', () => onClose?.());
  container.querySelector('.inspector-export').addEventListener('click', () => onExport?.());
}

// Cheap per-tick refresh of the numbers that change while a creature keeps
// running (distance, rank) — deliberately does NOT touch innerHTML, so the
// panel's buttons and brain-diagram canvases stay stable DOM nodes instead of
// being torn down and rebuilt 60 times a second (which both wastes work
// re-drawing static diagrams and can race a real user click on the panel).
export function updateInspectorStats(container, { creature, rank }) {
  const rankEl = container.querySelector('[data-stat="rank"]');
  if (rankEl) rankEl.textContent = rank ? `#${rank}` : '';
  const distanceEl = container.querySelector('[data-stat="distance"]');
  if (distanceEl) distanceEl.textContent = creature.distanceTraveled.toFixed(1);
}
