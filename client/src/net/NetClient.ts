import { CHARS, PROTOCOL, RECONNECT_GRACE_MS, TEAM_SIZE, type ClientMsg, type LobbyState, type ServerMsg } from '@ds/shared';
import type { IMatchSession, INet } from '../contracts';
import { NetMatch, type NetLink } from './NetMatch';
import { envServerUrl, resolveServerUrl, type ServerUrls } from './url';

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const KEY = 'dragonstrike.seat';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export class NetError extends Error { constructor(readonly code: string, msg: string) { super(msg); } }

/** Lobby, connection and session keeping. See docs/NET.md. Works in Node 22 too (tests). */
export class NetClient implements INet {
  status: INet['status'] = 'off'; statusText = ''; lobby: LobbyState | null = null; pid = ''; ping = 0; match: NetMatch | null = null;
  readonly urls: ServerUrls; bytesIn = 0; bytesOut = 0;
  private ws: WebSocket | null = null; private name = 'Player'; private seat: { code: string; token: string } | null = null;
  private subs = new Set<() => void>(); private errs = new Set<(m: string) => void>(); private starts = new Set<(m: IMatchSession) => void>(); private ends = new Set<() => void>(); private chats = new Set<(id: number, who: number) => void>();
  private waiter: { ok: () => void; no: (e: Error) => void } | null = null;
  private pinger: ReturnType<typeof setInterval> | null = null; private lastRecv = 0; private lostAt = 0; private retry: ReturnType<typeof setTimeout> | null = null; private tries = 0; private gen = 0;
  private store: Store | null;
  private link: NetLink;

  constructor(url?: string | null, opts: { store?: Store | null } = {}) {
    this.urls = resolveServerUrl(url ?? envServerUrl());
    let st: Store | null = opts.store ?? null; if (opts.store === undefined) try { st = (globalThis as { sessionStorage?: Storage }).sessionStorage ?? null; } catch { /* blocked */ }
    this.store = st;
    try { this.seat = JSON.parse(st?.getItem(KEY) ?? 'null'); } catch { /* damaged */ }
    const self = this; this.link = { sendBinary: b => this.raw(b), loaded: () => this.send({ t: 'loaded' }), switchTo: (id, tick, n) => this.send({ t: 'switch', id, tick, n }), get rtt() { return self.ping; } };
    const w = globalThis as { addEventListener?: typeof addEventListener };
    w.addEventListener?.('online', () => { if (this.status === 'lost') this.reconnect(0); });
  }

