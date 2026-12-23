/** OWNER: CHARS. The shared 56-bone skeleton (same as tools/players/skel.py), forward kinematics, IK and skinning matrices on flat arrays. */
import { qframe, qmul, qrot, type F32 } from './math';
const ARM = ['clav', 'arm', 'armT', 'fore', 'foreT', 'hand', 'th1', 'th2', 'th3', 'ix1', 'ix2', 'md1', 'md2', 'rg1', 'rg2', 'pk1', 'pk2'], LEG = ['thigh', 'shin', 'foot', 'toe'];
export const BONES = ['hips', 'spine1', 'spine2', 'chest', 'neck', 'head', 'jaw', 'eyeL', 'eyeR', 'lidL', 'lidR', ...ARM.map(a => a + 'L'), ...ARM.map(a => a + 'R'), ...LEG.map(a => a + 'L'), ...LEG.map(a => a + 'R'), 'hair1', 'hair2', 'hair3'];
export const NB = BONES.length;
export const B: Record<string, number> = Object.fromEntries(BONES.map((n, i) => [n, i]));
const P: Record<string, string> = { spine1: 'hips', spine2: 'spine1', chest: 'spine2', neck: 'chest', head: 'neck', jaw: 'head', eyeL: 'head', eyeR: 'head', lidL: 'head', lidR: 'head', hair1: 'head', hair2: 'hair1', hair3: 'hair2' };
for (const s of 'LR') {
  Object.assign(P, { ['clav' + s]: 'chest', ['arm' + s]: 'clav' + s, ['armT' + s]: 'arm' + s, ['fore' + s]: 'arm' + s, ['foreT' + s]: 'fore' + s, ['hand' + s]: 'fore' + s, ['thigh' + s]: 'hips', ['shin' + s]: 'thigh' + s, ['foot' + s]: 'shin' + s, ['toe' + s]: 'foot' + s });
  for (const f of ['th', 'ix', 'md', 'rg', 'pk']) { P[f + '1' + s] = 'hand' + s; for (const k of [2, 3]) if (B[f + k + s] !== undefined) P[f + k + s] = f + (k - 1) + s; }
}
export const PARENT = Int8Array.from(BONES, n => P[n] ? B[P[n]] : -1);
export const MIRROR = Uint8Array.from(BONES, n => { const e = n[n.length - 1], m = n.slice(0, -1) + (e === 'L' ? 'R' : 'L'); return (e === 'L' || e === 'R') && B[m] !== undefined ? B[m] : B[n]; });

