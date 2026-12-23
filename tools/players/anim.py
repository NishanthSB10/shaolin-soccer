"""Clip toolbox: cutting, heading, looping, cleanup of mocap, key-pose authoring, foot IK, export. A Clip lives in 'leg units': root translations are
multiplied by the character's leg length / REFLEG at runtime. Root = where the sim says the player stands; the hips offset is stored relative to it."""
import numpy as np, json, os
from mocap import *
FPS = 60
ANIM = ['hips', 'spine1', 'spine2', 'chest', 'neck', 'head'] + [n + s for s in 'LR' for n in ('clav', 'arm', 'fore', 'hand')] + [n + s for s in 'LR' for n in ('thigh', 'shin', 'foot', 'toe')]   # stored bones
AI = [B[n] for n in ANIM]
_ref = None
def ref():
    """reference rig (athletic 1.82 m): authoring units"""
    global _ref
    if _ref is None:
        v = morph(gender=1, age=.05, muscle=.74, weight=.5, height=.55, prop=.7, race=(.33, .33, .33)) * .1; y = v[bodymesh()[0]][:, 1].min(); h = np.ptp(v[bodymesh()[0]][:, 1]); v = (v - [0, y, 0]) * 1.82 / h; _ref = Rig(v); _ref.verts = v
    return _ref
ID = np.array([0., 0, 0, 1])
def mirror_q(q):
    r = q * [1, -1, -1, 1]; out = r.copy()
    for i, n in enumerate(NAMES):
        if n[-1] in 'LR' and n[:-1] + ('R' if n[-1] == 'L' else 'L') in B: out[..., B[n[:-1] + ('R' if n[-1] == 'L' else 'L')], :] = r[..., i, :]
    return out
class Clip:
    def __init__(s, q, root, fps=FPS, **meta): s.q = q; s.root = root; s.fps = fps; s.meta = meta      # q local (T,NB,4), root metres on the reference rig
    @property
    def T(s): return len(s.q)
    @property
    def dur(s): return (s.T - 1) / s.fps
    def copy(s): return Clip(s.q.copy(), s.root.copy(), s.fps, **s.meta)
    def mirror(s): c = s.copy(); c.q = unroll(mirror_q(c.q)); c.root = c.root * [-1, 1, 1]; return c
    def sample(s, t):
        t = np.clip(np.asarray(t, float) * s.fps, 0, s.T - 1); i = np.minimum(t.astype(int), max(s.T - 2, 0)); f = t - i; j = np.minimum(i + 1, s.T - 1)
        return nlerp(s.q[i], s.q[j], np.repeat(f[..., None], NB, -1)), s.root[i] * (1 - f[..., None]) + s.root[j] * f[..., None]
    def warp(s, src, dst, fps=FPS):
        """retime: clip time src[k] happens at dst[k]"""
        n = int(round((dst[-1] - dst[0]) * fps)) + 1; t = np.linspace(dst[0], dst[-1], n); from scipy.interpolate import PchipInterpolator
        q, r = s.sample(PchipInterpolator(dst, src)(t)); return Clip(unroll(q), r, fps, **s.meta)
def cut(name, t0=0, t1=1e9, face=None, mir=False):
    """mocap excerpt, resampled at 60 fps, turned so that the body faces +Z (face = clip time that defines the heading, default: mean) and starts above the origin"""
    G, root, fps = load(name, FPS); a, b = int(t0 * fps), min(int(t1 * fps) + 1, len(G)); G, root = G[a:b], root[a:b]; r = ref(); root = root * r.leg
    f = qrot(G[:, B['hips']], np.array([0, 0, 1.])); f = f.mean(0) if face is None else f[int((face - t0) * fps)]; yaw = np.arctan2(f[0], f[2]); Y = qax((0, 1, 0), -yaw)
    G = qmul(Y, G); root = qrot(Y, root - root[0] * [1, 0, 1]); hipoff = (r.off[B['thighL']] + r.off[B['thighR']]) / 2; root = root - qrot(G[:, B['hips']], hipoff)
    q = tolocal(G); c = Clip(unroll(q), root, fps); c.meta['src'] = name; return c.mirror() if mir else c
