import test from 'node:test';
import assert from 'node:assert/strict';
import { BotBrain, Match, makeSlots, type Difficulty, type PlayerInput } from '@ds/shared';

const ALL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
function play(seed: number, a: Difficulty, b: Difficulty, duration: number, human = -1) {
  const slots = makeSlots(human >= 0 ? [{ team: 0, slot: human, char: 0, name: 'Hero' }] : []), m = new Match({ seed, duration, difficulty: a, stadium: 'dragon', slots }), ai = human >= 0 ? new BotBrain(seed, a) : new BotBrain(seed, a, [a, b]), me = new BotBrain(seed + 1, 1, [1, 1]);
  const ids = ALL.filter(i => i !== human), inp: (PlayerInput | undefined)[] = [], R = { goals: 0, passes: 0, done: 0, stuck: 0, hog: 0, robbed: 0, got: new Array(10).fill(0) as number[], think: 0, ticks: 0, turn: 0, score: m.state.score }; let from = -1, own = -1, held = 0, still = 0, x = 0, z = 0; const yaw = m.state.players.map(p => p.yaw);
  while (m.state.phase !== 'end' && m.state.tick < (duration + 300) * 60) {
    const s = m.state, b = s.ball, t0 = performance.now(); ai.think(s, ids, inp); R.think += performance.now() - t0; R.ticks++; if (human >= 0) me.think(s, [human], inp);
    for (const i of ids) { const p = inp[i]!; for (const v of [p.mx, p.mz, p.yaw, p.pitch, p.curl]) assert.ok(Number.isFinite(v)); if (s.phase === 'play') R.turn = Math.max(R.turn, Math.abs(Math.atan2(Math.sin(p.yaw - yaw[i]), Math.cos(p.yaw - yaw[i])))); yaw[i] = p.yaw; }
    for (const e of m.step(inp)) { if (e.t === 'goal') R.goals++; if (e.t === 'kick') { from = -1; if (e.kind === 'pass' || e.kind === 'lob' || e.kind === 'throw') { R.passes++; from = e.who; } } }
    if (b.owner !== own) { if (b.owner >= 0) { R.got[b.owner]++; if (from >= 0 && from !== b.owner && (from < 5) === (b.owner < 5)) R.done++; from = -1; if (own === human && human >= 0 && b.owner < 5) R.robbed++; } own = b.owner; held = 0; }
    if (s.phase === 'play' || s.phase === 'golden') { if (own >= 0 && ++held === 600) R.hog++; if (Math.hypot(b.p[0] - x, b.p[2] - z) > 1.5) { x = b.p[0]; z = b.p[2]; still = 0; } else if (++still === 480) R.stuck++; }
  }
  assert.equal(m.state.phase, 'end'); return R;
}

test('bots play football: goals, passing, no stand-offs, human head turns, cheap', () => {
  let g = 0, p = 0, d = 0, think = 0, ticks = 0; for (let i = 0; i < 5; i++) { const r = play(100 + i * 31, 1, 1, 240); g += r.goals; p += r.passes; d += r.done; think += r.think; ticks += r.ticks; assert.equal(r.stuck, 0, 'ball stuck'); assert.equal(r.hog, 0, 'somebody kept the ball for 10 s'); assert.ok(r.turn < 12 / 60, 'head turn ' + r.turn * 60); }
  console.log(`# ${g / 5} goals per match, ${(100 * d / p).toFixed(0)} % of ${p / 5} passes, ${(think / ticks * 1000).toFixed(0)} us per tick`);
  assert.ok(g / 5 > 2 && g / 5 < 10); assert.ok(d / p > 0.6 && d / p < 0.92); assert.ok(think / ticks < 0.4);
});
test('each difficulty beats the one below', () => {
  for (const [hi, lo] of [[1, 0], [2, 1], [2, 0]] as [Difficulty, Difficulty][]) { let a = 0, b = 0; for (let i = 0; i < 4; i++) { const r = i & 1 ? play(500 + i, lo, hi, 240) : play(500 + i, hi, lo, 240); a += r.score[i & 1 ? 1 : 0]; b += r.score[i & 1 ? 0 : 1]; } console.log(`# level ${hi} vs ${lo}: ${a}-${b}`); assert.ok(a > b); }
});
test('team-mates look after a human', () => {
  let mine = 0, others = 0, robbed = 0; for (let i = 0; i < 4; i++) { const r = play(900 + i, 1, 1, 180, 3); mine += r.got[3]; others += r.got[1] + r.got[2] + r.got[4]; robbed += r.robbed; }
  console.log(`# human ${mine} touches, the other three ${others}, robbed ${robbed}`); assert.ok(mine > others / 3 * 1.3); assert.ok(robbed <= 6);
});
