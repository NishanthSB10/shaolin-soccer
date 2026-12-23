// npx tsx client/src/game/test/pacing.test.ts : how even is the motion of a point at 10 m/s, drawn from 60 Hz ticks, on noisy displays?
import { DT } from '@ds/shared';
import { Pacer } from '../pacing';
let seed = 1; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
function run(hz: number, jitterMs: number, hitchEvery: number, useSnap: boolean) {
  const pacer = new Pacer(); let ts = 0, acc = 0, prev = 0, cur = 0, last = 0, wall = 0, sim = 0; const steps: number[] = [];
  for (let i = 0; i < hz * 20; i++) {
    const miss = hitchEvery && i % hitchEvery === hitchEvery - 1 ? 1 : 0; wall += (1 + miss) / hz; const seen = wall * 1000 + (rnd() - 0.5) * 2 * jitterMs;
    const raw = (seen - ts) / 1000; ts = seen; let dt = pacer.next(seen); if (!useSnap && i) dt = raw; if (dt > 0.1) dt = 0.1; sim += dt;
    acc += dt; while (acc >= DT) { acc -= DT; prev = cur; cur += 10 * DT; } const x = prev + (cur - prev) * (acc / DT);
    if (i > hz) steps.push((x - last) / ((1 + miss) / hz)); last = x;
  }
  const m = steps.reduce((a, b) => a + b) / steps.length, sd = Math.sqrt(steps.reduce((a, b) => a + (b - m) ** 2, 0) / steps.length); return { speed: +m.toFixed(3), wobblePct: +(sd / m * 100).toFixed(2), worstPct: +(Math.max(...steps.map(s => Math.abs(s - m))) / m * 100).toFixed(1), driftMs: +((sim - wall) * 1000).toFixed(1) };
}
for (const hz of [59.94, 60, 120, 144, 165, 240]) for (const h of [0, 97]) console.log(`${hz} Hz ±0.5 ms${h ? ' dropped frame every 97' : ''}`.padEnd(42), 'raw', JSON.stringify(run(hz, 0.5, h, false)), 'paced', JSON.stringify(run(hz, 0.5, h, true)));
