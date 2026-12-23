/** Ground decals and shock rings: two instanced quad pools. */
import * as THREE from 'three';
import { COMMON, OUT, PREMUL, Ring, rnd, shared } from './core';
const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); return g; };
export const DEC = { CRACK: 2, SCORCH: 3, CRATER: 0, SKID: 1 } as const;
export class Decals {
  mesh: THREE.Mesh; ring: Ring; time = 0;
  constructor(cap: number) {
    const g = quad(); this.ring = new Ring(cap, 16, g, [['iA', 4], ['iB', 4], ['iC', 4], ['iD', 4]]);
    const m = new THREE.ShaderMaterial({ uniforms: shared(), ...PREMUL, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, vertexShader: COMMON + /* glsl */`
in vec4 iA,iB,iC,iD; out vec2 vUv; out vec2 vQ; flat out vec4 vC; flat out vec4 vT; out vec3 vW;
void main(){ float t=uTime-iA.w, u=t/iB.w; if(u<0.||u>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; } float c=cos(iB.y), s=sin(iB.y); vec3 p=position; p.xz*=vec2(iB.x,iB.x*iD.w); p.xz=mat2(c,-s,s,c)*p.xz; vW=iA.xyz+p; vW.y+=.018;
  vQ=position.xz; vec2 q=vec2(position.x,-position.z)*.5+.5; vUv=(vec2(mod(iB.z,2.),floor(iB.z*.5))+q*.99+.005)*.5; vC=iC; vT=vec4(t,u,iD.xy); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
      fragmentShader: COMMON + /* glsl */`in vec2 vUv; in vec2 vQ; flat in vec4 vC; flat in vec4 vT; in vec3 vW; uniform sampler2D tDec;
void main(){ vec3 d=texture2D(tDec,vUv).rgb; float gr=smoothstep(0.,.16,vT.x/max(vT.z,.01)*1.25-d.b); float n=texture2D(tNoise,vW.xz*.7).r; float fade=1.-smoothstep(.55,1.,vT.y+(n-.5)*.35); float a=d.r*gr*fade*vC.a; float cool=max(1.-vT.x/max(vT.w,.01),0.);
  float pl=.75+.25*sin(uTime*9.+n*20.); vec3 e=ramp(vC.rgb,sat(d.g*gr*(cool*1.25)*pl))*uGain*step(.001,vT.w)*smoothstep(0.,.1,cool); a*=smoothstep(90.,50.,distance(cameraPosition,vW)); if(a+dot(e,vec3(1.))<.004) discard;
  vec3 soil=vec3(.045,.032,.022)*(.5+n)*(uAmbT+uSunC*.3183*max(uSun.y,0.)); gl_FragColor=vec4(soil*a+e,a); ${OUT} }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; this.mesh.visible = false;
  }
  /** glow = seconds the hot part keeps glowing, grow = seconds to spread, aspect squashes z */
  add(x: number, z: number, r: number, kind: number, c: THREE.Color, o: number, life: number, grow = .15, glow = 0, rot = rnd() * 6.28, aspect = 1, delay = 0) {
    const k = this.ring.next(this.time + delay + life), d = this.ring.data; d[k] = x; d[k + 1] = 0; d[k + 2] = z; d[k + 3] = this.time + delay; d[k + 4] = r; d[k + 5] = rot; d[k + 6] = kind; d[k + 7] = life; d[k + 8] = c.r; d[k + 9] = c.g; d[k + 10] = c.b; d[k + 11] = o; d[k + 12] = grow; d[k + 13] = glow; d[k + 14] = 0; d[k + 15] = aspect;
  }
  tick(t: number) { this.time = t; const on = t < this.ring.until; this.mesh.visible = on; if (on) this.ring.flush(); }
  reset() { this.ring.clear(); this.mesh.visible = false; }
}
export const WAVE = { ENERGY: 0, DUST: 1, AIR: 2, STAR: 3, WATER: 4 } as const;
export class Waves {
  mesh: THREE.Mesh; ring: Ring; time = 0;
  constructor(cap: number) {
    const g = quad(); this.ring = new Ring(cap, 16, g, [['iA', 4], ['iB', 4], ['iC', 4], ['iD', 4]]);
    const m = new THREE.ShaderMaterial({ uniforms: shared(), ...PREMUL, side: THREE.DoubleSide, vertexShader: COMMON + /* glsl */`
in vec4 iA,iB,iC,iD; out vec2 vQ; flat out vec4 vC; flat out vec4 vT; out vec3 vW;
void main(){ float t=uTime-iA.w, u=t/iB.w; if(u<0.||u>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; } float r=mix(iB.x,iB.y,1.-pow(1.-u,2.6)); vec3 n=iD.xyz; 
  if(dot(n,n)<.01){ n=normalize(cameraPosition-iA.xyz); } vec3 a=normalize(abs(n.y)<.9?cross(n,vec3(0.,1.,0.)):cross(n,vec3(1.,0.,0.))), b=cross(a,n); vW=iA.xyz+(a*position.x+b*position.z)*r*1.15; vQ=position.xz*1.15; vC=iC; vT=vec4(t,u,iB.z,iD.w); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
      fragmentShader: COMMON + /* glsl */`in vec2 vQ; flat in vec4 vC; flat in vec4 vT; in vec3 vW;
void main(){ float r=length(vQ), u=vT.y, ty=vT.z, th=atan(vQ.y,vQ.x); if(r>1.15) discard; vec2 pn=vec2(th*.4775*2.,r*.55-u*.8)+vT.w; vec3 n=texture2D(tNoise,pn).rgb, n2=texture2D(tNoise,pn*vec2(2.,1.)+.37).rgb; float w=vT.w>0.?.05:.05, q=r+(n.r-.5)*(ty>.5&&ty<1.5?.12:.028), f=1.-u; vec3 c=vec3(0.); float a=0.;
  if(ty<.5){ float edge=exp(-pow((q-.95)/.012,2.)), in_=smoothstep(.62,.95,q)*(1.-smoothstep(.94,.965,q)); c=(sqrt(vC.rgb)*edge*(.7+1.1*n.b)+vC.rgb*in_*in_*(.10+n2.b*n2.b*1.1))*uGain*f*f; }
  else if(ty<1.5){ float d=smoothstep(.55,.9,q)*smoothstep(1.1,.92,q)*(.25+n2.r*1.1); a=d*f*vC.a; c=vC.rgb*(uAmbT*.8+uSunC*.3)*a; }
  else if(ty<2.5){ float e=exp(-pow((q-.93)/.03,2.)); float e2=exp(-pow((q-.80)/.02,2.)); a=(e*.5+e2*.2+smoothstep(.5,.93,q)*step(q,.93)*.10)*f*vC.a*(.4+n.b); c=vC.rgb*(uAmbT*.9+uSunC*.22+.15)*a; a*=.6; }
  else if(ty<3.5){ float fl=exp(-r*r*7.)*1.1+pow(abs(cos(th*3.+vT.w)),60.)*exp(-r*3.2)*.8+pow(abs(cos(th*5.+vT.w*3.)),90.)*exp(-r*4.5)*.5; c=(vC.rgb*fl+vec3(1.,.95,.85)*exp(-r*r*40.))*uGain*2.2*f*f*smoothstep(1.1,.7,r); }
  else { float e=exp(-pow((q-.93)/.018,2.))+exp(-pow((q-.76)/.02,2.))*.5; a=e*f*.38*vC.a*(.4+n.b); c=(uAmbT*.9+uSunC*.25*n.r+vC.rgb*.35*uGain)*a; a*=.5; }
  c*=mix(smoothstep(0.,.15,vW.y),1.,step(.5,ty)*step(ty,1.5)); float nr=smoothstep(.2,1.2,distance(cameraPosition,vW)); gl_FragColor=vec4(c*vC.a*nr,a*nr); ${OUT} }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 22; this.mesh.visible = false;
  }
  /** normal 0,0,0 = face the camera */
  add(x: number, y: number, z: number, nx: number, ny: number, nz: number, r0: number, r1: number, life: number, kind: number, c: THREE.Color, k = 1, a = 1, delay = 0) {
    const i = this.ring.next(this.time + delay + life), d = this.ring.data; d[i] = x; d[i + 1] = y; d[i + 2] = z; d[i + 3] = this.time + delay; d[i + 4] = r0; d[i + 5] = r1; d[i + 6] = kind; d[i + 7] = life; d[i + 8] = c.r * k; d[i + 9] = c.g * k; d[i + 10] = c.b * k; d[i + 11] = a; d[i + 12] = nx; d[i + 13] = ny; d[i + 14] = nz; d[i + 15] = rnd() * 6.28;
  }
  tick(t: number) { this.time = t; const on = t < this.ring.until; this.mesh.visible = on; if (on) this.ring.flush(); }
  reset() { this.ring.clear(); this.mesh.visible = false; }
}
