"""Builds the six characters: python3 build.py [ids...]. Needs work/kit.npz (kit.py). Writes work/c<id>.json/.bin (then pack.mjs) and the skin / hair textures (webp)."""
import sys, os, json
from kit import *
from cast import CAST
OUT = os.path.abspath(f'{HERE}/../../client/public/assets/players'); SK = 2048
def bvh(v, t):
    import bpy; from mathutils.bvhtree import BVHTree; return BVHTree.FromPolygons(v.tolist(), t.tolist())
def rays(tree, o, d, dist): return np.array([tree.ray_cast(a, b, dist)[0] is not None for a, b in zip(o.tolist(), d.tolist())])
def cover_sets():
    """which body faces never show, decided once on the reference body"""
    fn = f'{WORK}/cover.npz'
    if os.path.exists(fn) and os.path.getmtime(fn) > os.path.getmtime(f'{WORK}/kit.npz'): return dict(np.load(fn))
    z = np.load(f'{WORK}/kit.npz'); body = z['body']; Bm = base(); q = Bm['f'][Bm['g'] == 'body']; n = normals(body, tris(q)); p = z['part'][:, 0]; t = z['t']; used = np.unique(q); W = base_weights()
    g = bvh(z['v'], t[np.isin(p[t[:, 0]], (0, 1, 2, 3))]); hid = np.zeros(len(body), bool); hid[used] = rays(g, body[used] + n[used] * 1e-4 - n[used] * .006, n[used], .13)
    foot = W[:, [B[x + s] for x in ('foot', 'toe') for s in 'LR']].sum(1) > .5; hid |= foot
    e, _, _ = edges(q)
    leg = W[:, [B['thighL'], B['thighR'], B['shinL'], B['shinR']]].sum(1) > .5
    for it in range(2): vis = ~hid | (leg if it else False) & False; k = vis[e].any(1); hid2 = hid.copy(); hid2[e[k].ravel()] = False; hid = hid2 | foot
    jn = joints(body)
    for sd, sg in (('L', 1), ('R', -1)): hid |= (body[:, 0] * sg > 0) & (body[:, 1] < jn[f'lowerleg01.{sd}____head'][1] - .062 - .020)
    keep = (~hid)[q].any(1)
    # inner mouth / nostril / eye socket pockets are cheap: keep. Shorts under the shirt:
    s = bvh(z['v'], t[p[t[:, 0]] == 0]); sv = np.where(p == 1)[0]; h = np.zeros(len(p), bool); h[sv] = rays(s, z['v'][sv] - z['n'][sv] * .004, z['n'][sv], .06); e2 = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
    for _ in range(3): k = (~h)[e2].any(1); h[e2[k].ravel()] = False
    kt = ~(h[t].all(1)); r = dict(keep=keep, kt=kt); np.savez(fn, **r); print('body faces kept', keep.sum(), 'of', len(q), 'kit tris', kt.sum(), 'of', len(t)); return r
def field(src, dst, at, k=24):
    """smooth displacement field that carries points near the surface src to the surface dst"""
    d, i = cKDTree(src).query(at, k); s = np.maximum(d[:, :1] * 1.5, .012) + d[:, 3:4] * .5; w = np.exp(-(d / s) ** 2) + 1e-9; w /= w.sum(1, keepdims=True); return at + np.einsum('nk,nkc->nc', w, (dst - src)[i])
def push(v, body, bn, gap, tree=None):
    tree = tree or cKDTree(body); d, i = tree.query(v, 6); h = np.einsum('nkc,nkc->nk', v[:, None] - body[i], bn[i]).max(1) if False else np.einsum('nc,nc->n', v - body[i[:, 0]], bn[i[:, 0]]); near = d[:, 0] < .10; m = np.where(near, np.maximum(gap - h, 0), 0); return m[:, None] * bn[i[:, 0]]
def top4(W):
    i = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, i, 1); w[w < .015] = 0; w /= w.sum(1, keepdims=True); q = np.floor(w * 255 + .5).astype(int); q[:, 0] += 255 - q.sum(1); return i.astype(np.uint8), q.astype(np.uint8)
def ao(tree, v, n, k=40, dist=.22, seed=1):
    r = np.random.default_rng(seed); u, w = r.random(k), r.random(k); z = np.sqrt(1 - u * .96); s = np.sqrt(1 - z * z); L = np.stack([s * np.cos(2 * np.pi * w), s * np.sin(2 * np.pi * w), z], 1); t = nrm(np.cross(n, np.where(np.abs(n[:, :1]) > .9, [[0, 1., 0]], [[1., 0, 0]]))); b = np.cross(n, t); o = v + n * .0025; out = np.zeros(len(v))
    for l in L:
        d = t * l[0] + b * l[1] + n * l[2]
        for j, (a, c) in enumerate(zip(o.tolist(), d.tolist())):
            h = tree.ray_cast(a, c, dist)
            if h[0] is not None: out[j] += 1 - h[3] / dist * .7
    return np.clip(1 - out / k, 0, 1)
def weldn(v, t, extra=None):
    key = np.round(v * 5e4).astype(np.int64); key = key if extra is None else np.concatenate([key, extra[:, None]], 1); _, f, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); return normals(v[f], inv[t])[inv], inv, f
