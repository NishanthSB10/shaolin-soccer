/** Shared GPU state of all effects: uniforms, GLSL chunks, assets (cached at module level: a second match loads nothing). */
import * as THREE from 'three';

export const EMITTERS = 16, LIGHTS = 3;
export const U = {
  uTime: { value: 0 }, uPx: { value: 0.001 }, uSun: { value: new THREE.Vector3(.4, .8, .3) }, uSunC: { value: new THREE.Color(3, 3, 3) }, uAmbT: { value: new THREE.Color(.5, .6, .8) }, uAmbB: { value: new THREE.Color(.2, .25, .2) },
  uLP: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4(0, -99, 0, 0)) }, uLC: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3()) }, uEm: { value: Array.from({ length: EMITTERS }, () => new THREE.Vector4()) },
  /** emissive gain: keeps energy effects equally bright whatever the exposure of the stadium */ uGain: { value: 1 },
  tNoise: { value: null as THREE.Texture | null }, tSpr: { value: null as THREE.Texture | null }, tFireA: { value: null as THREE.Texture | null }, tFireB: { value: null as THREE.Texture | null }, tPuff: { value: null as THREE.Texture | null }, tFlame: { value: null as THREE.Texture | null }, tDec: { value: null as THREE.Texture | null }, tPalm: { value: null as THREE.Texture | null },
};
/** Program-cache friendly: every material gets the same shared uniform objects by reference. */
export const shared = (own: Record<string, THREE.IUniform> = {}) => ({ ...U, ...own });

