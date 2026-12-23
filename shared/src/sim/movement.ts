/** OWNER: SIM. Running, jumping, wind step, wall-run, landing, body facing, player-player contact. */
import { GOAL_DEPTH, GOAL_H, GOAL_HALF_W, HALF_L, HALF_W, PLAYER_R } from '../constants';
import { BTN, type PlayerInput, type PlayerState } from '../types';
import { ACT, strideLen } from './acts';
import { clamp, def, hyp, key, lerp, mass, setAct, smooth, wrap, type Ctx } from './util';

export const MOVE = {
  gravityUp: 14, gravityDown: 20, gravityCut: 26, jump: 5.7, wind: 6.4, windPush: 3.4, windCost: 6, windMax: 10.5,
  jumpBuffer: 0.13, coyote: 0.1, wallTime: 1.15, sprintDrain: 1 / 9, regen: 1 / 6.5,
};
export const jogSpeed = (p: PlayerState) => 5.2 + 0.9 * def(p).speed;
export const sprintSpeed = (p: PlayerState) => 7.35 + 2.35 * def(p).speed;

/** 0 = can steer and start something new right now */
export function busy(p: PlayerState): boolean { return p.stun > 0 || p.actT < ACT[p.act].cancel; }
const steers = (p: PlayerState) => p.act !== 'tackle' && p.act !== 'slide' && p.act !== 'skill' && p.act !== 'dive' && p.act !== 'knockdown' && p.act !== 'wallrun';

export function movePlayer(c: Ctx, p: PlayerState, n: PlayerInput, hasBall: boolean) {
  const dt = c.dt, d = def(p), a = p.act, v = p.v, A = ACT[a];
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  let lx = n.mx, lz = n.mz; const l = hyp(lx, lz); if (l > 1) { lx /= l; lz /= l; }
  const wl = Math.min(1, l);
  let wx = sy * lz - cy * lx, wz = cy * lz + sy * lx;
  const sprintHeld = (n.btn & BTN.SPRINT) !== 0;
  let mul = p.stun > 0 && a !== 'stagger' ? 0 : p.actT < A.cancel || A.dur === Infinity ? A.move : 1;
  const locked = a === 'power' && c.live;                                        // powers.ts drives the body
  if (!steers(p)) mul = 0;
  let sprint = sprintHeld && wl > 0.5 && lz > 0.3 * wl && mul > 0.75 && p.grounded;
  if (sprint) p.stamina = Math.max(0, p.stamina - dt * MOVE.sprintDrain); else p.stamina = Math.min(1, p.stamina + dt * MOVE.regen * (wl > 0.1 ? 0.75 : 1.1));
  const speed = hyp(v[0], v[2]);

  if (p.grounded) {
    if (!locked && a !== 'knockdown' && a !== 'dive' && a !== 'slide' && a !== 'tackle' && a !== 'skill') {
      const f = lz >= 0 ? lerp(0.9, 1, lz) : lerp(0.9, 0.74, -lz), jog = jogSpeed(p) * f;
      let top = sprint ? lerp(jog, sprintSpeed(p) * (hasBall ? 0.91 + 0.06 * d.control : 1), smooth(p.stamina / 0.15) * (a === 'charge' ? 0.6 : 1)) : jog;
      if (a === 'charge') top *= 0.92;
      top *= mul * (hasBall && !sprint ? 0.97 : 1) * wl;
      const tx = wl > 0.02 ? wx / wl * top : 0, tz = wl > 0.02 ? wz / wl * top : 0;
      steer(v, tx, tz, speed, d.agility, dt);
    } else if (a === 'knockdown' || a === 'dive') { const k = Math.max(0, 1 - (a === 'dive' ? 6 : 7) * dt / Math.max(speed, 0.3)); v[0] *= k; v[2] *= k; }
  } else if (steers(p) && !locked && p.stun <= 0 && wl > 0.05) {      // air control: bend the path, never brake hard
    const top = Math.max(jogSpeed(p), speed), ax = wx / wl * top - v[0], az = wz / wl * top - v[2], al = hyp(ax, az), m = Math.min(al, (7 + 5 * d.agility) * wl * dt);
    if (al > 1e-4) { v[0] += ax / al * m; v[2] += az / al * m; }
  }
  jumping(c, p, n, wx, wz, wl);

  // vertical
  if (p.act === 'wallrun') { v[1] -= 4.5 * dt; }
  else if (!locked && !p.grounded) {
    const g = a === 'bicycle' ? 9 : a === 'dive' || a === 'knockdown' ? 13 : v[1] > 0 ? (n.btn & BTN.JUMP || a !== 'jump' ? MOVE.gravityUp : MOVE.gravityCut) : MOVE.gravityDown;
    v[1] -= g * dt; if (v[1] < -22) v[1] = -22;
  }
  const hs = v[0] * v[0] + v[2] * v[2]; if (hs > 361) { const k = 19 / Math.sqrt(hs); v[0] *= k; v[2] *= k; }
  p.p[0] += v[0] * dt; p.p[1] += v[1] * dt; p.p[2] += v[2] * dt;
  if (!p.grounded && p.p[1] <= 0 && v[1] <= 0) land(c, p);
  else if (p.grounded) { p.p[1] = 0; if (v[1] < 0) v[1] = 0; if (v[1] > 0) p.grounded = false; }
  bounds(c, p);
  footsteps(c, p, dt);
  turnBody(p, wl, sprint, dt);
}

