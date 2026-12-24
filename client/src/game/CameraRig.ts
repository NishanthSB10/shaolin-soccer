/** Every in-match camera: first person, wide broadcast, and the short cinematic moments. Runs once per rendered frame on interpolated state. */
import * as THREE from 'three';
import { EYE_H, FLOW, GOAL_DEPTH, GOAL_H, GOAL_HALF_W, HALF_L, HALF_W, type CamMode, type Frame, type SimEvent } from '@ds/shared';
import type { IEngine, IPlayerView, Settings } from '../contracts';
import type { Input } from './Input';
import { Pose, vfov } from './pose';
import { Bounce, Spring, Spring3, clamp, mix, smooth, wrap } from './spring';

const WIDE_YAW = Math.PI, SWITCH = 0.7;                           // the broadcast camera sits on the +Z side and looks to -Z
type Cine = 'none' | 'intro' | 'power' | 'fall' | 'goal' | 'end';

export class CameraRig {
  mode: CamMode = 'first';
  /** crosshair / cursor position in NDC for the HUD */
  readonly aim: [number, number] = [0, 0];
  /** true while a cinematic owns most of the picture */
  cinematic = false;
  /** the local player's head must be hidden */
  headHidden = true;
  zoom = 1;
  /** the body we are gliding out of (its head stays hidden while the lens is inside), -1 = none */
  leaving = -1; leavingHidden = false;
  /** Set on hard cuts, so that tests can tell a cut from a hiccup. */
  cuts = 0;

  private fp = new Pose(); private wd = new Pose(); private ci = new Pose(); private out = new Pose(); private raw = new Pose();
  private wideT = 0;                                              // 0 first .. 1 wide (linear time)
  private fpYaw = 0; private fpPitch = 0;
  private off = new Spring3(7); private offY = 7; private bobPhase = 0; private bobAmp = new Spring(0, 7);
  private roll = new Spring(0, 8); private fov = new Spring(0, 6); private zoomS = new Spring(1, 6); private zoomA = new Spring(1, 6);
  private dip = new Bounce(17, 0.75); private inX = new Bounce(24, 0.9); private inZ = new Bounce(24, 0.9); private bvx = 0; private bvy = 0; private bvz = 0; private lastY = 0; private pushX = new Spring(0, 22); private pushZ = new Spring(0, 22); private sweep = 0; private nod = new Bounce(20, 0.55); private tilt = new Bounce(13, 0.45); private punch = new Bounce(14, 0.6);
  private drib = new Spring(0, 5.5); private dribHold = 0; private lookIdle = 0;
  private fy = new Spring(0, 11); private fp2 = new Spring(0, 8); private focusK = new Spring(0, 14); private focusOn = false;
  private aimAt = new Spring3(9); private focus = new Spring3(6.5); private wideInit = false;
  private kind: Cine = 'none'; private cineT = 0; private cineW = 0; private cineGoal = 0; private who = -1; private skipped = false; private side = 1; private wS = new Spring(0); private wayW = { d: NaN }; private wayC = { d: NaN }; private wayI = { d: NaN }; private wayP = { d: NaN }; private orbit = 0; private az = 0;
  private lastX = 0; private lastZ = 0; private fresh = true;
  private eye = new THREE.Vector3(); private tmp = new THREE.Vector3(); private ray = new THREE.Vector3(); private e = new THREE.Euler();

  private gFrom = new Pose(); private gTo = new Pose(); private gT = 1; private gDur = 0; private wayG = { d: NaN };
  constructor(private engine: IEngine, private input: Input, private settings: () => Settings) {}

  /** You take over another body: glide from the picture on screen into the new pair of eyes. */
  handover(from: number) { this.gFrom.copy(this.raw); this.gT = 0; this.gDur = 0; this.wayG.d = NaN; this.leaving = from; this.leavingHidden = this.headHidden; this.fresh = true; this.drib.set(0); this.dribHold = 0; if (this.kind === 'fall' || this.kind === 'power') this.kind = 'none'; }

