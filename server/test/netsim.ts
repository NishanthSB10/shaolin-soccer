// A bad network between real sockets: delay, jitter and TCP-style loss (a lost packet arrives late and everything behind it waits).
import { WebSocketServer, WebSocket as WS, type RawData } from 'ws';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import { BTN, type MatchState, type PlayerInput } from '@ds/shared';
import { NetClient } from '../../client/src/net/NetClient';
import type { IMatchSession } from '../../client/src/contracts';

export interface Link { rtt: number; jitter: number; loss: number }
export function badNetwork(target: number, link: Link): Promise<{ port: number; close(): void; cut(on: boolean): void }> {
  const http = createServer((_q, r) => { r.end('ok'); }), wss = new WebSocketServer({ server: http }); http.listen(0, '127.0.0.1');
  let down = false;
  wss.on('connection', c => {
    if (down) { c.terminate(); return; }
    const up = new WS(`ws://127.0.0.1:${target}/ws`), wait: [RawData, boolean][] = [];
    const pipe = (to: WS) => { // one direction
      let last = 0; const q: [number, RawData, boolean][] = []; let timer: NodeJS.Timeout | null = null;
      const flush = () => { timer = null; const n = performance.now(); while (q.length && q[0][0] <= n) { const [, d, b] = q.shift()!; if (to.readyState === 1) to.send(d, { binary: b }); } if (q.length) timer = setTimeout(flush, Math.max(0, q[0][0] - performance.now())); };
      return (d: RawData, b: boolean) => { let at = performance.now() + link.rtt / 2 + Math.random() * link.jitter; if (Math.random() < link.loss) at += link.rtt + 40; at = Math.max(at, last); last = at; q.push([at, d, b]); if (!timer) timer = setTimeout(flush, at - performance.now()); };
    };
    const toUp = pipe(up), toC = pipe(c);
    up.on('open', () => { for (const [d, b] of wait) toUp(d, b); wait.length = 0; });
    c.on('message', (d, b) => (up.readyState === 1 ? toUp(d, b) : wait.push([d, b]))); up.on('message', toC);
    const hang = (w: WS) => setTimeout(() => w.close(), link.rtt * 2 + link.jitter + 50); c.on('close', () => hang(up)); up.on('close', () => hang(c)); c.on('error', () => {}); up.on('error', () => {});
  });
  return new Promise(r => http.on('listening', () => r({ port: (http.address() as AddressInfo).port, cut: on => { down = on; if (on) for (const c of wss.clients) c.terminate(); }, close: () => { for (const c of wss.clients) c.terminate(); wss.close(); http.close(); http.closeAllConnections(); } })));
}

/** A restless human: runs at the ball with mouse-like turning, sprints, jumps, shoots, passes, slides. */
export function fidget(seed: number) {
  let r = seed, yaw = 0, btn = 0, until = 0; const rnd = () => (r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return (view: MatchState, me: number) => (i: PlayerInput, tick: number) => {
    const p = view.players[me], b = view.ball, d = Math.hypot(b.p[0] - p.p[0], b.p[2] - p.p[2]), goal = p.team ? -34 : 34;
    const aim = d < 1.6 ? Math.atan2(goal - p.p[0], -p.p[2]) : Math.atan2(b.p[0] - p.p[0], b.p[2] - p.p[2]);
    let e = aim - yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); yaw += Math.max(-0.12, Math.min(0.12, e)) + (rnd() - 0.5) * 0.01;
    if (tick > until) { const x = rnd(); btn = x < 0.12 ? BTN.JUMP : x < 0.3 ? BTN.SHOOT : x < 0.42 ? BTN.PASS : x < 0.5 ? BTN.TACKLE : x < 0.55 ? BTN.SKILL : x < 0.6 ? BTN.POWER : BTN.SPRINT; until = tick + 6 + rnd() * 40; }
    i.mx = rnd() < 0.02 ? (rnd() < 0.5 ? -1 : 1) : i.mx * 0.97; if (Math.abs(i.mx) < 0.05) i.mx = 0; i.mz = 1; i.yaw = yaw; i.pitch = Math.sin(tick / 90) * 0.2; i.btn = btn; i.curl = btn & BTN.SHOOT ? Math.sin(tick / 40) : 0;
  };
}

export interface Rec { net: NetClient; session: IMatchSession | null; events: Map<string, number>; dupKeys: number; goals: string[]; errMe: number[]; errBall: number[]; pop: number[]; lead: number[]; resim: number[]; frames: number; starts: number; ends: number; errors: string[]; stop(): void }

/** A headless game client: renders at `fps` without drawing, and records what a player would have seen. */
export function player(net: NetClient, fps: number, seed: number): Rec {
  const rec: Rec = { net, session: null, events: new Map(), dupKeys: 0, goals: [], errMe: [], errBall: [], pop: [], lead: [], resim: [], frames: 0, starts: 0, ends: 0, errors: [], stop: () => clearInterval(t) };
  const drive = fidget(seed); let lastP: number[] | null = null, lastT = 0;
  net.onMatch(m => { rec.session = m; rec.starts++; rec.events.clear(); lastP = null; const n = net.match!; n.onCorrection = (a, b) => { rec.errMe.push(a); rec.errBall.push(b); rec.resim.push(m.stats.resim); }; });
  net.onMatchEnd(() => { rec.session = null; rec.ends++; }); net.onError(e => rec.errors.push(e));
  const t = setInterval(() => {
    const m = rec.session; if (!m) return; rec.frames++;
    const now = performance.now(), dt = lastT ? (now - lastT) / 1000 : 1 / fps; lastT = now;
    for (const e of m.advance(dt, drive(m.view, m.me))) { if (rec.events.has(e.key)) rec.dupKeys++; rec.events.set(e.key, e.tick); if (e.t === 'goal') rec.goals.push(e.key); }
    if (net.match?.live) { // how far the drawn body moves beyond what its speed explains = visible pops
      const p = m.view.players[m.me], v = Math.hypot(...p.v); if (lastP) rec.pop.push(Math.max(0, Math.hypot(p.p[0] - lastP[0], p.p[1] - lastP[1], p.p[2] - lastP[2]) - v * dt * 1.0)); lastP = [...p.p]; rec.lead.push(m.stats.lead);
    }
  }, 1000 / fps);
  return rec;
}
export const pct = (a: number[], q: number): number => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };
export const until = async (f: () => boolean, ms = 8000, what = 'condition'): Promise<void> => { const t = performance.now(); while (!f()) { if (performance.now() - t > ms) throw new Error('timeout waiting for ' + what); await new Promise(r => setTimeout(r, 10)); } };
export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
