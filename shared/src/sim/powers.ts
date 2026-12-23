/** OWNER: SIM. The six chi powers, with the ball (shots) and without it (defence), and what happens when they meet. */
import { BALL_R, HALF_W } from '../constants';
import { BTN, type PlayerInput, type PlayerState, type PowerKind, type Vec3 } from '../types';
import { POWER, POWER_COST, QUAKE_STOMP, WINDUP } from './acts';
import { assistGoal, inBox, lookPoint } from './aim';
import { endPower, gain, ironClad, knock, loose, shock, stagger, touchBy } from './actions';
import { keeperTouch } from './keeper';
import { busy } from './movement';
import { clamp, def, giveChi, height, hyp, key, lerp, noise, rand, setAct, slowmo, smooth, wrap, type Ctx } from './util';

type Kind = Exclude<PowerKind, 'none'>;
/** speed at shot stat 0 / 1; radius in which bodies are bowled over; how many bodies it takes to stop it */
export const SHOT: Record<Kind, { v0: number; v1: number; r: number; bodies: number; err: number }> = {
  dragon: { v0: 42, v1: 48, r: 0.95, bodies: 5, err: 0.3 }, cyclone: { v0: 37, v1: 42, r: 0.5, bodies: 2, err: 0.35 },
  comet: { v0: 44, v1: 50, r: 0.7, bodies: 3, err: 0.35 }, quake: { v0: 39, v1: 43, r: 0.8, bodies: 4, err: 0.35 },
  vortex: { v0: 32, v1: 36, r: 0.3, bodies: 3, err: 0.3 }, palm: { v0: 38, v1: 42, r: 1.35, bodies: 5, err: 0.4 },
};
export const PALM = { ahead: 1.1, halfW: 1.95, high: 3.2, thick: 0.4 };
const aim: Vec3 = [0, 0, 0];
const kindOf = (p: PlayerState) => def(p).power as Kind;
const ev3 = (a: Vec3): Vec3 => [a[0], a[1], a[2]];
export const defending = (p: PlayerState, k: Kind) => p.act === 'power' && p.actVar === 1 && kindOf(p) === k && p.actT >= POWER[k].on && p.actT <= POWER[k].off;

/** Handles POWER input and running powers. Returns true while the body belongs to a power. */
export function powerAct(c: Ctx, p: PlayerState, n: PlayerInput): boolean {
  const s = c.s, b = s.ball, press = n.btn & ~p.prevBtn & BTN.POWER;
  if (p.act === 'powerup') { windup(c, p, n); return true; }
  if (p.act === 'power') { running(c, p); if (p.p[1] > 7 && p.v[1] > 0) p.v[1] = 0; return true; }
  if (!press || p.stun > 0 || busy(p) || p.act === 'throw' || p.act === 'catch') return false;
  const d = hyp(b.p[0] - p.p[0], b.p[2] - p.p[2]), mine = b.owner === p.id || (b.owner < 0 && b.power === 'none' && b.p[1] - p.p[1] < 2.4 && d < (b.passTo === p.id ? 3.8 : 1.6));
  if (mine) {
    if (p.chi < POWER_COST.shot) return false;
    gain(c, p, false); p.chi = c.training ? 100 : p.chi - POWER_COST.shot; p.arm = 0; p.charge = 0; p.buf = 0; setAct(p, 'powerup'); p.actDir = p.yaw; slowmo(c, 0.55, 0.55);
    c.ev.push({ key: key(c, 'powerup', p.id), tick: s.tick, t: 'powerup', who: p.id, kind: kindOf(p), p: ev3(p.p) }); return true;
  }
  if (p.chi < POWER_COST.def) return false;
  p.chi = c.training ? 100 : p.chi - POWER_COST.def; p.arm = 0; p.charge = 0; p.buf = 0; startDefence(c, p); return true;
}

