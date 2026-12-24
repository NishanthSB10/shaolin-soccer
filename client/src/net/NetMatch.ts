import { BALL_R, DT, Match, NUM_PLAYERS, TICK_RATE, canTake, cloneState, decodeSnapshot, encodeInputs, quantizeInput, switchPhase, type MatchSetup, type MatchState, type PlayerInput, type SimEvent, type Snapshot } from '@ds/shared';
import type { IMatchSession, SessionStats } from '../contracts';
import { EventFilter } from './EventFilter';
import { blankInput, copyInput, copyInto, interpolate, wrap } from './state';

const RING = 128;            // ticks of state history (power of two)
const MAX_LEAD = 45;         // ticks we dare to run ahead of the last snapshot; beyond that the match freezes until the link recovers
const MARGIN = 0.8;          // spare input ticks we want the server to hold when it simulates
const QUANT = 0.15;          // share of input packets allowed to arrive later than that
const now = () => performance.now();

export interface NetLink { sendBinary(b: Uint8Array): void; loaded(): void; switchTo?(id: number, tick: number, n: number): void; readonly rtt: number }

/** Online match. The local Match runs ahead of the server by about one round trip: our own inputs act at once, everybody else keeps doing
 *  what the last snapshot said. Each snapshot rolls the state back and re-simulates up to the present; the visible correction is hidden by
 *  offsets that melt away. */
export class NetMatch implements IMatchSession {
  readonly online = true; paused = false; alpha = 1;
  readonly view: MatchState;
  readonly stats: SessionStats = { ping: 0, lead: 0, resim: 0, resimMs: 0, errMe: 0, errBall: 0, stalled: false };
  /** newest confirmed state; score and goals shown come from here */
  readonly confirmed: MatchState;
  readonly filter = new EventFilter();
  /** debugging / tests: called after every rollback with the correction in metres */
  onCorrection: ((me: number, ball: number, tick: number) => void) | null = null;

  /** NetClient: somebody's body changed hands */
  onSlots: (() => void) | null = null;

  private match: Match;
  private ring: MatchState[]; private mine: PlayerInput[] = Array.from({ length: RING }, blankInput); private shiftAt = new Float64Array(RING); private bodyAt = new Int8Array(RING); private swN = 0;
  private inputs: PlayerInput[] = Array.from({ length: NUM_PLAYERS }, blankInput);
  private tick = 0;
  private snaps: [Snapshot, Snapshot]; private which = 0; private pending: Snapshot | null = null; private gotSnap = false;
  private sentLoaded = false; private lastSent = 0; private lastBtn = 0; private lastRecv = now();
  // clock: our tick = wall * 60 + shift
  private shift = 0; private want = 0; private rate = 0; private margins: number[] = []; private sorted: number[] = [];
  private clock = now(); private lastFrame = now(); private fresh = false;
  // visual offsets
  private off = new Float64Array(NUM_PLAYERS * 3); private offYaw = new Float64Array(NUM_PLAYERS * 2); private offBall = new Float64Array(3);
  private out: SimEvent[] = []; private told: SimEvent[] = [];
  private getInput = (seq: number) => this.mine[seq & (RING - 1)];

  constructor(readonly setup: MatchSetup, public me: number, state: MatchState, private link: NetLink) {
    this.match = new Match(setup); copyInto(this.match.state, state);
    this.ring = Array.from({ length: RING }, () => cloneState(state)); this.view = cloneState(state); this.confirmed = cloneState(state);
    const snap = (): Snapshot => ({ ack: 0, margin: 0, s: cloneState(state), held: Array.from({ length: NUM_PLAYERS }, blankInput), ev: [] });
    this.snaps = [snap(), snap()]; this.tick = state.tick;
  }

  /** The tick after a reconnect: same match, continue without a scene reload. */
  resync(setup: MatchSetup, me: number, state: MatchState): void {
    this.me = me; this.swN++; setup.slots.forEach((s, i) => Object.assign(this.setup.slots[i], s));
    copyInto(this.match.state, state); this.gotSnap = false; this.pending = null; this.sentLoaded = false; this.margins.length = 0; this.lastRecv = now();
  }

