/** OWNER: SIM. Placeholder so everyone can run the game on day one. Keep the public API (constructor, step, state, snapshot, restore). */
import { DT, HALF_L, HALF_W, GOAL_HALF_W, GOAL_H, BALL_R, GRAVITY, NUM_PLAYERS, TEAM_SIZE } from '../constants';
import type { MatchSetup, MatchState, PlayerInput, PlayerState, SimEvent, Team } from '../types';
import { BTN } from '../types';

export const idleInput = (): PlayerInput => ({ seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0, curl: 0 });
export const cloneState = (s: MatchState): MatchState => structuredClone(s);

export class Match {
  state: MatchState;
  constructor(public setup: MatchSetup) {
    const players: PlayerState[] = setup.slots.map((s, id) => {
      const team = (id < TEAM_SIZE ? 0 : 1) as Team, slot = id % TEAM_SIZE, dir = team ? -1 : 1;
      const x = [-HALF_L + 1.5, -18, -18, -7, -7][slot] * dir, z = [0, -8, 8, -9, 9][slot];
      return { id, team, slot, char: s.char, bot: s.bot, p: [x, 0, z], v: [0, 0, 0], yaw: dir > 0 ? Math.PI / 2 : -Math.PI / 2, pitch: 0, body: dir > 0 ? Math.PI / 2 : -Math.PI / 2,
        grounded: true, act: 'move', actT: 0, actDir: 0, actVar: 0, charge: 0, stamina: 1, chi: 0, stun: 0, immune: 0, prevBtn: 0, cd: 0, wall: 0, goals: 0, assists: 0, saves: 0, gait: 0, aimP: 0, curl: 0, buf: 0, bufK: 0, bufC: 0, arm: 0, jumpB: 0, coyote: 0, air: 0, hit: 0, call: 0, skillCd: 0 };
    });
    this.state = { tick: 0, seed: setup.seed, phase: 'play', phaseT: 0, clock: setup.duration, duration: setup.duration, score: [0, 0], kickoffTeam: 0, scorer: -1, slow: 1, slowTo: 1, slowT: 0, rng: setup.seed | 0, players,
      ball: { p: [0, BALL_R, 0], v: [0, 0, 0], w: [0, 0, 0], owner: -1, lastTouch: -1, prevTouch: -1, power: 'none', powerT: 0, powerBy: -1, heat: 0, passTo: -1, shotBy: -1, shotT: 0, aim: [0, 0, 0], powV: 0, hits: 0 } };
  }
  snapshot(): MatchState { return cloneState(this.state); }
  restore(s: MatchState) { this.state = cloneState(s); }
  /** Advance one tick. inputs[id] may be undefined (idle). Returns the events of this tick. */
  step(inputs: (PlayerInput | undefined)[]): SimEvent[] {
    const s = this.state, ev: SimEvent[] = [], b = s.ball; s.tick++; s.phaseT += DT; s.clock = Math.max(0, s.clock - DT);
    for (let i = 0; i < NUM_PLAYERS; i++) {
      const p = s.players[i], n = inputs[i]; if (!n) continue;
      p.yaw = n.yaw; p.pitch = n.pitch; const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), sp = n.btn & BTN.SPRINT ? 8.4 : 5.6;
      const tx = (fx * n.mz - fz * n.mx) * sp, tz = (fz * n.mz + fx * n.mx) * sp;
      p.v[0] += (tx - p.v[0]) * 0.15; p.v[2] += (tz - p.v[2]) * 0.15;
      if (n.btn & BTN.JUMP && p.grounded) { p.v[1] = 5; p.grounded = false; ev.push({ key: `${s.tick}:jump:${i}`, tick: s.tick, t: 'jump', who: i, p: [...p.p], wind: false }); }
      p.v[1] -= GRAVITY * DT; for (let k = 0; k < 3; k++) p.p[k] += p.v[k] * DT;
      if (p.p[1] <= 0) { p.p[1] = 0; p.v[1] = 0; p.grounded = true; }
      p.p[0] = Math.max(-HALF_L, Math.min(HALF_L, p.p[0])); p.p[2] = Math.max(-HALF_W, Math.min(HALF_W, p.p[2]));
      p.body = Math.hypot(p.v[0], p.v[2]) > 0.5 ? Math.atan2(p.v[0], p.v[2]) : p.yaw; p.actT += DT; p.cd = Math.max(0, p.cd - DT);
      const d = Math.hypot(b.p[0] - p.p[0], b.p[2] - p.p[2]);
      if (d < 0.9 && b.p[1] < 1.2 && p.cd <= 0) {
        b.lastTouch = i;
        if (n.btn & (BTN.SHOOT | BTN.PASS)) { const v = n.btn & BTN.SHOOT ? 28 : 14; b.v = [fx * v, Math.max(0, Math.sin(p.pitch)) * v + 2, fz * v]; p.cd = 0.4; p.act = 'kick'; p.actT = 0; ev.push({ key: `${s.tick}:kick:${i}`, tick: s.tick, t: 'kick', who: i, p: [...b.p], v: [...b.v], power: 0.8, kind: 'shot' }); }
        else { b.v[0] += (p.p[0] + fx * 0.6 - b.p[0]) * 0.8; b.v[2] += (p.p[2] + fz * 0.6 - b.p[2]) * 0.8; b.v[0] += (p.v[0] - b.v[0]) * 0.3; b.v[2] += (p.v[2] - b.v[2]) * 0.3; }
      }
      p.prevBtn = n.btn; if (p.act === 'kick' && p.actT > 0.5) p.act = 'move';
    }
    b.v[1] -= GRAVITY * DT; for (let k = 0; k < 3; k++) b.p[k] += b.v[k] * DT;
    if (b.p[1] < BALL_R) { b.p[1] = BALL_R; b.v[1] *= -0.6; b.v[0] *= 0.99; b.v[2] *= 0.99; }
    if (Math.abs(b.p[2]) > HALF_W) { b.p[2] = Math.sign(b.p[2]) * HALF_W; b.v[2] *= -0.7; }
    if (Math.abs(b.p[0]) > HALF_L) {
      if (Math.abs(b.p[2]) < GOAL_HALF_W && b.p[1] < GOAL_H) { const team = (b.p[0] > 0 ? 0 : 1) as Team; s.score[team]++; ev.push({ key: `${s.tick}:goal`, tick: s.tick, t: 'goal', team, who: b.lastTouch, own: false, speed: Math.hypot(...b.v), p: [...b.p], power: 'none' }); b.p = [0, 1, 0]; b.v = [0, 0, 0]; }
      else { b.p[0] = Math.sign(b.p[0]) * HALF_L; b.v[0] *= -0.7; }
    }
    b.w = [b.v[2] / BALL_R, 0, -b.v[0] / BALL_R];
    return ev;
  }
}