def gauss(x, s, fps=FPS):
    from scipy.ndimage import gaussian_filter1d; return gaussian_filter1d(x, s * fps, axis=0, mode='nearest')
def filt(c, s=.012): c = c.copy(); c.q = nrm(gauss(unroll(c.q), s, c.fps)); c.root = gauss(c.root, s, c.fps); return c
def inplace(c, sig=.3, keep=0.):
    """remove travel: the hips stay near the root; keep = fraction of the path left in"""
    c = c.copy(); T = np.arange(c.T) / max(c.T - 1, 1); p = gauss(c.root, sig, c.fps) if sig else c.root[:1] + (c.root[-1:] - c.root[:1]) * T[:, None]; c.root = c.root - p * [1, 0, 1] * (1 - keep); return c
# ---------- feet ----------
def feet(c):
    G, P = ref().fk(c.q, c.root); return G, P
def solve_leg(rig, q, G, P, sd, ankle, footG=None, pole=None):
    """two-bone IK, vectorised over frames: moves the ankle joint to `ankle` (T,3), keeps the knee plane, optional global foot rotation"""
    h, k, f, t = (B[n + sd] for n in LEG); a = np.linalg.norm(rig.off[k]); b = np.linalg.norm(rig.off[f]); H = P[:, h]; d = ankle - H; L = np.linalg.norm(d, axis=1); Lc = np.clip(L, abs(a - b) + .01, (a + b) * .9995); dn = d / np.maximum(L, 1e-6)[:, None]
    fw = qrot(G[:, h], np.array([0, 0, 1.])) if pole is None else pole; kn = P[:, k] - H; fw = fw * .35 + nrm(kn) if pole is None else fw; fw = nrm(fw - dn * (fw * dn).sum(1)[:, None]); ca = np.clip((a * a + Lc * Lc - b * b) / (2 * a * Lc), -1, 1); sa = np.sqrt(1 - ca * ca)
    K = H + dn * (a * ca)[:, None] + fw * (a * sa)[:, None]; A = H + dn * Lc[:, None]
    x = nrm(np.cross(fw, dn)) * -1   # model right axis (towards +X for a leg seen from the front)
    def fr(y, x): z = nrm(np.cross(x, y)); x = np.cross(y, z); return mq(np.stack([x, y, z], -1))
    Gt, Gs = fr(-nrm(K - H), -x), fr(-nrm(A - K), -x); fg = G[:, f].copy() if footG is None else footG; tl = qmul(qinv(G[:, f]), G[:, t]); G = G.copy(); P = P.copy(); G[:, h], G[:, k], G[:, f], G[:, t] = Gt, Gs, fg, qmul(fg, tl); P[:, k], P[:, f] = K, A; P[:, t] = A + qrot(fg, np.broadcast_to(rig.off[t], A.shape))
    p = PARENT[h]; q = q.copy(); q[:, h] = qmul(qinv(G[:, p]), Gt); q[:, k] = qmul(qinv(Gt), Gs); q[:, f] = qmul(qinv(Gs), fg); return q, G, P
REST = dict(ankle=None)
def foot_h():
    r = ref(); return r.J[B['footL']][1], r.J[B['toeL']][1]
def contacts(c, vel=0., hmax=.045, smax=1.1, base=None):
    """per-frame plant flags. vel = forward ground speed for in-place cycles (metres/s)"""
    G, P = feet(c); ha, ht = foot_h(); out = np.zeros((c.T, 2), bool)
    for s, sd in enumerate('LR'):
        an, to = P[:, B['foot' + sd]], P[:, B['toe' + sd]]; h = np.minimum(an[:, 1] - ha, to[:, 1] - ht); sp = np.linalg.norm(np.gradient(to, axis=0)[:, [0, 2]] * c.fps + [0, vel], axis=1); out[:, s] = (h < hmax) & (sp < smax)
    return out
