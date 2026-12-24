/** OWNER: NET. JSON control messages + compact binary for the two hot messages: inputs (client -> server) and snapshots (server -> client).
 *  A binary WebSocket frame is always one of those two; everything else is JSON text. */
import { NUM_PLAYERS, TEAM_SIZE } from './constants';
import { AWAY_LINEUP, CHARS, DEFAULT_LINEUP } from './chars';
import type { Act, BallState, CharId, Difficulty, MatchSetup, MatchState, Phase, PlayerInput, PlayerState, PowerKind, SimEvent, SlotSetup, StadiumId, Team, Vec3 } from './types';

export const PROTOCOL = 3;
export const ROOM_CODE_LEN = 4;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I / O
export const MAX_NAME = 16;
export const QUICK_CHAT = 8;            // chat ids 0..7
export const RECONNECT_GRACE_MS = 60_000;

export interface LobbyPlayer { pid: string; name: string; team: Team; slot: number; char: CharId; ready: boolean; host: boolean; ping: number; connected?: boolean; body?: number /* during a match: the player id driven now */ }
export interface LobbyState { code: string; players: LobbyPlayer[]; stadium: StadiumId; duration: number; difficulty: Difficulty; inMatch: boolean; switching?: boolean }
export type ClientMsg =
  | { t: 'create'; name: string; v: number } | { t: 'join'; code: string; name: string; v: number; token?: string } | { t: 'leave' }
  | { t: 'pick'; team?: Team; slot?: number; char?: CharId; name?: string; ready?: boolean }
  | { t: 'opts'; stadium?: StadiumId; duration?: number; difficulty?: Difficulty; switching?: boolean } | { t: 'start' } | { t: 'again' }
  | { t: 'stop' }                              // host: end the running match, everyone back to the lobby
  | { t: 'switch'; id: number; tick: number; n: number }   // take over a team-mate's body from `tick` on; answered by 'you'
  | { t: 'loaded' }                            // ready to play: the server waits for this (max ~20 s) before the first tick, and hands over the bot's body on a late join
  | { t: 'chat'; id: number } | { t: 'ping'; c: number; rtt?: number };
export type ErrorCode = 'not_found' | 'full' | 'version' | 'rate' | 'bad' | 'not_host' | 'muted' | 'replaced' | 'busy' | 'slot_taken';
export type ServerMsg =
  | { t: 'joined'; pid: string; token: string; lobby: LobbyState } | { t: 'lobby'; lobby: LobbyState } | { t: 'error'; code: ErrorCode; msg: string }
  | { t: 'match'; setup: MatchSetup; you: number; state: MatchState }
  | { t: 'you'; id: number; n: number }        // the body you drive after switch request n (the old one if it was refused)
  | { t: 'slot'; id: number; bot: boolean; name: string } | { t: 'chat'; id: number; who: number } | { t: 'pong'; c: number; s: number } | { t: 'over' };

/** Ten slots from the humans present: bots take the rest of each team's line-up without doubling a human's character. Offline and online. */
export function makeSlots(humans: { team: Team; slot: number; char: CharId; name: string }[]): SlotSetup[] {
  const out: SlotSetup[] = [];
  for (let team = 0 as Team; team < 2; team++) {
    const mine = humans.filter(h => h.team === team), used = new Set(mine.map(h => h.char)), line = team ? AWAY_LINEUP : DEFAULT_LINEUP;
    const spare = ([0, 1, 2, 3, 4] as CharId[]).filter(c => !line.includes(c) && !used.has(c));
    for (let slot = 0; slot < TEAM_SIZE; slot++) {
      const h = mine.find(m => m.slot === slot); let char = h?.char ?? line[slot];
      if (!h && slot > 0 && used.has(char)) char = spare.shift() ?? line.slice(1).find(c => !used.has(c)) ?? char;
      out.push(h ? { char, name: h.name, bot: false } : { char, name: CHARS[char].name, bot: true });
    }
  }
  return out;
}

