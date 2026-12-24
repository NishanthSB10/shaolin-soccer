/** Turns match state and events into effects. Pure orchestration: spawns records, moves the hero meshes. No allocation in the per-frame path. */
import * as THREE from 'three';
import { BALL_R, CHARS, GOAL_HALF_W, HALF_L, TEAMS, type BallState, type Frame, type PlayerState, type PowerKind, type SimEvent, type Vec3 } from '@ds/shared';
import type { IPlayerView } from '../contracts';
import { U, clamp, mix, rnd, rr, smooth, sr } from './core';
import { T } from './particles';
import { RIB, type Ribbon } from './ribbons';
import { DEC, WAVE } from './surfaces';
import { C, CHI, type System } from './system';
import { Overlays } from './overlay';

const KC: Record<PowerKind, THREE.Color> = { none: C.white, dragon: C.fire, cyclone: C.wind, comet: C.comet, quake: C.quake, vortex: C.water, palm: C.palm };
const WINDUP = 0.55, TAU = Math.PI * 2;
const TEAMC = TEAMS.map(t => [new THREE.Color(t.primary), new THREE.Color(t.secondary), new THREE.Color(t.accent)]);

export class Director {
  private pw: PowerKind = 'none'; private lx = 0; private ly = 0; private lz = 0; private px = 0; private pz = 0; private dT = 0; private seg = 0; private drag = 0; private trail: Ribbon | null = null; private hel: Ribbon[] = []; private helA = 0; private helR = 0; private helN = 0; private palm = -1; private tv = new THREE.Vector3(); private tw = new THREE.Vector3(); private hips = new THREE.Vector3(); private foot = new THREE.Vector3(); private fx = 0; private fy = 0; private fz = 1; private ax = new THREE.Vector3(); private bx = new THREE.Vector3(); private slideD = new Float32Array(10); private wind: (Ribbon | null)[] = new Array(10).fill(null); private wind2: (Ribbon | null)[] = new Array(10).fill(null); private defP: number[] = new Array(10).fill(-1); private lastBounce = -1; private pull: Ribbon[] = []; private pullBy = -1; first = false; /** effects around the ball grow a little when seen from far away (wide camera) */ private big = 1; private coil = -1; private ov: Overlays; private seen = new Set<string>();
  constructor(private s: System) { this.ov = (s.overlays as Overlays | null) ?? (s.overlays = new Overlays(s)) as Overlays; }
  reset() { this.pw = 'none'; this.trail = null; this.hel.length = this.pull.length = 0; this.palm = this.coil = this.pullBy = -1; this.dT = 0; this.lx = 1e9; this.wind.fill(null); this.wind2.fill(null); this.seen.clear(); this.ov.reset(); }
  dispose() { this.ov.reset(); }
  warm(V: IPlayerView[]) { this.ov.warm(V[0]); }
  /** orthonormal pair around a direction */
  private basis(x: number, y: number, z: number) { this.ax.set(z, 0, -x); if (this.ax.lengthSq() < .01) this.ax.set(1, 0, 0); this.ax.normalize(); this.bx.set(x, y, z).cross(this.ax).normalize(); }

  // ------------------------------------------------------------------------------------------------ building blocks
  dust(x: number, z: number, n: number, sp: number, size: number, life: number, a = .5, c = C.dry, y = .1) { const S = this.s.smoke; for (let i = S.n(n); i > 0; i--) { const h = rnd() * TAU, v = sp * rr(.4, 1), q = size * rr(.7, 1.3); S.at(x + Math.sin(h) * size * .3, y, z + Math.cos(h) * size * .3).vel(Math.sin(h) * v, rr(.1, .5) * sp * .35, Math.cos(h) * v).life(life * rr(.7, 1.2)).tile(T.SMOKE + rr(.12, .3)).size(q * .5, q * 1.7).rot(rnd() * TAU, sr() * .5).col(c, 1, a * rr(.6, 1)).phys(3.2, -.12, .06).fade(.06, .55).lit().go(); } }
  ringDust(x: number, z: number, n: number, sp: number, size: number, life: number, a = .5, c = C.dry) { const S = this.s.smoke, m = S.n(n); for (let i = 0; i < m; i++) { const h = (i + rnd() * .8) / m * TAU, v = sp * rr(.85, 1.1), q = size * rr(.75, 1.7); S.at(x + Math.sin(h) * .3, .12, z + Math.cos(h) * .3).vel(Math.sin(h) * v, rr(.2, .9), Math.cos(h) * v).life(life * rr(.75, 1.15)).tile(T.SMOKE + rr(.08, .25)).size(q * .5, q * 2.1).rot(rnd() * TAU, sr() * .6).col(c, 1, a * rr(.45, .85)).phys(3.4, -.1, .05).fade(.05, .5).lit().go(); } }
  turf(x: number, y: number, z: number, n: number, vx: number, vy: number, vz: number, spread: number, chunks = 0) {
    const F = this.s.flakes, K = this.s.chunks, S = this.s.smoke; for (let i = S.n(n * .16); i > 0; i--) { const q = rr(.10, .22) * (1 + spread * .2); S.at(x + sr() * .15, y + .08, z + sr() * .15).vel(vx * rr(.4, 1) + sr() * spread * .6, vy * rr(.6, 1.1), vz * rr(.4, 1) + sr() * spread * .6).life(rr(.35, .7)).tile(T.TURF).size(q, q * 1.5).rot(rnd() * TAU, sr() * 3).col(rnd() < .4 ? C.soil : C.grass, .8, .9).phys(1.2, 9).fade(.01, .45).lit().go(); }
    for (let i = F.n(n); i > 0; i--) F.at(x + sr() * .12, y + rnd() * .06, z + sr() * .12).vel(vx * rr(.4, 1.1) + sr() * spread, vy * rr(.4, 1.2) + rnd() * spread * .6, vz * rr(.4, 1.1) + sr() * spread).life(rr(1.6, 3)).tile(T.BLADE).size(rr(.045, .10)).rot(rnd() * TAU, sr() * 16).col(rnd() < .5 ? C.grass : C.grass2, rr(.7, 1.3), 0).phys(1.6, 9).fade(.01, .15).go();
    for (let i = K.n(chunks); i > 0; i--) K.at(x + sr() * .1, y + .05, z + sr() * .1).vel(vx * rr(.3, .9) + sr() * spread * .7, vy * rr(.5, 1.2) + rnd() * spread * .5, vz * rr(.3, .9) + sr() * spread * .7).life(rr(1.4, 2.6)).size(rr(.022, .055)).rot(rnd() * TAU, sr() * 18).col(C.soil, rr(.7, 1.4), .8).phys(0, 9.8).go(); }
  rocks(x: number, z: number, n: number, sp: number, up: number, size: number, glow = 0) { const K = this.s.chunks; for (let i = K.n(n); i > 0; i--) { const h = rnd() * TAU, v = sp * rr(.3, 1); K.at(x + Math.sin(h) * .4, .1, z + Math.cos(h) * .4).vel(Math.sin(h) * v, up * rr(.4, 1.1), Math.cos(h) * v).life(rr(1.6, 3.2)).size(size * rr(.4, 1.25)).rot(rnd() * TAU, sr() * 12).col(rnd() < .35 ? C.soil : C.rock, rr(.7, 1.2), rnd() < .5 ? .9 : .1).phys(0, 9.8).add(glow * rnd()).go(); } }
  sparks(x: number, y: number, z: number, n: number, c: THREE.Color, dx: number, dy: number, dz: number, cone: number, sp: number, life = .5, k = 5, grav = 7, size = .035) { const G = this.s.glow; for (let i = G.n(n); i > 0; i--) { const v = sp * rr(.25, 1); G.at(x, y, z).vel((dx + sr() * cone) * v, (dy + sr() * cone) * v, (dz + sr() * cone) * v).life(life * rr(.4, 1.2)).tile(T.SPARK).size(size * rr(.6, 1.4), size * .3).col(c, k * rr(.5, 1.2)).phys(1.9, grav).stretch(.028).add(1).fade(.01, .5).go(); } }
  embers(x: number, y: number, z: number, n: number, c: THREE.Color, r: number, up: number, life = 1.2, vx = 0, vz = 0) { const G = this.s.glow; for (let i = G.n(n); i > 0; i--) G.at(x + sr() * r, y + sr() * r * .6, z + sr() * r).vel(sr() * 1.2 + vx, up * rr(.2, 1.2), sr() * 1.2 + vz).life(life * rr(.4, 1.3)).tile(T.EMBER).size(rr(.02, .05), .008).col(c, rr(3, 7)).phys(1.1, -.6, .35).add(1).fade(.04, .5).go(); }
  fire(x: number, y: number, z: number, n: number, c: THREE.Color, size: number, sp: number, life: number, k = 1, f0 = 0, up = .6, vx = 0, vy = 0, vz = 0, out = .35) { const S = this.s.smoke; for (let i = S.n(n); i > 0; i--) { const q = size * rr(.65, 1.25) * this.big; S.at(x + sr() * size * .22, y + sr() * size * .18, z + sr() * size * .22).vel(sr() * sp + vx, sr() * sp * .6 + up + vy, sr() * sp + vz).life(life * rr(.75, 1.25)).tile(T.FIRE + f0 + rnd() * .06).size(q * .6, q * 1.45).rot(rnd() * TAU, sr() * .8).col(c, k).phys(3, -.5, .05).fade(.02, out).lit().go(); } }
  flash(x: number, y: number, z: number, c: THREE.Color, r: number, k = 1, life = .16) { this.s.wav.add(x, y, z, 0, 0, 0, r * .5, r, life, WAVE.STAR, c, k); }
  glowDot(x: number, y: number, z: number, c: THREE.Color, r: number, k: number, life: number) { this.s.glow.at(x, y, z).life(life).tile(T.GLOW).size(r * .6, r).col(c, k).add(1).fade(.05, .8).go(); }

