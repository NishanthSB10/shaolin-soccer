/** OWNER: CHARS. Pose buffers, clip sampling, inertialised transitions, hands. All arrays are preallocated. */
import { ANIM_BONES as AB, animIdx, clips, type Clip } from './assets';
import { clamp, qset, type F32 } from './math';
import { B, BONES, MIRROR, NB } from './rig';
export interface Pose { q: F32; r: F32; c: number }        // local quats (NB), hips offset (x, y, z) in reference metres, contact flags (1 left, 2 right)
export const makePose = (): Pose => { const p = { q: new Float32Array(NB * 4), r: new Float32Array(3), c: 0 }; for (let i = 0; i < NB; i++) p.q[i * 4 + 3] = 1; return p; };
export const clip = (n: string): Clip => clips[n] ?? clips.idle;
/** Adds clip pose * w into `o` (weighted, hemisphere aligned to what is already there); call begin / end around it */
export function begin(o: Pose) { for (let k = 0; k < AB; k++) { const i = animIdx[k] * 4; o.q[i] = o.q[i + 1] = o.q[i + 2] = o.q[i + 3] = 0; } o.r[0] = o.r[1] = o.r[2] = 0; o.c = 0; }
export function accumulate(o: Pose, c: Clip, t: number, w: number, mirror: boolean) {
  if (w <= 0) return; let f = t * c.fps; const n = c.n; if (c.loop) { f %= n; if (f < 0) f += n; } else f = clamp(f, 0, n - 1);
  const a = Math.min(f | 0, n - 1), b = a + 1 < n ? a + 1 : c.loop ? 0 : a, u = f - a, q = c.q, oa = a * AB * 4, ob = b * AB * 4, O = o.q, k1 = w / 32767, m = mirror ? -1 : 1;
  for (let k = 0; k < AB; k++) {
    const i = (mirror ? MIRROR[animIdx[k]] : animIdx[k]) * 4, x = oa + k * 4, y = ob + k * 4, a0 = q[x], a1 = q[x + 1], a2 = q[x + 2], a3 = q[x + 3], b0 = q[y], b1 = q[y + 1], b2 = q[y + 2], b3 = q[y + 3], s = a0 * b0 + a1 * b1 + a2 * b2 + a3 * b3 < 0 ? -u : u, v = 1 - u;
    const q0 = a0 * v + b0 * s, q1 = (a1 * v + b1 * s) * m, q2 = (a2 * v + b2 * s) * m, q3 = a3 * v + b3 * s, g = O[i] * q0 + O[i + 1] * q1 + O[i + 2] * q2 + O[i + 3] * q3 < 0 ? -k1 : k1; O[i] += q0 * g; O[i + 1] += q1 * g; O[i + 2] += q2 * g; O[i + 3] += q3 * g;
  }
  const r = c.r, ra = a * 3, rb = b * 3, k2 = w * 1e-4; o.r[0] += (r[ra] * (1 - u) + r[rb] * u) * k2 * m; o.r[1] += (r[ra + 1] * (1 - u) + r[rb + 1] * u) * k2; o.r[2] += (r[ra + 2] * (1 - u) + r[rb + 2] * u) * k2;
  if (w > .5) { const ct = c.ct[u < .5 ? a : b]; o.c = mirror ? (ct & 1) << 1 | ct >> 1 : ct; }
}
export function end(o: Pose) { const O = o.q; for (let k = 0; k < AB; k++) { const i = animIdx[k] * 4, l = 1 / (Math.sqrt(O[i] * O[i] + O[i + 1] * O[i + 1] + O[i + 2] * O[i + 2] + O[i + 3] * O[i + 3]) || 1); O[i] *= l; O[i + 1] *= l; O[i + 2] *= l; O[i + 3] *= l; } }
/** per-bone weights for layered actions */
const mask = (f: (n: string) => number, names: string[]) => Float32Array.from(names, f);
export const M_FULL = mask(() => 1, BONES);
export const M_UPPER = mask(n => /^(thigh|shin|foot|toe)/.test(n) || n === 'hips' ? 0 : n === 'spine1' ? .45 : n === 'spine2' ? .8 : 1, BONES);
export const M_ARMS = mask(n => /^(clav|arm|fore|hand)/.test(n) ? 1 : n === 'chest' ? .25 : 0, BONES);
export function blendMask(o: Pose, b: Pose, m: F32, w: number) {
  if (w <= 0) return; const O = o.q, Q = b.q;
  for (let k = 0; k < AB; k++) { const j = animIdx[k], t = m[j] * w; if (t <= 0) continue; const i = j * 4, s = O[i] * Q[i] + O[i + 1] * Q[i + 1] + O[i + 2] * Q[i + 2] + O[i + 3] * Q[i + 3] < 0 ? -t : t, v = 1 - t, x = O[i] * v + Q[i] * s, y = O[i + 1] * v + Q[i + 1] * s, z = O[i + 2] * v + Q[i + 2] * s, a = O[i + 3] * v + Q[i + 3] * s, l = 1 / (Math.sqrt(x * x + y * y + z * z + a * a) || 1); O[i] = x * l; O[i + 1] = y * l; O[i + 2] = z * l; O[i + 3] = a * l; }
  if (m[0] > 0) { const t = m[0] * w; for (let k = 0; k < 3; k++) o.r[k] += (b.r[k] - o.r[k]) * t; if (t > .5) o.c = b.c; }
}
/** Inertialisation (quintic, after D. Bollo): a hard cut in the source clips becomes an offset from the last shown pose that dies away with continuous velocity. */
export class Inertia {
  private ax = new Float32Array(AB * 3); private co = new Float32Array((AB + 3) * 6); private p1 = makePose(); private p2 = makePose(); private dt = 1 / 60; private t = 0; private T = 0; private pend = 0; active = false;
  request(sec: number) { this.pend = Math.max(this.pend, sec); }
  reset() { this.active = false; this.pend = 0; }
  private poly(k: number, x: number, v: number, T: number) {
    const c = this.co, o = k * 6; if (v < 0 && x > 0) T = Math.min(T, -5 * x / v); if (v > 0) v = 0; T = Math.max(T, .02); const T2 = T * T; let a = (-8 * v * T - 20 * x) / T2; if (a < 0) a = 0; const T3 = T2 * T;
    c[o] = -(a * T2 + 6 * v * T + 12 * x) / (2 * T3 * T2); c[o + 1] = (3 * a * T2 + 16 * v * T + 30 * x) / (2 * T2 * T2); c[o + 2] = -(3 * a * T2 + 12 * v * T + 20 * x) / (2 * T3); c[o + 3] = a / 2; c[o + 4] = v; c[o + 5] = x;
    this.TT[k] = T;
  }
  private TT = new Float32Array(AB + 3);
  apply(o: Pose, dt: number) {
    const O = o.q;
    if (this.pend > 0) {
      const T = this.pend, A = this.p1.q, Z = this.p2.q, h = 1 / Math.max(this.dt, 1e-3); this.pend = 0; this.t = 0; this.T = T; this.active = true;
      for (let k = 0; k < AB; k++) {
        const i = animIdx[k] * 4, nx = -O[i], ny = -O[i + 1], nz = -O[i + 2], nw = O[i + 3]; let ax = A[i], ay = A[i + 1], az = A[i + 2], aw = A[i + 3];
        let x = aw * nx + ax * nw + ay * nz - az * ny, y = aw * ny - ax * nz + ay * nw + az * nx, z = aw * nz + ax * ny - ay * nx + az * nw, w = aw * nw - ax * nx - ay * ny - az * nz; if (w < 0) { x = -x; y = -y; z = -z; w = -w; }
        const s = Math.sqrt(x * x + y * y + z * z), ang = 2 * Math.atan2(s, w), is = s > 1e-5 ? 1 / s : 0; x *= is; y *= is; z *= is; this.ax[k * 3] = x; this.ax[k * 3 + 1] = y; this.ax[k * 3 + 2] = z;
        ax = Z[i]; ay = Z[i + 1]; az = Z[i + 2]; aw = Z[i + 3]; const X = aw * nx + ax * nw + ay * nz - az * ny, Y = aw * ny - ax * nz + ay * nw + az * nx, U = aw * nz + ax * ny - ay * nx + az * nw, W = aw * nw - ax * nx - ay * ny - az * nz; let p = 2 * Math.atan2(X * x + Y * y + U * z, W); if (p > Math.PI) p -= 2 * Math.PI; else if (p < -Math.PI) p += 2 * Math.PI;
        this.poly(k, ang, clamp((ang - p) * h, -30, 0), T);
      }
      for (let k = 0; k < 3; k++) { let x = this.p1.r[k] - o.r[k], v = (this.p1.r[k] - this.p2.r[k]) * h; const s = x < 0 ? -1 : 1; x *= s; v *= s; this.ax2[k] = s; this.poly(AB + k, x, clamp(v, -6, 0), T); }
    }
    if (this.active) {
      const t = this.t += dt, c = this.co; if (t >= this.T) this.active = false; else {
        for (let k = 0; k < AB; k++) { if (t >= this.TT[k]) continue; const j = k * 6, a = ((((c[j] * t + c[j + 1]) * t + c[j + 2]) * t + c[j + 3]) * t + c[j + 4]) * t + c[j + 5]; if (a < 1e-4) continue; const i = animIdx[k] * 4, s = Math.sin(a * .5), w = Math.cos(a * .5), x = this.ax[k * 3] * s, y = this.ax[k * 3 + 1] * s, z = this.ax[k * 3 + 2] * s, bx = O[i], by = O[i + 1], bz = O[i + 2], bw = O[i + 3]; O[i] = w * bx + x * bw + y * bz - z * by; O[i + 1] = w * by - x * bz + y * bw + z * bx; O[i + 2] = w * bz + x * by - y * bx + z * bw; O[i + 3] = w * bw - x * bx - y * by - z * bz; }
        for (let k = 0; k < 3; k++) { if (t >= this.TT[AB + k]) continue; const j = (AB + k) * 6; o.r[k] += this.ax2[k] * (((((c[j] * t + c[j + 1]) * t + c[j + 2]) * t + c[j + 3]) * t + c[j + 4]) * t + c[j + 5]); }
      }
    }
    if (dt > 1e-6) { const x = this.p2; this.p2 = this.p1; this.p1 = x; x.q.set(O); x.r.set(o.r); this.dt = dt; }
  }
  private ax2 = new Float32Array(3);
}
/** finger pose: curl of the four fingers 0..1, thumb 0..1, spread -..1 */
const FB = ['ix', 'md', 'rg', 'pk'], HB = ['L', 'R'].map(s => ({ th: [B['th1' + s], B['th2' + s], B['th3' + s]], f: FB.map(f => [B[f + '1' + s], B[f + '2' + s]]) }));
export function hand(q: F32, side: 0 | 1, curl: number, thumb: number, spread: number) {
  const H = HB[side], m = side ? 1 : -1;
  for (let k = 0; k < 4; k++) {
    const c = curl * (1 + (k - 1.5) * .07) + (k - 1.5) * .03 * (1 - curl), a = m * (.08 + c * 1.45) * .5, b = m * (.10 + c * 1.95) * .5, sp = (k - 1.5) * -.13 * spread * .5, ca = Math.cos(a), sa = Math.sin(a), cs = Math.cos(sp), ss = Math.sin(sp);
    qset(q, H.f[k][0] * 4, ca * ss, sa * ss, sa * cs, ca * cs); qset(q, H.f[k][1] * 4, 0, 0, Math.sin(b), Math.cos(b));
  }
  // thumb: folds down (x) and across the palm (y)
  thumbQ(q, H.th[0] * 4, .10 + thumb * .55, m * (.05 + thumb * .50)); thumbQ(q, H.th[1] * 4, thumb * .45, m * thumb * .55); thumbQ(q, H.th[2] * 4, thumb * .35, m * thumb * .60);
}
function thumbQ(q: F32, i: number, x: number, y: number) { const a = Math.sin(x * .5), b = Math.cos(x * .5), c = Math.sin(y * .5), d = Math.cos(y * .5); qset(q, i, a * d, b * c, -a * c, b * d);
}
