/** OWNER: SIM. The deterministic 60 Hz match. All mutable state is in MatchState; everything else here is scratch. */
import { DT, NUM_PLAYERS, TEAM_SIZE } from '../constants';
import type { BallState, MatchSetup, MatchState, PlayerInput, PlayerState, SimEvent, Team } from '../types';
import { act, tickAct } from './actions';
import { keeperAct } from './keeper';
import { collidePlayers, movePlayer } from './movement';
import { stepBall } from './possession';
import { powerAct } from './powers';
import { checkGoal, flow, formation, isLive } from './rules';
import { hyp, setAct, type Ctx } from './util';

export { ACT, POWER, POWER_COST, WINDUP, QUAKE_STOMP, strideLen, type ActDef } from './acts';
export { passTarget } from './aim';
export { isLive, FLOW } from './rules';
export { PALM } from './powers';

export const idleInput = (): PlayerInput => ({ seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0, curl: 0 });

const copyP = (d: PlayerState, s: PlayerState) => {
  d.id = s.id; d.team = s.team; d.slot = s.slot; d.char = s.char; d.bot = s.bot;
  d.p[0] = s.p[0]; d.p[1] = s.p[1]; d.p[2] = s.p[2]; d.v[0] = s.v[0]; d.v[1] = s.v[1]; d.v[2] = s.v[2];
  d.yaw = s.yaw; d.pitch = s.pitch; d.body = s.body; d.grounded = s.grounded; d.act = s.act; d.actT = s.actT; d.actDir = s.actDir; d.actVar = s.actVar;
  d.charge = s.charge; d.stamina = s.stamina; d.chi = s.chi; d.stun = s.stun; d.immune = s.immune; d.prevBtn = s.prevBtn; d.cd = s.cd; d.wall = s.wall;
  d.goals = s.goals; d.assists = s.assists; d.saves = s.saves; d.gait = s.gait; d.aimP = s.aimP; d.curl = s.curl; d.buf = s.buf; d.bufK = s.bufK; d.bufC = s.bufC;
  d.arm = s.arm; d.jumpB = s.jumpB; d.coyote = s.coyote; d.air = s.air; d.hit = s.hit; d.call = s.call; d.skillCd = s.skillCd;
};
const copyB = (d: BallState, s: BallState) => {
  for (let k = 0; k < 3; k++) { d.p[k] = s.p[k]; d.v[k] = s.v[k]; d.w[k] = s.w[k]; d.aim[k] = s.aim[k]; }
  d.owner = s.owner; d.lastTouch = s.lastTouch; d.prevTouch = s.prevTouch; d.power = s.power; d.powerT = s.powerT; d.powerBy = s.powerBy; d.heat = s.heat;
  d.passTo = s.passTo; d.shotBy = s.shotBy; d.shotT = s.shotT; d.powV = s.powV; d.hits = s.hits;
};
/** Allocation-free copy into an existing state (rollback buffers). */
export function copyState(d: MatchState, s: MatchState): MatchState {
  d.tick = s.tick; d.seed = s.seed; d.phase = s.phase; d.phaseT = s.phaseT; d.clock = s.clock; d.duration = s.duration; d.score[0] = s.score[0]; d.score[1] = s.score[1];
  d.kickoffTeam = s.kickoffTeam; d.scorer = s.scorer; d.slow = s.slow; d.slowTo = s.slowTo; d.slowT = s.slowT; d.rng = s.rng;
  for (let i = 0; i < s.players.length; i++) copyP(d.players[i], s.players[i]);
  copyB(d.ball, s.ball); return d;
}
const newP = (): PlayerState => ({ id: 0, team: 0, slot: 0, char: 0, bot: false, p: [0, 0, 0], v: [0, 0, 0], yaw: 0, pitch: 0, body: 0, grounded: true, act: 'move', actT: 0, actDir: 0, actVar: 0, charge: 0, stamina: 1, chi: 0, stun: 0, immune: 0, prevBtn: 0, cd: 0, wall: 0, goals: 0, assists: 0, saves: 0, gait: 0, aimP: 0, curl: 0, buf: 0, bufK: 0, bufC: 0, arm: 0, jumpB: 0, coyote: 0, air: 0, hit: 0, call: 0, skillCd: 0 });
export function emptyState(n = NUM_PLAYERS): MatchState {
  const players: PlayerState[] = []; for (let i = 0; i < n; i++) players.push(newP());
  return { tick: 0, seed: 0, phase: 'intro', phaseT: 0, clock: 0, duration: 0, score: [0, 0], kickoffTeam: 0, scorer: -1, slow: 1, slowTo: 1, slowT: 0, rng: 0, players,
    ball: { p: [0, 0.11, 0], v: [0, 0, 0], w: [0, 0, 0], owner: -1, lastTouch: -1, prevTouch: -1, power: 'none', powerT: 0, powerBy: -1, heat: 0, passTo: -1, shotBy: -1, shotT: 0, aim: [0, 0, 0], powV: 0, hits: 0 } };
}
export const cloneState = (s: MatchState): MatchState => copyState(emptyState(s.players.length), s);

