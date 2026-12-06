// A pool of evaluation workers. evaluate() splits a generation into small
// chunks and hands them to whichever worker is free, so slow creatures on
// one core don't hold everyone up.

export class WorkerPool {
  constructor(size = defaultSize()) {
    this.size = size;
    this.workers = [];
    this.cfg = 0;
    this.jobSeq = 0;
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      w.busy = false;
      w.onmessage = (e) => this.onMessage(w, e.data);
      this.workers.push(w);
    }
    this.queue = [];
    this.pending = new Map();
  }

  configure(design, env) {
    this.cfg++;
    this.queue = [];
    for (const [, p] of this.pending) {
      if (!p.cancelled) { p.cancelled = true; p.resolve(null); }
    }
    this.pending.clear();
    for (const w of this.workers) {
      w.busy = false;
      w.postMessage({ type: 'config', design, env, cfg: this.cfg });
    }
  }

  // Resolves with results in the same order as `genomes`, or null if a new
  // configuration arrived before it finished.
  evaluate(genomes, onProgress) {
    return new Promise((resolve) => {
      const results = new Array(genomes.length);
      const chunk = Math.max(1, Math.min(8, Math.ceil(genomes.length / (this.size * 3))));
      const batch = { remaining: genomes.length, results, resolve, onProgress, cancelled: false, total: genomes.length };
      for (let i = 0; i < genomes.length; i += chunk) {
        const job = ++this.jobSeq;
        this.pending.set(job, batch);
        this.queue.push({ job, start: i, genomes: genomes.slice(i, i + chunk) });
      }
      batch.cfg = this.cfg;
      this.pump();
    });
  }

  pump() {
    for (const w of this.workers) {
      if (w.busy || !this.queue.length) continue;
      const task = this.queue.shift();
      w.busy = true;
      w.task = task;
      w.postMessage({ type: 'eval', job: task.job, cfg: this.cfg, genomes: task.genomes });
    }
  }

  onMessage(w, m) {
    w.busy = false;
    if (m.type === 'results' && m.cfg === this.cfg) {
      const batch = this.pending.get(m.job);
      const task = w.task;
      if (batch && !batch.cancelled) {
        this.pending.delete(m.job);
        m.results.forEach((r, k) => { batch.results[task.start + k] = r; });
        batch.remaining -= m.results.length;
        batch.onProgress?.(1 - batch.remaining / batch.total);
        if (batch.remaining <= 0) batch.resolve(batch.results);
      }
    }
    this.pump();
  }

}

function defaultSize() {
  const hc = navigator.hardwareConcurrency || 4;
  return Math.max(1, Math.min(8, hc - 1));
}
