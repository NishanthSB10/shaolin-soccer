// The Simple controls against the real sim: what a hand does on the keys -> what the player does on the pitch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BTN, BotBrain, type Match, type PlayerInput, type SimEvent } from '@ds/shared';
import { LOB_TICKS, SimpleKeys } from '../../client/src/game/SimpleKeys';
import { ballTo, inp, lab, setup } from '../../shared/test/util';
import { Match as M } from '@ds/shared';

const EAST = Math.PI / 2;
/** plays `raw(i)` for player 1 through the Simple layer; returns events and the buttons the sim saw */
function play(m: Match, n: number, raw: (i: number) => Partial<PlayerInput>, auto = false, me = 1) {
  const S = new SimpleKeys(), ev: (SimEvent & { at: number })[] = [], btns: number[] = [];
  for (let i = 0; i < n; i++) { const o = inp({ yaw: EAST, ...raw(i) }); o.btn = S.apply(o.btn, m.state, me, o.mx, o.mz, auto); btns.push(o.btn); const ins: (PlayerInput | undefined)[] = []; ins[me] = o; for (const e of m.step(ins)) ev.push({ ...e, at: i }); }
  return { ev, btns };
}
const mine = (place: Record<number, [number, number]> = {}) => { const m = lab({ 1: [0, 0], 2: [14, 0], ...place }); ballTo(m, [0.6, .11, 0]); m.state.ball.owner = 1; return m; };
const kicks = (ev: (SimEvent & { at: number })[]) => ev.filter(e => e.t === 'kick' && e.who === 1).map(e => (e as { kind: string }).kind);
const held = (from: number, to: number, b: number) => (i: number) => ({ btn: i >= from && i < to ? b : 0 });

test('pass key: a tap passes, a hold lobs, one kick each', () => {
  for (const len of [1, 3, 6, LOB_TICKS - 1]) { const r = play(mine(), 90, held(10, 10 + len, BTN.PASS)); assert.deepEqual(kicks(r.ev), ['pass'], `${len} ticks`); const at = r.ev.find(e => e.t === 'kick')!.at; assert.ok(at - 10 - len < 12, 'soon after the release'); }
  for (const len of [LOB_TICKS, 20, 70]) assert.deepEqual(kicks(play(mine(), 90, held(10, 10 + len, BTN.PASS)).ev), ['lob'], `${len} ticks`);
});
test('pass key without the ball: calls at once, never turns into a lob', () => {
  const m = lab({ 1: [0, 0], 2: [14, 0] }); ballTo(m, [14.5, .11, 0]); m.state.ball.owner = 2; const r = play(m, 60, held(5, 50, BTN.PASS));
  assert.ok(r.btns[5] & BTN.PASS, 'same tick'); assert.ok(r.btns.every(b => !(b & BTN.LOB))); assert.deepEqual(kicks(r.ev), []);
});
test('a ball on its way: tap plays it first time, without the wait', () => {
  const m = lab({ 1: [0, 0], 2: [14, 0] }); ballTo(m, [6, .11, 0], [-14, 0, 0]); m.state.ball.passTo = 1; m.state.ball.lastTouch = 2;
  const r = play(m, 90, held(16, 21, BTN.PASS)); assert.ok(r.btns[16] & BTN.PASS); assert.deepEqual(kicks(r.ev).slice(0, 1), ['pass']); assert.ok(kicks(r.ev).length === 1, 'does not touch its own pass again');
});
test('losing the ball while the pass key is down drops the pass', () => {
  const m = mine(), S = new SimpleKeys(); S.apply(BTN.PASS, m.state, 1, 0, 0, false); m.state.ball.owner = 6; for (let i = 0; i < 30; i++) assert.equal(S.apply(BTN.PASS, m.state, 1, 0, 0, false) & (BTN.PASS | BTN.LOB), 0); assert.equal(S.apply(0, m.state, 1, 0, 0, false), 0);
  const T = new SimpleKeys(), k = mine(); T.apply(BTN.PASS, k.state, 1, 0, 0, false); k.state.ball.owner = 2; assert.equal(T.apply(0, k.state, 2, 0, 0, false), 0, 'another body: no stray pass');
});
test('tackle key: dodge with the ball, tackle without; a press never changes its mind', () => {
  assert.ok(play(mine(), 40, held(5, 25, BTN.TACKLE)).ev.some(e => e.t === 'dodge' && e.who === 1));
  const m = lab({ 1: [0, 0], 6: [1.4, 0] }); ballTo(m, [1, .11, 0]); m.state.ball.owner = 6; const S = new SimpleKeys(); assert.equal(S.apply(BTN.TACKLE, m.state, 1, 0, 0, false), BTN.TACKLE);
  m.state.ball.owner = 1; assert.equal(S.apply(BTN.TACKLE, m.state, 1, 0, 0, false), BTN.TACKLE, 'won it: still the same tackle'); S.apply(0, m.state, 1, 0, 0, false); assert.equal(S.apply(BTN.TACKLE, m.state, 1, 0, 0, false), BTN.SKILL);
});
test('sprints by itself without the ball, keeps a reserve, and E stays a standing tackle', () => {
  const m = lab({ 1: [-30, 0] }); ballTo(m, [32, .11, 12]); let turn = 1; const acts = new Set<string>(); let low = 1;
  play(m, 60 * 30, () => { const p = m.state.players[1]; if (Math.abs(p.p[0]) > 26) turn = p.p[0] > 0 ? -1 : 1; low = Math.min(low, p.stamina); return { mz: 1, yaw: turn * EAST }; }, true); assert.ok(low > 0.22 && low < 0.3, `reserve ${low}`);
  for (const [btn, want] of [[BTN.TACKLE, 'tackle'], [BTN.TACKLE | BTN.SPRINT, 'slide']] as const) { const k = lab({ 1: [-20, 0] }); ballTo(k, [30, .11, 12]); acts.clear(); play(k, 70, i => { acts.add(k.state.players[1].act); return { mz: 1, btn: i >= 50 && i < 54 ? btn : btn & BTN.SPRINT }; }, true); assert.ok(acts.has(want), [...acts].join()); assert.ok(!acts.has(want === 'slide' ? 'tackle' : 'slide'), [...acts].join()); }
  const s = mine().state; assert.equal(new SimpleKeys().apply(0, s, 1, 0, 1, true), 0, 'not with the ball'); assert.equal(new SimpleKeys().apply(BTN.SPRINT, s, 1, 0, 1, true), BTN.SPRINT, 'unless you hold the key');
});
test('the sprint does not stutter in a real match', () => {
  let flips = 0, short = 0, n = 0; for (let seed = 1; seed < 4; seed++) {
    const m = new M(setup({ seed, duration: 90 })), ai = new BotBrain(seed, 1), S = new SimpleKeys(), ins: (PlayerInput | undefined)[] = [], ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]; m.state.players[3].bot = false; let was = false, at = 0;
    for (let i = 0; i < 60 * 90; i++) { ai.think(m.state, ids, ins); const o = ins[3]!, b = m.state.ball.p, p = m.state.players[3].p; o.yaw = Math.atan2(b[0] - p[0], b[2] - p[2]); o.mx = 0; o.mz = 1; const on = (S.apply(0, m.state, 3, 0, 1, true) & BTN.SPRINT) !== 0; o.btn = on ? BTN.SPRINT : 0; if (on !== was) { flips++; if (i - at < 12) short++; at = i; was = on; } n++; m.step(ins); }
  } console.log(`# sprint changes ${(flips / (n / 3600)).toFixed(1)} times a minute, ${short} of them shorter than 0.2 s`); assert.ok(short <= flips * 0.15);
});
