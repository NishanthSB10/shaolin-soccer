/** OWNER: CHARS. The animation controller of one player: PlayerState in, 56 skinning matrices out. Everything is a function of the frame or a damped filter,
 *  so it is smooth at any refresh rate and follows slow-mo (simDt). No allocations per frame. */
import type { Act, Frame, PlayerState, SimEvent } from '@ds/shared';
import { CHARS } from '@ds/shared';
import { clipRef, clips, type CharAsset, type Clip } from './assets';
import { clamp, damp, lerp, PI, qframe, qlerp, qmul, qpost, qpre, qrot, rot, smooth, wrap, type F32 } from './math';
import { accumulate, begin, blendMask, clip, end, hand, Inertia, makePose, M_ARMS, M_FULL, M_UPPER, type Pose } from './pose';
import { B, fk, fkFrom, HAND_KIDS, ik2, NB, skin, type Rig } from './rig';

const FOOT = [B.footL, B.footR], TOE = [B.toeL, B.toeR], THIGH = [B.thighL, B.thighR], SHIN = [B.shinL, B.shinR], ARM = [B.armL, B.armR], FORE = [B.foreL, B.foreR], HAND = [B.handL, B.handR];
const strideLen = (v: number) => .62 + .135 * v;                 // same as the sim's footsteps
interface Layer { key: number; clip: Clip | null; clip2: Clip | null; mix: number; t: number; mirror: boolean; mask: F32; w: number; blend: number; ik: number; grip: number }
interface Foot { on: boolean; x: number; z: number; yaw: number; w: number; step: number; fx: number; fz: number; fyaw: number }
const hyp = (a: number, b: number, c = 0) => Math.sqrt(a * a + b * b + c * c);
const newFoot = (): Foot => ({ on: false, x: 0, z: 0, yaw: 0, w: 0, step: -1, fx: 0, fz: 0, fyaw: 0 });
const IDX: Partial<Record<Act, number>> = {}; (['move', 'kick', 'pass', 'lob', 'volley', 'bicycle', 'header', 'trap', 'charge', 'tackle', 'slide', 'skill', 'jump', 'windstep', 'wallrun', 'fall', 'land', 'stagger', 'knockdown', 'getup', 'dive', 'catch', 'hold', 'throw', 'powerup', 'power', 'celebrate', 'dejected', 'ready'] as Act[]).forEach((a, i) => { IDX[a] = i; });
/** how much the first-person camera follows the real head */
const TRACK: Partial<Record<Act, number>> = { slide: .85, knockdown: .8, getup: .8, dive: .8, bicycle: .7, tackle: .5, stagger: .5, power: .35, powerup: .3, skill: .3, header: .4 };
/** same for its height */
const TRACKY: Partial<Record<Act, number>> = { slide: .95, knockdown: .9, getup: .9, dive: .9, bicycle: .85, tackle: .85, stagger: .7, power: .8, powerup: .8, celebrate: .7, header: .6, skill: .6 };
const EYES = [B.eyeL, B.eyeR], WIND = CHARS.map(c => 'wind_' + c.power), POW = CHARS.map(c => 'pow_' + c.power), DEF = CHARS.map(c => 'def_' + c.power), CELN = ['cel_0', 'cel_1', 'cel_2', 'cel_3'];
const CEL = [1, 2, 0, 3, 2, 3];
const T = new Float32Array(16), foot0 = new Float32Array(6), footG = new Float32Array(8), pole = new Float32Array(6);

export class Motion {
  G = new Float32Array(NB * 4); X = new Float32Array(NB * 3); M: F32; eye = new Float32Array(3); fp = false;
  /** first person: where the camera really was last frame, relative to eye() in body space, and its pitch (the camera adds inertia, bob and the dribble view) */
  cam = new Float32Array(3); camPitch = 0;
  /** root placement in the world */
  px = 0; py = 0; pz = 0; body = 0; speed = 0; effort = 0; chi = 0; wobX = 0; wobY = 0; wobZ = 0; flap = 0; time = 0; onGround = 1;
  private rig: Rig; private L: Pose = makePose(); private A: Pose = makePose(); private O: Pose = makePose(); private q = new Float32Array(NB * 4); private inert = new Inertia(); private lay: Layer = { key: -1, clip: null, clip2: null, mix: 0, t: 0, mirror: false, mask: M_FULL, w: 0, blend: .12, ik: 0, grip: 0 };
  private phase = 0; private back = 0; private hipYaw = 0; private vx = 0; private vz = 0; private ax = 0; private az = 0; private ay = 0; private leanF = 0; private leanS = 0; private drop = 0; private dropV = 0; private lookY = 0; private lookP = 0; private loco = 1; private moveW = 0; private feet = [newFoot(), newFoot()]; private first = true; private idleT: number; private blink = 1; private gazeX = 0; private gazeY = 0; private gazeT = 0;
  private lastKey = -1; private downVar = -1; private hairP = 0; private hairPV = 0; private hairR = 0; private hairRV = 0; private curlL = .3; private curlR = .3; private jaw = 0; private vyS = 0; private seed: number; private lift: number; private k: number; private eyeRaw = new Float32Array(3); private hold = 0; private shiftX = 0; private shiftY = 0; private shiftZ = 0; private twistFoot = 0;
  constructor(private c: CharAsset, public id: number, M: F32) { this.M = M; this.rig = c.rig; this.seed = id * 7.13 + 1; this.idleT = this.seed; this.lift = Math.max(0, -c.low - .007); this.k = c.rig.leg / clipRef.leg; this.eye[1] = c.height * .93; this.eye[2] = .1; }

