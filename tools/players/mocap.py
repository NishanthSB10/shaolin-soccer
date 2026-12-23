"""CMU mocap (BVH conversion by B. Hahne, cgspeed) -> canonical clips on the game skeleton."""
import numpy as np, functools, os
from skel import *
BVH = f'{SRC}/chars/bvh'
def read(fn):
    L = open(fn).read().split('\n'); names, par, off, ch, stack, i, end = [], [], [], [], [], 0, {}
    while not L[i].startswith('MOTION'):
        s = L[i].split()
        if s and s[0] in ('ROOT', 'JOINT'): names.append(s[1]); par.append(stack[-1] if stack else -1); off.append(None); ch.append(0); cur = len(names) - 1
        elif s and s[0] == 'End': cur = -2 - (len(names) - 1)
        elif s and s[0] == '{': stack.append(cur)
        elif s and s[0] == '}': stack.pop()
        elif s and s[0] == 'OFFSET':
            o = [float(x) for x in s[1:4]]
            if stack[-1] >= 0: off[stack[-1]] = o
            else: end[-2 - stack[-1]] = o
        elif s and s[0] == 'CHANNELS': ch[stack[-1]] = int(s[1])
        i += 1
    n = int(L[i + 1].split()[1]); dt = float(L[i + 2].split()[2]); D = np.array([[float(x) for x in l.split()] for l in L[i + 3:i + 3 + n] if l.strip()])
    return names, par, np.array(off), D, round(1 / dt)
MAP = dict(hips='Hips', spine1='LowerBack', spine2='Spine', chest='Spine1', neck='Neck1', head='Head')
for a, b in (('L', 'Left'), ('R', 'Right')): MAP.update({'clav' + a: b + 'Shoulder', 'arm' + a: b + 'Arm', 'fore' + a: b + 'ForeArm', 'hand' + a: b + 'Hand', 'thigh' + a: b + 'UpLeg', 'shin' + a: b + 'Leg', 'foot' + a: b + 'Foot', 'toe' + a: b + 'ToeBase'})

@functools.lru_cache(8)
def load(name, fps=30):
    """-> (global canonical quats (T,NB,4), hips pos (T,3) in units of the source leg length, fps). Frame 0 of CMU files is a T-pose and is dropped."""
    names, par, off, D, f0 = read(f'{BVH}/{name}.bvh'); st = max(1, round(f0 / fps)); D = D[1:][::st]; T = len(D); ix = {n: i for i, n in enumerate(names)}
    r = np.radians(D[:, 3:].reshape(T, len(names), 3)); qs = qmul(qmul(qax((0, 0, 1), r[..., 0]), qax((0, 1, 0), r[..., 1])), qax((1, 0, 0), r[..., 2])); G = np.zeros_like(qs); P = np.zeros((T, len(names), 3))
    for i, p in enumerate(par):
        if p < 0: G[:, i] = qs[:, i]; P[:, i] = D[:, :3]
        else: G[:, i] = qmul(G[:, p], qs[:, i]); P[:, i] = P[:, p] + qrot(G[:, p], np.broadcast_to(off[i], (T, 3)))
    out = np.zeros((T, NB, 4)); out[..., 3] = 1; dn = np.array([0, -1., 0])
    def child(n): return off[[i for i, p in enumerate(par) if p == ix[n]][0]]
    for b, sn in MAP.items():
        K = np.array([0., 0, 0, 1])
        if b[:-1] in ('arm', 'fore', 'hand'): K = qax((0, 0, 1), np.pi / 2 * (1 if b[-1] == 'L' else -1))
        elif b[:-1] in ('thigh', 'shin'): K = qbetween(dn, child(sn))
        out[:, B[b]] = qmul(G[:, ix[sn]], K)
    for i, p in enumerate(PARENT):
        if NAMES[i] not in MAP: out[:, i] = out[:, p]
    leg = np.linalg.norm(off[ix['LeftLeg']]) + np.linalg.norm(off[ix['LeftFoot']])
    hip = P[:, ix['Hips']]; mid = (P[:, ix['LeftUpLeg']] + P[:, ix['RightUpLeg']]) / 2       # thigh joints are the reliable height
    fl = np.percentile(np.minimum(P[:, ix['LeftToeBase'], 1], P[:, ix['RightToeBase'], 1]), 5)
    mid = mid - [0, fl, 0]
    return unroll(out), mid / leg, fps
def tolocal(G):
    q = G.copy()
    for i, p in enumerate(PARENT):
        if p >= 0: q[..., i, :] = qmul(qinv(G[..., p, :]), G[..., i, :])
    return q
