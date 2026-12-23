"""Crowd from voices, never from noise. Hundreds of synthetic singers and shouters (glottal pulse -> vocal-tract formants) plus real CC0 recordings of a
packed room and two cheering audiences. Loops are written into a circular buffer, so there is no seam to click."""
from dsp import *
rng = np.random.default_rng(11)
VOW = {'a': (820, 1350, 2750, 3700), 'o': (520, 900, 2600, 3500), 'u': (350, 780, 2450, 3400), 'e': (520, 1850, 2600, 3600), 'i': (310, 2200, 3000, 3700), 'O': (640, 980, 2600, 3500), 'm': (260, 1000, 2200, 3000)}
def glottal(f0_, tilt):
    """derivative of the glottal flow with an abrupt closure (rich harmonics), then a spectral tilt: low = shouted, high = soft"""
    ph = np.cumsum(f0_ / SR) % 1; q = ph / .66; d = np.where(q < 1, 2 * q - 3 * q * q, 0); return lfilter([1 - tilt], [1, -tilt], d)
def tract(x, vow, k=1.0, open_=1.0):
    y = np.zeros_like(x)
    for f, bw, g in zip(vow, (90, 110, 170, 260), (1, .95 * open_, .75 * open_, .5 * open_)):
        f = f * k; r = np.exp(-np.pi * bw / SR); w = 2 * np.pi * f / SR; y += g * lfilter([(1 - r) * np.sqrt(1 - 2 * r * np.cos(2 * w) + r * r)], [1, -2 * r * np.cos(w), r * r], x)
    return y
