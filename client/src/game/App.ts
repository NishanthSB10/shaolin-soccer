/** OWNER: GAME. Application shell: one frame loop for menu and matches, loading, pause, online flow, settings. */
import * as THREE from 'three';
import { AWAY_LINEUP, CHARS, DEFAULT_LINEUP, DT, type CharId, type Difficulty, type Frame, type MatchSetup, type MatchState, type Phase, type PlayerInput, type SimEvent, type StadiumId, type Team } from '@ds/shared';
import type { IApp, IMatchSession, INet, IPlayers, IStadium, Quality, Settings } from '../contracts';
import { createAudio } from '../audio'; import * as Net from '../net'; import { Players } from '../players'; import { Engine } from '../render/Engine'; import { createHud, createMenu } from '../ui'; import { preloadVfx } from '../vfx'; import { createStadium } from '../world';
import type { Action } from './bindings'; import { Input } from './Input'; import { MatchScene, type Host } from './MatchScene'; import { Overlay, gpuProblem, notice, toast } from './Overlay';
import { BackgroundTicker, Pacer } from './pacing'; import { Perf } from './Perf'; import { Pose } from './pose'; import { loadSettings, storeSettings } from './settings'; import { Spring } from './spring'; import { Training, trainingSetup } from './Training';

type OfflineOpts = Parameters<IApp['playOffline']>[0];
const query = new URLSearchParams(location.search);

export class App implements IApp {
  settings: Settings = loadSettings();
  audio = createAudio(); net: INet; engine: Engine; players: IPlayers = new Players(); input: Input; overlay: Overlay; perf: Perf;
  menu: ReturnType<typeof createMenu>; hud: ReturnType<typeof createHud>;
  scene: MatchScene | null = null;
  /** [milliseconds since the start, step] of the last loading screen */
  readonly loadLog: [number, string][] = [];
  private state: 'menu' | 'loading' | 'match' = 'menu';
  private run = 0;                                                // bumped by every start / leave: stale async work gives up
  private stadium: IStadium | null = null; private stadiumJob: Promise<unknown> = Promise.resolve(); private stadiumWant: StadiumId = 'dragon';
  private pacer = new Pacer(); private bg = new BackgroundTicker(); private lastFrame = performance.now(); private frozen = false; private hostRef: Host;
  private menuT = 0; private menuFrame: Frame | null = null; private menuPose = new Pose(); private heroPose = new Pose(); private hero: ReturnType<IPlayers['showcase']> | null = null; private heroKey = ''; private heroSeq = 0; private heroW = new Spring(0, 5); private heroAt = 0.5; private heroX = new Spring(0, 7);
  private ready!: Promise<void>;

