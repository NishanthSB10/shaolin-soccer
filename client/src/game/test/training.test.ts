// npx tsx --tsconfig client/tsconfig.json client/src/game/test/training.test.ts : plays the whole training course with scripted input
import './stubs';
import { BTN, type PlayerInput } from '@ds/shared';
import { LocalMatch } from '../../net/LocalMatch';
import { DEFAULTS } from '../settings';
import { Training, trainingSetup } from '../Training';
for (const char of [0, 1, 2, 3, 4, 5] as const) {
  const t = new Training({ ...DEFAULTS, controls: 'classic' }, char), m = new LocalMatch(trainingSetup(char, 'T', 'dragon'), t.me, { beforeTick: s => t.beforeTick(s) }); let yaw = Math.PI / 2, pitch = 0, last = '', since = 0, k = 0, stuck = ''; const log: string[] = []; t.onPlace = y => { yaw = y; };
  const D = (x: number, z: number) => { const p = m.cur.players[1]; return Math.atan2(x - p.p[0], z - p.p[2]); };
  for (let i = 0; i < 60 * 240 && t.prompt.steps; i++) {
    if (t.prompt.title !== last) { if (last) log.push(`${last} ${((i - since) / 60).toFixed(1)}s`); last = t.prompt.title; since = i; k = 0; } if (i - since > 60 * 65) { stuck = last; break; }
    const ev = m.advance(1 / 60, (o: PlayerInput) => {
      const s = m.cur, p = s.players[1], b = s.ball, own = b.owner === 1, dB = Math.hypot(b.p[0] - p.p[0], b.p[2] - p.p[2]); k++; o.mx = 0; o.mz = 1; o.btn = 0; pitch = 0; const chase = () => { yaw = D(b.p[0], b.p[2]); if (dB > 3) o.btn |= BTN.SPRINT; };
      const n = t.prompt.step, c = k % 90;
      if (n === 1) yaw = Math.PI / 2 + k * 0.01; else if (n === 2) { yaw = D(k % 300 < 150 ? 25 : -20, 0); o.btn = BTN.SPRINT; } else if (n === 3) { if (own) yaw = D(k % 400 < 200 ? 20 : -20, 5); else chase(); }
      else if (n === 9) o.btn = c < 4 || (c > 16 && c < 20) ? BTN.JUMP : 0; else if (n === 11) { chase(); if (dB < 3.2 && c < 5) o.btn |= BTN.TACKLE | BTN.SPRINT; } else if (n === 12) o.btn = c < 4 ? BTN.SKILL : 0;
      else if (n === 14) { yaw = Math.atan2(0.75, 0.66); o.btn = BTN.SPRINT | (21.5 - p.p[2] < 1.6 && c % 20 < 10 ? BTN.JUMP : 0); if (p.p[0] > 28) yaw = -0.8; } else if (n === 15) { t.switchedCam = true; }
      else if (n === 10) { o.mz = 0; if (dB < 2.2 && b.p[1] > 0.5 && c % 12 < 6) o.btn = BTN.SHOOT; yaw = Math.PI / 2; if (k % 150 === 149) t.reset(); }
      else if (!own && dB > 0.9) chase(); else { yaw = n === 7 || n === 8 ? D(17, -11) : D(34, 2.4); if (n === 4 || n === 5 || n === 6) { o.btn = c < 34 ? BTN.SHOOT : 0; o.curl = n === 6 ? 0.8 : 0; if (n === 6) t.curl = 0.8; pitch = 0.0; } if (n === 7) o.btn = c < 5 ? BTN.PASS : 0; if (n === 8) o.btn = c < 5 ? BTN.LOB : 0; if (n === 13) o.btn = c < 60 ? BTN.POWER : 0; o.mz = 0.5; }
      o.yaw = yaw; o.pitch = pitch;
    }); for (const e of ev) t.onEvent(e);
  }
  console.log(`char ${char}: ${stuck ? 'STUCK at ' + stuck : 'course done'} | ${log.join(', ')}`);
}

// the Simple course: arrows and S, D, A, W through the real layers, one straightforward player
import { SimpleKeys } from '../SimpleKeys';
import { Steer } from '../Steer';
for (const char of [0, 1, 2, 3, 4, 5] as const) {
  const t = new Training(DEFAULTS, char), m = new LocalMatch(trainingSetup(char, 'T', 'dragon'), t.me, { beforeTick: s => t.beforeTick(s) }), K = new SimpleKeys(), S = new Steer(), cam = Math.PI / 2, log: string[] = []; let last = '', since = 0, k = 0, stuck = '';
  for (let i = 0; i < 60 * 480 && t.prompt.steps; i++) {
    if (t.prompt.title !== last) { if (last) log.push(`${last} ${((i - since) / 60).toFixed(1)}s`); if ((i - since) / 60 > 58 && last) stuck = last; last = t.prompt.title; since = i; k = 0; }
    const ev = m.advance(1 / 60, (o: PlayerInput) => {
      const s = m.cur, p = s.players[1], b = s.ball, own = b.owner === 1, n = t.prompt.step, c = k++ % 80; let x = b.p[0] - p.p[0], z = b.p[2] - p.p[2]; if (own) { x = (n === 1 ? (k % 300 < 150 ? 25 : -10) : n === 4 || n === 5 ? 17 : 25) - p.p[0]; z = (n === 4 || n === 5 ? -11 : n === 3 ? (k % 160 < 80 ? 9 : -9) : 0) - p.p[2]; }
      const a = Math.round((Math.atan2(x, z) - cam) / (Math.PI / 4)) * Math.PI / 4, d = Math.hypot(x, z); o.mx = d > 0.5 ? -Math.sin(a) : 0; o.mz = d > 0.5 ? Math.cos(a) : 0; o.curl = 0;
      o.btn = own && (n === 2 || n === 3) ? c > 10 && c < 38 ? BTN.SHOOT : 0 : own && n === 4 ? c > 10 && c < 15 ? BTN.PASS : 0 : own && n === 5 ? c > 10 && c < 30 ? BTN.PASS : 0 : n === 6 && d < 2 && c % 30 < 5 ? BTN.SHOOT : own && n === 7 ? c > 10 && c < 14 ? BTN.TACKLE : 0 : own && n === 8 ? c > 10 && c < 70 ? BTN.POWER : 0 : 0;
      o.btn = K.apply(o.btn, s, 1, o.mx, o.mz); S.apply(o, s, 1, cam, [0, 0]);
    }); for (const e of ev) t.onEvent(e);
  }
  console.log(`Simple, char ${char}: ${stuck ? 'STUCK at ' + stuck : 'course done'} | ${log.join(', ')}`); if (stuck) throw new Error('stuck at ' + stuck);
}
