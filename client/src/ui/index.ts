/** OWNER: UI. Placeholder. */
import { DEFAULT_LINEUP } from '@ds/shared';
import type { IApp, IHud } from '../contracts';
export function createMenu(root: HTMLElement, app: IApp) {
  const el = document.createElement('div'); el.innerHTML = '<h1>DRAGON STRIKE</h1><button>Play</button>'; el.style.cssText = 'position:fixed;inset:0;display:grid;place-content:center;color:#fff'; root.append(el);
  el.querySelector('button')!.onclick = () => { app.playOffline({ char: DEFAULT_LINEUP[1], team: 0, slot: 1, stadium: 'dragon', duration: 240, difficulty: 1, name: 'Player' }); };
  return { /** which: which screen to open */ show(_which: 'home' | 'lobby' | 'pause' | 'end' | 'loading', _data?: unknown) { el.style.display = 'grid'; }, hide() { el.style.display = 'none'; }, progress(_k: number, _label: string) {} };
}
export function createHud(_root: HTMLElement): IHud { return { show() {}, update() {}, onEvent() {}, dispose() {} }; }
