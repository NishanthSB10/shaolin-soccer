/** OWNER: CHARS. Placeholder capsules. */
import * as THREE from 'three';
import { TEAMS, EYE_H, CHARS, type CharId, type MatchSetup, type Team, type SimEvent, type Frame } from '@ds/shared';
import type { IPlayers, IPlayerView, Quality } from '../contracts';
class Capsule implements IPlayerView {
  root = new THREE.Group(); constructor(public id: number, team: Team) { const m = new THREE.Mesh(new THREE.CapsuleGeometry(.3, 1.2), new THREE.MeshStandardMaterial({ color: TEAMS[team].primary })); m.position.y = .9; m.castShadow = true; this.root.add(m); }
  update(f: Frame) { const p = f.state.players[this.id]; this.root.position.fromArray(p.p); this.root.rotation.y = p.body; }
  onEvent(_e: SimEvent) {} setFirstPerson(on: boolean) { this.root.visible = !on; }
  eye(o: THREE.Vector3) { return o.copy(this.root.position).setY(this.root.position.y + EYE_H); } bone(n: string, o: THREE.Vector3) { return o.copy(this.root.position).setY(this.root.position.y + (n === 'head' ? 1.7 : n.startsWith('foot') ? .08 : 1.1)); }
  dispose() { this.root.removeFromParent(); }
}
export class Players implements IPlayers {
  async load(p?: (k: number) => void) { p?.(1); }
  create(setup: MatchSetup, scene: THREE.Scene, _q: Quality) { return setup.slots.map((_, i) => { const v = new Capsule(i, i < 5 ? 0 : 1); scene.add(v.root); return v; }); }
  showcase(char: CharId, _t: Team) { const o = new THREE.Mesh(new THREE.CapsuleGeometry(.3, 1.2), new THREE.MeshStandardMaterial({ color: CHARS[char].color })); return { object: o, update() {}, play() {}, dispose() {} }; }
}