  /** Call when a match starts. */
  reset(mode: CamMode, me: number) { this.mode = me < 0 ? 'wide' : mode; this.wideT = this.mode === 'wide' ? 1 : 0; this.input.wide = this.mode === 'wide'; this.fresh = true; this.gT = 1; this.leaving = -1; this.wideInit = false; this.kind = 'none'; this.cineW = 0; this.skipped = false; }
  setMode(m: CamMode, me: number) {
    if (me < 0) m = 'wide'; if (m === this.mode) return; this.mode = m; const inp = this.input;
    if (m === 'first') { inp.wide = false; inp.yaw = this.fpYaw = this.wideT >= 1 ? inp.yaw : this.fpYaw; inp.pitch = this.fpPitch = 0; }
    else {                                                        // start the cursor where the player was looking
      inp.wide = true; const w = this.wd; this.cursorTo(this.lastX + Math.sin(inp.yaw) * 11, this.lastZ + Math.cos(inp.yaw) * 11, w);
    }
  }
  toggle(me: number) { this.setMode(this.mode === 'first' ? 'wide' : 'first', me); }
  /** finish a running camera change at once (tests) */
  snap() { this.wideT = this.mode === 'wide' ? 1 : 0; }
  skip() { if (this.kind === 'goal' || this.kind === 'intro' || this.kind === 'end') this.skipped = true; }
  wheel(dir: number) { if (this.mode === 'wide') this.zoom = clamp(this.zoom + dir * 0.08, 0.6, 1.35); }

  private start(kind: Cine, who: number) { if (this.settings().cinematics === false && kind !== 'end') return; this.kind = kind; this.cineT = 0; this.who = who; this.skipped = false; }

  onEvent(e: SimEvent, f: Frame) {
    const me = f.me;
    switch (e.t) {
      case 'kick': if (e.who === me) { const k = e.kind === 'pass' || e.kind === 'lob' || e.kind === 'throw' ? 0.35 : 0.5 + 0.5 * clamp(e.power, 0, 1); this.nod.hit(-0.75 * k); this.punch.hit(38 * k); } break;
      case 'land': if (e.who === me) { const s = clamp(e.speed, 0, 16); this.nod.hit(-0.05 * s); } break;
      case 'tackle': if (e.hit === me) { const p = f.state.players[me]; const s = Math.sign(Math.sin(wrap(Math.atan2(e.p[0] - p.p[0], e.p[2] - p.p[2]) - p.yaw))) || 1; this.tilt.hit(s * (e.heavy ? 1.1 : 0.6)); } break;
      case 'powerup': if (e.who === me && this.mode === 'first') { this.side = Math.random() < 0.5 ? -1 : 1; this.start('power', me); } break;
      case 'power': if (e.who === me) { this.punch.hit(70); this.nod.hit(-0.6); } break;
      case 'goal': this.start('goal', e.own ? this.nearestOf(e.team, f) : e.who); this.orbit = 0.7; break;
      case 'phase':
        if (e.phase === 'end') { this.start('end', this.winner(f)); this.orbit = -0.6; }
        break;
    }
  }
  private nearestOf(team: number, f: Frame) { let b = -1, bd = 1e9; const q = f.state.ball.p; for (const p of f.state.players) if (p.team === team && p.slot) { const d = Math.hypot(p.p[0] - q[0], p.p[2] - q[2]); if (d < bd) { bd = d; b = p.id; } } return b; }
  private winner(f: Frame) {
    const s = f.state, team = s.score[0] === s.score[1] ? (f.me >= 0 ? s.players[f.me].team : 0) : s.score[0] > s.score[1] ? 0 : 1; let b = -1, best = -1;
    for (const p of s.players) if (p.team === team) { const v = p.goals * 10 + p.assists * 4 + p.saves * 3 + (p.id === f.me ? 2 : 0) + 1; if (v > best) { best = v; b = p.id; } } return b;
  }

