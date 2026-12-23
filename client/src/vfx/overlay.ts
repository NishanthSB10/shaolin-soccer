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
  else { float h=pow(f,1.4)*(.4+.9*a.r); al=uK*(.10+.8*h)*nr; c=(uCol*(.35+h*1.3))*uGain; gl_FragColor=vec4(c*al,al*.45); }
  ${OUT} }`;
const mk = () => new THREE.ShaderMaterial({ uniforms: shared({ uCol: { value: new THREE.Color() }, uK: { value: 0 }, uMode: { value: 0 }, uInfl: { value: .006 } }), vertexShader: VS, fragmentShader: FS, ...PREMUL, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
const MAX = 3;                                              // meshes per body that get a shell (the largest ones)
interface Shell { mat: THREE.ShaderMaterial; m: THREE.Object3D[]; id: number; k: number; t: number; life: number; skel: THREE.Skeleton | null }
export class Overlays {
  private shells: Shell[] = []; private ghosts: Shell[] = []; private bodies = new Map<IPlayerView, THREE.Mesh[]>(); private col = CHARS.map(c => new THREE.Color(c.color)); private gold = new THREE.Color('#ffd27a');
  constructor(private s: System) { for (let i = 0; i < 3; i++) this.shells.push({ mat: mk(), m: [], id: -1, k: 0, t: 0, life: 0, skel: null }); for (let i = 0; i < 4; i++) this.ghosts.push({ mat: mk(), m: [], id: -1, k: 0, t: 9, life: .34, skel: null }); }
  private parts(v: IPlayerView) {
    let l = this.bodies.get(v); if (l) return l; const all: THREE.Mesh[] = []; v.root.traverse(o => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && m.visible && !Array.isArray(m.material) && !(m.material as THREE.Material).transparent) all.push(m); }); if (!all.length) v.root.traverse(o => { if ((o as THREE.Mesh).isMesh && o.visible) all.push(o as THREE.Mesh); });
    all.sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count); l = all.slice(0, MAX); this.bodies.set(v, l); return l;
  }
  private drop(h: Shell) { for (const m of h.m) m.removeFromParent(); h.m.length = 0; h.id = -1; if (h.skel) { h.skel.dispose(); h.skel = null; } }
  private wrap(h: Shell, v: IPlayerView, freeze: boolean) {
    this.drop(h); for (const src of this.parts(v)) { const sk = src as THREE.SkinnedMesh; let m: THREE.Mesh; if (sk.isSkinnedMesh) { const q = new THREE.SkinnedMesh(sk.geometry, h.mat); if (freeze) { const B = new THREE.Skeleton(sk.skeleton.bones, sk.skeleton.boneInverses); B.computeBoneTexture(); B.boneMatrices!.set(sk.skeleton.boneMatrices!.subarray(0, B.boneMatrices!.length)); B.boneTexture!.needsUpdate = true; B.update = () => {}; h.skel = B; q.bind(B, sk.bindMatrix); } else q.bind(sk.skeleton, sk.bindMatrix); q.bindMode = sk.bindMode; m = q; } else m = new THREE.Mesh(src.geometry, h.mat);
      if (sk.morphTargetInfluences) (m as THREE.Mesh).morphTargetInfluences = sk.morphTargetInfluences; m.frustumCulled = false; m.renderOrder = 18; m.matrixAutoUpdate = false; if (freeze) { src.updateWorldMatrix(true, false); m.matrix.copy(src.matrixWorld); this.s.group.add(m); } else { m.matrixAutoUpdate = false; m.matrix.identity(); src.add(m); } h.m.push(m); }
  }
  ghost(id: number, v: IPlayerView | undefined, c: THREE.Color, _p: PlayerState) { if (!v || this.s.q < .5) return; let h = this.ghosts[0]; for (const g of this.ghosts) if (g.t > h.t) h = g; this.wrap(h, v, true); h.id = id; h.t = 0; const u = h.mat.uniforms; (u.uCol.value as THREE.Color).copy(c); u.uMode.value = 2; u.uInfl.value = .0; this.trail = { id, v, c, n: 1, t: 0 }; }
  private trail: { id: number; v: IPlayerView; c: THREE.Color; n: number; t: number } | null = null;
  update(f: Frame, V: IPlayerView[]) {
    const dt = f.simDt, P = f.state.players; if (this.trail) { const t = this.trail; t.t += dt; if (t.t > .10 && t.n < 3) { const n = t.n; this.ghost(t.id, t.v, t.c, P[t.id]); this.trail.n = n + 1; this.trail.t = 0; } else if (t.n >= 3) this.trail = null; }
    for (const p of P) { const on = p.act === 'powerup' || p.act === 'power'; if (!on || !V[p.id]) continue; let h: Shell | null = null; for (const q of this.shells) if (q.id === p.id) h = q; if (!h) { for (const q of this.shells) if (q.id < 0) { h = q; break; } if (!h) continue; this.wrap(h, V[p.id], false); h.id = p.id; h.k = 0; const iron = p.actVar === 1 && CHARS[p.char].power === 'quake', u = h.mat.uniforms; u.uMode.value = iron ? 1 : 0; u.uInfl.value = iron ? .004 : .010; (u.uCol.value as THREE.Color).copy(iron ? this.gold : this.col[p.char]); } }
    for (const h of this.shells) { if (h.id < 0) continue; const p = P[h.id], on = p && (p.act === 'powerup' || p.act === 'power'); h.k += ((on ? 1 : 0) - h.k) * Math.min(1, dt * (on ? 9 : 7)); h.mat.uniforms.uK.value = h.k; if (!on && h.k < .03) this.drop(h); }
    for (const h of this.ghosts) { if (h.id < 0) continue; h.t += dt; h.mat.uniforms.uK.value = (1 - smooth(0, h.life, h.t)) * .8; if (h.t > h.life) this.drop(h); }
  }
  /** compile the skinned variants against a real body */
  warm(v: IPlayerView | undefined) { if (!v) return; this.wrap(this.shells[0], v, false); this.shells[0].id = v.id; }
  reset() { for (const h of this.shells) this.drop(h); for (const h of this.ghosts) { this.drop(h); h.t = 9; } this.bodies.clear(); this.trail = null; }
}