// ---------------------------------------------------------------- enums (append only)
const ACT_IDS: Record<Act, number> = { move: 0, kick: 1, pass: 2, lob: 3, volley: 4, bicycle: 5, header: 6, trap: 7, charge: 8, tackle: 9, slide: 10, skill: 11, jump: 12,
  windstep: 13, wallrun: 14, fall: 15, land: 16, stagger: 17, knockdown: 18, getup: 19, dive: 20, catch: 21, hold: 22, throw: 23, powerup: 24, power: 25, celebrate: 26, dejected: 27, ready: 28 };
const PHASE_IDS: Record<Phase, number> = { lobby: 0, intro: 1, kickoff: 2, play: 3, goal: 4, half: 5, golden: 6, end: 7 };
const POWER_IDS: Record<PowerKind, number> = { none: 0, dragon: 1, cyclone: 2, comet: 3, quake: 4, vortex: 5, palm: 6 };
const invert = <K extends string>(o: Record<K, number>): K[] => { const a: K[] = []; for (const k in o) a[o[k]] = k; return a; };
const ACTS = invert(ACT_IDS), PHASES = invert(PHASE_IDS), POWERS = invert(POWER_IDS);

// ---------------------------------------------------------------- byte cursor (module-level: encoding never allocates)
const buf = new Uint8Array(32 * 1024), dv = new DataView(buf.buffer);
let o = 0;
const TAU = Math.PI * 2;
const w8 = (v: number) => { buf[o++] = v; };
const w16 = (v: number) => { dv.setUint16(o, v, true); o += 2; };
const w32 = (v: number) => { dv.setUint32(o, v >>> 0, true); o += 4; };
const wf = (v: number) => { dv.setFloat32(o, v, true); o += 4; };
const wi16 = (v: number) => { dv.setInt16(o, v > 32767 ? 32767 : v < -32767 ? -32767 : Math.round(v), true); o += 2; };
const wu8 = (v: number, scale: number) => { const x = Math.round(v * scale); buf[o++] = x < 0 ? 0 : x > 255 ? 255 : x; };
const wu16 = (v: number, scale: number) => { const x = Math.round(v * scale); w16(x < 0 ? 0 : x > 65535 ? 65535 : x); };
const wAng = (a: number) => { w16(Math.round(((a % TAU) + TAU) % TAU / TAU * 65536) & 65535); };
const wStr = (s: string) => { const n = Math.min(255, s.length); w8(n); for (let i = 0; i < n; i++) buf[o++] = s.charCodeAt(i) & 127; };
const te = new TextEncoder(), td = new TextDecoder();
const wJson = (v: unknown) => { const b = te.encode(JSON.stringify(v)); w16(b.length); buf.set(b, o); o += b.length; };

let rb: Uint8Array = buf, rv: DataView = dv, r = 0;
const r8 = () => rb[r++];
const ri8 = () => { const v = rb[r++]; return v > 127 ? v - 256 : v; };
const r16 = () => { const v = rv.getUint16(r, true); r += 2; return v; };
const r32 = () => { const v = rv.getUint32(r, true); r += 4; return v; };
const rf = () => { const v = rv.getFloat32(r, true); r += 4; return v; };
const ri16 = () => { const v = rv.getInt16(r, true); r += 2; return v; };
const rAng = () => { const v = r16() / 65536 * TAU; return v > Math.PI ? v - TAU : v; };
const rStr = () => { const n = r8(); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(rb[r++]); return s; };
const rJson = () => { const n = r16(); const v = JSON.parse(td.decode(rb.subarray(r, r + n))); r += n; return v; };
const open = (b: Uint8Array) => { rb = b; rv = new DataView(b.buffer, b.byteOffset, b.byteLength); r = 0; };

// vectors: positions 2 mm steps (+-65 m), velocities 4 mm/s (+-131 m/s), spin 1/100 rad/s (+-327)
const POS = 500, VEL = 250, SPIN = 100;
const wV = (v: Vec3, s: number) => { wi16(v[0] * s); wi16(v[1] * s); wi16(v[2] * s); };
const rV = (v: Vec3, s: number) => { v[0] = ri16() / s; v[1] = ri16() / s; v[2] = ri16() / s; };

