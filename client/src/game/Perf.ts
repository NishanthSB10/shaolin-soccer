/** F3 overlay (and the small fps counter from the settings). Refreshes 4x per second; recording costs a few typed-array writes. */
import type { IEngine, IVfx } from '../contracts';
const N = 256;
export class Perf {
  private el: HTMLDivElement; private full = false; private small = false; private i = 0; private n = 0; private t = 0;
  private ft = new Float32Array(N); private js = new Float32Array(N); private sim = new Float32Array(N); private gl = new Float32Array(N); private tmp = new Float32Array(N);
  extra: () => string = () => '';
  constructor(root: HTMLElement) { this.el = document.createElement('div'); this.el.style.cssText = 'position:fixed;left:10px;top:10px;z-index:60;font:12px/1.45 ui-monospace,Consolas,monospace;color:#d8ffe9;background:rgba(4,8,12,.72);padding:6px 10px;border-radius:4px;white-space:pre;pointer-events:none;display:none;font-variant-numeric:tabular-nums'; root.append(this.el); }
  toggle() { this.full = !this.full; this.show(); } setSmall(on: boolean) { this.small = on; this.show(); }
  private show() { this.el.style.display = this.full || this.small ? 'block' : 'none'; this.t = 1; }
  /** seconds, ms, ms, ms */
  record(frame: number, js: number, sim: number, gl: number) { const i = this.i = (this.i + 1) % N; this.ft[i] = frame * 1000; this.js[i] = js; this.sim[i] = sim; this.gl[i] = gl; if (this.n < N) this.n++; }
  private pct(a: Float32Array, p: number) { const n = this.n; if (!n) return 0; const s = this.tmp.subarray(0, n); s.set(a.subarray(0, n)); s.sort(); return s[Math.min(n - 1, Math.floor(n * p))]; }
  private avg(a: Float32Array) { let s = 0; for (let i = 0; i < this.n; i++) s += a[i]; return this.n ? s / this.n : 0; }
  data() { return { frames: this.n, fps: 1000 / Math.max(0.01, this.avg(this.ft)), frameP50: this.pct(this.ft, 0.5), frameP95: this.pct(this.ft, 0.95), frameP99: this.pct(this.ft, 0.99), js: this.avg(this.js), jsP95: this.pct(this.js, 0.95), sim: this.avg(this.sim), simP95: this.pct(this.sim, 0.95), gl: this.avg(this.gl) }; }
  reset() { this.n = 0; this.i = 0; }
  update(dt: number, engine: IEngine, fx: IVfx | null) {
    if (!this.full && !this.small) return; if ((this.t += dt) < 0.25) return; this.t = 0; const d = this.data();
    if (!this.full) { this.el.textContent = `${d.fps.toFixed(0)} fps`; return; }
    const s = engine.stats(), m = engine.renderer.info, v = fx?.stats?.();
    this.el.textContent = `${d.fps.toFixed(0)} fps   ${s.quality}\nframe  ${d.frameP50.toFixed(1)} ms   p95 ${d.frameP95.toFixed(1)}   p99 ${d.frameP99.toFixed(1)}\njs     ${d.js.toFixed(2)} ms   p95 ${d.jsP95.toFixed(2)}\nsim    ${d.sim.toFixed(2)} ms   p95 ${d.simP95.toFixed(2)}\nsubmit ${d.gl.toFixed(2)} ms\ncalls  ${s.calls}   tris ${(s.tris / 1000).toFixed(0)}k` +
      (v ? `\nvfx    ${v.calls} calls   ${v.live} live   ${v.ms.toFixed(2)} ms` : '') + `\ngeo ${m.memory.geometries}   tex ${m.memory.textures}   prog ${m.programs?.length ?? 0}` + this.extra();
  }
}