/** Snappy yet weighty: separate limits for speeding up (fades near top speed), braking and cutting sideways. */
function steer(v: [number, number, number], tx: number, tz: number, speed: number, agility: number, dt: number) {
  let ex = tx - v[0], ez = tz - v[2]; const el = hyp(ex, ez); if (el < 1e-5) return;
  const tl = hyp(tx, tz);
  if (speed < 0.4) { const m = Math.min(el, 34 * dt); v[0] += ex / el * m; v[2] += ez / el * m; return; }
  const fx = v[0] / speed, fz = v[2] / speed; let along = ex * fx + ez * fz, side = -ex * fz + ez * fx;
  const g = 0.8 + 0.42 * agility, f = clamp(speed / 9, 0, 1), acc = lerp(36, 11, f) * g, brake = (tl < 0.1 ? 27 : 38) * g, cut = lerp(46, 33, f) * g;
  along = clamp(along, -brake * dt, acc * dt); side = clamp(side, -cut * dt, cut * dt);
  v[0] += fx * along - fz * side; v[2] += fz * along + fx * side;
}

/** Distance and side of the nearest barrier; result in wall* */
let wallD = 0, wallX = 0, wallZ = 0;
function nearWall(p: PlayerState) {
  const dx = HALF_L - Math.abs(p.p[0]), dz = HALF_W - Math.abs(p.p[2]);
  if (dz < dx) { wallD = dz; wallX = 0; wallZ = p.p[2] < 0 ? 1 : -1; }
  else { wallD = dx; wallX = p.p[0] < 0 ? 1 : -1; wallZ = 0; if (Math.abs(p.p[2]) < GOAL_HALF_W + 0.4 && p.p[1] < GOAL_H + 0.3) wallD = 99; }
}

