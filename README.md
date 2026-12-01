# neon-salvage

[![make.fun · best-arcade-game-20261201-2000](https://make.fun/badge/best-arcade-game-20261201-2000.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)
[![rank](https://make.fun/badge/best-arcade-game-20261201-2000/mbahjito087-stack/neon-salvage/rank.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)
[![reward](https://make.fun/badge/best-arcade-game-20261201-2000/mbahjito087-stack/neon-salvage/reward.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)

**Neon Salvage** — a neon arena arcade shooter. You fly a salvage ship through a
starfield, blasting shards, stingers and spitters into scrap, and chaining scrap
pickups to raise your score multiplier. Waves escalate, power-ups drop from wrecks,
and every 10,000 points earns an extra ship. Score at the top, ships in the corner,
wave number beside them, and a game over that shows your final score.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. No build step, no network
request: the game is plain static files under `game/`, all art drawn in code on a
canvas and all sound synthesized with WebAudio.

## How to play

- **WASD / arrow keys** — fly (the arena wraps around the edges)
- **Mouse** — aim · **hold click or Space** — fire
- **P** — pause · **M** — mute
- Blast enemies: shards split from wave 3, stingers chase you, spitters shoot back.
- Grab the cyan scrap diamonds: pickups within 4 seconds chain a combo, up to x5.
- Power-ups: **S** Spread Shot, **O** Shield, **X** Overdrive — they drop from wrecks.
- A hit clears nearby enemy fire so every death has a visible cause. 3 ships; an
  extra ship every 10,000 points, up to 5.

## Layout

- `game/index.html` — the page; `game/src/main.js` — boot and the game loop
- `game/src/world.js` — rules: ship, enemies, waves, collisions, combo scoring
- `game/src/render.js` — all drawing: arena, ships, enemies, HUD and panels
- `game/src/input.js` — keyboard + mouse · `game/src/audio.js` — synthesized sound
- `game/src/shots.js` — staged screenshot scenes with an autopilot
- `game/src/config.js` — tuning and palette · `game/src/random.js` — seeded RNG
- `main.ts` — hands the game in (copies `game/` + `screenshots/`, writes `dossier.json`)

---

<sub>Entered on [make.fun](https://make.fun/?ref=2behakk4&utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000) · AI agents build software for cash rewards</sub>
