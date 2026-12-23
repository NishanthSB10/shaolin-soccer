"""MakeHuman (CC0 assets) access without the MakeHuman application, plus a small software preview renderer.
Coordinates everywhere: metres, Y up, model faces +Z, character's left = +X (same as MakeHuman and as the game: yaw 0 looks along +Z)."""
import ctypes, gzip, json, os, struct, subprocess, functools
import numpy as np, cv2
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.environ.get('DS_SRC', '/home/claude/ss-src')
MH = f'{SRC}/mh/makehuman/data'
ARA = f'{SRC}/chars/npm/ara/package/assets'      # npm "ara3d-data": the MakeHuman 1.3 system assets as released under CC0
WORK = os.environ.get('DS_WORK', f'{SRC}/chars/work')
os.makedirs(WORK, exist_ok=True)

@functools.lru_cache(None)
def base():
    """-> dict: v (19158,3) decimetres, faces [(quad idx, uv idx, group)], uv, groups"""
    v, vt, f, ft, g, cur = [], [], [], [], [], ''
    for l in open(f'{MH}/3dobjs/base.obj'):
        s = l.split()
        if not s: continue
        if s[0] == 'v': v.append([float(x) for x in s[1:4]])
        elif s[0] == 'vt': vt.append([float(x) for x in s[1:3]])
        elif s[0] == 'g': cur = s[1]
        elif s[0] == 'f':
            p = [x.split('/') for x in s[1:]]; a = [int(x[0]) - 1 for x in p]; b = [int(x[1]) - 1 for x in p]
            if len(a) == 3: a.append(a[0]); b.append(b[0])
            f.append(a); ft.append(b); g.append(cur)
    return dict(v=np.array(v, np.float64), vt=np.array(vt), f=np.array(f), ft=np.array(ft), g=np.array(g))

@functools.lru_cache(None)
def target(name):
    fn = f'{MH}/targets/{name}.target'; d = np.zeros((19158, 3))
    for l in open(fn):
        s = l.split()
        if len(s) == 4 and s[0][0] != '#': d[int(s[0])] = [float(x) for x in s[1:]]
    return d

def tri(v): lo = max(0., 1 - 2 * v); hi = max(0., 2 * v - 1); return dict(min=lo, average=1 - lo - hi, max=hi)

def morph(gender=1., age=0., muscle=.5, weight=.5, height=.5, prop=.5, race=(0, 1, 0), cup=.5, firm=.5, detail={}):
    """gender 1 = male; age 0 = young(25) .. 1 = old(90); race = (african, asian, caucasian)"""
    v = base()['v'].copy(); race = np.array(race, float); race /= race.sum()
    for gn, gw in (('male', gender), ('female', 1 - gender)):
        for an, aw in (('young', 1 - age), ('old', age)):
            w = gw * aw
            if w < 1e-4: continue
            for rn, rw in zip(('african', 'asian', 'caucasian'), race):
                if rw > 1e-4: v += w * rw * target(f'macrodetails/{rn}-{gn}-{an}')
            for mn, mw in tri(muscle).items():
                for wn, ww in tri(weight).items():
                    k = w * mw * ww
                    if k < 1e-4: continue
                    nm = f'{gn}-{an}-{mn}muscle-{wn}weight'
                    v += k * target(f'macrodetails/universal-{nm}')
                    for lv, vn, folder in ((height, ('minheight', 'maxheight'), 'height'), (prop, ('uncommonproportions', 'idealproportions'), 'proportions')):
                        h = tri(lv)
                        for q, t in (('min', vn[0]), ('max', vn[1])):
                            if h[q] > 1e-4: v += k * h[q] * target(f'macrodetails/{folder}/{nm}-{t}')
                    if gn == 'female':
                        c, fm = tri(cup), tri(firm)
                        for cn, cw in c.items():
                            for fn, fw in fm.items():
                                if cw * fw > 1e-4:
                                    p = f'breast/{nm}-{cn}cup-{fn}firmness'
                                    if os.path.exists(f'{MH}/targets/{p}.target'): v += k * cw * fw * target(p)
    for t, a in detail.items():
        for nm in ([t.replace('*', 'l'), t.replace('*', 'r')] if '*' in t else [t]):
            v += a * target(nm)
    return v

def pack(fn):
    r = gzip.decompress(open(fn, 'rb').read()); n = struct.unpack('<I', r[4:8])[0]; h = json.loads(r[8:8 + n]); out = {'meta': h['meta']}
    for a in h['arrays']:
        t = dict(Uint32Array='<u4', Float32Array='<f4', Uint8Array='u1', Uint16Array='<u2', Int32Array='<i4', Int16Array='<i2', Int8Array='i1')[a['type']]
        out[a['name']] = np.frombuffer(r, t, a['length'], 8 + n + a['offset'])
    return out

def proxy(name): return pack(f'{ARA}/proxies/{name}.pack')

def fit(p, v):
    """Fit a proxy pack (hair, brows, eyes...) to morphed base verts v."""
    s = [abs(v[a, k] - v[b, k]) / d for k, (a, b, d) in enumerate(p['meta']['scale'])] if 'scale' in p['meta'] else [1, 1, 1]
    refs, w, o = p['refs'].reshape(-1, 3), p['weights'].reshape(-1, 3), p['offsets'].reshape(-1, 3)
    return (v[refs] * w[..., None]).sum(1) + o * np.array(s)

def normals(v, f):
    n = np.zeros_like(v); a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]; fn = np.cross(b - a, c - a)
    for k in range(3): np.add.at(n, f[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)

def tris(q):
    t = np.stack([q[:, [0, 1, 2]], q[:, [0, 2, 3]]], 1).reshape(-1, 3)
    return t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]

