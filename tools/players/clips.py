"""The clip list: python3 clips.py [--sheet /tmp/x.jpg name ...]. Writes client/public/assets/players/clips.bin. Times are in sim seconds and match shared/src/sim/acts.ts."""
import sys
from anim import *
OUT = os.path.abspath(f'{HERE}/../../client/public/assets/players/clips.bin')
C = {}
def kickdir(name, t0, t1, tc, foot='R', back=.1):
    """excerpt whose heading is the direction the kicking foot travels at contact tc"""
    c = filt(cut(name, t0, t1), .008); G, P = feet(c); i = int((tc - t0) * FPS); f = P[:, B['foot' + foot]]; d = f[i + 1] - f[i - 1]; Y = qax((0, 1, 0), -np.arctan2(d[0], d[2])); c.q[:, 0] = qmul(Y, c.q[:, 0]); c.root = qrot(Y, c.root - c.root[i] * [1, 0, 1]) ; return c
def locomotion():
    C['walk'] = cycle('35_01', 0, 9); C['jog'] = cycle('35_24', 0, 9); C['run'] = cycle('104_37', 0, 9); C['sprint'] = cycle('78_12', 0, 9); C['sprint'] = add(C['sprint'], dict(hips=(7, 0, 0), head=(-5, 0, 0)))
    C['back'] = cycle('143_39', 1, 4); C['backjog'] = cycle('35_24', 0, 9, rev=True); C['backjog'] = add(C['backjog'], dict(hips=(4, 0, 0), spine1=(8, 0, 0)))
    c = filt(cut('77_02', .3, 7.4), .05); c = ground(inplace(c, 1.2)); C['idle'] = loop_blend(c, 1.2); c = filt(cut('77_03', 2.2, 8.0), .04); C['ready'] = loop_blend(ground(inplace(c, 1.2)), 1.)
def withct(c, fn):
    """contact flags are measured before the travel is removed, then follow every retiming"""
    ct = contacts(c, hmax=.05, smax=1.6); d = fn(c); return d, ct
