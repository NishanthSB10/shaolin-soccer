/** OWNER: SIM. Goalkeeper (slot 0 in his own box): diving, catching, parrying, holding and distributing. Same rules for bots and humans. */
import { BALL_R, BOX_HALF_W, BOX_L, GOAL_H, GOAL_HALF_W, HALF_L } from '../constants';
import { BTN, type PlayerInput, type PlayerState, type Vec3 } from '../types';
import { ACT } from './acts';
import { inBox, lookPoint, passTarget } from './aim';
import { endPower, gain, knock, startStrikeFromHands, touchBy } from './actions';
import { bounceEv, predictBall, solveLob } from './ball';
import { busy } from './movement';
import { clamp, def, dirOf, giveChi, height, hyp, key, noise, rand, setAct, slowmo, smooth, wrap, type Ctx } from './util';

export const KEEPER = { holdMax: 4, diveSpeed: 3.1, diveAgility: 2.0, reach: 0.22, standReach: 0.3, catchStand: 17, catchDive: 13.5, powerSave: { none: 1, dragon: 0.25, cyclone: 0.31, comet: 0.26, quake: 0.24, vortex: 0.21, palm: 0.24 } };
const q: Vec3 = [0, 0, 0], a: Vec3 = [0, 0, 0], w: Vec3 = [0, 0, 0], v: Vec3 = [0, 0, 0];

export const isHolding = (c: Ctx, p: PlayerState) => c.s.ball.owner === p.id && (p.act === 'hold' || p.act === 'catch' || p.act === 'throw');
/** Ball position relative to the feet while it is in his hands. */
export function holdPoint(p: PlayerState, out: Vec3) {
  const s = Math.sin(p.body), k = Math.cos(p.body), H = height(p) / 1.8, t = p.act === 'throw' ? smooth(p.actT / ACT.throw.contact) : 0;
  const f = 0.34 - 0.3 * t, r = 0.05 + 0.32 * t; out[0] = s * f - k * r; out[1] = (1.12 + 0.62 * t) * H; out[2] = k * f + s * r;
}

/** Returns true when the buttons were used up here. */
export function keeperAct(c: Ctx, p: PlayerState, n: PlayerInput): boolean {
  const s = c.s, b = s.ball, press = n.btn & ~p.prevBtn, rel = p.prevBtn & ~n.btn;
  if (p.act === 'dive') { if (p.actT >= ACT.dive.dur) setAct(p, 'move'); return true; }
  if (p.act === 'catch') { if (b.owner !== p.id) setAct(p, 'move'); else if (p.actT >= ACT.catch.dur) setAct(p, 'hold'); return true; }
  if (p.act === 'throw') { if (!(p.hit & 1024) && p.actT >= ACT.throw.contact) release(c, p); return true; }
  if (p.act === 'hold') {
    if (b.owner !== p.id) { setAct(p, 'move'); return true; }
    const lim = dirOf(p) * -(HALF_L - BOX_L); if (p.p[0] * -dirOf(p) < HALF_L - BOX_L) { p.p[0] = lim; p.v[0] = 0; } p.p[2] = clamp(p.p[2], -BOX_HALF_W, BOX_HALF_W);
    if (press & BTN.SHOOT) { p.arm = 1; p.charge = 0; }
    if (p.arm) { p.charge = Math.min(1, p.charge + c.dt / 0.7); if (rel & BTN.SHOOT) startStrikeFromHands(c, p, 'kick', 1, p.charge); return true; }
    if (press & BTN.LOB) { startStrikeFromHands(c, p, 'lob', 3, 0.7); return true; }
    if (press & BTN.PASS || p.actT > KEEPER.holdMax) { setAct(p, 'throw'); p.actDir = p.yaw; p.aimP = p.pitch; p.cd = 0.3; return true; }
    return !(press & BTN.POWER);
  }
  if (press & BTN.TACKLE && inBox(p) && b.owner !== p.id && !busy(p) && p.grounded && p.stun <= 0 && p.act !== 'power' && p.act !== 'powerup' && p.skillCd <= 0 && diveWorthy(c, p)) { dive(c, p, n); return true; }
  return false;
}
/** With an opponent dribbling at his feet TACKLE is still a tackle-like smother; far away balls make him dive too. */
const diveWorthy = (c: Ctx, _p: PlayerState) => c.live;

