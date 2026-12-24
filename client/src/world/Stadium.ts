/** One class, three data-driven stadiums: baked architecture + live pitch, goals, LED, crowd, sky, light. */
import * as THREE from 'three';
import type { Frame, SimEvent, StadiumId } from '@ds/shared';
import type { IEngine, IStadium, Quality } from '../contracts';
import { Arena, type ArenaMeta } from './arena'; import { Barrier } from './barrier'; import { CONFIG, type StadiumConfig } from './config'; import { Crowd } from './crowd'; import { Floods, makeFlags, makeSigns, makeTifo, makeWater, nightSky, panoSky, Screens } from './extras'; import { Goals } from './goals'; import { ledMaterial, LED_X, LED_Z, ledUniforms, loadLed } from './led'; import { ASSET, tex, Turf } from './turf';

const envHide = ['floodGlow', 'shafts', 'barrier', 'blades', 'flags'];
export class Stadium implements IStadium {
  group = new THREE.Group(); sun = new THREE.DirectionalLight(0xffffff, 3); ready: Promise<void>;
  private C: StadiumConfig; private turf: Turf; private goals: Goals; private barrier = new Barrier(); private led; private arena: Arena; private crowd = new Crowd(); private floods: Floods | null = null; private screens: Screens | null = null; private uT = { value: 0 }; private uGain = { value: 1 }; private meta: ArenaMeta | null = null;
  private offs: (() => void)[] = []; private env: THREE.WebGLRenderTarget | null = null; private goalT = 0; private dead = false; private texs: THREE.Texture[] = []; private loaded = false; private tension = .15; private pulse = 0; private pulseC = new THREE.Color(); private near = 0; private time = 0;
  constructor(public id: StadiumId, private E: IEngine) {
    const C = this.C = CONFIG[id]; this.led = ledUniforms(C.led); this.turf = new Turf(C.turf, this.led); this.goals = new Goals(C.netLight); this.arena = new Arena(this.led); this.uGain.value = C.arenaGain;
    this.setupLight(); this.group.add(this.turf.group, this.goals.group, this.barrier.mesh); E.scene.add(this.group); E.setLook(C.look); E.scene.background = new THREE.Color(C.look.fogColor);
    this.offs.push(E.onQuality(q => this.setQuality(q))); const R = (E as any).onRestore; if (R) this.offs.push(R.call(E, () => this.bakeEnv())); this.ready = this.load();
  }
  private setupLight() {
    const { sun, C } = this, s = sun.shadow, d = new THREE.Vector3(...C.sunDir).normalize(); sun.color.set(C.sunColor); sun.intensity = C.sunI; sun.position.copy(d).multiplyScalar(80); sun.castShadow = true; this.group.add(sun, sun.target);
    if (C.fill) { const f = new THREE.DirectionalLight(C.fill.color, C.fill.i); f.position.set(...C.fill.dir).multiplyScalar(60); this.group.add(f, f.target); }
    // fixed frustum fitted to the pitch: texels never move, so shadows never shimmer. Long map axis follows the pitch length.
    const cam = s.camera; cam.up.crossVectors(d, new THREE.Vector3(1, 0, 0)).normalize(); const m = new THREE.Matrix4().lookAt(d, new THREE.Vector3(), cam.up).invert(), v = new THREE.Vector3(), b = new THREE.Box3(); for (const x of [-36.6, 36.6]) for (const z of [-24.5, 24.5]) for (const y of [0, 3.2]) b.expandByPoint(v.set(x, y, z).applyMatrix4(m));
    cam.left = b.min.x; cam.right = b.max.x; cam.bottom = b.min.y; cam.top = b.max.y; cam.near = 20; cam.far = 140; cam.updateProjectionMatrix(); s.bias = -.0004; s.normalBias = .018; s.radius = C.sunSoft; this.shadowAspect = (cam.top - cam.bottom) / (cam.right - cam.left); this.shadowSize(this.E.quality);
  }
  private shadowAspect = 1;
  private shadowSize(q: Quality) { const n = { low: 1536, medium: 2048, high: 3072, ultra: 4096 }[q], a = this.shadowAspect; this.sun.shadow.mapSize.set(a > 1 ? Math.round(n / a) : n, a > 1 ? n : Math.round(n * a)); }
  private setQuality(q: Quality) { this.shadowSize(q); if (!this.loaded) return; this.turf.setQuality(q); this.crowd.setQuality(q); this.floods?.setHQ(q !== 'low'); }
  private async load() {
    const C = this.C, [led] = await Promise.all([loadLed(ASSET + 'led.webp'), this.turf.load(this.E.quality), this.arena.load(C.file)]); if (this.dead) { led.dispose(); return; } this.led.uLed.value = led; const d = this.arena.data, M = this.meta = d.H.meta, A = this.arena;
    A.U.uGain = this.uGain; A.U.uWinCol.value.set(C.winCol); A.U.uWetA.value = C.turf.wet; A.U.uKey.value.set(...C.sunDir).normalize(); if (d.seats && d.seatC) { await this.crowd.load(d.seats, d.seatC, d.H.LR); this.crowd.U.uHome.value.set(C.pal.a); this.crowd.U.uAway.value.set(C.pal.b); this.crowd.U.uGain.value = C.arenaGain; this.group.add(this.crowd.mesh); }
    this.group.add(A.group); if (M.banks?.length) { this.floods = new Floods(M.banks, C.floods.color, C.floods.glow, C.floods.shaft, C.floods.size, C.floods.len); this.group.add(this.floods.group); } if (M.screens?.length) { this.screens = new Screens(M.screens, C.screen, C.pal); this.group.add(this.screens.group); }
    if (M.sky) { const t = await tex(ASSET + M.sky.file, false, 1, false); t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; this.texs.push(t); this.group.add(panoSky(t, M.sky.range, M.sky.sun ? { dir: new THREE.Vector3(...M.sky.sun).normalize(), color: new THREE.Color(C.sunColor) } : null)); if (M.water) this.group.add(makeWater(M.water, t, M.sky.range, this.turf.noise!, this.uT)); } else this.group.add(nightSky(this.turf.noise!, this.uT));
    if (M.casters?.length) { const g = new THREE.BoxGeometry(1, 1, 1), I = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), M.casters.length), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), m = new THREE.Matrix4(); (M.casters as number[][]).forEach((c, i) => I.setMatrixAt(i, m.compose(new THREE.Vector3(c[0], c[1], c[2]), q.setFromAxisAngle(Y, c[6]), new THREE.Vector3(c[3], c[4], c[5])))); I.castShadow = true; I.frustumCulled = false; I.name = 'casters'; this.group.add(I); }   // coarse silhouettes: the architecture shades the pitch for a few hundred triangles
    if (M.signs?.length) { const t = await tex(ASSET + 'signs.webp', true, 8, false); this.texs.push(t); this.group.add(makeSigns(M.signs, t, this.uT)); }
    if (M.tifos?.length) { const t = await tex(ASSET + 'tifo.webp', true, 8, false); this.texs.push(t); for (const q of M.tifos) this.group.add(makeTifo(t, q, this.uT, this.uGain)); }
    if (d.seats && d.seatC) { const it: number[][] = [], n = d.seats.length / 3, mx = Math.min(64, 16 + n / 500); let s = 77; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let k = 0; k < 4000 && it.length < mx; k++) { const i = (r() * n) | 0, z = d.seatC[i * 4 + 3]; if (z !== 1 && z !== 2) continue; const l = (d.seatC[i * 4] ** 2 + d.seatC[i * 4 + 1] ** 2 + d.seatC[i * 4 + 2] ** 2) / 3 / 65025 * d.H.LR; it.push([d.seats[i * 3] / 100, d.seats[i * 3 + 1] / 100, d.seats[i * 3 + 2] / 100, l, z - 1, 1 + r() * 1.1, r() * 6.28]); } if (it.length) this.group.add(makeFlags(it, C.flags, { uT: this.uT, uEx: this.crowd.U.uEx, uGain: this.uGain })); }
    this.buildBoards(); this.loaded = true; this.setQuality(this.E.quality); this.bakeEnv();
  }
  private buildBoards() {
    const P: number[] = [], U: number[] = [], I: number[] = [], strip = (a: [number, number], b: [number, number], s0: number) => { const o = P.length / 3, L = Math.hypot(b[0] - a[0], b[1] - a[1]); P.push(a[0], .04, a[1], b[0], .04, b[1], b[0], 1.02, b[1], a[0], 1.02, a[1]); U.push(s0, 0, s0 + L, 0, s0 + L, 1, s0, 1); I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    const X = LED_X, Z = LED_Z; strip([-X, -Z], [X, -Z], -X); strip([X, Z], [-X, Z], -X); strip([X, -Z], [X, Z], -Z + 50); strip([-X, Z], [-X, -Z], -Z + 50);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); const m = new THREE.Mesh(g, ledMaterial(this.led)); m.name = 'boards'; this.group.add(m);
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: .5, metalness: .4 }), B = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), dark, 4), M4 = new THREE.Matrix4(), q = new THREE.Quaternion(); [-1, 1].forEach((s, i) => { B.setMatrixAt(i * 2, M4.compose(new THREE.Vector3(0, .53, s * (Z + .1)), q, new THREE.Vector3(X * 2 + .36, 1.07, .17))); B.setMatrixAt(i * 2 + 1, M4.compose(new THREE.Vector3(s * (X + .1), .53, 0), q, new THREE.Vector3(.17, 1.07, Z * 2 + .36))); }); this.group.add(B);
  }
  /** reflections and ambient light come from the stadium itself */
  private bakeEnv() {
    const R = this.E.renderer, S = this.E.scene, pm = new THREE.PMREMGenerator(R), fog = S.fog, hid: THREE.Object3D[] = [], hide = (o: THREE.Object3D) => { if (o.visible) { o.visible = false; hid.push(o); } }; S.fog = null; for (const o of S.children) if (o !== this.group) hide(o); hide(this.goals.group); this.group.traverse(o => { if (envHide.includes(o.name)) hide(o); });
    S.environment = null; this.arena.update(S, 0); const t = pm.fromScene(S, 0, .1, 2500, { size: 256, position: new THREE.Vector3(0, 2.2, 0) } as any); this.env?.dispose(); this.env = t; S.environment = t.texture; S.environmentIntensity = this.C.envI; pm.dispose(); S.fog = fog; hid.forEach(o => { o.visible = true; }); this.arena.update(S, 0);
  }
  update(f: Frame, camera: THREE.Camera) {
    this.time = f.time; this.uT.value = f.time % 5000; this.led.uLedT.value = f.time % 9000; this.goalT = Math.max(0, this.goalT - f.dt); this.led.uLedGoal.value = Math.min(1, this.goalT * 2); this.goals.update(f); this.barrier.update(f); if (!this.loaded) return;
    const b = f.state.ball, danger = Math.max(0, (Math.abs(b.p[0]) - 16) / 18) * .22 + (b.power !== 'none' ? .3 : 0) + b.heat * .12; this.near += ((f.state.phase === 'play' || f.state.phase === 'golden' ? danger : .1) - this.near) * Math.min(1, f.dt * 2); this.tension = .14 + this.near;
    this.pulse = Math.max(0, this.pulse - f.dt * .5); const p = this.pulse * (.6 + .4 * Math.sin(f.time * 14)); this.arena.U.uPulse.value.copy(this.pulseC).multiplyScalar(p); this.crowd.U.uPulse.value.copy(this.arena.U.uPulse.value);
    this.turf.update(this.E.renderer, this.E.scene, f, camera); this.arena.update(this.E.scene, f.time); this.crowd.update(f.time, f.dt, this.tension); this.floods?.update(f.time); this.screens?.update(f.time);
  }
  onEvent(e: SimEvent, f: Frame) {
    this.goals.onEvent(e); this.barrier.onEvent(e);
    if (e.t === 'goal') { this.goalT = 6; this.led.uLedCol.value.set(e.team ? this.C.pal.b : this.C.pal.a); this.pulseC.set(e.team ? this.C.pal.b : this.C.pal.a); this.pulse = 1.6; this.crowd.scored(e.team); this.screens?.goal(f.time, e.team); }
    else if (e.t === 'save') this.crowd.roar(.75, f.state.players[e.who]?.team ?? -1); else if (e.t === 'power') { this.crowd.roar(.85); this.pulse = Math.max(this.pulse, .35); this.pulseC.set(this.C.pal.accent); } else if (e.t === 'clash') { this.crowd.roar(1); this.pulse = Math.max(this.pulse, .5); this.pulseC.set(this.C.pal.accent); }
    else if (e.t === 'bounce' && e.on === 'post') this.crowd.roar(.7); else if (e.t === 'kick' && (e.kind === 'volley' || e.kind === 'bicycle')) this.crowd.roar(.55); else if (e.t === 'tackle' && e.heavy) this.crowd.roar(.4); else if (e.t === 'whistle' && e.kind === 'start') this.crowd.wave();
  }
  setScore(s: [number, number], c: number, n: [string, string]) { this.screens?.set(s, c, n, this.time); }
  menuCamera(t: number, cam: THREE.PerspectiveCamera) { const m = (this.meta?.menu ?? { r: [34, 22], y: 9, look: 7, sp: .045 }) as { r: number[]; y: number; look: number; sp: number }, a = t * m.sp + .6; cam.position.set(Math.cos(a) * m.r[0], m.y + Math.sin(t * .11) * 2.2, Math.sin(a) * m.r[1]); cam.lookAt(-Math.cos(a) * 14, m.look, -Math.sin(a) * 10); }
  dispose() { this.dead = true; this.offs.forEach(o => o()); this.group.removeFromParent(); this.turf.dispose(); this.goals.dispose(); this.barrier.dispose(); this.arena.dispose(); this.crowd.dispose(); this.screens?.dispose(); this.texs.forEach(t => t.dispose()); this.group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }); this.led.uLed.value?.dispose(); if (this.env) { if (this.E.scene.environment === this.env.texture) this.E.scene.environment = null; this.env.dispose(); } this.sun.shadow.map?.dispose(); this.sun.dispose(); }
}
