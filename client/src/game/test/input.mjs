// node tools/shot.mjs --port 5231 --query "auto=1" client/src/game/test/input.mjs
// Pointer lock, same-frame look, lost taps, press-to-sim latency, curl sign, focus loss, live-loop pacing (drawing stubbed out: no GPU here).
export default async ({ page, log }) => {
  await page.waitForFunction(() => window.__dbg, null, { timeout: 240000 });
  await page.evaluate(() => { __dbg.setPhase('play'); __dbg.engine.render = () => {}; });
  await page.mouse.click(300, 200); await page.waitForTimeout(400); log('pointer lock:', await page.evaluate(() => __dbg.input.locked));
  log('same frame look:', await page.evaluate(() => new Promise(res => {
    const d = __dbg, inp = d.input; let bad = 0, n = 0, worst = 0; d.rig.snap(); const orig = d.scene.advance.bind(d.scene); let sent = 0, before = 0;
    const yawOf = () => { const e = new d.THREE.Euler().setFromQuaternion(d.rig.pose.q, 'YXZ'); return e.y; };
    d.scene.advance = dt => { before = inp.yaw; dispatchEvent(new MouseEvent('mousemove', { movementX: 37, movementY: 0 })); sent = inp.yaw - before; const y0 = inp.yaw; orig(dt); const y = yawOf() - Math.PI - y0, err = Math.abs(Math.atan2(Math.sin(y), Math.cos(y))); worst = Math.max(worst, err); if (Math.abs(sent) < 1e-3 || err > 1e-4) bad++; if (++n === 60) { d.scene.advance = orig; res(JSON.stringify({ frames: n, notSameFrame: bad, worstErrRad: +worst.toExponential(1), perCount: sent / 37 })); } };
  })));
  log('taps:', await page.evaluate(() => new Promise(res => {
    const d = __dbg, step = d.match.step.bind(d.match); let seen = 0, was = 0, sent = 0, lat = [], tDown = -1, tick = 0; const canvas = d.engine.canvas;
    d.match.step = ins => { tick++; const b = ins[d.session.me].btn & 1; if (b && !was) { seen++; lat.push(tick - tDown); } was = b; return step(ins); };
    const ev = (t, b = 0) => canvas.dispatchEvent(new MouseEvent(t, { bubbles: true, button: b }));
    const next = () => { if (sent === 200) { setTimeout(() => { d.match.step = step; const h = {}; lat.forEach(l => h[l] = (h[l] || 0) + 1); res(JSON.stringify({ sent, seen, ticksToSim: h })); }, 200); return; } sent++; tDown = tick; ev('mousedown'); if (sent % 3 === 0) ev('mouseup'); else setTimeout(() => ev('mouseup'), sent % 9); setTimeout(next, 55 + (sent * 7) % 23); }; next();
  })));
  log('double tap in one tick:', await page.evaluate(() => { const d = __dbg, i = d.input; d.step(2, 1 / 60, false); const out = []; i.press('Space'); i.release('Space'); i.press('Space'); i.release('Space'); for (let k = 0; k < 6; k++) { d.step(1, 1 / 60, false); out.push(d.scene.lastInput.btn & 8 ? 1 : 0); } d.live(); return out.join(''); }));
  log('curl:', await page.evaluate(() => { const d = __dbg, i = d.input, c = d.engine.canvas; const go = s => { d.step(1, 1 / 60, false); i.press('Mouse0'); d.step(3, 1 / 60, false); for (let k = 0; k < 6; k++) dispatchEvent(new MouseEvent('mousemove', { movementX: 30 * s })); i.release('Mouse0'); d.step(1, 1 / 60, false); return d.scene.lastInput.curl.toFixed(2) + '/' + (d.scene.lastInput.btn & 1); }; const a = go(1); return new Promise(r => setTimeout(() => { const b = go(-1); d.live(); r(`right ${a} left ${b}`); }, 200)); }));
  log('pacing:', await page.evaluate(() => new Promise(res => { __dbg.perf.reset(); setTimeout(() => res(JSON.stringify(__dbg.perf.data())), 5000); })));
  log('blur:', await page.evaluate(() => { const d = __dbg, i = d.input; i.press('KeyW'); dispatchEvent(new Event('blur')); return JSON.stringify({ held: i.isDown('forward'), active: i.active, paused: d.scene.paused }); }));
  await page.evaluate(() => __app.resume()); await page.waitForTimeout(100); log('resumed:', await page.evaluate(() => JSON.stringify({ active: __dbg.input.active, paused: __dbg.scene.paused })));
};
