import type { Socket } from 'node:net';
import type { WebSocket } from 'ws';
import { decodeInputs, type CharId, type PlayerInput, type ServerMsg, type Team, type LobbyPlayer } from '@ds/shared';
import { Bucket, randomId, randomToken } from './util';
import type { Room } from './room';

/** bytes of a server frame header for payloads of 126..65535 bytes: FIN + binary, 126, length (big endian) */
export const FRAME_HEAD = 4;
const RING = 128; // ticks of buffered input (2 s)
const blank = (): PlayerInput => ({ seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0, curl: 0 });
const scratch: PlayerInput[] = [];
const copy = (d: PlayerInput, s: PlayerInput) => { d.seq = s.seq; d.mx = s.mx; d.mz = s.mz; d.yaw = s.yaw; d.pitch = s.pitch; d.btn = s.btn; d.curl = s.curl; };

/** One person in a room. Survives short disconnects (token). */
export class Member {
  readonly pid = randomId(); readonly token = randomToken();
  ws: WebSocket | null = null; room: Room | null = null;
  team: Team = 0; slot = 3; char: CharId = 0; pickedChar = false; ready = false; host = false; ping = 0;
  /** in the running match: which body, and whether the client has finished loading */
  body = -1; loaded = false; afk = false;
  /** wants to change bodies at this tick */
  swap: { id: number; tick: number; n: number } | null = null;
  dropTimer: NodeJS.Timeout | null = null; hostTimer: NodeJS.Timeout | null = null;
  chatTimes: number[] = []; mutedUntil = 0;
  jsonBucket = new Bucket(30, 12); inBucket = new Bucket(150, 90); overflow = 0;

  // ---- input buffer
  private ring: PlayerInput[] = Array.from({ length: RING }, blank);
  /** what the sim uses this tick; keeps its value while packets are late */
  readonly held = blank();
  newest = 0; late = 0; silent = 0;
  private latch = 0;

  constructor(public name: string, private onBytes: (n: number) => void) {}
  get connected(): boolean { return this.ws !== null; }
  get id(): number { return this.team * 5 + this.slot; }

  info(): LobbyPlayer { return { pid: this.pid, name: this.name, team: this.team, slot: this.slot, char: this.char, ready: this.ready, host: this.host, ping: this.ping, connected: this.connected, ...(this.body >= 0 ? { body: this.body } : null) }; }

  resetInputs(yaw: number): void {
    for (const i of this.ring) i.seq = 0;
    copy(this.held, blank()); this.held.yaw = yaw; this.newest = 0; this.latch = 0; this.silent = 0; this.late = 0;
  }

  /** nextTick = the first tick not simulated yet. Returns false for a malformed packet. */
  receive(b: Uint8Array, nextTick: number): boolean {
    const n = decodeInputs(b, scratch); if (!n) return false;
    const last = scratch[n - 1].seq;
    if (last > nextTick + RING - 8) return true; // absurdly early: ignore, the client will resync
    for (let k = 0; k < n; k++) {
      const i = scratch[k];
      if (i.seq <= this.newest) continue;
      if (i.seq < nextTick) { // too late to simulate, but do not swallow a tap: replay its buttons on the next tick
        this.late++; this.latch |= i.btn & ~this.held.btn;
        const s = this.held.seq; copy(this.held, i); this.held.seq = Math.max(s, i.seq);
      } else copy(this.ring[i.seq % RING], i);
    }
    this.newest = Math.max(this.newest, last); this.silent = 0;
    return true;
  }

  /** The input for `tick`: the client's own, or the last one held (then let go of everything after a second of silence). */
  take(tick: number): PlayerInput {
    const i = this.ring[tick % RING];
    if (i.seq === tick) { copy(this.held, i); if (this.latch) { this.held.btn |= this.latch; this.latch = 0; } }
    else { this.silent++; if (this.silent > 60) { this.held.mx = this.held.mz = this.held.btn = this.held.curl = 0; } }
    return this.held;
  }

  /** Hot path: `frame` is a finished WebSocket frame (see Room.sendSnapshot), so it costs one plain write instead of ws's header + body writev. */
  sendFrame(frame: Uint8Array): void {
    const ws = this.ws as (WebSocket & { _socket?: Socket }) | null; if (!ws || ws.readyState !== 1 || ws.bufferedAmount > 48 * 1024) return;
    if (ws._socket) ws._socket.write(frame); else ws.send(frame.subarray(FRAME_HEAD)); this.onBytes(frame.length);
  }
  send(m: ServerMsg): void { this.sendRaw(JSON.stringify(m)); }
  sendRaw(d: string): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return;
    if (ws.bufferedAmount > 512 * 1024) return; // a dying link must not balloon memory
    ws.send(d); this.onBytes(d.length + 4);
  }
}