  /** Holding the focus key turns the look towards the ball (or the goal while you have it) without taking the mouse away. */
  private ballFocus(f: Frame, dt: number) {
    const inp = this.input, on = inp.focus && !inp.wide && this.kind !== 'goal' && this.kind !== 'end';
    this.lookIdle = Math.abs(inp.lookDx) + Math.abs(inp.lookDy) > 1e-5 ? 0 : this.lookIdle + dt;
    if (!on) { this.focusOn = false; this.focusK.set(0); return; }
    const s = f.state, me = s.players[f.me], own = s.ball.owner === f.me, b = s.ball.p, e = this.eye;
    const tx = own ? (me.team ? -HALF_L : HALF_L) : b[0], ty = own ? GOAL_H * 0.4 : b[1], tz = own ? 0 : b[2], dx = tx - e.x, dy = ty - e.y, dz = tz - e.z, h = Math.hypot(dx, dz);
    if (!this.focusOn) { this.focusOn = true; this.fy.v = this.fp2.v = 0; }
    // ease in, give way to the mouse, and calm down when the ball is right at the feet (its bearing is meaningless there)
    const k = this.focusK.to(this.lookIdle > 0.12 ? 1 : 0.12, dt) * smooth(0.35, 1.6, h);
    const ty0 = Math.atan2(dx, dz), tp0 = clamp(Math.atan2(dy, h), -0.95, 0.9);
    const ey = wrap(inp.yaw - ty0), ep = inp.pitch - tp0; this.fy.x = ey; this.fp2.x = ep;
    this.fy.to(0, dt, 11 * k + 0.01); this.fp2.to(0, dt, 8 * k + 0.01); const lim = 9 * dt, dyaw = clamp(this.fy.x - ey, -lim, lim), dp = clamp(this.fp2.x - ep, -lim, lim);
    const lx = inp.lookDx, ly = inp.lookDy; inp.look(dyaw, dp); inp.lookDx = lx; inp.lookDy = ly;
  }

  update(f: Frame, views: IPlayerView[]) {
    const dt = f.dt, s = f.state, S = this.settings(), inp = this.input, me = f.me >= 0 ? s.players[f.me] : null, base = vfov(S.fov);
    this.offY = me && me.act !== 'move' && me.act !== 'ready' && me.act !== 'charge' ? 15 : 7;
    if (me) {
      const dx = me.p[0] - this.lastX, dz = me.p[2] - this.lastZ, tele = dx * dx + dz * dz > 4;
      views[f.me].eye(this.eye); const ox = this.eye.x - me.p[0], oy = this.eye.y - me.p[1], oz = this.eye.z - me.p[2];
      if (this.fresh || tele) { this.bvx = me.v[0]; this.bvy = me.v[1]; this.bvz = me.v[2]; this.dip.x = this.dip.v = this.inX.x = this.inX.v = this.inZ.x = this.inZ.v = 0; this.off.set(ox, oy, oz); this.fpYaw = inp.yaw; this.fpPitch = inp.pitch; if (tele && !this.fresh) this.cuts++; }
      // inertia: the head keeps the speed it had and catches up with the body over ~0.1 s, so landings, tackles and 60 Hz velocity steps never jolt the view
      else if (dt > 1e-5) {
        const vx = dx / dt, vy = (me.p[1] - this.lastY) / dt, vz = dz / dt; this.inX.v -= vx - this.bvx; this.inZ.v -= vz - this.bvz; this.dip.v -= (vy - this.bvy) * (vy > 1 && vy > this.bvy ? 0.5 : 1); this.bvx = vx; this.bvy = vy; this.bvz = vz;
      }
      this.lastX = me.p[0]; this.lastY = me.p[1]; this.lastZ = me.p[2];
      this.ballFocus(f, dt);
      this.first(f, dt, ox, oy, oz, base, S);
    }
    this.wide(f, dt, me !== null);
    this.fresh = false;

    // ------------------------------------------------ first <-> wide
    const target = this.mode === 'wide' ? 1 : 0; this.wideT = target > this.wideT ? Math.min(1, this.wideT + dt / SWITCH) : Math.max(0, this.wideT - dt / SWITCH);
    const w = this.wideT * this.wideT * this.wideT * (this.wideT * (this.wideT * 6 - 15) + 10), out = this.out;
    if (me) out.copy(this.fp).blend(this.wd, w, this.wayW); else out.copy(this.wd);
    if (this.wideT >= 1) { this.fpYaw = inp.yaw; this.fpPitch = 0; }
    if (this.gT < 1) {                                            // changing bodies: quick for a near team-mate, never slower than 0.36 s
      if (!this.gDur) this.gDur = this.wideT >= 1 ? 0.001 : clamp(0.2 + this.gFrom.p.distanceTo(out.p) * 0.006, 0.22, 0.36);
      this.gT = Math.min(1, this.gT + dt / this.gDur); const t = this.gT, k = t * t * t * (t * (t * 6 - 15) + 10); this.gTo.copy(out); out.copy(this.gFrom).blend(this.gTo, k, this.wayG);
    }

    // ------------------------------------------------ cinematics
    this.cine(f, dt, views);
    this.cinematic = this.cineW > 0.5 && this.kind !== 'fall';

    // ------------------------------------------------ apply
    const cam = this.engine.camera, sh = S.shake, so = this.engine.shakeOffset, sr = this.engine.shakeRot;
    this.raw.copy(out); out.apply(cam);
    if (sh > 0) { cam.position.x += so.x * sh; cam.position.y += so.y * sh; cam.position.z += so.z * sh; this.e.set(sr.x * sh, sr.y * sh, sr.z * sh, 'YXZ'); this.q2.setFromEuler(this.e); cam.quaternion.multiply(this.q2); }
    if (cam.position.y < 0.12) cam.position.y = 0.12;
    cam.updateMatrixWorld();
    this.headHidden = me !== null && cam.position.distanceTo(this.eye) < 0.75;
    if (this.leaving >= 0) { this.leavingHidden = cam.position.distanceTo(views[this.leaving].eye(this.tmp)) < 0.75; if (this.gT >= 1 && !this.leavingHidden) this.leaving = -1; }

    if (this.mode === 'wide') { this.aim[0] = inp.curX; this.aim[1] = inp.curY; }
    else if (me) {                                                // where the un-dipped aim direction lands on screen
      const cp = Math.cos(inp.pitch); this.tmp.set(cam.position.x + Math.sin(inp.yaw) * cp * 40, cam.position.y + Math.sin(inp.pitch) * 40, cam.position.z + Math.cos(inp.yaw) * cp * 40).project(cam);
      this.aim[0] = clamp(this.tmp.x, -0.95, 0.95); this.aim[1] = clamp(this.tmp.y, -0.95, 0.95); if (Math.abs(this.aim[0]) < 1e-4) this.aim[0] = 0; if (Math.abs(this.aim[1]) < 1e-4) this.aim[1] = 0;
    }
  }
  private q2 = new THREE.Quaternion();

