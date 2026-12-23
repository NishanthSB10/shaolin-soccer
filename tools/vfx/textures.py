"""Procedural VFX textures (own work) -> client/public/assets/vfx/*.avif. Channel-packed, no alpha. Usage: textures.py [noise sprites decals palm ball flip]"""
import numpy as np, cv2, sys, os, json
from PIL import Image
from scipy.ndimage import gaussian_filter as gf, distance_transform_edt as edt
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../client/public/assets/vfx'); os.makedirs(OUT, exist_ok=True)
def save(n, a, q=82):
    p = f'{OUT}/{n}.avif'; Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('u1')).save(p, quality=q, subsampling='4:4:4', speed=4); print(n, a.shape, os.path.getsize(p) // 1024, 'KB')
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def fnoise(n, f0, slope=1.6, seed=0, f1=None):          # tileable spectral noise 0..1 (rank-normalised)
    r = np.random.default_rng(seed); G = np.fft.rfft2(r.standard_normal((n, n))); fy = np.fft.fftfreq(n)[:, None] * n; fx = np.fft.rfftfreq(n)[None] * n; k = np.hypot(fx, fy); k[0, 0] = 1
    a = np.where(k < f0, (k / f0) ** 2, (k / f0) ** -slope); a = a * (k < (f1 or n)); a[0, 0] = 0; x = np.fft.irfft2(G * a, (n, n)); x = (x - x.mean()) / x.std(); return np.clip(x * .19 + .5, 0, 1)
def worley(n, c, seed):
    r = np.random.default_rng(seed); g = r.random((c, c, 2)); y, x = np.mgrid[0:n, 0:n] / n * c; F = np.full((2, n, n), 9.)
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            cy, cx = np.floor(y).astype(int) + dy, np.floor(x).astype(int) + dx; p = g[cy % c, cx % c]; d = np.hypot(cx + p[..., 0] - x, cy + p[..., 1] - y); F[1] = np.minimum(F[1], np.maximum(F[0], d)); F[0] = np.minimum(F[0], d)
    return F
def noise():
    n = 512; a = fnoise(n, 3, 1.75, 1); w = worley(n, 9, 2); w2 = worley(n, 20, 3); cell = np.clip((w[1] - w[0]) * .75 + (w2[1] - w2[0]) * .25, 0, 1)
    f = fnoise(n, 5, 1.5, 7); ridge = 1 - np.abs(f * 2 - 1) * 2.2; save('noise', np.stack([a, cell, np.clip(ridge, 0, 1)], -1), 88)
def sprites():
    S, C = 256, 4; O = np.zeros((S * C, S * C, 3)); y, x = np.mgrid[0:S, 0:S]; x = (x + .5) / S * 2 - 1; y = 1 - (y + .5) / S * 2; r = np.hypot(x, y); th = np.arctan2(y, x); edge = ss(1, .82, np.maximum(abs(x), abs(y))); rnd = np.random.default_rng(4)
    def put(i, R, G=None, B=None): c = np.stack([R, R if G is None else G, np.zeros_like(R) if B is None else B], -1) * edge[..., None]; O[i // C * S:(i // C + 1) * S, i % C * S:(i % C + 1) * S] = np.clip(c, 0, 1)
    # 0 spark streak (along y, head at top)
    t = (y + 1) / 2; w = .05 + .13 * ss(.55, .95, t); put(0, np.exp(-(x / w) ** 2) * ss(0, .75, t) * ss(1, .9, t), np.exp(-(x / (w * .45)) ** 2) * ss(.35, .95, t) * ss(1, .92, t))
    # 1 glint: long thin horizontal + short vertical + core
    g = np.exp(-abs(y) * 60) * np.exp(-abs(x) * 3.2) + .6 * np.exp(-abs(x) * 60) * np.exp(-abs(y) * 5) + np.exp(-r * r * 90) + .28 * np.exp(-r * 9); d = np.hypot((x + y), (x - y)); g += .22 * np.exp(-abs(x - y) * 60) * np.exp(-r * 8) + .22 * np.exp(-abs(x + y) * 60) * np.exp(-r * 8); put(1, g, np.exp(-r * r * 60))
    # 2 radial spray (impact)
    sp = np.zeros((S, S)); 
    for _ in range(64):
        a = rnd.uniform(-np.pi, np.pi); l = rnd.uniform(.45, .95); s0 = rnd.uniform(.1, .5) * l; wd = rnd.uniform(.012, .035); u = x * np.cos(a) + y * np.sin(a); v = -x * np.sin(a) + y * np.cos(a); q = ss(s0, s0 + .1, u) * ss(l, l - .22, u); sp = np.maximum(sp, np.exp(-(v / (wd * (1.2 - u / l * .8) + 1e-3)) ** 2) * q * rnd.uniform(.4, 1))
    put(2, sp, sp ** 2)
    # 3 water splash (blobs with highlights)
    b = np.zeros((S, S))
    for _ in range(90): a = rnd.uniform(-np.pi, np.pi); l = abs(rnd.normal(0, .42)); q = .012 + .05 * rnd.random() ** 3; b = np.maximum(b, ss(q, q * .55, np.hypot(x - l * np.cos(a), y - l * np.sin(a))) )
    n = fnoise(256, 5, 1.5, 11); b = np.maximum(b, ss(.50, .72, n + .3 - r * .75)); h = gf(b, 2); put(3, b, np.clip(.5 + (h - np.roll(np.roll(h, 5, 0), 3, 1)) * 2.4, 0, 1))
    # 4 turf bits cluster
    b = np.zeros((S, S)); sh = np.zeros((S, S))
    for _ in range(70):
        a = rnd.uniform(0, np.pi); cx, cy = rnd.normal(0, .36, 2); l = rnd.uniform(.05, .22); wd = rnd.uniform(.008, .02); u = (x - cx) * np.cos(a) + (y - cy) * np.sin(a); v = -(x - cx) * np.sin(a) + (y - cy) * np.cos(a) + u * u * rnd.uniform(-1.5, 1.5); m = ss(1.1, .8, np.maximum(abs(u) / l, abs(v) / (wd * np.sqrt(np.clip(1 - (u / l) ** 2, .05, 1))))); sh = np.where(m > b, rnd.uniform(.3, 1), sh); b = np.maximum(b, m)
    put(4, b, sh)
    # 5 wind wisp (long along x)
    q = np.zeros((S, S))
    for _ in range(16): c = rnd.uniform(-.55, .55); k = rnd.uniform(-.25, .25); ph = rnd.uniform(0, 6); l0 = rnd.uniform(-.9, -.1); l1 = l0 + rnd.uniform(.6, 1.2); q = np.maximum(q, np.exp(-((y - c - k * x * x - .05 * np.sin(x * 3 + ph)) / rnd.uniform(.012, .05)) ** 2) * ss(l0, l0 + .35, x) * ss(l1, l1 - .45, x) * rnd.uniform(.3, 1))
    put(5, q)
    # 6,7 energy arcs
    for i in (6, 7):
        im = np.zeros((S * 2, S * 2), 'f4')
        def bolt(p0, p1, w, d):
            pts = [np.array(p0, float), np.array(p1, float)]
            for k in range(6):
                q2 = []; 
                for a, c in zip(pts, pts[1:]): m = (a + c) / 2 + rnd.normal(0, 1, 2) * np.linalg.norm(c - a) * .17; q2 += [a, m]
                pts = q2 + [pts[-1]]
            cv2.polylines(im, [np.int32(np.array(pts) * 16)], False, 1.0, w, cv2.LINE_AA, 4)
            if d:
                for _ in range(3): k = rnd.integers(8, len(pts) - 8); a = rnd.uniform(0, 6.28); bolt(pts[k], pts[k] + np.array([np.cos(a), np.sin(a)]) * rnd.uniform(40, 130), 1, d - 1)
        for _ in range(2): a = rnd.uniform(0, 6.28); v = np.array([np.cos(a), np.sin(a)]) * 220; bolt(256 - v, 256 + v, 3, 2)
        m = cv2.resize(im, (S, S), interpolation=cv2.INTER_AREA); put(i, np.clip(m + gf(m, 3) * 1.3 + gf(m, 10) * 1.2, 0, 1), np.clip(m * 1.4, 0, 1))
    # 8 round soft-edged droplet with lens shading; 9 thin noisy ring; 10 ember shard; 11 mist
    put(8, ss(.82, .74, r), np.clip(.35 + .5 * -y * r + .9 * np.exp(-((x + .3) ** 2 + (y - .35) ** 2) * 40), 0, 1)); nn = fnoise(256, 6, 1.5, 21); put(9, np.exp(-((r - .74 + (nn - .5) * .10) / .035) ** 2) * (.4 + nn) + .25 * ss(.35, .74, r) * ss(.8, .74, r), np.exp(-((r - .74 + (nn - .5) * .1) / .015) ** 2))
    put(10, ss(.7, .4, np.abs(x) * 1.5 + np.abs(y) * .9 + (nn - .5) * .8), ss(.5, .1, np.abs(x) * 1.5 + np.abs(y) * .9 + (nn - .5) * .6)); n2 = fnoise(256, 3, 1.9, 8); put(11, ss(.38, .75, n2 + .22) * ss(.95, .1, r), n2)
    # 12 cherry petal: alpha, shade; 13 grass blade; 14 confetti (paper); 15 soft disc
    px = x * 1.25; py = (y + .85) / 1.7; hw = .62 * np.sqrt(np.clip(py, 0, 1)) * np.sqrt(np.clip(1.06 - py, 0, 1)) * 1.45; notch = ss(.0, .04, py - .86 + .0 - (.0)) * ss(.13, .05, abs(x)); a = ss(0, .05, hw - abs(px)) * (py > 0) * (py < 1.05) * (1 - notch); put(12, a, np.clip(.62 + .38 * py - .10 * np.exp(-(x / .03) ** 2) + .06 * np.sin(x * 40 / (py + .4)), 0, 1))
    w = .16 * (1 - ((y + 1) / 2) ** 1.6) + .004; xx = x - .22 * ((y + 1) / 2) ** 2; put(13, ss(1, .75, abs(xx) / w), np.clip(.45 + .45 * (y + 1) / 2 + .25 * np.exp(-(xx / .02) ** 2), 0, 1)); put(14, ss(.8, .78, np.maximum(abs(x) * 1.0, abs(y) * 1.0)), .85 + .15 * nn); put(15, np.exp(-r * r * 5) * ss(1, .7, r))
    save('sprites', O, 86)
def decals():
    S = 1024; O = np.zeros((2 * S, 2 * S, 3)); y, x = np.mgrid[0:S, 0:S]; x = (x + .5) / S * 2 - 1; y = (y + .5) / S * 2 - 1; r = np.hypot(x, y); th = np.arctan2(y, x); rnd = np.random.default_rng(12)
    n1, n2, n3 = fnoise(S, 5, 1.7, 31), fnoise(S, 16, 1.4, 32), fnoise(S, 60, 1.0, 33); edge = ss(1, .86, r)
    # A radial cracks: R dark, G glow core, B reveal order
    k = 2 * S; im = np.zeros((k, k), 'f4'); rev = np.zeros((k, k), 'f4')
    def walk(p, a, l, w, s0, depth):
        n = max(6, int(l / 14)); q = [p]; aa = a; seg = l / n
        for i in range(n):
            aa += rnd.normal(0, .23) + (a - aa) * .25; p2 = q[-1] + np.array([np.cos(aa), np.sin(aa)]) * seg; ww = max(1, int(round(w * (1 - i / n) ** .8))); s = s0 + (i / n) * l / S; A, B = np.int32(q[-1] * 16), np.int32(p2 * 16); cv2.line(im, A, B, 1.0, ww, cv2.LINE_AA, 4); cv2.line(rev, A, B, float(s), ww + 26, 8, 4); q.append(p2)
            if depth and i > 1 and rnd.random() < .22: walk(p2, aa + rnd.choice([-1, 1]) * rnd.uniform(.5, 1.1), l * (1 - i / n) * rnd.uniform(.35, .7), max(2, w * .55 * (1 - i / n)), s, depth - 1)
    c = np.array([S, S], float)
    for i in range(11): a = i / 11 * 6.283 + rnd.normal(0, .14); walk(c + 20 * np.array([np.cos(a), np.sin(a)]), a, S * rnd.uniform(.62, .95), rnd.uniform(11, 19), .02, 2)
    for rr in (.17, .34): 
        for i in range(9):
            a = rnd.uniform(0, 6.28); pts = c + S * rr * np.stack([np.cos(a + np.linspace(0, .7, 9)), np.sin(a + np.linspace(0, .7, 9))], 1) * (1 + rnd.normal(0, .035, (9, 1))); cv2.polylines(im, [np.int32(pts * 16)], False, 1., 6, cv2.LINE_AA, 4); cv2.polylines(rev, [np.int32(pts * 16)], False, rr, 30, 8, 4)
    im = cv2.resize(im, (S, S), interpolation=cv2.INTER_AREA); rev = cv2.resize(rev, (S, S), interpolation=cv2.INTER_NEAREST); rev = np.where(rev > 0, rev, r * .55); rev = gf(rev, 2)
    d = np.clip(im * 1.2 + gf(im, 7) * .75 + ss(.30, .0, r + (n1 - .5) * .3) * .45 * n2, 0, 1); O[:S, :S] = np.stack([d * edge, np.clip(im * 1.1, 0, 1) * edge, np.clip(rev, 0, 1)], -1)
    # B scorch: burnt grass with ragged streaky rim; G ember veins
    rr = r + (n1 - .5) * .55 + (n2 - .5) * .22 + .05 * np.sin(th * 9 + n1 * 9); d = ss(.92, .25, rr) * (.55 + .45 * ss(.3, .6, n3 + .1)); ve = np.exp(-(np.abs(n2 - .5) / .022) ** 2) * ss(.75, .3, rr); O[:S, S:] = np.stack([d * edge, ve * edge, np.clip(r, 0, 1)], -1)
    # C crater: torn turf ring, exposed soil, ejecta rays; G hot centre
    a = np.interp(th, np.linspace(-np.pi, np.pi, 181), np.r_[rnd.random(180), 0]); a = np.interp(th, np.linspace(-np.pi, np.pi, 181), gf(np.r_[rnd.random(180), 0], 1.2, mode='wrap')); rr = r + (n1 - .5) * .18 + (n2 - .5) * .08; bowl = ss(.52, .40, rr); rays = ss(.45, .65, a + (n2 - .5) * .5) * ss(1.0, .4, rr) * ss(.35, .5, rr); d = np.clip(bowl * (.75 + .5 * (n3 - .3)) + rays * .55, 0, 1); O[S:, :S] = np.stack([d * edge, ss(.42, .05, rr) * (.4 + n2 * .8) * edge, np.clip(r, 0, 1)], -1)
    # D skid: torn stripes along x
    ln = np.random.default_rng(5).random(S); ln = gf(ln, 5); ln = (ln - ln.min()) / np.ptp(ln); st = ln[:, None] * np.ones((1, S)); st = ss(.42, .75, st + (n2 - .5) * .5 + (cv2.blur(n3, (61, 1)) - .5) * 1.6) * ss(1, .55, abs(y)) * ss(1, .6, abs(x) + (n2 - .5) * .4); O[S:, S:] = np.stack([st, st * 0, (x + 1) / 2], -1)
    save('decals', O, 80)
def palm():
    S = 1024; m = np.load('/tmp/vfxbake/mesh.npz'); v, n, f = m['pv'], m['pn'], m['pf']; 
    Z = np.full((S, S), -9., 'f4'); P = np.stack([(v[:, 0] * .5 + .5) * S, (1 - (v[:, 1] * .5 + .5)) * S], 1)
    tri = f[(n[f][:, :, 2].mean(1) > 0)]
    for t in tri:                                # software depth buffer of the palm side
        a, b, c = P[t]; z = v[t, 2]; x0, y0 = np.floor(np.min(P[t], 0)).astype(int); x1, y1 = np.ceil(np.max(P[t], 0)).astype(int) + 1; x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, S), min(y1, S)
        if x1 <= x0 or y1 <= y0: continue
        gy, gx = np.mgrid[y0:y1, x0:x1] + .5; D = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(D) < 1e-9: continue
        l1 = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / D; l2 = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / D; l3 = 1 - l1 - l2; ok = (l1 >= -.01) & (l2 >= -.01) & (l3 >= -.01); zz = l1 * z[0] + l2 * z[1] + l3 * z[2]; w = Z[y0:y1, x0:x1]; w[ok] = np.maximum(w[ok], zz[ok])
    mask = Z > -5; zf = np.where(mask, Z, 0); wt = gf(mask.astype('f4'), 6) + 1e-4; zs = gf(zf, 6) / wt; dist = edt(mask) / S
    line = np.zeros((S, S)); iso = zs * 46; line = np.maximum(line, .40 * ss(.80, .97, np.abs((iso % 1) * 2 - 1)))               # engraved contour lines
    line = np.maximum(line, .9 * np.exp(-((dist - .006) / .0022) ** 2)); line = np.maximum(line, .45 * np.exp(-((dist - .017) / .0016) ** 2))   # double outline
    yy, xx = np.mgrid[0:S, 0:S]; qx = (xx + .5) / S * 2 - 1; qy = 1 - (yy + .5) / S * 2
    def curve(p, w, a=1):
        nonlocal line; p = np.array(p, float); t = np.linspace(0, 1, 60)[:, None]; b = (1 - t) ** 3 * p[0] + 3 * (1 - t) ** 2 * t * p[1] + 3 * (1 - t) * t * t * p[2] + t ** 3 * p[3]; im = np.zeros((S * 2, S * 2), 'f4')
        for i in range(59): cv2.line(im, *[tuple(np.int32((np.array([q[0] * .5 + .5, .5 - q[1] * .5]) * S * 2) * 16).tolist()) for q in (b[i], b[i + 1])], 1., max(1, int(w * (1 - .7 * abs(i / 58 * 2 - 1)))), cv2.LINE_AA, 4)
        line = np.maximum(line, a * cv2.resize(im, (S, S), interpolation=cv2.INTER_AREA))
    curve([(-.235, .50), (-.10, .42), (.06, .44), (.13, .56)], 11); curve([(.235, .46), (.09, .43), (-.07, .36), (-.22, .24)], 11); curve([(.235, .45), (.07, .42), (.00, .20), (.05, .06)], 12); curve([(-.02, .06), (-.03, .22), (-.05, .38), (-.03, .54)], 6, .7)
    # chi seal in the palm: rings, radial ticks and three nested mountain ridges
    cx, cy = -.015, .315; r = np.hypot(qx - cx, qy - cy); th = np.arctan2(qy - cy, qx - cx); g = lambda c, w: np.exp(-((r - c) / w) ** 2)
    seal = np.maximum.reduce([g(.182, .0035), g(.17, .0018), g(.108, .0025), g(.138, .011) * ss(.55, .8, np.abs(np.sin(th * 18))) * .9])
    for i, (h, o) in enumerate(((.075, 0), (.05, -.028), (.03, -.052))): ridge = cy + o + h * np.maximum(1 - np.abs((qx - cx + (.018 if i == 1 else 0)) / .055), -.35 + .35 * np.cos((qx - cx) * 120)); seal = np.maximum(seal, np.exp(-((qy - ridge) / .0032) ** 2) * (r < .10))
    line = np.maximum(line * (1 - .8 * ss(.20, .17, r)), seal)
    line *= mask; glow = np.clip(gf(line, 5) * 1.8, 0, 1); thick = np.clip(dist / .09, 0, 1) ** .6
    save('palm', np.stack([line, glow, thick], -1), 85)
def ball():
    S, G = 512, 8; ph = (1 + 5 ** .5) / 2; ic = np.array([(0, a, b * ph) for a in (1, -1) for b in (1, -1)] + [(a, b * ph, 0) for a in (1, -1) for b in (1, -1)] + [(b * ph, 0, a) for a in (1, -1) for b in (1, -1)], float); ic /= np.linalg.norm(ic, axis=1, keepdims=True)
    # colour groups: antipodal pairs share a group -> 6 pairs / 3 inks
    grp = np.zeros(12, int); done = {}; 
    for i in range(12):
        j = int(np.argmin(ic @ ic[i])); key = min(i, j); done.setdefault(key, len(done)); grp[i] = done[key] % 3
    inks = np.array([(.70, .055, .05), (.02, .30, .22), (.035, .04, .055)]); gold = np.array([.80, .52, .16])
    rnd = np.random.default_rng(8); freqs = [(rnd.normal(0, 1, (26, 3)) * f, rnd.uniform(0, 6.28, 26), f) for f in (2.2, 5, 11, 26)]
    def n3(d, i): K, p, f = freqs[i]; return np.sin(d @ K.T + p).mean(-1) * 2.4
    dim = rnd.normal(size=(1, 3))
    def evalu(d):
        d = d / np.linalg.norm(d, axis=-1, keepdims=True); q = d.copy()
        for c in ic:                            # swirl around every panel centre -> pinwheel seams
            ca = d @ c; a = .95 * np.exp(-((np.arccos(np.clip(ca, -1, 1)) / .50) ** 2)); R = np.cos(a)[..., None] * q + np.sin(a)[..., None] * np.cross(np.broadcast_to(c, q.shape), q) + ((1 - np.cos(a)) * (q @ c))[..., None] * c; q = R
        q /= np.linalg.norm(q, axis=-1, keepdims=True); ang = np.arccos(np.clip(q @ ic.T, -1, 1)); o = np.argsort(ang, -1); a1 = np.take_along_axis(ang, o[..., :1], -1)[..., 0]; a2 = np.take_along_axis(ang, o[..., 1:2], -1)[..., 0]; pid = o[..., 0]; e = (a2 - a1) * .5
        c = ic[pid]; ref = np.where(np.abs(c[..., 1:2]) < .85, V3((0, 1, 0)), V3((1, 0, 0))); nb = ic[np.argsort(-(ic @ ic.T), 1)[:, 1]][pid]; t = nb - c * (nb * c).sum(-1, keepdims=True); t /= np.linalg.norm(t, axis=-1, keepdims=True); b = np.cross(c, t); phi = np.arctan2((q * b).sum(-1), (q * t).sum(-1)); rr = a1 / .55
        s = np.cos(5 * (phi + .9 * rr)); blade = ss(-.08, .03, s - .38 + .55 * np.abs(rr - .62) - .45 * ss(.35, .08, rr)) * ss(.055, .068, e) * ss(.16, .21, rr)
        pin = np.exp(-((e - .046) / .0045) ** 2); hub = np.exp(-((rr - .12) / .018) ** 2)
        groove = 1 - np.exp(-(e / .013) ** 2); puff = 1 - np.exp(-e / .055); stitch = 0
        g1 = np.sin(d @ np.array([310., 120, 50])) * np.sin(d @ np.array([-90., 300, 130])) * np.sin(d @ np.array([60., -140, 320])); mic = g1 * .5 + n3(d, 3) * .25
        h = groove * .75 + puff * .55 + mic * .035 * groove - blade * .035 + n3(d, 1) * .02
        base = np.array([.80, .79, .755]); col = base * (1 - .035 * n3(d, 1)[..., None]); k = blade[..., None]; col = col * (1 - k) + inks[grp[pid]] * (1 + .12 * n3(d, 2)[..., None]) * k; k = np.maximum(pin, hub)[..., None] * .95; col = col * (1 - k) + gold * k
        gr = ss(.25, 1.1, n3(d, 0) + n3(d, 2) * .55); mud = ss(.5, 1.3, n3(d + 3.1, 0) + n3(d, 2) * .6 + (1 - puff) * .35); col = col * (1 - .28 * gr[..., None]) + np.array([.14, .20, .04]) * .28 * gr[..., None]; col = col * (1 - .32 * mud[..., None]) + np.array([.20, .13, .07]) * .32 * mud[..., None]
        col = col * (.28 + .72 * groove[..., None]); ro = np.clip(.40 + .07 * mic - .06 * blade + .22 * np.maximum(gr * .7, mud) + (1 - groove) * .35, .2, 1); return h, col, ro
    V3 = lambda a: np.array(a, float); faces = [((0, 0, -1), (0, 1, 0), (1, 0, 0)), ((0, 0, 1), (0, 1, 0), (-1, 0, 0)), ((1, 0, 0), (0, 0, -1), (0, 1, 0)), ((1, 0, 0), (0, 0, 1), (0, -1, 0)), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), ((-1, 0, 0), (0, 1, 0), (0, 0, -1))]
    A = np.zeros((2 * S, 3 * S, 3)); N = A.copy(); Ro = A.copy(); inner = S - 2 * G
    for k, (U, W, F) in enumerate(faces):
        yy, xx = np.mgrid[0:S, 0:S]; u = (xx + .5 - G) / inner * 2 - 1; v = 1 - (yy + .5 - G) / inner * 2; tu, tv = np.tan(u * np.pi / 4), np.tan(v * np.pi / 4)
        d = tu[..., None] * V3(U) + tv[..., None] * V3(W) + V3(F); d /= np.linalg.norm(d, axis=-1, keepdims=True); h, c, ro = evalu(d); e = 1.6 / S * 1.6
        T = V3(U) - d * (d @ V3(U))[..., None]; T /= np.linalg.norm(T, axis=-1, keepdims=True); B = V3(W) - d * (d @ V3(W))[..., None]; B /= np.linalg.norm(B, axis=-1, keepdims=True)
        gx = (evalu(d + T * e)[0] - evalu(d - T * e)[0]) / (2 * e); gy = (evalu(d + B * e)[0] - evalu(d - B * e)[0]) / (2 * e); amp = .011; n = np.stack([-gx * amp, -gy * amp, np.ones_like(gx)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
        cy, cx = k // 3 * S, k % 3 * S; A[cy:cy + S, cx:cx + S] = np.clip(c, 0, 1) ** (1 / 2.2); N[cy:cy + S, cx:cx + S] = n * .5 + .5; Ro[cy:cy + S, cx:cx + S] = np.stack([np.clip(h, 0, 1) * .5 + .5, ro, np.zeros_like(ro)], -1)
    save('ball_c', A, 80); save('ball_n', N, 84); save('ball_r', Ro, 70)
def flip():
    L = lambda n: np.load(f'/tmp/vfxbake/hi/{n}.npz')['ch'].astype('f4') / 255
    def atlas(chs, cols, rows, S=256):
        O = np.zeros((rows * S, cols * S, 3)); yy, xx = np.mgrid[0:S, 0:S]; x = (xx + .5) / S * 2 - 1; y = (yy + .5) / S * 2 - 1; m = ss(1, .86, np.maximum(abs(x), abs(y)))
        for k in range(cols * rows):
            for j, (c, msk) in enumerate(chs): O[k // cols * S:(k // cols + 1) * S, k % cols * S:(k % cols + 1) * S, j] = c[k] * (m if msk else 1)
        return O
    b, p = L('boom'), L('puff')
    save('fire_a', atlas([(b[:, 0], 1), (b[:, 1], 1), (b[:, 4], 0)], 8, 8), 74); save('fire_b', atlas([(b[:, 2], 0), (b[:, 3], 0), (p[:, 1], 1)], 8, 8), 74); save('puff', atlas([(p[:, 2], 0), (p[:, 3], 0), (p[:, 4], 0)], 8, 8), 70)
    out = []
    for n in 'ABC': f = L('flame' + n)[:, 0]; k = np.linspace(0, 1, 8)[:, None, None]; f = np.concatenate([f[:8] * k + f[32:40] * (1 - k), f[8:32]]); out.append((f, 1))
    save('flame', atlas(out, 8, 4), 76)
if __name__ == '__main__':
    for n in sys.argv[1:] or ['noise', 'sprites', 'decals', 'palm', 'ball', 'flip']: globals()[n]()
