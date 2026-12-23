"""Shared offline DSP. Everything is 48 kHz float64; mono = (n,), stereo = (n, 2). SRC points at the folder with the sample libraries (see ../../../client/public/assets/audio/CREDITS.md)."""
import os, glob, functools, numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, sosfiltfilt, lfilter, fftconvolve, resample_poly
from scipy.ndimage import gaussian_filter1d
SR = 48000; SRC = os.environ.get('AUDIO_SRC', '/tmp/ssui/src'); OUT = os.environ.get('AUDIO_OUT', '/tmp/ssui/wav'); os.makedirs(OUT, exist_ok=True)
META = f'{SRC}/Meta-open-sound/corpora/oculus-audio-pack/ogg'; V = f'{SRC}/VCSL'; VS = f'{SRC}/VSCO-2-CE'; LAV = f'{SRC}/free-sfx-library/sounds/lavender-cc0-sounds'; ESC = f'{SRC}/ESC-50/audio'
db = lambda d: 10 ** (d / 20)
used = set()
@functools.lru_cache(400)
def _load(path):
    x, r = sf.read(path, always_2d=True); used.add(path)
    if r != SR: from math import gcd; g = gcd(r, SR); x = resample_poly(x, SR // g, r // g, axis=0)
    return x
def load(path, mono=True):
    f = path if os.path.exists(path) else sorted(glob.glob(glob.escape(path).replace('[*]', '*')))[0]; x = _load(f); return x.mean(1) if mono else (x if x.shape[1] == 2 else np.repeat(x, 2, 1))
def meta(n, i=1, mono=True): return load(sorted(glob.glob(f'{META}/{n}_*{i:02d}.ogg'))[0], mono)
def norm(x, pk=.9): return x * (pk / (np.abs(x).max() + 1e-9))
def trim(x, th=.01, pre=.002):
    a = np.abs(x if x.ndim == 1 else x.max(1)); i = np.argmax(a > a.max() * th); return x[max(0, i - int(pre * SR)):]
def cut(x, t0, t1): return x[int(t0 * SR):int(t1 * SR)]
def fade(x, a=.002, b=.03):
    x = x.copy(); n, m = max(1, int(a * SR)), max(1, int(b * SR)); w = np.linspace(0, 1, min(n, len(x))); v = .5 + .5 * np.cos(np.linspace(0, np.pi, min(m, len(x))))
    if x.ndim == 2: w, v = w[:, None], v[:, None]
    x[:len(w)] *= w; x[len(x) - len(v):] *= v; return x
def filt(x, kind, f, order=2, zero=False):
    s = butter(order, f, kind, fs=SR, output='sos'); return (sosfiltfilt if zero else sosfilt)(s, x, axis=0)
lp = lambda x, f, o=2: filt(x, 'low', f, o); hp = lambda x, f, o=2: filt(x, 'high', f, o); bp = lambda x, a, b, o=2: filt(x, 'band', [a, b], o)
def pitch(x, k):
    """resample by a constant ratio: k > 1 = higher and shorter"""
    n = int(len(x) / k); t = np.arange(n) * k; i = np.minimum(t.astype(int), len(x) - 2); f = t - i; y = lp(x, min(20000, 20000 / k)) if k > 1.02 else x
    return y[i] * (1 - f) + y[i + 1] * f if x.ndim == 1 else y[i] * (1 - f)[:, None] + y[i + 1] * f[:, None]
def warp(x, rate):
    """read x with a varying speed (array of ratios, one per output sample)"""
    t = np.cumsum(rate); t = t[t < len(x) - 2]; i = t.astype(int); f = t - i; return x[i] * (1 - f) + x[i + 1] * f
def env(n, pts):
    """piecewise-linear envelope from (seconds, value) points"""
    return np.interp(np.arange(n) / SR, [p[0] for p in pts], [p[1] for p in pts])
def mix(dur, *layers):
    """layers: (signal, start seconds, gain[, pan -1..1])"""
    st = any(l[0].ndim == 2 or len(l) > 3 for l in layers); y = np.zeros((int(dur * SR), 2) if st else int(dur * SR))
    for l in layers:
        x, t, g = l[0], int(l[1] * SR), l[2]
        if st and x.ndim == 1: p = (l[3] if len(l) > 3 else 0) * np.pi / 4 + np.pi / 4; x = x[:, None] * np.array([np.cos(p), np.sin(p)]) * 1.2
        m = min(len(x), len(y) - t)
        if m > 0: y[t:t + m] += x[:m] * g
    return y
def noise_ir(rt, dur, lp0, lp1, seed, pre=.0):
    """stereo reverb tail; high frequencies die first"""
    r = np.random.default_rng(seed); n = int(dur * SR); t = np.arange(n) / SR; e = 10 ** (-3 * t / rt); y = r.standard_normal((n, 2)) * e[:, None]; a, b = lp(y, lp0), lp(y, lp1); k = np.clip(t / dur * 2, 0, 1)[:, None]; y = a * (1 - k) + b * k; y = hp(y, 120); y /= np.sqrt((y ** 2).sum(0)); return np.vstack([np.zeros((int(pre * SR), 2)), y])
def reverb(x, ir, wet, circular=False):
    s = x if x.ndim == 2 else np.repeat(x[:, None], 2, 1)
    if circular: n = len(s); w = np.stack([np.fft.irfft(np.fft.rfft(s[:, c]) * np.fft.rfft(np.resize(ir[:, c], len(ir)) if len(ir) == n else np.pad(ir[:n, c], (0, max(0, n - len(ir)))), n), n) for c in (0, 1)], 1); return s * (1 - wet * .5) + w * wet
    w = np.stack([fftconvolve(s[:, c], ir[:, c]) for c in (0, 1)], 1); s = np.pad(s, ((0, len(w) - len(s)), (0, 0))); return s * (1 - wet * .5) + w * wet
def sat(x, d=1.5): return np.tanh(x * d) / np.tanh(d)
def limit(x, ceil=.89, look=.003, rel=.08):
    """look-ahead peak limiter"""
    a = np.abs(x).max(1) if x.ndim == 2 else np.abs(x); n = int(look * SR); from scipy.ndimage import maximum_filter1d
    p = maximum_filter1d(a, 2 * n + 1); g = np.minimum(1, ceil / np.maximum(p, 1e-9)); k = np.exp(-1 / (rel * SR)); y = np.empty_like(g); c = 1.0
    if g.min() >= 1: return x
    for i, v in enumerate(g): c = v if v < c else c * k + v * (1 - k); y[i] = c
    y = np.minimum(gaussian_filter1d(y, n / 3), g + 1e-3) if n > 3 else y; y = np.minimum(y, ceil / np.maximum(a, 1e-9)); return x * (y[:, None] if x.ndim == 2 else y)
def save(name, x): sf.write(f'{OUT}/{name}.wav', x, SR, subtype='FLOAT'); return x
def f0(x, lo=50, hi=1500):
    m = x[int(.15 * SR):int(.6 * SR)] if len(x) > .7 * SR else x[int(.03 * SR):]; m = lp(m, 3000) * np.hanning(len(m)); n = 2 ** int(np.ceil(np.log2(len(m) * 2))); a = np.fft.irfft(np.abs(np.fft.rfft(m, n)) ** 2); L0, L1 = int(SR / hi), min(int(SR / lo), len(m) // 2); s = a[L0:L1]; pk = [i for i in range(1, len(s) - 1) if s[i] > s[i - 1] and s[i] >= s[i + 1] and s[i] > .85 * s.max()]; i = (pk[0] if pk else int(np.argmax(s))); y0, y1, y2 = s[max(i - 1, 0)], s[i], s[min(i + 1, len(s) - 1)]; d = .5 * (y0 - y2) / (y0 - 2 * y1 + y2 + 1e-12); return SR / (L0 + i + d)
