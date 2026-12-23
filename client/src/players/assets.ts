/** OWNER: CHARS. Loads and caches clips, character meshes and textures (module level: shared by every match). */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { B, Rig, type RigData } from './rig';
const BASE = ((import.meta as unknown as { env?: { BASE_URL: string } }).env?.BASE_URL ?? '/') + 'assets/players/';

export interface Clip { name: string; n: number; fps: number; dur: number; loop: boolean; step: number; hit: number; q: Int16Array; r: Int16Array; ct: Uint8Array }
export const ANIM_BONES = 22;
export const clips: Record<string, Clip> = {}; export let animIdx = new Uint8Array(0); export const clipRef = { leg: 1, sole: 1 };
interface MeshHead { nv: number; lo: number[]; hi: number[]; pos: number[]; nrm?: number[]; uv?: number[]; si: number[]; sw: number[]; col?: number[]; ni: number; idx: number[]; groups?: number[][][] }
export interface Part { geo: THREE.BufferGeometry; groups: number[][][] }
export interface CharAsset { id: number; name: string; height: number; rig: Rig; low: number; skin: Part; kit: Part; hair: Part; shadow: THREE.BufferGeometry; tex: { skin: THREE.Texture; skinN: THREE.Texture; hair: THREE.Texture } }
export const chars: CharAsset[] = []; export const kitTex: Record<string, THREE.Texture> = {};

async function buf(f: string) { const r = await fetch(BASE + f); if (!r.ok) throw new Error(`players: ${f} ${r.status}`); return r.arrayBuffer(); }
export function parseClips(b: ArrayBuffer) {
  const n = new DataView(b).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))); const o0 = 8 + n; animIdx = Uint8Array.from(h.bones as string[], x => B[x]); clipRef.leg = h.leg; clipRef.sole = h.sole;
  for (const [name, c] of Object.entries<{ n: number; fps: number; at: number; loop?: boolean; step?: number; hit?: number }>(h.clips)) {
    const o = o0 + c.at, nb = ANIM_BONES; clips[name] = { name, n: c.n, fps: c.fps, dur: (c.loop ? c.n : c.n - 1) / c.fps, loop: !!c.loop, step: c.step ?? 0, hit: c.hit ?? -1, q: new Int16Array(b, o, c.n * nb * 4), r: new Int16Array(b, o + c.n * nb * 8, c.n * 3), ct: new Uint8Array(b, o + c.n * nb * 8 + c.n * 6, c.n) };
  }
}
function geometry(b: ArrayBuffer, o0: number, m: MeshHead) {
  const V = (r: number[], stride: number) => { const out = new Uint8Array(m.nv * stride); MeshoptDecoder.decodeVertexBuffer(out, m.nv, stride, new Uint8Array(b, o0 + r[0], r[1])); return out.buffer; };
  const g = new THREE.BufferGeometry(), p = new Uint16Array(V(m.pos, 8)), f = new Float32Array(m.nv * 3); for (let i = 0; i < m.nv; i++) for (let k = 0; k < 3; k++) f[i * 3 + k] = m.lo[k] + p[i * 4 + k] / 65535 * (m.hi[k] - m.lo[k]);
  g.setAttribute('position', new THREE.BufferAttribute(f, 3));
  if (m.nrm) g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(V(m.nrm, 4)), 4, true)); if (m.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(V(m.uv, 4)), 2, true)); if (m.col) g.setAttribute('aux', new THREE.BufferAttribute(new Uint8Array(V(m.col, 4)), 4, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(V(m.si, 4)), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(V(m.sw, 4)), 4, true));
  const ix = new Uint32Array(m.ni); MeshoptDecoder.decodeIndexBuffer(new Uint8Array(ix.buffer), m.ni, 4, new Uint8Array(b, o0 + m.idx[0], m.idx[1])); g.setIndex(new THREE.BufferAttribute(m.nv < 65536 ? new Uint16Array(ix) : ix, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .95, 0), 1.5); g.boundingBox = new THREE.Box3(new THREE.Vector3(-1.4, -.4, -1.4), new THREE.Vector3(1.4, 2.4, 1.4)); return g;
}
export function parseChar(b: ArrayBuffer): Omit<CharAsset, 'tex'> {
  const n = new DataView(b).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))) as RigData & { id: number; name: string; low: number; mesh: Record<string, MeshHead> }, o = 8 + n, part = (k: string): Part => ({ geo: geometry(b, o, h.mesh[k]), groups: h.mesh[k].groups! });
  return { id: h.id, name: h.name, height: h.height, low: h.low, rig: new Rig(h), skin: part('skin'), kit: part('kit'), hair: part('hair'), shadow: geometry(b, o, h.mesh.shadow) };
}
async function texture(f: string, srgb: boolean, aniso = 8) {
  const r = await fetch(BASE + f); if (!r.ok) throw new Error(`players: ${f} ${r.status}`); const bmp = await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const t = new THREE.Texture(bmp); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; return t;
}
let loading: Promise<void> | null = null;
export function loadAll(onProgress?: (k: number) => void): Promise<void> {
  if (loading) { void loading.then(() => onProgress?.(1)); return loading; }
  return loading = (async () => {
    let done = 0; const total = 2 + 6 * 4 + 5, tick = <T>(p: Promise<T>) => p.then(v => { onProgress?.(++done / total); return v; });
    await MeshoptDecoder.ready;
    await Promise.all([
      tick(buf('clips.bin').then(parseClips)), tick(Promise.resolve()),
      ...['home', 'away', 'gkh', 'gka'].map(k => tick(texture(`kit_${k}.webp`, true).then(t => { kitTex[k] = t; }))), tick(texture('kit_n.webp', false).then(t => { kitTex.n = t; })),
      ...[0, 1, 2, 3, 4, 5].map(async i => { const [m, skin, skinN, hair] = await Promise.all([tick(buf(`c${i}.bin`)), tick(texture(`c${i}_skin.webp`, true)), tick(texture(`c${i}_skin_n.webp`, false)), tick(texture(`c${i}_hair.webp`, true, 4))]); chars[i] = { ...parseChar(m), tex: { skin, skinN, hair } }; }),
    ]);
  })().catch(e => { loading = null; throw e; });
}
