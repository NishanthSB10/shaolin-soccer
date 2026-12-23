"""One-shots and power loops, layered from CC0 recordings. Mono (positional) unless listed in STEREO."""
from dsp import *
from crowd import singer, tract, VOW, put
rng = np.random.default_rng(23)
R = {}
def out(name, x, pk=.85, a=.002, b=.05): x = np.nan_to_num(x); R[name] = save(name, norm(x if a == b == 0 else fade(x, a, b), pk * .9))
P = lambda f: f'{VS}/Percussion/{f}.wav'; KI = f'{LAV}/kenney_impactsounds/Audio'; BF = f'{LAV}/75-cc0-breaking-falling-hit-sfx'; WO = f'{LAV}/Micro Pack - Organic Wooshes'; MB = f'{V}/Membranophones/Struck Membranophones'; ID = f'{V}/Idiophones/Struck Idiophones'
def taiko(k=1.0, hard=1.0, dur=1.6, v=6, rr=1):
    lo = norm(cut(trim(load(P(f'BDrumNewhit_v{v}_rr{rr}_Sum'))), 0, dur * k)); at = norm(cut(trim(load(f'{MB}/Frame Drum/HDrumL_Hit_v3_rr{rr}_Sum.wav')), 0, .9)); st = norm(cut(trim(load(f'{MB}/Tom 1/Stick/TomH_HitS_v3_rr1_Mid.wav')), 0, .4))
    return fade(sat(mix(dur, (pitch(lo, k * 1.08), 0, 1), (pitch(at, k * .95), 0, .55 * hard), (hp(st, 400), 0, .2 * hard)), 1.8), .001, .35)
def gong(which='fff', k=1.0, dur=5, mono=True): return fade(norm(cut(trim(load(f'{ID}/Gong 1/gong_{which}.wav', mono), .02), 0, dur * k)) if k == 1 else pitch(norm(cut(trim(load(f'{ID}/Gong 1/gong_{which}.wav', mono), .02), 0, dur * k)), k), .001, dur * .5)
def shape(x, *pts): return x * (env(len(x), pts) if x.ndim == 1 else env(len(x), pts)[:, None])
def loop(x, sec, xf=.4):
    """seamless loop with an equal-power crossfade"""
    n, m = int(sec * SR), int(xf * SR); x = x[:n + m]; w = np.linspace(0, np.pi / 2, m); w = w if x.ndim == 1 else w[:, None]; y = x[:n].copy(); y[:m] = y[:m] * np.sin(w) + x[n:n + m] * np.cos(w); return y