// ---------------------------------------------------------------- inputs
export const MAX_INPUTS = 8;
const TAG_IN = 1, TAG_SNAP = 2;
const PITCH_S = 10000;

function wIn(i: PlayerInput): void {
  dv.setInt8(o++, Math.round(clamp1(i.mx) * 100)); dv.setInt8(o++, Math.round(clamp1(i.mz) * 100));
  wAng(i.yaw); wi16(i.pitch * PITCH_S); w8(i.btn); dv.setInt8(o++, Math.round(clamp1(i.curl) * 100));
}
function rIn(i: PlayerInput): void { i.mx = ri8() / 100; i.mz = ri8() / 100; i.yaw = rAng(); i.pitch = ri16() / PITCH_S; i.btn = r8(); i.curl = ri8() / 100; }
const clamp1 = (v: number) => (v > 1 ? 1 : v < -1 ? -1 : v === v ? v : 0);

/** What the wire does to an input. The client predicts with the quantised input so that both sides simulate identical numbers. */
export function quantizeInput(i: PlayerInput): PlayerInput {
  i.mx = Math.round(clamp1(i.mx) * 100) / 100; i.mz = Math.round(clamp1(i.mz) * 100) / 100; i.curl = Math.round(clamp1(i.curl) * 100) / 100;
  const v = (Math.round((((i.yaw % TAU) + TAU) % TAU) / TAU * 65536) & 65535) / 65536 * TAU; i.yaw = v > Math.PI ? v - TAU : v;
  i.pitch = Math.max(-32767, Math.min(32767, Math.round(i.pitch * PITCH_S))) / PITCH_S; i.btn &= 255;
  return i;
}

/** seq = the sim tick the input is meant for. Inputs are consecutive: `last` is the newest one, `n` how many (<= MAX_INPUTS); get(seq) returns each. */
export function encodeInputs(last: number, n: number, get: (seq: number) => PlayerInput): Uint8Array {
  o = 0; w8(TAG_IN); w8(n); w32(last);
  for (let k = n - 1; k >= 0; k--) wIn(get(last - k));
  return buf.slice(0, o);
}
/** Returns the number of inputs written to `out` (oldest first), or 0 when malformed. */
export function decodeInputs(b: Uint8Array, out: PlayerInput[]): number {
  if (b.length < 6 || b[0] !== TAG_IN) return 0;
  const n = b[1];
  if (n < 1 || n > MAX_INPUTS || b.length !== 6 + n * 8) return 0;
  open(b); r = 2; const last = r32();
  if (last < n) return 0;
  for (let k = 0; k < n; k++) { const i = out[k] ??= { seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0, curl: 0 }; i.seq = last - (n - 1 - k); rIn(i); if (i.mx > 1 || i.mx < -1 || i.mz > 1 || i.mz < -1 || i.curl > 1 || i.curl < -1) return 0; }
  return n;
}

// ---------------------------------------------------------------- snapshots
/** ack = newest input tick the server has from this client; margin = spare input ticks the server held when it simulated (negative = it had to guess). */
export interface Snapshot { ack: number; margin: number; s: MatchState; held: PlayerInput[]; ev: SimEvent[] }

const P_KEYS = new Set<string>(['id', 'team', 'slot', 'char', 'bot', 'p', 'v', 'yaw', 'pitch', 'body', 'grounded', 'act', 'actT', 'actDir', 'actVar', 'charge', 'stamina', 'chi', 'stun', 'immune', 'prevBtn', 'cd', 'wall', 'goals', 'assists', 'saves',
  'gait', 'aimP', 'curl', 'buf', 'bufK', 'bufC', 'arm', 'jumpB', 'coyote', 'air', 'hit', 'call', 'skillCd'] satisfies (keyof PlayerState)[]);
