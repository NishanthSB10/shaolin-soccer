"""Card art from captures: python3 tools/ui/cards.py /tmp/ssui/cap   -> client/public/assets/ui/{char-*,stadium-*}.webp"""
import sys, os, glob, numpy as np
from PIL import Image
D = sys.argv[1]; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../client/public/assets/ui')
for c in range(6):
    if not os.path.exists(f'{D}/char-{c}-0.png'): continue
    B, W = (np.asarray(Image.open(f'{D}/char-{c}-{v}.png').convert('RGB'), float) for v in (0, 1)); bg = (np.median(W[:60, :60], (0, 1)) - np.median(B[:60, :60], (0, 1))).mean()
    a = np.clip(1 - (W - B).mean(2) / bg, 0, 1); a = np.where(a > .97, 1, a); a = np.where(a < .03, 0, a); k = np.maximum(a, .02)[..., None]; rgb = np.clip((B - np.median(B[:60, :60], (0, 1)) * (1 - a[..., None])) / k, 0, 255)
    im = Image.fromarray(np.dstack([rgb, a * 255]).astype(np.uint8), 'RGBA'); im = im.resize((480, int(480 * im.height / im.width)), Image.LANCZOS); im.save(f'{OUT}/char-{c}.webp', quality=82, method=6); print(c, os.path.getsize(f'{OUT}/char-{c}.webp'))
for f in glob.glob(f'{D}/stadium-*.png'): n = os.path.basename(f)[:-4]; Image.open(f).convert('RGB').resize((1600, 900), Image.LANCZOS).save(f'{OUT}/{n}.webp', quality=78, method=6); print(n, os.path.getsize(f'{OUT}/{n}.webp'))