def boom(f, dur, drop=.45): t = np.arange(int(dur * SR)) / SR; fr = f * (drop + (1 - drop) * np.exp(-t * 9)); return np.sin(2 * np.pi * np.cumsum(fr) / SR) * np.exp(-t * 4.2 / dur) * np.minimum(1, t / .003)
def modes(fs, dec, dur, amps=None): t = np.arange(int(dur * SR)) / SR; return sum((amps[i] if amps else 1 / (i + 1)) * np.sin(2 * np.pi * f * t + i) * np.exp(-t / d) for i, (f, d) in enumerate(zip(fs, dec)))
def ball():
    body = [norm(trim(meta('FGHTImpt_Kick', i))) for i in range(1, 6)]; slap = [norm(trim(meta('FGHTImpt_PunchHarder', i))) for i in range(1, 5)]; ken = [norm(trim(load(f'{KI}/impactPunch_{k}_00{i}.ogg'))) for k in ('medium', 'heavy') for i in range(5)]
    for i in range(3):
        skin = modes([188 + 9 * i, 402 + 11 * i, 655, 1010], [.05, .028, .016, .009], .3, [1, .5, .3, .2])                       # an inflated ball's own ring
        out(f'kick_soft{i}', mix(.3, (skin, 0, .8), (hp(lp(ken[i], 3800), 90)[:9600], 0, .55), (fade(cut(meta('FEETHmn_ShoeGrassRun', 4), 0, .1)), 0, .12)), .6)
        out(f'kick_mid{i}', mix(.42, (skin, 0, .7), (hp(body[i], 60)[:14000], 0, .6), (lp(ken[i + 3], 5200), .001, .8), (hp(lp(slap[[3, 1, 0][i]], 5200), 500), .001, .8)), .75)
        out(f'kick_hard{i}', sat(mix(.62, (hp(body[(i + 2) % 5], 45), 0, .95), (pitch(skin, .82), 0, .8), (lp(slap[[1, 2, 3][i]], 6000), .001, .8), (hp(lp(slap[[0, 3, 0][i]], 5600), 600), .001, 1.2), (hp(lp(ken[5 + i], 5500), 200), .002, .9), (boom(105, .35), 0, .55)), 1.7), .9)
        out(f'bounce{i}', mix(.34, (modes([128 + 8 * i, 262, 470], [.075, .04, .02], .3, [1, .45, .25]), 0, .9), (lp(ken[(i + 1) % 5], 2400)[:9000], 0, .4), (lp(fade(cut(meta('FEETHmn_ShoeGrassRun', i + 1), 0, .12)), 3500), .004, .1)), .6)
        out(f'touch{i}', mix(.16, (modes([230 + 14 * i, 480, 820], [.03, .017, .01], .14, [1, .5, .3]), 0, .8), (lp(ken[i], 3000)[:5000], 0, .35)), .5)
    for i in range(2):
        out(f'head{i}', mix(.3, (modes([310 + 20 * i, 640, 900], [.03, .02, .012], .2), 0, .8), (lp(slap[i], 3000)[:9000], 0, .5)), .65)
        bell = norm(trim(load(f'{ID}/Hand Bells, Nepalese/HB_{i + 1}.wav')))[:int(1.6 * SR)]
        out(f'wall{i}', mix(1.6, (boom(82, .5), 0, .8), (fade(pitch(bell, .7 + .12 * i), .001, .9), 0, .22), (lp(norm(cut(trim(load(P('gongHit_mf')), .02), 0, 1.4)), 900), 0, .35)), .7, b=.5)
        an = norm(trim(meta('METLImpt_MetalHitSurface', 3 if i else 1))); out(f'post{i}', mix(1.7, (modes([392 + 25 * i, 1078, 2105, 3440, 5020], [.55, .42, .3, .17, .09], 1.7, [1, .62, .4, .2, .1]), 0, .75), (lp(an, 6000), 0, .5), (body[i][:9000], 0, .6)), .85, b=.4)
        c = lp(norm(meta('CLOTHMvmt_ClothingMovement', 1 + 2 * i)), 4200); w = norm(meta('SWSH_Swoosh', 1 + i)); out(f'net{i}', mix(.95, (c[:int(.8 * SR)], .03, .7), (lp(pitch(w, .8), 2600), 0, .55), (lp(meta('VEGELeaf_MovementThroughBushes', 1)[int(.6 * SR):int(1.1 * SR)], 3400), .05, .35)), .6, b=.3)
        out(f'catch{i}', mix(.35, (lp(slap[2 * i], 4200)[:12000], 0, .7), (lp(ken[i], 4000), 0, .6), (lp(meta('CLOTHMvmt_MovementWithGear', 2)[:8000], 4000), .01, .2)), .75)