const B_KEYS = new Set<string>(['p', 'v', 'w', 'owner', 'lastTouch', 'prevTouch', 'power', 'powerT', 'powerBy', 'heat', 'passTo', 'shotBy', 'shotT', 'aim', 'powV', 'hits'] satisfies (keyof BallState)[]);
const S_KEYS = new Set<string>(['tick', 'seed', 'phase', 'phaseT', 'clock', 'duration', 'score', 'kickoffTeam', 'scorer', 'slow', 'slowTo', 'slowT', 'rng', 'players', 'ball'] satisfies (keyof MatchState)[]);

/** Fields this codec does not know yet: they still travel (as JSON, bulky), so a sim change can never desync silently. */
function extras(s: MatchState): Record<string, unknown> | null {
  let x: Record<string, unknown> | null = null;
  const scan = (obj: object, known: Set<string>, tag: string) => { for (const k in obj) if (!known.has(k)) (x ??= {})[tag + k] = (obj as Record<string, unknown>)[k]; };
  scan(s, S_KEYS, 's.'); scan(s.ball, B_KEYS, 'b.');
  for (let i = 0; i < s.players.length; i++) scan(s.players[i], P_KEYS, i + '.');
  return x;
}
export const unknownFields = (s: MatchState): string[] => Object.keys(extras(s) ?? {});

// countdown timers: 1/8000 s steps, up to 8 s
const wT = (v: number) => { w16(v >= 8.19 ? 65520 : v <= 0 ? 0 : Math.max(1, Math.round(v * 8000))); };
const rT = () => r16() / 8000;
const COYOTE = 0.1; // resting value while grounded

function wPlayer(p: PlayerState): void {
  // two bytes of presence bits for the mostly-idle fields
  const m = (p.grounded ? 1 : 0) | (p.bot ? 2 : 0) | (p.stun > 0 ? 4 : 0) | (p.immune > 0 ? 8 : 0) | (p.cd > 0 ? 16 : 0) | (p.wall > 0 ? 32 : 0) | (p.charge > 0 ? 64 : 0) | (p.goals || p.assists || p.saves ? 128 : 0);
  const n = (p.arm ? 1 : 0) | (p.buf > 0 ? 2 : 0) | (p.bufK || p.bufC || p.curl ? 4 : 0) | (p.jumpB > 0 ? 8 : 0) | (p.coyote !== (p.grounded ? COYOTE : 0) ? 16 : 0) | (p.air || p.hit ? 32 : 0) | (p.call > 0 ? 64 : 0) | (p.skillCd > 0 ? 128 : 0);
  w8(m); w8(n); wV(p.p, POS); wV(p.v, VEL); wAng(p.yaw); wi16(p.pitch * PITCH_S); wAng(p.body);
  w8(ACT_IDS[p.act]); wf(p.actT); wAng(p.actDir); dv.setInt8(o++, Math.max(-127, Math.min(127, Math.round(p.actVar * 32))));
  wu16(p.stamina, 65535); wu16(p.chi, 600); w8(p.prevBtn); wu16(p.gait, 30000); wi16(p.aimP * PITCH_S);
  if (m & 4) wT(p.stun); if (m & 8) wT(p.immune); if (m & 16) wT(p.cd); if (m & 32) wT(p.wall); if (m & 64) wu16(p.charge, 65535);
  if (m & 128) { w8(p.goals); w8(p.assists); w8(p.saves); }
  if (n & 2) wT(p.buf); if (n & 4) { w8(p.bufK); wu16(p.bufC, 65535); dv.setInt8(o++, Math.round(clamp1(p.curl) * 100)); } if (n & 8) wT(p.jumpB); if (n & 16) wT(p.coyote);
  if (n & 32) { w8(p.air); w16(p.hit); } if (n & 64) wT(p.call); if (n & 128) wT(p.skillCd);
}
function rPlayer(p: PlayerState): void {
  const m = r8(), n = r8();
  p.grounded = (m & 1) !== 0; p.bot = (m & 2) !== 0;
  rV(p.p, POS); rV(p.v, VEL); p.yaw = rAng(); p.pitch = ri16() / PITCH_S; p.body = rAng();
  p.act = ACTS[r8()]; p.actT = rf(); p.actDir = rAng(); p.actVar = ri8() / 32;
  p.stamina = r16() / 65535; p.chi = r16() / 600; p.prevBtn = r8(); p.gait = r16() / 30000; p.aimP = ri16() / PITCH_S;
  p.stun = m & 4 ? rT() : 0; p.immune = m & 8 ? rT() : 0; p.cd = m & 16 ? rT() : 0; p.wall = m & 32 ? rT() : 0; p.charge = m & 64 ? r16() / 65535 : 0;
  if (m & 128) { p.goals = r8(); p.assists = r8(); p.saves = r8(); } else p.goals = p.assists = p.saves = 0;
  p.arm = n & 1; p.buf = n & 2 ? rT() : 0; if (n & 4) { p.bufK = r8(); p.bufC = r16() / 65535; p.curl = ri8() / 100; } else p.bufK = p.bufC = p.curl = 0;
  p.jumpB = n & 8 ? rT() : 0; p.coyote = n & 16 ? rT() : p.grounded ? COYOTE : 0; if (n & 32) { p.air = r8(); p.hit = r16(); } else p.air = p.hit = 0;
  p.call = n & 64 ? rT() : 0; p.skillCd = n & 128 ? rT() : 0;
}

