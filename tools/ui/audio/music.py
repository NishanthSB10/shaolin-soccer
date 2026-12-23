"""Original score, D minor pentatonic. Dan tranh (zither), solo violin played like an erhu (slides, nasal body), cello, horn, trombone, frame and bass drums
(all CC0 samples) with a synthesised kick and bass underneath. Loops wrap their tails around, so they are seamless."""
from dsp import *
from sfx import taiko, gong, boom, shape, V, P
rng = np.random.default_rng(5); NOTE = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
class Inst:
    def __init__(s, pat, trimth=.02, mono=True):
        s.z = []
        raw = []; import re
        for f in sorted(glob.glob(pat.replace('[', '[[]'))):
            x = trim(load(f, True), trimth); b = os.path.basename(f); nm = re.findall(r'(?:^|_)([A-Ga-g]#?)(-?\d)_', b)[-1]; raw.append((NOTE[nm[0][0].upper()] + ('#' in nm[0]) + 12 * int(nm[1]) + 12, 69 + 12 * np.log2(f0(x) / 440), x, b))
        off = 12 * round(np.median([g - n for n, g, _, _ in raw]) / 12)            # libraries disagree on octave names; trust the majority, keep the measured fine tuning
        for n, g, x, b in raw: e = (g - n + 6) % 12 - 6; s.z.append((n + off + (e if abs(e) < .7 else 0), norm(x), b))
        s.z.sort(key=lambda q: q[0])
    def note(s, m, dur, rr=0, rel=.12):
        z = sorted(s.z, key=lambda q: abs(q[0] - m))[:2]; z = z[rr % len(z)] if abs(z[-1][0] - z[0][0]) < .5 else z[0]; x = pitch(z[1][:int((dur + 1) * SR * 2 ** ((m - z[0]) / 12) + 100)], 2 ** ((m - z[0]) / 12)); return fade(x[:int((dur + rel) * SR)], .002, rel)
tranh = Inst(f'{V}/Chordophones/Zithers/Dan Tranh/Normal/*_f_1.wav'); violin = Inst(f'{VS}/Strings/Solo Violin/Arco Vib/*_f.wav', .1); cspic = Inst(f'{VS}/Strings/Cello Section/spic/*_v2_*.wav'); csus = Inst(f'{VS}/Strings/Cello Section/susvib/*_v3_1.wav', .05); horn = Inst(f'{VS}/Brass/F Horn/sus/*_v3_1.wav', .05); tbn = Inst(f'{VS}/Brass/Tenor Trombone/stac/*_v3_rr*.wav')
HALL = noise_ir(2.4, 2.6, 6000, 1800, 9, .02)
class Loop:
    def __init__(s, bars, bpm, tail=0): s.spb = 60 / bpm; s.n = int(round(bars * 4 * s.spb * SR)); s.d = np.zeros((s.n + int(tail * SR), 2)); s.w = np.zeros_like(s.d); s.wrap = tail == 0
    def add(s, x, beat, g=1, pan=0, send=.25):
        t = int(beat * s.spb * SR); y = x if x.ndim == 2 else x[:, None] * np.array([np.cos(pan * np.pi / 4 + np.pi / 4), np.sin(pan * np.pi / 4 + np.pi / 4)]) * 1.2
        i = t + np.arange(len(y));
        if s.wrap: i %= s.n
        else: k = (i < len(s.d)) & (i >= 0); i, y = i[k], y[k]
        np.add.at(s.d, i, y * g); np.add.at(s.w, i, y * g * send)
    def out(s): w = np.stack([np.fft.irfft(np.fft.rfft(s.w[:, c]) * np.fft.rfft(HALL[:, c], len(s.w)), len(s.w)) for c in (0, 1)], 1) if s.wrap else np.stack([fftconvolve(s.w[:, c], HALL[:, c])[:len(s.w)] for c in (0, 1)], 1); return hp(np.vstack([s.d + w * 1.6] * 2), 32)[len(s.d):] if s.wrap else hp(s.d + w * 1.6, 32)
def erhu(tune, spb, tr=0):
    """legato line: one violin sample per note, sliding in from the previous pitch, through a small nasal body"""
    T = sum(d for _, d in tune) * spb; y = np.zeros(int((T + 1) * SR)); t = 0; prev = None
    for m, d in tune:
        L = d * spb
        if m is not None:
            m += tr; z = min(violin.z, key=lambda q: abs(q[0] - m)); n = int((L + .09) * SR); k = 2 ** ((m - z[0]) / 12); sl = env(n, [(0, 2 ** (np.clip((prev or m - 1) - m, -3, 3) / 12)), (.075, 1)]); x = warp(z[1][int((.09 if prev else 0) * SR):], k * sl)[:n]; a = env(len(x), [(0, 0), (.05 if prev else .09, 1), (max(.1, L - .02), .85), (len(x) / SR, 0)]); y[int(t * SR):int(t * SR) + len(x)] += x * a; prev = m
        else: prev = None
        t += L
    y = hp(y, 260); return norm(lp(y + .9 * bp(y, 850, 1300, 1) + .6 * bp(y, 2300, 3100, 1), 6500, 1))