// ---------------------------------------------------------------- with the ball
function windup(c: Ctx, p: PlayerState, n: PlayerInput) {
  if (c.s.ball.owner !== p.id) { setAct(p, 'move'); p.chi = Math.max(p.chi, 30); return; }
  p.actDir = p.yaw;
  if (p.actT < WINDUP || (n.btn & BTN.POWER && p.actT < 0.95)) return;
  setAct(p, 'power', 0); p.actDir = p.yaw; p.aimP = p.pitch; p.air = 0;
  const k = kindOf(p); if (k === 'comet' || k === 'cyclone') p.grounded = false;
}
const LEAP = { comet: 6.4, cyclone: 2.5 };
/** Ball position relative to the feet during wind-up and swing. Returns false once it has gone. */
export function ballInPower(p: PlayerState, out: Vec3): boolean {
  if (p.act === 'power' && (p.actVar === 1 || p.hit & 1024)) return false;
  const k = kindOf(p), w = p.act === 'powerup', u = w ? smooth(p.actT / WINDUP) : 1, t = w ? 0 : p.actT / POWER[k].contact, s = Math.sin(p.actDir), g = Math.cos(p.actDir), H = height(p) / 1.8;
  let f = 0.75, r = 0, h = BALL_R;
  if (k === 'dragon') h = lerp(BALL_R, 0.55, u); else if (k === 'palm') { h = lerp(BALL_R, 1.25, u); f = 0.7; }
  else if (k === 'quake') { h = BALL_R; f = 0.8; }
  else if (k === 'vortex') { const a = p.actT * 9; h = lerp(BALL_R, 0.7, u); f = 0.75 + 0.18 * Math.sin(a) * u; r = 0.3 * Math.cos(a) * u; }
  else if (k === 'cyclone') { const a = (w ? 0 : t) * 7; h = lerp(BALL_R, 1.3, u) + 0.25 * t; f = lerp(0.75, 0.62, t); r = 0.35 * Math.sin(a) * (1 - t); }
  else if (k === 'comet') { h = lerp(BALL_R, 1.2, u) + 0.75 * t * H; f = 0.7 - 0.15 * t; }
  out[0] = s * f - g * r; out[1] = h; out[2] = g * f + s * r; return true;
}

function running(c: Ctx, p: PlayerState) {
  const s = c.s, dt = c.dt, k = kindOf(p), P = POWER[k];
  if (p.actVar === 1) { defend(c, p, k); return; }
  // body
  if ((k === 'comet' || k === 'cyclone') && p.actT <= P.contact) { const u = p.actT / P.contact; p.v[1] = LEAP[k] * Math.PI / 2 / P.contact * Math.cos(Math.min(1, u) * Math.PI / 2); brake(p, 3, dt); p.grounded = false; }
  else { fall(p, dt); brake(p, p.grounded ? 9 : 1.5, dt); }
  if (k === 'quake' && p.actT >= QUAKE_STOMP && !(p.hit & 2048)) { p.hit |= 2048; shock(c, p.id, p.p[0], 0, p.p[2], 6.5, 6.5, false); }
  if (k === 'comet' && p.actT > P.contact - 0.16 && !(p.hit & 4096)) { p.hit |= 4096; slowmo(c, 0.28, 0.3); }
  if (p.actT >= P.contact && !(p.hit & 1024)) { p.hit |= 1024; if (s.ball.owner === p.id) launch(c, p, k); }
  if (p.actT >= P.dur) setAct(p, p.grounded ? 'move' : 'fall');
}
function brake(p: PlayerState, k: number, dt: number) { const f = Math.max(0, 1 - k * dt); p.v[0] *= f; p.v[2] *= f; }
function fall(p: PlayerState, dt: number) { if (!p.grounded) p.v[1] = Math.max(-24, p.v[1] - 20 * dt); }

