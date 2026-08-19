// Pure render functions for the top-left stat dashboard: data in, DOM out.
// Keeps main.js focused on orchestration instead of string-templating markup.
import { FITNESS_LABELS, formatScore } from '../evolution/fitness.js';

export function renderRunning(
  hud,
  { generation, secondsLeft, runDuration, populationSize, leaderScore, bestEver, fitnessMode, leaderComplexity },
) {
  const pct = Math.max(0, Math.min(100, (1 - secondsLeft / runDuration) * 100));
  const modeLabel = FITNESS_LABELS[fitnessMode];
  hud.innerHTML = `
    <h2>🧬 Generation ${generation} <span style="opacity:0.6; font-weight:400; font-size:12px">running…</span></h2>
    <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
    <div class="stat-grid">
      <div><div class="stat-label">Time left</div><div class="stat-value">${Math.max(0, secondsLeft).toFixed(1)}s</div></div>
      <div><div class="stat-label">Population</div><div class="stat-value">${populationSize}</div></div>
      <div><div class="stat-label">Leader (${modeLabel})</div><div class="stat-value leader">${formatScore(fitnessMode, leaderScore)}</div></div>
      <div><div class="stat-label">Best ever (${modeLabel})</div><div class="stat-value">${formatScore(fitnessMode, bestEver)}</div></div>
    </div>
    ${
      leaderComplexity
        ? `<div class="hud-complexity">Leader's body: ${leaderComplexity.limbs} limbs · ${leaderComplexity.segments} segments (${leaderComplexity.rotateCount} rotate, ${leaderComplexity.oscillateCount} oscillate)</div>`
        : ''
    }
  `;
}

export function renderResults(hud, { generation, ranked, avg, bestEver, fitnessMode }) {
  const top = ranked.slice(0, 6);
  const modeLabel = FITNESS_LABELS[fitnessMode];
  hud.innerHTML = `
    <h2>Generation ${generation} complete</h2>
    <div class="stat-grid">
      <div><div class="stat-label">Best ever (${modeLabel})</div><div class="stat-value leader">${formatScore(fitnessMode, bestEver)}</div></div>
      <div><div class="stat-label">Gen avg (${modeLabel})</div><div class="stat-value">${formatScore(fitnessMode, avg)}</div></div>
    </div>
    <ol>
      ${top.map((r) => `<li>#${r.id}: ${formatScore(fitnessMode, r.score)}</li>`).join('')}
    </ol>
  `;
}

export function renderReplay(hud, { secondsLeft, distance, bestEver }) {
  hud.innerHTML = `
    <h2>▶ Replaying best creature</h2>
    <div class="stat-grid">
      <div><div class="stat-label">Time left</div><div class="stat-value">${Math.max(0, secondsLeft).toFixed(1)}s</div></div>
      <div><div class="stat-label">Distance so far</div><div class="stat-value leader">${distance.toFixed(1)}</div></div>
      <div><div class="stat-label">Best ever</div><div class="stat-value">${bestEver.toFixed(1)}</div></div>
    </div>
  `;
}

let bannerTimeout = null;

// Briefly flashes a message in the center of the screen for generation
// transitions, so progress reads clearly even at a glance instead of the
// next generation just silently popping in.
export function flashBanner(bannerEl, text, durationMs = 1000) {
  clearTimeout(bannerTimeout);
  bannerEl.textContent = text;
  bannerEl.classList.add('visible');
  bannerTimeout = setTimeout(() => {
    bannerEl.classList.remove('visible');
  }, durationMs);
}

export function renderHallOfFame(container, entries, onReplay) {
  const list = container.querySelector('.fame-list');
  if (entries.length === 0) {
    list.innerHTML = '<div class="empty">No runs yet</div>';
    return;
  }
  list.innerHTML = entries
    .map((entry, i) => `<button class="fame-entry" data-index="${i}"><span>#${i + 1} gen ${entry.generation}</span><span>${formatScore(entry.mode, entry.score)}</span></button>`)
    .join('');
  list.querySelectorAll('.fame-entry').forEach((btn) => {
    btn.addEventListener('click', () => onReplay(entries[Number(btn.dataset.index)]));
  });
}