CH = {'Dm': (38, [50, 57, 62, 65]), 'Bb': (34, [46, 53, 58, 62]), 'C': (36, [48, 55, 60, 64]), 'F': (41, [48, 53, 57, 60]), 'Gm': (43, [50, 55, 58, 62]), 'Am': (45, [48, 52, 57, 60])}
def kick(): t = np.arange(int(.34 * SR)) / SR; return sat(np.sin(2 * np.pi * (48 * t + 34 / 26 * (1 - np.exp(-26 * t)))) * np.exp(-t * 9), 2.2) + .25 * hp(np.exp(-t * 260) * np.sin(2 * np.pi * 1900 * t), 300)
def bass(m, dur): n = int(dur * SR); t = np.arange(n) / SR; f = hz(m); x = sum(np.sin(2 * np.pi * f * h * t) / h ** .8 for h in range(1, 16)); y = lp(x, 620, 1) * .8 + np.sin(2 * np.pi * f * t) * .25; return fade(sat(norm(y), 1.5) * np.exp(-t * 1.4 / max(dur, .2)), .004, .05)
ID = f'{V}/Idiophones/Struck Idiophones'; one = lambda f, d: fade(norm(cut(trim(load(f)), 0, d)), .001, d * .4)
snare = lambda: one(f'{V}/Membranophones/Struck Membranophones/Snare Drum, Modern 1/Snare2_HitSN_v7_rr1_Mid.wav', .3); clap = lambda: one(f'{ID}/Claps/Clap_rr2.wav', .25); hat = lambda i: lp(one(f'{ID}/Hi-Hat Cymbal/HiHat_Close_rr{1 + i % 2}_Mid.wav', .09), 8000, 1); rim = lambda i: one(f'{V}/Membranophones/Struck Membranophones/Tom 1/TomH_rimS_v4_rr{1 + i % 2}_Mid.wav', .3)
def master(x, d, ceil=.8): x = x * (db(d) / np.sqrt((x ** 2).mean())); return limit(sat(x * .55, 1.0) / .55 if np.abs(x).max() > .9 else x, ceil)
def menu():
    L = Loop(16, 76); prog = 'Dm Dm F C Bb C Gm Dm Dm Bb F C Bb Gm Dm Dm'.split(); arp = [0, 2, 1, 3, 2, 3, 1, 2]
    for b, c in enumerate(prog):
        r, ch = CH[c]; L.add(shape(csus.note(r, 4 * L.spb + .5, 0, .6), (0, 0), (.7, 1), (4 * L.spb + .6, .5), (4 * L.spb + 1.1, 0)), b * 4, .34, -.2, .35); L.add(shape(csus.note(ch[1], 4 * L.spb + .5, 0, .6), (0, 0), (.9, 1), (4 * L.spb + 1.1, 0)), b * 4, .2, .35, .4)
        for i, k in enumerate(arp):
            if b % 4 == 3 and i > 5: continue
            L.add(tranh.note(ch[k] + 12, 1.6, i, .8) * rng.uniform(.75, 1), b * 4 + i * .5 + rng.normal(0, .008), .27 if i % 4 else .36, .3 * np.sin(i), .5)
        if b % 2 == 0: L.add(taiko(.9, .5, 1.7, 5, 1), b * 4, .5, 0, .3); L.add(taiko(1.1, .4, 1.2, 5, 2), b * 4 + 2.5, .22, .1, .3)
        else: L.add(taiko(1.0, .4, 1.4, 5, 2), b * 4 + 3, .26, -.1, .3); L.add(taiko(1.2, .4, 1.1, 5, 1), b * 4 + 3.5, .3, .1, .3)
    L.add(gong('f', 1, 8), 0, .3, .1, .3); L.add(gong('p', 1, 7), 32, .5, -.2, .3)
    mel = [(69, 3), (72, 1), (74, 4), (72, 1), (69, 1), (67, 2), (69, 4), (65, 3), (67, 1), (69, 2), (72, 2), (67, 3.5), (None, .5), (None, 4), (74, 2), (77, 2), (79, 1), (77, 1), (74, 2), (72, 3), (69, 1), (74, 3.5), (None, .5), (69, 2), (67, 1), (65, 1), (67, 2), (69, 2), (62, 4), (None, 4)]
    L.add(erhu(mel, L.spb), 0, .5, .08, .55); hn = [(None, 32), (62, 4), (65, 4), (60, 4), (64, 4), (62, 4), (58, 4), (57, 4), (None, 4)]; t = 0
    for m, d in hn:
        if m: L.add(shape(horn.note(m, d * L.spb, 0, .5), (0, 0), (.5, 1), (d * L.spb + .5, 0)), t, .2, .3, .5)
        t += d
    save('m_menu', master(L.out(), -19))