  land(speed: number) { this.dropV -= clamp(speed, 0, 14) * .16; }
  onEvent(e: SimEvent) { if (e.t === 'land' && e.who === this.id) this.land(e.speed); if (e.t === 'kick' && e.who === this.id) this.effort = Math.max(this.effort, .4 + e.power * .6); }

  /** which clip covers the current action */
  private pick(p: PlayerState, f: Frame) {
    const l = this.lay, a = p.act, t = p.actT, right = p.actVar === 1; let c: Clip | null = null; l.clip2 = null; l.mix = 0; l.mirror = false; l.mask = M_FULL; l.w = 1; l.blend = .1; l.t = t; l.ik = 0; l.grip = 0; let v = 0;
    switch (a) {
      case 'kick': case 'pass': case 'lob': case 'volley': c = clip(a); l.mirror = right; l.blend = .07; l.ik = 1; break;
      case 'bicycle': case 'header': c = clip(a); l.mirror = right && a === 'bicycle'; l.blend = .08; l.ik = a === 'header' ? 0 : 1; break;
      case 'trap': c = clip(right ? 'trap_hi' : 'trap'); l.mirror = false; v = right ? 1 : 0; l.blend = .07; l.w = 1 - smooth(3.5, 6, this.speed) * .4; l.ik = .8; break;
      case 'charge': c = clip('charge'); l.mirror = right; l.t = c.dur * clamp(p.charge, 0, 1); l.mask = M_UPPER; l.w = .85; l.blend = .16; break;
      case 'tackle': case 'slide': c = clip(a); l.mirror = right; l.blend = .1; break;
      case 'skill': c = clip('skill'); l.mirror = p.actVar < 0; l.blend = .09; break;
      case 'jump': c = clip('jump'); l.t = c.dur * clamp((6.2 - this.vyS) / 12.4, 0, 1); l.mirror = this.phase >= 1; l.blend = .1; v = p.actVar ? 1 : 0; break;
      case 'windstep': c = clip('windstep'); l.mirror = this.phase >= 1; l.blend = .09; break;
      case 'wallrun': c = clip('sprint'); l.t = -1; l.blend = .12; v = p.actVar > 0 ? 1 : 0; break;
      case 'fall': c = clip('fall'); l.blend = .22; break;
      case 'stagger': c = clip('stagger'); l.blend = .07; break;
      case 'knockdown': v = p.actVar > 0 ? 1 : 0; this.downVar = v; c = clip(v ? 'down_f' : 'down_b'); l.blend = .09; break;
      case 'getup': v = this.downVar > 0 ? 1 : 0; c = clip(v ? 'up_f' : 'up_b'); l.blend = .12; break;
      case 'dive': if (this.diveF) { c = clip('dive_f'); v = 1; } else { c = clip('dive_lo'); l.clip2 = clip('dive_hi'); l.mix = clamp(p.aimP ?? .3, 0, 1); l.mirror = p.actVar < 0; l.w = smooth(.12, .5, Math.abs(p.actVar)); } l.blend = .08; break;
      case 'catch': case 'hold': c = clip('hold'); l.t = a === 'catch' ? 0 : t; l.mask = M_UPPER; l.w = .95; l.blend = .12; l.grip = 1; break;
      case 'throw': c = clip('throw'); l.mask = this.speed > 1.5 ? M_UPPER : M_FULL; l.blend = .09; break;
      case 'powerup': c = clip(WIND[p.char]); l.blend = .14; break;
      case 'power': c = clip((p.actVar === 1 ? DEF : POW)[p.char]); l.blend = .13; l.ik = p.actVar === 1 ? 0 : .8; break;
      case 'celebrate': { v = (CEL[p.char] + (p.goals ?? 0)) % 4; if (this.speed > 1.6) { c = clip('cel_run'); l.mask = M_UPPER; l.w = .9; v = 5; } else c = clip(CELN[v]); l.blend = .25; break; }
      case 'dejected': c = clip('dejected'); l.blend = .4; l.t = t + this.seed; if (this.speed > .8) { l.mask = M_UPPER; l.w = .7; v = 1; } break;
    }
    if ((p.call ?? 0) > 0 && !c) { c = clip('call'); l.mask = M_ARMS; l.w = smooth(0, .12, p.call ?? 0); l.t = this.time; l.mirror = this.id % 2 === 0; v = 1; }
    l.clip = c; const cover = c && l.mask === M_FULL ? 1 : 0; l.key = c ? (IDX[a] ?? 0) * 16 + v + 1 : 0; void f; return cover;
  }

