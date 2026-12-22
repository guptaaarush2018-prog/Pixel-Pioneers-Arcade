# Oddball prompt bank

Builds Oddball's big prompt bank from [Wikidata](https://www.wikidata.org) (CC0, so free to ship).
Dev only: the game loads the static files this writes and never talks to Wikidata.

```sh
node tools/oddball-bank/build.js              # everything (slow the first time: hours)
node tools/oddball-bank/build.js --only=director,songs --dry   # try families, write nothing
node tools/oddball-bank/build.js --cached     # rebuild from what's on disk, no network
node tools/oddball-bank/test.js               # check the rules and the built bank
node tools/oddball-bank/play.mjs              # play every mode in headless Chrome
```

- `families.js`: the prompt families ("Name a film directed by …", "Name a city in …", winners
  of an award, members of a band, species in an animal group, one-off "Name a kind of …"
  prompts) and the `aug` list that adds Wikidata answers to hand-written prompts in
  `games/oddball/prompts.js` (dog breeds, Pokémon, constellations…).
- `build.js`: runs the queries, cleans answers (word filter, no stubs, alternate spellings from
  Wikidata aliases, surnames for people), ranks them by how many people read their Wikipedia
  article in a day (the guess at how common an answer is) and writes `games/oddball/bank/index.js` + `c<n>.js` chunks.
- `views.js`: makes `cache/views.tsv`, those daily readers, from two kinds of file at
  dumps.wikimedia.org (its top comment says which). Needed once before the first build.
- `ids.json`: **commit it.** Every prompt's id, forever. Daily answers are stored under the id
  (`oddball/<day>/<id>`), so ids must never be reused or renumbered. Ids stay under 10000
  (the database rule allows 1-4 digits).
- `cache/` (gitignored): every Wikidata response, so a rebuild only asks about what changed.
  Delete the `.json` files to pull fresh data; `views.tsv` can stay.

Wikidata's query service limits each client to 60 s of query time a minute; the client waits
when it says so (HTTP 429). A query that times out is split into smaller batches, and a subject
that still times out is skipped.