class Atlas:
    """crops of the MakeHuman skin repacked so that faces get most of the pixels"""
    def __init__(s, n): s.n = n; s.items = []; s.x = s.y = s.h = 0
    def rect(s, x, y, w, h, u0, v0, u1, v1): s.items.append((x, y, w, h, u0, v0, u1, v1)); return len(s.items) - 1
    def map(s, k, uv): x, y, w, h, u0, v0, u1, v1 = s.items[k]; return np.stack([(x + (uv[:, 0] - u0) / (u1 - u0) * w) / s.n, 1 - (y + (1 - (uv[:, 1] - v0) / (v1 - v0)) * h) / s.n], 1)
    def image(s, srcs):
        out = np.zeros((s.n, s.n, 3), np.float32)
        for (x, y, w, h, u0, v0, u1, v1), im in zip(s.items, srcs):
            H, W = im.shape[:2]; M = np.array([[(u1 - u0) * W / w, 0, u0 * W], [0, (v1 - v0) * H / h, (1 - v1) * H]], np.float32); c = cv2.warpAffine(im, M, (int(w), int(h)), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE); out[int(y):int(y) + int(h), int(x):int(x) + int(w)] = c
        return out
def nmap(h, k):
    h = h.astype(np.float32)
    """height (float image) -> tangent normal xy"""
    gx = cv2.Sobel(h, cv2.CV_32F, 1, 0, ksize=3) / 8; gy = cv2.Sobel(h, cv2.CV_32F, 0, 1, ksize=3) / 8; return np.stack([-gx * k, gy * k], -1)

@__import__('functools').lru_cache(None)
def beard_mask():
    """(19158,) beard density and (19158,) moustache density on the base mesh, from the reference face"""
    v = morph(gender=1, age=.05, muscle=.6, weight=.5, race=(.33, .33, .33)) * .1; jn = joints(v); W = base_weights(); hd = (W[:, [B['head'], B['jaw'], B['neck']]].sum(1) > .5) & (np.arange(len(v)) < 13380); lo, up = jn['oris05____tail'] if 'oris05____tail' in jn else jn['oris05____head'], jn['oris01____head']; my = (lo[1] + up[1]) / 2; ear = jn['head____head'][2]; x, y, z = np.abs(v[:, 0]), v[:, 1], v[:, 2]; ez = jn['eye.L____head']
    front = np.clip((z - (ear + .012)) / .012, 0, 1); chin = my - .052                          # cheek line rises from the mouth corner to the sideburn
    line = my - .012 + np.clip((x - .030) / .045, 0, 1) * .062; b = np.clip((line - y) / .010, 0, 1) * front * np.clip((y - (chin - .034)) / .018, 0, 1); lip = np.exp(-((x / .029) ** 4 + ((y - my) / .0135) ** 4)); b = b * (1 - lip); n = normals(v, tris(base()['f'][base()['g'] == 'body'])); b *= np.clip((n[:, 1] + 1.25) / .25, 0, 1)
    ms = np.exp(-((x / .032) ** 4)) * np.clip((y - my - .008 + x * .30) / .004, 0, 1) * np.clip((my + .026 - x * .28 - y) / .005, 0, 1) * (z > ez[2]); return b * hd, ms * hd, my
def shoulders(W, v, rig):
    """the deltoid cap stays with the collar bone, so hanging arms do not square the shoulders"""
    W = W.copy()
    for sd in 'LR':
        a, b = rig.J[B['arm' + sd]], rig.J[B['fore' + sd]]; d = b - a; t = ((v - a) @ d) / (d @ d); k = np.clip((t + .1) / .35, 0, 1); k = k * k * (3 - 2 * k); m = W[:, B['arm' + sd]] * (1 - k); W[:, B['arm' + sd]] -= m; W[:, B['clav' + sd]] += m
    return W
