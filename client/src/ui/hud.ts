/** In-match overlay. Rules: no layout reads per frame, DOM writes only when a quantised value changes, movement through transforms, no per-frame allocation. */
import { Vector3 } from 'three';
import { HALF_L, HALF_W, CHI_MAX, NUM_PLAYERS, TEAM_SIZE, WALL_H, type Frame, type SimEvent, type PowerKind } from '@ds/shared';
import type { HudInfo, IApp, IHud } from '../contracts';
import { boundTo, isSimple, keyLabel, type Action } from '../game/bindings';
import { CHARS, CHAT, POSITIONS, TEAMS, TEAM_UI, record } from './data';
import { clock, ctx, h, ink, store } from './dom';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag: string, a: Record<string, string>, ...kids: Element[]) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
/** element + cached last transform / opacity / text: writes only on change */
class Slot {
  x = NaN; y = NaN; s = NaN; r = NaN; o = -1; t = '';
  constructor(readonly el: HTMLElement | SVGElement) {}
  at(x: number, y: number, s = 1, r = 0) { x = Math.round(x * 2) / 2; y = Math.round(y * 2) / 2; s = Math.round(s * 100) / 100; r = Math.round(r * 100) / 100; if (x === this.x && y === this.y && s === this.s && r === this.r) return; this.x = x; this.y = y; this.s = s; this.r = r; this.el.style.transform = `translate3d(${x}px,${y}px,0)` + (r ? ` rotate(${r}rad)` : '') + (s !== 1 ? ` scale(${s})` : ''); }
  op(o: number) { o = Math.round(o * 20) / 20; if (o === this.o) return; if (o === 0 || this.o <= 0) this.el.style.visibility = o === 0 ? 'hidden' : 'visible'; this.o = o; this.el.style.opacity = String(o); }
  text(t: string) { if (t !== this.t) { this.t = t; this.el.textContent = t; } }
}
const ARC = 2 * Math.PI * 30 * .72;     // length of the charge arc

