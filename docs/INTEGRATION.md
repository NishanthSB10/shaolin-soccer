# Integration notes (GAME)

## Straight into a match (screenshots, tests)
`node tools/shot.mjs --port <yours> --query "auto=1&stadium=temple&char=2&cam=wide&q=medium" script.mjs`, then in the script
`await page.waitForFunction(() => window.__dbg, null, { timeout: 240000 })`.
Query: `auto=1`, `stadium`, `char` 0-5, `team` 0/1, `slot` 0-4 (0 = keeper), `cam` first/wide, `diff` 0-2, `dur` seconds, `q` quality (not saved), `seed`, `train=1` (training mode).

## `window.__dbg` (exists while a match is running)
| | |
|---|---|
| `step(n, dt = 1/60, draw = true)` | freezes the live loop, advances n frames, draws only the last one. `live()` resumes |
| `setInput({ mz: 1, btn: 16, yaw, pitch } or null)` | overrides fields of the local player's input every tick |
| `emit({ t: 'power', who: 1, kind: 'dragon', p, dir })` | sends an artificial event through every system on the next frame (key and tick are filled in) |
| `teleport(id, x, z, y = 0)`, `ball(x, y, z, vx, vy, vz)`, `giveChi(id)`, `setPhase('play')` | change the running sim |
| `look(yaw, pitch)`, `setWide(on, instant = false)`, `cam` | camera |
| `match`, `views`, `fx`, `stadium`, `engine`, `scene`, `session`, `rig`, `input`, `perf`, `frame`, `THREE` | internals |

The state starts with whatever phase the sim starts with: call `setPhase('play')` to skip the intro.

## Frame order
input -> `session.advance` (0..n ticks) -> events, once each: players, vfx, stadium, hud, audio, camera -> `views[i].update` -> camera -> `setFirstPerson` -> `stadium.update` -> `vfx.update` -> `audio.update` -> `hud.update` -> `engine.render`.
`frame`, `frame.state` and `HudInfo` are reused objects: never keep them. `frame.state.players[me].yaw/pitch` is this frame's mouse look, not the last tick's.

## Loading order
stadium.ready + players.load -> players.create -> createVfx, `fx.ready` -> one full update -> `engine.warmup(onProgress)` (else `compileAsync`) -> `fx.warmup?.(camera)` -> three real draws -> kick-off.
The stadium is kept between matches in the same stadium; players and vfx are created and disposed per match (their GPU resources should be cached at module level or freed completely in `dispose()`).

## Settings and HUD
Actions and default keys: `client/src/game/bindings.ts`. Defaults and ranges: `client/src/game/settings.ts`.
`menu.show('pause', { online, training })`, `menu.show('end', { state, setup, me, online })`. The HUD should draw the crosshair at `info.aim` (NDC) and hide it when `info.cinematic`.
Set `hud.drawsCursor` / `hud.drawsPrompts` to true to replace GAME's fallback wide-camera cursor and training panel.

## Cross-area bugs
- **UI** `client/src/ui/hud.css`: in first person the chi ring and stamina bar sit bottom-centre and cover the ball at your feet while dribbling (screenshot any `auto=1` match while running with the ball). In the wide view they already move to the bottom-right: please do the same in first person.
- **VFX** one texture leaks per match in which a power is used (7 matches in a row: 58, 59, 60 ... 64 textures after leaving; geometries and programs are flat). Most likely `client/src/vfx/overlay.ts:50`: the `Frozen` skeleton's bone texture is not disposed in `reset()`. Check with `client/src/game/test/leak.mjs`.
- **LEAD** `tools/land.sh`: `npm run -s typecheck && npm run -s build` does not stop the script when the typecheck fails (`set -e` ignores failures on the left of `&&`), so branches with type errors land. Put the two commands on separate lines.
- **CHARS** `client/src/players/index.ts`: expose `setQuality(q) { setQuality(q); }` on `Players` (new optional `IPlayers.setQuality`). GAME already calls it when auto quality changes during a match; today the player LOD distances stay at the quality the match started with.
