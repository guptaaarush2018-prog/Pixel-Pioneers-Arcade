# Getaway City playtester

A bot that plays Getaway City from a fresh save and reports whether it can reach 100% City
completion (the checklist in the game's pause menu: story, heists, cars, maxed perks, guns, jobs,
packages, stunt jumps), how long each part takes, and how chases go at each wanted level.

```
npm run playtest:getaway                      # 6 hours of play, seed 1
node tools/getaway-playtest/run.js --hours 3 --seed 4 --verbose --json report.json
```

The bot plays the city's checklist only (Act 1 of the story). Two quicker scripted checks cover
the rest:

```
node tools/getaway-playtest/g1-check.js     # street heat, Shady Deliveries, stats, subway rules
node tools/getaway-playtest/act2-check.js   # stamina, property, Act 2 story, Port Sol, the Moon, PvP
node tools/getaway-playtest/shared-check.js # two linked players: shared chases, hits on their cops, news
```

`shared-check.js` loads two games and links them as online friends through a fake connection
that passes their messages across between steps. It also draws real frames (both views) onto
stand-in canvases, with `gl3d.js` loaded on a fake WebGL, to catch crashes in the drawing code.

`act2-check.js` travels between worlds the way the game does: the ferry or rocket writes the save,
and the check loads the game again from that save (the page would reload).

It runs the real `games/getaway-city/game.js` headless in Node (`harness.js`): the page, canvas,
sound and online parts are stubbed and the simulation is stepped by hand at 60 steps a second,
about 35 times faster than real time. `Date.now()` follows the game clock, so heist cooldowns
(measured in real minutes) pass at game speed. Nothing is saved to the browser and no scores
are sent anywhere.

The bot (`bot.js`) only uses what a player has: steering, throttle, handbrake, nitro, walking,
holding E, firing, and the same buttons on the same panels. It reads what a player can see on
screen and on the radar: cop dots, the chopper's spotlight, mission markers. It finds its way
with A* over the city's own collision shapes (`nav.js`). It is a scripted player, not a trained
one like Tankfield's Sovereign. A learned policy would need a long training run for a game this
size, and a scripted one answers the real question, "can this be beaten, and where is it
unfair?", directly. When the bot fails at something, check whether it's the bot or the game
before changing the game.

The report lists the busts (and what the bot was doing at the time), chases grouped by their top
wanted level with escape rates and times, completion over time, and a watchdog line (`!! stuck`)
whenever nothing has changed for five minutes.

The game exposes its internals to the bot only with `#dev` in the address (`window.__gc`).
