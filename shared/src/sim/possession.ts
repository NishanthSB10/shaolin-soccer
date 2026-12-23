/** OWNER: SIM. Who has the ball and how it travels with him: dribbling, trapping, guided strikes, bodies in the way. */
import { BALL_R, GOAL_H, GOAL_HALF_W, GRAVITY, HALF_L, HALF_W } from '../constants';
import type { BallState, PlayerState, Vec3 } from '../types';
import { ACT } from './acts';
import { inBox } from './aim';
import { contactPoint, endPower, gain, stagger, STRIKES, touchBy } from './actions';
import { aero, bounceEv, collideWorld, reflect } from './ball';
import { holdPoint, keeperTouch } from './keeper';
import { sprintSpeed } from './movement';
import { ballInPower, guide as guidePower, powerContacts } from './powers';
import { clamp, def, height, hyp, key, lerp, setAct, smooth, wrap, type Ctx } from './util';

export const DRIBBLE = { idle: 0.56, jog: 0.74, sprint: 1.12, loose: 0.26, spring: 15, follow: 32, lose: 1.95, orbit: 13 };
const T: Vec3 = [0, 0, 0];

/** Fly the ball so it arrives at T (relative to the moving body) in t seconds. */
function flyTo(c: Ctx, p: PlayerState, t: number, max: number) {
  const b = c.s.ball, k = 1 / Math.max(t, c.dt * 1.2 || 1 / 60); let x = p.p[0] + T[0] - b.p[0], y = p.p[1] + T[1] - b.p[1], z = p.p[2] + T[2] - b.p[2];
  x *= k; y *= k; z *= k; const l = Math.sqrt(x * x + y * y + z * z), m = l > max ? max / l : 1;
  b.v[0] = p.v[0] + x * m; b.v[1] = p.v[1] + y * m; b.v[2] = p.v[2] + z * m;
}

function touchEv(c: Ctx, id: number) { for (const e of c.ev) if (e.t === 'touch' && e.who === id) return; const b = c.s.ball; c.ev.push({ key: key(c, 'touch', id), tick: c.s.tick, t: 'touch', who: id, p: [b.p[0], b.p[1], b.p[2]] }); }
/** Returns 0 free physics, 1 guided (no gravity), 2 held (position already set). */
function possession(c: Ctx): 0 | 1 | 2 {
  const s = c.s, b = s.ball;
  if (b.owner < 0) { trap(c); if (b.owner < 0) return 0; }
  const p = s.players[b.owner], a = p.act;
  if (a === 'hold' || a === 'catch' || (a === 'throw' && !(p.hit & 1024))) {
    holdPoint(p, T); const k = 1 - Math.exp(-28 * c.dt);
    for (let i = 0; i < 3; i++) { b.p[i] += p.v[i] * c.dt + (p.p[i] + T[i] - b.p[i]) * k; b.v[i] = p.v[i]; } b.w[0] = b.w[1] = b.w[2] = 0;
    b.p[0] = clamp(b.p[0], -HALF_L + BALL_R, HALF_L - BALL_R); b.p[2] = clamp(b.p[2], -HALF_W + BALL_R, HALF_W - BALL_R); return 2;
  }
  if (p.stun > 0 || a === 'knockdown' || a === 'dive') { b.owner = -1; return 0; }
  if ((a === 'powerup' || a === 'power') && ballInPower(p, T)) { flyTo(c, p, 0.075, 22); b.w[1] = 30; return 1; }
  if (STRIKES[a] && !(p.hit & 1024)) { contactPoint(p, b.p[1] - p.p[1], T); flyTo(c, p, ACT[a].contact - p.actT, 16); return 1; }
  return dribble(c, p);
}

