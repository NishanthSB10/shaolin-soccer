import test from 'node:test';
import assert from 'node:assert/strict';
import { bestSwitch, canTake, switchPhase } from '@ds/shared';
import { startServer } from '../src/server';
import { NetClient } from '../../client/src/net/NetClient';
import { badNetwork, pct, player, sleep, until, type Rec } from './netsim';

const body = (r: Rec) => r.session!.me;
test('switching online: two friends in one team over a bad network', async () => {
  const srv = await startServer({ port: 0, quiet: true, host: '127.0.0.1' }), ls = [{ rtt: 60, jitter: 15, loss: 0.01 }, { rtt: 140, jitter: 20, loss: 0.02 }], nets = await Promise.all(ls.map(l => badNetwork(srv.port, l)));
  const recs = nets.map((n, i) => player(new NetClient(`ws://127.0.0.1:${n.port}`, { store: null }), 60, 21 + i)), [a, b] = recs;
  try {
    await a.net.create('Ann'); const code = a.net.lobby!.code; await b.net.join(code, 'Ben'); b.net.send({ t: 'pick', team: 0 }); await until(() => a.net.lobby!.players[1]?.team === 0, 4000, 'one team');
    a.net.send({ t: 'start' }); await until(() => recs.every(r => r.net.match?.live), 8000, 'live'); const room = srv.rooms.get(code)!, st = () => room.match!.state;
    await until(() => recs.every(r => switchPhase(r.session!.view)), 15000, 'play');
    // both keep changing bodies, sometimes for the same one
    let asked = 0, refused = 0, undone = 0; const errNew: number[] = []; const end = performance.now() + 14000;
    while (performance.now() < end) {
      const r = Math.random() < .5 ? a : b, s = r.session!.view; if (!switchPhase(s)) { await sleep(100); continue; }
      const t = bestSwitch(s, body(r), Math.random() * 6.28, Math.random() < .5 ? 0 : 1 << (1 + Math.floor(Math.random() * 4))); if (t < 0) { await sleep(50); continue; }
      asked++; r.errMe.length = 0; if (!r.session!.switchTo(t)) refused++; else { assert.equal(body(r), t, 'acts at once'); await sleep(450); if (body(r) !== t) undone++; else errNew.push(...r.errMe); }
      const bodies = room.members.map(m => m.body); assert.equal(new Set(bodies).size, bodies.length, 'one body each'); assert.equal(st().players.filter(p => !p.bot).length, 2, 'two people, eight bots');
    }
    await sleep(900); recs.forEach((r, i) => assert.equal(body(r), room.members[i].body, 'client and server agree'));
    console.log(`# ${asked} switches, ${refused} not possible, ${undone} undone by the server; own body error right after a switch p50 ${(pct(errNew, .5) * 100).toFixed(1)} cm, p95 ${(pct(errNew, .95) * 100).toFixed(1)} cm`);
    assert.ok(asked > 15 && refused + undone < asked * .3); assert.ok(pct(errNew, .5) < 0.06, 'our inputs land in the new body'); for (const r of recs) assert.equal(r.dupKeys, 0);
    // names travel with the people
    await until(() => recs.every(r => r.session!.setup.slots[body(a)].name === 'Ann' && r.session!.setup.slots[body(b)].name === 'Ben'), 4000, 'names'); assert.equal(a.session!.setup.slots.filter(s => s.name === 'Ann').length, 1);
    // the very same bot at the very same moment: one gets it, the other keeps a body
    let duel = 0; for (let k = 0; k < 6; k++) {
      await until(() => recs.every(r => switchPhase(r.session!.view)), 15000, 'play'); const t = [1, 2, 3, 4].find(i => canTake(a.session!.view, body(a), i) && canTake(b.session!.view, body(b), i)); if (t === undefined) { await sleep(300); continue; }
      a.session!.switchTo(t); b.session!.switchTo(t); await sleep(900); const x = room.members.map(m => m.body); assert.notEqual(x[0], x[1]); assert.ok(x.includes(t)); assert.equal(body(a), x[0]); assert.equal(body(b), x[1]); duel++;
    } assert.ok(duel >= 3);
    // Ben's cable is cut after switching: he returns to the body he had; a newcomer finds a free one although his seat's body is taken
    const had = body(b); nets[1].cut(true); await until(() => st().players[had].bot, 8000, 'bot'); nets[1].cut(false); await until(() => b.net.status === 'match' && !st().players[had].bot, 15000, 'back'); assert.equal(body(b), had);
    const c = player(new NetClient(`ws://127.0.0.1:${srv.port}`, { store: null }), 60, 5); recs.push(c); await c.net.join(code, 'Cy'); await until(() => !!c.net.match?.live, 8000, 'late join'); assert.equal(new Set(room.members.map(m => m.body)).size, 3);
    // host option
    a.net.send({ t: 'stop' }); await until(() => a.net.status === 'lobby', 4000, 'lobby'); a.net.send({ t: 'opts', switching: false }); await until(() => b.net.lobby?.switching === false, 4000, 'option'); a.net.send({ t: 'start' }); await until(() => !!a.net.match?.live && switchPhase(a.session!.view), 20000, 'second match');
    const s = a.session!.view, t = bestSwitch(s, body(a), 0); assert.ok(t >= 0); assert.equal(a.session!.switchTo(t), false); a.net.send({ t: 'switch', id: t, tick: 1, n: 99 }); const m = room.members[0].body; await sleep(400); assert.equal(room.members[0].body, m, 'the server refuses too');
  } finally { for (const r of recs) { r.stop(); r.net.leave(); } nets.forEach(n => n.close()); await srv.close(); }
});
