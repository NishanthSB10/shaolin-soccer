/** OWNER: SIM. What the buttons do: charge / strike / pass / lob / call, tackles, slides, skill dodge, hits and falls. */
import { BALL_R, GOAL_HALF_W, HALF_L, HALF_W } from '../constants';
import { BTN, type Act, type PlayerInput, type PlayerState, type SimEvent, type Vec3 } from '../types';
import { ACT, POWER } from './acts';
import { inBox, lookPoint, passSpeed, passTarget, rollTime } from './aim';
import { predictBall, solveKick, solveLob } from './ball';
import { busy } from './movement';
import { clamp, def, dirOf, giveChi, height, hyp, key, lerp, mass, noise, rand, setAct, wrap, type Ctx } from './util';

export const KICK = {
  chargeTime: 0.7, overhold: 0.95,          // seconds to full, then seconds until it fires by itself
  buffer: 0.38, minSpeed: 15, maxSpeed: 26.5, statSpeed: 7.5,
  curlSpin: 78, reach: 1.25,
};
const q: Vec3 = [0, 0, 0], aim: Vec3 = [0, 0, 0], w0: Vec3 = [0, 0, 0], vel: Vec3 = [0, 0, 0], from: Vec3 = [0, 0, 0];

// ---------------------------------------------------------------- possession bookkeeping
export function touchBy(c: Ctx, id: number) { const b = c.s.ball; if (b.lastTouch !== id) { b.prevTouch = b.lastTouch; b.lastTouch = id; } }
/** p takes control of the ball. Emits steals / interceptions, rewards completed passes. */
export function gain(c: Ctx, p: PlayerState, steal: boolean) {
  const s = c.s, b = s.ball, from0 = b.owner >= 0 ? b.owner : b.lastTouch;
  if (b.owner === p.id) return;
  const prev = from0 >= 0 ? s.players[from0] : undefined;
  if (prev && prev.team !== p.team && (steal || b.owner >= 0 || b.passTo >= 0)) {
    c.ev.push({ key: key(c, 'steal', p.id), tick: s.tick, t: 'steal', who: p.id, from: from0, p: [b.p[0], b.p[1], b.p[2]] }); giveChi(c, p, steal ? 14 : 9);
    if (b.owner >= 0) { prev.cd = Math.max(prev.cd, 0.45); if (prev.act === 'charge') setAct(prev, 'move'); prev.arm = 0; prev.charge = 0; }
  } else if (prev && prev.team === p.team && prev.id !== p.id && b.passTo >= 0) { giveChi(c, prev, 7); giveChi(c, p, 4); }
  b.owner = p.id; b.passTo = -1; b.shotT = 0; p.call = 0; touchBy(c, p.id);
  if (b.power !== 'none') endPower(c);
}
export function endPower(c: Ctx) { const b = c.s.ball; b.power = 'none'; b.powerT = 0; b.powV = 0; }
export function loose(c: Ctx, p: PlayerState) { const b = c.s.ball; if (b.owner === p.id) b.owner = -1; p.charge = 0; p.arm = 0; p.buf = 0; }

