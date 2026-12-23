"""The shared 56-bone game skeleton: names, hierarchy, weights collapsed from MakeHuman's default rig, and the canonical pose.

Convention used by EVERYTHING (clips, authoring, runtime): all bone frames are axis aligned with the model (X = character's left, Y up, Z forward) in the
CANONICAL pose = standing straight, arms hanging straight down, palms towards the thighs. A clip stores, per bone, the rotation relative to its parent
starting from that pose, so (rx,ry,rz) are always anatomical: rx < 0 on a thigh lifts the leg forward, rx > 0 on a shin bends the knee, and so on.
Every character has its own bind pose; C[b] turns a bind-space direction into the canonical one (the skinning matrix is Q[b] * C[b])."""
import json, functools
import numpy as np
from mhlib import *

ARM = ['clav', 'arm', 'armT', 'fore', 'foreT', 'hand', 'th1', 'th2', 'th3', 'ix1', 'ix2', 'md1', 'md2', 'rg1', 'rg2', 'pk1', 'pk2']
LEG = ['thigh', 'shin', 'foot', 'toe']
NAMES = ['hips', 'spine1', 'spine2', 'chest', 'neck', 'head', 'jaw', 'eyeL', 'eyeR', 'lidL', 'lidR'] + [a + 'L' for a in ARM] + [a + 'R' for a in ARM] + [a + 'L' for a in LEG] + [a + 'R' for a in LEG] + ['hair1', 'hair2', 'hair3']
B = {n: i for i, n in enumerate(NAMES)}
_p = dict(spine1='hips', spine2='spine1', chest='spine2', neck='chest', head='neck', jaw='head', eyeL='head', eyeR='head', lidL='head', lidR='head', hair1='head', hair2='hair1', hair3='hair2')
for s in 'LR':
    _p.update({'clav' + s: 'chest', 'arm' + s: 'clav' + s, 'armT' + s: 'arm' + s, 'fore' + s: 'arm' + s, 'foreT' + s: 'fore' + s, 'hand' + s: 'fore' + s, 'thigh' + s: 'hips', 'shin' + s: 'thigh' + s, 'foot' + s: 'shin' + s, 'toe' + s: 'foot' + s})
    for f in ('th', 'ix', 'md', 'rg', 'pk'):
        _p[f'{f}1{s}'] = 'hand' + s
        for k in (2, 3):
            if f'{f}{k}{s}' in B: _p[f'{f}{k}{s}'] = f'{f}{k-1}{s}'
PARENT = [B[_p[n]] if n in _p else -1 for n in NAMES]; NB = len(NAMES)
assert all(p < i for i, p in enumerate(PARENT))

# joint used as the head of each bone (MakeHuman default rig)
def _joint(n):
    s = n[-1] if n[-1] in 'LR' and n not in ('hips',) else ''; k = n[:-1] if s else n
    m = dict(hips='spine05____head', spine1='spine04____head', spine2='spine02____head', chest='spine01____head', neck='neck01____head', head='head____head', jaw='jaw____head', eye='eye.%s____head', lid='orbicularis03.%s____head',
             clav='clavicle.%s____head', arm='upperarm01.%s____head', armT='upperarm02.%s____head', fore='lowerarm01.%s____head', foreT='lowerarm02.%s____head', hand='wrist.%s____head', th1='finger1-1.%s____head', th2='finger1-2.%s____head', th3='finger1-3.%s____head',
             ix1='finger2-1.%s____head', ix2='finger2-2.%s____head', md1='finger3-1.%s____head', md2='finger3-2.%s____head', rg1='finger4-1.%s____head', rg2='finger4-2.%s____head', pk1='finger5-1.%s____head', pk2='finger5-2.%s____head',
             thigh='upperleg01.%s____head', shin='lowerleg01.%s____head', foot='foot.%s____head', toe='toe2-1.%s____head').get(k)
    return m and (m % s if '%' in m else m)

@functools.lru_cache(None)
def _rig(): return json.load(open(f'{MH}/rigs/default.mhskel'))
def joints(v):
    """positions (metres, same space as v) of all named MH joints"""
    return {k: v[i].mean(0) for k, i in _rig()['joints'].items()}