  /** gait blend. Leaves the pose in L and returns the natural step length of the blended cycle */
  private locomotion(p: PlayerState, dt: number, speed: number, rel: number) {
    const L = this.L, bk = this.back; begin(L); this.idleT += dt; const ready = p.act === 'ready' || p.slot === 0 && p.act === 'move', rw = this.readyW = this.first ? +ready : lerp(this.readyW, ready ? 1 : 0, damp(7, dt)); let step = 0, sw = 0; const ph = this.phase * .5;
    const m = this.moveW = lerp(this.moveW, speed > .35 ? 1 : 0, damp(speed > .35 ? 16 : 11, dt)), v = Math.max(speed, .4); if (m < .999) { accumulate(L, clips.idle, this.idleT, (1 - m) * (1 - rw), false); accumulate(L, clips.ready, this.idleT, (1 - m) * rw, false); }
    const add = (c: Clip, w: number) => { if (w > .003) { accumulate(L, c, ph * c.dur, w, false); step += c.step * w; sw += w; } };
    if (m > .001) {
      const f = m * (1 - bk), b = m * bk, a1 = smooth(1.2, 3.4, v), a2 = smooth(3.4, 5.6, v), a3 = smooth(5.8, 8.2, v);
      add(clips.walk, f * (1 - a1)); add(clips.jog, f * a1 * (1 - a2)); add(clips.run, f * a2 * (1 - a3)); add(clips.sprint, f * a3); add(clips.back, b * (1 - a1)); add(clips.backjog, b * a1);
    }
    end(L); void rel; return sw > .01 ? step / sw : 1;
  }