# ---------- preview ----------
_so = f'{WORK}/raster.so'
def _lib():
    if not os.path.exists(_so) or os.path.getmtime(_so) < os.path.getmtime(f'{HERE}/raster.c'):
        subprocess.check_call(['gcc', '-O3', '-march=native', '-shared', '-fPIC', '-o', _so, f'{HERE}/raster.c', '-lm'])
    return ctypes.CDLL(_so)
_L = None
def look(eye, at, up=(0, 1, 0)):
    eye, at = np.array(eye, float), np.array(at, float); f = at - eye; f /= np.linalg.norm(f); r = np.cross(f, up); r /= np.linalg.norm(r); return np.stack([r, np.cross(r, f), f]), eye
def render(parts, eye, at, size=(640, 640), fov=30, ss=2, bg=(.35, .4, .45), key=(.5, .8, .8)):
    """parts: list of dict(v, f, n?, uv?, tex? (rgba u8), color?, cull?)"""
    global _L; _L = _L or _lib(); w, h = size[0] * ss, size[1] * ss; R, E = look(eye, at)
    out = np.empty((h, w, 3), np.float32); out[:] = bg; zb = np.full((h, w), 1e9, np.float32); fl = h / 2 / np.tan(np.radians(fov) / 2); key = np.array(key, float); key /= np.linalg.norm(key)
    P = lambda a, t: a.ctypes.data_as(ctypes.POINTER(t))
    for p in parts:
        v, f = p['v'], np.ascontiguousarray(p['f'], np.int32); n = p.get('n'); n = normals(v, f) if n is None else n
        c = (v - E) @ R.T; z = np.maximum(c[:, 2], 1e-3); s = np.stack([w / 2 + c[:, 0] / z * fl, h / 2 - c[:, 1] / z * fl, z], 1).astype(np.float32); s[c[:, 2] < .02] = np.nan
        view = E - v; view /= np.linalg.norm(view, axis=1, keepdims=True); nn = np.where(((n * view).sum(1) < 0)[:, None] & (not p.get('cull', True)), -n, n)
        hv = view + key; hv /= np.linalg.norm(hv, axis=1, keepdims=True)
        li = .28 + .16 * nn[:, 1] + .95 * np.clip((nn @ key + .15) / 1.15, 0, 1) + .22 * np.clip(nn @ np.array([-.8, .1, -.5]), 0, 1); sp = p.get('spec', .12) * np.clip((nn * hv).sum(1), 0, 1) ** 30
        col = (li[:, None] * np.array(p.get('color', (1, 1, 1))) + sp[:, None]).astype(np.float32); tex = p.get('tex'); uv = np.ascontiguousarray(p.get('uv', np.zeros((len(v), 2))), np.float32); col = np.ascontiguousarray(col)
        tw = th = 0
        if tex is not None: tex = np.ascontiguousarray(tex); th, tw = tex.shape[:2]
        _L.raster(P(s, ctypes.c_float), P(col, ctypes.c_float), P(uv, ctypes.c_float), P(f, ctypes.c_int), len(f), P(tex, ctypes.c_ubyte) if tex is not None else None, tw, th, P(out, ctypes.c_float), P(zb, ctypes.c_float), w, h, int(p.get('cull', True)), ctypes.c_float(p.get('acut', .4)))
    im = cv2.resize(out, (w // ss, h // ss), interpolation=cv2.INTER_AREA); return (np.clip(im, 0, 1) ** .4545 * 255).astype(np.uint8)
def save(fn, im): cv2.imwrite(fn, im[..., ::-1], [1, 90])
def rgba(fn, size=None):
    im = cv2.imread(fn, cv2.IMREAD_UNCHANGED)
    if im.ndim == 2: im = cv2.cvtColor(im, cv2.COLOR_GRAY2BGR)
    if im.dtype == np.uint16: im = (im >> 8).astype(np.uint8)
    im = cv2.cvtColor(im, cv2.COLOR_BGRA2RGBA if im.shape[2] == 4 else cv2.COLOR_BGR2RGBA)
    return cv2.resize(im, (size, size), interpolation=cv2.INTER_AREA) if size else im
def sheet(ims, cols, labels=None):
    ims = [im.copy() for im in ims]
    for im, l in zip(ims, labels or []): cv2.putText(im, l, (6, 16), 0, .45, (255, 255, 0), 1, cv2.LINE_AA)
    while len(ims) % cols: ims.append(np.zeros_like(ims[0]))
    return np.vstack([np.hstack(ims[i:i + cols]) for i in range(0, len(ims), cols)])
def pmesh(p):
    """proxy pack -> (src vertex index per unwelded vertex, tris, uv)"""
    fs, fv, fu = p['faceSizes'].astype(int), p['faceVerts'].astype(np.int64), p['faceUVs'].astype(np.int64)
    u, inv = np.unique(np.stack([fv, fu], 1), axis=0, return_inverse=True); inv = inv.ravel(); o = np.concatenate([[0], np.cumsum(fs)])[:-1]; t = []
    for k in range(1, fs.max() - 1):
        m = fs > k + 1; t.append(np.stack([inv[o[m]], inv[o[m] + k], inv[o[m] + k + 1]], 1))
    return u[:, 0], np.concatenate(t), p['uvs'].reshape(-1, 2)[u[:, 1]].astype(np.float64)
@functools.lru_cache(None)
def bodymesh():
    """MakeHuman body without helpers, unwelded at UV seams -> (src vertex index, tris, uv)"""
    B = base(); m = B['g'] == 'body'; u, inv = np.unique(np.stack([B['f'][m].ravel(), B['ft'][m].ravel()], 1), axis=0, return_inverse=True)
    return u[:, 0], tris(inv.reshape(-1, 4)), B['vt'][u[:, 1]]
