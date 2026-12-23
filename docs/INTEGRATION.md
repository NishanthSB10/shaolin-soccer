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
- **NET** `client/src/net/NetMatch.ts:75` `advance` ignores the paced `dt` and derives `x` (tick + alpha) from `performance.now()` at call time. That moment jitters by 0.5-2 ms with event handling, which is 7-30 % speed wobble per frame at 144 Hz (offline, the paced dt gives 0.1-0.4 %).
  Suggested: keep `clock += dt * 1000` from the given dt, pull it towards `performance.now()` by about 2 % per frame, jump only if it is off by more than 50 ms, and use `clock` for `wall`.