def cycle(name, t0, t1, sym=True, n=48, mir=False, speed=None, rev=False):
    """one gait cycle, phase 0 = left foot plants, 0.5 = right foot plants, looped, in place, plants made slide-free"""
    c = filt(cut(name, t0, t1, mir=mir), .008); 
    if rev:         # a jog played backwards is a believable backpedal
        o = cycle(name, t0, t1, sym, n, mir, speed); i0, ln = o.meta['stance'][0]; k = (n - (i0 + ln)) % n; o.q = unroll(np.roll(o.q[::-1], -k, 0)); o.root = np.roll(o.root[::-1], -k, 0); o.meta['dirz'] *= -1; return clean_cycle(o)
    G, P = feet(c); d = c.root[-1] - c.root[0]; v = np.linalg.norm(d[[0, 2]]) / c.dur; sg = 1 if d[2] >= 0 else -1; ha, ht = foot_h(); ev = []
    for s, sd in enumerate('LR'):
        an, to = P[:, B['foot' + sd]], P[:, B['toe' + sd]]; z = (to[:, 2] - c.root[:, 2]) * sg; vz = np.gradient(z) * c.fps      # plant = the foot starts travelling backwards relative to the body near its front extreme
        for i in range(2, c.T - 2):
            if z[i] >= z[max(0, i - 6):i + 7].max() - 1e-9 and z[i] > .12: ev.append((i, s))
    ev.sort(); L = [i for i, s in ev if s == 0]; R = [i for i, s in ev if s == 1]; best = None
    for a in L:
        for b in L:
            m = [r for r in R if a < r < b]
            if b > a + 15 and len(m) == 1:
                e = np.abs(c.q[a] - c.q[b]).sum(); best = min(best, (e, a, m[0], b)) if best else (e, a, m[0], b)
    if not best: raise Exception(f'{name}: no cycle, events {[(round(i / c.fps, 2), "LR"[s]) for i, s in ev]}')
    _, a, m, b = best; per = (b - a) / c.fps; sp = np.linalg.norm((c.root[b] - c.root[a])[[0, 2]]) / per; ph = np.linspace(0, 1, n, endpoint=False); src = np.interp(ph, [0, .5, 1], [a, m, b]) / c.fps
    q, r = c.sample(src); q1, r1 = c.sample(np.array([b / c.fps])); q0, r0 = c.sample(np.array([a / c.fps])); err = qmul(q0, qinv(q1)); q1c = nlerp(np.broadcast_to(ID, (n, NB, 4)), np.broadcast_to(np.where(err[..., 3:] < 0, -err, err), (n, NB, 4)), np.repeat(ph[:, None], NB, 1)); q = unroll(nrm(qmul(q1c, q)))
    dr = (r1 - r0)[0]; r = r - r0 - dr * ph[:, None] + r0 * [0, 1, 0]; r[:, [0, 2]] -= r[:, [0, 2]].mean(0)
    o = Clip(q, r, n / per)
    if sym: mm = o.mirror(); k = n // 2; o.q = unroll(nlerp(o.q, np.roll(mm.q, k, 0), np.full((n, NB), .5))); o.root = (o.root + np.roll(mm.root, k, 0)) / 2
    o.meta.update(src=name, loop=True, speed=speed or sp, step=(speed or sp) * per / 2, dirz=sg); return clean_cycle(o)
