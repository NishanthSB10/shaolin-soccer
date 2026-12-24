import {
  AWAY_LINEUP, BotBrain, CHARS, DEFAULT_LINEUP, DT, MAX_INPUTS, Match, NUM_PLAYERS, TEAM_SIZE, canTake, encodeSnapshot, makeSlots, patchSnapshot, switchPhase,
  type CharId, type Difficulty, type LobbyState, type MatchSetup, type PlayerInput, type ServerMsg, type SimEvent, type StadiumId, type Team,
} from '@ds/shared';
import { FRAME_HEAD, type Member } from './member';

const SLOT_PREF = [3, 4, 1, 2, 0];       // newcomers play up front, never in goal unless they want to
const MAX_CATCH_UP = 9;                  // ticks per wake; beyond that the match loses time instead of the server losing its breath
const LOAD_WAIT_MS = 20_000, END_SHOW_S = 20, AFK_TICKS = 5 * 60;

export interface RoomStats { ticks: number; simMs: number; botMs: number; encMs: number; snaps: number; snapBytes: number; maxSnap: number; dropped: number }

export class Room {
  members: Member[] = [];
  stadium: StadiumId = 'dragon'; duration = 240; difficulty: Difficulty = 1; switching = true;
  match: Match | null = null; setup: MatchSetup | null = null;
  readonly stats: RoomStats = { ticks: 0, simMs: 0, botMs: 0, encMs: 0, snaps: 0, snapBytes: 0, maxSnap: 0, dropped: 0 };
  private brain: BotBrain | null = null;
  private botIds: number[] = [];
  private inputs: (PlayerInput | undefined)[] = new Array(NUM_PLAYERS).fill(undefined);
  private driver: (Member | null)[] = new Array(NUM_PLAYERS).fill(null);
  private evs: SimEvent[] = [];
  private startBy = 0; private running = false; private last = 0; private acc = 0;
  private lobbyQueued = false; dead = false;

  constructor(readonly code: string, private onEmpty: (r: Room) => void, private log: (...a: unknown[]) => void) {}

  get host(): Member | undefined { return this.members.find(m => m.host); }
  lobby(): LobbyState { return { code: this.code, players: this.members.map(m => m.info()), stadium: this.stadium, duration: this.duration, difficulty: this.difficulty, inMatch: !!this.match, switching: this.switching }; }
  broadcast(m: ServerMsg): void { const s = JSON.stringify(m); for (const p of this.members) p.sendRaw(s); }
  /** Coalesces changes of one event-loop turn into one lobby message. */
  changed(): void {
    if (this.lobbyQueued || this.dead) return; this.lobbyQueued = true;
    setImmediate(() => { this.lobbyQueued = false; if (!this.dead) this.broadcast({ t: 'lobby', lobby: this.lobby() }); });
  }

  // ------------------------------------------------------------ people
  private taken(id: number, but?: Member): boolean { return this.members.some(m => m !== but && m.id === id); }

  add(m: Member): boolean {
    if (this.members.length >= NUM_PLAYERS) return false;
    const n = [0, 0]; for (const q of this.members) n[q.team]++;
    let team = (n[1] < n[0] ? 1 : 0) as Team;
    if (n[team] >= TEAM_SIZE) team = (1 - team) as Team;
    m.team = team; m.slot = SLOT_PREF.find(s => !this.taken(team * TEAM_SIZE + s))!;
    if (!m.pickedChar) m.char = (team ? AWAY_LINEUP : DEFAULT_LINEUP)[m.slot];
    m.room = this; m.host = this.members.length === 0; m.ready = false; m.body = -1; m.loaded = false;
    this.members.push(m); this.changed();
    return true;
  }

  /** After 'joined': bring a newcomer or a returning player into the running match. */
  enter(m: Member): void {
    if (!this.match || !this.setup) return;
    if (m.body < 0) {                                                    // the seat, or (somebody switched into it) another free body of the team, the keeper last
      const base = m.team * TEAM_SIZE, free = [m.id, base + 1, base + 2, base + 3, base + 4, base].find(i => !this.members.some(q => q !== m && q.body === i)); if (free === undefined) return; m.body = free;
    }
    m.loaded = false; m.swap = null; this.setBot(m.body, true);
    m.send({ t: 'match', setup: this.setup, you: m.body, state: this.match.state });
  }

