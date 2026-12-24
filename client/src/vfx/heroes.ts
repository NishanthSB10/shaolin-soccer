/** The big single meshes: flame dragon, chi palm, whirlwind, energy sheath around the ball. One draw call each, hidden when idle. */
import * as THREE from 'three';
import { COMMON, OUT, PREMUL, clamp, shared } from './core';

const HIST = 512, SEG = 96, GAP = .09;
/** A serpentine dragon that follows a recorded path. Feed the head with `lead`, it coils around that path. */
export class Dragon {
  mesh: THREE.Mesh; on = false; diss = 1; scale = .62; amp = 0; ampTo = 0; private h = new Float32Array(HIST * 3); private n = 0; private hd = 0; private lx = 0; private ly = 0; private lz = 0; private d = new Float32Array(SEG * 3 * 4); private tex: THREE.DataTexture; private u; phase = 0; private tmp = new Float32Array(SEG * 3); readonly length: number;
  constructor(geo: THREE.BufferGeometry, color: THREE.Color) {
    this.length = 8.7; this.tex = new THREE.DataTexture(this.d, SEG, 3, THREE.RGBAFormat, THREE.FloatType); this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.u = { tP: { value: this.tex }, uScale: { value: .62 }, uDiss: { value: 1 }, uCol: { value: color }, uHead: { value: new THREE.Vector3() }, uLen: { value: this.length } };
    const m = new THREE.ShaderMaterial({ uniforms: shared(this.u), ...PREMUL, depthWrite: true, side: THREE.DoubleSide, vertexShader: COMMON + /* glsl */`
in float part; uniform highp sampler2D tP; uniform float uScale,uLen; out vec3 vN; out vec3 vW; out vec2 vUv; out float vS; flat out float vPart; out vec3 vL;
vec3 F(int i,int r){ return texelFetch(tP,ivec2(i,r),0).xyz; }
void main(){ vec3 p=position; float s=max(-p.z,0.), pt=floor(part+.5); if(pt>2.5&&pt<3.5&&s<1.3){ float k=uv.y*uv.y; p.xy+=vec2(sin(uTime*11.+p.z*5.+p.y*9.),cos(uTime*9.+p.z*4.+p.x*8.))*.07*k; }
  float f=clamp(s*uScale/${GAP.toFixed(3)},0.,${(SEG - 1).toFixed(1)}); int i=int(f), j=min(i+1,${SEG - 1}); float k=f-float(i); vec3 c=mix(F(i,0),F(j,0),k), N=normalize(mix(F(i,1),F(j,1),k)), T=normalize(mix(F(i,2),F(j,2),k)), B=normalize(cross(N,T)); N=cross(T,B);
  c+=T*max(p.z,0.)*uScale; vW=c+(B*p.x+N*p.y)*uScale; vec3 n=normal; vN=normalize(B*n.x+N*n.y+T*n.z); vUv=uv; vS=-p.z; vPart=pt; vL=p; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
      fragmentShader: COMMON + /* glsl */`in vec3 vN; in vec3 vW; in vec2 vUv; in float vS; flat in float vPart; in vec3 vL; uniform float uDiss,uLen; uniform vec3 uCol;
void main(){ float dc=distance(cameraPosition,vW); vec3 v=(cameraPosition-vW)/dc, n=normalize(vN); if(!gl_FrontFacing) n=-n; float fr=1.-sat(dot(n,v)); vec2 fl=vec2(vUv.x*2.,vS*.38+uTime*1.5); vec3 a=texture2D(tNoise,fl).rgb, b=texture2D(tNoise,fl*vec2(1.7,2.3)+vec2(.3,uTime*.9)).rgb; float h; vec3 body=vec3(0.); float al=1., tail=sat(vS/uLen);
  if(vPart<.5){ vec2 q=vec2(vUv.x*14.,vS*8.5); if(vS<.42) q=vec2(atan(vL.x,vL.y)*2.6,vS*11.); float row=floor(q.y), fy=q.y-row; vec2 c=vec2(fract(q.x+mod(row-1.,2.)*.5)-.5,fy+1.); float ds=length(c/vec2(.56,1.62)); if(ds>1.){ c=vec2(fract(q.x+mod(row,2.)*.5)-.5,fy); ds=length(c/vec2(.56,1.62)); } float sc=.35+.65*smoothstep(1.,.3,ds); float gap=smoothstep(.70,.98,ds); 
    float belly=smoothstep(.12,.05,abs(fract(vUv.x)-.0))+smoothstep(.12,.05,abs(vUv.x-1.)); float rib=smoothstep(.25,.0,abs(fract(vS*7.)-.5)); h=.12+.30*a.r*a.r+gap*(.16+.52*b.r)+fr*fr*.55; h=mix(h,.30+.3*rib*b.r,belly*.6*step(.42,vS)); body=vec3(.055,.018,.012)*sc*envLight(vW,n); }
  else if(vPart<1.5){ h=.98; }
  else if(vPart<2.5){ h=.50+.25*fr; body=vec3(1.,.75,.45)*.35*envLight(vW,n); }
  else if(vPart<3.5){ float e=vUv.y; float q=(1.-e)*1.05-(b.r*.6+a.b*.35)*(.25+e); h=sat(.40+q*.62); al=smoothstep(-.34,.02,q); }
  else { h=.74+.2*b.r; }
  /* inside of the mouth glows */ if(vPart<.5&&vL.z>.1&&abs(vL.x)<.12&&vL.y<-.06&&vL.y>-.45) h=max(h,.62*smoothstep(.13,.05,abs(vL.x)));
  float er=a.r*.6+b.r*.4; float edge=er-mix(-.2,1.1,uDiss+tail*tail*.30*(1.-uDiss)); if(edge<0.) discard; h=max(h,smoothstep(.10,.0,edge)*.85); al*=mix(.93,.62,tail)*smoothstep(.35,1.6,dc)*smoothstep(-.02,.12,vW.y); if(al<.02) discard;
  vec3 c=ramp(uCol,sat(h))*uGain*1.12+body; gl_FragColor=vec4(c*al,al*(.94-.45*h)); ${OUT} }` });
    this.mesh = new THREE.Mesh(geo, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; this.mesh.visible = false;
  }
  begin(x: number, y: number, z: number) { this.n = 0; this.hd = 0; this.on = true; this.diss = 1; this.push(x, y, z); this.lx = x; this.ly = y; this.lz = z; }
  private push(x: number, y: number, z: number) { this.hd = (this.hd + 1) % HIST; const o = this.hd * 3; this.h[o] = x; this.h[o + 1] = y; this.h[o + 2] = z; if (this.n < HIST) this.n++; }
  /** new head position (resampled every GAP metres) */
  lead(x: number, y: number, z: number) {
    let dx = x - this.lx, dy = y - this.ly, dz = z - this.lz, d = Math.hypot(dx, dy, dz); if (d > 12) { this.begin(x, y, z); return; } if (d < GAP) return; const k = GAP / d; dx *= k; dy *= k; dz *= k; for (; d >= GAP; d -= GAP) { this.lx += dx; this.ly += dy; this.lz += dz; this.push(this.lx, this.ly, this.lz); }
  }
  /** steer by the drawn head (coil removed) when it flies free */
  free(x: number, y: number, z: number) { const o = this.hd * 3, d = this.d; this.lead(this.h[o] + x - d[0], this.h[o + 1] + y - d[1], this.h[o + 2] + z - d[2]); }
  point(s: number, out: THREE.Vector3) { const o = clamp(Math.floor(s / GAP), 0, SEG - 1) * 4; return out.set(this.d[o], this.d[o + 1], this.d[o + 2]); }
  tick(dt: number) {
    this.mesh.visible = this.on && this.diss < 1; if (!this.mesh.visible) return; this.phase += dt * 7; this.amp += (this.ampTo - this.amp) * Math.min(1, dt * 6);
    const h = this.h, d = this.d, W = SEG * 4; let nx = 0, ny = 1, nz = 0, px = 0, py = 0, pz = 0;
    for (let i = 0; i < SEG; i++) {
      const k = Math.min(i, this.n - 1), o = ((this.hd - k + HIST) % HIST) * 3, k0 = Math.max(k - 4, 0), k1 = Math.min(k + 4, this.n - 1), a = ((this.hd - k0 + HIST) % HIST) * 3, b = ((this.hd - k1 + HIST) % HIST) * 3; let tx = h[a] - h[b], ty = h[a + 1] - h[b + 1], tz = h[a + 2] - h[b + 2], l = Math.hypot(tx, ty, tz); if (l < 1e-4) { tx = 1; ty = tz = 0; l = 1; } tx /= l; ty /= l; tz /= l;
      let q = nx * tx + ny * ty + nz * tz; nx -= tx * q; ny -= ty * q; nz -= tz * q; q = Math.hypot(nx, ny, nz) || 1; nx /= q; ny /= q; nz /= q; const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      const s = i * GAP, w = this.amp * Math.min(1, s / 1.6) * (1 - .35 * i / SEG), f = this.phase - s * 1.55, c = Math.cos(f) * w, e = Math.sin(f) * w; px = h[o] + nx * c + bx * e; py = Math.max(h[o + 1] + ny * c + by * e, .20); pz = h[o + 2] + nz * c + bz * e; const j = i * 4; d[j] = px; d[j + 1] = py; d[j + 2] = pz;
    }
    // round off kinks (the path turns sharply where the ball leaves the foot)
    for (let pass = 0, t = this.tmp; pass < 2; pass++) { for (let i = 0; i < SEG; i++) { const r = Math.min(5, i, SEG - 1 - i); let x = 0, y = 0, z = 0; for (let j = i - r; j <= i + r; j++) { const o = j * 4; x += d[o]; y += d[o + 1]; z += d[o + 2]; } const q = 1 / (2 * r + 1), o = i * 3; t[o] = x * q; t[o + 1] = y * q; t[o + 2] = z * q; } for (let i = 0; i < SEG; i++) { d[i * 4] = t[i * 3]; d[i * 4 + 1] = t[i * 3 + 1]; d[i * 4 + 2] = t[i * 3 + 2]; } }
    // frames of the coiled curve: the back of the dragon stays up as far as possible
    nx = 0; ny = 1; nz = 0;
    for (let i = 0; i < SEG; i++) {
      const a = Math.max(i - 1, 0) * 4, b = Math.min(i + 1, SEG - 1) * 4, j = i * 4; let tx = d[a] - d[b], ty = d[a + 1] - d[b + 1], tz = d[a + 2] - d[b + 2], l = Math.hypot(tx, ty, tz); if (l < 1e-4) { tx = d[W * 2 + Math.max(j - 4, 0)] || 1; ty = d[W * 2 + Math.max(j - 4, 0) + 1]; tz = d[W * 2 + Math.max(j - 4, 0) + 2]; l = Math.hypot(tx, ty, tz) || 1; } tx /= l; ty /= l; tz /= l;
      ny += .10; let q = nx * tx + ny * ty + nz * tz; nx -= tx * q; ny -= ty * q; nz -= tz * q; q = Math.hypot(nx, ny, nz) || 1; nx /= q; ny /= q; nz /= q; d[W + j] = nx; d[W + j + 1] = ny; d[W + j + 2] = nz; d[W * 2 + j] = tx; d[W * 2 + j + 1] = ty; d[W * 2 + j + 2] = tz;
    }
    this.tex.needsUpdate = true; this.u.uScale.value = this.scale; this.u.uDiss.value = this.diss;
  }
  stop() { this.on = false; this.mesh.visible = false; this.diss = 1; }
}

export interface PalmI { p: THREE.Vector3; yaw: number; pitch: number; size: number; t: number; life: number; hitX: number; hitY: number; hitT: number; grow: number; vx: number; vy: number; vz: number }
/** Giant translucent hand with engraved lines. Up to two at once. */
export class Palms {
  mesh: THREE.InstancedMesh; list: PalmI[] = [0, 1].map(() => ({ p: new THREE.Vector3(), yaw: 0, pitch: 0, size: 3, t: 1, life: 0, hitX: 0, hitY: .35, hitT: 9, grow: .16, vx: 0, vy: 0, vz: 0 })); private a: THREE.InstancedBufferAttribute; private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private s = new THREE.Vector3(); private M = new THREE.Matrix4();
  constructor(geo: THREE.BufferGeometry, green: THREE.Color, gold: THREE.Color) {
    const g = geo.clone(); g.setAttribute('iS', this.a = new THREE.InstancedBufferAttribute(new Float32Array(8), 4)); this.a.setUsage(THREE.DynamicDrawUsage);
    const m = new THREE.ShaderMaterial({ uniforms: shared({ uG: { value: green }, uO: { value: gold } }), ...PREMUL, depthWrite: true, side: THREE.DoubleSide, vertexShader: COMMON + /* glsl */`
in vec4 iS; out vec3 vN; out vec3 vW; out vec3 vL; out float vNz; flat out vec4 vS; void main(){ vNz=abs(normalize(normal).z); vS=iS; vL=position; vec3 p=position; p*=1.+.012*sin(uTime*7.+p.y*6.); float r=length(p.xy-iS.zw), w=iS.y*3.2; p.z-=.10*exp(-pow((r-w)*7.,2.))*exp(-iS.y*2.5); vec4 q=instanceMatrix*vec4(p,1.); vW=q.xyz; vN=mat3(instanceMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*q; }`,
      fragmentShader: COMMON + /* glsl */`in vec3 vN; in vec3 vW; in vec3 vL; in float vNz; flat in vec4 vS; uniform sampler2D tPalm; uniform vec3 uG,uO;
void main(){ float dc=distance(cameraPosition,vW); vec3 v=(cameraPosition-vW)/dc, n=normalize(vN); if(dot(n,v)<0.) n=-n; float f=1.-sat(dot(n,v)), fr=f*f; vec3 t=texture2D(tPalm,vL.xy*.5+.5).rgb; t.rg*=smoothstep(.18,.55,vNz); vec3 a=texture2D(tNoise,vL.xy*.55+vec2(0.,-uTime*.35)).rgb, b=texture2D(tNoise,vL.xy*1.3+vec2(uTime*.2,uTime*-.55)).rgb;
  float age=vS.x; float r=length(vL.xy-vec2(-.015,.32)); float show=age<1.?smoothstep(0.,.22,age*1.75+.0-r-(a.r-.5)*.35):1.; float gone=age>1.?smoothstep(-.12,.12,(2.-age)*1.35-.12-(a.r*.7+b.r*.3)):1.; float al=show*gone; float edge=(1.-show)*step(.01,show)+(1.-gone)*step(.01,gone);
  al*=smoothstep(-.52,.02,vL.y+(a.r-.5)*.25)*smoothstep(.0,.35,vW.y)*smoothstep(.4,1.8,dc); if(al<.01) discard; float w=vS.y*3.2, rp=length(vL.xy-vS.zw); float rip=(exp(-pow((rp-w)*17.,2.))+.5*exp(-pow((rp-w*.6)*22.,2.)))*exp(-vS.y*2.6);
  float veins=pow(b.b,3.)*t.b; vec3 c=uG*(.07+.42*fr+.20*a.r*t.b+veins*.45)+uO*(t.r*t.r*1.35+t.r*.12+fr*fr*.12)+mix(uO,uG,.35)*rip*.9+uO*edge*1.5; vec3 h=normalize(uSun+v); c+=uSunC*pow(max(dot(n,h),0.),50.)*.35; float op=.30+.28*fr+t.r*.30+rip*.3; gl_FragColor=vec4(c*uGain*al,op*al); ${OUT} }` });
    this.mesh = new THREE.InstancedMesh(g, m, 2); this.mesh.frustumCulled = false; this.mesh.renderOrder = 21; this.mesh.visible = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  /** palm facing yaw. size = fingertip height above the wrist, metres */
  spawn(x: number, y: number, z: number, yaw: number, pitch: number, size: number, life: number) { const a = this.list[0].life - this.list[0].t < this.list[1].life - this.list[1].t ? this.list[0] : this.list[1]; a.p.set(x, y, z); a.yaw = yaw; a.pitch = pitch; a.size = size; a.t = 0; a.life = life; a.hitT = 9; a.vx = a.vy = a.vz = 0; a.hitX = 0; a.hitY = .32; return a; }
  tick(dt: number) {
    let on = false; const A = this.a.array as Float32Array;
    for (let i = 0; i < 2; i++) { const a = this.list[i]; a.t += dt; a.hitT += dt; const live = a.t < a.life; on ||= live; const k = Math.min(1, a.t / a.grow), gr = 1 - Math.pow(1 - k, 3) + Math.sin(k * Math.PI) * .10, sz = live ? a.size * (.35 + .65 * gr) : 0; a.p.x += a.vx * dt; a.p.y += a.vy * dt; a.p.z += a.vz * dt;
      const out = .38; A[i * 4] = a.t < a.life - out ? Math.min(.999, a.t / (a.grow * 2.2)) : 1 + Math.min(1, (a.t - a.life + out) / out); A[i * 4 + 1] = a.hitT; A[i * 4 + 2] = a.hitX; A[i * 4 + 3] = a.hitY; this.e.set(a.pitch, a.yaw, 0); this.q.setFromEuler(this.e); this.s.setScalar(Math.max(sz, 1e-4)); this.M.compose(a.p, this.q, this.s); this.mesh.setMatrixAt(i, this.M); }
    this.mesh.visible = on; if (on) { this.a.needsUpdate = true; this.mesh.instanceMatrix.needsUpdate = true; }
  }
  reset() { for (const a of this.list) a.t = a.life = 0; this.mesh.visible = false; }
}

/** Whirlwind: nested funnel shells with streaking dust, bends over towards the top */
export class Cyclone {
  mesh: THREE.Mesh; u = { uPos: { value: new THREE.Vector3() }, uH: { value: 4 }, uR: { value: 1 }, uK: { value: 0 }, uCol: { value: new THREE.Color() }, uLean: { value: new THREE.Vector3() } }; to = 0; k = 0;
  constructor(color: THREE.Color) {
    this.u.uCol.value.copy(color); const g = new THREE.InstancedBufferGeometry(), A = 40, B = 20, p: number[] = [], ix: number[] = []; for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) { p.push(i / A, j / B, 0); if (i < A && j < B) { const a = j * (A + 1) + i; ix.push(a, a + 1, a + A + 1, a + 1, a + A + 2, a + A + 1); } } g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.instanceCount = 3; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const m = new THREE.ShaderMaterial({ uniforms: shared(this.u), ...PREMUL, side: THREE.DoubleSide, vertexShader: COMMON + /* glsl */`uniform vec3 uPos,uLean; uniform float uH,uR; out vec2 vU; out vec3 vN; out vec3 vW; flat out float vI;
void main(){ float i=float(gl_InstanceID), h=position.y, a=position.x*6.28318; float r=uR*(.30+.10*sin(h*9.-uTime*7.+i*2.)+.95*pow(h,1.5))*(.55+.38*i); vec3 d=vec3(cos(a),0.,sin(a)); vec3 c=uPos+vec3(0.,h*uH,0.)+uLean*h*h+vec3(sin(uTime*5.+h*4.),0.,cos(uTime*4.3+h*4.4))*.16*h*uR; vW=c+d*r; vN=d; vU=vec2(position.x,h); vI=i; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
      fragmentShader: COMMON + /* glsl */`uniform vec3 uCol; uniform float uK,uH; in vec2 vU; in vec3 vN; in vec3 vW; flat in float vI;
void main(){ float dc=distance(cameraPosition,vW); vec3 v=(cameraPosition-vW)/dc; float nv=abs(dot(normalize(vN),v)); vec2 q=vec2(vU.x*2.+uTime*(1.9-.45*vI)+vU.y*1.3, vU.y*(1.1+.4*vI)-uTime*.35+vI*.37); vec3 n=texture2D(tNoise,q*vec2(1.,.8)).rgb, s=texture2D(tNoise,vec2(q.x*.5,q.y*3.4)).rgb;
  float a=smoothstep(.40,.85,n.r*.55+s.b*.55)*(.35+.65*s.r); a*=smoothstep(0.,.10,vU.y)*smoothstep(1.,.62,vU.y)*smoothstep(.05,.5,nv)*uK*smoothstep(.6,2.2,dc)*(.75-.17*vI); if(a<.004) discard; vec3 l=envLight(vW,normalize(vN))*.5+envLight(vW,-normalize(vN))*.4; vec3 c=mix(vec3(.62,.70,.74),uCol,.35)*l+uCol*pow(s.b,4.)*.7*uGain*uK; gl_FragColor=vec4(c*a,a*.8); ${OUT} }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 19; this.mesh.visible = false;
  }
  tick(dt: number) { this.k += clamp(this.to - this.k, -dt * 2.4, dt * 5); this.u.uK.value = this.k; this.mesh.visible = this.k > .01; }
}

/** Teardrop of plasma streaming around the ball (fire pearl, meteor, stone shell, water jet) */
export class Sheath {
  mesh: THREE.Mesh; k = 0; to = 0; u = { uCol: { value: new THREE.Color() }, uP: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3(1, 0, 0) }, uR: { value: .3 }, uLen: { value: 1.5 }, uK: { value: 0 }, uKind: { value: 0 } };
  constructor() {
    const g = new THREE.SphereGeometry(1, 32, 24); const m = new THREE.ShaderMaterial({ uniforms: shared(this.u), ...PREMUL, side: THREE.DoubleSide, vertexShader: COMMON + /* glsl */`uniform vec3 uP,uDir; uniform float uR,uLen; out vec3 vL; out vec3 vN; out vec3 vW;
void main(){ vec3 T=uDir, B=normalize(abs(T.y)<.95?cross(T,vec3(0.,1.,0.)):vec3(1.,0.,0.)), N=cross(B,T); vec3 q=position; float b=max(-q.y,0.); float fl=1.; vec3 p=q*uR; p.xz*=1.-.55*b*b; p.y-=b*b*uLen; p.xz*=1.+.22*b*sin(b*8.-uTime*30.+atan(q.x,q.z)*3.); vL=q; vW=uP+B*p.x+T*p.y+N*p.z; vN=normalize(B*q.x+T*(q.y+b*.0)+N*q.z); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
      fragmentShader: COMMON + /* glsl */`uniform vec3 uCol; uniform float uK,uKind; in vec3 vL; in vec3 vN; in vec3 vW;
void main(){ float dc=distance(cameraPosition,vW); vec3 v=(cameraPosition-vW)/dc, n=normalize(vN); float nv=abs(dot(n,v)), b=max(-vL.y,0.), an=atan(vL.x,vL.z)*.1592; vec3 a=texture2D(tNoise,vec2(an*2.,b*.45-vL.y*.1+uTime*2.2)).rgb, c=texture2D(tNoise,vec2(an*3.+.4,b*.8+uTime*3.4)).rgb; float rim=pow(1.-nv,1.6);
  float fr=max(vL.y,0.); float h=sat(rim*(.62-.30*fr)*(.35+c.r*1.1)+.16-b*.75+(a.r*.5+c.r*.35-.42)*1.2*(b+.35)); float al=smoothstep(.05,.45,h)*uK*smoothstep(0.,.12,vW.y)*smoothstep(.3,1.2,dc); if(al<.004) discard; vec3 col=ramp(uCol,h*(1.-b*.3))*uGain*1.25; gl_FragColor=vec4(col*al,al*.25*h); ${OUT} }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 24; this.mesh.visible = false;
  }
  tick(dt: number) { this.k += clamp(this.to - this.k, -dt * 5, dt * 9); this.u.uK.value = this.k; this.mesh.visible = this.k > .01; }
}