def clean_cycle(o):
    """stance feet glide back at exactly the ground speed and stay on the ground; swing keeps its shape"""
    r = ref(); n = o.T; ha, ht = foot_h(); G, P = feet(o); v = o.meta['step'] * 2 / n * o.meta['dirz']; o.meta['stance'] = []
    low = min(np.minimum(P[:, B['foot' + s], 1] - ha, P[:, B['toe' + s], 1] - ht).min() for s in 'LR'); o.root[:, 1] -= low * .85; G, P = feet(o)
    for s, sd in enumerate('LR'):
        an = P[:, B['foot' + sd]]; to = P[:, B['toe' + sd]]; h = np.minimum(an[:, 1] - ha, to[:, 1] - ht); st = h < .03; k0 = 0 if s == 0 else n // 2
        k = np.arange(n); rel = (k - k0) % n; best = [i for i in range(n) if st[(k0 + i) % n]]; end = 0      # stance length: consecutive low frames from the plant on
        i0 = next((i for i in range(-3, 8) if st[(k0 + i) % n]), 0); end = i0
        while end < n * .7 and st[(k0 + end) % n]: end += 1
        ln = max(end - i0, 3); idx = (k0 + i0 + np.arange(ln)) % n; z = to[idx, 2]; mid = np.mean(z + v * np.arange(ln)); want = mid - v * np.arange(ln); dz = np.zeros(n); dz[idx] = want - z; dy = np.zeros(n); dy[idx] = -np.minimum(an[idx, 1] - ha, to[idx, 1] - ht)
        x = np.zeros(n); x[idx] = to[idx, 0].mean() - to[idx, 0]; free = np.setdiff1d(np.arange(n), idx)
        for D in (dz, dy, x):       # spread the correction over the swing
            a, b = D[idx[-1]], D[idx[0]]; m = n - ln; t = (np.arange(1, m + 1)) / (m + 1); w = t * t * (3 - 2 * t); D[(idx[-1] + 1 + np.arange(m)) % n] = a * (1 - w) * (1 - t) + b * w * t
        lim = .22; tgt = an + np.stack([x, dy, np.clip(dz, -lim, lim)], 1); o.q, G, P = solve_leg(r, o.q, G, P, sd, tgt); o.meta['stance'].append([int(i0), int(ln)])
    o.q = unroll(o.q); return o
def loop_blend(c, t=.5):
    """make any excerpt loop: the last t seconds melt into the first"""
    k = int(t * c.fps); n = c.T - k; w = np.linspace(0, 1, k); w = w * w * (3 - 2 * w); q = c.q[:n].copy(); r = c.root[:n].copy(); q[:k] = nlerp(c.q[n:n + k], c.q[:k], np.repeat(w[:, None], NB, 1)); r[:k] = c.root[n:n + k] * (1 - w[:, None]) + c.root[:k] * w[:, None]; return Clip(unroll(q), r, c.fps, **{**c.meta, 'loop': True})
def ground(c, amt=1., s=.05):
    """keep the lowest foot point from sinking below / hovering above the ground by moving the hips (smoothed)"""
    c = c.copy(); G, P = feet(c); ha, ht = foot_h(); low = np.min([np.minimum(P[:, B['foot' + sd], 1] - ha, P[:, B['toe' + sd], 1] - ht) for sd in 'LR'], 0); c.root[:, 1] -= gauss(low, s, c.fps) * amt; return c
def pin(c, sd, t0, t1, ease=.12, at=None, flat=True):
    """plant foot sd during [t0,t1] (clip seconds) where it is at t0 (or `at`)"""
    c = c.copy(); G, P = feet(c); f = B['foot' + sd]; ha, _ = foot_h(); t = np.arange(c.T) / c.fps; w = np.clip(np.minimum((t - t0 + ease) / ease, (t1 + ease - t) / ease), 0, 1); w = (w * w * (3 - 2 * w))[:, None]; i = min(int(t0 * c.fps), c.T - 1); p = P[i, f].copy() if at is None else np.array(at, float); p[1] = ha
    fw = qrot(G[i, f], np.array([0, 0, 1.])); g = qax((0, 1, 0), np.arctan2(fw[0], fw[2])); gg = slerp(G[:, f], np.broadcast_to(g, (c.T, 4)), w[:, 0]) if flat else None; c.q, _, _ = solve_leg(ref(), c.q, G, P, sd, P[:, f] * (1 - w) + p * w, gg); c.q = unroll(c.q); return c
