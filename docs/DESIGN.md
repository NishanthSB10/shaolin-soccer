# Dragon Strike — design & build contract

A PC-only browser football game: 5-a-side, first person first (V switches to a wide broadcast camera), realistic look,
real football that builds into over-the-top kung-fu moments. Online co-op/versus: any mix of 1–10 humans, bots fill every
other slot (e.g. 2 humans + bots vs 1 human + bots). Everything is ORIGINAL: genre-inspired by kung-fu football comedies,
but no film names, characters, plot, dialogue, logos, likenesses, real clubs, stadiums or sponsors.

## Hard requirements from the user
1. **Buttery smooth controls and animation, high fps.** Outranks every visual flourish.
2. As close to AAA visuals as a browser allows: realistic humans, grass, stadium, lighting, spectacular powers.
3. Really fun: responsive, readable, juicy, funny kung-fu moments. PC only (mouse+keyboard, gamepad welcome; no touch UI).

### Frame budget (a mid-range gaming PC, 1080p, `high`: 60 fps minimum, 120+ target; integrated GPU: 60 on `low`)
- JS per frame <= 4 ms total. Sim step <= 0.15 ms. ZERO per-frame allocations in hot paths (reuse vectors/arrays): GC hitches are bugs.
- Whole frame at `high`: <= 250 draw calls, <= 1.5 M triangles incl. shadows. Shares: stadium 90 calls / 600k; players 60 calls / 500k;
  VFX 40 calls; rest shadows + post. No shader compilation during play: warm up everything on the loading screen
  (`renderer.compileAsync`, dummy draws of every effect).
- Dynamic resolution + auto quality (RENDER) keep the target frame rate.
- Rendering interpolates between 60 Hz sim ticks: motion must be smooth at 144/240 Hz. Mouse look is applied to the camera the SAME
  frame, never smoothed or tick-bound.
- Total download <= 40 MB (<= 18 MB before the menu is usable); KTX2/webp/meshopt welcome. Decoders bundled, never from a CDN.

## Coordinates
Metres, Y up. Pitch X −34..34, Z −22..22. Home attacks +X. yaw: forward = (sin yaw, 0, cos yaw); right = (−cos yaw, 0, sin yaw).

## Game design
- 5v5, keeper is slot 0. Default 4-min match; draw -> golden goal. Kickoff at centre after goals (goal celebration + slow-mo replay-ish moment <= 6 s).
- No outs: an invisible chi barrier surrounds the pitch (WALL_H 9 m), ball rebounds with a ripple; players can wall-run it. Balls
  above bounce back in. No offside, no fouls: slides are legal, but whiffs leave you on the floor.
- **Real football base:** dribble close control (the ball is a physical object nudged by touches, not glued), sprint pushes it further ahead and
  is easier to steal, first-touch traps, ground passes with lead + assist towards the team-mate nearest the crosshair, lobs, crosses, charged shots
  with Magnus curl, volleys / headers / bicycle kicks chosen from the ball's position, keepers who dive and parry.
- **Chi** fills from good play (passes completed, steals, dodges, shots on target, saves, slow trickle). Full = hold POWER: ~0.5 s cinematic
  wind-up (brief slow-mo that is part of the sim, so it is identical online), then release. Counterplay: tackle during the wind-up, wall of bodies, Iron Stance,
  Mountain Palm, two powers colliding = **clash** shockwave. A power shot scores maybe 55 %, is never unstoppable.
- Movement kung-fu always available: double-jump wind step (small chi), wall-run, slide, spin dodge, air volleys. Falls and knockbacks are exaggerated and funny.
- Characters and powers: `shared/src/chars.ts`. Input flags and states: `shared/src/types.ts` (READ IT FIRST).
- First-person feel: you see your body, legs and kicks; the ball has a subtle ground marker / off-screen arrow; FOV widens with speed; a light auto-aim on passes only.
- Three views: **third person** (default, behind your player, turns by itself to keep the ball or the goal in view), **first person**, **wide**. V cycles.
- Third person and wide need no mouse (`client/src/game/Steer.ts`): you face the way you run, shots go at the goal and the direction key picks the corner, passes go to the team-mate in that direction,
  running roughly at the ball runs onto it. The mouse only turns the third-person camera, or moves the aim while charging. Classic has J pass, K shoot, L tackle as second keys.