function launch(c: Ctx, p: PlayerState, k: Kind) {
  const s = c.s, b = s.ball, d = def(p), S = SHOT[k]; if (k === 'comet') { p.actDir = p.yaw; p.aimP = p.pitch; }
  lookPoint(p, p.actDir, p.aimP, aim); const on = assistGoal(p, aim, 3.2);
  if (!on && k === 'comet' && p.aimP < -0.1) { const D = Math.min(60, (p.p[1] + 1.66) / Math.tan(-p.aimP)); if (D < Math.abs(hyp(aim[0] - p.p[0], aim[2] - p.p[2]))) { aim[0] = p.p[0] + Math.sin(p.actDir) * D; aim[2] = p.p[2] + Math.cos(p.actDir) * D; aim[1] = BALL_R; } }
  const e = S.err * (1.3 - 0.6 * d.control); aim[1] = Math.max(0.16, aim[1] + noise(s) * e); aim[2] += noise(s) * e * 1.3; if (k === 'quake') aim[1] = BALL_R + 0.02;
  const dx = aim[0] - b.p[0], dy = aim[1] - b.p[1], dz = aim[2] - b.p[2], D = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, v = lerp(S.v0, S.v1, d.shot);
  let vx = dx / D * v, vy = dy / D * v, vz = dz / D * v; const nx = -dz / D, nz = dx / D;          // right of the shot
  if (k === 'cyclone' || k === 'vortex') {                                                          // leave wide, guidance bends it home
    let side = Math.abs(p.curl) > 0.2 ? -Math.sign(p.curl) : rand(s) < 0.5 ? -1 : 1; const room = (b.p[2] + dz * 0.5) + nz * side * 5; if (Math.abs(room) > HALF_W - 1) side = -side;
    const T = D / v, bow = (k === 'cyclone' ? 0.19 : 0.1) * D, lat = side * Math.min(4 * bow / T, v * 0.85); vx += nx * lat; vz += nz * lat; if (k === 'cyclone') vy += Math.min(3.2 / T, 6); const m = v / Math.sqrt(vx * vx + vy * vy + vz * vz); vx *= m; vy *= m; vz *= m;
  }
  b.owner = -1; touchBy(c, p.id); p.cd = 0.45; b.passTo = -1; b.v[0] = vx; b.v[1] = vy; b.v[2] = vz; b.w[0] = 0; b.w[1] = k === 'vortex' ? 90 : 40; b.w[2] = 0;
  b.power = k; b.powerT = 2.2; b.powerBy = p.id; b.powV = v; b.hits = 0; b.aim[0] = aim[0]; b.aim[1] = aim[1]; b.aim[2] = aim[2]; b.heat = 1;
  if (on) { b.shotBy = p.id; b.shotT = 2.2; }
  slowmo(c, 0.35, 0.18);
  c.ev.push({ key: key(c, 'power', p.id), tick: s.tick, t: 'power', who: p.id, kind: k, p: ev3(b.p), dir: [vx / v, vy / v, vz / v] });
}

/** Steers a power ball: constant-acceleration arc onto b.aim, at constant speed. */
export function guide(c: Ctx) {
  const s = c.s, b = s.ball, dt = c.dt, v = b.v, k = b.power as Kind, dx = b.aim[0] - b.p[0], dy = b.aim[1] - b.p[1], dz = b.aim[2] - b.p[2], D = Math.sqrt(dx * dx + dy * dy + dz * dz), t = D / Math.max(10, b.powV);
  if (dx * v[0] + dz * v[2] > 0 && t > 0.03) {
    let ax = 2 * (dx - v[0] * t) / (t * t), ay = 2 * (dy - v[1] * t) / (t * t), az = 2 * (dz - v[2] * t) / (t * t);
    if (k === 'vortex') {
      const T = b.powerT * 15; const h = hyp(v[0], v[2]) || 1; ax += -v[2] / h * Math.cos(T) * 85; az += v[0] / h * Math.cos(T) * 85; ay += Math.sin(T) * 60;
      const me = s.players[b.powerBy];
      for (const o of s.players) if (o.team !== me.team) {                                          // bends around defenders and drags them along
        const ox = o.p[0] - b.p[0], oz = o.p[2] - b.p[2], od = hyp(ox, oz); if (od > 4.5) continue;
        if (o.slot !== 0 && od < 3.5 && ox * v[0] + oz * v[2] > 0 && t > 0.15) { const sd = -v[2] * ox + v[0] * oz > 0 ? -1 : 1; ax += -v[2] / h * sd * 120 * (1 - od / 3.5); az += v[0] / h * sd * 120 * (1 - od / 3.5); }
        if (!ironClad(o) && o.act !== 'dive') { const f = (1 - od / 4.5) * 34 * dt; o.v[0] += (v[0] / h * 0.7 - ox / (od || 1)) * f; o.v[2] += (v[2] / h * 0.7 - oz / (od || 1)) * f; if (od < 2 && o.slot !== 0) stagger(c, o, -ox, -oz, 1.5, 0.4); }
      }
    }
    const l = Math.sqrt(ax * ax + ay * ay + az * az), m = l > 320 ? 320 / l : 1; v[0] += ax * m * dt; v[1] += ay * m * dt; v[2] += az * m * dt;
  }
  const sp = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1, f = b.powV / sp; v[0] *= f; v[1] *= f; v[2] *= f;
}

