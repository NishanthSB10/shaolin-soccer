/** OWNER: AI. Football brains. A team plan (who goes for the ball, who covers, supports, runs), one mind per bot (decides ~8 times a second,
 *  turns its head and moves every tick at human rates), and a goalkeeper (botsKeeper.ts). Runs only where the authority runs.
 *  Team-mates of a human play for the human: they find him, leave him the ball, run ahead of him and celebrate with him. */
import { CHARS } from '../chars';
import { DT, HALF_L, HALF_W, NUM_PLAYERS } from '../constants';
import type { Difficulty, MatchState, PlayerInput, PlayerState, Team } from '../types';
import { BTN } from '../types';
import { passSpeed, passTarget, rollTime } from './aim';
import { BallView, Do, LEVELS, Mind, STEP, TeamPlan, clamp, dirOf, dist, lane, planShot, space, worth, wrap, type Level, type ShotPlan } from './botsCore';
import { keeperThink } from './botsKeeper';

const isLive = (s: MatchState) => s.phase === 'play' || s.phase === 'golden';
const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
export const RISK = { pass: 0.35, lob: 0.35, run: 0.2 };
export const SHOOT = { w: 1.6, b: 0.11, min: 0.06 };
const shot: ShotPlan = { y: 0, z: 0, p: 0 };

export class BotBrain {
  readonly minds: Mind[] = Array.from({ length: NUM_PLAYERS }, () => new Mind());
  readonly plans = [new TeamPlan(), new TeamPlan()];
  readonly ball = new BallView();
  readonly lv: [Level, Level];
  private rs: number; private lastTick = -9; private lastKick = -999; private lastV = 0; private passer = -1; private passerT = 0;
  /** levels: per-team override (tests) */
  constructor(public seed: number, public difficulty: Difficulty, levels?: [Difficulty, Difficulty]) { this.rs = (seed ^ 0x9e3779b9) | 0; const d = levels ?? [difficulty, difficulty]; this.lv = [LEVELS[d[0]], LEVELS[d[1]]]; }

