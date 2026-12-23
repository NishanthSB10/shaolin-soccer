/** OWNER: GAME. Placeholder loop: offline match, first person / wide camera. */
import * as THREE from 'three';
import { AWAY_LINEUP, BotBrain, BTN, CHARS, DEFAULT_LINEUP, DT, Match, type Frame, type MatchSetup, type PlayerInput } from '@ds/shared';
import { Engine } from '../render/Engine'; import { createStadium } from '../world'; import { Players } from '../players'; import { createVfx } from '../vfx'; import { createAudio } from '../audio'; import { createHud, createMenu } from '../ui';
import type { IApp, INet, Settings } from '../contracts';
export class App implements IApp {
  settings: Settings = { name: 'Player', quality: 'auto', cam: 'first', fov: 90, sens: 1, invertY: false, toggleSprint: false, headBob: .5, shake: 1, showFps: false, vol: { master: 1, sfx: 1, crowd: .8, music: .5 }, keys: {} };
  saveSettings() {} net = { status: 'off', lobby: null, pid: '', ping: 0, on: () => () => {}, onError: () => () => {}, async create() {}, async join() {}, leave() {}, send() {} } as INet;
  audio = createAudio(); engine: Engine; menu; hud; players = new Players(); private stop: (() => void) | null = null;
  constructor(canvas: HTMLCanvasElement, root: HTMLElement) { this.engine = new Engine(canvas); this.menu = createMenu(root, this); this.hud = createHud(root); }
  async training() {} leaveMatch() { this.stop?.(); this.menu.show('home'); } resume() {} async previewStadium() {} previewChar() {}
  async playOffline(o: Parameters<IApp['playOffline']>[0]) {
    this.menu.hide(); await this.players.load(); const me = o.team * 5 + o.slot, setup: MatchSetup = { seed: 1, duration: o.duration, difficulty: o.difficulty, stadium: o.stadium, slots: [...DEFAULT_LINEUP, ...AWAY_LINEUP].map((c, i) => ({ char: i === me ? o.char : c, name: i === me ? o.name : CHARS[c].name, bot: i !== me })) };
    const E = this.engine, st = createStadium(o.stadium, E), views = this.players.create(setup, E.scene, E.quality), fx = createVfx(E), match = new Match(setup), ai = new BotBrain(1, o.difficulty), keys = new Set<string>(), inputs: (PlayerInput | undefined)[] = [];
    let yaw = Math.PI / 2, pitch = 0, btn = 0, acc = 0, last = performance.now(), run = true, wide = false; const ids = setup.slots.flatMap((s, i) => s.bot ? [i] : []);
    onkeydown = e => { keys.add(e.code); if (e.code === 'KeyV') wide = !wide; }; onkeyup = e => keys.delete(e.code); E.canvas.onclick = () => E.canvas.requestPointerLock(); onmousemove = e => { if (document.pointerLockElement) { yaw -= e.movementX * .0022; pitch = Math.max(-1.4, Math.min(1.4, pitch - e.movementY * .0022)); } }; onmousedown = e => btn |= e.button ? BTN.PASS : BTN.SHOOT; onmouseup = () => btn = 0;
    const loop = (now: number, manual = false) => {
      if (!run || (paused && !manual)) return; if (!manual) requestAnimationFrame(n => loop(n)); const dt = Math.min(.1, (now - last) / 1000); last = now; acc += dt;
      while (acc >= DT) { acc -= DT; const k = (c: string) => keys.has(c) ? 1 : 0; ai.think(match.state, ids, inputs); inputs[me] = { seq: 0, mx: k('KeyD') - k('KeyA'), mz: k('KeyW') - k('KeyS'), yaw, pitch, btn: btn | (k('ShiftLeft') ? BTN.SPRINT : 0) | (k('Space') ? BTN.JUMP : 0), curl: 0 }; const f0 = { dt, simDt: dt, time: now / 1000, state: match.state, me }; for (const e of match.step(inputs)) { fx.onEvent(e, f0, views); st.onEvent(e, f0); this.hud.onEvent(e, f0); this.audio.onEvent(e, f0); } }
      const f: Frame = { dt, simDt: dt, time: now / 1000, state: match.state, me }; views.forEach((v, i) => { v.setFirstPerson(i === me && !wide); v.update(f); }); const c = E.camera;
      if (wide) { c.position.set(match.state.ball.p[0] * .7, 17, 34); c.lookAt(match.state.ball.p[0] * .8, 0, 0); } else { views[me].eye(c.position); c.rotation.set(pitch, yaw + Math.PI, 0, 'YXZ'); }
      st.update(f, c); fx.update(f, c, views); E.render(dt);
    };
    // test hook (tools/shot.mjs): freezes the live loop and advances n frames
    let paused = false; (window as any).__dbg = { match, views, engine: E, get cam() { return E.camera; }, setWide: (w: boolean) => { wide = w; }, look: (y: number, p: number) => { yaw = y; pitch = p; }, step: (n: number, dt = DT) => { paused = true; const r = E.render; for (let i = 0; i < n; i++) { if (i < n - 1) E.render = () => {}; else E.render = r; loop(last + dt * 1000, true); } E.render = r; } };
    requestAnimationFrame(n => loop(n)); this.stop = () => { run = false; views.forEach(v => v.dispose()); st.dispose(); fx.dispose(); };
  }
}