def _bonemap(n):
    s = n[-1] if n[-2] == '.' else ''; k = n[:-2] if s else n
    if k in ('root', 'pelvis', 'spine05'): return {'hips': 1}
    if k in ('spine04', 'spine03'): return {'spine1': 1}
    if k == 'spine02': return {'spine2': 1}
    if k in ('spine01', 'breast'): return {'chest': 1}
    if k in ('neck01', 'neck02'): return {'neck': 1}
    if k == 'neck03': return {'neck': .5, 'head': .5}
    if k == 'clavicle': return {'clav' + s: 1}
    if k == 'shoulder01': return {'clav' + s: .45, 'arm' + s: .55}
    if k == 'upperarm01': return {'arm' + s: 1}
    if k == 'upperarm02': return {'armT' + s: 1}
    if k == 'lowerarm01': return {'fore' + s: 1}
    if k == 'lowerarm02': return {'foreT' + s: 1}
    if k == 'wrist' or k.startswith('metacarpal'): return {'hand' + s: 1}
    if k.startswith('finger'):
        f, j = int(k[6]), int(k[8]); nm = ('th', 'ix', 'md', 'rg', 'pk')[f - 1]; return {f'{nm}{j if f == 1 else min(j, 2)}{s}': 1}
    if k.startswith('upperleg'): return {'thigh' + s: 1}
    if k.startswith('lowerleg'): return {'shin' + s: 1}
    if k == 'foot': return {'foot' + s: 1}
    if k.startswith('toe'): return {'toe' + s: 1}
    if k == 'eye': return {'eye' + s: 1}
    if k == 'orbicularis03': return {'lid' + s: 1}
    if k in ('jaw', 'special04', 'oris01', 'oris02') or k.startswith('tongue') or k in ('oris06', 'oris07') and s: return {'jaw': 1}
    return {'head': 1}

@functools.lru_cache(None)
def base_weights():
    """(19158, NB) dense weights on the MakeHuman base mesh"""
    W = np.zeros((19158, NB))
    for n, l in json.load(open(f'{MH}/rigs/default_weights.mhw'))['weights'].items():
        a = np.array(l); i = a[:, 0].astype(int)
        for t, k in _bonemap(n).items(): np.add.at(W[:, B[t]], i, a[:, 1] * k)
    return W / np.maximum(W.sum(1, keepdims=True), 1e-9)

# ---------- quaternion / matrix helpers (vectorised, xyzw) ----------
def nrm(a): return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)
def qmul(a, b):
    ax, ay, az, aw = np.moveaxis(np.asarray(a), -1, 0); bx, by, bz, bw = np.moveaxis(np.asarray(b), -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)
def qinv(q): return np.asarray(q) * [-1, -1, -1, 1]
def qrot(q, v): q = np.asarray(q); u = q[..., :3]; t = 2 * np.cross(u, v); return v + q[..., 3:] * t + np.cross(u, t)
def qax(axis, ang): ang = np.asarray(ang, float)[..., None]; return np.concatenate([np.broadcast_to(nrm(np.asarray(axis, float)), ang.shape[:-1] + (3,)) * np.sin(ang / 2), np.cos(ang / 2)], -1)
def qeul(rx, ry, rz):
    """degrees; applied to the body as: first X, then Z, then Y (i.e. q = Y*Z*X)"""
    r = np.radians
    return qmul(qmul(qax((0, 1, 0), r(ry)), qax((0, 0, 1), r(rz))), qax((1, 0, 0), r(rx)))