# ---------- authoring ----------
def pose(rot={}, hip=(0, 0, 0), lf=None, rf=None, base=None, fk=()):
    """rot: bone -> (rx, ry, rz) degrees, parent relative, from standing straight. hip: metres from the standing position. lf / rf: (x, y, z[, yaw, pitch]) sole position with
    leg IK, None = leg from rot (FK)"""
    r = ref(); q = np.tile(ID, (NB, 1)) if base is None else base[0].copy(); root = np.array([0, r.sole, 0]) + hip if base is None or hip != (0, 0, 0) else base[1].copy()
    for n, a in rot.items():
        a = np.array(a, float)
        for m in ([n + 'L', n + 'R'] if n + 'L' in B else [n]): q[B[m]] = qeul(a[0], a[1] * (-1 if m == n + 'R' and n not in B else 1), a[2] * (-1 if m == n + 'R' and n not in B else 1))
    f = [lf, rf]; return q, root, f
def seq(keys, fps=FPS, drag=.0, loop=False, **meta):
    """keys: [(time, pose)] -> Clip with Catmull-Rom style interpolation. drag: seconds of overlap added towards the ends of the chains"""
    r = ref(); ts = np.array([k[0] for k in keys], float); K = len(ts); Q = np.stack([k[1][0] for k in keys]); R = np.stack([k[1][1] for k in keys]); Q = unroll(Q); n = int(round((ts[-1] - ts[0]) * fps)) + 1; t = np.linspace(ts[0], ts[-1], n)
    from scipy.interpolate import PchipInterpolator, CubicHermiteSpline
    def interp(t, X):
        if K == 1: return np.repeat(X, len(t), 0)
        m = np.zeros_like(X)      # finite-difference tangents, limited where the motion reverses
        for k in range(K):
            if 0 < k < K - 1:
                a, b = (X[k] - X[k - 1]) / (ts[k] - ts[k - 1]), (X[k + 1] - X[k]) / (ts[k + 1] - ts[k]); wa, wb = ts[k + 1] - ts[k], ts[k] - ts[k - 1]; c = (a * wa + b * wb) / (wa + wb); m[k] = np.where(a * b <= 0, c * .25, np.sign(c) * np.minimum(np.abs(c), 3 * np.minimum(np.abs(a), np.abs(b))))
        return CubicHermiteSpline(ts, X, m, axis=0)(np.clip(t, ts[0], ts[-1]))
    lag = np.zeros(NB)
    for i, p in enumerate(PARENT):
        if p >= 0 and NAMES[i][:-1] not in LEG: lag[i] = lag[p] + (.35 if NAMES[i] in ('spine1', 'spine2', 'chest') else 1) * drag
    q = np.stack([interp(t - lag[i], Q[:, i]) for i in range(NB)], 1); c = Clip(unroll(nrm(q)), interp(t, R), fps, **meta); ha, _ = foot_h()
    G, P = feet(c)
    for s, sd in enumerate('LR'):
        F = [k[1][2][s] for k in keys]
        if all(f is None for f in F): continue
        w = interp(t, np.array([[0. if f is None else 1.] for f in F]))[:, 0]; X = [None] * K; Gk, Pk = r.fk(Q, R)
        for k, f in enumerate(F):
            if f is None: fw = qrot(Gk[k, B['foot' + sd]], np.array([0, 0, 1.])); X[k] = [*(Pk[k, B['foot' + sd]] - [0, ha, 0]), np.degrees(np.arctan2(fw[0], fw[2])), np.degrees(np.arctan2(fw[1], np.hypot(fw[0], fw[2])))]
            else: X[k] = [*f, *([0] * (5 - len(f)))]
        X = np.array(X, float); X[:, 3] = np.degrees(np.unwrap(np.radians(X[:, 3]))); X = interp(t, X); ga = qmul(qax((0, 1, 0), np.radians(X[:, 3])), qax((1, 0, 0), -np.radians(X[:, 4])))
        # X = sole centre under the ankle; pitch lifts the heel or toe around the ball / heel
        an = X[:, :3] + qrot(ga, np.array([0, ha, 0])); piv = np.where(X[:, 4:5] < 0, 1., 0.) * qrot(qax((0, 1, 0), np.radians(X[:, 3])), np.array([0, 0, 1.])) * r.off[B['toe' + sd]][2]; an = an + piv - qrot(ga, np.array([0, 0, 1.])) * np.where(X[:, 4:5] < 0, r.off[B['toe' + sd]][2], 0)
        w = np.clip(w, 0, 1); gg = slerp(G[:, B['foot' + sd]], ga, w); ip = nrm(qrot(qax((0, 1, 0), np.radians(X[:, 3] * .85)), np.array([0, 0, 1.])) + [0, -.12, 0]); fp_ = nrm(qrot(G[:, B['thigh' + sd]], np.array([0, 0, 1.])) * .35 + nrm(P[:, B['shin' + sd]] - P[:, B['thigh' + sd]])); c.q, G, P = solve_leg(r, c.q, G, P, sd, P[:, B['foot' + sd]] * (1 - w[:, None]) + an * w[:, None], gg, pole=nrm(fp_ * (1 - w[:, None]) + ip * w[:, None]))
    c.q = unroll(c.q); return c
