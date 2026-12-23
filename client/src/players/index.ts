/** OWNER: CHARS. Realistic skinned footballers. See docs/PLAYERS.md. */
import * as THREE from 'three';
import { TEAMS, type CharId, type Frame, type MatchSetup, type MatchState, type PlayerState, type Team } from '@ds/shared';
import type { IPlayers, Quality } from '../contracts';
import { chars, loadAll } from './assets';
import { PlayerView, setQuality } from './view';
const NUMS = [1, 7, 4, 10, 9];
export class Players implements IPlayers {
  load(p?: (k: number) => void) { return loadAll(p); }
  create(setup: MatchSetup, scene: THREE.Scene, q: Quality) {
    setQuality(q); return setup.slots.map((s, i) => { const slot = i % 5, v = new PlayerView(i, s.char, (i < 5 ? 0 : 1) as Team, slot === 0, NUMS[slot], s.name); scene.add(v.root); return v; });
  }
  showcase(char: CharId, team: Team) {
    const object = new THREE.Group(); let v: PlayerView | null = null, want: 'idle' | 'power' | 'celebrate' = 'idle', t = 0, dead = false;
    const p = fakePlayer(char, team), f: Frame = { dt: 0, simDt: 0, time: 0, me: -1, state: { players: [p], ball: { p: [0, 1.6, 40], v: [0, 0, 0], w: [0, 0, 0], owner: -1 } } as unknown as MatchState };
    const make = () => { if (dead || v) return; v = new PlayerView(0, char, team, false, NUMS[(char + 1) % 5], chars[char].name); v.lodBias = -1; object.add(v.root); }; if (chars[char]) make(); else void loadAll().then(make);
    return { object, update(dt: number) {
      t += dt; p.actT += dt; f.dt = f.simDt = dt; f.time = t;
      if (p.act === 'powerup' && p.actT > .8) { p.act = 'power'; p.actT = 0; } else if (p.act === 'power' && p.actT > 1.05) { p.act = 'move'; p.actT = 0; } else if (p.act === 'celebrate' && p.actT > 4) { p.act = 'move'; p.actT = 0; }
      v?.update(f); }, play(c: typeof want) { want = c; p.act = c === 'power' ? 'powerup' : c === 'celebrate' ? 'celebrate' : 'move'; p.actT = 0; void want; }, dispose() { dead = true; v?.dispose(); object.removeFromParent(); } };
  }
}
export function fakePlayer(char: CharId, team: Team): PlayerState {
  return { id: 0, team, slot: 1, char, bot: false, p: [0, 0, 0], v: [0, 0, 0], yaw: 0, pitch: 0, body: 0, grounded: true, act: 'move', actT: 0, actDir: 0, actVar: 0, charge: 0, stamina: 1, chi: 0, stun: 0, immune: 0, prevBtn: 0, cd: 0, wall: 0, goals: 0, assists: 0, saves: 0 } as unknown as PlayerState;
}
void TEAMS;