  // -------------------------------------------------------------------------------------------- first person
  private first(f: Frame, dt: number, ox: number, oy: number, oz: number, base: number, S: Settings) {
    const s = f.state, id = f.me, me = s.players[id], inp = this.input, p = this.fp;
    if (this.mode === 'first') { this.fpYaw = inp.yaw; this.fpPitch = inp.pitch; }
    const yaw = this.fpYaw, sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.hypot(me.v[0], me.v[2]), lat = -me.v[0] * cy + me.v[2] * sy;
    this.off.to(ox, oy, oz, dt, this.offY);

    // head bob: one cycle per two strides, amplitude follows speed; silent in the air and during actions
    const run = me.grounded && (me.act === 'move' || me.act === 'charge' || me.act === 'ready') ? smooth(0.8, 7.5, sp) : 0, amp = this.bobAmp.to(run, dt) * S.headBob;
    if (sp > 0.3) { this.bobPhase += dt * s.slow * Math.PI * sp / (0.62 + 0.135 * sp); this.bobPhase += wrap((me.gait ?? 0) * Math.PI - this.bobPhase) * (1 - Math.exp(-4 * dt)); this.bobPhase = wrap(this.bobPhase); }   // runs on its own clock, pulled towards the real foot plants
    const bobY = -Math.cos(this.bobPhase * 2) * 0.026 * amp, bobX = Math.sin(this.bobPhase) * 0.02 * amp;

    // dribble view: dips towards the ball at your feet, rises again as soon as you charge, look up, or focus
    const b = s.ball, near = Math.hypot(b.p[0] - me.p[0], b.p[2] - me.p[2]) < 2 && b.p[1] < me.p[1] + 0.7 && (b.owner === id || (b.owner < 0 && b.lastTouch === id));
    this.dribHold = near ? 0.35 : this.dribHold - dt;
    const busy = me.charge > 0.02 || me.act === 'charge' || me.act === 'powerup' || me.act === 'power' || inp.focus || inp.isDown('shoot') || (s.phase !== 'play' && s.phase !== 'golden' && s.phase !== 'kickoff');
    // (a slight crouch and a wider lens do half of the work, so that you still see upfield)
    // as deep as it takes to keep the ball in the lower part of the picture: little while sprinting (the ball runs ahead), more when you stand over it
    const down = Math.atan2(1.6, Math.hypot(b.p[0] - me.p[0], b.p[2] - me.p[2])) - Math.atan(0.7 * Math.tan((base * Math.PI) / 360)), set = S.dribbleView ?? 0.6;
    const dip0 = this.dribHold > 0 && !busy ? clamp(down, 0, 0.67 * set) * (1 - smooth(0.12, 0.4, this.fpPitch)) : 0, tilt0 = this.drib.to(dip0, dt, busy ? 11 : 4.5), dr = set > 0 ? clamp(tilt0 / 0.4, 0, 1) : 0;

    // roll: lean into strafes, tilt away from the wall on wall-runs
    let roll = -clamp(lat / 8, -1, 1) * 0.024;
    if (me.wall > 0) { const dx = HALF_L - Math.abs(me.p[0]), dz = HALF_W - Math.abs(me.p[2]), nx = dx < dz ? Math.sign(me.p[0]) : 0, nz = dx < dz ? 0 : Math.sign(me.p[2]); roll = (-nx * cy + nz * sy) * 0.21; }
    if (me.act === 'knockdown' || me.act === 'getup') roll = 0.16 * (me.actVar < 0 ? -1 : 1);
    const r = this.roll.to(roll, dt) + this.tilt.step(dt) * 0.9 - bobX * 0.35;

    const ix = clamp(this.inX.step(dt), -0.3, 0.3), iz = clamp(this.inZ.step(dt), -0.3, 0.3), dip = this.dip.step(dt), nod = this.nod.step(dt), pun = this.punch.step(dt);
    let x = me.p[0] + ix + this.off.x.x - cy * bobX, y = me.p[1] + this.off.y.x + bobY + clamp(dip, -0.55, 0.25) - 0.12 * dr, z = me.p[2] + iz + this.off.z.x + sy * bobX;

    // keep the lens out of other bodies, posts, the net and the ground (through a spring: running through a crowd must not make the view twitch)
    let px = 0, pz = 0;
    for (let i = 0; i < s.players.length; i++) {
      if (i === id) continue; const o = s.players[i], dy = y - o.p[1]; if (dy < -0.1 || dy > 2) continue;
      const dx = x - o.p[0], dz = z - o.p[2], d = Math.hypot(dx, dz); if (d < 0.5 && d > 1e-3) { const k = (0.5 - d) / d; px += dx * k; pz += dz * k; }
    }
    for (let i = 0; i < 4; i++) { const dx = x - (i & 1 ? HALF_L : -HALF_L), dz = z - (i & 2 ? GOAL_HALF_W : -GOAL_HALF_W); const d = Math.hypot(dx, dz); if (d < 0.26 && d > 1e-3 && y < GOAL_H + 0.1) { const k = (0.26 - d) / d; px += dx * k; pz += dz * k; } }
    x += this.pushX.to(clamp(px, -0.4, 0.4), dt); z += this.pushZ.to(clamp(pz, -0.4, 0.4), dt);
    const maxX = Math.abs(z) < GOAL_HALF_W - 0.1 && y < GOAL_H ? HALF_L + GOAL_DEPTH - 0.35 : HALF_L + 0.25; x = clamp(x, -maxX, maxX); z = clamp(z, -HALF_W - 0.25, HALF_W + 0.25);
    p.p.set(x, Math.max(y, 0.22), z);
    p.look(yaw, clamp(this.fpPitch - tilt0 + clamp(nod, -0.08, 0.08), -1.5, 1.5), r);

    const fast = smooth(5.8, 10.5, sp); this.engine.fx.speed(this.mode === 'first' ? smooth(7, 11, sp) : 0);
    p.fov = clamp(base + this.fov.to(fast * 6 - me.charge * 5 + dr * 7, dt) + clamp(pun, -3, 6), 25, 110);
  }

