/** OWNER: AI. Goalkeeper: narrows the angle, gets set, reads the shot and dives after a human reaction time, claims loose balls, starts attacks. */
import { CHARS } from '../chars';
import { BOX_L, HALF_L } from '../constants';
import type { MatchState, PlayerState } from '../types';
import { BTN } from '../types';
import { passTarget } from './aim';
import type { BotBrain } from './bots';
import { Do, STEP, clamp, dirOf, dist, inMouth, lane, space, worth, wrap, type Level, type Mind } from './botsCore';

export function keeperThink(B: BotBrain, s: MatchState, p: PlayerState, m: Mind, L: Level, dt: number): void {
  const b = s.ball, d = dirOf(p.team), gx = -d * HALF_L, v = B.ball; m.still = false; m.lx = b.p[0]; m.ly = clamp(b.p[1], 0.3, 5); m.lz = b.p[2];
  if (p.stun > 0 || p.act === 'knockdown' || p.act === 'dive' || p.act === 'getup') { m.still = true; return; }
  if (p.act === 'hold' || p.act === 'catch' || p.act === 'throw') { m.since += dt; distribute(B, s, p, m, L, d); return; }
  if (b.owner === p.id) { m.since += dt; feet(B, s, p, m, d); return; }
  m.since = 0; m.act = Do.None; m.mate = -1;
  const bu = d * b.p[0], D = dist(b.p[0], b.p[2], gx, 0), inBox = -d * p.p[0] > HALF_L - BOX_L && Math.abs(p.p[2]) < 10, theirs = b.owner >= 0 && s.players[b.owner].team !== p.team ? s.players[b.owner] : undefined;

  // --- a shot is coming
  const sp = Math.sqrt(b.v[0] * b.v[0] + b.v[2] * b.v[2]), own = b.lastTouch >= 0 && s.players[b.lastTouch].team === p.team && b.lastTouch !== p.id && sp < 12, pow = b.power !== 'none' && b.powerBy >= 0 && s.players[b.powerBy].team !== p.team;
  if (b.owner < 0 && !own && sp > 8 && ((v.goalT < 1.6 && v.goalSide === -d && inMouth(v.goalZ, v.goalY, 0.7)) || (pow && b.v[0] * d < -8))) {
    if (m.kickTick !== b.lastTouch * 100000 + (b.shotBy + 1) * 1000 + (pow ? 1 : 0)) { m.kickTick = b.lastTouch * 100000 + (b.shotBy + 1) * 1000 + (pow ? 1 : 0); m.kReact = L.kreact * (0.8 + 0.6 * B.rnd()) * (pow ? 0.35 : 1) + (B.rnd() > L.kread ? 0.16 : 0); /* a chi shot announces itself */ m.guard = B.rnd() < 0.35 + L.guard; }
    m.kReact -= dt; if (m.kReact > 0) { m.still = true; return; }
    // where it passes him
    const f = clamp((b.p[0] - p.p[0]) / ((b.p[0] - gx) || 1), 0, 1), z = pow ? b.p[2] + (b.aim[2] - b.p[2]) * f : b.p[2] + (v.goalZ - b.p[2]) * f, T = Math.abs(b.p[0] - p.p[0]) / Math.max(5, Math.abs(b.v[0])), off = z - p.p[2], reach = Math.abs(off), i = clamp(Math.round(T / STEP), 0, 20), h = v.y[i];
    if (pow && p.chi >= 60 && CHARS[p.char].power === 'palm' && m.guard && T < 0.5 && T > 0.07 && reach < 2.1) { m.inp.btn |= BTN.POWER; m.guard = false; return; }
    B.go(m, p.p[0], z, 0.6, 0.08); if (reach < 0.35 && h < 1.9 && !pow) return;                                       // straight at him: be there, hands do the rest
    const need = Math.max(0, reach - 0.75) / 6.8 + 0.1; if (p.skillCd <= 0 && inBox && (T < need + 0.1 || (T < 0.42 && reach > 0.8) || (pow && T < 0.45))) { m.inp.btn |= BTN.TACKLE; m.still = true; }
    return;
  }
  m.kickTick = -1;
  // --- come and get it: loose balls, through balls, crosses
  let foe = 9; for (let i = 0; i < 5; i++) foe = Math.min(foe, v.eta[(p.team ? 0 : 5) + i]); const at = v.at[p.id], ix = v.x[at], iz = v.z[at], mine = v.eta[p.id];
  if (b.owner < 0 && !(b.passTo >= 0 && s.players[b.passTo].team === p.team && b.passTo !== p.id) && -d * ix > HALF_L - BOX_L - (m.held ? 4 : 1) && Math.abs(iz) < 11 && mine < foe - (m.held ? 0 : 0.18) - (b.p[1] > 2 ? 0.1 : 0)) { m.held = 1; B.go(m, ix, iz, 1, 0.1); return; }
  m.held = 0; if (b.passTo === p.id) { B.go(m, ix, iz, 0.7, 0.1); return; }
  // --- smother at the feet
  if (theirs && theirs.immune <= 0 && inBox) { const bd = dist(b.p[0], b.p[2], p.p[0], p.p[2]); if (bd < 2.3 && p.skillCd <= 0 && m.tackleT <= 0) { m.tackleT = 0.3 + 0.5 * B.rnd(); if (B.rnd() < 0.45 + 0.4 * L.aggr) { m.inp.btn |= BTN.TACKLE; m.still = true; return; } } }
  // --- stand on the line from the ball to the goal, further out when it is far away or he is through alone
  let out = clamp(0.7 + (D - 12) * 0.13, 0.7, bu > 0 ? 7 : 3.6); if (theirs && D < 17) { let cover = 0; for (let i = 1; i < 5; i++) { const o = s.players[p.team * 5 + i]; if (d * o.p[0] < bu - 0.5 && Math.abs(o.p[2] - b.p[2] * 0.7) < 5) cover++; } if (!cover) out = clamp(D * 0.33, 1.2, 4.8); }
  // reads the shooter's body: leans towards where he is looking while he winds up
  const wind = theirs && (theirs.act === 'powerup' || theirs.act === 'power'), read = !theirs ? 0 : wind ? 0.75 * L.kread : theirs.act === 'charge' && D < 24 ? 0.15 * L.kread : 0, face = theirs ? Math.sin(theirs.yaw) * -d : 0; if (wind) out = Math.min(out, 1.6);
  const k = out / Math.max(out, D), tx = gx + (b.p[0] - gx) * k; let tz = clamp(b.p[2] * k * 1.05, -2.9, 2.9);
  if (read && face > 0.3) { const at = clamp(theirs!.p[2] + Math.cos(theirs!.yaw) * Math.abs(theirs!.p[0] - tx) / face, -2.8, 2.8); tz += (at - tz) * read; }
  const set = theirs && theirs.act === 'charge' && D < 24, G = dist(tx, tz, p.p[0], p.p[2]);
  B.go(m, tx, tz, G > 6 ? 1 : 0.45, set ? 0.35 : 0.22); if (set && G < 0.5 && L.kread > 0.8) m.still = true;                       // feet still when he pulls the trigger
}

