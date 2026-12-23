/** Frame-rate independent smoothing (closed-form critically damped springs: same path at 60, 144 or 240 Hz). */
export class Spring {
  v = 0;
  constructor(public x = 0, public omega = 10) {}
  set(x: number) { this.x = x; this.v = 0; }
  to(target: number, dt: number, omega = this.omega): number {
    const d = this.x - target, k = (this.v + omega * d) * dt, e = Math.exp(-omega * dt);
    this.v = (this.v - omega * k) * e; this.x = target + (d + k) * e; return this.x;
  }
}
export class Spring3 {
  x = new Spring(); y = new Spring(); z = new Spring();
  constructor(public omega = 10) {}
  set(x: number, y: number, z: number) { this.x.set(x); this.y.set(y); this.z.set(z); }
  to(x: number, y: number, z: number, dt: number, omega = this.omega) { this.x.to(x, dt, omega); this.y.to(y, dt, omega); this.z.to(z, dt, omega); }
}
/** Underdamped impulse response (kick punch, landing dip): x'' = -w²x - 2zwx'. Exact integration. */
export class Bounce {
  x = 0; v = 0;
  constructor(public w: number, public z: number) {}
  hit(v: number) { this.v += v; }
  step(dt: number): number {
    const a = this.w * this.z, wd = this.w * Math.sqrt(1 - this.z * this.z), e = Math.exp(-a * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt), x = this.x, v = this.v;
    this.x = e * (x * c + (v + a * x) / wd * s); this.v = e * (v * c - (v * a + x * this.w * this.w) / wd * s);
    if (Math.abs(this.x) < 1e-6 && Math.abs(this.v) < 1e-5) this.x = this.v = 0;
    return this.x;
  }
}
export const TAU = Math.PI * 2;
export const wrap = (a: number) => a - TAU * Math.floor((a + Math.PI) / TAU);
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (a: number, b: number, x: number) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
export const angLerp = (a: number, b: number, k: number) => a + wrap(b - a) * k;
