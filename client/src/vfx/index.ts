/** OWNER: VFX. Placeholder. */
import * as THREE from 'three';
import { BALL_R } from '@ds/shared';
import type { IEngine, IVfx } from '../contracts';
export function createVfx(engine: IEngine): IVfx {
  const m = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 32, 24), new THREE.MeshStandardMaterial({ color: 0xffffff })); m.castShadow = true; engine.scene.add(m);
  return { update(f) { m.position.fromArray(f.state.ball.p); }, onEvent() {}, setWeather() {}, dispose() { m.removeFromParent(); } };
}