  get cur(): MatchState { return this.ring[this.tick & (RING - 1)]; }
  get prev(): MatchState { return this.ring[(this.tick - 1) & (RING - 1)]; }
  /** false until the server's first snapshot (others may still be loading) */
  get live(): boolean { return this.gotSnap; }

  /** NetClient feeds binary frames here (any time, also while the tab is hidden). */
  receive(b: Uint8Array): void {
    const s = this.snaps[this.which]; if (!decodeSnapshot(b, s)) return;
    this.lastRecv = now(); this.pending = s; this.which ^= 1;
    let moved = false; for (let i = 0; i < NUM_PLAYERS; i++) { const o = this.setup.slots[i], bot = s.s.players[i].bot; if (o.bot !== bot) { o.bot = bot; moved = true; } }
    if (moved) this.onSlots?.();                                                 // who plays is part of every snapshot: a lost 'slot' message heals by itself
    for (const e of s.ev) if (this.told.length < 200 || e.t === 'goal') this.told.push(e);
    if (s.ack > 0 && s.s.tick - s.ack < MAX_LEAD) {
      this.margins.push(s.margin - this.shiftAt[s.ack & (RING - 1)]); if (this.margins.length > 75) this.margins.shift();
      if (this.margins.length >= 8) {
        const a = this.sorted; a.length = 0; for (const m of this.margins) a.push(m); a.sort((x, y) => x - y);
        this.want = MARGIN - a[Math.floor(a.length * QUANT)];
      }
    }
  }

  advance(frameDt: number, sample: (out: PlayerInput, tick: number) => void): SimEvent[] {
    const ev = this.out; ev.length = 0;
    // The caller's evenly paced dt drives the motion; the wall clock only corrects its drift, about 1 % per frame, so event-loop jitter never shows.
    const t = now(); this.clock += frameDt * 1000; const drift = t - this.clock; this.clock = Math.abs(drift) > 50 ? t : this.clock + drift * (1 - Math.exp(-frameDt * 1.5)); const dt = Math.min(0.25, frameDt);
    if (t - this.lastFrame > 400) this.fresh = true; this.lastFrame = t; // hidden tab or a long hitch: set the clock anew instead of chasing it
    if (!this.sentLoaded) { this.sentLoaded = true; this.link.loaded(); }
    this.stats.ping = this.link.rtt; this.stats.stalled = this.gotSnap && t - this.lastRecv > 350;
    const wall = this.clock / 1000 * TICK_RATE;
    if (this.pending) {
      const s = this.pending; this.pending = null;
      if (!this.gotSnap || this.fresh) { this.gotSnap = true; this.fresh = false; this.margins.length = 0; this.rate = 0; this.shift = this.want = s.s.tick + this.link.rtt / 1000 * TICK_RATE + 3 - wall; this.rollback(s, Math.floor(wall + this.shift), ev, true); }
      else {
        const e = this.want - this.shift;
        if (Math.abs(e) > 20) { this.shift = this.want; this.rate = 0; }                       // far off (tab was hidden, server hiccup): jump
        const target = Math.floor(wall + this.shift), jump = target > this.tick + 12 || target < this.tick - 2;
        this.rollback(s, jump ? Math.max(s.s.tick, Math.min(target, s.s.tick + MAX_LEAD)) : this.tick, ev, jump);
      }
    }
    if (this.gotSnap) {
      // Lead control: ease towards the wanted lead, never more than 6 % faster or slower, and let small errors be. The rate itself changes gently, so nothing pulses.
      const e = this.want - this.shift, rate = Math.abs(e) < 0.7 ? 0 : Math.max(-0.06, Math.min(0.06, e * 0.01)); this.rate += (rate - this.rate) * (1 - Math.exp(-dt * 4)); this.shift += this.rate * dt * TICK_RATE;
      const x = wall + this.shift, limit = this.confirmed.tick + MAX_LEAD, target = Math.min(Math.floor(x), limit);
      let n = Math.min(target - this.tick, 12);
      for (; n > 0; n--) this.predict(sample, ev);
      this.alpha = Math.max(0, Math.min(1, x - this.tick)); this.send();
      this.stats.lead = this.tick - this.confirmed.tick;
    }
    for (const e of this.told) if ((e.tick > this.tick - 120 || e.t === 'goal') && this.filter.server(e)) ev.push(e);
    this.told.length = 0;
    this.compose(dt);
    return ev;
  }

