/** OWNER: SIM. Match flow: intro, kickoffs, clock, goals, golden goal, end. */
import { BALL_R, GOAL_H, HALF_L, NUM_PLAYERS } from '../constants';
import type { MatchState, Phase, PlayerState, Team } from '../types';
import { endPower } from './actions';
import { dirOf, giveChi, key, setAct, slowmo, type Ctx } from './util';

export const FLOW = { intro: 3.2, kickoff: 1.6, goal: 4.4, goldenMax: 180 };
/** Ball in play (normal time or golden goal). */
export const isLive = (s: MatchState) => s.phase === 'play' || s.phase === 'golden';

const FORM: [number, number][] = [[-32.4, 0], [-9, -7], [-9, 7], [-17, -4], [-17, 4]];
export function kicker(s: MatchState): number {
  const b = s.kickoffTeam * 5; for (let i = 1; i < 5; i++) if (!s.players[b + i].bot) return b + i; return b + 1;
}
export function formation(s: MatchState, chi: boolean) {
  const k = kicker(s); let partner = -1;
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = s.players[i], d = dirOf(p); let [x, z] = FORM[p.slot];
    if (p.team === s.kickoffTeam) { if (i === k) { x = -0.75; z = 0; } else if (p.slot && partner < 0) { partner = i; x = -3; z = p.slot & 1 ? -8 : 8; } }
    p.p[0] = x * d; p.p[1] = 0; p.p[2] = z * d; p.v[0] = p.v[1] = p.v[2] = 0; p.grounded = true; setAct(p, 'ready'); p.body = d > 0 ? Math.PI / 2 : -Math.PI / 2; if (p.bot || s.tick === 0) p.yaw = p.body;
    p.stun = p.immune = p.cd = p.wall = p.charge = p.buf = p.arm = p.jumpB = p.coyote = p.air = p.call = p.skillCd = p.curl = p.gait = 0; p.stamina = Math.max(p.stamina, 0.8); if (!chi) p.chi = 0;
  }
  ballAt(s, 0, 0);
}
export function ballAt(s: MatchState, x: number, z: number) {
  const b = s.ball; b.p[0] = x; b.p[1] = BALL_R; b.p[2] = z; for (let k = 0; k < 3; k++) b.v[k] = b.w[k] = 0; b.owner = b.lastTouch = b.prevTouch = b.passTo = b.shotBy = b.powerBy = -1; b.shotT = b.powerT = b.powV = b.hits = b.heat = 0; b.power = 'none';
}
function phase(c: Ctx, ph: Phase) { const s = c.s; s.phase = ph; s.phaseT = 0; c.ev.push({ key: key(c, 'phase', ph), tick: s.tick, t: 'phase', phase: ph }); }
const whistle = (c: Ctx, kind: 'start' | 'goal' | 'end') => c.ev.push({ key: key(c, 'whistle', kind), tick: c.s.tick, t: 'whistle', kind });

/** Before the players move. real = unscaled dt */
export function flow(c: Ctx, real: number) {
  const s = c.s; s.phaseT += real;
  if (c.training) { for (const p of s.players) p.chi = 100; if (s.phase === 'goal' && s.phaseT > 2) { const k = Math.max(0, s.players.findIndex(p => !p.bot)), p = s.players[k]; phase(c, 'play'); for (const o of s.players) if (o.act === 'celebrate' || o.act === 'dejected') setAct(o, 'move'); ballAt(s, Math.max(-HALF_L + 2, Math.min(HALF_L - 12, p.p[0] + Math.sin(p.yaw) * 1.2)), Math.max(-20, Math.min(20, p.p[2] + Math.cos(p.yaw) * 1.2))); } return; }
  switch (s.phase) {
    case 'intro': if (s.phaseT >= FLOW.intro) phase(c, 'kickoff'); break;
    case 'kickoff': if (s.phaseT >= FLOW.kickoff) { phase(c, s.clock <= 0 ? 'golden' : 'play'); whistle(c, 'start'); for (const p of s.players) setAct(p, 'move'); s.ball.owner = -1; } break;
    case 'play':
      s.clock = Math.max(0, s.clock - c.dt);
      if (s.clock <= 0 && !(s.ball.owner < 0 && (s.ball.shotT > 0 || s.ball.power !== 'none')) && !s.players.some(windingUp)) {    // a shot in flight may still beat the whistle
        if (s.score[0] !== s.score[1]) finish(c); else { s.kickoffTeam = (1 - s.kickoffTeam) as Team; formation(s, true); phase(c, 'kickoff'); }
      } break;
    case 'golden': if (s.phaseT > FLOW.goldenMax) finish(c); break;
    case 'goal': if (s.phaseT >= FLOW.goal) { if (s.clock <= 0 && s.score[0] !== s.score[1]) finish(c); else { formation(s, true); phase(c, 'kickoff'); } } break;
  }
}
const windingUp = (p: PlayerState) => p.act === 'powerup' || (p.act === 'power' && p.actVar === 0 && !(p.hit & 1024));
function finish(c: Ctx) { phase(c, 'end'); whistle(c, 'end'); endPower(c); c.s.ball.owner = -1; c.s.slowT = 0; }

/** After the ball moved. */
export function checkGoal(c: Ctx) {
  const s = c.s, b = s.ball; if (!c.live || Math.abs(b.p[0]) <= HALF_L + BALL_R || b.p[1] > GOAL_H + 0.5) return;
  const team = (b.p[0] > 0 ? 0 : 1) as Team; let who = b.lastTouch, own = false;
  if (b.shotBy >= 0 && b.shotT > 0 && s.players[b.shotBy].team === team) who = b.shotBy; else if (who >= 0 && s.players[who].team !== team) { if (b.powerBy >= 0 && s.players[b.powerBy].team === team && b.shotT > 0) who = b.powerBy; else own = true; }
  s.score[team]++; s.scorer = who; s.kickoffTeam = (1 - team) as Team;
  if (who >= 0 && !own) {
    s.players[who].goals++; giveChi(c, s.players[who], 20); const a = b.lastTouch === who ? b.prevTouch : -1; if (a >= 0 && a !== who && s.players[a].team === team) { s.players[a].assists++; giveChi(c, s.players[a], 15); }
  }
  const sp = b.powV > 0 ? b.powV : Math.sqrt(b.v[0] ** 2 + b.v[1] ** 2 + b.v[2] ** 2);
  c.ev.push({ key: key(c, 'goal', team), tick: s.tick, t: 'goal', team, who, own, speed: sp, p: [b.p[0], b.p[1], b.p[2]], power: b.power });
  whistle(c, 'goal'); endPower(c); b.owner = -1; b.passTo = -1; b.shotT = 0; slowmo(c, 0.25, 0.9); phase(c, 'goal');
  for (const p of s.players) { p.arm = p.buf = p.charge = 0; if (p.act === 'hold' || p.act === 'catch' || p.act === 'charge' || p.act === 'powerup') setAct(p, 'move'); }
}