def body():
    for i in range(5): out(f'step{i}', shape(lp(hp(trim(meta('FEETHmn_ShoeGrassRun', i + 1)), 70), 3600, 2), (0, 1), (.12, .8), (.24, 0))[:int(.25 * SR)], .5, b=.06)
    for i in range(2):
        g = lp(trim(meta('FEETHmn_ShoeGrassLand', i + 1)), 3300); out(f'land{i}', mix(.5, (g, 0, .55), (hp(norm(trim(meta('FGHTImpt_PunchRegular', i + 1))), 45)[:12000], 0, .6)), .7, b=.15)
        b = lp(cut(meta('VEGELeaf_MovementThroughBushes', i + 1), 1.0 + i, 2.0 + i), 2700, 3); out(f'slide{i}', shape(mix(.9, (norm(b), 0, .7), (lp(pitch(norm(meta('SWSH_Swoosh', i + 3)), .62), 1800), 0, .5)), (0, 0), (.05, 1), (.35, .7), (.9, 0)), .6, b=.3)
    for i in range(3):
        k = norm(trim(load(f'{KI}/impactPunch_heavy_00{i}.ogg'))); h = norm(trim(meta('FGHTImpt_PunchHarder', i + 1))); s = norm(load(f'{KI}/impactSoft_heavy_00{i}.ogg'))
        out(f'tackle{i}', mix(.55, (lp(h, 5000), 0, .7), (k, 0, .5), (lp(meta('CLOTHMvmt_ClothingMovement', i + 1), 3800), .01, .4)), .8, b=.2)
        out(f'fall{i}', mix(.8, (hp(norm(trim(meta('FGHTImpt_PunchRegular', i + 3))), 40), 0, .75), (s, .0, .55), (lp(meta('FEETHmn_ShoeGrassLand', 1 + i % 2), 3000), .02, .35), (hp(s, 50) * .5, .19, .5)), .8, b=.25)
        out(f'whoosh{i}', hp(norm(meta('SWSH_Swoosh', [1, 3, 5][i])), 120), .6, .01, .2); out(f'dodge{i}', norm(meta('WHSH_WhooshMedium', i + 1)), .55, .005, .06)
    sw = [load(f'{WO}/Swish {i}.wav') for i in (1, 3, 5)]; out('wind', lp(mix(.8, (pitch(norm(trim(sw[0], .05)), .7), 0, .6), (pitch(norm(trim(sw[1], .05)), .8), .09, .7), (norm(meta('SWSH_Swoosh', 2)), .02, .6)), 4800), .65, .01, .3)
def whistle():
    l, s = (norm(trim(load(f'{V}/Aerophones/Edge-blown Aerophones/Ball Whistle/Main_BallWhistle_{k}-001.wav'), .05)) for k in ('Long', 'Short')); s = fade(s[:int(.32 * SR)], .004, .05); l2 = fade(l[:int(1.15 * SR)], .004, .08); ir = noise_ir(1.1, 1.2, 5000, 2000, 3, .02)
    w = lambda x: reverb(np.pad(x, (0, int(.5 * SR))), ir, .22).mean(1)
    out('whistle_start', w(l2), .6, b=.3); out('whistle_goal', w(np.concatenate([s, np.zeros(int(.07 * SR)), l2])), .6, b=.3); out('whistle_end', w(np.concatenate([s, np.zeros(int(.1 * SR)), s, np.zeros(int(.1 * SR)), fade(l[:int(1.7 * SR)], .004, .15)])), .6, b=.3)
def vox():
    who = [('VOXEfrt_Male01Effort', 1.0), ('VOXEfrt_Female01Effort', 1.06), ('VOXEfrt_Male02Effort', .84), ('VOXEfrt_Female02Effort', .97), ('VOXEfrt_Male01Effort', 1.13), ('VOXEfrt_Male02Effort', .93)]
    for i, (n, k) in enumerate(who): x = pitch(norm(trim(meta(n))), k)[:int(.85 * SR)]; out(f'kiai{i}', lp(x, 7000), .7, .004, .12)
    hurt = [('VOXMale_Male01Hurt', 1, 1.0), ('VOXFem_Female01Hurt', 1, 1.05), ('VOXMale_Male02Hurt', 2, .85), ('VOXFem_Female02Hurt', 2, 1.0), ('VOXMale_Male01Hurt', 3, 1.12), ('VOXMale_Male02Hurt', 1, .92)]
    for i, (n, j, k) in enumerate(hurt): out(f'oof{i}', lp(pitch(norm(trim(meta(n, j))), k)[:int(.7 * SR)], 7000), .6, .004, .12)
def om(f, dur, n=9):
    """a line of low monks humming aum"""
    y = np.zeros(int(dur * SR)); m = len(y)
    for i in range(n): x = singer(np.full(m, f * 2 ** (rng.normal(0, .12) / 12) * (1 if i % 3 else .5)), 'O', 'm', dur * .6, False, rough=.25, vib=.004, tilt=.75); y += x * env(m, [(0, 0), (.12 + .1 * rng.random(), 1), (dur * .7, .8), (dur, 0)])
    return norm(y)
