# VFX notes

`createVfx(engine)` -> `await fx.ready` -> `fx.warmup(camera)` -> `fx.update(frame, camera, views)` every frame, `fx.onEvent(e, ...)` once per sim event.
GPU objects are built once per engine and reused between matches. `preloadVfx()` can be called from the menu to fetch the 2.7 MB of assets early.

| File (`client/src/vfx/`) | What |
|---|---|
| `core.ts` | shared uniforms, GLSL chunks (`ramp` = one hue to embers..core, `envLight` = sky + sun + pooled lights), assets, `Ring` instance buffer |
| `particles.ts` | `Pool` (smoke = lit, sorted first; glow = additive), `Flakes` (grass, paper, petals), `Chunks` (rocks, clods, slabs) |
| `ribbons.ts` | 26 trails in one draw: fire, wind, water, energy, streak |
| `surfaces.ts` | ground decals (cracks, scorch, crater, skid) and shock rings |
| `heroes.ts` | flame dragon, chi palm, whirlwind, sheath around the ball |
| `overlay.ts` | iron skin and dodge after-images over the real skinned bodies. Fails safe: switches itself off |
| `ball.ts` | match ball, squash, contact shadow, ground marker |
| `weather.ts` | rain, splashes, petals, embers, lens drops, speed streaks |
| `system.ts` | owns all of the above, 3 pooled point lights, sun / sky lookup, quality scale |
| `director.ts` | state and events -> effects. **Tune looks here** |
| `dev.ts` | workbench, only with `?vfxdev` |

## How it stays cheap
- The CPU writes one 28-float record per particle; drag, gravity, swirl, turbulence, bounces and flipbooks are evaluated in the vertex shader from `uTime`.
  `uTime` advances with `frame.simDt`, so slow-mo and pause need no code. A record with a birth time in the future is a delayed spawn.
- Only changed ranges are uploaded. A pool whose last particle has died is hidden (0 calls). `update` allocates next to nothing (about 10 KB in 15 s of play); a dodge creates a few after-image meshes.
- Lights never appear or disappear, only their intensity changes: no shader recompiles.
- Soft edges against the ground are analytic (world height), so no depth texture is needed.
- Blending is premultiplied: rgb already carries alpha, alpha 0 is additive. Output is linear HDR; the engine tone-maps. AgX pales bright colours: keep energy effects below about 2 to stay saturated.

## Power flow
`act 'powerup'` (aura, implosion, light) -> `act 'power'` with `actVar 0` until contact -> `power` event (`release`) -> `ball.power` set (`carry`, every frame) -> `ball.power` back to none (`finish` + `burst`).
`actVar 1` is the defensive version (`guard` at the event, `body` while it lasts). `shock` and `clash` are separate events.
Effects around the ball grow up to 1.55x with camera distance (`big`) so that they read in the wide view, and are toned down when the local player is the source in first person (`mine`).

## Weather
`setWeather('clear' | 'rain' | 'petals' | 'embers')`, called by GAME per stadium (harbor = rain, temple = petals). Rain also swaps dust for splashes on kicks, steps and slides.
No effect uses the engine's full-screen flash: it only decays on drawn frames.

## Workbench
`/?vfxdev&fx=dragon&view=fp&stage=dragon` with `fx` from `LIST` in `dev.ts`, `view` = fp, keeper, wide, side, chase, `stage` = plain or dragon, `dark=1` (plain only), `weather=rain|petals|embers`, `hold=1` to wait for `__dbg.step(n)`.
It runs the real sim with scripted inputs. Arrow keys change the effect, V the view, B day and night.

## Assets
`tools/vfx/sim.py` (3D smoke / fire solver, about 25 min for all flipbooks), `meshes.py` (dragon SDF, palm, rocks), `textures.py` (everything else and the atlases).
Order: sim -> meshes -> textures. Intermediate files go to `/tmp/vfxbake`. Needs numpy, scipy, numba, scikit-image, opencv, pillow with AVIF, fast-simplification.
