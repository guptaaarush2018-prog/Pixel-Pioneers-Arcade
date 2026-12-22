# Known issues

Checked 2026-12-22 against the working tree (22 files uncommitted at the time).

## Console errors

Served the folder and loaded `index.html`, `lobby.html` and ten games (Getaway City, Pocket Racer, Tankfield, Block Frontier, Zap Arena, Apex GP, Ice Clash, Hoop Duel, Pixel Pitch). No console errors, missing files or page errors on any of them. `docs/games.md` has no most-played list, so the ten are the big local games plus Pocket Racer and Tankfield. Oddball is covered in its own section below.

## Oddball

Tested the uncommitted Oddball work on 2026-12-22 with `node tools/oddball-bank/test.js` (rules and bank) and `node tools/oddball-bank/play.mjs` (headless Chrome plays daily, archive, free play, duel, party and phone; the relay and score database are stubbed, so it posts nothing). Both pass now: test.js 11 of 11, and play.mjs 6 of 6 on two of the last three full runs. The other run failed one party step (`nothing to click: [data-go=next]`) and passed on the next try, so that step is still a little flaky.

The test found four problems, all fixed in the working tree and left uncommitted with the rest of Oddball:

1. The table canvas used a CSS `filter: drop-shadow`, which stalled the page under software rendering. It's now a `box-shadow` in `games/oddball/index.html`, with a border radius that `table.js` sets in `resize()` to match the rail.
2. In `engine.js`, `handPrompt()` could never reach the Oddball tier for 41 of the 80 hand-written prompts, the ones with only 3 or 4 answer groups, so the rarest answers scored 945 instead of 1000. The last group now always splits the top two tiers.
3. The shipped bank had been built before the `build.js` change that marks well-known prompts, so it had one well-known world prompt and five nature ones, and "Name a country in North America" came up almost every day. I rebuilt it with `node tools/oddball-bank/build.js --cached` (no network). It now has 1568 prompts with 90 well-known world and 45 nature prompts. `ids.json` only gained ids (1481 to 2039); no existing id changed.
4. `dailyPrompts()` reshuffled each category whenever it ran out, so a prompt at the end of one cycle could come back a few days later at the start of the next. Nature runs out every 60 days and had 22 repeats in the 60-day test. Each category now keeps one fixed order, so a prompt comes back only after its whole list. This changes which prompts fall on which day, including past archive days; the rebuild had already done that.

Headless Chrome on this Mac deadlocks pages that animate with its default GPU path (Brick Burst does it too, so it isn't Oddball's fault). `play.mjs` now starts Chrome with `--disable-gpu`, `--disable-gpu-vsync` and `--disable-frame-rate-limit`. Runs also stall with every Chrome process idle when the display sleeps, so run `caffeinate -u -t 1200 &` first, and judge by the best of two or three runs.

Still open: the party step flake above, and the 60-day check only covers 60 days. Nature has exactly 45 well-known prompts at about 0.75 a day, so any drop below 45 brings repeats back inside 60 days.

## Games missing from `docs/games.md`

Every folder in `games/` has a `catalog.js` entry, and every local catalog entry has a folder. These nine catalog entries have no row in `docs/games.md`:

Tidecrown, Tile Tumble, Fuse Field (`mine-sweep`), Patience Parlor (`solitaire-suite`), Skyhop Trials (`sky-obby`), Inkwell Atlas, Kart Kaboom, Mimic Mansion, Ramp Riot.

Rows for all nine were added on 2026-12-22 but left uncommitted, because `docs/games.md` also has other uncommitted edits.

## Stale `catalog.js` cache tags

`assets/js/catalog.js` has uncommitted changes (Oddball: party mode, new goals and achievements). `index.html` was bumped to `?v=20261222`, but 77 other pages still load `catalog.js?v=20261217`: 73 game pages, plus `profile.html`, `mod.html`, `leaderboards.html` and `lobby.html`. Once the catalog change is committed, bump those tags to match, or those pages can serve the old catalog from cache. `games/oddball/index.html` loads `catalog.js` with no tag at all, so it needs one too.

`relay.js` and `party.js` also have uncommitted changes, but pages load them with no `?v=` tag, so there is nothing to compare.