/** Ball in hand: take a breath, find somebody, send it. */
function distribute(B: BotBrain, s: MatchState, p: PlayerState, m: Mind, L: Level, d: number): void {
  B.go(m, -d * (HALF_L - 7), p.p[2] * 0.7, 0.3, 0.6); if (m.mate < 0) { m.lx = 0; m.lz = 0; m.ly = 1.2; }
  if (p.act !== 'hold') return;
  if (m.nextT <= 0) {
    m.nextT = 0.25; let best = -9; for (let i = p.team * 5 + 1; i < p.team * 5 + 5; i++) {
      const o = s.players[i]; if (o.stun > 0) continue; const D = dist(o.p[0], o.p[2], p.p[0], p.p[2]), open = Math.min(7, space(s, p.team, o.p[0], o.p[2], 0.5)), g = open * 0.16 + 0.5 * lane(s, p.team, p.p[0], p.p[2], o.p[0], o.p[2], 14) + 2.2 * worth(d * o.p[0], o.p[2]) + (o.bot ? 0 : 0.45) + (o.call > 0 ? 0.6 : 0) - (D > 30 ? 0.4 : 0) - (D < 6 ? 0.5 : 0) + 0.1 * B.gauss() + (m.mate === i ? 0.12 : 0); if (g > best) { best = g; m.mate = i; }
    }
  }
  const o = s.players[m.mate]; if (!o) return; m.lx = o.p[0] + o.v[0] * 0.3; m.lz = o.p[2] + o.v[2] * 0.3; const D = dist(o.p[0], o.p[2], p.p[0], p.p[2]); m.ly = 1.5 + D * 0.08;
  const open = space(s, p.team, o.p[0], o.p[2], 0.5), wait = 0.55 + L.touch * 1.2; if (p.actT < wait || (open < 2.5 && p.actT < 2.6)) return;
  const on = Math.abs(wrap(Math.atan2(m.lx - p.p[0], m.lz - p.p[2]) - p.yaw)); if (on > 0.2 || passTarget(s, p.id, p.yaw, true) !== m.mate && p.actT < 3) return; m.inp.btn |= D > 24 ? BTN.LOB : BTN.PASS;
}
/** Ball at his feet: no heroics. */
function feet(B: BotBrain, s: MatchState, p: PlayerState, m: Mind, d: number): void {
  const press = space(s, p.team, p.p[0], p.p[2]); let best = 0.25, mate = -1; if (m.nextT <= 0) { m.nextT = 0.15; for (let i = p.team * 5 + 1; i < p.team * 5 + 5; i++) { const o = s.players[i], g = lane(s, p.team, p.p[0], p.p[2], o.p[0], o.p[2], 15) * Math.min(1, space(s, p.team, o.p[0], o.p[2]) / 4) + (o.bot ? 0 : 0.15) + (m.mate === i ? 0.1 : 0); if (g > best) { best = g; mate = i; } } m.mate = mate; }
  const o = s.players[m.mate]; if (o) { m.lx = o.p[0]; m.lz = o.p[2]; m.ly = 1; } else { m.lx = d * 5; m.lz = p.p[2] * 1.5; m.ly = 6; }
  B.go(m, p.p[0] + d * 2, p.p[2], 0.4, 0.2); const on = Math.abs(wrap(Math.atan2(m.lx - p.p[0], m.lz - p.p[2]) - p.yaw)) < 0.25; if (on && (m.since > 0.35 || press < 2.5)) m.inp.btn |= o ? BTN.PASS : BTN.LOB;
}
