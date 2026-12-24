// HTTP + WebSocket in one process, rooms in memory (a Render free instance restarts empty; clients are told and go back to the menu).
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { MAX_INPUTS, PROTOCOL, QUICK_CHAT, RECONNECT_GRACE_MS, type CharId, type Difficulty, type ErrorCode, type ServerMsg, type StadiumId, type Team } from '@ds/shared';
import { Member } from './member';
import { Room } from './room';
import { cleanName, int, randomCode } from './util';

export interface ServerOptions { port?: number; host?: string; quiet?: boolean; maxPerIp?: number; maxSockets?: number; maxRooms?: number; graceMs?: number; heartbeatMs?: number }
export interface RunningServer { port: number; rooms: Map<string, Room>; stats(): { rooms: number; matches: number; people: number; sockets: number; bytesIn: number; bytesOut: number }; close(): Promise<void> }

interface Conn { ws: WebSocket; ip: string; seen: number; m: Member | null; bad: number; idle: NodeJS.Timeout | null }

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': '*', 'Cache-Control': 'no-store' };
const STADIUMS: StadiumId[] = ['dragon', 'temple', 'harbor'];
const CHAT_N = 3, CHAT_WINDOW_MS = 2500, CHAT_MUTE_MS = 3000;

export function startServer(opts: ServerOptions = {}): Promise<RunningServer> {
  const log = opts.quiet ? () => {} : (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
  const maxPerIp = opts.maxPerIp ?? 24, maxSockets = opts.maxSockets ?? 300, maxRooms = opts.maxRooms ?? 40, graceMs = opts.graceMs ?? RECONNECT_GRACE_MS, beat = opts.heartbeatMs ?? 15_000;
  const rooms = new Map<string, Room>(), byToken = new Map<string, Member>(), conns = new Set<Conn>(), perIp = new Map<string, number>();
  let bytesIn = 0, bytesOut = 0, stopped = false; const started = Date.now(), out = (n: number) => { bytesOut += n; };
  const matches = () => { let n = 0; for (const r of rooms.values()) if (r.match) n++; return n; };

  const http = createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS); res.end(); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, CORS); res.end(); return; }
    if (url === '/healthz') { res.writeHead(200, { ...CORS, 'Content-Type': 'text/plain' }); res.end('ok'); return; }
    if (url === '/') { res.writeHead(200, { ...CORS, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, game: 'dragon-strike', protocol: PROTOCOL, rooms: rooms.size, matches: matches(), people: byToken.size, uptime: Math.round((Date.now() - started) / 1000) })); return; }
    res.writeHead(404, CORS); res.end();
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false });
  http.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    const url = (req.url ?? '').split('?')[0], ip = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket.remoteAddress || '?';
    const no = url !== '/' && url !== '/ws' ? '404 Not Found' : conns.size >= maxSockets || (perIp.get(ip) ?? 0) >= maxPerIp ? '503 Service Unavailable' : '';
    if (no) { socket.write(`HTTP/1.1 ${no}\r\nConnection: close\r\n\r\n`); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, ws => connect(ws, ip));
  });

  function connect(ws: WebSocket, ip: string): void {
    const c: Conn = { ws, ip, seen: Date.now(), m: null, bad: 0, idle: null };
    conns.add(c); perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    c.idle = setTimeout(() => { if (!c.m) ws.close(4002, 'idle'); }, 30_000);
    ws.on('pong', () => { c.seen = Date.now(); });
    ws.on('error', () => {});
    ws.on('close', () => closed(c));
    ws.on('message', (data: RawData, binary: boolean) => {
      c.seen = Date.now(); const b = data as Buffer; bytesIn += b.length + 6;
      try {
        if (binary) {
          const m = c.m; if (!m || !m.room || m.ws !== ws) return; // (leftovers of a replaced socket)
          if (b.length > 6 + MAX_INPUTS * 8) { strike(c); return; }
          if (!m.inBucket.take()) { if (++m.overflow > 2000) ws.close(1008, 'rate'); return; }
          if (!m.room.onInput(m, b)) strike(c);
          return;
        }
        let j: unknown; try { j = JSON.parse(b.toString('utf8')); } catch { strike(c); return; }
        if (!j || typeof j !== 'object' || Array.isArray(j)) { strike(c); return; }
        message(c, j as Record<string, unknown>);
      } catch (e) { log('handler error', e); strike(c); }
    });
  }
  const strike = (c: Conn) => { if (++c.bad > 20) c.ws.close(1008, 'bad data'); };
  const tell = (ws: WebSocket, m: ServerMsg) => { if (ws.readyState === 1) { const s = JSON.stringify(m); ws.send(s); out(s.length + 4); } };
  const error = (ws: WebSocket, code: ErrorCode, msg: string) => tell(ws, { t: 'error', code, msg });

  function closed(c: Conn): void {
    if (!conns.delete(c)) return; if (c.idle) clearTimeout(c.idle);
    const n = (perIp.get(c.ip) ?? 1) - 1; if (n > 0) perIp.set(c.ip, n); else perIp.delete(c.ip);
    const m = c.m; if (stopped || !m || m.ws !== c.ws) return; // shutting down, or already on a newer socket
    m.ws = null; m.ping = 0; m.dropTimer = setTimeout(() => drop(m), graceMs);
    if (m.host) m.hostTimer = setTimeout(() => { if (!m.connected && m.host) m.room?.migrateHost(); }, Math.min(8000, graceMs));
    m.room?.onDisconnect(m);
  }
  function drop(m: Member): void {
    if (m.dropTimer) clearTimeout(m.dropTimer); if (m.hostTimer) clearTimeout(m.hostTimer); m.dropTimer = m.hostTimer = null;
    byToken.delete(m.token); m.room?.remove(m);
  }
  function attach(c: Conn, m: Member): void { m.ws = c.ws; c.m = m; if (c.idle) { clearTimeout(c.idle); c.idle = null; } }

  function message(c: Conn, j: Record<string, unknown>): void {
    const ws = c.ws, m = c.m; if (m && m.ws !== ws) return;
    if (j.t === 'ping') { // allowed before joining; cheap
      if (typeof j.c === 'number' && Number.isFinite(j.c)) { if (m) { if (!m.jsonBucket.take()) return; m.ping = int(Math.round(Number(j.rtt) || 0), 0, 9999) ?? 0; } tell(ws, { t: 'pong', c: j.c, s: Date.now() }); }
      return;
    }
    if (m && !m.jsonBucket.take()) { if (++m.overflow > 400) ws.close(1008, 'rate'); return; }
    const room = m?.room ?? null;
    switch (j.t) {
      case 'create': case 'join': {
        if (!m && ++c.bad > 15) { ws.close(1008, 'too many tries'); return; } // code guessing
        if (j.v !== PROTOCOL) { error(ws, 'version', 'The game was updated. Reload the page.'); return; }
        if (m) { leave(c, m); }
        if (j.t === 'create') {
          if (rooms.size >= maxRooms) { error(ws, 'busy', 'The server is full. Try again in a few minutes.'); return; }
          let code = randomCode(); while (rooms.has(code)) code = randomCode();
          const r = new Room(code, x => rooms.delete(x.code), log); rooms.set(code, r);
          enter(c, r, new Member(cleanName(j.name), out)); log(`room ${code} created`);
          return;
        }
        const code = typeof j.code === 'string' ? j.code.trim().toUpperCase().slice(0, 8) : '', r = rooms.get(code);
        const old = typeof j.token === 'string' ? byToken.get(j.token) : undefined;
        if (old && r && old.room === r) { // the same person again: same seat, same body
          if (old.ws && old.ws !== ws) { const w = old.ws; old.ws = null; error(w, 'replaced', 'You joined from another tab.'); w.close(4000, 'replaced'); r.onDisconnect(old); }
          if (old.dropTimer) clearTimeout(old.dropTimer); if (old.hostTimer) clearTimeout(old.hostTimer); old.dropTimer = old.hostTimer = null;
          attach(c, old); c.bad = 0; old.send({ t: 'joined', pid: old.pid, token: old.token, lobby: r.lobby() }); r.enter(old); r.changed();
          return;
        }
        if (!r) { error(ws, 'not_found', `No room with the code ${code || '?'}.`); return; }
        enter(c, r, new Member(cleanName(j.name), out));
        return;
      }
    }
    if (!m || !room) { strike(c); return; }
    switch (j.t) {
      case 'leave': leave(c, m); return;
      case 'loaded': room.onLoaded(m); return;
      case 'switch': { const id = int(j.id, 0, 9), tick = int(j.tick, 0, 2 ** 31), n = int(j.n, 0, 2 ** 31); if (id === null || tick === null || n === null) { strike(c); return; } room.requestSwitch(m, id, tick, n); return; }
      case 'pick': {
        if (typeof j.name === 'string') { m.name = cleanName(j.name); room.changed(); }
        if (typeof j.ready === 'boolean') { m.ready = j.ready; room.changed(); }
        const e = room.pick(m, int(j.team, 0, 1) as Team | null, int(j.slot, 0, 4), int(j.char, 0, 5) as CharId | null);
        if (e) m.send({ t: 'error', code: 'slot_taken', msg: e });
        return;
      }
      case 'opts': case 'start': case 'again': case 'stop': {
        if (j.t === 'start' && !room.ended) { if (!m.loaded) room.enter(m); return; } // back into the running match, for anybody
        if (!m.host) { m.send({ t: 'error', code: 'not_host', msg: 'Only the host can do that.' }); return; }
        if (j.t === 'opts') {
          if (STADIUMS.includes(j.stadium as StadiumId)) room.stadium = j.stadium as StadiumId;
          room.duration = int(j.duration, 60, 1200) ?? room.duration; room.difficulty = (int(j.difficulty, 0, 2) as Difficulty | null) ?? room.difficulty; if (typeof j.switching === 'boolean') room.switching = j.switching; room.changed();
        } else if (j.t === 'stop') room.stop();
        else if (room.ended) room.start();
        return;
      }
      case 'chat': {
        const id = int(j.id, 0, QUICK_CHAT - 1), now = Date.now(); if (id === null) return;
        if (now < m.mutedUntil) { m.send({ t: 'error', code: 'muted', msg: 'Easy on the chat for a moment.' }); return; }
        m.chatTimes = m.chatTimes.filter(t => now - t < CHAT_WINDOW_MS); m.chatTimes.push(now);
        if (m.chatTimes.length >= CHAT_N) { m.mutedUntil = now + CHAT_MUTE_MS; m.chatTimes.length = 0; }
        room.broadcast({ t: 'chat', id, who: m.body >= 0 ? m.body : m.id });
        return;
      }
      default: strike(c);
    }
  }
  function enter(c: Conn, r: Room, m: Member): void {
    if (!r.add(m)) { error(c.ws, 'full', 'That room is full (10 players).'); return; }
    byToken.set(m.token, m); attach(c, m); c.bad = 0;
    m.send({ t: 'joined', pid: m.pid, token: m.token, lobby: r.lobby() }); r.enter(m);
  }
  function leave(c: Conn, m: Member): void { c.m = null; m.ws = null; drop(m); c.idle = setTimeout(() => { if (!c.m) c.ws.close(4002, 'idle'); }, 120_000); }

  // One clock for all rooms, self-correcting: 30 wakes a second, 2 ticks + 1 snapshot each. It sleeps while no match runs.
  // With three or more matches it wakes 20 times (3 ticks each) so that the free plan's tenth of a CPU stretches further; clients adapt by themselves.
  let next = performance.now(), timer: NodeJS.Timeout;
  const wake = () => {
    if (stopped) return;
    const now = performance.now(); let busy = 0;
    for (const r of rooms.values()) if (r.match) { busy++; try { r.run(now); } catch (e) { log(`room ${r.code} crashed`, e); r.stop(); } }
    next += busy > 2 ? 50 : busy ? 1000 / 30 : 100; if (next < performance.now()) next = performance.now() + 1;
    timer = setTimeout(wake, next - performance.now());
  };
  timer = setTimeout(wake, 10);

  const hb = setInterval(() => {
    const now = Date.now();
    for (const c of conns) { if (now - c.seen > beat * 3) { c.ws.terminate(); continue; } try { c.ws.ping(); } catch { /* closing */ } if (c.m) c.m.overflow = Math.max(0, c.m.overflow - 100); c.bad = Math.max(0, c.bad - 2); }
    for (const r of rooms.values()) if (!r.match) r.changed(); // fresh pings in the lobby
  }, beat);

  return new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(opts.port ?? 8787, opts.host ?? '0.0.0.0', () => {
      const port = (http.address() as AddressInfo).port; log(`dragon-strike server, protocol ${PROTOCOL}, port ${port}`);
      resolve({ port, rooms, stats: () => ({ rooms: rooms.size, matches: matches(), people: byToken.size, sockets: conns.size, bytesIn, bytesOut }),
        close: () => new Promise<void>(res => {
          stopped = true; clearTimeout(timer); clearInterval(hb);
          for (const m of byToken.values()) { if (m.dropTimer) clearTimeout(m.dropTimer); if (m.hostTimer) clearTimeout(m.hostTimer); }
          for (const c of conns) { if (c.idle) clearTimeout(c.idle); c.ws.terminate(); }
          wss.close(); http.close(() => res()); http.closeAllConnections();
        }) });
    });
  });
}
