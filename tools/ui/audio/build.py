"""wav -> three sprite files (opus in ogg, aac in m4a as fallback) + manifest, then measures the result.  python3 crowd.py; python3 sfx.py; python3 music.py; python3 build.py"""
from dsp import *
import json, subprocess, pyloudnorm as pyln
DST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../client/public/assets/audio'); W = lambda n: sf.read(f'{OUT}/{n}.wav', always_2d=True)[0]
names = sorted(os.path.basename(f)[:-4] for f in glob.glob(f'{OUT}/*.wav')); crowd = ['bed', 'swell', 'cheer0', 'cheer1', 'ooh0', 'ooh1', 'groan', 'chant0', 'chant1', 'amb_rain', 'amb_wind']; music = ['m_base', 'm_drive', 'm_peak', 'st_goal', 'st_win', 'st_lose']; menu = ['m_menu']; sfx = [n for n in names if n not in crowd + music + menu and n[0] != '_']
LOOPS = {'bed', 'swell', 'amb_rain', 'amb_wind', 'm_base', 'm_drive', 'm_peak', 'm_menu'} | {n for n in sfx if n.endswith('_loop')}
groups = {'sfx': (sfx, 1, 72), 'crowd': (crowd, 2, 96), 'menu': (menu, 2, 96), 'music': (music, 2, 96)}; man = {}
for g, (ns, ch, kb) in groups.items():
    parts, t, gap = [], 0, np.zeros((int(.06 * SR), ch)); idx = {}
    for n in ns:
        x = W(n); x = x.mean(1, keepdims=True) if ch == 1 else (x if x.shape[1] == 2 else np.repeat(x, 2, 1)); lp_ = n in LOOPS; pad = int(.08 * SR); y = np.vstack([x[-pad:], x, x[:pad]]) if lp_ else x      # loops carry their own wrap-around: codec edges never land on the loop point
        idx[n] = [round((t + (pad if lp_ else 0)) / SR, 5), round(len(x) / SR, 5)] + ([1] if lp_ else []); parts += [y, gap]; t += len(y) + len(gap)
    a = np.vstack(parts); pk = np.abs(a).max(); a = a * min(1, .93 / pk); sf.write(f'/tmp/{g}.wav', a, SR, subtype='PCM_24'); man[g] = idx
    for ext, args in (('ogg', ['-c:a', 'libopus', '-b:a', f'{kb}k', '-vbr', 'on', '-compression_level', '10', '-application', 'audio']), ('m4a', ['-c:a', 'aac', '-b:a', f'{int(kb * 1.15)}k', '-movflags', '+faststart'])): subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'/tmp/{g}.wav', '-ac', str(ch), '-map_metadata', '-1', *args, f'{DST}/{g}.{ext}'], check=True)
    print(g, f'{t / SR:.1f}s peak {pk:.2f}', {e: os.path.getsize(f'{DST}/{g}.{e}') // 1024 for e in ('ogg', 'm4a')}, 'KB')
json.dump(man, open(f'{DST}/manifest.json', 'w'), separators=(',', ':'))
# --- check the encoded files: loudness, true peak, hiss, seams
print(f"{'name':14}{'LUFS':>7}{'dBTP':>7}{'>6k %':>7}{'floor>4k dB':>12}{'seam':>7}")
for g, (ns, ch, _) in groups.items():
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'{DST}/{g}.ogg', '-ar', str(SR), '-c:a', 'pcm_f32le', f'/tmp/{g}_dec.wav'], check=True); d, _ = sf.read(f'/tmp/{g}_dec.wav', always_2d=True)
    for n in ns:
        o, L = man[g][n][:2]; x = d[int(o * SR):int((o + L) * SR)]; m = x.mean(1); X = np.abs(np.fft.rfft(m)) ** 2; fr = np.fft.rfftfreq(len(m), 1 / SR); hi = X[fr > 6000].sum() / X.sum() * 100
        lu = pyln.Meter(SR).integrated_loudness(x if ch == 2 else x[:, 0]) if len(x) > .45 * SR else float('nan'); tp = 20 * np.log10(np.abs(resample_poly(x, 4, 1, axis=0)).max() + 1e-9)
        h = hp(m, 4000); k = 2400; e = np.sqrt((h[:len(h) // k * k].reshape(-1, k) ** 2).mean(1)); floor = 20 * np.log10(np.percentile(e, 10) + 1e-9) - 20 * np.log10(np.sqrt((m ** 2).mean()) + 1e-9)          # steady energy above 4 kHz, relative to the sound itself
        seam = ''
        if n in LOOPS: j = np.abs(m[0] - m[-1]); s = np.abs(np.diff(m)); seam = f'{j / (np.percentile(s, 99.5) + 1e-9):.2f}'
        if n[-1] in '0_' or not n[-1].isdigit(): print(f'{n:14}{lu:7.1f}{tp:7.1f}{hi:7.2f}{floor:12.1f}{seam:>7}')