export interface RigData { height: number; J: number[][]; C: number[][]; off: number[][]; leg: number; sole: number }
export class Rig {
  J = new Float32Array(NB * 3); C = new Float32Array(NB * 4); off = new Float32Array(NB * 3); height: number; leg: number; sole: number; ankle: number; toeH: number; toeZ: number; thighLen: number; shinLen: number; upLen: number; foLen: number;
  constructor(d: RigData) {
    d.J.forEach((a, i) => this.J.set(a, i * 3)); d.C.forEach((a, i) => this.C.set(a, i * 4)); d.off.forEach((a, i) => this.off.set(a, i * 3)); this.height = d.height; this.leg = d.leg; this.sole = d.sole;
    const l = (n: string) => Math.hypot(...d.off[B[n]]); this.ankle = d.J[B.footL][1]; this.toeH = d.J[B.toeL][1]; this.toeZ = d.off[B.toeL][2]; this.thighLen = l('shinL'); this.shinLen = l('footL'); this.upLen = l('foreL'); this.foLen = l('handL');
  }
}
/** globals G (quats) and positions X from local rotations q and the hips position; from..to lets IK refresh a part of the chain */
export function fk(rig: Rig, q: F32, rx: number, ry: number, rz: number, G: F32, X: F32) {
  const off = rig.off; G[0] = q[0]; G[1] = q[1]; G[2] = q[2]; G[3] = q[3]; X[0] = rx; X[1] = ry; X[2] = rz;
  for (let i = 1; i < NB; i++) {
    const p = PARENT[i] * 4, x = PARENT[i] * 3, o = i * 3; qmul(G, i * 4, G, p, q, i * 4); qrot(X, o, G, p, off[o], off[o + 1], off[o + 2]); X[o] += X[x]; X[o + 1] += X[x + 1]; X[o + 2] += X[x + 2];
  }
}
export function fkFrom(rig: Rig, q: F32, G: F32, X: F32, list: Int8Array) {
  const off = rig.off;
  for (let k = 0; k < list.length; k++) { const i = list[k], p = PARENT[i] * 4, x = PARENT[i] * 3, o = i * 3; qmul(G, i * 4, G, p, q, i * 4); qrot(X, o, G, p, off[o], off[o + 1], off[o + 2]); X[o] += X[x]; X[o + 1] += X[x + 1]; X[o + 2] += X[x + 2]; }
}
const childrenOf = (n: string) => { const s = new Set([B[n]]), r: number[] = []; for (let i = 0; i < NB; i++) if (s.has(PARENT[i])) { s.add(i); r.push(i); } return Int8Array.from(r); };
export const HAND_KIDS = [childrenOf('handL'), childrenOf('handR')];
const T = new Float32Array(16);
/** Two-bone IK writing globals. a, b, c = chain joints (hip, knee, ankle). Bones point along -Y in their canonical frame.
    (px,py,pz) = pole direction hint. bend: +1 knee (joint goes towards the pole). keep = global rotation of the end is left as it is. */
