// node tools/shot.mjs --port 5231 --query "auto=1&q=low&dur=660" client/src/game/test/soak.mjs   (10 minutes of match time, nothing drawn)
export default async ({ page, log }) => {
  await page.waitForFunction(() => window.__dbg, null, { timeout: 240000 }); const cdp = await page.context().newCDPSession(page); await cdp.send('HeapProfiler.enable');
  const heap = async () => { await cdp.send('HeapProfiler.collectGarbage'); return +((await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6).toFixed(1); };
  await page.evaluate(() => { const d = __dbg; window.__S = { n: 0, bad: 0, maxY: 0, minY: 9, out: 0, jerk: 0, worst: '', ev: {}, cine: {}, js: [], sim: [], acts: {}, dn: 0, slow: 0 }; const o = d.rig.onEvent.bind(d.rig); d.rig.onEvent = (e, f) => { __S.ev[e.t] = (__S.ev[e.t] || 0) + 1; o(e, f); }; d.step(1, 1 / 60, false); });
  log('heap start MB', await heap());
  for (let m = 0; m < 10; m++) {
    await page.evaluate(m => { const d = __dbg, S = __S, dt = 1 / 60, me = d.session.me; let seed = m + 1; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647; let mx = 0, mz = 1, btn = 0, yv = 0, pv = 0; const lp = d.rig.pose.p.clone(), lv = lp.clone().set(0, 0, 0), v = lp.clone(), dv = lp.clone(); let have = 0;
      for (let i = 0; i < 3600; i++) {
        const s = d.session.cur, p = s.players[me], b = s.ball; if (i % 20 === 0) { mz = r() < 0.85 ? 1 : 0; mx = r() < 0.2 ? r() * 2 - 1 : 0; btn = (r() < 0.6 ? 16 : 0) | (r() < 0.12 ? 8 : 0) | (r() < 0.25 ? 1 : 0) | (r() < 0.12 ? 2 : 0) | (r() < 0.05 ? 4 : 0) | (r() < 0.12 ? 32 : 0) | (r() < 0.06 ? 64 : 0) | (r() < 0.15 ? 128 : 0); }
        const own = b.owner === me, want = own ? Math.atan2((p.team ? -34 : 34) - p.p[0], -p.p[2]) : Math.atan2(b.p[0] - p.p[0], b.p[2] - p.p[2]); let e = want - d.input.yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); d.input.yaw += e * 0.12; d.setInput({ mx, mz, btn });
        if (i % 900 === 899) d.rig.toggle(me); const c0 = d.rig.cuts, t0 = performance.now(); d.scene.advance(dt); S.js.push(performance.now() - t0); S.sim.push(d.scene.lastSimMs); const q = d.rig.pose.p; S.n++; S.cine[d.rig.activeCine] = (S.cine[d.rig.activeCine] || 0) + 1; if (S.js.length > 4000) { S.js.splice(0, 2000); S.sim.splice(0, 2000); }
        if (!(Number.isFinite(q.x + q.y + q.z + d.cam.fov) && p.p.every(Number.isFinite) && b.p.every(Number.isFinite))) S.bad++; S.maxY = Math.max(S.maxY, q.y); S.minY = Math.min(S.minY, q.y); if (Math.abs(q.x) > 37 || Math.abs(q.z) > 36) S.out++; S.acts[p.act] = (S.acts[p.act] || 0) + 1;
        v.copy(q).sub(lp).divideScalar(dt); lp.copy(q); if (d.rig.cuts !== c0) have = 0; if (have > 2 && d.rig.wideT % 1 === 0 && d.rig.activeCine === 'none') { const j = dv.copy(v).sub(lv).length(); if (j > 6) { S.jerk++; if (!S.wj || j > S.wj) { S.wj = j; S.worst = `${j.toFixed(1)} m/s ${d.rig.mode} ${p.act} ${s.phase} min${m} f${i}`; } } } lv.copy(v); have++;
      } }, m);
    log('minute', m + 1, 'heap MB', await heap());
  }
  log(await page.evaluate(() => { const S = __S, pc = (a, k) => [...a].sort((x, y) => x - y)[Math.floor(a.length * k)].toFixed(2), st = __dbg.session.cur; return JSON.stringify({ frames: S.n, bad: S.bad, camY: [S.minY.toFixed(2), S.maxY.toFixed(2)], camOut: S.out, jerks: S.jerk, worst: S.worst, jsMs: { p50: pc(S.js, 0.5), p95: pc(S.js, 0.95), p99: pc(S.js, 0.99) }, simMs: { p50: pc(S.sim, 0.5), p95: pc(S.sim, 0.95) }, score: st.score, clock: st.clock | 0, phase: st.phase, events: S.ev, cine: S.cine, acts: S.acts }); }));
};
