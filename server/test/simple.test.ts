// The Simple controls against the real sim: arrows and four keys -> what the player does on the pitch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BTN, BotBrain, HALF_L, Match, bestSwitch, type PlayerInput, type SimEvent } from '@ds/shared';
import { LOB_TICKS, SimpleKeys, meaning } from '../../client/src/game/SimpleKeys';
import { Steer } from '../../client/src/game/Steer';
import { ACTIONS, EASY_KEYS, actionsFor, boundTo, keyLabel } from '../../client/src/game/bindings';
import { ballTo, inp, lab, setup } from '../../shared/test/util';

const EAST = Math.PI / 2, S_ = BTN.PASS, D_ = BTN.SHOOT, A_ = BTN.TACKLE, W_ = BTN.POWER;
function play(m: Match, n: number, raw: (i: number) => Partial<PlayerInput>, me = 1) {
  const S = new SimpleKeys(), ev: (SimEvent & { at: number })[] = [], btns: number[] = []; let asked = 0;
  for (let i = 0; i < n; i++) { const o = inp({ yaw: EAST, ...raw(i) }); o.btn = S.apply(o.btn, m.state, me, o.mx, o.mz); if (S.wantSwitch) { asked++; S.wantSwitch = false; } btns.push(o.btn); const ins: (PlayerInput | undefined)[] = []; ins[me] = o; for (const e of m.step(ins)) ev.push({ ...e, at: i }); }
  return { ev, btns, asked };
}
const mine = (place: Record<number, [number, number]> = {}) => { const m = lab({ 1: [0, 0], 2: [14, 0], ...place }); ballTo(m, [0.6, .11, 0]); m.state.ball.owner = 1; return m; };
const theirs = (x = 1.6) => { const m = lab({ 1: [0, 0], 6: [x + 0.5, 0] }); ballTo(m, [x, .11, 0]); m.state.ball.owner = 6; return m; };
const kicks = (ev: (SimEvent & { at: number })[]) => ev.filter(e => e.t === 'kick' && e.who === 1).map(e => (e as { kind: string }).kind);
const held = (from: number, to: number, b: number) => (i: number) => ({ btn: i >= from && i < to ? b : 0 });

