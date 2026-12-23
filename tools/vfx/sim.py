"""3D smoke/fire solver for the VFX flipbooks (own work). Spectral projection, MacCormack advection.
   python sim.py <boom|puff|flameA|flameB|flameC> <N> <outdir>   -> <outdir>/<name>.npz with channels [frames, H, W]"""
import sys, numpy as np, numba as nb, scipy.fft as sf, os, time
name, N, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
flame = name.startswith('flame'); FR = 40 if flame else 64
NX, NY, NZ = (N, N, N * 5 // 8 // 2 * 2)
rfftn = lambda a: sf.rfftn(a, workers=2)
irfftn = lambda a, s: sf.irfftn(a, s, workers=2)
rng = np.random.default_rng({'boom': 5, 'puff': 9, 'flameA': 21, 'flameB': 33, 'flameC': 47}[name])

@nb.njit(parallel=True, fastmath=True, cache=True)
def adv(q, u, v, w, dt, out):
    X, Y, Z = q.shape
    for i in nb.prange(X):
        for j in range(Y):
            for k in range(Z):
                x = i - dt * u[i, j, k]; y = j - dt * v[i, j, k]; z = k - dt * w[i, j, k]
                x = min(max(x, 0.0), X - 1.001); y = min(max(y, 0.0), Y - 1.001); z = min(max(z, 0.0), Z - 1.001)
                a = int(x); b = int(y); c = int(z); fx = x - a; fy = y - b; fz = z - c
                out[i, j, k] = ((q[a, b, c] * (1 - fx) + q[a + 1, b, c] * fx) * (1 - fy) + (q[a, b + 1, c] * (1 - fx) + q[a + 1, b + 1, c] * fx) * fy) * (1 - fz) \
                    + ((q[a, b, c + 1] * (1 - fx) + q[a + 1, b, c + 1] * fx) * (1 - fy) + (q[a, b + 1, c + 1] * (1 - fx) + q[a + 1, b + 1, c + 1] * fx) * fy) * fz
@nb.njit(parallel=True, fastmath=True, cache=True)
def mac(q, f, r, u, v, w, dt, out):   # MacCormack correction with local clamping
    X, Y, Z = q.shape
    for i in nb.prange(X):
        for j in range(Y):
            for k in range(Z):
                x = i - dt * u[i, j, k]; y = j - dt * v[i, j, k]; z = k - dt * w[i, j, k]
                a = int(min(max(x, 0.0), X - 1.001)); b = int(min(max(y, 0.0), Y - 1.001)); c = int(min(max(z, 0.0), Z - 1.001))
                lo = 1e9; hi = -1e9
                for p in range(2):
                    for s in range(2):
                        for t in range(2):
                            g = q[a + p, b + s, c + t]; lo = min(lo, g); hi = max(hi, g)
                out[i, j, k] = min(max(f[i, j, k] + 0.5 * (q[i, j, k] - r[i, j, k]), lo), hi)
def advect(q, u, v, w, dt, sharp=True):
    f = np.empty_like(q); adv(q, u, v, w, dt, f)
    if not sharp: return f
    r = np.empty_like(q); adv(f, u, v, w, -dt, r); o = np.empty_like(q); mac(q, f, r, u, v, w, dt, o); return o

kx = sf.fftfreq(NX)[:, None, None].astype('f4') * 2 * np.pi; ky = sf.fftfreq(NY)[None, :, None].astype('f4') * 2 * np.pi; kz = sf.rfftfreq(NZ)[None, None, :].astype('f4') * 2 * np.pi
k2 = kx**2 + ky**2 + kz**2; k2[0, 0, 0] = 1
lp = np.exp(-(k2 / (1.75 ** 2)) ** 4)    # soft de-alias
def project(u, v, w, div=None):
    U, V, Wh = rfftn(u), rfftn(v), rfftn(w); d = kx * U + ky * V + kz * Wh
    if div is not None: d = d - rfftn(div) / 1j
    d /= k2; U *= lp; V *= lp; Wh *= lp; d *= lp; d[0, 0, 0] = 0
    s = (NX, NY, NZ); return irfftn(U - kx * d, s), irfftn(V - ky * d, s), irfftn(Wh - kz * d, s)
def noise(sc, seed, oct=4):
    r = np.random.default_rng(seed); g = r.standard_normal((NX, NY, NZ)).astype('f4'); G = rfftn(g); f = np.sqrt(k2) * NX / (2 * np.pi)
    a = np.where(f < 1, 0, (np.maximum(f, 1e-3) / sc) ** -1.9 * np.where(f < sc * .6, 0.15, 1)); n = irfftn(G * a, (NX, NY, NZ)); return (n / n.std()).astype('f4')
def confine(u, v, w, eps):
    g = lambda a, ax: (np.roll(a, -1, ax) - np.roll(a, 1, ax)) * .5
    wx, wy, wz = g(w, 1) - g(v, 2), g(u, 2) - g(w, 0), g(v, 0) - g(u, 1); m = np.sqrt(wx * wx + wy * wy + wz * wz)
    nx, ny, nz = g(m, 0), g(m, 1), g(m, 2); l = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-5; nx /= l; ny /= l; nz /= l
    u += eps * (ny * wz - nz * wy); v += eps * (nz * wx - nx * wz); w += eps * (nx * wy - ny * wx)

X, Y, Z = np.meshgrid((np.arange(NX) - NX / 2) / NX, (np.arange(NY) - NY / 2) / NX, (np.arange(NZ) - NZ / 2) / NX, indexing='ij'); X = X.astype('f4'); Y = Y.astype('f4'); Z = Z.astype('f4')
u = np.zeros((NX, NY, NZ), 'f4'); v = u.copy(); w = u.copy(); D = u.copy(); T = u.copy()
S = NX / 128.0    # velocities below are in cells/frame at 128
n1, n2, n3 = noise(5, 1), noise(5, 2), noise(5, 3); nd = noise(7, 4)
edge = np.clip(np.minimum(np.minimum(.5 - np.abs(X), .5 - np.abs(Y)), NZ / NX / 2 - np.abs(Z)) / .05, 0, 1)
if name == 'boom':
    for _ in range(9):
        c = rng.normal(0, .085, 3) * [1, .7, .8]; r = rng.uniform(.06, .11); d = np.sqrt((X - c[0])**2 + (Y + .06 - c[1])**2 + (Z - c[2])**2) + nd * .012; T = np.maximum(T, np.clip((r - d) / .02, 0, 1) * rng.uniform(.8, 1.2))
    D = T * .5
if name == 'puff':
    for _ in range(12):
        c = rng.normal(0, .09, 3) * [1, .7, .8]; r = rng.uniform(.06, .11); d = np.sqrt((X - c[0])**2 + (Y + .05 - c[1])**2 + (Z - c[2])**2) + nd * .014; D = np.maximum(D, np.clip((r - d) / .03, 0, 1))
R = np.sqrt(X * X + (Y + .06)**2 + Z * Z) + 1e-4
if not flame:
    a = 5.2 if name == 'boom' else 4.6; m = np.exp(-(R / .20)**2) * (1 + .5 * nd)
    u += X / R * m * a * S * 1.6; v += Y / R * m * a * S * 1.2; w += Z / R * m * a * S * 1.6; u += n1 * m * 1.7 * S; v += n2 * m * 1.7 * S; w += n3 * m * 1.7 * S

def view(D, T, t):
    """orthographic render down -Z with baked light transmittance from left / right / top"""
    from scipy.ndimage import zoom
    z = 256 / NX; Dv = np.maximum(zoom(D, (z, z, 1), order=1), 0) if NX != 256 else D; Tv = np.maximum(zoom(T, (z, z, 1), order=1), 0)
    ks = 30.0 / NX * (NX / 256); kd = 26.0 / NZ * NZ / NX
    ext = Dv * kd; k_l = 20.0 / 256
    cx = np.cumsum(Dv, 0); L = np.exp(-k_l * cx); Rr = np.exp(-k_l * (cx[-1:] - cx)); cy = np.cumsum(Dv, 1); Tp = np.exp(-k_l * (cy[:, -1:] - cy))
    acc = np.cumsum(ext, 2); trans = np.exp(-(acc - ext)); wgt = trans * (1 - np.exp(-ext)); A = 1 - np.exp(-acc[:, :, -1])
    f = lambda q: np.sum(wgt * q, 2) / np.maximum(A, 1e-3)
    e = np.sum(np.exp(-(acc - ext) * .55) * np.clip(Tv, 0, 2) ** 1.5, 2) * (26.0 / NX) * .55
    o = [1 - np.exp(-e), A, f(L), f(Rr), f(Tp)]
    return [np.flipud(q.T).astype('f4') for q in o]

frames = []; t0 = time.time(); warm = 36 if flame else 0; sub = 2
for fr in range(-warm, FR):
    for s in range(sub):
        dt = 1 / sub; t = fr + s * dt
        if name == 'boom':
            burn = np.clip(T - .25, 0, 1) * max(0, 1 - t / 16); div = burn * .42 * np.exp(-t / 8)
            v += dt * S * (T * .26 + D * .012); 
            T -= dt * (.012 + .055 * T * T + .02 * T * (t / 24)) ; T = np.maximum(T, 0); D += dt * np.clip(T, 0, .5) * .075 * (t < 34); D *= 1 - dt * (.004 + .055 * np.clip((t - 26) / 38, 0, 1)); D = np.maximum(D - dt * .0035 * np.clip((t - 10) / 30, 0, 1.6), 0)
        elif name == 'puff':
            div = D * .05 * np.exp(-t / 5); v += dt * S * D * .035; D *= 1 - dt * (.006 + .05 * np.clip((t - 18) / 46, 0, 1)); D = np.maximum(D - dt * .0045 * np.clip((t - 6) / 30, 0, 1.8), 0)
        else:
            wd, tall = {'flameA': (.12, .62), 'flameB': (.24, .46), 'flameC': (.085, .55)}[name]; ph = t * .35
            wob = .04 * np.sin(ph + Y * 9) ; src = np.clip(1.15 - (((X - wob) / wd)**2 + ((Y + .42) / .065)**2 + (Z / (wd * .8))**2), 0, 1)
            nn = np.roll(nd, int(t * 3.1 * S) % NY, 1); src = np.clip(src * (1 + .55 * nn), 0, 1.3); T = np.maximum(T, src); D = np.maximum(D, src * .25)
            v += dt * S * T * tall; u += dt * S * n1 * T * .06; w += dt * S * n3 * T * .06; div = src * .05
            T = np.maximum(T - dt * (.006 + .034 * T + (.020 if name == 'flameC' else .006)), 0); D *= 1 - dt * .05
        confine(u, v, w, dt * (.13 if not flame else .16)); u *= edge; v *= edge; w *= edge
        u, v, w = project(u, v, w, div)
        u, v, w = (q.astype('f4') for q in (u, v, w))
        nu, nv, nw = advect(u, u, v, w, dt), advect(v, u, v, w, dt), advect(w, u, v, w, dt); D = advect(D, u, v, w, dt) * (edge > .02); T = advect(T, u, v, w, dt) * (edge > .02)
        damp = 1 - dt * (.035 + .05 * min(max(fr, 0) / 40, 1) if not flame else .02); u, v, w = nu * damp, nv * damp, nw * damp
    if fr >= 0: frames.append(view(D, T, fr))
    if fr % 8 == 0: print(name, fr, round(time.time() - t0), 's |v|', float(np.abs(v).max()), 'T', float(T.max()), 'D', float(D.max()), flush=True)
np.savez_compressed(os.path.join(out, name + '.npz'), ch=(np.clip(np.array(frames), 0, 1) * 255).astype('u1'))
