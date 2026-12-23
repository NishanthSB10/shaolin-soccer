/** OWNER: SIM. Football flight, ground, goals, barrier and the shooting solver. */
import { BALL_MASS, BALL_R, GOAL_DEPTH, GOAL_H, GOAL_HALF_W, GRAVITY, HALF_L, HALF_W, POST_R } from '../constants';
import type { BallState, Vec3 } from '../types';
import { clamp, key, type Ctx } from './util';

const R = BALL_R, K = 0.5 * 1.2 * Math.PI * R * R / BALL_MASS;   // rho/2 * area / mass
/** post axes sit just outside the 6.6 x 2.5 m mouth */
const POST_Z = GOAL_HALF_W + POST_R, BAR_Y = GOAL_H + POST_R, HIT_R = R + POST_R;
export const TUNE_BALL = { eGround: 0.64, muGround: 0.45, eWall: 0.74, ePost: 0.72, roll: 0.6, rollV: 0.045, spinDecay: 0.35 };

/** Drag (with a drag-crisis step between 11 and 19 m/s) and Magnus force on v; spin decays. */
export function aero(v: Vec3, w: Vec3, dt: number) {
  const sp2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2]; if (sp2 < 0.25) return;
  const sp = Math.sqrt(sp2), t = clamp((sp - 11) / 8, 0, 1), cd = 0.45 - 0.25 * t * t * (3 - 2 * t), k = K * cd * sp * dt;
  const wl = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2]);
  if (wl > 1) {
    const S = R * wl / sp, m = K * (S / (1 + 1.6 * S)) * sp / wl * dt;
    const x = w[1] * v[2] - w[2] * v[1], y = w[2] * v[0] - w[0] * v[2], z = w[0] * v[1] - w[1] * v[0];
    v[0] += x * m; v[1] += y * m; v[2] += z * m;
    const d = 1 - TUNE_BALL.spinDecay * dt; w[0] *= d; w[1] *= d; w[2] *= d;
  }
  v[0] -= v[0] * k; v[1] -= v[1] * k; v[2] -= v[2] * k;
}

const sv: Vec3 = [0, 0, 0], sw: Vec3 = [0, 0, 0], sp: Vec3 = [0, 0, 0];
/**
 * Launch velocity (into out) so a ball kicked from `from` at `speed` with spin `w` passes through `to`, by shooting the real flight a few times.
 * bend: 0..1 how much of the sideways curl is compensated. Returns the flight time.
 */
export function solveKick(from: Vec3, to: Vec3, speed: number, w: Vec3, bend: number, out: Vec3): number {
  const dx = to[0] - from[0], dz = to[2] - from[2], D = Math.max(0.5, Math.sqrt(dx * dx + dz * dz)), fx = dx / D, fz = dz / D;
  let lat = 0, ay = to[1] - from[1] + 4.9 * (D / speed) ** 2, az = 0, T = D / speed;
  for (let it = 0; it < 5; it++) {
    ay = clamp(ay, -D * 1.2, D * 1.2); az = clamp(az, -D * 0.5, D * 0.5);
    const l = speed / Math.sqrt(D * D + ay * ay + az * az);
    out[0] = (fx * D - fz * az) * l; out[1] = ay * l; out[2] = (fz * D + fx * az) * l;
    if (it === 4) break;
    sv[0] = out[0]; sv[1] = out[1]; sv[2] = out[2]; sw[0] = w[0]; sw[1] = w[1]; sw[2] = w[2]; sp[0] = sp[1] = sp[2] = 0;
    const h = 1 / 60; let along = 0, prev = 0, n = 0;
    for (; n < 150 && along < D; n++) { sv[1] -= GRAVITY * h; aero(sv, sw, h); sp[0] += sv[0] * h; sp[1] += sv[1] * h; sp[2] += sv[2] * h; prev = along; along = sp[0] * fx + sp[2] * fz; }
    if (along < D) { ay += D * 0.15; T = n * h; continue; }                    // too weak: loft it more
    const f = 1 - (along - D) / Math.max(1e-6, along - prev);
    ay -= sp[1] - sv[1] * h * (1 - f) - (to[1] - from[1]);
    const e = -sp[0] * fz + sp[2] * fx; if (it === 0) lat = e * (1 - bend);
    az -= e - lat; T = (n - 1 + f) * h;
  }
  return T;
}
/** Lofted ball at a launch angle that comes down through height `to[1]` at `to`. Returns the flight time. */
export function solveLob(from: Vec3, to: Vec3, angle: number, w: Vec3, out: Vec3): number {
  const dx = to[0] - from[0], dz = to[2] - from[2], D = Math.max(1, Math.sqrt(dx * dx + dz * dz)), fx = dx / D, fz = dz / D, ca = Math.cos(angle), sa = Math.sin(angle);
  let v = Math.sqrt(GRAVITY * D / Math.sin(2 * angle)) * 1.1, T = 1;
  for (let it = 0; it < 6; it++) {
    v = clamp(v, 4, 34); out[0] = fx * ca * v; out[1] = sa * v; out[2] = fz * ca * v; if (it === 5) break;
    sv[0] = out[0]; sv[1] = out[1]; sv[2] = out[2]; sw[0] = w[0]; sw[1] = w[1]; sw[2] = w[2]; sp[0] = sp[2] = 0; sp[1] = from[1];
    const h = 1 / 60; let n = 0;
    for (; n < 240; n++) { sv[1] -= GRAVITY * h; aero(sv, sw, h); sp[0] += sv[0] * h; sp[1] += sv[1] * h; sp[2] += sv[2] * h; if (sv[1] < 0 && sp[1] <= to[1]) break; }
    const got = Math.max(0.5, sp[0] * fx + sp[2] * fz); v *= Math.sqrt(D / got); T = n * h;
  }
  return T;
}