- Bots give a person room on Easy and Normal (`mercy` in `sim/bots.ts`); Hard does not.
- Controls come as **Simple** (default, `client/src/game/SimpleKeys.ts`) and **Classic** (the keys below). Simple only translates buttons on the client, so both can meet in one match.
  Simple: arrows run; D or left click = shoot / tackle; S or right click = pass, hold to lob / switch player; A = dodge / slide; W = power when there is chi, else jump. Sprint, view, aim and jumping for headers
  happen by themselves, in all three views; the mouse does not move the view. A strip on the screen says what each key does now (`meaning()`; `showKeys`). Key overrides: `settings.easyKeys`, Classic: `settings.keys`.
- Default keys: WASD, mouse look, LMB shoot (hold), RMB pass / call for it, MMB or Z lob, Q switch player (tap best, hold to choose), Space jump, Shift sprint, E tackle/slide, C skill dodge, F power, V camera, Tab scoreboard,
  1–4 quick chat, Esc pause. In wide camera: movement is screen-relative, aim = mouse cursor ground point or movement direction.

## Architecture
`shared/` = deterministic `Match` sim (60 Hz, plain-data state, seeded RNG inside the state), bots, protocol. The SAME class runs offline in the browser and on the server.
Online = server authoritative (Render FREE plan: 0.1 CPU, 512 MB; must hold 3+ rooms), client predicts by running Match locally with its own inputs, others' last held inputs, and
rolls back to snapshots (~30 Hz), smoothing visual error. Events have stable keys; dedupe predicted vs server ones. Bots think only on the authority.
`client/` modules talk ONLY through `client/src/contracts.ts` and shared types. Working placeholders exist for everything: the game runs today; replace yours.

## Ownership (edit only your files; you may add files in your folders)
| Role | Files |
|---|---|
| SIM | `shared/src/sim/match.ts` + new files in `shared/src/sim/` (not bots), `shared/test/` |
| AI+NET | `shared/src/sim/bots*.ts`, `shared/src/protocol.ts`, `server/**`, `client/src/net/**`, `render.yaml`, `docs/DEPLOY.md` |
| RENDER+STADIUM | `client/src/render/**`, `client/src/world/**`, `client/public/assets/world/**`, `tools/world/**` |
| CHARS | `client/src/players/**`, `client/public/assets/players/**`, `tools/players/**` |
| VFX | `client/src/vfx/**`, `client/public/assets/vfx/**` |
| GAME | `client/src/game/**`, `client/src/main.ts`, `client/index.html` |
| UI+AUDIO | `client/src/ui/**`, `client/src/audio/**`, `client/public/assets/{ui,audio}/**` |
| LEAD | everything else: `docs/DESIGN.md`, `shared/src/{types,constants,chars,index}.ts`, `client/src/contracts.ts`, root config, tools/{shot.mjs,land.sh} |
Need a contract change? Additive optional fields: make the edit yourself in a tiny separate commit, land it at once and mention it in your report. Anything breaking: message the lead.
New npm dependencies: only if really needed; run `npm i -w client <pkg>` in /home/claude/shaolin-soccer (node_modules is shared), copy the package.json/lock change into your branch.

## Workflow
- Work in your own git worktree `/home/claude/ss-wt/<role>` (branch `<role>`; already created, node_modules linked). Commit often. Land with `tools/land.sh` early and often
  (first landing as soon as something useful works), and rebase to pick up the others' work. NEVER push to GitHub, never touch other worktrees or git config.
- Screenshots/tests: `node tools/shot.mjs --port <yours> --out /tmp/ss-<role> script.mjs`. The machine has 2 CPU cores and no GPU: software WebGL, slow with heavy shaders
  (seconds per frame is normal at high quality). Use `__dbg.step(n)` (GAME must keep this hook working), few frames, small sizes (960x540) until final looks. LOOK at your images with Read and iterate
  critically: lighting, scale, clipping, faces, hands, tiling, readability. fps cannot be measured here; measure draw calls, triangles, JS ms and reason about GPU cost.
- Heavy batch jobs (Blender, baking) under `nice -n 10`. Kill only processes you started, by pid.
- Reachable: npm, PyPI, github.com / raw.githubusercontent.com. Not reachable: polyhaven, ambientcg, sketchfab, CDNs; do not try to bypass. Only use assets whose licence
  allows redistribution in a public web game (CC0, MIT, CC-BY, CMU mocap terms); record every one in `client/public/assets/<yours>/CREDITS.md`. Nothing from games, films or brands.
- `/home/claude/ss-src/` holds: `mh/` (MakeHuman, CC0 base mesh/targets/rig), `cmu/` (CMU mocap BVH git repo, not checked out: `git show HEAD:data/010/10_01.bvh > x`, index in cmu-mocap-index-text.txt). `import bpy` works in python3 (Blender 5.3).
- Do not spawn further agents.