  rnd(): number { this.rs = (this.rs + 0x6d2b79f5) | 0; let t = this.rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  gauss(): number { return this.rnd() + this.rnd() + this.rnd() - 1.5; }

  /** Fill out[id] for every id in ids. Called every tick. */
  think(s: MatchState, ids: number[], out: (PlayerInput | undefined)[]): void {
    const t = s.tick, b = s.ball, dt = DT * s.slow;
    if (t < this.lastTick || t > this.lastTick + 60) for (const m of this.minds) { m.nextT = 0; m.act = Do.None; m.episode = -1; }
    this.lastTick = t;
    const sp = Math.abs(b.v[0]) + Math.abs(b.v[2]), struck = b.owner < 0 && sp > this.lastV + 5; if (struck) this.lastKick = t; this.lastV = sp;
    if (t % 3 === 0 || struck) this.ball.update(s);
    if (b.owner !== this.carrier) { if (b.owner >= 0 && t - this.lost > 20 || b.owner >= 0 && this.carrier >= 0) this.since = t; if (b.owner < 0) this.lost = t; this.carrier = b.owner; }
    if (t % 6 === 0) this.plan(s, 0); else if (t % 6 === 3) this.plan(s, 1);
    if (b.passTo >= 0 && b.lastTouch >= 0) { this.passer = b.lastTouch; this.passerT = t; }
    for (let k = 0; k < ids.length; k++) {
      const p = s.players[ids[k]], m = this.minds[p.id], L = this.lv[p.team];
      if (m.lastTick !== t - 1) { m.yaw = p.yaw; m.pitch = p.pitch; m.yawV = m.pitchV = 0; m.sx = m.sz = 0; m.act = Do.None; m.nextT = 0; m.lx = p.p[0] + Math.sin(p.yaw) * 8; m.lz = p.p[2] + Math.cos(p.yaw) * 8; m.gx = p.p[0]; m.gz = p.p[2]; }
      m.lastTick = t; m.inp.btn = 0; m.inp.curl = 0; m.inp.seq = t + 1;
      this.timers(m, dt);
      if (!isLive(s)) this.pause(s, p, m);
      else { this.notice(s, p, m, L); if (p.slot === 0) keeperThink(this, s, p, m, L, dt); else this.outfield(s, p, m, L, dt); }
      this.body(s, p, m, L, dt); out[p.id] = m.inp;
    }
  }
  private timers(m: Mind, dt: number): void { m.nextT -= dt; m.blind -= dt; m.actT += dt; m.dodgeT -= dt; m.slideT -= dt; m.tackleT -= dt; m.guardT -= dt; m.strikeT -= dt; m.glance -= dt; m.glanceT -= dt; m.party -= dt; m.relT -= dt; }
  /** New situation (ball changed hands, pass, shot)? It takes a moment to sink in. */
  private notice(s: MatchState, p: PlayerState, m: Mind, L: Level): void {
    const b = s.ball, e = (b.owner + 1) * 16 + (b.passTo + 1) + (b.power !== 'none' ? 512 : 0); if (e === m.episode) return;
    m.episode = e; const mine = b.owner === p.id || b.passTo === p.id; m.blind = L.react * (mine ? 0.35 : 0.7 + 0.6 * this.rnd()); m.nextT = Math.min(m.nextT, m.blind);
    if (b.owner >= 0 && s.players[b.owner].team !== p.team) m.guard = this.rnd() < L.guard;
    if (b.owner === p.id) { m.since = 0; m.act = Do.None; m.banned = -1; }
  }

  // ================================================================ team
  private plan(s: MatchState, team: Team): void {
    const P = this.plans[team], b = s.ball, v = this.ball, base = team * 5, d = dirOf(team), job = P.job; P.humans = 0;
    for (let i = base; i < base + 5; i++) if (!s.players[i].bot) P.humans++;
    let usE = 9, themE = 9; for (let i = 0; i < NUM_PLAYERS; i++) if ((i < 5 ? 0 : 1) === team) usE = Math.min(usE, v.eta[i]); else themE = Math.min(themE, v.eta[i]);
    const holder = b.owner >= 0 ? b.owner : b.passTo, ours = holder >= 0 ? s.players[holder].team === team : usE < themE + (P.attack ? 0.15 : -0.15);
    P.loose = holder < 0; if (ours !== P.attack) { P.attack = ours; P.since = s.tick; }
    // --- who goes for the ball
    let best = -1, bc = 99; const own = b.owner >= 0 && s.players[b.owner].team === team;
    if (own) best = b.owner; else if (b.passTo >= 0 && s.players[b.passTo].team === team && v.eta[b.passTo] < 3.2) best = b.passTo;
    else {
      const carrier = b.owner >= 0 ? s.players[b.owner] : undefined;
      for (let i = base + 1; i < base + 5; i++) {
        const p = s.players[i]; if (p.stun > 0.5) continue; let c = v.eta[i];
        if (carrier) { const cx = carrier.p[0] - d * 1.2 + carrier.v[0] * 0.3, cz = carrier.p[2] + carrier.v[2] * 0.3; c = dist(p.p[0], p.p[2], cx, cz) / 7 + (d * (p.p[0] - carrier.p[0]) > 0.5 ? 0.45 : 0); }
        if (!p.bot) { // the human comes first, unless he is clearly not interested
          const dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2], l = Math.sqrt(dx * dx + dz * dz) || 1, going = (p.v[0] * dx + p.v[2] * dz) / l;
          P.idleHuman = l < 2.5 || going > 1.2 ? 0 : P.idleHuman + 1; if (P.idleHuman > 7) c += 2; else c -= carrier ? 0.35 : 0.5;
        }
        if (i === P.chaser) c -= 0.28; if (c < bc) { bc = c; best = i; }
      }
    }
    P.chaser = best;
    // --- the other three share the jobs of the moment
    let n = 0; for (let i = base; i < base + 5; i++) { job[i] = -1; if (i > base && i !== best && n < 3) free[n++] = i; }
    if (n < 3) return;
    if (P.attack || P.loose) for (let j = 0; j < 3; j++) { this.spot(s, team, j, best); cx[j] = SX; cz[j] = SZ; code[j] = j; }
    else {
      const bx = b.p[0], bz = b.p[2], gx = -d * HALF_L, gl = dist(bx, bz, gx, 0) || 1, k = Math.min(0.55, 5.5 / gl); cx[0] = bx + (gx - bx) * k; cz[0] = bz - bz * k; code[0] = 0;
      let m1 = -1, m2 = -1, d1 = -9, d2 = -9; // the two men who would hurt most
      for (let i = 0; i < 4; i++) { const o = s.players[(team ? 0 : 5) + 1 + i]; if (o.id === b.owner || (b.owner < 0 && o.id === b.passTo)) continue; const g = worth(-d * o.p[0], o.p[2]) - 0.003 * dist(o.p[0], o.p[2], bx, bz); if (g > d1) { m2 = m1; d2 = d1; m1 = o.id; d1 = g; } else if (g > d2) { m2 = o.id; d2 = g; } }
      for (let j = 1; j < 3; j++) { const o = s.players[j === 1 ? m1 : m2]; if (!o) { cx[j] = cx[0]; cz[j] = cz[0]; code[j] = 0; continue; } cx[j] = o.p[0] - d * 1.6; cz[j] = o.p[2]; code[j] = 3 + o.id; }
    }
    let bp = PERMS[0], bs = 1e9;
    for (const q of PERMS) {
      let c = 0; for (let k = 0; k < 3; k++) { const p = s.players[free[k]], j = q[k], D = dist(p.p[0], p.p[2], cx[j], cz[j]); c += (p.bot ? D : D * 3) + (P.prev[p.id] === code[j] ? -3 : 0) + (P.attack && j === 0 && p.slot > 2 ? 4 : 0) + (P.attack && j === 2 && p.slot < 3 ? 3 : 0); }
      if (c < bs) { bs = c; bp = q; }
    }
    for (let k = 0; k < 3; k++) { job[free[k]] = code[bp[k]]; P.prev[free[k]] = code[bp[k]]; }
  }
  /** Where an attack wants its safety man (0), near support (1) and runner (2), into SX / SZ. */
  private spot(s: MatchState, team: Team, j: number, carrier: number): void {
    const d = dirOf(team), c = carrier >= 0 ? s.players[carrier] : undefined, b = s.ball, bu = d * (c ? c.p[0] : b.p[0]), bw = c ? c.p[2] : b.p[2], T = this.plans[team], side = bw > 6 ? -1 : bw < -6 ? 1 : T.side; T.side = side; let u: number, w: number;
    if (j === 0) { u = clamp(bu - 11, -23, 8); w = bw * 0.35 + side * 2; }
    else if (T.loose) { u = clamp(bu + (T.attack ? 4 : -4), -22, 24); w = clamp(bw * 0.5 + (j === 1 ? side : -side) * 12, -17, 17); }
    else if (j === 1) { u = clamp(bu + (bu > 14 ? -4 : 6), -18, 25); w = bu > 14 ? bw * 0.2 : clamp(bw + side * 13, -18.5, 18.5); }
    else { let last = -99; for (let i = 1; i < 5; i++) last = Math.max(last, d * s.players[(team ? 0 : 5) + i].p[0]); u = clamp(Math.max(bu + 14, last - 1), -6, 28.5); w = bu > 16 ? side * 3.5 : clamp(bw * -0.2 + side * 11, -16, 16); }
    SX = u * d; SZ = w;
  }

  // ================================================================ outfield
  private outfield(s: MatchState, p: PlayerState, m: Mind, L: Level, dt: number): void {
    const b = s.ball, P = this.plans[p.team], d = dirOf(p.team), has = b.owner === p.id; m.still = false;
    if (p.act === 'powerup' || (p.act === 'power' && p.actVar === 0)) { this.windup(s, p, m, L); return; }
    if (p.stun > 0 || p.act === 'knockdown') { m.act = Do.None; this.watch(s, m); return; }
    if (this.dodge(s, p, m, L, has)) return;
    if (has) { m.since += dt; this.onBall(s, p, m, L, dt); return; }
    if (m.act !== Do.None && (p.act === 'move' || p.act === 'trap')) m.act = Do.None;
    if (this.aerial(s, p, m, L)) return;
    if (P.chaser === p.id && m.blind <= 0) this.hunt(s, p, m, L, dt, d);
    else if (m.nextT <= 0) { m.nextT = 0.13 + 0.05 * this.rnd(); if (P.attack || P.loose) this.support(s, p, m, L, P, d); else this.defend(s, p, m, L, P, d); }
    if (P.chaser !== p.id) { this.watch(s, m); if (P.attack && b.owner >= 0 && p.call <= 0 && m.nextT > 0.12 && this.rnd() < 0.004) this.maybeCall(s, p, m, d); }
    this.guardPower(s, p, m, d);
  }
  /** Eyes on the ball, with the odd look over the shoulder. */
  watch(s: MatchState, m: Mind): void {
    const b = s.ball; if (m.glance <= 0) { m.glance = 2.5 + 3.5 * this.rnd(); m.glanceT = 0.35 + 0.25 * this.rnd(); }
    if (m.glanceT > 0) { m.lx = m.gx; m.lz = m.gz; m.ly = 1.2; } else { m.lx = b.p[0]; m.ly = Math.min(b.p[1], 6) * 0.8 + 0.3; m.lz = b.p[2]; }
  }
  private maybeCall(s: MatchState, p: PlayerState, m: Mind, d: number): void { if (space(s, p.team, p.p[0], p.p[2]) > 4 && d * p.p[0] > d * s.ball.p[0] + 3 && s.players[s.ball.owner].team === p.team) m.inp.btn |= BTN.PASS; }

