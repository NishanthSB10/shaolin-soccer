# Simulation notes (SIM)

`Match` (`shared/src/sim/match.ts`) = deterministic 60 Hz step. Everything mutable is in `MatchState`; module scratch never carries state. `copyState(dst, src)` copies
without allocating, `cloneState`/`snapshot` allocate, `emptyState()` makes a buffer. Files: `ball` flight, posts, net, solvers · `movement` · `possession` dribble, trap, bodies, `stepBall` ·
`actions` buttons, strikes, tackles, hits · `aim` look point, `passTarget` · `keeper` · `powers` · `rules` · `acts` timings · `util`.

**Time.** `state.slow` scales dt inside the step. `actT`, timers and clock are sim seconds; `phaseT` and `slowT` are real seconds. `isLive(s)` = phase `play` or `golden`. A shot in flight at 0:00 still counts.

## ACT table (`ACT[act]`: dur / contact / cancel, seconds)
| act | dur | contact | cancel | | act | dur | contact | cancel |
|---|---|---|---|---|---|---|---|---|
| kick | .50 | .10 | .26 | | tackle | .46 | .05–.27 window | .36 |
| pass | .38 | .07 | .18 | | slide | .98 | .03–.56 window | .86 |
| lob | .44 | .09 | .24 | | skill | .44 | immune .36 | .34 |
| volley | .55 | .12 | .32 | | dive | 1.05 | .03–.70 window | .95 |
| header | .50 | .12 | .28 | | catch | .28 then `hold` (max 4 s) | | |
| bicycle | .95 | .20 | .80 | | throw | .50 | .16 | .34 |
| trap | .22 | 0 | 0 | | land .20, stagger .30–.50 (see `stun`), getup .50, windstep .45 | | | |

`knockdown` lasts while airborne plus .62 s on the ground, then `getup` (1 s of immunity). `jump` → `fall` when descending. `charge` can be airborne or running (`p.charge` 0..1).

`actVar`: strikes 0 right / 1 left foot · trap 0 foot, 1 chest or thigh · skill −1 left, 0 spin, +1 right · dive −1..1 = side (right +) × body lean (0 upright block, 1 flat), `aimP` 0..1 height ·
wallrun wall on −1 left / +1 right · knockdown +1 hit from behind, −1 falls backwards · jump 1 = off the barrier · power / powerup 0 with the ball, 1 defensive (defence has no `powerup` act, only the event).
`actDir` = committed yaw (strikes, tackles, dive, power; knockdown = flight direction). `gait` 0..2: crossing 1 plants the right foot, wrapping to 0 the left; `step` events match. Dribble touches fall on right-foot plants.

## Powers
Offence costs 100 chi: `powerup` .55 s (holding POWER keeps aiming up to .95 s; the ball hovers, slow .55) then `power`; ball leaves at `POWER[kind].contact`:
dragon .14, cyclone .45 (leap 2.5 m), comet .62 (leap 6.4 m), quake .34 (stomp shock at .16), vortex .24, palm .16. A hit during the wind-up spoils it (30 chi kept).
Flight: constant speed `ball.powV`, constant-acceleration guidance onto `ball.aim`; ends on wall, post, clash, save or after enough bodies (`SHOT[kind].bodies`), each body also knocks the aim off.
Defence costs 60, instant: dash .42 s · leap ≤ 1 s · iron stance 1.5 s · tide pull .95 s · slam lands ≈ .45 s · palm wall 3.9 × 3.2 m, 1.1 m ahead, .05–1.0 s (`PALM`).

## Events
`key` = `tick:type:who` and is unique per tick. `kick` = contact frame of a normal strike or throw; power shots emit only `power` (release, `dir` = initial direction). Defensive powers emit `powerup` + `power` at once
(`players[who].actVar === 1`). `dodge` = start of a skill move. `tackle.hit` −1 = missed. `steal` also covers interceptions of passes. `save` = keeper stopped a real shot (`caught`), `clash` = power stopped by a body power or by gloves.
`bounce` on `player` may be a chest, iron stance or palm; on `wall` may also be a knocked-out player. `shock` = quake stomp, star slam. `goal.who` = scorer (own: the unlucky one). `ball.shotT > 0` = an on-target shot is live, `passTo` = intended receiver.

## Switching
`sim/switching.ts`, pure functions on the state: `bestSwitch` (defence: soonest to stop the ball, goal side; attack: carrier, then where you look), `lookSwitch`, `AutoSwitcher` (`off`, `assist` = follow own
passes, `full` = also the best placed). The key, the hold-to-choose marker and "never while busy" live in `client/src/game/Switcher.ts`; the camera glide is `CameraRig.handover`.

## Tunables
`MOVE`, `DRIBBLE`, `KICK`, `KEEPER`, `SHOT`, `PALM`, `POWER_COST`, `TUNE_BALL`, `FLOW`; chi rewards are the `giveChi` calls.
`npx tsx --test shared/test/*.test.ts` tests; `npx tsx shared/test/analyse.ts [matches] [seconds] [difficulty] [first seed]` plays bot matches and prints shots, saves, possession and power conversion.

## Measured (72 bot matches of 240 s, seeds from 1000)
| difficulty | goals / match | shots (on target) | power shots scored |
|---|---|---|---|
| 0 | 6.6 | 11.9 (6.2) | 96/155 = 62 % |
| 1 | 6.3 | 13.1 (6.4) | 72/135 = 53 % |
| 2 | 3.3 | 15.9 (7.3) | 31/73 = 42 % |

A power counts as scored if its team scores within 3 s. Overall 55 %: dragon 55, cyclone 48, comet 53, quake 57, vortex 64 (Mountain Palm shots do not occur: only keepers play that character by default).
Balance knob: `KEEPER.powerSave`. It depends on the bot keeper, so rerun the analyser after bot changes.
Feel: jog 5.6-6.0 m/s, 95 % of it in 0.2 s; sprint 8.4-9.5 m/s in 0.33-0.37 s; U-turn at sprint 0.37-0.42 s; 90 degree cut 0.17-0.18 s; ball follows a 90 degree look in 0.13 s; sprint dribble distance 1.0-1.4 m.
