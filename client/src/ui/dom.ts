/** Tiny DOM helpers. Text always goes through text nodes, so player names cannot inject markup. */
type Child = Node | string | number | null | undefined | false | Child[];
type Attrs = Record<string, unknown> & { on?: Record<string, (e: any) => void>; css?: Record<string, string | number> };
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...kids: Child[]): HTMLElementTagNameMap[K];
export function h(tag: string, attrs?: Attrs | null, ...kids: Child[]): HTMLElement;
export function h(tag: string, attrs?: Attrs | null, ...kids: Child[]): HTMLElement {
  const e = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k]; if (v == null || v === false) continue;
    if (k === 'on') for (const n in attrs.on) e.addEventListener(n, attrs.on[n]);
    else if (k === 'css') for (const n in attrs.css) e.style.setProperty(n, String(attrs.css[n]));
    else if (k === 'class') e.className = v as string;
    else if (k === 'value') (e as HTMLInputElement).value = String(v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  add(e, kids); return e;
}
export function add(e: Element, kids: Child[]) { for (const k of kids) { if (k == null || k === false) continue; if (Array.isArray(k)) add(e, k); else e.append(k instanceof Node ? k : String(k)); } }
export const asset = (f: string) => import.meta.env.BASE_URL + 'assets/ui/' + f;
/** brush glyph / ink shape, tinted by currentColor */
export const ink = (name: string, cls = '') => h('i', { class: 'ink ' + cls, 'aria-hidden': 'true', css: { '--m': `url(${asset(name + '.webp')})` } });
export const store = { get<T>(k: string, d: T): T { try { const v = localStorage.getItem('ds.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k: string, v: unknown) { try { localStorage.setItem('ds.' + k, JSON.stringify(v)); } catch { /* private mode */ } } };
export const clock = (s: number) => { s = Math.max(0, Math.ceil(s - 1e-3)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** the running app, set by createMenu; the HUD reads key bindings and plays its few sounds through it */
export const ctx: { app?: import('../contracts').IApp } = {};
