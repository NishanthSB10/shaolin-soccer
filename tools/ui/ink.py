#!/usr/bin/env python3
"""Ink-brush art for the UI: strokes, enso ring, glyph stamps and the logo. Everything is alpha-only (white + alpha webp), coloured in CSS through mask-image.
   python3 tools/ui/ink.py <MaShanZheng-chinese.woff>      (SIL OFL font from @fontsource/ma-shan-zheng)"""
import sys, io, os, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy.ndimage import gaussian_filter, map_coordinates, zoom
from fontTools.ttLib import TTFont
OUT = os.path.join(os.path.dirname(__file__), '../../client/public/assets/ui')
ONLY = sys.argv[2] if len(sys.argv) > 2 else ''
rng = np.random.default_rng(7)
def smooth(a, lo, hi): x = np.clip((a - lo) / (hi - lo), 0, 1); return x * x * (3 - 2 * x)
def save(a, name, q=82):
    im = np.zeros(a.shape + (4,), np.uint8); im[..., :3] = 255; im[..., 3] = (np.clip(a, 0, 1) * 255).astype(np.uint8)
    Image.fromarray(im).save(f'{OUT}/{name}.webp', quality=q, alpha_quality=88, method=6); print(name, a.shape, os.path.getsize(f'{OUT}/{name}.webp'))
