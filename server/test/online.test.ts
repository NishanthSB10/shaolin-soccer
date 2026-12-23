import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket as WS } from 'ws';
import { PROTOCOL } from '@ds/shared';
import { startServer } from '../src/server';
import { NetClient } from '../../client/src/net/NetClient';
import { badNetwork, pct, player, sleep, until, type Link } from './netsim';

const SEC = Number(process.env.NET_SECONDS ?? 12);
const links: [string, Link, Link, Link][] = [
  ['good 40 ms', { rtt: 40, jitter: 5, loss: 0 }, { rtt: 40, jitter: 5, loss: 0 }, { rtt: 40, jitter: 5, loss: 0 }],
  ['mixed 60/100/150 ms, jitter 20 ms, 2 % loss', { rtt: 60, jitter: 20, loss: 0.02 }, { rtt: 100, jitter: 20, loss: 0.02 }, { rtt: 150, jitter: 20, loss: 0.02 }],
];
for (const [name, ...ls] of links) test(`2 vs 1 + bots over ${name}`, async () => {
  const srv = await startServer({ port: 0, quiet: true, host: '127.0.0.1' }), nets = await Promise.all(ls.map(l => badNetwork(srv.port, l)));
  const recs = nets.map((n, i) => player(new NetClient(`ws://127.0.0.1:${n.port}`, { store: null }), [60, 90, 144][i], 11 + i)), [a, b, c] = recs;
  try {
    await a.net.create('Ann'); const code = a.net.lobby!.code; await b.net.join(code, 'Ben'); await c.net.join(code.toLowerCase(), 'Cy');
    b.net.send({ t: 'pick', team: 0 }); c.net.send({ t: 'pick', team: 1, slot: 4 }); a.net.send({ t: 'opts', stadium: 'temple', duration: 300, difficulty: 2 });
    await until(() => a.net.lobby!.players.length === 3 && a.net.lobby!.players[1].team === 0 && a.net.lobby!.players[2].team === 1 && a.net.lobby!.stadium === 'temple', 5000, 'lobby');
    a.net.send({ t: 'start' }); await until(() => recs.every(r => r.net.match?.live), 8000, 'live match');
    assert.deepEqual(a.session!.setup.slots.filter(s => !s.bot).map(s => s.name).sort(), ['Ann', 'Ben', 'Cy']);
    await sleep(3000); for (const r of recs) { r.errMe.length = r.errBall.length = r.pop.length = r.lead.length = r.resim.length = 0; } const room = srv.rooms.get(code)!; for (const m of room.members) m.late = 0;
    const b0 = srv.stats(), t0 = performance.now(); await sleep(SEC * 1000); const b1 = srv.stats(), dt = (performance.now() - t0) / 1000;
    recs.forEach((r, i) => { const m = room.members[i];
      console.log(`# ${ls[i].rtt} ms: own body error p50 ${(pct(r.errMe, .5) * 100).toFixed(1)} p95 ${(pct(r.errMe, .95) * 100).toFixed(1)} p99 ${(pct(r.errMe, .99) * 100).toFixed(1)} cm | ball p50 ${(pct(r.errBall, .5) * 100).toFixed(1)} p90 ${(pct(r.errBall, .9) * 100).toFixed(0)} p99 ${(pct(r.errBall, .99) * 100).toFixed(0)} cm | visible pop p99 ${(pct(r.pop, .99) * 100).toFixed(1)} cm | lead ${pct(r.lead, .5)} ticks | resim ${r.net.match!.stats.resimMs.toFixed(2)} ms | late inputs ${(m.late / dt / 60 * 100).toFixed(1)} % | events ${r.events.size}, repeats blocked ${r.net.match!.filter.dupes}, late ${r.net.match!.filter.late}`); });
    console.log(`# server out ${((b1.bytesOut - b0.bytesOut) / dt / 3 / 1024).toFixed(1)} KB/s, in ${((b1.bytesIn - b0.bytesIn) / dt / 3 / 1024).toFixed(1)} KB/s per client`);
    for (const r of recs) { assert.equal(r.dupKeys, 0, 'an event played twice'); assert.ok(pct(r.errMe, .5) < 0.05, 'own body median error'); assert.ok(r.errMe.length > SEC * 4, 'snapshots flow'); }
    // everybody ends up with the same truth
    const st = room.match!.state; for (const r of recs) assert.deepEqual([...r.net.match!.confirmed.score], [...st.score]);

    // Cy's cable is cut: a bot takes over, Cy returns to the same body without a scene reload
    // (the cable stays cut until everybody has noticed, so nothing here depends on how fast the machine is)
    const body = c.session!.me; nets[2].cut(true); await until(() => st.players[body].bot, 8000, 'bot takeover'); await until(() => a.session!.setup.slots[body].bot && b.session!.setup.slots[body].bot, 8000, 'others see the bot'); assert.equal(c.net.status, 'lost');
    nets[2].cut(false);
    await until(() => c.net.status === 'match' && !room.match!.state.players[body].bot && c.net.match!.live, 15000, 'rejoin'); await until(() => !a.session!.setup.slots[body].bot && a.session!.setup.slots[body].name === 'Cy', 8000, 'others see Cy again'); assert.equal(c.session!.me, body); assert.equal(c.starts, 1);
    // Ben leaves for good, Dee joins in progress and takes over a bot
    const ben = b.session!.me; b.net.leave(); assert.equal(b.ends, 1); await until(() => st.players[ben].bot, 3000, 'bot for Ben');
    const d = player(new NetClient(`ws://127.0.0.1:${nets[1].port}`, { store: null }), 60, 5); recs.push(d); await d.net.join(code, 'Dee'); await until(() => !!d.net.match?.live, 6000, 'late join');
    assert.equal(room.match!.state.players[d.session!.me].bot, false); await until(() => a.session!.setup.slots[d.session!.me].name === 'Dee', 5000, 'name of the newcomer');
    // host rematch / stop
    await sleep(500); a.net.send({ t: 'stop' }); await until(() => a.net.status === 'lobby' && d.net.status === 'lobby' && c.net.status === 'lobby', 4000, 'back to lobby'); assert.equal(a.ends, 1);
    a.net.send({ t: 'start' }); await until(() => a.starts === 2 && !!a.net.match?.live, 6000, 'second match');
    a.net.leave(); await until(() => !!d.net.lobby?.players.some(p => p.host), 4000, 'host migration'); c.net.leave(); d.net.leave(); await until(() => srv.rooms.size === 0, 4000, 'room cleanup');
  } finally { for (const r of recs) { r.stop(); r.net.leave(); } nets.forEach(n => n.close()); await srv.close(); }
});

