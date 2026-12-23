/** OWNER: AI. Shared pieces of the bot brain: difficulty levels, per-player memory, the common picture of the ball, football geometry.
 *  Bots only ever read the state and write PlayerInput. Attack frame: u = x * dir (own goal -34 .. their goal +34), w = z. */
import { GOAL_HALF_W, HALF_L, HALF_W, NUM_PLAYERS } from '../constants';
import type { MatchState, PlayerInput, PlayerState, Team } from '../types';

export interface Level {
  react: number;      // seconds until a new situation sinks in
  turn: number;       // fastest head turn, rad/s
  spring: number;     // how directly the eyes settle on a target
  aim: number;        // error of a shot, rad
  noise: number;      // fuzz in weighing options
  aggr: number;       // 0..1 closing down, tackling
  kreact: number;     // keeper reaction, s
  kread: number;      // chance the keeper reads the shot correctly
  skill: number;      // chance to dodge a tackle he sees coming
  pace: number;       // share of situations worth a sprint
  power: number;      // appetite for the chi shot
  guard: number;      // chance to answer an attack with a defensive power
  touch: number;      // seconds he likes to have before the next pass
}
export const LEVELS: Level[] = [
  { react: 0.42, turn: 5.5, spring: 8, aim: 0.042, noise: 0.4, aggr: 0.2, kreact: 0.34, kread: 0.72, skill: 0.12, pace: 0.55, power: 0.45, guard: 0.05, touch: 0.6 },
  { react: 0.25, turn: 8, spring: 11, aim: 0.017, noise: 0.18, aggr: 0.5, kreact: 0.3, kread: 0.84, skill: 0.45, pace: 0.8, power: 0.65, guard: 0.1, touch: 0.25 },
  { react: 0.13, turn: 11, spring: 14, aim: 0.007, noise: 0.06, aggr: 0.95, kreact: 0.14, kread: 0.97, skill: 0.75, pace: 1, power: 0.85, guard: 0.18, touch: 0.15 },
];

export const enum Do { None, Dribble, Pass, Lob, Shoot, Power, Clear }

/** What one bot remembers between ticks. */
export class Mind {
  readonly inp: PlayerInput = { seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0, curl: 0 };
  lastTick = -9;
  yaw = 0; pitch = 0; yawV = 0; pitchV = 0;                     // head
  lx = 0; ly = 1; lz = 0;                                       // point he looks at
  gx = 0; gz = 0; arrive = 0.6; hurry = 0; still = false;       // where he runs; hurry 0 walk .. 1 sprint
  sx = 0; sz = 0; sprint = false;                               // smoothed stick (world), sprint latch
  nextT = 0; blind = 0; episode = -1;                           // decision timer, reaction timer, situation he last took in
  spotX = 0; spotZ = 0; spotScore = -9;                         // support position
  act: Do = Do.None; mate = -1; actT = 0; ax = 0; ay = 0; az = 0; want = 0; curl = 0; pressed = false; since = 0; banned = -1;
  held = 0; dodgeT = 0; slideT = 0; tackleT = 0; guard = false; guardT = 0; strikeT = 0; glance = 3; glanceT = 0; errY = 0; errP = 0; kickTick = -999; kReact = 0; heading = 0; party = 0; relT = 0;
}

export class TeamPlan {
  chaser = -1;            // the one who goes for the ball / presses
  attack = false; since = 0; side = 1; loose = false;   // loose: nobody has it, spread out and be ready for either
  job = new Int8Array(NUM_PLAYERS).fill(-1);      // per player id: attack 0 safety, 1 support, 2 runner; defence 0 cover, 3 + opponent id = mark him
  prev = new Int8Array(NUM_PLAYERS).fill(-1);     // last job, for steadiness
  humans = 0; idleHuman = 0;
}