def warpct(c, ct, src, dst): d = c.warp(src, dst); t = np.interp(np.linspace(dst[0], dst[-1], d.T), dst, src) * c.fps; d.meta['ct'] = ct[np.clip(np.round(t).astype(int), 0, len(ct) - 1)]; return d
ARMS = dict(arm=(8, 0, 12), fore=(-22, 0, 0), clav=(0, 0, 0))
def kicks():
    c = kickdir('10_03', .6, 2.0, 1.13); k = .53       # contact at .53 of the excerpt
    ct = contacts(c, hmax=.05, smax=1.6); ct[int((k - .22) * FPS):int((k + .3) * FPS), 0] = True; ct[int((k - .3) * FPS):int((k + .28) * FPS), 1] = False; i = inplace(c, .22); C['kick'] = warpct(i, ct, [k - .16, k, k + .12, k + .32, k + .72], [0, .1, .22, .36, .62]); C['kick'].meta['hit'] = .1
    C['lob'] = warpct(add(i, dict(spine1=(-9, 0, 0), spine2=(-7, 0, 0), chest=(-5, 0, 0), thighR=(-6, 0, 0))), ct, [k - .14, k, k + .12, k + .32, k + .68], [0, .09, .2, .34, .56]); C['lob'].meta['hit'] = .09
    # inside-of-the-foot pass
    B0 = dict(spine1=(8, 0, 0), spine2=(6, 0, 0), chest=(2, 0, 0), head=(6, 0, 0), hand=(0, 0, 0))
    a = pose({**B0, 'hips': (6, -14, 0), 'chest': (2, 18, 0), 'armL': (-34, 0, 34), 'foreL': (-38, 0, 0), 'armR': (34, 0, -30), 'foreR': (-40, 0, 0), 'thighR': (30, -34, -6), 'shinR': (42, 0, 0), 'footR': (6, 0, 0)}, (0, -.05, -.10), lf=(.09, 0, .06, 6))
    b = pose({**B0, 'hips': (4, 2, 0), 'chest': (2, 4, 0), 'armL': (-8, 0, 40), 'foreL': (-30, 0, 0), 'armR': (8, 0, -34), 'foreR': (-34, 0, 0), 'thighR': (-20, -66, -7), 'shinR': (26, 0, 0), 'footR': (-12, 0, 0)}, (0, -.05, -.02), lf=(.09, 0, .02, 6))
    d = pose({**B0, 'hips': (0, 14, 0), 'chest': (0, -12, 0), 'armL': (24, 0, 34), 'foreL': (-26, 0, 0), 'armR': (-22, 0, -30), 'foreR': (-40, 0, 0), 'thighR': (-46, -58, -4), 'shinR': (24, 0, 0), 'footR': (-12, 0, 0)}, (0, -.03, .02), lf=(.09, 0, -.04, 6))
    e = pose({**B0, 'hips': (4, 4, 0), 'arm': (0, 0, 14), 'fore': (-34, 0, 0), 'thighR': (-20, -14, -3), 'shinR': (30, 0, 0)}, (0, -.03, 0), lf=(.09, 0, -.12, 6, -20))
    C['pass'] = seq([(0, a), (.07, b), (.17, d), (.40, e)], hit=.07)
    # volley = roundhouse kick
    c = kickdir('135_07', .55, 1.75, 1.0); G, P_ = feet(c); f = P_[:, B['footR']]; sp = np.linalg.norm(np.gradient(f, axis=0), axis=1); k = int(np.argmax(np.where(f[:, 1] > .7, sp, 0))) / FPS; c = kickdir('135_07', .55, 1.75, .55 + k); ct = contacts(c, hmax=.06, smax=1.6); print('volley contact', k, P_[int(k * FPS), B['footR']] - c.root[int(k * FPS)]); C['volley'] = warpct(inplace(c, .25), ct, [max(0, k - .22), k, k + .16, min(k + .55, c.dur)], [0, .12, .26, .58]); C['volley'].meta['hit'] = .12
    # bicycle kick
    a = pose(dict(hips=(-32, 0, 0), spine1=(-6, 0, 0), chest=(-4, 0, 0), head=(18, 0, 0), arm=(-70, 0, 58), fore=(-30, 0, 0), thighL=(-88, 0, 6), shinL=(70, 0, 0), thighR=(12, 0, -6), shinR=(62, 0, 0), footR=(20, 0, 0)), (0, .02, -.02))
    b = pose(dict(hips=(-84, 0, 0), spine1=(10, 0, 0), spine2=(8, 0, 0), chest=(4, 0, 0), head=(34, 0, 0), arm=(-28, 0, 84), fore=(-20, 0, 0), thighL=(-46, 0, 10), shinL=(74, 0, 0), thighR=(-86, 0, -4), shinR=(16, 0, 0), footR=(30, 0, 0)), (0, .06, -.14))
    d = pose(dict(hips=(-104, 0, 0), spine1=(12, 0, 0), spine2=(10, 0, 0), chest=(6, 0, 0), head=(36, 0, 0), arm=(10, 0, 92), fore=(-14, 0, 0), thighL=(-8, 0, 14), shinL=(58, 0, 0), thighR=(-112, 0, -2), shinR=(12, 0, 0), footR=(30, 0, 0)), (0, .0, -.18))
    e = pose(dict(hips=(-92, 0, 0), spine1=(16, 0, 0), spine2=(14, 0, 0), chest=(8, 0, 0), head=(40, 0, 0), arm=(30, 0, 74), fore=(-24, 0, 0), thighL=(-52, 0, 14), shinL=(70, 0, 0), thighR=(-72, 0, -10), shinR=(44, 0, 0)), (0, -.66, -.16))
    g = pose(dict(hips=(-72, 0, 0), spine1=(20, 0, 0), spine2=(18, 0, 0), chest=(12, 0, 0), head=(26, 0, 0), arm=(36, 0, 48), fore=(-30, 0, 0), thighL=(-92, 0, 12), shinL=(110, 0, 0), thighR=(-88, 0, -14), shinR=(98, 0, 0)), (0, -.78, -.12))
    h = pose(dict(hips=(14, 0, 0), spine1=(24, 0, 0), spine2=(16, 0, 0), head=(-20, 0, 0), arm=(-28, 0, 26), fore=(-40, 0, 0), thigh=(-100, 6, 12), shin=(120, 0, 0)), (0, -.46, 0), lf=(.15, 0, .05, 12), rf=(-.15, 0, -.06, -12, -20))
    C['bicycle'] = seq([(0, a), (.2, b), (.34, d), (.58, e), (.72, g), (.96, h)], hit=.2, drag=.012)
    # header
    a = pose(dict(hips=(-16, 0, 0), spine1=(-16, 0, 0), spine2=(-14, 0, 0), chest=(-10, 0, 0), neck=(-8, 0, 0), head=(-12, 0, 0), arm=(-46, 0, 46), fore=(-60, 0, 0), thigh=(22, 0, 8), shin=(56, 0, 0), foot=(25, 0, 0)), (0, .02, -.08))
    b = pose(dict(hips=(12, 0, 0), spine1=(18, 0, 0), spine2=(14, 0, 0), chest=(6, 0, 0), neck=(12, 0, 0), head=(2, 0, 0), arm=(34, 0, 40), fore=(-70, 0, 0), thigh=(-34, 0, 8), shin=(30, 0, 0), foot=(25, 0, 0)), (0, .02, .03))
    d = pose(dict(hips=(16, 0, 0), spine1=(22, 0, 0), spine2=(14, 0, 0), chest=(8, 0, 0), neck=(20, 0, 0), head=(16, 0, 0), arm=(40, 0, 44), fore=(-50, 0, 0), thigh=(-40, 0, 9), shin=(38, 0, 0), foot=(20, 0, 0)), (0, .0, .04))
    e = pose(dict(hips=(6, 0, 0), spine1=(8, 0, 0), arm=(-6, 0, 30), fore=(-40, 0, 0), thigh=(-24, 0, 8), shin=(34, 0, 0)), (0, -.02, 0))
    C['header'] = seq([(0, a), (.12, b), (.2, d), (.5, e)], hit=.12)
    # first touch
    a = pose({**B0, 'hips': (4, 0, 2), 'arm': (0, 0, 26), 'fore': (-34, 0, 0), 'thighR': (-38, -30, -5), 'shinR': (36, 0, 0), 'footR': (-10, 0, 0)}, (.02, -.04, 0), lf=(.09, 0, .0, 5)); b = pose({**B0, 'hips': (6, 4, 2), 'arm': (4, 0, 28), 'fore': (-38, 0, 0), 'thighR': (-22, -34, -5), 'shinR': (42, 0, 0), 'footR': (0, 0, 0)}, (.02, -.06, 0), lf=(.09, 0, .0, 5)); d = pose({**B0, 'hips': (6, 0, 0), 'arm': (0, 0, 16), 'fore': (-34, 0, 0)}, (0, -.03, 0), lf=(.09, 0, -.02, 5), rf=(-.09, 0, .06, -5)); C['trap'] = seq([(0, a), (.1, b), (.26, d)], hit=.0)
    # upper body wind-up while a shot is being charged (time = charge)
    a = pose({**B0, 'chest': (2, -4, 0), 'armL': (-10, 0, 22), 'foreL': (-40, 0, 0), 'armR': (10, 0, -20), 'foreR': (-46, 0, 0)}); b = pose({**B0, 'spine1': (2, 6, 0), 'spine2': (-2, 12, 0), 'chest': (-4, 20, 0), 'head': (8, -16, 0), 'armL': (-52, -10, 62), 'foreL': (-22, 0, 0), 'armR': (38, 0, -62), 'foreR': (-26, 0, 0), 'clavL': (0, 0, 6), 'clavR': (0, 0, -8)}); C['charge'] = seq([(0, a), (.45, pose({**B0, 'spine2': (2, 8, 0), 'chest': (0, 12, 0), 'head': (8, -8, 0), 'armL': (-40, -5, 46), 'foreL': (-28, 0, 0), 'armR': (28, 0, -46), 'foreR': (-34, 0, 0)})), (1, b)])
    # poke tackle
    a = pose({**B0, 'hips': (14, 10, 0), 'armL': (20, 0, 40), 'foreL': (-30, 0, 0), 'armR': (-30, 0, -44), 'foreR': (-30, 0, 0)}, (0, -.16, .02), lf=(.12, 0, -.16, 20, -25), rf=(-.10, .05, .38, -6, 12)); b = pose({**B0, 'hips': (16, 20, 0), 'spine1': (14, 0, 0), 'armL': (36, 0, 52), 'foreL': (-26, 0, 0), 'armR': (-40, 0, -56), 'foreR': (-24, 0, 0)}, (0, -.30, .10), lf=(.14, 0, -.26, 30, -40), rf=(-.06, .03, .80, -4, 14)); d = pose({**B0, 'hips': (10, 0, 0), 'arm': (0, 0, 28), 'fore': (-44, 0, 0)}, (0, -.10, 0), lf=(.11, 0, .10, 8), rf=(-.11, 0, .12, -8))
    C['tackle'] = seq([(0, a), (.11, b), (.26, b), (.48, d)])
    # sliding tackle: right leg reaches, left tucked under, left hand on the turf, pops up at the end
    a = pose(dict(hips=(-18, 12, 6), spine1=(10, 0, 0), spine2=(8, 0, 0), head=(16, 0, 0), arm=(20, 0, 44), fore=(-30, 0, 0), thighL=(-46, 0, 10), shinL=(92, 0, 0), thighR=(-62, 0, -4), shinR=(20, 0, 0)), (0, -.42, -.10)); b = pose(dict(hips=(-52, 24, 16), spine1=(16, -4, 0), spine2=(14, -6, 0), chest=(8, -8, 0), head=(26, 0, 0), armL=(48, 0, 38), foreL=(-26, 0, 0), handL=(0, 0, 60), armR=(-40, 0, -70), foreR=(-24, 0, 0), thighL=(-40, 34, 24), shinL=(112, 0, 0), thighR=(-44, 0, 0), shinR=(6, 0, 0), footR=(-14, 0, 0)), (0, -.755, -.16)); d = pose(dict(hips=(-58, 26, 18), spine1=(18, -4, 0), spine2=(14, -6, 0), chest=(8, -8, 0), head=(28, 0, 0), armL=(52, 0, 42), foreL=(-20, 0, 0), handL=(0, 0, 60), armR=(-58, 0, -64), foreR=(-34, 0, 0), thighL=(-38, 34, 26), shinL=(116, 0, 0), thighR=(-40, 0, 0), shinR=(10, 0, 0), footR=(-10, 0, 0)), (0, -.765, -.18)); e = pose(dict(hips=(10, 6, 0), spine1=(22, 0, 0), spine2=(12, 0, 0), head=(-14, 0, 0), armL=(18, 0, 30), foreL=(-40, 0, 0), armR=(-40, 0, -26), foreR=(-50, 0, 0)), (0, -.36, 0), lf=(.14, 0, -.10, 14, -30), rf=(-.10, 0, .26, -6)); g = pose({**B0, 'arm': (0, 0, 16), 'fore': (-50, 0, 0)}, (0, -.08, 0), lf=(.10, 0, -.05, 6), rf=(-.10, 0, .10, -6))
    C['slide'] = seq([(0, a), (.13, b), (.58, d), (.84, e), (1.0, g)], drag=.01)
    # spin dodge (basketball spin move)
    c = filt(cut('78_13', .10, .98, face=.10), .01); f = qrot(c.q[:, 0], np.array([0, 0, 1.])); yaw = np.unwrap(np.arctan2(f[:, 0], f[:, 2])); fix = (np.round(yaw[-1] / (2 * np.pi)) * 2 * np.pi - yaw[-1]) * np.linspace(0, 1, c.T); print('spin turns', yaw[-1] / 2 / np.pi); ct = contacts(c, hmax=.06, smax=1.8); c = inplace(c, .2); Y = qax((0, 1, 0), fix); c.q[:, 0] = qmul(Y, c.q[:, 0]); c.root = qrot(Y, c.root); C['skill'] = warpct(c, ct, [0, c.dur], [0, .48])
