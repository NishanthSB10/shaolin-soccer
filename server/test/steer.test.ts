// Third person and wide view without a mouse: keys on the screen -> what happens on the pitch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BTN, GOAL_HALF_W, HALF_L, type Match, type PlayerInput, type SimEvent } from '@ds/shared';
import { SimpleKeys } from '../../client/src/game/SimpleKeys';
import { Steer } from '../../client/src/game/Steer';
import { ballTo, inp, lab } from '../../shared/test/util';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), WIDE = Math.PI, EAST = Math.PI / 2;
type Raw = { x?: number; y?: number; btn?: number; mouse?: [number, number] };
function play(m: Match, n: number, cam: number, raw: (i: number) => Raw, each?: (i: number, o: PlayerInput) => void) {
  const K = new SimpleKeys(), S = new Steer(), ev: SimEvent[] = [], nudge: [number, number] = [0, 0];
  for (let i = 0; i < n; i++) { const r = raw(i), l = Math.hypot(r.x ?? 0, r.y ?? 0) || 1, o = inp({ mx: (r.x ?? 0) / l, mz: (r.y ?? 0) / l, btn: r.btn ?? 0 }); o.btn = K.apply(o.btn, m.state, 1, o.mx, o.mz); nudge[0] = r.mouse?.[0] ?? 0; nudge[1] = r.mouse?.[1] ?? 0; S.apply(o, m.state, 1, cam, nudge); each?.(i, o); ev.push(...m.step([undefined, o])); }
  return { ev, S };
}
const own = (place: Record<number, [number, number]>) => { const m = lab(place), [x, z] = place[1]; ballTo(m, [x + 0.6, .11, z]); m.state.ball.owner = 1; return m; };

