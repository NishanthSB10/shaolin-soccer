/** Mouse, keyboard and gamepad. Look is applied the moment events arrive (same frame); buttons pass through an edge queue so that a tap shorter than a tick is never lost. */
import { BTN, type CamMode, type PlayerInput } from '@ds/shared';
import type { Settings } from '../contracts';
import { ACTIONS, boundTo, isSimple, type Action } from './bindings';
import { clamp, wrap } from './spring';

const ID = {} as Record<Action, number>; ACTIONS.forEach((a, i) => { ID[a.id] = i; });
const N = ACTIONS.length, SIM: [number, number][] = [[ID.shoot, BTN.SHOOT], [ID.shoot2, BTN.SHOOT], [ID.pass, BTN.PASS], [ID.pass2, BTN.PASS], [ID.tackle2, BTN.TACKLE], [ID.lob, BTN.LOB], [ID.lob2, BTN.LOB], [ID.jump, BTN.JUMP], [ID.tackle, BTN.TACKLE], [ID.skill, BTN.SKILL], [ID.power, BTN.POWER], [ID.sprint, BTN.SPRINT]];
export const PITCH_MAX = 1.45;
const LOOK = 0.0022;                                              // radians per mouse count at sensitivity 1
// standard gamepad mapping -> action
const PAD: [number, Action][] = [[7, 'shoot'], [5, 'pass'], [4, 'switch'], [11, 'lob'], [0, 'jump'], [6, 'sprint'], [1, 'tackle'], [2, 'skill'], [3, 'power'], [10, 'focus'], [8, 'camera'], [12, 'chat1'], [15, 'chat2'], [13, 'chat3'], [14, 'chat4'], [9, 'pause']];

const PAD_EASY: [number, Action][] = [[7, 'shoot'], [1, 'shoot2'], [0, 'pass'], [5, 'pass2'], [2, 'tackle'], [3, 'power'], [8, 'camera'], [12, 'chat1'], [15, 'chat2'], [13, 'chat3'], [14, 'chat4'], [9, 'pause']];

export class Input {
  yaw = 0; pitch = 0;
  /** first person: yaw / pitch are your eyes. Otherwise they are the body's (game/Steer.ts), the stick is relative to camYaw, and the mouse turns the third-person camera, or moves the aim while `aiming`. */
  view: CamMode = 'first'; camYaw = 0; camPitch = 0; aiming = false;
  /** mouse / right stick movement for the aim since the last tick: right, up */
  readonly nudge: [number, number] = [0, 0];
  /** the spot in the goal a shot is aimed at (world), while `aiming` */
  spot: readonly [number, number, number] = [0, 0, 0];
  device: 'mouse' | 'pad' = 'mouse';
  locked = false; lookDx = 0; lookDy = 0;                         // look applied since the last endFrame (radians)
  onAction: (a: Action, down: boolean) => void = () => {};
  /** Esc / lost focus / lost pointer lock while playing */
  onRelease: () => void = () => {};
  active = false;

  private map = new Map<string, number[]>();
  private held = new Uint8Array(N); private queued = new Uint8Array(N); private tick = new Uint8Array(N);
  private codes = new Set<string>(); private padWas = new Uint8Array(20);
  private sprintOn = false; private noLock = false; private wantLock = false; private lockSeen = false; private clicks = 0; private skipMoves = 0; private lastMag = 0;
  private swT = new Float64Array(64); private swX = new Float32Array(64); private swI = 0; private curlHold = 0; private curlVal = 0;
  private padMx = 0; private padMz = 0; private padRamp = 0; private ac = new AbortController(); private lockTimer = 0;

