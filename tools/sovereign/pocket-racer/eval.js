'use strict';
/*
 * tools/sovereign/pocket-racer/eval.js: how good is a Pocket Racer Sovereign checkpoint? DEV ONLY.
 *
 *   node tools/sovereign/pocket-racer/eval.js --cand=tools/sovereign/runs/racer-<name>/latest.json [--random=20]
 *
 * Greedy driving, three laps, on every game track (reversed ones included) and --random random
 * layouts. For each: Sovereign's time against a clean rule run at Master pace (1.1), the
 * fastest rivals the game has. Then a race against three Master rivals on each game track.
 * "Beats Master" is the share of tracks where Sovereign is faster on its own.
 */
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..', '..');
const E = require('./env.js');
const Sov = require(path.join(ROOT, 'assets/js/sovereign.js'));
const D = require(path.join(ROOT, 'games/pocket-racer/data.js'));
const { LAPS, MAX_T } = require('./train.js');

function evaluate(net, { random = 20 } = {}) {
  const rows = [];
  const tracks = [...D.ALL_TRACKS, ...Array.from({ length: random }, (_, i) => E.randomTrack(E.mulberry32(90001 + i * 31), 'eval' + i))];
  for (const t of tracks) {
    const solo = E.runEpisode({ seed: 4242, net, greedy: true, track: t, laps: LAPS, maxT: MAX_T, record: false });
    const master = E.ruleTime(t, { pace: 1.1, laps: LAPS });
    const race = t.id.startsWith('eval') ? null : E.runEpisode({ seed: 777, net, greedy: true, track: t, laps: LAPS, maxT: MAX_T, record: false, rivals: [1.1, 1.08, 1.06].map(pace => ({ pace, wander: 0, boostRate: 1.4 })) });
    rows.push({ track: t.id, time: solo.time, master, outcome: solo.outcome, place: race && race.place, off: solo.offT });
  }
  const done = rows.filter(r => r.time != null);
  const game = rows.filter(r => !r.track.startsWith('eval'));
  return {
    rows,
    finished: done.length / rows.length,
    beatsMaster: done.filter(r => r.time < r.master).length / rows.length,
    ratio: done.reduce((a, r) => a + r.time / r.master, 0) / Math.max(1, done.length),
    raceWins: game.filter(r => r.place === 1).length / game.length,
  };
}

if (require.main === module) {
  const args = Object.fromEntries(process.argv.slice(2).map(a => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] ?? true] : [a, true]; }));
  const ck = require(path.resolve(String(args.cand)));
  const res = evaluate(Sov.loadNet(ck.pi || ck), { random: +(args.random ?? 20) });
  for (const r of res.rows) console.log(r.track.padEnd(14), r.time != null ? r.time.toFixed(2).padStart(6) : `  ${r.outcome}`, 'vs Master', r.master.toFixed(2), r.place ? `race: ${r.place}${['', 'st', 'nd', 'rd', 'th'][r.place]}` : '', r.off > 0.5 ? `off-road ${r.off.toFixed(1)}s` : '');
  console.log(`\niteration ${ck.iter ?? '?'}: finished ${(res.finished * 100).toFixed(0)}%, faster than Master on ${(res.beatsMaster * 100).toFixed(0)}% of tracks, time/Master ${res.ratio.toFixed(3)}, wins ${(res.raceWins * 100).toFixed(0)}% of races vs 3 Master rivals`);
}

module.exports = { evaluate };
