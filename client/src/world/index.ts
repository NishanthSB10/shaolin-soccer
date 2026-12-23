/** OWNER: STADIUM. Placeholder. */
import * as THREE from 'three';
import { HALF_L, HALF_W, GOAL_H, GOAL_HALF_W, type StadiumId } from '@ds/shared';
import type { IEngine, IStadium } from '../contracts';
export function createStadium(id: StadiumId, engine: IEngine): IStadium {
  const group = new THREE.Group(), sun = new THREE.DirectionalLight(0xffffff, 3); sun.position.set(30, 60, 20); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, far: 160 });
  const g = new THREE.Mesh(new THREE.PlaneGeometry(HALF_L * 2 + 30, HALF_W * 2 + 30), new THREE.MeshStandardMaterial({ color: 0x2e6b32 })); g.rotation.x = -Math.PI / 2; g.receiveShadow = true;
  group.add(sun, g, new THREE.HemisphereLight(0xbfd8ff, 0x335533, 1));
  for (const s of [-1, 1]) { const f = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2, GOAL_H, GOAL_HALF_W * 2))); f.position.set(s * (HALF_L + 1), GOAL_H / 2, 0); group.add(f); }
  engine.scene.add(group); engine.scene.background = new THREE.Color(0x8fb6d9);
  return { id, group, sun, ready: Promise.resolve(), update() {}, onEvent() {}, setScore() {}, menuCamera(t, c) { c.position.set(Math.cos(t * .1) * 50, 22, Math.sin(t * .1) * 40); c.lookAt(0, 2, 0); }, dispose() { group.removeFromParent(); } };
}