  constructor(private canvas: HTMLCanvasElement, private settings: () => Settings) {
    this.rebind(); const o = { signal: this.ac.signal }, on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, extra?: object) => addEventListener(t, f, { ...o, ...extra });
    on('keydown', e => {
      if (!this.active || isTyping(e)) return;
      const known = this.map.has(e.code);
      if (known && !(e.ctrlKey && e.code !== 'ControlLeft' && !e.altKey) && !e.metaKey) e.preventDefault();   // Tab, Space, Alt, F3 ... stay in the game
      if (e.code === 'Escape') e.stopImmediatePropagation();                                  // the pause menu must not see the key that opened it
      if (!e.repeat) { this.device = 'mouse'; this.press(e.code); }
    });
    on('keyup', e => { if (this.codes.has(e.code)) { if (e.code.startsWith('Alt')) e.preventDefault(); this.release(e.code); } });
    on('mousedown', e => {
      if (!this.active || e.target !== canvas) return;
      e.preventDefault(); this.device = 'mouse';
      if (!this.locked && !this.noLock) { if (++this.clicks > 3 && !this.lockSeen) this.noLock = true; this.lock(); return; }                                // the click that captures the mouse is not a shot
      this.press('Mouse' + e.button);
    });
    on('mouseup', e => this.release('Mouse' + e.button));
    on('wheel', e => { if (!this.active) return; if (e.ctrlKey) e.preventDefault(); this.device = 'mouse'; this.pulse(e.deltaY < 0 ? 'WheelUp' : 'WheelDown'); this.onWheel(Math.sign(e.deltaY)); }, { passive: false });
    on('contextmenu', e => { if (this.active) e.preventDefault(); });
    on('auxclick', e => { if (this.active) e.preventDefault(); });
    on('mousemove', e => this.move(e));
    on('blur', () => { this.releaseAll(); if (this.active) this.onRelease(); });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked; this.locked = document.pointerLockElement === canvas; this.skipMoves = 1; this.lastMag = 0;
      if (this.locked) { this.lockSeen = true; return; }
      this.releaseAll(); if (was && this.wantLock && this.active) this.onRelease();             // the browser took it (Esc, alt-tab)
    }, o);
    document.addEventListener('pointerlockerror', () => this.onLockError(), o);                   // browsers whose requestPointerLock returns no promise
    addEventListener('gamepaddisconnected', () => { if (this.device === 'pad') { this.releaseAll(); if (this.active) this.onRelease(); } }, o);
  }
  private onLockError: () => void = () => {};
  onWheel: (dir: number) => void = () => {};
  dispose() { this.ac.abort(); clearTimeout(this.lockTimer); }
  rebind() { this.map.clear(); const s = this.settings(); ACTIONS.forEach((a, i) => { const c = boundTo(s, a.id); if (c) { const l = this.map.get(c); if (l) l.push(i); else this.map.set(c, [i]); } }); }

  // ---------------------------------------------------------------- pointer lock
  /** Needs a user gesture. Chrome refuses for about 1.3 s after Esc: retry quietly, a click works too. */
  lock(retries = 4) {
    this.wantLock = true; if (this.locked || this.noLock) return;
    if (!this.canvas.requestPointerLock) { this.noLock = true; return; }
    clearTimeout(this.lockTimer);
    const retry = () => { if (!this.wantLock || this.locked) return; if (retries > 0) this.lockTimer = window.setTimeout(() => this.lock(retries - 1), 450); };
    const again = (e: unknown) => {                                                             // no raw input on this platform: plain lock
      if ((e as DOMException)?.name !== 'NotSupportedError') return retry();
      try { Promise.resolve(this.canvas.requestPointerLock() as unknown).catch(retry); } catch { retry(); }
    };
    this.onLockError = retry;
    try { Promise.resolve(this.canvas.requestPointerLock({ unadjustedMovement: true }) as unknown).catch(again); } catch (e) { again(e); }
  }
  get needsLock() { return !this.noLock && this.device === 'mouse'; }
  unlock() { this.wantLock = false; clearTimeout(this.lockTimer); if (document.pointerLockElement) document.exitPointerLock(); }
  setActive(on: boolean) { if (this.active === on) return; this.active = on; this.releaseAll(); this.skipMoves = 1; }

  private move(e: MouseEvent) {
    if (!this.active || !(this.locked || this.noLock)) return;
    if (this.skipMoves > 0) { this.skipMoves--; return; }
    const dx = e.movementX, dy = e.movementY, mag = Math.abs(dx) + Math.abs(dy);
    // Chrome on Windows sometimes reports one absurd jump under pointer lock: drop isolated spikes
    if (mag > 500 && this.lastMag < mag * 0.08) { this.lastMag = mag * 0.5; return; }
    this.lastMag = mag; if (mag) this.device = 'mouse';
    const s = this.settings(), k = LOOK * s.sens; if (isSimple(s) && s.autoCam !== false) return;                       // the view looks after itself: a bumped mouse changes nothing
    this.look(-dx * k, (s.invertY ? dy : -dy) * k); this.swipe(e.timeStamp, dx * k);
  }
  look(dyaw: number, dpitch: number) {
    if (this.view !== 'first') {
      if (this.aiming) { this.nudge[0] -= dyaw; this.nudge[1] += dpitch; }
      else if (this.view === 'third') { this.camYaw = wrap(this.camYaw + dyaw); this.camPitch = clamp(this.camPitch + dpitch, -0.55, 0.5); this.lookDx += dyaw; this.lookDy += dpitch; }
      return;
    }
    this.yaw = wrap(this.yaw + dyaw); const p = this.pitch; this.pitch = clamp(p + dpitch, -PITCH_MAX, PITCH_MAX); this.lookDx += dyaw; this.lookDy += this.pitch - p;
  }
  endFrame() { this.lookDx = this.lookDy = 0; }

  // ---------------------------------------------------------------- curl: how fast you swipe while the shot leaves
  private swipe(t: number, a: number) { const i = this.swI = (this.swI + 1) & 63; this.swT[i] = t; this.swX[i] = a; }
  curlNow(now = performance.now()): number {
    let sum = 0; for (let n = 0, i = this.swI; n < 64; n++, i = (i - 1) & 63) { if (now - this.swT[i] > 110) break; sum += this.swX[i]; }
    const m = Math.abs(sum); return m < 0.05 ? 0 : Math.sign(sum) * clamp((m - 0.05) / 0.3, 0, 1);
  }

  // ---------------------------------------------------------------- buttons
  private down(i: number) { if (this.held[i]++ === 0) { this.edge(i); if (i === ID.sprint && this.settings().toggleSprint) this.sprintOn = !this.sprintOn; this.onAction(ACTIONS[i].id, true); } }
  private up(i: number) { if (this.held[i] && --this.held[i] === 0) { this.edge(i); if (i === ID.shoot || i === ID.shoot2 || i === ID.power) { this.curlVal = this.curlNow(); this.curlHold = 3; } this.onAction(ACTIONS[i].id, false); } }
  private edge(i: number) { this.queued[i] = this.queued[i] >= 6 ? 5 : this.queued[i] + 1; }
  press(code: string) { if (this.codes.has(code)) return; const l = this.map.get(code); if (!l) return; this.codes.add(code); for (const i of l) this.down(i); }
  release(code: string) { if (!this.codes.delete(code)) return; const l = this.map.get(code); if (l) for (const i of l) this.up(i); }
  pulse(code: string) { const l = this.map.get(code); if (l) for (const i of l) { this.down(i); this.up(i); } }
  get shooting() { return this.held[ID.shoot] > 0 || this.held[ID.shoot2] > 0; }
  isDown(a: Action) { return this.held[ID[a]] > 0; }
  get focus() { return this.held[ID.focus] > 0 || this.held[ID.focus2] > 0; }
  get pending() { let n = 0; for (let i = 0; i < N; i++) n += this.queued[i]; return n; }
  releaseAll() {
    this.codes.clear(); for (let i = 0; i < N; i++) if (this.held[i]) { this.held[i] = 0; this.onAction(ACTIONS[i].id, false); }
    this.queued.fill(0); this.tick.fill(0); this.padWas.fill(0); this.sprintOn = false; this.padMx = this.padMz = 0; this.curlHold = 0; this.nudge[0] = this.nudge[1] = 0;
  }

  // ---------------------------------------------------------------- gamepad, once per frame
  /** Short vibration, only while playing on a gamepad. strengths 0..1 */
  rumble(strong: number, weak: number, ms: number) {
    if (this.device !== 'pad' || !this.active) return; const k = clamp(this.settings().shake * 1.2, 0, 1); if (k <= 0) return;
    for (const p of navigator.getGamepads()) { const v = p?.vibrationActuator; if (v) { void v.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strong * k, 0, 1), weakMagnitude: clamp(weak * k, 0, 1) }).catch(() => {}); return; } }
  }
  pollPad(dt: number) {
    if (!padSeen) return;
    let g: Gamepad | null = null; for (const p of navigator.getGamepads()) if (p && p.connected && p.mapping === 'standard') { g = p; break; }
    if (!g) { this.padMx = this.padMz = 0; return; }
    for (const [b, a] of isSimple(this.settings()) ? PAD_EASY : PAD) {
      const v = g.buttons[b]?.value ?? 0, was = this.padWas[b], on = v > (was ? 0.25 : 0.45) ? 1 : 0; if (on === was) continue;
      this.padWas[b] = on; if (!this.active) { if (a === 'pause' && on) this.onAction('pause', true); continue; }
      this.device = 'pad'; if (on) this.down(ID[a]); else this.up(ID[a]);
      if (!this.active) return;                                                                 // the action paused the game
    }
    if (!this.active) return;
    const lx = g.axes[0], ly = g.axes[1], rx = g.axes[2], ry = g.axes[3], lm = Math.hypot(lx, ly), rm = Math.hypot(rx, ry);
    if (lm > 0.16) { const k = clamp((lm - 0.16) / 0.76, 0, 1) / lm; this.padMx = lx * k; this.padMz = -ly * k; this.device = 'pad'; } else this.padMx = this.padMz = 0;
    if (rm > 0.12) {
      this.device = 'pad'; const r = clamp((rm - 0.12) / 0.83, 0, 1), s = this.settings(), sens = s.padSens ?? 1;
      this.padRamp = r > 0.95 ? Math.min(1, this.padRamp + dt / 0.35) : Math.max(0, this.padRamp - dt / 0.12);
      const c = (0.35 * r + 0.65 * r * r * r) / rm, da = -rx * c * (3.4 + 2.2 * this.padRamp) * sens * dt;
      this.look(da, (s.padInvertY ? ry : -ry) * c * 2.1 * sens * dt); this.swipe(performance.now(), -da * 0.8);
    } else this.padRamp = 0;
  }

  /** One 60 Hz input. Consumes at most one edge per button, so press + release inside a single tick still reaches the sim as a tap. */
  sample(out: PlayerInput): PlayerInput {
    let btn = 0; const q = this.queued, t = this.tick;
    for (let i = 0; i < N; i++) if (q[i]) { q[i]--; t[i] ^= 1; }
    for (const [i, b] of SIM) if (t[i]) btn |= b;
    const k = this.held; let mx = (k[ID.right] ? 1 : 0) - (k[ID.left] ? 1 : 0), mz = (k[ID.forward] ? 1 : 0) - (k[ID.back] ? 1 : 0);
    if (mx && mz) { mx *= Math.SQRT1_2; mz *= Math.SQRT1_2; } if (!mx && !mz) { mx = this.padMx; mz = this.padMz; }
    if (this.settings().toggleSprint) { if (!mx && !mz) this.sprintOn = false; btn = (btn & ~BTN.SPRINT) | (this.sprintOn ? BTN.SPRINT : 0); }
    let curl = 0; if (this.curlHold > 0) { this.curlHold--; curl = this.curlVal; } else if (btn & (BTN.SHOOT | BTN.POWER)) curl = this.curlNow();
    out.mx = mx; out.mz = mz; out.yaw = this.yaw; out.pitch = this.pitch; out.btn = btn; out.curl = curl; return out;
  }
}
let padSeen = false; addEventListener('gamepadconnected', () => { padSeen = true; });
function isTyping(e: Event) { const t = e.target as HTMLElement | null; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); }
