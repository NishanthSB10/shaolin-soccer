/** One class, three data-driven stadiums: baked architecture + live pitch, goals, LED, crowd, sky, light. */
import * as THREE from 'three';
import type { Frame, SimEvent, StadiumId } from '@ds/shared';
import type { IEngine, IStadium, Quality } from '../contracts';
import { Barrier } from './barrier'; import { CONFIG, type StadiumConfig } from './config'; import { Goals } from './goals'; import { LED_X, LED_Z, ledMaterial, ledUniforms, loadLed } from './led'; import { ASSET, Turf } from './turf';

export class Stadium implements IStadium {
  group = new THREE.Group(); sun = new THREE.DirectionalLight(0xffffff, 3); ready: Promise<void>;
  private C: StadiumConfig; private turf: Turf; private goals: Goals; private barrier = new Barrier(); private led; private offs: (() => void)[] = []; private env: THREE.WebGLRenderTarget | null = null; private goalT = 0; private dead = false;
  constructor(public id: StadiumId, private E: IEngine) {
    const C = this.C = CONFIG[id]; this.led = ledUniforms(C.led); this.turf = new Turf(C.turf, this.led); this.goals = new Goals(C.netLight);
    this.setupLight(); this.group.add(this.turf.group, this.goals.group, this.barrier.mesh); E.scene.add(this.group); E.setLook(C.look); E.scene.background = new THREE.Color(C.look.fogColor);
    this.offs.push(E.onQuality(q => this.setQuality(q))); const R = (E as any).onRestore; if (R) this.offs.push(R.call(E, () => this.bakeEnv())); this.ready = this.load();
  }
  private setupLight() {
    const { sun, C } = this, s = sun.shadow, d = new THREE.Vector3(...C.sunDir).normalize(); sun.color.set(C.sunColor); sun.intensity = C.sunI; sun.position.copy(d).multiplyScalar(80); sun.castShadow = true; this.group.add(sun, sun.target);
    if (C.fill) { const f = new THREE.DirectionalLight(C.fill.color, C.fill.i); f.position.set(...C.fill.dir).multiplyScalar(60); this.group.add(f, f.target); }
    // fixed frustum fitted to the pitch: texels never move, so shadows never shimmer. Long map axis follows the pitch length.
    const cam = s.camera; cam.up.set(0, 0, d.z > 0 ? -1 : 1); if (Math.abs(d.x) > .5) cam.up.set(0, 1, 0); const m = new THREE.Matrix4().lookAt(d, new THREE.Vector3(), cam.up).invert(), v = new THREE.Vector3(), b = new THREE.Box3(); for (const x of [-36.6, 36.6]) for (const z of [-24.5, 24.5]) for (const y of [0, 3.2]) b.expandByPoint(v.set(x, y, z).applyMatrix4(m));
    cam.left = b.min.x; cam.right = b.max.x; cam.bottom = b.min.y; cam.top = b.max.y; cam.near = 20; cam.far = 140; cam.updateProjectionMatrix(); s.bias = -.0004; s.normalBias = .018; s.radius = C.sunSoft; this.shadowAspect = (cam.top - cam.bottom) / (cam.right - cam.left); this.shadowSize(this.E.quality);
  }
  private shadowAspect = 1;
  private shadowSize(q: Quality) { const n = { low: 1536, medium: 2048, high: 3072, ultra: 4096 }[q], a = this.shadowAspect; this.sun.shadow.mapSize.set(a > 1 ? Math.round(n / a) : n, a > 1 ? n : Math.round(n * a)); }
  private setQuality(q: Quality) { this.shadowSize(q); if (this.turf.mat) this.turf.setQuality(q); }
  private async load() {
    const [led] = await Promise.all([loadLed(ASSET + 'led.webp'), this.turf.load(this.E.quality)]); if (this.dead) return; this.led.uLed.value = led; this.buildBoards(); this.bakeEnv();
  }
  private buildBoards() {
    const P: number[] = [], U: number[] = [], I: number[] = [], box = new THREE.Group(); const strip = (a: [number, number], b: [number, number], s0: number) => { const o = P.length / 3, L = Math.hypot(b[0] - a[0], b[1] - a[1]); P.push(a[0], .04, a[1], b[0], .04, b[1], b[0], 1.02, b[1], a[0], 1.02, a[1]); U.push(s0, 0, s0 + L, 0, s0 + L, 1, s0, 1); I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    const X = LED_X, Z = LED_Z; strip([-X, -Z], [X, -Z], -X); strip([X, Z], [-X, Z], -X); strip([X, -Z], [X, Z], -Z + 50); strip([-X, Z], [-X, -Z], -Z + 50);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); const m = new THREE.Mesh(g, ledMaterial(this.led)); m.name = 'boards'; this.group.add(m);
    const dark = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: .6, metalness: .3 }); for (const z of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(X * 2 + .3, 1.06, .16), dark); b.position.set(0, .53, z * (Z + .09)); box.add(b); const c = new THREE.Mesh(new THREE.BoxGeometry(.16, 1.06, Z * 2 + .3), dark); c.position.set(z * (X + .09), .53, 0); box.add(c); } this.group.add(box);
  }
  private bakeEnv() {
    const R = this.E.renderer, S = this.E.scene, pm = new THREE.PMREMGenerator(R), fog = S.fog, hid: THREE.Object3D[] = []; S.fog = null; for (const o of S.children) if (o !== this.group && o.visible) { o.visible = false; hid.push(o); } this.goals.group.visible = false;
    const old = S.environment; S.environment = null; const auto = R.shadowMap.autoUpdate; const t = pm.fromScene(S, 0, .1, 2500, { size: 256, position: new THREE.Vector3(0, 2.2, 0) } as any); this.env?.dispose(); this.env = t; S.environment = t.texture; S.environmentIntensity = this.C.envI; void old; R.shadowMap.autoUpdate = auto; pm.dispose();
    S.fog = fog; hid.forEach(o => { o.visible = true; }); this.goals.group.visible = true;
  }
  update(f: Frame, camera: THREE.Camera) {
    this.led.uLedT.value = f.time % 9000; this.goalT = Math.max(0, this.goalT - f.dt); this.led.uLedGoal.value = Math.min(1, this.goalT * 2); if (this.turf.mat) this.turf.update(this.E.renderer, this.E.scene, f, camera); this.goals.update(f); this.barrier.update(f);
  }
  onEvent(e: SimEvent, f: Frame) { this.goals.onEvent(e); this.barrier.onEvent(e); if (e.t === 'goal') { this.goalT = 6; this.led.uLedCol.value.set(e.team ? 0x3aa0ff : 0xff5a1c); } void f; }
  setScore(_s: [number, number], _c: number, _n: [string, string]) {}
  menuCamera(t: number, cam: THREE.PerspectiveCamera) { const a = t * .05; cam.position.set(Math.cos(a) * 30, 7 + Math.sin(t * .07) * 3, Math.sin(a) * 22); cam.lookAt(0, 4, 0); }
  dispose() { this.dead = true; this.offs.forEach(o => o()); this.group.removeFromParent(); this.turf.dispose(); this.goals.dispose(); this.barrier.dispose(); this.led.uLed.value?.dispose(); if (this.env) { if (this.E.scene.environment === this.env.texture) this.E.scene.environment = null; this.env.dispose(); } this.sun.shadow.map?.dispose(); this.sun.dispose(); }
}
