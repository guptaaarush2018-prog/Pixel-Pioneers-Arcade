# Pixel Pioneers Arcade

**[Play it here →](https://guptaaarush2018-prog.github.io/Pixel-Pioneers-Arcade/)**

A free arcade with more than 80 browser games, made by students for students. There's nothing to install. You can play as a guest, chase your friends on the leaderboards, or send someone a four-letter code and play them live.

It's all plain HTML, CSS and JavaScript with no build step.

## Where to start

| If you like | Try |
|---|---|
| Big open worlds | **Getaway City**: heists, police chases, taxi shifts and stunt ramps across a 3D city |
| Building things | **Block Frontier**: mine, craft and survive the night, alone or with a friend |
| Shooters | **Zap Arena**: first-person laser tag with bunny hops and jump pads |
| Racing | **Pocket Racer**: 48 tracks, 22 cars, a career mode and a track builder |
| Thinking ahead | **Chess**, **Rampart** or **Wisp Wardens** |
| "Just one more go" | **Rift Runner**, **Merge Moons** or **Stack Up** |

The [full list is here](docs/games.md), with what each one plays like and how its multiplayer works.

## More than a pile of games

- **Live matches and duels.** Some games are true real-time 1v1. Many of the others can be played as a score race, where you both get the same random seed and the better run wins.
- **Profiles.** Achievements, medals, daily challenges and tickets to spend on cosmetics.
- **Friends and chat.** Add people by friend code, challenge them, and keep a head-to-head record. Chat goes through a word filter that also blocks links, emails and phone numbers.
- **Pretend chips only.** The card games can't be topped up with real money. If you go broke, you just get a new stack.

## Run it yourself

Clone the repo and open `index.html`, or serve the folder:

```sh
python3 -m http.server 8000
```

The games work without any setup. Accounts, leaderboards and chat need a free Firebase project, and [the development guide](docs/development.md) walks through that.

## Under the hood

Each game lives in its own folder in `games/`, and they share the code in `assets/js/`. A few parts worth a look:

- [`gl3d.js`](assets/js/gl3d.js): a small WebGL toolkit, written without libraries, behind the first-person games
- [`relay.js`](assets/js/relay.js): multiplayer over a plain WebSocket, with no SDK
- [`versus.js`](assets/js/versus.js): turns a single-player game into a live duel
- [`fluid.js`](assets/js/fluid.js): the spring animations on the hub

Want to add a game? The [development guide](docs/development.md#add-a-game) covers it.

## Credits

Built by the Pixel Pioneers: [guptaaarush2018-prog](https://github.com/guptaaarush2018-prog), [plzgimmeaname](https://github.com/plzgimmeaname) and friends. Apex GP Sim is a port of the open-source [LibreCorsa](https://librecorsa.org), and some trivia questions come from the [Open Trivia Database](https://opentdb.com) (CC BY-SA 4.0).