function dive(c: Ctx, p: PlayerState, n: PlayerInput) {
  const b = c.s.ball, d = def(p), max = KEEPER.diveSpeed + KEEPER.diveAgility * d.agility, l = hyp(n.mx, n.mz);
  let ix = 0, iz = 0; if (l > 0.3) { ix = (Math.sin(p.yaw) * n.mz - Math.cos(p.yaw) * n.mx) / l; iz = (Math.cos(p.yaw) * n.mz + Math.sin(p.yaw) * n.mx) / l; }
  // when will the ball pass closest to him, and where
  const dx0 = b.p[0] - p.p[0], dz0 = b.p[2] - p.p[2], v2 = b.v[0] * b.v[0] + b.v[2] * b.v[2]; let t = v2 > 9 ? clamp(-(dx0 * b.v[0] + dz0 * b.v[2]) / v2, 0.06, 0.8) : 0.25;
  predictBall(b, t, q); const pw = b.power !== 'none';
  if (pw) {                                                                                         // chi can be felt: he reads where it bends to
    const T = Math.max(0.02, hyp(b.aim[0] - b.p[0], b.aim[2] - b.p[2]) / Math.max(10, b.powV)), u = clamp((p.p[0] - b.p[0]) / ((b.aim[0] - b.p[0]) || 1), 0, 1); t = T * u;
    for (let k = 0; k < 3; k++) q[k] = b.p[k] + b.v[k] * t + (b.aim[k] - b.p[k] - b.v[k] * T) * u * u;
    q[0] = p.p[0]; t = Math.min(t, 0.45);
  }
  let dx = q[0] - p.p[0], dz = q[2] - p.p[2]; if (v2 > 60 && !pw) { const k = (dx * b.v[0] + dz * b.v[2]) / v2; dx -= b.v[0] * k; dz -= b.v[2] * k; }      // sideways across the shot
  let dist = hyp(dx, dz), high = clamp((q[1] - 0.5) / 1.7, 0, 1);
  const agrees = l < 0.3 || dx * ix + dz * iz > -0.15 * dist;
  if (!agrees || dist > 7) { dx = l > 0.3 ? ix : dx / dist; dz = l > 0.3 ? iz : dz / dist; dist = 2.6; high = clamp(0.35 + p.pitch, 0, 1); q[1] = 0.3 + 1.9 * high; if (hyp(dx, dz) < 0.01) dz = 1; t = 0.35; }
  const dl = hyp(dx, dz) || 1, need = Math.max(0, dist - 0.85) / Math.max(t, 0.12), v = clamp(need, 0.4, pw ? max * 1.7 : max), side = Math.min(dist, 0.95);
  const L = clamp(Math.atan2(side, Math.max(0.02, q[1] - 0.62)), 0.1, 1.5), lean = L / 1.5, rise = q[1] - (0.62 + 1.3 * Math.cos(L));
  setAct(p, 'dive', wrap(Math.atan2(dx, dz) - p.yaw) > 0 ? -lean : lean); p.actDir = Math.atan2(dx, dz); p.aimP = high; p.skillCd = 1.1; p.arm = 0; p.charge = 0; p.buf = 0;
  p.v[0] = dx / dl * v; p.v[2] = dz / dl * v; p.v[1] = clamp(rise > 0.05 ? rise / Math.max(t, 0.15) + 6.5 * t : lean > 0.5 ? 1.4 : 0.6, 0.6, 5); p.grounded = false;
}

