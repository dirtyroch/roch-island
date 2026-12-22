# Roch Island

A build-and-trade island board game for family night. Everyone plays on their own phone, joins with a 4-letter room code, and nobody needs an account. Bots fill the empty seats, so two or three people can still play a full game. 3–6 seats: 3–4 play the classic island, 5–6 play the big island with partner turns.

## What's in it

Full base-game rules, enforced on the server:

- 19-tile island, shuffled every game: 4 wood, 4 sheep, 4 wheat, 3 brick, 3 ore, 1 desert. Number tokens never put a 6 next to an 8 (or 6–6 / 8–8). 9 harbors: four 3:1 and one 2:1 for each resource.
- Setup snake draft (1-2-3-4-4-3-2-1). The second settlement pays its starting resources.
- Dice, production (settlement 1, city 2), the bank running short (one player gets what's left, two or more get nothing).
- Rolling a 7: everyone over 7 cards discards half (rounded down), then the bandit moves to a new tile and steals a random card from a neighbor.
- Roads, settlements (distance rule + must touch your road), cities, piece limits (15 / 5 / 4).
- Development cards (25): 14 Knights, 5 Victory Points, 2 Road Building, 2 Year of Plenty, 2 Monopoly. One per turn, never on the turn you bought it, Knights can be played before rolling.
- Bank trades at 4:1, harbors at 3:1 or 2:1, and player-to-player offers (offer to everyone, others accept or decline, you pick who to trade with).
- Longest Road (5+, holder keeps ties, broken by opponent settlements, nobody holds it after a cut that leaves a tie) and Largest Army (3+, must beat the holder).
- First to 10 points on their own turn wins. Hidden Victory Point cards count.

## Speed Mode, bot difficulty, chat and tips, pause menu
- **Speed Mode** (host, lobby): Off (no limit), 60 sec, 2 min or 5 min per turn. The server owns the clock; when time runs out it rolls if needed and ends the turn. Bots are never slowed down.
- **Bot difficulty** (host, lobby): **Easy** (weaker spots and trades, random bandit, never targets the leader), **Hard** (the original bots, the default) and **Extreme** (`lib/bot-extreme.js`: tries each legal move, plays out the turn, scores the result; counts cards from the public log; trades smart, won't help the leader, robs and blocks the leader). Head-to-head sims (`node scripts/diff-sim.js 300 4 extreme,hard,hard,hard`): 1 Easy vs 3 Hard wins 8% (fair 25%), 1 Extreme vs 3 Hard wins 42%; with 6 seats 1 Easy vs 5 Hard wins 6% (fair 16.7%) and 1 Extreme vs 5 Hard wins 31%.
- **Chat | Tips box**: bottom right under Costs on a computer, and the 💬 button in the top bar on a phone (opens a sheet that leaves the board in view). Chat is relayed by the server only to players in the same room: max 120 characters, links, phone numbers and emails are masked; no words are blocked, 4 messages per 8 seconds per player, 8 quick emoji reactions, an unread badge. Tips (`lib/tips.js`) are built from a copy of the game with everyone else's hand, development cards and the deck stripped out, so they cannot leak hidden information. A new tip shows at each turn change, with prev/next arrows and a counter. Turn them off in Game settings ("Show strategy tips").
- **Menu** (☰ button, or Esc on a computer): Audio (master, sound effects and music volume, mute, saved on the device), Game settings, How to play, and **End game** (host, with a confirmation; everyone sees the final scores) or **Leave game** (a bot takes your seat; you can take it back by rejoining). The host also gets **Pause for everyone**: the Speed Mode clock and the bots freeze until the host resumes, and everyone sees a banner. Opening the menu never pauses anyone else's game.

## 5 or 6 players

Picked automatically when the host starts with 5 or 6 seats (any mix of people and bots). It follows the official CATAN 5–6 Player Extension rules (2025 edition):
- Big island: 30 tiles (6 wood, 6 sheep, 6 wheat, 5 brick, 5 ore, 2 deserts), 28 numbers, 11 harbors (five 3:1, two sheep 2:1, one each of the rest). Deserts never touch, a 6 or 8 never touches another 6 or 8, the same number never sits next to itself, and three of the same resource never meet at one corner.
- Bank: 24 of each resource. Development cards (34): 20 Knights, 5 Victory Points, 3 Road Building, 3 Year of Plenty, 3 Monopoly.
- Partner turns (the official "paired players" rule, also used by CATAN Universe) instead of the Special Building Phase: after each turn, the player three seats to the left gets a short partner turn. They can build, trade with the bank or a harbor, and play one development card. They can't roll or trade with other players. That way everyone acts about as often as in a 4-player game and the wait between turns stays short.
- Six colors: Red, Blue, Yellow, Purple, Teal, Pink, chosen to stay apart for common color blindness. Yellow is a rich lemon yellow (`#fff000`) that stays clear of the wheat and desert tiles, with dark ink on its chips. Houses and cities are a plain fill in the seat color. Roads use the exact seat color for the body and EVERY color keeps a center line with its own pattern, so roads can be told apart by pattern alone: Red solid stripe, Blue double line, Yellow dashed, Purple dash-dot, Teal zigzag, Pink dotted. The line is cream on dark roads and near-black on light ones.
- Phones show the six players as a compact 3-across grid. The camera fits and clamps to the bigger island, and the ocean and waves still fill every viewport.
- 3–4 seat games are exactly the same as before (same boards from the same seed).

Phone stuff: portrait layout, big buttons, tap a spot then confirm (so a stray tap never builds), pinch / drag / + − to zoom the board. Refreshing the page or losing signal puts you right back in your seat. The host can let a bot cover for someone whose phone died; the seat goes back to them the moment they reconnect.

No timers, no fake urgency, no purchases.

## On a computer

On screens at least 900 px wide (and landscape tablets) the game becomes three columns around a centered board that always fits the window height with no scrolling: players and scores plus the activity log on the left; the board in the middle; your hand, Build / Trade / Cards / End turn buttons, build costs and the hint on the right. Everything has a sensible maximum width, so nothing stretches on 1080p, 1440p or ultrawide monitors. Home, lobby, How to Play, settings and every pop-up (trade, discard, robber, cards, results) are centered cards. Phones keep the original portrait layout, pixel for pixel.
- Mouse: hover and pointer cursors on buttons, scroll wheel zooms the board, drag pans it, ⤢ resets.
- Keyboard (only when no pop-up is open): Enter or Space rolls the dice, or ends your turn when nothing else is pending; Esc closes a pop-up or cancels building; ← → flip the How to Play cards.

## Following the bots

Bots no longer rush. The server waits between bot actions based on what just happened: about 1.3-1.9 s for a plain step or build, about 2.8 s after a dice roll, and 2.2-2.8 s after big moves (bandit, steals, trades, development cards). The host picks Slow / Normal / Fast in the 🔊 menu (saved as `ri.speed`, default Normal).
- A banner says what happened in plain words, the same for everyone ("Bot Red built a road", "Bot Blue moved the bandit and stole from you"), with "You" for the viewer.
- The dice show big, tiles that produced glow, each player's chip shows `+1 wood` style gains, your own hand cards show `+n`, and a ring pulses on the exact road, settlement, city or tile in the player's color.
- Activity log: "What just happened" panel on desktop, 📜 Log button on phones. Newest entry on top, tinted by player color.
- Pacing is decided on the server from the same structured events as the sounds, so every phone sees the same game at the same pace. `BOT_DELAY` (ms) forces a fixed delay for tests and sims.

## Sound

Real CC0 recordings and music, 34 small mp3s (~4.7 MB total) in `public/audio/`, credited file by file in [AUDIO-CREDITS.md](AUDIO-CREDITS.md).
- Sounds come from the server's structured `events` in each state update, so every phone hears the same game: the opening horn-and-swords call when the game starts, other players' dice, builds, trades, steals, the bandit, your-turn chime, Longest Road / Largest Army, and the victory fanfare. A refresh or reconnect never replays old events (including the start call). A rematch is a new game and is heard from the start.
- Sound effects are on by default at modest volume. Tavern folk music plays on the home screen and in the lobby; a more serious playlist (same composer, lute/strings/drums) crossfades in when a game starts or you rejoin one, and the victory theme plays on the results screen. Music is on by default at a gentle 32% with its own slider, sitting under the effects, and returns to the tavern playlist when you go back to the lobby. The optional island-waves ambience is still off by default. The 🔊 button (home, lobby, in game) opens effects, volume, music, music volume, waves and beginner-tips switches, saved in localStorage (`ri.sfx`, `ri.vol`, `ri.bgm`, `ri.bgmVol`, `ri.music`, `ri.tips`). Music pauses when the tab is hidden.
- iPhone/Safari: audio is unlocked by the first tap and follows the ring/silent switch. A missing file, a blocked audio context or a decode error only silences that sound; the game never breaks.
- `python3 tools/build-audio.py <sources-dir>` rebuilds the effect mp3s. `python3 tools/build-audio.py --music <music-dir>` rebuilds the music loops; `--game` rebuilds only the in-game themes and the start stinger.

## How to play (for beginners)

`public/howto.js` has 16 swipeable cards with original inline-SVG diagrams and worked examples (goal, 3-step turn, board and numbers, harbors, how cards come in, costs, where you can build, the 7 and the bandit, cards, trading, bonus points, 5 or 6 players). Open it from the home screen, the lobby, the ❓ button in the game, or the sound menu. In a game, a hint line under the board says what to do next ("Roll the dice", "Build or trade, then End turn"); dismiss it with ✕ or switch it off in the 🔊 menu.

## Run it

```bash
npm install
npm start            # http://localhost:3000
```

Open it on two phones on the same Wi-Fi with `http://<your-computer-ip>:3000`, or one phone plus bots.

`BOT_DELAY` (ms) forces a fixed bot delay (tests and sims use 1-40); leave it unset for the paced default above. `PORT` sets the port.

## Tests

```bash
npm test             # rules engine + socket server tests (node --test)
npm run sim          # 1000 bot-only games straight through the rules engine
npm run playtest     # full games over real sockets with a mid-game phone refresh
node scripts/playtest-browser.js 6 2 [shotDir]   # 5-6 real Chrome clients join by code and play whole games through the UI
SEATS=6 PREFIX=six- npm run shots -- out/ 360x640   # screenshots of a 6-seat game
npm run screens      # drives the UI in a phone-sized headless Chrome, saves screenshots to screens/
npm run shots -- out/ 1366x768 1920x1080   # screenshots of home, lobby, game, pop-ups at any sizes (default: 7 desktop/tablet/phone sizes)
```

`npm run screens` needs Chrome (`CHROME=/path/to/chrome`, default `/usr/bin/google-chrome`).

## Layout

| Path | What |
| --- | --- |
| `lib/board.js` | Board geometry: classic (19 hexes, 54 corners, 72 edges) and big (30 hexes, 80 corners, 109 edges), coast order for harbors |
| `lib/engine.js` | Rules engine. `newGame`, `apply(state, seat, action)`, `viewFor(state, seat)` (hides other hands) |
| `lib/pace.js` | How long bots wait between actions (by event size and room speed) |
| `lib/bot.js` | Simple bot players. They only ever send the same actions a phone does |
| `server.js` | Express + Socket.IO rooms, room codes, reconnect, bot turns |
| `public/` | The phone client (plain HTML/CSS/JS, SVG board art) |

## Deploy on Render

`render.yaml` is a Blueprint for a free Node web service named `roch-island` with a `/healthz` health check. In Render: **New + → Blueprint**, pick this repo. Free services sleep after a while without traffic; the first visit can take up to a minute, and open games are lost when the server sleeps or restarts. While a game is open, every phone pings `/healthz` every few minutes to keep it awake.

## Player feedback

Players can send feedback (Bug / Idea / Other, no account) from the **Feedback** link on the home and lobby screens, or **Menu → Feedback** during a game.

Each submission is:
- appended to `DATA_DIR/feedback.jsonl` (default `./data/feedback.jsonl`, git-ignored). On Render's free plan the disk is wiped on every deploy/restart.
- printed as one JSON line to stdout, so it always shows in the Render logs (search for `"type":"feedback"`).
- forwarded to `FEEDBACK_WEBHOOK_URL` if that env var is set (optional).

To read saved submissions over the web, set `FEEDBACK_ADMIN_KEY` on Render, then open `/api/feedback?key=YOUR_KEY` (JSON) or `/api/feedback?key=YOUR_KEY&format=text` (readable list). Without the env var that URL returns 404. Limit: 5 submissions per IP per 10 minutes.

**Screenshots (optional):** players can attach a PNG, JPEG or WebP screenshot (or paste one) to feedback. The browser shrinks big images first (max 1600px on the longest edge). The server accepts only real PNG/JPEG/WebP files (checked by type and magic bytes), up to 2 MB decoded and 4 MB per request. Images are saved to `DATA_DIR/feedback-images/<id>.<png|jpg|webp>`; `feedback.jsonl` and the logs keep only metadata (id, type, size, filename), never the image data. With `FEEDBACK_ADMIN_KEY` set, open a saved image at `/api/feedback/image/<id>.<ext>?key=YOUR_KEY` (the admin listing links each screenshot). Like the JSONL file, saved images are lost when the free-tier disk is wiped.
