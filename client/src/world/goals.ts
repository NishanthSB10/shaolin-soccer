/** Goals: thick posts, stanchions and a net simulated as a damped spring sheet (asleep when still, so it is free most of the time). */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GOAL_DEPTH, GOAL_H, GOAL_HALF_W, HALF_L, POST_R, type Frame, type SimEvent } from '@ds/shared';

interface Sheet { o: number; nu: number; nv: number }
export class Goals {
  group = new THREE.Group(); private pos: Float32Array; private rest: Float32Array; private vel: Float32Array; private pin: Uint8Array; private sheets: Sheet[] = []; private geo = new THREE.BufferGeometry(); private energy = 1; private U = { uT: { value: 0 }, uLight: { value: new THREE.Color(1, 1, 1) } };
  constructor(light: THREE.ColorRepresentation) {
    const parts: THREE.BufferGeometry[] = [], tube = (a: number[], b: number[], r: number, seg = 14) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); g.translate(...A.add(B).multiplyScalar(.5).toArray()); parts.push(g); };
    const R = POST_R, W = GOAL_HALF_W + R, H = GOAL_H + R, D = GOAL_DEPTH, top = .95, thin: number[][][] = [];
    for (const s of [-1, 1]) { const X = s * HALF_L; for (const z of [-W, W]) { tube([X, 0, z], [X, H, z], R, 20); const g = new THREE.SphereGeometry(R, 16, 10); g.translate(X, H, z); parts.push(g); thin.push([[X, H, z], [X + s * top, H, z]], [[X + s * top, H, z], [X + s * D, .03, z]], [[X, .03, z], [X + s * D, .03, z]]); } tube([X, H, -W], [X, H, W], R, 20); thin.push([[X + s * D, .03, -W], [X + s * D, .03, W]]); }
    thin.forEach(t => tube(t[0], t[1], .024, 8));
    const m = new THREE.MeshPhysicalMaterial({ color: 0xf4f5f3, roughness: .34, clearcoat: .5, clearcoatRoughness: .2 }); const f = new THREE.Mesh(mergeGeometries(parts.map(p => p.index ? p : p))!, m); f.castShadow = f.receiveShadow = true; this.group.add(f);
    // net sheets: 0 = roof+back (u across, v down the profile), 1/2 = sides
    const P: number[] = [], UV: number[] = [], pin: number[] = [], I: number[] = [];
    const sheet = (nu: number, nv: number, at: (u: number, v: number) => number[], uv: (u: number, v: number) => number[], pinned: (i: number, j: number) => boolean) => { const o = P.length / 3; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { P.push(...at(i / nu, j / nv)); UV.push(...uv(i / nu, j / nv)); pin.push(pinned(i, j) ? 1 : 0); } for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = o + j * (nu + 1) + i; I.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1); } this.sheets.push({ o, nu, nv }); };
    const L2 = Math.hypot(D - top, H), prof = (v: number) => { const l = v * (top + L2); return l < top ? [l, H] : [top + (D - top) * (l - top) / L2, H - (H - .03) * (l - top) / L2]; };
    for (const s of [-1, 1]) {
      const X = s * HALF_L; sheet(26, 18, (u, v) => { const [x, y] = prof(v), sag = Math.sin(Math.PI * u); return [X + s * (x + .1 * sag * Math.max(0, v - .25)), y - .13 * sag * Math.sin(Math.PI * Math.min(1, v * 2.6)) * (v < .39 ? 1 : 0), (u * 2 - 1) * W]; }, (u, v) => [u * W * 2, v * (top + L2)], (i, j) => j === 0 || i === 0 || i === 26 || j === 18);
      for (const z of [-W, W]) sheet(12, 12, (u, v) => { const y = (1 - v) * H, xm = top + (D - top) * v; return [X + s * u * xm, Math.max(.03, y), z + Math.sign(z) * .06 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v)]; }, (u, v) => [u * (top + (D - top) * v), v * H], (i, j) => i === 0 || i === 12 || j === 0 || j === 12);
    }
    this.pos = new Float32Array(P); this.rest = new Float32Array(P); this.vel = new Float32Array(P.length); this.pin = new Uint8Array(pin);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(UV), 2)); this.geo.setIndex(I);
    this.U.uLight.value.set(light); const nm = new THREE.ShaderMaterial({ uniforms: { ...this.U, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) }, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: '#include <fog_pars_vertex>\nvarying vec2 vU; varying vec3 vP; void main(){ vU=uv; vP=position; vec4 mvPosition=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}',
      fragmentShader: `#include <common>\n#include <fog_pars_fragment>\nvarying vec2 vU; varying vec3 vP; uniform vec3 uLight;
void main(){ vec2 g=vU/.115; vec2 c=floor(g); vec2 f=abs(fract(g)-.5); vec2 fw=max(fwidth(g),1e-4); float w=.030; vec2 d=(.5-f); vec2 a=clamp((w-d)/fw+.5,0.,1.)*min(vec2(1.),2.*w/fw+.0); float k=1.-(1.-a.x)*(1.-a.y); float kn=(1.-smoothstep(.05,.075,length(d)))*(1.-smoothstep(.1,.3,max(fw.x,fw.y))); k=max(k,kn);
 vec3 n=normalize(cross(dFdx(vP),dFdy(vP))); float tw=.8+.2*abs(n.x)+.12*sin((vU.x+vU.y)*400.)*step(max(fw.x,fw.y),.12); gl_FragColor=vec4(uLight*tw*(.82+.18*clamp(vP.y/2.5,0.,1.)),k*.93); if(k<.01) discard;\n#include <fog_fragment>\n}` });
    const net = new THREE.Mesh(this.geo, nm); net.frustumCulled = false; net.renderOrder = 3; net.name = 'net'; this.group.add(net);
  }
  onEvent(e: SimEvent) {
    if (e.t === 'bounce' && e.on === 'net') this.push(e.p, [-e.n[0], -e.n[1], -e.n[2]], Math.min(16, 3 + e.speed * .55), .55); else if (e.t === 'goal') this.push(e.p, [Math.sign(e.p[0]), 0, 0], Math.min(14, 3 + e.speed * .35), .9);
    else if (e.t === 'bounce' && e.on === 'post') this.push([Math.sign(e.p[0]) * (HALF_L + 1), 2, e.p[2]], [.4, -.3, .5], 1.6, 2.5);
  }
  private push(p: readonly number[], n: readonly number[], v: number, r: number) { const { rest, vel, pin } = this; for (let i = 0, k = 0; i < rest.length; i += 3, k++) { if (pin[k]) continue; const dx = rest[i] - p[0], dy = rest[i + 1] - p[1], dz = rest[i + 2] - p[2], g = Math.exp(-(dx * dx * .4 + dy * dy + dz * dz) / (r * r)) * v; vel[i] += n[0] * g; vel[i + 1] += n[1] * g; vel[i + 2] += n[2] * g; } this.energy = 1; }
  update(f: Frame) {
    // a ball resting against / flying into the sheet keeps it stretched
    const b = f.state.ball.p, inside = Math.abs(b[0]) > HALF_L + .1 && Math.abs(b[2]) < GOAL_HALF_W + .5 && b[1] < 3; if (this.energy < 1e-4 && !inside) return;
    const { pos, rest, vel, pin } = this; let left = Math.min(f.simDt, .05), en = 0;
    while (left > 1e-5) {
      const dt = Math.min(1 / 90, left); left -= dt; en = 0; const damp = Math.exp(-dt * 2.6);
      for (const s of this.sheets) { const W = s.nu + 1; for (let j = 1; j < s.nv; j++) for (let i = 1; i < s.nu; i++) { const k = s.o + j * W + i; if (pin[k]) continue; const a = k * 3; for (let c = 0; c < 3; c++) { const q = a + c, d = pos[q] - rest[q], nb = (pos[q - 3] - rest[q - 3] + pos[q + 3] - rest[q + 3] + pos[q - W * 3] - rest[q - W * 3] + pos[q + W * 3] - rest[q + W * 3]) * .25; vel[q] = (vel[q] + ((nb - d) * 420 - d * 26) * dt) * damp; } } }
      for (let q = 0; q < pos.length; q++) { if (vel[q] === 0) continue; pos[q] += vel[q] * dt; let d = pos[q] - rest[q]; if (d > .75) { pos[q] = rest[q] + .75; vel[q] *= -.2; } else if (d < -.75) { pos[q] = rest[q] - .75; vel[q] *= -.2; } d = pos[q] - rest[q]; en += vel[q] * vel[q] + d * d * 20; }
      if (inside) { const R = .16; for (let q = 0, k = 0; q < pos.length; q += 3, k++) { if (pin[k]) continue; const dx = pos[q] - b[0], dy = pos[q + 1] - b[1], dz = pos[q + 2] - b[2], d2 = dx * dx + dy * dy + dz * dz; if (d2 < R * R) { const d = Math.sqrt(d2) + 1e-4, m = (R - d) / d; pos[q] += dx * m; pos[q + 1] += dy * m; pos[q + 2] += dz * m; en += .01; } } }
    }
    this.energy = en; (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
  dispose() { this.group.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material)?.dispose?.(); }); }
}
