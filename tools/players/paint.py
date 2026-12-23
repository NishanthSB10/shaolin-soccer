"""Paints the kit atlas: colours per team and keeper (webp), one shared normal + roughness map. Colours come from shared/src/chars.ts TEAMS."""
from kit import *; import re
OUT = os.path.abspath(f'{HERE}/../../client/public/assets/players')
def hexc(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32)
def noise(n, s, seed=0, ch=0):
    r = np.random.default_rng(seed).normal(size=(max(2, int(n / s)),) * 2).astype(np.float32); return cv2.resize(r, (n, n), interpolation=cv2.INTER_CUBIC)
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def main():
    z = np.load(f'{WORK}/kit.npz'); n = AT; ts = z['ts'].astype(np.float32); pid = z['pid'].astype(int) - 1; P = z['pos'].copy(); jn = joints(z['body']); X, Y, Z = P[..., 0], P[..., 1], P[..., 2]; yy, xx = np.mgrid[:n, :n].astype(np.float32); u, v = xx / n, 1 - yy / n
    k = cv2.dilate((pid + 1).astype(np.uint8), np.ones((9, 9))); pid = np.where(pid < 0, k.astype(int) - 1, pid); shirt, shorts, sock, boot, glove, wrap = [pid == i for i in (0, 1, 2, 3, 5, 6)]
    front = shirt & (u < .5) & (v > .5); back = shirt & (u >= .5) & (v > .5); sleeve = shirt & (v < .5); neckc = np.array([0, *((jn['neck01____head'] + jn['spine01____head']) / 2)[1:]])
    hem = Y[shirt & (v > .5)].min(); a = jn['upperarm01.L____head']; b = jn['lowerarm01.L____head']; d = nrm(b - a); X_ = np.abs(X); st = ((X_ - a[0]) * d[0] + (Y - a[1]) * d[1] + (Z - a[2]) * d[2]) / np.linalg.norm(b - a); smax = st[sleeve].max(); shl = Y[shorts].min(); 
    # distance to the collar edge in uv space
    m = front | back; ed = cv2.distanceTransform(((z['pid'] == 1)).astype(np.uint8), cv2.DIST_L2, 5) / n; nb = jn['neck01____head']; rn = np.sqrt(X ** 2 + (Z - nb[2]) ** 2); hd = lambda k, mk, mx=.12: np.where(mk, cKDTree(np.concatenate([z[k] * (1 - t) + np.roll(z[k], -1, 0) * t for t in (0, .25, .5, .75)])).query(P.reshape(-1, 3), distance_upper_bound=mx)[0].reshape(n, n).clip(0, mx), 9.).astype(np.float32)
    dC, dH, dS, dT = hd('shirt_top', m), hd('shirt_bot', m), hd('shirt_slv', sleeve), hd('shorts_bot', shorts); collar = dC < .0205; seam = m & (ed < .0035) & ~collar
    hy = Y - hem; cuffS = sleeve & (dS < .0205); kn = jn['lowerleg01.L____head']; fo = jn['foot.L____head']; sy = (Y - fo[1]) / (kn[1] - fo[1])
    src = open(f'{HERE}/../../shared/src/chars.ts').read(); T = [dict(re.findall(r"(\w+): '(#\w+)'", l)) for l in re.findall(r"\{ name: '.*?short.*?\}", src)][:2]
    # ---------------- shared relief ----------------
    knit = np.sin(xx * np.pi / 2) * np.sin(yy * np.pi / 2 + (xx // 2 % 2) * np.pi) ; h = np.zeros((n, n), np.float32); wov = noise(n, 1, 1) * .5 + noise(n, 2, 2) * .5
    h += np.where(shirt | shorts, wov * .035, 0); h += np.where(shirt, .25 * ss(.0, .004, ed) * 0, 0); h += np.where(collar, .5 * ss(.0215, .019, dC) + .06 * np.sin(np.arctan2(X, Z - nb[2]) * 150), 0); h += np.where(sleeve, .35 * ss(.0215, .0195, dS), 0)
    stitch = lambda t, w: np.exp(-(t / w) ** 2); h -= np.where(m, .8 * stitch(dH - .020, .0011) * (.6 + .4 * np.sin(X * 1600)), 0); h -= np.where(shorts, .8 * stitch(dT - .018, .0011) * (.6 + .4 * np.sin(X * 1600)), 0); h -= np.where(sleeve, .8 * stitch(dS - .021, .0011), 0)
    ang = np.arctan2(X - kn[0], Z - kn[2]); h += np.where(sock, .30 * np.sin(u * n * np.pi / 3.5) * np.where(sy > .77, 1., .45) + .6 * ss(.805, .81, sy) , 0); h += np.where(sock & (sy < .16), .3 * np.sin(sy * 160), 0)
    # boot: laces, panels, sole
    r = P - np.array([fo[0], 0, fo[2]]); by = Y[boot].min(); bz, bh, bx = r[..., 2], Y - by, r[..., 0]; sole = boot & (v > .295) & (z['pos'][..., 1] < by + .03) & (cv2.blur((z['pid'] == 4).astype(np.float32), (3, 3)) > 0); isole = boot & (v > RECT['boot'][3] - (.36 - .10) * .27); up = boot & ~isole
    lz = (bz > .015) & (bz < .115) & up; lace = lz & (np.abs(bx) < .021); lk = np.sin((bz + np.abs(bx) * .25) * 2 * np.pi / .0135); h += np.where(lace, np.clip(lk * 1.6, -.3, 1) * 1.1, 0); tong = up & (np.abs(bx) < .024) & (bz > .0) & (bz < .12); h += np.where(up, .10 * np.sin((bz * .8 + bh) * 900) * np.sin((bz * .8 - bh) * 900) * ss(.02, .08, bz), 0); h += np.where(up, .7 * ss(.013, .0115, bh), 0)
    # wraps: overlapping bandage; gloves: finger panels
    x0, y0, x1, y1 = RECT['wrap']; wv = (v - y0) / (y1 - y0); wu = (u - x0) / (x1 - x0); ph = (wv * 4.2 + wu * 1.0) % 1; h += np.where(wrap, 1.5 * ph + .12 * np.sin(yy * np.pi / 2) * np.sin(xx * np.pi / 2) + noise(n, 14, 5) * .12, 0)
    gx = (u - RECT['glove'][0]) / (RECT['glove'][2] - RECT['glove'][0]); gv = (v - RECT['glove'][1]) / (RECT['glove'][3] - RECT['glove'][1]); palm = glove & (gx > .5); gb = glove & ~palm; h += np.where(gb, .5 * np.clip(np.sin((gv + .0) * 2 * np.pi * 16), -.2, 1) * ss(.36, .42, gv), 0); h += np.where(palm, wov * .08, 0)
    h = h.astype(np.float32); dx = cv2.Sobel(h, cv2.CV_32F, 1, 0, ksize=3) / 8; dy = cv2.Sobel(h, cv2.CV_32F, 0, 1, ksize=3) / 8; N = ts.copy(); g = 1.35; N[..., 0] = N[..., 0] / np.maximum(N[..., 2], .2) * g - dx * 2.2; N[..., 1] = N[..., 1] / np.maximum(N[..., 2], .2) * g + dy * 2.2; N[..., 2] = 1; N /= np.linalg.norm(N, axis=-1, keepdims=True)
    rough = np.where(shirt, .72, np.where(shorts, .68, np.where(sock, .92, np.where(boot, np.where(isole, .55, .38), np.where(wrap, .95, np.where(palm, .8, .55)))))).astype(np.float32); rough = np.where(lace, .85, rough); fold = cv2.GaussianBlur(ts[..., 2], (0, 0), 2); cav = np.clip(1 - (1 - fold) * 2.2, .55, 1)
    from PIL import Image
    def webp(fn, im, q): os.makedirs(OUT, exist_ok=True); Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).save(f'{OUT}/{fn}', quality=q, method=6); print(fn, os.path.getsize(f'{OUT}/{fn}'))
    webp('kit_n.webp', np.dstack([N[..., 0] * 127 + 128, N[..., 1] * 127 + 128, rough * 255]), 86)
    # ---------------- colour designs ----------------
    fa = np.abs(X)
    def design(k):
        gk = k >= 2; t = T[k % 2]; p, s, a_ = hexc(t['primary']), hexc(t['secondary']), hexc(t['accent']); C = np.zeros((n, n, 3), np.float32); p0 = p
        if gk: p, s, a_ = (hexc('#f2b51d'), hexc('#1b1d24'), hexc('#ffffff')) if k == 2 else (hexc('#5a3fd6'), hexc('#14141a'), hexc('#ffb347'))
        dark = p * .62; C[shirt] = p; w = noise(n, 60, 7)
        if k == 0:      # tiger slashes growing out of the flanks
            q = Y * 1.0 + noise(n, 90, 3) * .008; saw = (q * 15 + fa * 3.4) % 1; wid = .62 * ss(.045, .20, fa) * ss(hem + .02, hem + .16, Y) * ss(nb[1] - .10, nb[1] - .26, Y); sl = m & (saw < wid); C[sl] = dark
        elif k == 1:    # crane feathers falling from dark shoulders
            yq = nb[1] - .030 - Y - .18 * fa * 0; hgt_, cw = .046, .058; own = np.full((n, n), 99, np.float32); edge = np.full((n, n), 9., np.float32)
            for r_ in range(11, -1, -1): f1 = ((X / cw + 50 + (r_ % 2) * .5) % 1) - .5; yb = r_ * hgt_ + .034 * np.sqrt(np.clip(1 - (2 * f1) ** 2, 0, 1)); ins = yq < yb; own[ins] = r_; edge[ins] = (yb - yq)[ins]
            tt = np.clip((own - 2.) / 5.5, 0, 1)[..., None]; fe = m & (own < 11); quill = np.exp(-((np.abs(((X / cw + 50 + (own % 2) * .5) % 1) - .5) * cw) / .0011) ** 2) * ss(.030, .012, edge); C[fe] = (s * (1 - tt) + p * tt)[fe]; rimc = np.where(own < 3, 1., .55)[..., None] * (a_ * .55 + p * .45) + np.where(own < 3, 0., .45)[..., None] * p * .7; e_ = (fe & (edge < .0024) & (own < 9))[..., None] * np.clip(1 - (own - 6) / 3, 0, 1)[..., None] * .85; C = C * (1 - e_) + rimc * e_; q_ = (quill * fe * np.clip(1 - (own - 5) / 3, 0, 1))[..., None] * .30; C = C * (1 - q_) + rimc * q_; C[sleeve] = s; C[sleeve & (st > .52)] = p; C[sleeve & (np.abs(st - .52) < .014)] = a_
        else: 
            hx = (np.abs(((X * 9 + Y * 9) % 1) - .5) < .14) | (np.abs(((X * 9 - Y * 9) % 1) - .5) < .14); C[m & hx] = p * .8; C[sleeve & (st > .5)] = s
        C[collar] = s if k != 1 else a_; C[cuffS] = s if k in (0,) else a_ if k == 1 else p; side = m & (ed < .010) & (Y < a[1] - .10) & (Y > hem + .004) & ~collar
        if k == 0: C[side] = a_
        if gk: C[side] = s
        bp = s if k != 1 else s; C[shorts] = s if not gk else s; sd = shorts & (cv2.distanceTransform((z['pid'] == 2).astype(np.uint8), cv2.DIST_L2, 5) / n < .009) & (fa > .10); C[sd] = p if k != 1 else p; C[shorts & (dT < .012)] = a_ if k != 0 else p
        C[sock] = p if not gk else s; C[sock & (sy > .80)] = s if not gk else p; C[sock & (np.abs(sy - .86) < .018)] = a_; C[sock & (np.abs(sy - .74) < .010)] = s if not gk else p
        bc = [hexc('#f6f7f4'), hexc('#1a1b20'), hexc('#f4f4f4'), hexc('#20222a')][k]; bt = [hexc('#12a67d'), hexc('#ff4a2e'), hexc('#ff8a1e'), hexc('#ffb347')][k]; C[boot] = bc; sw = up & (bz * 1.15 - bh * 1.3 + .012 * np.sin(bh * 90) < -.02 + .0); C[sw] = bt; wave = up & (np.abs(bh - .034 - .018 * np.sin(bz * 34 + .6)) < .0058 * ss(.16, .02, bz)) & (fa * 0 + np.abs(bx) > .02); C[wave] = bt; C[up & (bz > .158)] = bc * .35 + bt * .65; C[up & (bh < .012)] = bc * .55; C[lace] = np.where((lk > -.1)[..., None], hexc('#ffffff') if k in (1, 3) else hexc('#2a2d33'), bc * .35)[lace]; C[isole] = bt * .8; C[tong & ~lace] = bc * .8
        C[wrap] = hexc('#e9dfc8') if k % 2 == 0 else hexc('#26262c'); C[wrap] *= (.80 + .28 * ph[..., None])[wrap]; C[glove] = hexc('#f5f5f2'); C[gb & (np.sin(gv * 2 * np.pi * 16) > .1) & (gv > .42)] = p; C[palm] = hexc('#e8e6df'); C[glove & (gv < .2)] = p * .5 + s * .5
        r_ = RECT['stud']; C[(u > r_[0]) & (u < r_[2]) & (v > r_[1]) & (v < r_[3])] = [205, 208, 215]
        em = np.zeros((n, n), np.float32)
        # small original crest on the left chest
        cx, cy = .068, a[1] - .055; dx_, dy_ = (X - cx) / .030, (Y - cy) / .036; sh = front & (np.maximum(np.abs(dx_), np.abs(dy_ - .1) * .9 + dx_ ** 2 * .35) < 1) & (dy_ > -1.1 + dx_ ** 2 * .8); C[sh] = a_; sh2 = front & (np.maximum(np.abs(dx_), np.abs(dy_ - .1) * .9 + dx_ ** 2 * .35) < .82) & (dy_ > -.9 + dx_ ** 2 * .8); C[sh2] = s if k != 1 else p * .8
        ck = sh2 & (((np.sin(dy_ * 9 + np.abs(dx_) * 5) > .35)) if k % 2 == 0 else (np.abs(dx_ - .5 * np.sin(dy_ * 2.6)) < .17)); C[ck] = p if k != 1 else a_
        C = cv2.GaussianBlur(C, (0, 0), .7); C *= (.965 + wov * .018 + noise(n, 40, 11) * .012)[..., None]; C *= cav[..., None]
        mask = cv2.blur((k_ := (pid < 0)).astype(np.float32), (1, 1)); C[k_] = p if not gk else p; return C
    for k, nm in enumerate(('home', 'away', 'gkh', 'gka')): webp(f'kit_{nm}.webp', design(k), 88)
if __name__ == '__main__': main()