// ---------------------------------------------------------------- the ball, a little into the future (shared by everybody)
export const STEP = 0.0667, STEPS = 32;
export class BallView {
  x = new Float64Array(STEPS); y = new Float64Array(STEPS); z = new Float64Array(STEPS);
  eta = new Float64Array(NUM_PLAYERS).fill(9); at = new Int16Array(NUM_PLAYERS);
  goalT = 9; goalZ = 0; goalY = 0; goalSide = 0;                 // a loose ball that will cross a goal line: when and where (x sign)
  update(s: MatchState): void {
    const b = s.ball, held = b.owner >= 0; let x = b.p[0], y = b.p[1], z = b.p[2], vx = b.v[0], vy = b.v[1], vz = b.v[2]; const pw = b.power !== 'none'; this.goalT = 9;
    if (held) { const o = s.players[b.owner]; vx = o.v[0]; vz = o.v[2]; vy = 0; }
    for (let i = 0; i < STEPS; i++) {
      this.x[i] = x; this.y[i] = y; this.z[i] = z; const px = x, py = y, pz = z;
      if (held) { if (i > 9) { vx *= 0.9; vz *= 0.9; } }
      else if (!pw) {
        const h = Math.sqrt(vx * vx + vz * vz), air = y > 0.16 || vy > 0.8;
        if (air) { vy -= 9.81 * STEP; const k = 1 - (0.012 + (h < 14 ? 0.01 : 0)) * h * STEP; vx *= k; vz *= k; } else if (h > 0.01) { const k = Math.max(0, 1 - (0.6 + 0.05 * h) * STEP / h); vx *= k; vz *= k; vy = 0; }
      }
      x += vx * STEP; y += vy * STEP; z += vz * STEP;
      if (y < 0.11) { y = 0.11; vy = vy < -1 ? -vy * 0.62 : 0; }
      if (!held && this.goalT > 8 && Math.abs(x) >= HALF_L) { const f = (HALF_L - Math.abs(px)) / Math.max(1e-6, Math.abs(x) - Math.abs(px)); this.goalT = (i + f) * STEP; this.goalZ = pz + (z - pz) * f; this.goalY = py + (y - py) * f; this.goalSide = x > 0 ? 1 : -1; }
      if (x > HALF_L - 0.11 || x < -HALF_L + 0.11) { x = Math.max(-HALF_L + 0.11, Math.min(HALF_L - 0.11, x)); vx *= -0.7; } if (z > HALF_W - 0.11 || z < -HALF_W + 0.11) { z = Math.max(-HALF_W + 0.11, Math.min(HALF_W - 0.11, z)); vz *= -0.7; }
    }
    for (let i = 0; i < NUM_PLAYERS; i++) this.reach(s.players[i], b.owner === i);
  }
  /** Earliest moment p can get to it, and where on the path that is. */
  private reach(p: PlayerState, has: boolean): void {
    if (has) { this.eta[p.id] = 0; this.at[p.id] = 0; return; }
    const sp = 6.6 + p.char % 3 * 0.3, px = p.p[0] + p.v[0] * 0.2, pz = p.p[2] + p.v[2] * 0.2, late = p.stun + (p.act === 'knockdown' ? 0.9 : 0) + (p.grounded ? 0 : 0.15);
    for (let i = 0; i < STEPS; i++) {
      if (this.y[i] > 1.2) continue; const dx = this.x[i] - px, dz = this.z[i] - pz, need = late + Math.max(0, Math.sqrt(dx * dx + dz * dz) - 0.75) / sp;
      if (need <= i * STEP) { this.eta[p.id] = i * STEP; this.at[p.id] = i; return; }
    }
    const i = STEPS - 1, dx = this.x[i] - px, dz = this.z[i] - pz; this.eta[p.id] = Math.max(STEPS * STEP, late + Math.sqrt(dx * dx + dz * dz) / sp); this.at[p.id] = i;
  }
}

// ---------------------------------------------------------------- geometry
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const wrap = (a: number) => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; };
export const dist = (ax: number, az: number, bx: number, bz: number) => { const x = ax - bx, z = az - bz; return Math.sqrt(x * x + z * z); };
export const dirOf = (t: Team) => (t ? -1 : 1);

