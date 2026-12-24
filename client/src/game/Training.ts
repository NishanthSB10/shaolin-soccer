/** Free practice: a keeper in goal, one team-mate to pass to, endless chi, no clock, and a short course of prompts. */
import { AWAY_LINEUP, CHARS, CHI_MAX, DEFAULT_LINEUP, HALF_L, type CharId, type MatchSetup, type MatchState, type PlayerState, type SimEvent, type StadiumId } from '@ds/shared';
import type { HudPrompt, Settings } from '../contracts';
import { boundTo, isSimple, keyLabel, type Action } from './bindings';

const ME = 1, MATE = 2, RIVAL = 6, KEEPER = 5;
interface Lesson { title: string; text: string; setup?: 'rival' | 'toss'; hit?(e: SimEvent): boolean; watch?(t: Training, p: PlayerState, s: MatchState, dt: number): boolean }

export function trainingSetup(char: CharId, name: string, stadium: StadiumId): MatchSetup {
  return { seed: 7, duration: 600, difficulty: 1, stadium, training: true, slots: [...DEFAULT_LINEUP, ...AWAY_LINEUP].map((c, i) => ({ char: i === ME ? char : c, name: i === ME ? name : CHARS[c].name, bot: i === KEEPER })) };
}
export class Training {
  readonly me = ME; prompt: HudPrompt; switchedCam = false; curl = 0;
  /** placed the player: the app turns the view */
  onPlace: (yaw: number) => void = () => {};
  private i = 0; private doneT = -1; private dist = 0; private idle = 0; private goalT = 0; private heldT = 0; private lessonT = 0; private looseT = 0; private L: Lesson[]; private toPlace = true;
  constructor(private set: Settings, private char: CharId) { this.L = this.lessons(); this.prompt = { title: '', text: '', step: 1, steps: this.L.length, done: false }; this.show(); }
  /** keys or controls were changed in the pause menu */
  refresh() { this.L = this.lessons(); this.i = Math.min(this.i, this.L.length); if (this.prompt.steps) this.prompt.steps = this.L.length; const l = this.L[this.i]; if (l) { this.prompt.title = l.title; this.prompt.text = l.text; this.prompt.step = this.i + 1; } }
  private lessons(): Lesson[] {
    const set = this.set, char = this.char, easy = isSimple(set), k = (a: Action) => keyLabel(boundTo(set, a)), kick = (e: SimEvent, ...kinds: string[]) => e.t === 'kick' && e.who === ME && kinds.includes(e.kind), C = CHARS[char];
    if (easy) return [
      { title: 'Run', text: `${k('left')} ${k('forward')} ${k('back')} ${k('right')} to run. Run into the ball and it stays at your feet.`, watch: (t, p, s, dt) => (t.dist += s.ball.lastTouch === ME && Math.hypot(s.ball.p[0] - p.p[0], s.ball.p[2] - p.p[2]) < 2 ? Math.hypot(p.v[0], p.v[2]) * dt : 0) > 9 },
      { title: 'Shoot', text: `Hold ${k('shoot')} and let go. It aims at the goal by itself.`, hit: e => kick(e, 'shot') },
      { title: 'Score', text: 'Hold an arrow while you shoot to pick the corner.', hit: e => e.t === 'goal' && e.team === 0 },
      { title: 'Pass', text: `Tap ${k('pass')}. The ball goes to the team-mate you run towards.`, hit: e => kick(e, 'pass') },
      { title: 'Lob', text: `Hold ${k('pass')} to play it over everyone.`, hit: e => kick(e, 'lob') },
      { title: 'Win the ball', text: `Run at the rival and press ${k('shoot')} to tackle.`, setup: 'rival', hit: e => (e.t === 'tackle' && e.who === ME) || (e.t === 'steal' && e.who === ME) },
      { title: 'Dodge', text: `With the ball, ${k('tackle')} spins you past a tackle.`, hit: e => e.t === 'dodge' && e.who === ME },
      { title: C.powerName, text: `When the ring is full, hold ${k('power')} with the ball.`, hit: e => e.t === 'power' && e.who === ME },
    ];
    return [
      { title: 'Move', text: `${k('forward')} ${k('left')} ${k('back')} ${k('right')} to run. The mouse looks around.`, watch: (t, p, _s, dt) => (t.dist += Math.hypot(p.v[0], p.v[2]) * dt) > 9 },
      { title: 'Sprint', text: `Hold ${k('sprint')} while running.`, watch: (t, p, _s, dt) => (t.dist += Math.hypot(p.v[0], p.v[2]) > 6.6 ? dt : 0) > 1 },
      { title: 'Dribble', text: 'Run into the ball: it stays at your feet. Sprinting pushes it further ahead.', watch: (t, p, s, dt) => (t.dist += s.ball.lastTouch === ME && Math.hypot(s.ball.p[0] - p.p[0], s.ball.p[2] - p.p[2]) < 2 ? Math.hypot(p.v[0], p.v[2]) * dt : 0) > 9 },
      { title: 'Shoot', text: `Hold ${k('shoot')} to charge, release to shoot. ${k('reset')} brings the ball back.`, hit: e => kick(e, 'shot') },
      { title: 'Beat the keeper', text: 'Pick a corner with the direction keys or the mouse. A longer hold hits harder but climbs more.', hit: e => e.t === 'goal' && e.team === 0 },
      { title: 'Bend it', text: `Swipe the mouse sideways while you release ${k('shoot')}.`, hit: e => kick(e, 'shot', 'volley') && Math.abs(this.curl) > 0.3 },
      { title: 'Pass', text: `Face your team-mate and tap ${k('pass')}.`, hit: e => kick(e, 'pass') },
      { title: 'Lob', text: `${k('lob')} or ${k('lob2')} chips the ball over everyone.`, hit: e => kick(e, 'lob') },
      { title: 'Wind step', text: `Jump with ${k('jump')}, then press it again in the air.`, hit: e => e.t === 'jump' && e.who === ME && e.wind },
      { title: 'Volley', text: `Hit ${k('shoot')} while the ball is in the air. ${k('reset')} tosses another one.`, setup: 'toss', hit: e => kick(e, 'volley', 'bicycle', 'header') },
      { title: 'Win the ball', text: `Sprint at the rival and slide with ${k('tackle')}.`, setup: 'rival', hit: e => (e.t === 'tackle' && e.who === ME) || (e.t === 'steal' && e.who === ME) },
      { title: 'Dodge', text: `${k('skill')} spins you past a tackle. Nobody can touch you for a moment.`, hit: e => e.t === 'dodge' && e.who === ME },
      { title: C.powerName, text: `Your chi is full. Take the ball and hold ${k('power')}. ${C.powerDesc}`, hit: e => e.t === 'power' && e.who === ME },
      { title: 'Run on the wall', text: `Sprint at the edge of the pitch and jump into the barrier.`, watch: (_t, p) => p.wall > 0 },
      { title: 'Three views', text: `${k('camera')} switches between behind your player, the side-line and your own eyes.`, watch: t => t.switchedCam },
    ];
  }
  private show() {
    const l = this.L[this.i], p = this.prompt; p.done = false; this.dist = 0; this.lessonT = 0; this.switchedCam = false;
    if (l) { p.title = l.title; p.text = l.text; p.step = this.i + 1; if (l.setup) this.toPlace = true; }
    else { p.title = 'You are ready'; p.text = 'Practise as long as you like. Press Esc to leave.'; p.step = p.steps = 0; }
  }
  /** Reset key */
  reset() { this.toPlace = true; }
  onEvent(e: SimEvent) { if (this.doneT < 0 && this.L[this.i]?.hit?.(e)) this.doneT = 0; }

