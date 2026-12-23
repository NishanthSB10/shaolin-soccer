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
def kicks():
    c = kickdir('10_03', .6, 2.0, 1.13); k = .53       # contact at .53 of the excerpt
    C['kick'] = inplace(c, .22).warp([k - .16, k, k + .12, k + .32, k + .72], [0, .1, .22, .36, .62]); C['kick'].meta['hit'] = .1
    c = kickdir('10_01', 4.3, 6.0, 4.95); f = feet(c)[1]
def main():
    locomotion(); kicks()
    for n, c in C.items(): c.meta.pop('ev', None)
    b = export(C, OUT); print({n: (c.T, round(c.T / c.fps, 2), c.meta.get('step')) for n, c in C.items()}, b, 'bytes')
def strips(fn, names, n=13, az=1.1):
    from preview import Dummy; D = Dummy(); D.rig = ref(); D.v = ref().verts[bodymesh()[0]]; rows = []
    for a in names: nm, *r = a.split(':'); c = C[nm]; rows.append(D.strip(c.q, c.root, n, float(r[0]) if r else az, lab=f'{nm} {c.T / c.fps:.2f}s', fps=c.fps, track=False if c.root[:, 1].min() < .5 else True))
    save(fn, np.vstack(rows))
if __name__ == '__main__':
    main()
    if '--sheet' in sys.argv: i = sys.argv.index('--sheet'); strips(sys.argv[i + 1], sys.argv[i + 2:] or list(C))
