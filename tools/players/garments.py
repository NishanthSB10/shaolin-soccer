"""Builds the football kit once on a neutral reference body: jersey and shorts are cloth-simulated in Blender for real drape and folds, the low mesh keeps the
folds as a normal map. Output: work/kit.npz (quads, uv, part ids, hi-res normals baked per texel). Run: nice -n 10 python3 garments.py"""
import sys, os
from mhlib import *; from skel import *; from geo import *
REF = dict(gender=1, age=.05, muscle=.74, weight=.50, height=.55, prop=.7, race=(.33, .33, .33))
def refbody():
    v = morph(**REF) * .1; return v
def comp(p, v, c):
    q = p['faceVerts'].reshape(-1, 4).astype(int); vv = fit(p, v / .1) * .1; e, _, _ = edges(q); from scipy.sparse.csgraph import connected_components
    l = connected_components(sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (len(vv),) * 2), False)[1]; ids = [x for x in np.unique(l[q[:, 0]])]; return compact(vv, q[l[q[:, 0]] == ids[c]])[:2]
def simulate(name, v, q, body, bodyq, pin, frames=70, grow=.08, bend=.35, tension=12, gap=.004, mass=.25, fric=6):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.frame_end = frames + 2; sc.gravity = (0, -9.81, 0)
    def obj(n, v, f): m = bpy.data.meshes.new(n); m.from_pydata(v.tolist(), [], f.tolist()); m.update(); o = bpy.data.objects.new(n, m); sc.collection.objects.link(o); return o
    b = obj('body', body, bodyq); c = b.modifiers.new('c', 'COLLISION'); b.collision.thickness_outer = gap; b.collision.cloth_friction = fric; b.collision.thickness_inner = .02
    o = obj('cloth', v, q); g = o.vertex_groups.new(name='pin')
    for i, w in enumerate(pin):
        if w > 0: g.add([i], float(w), 'REPLACE')
    m = o.modifiers.new('cl', 'CLOTH'); s = m.settings; s.quality = 9; s.mass = mass; s.tension_stiffness = tension; s.compression_stiffness = tension; s.shear_stiffness = tension * .4; s.bending_stiffness = bend; s.air_damping = 2; s.vertex_group_mass = 'pin'; s.pin_stiffness = 1
    s.shrink_min = -grow; m.collision_settings.collision_quality = 3; m.collision_settings.distance_min = gap; m.collision_settings.use_self_collision = True; m.collision_settings.self_distance_min = .003; m.point_cache.frame_end = frames + 2
    import time; t = time.time()
    for f in range(1, frames + 1): sc.frame_set(f)
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); r = np.array([x.co[:] for x in e.data.vertices]); print(name, 'sim', len(v), 'verts', round(time.time() - t), 's'); return r
def shirt_mesh(v, jn):
    p = proxy('outfit_male_casualsuit04'); V, Q = comp(p, v, 0); 
    # lengthen sleeves towards the elbow, and the hem a little
    for sd, sg in (('L', 1), ('R', -1)):
        J = jn; a, b = J[f'upperarm01.{sd}____head'], J[f'lowerarm01.{sd}____head']; d = nrm(b - a)
        l = max((x for x in loops(Q)), key=lambda x: sg * V[x][:, 0].mean()); c0 = V[l].mean(0); t0 = (c0 - a) @ d; tl = np.linalg.norm(b - a) * .80; k = 5
        for i in range(k):
            r = V[l]; t = t0 + (tl - t0) * (i + 1) / k; cen = a + d * t; off = r - (r.mean(0) + d * ((r - r.mean(0)) @ d)[:, None]); n = len(V); fl = .72 if i == 0 else 1.; V = np.concatenate([V, cen + off * (1.02) + (d * ((r - r.mean(0)) @ d)[:, None]) * (1 - (i + 1) / k) * .9])
            new = np.arange(n, n + len(l)); Q = np.concatenate([Q, np.stack([l, np.roll(l, -1), np.roll(new, -1), new], 1)]); l = new
    V = V.copy(); lo = V[:, 1].min(); h = np.clip((lo + .38 - V[:, 1]) / .38, 0, 1); tor = (np.abs(V[:, 0]) < .24)[:, None]; c = np.array([0, 0, V[np.abs(V[:, 0]) < .2][:, 2].mean()]); V = np.where(tor, V + (V - c) * [1, 0, 1] * h[:, None] * [.075, 0, .10], V)
    l = min(loops(Q), key=lambda x: V[x][:, 1].mean()); V[l, 1] -= .01
    for i in range(3):      # longer hem, over the hips
        n = len(V); r = V[l] + (V[l] - V[l].mean(0)) * [.012, 0, .02] - [0, .028, 0]; V = np.concatenate([V, r]); new = np.arange(n, n + len(l)); Q = np.concatenate([Q, np.stack([l, np.roll(l, -1), np.roll(new, -1), new], 1)]); l = new
    return V, Q
