// npx tsx --tsconfig client/tsconfig.json client/src/game/test/rig.test.ts [soakMinutes]
// The real sim, bots, input class and camera rig without a browser: continuity at several refresh rates, cinematics, and a long soak.
/* eslint-disable @typescript-eslint/no-explicit-any */
import './stubs';
import * as THREE from 'three';
import { AWAY_LINEUP, BotBrain, DEFAULT_LINEUP, EYE_H, type Frame, type PlayerInput } from '@ds/shared';
import { LocalMatch } from '../../net/LocalMatch';
import { CameraRig } from '../CameraRig';
import { Input } from '../Input';
import { Steer } from '../Steer';
import { DEFAULTS } from '../settings';

export function world(seed = 5, me = 1, dur = 240) {
  const S = structuredClone(DEFAULTS), canvas = {} as any, inp = new Input(canvas, () => S), engine = { camera: new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 900), shakeOffset: new THREE.Vector3(), shakeRot: new THREE.Euler(), fx: { speed() {} } } as any;
  const slots = [...DEFAULT_LINEUP, ...AWAY_LINEUP].map((c, i) => ({ char: c, name: 'p' + i, bot: i !== me })), m = new LocalMatch({ seed, duration: dur, difficulty: 1, stadium: 'dragon', slots }, me), rig = new CameraRig(engine, inp, () => S);
  const view = (id: number) => ({ eye: (o: THREE.Vector3) => { const p = f.state.players[id]; return o.set(p.p[0] + Math.sin(p.body) * 0.1, p.p[1] + (p.act === 'knockdown' ? 0.4 : EYE_H), p.p[2] + Math.cos(p.body) * 0.1); }, bone: (_n: string, o: THREE.Vector3) => { const p = f.state.players[id]; return o.set(p.p[0], p.p[1] + 1.2, p.p[2]); } }) as any;
  const f: Frame = { dt: 0, simDt: 0, time: 0, state: m.view, me }, views = slots.map((_, i) => view(i)); inp.active = true; inp.yaw = m.view.players[me].yaw; rig.reset('first', me);
  const over: Partial<PlayerInput> = {}, steer = new Steer(); let events: any[] = [];
  const frame = (dt: number) => { events = m.advance(dt, o => { inp.sample(o); Object.assign(o, over); if (inp.view !== 'first') { steer.apply(o, m.cur, me, inp.camYaw, inp.nudge); inp.yaw = steer.yaw; inp.aiming = steer.aiming; } }); f.dt = dt; f.simDt = dt * m.view.slow; f.time += dt; for (const e of events) rig.onEvent(e, f); rig.update(f, views); inp.endFrame(); return events; };
  return { S, inp, engine, m, rig, f, over, frame, me };
}
const fmt = (x: number) => +x.toFixed(3);