def first(c, i=0): return c.q[i].copy(), c.root[i].copy(), [None, None]
def add(c, rot, w=None):
    """rotate bones additively (parent space, applied after the clip); w = weight curve (T,)"""
    c = c.copy(); w = np.ones(c.T) if w is None else w
    for n, a in rot.items():
        for m in ([n + 'L', n + 'R'] if n not in B else [n]): s = -1 if m == n + 'R' and n not in B else 1; c.q[:, B[m]] = qmul(slerp(np.broadcast_to(ID, (c.T, 4)), np.broadcast_to(qeul(a[0], a[1] * s, a[2] * s), (c.T, 4)), w), c.q[:, B[m]])
    return c
def bump(T, fps, keys): """piecewise smooth weight curve"""; from scipy.interpolate import PchipInterpolator; return PchipInterpolator([k[0] for k in keys], [k[1] for k in keys], extrapolate=False)(np.clip(np.arange(T) / fps, keys[0][0], keys[-1][0]))
def join(a, b, t=.15):
    """append b to a with an overlap of t seconds"""
    k = int(t * a.fps); w = np.linspace(0, 1, k + 2)[1:-1]; w = w * w * (3 - 2 * w); q = nlerp(a.q[-k:], b.q[:k], np.repeat(w[:, None], NB, 1)); r = a.root[-k:] * (1 - w[:, None]) + b.root[:k] * w[:, None]
    return Clip(unroll(np.concatenate([a.q[:-k], q, b.q[k:]])), np.concatenate([a.root[:-k], r, b.root[k:]]), a.fps, **a.meta)
def export(clips, fn):
    """clips.json + clips.bin: per clip int16 quats (T,22,4), int16 root (T,3) in 0.1 mm, uint8 contact flags"""
    r = ref(); buf = bytearray(); head = dict(leg=round(r.leg, 5), sole=round(float(r.sole), 5), bones=ANIM, clips={})
    for n, c in clips.items():
        q = unroll(c.q[:, AI]); ct = c.meta.pop('ct', None); ct = contacts(c) if ct is None else ct
        head['clips'][n] = dict(n=c.T, fps=round(c.fps, 4), at=len(buf), **{k: (round(v, 4) if isinstance(v, float) else v) for k, v in c.meta.items()}); buf += np.clip(np.round(q * 32767), -32767, 32767).astype('<i2').tobytes(); buf += np.clip(np.round(c.root * 1e4), -32767, 32767).astype('<i2').tobytes(); buf += (ct[:, 0] * 1 + ct[:, 1] * 2).astype('u1').tobytes()
        while len(buf) % 8: buf += b'\0'
    os.makedirs(os.path.dirname(fn), exist_ok=True); j = json.dumps(head, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 8); open(fn, 'wb').write(b'DSAN' + np.array([len(j)], '<u4').tobytes() + j + bytes(buf)); return len(buf)
