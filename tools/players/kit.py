"""Assembles the complete kit on the reference body: low meshes with atlas UVs, baked fold normals, ambient occlusion inputs. -> work/kit.npz + work/kit_*.png
Parts: 0 shirt, 1 shorts, 2 sock, 3 boot, 4 stud, 5 glove (keeper), 6 wrap (wrist), 7 armband"""
from garments import *
AT = 2048
RECT = dict(front=(0, .5, .5, 1), back=(.5, .5, 1, 1), sfront=(0, .2, .32, .5), sback=(.32, .2, .64, .5), sleeve=(.64, .36, 1, .5), sock=(.64, .10, .80, .36), boot=(.80, .10, 1, .36), glove=(0, 0, .26, .2), wrap=(.26, 0, .60, .2), stud=(.62, .02, .66, .06), band=(.68, .01, .98, .09))
def raster_uv(uv, t, attr, n=AT):
    """rasterise per-vertex attributes (3 channels) in UV space -> (n,n,3) float, mask"""
    import mhlib; mhlib._L = mhlib._L or mhlib._lib(); L = mhlib._L; P = lambda a, c: a.ctypes.data_as(ctypes.POINTER(c)); s = np.zeros((len(uv), 3), np.float32); s[:, 0] = uv[:, 0] * n; s[:, 1] = (1 - uv[:, 1]) * n; out = np.zeros((n, n, 3), np.float32); zb = np.full((n, n), 1e9, np.float32); a = np.ascontiguousarray(attr, np.float32); t = np.ascontiguousarray(t, np.int32); u = np.zeros((len(uv), 2), np.float32)
    L.raster(P(s, ctypes.c_float), P(a, ctypes.c_float), P(u, ctypes.c_float), P(t, ctypes.c_int), len(t), None, 0, 0, P(out, ctypes.c_float), P(zb, ctypes.c_float), n, n, 0, ctypes.c_float(0)); return out, zb < 1e8
def dilate(im, m, it=10):
    im = im.copy(); m = m.copy(); k = np.ones((3, 3), np.uint8)
    for _ in range(it):
        g = cv2.blur(im * m[..., None].astype(np.float32), (3, 3)); w = cv2.blur(m.astype(np.float32), (3, 3)); nm = cv2.dilate(m.astype(np.uint8), k) > 0; new = nm & ~m; im[new] = (g / np.maximum(w, 1e-6)[..., None])[new]; m = nm
    return im
class Out:
    def __init__(s): s.v, s.t, s.uv, s.part, s.hv, s.n = [], [], [], [], [], 0
    def add(s, v, t, uv, part, side=0): s.v.append(v); s.t.append(t + s.n); s.uv.append(uv); s.part.append(np.stack([np.full(len(v), part), np.full(len(v), side)], 1)); s.n += len(v)
def cyl_uv(v, q, a, b, back, rect, vr=None):
    """cylindrical unwrap of a tube around axis a->b, seam at direction `back`; per-corner fix at the seam. -> unwelded v idx, tris, uv"""
    d = nrm(b - a); z = nrm(np.array(back, float) - d * (np.array(back, float) @ d)); x = np.cross(d, z); r = v - a; ang = np.arctan2(r @ x, r @ z); h = r @ d; u = ang / (2 * np.pi) % 1; cu = u[q].copy(); c = cu.max(1) - cu.min(1) > .5; cu[c] = np.where(cu[c] < .5, cu[c] + 1, cu[c]); hv = h[q]
    lo, hi = (h.min(), h.max()) if vr is None else vr; x0, y0, x1, y1 = rect; p = .003; U = np.stack([x0 + p + cu * (x1 - x0 - 2 * p) / max(1., cu.max()), y1 - p - (hv - lo) / (hi - lo) * (y1 - y0 - 2 * p)], -1).reshape(-1, 2); U[:, 0] = np.minimum(U[:, 0], x1 + (x1 - x0) * .1)
    k = np.concatenate([q.reshape(-1, 1), np.round(U * 1e6).astype(np.int64)], 1); un, inv = np.unique(k, axis=0, return_inverse=True); return un[:, 0], inv.ravel().reshape(q.shape), un[:, 1:] / 1e6