  private predict(sample: (out: PlayerInput, tick: number) => void, ev: SimEvent[]): void {
    const T = this.tick + 1, i = this.mine[T & (RING - 1)], last = this.mine[this.tick & (RING - 1)];
    copyInput(i, last); if (this.me >= 0) sample(i, T); quantizeInput(i); i.seq = T; this.bodyAt[T & (RING - 1)] = this.me; this.shiftAt[T & (RING - 1)] = this.shift;
    this.step(T, true, ev);
  }

  private step(T: number, fresh: boolean, ev: SimEvent[]): void {
    const own = this.mine[T & (RING - 1)];
    const body = this.bodyAt[T & (RING - 1)]; if (this.me >= 0 && own.seq === T && body >= 0) copyInput(this.inputs[body], own);      // the body we drove at that tick
    const e = this.match.step(this.inputs);
    for (let k = 0; k < e.length; k++) if (this.filter.predicted(e[k], fresh)) ev.push(e[k]);
    copyInto(this.ring[T & (RING - 1)], this.match.state); this.tick = T;
  }

  private rollback(s: Snapshot, to: number, ev: SimEvent[], jump: boolean): void {
    const t0 = now(), old = this.view, T = s.s.tick; if (T < this.confirmed.tick) return;
    const same = !jump && T <= this.tick, seen = this.tick; to = Math.max(to, T);
    // what the screen would show at the end tick without this correction
    const O = this.ring[seen & (RING - 1)];
    if (same) for (let i = 0; i < NUM_PLAYERS; i++) { const p = O.players[i], k = i * 3; before[k] = p.p[0]; before[k + 1] = p.p[1]; before[k + 2] = p.p[2]; beforeA[i * 2] = p.yaw; beforeA[i * 2 + 1] = p.body; }
    else for (let i = 0; i < NUM_PLAYERS; i++) { const p = old.players[i], k = i * 3; before[k] = p.p[0]; before[k + 1] = p.p[1]; before[k + 2] = p.p[2]; beforeA[i * 2] = p.yaw; beforeA[i * 2 + 1] = p.body; }
    const bb = same ? O.ball.p : old.ball.p, b0 = bb[0], b1 = bb[1], b2 = bb[2];
    copyInto(this.confirmed, s.s); copyInto(this.match.state, s.s); copyInto(this.ring[T & (RING - 1)], s.s);
    for (let i = 0; i < NUM_PLAYERS; i++) copyInput(this.inputs[i], s.held[i]);
    this.tick = T;
    for (let k = T + 1; k <= to; k++) this.step(k, k > seen, ev);
    if (to === T) copyInto(this.ring[(T - 1) & (RING - 1)], s.s);
    // turn the change into an offset that fades out
    const N = this.cur; if (!same) { this.off.fill(0); this.offYaw.fill(0); this.offBall.fill(0); }
    let errMe = 0;
    for (let i = 0; i < NUM_PLAYERS; i++) {
      const p = N.players[i], k = i * 3, dx = before[k] - p.p[0], dy = before[k + 1] - p.p[1], dz = before[k + 2] - p.p[2];
      if (i === this.me) errMe = Math.hypot(dx, dy, dz);
      this.off[k] += dx; this.off[k + 1] += dy; this.off[k + 2] += dz; this.offYaw[i * 2] += wrap(beforeA[i * 2] - p.yaw); this.offYaw[i * 2 + 1] += wrap(beforeA[i * 2 + 1] - p.body);
      if (Math.hypot(this.off[k], this.off[k + 1], this.off[k + 2]) > 3) { this.off[k] = this.off[k + 1] = this.off[k + 2] = 0; }
    }
    const b = N.ball.p, dx = b0 - b[0], dy = b1 - b[1], dz = b2 - b[2], errBall = Math.hypot(dx, dy, dz);
    this.offBall[0] += dx; this.offBall[1] += dy; this.offBall[2] += dz; if (Math.hypot(this.offBall[0], this.offBall[1], this.offBall[2]) > 8) this.offBall.fill(0);
    this.stats.resim = to - T; this.stats.resimMs = now() - t0; this.stats.errMe = errMe; this.stats.errBall = errBall;
    if (same) this.onCorrection?.(errMe, errBall, this.tick);
  }