  update(p: PlayerState, f: Frame) {
    const dt = Math.min(f.dt, .1), sd = Math.min(f.simDt, .1), rig = this.rig, q = this.q, G = this.G, X = this.X, me = this.fp; this.time += sd;
    if (this.first) { this.vx = p.v[0]; this.vz = p.v[2]; this.lookY = 0; this.body = p.body; }
    const jumped = Math.abs(p.p[0] - this.px) + Math.abs(p.p[2] - this.pz) > 2.5; if (jumped) { this.first = true; this.inert.reset(); }
    this.px = p.p[0]; this.py = p.p[1]; this.pz = p.p[2];
    // keepers dive sideways, facing the shot: the sim turns the body along the dive, the picture keeps it across
    if (p.act === 'dive') { if (this.lastAct !== 'dive') { const a = wrap(p.actDir - p.yaw), n = Math.abs(a); this.diveF = n < .6 || n > 2.55; this.bodyOff = wrap(this.body - p.body); } const want = this.diveF ? p.actDir : p.actDir + (p.actVar >= 0 ? PI / 2 : -PI / 2); this.bodyOff = wrap(this.bodyOff + wrap(want - p.body - this.bodyOff) * damp(26, sd)); }
    else this.bodyOff *= 1 - damp(p.act === 'catch' || p.act === 'hold' ? 5 : 9, sd); this.lastAct = p.act; const body = this.body = this.first ? p.body : wrap(p.body + this.bodyOff);
    const sb = Math.sin(body), cb = Math.cos(body), vx = p.v[0], vz = p.v[2], speed = this.speed = hyp(vx, vz), h = p.p[1], ground = this.onGround = p.grounded || h < .02 ? 1 : 0; this.vyS = p.v[1];
    // --- velocity relative to the body: forward clips with turned hips, backpedal clips behind
    const rel = speed > .3 ? wrap(Math.atan2(vx, vz) - body) : this.hipYaw, ar = Math.abs(rel); this.back = lerp(this.back, ar > (this.back > .5 ? 1.75 : 2.0) ? 1 : 0, damp(16, sd));
    const wantHip = this.back > .5 ? clamp(rel > 0 ? rel - PI : rel + PI, -.95, .95) : clamp(rel, -1.05, 1.05); this.hipYaw = lerp(this.hipYaw, speed > .3 ? wantHip : 0, damp(12, sd));
    const dir = this.back > .5 ? wrap(rel + PI) : rel, rem = wrap(dir - this.hipYaw);
    // --- gait phase: distance driven, pulled towards the sim's footsteps
    if (speed > .05 && (ground || p.act === 'wallrun')) this.phase += speed * sd / strideLen(speed); if (p.gait !== undefined && speed > .5 && ground) this.phase += (wrap((p.gait - this.phase) * PI) / PI) * damp(10, sd); this.phase = ((this.phase % 2) + 2) % 2;
    // --- layers
    const nat = this.locomotion(p, sd, speed, rel), full = this.pick(p, f), l = this.lay; this.O.q.set(this.L.q); this.O.r.set(this.L.r); this.O.c = 3;
    if (l.key !== this.lastKey) { if (this.first) this.inert.reset(); else this.inert.request(l.clip ? l.blend : this.lastFull ? .2 : .16); this.lastKey = l.key; } this.lastFull = full === 1;
    if (l.clip) {
      const A = this.A, ct = l.t < 0 ? this.phase * .5 * l.clip.dur : l.t; begin(A); accumulate(A, l.clip, ct, 1 - l.mix, l.mirror); if (l.clip2) accumulate(A, l.clip2, ct, l.mix, l.mirror); end(A); blendMask(this.O, A, l.mask, l.w);
    }
    this.inert.apply(this.O, sd); this.loco = lerp(this.loco, 1 - full, this.first ? 1 : damp(14, sd)); const loco = this.loco, O = this.O; q.set(O.q);
    // --- root
    const k = this.k; let rx = O.r[0] * k, ry = rig.sole + (O.r[1] - clipRef.sole) * k + this.lift, rz = O.r[2] * k; const hy = this.hipYaw * loco * this.moveW;
    if (hy) { rot(q, 0, 1, hy); const c = Math.cos(hy), s = Math.sin(hy), x = rx * c + rz * s; rz = rz * c - rx * s; rx = x; }
    if (p.act === 'wallrun') { const s = p.actVar > 0 ? 1 : -1; rot(q, 0, 2, -s * .62); rx += s * -.42 * 0; ry -= .12; }
    // feet targets come from the clean clip pose
    fk(rig, q, rx, ry, rz, G, X); const swing = (p.act === 'wallrun' ? 1 : loco) * this.moveW, ks = lerp(1, clamp(strideLen(speed) / Math.max(nat * k, .3), .35, 1.45), swing), cr = Math.cos(hy + rem), sr = Math.sin(hy + rem), ch = Math.cos(hy), sh = Math.sin(hy);
    for (let s = 0; s < 2; s++) {
      const a = FOOT[s] * 3, g = FOOT[s] * 4; let x = X[a], y = X[a + 1], z = X[a + 2]; for (let i = 0; i < 4; i++) footG[s * 4 + i] = G[g + i];
      if (swing > .01) { const side = x * ch - z * sh, fwd = x * sh + z * ch, nf = lerp(fwd, fwd * ks, swing), a2 = lerp(0, 1, swing), sx = side * ch + nf * sh, sz = -side * sh + nf * ch, tx = side * cr * .75 + side * ch * .25 + nf * sr, tz = -side * sr * .75 - side * sh * .25 + nf * cr; x = lerp(sx, tx, a2); z = lerp(sz, tz, a2); }
      const kx = X[SHIN[s] * 3] - X[THIGH[s] * 3], ky = X[SHIN[s] * 3 + 1] - X[THIGH[s] * 3 + 1], kz = X[SHIN[s] * 3 + 2] - X[THIGH[s] * 3 + 2]; qrot(T, 0, G, THIGH[s] * 4, 0, 0, 1); pole[s * 3] = kx * 2.4 + T[0] * .35; pole[s * 3 + 1] = ky * 2.4 + T[1] * .35; pole[s * 3 + 2] = kz * 2.4 + T[2] * .35;
      foot0[s * 3] = x; foot0[s * 3 + 1] = y; foot0[s * 3 + 2] = z;
    }
    this.plant(p, sd, speed, full === 1, sb, cb);
    // --- balance: lean into acceleration and turns, landing compression
    const id = 1 / Math.max(sd, 1e-4), mx = sd > 1e-5 ? (vx - this.vx) * id : 0, mz = sd > 1e-5 ? (vz - this.vz) * id : 0; this.vx = vx; this.vz = vz; const kA = damp(9, sd); this.ax += (clamp(mx, -45, 45) - this.ax) * kA; this.az += (clamp(mz, -45, 45) - this.az) * kA;
    const aF = this.ax * sb + this.az * cb, aS = this.ax * cb - this.az * sb, gL = ground * (full ? .25 : 1); this.leanF = lerp(this.leanF, clamp(aF * .011, -.24, .24) * gL, damp(12, sd)); this.leanS = lerp(this.leanS, clamp(aS * .016, -.30, .30) * gL, damp(12, sd));
    this.dropV += (-this.drop * 260 - this.dropV * 24) * sd; this.drop = clamp(this.drop + this.dropV * sd, -.34, .06); ry += this.drop * ground;
    const fpk = me ? .4 : 1; rot(q, 0, 0, this.leanF * fpk); rot(q, 0, 2, -this.leanS * fpk); rx += this.leanS * ry * .9; rz += this.leanF * ry * .8; if (this.drop < 0) { rot(q, B.spine1 * 4, 0, -this.drop * .9 * fpk); rot(q, B.spine2 * 4, 0, -this.drop * .6 * fpk); }
    // --- torso stays with the body while the hips turn; breathing; look
    if (hy) { rot(q, B.spine1 * 4, 1, -hy * .30); rot(q, B.spine2 * 4, 1, -hy * .32); rot(q, B.chest * 4, 1, -hy * .30); }
    const br = Math.sin(this.time * (1.6 + this.effort * 2.4) + this.seed) * (.010 + .022 * this.effort); rot(q, B.chest * 4, 0, -br); rot(q, B.clavL * 4, 2, br * .9 - .055); rot(q, B.clavR * 4, 2, .055 - br * .9);
    this.look(p, f, sd, full === 1, sb, cb, me); this.effort = Math.max(0, lerp(this.effort, smooth(4, 8.5, speed) * .7, damp(.7, sd)));
    this.face(sd, p); const rn = smooth(3, 8, speed) * (1 - full); const fist = p.act === 'charge' || p.act === 'kick' ? .55 : p.act === 'dive' ? .06 : l.grip ? .22 : p.act === 'powerup' ? .12 : p.act === 'power' ? .1 : p.act === 'celebrate' ? .85 : lerp(.27, me ? .85 : .62, rn); this.curlL = lerp(this.curlL, fist, damp(12, sd)); this.curlR = lerp(this.curlR, fist + (l.grip ? 0 : .03), damp(12, sd)); const spr = 1 - this.curlL; hand(q, 0, this.curlL, this.curlL * .9, spr); hand(q, 1, this.curlR, this.curlR * .9, spr);
    if (me) {        // first person: hands come up into the picture
      const level = 1 - smooth(-.25, -.95, this.camPitch), a = p.act === 'powerup' ? .30 : p.act === 'power' ? .12 : full ? 0 : lerp(0, .25, rn) * level, k2 = this.fpArm = lerp(this.fpArm, a, damp(10, dt)); for (let s = 0; s < 2; s++) { rot(q, ARM[s] * 4, 0, -k2); rot(q, FORE[s] * 4, 0, -k2 * .7); if (!full) { rot(q, ARM[s] * 4, 2, (s ? -.24 : .24) * (1 - level)); rot(q, FORE[s] * 4, 0, .45 * (1 - level)); } }      // looking down: hands clear the view of the ball
    }
    this.hair(sd, sb, cb, q); fk(rig, q, rx, ry, rz, G, X);
    // --- eye point; in first person the body is slid under the camera, legs follow by IK
    this.eyes(p, sd, dt, me);
    // --- legs
    for (let s = 0; s < 2; s++) {
      const F = this.feet[s], h3 = THIGH[s], sk = SHIN[s], ft = FOOT[s]; let x = foot0[s * 3], y = foot0[s * 3 + 1], z = foot0[s * 3 + 2], yaw = 0;
      if (F.w > .001) { const dx = F.x - this.px, dz = F.z - this.pz, lx = dx * cb - dz * sb, lz = dx * sb + dz * cb; let ly = y; if (F.step >= 0) ly = Math.max(y, rig.ankle + this.lift + Math.sin(F.step * PI) * .075); x = lerp(x, lx, F.w); z = lerp(z, lz, F.w); y = lerp(y, ly, F.w); yaw = wrap(F.yaw - this.body - this.twistOf(s)) * F.w; }
      let bx = 0, by = 0, bz = 0; if (l.ik && l.clip && l.clip.hit >= 0 && (s === 1) !== l.mirror) { const t = l.t - l.clip.hit, w = l.ik * smooth(-.07, -.005, t) * (1 - smooth(.015, .09, t)); if (w > 0) { const b = f.state.ball.p, dx = b[0] - this.px, dz = b[2] - this.pz, ux = dx * cb - dz * sb, uz = dx * sb + dz * cb, uy = b[1] - this.py; bx = ux - x; by = uy - .02 - y; bz = uz - .16 - z; const d = hyp(bx, by, bz), m = d > 1.2 ? 0 : Math.min(1, .62 / Math.max(d, .01)) * w; bx *= m; by *= m; bz *= m; } }
      x += bx; y += by; z += bz;
      if (me && l.ik && l.clip && l.clip.hit >= 0 && (s === 1) !== l.mirror) { const t = l.t - l.clip.hit, w = smooth(.0, .09, t) * (1 - smooth(.15, .36, t)); y += .40 * w; z += .14 * w; }     // his own follow-through rises into the picture
      if (ground && !full) { const low = rig.ankle + this.lift; if (y < low) y = low; }
      ik2(G, X, h3, sk, ft, rig.thighLen, rig.shinLen, x, y, z, pole[s * 3], pole[s * 3 + 1], pole[s * 3 + 2]);
      const g = ft * 4; for (let i = 0; i < 4; i++) G[g + i] = footG[s * 4 + i]; if (yaw) { const c = Math.cos(yaw * .5), n = Math.sin(yaw * .5); qpre(G, g, 0, n, 0, c); }
      if (p.act === 'wallrun') { /* soles on the barrier */ }
      const t = TOE[s]; qmul(G, t * 4, G, g, q, t * 4); qrot(X, t * 3, G, g, rig.off[t * 3], rig.off[t * 3 + 1], rig.off[t * 3 + 2]); X[t * 3] += X[ft * 3]; X[t * 3 + 1] += X[ft * 3 + 1]; X[t * 3 + 2] += X[ft * 3 + 2];
    }
    // --- keeper's hands on the ball
    this.hold = lerp(this.hold, l.grip && f.state.ball.owner === this.id ? 1 : p.act === 'dive' && p.actT < .75 ? this.reach(f, sb, cb) : 0, damp(p.act === 'dive' ? 30 : 16, sd)); if (this.hold > .01) this.grip(f, sb, cb);
    if (me) { const w = this.fpRun = lerp(this.fpRun, full || l.clip ? 0 : smooth(4.2, 7.6, speed) * (1 - smooth(-.45, -1, this.camPitch)) * ground, damp(9, dt)); if (w > .01) this.pump(w, 0); const g = this.fpGuard = lerp(this.fpGuard, p.act === 'powerup' && this.camPitch > -.8 ? smooth(.08, .3, p.actT) : 0, damp(14, dt)); if (g > .01) this.pump(g, 1); }
    // --- cloth energy for the shader
    const dw = damp(7, sd), kx = -(vx * cb - vz * sb) * .0062 - (this.ax * cb - this.az * sb) * .0011, kz = -(vx * sb + vz * cb) * .0062 - (this.ax * sb + this.az * cb) * .0011; this.wobX += (clamp(kx, -.09, .09) - this.wobX) * dw; this.wobZ += (clamp(kz, -.09, .09) - this.wobZ) * dw; this.wobY += (clamp(-p.v[1] * .010 * (1 - ground) + this.drop * .3, -.08, .09) - this.wobY) * dw; this.flap = lerp(this.flap, clamp((speed + Math.abs(p.v[1]) * .7) * .0022, 0, .022), dw);
    this.chi = lerp(this.chi, p.act === 'powerup' ? clamp(p.actT * 1.8, 0, 1) : p.act === 'power' ? 1 : 0, damp(p.act === 'power' || p.act === 'powerup' ? 14 : 3, sd));
    skin(rig, G, X, this.M); this.first = false;
  }
  private fpArm = 0; private fpRun = 0; private fpGuard = 0; private eyeCam = new Float32Array(3); private readyW = 0; private lastFull = false; private lastAct: Act = 'move'; private diveF = false; private bodyOff = 0;
  private twistOf(_s: number) { return 0; }