  // ------------------------------------------------------------------------------------------------ per frame
  update(f: Frame, camera: THREE.Camera, V: IPlayerView[]) {
    const s = this.s, st = f.state, b = st.ball, dt = f.simDt, now = s.now, p = b.p, me = f.me >= 0 ? st.players[f.me] : null; this.first = !!me && Math.hypot(camera.position.x - me.p[0], camera.position.z - me.p[2]) < .75 && Math.abs(camera.position.y - me.p[1] - 1.6) < .8;
    if (this.lx > 1e8 || Math.hypot(p[0] - this.lx, p[1] - this.ly, p[2] - this.lz) > 9) { this.lx = this.px = p[0]; this.ly = p[1]; this.lz = this.pz = p[2]; this.trail?.stop(); this.trail = null; this.endHelix(); if (this.pw !== 'none') this.finish(this.pw, false); }
    this.big = 1 + .55 * smooth(7, 28, camera.position.distanceTo(this.tv.set(p[0], p[1], p[2]))); s.dragon.scale = .62 * Math.min(this.big, 1.5);
    const dx = p[0] - this.lx, dy = p[1] - this.ly, dz = p[2] - this.lz, d = Math.hypot(dx, dy, dz), sp = Math.hypot(b.v[0], b.v[1], b.v[2]); if (sp > .5) { this.fx = b.v[0] / sp; this.fy = b.v[1] / sp; this.fz = b.v[2] / sp; } U.uEm.value[10].set(p[0], p[1], p[2], 0); this.cam.copy(camera.position);
    s.ball.tick(b, dt, this.first, camera.position.distanceTo(this.tv.set(p[0], p[1], p[2])));
    if (b.power !== this.pw) { if (this.pw !== 'none') this.finish(this.pw, true); this.pw = b.power; this.seg = 0; }
    if (dt > 0) { if (b.power === 'none') this.plainBall(b, d, sp, now); else { this.carry(b.power, b, dt, d, now); this.grow(); } }
    let coil = false; for (let i = 0; i < st.players.length; i++) { const q = st.players[i]; const e = U.uEm.value[i]; e.set(q.p[0], q.p[1], q.p[2], 0); if (dt > 0) coil = this.body(q, V[i], dt, now, f) || coil; }
    this.dragonLife(dt, coil, b); if (dt > 0) this.stream(b, st.players, now);
    const v = me ? Math.hypot(me.v[0], me.v[1], me.v[2]) : 0; s.weather.speed = this.first && me ? smooth(8.2, 13, v) : 0; if (me && v > 2) s.weather.dir(me.v[0], me.v[1] * .5, me.v[2]);
    this.ov.update(f, V); this.lx = p[0]; this.ly = p[1]; this.lz = p[2]; this.dT += dt;
  }
  /** hot ordinary shots: a thin streak of air, light smoke at the very top end */
  private plainBall(b: BallState, d: number, sp: number, now: number) {
    const h = b.heat, p = b.p, s = this.s; if (h > .06 && b.owner < 0) { if (!this.trail) { this.trail = s.rib.get().start(RIB.STREAK, C.spark, 1, .1, .1, .22, .22); } const k = this.trail; k.width(.075 + .05 * h, .02); const a = s.rib.a, j = k.i * 4, g = .10 + h * h * .85; a[j] = mix(.75, 1, h) * g; a[j + 1] = mix(.8, .52, h) * g; a[j + 2] = mix(.9, .2, h) * g; s.rib.adirty = true; k.to(p[0], p[1], p[2], now); if (h > .45) { s.distort(p[0] - this.fx * .4, p[1] - this.fy * .4, p[2] - this.fz * .4, .55, h * .22); if (rnd() < d * 1.4 * h) this.embers(p[0], p[1], p[2], 1, C.fire, .06, .2, .5); } }
    else if (this.trail) { this.trail.stop(); this.trail = null; }
    if (b.p[1] < BALL_R + .02 && sp > 9 && this.s.weather.wet > 0 && rnd() < d * 2) this.spray(p[0], p[2], 1, sp * .12);
  }
  spray(x: number, z: number, n: number, v: number) { const S = this.s.smoke; for (let i = S.n(n); i > 0; i--) S.at(x + sr() * .05, .08, z + sr() * .05).vel(sr() * v * .5, v * rr(.3, .9), sr() * v * .5).life(rr(.25, .45)).tile(T.SPLASH).size(.12, rr(.25, .5)).rot(rnd() * TAU).col(C.steam, .9, .45).phys(1.5, 6).fade(.02, .6).lit().go(); }

