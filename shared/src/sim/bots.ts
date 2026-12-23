/** OWNER: AI. Bots only read the state and output inputs; they run where the authority runs (offline client or server). */
import type { MatchState, PlayerInput, Difficulty } from '../types';
import { BTN } from '../types';
export class BotBrain {
  constructor(public seed: number, public difficulty: Difficulty) {}
  /** Fill out[id] for every id in ids. Called every tick. */
  think(s: MatchState, ids: number[], out: (PlayerInput | undefined)[]) {
    for (const id of ids) {
      const p = s.players[id], b = s.ball, dir = p.team ? -1 : 1;
      const chase = p.slot === 1 + (s.tick >> 9) % 4, tx = chase ? b.p[0] : b.p[0] * 0.6 - dir * (p.slot === 0 ? 30 : 6 + p.slot * 2), tz = chase ? b.p[2] : (p.slot === 0 ? b.p[2] * 0.2 : [0, -9, 9, -4, 4][p.slot] + b.p[2] * 0.3);
      const dx = tx - p.p[0], dz = tz - p.p[2], d = Math.hypot(dx, dz), near = Math.hypot(b.p[0] - p.p[0], b.p[2] - p.p[2]) < 1;
      const yaw = near ? Math.atan2(dir * 34 - p.p[0], -p.p[2]) : Math.atan2(dx, dz);
      out[id] = { seq: s.tick, mx: 0, mz: d > 0.5 || near ? 1 : 0, yaw, pitch: 0.1, btn: near && dir * p.p[0] > 12 ? BTN.SHOOT : 0, curl: 0 };
    }
  }
}
