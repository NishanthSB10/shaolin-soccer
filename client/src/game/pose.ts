import * as THREE from 'three';
import { wrap } from './spring';
/** Camera pose that can be blended. fov = vertical degrees. */
export class Pose {
  p = new THREE.Vector3(); q = new THREE.Quaternion(); fov = 60;
  copy(o: Pose) { this.p.copy(o.p); this.q.copy(o.q); this.fov = o.fov; return this; }
  /** this = this..o at k */
  blend(o: Pose, k: number) { if (k <= 0) return this; if (k >= 1) return this.copy(o); this.p.lerp(o.p, k); this.turn(o.q, k); this.fov += (o.fov - this.fov) * k; return this; }
  /** Turn towards q by yaw / pitch / roll separately: unlike a slerp the horizon never tilts on the way. */
  turn(q: THREE.Quaternion, k: number) { if (k <= 0) return this; if (k >= 1) { this.q.copy(q); return this; } E.setFromQuaternion(this.q, 'YXZ'); F.setFromQuaternion(q, 'YXZ'); E.set(E.x + (F.x - E.x) * k, E.y + wrap(F.y - E.y) * k, E.z + wrap(F.z - E.z) * k, 'YXZ'); this.q.setFromEuler(E); return this; }
  look(yaw: number, pitch: number, roll = 0) { E.set(pitch, yaw + Math.PI, roll, 'YXZ'); this.q.setFromEuler(E); return this; }
  lookAt(x: number, y: number, z: number) { const dx = x - this.p.x, dy = y - this.p.y, dz = z - this.p.z; return this.look(Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz))); }
  from(c: THREE.PerspectiveCamera) { this.p.copy(c.position); this.q.copy(c.quaternion); this.fov = c.fov; return this; }
  apply(c: THREE.PerspectiveCamera) { c.position.copy(this.p); c.quaternion.copy(this.q); if (Math.abs(c.fov - this.fov) > 1e-4) { c.fov = this.fov; c.updateProjectionMatrix(); } }
}
const E = new THREE.Euler(), F = new THREE.Euler();
/** Horizontal FOV on a 16:9 screen -> vertical degrees (wider screens then simply see more). */
export const vfov = (h: number) => (Math.atan(Math.tan((h * Math.PI) / 360) * 9 / 16) * 360) / Math.PI;
