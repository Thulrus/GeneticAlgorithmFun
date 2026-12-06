// A pool of evaluation workers. evaluate() splits a generation into small
// chunks and hands them to whichever worker is free, so slow creatures on
// one core don't hold everyone up.

export class WorkerPool {
  constructor(size = defaultSize()) {
    this.size = size;
    this.workers = [];
    this.cfg = 0;
    this.jobSeq = 0;
    this.queue = [];
    this.jobs = new Map(); // job id -> { start, batch }
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      w.inflight = 0; // messages posted that haven't been answered yet (incl. stale ones)
      w.onmessage = (e) => this.onMessage(w, e.data);
      w.onerror = (e) => console.error('worker error', e.message);
      this.workers.push(w);
    }
  }

  configure(design, env) {
    this.cfg++;
    this.queue = [];
    for (const [, t] of this.jobs) {
      if (!t.batch.cancelled) { t.batch.cancelled = true; t.batch.resolve(null); }
    }
    this.jobs.clear();
    for (const w of this.workers) w.postMessage({ type: 'config', design, env, cfg: this.cfg });
  }

  // Resolves with results in the same order as `genomes`, or null if a new
  // configuration arrived before it finished.
  evaluate(genomes, onProgress) {
    return new Promise((resolve) => {
      const chunk = Math.max(1, Math.min(8, Math.ceil(genomes.length / (this.size * 3))));
      const batch = { remaining: genomes.length, total: genomes.length, results: new Array(genomes.length), resolve, onProgress, cancelled: false };
      for (let i = 0; i < genomes.length; i += chunk) {
        const job = ++this.jobSeq;
        this.jobs.set(job, { start: i, batch });
        this.queue.push({ job, genomes: genomes.slice(i, i + chunk) });
      }
      this.pump();
    });
  }

  pump() {
    for (const w of this.workers) {
      if (w.inflight > 0 || !this.queue.length) continue;
      const task = this.queue.shift();
      w.inflight++;
      w.postMessage({ type: 'eval', job: task.job, cfg: this.cfg, genomes: task.genomes });
    }
  }

  onMessage(w, m) {
    if (m.type !== 'results') return;
    w.inflight = Math.max(0, w.inflight - 1);
    const t = this.jobs.get(m.job);
    if (t && m.cfg === this.cfg && !t.batch.cancelled) {
      this.jobs.delete(m.job);
      const b = t.batch;
      m.results.forEach((r, k) => { b.results[t.start + k] = r; });
      b.remaining -= m.results.length;
      b.onProgress?.(1 - b.remaining / b.total);
      if (b.remaining <= 0) b.resolve(b.results);
    }
    this.pump();
  }
}

function defaultSize() {
  const hc = navigator.hardwareConcurrency || 4;
  return Math.max(1, Math.min(8, hc - 1));
}