def air():
    a = pose(dict(hips=(4, 6, 0), spine1=(-4, 0, 0), chest=(-4, -8, 0), head=(-6, 0, 0), armL=(-96, 0, 34), foreL=(-40, 0, 0), armR=(-60, 0, -40), foreR=(-52, 0, 0), thighL=(14, 0, 6), shinL=(30, 0, 0), footL=(35, 0, 0), thighR=(-66, 0, -6), shinR=(74, 0, 0), footR=(20, 0, 0)), (0, .03, 0))
    b = pose(dict(hips=(8, 4, 0), spine1=(6, 0, 0), spine2=(4, 0, 0), arm=(-58, 0, 64), fore=(-34, 0, 0), thighL=(-10, 0, 9), shinL=(66, 0, 0), footL=(30, 0, 0), thighR=(-58, 0, -9), shinR=(82, 0, 0), footR=(18, 0, 0)), (0, .02, 0))
    d = pose(dict(hips=(6, 0, 0), spine1=(8, 0, 0), spine2=(6, 0, 0), head=(12, 0, 0), arm=(-24, 0, 74), fore=(-28, 0, 0), thighL=(-24, 0, 9), shinL=(34, 0, 0), footL=(12, 0, 0), thighR=(-34, 0, -9), shinR=(28, 0, 0), footR=(8, 0, 0)), (0, 0, 0)); C['jump'] = seq([(0, a), (.5, b), (1, d)])
    a = pose(dict(hips=(10, 0, 0), spine1=(8, 0, 0), arm=(20, 0, 40), fore=(-50, 0, 0), thigh=(-64, 0, 8), shin=(96, 0, 0), foot=(20, 0, 0)), (0, -.04, 0)); b = pose(dict(hips=(14, 16, 0), spine1=(-8, 0, 0), spine2=(-6, -6, 0), chest=(-6, -14, 0), head=(-10, 6, 0), armL=(-128, 0, 12), foreL=(-14, 0, 0), handL=(0, 0, 30), armR=(34, 0, -62), foreR=(-10, 0, 0), handR=(0, 0, -30), thighL=(40, 0, 6), shinL=(26, 0, 0), footL=(48, 0, 0), thighR=(-92, 0, -4), shinR=(96, 0, 0), footR=(40, 0, 0)), (0, .05, .02)); d = pose(dict(hips=(12, 12, 0), spine1=(-4, 0, 0), chest=(-4, -10, 0), armL=(-104, 0, 36), foreL=(-22, 0, 0), armR=(16, 0, -78), foreR=(-14, 0, 0), thighL=(34, 0, 8), shinL=(40, 0, 0), footL=(44, 0, 0), thighR=(-74, 0, -6), shinR=(84, 0, 0), footR=(34, 0, 0)), (0, .03, 0)); C['windstep'] = seq([(0, a), (.13, b), (.55, d)], drag=.02)
    K = []
    for i in range(5): s, k = np.sin(i * np.pi / 2), np.cos(i * np.pi / 2); K.append((i * .2, pose(dict(hips=(10 + 3 * s, 4 * k, 2 * s), spine1=(8, 0, 0), chest=(0, 6 * s, 0), head=(14, 0, 0), armL=(-40 + 34 * s, 0, 78 + 22 * k), foreL=(-30 + 10 * k, 0, 0), armR=(-40 - 34 * s, 0, -78 + 22 * k), foreR=(-30 - 10 * k, 0, 0), thighL=(-26 + 24 * k, 0, 10), shinL=(46 - 18 * k, 0, 0), footL=(20, 0, 0), thighR=(-26 - 24 * k, 0, -10), shinR=(46 + 18 * k, 0, 0), footR=(20, 0, 0)))))
    c = seq(K); c.q, c.root = c.q[:-1], c.root[:-1]; c.meta['loop'] = True; C['fall'] = c
    a = pose(dict(hips=(-10, 6, 4), spine1=(-12, 0, 0), spine2=(-12, 6, 0), chest=(-8, 8, 0), head=(-18, 0, 0), armL=(-62, 0, 74), foreL=(-24, 0, 0), armR=(-30, 0, -88), foreR=(-20, 0, 0)), (0, -.06, -.10), lf=(.14, 0, -.26, 12, -20), rf=(-.12, .06, .14, -10, 20)); b = pose(dict(hips=(12, -10, -5), spine1=(16, 0, 0), spine2=(10, -6, 0), head=(-4, 0, 0), armL=(24, 0, 70), foreL=(-30, 0, 0), armR=(-64, 0, -60), foreR=(-24, 0, 0)), (0, -.13, .02), lf=(.16, 0, .20, 14), rf=(-.14, 0, -.22, -12, -30)); d = pose(dict(hips=(6, 0, 0), spine1=(8, 0, 0), arm=(0, 0, 26), fore=(-36, 0, 0)), (0, -.05, 0), lf=(.11, 0, .06, 8), rf=(-.11, 0, -.04, -8)); C['stagger'] = seq([(0, a), (.2, b), (.5, d)], drag=.02)
    # knockdowns: mocap stunt falls, then a kip-up / push-up burst
    c = filt(cut('90_17', 2.9, 4.4, face=2.9), .012); C['down_b'] = inplace(c, .35); c = filt(cut('90_16', 3.05, 4.7, face=3.05), .012); C['down_f'] = inplace(c, .35)
