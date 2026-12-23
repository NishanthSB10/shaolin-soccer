"""Scenarios for sheet.py / dump.ts"""
import math
def mv(name, v, ang=0, char=0, **k): return dict(name=name, char=char, steps=[dict(n=90, set=dict(v=[math.sin(ang) * v, 0, math.cos(ang) * v])), dict(n=48, every=4)], **k)
def act(name, a, n=60, char=0, pre=dict(), every=None, var=0, ball=None, tail=0, **k):
    s = [dict(n=60, set=pre, **({'ballRel': ball} if ball else {})), dict(n=n, every=every or max(1, n // 12), set=dict(act=a, actT=0, actVar=var, **k.pop('set', {})), **({'ballRel': ball} if ball else {}), **k.pop('st', {}))]
    if tail: s.append(dict(n=tail, every=every or max(1, n // 12), set=dict(act='move', actT=0)))
    return dict(name=name, char=char, steps=s, **k)
R = dict(
  gaits=lambda: [mv('idle', 0), mv('walk 1.4', 1.4), mv('jog 3.4', 3.4), mv('run 5.6', 5.6), mv('sprint 8.6', 8.6), mv('back 4', 4, math.pi), mv('strafe L 5', 5, 1.4, az=.3), mv('strafe R 5', 5, -1.4, az=.3), mv('diag 5.4', 5.4, .8), mv('diag back 4', 4, 2.4)],
  strikes=lambda: [act('kick run', 'kick', 40, pre=dict(v=[0, 0, 4.5]), ball=[-.2, .11, .75], tail=20), act('kick stand', 'kick', 40, ball=[-.2, .11, .6], tail=20), act('kick left', 'kick', 40, var=1, ball=[.2, .11, .7], tail=20), act('pass run', 'pass', 28, pre=dict(v=[0, 0, 4]), ball=[-.12, .11, .6], tail=20), act('volley', 'volley', 36, ball=[-.28, .85, .68], tail=12), act('header', 'header', 30, ball=[0, 1.72, .24], tail=12)],
)
