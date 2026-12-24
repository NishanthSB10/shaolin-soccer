/** Which team-mate should a person take over? Pure functions on the state: used by the client (key, auto switching) and covered by tests.
 *  Only bot-driven bodies of your own team qualify, so you can never take a friend's player. */
import { HALF_L, TEAM_SIZE } from '../constants';
import type { MatchState, PlayerState } from '../types';
import { passTarget } from './aim';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** phases in which bodies may change hands */
export const switchPhase = (s: MatchState) => s.phase === 'play' || s.phase === 'golden';
export const canTake = (s: MatchState, me: number, id: number) => id >= 0 && id < s.players.length && id !== me && me >= 0 && s.players[id].team === s.players[me].team && s.players[id].bot;

/** Seconds until p can touch the ball (rough: rolling ball slows down, runner needs a moment to get going). */
export function reachTime(s: MatchState, p: PlayerState): number {
  const b = s.ball, own = b.owner >= 0 ? s.players[b.owner] : null, vx = own ? own.v[0] : b.v[0], vz = own ? own.v[2] : b.v[2], k = own ? 0.25 : 0.55, wait = p.stun + (p.grounded ? 0.12 : 0.35);
  for (let t = 0; t <= 3; t += 0.12) {
    const g = (1 - Math.exp(-k * t)) / k, dx = b.p[0] + vx * g - p.p[0], dz = b.p[2] + vz * g - p.p[2];
    if (Math.hypot(dx, dz) - 0.9 <= 7.6 * Math.max(0, t - wait)) return t;
  }
  return 3 + Math.hypot(b.p[0] - p.p[0], b.p[2] - p.p[2]) / 8;
}
/** Lower = better placed to win the ball. Being on the wrong side of the ball costs time. */
export function defendCost(s: MatchState, p: PlayerState): number {
  const goal = p.team ? HALF_L : -HALF_L, b = s.ball, behind = Math.abs(p.p[0] - goal) < Math.abs(b.p[0] - goal) + 0.5;
  return reachTime(s, p) + (behind ? 0 : 0.45);
}
export const teamHasBall = (s: MatchState, team: number) => s.ball.owner >= 0 && s.players[s.ball.owner].team === team;

/** The team-mate a quick tap gives you. `skip` is a bit mask of bodies visited just now, so that a second tap moves on. -1 = nobody. */
export function bestSwitch(s: MatchState, me: number, yaw: number, skip = 0): number {
  if (me < 0) return -1; const m = s.players[me], base = m.team * TEAM_SIZE, b = s.ball, attack = teamHasBall(s, m.team);
  if (attack && b.owner !== me && canTake(s, me, b.owner) && !(skip >> b.owner & 1)) return b.owner;
  let best = -1, bc = 1e9;
  for (let i = base + 1; i < base + TEAM_SIZE; i++) {                                    // the keeper only by looking at him
    if (!canTake(s, me, i) || skip >> i & 1) continue; const p = s.players[i];
    const c = attack ? Math.abs(wrap(Math.atan2(p.p[0] - m.p[0], p.p[2] - m.p[2]) - yaw)) + Math.hypot(p.p[0] - m.p[0], p.p[2] - m.p[2]) * 0.02 : defendCost(s, p);
    if (c < bc) { bc = c; best = i; }
  }
  return best < 0 && skip ? bestSwitch(s, me, yaw, 0) : best;
}
/** The team-mate you look at (hold the key), keeper included. */
export function lookSwitch(s: MatchState, me: number, yaw: number): number {
  if (me < 0) return -1; const m = s.players[me], base = m.team * TEAM_SIZE; let best = -1, bc = 1e9;
  for (let i = base; i < base + TEAM_SIZE; i++) if (canTake(s, me, i)) { const p = s.players[i], c = Math.abs(wrap(Math.atan2(p.p[0] - m.p[0], p.p[2] - m.p[2]) - yaw)) + Math.hypot(p.p[0] - m.p[0], p.p[2] - m.p[2]) * 0.003; if (c < bc) { bc = c; best = i; } }
  return best;
}
/** Who receives the pass that `who` just played? -1 = nobody you may take. */
export function receiver(s: MatchState, who: number, lob: boolean): number { const t = passTarget(s, who, s.players[who].actDir, lob); return canTake(s, who, t) ? t : -1; }

export type AutoSwitch = 'off' | 'assist' | 'full';
/** Decides when to change bodies on its own. Feed it every frame; it answers with a body to take or -1. Never during your own shot, tackle, jump or power. */
export class AutoSwitcher {
  private rest = 0; private pass = -1; private passT = 0; private lead = 0; private cand = -1;
  reset() { this.rest = 0.6; this.pass = -1; this.lead = 0; this.cand = -1; }
  /** call after any change of body */
  switched(auto: boolean) { this.rest = auto ? 0.9 : 1.4; this.pass = -1; this.lead = 0; this.cand = -1; }
  passed(s: MatchState, who: number, lob: boolean) { this.pass = receiver(s, who, lob); this.passT = 0; }
  update(s: MatchState, me: number, mode: AutoSwitch, dt: number, busy: boolean): number {
    this.rest = Math.max(0, this.rest - dt); if (me < 0 || mode === 'off' || !switchPhase(s)) { this.pass = -1; return -1; }
    const b = s.ball, team = s.players[me].team;
    if (this.pass >= 0) {                                                                // follow your own pass, once you have seen it leave
      this.passT += dt; const lost = b.owner === me || (b.owner >= 0 && s.players[b.owner].team !== team) || this.passT > 2.5 || !canTake(s, me, this.pass);
      if (lost) this.pass = -1; else if (b.owner >= 0 && b.owner !== this.pass) this.pass = canTake(s, me, b.owner) ? b.owner : -1;
      else if (this.passT > 0.16 && !busy) return this.pass;
      return -1;
    }
    if (mode !== 'full' || busy || b.owner === me) { this.lead = 0; return -1; }
    if (teamHasBall(s, team)) {                                                          // whoever of yours has the ball
      if (b.owner % TEAM_SIZE === 0 || !canTake(s, me, b.owner)) return -1; this.lead += dt; return this.lead > 0.08 && this.rest < 0.6 ? b.owner : -1;
    }
    const c = bestSwitch(s, me, 0); if (c < 0) return -1;
    if (defendCost(s, s.players[c]) < defendCost(s, s.players[me]) * 0.75 - 0.25) { if (c !== this.cand) { this.cand = c; this.lead = 0; } this.lead += dt; } else this.lead = 0;
    return this.lead > 0.25 && this.rest <= 0 ? c : -1;
  }
}
