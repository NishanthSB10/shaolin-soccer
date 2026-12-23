/** One running match on screen: session (offline or online) -> interpolated frame -> players, camera, stadium, effects, HUD, sound. */
import * as Shared from '@ds/shared';
import { TEAMS, type Frame, type MatchState, type Phase, type PlayerInput, type SimEvent } from '@ds/shared';
import type { HudInfo, IAudio, IEngine, IHud, IMatchSession, IPlayers, IPlayerView, IStadium, IVfx, Settings } from '../contracts';
import { LocalMatch } from '../net';
import { createVfx } from '../vfx';
import { CameraRig } from './CameraRig';
import type { Input } from './Input';
import type { Overlay } from './Overlay';
import type { Perf } from './Perf';
import type { Training } from './Training';

type PassFn = (s: MatchState, id: number, yaw?: number, lob?: boolean) => number;
const passFn = (Shared as unknown as { passTarget?: PassFn }).passTarget;
export interface Host { engine: IEngine; input: Input; hud: IHud; audio: IAudio; players: IPlayers; overlay: Overlay; perf: Perf; settings: Settings; onEnd(s: MatchState): void }
export type LoadStep = (k: number, label: string) => void;

export class MatchScene {
  readonly rig: CameraRig; readonly frame: Frame; readonly info: HudInfo;
  views: IPlayerView[] = []; fx!: IVfx;
  override: Partial<PlayerInput> | null = null;                   // tests: __dbg.setInput
  lastInput: PlayerInput = { seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, btn: 0, curl: 0 };
  ended = false; paused = false; ticks = 0;
  private tScore = -1; private sc0 = -1; private sc1 = -1; private endT = 0; private fpOn: boolean[] = []; private dead = false; private live = false; private errs = new Set<string>(); private names: [string, string] = [TEAMS[0].name, TEAMS[1].name];
  private queue: SimEvent[] = []; private simMs = 0;
  private readonly sampler = (out: PlayerInput) => { this.sample(out); };

  constructor(private h: Host, readonly session: IMatchSession, readonly stadium: IStadium, readonly training: Training | null = null) {
    this.rig = new CameraRig(h.engine, h.input, () => h.settings);
    this.frame = { dt: 0, simDt: 0, time: 0, state: session.view, me: session.me };
    this.info = { camMode: h.settings.cam, chargeCurl: 0, passTarget: -1, names: session.setup.slots.map(s => s.name), ping: 0, online: session.online, camera: h.engine.camera, spectating: session.me < 0, aim: this.rig.aim, scoreboard: false, cinematic: false, prompt: training?.prompt ?? null };
  }

  /** Everything that can hitch happens here, behind the loading screen. */
  async load(step: LoadStep) {
    const { engine: E, players } = this.h, s = this.session, breathe = () => new Promise<void>(r => setTimeout(r, 0));
    this.views = players.create(s.setup, E.scene, E.quality); this.fpOn = this.views.map(() => false); step(0.15, 'Lacing boots'); await breathe(); if (this.dead) return;
    this.fx = createVfx(E); await this.fx.ready; if (this.dead) return; step(0.35, 'Gathering chi'); await breathe();
    this.start(); this.advance(1 / 60, true); this.draw(1 / 60);                                     // a complete first frame, so that warm-up sees the final scene
    const w = E as IEngine & { warmup?(cam?: unknown): Promise<void> | void };
    if (w.warmup) await w.warmup(E.camera); else await E.renderer.compileAsync(E.scene, E.camera);
    if (this.dead) return; step(0.6, 'Warming up the crowd'); await breathe();
    await this.fx.warmup?.(E.camera); if (this.dead) return; step(0.85, 'Checking the net'); await breathe();
    // real draws from the angles the match will use: uploads every texture and compiles whatever the passes above missed
    const cam = E.camera, me = s.me >= 0 ? s.view.players[s.me].p : [0, 0, 0], head = this.views[s.me];
    for (let i = 0; i < 3; i++) {
      head?.setFirstPerson(i === 0); if (i === 1) { cam.position.set(0, 14, 30); cam.lookAt(0, 0, 0); } else if (i === 2) { cam.position.set(me[0] + 2.5, 1.5, me[2] + 2.5); cam.lookAt(me[0], 1, me[2]); }
      cam.updateMatrixWorld(); E.render(1 / 60); step(0.88 + i * 0.04, 'Checking the net'); await breathe(); if (this.dead) return;
    }
    if (head && s.me >= 0) this.fpOn[s.me] = false, head.setFirstPerson(false);
  }
  private start() {
    const { input, settings } = this.h, s = this.session, me = s.me >= 0 ? s.view.players[s.me] : null;
    if (me) { input.yaw = me.yaw; input.pitch = 0; }
    this.rig.reset(settings.cam, s.me); const len = (Shared as unknown as Record<string, unknown>).INTRO_TIME; if (typeof len === 'number') this.rig.introLen = len;
    if (this.training) this.training.onPlace = yaw => { input.yaw = yaw; input.pitch = 0; };
  }
  /** Kick-off: hand over the controls. */
  begin() { this.live = true; this.start(); this.h.hud.show(true); this.h.input.setActive(true); this.h.audio.music('match'); }