  /** Planted feet: world-space locks during action contacts, small steps when standing players turn or drift */
  private plant(p: PlayerState, dt: number, speed: number, full: boolean, sb: number, cb: number) {
    const O = this.O, stand = !full && speed < .45 && p.grounded, lk = stand || full && p.grounded && O.c !== 0;
    for (let s = 0; s < 2; s++) {
      const F = this.feet[s], x = foot0[s * 3], z = foot0[s * 3 + 2], wx = this.px + x * cb + z * sb, wz = this.pz - x * sb + z * cb, want = lk && (stand || (O.c & (1 << s)) !== 0) && foot0[s * 3 + 1] < this.rig.ankle + this.lift + .09;
      if (!want) { F.on = false; F.step = -1; F.w = this.first ? 0 : lerp(F.w, 0, damp(full ? 16 : 24, dt)); if (F.w < .004) F.w = 0; continue; }
      if (!F.on) { F.on = true; if (F.w < .3) { F.x = wx; F.z = wz; F.yaw = this.body; F.w = Math.max(F.w, this.first ? 1 : .3); } F.step = -1; }
      F.w = lerp(F.w, 1, damp(22, dt)); const ex = wx - F.x, ez = wz - F.z, er = hyp(ex, ez), ey = wrap(this.body - F.yaw), other = this.feet[1 - s];
      if (F.step >= 0) { F.step += dt / .2; const u = Math.min(F.step, 1), e = u * u * (3 - 2 * u); F.x = lerp(F.fx, wx, e); F.z = lerp(F.fz, wz, e); F.yaw = F.fyaw + wrap(this.body - F.fyaw) * e; if (u >= 1) F.step = -1; }
      else if (stand && (er > .13 || Math.abs(ey) > .55) && (other.step < 0 || er > .5) ) { F.step = 0; F.fx = F.x; F.fz = F.z; F.fyaw = F.yaw; }
      else if (full && er > .5) { F.on = false; F.w *= .5; }
    }
  }