  // -------------------------------------------------------------------------------------------- wide broadcast
  /** Low side-line camera with a longish lens. s = 1 is tight play; s grows until you and the ball both fit. The point of interest sits below the middle, so the stands show at the top. */
  private place(w: Pose, s: number, fx: number, fy: number, fz: number) {
    const d = 16.5 * Math.pow(s, 0.9), h = 8.3 * Math.pow(s, 0.45), z = 36.5 - 2 * Math.log1p(Math.exp((36.5 - fz - d) / 2)); w.fov = 33 + 16 * clamp((s - 1) / 1.7, -0.1, 1);
    w.p.set(fx * 0.95, h + fy, z); const a = Math.atan2(h - 0.9, z - fz) - Math.atan(0.24 * Math.tan((w.fov * Math.PI) / 360)); w.look(Math.atan2(fx - w.p.x, fz - z), -a);
  }
  /** Are both points comfortably inside the picture? */
  private fits(w: Pose, x: number, y: number, z: number) {
    const t = Math.tan((w.fov * Math.PI) / 360), v = this.tmp.set(x, y, z).sub(w.p).applyQuaternion(this.q2.copy(w.q).invert()); if (v.z > -1) return false;
    const nx = v.x / -v.z / t / this.engine.camera.aspect, ny = v.y / -v.z / t; return Math.abs(nx) < 0.8 && ny > -0.74 && ny < 0.72;
  }
  private wide(f: Frame, dt: number, hasMe: boolean) {
    const s = f.state, b = s.ball, me = hasMe ? s.players[f.me] : null, inp = this.input, w = this.wd, live = s.phase === 'play' || s.phase === 'golden';
    const lx = b.p[0] + clamp(b.v[0] * 0.3, -6, 6), lz = b.p[2] + clamp(b.v[2] * 0.2, -3, 3), bx = clamp(lx, -HALF_L, HALF_L), bz = clamp(lz, -HALF_W, HALF_W), by = clamp(b.p[1], 0, 7);
    const mx = me ? me.p[0] + (live ? Math.sin(inp.yaw) * 2 : 0) : bx, mz = me ? me.p[2] + (live ? Math.cos(inp.yaw) : 0) : bz, mid = me ? 0.5 : 0;
    const tx = clamp(mix(bx, mx, mid), -HALF_L + 3, HALF_L - 3), tz = clamp(mix(bz, mz, mid), -HALF_W + 3, HALF_W - 4);
    let z = 0.95; for (; z < 3; z += 0.08) { this.place(w, z, tx, 0, tz); if (this.fits(w, b.p[0], by, b.p[2]) && this.fits(w, bx, 0, bz) && (!me || (this.fits(w, me.p[0], me.p[1], me.p[2]) && this.fits(w, me.p[0], me.p[1] + 1.8, me.p[2])))) break; }
    z *= this.zoom; if (!this.wideInit) { this.wideInit = true; this.focus.set(tx, 0, tz); this.aimAt.set(tx, 0, tz); this.zoomS.set(z); this.zoomA.set(z); }
    const a = this.aimAt; a.to(tx, by * 0.12, tz, dt); this.focus.to(a.x.x, a.y.x, a.z.x, dt);      // two springs in a row: no jerk when the ball is struck
    const za = this.zoomA.to(z, dt, z > this.zoomA.x ? 8 : 2); this.place(w, this.zoomS.to(za, dt, 8), this.focus.x.x, this.focus.y.x, this.focus.z.x);
    inp.camYaw = WIDE_YAW;
    if (me && this.mode === 'wide') this.cursorAim(me.p[0], me.p[2], w);
  }
  private cursorTo(x: number, z: number, w: Pose) {
    const t = Math.tan((w.fov * Math.PI) / 360), a = this.engine.camera.aspect, v = this.tmp.set(x, 0, z).sub(w.p).applyQuaternion(this.q2.copy(w.q).invert());
    if (v.z < -0.1) { this.input.curX = clamp(v.x / -v.z / t / a, -0.9, 0.9); this.input.curY = clamp(v.y / -v.z / t, -0.9, 0.9); } else this.input.curX = this.input.curY = 0;
  }
  /** Cursor -> goal mouth if it points into one, otherwise a spot on the grass. */
  private cursorAim(px: number, pz: number, w: Pose) {
    const inp = this.input, t = Math.tan((w.fov * Math.PI) / 360), r = this.ray.set(inp.curX * t * this.engine.camera.aspect, inp.curY * t, -1).applyQuaternion(w.q), o = w.p;
    let x = 0, z = 0, pitch = -0.02, hit = false;
    for (let g = -1; g <= 1; g += 2) {
      const k = (g * HALF_L - o.x) / r.x; if (!(k > 0)) continue; const y = o.y + r.y * k, gz = o.z + r.z * k;
      if (y > 0 && y < GOAL_H + 0.25 && Math.abs(gz) < GOAL_HALF_W + 0.25) { x = g * HALF_L; z = gz; pitch = Math.atan2(y - EYE_H, Math.max(1, Math.hypot(x - px, z - pz))); hit = true; }
    }
    if (!hit) { const k = r.y < -0.02 ? -o.y / r.y : 200; x = clamp(o.x + r.x * k, -HALF_L - 6, HALF_L + 6); z = clamp(o.z + r.z * k, -HALF_W - 6, HALF_W + 6); }
    const dx = x - px, dz = z - pz; if (dx * dx + dz * dz > 0.5) inp.aimYaw = Math.atan2(dx, dz); inp.aimPitch = pitch;
  }

