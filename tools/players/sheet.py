"""Contact sheets of the real controller without a browser: python3 sheet.py out.jpg recipe [recipe...]   (recipes in recipes.py)"""
import sys, json, subprocess
from kit import *; from cast import CAST; import recipes
ROOT = os.path.abspath(f'{HERE}/../..'); O = f'{ROOT}/client/public/assets/players'; _c = {}
def load(ci, kit='home', gk=False):
    k = (ci, kit, gk)
    if k in _c: return _c[k]
    z = np.load(f'{WORK}/prev{ci}.npz'); kp = z['KP'][z['KT'][:, 0]]; show = (0, 1, 2, 3, 4, 5) if gk else (0, 1, 2, 3, 4, 6); hv = z['SW'][:, :].argmax(1)
    _c[k] = [dict(v=z['SV'], f=z['ST'], n=z['SN'], uv=z['SU'], W=z['SW'], tex=rgba(f'{O}/c{ci}_skin.webp', 1024)), dict(v=z['KV'], f=z['KT'][np.isin(kp, show)], n=z['KN'], uv=z['KU'], W=z['KW'], tex=rgba(f'{O}/kit_{kit}.webp', 1024), cull=False, spec=.04), dict(v=z['HV'], f=z['HT'], n=z['HN'], uv=z['HU'], W=z['HW'], tex=rgba(f'{O}/c{ci}_hair.webp'), cull=False, acut=.35)]; return _c[k]
def posed(ci, fr, kit='home', gk=False, fp=False):
    M = fr[10:].reshape(-1, 4, 4).transpose(0, 2, 1); s, c = np.sin(fr[3]), np.cos(fr[3]); Y = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]); out = []
    for i, p in enumerate(load(ci, kit, gk)):
        if fp and i == 2: continue
        A = np.einsum('nb,bij->nij', p['W'].astype(np.float32), M[:, :3].astype(np.float32)); v = np.einsum('nij,nj->ni', A[:, :, :3], p['v']) + A[:, :, 3]; n = np.einsum('nij,nj->ni', A[:, :, :3], p['n']); f = p['f']
        if fp and i == 0: h = p['W'][:, [B['head'], B['jaw'], B['eyeL'], B['eyeR'], B['lidL'], B['lidR']]].sum(1) + p['W'][:, B['neck']] * .5; f = f[~(h[f] > .32).all(1)]
        out.append({**p, 'v': v @ Y.T + fr[:3], 'n': n @ Y.T, 'f': f})
    return out
_g = None
def ground(at):
    g = np.arange(-7, 7.1, .5); a, b = np.meshgrid(g, g); o = np.round(np.array([at[0], 0, at[2]]) * 2) / 2; fv = np.stack([a.ravel() + o[0], a.ravel() * 0, b.ravel() + o[2]], 1); n = len(g); k = np.arange(n * n).reshape(n, n); qd = np.stack([k[:-1, :-1], k[1:, :-1], k[1:, 1:], k[:-1, 1:]], -1).reshape(-1, 4); chk = ((np.round(fv[qd[:, 0], 0] * 2) + np.round(fv[qd[:, 0], 2] * 2)) % 2 == 0); return [dict(v=fv, f=tris(qd[m]), n=np.tile([0, 1., 0], (len(fv), 1)), color=c, cull=False, spec=0) for c, m in (((.20, .34, .18), chk), ((.25, .41, .22), ~chk))]
def ball(p): u, w = np.meshgrid(np.linspace(0, np.pi, 9), np.linspace(0, 2 * np.pi, 15)); bv = np.stack([np.sin(u) * np.cos(w), np.cos(u), np.sin(u) * np.sin(w)], -1).reshape(-1, 3) * .11 + p; k = np.arange(bv.shape[0]).reshape(u.shape); return dict(v=bv, f=tris(np.stack([k[:-1, :-1], k[1:, :-1], k[1:, 1:], k[:-1, 1:]], -1).reshape(-1, 4)), color=(1, 1, 1), cull=False)
def run(fn, names):
    S = [s for n in names for s in recipes.R[n]()]; json.dump(S, open(f'{WORK}/sc.json', 'w')); print(subprocess.run(['npx', 'tsx', 'tools/players/dump.ts', f'{WORK}/sc.json', f'{WORK}/sc.bin'], cwd=ROOT, capture_output=True, text=True)); info = json.load(open(f'{WORK}/sc.bin.json')); F = np.fromfile(f'{WORK}/sc.bin', np.float32).reshape(-1, 10 + 56 * 16); rows = []
    for s, inf in zip(S, info):
        ims = []; w, h = s.get('size', (170, 230)); az = s.get('az', 1.1); dist = s.get('dist', 5.2)
        for i in range(inf['first'], inf['first'] + inf['n']):
            fr = F[i]; fp = s.get('fpview'); parts = posed(s['char'], fr, s.get('kit', 'home'), s.get('gk', False), bool(fp)) + ground(fr[:3]) + [ball(fr[7:10])]
            if fp:
                y, x = np.radians(fp[0]), np.radians(fp[1]); s_, c_ = np.sin(fr[3]), np.cos(fr[3]); e = fr[:3] + np.array([fr[4] * c_ + fr[6] * s_, fr[5], -fr[4] * s_ + fr[6] * c_]); d = np.array([np.sin(fr[3] + y) * np.cos(x), np.sin(x), np.cos(fr[3] + y) * np.cos(x)]); im = render(parts, e, e + d, (w, h), fp[2] if len(fp) > 2 else 60, ss=1)
            else: at = fr[:3] + [0, s.get('aty', .9), 0]; at[1] = max(at[1], .8); a = az + (fr[3] if s.get('follow') else 0); im = render(parts, at + np.array([np.sin(a), s.get('up', .14), np.cos(a)]) * dist, at, (w, h), s.get('fov', 25), ss=s.get('ss', 1))
            ims.append(im.copy())
        for k in range(0, len(ims), s.get('cols', 12)):
            r = ims[k:k + s.get('cols', 12)]; r += [np.zeros_like(r[0])] * (s.get('cols', 12) - len(r)); r = np.hstack(r); cv2.putText(r, s.get('name', ''), (4, 13), 0, .45, (255, 255, 0), 1); rows.append(r)
    W_ = max(r.shape[1] for r in rows); save(fn, np.vstack([np.pad(r, ((0, 0), (0, W_ - r.shape[1]), (0, 0))) for r in rows]))
if __name__ == '__main__': run(sys.argv[1], sys.argv[2:])
