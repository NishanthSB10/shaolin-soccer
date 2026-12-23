/** OWNER: CHARS. Flat quaternion maths on typed arrays: no allocations. Quaternions are xyzw. */
export type F32 = Float32Array;
export const PI = Math.PI, TAU = PI * 2;
export const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const wrap = (a: number) => { a = (a + PI) % TAU; return a < 0 ? a + PI : a - PI; };
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** exponential damping factor for a rate (1/s) */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
export function qmul(o: F32, oi: number, a: F32, ai: number, b: F32, bi: number) {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by; o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx; o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
/** o = conj(a) * b */
export function qimul(o: F32, oi: number, a: F32, ai: number, b: F32, bi: number) {
  const ax = -a[ai], ay = -a[ai + 1], az = -a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by; o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx; o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
/** o = a * conj(b) */
export function qmuli(o: F32, oi: number, a: F32, ai: number, b: F32, bi: number) {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3], bx = -b[bi], by = -b[bi + 1], bz = -b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by; o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx; o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
/** a[ai] = (x,y,z,w) * a[ai] */
export function qpre(a: F32, ai: number, x: number, y: number, z: number, w: number) {
  const bx = a[ai], by = a[ai + 1], bz = a[ai + 2], bw = a[ai + 3];
  a[ai] = w * bx + x * bw + y * bz - z * by; a[ai + 1] = w * by - x * bz + y * bw + z * bx; a[ai + 2] = w * bz + x * by - y * bx + z * bw; a[ai + 3] = w * bw - x * bx - y * by - z * bz;
}
/** a[ai] = a[ai] * (x,y,z,w) */
export function qpost(a: F32, ai: number, x: number, y: number, z: number, w: number) {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  a[ai] = aw * x + ax * w + ay * z - az * y; a[ai + 1] = aw * y - ax * z + ay * w + az * x; a[ai + 2] = aw * z + ax * y - ay * x + az * w; a[ai + 3] = aw * w - ax * x - ay * y - az * z;
}
/** rotate about a main axis (0 x, 1 y, 2 z) in parent space */
export function rot(a: F32, ai: number, axis: 0 | 1 | 2, ang: number) { const s = Math.sin(ang * .5), c = Math.cos(ang * .5); qpre(a, ai, axis === 0 ? s : 0, axis === 1 ? s : 0, axis === 2 ? s : 0, c); }
export function qset(a: F32, ai: number, x: number, y: number, z: number, w: number) { a[ai] = x; a[ai + 1] = y; a[ai + 2] = z; a[ai + 3] = w; }
export function qnorm(a: F32, ai: number) { const l = 1 / (Math.sqrt(a[ai] * a[ai] + a[ai + 1] * a[ai + 1] + a[ai + 2] * a[ai + 2] + a[ai + 3] * a[ai + 3]) || 1); a[ai] *= l; a[ai + 1] *= l; a[ai + 2] *= l; a[ai + 3] *= l; }
/** o = nlerp(a, b, t), shortest arc */
export function qlerp(o: F32, oi: number, a: F32, ai: number, b: F32, bi: number, t: number) {
  const d = a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3], s = 1 - t, u = d < 0 ? -t : t;
  const x = a[ai] * s + b[bi] * u, y = a[ai + 1] * s + b[bi + 1] * u, z = a[ai + 2] * s + b[bi + 2] * u, w = a[ai + 3] * s + b[bi + 3] * u, l = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1);
  o[oi] = x * l; o[oi + 1] = y * l; o[oi + 2] = z * l; o[oi + 3] = w * l;
}
/** o[oi..+2] = q * v */
export function qrot(o: F32, oi: number, q: F32, qi: number, x: number, y: number, z: number) {
  const a = q[qi], b = q[qi + 1], c = q[qi + 2], w = q[qi + 3], tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  o[oi] = x + w * tx + b * tz - c * ty; o[oi + 1] = y + w * ty + c * tx - a * tz; o[oi + 2] = z + w * tz + a * ty - b * tx;
}
/** quaternion from an orthonormal frame given by its columns x, y, z */
export function qframe(o: F32, oi: number, xx: number, xy: number, xz: number, yx: number, yy: number, yz: number, zx: number, zy: number, zz: number) {
  const t = xx + yy + zz; let x, y, z, w;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; w = s / 4; x = (yz - zy) / s; y = (zx - xz) / s; z = (xy - yx) / s; }
  else if (xx > yy && xx > zz) { const s = Math.sqrt(1 + xx - yy - zz) * 2; w = (yz - zy) / s; x = s / 4; y = (yx + xy) / s; z = (zx + xz) / s; }
  else if (yy > zz) { const s = Math.sqrt(1 + yy - xx - zz) * 2; w = (zx - xz) / s; x = (yx + xy) / s; y = s / 4; z = (zy + yz) / s; }
  else { const s = Math.sqrt(1 + zz - xx - yy) * 2; w = (xy - yx) / s; x = (zx + xz) / s; y = (zy + yz) / s; z = s / 4; }
  o[oi] = x; o[oi + 1] = y; o[oi + 2] = z; o[oi + 3] = w;
}
