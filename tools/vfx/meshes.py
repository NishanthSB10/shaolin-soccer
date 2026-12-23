"""Builds the VFX meshes (own SDF-modelled dragon, chi palm from the CC0 MakeHuman base hand, rocks) -> client/public/assets/vfx/mesh.bin
   run with a python that has scikit-image, scipy, fast-simplification.   mesh.bin = u32 jsonLen, json, raw arrays"""
import numpy as np, json, struct, sys, os
from skimage.measure import marching_cubes
import fast_simplification as fs
from scipy.spatial import ConvexHull
MH = '/home/claude/ss-src/mh/makehuman/data'; OUT = os.path.join(os.path.dirname(__file__), '../../client/public/assets/vfx/mesh.bin')
V = lambda *a: np.array(a, 'f8')
def rcone(P, a, b, ra, rb, flat=None):
    a, b = V(*a), V(*b); d = b - a; t = np.clip(((P - a) @ d) / (d @ d), 0, 1); q = P - (a + t[..., None] * d)
    if flat is not None: q = q * np.array(flat)
    return np.sqrt((q ** 2).sum(-1)) - (ra + (rb - ra) * t)
def ell(P, c, r): q = (P - V(*c)) / V(*r); k = np.sqrt((q ** 2).sum(-1)); return (k - 1) * min(r)
def chain(P, pts, rs): return np.min([rcone(P, pts[i], pts[i + 1], rs[i], rs[i + 1]) for i in range(len(pts) - 1)], 0)
def sm(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def smax(a, b, k): return -sm(-a, -b, k)
def rotx(p, piv, a): p = V(*p) - V(*piv); c, s = np.cos(a), np.sin(a); return tuple(V(p[0], c * p[1] - s * p[2], s * p[1] + c * p[2]) + V(*piv))

def head():
    res = .0125; g = [np.arange(-.02, .44, res), np.arange(-.66, .86, res), np.arange(-.72, 1.08, res)]
    X, Y, Z = np.meshgrid(*g, indexing='ij'); P = np.stack([X, Y, Z], -1); W = P.copy(); P[..., 0] = np.abs(P[..., 0])
    s = ell(P, (0, .03, .10), (.235, .21, .30)); s = sm(s, rcone(P, (0, 0, -.10), (0, -.02, -.5), .215, .205), .10)
    s = sm(s, rcone(P, (0, .045, .30), (0, .00, .80), .185, .115, (.95, 1.18, 1)), .10); s = sm(s, ell(P, (.065, .055, .875), (.07, .062, .085)), .05)
    s = sm(s, ell(P, (.165, -.05, .10), (.11, .13, .2)), .08)
    s = sm(s, rcone(P, (0, .15, .42), (0, .085, .78), .03, .035), .05)                               # nasal ridge
    s = sm(s, chain(P, [(.09, .17, .50), (.165, .215, .36), (.215, .27, .14), (.27, .36, -.06), (.31, .46, -.22)], [.028, .05, .045, .028, .004]), .035)     # brow, sweeping back
    s = sm(s, chain(P, [(.155, -.075, .30), (.135, -.07, .60), (.10, -.065, .84), (.0, -.05, .93)], [.035, .032, .036, .04]), .03)    # lip
    s = smax(s, -ell(P, (.10, .085, .945), (.03, .022, .035)), .015); s = smax(s, -ell(P, (.215, .125, .36), (.07, .06, .085)), .03)
    s = smax(s, -ell(P, (0, -.155, .62), (.095, .085, .42)), .03)                                     # palate
    J, ja = (0, -.10, .06), .50; Pj = P - V(*J); c, sn = np.cos(-ja), np.sin(-ja); Pj = np.stack([Pj[..., 0], c * Pj[..., 1] - sn * Pj[..., 2], sn * Pj[..., 1] + c * Pj[..., 2]], -1) + V(*J)
    jaw = rcone(Pj, (0, -.17, .10), (0, -.155, .74), .135, .075, (.95, 1.45, 1)); jaw = sm(jaw, chain(Pj, [(.15, -.10, .12), (.125, -.10, .5), (.07, -.09, .78), (0, -.085, .82)], [.04, .03, .03, .034]), .03)
    jaw = smax(jaw, -ell(Pj, (0, -.06, .50), (.085, .06, .34)), .02); jaw = sm(jaw, chain(Pj, [(0, -.2, .74), (0, -.33, .74), (0, -.42, .62)], [.05, .03, .004]), .03)
    jaw = sm(jaw, chain(Pj, [(.08, -.2, .52), (.10, -.31, .46), (.10, -.38, .32)], [.04, .025, .004]), .03)
    s = sm(s, jaw, .05); body = s
    horn = chain(P, [(.105, .17, .06), (.16, .36, -.08), (.155, .50, -.28), (.20, .60, -.48), (.30, .74, -.62)], [.055, .043, .034, .024, .005])
    horn = sm(horn, chain(P, [(.158, .45, -.20), (.24, .60, -.22), (.25, .74, -.32)], [.03, .022, .004]), .02); horn = horn + .003 * np.sin(np.linalg.norm(P - V(.1, .17, .06), axis=-1) * 95)
    fang = lambda b, t, r: rcone(P, b, t, r, .003); T = np.minimum(fang((.088, -.07, .80), (.092, -.235, .80), .026), fang((.045, -.075, .885), (.045, -.15, .89), .016))
    for i, z in enumerate((.42, .50, .58, .66, .73)): T = np.minimum(T, fang((.125 - i * .007, -.08, z), (.122 - i * .007, -.15 - .01 * (i % 2), z - .01), .017))
    for i, (z, l) in enumerate(((.36, .06), (.46, .07), (.56, .07), (.66, .08), (.755, .15))): T = np.minimum(T, rcone(Pj, (.112 - i * .009, -.09, z), (.115 - i * .009, -.09 + l, z + .01), .02, .003))
    eye = ell(P, (.168, .118, .368), (.05, .048, .055)); ton = chain(Pj, [(0, -.09, .15), (0, -.055, .40), (0, -.06, .62), (0, .0, .78), (0, .02, .86)], [.05, .05, .045, .03, .006])
    a = np.stack([body, eye, np.minimum(horn, T), np.full_like(body, 9), ton]); u = a.min(0)
    v, f, n, _ = marching_cubes(u, 0, spacing=(res,) * 3); v += [g[0][0], g[1][0], g[2][0]]
    v2, f2 = fs.simplify(v.astype('f4'), f.astype('i4'), target_reduction=.885)
    from scipy.interpolate import RegularGridInterpolator as RI
    pt = np.stack([RI(g, q, bounds_error=False, fill_value=9)(np.clip(v2, [q0[0] for q0 in g], [q0[-1] for q0 in g])) for q in a]); part = pt.argmin(0)
    e = .012; nn = np.stack([RI(g, u, bounds_error=False, fill_value=.3)(v2 + V(*(e if k == j else 0 for k in range(3)))) - RI(g, u, bounds_error=False, fill_value=.3)(v2 - V(*(e if k == j else 0 for k in range(3)))) for j in range(3)], -1)
    # drop the neck cap and mirror
    keep = ~((v2[f2][:, :, 2] < -.44).all(1)) & ~((v2[f2][:, :, 0] < .004).all(1)); f2 = f2[keep]; v2 = v2.copy(); v2[:, 0] = np.where(v2[:, 0] < .01, 0, v2[:, 0]); nn[v2[:, 0] == 0, 0] = 0
    m = v2 * [-1, 1, 1]; vv = np.vstack([v2, m]); ff = np.vstack([f2, f2[:, ::-1] + len(v2)]); nv = np.vstack([nn, nn * [-1, 1, 1]])
    nv /= np.linalg.norm(nv, axis=1, keepdims=True) + 1e-9
    a0, b0, c0 = vv[ff[0, 0]], vv[ff[0, 1]], vv[ff[0, 2]]
    fn = np.cross(vv[ff[:, 1]] - vv[ff[:, 0]], vv[ff[:, 2]] - vv[ff[:, 0]]); fl = (fn * nv[ff[:, 0]]).sum(1) < 0; ff[fl] = ff[fl][:, ::-1]
    uv = np.stack([np.arctan2(vv[:, 0], vv[:, 1]) / (2 * np.pi) + .5, vv[:, 2]], 1)
    return vv, nv, uv, np.tile(part, 2), ff

parts = []
def add(v, n, uv, p, f): parts.append((np.asarray(v, 'f8'), np.asarray(n, 'f8'), np.asarray(uv, 'f8'), np.broadcast_to(np.asarray(p), (len(v),)).copy(), np.asarray(f, 'i8')))
def tube(pts, rs, part, seg=6, flat=(1, 1), sub=4, vs=0):
    """swept tube through a Catmull-Rom of pts; flat = (width, thickness) of the section"""
    pts, rs = np.array(pts, 'f8'), np.array(rs, 'f8'); n = len(pts); q = []; rr = []
    ext = np.vstack([2 * pts[0] - pts[1], pts, 2 * pts[-1] - pts[-2]])
    for i in range(n - 1):
        for k in range(sub):
            t = k / sub; a, b, c, d = ext[i:i + 4]; q.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)); rr.append(rs[i] + (rs[i + 1] - rs[i]) * t)
    q.append(pts[-1]); rr.append(rs[-1]); q = np.array(q); rr = np.array(rr); T = np.gradient(q, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    up = V(0, 1, 0) if abs(T[0, 1]) < .9 else V(1, 0, 0); vs_, ns, uvs = [], [], []; N0 = np.cross(T[0], up); N0 /= np.linalg.norm(N0)
    for i in range(len(q)):
        N0 = N0 - T[i] * (N0 @ T[i]); N0 /= np.linalg.norm(N0); B = np.cross(T[i], N0)
        for j in range(seg): a = 2 * np.pi * j / seg; d = N0 * np.cos(a) * flat[0] + B * np.sin(a) * flat[1]; vs_.append(q[i] + d * rr[i]); m = N0 * np.cos(a) / flat[0] + B * np.sin(a) / flat[1]; ns.append(m / np.linalg.norm(m)); uvs.append((j / seg, i / (len(q) - 1)))
    f = [];
    for i in range(len(q) - 1):
        for j in range(seg): a, b = i * seg + j, i * seg + (j + 1) % seg; f += [(a, a + seg, b), (b, a + seg, b + seg)]
    add(vs_, ns, uvs, part, f)

L = 7.6                                   # body length behind the head, metres (before the global scale)
def radius(s): return .205 * (1 + .30 * np.sin(np.pi * min(s / 4.2, 1)) ** 1) * (1 - max(0, (s - 3.6) / (L - 3.6)) ** 1.35 * .93)
def dragon():
    add(*head())
    ns, nr = 132, 14; v, n, uv, f = [], [], [], []
    for i in range(ns + 1):
        s = .44 + (L - .44) * (i / ns); r = radius(s)
        for j in range(nr + 1): a = 2 * np.pi * j / nr; x, y = np.sin(a), np.cos(a); y2 = y * 1.12 if y > 0 else y * .92; v.append((x * r, y2 * r, -s)); n.append((x, y, 0)); uv.append((j / nr, -s))
    for i in range(ns):
        for j in range(nr): a = i * (nr + 1) + j; b = a + nr + 1; f += [(a, a + 1, b), (b, a + 1, b + 1)]
    add(v, n, uv, 0, f)
    s = .35; k = 0
    while s < L - .25:                     # dorsal flame fins
        r = radius(s); h = (.30 + .10 * (k % 2)) * (.45 + r / .24 * .75) * (1 if s > .8 else .8); tube([(0, r * 1.0, -s), (0, r * 1.05 + h * .55, -s - h * .45), (0, r * 1.05 + h * .72, -s - h * 1.25)], [h * .34, h * .22, .004], 3, 4, (.20, 1), 2); s += .19 + .02 * (k % 3); k += 1
    rng = np.random.default_rng(3)
    for sd in (-1, 1):                     # mane, whiskers, ears
        for i in range(11):
            a = .35 + i / 10 * 2.35; r = .20; b = V(np.sin(a) * r * sd, np.cos(a) * r, -.02 - .10 * (i % 3)); o = V(np.sin(a) * sd, np.cos(a), 0); l = .55 + .28 * rng.random()
            tube([b, b + o * .20 * l + V(0, 0, -.30 * l), b + o * .30 * l + V(0, .05, -.72 * l), b + o * (.50 + .1 * (i % 2)) * l + V(0, .10, -1.12 * l)], [.07, .075, .045, .004], 3, 5, (1, .32), 3)
        tube([(.09 * sd, .04, .90), (.27 * sd, .03, .98), (.46 * sd, .10, .74), (.50 * sd, .02, .30), (.60 * sd, .12, -.18), (.56 * sd, .02, -.72), (.66 * sd, .10, -1.2)], [.022, .019, .016, .014, .012, .009, .002], 3, 5, (1, 1), 5)
        tube([(.20 * sd, .16, -.02), (.33 * sd, .24, -.10), (.42 * sd, .22, -.30)], [.05, .06, .004], 3, 5, (1, .3), 3)
        for s, sc in ((1.75, 1.0), (4.15, .85)):     # legs: thigh, shin, four talons
            r = radius(s); A = V(sd * r * .7, -r * .35, -s); B = A + V(sd * .20, -.10, -.30) * sc; C = B + V(sd * .10, -.24, .16) * sc; tube([A, B, C], [.115 * sc, .08 * sc, .05 * sc], 0, 7, (1, 1), 4)
            tube([B, B + V(sd * .08, .10, -.16) * sc, B + V(sd * .10, .22, -.36) * sc], [.05 * sc, .04 * sc, .003], 3, 4, (1, .35), 3)
            for j, a in enumerate((-.9, -.25, .4, 2.6)): d = V(np.sin(a) * .9 * sd, -.35, np.cos(a)); tube([C, C + d * .13 * sc + V(0, .03, 0), C + d * .22 * sc + V(0, -.05, 0) * sc], [.045 * sc, .032 * sc, .003], 2 if False else 0, 5, (1, 1), 3); tube([C + d * .16 * sc, C + d * .25 * sc + V(0, -.055, 0) * sc, C + d * .29 * sc + V(0, -.13, 0) * sc], [.024 * sc, .018 * sc, .002], 2, 5, (1, 1), 2)
    for i in range(9): a = (i - 4) * .30; l = .95 - .10 * abs(i - 4); tube([(0, 0, -L + .12), (0, np.sin(a) * .22 * l, -L - .28 * l), (0, np.sin(a) * .55 * l, -L - .70 * l), (0, np.sin(a) * .62 * l + .05, -L - 1.15 * l)], [.03, .065, .045, .003], 3, 5, (.35, 1), 3)
    vs, no, uv, pa, fa = [], [], [], [], []; o = 0
    for v, n, u, p, f in parts: vs.append(v); no.append(n); uv.append(u); pa.append(p); fa.append(f + o); o += len(v)
    return [np.vstack(vs), np.vstack(no), np.vstack(uv), np.concatenate(pa), np.vstack(fa)]

def palm():
    vs, fs_, grp = [], [], ''
    for l in open(f'{MH}/3dobjs/base.obj'):
        if l.startswith('v '): vs.append([float(x) for x in l.split()[1:4]])
        elif l.startswith('g '): grp = l.split()[1]
        elif l.startswith('f ') and grp == 'body': fs_.append([int(x.split('/')[0]) - 1 for x in l.split()[1:]])
    vs = np.array(vs); w = json.load(open(f'{MH}/rigs/default_weights.mhw'))['weights']; hs = set(); wr = set(); fing = {}
    for b, l in w.items():
        if b.endswith('.R') and (b.startswith('finger') or b.startswith('metacarpal') or b.startswith('wrist')):
            for i, k in l:
                if k > .02: hs.add(i)
                if k > .5: fing.setdefault(b, []).append(i)
        if b.startswith('lowerarm02.R'):
            for i, k in l:
                if k > .25: wr.add(i)
    hs |= wr; F = [f for f in fs_ if all(i in hs for i in f)]; idx = sorted({i for f in F for i in f}); mp = {i: k for k, i in enumerate(idx)}; v = vs[idx]; F = [[mp[i] for i in f] for f in F]
    c = lambda b: vs[fing[b]].mean(0)
    print('bones', sorted(fing)); mid = c('finger3-2.R'); wrist = c('wrist.R'); up = mid - wrist; up /= np.linalg.norm(up); side = c('finger2-1.R') - c('finger5-1.R'); side -= up * (side @ up); side /= np.linalg.norm(side); nrm = np.cross(side, up)
    q = (v - wrist) @ np.stack([side, up, nrm], 1); tips = {b: ((c(b) - wrist) @ np.stack([side, up, nrm], 1)) for b in fing}
    return q, F, tips
def subdiv(v, F, it=1):
    for _ in range(it):                    # Catmull-Clark
        E = {}; fp = [v[f].mean(0) for f in F]; ve = [[] for _ in v]; vf = [[] for _ in v]
        for k, f in enumerate(F):
            for a, b in zip(f, f[1:] + f[:1]): E.setdefault((min(a, b), max(a, b)), []).append(k)
            for a in f: vf[a].append(k)
        nv = list(np.zeros_like(v)); ei = {}
        for (a, b), ks in E.items(): m = (v[a] + v[b]) / 2; p = m if len(ks) < 2 else (v[a] + v[b] + fp[ks[0]] + fp[ks[1]]) / 4; ei[(a, b)] = len(nv); nv.append(p); ve[a].append((b, len(ks))); ve[b].append((a, len(ks)))
        fi = [len(nv) + k for k in range(len(F))]; nv += fp
        for i in range(len(v)):
            n = len(vf[i]); bd = [b for b, c in ve[i] if c < 2]
            if bd: nv[i] = v[i] * .75 + sum(v[b] for b in bd) / len(bd) * .25
            elif n: nv[i] = (np.mean([fp[k] for k in vf[i]], 0) + 2 * np.mean([(v[i] + v[b]) / 2 for b, _ in ve[i]], 0) + (n - 3) * v[i]) / n
        G = []
        for k, f in enumerate(F):
            m = len(f)
            for j in range(m): a, b, z = f[j], f[(j + 1) % m], f[j - 1]; G.append([a, ei[(min(a, b), max(a, b))], fi[k], ei[(min(a, z), max(a, z))]])
        v, F = np.array(nv), G
    return v, F
def normals(v, f):
    n = np.zeros_like(v); fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for k in range(3): np.add.at(n, f[:, k], fn)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)
