"""Filmstrips: python3 preview.py out.jpg name[:t0:t1[:az]] ...   (raw mocap, one row per clip)"""
import sys; from mocap import *; from cast import CAST
class Dummy:
    def __init__(s, ci=0):
        c = CAST[ci]; v = morph(**c['m'], detail=c['d']) * .1; i0, f, uv = bodymesh(); v -= [0, v[i0][:, 1].min(), 0]
        s.rig = Rig(v); s.v = v[i0]; s.f = f; s.W = base_weights()[i0]; s.uv = uv; s.hipoff = (s.rig.off[B['thighL']] + s.rig.off[B['thighR']]) / 2
        # colour by part so limbs read clearly: left blue, right orange
        w = s.W; L = w[:, [i for i, n in enumerate(NAMES) if n.endswith('L')]].sum(1)[:, None]; R = w[:, [i for i, n in enumerate(NAMES) if n.endswith('R')]].sum(1)[:, None]
        s.col = np.array([.8, .75, .7]) * (1 - L - R) + np.array([.35, .55, .95]) * L + np.array([.95, .55, .3]) * R
    def frame(s, q, root, cam, at, size, fov=24, ball=None, floor=True):
        G, P = s.rig.fk(q, root); vv = s.rig.skin(G, P, s.v, s.W); parts = [dict(v=vv, f=s.f, n=normals(vv, s.f), color=s.col)]
        if floor:
            g = np.arange(-6, 6.1, .5); a, b = np.meshgrid(g, g); o = np.round(np.array([at[0], 0, at[2]]) * 2) / 2; fv = np.stack([a.ravel() + o[0], a.ravel() * 0, b.ravel() + o[2]], 1); n = len(g); k = np.arange(n * n).reshape(n, n)
            qd = np.stack([k[:-1, :-1], k[1:, :-1], k[1:, 1:], k[:-1, 1:]], -1).reshape(-1, 4); chk = ((np.round(fv[qd[:, 0], 0] * 2) + np.round(fv[qd[:, 0], 2] * 2)) % 2 == 0)
            for c, m in (((.35, .5, .35), chk), ((.42, .58, .42), ~chk)): parts.append(dict(v=fv, f=tris(qd[m]), n=np.tile([0, 1., 0], (len(fv), 1)), color=c, cull=False))
        if ball is not None:
            u, w = np.meshgrid(np.linspace(0, np.pi, 9), np.linspace(0, 2 * np.pi, 15)); bv = np.stack([np.sin(u) * np.cos(w), np.cos(u), np.sin(u) * np.sin(w)], -1).reshape(-1, 3) * .11 + ball; k = np.arange(bv.shape[0]).reshape(u.shape)
            parts.append(dict(v=bv, f=tris(np.stack([k[:-1, :-1], k[1:, :-1], k[1:, 1:], k[:-1, 1:]], -1).reshape(-1, 4)), color=(1, 1, 1), cull=False))
        return render(parts, cam, at, size, fov, ss=1)
    def strip(s, q, root, n=12, az=.9, size=(140, 190), track=True, balls=None, lab='', t=None, fps=30):
        T = len(q); idx = np.linspace(0, T - 1, n).round().astype(int) if t is None else np.array(t); ims = []
        for i in idx:
            a = np.array([root[i][0], .85, root[i][2]]) if track else np.array([root[:, 0].mean(), .9, root[:, 2].mean()]); a[1] = max(.85, root[i][1] - .15) if track else a[1]
            im = s.frame(q[i], root[i], a + np.array([np.sin(az), .16, np.cos(az)]) * 5.4, a, size, ball=None if balls is None else balls[i]); im = im.copy(); cv2.putText(im, f'{i/fps:.2f}', (3, size[1] - 4), 0, .35, (255, 255, 255), 1); ims.append(im)
        r = np.hstack(ims); cv2.putText(r, lab, (4, 12), 0, .42, (255, 255, 0), 1); return r
if __name__ == '__main__':
    D = Dummy(); rows = []; n = 13
    for a in sys.argv[2:]:
        if not os.path.exists(f"{BVH}/{a.split(':')[0]}.bvh"): print('missing', a); continue
        p = a.split(':'); G, root, fps = load(p[0]); t0 = float(p[1]) if len(p) > 1 and p[1] else 0; t1 = float(p[2]) if len(p) > 2 and p[2] else len(G) / fps
        sl = slice(int(t0 * fps), max(int(t0 * fps) + 1, int(t1 * fps))); G, root = G[sl], root[sl] * D.rig.leg - D.hipoff * [1, 1, 1] * [0, 1, 0]
        v = np.linalg.norm(np.diff(root[:, [0, 2]], axis=0), axis=1).mean() * fps if len(root) > 1 else 0
        rows.append(D.strip(tolocal(G), root, n, float(p[3]) if len(p) > 3 else .9, lab=f'{a}  {len(G)/fps:.1f}s v={v:.1f} hip={root[:,1].min():.2f}..{root[:,1].max():.2f}'))
    save(sys.argv[1], np.vstack(rows))