// ---------------------------------------------------------------- without the ball
function startDefence(c: Ctx, p: PlayerState) {
  const s = c.s, b = s.ball, k = kindOf(p); setAct(p, 'power', 1); p.actDir = p.yaw; p.aimP = p.pitch;
  const dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2], d = hyp(dx, dz), rel = Math.abs(wrap(Math.atan2(dx, dz) - p.yaw));
  if (k === 'dragon' && rel < 0.8 && d < 11) p.actDir = Math.atan2(dx + b.v[0] * 0.15, dz + b.v[2] * 0.15);
  else if (k === 'cyclone') {
    // earliest moment the ball can be met in the air
    let T = 0.75, tx = Math.sin(p.yaw) * 5, tz = Math.cos(p.yaw) * 5, ty = 3; const g = b.power === 'none' && b.owner < 0 ? 9.81 : 0;
    for (let t = 0.2; t <= 0.8; t += 0.05) { const x = b.p[0] + b.v[0] * t - p.p[0], z = b.p[2] + b.v[2] * t - p.p[2], y = b.p[1] + b.v[1] * t - 0.5 * g * t * t; if (hyp(x, z) < 15 * t && y < 6.5 && y > -0.5 && (y - 1.5 - p.p[1]) / t + 7.5 * t < 11.5) { T = t; tx = x; tz = z; ty = y; break; } }
    p.v[0] = tx / T; p.v[2] = tz / T; p.v[1] = Math.max(3.2, (Math.max(0, ty - 1.5) - p.p[1]) / T + 0.5 * 15 * T); p.grounded = false; p.actDir = Math.atan2(tx, tz);
  } else if (k === 'comet') {
    let x = Math.sin(p.yaw) * 6, z = Math.cos(p.yaw) * 6; if (d < 9 && rel < 1.2) { x = dx + b.v[0] * 0.4; z = dz + b.v[2] * 0.4; } p.v[0] = clamp(x / 0.5, -17, 17); p.v[2] = clamp(z / 0.5, -17, 17); p.grounded = false; p.actDir = Math.atan2(x, z);
  } else if (k === 'palm' && d > 0.5 && rel < 0.7) p.actDir = p.slot === 0 && b.power !== 'none' ? Math.atan2(dx, dz) : p.yaw;
  if (k === 'quake') { p.v[0] = p.v[2] = 0; }
  c.ev.push({ key: key(c, 'powerup', p.id), tick: s.tick, t: 'powerup', who: p.id, kind: k, p: ev3(p.p) }, { key: key(c, 'power', p.id), tick: s.tick, t: 'power', who: p.id, kind: k, p: ev3(p.p), dir: [Math.sin(p.actDir), 0, Math.cos(p.actDir)] });
}
const free = (p: PlayerState) => p.act !== 'hold' && p.act !== 'catch' && p.act !== 'throw' && p.immune <= 0;

