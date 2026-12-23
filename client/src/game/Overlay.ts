/** Small DOM pieces that belong to controls: wide-camera cursor, "click to play" hint, training prompts, toasts and full-screen notices. */
import type { HudPrompt } from '../contracts';
const css = `.g-cur{position:fixed;left:0;top:0;width:26px;height:26px;margin:-13px 0 0 -13px;pointer-events:none;z-index:30;display:none;will-change:transform}
.g-cur::before{content:"";position:absolute;inset:0;border:2px solid #fff;border-radius:50%;opacity:.9;box-shadow:0 0 6px #000a,inset 0 0 4px #0008}.g-cur::after{content:"";position:absolute;left:11px;top:11px;width:4px;height:4px;border-radius:50%;background:#ffd45e;box-shadow:0 0 4px #000}
.g-hint{position:fixed;left:50%;bottom:17%;transform:translateX(-50%);z-index:31;color:#fff;font:600 17px system-ui,sans-serif;background:#05080dcc;padding:10px 20px;border-radius:4px;pointer-events:none;display:none}
.g-prompt{position:fixed;left:32px;top:50%;transform:translateY(-50%);width:min(320px,26vw);z-index:29;color:#fff;font:16px/1.45 system-ui,sans-serif;background:#05080dbf;border-left:3px solid #ffd45e;padding:14px 18px;border-radius:0 4px 4px 0;pointer-events:none;display:none;transition:border-color .2s}
.g-prompt.done{border-color:#58e0a0}.g-prompt b{display:block;font-size:19px;margin-bottom:4px}.g-prompt i{display:block;font-style:normal;opacity:.65;font-size:13px;margin-bottom:6px}
.g-toast{position:fixed;left:50%;top:22px;transform:translateX(-50%);max-width:min(640px,86vw);z-index:70;color:#fff;font:15px/1.45 system-ui,sans-serif;background:#141a22f2;border:1px solid #ffffff2e;padding:12px 16px;border-radius:5px;display:flex;gap:14px;align-items:center}
.g-toast button,.g-full button{font:600 15px system-ui,sans-serif;color:#10151c;background:#ffd45e;border:0;border-radius:4px;padding:8px 16px;cursor:pointer}
.g-full{position:fixed;inset:0;z-index:80;display:grid;place-content:center;justify-items:center;gap:14px;text-align:center;color:#fff;background:#070b12;font:17px/1.55 system-ui,sans-serif;padding:24px}.g-full h1{font-size:30px;margin:0}.g-full p{max-width:560px;margin:0;opacity:.85}`;
const div = (c: string, root: HTMLElement) => { const e = document.createElement('div'); e.className = c; root.append(e); return e; };
export function injectCss() { if (document.getElementById('g-css')) return; const s = document.createElement('style'); s.id = 'g-css'; s.textContent = css; document.head.append(s); }
export class Overlay {
  private cur; private hint; private pr; private curOn = false; private hintOn = ''; private last = '';
  constructor(root: HTMLElement) { injectCss(); this.cur = div('g-cur', root); this.hint = div('g-hint', root); this.pr = div('g-prompt', root); }
  cursor(on: boolean, x = 0, y = 0) { if (on !== this.curOn) { this.curOn = on; this.cur.style.display = on ? 'block' : 'none'; } if (on) this.cur.style.transform = `translate(${((x + 1) / 2 * innerWidth).toFixed(1)}px,${((1 - y) / 2 * innerHeight).toFixed(1)}px)`; }
  hintText(t: string) { if (t !== this.hintOn) { this.hintOn = t; this.hint.textContent = t; this.hint.style.display = t ? 'block' : 'none'; } }
  prompt(p: HudPrompt | null) {
    const k = p ? `${p.step}|${p.done}|${p.title}|${p.text}` : ''; if (k === this.last) return; this.last = k; this.pr.style.display = p ? 'block' : 'none'; if (!p) return;
    this.pr.classList.toggle('done', p.done); this.pr.innerHTML = ''; const i = document.createElement('i'), b = document.createElement('b'), t = document.createElement('span');
    i.textContent = p.steps ? `Training ${p.step} / ${p.steps}` : 'Free practice'; b.textContent = p.done ? 'Nice!' : p.title; t.textContent = p.text; this.pr.append(i, b, t);
  }
  hide() { this.cursor(false); this.hintText(''); this.prompt(null); }
}
export function toast(msg: string, seconds = 0) { injectCss(); const e = div('g-toast', document.body), t = document.createElement('span'), b = document.createElement('button'); t.textContent = msg; b.textContent = 'OK'; b.onclick = () => e.remove(); e.append(t, b); if (seconds) setTimeout(() => e.remove(), seconds * 1000); return e; }
export function notice(title: string, msg: string, action?: [string, () => void]) { injectCss(); document.querySelector('.g-full')?.remove(); const e = div('g-full', document.body), h = document.createElement('h1'), p = document.createElement('p'); h.textContent = title; p.textContent = msg; e.append(h, p); if (action) { const b = document.createElement('button'); b.textContent = action[0]; b.onclick = action[1]; e.append(b); } return e; }

/** Software rendering makes any 3D game crawl: tell the player how to fix it. */
export function gpuProblem(gl: WebGL2RenderingContext | WebGLRenderingContext): string | null {
  const x = gl.getExtension('WEBGL_debug_renderer_info'), name = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|software|basic render/i.test(name) ? name : null;
}