  // ---------------------------------------------------------------- without the ball, our team has it
  private support(s: MatchState, p: PlayerState, m: Mind, L: Level, P: TeamPlan, d: number): void {
    const b = s.ball, j = P.job[p.id] < 0 ? 0 : P.job[p.id], c = P.chaser >= 0 ? s.players[P.chaser] : undefined; this.spot(s, p.team, j, P.chaser);
    const human = !!c && !c.bot, sx0 = SX, sz0 = SZ; let best = -99, X = m.spotX, Z = m.spotZ;
    for (let k = 0; k < 7; k++) {
      let x: number, z: number;
      if (k === 0) { x = m.spotX; z = m.spotZ; } else if (k === 1) { x = sx0; z = sz0; } else { const a = k * 1.2566 + (s.tick & 63) * 0.1, r = 3 + (k & 1) * 2.5; x = sx0 + Math.cos(a) * r; z = sz0 + Math.sin(a) * r; }
      x = clamp(x, -HALF_L + 3, HALF_L - 3.5); z = clamp(z, -HALF_W + 2.5, HALF_W - 2.5);
      const D = dist(x, z, b.p[0], b.p[2]); let q = 1.1 * lane(s, p.team, b.p[0], b.p[2], x, z, passSpeed(D)) + 0.13 * Math.min(6, space(s, p.team, x, z, 0.3)) + 4 * worth(d * x, z) - 0.09 * dist(x, z, sx0, sz0) - 0.012 * dist(x, z, p.p[0], p.p[2]);
      if (D < 7.5) q -= (7.5 - D) * 0.3; for (let i = p.team * 5 + 1; i < p.team * 5 + 5; i++) if (i !== p.id) { const o = s.players[i], e = o.bot && i !== P.chaser ? dist(x, z, this.minds[i].spotX, this.minds[i].spotZ) : dist(x, z, o.p[0], o.p[2]); if (e < 9) q -= (9 - e) * 0.13; }
      if (k === 0) q += 0.3; if (q > best) { best = q; X = x; Z = z; }
    }
    m.spotX = X; m.spotZ = Z; const D = dist(X, Z, p.p[0], p.p[2]), u = d * p.p[0]; let hurry = D > 9 ? 0.9 : D > 4 ? 0.55 : 0.25;
    // the run behind: when the man on the ball can look up, go past the last defender so that the pass meets him in stride
    if (j === 2 && c && b.owner === c.id && u > -14) {
      let last = -99; for (let i = 1; i < 5; i++) { const o = s.players[(p.team ? 0 : 5) + i]; last = Math.max(last, d * o.p[0]); }
      if (m.party <= 0) { m.party = 1.8 + 1.4 * this.rnd(); m.held = this.rnd() < (human ? 0.95 : 0.85) * (0.4 + 0.6 * L.pace) ? 1 : 0; }
      if (m.held && u < 25 && m.party > 0.5) { X = d * Math.min(29, Math.max(last + 5, u + 7)); Z = clamp(p.p[2] * 0.75 + (p.p[2] > b.p[2] ? 1 : -1) * 1.5, -14, 14); hurry = 1; }
    }
    // just played it to someone? keep going: the wall pass
    if (this.passer === p.id && s.tick - this.passerT < 70 && u > -10 && c && c.id !== p.id && worth(u, p.p[2]) < 0.24) { X = p.p[0] + d * 8; Z = p.p[2] * 0.85; X = clamp(X, -29, 29); hurry = 1; }
    this.go(m, X, Z, hurry, j === 0 ? 1.5 : 1);
  }

  // ---------------------------------------------------------------- without the ball, they have it
  private defend(s: MatchState, p: PlayerState, m: Mind, L: Level, P: TeamPlan, d: number): void {
    const b = s.ball, gx = -d * HALF_L, j = P.job[p.id]; let x: number, z: number, hurry = 0.6;
    if (j >= 3) {
      const o = s.players[j - 3], ox = o.p[0] + o.v[0] * 0.35, oz = o.p[2] + o.v[2] * 0.35, gl = dist(ox, oz, gx, 0) || 1, danger = worth(-d * ox, oz), near = clamp(3.9 - danger * 11 - L.aggr, 0.9, 3.4);
      x = ox + (gx - ox) / gl * near; z = oz - oz / gl * near; const bl = dist(ox, oz, b.p[0], b.p[2]) || 1, k = clamp(bl * 0.09, 0, 1.6); x += (b.p[0] - ox) / bl * k; z += (b.p[2] - oz) / bl * k;
      if (-d * o.p[0] < 2) { x = Math.abs(x) > 0 ? x - d * 3 : x; }  // he is far from our goal: stay compact
    } else { const bx = b.p[0], bz = b.p[2], gl = dist(bx, bz, gx, 0) || 1, k = clamp(6.5 / gl, 0, 0.6); x = bx + (gx - bx) * k; z = bz - bz * k; }
    const D = dist(x, z, p.p[0], p.p[2]), beaten = d * p.p[0] > d * b.p[0] + 1; if (D > 8 || (beaten && D > 3.5)) hurry = 1; else if (D < 2) hurry = 0.3;
    m.spotX = x; m.spotZ = z; this.go(m, x, z, hurry, 0.8);
  }

