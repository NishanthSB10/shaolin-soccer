import test from 'node:test'; import assert from 'node:assert/strict';
import { BotBrain, CHARS, HALF_L, POWER, WINDUP, type CharId, type SimEvent } from '../src/index';
import { BTN, ballTo, inp, lab, rng, run, sane } from './util';

/** Attacker 1 unleashes from (x,z) at a scripted keeper 5 and optional defenders. */
export function strike(char: CharId, x: number, z: number, o: { keeper?: boolean; wall?: number; seed?: number } = {}) {
  const place: Record<number, [number, number]> = { 1: [x, z] }; if (o.keeper !== false) place[5] = [32, z * 0.12]; for (let i = 0; i < (o.wall ?? 0); i++) place[6 + i] = [x + (34 - x) * (0.35 + 0.25 * i), z * (0.65 - 0.25 * i) + (i ? 0.7 : -0.5)];
  const m = lab(place, char), r = rng((o.seed ?? 1) * 977), tz = (r() < 0.5 ? -1 : 1) * (1.5 + r() * 1.5), ty = 0.4 + r() * 1.7, b = m.state.ball, me = m.state.players[1]; m.state.players[5].char = 5; if (o.wall) { m.state.players[6].char = 4; m.state.players[7].char = 1; }
  m.state.rng = o.seed ?? 1; ballTo(m, [x + 0.6, 0.11, z]); let err = ''; const ev: SimEvent[] = [], ai = new BotBrain((o.seed ?? 1) * 3, 1), ids = o.keeper === false ? [] : [5]; for (let i = 0; i < (o.wall ?? 0); i++) ids.push(6 + i); (m as any).c.training = false; for (const p of m.state.players) p.chi = p.id === 1 ? 100 : 40; m.state.clock = 200;
  run(m, 330, (i, ins) => { const ey = me.p[1] + 1.66; ins[1] = inp({ yaw: Math.atan2(HALF_L - me.p[0], tz - me.p[2]), pitch: Math.atan2(ty - ey, Math.hypot(HALF_L - me.p[0], tz - me.p[2])), btn: i > 10 && i < 60 ? BTN.POWER : 0 });
    if (ids.length) ai.think(m.state, ids, ins);
    if (!err) err = sane(m.state); }, ev);
  return { m, ev, err, goal: ev.some(e => e.t === 'goal' && e.team === 0), rel: ev.find(e => e.t === 'power') };
}
const spots: [number, number][] = []; for (const x of [-20, 0, 12, 20, 27]) for (const z of [-15, -6, 0, 8, 17]) spots.push([x, z]);

