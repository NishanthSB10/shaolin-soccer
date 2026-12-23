import { CHARS, DEFAULT_LINEUP, AWAY_LINEUP, TEAMS, NUM_PLAYERS, TEAM_SIZE, type CharId, type Difficulty, type MatchSetup, type MatchState, type PowerKind, type SimEvent, type Frame, type StadiumId, type Team } from '@ds/shared';
export const STADIUMS: { id: StadiumId; name: string; line: string }[] = [
  { id: 'dragon', name: 'Dragon Crown Arena', line: 'Floodlights and a full house' },
  { id: 'temple', name: 'Cloud Temple', line: 'Golden hour, falling petals' },
  { id: 'harbor', name: 'Neon Harbor', line: 'Midnight rain by the docks' },
];
export const POSITIONS = ['Keeper', 'Left back', 'Right back', 'Left wing', 'Right wing'];
/** formation spots on a card: x = 0 own goal .. 1 opponent goal, y = 0 left .. 1 right */
export const SPOTS: [number, number][] = [[.07, .5], [.3, .24], [.3, .76], [.68, .24], [.68, .76]];
export const LENGTHS = [120, 240, 360, 600];
/** difficulty is a sash colour, like a training hall */
export const LEVELS: { name: string; sash: string }[] = [{ name: 'Easy', sash: '#f4efe2' }, { name: 'Normal', sash: '#ffb02e' }, { name: 'Hard', sash: '#e0344a' }];
export const TEAM_UI = [{ ink: '#2fcf9f', deep: '#0b6b52' }, { ink: '#ff5f70', deep: '#9c1226' }];
export const CHAT = ['Pass!', 'Shoot!', 'Nice one!', 'Get back!', 'On me!', 'Sorry!', 'Thanks!', 'Good game!'];
export const powerName = (k: PowerKind) => CHARS.find(c => c.power === k)?.powerName ?? '';
export const TIPS = [
  'Let a shot go at full charge and swipe the mouse to curl it.', 'Tackle a fighter during the wind-up and the power is lost.', 'Two powers can meet in mid-air. Stand well back.',
  'Call for the ball when a team-mate has it.', 'Jump at the barrier to run along the wall.', 'A missed slide leaves you on the grass.', 'Passes, steals and dodges fill your chi.', 'The ball bounces back in. Play off the wall.',
];

/** What happened in the running match, collected from sim events by the HUD and shown on the end screen. */
export interface GoalRec { who: number; team: Team; own: boolean; speed: number; power: PowerKind; at: number }
export const record = {
  goals: [] as GoalRec[], shots: [0, 0], steals: new Array<number>(NUM_PLAYERS).fill(0), passes: new Array<number>(NUM_PLAYERS).fill(0), powers: [0, 0], top: 0, poss: [0, 0], lastTick: 1e9,
  reset() { this.goals = []; this.shots = [0, 0]; this.steals.fill(0); this.passes.fill(0); this.powers = [0, 0]; this.top = 0; this.poss = [0, 0]; },
  event(e: SimEvent, f: Frame) {
    const s = f.state, team = (i: number) => (i >= TEAM_SIZE ? 1 : 0);
    if (e.t === 'goal') this.goals.push({ who: e.who, team: e.team, own: e.own, speed: e.speed, power: e.power, at: s.duration - s.clock });
    else if (e.t === 'kick') { if (e.kind === 'pass' || e.kind === 'lob') this.passes[e.who]++; else if (e.kind !== 'throw') this.shots[team(e.who)]++; }
    else if (e.t === 'steal') this.steals[e.who]++;
    else if (e.t === 'power') this.powers[team(e.who)]++;
  },
  frame(f: Frame) { const s = f.state; if (s.tick < this.lastTick - 600) this.reset(); this.lastTick = s.tick; if (s.phase !== 'play' && s.phase !== 'golden') return; if (s.ball.owner >= 0) this.poss[s.ball.owner >= TEAM_SIZE ? 1 : 0] += f.dt; },
};
/** menu.show('end', data) */
export interface EndData { setup: MatchSetup; state: MatchState; me: number; online?: boolean }
export function mvp(s: MatchState): number { let b = 0, bs = -1; const win = s.score[0] > s.score[1] ? 0 : s.score[1] > s.score[0] ? 1 : -1; for (const p of s.players) { const v = p.goals * 5 + p.assists * 3 + p.saves * 2 + record.steals[p.id] + (p.team === win ? 1.5 : 0); if (v > bs) { bs = v; b = p.id; } } return b; }
export const defaultChar = (slot: number): CharId => DEFAULT_LINEUP[slot];
export { clock as clock2 } from './dom';
export { CHARS, TEAMS, TEAM_SIZE, AWAY_LINEUP, DEFAULT_LINEUP };
export type { CharId, Difficulty, StadiumId, Team };
