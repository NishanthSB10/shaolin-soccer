/** OWNER: SIM. Small maths, seeded RNG and the per-step context. Module-level scratch never carries state between calls. */
import { CHARS, type CharDef } from '../chars';
import type { Act, MatchState, PlayerInput, PlayerState, SimEvent, Vec3 } from '../types';

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (x: number) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
export const wrap = (a: number) => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; };
export const hyp = (x: number, z: number) => Math.sqrt(x * x + z * z);

/** Everything one step needs. Lives in the Match, refilled every tick: nothing here is state. */
export interface Ctx { s: MatchState; ev: SimEvent[]; dt: number; inp: PlayerInput[]; training: boolean; live: boolean }

/** mulberry32 on state.rng */
export function rand(s: MatchState): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** roughly gaussian, -1..1 */
export const noise = (s: MatchState) => rand(s) + rand(s) - 1;

export const def = (p: PlayerState): CharDef => CHARS[p.char];
export const mass = (p: PlayerState) => 1 + def(p).strength * 0.7;
export const height = (p: PlayerState) => def(p).height;
export const dirOf = (p: PlayerState) => (p.team ? -1 : 1);

export function setAct(p: PlayerState, a: Act, variant = 0) { p.act = a; p.actT = 0; p.actVar = variant; p.hit = 0; }
export const key = (c: Ctx, t: string, who: number | string) => `${c.s.tick}:${t}:${who}`;
export const v3 = (a: Vec3): Vec3 => [a[0], a[1], a[2]];

/** Cinematic slow motion: strongest wins; sec is real time. */
export function slowmo(c: Ctx, to: number, sec: number) { const s = c.s; if (s.slowT <= 0 || to <= s.slowTo) { s.slowTo = to; s.slowT = Math.max(sec, 0); } }

export function giveChi(c: Ctx, p: PlayerState, n: number) {
  const s = c.s, behind = s.score[p.team] < s.score[p.team ? 0 : 1];
  p.chi = Math.min(100, p.chi + n * (behind ? 1.25 : 1));
}
