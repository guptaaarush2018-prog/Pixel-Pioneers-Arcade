# Known issues

Checked 2026-12-22 against the working tree (22 files uncommitted at the time).

## Console errors

Served the folder and loaded `index.html`, `lobby.html` and ten games (Getaway City, Pocket Racer, Tankfield, Block Frontier, Zap Arena, Apex GP, Ice Clash, Hoop Duel, Pixel Pitch). No console errors, missing files or page errors on any of them. `docs/games.md` has no most-played list, so the ten are the big local games plus Pocket Racer and Tankfield. Oddball was not checked; its files are uncommitted.

## Games missing from `docs/games.md`

Every folder in `games/` has a `catalog.js` entry, and every local catalog entry has a folder. These nine catalog entries have no row in `docs/games.md`:

Tidecrown, Tile Tumble, Fuse Field (`mine-sweep`), Patience Parlor (`solitaire-suite`), Skyhop Trials (`sky-obby`), Inkwell Atlas, Kart Kaboom, Mimic Mansion, Ramp Riot.

Not added: `docs/games.md` has uncommitted edits from other work, so the rows are left for whoever commits it.

## Stale `catalog.js` cache tags

`assets/js/catalog.js` has uncommitted changes (Oddball: party mode, new goals and achievements). `index.html` was bumped to `?v=20261222`, but 81 other pages still load `catalog.js?v=20261217`: all 77 game pages that use it, plus `profile.html`, `mod.html`, `leaderboards.html` and `lobby.html`. Once the catalog change is committed, bump those tags to match, or those pages can serve the old catalog from cache.

`relay.js` and `party.js` also have uncommitted changes, but pages load them with no `?v=` tag, so there is nothing to compare.