const HEAD = 6; // tag, ack (u32), margin (i8): patched per client
/** Encodes one snapshot for a room. Per client: copy, then patchSnapshot(copy, ack, margin). held[i] = input the sim is using for player i. */
export function encodeSnapshot(s: MatchState, held: (PlayerInput | undefined)[], ev: SimEvent[]): Uint8Array {
  o = 0; w8(TAG_SNAP); w32(0); w8(0);
  w32(s.tick); w32(s.seed); w8(PHASE_IDS[s.phase]); wf(s.phaseT); wf(s.clock); w16(s.duration); w8(s.score[0]); w8(s.score[1]);
  w8(s.kickoffTeam); w8(s.scorer + 1); wf(s.slow); wf(s.slowTo); wf(s.slowT); w32(s.rng);
  const b = s.ball;
  wV(b.p, POS); wV(b.v, VEL); wV(b.w, SPIN); w8(b.owner + 1); w8(b.lastTouch + 1); w8(b.prevTouch + 1); w8(b.powerBy + 1); w8(POWER_IDS[b.power]); wT(b.powerT); wu8(b.heat, 255);
  w8(b.passTo + 1); w8(b.shotBy + 1); wT(b.shotT); const g = b.powV || b.hits || b.aim[0] || b.aim[1] || b.aim[2]; w8(g ? 1 : 0); if (g) { wV(b.aim, POS); wf(b.powV); w16(b.hits); }
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = s.players[i], h = held[i];
    wPlayer(p);
    // held input: look angles are usually the player's own, so they cost one bit
    const x = h ?? NO_INPUT, same = near(x.yaw, p.yaw) && Math.abs(x.pitch - p.pitch) < 0.001, idle = x.mx === 0 && x.mz === 0;
    w8((same ? 1 : 0) | (idle ? 2 : 0) | (x.curl ? 4 : 0));
    if (!idle) { dv.setInt8(o++, Math.round(clamp1(x.mx) * 100)); dv.setInt8(o++, Math.round(clamp1(x.mz) * 100)); }
    if (!same) { wAng(x.yaw); wi16(x.pitch * PITCH_S); }
    if (x.curl) dv.setInt8(o++, Math.round(clamp1(x.curl) * 100));
    w8(x.btn);
  }
  const n = Math.min(255, ev.length); w8(n); for (let i = 0; i < n; i++) wEvent(ev[i], s.tick);
  const x = extras(s); w8(x ? 1 : 0); if (x) wJson(x);
  return buf.slice(0, o);
}
const NO_INPUT: PlayerInput = { seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0, curl: 0 };
const near = (a: number, b: number) => { const d = Math.abs(a - b) % TAU; return d < 0.0005 || TAU - d < 0.0005; };

