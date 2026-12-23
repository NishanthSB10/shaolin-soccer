/** OWNER: SIM. Action timing shared with the animation system. All in sim seconds (scaled by state.slow, like actT). */
import type { Act, PowerKind } from '../types';

export interface ActDef {
  dur: number;       // total length; Infinity = until something else happens
  contact: number;   // when the foot / head / hand meets the ball (or the hit window opens); -1 none
  end: number;       // hit window end (== contact for single-frame contacts)
  cancel: number;    // from here movement and new actions are free
  move: number;      // steering / speed multiplier while committed
}
const A = (dur: number, contact: number, end: number, cancel: number, move: number): ActDef => ({ dur, contact, end, cancel, move });
const INF = Infinity;
export const ACT: Record<Act, ActDef> = {
  move: A(INF, -1, -1, 0, 1), ready: A(INF, -1, -1, 0, 0), celebrate: A(INF, -1, -1, 0, 0.7), dejected: A(INF, -1, -1, 0, 0.4),
  kick: A(0.5, 0.1, 0.1, 0.26, 0.8), pass: A(0.38, 0.07, 0.07, 0.18, 0.92), lob: A(0.44, 0.09, 0.09, 0.24, 0.85),
  volley: A(0.55, 0.12, 0.12, 0.32, 0.7), bicycle: A(0.95, 0.2, 0.2, 0.8, 0.5), header: A(0.5, 0.12, 0.12, 0.28, 0.8),
  trap: A(0.22, 0, 0, 0, 0.95), charge: A(INF, -1, -1, 0, 0.88),
  tackle: A(0.46, 0.05, 0.27, 0.36, 0), slide: A(0.98, 0.03, 0.56, 0.86, 0), skill: A(0.44, -1, -1, 0.34, 0),
  jump: A(INF, -1, -1, 0, 1), windstep: A(0.45, -1, -1, 0, 1), wallrun: A(INF, -1, -1, 0, 1), fall: A(INF, -1, -1, 0, 1), land: A(0.2, -1, -1, 0, 0.85),
  stagger: A(0.45, -1, -1, 0.45, 0.25), knockdown: A(INF, -1, -1, INF, 0), getup: A(0.5, -1, -1, 0.42, 0.15),
  dive: A(1.05, 0.03, 0.7, 0.95, 0), catch: A(0.28, 0, 0, 0.28, 0.25), hold: A(INF, -1, -1, 0, 0.62), throw: A(0.5, 0.16, 0.16, 0.34, 0.4),
  powerup: A(0.95, -1, -1, INF, 0.4), power: A(1, 0.2, 0.2, 0.6, 0.3),
};

/** Seconds of wind-up with the ball before a release is possible; holding POWER keeps aiming until ACT.powerup.dur. */
export const WINDUP = 0.55;
/** Offensive power (act 'power', actVar 0): ball leaves at `contact`. Defensive (actVar 1): active from `on` to `off`. */
export const POWER: Record<Exclude<PowerKind, 'none'>, { contact: number; dur: number; on: number; off: number; defDur: number }> = {
  dragon: { contact: 0.14, dur: 0.6, on: 0, off: 0.42, defDur: 0.5 },
  cyclone: { contact: 0.45, dur: 0.95, on: 0, off: 0.9, defDur: 1.0 },
  comet: { contact: 0.62, dur: 1.0, on: 0.4, off: 0.7, defDur: 0.85 },
  quake: { contact: 0.34, dur: 0.75, on: 0, off: 1.5, defDur: 1.55 },
  vortex: { contact: 0.24, dur: 0.65, on: 0, off: 0.95, defDur: 1.0 },
  palm: { contact: 0.16, dur: 0.6, on: 0.05, off: 1.0, defDur: 1.1 },
};
/** Moment of the quake stomp (shock event) inside its power act. */
export const QUAKE_STOMP = 0.16;
export const POWER_COST = { shot: 100, def: 60 };
/** Distance per footstep at a given speed. */
export const strideLen = (speed: number) => 0.62 + 0.135 * speed;
