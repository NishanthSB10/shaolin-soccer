/** One running match on screen: session (offline or online) -> interpolated frame -> players, camera, stadium, effects, HUD, sound. */
import { TEAMS, passTarget, type Frame, type MatchState, type Phase, type PlayerInput, type SimEvent } from '@ds/shared';
import type { HudInfo, IAudio, IEngine, IHud, IMatchSession, IPlayers, IPlayerView, IStadium, IVfx, Settings } from '../contracts';
import { LocalMatch } from '../net';
import { createVfx } from '../vfx';
import { CameraRig } from './CameraRig';
import type { Input } from './Input';
import type { Overlay } from './Overlay';
import type { Perf } from './Perf';
import { SimpleKeys, meaning } from './SimpleKeys'; import { Steer } from './Steer'; import { isSimple } from './bindings'; import { Switcher } from './Switcher';
import type { Training } from './Training';

export interface Host { engine: IEngine; input: Input; hud: IHud; audio: IAudio; players: IPlayers; overlay: Overlay; perf: Perf; settings: Settings; onEnd(s: MatchState): void }
export type LoadStep = (k: number, label: string) => void;

export class MatchScene {
  readonly simple = new SimpleKeys(); readonly steer = new Steer(); readonly switcher = new Switcher(); /** bodies changed so far (tests) */ switches = 0;
  private lastMe = -1;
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
    this.fx = createVfx(E); this.fx.setWeather(s.setup.stadium === 'harbor' ? 'rain' : s.setup.stadium === 'temple' ? 'petals' : 'clear'); await this.fx.ready;   // weather first: the warm-up below then covers it
    if (this.dead) return; step(0.35, 'Gathering chi'); await breathe();
    this.start(); this.advance(1 / 60, true); this.draw(1 / 60);                                     // a complete first frame, so that warm-up sees the final scene
    const w = E as IEngine & { warmup?(onProgress?: (k: number) => void): Promise<void>; snapLook?(): void }; w.snapLook?.();
    if (w.warmup) await w.warmup(k => step(0.35 + 0.25 * k, 'Warming up the crowd')); else await E.renderer.compileAsync(E.scene, E.camera);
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
    this.rig.reset(settings.cam, s.me); this.switcher.reset(); this.lastMe = s.me;
    if (this.training) this.training.onPlace = yaw => { input.yaw = yaw; input.pitch = 0; };
  }
  /** Kick-off: hand over the controls. */
  begin() { this.live = true; this.start(); this.h.hud.show(true); this.h.input.setActive(true); this.h.audio.music('match'); }

  private sample(out: PlayerInput) {
    const S = this.h.settings, i = this.h.input, easy = isSimple(S), cur = this.session.cur, me = this.session.me; i.sample(out); if (easy) { out.btn = this.simple.apply(out.btn, cur, me, out.mx, out.mz); if (this.simple.wantSwitch) { this.simple.wantSwitch = false; this.switcher.key(true); this.switcher.key(false); } }
    const o = this.override; if (o) Object.assign(out, o);
    // Classic first person is all yours; everywhere else the keys are relative to the view and the aim finds the goal or a team-mate
    const eyes = i.view === 'first'; if (eyes && !easy) { this.steer.reset(i.yaw); i.aiming = false; }
    else { this.steer.apply(out, cur, me, eyes ? i.yaw : i.camYaw, i.nudge, eyes); if (!eyes) { i.yaw = this.steer.yaw; i.pitch = this.steer.pitch; } i.aiming = this.steer.aiming; i.spot = this.steer.spot; }
    i.nudge[0] = i.nudge[1] = 0;
    Object.assign(this.lastInput, out); if (this.training) this.training.curl = Math.abs(out.curl) > 0.02 ? out.curl : this.training.curl * 0.8;
  }
  private bad(where: string, e: unknown) { if (this.errs.has(where)) return; this.errs.add(where); console.error(`[${where}]`, e); }
  private passTo(s: MatchState, me: number, lob: boolean) { return this.rig.mode === 'first' && !isSimple(this.h.settings) ? passTarget(s, me, this.h.input.yaw, lob) : this.steer.target(s, me, lob); }
  /** Queue an artificial event (tests, training). */
  emit(e: SimEvent) { this.queue.push(e); }

  private event(e: SimEvent) {
    const f = this.frame, h = this.h;
    try { for (let i = 0; i < this.views.length; i++) this.views[i].onEvent(e); } catch (x) { this.bad('players.onEvent', x); }
    try { this.fx.onEvent(e, f, this.views); } catch (x) { this.bad('vfx.onEvent', x); }
    try { this.stadium.onEvent(e, f); } catch (x) { this.bad('stadium.onEvent', x); }
    try { h.hud.onEvent(e, f); } catch (x) { this.bad('hud.onEvent', x); }
    try { h.audio.onEvent(e, f); } catch (x) { this.bad('audio.onEvent', x); }
    this.rig.onEvent(e, f); this.switcher.onEvent(e, f); this.training?.onEvent(e); this.feel(e);
    if (e.t === 'goal') h.audio.music('goal'); else if (e.t === 'phase') { if (e.phase === 'end') h.audio.music('end'); else if (e.phase === 'kickoff' || e.phase === 'play') h.audio.music('match'); }
  }

  private feel(e: SimEvent) {
    const me = this.frame.me, i = this.h.input;
    if (e.t === 'kick' && e.who === me) i.rumble(0.25 + 0.5 * e.power, 0.4, 70 + 60 * e.power); else if (e.t === 'tackle' && (e.hit === me || (e.who === me && e.hit >= 0))) i.rumble(e.heavy ? 0.9 : 0.5, 0.5, e.heavy ? 220 : 120);
    else if (e.t === 'powerup' && e.who === me) i.rumble(0.2, 0.7, 500); else if (e.t === 'power' && e.who === me) i.rumble(1, 0.8, 320); else if (e.t === 'goal') i.rumble(0.6, 0.6, 500); else if (e.t === 'land' && e.who === me && e.speed > 6) i.rumble(0.4, 0.1, 90);
  }

  /** Take over a team-mate now. */
  switchTo(id: number, auto = false): boolean { const s = this.session; if (this.training || !s.switchTo(id)) return false; this.changedBody(auto); this.h.audio.ui('tick'); return true; }
  /** `session.me` is somebody else now (our wish, or the server undid it): carry the eyes, the look and the names over. */
  private changedBody(auto: boolean) {
    const s = this.session, from = this.lastMe, me = s.me; this.lastMe = me; if (me < 0 || me === from) return; const st = s.view, p = st.players[me], b = st.ball, i = this.h.input; this.switches++;
    if (this.rig.mode === 'first') {                                                              // look at the ball; with the ball at your feet keep looking where he looked
      const dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2]; i.yaw = b.owner === me || Math.hypot(dx, dz) < 1.2 ? p.yaw : Math.atan2(dx, dz); i.pitch = b.owner === me ? 0 : Math.max(-0.12, Math.min(0.5, Math.atan2(b.p[1] - p.p[1] - 1.6, Math.hypot(dx, dz) + 0.1)));
    }
    else { i.yaw = p.yaw; this.steer.reset(p.yaw); this.rig.behind(st, me); }
    this.rig.handover(from); this.switcher.done(from, auto); const sl = s.setup.slots; for (let k = 0; k < sl.length; k++) this.info.names[k] = sl[k].name;
  }

  /** Simulate and update every system for one displayed frame, without drawing. */
  advance(dt: number, silent = false) {
    const { engine: E, input, hud, audio, settings: S, overlay } = this.h, s = this.session, f = this.frame, t0 = performance.now();
    if (!silent) input.pollPad(dt);
    if (!silent && !this.paused && !this.training && s.me >= 0) { const t = this.switcher.update(s.view, s.me, dt, S, this.rig.mode, this.rig.mode === 'third' ? input.camYaw : input.yaw, this.lastInput.btn, this.rig.cinematic); if (t >= 0) { const wish = !this.switcher.autoPick; this.switchTo(t, !wish); } }
    const ev = silent || this.paused ? NONE : s.advance(dt, this.sampler); this.simMs = performance.now() - t0;
    if (s.me !== this.lastMe && !silent) this.changedBody(true);
    const st = s.view, me = s.me; f.state = st; f.me = me; f.dt = this.paused ? 0 : dt; f.simDt = f.dt * st.slow; f.time += f.dt;
    if (me >= 0 && !silent) { const p = st.players[me]; if (CONTROL.has(p.act)) { p.yaw = input.yaw; p.pitch = input.pitch; } }      // your own look is never a tick late
    for (let i = 0; i < ev.length; i++) this.event(ev[i]);
    if (this.queue.length) { for (const e of this.queue) this.event(e); this.queue.length = 0; }
    const V = this.views; for (let i = 0; i < V.length; i++) { try { V[i].update(f); } catch (x) { this.bad('players.update', x); } }
    this.rig.update(f, V); input.endFrame();
    for (let i = 0; i < V.length; i++) { const on = (i === me && this.rig.headHidden) || (i === this.rig.leaving && this.rig.leavingHidden); if (on !== this.fpOn[i]) { this.fpOn[i] = on; V[i].setFirstPerson(on); } }
    E.fx.slowmo(this.paused ? 0 : clamp01((1 - st.slow) / 0.7));
    const sec = Math.ceil(st.clock); if (st.score[0] !== this.sc0 || st.score[1] !== this.sc1 || sec !== this.tScore) { this.sc0 = st.score[0]; this.sc1 = st.score[1]; this.tScore = sec; this.stadium.setScore(st.score, st.clock, this.names); const sl = s.setup.slots; for (let i = 0; i < sl.length; i++) this.info.names[i] = sl[i].name; }
    try { this.stadium.update(f, E.camera); } catch (x) { this.bad('stadium.update', x); }
    try { this.fx.update(f, E.camera, V); } catch (x) { this.bad('vfx.update', x); }
    try { audio.update(f, E.camera); } catch (x) { this.bad('audio.update', x); }
    if (!this.live) return;
    const h = this.info; h.camMode = this.rig.mode; h.ping = s.stats.ping; h.spectating = me < 0; h.cinematic = this.rig.cinematic; h.scoreboard = input.isDown('scoreboard'); h.chargeCurl = me >= 0 && st.players[me].charge > 0.02 ? input.curlNow() : 0;
    h.passTarget = me >= 0 && !(st.ball.owner >= 0 && st.players[st.ball.owner].team !== st.players[me].team) ? this.passTo(st, me, isSimple(S) ? this.simple.lobbing : input.isDown('lob') || input.isDown('lob2')) : -1; h.prompt = this.training?.prompt ?? null; h.switchTo = this.training || h.cinematic ? -1 : this.switcher.mark; h.switchHold = this.switcher.holding; h.moves = isSimple(S) && S.showKeys !== false && me >= 0 && !h.cinematic && !this.paused ? meaning(st, me, !this.training && s.setup.switching !== false) : null;
    try { hud.update(f, h); } catch (x) { this.bad('hud.update', x); }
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
  setPaused(on: boolean) { this.simple.reset(); this.paused = on; if (!this.session.online) this.session.paused = on; }

  dispose() {
    if (this.dead) return; this.dead = true; const h = this.h, E = h.engine; h.input.setActive(false); h.overlay.hide(); h.hud.show(false); E.fx.slowmo(0); E.fx.speed(0);
    try { this.session.dispose(); } catch (x) { this.bad('session.dispose', x); } for (const v of this.views) { try { v.dispose(); } catch (x) { this.bad('players.dispose', x); } } try { this.fx?.dispose(); } catch (x) { this.bad('vfx.dispose', x); } this.views = [];
  }

  // ---------------------------------------------------------------- test helpers (offline)
  get local() { return this.session instanceof LocalMatch ? this.session : null; }
  teleport(id: number, x: number, z: number, y = 0) { const l = this.local; if (!l) return; for (const s of [l.prev, l.match.state]) { const p = s.players[id]; p.p[0] = x; p.p[1] = y; p.p[2] = z; p.v[0] = p.v[1] = p.v[2] = 0; } }
  setPhase(phase: Phase) { const l = this.local; if (!l) return; const s = l.match.state; s.phase = phase; s.phaseT = 0; if (phase === 'play') { s.slow = 1; for (const p of s.players) if (p.act === 'ready' || p.act === 'celebrate' || p.act === 'dejected') { p.act = 'move'; p.actT = 0; } } this.emit({ t: 'phase', phase, key: `${s.tick}:dbg:${phase}`, tick: s.tick }); }
}
const NONE: SimEvent[] = [], END_DELAY = 6;
/** acts during which the body follows your look */
const CONTROL = new Set<string>(['move', 'charge', 'ready', 'jump', 'fall', 'land', 'trap', 'hold', 'windstep', 'powerup', 'celebrate']);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
