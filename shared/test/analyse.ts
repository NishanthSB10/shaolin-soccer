/** Headless bot matches: npx tsx shared/test/analyse.ts [matches=6] [seconds=240] [difficulty=1] [first seed=0] */
import { BotBrain, CHARS, Match, isLive, type Difficulty, type SimEvent } from '../src/index';
import { sane, setup } from './util';
const N = +(process.argv[2] ?? 6), DUR = +(process.argv[3] ?? 240), DIFF = +(process.argv[4] ?? 1) as Difficulty, SEED = +(process.argv[5] ?? 0);
const c: Record<string, number> = {}, add = (k: string, n = 1) => c[k] = (c[k] ?? 0) + n, pow: Record<string, { n: number; g: number; s: number; spoiled: number }> = {}, speeds: number[] = [];
let live = 0, scores: string[] = [], ms = 0, ticks = 0, slowT = 0;
for (let k = 0; k < N; k++) {
  const m = new Match(setup({ seed: 100 + (k + SEED) * 17, duration: DUR, difficulty: DIFF })), ai = new BotBrain(k + SEED + 1, DIFF), ins: any[] = [], ids = [...Array(10).keys()]; let lastPow: { kind: string; team: number; t: number } | null = null, shotBy = -1, shotTick = -999, last = -1, passFrom = -1;
  for (let i = 0; i < 60 * (DUR * 2 + 200) && m.state.phase !== 'end'; i++) {
    ai.think(m.state, ids, ins); const ev: SimEvent[] = m.step(ins); ticks++; const s = m.state, b = s.ball; const bad = sane(s); if (bad) { console.log('BAD', bad); process.exit(1); }
    if (isLive(s)) { live++; if (s.slow < 0.9) slowT++; if (b.owner >= 0) { add(s.players[b.owner].team ? 'owned1' : 'owned0'); if (b.owner !== last) { add('possessions'); if (passFrom >= 0) { if (passFrom !== b.owner && s.players[passFrom].team === s.players[b.owner].team) add('passOK'); passFrom = -1; } } last = b.owner; } for (const p of s.players) if (p.act === 'knockdown' || p.act === 'getup') add('floorTicks'); }
    for (const e of ev) {
      if (e.t === 'kick') { if (['pass', 'lob', 'throw'].includes(e.kind)) { add(e.kind); passFrom = e.who; } else { add('shot'); add('shot:' + e.kind); speeds.push(Math.hypot(...e.v)); passFrom = -1; if (b.shotT > 0) add('onTarget'); shotBy = e.who; shotTick = i; } }
      if (e.t === 'goal') { add('goal'); if (e.own) add('ownGoal'); if (lastPow && lastPow.team === e.team && i - lastPow.t < 180) { pow[lastPow.kind].g++; add('powerGoal'); lastPow = null; } }
      if (e.t === 'save') { add(e.caught ? 'saveCatch' : 'saveParry'); if (lastPow) { pow[lastPow.kind].s++; lastPow = null; } }
      if (e.t === 'steal') add('steal'); if (e.t === 'tackle') add(e.hit >= 0 ? (e.heavy ? 'slideHit' : 'pokeHit') : 'tackleMiss'); if (e.t === 'dodge') add('dodge'); if (e.t === 'clash') add('clash'); if (e.t === 'bounce') add('bounce:' + e.on);
      if (e.t === 'power') { const off = s.players[e.who].actVar === 0; if (off) { (pow[e.kind] ??= { n: 0, g: 0, s: 0, spoiled: 0 }).n++; lastPow = { kind: e.kind, team: s.players[e.who].team, t: i }; } else add('def:' + e.kind); }
      if (e.t === 'jump' && e.wind) add('windstep');
    }
  }
  scores.push(m.state.score.join('-') + (m.state.clock <= 0 ? '' : '*'));
}
const per = (k: string) => ((c[k] ?? 0) / N).toFixed(1);
console.log(`${N} matches of ${DUR}s, difficulty ${DIFF}: ${scores.join('  ')}`);
console.log('per match:', ['goal', 'powerGoal', 'ownGoal', 'shot', 'onTarget', 'saveCatch', 'saveParry', 'pass', 'lob', 'throw', 'passOK', 'possessions', 'steal', 'pokeHit', 'slideHit', 'tackleMiss', 'dodge', 'windstep', 'clash'].map(k => `${k} ${per(k)}`).join(', '));
console.log('possession', ((c.owned0 ?? 0) / live * 100).toFixed(0) + '% / ' + ((c.owned1 ?? 0) / live * 100).toFixed(0) + '%', 'loose', (100 - ((c.owned0 ?? 0) + (c.owned1 ?? 0)) / live * 100).toFixed(0) + '%', 'slow-mo', (slowT / live * 100).toFixed(1) + '%', 'on the floor per player', ((c.floorTicks ?? 0) / live * 10).toFixed(1) + '%');
speeds.sort((a, b) => a - b); if (speeds.length) console.log('shot speed min/median/max', speeds[0].toFixed(1), speeds[speeds.length >> 1].toFixed(1), speeds.at(-1)!.toFixed(1), JSON.stringify(Object.fromEntries(Object.entries(c).filter(([k]) => /^(shot|def|bounce):/.test(k)).map(([k, v]) => [k, +(v / N).toFixed(1)]))));
for (const ch of CHARS) { const p = pow[ch.power]; if (p) console.log(`  ${ch.powerName.padEnd(16)} shots ${p.n}  goals ${p.g} (${(p.g / p.n * 100).toFixed(0)}%)  saves ${p.s}`); }
{ // replay cost, CPU time (the machine may be busy)
  const m = new Match(setup({ seed: 5, duration: 60 })), ai = new BotBrain(3, DIFF), rec: any[] = [], ids = [...Array(10).keys()]; for (let i = 0; i < 4000; i++) { const ins: any[] = []; ai.think(m.state, ids, ins); rec.push(ins.map(x => ({ ...x }))); m.step(ins); }
  const run1 = () => { const r = new Match(setup({ seed: 5, duration: 60 })); const t = process.cpuUsage(); for (const x of rec) r.step(x); const u = process.cpuUsage(t); return (u.user + u.system) / 1000 / rec.length; }; run1(); console.log('step CPU', run1().toFixed(4), 'ms', ticks, 'ticks'); void ms; }