/** second difference of position per frame, as a change of speed (m/s); of the camera itself and relative to the body it belongs to */
function continuity(hz: number, mode: 'first' | 'third' | 'wide' | 'switch') {
  const w = world(5), dt = 1 / hz, st = w.m.match.state; while (w.m.cur.phase !== 'play') w.frame(1 / 60); if (mode === 'wide' || mode === 'third') { w.rig.setMode(mode, 1); w.rig.snap(); } for (let i = 0; i < 40; i++) w.frame(1 / 60); void st;
  let p1 = w.rig.pose.p.clone(), q1 = w.rig.pose.q.clone(), v1: THREE.Vector3 | null = null, w1 = -1, b1 = new THREE.Vector3(), bv: THREE.Vector3 | null = null, t = 0, sw = false; b1.fromArray(w.f.state.players[1].p);
  const R = { rms: 0, n: 0, worst: 0, at: '', bodyWorst: 0, relWorst: 0, relAt: '', turnWorst: 0, turnAt: '', rel: 0, cuts: w.rig.cuts };
  for (let i = 0; i < hz * 40; i++) {
    t += dt; const seg = Math.floor(t); const kickPhase = t % 5;
    if (w.rig.mode === 'first') { w.inp.look(Math.sin(t * 1.3) * 1.1 * dt, Math.cos(t * 0.7) * 0.1 * dt); }
    w.over.mx = seg % 4 === 3 ? 1 : seg % 5 === 4 ? -1 : 0; w.over.mz = seg % 7 === 6 ? 0 : 1; w.over.btn = (seg % 6 < 3 ? 16 : 0) | (kickPhase > 4 && kickPhase < 4.1 ? 8 : 0) | (kickPhase > 2 && kickPhase < 2.5 ? 1 : 0);
    if (mode === 'switch' && Math.floor(t / 1.5) % 2 !== (sw ? 1 : 0)) { sw = !sw; w.rig.toggle(1); }
    const c0 = w.rig.cuts, ev = w.frame(dt), p = w.rig.pose.p, q = w.rig.pose.q, me = w.f.state.players[1], v = p.clone().sub(p1).divideScalar(dt), ang = q.angleTo(q1) / dt, body = new THREE.Vector3().fromArray(me.p), vb = body.clone().sub(b1).divideScalar(dt);
    const quiet = !ev.some((e: any) => e.who === 1 || e.hit === 1);
    if (w.rig.cuts !== c0) { v1 = null; w1 = -1; bv = null; }
    else {
      if (v1 && bv) { const j = v.distanceTo(v1), jb = vb.distanceTo(bv), jr = v.clone().sub(vb).sub(v1).add(bv).length(); R.rms += j * j; R.rel += jr * jr; R.n++; if (j > R.worst) { R.worst = j; R.at = `${me.act} ${w.rig.activeCine} t${t.toFixed(2)}`; } R.bodyWorst = Math.max(R.bodyWorst, jb); if (jr > R.relWorst) { R.relWorst = jr; R.relAt = `${me.act} ${w.rig.activeCine} t${t.toFixed(2)}`; } }
      if (w1 >= 0 && quiet) { const k = Math.abs(ang - w1); if (k > R.turnWorst) { R.turnWorst = k; R.turnAt = `${me.act} ${w.rig.activeCine} t${t.toFixed(2)}`; } }
      v1 = v; w1 = ang; bv = vb;
    }
    p1.copy(p); q1.copy(q); b1.copy(body);
  }
  console.log(`${mode.padEnd(6)} ${String(hz).padStart(3)} Hz  camera speed change per frame: rms ${fmt(Math.sqrt(R.rms / R.n))} worst ${fmt(R.worst)} m/s (${R.at}) | body itself worst ${fmt(R.bodyWorst)} | camera vs body rms ${fmt(Math.sqrt(R.rel / R.n))} worst ${fmt(R.relWorst)} (${R.relAt}) | turn rate change worst ${fmt(R.turnWorst * 57.3)} deg/s (${R.turnAt}) | cuts ${w.rig.cuts - R.cuts}`);
}
for (const mode of ['first', 'third', 'wide', 'switch'] as const) for (const hz of [60, 144, 240]) continuity(hz, mode);

/** ball focus: held for 60 s of play, how far is the ball from the centre, and is the turn smooth? */
for (const hz of [60, 144, 240]) {
  const w = world(21), dt = 1 / hz; while (w.m.cur.phase !== 'play') w.frame(1 / 60); w.inp.press('KeyX'); w.over.mz = 0.4; let n = 0, err = 0, far = 0, ly = w.inp.yaw, lw = 0, jerk = 0, maxRate = 0;
  for (let i = 0; i < hz * 60; i++) { w.frame(dt); const p = w.f.state.players[1].p, b = w.f.state.ball, d = Math.hypot(b.p[0] - p[0], b.p[2] - p[2]); const y = w.inp.yaw, r = Math.atan2(Math.sin(y - ly), Math.cos(y - ly)) / dt; ly = y; if (i > hz) { jerk = Math.max(jerk, Math.abs(r - lw)); maxRate = Math.max(maxRate, Math.abs(r)); } lw = r; if (w.m.cur.phase !== 'play' || b.owner === 1 || d < 2 || i < hz) continue; const e = Math.abs(Math.atan2(Math.sin(Math.atan2(b.p[0] - p[0], b.p[2] - p[2]) - y), Math.cos(Math.atan2(b.p[0] - p[0], b.p[2] - p[2]) - y))) * 57.3; n++; err += e; if (e > 25) far++; }
  console.log(`ball focus ${hz} Hz: mean error ${fmt(err / n)} deg, more than 25 deg off ${fmt(100 * far / n)} % of the time, top turn rate ${fmt(maxRate * 57.3)} deg/s, worst rate change per frame ${fmt(jerk * 57.3)} deg/s`);
}

