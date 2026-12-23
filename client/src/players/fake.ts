/** OWNER: CHARS. A PlayerState outside of a match (showcase, lab, tools). */
import type { CharId, PlayerState, Team } from '@ds/shared';
export function fakePlayer(char: CharId, team: Team): PlayerState {
  return { id: 0, team, slot: 1, char, bot: false, p: [0, 0, 0], v: [0, 0, 0], yaw: 0, pitch: 0, body: 0, grounded: true, act: 'move', actT: 0, actDir: 0, actVar: 0, charge: 0, stamina: 1, chi: 0, stun: 0, immune: 0, prevBtn: 0, cd: 0, wall: 0, goals: 0, assists: 0, saves: 0 } as unknown as PlayerState;
}