// ---------------------------------------------------------------- hits
export const ironClad = (p: PlayerState) => p.act === 'power' && p.actVar === 1 && def(p).power === 'quake' && p.actT < POWER.quake.off;
/** Send t flying. Returns false if he shrugged it off. */
export function knock(c: Ctx, t: PlayerState, dx: number, dz: number, force: number, up: number): boolean {
  if (ironClad(t) || t.act === 'knockdown' || t.immune > 0) return false;
  const l = hyp(dx, dz) || 1, k = 1.25 / (0.62 + mass(t) * 0.38);
  powerInterrupted(c, t); loose(c, t);
  t.v[0] = dx / l * force * k + t.v[0] * 0.25; t.v[2] = dz / l * force * k + t.v[2] * 0.25; t.v[1] = up * k; t.grounded = false; t.wall = 0;
  t.actDir = Math.atan2(dx, dz); setAct(t, 'knockdown', Math.cos(wrap(t.actDir - t.body)) > 0 ? 1 : -1);   // actVar 1 = hit from behind (falls forward), -1 = falls backward
  t.stun = 0.62; t.cd = 0.3; return true;
}
export function stagger(c: Ctx, t: PlayerState, dx: number, dz: number, force: number, sec = 0.45): boolean {
  if (ironClad(t) || t.act === 'knockdown' || t.act === 'getup' || t.immune > 0) return false;
  const l = hyp(dx, dz) || 1; powerInterrupted(c, t); loose(c, t); t.v[0] += dx / l * force; t.v[2] += dz / l * force;
  t.actDir = Math.atan2(dx, dz); setAct(t, 'stagger'); t.stun = sec; t.cd = Math.max(t.cd, 0.25); return true;
}
/** A hit during the wind-up wastes most of the chi: the counterplay. */
function powerInterrupted(c: Ctx, t: PlayerState) { if (t.act === 'powerup' && t.actVar === 0) { t.chi = Math.max(t.chi, 30); if (c.s.slowT > 0) c.s.slowT = 0; } }
/** Radial shockwave. Jumping over a ground shock works. */
export function shock(c: Ctx, who: number, x: number, y: number, z: number, r: number, force: number, hitAll: boolean) {
  const s = c.s, me = who >= 0 ? s.players[who] : undefined;
  c.ev.push({ key: key(c, 'shock', who), tick: s.tick, t: 'shock', p: [x, y, z], r, force, who });
  for (let i = 0; i < s.players.length; i++) {
    const t = s.players[i]; if (i === who || (!hitAll && me && t.team === me.team) || (t.p[1] > 0.55 && y < 1)) continue;
    const dx = t.p[0] - x, dz = t.p[2] - z, d = hyp(dx, dz); if (d > r) continue;
    const k = 1 - d / r * 0.6; if (d < r * 0.72) knock(c, t, dx, dz, force * k, 2 + force * 0.45 * k); else stagger(c, t, dx, dz, force * 0.4);
  }
  const b = s.ball, dx = b.p[0] - x, dz = b.p[2] - z, d = hyp(dx, dz);
  if (hitAll && b.owner < 0 && b.power === 'none' && d < r) { const k = (1 - d / r * 0.6) * force, l = d || 1; b.v[0] += dx / l * k; b.v[2] += dz / l * k; b.v[1] += k * 0.8; }
}

// ---------------------------------------------------------------- strikes
/** Can p meet the ball `t` seconds from now, and with what? Returns null if out of reach. kind: 1 shot, 2 pass, 3 lob */
function reachable(c: Ctx, p: PlayerState, kind: number): Act | null {
  const b = c.s.ball; if (b.power !== 'none' && b.powerBy !== p.id) return null;
  const ground: Act = kind === 1 ? 'kick' : kind === 2 ? 'pass' : 'lob';
  if (b.owner === p.id && p.grounded && b.p[1] < 0.55) return ground;
  if (b.owner >= 0 && b.owner !== p.id) return null;
  if (p.cd > 0 && b.lastTouch === p.id) return null;
  const t = 0.115; predictBall(b, t, q);
  const py = p.grounded ? 0 : Math.max(0, p.p[1] + p.v[1] * t - 7.5 * t * t), dx = q[0] - p.p[0] - p.v[0] * t, dz = q[2] - p.p[2] - p.v[2] * t, d = hyp(dx, dz), h = q[1] - py, H = height(p) / 1.8;
  const front = d > 0.05 ? (dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw)) / d : 1, away = Math.sin(p.yaw) * dirOf(p) < -0.35 && kind === 1;
  const lazy = 0.25 * (1 - def(p).control);
  if (p.grounded) {
    if (h < 0.42) return d < 1.35 - lazy ? ground : null;
    if (h < 1.25) return d < 1.35 - lazy ? 'volley' : null;
    return h < 2.35 * H && d < 1.05 - lazy ? 'header' : null;
  }
  if (h < -0.35 || h > 2.6 * H) return null;
  if (h > 0.95 && d < 1.4 - lazy && (front < 0.15 || away) && kind !== 2) return 'bicycle';
  if (h > 1.3) return d < 1.15 - lazy ? 'header' : null;
  return d < 1.5 - lazy ? 'volley' : null;
}
/** Start swinging: commits aim now, the ball leaves at ACT[act].contact. */
function startStrike(c: Ctx, p: PlayerState, act: Act, kind: number, charge: number) {
  // the foot on the ball's side, or whichever leg is already swinging through
  const b = c.s.ball, side = -(b.p[0] - p.p[0]) * Math.cos(p.yaw) + (b.p[2] - p.p[2]) * Math.sin(p.yaw), foot = side > 0.1 ? 0 : side < -0.1 ? 1 : p.gait < 1 ? 0 : 1, holding = b.owner === p.id;
  setAct(p, act, foot); p.actDir = p.yaw; p.aimP = p.pitch; p.bufK = kind; p.bufC = charge; p.buf = 0; p.arm = 0; p.charge = charge; p.curl = 0;
  if (!holding) { gain(c, p, false); }
  if (act === 'header' && p.grounded && c.s.ball.p[1] > height(p) + 0.05) { p.v[1] = 3.2; p.grounded = false; }
}
export const STRIKES: Partial<Record<Act, 1>> = { kick: 1, pass: 1, lob: 1, volley: 1, bicycle: 1, header: 1 };
/** Where the ball should be, relative to the feet, when the strike lands: forward, right, up */
export function contactPoint(p: PlayerState, bh: number, out: Vec3) {
  const a = p.act, foot = p.actVar ? -1 : 1, H = height(p) / 1.8; let f = 0.62, r = 0.13 * foot, h = BALL_R;
  if (a === 'volley') { f = 0.68; r = 0.28 * foot; h = clamp(bh, 0.35, 1.05); } else if (a === 'header') { f = 0.24; r = 0; h = 1.72 * H; } else if (a === 'bicycle') { f = 0.1; r = 0.1 * foot; h = 1.55 * H; }
  const s = Math.sin(p.actDir), k = Math.cos(p.actDir); out[0] = s * f - k * r; out[1] = h; out[2] = k * f + s * r;
}

