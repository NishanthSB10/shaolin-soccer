/** Third person and wide view: play with the keys alone. Turns "which way on the screen" into the sim's look direction and stick, once per tick.
 *  You face the way you run. Shots go to the goal by themselves: the direction key (or the mouse, while charging) picks the spot. Passes go to the team-mate in the direction you press. */
import { BOX_L, BTN, CHARS, EYE_H, GOAL_H, GOAL_HALF_W, HALF_L, PLAYER_H, TEAM_SIZE, passTarget, type MatchState, type PlayerInput } from '@ds/shared';
import { clamp, wrap } from './spring';

const DT = 1 / 60, TURN = 15, KEEP = 0.4;                         // facing follows the keys at up to 15 rad/s; an aim stays for 0.4 s after the button is released (balls in the air)
const STRIKE = new Set(['kick', 'pass', 'lob', 'volley', 'header', 'bicycle', 'throw']);
export class Steer {
  /** facing sent to the sim */
  yaw = 0; pitch = 0;
  /** a shot is being aimed: the mouse moves the spot instead of the camera */
  aiming = false;
  /** where the shot will go (world), valid while `aiming` */
  readonly spot: [number, number, number] = [0, 0, 0];
  private shotT = 0; private passT = 0; private lob = false; private u = 0; private mu = 0; private mv = 0; private me = -1; private wx = 0; private wz = 0; private still = 0;

  reset(yaw: number) { this.yaw = yaw; this.pitch = 0; this.aiming = false; this.shotT = this.passT = this.mu = this.mv = this.still = 0; }