def powers():
    roll = norm(cut(load(f'{MB}/Bass Drum 2/bassdrum_cresc_short.wav'), 0, 16)); pk = int(np.argmax(np.abs(roll))); up = lambda d: fade(norm(roll[max(0, pk - int(d * SR)):pk]), .05, .02)      # crescendo that ends on the release
    whoo = lambda i, k: pitch(norm(meta('SWSH_Swoosh', i)), k); T = [taiko(1, 1, 1.6, 7, 1), taiko(.86, 1, 1.8, 7, 2), taiko(1.18, .9, 1.2, 6, 1)]; G = gong('fff', 1, 4.5); roar = norm(trim(meta('CREAHmn_GiantEffort')))
    crash = norm(cut(trim(load(P('cymbal-crash1_ff_rr1'))), 0, 3)); exp = norm(trim(load(f'{LAV}/100-CC0-SFX/explosion.ogg'))); rise = lambda d, a, b, x: warp(x, np.linspace(a, b, int(d * SR)))
    fire = norm(lp(hp(load(f'{ESC}/4-182368-A-12.wav'), 120), 5200)); f2 = norm(lp(hp(load(f'{ESC}/1-17808-A-12.wav'), 100), 4200)); thunder = norm(lp(trim(load(f'{ESC}/3-144891-B-19.wav'), .1), 3000)); river = lp(meta('WATRFlow_River_LOOP'), 3000); bub = meta('WATRBubl_WaterBubbles_LOOP'); fall_ = meta('WATRFall_Waterfall_LOOP')
    rocks = [norm(trim(load(f'{BF}/bfh1_rock_{n}.ogg'))) for n in ('falling_01', 'falling_04', 'breaking_01', 'breaking_02', 'hit_01')]; bell = norm(cut(meta('UIMisc_BelltreeUp'), .2, 2.6)); belld = norm(cut(meta('UIMisc_BelltreeDown'), .1, 2.4)); gl = norm(trim(load(f'{V}/Chordophones/Zithers/Dan Tranh/Gliss/Gliss_Up_Med_ff_1.wav'), .03)); gld = norm(trim(load(f'{V}/Chordophones/Zithers/Dan Tranh/Gliss/Gliss_Dwn_Med_ff_1.wav'), .03)); flute = norm(trim(load(f'{V}/Aerophones/Edge-blown Aerophones/Baroque Tenor Recorder/SusVib/TenRecorder_SusVib_D4_rr1_Main.wav'), .05))
    U = .75; blow = lambda x: lp(x, 3200)
    # --- dragon: a growl, a furnace door, gong
    out('dragon_up', mix(U, (up(U), 0, .6), (shape(rise(U, .9, 1.7, roar), (0, 0), (U, 1)), 0, .8), (shape(fire[:int(U * SR)], (0, .1), (U, 1)), 0, .5)), .75, .01, .02)
    out('dragon_go', sat(mix(2.4, (T[0], 0, .9), (pitch(exp, .75), 0, .6), (blow(whoo(3, .55)), 0, .7), (shape(roar[int(.3 * SR):int(2.2 * SR)], (0, 1), (1.9, 0)), .03, .55), (shape(f2[:int(1.8 * SR)], (0, 1), (1.8, 0)), .05, .5), (G[:int(2.4 * SR)], 0, .35)), 1.5), .92, b=.8)
    out('dragon_loop', loop(sat(norm(mix(3.4, (sat(fire, 6), 0, .8), (np.roll(f2, SR), 0, .5), (lp(np.tile(roar[int(.6 * SR):int(1.7 * SR)], 4), 500), 0, .3))), 2) * (1 + .18 * np.sin(np.arange(int(3.4 * SR)) / SR * 2 * np.pi * 11)), 2.8, .5), .6, 0, 0)
    out('dragon_hit', sat(mix(2.2, (T[1], 0, .9), (pitch(exp, .62), 0, .8), (shape(f2[SR:int(2.6 * SR)], (0, 1), (1.6, 0)), .02, .45)), 1.6), .92, b=.9)
    # --- cyclone: stacked whooshes that speed up, a breathy flute run
    gust = lambda d, f0, f1: np.concatenate([bp(meta('WINDVege_WindTreesBirdsFlies_LOOP')[int((3 + i * .09) * SR):int((3 + i * .09 + .09) * SR)], f0 * (f1 / f0) ** (i * .09 / d) * .8, f0 * (f1 / f0) ** (i * .09 / d) * 1.3, 1) for i in range(int(d / .09))])
    run = mix(U, *[(shape(pitch(flute, 2 ** (s / 12))[int(.1 * SR):int(.24 * SR)], (0, 0), (.015, 1), (.14, 0)), .06 + i * .085, .5) for i, s in enumerate([0, 3, 5, 7, 10, 12, 15, 17])])
    spin = lambda t, k: mix(t, *[(whoo(1 + i % 6, k * (.8 + .06 * i)), sum([.17 * .86 ** j for j in range(i)]), .35 + .05 * i) for i in range(9)])
    out('cyclone_up', mix(U, (up(U), 0, .35), (spin(U, 1.0), 0, .8), (run, 0, .5)), .7, .01, .02)
    out('cyclone_go', mix(2.0, (T[2], 0, .75), (whoo(5, .7), 0, .9), (whoo(2, .9), .12, .6), (shape(blow(norm(cut(meta('WINDVege_WindTreesBirdsFlies_LOOP'), 8, 9.7))), (0, 0), (.1, 1), (1.7, 0)), 0, .5), (shape(pitch(flute, 1.5), (0, .8), (1.1, 0))[:int(1.1 * SR)], .02, .32)), .88, b=.7)
    lpw = lp(norm(cut(meta('WINDVege_WindTreesBirdsFlies_LOOP'), 20, 23.4)), 1500); t = np.arange(len(lpw)) / SR; out('cyclone_loop', loop(mix(3.4, (lpw * (.55 + .45 * np.sin(2 * np.pi * 5 * t)), 0, .9), *[(whoo(1 + i % 6, .9), i * .28, .4) for i in range(12)]), 2.8, .5), .6, 0, 0)
    out('cyclone_hit', mix(1.6, (T[2], 0, .9), (whoo(6, .6), 0, .8), (whoo(4, 1.1), .06, .5)), .85, b=.6)
    # --- quake: stomp, stone, sub
    out('quake_up', mix(U, (up(U), 0, .8), (shape(lp(pitch(rocks[0], .7), 2600)[:int(U * SR)], (0, .1), (U, 1)), 0, .7)), .8, .01, .02)
    out('quake_go', sat(mix(2.6, (T[1], 0, 1), (T[1], .012, .5), (boom(58, 1.3, .6), 0, .9), (pitch(rocks[2], .62), .01, .7), (lp(pitch(rocks[1], .7), 3400), .12, .5), (shape(thunder[:int(2.4 * SR)], (0, .8), (2.4, 0)), .03, .5)), 1.7), .94, b=.9)
    grum = norm(cut(thunder, .4, 2.0)); out('quake_loop', loop(norm(mix(3.4, (np.tile(fade(lp(grum, 420), .2, .2), 3), 0, .8), (lp(np.tile(pitch(rocks[0], .6), 4), 1500), 0, .5))), 2.8, .5), .6, 0, 0)
    out('quake_hit', sat(mix(2.0, (T[0], 0, .9), (pitch(rocks[3], .7), 0, .8), (pitch(rocks[4], .7), 0, .8), (boom(66, .9), 0, .7)), 1.6), .92, b=.8)
    # --- vortex: water drawn into a spiral, zither glissando
    swirl = lambda x, d, r0, r1: (lambda t: x[:len(t)] * (.5 + .5 * np.sin(2 * np.pi * np.cumsum(np.linspace(r0, r1, len(t))) / SR)))(np.arange(int(d * SR)))
    out('vortex_up', mix(U, (up(U), 0, .3), (shape(swirl(norm(river), U, 3, 11), (0, .2), (U, 1)), 0, .7), (shape(rise(U, .8, 1.6, norm(bub)), (0, .2), (U, 1)), 0, .5), (gl[:int(U * SR)], 0, .5)), .72, .01, .02)
    spl = [norm(trim(load(f'{LAV}/40-cc0-water-splash-slime-sfx/splash_{n}.ogg'))) for n in ('01', '05', '09')]
    out('vortex_go', mix(2.4, (T[2], 0, .8), (lp(pitch(spl[0], .7), 4500), 0, .8), (whoo(4, .6), 0, .7), (shape(swirl(norm(river), 2.2, 12, 4), (0, 1), (2.2, 0)), .04, .5), (gld[:int(1.8 * SR)], .02, .38), (boom(74, .8), 0, .5)), .88, b=.8)
    out('vortex_loop', loop(norm(mix(3.4, (swirl(norm(river), 3.4, 6, 6), 0, .8), (norm(bub)[:int(3.4 * SR)], 0, .55), (lp(norm(fall_), 700)[:int(3.4 * SR)], 0, .3))), 2.8, .5), .55, 0, 0)
    out('vortex_hit', mix(1.8, (T[1], 0, .7), (lp(pitch(spl[1], .8), 5000), 0, .9), (lp(spl[2], 5000), .07, .5)), .85, b=.7)
    # --- comet: a leap into thin air, a falling star, impact
    t = np.arange(int(1.4 * SR)) / SR; star = np.sin(2 * np.pi * np.cumsum(2300 * np.exp(-t * 1.05)) / SR) * .5 + np.sin(2 * np.pi * np.cumsum(2300 * 1.503 * np.exp(-t * 1.02)) / SR) * .22
    out('comet_up', mix(U, (up(U), 0, .45), (whoo(5, .8), .02, .7), (shape(bell[:int(U * SR)], (0, .1), (U, 1)), 0, .42)), .7, .01, .02)
    out('comet_go', sat(mix(2.4, (T[0], 0, .85), (shape(star, (0, 0), (.04, 1), (1.4, 0)), 0, .3), (pitch(exp, 1.05), 0, .5), (whoo(3, .5), 0, .8), (shape(belld, (0, .5), (2.2, 0)), 0, .25)), 1.4), .9, b=.8)
    hum = modes([220, 331, 554, 742], [9, 9, 9, 9], 3.4, [1, .7, .4, .25]); tt = np.arange(len(hum)) / SR; out('comet_loop', loop(mix(3.4, (hum * (.75 + .25 * np.sin(2 * np.pi * 8 * tt)), 0, .3), (lp(fire, 3000), 0, .4), (np.tile(bell[int(.5 * SR):], 3) * .5, 0, .14)), 2.8, .5), .5, 0, 0)
    out('comet_hit', sat(mix(2.4, (T[1], 0, .9), (exp, 0, .9), (boom(62, 1.1), 0, .8), (lp(pitch(rocks[2], .8), 4000), .02, .4), (crash[:int(2.2 * SR)], 0, .2)), 1.6), .94, b=.9)
    # --- palm: monks and a temple gong
    A = om(98, 2.6); out('palm_up', mix(U, (up(U), 0, .45), (shape(A[:int(U * SR)], (0, .1), (U, 1)), 0, .85)), .75, .01, .02)
    out('palm_go', mix(3.4, (T[1], 0, .8), (G, 0, .85), (shape(A[int(.3 * SR):], (0, 1), (2.2, 0)), 0, .5), (whoo(4, .5), 0, .6), (boom(70, .9), 0, .6)), .9, b=1.4)
    out('palm_loop', loop(om(98, 4.2)[int(.5 * SR):], 2.8, .5), .5, 0, 0)
    out('palm_hit', mix(2.6, (T[0], 0, .9), (gong('fff', 1.25, 2.6), 0, .8), (norm(trim(meta('FGHTImpt_PunchHardest'))), 0, .5)), .92, b=1.1)
    # --- clash of two powers
    big = gong('fff', .8, 6); anv = norm(trim(load(f'{ID}/Anvil/Anvil_Hit1_v3_Mid.wav'))) if os.path.exists(f'{ID}/Anvil/Anvil_Hit1_v3_Mid.wav') else norm(trim(load(sorted(glob.glob(f'{ID}/Anvil/*.wav'))[-1])))
    out('clash', sat(mix(5.2, (T[0], 0, 1), (T[1], .03, .8), (big, 0, .9), (exp, 0, .8), (crash, 0, .45), (anv[:SR], 0, .3), (boom(48, 1.8, .6), 0, 1)), 1.6), .96, b=2)
    out('shock', sat(mix(1.5, (boom(62, 1.0), 0, 1), (T[2], 0, .6), (whoo(3, .45), 0, .6)), 1.4), .88, b=.6)
    # --- slow motion: the world is pulled under and let go again
    x = norm(np.concatenate([whoo(3, .5), np.zeros(SR)])); out('slow_in', lp(mix(1.1, (warp(np.concatenate([G[:int(2.5 * SR)], np.zeros(SR)]), np.linspace(1.6, .35, int(1.1 * SR))), 0, .6), (warp(x, np.linspace(1.3, .4, int(1.0 * SR))), 0, .8)), 1800), .7, .01, .5)
    out('slow_out', lp(shape(warp(x, np.linspace(.5, 1.9, int(.6 * SR))), (0, .2), (.4, 1), (.6, 0)), 3500), .6, .02, .1)
    out('ready', mix(2.0, (fade(norm(trim(load(f'{ID}/Hand Bells, Nepalese/HB_2.wav')))[:int(2.0 * SR)], .001, 1), 0, .5), (gl[:int(1.2 * SR)], 0, .45), (T[2], 0, .35)), .6, b=.9)
