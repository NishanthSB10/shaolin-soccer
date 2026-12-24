/** OWNER: VFX. Ball, chi powers, impacts, weather, decals. See docs/VFX.md. Dev harness: ?vfxdev */
import * as THREE from 'three';
import type { Frame, SimEvent } from '@ds/shared';
import type { IEngine, IPlayerView, IVfx } from '../contracts';
import { loadAssets, U } from './core';
import { System } from './system';
import { Director } from './director';

let sys: System | null = null;                              // GPU objects survive between matches
/** may be called early (menu) so that the match loads faster */
export const preloadVfx = (low = false) => loadAssets(low);

export function createVfx(engine: IEngine): IVfx {
  let S: System | null = null, D: Director | null = null, dead = false, weather: Parameters<IVfx['setWeather']>[0] = 'clear', ms = 0, views: IPlayerView[] = [], off: (() => void) | null = null;
  const ready = loadAssets(engine.quality === 'low' || engine.quality === 'medium').then(a => {
    if (dead) return; if (!sys || sys.engine !== engine) sys = new System(engine, a); S = sys; S.reset(); S.quality(engine.quality); S.weather.set(weather); D = new Director(S); D.reset(); engine.scene.add(S.group); off = engine.onQuality(q => S?.quality(q));
  });
  ready.catch(e => console.error('[vfx]', e));
  const cm = new THREE.Vector3();
  return {
    ready,
    update(f: Frame, camera: THREE.Camera, players: IPlayerView[]) { views = players; if (!S || !D) return; const t = performance.now(); S.begin(f.simDt, camera); D.update(f, camera, players); S.end(f.simDt, camera); ms += (performance.now() - t - ms) * .1; },
    onEvent(e: SimEvent, f: Frame, players: IPlayerView[]) { D?.event(e, f, players); },
    setWeather(k) { weather = k; S?.weather.set(k); },
    async warmup(camera: THREE.Camera) {
      await ready; if (!S || !D) return; const R = engine.renderer; void cm; D.warm(views); const keep = S.all(true); R.compile(engine.scene, camera); await R.compileAsync(engine.scene, camera).catch(() => {});
      for (const t of [U.tNoise, U.tSpr, U.tFireA, U.tFireB, U.tPuff, U.tFlame, U.tDec, U.tPalm]) if (t.value) R.initTexture(t.value);
      const rt = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType }), old = R.getRenderTarget(); R.setRenderTarget(rt); R.render(engine.scene, camera); R.setRenderTarget(old); rt.dispose(); S.all(false, keep); D.reset();
    },
    stats() { let live = 0; if (S) for (const p of [S.smoke, S.glow, S.flakes, S.chunks]) if (p.mesh.visible) live += p.ring.cap; return { calls: S ? S.calls() : 0, live, ms }; },
    dispose() { dead = true; off?.(); D?.dispose(); if (S) { S.reset(); S.group.removeFromParent(); } S = D = null; },
  };
}
if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('vfxdev')) void import('./dev').then(m => m.start());