test('lobby rules, chat spam, hostile input', async () => {
  const srv = await startServer({ port: 0, quiet: true, host: '127.0.0.1', graceMs: 400 }), url = `ws://127.0.0.1:${srv.port}`;
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
  const s1 = store(), A = new NetClient(url, { store: s1 }), B = new NetClient(url, { store: null }), errs: string[] = [], chats: number[][] = []; B.onError(m => errs.push(m)); A.onChat((id, who) => chats.push([id, who]));
  try {
    assert.equal(await (await fetch(`http://127.0.0.1:${srv.port}/healthz`)).text(), 'ok');
    await assert.rejects(B.join('ZZZZ', 'B')); assert.match(errs[0], /No room/);
    await A.create('  Al\u202eice\n of the very long name indeed '); const code = A.lobby!.code; assert.match(code, /^[A-Z]{4}$/); assert.equal(A.lobby!.players[0].name, 'Alice of the ver');
    await B.join(code, 'B'); assert.equal(B.lobby!.players.length, 2);
    B.send({ t: 'start' }); await until(() => errs.length === 2); assert.match(errs[1], /host/);
    const mine = A.lobby!.players[0]; B.send({ t: 'pick', team: mine.team, slot: mine.slot }); await until(() => errs.length === 3); assert.match(errs[2], /taken/);
    B.send({ t: 'pick', char: 2, slot: 0 }); await until(() => A.lobby!.players[1].char === 2 && A.lobby!.players[1].slot === 0);
    for (let i = 0; i < 6; i++) B.chat(i % 4); await until(() => chats.length >= 3); await sleep(200); assert.equal(chats.length, 3, 'three quick chats, then mute'); await sleep(3000); B.chat(1); await until(() => chats.length === 4);
    // garbage
    const raw = new WS(url + '/ws'); let shut = 0; raw.on('close', x => { shut = x; }); raw.on('error', () => {}); await new Promise(r => raw.on('open', r));
    for (const g of ['{', 'null', '[]', '"x"', '{"t":"pick"}', '{"t":"in"}', `{"t":"join","v":${PROTOCOL},"code":{"a":1}}`, `{"t":"join","v":${PROTOCOL},"code":"__proto__"}`, '{"t":"create","v":-1}', '{"t":"ping","c":"x"}']) raw.send(g);
    for (let i = 0; i < 40; i++) raw.send(new Uint8Array(40).map(() => Math.random() * 256)); for (let i = 0; i < 40; i++) raw.send('{'); await until(() => shut === 1008, 3000, 'abuser kicked');
    const big = new WS(url + '/ws'); let bigShut = 0; big.on('close', x => { bigShut = x; }); big.on('error', () => {}); await new Promise(r => big.on('open', r)); big.send('x'.repeat(5000)); await until(() => bigShut !== 0);
    assert.equal(B.status, 'lobby');
    // reload: a new page with the same storage gets the same seat back within the grace period
    const pid = A.pid; A['raw'] = () => {}; (A as unknown as { ws: WebSocket }).ws.onclose = null; (A as unknown as { ws: WebSocket }).ws.close(); await sleep(100);
    const A2 = new NetClient(url, { store: s1 }); assert.equal(A2.lastRoom, code); await A2.join(code, 'Alice'); assert.equal(A2.pid, pid); assert.equal(A2.lobby!.players.length, 2);
    A2.leave(); await until(() => !!B.lobby?.players[0]?.host); B.leave(); await until(() => srv.rooms.size === 0);
    clearInterval((A as unknown as { pinger: NodeJS.Timeout }).pinger);
  } finally { A.leave(); B.leave(); await srv.close(); }
});

