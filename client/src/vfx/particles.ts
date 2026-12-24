/** GPU particles. The CPU only writes a spawn record; every motion (drag, gravity, swirl, turbulence, flipbook) is evaluated in the vertex shader from uTime,
 *  so slow-mo and pausing are free and nothing is touched per frame. One draw call per pool. */
import * as THREE from 'three';
import { COMMON, EMITTERS, OUT, PREMUL, Ring, rnd, shared } from './core';

/** tiles of the sprite atlas; flipbooks: FIRE/SMOKE + start fraction (0..0.99), flames loop */
export const T = { SPARK: 0, GLINT: 1, SPRAY: 2, SPLASH: 3, TURF: 4, WISP: 5, ARC: 6, ARC2: 7, DROP: 8, RING: 9, EMBER: 10, MIST: 11, PETAL: 12, BLADE: 13, PAPER: 14, GLOW: 15, FIRE: 100, SMOKE: 101, FLAME: 110, FLAME_W: 111, FLAME_S: 112 } as const;
const NAMES: [string, number][] = [['iA', 4], ['iB', 4], ['iC', 4], ['iD', 4], ['iE', 4], ['iF', 4], ['iG', 4]];
export const MOTION = /* glsl */`
in vec4 iA,iB,iC,iD,iE,iF,iG; uniform vec4 uEm[${EMITTERS}];
vec3 wob(vec3 p, float t){ return vec3(sin(p.y*1.7+t*2.1)+sin(p.z*3.1-t*1.3)*.6, sin(p.z*1.9-t*1.7)+sin(p.x*2.7+t*1.1)*.6, sin(p.x*1.6+t*1.9)+sin(p.y*2.9-t*1.5)*.6); }
vec3 motion(float t, out vec3 vel){ float k=max(iE.y,.02), ek=exp(-k*t), e=(1.-ek)/k; vec3 d=iB.xyz*e; vel=iB.xyz*ek; d.y-=iE.z*(k<.05?.5*t*t:(t-e)/k); vel.y-=iE.z*e;
  if(iF.y!=0.){ float a=iF.y*t, c=cos(a), s=sin(a); vec2 v2=vel.xz; d.xz=mat2(c,-s,s,c)*d.xz; vel.xz=mat2(c,-s,s,c)*v2+iF.y*vec2(d.z,-d.x); }
  if(iE.w>0.){ float q=iF.w*6.28; d+=wob(iA.xyz+q, t+q)*iE.w*min(t*1.5,1.5); }
  vec3 p=iA.xyz+d; if(iG.x>=0.) p+=uEm[int(iG.x)].xyz; return p; }
`;
const VERT = COMMON + MOTION + /* glsl */`
out vec2 vUv; out float vWy; flat out vec4 vCol; flat out vec4 vP; flat out vec4 vW; flat out vec3 vL; flat out float vSoft;
void main(){
  float t=uTime-iA.w, u=t/iB.w; if(u<0.||u>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec3 vel; vec3 p=motion(t,vel); float g=1.-(1.-u)*(1.-u), s=mix(iD.x,iD.y,g); vec2 q=position.xy; bool lit=iG.w>0.;
  p.y=max(p.y, lit?min(s*.30,.6):.015);
  vec4 c=viewMatrix*vec4(p,1.); float px=-c.z*uPx, thin=1.; vec2 off; float rot=iD.z+iD.w*g*iB.w;
  if(iF.z>0.){ vec3 vv=mat3(viewMatrix)*vel; vec2 a=vv.xy-c.xy*(vv.z/min(c.z,-.05)); float l=length(a); a=l>1e-4?a/l:vec2(0.,1.); float w=max(s,px*1.3); thin=s/w; off=vec2(a.y,-a.x)*q.x*w+a*q.y*(w+iF.z*l); rot=0.; }
  else { float w=max(s,px*1.5); thin=s/w; thin*=thin; float cs=cos(rot), sn=sin(rot); off=mat2(cs,sn,-sn,cs)*q*w; s=w; }
  float near=lit?smoothstep(.35,1.1+s*.45,-c.z):smoothstep(.45,1.5+s*.25,-c.z);
  vWy=p.y+viewMatrix[1][0]*off.x+viewMatrix[1][1]*off.y; vSoft=lit?s*.22+.02:min(s*.3,.25); c.xy+=off; c.z+=min(lit?s*.35:.03,-c.z*.5); gl_Position=projectionMatrix*c;
  vUv=q+.5; vCol=vec4(iC.rgb, iC.a*smoothstep(0.,max(iG.y,.001),u)*(iG.z>0.?1.-smoothstep(1.-iG.z,1.,u):1.)*near*thin); vP=vec4(iE.x,u,iF.x,iF.w);
  if(lit){ vec3 l=mat3(viewMatrix)*uSun; float cs=cos(rot), sn=sin(rot); l.xy=mat2(cs,-sn,sn,cs)*l.xy; vW=vec4(max(-l.x,0.),max(l.x,0.),max(l.y,0.),max(l.z,0.)*.6+max(-l.y,0.)*.35)*iG.w;
    vL=mix(uAmbB,uAmbT,.62); for(int i=0;i<3;i++){ vec3 d=uLP[i].xyz-p; vL+=uLC[i]*uLC[i]/(max(uLC[i].r,max(uLC[i].g,uLC[i].b))+.01)*.05/(dot(d,d)+.9); } }
  else { vW=vec4(0.); vL=vec3(0.); }
}`;
const FRAG = COMMON + /* glsl */`
in vec2 vUv; in float vWy; flat in vec4 vCol; flat in vec4 vP; flat in vec4 vW; flat in vec3 vL; flat in float vSoft;
uniform sampler2D tSpr,tFireA,tFireB,tPuff,tFlame;
vec2 cell(float f, vec2 g, vec2 uv){ uv=clamp(uv,.008,.992); return (vec2(mod(f,g.x), g.y-1.-floor(f/g.x))+uv)/g; }
void main(){
  float tile=vP.x, u=vP.y, a; vec3 col; float add=vP.z;
  if(tile<16.){ vec4 s=texture2D(tSpr,cell(floor(tile),vec2(4.),vUv)); a=s.r*vCol.a;
    if(vW.x+vW.y+vW.z+vW.w>0.){ col=vCol.rgb*(.35+.9*s.g)*(vL+uSunC*.3183*(vW.x+vW.y+vW.z+vW.w)*.8); }
    else col=mix(vCol.rgb, sqrt(vCol.rgb)*1.6, s.g*.8)*uGain; }
  else if(tile<110.){ bool fire=tile<101.; float f=min((fract(tile)+(1.-fract(tile))*u)*63.,62.99), k=fract(f); f=floor(f); vec2 A=cell(f,vec2(8.),vUv), B=cell(f+1.,vec2(8.),vUv);
    vec3 b=mix(texture2D(tFireB,A).rgb,texture2D(tFireB,B).rgb,k), l; float e=0.;
    if(fire){ vec3 x=mix(texture2D(tFireA,A).rgb,texture2D(tFireA,B).rgb,k); a=x.g; e=x.r; l=vec3(b.rg,x.b); }
    else { l=mix(texture2D(tPuff,A).rgb,texture2D(tPuff,B).rgb,k); a=b.b; }
    a=sat(a*1.15); float avg=dot(l,vec3(.333)); l*=l; vec3 lt=vL*(.35+.9*avg)+uSunC*.3183*(dot(l,vW.xyz)*1.5+avg*vW.w);
    if(fire){ col=vec3(.17,.15,.14)*lt*1.4; float h=sat(e*1.12); vec3 r=ramp(vCol.rgb,h)*uGain; col=col*(1.-h*.8)+r/max(a,.25)*1.0; a*=vCol.a*mix(1.,.38,smoothstep(.30,.75,u+h*-.4)); add=.0; }
    else { col=vCol.rgb*lt; a*=vCol.a; } }
  else { float ph=uTime*26.+vP.w*32., f=mod(floor(ph),32.), k=fract(ph); vec2 uv=vUv; vec3 x=mix(texture2D(tFlame,cell(f,vec2(8.,4.),uv)).rgb,texture2D(tFlame,cell(mod(f+1.,32.),vec2(8.,4.),uv)).rgb,k);
    float h=tile<110.5?x.r:tile<111.5?x.g:x.b; h=sat(h*1.1*smoothstep(.02,.22,vUv.y)); h*=smoothstep(0.,1.,vCol.a*2.-(1.-h)); a=h; col=ramp(vCol.rgb,h)*uGain*2./max(a,.05)*.6; }
  a*=smoothstep(0.,vSoft,vWy); if(a<.003) discard;
  gl_FragColor=vec4(col*a, a*(1.-add));
  ${OUT}
}`;
let quadGeo: THREE.InstancedBufferGeometry | null = null;
const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); return g; };
const mat = () => new THREE.ShaderMaterial({ uniforms: shared(), vertexShader: VERT, fragmentShader: FRAG, ...PREMUL, side: THREE.DoubleSide });
let billMat: THREE.ShaderMaterial | null = null;

