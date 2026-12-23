/** The match ball (original pinwheel panels), its contact shadow and the ground marker. */
import * as THREE from 'three';
import { BALL_R } from '@ds/shared';
import type { BallState } from '@ds/shared';
import { COMMON, OUT, PREMUL, clamp, shared, smooth, type Assets } from './core';
/** cube-sphere whose 6 faces map to a 3x2 atlas with a gutter; same face order and tan-warp as tools/vfx/textures.py */
function cubeSphere(n: number) {
  const F = [[[0, 0, -1], [0, 1, 0], [1, 0, 0]], [[0, 0, 1], [0, 1, 0], [-1, 0, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, -1, 0]], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]]], p: number[] = [], uv: number[] = [], ix: number[] = [], G = 8 / 512;
  F.forEach(([U, W, N], k) => { const o = p.length / 3; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const u = i / n * 2 - 1, v = j / n * 2 - 1, a = Math.tan(u * Math.PI / 4), b = Math.tan(v * Math.PI / 4), x = a * U[0] + b * W[0] + N[0], y = a * U[1] + b * W[1] + N[1], z = a * U[2] + b * W[2] + N[2], l = Math.hypot(x, y, z); p.push(x / l, y / l, z / l);
    uv.push((k % 3 + G + (u * .5 + .5) * (1 - 2 * G)) / 3, (1 - Math.floor(k / 3) + G + (v * .5 + .5) * (1 - 2 * G)) / 2); if (i < n && j < n) { const a0 = o + j * (n + 1) + i; ix.push(a0, a0 + 1, a0 + n + 2, a0, a0 + n + 2, a0 + n + 1); } } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p.map(x => x * BALL_R), 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); return g;
}
export class Ball {
  mesh: THREE.Mesh; ground: THREE.Mesh; mat: THREE.MeshPhysicalMaterial; q = new THREE.Quaternion(); private dq = new THREE.Quaternion(); private ax = new THREE.Vector3(); private sq = 0; private sv = 0; private sn = new THREE.Vector3(0, 1, 0); private M = new THREE.Matrix4(); private R = new THREE.Matrix4(); private last = new THREE.Vector3(1e9); private u = { uB: { value: new THREE.Vector4() }, uMark: { value: 0 }, uMC: { value: new THREE.Color(1, .86, .5) } };
  constructor(a: Assets) {
    this.mat = new THREE.MeshPhysicalMaterial({ map: a.ballC, normalMap: a.ballN, roughnessMap: a.ballR, roughness: 1, metalness: 0, clearcoat: .22, clearcoatRoughness: .32, emissive: 0xffffff, emissiveMap: a.ballC, emissiveIntensity: .035 }); this.mat.normalScale.setScalar(1.0);
    this.mesh = new THREE.Mesh(cubeSphere(14), this.mat); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.matrixAutoUpdate = false; this.mesh.frustumCulled = false; this.mesh.name = 'ball';
    const g = new THREE.PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2); this.ground = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: shared(this.u), ...PREMUL, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, vertexShader: COMMON + /* glsl */`uniform vec4 uB; out vec2 vQ; void main(){ vQ=position.xz*uB.w; gl_Position=projectionMatrix*viewMatrix*vec4(uB.x+vQ.x,.02,uB.z+vQ.y,1.); }`,
      fragmentShader: COMMON + /* glsl */`uniform vec4 uB; uniform float uMark; uniform vec3 uMC; in vec2 vQ; void main(){ float h=max(uB.y-${BALL_R.toFixed(3)},0.), r=length(vQ), rs=${BALL_R.toFixed(3)}*(1.15+h*.9); float s=exp(-r*r/(rs*rs)*1.6)*.72/(1.+h*2.6); float R=.30+.035*sin(uTime*5.), px=fwidth(r)*1.2; float w=max(.014,px); float ring=smoothstep(w,w*.35,abs(r-R)); float an=atan(vQ.y,vQ.x)+uTime*.8; ring*=smoothstep(.12,.3,abs(fract(an*.63662)-.5)); float dot_=smoothstep(.035+px,.02,r)*.8; float m=(ring+dot_)*uMark*min(.014/w*1.5,1.); if(s+m<.004) discard; gl_FragColor=vec4(uMC*m*(uAmbT*.5+uSunC*.18+.12),max(s*(1.-m),m*.35)); ${OUT} }` }));
    this.ground.frustumCulled = false; this.ground.renderOrder = 3;
  }
  /** v = change of velocity, m/s */
  hit(nx: number, ny: number, nz: number, dv: number) { this.sn.set(nx, ny, nz).normalize(); if (this.sn.lengthSq() < .5) this.sn.set(0, 1, 0); this.sv = Math.min(this.sv, -Math.min(dv, 40) * .30); }
  tick(b: BallState, dt: number, first: boolean, camD: number) {
    const w = b.w, s = Math.hypot(w[0], w[1], w[2]), a = Math.min(s * dt, 2.6); if (a > 1e-5) { this.ax.set(w[0] / s, w[1] / s, w[2] / s); this.dq.setFromAxisAngle(this.ax, a); this.q.premultiply(this.dq).normalize(); }
    // squash: a stiff damped spring along the hit normal (analytic-ish, stable for any dt)
    const n = Math.max(1, Math.ceil(dt * 480)), h = Math.min(dt, .05) / n; for (let i = 0; i < n; i++) { this.sv += (-this.sq * 9000 - this.sv * 70) * h; this.sq += this.sv * h; } this.sq = clamp(this.sq, -.30, .16);
    const k = 1 + this.sq, l = 1 / Math.sqrt(k), nn = this.sn, x = b.p[0], y = b.p[1], z = b.p[2], e = this.M.elements, d = k - l; e[0] = l + d * nn.x * nn.x; e[1] = e[4] = d * nn.x * nn.y; e[2] = e[8] = d * nn.x * nn.z; e[5] = l + d * nn.y * nn.y; e[6] = e[9] = d * nn.y * nn.z; e[10] = l + d * nn.z * nn.z; e[3] = e[7] = e[11] = 0; e[15] = 1; e[12] = e[13] = e[14] = 0;
    this.R.makeRotationFromQuaternion(this.q); this.mesh.matrix.multiplyMatrices(this.M, this.R).setPosition(x, y, z); this.mesh.matrixWorldNeedsUpdate = true;
    const hgt = Math.max(y - BALL_R, 0), sp = Math.hypot(b.v[0], b.v[2]), mk = smooth(.35, 1.1, hgt) * .85 + (first ? .30 * smooth(5, 14, camD) : .12); this.u.uB.value.set(x, y, z, .42 + hgt * .22); this.u.uMark.value = clamp(mk, 0, .85) * (b.owner >= 0 ? .35 : 1) * (sp > 30 ? .5 : 1); this.ground.visible = y < 14;
  }
}