test('every power works from everywhere, unopposed it scores', () => {
  for (const ch of CHARS) { let g = 0, n = 0; for (const [x, z] of spots) { const r = strike(ch.id, x, z, { keeper: false, seed: n + 1 }); assert.equal(r.err, '', `${ch.power} ${x},${z}`); assert.ok(r.rel, `${ch.power} released from ${x},${z}`); n++; if (r.goal) g++; else console.log('miss', ch.power, x, z, r.m.state.ball.p.map(v => +v.toFixed(1)).join()); } assert.ok(g / n > 0.85, `${ch.power} ${g}/${n}`); }
});
test('power timing: release after wind-up + contact, slow-mo is in the state', () => {
  for (const ch of CHARS) { const m = lab({ 1: [10, 0] }, ch.id), b = m.state.ball; ballTo(m, [10.6, .11, 0]); let t = 0, rel = -1, slow = 1, on = false; run(m, 200, (i, ins) => { ins[1] = inp({ yaw: Math.PI / 2, btn: i === 5 ? BTN.POWER : 0 }); if (m.state.players[1].act === 'powerup') on = true; if (on && rel < 0) { t += m.state.slow / 60; if (b.power !== 'none') rel = t; } slow = Math.min(slow, m.state.slow); }); const want = WINDUP + POWER[ch.power as 'dragon'].contact; assert.ok(Math.abs(rel - want) < 0.06, `${ch.power} ${rel} vs ${want}`); assert.ok(slow < 0.65); }
});
// Two extremes that bracket a real match (55 % there, see analyse.ts): only the keeper to beat, and two defenders planted in the shooting lane.
test('conversion against the bot keeper, open or through a crowd, is about a coin flip', () => {
  const all: number[] = [], open: number[] = []; for (const ch of CHARS) { const row: string[] = []; for (const wall of [0, 2]) { let g = 0, n = 0; for (let s = 0; s < 3; s++) for (const [x, z] of spots) if (x > -10) { n++; if (strike(ch.id, x, z, { wall, seed: s * 40 + n }).goal) g++; } row.push((g / n * 100).toFixed(0) + '%'); (wall ? all : open).push(g / n); } console.log(ch.power.padEnd(8), 'keeper', row[0], '+2 defenders', row[1]); }
  const mean = (a: number[]) => a.reduce((x, y) => x + y) / a.length, o = mean(open), w = mean(all); console.log('average open', o.toFixed(2), 'crowded', w.toFixed(2));
  assert.ok((o + w) / 2 > 0.45 && (o + w) / 2 < 0.65, 'overall'); assert.ok(o > w, 'defenders help'); for (const a of [...open, ...all]) assert.ok(a > 0.22 && a < 0.9);
});
test('hit during the wind-up spoils it', () => {
  const m = lab({ 1: [0, 0], 6: [3, 0] }, 0); m.state.players[6].char = 1; (m as any).c.training = false; m.state.players[1].chi = 100; ballTo(m, [0.6, .11, 0]); let was = 0; const ev = run(m, 90, (i, ins) => { ins[1] = inp({ yaw: Math.PI / 2, btn: i > 5 ? BTN.POWER : 0 }); if (m.state.players[1].act === 'powerup') was++; ins[6] = inp({ yaw: -Math.PI / 2, mz: 1, btn: was > 3 && was < 20 && was % 6 === 0 ? BTN.TACKLE : 0 }); }); assert.ok(was > 3); assert.ok(!ev.some(e => e.t === 'power'), 'spoiled'); assert.ok(m.state.players[1].chi >= 30);
});
test('defensive powers', () => {
  const out: Record<string, string> = {};
  // dash strips a dribbler, tide pull steals from afar, slam scatters, leap plucks a high ball, palm and iron stop a shot
  { const m = lab({ 1: [0, 0], 6: [7, 0] }, 0); ballTo(m, [0.6, .11, 0]); const ev = run(m, 60, (i, ins) => { ins[6] = inp({ yaw: -Math.PI / 2, btn: i === 10 ? BTN.POWER : 0 }); }); assert.ok(ev.some(e => e.t === 'steal' && e.who === 6), 'dash'); assert.equal(m.state.ball.owner, 6); }
  { const m = lab({ 1: [0, 0], 6: [10, 2] }, 3); ballTo(m, [0.6, .11, 0]); const ev = run(m, 90, (i, ins) => { ins[6] = inp({ yaw: -Math.PI / 2, btn: i === 10 ? BTN.POWER : 0 }); }); assert.ok(ev.some(e => e.t === 'steal' && e.who === 6), 'pull'); }
  { const m = lab({ 1: [0, 0], 2: [1.5, 2], 6: [6, 0] }, 4); ballTo(m, [0.6, .11, 0]); let k = 0; const ev = run(m, 90, (i, ins) => { ins[6] = inp({ yaw: -Math.PI / 2, btn: i === 10 ? BTN.POWER : 0 }); k = Math.max(k, m.state.players.filter(p => p.act === 'knockdown').length); }); assert.ok(ev.some(e => e.t === 'shock') && k >= 2, 'slam ' + k); }
  { const m = lab({ 6: [6, 0] }, 1); ballTo(m, [-6, 1, 0], [12, 10, 0]); run(m, 100, (i, ins) => { ins[6] = inp({ yaw: -Math.PI / 2, btn: i === 25 ? BTN.POWER : 0 }); }); assert.equal(m.state.ball.lastTouch, 6, 'leap'); assert.equal(m.state.ball.owner, 6, 'leap'); }
  for (const c of [2, 5] as CharId[]) for (const pw of [false, true]) { let stop = 0; for (let s = 0; s < 20; s++) { const m = lab({ 1: [8, 0], 6: [20, 0] }, 0); m.state.players[6].char = c; m.state.rng = s; ballTo(m, [8.6, .11, 0]); let on = -1; const ev = run(m, 200, (i, ins) => { const b = m.state.ball, fly = b.owner < 0 && b.v[0] > 15; if (fly && on < 0) on = i; ins[1] = inp({ yaw: Math.PI / 2, pitch: 0, btn: pw ? (i > 5 && i < 12 ? BTN.POWER : 0) : i > 5 && i < 40 ? BTN.SHOOT : 0 }); ins[6] = inp({ yaw: -Math.PI / 2, btn: i === on ? BTN.POWER : 0 }); }); if (!ev.some(e => e.t === 'goal')) stop++; if (pw && c === 2) assert.ok(ev.some(e => e.t === 'clash'), 'clash'); } out[CHARS[c].power + (pw ? ' vs power' : ' vs shot')] = stop + '/20'; }
  console.log(out); assert.ok(parseInt(out['quake vs shot']) >= 16); assert.ok(parseInt(out['palm vs shot']) >= 19); assert.ok(parseInt(out['palm vs power']) >= 6);
});