  /** The client finished loading: it takes over its body now. */
  onLoaded(m: Member): void {
    if (!this.match || m.body < 0 || m.loaded) return;
    m.loaded = true; m.afk = false; m.resetInputs(this.match.state.players[m.body].yaw);
    this.driver[m.body] = m; this.setBot(m.body, false);
  }

  /** From tick `tick` on the member drives body `id`. Applied by run(), so that no input lands in the wrong body. */
  requestSwitch(m: Member, id: number, tick: number, n: number): void {
    if (!this.match || !m.loaded) { m.send({ t: 'you', id: m.body, n }); return; }
    m.swap = { id, tick: Math.min(tick, this.match.state.tick + 60), n };
  }
  private applySwap(m: Member): void {
    const w = m.swap!, s = this.match!.state, old = m.body; m.swap = null;
    if (this.switching && m.loaded && switchPhase(s) && canTake(s, old, w.id) && !this.members.some(q => q.body === w.id)) {
      m.body = w.id; this.setBot(old, true); this.inputs[old] = undefined; this.driver[w.id] = m; this.setBot(w.id, false); this.changed();
    }
    m.send({ t: 'you', id: m.body, n: w.n });
  }

  private setBot(id: number, bot: boolean): void {
    if (!this.match || !this.setup) return;
    const slot = this.setup.slots[id], m = this.members.find(q => q.body === id), name = m ? m.name : CHARS[slot.char].name;
    if (bot) { this.driver[id] = null; this.inputs[id] = undefined; }
    this.match.state.players[id].bot = bot;
    this.botIds = this.match.state.players.filter(p => p.bot).map(p => p.id);
    if (slot.bot !== bot || slot.name !== name) { slot.bot = bot; slot.name = name; this.broadcast({ t: 'slot', id, bot, name }); }
  }

  /** Socket gone: a bot plays on; the seat is kept for the grace period. */
  onDisconnect(m: Member): void { m.afk = false; if (m.body >= 0) { m.loaded = false; this.setBot(m.body, true); } this.changed(); }

  remove(m: Member): void {
    const i = this.members.indexOf(m); if (i < 0) return;
    this.members.splice(i, 1); const body = m.body; m.room = null; m.body = -1; m.loaded = false;
    if (body >= 0) this.setBot(body, true);
    if (!this.members.length) { this.destroy(); return; }
    if (m.host) { m.host = false; this.migrateHost(); }
    this.changed();
  }
  migrateHost(): void {
    const next = this.members.find(q => q.connected && !q.host) ?? this.members.find(q => !q.host); if (!next) return;
    for (const q of this.members) q.host = q === next; this.changed();
  }
  destroy(): void { if (this.dead) return; this.dead = true; this.match = null; this.onEmpty(this); }

  /** Returns an error message or null. */
  pick(m: Member, team: Team | null, slot: number | null, char: CharId | null): string | null {
    if (team !== null || slot !== null) {
      if (this.match) return 'Teams are locked while a match is running';
      const t = team ?? m.team; let s = slot ?? m.slot;
      if (this.taken(t * TEAM_SIZE + s, m)) {
        if (slot !== null) return 'That position is taken';
        const free = SLOT_PREF.find(x => !this.taken(t * TEAM_SIZE + x, m)); if (free === undefined) return 'That team is full';
        s = free;
      }
      m.team = t; m.slot = s; if (!m.pickedChar) m.char = (t ? AWAY_LINEUP : DEFAULT_LINEUP)[s];
    }
    if (char !== null) { m.char = char; m.pickedChar = true; }
    this.changed(); return null;
  }

  // ------------------------------------------------------------ match
  get ended(): boolean { return !this.match || this.match.state.phase === 'end'; }

