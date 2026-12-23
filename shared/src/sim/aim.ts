/** OWNER: SIM. Turning "where the camera looks" into kicks and pass targets. */
import { BALL_R, BOX_L, EYE_H, GOAL_H, GOAL_HALF_W, HALF_L, HALF_W, PLAYER_H, POST_R, TEAM_SIZE } from '../constants';
import type { MatchState, PlayerState, Vec3 } from '../types';
import { clamp, dirOf, height, hyp, wrap } from './util';

/** Point the crosshair is on: goal plane / barrier / ground in front. Low aim towards the goal line becomes a low ball at that heading. Returns true if it is inside the opponents' goal mouth. */
export function lookPoint(p: PlayerState, yaw: number, pitch: number, out: Vec3): boolean {
  const cp = Math.cos(pitch), dx = Math.sin(yaw) * cp, dz = Math.cos(yaw) * cp, dy = Math.sin(pitch), ey = p.p[1] + EYE_H * height(p) / PLAYER_H;
  const tx = dx > 1e-4 ? (HALF_L - p.p[0]) / dx : dx < -1e-4 ? (-HALF_L - p.p[0]) / dx : 1e9, tz = dz > 1e-4 ? (HALF_W - p.p[2]) / dz : dz < -1e-4 ? (-HALF_W - p.p[2]) / dz : 1e9;
  const t = Math.max(0.5, Math.min(tx, tz)); let y = ey + dy * t;
  out[0] = p.p[0] + dx * t; out[2] = p.p[2] + dz * t;
  if (y < BALL_R * 2) y = BALL_R * 2;
  out[1] = y;
  return tx < tz && dx * dirOf(p) > 0 && Math.abs(out[2]) < GOAL_HALF_W && y < GOAL_H;
}
/** Pull an aim point near the opponents' goal inside it (powers only). */
export function assistGoal(p: PlayerState, a: Vec3, margin: number): boolean {
  const gx = dirOf(p) * HALF_L; if (Math.abs(a[0] - gx) > 0.6 || Math.abs(a[2]) > GOAL_HALF_W + margin || a[1] > GOAL_H + margin) return false;
  const m = BALL_R + POST_R + 0.22; a[0] = gx; a[1] = clamp(a[1], 0.25, GOAL_H - m); a[2] = clamp(a[2], -GOAL_HALF_W + m, GOAL_HALF_W - m); return true;
}

/** Seconds a ground pass launched at v0 needs for d metres. */
export function rollTime(d: number, v0: number): number {
  let v = v0, x = 0, t = 0; const h = 1 / 30;
  while (x < d && t < 3) { const k = clamp((v - 11) / 8, 0, 1), cd = 0.45 - 0.25 * k * k * (3 - 2 * k); v -= (0.6 + 0.045 * v + 0.053 * cd * v * v) * h; if (v < 1.5) v = 1.5; x += v * h; t += h; }
  return t - (x - d) / v;
}
export const passSpeed = (d: number) => clamp(9.5 + d * 0.55, 10.5, 25);

/** Opponent close to the straight line from a to b (0 free .. 1 blocked). */
function laneBlocked(s: MatchState, team: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1; let worst = 0;
  for (let i = 0; i < s.players.length; i++) {
    const o = s.players[i]; if (o.team === team) continue;
    const t = ((o.p[0] - ax) * dx + (o.p[2] - az) * dz) / l2; if (t < 0.05 || t > 0.98) continue;
    const ex = ax + dx * t - o.p[0], ez = az + dz * t - o.p[2], d = Math.sqrt(ex * ex + ez * ez), k = 1 - d / (0.8 + t * 1.2); if (k > worst) worst = k;
  }
  return worst;
}
/** Team-mate a PASS / LOB by player `id` would go to right now (nearest the crosshair, nudged by calls, distance and blocked lanes), -1 = none. */
export function passTarget(s: MatchState, id: number, yaw?: number, lob = false): number {
  const p = s.players[id]; if (!p) return -1; const y = yaw ?? p.yaw, base = p.team * TEAM_SIZE; let best = -1, bc = 1.15;
  for (let i = base; i < base + TEAM_SIZE; i++) {
    if (i === id) continue; const m = s.players[i], dx = m.p[0] - p.p[0], dz = m.p[2] - p.p[2], d = hyp(dx, dz); if (d < 1.2) continue;
    const a = Math.abs(wrap(Math.atan2(dx, dz) - y)); if (a > 1.05) continue;
    let cost = a + Math.abs(d - 14) * 0.007 - (m.call > 0 ? 0.3 : 0) + (m.slot === 0 ? 0.2 : 0) + (m.stun > 0 ? 0.3 : 0);
    if (!lob) cost += laneBlocked(s, p.team, p.p[0], p.p[2], m.p[0], m.p[2]) * 0.16;
    if (cost < bc) { bc = cost; best = i; }
  }
  return best;
}
export const inBox = (p: PlayerState) => p.p[0] * -dirOf(p) > HALF_L - BOX_L && Math.abs(p.p[2]) < 10;