function bounceEv(c: Ctx, on: 'ground' | 'wall' | 'post' | 'net' | 'player', nx: number, ny: number, nz: number, speed: number) {
  for (let i = c.ev.length - 1; i >= 0; i--) { const e = c.ev[i]; if (e.t === 'bounce' && e.on === on) return; }
  const p = c.s.ball.p; c.ev.push({ key: key(c, 'bounce', on), tick: c.s.tick, t: 'bounce', p: [p[0], p[1], p[2]], n: [nx, ny, nz], speed, on });
}
export { bounceEv };

/** Bounce off a surface with normal n: restitution e, friction mu coupled with spin (thin spherical shell). Returns impact speed. */
export function reflect(b: BallState, nx: number, ny: number, nz: number, e: number, mu: number): number {
  const v = b.v, w = b.w, vn = v[0] * nx + v[1] * ny + v[2] * nz; if (vn >= 0) return 0;
  // slip velocity of the contact point: v_t + w x (-R n)
  const rx = -R * nx, ry = -R * ny, rz = -R * nz;
  const ux = v[0] - vn * nx + w[1] * rz - w[2] * ry, uy = v[1] - vn * ny + w[2] * rx - w[0] * rz, uz = v[2] - vn * nz + w[0] * ry - w[1] * rx;
  const ul = Math.sqrt(ux * ux + uy * uy + uz * uz), jn = -(1 + e) * vn, jt = ul > 1e-6 ? Math.min(mu * jn, 0.4 * ul) / ul : 0;
  const jx = -ux * jt, jy = -uy * jt, jz = -uz * jt, I = 1.5 / (R * R);
  v[0] += nx * jn + jx; v[1] += ny * jn + jy; v[2] += nz * jn + jz;
  w[0] += (ry * jz - rz * jy) * I; w[1] += (rz * jx - rx * jz) * I; w[2] += (rx * jy - ry * jx) * I;
  return -vn;
}

