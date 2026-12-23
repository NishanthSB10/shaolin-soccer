// node tools/shot.mjs --port 5231 --query "auto=1&seed=5" client/src/game/test/smooth.mjs
// Camera continuity on interpolated motion at several refresh rates, without drawing. Reports worst per-frame anomalies; a visible hitch is a large "jerk" at a frame that is not a cut.
export default async ({ page, log }) => {
  await page.waitForFunction(() => window.__dbg, null, { timeout: 240000 });
  const run = (hz, mode) => page.evaluate(([hz, mode]) => {
    const d = __dbg, V = d.THREE.Vector3, Q = d.THREE.Quaternion, dt = 1 / hz, rig = d.rig; d.step(1, 1 / 60, false);
    d.setPhase('play'); d.setWide(mode === 'wide', true); d.teleport(1, -20, 0); d.ball(-18.5, 0.11, 0); d.look(Math.PI / 2, 0); d.setInput(null); d.step(30, 1 / 60, false);
    const secs = 14, n = Math.round(secs * hz), P = [], A = [], F = [], cut = [], cine = [], own = [], acts = []; let t = 0, sw = false; const inp = d.input;
    for (let i = 0; i < n; i++) {
      t += dt; const seg = Math.floor(t);
      if (mode !== 'wide') { inp.yaw += Math.sin(t * 1.3) * 1.1 * dt; inp.pitch = Math.sin(t * 0.7) * 0.15; } else { inp.curX = Math.sin(t) * 0.6; inp.curY = Math.cos(t * 0.8) * 0.4; }
      const btn = (t > 2 && t < 6 ? 16 : 0) | (seg === 5 || seg === 9 ? 8 : 0) | (t > 7 && t < 7.6 ? 1 : 0); d.setInput({ mx: seg % 4 === 3 ? 1 : seg % 5 === 4 ? -1 : 0, mz: seg % 7 === 6 ? 0 : 1, btn });
      if (mode === 'switch' && Math.floor(t / 1.5) % 2 !== (sw ? 1 : 0)) { sw = !sw; d.setWide(sw); }
      const c0 = rig.cuts; d.scene.advance(dt); P.push(rig.pose.p.clone()); A.push(rig.pose.q.clone()); F.push(rig.pose.fov); cut.push(rig.cuts !== c0); cine.push(rig.activeCine); const p = d.frame.state.players[1]; own.push(p.p.slice()); acts.push(p.act);
    }
    // velocity, acceleration, and frame-to-frame alternation ("judder": v[i] against the mean of its neighbours)
    let rel = 0, relW = [0, 0]; for (let i = 2; i < n; i++) { if (cut[i] || cut[i - 1] || cine[i] !== 'none') continue; let e = 0; for (let k = 0; k < 3; k++) { const o = j => P[j].getComponent(k) - own[j][k]; e += (o(i) - 2 * o(i - 1) + o(i - 2)) ** 2; } e = Math.sqrt(e) / dt; rel += e * e; if (e > relW[0]) relW = [e, i]; }
    let maxV = 0, maxW = 0, jud = 0, jn = 0, ang = 0, worst = [0, 0], worstA = [0, 0], maxF = 0; const v = [], w = [];
    for (let i = 1; i < n; i++) { v.push(cut[i] ? null : P[i].distanceTo(P[i - 1]) / dt); w.push(cut[i] ? null : A[i].angleTo(A[i - 1]) / dt); if (!cut[i]) maxF = Math.max(maxF, Math.abs(F[i] - F[i - 1]) / dt); }
    for (let i = 1; i < v.length - 1; i++) { if (v[i] === null || v[i - 1] === null || v[i + 1] === null) continue; const j = Math.abs(v[i] - (v[i - 1] + v[i + 1]) / 2), k = Math.abs(w[i] - (w[i - 1] + w[i + 1]) / 2); maxV = Math.max(maxV, v[i]); maxW = Math.max(maxW, w[i]); jud += j * j; ang += k * k; jn++; if (j > worst[0]) worst = [j, i]; if (k > worstA[0]) worstA = [k, i]; }
    const at = i => `t=${(i * dt).toFixed(2)} ${acts[i]} ${cine[i]}`;
    return { hz, mode, maxSpeed: +maxV.toFixed(2), judderRms: +Math.sqrt(jud / jn).toFixed(4), worst: `${worst[0].toFixed(3)} m/s @ ${at(worst[1])}`, camVsBodyRms: +Math.sqrt(rel / n).toFixed(4), camVsBodyWorst: `${relW[0].toFixed(3)} @ ${at(relW[1])}`, maxTurn: +(maxW * 57.3).toFixed(0), turnJudderRmsDeg: +(Math.sqrt(ang / jn) * 57.3).toFixed(3), worstTurn: `${(worstA[0] * 57.3).toFixed(2)} deg/s @ ${at(worstA[1])}`, maxFovRate: +maxF.toFixed(1), cuts: cut.filter(Boolean).length };
  }, [hz, mode]);
  for (const mode of ['first', 'wide', 'switch']) for (const hz of [60, 144, 240]) log(JSON.stringify(await run(hz, mode)));
};
