// node tools/shot.mjs --port 5231 --query "q=low" client/src/game/test/leak.mjs   (5 matches in a row, two stadium changes)
export default async ({ page, log }) => {
  await page.waitForFunction(() => window.__app, null, { timeout: 240000 });
  const cdp = await page.context().newCDPSession(page); await cdp.send('HeapProfiler.enable');
  for (let i = 0; i < 7; i++) {
    const r = await page.evaluate(async i => {
      const app = __app, st = ['dragon', 'dragon', 'dragon', 'temple', 'dragon', 'dragon', 'dragon'][i], t = performance.now(); window.__dbg = undefined;
      await app.playOffline({ char: i % 6, team: i & 1, slot: 1 + (i % 4), stadium: st, duration: 240, difficulty: 1, name: 'T' }); const load = performance.now() - t; const d = __dbg; d.setPhase('play'); d.setInput({ mz: 1, btn: 16 }); d.step(240, 1 / 60, false);
      const p = d.frame.state.players[d.session.me].p; d.emit({ t: 'powerup', who: 1, kind: 'dragon', p }); d.emit({ t: 'power', who: 1, kind: 'dragon', p, dir: [1, 0, 0] }); d.step(30); const m = app.engine.renderer.info; const inMatch = [m.memory.geometries, m.memory.textures, m.programs?.length]; app.leaveMatch(); await new Promise(r => setTimeout(r, 300));
      return { i, st, loadMs: Math.round(load), inMatch, after: [m.memory.geometries, m.memory.textures, m.programs?.length], sceneChildren: app.engine.scene.children.length, dom: document.querySelectorAll('*').length };
    }, i);
    await cdp.send('HeapProfiler.collectGarbage'); const h = await cdp.send('Runtime.getHeapUsage'); log(JSON.stringify({ ...r, heapMB: +(h.usedSize / 1e6).toFixed(1) }));
  }
};