/** Ground, posts, barrier and net for the ball at its current position. h = substep. wasIn = began the tick inside a goal. */
export function collideWorld(c: Ctx, b: BallState, h: number, keepIn: boolean) {
  const p = b.p, v = b.v;
  if (p[1] < R) {
    p[1] = R;
    if (v[1] < 0) {
      if (v[1] > -0.75) { v[1] = 0; roll(b, h); }
      else { const e = TUNE_BALL.eGround * (1 - clamp(-v[1] / 90, 0, 0.2)), s = reflect(b, 0, 1, 0, e, TUNE_BALL.muGround); if (s > 1.1) bounceEv(c, 'ground', 0, 1, 0, s); }
    }
  }
  const sx = p[0] < 0 ? -1 : 1, ax = p[0] * sx;
  if (ax > HALF_L - 0.6) {
    const sz = p[2] < 0 ? -1 : 1;
    if (p[1] < BAR_Y) post(c, b, p[0] - sx * HALF_L, 0, p[2] - sz * POST_Z);
    if (p[2] * sz < POST_Z) post(c, b, p[0] - sx * HALF_L, p[1] - BAR_Y, 0);
    const mouth = Math.abs(p[2]) < GOAL_HALF_W && p[1] < GOAL_H, x = p[0] * sx;
    if (x > HALF_L && p[2] * sz < GOAL_HALF_W + 0.45 && p[1] < GOAL_H + 0.45) net(c, b, sx, h, keepIn);
    else if (!mouth && x > HALF_L - R) { p[0] = sx * (HALF_L - R); const s = reflect(b, -sx, 0, 0, TUNE_BALL.eWall, 0.12); if (s > 1) bounceEv(c, 'wall', -sx, 0, 0, s); }
  }
  if (Math.abs(p[2]) > HALF_W - R) { const s0 = p[2] < 0 ? -1 : 1; p[2] = s0 * (HALF_W - R); const s = reflect(b, 0, 0, -s0, TUNE_BALL.eWall, 0.12); if (s > 1) bounceEv(c, 'wall', 0, 0, -s0, s); }
  if (p[1] > 30) { p[1] = 30; if (v[1] > 0) v[1] = 0; }
}
function post(c: Ctx, b: BallState, dx: number, dy: number, dz: number) {
  const d2 = dx * dx + dy * dy + dz * dz; if (d2 >= HIT_R * HIT_R) return;
  const d = Math.sqrt(d2) || 1e-6, nx = d2 ? dx / d : -Math.sign(b.p[0]), ny = dy / d, nz = dz / d, k = HIT_R - d;
  b.p[0] += nx * k; b.p[1] += ny * k; b.p[2] += nz * k;
  const s = reflect(b, nx, ny, nz, TUNE_BALL.ePost, 0.15); if (s > 1) bounceEv(c, 'post', nx, ny, nz, s);
}
/** Soft net box behind the goal line: a damped spring that gives up to 0.35 m, so the net bulges and the ball drops. */
function net(c: Ctx, b: BallState, sx: number, h: number, keepIn: boolean) {
  const p = b.p, v = b.v, give = 0.35; let touched = 0;
  const px = p[0] * sx - (HALF_L + GOAL_DEPTH - R), sz = p[2] < 0 ? -1 : 1, pz = p[2] * sz - (GOAL_HALF_W - R), py = p[1] - (GOAL_H - R);
  const damp = Math.exp(-26 * h);
  if (px > 0) { const o = v[0] * sx; if (o > 3 && px <= o * h * 1.01) bounceEv(c, 'net', -sx, 0, 0, o); v[0] = (o - 420 * px * h) * (o > 0 ? damp : 0.9) * sx; if (px > give) { p[0] = sx * (HALF_L + GOAL_DEPTH - R + give); if (v[0] * sx > 0) v[0] = 0; } touched = 1; }
  if (pz > 0) { const o = v[2] * sz; if (o > 3 && pz <= o * h * 1.01) bounceEv(c, 'net', 0, 0, -sz, o); v[2] = (o - 420 * pz * h) * (o > 0 ? damp : 0.9) * sz; if (pz > give) { p[2] = sz * (GOAL_HALF_W - R + give); if (v[2] * sz > 0) v[2] = 0; } touched = 1; }
  if (py > 0) { if (v[1] > 3 && py <= v[1] * h * 1.01) bounceEv(c, 'net', 0, -1, 0, v[1]); v[1] = (v[1] - 420 * py * h) * (v[1] > 0 ? damp : 0.9); if (py > give) { p[1] = GOAL_H - R + give; if (v[1] > 0) v[1] = 0; } touched = 1; }
  if (touched) { const d = Math.exp(-7 * h); v[0] *= d; v[2] *= d; b.w[0] *= d; b.w[1] *= d; b.w[2] *= d; }
  if (keepIn && p[0] * sx < HALF_L + 0.3 && v[0] * sx < 0) { v[0] *= -0.2; }
}
/** Grass: sliding friction until the ball rolls, then gentle rolling resistance. */
function roll(b: BallState, h: number) {
  const v = b.v, w = b.w, ux = v[0] + w[2] * R, uz = v[2] - w[0] * R, u = Math.sqrt(ux * ux + uz * uz);
  if (u > 1e-4) { const j = Math.min(TUNE_BALL.muGround * GRAVITY * h, 0.4 * u) / u, I = 1.5 / R; v[0] -= ux * j; v[2] -= uz * j; w[2] -= ux * j * I; w[0] += uz * j * I; }
  const sp = Math.sqrt(v[0] * v[0] + v[2] * v[2]), dec = (TUNE_BALL.roll + TUNE_BALL.rollV * sp) * h, f = sp > dec ? 1 - dec / sp : 0;
  v[0] *= f; v[2] *= f; w[0] *= f; w[2] *= f; w[1] *= 1 - 2 * h;
}
/** Where a free ball will be after t seconds (simple ballistic + rolling estimate, bounce ignored). */
export function predictBall(b: BallState, t: number, out: Vec3): Vec3 {
  const g = b.power === 'none' ? GRAVITY : 0, onG = b.p[1] < R + 0.03 && Math.abs(b.v[1]) < 0.8, k = onG ? Math.max(0, 1 - 0.04 * t) : 1 - 0.1 * t;
  out[0] = b.p[0] + b.v[0] * t * k; out[2] = b.p[2] + b.v[2] * t * k;
  let y = onG ? R : b.p[1] + b.v[1] * t - 0.5 * g * t * t;
  if (y < R) { y = R + Math.min(0.5, (R - y) * 0.35); } out[1] = y; return out;
}
