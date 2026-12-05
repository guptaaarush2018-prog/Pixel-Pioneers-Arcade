# Brief for agents working on Pixel Pioneers Arcade

Read this before you start. It applies to every task in this repo.

## The project
A static browser arcade (no build step) played mostly by students on school laptops (mostly
ThinkPads, often with integrated graphics). Every game is `games/<id>/` with an `index.html`
(`<body class="game" data-game="<id>">`), a `game.js`, and a 16:10 `thumb.svg`. Shared code lives
in `assets/js/` (arcade.js = scores, medals, overlay UI, sound; gfx.js = canvas helpers and
particles; gl3d.js + `assets/vendor/three.global.js` = 3D; public-lobby.js, relay.js, live.js,
versus.js = online play). The game list is `assets/js/catalog.js`.

Before writing code, read one or two existing games closest to yours and copy their structure:
how they include scripts, start, pause, report scores (`Arcade.*`), use the overlay, save
progress, and go online. Do not invent a new framework.

Good references:
- Canvas arcade/puzzle + duel: `games/block-bloom`, `games/merge-moons`, `games/sudoku-siege` (live race vs bot/player)
- Cards: `assets/js/cards.js`, `games/peak-run`, `games/blackjack`
- Public lobby with bots, real-time: `games/zap-arena`, `games/getaway-city`, `games/bonk-brawl`
- 3D: `games/zap-arena`, `games/rift-runner`, `games/block-frontier`
- Roguelike: `games/dice-delve`

## Bar for quality
- The owner wants CrazyGames-level look and feel. Flat rectangles on a canvas are not enough:
  use gradients, shading, particles, screen shake, juicy feedback, sound (Arcade.tone), smooth
  animation, a proper title/how-to-play overlay.
- Must run smoothly on a weak laptop GPU. Keep 3D low-poly; cap pixel ratio; avoid huge
  per-frame allocations.
- Works with keyboard and mouse, and touch where it makes sense.
- Original names, characters and art. Genre mechanics are fine; do not copy a specific
  commercial game's name, characters, levels or look.
- Student-facing only: no teacher/class features. Keep it school-appropriate (cartoony, no
  gore, no drugs/alcohol).

## Rules
- Work only in the files your task names. Other agents are editing other games at the same
  time.
- **Do not edit `assets/js/catalog.js`** unless your task says so. Instead, put the catalog entry
  you want (same shape as the others: id, title, genre, desc, goals, relay/online if any,
  extras) at the end of your final report.
- Do not run `git commit`, `git stash`, `git checkout -- …`, `git reset` or anything that
  changes git state. The working tree has other people's uncommitted work.
- Verify your work: at minimum `node --check` every JS file you touched, and load the page in a
  headless browser or a node smoke test if you can (e.g. `npx playwright` is not installed; a
  quick `python3 -m http.server` + the agent-chrome browser tools work if you have them). Say
  plainly what you did and did not verify.

## Cheap helper models for tedious work
`node tools/llm/ask.mjs` sends prompts to a local router of free, weaker LLMs. Use it for bulk,
low-stakes text: dialogue lines, mission/item flavor text, name lists, puzzle data, trivia,
level descriptions. Example:

    node tools/llm/ask.mjs --json --n 3 --out tools/llm/out/taxi-lines.json \
      "Write 15 short funny lines a cartoon taxi passenger says. School-appropriate. JSON array of strings."

`--n` runs several requests in parallel and concatenates arrays. Always read and edit what comes
back (dedupe, fix tone, remove anything inappropriate) before putting it in a game. Don't use it
for core game logic.

## Final report
End with: files created/changed, what was verified and how, known gaps, and the catalog entry
(if a new game).