  beforeTick(s: MatchState) {
    const p = s.players[ME], b = s.ball, dt = 1 / 60; s.clock = s.duration; p.chi = CHI_MAX; p.stamina = Math.max(p.stamina, 0.35);
    if (s.phase === 'goal') { if ((this.goalT += dt) > 1.8) { s.phase = 'play'; s.phaseT = 0; s.slow = 1; this.toPlace = true; } } else { this.goalT = 0; if (s.phase !== 'play') { s.phase = 'play'; s.phaseT = 0; } }
    const rival = this.L[this.i]?.setup === 'rival';
    for (const q of s.players) {
      if (q.id === ME || q.id === KEEPER) continue; const show = q.id === MATE || (q.id === RIVAL && rival);
      const x = q.id === MATE ? 17 : show ? 6 : -HALF_L + 1.2, z = q.id === MATE ? -11 : show ? 0 : (q.id % 2 ? 1 : -1) * (7 + (q.id >> 1) * 1.8);
      if (show && q.act !== 'move' && q.act !== 'ready') continue;                          // let tumbles play out
      if (Math.hypot(q.p[0] - x, q.p[2] - z) > (show ? 2.5 : 0.05)) { q.p[0] = x; q.p[2] = z; q.p[1] = 0; q.v[0] = q.v[1] = q.v[2] = 0; } q.yaw = q.body = Math.atan2(p.p[0] - q.p[0], p.p[2] - q.p[2]);
    }
    // the team-mate plays it back to you; anybody else who keeps the ball gives it up
    if (rival && this.doneT < 0 && b.owner < 0 && Math.hypot(b.p[0] - p.p[0], b.p[2] - p.p[2]) > 2.5) { if ((this.looseT += dt) > 1.2) { this.looseT = 0; this.toPlace = true; } } else this.looseT = 0;   // the rival lost it by accident: start over
    this.heldT = b.owner >= 0 && b.owner !== ME && !(rival && b.owner === RIVAL) ? this.heldT + dt : 0;
    if (this.heldT > 0.9 && b.owner === MATE) {
      const q = s.players[MATE], dx = p.p[0] + p.v[0] * 0.5 - b.p[0], dz = p.p[2] + p.v[2] * 0.5 - b.p[2], d = Math.hypot(dx, dz) || 1, v = d < 2.5 ? 5 : 10 + d * 0.42;
      b.owner = -1; b.v[0] = dx / d * v; b.v[1] = 0.6; b.v[2] = dz / d * v; b.lastTouch = MATE; q.act = 'pass'; q.actT = 0; q.actDir = q.yaw; q.cd = 0.8; this.heldT = 0;
    } else if (this.heldT > 2.5) this.toPlace = true;
    const far = Math.hypot(b.p[0] - p.p[0], b.p[2] - p.p[2]); this.idle = far > 6 && Math.hypot(b.v[0], b.v[2]) < 1.5 ? this.idle + dt : 0;
    if (this.idle > 2.5 && !rival) this.toPlace = true;
    if (this.toPlace) { this.toPlace = false; this.idle = 0; this.place(s, p, rival); }
    if (this.doneT >= 0) { this.prompt.done = true; if ((this.doneT += dt) > 1.1) { this.doneT = -1; this.i++; this.show(); } }
    else if (this.L[this.i]?.watch?.(this, p, s, dt)) this.doneT = 0;
    else if (this.L[this.i] && (this.lessonT += dt) > 60) { this.i++; this.show(); }               // never stuck on a lesson: a minute is enough
  }
  private place(s: MatchState, p: PlayerState, rival: boolean) {
    const b = s.ball, toss = this.L[this.i]?.setup === 'toss', first = s.tick < 2;
    if (first || Math.abs(p.p[2]) > 19 || p.p[0] > HALF_L - 7 || rival || toss) { p.p[0] = rival ? -3 : 13; p.p[1] = 0; p.p[2] = 0; p.v[0] = p.v[1] = p.v[2] = 0; p.yaw = p.body = Math.PI / 2; this.onPlace(Math.PI / 2); }
    const f = 1.5, sx = Math.sin(p.yaw), sz = Math.cos(p.yaw); b.v[0] = b.v[1] = b.v[2] = b.w[0] = b.w[1] = b.w[2] = 0; b.owner = -1; b.power = 'none'; b.powerT = 0; b.heat = 0; b.lastTouch = ME;
    if (rival) { b.p[0] = 5.3; b.p[1] = 0.11; b.p[2] = 0; b.owner = RIVAL; b.lastTouch = RIVAL; } else if (toss) { b.p[0] = p.p[0] + sx * 3.4; b.p[1] = 1.2; b.p[2] = p.p[2] + sz * 3.4; b.v[0] = -sx * 1.9; b.v[1] = 7.2; b.v[2] = -sz * 1.9; }
    else { b.p[0] = p.p[0] + sx * f; b.p[1] = 0.11; b.p[2] = p.p[2] + sz * f; }
  }
}