PROG = 'Dm Dm Bb C Dm Dm F C Bb C Dm F Bb C Dm Dm'.split()
def match():
    A, B, C = Loop(16, 126), Loop(16, 126), Loop(16, 126); sp = A.spb
    for b, c in enumerate(PROG):
        r, ch = CH[c]; o = b * 4; fill = b % 4 == 3
        # base: drums of the hall, a muted zither figure
        for t, g, k in [(0, .8, .9), (1.5, .45, 1.05), (2, .6, .95), (3, .4, 1.1), (3.5, .5, 1.1)] + ([(2.5, .5, 1.2), (3.25, .45, 1.25), (3.75, .55, 1.25)] if fill else []): A.add(taiko(k, .7, 1.1, 6, 1 + (int(t * 4) % 2)), o + t, g * .55, .12 * np.sin(t * 9), .16)
        for i in range(8): A.add(rim(i), o + i * .5, .18 if i % 2 else .28, -.35, .12)
        for i, k in enumerate([0, 2, 3, 2, 1, 2, 3, 1]): A.add(tranh.note(ch[k] + 12, .5, i, .25), o + i * .5, .5 if i in (0, 3, 6) else .34, .35, .28)
        A.add(shape(csus.note(r, 4 * sp, 0, .3), (0, 0), (.25, 1), (4 * sp + .3, 0)), o, .22, -.25, .25)
        # drive: kick, snare, hat, bass, cello spiccato
        for t in (0, 1, 2, 3) if b % 8 != 7 else (0, 1, 2, 2.5, 3, 3.5): B.add(kick(), o + t, .42, 0, .02)
        for t in (1, 3): B.add(snare(), o + t, .62, .05, .15); B.add(clap(), o + t + .01, .38, -.1, .2)
        for i in range(16): B.add(hat(i), o + i * .25, [.34, .13, .26, .16][i % 4], .3, .03)
        for i in range(8): B.add(bass(r + (12 if i in (3, 7) else 0), sp * .46), o + i * .5, .2 if i else .12, 0, 0)
        for i in range(16): B.add(cspic.note(ch[[0, 0, 1, 0, 2, 0, 1, 0][i % 8]], .16, i, .1), o + i * .25, .62 if i % 4 == 0 else .4, -.3, .14)
        # peak: horns, trombone stabs, big drums
        for m in ch[1:3]: C.add(shape(horn.note(m + 12 if m < 55 else m, 4 * sp, 0, .25), (0, 0), (.15, 1), (4 * sp + .25, .2)), o, .2, .3, .35)
        for t in (0, 1.5, 3): [C.add(tbn.note(m, .3, b, .12), o + t, .28, -.25, .25) for m in (ch[0], ch[1])]
        C.add(taiko(.8, 1, 1.5, 7, 1), o, .6, 0, .25)
        if fill: [C.add(taiko(1.1 + i * .06, 1, .9, 7, 1 + i % 2), o + 2 + i * .25, .32 + i * .05, -.4 + i * .1, .2) for i in range(8)]
    up = [(74, .75), (72, .25), (69, 1), (72, 1), (74, 1), (77, 1.5), (74, .5), (72, 2), (69, .75), (72, .25), (74, 1), (72, 1), (69, 1), (67, 3), (None, 1)]; mel = up + up[:-2] + [(69, 3), (None, 1)] + [(77, 1), (79, 1), (81, 2), (79, 1), (77, 1), (74, 2), (72, .5), (74, .5), (77, 1), (74, 1), (72, 1), (69, 4), (74, .75), (72, .25), (69, 1), (67, 1), (69, 1), (72, 1.5), (69, .5), (67, 2), (65, 1), (67, 1), (69, 1), (72, 1), (74, 3), (None, 1)]
    C.add(erhu(mel, sp), 0, .55, .05, .4)
    a, b, c = A.out(), B.out(), C.out(); k = db(-19.5) / np.sqrt(((a + b + c) ** 2).mean()) ; tot = np.abs((a + b + c) * k).max(); k = min(k, .82 / tot * 1.25)
    for n, x in (('m_base', a), ('m_drive', b), ('m_peak', c)): save(n, limit(x * k, .8))
    save('_match_all', (a + b + c) * k)
