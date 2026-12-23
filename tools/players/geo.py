"""Mesh helpers: Catmull-Clark, UV unwrapping (LSCM + ARAP), nearest-surface transfer."""
import numpy as np, scipy.sparse as sp, scipy.sparse.linalg as sl
from scipy.spatial import cKDTree
from mhlib import normals, tris
def edges(q):
    k = q.shape[1]; e = np.sort(np.concatenate([q[:, [i, (i + 1) % k]] for i in range(k)]), 1); u, inv, ct = np.unique(e, axis=0, return_inverse=True, return_counts=True); return u, inv.ravel().reshape(k, -1).T, ct
def compact(v, q): u, inv = np.unique(q, return_inverse=True); return v[u], inv.reshape(q.shape), u
def subdiv(v, q, smooth=True):
    """Catmull-Clark on quads; original vertices keep their index"""
    e, fe, ct = edges(q); n, ne = len(v), len(e); fc = v[q].mean(1); em = v[e].mean(1); bd = ct == 1
    fs = np.zeros((ne, 3)); np.add.at(fs, fe.ravel(), np.repeat(fc, 4, 0)); ep = np.where(bd[:, None], em, (em * 2 + fs) / 4) if smooth else em
    nv = v.copy()
    if smooth:
        F = np.zeros((n, 3)); val = np.zeros(n); np.add.at(F, q.ravel(), np.repeat(fc, 4, 0)); np.add.at(val, q.ravel(), 1); R = np.zeros((n, 3)); ev = np.zeros(n)
        for k in (0, 1): np.add.at(R, e[:, k], em); np.add.at(ev, e[:, k], 1)
        val = np.maximum(val, 1); nv = (F / val[:, None] + 2 * R / np.maximum(ev, 1)[:, None] + (val[:, None] - 3) * v) / val[:, None]
        B = np.zeros((n, 3)); bc = np.zeros(n)
        for k in (0, 1): np.add.at(B, e[bd, k], v[e[bd, 1 - k]]); np.add.at(bc, e[bd, k], 1)
        b = bc > 0; nv[b] = v[b] * .75 + B[b] / bc[b][:, None] * .25
    E = n + fe; C = n + ne + np.arange(len(q)); nq = np.stack([np.stack([q[:, k], E[:, k], C, E[:, (k + 3) % 4]], 1) for k in range(4)], 1).reshape(-1, 4)
    return np.concatenate([nv, ep, fc]), nq
def loops(q):
    """ordered boundary loops"""
    k = q.shape[1]; d = np.concatenate([q[:, [i, (i + 1) % k]] for i in range(k)]); s = set(map(tuple, d)); nx = {b: a for a, b in s if (b, a) not in s}; out = []
    while nx:
        a = next(iter(nx)); l = [a]; b = nx.pop(a)
        while b != a: l.append(b); b = nx.pop(b)
        out.append(np.array(l))
    return out
def lap(n, q):
    e, _, _ = edges(q); A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)); A = (A + A.T).tocsr(); return sp.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
def smooth(x, q, it=5, lam=.5, mask=None):
    L = lap(len(x), q); m = lam if mask is None else (lam * mask)[:, None]
    for _ in range(it): x = x + (L @ x - x) * m
    return x
