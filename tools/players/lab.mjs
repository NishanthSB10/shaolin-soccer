/* Contact sheets of the real runtime: node tools/shot.mjs --port 5231 --out /tmp/ss-chars tools/players/lab.mjs   (LAB=name of a recipe below, LABARG=...) */
import fs from 'node:fs';
export default async ({ page, log }) => {
  page.on('pageerror', e => log('PAGEERROR', e.message, (e.stack ?? '').slice(0, 400))); page.on('console', m => { if (m.type() !== 'debug' && !m.text().startsWith('[vite]')) log(m.type(), m.text().slice(0, 700)); }); page.on('requestfailed', r => log('FAILED', r.url())); const T0 = Date.now(), L0 = log; log = (...a) => L0(((Date.now() - T0) / 1000).toFixed(0) + 's', ...a);
  const url = page.url().split('?')[0] + 'src/players/lab.html'; await page.goto(url); log('page'); await page.waitForFunction(() => window.__lab, null, { timeout: 400000, polling: 500 }); log('clips', (await page.evaluate(() => window.__lab.init())).join(' '));
  const save = async n => { const d = await page.evaluate(() => window.__lab.data()); fs.mkdirSync('/tmp/ss-chars', { recursive: true }); fs.writeFileSync(`/tmp/ss-chars/${n}.jpg`, Buffer.from(d.split(',')[1], 'base64')); log('saved', `/tmp/ss-chars/${n}.jpg`); };
  const R = await import('./lab-recipes.mjs?' + Date.now()); for (const n of (process.env.LAB ?? 'lineup').split(',')) await R[n]({ page, log, save, arg: process.env.LABARG ?? '' });
};