export function patchSnapshot(b: Uint8Array, ack: number, margin: number): void {
  b[1] = ack & 255; b[2] = (ack >>> 8) & 255; b[3] = (ack >>> 16) & 255; b[4] = ack >>> 24;
  b[5] = Math.max(-127, Math.min(127, margin)) & 255;
}

export const isSnapshot = (b: Uint8Array): boolean => b.length > HEAD && b[0] === TAG_SNAP;

/** Decodes into `out` (allocated once from the match's initial state; id/team/slot/char stay as they are). Events are appended fresh. */
export function decodeSnapshot(b: Uint8Array, out: Snapshot): boolean {
  if (!isSnapshot(b)) return false;
  open(b); r = 1; out.ack = r32(); out.margin = ri8();
  const s = out.s;
  s.tick = r32(); s.seed = r32(); s.phase = PHASES[r8()]; s.phaseT = rf(); s.clock = rf(); s.duration = r16(); s.score[0] = r8(); s.score[1] = r8();
  s.kickoffTeam = r8() as Team; s.scorer = r8() - 1; s.slow = rf(); s.slowTo = rf(); s.slowT = rf(); s.rng = r32() | 0;
  const l = s.ball;
  rV(l.p, POS); rV(l.v, VEL); rV(l.w, SPIN); l.owner = r8() - 1; l.lastTouch = r8() - 1; l.prevTouch = r8() - 1; l.powerBy = r8() - 1; l.power = POWERS[r8()]; l.powerT = rT(); l.heat = r8() / 255;
  l.passTo = r8() - 1; l.shotBy = r8() - 1; l.shotT = rT(); if (r8()) { rV(l.aim, POS); l.powV = rf(); l.hits = r16(); } else { l.aim[0] = l.aim[1] = l.aim[2] = l.powV = l.hits = 0; }
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = s.players[i], h = out.held[i]; rPlayer(p);
    const f = r8(); h.seq = s.tick;
    if (f & 2) h.mx = h.mz = 0; else { h.mx = ri8() / 100; h.mz = ri8() / 100; }
    if (f & 1) { h.yaw = p.yaw; h.pitch = p.pitch; } else { h.yaw = rAng(); h.pitch = ri16() / PITCH_S; }
    h.curl = f & 4 ? ri8() / 100 : 0; h.btn = r8();
  }
  out.ev.length = 0; const n = r8(); for (let i = 0; i < n; i++) out.ev.push(rEvent(s.tick));
  if (r8()) { const x = rJson() as Record<string, unknown>; for (const k in x) { const d = k.indexOf('.'), g = k.slice(0, d); ((g === 's' ? s : g === 'b' ? s.ball : s.players[+g]) as unknown as Record<string, unknown>)[k.slice(d + 1)] = x[k]; } }
  return true;
}