  constructor(canvas: HTMLCanvasElement, root: HTMLElement) {
    this.engine = new Engine(canvas); this.input = new Input(canvas, () => this.settings); this.perf = new Perf(root); this.overlay = new Overlay(root);
    this.net = new Net.NetClient(import.meta.env.DEV ? query.get('server') : null);
    this.hud = createHud(root); this.menu = createMenu(root, this);
    const self = this; this.hostRef = { engine: this.engine, input: this.input, hud: this.hud, audio: this.audio, players: this.players, overlay: this.overlay, perf: this.perf, get settings() { return self.settings; }, onEnd: s => this.matchOver(s) };
    this.engine.onQuality(q => this.players.setQuality?.(q));
    this.apply(); const q = query.get('q') as Quality | null; if (q) this.engine.setQuality(q);
    this.input.onAction = (a, down) => this.action(a, down); this.input.onRelease = () => this.pause(); this.input.onWheel = d => this.scene?.rig.wheel(d);
    const gesture = () => { this.audio.init(); this.audio.setVolumes(this.settings.vol); this.audio.music(this.state === 'match' ? 'match' : 'menu'); removeEventListener('pointerdown', gesture, true); removeEventListener('keydown', gesture, true); };
    addEventListener('pointerdown', gesture, true); addEventListener('keydown', gesture, true);
    addEventListener('keydown', e => { if (e.code === 'F3' && !this.input.active) { e.preventDefault(); this.perf.toggle(); } if (e.code === 'F11' && !e.repeat) { e.preventDefault(); this.toggleFullscreen(); } });
    document.addEventListener('visibilitychange', () => { this.pacer.reset(); if (document.hidden && this.scene && !this.scene.session.online) this.pause(); });
    let lost = 0; canvas.addEventListener('webglcontextlost', () => { this.pause(); lost = window.setTimeout(() => notice('The graphics driver restarted', 'The browser lost its connection to the graphics card. Reload to carry on; your settings are kept.', ['Reload', () => location.reload()]), 2500); });
    canvas.addEventListener('webglcontextrestored', () => { clearTimeout(lost); document.querySelector('.g-full')?.remove(); });      // the engine rebuilds itself
    if (!navigator.webdriver || query.has('notice')) { const soft = gpuProblem(this.engine.renderer.getContext()); if (soft) toast('Your browser is drawing without the graphics card, so the game will be slow. Turn on "Use graphics acceleration" in the browser settings, then restart it.'); }
    this.net.onMatch?.(m => { void this.enter(m, null, m.setup.stadium); }); this.net.onMatchEnd?.(() => this.backToLobby()); this.net.onChat?.((id, who) => { if (who !== this.scene?.session.me) this.hud.chat?.(who, id); });
    this.menu.show('home'); this.stadiumWant = (query.get('stadium') as StadiumId) || 'dragon';
    this.ready = this.useStadium(this.stadiumWant).then(() => undefined);
    requestAnimationFrame(this.loop);
    if (query.has('auto')) void this.auto(); else void this.preload();
  }
  /** While the menu is idle: one download after the other, each waiting for a quiet moment, so that the first match starts quickly and the menu stays smooth. */
  private async preload() {
    const quiet = () => new Promise<void>(r => ('requestIdleCallback' in window ? requestIdleCallback(() => r(), { timeout: 3000 }) : setTimeout(r, 300)));
    try { await this.ready; for (const job of [() => this.players.load(), () => preloadVfx(this.engine.quality === 'low')]) { await quiet(); if (this.state !== 'menu') return; await job(); } } catch (e) { console.warn('[preload]', e); }      // the match start loads it again and reports errors
  }
  /** ?auto=1&stadium=&char=&team=&slot=&cam=&diff=&dur=&q=&train=1 : straight into a match (screenshots, tests). */
  private auto() {
    const n = (k: string, d: number) => (query.has(k) ? Number(query.get(k)) : d); if (query.has('cam')) { const c = query.get('cam'); this.settings.cam = c === 'wide' || c === 'first' ? c : 'third'; }
    if (query.has('train')) return this.training(n('char', 0) as CharId);
    return this.playOffline({ char: n('char', 0) as CharId, team: n('team', 0) as Team, slot: n('slot', 1), stadium: this.stadiumWant, duration: n('dur', 240), difficulty: n('diff', 1) as Difficulty, name: this.settings.name });
  }

  // ------------------------------------------------------------------------------------ settings
  private apply() {
    const s = this.settings; if (!query.has('q')) this.engine.setQuality(s.quality); this.audio.setVolumes(s.vol); this.input.rebind(); this.perf.setSmall(s.showFps);
    const sc = this.scene; if (sc && this.state === 'match') sc.rig.setMode(s.cam, sc.session.me); sc?.training?.refresh();
  }
  saveSettings() { storeSettings(this.settings); this.apply(); }

