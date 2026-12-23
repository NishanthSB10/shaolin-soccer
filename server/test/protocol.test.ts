import test from 'node:test';
import assert from 'node:assert/strict';
import { BotBrain, Match, cloneState, decodeInputs, decodeSnapshot, encodeInputs, encodeSnapshot, makeSlots, patchSnapshot, quantizeInput, unknownFields, type MatchState, type PlayerInput, type SimEvent, type Snapshot } from '@ds/shared';

const setup = { seed: 7, duration: 240, difficulty: 1 as const, stadium: 'dragon' as const, slots: makeSlots([]) };
const inp = (seq: number, x: Partial<PlayerInput> = {}): PlayerInput => ({ seq, mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0, curl: 0, ...x });
const blankSnap = (s: MatchState): Snapshot => ({ ack: 0, margin: 0, s: cloneState(s), held: s.players.map(() => inp(0)), ev: [] });

test('inputs survive the wire, and quantizeInput predicts exactly what arrives', () => {
  const src = [inp(100, { mx: -0.333, mz: 1, yaw: -2.9, pitch: 0.61, btn: 129, curl: 0.77 }), inp(101, { yaw: 9.1, pitch: -1.4 }), inp(102, { mx: 5, btn: 16 })];
  const b = encodeInputs(102, 3, s => src[s - 100]), out: PlayerInput[] = [];
  assert.equal(b.length, 6 + 24); assert.equal(decodeInputs(b, out), 3);
  for (let i = 0; i < 3; i++) assert.deepEqual(out[i], quantizeInput({ ...src[i] }));
});

test('malformed input packets are rejected', () => {
  const ok = encodeInputs(10, 2, s => inp(s)), out: PlayerInput[] = [];
  assert.equal(decodeInputs(ok, out), 2);
  assert.equal(decodeInputs(ok.subarray(0, 9), out), 0); assert.equal(decodeInputs(new Uint8Array(0), out), 0); assert.equal(decodeInputs(new Uint8Array([1, 200, 0, 0, 0, 0]), out), 0);
  const evil = ok.slice(); evil[6] = 127; assert.equal(decodeInputs(evil, out), 0, 'over-speed stick');
  for (let k = 0; k < 2000; k++) { const r = new Uint8Array(6 + 8 * (k % 9)).map(() => Math.random() * 256); r[0] = 1; decodeInputs(r, out); }
});

test('a snapshot of a real match round-trips within quantisation, small, and knows every field of the sim', () => {
  const m = new Match(setup), ai = new BotBrain(1, 1), ids = m.state.players.map(p => p.id), inputs: (PlayerInput | undefined)[] = [], snap = blankSnap(m.state);
  let ev: SimEvent[] = [], max = 0, sum = 0, n = 0;
  for (let t = 0; t < 60 * 60; t++) {
    ai.think(m.state, ids, inputs); ev.push(...m.step(inputs).filter(e => e.t !== 'step'));
    if (t % 2) continue;
    const b = encodeSnapshot(m.state, inputs, ev); patchSnapshot(b, 123456789, -7); max = Math.max(max, b.length); sum += b.length; n++;
    assert.ok(decodeSnapshot(b, snap)); assert.equal(snap.ack, 123456789); assert.equal(snap.margin, -7);
    assert.equal(snap.ev.length, ev.length);
    for (let i = 0; i < ev.length; i++) { assert.equal(snap.ev[i].key, ev[i].key); assert.deepEqual(Object.keys(snap.ev[i]).sort(), Object.keys(ev[i]).sort()); close(snap.ev[i], ev[i], 'event.' + ev[i].t); }
    close(snap.s, m.state, 's'); ev = [];
    for (const i of ids) { const h = snap.held[i], x = inputs[i]!; assert.equal(h.btn, x.btn); assert.ok(Math.abs(h.mx - x.mx) < 0.006 && Math.abs(Math.sin(h.yaw - x.yaw)) < 0.001); }
  }
  assert.deepEqual(unknownFields(m.state), [], 'the sim added state: teach protocol.ts about it');
  console.log(`# snapshot bytes: mean ${(sum / n).toFixed(0)}, max ${max}`);
  assert.ok(sum / n < 700);
});

const ANG = new Set(['yaw', 'body', 'actDir']);
function close(a: unknown, b: unknown, path: string): void {
  if (typeof b === 'number') { const k = path.slice(path.lastIndexOf('.') + 1); const d = ANG.has(k) ? Math.abs(Math.sin(((a as number) - b) / 2)) * 2 : Math.abs((a as number) - b); assert.ok(d <= (path.includes('.w.') ? 0.02 : /actVar/.test(path) ? 0.02 : /dir|\.n\./.test(path) ? 0.01 : 0.0051), `${path}: ${a} vs ${b}`); }
  else if (b && typeof b === 'object') for (const k in b) close((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], path + '.' + k);
  else assert.equal(a, b, path);
}

test('unknown fields still travel', () => {
  const m = new Match(setup), s = m.state as unknown as Record<string, unknown> & MatchState; s.extra = { a: [1, 2] }; (s.players[3] as unknown as Record<string, unknown>).combo = 2;
  const out = blankSnap(new Match(setup).state); assert.ok(decodeSnapshot(encodeSnapshot(s, [], []), out));
  assert.deepEqual((out.s as unknown as Record<string, unknown>).extra, { a: [1, 2] }); assert.equal((out.s.players[3] as unknown as Record<string, unknown>).combo, 2);
});

test('makeSlots: humans keep their pick, bots never double it', () => {
  const s = makeSlots([{ team: 0, slot: 3, char: 0, name: 'A' }, { team: 0, slot: 4, char: 1, name: 'B' }, { team: 1, slot: 0, char: 2, name: 'C' }]);
  assert.equal(s.length, 10); assert.equal(s.filter(x => !x.bot).length, 3); assert.equal(s[3].char, 0); assert.equal(s[5].char, 2);
  for (const t of [0, 5]) assert.equal(s.slice(t + 1, t + 5).filter(x => x.char === s[3].char).length <= 1, true);
});
