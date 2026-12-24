/** Pitch: PBR turf with mowing stripes, analytic lines, wear, wetness, LED reflections; instanced blades near the camera; multi-flood soft shadow mask. */
import * as THREE from 'three';
import { HALF_L, HALF_W, BOX_L, BOX_HALF_W, GOAL_HALF_W, type Frame } from '@ds/shared';
import type { Quality } from '../contracts';
import { LED_GLSL, type LedUniforms } from './led';

export const PITCH_X = 42, PITCH_Z = 28;
export interface TurfConfig { pattern: 0 | 1 | 2; tint: string; wet: number; wear: number; floods: [number, number][]; floodShadow: number }

const F = (n: number) => n.toFixed(4);
/** shared by the ground (fragment) and the blades (vertex) so both always agree in colour */
const TURF_GLSL = /* glsl */`
uniform sampler2D uNoise; uniform vec3 uTurfTint; uniform float uWear;
float dsStripe(vec2 p){
#if PATTERN==0
  return clamp(sin(p.x*${F(Math.PI / 4.25)})*9.,-1.,1.);
#elif PATTERN==1
  vec2 q=vec2(p.x+p.y,p.x-p.y)*.7071; return clamp(sin(q.x*${F(Math.PI / 5)})*9.,-1.,1.)*.6+clamp(sin(q.y*${F(Math.PI / 5)})*9.,-1.,1.)*.4;
#else
  return clamp(sin(p.x*${F(Math.PI / 4.25)})*9.,-1.,1.)*.62+clamp(sin(p.y*${F(Math.PI / 4.4)})*9.,-1.,1.)*.38;
#endif
}
float dsWear(vec2 p,vec3 n){
  vec2 q=vec2(${F(HALF_L)}-abs(p.x),p.y); float g=exp(-dot(q*vec2(.42,.33),q*vec2(.42,.33)))*1.05; vec2 k=vec2(q.x-7.5,q.y); g+=exp(-dot(k,k)*1.1)*.42; g+=exp(-dot(p,p)*.28)*.4;
  float side=smoothstep(1.6,.0,abs(abs(p.y)-${F(HALF_W + 1.5)}))*.16; return clamp((g+side)*uWear*(.35+1.3*n.g)+smoothstep(.72,.95,n.r)*.12*uWear,0.,1.);
}
vec3 dsMacro(vec2 p,out float wear,out float str){ vec3 a=texture2D(uNoise,p*.0237).rgb,b=texture2D(uNoise,p*.0931+.37).rgb; wear=dsWear(p,b); str=dsStripe(p); vec3 c=mix(vec3(.66,.83,.86),vec3(.93,.96,.90),smoothstep(.2,.8,a.r))*(.78+.40*b.g); return c*uTurfTint; }
float dsLine(vec2 p){                                    // signed distance to the painted area, metres
  vec2 q=abs(p); float w=.05; vec2 o=q-vec2(${F(HALF_L - .05)},${F(HALF_W - .05)}); float d=abs(max(o.x,o.y))-w; if(max(o.x,o.y)>w) return d;
  d=min(d,q.x-w); float r=length(p); d=min(d,abs(r-6.)-w); d=min(d,r-.13);
  vec2 b=vec2(q.x-${F(HALF_L - BOX_L)},q.y-${F(BOX_HALF_W)}); d=min(d,max(abs(b.x)-w,b.y-w)); d=min(d,max(abs(b.y)-w,-b.x-w));
  vec2 s=vec2(q.x-${F(HALF_L - 7.5)},p.y); float l=length(s); d=min(d,l-.11); d=min(d,max(abs(l-5.)-w,b.x)); d=min(d,abs(length(q-vec2(${F(HALF_L)},${F(HALF_W)}))-.9)-w);
  return d;
}`;

const loader = new THREE.TextureLoader();
export const tex = (url: string, srgb: boolean, aniso = 8, repeat = true) => new Promise<THREE.Texture>((ok, bad) => loader.load(url, t => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.minFilter = THREE.LinearMipmapLinearFilter; ok(t); }, undefined, bad));
export const ASSET = 'assets/world/';