def beard_cards(c, v, seed=3):
    """hair cards rooted on the beard area; returns verts, tris, uv (0..1 inside the beard rect)"""
    b, ms, _ = beard_mask(); bd = c['beard']; q = base()['f'][base()['g'] == 'body']; t = tris(q); n = normals(v, t); r = np.random.default_rng(seed); A = np.linalg.norm(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), axis=1); V, T, U = [], [], []; my = joints(v)['oris05____head']; long = bd['kind'] == 'long'
    chin = b * np.exp(-(v[:, 0] / .030) ** 2) * (v[:, 1] > my[1] - .075)
    for mask, cnt, must in ((b, bd['n'], 0), (ms, bd['n'] // 5, 1), *([(chin, 110, 0)] if long else [])):
        p = A * mask[t].mean(1); p /= p.sum(); idx = r.choice(len(t), cnt, p=p); w = r.dirichlet((1, 1, 1), cnt); root = (v[t[idx]] * w[..., None]).sum(1); nn = nrm((n[t[idx]] * w[..., None]).sum(1)); sd = np.sign(root[:, 0] + 1e-6)
        for k in range(cnt):
            chinw = np.exp(-(root[k, 0] / .040) ** 2); L = r.uniform(*bd['len']) * ((.35 + .9 * chinw) if long and not must else 1) * (.36 if must and long else 1); down = np.array([sd[k] * (.95 if must and long else .35 if must else .05), -1, .10 + .25 * chinw]); down = nrm(down + r.normal(size=3) * .10); g = nrm(down - nn[k] * (down @ nn[k]) * (.75 if not long else .55) + nn[k] * (.20 if long else .42)); side = nrm(np.cross(nn[k], g) + r.normal(size=3) * .10); wd = bd['w'] * r.uniform(.7, 1.2) * (.7 if must else 1); S = 4 if long else 2; u0 = r.integers(0, 4) / 4; o = sum(len(x) for x in V); a = []
            for s in range(S):
                f = s / (S - 1); d = nrm(g * (1 - f * .55) + down * f * .55); pt = root[k] + nn[k] * (.0012 - .003 * (s == 0)) + d * L * f + np.array([0, 0, -.012 * chinw * f * f if long else 0]); ww = wd * (1 - .45 * f if not long else 1.05 - .6 * f * f); a += [pt - side * ww / 2, pt + side * ww / 2]; U += [[u0 + .01, 1 - f * .98], [u0 + .24, 1 - f * .98]]
            V.append(np.array(a)); T += [[o + 2 * s, o + 2 * s + 1, o + 2 * s + 3] for s in range(S - 1)] + [[o + 2 * s, o + 2 * s + 3, o + 2 * s + 2] for s in range(S - 1)]
    return np.concatenate(V), np.array(T), np.array(U)
def beard_shells(v, n=4, thick=.0075, res=512):
    """short full beard: layered skins of the jaw with thinning coverage. -> verts, tris, uv in 0..1 (2x2 tiles), normals, rgba texture"""
    b, ms, _ = beard_mask(); q = base()['f'][base()['g'] == 'body']; t = tris(q); m = np.maximum(b, ms); t = t[(m[t] > .03).any(1)]; w, tt, idx = compact(v, t); m = np.clip(smooth(m[idx][:, None], tt, 2, .5)[:, 0], 0, 1); nn = normals(v, tris(q))[idx]; zc = w[:, 2].min() - .02; th = np.arctan2(w[:, 0], w[:, 2] - zc); U = np.stack([(th - th.min()) / np.ptp(th), (w[:, 1] - w[:, 1].min()) / np.ptp(w[:, 1])], 1) * .97 + .015; M = raster_uv(U, tt, np.repeat(m[:, None], 3, 1), res)[0][..., 0]; M = cv2.GaussianBlur(M, (0, 0), 3)
    T = np.zeros((res * 2, res * 2, 4), np.float32); r = np.random.default_rng(12); V, F, UU, N = [], [], [], []; nz = cv2.GaussianBlur(r.normal(size=(res, res)).astype(np.float32), (0, 0), sigmaX=.85, sigmaY=3.2); nz = (nz - nz.mean()) / nz.std(); edge = cv2.GaussianBlur(r.normal(size=(res, res)).astype(np.float32), (0, 0), 7); edge /= edge.std()
    for k in range(n):
        f = k / (n - 1); a, c_ = k % 2, k // 2; cov = np.clip(M * 1.7 - .18 + edge * .10, 0, 1); al = np.clip((nz + 2.0 - 2.3 * f + (cov - 1) * 3.2) * 1.3 + .3, 0, 1) * (cov > .02); sh = .42 + .62 * f + nz * .13; T[(1 - c_) * res:(2 - c_) * res, a * res:(a + 1) * res] = np.dstack([sh, sh, sh, al])
        sm = np.clip(m * 1.4, 0, 1) ** .7; V.append(w + nn * (.0006 + thick * f * sm)[:, None] + np.array([0, -.0035 * f, 0]) * sm[:, None]); F.append(tt + k * len(w)); UU.append((U + [a, c_]) * .5); N.append(nn)
    return np.concatenate(V), np.concatenate(F), np.concatenate(UU), np.concatenate(N), T
def strands(w, h, seed=1):
    """alpha + shade texture of tapering strands, four variants side by side"""
    r = np.random.default_rng(seed); S = 3; A = np.zeros((h * S, w * S), np.float32); C = np.zeros_like(A); q = w * S // 4
    for k in range(4):
        for i in range(46):
            x0 = q * (k + .5) + r.normal() * q * .17; x1 = q * (k + .5) + r.normal() * q * .13; L = r.uniform(.55, 1.) * h * S; tt = np.linspace(0, 1, 40); xs = x0 + (x1 - x0) * tt + np.sin(tt * r.uniform(2, 5) + r.uniform(0, 6)) * q * .035; ys = tt * L; sh = r.uniform(.6, 1.35); P = np.stack([np.clip(xs, q * k + 5, q * (k + 1) - 5), ys], 1)
            for j in range(39): th = max(1, int(round((1 - tt[j] ** 2) * 3.6 * S / 2))); a, b = tuple(P[j].astype(int)), tuple(P[j + 1].astype(int)); cv2.line(A, a, b, 1., th, cv2.LINE_AA); cv2.line(C, a, b, float(sh * (.72 + .5 * tt[j])), th, cv2.LINE_AA)
    return cv2.resize(A, (w, h), interpolation=cv2.INTER_AREA), cv2.resize(C, (w, h), interpolation=cv2.INTER_AREA)
def lin(c): return np.asarray(c, float) ** 2.2
def build(ci):
    import time; t0 = time.time(); c = CAST[ci]; z = np.load(f'{WORK}/kit.npz'); cs = cover_sets(); Bm = base(); bm = Bm['g'] == 'body'; q, qt = Bm['f'][bm], Bm['ft'][bm]
    v = morph(**c['m'], detail=c['d']) * .1; used = np.unique(q); y0 = v[used, 1].min(); s = c['height'] / (v[used, 1].max() - y0); v = (v - [0, y0, 0]) * s; bn = normals(v, tris(q)); W = base_weights(); btree = cKDTree(v[used])
    # ----- kit -----
    kv, kt, kuv, part, side = z['v'], z['t'][cs['kt']], z['uv'], z['part'][:, 0], z['part'][:, 1]; K = field(z['body'][used], v[used], kv); _, inv, first = weldn(kv, kt, part); K = K[first]; pt = part[first]; kt_w = inv[kt]; gap = np.array([.0065, .0095, .0028, .004, 0, .0035, .0012, .008])[pt]
    for it in range(6):
        K0 = K; K = K + push(K, v[used], bn[used], gap, btree) * (pt != 4)[:, None]; D = smooth(K - K0, kt_w, 2, .5, (pt < 2) * 1.); K = K0 + np.where((pt < 2)[:, None], D, K - K0)
    K = K + push(K, v[used], bn[used], gap * .8, btree) * (pt != 4)[:, None]
    sh, so = pt == 0, pt == 1; kn = normals(K, kt_w)      # jersey stays outside the shorts
    for it in range(3): d, i = cKDTree(K[so]).query(K[sh]); h = np.einsum('nc,nc->n', K[sh] - K[so][i], kn[so][i]); m = np.where(d < .05, np.maximum(.007 - h, 0), 0); K[sh] += kn[so][i] * m[:, None]
    # boots touch the ground: soles at y = 0
    low = K[pt == 4][:, 1].min()
    KW = knn_transfer(v[used], W[used], K, 6, 1.5); ix = lambda *n: [B[a] for a in n]; fing = [i for i, n_ in enumerate(NAMES) if n_[:2] in ('th', 'ix', 'md', 'rg', 'pk') and n_[2] in '123']
    m = pt == 0; th = KW[:, ix('thighL', 'thighR')].copy(); KW[np.ix_(m, ix('thighL', 'thighR'))] = th[m] * .45; KW[m, B['hips']] += th[m].sum(1) * .55
    lo = np.clip(((.0 + z['body'][used, 1].min()) - 0) * 0, 0, 0)
    m = (pt == 0) | (pt == 1); KW[m] = smooth(KW, kt_w, 6, .5)[m]; m = pt == 1; KW[np.ix_(m, ix('spine1', 'spine2', 'chest'))] *= .3
    m = np.isin(pt, (3, 4)); sd_ = side[first]
    for sd, k in (('L', 1), ('R', 2)):
        mm = m & (sd_ == k); f, tt = v[used][:, 0] * 0, 0; J = joints(v / s) if False else None
    rig = Rig(v)
    for sd, k in (('L', 1), ('R', 2)):
        mm = m & (sd_ == k); a, tpos = rig.J[B['foot' + sd]], rig.J[B['toe' + sd]]; zt = (K[mm][:, 2] - (tpos[2] - .012)) / .03; wt = np.clip(zt * .5 + .5, 0, 1); wt = wt * wt * (3 - 2 * wt); KW[mm] = 0; KW[mm, B['toe' + sd]] = wt; KW[mm, B['foot' + sd]] = 1 - wt
        sh_ = np.clip((K[mm][:, 1] - a[1] + .01) / .05, 0, 1) * .35 * (K[mm][:, 2] < a[2] + .03); KW[mm, B['shin' + sd]] = sh_; KW[mm, B['foot' + sd]] = np.maximum(KW[mm, B['foot' + sd]] - sh_, 0)
        mm = (pt == 2) & (sd_ == k); KW[mm, B['toe' + sd]] = 0
    KW /= np.maximum(KW.sum(1, keepdims=True), 1e-9); KW = shoulders(KW, K, rig); Kn = normals(K, kt_w)
    # ----- skin -----
    kq, kqt = q[cs['keep']], qt[cs['keep']]; u, iv = np.unique(np.stack([kq.ravel(), kqt.ravel()], 1), axis=0, return_inverse=True); st = tris(iv.reshape(-1, 4)); si = u[:, 0]; suv = Bm['vt'][u[:, 1]]; sv, sn, sw = v[si], bn[si], shoulders(W[si], v[si], rig)
    def labels(suv, sv, sw):      # 0 head, 1 hand, 2 arm, 3 leg, 4 neck; +5 on the right
        hw = sw[:, [i for i, n_ in enumerate(NAMES) if n_[:2] in ('ha', 'th', 'ix', 'md', 'rg', 'pk') and n_[:5] not in ('hair1', 'hair2', 'hair3', 'thigh')]].sum(1) > .35; hd = (suv[:, 0] > .625) & (suv[:, 1] > .14); arm = (np.abs(sv[:, 0]) > .23 * c['height'] / 1.8) & (sv[:, 1] > c['height'] * .5); leg = sv[:, 1] < c['height'] * .5
        l = np.where(hw, 1, np.where(hd, 0, np.where(arm, 2, np.where(leg, 3, 4)))); return np.where((sv[:, 0] <= 0) & (l > 0) & (l < 4), l + 5, l)
    lab = labels(suv, sv, sw); tl = lab[st]; tl = np.where(tl[:, 1] == tl[:, 2], tl[:, 1], tl[:, 0]); key, inv_ = np.unique(np.stack([st.ravel(), np.repeat(tl, 3)], 1), axis=0, return_inverse=True)      # every triangle lies in exactly one chart
    st = inv_.ravel().reshape(-1, 3); lab = key[:, 1]; k_ = key[:, 0]; si, suv, sv, sn, sw = si[k_], suv[k_], sv[k_], sn[k_], sw[k_]; hd, neck = lab == 0, lab == 4; hands, arm, leg = [(lab == i) | (lab == i + 5) for i in (1, 2, 3)]; L = lab < 5
    At = Atlas(SK); nuv = np.zeros_like(suv); X = 1124
    from scipy.sparse.csgraph import connected_components
    ed_ = np.concatenate([st[:, [0, 1]], st[:, [1, 2]]]); cc = connected_components(sp.coo_matrix((np.ones(len(ed_)), (ed_[:, 0], ed_[:, 1])), (len(suv),) * 2), False)[1]; ids, cnt = np.unique(cc, return_counts=True); face = ids[np.argmax([((cc == i) & hd).sum() for i in ids])]; bx = {i: (suv[cc == i].min(0) - .004, suv[cc == i].max(0) + .004) for i in ids}
    def put_(i, x, y, w, h): k = At.rect(x, y, w, h, bx[i][0][0], bx[i][0][1], bx[i][1][0], bx[i][1][1]); m = cc == i; nuv[m] = At.map(k, suv[m])
    dens = {i: {0: .55, 1: 1.5, 2: 1., 3: .85, 4: .8}[int(lab[cc == i][0]) % 5] for i in ids}; rest = sorted([i for i in ids if i != face], key=lambda i: -(bx[i][1][1] - bx[i][0][1]) * dens[i])
    def shelf(z_):
        x = y = rh = 0; out = []
        for i in rest:
            w, h = [max(8, int(d_ * SK * dens[i] * z_)) for d_ in bx[i][1] - bx[i][0]]
            if x + w > 924: x = 0; y += rh + 6; rh = 0
            if w > 924 or y + h > 1740: return None
            out.append((i, X + x, y, w, h)); x += w + 6; rh = max(rh, h)
        return out
    z_ = 4.
    while shelf(z_) is None: z_ *= .97
    put_(face, 0, 0, 1120, 2048)
    for r_ in shelf(z_): put_(*r_)
    print('  atlas', len(ids), 'islands, limb density', round(z_, 2), 'x source')
    ep = proxy('eyes_high-poly'); ei, et, eu = pmesh(ep); EV = fit(ep, v * 1.); EV = EV[ei]; E0 = At.rect(X, 1746, 300, 300, 0, 0, .54, .54)
    keepe = ~((eu[et][..., 0].min(1) > .85) & (eu[et][..., 1].max(1) < .14)); parts = []
    for sd, sg in (('L', 1), ('R', -1)):
        f = et[keepe & (EV[et[:, 0], 0] * sg > 0)]; a, f, idx = compact(EV, f); cen = rig.J[B['eye' + sd]]; uu = eu[idx]; uu = uu - uu.mean(0) + .27; uu[:, 0] = np.clip(uu[:, 0], .005, .535); n_ = nrm(a - cen); w = np.zeros((len(a), NB)); w[:, B['eye' + sd]] = 1; parts.append((a, f, At.map(E0, uu), n_, w))
    lipm = 0
    allv = [sv] + [p[0] for p in parts]; o = np.cumsum([0] + [len(a) for a in allv]); SV = np.concatenate(allv); ST = np.concatenate([st] + [p[1] + o[k + 1] for k, p in enumerate(parts)]); SU = np.concatenate([nuv] + [p[2] for p in parts]); SN = np.concatenate([sn] + [p[3] for p in parts]); SW = np.concatenate([sw] + [p[4] for p in parts]); eye = np.arange(len(SV)) >= len(sv)
    # ----- hair, brows, lashes -----
    H = []; hu0 = lambda uv, r: np.stack([r[0] + uv[:, 0] * (r[2] - r[0]), r[1] + uv[:, 1] * (r[3] - r[1])], 1); HR = dict(hair=(0, .25, 1, 1), brow=(0, .002, .25, .25), lash=(.25, .002, .5, .25), beard=(.502, .002, 1, .246))
    def tex(kind, nm, dye=False): return rgba(f'{ARA}/textures/{kind}_{nm}{"_dye" if dye else ""}.png')
    def hadd(p, r, wfn=None, lift=0):
        i, t_, uu = pmesh(p); a = fit(p, v)[i]; n_ = weldn(a, t_)[0]; hc_ = rig.J[B['head']] + [0, .09, .0]; rad = nrm(a - hc_); far_ = np.clip((np.linalg.norm(a - hc_, axis=1) - .135) / .03, 0, 1)[:, None]; n_ = nrm(n_ * np.where((n_ * rad).sum(1, keepdims=True) < 0, 1 - 2 * (1 - far_), 1) * (.45 + .55 * far_) + rad * .75 * (1 - far_)) if r == 'hair' else n_; w = knn_transfer(v[used], W[used], a, 4, 2); H.append([a + n_ * lift, t_, hu0(uu % 1 if False else uu, HR[r]), n_, w, r])
    hadd(proxy('eyebrows_' + c['brow']), 'brow', lift=.0006); hadd(proxy('eyelashes_eyelashes01'), 'lash')
    if c['hair']: hadd(proxy('hair_' + c['hair']), 'hair')
    shell = None
    if c.get('beard', {}).get('kind') == 'full': a_, t_, u_, n_, shell = beard_shells(v); H.append([a_, t_, hu0(u_, HR['hair']), n_, knn_transfer(v[used], W[used], a_, 4, 2), 'beard'])
    elif c.get('beard'): bv_, bt_, bu_ = beard_cards(c, v); wj = knn_transfer(v[used], W[used], bv_, 6, 1.5); H.append([bv_, bt_, hu0(bu_, HR['beard']), nrm(knn_transfer(v[used], bn[used], bv_, 6, 1) + [0, .25, .2]), wj, 'beard'])
    hrig = None
    for h in H:
        if h[5] == 'hair':
            h[4][:] = 0; h[4][:, B['head']] = 1; nk = rig.J[B['head']]; back = np.clip((nk[1] + .035 - h[0][:, 1]) / .10, 0, 1) * .0
            if c['hair'].startswith('pony'):
                tl = h[0][:, 2] < nk[2] - .118; a = h[0][tl]; top = a[a[:, 1].argmax()]; ylo = a[:, 1].min(); ln = top[1] - ylo; j = [top - [0, .01 + ln * f, 0] + [0, 0, .0] for f in (0, .33, .66)]; j = np.array([[0, x[1], a[np.abs(a[:, 1] - x[1]) < .05][:, 2].mean()] for x in j]); hrig = j; f = np.clip((top[1] - .02 - h[0][:, 1]) / ln, 0, 1) * 3; f = np.where(tl & (h[0][:, 2] < nk[2] - .118), f, 0)
                for b_, k in (('hair1', 0), ('hair2', 1), ('hair3', 2)): h[4][:, B[b_]] = np.clip(1 - np.abs(f - (k + 1)), 0, 1) if k < 2 else np.clip(f - 2, 0, 1)
                h[4][:, B['head']] = np.clip(1 - f, 0, 1)
    rig = Rig(v, hrig)
    HV = np.concatenate([h[0] for h in H]); o = np.cumsum([0] + [len(h[0]) for h in H]); HT = np.concatenate([h[1] + o[k] for k, h in enumerate(H)]); HU = np.concatenate([h[2] for h in H]); HN = np.concatenate([h[3] for h in H]); HW = np.concatenate([h[4] for h in H]); hk = np.concatenate([np.full(len(h[0]), dict(brow=1, lash=2, hair=0, beard=3)[h[5]]) for h in H])
    # ----- ambient occlusion in the bind pose -----
    occ = bvh(np.concatenate([SV, K]), np.concatenate([ST, kt_w[np.isin(pt[kt_w[:, 0]], (0, 1, 2, 3))] + len(SV)])); aos = ao(occ, SV, SN, 28); aos[eye] = np.maximum(aos[eye], .45) * .9; aok = ao(occ, K, Kn, 28)
    aok = smooth(aok[:, None], kt_w, 1, .5)[:, 0]; kinv = inv
    # cloth freedom: hems and sleeve ends move most
    J = rig.J; hem = K[pt == 0][:, 1].min(); fr = np.zeros(len(K)); ms = pt == 0; fr[ms] = np.clip(1 - (K[ms][:, 1] - hem) / .34, 0, 1) ** 1.3
    for sd in 'LR': a, b = J[B['arm' + sd]], J[B['fore' + sd]]; tt = ((K - a) @ nrm(b - a)) / np.linalg.norm(b - a); m = ms & (np.sign(K[:, 0]) == np.sign(a[0])) & (np.abs(K[:, 0]) > np.abs(a[0]) * .9); fr[m] = np.maximum(fr[m], np.clip((tt[m] - .25) / .6, 0, 1) * .75)
    ms = pt == 1; hy = K[ms][:, 1]; fr[ms] = np.clip(1 - (hy - hy.min()) / .26, 0, 1) * .8
    # ----- write -----
    kpart = part; colk = np.stack([aok[inv] * 255, fr[inv] * 255, kpart * 30, side * 100], 1); cols = np.stack([aos * 255, np.zeros(len(SV)), eye * 255, np.zeros(len(SV))], 1); colh = np.stack([np.where(hk == 3, 120 if c.get('beard', {}).get('kind') == 'full' else 215, 255), np.zeros(len(HV)), hk * 60, np.zeros(len(HV))], 1)
    def grp(t, lab, order): l = lab[t].max(1) if lab.dtype != bool else lab[t].all(1).astype(int); return [t[l == g] for g in order]
    hdw = SW[:, ix('head', 'jaw', 'eyeL', 'eyeR', 'lidL', 'lidR')].sum(1) + SW[:, B['neck']] * .5; ghead = (hdw[ST] > .32).all(1); hw_ = SW[:, ix('handL', 'handR') + fing].sum(1); ghand = (hw_[ST] > .5).all(1) & ~ghead
    # first person hides the head: close the neck with a dark lid
    ne = lambda t: set(map(tuple, np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]))); body_, head_ = ST[~ghead & ~ghand], ST[ghead]; eb, eh = ne(body_), ne(head_); br = [(a, b) for a, b in eb if (b, a) in eh]; bv = np.unique(np.array(br)); cen = SV[bv].mean(0) - [0, .012, 0]; lid = np.array([[b, a, len(SV)] for a, b in br])
    SV = np.concatenate([SV, cen[None]]); SN = np.concatenate([SN, [[0, 1., 0]]]); SU = np.concatenate([SU, SU[bv].mean(0)[None]]); SW = np.concatenate([SW, SW[bv].mean(0)[None]]); cols = np.concatenate([cols, [[40, 0, 0, 0]]]); print('  neck lid', len(lid))
    Sg = [ST[ghead], np.concatenate([ST[~ghead & ~ghand], lid]), ST[ghand]]; kp = part[kt[:, 0]]; Kg = [kt[kp == 6], kt[np.isin(kp, (0, 1, 2, 3, 4))], kt[kp == 5]]
    meshes = dict(skin=(SV, SN, SU, SW, cols, Sg), kit=(K[inv], Kn[inv], kuv, KW[inv], colk, Kg), hair=(HV, HN, HU, HW, colh, [HT]))
    head = dict(id=ci, name=c['name'], height=c['height'], J=np.round(rig.J, 5).tolist(), C=np.round(rig.C, 6).tolist(), off=np.round(rig.off, 5).tolist(), leg=rig.leg, sole=float(rig.sole), low=float(low), mesh={}); blob = bytearray()
    def put(a): o = len(blob); blob.extend(a.tobytes()); blob.extend(b'\0' * (-len(blob) % 4)); return [o, a.size]
    for n, (V, N, U, Wt, Co, G) in meshes.items():
        uq = np.unique(np.concatenate(G)); rm = np.zeros(len(V), int); rm[uq] = np.arange(len(uq)); i4, w4 = top4(Wt[uq]); head['mesh'][n] = dict(nv=len(uq), pos=put(V[uq].astype('<f4')), nrm=put(N[uq].astype('<f4')), uv=put(U[uq].astype('<f4')), si=put(i4), sw=put(w4), col=put(np.clip(Co[uq], 0, 255).astype(np.uint8)), groups=[put(rm[g].astype('<u4')) for g in G])
    json.dump(head, open(f'{WORK}/c{ci}.json', 'w')); open(f'{WORK}/c{ci}.bin', 'wb').write(blob); print(c['name'], {n: (m[0].shape[0], [len(g) for g in m[5]]) for n, m in meshes.items()}, round(time.time() - t0, 1), 's')
    bm_, mm_, _ = beard_mask(); hmk = np.concatenate([np.stack([bm_[si], mm_[si], np.zeros(len(si))], 1), np.zeros((len(SV) - len(si), 3))]); textures(c, At, H, HR, tex, raster_uv(SU, ST, hmk, SK)[0], shell, raster_uv(SU, ST, hmk, SK)[1]); np.savez_compressed(f'{WORK}/prev{ci}.npz', SV=SV, ST=ST, SU=SU, SN=SN, KV=K[inv], KT=kt, KU=kuv, KN=Kn[inv], KP=part, HV=HV, HT=HT, HU=HU, HN=HN, SW=SW, KW=KW[inv], HW=HW)