  // ---------------------------------------------------------------- going for the ball
  private hunt(s: MatchState, p: PlayerState, m: Mind, L: Level, _dt: number, d: number): void {
    const b = s.ball, v = this.ball, o = b.owner >= 0 ? s.players[b.owner] : undefined; m.lx = b.p[0]; m.lz = b.p[2]; m.ly = Math.min(b.p[1], 5);
    if (!o || o.team === p.team) { // loose, or on its way to us
      const i = v.at[p.id], eta = v.eta[p.id], x = v.x[i], z = v.z[i], slow = b.passTo === p.id && dist(x, z, p.p[0], p.p[2]) < 0.8; let foe = 9; for (let k = 0; k < 5; k++) foe = Math.min(foe, v.eta[(p.team ? 0 : 5) + k]);
      this.go(m, x, z, slow ? 0.2 : foe < eta + 0.8 || eta > 0.9 ? 1 : 0.6, 0.12); this.firstTime(s, p, m, L, eta, i); return;
    }
    // press: arrive goal side, slow down, stand him up, then go in when the ball is there to be won
    const D = dist(p.p[0], p.p[2], o.p[0], o.p[2]), bd = dist(p.p[0], p.p[2], b.p[0], b.p[2]), gx = -d * HALF_L, gl = dist(o.p[0], o.p[2], gx, 0) || 1, danger = worth(-d * o.p[0], o.p[2]);
    const lead = clamp(D * 0.11, 0, 0.9), ox = o.p[0] + o.v[0] * lead, oz = o.p[2] + o.v[2] * lead, mercy = this.mercy(o, L), hold = clamp(2.3 - L.aggr * 1.1 - danger * 4 + (1 - mercy) * 0.9, 0.35 + (1 - mercy) * 0.8, 2.6); // easy bots keep their distance
    this.go(m, ox + (gx - ox) / gl * hold, oz - oz / gl * hold, D > 4 || (o.v[0] * -d > 5.5) ? 1 : D > 2.4 ? 0.7 : 0.5, 0.25);
    if (mercy < 1 && s.tick - this.since < 60 * (1.5 - 1.2 * L.aggr)) return;
    if (m.tackleT <= 0 && p.skillCd <= 0 && p.grounded && b.p[1] < 0.8 && o.immune <= 0 && o.act !== 'hold' && o.act !== 'catch') {
      const t = 0.16, bx = b.p[0] + b.v[0] * t, bz = b.p[2] + b.v[2] * t, dx = bx - p.p[0], dz = bz - p.p[2], l = Math.sqrt(dx * dx + dz * dz), rel = Math.abs(wrap(Math.atan2(dx, dz) - p.yaw)), run = Math.sqrt(p.v[0] * p.v[0] + p.v[2] * p.v[2]);
      if (l < 1.75 && rel < 0.6) { m.tackleT = (0.5 + (1 - L.aggr) * 1.1 + 0.5 * this.rnd()) / Math.sqrt(mercy); if (this.rnd() < (0.3 + 0.5 * L.aggr) * (0.4 + 0.6 * mercy) + danger) { m.inp.btn |= BTN.TACKLE; this.poke = p.id; } }
      else if (m.slideT <= 0 && run > 6 && m.sprint && bd > 1.9 && l < 3.1 && rel < 0.35) { m.slideT = 4 + 5 * this.rnd(); if (this.rnd() < (0.1 + 0.35 * L.aggr) * mercy + danger) m.inp.btn |= BTN.TACKLE | BTN.SPRINT; }
    }
  }
  private poke = -1; private carrier = -1; private since = 0; private lost = -99;
  /** Bots give a person room to play, except on Hard: a moment to turn after winning the ball, fewer and rarer tackles, more distance. 1 = no mercy. */
  private mercy(o: PlayerState, L: Level): number { return o.bot || L.aggr > 0.9 ? 1 : 0.2 + 0.4 * L.aggr; }

  /** A ball arriving in shooting range: hold SHOOT early and hit it first time. */
  private firstTime(s: MatchState, p: PlayerState, m: Mind, L: Level, eta: number, i: number): void {
    const v = this.ball, d = dirOf(p.team), u = d * v.x[i]; if (eta > 0.75 || u < 14 || v.y[i] > 1.3) return;
    if (m.strikeT <= 0 && eta > 0.12 && eta < 0.6) { planShot(s, p, v.x[i], v.z[i], 27, shot); m.strikeT = 0.8; m.held = shot.p > 0.2 + 0.25 * this.rnd() ? 2 : 0; if (m.held === 2) { m.ax = d * HALF_L; m.ay = shot.y; m.az = shot.z; this.fuzz(m, L); } }
    if (m.held !== 2 || m.strikeT <= 0) return; m.lx = m.ax; m.ly = m.ay; m.lz = m.az; if (eta > 0.16) m.inp.btn |= BTN.SHOOT; // released just before it arrives, the sim buffers the strike
  }

  /** High balls: volleys, headers, bicycle kicks, defensive clearances. */
  private aerial(s: MatchState, p: PlayerState, m: Mind, L: Level): boolean {
    const b = s.ball, d = dirOf(p.team); if (b.owner >= 0 || b.power !== 'none' || p.act === 'bicycle' || p.act === 'header' || p.act === 'volley') return false;
    if (m.held === 3 && m.relT > 0) { m.lx = m.ax; m.ly = m.ay; m.lz = m.az; m.inp.btn |= BTN.SHOOT; if (m.curl > 1 && m.relT < 0.34) m.inp.btn |= BTN.JUMP; this.go(m, this.ball.x[m.want | 0], this.ball.z[m.want | 0], 0.6, 0.05); return true; }
    if (m.held === 3) m.held = 0;
    if (b.p[1] < 0.9 && b.v[1] < 3) return false; if (m.strikeT > 0 || b.lastTouch === p.id || m.blind > 0) return false;
    const v = this.ball; for (let i = 3; i < 13; i++) {
      const h = v.y[i], t = i * STEP; if (h < 0.7 || h > 2.7) continue; const D = dist(v.x[i], v.z[i], p.p[0] + p.v[0] * t * 0.6, p.p[2] + p.v[2] * t * 0.6); if (D > 0.5 + t * 3.5) continue;
      m.strikeT = 0.9; const u = d * v.x[i], shoot = u > 15, clear = u < -14 && space(s, p.team, v.x[i], v.z[i]) < 5; if (!shoot && !clear) return false; if (b.passTo >= 0 && s.players[b.passTo].team === p.team && b.passTo !== p.id && this.plans[p.team].chaser !== p.id) return false;
      const gx = d * HALF_L, away = Math.sin(p.yaw) * d < -0.2, flair = shoot && h > 1.1 && u > 17 && (away || this.rnd() < 0.3 + 0.3 * CHARS[p.char].agility);
      if (shoot) { planShot(s, p, v.x[i], v.z[i], 22, shot); m.ax = gx; m.ay = shot.p > 0 ? shot.y : 1; m.az = shot.p > 0 ? shot.z : 0; } else { m.ax = d * 10; m.ay = 9; m.az = b.p[2] > 0 ? 14 : -14; }
      this.fuzz(m, L); m.held = 3; m.relT = t + 0.12; m.want = i; m.curl = flair && t > 0.2 ? 2 : h > 2.25 ? 1.5 : 0; if (flair) { m.ax = v.x[i] - d * 9; m.ay = 3; m.az = v.z[i]; } return true;   // bicycle: back to goal, eyes on the ball
    }
    return false;
  }