def qbetween(a, b): a, b = nrm(np.asarray(a, float)), nrm(np.asarray(b, float)); q = np.concatenate([np.cross(a, b), 1 + (a * b).sum(-1, keepdims=True)], -1); return nrm(q)
def qmat(q): x, y, z, w = np.moveaxis(np.asarray(q), -1, 0); return np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1).reshape(x.shape + (3, 3))
def mq(m):
    m = np.asarray(m); t = np.empty(m.shape[:-2] + (4, 4)); a = m
    K = np.stack([np.stack([a[..., 0, 0] - a[..., 1, 1] - a[..., 2, 2], a[..., 0, 1] + a[..., 1, 0], a[..., 0, 2] + a[..., 2, 0], a[..., 2, 1] - a[..., 1, 2]], -1),
                  np.stack([a[..., 0, 1] + a[..., 1, 0], a[..., 1, 1] - a[..., 0, 0] - a[..., 2, 2], a[..., 1, 2] + a[..., 2, 1], a[..., 0, 2] - a[..., 2, 0]], -1),
                  np.stack([a[..., 0, 2] + a[..., 2, 0], a[..., 1, 2] + a[..., 2, 1], a[..., 2, 2] - a[..., 0, 0] - a[..., 1, 1], a[..., 1, 0] - a[..., 0, 1]], -1),
                  np.stack([a[..., 2, 1] - a[..., 1, 2], a[..., 0, 2] - a[..., 2, 0], a[..., 1, 0] - a[..., 0, 1], a[..., 0, 0] + a[..., 1, 1] + a[..., 2, 2]], -1)], -2) / 3
    w, V = np.linalg.eigh(K); return V[..., -1]
def nlerp(a, b, t): t = np.asarray(t)[..., None]; b = np.where((a * b).sum(-1, keepdims=True) < 0, -b, b); return nrm(a * (1 - t) + b * t)
def slerp(a, b, t):
    d = (a * b).sum(-1, keepdims=True); b = np.where(d < 0, -b, b); d = np.clip(np.abs(d), 0, 1); th = np.arccos(d); s = np.sin(th); t = np.asarray(t)[..., None]
    return np.where(s < 1e-5, nrm(a * (1 - t) + b * t), (np.sin((1 - t) * th) * a + np.sin(t * th) * b) / np.maximum(s, 1e-9))
def twist(q, axis):
    """twist of q around unit axis -> quaternion"""
    d = (q[..., :3] * axis).sum(-1, keepdims=True); return nrm(np.concatenate([d * axis, q[..., 3:]], -1) + [0, 0, 0, 1e-9])
def unroll(q):
    """make consecutive quaternions continuous along axis 0"""
    q = q.copy(); d = (q[1:] * q[:-1]).sum(-1); s = np.cumprod(np.where(d < 0, -1., 1.), 0); q[1:] *= s[..., None]; return q