  private sample(out: PlayerInput) {
    this.h.input.sample(out); const o = this.override; if (o) Object.assign(out, o);
    Object.assign(this.lastInput, out); if (this.training) this.training.curl = Math.abs(out.curl) > 0.02 ? out.curl : this.training.curl * 0.8;
  }
  private bad(where: string, e: unknown) { if (this.errs.has(where)) return; this.errs.add(where); console.error(`[${where}]`, e); }
  /** Queue an artificial event (tests, training). */
  emit(e: SimEvent) { this.queue.push(e); }

  private event(e: SimEvent) {
    const f = this.frame, h = this.h;
    try { for (let i = 0; i < this.views.length; i++) this.views[i].onEvent(e); } catch (x) { this.bad('players.onEvent', x); }
    try { this.fx.onEvent(e, f, this.views); } catch (x) { this.bad('vfx.onEvent', x); }
    try { this.stadium.onEvent(e, f); } catch (x) { this.bad('stadium.onEvent', x); }
    try { h.hud.onEvent(e, f); } catch (x) { this.bad('hud.onEvent', x); }
    try { h.audio.onEvent(e, f); } catch (x) { this.bad('audio.onEvent', x); }
    this.rig.onEvent(e, f); this.training?.onEvent(e);
    if (e.t === 'goal') h.audio.music('goal'); else if (e.t === 'phase') { if (e.phase === 'end') h.audio.music('end'); else if (e.phase === 'kickoff' || e.phase === 'play') h.audio.music('match'); }
  }

  /** Simulate and update every system for one displayed frame, without drawing. */
  advance(dt: number, silent = false) {
    const { engine: E, input, hud, audio, settings: S, overlay } = this.h, s = this.session, f = this.frame, t0 = performance.now();
    if (!silent) input.pollPad(dt);
    const ev = silent || this.paused ? NONE : s.advance(dt, this.sampler); this.simMs = performance.now() - t0;
    const st = s.view, me = s.me; f.state = st; f.me = me; f.dt = this.paused ? 0 : dt; f.simDt = f.dt * st.slow; f.time += f.dt;
    if (me >= 0 && !silent) { const p = st.players[me]; if (CONTROL.has(p.act)) { p.yaw = input.yaw; p.pitch = input.pitch; } }      // your own look is never a tick late
    for (let i = 0; i < ev.length; i++) this.event(ev[i]);
    if (this.queue.length) { for (const e of this.queue) this.event(e); this.queue.length = 0; }
    const V = this.views; for (let i = 0; i < V.length; i++) { try { V[i].update(f); } catch (x) { this.bad('players.update', x); } }
    this.rig.update(f, V); input.endFrame();
    for (let i = 0; i < V.length; i++) { const on = i === me && this.rig.headHidden; if (on !== this.fpOn[i]) { this.fpOn[i] = on; V[i].setFirstPerson(on); } }
    E.fx.slowmo(this.paused ? 0 : clamp01((1 - st.slow) / 0.7));
    const sec = Math.ceil(st.clock); if (st.score[0] !== this.sc0 || st.score[1] !== this.sc1 || sec !== this.tScore) { this.sc0 = st.score[0]; this.sc1 = st.score[1]; this.tScore = sec; this.stadium.setScore(st.score, st.clock, this.names); const sl = s.setup.slots; for (let i = 0; i < sl.length; i++) this.info.names[i] = sl[i].name; }
    try { this.stadium.update(f, E.camera); } catch (x) { this.bad('stadium.update', x); }
    try { this.fx.update(f, E.camera, V); } catch (x) { this.bad('vfx.update', x); }
    try { audio.update(f, E.camera); } catch (x) { this.bad('audio.update', x); }
    if (!this.live) return;
    const h = this.info; h.camMode = this.rig.mode; h.ping = s.stats.ping; h.spectating = me < 0; h.cinematic = this.rig.cinematic; h.scoreboard = input.isDown('scoreboard'); h.chargeCurl = me >= 0 && st.players[me].charge > 0.02 ? input.curlNow() : 0;
    h.passTarget = me >= 0 ? (passFn ? passFn(st, me, input.yaw) : nearest(st, me, input.yaw)) : -1; h.prompt = this.training?.prompt ?? null;
    try { hud.update(f, h); } catch (x) { this.bad('hud.update', x); }
    if (!hud.drawsCursor) overlay.cursor(this.rig.mode === 'wide' && me >= 0 && !this.paused && !h.cinematic && input.device === 'mouse', input.curX, input.curY);
    if (!hud.drawsPrompts) overlay.prompt(this.paused ? null : h.prompt);
    overlay.hintText(!this.paused && input.active && !input.locked && input.needsLock && !navigator.webdriver ? 'Click to take control' : '');
    if (st.phase === 'end' && !this.ended && (this.endT += dt) > END_DELAY) { this.ended = true; this.h.onEnd(st); }
  }
  draw(dt: number) { this.h.engine.render(dt); }
  get lastSimMs() { return this.simMs; }

