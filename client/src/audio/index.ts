/** OWNER: AUDIO. What to play and when; the mixer lives in engine.ts, the sounds are built by tools/ui/audio. */
import type { Camera } from 'three';
import { GOAL_HALF_W, HALF_L, NUM_PLAYERS, TEAM_SIZE, type Frame, type SimEvent, type StadiumId } from '@ds/shared';
import type { IAudio } from '../contracts';
import { Bank, Mixer, type Loop } from './engine';

type Scene = 'menu' | 'match' | 'goal' | 'end' | 'none';
export interface Audio extends IAudio { /** resolves when everything needed for a match is decoded; safe to await on the loading screen */ load(onProgress?: (k: number) => void): Promise<void>; stats(): { voices: number; ctx: string; bytes: number; excitement: number } }
const r = (a: number, b: number) => a + Math.random() * (b - a), pick = (n: string, k: number) => n + Math.floor(Math.random() * k), curve = (v: number) => Math.pow(Math.max(0, v), 1.5);

/** ctx: only tests pass one (offline rendering) */
export function createAudio(testCtx?: BaseAudioContext): Audio {
  const bank = new Bank(); let mx: Mixer | null = null, live: AudioContext | null = null;
  const vol = { master: 1, sfx: 1, crowd: .8, music: .5 };
  let want: Scene = 'none', playing: Scene = 'none', stadium: StadiumId = 'dragon', ambId = '';
  let menuL: Loop | null = null, stems: Loop[] | null = null, bed: Loop | null = null, swell: Loop | null = null, amb: Loop | null = null, sting: GainNode | null = null, car: ReturnType<Mixer['carrier']> | null = null;
  // per-frame memory (no allocation while playing)
  const acts: string[] = new Array(NUM_PLAYERS).fill(''), oofs = new Float64Array(NUM_PLAYERS);
  let heat = 0, kick = 0, bx = 0, by = 0, bz = 0, bd = 99, flyAt = 0, slow = 1, lastUp = 0, stale = false, chantAt = 25, oohAt = 0, shotAt = -9, ready = false, power = '', me = -1, score0 = 0, score1 = 0, inMatch = false, wBed = -1, wSwell = -1, wDull = -1, wS1 = -1, wS2 = -1;
  // everything starts downloading when the page is idle; decoding needs no user gesture
  const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 1500 }) : setTimeout(f, 300)); if (!testCtx) idle(() => { bank.load('menu').then(sync, () => {}); bank.load('sfx').then(() => bank.load('crowd')).then(sync, () => {}); });
  const team = (id: number) => (id >= TEAM_SIZE ? 1 : 0);

  function init() {
    if (mx) { void live?.resume(); return; }
    try { const c = testCtx ?? (live = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 })); mx = new Mixer(c, bank); } catch { return; }
    if (live) { void live.resume(); document.addEventListener('visibilitychange', () => { if (document.hidden) { if (!inMatch || stale) void live!.suspend(); } else void live!.resume(); }); setInterval(() => { if (inMatch && !stale && performance.now() - lastUp > 350) { stale = true; quiet(true); } }, 200); }
    car = mx.carrier(); setVolumes(vol); sync();
  }
  const quiet = (on: boolean) => { const m = mx; if (!m) return; m.glide(m.world.gain, on ? .22 : 1, on ? .15 : .1); m.glide(m.dull.frequency, on ? 900 : 20000, .1); wDull = -1; car?.set(on ? '' : car.name); };
  function setVolumes(v: typeof vol) { Object.assign(vol, v); const m = mx; if (!m) return; m.glide(m.master.gain, curve(v.master), .03); m.glide(m.sfx.gain, curve(v.sfx) * .95, .03); m.glide(m.crowd.gain, curve(v.crowd) * .62, .03); m.glide(m.music.gain, curve(v.music) * 1.05, .03); m.glide(m.ui.gain, curve(v.sfx) * .8, .03); }
  /** brings loops in line with the wanted scene and whatever is decoded so far */
  function sync() {
    const m = mx; if (!m) return; const match = want === 'match' || want === 'goal';
    if (bank.buf.crowd && !bed) { bed = m.loop('bed', 'stands'); swell = m.loop('swell', 'stands'); wBed = wSwell = -1; }
    if (bank.buf.crowd && ambId !== stadium) { ambId = stadium; amb?.stop(1.5); const n = stadium === 'harbor' ? 'amb_rain' : stadium === 'temple' ? 'amb_wind' : ''; amb = n ? m.loop(n, 'near') : null; if (amb) m.glide(amb.gain.gain, stadium === 'harbor' ? .2 : .3, 1); }
    if (want === 'menu' && !menuL && bank.buf.menu) { menuL = m.loop('m_menu', m.music); if (menuL) m.glide(menuL.gain.gain, .9, .6); }
    if (want !== 'menu' && menuL) { menuL.stop(1.6); menuL = null; }
    if (match && !stems && bank.buf.music) { const t = m.now + .06, l = ['m_base', 'm_drive', 'm_peak'].map(n => m.loop(n, m.music, 0, t)); if (l.every(Boolean)) { stems = l as Loop[]; wS1 = wS2 = -1; m.glide(stems[0].gain.gain, 1, .5); } }
    if (!match && stems) { for (const s of stems) s.stop(1.6); stems = null; }
    playing = want;
  }
  function music(s: Scene) {
    if (s === want && s !== 'goal') { sync(); return; } const prev = want; want = s; inMatch = s === 'match' || s === 'goal' || (s === 'end' && prev !== 'menu'); const m = mx; void bank.load(s === 'menu' ? 'menu' : 'music').then(sync, () => {}); if (!m) return; if (stale && s === 'menu') { stale = false; quiet(false); }
    if (sting && s !== 'goal' && s !== 'end') { m.glide(sting.gain, 0, .35); sting = null; }
    if (s === 'goal') { if (stems) { m.glide(stems[0].gain.gain, .25, .1); m.glide(stems[1].gain.gain, 0, .1); m.glide(stems[2].gain.gain, 0, .1); wS1 = wS2 = 0; } sting = m.flat('st_goal', m.music, .95); }
    else if (s === 'match' && prev === 'goal' && stems) m.glide(stems[0].gain.gain, 1, .6);
    else if (s === 'end' && prev !== 'end') { const mine = me >= 0 ? team(me) : 0, d = mine ? score1 - score0 : score0 - score1; sting = m.flat(d >= 0 ? 'st_win' : 'st_lose', m.music, .9, 1, .5); if (d >= 0) { m.stand('cheer1', .8, 1, .2); m.stand('chant0', .5, 1, 5); } else m.stand('groan', .6, 1, .2); }
    if (s === 'menu') { car?.set(''); heat = kick = 0; }
    sync();
  }
  const oof = (id: number, char: number, x: number, y: number, z: number, g = .5) => { const m = mx!; if (m.now - oofs[id] < 1.4) return; oofs[id] = m.now; m.at('oof' + char, x, y + 1.5, z, g, r(.96, 1.05), 2, 4); };

  function onEvent(e: SimEvent, f: Frame) {
    const m = mx; if (!m) return; const P = f.state.players, k = .55 + .45 * f.state.slow; me = f.me;      // k: new sounds sink in pitch during slow motion
    switch (e.t) {
      case 'kick': {
        const v = Math.hypot(e.v[0], e.v[1], e.v[2]), [x, y, z] = e.p, g = Math.min(1, .34 + v / 38), own = e.who === f.me ? 1.12 : 1;
        if (e.kind === 'throw') { m.at(pick('dodge', 3), x, y, z, .35, .9 * k, 2); break; }
        if (e.kind === 'header') m.at(pick('head', 2), x, y, z, g * own, r(.96, 1.04) * k, 3, 6);
        else m.at(pick(v < 13 ? 'kick_soft' : v < 21 ? 'kick_mid' : 'kick_hard', 3), x, y, z, g * own, r(.95, 1.05) * k, 4, v < 13 ? 5 : 8);
        if (e.kind === 'volley' || e.kind === 'bicycle') m.at(pick('whoosh', 3), x, y, z, .5, 1.15 * k, 2);
        if (e.kind !== 'pass' && e.kind !== 'lob' && v > 17) { shotAt = m.now; kick = Math.min(1, kick + .3); } break;
      }
      case 'touch': m.at(pick('touch', 3), e.p[0], e.p[1], e.p[2], e.who === f.me ? .3 : .2, r(.92, 1.08) * k, 0, 4, .05); break;
      case 'bounce': {
        const [x, y, z] = e.p, s = e.speed, g = Math.min(1, s / 15); if (s < .9) break;
        if (e.on === 'ground') m.at(pick('bounce', 3), x, y, z, g * .7, r(.94, 1.05) * k, 1, 5, .05);
        else if (e.on === 'wall') { m.at(pick('wall', 2), x, y, z, .25 + g * .55, r(.95, 1.06) * k, 2, 8); if (Math.abs(x) > HALF_L - 1 && Math.abs(z) < GOAL_HALF_W + 5 && m.now - shotAt < 1.8) ooh(.8); }
        else if (e.on === 'post') { m.at(pick('post', 2), x, y, z, .45 + g * .55, r(.97, 1.03) * k, 5, 14); ooh(1); }
        else if (e.on === 'net') m.at(pick('net', 2), x, y, z, .35 + g * .6, r(.95, 1.05) * k, 3, 8, .12);
        else m.at(pick('tackle', 3), x, y, z, g * .5, 1.1 * k, 2, 5); break;
      }
      case 'steal': m.at(pick('kick_soft', 3), e.p[0], e.p[1], e.p[2], .5, .9 * k, 2); kick = Math.min(1, kick + .12); break;
      case 'tackle': if (e.hit >= 0) { m.at(pick('tackle', 3), e.p[0], e.p[1], e.p[2], e.heavy ? .95 : .6, r(.93, 1.04) * k, 4, 6); if (e.heavy) { ooh(.45); oof(e.hit, P[e.hit].char, e.p[0], e.p[1], e.p[2], .55); } } else m.at(pick('dodge', 3), e.p[0], e.p[1], e.p[2], .3, .85 * k, 1); break;
      case 'jump': if (e.wind) m.at('wind', e.p[0], e.p[1] + 1, e.p[2], .6, r(.95, 1.08) * k, 3, 6); else m.at(pick('dodge', 3), e.p[0], e.p[1] + .5, e.p[2], .2, .8 * k, 0, 4); break;
      case 'land': if (e.speed > 1.5) m.at(pick('land', 2), e.p[0], e.p[1], e.p[2], Math.min(.8, .18 + e.speed / 16), r(.94, 1.05) * k, 1, 4); break;
      case 'step': { const p = P[e.who], v = Math.hypot(p.v[0], p.v[2]); m.at(pick('step', 5), e.p[0], e.p[1], e.p[2], (e.who === f.me ? .16 : .3) * Math.min(1, .35 + v / 9), r(.88, 1.1) * k, 0, 2.6, .02); break; }
      case 'dodge': m.at(pick('whoosh', 3), e.p[0], e.p[1] + 1, e.p[2], .42, r(1, 1.15) * k, 2); break;
      case 'save': m.at(e.caught ? pick('catch', 2) : pick('kick_mid', 3), e.p[0], e.p[1], e.p[2], .85, .95 * k, 4, 8); if (m.now - shotAt < 3) ooh(e.caught ? .7 : 1); break;
      case 'powerup': m.at(e.kind + '_up', e.p[0], e.p[1] + 1, e.p[2], .95, 1, 6, 10); kick = 1; break;
      case 'power': { const c = P[e.who]?.char ?? 0; m.at(e.kind + '_go', e.p[0], e.p[1] + .5, e.p[2], 1, 1, 9, 14); m.at('kiai' + c, e.p[0], e.p[1] + 1.6, e.p[2], .75, r(.97, 1.03), 5, 8); kick = 1; shotAt = m.now; if (e.who !== f.me && m.dist(e.p[0], e.p[1], e.p[2]) > 14) m.stand('cheer1', .18, 1.05); break; }
      case 'clash': m.at('clash', e.p[0], e.p[1], e.p[2], 1, 1, 10, 20); ooh(1); kick = 1; break;
      case 'shock': m.at('shock', e.p[0], e.p[1], e.p[2], Math.min(1, .5 + e.r / 14), 1, 7, 10); break;
      case 'goal': { if (e.power !== 'none') m.at(e.power + '_hit', e.p[0], 1, e.p[2], .9, 1, 9, 16); const mine = f.me < 0 || team(f.me) === e.team; if (mine) { m.stand('cheer0', 1, 1, .05); m.stand('cheer1', .7, .97, .5); m.stand(Math.random() < .5 ? 'chant1' : 'chant0', .55, 1, 3.2); } else { m.stand('groan', .85, 1, .05); m.stand('cheer1', .34, 1.03, .3); } kick = 1; heat = 1; chantAt = 40; break; }
      case 'phase': if (e.phase === 'kickoff') chantAt = Math.min(chantAt, r(8, 16)); break;
      case 'whistle': m.at('whistle_' + e.kind, f.state.ball.p[0] * .5, 1.7, 0, .5, 1, 8, 22); break;
    }
  }
  function ooh(g: number) { const m = mx!; if (m.now < oohAt) return; oohAt = m.now + 1.5; m.stand(pick('ooh', 2), g * .75, r(.96, 1.04), .09); kick = Math.min(1, kick + .35); }

  function update(f: Frame, cam: Camera) {
    const m = mx; if (!m) return; lastUp = performance.now(); if (stale) { stale = false; quiet(false); } m.listener(cam); const s = f.state, b = s.ball, dt = Math.min(.1, f.dt); if (!s.players.length) return; me = f.me; score0 = s.score[0]; score1 = s.score[1];
    // ball: power loop with doppler, whoosh when a fast one passes your ear
    const x = b.p[0], y = b.p[1], z = b.p[2], d = m.dist(x, y, z), v = Math.hypot(b.v[0], b.v[1], b.v[2]), vr = dt > 0 ? (d - bd) / dt : 0;
    if (inMatch && v > 15 && bd < 5 && vr > 0 && m.now > flyAt && Math.hypot(x - bx, y - by, z - bz) < 4) { flyAt = m.now + .7; m.at(pick('whoosh', 3), x, y, z, Math.min(.9, v / 34), .8 + v / 60, 3, 5); }
    const pw = inMatch && !stale && b.power !== 'none' ? b.power : ''; if (pw !== power) { if (!pw && power && s.phase !== 'goal') m.at(power + '_hit', x, y, z, .7, 1, 6, 10); power = pw; car!.set(pw ? pw + '_loop' : ''); } if (pw) car!.move(x, y, z, Math.max(.78, Math.min(1.3, 1 - vr / 110)));
    bx = x; by = y; bz = z; bd = d;
    if (!inMatch) { if (wBed !== .3 && bed) { wBed = .3; wSwell = 0; m.glide(bed.gain.gain, .3, 1); m.glide(swell!.gain.gain, 0, 1); } return; }
    // things the sim shows only as a state
    for (let i = 0; i < s.players.length; i++) { const p = s.players[i], a = p.act; if (a !== acts[i]) { acts[i] = a; if (a === 'slide') m.at(pick('slide', 2), p.p[0], p.p[1], p.p[2], .55, r(.92, 1.06), 2, 5); else if (a === 'knockdown') { m.at(pick('fall', 3), p.p[0], p.p[1], p.p[2], .75, r(.92, 1.05), 3, 5); oof(i, p.char, p.p[0], p.p[1], p.p[2]); } else if (a === 'dive') { m.at(pick('whoosh', 3), p.p[0], p.p[1] + 1, p.p[2], .5, .85, 2); m.at('kiai' + p.char, p.p[0], p.p[1] + 1.5, p.p[2], .35, 1.05, 2, 5); } } }
    const mp = f.me >= 0 ? s.players[f.me] : null; if (mp) { const rd = mp.chi >= 100; if (rd && !ready) m.flat('ready', m.ui, .8); ready = rd; }
    // slow motion pulls everything under water
    const sl = s.slow; if (sl < .8 && slow >= .8) m.flat('slow_in', m.sfx, .55); else if (sl > .6 && slow <= .6) m.flat('slow_out', m.sfx, .4); slow = sl; const q = sl > .97 ? 20000 : 700 + 9000 * sl * sl, ql = Math.round(Math.log2(q) * 6); if (ql !== wDull) { wDull = ql; m.glide(m.dull.frequency, q, sl > .97 ? .12 : .05); }
    // excitement: attacks near a goal, speed of the ball, events; the crowd and the music follow it
    const live = s.phase === 'play' || s.phase === 'golden', att = Math.max(0, (Math.abs(x) - 12) / (HALF_L - 12)), late = live && (s.phase === 'golden' || s.clock < 30) ? .28 : 0; kick = Math.max(0, kick - dt * .22);
    const target = live ? Math.min(1, .1 + att * att * .5 + Math.min(.25, v / 100) + kick * .6 + late) : s.phase === 'goal' ? .95 : s.phase === 'end' ? .6 : .22; heat += (target - heat) * (1 - Math.exp(-dt / (target > heat ? .5 : 2.6)));
    if (bed) { const g = Math.round((.8 + heat * .25) * 20) / 20, h = Math.round(heat ** 1.7 * 16) / 16; if (g !== wBed) { wBed = g; m.glide(bed.gain.gain, g, .5); } if (h !== wSwell) { wSwell = h; m.glide(swell!.gain.gain, h * .9, .35); } }
    if (stems && want === 'match') { const a = heat > .34 ? 1 : heat < .24 ? 0 : wS1, c = heat > .66 || late > 0 ? 1 : heat < .45 ? 0 : wS2; if (a !== wS1 && a >= 0) { wS1 = a; m.glide(stems[1].gain.gain, a * .9, a ? .5 : 1.6); } if (c !== wS2 && c >= 0) { wS2 = c; m.glide(stems[2].gain.gain, c * .95, c ? .5 : 2); } }
    if (live && (chantAt -= dt) < 0) { chantAt = r(34, 60); if (heat < .55) m.stand(Math.random() < .6 ? 'chant0' : 'chant1', .5, r(.98, 1.02)); }
  }
  return {
    init, setVolumes, onEvent, update, music,
    ui(k) { const m = mx; if (!m) return; m.flat('ui_' + k, m.ui, k === 'hover' ? .5 : 1, k === 'hover' ? r(.96, 1.05) : 1); },
    setStadium(id) { stadium = id; sync(); },
    async load(on) { const g = ['sfx', 'crowd', 'music'] as const; let n = 0; await Promise.all(g.map(x => bank.load(x).then(() => on?.(++n / g.length)).catch(e => console.warn('[audio]', e)))); sync(); },
    stats: () => ({ voices: mx ? (mx as unknown as { voices: { src: unknown }[] }).voices.filter(q => q.src).length : 0, ctx: live?.state ?? 'none', bytes: bank.bytes, excitement: heat }),
  };
}