const num = (x: number, m: number) => (x >= -m && x <= m ? x : x > m ? m : x < -m ? -m : 0);        // also kills NaN

export class Match {
  state: MatchState;
  private c: Ctx;
  constructor(public setup: MatchSetup) {
    const s = this.state = emptyState(); s.seed = setup.seed; s.rng = (setup.seed | 0) ^ 0x51ed27; s.clock = s.duration = setup.duration; s.kickoffTeam = (setup.seed & 1) as Team;
    setup.slots.forEach((o, id) => { const p = s.players[id]; p.id = id; p.team = (id < TEAM_SIZE ? 0 : 1) as Team; p.slot = id % TEAM_SIZE; p.char = o.char; p.bot = o.bot; });
    formation(s, true); for (const p of s.players) p.chi = setup.training ? 100 : 25;
    if (setup.training) { s.phase = 'play'; s.kickoffTeam = 0; for (const p of s.players) setAct(p, 'move'); }
    this.c = { s, ev: [], dt: DT, inp: s.players.map(idleInput), training: !!setup.training, live: false };
  }
  snapshot(): MatchState { return cloneState(this.state); }
  /** Copies s in; the caller keeps ownership of s. */
  restore(s: MatchState) { copyState(this.state, s); }

  /** Advance one tick. inputs[id] may be undefined (idle, keeps looking the same way). Returns the events of this tick. */
  step(inputs: (PlayerInput | undefined)[]): SimEvent[] {
    const c = this.c, s = c.s = this.state, ev: SimEvent[] = c.ev = [], P = s.players; s.tick++;
    // slow motion eases in fast and out gently; it scales the whole simulation
    if (s.slowT > 0) { s.slowT -= DT; if (s.slowT < 1e-6) s.slowT = 0; s.slow += (s.slowTo - s.slow) * 0.35; } else if (s.slow < 1) { s.slow += (1 - s.slow) * 0.12; if (s.slow > 0.995) s.slow = 1; }
    const dt = c.dt = DT * s.slow; c.live = isLive(s);
    flow(c, DT); c.live = isLive(s); const live = c.live, frozen = s.phase === 'intro' || s.phase === 'kickoff', b = s.ball;

    for (let k = 0; k < P.length; k++) {
      const i = s.tick & 1 ? k : P.length - 1 - k, p = P[i], src = inputs[i], n = c.inp[i];
      if (src) { n.mx = num(src.mx, 1); n.mz = num(src.mz, 1); n.yaw = num(src.yaw, 1e4); n.pitch = num(src.pitch, 1.55); n.btn = src.btn | 0; n.curl = num(src.curl, 1); }
      else { n.mx = n.mz = n.curl = 0; n.btn = 0; n.yaw = p.yaw; n.pitch = p.pitch; }
      p.yaw = n.yaw; p.pitch = n.pitch;
      if (p.cd > 0) p.cd = Math.max(0, p.cd - dt); if (p.immune > 0) p.immune = Math.max(0, p.immune - dt); if (p.buf > 0) p.buf = Math.max(0, p.buf - dt); if (p.call > 0) p.call = Math.max(0, p.call - dt); if (p.skillCd > 0) p.skillCd = Math.max(0, p.skillCd - dt);
      if (frozen) { p.actT += dt; if (n.btn & 1 && !(p.prevBtn & 1)) p.arm = 1; p.prevBtn = n.btn; continue; }
      tickAct(c, p);
      if (live) {
        p.chi = Math.min(100, p.chi + dt * (s.phase === 'golden' ? 3 : 1.15));
        if (!(powerAct(c, p, n) || (p.slot === 0 && keeperAct(c, p, n)))) act(c, p, n);
      } else idle(s, p, n);
      movePlayer(c, p, n, b.owner === i);
      p.prevBtn = n.btn;
    }
    if (!frozen) { collidePlayers(c); stepBall(c); checkGoal(c); }
    return ev;
  }
}
/** Celebrations: run around freely, no football. */
function idle(s: MatchState, p: PlayerState, n: PlayerInput) {
  if (p.act === 'knockdown' || p.act === 'getup' || p.stun > 0 || !p.grounded) return;
  if (p.act === 'power' || p.act === 'dive' || p.act === 'powerup') { if (p.actT > 0.9) setAct(p, 'move'); return; }
  const happy = s.phase === 'goal' ? p.team !== s.kickoffTeam : s.score[p.team] >= s.score[1 - p.team];
  if (hyp(p.v[0], p.v[2]) > 2.5 && hyp(n.mx, n.mz) > 0.2) { if (p.act === 'celebrate' || p.act === 'dejected') setAct(p, 'move'); }
  else if (p.act === 'move' || p.act === 'ready') setAct(p, happy ? 'celebrate' : 'dejected');
}
