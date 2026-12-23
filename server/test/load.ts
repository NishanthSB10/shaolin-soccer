// CPU, memory and bandwidth per room on the built server: npm run build:server && npx tsx --tsconfig server/tsconfig.json server/test/load.ts [rooms] [humans] [seconds]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { BTN, PROTOCOL, encodeInputs, type PlayerInput, type ServerMsg } from '@ds/shared';

const [rooms, humans, secs] = [process.argv[2] ?? 3, process.argv[3] ?? 3, process.argv[4] ?? 20].map(Number), port = 8790 + Math.floor(Math.random() * 100);
const srv = spawn(process.execPath, [...(process.env.PROF ? ['--cpu-prof', '--cpu-prof-dir=/tmp/ss-ainet/prof'] : []), fileURLToPath(new URL('../dist/index.js', import.meta.url))], { env: { ...process.env, PORT: String(port), NODE_OPTIONS: '' }, stdio: 'ignore' });
const cpu = () => { const f = readFileSync(`/proc/${srv.pid}/stat`, 'utf8').split(') ')[1].split(' '); return (Number(f[11]) + Number(f[12])) / 100; }, sys = () => Number(readFileSync(`/proc/${srv.pid}/stat`, 'utf8').split(') ')[1].split(' ')[12]) / 100; // utime + stime, s
const rss = () => Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${srv.pid}/status`, 'utf8'))![1]) / 1024;
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms)); let bin = 0, bout = 0, snaps = 0; const gaps: number[] = [];

function client(code: string | null, n: number): Promise<{ ws: WebSocket; code: string }> {
  return new Promise(res => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`); let tick = 0, last = 0, t = 0; const ins = new Map<number, PlayerInput>();
    ws.on('open', () => ws.send(JSON.stringify(code ? { t: 'join', code, name: 'p' + n, v: PROTOCOL } : { t: 'create', name: 'host', v: PROTOCOL })));
    ws.on('message', (d: Buffer, binary) => {
      bin += d.length + 4;
      if (binary) { snaps++; const now = performance.now(); if (last) gaps.push(now - last); last = now; tick = d.readUInt32LE(6); return; }
      const m = JSON.parse(d.toString()) as ServerMsg; if (m.t === 'joined') res({ ws, code: m.lobby.code }); if (m.t === 'match') ws.send('{"t":"loaded"}');
    });
    setInterval(() => { if (!tick || ws.readyState !== 1) return; t++; const T = tick + 8; for (let k = T - 3; k <= T; k++) ins.set(k, { seq: k, mx: 0, mz: 1, yaw: t / 20 + n, pitch: 0, btn: (t >> 4) % 5 ? BTN.SPRINT : BTN.SHOOT, curl: 0 }); const b = encodeInputs(T, 4, s => ins.get(s)!); ws.send(b); bout += b.length + 8; ins.delete(T - 8); }, 1000 / 30);
  });
}
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) break; } catch { await sleep(250); } } await sleep(300); const idle = cpu();
for (let r = 0; r < rooms; r++) { const h = await client(null, 0); for (let i = 1; i < humans; i++) await client(h.code, i); h.ws.send('{"t":"start"}'); }
await sleep(4000); const c0 = cpu(), k0 = sys(), t0 = performance.now(), b0 = bin, o0 = bout, s0 = snaps; gaps.length = 0; await sleep(secs * 1000);
const dt = (performance.now() - t0) / 1000, used = (cpu() - c0) / dt, kern = (sys() - k0) / dt; gaps.sort((a, b) => a - b);
console.log(`${rooms} rooms x ${humans} humans: CPU ${(used * 100).toFixed(1)} % of one core (${(used * 100 / rooms).toFixed(2)} % per room, of it ${(kern * 100 / rooms).toFixed(2)} kernel), RSS ${rss().toFixed(0)} MB, start-up CPU ${idle.toFixed(2)} s`);
console.log(`per client: down ${((bin - b0) / dt / rooms / humans / 1024).toFixed(1)} KB/s, up ${((bout - o0) / dt / rooms / humans / 1024).toFixed(1)} KB/s, ${((snaps - s0) / dt / rooms / humans).toFixed(1)} snapshots/s, gap p50 ${gaps[gaps.length >> 1].toFixed(0)} p99 ${gaps[Math.floor(gaps.length * 0.99)].toFixed(0)} ms`);
srv.kill('SIGTERM'); await sleep(1500); process.exit(0);
