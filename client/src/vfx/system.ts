/** Everything on the GPU side in one place; built once per engine and reused between matches (no recompiles). */
import * as THREE from 'three';
import { CHARS, type Vec3 } from '@ds/shared';
import type { IEngine, Quality } from '../contracts';
import { LIGHTS, U, loadAssets, clamp } from './core';
import { Chunks, Flakes, Pool } from './particles';
import { Ribbons } from './ribbons';
import { Decals, Waves } from './surfaces';
import { Cyclone, Dragon, Palms, Sheath } from './heroes';
import { Ball } from './ball';
import { Weather } from './weather';

export const C = {
  fire: new THREE.Color('#ff6a1a'), wind: new THREE.Color('#7fe8ff'), quake: new THREE.Color('#ffc24a'), water: new THREE.Color('#5a7dff'), comet: new THREE.Color('#c46bff'), palm: new THREE.Color('#6dffa8'), gold: new THREE.Color('#ffc65a'),
  white: new THREE.Color(1, 1, 1), spark: new THREE.Color('#ffb060'), dust: new THREE.Color(.42, .36, .28), dry: new THREE.Color(.50, .46, .38), smoke: new THREE.Color(.30, .29, .28), steam: new THREE.Color(.75, .78, .82), soil: new THREE.Color(.13, .085, .05), rock: new THREE.Color(.26, .23, .20), grass: new THREE.Color(.10, .24, .045), grass2: new THREE.Color(.16, .30, .06), mist: new THREE.Color(.62, .72, .78), pink: new THREE.Color(.95, .62, .70), aqua: new THREE.Color('#63c8ff'),
};
export const CHI = CHARS.map(c => new THREE.Color(c.color));
const SCALE: Record<Quality, number> = { low: .4, medium: .7, high: 1, ultra: 1.35 };