function pressure(c: Ctx, p: PlayerState): number { let k = 0; for (const o of c.s.players) if (o.team !== p.team && o.stun <= 0) { const d = hyp(o.p[0] - p.p[0], o.p[2] - p.p[2]); k = Math.max(k, 1 - d / 2.2); } return k; }

/** The frame the boot meets the ball. */
function contact(c: Ctx, p: PlayerState) {
  const s = c.s, b = s.ball, d = def(p), a = p.act; p.hit |= 1024;
  const dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2];
  if (b.owner !== p.id || hyp(dx, dz) > 1.7) { if (b.owner === p.id) b.owner = -1; return; }
  const kind = p.bufK, charge = p.bufC, aerial = a === 'volley' || a === 'bicycle' || a === 'header';
  from[0] = b.p[0]; from[1] = b.p[1]; from[2] = b.p[2]; b.owner = -1; touchBy(c, p.id); p.cd = 0.32; p.charge = 0;
  let ek: 'pass' | 'lob' | 'shot' | 'volley' | 'bicycle' | 'header', pw = charge;
  if (kind === 1) {
    const on = lookPoint(p, p.actDir, p.aimP, aim);
    // back to goal overhead kick: football's best cheat, the ball flies at the goal behind you
    if (a === 'bicycle' && Math.sin(p.actDir) * dirOf(p) < -0.35 && Math.abs(p.p[0] - dirOf(p) * HALF_L) < 22) { aim[0] = dirOf(p) * HALF_L; aim[1] = 1.3 + 0.7 * noise(s); aim[2] = GOAL_HALF_W * 0.75 * noise(s); }
    const run = hyp(p.v[0], p.v[2]), pr = pressure(c, p), over = Math.max(0, charge - 0.93) * 0.12;
    const err = (0.006 + 0.013 * (1 - d.control) + 0.008 * charge + over + 0.02 * pr + 0.0012 * run) * (aerial ? 1.5 : 1);
    let sp = lerp(KICK.minSpeed, KICK.maxSpeed + KICK.statSpeed * d.shot, charge * (2 - charge) * 0.5 + charge * 0.5);
    if (a === 'header') sp = lerp(13, 17.5 + 4 * d.strength, charge); else if (a === 'bicycle') sp = Math.max(sp, 21) * 1.06; else if (a === 'volley') sp = Math.max(sp, 19) * 1.04;
    const D = hyp(aim[0] - from[0], aim[2] - from[2]);
    aim[1] += noise(s) * err * D * 0.9 + over * D * 0.5; const e = noise(s) * err * D, ux = -(aim[2] - from[2]) / D, uz = (aim[0] - from[0]) / D; aim[0] += ux * e; aim[2] += uz * e; aim[1] = Math.max(aim[1], 0.16);
    const curl = clamp(p.curl, -1, 1) * KICK.curlSpin * (0.75 + 0.25 * d.control), fx = -uz, top = a === 'header' ? 0 : 6 + 16 * charge;
    // topspin axis = up x forward ... forward (f) = (uz, -ux) : w = up x f
    w0[1] = -curl; w0[0] = -ux * top; w0[2] = fx * top;
    solveKick(from, aim, sp, w0, 0.55, vel);
    ek = a === 'volley' || a === 'bicycle' || a === 'header' ? a : 'shot'; b.passTo = -1;
    if (on) { b.shotBy = p.id; b.shotT = 2; giveChi(c, p, 10); }
  } else {
    const m = passTarget(s, p.id, p.actDir, kind === 3), t = m >= 0 ? s.players[m] : undefined;
    const sy = Math.sin(p.actDir), cy = Math.cos(p.actDir), err = (0.006 + 0.03 * (1 - d.control) + 0.025 * pressure(c, p)) * (aerial ? 1.5 : 1);
    if (kind === 2) {
      let D = 13; aim[0] = p.p[0] + sy * D; aim[2] = p.p[2] + cy * D; let v0 = 14;
      if (t) { aim[0] = t.p[0]; aim[2] = t.p[2]; for (let i = 0; i < 5; i++) { D = hyp(aim[0] - from[0], aim[2] - from[2]); v0 = passSpeed(D); lead(t, Math.min(1.6, rollTime(D, v0)), 1, aim); } }
      const ex = aim[0] - from[0], ez = aim[2] - from[2], l = hyp(ex, ez) || 1, e = noise(s) * err, fx = ex / l - ez / l * e, fz = ez / l + ex / l * e;
      if (from[1] > 0.5) { aim[1] = 0.12; w0[0] = w0[1] = w0[2] = 0; const T = Math.max(0.25, l / v0); vel[0] = fx * v0; vel[2] = fz * v0; vel[1] = clamp((0.12 - from[1]) / T + 4.9 * T, -6, 5); }
      else { vel[0] = fx * v0; vel[1] = 0; vel[2] = fz * v0; }
      w0[0] = vel[2] / BALL_R; w0[1] = 0; w0[2] = -vel[0] / BALL_R; ek = a === 'header' ? 'header' : 'pass'; pw = clamp((v0 - 9) / 14, 0, 1);
    } else {
      const cross = t && Math.abs(t.p[0] - dirOf(p) * HALF_L) < 14 && Math.abs(p.p[2]) > 8 && p.p[0] * dirOf(p) > 8;
      let ang = 0.75;
      let flight = 0; if (t) { aim[0] = t.p[0]; aim[2] = t.p[2]; aim[1] = cross ? 1.75 : 0.3; for (let i = 0; i < 12; i++) { const D = hyp(aim[0] - from[0], aim[2] - from[2]); ang = cross ? 0.5 : lerp(0.95, 0.6, clamp((D - 7) / 20, 0, 1)); flight = Math.sqrt(Math.max(0, D * Math.tan(ang) - aim[1]) / 4.9) * 1.03; lead(t, flight, 1, aim); } }
      else { const on = lookPoint(p, p.actDir, p.aimP, aim), D = clamp(hyp(aim[0] - p.p[0], aim[2] - p.p[2]), 7, 34); if (!on) { aim[0] = p.p[0] + sy * Math.min(D, 26); aim[2] = p.p[2] + cy * Math.min(D, 26); aim[1] = 0.12; } else { ang = 0.72; b.shotBy = p.id; b.shotT = 2; } }
      const D = hyp(aim[0] - from[0], aim[2] - from[2]); aim[0] += noise(s) * err * D; aim[2] += noise(s) * err * D;
      const fx = (aim[0] - from[0]) / D, fz = (aim[2] - from[2]) / D; w0[0] = -fz * 22; w0[1] = 0; w0[2] = fx * 22;   // backspin
      const T = solveLob(from, aim, ang, w0, vel);
      if (t && err < 1) { lead(t, T, 1, aim); lead(t, solveLob(from, aim, ang, w0, vel), 1, aim); solveLob(from, aim, ang, w0, vel); }
      ek = a === 'header' ? 'header' : 'lob'; pw = clamp(D / 34, 0, 1);
    }
    b.passTo = m; b.shotT = m >= 0 ? 0 : b.shotT;
  }
  b.v[0] = vel[0]; b.v[1] = vel[1]; b.v[2] = vel[2]; b.w[0] = w0[0]; b.w[1] = w0[1]; b.w[2] = w0[2];
  c.ev.push({ key: key(c, 'kick', p.id), tick: s.tick, t: 'kick', who: p.id, p: [from[0], from[1], from[2]], v: [vel[0], vel[1], vel[2]], power: pw, kind: ek });
}
function lead(t: PlayerState, T: number, k: number, out: Vec3) { out[0] = clamp(t.p[0] + t.v[0] * T * k, -HALF_L + 0.8, HALF_L - 0.8); out[2] = clamp(t.p[2] + t.v[2] * T * k, -HALF_W + 0.8, HALF_W - 0.8); }