  private look(p: PlayerState, f: Frame, dt: number, full: boolean, sb: number, cb: number, me: boolean) {
    let y = wrap(p.yaw - this.body), x = p.pitch; const b = f.state.ball, dx = b.p[0] - p.p[0], dz = b.p[2] - p.p[2], d = hyp(dx, dz);
    if (!me && d > .5) { const by = wrap(Math.atan2(dx, dz) - this.body), w = Math.abs(by) < 1.5 ? .85 : 0; if (w) { y = lerp(y, by, w); x = lerp(x, clamp(Math.atan2(b.p[1] - this.c.height * .93 - p.p[1], d), -.6, .7), w); } }
    if (p.act === 'dejected' || p.act === 'knockdown' || p.act === 'celebrate') { y = 0; x = 0; }
    const w = full ? .35 : 1, k = damp(me ? 30 : 9, dt); this.lookY += (clamp(y, -1.25, 1.25) * w - this.lookY) * k; this.lookP += (clamp(x, -.85, .8) * w - this.lookP) * k;
    const q = this.q, a = this.lookY, e = -this.lookP, fp = me ? .5 : 1; rot(q, B.spine2 * 4, 1, a * .12); rot(q, B.chest * 4, 1, a * .16); rot(q, B.neck * 4, 1, a * .28); rot(q, B.head * 4, 1, a * .38);
    // runners lean forward: the head levels itself to the horizon
    const s = -Math.asin(clamp(this.pitchOf(B.head), -1, 1)) * (full ? .3 : .8); rot(q, B.chest * 4, 0, e * .10 * fp); rot(q, B.neck * 4, 0, e * .30 + s * .4); rot(q, B.head * 4, 0, e * .45 + s * .6); void sb; void cb;
  }
  /** how far the bone's forward axis points down (sine), from the last FK */
  private pitchOf(b: number) { qrot(T, 4, this.G, b * 4, 0, 0, 1); return -T[5]; }