function defend(c: Ctx, p: PlayerState, k: Kind) {
  const s = c.s, b = s.ball, dt = c.dt, on = defending(p, k), dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2], d = hyp(dx, dz), own = b.owner >= 0 ? s.players[b.owner] : undefined, foe = !own || (own.team !== p.team && free(own)), take = on && c.live && b.owner !== p.id && foe && b.power === 'none' && !(p.hit & 1024);
  if (k === 'dragon') {
    if (on) { const t = Math.atan2(dx, dz), r = wrap(t - p.actDir); if (!own || own.team !== p.team) if (d < 11 && Math.abs(r) < 1.2) p.actDir = wrap(p.actDir + clamp(r, -6 * dt, 6 * dt)); const v = b.owner === p.id ? 10 : 17; p.v[0] = Math.sin(p.actDir) * v; p.v[2] = Math.cos(p.actDir) * v; } else brake(p, 10, dt);
    if (take && d < 1.25 && b.p[1] - p.p[1] < 1.6) { gain(c, p, !!own); b.v[1] = 0; p.hit |= 1024; if (own) knock(c, own, dx, dz, 7, 4); }
    if (on) for (const o of s.players) if (o.team !== p.team && !(p.hit & (1 << o.id)) && free(o) && hyp(o.p[0] - p.p[0], o.p[2] - p.p[2]) < 0.95 && Math.abs(o.p[1] - p.p[1]) < 1.2) { p.hit |= 1 << o.id; knock(c, o, Math.sin(p.actDir) + noise(s) * 0.5, Math.cos(p.actDir) + noise(s) * 0.5, 6, 3.6); }
    fall(p, dt);
  } else if (k === 'cyclone') {
    if (!p.grounded) { p.v[1] -= 15 * dt; if (take && d > 0.3) { p.v[0] += (dx * 4 - (p.v[0] - b.v[0])) * 3 * dt; p.v[2] += (dz * 4 - (p.v[2] - b.v[2])) * 3 * dt; const h = hyp(p.v[0], p.v[2]); if (h > 17) { p.v[0] *= 17 / h; p.v[2] *= 17 / h; } } } else brake(p, 8, dt);
    if (take && d < 1.35 && b.p[1] - p.p[1] < 2.9 && b.p[1] - p.p[1] > -0.4) { gain(c, p, !!own); p.hit |= 1024; b.v[0] = p.v[0]; b.v[2] = p.v[2]; p.v[0] *= 0.5; p.v[2] *= 0.5; if (own) stagger(c, own, dx, dz, 3); setAct(p, p.grounded ? 'move' : 'fall'); return; }
  } else if (k === 'quake') { p.v[0] = p.v[2] = 0; fall(p, dt); }
  else if (k === 'vortex') {
    brake(p, 7, dt); fall(p, dt); p.actDir = p.yaw;
    if (take && d < 17 && Math.abs(wrap(Math.atan2(dx, dz) - p.yaw)) < 1.3) {
      if (own && p.actT > 0.18) { loose(c, own); stagger(c, own, -dx, -dz, 2.5, 0.35); own.cd = 0.5; b.owner = -1; }
      if (b.owner < 0) { const v = clamp(d * 4.5, 7, 17), f = 1 - Math.exp(-9 * dt); b.v[0] += (-dx / d * v - b.v[0]) * f; b.v[2] += (-dz / d * v - b.v[2]) * f; b.v[1] += (clamp((0.35 - b.p[1]) * 5, -12, 5) - b.v[1]) * f; b.passTo = -1; if (d < 1) { gain(c, p, true); b.v[0] = b.v[2] = 0; p.hit |= 1024; setAct(p, 'move'); return; } }
    }
  } else if (k === 'comet') {
    const u = p.actT / 0.5; if (u < 1) { p.v[1] = u < 0.55 ? 13 * (1 - u / 0.6) : -(0.5 + (u - 0.55) * 45); p.grounded = p.actT > 0.1 && p.p[1] <= 0.02; }
    else if (!p.grounded) p.v[1] = -20;
    if (!(p.hit & 2048) && p.actT > 0.2 && p.p[1] <= 0.05) { p.hit |= 2048; p.v[0] = p.v[2] = 0; p.p[1] = 0; p.v[1] = 0; p.grounded = true; shock(c, p.id, p.p[0], 0, p.p[2], 5.2, 7.5, false); if (d < 5.2 && b.power === 'none' && (!own || own.team !== p.team) && !(own && !free(own))) { b.owner = -1; b.v[0] = -dx * 0.6; b.v[2] = -dz * 0.6; b.v[1] = 6.5; b.passTo = p.id; touchBy(c, p.id); p.cd = 0; } }
    if (p.hit & 2048) brake(p, 12, dt);
  } else if (k === 'palm') {
    brake(p, 9, dt); fall(p, dt);
    if (on) { const f = Math.sin(p.actDir), g = Math.cos(p.actDir); for (const o of s.players) if (o.team !== p.team && !(p.hit & (1 << o.id)) && free(o) && o.p[1] < 2.6) { const ox = o.p[0] - p.p[0], oz = o.p[2] - p.p[2], a = ox * f + oz * g, l = -ox * g + oz * f; if (a > 0.2 && a < PALM.ahead + 0.7 && Math.abs(l) < PALM.halfW) { p.hit |= 1 << o.id; knock(c, o, f, g, 8, 3.6); } } }
  }
  if (b.owner === p.id && k !== 'dragon' && p.act === 'power') { setAct(p, p.grounded ? 'move' : 'fall'); return; }
  if (p.actT >= POWER[k].defDur) setAct(p, p.grounded ? 'move' : 'fall');
}