  private endHelix() { for (const r of this.hel) r.stop(); this.hel.length = 0; }
  private helix(n: number, type: number, c: THREE.Color, k: number, w0: number, w1: number, life: number, r: number, spin: number, now: number, b: BallState, wob = 0) {
    if (this.hel.length !== n) { this.endHelix(); for (let i = 0; i < n; i++) this.hel.push(this.s.rib.get().start(type, c, k, w0 * this.big * rr(.75, 1.25), w1 * this.big, life, .2)); this.helR = .05; this.helA = 0; }
    // sub-steps keep the coil round at any frame rate and speed
    const p = b.p, d = Math.hypot(p[0] - this.lx, p[1] - this.ly, p[2] - this.lz), m = clamp(Math.ceil(d / .22), 1, 9); this.basis(this.fx, this.fy, this.fz);
    for (let j = 1; j <= m; j++) { const q = j / m, x = mix(this.lx, p[0], q), y = mix(this.ly, p[1], q), z = mix(this.lz, p[2], q); this.helA += d / m * spin; this.helR += (r - this.helR) * Math.min(1, d / m * .5); for (let i = 0; i < n; i++) { const a = this.helA + i / n * TAU, R = this.helR * this.big * (1 + wob * Math.sin(this.helA * .37 + i * 2.1)), c0 = Math.cos(a) * R, s0 = Math.sin(a) * R; this.hel[i].to(x + this.ax.x * c0 + this.bx.x * s0, Math.max(.06, y + this.ax.y * c0 + this.bx.y * s0), z + this.ax.z * c0 + this.bx.z * s0, now - (1 - q) * .004); } }
  }
  /** the ball while it carries a power */
  private carry(k: PowerKind, b: BallState, dt: number, d: number, now: number) {
    const s = this.s, p = b.p, c = KC[k], G = s.glow, S = s.smoke, sh = s.sheath, su = sh.u; this.seg += d; if (this.trail) { this.trail.stop(); this.trail = null; }
    su.uP.value.set(p[0], p[1], p[2]); su.uDir.value.set(this.fx, this.fy, this.fz).normalize(); su.uCol.value.copy(c); sh.to = 1; const m = clamp(Math.ceil(d / .35), 1, 8), X = (q: number) => mix(this.lx, p[0], q), Y = (q: number) => mix(this.ly, p[1], q), Z = (q: number) => mix(this.lz, p[2], q);
    su.uR.value = .22; s.light(0, p[0] - this.fx * .4, p[1] + .3, p[2] - this.fz * .4, c, k === 'dragon' || k === 'comet' ? 70 : 38, 7);
    s.glow.at(p[0], p[1], p[2]).life(.07).tile(T.GLOW).size(1.5 * this.big, 1.9 * this.big).col(c, k === 'dragon' || k === 'comet' ? .55 : .3).add(1).fade(.01, .9).go();
    if (k === 'dragon') {
      su.uR.value = .24; su.uLen.value = 1.3; this.helix(2, RIB.FIRE, c, .9, .10, .30, .34, .26, 1.3, now, b, .3); s.distort(p[0] - this.fx, p[1], p[2] - this.fz, 1.4, .22);
      for (let i = 0; i < m; i++) { const q = rnd(), x = X(q) - this.fx * .5, y = Y(q), z = Z(q) - this.fz * .5; if (rnd() < s.q * d / m * .75) this.fire(x, y, z, 1, c, .5, .8, .38, 1, .02, .5, 0, 0, 0, .8); if (rnd() < .8) this.embers(x, y, z, 2, c, .3, .8, 1.1, b.v[0] * .06, b.v[2] * .06); }
      if (this.ground(.8)) s.dec.add(p[0] + sr() * .12, p[2] + sr() * .12, rr(.6, 1.05), DEC.SCORCH, C.fire, .5, 7, .1, 1.1, rnd() * TAU, rr(.75, 1), .02);
    } else if (k === 'cyclone') {
      su.uR.value = .20; su.uLen.value = .6; sh.to = .55; this.helix(5, RIB.WIND, c, 1, .10, .30, .75, .62, 1.5, now, b, .35); const y = s.cyc.u; y.uPos.value.set(p[0] - this.fx * .6, 0, p[2] - this.fz * .6); y.uH.value = Math.max(p[1] + .9, 1.6); y.uR.value = .85; y.uLean.value.set(this.fx * .7, 0, this.fz * .7); s.cyc.to = .8;
      for (let i = 0; i < m; i++) if (rnd() < s.q * .9) { const q = rnd(), h = rnd() * TAU; s.flakes.at(X(q), Math.max(.1, Y(q) + sr() * .5), Z(q)).vel(Math.sin(h) * 1.6 + b.v[0] * .10, rr(-.3, 1.6), Math.cos(h) * 1.6 + b.v[2] * .10).swirl(rr(5, 11)).life(rr(1, 2)).tile(T.BLADE).size(rr(.04, .08)).rot(rnd() * TAU, sr() * 14).col(rnd() < .5 ? C.grass : C.grass2, 1.2, 0).phys(1.8, 1.2).go(); }
      if (this.ground(1.6)) this.dust(p[0], p[2], 1.5, 1.2, .55, .9, .28, C.mist); s.distort(p[0], p[1], p[2], .8, .05, 0, .15);
    } else if (k === 'quake') {
      su.uR.value = .22; su.uLen.value = .8; sh.to = .8; if (this.ground(.62)) { this.basis(this.fx, 0, this.fz); const sd = (this.helN++ & 1) ? 1 : -1; for (let i = 0; i < 2; i++) { const o = sd * rr(.28, .75) * (i ? -1 : 1), x = p[0] + this.ax.x * o - this.fx * .3, z = p[2] + this.ax.z * o - this.fz * .3, h = rr(.10, .34); s.chunks.at(x, 0, z).vel(this.ax.x * Math.sign(o) * rr(.3, .7), 0, this.ax.z * Math.sign(o) * rr(.3, .7)).swirl(rr(16, 26)).life(rr(1.6, 2.6)).size(rr(.13, .30), h).rot(0).col(C.rock, rr(.7, 1.1), .9).add(.9).go(); }
        this.dust(p[0], p[2], 2, 1.6, .75, 1.2, .55); this.rocks(p[0], p[2], 2.2, 2.2, 4.2, .06, .8); this.turf(p[0], .1, p[2], 3, this.fx * 2, 3.2, this.fz * 2, 1.6); if (this.seg % 1.24 < .62) s.dec.add(p[0], p[2], rr(.8, 1.15), DEC.CRACK, C.fire, .95, 8, .10, 1.3); this.sparks(p[0], .15, p[2], 3, C.quake, -this.fx * .5, .5, -this.fz * .5, .5, 7, .5, 5); }
    } else if (k === 'vortex') {
      su.uR.value = .23; su.uLen.value = .7; sh.to = .9; this.helix(3, RIB.WATER, c, 1, .15, .30, .8, .42, 1.35, now, b, .12); s.distort(p[0], p[1], p[2], .8, .02, .14, .35);
      for (let i = 0; i < m; i++) { if (rnd() < s.q * .8) { const q = rnd(), h = rnd() * TAU; G.at(X(q) + Math.sin(h) * .3, Y(q) + Math.cos(h) * .3, Z(q)).vel(sr() * 2 + b.v[0] * .12, sr() * 2 + .5, sr() * 2 + b.v[2] * .12).life(rr(.35, .8)).tile(T.DROP).size(rr(.02, .05)).col(C.aqua, 1.1, .9).phys(1, 9).add(.55).fade(.02, .4).go(); } if (rnd() < s.q * .3) S.at(X(rnd()), Y(rnd()), Z(rnd())).vel(sr(), sr(), sr()).life(rr(.4, .7)).tile(T.SMOKE + .2).size(.3, .9).rot(rnd() * TAU, sr()).col(C.steam, .9, .22).phys(2).lit().go(); }
      if (this.ground(2.2) && p[1] < 1.6) s.wav.add(p[0], .05, p[2], 0, 1, 0, .2, 1.5, .7, WAVE.WATER, c, 1, .7);
    } else if (k === 'comet') {
      su.uR.value = .30; su.uLen.value = 3.4; this.helix(2, RIB.ENERGY, c, 1.3, .20, .05, .45, .15, 2.0, now, b); s.distort(p[0] - this.fx, p[1] - this.fy, p[2] - this.fz, 1.3, .2);
      for (let i = 0; i < m; i++) { const q = rnd(), x = X(q) - this.fx * .4, y = Y(q) - this.fy * .4, z = Z(q) - this.fz * .4; if (rnd() < s.q * d / m * .9) this.fire(x, y, z, 1, c, .5, .6, .4, 1.1, .03, .1, 0, 0, 0, .8); if (rnd() < .8) G.at(x + sr() * .15, y + sr() * .15, z + sr() * .15).vel(sr() * 1.5 + b.v[0] * .05, sr() * 1.5, sr() * 1.5 + b.v[2] * .05).life(rr(.4, 1.1)).tile(rnd() < .3 ? T.GLINT : T.EMBER).size(rr(.05, .16), .02).col(rnd() < .4 ? C.white : c, rr(2, 5)).phys(1.4, 1.5, .2).add(1).fade(.02, .6).go(); }
    } else if (k === 'palm') {
      if (this.palm >= 0) s.palms.list[this.palm].size = 2.3 * this.big; su.uR.value = .22; su.uLen.value = .5; sh.to = .5; const a = this.palm >= 0 ? s.palms.list[this.palm] : null; if (a && a.t < a.life) { a.p.set(p[0] - this.fx * .85, p[1] - a.size * .32, p[2] - this.fz * .85); a.yaw = Math.atan2(this.fx, this.fz); a.life = a.t + .5; }
      if (this.seg % 2.6 < d) s.wav.add(p[0], p[1], p[2], this.fx, this.fy, this.fz, .5, 1.5, .5, WAVE.ENERGY, this.helN++ & 1 ? C.gold : c, .7); for (let i = 0; i < m; i++) if (rnd() < s.q * .8) G.at(X(rnd()) + sr() * .8, Y(rnd()) + sr() * .8, Z(rnd()) + sr() * .8).vel(b.v[0] * .08, sr() * .5, b.v[2] * .08).life(rr(.4, 1)).tile(T.EMBER).size(rr(.03, .06), .01).col(rnd() < .5 ? C.gold : c, 3).phys(1, 0, .2).add(1).go(); s.distort(p[0], p[1], p[2], 1.2, .02, -.06);
    }
  }
  private grow() { this.s.sheath.u.uR.value *= this.big; this.s.sheath.u.uLen.value *= this.big; }
  /** true every `step` metres of travel while the ball is near the ground */
  private ground(step: number) { const p = this.s.ball.mesh.matrix.elements, x = p[12], z = p[14]; if (Math.hypot(x - this.px, z - this.pz) < step) return false; this.px = x; this.pz = z; return p[13] < 2.2; }
  private yaw() { return Math.atan2(this.fx, this.fz); }

  /** the power has ended (goal, save, wall, bodies): let go of the carried meshes */
  private finish(k: PowerKind, burst: boolean) {
    const s = this.s, p = s.ball.mesh.matrix.elements, x = this.lx, y = this.ly, z = this.lz; void p; s.sheath.to = 0; this.endHelix(); if (k === 'cyclone') s.cyc.to = 0; this.dT = 0;
    if (k === 'palm' && this.palm >= 0) { const a = s.palms.list[this.palm]; a.life = Math.min(a.life, a.t + .38); a.hitT = 0; a.hitY = .32; this.palm = -1; }
    if (burst) this.burst(k, x, y, z, .55);
  }
  /** signature explosion of a power. m = scale */
  burst(k: PowerKind, x: number, y: number, z: number, m: number) {
    const s = this.s, c = KC[k], gy = Math.min(y, 1.2); this.flash(x, y, z, c, 2.6 * m, .8, .2); s.light(2, x, y + .5, z, c, 160 * m, 5);
    if (k === 'dragon' || k === 'comet') { this.fire(x, gy + .2, z, 11 * m, c, 1.7 * m, 3.2 * m, 1.05, 1.1, .0, 1.4); this.sparks(x, y, z, 70 * m, k === 'dragon' ? C.spark : c, 0, .35, 0, 1, 15 * m, .9, 6); this.embers(x, y + .3, z, 40 * m, c, .6 * m, 2.4, 1.8); s.wav.add(x, y, z, 0, 1, 0, .3, 4.5 * m, .45, WAVE.ENERGY, c, 1.2); if (y < 1.6) s.dec.add(x, z, 1.7 * m, DEC.SCORCH, C.fire, .9, 9, .08, 1.8); }
    else if (k === 'cyclone') { const S = s.smoke; for (let i = S.n(12 * m); i > 0; i--) { const h = rnd() * TAU; S.at(x, y, z).vel(Math.sin(h) * 5, rr(-.5, 2.5), Math.cos(h) * 5).swirl(rr(2, 5)).life(rr(.7, 1.2)).tile(T.SMOKE + .15).size(.4, 1.8 * m).rot(rnd() * TAU, sr()).col(C.mist, .9, .4).phys(2.5).lit().go(); } for (let i = 0; i < 3; i++) s.wav.add(x, y, z, sr() * .4, 1, sr() * .4, .2, (2 + i) * m * 1.4, .4 + i * .1, WAVE.AIR, c, 1, .8); this.leaves(x, y, z, 50 * m, 5); }
    else if (k === 'quake') { this.rocks(x, z, 30 * m, 6, 7, .13, 1); this.ringDust(x, z, 14 * m, 7 * m, 1.3 * m, 1.6, .6); this.dust(x, z, 7 * m, 2, 1.6 * m, 1.8, .6); s.dec.add(x, z, 2.6 * m, DEC.CRACK, C.fire, 1, 10, .14, 1.8); this.sparks(x, y, z, 30 * m, c, 0, .5, 0, 1, 10, .7); }
    else if (k === 'vortex') { const S = s.smoke, G = s.glow; for (let i = G.n(80 * m); i > 0; i--) { const h = rnd() * TAU, v = rr(1, 7); G.at(x, y, z).vel(Math.sin(h) * v, rr(0, 7), Math.cos(h) * v).swirl(rr(0, 3)).life(rr(.5, 1.2)).tile(T.DROP).size(rr(.025, .08)).col(C.aqua, 1.1, .9).phys(.7, 9).add(.5).fade(.01, .3).go(); } for (let i = S.n(9 * m); i > 0; i--) S.at(x + sr() * .4, y + sr() * .3, z + sr() * .4).vel(sr() * 3, rr(.5, 3.5), sr() * 3).life(rr(.5, .9)).tile(i & 1 ? T.SPLASH : T.SMOKE + .15).size(.5, 1.7 * m).rot(rnd() * TAU, sr()).col(C.steam, .95, .5).phys(2, 5).lit().go(); s.wav.add(x, .06, z, 0, 1, 0, .3, 5 * m, 1, WAVE.WATER, c, 1.2, 1); s.wav.add(x, y, z, 0, 0, 0, .2, 2.6 * m, .4, WAVE.WATER, c, 1.2, 1); }
    else if (k === 'palm') { s.wav.add(x, y, z, this.fx, this.fy, this.fz, .3, 4 * m, .5, WAVE.ENERGY, C.gold, 1.2); s.wav.add(x, y, z, this.fx, this.fy, this.fz, .2, 2.6 * m, .7, WAVE.ENERGY, c, 1, 1, .08); this.sparks(x, y, z, 50 * m, C.gold, 0, .2, 0, 1, 11, .8, 3); this.embers(x, y, z, 40 * m, c, 1.0 * m, 1.2, 1.4); }
  }
  leaves(x: number, y: number, z: number, n: number, v: number) { const F = this.s.flakes; for (let i = F.n(n); i > 0; i--) { const h = rnd() * TAU, q = v * rr(.3, 1); F.at(x, Math.max(y, .1), z).vel(Math.sin(h) * q, rr(0, v * .8), Math.cos(h) * q).swirl(rr(1, 5)).life(rr(1.4, 2.8)).tile(T.BLADE).size(rr(.04, .08)).rot(rnd() * TAU, sr() * 14).col(rnd() < .5 ? C.grass : C.grass2, 1.2, 0).phys(1.8, 2.6).go(); } }

