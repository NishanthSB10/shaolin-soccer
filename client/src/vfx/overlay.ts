/** Shells over the real, animated bodies: chi rim while a power builds, iron skin for Iron Stance, fading after-images for the dodge.
 *  They share the geometry and the skeleton of the player's own skinned meshes, so they always match the pose. */
import * as THREE from 'three';
import { CHARS, type Frame, type PlayerState } from '@ds/shared';
import type { IPlayerView } from '../contracts';
import { COMMON, OUT, PREMUL, shared, smooth } from './core';
import type { System } from './system';
const VS = COMMON + /* glsl */`
#include <common>
#include <skinning_pars_vertex>
uniform float uInfl; out vec3 vN; out vec3 vW; out vec3 vO;
void main(){
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vN=normalize(mat3(modelMatrix)*objectNormal); vec4 w=modelMatrix*vec4(transformed,1.); w.xyz+=vN*uInfl; vW=w.xyz; vO=position; gl_Position=projectionMatrix*viewMatrix*w; }`;
const FS = COMMON + /* glsl */`uniform vec3 uCol; uniform float uK,uMode; in vec3 vN; in vec3 vW; in vec3 vO;
void main(){ float dc=distance(cameraPosition,vW); vec3 v=(cameraPosition-vW)/dc, n=normalize(vN); if(dot(n,v)<0.) n=-n; float f=1.-sat(dot(n,v)); vec3 a=texture2D(tNoise,vec2(atan(vN.x,vN.z)*.32,vW.y*.55-uTime*.9)).rgb; float nr=smoothstep(.35,.9,dc); vec3 c; float al;
  if(uMode<.5){ float h=sat(f*f*1.15*(.45+a.r*1.1)+pow(a.b,4.)*.35*f)*uK; c=ramp(uCol,h)*uGain*1.3; al=h*.4*nr; gl_FragColor=vec4(c*nr,al); }
  else if(uMode<1.5){ vec3 r=reflect(-v,n); float hz=smoothstep(-.15,.25,r.y); vec3 sky=mix(uAmbB*.35,uAmbT*1.5,hz)*(.65+.6*smoothstep(.45,.5,sin(r.y*9.+r.x*3.)*.5+.5)); vec3 h=normalize(uSun+v); vec3 metal=mix(vec3(.60,.52,.40),vec3(.95,.90,.80),f*f); c=metal*(sky*1.5+uSunC*(pow(max(dot(n,h),0.),60.)*1.6+max(dot(n,uSun),0.)*.10)); for(int i=0;i<3;i++){ vec3 l=uLP[i].xyz-vW; c+=metal*uLC[i]*pow(max(dot(n,normalize(normalize(l)+v)),0.),24.)*.10/(dot(l,l)+.6); }
    c+=ramp(uCol,sat(f*f*.6))*uGain*.8; float sweep=smoothstep(.0,.25,uK*1.3-abs(vW.y-.9)*.2-a.r*.25); al=sweep*.90*nr; gl_FragColor=vec4(c*al,al); }
  else { float h=pow(f,1.4)*(.4+.9*a.r); al=uK*(.26+.7*h)*nr; c=(uCol*(.40+h*1.2))*uGain; gl_FragColor=vec4(c*al,al*.45); }
  ${OUT} }`;
