import test from 'node:test'; import assert from 'node:assert/strict';
import { ACT, BALL_R, BotBrain, HALF_L, Match, copyState, emptyState } from '../src/index';
import { solveKick, solveLob, aero } from '../src/sim/ball';
import { BTN, ballTo, hash, inp, lab, monkey, run, sane, setup } from './util';
const hyp = Math.hypot;

for (const training of [false, true]) test('determinism and rollback resimulation' + (training ? ', powers all the time' : ''), () => {
  const a = new Match(setup({ duration: 60, training })), b = new Match(setup({ duration: 60, training })), fa = monkey(3), rec: any[] = [];
  for (let i = 0; i < 1500; i++) { const ins: any[] = []; fa(i, ins, a.state); rec.push(ins); const ea = JSON.stringify(a.step(ins)), eb = JSON.stringify(b.step(ins)); if (i % 50 === 0) assert.equal(hash(a.state), hash(b.state)); assert.equal(ea, eb); }
  const c = new Match(setup({ duration: 60, training })); let snap: any, from = 0;
  for (let i = 0; i < 1500; i++) { if (i % 97 === 0) { if (snap) { const now = hash(c.state); c.restore(JSON.parse(JSON.stringify(snap))); for (let k = from; k < i; k++) c.step(rec[k]); assert.equal(hash(c.state), now, 'resim ' + i); } snap = c.snapshot(); from = i; } c.step(rec[i]); }
  assert.equal(hash(c.state), hash(a.state)); const e = emptyState(); copyState(e, a.state); assert.equal(hash(e), hash(a.state));
});
test('soak: random inputs stay sane; keys unique', () => {
  for (let seed = 1; seed <= 8; seed++) { const m = new Match(setup({ seed, duration: 90 }, seed % 2 ? undefined : [0, 1, 2, 3, 4, 5, 4, 2, 1, 0] as any)), f = monkey(seed * 31); if (seed % 3 === 0) m.setup.slots.forEach((_, i) => m.state.players[i].chi = 100);
    for (let i = 0; i < 60 * 100; i++) { const ins: any[] = []; f(i, ins, m.state); if (i % 600 === 0) m.state.players.forEach(p => p.chi = 100); const ev = m.step(ins); const e = sane(m.state); assert.equal(e, '', `seed ${seed} tick ${i}: ${e}`); assert.equal(new Set(ev.map(x => x.key)).size, ev.length, ev.map(x => x.key).join()); } }
});
test('soak: bots', () => { for (let seed = 1; seed <= 3; seed++) { const m = new Match(setup({ seed, duration: 120 })), ai = new BotBrain(seed, 1), ids = [...Array(10).keys()], ins: any[] = []; for (let i = 0; i < 60 * 150; i++) { ai.think(m.state, ids, ins); m.step(ins); const e = sane(m.state); assert.equal(e, '', e); } } });

