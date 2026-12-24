import { BotBrain, CHARS, DT, Match, canTake, cloneState, switchPhase, type MatchSetup, type MatchState, type PlayerInput, type SimEvent } from '@ds/shared';
import type { IMatchSession, SessionStats } from '../contracts';
import { blankInput, copyInto, interpolate } from './state';

export interface LocalMatchOptions {
  /** Called before every tick: training mode can refill chi, freeze the clock, place the ball... */
  beforeTick?: (s: MatchState) => void;
  /** No bots think (free practice, menu backdrops). */
  noBots?: boolean;
}

/** Offline match: the real Match + BotBrain in the browser, behind the same interface as NetMatch. */
export class LocalMatch implements IMatchSession {
  readonly online = false;
  paused = false;
  alpha = 1;
  readonly match: Match;
  readonly brain: BotBrain;
  readonly view: MatchState;
  prev: MatchState;
  readonly stats: SessionStats = { ping: 0, lead: 0, resim: 0, resimMs: 0, errMe: 0, errBall: 0, stalled: false };
  private acc = 0;
  private ids: number[];
  private inputs: (PlayerInput | undefined)[];
  private mine = blankInput();
  private events: SimEvent[] = [];
  private seq = 0;

  constructor(readonly setup: MatchSetup, public me: number, private opts: LocalMatchOptions = {}) {
    this.match = new Match(setup);
    this.brain = new BotBrain(setup.seed, setup.difficulty);
    this.prev = cloneState(this.match.state);
    this.view = cloneState(this.match.state);
    this.ids = opts.noBots ? [] : setup.slots.flatMap((s, i) => (s.bot && i !== me ? [i] : []));
    this.inputs = setup.slots.map(() => undefined);
  }

  get cur(): MatchState { return this.match.state; }

  advance(dt: number, sample: (out: PlayerInput, tick: number) => void): SimEvent[] {
    const ev = this.events; ev.length = 0;
    if (!this.paused) {
      this.acc += Math.min(dt, 0.1); // after a hitch or a hidden tab: slow down rather than spiral
      while (this.acc >= DT) {
        this.acc -= DT;
        const s = this.match.state;
        this.opts.beforeTick?.(s);
        copyInto(this.prev, s);
        if (this.ids.length) this.brain.think(s, this.ids, this.inputs);
        if (this.me >= 0) { this.mine.seq = ++this.seq; sample(this.mine, s.tick + 1); this.inputs[this.me] = this.mine; }
        const out = this.match.step(this.inputs);
        for (let i = 0; i < out.length; i++) ev.push(out[i]);
      }
      this.alpha = this.acc / DT;
    }
    interpolate(this.view, this.prev, this.match.state, this.alpha);
    return ev;
  }

  switchTo(id: number): boolean {
    const s = this.match.state, o = this.me, S = this.setup.slots; if (this.setup.switching === false || this.opts.noBots || !switchPhase(s) || !canTake(s, o, id)) return false;
    for (const q of [s, this.prev, this.view]) { q.players[o].bot = true; q.players[id].bot = false; }
    const name = S[o].name; S[o].bot = true; S[o].name = CHARS[S[o].char].name; S[id].bot = false; S[id].name = name;
    this.inputs[o] = undefined; this.me = id; this.ids = S.flatMap((x, i) => (x.bot && i !== id ? [i] : [])); return true;
  }

  dispose(): void { this.paused = true; }
}