/** one tap between ticks is always seen; press -> kick act and contact */
{
  const w = world(9); while (w.m.cur.phase !== 'play') w.frame(1 / 60); const lat: Record<string, number> = {}, contact: number[] = []; let lost = 0;
  for (let k = 0; k < 60; k++) {
    const s = w.m.match.state, p = s.players[1]; if (s.phase !== 'play') { while (w.m.cur.phase !== 'play') w.frame(1 / 60); } for (let i = 5; i < 10; i++) { const o = s.players[i]; o.p[0] = 30; o.p[2] = -20 + i; }
    p.p[0] = 0; p.p[1] = 0; p.p[2] = 5; p.v[0] = p.v[2] = 0; w.inp.yaw = Math.PI / 2; s.ball.p[0] = 0.8; s.ball.p[1] = 0.11; s.ball.p[2] = 5; s.ball.v[0] = s.ball.v[1] = s.ball.v[2] = 0; s.ball.owner = 1; s.ball.power = 'none'; w.frame(1 / 60); w.frame(1 / 60);
    w.inp.press('Mouse0'); w.inp.release('Mouse0'); const t0 = s.tick; let a = -1, c = -1; for (let i = 0; i < 40 && c < 0; i++) { const ev = w.frame(1 / 60); if (a < 0 && w.m.cur.players[1].act === 'kick') a = w.m.cur.tick - t0; if (ev.some((e: any) => e.t === 'kick' && e.who === 1)) c = w.m.cur.tick - t0; }
    if (a < 0) lost++; else { lat[a] = (lat[a] ?? 0) + 1; contact.push(c); } for (let i = 0; i < 40; i++) w.frame(1 / 60);
  }
  console.log(`tap (press and release inside one tick) -> kick animation after ticks ${JSON.stringify(lat)}, ball leaves after ${Math.min(...contact)}-${Math.max(...contact)} ticks, lost ${lost}/60`);
}

