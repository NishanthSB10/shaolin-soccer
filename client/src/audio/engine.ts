/** Low-level mixer: sprite buffers, a pool of positional voices, stereo beds that stay in the stands when you turn your head, music stems, master limiter.
 *  Per sound we create one AudioBufferSourceNode (WebAudio has no other way); every other node is reused. */
import type { Camera } from 'three';
type Clip = [start: number, dur: number, loop?: 1];
type Group = 'sfx' | 'crowd' | 'menu' | 'music';
export type Manifest = Record<Group, Record<string, Clip>>;
const BASE = import.meta.env.BASE_URL + 'assets/audio/', RATE = 48000, VOICES = 36;
interface Voice { src: AudioBufferSourceNode | null; gain: GainNode; lp: BiquadFilterNode; pan: PannerNode; end: number; prio: number; x: number; y: number; z: number }
export interface Loop { src: AudioBufferSourceNode; gain: GainNode; stop(sec: number): void }

/** downloads + decodes every sprite; works before the first click because decoding needs no running context */
export class Bank {
  man: Manifest | null = null; buf: Partial<Record<Group, AudioBuffer>> = {}; private jobs = new Map<Group, Promise<void>>(); bytes = 0;
  private dec = new OfflineAudioContext(1, 1, RATE); private opus = !!document.createElement('audio').canPlayType('audio/ogg; codecs=opus'); private manP: Promise<Manifest> | null = null;
  manifest() { return (this.manP ??= fetch(BASE + 'manifest.json').then(r => r.json()).then(m => (this.man = m))); }
  load(g: Group): Promise<void> {
    let j = this.jobs.get(g); if (j) return j;
    const get = async (ext: string) => { const r = await fetch(`${BASE}${g}.${ext}`); if (!r.ok) throw new Error(`audio ${g}.${ext}: ${r.status}`); const a = await r.arrayBuffer(); this.bytes += a.byteLength; return this.dec.decodeAudioData(a); };
    j = Promise.all([this.manifest(), get(this.opus ? 'ogg' : 'm4a').catch(e => (this.opus ? get('m4a') : Promise.reject(e)))]).then(([, b]) => { this.buf[g] = b; }); j.catch(() => this.jobs.delete(g)); this.jobs.set(g, j); return j;
  }
  clip(n: string): [Group, Clip] | null { const m = this.man; if (!m) return null; for (const g of ['sfx', 'crowd', 'music', 'menu'] as const) if (m[g][n]) return [g, m[g][n]]; return null; }
}

