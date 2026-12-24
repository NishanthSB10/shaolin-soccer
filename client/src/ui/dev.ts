/** UI workbench with a mock app: /src/ui/dev.html?s=home|fighter|match|online|wait|lobby|settings|controls|pause|end|loading|hud  (&tab=0..3 &wide &bg=photo). Not part of the build. */
import { PerspectiveCamera } from 'three';
import { AWAY_LINEUP, BotBrain, CHARS, DEFAULT_LINEUP, DT, Match, type Frame, type LobbyState, type MatchSetup, type PlayerInput, type SimEvent } from '@ds/shared';
import type { HudInfo, IApp, INet, Settings } from '../contracts';
import { createAudio } from '../audio'; import { Engine } from '../render/Engine'; import { createStadium } from '../world'; import { Players } from '../players';
import { NetClient } from '../net';
import { createHud, createMenu } from './index'; import { record } from './data';
const q = new URLSearchParams(location.search), s = q.get('s') ?? 'home', root = document.getElementById('ui')!;
const settings: Settings = { name: 'Nish', quality: 'high', cam: 'first', fov: 90, sens: 1, invertY: false, toggleSprint: false, headBob: .5, shake: 1, showFps: true, vol: { master: 1, sfx: 1, crowd: .8, music: .5 }, keys: {} };
const cbs = new Set<() => void>(); let lobby: LobbyState | null = null;
const L: LobbyState = { code: 'KM4T', stadium: 'harbor', duration: 240, difficulty: 1, inMatch: false, players: [{ pid: 'a', name: 'Nish', team: 0, slot: 3, char: 0, ready: true, host: true, ping: 32 }, { pid: 'b', name: 'Priya the Unstoppable', team: 0, slot: 1, char: 3, ready: true, host: false, ping: 48 }, { pid: 'c', name: 'Marco', team: 1, slot: 4, char: 4, ready: false, host: false, ping: 91 }] };
const mock: INet = { status: 'off', lobby: null, pid: 'a', ping: 0, on: c => { cbs.add(c); return () => { cbs.delete(c); }; }, onError: () => () => {}, async create() { mock.status = 'waking'; fire(); await new Promise(r => setTimeout(r, q.has('long') ? 1e6 : 2000)); mock.status = 'lobby'; mock.lobby = lobby = L; fire(); }, async join() { await mock.create(''); }, leave() { mock.status = 'off'; mock.lobby = null; },
  send(m) { console.info('send', JSON.stringify(m)); const me = L.players[0]; if (m.t === 'pick') Object.assign(me, JSON.parse(JSON.stringify(m))); if (m.t === 'opts') Object.assign(L, JSON.parse(JSON.stringify(m))); fire(); } }; const fire = () => cbs.forEach(c => c());