def tidy(V, Q, w):
    """straighten the hems: the simulated edge keeps its waves but loses curls"""
    L = loops(Q); V = V.copy(); allb = np.concatenate(L)
    for l in L:
        P = V[l]; 
        for _ in range(14): P = P * .5 + (np.roll(P, 1, 0) + np.roll(P, -1, 0)) * .25
        V[l] = P
    d = cKDTree(V[allb]).query(V)[0]; m = np.clip(1.3 - d / w, 0, 1); m[allb] = 0; return smooth(V, Q, 40, .6, m)
def main():
    z = np.load(f'{WORK}/cloth.npz'); body = z['body']; jn = joints(body); Bm = base(); bq = Bm['f'][Bm['g'] == 'body']; W = base_weights(); O = Out(); hn = np.zeros((AT, AT, 3), np.float32); hm = np.zeros((AT, AT), bool); info = {}
    def bake(uv_hi, t, v):
        nonlocal hn, hm; a, m = raster_uv(uv_hi, t, normals(v, t)); hn[m] = a[m]; hm |= m
    # ---- jersey ----
    for nm in ('shirt', 'shorts'):
        q1, v1, V2, Q2 = z[nm + '_q1'], z[nm + '_v1'], z[nm + '_v'], z[nm + '_q']; V2 = tidy(V2, Q2, .030 if nm == 'shorts' else .016); v1 = V2[:len(v1)].copy(); v0 = smooth(z[nm + '_v0'][:len(v1)], q1, 4); q0n = len(q1); fc = v0[q1].mean(1); n0 = normals(v0, tris(q1)); fn = nrm(n0[q1].mean(1)); lab = np.where(fn[:, 2] > 0, 0, 1)
        if nm == 'shirt':
            for k, (sd, sg) in enumerate((('L', 1), ('R', -1))):
                a, b = jn[f'upperarm01.{sd}____head'], jn[f'lowerarm01.{sd}____head']; d = nrm(b - a); lab[(((fc - a) @ d) > .035) & (fc[:, 0] * sg > a[0] * sg)] = 2 + k
        e, fe, _ = edges(q1); import scipy.sparse as S
        A = S.coo_matrix((np.ones(fe.size), (np.repeat(np.arange(q0n), 4), fe.ravel())), (q0n, len(e))); A = (A @ A.T).tocsr()
        for _ in range(12):      # clean the panel borders
            cnt = np.stack([np.asarray(A @ (lab == l).astype(float)).ravel() for l in range(4)], 1); cnt[np.arange(q0n), lab] += .5; new = cnt.argmax(1); new = np.where((lab >= 2) | (new >= 2), lab, new); lab = new
        inv2 = np.zeros((len(V2), 2)); f2l = np.repeat(np.arange(q0n), 4)        # subdiv order: 4 children per face
        for l in range(4):
            fs = q1[lab == l]
            if not len(fs): continue
            if l < 2: uv, t, idx = unwrap(v0, tris(fs), right=(1 if l == 0 else -1, 0, 0)); rect = RECT[('front', 'back')[l] if nm == 'shirt' else ('sfront', 'sback')[l]]; 
            if l < 2:
                uv, sc = place(uv, rect); info[f'{nm}{l}'] = sc; O.add(v1[idx], t, uv, 0 if nm == 'shirt' else 1); full = np.zeros((len(v1), 2)); full[idx] = uv; quv = full[fs]; vi = fs
            else:
                sd = 'LR'[l - 2]; a, b = jn[f'upperarm01.{sd}____head'], jn[f'lowerarm01.{sd}____head']; r = RECT['sleeve']; mid = (r[0] + r[2]) / 2; rect = (r[0], r[1], mid - .004, r[3]) if l == 2 else (mid + .004, r[1], r[2], r[3])
                idx, tq, uv = cyl_uv(v1, fs, a, b, (0, -1, 0), rect); uv[:, 0] = np.minimum(uv[:, 0], rect[2]); O.add(v1[idx], tris(tq), uv, 0, l - 1); quv = uv[tq]
            # hi-res children: bilinear uv of the parent quad (corner k child = [vk, edge k, centre, edge k-1])
            ch = Q2.reshape(4, q0n, 4) if False else Q2.reshape(q0n, 4, 4); sel = ch[lab == l]; c = quv; m = c.mean(1, keepdims=True); hu = np.stack([np.stack([c[:, k], (c[:, k] + c[:, (k + 1) % 4]) / 2, m[:, 0], (c[:, k] + c[:, (k + 3) % 4]) / 2], 1) for k in range(4)], 1).reshape(-1, 2); hv = V2[sel.reshape(-1)]; hnn = normals(V2, tris(Q2))[sel.reshape(-1)]; a_, m_ = raster_uv(hu, tris(np.arange(len(hu)).reshape(-1, 4)), hnn); hn[m_] = a_[m_]; hm |= m_
    # ---- socks: lower leg skin pushed out, with a folded cuff ----
    vs = smooth(body, bq, 3, .4); n = normals(body, tris(bq))
    for k, sd in enumerate('LR'):
        kn, an = jn[f'lowerleg01.{sd}____head'], jn[f'foot.{sd}____head']; sg = 1 if sd == 'L' else -1; w = W[:, B['shin' + sd]] + W[:, B['foot' + sd]] + W[:, B['thigh' + sd]]; top = kn[1] - .062; q = bq[(body[bq][..., 1] < top + .005).all(1) & (body[bq][..., 0] * sg > 0).all(1) & (body[bq][..., 1] > an[1] - .035).all(1) & (W[bq][..., B['toe' + sd]] < .2).all(1)]
        v, q, idx = compact(vs, q); nn = n[idx]; y = v[:, 1]; front = np.clip(nn[:, 2], 0, 1); sh = np.exp(-((y - (kn[1] - .20)) / .085) ** 4)       # shin pad under the sock
        cuff = 1 / (1 + np.exp(-(y - (top - .038)) / .0016)); L = max(loops(q), key=lambda x: v[x][:, 1].mean()); v = v + nn * (.0032 + .0042 * front * sh + .0030 * cuff)[:, None]; v[L, 1] = top; v[L] -= nn[L] * .0065        # the top edge tucks back in
        s = .0; i, tq, uv = cyl_uv(v, q, kn, an, (0, 0, -1), RECT['sock'], (.05, np.linalg.norm(an - kn) + .035)); O.add(v[i], tris(tq), uv, 2, k + 1)
        if k == 0: bake(uv, tris(tq), v[i])
    # ---- boots ----
    p = proxy('shoes_shoes05'); si, st, su = pmesh(p); SV = fit(p, body / .1) * .1; cx = SV[si]; tc = cx[st].mean(1); keepf = ~((su[st][..., 0].min(1) > .77) & (su[st][..., 1].max(1) < .16)); lowy = body[bodymesh()[0]][:, 1].min()
    for k, (sd, sg) in enumerate((('L', 1), ('R', -1))):
        f = st[keepf & (tc[:, 0] * sg > 0)]; v, t, idx = compact(cx, f); u = su[idx]; an = jn[f'foot.{sd}____head']; c = np.array([an[0], v[:, 1].min(), 0]); r = v - c; h = r[:, 1]; H = h.max()
        if k == 0: uv = u.copy(); lo, hi = uv.min(0), uv.max(0)
        # slimmer, lower football boot: pull in the bulk, tighter collar, thin sole plate
        r[:, 0] *= .93; r[:, 2] = np.where(r[:, 2] > 0, r[:, 2] * .965, r[:, 2] * .95); toe = np.clip((r[:, 2] - .10) / .10, 0, 1); r[:, 1] *= 1 - .16 * toe; r[:, 1] = r[:, 1] + .004
        v = r + c; x0, y0, x1, y1 = RECT['boot']; U = (u - lo) / (hi - lo); U = np.stack([x0 + .003 + U[:, 0] * (x1 - x0 - .006), y0 + .003 + U[:, 1] * (y1 - y0 - .006)], 1); O.add(v, t, U, 3, k + 1)
        if k == 0: bake(U, t, v)
        # studs: tapered hexagons
        sol = v[normals(v, t)[:, 1] < -.85]; ycl = np.percentile(sol[:, 1], 30)
        for (x, zz) in [(-.026, .125), (.024, .118), (-.036, .085), (.033, .078), (-.034, .048), (.031, .042), (-.022, -.012), (.022, -.012), (-.02, -.05), (.02, -.05)]:
            x *= sg; cc = np.array([an[0] + sg * .004 + x, 0, an[2] + zz]); i = np.argmin(((v - cc)[:, [0, 2]] ** 2).sum(1) + (v[:, 1] > ycl + .02) * 9); yb = v[i, 1] + .002; an6 = np.arange(6) / 6 * 2 * np.pi; ri = np.stack([np.cos(an6), np.zeros(6), np.sin(an6)], 1); a = ri * .0072 + [cc[0], yb, cc[2]]; b = ri * .0045 + [cc[0], yb - .0115, cc[2]]; V = np.concatenate([a, b]); T = []
            for j in range(6): jj = (j + 1) % 6; T += [[j, jj, 6 + j], [jj, 6 + jj, 6 + j]]
            T += [[6, 7, 8], [6, 8, 9], [6, 9, 10], [6, 10, 11]]; r_ = RECT['stud']; O.add(V, np.array(T), np.tile([(r_[0] + r_[2]) / 2, (r_[1] + r_[3]) / 2], (12, 1)) + V[:, [0, 2]] * .01, 4, k + 1)
    # ---- keeper gloves and wrist wraps ----
    ha = sum(W[:, B[n]] for n in range(0) for n in []) if False else None; hb = [i for i, n_ in enumerate(NAMES) if n_[:-1] in ('hand', 'th1', 'th2', 'th3', 'ix1', 'ix2', 'md1', 'md2', 'rg1', 'rg2', 'pk1', 'pk2')]
    for k, (sd, sg) in enumerate((('L', 1), ('R', -1))):
        el, wr, md = jn[f'lowerarm01.{sd}____head'], jn[f'wrist.{sd}____head'], jn[f'finger3-1.{sd}____head']; d = nrm(wr - el); side = body[:, 0] * sg > .3; h = (body - wr) @ d
        q = bq[(side[bq] & (h[bq] > -.052)).all(1)]; v, q, idx = compact(body, q); q = q[(v[q][..., 1] > -9).all(1)]; vv = smooth(v, q, 2, .5); nn = normals(v, tris(q)); hh = h[idx]; fing = np.clip((hh - .07) / .03, 0, 1); cuff = np.clip((-.0 - hh) / .01, 0, 1)
        g = vv + nn * (.0062 - .0016 * fing + .0028 * cuff)[:, None]; L = max(loops(q), key=lambda x: -hh[x].mean()); g[L] -= nn[L] * .006
        us = base()['vt'][np.array([dict(zip(*x)) for x in []])] if False else None
        # planar palm/back unwrap: back of the hand left half, palm right half
        kn = nrm(jn[f'finger2-1.{sd}____head'] - jn[f'finger5-1.{sd}____head']); up = nrm(md - wr); pn = nrm(np.cross(up, kn)) * sg; kn = np.cross(pn, up) ; fcn = nrm(normals(vv, tris(q))[q].mean(1)); isback = (fcn @ pn) > 0
        if (jn[f'finger3-3.{sd}____tail'] - md) @ pn > 0: isback = ~isback
        x0, y0, x1, y1 = RECT['glove']; hw = (x1 - x0) / 2
        for s_, m in enumerate((isback, ~isback)):
            a, qq, ii = compact(g, q[m]); r = a - wr; uu = np.stack([(r @ kn) * sg, r @ up], 1); sc = min((hw - .01) / .235, (y1 - y0 - .008) / .27); U = np.stack([x0 + hw * (s_ + .5) + (uu[:, 0] + (.0)) * sc * (1 if s_ == 0 else -1), y0 + .004 + (uu[:, 1] + .062) * sc], 1); O.add(a, tris(qq), U, 5, k + 1)
            if k == 0: bake(U, tris(qq), a)
        q = bq[(side[bq] & (h[bq] > -.075) & (h[bq] < .012)).all(1)]; v, q, idx = compact(body, q); nn = normals(body, tris(bq))[idx]; hh = h[idx]; edge = np.minimum(np.clip((hh + .078) / .008, 0, 1), np.clip((.016 - hh) / .008, 0, 1)); g = smooth(v, q, 1, .5) + nn * (.0004 + .0026 * edge)[:, None]
        i, tq, uv = cyl_uv(g, q, wr - d * .08, wr + d * .02, pn * 1., RECT['wrap']); O.add(g[i], tris(tq), uv, 6, k + 1)
        if k == 0: bake(uv, tris(tq), g[i])
    v, t, uv, part = np.concatenate(O.v), np.concatenate(O.t), np.concatenate(O.uv), np.concatenate(O.part)
    # low normals: smooth across uv seams
    key = np.round(v * 2e4).astype(np.int64); un, inv = np.unique(np.concatenate([key, part[:, :1]], 1), axis=0, return_inverse=True); inv = inv.ravel(); nw = normals(v[np.unique(inv, return_index=True)[1]], inv[t])[inv]
    prev = tris(np.arange(4)[None])
    ln, lm = np.zeros((AT, AT, 3), np.float32), np.zeros((AT, AT), bool); pos = np.zeros((AT, AT, 3), np.float32); pid = np.zeros((AT, AT, 3), np.float32)
    for sl in (0, 1, 2, 3, 5, 6):
        m = (part[:, 0] == sl) & ((part[:, 1] < 2) if sl in (2, 3, 5, 6) else True); tt = t[m[t].all(1)]
        for arr, a in ((ln, nw), (pos, v), (pid, np.repeat(part[:, :1] + 1., 3, 1))): r, mm = raster_uv(uv, tt, a); arr[mm] = r[mm]
        lm |= mm
    # tangent frames from uv derivatives, per texel (matches three.js' derivative tangents)
    T, Bt = np.zeros((len(v), 3)), np.zeros((len(v), 3)); e1, e2 = v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]; u1, u2 = uv[t[:, 1]] - uv[t[:, 0]], uv[t[:, 2]] - uv[t[:, 0]]; det = u1[:, 0] * u2[:, 1] - u2[:, 0] * u1[:, 1]; det = np.where(np.abs(det) < 1e-12, 1e-12, det); tg = (e1 * u2[:, 1:2] - e2 * u1[:, 1:2]) / det[:, None]
    for c_ in range(3): np.add.at(T, t[:, c_], nrm(tg))
    tm, _ = raster_uv(uv, t, nrm(T)); nn = nrm(ln.astype(np.float64)); hh = nrm(hn.astype(np.float64)); tm = nrm(tm - nn * (tm * nn).sum(-1, keepdims=True)); hd = np.sign(np.einsum('ijk,ijk->ij', np.cross(nn, tm), nn) * 0 + 1); bt = np.cross(nn, tm); 
    flip, _ = raster_uv(uv, t, np.repeat((np.zeros(len(v)))[:, None], 3, 1)); fs = np.sign(det); fv = np.zeros(len(v)); np.add.at(fv, t[:, 0], fs); fm, _ = raster_uv(uv, t, np.repeat(np.sign(fv)[:, None], 3, 1)); bt = bt * np.sign(fm[..., :1] + 1e-9)
    ts = np.stack([(hh * tm).sum(-1), (hh * bt).sum(-1), (hh * nn).sum(-1)], -1); ok = lm & hm; ts[~ok] = [0, 0, 1]; ts = nrm(ts); ts[ts[..., 2] < .2] = [0, 0, 1]
    top = {nm: max(loops(z[nm + '_q1']), key=lambda x: z[nm + '_v1'][x][:, 1].mean() - abs(z[nm + '_v1'][x][:, 0].mean()) * 3) for nm in ('shirt', 'shorts')}; bot = {nm: [l for l in loops(z[nm + '_q1']) if set(l) != set(top[nm])] for nm in top}; hems = {}
    for nm in top: vv = tidy(z[nm + '_v'], z[nm + '_q'], .03 if nm == 'shorts' else .016); hems[nm + '_top'] = vv[top[nm]]; hems[nm + '_bot'] = np.concatenate([vv[l] for l in bot[nm] if abs(vv[l][:, 0].mean()) < .15 or nm == 'shorts']); hems[nm + '_slv'] = np.concatenate([vv[l] for l in bot[nm] if abs(vv[l][:, 0].mean()) >= .15] or [np.zeros((1, 3))])
    np.savez_compressed(f'{WORK}/kit.npz', **hems, body=body, v=v, t=t, uv=uv, part=part, n=nw, ts=ts.astype(np.float16), pos=dilate(pos, lm, 6).astype(np.float32), pid=np.round(pid[..., 0]).astype(np.int8), sole=lowy); print('kit', len(v), 'verts', len(t), 'tris', {k: int((part[t[:, 0], 0] == k).sum()) for k in range(8)}, info)
    cv2.imwrite(f'{WORK}/kit_ts.png', (ts[..., ::-1] * .5 + .5) * 255)
if __name__ == '__main__': main()