def unwrap(v, t, up=(0, 1, 0), right=(1, 0, 0), it=25):
    """UV (metres) for one disc-like chart: LSCM start, ARAP refinement, oriented so that `up` points up"""
    v, t, idx = compact(v, t); n, m = len(v), len(t); a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]; e1 = b - a; l1 = np.linalg.norm(e1, axis=1); X = e1 / l1[:, None]; N = np.cross(e1, c - a); A2 = np.linalg.norm(N, axis=1); Y = np.cross(N / A2[:, None], X)
    p = np.zeros((m, 3, 2)); p[:, 1, 0] = l1; p[:, 2, 0] = ((c - a) * X).sum(1); p[:, 2, 1] = ((c - a) * Y).sum(1)
    W = np.stack([p[:, 2] - p[:, 1], p[:, 0] - p[:, 2], p[:, 1] - p[:, 0]], 1) / np.sqrt(A2)[:, None, None]; r = np.repeat(np.arange(m), 3); cols = t.ravel(); re, im = W[..., 0].ravel(), W[..., 1].ravel()
    up, right = np.array(up, float), np.array(right, float); i0, i1 = np.argmin(v @ up), np.argmax(v @ up); piv = np.array([i0, i1]); d = np.linalg.norm(v[i1] - v[i0]); pv = np.array([[0, 0], [(v[i1] - v[i0]) @ right, d]])
    M = sp.vstack([sp.hstack([sp.coo_matrix((re, (r, cols)), (m, n)), sp.coo_matrix((-im, (r, cols)), (m, n))]), sp.hstack([sp.coo_matrix((im, (r, cols)), (m, n)), sp.coo_matrix((re, (r, cols)), (m, n))])]).tocsc()
    pc = np.concatenate([piv, piv + n]); fr = np.setdiff1d(np.arange(2 * n), pc); x = np.zeros(2 * n); x[pc] = pv.T.ravel(); Mf = M[:, fr]; x[fr] = sl.spsolve((Mf.T @ Mf).tocsc(), -(Mf.T @ (M @ x))); uv = np.stack([x[:n], x[n:]], 1)
    # ARAP (cotangent weights, fixed first vertex)
    I, J, w, tt, ca, cb = [], [], [], [], [], []
    for k in range(3):
        i, j, o = t[:, k], t[:, (k + 1) % 3], t[:, (k + 2) % 3]; u1, u2 = v[i] - v[o], v[j] - v[o]; ct = np.clip((u1 * u2).sum(1) / np.maximum(np.linalg.norm(np.cross(u1, u2), axis=1), 1e-12), .02, 20)
        I.append(i); J.append(j); w.append(ct); tt.append(np.arange(m)); ca.append(p[:, k]); cb.append(p[:, (k + 1) % 3])
    I, J, w, tt, D = np.concatenate(I), np.concatenate(J), np.concatenate(w), np.concatenate(tt), np.concatenate(ca) - np.concatenate(cb)
    L = sp.coo_matrix((np.concatenate([w, w, -w, -w]), (np.concatenate([I, J, I, J]), np.concatenate([I, J, J, I]))), (n, n)).tocsc() + sp.eye(n) * 1e-9; S = sl.splu(L)
    for _ in range(it):
        E = uv[I] - uv[J]; Q = np.zeros((m, 2, 2)); np.add.at(Q, tt, w[:, None, None] * E[:, :, None] * D[:, None, :]); th = np.arctan2(Q[:, 1, 0] - Q[:, 0, 1], Q[:, 0, 0] + Q[:, 1, 1])[tt]; cs, sn = np.cos(th), np.sin(th)
        R = np.stack([cs * D[:, 0] - sn * D[:, 1], sn * D[:, 0] + cs * D[:, 1]], 1) * w[:, None]; rhs = np.zeros((n, 2)); np.add.at(rhs, I, R); np.add.at(rhs, J, -R); uv = np.stack([S.solve(rhs[:, 0]), S.solve(rhs[:, 1])], 1)
    # orient: fit linear map up/right
    q = uv - uv.mean(0); h = (v - v.mean(0)) @ up; g = (v - v.mean(0)) @ right; C = q.T @ np.stack([g, h], 1); th = np.arctan2(C[0, 1] - C[1, 0], C[0, 0] + C[1, 1]); cs, sn = np.cos(th), np.sin(th)
    return np.stack([cs * q[:, 0] - sn * q[:, 1], sn * q[:, 0] + cs * q[:, 1]], 1), t, idx
def place(uv, rect, scale=None, pad=.004):
    """uv metres -> atlas rect (x0,y0,x1,y1), uniform scale, centred"""
    lo, hi = uv.min(0), uv.max(0); x0, y0, x1, y1 = rect; s = min((x1 - x0 - 2 * pad) / (hi[0] - lo[0]), (y1 - y0 - 2 * pad) / (hi[1] - lo[1])); s = s if scale is None else min(s, scale); return (uv - (lo + hi) / 2) * s + [(x0 + x1) / 2, (y0 + y1) / 2], s
def knn_transfer(src, val, dst, k=8, pw=2.):
    d, i = cKDTree(src).query(dst, k); w = 1 / np.maximum(d, 1e-5) ** pw; w /= w.sum(1, keepdims=True); return np.einsum('nk,nk...->n...', w, val[i])
