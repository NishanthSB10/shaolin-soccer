#!/usr/bin/env node
/* Headless screenshots / checks with software WebGL (NO GPU here: fps numbers are meaningless, use draw calls / triangles / JS ms instead).
   node tools/shot.mjs --out /tmp/x --port 5201 [--w 1280 --h 720] [--query "stadium=dragon&q=high"] script.mjs
   script.mjs: export default async ({page, shot, step, log}) => { ... }
     shot(name)            -> JPEG in --out
     step(n, dt=1/60)      -> advances n frames deterministically through window.__dbg.step (App provides it)
   Runs are queued machine-wide with a lock, so agents do not starve each other. Default timeout 8 min. */
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const a = process.argv.slice(2), o = { out: '/tmp/ss', port: '5200', w: '1280', h: '720', query: '' }; let script;
while (a.length) { const k = a.shift(); if (k.startsWith('--')) o[k.slice(2)] = a.shift(); else script = k; }
if (!process.env.SHOT_LOCKED) { const r = spawn('flock', ['/tmp/ss-chrome.lock', process.execPath, ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, SHOT_LOCKED: '1' } }); r.on('exit', c => process.exit(c ?? 1)); }
else {
  const req = createRequire('/home/claude/rebound/package.json'), { chromium } = req('playwright'), root = path.resolve(import.meta.dirname, '..'); fs.mkdirSync(o.out, { recursive: true });
  const vite = spawn('npx', ['vite', 'client', '--config', 'client/vite.config.ts', '--port', o.port, '--strictPort'], { cwd: root, stdio: 'ignore', detached: true });
  const kill = () => { try { process.kill(-vite.pid); } catch {} }; setTimeout(() => { console.log('TIMEOUT'); kill(); process.exit(2); }, 480000).unref();
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`http://localhost:${o.port}/`); break; } catch { await new Promise(r => setTimeout(r, 300)); } }
    const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling'] });
    const page = await b.newPage({ viewport: { width: +o.w, height: +o.h } }), errs = []; page.setDefaultTimeout(240000);
    page.on('pageerror', e => errs.push('PAGEERROR ' + e.message + '\n' + (e.stack ?? '').split('\n').slice(1, 4).join('\n'))); page.on('console', m => { if (m.type() === 'error' || m.text().startsWith('#')) errs.push(m.text().slice(0, 600)); });
    await page.goto(`http://localhost:${o.port}/?${o.query}`);
    const shot = async n => { const f = path.join(o.out, n + '.jpg'); await page.screenshot({ path: f, type: 'jpeg', quality: 86, timeout: 240000 }); console.log('shot', f); };
    const step = (n, dt = 1 / 60) => page.evaluate(([n, dt]) => window.__dbg.step(n, dt), [n, dt]);
    const mod = script ? (await import(pathToFileURL(path.resolve(script)).href)).default : async () => { await page.waitForTimeout(3000); await shot('home'); };
    await mod({ page, shot, step, log: console.log, browser: b }); console.log(errs.length ? errs.slice(0, 12).join('\n') : 'no page errors'); await b.close();
  } catch (e) { console.log('SCRIPT ERROR', e.message); process.exitCode = 1; } finally { kill(); }
}