def shorts_mesh(v, jn):
    p = proxy('outfit_male_casualsuit04'); V, Q = comp(p, v, 1); k = jn['lowerleg01.L____head']; hy = jn['upperleg01.L____head'][1]; cut = k[1] + .085
    Q = Q[(V[Q][..., 1] > cut - .03).any(1)]; V, Q, _ = compact(V, Q)
    for l in loops(Q):
        if V[l][:, 1].mean() < hy - .1: V[l, 1] = cut + (V[l, 1] - V[l, 1].mean()) * .2
    for sd in 'LR':
        a, b = jn[f'upperleg01.{sd}____head'], jn[f'lowerleg01.{sd}____head']; s = np.sign(a[0]); m = (np.sign(V[:, 0]) == s); t = np.clip((hy - .02 - V[:, 1]) / (hy - .02 - cut), 0, 1)[:, None]; ax = a + (b - a) * ((V[:, 1:2] - a[1]) / (b[1] - a[1])); r = V - ax; r[:, 1] = 0
        V = np.where(m[:, None], V + r * t * .24 + np.array([s * .012, 0, 0]) * t, V)
    return V, Q
def main():
    v = refbody(); jn = joints(v); Bm = base(); bq = Bm['f'][Bm['g'] == 'body']; body, bq, _ = compact(v, bq); out = {}
    for nm, mk in (('shirt', shirt_mesh), ('shorts', shorts_mesh)):
        V, Q = mk(v, jn); v1, q1 = subdiv(V, Q); v2, q2 = subdiv(v1, q1); L = loops(q2); top = max(L, key=lambda x: v2[x][:, 1].mean() - abs(v2[x][:, 0].mean()) * 3); pin = np.zeros(len(v2)); 
        # push the start mesh off the body
        d = v2 - cKDTree(body).data[cKDTree(body).query(v2)[1]]; bn = normals(body, tris(bq)); i = cKDTree(body).query(v2)[1]; h = ((v2 - body[i]) * bn[i]).sum(1); v2 = v2 + bn[i] * np.maximum(.008 - h, 0)[:, None]
        rd = cKDTree(v2[top]).query(v2)[0]; pin = np.clip(1.2 - rd / (.03 if nm == 'shirt' else .035), 0, 1)
        r = simulate(nm, v2, q2, body, bq, pin, grow=.07 if nm == 'shirt' else .05, frames=int(os.environ.get('FR', 60)), bend=.25 if nm == 'shirt' else .5)
        r = smooth(r, q2, 1, .35); out.update({nm + '_v0': v2, nm + '_v': r, nm + '_q': q2, nm + '_v1': r[:len(v1)], nm + '_q1': q1, nm + '_n0': len(V)})
    np.savez_compressed(f'{WORK}/cloth.npz', body=v, **out)
if __name__ == '__main__': main()
