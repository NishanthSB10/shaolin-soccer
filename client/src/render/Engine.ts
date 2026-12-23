/** OWNER: RENDER. Placeholder. */
import * as THREE from 'three';
import type { IEngine, Look, Quality } from '../contracts';
export class Engine implements IEngine {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(75, 1, 0.05, 900); quality: Quality = 'high';
  shakeOffset = new THREE.Vector3(); shakeRot = new THREE.Euler(); private cbs = new Set<(q: Quality) => void>(); private ms = 16;
  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true; this.resize(); addEventListener('resize', () => this.resize());
  }
  setQuality(q: Quality | 'auto') { this.quality = q === 'auto' ? 'high' : q; this.cbs.forEach(c => c(this.quality)); }
  onQuality(cb: (q: Quality) => void) { this.cbs.add(cb); return () => { this.cbs.delete(cb); }; }
  setLook(_l: Partial<Look>) {}
  fx = { shake() {}, flash() {}, radialBlur() {}, chroma() {}, shockwave() {}, speed() {}, slowmo() {} } as IEngine['fx'];
  resize() { const w = innerWidth, h = innerHeight; this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  render(dt: number) { this.ms += (dt * 1000 - this.ms) * 0.05; this.renderer.render(this.scene, this.camera); }
  stats() { const i = this.renderer.info.render; return { fps: 1000 / this.ms, ms: this.ms, calls: i.calls, tris: i.triangles, quality: this.quality }; }
}