  // ---------------------------------------------------------------- subscriptions
  on(cb: () => void) { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
  onError(cb: (m: string) => void) { this.errs.add(cb); return () => { this.errs.delete(cb); }; }
  onMatch(cb: (m: IMatchSession) => void) { this.starts.add(cb); return () => { this.starts.delete(cb); }; }
  onMatchEnd(cb: () => void) { this.ends.add(cb); return () => { this.ends.delete(cb); }; }
  onChat(cb: (id: number, who: number) => void) { this.chats.add(cb); return () => { this.chats.delete(cb); }; }
  private set(status: INet['status'], text = '') { this.status = status; this.statusText = text; this.tell(); }
  private tell() { for (const f of [...this.subs]) f(); }
  private fail(msg: string) { for (const f of [...this.errs]) f(msg); }
  get isHost(): boolean { return !!this.lobby?.players.find(p => p.pid === this.pid)?.host; }
  /** Code of a room this tab was in (page reload): join(code) returns to the same seat while the server keeps it. */
  get lastRoom(): string | null { return this.seat?.code ?? null; }

  // ---------------------------------------------------------------- waking the free server
  /** Polls /healthz until the server answers. A sleeping Render instance needs up to a minute. Call it early (opening the online menu) to save the player time. */
  async wake(timeoutMs = 100_000): Promise<void> {
    const t0 = Date.now(), mine = this.gen, quiet = this.status === 'lobby' || this.status === 'match';
    const say = () => { if (quiet || mine !== this.gen) return; const s = Math.round((Date.now() - t0) / 1000); this.set('waking', s < 3 ? 'Contacting the match server…' : `Waking up the match server… ${s} s (up to a minute after a quiet spell)`); };
    say(); const ticker = setInterval(say, 1000);
    try {
      while (Date.now() - t0 < timeoutMs) {
        if (mine !== this.gen) throw new NetError('cancelled', 'Cancelled');
        try { const r = await fetch(this.urls.http + '/healthz', { cache: 'no-store', signal: AbortSignal.timeout(15_000) }); if (r.ok && (await r.text()).trim() === 'ok') return; } catch { /* asleep or booting */ }
        await sleep(1500);
      }
      throw new NetError('unreachable', 'The match server is not answering. Try again in a moment.');
    } finally { clearInterval(ticker); if (this.status === 'waking' && mine === this.gen) this.set('off'); }
  }

  // ---------------------------------------------------------------- lobby
  create(name: string): Promise<void> { return this.begin(name, { t: 'create', name, v: PROTOCOL }); }
  join(code: string, name: string): Promise<void> {
    code = code.trim().toUpperCase(); const token = this.seat?.code === code ? this.seat.token : undefined;
    return this.begin(name, { t: 'join', code, name, v: PROTOCOL, token });
  }
  private async begin(name: string, first: ClientMsg): Promise<void> {
    if (this.lobby) this.leave();
    this.name = name; const g = ++this.gen;
    try {
      if (!this.ws || this.ws.readyState !== 1) { await this.wake(); if (g !== this.gen) throw new NetError('cancelled', 'Cancelled'); this.set('connecting', 'Connecting…'); await this.connect(); }
      if (g !== this.gen) throw new NetError('cancelled', 'Cancelled');
      await new Promise<void>((ok, no) => {
        const t = setTimeout(() => no(new NetError('timeout', 'The match server did not answer.')), 12_000);
        this.waiter = { ok: () => { clearTimeout(t); ok(); }, no: e => { clearTimeout(t); no(e); } }; this.send(first);
      });
    } catch (e) {
      if (g === this.gen) { this.drop(); this.set('off'); if ((e as NetError).code !== 'cancelled') this.fail((e as Error).message); }
      throw e;
    } finally { if (g === this.gen) this.waiter = null; }
  }
  /** Leave the room (and the match in it). */
  leave(): void {
    this.gen++; this.send({ t: 'leave' }); this.forget(); const had = this.match; this.lobby = null; this.endMatch(); this.drop(); this.set('off'); void had;
  }
  send(m: ClientMsg): void { this.raw(JSON.stringify(m)); }
  chat(id: number): void { this.send({ t: 'chat', id }); }

  private raw(d: string | Uint8Array): void { const w = this.ws; if (w && w.readyState === 1) { w.send(d as string); this.bytesOut += d.length + 8; } }
  private forget() { this.seat = null; try { this.store?.removeItem(KEY); } catch { /* */ } }
  private endMatch() { const m = this.match; if (!m) return; this.match = null; m.dispose(); for (const f of [...this.ends]) f(); }

  // ---------------------------------------------------------------- socket
  private connect(): Promise<void> {
    this.drop();
    return new Promise((ok, no) => {
      let ws: WebSocket; try { ws = new WebSocket(this.urls.ws); } catch { no(new NetError('unreachable', 'Could not connect.')); return; }
      ws.binaryType = 'arraybuffer'; this.ws = ws;
      const t = setTimeout(() => { if (ws.readyState !== 1) { ws.close(); no(new NetError('unreachable', 'Could not connect to the match server.')); } }, 10_000);
      ws.onopen = () => { clearTimeout(t); this.lastRecv = performance.now(); this.startPings(); ok(); };
      ws.onmessage = e => { if (this.ws === ws) this.incoming(e.data); };
      ws.onclose = () => { clearTimeout(t); no(new NetError('unreachable', 'Could not connect to the match server.')); if (this.ws === ws) this.gone(); };
      ws.onerror = () => { /* close follows */ };
    });
  }
  private drop() { const w = this.ws; this.ws = null; if (this.pinger) clearInterval(this.pinger); this.pinger = null; if (this.retry) clearTimeout(this.retry); this.retry = null; if (w) { w.onopen = w.onmessage = w.onclose = null; try { w.close(); } catch { /* */ } } }
  private startPings() {
    if (this.pinger) clearInterval(this.pinger); let n = 0;
    const ping = () => this.send({ t: 'ping', c: performance.now(), rtt: Math.round(this.ping) });
    ping(); for (let i = 1; i < 4; i++) setTimeout(ping, i * 120);
    this.pinger = setInterval(() => { if (performance.now() - this.lastRecv > 6000) { this.gone(); return; } if (++n % 2 === 0) ping(); }, 500);
  }
  /** The socket died while we wanted it. In a room: hold the match and come back to the same seat. */
  private gone(): void {
    this.drop(); this.waiter?.no(new NetError('lost', 'Connection lost.'));
    if (!this.lobby || !this.seat) { if (this.status !== 'off') this.set('off'); return; }
    if (this.status !== 'lost') { this.lostAt = Date.now(); this.tries = 0; this.set('lost', 'Connection lost. Getting you back in…'); }
    this.reconnect(Math.min(4000, 200 * 2 ** this.tries++));
  }
  private reconnect(ms: number): void {
    if (this.retry) clearTimeout(this.retry); const g = this.gen;
    this.retry = setTimeout(async () => {
      this.retry = null; if (g !== this.gen || !this.seat) return;
      if (Date.now() - this.lostAt > RECONNECT_GRACE_MS + 5000) { this.giveUp('The connection could not be restored.'); return; }
      try { await this.connect(); } catch { return; } // close handler schedules the next try
      if (g === this.gen && this.seat) this.send({ t: 'join', code: this.seat.code, name: this.name, v: PROTOCOL, token: this.seat.token });
    }, ms);
  }
  private giveUp(msg: string) { this.gen++; this.forget(); this.lobby = null; this.drop(); this.endMatch(); this.set('off'); this.fail(msg); }
  /** Tests: cut the cable. */
  debugDrop(): void { const w = this.ws; if (w) { w.onclose = null; w.close(); this.gone(); } }

  /** Names follow from the lobby (it knows who drives which body), so they too survive a lost 'slot' message. */
  private names(): void {
    const n = this.match, L = this.lobby; if (!n || !L) return;
    n.setup.slots.forEach((o, i) => { const p = L.players.find(q => (q.body ?? q.team * TEAM_SIZE + q.slot) === i); if (p) { if (!o.bot || p.connected === false) o.name = p.name; } else if (o.bot) o.name = CHARS[o.char].name; });
  }
  private incoming(d: unknown): void {
    this.lastRecv = performance.now();
    if (typeof d !== 'string') { const b = new Uint8Array(d as ArrayBuffer); this.bytesIn += b.length + 4; this.match?.receive(b); return; }
    this.bytesIn += d.length + 4; let m: ServerMsg; try { m = JSON.parse(d); } catch { return; }
    switch (m.t) {
      case 'pong': { const r = performance.now() - m.c; if (r >= 0 && r < 20_000) this.ping = this.ping ? this.ping + (r - this.ping) * 0.2 : r; return; }
      case 'joined': {
        this.pid = m.pid; this.seat = { code: m.lobby.code, token: m.token }; try { this.store?.setItem(KEY, JSON.stringify(this.seat)); } catch { /* */ }
        this.lobby = m.lobby; this.tries = 0; if (!m.lobby.inMatch) this.endMatch();
        this.set(this.match ? 'match' : 'lobby'); this.waiter?.ok(); return;
      }
      case 'lobby': this.lobby = m.lobby; this.names(); this.tell(); return;
      case 'match': {
        const old = this.match;
        if (old && old.setup.seed === m.setup.seed) { old.resync(m.setup, m.you, m.state); this.set('match'); return; }
        old?.dispose(); const n = this.match = new NetMatch(m.setup, m.you, m.state, this.link); n.onSlots = () => { this.names(); this.tell(); }; this.set('match'); for (const f of [...this.starts]) f(n); return;
      }
      case 'slot': { const s = this.match?.setup.slots[m.id]; if (s) { s.bot = m.bot; s.name = m.name; this.tell(); } return; }
      case 'you': this.match?.onYou(m.id, m.n); return;
      case 'chat': for (const f of [...this.chats]) f(m.id, m.who); return;
      case 'over': this.endMatch(); this.set('lobby'); return;
      case 'error': {
        if (this.waiter) { this.waiter.no(new NetError(m.code, m.msg)); return; }
        if (m.code === 'replaced') { this.giveUp(m.msg); return; }
        if (this.status === 'lost' && (m.code === 'not_found' || m.code === 'version' || m.code === 'full')) { this.giveUp(m.code === 'not_found' ? 'The room is gone (the server restarted or you were away too long).' : m.msg); return; }
        this.fail(m.msg); return;
      }
    }
  }
}