  /** Hidden tab, online: keep the simulation and the connection alive, draw nothing. */
  tickHidden(dt: number) {
    const s = this.session, ev = s.advance(dt, this.sampler), f = this.frame; f.state = s.view; f.dt = f.simDt = 0;
    for (let i = 0; i < ev.length; i++) if (ev[i].t === 'phase' || ev[i].t === 'goal') this.event(ev[i]);
    if (s.view.phase === 'end' && !this.ended && (this.endT += dt) > END_DELAY) { this.ended = true; this.h.onEnd(s.view); }
  }
  setPaused(on: boolean) { this.paused = on; if (!this.session.online) this.session.paused = on; }

  dispose() {
    if (this.dead) return; this.dead = true; const h = this.h, E = h.engine; h.input.setActive(false); h.overlay.hide(); h.hud.show(false); E.fx.slowmo(0); E.fx.speed(0);
    try { this.session.dispose(); } catch (x) { this.bad('session.dispose', x); } for (const v of this.views) { try { v.dispose(); } catch (x) { this.bad('players.dispose', x); } } try { this.fx?.dispose(); } catch (x) { this.bad('vfx.dispose', x); } this.views = [];
  }

  // ---------------------------------------------------------------- test helpers (offline)
  get local() { return this.session instanceof LocalMatch ? this.session : null; }
  teleport(id: number, x: number, z: number, y = 0) { const l = this.local; if (!l) return; for (const s of [l.prev, l.match.state]) { const p = s.players[id]; p.p[0] = x; p.p[1] = y; p.p[2] = z; p.v[0] = p.v[1] = p.v[2] = 0; } }
  setPhase(phase: Phase) { const l = this.local; if (!l) return; const s = l.match.state; s.phase = phase; s.phaseT = 0; if (phase === 'play') s.slow = 1; this.emit({ t: 'phase', phase, key: `${s.tick}:dbg:${phase}`, tick: s.tick }); }
}
const NONE: SimEvent[] = [], END_DELAY = 6;
/** acts during which the body follows your look */
const CONTROL = new Set<string>(['move', 'charge', 'ready', 'jump', 'fall', 'land', 'trap', 'hold', 'windstep', 'powerup', 'celebrate']);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
function nearest(s: MatchState, id: number, yaw: number) { const p = s.players[id]; let b = -1, bc = 1; for (const m of s.players) { if (m.team !== p.team || m.id === id) continue; const dx = m.p[0] - p.p[0], dz = m.p[2] - p.p[2], a = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - yaw), Math.cos(Math.atan2(dx, dz) - yaw))); if (a < bc) { bc = a; b = m.id; } } return b; }

