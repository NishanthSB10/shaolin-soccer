import test from 'node:test';
import assert from 'node:assert/strict';
import { BotBrain, Match, cloneState, decodeInputs, encodeSnapshot, makeSlots, patchSnapshot, type PlayerInput, type SimEvent } from '@ds/shared';
import { NetMatch } from '../../client/src/net/NetMatch';

// Virtual time: a server, a 100 ms link with jitter and a client at 144 Hz whose frame callback starts 0.5-2 ms late at random. What the eye gets is (tick + alpha).
for (const [hz, rtt, jitter] of [[144, 100, 8], [60, 60, 4], [240, 150, 20]]) test(`motion is even at ${hz} Hz, ${rtt} ms`, () => {
  const real = performance.now; let T = 1000, r = 7; const rnd = () => (r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; performance.now = () => T;
  try {
    const setup = { seed: 3, duration: 240, difficulty: 1 as const, stadium: 'dragon' as const, slots: makeSlots([{ team: 0, slot: 3, char: 0, name: 'x' }]) }, srv = new Match(setup), ai = new BotBrain(3, 1), ids = [0, 1, 2, 4, 5, 6, 7, 8, 9], inp: (PlayerInput | undefined)[] = [];
    const down: [number, Uint8Array][] = [], up: [number, Uint8Array][] = [], buf = new Map<number, PlayerInput>(), tmp: PlayerInput[] = []; let newest = 0, late = 0, lastUp = 0, lastDn = 0;
    const link = { rtt, loaded() {}, sendBinary(b: Uint8Array) { lastUp = Math.max(lastUp, T + rtt / 2 + rnd() * jitter); up.push([lastUp, b]); } }, c = new NetMatch({ ...setup, slots: setup.slots.map(x => ({ ...x })) }, 3, cloneState(srv.state), link);
    let nextSrv = T, frame = T, prev = 0, shown = 0; let v0 = 1; const wob: number[] = [], jit: number[] = [], leads: number[] = []; const end = T + 30_000; let last: PlayerInput | undefined;
    while (frame < end) {
      T = frame + 0.5 + rnd() * 1.5;
      while (nextSrv <= T) { const at = nextSrv; while (up.length && up[0][0] <= at) { const n = decodeInputs(up.shift()![1], tmp); for (let i = 0; i < n; i++) if (tmp[i].seq > newest) { buf.set(tmp[i].seq, { ...tmp[i] }); newest = tmp[i].seq; } }
        const ev: SimEvent[] = []; for (let k = 0; k < 2; k++) { ai.think(srv.state, ids, inp); const x = buf.get(srv.state.tick + 1); if (x) last = x; else if (at > 6000) late++; inp[3] = last; ev.push(...srv.step(inp)); }
        const b = encodeSnapshot(srv.state, inp, ev); patchSnapshot(b, newest, newest - srv.state.tick); lastDn = Math.max(lastDn, at + rtt / 2 + rnd() * jitter); down.push([lastDn, b]); nextSrv += 1000 / 30; }
      while (down.length && down[0][0] <= T) c.receive(down.shift()![1]);
      c.advance(1 / hz, i => { i.mz = 1; i.mx = 0; i.yaw += 0.01; i.pitch = 0; i.btn = 16; i.curl = 0; });
      shown = c.cur.tick + c.alpha; if (T > 6000 && prev) { const v = (shown - prev) / (60 / hz); wob.push(Math.abs(v - 1)); jit.push(Math.abs(v - v0)); v0 = v; leads.push(c.stats.lead); } prev = shown; frame += 1000 / hz;
    }
    wob.sort((a, b) => a - b); jit.sort((a, b) => a - b); const q = (p: number) => (wob[Math.floor(wob.length * p)] * 100).toFixed(2);
    console.log(`# ${hz} Hz, ${rtt}+${jitter} ms: frame-to-frame wobble p95 ${(jit[Math.floor(jit.length * .95)] * 100).toFixed(2)} %, tempo error p50 ${q(.5)} % p95 ${q(.95)} % p99 ${q(.99)} % max ${q(.99999)} %, late input ticks ${(late / 1440 * 100).toFixed(1)} %`);
    assert.ok(jit[Math.floor(jit.length * 0.95)] < 0.01, 'visible speed wobble'); assert.ok(wob[Math.floor(wob.length * 0.95)] < 0.02, 'tempo'); assert.ok(late / 1440 < 0.12);
  } finally { performance.now = real; }
});
