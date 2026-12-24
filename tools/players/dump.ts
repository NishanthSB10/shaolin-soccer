/** Runs the real animation controller in node and dumps skinning matrices for sheet.py (no browser needed).
 *  npx tsx tools/players/dump.ts scenario.json out.bin
 *  scenario: [{ char, steps: [{ n, dt?, every?, set: {...PlayerState}, ball?: [x,y,z], owner?, ev?: SimEvent, fp? }] }]; output: per recorded frame: root x,y,z,body, eye xyz, ball xyz, 56*16 matrices */
import fs from 'node:fs'; import { performance } from 'node:perf_hooks'; import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { chars, parseChar, parseClips } from '../../client/src/players/assets'; import { Motion } from '../../client/src/players/motion';
const D = new URL('../../client/public/assets/players/', import.meta.url).pathname, rd = (f: string) => { const b = fs.readFileSync(D + f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
await MeshoptDecoder.ready; parseClips(rd('clips.bin')); for (let i = 0; i < 6; i++) if (fs.existsSync(D + `c${i}.bin`)) chars[i] = { ...parseChar(rd(`c${i}.bin`)), tex: null as never };
const S = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), out: number[][] = [], info: unknown[] = []; let ms = 0, cnt = 0;
for (const sc of S) {
  const M = new Float32Array(1024), m = new Motion(chars[sc.char], sc.id ?? 1, M), p: any = { id: 1, team: 0, slot: 1, char: sc.char, p: [0, 0, 0], v: [0, 0, 0], yaw: 0, pitch: 0, body: 0, grounded: true, act: 'move', actT: 0, actDir: 0, actVar: 0, charge: 0, goals: 0 }, pl: any[] = []; pl[p.id] = p; const ball: any = { p: [0, .11, 30], v: [0, 0, 0], w: [0, 0, 0], owner: -1 }, f: any = { dt: 0, simDt: 0, time: 0, me: -1, state: { players: pl, ball } }; let first = out.length;
  for (const st of sc.steps) {
    const dt = st.dt ?? 1 / 60; if (st.set) for (const k in st.set) p[k] = Array.isArray(st.set[k]) ? [...st.set[k]] : st.set[k]; if (st.ball) ball.p = st.ball; if (st.owner !== undefined) ball.owner = st.owner; if (st.fp !== undefined) m.fp = st.fp; if (st.ev) m.onEvent({ who: 1, ...st.ev });
    for (let i = 0; i < st.n; i++) {
      f.dt = f.simDt = dt; f.time += dt; if (i) p.actT += dt; if (st.g) { p.v[1] -= st.g * dt; } for (let k = 0; k < 3; k++) p.p[k] += p.v[k] * dt; if (st.g && p.p[1] <= 0) { p.p[1] = 0; if (p.v[1] < 0) { p.v[1] = 0; p.grounded = true; } } if (st.turn) { p.body += st.turn * dt; p.yaw += st.turn * dt; } if (st.ballRel) { const s = Math.sin(p.body), c = Math.cos(p.body), [x, y, z] = st.ballRel; ball.p = [p.p[0] + x * c + z * s, p.p[1] + y, p.p[2] - x * s + z * c]; }
      m.camPitch = p.pitch; if (st.cam) m.cam.set(st.cam); const t = performance.now(); m.update(p, f); ms += performance.now() - t; cnt++;
      if (st.every && i % st.every === 0) { out.push([m.px, m.py, m.pz, m.body, ...m.eye, ...ball.p, ...M.subarray(0, 56 * 16)]); }
    }
  }
  info.push({ char: sc.char, name: sc.name, first, n: out.length - first });
}
fs.writeFileSync(process.argv[3], new Uint8Array(new Float32Array(out.flat()).buffer)); fs.writeFileSync(process.argv[3] + '.json', JSON.stringify(info)); console.log('frames', out.length, 'update', (ms / cnt * 1000).toFixed(1), 'us per player');