  // ------------------------------------------------------------------------------------------------ bodies
  /** aura, wind-up, defensive powers, slide spray. Returns true while this player owns the coiling dragon */
  private body(q: PlayerState, v: IPlayerView | undefined, dt: number, now: number, f: Frame): boolean {
    const s = this.s, id = q.id, act = q.act, kind = CHARS[q.char].power, c = CHI[q.char], x = q.p[0], y = q.p[1], z = q.p[2], G = s.glow, S = s.smoke, R = (k: number) => { const n = k * dt * s.q; return Math.floor(n) + (rnd() < n % 1 ? 1 : 0); };
    if (act === 'slide') { const sp = Math.hypot(q.v[0], q.v[2]); this.slideD[id] += sp * dt; if (sp > 2.5 && q.p[1] < .1) { const fx = q.v[0] / sp, fz = q.v[2] / sp, X = x + fx * .7, Z = z + fz * .7; for (let i = R(sp * 9); i > 0; i--) this.turf(X, .05, Z, 2.6, fx * sp * .5, 2.9, fz * sp * .5, 1.7, .22); if (s.weather.wet) { if (R(26)) this.spray(X, Z, 1, sp * .5); } else if (R(22)) this.dust(x + fx * .3, z + fz * .3, 1.4, 1.1, .65, 1, .42); if (this.slideD[id] > .62) { this.slideD[id] = 0; s.dec.add(x, z, .42, DEC.SKID, C.white, .75, 9, .02, 0, -Math.atan2(fz, fx), .55); } } }
    const up = act === 'powerup' && q.actVar === 0, rel = act === 'power' && q.actVar === 0 && !(q.hit & 1024), def = act === 'power' && q.actVar === 1; if (!up && !rel && !def) { if (this.wind[id]) { this.wind[id]!.stop(); this.wind[id] = null; this.wind2[id]?.stop(); this.wind2[id] = null; } if (this.coil === id) this.coil = -2; if (this.cycBy === id) { this.cycBy = -1; if (this.pw !== 'cyclone') s.cyc.to = 0; } this.defP[id] = -1; return false; }
    const mine = id === f.me && this.first, u = up ? clamp(q.actT / WINDUP, 0, 1) : 1, hips = this.hips; if (v) v.bone('hips', hips); else hips.set(x, y + 1, z);
    if (up || rel) {
      const near = mine ? .55 : 1; s.light(1, x + Math.sin(q.actDir) * .4, y + .9, z + Math.cos(q.actDir) * .4, c, (6 + 34 * u) * (mine ? .5 : 1), 8); s.distort(x, y + .6, z, 1.1, .02 + .02 * u);
      // chi rising off the body: flames for the burning ones, mist and motes for the rest
      const flame = kind === 'dragon' || kind === 'comet' || kind === 'palm' || kind === 'quake'; for (let i = R((flame ? 60 : 22) * near); i > 0; i--) { const h = rnd() * TAU, r = rr(.22, .42), sz = rr(1.0, 1.7) * (.55 + .55 * u); if (flame) G.at(Math.sin(h) * r, rr(.3, 1.5), Math.cos(h) * r).vel(-Math.sin(h) * .2, rr(1.2, 2.4), -Math.cos(h) * .2).life(rr(.35, .6)).tile(rnd() < .4 ? T.FLAME_W : T.FLAME_S).size(sz * .6, sz).rot(sr() * .15).col(c, 1, .85).follow(id).phys(1).add(.8).fade(.25, .6).go(); else S.at(Math.sin(h) * r, rr(.1, 1.3), Math.cos(h) * r).vel(Math.cos(h) * 1.4, rr(.6, 1.6), -Math.sin(h) * 1.4).swirl(3).life(rr(.4, .7)).tile(T.SMOKE + .2).size(.2, .8).rot(rnd() * TAU, sr()).col(kind === 'vortex' ? C.steam : C.mist, 1, .22).follow(id).phys(1.5).lit().go(); }
      // implosion: motes drawn in to the ball
      const bp = U.uEm.value[10]; for (let i = R(150 * near); i > 0; i--) { const h = rnd() * TAU, e = sr(), r = rr(1.1, 2.1), L = rr(.22, .36), k = Math.sqrt(1 - e * e) * r, ox = Math.sin(h) * k, oy = Math.max(e * r, -bp.y + .1), oz = Math.cos(h) * k; G.at(ox, oy, oz).vel(-ox / L, -oy / L, -oz / L).life(L).tile(T.SPARK).size(.05, .02).col(rnd() < .3 ? C.white : c, 5).follow(10).phys(0).stretch(.03).add(1).fade(.4, .1).go(); }
      if (up && q.actT < dt * 1.5) { s.dec.add(x, z, 1.5, DEC.CRACK, c, .7, 5, .5, 1.6); s.wav.add(x, y + .06, z, 0, 1, 0, 2.6, .4, .5, WAVE.ENERGY, c, .8); }
      for (let i = R(kind === 'quake' ? 70 : 30); i > 0; i--) { const h = rnd() * TAU, r = rr(.4, 1.4); s.chunks.at(x + Math.sin(h) * r, .06, z + Math.cos(h) * r).vel(sr() * .3, rr(1.0, 2.4), sr() * .3).life(rr(.7, 1.1)).size(kind === 'quake' ? rr(.04, .13) : rr(.02, .06)).rot(rnd() * TAU, sr() * 5).col(C.soil, 1, .6).phys(0, 2.2).go(); }
      if (R(7)) this.ringDust(x, z, 2.5, 2.2, .7, .9, .3, kind === 'vortex' || kind === 'cyclone' ? C.mist : C.dry);
      if (kind === 'dragon') { if (this.coil !== id) { this.coil = id; this.drag = q.actDir + 2.4; s.dragon.begin(x + Math.sin(this.drag) * 1.5, .3, z + Math.cos(this.drag) * 1.5); s.dragon.ampTo = 0; s.dragon.amp = 0; } const w = 13.5; const n = Math.ceil(dt * 90); for (let i = 0; i < n; i++) { this.drag += w * dt / n; const r = mix(1.55, .95, u) + (mine ? .35 : 0), h = mix(.25, mine ? .9 : 1.7, smooth(0, 1, u)) + .12 * Math.sin(this.drag * 2); s.dragon.lead(x + Math.sin(this.drag) * r, y + h, z + Math.cos(this.drag) * r); } s.dragon.diss = 1 - smooth(0, .5, u) * (mine ? .75 : 1); this.licks(R(75), 6, mine ? .5 : 1); }
      else if (kind === 'cyclone') { this.cycBy = id; const k = s.cyc.u; k.uPos.value.set(x, Math.max(0, y - .3), z); k.uH.value = 3.4; k.uR.value = 1.25; k.uLean.value.set(0, 0, 0); s.cyc.to = u * (mine ? .4 : .38 + .5 * smooth(4, 12, this.dist(x, y + 1, z))); if (R(48)) { const h = rnd() * TAU; s.flakes.at(x, .1, z).vel(Math.sin(h) * rr(2, 5), rr(2, 6), Math.cos(h) * rr(2, 5)).swirl(rr(5, 9)).life(rr(1.2, 2.2)).tile(T.BLADE).size(rr(.04, .08)).rot(rnd() * TAU, sr() * 14).col(rnd() < .5 ? C.grass : C.grass2, 1.2, 0).phys(2.2, .8).go(); } this.bodySpiral(id, RIB.WIND, c, .10, .25, .5, 11, x, y, z, 1.0, q.actT, now); }
      else if (kind === 'vortex') this.bodySpiral(id, RIB.WATER, c, .13, .22, .65, 8, x, y, z, mine ? 1.15 : .85, q.actT, now);
      else if (kind === 'comet') { if (R(30)) { const h = rnd() * TAU, r = rr(.3, 1); G.at(x + Math.sin(h) * r, y + rr(0, .6), z + Math.cos(h) * r).vel(0, rr(7, 13), 0).life(rr(.25, .5)).tile(T.SPARK).size(.05, .02).col(rnd() < .3 ? C.white : c, 4).phys(1).stretch(.06).add(1).go(); } if (rel) { this.bodySpiral(id, RIB.ENERGY, c, .34, .10, .6, 10, x, y - .6, z, .28, q.actT, now); if (R(40)) this.fire(x, y, z, 1, c, .4, .4, .4, 1, .02, -1.5, 0, 0, 0, .8); } }
      else if (kind === 'palm') { if (R(9)) s.wav.add(x, y + .1 + 1.6 * u, z, 0, 1, 0, 1.3, .5, .45, WAVE.ENERGY, rnd() < .5 ? C.gold : c, .8); if (R(40)) this.embers(x, y + rnd() * 1.6, z, 1, C.gold, .6, 1.4, .8); }
      return kind === 'dragon';
    }
    // --- without the ball
    if (kind === 'dragon') { const sp = Math.hypot(q.v[0], q.v[2]); s.light(1, x, y + .8, z, c, 40, 6); if (sp > 6) { for (let i = R(22); i > 0; i--) this.fire(x - q.v[0] * rnd() * dt + sr() * .1, y + rr(.2, 1.2), z - q.v[2] * rnd() * dt, 1, c, mine ? .4 : .7, .5, .42, 1.1, .0, .7, q.v[0] * .12, 0, q.v[2] * .12, .85); this.bodySpiral(id, RIB.FIRE, c, .28, .55, .5, 13, x, y - .1, z, .26, q.actT, now); this.embers(x, y + .8, z, dt * 90, c, .3, 1.2, 1); this.slideD[id] += sp * dt; if (this.slideD[id] > 1) { this.slideD[id] = 0; s.dec.add(x, z, .6, DEC.SCORCH, C.fire, .7, 6, .08, 1.0); } s.distort(x - q.v[0] * .08, y + 1, z - q.v[2] * .08, 1.2, .14); if (!mine) for (let i = R(80); i > 0; i--) G.at(sr() * .2, rr(.2, 1.4), sr() * .2).vel(-q.v[0] * .22, rr(.6, 1.6), -q.v[2] * .22).life(rr(.25, .45)).tile(T.FLAME_W).size(.9, 1.5).rot(sr() * .3).col(c, 1, .9).follow(id).phys(1).add(.8).fade(.2, .6).go(); } }
    else if (kind === 'cyclone') { this.bodySpiral(id, RIB.WIND, c, .26, .6, .8, 12, x, y, z, .5, q.actT, now); if (R(26)) S.at(x, y + .1, z).vel(sr() * .8, -1.2, sr() * .8).life(rr(.5, .9)).tile(T.SMOKE + .15).size(.3, 1.0).rot(rnd() * TAU, sr()).col(C.mist, 1, .35).phys(2).lit().go(); }
    else if (kind === 'quake') { if (R(9)) { const h = rnd() * TAU; G.at(x + Math.sin(h) * .32, y + rr(.3, 1.7), z + Math.cos(h) * .32).life(rr(.2, .4)).tile(T.GLINT).size(.25, .05).rot(sr() * .4).col(C.gold, 2.4).add(1).fade(.2, .7).go(); } s.light(1, x, y + 1.2, z, C.quake, 8, 6); }
    else if (kind === 'vortex') { this.bodySpiral(id, RIB.WATER, c, .06, .12, .5, 7, x, y, z, .9, q.actT, now); this.pullBy = id; }
    else if (kind === 'comet') { s.light(1, x, y + .8, z, c, 30, 6); if (q.v[1] < -4 || q.actT < .3) { this.bodySpiral(id, RIB.ENERGY, c, .30, .08, .45, 9, x, y, z, .25, q.actT, now); if (q.v[1] < -3) for (let i = R(60); i > 0; i--) this.fire(x, y + rr(.6, 1.7), z, 1, c, .55, .4, .4, 1, .02, .5); } }
    else if (kind === 'palm') { const i = this.defP[id], a = i >= 0 ? s.palms.list[i] : null; if (a && a.t < a.life) { a.p.x = x + Math.sin(q.actDir) * 1.1; a.p.y = y - .15; a.p.z = z + Math.cos(q.actDir) * 1.1; a.yaw = q.actDir; if (q.actT > .98) a.life = Math.min(a.life, a.t + .36); } s.light(1, x + Math.sin(q.actDir) * 1.6, y + 1.6, z + Math.cos(q.actDir) * 1.6, C.palm, 26, 6); if (R(28)) this.embers(x + Math.sin(q.actDir) * 1.1, y + 1.5, z + Math.cos(q.actDir) * 1.1, 1.4, rnd() < .5 ? C.gold : C.palm, 1.2, .8, 1); }
    return false;
  }
  private cycBy = -1; private cam = new THREE.Vector3();
  private dist(x: number, y: number, z: number) { return Math.hypot(this.cam.x - x, this.cam.y - y, this.cam.z - z); }
  /** flames and embers shed along the dragon's back */
  private licks(n: number, len: number, a: number) { const D = this.s.dragon, v = this.tv; for (; n > 0; n--) { D.point(rr(.1, len) * .95, v); const z = rr(.6, 1.15); this.s.glow.at(v.x + sr() * .1, v.y + .22 + z * .2, v.z + sr() * .1).vel(sr() * .5, rr(.5, 1.4), sr() * .5).life(rr(.25, .5)).tile(rnd() < .5 ? T.FLAME_S : T.FLAME).size(z * .7, z).rot(sr() * .5).col(C.fire, 1, .8 * a).phys(1).add(.8).fade(.2, .6).go(); if (rnd() < .5) this.embers(v.x, v.y, v.z, 1, C.fire, .15, .9, .9); } }
  /** two ribbons winding up around a body */
  private bodySpiral(id: number, type: number, c: THREE.Color, w0: number, w1: number, life: number, rate: number, x: number, y: number, z: number, r: number, t: number, now: number) {
    if (!this.wind[id]) { this.wind[id] = this.s.rib.get().start(type, c, 1.2, w0, w1, life, .14); this.wind2[id] = this.s.rib.get().start(type, c, 1.2, w0 * .8, w1, life, .14); }
    const a = t * rate, h = .25 + 1.25 * (.5 - .5 * Math.cos(t * 4.2)), q = r * (1 + .15 * Math.sin(t * 9)); this.wind[id]!.to(x + Math.sin(a) * q, y + h, z + Math.cos(a) * q, now); this.wind2[id]!.to(x + Math.sin(a + Math.PI) * q, y + 1.65 - h * .8, z + Math.cos(a + Math.PI) * q, now);
  }
  private dragonLife(dt: number, coil: boolean, b: BallState) {
    const D = this.s.dragon; if (!D.on) return; if (coil) return;
    if (this.pw === 'dragon') { this.coil = -1; D.ampTo = .52; D.diss = Math.max(0, D.diss - dt * 6); const p = b.p, m = 4; for (let i = 1; i <= m; i++) { const q = i / m; D.lead(mix(this.lx, p[0], q) - this.fx * .78, mix(this.ly, p[1], q) - this.fy * .78, mix(this.lz, p[2], q) - this.fz * .78); } if (rnd() < dt * 60 * this.s.q) { D.point(rr(.3, 7), this.tv); this.embers(this.tv.x, this.tv.y, this.tv.z, 1.5, C.fire, .2, .8, 1); } this.licks(Math.floor(dt * 110 * this.s.q + rnd()), 7.8, 1); if (rnd() < dt * 26 * this.s.q) { D.point(rr(1, 7), this.tv); this.fire(this.tv.x, this.tv.y, this.tv.z, 1, C.fire, .45, .4, .4, .8, .04, .5, 0, 0, 0, .8); } return; }
    // free: the spirit climbs away and burns out
    if (this.coil === -1 || this.coil === -2) { if (this.dT === 0 && this.coil === -2) this.dT = dt; const e = this.dT; D.ampTo = .35; const v = Math.max(16 * (1 - e * .8), 4), k = Math.min(1, e * 2.2); D.point(0, this.tv); D.point(.6, this.tw); this.tv.sub(this.tw).normalize(); this.tv.y += dt * 5 * (.3 + k); this.tv.normalize(); D.point(0, this.tw); this.tw.addScaledVector(this.tv, v * dt); if (this.tw.y < .5) this.tw.y = .5; D.free(this.tw.x, this.tw.y, this.tw.z); D.diss = Math.max(D.diss, smooth(.05, .75, e)); if (rnd() < dt * 90 * this.s.q) { D.point(rr(0, 7.5), this.tw); this.embers(this.tw.x, this.tw.y, this.tw.z, 2, C.fire, .25, 1.2, 1.2); } if (D.diss >= 1) D.stop(); }
  }
  /** Tide Pull: streams of water between the ball and the caller */
  private stream(b: BallState, P: PlayerState[], now: number) {
    const q = this.pullBy >= 0 ? P[this.pullBy] : null, on = !!q && q.act === 'power' && q.actVar === 1 && CHARS[q.char].power === 'vortex' && !(q.hit & 1024); if (!on || !q) { if (this.pull.length) { for (const r of this.pull) r.stop(); this.pull.length = 0; } this.pullBy = -1; return; }
    const s = this.s, d = Math.hypot(b.p[0] - q.p[0], b.p[2] - q.p[2]); if (d > 17.5) return; if (!this.pull.length) for (let i = 0; i < 3; i++) this.pull.push(s.rib.get().start(RIB.WATER, C.water, 1, .06, .16, .40, .3));
    const hx = q.p[0] + Math.sin(q.yaw) * .5, hy = q.p[1] + 1.15, hz = q.p[2] + Math.cos(q.yaw) * .5;
    for (let i = 0; i < 3; i++) { const t = (q.actT * 2.6 + i / 3) % 1, a = t * 9 + i * 2.1 + q.actT * 3, w = .55 * Math.sin(t * Math.PI), x = mix(b.p[0], hx, t) + Math.cos(a) * w, y = mix(b.p[1], hy, t) + Math.sin(t * Math.PI) * .7 + Math.sin(a) * w * .6, z = mix(b.p[2], hz, t) + Math.sin(a) * w; const r = this.pull[i]; if (t < (this.pt[i] ?? 0)) { r.stop(); this.pull[i] = s.rib.get().start(RIB.WATER, C.water, 1, .06, .16, .40, .3); } this.pt[i] = t; this.pull[i].to(x, Math.max(y, .1), z, now); }
    s.light(0, b.p[0], b.p[1] + .4, b.p[2], C.water, 22, 6); s.distort(b.p[0], b.p[1], b.p[2], .7, .04, .1, .25); if (rnd() < .7 * s.q) { const t = rnd(); s.glow.at(mix(b.p[0], hx, t) + sr() * .3, mix(b.p[1], hy, t) + sr() * .3 + .3, mix(b.p[2], hz, t) + sr() * .3).vel((hx - b.p[0]) * .8, sr(), (hz - b.p[2]) * .8).life(rr(.3, .6)).tile(T.DROP).size(rr(.02, .045)).col(C.aqua, 1.1, .9).phys(.5, 4).add(.5).go(); }
  }
  private pt = [0, 0, 0];