export function createHud(root: HTMLElement, appArg?: IApp): IHud {
  const ctxApp = () => appArg ?? ctx.app;
  const el = h('div', { class: 'ds hud', hidden: true, 'aria-hidden': 'true' }); root.prepend(el);
  const mk = (cls: string, ...k: any[]) => h('div', { class: cls }, ...k);
  // score
  const sc = [h('b', null, '0'), h('b', null, '0')], clk = h('span', { class: 'clk' }, '0:00'), score = mk('score', h('i', { css: { background: TEAM_UI[0].ink } }), h('span', null, TEAMS[0].short), sc[0], clk, sc[1], h('span', null, TEAMS[1].short), h('i', { css: { background: TEAM_UI[1].ink } }));
  // chi + stamina
  const chiFill = ink('enso', 'fill'), glyphs = new Map<PowerKind, HTMLElement>(), chiGlyph = mk('cg'), chiKey = h('span', { class: 'key' }), chi = mk('chi', ink('enso', 'base'), chiFill, chiGlyph, chiKey), stamI = h('i'), stam = mk('stam', stamI), meName = h('div', { class: 'mename' }), meBox = mk('mebox', chi, stam, meName);
  // crosshair
  const arc = svg('circle', { class: 'arc', cx: '40', cy: '40', r: '30', 'stroke-dasharray': `${ARC} 999`, 'stroke-dashoffset': String(ARC), transform: 'rotate(140.4 40 40)' }) as SVGCircleElement, arcBg = svg('circle', { class: 'arcbg', cx: '40', cy: '40', r: '30', 'stroke-dasharray': `${ARC} 999`, transform: 'rotate(140.4 40 40)' });
  const curlL = svg('path', { class: 'curl', d: 'M-1 33l-7 7 7 7' }), curlR = svg('path', { class: 'curl', d: 'M81 33l7 7-7 7' });
  const dot = svg('circle', { cx: '40', cy: '40', r: '2.8', class: 'dot' }), chg = svg('g', { class: 'chg' }, arcBg, arc, curlL, curlR), cross = svg('svg', { class: 'cross', viewBox: '0 0 80 80' }, dot, svg('circle', { class: 'rd', cx: '40', cy: '40', r: '9' }), chg) as SVGSVGElement, Cross = new Slot(cross);
  // world markers
  const tags = Array.from({ length: NUM_PLAYERS }, () => { const nm = h('span'), e = mk('tag', nm, h('i')); return { s: new Slot(e), n: new Slot(nm), bub: null as HTMLElement | null, until: 0, big: '' }; });
  const swM = new Slot(mk('swm', h('span', { class: 'key' }))), now2 = mk('nowp');
  const passM = new Slot(mk('passm', svg('svg', { viewBox: '0 0 24 24' }, svg('path', { d: 'M3 6l9 8 9-8M3 13l9 8 9-8' })))), ballA = new Slot(mk('balla', svg('svg', { viewBox: '0 0 40 40' }, svg('path', { d: 'M9 13L20 4l11 9' }), svg('circle', { cx: '20', cy: '23', r: '7' }))));
  // radar
  const cv = h('canvas', { class: 'radar', width: 336, height: 224 }), g = cv.getContext('2d')!, RW = 336, RH = 224;
  // messages
  const banner = mk('banner'), phase = mk('phase'), ticker = mk('ticker'), prompt = mk('prompt'), train = mk('train'), log = mk('chatlog'), info = h('div', { class: 'info' }), board = mk('board'), spec = mk('spec', 'Spectating');
  const world = mk('world', tags.map(t => t.s.el), passM.el, swM.el, ballA.el, cross);
  el.append(world, score, meBox, cv, banner, phase, ticker, prompt, train, log, info, spec, board, now2); board.hidden = spec.hidden = train.hidden = true;

  let W = innerWidth, H = innerHeight, rem = 16, on = false, info0: HudInfo | null = null, frame0: Frame | null = null; const size = () => { W = innerWidth; H = innerHeight; rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16; }; addEventListener('resize', size); document.fonts?.ready.then(size); size();
  const v = new Vector3(), P = { x: 0, y: 0, z: 0, on: false };
  const project = (x: number, y: number, z: number, cam: HudInfo['camera']) => { v.set(x, y, z).applyMatrix4(cam.matrixWorldInverse); P.z = -v.z; v.applyMatrix4(cam.projectionMatrix); const f = P.z < 0 ? -1 : 1; P.x = (v.x * .5 + .5) * W; P.y = (-v.y * .5 + .5) * H; P.on = P.z > .1 && P.x > 0 && P.x < W && P.y > 0 && P.y < H; if (f < 0) { P.x = v.x; P.y = v.y; } };
  // cached state
  const c = { a: -1, b: -1, clk: '', chi: -1, stam: -1, ready: false, me: -2, low: false, charging: false, ch: -1, curl: 9, col: '', spec: false, cine: false, tickRadar: 0, sw: -1, swHold: false, train: '', ping: '', board: false, boardAt: 0, prompt: '', cam: '', gold: false, own: false };
  const key = (a: Action) => keyLabel(boundTo(ctxApp()?.settings, a));
  const nameOf = (id: number) => info0?.names[id] || CHARS[frame0?.state.players[id]?.char ?? 0].name, teamOf = (id: number) => (id >= TEAM_SIZE ? 1 : 0);
  const cls = (e: Element, k: string, on: boolean) => e.classList.toggle(k, on);
  let games = store.get('games', 0), seen = store.get<Record<string, number>>('seen', {}), promptT = 0, promptA = '', bannerT = 0, phaseT = 0, fpsT = 0;

  // ---------- messages
  const anim = (e: Element) => { e.classList.remove('go'); void (e as HTMLElement).offsetWidth; e.classList.add('go'); };
  function goal(e: Extract<SimEvent, { t: 'goal' }>) {
    const who = nameOf(e.who); banner.style.setProperty('--tc', e.team ? '#b3172b' : '#0c7d5f');
    banner.replaceChildren(ink('stroke-wide'), h('h2', null, e.own ? 'Own goal' : 'Goal'), h('p', null, h('b', null, who), h('span', null, e.power !== 'none' ? CHARS.find(x => x.power === e.power)!.powerName : ''), h('span', null, `${Math.round(e.speed * 3.6)} km/h`))); anim(banner); clearTimeout(bannerT); bannerT = window.setTimeout(() => banner.classList.remove('go'), 3600);
    add(e.team, who, e.own ? 'own goal' : 'scored', '');
  }
  function flourish(kind: PowerKind, who: number, def: boolean) {
    const C = CHARS.find(x => x.power === kind); if (!C) return; const mine = frame0 && who === frame0.me; const b = mk('pw' + (mine ? ' mine' : ''), ink('g-' + kind), ink('stroke-wide', 'st'), h('h2', null, def ? C.defName : C.powerName)); b.style.setProperty('--chi', C.color); phase.after(b); setTimeout(() => b.remove(), 1500);
  }
  function msg(t: string, sub = '') { phase.replaceChildren(h('h2', null, t), sub ? h('p', null, sub) : ''); anim(phase); clearTimeout(phaseT); phaseT = window.setTimeout(() => phase.classList.remove('go'), 1900); }
  function add(team: number, a: string, verb: string, b: string) { const r = h('div', { css: { '--tc': TEAM_UI[team].ink } }, h('b', null, a), ' ' + verb + ' ', b && h('b', { css: { color: TEAM_UI[1 - team].ink } }, b)); ticker.append(r); while (ticker.childElementCount > 3) ticker.firstElementChild!.remove(); setTimeout(() => r.classList.add('out'), 4200); setTimeout(() => r.remove(), 4600); }
  // ---------- quick chat
  const sent: number[] = []; let muted = 0;
  function say(who: number, id: number) {
    if (!CHAT[id]) return; const t = tags[who]; if (t) { t.bub?.remove(); t.bub = h('em', null, CHAT[id]); t.s.el.append(t.bub); const b = t.bub; t.until = performance.now() + 2600; setTimeout(() => { b.remove(); if (t.bub === b) t.bub = null; }, 2600); }
    const r = h('div', { css: { '--tc': TEAM_UI[teamOf(who)].ink } }, h('b', null, nameOf(who)), ' ' + CHAT[id]); log.append(r); while (log.childElementCount > 4) log.firstElementChild!.remove(); setTimeout(() => r.remove(), 4500); ctxApp()?.audio.ui('tick');
  }
  /** mine: three messages within 2.5 s mute the chat for 3 s (the server applies the same rule online) */
  function mineOk() { const t = performance.now(); if (t < muted) { note(); return false; } while (sent.length && t - sent[0] > 2500) sent.shift(); sent.push(t); if (sent.length >= 3) { muted = t + 3000; sent.length = 0; note(); } return true; }
  const noteEl = mk('note'); el.append(noteEl); function note() { noteEl.textContent = 'Chat disabled for 3 seconds'; noteEl.classList.add('on'); setTimeout(() => { if (performance.now() >= muted) noteEl.classList.remove('on'); }, Math.max(0, muted - performance.now()) + 30); }
  // ---------- scoreboard
  function drawBoard(f: Frame) {
    const s = f.state; board.replaceChildren(...[0, 1].map(t => h('div', { css: { '--tc': TEAM_UI[t].ink } }, h('h3', null, h('span', null, TEAMS[t].name), h('big', null, s.score[t])), h('div', { class: 'r hd' }, h('span'), h('span', null, 'Goals'), h('span', null, 'Assists'), h('span', null, 'Saves')), s.players.slice(t * TEAM_SIZE, t * TEAM_SIZE + TEAM_SIZE).map(p => h('div', { class: 'r' + (p.id === f.me ? ' me' : '') }, h('span', null, h('b', null, nameOf(p.id)), h('em', null, POSITIONS[p.slot] + (p.bot ? ', bot' : ''))), h('span', null, p.goals), h('span', null, p.assists), h('span', null, p.saves))))));
  }
  // ---------- radar
  const pitchImg = h('canvas', { width: RW, height: RH }); { const p = pitchImg.getContext('2d')!; p.fillStyle = 'rgba(9,24,30,.62)'; p.beginPath(); p.roundRect(0, 0, RW, RH, 12); p.fill(); p.strokeStyle = 'rgba(244,239,226,.42)'; p.lineWidth = 2; p.strokeRect(12, 12, RW - 24, RH - 24); p.beginPath(); p.moveTo(RW / 2, 12); p.lineTo(RW / 2, RH - 12); p.stroke(); p.beginPath(); p.arc(RW / 2, RH / 2, 26, 0, 7); p.stroke(); p.lineWidth = 5; p.beginPath(); p.moveTo(9, RH / 2 - 16); p.lineTo(9, RH / 2 + 16); p.moveTo(RW - 9, RH / 2 - 16); p.lineTo(RW - 9, RH / 2 + 16); p.stroke(); }
  function radar(f: Frame) {
    const s = f.state, sx = (RW - 24) / 2 / HALF_L, sy = (RH - 24) / 2 / HALF_W, flip = f.me >= TEAM_SIZE ? -1 : 1; g.clearRect(0, 0, RW, RH); g.drawImage(pitchImg, 0, 0);
    for (let i = 0; i < s.players.length; i++) { const p = s.players[i]; if (i === f.me) continue; g.fillStyle = TEAM_UI[p.team].ink; g.beginPath(); g.arc(RW / 2 + p.p[0] * sx * flip, RH / 2 + p.p[2] * sy * flip, 7, 0, 7); g.fill(); }
    if (f.me >= 0) { const p = s.players[f.me], x = RW / 2 + p.p[0] * sx * flip, y = RH / 2 + p.p[2] * sy * flip, a = Math.atan2(Math.cos(p.yaw) * flip, Math.sin(p.yaw) * flip); g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = 'rgba(244,239,226,.2)'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 54, -.55, .55); g.fill(); g.fillStyle = '#f4efe2'; g.beginPath(); g.moveTo(14, 0); g.lineTo(-9, 9); g.lineTo(-4, 0); g.lineTo(-9, -9); g.fill(); g.restore(); }
    g.fillStyle = '#fff'; g.strokeStyle = '#08161b'; g.lineWidth = 3; g.beginPath(); g.arc(RW / 2 + s.ball.p[0] * sx * flip, RH / 2 + s.ball.p[2] * sy * flip, 6 + Math.min(5, s.ball.p[1] * .7), 0, 7); g.stroke(); g.fill();
  }
  // ---------- first-match key hints: one at a time, each shown a few times ever
  function hint(f: Frame, hi: HudInfo) {
    if (isSimple(ctxApp()?.settings) || games > 2 || hi.prompt || f.me < 0 || f.state.phase !== 'play') { setPrompt(''); return; } const s = f.state, me = s.players[f.me], o = s.ball.owner; let a = '';
    if (me.chi >= CHI_MAX) a = 'power'; else if (o === f.me) a = me.charge > 0 ? 'curl' : (seen.dodge ?? 0) < 4 && s.players.some(p => p.team !== me.team && Math.hypot(p.p[0] - me.p[0], p.p[2] - me.p[2]) < 2.6) ? 'dodge' : (seen.shoot ?? 0) < 4 ? 'shoot' : 'pass'; else if (o >= 0 && teamOf(o) !== me.team && Math.hypot(s.players[o].p[0] - me.p[0], s.players[o].p[2] - me.p[2]) < 4.5) a = 'tackle'; else if ((hi.switchTo ?? -1) >= 0 && (seen.switch ?? 0) < 5) a = 'switch'; else if (o >= 0 && teamOf(o) === me.team && (seen.call ?? 0) < 4) a = 'call';
    if ((seen[a] ?? 0) >= 6) a = ''; if (a !== promptA) { if (performance.now() - promptT < 900 && promptA) return; promptT = performance.now(); if (a) { seen[a] = (seen[a] ?? 0) + 1; store.set('seen', seen); } setPrompt(a); }
  }
  const HINTS: Record<string, [Action | '', string]> = { shoot: ['shoot', 'Hold to charge a shot'], pass: ['pass', 'Pass'], curl: ['', 'Swipe as you let go to curl it'], tackle: ['tackle', 'Tackle'], dodge: ['skill', 'Dodge'], call: ['pass', 'Call for the ball'], switch: ['switch', 'Switch player. Hold to choose'], power: ['power', 'Hold for your power'] };
  function setPrompt(a: string) { if (a === promptA && a === c.prompt) return; promptA = c.prompt = a; cls(prompt, 'on', !!a); if (a) { const [k, t] = HINTS[a]; prompt.replaceChildren(k ? h('span', { class: 'key' }, key(k)) : '', t); } }
  // ---------- Simple controls: what the four keys do right now
  const MOVES = ['pass', 'shoot', 'tackle', 'power'] as const, moveE = MOVES.map(() => { const k = h('span', { class: 'key' }), t = h('b'); return { k, t, el: mk('mv', k, t), s: '' }; }), moves = mk('moves', [2, 0, 1, 3].map(i => moveE[i].el)); el.append(moves); let movesOn = false, movesT = 0;
  function drawMoves(m: HudInfo['moves'], now: number) {
    if (!!m !== movesOn) { movesOn = !!m; cls(moves, 'on', movesOn); movesT = 0; if (m) MOVES.forEach((a, i) => { moveE[i].k.textContent = key(a); }); }
    if (!m || now < movesT) return; movesT = now + 160; for (let i = 0; i < 4; i++) { const e = moveE[i], t = m[MOVES[i]]; if (t === e.s) continue; e.s = t; if (t) e.t.textContent = t; cls(e.el, 'off', !t); cls(e.el, 'hot', t === 'Power'); }
  }

  return {
    drawsPrompts: true,
    show(o) { if (o && !on) { size(); c.me = -2; } on = o; el.hidden = !o; if (!o) { banner.classList.remove('go'); phase.classList.remove('go'); ticker.replaceChildren(); log.replaceChildren(); setPrompt(''); } },
    chat(who, id) { if (who !== frame0?.me || mineOk()) say(who, id); },
    update(f, hi) {
      info0 = hi; frame0 = f; record.frame(f); if (!on) return; const s = f.state, me = f.me >= 0 ? s.players[f.me] : null, cam = hi.camera, wide = hi.camMode === 'wide', away = hi.camMode !== 'first', cine = !!hi.cinematic || s.phase === 'intro' || s.phase === 'end';
      // score line
      if (s.score[0] !== c.a) { if (c.a >= 0) anim(sc[0]); c.a = s.score[0]; sc[0].textContent = String(c.a); } if (s.score[1] !== c.b) { if (c.b >= 0) anim(sc[1]); c.b = s.score[1]; sc[1].textContent = String(c.b); }
      const gold = s.phase === 'golden' || (s.clock <= 0 && s.phase !== 'end'), sec = gold ? -1 : Math.ceil(s.clock - 1e-3); if (sec !== c.ch) { c.ch = sec; clk.textContent = gold ? 'Golden goal' : clock(s.clock); cls(clk, 'low', !gold && s.clock <= 30); }
      if (cine !== c.cine) { c.cine = cine; cls(el, 'cine', cine); } if (away !== (c.cam === 'w')) { c.cam = away ? 'w' : 'f'; cls(el, 'wide', away); } if (hi.spectating !== c.spec) { c.spec = hi.spectating; spec.hidden = !hi.spectating; }
      // me
      if (f.me !== c.me) { if (c.me >= 0 && me) { now2.replaceChildren('Now playing as ', h('b', null, CHARS[me.char].name)); anim(now2); } if (me) meName.textContent = CHARS[me.char].name; c.me = f.me; c.chi = c.stam = -1; meBox.hidden = !me; if (me) { const C = CHARS[me.char]; el.style.setProperty('--chi', C.color); if (!glyphs.has(C.power)) glyphs.set(C.power, ink('g-' + C.power)); chiGlyph.replaceChildren(glyphs.get(C.power)!); chiKey.textContent = key('power'); } }
      if (me) {
        const k = Math.round(Math.min(1, me.chi / CHI_MAX) * 100); if (k !== c.chi) { c.chi = k; chiFill.style.setProperty('--p', String(k / 100)); const r = k >= 100; if (r !== c.ready) { c.ready = r; cls(chi, 'ready', r); cls(cross, 'rdy', r); chiKey.textContent = key('power'); } }
        const st = Math.round(me.stamina * 60); if (st !== c.stam) { c.stam = st; stamI.style.transform = `scaleX(${st / 60})`; const low = st < 13; if (low !== c.low) { c.low = low; cls(stam, 'low', low); } }
      }
      // crosshair + charge
      const ax = hi.aim ? (hi.aim[0] * .5 + .5) * W : W / 2, ay = hi.aim ? (-hi.aim[1] * .5 + .5) * H : H / 2, showX = !!me && !cine; Cross.op(showX && !away ? 1 : me && me.charge > 0 && showX ? 1 : 0); Cross.at(ax, ay);
      const ch = me ? me.charge : 0, chOn = ch > .01; if (chOn !== c.charging) { c.charging = chOn; cls(cross, 'on', chOn); if (!chOn) { c.curl = 9; c.stam = -1; } } if (chOn) { const q = Math.round(ch * 50); if (q !== c.tickRadar) { c.tickRadar = q; arc.style.strokeDashoffset = String(ARC * (1 - q / 50)); const col = ch > .97 ? 'max' : ''; if (col !== c.col) { c.col = col; cls(cross, 'max', !!col); } } const cu = Math.round(hi.chargeCurl * 10); if (cu !== c.curl) { c.curl = cu; curlL.style.opacity = String(cu < 0 ? .3 - cu * .07 : .28); curlR.style.opacity = String(cu > 0 ? .3 + cu * .07 : .28); } }
      // names, pass target, ball
      const cx = cam.position.x, cz = cam.position.z, cy = cam.position.y, now = performance.now();
      for (let i = 0; i < s.players.length; i++) {
        const p = s.players[i], t = tags[i], talk = t.until > now, mate = me ? p.team === me.team : true, self = i === f.me; if (cine || (self && !wide) || (!mate && !talk && !(wide && s.ball.owner === i))) { t.s.op(0); continue; }
        project(p.p[0], p.p[1] + (p.act === 'slide' || p.act === 'knockdown' ? 1.1 : 2.12), p.p[2], cam); if (!P.on || P.x < 3 * rem || P.x > W - 3 * rem || (P.y < 5.2 * rem && Math.abs(P.x - W / 2) < 13 * rem) || (P.y > H - 11 * rem && (P.x < 16 * rem || P.x > W - 13 * rem))) { t.s.op(0); continue; }
        const d = Math.hypot(p.p[0] - cx, p.p[1] - cy, p.p[2] - cz); t.s.op(talk ? 1 : wide ? (self ? 1 : .75) : Math.max(.35, Math.min(.95, 1.15 - d / 48))); t.s.at(P.x, P.y, wide ? 1 : Math.max(.78, Math.min(1.08, 1.12 - d / 90))); t.n.text(self ? 'You' : nameOf(i)); const b = self ? 'me' : p.team ? 'b' : 'a'; if (t.big !== b) { t.big = b; (t.s.el as HTMLElement).style.setProperty('--tc', self ? 'var(--saffron)' : TEAM_UI[p.team].ink); }
      }
      const pt = hi.passTarget; if (pt >= 0 && me && !cine) { const p = s.players[pt]; project(p.p[0], p.p[1] + 2.12, p.p[2], cam); passM.op(P.on ? 1 : 0); if (P.on) passM.at(P.x, P.y - 1.9 * rem); } else passM.op(0);
      const sw = cine || !me ? -1 : hi.switchTo ?? -1; if (sw !== c.sw || !!hi.switchHold !== c.swHold) { c.sw = sw; c.swHold = !!hi.switchHold; cls(swM.el, 'pick', c.swHold); if (sw >= 0) swM.el.firstElementChild!.textContent = key(isSimple(ctxApp()?.settings) ? 'pass' : 'switch'); }
      if (sw >= 0) { const p = s.players[sw]; project(p.p[0], p.p[1] + 2.12, p.p[2], cam); const off = !P.on || P.x < 4 * rem || P.x > W - 4 * rem; swM.op(off && !c.swHold ? 0 : 1); if (!off) swM.at(P.x, P.y - 2.3 * rem); else if (c.swHold) swM.at(W / 2, H * .3); } else swM.op(0);
      const own = me != null && s.ball.owner === f.me; if (cine || !me || wide || own) ballA.op(0); else {
        project(s.ball.p[0], s.ball.p[1], s.ball.p[2], cam); if (P.on && P.x > W * .04 && P.x < W * .96 && P.y < H * .94 && P.y > H * .05) ballA.op(0); else { v.set(s.ball.p[0], s.ball.p[1], s.ball.p[2]).applyMatrix4(cam.matrixWorldInverse); const a = Math.atan2(v.x, v.z < 0 ? v.y : -Math.abs(v.z) * .7 + v.y), R = 11 * rem; ballA.op(1); ballA.at(W / 2 + Math.sin(a) * R, H / 2 - Math.cos(a) * R, 1, a); }
      }
      if ((s.tick % 3 === 0 || f.dt > .03) && !cine) radar(f);
      drawMoves(hi.moves, now);
      // slow stuff
      if (hi.scoreboard !== c.board) { c.board = !!hi.scoreboard; board.hidden = !c.board; c.boardAt = 0; } if (c.board && now > c.boardAt) { c.boardAt = now + 500; drawBoard(f); }
      const pr = hi.prompt; const tk = pr ? pr.title + pr.step + pr.done : ''; if (tk !== c.train) { c.train = tk; train.hidden = !pr; if (pr) { train.replaceChildren(h('div', { class: 'dots' }, Array.from({ length: pr.steps }, (_, i) => h('i', { class: i < pr.step || pr.done ? 'on' : '' }))), h('h3', null, pr.title), h('p', null, pr.text)); cls(train, 'done', pr.done); } }
      fpsT += f.dt; if (fpsT > .5) { fpsT = 0; hint(f, hi); const t = hi.online ? `${Math.round(hi.ping)} ms` : ''; if (t !== c.ping) { c.ping = t; info.textContent = t; cls(info, 'bad', hi.online && hi.ping > 160); } }
    },
    onEvent(e, f) {
      frame0 = f; record.event(e, f);
      if (e.t === 'phase') { if (e.phase === 'end') { games++; store.set('games', games); } if (e.phase === 'kickoff') msg('Kick off'); else if (e.phase === 'golden') msg('Golden goal', 'Next goal wins'); else if (e.phase === 'end') msg('Full time'); else if (e.phase === 'half') msg('Half time'); if (e.phase === 'intro') record.reset(); }
      else if (e.t === 'goal') { const g = record.goals.at(-1); if (g) g.name = nameOf(e.who); goal(e); }
      else if (e.t === 'powerup') { const p = f.state.players[e.who]; flourish(e.kind, e.who, !!p && f.state.ball.owner !== e.who); }
      else if (e.t === 'clash') msg('Clash');
      else if (e.t === 'save') { if (e.who >= 0) add(teamOf(e.who), nameOf(e.who), e.caught ? 'caught it' : 'saved it', ''); }
      else if (e.t === 'steal') { if (e.from >= 0 && (e.who === f.me || e.from === f.me)) add(teamOf(e.who), nameOf(e.who), 'robbed', nameOf(e.from)); }
    },
    dispose() { removeEventListener('resize', size); el.remove(); },
  };
}