const mk = () => new THREE.ShaderMaterial({ uniforms: shared({ uCol: { value: new THREE.Color() }, uK: { value: 0 }, uMode: { value: 0 }, uInfl: { value: .006 } }), vertexShader: VS, fragmentShader: FS, ...PREMUL, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
/** a pose that stays: the matrices of somebody's skeleton, copied. No Bone objects involved, so it works with any skeleton class. */
class Frozen extends THREE.Skeleton {
  constructor(src: THREE.Skeleton) { super([]); const t = src.boneTexture as THREE.DataTexture, d = t.image.data as Float32Array; this.boneMatrices = new Float32Array(d.length); this.boneTexture = new THREE.DataTexture(this.boneMatrices, t.image.width, t.image.height, THREE.RGBAFormat, THREE.FloatType); this.copy(src); }
  copy(src: THREE.Skeleton) { const d = (src.boneTexture as THREE.DataTexture).image.data as Float32Array; if (d.length !== this.boneMatrices!.length) return false; this.boneMatrices!.set(d); this.boneTexture!.needsUpdate = true; return true; }
  override update() {} override computeBoneTexture() { return this; }
}
const SPH = new THREE.Sphere(new THREE.Vector3(0, .95, 0), 3), BOX = new THREE.Box3(new THREE.Vector3(-3, -3, -3), new THREE.Vector3(3, 4, 3));
const PARTS = 2;                                            // skin and kit; hair and shadow casters are left alone
interface Shell { mat: THREE.ShaderMaterial; m: THREE.SkinnedMesh[]; src: THREE.SkinnedMesh[]; id: number; k: number; t: number; life: number; skel: Frozen | null }
const shell = (): Shell => ({ mat: mk(), m: [], src: [], id: -1, k: 0, t: 9, life: .34, skel: null });
/** Purely decorative: any surprise in a player model switches the overlays off instead of disturbing the match. */
export class Overlays {
  private iron = [shell(), shell()]; private ghosts = [shell(), shell(), shell(), shell()]; private bodies = new Map<IPlayerView, THREE.SkinnedMesh[]>(); private gold = new THREE.Color('#ffd27a'); private broken = false;
  private g = { id: -1, n: 0, t: 0, c: new THREE.Color() };
  constructor(private s: System) {}
  private fail(e: unknown) { if (!this.broken) console.warn('[vfx] body overlays off:', e); this.broken = true; try { this.reset(); } catch { /* nothing left to clean */ } }
  private parts(v: IPlayerView) {
    let l = this.bodies.get(v); if (l) return l; l = []; const out = l; v.root.traverse(o => { const m = o as THREE.SkinnedMesh; if (out.length < PARTS && m.isSkinnedMesh && m.receiveShadow && !Array.isArray(m.material) && (m.material as THREE.Material).colorWrite && m.skeleton?.boneTexture && m.geometry.attributes.skinIndex && m.geometry.attributes.normal) out.push(m); });
    this.bodies.set(v, l); return l;
  }
  private drop(h: Shell) { for (const m of h.m) m.removeFromParent(); h.m.length = h.src.length = 0; h.id = -1; }
  private wrap(h: Shell, v: IPlayerView, freeze: boolean) {
    this.drop(h); for (const src of this.parts(v)) {
      let sk = src.skeleton; if (freeze) { if (!h.skel || !h.skel.copy(sk)) { h.skel?.dispose(); h.skel = new Frozen(sk); } sk = h.skel; }
      const q = new THREE.SkinnedMesh(src.geometry, h.mat); q.bindMode = src.bindMode; q.boundingSphere = SPH; q.boundingBox = BOX; q.bind(sk, src.bindMatrix); q.frustumCulled = false; q.renderOrder = 18; q.matrixAutoUpdate = false; q.castShadow = q.receiveShadow = false; q.userData.warm = false;
      q.onBeforeRender = (r, sc, cam, g, m, gr) => { src.onBeforeRender(r, sc, cam, g, m, gr); };     // the player's own LOD choice (draw range)
      if (freeze) { src.updateWorldMatrix(true, false); q.matrix.copy(src.matrixWorld); this.s.group.add(q); } else src.add(q); h.m.push(q); h.src.push(src);
    }
  }
  private stamp(id: number, v: IPlayerView) { let h = this.ghosts[0]; for (const g of this.ghosts) if (g.t > h.t) h = g; this.wrap(h, v, true); h.id = id; h.t = 0; const u = h.mat.uniforms; (u.uCol.value as THREE.Color).copy(this.g.c); u.uMode.value = 2; u.uInfl.value = 0; }
  /** three after-images, a few frames apart */
  ghost(id: number, v: IPlayerView | undefined, c: THREE.Color, me: boolean) { if (this.broken || !v || me || this.s.q < .5) return; try { this.g.c.copy(c); this.g.id = id; this.g.n = 1; this.g.t = 0; this.stamp(id, v); } catch (e) { this.fail(e); } }
  update(f: Frame, V: IPlayerView[]) {
    if (this.broken) return; try {
      const dt = f.simDt, P = f.state.players, g = this.g; if (g.id >= 0) { g.t += dt; if (g.t > .09) { g.t = 0; if (V[g.id]) this.stamp(g.id, V[g.id]); if (++g.n >= 3) g.id = -1; } }
      for (const p of P) { if (p.act !== 'power' || p.actVar !== 1 || CHARS[p.char].power !== 'quake' || !V[p.id]) continue; let h: Shell | null = null; for (const q of this.iron) if (q.id === p.id) h = q; if (h) continue; for (const q of this.iron) if (q.id < 0) { h = q; break; } if (!h) continue; this.wrap(h, V[p.id], false); h.id = p.id; h.k = 0; const u = h.mat.uniforms; u.uMode.value = 1; u.uInfl.value = .004; (u.uCol.value as THREE.Color).copy(this.gold); }
      for (const h of this.iron) { if (h.id < 0) continue; const p = P[h.id], on = p && p.act === 'power' && p.actVar === 1; h.k += ((on ? 1 : 0) - h.k) * Math.min(1, dt * (on ? 9 : 7)); h.mat.uniforms.uK.value = h.k; for (let i = 0; i < h.m.length; i++) h.m[i].visible = h.src[i].visible; if (!on && h.k < .03) this.drop(h); }
      for (const h of this.ghosts) { if (h.id < 0) continue; h.t += dt; h.mat.uniforms.uK.value = (1 - smooth(0, h.life, h.t)) * .8; if (h.t > h.life) this.drop(h); }
    } catch (e) { this.fail(e); }
  }
  /** compile the skinned variant against a real body */
  warm(v: IPlayerView | undefined) { if (this.broken || !v) return; try { this.wrap(this.iron[0], v, false); this.iron[0].id = v.id; this.wrap(this.ghosts[0], v, true); this.ghosts[0].id = v.id; } catch (e) { this.fail(e); } }
  reset() { for (const h of this.iron) this.drop(h); for (const h of this.ghosts) { this.drop(h); h.t = 9; } this.bodies.clear(); this.g.id = -1; }
}