  // ================================================================ on the ball
  private onBall(s: MatchState, p: PlayerState, m: Mind, L: Level, dt: number): void {
    const d = dirOf(p.team), P = this.plans[p.team], b = s.ball, press = space(s, p.team, p.p[0], p.p[2]);
    m.held = 0; if (p.act === 'kick' || p.act === 'pass' || p.act === 'lob' || p.act === 'volley' || p.act === 'header' || p.act === 'bicycle') { m.inp.curl = m.curl; m.inp.btn = 0; return; }
    if (m.act === Do.Shoot) { this.doShoot(s, p, m, L); return; }
    if (m.act === Do.Pass || m.act === Do.Lob) { this.doPass(s, p, m); return; }
    if (m.act === Do.Clear) { m.lx = m.ax; m.ly = 7; m.lz = m.az; if (this.facing(p, m, 0.35) || m.actT > 0.4) { m.inp.btn |= m.pressed ? 0 : BTN.LOB; m.pressed = true; } if (m.actT > 0.8) m.act = Do.None; this.go(m, p.p[0] + d * 3, p.p[2], 0.6, 0.2); return; }
    if (m.nextT <= 0 && m.blind <= 0) { m.nextT = 0.12 + 0.05 * this.rnd(); this.choose(s, p, m, L, P, d, press); }
    if (m.act === Do.Power) { m.inp.btn |= BTN.POWER; m.lx = d * HALF_L; m.ly = 1; m.lz = m.az; if (m.actT > 0.4) m.act = Do.None; return; }
    // dribble: run at m.heading, eyes ahead
    const hx = Math.sin(m.heading), hz = Math.cos(m.heading), fast = press > 3.2 || d * hx > 0.7 && this.ahead(s, p, hx, hz) > 5; m.lx = p.p[0] + hx * 9; m.lz = p.p[2] + hz * 9; m.ly = 0.9;
    this.go(m, p.p[0] + hx * 4, p.p[2] + hz * 4, fast ? 1 : 0.6, 0.1);
  }
  private ahead(s: MatchState, p: PlayerState, hx: number, hz: number): number { let m = 12; const base = p.team ? 0 : 5; for (let i = base; i < base + 5; i++) { const o = s.players[i], x = o.p[0] - p.p[0], z = o.p[2] - p.p[2], a = x * hx + z * hz; if (a > 0 && Math.abs(-x * hz + z * hx) < 0.9 + a * 0.35) m = Math.min(m, a); } return m; }

