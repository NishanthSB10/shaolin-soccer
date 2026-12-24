# Render + world
## Engine (`client/src/render`)
Scene (HDR) -> half-res AO (high+) -> bloom chain -> one uber pass (AO, bloom, radial blur, chroma, shockwaves, `fx.distort`, AgX, grade, vignette, grain, flash) -> FXAA (low/medium only) -> canvas.
The distorting variant of the uber pass is a second precompiled program, used only while an effect is active. `distort` is skipped on `low`.
Dynamic resolution changes the used viewport of fixed-size targets (no reallocation). `auto` guesses from the GPU name; the watchdog lowers the preset after ~7 s of evidence.
- `PRESETS` in Engine.ts: MSAA, AO taps, bloom levels, pixel cap, sharpening. `engine.dynRes=false; engine.scale=1` pins the resolution.
- `await engine.warmup(cb)` behind the loading screen, after `stadium.ready` and after all effects were added. `userData.warm=false` excludes an object.
- `engine.snapLook()` jumps to the current look, `engine.onRestore(cb)` fires after a restored WebGL context.
- Shadows: one directional map fitted to the pitch (fixed texels, no shimmer), 1536/2048/3072/4096. `meta.casters` boxes let the architecture shade the pitch.
## World (`client/src/world`)
`config.ts` holds all art direction: look, sun, fill, LED gain, turf, team colours, crowd/arena gain, scoreboard gain. `turf.ts` ground + blades + soft shadow mask; `led.ts` adverts; `goals.ts` net; `barrier.ts` chi wall; `crowd.ts`; `extras.ts` floods, screens, flags, signs, water, sky; `arena.ts` baked geometry.
## Rebuilding assets (`tools/world`, needs `bpy`, numpy, OpenCV, Pillow)
`python3 -B tools/world/{grass,materials,led,signs,tifo,crowd}.py client/public/assets/world`; panoramas: `AA=4 node tools/world/pano.mjs harbor out.raw 4096`;
stadiums: `python3 -B tools/world/{dragon,temple,harbor}.py client/public/assets/world <samples>` (temple/harbor read /tmp/<id>.hdr made from the panorama). Bake 24 samples to iterate, 40+ to ship.
Bench: `ST=dragon Q=high VIEWS=eye,wide,feet,menu node tools/shot.mjs --port 5211 --out /tmp/x tools/world/view.mjs`.
## Measured (thousand triangles incl. shadows; bench with ten 4-mesh dolls)
| | low | medium | high | ultra |
|---|---|---|---|---|
| dragon eye / wide / feet | 139 / 191 / 116 | 236 / 207 / 235 | 401 / 222 / 474 | 548 / 223 / 559 |
| temple | 288 / 293 / 257 | 371 / 295 / 362 | 524 / 297 / 589 | 670 / 298 / 673 |
| harbor | 106 / 140 / 100 | 191 / 144 / 207 | 346 / 148 / 435 | 492 / 149 / 520 |

Whole-frame draw calls in that bench: 68-111, most of them dolls, their shadows and post passes. GPU time has not been measured on real hardware.