export class Turf {
  group = new THREE.Group(); mat!: THREE.MeshStandardMaterial; mesh!: THREE.Mesh;
  private U: Record<string, THREE.IUniform>; private maskRT = new THREE.WebGLRenderTarget(608, 408, { type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: false });
  private maskScene = new THREE.Scene(); private maskCam = new THREE.OrthographicCamera(-PITCH_X, PITCH_X, PITCH_Z, -PITCH_Z, -1, 1); private maskMesh!: THREE.InstancedMesh; private blobA!: THREE.InstancedBufferAttribute; private blobB!: THREE.InstancedBufferAttribute;
  private lods: { mesh: THREE.Mesh; geo: THREE.InstancedBufferGeometry; attr: THREE.InstancedBufferAttribute; r: number; max: number }[] = []; private bladeMat!: THREE.ShaderMaterial; private blades = false; private r1 = 9; private r0 = 3.6;
  constructor(private cfg: TurfConfig, private led: LedUniforms) {
    this.U = { uNoise: { value: null }, uGC: { value: null }, uGN: { value: null }, uTurfTint: { value: new THREE.Color(cfg.tint) }, uWear: { value: cfg.wear }, uWet: { value: cfg.wet }, uMask: { value: this.maskRT.texture }, uT: { value: 0 }, uCamP: { value: new THREE.Vector3() }, uR0: { value: 3.6 }, uR1: { value: 9 }, uEnv: { value: null }, uEnvI: { value: 1 } };
  }
  get noise(): THREE.Texture | null { return this.U.uNoise.value; }
  async load(q: Quality) {
    const [c, n, z] = await Promise.all([tex(ASSET + 'grass_c.webp', true), tex(ASSET + 'grass_n.jpg', false), tex(ASSET + 'noise.webp', false)]); this.U.uGC.value = c; this.U.uGN.value = n; this.U.uNoise.value = z;
    this.build(); this.setQuality(q);
  }
  private build() {
    const U = this.U, m = this.mat = new THREE.MeshStandardMaterial({ roughness: .8, metalness: 0 }); m.defines = { ...m.defines, PATTERN: this.cfg.pattern };
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, U, this.led);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vW; uniform sampler2D uGC,uGN,uMask; uniform float uWet,uT; ${TURF_GLSL} ${LED_GLSL}
float dsRough; vec3 dsN; float dsMaskV; float dsDist;
float dsHash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 dsRipple(vec2 p,float t){ vec2 g=vec2(0.); for(int i=0;i<2;i++){ vec2 q=p*(1.7+float(i)*1.1)+float(i)*7.3; vec2 c=floor(q),f=fract(q)-.5; float h=dsHash(c+float(i)*13.); float a=fract(t*(.8+.4*h)+h*9.); vec2 o=(vec2(dsHash(c+3.),dsHash(c+5.))-.5)*.5; vec2 d=f-o; float l=length(d); float w=sin((l-a*.42)*70.)*exp(-abs(l-a*.42)*28.)*(1.-a); g+=d/(l+1e-4)*w; } return g; }`)
        .replace('#include <map_fragment>', `
vec2 P=vW.xz; vec3 toC=cameraPosition-vW; dsDist=length(toC); vec3 Vd=toC/dsDist; float wear,str; vec3 macro=dsMacro(P,wear,str);
vec4 gc=texture2D(uGC,P*.8333); vec3 gn=texture2D(uGN,P*.8333).rgb;
#ifdef TURF_HQ
{ vec2 P2=vec2(P.x*.829-P.y*.559,P.x*.559+P.y*.829)*.731+.41; vec4 g2=texture2D(uGC,P2); vec3 n2=texture2D(uGN,P2).rgb; vec2 nr=n2.xy*2.-1.; n2.xy=vec2(nr.x*.829+nr.y*.559,-nr.x*.559+nr.y*.829)*.5+.5; float k=texture2D(uNoise,P*.31).g; k=smoothstep(.42,.58,k+(g2.a-gc.a)*.25); gc=mix(gc,g2,k); gn=mix(gn,n2,k); }
#endif
float far=clamp(dsDist/28.,0.,1.), graz=1.-abs(Vd.y);
vec2 vh=normalize(Vd.xz+1e-5);
#if PATTERN==1
float vb=dot(vh,vec2(.7071,-.7071));
#else
float vb=vh.y;
#endif
vec3 alb=gc.rgb*macro; alb*=1.+str*(.17-.24*vb*graz);                       // blades lean towards or away from the viewer
alb=mix(alb,alb*vec3(1.16,1.1,1.02),pow(graz,4.)*.7);
{ float nr=1.-smoothstep(3.,16.,dsDist); alb*=mix(1.,.50+.95*gc.a,nr*.85); alb*=1.+(texture2D(uNoise,P*.62).b-.5)*.55*nr; }     // blade structure and clumps close to the eye
float soil=clamp(wear*1.25-gc.a*.55,0.,1.); alb=mix(alb,mix(vec3(.17,.135,.062),vec3(.115,.083,.05),wear)*(.55+.75*gc.a),soil);
{ vec2 fw=fwidth(P); float e=max(length(fw),1e-4), d=dsLine(P+ (gn.xy-.5)*.018*(1.-far)); float cv=clamp(.5-d/e,0.,1.)*min(1.,.1/e*1.1+.05); cv*=mix(smoothstep(.12,.5,gc.a+.12),.88,clamp(dsDist/7.,0.,1.))*(1.-.45*wear); alb=mix(alb,vec3(.62,.64,.6)*(.72+.35*gc.a),cv); }
vec3 mk=texture2D(uMask,vec2(P.x/${F(PITCH_X * 2)}+.5,P.y/${F(PITCH_Z * 2)}+.5)).rgb; dsMaskV=mk.r;
float ns=1./(1.+dsDist*dsDist*.012); dsN=normalize(vec3((gn.x*2.-1.)*ns*.85,1.,(gn.y*2.-1.)*ns*.85)); dsRough=mix(.62,.88,clamp(gn.b*.9,0.,1.)); alb*=mix(gn.b*1.1,1.,far*.6);
float pud=0.;
#if WET
pud=uWet*smoothstep(.58,.86,texture2D(uNoise,P*.043+.13).g*.75+texture2D(uNoise,P*.19).r*.3+wear*.25); alb*=mix(1.,.70,uWet)*mix(1.,.80,pud); float hw=mix(.42,.06,pud*smoothstep(.75,.3,gc.a*(1.-pud*.7))); dsRough=mix(dsRough,hw,uWet); dsN=normalize(mix(dsN,vec3(0.,1.,0.),pud*.92)); vec2 rp=dsRipple(P*1.6,uT)*uWet*pud/(1.+dsDist*.12); dsN=normalize(dsN+vec3(rp.x,0.,rp.y)*.35);
#endif
diffuseColor.rgb=alb;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=dsRough;')
        .replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(dsN,0.)).xyz);')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directDiffuse*=dsMaskV; reflectedLight.directSpecular*=dsMaskV*.34; reflectedLight.indirectSpecular*=mix(.55,1.,uWet); reflectedLight.indirectDiffuse*=mk.g*.8+.2;
{ vec3 g=dsLedGlow(vW); reflectedLight.indirectDiffuse+=g*diffuseColor.rgb*mk.g; }
#if WET
{ vec3 Rw=reflect(-Vd,dsN); float fr=.03+.97*pow(1.-max(dot(Vd,dsN),0.),5.); reflectedLight.indirectSpecular+=dsLedReflect(vW,Rw,dsRough)*fr*uWet*.42; }
#endif`)
        .replace('#include <fog_fragment>', ' gl_FragColor.rgb=max(gl_FragColor.rgb,vec3(0.));\n#include <fog_fragment>');
    };
    const g = new THREE.PlaneGeometry(PITCH_X * 2, PITCH_Z * 2).rotateX(-Math.PI / 2); this.mesh = new THREE.Mesh(g, m); this.mesh.receiveShadow = true; this.mesh.name = 'pitch'; this.group.add(this.mesh);
    this.buildMask(); this.buildBlades();
  }

  /* ---- soft secondary flood shadows + contact occlusion, drawn into a small top-down mask with one instanced call ---- */
  private buildMask() {
    const N = 11 * (2 + this.cfg.floods.length), g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 2); g.index = q.index; g.setAttribute('position', q.getAttribute('position')); g.instanceCount = 0;
    this.blobA = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.blobB = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.blobA.setUsage(THREE.DynamicDrawUsage); this.blobB.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aA', this.blobA); g.setAttribute('aB', this.blobB);
    const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true,
      vertexShader: 'attribute vec4 aA,aB; varying vec2 vP; varying vec4 vB; void main(){ vP=position.xy; vB=aB; vec2 d=vec2(cos(aA.w),sin(aA.w)); vec2 l=vec2(position.x*(aB.x+aB.y),position.y*aB.y*(1.+.5*(position.x*.5+.5)*step(.01,aB.x))); vec2 w=aA.xy+d*(l.x+aB.x*.96)+vec2(-d.y,d.x)*l.y; gl_Position=vec4(w.x/' + F(PITCH_X) + ',w.y/' + F(PITCH_Z) + ',0.,1.); }',
      fragmentShader: 'varying vec2 vP; varying vec4 vB; void main(){ float L=vB.x+vB.y; vec2 q=vec2(vP.x*L,vP.y*vB.y); q.x=max(abs(q.x)-vB.x,0.); float d=length(q)/vB.y; float k=(1.-smoothstep(vB.x>.01?.25:0.,1.,d))*vB.z; if(vB.x>.01) k*=1.-.45*(vP.x*.5+.5); gl_FragColor=vec4(1.-k,1.-k*vB.w,1.-k*step(vB.x,.01),1.); }' });
    this.maskMesh = new THREE.Mesh(g, m) as unknown as THREE.InstancedMesh; this.maskMesh.frustumCulled = false; this.maskScene.add(this.maskMesh);
  }
  private blob(i: number, x: number, z: number, ang: number, len: number, r: number, k: number, amb: number) { const a = this.blobA.array as Float32Array, b = this.blobB.array as Float32Array, o = i * 4; a[o] = x; a[o + 1] = z; a[o + 3] = ang; b[o] = len; b[o + 1] = r; b[o + 2] = k; b[o + 3] = amb; }
  private updateMask(r: THREE.WebGLRenderer, f: Frame) {
    let n = 0; const S = f.state, fl = this.cfg.floods, P = S.players;
    for (let i = 0; i <= P.length; i++) {
      const ball = i === P.length, p = ball ? S.ball.p : P[i].p, h = Math.max(0, p[1] - (ball ? .11 : 0)), low = ball ? false : P[i].act === 'knockdown' || P[i].act === 'slide', R = ball ? .13 : low ? .6 : .36, up = 1 / (1 + h * 2.2);
      this.blob(n++, p[0], p[2], 0, 0, R * (1 + h * .8) * 1.25, (ball ? .8 : .72) * up * up, .9); if (!ball) this.blob(n++, p[0], p[2], 0, 0, .85 * (1 + h * .5), .34 * up, .8);
      if (this.cfg.floodShadow > 0) for (const [fx, fz] of fl) { const dx = p[0] - fx, dz = p[2] - fz, H = 34, D = Math.hypot(dx, dz), tan = D / H, a = Math.atan2(dz, dx), len = (ball ? .02 : low ? .15 : .78) * tan, r2 = ball ? .12 : .21; this.blob(n++, p[0] + Math.cos(a) * h * tan, p[2] + Math.sin(a) * h * tan, a, Math.max(.02, len), r2 * (1 + h * .25), this.cfg.floodShadow, 0); }
    }
    const g = this.maskMesh.geometry as unknown as THREE.InstancedBufferGeometry; g.instanceCount = n; this.blobA.needsUpdate = this.blobB.needsUpdate = true;
    const old = r.getRenderTarget(); r.getClearColor(cc); const ca = r.getClearAlpha(); r.setRenderTarget(this.maskRT); r.setClearColor(0xffffff, 1); r.render(this.maskScene, this.maskCam); r.setRenderTarget(old); r.setClearColor(cc, ca);
  }

  /* ---- blades ---- */
  private buildBlades() {
    const T = .8; this.bladeMat = new THREE.ShaderMaterial({ lights: true, side: THREE.DoubleSide, defines: { PATTERN: this.cfg.pattern }, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights) },
      vertexShader: /* glsl */`
#include <common>
#include <lights_pars_begin>
attribute vec4 aA; attribute vec3 aB; attribute vec4 iT; uniform vec3 uCamP; uniform float uR0,uR1,uT,uWet,uEnvI; uniform sampler2D uMask; uniform samplerCube uEnv; centroid varying vec3 vC; ${TURF_GLSL}
#if NUM_DIR_LIGHT_SHADOWS > 0
uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS]; uniform highp sampler2DShadow directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
#endif
void main(){
  vec2 r=aA.xy; float a=iT.z*1.5707963; r=mat2(cos(a),sin(a),-sin(a),cos(a))*r; r.x*=iT.w; vec2 p=iT.xy+r*${F(T)}; float t=aB.x, rnd=aA.w, dist=length(p-uCamP.xz);
  float R=aB.z>.5?uR0:uR1; float fade=1.-smoothstep(R*(.45+.35*rnd),R*(.65+.35*rnd),dist);
  float wear,str; vec3 macro=dsMacro(p,wear,str); vec3 mk=texture2D(uMask,vec2(p.x/${F(PITCH_X * 2)}+.5,p.y/${F(PITCH_Z * 2)}+.5)).rgb;
  float press=1.-mk.b; float h=.040*(.5+.8*fract(rnd*7.13))*fade*(1.-.75*wear)*(1.-press*.62);
  if(h<.002){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float an=aA.z+a; vec2 d=vec2(cos(an),sin(an)), sd=vec2(-d.y,d.x);
#if PATTERN==1
  vec2 bend=vec2(.7071,-.7071)*str;
#else
  vec2 bend=vec2(0.,str);
#endif
  vec2 lean=d*(.35+.5*fract(rnd*3.7))+bend*.35+vec2(sin(uT*1.7+p.x*1.3+p.y),cos(uT*1.3+p.y*1.7))*.05; lean*=1.+press*1.6;
  float w=(.0011+.0007*rnd+dist*.00042)*(1.-t*t); vec3 pos=vec3(p.x,0.,p.y); pos.y+=h*t*(1.-.18*t); pos.xz+=lean*h*t*t+sd*aB.y*w;
  vec3 N=normalize(vec3(d.x*.45*(1.-t)+sd.x*aB.y*.5,1.,d.y*.45*(1.-t)+sd.y*aB.y*.5)), V=normalize(uCamP-pos);
  vec3 alb=vec3(.0752,.1349,.0292)*macro*mix(vec3(.55,.70,.62),vec3(1.62,1.38,1.22),fract(rnd*5.3)*fract(rnd*5.3)+.12); if(fract(rnd*17.7)>.955) alb=vec3(.2,.17,.08);
  float vb=dot(normalize(V.xz+1e-5),bend); alb*=1.+str*.17-.24*vb*(1.-abs(V.y)); float ln=dsLine(p); alb=mix(alb,vec3(.62,.64,.6),(1.-smoothstep(-.012,.012,ln))*.92*(1.-.45*wear)*smoothstep(.0,.35,t+.25)); alb*=mix(1.,.80,uWet);
  float occ=mix(.30,1.30,t)*(1.-press*.25); vec3 L=textureLod(uEnv,vec3(N.x*.4,1.,N.z*.4),6.).rgb*uEnvI*(mk.g*.8+.2);
  #if NUM_DIR_LIGHTS > 0
  for(int i=0;i<NUM_DIR_LIGHTS;i++){ vec3 ld=transformDirectionByInverseViewMatrix(directionalLights[i].direction,viewMatrix); float sh=1.;
    #if NUM_DIR_LIGHT_SHADOWS > 0
    if(i==0){ vec4 sc=directionalShadowMatrix[0]*vec4(pos+vec3(0.,.02,0.),1.); sc.xyz/=sc.w; sh=texture(directionalShadowMap[0],vec3(sc.xy,sc.z-.0008)); }
    #endif
    float nl=max(dot(N,ld),0.); float tr=pow(max(dot(-V,ld),0.),3.)*.55*t; float sp=pow(max(dot(normalize(ld+V),N),0.),7.)*(.16+.5*uWet)*(.4+.6*t); L+=directionalLights[i].color*sh*mk.r*(nl+tr)*RECIPROCAL_PI+directionalLights[i].color*sh*mk.r*sp*.25/max(alb.g*8.,.2); }
  #endif
  #if NUM_POINT_LIGHTS > 0
  for(int i=0;i<NUM_POINT_LIGHTS;i++){ vec3 lp=(inverse(viewMatrix)*vec4(pointLights[i].position,1.)).xyz-pos; float ds=length(lp); L+=pointLights[i].color*getDistanceAttenuation(ds,pointLights[i].distance,pointLights[i].decay)*(max(dot(N,lp/ds),0.)*.8+.2)*RECIPROCAL_PI; }
  #endif
  vC=alb*L*occ; gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`, fragmentShader: 'centroid varying vec3 vC; void main(){ gl_FragColor=vec4(clamp(vC,vec3(.002),vec3(20.)),1.); }' });
    Object.assign(this.bladeMat.uniforms, this.U); let sd = 5; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    const patch = (n: number, segs: number, extra: number, max: number, r: number) => {
      const A: number[] = [], B: number[] = [], I: number[] = []; const s = Math.ceil(Math.sqrt(n));
      for (let i = 0; i < n; i++) { const x = ((i % s) + rnd()) / s - .5, z = (Math.floor(i / s) + rnd()) / s - .5, a = rnd() * 6.283, q = rnd(), o = A.length / 4; for (let k = 0; k < segs; k++) for (const e of [-1, 1]) { A.push(x, z, a, q); B.push(k / segs, e, extra); } A.push(x, z, a, q); B.push(1, 0, extra); for (let k = 0; k < segs - 1; k++) { const b = o + k * 2; I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } const b = o + (segs - 1) * 2; I.push(b, b + 1, b + 2); }
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(A.length / 4 * 3), 3)); g.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(A), 4)); g.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(B), 3)); g.setIndex(I);
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); attr.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iT', attr); g.instanceCount = 0; const mesh = new THREE.Mesh(g, this.bladeMat); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.name = 'blades'; this.group.add(mesh); this.lods.push({ mesh, geo: g, attr, r, max });
    };
    patch(1250, 1, 0, 170, 9); patch(2100, 2, 1, 48, 3.6);
  }
  private updateBlades(cam: THREE.Camera) {
    const on = this.blades && cam.position.y < 5; for (const l of this.lods) l.mesh.visible = on; if (!on) return;
    const T = .8, e = cam.matrixWorld.elements, cx = e[12], cz = e[14]; fr.setFromProjectionMatrix(pm.multiplyMatrices((cam as THREE.PerspectiveCamera).projectionMatrix, cam.matrixWorldInverse));
    for (const l of this.lods) { if (l === this.lods[1] && this.r0 <= 0) { l.mesh.visible = false; continue; }
      const R = l === this.lods[0] ? this.r1 : this.r0, a = l.attr.array as Float32Array, k = Math.ceil(R / T); let n = 0; const ix = Math.floor(cx / T), iz = Math.floor(cz / T);
      for (let i = -k; i <= k && n < l.max; i++) for (let j = -k; j <= k && n < l.max; j++) {
        const x = (ix + i + .5) * T, z = (iz + j + .5) * T, d = Math.hypot(x - cx, z - cz); if (d > R + T * .6 || Math.abs(x) > 38 || Math.abs(z) > 24.8) continue; sph.center.set(x, 0, z); sph.radius = .6; if (!fr.intersectsSphere(sph)) continue;
        const hsh = Math.abs(Math.sin((ix + i) * 127.1 + (iz + j) * 311.7) * 43758.5453) % 1, o = n * 4; a[o] = x; a[o + 1] = z; a[o + 2] = Math.floor(hsh * 4); a[o + 3] = (hsh * 40) % 1 > .5 ? 1 : -1; n++;
      }
      l.geo.instanceCount = n; l.attr.needsUpdate = true; l.mesh.visible = n > 0;
    }
  }
  setQuality(q: Quality) {
    this.blades = q !== 'low'; this.r1 = q === 'ultra' ? 11 : q === 'high' ? 8.5 : 6.5; this.r0 = q === 'ultra' ? 4.2 : q === 'high' ? 3.2 : 0; this.U.uR0.value = this.r0; this.U.uR1.value = this.r1;
    const d = { PATTERN: this.cfg.pattern, WET: this.cfg.wet > 0 ? 1 : 0, ...(q === 'low' ? {} : { TURF_HQ: 1 }) } as Record<string, number>; this.mat.defines = { STANDARD: '', ...d }; this.mat.needsUpdate = true;
  }
  update(r: THREE.WebGLRenderer, scene: THREE.Scene, f: Frame, cam: THREE.Camera) {
    this.U.uT.value = f.time % 1000; cam.updateMatrixWorld(); this.U.uCamP.value.setFromMatrixPosition(cam.matrixWorld); this.U.uEnv.value = scene.environment?.isRenderTargetTexture ? scene.environment : null; this.U.uEnvI.value = scene.environmentIntensity; if (!this.U.uEnv.value) { for (const l of this.lods) l.mesh.visible = false; } else this.updateBlades(cam); this.updateMask(r, f);
  }
  dispose() { this.group.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material)?.dispose?.(); }); this.maskRT.dispose(); (this.maskMesh?.material as THREE.Material)?.dispose(); this.maskMesh?.geometry.dispose(); for (const k of ['uGC', 'uGN', 'uNoise']) this.U[k].value?.dispose(); }
}
const cc = new THREE.Color(), fr = new THREE.Frustum(), pm = new THREE.Matrix4(), sph = new THREE.Sphere(); void GOAL_HALF_W;