function jumping(c: Ctx, p: PlayerState, n: PlayerInput, wx: number, wz: number, wl: number) {
  const held = (n.btn & BTN.JUMP) !== 0, edge = held && !(p.prevBtn & BTN.JUMP), v = p.v, dt = c.dt, a = p.act;
  p.jumpB = edge ? MOVE.jumpBuffer : Math.max(0, p.jumpB - dt); p.coyote = p.grounded ? MOVE.coyote : Math.max(0, p.coyote - dt);
  if (a === 'wallrun') {
    p.wall = Math.max(0, p.wall - dt); nearWall(p);
    if (edge) {                                                        // leap off the barrier
      v[0] += wallX * 5.6 + wx * 1.5; v[2] += wallZ * 5.6 + wz * 1.5; v[1] = 6.6; p.wall = 0; p.air &= ~1; p.jumpB = 0; setAct(p, 'jump', 1); jumpEv(c, p, true);
    } else if (p.wall <= 0 || wallD > PLAYER_R + 0.5 || p.p[1] > 6 || hyp(v[0], v[2]) < 3 || p.stun > 0) { p.wall = 0; setAct(p, 'fall'); }
    return;
  }
  if (!c.live && c.s.phase !== 'goal') return;
  const can = p.stun <= 0 && !busy(p) && a !== 'powerup' && a !== 'hold' && a !== 'catch' && a !== 'power' && a !== 'dive';
  if (!can) return;
  if (p.jumpB > 0 && (p.grounded || p.coyote > 0)) {
    v[1] = MOVE.jump + 0.9 * def(p).agility; p.grounded = false; p.coyote = 0; p.jumpB = 0; p.air = 0;
    const s = hyp(v[0], v[2]); if (s > 1 && wl > 0.2) { v[0] += v[0] / s * 0.4; v[2] += v[2] / s * 0.4; }
    if (a !== 'charge') setAct(p, 'jump'); jumpEv(c, p, false); return;
  }
  if (p.grounded) return;
  // barrier close by: run along it
  if (held && !(p.air & 2) && p.p[1] > 0.25 && p.act !== 'charge') {
    nearWall(p); const s = hyp(v[0], v[2]);
    if (wallD < PLAYER_R + 0.42 && s > 2.8) {
      let tx = wallZ ? 1 : 0, tz = wallZ ? 0 : 1; const al = v[0] * tx + v[2] * tz, want = Math.abs(al) > 1.2 ? al : (Math.sin(p.yaw) * tx + Math.cos(p.yaw) * tz) || 1;
      if (want < 0) { tx = -tx; tz = -tz; }
      const run = clamp(Math.max(s, 7), 7, 10); v[0] = tx * run; v[2] = tz * run; v[1] = Math.max(v[1], 2.6);
      p.wall = MOVE.wallTime; p.air |= 2; p.air &= ~1;
      setAct(p, 'wallrun', tx * wallZ - tz * wallX > 0 ? -1 : 1); p.actDir = Math.atan2(tx, tz); return;        // actVar: wall on the left (-1) / right (+1)
    }
  }
  if (edge && !(p.air & 1) && p.chi >= MOVE.windCost) {
    p.air |= 1; p.jumpB = 0; p.chi -= c.training ? 0 : MOVE.windCost; v[1] = Math.max(v[1], 0) * 0.15 + MOVE.wind + 0.5 * def(p).agility;
    if (wl > 0.1) { v[0] = lerp(v[0], wx / wl * Math.max(hyp(v[0], v[2]), 4), 0.65) + wx * MOVE.windPush; v[2] = lerp(v[2], wz / wl * Math.max(hyp(v[0], v[2]), 4), 0.65) + wz * MOVE.windPush; }
    const s = hyp(v[0], v[2]); if (s > MOVE.windMax) { v[0] *= MOVE.windMax / s; v[2] *= MOVE.windMax / s; }
    if (p.act !== 'charge') setAct(p, 'windstep'); jumpEv(c, p, true);
  }
}
function jumpEv(c: Ctx, p: PlayerState, wind: boolean) { c.ev.push({ key: key(c, 'jump', p.id), tick: c.s.tick, t: 'jump', who: p.id, p: [p.p[0], p.p[1], p.p[2]], wind }); }

function land(c: Ctx, p: PlayerState) {
  const sp = -p.v[1]; p.p[1] = 0; p.v[1] = 0; p.grounded = true; p.air = 0; p.wall = 0;
  if (sp > 1.5) c.ev.push({ key: key(c, 'land', p.id), tick: c.s.tick, t: 'land', who: p.id, p: [p.p[0], 0, p.p[2]], speed: sp });
  if (p.act === 'knockdown') { if (sp > 4) { p.v[1] = sp * 0.33; p.grounded = false; p.v[0] *= 0.75; p.v[2] *= 0.75; } }   // comic bounce
  else if (p.act === 'jump' || p.act === 'fall' || p.act === 'windstep' || p.act === 'wallrun') { if (sp > 3) setAct(p, 'land'); else setAct(p, 'move'); if (sp > 11) { p.v[0] *= 0.7; p.v[2] *= 0.7; } }
}

function bounds(c: Ctx, p: PlayerState) {
  const q = p.p, v = p.v, sx = q[0] < 0 ? -1 : 1, sz = q[2] < 0 ? -1 : 1, down = p.act === 'knockdown';
  const inMouth = Math.abs(q[2]) < GOAL_HALF_W - 0.25 && q[1] < 1.2, ax = q[0] * sx;
  if (ax > HALF_L - PLAYER_R) {
    if (inMouth && ax < HALF_L + 0.6 || ax > HALF_L + 0.05) {          // inside the goal
      const lim = HALF_L + GOAL_DEPTH - 0.45; if (ax > lim) { q[0] = sx * lim; v[0] = 0; }
      if (ax > HALF_L + 0.05 && Math.abs(q[2]) > GOAL_HALF_W - 0.35) { q[2] = sz * (GOAL_HALF_W - 0.35); v[2] = 0; }
      if (ax > HALF_L + 0.05 && q[1] > 0.7) { q[1] = 0.7; if (v[1] > 0) v[1] = 0; }
    } else { q[0] = sx * (HALF_L - PLAYER_R); hitWall(c, p, 0, -sx, 0, down); }
  }
  if (Math.abs(q[2]) > HALF_W - PLAYER_R) { q[2] = sz * (HALF_W - PLAYER_R); hitWall(c, p, 2, 0, -sz, down); }
}
function hitWall(c: Ctx, p: PlayerState, ax: 0 | 2, nx: number, nz: number, down: boolean) {
  const v = p.v, s = Math.abs(v[ax]); if (v[0] * nx + v[2] * nz >= 0) return;
  if (down && s > 3) { v[ax] *= -0.45; v[1] = Math.max(v[1], 1.5); c.ev.push({ key: key(c, 'bounce', (ax ? 'wz' : 'wx') + p.id), tick: c.s.tick, t: 'bounce', p: [p.p[0], p.p[1] + 0.9, p.p[2]], n: [nx, 0, nz], speed: s, on: 'wall' }); }
  else v[ax] = 0;
}