/** Fluent spawn record: pool.at(..).vel(..)...go(). All setters mutate one record: zero allocation. */
export class Pool {
  mesh: THREE.Mesh; ring: Ring; time = 0; scale = 1; protected r = new Float32Array(28); private carry = 0;
  constructor(cap: number, order: number, geo?: THREE.InstancedBufferGeometry, m?: THREE.Material) {
    const g = geo ?? quad(); this.ring = new Ring(cap, 28, g, NAMES); this.mesh = new THREE.Mesh(g, m ?? (billMat ??= mat())); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.matrixAutoUpdate = false; this.mesh.visible = false;
  }
  /** start a record with defaults; delay in seconds */
  at(x: number, y: number, z: number, delay = 0) { const r = this.r; r.fill(0); r[0] = x; r[1] = y; r[2] = z; r[3] = this.time + delay; r[7] = 1; r[8] = r[9] = r[10] = r[11] = 1; r[12] = r[13] = .2; r[14] = rnd() * 6.283; r[17] = .5; r[23] = rnd(); r[24] = -1; r[25] = .06; r[26] = .5; return this; }
  vel(x: number, y: number, z: number) { const r = this.r; r[4] = x; r[5] = y; r[6] = z; return this; }
  life(s: number) { this.r[7] = s; return this; }
  col(c: THREE.Color, k = 1, a = 1) { const r = this.r; r[8] = c.r * k; r[9] = c.g * k; r[10] = c.b * k; r[11] = a; return this; }
  size(a: number, b = a) { this.r[12] = a; this.r[13] = b; return this; }
  rot(a: number, spin = 0) { this.r[14] = a; this.r[15] = spin; return this; }
  tile(t: number) { this.r[16] = t; return this; }
  phys(drag: number, grav = 0, turb = 0) { const r = this.r; r[17] = drag; r[18] = grav; r[19] = turb; return this; }
  add(k: number) { this.r[20] = k; return this; }
  swirl(w: number) { this.r[21] = w; return this; }
  stretch(k: number) { this.r[22] = k; return this; }
  follow(i: number) { this.r[24] = i; return this; }
  fade(i: number, o: number) { this.r[25] = i; this.r[26] = o; return this; }
  lit(k = 1) { this.r[27] = k; return this; }
  go() { const o = this.ring.next(this.r[3] + this.r[7]); this.ring.data.set(this.r, o); }
  /** quality-scaled particle count */
  n(k: number) { const v = k * this.scale; return Math.floor(v) + (rnd() < v % 1 ? 1 : 0); }
  tick(time: number) { this.time = time; const on = time < this.ring.until; this.mesh.visible = on; if (on) this.ring.flush(); }
  reset() { this.ring.clear(); this.mesh.visible = false; }
}