def singer(f, vow0, vow1=None, glide=.3, fem=False, rough=0.0, vib=.012, tilt=.9):
    """f = fundamental per sample (Hz)"""
    n = len(f); t = np.arange(n) / SR; j = gaussian_filter1d(rng.standard_normal(n // 240 + 3), 3); j = np.interp(t, np.arange(len(j)) * 240 / SR, j / (np.abs(j).max() + 1e-9)); f = f * (1 + .018 * j + vib * np.sin(2 * np.pi * (rng.uniform(4.6, 6.4) * t + rng.random())))
    x = glottal(f, tilt)
    if rough: x = x * (1 + rough * np.sign(np.sin(np.cumsum(f / 2 / SR) * 2 * np.pi)))          # shouting: every second pulse differs
    k = (1.14 if fem else 1.0) * rng.uniform(.94, 1.07); a = tract(x, VOW[vow0], k)
    if vow1: b = tract(x, VOW[vow1], k); w = np.clip(t / glide, 0, 1); a = a * (1 - w) + b * w
    return norm(a, 1)
def put(buf, x, t, g, pan):
    """add into a circular (loop) buffer"""
    n = len(buf); i = (int(t * SR) + np.arange(len(x))) % n; p = pan * np.pi / 4 + np.pi / 4; np.add.at(buf[:, 0], i, x * g * np.cos(p)); np.add.at(buf[:, 1], i, x * g * np.sin(p))
BOWL = noise_ir(1.9, 2.2, 5200, 1500, 5, .03)
def crowdify(dry, copies=5, circular=False, wet=.62, spread=.22):
    """one block of voices -> a stand: detuned, delayed, panned copies + the bowl's reverb"""
    n = len(dry); y = dry.copy()
    for i in range(copies):
        k = 2 ** (rng.uniform(-1.6, 1.6) / 12) if not circular else 1; c = pitch(dry, k) if k != 1 else dry; c = c[:, ::-1] if i % 2 else c; d = int(rng.uniform(.02, spread) * SR); g = .75
        if circular: y += np.roll(c, int(rng.uniform(0, n)), 0) * g
        else: m = min(n - d, len(c)); y[d:d + m] += c[:m] * g
    y = reverb(y, BOWL, wet, circular); return lp(hp(np.vstack([y, y]), 110), 5600, 3)[n:] if circular else lp(hp(y, 110), 5600, 3)      # loops: filter two rounds, keep the settled one
def shout(dur, lo, hi, vow, vow1=None, shape='cheer', fem=False):
    n = int(dur * SR); t = np.arange(n) / SR; f = rng.uniform(lo, hi)
    c = {'cheer': [(0, .8), (.16, 1.08), (dur * .45, 1.0), (dur * .8, .93), (dur, .74)], 'ooh': [(0, .86), (.25, 1.12), (dur * .5, .95), (dur, .62)], 'groan': [(0, 1.05), (.2, 1.0), (dur * .6, .8), (dur, .6)], 'hey': [(0, .85), (.05, 1.1), (dur, .8)]}[shape]
    x = singer(f * env(n, c), vow, vow1, .22, fem, rough=.28 if shape in ('cheer', 'hey') else .06, vib=.008, tilt=.42 if shape in ('cheer', 'hey') else .8); a = rng.uniform(.03, .11); return x * env(n, [(0, 0), (a, 1), (dur * .55, .86), (dur, 0)]) ** 1.2
def many(total, count, onset, dur, lo, hi, vows, shape, circular=False):
    b = np.zeros((int(total * SR), 2))
    for i in range(count):
        fem = rng.random() < .33; d = rng.uniform(*dur); v = vows[rng.integers(len(vows))]; x = shout(d, lo * (1.62 if fem else 1), hi * (1.62 if fem else 1), v[0], v[1] if len(v) > 1 else None, shape, fem); t = onset()
        if circular: put(b, x, t, rng.uniform(.35, 1) ** 1.5, rng.uniform(-1, 1))
        else: b += mix(total, (x, t, rng.uniform(.35, 1) ** 1.5, rng.uniform(-1, 1)))
    return b / np.sqrt(count)
def rms(x, d): return x * (db(d) / np.sqrt((x ** 2).mean() + 1e-12))
def build():
    # --- bed: a packed ground talking (real voices, slowed a touch, stacked so no single word or plate stands out) + far synthetic calls
    L = 22.0; n = int(L * SR); src = meta('CRWDConv_Restaurant_LOOP', 1, False); a = np.abs(src).max(1); e = gaussian_filter1d(a, SR * .02); src = src * np.minimum(1, (np.median(e) * 2.0) / np.maximum(e, 1e-6))[:, None]      # flatten clinks
    b = np.zeros((n, 2))
    for i, k in enumerate([.93, .8, .86, .74, .97, .82, .89, .78]):
        s = pitch(np.roll(src, int(i * 5.3 * SR), 0), k)[:n + SR]; s = s if i % 2 else s[:, ::-1]; w = np.linspace(0, 1, SR)[:, None]; m = s[:n].copy(); m[:SR] = m[:SR] * np.sqrt(w) + s[n:n + SR] * np.sqrt(1 - w); b += np.roll(m, int(rng.uniform(0, n)), 0)
    b = lp(hp(np.vstack([b, b, b]), 130), 2600, 2)[n:2 * n]
    calls = many(L, 46, lambda: rng.uniform(0, L), (.35, 1.1), 150, 250, ['a', 'e', 'Oe', 'ea', 'Oa'], 'hey', True); bed = rms(b, -20) + rms(crowdify(calls, 3, True), -31); save('bed', rms(np.vstack([bed]), -23)); print('bed')
    # --- swell: the same ground on its feet; crossfaded in with excitement
    L = 16.0; s = many(L, 210, lambda: rng.uniform(0, L), (.9, 2.6), 165, 290, ['a', 'O', 'ea', 'Oa', 'oa', 'e'], 'cheer', True); s = crowdify(s, 5, True); save('swell', rms(s, -20)); print('swell')
    # --- one-shots
    real = [norm(load(f'{ESC}/5-221567-A-22.wav')), norm(load(f'{ESC}/5-221568-A-22.wav'))]
    for j in (0, 1):
        D = 6.4; dry = many(D, 170, lambda: min(3.2, rng.exponential(.5) + (.0 if rng.random() < .6 else rng.uniform(.6, 2.6))), (1.0, 2.9), 175, 330, ['ea', 'a', 'a', 'Oa', 'e'], 'cheer'); y = crowdify(dry, 6)[:int((D + 1.4) * SR)]
        r = lp(hp(np.concatenate([real[j], real[1 - j][:int(1.5 * SR)][::-1] * 0]), 150), 4200, 2); r = reverb(r, BOWL, .7)[:len(y)]; r = np.pad(r, ((0, len(y) - len(r)), (0, 0))); y = rms(y, -17.5) + rms(r, -20.5) * env(len(y), [(0, .3), (.4, 1), (4, .8), (5, 0)])[:, None]; save(f'cheer{j}', fade(y, .01, 1.6)); print('cheer', j)
    for j in (0, 1):
        dry = many(2.6, 130, lambda: abs(rng.normal(.06, .09)), (.9, 1.9), 170, 290, ['u', 'ou', 'u', 'o'], 'ooh'); save(f'ooh{j}', fade(rms(crowdify(dry, 6)[:int(3.6 * SR)], -18), .01, 1.2))
    dry = many(3.0, 130, lambda: abs(rng.normal(.1, .14)), (1.2, 2.3), 130, 215, ['O', 'aO', 'O', 'o'], 'groan'); save('groan', fade(rms(crowdify(dry, 6)[:int(4.0 * SR)], -18), .02, 1.4)); print('ooh groan')
    # --- chants: original tunes, D minor pentatonic; a loose terrace choir an octave apart, drum and clap
    midi = lambda m: 440 * 2 ** ((m - 69) / 12); drum = norm(cut(trim(load(f'{VS}/Percussion/BDrumNewhit_v6_rr1_Sum.wav')), 0, 1.0)); clap = [norm(cut(trim(load(f)), 0, .25)) for f in sorted(glob.glob(f'{V}/Idiophones/Struck Idiophones/Claps/*.wav'))]
    def choir(tune, spb, vow, singers=44):
        T = sum(d for _, d in tune) * spb; b = np.zeros((int((T + 1.2) * SR), 2))
        for i in range(singers):
            fem = rng.random() < .3; oc = 0 if fem else -12; late = rng.normal(0, .035); det = rng.normal(0, .16); t = 0; g = rng.uniform(.4, 1); pan = rng.uniform(-1, 1); fs = []; am = []; prev = None
            for m, d in tune:
                k = int(d * spb * SR)
                if m is None: fs.append(np.full(k, midi(60 + oc))); am.append(np.zeros(k)); prev = None; continue
                f = midi(m + oc + det); sc = env(k, [(0, .93 if prev is None else prev / f), (.07, 1.0)]); fs.append(f * sc); am.append(env(k, [(0, 0), (.05, 1), (k / SR * .8, .8), (k / SR, .12)])); prev = f
            x = singer(np.concatenate(fs), vow, None, .2, fem, rough=.14, vib=.01, tilt=.62) * np.concatenate(am); b += mix(len(b) / SR, (x, max(0, .1 + late), g, pan))
        return b / np.sqrt(singers), T
    def terrace(tune, spb, vow, hits, claps):
        dry, T = choir(tune, spb, vow); d = np.zeros((len(dry), 2))
        for t in hits: d += mix(len(d) / SR, (drum, .1 + t * spb, 1.0, -.2))
        for t in claps:
            for _ in range(9): d += mix(len(d) / SR, (clap[rng.integers(len(clap))], max(0, .1 + t * spb + rng.normal(0, .014)), .25, rng.uniform(-1, 1)))
        return rms(crowdify(dry, 4, wet=.55, spread=.09), -19) , reverb(lp(d, 4500), BOWL, .5)
    D4, F4, G4, A4, C5 = 62, 65, 67, 69, 72
    t1 = [(D4, 1), (F4, 1), (G4, 1.5), (A4, .5), (G4, 1), (F4, 1), (D4, 2)]; t2 = [(D4, 1), (F4, 1), (G4, 1.5), (A4, .5), (C5, 1), (A4, 1), (G4, 2)]; tune = (t1 + t2) * 2; v, d = terrace(tune, 60 / 104, 'o', [i for i in range(0, 32, 2)], [i for i in range(1, 32, 2)]); n = min(len(v), len(d)); save('chant0', fade(rms(v[:n] + d[:n] * .16, -20), .05, 1.2)); print('chant0')
    hey = [(A4, .5), (None, .5), (A4, .5), (None, .5), (G4, .5), (A4, .5), (D4, .75), (None, .25)]; tune = hey * 4; v, d = terrace(tune, 60 / 116, 'e', [i * 4 + k for i in range(4) for k in (0, 1, 2, 2.5, 3)], [i * 4 + k + .5 for i in range(4) for k in (0, 1)]); n = min(len(v), len(d)); save('chant1', fade(rms(v[:n] + d[:n] * .2, -20), .05, 1.2)); print('chant1')
if __name__ == '__main__': build(); print('\n'.join(sorted(used)))
