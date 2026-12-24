/** All menu screens. One root element, one screen at a time, built from plain DOM; every action goes through IApp / INet. */
import { ACTIONS, actionsFor, boundTo, defaultKey, isSimple, keyLabel, type Action } from '../game/bindings';
import type { LobbyPlayer, LobbyState } from '@ds/shared';
import type { IApp, Quality, Settings } from '../contracts';
import { CHARS, LENGTHS, LEVELS, POSITIONS, SPOTS, STADIUMS, TEAMS, TEAM_SIZE, TEAM_UI, TIPS, clock2, defaultChar, mvp, record, type CharId, type Difficulty, type EndData, type StadiumId, type Team } from './data';
import { add, asset, ctx, h, store } from './dom';

type Name = 'home' | 'fighter' | 'match' | 'online' | 'lobby' | 'settings' | 'controls' | 'pause' | 'end' | 'loading';
export type MenuScreen = 'home' | 'lobby' | 'pause' | 'end' | 'loading' | 'online' | 'settings' | 'controls';
export interface IMenu {
  /** data: EndData for 'end'; { online?: boolean; training?: boolean } for 'pause'; { stadium?: StadiumId; title?: string } for 'loading'. */
  show(which: MenuScreen, data?: unknown): void; hide(): void; progress(k: number, label: string): void;
  readonly visible: boolean; toast(msg: string): void;
}
const I = { back: 'M10 3 5 8l5 5', left: 'M10 3 5 8l5 5', right: 'M6 3l5 5-5 5', online: 'M2.2 8a5.8 5.8 0 1 0 11.6 0A5.8 5.8 0 1 0 2.2 8M2.4 8h11.2M8 2.2c-3.6 3.6-3.6 8 0 11.6M8 2.2c3.6 3.6 3.6 8 0 11.6', training: 'M2.2 8a5.8 5.8 0 1 0 11.6 0A5.8 5.8 0 1 0 2.2 8M5.6 8a2.4 2.4 0 1 0 4.8 0A2.4 2.4 0 1 0 5.6 8' };
const icon = (d: string) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 16 16'); const p = document.createElementNS(s.namespaceURI, 'path') as SVGPathElement; for (const [k, v] of Object.entries({ d, fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, v); s.append(p); return s; };

