# Proposal: bump the stale `catalog.js` cache tag

Status: proposal only. No tag has been changed.

## How the tags work

Pages load shared scripts with a `?v=YYYYMMDD` query string so browsers refetch a file after it changes. Only one shared file is tagged this way: `assets/js/catalog.js`. Every other shared script (`arcade.js`, `relay.js`, `party.js`, `online.js` and so on) is loaded with no tag. A few games also tag their own files (for example `apex-gp` uses `?v=20261216` on its own scripts); those are unrelated to this proposal.

The tag is bumped by hand. The last bump was in `7bccb7a` (2026-12-16), which set `catalog.js?v=20261217` everywhere.

## What is stale

`assets/js/catalog.js` has uncommitted changes (Oddball party mode, goals, achievements). `index.html` already uses `?v=20261222`. The other 77 pages still load `catalog.js?v=20261217`, so once the new catalog ships they can serve the old one from cache:

- 73 `games/*/index.html` pages
- `profile.html`, `mod.html`, `leaderboards.html`, `lobby.html`

`games/oddball/index.html` loads `catalog.js` with no tag at all. It is not in the 77-page list and needs a tag added by hand (`?v=20261222`).

`relay.js` and `party.js` also have uncommitted edits, but they are untagged everywhere, so no bump is needed for them.

The list of 77 pages was produced by the 12-22 check and is kept at `/Users/aarushgupta/Developer/Orchestrator/kept/arcade-stale-tags.txt`.

## Proposed tag

`20261222`, the same as `index.html`.

## Commands

Run from the repo root, and only after the Oddball work (including `catalog.js`) is committed. Otherwise the new tag would point at a catalog that is still changing.

Dry run: lists the pages that would change. It should print exactly 77 paths, the same as the list file.

```sh
LIST=/Users/aarushgupta/Developer/Orchestrator/kept/arcade-stale-tags.txt
xargs grep -l 'catalog\.js?v=20261217' < "$LIST" | sort | diff - <(sort "$LIST") && echo "77 pages match"
```

Bump (macOS `sed`):

```sh
xargs sed -i '' 's/catalog\.js?v=20261217/catalog.js?v=20261222/' < "$LIST"
```

Check afterwards: `grep -rl 'catalog.js?v=20261217' --include=*.html .` should print nothing, and `git diff --stat` should show 77 files with one line changed each. Then add the tag to `games/oddball/index.html` and commit.