def rocks(k=8):
    v, n, u, p, f = [], [], [], [], []; r = np.random.default_rng(11); o = 0
    for i in range(k):
        q = r.standard_normal((13, 3)); q /= np.linalg.norm(q, axis=1, keepdims=True); q *= r.uniform(.75, 1.1, (13, 1)) * [1, .72, .85]; h = ConvexHull(q)
        for t, e in zip(h.simplices, h.equations):
            a = q[t]; 
            if np.cross(a[1] - a[0], a[2] - a[0]) @ e[:3] < 0: a = a[::-1]
            v += list(a); n += [e[:3]] * 3; u += [(0, 0)] * 3; p += [i] * 3; f.append((o, o + 1, o + 2)); o += 3
    return [np.array(v), np.array(n), np.array(u), np.array(p), np.array(f)]
if __name__ == '__main__':
    D = dragon(); q, F, tips = palm(); q, F = subdiv(q, F, 1); T = np.array([(f[0], f[1], f[2]) for f in F] + [(f[0], f[2], f[3]) for f in F]); n = normals(q, T)
    print('dragon', len(D[0]), 'v', len(D[4]), 't', 'z', D[0][:, 2].min(), D[0][:, 2].max(), '| palm', len(q), len(T), q.min(0), q.max(0)); json.dump({k: list(map(float, v)) for k, v in tips.items()}, open('/tmp/vfxbake/tips.json', 'w'))
    s = 1 / (q[:, 1].max()); q *= s; P = [q, n, q[:, :2] * .5 + .5, np.zeros(len(q)), T]; R = rocks()
    hdr, blobs, off = {}, [], 0
    for name, (v, nn, uv, pa, f) in (('dragon', D), ('palm', P), ('rock', R)):
        a = np.hstack([v, uv]).astype('<f4').tobytes(); b = np.hstack([np.round(nn * 127), np.asarray(pa)[:, None]]).astype('i1').tobytes(); c = f.astype('<u2').tobytes(); c += b'\0' * (-len(c) % 4)
        hdr[name] = [len(v), f.size, off, off + len(a), off + len(a) + len(b)]; blobs += [a, b, c]; off += len(a) + len(b) + len(c)
    j = json.dumps(hdr).encode(); j += b' ' * (-(len(j) + 4) % 4); os.makedirs(os.path.dirname(OUT), exist_ok=True); open(OUT, 'wb').write(struct.pack('<I', len(j)) + j + b''.join(blobs)); print(os.path.getsize(OUT) // 1024, 'KB')
    np.savez('/tmp/vfxbake/mesh.npz', dv=D[0], dn=D[1], df=D[4], dp=D[3], pv=q, pn=n, pf=T)
