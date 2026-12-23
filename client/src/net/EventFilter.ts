import type { SimEvent } from '@ds/shared';

/** Things a wrong guess must never announce: they play only once the server says so. */
const CONFIRM: Partial<Record<SimEvent['t'], true>> = { goal: true, phase: true, whistle: true, save: true, clash: true };
/** After a rollback the same happening may land a few ticks away under another key: this far apart (ticks) it still counts as the same one. */
const WINDOW: Record<SimEvent['t'], number> = { step: 10, touch: 8, bounce: 8, land: 14, jump: 14, kick: 14, steal: 20, dodge: 25, tackle: 25, shock: 25, power: 40, powerup: 60, save: 0, clash: 20, goal: 0, phase: 0, whistle: 0 };
const N = 96;

/** Lets every event through exactly once, whether it was predicted here or told by the server. */
export class EventFilter {
  private keys = new Map<string, number>();
  private kind: string[] = new Array(N).fill(''); private sub: number[] = new Array(N).fill(0); private tick: number[] = new Array(N).fill(-1e9); private at = 0;
  dupes = 0; late = 0;

  /** fresh = predicted for the first time at this tick (not a re-simulation): real repeats are likelier, so the window is tighter. */
  predicted(e: SimEvent, fresh: boolean): boolean { return !CONFIRM[e.t] && this.pass(e, fresh ? WINDOW[e.t] >> 1 : WINDOW[e.t]); }
  server(e: SimEvent): boolean { const ok = this.pass(e, WINDOW[e.t]); if (ok && !CONFIRM[e.t]) this.late++; return ok; }

  private pass(e: SimEvent, win: number): boolean {
    if (this.keys.has(e.key)) { this.dupes++; return false; }
    const x = e as { who?: number; on?: string }, sub = x.who ?? (x.on ? x.on.charCodeAt(0) * 256 + x.on.charCodeAt(1) : 0);
    this.keys.set(e.key, e.tick);
    if (this.keys.size > 600) for (const [k, t] of this.keys) if (t < e.tick - 300) this.keys.delete(k);
    if (win > 0) for (let i = 0; i < N; i++) if (this.kind[i] === e.t && this.sub[i] === sub && Math.abs(this.tick[i] - e.tick) <= win) { this.dupes++; return false; }
    this.kind[this.at] = e.t; this.sub[this.at] = sub; this.tick[this.at] = e.tick; this.at = (this.at + 1) % N;
    return true;
  }
}
