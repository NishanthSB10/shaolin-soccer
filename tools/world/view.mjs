/* node tools/shot.mjs --port 5211 --out /tmp/ss-world tools/world/view.mjs   env: ST=dragon Q=high VIEWS=eye,feet,wide,menu */
const V = { eye: ['cam', [-9, 1.66, 4], [34, 1.2, -2], 60], eyeside: ['cam', [4, 1.66, 12], [-4, 3.5, -30], 60], feet: ['cam', [-3, 1.66, 2], [-1.6, 0, 1.4], 60], goal: ['cam', [24, 1.66, 3], [35, 1.3, 0], 60], wide: ['cam', [0, 17, 34], [0, 0, 0], 50], board: ['cam', [6, 1.5, -20], [12, .8, -25], 60], menu: ['menu', +(process.env.T ?? 5)], menu2: ['menu', 40], up: ['cam', [-20, 1.7, 8], [20, 26, -30], 70] };
export default async (o) => { try { await run(o); } catch (e) { o.log('VIEW ERROR', e.message.slice(0, 1500)); } };
const run = async ({ page, shot, log }) => {
  const base = page.url().split('/?')[0]; for (const st of (process.env.ST ?? 'dragon').split(',')) for (const q of (process.env.Q ?? 'high').split(',')) {
    await page.goto(`${base}/src/world/preview.html?stadium=${st}&q=${q}`); await page.waitForFunction(() => window.P); await page.evaluate(() => P.ready); await page.evaluate(n => P.sim(n), +(process.env.SIM ?? 260)); if (process.env.PRE) await page.evaluate(process.env.PRE);
    for (const v of (process.env.VIEWS ?? 'eye,feet,wide').split(',')) { const [k, ...a] = V[v] ?? JSON.parse(v); const s = await page.evaluate(([k, a]) => { P[k](...a); const t = performance.now(); let js = 0; for (let i = 0; i < 3; i++) js = P.frame(i == 2); P.E.renderer.getContext().finish(); const s = P.E.stats(); return `${s.calls} calls ${(s.tris / 1000) | 0}k tris, update ${js.toFixed(2)} ms, frame ${(performance.now() - t) | 0} ms(sw)`; }, [k, a]); log(st, q, v, s); await shot(`${st}-${q}-${v.replace(/[^a-z0-9]/gi, '').slice(0, 12)}`); }
  }
};