export function createMenu(root: HTMLElement, app: IApp): IMenu {
  ctx.app = app; const el = h('div', { class: 'ds menu', hidden: true }); root.append(el);
  const toastEl = h('div', { class: 'toast', role: 'status' }); let toastT = 0;
  const toast = (m: string) => { toastEl.textContent = m; toastEl.classList.add('on'); clearTimeout(toastT); toastT = window.setTimeout(() => toastEl.classList.remove('on'), 2600); };
  const pick = store.get('pick', { char: 0 as CharId, team: 0 as Team, slot: 3, stadium: 'dragon' as StadiumId, duration: 240, difficulty: 1 as Difficulty });
  const save = () => store.set('pick', pick);
  let stack: Name[] = [], cur: Name | '' = '', scr: HTMLElement | null = null, data: unknown = null, busy = false;
  let refresh: (() => void) | null = null, tick = 0, capture: ((e: Event, code: string) => void) | null = null, preview: string | null = null;
  const S = () => app.settings, ui = (k: Parameters<typeof app.audio.ui>[0]) => app.audio.ui(k);

  // ---------- shared pieces
  const img = (n: string) => { const d = h('div', { class: 'pic' }); d.style.backgroundImage = `url(${asset(n)})`; return d; };
  const top = (title: string, ...right: (Node | string)[]) => h('div', { class: 'top' }, h('button', { class: 'back', 'aria-label': 'Back', on: { click: back } }, icon(I.back)), h('h2', null, title), h('div', { class: 'sp' }), ...right);
  const cta = (label: string, fn: () => void, o: { disabled?: boolean } = {}) => h('button', { class: 'cta', 'data-main': true, disabled: o.disabled, on: { click: fn } }, h('span', null, label));
  /** one white sheet on the left; whatever stands to its right stays in the open scene */
  const sheet = (name: string, ...kids: Parameters<typeof h>[2][]) => h('div', { class: 'scr ' + name }, h('div', { class: 'sheet' }, ...kids));
  const seg = <T,>(label: string, items: readonly T[], on: T, text: (v: T, i: number) => string, fn: (v: T) => void) => { const r = h('div', { class: 'seg' }, items.map((v, i) => h('button', { 'aria-pressed': String(v === on), on: { click: (e: Event) => { fn(v); save(); pressed(r, e.currentTarget as Element); } } }, text(v, i)))); return h('div', { class: 'group' }, h('h3', null, label), r); };
  const pressed = (box: Element, on: Element) => { for (const c of box.querySelectorAll('[aria-pressed]')) c.setAttribute('aria-pressed', String(c === on)); };
  /** the fighter stands in the middle of the space the sheet leaves free */
  const showChar = (c: CharId | null, team: Team) => {
    const r = scr?.querySelector('.sheet')?.getBoundingClientRect(), at = r ? (r.right + innerWidth) / 2 / innerWidth : .5, k = c == null ? null : `${c}/${team}/${at.toFixed(3)}`;
    if (c != null) el.style.setProperty('--chi', CHARS[c].color); if (k !== preview) { preview = k; app.previewChar(c, team, at); }
  };
  const live = () => cur !== 'loading' && !stack.includes('pause') && !stack.includes('end');         // a match on screen needs no fighter
  addEventListener('resize', () => { if (!el.hidden && live() && cur !== 'lobby') showChar(pick.char, pick.team); });

  // ---------- navigation
  function go(n: Name, o: { replace?: boolean; reset?: boolean } = {}) { if (o.reset) stack = []; if (o.replace) stack.pop(); stack.push(n); render(); }
  function back() {
    ui('back'); const n = cur;
    if (n === 'pause') return app.resume();
    if (n === 'lobby' || n === 'online') { refresh = null; app.net.leave(); }          // leaving fires a change: this screen must not answer it
    if (stack.length > 1) { stack.pop(); render(); }
  }
  function render() {
    const n = stack.at(-1)!; cur = n; refresh = null; capture = null; clearInterval(tick);
    const next = SCREENS[n](); next.dataset.screen = n; if (scr) scr.replaceWith(next); else el.prepend(next); scr = next; el.hidden = false; root.classList.add('menu-on');
    if (!el.contains(toastEl)) el.append(toastEl);
    if (!live()) preview = null; else if (n !== 'lobby') showChar(pick.char, pick.team); else (refresh as (() => void) | null)?.();
    (next.querySelector<HTMLElement>('[autofocus]') ?? next.querySelector<HTMLElement>('[data-main]:not(:disabled)'))?.focus({ preventScroll: true });
  }

  // ---------- screens
  const SCREENS: Record<Name, () => HTMLElement> = {
    home() {
      const nm = h('h2'), tt = h('p'), who = () => { const c = CHARS[pick.char]; nm.textContent = c.name; tt.textContent = c.title; };
      const turn = (d: number) => { pick.char = ((pick.char + d + CHARS.length) % CHARS.length) as CharId; save(); who(); showChar(pick.char, pick.team); }; who();
      const tile = (t: string, line: string, ic: string, fn: () => void) => h('button', { class: 'card tile', on: { click: fn } }, icon(ic), h('b', null, t), h('span', null, line));
      const scr = sheet('home', h('h1', { class: 'logo', 'aria-label': 'Dragon Strike' }, h('b', { 'aria-hidden': 'true' }, 'Dragon'), h('b', { 'aria-hidden': 'true', class: 'cutw' }, h('i', null, 'Strike'), h('i', null, 'Strike'))),
        h('div', { class: 'modes' }, h('button', { class: 'play', autofocus: true, on: { click: () => go('match') } }, h('b', null, 'Play'), h('span', null, 'Five a side against bots')),
          tile('Online', 'Play with friends', I.online, () => go('online')), tile('Training', 'Learn the moves', I.training, () => run(() => app.training(pick.char)))),
        h('div', { class: 'links' }, h('button', { class: 'txt', on: { click: () => go('settings') } }, 'Settings'), h('button', { class: 'txt', on: { click: () => go('controls') } }, 'Controls')));
      scr.append(h('div', { class: 'who' }, h('button', { class: 'arr', 'aria-label': 'Previous fighter', on: { click: () => turn(-1) } }, icon(I.left)), h('button', { class: 'id', title: 'See this fighter', on: { click: () => go('fighter') } }, nm, tt), h('button', { class: 'arr', 'aria-label': 'Next fighter', on: { click: () => turn(1) } }, icon(I.right))));
      return scr;
    },

    fighter() {
      const left = h('div', { class: 'bioc' }), right = h('div', { class: 'pows' });
      const draw = () => {
        const c = CHARS[pick.char];
        left.replaceChildren(h('h2', null, c.name), h('div', { class: 'ttl' }, c.title), h('p', null, c.bio), h('div', { class: 'stats' }, ([['Speed', c.speed], ['Shot', c.shot], ['Strength', c.strength], ['Agility', c.agility], ['Control', c.control]] as [string, number][]).flatMap(([n, v]) => [h('span', null, n), h('div', { class: 'bar', role: 'img', 'aria-label': `${Math.round(v * 100)} of 100` }, h('i', { css: { '--v': v } }))])));
        right.replaceChildren(h('h3', null, 'Chi powers'), h('div', { class: 'pow' }, h('b', null, c.powerName), h('p', null, c.powerDesc), h('small', null, 'With the ball')), h('div', { class: 'pow' }, h('b', null, c.defName), h('p', null, c.defDesc), h('small', null, 'Without the ball')));
      };
      const roster = h('div', { class: 'roster' }, CHARS.map(c => face(c.id, pick.char === c.id, b => { pick.char = c.id; save(); pressed(roster, b); draw(); showChar(pick.char, pick.team); })));
      draw(); return sheet('fighter', top('Fighters'), roster, h('div', { class: 'split' }, left, right), h('div', { class: 'foot' }, cta('Done', back)));
    },

    match() {
      const st = h('div', { class: 'stadiums' }, STADIUMS.map(s => h('button', { class: 'card stadium', 'aria-pressed': String(pick.stadium === s.id), on: { click: (e: Event) => { pick.stadium = s.id; save(); pressed(st, e.currentTarget as Element); app.previewStadium(s.id).catch(() => {}); } } }, img(`stadium-${s.id}.webp`), h('b', null, s.name), h('span', null, s.line))));
      const posName = h('span', null, POSITIONS[pick.slot]);
      const pitch = h('div', { class: 'pitch' }, SPOTS.map(([x, y], i) => h('button', { class: 'spot', title: POSITIONS[i], 'aria-label': POSITIONS[i], 'aria-pressed': String(pick.slot === i), css: { left: `${6 + x * 88}%`, top: `${y * 100}%` }, on: { click: (e: Event) => { pick.slot = i; save(); pressed(pitch, e.currentTarget as Element); posName.textContent = POSITIONS[i]; } } })));
      const team = seg('Team', [0, 1] as Team[], pick.team, t => TEAMS[t].name, t => { pick.team = t; showChar(pick.char, t); }); team.querySelectorAll<HTMLElement>('button').forEach((b, i) => b.style.setProperty('--tc', TEAM_UI[i].ink)); team.classList.add('teams');
      return sheet('setup', top('Set up your match'), st, h('div', { class: 'opts' }, h('div', { class: 'group' }, h('h3', null, 'Position ', posName), pitch), h('div', { class: 'stack' }, team, seg('Length', LENGTHS, pick.duration, v => `${v / 60} min`, v => { pick.duration = v; }), seg('Bots', [0, 1, 2] as Difficulty[], pick.difficulty, v => LEVELS[v].name, v => { pick.difficulty = v; }))),
        h('div', { class: 'foot' }, cta('Kick off', () => run(() => app.playOffline({ ...pick, name: S().name || 'Player' }))), h('button', { class: 'txt', on: { click: () => go('fighter') } }, 'Change fighter')));
    },

    online() {
      const body = h('div', { class: 'sheet' }), wrap = h('div', { class: 'scr online' }, body), room = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? ''; let t0 = 0, err = '', code = room;
      const name = () => { const n = S().name.trim().slice(0, 16); return n || 'Player'; };
      const act = async (f: () => Promise<void>) => { err = ''; t0 = performance.now(); ui('confirm'); try { const p = f(); draw(); await p; } catch (e) { err = e instanceof Error && e.message ? e.message : 'Could not connect. Try again.'; ui('error'); } if (cur === 'online') draw(); };
      let mode = '';
      const draw = () => {
        const st = app.net.status, wait = st === 'waking' || st === 'connecting'; if (st === 'lobby' && app.net.lobby) return go('lobby');
        const m = wait ? 'wait' : 'form' + err; if (m === mode) { if (wait) wake(); return; } mode = m;
        if (wait) {
          body.replaceChildren(top('Online'), h('div', { class: 'wake' }, h('h3', null, ''), h('div', { class: 'load-bar' }, h('i', { class: 'b' })), h('p', null, ''))); wake(); return;
        }
        const go2 = h('button', { disabled: code.length < 4, on: { click: () => act(() => app.net.join(code, name())) } }, 'Join'), inp = h('input', { value: code, maxlength: 6, placeholder: 'Code', 'aria-label': 'Room code', autocomplete: 'off', spellcheck: 'false', on: { input: () => { code = inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); go2.disabled = code.length < 4; }, keydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && code.length >= 4) go2.click(); } } });
        body.replaceChildren(top('Online'), h('div', { class: 'body' },
          h('div', { class: 'field' }, h('label', { for: 'nm' }, 'Your name'), h('input', { id: 'nm', value: S().name === 'Player' ? '' : S().name, placeholder: 'Player', maxlength: 16, autocomplete: 'off', spellcheck: 'false', on: { input: (e: any) => { S().name = e.target.value.trim() || 'Player'; }, change: () => app.saveSettings() } })),
          h('div', { class: 'big' }, h('div', null, h('h3', null, 'Create a room'), h('p', null, 'Up to 10 players. Bots fill the rest.')), cta('Create', () => act(() => app.net.create(name())))),
          h('div', { class: 'big' }, h('div', null, h('h3', null, 'Join friends'), h('p', null, 'Type the code they sent you.')), h('div', { class: 'code' }, inp, go2)),
          h('div', { class: 'err', role: 'alert' }, err)));
        if (room) go2.focus({ preventScroll: true }); else wrap.querySelector<HTMLElement>(S().name === 'Player' ? '#nm' : '.cta')?.focus({ preventScroll: true });
      };
      const wake = () => {
        const s = (performance.now() - (t0 ||= performance.now())) / 1000, k = 1 - Math.exp(-s / 24), b = wrap.querySelector<HTMLElement>('.b'), h3 = wrap.querySelector('h3'), p = wrap.querySelector('p'); if (!b || !h3 || !p) return; b.style.setProperty('--p', k.toFixed(3));
        const a = s < 2.5 ? 'Connecting' : 'Waking the server', c = s < 2.5 ? '' : s < 60 ? `It naps when nobody plays. Usually ready within a minute. ${Math.floor(s)} s` : 'Taking longer than usual. Still trying.'; if (h3.textContent !== a) h3.textContent = a; if (p.textContent !== c) p.textContent = c;
      };
      tick = window.setInterval(() => { if (mode === 'wait') wake(); }, 250); refresh = draw; onErr = m => { err = m; mode = ''; draw(); }; draw(); return wrap;
    },

    lobby() {
      const wrap = h('div', { class: 'sheet' }), out = h('div', { class: 'scr lobby' }, wrap); let sig = '';
      const draw = () => {
        const L = app.net.lobby; if (!L) { stack = stack.filter(x => x !== 'lobby'); if (!stack.length) stack = ['home', 'online']; render(); return; }
        const s = JSON.stringify([L, app.net.pid, scr === out]); if (s === sig) return; sig = s;
        const fk = (document.activeElement as HTMLElement)?.dataset?.k, me = L.players.find(p => p.pid === app.net.pid), host = !!me?.host, humans = L.players.length, ready = L.players.every(p => p.host || p.ready);
        if (me && scr === out) showChar(me.char, me.team);
        const col = (t: Team) => h('div', { class: 'col', css: { '--tc': TEAM_UI[t].ink } }, h('h3', null, TEAMS[t].name), POSITIONS.map((_, i) => slot(L, t, i, L.players.find(p => p.team === t && p.slot === i), me)));
        const step = (k: string, label: string, prev: () => void, next: () => void) => h('div', { class: 'step' }, host && h('button', { 'aria-label': 'Previous', 'data-k': k + '-', on: { click: prev } }, icon(I.left)), h('b', null, label), host && h('button', { 'aria-label': 'Next', 'data-k': k + '+', on: { click: next } }, icon(I.right)));
        const cyc = <T,>(a: readonly T[], v: T, d: number) => a[(Math.max(0, a.indexOf(v)) + d + a.length) % a.length], opts = (o: object) => { ui('tick'); app.net.send({ t: 'opts', ...o }); }, ids = STADIUMS.map(x => x.id), lv = [0, 1, 2] as Difficulty[];
        wrap.replaceChildren(top('Lobby', h('span', { class: 'cdl' }, 'Room code'), h('b', { class: 'cd' }, L.code), h('button', { class: 'copy', 'data-k': 'copy', on: { click: () => copy(`${location.origin}${location.pathname}?room=${L.code}`) } }, 'Copy invite link')),
          h('div', { class: 'cols' }, col(0), col(1)),
          h('div', { class: 'host' }, step('st', STADIUMS.find(x => x.id === L.stadium)!.name, () => opts({ stadium: cyc(ids, L.stadium, -1) }), () => opts({ stadium: cyc(ids, L.stadium, 1) })), step('ln', `${L.duration / 60} min`, () => opts({ duration: cyc(LENGTHS, L.duration, -1) }), () => opts({ duration: cyc(LENGTHS, L.duration, 1) })), step('df', `${LEVELS[L.difficulty].name} bots`, () => opts({ difficulty: cyc(lv, L.difficulty, -1) }), () => opts({ difficulty: cyc(lv, L.difficulty, 1) })), step('sw', L.switching === false ? 'Switching off' : 'Switching on', () => opts({ switching: L.switching === false }), () => opts({ switching: L.switching === false }))),
          h('div', { class: 'foot' }, host ? [cta(L.inMatch ? 'Rejoin' : 'Kick off', () => { ui('confirm'); app.net.send({ t: 'start' }); }), humans > 1 && !ready && h('span', { class: 'muted' }, 'Waiting for players')] : cta(L.inMatch ? 'Join match' : me?.ready ? 'Not ready' : 'Ready', () => { ui('confirm'); app.net.send(L.inMatch ? { t: 'start' } : { t: 'pick', ready: !me?.ready }); }),
            h('div', { class: 'sp' }), h('div', { class: 'strip' }, CHARS.map(c => face(c.id, me?.char === c.id, () => app.net.send({ t: 'pick', char: c.id }))))));
        if (fk) wrap.querySelector<HTMLElement>(`[data-k="${fk}"]`)?.focus({ preventScroll: true });
      };
      refresh = draw; onErr = toast; draw(); return out;
    },

    settings() {
      let tab = store.get('tab', 0); const wrap = h('div', { class: 'sheet' }), panel = h('div', { class: 'panel', role: 'tabpanel' }); const s = S(), sv = () => app.saveSettings();
      const range = (label: string, get: () => number, set: (v: number) => void, min: number, max: number, step: number, fmt: (v: number) => string) => { const out = h('span', { class: 'val' }, fmt(get())), i = h('input', { type: 'range', min, max, step, value: get(), 'aria-label': label, css: { '--v': (get() - min) / (max - min) }, on: { input: () => { const v = +i.value; set(v); i.style.setProperty('--v', String((v - min) / (max - min))); out.textContent = fmt(v); sv(); }, change: () => ui('tick') } }); return h('div', { class: 'line' }, h('span', null, label), i, out); };
      const sw = (label: string, get: () => boolean, set: (v: boolean) => void) => { const b = h('button', { class: 'sw', role: 'switch', 'aria-label': label, 'aria-checked': String(get()), on: { click: () => { set(!get()); b.setAttribute('aria-checked', String(get())); sv(); } } }); return h('div', { class: 'line' }, h('span', null, label), b); };
      const pct = (v: number) => `${Math.round(v * 100)}%`;
      const TABS: [string, () => (Node | Node[])[]][] = [
        ['Graphics', () => { const Q: [Quality | 'auto', string, string][] = [['auto', 'Auto', 'Keeps it smooth'], ['low', 'Low', 'Laptops'], ['medium', 'Medium', 'Balanced'], ['high', 'High', 'Gaming PC'], ['ultra', 'Ultra', 'Everything on']]; const q = h('div', { class: 'quals' }, Q.map(([id, n, d], i) => h('button', { class: 'card qual', 'aria-pressed': String(s.quality === id), on: { click: (e: Event) => { s.quality = id; pressed(q, e.currentTarget as Element); sv(); } } }, h('b', null, n), h('span', null, d), i > 0 && h('div', { class: 'lv' }, [1, 2, 3, 4].map(k => h('i', { class: k <= i ? 'on' : '' })))))); return [q, h('div', { class: 'set' }, sw('Show frame rate', () => s.showFps, v => { s.showFps = v; }))]; }],
        ['View', () => { const c = h('div', { class: 'cams' }, ([['third', 'Third person', 'Behind your player'], ['first', 'First person', 'Through your eyes'], ['wide', 'Wide', 'From the side-line']] as const).map(([id, n, d]) => h('button', { class: 'card cam', 'aria-pressed': String(s.cam === id), on: { click: (e: Event) => { s.cam = id; s.camSet = true; pressed(c, e.currentTarget as Element); sv(); } } }, h('b', null, n), h('span', null, d))));
          return [c, h('div', { class: 'set' }, range('Field of view', () => s.fov, v => { s.fov = v; }, 70, 115, 1, v => `${v}°`), range('Head bob', () => s.headBob, v => { s.headBob = v; }, 0, 1, .05, pct), range('Camera shake', () => s.shake, v => { s.shake = v; }, 0, 1.5, .05, pct), range('Look at the ball', () => s.dribbleView ?? .6, v => { s.dribbleView = v; }, 0, 1, .05, pct), sw('Follow the ball', () => s.autoCam ?? true, v => { s.autoCam = v; }), sw('Cinematics', () => s.cinematics ?? true, v => { s.cinematics = v; }))]; }],
        ['Controls', () => [h('div', { class: 'quals two' }, ([['simple', 'Simple', 'Arrows and four keys. The rest happens by itself'], ['classic', 'Classic', 'WASD, mouse and a key for every move']] as const).map(([id, n, d]) => h('button', { class: 'card qual', 'data-k': 'ct' + id, 'aria-pressed': String((s.controls ?? 'simple') === id), on: { click: () => { s.controls = id; sv(); ui('confirm'); draw(); (panel.querySelector(`[data-k="ct${id}"]`) as HTMLElement | null)?.focus(); } } }, h('b', null, n), h('span', null, d)))),
          isSimple(s) ? h('div', { class: 'set' }, sw('Show keys in play', () => s.showKeys ?? true, v => { s.showKeys = v; }))
            : h('div', { class: 'set' }, range('Mouse speed', () => s.sens, v => { s.sens = v; }, .1, 4, .05, v => v.toFixed(2)), range('Gamepad speed', () => s.padSens ?? 1, v => { s.padSens = v; }, .2, 3, .05, v => v.toFixed(2)), sw('Invert look', () => s.invertY, v => { s.invertY = v; }), sw('Tap to sprint', () => s.toggleSprint, v => { s.toggleSprint = v; })),
          keyList(true)]],
        ['Switching', () => { const M = [['off', 'Off', 'Only when you press the key'], ['assist', 'Assisted', 'Follows your passes, suggests in defence'], ['full', 'Full', 'Always the player nearest the ball']] as const;
          const row = (label: string, get: () => string, set: (v: 'off' | 'assist' | 'full') => void) => { const r = h('div', { class: 'quals three' }, M.map(([id, n, d]) => h('button', { class: 'card qual', 'aria-pressed': String(get() === id), on: { click: (e: Event) => { set(id); pressed(r, e.currentTarget as Element); sv(); } } }, h('b', null, n), h('span', null, d)))); return h('div', { class: 'group' }, h('h3', null, label), r); };
          return [row('First and third person', () => s.switchFirst ?? 'assist', v => { s.switchFirst = v; }), row('Wide view', () => s.switchWide ?? 'full', v => { s.switchWide = v; }), h('p', { class: 'muted' }, isSimple(s) ? `When you do not have the ball, ${keyLabel(boundTo(s, 'pass'))} takes the best placed team-mate. Press it again for the next.` : `Tap ${keyLabel(boundTo(s, 'switch'))} for the best placed team-mate, tap again for the next. Hold it and look or run towards the one you want.`)]; }],
        ['Sound', () => [h('div', { class: 'set', css: { 'grid-template-columns': '34rem' } }, ([['Everything', 'master'], ['Effects', 'sfx'], ['Crowd', 'crowd'], ['Music', 'music']] as const).map(([n, k]) => range(n, () => s.vol[k], v => { s.vol[k] = v; app.audio.setVolumes(s.vol); }, 0, 1, .05, pct)))]],
      ];
      const tabs = h('div', { class: 'tabs', role: 'tablist' }, TABS.map(([n], i) => h('button', { role: 'tab', 'aria-selected': String(tab === i), autofocus: tab === i, on: { click: () => { tab = i; store.set('tab', i); draw(); } } }, n)));
      const draw = () => { [...tabs.children].forEach((b, i) => b.setAttribute('aria-selected', String(i === tab))); panel.replaceChildren(); add(panel, TABS[tab][1]()); panel.scrollTop = 0; };
      draw(); add(wrap, [top('Settings'), tabs, panel]); return h('div', { class: 'scr settings' }, wrap);
    },

    controls: () => sheet('settings', top('Controls'), h('div', { class: 'panel' }, keyList(false))),

    pause() {
      const d = (data ?? {}) as { online?: boolean; training?: boolean }, li = (t: string, fn: () => void, first = false) => h('button', { class: 'li' + (first ? ' first' : ''), autofocus: first, on: { click: fn } }, t);
      return sheet('pause', h('h2', null, d.online ? 'Still playing' : 'Paused'), cta('Resume', () => { ui('confirm'); app.resume(); }), li('Controls', () => go('controls')), li('Settings', () => go('settings')), li(d.training ? 'End training' : 'Leave match', () => app.leaveMatch()));
    },

    end() {
      const d = data as EndData | null; if (!d?.state) return sheet('end', h('div', { class: 'foot' }, cta('Continue', () => app.leaveMatch())));
      const { state: s, setup, me } = d, [a, b] = s.score, my = me >= 0 ? s.players[me].team : 0, res = a === b ? 0 : (a > b ? 0 : 1) === my ? 1 : -1, watch = me < 0;
      const title = watch ? 'Full time' : res > 0 ? 'Victory' : res < 0 ? 'Defeat' : 'Draw', m = mvp(s), M = s.players[m], C = CHARS[M.char], nm = (i: number) => i < 0 ? 'Unknown' : setup.slots[i]?.name ?? '', saves = (t: number) => s.players.reduce((n, p) => n + (p.team === t ? p.saves : 0), 0), pt = record.poss[0] + record.poss[1] || 1, ps = Math.round(record.poss[0] / pt * 100);
      const steals = (t: number) => record.steals.slice(t * TEAM_SIZE, t * TEAM_SIZE + TEAM_SIZE).reduce((x, y) => x + y, 0), cmp = (n: string, x: number, y: number, u = '') => h('div', { class: 'cmp' }, h('b', null, x + u), h('span', null, n), h('b', null, y + u), h('div', { class: 'br', css: { '--v': x + y ? Math.min(.97, Math.max(.03, x / (x + y))) : .5 } }));
      const bits = [M.goals && `${M.goals} goal${M.goals > 1 ? 's' : ''}`, M.assists && `${M.assists} assist${M.assists > 1 ? 's' : ''}`, M.saves && `${M.saves} save${M.saves > 1 ? 's' : ''}`].filter(Boolean).join(', ');
      const online = d.online ?? false, L = app.net.lobby, host = !online || !!L?.players.find(p => p.pid === app.net.pid)?.host;
      return sheet('end', h('h2', null, title),
        h('div', { class: 'fin' }, h('span', { css: { '--tc': TEAM_UI[0].ink } }, TEAMS[0].name), h('big', null, a), h('i'), h('big', null, b), h('span', { css: { '--tc': TEAM_UI[1].ink } }, TEAMS[1].name)),
        h('div', { class: 'body' }, h('div', null, h('h3', null, 'Goals'), h('div', { class: 'goals' }, record.goals.length ? record.goals.slice(-6).map(g => h('div', { css: { '--tc': TEAM_UI[g.team].ink } }, h('time', null, clock2(g.at)), h('b', null, (g.name ?? nm(g.who)) + (g.own ? ' (own goal)' : '')), h('span', null, g.power !== 'none' ? CHARS.find(c => c.power === g.power)!.powerName : `${Math.round(g.speed * 3.6)} km/h`))) : h('p', { class: 'muted' }, 'No goals. Both keepers can sleep well.')),
            h('div', { class: 'mvp', css: { '--chi': C.color } }, img(`char-${M.char}.webp`), h('div', null, h('small', null, 'Player of the match'), h('b', null, nm(m)), h('span', null, bits || C.title)))),
          h('div', null, cmp('Possession', ps, 100 - ps, '%'), cmp('Shots', record.shots[0], record.shots[1]), cmp('Saves', saves(0), saves(1)), cmp('Steals', steals(0), steals(1)), cmp('Chi powers', record.powers[0], record.powers[1]))),
        h('div', { class: 'foot' }, host ? cta('Rematch', () => { ui('confirm'); if (online) app.net.send({ t: 'again' }); else run(() => app.playOffline({ ...pick, name: S().name || 'Player' })); }) : h('span', { class: 'muted' }, 'The host can start a rematch'), h('button', { class: 'txt', on: { click: () => app.leaveMatch() } }, online ? 'Leave room' : 'Main menu')));
    },

    loading() {
      const d = (data ?? {}) as { stadium?: StadiumId; title?: string }, st = STADIUMS.find(x => x.id === (d.stadium ?? pick.stadium))!, w = h('div', { class: 'scr load', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100 });
      w.style.backgroundImage = `url(${asset(`stadium-${st.id}.webp`)})`; add(w, [h('h2', null, d.title ?? st.name), h('p', { class: 'tip' }, TIPS[Math.floor(Math.random() * TIPS.length)]), h('div', { class: 'load-bar' }, h('i', { class: 'b' }))]); return w;
    },
  };

  // ---------- parts
  function face(id: CharId, on: boolean, fn: (b: Element) => void) { const c = CHARS[id]; return h('button', { class: 'card face', title: c.powerName, 'aria-pressed': String(on), 'data-k': 'c' + id, css: { '--chi': c.color }, on: { click: (e: Event) => fn(e.currentTarget as Element) } }, h('div', { class: 'ph' }, img(`char-${id}.webp`)), h('span', null, c.name)); }
  function slot(L: LobbyState, t: Team, i: number, p: LobbyPlayer | undefined, me: LobbyPlayer | undefined) {
    const c = CHARS[p?.char ?? defaultChar(i)], mine = !!p && p.pid === me?.pid, av = h('div', { class: 'ph' }, img(`char-${c.id}.webp`));
    return h('button', { class: `card slot${p ? '' : ' bot'}${mine ? ' me' : ''}`, 'data-k': `s${t}${i}`, disabled: !!p && !mine, css: { '--chi': c.color }, on: { click: () => { if (!p) app.net.send({ t: 'pick', team: t, slot: i }); } } }, av, h('div', { class: 'nm' }, h('b', null, p ? p.name : 'Bot'), h('span', null, p ? `${POSITIONS[i]}, ${c.name}` : POSITIONS[i])), p ? h('span', { class: 'rdy' }, p.host ? 'Host' : p.ready ? 'Ready' : '') : h('span', { class: 'take' }, 'Take spot'));
  }
  function keyList(edit: boolean) {
    const box = h('div', { class: 'keys' + (edit ? '' : ' card3') }), acts = actionsFor(isSimple(S())), groups = [...new Set(acts.map(a => a.group))];
    const draw = () => box.replaceChildren(...groups.map(g => h('div', { class: 'kgrp' }, h('h3', null, g), acts.filter(a => a.group === g && (edit ? !a.fixed : a.id !== 'perf' && boundTo(S(), a.id))).map(a => {
      const lab = keyLabel(boundTo(S(), a.id)); if (!edit) return h('div', { class: 'krow' }, h('span', null, a.label), h('span', { class: 'key' }, lab));
      const b = h('button', { class: 'key', 'aria-label': `${a.label}: ${lab}`, on: { click: (ev: Event) => { ev.stopPropagation(); if (capture) return; b.classList.add('wait'); b.textContent = 'Press a key'; capture = (e, code) => { e.preventDefault(); capture = null; if (code !== 'Escape') bind(a.id, code); draw(); (box.querySelector(`[data-a="${a.id}"]`) as HTMLElement | null)?.focus(); }; } } }, lab); b.dataset.a = a.id; return h('div', { class: 'krow' }, h('span', null, a.label), b);
    }))), ...(edit ? [h('button', { class: 'txt', css: { padding: '0' }, on: { click: () => { if (isSimple(S())) S().easyKeys = {}; else S().keys = {}; app.saveSettings(); draw(); } } }, 'Reset keys')] : []));
    draw(); return box;
  }
  function bind(a: Action, code: string) { const st = S(), easy = isSimple(st), k = { ...(easy ? st.easyKeys : st.keys) }, now = { controls: st.controls, keys: k, easyKeys: k }; for (const o of actionsFor(easy)) if (o.id !== a && !o.fixed && boundTo(now, o.id) === code) k[o.id] = ''; if (defaultKey(st, a) === code) delete k[a]; else k[a] = code; if (easy) st.easyKeys = k; else st.keys = k; app.saveSettings(); ui('confirm'); }
  async function copy(t: string) { try { await navigator.clipboard.writeText(t); toast('Invite link copied'); ui('confirm'); } catch { const i = h('input', { value: t }); document.body.append(i); i.select(); const ok = document.execCommand('copy'); i.remove(); toast(ok ? 'Invite link copied' : t); } }
  async function run(f: () => Promise<void>) { if (busy) return; busy = true; ui('confirm'); try { await f(); } catch (e) { console.error(e); toast('Could not start the match. Try again.'); } finally { busy = false; } }

  // ---------- input: mouse sounds, arrows, Esc
  el.addEventListener('pointerover', e => { const b = (e.target as Element).closest?.('button:not(:disabled)'); if (b && !b.contains(e.relatedTarget as Node)) ui('hover'); });
  el.addEventListener('click', e => { const b = (e.target as Element).closest?.('button'); if (b && !b.matches('.back,.cta,.li.first')) ui('click'); });
  el.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('mousedown', e => { if (capture) { e.stopPropagation(); capture(e, 'Mouse' + e.button); } }, true);
  addEventListener('wheel', e => { if (capture) capture(e, e.deltaY < 0 ? 'WheelUp' : 'WheelDown'); }, { capture: true, passive: false });
  el.addEventListener('pointerdown', () => el.classList.remove('kb'));
  addEventListener('keydown', e => {
    if (el.hidden) return; if (e.code === 'Tab' || e.code.startsWith('Arrow')) el.classList.add('kb'); if (capture) { e.stopImmediatePropagation(); capture(e, e.code); return; }
    const a = document.activeElement as HTMLInputElement | null, typing = a?.tagName === 'INPUT' && a.type !== 'range';
    if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (typing) a!.blur(); if (cur !== 'home' && cur !== 'loading' && cur !== 'end') back(); return; }
    if (typing && e.code !== 'ArrowDown' && e.code !== 'ArrowUp') return;
    const d = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, number[]>)[e.code]; if (!d || (a?.type === 'range' && d[0])) return; e.preventDefault(); move(d[0], d[1]);
  }, true);
  function move(dx: number, dy: number) {
    const all = [...el.querySelectorAll<HTMLElement>('button:not(:disabled),input')].filter(x => x.offsetParent !== null), a = document.activeElement as HTMLElement; if (!all.includes(a)) { all[0]?.focus(); return; }
    const r = a.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; let best: HTMLElement | null = null, bd = 1e9;
    for (const x of all) { if (x === a) continue; const q = x.getBoundingClientRect(), nx = Math.max(q.left, Math.min(cx, q.right)), ny = Math.max(q.top, Math.min(cy, q.bottom)), ex = q.left + q.width / 2 - cx, ey = q.top + q.height / 2 - cy, along = dx ? ex * dx : ey * dy; if (along < 4) continue; const side = dx ? Math.abs(ny - cy) : Math.abs(nx - cx), dist = (dx ? Math.abs(nx - cx) : Math.abs(ny - cy)) + side * 2.6 + along * .15; if (dist < bd) { bd = dist; best = x; } }
    if (best) { best.focus(); ui('hover'); }
  }

  // ---------- network
  let onErr: (m: string) => void = toast;
  app.net.on(() => { if (el.hidden) return; if (cur === 'online' || cur === 'lobby') refresh?.(); else if (cur === 'end' && data) { /* host flag may change */ } });
  app.net.onError(m => { if (cur === 'online' || cur === 'lobby') onErr(m); else toast(m); });
  let deep = !!new URLSearchParams(location.search).get('room');

  return {
    get visible() { return !el.hidden; }, toast,
    show(which, d) {
      data = d ?? null; onErr = toast;
      if (which === 'home') { stack = ['home']; if (deep) { deep = false; stack.push('online'); } }
      else if (which === 'lobby') stack = ['home', 'online', 'lobby'];
      else if (which === 'online') stack = ['home', 'online'];
      else if (which === 'pause' || which === 'end' || which === 'loading') stack = [which];
      else stack.push(which);
      render();
    },
    hide() { el.hidden = true; root.classList.remove('menu-on'); cur = ''; clearInterval(tick); preview = null; scr?.remove(); scr = null; (document.activeElement as HTMLElement | null)?.blur?.(); },
    progress(k, label) { if (cur !== 'loading') { data ??= {}; stack = ['loading']; render(); } scr!.setAttribute('aria-valuenow', String(Math.round(k * 100))); if (label) scr!.setAttribute('aria-valuetext', label); scr!.querySelector<HTMLElement>('.b')?.style.setProperty('--p', Math.min(1, k).toFixed(3)); },
  };
}
export type { Settings };