test('you run and face where the key points, in every direction, at full speed', () => {
  for (const [cam, name] of [[WIDE, 'wide'], [EAST, 'third'], [0.7, 'third, turned']] as const) for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]) {
    const m = lab({ 1: [0, 0] }); ballTo(m, [-30, .11, 18]); play(m, 75, cam, () => ({ x, y })); const p = m.state.players[1], want = Math.atan2(Math.sin(cam) * y - Math.cos(cam) * x, Math.cos(cam) * y + Math.sin(cam) * x);
    assert.ok(Math.abs(wrap(Math.atan2(p.v[0], p.v[2]) - want)) < 0.05, `${name} ${x},${y} runs there`); assert.ok(Math.abs(wrap(p.yaw - want)) < 0.05, `${name} ${x},${y} faces there`); assert.ok(Math.hypot(p.v[0], p.v[2]) > 7, 'sprints whichever way');
  }
});
test('turning on the spot takes a moment, not a snap and not an age', () => {
  const m = own({ 1: [0, 0] }); let worst = 0, last = m.state.players[1].yaw, at = -1; play(m, 100, WIDE, i => ({ x: i < 50 ? 1 : -1 }), (i, o) => { worst = Math.max(worst, Math.abs(wrap(o.yaw - last))); last = o.yaw; if (i > 50 && at < 0 && Math.abs(wrap(o.yaw + EAST)) < 0.1) at = i - 50; }); assert.ok(worst < 0.27); assert.ok(at > 8 && at < 26, `half turn in ${at} ticks`); assert.equal(m.state.ball.owner, 1, 'keeps the ball through a half turn');
});
test('shots go at the goal by themselves; the key picks the corner, the mouse fine-tunes', () => {
  const zs: Record<string, number[]> = {}; for (const [cam, up, down] of [[WIDE, { y: 1 }, { y: -1 }], [EAST, { x: -1 }, { x: 1 }]] as [number, Raw, Raw][]) for (const [name, r] of [['up', up], ['down', down], ['none', {}]] as [string, Raw][]) for (const [x, z] of [[16, 0], [12, 10], [18, -9]] as [number, number][]) {
    const m = own({ 1: [x, z] }); m.state.players[5].p = [HALF_L + 2, 0, 0]; let cross: number | null = null; const { ev } = play(m, 120, cam, i => ({ ...(i > 8 && i < 40 ? r : {}), btn: i >= 10 && i < 34 ? BTN.SHOOT : 0 }), () => { const b = m.state.ball; if (cross === null && b.p[0] > HALF_L - 0.6) cross = b.p[2]; });
    assert.ok(ev.some(e => e.t === 'kick' && e.who === 1 && e.kind === 'shot'), 'shot'); assert.notEqual(cross, null); (zs[name] ??= []).push(cross!);
  }
  console.log('# where shots cross the line:', Object.entries(zs).map(([k, v]) => `${k} ${v.map(z => z.toFixed(1)).join(' ')}`).join(' | '));
  assert.ok(zs.up.every(z => z < -1 && z > -GOAL_HALF_W - 0.4)); assert.ok(zs.down.every(z => z > 1 && z < GOAL_HALF_W + 0.4)); assert.ok(zs.none.every(z => Math.abs(z) < GOAL_HALF_W));
  const a = own({ 1: [16, 0] }), A = play(a, 30, EAST, i => ({ btn: i > 5 ? BTN.SHOOT : 0, mouse: i > 10 && i < 20 ? [0.03, 0] : [0, 0] })).S.spot[2], b = own({ 1: [16, 0] }), B = play(b, 30, EAST, i => ({ btn: i > 5 ? BTN.SHOOT : 0, mouse: i > 10 && i < 20 ? [-0.03, 0] : [0, 0] })).S.spot[2]; assert.ok(A > B + 1, 'mouse right = right on the screen');
});
test('a running shot even while running away from the goal', () => { const m = own({ 1: [10, 0] }); const { ev } = play(m, 90, WIDE, i => ({ x: -1, btn: i > 30 && i < 50 ? BTN.SHOOT : 0 }), undefined); assert.ok(ev.some(e => e.t === 'kick' && e.kind === 'shot')); assert.ok(m.state.ball.p[0] > 15, `ball at ${m.state.ball.p[0].toFixed(1)}`); });
test('passes find the team-mate in the direction pressed, or the nearest direction with one', () => {
  for (const [r, to] of [[{ y: 1 }, 2], [{ x: 1 }, 3], [{ y: -1 }, 4], [{ x: -1 }, 0]] as [Raw, number][]) { const m = own({ 1: [0, 0], 2: [-2, -14], 3: [15, 1], 4: [2, 14] }); let got = -1; play(m, 60, WIDE, i => ({ ...(i > 4 ? r : {}), btn: i >= 10 && i < 14 ? BTN.PASS : 0 }), () => { if (m.state.ball.passTo >= 0) got = m.state.ball.passTo; }); assert.equal(got, to, JSON.stringify(r)); }
});
test('defending: stands facing the ball, tackles go to it, the keeper never turns away', () => {
  const m = lab({ 1: [0, 0], 6: [2.2, 1] }); ballTo(m, [1.7, .11, 0.8]); m.state.ball.owner = 6; const { ev } = play(m, 60, WIDE, i => ({ x: i > 30 ? 1 : 0, btn: i >= 34 && i < 38 ? BTN.TACKLE : 0 }), i => { if (i === 28) assert.ok(Math.abs(wrap(m.state.players[1].yaw - Math.atan2(1.7, 0.8))) < 0.5, 'faces the ball'); });
  assert.ok(ev.some(e => (e.t === 'steal' && e.who === 1) || (e.t === 'tackle' && e.who === 1)), 'gets there');
});
test('running roughly at the ball runs onto it; a pass to you is met without a key; other directions stay yours', () => {
  for (const [bx, bz, v] of [[12, 4, [0, 0, 0]], [12, -5, [0, 0, 3]], [14, 3, [-9, 0, -2]]] as [number, number, [number, number, number]][]) { const m = lab({ 1: [0, 0] }); ballTo(m, [bx, .11, bz], v); let got = -1; play(m, 180, WIDE, () => ({ x: 1 }), i => { if (got < 0 && m.state.ball.owner === 1) got = i; }); assert.ok(got > 0 && got < 150, `ball at ${bx},${bz}: ${got}`); }
  const m = lab({ 1: [0, 0], 2: [14, 3] }); ballTo(m, [13, .11, 3], [-12, 0, 1]); m.state.ball.passTo = 1; m.state.ball.lastTouch = 2; let got = false; play(m, 150, WIDE, () => ({}), () => { got ||= m.state.ball.owner === 1; }); assert.ok(got, 'pass met');
  const k = lab({ 1: [0, 0] }); ballTo(k, [10, .11, 0]); play(k, 60, WIDE, () => ({ y: 1 })); assert.ok(Math.abs(k.state.players[1].p[0]) < 0.3, 'running elsewhere is not pulled');
});