def webp(fn, im, q):
    from PIL import Image; os.makedirs(os.path.dirname(fn), exist_ok=True); Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).save(fn, quality=q, method=6); return os.path.getsize(fn)
def textures(c, At, H, HR, tex, hmask, shell=None, used=None):
    src = cv2.imread(f"{ARA}/textures/skin_{c['skin']}.jpg").astype(np.float32)[..., ::-1]; bare = None
    eye = rgba(f"{ARA}/textures/eyes_{c['eye']}.png")[..., :3].astype(np.float32); hsv = cv2.cvtColor(eye / 255, cv2.COLOR_RGB2HSV); warm = (hsv[..., 0] < 40) & (hsv[..., 1] > .35); hsv[..., 1] *= .72; hsv[..., 0] = np.where(warm & (c['eye'] != 'lightblue'), 23, hsv[..., 0]); hsv[..., 1] = np.where(warm, hsv[..., 1] * .85, hsv[..., 1]); eye = cv2.cvtColor(hsv, cv2.COLOR_HSV2RGB) * 255 * (.86 if c['eye'] in ('lightblue',) else 1.12)
    im = At.image([src] * (len(At.items) - 1) + [eye]); body = np.ones(im.shape[:2], bool); x, y, w, h = At.items[-1][:4]; body[y:y + h, x:x + w] = False; tone = np.array(c['tone']); g = im.mean(-1, keepdims=True); a = im * tone; g2 = a.mean(-1, keepdims=True); a = g2 + (a - g2) * c.get('sat', 1.); im = np.where(body[..., None], a, im)
    if c.get('stubble'):
        r_ = np.random.default_rng(9); fz = cv2.GaussianBlur(r_.normal(size=im.shape[:2]).astype(np.float32), (0, 0), 1.2) * 2.6; big = cv2.resize(r_.normal(size=(64, 64)).astype(np.float32), (SK, SK), interpolation=cv2.INTER_CUBIC); mk = np.maximum(hmask[..., 0], hmask[..., 1]); mk = cv2.GaussianBlur(mk, (0, 0), 5); mk = np.clip(mk * 1.25 + big * .10 * (mk > .02) - .08, 0, 1) * c['stubble'] * np.clip(.72 + fz * .30, 0, 1.25); hc = np.array(c['haircol']) ** .4545 * 255; im = im * (1 - np.clip(mk, 0, .95)[..., None]) + hc * np.clip(mk, 0, .95)[..., None]
    lum = im.mean(-1) / 255; r = np.random.default_rng(c['id']); pores = cv2.GaussianBlur(r.normal(size=lum.shape).astype(np.float32), (0, 0), 1.1) * 2.2; p2 = cv2.GaussianBlur(r.normal(size=lum.shape).astype(np.float32), (0, 0), 2.4) * 4; hp = lum - cv2.GaussianBlur(lum, (0, 0), 5); lo = cv2.GaussianBlur(lum, (0, 0), 3) - cv2.GaussianBlur(lum, (0, 0), 14)
    hgt = np.clip(hp, -.08, .08) * 5.5 + np.clip(lo, -.1, .1) * 3.0 + pores * .055 + p2 * .03; n = nmap(hgt, 2.6 if c['m'].get('age', 0) < .4 else 2.7); n[~body] = 0; sat = (im.max(-1) - im.min(-1)) / np.maximum(im.max(-1), 1)
    rough = .56 + pores * .03 - np.clip(-hp * 3, -.05, .1) + np.clip(lo * 1.2, -.08, .08); rough[~body] = .06; N = np.dstack([n * 127 + 128, rough * 255]); N = cv2.resize(N, (1024, 1024), interpolation=cv2.INTER_AREA)
    im = im * (1 + pores[..., None] * .018 + p2[..., None] * .012) if True else im; 
    if used is not None:      # no background colour may bleed over the seams, not even in the small mip levels
        u8 = cv2.erode(used.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0; im = dilate(im.astype(np.float32), u8, 24); hole = cv2.dilate(u8.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=24) == 0; im[hole] = im[u8 & body].mean(0)
    a = webp(f"{OUT}/c{c['id']}_skin.webp", im, 88); b = webp(f"{OUT}/c{c['id']}_skin_n.webp", N, 82)
    S = 1024; T = np.zeros((int(S * 4 / 3), S, 4), np.float32); th = T.shape[0]
    def paste(img, r, col=None):
        x0, y0, x1, y1 = int(r[0] * S), int((1 - r[3]) * th), int(r[2] * S), int((1 - r[1]) * th); q = cv2.resize(img.astype(np.float32), (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA); T[y0:y1, x0:x1] = q
    if c['hair']:
        d = tex('hair', c['hair'], True).astype(np.float32); l = d[..., :3].mean(-1) / 255; m = d[..., 3] > 128; l = l / max(np.percentile(l[m], 60), .02) if m.any() else l; yy = np.linspace(0, 1, d.shape[0])[:, None]; cst = (np.array(c['haircol']) ** .4545); ctp = np.array(c['hairtip']) ** .4545; l = np.clip(l, 0, 2.2); hp = l - cv2.GaussianBlur(l.astype(np.float32), (0, 0), 6); rn = np.random.default_rng(4).normal(size=l.shape).astype(np.float32); l = np.clip(l + hp * 1.6 + cv2.GaussianBlur(rn, (0, 0), 1.0) * .22, 0, 2.4)[..., None]; col = cst * (.34 + .66 * l); hi = np.clip(l - 1.05, 0, 1); col = col * (1 - hi * .5) + ctp * hi * .5
        d[..., :3] = np.clip(col, 0, 1) * 255; paste(d, HR['hair'])
    br = tex('eyebrows', c['brow']).astype(np.float32); bc = np.array(c['haircol']) ** .4545 * 255 * .8; bc = np.minimum(bc, [150, 146, 140] if c['id'] == 5 else [96, 80, 72]); br[..., 3] *= .86; br[..., :3] = bc; paste(br, HR['brow']); la = tex('eyelashes', 'eyelashes01').astype(np.float32); la[..., :3] = 22; la[..., 3] *= .8; paste(la, HR['lash'])
    if shell is not None: hc = np.array(c['haircol']) ** .4545 * 255; paste(np.dstack([np.clip(hc * shell[..., :3] * 1.15, 0, 255), shell[..., 3:] * 255]), HR['hair'])
    elif c.get('beard'):
        x0, y0, x1, y1 = [int(q) for q in (HR['beard'][0] * S, (1 - HR['beard'][3]) * th, S, (1 - HR['beard'][1]) * th)]; sa, sc_ = strands(x1 - x0, y1 - y0); hc = np.array(c['haircol']) ** .4545 * 255; T[y0:y1, x0:x1, 3] = np.clip(sa * (1.25 if c['beard']['kind'] == 'long' else 1.3), 0, 1) * 255; T[y0:y1, x0:x1, :3] = np.clip(hc * (.55 + .5 * sc_[..., None] / np.maximum(sa, .2)[..., None]), 0, 255)
    A = T[..., 3]; rgb = T[..., :3] * (A[..., None] > 8); mm = (A > 60).astype(np.float32); bl = cv2.blur(rgb * mm[..., None], (31, 31)) / np.maximum(cv2.blur(mm, (31, 31)), 1e-3)[..., None]; rgb = np.where(mm[..., None] > 0, rgb, bl); d_ = webp(f"{OUT}/c{c['id']}_hair.webp", np.dstack([rgb, A]), 84); print('  textures', a, b, d_)
if __name__ == '__main__':
    for i in ([int(x) for x in sys.argv[1:]] or range(6)): build(i)