class Rig:
    """Bind pose of one character: joint heads J (NB,3) in bind space; C (NB,4) bind->canonical; off (NB,3) canonical parent->child offsets."""
    def __init__(s, v, hair=None):
        jn = joints(v); s.jn = jn; J = np.zeros((NB, 3))
        for i, n in enumerate(NAMES):
            k = _joint(n)
            if k: J[i] = jn[k]
        h = jn['head____tail']; J[B['hair1']] = J[B['head']] + (0, .12, -.09); J[B['hair2']] = J[B['hair1']] + (0, -.10, -.03); J[B['hair3']] = J[B['hair2']] + (0, -.10, 0)
        if hair is not None: J[[B['hair1'], B['hair2'], B['hair3']]] = hair
        for sd in 'LR': J[B['lid' + sd]] = J[B['eye' + sd]]          # lids hinge around the eyeball centre
        s.J = J; C = np.tile([0., 0, 0, 1], (NB, 1)); I = lambda n: B[n]
        def frame(y, x): y = nrm(y); x = nrm(x - y * (x @ y)); return np.stack([x, y, np.cross(x, y)], 1)     # columns
        for sd, sg in (('L', 1), ('R', -1)):
            up, fo = J[I('fore' + sd)] - J[I('arm' + sd)], J[I('hand' + sd)] - J[I('fore' + sd)]; hd = J[I('md1' + sd)] - J[I('hand' + sd)]
            hinge = -nrm(np.cross(up, fo)); hinge = hinge if hinge @ [sg * .0 + 0, .0, 0] >= 0 else hinge
            # elbow flexion brings the hand forward: rotation about -X. cross(up, fo) is the flexion axis
            ax = nrm(np.cross(up, fo)); ax = -ax
            C[I('arm' + sd)] = mq(frame(-up, ax).T)
            C[I('fore' + sd)] = mq(frame(-fo, ax).T)
            # hand: palm normal from the knuckle line
            kn = nrm(J[I('ix1' + sd)] - J[I('pk1' + sd)]); m = frame(-hd, np.cross(-nrm(hd), kn)); C[I('hand' + sd)] = mq(m.T)   # canonical: fingers down, thumb/index forward (+Z)
            C[I('armT' + sd)] = C[I('arm' + sd)]; C[I('foreT' + sd)] = C[I('fore' + sd)]
            for f in ('th1', 'th2', 'th3'): C[I(f + sd)] = C[I('hand' + sd)]
            for f in ('ix', 'md', 'rg', 'pk'):
                a, b = J[I(f + '1' + sd)], J[I(f + '2' + sd)]; tip = jn[f"finger{dict(ix=2, md=3, rg=4, pk=5)[f]}-3.{sd}____tail"]
                hx = np.array(qmat(C[I('hand' + sd)])).T @ [1, 0, 0]
                C[I(f + '1' + sd)] = mq(frame(-(b - a), hx).T); C[I(f + '2' + sd)] = mq(frame(-(tip - b), hx).T)
            th, sh = J[I('shin' + sd)] - J[I('thigh' + sd)], J[I('foot' + sd)] - J[I('shin' + sd)]; ft = J[I('toe' + sd)] - J[I('foot' + sd)]; ft[1] = 0
            side = nrm(np.cross([0, 1, 0], nrm(ft)))
            C[I('thigh' + sd)] = mq(frame(-th, side).T); C[I('shin' + sd)] = mq(frame(-sh, side).T)
            C[I('foot' + sd)] = mq(frame(np.array([0, 1., 0]), side).T); C[I('toe' + sd)] = C[I('foot' + sd)]
        s.C = C; s.off = np.zeros((NB, 3))
        for i, p in enumerate(PARENT):
            s.off[i] = J[i] if p < 0 else qrot(C[p], J[i] - J[p])
        g = np.tile([0., 0, 0, 1], (NB, 1)); P = np.zeros((NB, 3))
        for i, p in enumerate(PARENT):
            if p >= 0: P[i] = P[p] + s.off[i]
        s.sole = -(P[I('footL')][1] - J[I('footL')][1])      # hips height that puts the canonical pose on the ground
        s.leg = float(np.linalg.norm(s.off[I('shinL')]) + np.linalg.norm(s.off[I('footL')]))
    def fk(s, q, root):
        """q (...,NB,4) local canonical rotations, root (...,3) hips position -> global quats, joint positions"""
        G = np.zeros_like(q); P = np.zeros(q.shape[:-1] + (3,))
        for i, p in enumerate(PARENT):
            if p < 0: G[..., i, :] = q[..., i, :]; P[..., i, :] = root
            else: G[..., i, :] = qmul(G[..., p, :], q[..., i, :]); P[..., i, :] = P[..., p, :] + qrot(G[..., p, :], np.broadcast_to(s.off[i], P[..., i, :].shape))
        return G, P
    def skin(s, G, P, v, W):
        """single pose: linear blend skinning; W (n,NB). armT/foreT get their twist like the runtime does"""
        G = G.copy(); P = P.copy(); twist_fix(G, P, s)
        M = qmat(qmul(G, s.C)); T = P - np.einsum('bij,bj->bi', M, s.J); R = np.einsum('nb,bij->nij', W, M); t = W @ T
        return np.einsum('nij,nj->ni', R, v) + t
def twist_fix(G, P, rig):
    """Spread shoulder and forearm twist over the helper bones (mirrored in the runtime: rig.ts)."""
    Y = np.array([0, 1., 0])
    for sd in 'LR':
        c, a, at, f, ft, h = (B[n + sd] for n in ('clav', 'arm', 'armT', 'fore', 'foreT', 'hand'))
        la = qmul(qinv(G[c]), G[a]); tw = twist(la, Y); full = G[a].copy(); G[at] = full; G[a] = qmul(full, qinv(slerp(np.array([0., 0, 0, 1]), tw, .65)))
        lf = qmul(qinv(full), G[f]); tf = twist(lf, Y); lh = qmul(qinv(G[f]), G[h]); th = twist(lh, Y); ff = G[f].copy()
        G[f] = qmul(ff, qinv(slerp(np.array([0., 0, 0, 1]), tf, .6))); G[ft] = qmul(ff, slerp(np.array([0., 0, 0, 1]), th, .5))