function dribble(c: Ctx, p: PlayerState): 0 | 1 {
  const s = c.s, b = s.ball, d = def(p), dt = c.dt, speed = hyp(p.v[0], p.v[2]);
  let rx = b.p[0] - p.p[0], rz = b.p[2] - p.p[2]; const dist = hyp(rx, rz), h = b.p[1] - p.p[1];
  if (dist > DRIBBLE.lose || h > (p.grounded ? 1.9 : 3.2) || h < -1) { b.owner = -1; return 0; }
  if (nicked(c, p, dist)) return 0;
  // sweet spot: in front of the feet, drawn towards the running direction
  const rel = speed > 0.3 ? wrap(Math.atan2(p.v[0], p.v[2]) - p.yaw) : 0, skill = p.act === 'skill', want = skill ? p.actDir : p.yaw + 1.2 * Math.sin(rel) * smooth(speed / 2.5);
  const fast = clamp((speed - 5.6) / (sprintSpeed(p) - 5.6), 0, 1), u = p.gait / 2;
  let far = lerp(DRIBBLE.idle, DRIBBLE.jog, clamp(speed / 5.6, 0, 1)) + (DRIBBLE.sprint - DRIBBLE.jog + DRIBBLE.loose * (1 - d.control)) * fast * fast;
  far *= 1 + (0.05 * clamp(speed / 5, 0, 1) + 0.17 * fast) * ((u < 0.35 ? smooth(u / 0.35) : 1 - smooth((u - 0.35) / 0.65)) * 2 - 1);   // each stride knocks it on, then he catches up
  if (skill) far = 0.5; if (p.act === 'charge') far = Math.min(far, 0.78);
  // swing it around the body, never through it
  const now = dist > 0.05 ? Math.atan2(rx, rz) : want, turn = DRIBBLE.orbit * (0.8 + 0.5 * d.control), off = wrap(want - now), ang = now + clamp(off, -turn * 0.075, turn * 0.075);
  const rad = Math.abs(off) > 1 ? Math.min(far, 0.62) : far;
  let tx = p.p[0] + Math.sin(ang) * rad, tz = p.p[2] + Math.cos(ang) * rad;
  tz = clamp(tz, -HALF_W + BALL_R, HALF_W - BALL_R); if (Math.abs(tz) > GOAL_HALF_W - 0.2) tx = clamp(tx, -HALF_L + BALL_R, HALF_L - BALL_R);
  let ex = (tx - b.p[0]) * DRIBBLE.spring, ez = (tz - b.p[2]) * DRIBBLE.spring; const el = hyp(ex, ez), lim = 8.5; if (el > lim) { ex *= lim / el; ez *= lim / el; }
  const k = 1 - Math.exp(-DRIBBLE.follow * dt);
  b.v[0] += (p.v[0] + ex - b.v[0]) * k; b.v[2] += (p.v[2] + ez - b.v[2]) * k;
  if (p.grounded && b.p[1] < 0.2) { b.w[0] = b.v[2] / BALL_R; b.w[2] = -b.v[0] / BALL_R; b.w[1] *= 0.9; }
  if (speed > 1) for (const e of c.ev) if (e.t === 'step' && e.who === p.id && (e.foot === 0 || speed < 4)) { touchBy(c, p.id); touchEv(c, p.id); break; }
  if (!p.grounded) { b.v[1] = p.v[1] + clamp((p.p[1] + 0.22 - b.p[1]) * 14, -9, 9); return 1; }      // hop with the ball between the feet
  return 0;
}

/** An opponent whose feet are clearly closer to the ball than the dribbler's simply takes it. */
function nicked(c: Ctx, p: PlayerState, dist: number): boolean {
  const s = c.s, b = s.ball; if (p.immune > 0 || dist < 0.5) return false;
  for (const o of s.players) {
    if (o.team === p.team || o.stun > 0 || o.cd > 0 || !o.grounded || (o.act !== 'move' && o.act !== 'charge' && o.act !== 'trap' && o.act !== 'land')) continue;
    const d = hyp(b.p[0] - o.p[0], b.p[2] - o.p[2]); if (d > 0.6 || d > dist - 0.22 || b.p[1] > 0.9) continue;
    gain(c, o, true); o.immune = Math.max(o.immune, 0.2); return true;
  }
  return false;
}

