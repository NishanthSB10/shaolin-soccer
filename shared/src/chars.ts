import type { CharId, PowerKind } from './types';
export interface CharDef {
  id: CharId; name: string; title: string; bio: string;
  /** 0..1 */ speed: number; shot: number; strength: number; agility: number; control: number;
  power: PowerKind;           // signature chi move with the ball
  powerName: string; powerDesc: string;
  defName: string; defDesc: string;   // what POWER does without the ball
  color: string;              // chi colour (hex)
  height: number;             // metres
  build: number;              // 0 lean .. 1 heavy
}
/** Six ORIGINAL fighters. Slot defaults: keeper = 5, outfield = 0..4. */
export const CHARS: CharDef[] = [
  { id: 0, name: 'Kai Ember', title: 'The Dragon Foot', bio: 'Street-sweeper by day. Kicks like a furnace.', speed: 0.72, shot: 1.0, strength: 0.6, agility: 0.65, control: 0.7,
    power: 'dragon', powerName: 'Dragon Strike', powerDesc: 'A blazing shot that bowls over anyone in its path.', defName: 'Ember Dash', defDesc: 'Burning dash that strips the ball.', color: '#ff6a1a', height: 1.82, build: 0.45 },
  { id: 1, name: 'Lin Feather', title: 'The Sky Walker', bio: 'Courier who never learned to use the stairs.', speed: 0.9, shot: 0.65, strength: 0.35, agility: 1.0, control: 0.85,
    power: 'cyclone', powerName: 'Cyclone Volley', powerDesc: 'Lifts the ball in a whirlwind and volleys a wild curling shot.', defName: 'Cloud Leap', defDesc: 'Soars to pluck any ball from the air.', color: '#7fe8ff', height: 1.7, build: 0.15 },
  { id: 2, name: 'Bo Granite', title: 'The Iron Gate', bio: 'Moves pianos for a living. Without help.', speed: 0.45, shot: 0.8, strength: 1.0, agility: 0.35, control: 0.5,
    power: 'quake', powerName: 'Quake Drive', powerDesc: 'Stomps a shockwave, then blasts the ball along the ground.', defName: 'Iron Stance', defDesc: 'Turns to iron: bounces shots and tacklers away.', color: '#ffc24a', height: 1.9, build: 1.0 },
  { id: 3, name: 'Zhen Tide', title: 'The Whirlpool', bio: 'Tai chi teacher. Nobody has seen her hurry.', speed: 0.65, shot: 0.7, strength: 0.5, agility: 0.8, control: 1.0,
    power: 'vortex', powerName: 'Vortex Spin', powerDesc: 'A spiralling ball that bends around defenders and drags them in.', defName: 'Tide Pull', defDesc: 'Draws the ball across the pitch to her feet.', color: '#5a7dff', height: 1.74, build: 0.3 },
  { id: 4, name: 'Rook Voltan', title: 'The Falling Star', bio: 'Failed astronaut. Gravity remains negotiable.', speed: 0.85, shot: 0.85, strength: 0.6, agility: 0.8, control: 0.6,
    power: 'comet', powerName: 'Comet Drop', powerDesc: 'Leaps sky-high and hammers the ball down like a meteor.', defName: 'Star Slam', defDesc: 'Slams down to scatter opponents.', color: '#c46bff', height: 1.8, build: 0.5 },
  { id: 5, name: 'Old Mountain', title: 'The Open Palm', bio: 'Retired goalkeeper. Retired four times.', speed: 0.55, shot: 0.6, strength: 0.85, agility: 0.7, control: 0.65,
    power: 'palm', powerName: 'Mountain Palm', powerDesc: 'A giant palm of chi that swats or launches the ball.', defName: 'Mountain Palm', defDesc: 'A wall-sized palm that stops nearly anything.', color: '#6dffa8', height: 1.86, build: 0.7 },
];
export const DEFAULT_LINEUP: CharId[] = [5, 0, 1, 2, 3];
export const AWAY_LINEUP: CharId[] = [5, 4, 3, 2, 0];
export const TEAMS = [
  { name: 'Jade Tigers', short: 'JDE', primary: '#0f8f6b', secondary: '#f4f1e6', accent: '#ffd45e' },
  { name: 'Crimson Cranes', short: 'CRN', primary: '#b3172b', secondary: '#14141a', accent: '#ff9a62' },
] as const;