  /** Shoot, pass, carry it, hoof it: whatever is worth most right now. */
  private choose(s: MatchState, p: PlayerState, m: Mind, L: Level, P: TeamPlan, d: number, press: number): void {
    const u = d * p.p[0], w = p.p[2], def = CHARS[p.char], hero = P.humans > 0, fuzz = () => 1 + L.noise * this.gauss() * 0.8, ready = m.since > L.touch * (0.5 + 0.8 * this.rnd()) || press < 1.6; let best = 0, act = Do.Dribble, mate = -1, ax = 0, ay = 0, az = 0, want = 0.6;
    // --- run with it
    let hv = -9, hh = m.heading;
    for (let k = -4; k <= 4; k++) {
      const goal = Math.atan2(d * HALF_L - p.p[0], -p.p[2] * 0.9), a = m.act === Do.Dribble && k === 4 ? m.heading : goal + k * 0.42, x = p.p[0] + Math.sin(a) * 4.5, z = p.p[2] + Math.cos(a) * 4.5; if (Math.abs(x) > HALF_L - 1 || Math.abs(z) > HALF_W - 1) continue;
      const room = Math.min(space(s, p.team, p.p[0] + Math.sin(a) * 2.2, p.p[2] + Math.cos(a) * 2.2, 0.25) * 1.15, space(s, p.team, x, z, 0.5)), keep = clamp(0.3 + room * 0.17, 0.1, 0.97), turn = Math.abs(wrap(a - p.yaw));
      const val = keep * worth(d * x, z) - (1 - keep) * worth(-u, w) * RISK.run - turn * 0.006 + 0.02 * Math.sin(a) * d + (k === 4 && m.act === Do.Dribble ? 0.012 : 0); if (val > hv) { hv = val; hh = a; }
    }
    m.heading = hh; best = hv * fuzz() * (m.since > 2.6 ? Math.max(0.45, 1.25 - m.since * 0.1) : 1) * (hero && m.since > 1.2 ? 0.85 : 1);
    // --- shoot
    if (u > 8 && ready) {
      const sp = 20 + 9 * def.shot; planShot(s, p, p.p[0], p.p[2], sp, shot); let v = (shot.p * SHOOT.w + SHOOT.b) * fuzz(); if (hero) v *= 0.85; if (v > best && shot.p > SHOOT.min) { best = v; act = Do.Shoot; ax = d * HALF_L; ay = shot.y; az = shot.z; want = clamp(0.3 + (HALF_L - u) * 0.035, 0.35, 0.95); if (press < 1.8) want *= 0.65; }
      if (p.chi >= 100 && u > 4 && Math.abs(Math.atan2(w, HALF_L - u)) < 1.05) { const lane2 = lane(s, p.team, p.p[0], p.p[2], d * HALF_L, 0, 45, true); let pv = (0.42 * L.power + 0.1 * lane2) * (press > 2.6 ? 1 : press > 1.7 ? 0.6 : 0.2) * (hero ? 0.75 : 1); if (HALF_L - u > 27) pv *= 0.5; if (pv > best) { best = pv; act = Do.Power; az = shot.p > 0 ? shot.z * 0.9 : 0; } }
    }
    // --- pass
    if (ready) for (let i = p.team * 5; i < p.team * 5 + 5; i++) {
      if (i === p.id || i === m.banned) continue; const o = s.players[i]; if (o.stun > 0.2 || o.act === 'knockdown') continue; const D0 = dist(o.p[0], o.p[2], p.p[0], p.p[2]); if (D0 < 3.5 || D0 > 38 || (i % 5 === 0 && press > 3)) continue;
      const T = Math.min(1.5, rollTime(D0, passSpeed(D0))), x = clamp(o.p[0] + o.v[0] * T, -33, 33), z = clamp(o.p[2] + o.v[2] * T, -21, 21), D = dist(x, z, p.p[0], p.p[2]), open = space(s, p.team, x, z, T * 0.6), val = worth(d * x, z), lost = worth(-d * (p.p[0] + x) / 2, (p.p[2] + z) / 2), human = !o.bot;
      let bonus = (human ? 0.02 + val * 0.45 : 0) + (o.call > 0 ? (human ? 0.12 : 0.012) : 0) + (this.passer === i && s.tick - this.passerT < 150 && !human ? -0.012 : 0); if (human && u > 4 && d * x > d * p.p[0] - 3) bonus += 0.02; if (press < 2.2) bonus += 0.012; if (i % 5 === 0) bonus -= 0.03;
      const shut = this.shut(s, p, x, z), op = clamp(0.35 + open * 0.16, 0.35, 1), g = shut * lane(s, p.team, p.p[0], p.p[2], x, z, passSpeed(D) * 0.92) * 0.97, vg = (g * val * op - (1 - g) * lost * RISK.pass + bonus * (0.3 + 0.7 * g)) * fuzz();
      if (vg > best && g > 0.3) { best = vg; act = Do.Pass; mate = i; }
      if (D > 8 && open > 2) { const cross = u > 11 && Math.abs(w) > 6 && d * x > 19, l = cross ? 0.55 * (0.6 + 0.4 * shut) : clamp(0.5 - D * 0.008 + def.control * 0.08, 0.2, 0.5) * (open > 4 ? 1 : 0.6) * shut * shut, vl = (l * val * op * (cross ? 1.5 : 0.8) - (1 - l) * lost * RISK.lob + bonus * 0.6) * fuzz(); if (vl > best) { best = vl; act = Do.Lob; mate = i; } }
    }
    if (act === Do.Dribble && u < -20 && press < 1.7 && m.since > 0.4) { act = Do.Clear; ax = d * 12; az = w > 0 ? 15 : -15; }
    if (act === Do.Dribble && m.since > 7) { act = u > 6 ? Do.Shoot : Do.Clear; ax = act === Do.Shoot ? d * HALF_L : d * 14; ay = 0.5; az = act === Do.Shoot ? 0 : w > 0 ? -8 : 8; want = 0.7; }
    if (act !== m.act) m.actT = 0; m.act = act; if (act === Do.Dribble) return;
    m.pressed = false; m.mate = mate; m.ax = ax; m.ay = ay; m.az = az; m.want = want; if (act === Do.Shoot || act === Do.Power) { this.fuzz(m, L); m.curl = this.bend(s, p, m, d); }
  }
  /** Is somebody standing right in front of the kick? 1 free .. 0.25 shut */
  private shut(s: MatchState, p: PlayerState, x: number, z: number): number {
    const dx = x - p.p[0], dz = z - p.p[2], l = Math.sqrt(dx * dx + dz * dz) || 1, base = p.team ? 0 : 5; let k = 1;
    for (let i = base; i < base + 5; i++) { const o = s.players[i], rx = o.p[0] - p.p[0], rz = o.p[2] - p.p[2], a = (rx * dx + rz * dz) / l; if (a > 0 && a < 3.2 && Math.abs(rz * dx - rx * dz) / l < 0.45 + a * 0.22) k = 0.25; }
    return k;
  }
  /** Human aiming error, once per strike. */
  private fuzz(m: Mind, L: Level): void { m.errY = this.gauss() * L.aim * 1.6; m.errP = this.gauss() * L.aim * 0.7; }
  /** Curl around the man in the way, else towards the far corner. */
  private bend(s: MatchState, p: PlayerState, m: Mind, d: number): number {
    const dx = m.ax - p.p[0], dz = m.az - p.p[2], L = Math.sqrt(dx * dx + dz * dz) || 1; let side = 0; const base = p.team ? 0 : 5;
    for (let i = base + 1; i < base + 5; i++) { const o = s.players[i], x = o.p[0] - p.p[0], z = o.p[2] - p.p[2], a = (x * dx + z * dz) / L, l = (-x * dz + z * dx) / L; if (a > 1 && a < L * 0.8 && Math.abs(l) < 1.3) { side = l > 0 ? -1 : 1; break; } }
    if (!side && this.rnd() < 0.55) side = m.az * d > 0 ? 1 : -1; return clamp(side * (0.5 + 0.5 * this.rnd()), -1, 1);
  }
  private facing(p: PlayerState, m: Mind, tol: number): boolean { return Math.abs(wrap(Math.atan2(m.lx - p.p[0], m.lz - p.p[2]) - p.yaw)) < tol; }

  private doShoot(s: MatchState, p: PlayerState, m: Mind, L: Level): void {
    const d = dirOf(p.team); m.lx = m.ax; m.ly = m.ay; m.lz = m.az;
    if (!m.pressed) { m.pressed = true; m.inp.btn |= BTN.SHOOT; m.actT = 0; m.relT = 0; }
    else {
      const close = space(s, p.team, p.p[0], p.p[2]) < 1.3, on = this.facing(p, m, 0.05 + L.aim) && Math.abs(m.yawV) < 1.5; if (!((p.charge >= m.want && on) || (close && p.charge > 0.3 && this.facing(p, m, 0.15)) || m.actT > 1.35)) m.inp.btn |= BTN.SHOOT;
      else if (m.actT > 1.8) { m.act = Do.None; return; }
    }
    if (m.actT > 0.25 && m.actT < 0.3 && this.rnd() < L.kread) { planShot(s, p, p.p[0], p.p[2], 27, shot); if (shot.p > 0.1) { m.ay = shot.y; m.az = shot.z; } } // last look at the keeper
    m.inp.curl = m.curl; const l = dist(m.ax, m.az, p.p[0], p.p[2]) || 1; this.go(m, p.p[0] + (m.ax - p.p[0]) / l * 3, p.p[2] + (m.az - p.p[2]) / l * 3, 0.45, 0.2);
  }
  private doPass(s: MatchState, p: PlayerState, m: Mind): void {
    const o = s.players[m.mate], lob = m.act === Do.Lob; if (!o || m.actT > 0.95) { m.banned = m.mate; m.act = Do.None; m.nextT = 0; return; }
    m.lx = o.p[0] + o.v[0] * 0.15; m.lz = o.p[2] + o.v[2] * 0.15; m.ly = lob ? 2.2 : 1.1; this.go(m, p.p[0] + p.v[0], p.p[2] + p.v[2], 0.55, 0.3);
    if (m.pressed) { if (m.actT > 0.5) m.act = Do.None; return; }
    if (lob && this.shut(s, p, m.lx, m.lz) < 1) { m.banned = m.mate; m.act = Do.None; m.nextT = 0; return; }
    if (this.facing(p, m, 0.22) && passTarget(s, p.id, p.yaw, lob) === m.mate) { m.inp.btn |= lob ? BTN.LOB : BTN.PASS; m.pressed = true; m.actT = 0.2; }
    else if (m.actT > 0.55 && this.facing(p, m, 0.1)) { m.banned = m.mate; m.act = Do.None; m.nextT = 0; } // somebody else stands in the line of sight
  }
  private windup(s: MatchState, p: PlayerState, m: Mind, L: Level): void {
    const d = dirOf(p.team); if (p.act === 'powerup' && p.actT < 0.7) m.inp.btn |= BTN.POWER; if (p.actT < 0.06 || (p.actT > 0.4 && p.actT < 0.44)) { planShot(s, p, p.p[0], p.p[2], 45, shot); m.az = shot.p > 0 ? shot.z * 0.92 : 0; m.ay = shot.p > 0 ? shot.y : 1; this.fuzz(m, L); }
    m.lx = d * HALF_L; m.ly = m.ay; m.lz = m.az; m.inp.curl = m.curl; m.still = true; m.act = Do.None;
  }