// ---------------------------------------------------------------- events
type F = 'who' | 'p' | 'v' | 'unit' | 'f' | 'bool' | 'kind' | 'on' | 'power' | 'phase' | 'whistle' | 'team';
const KICKS = ['pass', 'lob', 'shot', 'volley', 'bicycle', 'header', 'throw'], ONS = ['ground', 'wall', 'post', 'net', 'player'], WH = ['start', 'goal', 'end'];
const EVENTS: { [T in SimEvent['t']]: [number, Partial<Record<string, F>>] } = {
  kick: [0, { who: 'who', p: 'p', v: 'v', power: 'f', kind: 'kind' }], touch: [1, { who: 'who', p: 'p' }], bounce: [2, { p: 'p', n: 'unit', speed: 'f', on: 'on' }],
  steal: [3, { who: 'who', from: 'who', p: 'p' }], tackle: [4, { who: 'who', hit: 'who', p: 'p', heavy: 'bool' }], jump: [5, { who: 'who', p: 'p', wind: 'bool' }],
  land: [6, { who: 'who', p: 'p', speed: 'f' }], step: [7, { who: 'who', p: 'p', foot: 'team' }], dodge: [8, { who: 'who', p: 'p' }], save: [9, { who: 'who', p: 'p', caught: 'bool' }],
  powerup: [10, { who: 'who', kind: 'power', p: 'p' }], power: [11, { who: 'who', kind: 'power', p: 'p', dir: 'unit' }], clash: [12, { p: 'p', force: 'f' }],
  shock: [13, { p: 'p', r: 'f', force: 'f', who: 'who' }], goal: [14, { team: 'team', who: 'who', own: 'bool', speed: 'f', p: 'p', power: 'power' }],
  phase: [15, { phase: 'phase' }], whistle: [16, { kind: 'whistle' }],
};
const EV_NAMES: SimEvent['t'][] = []; const EV_FIELDS: [string, F][][] = [];
for (const k in EVENTS) { const [id, f] = EVENTS[k as SimEvent['t']]; EV_NAMES[id] = k as SimEvent['t']; EV_FIELDS[id] = Object.entries(f) as [string, F][]; }
const EV_JSON = 255;

function wEvent(e: SimEvent, tick: number): void {
  const def = EVENTS[e.t], x = e as unknown as Record<string, unknown>;
  // an event type or field this table does not know: send it as JSON rather than lose it
  let plain = !!def; if (def) { let n = 0; for (const _ in x) n++; plain = n === EV_FIELDS[def[0]].length + 3; }
  if (!plain) { w8(EV_JSON); wJson(e); return; }
  w8(def[0]); w8(Math.max(0, Math.min(255, tick - e.tick))); wStr(e.key);
  const fs = EV_FIELDS[def[0]];
  for (let i = 0; i < fs.length; i++) {
    const v = x[fs[i][0]];
    switch (fs[i][1]) {
      case 'who': w8((v as number) + 1); break; case 'team': w8(v as number); break; case 'bool': w8(v ? 1 : 0); break;
      case 'p': wV(v as Vec3, POS); break; case 'v': wV(v as Vec3, VEL); break; case 'f': wf(v as number); break;
      case 'unit': for (let c = 0; c < 3; c++) dv.setInt8(o++, Math.round(clamp1((v as Vec3)[c]) * 127)); break;
      case 'kind': w8(KICKS.indexOf(v as string)); break; case 'on': w8(ONS.indexOf(v as string)); break; case 'whistle': w8(WH.indexOf(v as string)); break;
      case 'power': w8(POWER_IDS[v as PowerKind]); break; case 'phase': w8(PHASE_IDS[v as Phase]); break;
    }
  }
}
function rEvent(tick: number): SimEvent {
  const id = r8(); if (id === EV_JSON) return rJson() as SimEvent;
  const e: Record<string, unknown> = { t: EV_NAMES[id], tick: tick - r8(), key: rStr() }, fs = EV_FIELDS[id];
  for (let i = 0; i < fs.length; i++) {
    const k = fs[i][0];
    switch (fs[i][1]) {
      case 'who': e[k] = r8() - 1; break; case 'team': e[k] = r8(); break; case 'bool': e[k] = r8() === 1; break;
      case 'p': case 'v': { const v: Vec3 = [0, 0, 0]; rV(v, fs[i][1] === 'p' ? POS : VEL); e[k] = v; break; } case 'f': e[k] = rf(); break;
      case 'unit': e[k] = [ri8() / 127, ri8() / 127, ri8() / 127]; break;
      case 'kind': e[k] = KICKS[r8()]; break; case 'on': e[k] = ONS[r8()]; break; case 'whistle': e[k] = WH[r8()]; break;
      case 'power': e[k] = POWERS[r8()]; break; case 'phase': e[k] = PHASES[r8()]; break;
    }
  }
  return e as unknown as SimEvent;
}
