/** OWNER: CHARS. One visible player: 3 skinned draws (skin, kit, hair) + 1 shadow-only draw, LOD by distance, first-person mode, chi glow, name and number. */
import * as THREE from 'three';
import { CHARS, TEAMS, type Frame, type SimEvent, type Team } from '@ds/shared';
import type { IPlayerView, Quality } from '../contracts';
import { chars, kitTex, type CharAsset, type Part } from './assets';
import { hairMaterial, kitMaterial, makeUniforms, numberTexture, shadowMaterial, skinMaterial } from './materials';
import { Motion } from './motion';
import { B, NB } from './rig';
/** Skeleton without Bone objects: Motion writes the matrices straight into the texture data */
export class FlatSkeleton extends THREE.Skeleton {
  constructor() { super([]); this.boneMatrices = new Float32Array(16 * 16 * 4); for (let i = 0; i < 64; i++) this.boneMatrices[i * 16] = this.boneMatrices[i * 16 + 5] = this.boneMatrices[i * 16 + 10] = this.boneMatrices[i * 16 + 15] = 1; const t = new THREE.DataTexture(this.boneMatrices, 16, 16, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; this.boneTexture = t; }
  override update() { this.boneTexture!.needsUpdate = true; }
  override computeBoneTexture() { return this; }
}
export const settings = { lod: [9, 26], hero: false };
export function setQuality(q: Quality) { settings.lod = q === 'low' ? [3.5, 13] : q === 'medium' ? [6, 19] : q === 'high' ? [10, 28] : [16, 42]; }
const S = new THREE.Vector3(), CP = new THREE.Vector3(), I4 = new THREE.Matrix4(), SPH = new THREE.Sphere(new THREE.Vector3(0, .95, 0), 1.7);
const BONE = { head: B.head, chest: B.chest, hips: B.hips, handL: B.handL, handR: B.handR, footL: B.footL, footR: B.footR };
let shMat: THREE.Material | null = null;
export class PlayerView implements IPlayerView {
  root = new THREE.Group(); motion: Motion; readonly char: CharAsset; private sk = new FlatSkeleton(); private u = makeUniforms(); private meshes: THREE.SkinnedMesh[] = []; private fp = false; private gk: boolean; private num: THREE.Texture; lodBias = 0; private chiCol: THREE.Color;
  constructor(public id: number, char: number, team: Team, gk: boolean, num: number, name: string) {
    const c = this.char = chars[char]; this.gk = gk; this.motion = new Motion(c, id, this.sk.boneMatrices as Float32Array); this.chiCol = new THREE.Color(CHARS[char].color); const T = TEAMS[team];
    this.num = this.u.uNum.value = gk ? numberTexture(num, name, '#ffffff', '#14141a') : numberTexture(num, name, team ? '#f6efe4' : T.secondary, team ? '#14141a' : '#0a3d30');
    this.add(c.skin, skinMaterial(c.tex.skin, c.tex.skinN, this.u), 0); this.add(c.kit, kitMaterial(kitTex[(gk ? 'gk' : '') + (gk ? (team ? 'a' : 'h') : team ? 'away' : 'home')], kitTex.n, this.u), 1); this.add(c.hair, hairMaterial(c.tex.hair, this.u), 2);
    const sh = this.mesh(c.shadow, shMat ??= shadowMaterial()); sh.castShadow = true; sh.receiveShadow = false; const all = c.shadow.index!.count; sh.onBeforeRender = () => c.shadow.setDrawRange(0, 0); sh.onBeforeShadow = () => c.shadow.setDrawRange(0, all); this.root.add(sh); this.meshes.push(sh);
    this.root.name = 'player' + id;
  }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material, sk = this.sk) { const o = new THREE.SkinnedMesh(g, m); o.bindMode = 'detached'; o.bind(sk, I4); o.boundingSphere = SPH; o.boundingBox = null as never; o.matrixAutoUpdate = false; return o; }
  private add(p: Part, m: THREE.Material, kind: 0 | 1 | 2) {
    const o = this.mesh(p.geo, m); o.receiveShadow = true; o.castShadow = false;
    o.onBeforeRender = (_r, _s, cam) => {
      if (this.fp) this.follow(o, cam);
      const d = S.setFromMatrixPosition(cam.matrixWorld).distanceTo(this.root.position) * ((cam as THREE.PerspectiveCamera).fov ? Math.tan((cam as THREE.PerspectiveCamera).fov * .00873) / .84 : 1), l = this.lodBias < 0 ? 0 : d < settings.lod[0] ? 0 : d < settings.lod[1] ? 1 : 2, g = p.groups[l]; let a = 0, b = g.length - 1;
      if (kind === 0) { if (this.fp) a = 1; if (this.gk) b = 1; } else if (kind === 1) { if (this.gk) a = 1; else b = 1; }
      p.geo.setDrawRange(g[a][0], g[b][0] + g[b][1] - g[a][0]);
    };
    this.root.add(o); this.meshes.push(o);
  }
  /** First person: the body belongs under the lens that is actually used. The controller gets last frame's camera offset, what changed since then is made up here (legs stay on the ground). */
  private follow(o: THREE.Mesh, cam: THREE.Camera) {
    this.eye(S); S.subVectors(CP.setFromMatrixPosition(cam.matrixWorld), S); if (S.lengthSq() > .5) return; const m = this.motion, s = Math.sin(m.body), c = Math.cos(m.body), n = this.camNow; n.set(S.x * c - S.z * s, S.y, S.x * s + S.z * c); const e = cam.matrixWorld.elements; this.camP = Math.asin(Math.max(-1, Math.min(1, -e[9])));
    const dx = n.x - m.cam[0], dy = n.y - m.cam[1], dz = n.z - m.cam[2]; o.matrixWorld.copy(this.root.matrixWorld); const w = o.matrixWorld.elements; w[12] += dx * c + dz * s; w[13] += dy; w[14] += dz * c - dx * s;
  }
  private camNow = new THREE.Vector3(); private camP = 0;
  update(f: Frame) {
    const p = f.state.players[this.id]; if (!p) return; const m = this.motion; m.fp = this.fp; if (this.fp) { m.cam[0] = this.camNow.x; m.cam[1] = this.camNow.y; m.cam[2] = this.camNow.z; m.camPitch = this.camP; } else { m.cam.fill(0); this.camNow.set(0, 0, 0); m.camPitch = p.pitch; } m.update(p, f); this.root.position.set(m.px, m.py, m.pz); this.root.rotation.y = m.body;
    const u = this.u, X = m.X; u.uNear.value = !this.fp ? 0 : X[B.neck * 3 + 1] - X[1] > .3 ? 2 : 1; u.uChi.value.set(this.chiCol.r, this.chiCol.g, this.chiCol.b, m.chi * (1.1 + .35 * Math.sin(m.time * 21)) * (this.fp ? .35 : 1)); u.uWob.value.set(m.wobX, m.wobY, m.wobZ, 0); u.uWob2.value.set(m.time * 17, m.flap, m.flap * .5, m.flap);
  }
  onEvent(e: SimEvent) { this.motion.onEvent(e); }
  setFirstPerson(on: boolean) { if (on === this.fp) return; this.fp = on; this.meshes[2].visible = !on; }
  private out(o: THREE.Vector3, x: number, y: number, z: number) { const m = this.motion, s = Math.sin(m.body), c = Math.cos(m.body); return o.set(m.px + x * c + z * s, m.py + y, m.pz - x * s + z * c); }
  eye(o: THREE.Vector3) { const e = this.motion.eye; return this.out(o, e[0], e[1], e[2]); }
  bone(n: keyof typeof BONE, o: THREE.Vector3) { const i = BONE[n] * 3, X = this.motion.X; return this.out(o, X[i], X[i + 1] + (n === 'head' ? .1 : 0), X[i + 2]); }
  /** Extra skinned copy of the body (skin + kit, 2 draws, ~7k triangles) that follows this player: auras, iron stance, outlines. It is added to `root`; toggle `.visible`.
   *  Built-in materials work as they are; a ShaderMaterial needs three's skinning chunks. Inflate along `normal` before skinning. */
  shell(material: THREE.Material) { const g = this.copy(material, this.sk); this.root.add(g); return g; }
  /** Snapshot of the current pose in world space (after-images, statues). Add it to the scene yourself. Pass an earlier result of the same player as `reuse` to refresh it without allocating. */
  freeze(material: THREE.Material, reuse?: THREE.Object3D) {
    const g = reuse ?? this.copy(material, new FlatSkeleton()), sk = (g.children[0] as THREE.SkinnedMesh).skeleton as FlatSkeleton; sk.boneMatrices!.set(this.sk.boneMatrices as Float32Array); g.position.copy(this.root.position); g.quaternion.copy(this.root.quaternion); g.updateMatrixWorld(true);
    if (!reuse) g.userData.dispose = () => { g.removeFromParent(); sk.boneTexture?.dispose(); }; return g;
  }
  private copy(material: THREE.Material, sk: FlatSkeleton) {
    const g = new THREE.Group(); for (const p of [this.char.skin, this.char.kit]) { const o = this.mesh(p.geo, material, sk), kit = p === this.char.kit, q = p.groups[1], a = kit && this.gk ? 1 : 0, b = kit !== this.gk ? 1 : 2; o.onBeforeRender = () => { const s = !kit && this.fp && sk === this.sk ? 1 : a; p.geo.setDrawRange(q[s][0], q[b][0] + q[b][1] - q[s][0]); }; g.add(o); } return g;
  }
  dispose() { this.root.removeFromParent(); for (const m of this.meshes.slice(0, 3)) (m.material as THREE.Material).dispose(); this.num.dispose(); this.sk.boneTexture?.dispose(); void NB; }
}