export class Mixer {
  master: GainNode; world: GainNode; dull: BiquadFilterNode; sfx: GainNode; crowd: GainNode; music: GainNode; ui: GainNode; private verb: GainNode; private voices: Voice[] = []; private lx = 0; private ly = 0; private lz = 0; private stands: ChannelSplitterNode; private near: ChannelSplitterNode; private hot = new Map<string, number>();
  constructor(readonly ctx: BaseAudioContext, readonly bank: Bank, rng = Math.random) {
    const c = ctx, g = (v: number, to: AudioNode) => { const n = c.createGain(); n.gain.value = v; n.connect(to); return n; };
    // master: gain -> fast limiter with 2.5 dB of headroom above the threshold
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -5; lim.knee.value = 3; lim.ratio.value = 20; lim.attack.value = .001; lim.release.value = .14; const trim = g(.86, c.destination); lim.connect(trim);      // Chrome adds make-up gain; trim takes it back out
    const clip = c.createWaveShaper(); { const n = 1025, k = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x); k[i] = Math.sign(x) * (a < .7 ? a : .7 + .17 * Math.tanh((a - .7) / .17)); } clip.curve = k; clip.oversample = '2x'; } trim.disconnect(); trim.connect(clip); clip.connect(c.destination);
    this.master = g(1, lim); this.dull = c.createBiquadFilter(); this.dull.type = 'lowpass'; this.dull.frequency.value = 20000; this.dull.Q.value = .5; this.dull.connect(this.master);
    this.world = g(1, this.dull); this.sfx = g(1, this.world); this.crowd = g(1, this.world); this.music = g(1, this.dull); this.ui = g(1, this.master);
    // a short stadium slap for the ball and the body sounds (decaying reflections, dark)
    const conv = c.createConvolver(), n = Math.floor(RATE * 1.3), ir = c.createBuffer(2, n, RATE); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let y = 0; for (let k = 0; k < 90; k++) { const t = Math.floor((.018 + 1.2 * rng() ** 1.6) * RATE), a = (rng() < .5 ? -1 : 1) * Math.pow(10, -2.4 * t / RATE); for (let j = 0; j < 220 && t + j < n; j++) d[t + j] += a * Math.exp(-j / 40) * .12; } for (let i = 0; i < n; i++) { y += (d[i] - y) * .28; d[i] = y; } }
    conv.normalize = true; conv.buffer = ir; this.verb = g(.17, conv); conv.connect(this.sfx);
    for (let i = 0; i < VOICES; i++) { const pan = c.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 5; pan.rolloffFactor = 1; pan.maxDistance = 120; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = .3; const gn = c.createGain(); gn.connect(lp); lp.connect(pan); pan.connect(this.sfx); pan.connect(this.verb); this.voices.push({ src: null, gain: gn, lp, pan, end: 0, prio: 0, x: 0, y: 0, z: 0 }); }
    const stand = (z: number, spread: number) => { const s = c.createChannelSplitter(2); for (const i of [0, 1]) { const p = c.createPanner(); p.panningModel = 'equalpower'; p.rolloffFactor = 0; p.positionX.value = i ? spread : -spread; p.positionY.value = 10; p.positionZ.value = i ? z : -z; s.connect(p, i); p.connect(this.crowd); } return s; };
    this.stands = stand(40, 8); this.near = stand(12, 45);
  }
  get now() { return this.ctx.currentTime; }
  listener(cam: Camera) {
    const m = cam.matrixWorld.elements, l = this.ctx.listener, x = this.lx = m[12], y = this.ly = m[13], z = this.lz = m[14];
    if (l.positionX) { l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z; l.forwardX.value = -m[8]; l.forwardY.value = -m[9]; l.forwardZ.value = -m[10]; l.upX.value = m[4]; l.upY.value = m[5]; l.upZ.value = m[6]; }
    else { const o = l as unknown as { setPosition(x: number, y: number, z: number): void; setOrientation(a: number, b: number, c: number, d: number, e: number, f: number): void }; o.setPosition(x, y, z); o.setOrientation(-m[8], -m[9], -m[10], m[4], m[5], m[6]); }
  }
  dist(x: number, y: number, z: number) { return Math.hypot(x - this.lx, y - this.ly, z - this.lz); }
  private source(n: string, rate: number): AudioBufferSourceNode | null {
    const c = this.bank.clip(n); if (!c) return null; const b = this.bank.buf[c[0]]; if (!b) return null; const s = this.ctx.createBufferSource(), k = c[1]; s.buffer = b; s.playbackRate.value = rate; if (k[2]) { s.loop = true; s.loopStart = k[0]; s.loopEnd = k[0] + k[1]; } return s;
  }
  /** positional one-shot. gap = seconds during which the same sound may not repeat (stops machine-gunning) */
  at(n: string, x: number, y: number, z: number, gain = 1, rate = 1, prio = 1, ref = 5, gap = .03): void {
    const t = this.now, d = this.dist(x, y, z); if (gain * Math.min(1, ref / d) < .012 || (this.hot.get(n) ?? -1) > t) return; const s = this.source(n, rate); if (!s) return; this.hot.set(n, t + gap);
    let v: Voice | null = null; for (const q of this.voices) if (!q.src) { v = q; break; } if (!v) { for (const q of this.voices) if (q.prio <= prio && (!v || q.prio < v.prio || (q.prio === v.prio && q.end < v.end))) v = q; if (!v) return; v.src!.onended = null; v.src!.stop(); v.src!.disconnect(); }
    const k = this.bank.clip(n)![1], q = v; q.src = s; q.prio = prio; q.end = t + k[1] / rate; q.pan.refDistance = ref; q.pan.positionX.value = x; q.pan.positionY.value = y; q.pan.positionZ.value = z; q.lp.frequency.value = Math.max(1500, 19000 * Math.exp(-d / 26)); q.gain.gain.value = gain; s.connect(q.gain); s.onended = () => { if (q.src === s) { s.disconnect(); q.src = null; } }; s.start(t, k[0], k[1]);
  }
  /** non-positional one-shot */
  flat(n: string, bus: GainNode, gain = 1, rate = 1, delay = 0): GainNode | null { const s = this.source(n, rate); if (!s) return null; const k = this.bank.clip(n)![1], g = this.ctx.createGain(); g.gain.value = gain; s.connect(g); g.connect(bus); s.onended = () => { s.disconnect(); g.disconnect(); }; s.start(this.now + delay, k[0], k[1]); return g; }
  /** crowd one-shot, heard from the stands */
  stand(n: string, gain = 1, rate = 1, delay = 0): GainNode | null { const s = this.source(n, rate); if (!s) return null; const k = this.bank.clip(n)![1], g = this.ctx.createGain(); g.gain.value = gain; s.connect(g); g.connect(this.stands); s.onended = () => { s.disconnect(); g.disconnect(); }; s.start(this.now + delay, k[0], k[1]); return g; }
  loop(n: string, to: GainNode | 'stands' | 'near', gain = 0, when = this.now): Loop | null {
    const s = this.source(n, 1); if (!s) return null; const g = this.ctx.createGain(); g.gain.value = gain; s.connect(g); g.connect(to === 'stands' ? this.stands : to === 'near' ? this.near : to); s.start(when, s.loopStart); const ctx = this.ctx;
    return { src: s, gain: g, stop(sec) { const t = ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, sec / 4); s.stop(t + sec * 1.4); s.onended = () => { s.disconnect(); g.disconnect(); }; } };
  }
  /** one looping sound that follows the ball */
  carrier() { const c = this.ctx, g = c.createGain(), p = c.createPanner(); g.gain.value = 0; p.panningModel = 'equalpower'; p.refDistance = 7; p.rolloffFactor = .9; g.connect(p); p.connect(this.sfx); let s: AudioBufferSourceNode | null = null, name = ''; const self = this;
    return { get name() { return name; }, set(n: string) { if (n === name) return; name = n; const t = self.now; if (s) { const o = s; g.gain.setTargetAtTime(0, t, .05); o.stop(t + .25); o.onended = () => o.disconnect(); s = null; } if (n) { s = self.source(n, 1); if (s) { s.connect(g); s.start(t, s.loopStart); g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(.9, t, .06); } } }, move(x: number, y: number, z: number, rate: number) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; if (s) s.playbackRate.value = rate; } };
  }
  glide(p: AudioParam, v: number, tau: number) { p.setTargetAtTime(v, this.now, tau); }
}