/** First touch: cushion a free ball that comes within reach. */
function trap(c: Ctx) {
  const s = c.s, b = s.ball; if (b.power !== 'none' || !c.live) return;
  let best: PlayerState | undefined, bd = 9;
  for (const p of s.players) {
    if (p.stun > 0 || !p.grounded || (p.cd > 0 && b.lastTouch === p.id) || p.cd > 0.3) continue;
    const a = p.act; if (a !== 'move' && a !== 'charge' && a !== 'trap' && a !== 'land' && a !== 'ready' && !(p.actT > ACT[a].cancel && a !== 'powerup' && a !== 'power')) continue;
    const h = b.p[1]; if (h > 1.3) continue;
    const dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2], d2 = dx * dx + dz * dz; if (d2 > 6) continue;
    const mine = b.passTo === p.id; if (p.slot === 0 && inBox(p) && !(mine && b.lastTouch >= 0 && s.players[b.lastTouch].team === p.team)) continue;    // hands do it
    const foe = b.passTo >= 0 && s.players[b.passTo].team !== p.team, ctl = def(p).control;
    if (b.shotT > 0 && s.players[b.shotBy].team === p.team && p.id !== b.shotBy && b.v[0] * b.v[0] + b.v[2] * b.v[2] > 60) continue;
    const reach = (mine ? 1.0 : foe ? 0.6 : 0.74) + 0.14 * ctl - (h > 0.6 ? 0.12 : 0);
    const vx = b.v[0] - p.v[0], vz = b.v[2] - p.v[2], v2 = vx * vx + vz * vz, t = v2 > 0.01 ? clamp(-(dx * vx + dz * vz) / v2, 0, c.dt) : 0, d = hyp(dx + vx * t, dz + vz * t);
    if (d > reach || (t >= c.dt * 0.999 && d > 0.62)) continue;                                  // still coming closer: let it
    const rs = Math.sqrt(v2 + b.v[1] * b.v[1]); if (rs > 17 + 9 * ctl + (mine ? 6 : 0) - (foe ? 3 : 0)) continue;
    if (d < bd) { bd = d; best = p; }
  }
  if (!best) return;
  const p = best, ctl = def(p).control, vx = b.v[0] - p.v[0], vz = b.v[2] - p.v[2], rs = Math.sqrt(vx * vx + vz * vz + b.v[1] * b.v[1]), k = rs > 5 ? 0.1 + 0.16 * (1 - ctl) : 0.6, high = b.p[1] > 0.45;
  gain(c, p, false); b.v[0] = p.v[0] + vx * k; b.v[2] = p.v[2] + vz * k; b.v[1] *= high ? 0.12 : 0;
  if (rs > 6 || high) { if (p.act === 'move' || p.act === 'land' || p.act === 'ready') setAct(p, 'trap', high ? 1 : 0); touchEv(c, p.id); }
}

const near = new Int8Array(16);
/** Limbs and torsos: a capsule per body, lying down when sliding or floored. */
function bodies(c: Ctx, nn: number) {
  const s = c.s, b = s.ball;
  for (let k = 0; k < nn; k++) {
    const p = s.players[near[k]]; if (p.id === b.owner || (p.cd > 0 && b.lastTouch === p.id)) continue;
    if (b.owner >= 0 && s.players[b.owner].team === p.team) continue;
    if (p.slot === 0 && keeperTouch(c, p)) { if (b.owner >= 0) return; continue; }
    if (b.owner >= 0 && p.act !== 'slide') continue;                                              // duels are settled by feet, not by bouncing off shins
    const lying = p.act === 'slide' || p.act === 'knockdown' || p.act === 'dive', H = height(p), r = 0.2 + 0.07 * def(p).build + BALL_R;
    let nx: number, ny: number, nz: number, hy = b.p[1] - p.p[1];
    if (lying) { const fx = Math.sin(p.actDir) * (p.act === 'slide' ? 1 : -1) , fz = Math.cos(p.actDir) * (p.act === 'slide' ? 1 : -1), dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2], t = clamp(dx * fx + dz * fz, -0.4, 0.9); nx = dx - fx * t; ny = hy - 0.24; nz = dz - fz * t; hy = 0.2; }
    else { nx = b.p[0] - p.p[0]; nz = b.p[2] - p.p[2]; ny = hy - clamp(hy, 0.1, H - 0.22); }
    const d2 = nx * nx + ny * ny + nz * nz; if (d2 >= r * r) continue;
    const d = Math.sqrt(d2) || 1e-3, hx = b.v[0], hz = b.v[2]; nx /= d; ny /= d; nz /= d;
    b.p[0] += nx * (r - d); b.p[1] += ny * (r - d); b.p[2] += nz * (r - d);
    b.v[0] -= p.v[0]; b.v[1] -= p.v[1]; b.v[2] -= p.v[2];
    const sp = reflect(b, nx, ny, nz, hy > H - 0.35 ? 0.62 : hy > 0.8 ? 0.34 : 0.46, 0.3);
    b.v[0] += p.v[0]; b.v[1] += p.v[1]; b.v[2] += p.v[2];
    if (sp > 2) { touchBy(c, p.id); b.passTo = -1; if (b.shotT > 0 && s.players[b.shotBy].team !== p.team) b.shotT = Math.min(b.shotT, 0.7); bounceEv(c, 'player', nx, ny, nz, sp); if (sp > 24 && b.owner < 0) stagger(c, p, hx, hz, 2.6, 0.4); }
  }
}