function footsteps(c: Ctx, p: PlayerState, dt: number) {
  const s = hyp(p.v[0], p.v[2]);
  if (!(p.grounded || p.act === 'wallrun') || p.act === 'slide' || p.act === 'knockdown' || p.act === 'dive' || s < 0.4) { if (s < 0.4 && p.grounded) p.gait = p.gait >= 1 ? 1 : 0; return; }
  const g0 = p.gait; let g = g0 + s * dt / strideLen(s), foot = -1;
  if (g0 < 1 && g >= 1) foot = 0; if (g >= 2) { g -= 2; foot = 1; }
  p.gait = g; if (foot >= 0) c.ev.push({ key: key(c, 'step', p.id), tick: c.s.tick, t: 'step', who: p.id, p: [p.p[0], p.p[1], p.p[2]], foot: foot as 0 | 1 });
}

const COMMIT: Partial<Record<string, 1>> = { kick: 1, pass: 1, lob: 1, volley: 1, header: 1, bicycle: 1, tackle: 1, slide: 1, dive: 1, throw: 1, power: 1, wallrun: 1 };
function turnBody(p: PlayerState, wl: number, sprint: boolean, dt: number) {
  if (p.act === 'knockdown' || p.act === 'getup') return;
  let want = p.yaw, rate = 13;
  if (COMMIT[p.act] && p.actT < ACT[p.act].cancel) { want = p.actDir; rate = 22; }
  else {
    const s = hyp(p.v[0], p.v[2]);
    if (s > 0.6 && wl > 0.05) { const rel = wrap(Math.atan2(p.v[0], p.v[2]) - p.yaw); if (Math.abs(rel) < 2) want = p.yaw + clamp(rel, -1.1, 1.1) * (sprint ? 0.95 : 0.6) * smooth((2 - Math.abs(rel)) / 0.6); }
  }
  p.body = wrap(p.body + clamp(wrap(want - p.body) * (1 - Math.exp(-rate * dt)), -18 * dt, 18 * dt));
}

function inside(p: PlayerState) { const z = HALF_W - PLAYER_R, x = HALF_L - PLAYER_R; p.p[2] = clamp(p.p[2], -z, z); if (Math.abs(p.p[2]) > GOAL_HALF_W - 0.2) p.p[0] = clamp(p.p[0], -x, x); }
const lying = (p: PlayerState) => p.act === 'knockdown' || p.act === 'slide' || p.act === 'dive';
/** Soft body contact: push apart by mass, take out the closing speed, let strong runners shoulder weaker ones off. */
export function collidePlayers(c: Ctx) {
  const P = c.s.players, rr = PLAYER_R * 2 * 0.94;
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
    const a = P[i], b = P[j]; let dx = b.p[0] - a.p[0], dz = b.p[2] - a.p[2];
    if (dx > rr || dx < -rr || dz > rr || dz < -rr || Math.abs(a.p[1] - b.p[1]) > 1.5 || lying(a) || lying(b)) continue;
    const d2 = dx * dx + dz * dz; if (d2 >= rr * rr) continue;
    let d = Math.sqrt(d2); if (d < 1e-3) { dx = i & 1 ? 1e-3 : -1e-3; dz = 1e-3; d = hyp(dx, dz); }
    const nx = dx / d, nz = dz / d, ma = mass(a) * (a.act === 'power' ? 20 : 1), mb = mass(b) * (b.act === 'power' ? 20 : 1), ka = mb / (ma + mb), kb = 1 - ka, push = (rr - d) * 0.45;
    a.p[0] -= nx * push * ka; a.p[2] -= nz * push * ka; b.p[0] += nx * push * kb; b.p[2] += nz * push * kb; inside(a); inside(b);
    const rv = (b.v[0] - a.v[0]) * nx + (b.v[2] - a.v[2]) * nz;
    if (rv < 0) { const j2 = -rv * (a.team === b.team ? 0.5 : 0.85); a.v[0] -= nx * j2 * ka; a.v[2] -= nz * j2 * ka; b.v[0] += nx * j2 * kb; b.v[2] += nz * j2 * kb; }
  }
}