export function ik2(G: F32, X: F32, a: number, b: number, c: number, la: number, lb: number, tx: number, ty: number, tz: number, px: number, py: number, pz: number) {
  const hx = X[a * 3], hy = X[a * 3 + 1], hz = X[a * 3 + 2]; let dx = tx - hx, dy = ty - hy, dz = tz - hz; const L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, m = (la + lb) * .9992, lc = L > m ? m : L < Math.abs(la - lb) + .02 ? Math.abs(la - lb) + .02 : L;
  dx /= L; dy /= L; dz /= L; let k = px * dx + py * dy + pz * dz, fx = px - dx * k, fy = py - dy * k, fz = pz - dz * k; k = 1 / (Math.sqrt(fx * fx + fy * fy + fz * fz) || 1e-6); fx *= k; fy *= k; fz *= k;
  let ca = (la * la + lc * lc - lb * lb) / (2 * la * lc); ca = ca > 1 ? 1 : ca < -1 ? -1 : ca; const sa = Math.sqrt(1 - ca * ca);
  const kx = hx + dx * la * ca + fx * la * sa, ky = hy + dy * la * ca + fy * la * sa, kz = hz + dz * la * ca + fz * la * sa, ex = hx + dx * lc, ey = hy + dy * lc, ez = hz + dz * lc;
  // side axis: x = cross(d, f) gives +X for a leg pointing down with the pole forward
  const sx = -(dy * fz - dz * fy), sy = -(dz * fx - dx * fz), sz = -(dx * fy - dy * fx);
  put(G, a, hx - kx, hy - ky, hz - kz, sx, sy, sz); put(G, b, kx - ex, ky - ey, kz - ez, sx, sy, sz);
  X[b * 3] = kx; X[b * 3 + 1] = ky; X[b * 3 + 2] = kz; X[c * 3] = ex; X[c * 3 + 1] = ey; X[c * 3 + 2] = ez;
}
function put(G: F32, i: number, yx: number, yy: number, yz: number, sx: number, sy: number, sz: number) {
  let l = 1 / Math.sqrt(yx * yx + yy * yy + yz * yz); yx *= l; yy *= l; yz *= l; l = sx * yx + sy * yy + sz * yz; sx -= yx * l; sy -= yy * l; sz -= yz * l; l = 1 / (Math.sqrt(sx * sx + sy * sy + sz * sz) || 1); sx *= l; sy *= l; sz *= l;
  qframe(G, i * 4, sx, sy, sz, yx, yy, yz, sy * yz - sz * yy, sz * yx - sx * yz, sx * yy - sy * yx);
}
const AX = [['clavL', 'armL', 'armTL', 'foreL', 'foreTL', 'handL'], ['clavR', 'armR', 'armTR', 'foreR', 'foreTR', 'handR']].map(a => a.map(n => B[n]));
/** twist part of conj(G[p]) * G[i] around Y, scaled by k -> T[o..o+3] */
function yTwist(G: F32, p: number, i: number, k: number, o: number) {
  const ax = -G[p], ay = -G[p + 1], az = -G[p + 2], aw = G[p + 3], bx = G[i], by = G[i + 1], bz = G[i + 2], bw = G[i + 3]; let y = aw * by - ax * bz + ay * bw + az * bx, w = aw * bw - ax * bx - ay * by - az * bz; if (w < 0) { y = -y; w = -w; }
  const a = Math.atan2(y, w) * k; T[o] = 0; T[o + 1] = Math.sin(a); T[o + 2] = 0; T[o + 3] = Math.cos(a);
}
const Q = new Float32Array(8);
/** skinning matrices (column major, model space) from globals */
export function skin(rig: Rig, G: F32, X: F32, M: F32) {
  const J = rig.J, C = rig.C;
  for (let s = 0; s < 2; s++) {           // spread arm twist over the helper bones: no candy wrappers
    const a = AX[s], c = a[0] * 4, ar = a[1] * 4, at = a[2] * 4, f = a[3] * 4, ft = a[4] * 4, h = a[5] * 4;
    yTwist(G, c, ar, -.65, 0); yTwist(G, ar, f, -.6, 4); yTwist(G, f, h, .5, 8);
    G[at] = G[ar]; G[at + 1] = G[ar + 1]; G[at + 2] = G[ar + 2]; G[at + 3] = G[ar + 3]; X[a[2] * 3] = X[a[1] * 3]; X[a[2] * 3 + 1] = X[a[1] * 3 + 1]; X[a[2] * 3 + 2] = X[a[1] * 3 + 2];
    qmul(G, ft, G, f, T, 8); qmul(Q, 0, G, f, T, 4); qmul(Q, 4, G, ar, T, 0); for (let k = 0; k < 4; k++) { G[f + k] = Q[k]; G[ar + k] = Q[4 + k]; }
  }
  for (let i = 0; i < NB; i++) {
    let x3 = i * 3; const o = i * 16; qmul(Q, 0, G, i * 4, C, i * 4); const x = Q[0], y = Q[1], z = Q[2], w = Q[3]; let jx = J[x3], jy = J[x3 + 1], jz = J[x3 + 2];
    if (i === AX[0][2] || i === AX[1][2]) { x3 = (i - 1) * 3; jx = J[x3]; jy = J[x3 + 1]; jz = J[x3 + 2]; } else if (i === AX[0][4] || i === AX[1][4]) { x3 = (i - 1) * 3; jx = J[x3]; jy = J[x3 + 1]; jz = J[x3 + 2]; }
    const m0 = 1 - 2 * (y * y + z * z), m1 = 2 * (x * y + z * w), m2 = 2 * (x * z - y * w), m4 = 2 * (x * y - z * w), m5 = 1 - 2 * (x * x + z * z), m6 = 2 * (y * z + x * w), m8 = 2 * (x * z + y * w), m9 = 2 * (y * z - x * w), m10 = 1 - 2 * (x * x + y * y);
    M[o] = m0; M[o + 1] = m1; M[o + 2] = m2; M[o + 4] = m4; M[o + 5] = m5; M[o + 6] = m6; M[o + 8] = m8; M[o + 9] = m9; M[o + 10] = m10;
    M[o + 12] = X[x3] - (m0 * jx + m4 * jy + m8 * jz); M[o + 13] = X[x3 + 1] - (m1 * jx + m5 * jy + m9 * jz); M[o + 14] = X[x3 + 2] - (m2 * jx + m6 * jy + m10 * jz);
  }
}
