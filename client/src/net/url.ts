// VITE_SERVER_URL may be: empty (dev: the page's host, port 8787), "name.onrender.com", a bare Render service name, "localhost:8787", or a full ws(s):// / http(s):// URL.
export interface ServerUrls { ws: string; http: string }

const isLocal = (h: string) => h === 'localhost' || h.endsWith('.local') || h === '[::1]' || /^(127|10|192\.168|172\.(1[6-9]|2\d|3[01])|0\.0\.0\.0)\b/.test(h);

export function resolveServerUrl(input?: string | null, loc: { protocol: string; hostname: string } | undefined = (globalThis as { location?: Location }).location): ServerUrls {
  const raw = (input ?? '').trim(), page = loc?.protocol === 'https:';
  if (!raw) { const h = loc?.hostname || 'localhost', x = h.includes(':') && !h.startsWith('[') ? `[${h}]` : h; return { ws: `${page ? 'wss' : 'ws'}://${x}:8787/ws`, http: `${page ? 'https' : 'http'}://${x}:8787` }; }
  const m = /^([a-z]+):\/\//i.exec(raw), u = new URL(m ? raw : 'http://' + raw);
  if (!m && !u.hostname.includes('.') && !isLocal(u.hostname)) u.hostname += '.onrender.com';
  const secure = m ? /^(wss|https)$/i.test(m[1]) : page || !isLocal(u.hostname);
  return { ws: `${secure ? 'wss' : 'ws'}://${u.host}/ws`, http: `${secure ? 'https' : 'http'}://${u.host}` };
}
export function envServerUrl(): string | undefined { try { return import.meta.env.VITE_SERVER_URL as string | undefined; } catch { return undefined; } }