/** Hands. Called for every ball substep near him; returns true if he dealt with the ball. */
export function keeperTouch(c: Ctx, p: PlayerState): boolean {
  const s = c.s, b = s.ball, dive = p.act === 'dive'; if (p.stun > 0 || !inBox(p) || !c.live) return false;
  if (b.owner >= 0 && (!dive || s.players[b.owner].immune > 0)) return false;                       // smothering a dribbler takes a dive
  if (b.lastTouch === p.id && p.cd > 0) return false; if (p.act === 'hold' || p.act === 'catch' || p.act === 'throw' || p.act === 'power' || p.act === 'getup' || p.act === 'slide') return false;
  if (dive && p.actT > ACT.dive.end) return false;
  const last = b.lastTouch >= 0 ? s.players[b.lastTouch] : undefined; if (last && last.team === p.team && last.id !== p.id && b.passTo === p.id && b.p[1] < 0.6) return false;      // back pass: play it with the feet
  // capsule hips -> hands
  const H = height(p) / 1.8, L = dive ? smooth(p.actT / 0.2) * 1.5 * Math.abs(p.actVar) : 0, sl = Math.sin(L), cl = Math.cos(L), fx = Math.sin(p.actDir), fz = Math.cos(p.actDir);
  const x0 = p.p[0], y0 = p.p[1] + (dive ? 0.9 - 0.45 * sl : 0.3), z0 = p.p[2], len = dive ? 1.38 * H : 1.95 * H, ax = dive ? fx * sl : 0, ay = cl, az = dive ? fz * sl : 0;
  const dx = b.p[0] - x0, dy = b.p[1] - y0, dz = b.p[2] - z0, t = clamp(dx * ax + dy * ay + dz * az, dive ? -0.5 : 0, len), ex = dx - ax * t, ey = dy - ay * t, ez = dz - az * t, d = Math.sqrt(ex * ex + ey * ey + ez * ez);
  const r = BALL_R + (dive ? KEEPER.reach + 0.16 * smooth(p.actT / 0.15) * (1 - clamp(t / len, 0, 1)) : KEEPER.standReach) + 0.08 * def(p).control;   // free arms cover the body
  if (d > r) return false;
  // how far off centre the ball is going to be when it is level with the hands
  const vx = b.v[0], vy = b.v[1], vz = b.v[2], k = (ex * vx + ey * vy + ez * vz) / (vx * vx + vy * vy + vz * vz + 1), mx = ex - vx * k, my = ey - vy * k, mz = ez - vz * k;
  return deal(c, p, Math.sqrt(mx * mx + my * my + mz * mz) / r, dive, t / len);
}

