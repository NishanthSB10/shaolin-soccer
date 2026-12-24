/** Chi barrier: not drawn at all until something hits it; then a hex lattice lights up around the impact with a travelling ripple. */
import * as THREE from 'three';
import { GOAL_H, GOAL_HALF_W, HALF_L, HALF_W, WALL_H, type Frame, type SimEvent } from '@ds/shared';
const N = 6;
export class Barrier {
  mesh: THREE.Mesh; private hits = Array.from({ length: N }, () => new THREE.Vector4(0, 0, 0, 99)); private pow = new Array<number>(N).fill(0); private i = 0; private wr = 0;
  private U = { uHit: { value: this.hits }, uPow: { value: this.pow }, uCol: { value: new THREE.Color(.06, .55, 1) }, uCol2: { value: new THREE.Color(1, .50, .08) } };
  constructor() {
    const g = new THREE.BufferGeometry(), x = HALF_L + .12, z = HALF_W + .12, h = WALL_H, P: number[] = [], C: number[] = [], I: number[] = [];
    const quad = (a: number[], b: number[], u0: number, len: number) => { const o = P.length / 3; P.push(a[0], 0, a[1], b[0], 0, b[1], b[0], h, b[1], a[0], h, a[1]); C.push(u0, 0, u0 + len, 0, u0 + len, h, u0, h); I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    quad([-x, -z], [x, -z], 0, 2 * x); quad([x, -z], [x, z], 100, 2 * z); quad([x, z], [-x, z], 200, 2 * x); quad([-x, z], [-x, -z], 300, 2 * z);
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(C, 2)); g.setIndex(I);
    const m = new THREE.ShaderMaterial({ uniforms: this.U, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 vP; varying vec2 vU; void main(){ vP=position; vU=uv; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 vP; varying vec2 vU; uniform vec4 uHit[${N}]; uniform float uPow[${N}]; uniform vec3 uCol,uCol2;
float hx(vec2 p,out vec2 id){ const vec2 s=vec2(1.,1.7320508); vec4 hC=floor(vec4(p,p-vec2(.5,1.))/s.xyxy)+.5; vec4 h=vec4(p-hC.xy*s,p-(hC.zw+.5)*s); vec4 r=dot(h.xy,h.xy)<dot(h.zw,h.zw)?vec4(h.xy,hC.xy):vec4(h.zw,hC.zw+.5); id=r.zw; vec2 q=abs(r.xy); return max(dot(q,s*.5),q.x); }
void main(){
  if(abs(vP.x)>${(HALF_L).toFixed(1)}&&abs(vP.z)<${GOAL_HALF_W.toFixed(2)}&&vP.y<${GOAL_H.toFixed(2)}) discard;
  vec2 id; float h=hx(vU*1.7,id), rnd=fract(sin(dot(id,vec2(12.98,78.23)))*43758.5); float fw=fwidth(vU.x)*1.7; float line=smoothstep(.455-fw,.495,h), cell=smoothstep(.1,.5,h); vec3 c=vec3(0.);
  for(int i=0;i<${N};i++){ float t=uHit[i].w; if(t>1.6||uPow[i]<=0.) continue; float d=distance(vP,uHit[i].xyz), k=uPow[i]; float R=t*(7.+9.*k), fade=exp(-t*2.6); float ring=exp(-pow((d-R)/(.35+t*.9),2.)); float core=exp(-d*d/(.5+1.6*k+t*3.)); float spark=step(.62,fract(rnd*7.+t*1.4))*core;
    vec3 cc=mix(uCol,uCol2,k*k*.75); c+=cc*fade*k*((line*1.8+cell*.2)*(ring*.9+core*1.5)+ring*.12+spark*.35+core*core*exp(-t*9.)*2.2); }
  float a=max(c.r,max(c.g,c.b)); if(a<.003) discard; gl_FragColor=vec4(c*1.25,1.); }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; this.mesh.visible = false; this.mesh.name = 'barrier';
  }
  hit(x: number, y: number, z: number, k: number) { const i = this.i = (this.i + 1) % N; this.hits[i].set(x, y, z, 0); this.pow[i] = Math.max(.18, Math.min(1, k)); this.mesh.visible = true; }
  onEvent(e: SimEvent) { if (e.t === 'bounce' && e.on === 'wall') this.hit(e.p[0], e.p[1], e.p[2], e.speed / 34); }
  update(f: Frame) {
    this.wr -= f.simDt; if (this.wr <= 0) { this.wr = .11; for (const p of f.state.players) if (p.act === 'wallrun' || p.wall > 0) { const nx = HALF_L - Math.abs(p.p[0]) < HALF_W - Math.abs(p.p[2]); this.hit(nx ? Math.sign(p.p[0]) * (HALF_L + .1) : p.p[0], p.p[1] + .15, nx ? p.p[2] : Math.sign(p.p[2]) * (HALF_W + .1), .32); } }
    if (!this.mesh.visible) return; let on = false; for (const h of this.hits) { h.w += f.simDt; if (h.w < 1.6) on = true; } this.mesh.visible = on;
  }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