export const COMMON = /* glsl */`
uniform float uTime, uPx, uGain; uniform vec3 uSun, uSunC, uAmbT, uAmbB; uniform vec4 uLP[${LIGHTS}]; uniform vec3 uLC[${LIGHTS}];
uniform sampler2D tNoise;
#define sat(x) clamp(x,0.,1.)
/* one hue -> saturated dark embers ... near-white core, h = heat 0..1 */
vec3 ramp(vec3 c, float h){ return pow(max(c, vec3(.004)), vec3(mix(2.0, .50, h*h*(3.-2.*h)))) * h * (.60 + 2.5*h*h); }
/* diffuse light from sky, sun and the pooled effect lights at a world point */
vec3 envLight(vec3 p, vec3 n){
  vec3 l = mix(uAmbB, uAmbT, n.y*.5+.5) + uSunC * max(dot(n,uSun),0.) * .3183;
  for(int i=0;i<${LIGHTS};i++){ vec3 d = uLP[i].xyz-p; float r2 = dot(d,d); l += uLC[i] * (max(dot(n, d*inversesqrt(r2+.01)),0.)*.7+.12) / (r2+.6) * .3183; }
  return l; }
`;
export const OUT = /* glsl */`
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
/** premultiplied: rgb already carries alpha; alpha 0 = additive */
export const PREMUL = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } as const;

export interface MeshData { geo: THREE.BufferGeometry }
export interface Assets { dragon: THREE.BufferGeometry; palm: THREE.BufferGeometry; rock: THREE.BufferGeometry; ballC: THREE.Texture; ballN: THREE.Texture; ballR: THREE.Texture }
const BASE = `${import.meta.env.BASE_URL}assets/vfx/`;
async function tex(name: string, o: { srgb?: boolean; repeat?: boolean; aniso?: number; max?: number } = {}) {
  const r = await fetch(`${BASE}${name}.avif`); if (!r.ok) throw new Error(`vfx asset ${name}: ${r.status}`);
  const opt: ImageBitmapOptions = { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }; let bmp = await createImageBitmap(await r.blob(), opt);
  if (o.max && bmp.width > o.max) { const k = o.max / bmp.width, b2 = await createImageBitmap(bmp, { resizeWidth: o.max, resizeHeight: Math.round(bmp.height * k), resizeQuality: 'high' }); bmp.close(); bmp = b2; }
  const t = new THREE.Texture(bmp as unknown as HTMLImageElement); t.flipY = false; t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = o.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = o.aniso ?? 1; t.needsUpdate = true; return t;
}
async function meshes() {
  const buf = await (await fetch(`${BASE}mesh.bin`)).arrayBuffer(), n = new DataView(buf).getUint32(0, true), hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Record<string, number[]>, o0 = 4 + n;
  return (k: string) => { const [nv, ni, a, b, c] = hdr[k], g = new THREE.BufferGeometry(), ib = new THREE.InterleavedBuffer(new Float32Array(buf, o0 + a, nv * 5), 5), nb = new THREE.InterleavedBuffer(new Int8Array(buf, o0 + b, nv * 4), 4);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0)); g.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 2, 3)); g.setAttribute('normal', new THREE.InterleavedBufferAttribute(nb, 3, 0, true)); g.setAttribute('part', new THREE.InterleavedBufferAttribute(nb, 1, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, o0 + c, ni), 1)); return g; };
}
let cache: Promise<Assets> | null = null;
export function loadAssets(low = false): Promise<Assets> {
  return cache ??= (async () => {
    const max = low ? 1024 : 0, [m, noise, spr, fa, fb, pf, fl, dec, palm, bc, bn, br] = await Promise.all([meshes(), tex('noise', { repeat: true }), tex('sprites'), tex('fire_a', { max }), tex('fire_b', { max }), tex('puff', { max }), tex('flame', { max }), tex('decals', { aniso: 4, max }), tex('palm'), tex('ball_c', { srgb: true, aniso: 8 }), tex('ball_n', { aniso: 8 }), tex('ball_r', { aniso: 4 })]);
    U.tNoise.value = noise; U.tSpr.value = spr; U.tFireA.value = fa; U.tFireB.value = fb; U.tPuff.value = pf; U.tFlame.value = fl; U.tDec.value = dec; U.tPalm.value = palm;
    return { dragon: m('dragon'), palm: m('palm'), rock: m('rock'), ballC: bc, ballN: bn, ballR: br };
  })().catch(e => { cache = null; throw e; });
}

/** Dynamic instance buffer written as a ring; uploads only what changed. No allocation after construction. */
export class Ring {
  data: Float32Array; buf: THREE.InstancedInterleavedBuffer; head = 0; until = -1; private r = [{ start: 0, count: 0 }, { start: 0, count: 0 }]; private from = 0; private n = 0;
  constructor(public cap: number, public stride: number, geo: THREE.InstancedBufferGeometry, names: [string, number][]) {
    this.data = new Float32Array(cap * stride); this.buf = new THREE.InstancedInterleavedBuffer(this.data, stride, 1); this.buf.setUsage(THREE.DynamicDrawUsage); let o = 0;
    for (const [nm, k] of names) { geo.setAttribute(nm, new THREE.InterleavedBufferAttribute(this.buf, k, o)); o += k; } geo.instanceCount = cap; this.clear();
  }
  clear() { this.data.fill(0); for (let i = 0; i < this.cap; i++) { this.data[i * this.stride + 3] = -1e6; this.data[i * this.stride + 7] = .001; } this.until = -1; this.from = this.head = 0; this.n = this.cap; }
  /** returns the float offset of the next slot */
  next(end: number) { const o = this.head * this.stride; if (++this.head === this.cap) this.head = 0; if (this.n < this.cap) this.n++; if (end > this.until) this.until = end; return o; }
  flush() {
    if (!this.n) return; const b = this.buf, S = this.stride, R = b.updateRanges as { start: number; count: number }[]; let a = this.from, n = this.n;
    if (R.length) { R.length = 0; a = 0; n = this.cap; }        // the last upload never happened (not drawn): send everything
    if (n >= this.cap) { this.r[0].start = 0; this.r[0].count = this.cap * S; R.push(this.r[0]); }
    else { const k = Math.min(n, this.cap - a); this.r[0].start = a * S; this.r[0].count = k * S; R.push(this.r[0]); if (n > k) { this.r[1].start = 0; this.r[1].count = (n - k) * S; R.push(this.r[1]); } }
    b.needsUpdate = true; this.from = this.head; this.n = 0;
  }
}
/** tiny deterministic-free RNG helpers */
export const rnd = Math.random, rr = (a: number, b: number) => a + (b - a) * Math.random(), sr = () => Math.random() * 2 - 1;
export const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x, mix = (a: number, b: number, k: number) => a + (b - a) * k, smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
