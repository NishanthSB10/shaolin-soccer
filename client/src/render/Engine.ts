/** Renderer, HDR post pipeline, quality presets, dynamic resolution. OWNER: RENDER.
 *  scene (HDR, MSAA on high+) -> half-res AO (high+) -> bloom chain -> ONE uber pass (distortion, AgX, grade, grain) -> [FXAA on low/medium] -> canvas.
 *  Targets are allocated once at full size; dynamic resolution only changes the used viewport, so it never hitches. */
import * as THREE from 'three';
import type { IEngine, Look, Quality } from '../contracts';
import { AO, AO_BLUR, BLOOM_DOWN, BLOOM_UP, FS_VERT, FXAA, UBER } from './shaders';

interface Preset { msaa: number; ao: number; bloom: number; maxPx: number; fxaa: boolean; sharp: number; half: boolean; blurTaps: number; local: boolean }
const PRESETS: Record<Quality, Preset> = {
  low: { msaa: 0, ao: 0, bloom: 4, maxPx: 1.45e6, fxaa: true, sharp: 0, half: false, blurTaps: 4, local: false },
  medium: { msaa: 0, ao: 0, bloom: 5, maxPx: 2.1e6, fxaa: true, sharp: .25, half: false, blurTaps: 6, local: true },
  high: { msaa: 4, ao: 9, bloom: 6, maxPx: 3.7e6, fxaa: false, sharp: .3, half: true, blurTaps: 8, local: true },
  ultra: { msaa: 4, ao: 16, bloom: 6, maxPx: 8.4e6, fxaa: false, sharp: .3, half: true, blurTaps: 12, local: true },
};
const ORDER: Quality[] = ['low', 'medium', 'high', 'ultra'];
export const DEFAULT_LOOK: Look = { exposure: 1, bloom: .5, bloomThreshold: 1.6, saturation: 1.12, contrast: 1, tint: '#ffffff', vignette: .32, fogColor: '#0b1220', fogDensity: .0012, grain: .018 };
const LOOK_KEYS = ['exposure', 'bloom', 'bloomThreshold', 'saturation', 'contrast', 'vignette', 'fogDensity', 'grain'] as const;