  /** Sees a tackle coming: spin away from it. */
  private dodge(s: MatchState, p: PlayerState, m: Mind, L: Level, has: boolean): boolean {
    if (!has || p.skillCd > 0 || !p.grounded || m.dodgeT > 0 || p.act === 'powerup') return false; const base = p.team ? 0 : 5;
    for (let i = base; i < base + 5; i++) {
      const o = s.players[i], x = p.p[0] - o.p[0], z = p.p[2] - o.p[2], D = Math.sqrt(x * x + z * z); if (D > 3.4) continue; const lunge = o.act === 'tackle' || o.act === 'slide', close = (o.v[0] - p.v[0]) * x + (o.v[2] - p.v[2]) * z;
      if (!(lunge && D < (o.act === 'slide' ? 3.4 : 2) && o.actT < 0.3) && !(D < 1.55 && close > 3 && m.act === Do.Dribble)) continue;
      m.dodgeT = lunge ? 0.5 : 0.8; if (this.rnd() > (lunge ? L.skill : L.skill * 0.55)) return false;
      const d = dirOf(p.team), l = D || 1; let nx = -z / l, nz = x / l; const a = space(s, p.team, p.p[0] + nx * 3, p.p[2] + nz * 3) + d * nx, b = space(s, p.team, p.p[0] - nx * 3, p.p[2] - nz * 3) - d * nx; if (b > a) { nx = -nx; nz = -nz; }
      m.inp.btn |= BTN.SKILL; m.sx = nx; m.sz = nz; m.heading = Math.atan2(nx * 0.7 + d * 0.7, nz * 0.7); this.go(m, p.p[0] + nx * 3, p.p[2] + nz * 3, 0.6, 0.1); m.act = Do.Dribble; m.nextT = 0.4; return true;
    }
    return false;
  }