// ---------------------------------------------------------------- input -> action
/** Buttons for a player in open play. Keeper holding and powers are handled before this. */
export function act(c: Ctx, p: PlayerState, n: PlayerInput) {
  const s = c.s, b = s.ball, dt = c.dt, press = n.btn & ~p.prevBtn, rel = p.prevBtn & ~n.btn, has = b.owner === p.id;
  if (press & BTN.SHOOT) { p.arm = 1; p.charge = 0; }
  if (p.stun > 0) { if (rel & BTN.SHOOT) p.arm = 0; return; }
  const free = !busy(p) && p.act !== 'powerup' && p.act !== 'power';

  // swing in progress
  if (STRIKES[p.act] && !(p.hit & 1024)) {
    if (Math.abs(n.curl) > Math.abs(p.curl)) p.curl = n.curl;
    if (p.actT >= ACT[p.act].contact) contact(c, p);
    return;
  }
  // charging
  if (p.arm && free) {
    if (n.btn & BTN.SHOOT || rel & BTN.SHOOT) {
      if (p.act !== 'charge' && p.grounded) setAct(p, 'charge');
      p.charge = Math.min(1, p.charge + dt / KICK.chargeTime);
    }
    if (rel & BTN.SHOOT) { p.arm = 0; p.buf = KICK.buffer; p.bufK = 1; p.bufC = p.charge; }
    else {
      // still holding: strike by itself when an airborne ball would otherwise fly past, or when held for ages with the ball
      const a = has && p.grounded && b.p[1] < 0.55 ? null : reachable(c, p, 1);
      if (a && a !== 'kick') { startStrike(c, p, a, 1, Math.max(p.charge, 0.6)); return; }
      if (has && p.act === 'charge' && p.actT > KICK.chargeTime + KICK.overhold) { p.buf = 0.1; p.bufK = 1; p.bufC = 1; p.arm = 0; }
    }
  } else if (rel & BTN.SHOOT && p.arm) { p.arm = 0; p.buf = KICK.buffer; p.bufK = 1; p.bufC = Math.max(p.charge, 0.35); }

  if (press & (BTN.PASS | BTN.LOB)) {
    const k = press & BTN.PASS ? 2 : 3; let coming = has || b.passTo === p.id || (b.owner < 0 && hyp(b.p[0] - p.p[0], b.p[2] - p.p[2]) < 4.5);
    if (coming) { p.buf = KICK.buffer; p.bufK = k; p.bufC = 0.5; p.arm = 0; p.charge = 0; if (p.act === 'charge') setAct(p, 'move'); } else p.call = 1.6;
  }
  if (n.btn & (BTN.PASS | BTN.LOB) && p.buf > 0 && p.bufK > 1 && b.passTo === p.id) p.buf = Math.max(p.buf, 0.12);      // button kept down: play it first time whenever it arrives
  if (p.buf > 0 && free) { const a = reachable(c, p, p.bufK); if (a) { startStrike(c, p, a, p.bufK, p.bufC); return; } }
  if (p.act === 'charge' && !p.arm && p.buf <= 0) { setAct(p, 'move'); p.charge = 0; }

  if (press & BTN.TACKLE && !has && free && p.grounded && p.skillCd <= 0) startTackle(c, p, n);
  else if (press & BTN.SKILL && free && p.skillCd <= 0) startSkill(c, p, n);
}