/** How promising it is to have the ball at (u, w): roughly the chance that something comes of it. */
export function worth(u: number, w: number): number {
  const du = HALF_L - u, d = Math.sqrt(du * du + w * w), a = du / Math.max(0.5, d); // a: 1 straight in front, 0 on the goal line
  const g = (u + HALF_L) / (2 * HALF_L);
  return 0.01 + 0.15 * g * (1 - 0.5 * g * Math.abs(w) / HALF_W) + 0.42 * Math.exp(-d / 11) * (0.15 + 0.85 * a);
}
/** Distance from the nearest opponent of `team` to a point. */
export function space(s: MatchState, team: Team, x: number, z: number, ahead = 0): number {
  let m = 99; const base = team ? 0 : 5;
  for (let i = base; i < base + 5; i++) { const o = s.players[i]; if (o.stun > 0.3) continue; const d = dist(o.p[0] + o.v[0] * ahead, o.p[2] + o.v[2] * ahead, x, z); if (d < m) m = d; }
  return m;
}
/** Chance that a ball played from a to b at speed v is not cut out. */
export function lane(s: MatchState, team: Team, ax: number, az: number, bx: number, bz: number, v: number, skipKeeper = false): number {
  const dx = bx - ax, dz = bz - az, L = Math.sqrt(dx * dx + dz * dz) || 1, fx = dx / L, fz = dz / L; let p = 1; const base = team ? 0 : 5;
  for (let i = base + (skipKeeper ? 1 : 0); i < base + 5; i++) {
    const o = s.players[i]; if (o.stun > 0.3) continue; const rx = o.p[0] - ax, rz = o.p[2] - az, t = rx * fx + rz * fz; if (t < 0.3 || t > L + 1.5) continue;
    const T = t / v, side = Math.abs(-(rx + o.v[0] * T * 0.6) * fz + (rz + o.v[2] * T * 0.6) * fx), m = side - 0.45 - Math.max(0, T - 0.2) * 4.6; // what he can cover meanwhile
    if (m < 1.6) p *= m < -0.6 ? 0.12 : 0.12 + 0.88 * (m + 0.6) / 2.2;
  }
  return p;
}
/** Chance that a struck ball gets past the bodies in front of the goal. */
function open(s: MatchState, team: Team, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, L = Math.sqrt(dx * dx + dz * dz) || 1, fx = dx / L, fz = dz / L, base = team ? 0 : 5; let p = 1;
  for (let i = base + 1; i < base + 5; i++) { const o = s.players[i], rx = o.p[0] - ax, rz = o.p[2] - az, t = rx * fx + rz * fz; if (t < 0.3 || t > L || o.p[1] > 1.2) continue; const side = Math.abs(rz * fx - rx * fz) - Math.max(0, t - 6) * 0.03; if (side < 1) p *= side < 0.35 ? 0.3 : 0.3 + 0.7 * (side - 0.35) / 0.65; }
  return p;
}
export interface ShotPlan { y: number; z: number; p: number }
/** Best spot in the goal from (x, z), and the odds: does the ball beat the keeper's dive, is the way free, is it close enough. */
export function planShot(s: MatchState, me: PlayerState, x: number, z: number, speed: number, out: ShotPlan): number {
  const gx = dirOf(me.team) * HALF_L, k = s.players[me.team ? 0 : 5], du = Math.abs(gx - x); out.p = 0; if (du < 0.3) return 0;
  for (let c = 0; c < 6; c++) {
    const tz = (c % 2 ? 1 : -1) * (c < 4 ? 2.75 : 1.5), ty = c < 2 ? 0.35 : c < 4 ? 1.95 : 0.4, D = Math.sqrt(du * du + (tz - z) ** 2), T = D / (speed * 0.93);
    const f = clamp(Math.abs(k.p[0] - x) / du, 0, 1), zk = z + (tz - z) * f, off = Math.abs(zk - (k.p[2] + k.v[2] * 0.15)) * Math.min(1, du / D + 0.15), tk = T * f, cover = 0.75 + Math.max(0, tk - 0.36) * 5.6 + (ty > 1.5 ? -0.2 : 0);
    const save = Math.abs(k.p[0] - gx) > 14 || k.stun > 0.3 ? 0.05 : clamp(0.58 + (cover - off) * 0.5, 0.12, 0.95), hit = clamp(1.12 - D * (ty > 1.5 ? 0.034 : 0.024), 0.2, 0.97), free = open(s, me.team, x, z, gx, tz);
    const p = 0.85 * (1 - save) * hit * free * (0.35 + 0.65 * du / D); if (p > out.p) { out.p = p; out.y = ty; out.z = tz; }
  }
  return out.p;
}
export const inMouth = (z: number, y: number, m: number) => Math.abs(z) < GOAL_HALF_W + m && y < 2.5 + m;