  private face(dt: number, p: PlayerState) {
    this.blink -= dt; if (this.blink < -.16) this.blink = 1.2 + Math.abs(Math.sin(this.time * 7.7 + this.seed)) * 3.6; const c = this.blink < 0 ? Math.sin(clamp(-this.blink / .16, 0, 1) * PI) : 0, q = this.q;
    this.gazeT -= dt; if (this.gazeT < 0) { this.gazeT = .4 + Math.abs(Math.sin(this.time * 3.1 + this.seed * 2)) * 1.6; this.gazeX = Math.sin(this.time * 12.9 + this.seed) * .10; this.gazeY = Math.sin(this.time * 7.3 + this.seed) * .05; }
    const down = p.act === 'knockdown' ? .75 : 0, lid = Math.max(c, down) * .52 + .02; for (let i = 0; i < 2; i++) { const e = EYES[i]; q[e * 4] = Math.sin(this.gazeY * .5); q[e * 4 + 1] = Math.sin(this.gazeX * .5); q[e * 4 + 2] = 0; q[e * 4 + 3] = Math.cos(.05); }
    for (let i = 0; i < 2; i++) { const e = (i ? B.lidR : B.lidL) * 4; q[e] = Math.sin(lid * .5); q[e + 1] = 0; q[e + 2] = 0; q[e + 3] = Math.cos(lid * .5); }
    const a = p.act, open = a === 'power' ? .30 : a === 'celebrate' ? .24 + .1 * Math.sin(this.time * 9) : a === 'kick' || a === 'volley' || a === 'bicycle' ? .12 : a === 'knockdown' && p.actT < .8 ? .26 : a === 'slide' || a === 'dive' ? .14 : .015 + this.effort * .05; this.jaw = lerp(this.jaw, open, damp(14, dt)); const j = B.jaw * 4; q[j] = Math.sin(this.jaw * .5); q[j + 1] = q[j + 2] = 0; q[j + 3] = Math.cos(this.jaw * .5);
  }

  private hair(dt: number, sb: number, cb: number, q: F32) {
    // bones hang along -Y: +x swings the tip backwards. It trails behind the run and swings out in turns
    const aF = this.ax * sb + this.az * cb, aS = this.ax * cb - this.az * sb, tp = clamp(-this.pitchOf(B.head) * .8 + this.speed * .05 + aF * .012 - this.vyS * .05, -.6, 1.3), tr = clamp(-aS * .02, -.6, .6);
    this.hairPV += ((tp - this.hairP) * 70 - this.hairPV * 7) * dt; this.hairP = clamp(this.hairP + this.hairPV * dt, -.7, 1.6); this.hairRV += ((tr - this.hairR) * 60 - this.hairRV * 6) * dt; this.hairR = clamp(this.hairR + this.hairRV * dt, -.9, .9);
    const bob = Math.sin(this.phase * PI) * .05 * this.moveW; for (let i = 0; i < 3; i++) { const b = (B.hair1 + i) * 4, a = (this.hairP * HK[i] - this.hairPV * .008 * i) * .5, r = (this.hairR * HK[i] + bob - this.hairRV * .008 * i) * .5; q[b] = Math.sin(a) * Math.cos(r); q[b + 1] = -Math.sin(a) * Math.sin(r); q[b + 2] = Math.cos(a) * Math.sin(r); q[b + 3] = Math.cos(a) * Math.cos(r); }
  }

  private eyes(p: PlayerState, sd: number, dt: number, me: boolean) {
    const X = this.X, G = this.G, off = this.rig.off, H = this.c.height, e = this.eye, r = this.eyeRaw, i = B.eyeL * 3; qrot(T, 0, G, B.head * 4, 0, off[i + 1], off[i + 2] + .02); r[0] = X[B.head * 3] + T[0]; r[1] = X[B.head * 3 + 1] + T[1]; r[2] = X[B.head * 3 + 2] + T[2];
    const tr = TRACK[p.act] ?? .12, vy = TRACKY[p.act] ?? .5, tx = r[0] * tr, ty = lerp(H * .925 + this.drop * .6, r[1], vy), tz = lerp(.10, clamp(r[2], -.6, .5), tr), kd = this.first ? 1 : damp(tr > .3 ? 16 : 11, dt); e[0] += (tx - e[0]) * kd; e[1] += (ty - e[1]) * kd; e[2] += (tz - e[2]) * kd; void sd;
    if (me) { const c = this.cam, dx = clamp(e[0] + c[0] - r[0], -.45, .45), dy = clamp(e[1] + c[1] - r[1], -.16, .14), dz = clamp(e[2] + c[2] - r[2], -.6, .42) + .015 + .02 * smooth(-.1, -.9, this.camPitch); for (let b = 0; b < NB; b++) { X[b * 3] += dx; X[b * 3 + 1] += dy; X[b * 3 + 2] += dz; } }
  }