test('no tunnelling at 50 m/s: barrier, posts, net, goal counted', () => {
  let goals = 0, n = 0;
  for (let i = 0; i < 400; i++) { const m = lab({}), a = i * 2.399, el = (i % 7) * 0.07; ballTo(m, [((i * 7) % 50) - 25, 0.5, ((i * 13) % 34) - 17], [Math.cos(a) * 50 * Math.cos(el), 50 * Math.sin(el), Math.sin(a) * 50 * Math.cos(el)]);
    run(m, 150, () => {}); const e = sane(m.state); assert.equal(e, '', `${i}: ${e}`); }
  for (let z = -3.1; z <= 3.1; z += 0.2) for (const y of [0.2, 1.2, 2.3]) { const m = lab({}, 0, false); m.state.phase = 'play'; ballTo(m, [30, y, z], [50, 0, 0]); const ev = run(m, 60, () => {}); n++; if (ev.some(e => e.t === 'goal')) goals++; else assert.ok(Math.abs(z) > 3.0 || y > 2.29, `missed goal z=${z} y=${y}`); assert.ok(m.state.phase !== 'goal' || m.state.ball.p[0] > HALF_L, 'stays in net'); }
  assert.ok(goals > n * 0.85, `${goals}/${n}`);
  // post rebounds
  const m = lab({}); ballTo(m, [30, 1, 3.36], [50, 0, 0]); const ev = run(m, 20, () => {}); assert.ok(ev.some(e => e.t === 'bounce' && e.on === 'post')); assert.ok(m.state.ball.p[0] < HALF_L);
});
test('ball flight: solver accuracy, drag, rolling distance', () => {
  for (const [D, y, sp, curl] of [[12, 1.8, 24, 0], [22, 2, 30, 0], [28, 0.4, 32, 0], [20, 1.5, 28, 60]] as const) { const o: any = [0, 0, 0], w: any = [0, -curl, 0], from: any = [0, 0.11, 0]; solveKick(from, [D, y, 0], sp, [...w] as any, 1, o); const p = [...from], v = [...o]; let last = [...p]; while (p[0] < D) { last = [...p]; v[1] -= 9.81 / 120; aero(v as any, w, 1 / 120); for (let k = 0; k < 3; k++) p[k] += v[k] / 120; } assert.ok(hyp(p[1] - y, p[2]) < 0.35, `D=${D} curl=${curl}: err ${p[1] - y} ${p[2]} ${last}`); }
  const o: any = [0, 0, 0]; solveLob([0, .11, 0], [20, .3, 0], .8, [0, 0, 0], o); assert.ok(o[1] > 5);
  const m = lab({}); ballTo(m, [-20, BALL_R, 0], [12, 0, 0]); run(m, 600, () => {}); const d = m.state.ball.p[0] + 20; assert.ok(d > 17 && d < 40, 'roll ' + d);
  const m2 = lab({}); ballTo(m2, [0, 5, 0]); let h = 0; run(m2, 200, i => { if (i > 62) h = Math.max(h, m2.state.ball.p[1]); }); assert.ok(h > 1.4 && h < 2.6, 'bounce ' + h);
});
test('movement: acceleration, top speed, stopping, turning', () => {
  const m = lab({ 1: [-25, 0] }, 1), p = m.state.players[1]; ballTo(m, [0, .11, 20]); let t5 = 0; const y = Math.PI / 2;
  run(m, 240, (i, ins) => { if (!t5 && p.v[0] > 5) t5 = i; ins[1] = inp({ mz: 1, yaw: y, btn: BTN.SPRINT }); }); const top = hyp(p.v[0], p.v[2]); assert.ok(t5 < 16, 't5 ' + t5); assert.ok(top > 9 && top < 9.8, 'top ' + top);
  const x = p.p[0]; let stop = 0; run(m, 60, (i, ins) => { ins[1] = inp({ yaw: y }); if (!stop && hyp(...p.v) < 0.1) stop = i; }); assert.ok(stop > 10 && stop < 30, 'stop ' + stop + ' in ' + (p.p[0] - x));
  let air = 0, hi = 0; run(m, 90, (i, ins) => { ins[1] = inp({ yaw: y, btn: i < 20 ? BTN.JUMP : 0 }); if (!p.grounded) air++; hi = Math.max(hi, p.p[1]); }); assert.ok(hi > 1 && hi < 1.9, 'jump ' + hi); assert.ok(air > 35 && air < 70, 'air ' + air);
});
test('jump: buffer, wind step, wall-run and wall jump', () => {
  const m = lab({ 1: [-10, 0] }, 1), p = m.state.players[1]; ballTo(m, [0, .11, 20]); const y = Math.PI / 2; let hi = 0;
  run(m, 60, (i, ins) => { ins[1] = inp({ yaw: y, mz: 1, btn: i < 10 || i > 24 ? BTN.JUMP : 0 }); hi = Math.max(hi, p.p[1]); }); assert.ok(hi > 2.1, 'double ' + hi);
  p.p = [-20, 0, 20]; p.v = [0, 0, 0]; p.grounded = true; p.act = 'move'; let wall = 0; const yw = Math.PI / 2 - 0.5; let off = false;
  const ev = run(m, 150, (i, ins) => { if (p.act === 'wallrun') wall++; const jump = (i > 8 && i < 60) || (i > 62 && i < 66); ins[1] = inp({ yaw: yw, mz: 1, btn: BTN.SPRINT | (jump ? BTN.JUMP : 0) }); if (i > 62 && p.v[2] < -3) off = true; }); assert.ok(wall > 25, 'wallrun ' + wall + ev.length); assert.ok(off, 'wall jump');
});
test('dribble keeps the ball in a smooth sweet spot through turns', () => {
  for (const char of [1, 2, 3] as const) for (const sprint of [0, BTN.SPRINT]) { const m = lab({ 1: [-15, 0] }, char), p = m.state.players[1], b = m.state.ball; ballTo(m, [-14.3, .11, 0]); let lost = 0, maxd = 0, jerk = 0, pd = 0.6, min = 9;
    run(m, 480, (i, ins) => { const y = Math.PI / 2 + (i > 60 ? Math.sin((i - 60) / 45) * 2.2 : 0); ins[1] = inp({ yaw: y, mz: 1, btn: sprint }); if (i > 30) { if (b.owner !== 1) lost++; const d = hyp(b.p[0] - p.p[0], b.p[2] - p.p[2]); maxd = Math.max(maxd, d); min = Math.min(min, d); jerk = Math.max(jerk, Math.abs(d - pd)); pd = d; } else pd = hyp(b.p[0] - p.p[0], b.p[2] - p.p[2]); }); assert.equal(lost, 0, `lost char ${char} ${sprint}`); assert.ok(maxd < 1.75 && min > 0.3, `far ${maxd} ${min}`); assert.ok(jerk < 0.09, 'jerk ' + jerk); }
});
test('shots: go where you look, contact timing, speed by charge', () => {
  let n = 0, close = 0; const speeds: number[] = [];
  for (const hold of [3, 20, 45]) for (const [x, z, ty, tz] of [[14, 0, 1.6, 2.4], [20, -9, 0.6, -2], [10, 8, 2, 2.6], [22, 3, 1.2, -2.5]]) {
    const m = lab({ 1: [x, z] }, 0), p = m.state.players[1], b = m.state.ball; ballTo(m, [x + .5, .11, z]); m.state.rng = n * 77; const yaw = Math.atan2(34 - x, tz - z), pitch = Math.atan2(ty - 1.66 * p.p[1] - 1.68, hyp(34 - x, tz - z)); let rel = -1, kick = -1, cross: number[] | null = null;
    run(m, 150, (i, ins) => { ins[1] = inp({ yaw, pitch, btn: i >= 12 && i < 12 + hold ? BTN.SHOOT : 0 }); if (i === 12 + hold) rel = i; if (!cross && b.p[0] > 33.9) cross = [b.p[1], b.p[2]]; if (kick < 0 && b.lastTouch === 1 && b.owner < 0 && b.v[0] > 8) { kick = i; speeds.push(hyp(...b.v)); } });
    assert.ok(kick > 0, 'no kick'); assert.ok(kick - rel >= 5 && kick - rel <= 8, `contact after ${kick - rel} ticks`); n++; if (cross && Math.abs(cross[1] - tz) < 0.9 && (hold < 10 || Math.abs(cross[0] - ty) < 0.8)) close++; else console.log('off', hold, x, z, ty, tz, cross);
  }
  assert.ok(close >= n - 2, `${close}/${n}`); assert.ok(Math.min(...speeds) > 13 && Math.max(...speeds) < 36 && Math.max(...speeds) > 31, speeds.map(s => s.toFixed(1)).join());
});
test('curl bends the shot', () => { const zs: number[] = []; for (const curl of [-1, 1]) { const m = lab({ 1: [10, 0] }, 3), b = m.state.ball; ballTo(m, [10.5, .11, 0]); let z = 0; run(m, 120, (i, ins) => { ins[1] = inp({ yaw: Math.PI / 2, pitch: 0, curl: i > 40 ? curl : 0, btn: i < 40 && i > 5 ? BTN.SHOOT : 0 }); if (b.p[0] < 33.8) z = b.p[2]; }); zs.push(z); } assert.ok(zs[1] - zs[0] > 1, zs.join()); });
test('one-touch: volleys, headers, bicycles with early release or hold', () => {
  const kinds: Record<string, number> = {}; let ok = 0, n = 0;
  for (const mode of ['release', 'hold']) for (const jump of [0, 1]) for (let k = 0; k < 10; k++) for (const h of [0.6, 1.1, 1.8, 2.4]) {
    const m = lab({ 1: [18, 0] }, 4), b = m.state.ball, T = 0.7, side = (k - 5) * 0.12, back = k % 3 === 0; m.state.rng = k; ballTo(m, [18 + (back ? -8 : 8), 1.5, 7 + side], [(back ? 8 : -8) / T, (h + (jump ? .9 : 0) - 1.5) / T + 4.9 * T, -7 / T]);
    const ev = run(m, 110, (i, ins) => { ins[1] = inp({ yaw: Math.PI / 2, pitch: 0, btn: (mode === 'hold' ? (i > 10 ? BTN.SHOOT : 0) : i > 10 && i < 30 ? BTN.SHOOT : 0) | (jump && i > 22 && i < 42 ? BTN.JUMP : 0) }); }); n++;
    const e = ev.find(e => e.t === 'kick') as any; if (e) { ok++; kinds[e.kind] = (kinds[e.kind] ?? 0) + 1; assert.ok(e.v[0] > 3, 'forwards ' + e.kind + e.v); } }
  assert.ok(ok / n > 0.8, `${ok}/${n}`); assert.ok(kinds.volley && kinds.header && kinds.bicycle, JSON.stringify(kinds)); console.log('one-touch', ok, n, kinds);
});
test('passes reach a running team-mate; lobs land on him', () => {
  for (const k of [BTN.PASS, BTN.LOB]) { let got = 0, n = 0; for (let a = 0; a < 12; a++) for (const d of [8, 15, 22]) { const m = lab({ 1: [-8, 0], 2: [-8 + d * Math.cos(a / 2 - 1.5), d * Math.sin(a / 2 - 1.5)] }, 3), b = m.state.ball, q = m.state.players[2]; if (Math.abs(q.p[2]) > 18) continue; ballTo(m, [-7.5, .11, 0]); m.state.rng = a * 100 + d; const mv = a % 3; n++;
      run(m, 200, (i, ins) => { ins[1] = inp({ yaw: Math.atan2(q.p[0] + 8, q.p[2]) + 0.15, btn: i > 20 && i < 26 ? k : 0 }); ins[2] = inp({ yaw: a, mz: mv ? 1 : 0, btn: mv > 1 ? BTN.SPRINT : 0 }); if (b.owner === 2) { got++; b.owner = -9; } if (b.owner === -9) { b.owner = -9; } if (got > n) got = n; if (b.owner === -9) ballTo(m, [-30, .11, 21]); }); }
    assert.ok(got / n > 0.75, `pass ${k}: ${got}/${n}`); console.log(k === BTN.PASS ? 'pass' : 'lob', got, n); }
});
test('one-touch pass: button held while the ball is on its way', () => {
  const m = lab({ 1: [-10, 0], 2: [5, 0], 3: [8, 12] }, 3), b = m.state.ball; ballTo(m, [-9.4, .11, 0]); const ev = run(m, 200, (i, ins) => { ins[1] = inp({ yaw: Math.PI / 2, btn: i > 10 && i < 14 ? BTN.PASS : 0 }); ins[2] = inp({ yaw: Math.atan2(3, 12), btn: i > 30 && b.passTo !== 3 ? BTN.PASS : 0 }); });
  const k = ev.filter(e => e.t === 'kick') as any[]; assert.equal(k[1]?.who, 2); assert.equal(k[1].kind, 'pass'); assert.ok(!ev.some(e => e.t === 'touch' && e.who === 2), 'no trap in between'); assert.equal(b.owner, 3);
});
test('tackles take the ball, slides floor people, dodge beats tackle', () => {
  let m = lab({ 1: [0, 0], 6: [2.0, 0] }, 1); ballTo(m, [0.6, .11, 0]); let ev = run(m, 40, (i, ins) => { ins[6] = inp({ yaw: -Math.PI / 2, mz: i > 5 ? 1 : 0, btn: i === 8 ? BTN.TACKLE : 0 }); }); assert.ok(ev.some(e => e.t === 'steal' && e.who === 6), 'poke');
  m = lab({ 1: [0, 0], 6: [6, 0] }, 1); ballTo(m, [0.6, .11, 0]); ev = run(m, 70, (i, ins) => { ins[6] = inp({ yaw: -Math.PI / 2, mz: 1, btn: BTN.SPRINT | (i === 30 ? BTN.TACKLE : 0) }); }); assert.ok(ev.some(e => e.t === 'tackle' && e.hit === 1 && e.heavy), 'slide'); assert.ok(['knockdown', 'getup'].includes(m.state.players[1].act), m.state.players[1].act);
  run(m, 200, () => {}); assert.equal(m.state.players[1].act, 'move'); assert.ok(m.state.players[1].grounded);
  m = lab({ 1: [0, 0], 6: [2.0, 0] }, 1); ballTo(m, [0.6, .11, 0]); ev = run(m, 40, (i, ins) => { ins[1] = inp({ yaw: Math.PI / 2, mx: 1, btn: i === 11 ? BTN.SKILL : 0 }); ins[6] = inp({ yaw: -Math.PI / 2, mz: i > 5 ? 1 : 0, btn: i === 11 ? BTN.TACKLE : 0 }); }); assert.ok(!ev.some(e => e.t === 'steal'), 'dodge'); assert.equal(m.state.ball.owner, 1);
});
test('keeper: stands in the way, dives, holds at most ~4 s, throws', () => {
  const rate: number[] = []; for (const D of [8, 12, 16, 22]) { let saves = 0, n = 0; for (let k = 0; k < 40; k++) { const m = lab({ 0: [-32.8, 0] }, 5), b = m.state.ball, z = ((k * 7) % 40) / 40 * 6 - 3; ballTo(m, [-34 + D, .11, (k % 3 - 1) * 4]); const o: any = [0, 0, 0]; solveKick(b.p, [-34, 0.3 + (k % 5) * 0.4, z], 27, [0, 0, 0], 1, o); m.state.rng = k; b.v = o; b.lastTouch = 6; b.shotBy = 6; b.shotT = 2; n++; const ev = run(m, 100, (i, ins) => { ins[0] = inp({ yaw: Math.PI / 2, btn: i === 13 ? BTN.TACKLE : 0 }); }); if (!ev.some(e => e.t === 'goal')) saves++; } rate.push(saves / n); }
  console.log('dive saves at 8/12/16/22 m', rate.join()); assert.ok(rate[0] < 0.6 && rate[1] < 0.9 && rate[3] > 0.6);
  const m = lab({ 0: [-32, 0], 2: [-15, 5] }, 5), b = m.state.ball; ballTo(m, [-25, 1, 0], [-10, 2, 0]); let held = 0; const ev = run(m, 420, (i, ins) => { ins[0] = inp({ yaw: Math.PI / 2 - .3 }); if (m.state.players[0].act === 'hold') held++; }); assert.ok(held > 200 && held < 250, 'held ' + held); assert.ok(ev.some(e => e.t === 'kick' && e.kind === 'throw')); assert.ok(b.owner !== 0);
});
test('rules: intro, kickoff, goal, reset, end, golden', () => {
  const m = new Match(setup({ duration: 6 })), ph: string[] = [], ev = run(m, 60 * 30, i => { if (i === 400) { m.state.ball.p = [31, .5, 2.9]; m.state.ball.v = [30, 0, 0]; m.state.ball.owner = -1; m.state.ball.lastTouch = 1; } }); for (const e of ev) if (e.t === 'phase') ph.push(e.phase); assert.deepEqual(ph, ['kickoff', 'play', 'goal', 'kickoff', 'play', 'end']); assert.deepEqual(m.state.score, [1, 0]); assert.equal(m.state.players[1].goals, 1);
  const g = new Match(setup({ duration: 3 })), e2 = run(g, 60 * 20, i => { if (i === 900) { const b = g.state.ball; b.p = [-31, .5, 2.9]; b.v = [-30, 0, 0]; b.owner = -1; b.lastTouch = 1; } }); assert.deepEqual(e2.filter(e => e.t === 'phase').map((e: any) => e.phase), ['kickoff', 'play', 'kickoff', 'golden', 'goal', 'end']); assert.ok((e2.find(e => e.t === 'goal') as any).own);
});
test('step cost', () => {
  const m = new Match(setup({ duration: 9999 })), f = monkey(5), recs: any[] = []; for (let i = 0; i < 6000; i++) { const ins: any[] = []; f(i, ins, undefined); recs.push(ins); } for (let i = 0; i < 6000; i++) m.step(recs[i]);
  const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; }; const t = cpu(); for (let i = 0; i < 6000; i++) m.step(recs[i]); const ms = (cpu() - t) / 6000, t2 = cpu(); for (let i = 0; i < 6000; i++) m.snapshot(); const cs = (cpu() - t2) / 6000; console.log('step ms', ms.toFixed(4), 'snapshot ms', cs.toFixed(4)); assert.ok(ms < 0.15);
});