  /** Predicted: our next tick already drives the new body. The server swaps at the same tick and confirms (or refuses) with 'you'. */
  switchTo(id: number): boolean {
    const s = this.cur, o = this.me; if (this.setup.switching === false || !this.gotSnap || !this.link.switchTo || !switchPhase(s) || !canTake(s, o, id)) return false;
    this.link.switchTo(id, this.tick + 1, ++this.swN); this.take(id); return true;
  }
  /** the server's word on request n; an answer to an older request no longer matters */
  onYou(id: number, n: number): void { if (n === this.swN && id !== this.me) this.take(id); }
  private take(id: number): void {
    const o = this.me; for (const q of [this.cur, this.match.state, this.view]) { if (o >= 0) q.players[o].bot = true; q.players[id].bot = false; }
    if (o >= 0) { const i = this.inputs[o]; i.btn = 0; i.curl = 0; }                      // the bot does not finish what we were pressing
    this.me = id;
  }

  private send(): void {
    const n = this.tick - this.lastSent; if (this.me < 0 || n <= 0) return;
    const i = this.mine[this.tick & (RING - 1)]; if (i.seq !== this.tick) return;
    if (n < 2 && i.btn === this.lastBtn) return;                             // every other tick unless a button changed
    let k = Math.min(n + 2, 8); while (k > 1 && this.mine[(this.tick - k + 1) & (RING - 1)].seq !== this.tick - k + 1) k--;
    this.link.sendBinary(encodeInputs(this.tick, k, this.getInput)); this.lastSent = this.tick; this.lastBtn = i.btn;
  }

  private compose(dt: number): void {
    if (this.gotSnap) interpolate(this.view, this.prev, this.cur, this.alpha); else copyInto(this.view, this.match.state);
    const v = this.view, c = this.confirmed, kp = Math.exp(-dt / 0.09), kb = Math.exp(-dt / 0.06);
    for (let i = 0; i < NUM_PLAYERS; i++) {
      const p = v.players[i], k = i * 3, a = i * 2;
      for (let j = 0; j < 3; j++) { this.off[k + j] *= kp; p.p[j] += this.off[k + j]; } if (p.p[1] < 0) p.p[1] = 0;
      this.offYaw[a] *= kp; this.offYaw[a + 1] *= kp; if (i !== this.me) p.yaw += this.offYaw[a]; p.body += this.offYaw[a + 1];
    }
    for (let j = 0; j < 3; j++) { this.offBall[j] *= kb; v.ball.p[j] += this.offBall[j]; } if (v.ball.p[1] < BALL_R) v.ball.p[1] = BALL_R;
    // a goal we only guessed must not reach the scoreboard or the camera
    v.score[0] = c.score[0]; v.score[1] = c.score[1];
    if (v.phase !== c.phase && (v.phase === 'goal' || v.phase === 'end')) { v.phase = c.phase; v.phaseT = c.phaseT + (this.tick - c.tick) * DT; v.scorer = c.scorer; v.slow = c.slow; }
  }

  dispose(): void { this.pending = null; }
}
const before = new Float64Array(NUM_PLAYERS * 3), beforeA = new Float64Array(NUM_PLAYERS * 2);
