/** Ribbon trails: one instanced strip for all of them. The CPU appends points to a data texture; ageing, drift and shading run on the GPU. */
import * as THREE from 'three';
import { COMMON, OUT, PREMUL, U, shared } from './core';
const S = 48;                                              // points per ribbon
export const RIB = { FIRE: 0, WIND: 1, WATER: 2, ENERGY: 3, STREAK: 4 } as const;
export class Ribbon {
  n = 0; head = -1; lx = 0; ly = 0; lz = 0; len = 0; end = -1; busy = false; step = .16;
  constructor(public i: number, private o: Ribbons) {}
  /** type, colour, width at head -> tail, life of a point (s), gap = spacing of the points (m) */
  start(type: number, c: THREE.Color, k: number, w0: number, w1: number, life: number, gap = .16, alpha = 1) {
    const a = this.o.a, b = this.o.b, j = this.i * 4; a[j] = c.r * k; a[j + 1] = c.g * k; a[j + 2] = c.b * k; a[j + 3] = type + Math.min(alpha, .99); b[j] = 0; b[j + 1] = w0; b[j + 2] = w1; b[j + 3] = life; this.n = 0; this.head = -1; this.len = 0; this.step = gap; this.busy = true; this.o.dirty = this.o.adirty = true; return this;
  }
  width(w0: number, w1: number) { const b = this.o.b, j = this.i * 4; b[j + 1] = w0; b[j + 2] = w1; this.o.adirty = true; }
  /** move the head; commits a point every `step` metres */
  to(x: number, y: number, z: number, now: number) {
    const d = this.o.d, b = this.o.b, j = this.i * 4;
    if (this.n === 0) { this.commit(x, y, z, now); this.commit(x, y, z, now); this.lx = x; this.ly = y; this.lz = z; return; }
    const q = Math.hypot(x - this.lx, y - this.ly, z - this.lz), o = (this.i * S + this.head) * 4; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = now;
    if (q > this.step) { this.len += q; this.lx = x; this.ly = y; this.lz = z; this.commit(x, y, z, now); }
    b[j] = this.head + Math.min(this.n, S) * 100; this.end = now + b[j + 3]; this.o.dirty = true; if (this.end > this.o.until) this.o.until = this.end;
  }
  private commit(x: number, y: number, z: number, now: number) { this.head = (this.head + 1) % S; if (this.n < S) this.n++; const o = (this.i * S + this.head) * 4, d = this.o.d; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = now; }
  stop() { this.busy = false; }
}
export class Ribbons {
  mesh: THREE.Mesh; d: Float32Array; a: Float32Array; b: Float32Array; until = -1; dirty = false; adirty = true; list: Ribbon[] = []; private tex: THREE.DataTexture; private aA: THREE.InstancedBufferAttribute; private aB: THREE.InstancedBufferAttribute; time = 0;
  constructor(public R: number) {
    this.d = new Float32Array(S * R * 4); this.a = new Float32Array(R * 4); this.b = new Float32Array(R * 4); this.tex = new THREE.DataTexture(this.d, S, R, THREE.RGBAFormat, THREE.FloatType); this.tex.needsUpdate = true;
    const g = new THREE.InstancedBufferGeometry(), M = (S - 1) * 2 + 1, p = new Float32Array(M * 2 * 3), ix: number[] = []; for (let i = 0; i < M; i++) { p[i * 6] = p[i * 6 + 3] = i / 2; p[i * 6 + 1] = -1; p[i * 6 + 4] = 1; if (i) ix.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(ix); g.setAttribute('iA', this.aA = new THREE.InstancedBufferAttribute(this.a, 4)); g.setAttribute('iB', this.aB = new THREE.InstancedBufferAttribute(this.b, 4)); this.aA.setUsage(THREE.DynamicDrawUsage); this.aB.setUsage(THREE.DynamicDrawUsage); g.instanceCount = R; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const m = new THREE.ShaderMaterial({ uniforms: shared({ tP: { value: this.tex } }), ...PREMUL, side: THREE.DoubleSide, vertexShader: COMMON + /* glsl */`
in vec4 iA,iB; uniform highp sampler2D tP; out vec4 vD; flat out vec4 vC; out vec3 vN; out float vFade; out vec3 vW; flat out float vId;
vec4 P(float i){ return texelFetch(tP, ivec2(int(mod(mod(iB.x,100.)-i+${S}.*2.,${S}.)), gl_InstanceID),0); }
void main(){ float n=floor(iB.x/100.), i=position.x, m=n-1.; if(n<2.||i>m){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float i0=floor(i), k=i-i0; vec4 a=P(max(i0-1.,0.)), b=P(i0), c=P(min(i0+1.,m)), d=P(min(i0+2.,m)); vec4 q=.5*(2.*b+(c-a)*k+(2.*a-5.*b+4.*c-d)*k*k+(3.*b-a-3.*c+d)*k*k*k); vec3 tg=normalize((c-a).xyz*(1.-k)+(d-b).xyz*k+vec3(1e-5,0.,0.));
  float age=(uTime-mix(b.w,c.w,k))/iB.w, ty=floor(iA.w); vec3 p=q.xyz; float s=sat(age);
  float nz=texture2D(tNoise,p.xz*.11+vec2(uTime*.05,float(gl_InstanceID)*.37)).r-.5; float dr=ty<.5?.9:ty<1.5?.5:ty<2.5?.25:.12; p+=vec3(nz,ty<.5?s*.9:nz*.6,-nz)*dr*s*1.6; if(ty>1.5&&ty<2.5) p.y-=s*s*.5;
  vec3 v=normalize(cameraPosition-p), sd=cross(tg,v); float sl=length(sd); sd/=max(sl,1e-3); float hd=smoothstep(0.,2.2,i); float w=mix(iB.y,iB.z,s)*(.25+.75*hd)*smoothstep(m,m-4.,i); float dc=distance(cameraPosition,p); w=max(w,dc*uPx*.9);
  p+=sd*position.y*w; p.y=max(p.y,.02); vD=vec4(position.y,s,q.w*0.+i*.0+dot(p,tg)*.5,hd); vC=vec4(iA.rgb,fract(iA.w)); vId=ty+float(gl_InstanceID)*.01; vN=normalize(sd*position.y*.9+v*sqrt(max(1.-position.y*position.y*.8,.05))); vW=p;
  vFade=smoothstep(1.,.75,s)*smoothstep(.3,1.3,dc)*smoothstep(.0,.12,sl); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: COMMON + /* glsl */`in vec4 vD; flat in vec4 vC; in vec3 vN; in float vFade; in vec3 vW; flat in float vId;
void main(){ float x=vD.x, s=vD.y, ty=floor(vId), e=1.-x*x; vec2 fl=vec2(vD.z*.55+uTime*1.6, x*.35+fract(vId)*7.); vec3 n=texture2D(tNoise,fl).rgb, n2=texture2D(tNoise,fl*vec2(2.1,1.7)+vec2(uTime*.7,.3)).rgb; vec3 c; float a, add=1.;
  if(ty<.5){ vec3 st=texture2D(tNoise,vec2(vD.z*.22+uTime*1.1,x*.8+fract(vId)*5.)).rgb; float h=sat(e*1.35*(1.-s*.8)*(.45+st.b*.75)-(n.r*.8+n2.r*.5)*(.42+s*1.0)+.16); c=ramp(vC.rgb,h)*uGain*1.25; a=smoothstep(0.,.35,h); add=.8; }
  else if(ty<1.5){ float q=pow(texture2D(tNoise,vec2(vD.z*.10-uTime*.5,x*.9+fract(vId)*9.)).b,2.2); a=q*e*e*.8*(1.-s)*vD.w; c=mix(vC.rgb,vec3(1.),.35)*(uAmbT*.55+uSunC*.12)+vC.rgb*.25*uGain; add=.35; }
  else if(ty<2.5){ vec3 v=normalize(cameraPosition-vW), nn=normalize(vN+(vec3(n.r,n2.r,n.b)-.5)*1.3); float f=pow(1.-sat(dot(nn,v)),2.5); vec3 h=normalize(uSun+v); vec3 r=reflect(-v,nn); vec3 sky=mix(uAmbB*.5,uAmbT*1.3,smoothstep(-.1,.5,r.y));
    c=vC.rgb*(.10+.25*n.r)*(uAmbT+uSunC*.2)+sky*(.12+f*.9)+uSunC*pow(max(dot(nn,h),0.),70.)*1.6+vC.rgb*uGain*(pow(n2.b,3.)*.9+f*.7); a=sat(smoothstep(0.,.25,e-(n.g*.55*s+s*.4))*(.42+f*.5)); add=.15; }
  else if(ty<3.5){ float w=x+(n.r-.5)*.9; float core=exp(-w*w*20.)*(.25+n.b*.9), hl=exp(-w*w*3.)*e*(.25+n2.b*n2.b*1.3); c=(sqrt(max(vC.rgb,0.))*core*.8+vC.rgb*hl*.9)*uGain; a=1.; c*=1.-s; }
  else { float core=exp(-x*x*16.); c=(vC.rgb*e*e*.35+sqrt(max(vC.rgb,0.))*core*.6)*uGain*(1.-s)*(1.-s)*(.6+.6*n.b); a=1.; }
  a*=vFade*vC.a/.99*smoothstep(0.,.10,vW.y); if(a<.003) discard; gl_FragColor=vec4(c*a,a*(1.-add)); ${OUT} }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 23; this.mesh.visible = false; for (let i = 0; i < R; i++) this.list.push(new Ribbon(i, this));
  }
  /** a free ribbon (oldest finished one, else steals the oldest) */
  get() { let best = this.list[0], bt = Infinity; for (const r of this.list) { const t = r.busy ? r.end + 1e4 : r.end; if (t < bt) { bt = t; best = r; } } return best; }
  tick(time: number) { this.time = time; const on = time < this.until; this.mesh.visible = on; if (on && this.dirty) { this.tex.needsUpdate = true; this.dirty = false; this.aB.needsUpdate = true; } if (on && this.adirty) { this.aA.needsUpdate = this.aB.needsUpdate = true; this.adirty = false; } }
  reset() { for (const r of this.list) { r.busy = false; r.n = 0; r.end = -1; } this.b.fill(0); this.until = -1; this.adirty = true; this.mesh.visible = false; }
}
void U;