  /** `eyes`: first person, where you face where you look instead of where you run. `out` arrives with the stick relative to the screen (mx right, mz up) and leaves relative to the facing. `mouse` = movement since the last tick (right, up), radians-ish; used up while aiming. */
  apply(out: PlayerInput, s: MatchState, me: number, camYaw: number, mouse: [number, number], eyes = false) {
    if (me < 0) return; const p = s.players[me], b = s.ball; if (me !== this.me) { this.me = me; this.reset(p.yaw); }
    const cs = Math.sin(camYaw), cc = Math.cos(camYaw), l = Math.hypot(out.mx, out.mz);
    let wx = cs * out.mz - cc * out.mx, wz = cc * out.mz + cs * out.mx; const moving = l > 0.15; if (moving) { this.wx = wx / l; this.wz = wz / l; this.still = 0; } else this.still += DT;
    const mine = b.owner === me, bx = b.p[0] - p.p[0], bz = b.p[2] - p.p[2], bd = Math.hypot(bx, bz), coming = mine || b.passTo === me || (b.owner < 0 && bd < 6), dir = p.team ? -1 : 1, cast = p.act === 'powerup' || p.act === 'power';

    // ---- running onto the ball: keys only know eight directions, so when you run roughly at it, you run onto it. A pass to you is met even without a key.
    const foe = b.owner >= 0 && s.players[b.owner].team !== p.team, help = !mine && p.grounded && bd > 0.5 && !(out.btn & (BTN.TACKLE | BTN.SHOOT)) && (b.passTo === me ? bd < 30 : foe ? bd < 9 : b.owner < 0 && bd < 16);
    if (help && (moving || (b.passTo === me && b.p[1] < 6))) {
      let t = bd / 8; for (let i = 0; i < 3; i++) t = Math.min(1.6, Math.hypot(bx + b.v[0] * t * 0.85, bz + b.v[2] * t * 0.85) / 8.5);
      const ax = bx + b.v[0] * t * 0.85, az = bz + b.v[2] * t * 0.85, ad = Math.hypot(ax, az), a = Math.atan2(ax, az), off = moving ? Math.abs(wrap(a - Math.atan2(this.wx, this.wz))) : 0;
      if (ad > 0.35 && off < (foe ? 0.5 : 0.75)) { const k = moving ? l : Math.min(1, ad / 1.5); wx = Math.sin(a) * k; wz = Math.cos(a) * k; if (moving) { this.wx = Math.sin(a); this.wz = Math.cos(a); } }
    }

    // ---- shot
    const wantShot = coming && (out.btn & (mine ? BTN.SHOOT | BTN.POWER : BTN.SHOOT)) !== 0;
    if (wantShot) { if (this.shotT <= 0) { this.mu = this.mv = 0; this.u = this.open(s, p.p[2], dir); } this.shotT = KEEP; this.passT = 0; }
    else if (this.shotT > 0) this.shotT = cast ? KEEP : STRIKE.has(p.act) ? 0 : this.shotT - DT;
    this.aiming = this.shotT > 0 && (coming || cast);
    if (this.aiming) {
      // the mouse nudges the spot; without it the keys choose a corner, and no key means the side the keeper leaves open
      this.mu = clamp(this.mu + (cs * mouse[0] + cc * mouse[1]) * 3, -2, 2); this.mv = clamp(this.mv + Math.abs(cs) * mouse[1] * 2.2, -0.9, 1.1);
      const want = moving && Math.abs(this.wz) > 0.3 ? Math.sign(this.wz) * 0.68 : moving ? this.u : this.open(s, p.p[2], dir); this.u += clamp(want - this.u, -6 * DT, 6 * DT);
      const gz = clamp(this.u + this.mu, -0.9, 0.9) * GOAL_HALF_W; if (Math.abs(this.u + this.mu) > 0.9) this.mu = clamp(this.u + this.mu, -0.9, 0.9) - this.u;
      const gy = clamp(0.55 + 1.05 * p.charge + this.mv, 0.25, GOAL_H - 0.4);
      this.spot[0] = dir * HALF_L; this.spot[1] = gy; this.spot[2] = gz;
      const dx = this.spot[0] - p.p[0], dz = gz - p.p[2], ey = p.p[1] + EYE_H * CHARS[p.char].height / PLAYER_H; this.yaw = Math.atan2(dx, dz); this.pitch = Math.atan2(gy - ey, Math.max(1, Math.hypot(dx, dz)));
    } else {
      this.pitch = eyes ? out.pitch : 0;
      // ---- pass: always at somebody
      if (coming && out.btn & (BTN.PASS | BTN.LOB)) { this.passT = KEEP; this.lob = (out.btn & BTN.LOB) !== 0; } else this.passT = STRIKE.has(p.act) || !coming ? 0 : this.passT - DT;
      const t = this.passT > 0 ? this.target(s, me, this.lob) : -1;
      if (t >= 0) { const m = s.players[t]; this.yaw = Math.atan2(m.p[0] - p.p[0], m.p[2] - p.p[2]); }
      else if (eyes) this.yaw = camYaw;
      else {
        // ---- facing: the way you run; on the spot, the ball. A keeper in his box never turns his back on it.
        const guard = p.slot === 0 && !mine && p.p[0] * -dir > HALF_L - BOX_L && bd > 1, toBall = !mine && bd > 0.8 && (guard || cast || (out.btn & BTN.POWER) !== 0 || (!moving && this.still > 0.12));
        const want = toBall ? Math.atan2(bx, bz) : moving ? Math.atan2(this.wx, this.wz) : this.yaw, e = wrap(want - this.yaw), step = Math.abs(e) * (1 - Math.exp(-18 * DT)) + 0.02;
        this.yaw = wrap(this.yaw + clamp(e, -Math.min(step, TURN * DT), Math.min(step, TURN * DT)));
        // ---- a tackle pressed roughly at the ball goes to the ball
        if (out.btn & BTN.TACKLE && !mine && bd < 4 && bd > 0.3) { const a = Math.atan2(bx + b.v[0] * 0.12, bz + b.v[2] * 0.12); if (!moving || Math.abs(wrap(a - Math.atan2(this.wx, this.wz))) < 1.2) { const k = Math.max(l, 0.3); wx = Math.sin(a) * k; wz = Math.cos(a) * k; } }
      }
    }
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw); out.mz = wx * sy + wz * cy; out.mx = -wx * cy + wz * sy; out.yaw = this.yaw; out.pitch = this.pitch;
  }
  /** Who gets a pass now: the direction you press (or face), and if nobody is there the closest direction with somebody. */
  target(s: MatchState, me: number, lob: boolean): number {
    const y = this.still < 0.15 ? Math.atan2(this.wx, this.wz) : this.yaw; let t = passTarget(s, me, y, lob); if (t >= 0) return t;
    const p = s.players[me]; let best = 9; for (let i = p.team * TEAM_SIZE; i < (p.team + 1) * TEAM_SIZE; i++) { if (i === me) continue; const m = s.players[i], dx = m.p[0] - p.p[0], dz = m.p[2] - p.p[2], d = Math.hypot(dx, dz); if (d < 1.2) continue; const c = Math.abs(wrap(Math.atan2(dx, dz) - y)) + (m.slot === 0 ? 0.6 : 0) + d * 0.01; if (c < best) { best = c; t = i; } } return t;
  }
  /** the side of the goal the keeper leaves open, -1..1 of the half width */
  private open(s: MatchState, z: number, dir: number): number { const k = s.players[dir > 0 ? TEAM_SIZE : 0].p[2]; return (Math.abs(k) > 0.25 ? k > 0 : z < 0) ? -0.5 : 0.5; }
}