def ui():
    w = lambda n: norm(trim(load(f'{ID}/Woodblock/{n}.wav'))); names = sorted(os.path.basename(f)[:-4] for f in glob.glob(f'{ID}/Woodblock/*.wav')); dt = lambda n: norm(trim(load(f'{V}/Chordophones/Zithers/Dan Tranh/Normal/{n}.wav')))
    out('ui_hover', lp(pitch(norm(trim(load(f'{V}/Idiophones/Struck Idiophones/Woodblock/{names[0]}.wav'))), 1.5)[:int(.07 * SR)], 5000), .22, .001, .05); out('ui_tick', lp(w(names[1])[:int(.09 * SR)], 5000), .3, .001, .06)
    out('ui_click', mix(.35, (lp(dt('D#3_f_1'), 5000), 0, .7), (pitch(w(names[0]), .8)[:4000], 0, .4)), .42, b=.22); out('ui_back', mix(.3, (lp(pitch(dt('D#3_f_1'), .667), 3800), 0, .7), (pitch(w(names[0]), .6)[:4000], 0, .4)), .4, b=.2)
    out('ui_confirm', mix(1.1, (taiko(1.25, .8, .9, 5, 1), 0, .7), (dt('D#3_ff_1'), .0, .4), (pitch(dt('D#3_ff_1'), 1.498), .07, .4), (pitch(dt('D#3_ff_1'), 2), .14, .4)), .55, b=.5); out('ui_error', mix(.4, (pitch(w(names[-1]), .5), 0, .7), (pitch(w(names[-1]), .42), .11, .7)), .45, b=.15)
def ambience():
    r = lp(hp(meta('RAIN_CityRain_LOOP', 1, False), 90), 2600, 2); R['amb_rain'] = save('amb_rain', norm(loop(r[2 * SR:], 14, 2), .5)); w = lp(hp(np.roll(meta('WINDVege_WindTreesBirdsFlies_LOOP', 1, False), -5 * SR, 0), 70), 3500, 1); R['amb_wind'] = save('amb_wind', norm(loop(w, 16, 2), .5))
if __name__ == '__main__':
    for f in (ball, body, whistle, vox, powers, ui, ambience): f(); print(f.__name__, len(R))
    print('\n'.join(sorted(used)))