  // -------------------------------------------------------------------------------------------- cinematics
  private cine(f: Frame, dt: number, views: IPlayerView[]) {
    const s = f.state, S = this.settings(), me = f.me >= 0 ? s.players[f.me] : null, c = this.ci; let on = false, cut = false, tin = 0.25, tout = 0.35;
    if (s.phase === 'intro' && this.kind !== 'intro' && !this.skipped && S.cinematics !== false) { this.kind = 'intro'; this.cineT = 0; this.cineW = 1; this.wayI.d = NaN; }
    if (this.kind === 'none' && me && me.act === 'knockdown' && this.mode === 'first' && S.cinematics !== false) this.start('fall', f.me);
    this.cineT += dt; const t = this.cineT, who = this.who >= 0 ? s.players[this.who] : null;
    switch (this.kind) {
      case 'intro': {                                             // one long swoop over the pitch that lands inside your own head while the kick-off counts down
        const past = s.phase === 'intro' ? s.phaseT : s.phase === 'kickoff' ? FLOW.intro + s.phaseT : 99, u = clamp(past / (FLOW.intro + 0.8), 0, 1); on = u < 1 && !this.skipped; tout = 0.5; const k = smooth(0, 1, u), h = 1 - k, o = this.out, dir = me && me.team ? -1 : 1;
        const a0 = h * h * h, a1 = 3 * h * h * k, a2 = 3 * h * k * k, a3 = k * k * k, fx = me ? Math.sin(this.fpYaw) : 0, fz = me ? Math.cos(this.fpYaw) : -1;
        // starts high behind your own goal line and swings forward over your team, so that the view hardly has to turn; a keeper is reached from above (his net is behind him)
        const back = me && me.slot === 0 ? 0 : 6, up = me && me.slot === 0 ? 5 : 1.7;
        c.p.set(a0 * dir * -34 + a1 * dir * -25 + a2 * (o.p.x - fx * back) + a3 * o.p.x, a0 * 13 + a1 * 9 + a2 * (o.p.y + up) + a3 * o.p.y, a0 * -20 + a1 * 14 + a2 * (o.p.z - fz * back) + a3 * o.p.z);
        c.lookAt(mix(dir * 8, o.p.x + fx * 25, k), mix(4, 1.7, k), mix(5, o.p.z + fz * 25, k)); c.turn(o.q, smooth(0.5, 0.98, u), this.wayI); c.fov = mix(50, o.fov, k); break;
      }
      case 'power': {                                             // hero arc during the wind-up slow-mo; ends behind you, looking where you aim
        on = me !== null && (me.act === 'powerup' || t < 0.1 || (me.act === 'power' && me.actVar === 0 && !(me.hit & 1024) && !me.grounded)) && t < 2.6;      // leaping powers are worth seeing from outside until the strike
        tin = 0.2; tout = 0.28; if (!me) break;
        if (this.cineW === 0) { this.sweep = 0; this.wayP.d = NaN; } this.sweep = Math.max(this.sweep, me.act === 'powerup' ? me.actT : 0); if (me.act !== 'powerup') this.sweep += f.simDt; const yaw = this.fpYaw, k = smooth(0, 0.45, this.sweep), az = yaw + Math.PI + this.side * 2.1 * (1 - k), d = mix(2.5, 2.3, k), h = mix(0.75, 2.05, k);
        c.p.set(me.p[0] + Math.sin(az) * d, me.p[1] + h, me.p[2] + Math.cos(az) * d); c.lookAt(me.p[0], me.p[1] + mix(1.15, 1.6, k), me.p[2]); this.look.look(yaw, this.mode === 'first' ? this.fpPitch * 0.6 : 0); c.turn(this.look.q, smooth(0.35, 1, k), this.wayP); c.fov = 52; break;
      }
      case 'fall': {                                              // step out of the body: watching yourself tumble is funny, being inside is sickening
        on = me !== null && me.act === 'knockdown' && t < 3; tin = 0.3; tout = 0.45; if (!me) break;
        const a = this.fpYaw + Math.PI + 0.25; c.p.set(me.p[0] + Math.sin(a) * 3.4, me.p[1] * 0.6 + 1.9, me.p[2] + Math.cos(a) * 3.4); c.lookAt(me.p[0], me.p[1] * 0.8 + 0.5, me.p[2]); c.fov = this.fp.fov; break;
      }
      case 'goal': {                                              // see the ball hit the net first, then cut to the scorer
        on = s.phase === 'goal' && t > 1.15 && !this.skipped && who !== null; cut = true; if (!who || !on) { if (t > 1.2 || this.skipped) break; } if (!who) break;
        if (this.cineW === 0) this.az = who.body; this.orbit += dt * 0.32; const a = this.az + this.orbit, d = 4.9 + 0.5 * Math.sin(t * 0.4), v = views[this.who].bone('chest', this.tmp); this.ch.to(v.x, v.y, v.z, dt, t < 1.2 ? 1e3 : 6);
        c.p.set(this.ch.x.x + Math.sin(a) * d, Math.max(0.35, this.ch.y.x - 0.55 + 0.2 * t), this.ch.z.x + Math.cos(a) * d); c.lookAt(this.ch.x.x, this.ch.y.x + 0.5, this.ch.z.x); c.fov = 46; break;
      }
      case 'end': {
        on = s.phase === 'end' && t > 1.6 && who !== null; cut = true; if (!who) break; if (this.cineW === 0) this.az = who.body; this.orbit += dt * 0.16; const v = views[this.who].bone('chest', this.tmp); this.ch.to(v.x, v.y, v.z, dt, t < 1.65 ? 1e3 : 5);
        const a = this.az + this.orbit, d = 4.6 + 1.6 * smooth(2, 9, t); c.p.set(this.ch.x.x + Math.sin(a) * d, 1.1 + 0.9 * smooth(2, 9, t), this.ch.z.x + Math.cos(a) * d); c.lookAt(this.ch.x.x, this.ch.y.x + 0.1, this.ch.z.x); c.fov = 44; break;
      }
      default: this.cineW = 0; return;
    }
    if (this.kind !== 'intro') { c.p.x = clamp(c.p.x, -HALF_L - 1.2, HALF_L + 1.2); c.p.z = clamp(c.p.z, -HALF_W - 1.2, HALF_W + 1.2); }
    const was = this.cineW;
    if (cut) { this.cineW = on ? 1 : 0; this.wS.set(this.cineW); }
    else { if (was === 0) this.wS.set(0); else if (was === 1 && this.wS.x < 0.9) this.wS.set(1); let k = this.wS.to(on ? 1 : 0, dt, 3.6 / (on ? tin : tout)); if (on && k > 0.9995) k = 1; else if (!on && k < 0.0015) k = 0; this.cineW = k; }      // a spring, so that an interrupted move turns around softly
    if (cut && was !== this.cineW) this.cuts++;
    if (this.cineW > 0) this.out.blend(c, cut ? this.cineW : this.wS.x < 0 ? 0 : Math.min(1, this.cineW), this.wayC);
    if (!on && this.cineW <= 0 && !(this.kind === 'goal' && s.phase === 'goal' && !this.skipped) && !(this.kind === 'end' && s.phase === 'end')) { this.kind = 'none'; }
  }
  private look = new Pose(); private ch = new Spring3(6);
  /** 0 first .. 1 wide, between while switching */
  get switching() { return this.wideT > 0 && this.wideT < 1; }
  /** unshaken pose of this frame (tests) */
  get pose() { return this.raw; }
  get activeCine() { return this.cineW > 0 ? this.kind : 'none'; }
}
