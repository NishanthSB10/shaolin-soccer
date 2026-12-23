import { DT, NUM_PLAYERS, type MatchState, type PlayerInput } from '@ds/shared';

/** Deep copy into an existing object of the same shape without allocating. Handles fields the sim may add later. */
export function copyInto<T extends object>(dst: T, src: T): T {
  const d = dst as Record<string, unknown>, s = src as Record<string, unknown>;
  for (const k in s) {
    const v = s[k];
    if (v !== null && typeof v === 'object') {
      const o = d[k];
      if (o !== null && typeof o === 'object') copyInto(o as object, v as object); else d[k] = structuredClone(v);
    } else d[k] = v;
  }
  return dst;
}

export const blankInput = (): PlayerInput => ({ seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0, curl: 0 });
export function copyInput(d: PlayerInput, s: PlayerInput): PlayerInput {
  d.seq = s.seq; d.mx = s.mx; d.mz = s.mz; d.yaw = s.yaw; d.pitch = s.pitch; d.btn = s.btn; d.curl = s.curl; return d;
}

export const wrap = (a: number): number => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; };
export const lerpAngle = (a: number, b: number, k: number): number => a + wrap(b - a) * k;

/** A jump this long within one tick is a teleport (kickoff reset): cut to it instead of gliding there. */
const TELEPORT = 2.5;

/** view = prev..cur at k. Discrete fields come from cur, positions and angles are blended. */
export function interpolate(view: MatchState, prev: MatchState, cur: MatchState, k: number): void {
  copyInto(view, cur);
  if (cur.tick !== prev.tick) {
    const h = 1 - k;
    for (let i = 0; i < NUM_PLAYERS; i++) {
      const v = view.players[i], a = prev.players[i], b = cur.players[i];
      const jump = Math.abs(a.p[0] - b.p[0]) + Math.abs(a.p[1] - b.p[1]) + Math.abs(a.p[2] - b.p[2]) > TELEPORT;
      if (!jump) for (let c = 0; c < 3; c++) { v.p[c] = a.p[c] * h + b.p[c] * k; v.v[c] = a.v[c] * h + b.v[c] * k; }
      v.yaw = lerpAngle(a.yaw, b.yaw, k); v.body = lerpAngle(a.body, b.body, k); v.pitch = a.pitch * h + b.pitch * k;
      // continuous clocks: keep animation time smooth between ticks
      if (a.act === b.act && b.actT > a.actT) v.actT = a.actT * h + b.actT * k; else v.actT = Math.max(0, b.actT - h * DT * cur.slow);
      v.charge = b.charge >= a.charge ? a.charge * h + b.charge * k : b.charge;
    }
    const v = view.ball, a = prev.ball, b = cur.ball;
    if (Math.abs(a.p[0] - b.p[0]) + Math.abs(a.p[1] - b.p[1]) + Math.abs(a.p[2] - b.p[2]) < TELEPORT)
      for (let c = 0; c < 3; c++) v.p[c] = a.p[c] * h + b.p[c] * k;
    v.heat = a.heat * h + b.heat * k;
    view.slow = prev.slow * h + cur.slow * k;
    if (cur.phase === prev.phase) view.phaseT = prev.phaseT * h + cur.phaseT * k;
    view.clock = cur.phase === prev.phase ? prev.clock * h + cur.clock * k : cur.clock;
  }
}
