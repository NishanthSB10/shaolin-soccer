/** The switch key and automatic switching, turned into "take this body now". Tap = best team-mate, again = the next one, hold = the one you look (or point) at. */
import * as THREE from 'three';
import { AutoSwitcher, BTN, bestSwitch, canTake, lookSwitch, switchPhase, teamHasBall, type CamMode, type Frame, type MatchState, type SimEvent } from '@ds/shared';
import type { Settings } from '../contracts';

const HOLD = 0.2, AGAIN = 1.6, BUSY = new Set(['charge', 'volley', 'bicycle', 'header', 'tackle', 'slide', 'skill', 'jump', 'windstep', 'wallrun', 'dive', 'powerup', 'power', 'throw']);
export class Switcher {
  /** body marked for the HUD (looked at while holding, or suggested in defence), -1 none */
  mark = -1; holding = false;
  /** the body returned last was our idea, not a key press */
  autoPick = false;
  readonly auto = new AutoSwitcher();
  private heldT = -1; private seen = 0; private seenT = 0; private want = -1; private tap = false; private v = new THREE.Vector3(); private sugT = 0; private sug = -1; private next = -1;
  reset() { this.auto.reset(); this.heldT = -1; this.seen = 0; this.mark = this.want = -1; this.holding = this.tap = false; }
  key(down: boolean) { if (down) this.heldT = 0; else if (this.heldT >= 0) { if (this.heldT < HOLD) this.tap = true; else this.want = this.mark; this.heldT = -1; } }
  onEvent(e: SimEvent, f: Frame) { if (e.t === 'kick' && e.who === f.me && (e.kind === 'pass' || e.kind === 'lob' || e.kind === 'throw')) this.auto.passed(f.state, e.who, e.kind !== 'pass'); }

  /** Once per frame, before the sim runs. Returns the body to take or -1. */
  update(s: MatchState, me: number, dt: number, S: Settings, cam: CamMode, yaw: number, btn: number, cursor: [number, number], camera: THREE.PerspectiveCamera, blocked: boolean): number {
    this.seenT += dt; if (this.seenT > AGAIN) this.seen = 0;
    if (me < 0 || !switchPhase(s)) { this.mark = this.want = -1; this.tap = this.holding = false; this.auto.update(s, -1, 'off', dt, true); return -1; }
    const p = s.players[me], casting = p.act === 'powerup' || p.act === 'power', full = (cam === 'wide' ? S.switchWide ?? 'full' : S.switchFirst ?? 'assist');
    if (this.heldT >= 0) this.heldT += dt; this.holding = this.heldT >= HOLD;
    let to = -1; this.autoPick = false;
    if (this.tap) { this.tap = false; to = this.mark >= 0 && canTake(s, me, this.mark) ? this.mark : bestSwitch(s, me, yaw, this.seen); }   // what is marked is what you get
    else if (this.want >= 0) { to = this.want; this.want = -1; }
    if (to >= 0 && !casting) return to;
    // marker: the one you look at while holding; otherwise a suggestion when somebody else is clearly better placed in defence
    if (this.holding) this.mark = cam === 'wide' ? this.pointed(s, me, cursor, camera) : lookSwitch(s, me, yaw);
    else if (full !== 'full' && !teamHasBall(s, p.team)) { this.sugT -= dt; if (this.sugT <= 0) { this.sugT = 0.15; const b = bestSwitch(s, me, yaw, this.seen); if (b === this.next || this.sug < 0 || !canTake(s, me, this.sug)) this.sug = b; this.next = b; } this.mark = this.sug; }
    else { this.mark = this.sug = -1; this.sugT = 0; }
    const busy = blocked || casting || BUSY.has(p.act) || !p.grounded || (btn & (BTN.SHOOT | BTN.PASS | BTN.LOB | BTN.POWER | BTN.TACKLE | BTN.JUMP)) !== 0 || this.heldT >= 0;
    this.autoPick = true; return this.auto.update(s, me, full, dt, busy);
  }
  /** after the change: `auto` = we decided, not the player */
  done(from: number, auto: boolean) { this.auto.switched(auto); this.seen = auto ? 0 : this.seen | (1 << from); this.seenT = 0; this.mark = this.sug = this.next = -1; this.sugT = 0.25; }
  private pointed(s: MatchState, me: number, c: [number, number], cam: THREE.PerspectiveCamera): number {
    const m = s.players[me]; let b = -1, bd = 1e9;
    for (const p of s.players) if (p.team === m.team && p.bot && p.id !== me) { this.v.set(p.p[0], p.p[1] + 1, p.p[2]).project(cam); const d = Math.hypot((this.v.x - c[0]) * cam.aspect, this.v.y - c[1]); if (this.v.z < 1 && d < bd) { bd = d; b = p.id; } }
    return b;
  }
}