interface Lamp { l: THREE.PointLight; k: number; decay: number; pri: number }
export class System {
  group = new THREE.Group(); smoke: Pool; glow: Pool; flakes: Flakes; chunks: Chunks; rib: Ribbons; dec: Decals; wav: Waves; dragon: Dragon; palms: Palms; cyc: Cyclone; sheath: Sheath; ball: Ball; weather: Weather; lamps: Lamp[] = []; /** body overlays live as long as the GPU objects: nothing is rebuilt per match */ overlays: unknown = null; now = 0; q = 1; private meshes: THREE.Object3D[]; private sunT = 0; private sun: THREE.DirectionalLight | null = null; private hemi: THREE.HemisphereLight | null = null; private dist = 0; private tmp = new THREE.Color();
  constructor(public engine: IEngine, a: Awaited<ReturnType<typeof loadAssets>>) {
    this.smoke = new Pool(900, 10); this.glow = new Pool(3200, 25); this.flakes = new Flakes(2600); this.chunks = new Chunks(260, a.rock); this.rib = new Ribbons(26); this.dec = new Decals(110); this.wav = new Waves(56); this.dragon = new Dragon(a.dragon, C.fire); this.palms = new Palms(a.palm, C.palm, C.gold); this.cyc = new Cyclone(C.wind); this.sheath = new Sheath(); this.ball = new Ball(a); this.weather = new Weather(engine);
    this.meshes = [this.smoke.mesh, this.glow.mesh, this.flakes.mesh, this.chunks.mesh, this.rib.mesh, this.dec.mesh, this.wav.mesh, this.dragon.mesh, this.palms.mesh, this.cyc.mesh, this.sheath.mesh, this.ball.mesh, this.ball.ground, ...this.weather.meshes]; this.group.add(...this.meshes); this.group.name = 'vfx';
    for (let i = 0; i < LIGHTS; i++) { const l = new THREE.PointLight(0xffffff, 0, 14, 2); l.position.set(0, -50, 0); this.group.add(l); this.lamps.push({ l, k: 0, decay: 6, pri: 0 }); }
    this.quality(engine.quality);
  }
  quality(q: Quality) { this.q = SCALE[q]; for (const p of [this.smoke, this.glow, this.flakes, this.chunks]) p.scale = this.q; this.weather.scale = this.q; }
  /** slot 0 = ball, 1 = wind-up aura, 2 = bursts. The strongest request of a frame wins; decays by itself. */
  light(slot: number, x: number, y: number, z: number, c: THREE.Color, k: number, decay = 6) { const L = this.lamps[slot]; k *= .34; if (k < L.k) return; L.k = k; L.decay = decay; L.l.position.set(x, Math.max(y, .35), z); L.l.color.copy(c).lerp(C.white, .28); }
  distort(x: number, y: number, z: number, r: number, heat: number, bend = 0, swirl = 0) { const d = this.engine.fx.distort; if (d && this.dist < 4) { this.dist++; d.call(this.engine.fx, x, y, z, r, heat, bend, swirl); } }
  punch(p: Vec3, shake: number, blur = 0, chroma = 0, wave = 0) { const f = this.engine.fx; if (shake) f.shake(shake, p); if (blur) f.radialBlur(blur, .28); if (chroma) f.chroma(chroma, .3); if (wave) f.shockwave(p, wave); }
  private findSun() { this.sun = null; this.hemi = null; const look = (o: THREE.Object3D, d: number) => { for (const c of o.children) { if ((c as THREE.DirectionalLight).isDirectionalLight && c.visible && (!this.sun || (c as THREE.DirectionalLight).intensity > this.sun.intensity)) this.sun = c as THREE.DirectionalLight; else if ((c as THREE.HemisphereLight).isHemisphereLight) this.hemi = c as THREE.HemisphereLight; else if (d && c !== this.group && !(c as THREE.Mesh).isMesh) look(c, d - 1); } }; look(this.engine.scene, 2); }
  begin(simDt: number, camera: THREE.Camera) {
    this.now += simDt; U.uTime.value = this.now; this.dist = 0; const cam = camera as THREE.PerspectiveCamera, el = this.engine.renderer.domElement; U.uPx.value = 2 * Math.tan((cam.fov || 60) * Math.PI / 360) / Math.max(el.height, 1);
    if (--this.sunT <= 0) { this.sunT = 120; this.findSun(); }
    const s = this.sun; if (s) { U.uSun.value.copy(s.position).sub(s.target.position).normalize(); this.tmp.copy(s.color).multiplyScalar(s.intensity); U.uSunC.value.copy(this.tmp); }
    const sc = this.engine.scene, h = this.hemi, e = sc.environment ? (sc.environmentIntensity ?? 1) : 0; if (h) { U.uAmbT.value.copy(h.color).multiplyScalar(h.intensity * .3183); U.uAmbB.value.copy(h.groundColor).multiplyScalar(h.intensity * .3183); } else { U.uAmbT.value.setRGB(0, 0, 0); U.uAmbB.value.setRGB(0, 0, 0); }
    if (e > 0) { this.tmp.setRGB(.55, .62, .75).multiplyScalar(e * .55); U.uAmbT.value.add(this.tmp); this.tmp.setRGB(.24, .27, .22).multiplyScalar(e * .55); U.uAmbB.value.add(this.tmp); }
    // energy effects are authored for exposure 1; night stadiums raise the exposure, so scale back part of the way
    const ex = (this.engine as unknown as { look?: { exposure: number } }).look?.exposure || 1; U.uGain.value = clamp(1 / Math.sqrt(ex), .45, 1.6);
  }
  end(simDt: number, camera: THREE.Camera) {
    const t = this.now; this.smoke.tick(t); this.glow.tick(t); this.flakes.tick(t); this.chunks.tick(t); this.rib.tick(t); this.dec.tick(t); this.wav.tick(t); this.dragon.tick(simDt); this.palms.tick(simDt); this.cyc.tick(simDt); this.sheath.tick(simDt); this.weather.tick(simDt, camera);
    for (let i = 0; i < LIGHTS; i++) { const L = this.lamps[i]; L.l.intensity = L.k < .05 ? 0 : L.k; const p = U.uLP.value[i], c = U.uLC.value[i]; p.set(L.l.position.x, L.l.position.y, L.l.position.z, 0); c.set(L.l.color.r, L.l.color.g, L.l.color.b).multiplyScalar(L.l.intensity); L.k *= Math.exp(-L.decay * simDt); }
  }
  reset() { this.now = 0; for (const p of [this.smoke, this.glow, this.flakes, this.chunks]) { p.time = 0; p.reset(); } this.dec.time = this.wav.time = this.rib.time = 0; this.dec.reset(); this.wav.reset(); this.rib.reset(); this.dragon.stop(); this.palms.reset(); this.cyc.k = this.cyc.to = this.sheath.k = this.sheath.to = 0; for (const L of this.lamps) { L.k = 0; L.l.intensity = 0; } this.weather.set('clear'); }
  calls() { let n = 0; for (const m of this.meshes) if (m.visible) n++; return n; }
  /** draw everything once so that every program is linked and every texture is uploaded */
  all(on: boolean, keep: boolean[] = []) { return this.meshes.map((m, i) => { const v = m.visible; m.visible = on || !!keep[i]; return v; }); }
}