const net: INet = q.has('net') ? new NetClient() : mock; // &net: a real server on ws://<host>:8787
const audio = createAudio();
const app: IApp = { settings, saveSettings() {}, async playOffline(o) { console.info('play', JSON.stringify(o)); }, async training() {}, net, leaveMatch() { menu.show('home'); }, resume() { menu.hide(); }, async previewStadium() {}, previewChar() {}, audio };
const menu = createMenu(root, app), hud = createHud(root, app);
const setup: MatchSetup = { seed: 3, duration: 240, difficulty: 1, stadium: 'dragon', slots: [...DEFAULT_LINEUP, ...AWAY_LINEUP].map((c, i) => ({ char: c, name: i === 3 ? 'Nish' : CHARS[c].name, bot: i !== 3 })) };
const match = new Match(setup), st = match.state, W = window as any; W.__app = app; W.__menu = menu; W.__hud = hud; W.__m = match;
const click = (t: string) => [...root.querySelectorAll('button')].find(b => b.textContent!.trim().startsWith(t))!.click();
async function main() {
  if (q.get('bg') === 'photo') { document.body.style.background = `url(/assets/ui/stadium-${q.get('st') ?? 'dragon'}.webp) center / cover`; const c = new PerspectiveCamera(78, innerWidth / innerHeight, .05, 900); sim(60); const p = st.players[3]; c.position.set(p.p[0], 1.66, p.p[2]); c.rotation.set(-.12, Math.PI * 1.5, 0, 'YXZ'); c.updateMatrixWorld(); c.updateProjectionMatrix(); cam = c; }
  else if (q.get('bg') !== 'none') { try { const E = new Engine(document.querySelector('canvas#c')!), sd = createStadium((q.get('st') as 'dragon') ?? 'dragon', E); await sd.ready; W.__E = E; const f = { dt: DT, simDt: DT, time: 3, state: st, me: 3 } as Frame; if (s === 'hud') { const pl = new Players(); await pl.load(); const vs = pl.create(setup, E.scene, 'medium'); sim(60); vs.forEach(v => v.update(f)); const p = st.players[3]; E.camera.position.set(p.p[0], 1.66, p.p[2]); E.camera.rotation.set(-.12, Math.PI * 1.5, 0, 'YXZ'); vs[3].root.visible = false; } else sd.menuCamera(3, E.camera); sd.update(f, E.camera); E.render(DT); cam = E.camera; E.camera.updateMatrixWorld(); } catch (e) { console.error('bg', e); } }
  if (s === 'fighter') { menu.show('home'); (root.querySelector('.id') as HTMLElement).click(); } else if (s === 'home') menu.show('home'); else if (s === 'pause' || s === 'loading') { menu.show(s); if (s === 'loading') menu.progress(.62, 'x'); }
  else if (s === 'lobby') { mock.status = 'lobby'; mock.lobby = L; menu.show('lobby'); } else if (s === 'online' || s === 'settings' || s === 'controls') menu.show(s);
  else if (s === 'end') { st.score = [3, 2]; Object.assign(st.players[3], { goals: 2, assists: 1 }); record.goals = [{ who: 3, team: 0, own: false, speed: 31, power: 'dragon', at: 33 }, { who: 9, team: 1, own: false, speed: 24, power: 'none', at: 71 }, { who: 2, team: 1, own: true, speed: 9, power: 'none', at: 122 }, { who: 1, team: 0, own: false, speed: 28, power: 'none', at: 150 }, { who: 3, team: 0, own: false, speed: 36, power: 'comet', at: 231 }]; record.shots = [11, 7]; record.poss = [54, 46]; record.powers = [4, 3]; record.steals[3] = 6; record.steals[7] = 4; st.players[0].saves = 3; st.players[5].saves = 5; menu.show('end', { setup, state: st, me: 3 }); }
  if (s === 'match') { menu.show('home'); click('Play'); } if (s === 'wait') { menu.show('online'); click('Create'); }
  if (s === 'hud') runHud();
  W.__ready = true;
}
function sim(n: number) { const ai = new BotBrain(1, 1), inp: (PlayerInput | undefined)[] = [], ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]; for (let i = 0; i < n; i++) { ai.think(st, ids, inp); match.step(inp); } }
let cam: any;
function runHud() {
  menu.hide(); hud.show(true); const info: HudInfo = { camMode: q.has('wide') ? 'wide' : q.has('third') ? 'third' : 'first', chargeCurl: .5, passTarget: 4, names: setup.slots.map(x => x.name), ping: 42, online: true, camera: cam, spectating: q.has('spec'), aim: q.has('wide') ? [.2, -.1] : [0, 0], scoreboard: q.has('tab'), prompt: q.has('train') ? { title: 'Shoot', text: 'Hold the left mouse button, then let go.', step: 2, steps: 7, done: false } : null };
  if (q.has('chi')) st.players[3].chi = 100; else st.players[3].chi = 64; if (q.has('charge')) st.players[3].charge = .7; st.score = [2, 1]; st.phase = 'play'; st.players[3].stamina = .7; if (q.has('far')) { st.ball.p = [-20, 1, 10]; st.ball.owner = 7; }
  const f: Frame = { dt: DT, simDt: DT, time: 1, state: st, me: q.has('spec') ? -1 : 3 }; const fr = () => { st.tick++; hud.update(f, info); requestAnimationFrame(fr); }; fr(); W.__ev = (e: Partial<SimEvent>) => hud.onEvent({ key: 'k', tick: 0, ...e } as SimEvent, f);
  // cost probe: 2000 updates with moving players
  W.__cost = () => { const t = performance.now(); for (let i = 0; i < 2000; i++) { st.tick++; for (const p of st.players) { p.p[0] += Math.sin(i * .1 + p.id) * .05; p.p[2] += Math.cos(i * .1 + p.id) * .05; } st.players[3].stamina = (i % 100) / 100; st.players[3].chi = i % 101; hud.update(f, info); } return (performance.now() - t) / 2000; };
}
main();
