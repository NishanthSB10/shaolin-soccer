/** The Simple controls: fewer keys, each doing the sensible thing for the moment. Turns raw buttons into sim buttons once per tick, so friends can mix Simple and Classic in one match.
 *  Pass key: tap = pass, hold = lob (without the ball: call for it, at once). Tackle key: dodge with the ball. Sprint: by itself while you do not have the ball. */
import { BTN, switchPhase, type MatchState } from '@ds/shared';

/** ticks the pass key must be down to become a lob */
export const LOB_TICKS = 10;
const OWN = BTN.PASS | BTN.LOB | BTN.TACKLE | BTN.SKILL | BTN.SPRINT;
type Mode = 'none' | 'wait' | 'first' | 'call' | 'lob' | 'dead';
export class SimpleKeys {
  private raw = 0; private me = -1; private mode: Mode = 'none'; private t = 0; private pulse = 0; private evade = false; private run = false; private close = false;
  /** the pass key is about to become, or is, a lob (for the target marker) */
  get lobbing() { return this.mode === 'lob' || ((this.mode === 'wait' || this.mode === 'first') && this.t > LOB_TICKS / 2); }
  reset() { this.raw = 0; this.me = -1; this.mode = 'none'; this.t = this.pulse = 0; this.evade = this.run = this.close = false; }

  apply(btn: number, s: MatchState, me: number, mx: number, mz: number, autoSprint: boolean): number {
    const press = btn & ~this.raw, rel = this.raw & ~btn; this.raw = btn; let out = btn & ~OWN;
    if (me < 0) return out;
    if (me !== this.me) { this.me = me; this.pulse = 0; if (this.mode !== 'none') this.mode = 'dead'; }          // another body: a half-made pass is not for him
    const p = s.players[me], b = s.ball, mine = b.owner === me, d = Math.hypot(b.p[0] - p.p[0], b.p[2] - p.p[2]);

    if (press & BTN.PASS) { this.t = 0; this.mode = mine ? 'wait' : b.passTo === me || (b.owner < 0 && d < 4.5) ? 'first' : 'call'; }
    if (btn & BTN.PASS) {
      this.t++;
      if (this.mode === 'wait') { if (!mine) this.mode = 'dead'; else if (this.t >= LOB_TICKS) this.mode = 'lob'; }
      else if (this.mode === 'first' && this.t >= LOB_TICKS && (mine || b.passTo === me || (b.owner < 0 && d < 4.5 && b.lastTouch !== me))) this.mode = 'lob';
      if (this.mode === 'lob') out |= BTN.LOB; else if (this.mode === 'first' || this.mode === 'call') out |= BTN.PASS;
    } else if (rel & BTN.PASS) { if (this.mode === 'wait' && mine) this.pulse = 2; this.mode = 'none'; }
    if (this.pulse > 0) { this.pulse--; out |= BTN.PASS; }

    if (press & BTN.TACKLE) this.evade = mine;
    if (btn & BTN.TACKLE) out |= this.evade ? BTN.SKILL : BTN.TACKLE;

    // sprint by itself: covers ground, keeps a reserve for Shift, settles next to a rival on the ball. Never turns a tackle into a slide: that takes the sprint key.
    this.close = !mine && (b.passTo === me || (b.owner >= 0 && s.players[b.owner].team !== p.team)) && d < (this.close ? 3.4 : 2.2);
    this.run = p.stamina > (this.run ? 0.25 : 0.5);
    if (btn & BTN.SPRINT || (autoSprint && !mine && this.run && !this.close && Math.hypot(mx, mz) > 0.85 && switchPhase(s) && !(out & (BTN.TACKLE | BTN.SHOOT)))) out |= BTN.SPRINT;
    return out;
  }
}
