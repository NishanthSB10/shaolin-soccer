import { AWAY_LINEUP, BTN, DEFAULT_LINEUP, HALF_L, HALF_W, Match, idleInput, type CharId, type MatchSetup, type MatchState, type PlayerInput, type SimEvent } from '../src/index';
export { BTN };
export const setup = (o: Partial<MatchSetup> = {}, chars?: CharId[]): MatchSetup => ({ seed: 7, duration: 240, difficulty: 1, stadium: 'dragon', slots: (chars ?? [...DEFAULT_LINEUP, ...AWAY_LINEUP]).map(c => ({ char: c, name: 'x', bot: true })), ...o });
export function rng(seed: number) { let a = seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const hash = (s: MatchState) => JSON.stringify(s);
/** Training match with everyone parked in the corners except the ids given positions. */
export function lab(place: Record<number, [number, number]>, char: CharId = 0, training = true): Match {
  const st = setup({ training }); for (const k in place) st.slots[k].char = char; const m = new Match(st); m.state.phase = 'play';
  for (const p of m.state.players) { const q = place[p.id]; p.p[0] = q ? q[0] : -33 + p.id * 0.8; p.p[2] = q ? q[1] : -21.4; p.yaw = p.body = p.team ? -Math.PI / 2 : Math.PI / 2; p.act = 'move'; }
  return m;
}
export const inp = (o: Partial<PlayerInput>): PlayerInput => ({ ...idleInput(), ...o });
export const ballTo = (m: Match, p: [number, number, number], v: [number, number, number] = [0, 0, 0]) => { const b = m.state.ball; b.p = [...p]; b.v = [...v]; b.w = [0, 0, 0]; b.owner = -1; b.lastTouch = -1; b.passTo = -1; b.power = 'none'; };
export function run(m: Match, n: number, f: (i: number, inputs: (PlayerInput | undefined)[]) => void, ev: SimEvent[] = []): SimEvent[] { const ins: (PlayerInput | undefined)[] = []; for (let i = 0; i < n; i++) { ins.length = 0; f(i, ins); ev.push(...m.step(ins)); } return ev; }
/** Smooth random button mashing. */
export function monkey(seed: number) {
  const r = rng(seed), st = Array.from({ length: 10 }, () => ({ mx: 0, mz: 1, yaw: r() * 6.28, pitch: 0, btn: 0, w: 0 }));
  return (_i: number, ins: (PlayerInput | undefined)[], s?: MatchState) => {
    for (let k = 0; k < 10; k++) { const q = st[k]; q.w += (r() - 0.5) * 0.05; q.w *= 0.95; q.yaw += q.w; if (r() < 0.03) { q.mx = r() * 2 - 1; q.mz = r() * 1.6 - 0.4; } if (r() < 0.02) q.pitch = r() * 1.4 - 0.5; if (r() < 0.12) q.btn ^= 1 << Math.floor(r() * 8);
      if (s && r() < 0.15) { const b = s.ball.p, p = s.players[k].p; q.yaw = Math.atan2(b[0] - p[0], b[2] - p[2]); q.mz = 1; q.mx = 0; }
      ins[k] = inp({ mx: q.mx, mz: q.mz, yaw: q.yaw, pitch: q.pitch, btn: q.btn, curl: r() * 2 - 1 }); }
  };
}
export function sane(s: MatchState): string {
  const bad = (x: number) => !Number.isFinite(x);
  for (const p of s.players) { if ([...p.p, ...p.v, p.yaw, p.body, p.charge, p.chi, p.stamina, p.gait, p.actT].some(bad)) return `NaN player ${p.id}`; if (Math.abs(p.p[0]) > HALF_L + 2.2 || Math.abs(p.p[2]) > HALF_W || p.p[1] < -1e-6 || p.p[1] > 14) return `player ${p.id} out ${p.p} ${p.act}`; if (Math.hypot(p.v[0], p.v[2]) > 30) return `player ${p.id} speed ${p.v}`; }
  const b = s.ball; if ([...b.p, ...b.v, ...b.w, b.heat].some(bad)) return 'NaN ball';
  if (Math.abs(b.p[0]) > HALF_L + 2.6 || Math.abs(b.p[2]) > HALF_W - 0.1 || b.p[1] < 0.05 || b.p[1] > 31) return `ball out ${b.p}`;
  if (Math.abs(b.p[0]) > HALF_L + 0.01 && (Math.abs(b.p[2]) > 3.6 || b.p[1] > 2.8)) return `ball through barrier ${b.p}`;
  if (Math.hypot(...b.v) > 75) return `ball speed ${b.v}`;
  return '';
}
