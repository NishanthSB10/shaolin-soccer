/** The Simple controls: arrows to run and four action keys, each doing the one sensible thing for the moment. Everything else (sprint, camera, aim, jumping for headers) happens by itself.
 *  Turns raw buttons into sim buttons once per tick, so friends can mix Simple and Classic in one match.
 *            you have the ball        they have it        otherwise
 *  shoot     shoot (hold = harder)    tackle              hit it first time
 *  pass      pass (hold = lob)        change player       call for it / change player
 *  dodge     dodge                    slide               -
 *  power     power when there is enough chi, otherwise jump */
import { BTN, POWER_COST, switchPhase, type MatchState } from '@ds/shared';

/** ticks the pass key must be down to become a lob */
export const LOB_TICKS = 10;
export type Moment = 'mine' | 'coming' | 'mate' | 'foe' | 'loose';
/** What is going on around the ball, seen from `me`. */
export function moment(s: MatchState, me: number): Moment {
  const b = s.ball, p = s.players[me]; if (b.owner === me) return 'mine'; if (b.owner >= 0) return s.players[b.owner].team === p.team ? 'mate' : 'foe';
  if (b.passTo === me || Math.hypot(b.p[0] - p.p[0], b.p[2] - p.p[2]) < 4.5) return 'coming';
  return b.passTo >= 0 && s.players[b.passTo].team === p.team ? 'mate' : 'loose';
}
export const hasPower = (s: MatchState, me: number) => s.players[me].chi >= (s.ball.owner === me ? POWER_COST.shot : POWER_COST.def);
/** What the four keys do right now, for the strip on the screen. '' = nothing. */
export function meaning(s: MatchState, me: number, canSwitch: boolean): { pass: string; shoot: string; tackle: string; power: string } {
  const m = moment(s, me), change = canSwitch ? 'Switch' : '';
  return { pass: m === 'mine' || m === 'coming' ? 'Pass' : m === 'mate' ? 'Call' : change, shoot: m === 'foe' ? 'Tackle' : m === 'mate' ? '' : 'Shoot', tackle: m === 'mine' ? 'Dodge' : m === 'foe' ? 'Slide' : '', power: hasPower(s, me) ? 'Power' : 'Jump' };
}
type Pass = 'none' | 'wait' | 'first' | 'call' | 'lob' | 'dead';
export class SimpleKeys {
  private raw = 0; private me = -1; private mode: Pass = 'none'; private t = 0; private pulse = 0; private act = 0; private hit = 0; private up = 0; private run = false; private close = false; private hadT = 9;
  /** the pass key asked for another player: read and clear it */
  wantSwitch = false;
  /** the pass key is about to become, or is, a lob (for the target marker) */
  get lobbing() { return this.mode === 'lob' || ((this.mode === 'wait' || this.mode === 'first') && this.t > LOB_TICKS / 2); }
  reset() { this.raw = 0; this.me = -1; this.mode = 'none'; this.t = this.pulse = this.act = this.hit = this.up = 0; this.run = this.close = this.wantSwitch = false; this.hadT = 9; }

  apply(btn: number, s: MatchState, me: number, mx: number, mz: number): number {
    const press = btn & ~this.raw, rel = this.raw & ~btn; this.raw = btn; let out = 0;
    if (me < 0) return out;
    if (me !== this.me) { this.me = me; this.pulse = 0; this.hadT = 9; if (this.mode !== 'none') this.mode = 'dead'; this.act = this.hit = this.up = 0; }          // another body: what you were doing is not for him
    const p = s.players[me], b = s.ball, dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2], d = Math.hypot(dx, dz), m = moment(s, me), mine = m === 'mine'; this.hadT = mine ? 0 : this.hadT + 1 / 60;

    // pass / lob / call / change player
    if (press & BTN.PASS) { this.t = 0; this.mode = mine ? 'wait' : m === 'coming' ? 'first' : m === 'mate' ? 'call' : 'dead'; if (this.mode === 'dead' && this.hadT > 0.35) this.wantSwitch = true; }   // robbed a moment ago: that was meant to be a pass
    if (btn & BTN.PASS) {
      this.t++;
      if (this.mode === 'wait') { if (!mine) this.mode = 'dead'; else if (this.t >= LOB_TICKS) this.mode = 'lob'; }
      else if (this.mode === 'first' && this.t >= LOB_TICKS && (mine || b.passTo === me || (b.owner < 0 && d < 4.5 && b.lastTouch !== me))) this.mode = 'lob';
      if (this.mode === 'lob') out |= BTN.LOB; else if (this.mode === 'first' || this.mode === 'call') out |= BTN.PASS;
    } else if (rel & BTN.PASS) { if (this.mode === 'wait' && mine) this.pulse = 2; this.mode = 'none'; }
    if (this.pulse > 0) { this.pulse--; out |= BTN.PASS; }

    // the other three decide when they go down and never change their mind
    if (press & BTN.SHOOT) this.hit = m === 'foe' ? BTN.TACKLE : BTN.SHOOT;
    if (btn & BTN.SHOOT) out |= this.hit;
    if (press & BTN.TACKLE) this.act = mine ? BTN.SKILL : m === 'foe' ? BTN.TACKLE | BTN.SPRINT : 0;
    if (btn & BTN.TACKLE) out |= this.act;
    if (press & BTN.POWER) this.up = hasPower(s, me) ? BTN.POWER : BTN.JUMP;
    if (btn & BTN.POWER) out |= this.up;

    // a high ball while you hold shoot: goes up for the header
    if (out & BTN.SHOOT && p.grounded && b.owner < 0) { const t = 0.28, y = b.p[1] + b.v[1] * t - 4.9 * t * t; if (y > 2.2 && y < 3.4 && Math.hypot(dx + (b.v[0] - p.v[0]) * t, dz + (b.v[2] - p.v[2]) * t) < 1.3) out |= BTN.JUMP; }

    // sprints by itself: covers ground and keeps a reserve, settles next to a rival on the ball or when one stands in the way of your dribble. Only the slide key slides.
    const l = Math.hypot(p.v[0], p.v[2]) || 1; let block = false;
    if (mine) for (const o of s.players) if (o.team !== p.team && o.stun <= 0) { const x = o.p[0] - p.p[0], z = o.p[2] - p.p[2], r = Math.hypot(x, z) || 1; if (r < (this.close ? 4.6 : 3.6) && (x * p.v[0] + z * p.v[2]) / (r * l) > 0.6) { block = true; break; } }
    this.close = mine ? block : (b.passTo === me || m === 'foe') && d < (this.close ? 3.4 : 2.2);
    this.run = p.stamina > (this.run ? 0.2 : 0.45);
    if (this.run && !this.close && Math.hypot(mx, mz) > 0.85 && switchPhase(s) && !(out & (BTN.TACKLE | BTN.SHOOT))) out |= BTN.SPRINT;
    return out;
  }
}
