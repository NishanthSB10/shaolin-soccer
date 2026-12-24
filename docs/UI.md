# UI and audio

**Files** `client/src/ui/`: `menu.ts` (all screens), `hud.ts`, `data.ts` (labels, match record, `EndData`), `dom.ts`, `style.css`, `hud.css`. `client/src/audio/`: `index.ts` (what plays when), `engine.ts` (mixer). Art and sound builders: `tools/ui/`.

**Look.** One white sheet with a slanted edge on the left; the live stadium and your fighter, in a kung-fu stance, stay clear beside it. Mona Sans only (900, wide, for names). `--chi`, the chosen fighter's colour, is the only accent: the edge stripe and the one main action per screen. Selected = ink black. No glyphs, brush type or dark film over the scene. Sizes are in `rem`, and 1 rem follows the window height, so a layout holds from 720p to 4K and ultrawide. `app.previewChar(c, team, at)` places the fighter in the free space.

**Menu API** `createMenu(root, app)` returns `show(screen, data?)`, `hide()`, `progress(k, label)`, `toast(msg)`, `visible`.
Data: `end` takes `{ setup, state, me, online }`, `pause` `{ online, training }`, `loading` `{ stadium, title }`. Goals and team stats for the end screen are collected by the HUD from events, so `hud.onEvent` must see all of them.
Esc goes back, arrow keys move between controls, `?room=CODE` opens Online with the code filled in.

**HUD.** Writes DOM only on change; radar is a small canvas at 20 Hz. `drawsCursor` and `drawsPrompts` are true. `hud.chat(who, id)` shows a bubble; three of your own within 2.5 s mute chat for 3 s.

**Audio.** `audio.load(onProgress)` (optional to await) decodes the sprites; downloads start by themselves when the page is idle. The crowd is made of voices, never filtered noise. If `audio.update` stops for 0.35 s during a match, the sound ducks (pause).

**Workbenches** (dev server only): `/src/ui/dev.html?s=home|fighter|match|online|wait|lobby|settings|controls|pause|end|loading|hud` and `/src/audio/dev.html?sec=40&script=1` (offline render of the real mixer).
**Card art** comes from the game: `node tools/ui/capture.mjs stadium dragon 27` (temple 48, harbor 4) or `... chars`, copy the stadium frames you like to `stadium-<id>.png`, then `python3 tools/ui/cards.py /tmp/ssui/cap`. Repeat when stadiums or fighters change.
**Download:** one format per browser: 4.6 MB opus in ogg, or 5.2 MB m4a where opus in ogg is not supported. Both are on disk.
**Rebuild:** `python3 tools/ui/ink.py <font.woff>`; `cd tools/ui/audio && python3 crowd.py && python3 sfx.py && python3 music.py && python3 build.py` (needs the libraries in `AUDIO_SRC`; build.py prints loudness, true peak, hiss floor and loop seams).
