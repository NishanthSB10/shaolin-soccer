# Matches and networking (for GAME and UI)

One code path for offline and online: `IMatchSession` in `client/src/contracts.ts`.

```ts
import { LocalMatch, NetClient } from '../net';

// offline
const session: IMatchSession = new LocalMatch(setup, me);           // bots think for every slot with bot: true
// online
const net = new NetClient();                                        // implements INet
net.onMatch(session => enterMatch(session));                        // started, or joined one in progress
net.onMatchEnd(() => backToLobby());

// every rendered frame, the same for both
const events = session.advance(dt, (input, tick) => {               // called 0..n times: once per 60 Hz tick
  input.mx = ..; input.mz = ..; input.yaw = ..; input.pitch = ..; input.btn = ..; input.curl = ..;
});
frame.state = session.view; frame.me = session.me;
for (const e of events) { hud.onEvent(e, frame); vfx.onEvent(e, frame, views); ... }
```

Rules
- Draw `session.view` only. It is interpolated between ticks (`alpha`) and already contains network smoothing. It is one reused object: do not keep or change it.
- Apply mouse look to the camera from your own yaw/pitch the same frame. `view.players[me].yaw` lags by up to a tick.
- Events come back exactly once each; never dedupe or predict them yourself. Goals, whistles, phases, saves and clashes arrive only when the server confirms them.
- A tap shorter than a tick must still be reported: OR the button into the next sampled input.
- `session.paused` works offline only. `session.setup.slots[i]` (name, bot) changes when people join or leave.
- Training: `new LocalMatch(setup, me, { beforeTick: s => { s.players[me].chi = 100; s.clock = s.duration; } })`.

## NetClient (implements `INet`)
| Call | Does |
|---|---|
| `new NetClient()` | server from `VITE_SERVER_URL`, else `ws://<page host>:8787` |
| `wake()` | wakes the sleeping free server; `status` is `waking` and `statusText` says so. `create`/`join` do it themselves; call it when the online menu opens to save time |
| `create(name)`, `join(code, name)` | resolve once `lobby` is set. On failure they reject and `onError` gets the text |
| `lastRoom` | room code this tab was in: after a reload offer `join(net.lastRoom!, name)`, it returns to the same seat for 60 s |
| `send({ t: 'pick', team, slot, char, name, ready })` | any subset. Team and slot are locked during a match |
| `send({ t: 'opts', stadium, duration, difficulty })`, `start`, `again`, `stop` | host only (`isHost`). `again` = rematch from the end screen, `stop` = everyone back to the lobby. `start` while a match runs takes anybody back into it |
| `chat(id)` / `onChat((id, who) => ..)` | quick chat 0–7; `who` = player id. Three in 2.5 s mutes for 3 s |
| `leave()` | leaves room and match |

`status`: `off` → `waking` → `connecting` → `lobby` ⇄ `match`; `lost` = the socket died and we are getting back in (up to 60 s, the match stays loaded: show `statusText`).

Match flow
1. `onMatch(session)`: build the scene, then start calling `session.advance()`. The first call tells the server you are ready; it waits for everyone (max 20 s). Until then `view` stands still.
2. A rematch calls `onMatch` again with a new session: dispose the old scene. After a reconnect the *same* session simply continues.
3. When `view.phase` is `end`, show the result; after 20 s, or when the host says `stop`, `onMatchEnd` fires and the lobby is back.
4. `session.stats.stalled`: show a small connection icon. A hidden tab is played by a bot after 5 s and handed back when it returns.

## Switching players
`session.switchTo(id)` takes over a bot of your own team, never a person, an opponent or while the host has it off (`opts.switching`). `me` changes at once; `players[].bot` follows from the
next tick. Online the client asks for a tick (`{t:'switch',id,tick,n}`), the server swaps exactly there and answers `{t:'you',id,n}`; when two friends want one bot the first wins and the other
is put back. A member's `body` can differ from the seat (`slot`); rejoining returns to the body, a newcomer whose seat is taken gets a free bot. Names travel with people, chi stays with bodies.

## How it works
- Server: 60 Hz `Match` + `BotBrain`, woken 30 times a second (2 ticks, 1 binary snapshot of ~0.5 KB).
- Client: simulates ahead by about one round trip with its own inputs; everyone else keeps their last known input. Inputs carry the tick they are meant for. The server reports how early they arrive and the client's clock runs up to 6 % faster or slower to keep them just in time.
- Each snapshot replaces the past and the ticks since are simulated again. What changed on screen fades out over ~0.1 s (`off*` in `NetMatch`). Goals, phases, saves, whistles and clashes wait for the server.
- Sim changes: every field of `MatchState` must be listed in `protocol.ts`. Unknown fields still travel, as bulky JSON; `npm test` fails until they are added.
- `npx tsx --tsconfig server/tsconfig.json --test server/test/online.test.ts` plays 2 vs 1 + bots over simulated bad networks and prints prediction errors.