def bristle(L, W, dry0, dry1, seed, head=.03, tail=.1, taper=.55):
    """One brush stroke in (along, across) space: L x W, 1 = ink. The ink runs out from dry0 to dry1 along the stroke."""
    r = np.random.default_rng(seed); t = np.linspace(0, 1, L)[None, :]; s = np.linspace(-1, 1, W)[:, None]
    fib = zoom(r.random((W // 3 + 1, L // 90 + 2)), (W / (W // 3 + 1), L / (L // 90 + 2)), order=1)[:W, :L]      # long streaks
    fine = zoom(r.random((W, L // 26 + 2)), (1, L / (L // 26 + 2)), order=1)[:W, :L]
    fibre = .62 * fib + .38 * fine; fibre = (fibre - fibre.min()) / np.ptp(fibre)
    wob = gaussian_filter(r.standard_normal((2, L)), (0, L / 14)); wob /= np.abs(wob).max()
    width = (.8 + .12 * wob[0:1]) * (1 - (1 - smooth(t, 0, head)) ** 2 * .5) * (1 - taper * smooth(t, 1 - tail * 3, 1))
    d = np.abs(s - .07 * wob[1:2]) / width                                             # 1 at the edge
    edge = 1 - smooth(d + (fibre - .5) * .3, .82, 1.0)
    dry = dry0 + (dry1 - dry0) * t ** 1.6 + .22 * smooth(d, .45, 1)
    ink = smooth(fibre, dry - .12, dry + .1)
    ends = smooth(t + (fibre - .5) * head * .9, 0, head) * (1 - smooth(t + (fine - .5) * tail * 1.5, 1 - tail, 1))
    return np.clip(edge * ink * ends, 0, 1)
# --- strokes
save(gaussian_filter(bristle(1400, 170, .0, .62, 3, tail=.16), .6), 'stroke')
save(gaussian_filter(bristle(1400, 220, -.1, .34, 11, tail=.07, taper=.25), .6), 'stroke-wide')
# --- enso (the chi ring): starts at the top, clockwise, gets drier
def enso(n, r0, thick, seed, gap=.03, dry1=.55):
    L, W = 2400, 200; b = bristle(L, W, -.1, dry1, seed, head=.015, tail=.05, taper=.5); y, x = np.mgrid[0:n, 0:n]; cx = (n - 1) / 2
    X, Y = (x - cx) / cx, (y - cx) / cx; a = (np.arctan2(X, -Y) / (2 * np.pi)) % 1; r = np.hypot(X * 1.0, Y * 1.0) - .012 * np.sin(a * 2 * np.pi)
    return map_coordinates(b, [((r - r0) / thick + 1) / 2 * (W - 1), a / (1 - gap) * (L - 1)], order=1, cval=0)
save(enso(384, .86, .12, 21), 'enso')
save(enso(900, .84, .13, 5, .05, .72), 'enso-big')
# --- glyphs
font_src = TTFont(sys.argv[1]); font_src.flavor = None; buf = io.BytesIO(); font_src.save(buf)
def font(sz): buf.seek(0); return ImageFont.truetype(io.BytesIO(buf.read()), sz)
def drytex(h, w, ang, amount, seed):
    n = int(np.hypot(h, w)) + 8; r = np.random.default_rng(seed)
    f = zoom(r.random((n // 3 + 1, n // 70 + 2)), (n / (n // 3 + 1), n / (n // 70 + 2)), order=1)[:n, :n]; g = zoom(r.random((n // 2 + 1, n // 24 + 2)), (n / (n // 2 + 1), n / (n // 24 + 2)), order=1)[:n, :n]
    big = gaussian_filter(r.standard_normal((n, n)), n / 9); big = (big - big.min()) / np.ptp(big)
    im = Image.fromarray(((smooth(.6 * f + .4 * g, (big * amount) - .12, (big * amount) + .08)) * 255).astype(np.uint8)).rotate(ang, Image.BICUBIC)
    a = np.asarray(im, float) / 255; o = (n - h) // 2, (n - w) // 2; return a[o[0]:o[0] + h, o[1]:o[1] + w]
def glyph(ch, name, n=420, seed=1, amount=.62):
    f = font(int(n * .9)); im = Image.new('L', (n * 2, n * 2)); d = ImageDraw.Draw(im); d.text((n * .5, n * .4), ch, font=f, fill=255); bb = im.getbbox(); im = im.crop(bb); k = n * .94 / max(im.size); im = im.resize((int(im.width * k), int(im.height * k)), Image.LANCZOS)
    c = Image.new('L', (n, n)); c.paste(im, ((n - im.width) // 2, (n - im.height) // 2)); a = np.asarray(c, float) / 255
    a = smooth(gaussian_filter(a, 1.2) + (drytex(n, n, 0, .5, seed + 50) - .5) * .12, .35, .65); save(a * (.12 + .88 * drytex(n, n, 38, amount, seed)), name, 78)
for i, (c, nm) in enumerate({'龙': 'dragon', '风': 'cyclone', '震': 'quake', '涡': 'vortex', '星': 'comet', '掌': 'palm', '战': 'play', '友': 'online', '练': 'training', '设': 'settings', '寺': 'temple', '港': 'harbor', '胜': 'win', '败': 'lose', '和': 'draw'}.items()): glyph(c, 'g-' + nm, seed=i * 3 + 2)
# --- logo: two brushed words, the O of DRAGON is the chi ring
def ink(im, seed, amt=.42):
    A = np.asarray(im, float) / 255; h, w = A.shape; A = smooth(gaussian_filter(A, 1.5) + (drytex(h, w, 0, .5, seed) - .5) * .14, .36, .64); return A * (.15 + .85 * drytex(h, w, 5, amt, seed + 1))
def ring(d, thick, seed): L, Wd = 1500, 120; b = bristle(L, Wd, -.2, .4, seed, head=.02, tail=.05, taper=.4); y, x = np.mgrid[0:d, 0:d]; c = (d - 1) / 2; X, Y = (x - c) / c, (y - c) / c; a = (np.arctan2(X * .96, -Y) / (2 * np.pi) - .02) % 1; r = np.hypot(X, Y); return map_coordinates(b, [((r - .8) / thick + 1) / 2 * (Wd - 1), a / .96 * (L - 1)], order=1, cval=0)
def lay(txt, sz, track=.0, first=1.22):
    """glyph images + x positions on one baseline; 'O' becomes the ring"""
    x, items = 0, []
    for i, ch in enumerate(txt):
        ff = font(int(sz * (first if i == 0 else 1))); bb = ff.getbbox(ch, anchor='ls') if ch != 'O' else (0, 0, int(sz * .84), 0); items.append((x - bb[0], ch, ff, i)); x += (bb[2] - bb[0]) + sz * track
    return items, x
def draw(canvas, txt, x0, base, sz, track, seed, drop=.1):
    items, w = lay(txt, sz, track); H, W = canvas.shape
    for x, ch, ff, i in items:
        if ch == 'O':
            d = int(sz * .8); r = ring(d, .24, seed + 9); xx, yy = int(x0 + x + sz * .02), int(base - sz * .74); canvas[yy:yy + d, xx:xx + d] = np.maximum(canvas[yy:yy + d, xx:xx + d], r); continue
        im = Image.new('L', (W, H)); ImageDraw.Draw(im).text((x0 + x, base + (sz * drop if i == 0 else 0)), ch, font=ff, fill=255, anchor='ls'); canvas[:] = np.maximum(canvas, ink(im, seed + i * 2))
    return w
W, H = 1700, 900; C = np.zeros((H, W)); draw(C, 'DRAGON', 60, 400, 400, .035, 90); draw(C, 'STRIKE', 250, 790, 400, .035, 130)
im = Image.fromarray((C * 255).astype(np.uint8)).rotate(3.5, Image.BICUBIC); bb = im.getbbox(); im = im.crop(bb); save(np.asarray(im, float) / 255, 'logo')
# --- small icons in the same hand: shirt and sash
def shape(pts, name, seed, n=256, amount=.4):
    im = Image.new('L', (n * 4, n * 4)); ImageDraw.Draw(im).polygon([(x * n * 4, y * n * 4) for x, y in pts], fill=255); a = np.asarray(im.resize((n, n), Image.LANCZOS), float) / 255; a = smooth(gaussian_filter(a, 1.6) + (drytex(n, n, 0, .5, seed) - .5) * .16, .36, .64); save(a * (.2 + .8 * drytex(n, n, 40, amount, seed)), name)
shape([(.32, .12), (.42, .2), (.58, .2), (.68, .12), (.96, .3), (.86, .5), (.75, .44), (.75, .9), (.25, .9), (.25, .44), (.14, .5), (.04, .3)], 'kit', 3)
def sash():
    n = 384; Y, X = np.mgrid[0:n, 0:n] / n; A = np.zeros((n, n))
    for (x0, y0, x1, y1, w, sd) in [(.0, .4, 1.0, .4, .085, 1), (.5, .42, .24, .92, .07, 2), (.5, .42, .74, .86, .07, 3)]:
        L = np.hypot(x1 - x0, y1 - y0); t = ((X - x0) * (x1 - x0) + (Y - y0) * (y1 - y0)) / L ** 2; s = ((X - x0) * (y1 - y0) - (Y - y0) * (x1 - x0)) / L / w; b = bristle(700, 80, -.25, .3, sd + 40, head=.02, tail=.08, taper=.2); A = np.maximum(A, map_coordinates(b, [(s + 1) / 2 * 79, t * 699], order=1, cval=0))
    A = np.maximum(A, 1 - smooth(np.hypot((X - .5) / .115, (Y - .41) / .13), .86, 1.02)); save(A[int(.24 * n):, :], 'sash')
sash()
