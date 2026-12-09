/* Checks that honest play never trips the game server's payout checks (arcade-ledger.js in the
   Stickman Battles repo): every payout the playtest bot and the scripted checks make goes through
   the server's own judge(), and none may be judged impossible.
     node tools/anticheat/getaway-ledger-check.js [--hours 3] [--seed 1] [--scripts]
   --scripts also runs act2-check / g1-check / shared-check under the same watch (they teleport
   and edit the save, so anything they trip is listed for a look rather than failing the run).
   STICKMAN_DIR points at the Stickman Battles checkout (default: ../Stickman-Battles). */
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const { judge, freshState } = require(path.resolve(process.env.STICKMAN_DIR || path.join(ROOT, '..', 'Stickman-Battles'), 'arcade-ledger.js'));
const table = require('../../games/getaway-city/ledger-table.json');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i < 0 ? def : args[i + 1]; };
const hours = +opt('hours', 3), seed = +opt('seed', 1), scripts = args.includes('--scripts');

// One server-side state for the whole run, like the real ledger keeps per player. Every load
// (a world change reloads the page) says hello again; the clock keeps running forward across them.
const state = freshState();
const seen = [];
let lastAbs = 0, phase = 'bot';
global.__ledgerHook = clock => {
  let offset = 0;
  const abs = () => clock() + offset;
  return {
    start(read) {
      offset = Math.max(0, lastAbs - clock() + 60000);
      const c = read();
      state.world = c.world || 'city'; state.story = c.story | 0; state.side = c.side | 0;
    },
    earn(src, n, w, k) {
      const now = lastAbs = abs();
      const r = judge(table, state, { src, n: Math.round(n), w, k }, now);
      if (r.add) state.total += r.add;
      seen.push({ phase, src, n: Math.round(n), w, k, r });
    },
  };
};

const { load } = require('../getaway-playtest/harness');
const { Bot } = require('../getaway-playtest/bot');

const h = load({ seed });
const bot = new Bot(h, { seed });
while (bot.t < hours * 3600 && h.gc.progressPct() < 100) bot.tick(1 / 60);
const earned = Math.round(h.gc.s.lifetime);

function report(which) {
  const list = seen.filter(e => e.phase === which);
  const by = {};
  for (const e of list) {
    const b = by[e.src] ||= { n: 0, paid: 0, refused: 0, wiped: 0 };
    b.n++;
    if (e.r.wipe) b.wiped++; else if (e.r.refuse) b.refused++; else b.paid += e.r.add || 0;
  }
  console.log(`\n${which}: ${list.length} payouts`);
  for (const [src, b] of Object.entries(by).sort()) console.log(`  ${src.padEnd(13)} ${String(b.n).padStart(5)}  $${String(b.paid).padStart(9)}${b.refused ? `  refused ${b.refused}` : ''}${b.wiped ? `  WIPED ${b.wiped}` : ''}`);
  const bad = list.filter(e => e.r.wipe);
  for (const e of bad.slice(0, 15)) console.log(`  !! ${e.r.wipe}  (${e.src} $${e.n} in ${e.w}${e.k != null ? ' #' + e.k : ''})`);
  for (const e of list.filter(e => e.r.refuse).slice(0, 8)) console.log(`  ·· refused: ${e.r.refuse}`);
  return bad.length;
}

const botWipes = report('bot');
const counted = seen.filter(e => e.phase === 'bot' && e.r.add).reduce((t, e) => t + e.r.add, 0);
console.log(`  bot earned $${earned.toLocaleString()} in ${(bot.t / 3600).toFixed(1)} h; the ledger counted $${counted.toLocaleString()}`);

let scriptWipes = 0;
if (scripts) {
  for (const f of ['act2-check', 'g1-check', 'shared-check']) {
    phase = f;
    const exit = process.exit;
    process.exit = () => {};               // the checks exit with their own status; keep going
    try { require(`../getaway-playtest/${f}`); } catch (e) { console.log(`${f} threw: ${e.message}`); }
    process.exit = exit;
    scriptWipes += report(f);
  }
}

console.log(botWipes ? `\nFAIL: honest play was judged impossible ${botWipes} times` : '\nbot: no false wipes');
if (scripts) console.log(scriptWipes ? `scripts: ${scriptWipes} flagged (look at them: the scripts teleport and edit saves)` : 'scripts: nothing flagged');
process.exit(botWipes ? 1 : 0);