test('S with the ball: a tap passes, a hold lobs, one kick each', () => {
  for (const len of [1, 3, 6, LOB_TICKS - 1]) assert.deepEqual(kicks(play(mine(), 90, held(10, 10 + len, S_)).ev), ['pass'], `${len} ticks`);
  for (const len of [LOB_TICKS, 20, 70]) assert.deepEqual(kicks(play(mine(), 90, held(10, 10 + len, S_)).ev), ['lob'], `${len} ticks`);
});
test('S without it: changes player once per press when they have it, calls when a team-mate has it', () => {
  const r = play(theirs(8), 60, i => ({ btn: (i >= 5 && i < 9) || (i >= 30 && i < 50) ? S_ : 0 })); assert.equal(r.asked, 2); assert.ok(r.btns.every(b => !(b & (BTN.PASS | BTN.LOB))));
  const m = lab({ 1: [0, 0], 2: [14, 0] }); ballTo(m, [14.5, .11, 0]); m.state.ball.owner = 2; const c = play(m, 40, held(5, 30, S_)); assert.ok(c.btns[5] & BTN.PASS); assert.equal(c.asked, 0); assert.ok(c.btns.every(b => !(b & BTN.LOB)));
});
test('robbed while pressing S: no stray pass, and no surprise change of player', () => {
  const m = mine(), S = new SimpleKeys(); S.apply(0, m.state, 1, 0, 0); m.state.ball.owner = 6; S.apply(S_, m.state, 1, 0, 0); assert.equal(S.wantSwitch, false); S.apply(0, m.state, 1, 0, 0); for (let i = 0; i < 30; i++) S.apply(0, m.state, 1, 0, 0); S.apply(S_, m.state, 1, 0, 0); assert.equal(S.wantSwitch, true, 'a little later it does');
  const k = mine(), T = new SimpleKeys(); T.apply(S_, k.state, 1, 0, 0); k.state.ball.owner = 2; assert.equal(T.apply(0, k.state, 2, 0, 0), 0, 'another body: no stray pass');
});
test('a ball on its way: S and D play it first time', () => {
  for (const [b, want] of [[S_, 'pass'], [D_, 'shot']] as const) { const m = lab({ 1: [0, 0], 2: [14, 0] }); ballTo(m, [6, .11, 0], [-14, 0, 0]); m.state.ball.passTo = 1; m.state.ball.lastTouch = 2; const r = play(m, 90, held(16, 21, b)); assert.equal(kicks(r.ev)[0], want); assert.equal(kicks(r.ev).length, 1); }
});
test('D: shoots with the ball, tackles without; a press never changes its mind', () => {
  assert.deepEqual(kicks(play(mine(), 90, held(10, 30, D_)).ev), ['shot']); const r = play(theirs(), 40, held(5, 30, D_)); assert.ok(r.ev.some(e => (e.t === 'tackle' || e.t === 'steal') && e.who === 1)); assert.ok(r.btns.every(b => !(b & (BTN.SHOOT | BTN.SPRINT))), 'a standing tackle, and holding on does not turn into a shot');
});
test('A: dodges with the ball, slides at a run without', () => {
  assert.ok(play(mine(), 40, held(5, 25, A_)).ev.some(e => e.t === 'dodge' && e.who === 1));
  const m = lab({ 1: [-14, 0], 6: [6, 0] }); ballTo(m, [5.4, .11, 0]); m.state.ball.owner = 6; const acts = new Set<string>(); play(m, 90, i => { acts.add(m.state.players[1].act); return { mz: 1, btn: i >= 50 && i < 54 ? A_ : 0 }; }); assert.ok(acts.has('slide')); assert.ok(!acts.has('tackle'));
});
test('W: the power when there is chi for it, otherwise a jump', () => {
  const a = mine(); a.state.players[1].chi = 100; assert.ok(play(a, 60, held(5, 30, W_)).ev.some(e => e.t === 'powerup' && e.who === 1)); const b = lab({ 1: [0, 0] }); ballTo(b, [10, .11, 0]); b.state.players[1].chi = 20; const r = play(b, 60, i => { b.state.players[1].chi = 20; return held(5, 12, W_)(i); }); assert.ok(r.ev.some(e => e.t === 'jump' && e.who === 1)); assert.ok(!r.ev.some(e => e.t === 'powerup'));
});
test('holding D under a high ball jumps for the header by itself', () => {
  const m = lab({ 1: [20, 0] }); ballTo(m, [14, 3.6, 0], [9, 2.4, 0]); const r = play(m, 90, i => ({ btn: i < 60 ? D_ : 0 })); assert.ok(r.ev.some(e => e.t === 'jump' && e.who === 1), 'jumps'); assert.equal(kicks(r.ev).length, 1, kicks(r.ev).join());
});
test('sprints by itself, with and without the ball, keeps a reserve and slows down for a rival in the way', () => {
  const m = lab({ 1: [-30, 0] }); ballTo(m, [32, .11, 12]); let turn = 1, low = 1; play(m, 60 * 30, () => { const p = m.state.players[1]; if (Math.abs(p.p[0]) > 26) turn = p.p[0] > 0 ? -1 : 1; low = Math.min(low, p.stamina); return { mz: 1, yaw: turn * EAST }; }); assert.ok(low > 0.17 && low < 0.25, `reserve ${low}`);
  const free = mine(); free.state.players[1].v = [6, 0, 0]; assert.ok(new SimpleKeys().apply(0, free.state, 1, 0, 1) & BTN.SPRINT); const met = mine({ 6: [2.6, 0] }); met.state.players[1].v = [6, 0, 0]; assert.ok(!(new SimpleKeys().apply(0, met.state, 1, 0, 1) & BTN.SPRINT));
});
test('the strip on the screen says what the keys really do', () => {
  const low = (m: Match) => { m.state.players[1].chi = 20; return m; }; assert.deepEqual(meaning(low(mine()).state, 1, true), { pass: 'Pass', shoot: 'Shoot', tackle: 'Dodge', power: 'Jump' }); assert.deepEqual(meaning(low(theirs()).state, 1, true), { pass: 'Switch', shoot: 'Tackle', tackle: 'Slide', power: 'Jump' }); assert.equal(meaning(theirs().state, 1, false).pass, '');
});
test('keys: no key does two things, every Simple action is known, remapping one layout leaves the other alone', () => {
  const codes = Object.values(EASY_KEYS); assert.equal(new Set(codes).size, codes.length); assert.equal(actionsFor(true).length, codes.length); assert.ok(actionsFor(true).every(a => ACTIONS.some(b => b.id === a.id)));
  const s = { controls: 'simple', keys: { shoot: 'KeyP' }, easyKeys: { pass: 'KeyO' } }; assert.equal(boundTo(s, 'shoot'), 'KeyD'); assert.equal(boundTo(s, 'pass'), 'KeyO'); assert.equal(boundTo(s, 'sprint'), ''); assert.equal(boundTo({ ...s, controls: 'classic' }, 'shoot'), 'KeyP'); assert.equal(boundTo({ ...s, controls: 'classic' }, 'forward'), 'KeyW'); assert.equal(keyLabel('ArrowUp'), '↑');
});
test('whole matches with arrows, S, D and A only', () => {
  let shots = 0, on = 0, goals = 0, conceded = 0, us = 0, passes = 0, tackles = 0, changes = 0, own = 0, n = 0, flips = 0, short = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const m = new Match(setup({ seed, duration: 120 })), ai = new BotBrain(seed, 1), S = new Steer(), K = new SimpleKeys(), ins: (PlayerInput | undefined)[] = [], s = m.state; let me = 1, press = 0, key = 0, wait = 0, kx = 0, ky = 0, was = false, at = 0; s.players[me].bot = false;
    const tap = (b: number, len: number, pause: number) => { if (press <= 0 && wait <= 0) { key = b; press = len; wait = len + pause; } };
    for (let i = 0; i < 60 * 150 && s.phase !== 'end'; i++) {
      ai.think(s, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter(k => k !== me), ins); const p = s.players[me], b = s.ball, has = b.owner === me, foe = b.owner >= 5; let tx = b.p[0], tz = b.p[2]; if (has) { tx = HALF_L; tz = 0; } else if (b.owner >= 0 && !foe) { tx = Math.min(26, b.p[0] + 9); tz = -8; } const d = Math.hypot(tx - p.p[0], tz - p.p[2]);
      if (i % 9 === 0) { const a = Math.round((Math.atan2(tx - p.p[0], tz - p.p[2]) - EAST) / (Math.PI / 4)) * (Math.PI / 4); kx = d < 0.4 ? 0 : -Math.sin(a); ky = d < 0.4 ? 0 : Math.cos(a); }
      const near = s.players.some(o => o.team === 1 && o.slot > 0 && Math.hypot(o.p[0] - p.p[0], o.p[2] - p.p[2]) < 1.7);
      if (has && HALF_L - p.p[0] < 17) tap(D_, 22, 15); else if (has && near) tap(i % 2 ? S_ : A_, 4, 25); else if (foe && d < 1.8) tap(D_, 4, 30); else if (foe && d > 9) tap(S_, 4, 50);
      wait--; const btn = press-- > 0 ? key : 0, o = inp({ mx: kx, mz: ky, btn }); o.btn = K.apply(o.btn, s, me, o.mx, o.mz); if (K.wantSwitch) { K.wantSwitch = false; const t = bestSwitch(s, me, S.yaw); if (t >= 0) { s.players[me].bot = true; s.players[t].bot = false; me = t; changes++; } }
      const sp = (o.btn & BTN.SPRINT) !== 0; if (sp !== was) { flips++; if (i - at < 9) short++; at = i; was = sp; }
      S.apply(o, s, me, EAST, [0, 0]); ins[me] = o; for (const e of m.step(ins)) { if (e.t === 'kick' && e.who === me && e.kind !== 'pass' && e.kind !== 'lob') { shots++; if (s.ball.shotBy === me) on++; } if (e.t === 'kick' && e.who === me && e.kind === 'pass') passes++; if (e.t === 'steal' && e.who === me) tackles++; if (e.t === 'goal') { if (e.team) conceded++; else us++; if (e.who === me && !e.own) goals++; } } n++; if (has) own++;
    }
  }
  console.log(`# arrows and three keys, 8 matches of 2 minutes on Normal: result ${us}-${conceded}, ${goals} goals and ${shots} shots of your own (${on} at the goal), ${passes} passes, ${tackles} balls won, ${changes} changes of player, on the ball ${(100 * own / n).toFixed(0)} %; sprint on/off ${(flips / (n / 3600)).toFixed(0)} a minute, ${short} shorter than 0.15 s`);
  assert.ok(shots >= 10 && on / shots > 0.8); assert.ok(goals >= 3); assert.ok(tackles > 5); assert.ok(short <= flips * 0.25);
});