const v3 = new THREE.Vector3(), v3b = new THREE.Vector3();
const mk = (frag: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, string | number> = {}, extra: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms: { uS: { value: new THREE.Vector2(1, 1) }, ...uniforms }, defines, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
const V2 = () => ({ value: new THREE.Vector2() });
interface RT { t: THREE.WebGLRenderTarget; w: number; h: number }

export class Engine implements IEngine {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(75, 1, .05, 2600); quality: Quality = 'high';
  shakeOffset = new THREE.Vector3(); shakeRot = new THREE.Euler();
  /** current resolution scale (dynamic resolution). Set dynRes=false to pin it. */
  scale = 1; dynRes = true;
  private auto = true; private cbs = new Set<(q: Quality) => void>(); private restoreCbs = new Set<() => void>();
  private w = 1; private h = 1; private rt!: THREE.WebGLRenderTarget; private ldr: THREE.WebGLRenderTarget | null = null; private aoRT: THREE.WebGLRenderTarget[] = []; private bloom: RT[] = [];
  private tri = new THREE.Mesh(new THREE.BufferGeometry()); private triScene = new THREE.Scene(); private triCam = new THREE.Camera();
  private mDown0 = mk(BLOOM_DOWN, { tMap: { value: null }, uTexel: V2(), uMax: V2(), uThr: { value: new THREE.Vector3(1.5, .5, 0) } }, { FIRST: 1 });
  private mDown = mk(BLOOM_DOWN, { tMap: { value: null }, uTexel: V2(), uMax: V2(), uThr: { value: new THREE.Vector3() } });
  private mUp = mk(BLOOM_UP, { tMap: { value: null }, uTexel: V2(), uMax: V2(), uK: { value: .85 } }, {}, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
  private mAO = mk(AO, { tDepth: { value: null }, uMax: V2(), uFull: V2(), uProj: { value: new THREE.Vector4() }, uRadius: { value: .55 } }, { TAPS: 9 });
  private mAOBlur = mk(AO_BLUR, { tMap: { value: null }, uTexel: V2(), uMax: V2() });
  private mFxaa = mk(FXAA, { tMap: { value: null }, uTexel: V2(), uMax: V2() });
  private uber!: THREE.ShaderMaterial; private uberFx!: THREE.ShaderMaterial;
  private look: Look = { ...DEFAULT_LOOK }; private goal: Look = { ...DEFAULT_LOOK }; private tint = new THREE.Color(1, 1, 1); private tintGoal = new THREE.Color(1, 1, 1); private fogGoal = new THREE.Color(DEFAULT_LOOK.fogColor); private lookSnap = true;
  private U = {
    uS: V2(), tMap: { value: null as THREE.Texture | null }, tBloom: { value: null as THREE.Texture | null }, tAO: { value: null as THREE.Texture | null }, uMax: V2(), uTexel: V2(), uBS: V2(), uBMax: V2(), uAS: V2(), uTime: { value: 0 }, uExposure: { value: 1 }, uBloom: { value: .5 }, uSat: { value: 1 }, uContrast: { value: 1 }, uVig: { value: .3 }, uGrain: { value: .02 }, uSharp: { value: .3 }, uAspect: { value: 1.7 }, uSlow: { value: 0 }, uTint: { value: this.tint }, uFlash: { value: new THREE.Vector4() },
    uWave: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uWaveA: { value: [0, 0, 0, 0] }, uBlur: V2(), uChroma: { value: 0 }, uDis: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uDisB: { value: [0, 1, 2, 3].map(() => new THREE.Vector2()) },
  };
  private time = 0; private trauma = 0; private flashC = new THREE.Color(); private flashA = 0; private flashD = 1; private rb = 0; private rbD = 1; private chr = 0; private chrD = 1; private spd = 0; private spdT = 0; private slo = 0; private sloT = 0;
  private waves = [0, 1, 2, 3].map(() => ({ p: new THREE.Vector3(), a: 0, t: 9 })); private wi = 0; private waveOn = false;
  private dis = new Float32Array(28); private disN = 0;
  private ms = 16; private jsMs = 0; private gpuMs = 0; private lastNow = 0; private calls = 0; private tris = 0; private refresh = 60; private samples = new Float32Array(40); private sN = 0; private bad = 0; private hold = 0;
  private tq: any = null; private queries: { q: WebGLQuery; busy: boolean }[] = []; private qi = 0; private qActive = false; private lost = false;
  private st = { fps: 60, ms: 16, calls: 0, tris: 0, quality: 'high' as Quality, js: 0, gpu: 0, scale: 1 };

  constructor(public canvas: HTMLCanvasElement) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    r.toneMapping = THREE.NoToneMapping; r.info.autoReset = false; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.setPixelRatio(1);
    this.scene.fog = new THREE.FogExp2(0x0b1220, .001); this.scene.background = new THREE.Color(0x05070b);
    this.tri.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); this.tri.frustumCulled = false; this.triScene.add(this.tri); this.triScene.matrixWorldAutoUpdate = false;
    this.initQueries();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.initQueries(); this.alloc(); this.restoreCbs.forEach(c => c()); });
    this.quality = this.probe(); this.alloc(); addEventListener('resize', () => this.resize());
  }

  /** first guess from the GPU name; the watchdog corrects it */
  private probe(): Quality {
    let n = ''; try { const gl = this.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); n = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).toLowerCase(); } catch { /* blocked */ }
    if (/swiftshader|llvmpipe|software|basic render/.test(n)) return 'low';
    if (/rtx\s*(30[789]|40[789]|50[6789])|rx\s*(6[89]|7[89]|90)\d\d/.test(n)) return 'ultra';
    if (/rtx|rx\s*[5679]\d{3}|gtx\s*(10[78]|16)|\(tm\) a\d{3}|arc\(tm\) [ab]\d{3}|apple m\d+ (pro|max|ultra)/.test(n)) return 'high';
    if (/intel|uhd|hd graphics|vega \d|radeon\(tm\) graphics|radeon graphics|adreno/.test(n)) return /iris|xe|arc|7[68]0m|8[89]0m/.test(n) ? 'medium' : 'low';
    return 'medium';
  }
  setQuality(q: Quality | 'auto') { this.auto = q === 'auto'; this.scale = 1; this.bad = 0; this.apply(q === 'auto' ? this.probe() : q); }
  private apply(n: Quality) { if (n !== this.quality) { this.quality = n; this.alloc(); } this.hold = 2; this.cbs.forEach(c => c(n)); }
  onQuality(cb: (q: Quality) => void) { this.cbs.add(cb); return () => { this.cbs.delete(cb); }; }
  /** after a lost WebGL context came back: re-render anything baked on the GPU (env maps, masks) */
  onRestore(cb: () => void) { this.restoreCbs.add(cb); return () => { this.restoreCbs.delete(cb); }; }
  setLook(l: Partial<Look>) { Object.assign(this.goal, l); this.tintGoal.set(this.goal.tint); this.fogGoal.set(this.goal.fogColor); }
  /** jump to the look instead of blending (scene switches behind a loading screen) */
  snapLook() { this.lookSnap = true; }

  fx: IEngine['fx'] = {
    shake: (a, at) => { let k = a; if (at) k *= Math.max(0, 1 - v3.set(at[0], at[1], at[2]).distanceTo(this.camera.position) / 45); this.trauma = Math.min(1, this.trauma + k); },
    flash: (c, a, s) => { this.flashC.set(c); this.flashA = Math.max(this.flashA, a); this.flashD = 1 / Math.max(.03, s); },
    radialBlur: (a, s) => { this.rb = Math.max(this.rb, a); this.rbD = 1 / Math.max(.03, s); },
    chroma: (a, s) => { this.chr = Math.max(this.chr, a); this.chrD = 1 / Math.max(.03, s); },
    shockwave: (at, a) => { const w = this.waves[this.wi = (this.wi + 1) & 3]; w.p.set(at[0], at[1], at[2]); w.a = a; w.t = 0; },
    speed: a => { this.spdT = a; }, slowmo: a => { this.sloT = a; },
    distort: (x, y, z, r, heat, bend, swirl) => { if (this.disN >= 4) return; const o = this.disN++ * 7, d = this.dis; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = r; d[o + 4] = heat; d[o + 5] = bend; d[o + 6] = swirl; },
  };

  resize() { this.alloc(); }
  private alloc() {
    const P = PRESETS[this.quality], dpr = Math.min(devicePixelRatio || 1, 2), cw = Math.max(1, innerWidth), ch = Math.max(1, innerHeight), k = Math.min(dpr, Math.sqrt(P.maxPx / (cw * ch)));
    const w = this.w = Math.max(8, Math.round(cw * k)), h = this.h = Math.max(8, Math.round(ch * k));
    this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false); this.camera.aspect = cw / ch; this.camera.updateProjectionMatrix();
    this.rt?.depthTexture?.dispose(); this.rt?.dispose(); this.ldr?.dispose(); this.ldr = null; this.aoRT.forEach(t => t.dispose()); this.aoRT = []; this.bloom.forEach(b => b.t.dispose()); this.bloom = [];
    const small: THREE.RenderTargetOptions = { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.rt = new THREE.WebGLRenderTarget(w, h, P.half ? { type: THREE.HalfFloatType, samples: P.msaa, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } : { ...small, depthBuffer: true, samples: P.msaa });
    this.rt.scissorTest = true;
    if (P.ao) { const d = this.rt.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); d.minFilter = d.magFilter = THREE.NearestFilter; for (let i = 0; i < 2; i++) this.aoRT.push(new THREE.WebGLRenderTarget(w >> 1, h >> 1, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false, generateMipmaps: false })); }
    for (let i = 0, a = w, b = h; i < P.bloom; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); this.bloom.push({ t: new THREE.WebGLRenderTarget(a, b, small), w: a, h: b }); }
    if (P.fxaa) this.ldr = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: false });
    if (P.ao && this.mAO.defines.TAPS !== P.ao) { this.mAO.defines.TAPS = P.ao; this.mAO.needsUpdate = true; }
    const def: Record<string, number> = { BLUR_TAPS: P.blurTaps }; if (P.ao) def.USE_AO = 1; if (P.sharp) def.SHARP = 1; const key = JSON.stringify(def) + P.local;
    if (key !== this.uberKey) { this.uberKey = key; this.uber?.dispose(); this.uberFx?.dispose(); this.uber = mk(UBER, {}, def); this.uberFx = mk(UBER, {}, { ...def, DIST: 1, ...(P.local ? { LOCAL: 1 } : {}) }); this.uber.uniforms = this.uberFx.uniforms = this.U; }
    this.U.uSharp.value = P.sharp;
  }
  private uberKey = '';

  private pass(m: THREE.ShaderMaterial, out: THREE.WebGLRenderTarget | null, vw: number, vh: number) {
    const r = this.renderer; if (out) out.viewport.set(0, 0, vw, vh); r.setRenderTarget(out); if (!out) r.setViewport(0, 0, vw, vh); this.tri.material = m; r.render(this.triScene, this.triCam);
  }

  /** Compile every program for the real render target, then draw once with culling off so textures and buffers are uploaded too. Call behind a loading screen.
   *  Hidden objects are drawn as well, unless object.userData.warm === false. */
  async warmup(onProgress?: (k: number) => void) {
    const r = this.renderer, off: THREE.Object3D[] = [], hid: THREE.Object3D[] = [];
    this.scene.traverse(o => { if (o.userData.warm === false || (o as THREE.Light).isLight) return; if (!o.visible) { o.visible = true; hid.push(o); } if (o.frustumCulled) { o.frustumCulled = false; off.push(o); } });
    r.setRenderTarget(this.rt); const p = r.compileAsync(this.scene, this.camera); onProgress?.(.2); await p; onProgress?.(.8);
    this.render(0); this.rb = Math.max(this.rb, .01); this.render(0); this.rb = 0;
    for (const o of off) o.frustumCulled = true; for (const o of hid) o.visible = false; this.sN = 0; this.hold = 1.5; onProgress?.(1);
  }

  render(dt: number) {
    if (this.lost) return; const t0 = performance.now(), r = this.renderer; if (this.lastNow) { const d = t0 - this.lastNow; if (d < 250) this.ms += (d - this.ms) * .06; this.watch(d); } this.lastNow = t0;
    this.time += dt; this.updateLook(dt); this.camera.updateMatrixWorld(); this.updateFx(dt);
    const s = this.scale, w = Math.max(8, Math.round(this.w * s)), h = Math.max(8, Math.round(this.h * s)), P = PRESETS[this.quality], U = this.U, rt = this.rt; r.info.reset(); this.beginQuery();
    rt.viewport.set(0, 0, w, h); rt.scissor.set(0, 0, w, h); r.setRenderTarget(rt); r.render(this.scene, this.camera);
    const sx = w / this.w, sy = h / this.h, mx = (w - .5) / this.w, my = (h - .5) / this.h;
    if (P.ao) {
      const aw = w >> 1, ah = h >> 1, a0 = this.aoRT[0], a1 = this.aoRT[1], u = this.mAO.uniforms, e = this.camera.projectionMatrix.elements; u.uS.value.set(sx, sy); u.uMax.value.set(mx, my); u.uFull.value.set(w, h); u.tDepth.value = rt.depthTexture; u.uProj.value.set(e[0], e[5], e[10], e[14]); this.pass(this.mAO, a0, aw, ah);
      const b = this.mAOBlur.uniforms, iw = 1 / a0.width, ih = 1 / a0.height; b.uS.value.set(aw * iw, ah * ih); b.uMax.value.set((aw - .5) * iw, (ah - .5) * ih); b.tMap.value = a0.texture; b.uTexel.value.set(iw, 0); this.pass(this.mAOBlur, a1, aw, ah); b.tMap.value = a1.texture; b.uTexel.value.set(0, ih); this.pass(this.mAOBlur, a0, aw, ah);
      U.tAO.value = a0.texture; U.uAS.value.set((aw - .5) * iw, (ah - .5) * ih);
    }
    const B = this.bloom, n = B.length; let pw = w, ph = h, src = rt;
    for (let i = 0; i < n; i++) {
      const m = i ? this.mDown : this.mDown0, u = m.uniforms, b = B[i]; b.w = Math.max(1, pw >> 1); b.h = Math.max(1, ph >> 1); u.tMap.value = src.texture; u.uS.value.set(pw / src.width, ph / src.height); u.uTexel.value.set(1 / src.width, 1 / src.height); u.uMax.value.set((pw - .5) / src.width, (ph - .5) / src.height);
      if (!i) u.uThr.value.set(this.look.bloomThreshold, this.look.bloomThreshold * .5, 0); this.pass(m, b.t, b.w, b.h); src = b.t; pw = b.w; ph = b.h;
    }
    r.autoClear = false; const mu = this.mUp.uniforms;
    for (let i = n - 1; i > 0; i--) { const a = B[i], b = B[i - 1], iw = 1 / a.t.width, ih = 1 / a.t.height; mu.tMap.value = a.t.texture; mu.uS.value.set(a.w * iw, a.h * ih); mu.uTexel.value.set(iw, ih); mu.uMax.value.set((a.w - .5) * iw, (a.h - .5) * ih); this.pass(this.mUp, b.t, b.w, b.h); }
    r.autoClear = true; const b0 = B[0], L = this.look;
    U.tMap.value = rt.texture; U.uS.value.set(sx, sy); U.uMax.value.set(mx, my); U.uTexel.value.set(1 / this.w, 1 / this.h); U.tBloom.value = b0.t.texture; U.uBS.value.set(b0.w / b0.t.width, b0.h / b0.t.height); U.uBMax.value.set((b0.w - .5) / b0.t.width, (b0.h - .5) / b0.t.height);
    U.uTime.value = this.time % 100; U.uExposure.value = L.exposure; U.uBloom.value = L.bloom / n; U.uSat.value = L.saturation; U.uContrast.value = L.contrast; U.uVig.value = L.vignette; U.uGrain.value = L.grain; U.uAspect.value = w / h;
    const m = this.rb > .004 || this.chr > .004 || this.spd > .02 || this.slo > .02 || this.waveOn || (this.disN > 0 && P.local) ? this.uberFx : this.uber; this.disN = 0;
    if (this.ldr) { this.pass(m, this.ldr, w, h); const u = this.mFxaa.uniforms; u.tMap.value = this.ldr.texture; u.uS.value.set(sx, sy); u.uMax.value.set(mx, my); u.uTexel.value.set(1 / this.w, 1 / this.h); this.pass(this.mFxaa, null, this.w, this.h); }
    else this.pass(m, null, this.w, this.h);
    this.endQuery(); this.calls = r.info.render.calls; this.tris = r.info.render.triangles; this.jsMs += (performance.now() - t0 - this.jsMs) * .1; this.updateShake(dt);
  }

  private updateLook(dt: number) {
    const k = this.lookSnap ? 1 : 1 - Math.exp(-dt * 2.2), a = this.look, g = this.goal; this.lookSnap = false;
    for (const key of LOOK_KEYS) a[key] += (g[key] - a[key]) * k;
    this.tint.lerp(this.tintGoal, k); const f = this.scene.fog as THREE.FogExp2 | null; if (f?.isFogExp2) { f.color.lerp(this.fogGoal, k); f.density = a.fogDensity; }
  }
  private updateFx(dt: number) {
    const U = this.U, cam = this.camera, P5 = cam.projectionMatrix.elements[5]; this.flashA = Math.max(0, this.flashA - dt * this.flashD); this.rb = Math.max(0, this.rb - dt * this.rbD * Math.max(.2, this.rb)); this.chr = Math.max(0, this.chr - dt * this.chrD * Math.max(.2, this.chr));
    const k = 1 - Math.exp(-dt * 7); this.spd += (this.spdT - this.spd) * k; this.slo += (this.sloT - this.slo) * k; if (this.slo < .003) this.slo = 0;
    U.uFlash.value.set(this.flashC.r, this.flashC.g, this.flashC.b, this.flashA); U.uBlur.value.set(this.rb, this.spd); U.uChroma.value = this.chr + this.slo * .35; U.uSlow.value = this.slo; this.waveOn = false;
    for (let i = 0; i < 4; i++) {
      const w = this.waves[i]; U.uWaveA.value[i] = 0; if (w.a <= 0) continue; w.t += dt; const q = w.t / .75; if (q >= 1) { w.a = 0; continue; }
      v3.copy(w.p).applyMatrix4(cam.matrixWorldInverse); const z = -v3.z; if (z < .4) continue; v3b.copy(v3).applyMatrix4(cam.projectionMatrix); const pr = (1 - Math.pow(1 - q, 2.2)) * (3 + 9 * w.a) * P5 * .5 / z;
      U.uWave.value[i].set(v3b.x * .5 + .5, v3b.y * .5 + .5, pr, Math.min(.22, pr * .28 + .015)); U.uWaveA.value[i] = w.a * (1 - q) * (1 - q) * Math.min(1, 14 / z); this.waveOn = true;
    }
    for (let i = 0; i < 4; i++) {
      const D = U.uDis.value[i]; D.z = 0; if (i >= this.disN) continue; const o = i * 7, d = this.dis; v3.set(d[o], d[o + 1], d[o + 2]).applyMatrix4(cam.matrixWorldInverse); const z = -v3.z; if (z < .25) continue;
      v3b.copy(v3).applyMatrix4(cam.projectionMatrix); D.set(v3b.x * .5 + .5, v3b.y * .5 + .5, Math.min(1.2, d[o + 3] * P5 * .5 / z), d[o + 4]); U.uDisB.value[i].set(d[o + 5], d[o + 6]);
    }
  }
  private updateShake(dt: number) {
    this.trauma = Math.max(0, this.trauma - dt * 1.7); const s = this.trauma * this.trauma, t = this.time * 24, n = (o: number) => Math.sin(t * 1.13 + o * 12.9) * .5 + Math.sin(t * 2.31 + o * 78.2) * .32 + Math.sin(t * 3.97 + o * 37.7) * .18;
    this.shakeOffset.set(n(1), n(2), n(3)).multiplyScalar(s * .16); this.shakeRot.set(n(4) * s * .05, n(5) * s * .05, n(6) * s * .07);
  }

  private initQueries() { this.queries = []; this.qActive = false; const gl = this.renderer.getContext() as WebGL2RenderingContext; this.tq = gl.getExtension('EXT_disjoint_timer_query_webgl2'); if (this.tq) for (let i = 0; i < 5; i++) this.queries.push({ q: gl.createQuery()!, busy: false }); }
  private beginQuery() {
    this.qActive = false; if (!this.tq) return; const gl = this.renderer.getContext() as WebGL2RenderingContext;
    for (const q of this.queries) if (q.busy && gl.getQueryParameter(q.q, gl.QUERY_RESULT_AVAILABLE)) { q.busy = false; if (!gl.getParameter(this.tq.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(q.q, gl.QUERY_RESULT) / 1e6; this.gpuMs += (ms - this.gpuMs) * (this.gpuMs ? .12 : 1); } }
    const q = this.queries[this.qi]; if (q && !q.busy) { gl.beginQuery(this.tq.TIME_ELAPSED_EXT, q.q); this.qActive = true; }
  }
  private endQuery() { if (!this.qActive) return; (this.renderer.getContext() as WebGL2RenderingContext).endQuery(this.tq.TIME_ELAPSED_EXT); this.queries[this.qi].busy = true; this.qi = (this.qi + 1) % this.queries.length; }

  /** dynamic resolution in small steps; a quality change only after seconds of evidence */
  private watch(d: number) {
    if (d > 250 || document.hidden) return; if (this.hold > 0) { this.hold -= d / 1000; return; }
    const S = this.samples; S[this.sN++] = d; if (this.sN < 40) return; this.sN = 0; S.sort(); const med = S[20], hz = 1000 / S[4]; if (hz > this.refresh * 1.05) this.refresh = Math.min(240, hz);
    if (!this.dynRes) return;
    const want = Math.min(16.4, Math.max(8.4, 1000 / this.refresh)), load = this.gpuMs ? this.gpuMs / (want * .86) : med / (want * 1.12), floor = load * want > 15 ? .55 : .74;   // keep it sharp while above 60 fps
    if (load > 1.03) this.scale = Math.max(floor, this.scale * Math.max(.9, 1 / Math.sqrt(load))); else if (load < .88 && this.scale < 1) this.scale = Math.min(1, this.scale * 1.03);
    if (!this.auto) return; const i = ORDER.indexOf(this.quality);
    if (this.scale <= .7 && (this.gpuMs || med) > 15.5) { if (++this.bad >= 4 && i > 0) { this.bad = 0; this.scale = .85; this.apply(ORDER[i - 1]); } } else this.bad = 0;
  }
  stats() { const s = this.st; s.fps = 1000 / this.ms; s.ms = this.ms; s.calls = this.calls; s.tris = this.tris; s.quality = this.quality; s.js = this.jsMs; s.gpu = this.gpuMs; s.scale = this.scale; return s; }
}