  start(): void {
    const seed = (Math.random() * 0xffffffff) >>> 0, here = this.members.filter(m => m.connected);
    this.setup = { seed, duration: this.duration, difficulty: this.difficulty, stadium: this.stadium, switching: this.switching, slots: makeSlots(here) };
    this.match = new Match(this.setup); this.brain = new BotBrain(seed, this.difficulty);
    this.driver.fill(null); this.inputs.fill(undefined); this.evs.length = 0; this.running = false; this.startBy = performance.now() + LOAD_WAIT_MS;
    for (const m of this.members) { m.ready = false; m.loaded = false; m.afk = false; m.swap = null; m.body = m.connected ? m.id : -1; if (m.body >= 0) m.resetInputs(this.match.state.players[m.body].yaw); }
    this.botIds = this.match.state.players.filter(p => p.bot).map(p => p.id);
    this.log(`room ${this.code}: match, ${here.length} human(s), ${this.stadium}, ${this.duration}s, difficulty ${this.difficulty}`);
    for (const m of here) m.send({ t: 'match', setup: this.setup, you: m.body, state: this.match.state });
    this.changed();
  }

  stop(): void {
    if (!this.match) return;
    this.match = null; this.setup = null; this.brain = null; this.running = false;
    for (const m of this.members) { m.body = -1; m.loaded = false; }
    this.broadcast({ t: 'over' }); this.changed();
  }

  /** Called 30 (busy server: 20) times a second: simulate what is due, then one snapshot. */
  run(now: number): void {
    const match = this.match; if (!match || !this.brain) return;
    if (!this.running) {
      const humans = this.members.filter(m => m.connected && m.body >= 0);
      if (!humans.length || (humans.some(m => !m.loaded) && now < this.startBy)) return;
      this.running = true; this.last = now; this.acc = 0;
    }
    this.acc += (now - this.last) / 1000; this.last = now;
    if (!this.members.some(m => m.loaded || (m.afk && m.connected))) { this.acc = 0; return; } // nobody watching: hold the match
    let n = Math.floor(this.acc / DT + 1e-6);
    this.acc -= n * DT;
    if (n > MAX_CATCH_UP) { this.stats.dropped += n - MAX_CATCH_UP; n = MAX_CATCH_UP; }
    if (n <= 0) return;
    const s = match.state;
    for (; n > 0; n--) {
      for (const m of this.members) if (m.swap && m.swap.tick <= s.tick + 1) this.applySwap(m);
      const t0 = performance.now();
      if (this.botIds.length) this.brain.think(s, this.botIds, this.inputs);
      const t1 = performance.now();
      for (let i = 0; i < NUM_PLAYERS; i++) {
        const m = this.driver[i]; if (!m) continue;
        this.inputs[i] = m.take(match.state.tick + 1);
        if (m.silent > AFK_TICKS && !match.state.players[i].bot) { m.loaded = false; m.afk = true; this.setBot(i, true); } // tab hidden: a bot plays on until inputs return
      }
      const ev = match.step(this.inputs);
      for (let k = 0; k < ev.length; k++) if (ev[k].t !== 'step') this.evs.push(ev[k]); // footsteps are predicted locally
      this.stats.ticks++; this.stats.botMs += t1 - t0; this.stats.simMs += performance.now() - t1;
    }
    this.sendSnapshot();
    if (match.state.phase === 'end' && match.state.phaseT > END_SHOW_S) this.stop();
  }

  private sendSnapshot(): void {
    const t0 = performance.now(), b = encodeSnapshot(this.match!.state, this.inputs, this.evs); this.evs.length = 0;
    for (const m of this.members) {
      if (!(m.loaded || m.afk) || !m.connected) continue; // a hidden tab stays in the picture so that it can return at once
      const c = new Uint8Array(b.length + FRAME_HEAD); c[0] = 0x82; c[1] = 126; c[2] = b.length >> 8; c[3] = b.length & 255; c.set(b, FRAME_HEAD);
      patchSnapshot(c.subarray(FRAME_HEAD), m.newest, m.newest - this.match!.state.tick); m.sendFrame(c);
    }
    const st = this.stats; st.snaps++; st.snapBytes += b.length; if (b.length > st.maxSnap) st.maxSnap = b.length; st.encMs += performance.now() - t0;
  }

  onInput(m: Member, b: Uint8Array): boolean {
    if (!this.match || m.body < 0) return b.length <= 6 + MAX_INPUTS * 8;
    if (!m.loaded) { if (!m.afk) return true; this.onLoaded(m); } // inputs count only after 'loaded', or when a hidden tab comes back
    return m.receive(b, this.match.state.tick + 1);
  }
}