test('hidden tab: a bot plays on, the player gets the body back at once', async () => {
  const srv = await startServer({ port: 0, quiet: true, host: '127.0.0.1' }), net = new NetClient(`ws://127.0.0.1:${srv.port}`, { store: null }); let go = true, frames = 0;
  const t = setInterval(() => { if (go && net.match) { net.match.advance(1 / 60, i => { i.mz = 1; }); frames++; } }, 1000 / 60);
  try {
    await net.create('Tab'); net.send({ t: 'start' }); await until(() => !!net.match?.live, 5000, 'match'); const room = [...srv.rooms.values()][0], me = net.match!.me, st = room.match!.state; await sleep(300); assert.equal(st.players[me].bot, false);
    go = false; await until(() => st.players[me].bot, 8000, 'bot for the hidden tab'); assert.equal(net.status, 'match'); await sleep(500);
    go = true; await until(() => !st.players[me].bot, 1500, 'body back'); await until(() => st.tick - net.match!.confirmed.tick < 6 && net.match!.cur.tick >= st.tick && !net.match!.stats.stalled, 5000, 'being in sync again'); assert.ok(frames > 0);
  } finally { clearInterval(t); net.leave(); await srv.close(); }
});

test('lost slot messages heal from snapshots and lobby state', async () => {
  const srv = await startServer({ port: 0, quiet: true, host: '127.0.0.1' }), url = `ws://127.0.0.1:${srv.port}`, a = player(new NetClient(url, { store: null }), 60, 1), b = player(new NetClient(url, { store: null }), 60, 2), raw = a.net as unknown as { incoming(d: unknown): void }, inc = raw.incoming.bind(a.net); let lost = 0;
  raw.incoming = d => { if (typeof d === 'string' && d.startsWith('{"t":"slot"')) { lost++; return; } inc(d); };
  try {
    await a.net.create('Ann'); const code = a.net.lobby!.code; await b.net.join(code, 'Ben'); a.net.send({ t: 'start' }); await until(() => !!a.net.match?.live && !!b.net.match?.live, 8000, 'match'); const id = b.session!.me, slot = a.session!.setup.slots[id];
    assert.equal(slot.name, 'Ben'); b.net.leave(); await until(() => slot.bot && slot.name !== 'Ben', 5000, 'bot and its name'); await b.net.join(code, 'Bea'); await until(() => !slot.bot && slot.name === 'Bea', 8000, 'newcomer'); assert.ok(lost >= 2);
  } finally { for (const r of [a, b]) { r.stop(); r.net.leave(); } await srv.close(); }
});
