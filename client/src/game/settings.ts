import type { Settings } from '../contracts';
export const DEFAULTS: Settings = {
  name: 'Player', quality: 'auto', cam: 'third', fov: 95, sens: 1, invertY: false, toggleSprint: false, headBob: 0.5, shake: 1, showFps: false,
  vol: { master: 1, sfx: 1, crowd: 0.8, music: 0.5 }, keys: {}, cinematics: true, dribbleView: 0.6, padSens: 1, padInvertY: false, switchFirst: 'assist', switchWide: 'full', controls: 'simple', easyKeys: {}, showKeys: true, autoCam: true, camSet: false,
};
const KEY = 'ds.settings.v1';
const RANGE: Partial<Record<keyof Settings, [number, number]>> = { fov: [60, 125], sens: [0.05, 10], headBob: [0, 1], shake: [0, 1], dribbleView: [0, 1], padSens: [0.1, 5] };
export function loadSettings(): Settings {
  const s = structuredClone(DEFAULTS); let raw: Partial<Settings> = {}; try { raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* private mode or damaged: defaults */ }
  const out = s as unknown as Record<string, unknown>;
  for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    const v = raw[k], d = DEFAULTS[k]; if (v === undefined || typeof v !== typeof d || v === null) continue;
    if (typeof v === 'number') { const r = RANGE[k]; if (Number.isFinite(v)) out[k] = r ? Math.min(r[1], Math.max(r[0], v)) : v; }
    else if (k === 'vol') { for (const c of ['master', 'sfx', 'crowd', 'music'] as const) { const n = (v as Settings['vol'])[c]; if (Number.isFinite(n)) s.vol[c] = Math.min(1, Math.max(0, n)); } }
    else if (k === 'keys' || k === 'easyKeys') { for (const [a, c] of Object.entries(v as object)) if (typeof c === 'string') s[k]![a] = c; }
    else if (k === 'quality') { if (['auto', 'low', 'medium', 'high', 'ultra'].includes(v as string)) s.quality = v as Settings['quality']; }
    else if (k === 'switchFirst' || k === 'switchWide') { if (['off', 'assist', 'full'].includes(v as string)) s[k] = v as 'off' | 'assist' | 'full'; }
    else if (k === 'controls') s.controls = v === 'classic' ? 'classic' : 'simple';
    else if (k === 'cam') s.cam = raw.camSet && (v === 'wide' || v === 'first') ? v : 'third';   // the third-person view is new: everybody starts there once
    else out[k] = v;
  }
  s.name = s.name.slice(0, 16) || 'Player'; return s;
}
export function storeSettings(s: Settings) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* not persisted */ } }