def fallfix():
    """lying bodies rest on the turf: use the real skin of the reference body to find the lowest point"""
    r = ref(); i0 = bodymesh()[0]; sel = i0[::23]; V = r.verts[sel]; W = base_weights()[sel]
    for n in ('down_b', 'down_f', 'slide', 'bicycle', 'up_b', 'up_f', 'dive_lo', 'dive_hi', 'cel_2', 'dive_f'):
        if n not in C: continue
        c = C[n]; low = np.zeros(c.T)
        for t in range(0, c.T): G, P_ = r.fk(c.q[t], c.root[t]); low[t] = r.skin(G, P_, V, W)[:, 1].min()
        tgt = -.005; air_ = n in ('bicycle', 'dive_lo', 'dive_hi', 'dive_f'); d = np.where(low < tgt, tgt - low, 0); t = np.arange(c.T) / c.fps
        if n in ('down_b', 'down_f'): d = np.where(t > .55, tgt - low, d)
        if n == 'slide': d = np.where((t > .1) & (t < .62), tgt - low, d)
        if n.startswith('up_'): d = np.where(t < .1, tgt - low, d)
        c.root[:, 1] += gauss(d, .03, c.fps)
def main():
    locomotion(); kicks(); air(); fallfix()
    for n, c in C.items(): c.meta.pop('ev', None)
    b = export(C, OUT); print({n: (c.T, round(c.T / c.fps, 2), c.meta.get('step')) for n, c in C.items()}, b, 'bytes')
def strips(fn, names, n=13, az=1.1):
    from preview import Dummy; D = Dummy(); D.rig = ref(); D.v = ref().verts[bodymesh()[0]]; rows = []
    for a in names: nm, *r = a.split(':'); c = C[nm]; rows.append(D.strip(c.q, c.root, n, float(r[0]) if r else az, lab=f'{nm} {c.T / c.fps:.2f}s', fps=c.fps, track=False if c.root[:, 1].min() < .5 else True))
    save(fn, np.vstack(rows))
if __name__ == '__main__':
    main()
    if '--sheet' in sys.argv: i = sys.argv.index('--sheet'); strips(sys.argv[i + 1], sys.argv[i + 2:] or list(C))
