# Putting Dragon Strike online (Render, free plan)

`render.yaml` describes two free services: `dragon-strike` (the game, a static site) and `dragon-strike-server` (online matches, Singapore).

1. Push the repository to GitHub.
2. Open <https://dashboard.render.com>, choose **New → Blueprint**, pick the repository, **Apply**. Wait until both services are green.
3. Open `https://dragon-strike.onrender.com` (or the address Render shows for `dragon-strike`), choose online play and create a room. Friends join with the 4-letter code.

**If online play cannot connect:** the name `dragon-strike-server` was probably taken, so Render gave the server another address. Copy the address from the `dragon-strike-server` page (without `https://`), set it as `VITE_SERVER_URL` under **dragon-strike → Environment**, then **Manual Deploy → Clear build cache & deploy**. It is built into the game, so it needs that rebuild.

Good to know
- The free server sleeps after 15 minutes without players. The first person online then waits up to a minute; the game shows "Waking up the match server…". Offline play never needs it.
- Rooms live in memory: a deploy or restart ends running matches.
- Check the server: `https://<server address>/healthz` answers `ok`.

Local: `npm run dev:server` in one terminal, `npm run dev` in another.