function deal(c: Ctx, p: PlayerState, off: number, dive: boolean, hand: number): boolean {
  const s = c.s, b = s.ball, d = def(p), rs = Math.sqrt((b.v[0] - p.v[0]) ** 2 + (b.v[1] - p.v[1]) ** 2 + (b.v[2] - p.v[2]) ** 2), side = Math.sign(b.p[2] - p.p[2]) || 1, out = dirOf(p);
  const shot = b.shotT > 0 && s.players[b.shotBy].team !== p.team;
  if (b.power !== 'none') {
    if (b.hits & (1 << p.id)) return true; b.hits |= 1 << p.id;
    const ok = KEEPER.powerSave[b.power] * (0.75 + 0.35 * d.control + 0.25 * d.strength) * (off < 0.6 ? 1.15 : 0.85) * (dive ? 1 : 0.9); slowmo(c, 0.3, 0.3);
    if (rand(s) > ok) { const vx = b.v[0], vz = b.v[2]; knock(c, p, vx, vz, 8, 3.4); b.powV *= 0.92; return true; }                       // blown into his own net
    const kind = b.power; endPower(c); c.ev.push({ key: key(c, 'clash', p.id), tick: s.tick, t: 'clash', p: [b.p[0], b.p[1], b.p[2]], force: 0.6 });
    void kind; saved(c, p, false, true); parry(c, p, side, out, 12); knock(c, p, -out, side * 0.4, 5, 3); return true;
  }
  const lim = (dive ? KEEPER.catchDive : KEEPER.catchStand) + 9 * d.control + rand(s) * 5;
  if (rs < lim * (off > 0.8 ? 0.75 : 1) || (b.owner >= 0)) {
    const was = b.owner; saved(c, p, true, shot || was >= 0); gain(c, p, was >= 0); setAct(p, 'catch', dive ? 1 : 0); if (dive) p.v[1] = Math.min(p.v[1], 0); return true;
  }
  if (off > 0.62 && hand > 0.5 && hyp(b.p[0] - p.p[0], b.p[2] - p.p[2]) > 0.85) {                                                                  // finger tips: usually past the post, may still creep in
    b.v[0] *= 0.55; b.v[1] = b.v[1] * 0.6 + 2 + 3 * rand(s); b.v[2] = b.v[2] * 0.6 + side * (4 + 5 * rand(s)); touchBy(c, p.id); p.cd = 0.35;
    const T = (HALF_L - Math.abs(b.p[0])) / Math.max(1, -out * b.v[0]), in_ = Math.abs(b.p[2] + b.v[2] * T) < GOAL_HALF_W && b.p[1] + b.v[1] * T - 4.9 * T * T < GOAL_H; if (in_) bounceEv(c, 'player', out, 0, 0, rs); else saved(c, p, false, shot);
  } else { saved(c, p, false, shot); parry(c, p, side, out, rs * 0.42); }
  return true;
}
function parry(c: Ctx, p: PlayerState, side: number, out: number, sp: number) {
  const b = c.s.ball, k = clamp(sp, 6, 14); touchBy(c, p.id); b.passTo = -1; b.v[0] = out * k * (0.45 + 0.4 * rand(c.s)); b.v[2] = side * k * (0.6 + 0.4 * rand(c.s)); b.v[1] = 1.5 + 4 * rand(c.s); b.w[0] = b.w[1] = b.w[2] = 0; p.cd = 0.35;
}
function saved(c: Ctx, p: PlayerState, caught: boolean, real: boolean) {
  const b = c.s.ball; if (real) { p.saves++; giveChi(c, p, 18); b.shotT = 0; }
  if (real || !caught) c.ev.push({ key: key(c, 'save', p.id), tick: c.s.tick, t: 'save', who: p.id, p: [b.p[0], b.p[1], b.p[2]], caught });
}

/** Overarm throw to a team-mate, or towards the crosshair. */
function release(c: Ctx, p: PlayerState) {
  const s = c.s, b = s.ball; p.hit |= 1024; if (b.owner !== p.id) return;
  const m = passTarget(s, p.id, p.actDir, true), t = m >= 0 ? s.players[m] : undefined; b.owner = -1; touchBy(c, p.id); p.cd = 0.5;
  if (t) { const d = hyp(t.p[0] - b.p[0], t.p[2] - b.p[2]), T = d / 15; a[0] = t.p[0] + t.v[0] * T; a[2] = t.p[2] + t.v[2] * T; }
  else { lookPoint(p, p.actDir, p.aimP, a); const D = Math.min(1, 20 / Math.max(1, hyp(a[0] - p.p[0], a[2] - p.p[2]))); a[0] = p.p[0] + (a[0] - p.p[0]) * D; a[2] = p.p[2] + (a[2] - p.p[2]) * D; }
  a[0] = clamp(a[0], -HALF_L + 1, HALF_L - 1); a[1] = 0.15; w[0] = w[1] = w[2] = 0; const D = hyp(a[0] - b.p[0], a[2] - b.p[2]);
  solveLob(b.p, a, D < 12 ? 0.16 : 0.42, w, v); b.v[0] = v[0] * (1 + noise(s) * 0.02); b.v[1] = v[1]; b.v[2] = v[2] * (1 + noise(s) * 0.02); b.passTo = m;
  c.ev.push({ key: key(c, 'kick', p.id), tick: s.tick, t: 'kick', who: p.id, p: [b.p[0], b.p[1], b.p[2]], v: [b.v[0], b.v[1], b.v[2]], power: 0.4, kind: 'throw' });
}