def stings():
    g = Loop(3, 126, 2.5); s = g.spb
    for t, a, k in [(0, 1, .85), (.5, .7, 1), (.75, .7, 1.1), (1, 1, .85), (2, 1, .8)]: g.add(taiko(k, 1, 1.6, 7, 1 + int(t * 4) % 2), t, a * .8, 0, .25); g.add(kick(), t, .5, 0, 0)
    for t, ns, d in [(0, (50, 57, 62), .4), (.5, (50, 57, 62), .2), (1, (53, 60, 65), .8), (2, (50, 57, 62, 69), 5)]:
        for m in ns: g.add(tbn.note(m, min(d, .45), 1, .2), t, .32, -.3, .3); g.add(shape(horn.note(m if m > 52 else m + 12, d * s, 0, .4), (0, 0), (.04, 1), (d * s + .4, 0)), t, .3, .3, .4)
    g.add(gong('fff', 1, 6), 2, .6, 0, .2); g.add(erhu([(74, .5), (77, .25), (79, .25), (81, 1), (86, 4)], s), 0, .42, .1, .5); [g.add(tranh.note(m, .9, 0, .5), 2 + i * .125, .24, .4, .4) for i, m in enumerate([62, 65, 67, 69, 72, 74, 77, 79, 81, 84, 86])]; save('st_goal', fade(master(g.out(), -17), .001, 1.2))
    w = Loop(4, 100, 3); s = w.spb
    for b, c in enumerate(['Bb', 'C', 'Dm', 'Dm']):
        r, ch = CH[c]; [w.add(shape(horn.note(m + (12 if m < 52 else 0), 4 * s, 0, .6), (0, 0), (.1, 1), (4 * s + .6, 0)), b * 4, .27, .3, .4) for m in ch]; w.add(shape(csus.note(r, 4 * s, 0, .8), (0, 0), (.2, 1), (4 * s + .8, 0)), b * 4, .3, -.3, .3); [w.add(taiko(k, 1, 1.5, 7, 1), b * 4 + t, .6, 0, .25) for t, k in ((0, .85), (1.5, 1.05), (2, .95), (3, 1.1), (3.5, 1.15)) if b < 3 or t == 0]
        if b < 3: [w.add(tranh.note(ch[[0, 1, 2, 3, 2, 3, 2, 1][i]] + 12, .7, i, .4), b * 4 + i * .5, .24, .4, .35) for i in range(8)]
    w.add(erhu([(70, 1), (74, 1), (77, 2), (76, 1), (79, 1), (84, 2), (81, 1.5), (79, .5), (81, 1), (84, 1), (86, 3.5), (None, .5)], s), 0, .5, 0, .5); w.add(gong('fff', 1, 7), 8, .5, 0, .2); save('st_win', fade(master(w.out(), -18), .001, 2))
    d = Loop(3, 72, 3); s = d.spb
    for b, c in enumerate(['Gm', 'Bb', 'Dm']): r, ch = CH[c]; [d.add(shape(csus.note(m, 4 * s, 0, .8), (0, 0), (.5, 1), (4 * s + .8, 0)), b * 4, .25, -.2, .45) for m in (r, ch[1], ch[2])]; d.add(taiko(.85, .4, 1.8, 5, 1), b * 4, .6, 0, .3); [d.add(tranh.note(ch[3 - i] + 12, 1.4, i, .7), b * 4 + i, .26, .3, .5) for i in range(4)]
    d.add(erhu([(74, 1.5), (70, .5), (67, 2), (65, 1.5), (67, .5), (70, 1), (65, 1), (62, 3.5), (None, .5)], s), 0, .5, 0, .6); d.add(gong('mf', 1, 7), 8, .4, 0, .2); save('st_lose', fade(master(d.out(), -20), .001, 2))
if __name__ == '__main__':
    for n, i in (('tranh', tranh), ('violin', violin), ('cspic', cspic), ('csus', csus), ('horn', horn), ('tbn', tbn)): print(n, ' '.join(f'{b.split(".")[0].split("_")[-3 if n != "tranh" else 0]}={m:.1f}' for m, _, b in i.z)[:600])
    menu(); print('menu'); match(); print('match'); stings(); print('stings'); print('\n'.join(sorted(used)))