function wish(p: PlayerState, n: PlayerInput): boolean { const l = hyp(n.mx, n.mz); if (l < 0.2) return false; q[0] = (Math.sin(p.yaw) * n.mz - Math.cos(p.yaw) * n.mx) / l; q[2] = (Math.cos(p.yaw) * n.mz + Math.sin(p.yaw) * n.mx) / l; return true; }

function startTackle(c: Ctx, p: PlayerState, n: PlayerInput) {
  const b = c.s.ball, speed = hyp(p.v[0], p.v[2]), slide = !!(n.btn & BTN.SPRINT) && speed > 5.2;
  let yaw = p.yaw; if (wish(p, n)) yaw = Math.atan2(q[0], q[2]);
  // light aim help towards a ball that is roughly in front
  const dx = b.p[0] + b.v[0] * 0.15 - p.p[0], dz = b.p[2] + b.v[2] * 0.15 - p.p[2], d = hyp(dx, dz), rel = wrap(Math.atan2(dx, dz) - yaw);
  if (d < (slide ? 4.5 : 2.4) && Math.abs(rel) < 0.75) yaw += rel * 0.75;
  setAct(p, slide ? 'slide' : 'tackle', rel > 0 ? 1 : 0); p.actDir = wrap(yaw); p.arm = 0; p.charge = 0; p.buf = 0; p.skillCd = slide ? 1.25 : 0.6;
  const v = slide ? Math.max(speed, 7) + 1.9 : Math.max(speed * 0.8, 4.6 + 1.2 * def(p).agility); p.v[0] = Math.sin(yaw) * v; p.v[2] = Math.cos(yaw) * v;
}
function startSkill(c: Ctx, p: PlayerState, n: PlayerInput) {
  let yaw = p.yaw; if (wish(p, n)) yaw = Math.atan2(q[0], q[2]);
  const rel = wrap(yaw - p.yaw); setAct(p, 'skill', rel > 0.3 ? -1 : rel < -0.3 ? 1 : 0);              // actVar: -1 to the left, 0 forward spin, +1 to the right
  p.actDir = yaw; p.immune = 0.36; p.skillCd = 0.95; p.arm = 0; p.charge = 0; p.buf = 0;
  const v = 7.6 + 1.8 * def(p).agility; p.v[0] = Math.sin(yaw) * v; p.v[2] = Math.cos(yaw) * v;
  c.ev.push({ key: key(c, 'dodge', p.id), tick: c.s.tick, t: 'dodge', who: p.id, p: [p.p[0], p.p[1], p.p[2]] });
}

