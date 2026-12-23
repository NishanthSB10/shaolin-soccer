/** Frame pacing: turns noisy rAF timestamps into an even dt (snapped to whole refresh intervals; the difference is paid back a few percent per frame). */
export class Pacer {
  period = 1 / 60; raw = 1 / 60;
  private last = -1; private err = 0; private ring = new Float64Array(31); private sorted = new Float64Array(31); private n = 0;
  reset() { this.last = -1; this.err = 0; }
  next(ts: number): number {
    if (this.last < 0) { this.last = ts; return this.period; }
    const raw = Math.max(0, (ts - this.last) / 1000); this.last = ts; this.raw = raw;
    if (raw > 0.25 || raw < 1e-4) { this.err = 0; return raw; }                      // hitch or duplicate timestamp: report as is
    this.ring[this.n++ % 31] = raw;
    if (this.n % 15 === 0 && this.n >= 30) { this.sorted.set(this.ring); this.sorted.sort(); const m = this.sorted[15]; if (this.n === 30 || Math.abs(m / this.period - 1) > 0.05) { this.period = m; this.err = 0; } }
    const k = Math.round(raw / this.period);
    if (this.n < 30 || k < 1 || k > 4 || Math.abs(raw - k * this.period) > 0.3 * this.period) return raw;      // variable refresh or GPU-bound: trust the clock
    this.period += (raw / k - this.period) * 0.004;                                                            // slow: a real display never changes its rate
    const base = k * this.period; this.err += raw - base; const pay = this.err * 0.03; this.err -= pay; return base + pay;
  }
}
/** Ticks from a worker: rAF stops in a hidden or covered tab, worker timers do not. */
export class BackgroundTicker {
  private w: Worker | null = null;
  start(cb: () => void) {
    if (this.w) return;
    try { const url = URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),16)'], { type: 'text/javascript' })); this.w = new Worker(url); URL.revokeObjectURL(url); this.w.onmessage = cb; } catch { /* the tab simply sleeps */ }
  }
  stop() { this.w?.terminate(); this.w = null; }
}