/** 10 minutes: a bot plays through our input path */
{
  const min = Number((globalThis as any).process.argv[2] ?? 10); let w = world(11, 1, 240), brain = new BotBrain(77, 1), bi: any[] = []; const cine: Record<string, number> = {}, ev: Record<string, number> = {}; let wn = 0, meOut = 0, ballOut = 0, hs = 0, hm = 0, size = 0, bad = 0, big = 0, astray = 0, worst = 0, at = '', low = 9, games = 0, js = 0, n = 0, goals = 0, sideOut = 0;
  let tn = 0, tMe = 0, tBall = 0, p1 = new THREE.Vector3(), v1: THREE.Vector3 | null = null, have = 0, cw = 0, cat = '';
  for (let i = 0; i < min * 3600; i++) {
    if (w.m.cur.phase === 'end' && w.m.cur.phaseT > 8) { goals += w.m.cur.score[0] + w.m.cur.score[1]; games++; w = world(11 + games, 1 + (games % 9), 240); have = 0; }
    brain.think(w.m.cur, [w.me], bi); const b = bi[w.me]; if (w.rig.mode === 'first') { const d = Math.atan2(Math.sin(b.yaw - w.inp.yaw), Math.cos(b.yaw - w.inp.yaw)); w.inp.look(d * 0.25, (b.pitch - w.inp.pitch) * 0.25); } w.over.mx = b.mx; w.over.mz = b.mz; w.over.btn = b.btn; if (w.inp.view !== 'first') { const a = w.inp.camYaw - b.yaw, c = Math.cos(a), s = Math.sin(a); w.over.mx = b.mx * c + b.mz * s; w.over.mz = b.mz * c - b.mx * s; } if (i % 1500 === 1499) w.rig.toggle(w.me);
    const c0 = w.rig.cuts, t0 = performance.now(), e = w.frame(1 / 60); js += performance.now() - t0; n++; for (const x of e) ev[x.t] = (ev[x.t] ?? 0) + 1; const p = w.rig.pose.p; cine[w.rig.activeCine] = (cine[w.rig.activeCine] ?? 0) + 1;
    if (w.m.cur.phase === 'play' && w.rig.mode === 'third' && !w.rig.switching && w.rig.activeCine === 'none') { tn++; const c = w.engine.camera, V = new THREE.Vector3(), mp = w.f.state.players[w.me].p, bp = w.f.state.ball.p; c.updateProjectionMatrix(); c.updateMatrixWorld(); const inF = (x: number, y: number, z: number) => { V.set(x, y, z).project(c); return Math.abs(V.x) < 1 && Math.abs(V.y) < 1 && V.z < 1; }; if (!inF(mp[0], mp[1] + 0.9, mp[2])) tMe++; if (!inF(bp[0], bp[1], bp[2])) tBall++; }
    if (!Number.isFinite(p.x + p.y + p.z + w.rig.pose.fov + w.rig.pose.q.x)) bad++; { const mp = w.f.state.players[w.me].p, dd = Math.hypot(p.x - mp[0], p.z - mp[2]); if (w.rig.mode === 'first' && !w.rig.switching && w.rig.activeCine === 'none' && dd > 1) { if (!astray++) console.log('camera left the body:', dd.toFixed(2), 'game', games, 'i', i, w.m.cur.players[w.me].act, w.m.cur.phase, w.m.cur.phaseT.toFixed(2)); } } if (w.m.cur.phase === 'play' && w.rig.mode === 'wide' && !w.rig.switching && w.rig.activeCine === 'none') { wn++; const c = w.engine.camera, V = new THREE.Vector3(), mp = w.f.state.players[w.me].p, bp = w.f.state.ball.p, inF = (x: number, y: number, z: number, m: number) => { V.set(x, y, z).project(c); return Math.abs(V.x) < m && Math.abs(V.y) < m && V.z < 1; }; c.updateProjectionMatrix(); c.updateMatrixWorld(); if (!inF(mp[0], mp[1] + 0.9, mp[2], 1)) meOut++; if (!inF(bp[0], bp[1], bp[2], 1)) ballOut++; hs += c.position.y; hm = Math.max(hm, c.position.y); V.set(0, 0, 0); const px = 1.8 / (c.position.distanceTo(V.fromArray(mp)) * 2 * Math.tan(c.fov * Math.PI / 360)); size += px; } low = Math.min(low, w.engine.camera.position.y); if (Math.abs(p.x) > 36.5 || p.z > 45 || p.z < -24) sideOut++;
    const v = p.clone().sub(p1).multiplyScalar(60); if (w.rig.cuts !== c0) have = 0; else if (have > 1 && v1 && w.rig.activeCine === 'none' && !w.rig.switching) { const j = v.distanceTo(v1); if (j > 7) { big++; } if (j > worst) { worst = j; at = `${w.m.cur.players[w.me].act} ${w.rig.mode} ${w.m.cur.phase} game${games} i${i}`; } } else if (have > 1 && v1 && !w.rig.switching) { const j = v.distanceTo(v1); if (j > cw) { cw = j; cat = `${w.rig.activeCine} ${w.m.cur.players[w.me].act} ${w.m.cur.phase} ${w.m.cur.phaseT.toFixed(2)}`; } } v1 = v; p1.copy(p); have++;
  }
  console.log(`soak ${min} min: games ${games}, goals ${goals + w.m.cur.score[0] + w.m.cur.score[1]}, NaN frames ${bad}, frames with the lens > 1 m from the head ${astray}, camera out of bounds ${sideOut}, lowest lens ${low.toFixed(2)} m, speed jumps > 7 m/s outside cuts ${big}, worst ${worst.toFixed(1)} (${at}), inside blended cinematics ${cw.toFixed(1)} (${cat}), sim + bots + camera ${(js / n).toFixed(3)} ms/frame`); console.log('cinematics (frames)', JSON.stringify(cine), 'events', JSON.stringify(ev));
  console.log(`third-person framing: you out of the picture ${(100 * tMe / tn).toFixed(2)} %, ball ${(100 * tBall / tn).toFixed(2)} %`);
  console.log(`wide framing: you out of the picture ${(100 * meOut / wn).toFixed(2)} %, ball ${(100 * ballOut / wn).toFixed(2)} %, camera height mean ${(hs / wn).toFixed(1)} max ${hm.toFixed(1)} m, your height on screen ${(100 * size / wn).toFixed(1)} %`);
}