/** Per-tick work of the committed moves: velocity curves, hit windows and automatic transitions. */
export function tickAct(c: Ctx, p: PlayerState) {
  const dt = c.dt, a = p.act, A = ACT[a]; p.actT += dt;
  if (a === 'knockdown') {
    if (p.grounded) { p.stun -= dt; if (p.stun <= 0) { p.stun = 0; setAct(p, 'getup'); p.stun = A.dur === Infinity ? ACT.getup.cancel : 0; p.immune = 1.0; } }
    return;
  }
  if (p.stun > 0) p.stun = Math.max(0, p.stun - dt);
  if (a === 'tackle' || a === 'slide') {
    const v = hyp(p.v[0], p.v[2]), slow = a === 'slide' ? (p.actT < 0.3 ? 4 : 13) : p.actT < 0.16 ? 6 : 26, k = v > 0 ? Math.max(0, 1 - slow * dt / v) : 0; p.v[0] *= k; p.v[2] *= k;
    if (p.actT >= A.contact && p.actT <= A.end) tackleHits(c, p, a === 'slide');
    else if (p.actT > A.end && !(p.hit & 2047)) { p.hit |= 2048 | 1024; missEv(c, p, a === 'slide'); }
  } else if (a === 'skill') { const v = hyp(p.v[0], p.v[2]); if (p.actT > 0.2 && v > 4.5) { const k = Math.max(0, 1 - 20 * dt / v); p.v[0] *= k; p.v[2] *= k; } }
  if (p.actT >= A.dur && a !== 'powerup' && a !== 'power' && a !== 'catch' && a !== 'dive') setAct(p, p.grounded ? 'move' : 'fall');
  if (p.act === 'jump' && p.v[1] < -0.5) { const t = p.actT; setAct(p, 'fall'); p.actT = t > 1 ? 0 : 0; }
  if ((p.act === 'move' || p.act === 'land') && !p.grounded) setAct(p, 'fall');
}
const missEv = (c: Ctx, p: PlayerState, heavy: boolean) => hitEv(c, p, -1, heavy);