  // ------------------------------------------------------------------------------------------------ events
  event(e: SimEvent, f: Frame, V: IPlayerView[]) {
    if (this.seen.has(e.key)) return; if (this.seen.size > 600) this.seen.clear(); this.seen.add(e.key);
    const s = this.s, S = s.smoke, wet = s.weather.wet > 0;
    switch (e.t) {
      case 'kick': {
        const [x, y, z] = e.p, v = Math.hypot(e.v[0], e.v[1], e.v[2]) || 1, dx = e.v[0] / v, dy = e.v[1] / v, dz = e.v[2] / v, k = clamp((v - 8) / 24, 0, 1), foot = y < .5; s.ball.hit(dx, dy, dz, v);
        if (e.kind === 'throw') break;
        if (foot) { this.turf(x - dx * .1, .04, z - dz * .1, 5 + 22 * k, dx * v * .13, 1.6 + 2.4 * k, dz * v * .13, .8 + 1.2 * k, k > .35 ? 5 * k : 0); if (wet) this.spray(x, z, 2 + 3 * k, 2 + 2 * k); else this.dust(x, z, 1.5 + 3 * k, 1 + 1.4 * k, .28 + .35 * k, .7, .30 + .15 * k); }
        else if (wet) this.spray(x, z, 2, 2);
        if (k > .30) { const S2 = s.glow; S2.at(x, y, z).life(.12).tile(T.SPRAY).size(.25, .55 + .6 * k).rot(rnd() * TAU).col(C.steam, .5 + .7 * k, .7).add(.8).fade(.01, .8).go(); s.wav.add(x + dx * .3, y + dy * .3, z + dz * .3, dx, dy, dz, .1, .5 + 1.1 * k, .22 + .08 * k, WAVE.AIR, C.steam, 1, .5 * k + .15); }
        if (k > .55) { s.wav.add(x + dx * 1.0, y + dy, z + dz, dx, dy, dz, .08, .45 + .6 * k, .28, WAVE.AIR, C.steam, 1, .45 * k, .03); s.punch(e.p, .10 + .20 * k, e.who === f.me ? .12 * k : 0, 0, 0); } break; }
      case 'bounce': {
        const [x, y, z] = e.p, k = clamp((e.speed - 3) / 22, 0, 1), n = e.n; s.ball.hit(n[0], n[1], n[2], e.speed); if (e.speed < 2.2) break; const again = s.now - this.lastBounce < .05; this.lastBounce = s.now; if (again) break;
        if (e.on === 'ground') { if (wet) { this.spray(x, z, 2 + 4 * k, 1.5 + 3 * k); s.wav.add(x, .04, z, 0, 1, 0, .08, .5 + .5 * k, .5, WAVE.WATER, C.steam, .4, .6); } else this.dust(x, z, 1.2 + 4 * k, .8 + 2 * k, .22 + .35 * k, .65, .22 + .22 * k); this.turf(x, .04, z, 3 + 12 * k, 0, 1.2 + 2 * k, 0, .8 + k); }
        else if (e.on === 'post') { this.flash(x, y, z, C.spark, .8 + .8 * k, .9, .12); this.sparks(x + n[0] * .1, y, z + n[2] * .1, 26 + 40 * k, C.spark, n[0] * .7, .25, n[2] * .7, .7, 9, .7, 7, 9, .028); s.light(2, x + n[0] * .3, y, z, C.spark, 40, 9); s.wav.add(x, y, z, 0, 0, 0, .1, 1.3, .3, WAVE.AIR, C.steam, 1, .7); s.punch(e.p, .25 * k + .1); }
        else if (e.on === 'wall') { s.wav.add(x + n[0] * .05, y, z + n[2] * .05, n[0], n[1], n[2], .1, .7 + 1.6 * k, .45, WAVE.ENERGY, C.aqua, .35 + .4 * k); }
        else if (e.on === 'player') { const iron = this.near(f, x, z, 'quake'), pm = this.near(f, x, z, 'palm'); if (iron) { this.flash(x, y, z, C.gold, 1.2, 1, .14); this.sparks(x, y, z, 46, C.gold, n[0] * .6, .3, n[2] * .6, .8, 11, .7, 6); s.wav.add(x, y, z, n[0], 0, n[2], .1, 1.5, .3, WAVE.ENERGY, C.quake, 1); s.punch(e.p, .3); } else if (pm) { this.palmHit(x, y, z); s.punch(e.p, .25, 0, 0, .3); } else this.dust(x, z, 2, 1, .3, .5, .2, C.dry, y); }
        break; }
      case 'tackle': if (e.hit >= 0) { const [x, , z] = e.p; this.dust(x, z, e.heavy ? 7 : 3, e.heavy ? 2.6 : 1.6, e.heavy ? .8 : .45, 1, .45); this.turf(x, .1, z, e.heavy ? 26 : 10, 0, 2.6, 0, 1.8, e.heavy ? 5 : 1); if (e.heavy) { s.glow.at(x, .5, z).life(.13).tile(T.SPRAY).size(.4, 1.3).col(C.steam, 1, .8).add(.8).fade(.01, .8).go(); s.wav.add(x, .5, z, 0, 0, 0, .1, 1.2, .25, WAVE.AIR, C.steam, 1, .6); s.punch(e.p, .28); } } break;
      case 'steal': { const [x, y, z] = e.p; s.glow.at(x, y + .1, z).life(.16).tile(T.SPRAY).size(.2, .7).col(C.steam, .9, .7).add(.8).fade(.01, .8).go(); break; }
      case 'jump': { const [x, y, z] = e.p, c = CHI[f.state.players[e.who].char]; if (e.wind) { s.wav.add(x, y, z, 0, 1, 0, .2, 1.5, .42, WAVE.AIR, C.steam, 1, .95); s.wav.add(x, y - .12, z, 0, 1, 0, .15, 1.0, .5, WAVE.ENERGY, c, .5, 1, .04); for (let i = S.n(6); i > 0; i--) { const h = rnd() * TAU; S.at(x, y, z).vel(Math.sin(h) * 2.6, -rr(.4, 1.6), Math.cos(h) * 2.6).life(rr(.35, .6)).tile(T.SMOKE + .2).size(.2, .75).rot(rnd() * TAU, sr()).col(C.mist, 1, .4).phys(3).lit().go(); } } else { this.turf(x, .03, z, 5, 0, 1.4, 0, .9); this.dust(x, z, 1.6, 1, .3, .55, .22); } break; }
      case 'land': { const [x, , z] = e.p, k = clamp((e.speed - 3) / 12, 0, 1); if (wet) this.spray(x, z, 2 + 5 * k, 1.6 + 2 * k); this.dust(x, z, 1.5 + 2 * k, 1, .35, .6, .22); if (k > .15) { this.ringDust(x, z, 5 + 9 * k, 2 + 4 * k, .4 + .5 * k, .8, .38); this.turf(x, .04, z, 6 + 18 * k, 0, 1.6 + 2 * k, 0, 1.6); } if (k > .6) s.dec.add(x, z, .8, DEC.CRACK, C.white, .6, 5, .06); break; }
      case 'step': { const p = f.state.players[e.who], v = Math.hypot(p.v[0], p.v[2]); if (wet) { if (v > 3) this.spray(e.p[0], e.p[2], 1, 1 + v * .12); } else if (v > 6 && rnd() < .7) { this.turf(e.p[0], .03, e.p[2], (v - 4) * .7, -p.v[0] * .10, 1.1 + v * .1, -p.v[2] * .10, .5, .12); if (v > 7.6 && rnd() < .5) this.dust(e.p[0], e.p[2], 1, .4, .22, .5, .14); } break; }
      case 'dodge': { const p = f.state.players[e.who], c = CHI[p.char]; this.ov.ghost(e.who, V[e.who], c, e.who === f.me && this.first); const r = s.rib.get().start(RIB.WIND, c, 1, .10, .22, .45, .15); const x = p.p[0], y = p.p[1] + .9, z = p.p[2]; for (let i = 0; i < 12; i++) { const a = p.yaw + i * .42; r.to(x + Math.sin(a) * .6, y + Math.sin(i * .5) * .25, z + Math.cos(a) * .6, s.now); } r.stop(); this.dust(x, z, 3, 1.4, .4, .6, .28); this.turf(x, .03, z, 6, 0, 1.3, 0, 1.2); break; }
      case 'save': { const [x, y, z] = e.p, c = CHI[f.state.players[e.who].char]; this.flash(x, y, z, C.steam, e.caught ? .7 : 1.1, .35, .13); s.wav.add(x, y, z, 0, 0, 0, .15, e.caught ? 1.0 : 1.7, .32, WAVE.ENERGY, c, .8); s.glow.at(x, y, z).life(.14).tile(T.SPRAY).size(.3, 1.1).col(C.steam, 1, .8).add(.8).fade(.01, .8).go(); this.sparks(x, y, z, 14, c, 0, .2, 0, 1, 5, .4, 4); if (!e.caught) s.punch(e.p, .22); break; }
      case 'powerup': if (f.state.players[e.who]?.actVar === 0) { this.dT = 0; s.punch(e.p, .10); } break;
      case 'power': this.release(e, f); break;
      case 'shock': this.shock(e, f); break;
      case 'clash': this.clash(e.p, e.force); break;
      case 'goal': this.goal(e); break;
      default: break;
    }
  }
  private near(f: Frame, x: number, z: number, k: PowerKind) { for (const p of f.state.players) if (p.act === 'power' && p.actVar === 1 && CHARS[p.char].power === k && Math.hypot(p.p[0] - x, p.p[2] - z) < 2.6) return true; return false; }
  private palmHit(x: number, y: number, z: number) {
    const s = this.s; for (const a of s.palms.list) if (a.t < a.life && Math.hypot(a.p.x - x, a.p.z - z) < 3) { const lx = (x - a.p.x) * Math.cos(a.yaw) - (z - a.p.z) * Math.sin(a.yaw); a.hitX = clamp(lx / a.size, -.45, .45); a.hitY = clamp((y - a.p.y) / a.size, .05, .8); a.hitT = 0; a.life = Math.min(a.life, a.t + .75); s.wav.add(x, y, z, Math.sin(a.yaw), 0, Math.cos(a.yaw), .1, 2.2, .45, WAVE.ENERGY, C.gold, 1.1); s.wav.add(x, y, z, Math.sin(a.yaw), 0, Math.cos(a.yaw), .1, 3.4, .6, WAVE.ENERGY, C.palm, .7, 1, .06); }
    this.flash(x, y, z, C.gold, 1.5, .9, .16); this.sparks(x, y, z, 50, C.gold, 0, .15, 0, 1, 10, .8, 4); s.light(2, x, y, z, C.gold, 80, 6);
  }
  private release(e: Extract<SimEvent, { t: 'power' }>, f: Frame) {
    const s = this.s, k = e.kind, c = KC[k], [x, y, z] = e.p, [dx, dy, dz] = e.dir, q = f.state.players[e.who], mine = this.dist(x, y, z) < 6, off = f.state.ball.power === k && f.state.ball.powerBy === e.who && q.actVar !== 1;
    if (!off) { this.guard(k, q, e); return; }
    this.fx = dx; this.fy = dy; this.fz = dz; this.px = x; this.pz = z; s.ball.hit(dx, dy, dz, 40); if (this.wind[e.who]) { this.wind[e.who]!.stop(); this.wind[e.who] = null; this.wind2[e.who]?.stop(); this.wind2[e.who] = null; }
    s.punch(e.p, mine ? .55 : .4, mine ? .32 : .15, mine ? .25 : .12, .55); this.flash(x, y, z, c, mine ? 1.0 : 2.4 * this.big, mine ? .45 : 1, .15); s.light(2, x, y + .5, z, c, mine ? 70 : 120, 8);
    s.wav.add(x + dx * .4, y + dy * .4, z + dz * .4, dx, dy, dz, .2, mine ? 1.1 : 2.0, .3, WAVE.ENERGY, c, mine ? .45 : .8); s.wav.add(x + dx * 1.6, y + dy * 1.6, z + dz * 1.6, dx, dy, dz, .2, 1.35, .32, WAVE.AIR, C.steam, 1, .8, .03); s.wav.add(x + dx * 3.4, y + dy * 3.4, z + dz * 3.4, dx, dy, dz, .15, 1.0, .32, WAVE.AIR, C.steam, 1, .7, .06);
    this.sparks(x, y, z, 60, k === 'dragon' ? C.spark : c, dx * .9, dy * .9 + .1, dz * .9, .45, 20, .5, 5, 4); if (y < 1.2) { this.ringDust(x, z, mine ? 6 : 11, 5.5, .8, mine ? .8 : 1.1, mine ? .28 : .42); this.turf(x, .06, z, mine ? 18 : 40, dx * 4, 4, dz * 4, 2.6, 8); }
    if (k === 'dragon') { this.fire(x, y, z, mine ? 4 : 8, c, .8, 2.6, .55, 1, .0, .5, dx * 5, dy * 4, dz * 5, .7); s.dec.add(x, z, 1.5, DEC.SCORCH, C.fire, .85, 9, .1, 1.6); if (!s.dragon.on) { s.dragon.begin(x - dx * 2, Math.max(y, .4), z - dz * 2); s.dragon.diss = .8; } s.dragon.ampTo = .52; this.coil = -1; }
    else if (k === 'cyclone') { this.cycBy = -1; this.leaves(x, y, z, 46, 6); }
    else if (k === 'quake') { s.dec.add(x, z, 2.4, DEC.CRACK, C.fire, 1, 10, .12, 1.8, Math.atan2(dx, dz)); this.rocks(x, z, 18, 4.5, 6, .11, 1); }
    else if (k === 'vortex') { for (let i = 0; i < 2; i++) s.wav.add(x, y, z, dx, dy, dz, .15, 1.0 + i * .5, .4 + i * .15, WAVE.WATER, c, 1.1, .8, i * .05); this.burst('vortex', x, y, z, mine ? .2 : .35); }
    else if (k === 'comet') { this.fire(x, y, z, mine ? 4 : 8, c, .9, 3, .6, 1, 0, 0, dx * 5, dy * 4, dz * 5, .7); this.sparks(x, y, z, 40, C.white, 0, 0, 0, 1, 9, .6, 4, 1); }
    else if (k === 'palm') { const a = s.palms.spawn(x - dx * .8, y - .7, z - dz * .8, Math.atan2(dx, dz), 0, 2.3, 9); a.grow = .10; a.hitT = 0; a.hitY = .32; a.size *= this.big; this.palm = s.palms.list.indexOf(a); for (let i = 0; i < 3; i++) s.wav.add(x, y, z, dx, dy, dz, .2, (1.6 + i * 1.1) * (mine ? .5 : 1), .4 + i * .12, WAVE.ENERGY, i & 1 ? c : C.gold, mine ? .55 : .9, 1, i * .05); }
  }
  /** defensive powers */
  private guard(k: PowerKind, q: PlayerState, e: Extract<SimEvent, { t: 'power' }>) {
    const s = this.s, c = KC[k], x = q.p[0], y = q.p[1], z = q.p[2], dx = e.dir[0], dz = e.dir[2]; s.punch([x, y + 1, z], .18, 0, 0, .25); s.light(2, x, y + 1, z, c, 70, 7);
    if (k === 'dragon') { this.fire(x, y + .7, z, 8, c, .9, 2, .7, 1, .0, .6, -dx * 3, 0, -dz * 3); this.ringDust(x, z, 7, 4, .6, .9, .35); s.dec.add(x, z, 1.1, DEC.SCORCH, C.fire, .8, 7, .1, 1.3); s.wav.add(x, y + .9, z, dx, 0, dz, .3, 1.9, .35, WAVE.ENERGY, c, .8); this.turf(x, .05, z, 16, -dx * 3, 3, -dz * 3, 1.5, 3); }
    else if (k === 'cyclone') { for (let i = 0; i < 3; i++) s.wav.add(x, .08 + i * .45, z, 0, 1, 0, .2, 2.4 - i * .5, .5, WAVE.AIR, C.steam, 1, .9, i * .05); this.ringDust(x, z, 12, 5, .7, .9, .4, C.mist); this.leaves(x, .1, z, 34, 5); }
    else if (k === 'quake') { this.ringDust(x, z, 12, 4.5, .8, 1.1, .45); s.dec.add(x, z, 1.7, DEC.CRACK, C.quake, .95, 7, .12, 1.1); s.wav.add(x, .08, z, 0, 1, 0, .3, 2.6, .45, WAVE.ENERGY, c, .8); this.rocks(x, z, 10, 2.6, 3.6, .07, .3); this.sparks(x, y + 1, z, 30, C.gold, 0, .3, 0, 1, 7, .5, 5); }
    else if (k === 'vortex') { s.wav.add(x, .06, z, 0, 1, 0, 3.2, .4, .6, WAVE.WATER, c, 1, 1); s.wav.add(x, .06, z, 0, 1, 0, 2.2, .3, .6, WAVE.WATER, c, 1, 1, .15); this.pullBy = q.id; }
    else if (k === 'comet') { this.ringDust(x, z, 9, 4.5, .6, .9, .35); s.wav.add(x, .1, z, 0, 1, 0, .2, 2.2, .4, WAVE.ENERGY, c, .8); this.sparks(x, y + .3, z, 24, c, 0, 1, 0, .4, 12, .5, 5, 2); }
    else if (k === 'palm') { const a = s.palms.spawn(x + dx * 1.1, y - .15, z + dz * 1.1, Math.atan2(dx, dz), 0, 3.35, 1.4); a.grow = .18; this.defP[q.id] = s.palms.list.indexOf(a); s.wav.add(x + dx, y + 1.5, z + dz, dx, 0, dz, .4, 2.8, .5, WAVE.ENERGY, C.gold, .7); this.ringDust(x + dx, z + dz, 10, 3.5, .7, 1, .35); }
  }
  /** radial ground shockwave: quake stomp, star slam */
  private shock(e: Extract<SimEvent, { t: 'shock' }>, f: Frame) {
    const s = this.s, [x, , z] = e.p, R = e.r, ch = e.who >= 0 ? f.state.players[e.who].char : 2, k = CHARS[ch].power, c = CHI[ch], me = f.me >= 0 ? f.state.players[f.me].p : null, d = me ? Math.hypot(me[0] - x, me[2] - z) : 20; s.punch(e.p, clamp(.75 - d * .025, .2, .75), 0, .3, .7);
    s.wav.add(x, .10, z, 0, 1, 0, .5, R * 1.05, .55, WAVE.DUST, C.dry, 1, .8); s.wav.add(x, .14, z, 0, 1, 0, .4, R, .42, WAVE.ENERGY, c, 1.1); this.ringDust(x, z, 26, R * 2.4, 1.25, 1.5, .6); this.dust(x, z, 8, 2, 1.4, 1.7, .5); this.turf(x, .1, z, 60, 0, 5, 0, 4.5, 12); s.light(2, x, 1.2, z, c, 170, 6);
    if (k === 'comet') { s.dec.add(x, z, R * .42, DEC.CRATER, c, 1, 11, .05, 1.8); s.dec.add(x, z, R * .62, DEC.CRACK, c, .9, 9, .14, 1.4); this.flash(x, .6, z, c, 3.4, 1.1, .22); this.fire(x, .5, z, 11, c, 1.5, 3, .95, 1.1, 0, 2); this.sparks(x, .3, z, 80, c, 0, .7, 0, .9, 15, .9, 6); this.rocks(x, z, 26, 6, 7, .11, .3); }
    else { s.dec.add(x, z, R * .60, DEC.CRACK, C.fire, 1, 11, .16, 2); this.rocks(x, z, 30, 5.5, 6.5, .13, .8); const K = s.chunks, n = K.n(18); for (let i = 0; i < n; i++) { const a = (i + rnd() * .7) / n * TAU, r = R * rr(.22, .52), sx = Math.sin(a), sz = Math.cos(a); K.at(x + sx * r, 0, z + sz * r, r * .035).vel(sx * rr(.4, .8), 0, sz * rr(.4, .8)).swirl(rr(18, 28)).life(rr(1.8, 2.8)).size(rr(.16, .38), rr(.12, .42)).rot(0).col(C.rock, rr(.7, 1.1), .9).add(.8).go(); } this.sparks(x, .2, z, 40, c, 0, .7, 0, .9, 11, .8, 5); }
  }
  clash(p: Vec3, force: number) {
    const s = this.s, [x, y, z] = p, m = .7 + .5 * force, A = KC[this.pw === 'none' ? 'dragon' : this.pw]; s.punch(p, .85 * m, .35, .35, 1); const cd = clamp(this.dist(x, y, z) / 8, .3, 1); this.flash(x, y, z, C.gold, 4.6 * m * cd, .5 + .5 * cd, .2); s.light(2, x, y + .6, z, C.gold, 200 * m, 4.2);
    for (let i = 0; i < 3; i++) s.wav.add(x, y, z, sr() * .7, i ? sr() : 1, sr() * .7, .3, (3.4 + i * 1.4) * m, .5 + i * .12, WAVE.ENERGY, i & 1 ? A : C.gold, 1.2, 1, i * .05); s.wav.add(x, y, z, 0, 0, 0, .2, 5.2 * m, .5, WAVE.AIR, C.steam, 1, 1); s.wav.add(x, .1, z, 0, 1, 0, .4, 7 * m, .8, WAVE.DUST, C.dry, 1, .9);
    this.sparks(x, y, z, 150 * m, C.gold, 0, .15, 0, 1, 20, 1, 7, 4); this.sparks(x, y, z, 60 * m, A, 0, .15, 0, 1, 14, 1.1, 6, 4); for (let i = 0; i < 4; i++) s.glow.at(x + sr() * .3, y + sr() * .3, z + sr() * .3, i * .05).life(.12).tile(i & 1 ? T.ARC : T.ARC2).size(2.4 * m, 3.4 * m).rot(rnd() * TAU).col(i & 1 ? A : C.gold, 2.6).add(1).fade(.05, .5).go();
    this.fire(x, y, z, 9 * m, A, 1.4 * m, 4, 1, 1, 0, .8); this.ringDust(x, z, 26 * m, 11, 1.4, 1.9, .5); this.dust(x, z, 9 * m, 3, 1.8, 2.2, .45); this.turf(x, .1, z, 130 * m, 0, 7, 0, 6, 26 * m); this.rocks(x, z, 14 * m, 6, 7, .08); s.dec.add(x, z, 2.6 * m, DEC.CRATER, C.gold, .9, 11, .06, 1.6); s.dec.add(x, z, 3.4 * m, DEC.CRACK, C.gold, .9, 11, .16, 1.4); s.ball.hit(0, 1, 0, 40);
  }
  private goal(e: Extract<SimEvent, { t: 'goal' }>) {
    const s = this.s, sg = e.team === 0 ? 1 : -1, gx = sg * HALF_L, [x, y, z] = e.p, tc = TEAMC[e.team], pw = e.power !== 'none', c = pw ? KC[e.power] : tc[2]; s.punch(e.p, .6, .15, .12, .5); if (pw) this.burst(e.power, x, Math.max(y, .5), z, 1.15); else { this.flash(x, y, z, c, 2.4, .7, .22); s.wav.add(x, y, z, 0, 0, 0, .2, 3, .45, WAVE.ENERGY, c, .9); s.light(2, x, y + .5, z, c, 120, 4); this.sparks(x, y, z, 60, c, -sg * .4, .4, 0, 1, 12, .9, 5); }
    // pyro fountains beside the goal and confetti cannons over the box. The sim is in slow motion now, so everything leaves fast.
    const B = Math.max(1, this.big), G = s.glow, F = s.flakes; s.wav.add(gx, 1.2, 0, sg, 0, 0, .5, 5 * B, .4, WAVE.ENERGY, tc[2], .5); this.sparks(gx, 1.4, 0, 90, C.gold, -sg * .6, .5, 0, .9, 17, 1, 6, 7, .05 * B);
    for (const sd of [-1, 1]) for (let q = 0; q < 2; q++) { const px = gx + sg * .5 - sg * q * 7, pz = sd * (GOAL_HALF_W + 1.4 + q * 3.2); s.light(q, px, 2.2, pz, C.gold, 90, 1.2);
      for (let i = 0; i < 9; i++) { const z0 = rr(2.6, 4.4) * Math.sqrt(B); G.at(px + sr() * .2, z0 * .42, pz + sr() * .2, i * .06 + q * .1).vel(0, rr(1, 3), 0).life(rr(.3, .5)).tile(i & 1 ? T.FLAME_S : T.FLAME).size(z0 * .8, z0).rot(sr() * .08).col(q ? tc[2] : C.fire, 1.2).phys(1).add(.8).fade(.12, .6).go(); }
      for (let j = 0; j < 16; j++) { const t0 = j * .055 + q * .12; for (let i = G.n(11); i > 0; i--) { const v = rr(9, 17) * (1 - j * .025); G.at(px, .1, pz, t0 + rnd() * .055).vel(sr() * 1.5, v, sr() * 1.5).life(rr(.7, 1.5)).tile(T.SPARK).size(.10 * B, .035).col(rnd() < .25 ? C.white : C.gold, rr(4, 8)).phys(.7, 8).stretch(.045).add(1).fade(.01, .4).go(); } if (j % 2 === 0) s.smoke.at(px, .4, pz, t0).vel(sr() * .6, rr(3, 6), sr() * .6).life(rr(1.4, 2.4)).tile(T.SMOKE + .12).size(.7, 3 * B).rot(rnd() * TAU, sr() * .4).col(C.steam, .8, .24).phys(1.2, -.2, .1).lit().go(); }
      for (let i = F.n(430); i > 0; i--) { const v = rr(8, 21), h = rr(-.6, .6); F.at(px, .4, pz, rnd() * .35).vel(-sg * v * rr(.15, .75), v * rr(.75, 1.2), -sd * v * .3 + h * v * .55).life(rr(3.5, 6)).tile(T.PAPER).size(rr(.06, .11) * B).rot(rnd() * TAU, sr() * 11).col(rnd() < .4 ? tc[0] : rnd() < .5 ? tc[2] : C.white, 1.1, .7).phys(1.7, 3.4, .25).fade(.01, .12).go(); } }
  }
}