// ---------------------------------------------------------------- contacts, per ball substep
/** Power ball against bodies, and any ball against palm / iron. */
export function powerContacts(c: Ctx, near: Int8Array, nn: number) {
  const s = c.s, b = s.ball, pow = b.power !== 'none' && b.owner < 0, by = b.powerBy >= 0 ? s.players[b.powerBy] : undefined;
  for (let i = 0; i < nn; i++) {
    const p = s.players[near[i]]; if (pow && by && by.team === p.team) continue;
    if (defending(p, 'palm') && !(pow && b.hits & (1 << p.id))) { palmWall(c, p, pow); if (pow && b.power === 'none') return; continue; }
    const dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2], d = hyp(dx, dz), y = b.p[1] - p.p[1];
    if (defending(p, 'quake') && b.owner < 0 && d < 0.95 && y < height(p) + 0.3 && !(p.cd > 0 && b.lastTouch === p.id)) { if (pow) { clash(c, p, 0.85); return; } if (hyp(b.v[0], b.v[2]) > 9 && !(b.passTo >= 0 && s.players[b.passTo].team === p.team)) repel(c, p, Math.min(26, 6 + hyp(b.v[0], b.v[2]) * 0.8)); continue; }
    if (!pow || !by) continue;
    if ((defending(p, 'dragon') || defending(p, 'cyclone') || defending(p, 'comet')) && d < 1.3 && y < 2.6 && y > -0.5) { clash(c, p, 0.7); return; }
    if (b.hits & (1 << p.id)) continue;
    if (p.slot === 0 && inBox(p) && p.stun <= 0 && p.act !== 'getup') { if (keeperTouch(c, p) && b.power === 'none') return; continue; }      // hands decide
    const S = SHOT[b.power as Kind]; if (d > S.r + 0.25 || y > height(p) + S.r * 0.6 || y < -S.r - 0.2 || p.act === 'knockdown') continue;
    if (p.immune > 0) { b.hits |= 1 << p.id; continue; }                                             // slipped past it
    b.hits |= 1 << p.id; b.powV *= 0.9; b.aim[1] = Math.max(BALL_R, b.aim[1] + (b.power === 'quake' ? 0.5 : 1.1) * noise(s)); b.aim[2] += 1.7 * noise(s); const sd = Math.sign(-b.v[2] * -dx + b.v[0] * -dz) || 1, h = hyp(b.v[0], b.v[2]) || 1;
    knock(c, p, b.v[0] / h - b.v[2] / h * sd * 0.7, b.v[2] / h + b.v[0] / h * sd * 0.7, b.power === 'dragon' || b.power === 'palm' ? 11 : 9, 5.2); let m = b.hits, cnt = 0; while (m) { cnt += m & 1; m >>= 1; }
    if (cnt >= S.bodies) { endPower(c); b.v[0] *= 0.35; b.v[2] *= 0.35; b.v[1] = 5; touchBy(c, p.id); b.shotT = 0; return; }
  }
}
function repel(c: Ctx, p: PlayerState, v: number) {
  const s = c.s, b = s.ball, dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2], l = hyp(dx, dz) || 1, bx = Math.sin(p.body), bz = Math.cos(p.body), nx = dx / l * 0.6 + bx * 0.6, nz = dz / l * 0.6 + bz * 0.6, nl = hyp(nx, nz) || 1;
  b.v[0] = nx / nl * v; b.v[2] = nz / nl * v; b.v[1] = 3 + rand(s) * 3; const real = b.shotT > 0; b.shotT = 0; touchBy(c, p.id); p.cd = 0.25; b.passTo = -1; if (real) giveChi(c, p, 12);
  const k = key(c, 'bounce', 'iron' + p.id); if (!c.ev.some(e => e.key === k)) c.ev.push({ key: k, tick: s.tick, t: 'bounce', p: ev3(b.p), n: [nx / nl, 0, nz / nl], speed: v, on: 'player' });
}
/** Power meets power. */
function clash(c: Ctx, p: PlayerState, force: number) {
  const s = c.s, b = s.ball; endPower(c); c.ev.push({ key: key(c, 'clash', p.id), tick: s.tick, t: 'clash', p: ev3(b.p), force }); slowmo(c, 0.22, 0.4);
  if (p.slot === 0 && b.shotT > 0) { p.saves++; c.ev.push({ key: key(c, 'save', p.id), tick: s.tick, t: 'save', who: p.id, p: ev3(b.p), caught: false }); }
  repel(c, p, 13 + 6 * rand(s)); b.v[1] = 6 + 4 * rand(s); b.shotT = 0; giveChi(c, p, 20);
  const q0 = p.p[0], q2 = p.p[2]; for (const o of s.players) if (o.id !== p.id && !ironClad(o)) { const dx = o.p[0] - q0, dz = o.p[2] - q2, d = hyp(dx, dz); if (d < 4.5) { if (o.team !== p.team) knock(c, o, dx, dz, 7, 4); else stagger(c, o, dx, dz, 3); } }
}
function palmWall(c: Ctx, p: PlayerState, pow: boolean) {
  const s = c.s, b = s.ball; if (b.owner >= 0 || (p.cd > 0 && b.lastTouch === p.id)) return;
  const lt = b.lastTouch >= 0 ? s.players[b.lastTouch] : undefined; if (lt && lt.team === p.team && !pow) return;
  const f = Math.sin(p.actDir), g = Math.cos(p.actDir), dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2], a = dx * f + dz * g, l = -dx * g + dz * f;
  if (Math.abs(l) > PALM.halfW + BALL_R || b.p[1] - p.p[1] > PALM.high || Math.abs(a - PALM.ahead) > PALM.thick) return;
  if (pow && rand(s) > 0.5) { b.hits |= 1 << p.id; b.powV *= 0.75; b.aim[2] += noise(s); p.cd = 0.4; knock(c, p, b.v[0], b.v[2], 6, 3); slowmo(c, 0.3, 0.3); return; }      // smashed through
  if (pow) clash(c, p, 1); const v = Math.max(15, hyp(b.v[0], b.v[2]) * 0.8), real = b.shotT > 0;
  b.v[0] = f * v - g * l * 1.5; b.v[2] = g * v + f * l * 1.5; b.v[1] = 3 + 2 * rand(s); touchBy(c, p.id); p.cd = 0.35; b.passTo = -1;
  if (!pow) { if (real && p.slot === 0) { p.saves++; giveChi(c, p, 12); c.ev.push({ key: key(c, 'save', p.id), tick: s.tick, t: 'save', who: p.id, p: ev3(b.p), caught: false }); } const k = key(c, 'bounce', 'palm' + p.id); if (!c.ev.some(e => e.key === k)) c.ev.push({ key: k, tick: s.tick, t: 'bounce', p: ev3(b.p), n: [f, 0, g], speed: v, on: 'player' }); }
  b.shotT = 0;
}