function tackleHits(c: Ctx, p: PlayerState, slide: boolean) {
  const s = c.s, b = s.ball, fx = Math.sin(p.actDir), fz = Math.cos(p.actDir), reach = slide ? 0.95 : 0.72, r = slide ? 0.85 : 0.72, x = p.p[0] + fx * reach, z = p.p[2] + fz * reach;
  const own = b.owner >= 0 ? s.players[b.owner] : undefined, bd = hyp(b.p[0] - x, b.p[2] - z), held = own && (own.act === 'hold' || own.act === 'catch' || own.act === 'throw');
  // the ball first
  if (!(p.hit & 1024) && bd < r && b.p[1] - p.p[1] < 0.95 && b.power === 'none' && !held && !(own && own.team === p.team)) {
    if (own && own.immune > 0) dodged(c, own, p);
    else {
      p.hit |= 1024;
      const hitOwner = own && slide; if (hitOwner) { p.hit |= 1 << own.id; hitEv(c, p, own.id, true); }
      const clean = !slide || rand(s) < 0.35 + 0.35 * def(p).control;
      gain(c, p, true);
      if (hitOwner) { knock(c, own, fx, fz, 4.5 + 2.5 * def(p).strength, 3.2); giveChi(c, p, 4); }
      else if (own) stagger(c, own, fx, fz, 1.5, 0.3);
      if (!clean) { b.owner = -1; const k = 5.5 + rand(s) * 4, a = p.actDir + noise(s) * 0.7; b.v[0] = Math.sin(a) * k; b.v[2] = Math.cos(a) * k; b.v[1] = 1 + rand(s) * 2; p.cd = 0.1; }
      else { b.v[0] = p.v[0]; b.v[2] = p.v[2]; if (!slide) { p.actT = Math.max(p.actT, ACT.tackle.end); p.immune = Math.max(p.immune, 0.25); } }
      if (!hitOwner) hitEv(c, p, own ? own.id : -1, slide);
    }
  }
  // then legs
  for (let i = 0; i < s.players.length; i++) {
    const t = s.players[i]; if (t.team === p.team || p.hit & (1 << i) || t.p[1] > 0.5) continue;
    if (hyp(t.p[0] - x, t.p[2] - z) > (slide ? 0.78 : 0.6)) continue;
    if (ironClad(t)) { p.hit |= 1 << i; hitEv(c, p, i, true); knock(c, p, -fx, -fz, 6, 4.5); return; }
    if (t.act === 'knockdown' || t.act === 'getup') continue;
    if (t.immune > 0) { if (t.act === 'skill') dodged(c, t, p); p.hit |= 1 << i; continue; }
    if (t.slot === 0 && (t.act === 'hold' || t.act === 'catch' || t.act === 'dive')) continue;
    p.hit |= 1 << i;
    if (slide) { hitEv(c, p, i, true); knock(c, t, fx, fz, 4 + 2.5 * def(p).strength, 3 + rand(s)); } else if (t.act === 'powerup' || t.act === 'charge') { hitEv(c, p, i, false); stagger(c, t, fx, fz, 2.5); }
  }
}
function hitEv(c: Ctx, p: PlayerState, hit: number, heavy: boolean) { for (const e of c.ev as SimEvent[]) if (e.t === 'tackle' && e.who === p.id) return; c.ev.push({ key: key(c, 'tackle', p.id), tick: c.s.tick, t: 'tackle', who: p.id, hit, p: [p.p[0], 0.2, p.p[2]], heavy }); }
function dodged(c: Ctx, t: PlayerState, by: PlayerState) { if (by.hit & 4096) return; by.hit |= 4096 | 1024 | (1 << t.id); giveChi(c, t, 15); if (by.act === 'tackle') { missEv(c, by, false); by.stun = 0; stagger(c, by, by.v[0], by.v[2], 1, 0.5); } }
export { inBox };
/** Keeper drop kick / punt. */
export function startStrikeFromHands(c: Ctx, p: PlayerState, a: Act, kind: number, charge: number) { startStrike(c, p, a, kind, charge); if (kind === 1) p.aimP = Math.max(p.aimP, 0.02); }
