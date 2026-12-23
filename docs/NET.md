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
