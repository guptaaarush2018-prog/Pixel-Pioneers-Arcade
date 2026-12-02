# Getaway City playtester

A bot that plays Getaway City from a fresh save and reports whether it can reach 100% City
completion (the checklist in the game's pause menu: story, heists, cars, maxed perks, guns, jobs,
packages, stunt jumps), how long each part takes, and how chases go at each wanted level.

```
npm run playtest:getaway                      # 6 hours of play, seed 1
node tools/getaway-playtest/run.js --hours 3 --seed 4 --verbose --json report.json
```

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