const LITFRAG = /* glsl */`in vec3 vN; in vec3 vWp; flat in vec4 vCol; in vec2 vUv; flat in vec2 vT;`;
/** paper, petals and grass blades: opaque, lit, tumbling, come to rest on the pitch */
export class Flakes extends Pool {
  constructor(cap: number) {
    const g = quad(), m = new THREE.ShaderMaterial({ uniforms: shared(), side: THREE.DoubleSide, vertexShader: COMMON + MOTION + /* glsl */`
out vec3 vN; out vec3 vWp; flat out vec4 vCol; out vec2 vUv; flat out vec2 vT;
mat3 rotA(vec3 a, float t){ float c=cos(t), s=sin(t), k=1.-c; return mat3(a.x*a.x*k+c,a.x*a.y*k+a.z*s,a.x*a.z*k-a.y*s, a.x*a.y*k-a.z*s,a.y*a.y*k+c,a.y*a.z*k+a.x*s, a.x*a.z*k+a.y*s,a.y*a.z*k-a.x*s,a.z*a.z*k+c); }
void main(){ float t=uTime-iA.w, u=t/iB.w; if(u<0.||u>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec3 vel, p=motion(t,vel); float th=t, rest=0.; if(p.y<.02){ rest=1.; for(int i=0;i<5;i++){ vec3 v2; vec3 q=motion(th,v2); th=clamp(th-(q.y-.02)/min(v2.y,-.15),0.,t); } p=motion(th,vel); p.y=.02+iF.w*.02; }
  float s=iF.w; vec3 ax=normalize(vec3(sin(s*91.),cos(s*57.)*.7,sin(s*33.+1.))); mat3 R=rotA(ax, iD.z+iD.w*th); if(rest>.5) R=rotA(vec3(0.,1.,0.),s*40.)*mat3(1.,0.,0., 0.,0.,1., 0.,-1.,0.);
  float sz=mix(iD.x,iD.y,smoothstep(0.,.1,u))*(1.-smoothstep(1.-iG.z,1.,u)); vec3 q=vec3(position.xy,0.)*sz; if(iE.x>12.5&&iE.x<13.5) q.y*=1.6; q.z+=(position.x*position.x-.1)*sz*.6;
  vN=R*normalize(vec3(-position.x*1.0,0.,1.)); vWp=p+R*q; vCol=iC; vUv=position.xy+.5; vT=vec2(iE.x,iG.w); vec4 c=viewMatrix*vec4(vWp,1.); if(-c.z<.25) c.z=2.; gl_Position=projectionMatrix*c; }`,
      fragmentShader: COMMON + LITFRAG + /* glsl */`
uniform sampler2D tSpr; void main(){ float t=floor(vT.x); vec4 s=texture2D(tSpr,(vec2(mod(t,4.),3.-floor(t/4.))+clamp(vUv,.01,.99))/4.); if(s.r<.45) discard; vec3 n=normalize(vN); vec3 v=normalize(cameraPosition-vWp); if(dot(n,v)<0.) n=-n;
  vec3 c=vCol.rgb*s.g; vec3 l=envLight(vWp,n)+envLight(vWp,-n)*.55; vec3 h=normalize(uSun+v); float sp=pow(max(dot(n,h),0.),40.)*vCol.a; gl_FragColor=vec4(c*l+uSunC*sp*.5,1.); ${OUT} }` });
    super(cap, 0, g, m);
  }
}
/** rocks, turf clods and slabs that burst out of the ground. swirl>0 marks a rising slab (no flight). iC.a = amount of turf on top */
export class Chunks extends Pool {
  constructor(cap: number, rock: THREE.BufferGeometry) {
    const g = new THREE.InstancedBufferGeometry(), part = rock.getAttribute('part'), idx: number[] = [], ix = rock.index!; for (let i = 0; i < ix.count; i++) if (part.getX(ix.getX(i)) === 0) idx.push(ix.getX(i));
    g.setAttribute('position', rock.getAttribute('position')); g.setAttribute('normal', rock.getAttribute('normal')); g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const m = new THREE.ShaderMaterial({ uniforms: shared(), side: THREE.DoubleSide, vertexShader: COMMON + MOTION + /* glsl */`
out vec3 vN; out vec3 vWp; flat out vec4 vCol; out vec3 vO; flat out vec2 vT;
mat3 rotA(vec3 a, float t){ float c=cos(t), s=sin(t), k=1.-c; return mat3(a.x*a.x*k+c,a.x*a.y*k+a.z*s,a.x*a.z*k-a.y*s, a.x*a.y*k-a.z*s,a.y*a.y*k+c,a.y*a.z*k+a.x*s, a.x*a.z*k+a.y*s,a.y*a.z*k-a.x*s,a.z*a.z*k+c); }
void main(){ float t=uTime-iA.w, u=t/iB.w; if(u<0.||u>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float s=iF.w, sz=iD.x; vec3 ax=normalize(vec3(sin(s*91.),cos(s*57.)*.7,sin(s*33.+1.))), sc=vec3(.75+.5*fract(s*7.3),.55+.5*fract(s*13.7),.75+.5*fract(s*23.1)); vec3 p=iA.xyz; float ang=iD.z, burn=0.;
  if(iF.y>0.){ float up=1.-exp(-t*iF.y); up*=1.+.18*exp(-t*9.)*sin(t*30.); sc=vec3(.55,1.5,.55)*(.8+.4*fract(s*7.)); p.y+=mix(-1.2*sz,iD.y,up)-smoothstep(.72,1.,u)*(iD.y+1.6*sz); ax=normalize(vec3(iB.z,0.,-iB.x)+1e-4); ang=length(iB.xyz); }
  else { vec3 v=iB.xyz; float g=iE.z, tt=t, r=sz*.45; ang+=iD.w*t;
    for(int i=0;i<3;i++){ float hh=max(p.y-r,0.), th=(v.y+sqrt(max(v.y*v.y+2.*g*hh,0.)))/g; if(tt<th){ p+=v*tt; p.y-=.5*g*tt*tt; break; } p+=v*th; p.y=r; v=vec3(v.xz*.55,(g*th-v.y)*.32).xzy; tt-=th; if(i==2||v.y<.25){ ang=iD.z+iD.w*(t-tt); break; } }
    sz*=1.-smoothstep(.8,1.,u); }
  mat3 R=rotA(ax,ang); vO=position*sc; vN=R*normalize(normal/sc); vWp=p+R*(vO*sz); vCol=iC; vT=vec2(iF.x,u); vec4 c=viewMatrix*vec4(vWp,1.); gl_Position=projectionMatrix*c; }`,
      fragmentShader: COMMON + /* glsl */`in vec3 vN; in vec3 vWp; flat in vec4 vCol; in vec3 vO; flat in vec2 vT;
void main(){ vec3 n=normalize(vN); vec2 q=abs(vN.y)>.6?vO.xz:vO.xy+vO.zy; vec3 k=texture2D(tNoise,q*.35+vCol.rg).rgb, k2=texture2D(tNoise,q*1.3).rgb; n=normalize(n+(k2.gbr-.5)*.7);
  vec3 c=vCol.rgb*(.62+.55*k.r)*(.75+.4*k2.r); float tf=vCol.a*smoothstep(.35,.7,vO.y+.4*k.r); c=mix(c,vec3(.05,.12,.022)*(.5+k2.g*1.4),tf); c*=mix(.35,1.,sat(vWp.y*3.5+.25));
  vec3 e=vec3(0.); if(vT.x>0.){ float v=smoothstep(.80,.97,k.b); e=ramp(vec3(1.,.38,.08),sat(v*vT.x*(1.1-vT.y*1.6)))*uGain; }
  gl_FragColor=vec4(c*envLight(vWp,n)+e,1.); ${OUT} }` });
    super(cap, 0, g, m);
  }
}