  toggleFullscreen() {
    const kb = (navigator as unknown as { keyboard?: { lock?(k: string[]): Promise<void>; unlock?(): void } }).keyboard;
    if (document.fullscreenElement) { kb?.unlock?.(); void document.exitFullscreen(); return; }
    // with the key locked, Esc reaches the game (pause menu) instead of throwing the player out of fullscreen
    void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => kb?.lock?.(['Escape'])).catch(() => { /* refused: stay windowed */ });
  }

  // ------------------------------------------------------------------------------------ frame loop
  private loop = (ts: number) => {
    requestAnimationFrame(this.loop); if (this.frozen) { this.pacer.reset(); return; }
    const t0 = performance.now(); let dt = this.pacer.next(ts); if (dt < 1e-4) return;                     // the browser can fire twice for one refresh
    this.lastFrame = t0; const real = dt; if (dt > 0.1) dt = 0.1;
    if (this.state === 'match' && this.scene) {
      const s = this.scene; s.advance(s.session.online ? Math.min(real, 1) : dt); const t1 = performance.now(); s.draw(dt); const t2 = performance.now();
      this.perf.record(real, t1 - t0, s.lastSimMs, t2 - t1); this.perf.update(dt, this.engine, s.fx);
    } else if (this.state === 'menu') { this.menuTick(dt); const t1 = performance.now(); this.engine.render(dt); this.perf.record(real, t1 - t0, 0, performance.now() - t1); this.perf.update(dt, this.engine, null); }
  };
  /** Covered or hidden tab while online: a worker keeps the match and the connection running. */
  private background = () => { const now = performance.now(), dt = (now - this.lastFrame) / 1000; if (!this.scene || this.state !== 'match' || !this.scene.session.online || dt < (document.hidden ? 0.03 : 0.25)) return; this.lastFrame = now; this.pacer.reset(); this.scene.tickHidden(Math.min(dt, 1)); };

  // ------------------------------------------------------------------------------------ stadium and menu background
  private useStadium(id: StadiumId): Promise<IStadium> {
    const job = this.stadiumJob.catch(() => {}).then(async () => {
      if (this.stadium?.id === id) { await this.stadium.ready; return this.stadium; }
      this.stadium?.dispose(); this.stadium = null; const st = createStadium(id, this.engine); this.stadium = st; this.audio.setStadium(id); await st.ready; return st;
    });
    this.stadiumJob = job; return job;
  }
  async previewStadium(id: StadiumId) { this.stadiumWant = id; if (this.state !== 'menu') return; await this.useStadium(id); }
  previewChar(c: CharId | null, team: Team, at = 0.5) {
    this.heroAt = at;     const key = c === null ? '' : `${c}:${team}`; if (key === this.heroKey) return; this.heroKey = key; const seq = ++this.heroSeq;
    if (c === null) { this.dropHero(); return; }
    void this.players.load().then(() => {
      if (seq !== this.heroSeq || this.state !== 'menu') return; this.dropHero(); this.hero = this.players.showcase(c, team);
      const o = this.hero.object; o.position.set(0, 0, 6); if (!o.parent) this.engine.scene.add(o); this.hero.play('stance');
    }).catch(e => console.error('[previewChar]', e));
  }
  private dropHero() { if (!this.hero) return; this.hero.object.removeFromParent(); this.hero.dispose(); this.hero = null; }
  private menuTick(dt: number) {
    this.menuT += dt; const cam = this.engine.camera, st = this.stadium; this.input.pollPad(dt);
    if (!st) return;
    const f = this.menuFrame ??= { dt, simDt: dt, time: 0, state: menuState(), me: -1 }; f.dt = f.simDt = dt; f.time = this.menuT;
    if (this.heroW.x < 0.999) st.menuCamera(this.menuT, cam);
    const k = this.heroW.to(this.hero ? 1 : 0, dt);
    if (k > 0.001) { this.menuPose.from(cam); const h = this.heroPose, sw = Math.sin(this.menuT * 0.35) * 0.12; h.fov = 30; const side = this.heroX.to((0.5 - this.heroAt) * 2 * 4.4 * Math.tan(h.fov * Math.PI / 360) * cam.aspect, dt); h.p.set(side + sw * 2, 0.95, 10.5); h.lookAt(side, 0.68, 6); this.menuPose.blend(h, k).apply(cam); cam.updateMatrixWorld(); }
    this.hero?.update(dt); try { st.update(f, cam); this.audio.update(f, cam); } catch (e) { if (!this.menuErr) { this.menuErr = true; console.error('[menu]', e); } }
  }
  private menuErr = false;

  // ------------------------------------------------------------------------------------ starting matches
  async playOffline(o: OfflineOpts) {
    const me = o.team * 5 + o.slot, line = [...DEFAULT_LINEUP, ...AWAY_LINEUP];
    // nobody fields two of the same fighter if it can be avoided: whoever had your character takes the one you replaced
    const base = o.team * 5, mine = line[me]; for (let i = base; i < base + 5; i++) if (i !== me && line[i] === o.char) line[i] = mine; line[me] = o.char;
    const setup: MatchSetup = { seed: query.has('seed') ? Number(query.get('seed')) : (Math.random() * 2 ** 31) | 0, duration: o.duration, difficulty: o.difficulty, stadium: o.stadium, slots: line.map((c, i) => ({ char: c, name: i === me ? o.name : CHARS[c].name, bot: i !== me })) };
    await this.enter(new Net.LocalMatch(setup, me), null, o.stadium);
  }
  async training(char: CharId) { const t = new Training(this.settings, char), setup = trainingSetup(char, this.settings.name, this.stadiumWant); await this.enter(new Net.LocalMatch(setup, t.me, { beforeTick: s => t.beforeTick(s) }), t, setup.stadium); }

  private async enter(session: IMatchSession, training: Training | null, stadium: StadiumId) {
    const run = ++this.run; this.closeScene(); this.heroSeq++; this.heroKey = ''; this.dropHero(); this.heroW.set(0); this.state = 'loading'; this.menu.show('loading', { stadium, title: training ? 'Training' : undefined }); this.menu.progress(0, 'Opening the gates'); void (this.audio as { load?(): Promise<unknown> }).load?.()?.catch?.(() => { /* silent match rather than none */ });
    let sc: MatchScene | null = null; const t0 = performance.now(), mark = (l: string) => { this.loadLog.push([Math.round(performance.now() - t0), l]); }; this.loadLog.length = 0;
    try {
      let a = 0, b = 0; const step = () => { if (run === this.run) this.menu.progress(0.35 * a + 0.3 * b, b < 1 ? 'Opening the gates' : 'Waking the masters'); };
      const [st] = await Promise.all([this.useStadium(stadium).then(s => { b = 1; mark('stadium'); step(); return s; }), this.players.load((k?: number) => { a = k ?? a; step(); }).then(() => { a = 1; mark('players'); step(); })]);
      if (run !== this.run) { session.dispose(); return; }
      sc = new MatchScene(this.hostRef, session, st, training); await sc.load((k, label) => { mark(`${k.toFixed(2)} ${label}`); if (run === this.run) this.menu.progress(0.65 + 0.35 * k, label); });
      if (run !== this.run) { sc.dispose(); return; }
      this.menu.progress(1, 'Kick-off'); this.scene = sc; this.state = 'match'; this.pacer.reset(); this.perf.reset(); this.menu.hide(); sc.begin(); this.input.lock(); this.lastFrame = performance.now();
      if (session.online) this.bg.start(this.background); this.installDebug(sc); if (document.hidden && !session.online) this.pause();
    } catch (e) {
      console.error('[match start]', e); sc?.dispose(); if (run !== this.run) return; this.state = 'menu'; this.menu.show('home'); toast('The match could not start. Please try again.', 8); if (session.online) this.net.leave();
    }
  }
  private closeScene() { this.scene?.dispose(); this.scene = null; this.bg.stop(); this.frozen = false; }

  // ------------------------------------------------------------------------------------ pause, end, leave
  private action(a: Action, down: boolean) {
    const s = this.scene; if (a === 'switch' && s && this.state === 'match') { s.switcher.key(down); return; }
    if (!down || !s || this.state !== 'match') return;
    switch (a) {
      case 'pause': if (this.input.active) this.pause(); else if (!s.ended) this.resume(); break;
      case 'perf': this.perf.toggle(); break;
      case 'camera': s.rig.toggle(s.session.me); this.settings.cam = s.rig.mode; this.settings.camSet = true; storeSettings(this.settings); if (s.training) s.training.switchedCam = true; break;
      case 'reset': s.training?.reset(); break;
      case 'shoot': case 'jump': s.rig.skip(); break;
      case 'chat1': case 'chat2': case 'chat3': case 'chat4': { const id = Number(a[4]) - 1; if (s.session.me < 0) break; this.hud.chat?.(s.session.me, id); if (s.session.online) this.net.send({ t: 'chat', id }); break; }
    }
  }
  private pause() {
    const s = this.scene; if (!s || this.state !== 'match' || !this.input.active || this.frozen) return;
    this.input.setActive(false); this.input.unlock(); s.setPaused(!s.session.online); this.menu.show('pause', { online: s.session.online, training: !!s.training });
  }
  resume() { const s = this.scene; if (!s || this.state !== 'match') return; this.menu.hide(); s.setPaused(false); this.pacer.reset(); this.input.setActive(true); this.input.lock(); }
  private matchOver(state: MatchState) { const s = this.scene; if (!s) return; this.input.setActive(false); this.input.unlock(); this.menu.show('end', { state, setup: s.session.setup, me: s.session.me, online: s.session.online }); }
  leaveMatch() { const online = this.scene?.session.online || this.net.status === 'match' || this.net.status === 'lost'; if (online) this.net.leave(); this.toMenu('home'); }
  private backToLobby() { if (this.net.lobby) this.toMenu('lobby'); else if (this.scene?.session.online) this.toMenu('home'); }
  private toMenu(screen: 'home' | 'lobby') { this.run++; this.closeScene(); this.input.unlock(); this.state = 'menu'; this.pacer.reset(); this.menu.show(screen); this.audio.music('menu'); void this.useStadium(this.stadiumWant); }

  // ------------------------------------------------------------------------------------ test hook (tools/shot.mjs), see docs/INTEGRATION.md
  private installDebug(sc: MatchScene) {
    const app = this, E = this.engine, l = sc.local; let n = 0;
    (window as unknown as { __dbg: unknown }).__dbg = {
      match: l?.match ?? sc.session, views: sc.views, engine: E, scene: sc, session: sc.session, rig: sc.rig, input: app.input, perf: app.perf, frame: sc.frame, fx: sc.fx, stadium: sc.stadium, THREE,
      get cam() { return E.camera; },
      setCam: (m: 'first' | 'third' | 'wide', instant = false) => { sc.rig.setMode(m, sc.session.me); if (instant) sc.rig.snap(); },
      setWide: (w: boolean, instant = false) => { sc.rig.setMode(w ? 'wide' : 'first', sc.session.me); if (instant) sc.rig.snap(); },
      look: (y: number, p: number) => { app.input.yaw = y; app.input.pitch = p; },
      /** advance n frames of dt without the live loop; only the last one is drawn (draw=false: none) */
      step: (k: number, dt = DT, draw = true) => { app.frozen = true; for (let i = 0; i < k; i++) sc.advance(dt); if (draw) sc.draw(dt); },
      live: () => { app.frozen = false; },
      setInput: (p: Partial<PlayerInput> | null) => { sc.override = p; if (p?.yaw !== undefined) app.input.yaw = p.yaw; if (p?.pitch !== undefined) app.input.pitch = p.pitch; },
      emit: (e: Partial<SimEvent> & { t: SimEvent['t'] }) => sc.emit({ key: `dbg:${n++}`, tick: sc.session.cur.tick, ...e } as SimEvent),
      teleport: (id: number, x: number, z: number, y = 0) => sc.teleport(id, x, z, y),
      ball: (x: number, y: number, z: number, vx = 0, vy = 0, vz = 0) => { if (l) for (const s of [l.prev, l.match.state]) { s.ball.p = [x, y, z]; s.ball.v = [vx, vy, vz]; s.ball.owner = -1; } },
      giveChi: (id: number) => { if (l) l.match.state.players[id].chi = 100; },
      setPhase: (p: Phase) => sc.setPhase(p),
    };
  }
}
function menuState(): MatchState { return new Net.LocalMatch({ seed: 1, duration: 60, difficulty: 0, stadium: 'dragon', slots: [...DEFAULT_LINEUP, ...AWAY_LINEUP].map(c => ({ char: c, name: '', bot: true })) }, -1, { noBots: true }).view; }
