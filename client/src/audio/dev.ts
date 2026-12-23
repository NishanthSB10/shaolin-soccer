/** Offline render of the real mixer: /src/audio/dev.html?sec=40&scene=match|menu&script=1 -> window.__wav (Float32 stereo, base64). Not part of the build. */
import { PerspectiveCamera } from 'three';
import { AWAY_LINEUP, BotBrain, CHARS, DEFAULT_LINEUP, DT, Match, type Frame, type MatchSetup, type PlayerInput, type SimEvent } from '@ds/shared';
import { createAudio } from './index';
const q = new URLSearchParams(location.search), sec = Number(q.get('sec') ?? 40), scene = q.get('scene') ?? 'match', W = window as any;
async function main() {
  const ctx = new OfflineAudioContext(2, 48000 * sec, 48000), a = createAudio(ctx); await a.load(); if (scene === 'menu') { a.init(); a.music('menu'); await new Promise(r => setTimeout(r, 4000)); }
  a.setStadium((q.get('st') as 'dragon') ?? 'dragon'); a.setVolumes({ master: 1, sfx: Number(q.get('sfx') ?? 1), crowd: Number(q.get('crowd') ?? .8), music: Number(q.get('music') ?? .5) }); a.init(); a.music(scene as 'match'); await new Promise(r => setTimeout(r, scene === 'menu' ? 2500 : 100));
  const setup: MatchSetup = { seed: 4, duration: 240, difficulty: 1, stadium: 'dragon', slots: [...DEFAULT_LINEUP, ...AWAY_LINEUP].map(c => ({ char: c, name: CHARS[c].name, bot: true })) }, m = new Match(setup), ai = new BotBrain(4, 1), inp: (PlayerInput | undefined)[] = [], ids = setup.slots.map((_, i) => i), cam = new PerspectiveCamera(), log: string[] = [];
  const f: Frame = { dt: DT, simDt: DT, time: 0, state: m.state, me: 1 }; let js = 0, n = 0;
  const step = (t: number) => { ai.think(m.state, ids, inp); const ev = m.step(inp); const p = m.state.players[1]; cam.position.set(p.p[0], p.p[1] + 1.66, p.p[2]); cam.rotation.set(0, p.yaw + Math.PI, 0, 'YXZ'); cam.updateMatrixWorld(); f.state = m.state; f.time = t; const t0 = performance.now();
    for (const e of ev) { a.onEvent(e, f); log.push(`${t.toFixed(2)} ${e.t}${'kind' in e ? ':' + e.kind : ''}${'on' in e ? ':' + e.on : ''}`); if (e.t === 'goal') a.music('goal'); else if (e.t === 'phase' && (e.phase === 'play' || e.phase === 'kickoff')) a.music('match'); }
    if (q.has('script')) { const c = (at: number, e: Partial<SimEvent> & { t: string }) => { if (Math.abs(t - at) < DT / 2) { a.onEvent({ key: 'x', tick: 0, ...e } as SimEvent, f); log.push(`${t.toFixed(2)} * ${e.t}`); if (e.t === 'goal') a.music('goal'); } }, P = p.p, kinds = ['dragon', 'cyclone', 'quake', 'vortex', 'comet', 'palm'] as const; kinds.forEach((k, i) => { c(4 + i * 4, { t: 'powerup', who: 1, kind: k, p: [P[0] + 3, 1, P[2]] }); c(4.7 + i * 4, { t: 'power', who: 1, kind: k, p: [P[0] + 3, 1, P[2]], dir: [1, 0, 0] }); }); c(29, { t: 'clash', p: [P[0] + 6, 1, P[2]], force: 1 }); c(33, { t: 'goal', team: 0, who: 1, own: false, speed: 30, p: [34, 1, 0], power: 'dragon' }); }
    a.update(f, cam); js += performance.now() - t0; n++; };
  for (let t = DT; t < sec - .02; t += DT) { const at = t; void ctx.suspend(at).then(() => { if (scene === 'match') step(at); else a.update({ ...f }, cam); void ctx.resume(); }); }
  const b = await ctx.startRendering(), L = b.getChannelData(0), R = b.getChannelData(1), o = new Float32Array(L.length * 2); for (let i = 0; i < L.length; i++) { o[i * 2] = L[i]; o[i * 2 + 1] = R[i]; }
  const u = new Uint8Array(o.buffer), parts: string[] = []; for (let i = 0; i < u.length; i += 0x8000) parts.push(String.fromCharCode(...u.subarray(i, i + 0x8000))); W.__wav = btoa(parts.join('')); W.__log = log; W.__js = js / n; W.__stats = a.stats(); W.__ready = true; document.getElementById('p')!.textContent = 'done';
}
main().catch(e => { W.__err = String(e?.stack ?? e); W.__ready = true; });
