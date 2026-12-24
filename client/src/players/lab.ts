/** Dev only: neutral light studio for looking at players. Driven by tools/players/lab.mjs (window.__lab). Not part of the build. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CharId, Frame, MatchState, PlayerState, Team } from '@ds/shared';
import { loadAll, chars, clips } from './assets';
import { fakePlayer } from './fake';
import { Players } from './index';
import { PlayerView, setQuality } from './view';
console.log('lab start');
const canvas = document.getElementById('c') as HTMLCanvasElement, R = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color('#8fa3b0'); const pm = new THREE.PMREMGenerator(R); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .55;
const sun = new THREE.DirectionalLight('#fff1dd', 3.2); sun.position.set(4, 7, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 20 }); sun.shadow.bias = -.0004; sun.shadow.normalBias = .02; scene.add(sun, sun.target); const rim = new THREE.DirectionalLight('#a9cbff', 1.1); rim.position.set(-5, 4, -6); scene.add(rim);
const g = document.createElement('canvas'); g.width = g.height = 128; const x2 = g.getContext('2d')!; for (let i = 0; i < 4; i++) { x2.fillStyle = (i + (i >> 1)) % 2 ? '#4d7a45' : '#446c3d'; x2.fillRect((i % 2) * 64, (i >> 1) * 64, 64, 64); } const gt = new THREE.CanvasTexture(g); gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.repeat.set(40, 40); gt.colorSpace = THREE.SRGBColorSpace; const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ map: gt, roughness: .95 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const ball = new THREE.Mesh(new THREE.SphereGeometry(.11, 24, 16), new THREE.MeshStandardMaterial({ color: '#fff', roughness: .4 })); ball.castShadow = true; scene.add(ball);
console.log('scene ready');
const cam = new THREE.PerspectiveCamera(30, 1, .05, 200); const views: PlayerView[] = [], P: PlayerState[] = [];
const state = { players: P, ball: { p: [0, .11, 60], v: [0, 0, 0], w: [0, 0, 0], owner: -1 } } as unknown as MatchState; const f: Frame = { dt: 0, simDt: 0, time: 0, me: -1, state };
const step = (n: number, dt = 1 / 60, move = true) => { for (let i = 0; i < n; i++) { f.dt = f.simDt = dt; f.time += dt; for (const p of P) { p.actT += dt; if (move) { p.p[0] += p.v[0] * dt; p.p[1] += p.v[1] * dt; p.p[2] += p.v[2] * dt; } } for (const v of views) v.update(f); } ball.position.fromArray(state.ball.p); };
Object.assign(window, { __lab: {
  THREE, R, scene, cam, Players, views, P, state, clips, chars, sun, step, setQuality,
  async init() { await loadAll(); return Object.keys(clips); },
  clear() { views.splice(0).forEach(v => v.dispose()); P.length = 0; },
  add(char: CharId, team: Team = 0, gk = false, num = 7, name = '') { const p = fakePlayer(char, team); p.id = P.length; p.slot = gk ? 0 : 1; P.push(p); const v = new PlayerView(p.id, char, team, gk, num, name || chars[char].name); v.lodBias = 0; scene.add(v.root); views.push(v); return p.id; },
  shot(w: number, h: number, eye: number[], at: number[], fov = 30) { if (R.domElement.width !== w || R.domElement.height !== h) R.setSize(w, h, false); cam.aspect = w / h; cam.fov = fov; cam.updateProjectionMatrix(); cam.position.fromArray(eye); cam.lookAt(at[0], at[1], at[2]); cam.updateMatrixWorld(); sun.target.position.set(at[0], 0, at[2]); sun.position.set(at[0] + 4, 7, at[2] + 5); R.render(scene, cam); return R.info.render.calls + ' calls ' + R.info.render.triangles + ' tris'; },
  sheet: null as HTMLCanvasElement | null,
  begin(cols: number, rows: number, w: number, h: number) { const c = document.createElement('canvas'); c.width = cols * w; c.height = rows * h; this.sheet = c; (this as unknown as { n: number }).n = 0; },
  tile(label: string, w: number, h: number) { const c = this.sheet!, t = this as unknown as { n: number }, k = t.n++, cols = c.width / w, g2 = c.getContext('2d')!, x = (k % cols) * w, y = Math.floor(k / cols) * h; g2.drawImage(R.domElement, x, y, w, h); g2.fillStyle = '#ff0'; g2.font = '12px sans-serif'; g2.fillText(label, x + 5, y + 14); },
  data() { return this.sheet!.toDataURL('image/jpeg', .9); },
} });