  /** Defensive chi, at moments that matter: once per attack at most. */
  private guardPower(s: MatchState, p: PlayerState, m: Mind, d: number): void {
    if (p.chi < 60 || m.guardT > 0 || p.act !== 'move' || !p.grounded) return; const b = s.ball, k = CHARS[p.char].power, dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2], D = Math.sqrt(dx * dx + dz * dz), see = Math.abs(wrap(Math.atan2(dx, dz) - p.yaw)) < 0.6, foe = b.owner >= 0 && s.players[b.owner].team !== p.team ? s.players[b.owner] : undefined;
    if (b.power !== 'none' && b.powerBy >= 0 && s.players[b.powerBy].team !== p.team) { // stand in the way of a chi shot
      const v = Math.sqrt(b.v[0] ** 2 + b.v[2] ** 2) || 1, t = -(dx * b.v[0] + dz * b.v[2]) / (v * v), off = Math.abs(dx * b.v[2] - dz * b.v[0]) / v; if ((k === 'quake' || k === 'palm') && t > 0.08 && t < 0.45 && off < 1 && see) { m.guardT = 2; if (this.rnd() < 0.3 + this.lv[p.team].guard) m.inp.btn |= BTN.POWER; } return;
    }
    if (!m.guard || !see || m.blind > 0) return; const danger = foe ? worth(-d * foe.p[0], foe.p[2]) : 0; let fire = false;
    if (foe && foe.immune <= 0) {
      if (danger < 0.12) return; if (this.plans[p.team].humans && s.players[this.plans[p.team].chaser]?.bot === false) return;                    // his duel, not mine
      if (k === 'dragon') fire = D > 2.5 && D < 8; else if (k === 'vortex') fire = D > 3 && D < 13; else if (k === 'comet') fire = D > 2.5 && D < 6.5; else if (k === 'palm') fire = D < 2; else if (k === 'quake') fire = D < 6 && foe.act === 'charge' && danger > 0.13; else if (k === 'cyclone') fire = false;
    } else if (k === 'cyclone' && b.owner < 0 && b.p[1] > 1.6 && D < 7 && b.passTo >= 0 && s.players[b.passTo].team !== p.team) fire = true;
    if (fire) { m.inp.btn |= BTN.POWER; m.guard = false; m.guardT = 4; }
  }

  // ================================================================ between plays
  private pause(s: MatchState, p: PlayerState, m: Mind): void {
    const b = s.ball, d = dirOf(p.team); m.act = Do.None; m.held = 0; m.still = true; m.lx = b.p[0]; m.ly = 0.9; m.lz = b.p[2];
    if (s.phase !== 'goal' && s.phase !== 'end') { if (m.glance <= 0) { m.glance = 1 + 2 * this.rnd(); m.glanceT = 0.6; m.gx = d * 15 * this.rnd(); m.gz = (this.rnd() - 0.5) * 30; } if (m.glanceT > 0) { m.lx = m.gx; m.lz = m.gz; m.ly = 1.4; } return; }
    const won = s.phase === 'goal' ? p.team !== s.kickoffTeam : s.score[p.team] > s.score[1 - p.team], hero = this.hero(s, p.team);
    if (!won) { // trudge back, look at the turf
      if (s.phaseT > 1.2 + p.slot * 0.2) { m.still = false; this.go(m, -d * (6 + p.slot * 3), p.p[2] * 0.7, 0, 1); m.lx = m.gx; m.lz = m.gz; m.ly = -1.5; } return;
    }
    m.still = false;
    if (p.id === hero) { this.go(m, d * 27, p.p[2] > 0 ? 18 : -18, 1, 1.5); m.lx = m.gx; m.lz = m.gz; m.ly = 2; if (s.phaseT > 1.5 && dist(p.p[0], p.p[2], m.gx, m.gz) < 2) { m.lx = d * HALF_L; m.lz = p.p[2] * 2; } }
    else { // pile onto the scorer
      const h = s.players[hero], a = p.slot * 1.35 + 0.4, x = h.p[0] + Math.sin(a) * 1.5, z = h.p[2] + Math.cos(a) * 1.5; if (p.slot === 0 && s.phaseT < 6) this.go(m, p.p[0], p.p[2], 0, 2); else this.go(m, x, z, 1, 0.7); m.lx = h.p[0]; m.ly = 1.6; m.lz = h.p[2];
    }
    if (m.party <= 0) { m.party = 0.9 + 1.2 * this.rnd(); m.relT = 0.12; } if (m.relT > 0 && s.phaseT > 0.5 && (p.slot === 0 || dist(p.p[0], p.p[2], m.gx, m.gz) < 2.5)) m.inp.btn |= BTN.JUMP;
  }
  private hero(s: MatchState, team: Team): number { if (s.scorer >= 0 && s.players[s.scorer].team === team) return s.scorer; for (let i = team * 5 + 1; i < team * 5 + 5; i++) if (!s.players[i].bot) return i; return team * 5 + 3; }

  // ================================================================ body: every tick, at human rates
  go(m: Mind, x: number, z: number, hurry: number, arrive: number): void { m.gx = x; m.gz = z; m.hurry = hurry; m.arrive = arrive; }

  private body(s: MatchState, p: PlayerState, m: Mind, L: Level, dt: number): void {
    const n = m.inp; let dx = m.gx - p.p[0], dz = m.gz - p.p[2]; const D = Math.sqrt(dx * dx + dz * dz); let mag = 0;
    if (!m.still && D > 1e-3) { const slack = m.sx * m.sx + m.sz * m.sz > 0.02 ? m.arrive * 0.6 : m.arrive; if (D > slack) mag = clamp(D / (m.hurry > 0.4 ? 0.9 : 1.8), 0.25, 1); dx /= D; dz /= D; }
    if (mag > 0 && !m.still) { // do not run into people who are not the target
      for (let i = 0; i < NUM_PLAYERS; i++) if (i !== p.id && i !== s.ball.owner) { const o = s.players[i], x = p.p[0] - o.p[0], z = p.p[2] - o.p[2], q = x * x + z * z; if (q < 2.2 && q > 1e-4 && -(x * dx + z * dz) > 0) { const l = Math.sqrt(q), k = (1.5 - l) * 0.9, t = -x * dz + z * dx > 0 ? 1 : -1, dx0 = dx; dx += -dz * t * k + x / l * k * 0.3; dz += dx0 * t * k + z / l * k * 0.3; } }
      const l = Math.sqrt(dx * dx + dz * dz) || 1; dx /= l; dz /= l;
    }
    const f = 1 - Math.exp(-11 * dt); m.sx += (dx * mag - m.sx) * f; m.sz += (dz * mag - m.sz) * f;
    const run = Math.sqrt(m.sx * m.sx + m.sz * m.sz), far = m.sprint ? 1.6 : 3; // latch: no stutter between jog and sprint
    m.sprint = run > 0.6 && m.hurry >= (m.sprint ? 0.5 : 0.62) && (D > far || m.hurry >= 1) && p.stamina > (m.sprint ? 0.06 : 0.3) && (m.hurry >= 1 || L.pace > 0.7 || (p.id * 7 + (s.tick >> 8)) % 10 < L.pace * 10);
    // head: a damped spring with the top speed of a wrist on a mouse
    let ty = Math.atan2(m.lx - p.p[0], m.lz - p.p[2]); const ld = dist(m.lx, m.lz, p.p[0], p.p[2]);
    if (ld < 1.2) { const mv = run > 0.3 ? Math.atan2(m.sx, m.sz) : p.yaw; ty = p.yaw + wrap(ty - p.yaw) * 0.25 + wrap(mv - p.yaw) * 0.5; } // a ball at the feet does not swing the head around
    if (m.sprint) { const mv = Math.atan2(m.sx, m.sz), o = wrap(ty - mv); if (m.act < Do.Pass && !(m.inp.btn & BTN.SHOOT)) ty = mv + clamp(o, -1.05, 1.05); else if (Math.abs(o) > 1.2) m.sprint = false; }
    const aiming = m.act >= Do.Pass || (n.btn & BTN.SHOOT) !== 0 || p.act === 'powerup'; if (aiming) ty += m.errY * (m.act === Do.Pass || m.act === Do.Lob ? 0 : 1);
    const tp = clamp(Math.atan2(m.ly - (p.p[1] + 1.66 * CHARS[p.char].height / 1.8), Math.max(ld, 1.5)) + (aiming ? m.errP : 0), -0.75, 0.7), w = L.spring * (aiming ? 1.35 : 0.8);
    let e = wrap(ty - m.yaw), a = clamp(w * w * e - 2 * w * m.yawV, -110, 110); if (Math.abs(e) < 0.006 && !aiming) a = -m.yawV * 12; m.yawV = clamp(m.yawV + a * dt, -L.turn, L.turn); m.yaw = wrap(m.yaw + m.yawV * dt);
    const w2 = w * 0.8; e = tp - m.pitch; a = clamp(w2 * w2 * e - 2 * w2 * m.pitchV, -60, 60); m.pitchV += a * dt; m.pitch = clamp(m.pitch + m.pitchV * dt, -1.2, 1.2);
    n.yaw = m.yaw; n.pitch = m.pitch; const sy = Math.sin(m.yaw), cy = Math.cos(m.yaw); if (run < 0.06) n.mx = n.mz = 0; else { n.mz = clamp(m.sx * sy + m.sz * cy, -1, 1); n.mx = clamp(m.sz * sy - m.sx * cy, -1, 1); }
    if (m.sprint) n.btn |= BTN.SPRINT;
    // a button already down must be let go before it can be pressed again
    const taps = BTN.PASS | BTN.LOB | BTN.TACKLE | BTN.SKILL; n.btn &= ~(p.prevBtn & taps); if (this.poke === p.id) { n.btn &= ~BTN.SPRINT; this.poke = -1; }
  }
}
let SX = 0, SZ = 0; const free = [0, 0, 0], cx = [0, 0, 0], cz = [0, 0, 0], code = [0, 0, 0];   // scratch, refilled on every use