/** Bodies may squeeze the ball into the turf or the barrier: put it back. */
function confine(b: BallState) {
  const v2 = b.v[0] * b.v[0] + b.v[1] * b.v[1] + b.v[2] * b.v[2]; if (v2 > 2700) { const k = 52 / Math.sqrt(v2); b.v[0] *= k; b.v[1] *= k; b.v[2] *= k; }
  if (b.p[1] < BALL_R) { b.p[1] = BALL_R; if (b.v[1] < 0) b.v[1] *= -0.3; }
  const z = HALF_W - BALL_R, x = HALF_L - BALL_R; if (b.p[2] > z) b.p[2] = z; else if (b.p[2] < -z) b.p[2] = -z;
  if ((b.p[0] > x || b.p[0] < -x) && (Math.abs(b.p[2]) > GOAL_HALF_W || b.p[1] > GOAL_H + 0.2) && (Math.abs(b.p[0]) < HALF_L + 0.05 || Math.abs(b.p[2]) > GOAL_HALF_W + 0.45 || b.p[1] > GOAL_H + 0.45)) b.p[0] = b.p[0] > 0 ? x : -x;
}
/** One tick of ball life. */
export function stepBall(c: Ctx) {
  const s = c.s, b = s.ball, dt = c.dt, wasIn = Math.abs(b.p[0]) > HALF_L + 0.05 && s.phase === 'goal';
  if (dt <= 0) return;
  const mode = possession(c);
  if (b.powerT > 0) { b.powerT -= dt; if (b.powerT <= 0) endPower(c); }
  if (mode !== 2) {
    const pow = b.power !== 'none' && mode === 0; if (pow) guidePower(c); else if (mode === 0) aero(b.v, b.w, dt);
    const sp = Math.sqrt(b.v[0] * b.v[0] + b.v[1] * b.v[1] + b.v[2] * b.v[2]), n = clamp(Math.ceil(sp * dt / 0.085), 1, 16), h = dt / n;
    let nn = 0; const R = 3.2 + sp * dt; for (const p of s.players) { const dx = p.p[0] - b.p[0], dz = p.p[2] - b.p[2]; if (dx * dx + dz * dz < R * R) near[nn++] = p.id; }
    for (let i = 0; i < n; i++) {
      if (mode === 0 && b.power === 'none') b.v[1] -= (b.p[1] > 14 && b.v[1] > 0 ? 45 : GRAVITY) * h;      // the chi barrier has a soft lid
      b.p[0] += b.v[0] * h; b.p[1] += b.v[1] * h; b.p[2] += b.v[2] * h;
      collideWorld(c, b, h, wasIn);
      if (nn && c.live) { if (b.power !== 'none' && b.owner < 0) powerContacts(c, near, nn); else { powerContacts(c, near, nn); bodies(c, nn); } confine(b);  if (b.owner >= 0 && mode === 0 && s.players[b.owner].slot === 0 && s.players[b.owner].act === 'catch') break; }
    }
    if (pow && b.power !== 'none') for (const e of c.ev) if (e.t === 'bounce' && (e.on === 'wall' || e.on === 'post')) { endPower(c); b.v[0] *= 0.6; b.v[1] = b.v[1] * 0.6 + 2; b.v[2] *= 0.6; break; }
  }
  const sp = Math.sqrt(b.v[0] * b.v[0] + b.v[1] * b.v[1] + b.v[2] * b.v[2]), heat = b.power !== 'none' ? 1 : mode === 0 && b.owner < 0 ? clamp((sp - 17) / 20, 0, 1) : 0;
  b.heat += (heat - b.heat) * (1 - Math.exp(-(heat > b.heat ? 30 : 6) * dt));
  if (b.shotT > 0) b.shotT = Math.max(0, b.shotT - dt);
  if (!(Math.abs(b.p[0]) < HALF_L + 4 && Math.abs(b.p[2]) < HALF_W + 1 && Math.abs(b.p[1]) < 40 && Math.abs(b.w[0] + b.w[1] + b.w[2]) < 1e5)) { b.p[0] = 0; b.p[1] = 1; b.p[2] = 0; b.v[0] = b.v[1] = b.v[2] = b.w[0] = b.w[1] = b.w[2] = 0; b.owner = -1; endPower(c); }
}
