/** Thousands of spectators in one instanced draw call: relit photo-style impostors with ten poses, blinking phone cameras, waves and goal celebrations. */
import * as THREE from 'three';
import type { Quality } from '../contracts';
import { ASSET, tex } from './turf';

export class Crowd {
  mesh!: THREE.Mesh; private geo!: THREE.InstancedBufferGeometry; private count = 0; private mat!: THREE.ShaderMaterial;
  U = { uC: { value: null as THREE.Texture | null }, uN: { value: null as THREE.Texture | null }, uT: { value: 0 }, uEx: { value: new THREE.Vector3(.25, .25, .25) } /* neutral, home, away excitement 0..1 */, uSad: { value: new THREE.Vector3() }, uWave: { value: -9 }, uLR: { value: 4 }, uGain: { value: 1 }, uFlash: { value: 0 }, uKey: { value: new THREE.Vector3(0, .8, .6) }, uHome: { value: new THREE.Color(.62, .03, .02) }, uAway: { value: new THREE.Color(.03, .12, .5) }, uPulse: { value: new THREE.Color(0, 0, 0) } };
  async load(seats: Int16Array, seatC: Uint8Array, LR: number) {
    const [c, n] = await Promise.all([tex(ASSET + 'crowd_c.webp', true, 4, false), tex(ASSET + 'crowd_n.webp', false, 4, false)]); this.U.uC.value = c; this.U.uN.value = n; this.U.uLR.value = LR; const N = this.count = seats.length / 3;
    // shuffle so that lower qualities can simply draw fewer
    const ord = new Uint32Array(N); let s = 9; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < N; i++) ord[i] = i; for (let i = N - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0, t = ord[i]; ord[i] = ord[j]; ord[j] = t; }
    ord.sort((a, b) => +(seatC[b * 4 + 3] >= 3) - +(seatC[a * 4 + 3] >= 3)); const P = new Float32Array(N * 3), C = new Uint8Array(N * 4), R = new Uint8Array(N * 4);
    ord.forEach((o, i) => { P[i * 3] = seats[o * 3] / 100; P[i * 3 + 1] = seats[o * 3 + 1] / 100; P[i * 3 + 2] = seats[o * 3 + 2] / 100; C.set(seatC.subarray(o * 4, o * 4 + 4), i * 4); for (let k = 0; k < 4; k++) R[i * 4 + k] = rnd() * 255; });
    const g = this.geo = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iP', new THREE.InstancedBufferAttribute(P, 3)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(C, 4)); g.setAttribute('iR', new THREE.InstancedBufferAttribute(R, 4, true));
    const m = this.mat = new THREE.ShaderMaterial({ name: 'crowd', fog: true, side: THREE.DoubleSide, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...this.U },
      vertexShader: /* glsl */`#include <common>
#include <fog_pars_vertex>
attribute vec3 iP; attribute vec4 iC,iR; uniform float uT,uWave,uLR,uFlash; uniform vec3 uEx,uSad,uHome,uAway; varying vec2 vU; varying vec3 vL,vShirt; varying vec2 vF; varying vec3 vRt; flat varying float vFl;
void main(){
  float zone=floor(iC.a+.5), ex=zone==1.?uEx.y:zone==2.?uEx.z:uEx.x, sad=zone==1.?uSad.y:zone==2.?uSad.z:uSad.x; float r=iR.x, r2=iR.y, tm=uT*(.75+.5*r)+r2*37.;
  float ang=atan(iP.z,iP.x); float wv=exp(-pow(mod(ang-uWave+PI,2.*PI)-PI,2.)*22.)*step(-8.,uWave); float e=clamp(max(ex*1.25-r2*.55,wv*1.4),0.,1.); float pose;
  float beat=fract(tm*1.6); 
  if(zone>=5.) pose=zone==5.?(fract(tm*.11)>.6?1.:9.):4.; else if(zone==4.) pose=e>.6?(beat>.5?6.:5.):(fract(tm*.05+r)>.5?0.:1.);
  else if(sad>r+.15) pose=8.; else if(e>.62) pose=beat<.34?5.:beat<.67?7.:6.; else if(e>.34) pose=fract(tm*2.6)>.5?2.:3.; else { float q=fract(tm*.055+r*3.); pose=q<.42?0.:q<.72?1.:q<.86?(fract(tm*2.3)>.5?2.:3.):q<.93?9.:4.; }
  if(zone==5.) pose=pose==9.?1.:pose;
  float jump=(pose==7.||pose==5.)?abs(sin(tm*5.2))*.16*e:0.; float sc=.92+.16*r2; float col=floor(iR.z*15.99);
  vec3 to=cameraPosition-iP; to.y=0.; vec3 toC=normalize(-vec3(iP.x,0.,iP.z)+vec3(0.,0.,1e-3)); vec3 f=normalize(mix(toC,normalize(to),.72)); vec3 rt=normalize(vec3(f.z,0.,-f.x)); float mir=r>.5?1.:-1.;
  float sway=sin(tm*2.+position.y)*.02*position.y*(1.+e*2.); vec3 p=iP+rt*(position.x*1.5*sc+sway)+vec3(0.,position.y*2.25*sc-.03+jump,0.);
  vU=vec2((col+.5+position.x*mir*.985)/16.,1.-((pose+1.-position.y*.99)*192.)/2048.); 
  vec3 pal[8]=vec3[8](vec3(.42,.41,.38),vec3(.035,.038,.045),vec3(.13,.05,.045),vec3(.05,.07,.12),vec3(.22,.17,.09),vec3(.07,.09,.07),vec3(.20,.21,.23),vec3(.10,.07,.05)); vec3 sh=pal[int(iR.w*7.99)]; float fan=zone==1.||zone==2.?.55:.16; if(fract(iR.w*37.+r)<fan) sh=(zone==2.||(zone!=1.&&r2>.55)?uAway:uHome*1.25)*(.6+.6*r); if(zone==5.) sh=vec3(.05,.05,.06); if(zone==6.) sh=vec3(.75,.55,.02); if(zone==4.) sh=vec3(.5,.5,.52); vShirt=sh;
  vL=iC.rgb/255.; vL=vL*vL*uLR; vRt=rt*mir; float fl=step(.9996-uFlash*.006,fract(sin(dot(vec2(floor(uT*9.),r*91.7+r2*13.),vec2(12.98,78.23)))*43758.5))*step(zone,2.5); vFl=fl; vF=vec2(position.x*1.5,position.y*2.25-1.25);
  vec4 mvPosition=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mvPosition;
#include <fog_vertex>
}`,
      fragmentShader: /* glsl */`#include <common>
#include <fog_pars_fragment>
uniform sampler2D uC,uN; uniform float uGain; uniform vec3 uKey,uPulse; varying vec2 vU; varying vec3 vL,vShirt; varying vec2 vF; varying vec3 vRt; flat varying float vFl;
void main(){ vec4 c=texture2D(uC,vU); vec2 dx=dFdx(vU*2048.),dy=dFdy(vU*2048.); float lod=.5*log2(max(dot(dx,dx),dot(dy,dy))+1e-6); float a=c.a*(1.+max(0.,lod)*.28); 
#ifdef A2C
 a=clamp((a-.45)/max(fwidth(a),1e-4)+.5,0.,1.); if(a<.02) discard;
#else
 if(a<.45) discard; a=1.;
#endif
 vec3 n=texture2D(uN,vU).rgb; vec3 alb=mix(c.rgb,c.rgb*vShirt*1.35,smoothstep(.3,.7,n.b)); vec3 N=normalize(vRt*(n.x*2.-1.)+vec3(0.,n.y*2.-1.,0.)+normalize(cross(vRt,vec3(0.,1.,0.)))*-.0+vec3(0.,.001,0.));
 float up=n.y*2.-1.; float li=.62+.55*max(up,0.)-.3*max(-up,0.)+.22*(n.x*2.-1.)*vRt.x; vec3 col=alb*(vL*uGain*li+uPulse); if(vFl>.5){ float d=length(vF); col+=vec3(1.,1.05,1.2)*(exp(-d*d*130.)*70.+exp(-d*d*14.)*1.6); }
 gl_FragColor=vec4(col,a);
#include <fog_fragment>
}` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.name = 'crowd'; g.instanceCount = N;
  }
  setQuality(q: Quality) { if (!this.geo) return; this.geo.instanceCount = Math.round(this.count * { low: .42, medium: .7, high: .94, ultra: .96 }[q]); const a = q === 'high' || q === 'ultra'; if (this.mat.alphaToCoverage !== a) { this.mat.alphaToCoverage = a; if (a) this.mat.defines.A2C = 1; else delete this.mat.defines.A2C; this.mat.needsUpdate = true; } }
  /** quick mood levels, all smoothed: goal(team), roar(k), wave() */
  private goal = new THREE.Vector3(.2, .2, .2); private boost = [0, 0, 0]; private sad = [0, 0, 0]; private wv = -9; private fl = 0;
  roar(k: number, team = -1) { for (let i = 0; i < 3; i++) if (team < 0 || i === 0 || i === team + 1) this.boost[i] = Math.max(this.boost[i], k * (i === 0 && team >= 0 ? .75 : 1)); this.fl = Math.max(this.fl, k * k); }
  scored(team: number) { this.boost[team + 1] = 1.6; this.boost[0] = Math.max(this.boost[0], 1.15); this.sad[2 - team] = 1.5; this.boost[2 - team] = 0; this.fl = 1; }
  wave() { this.wv = -Math.PI * 1.2; }
  update(t: number, dt: number, tension: number) {
    const U = this.U; U.uT.value = t % 1000; for (let i = 0; i < 3; i++) { this.boost[i] = Math.max(0, this.boost[i] - dt * .22); this.sad[i] = Math.max(0, this.sad[i] - dt * .2); } const k = 1 - Math.exp(-dt * 5), e = U.uEx.value; this.goal.set(tension + this.boost[0], tension + .12 + this.boost[1], tension + .12 + this.boost[2]); e.lerp(this.goal, k); e.clampScalar(0, 1); U.uSad.value.set(Math.min(1, this.sad[0]), Math.min(1, this.sad[1]), Math.min(1, this.sad[2]));
    if (this.wv > -9) { this.wv += dt * .9; if (this.wv > Math.PI * 1.3) this.wv = -9; } U.uWave.value = this.wv; this.fl = Math.max(0, this.fl - dt * .18); U.uFlash.value = Math.min(1, this.fl) + tension * .1;
  }
  dispose() { this.geo?.dispose(); this.mat?.dispose(); this.U.uC.value?.dispose(); this.U.uN.value?.dispose(); }
}