  /** first person: guard 0 = sprint, the forward hand swings up into the lower edge of the view; 1 = chi wind-up, both hands gather in front, trembling */
  private pump(w: number, guard: 0 | 1) {
    const G = this.G, X = this.X, e = this.eyeCam; e[0] = this.eye[0] + this.cam[0]; e[1] = this.eye[1] + this.cam[1]; e[2] = this.eye[2] + this.cam[2]; for (let s = 0; s < 2; s++) {
      const m = s ? -1 : 1, h = HAND[s], c = guard ? 1.06 + .02 * Math.sin(this.time * 47 + s * 2) : .5 + m * -.5 * Math.cos(this.phase * PI), u = c * c * (3 - 2 * c), o = h * 3; ik2(G, X, ARM[s], FORE[s], h, this.rig.upLen, this.rig.foLen, lerp(X[o], e[0] + m * (guard ? .19 : .27 - .10 * u), w), lerp(X[o + 1], e[1] - .56 + .33 * u, w), lerp(X[o + 2], e[2] + .08 + .36 * u, w), m * .5, -.8, -.7);
      qpost(G, ARM[s] * 4, 0, 1, 0, 0); qpost(G, FORE[s] * 4, 0, 1, 0, 0); const g = h * 4; T[0] = G[g]; T[1] = G[g + 1]; T[2] = G[g + 2]; T[3] = G[g + 3];
      qrot(T, 8, G, FORE[s] * 4, 0, 1, 0); const yx = T[8], yy = T[9], yz = T[10]; let zx = -yx * yy + m * .25, zy = 1 - yy * yy, zz = -yz * yy - .15; const k = zx * yx + zy * yy + zz * yz; zx -= yx * k; zy -= yy * k; zz -= yz * k; const il = 1 / (Math.sqrt(zx * zx + zy * zy + zz * zz) || 1); zx *= il; zy *= il; zz *= il;      // thumb up, palm in
      qframe(T, 4, yy * zz - yz * zy, yz * zx - yx * zz, yx * zy - yy * zx, yx, yy, yz, zx, zy, zz); qlerp(G, g, T, 0, T, 4, w); fkFrom(this.rig, this.q, G, X, HAND_KIDS[s]);
    }
  }

  /** diving hands go for a ball that comes close */
  private reach(f: Frame, sb: number, cb: number) { const X = this.X, a = HAND[0] * 3, c = HAND[1] * 3, b = f.state.ball.p, dx = b[0] - this.px, dz = b[2] - this.pz, d = hyp(dx * cb - dz * sb - (X[a] + X[c]) / 2, b[1] - this.py - (X[a + 1] + X[c + 1]) / 2, dx * sb + dz * cb - (X[a + 2] + X[c + 2]) / 2); return 1 - smooth(.35, .75, d); }

  private grip(f: Frame, sb: number, cb: number) {
    const G = this.G, X = this.X, b = f.state.ball.p, dx = b[0] - this.px, dz = b[2] - this.pz, bx = dx * cb - dz * sb, bz = dx * sb + dz * cb, by = b[1] - this.py, w = this.hold;
    for (let s = 0; s < 2; s++) {
      const m = s ? -1 : 1, h = HAND[s], tx = lerp(X[h * 3], bx + m * .135, w), ty = lerp(X[h * 3 + 1], by - .03, w), tz = lerp(X[h * 3 + 2], bz - .085, w); ik2(G, X, ARM[s], FORE[s], h, this.rig.upLen, this.rig.foLen, tx, ty, tz, m * .8, -.7, -.9);
      // elbows bend the other way round: turn both bones half a turn about their own axis
      qpost(G, ARM[s] * 4, 0, 1, 0, 0); qpost(G, FORE[s] * 4, 0, 1, 0, 0);
      const g = h * 4; T[0] = G[g]; T[1] = G[g + 1]; T[2] = G[g + 2]; T[3] = G[g + 3]; qmul(T, 4, G, FORE[s] * 4, HGRIP[s], 0); qlerp(G, g, T, 0, T, 4, w); fkFrom(this.rig, this.q, G, X, HAND_KIDS[s]);
    }
  }
}
const HK = [.45, .3, .25];
const HGRIP = [0, 1].map(s => { const q = new Float32Array([0, 0, 0, 1]); rot(q, 0, 2, s ? .35 : -.35); rot(q, 0, 0, -.5); return q; });
