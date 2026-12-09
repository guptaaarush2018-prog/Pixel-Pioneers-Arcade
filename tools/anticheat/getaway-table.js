/* Builds games/getaway-city/ledger-table.json: everything the game server needs to check a
   Getaway City payout (arcade-ledger.js in the Stickman Battles repo fetches it from the site).
     node tools/anticheat/getaway-table.js          write it
     node tools/anticheat/getaway-table.js --check  fail if the committed one is out of date
   Rewards, cool-downs and worlds are read from the game itself (headless, through the playtest
   harness), so rebalancing the game and re-running this keeps the two in step. The bounds that
   come from a formula in game.js are worked out below, each with the formula it covers; they
   are the top of the range, never a typical value, because an honest payout over the line
   wipes that player's score. */
const fs = require('fs');
const path = require('path');
const { load } = require('../getaway-playtest/harness');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'games/getaway-city/ledger-table.json');
const g = load({ seed: 1 }), gc = g.gc;
const X = new Function(fs.readFileSync(path.join(ROOT, 'games/getaway-city/expansion.js'), 'utf8') + '\nreturn GC_EXPANSION;')();

const worlds = Object.keys(gc.WORLDS);
const heists = gc.HEISTS.map(h => ({ name: h.name, reward: h.reward, rest: h.rest, world: h.world || 'city' }));
const story = gc.STORY.map(c => ({ name: c.title, reward: c.reward || 0, advance: c.advance || 0, world: c.world || 'city' }));
const side = {};
for (const [id, P] of Object.entries(X.PLACES)) {
  const base = gc.HEISTS.findIndex(h => h.world === id);
  side[id] = P.story(base).map(c => ({ name: c.title, reward: c.reward || 0, world: id }));
}

const max = (...v) => Math.max(...v);
const LOOT = Object.values(gc.LOOT);
const BAG_SLOTS = 6;                                    // game.js BAG_SLOTS
const MAX_STARS = 8;                                    // game.js MAX_STARS
const propRate = gc.PROPS.reduce((t, p) => t + p.rate, 0);      // every property owned, $ a minute
const BOOST = ['muscle', 'sports', 'beast', 'super'];   // game.js BOOST_MODELS
const FAR = 6000;   // longest trip a job can send you on; the maps are about 4,000 px across

const src = {
  // landStunt: (far * 1.2 + air * 300) * (first ? 1 : 0.1). Moon gravity is 0.3, so air can last.
  stunt: { max: FAR * 1.2 + 20 * 300, gap: 0.5 },
  // Heists, story chapters and side quests carry their own amount, world and cool-down (minutes).
  // A heist: 'crack' when the vault opens (its cool-down runs crack to crack), 'heist' at the fence.
  crack: { keyed: 'heists' },
  heist: { keyed: 'heists' },
  story: { keyed: 'story', gap: 5 },
  advance: { keyed: 'story' },
  side: { keyed: 'side', gap: 5 },
  // Taxi: (50 + far / 7 + timer * 6 + 30) * 1.5 with the cab company; timer = far / 190 + 10.
  fare: { max: (50 + FAR / 7 + (FAR / 190 + 10) * 6 + 30) * 1.5, gap: 3 },
  pizza: { max: 80, gap: 0.3 },
  pizzaBonus: { max: 100 * 12, gap: 10 },               // timer starts at 100 s, 12 a second left
  courier: { max: 110, gap: 0.3 },
  courierBonus: { max: 170 * 8, gap: 10 },              // timer starts at 170 s, 8 a second left
  race: { max: 1200, gap: 15 },                         // gold, first time
  raceWin: { max: 500, gap: 10 },                       // head-to-head race with a friend
  walkover: { max: 250, gap: 10 },
  pkg: { max: 600, gap: 0.2 },                          // 250 city, 400 abroad, 600 on a moon
  pkgAll: { max: 10000, gap: 30 },
  // Houses and shops: the biggest cash range (a wall safe); the bag sells at the pawn shop.
  loot: { max: max(...LOOT.filter(l => l.cash).map(l => l.cash[1])), gap: 0.2 },
  sold: { max: BAG_SLOTS * max(...LOOT.filter(l => l.value && l.slots).map(l => l.value / l.slots)), gap: 1 },
  // Armored truck: four bags of 550-900 per truck, and a truck needs 45 s of calm to show up.
  truck: { max: 900, gap: 0, window: { n: 8, sec: 40 } },
  mob: { max: 60, gap: 0 },
  boss: { max: 5000, gap: 20 },
  // Dot's deliveries: (160 + d / 5) * 1.9 hot * 1.3 heavy * (1 + rep level * 0.04), rep tops out under 15.
  shady: { max: (160 + FAR / 5) * 1.9 * 1.3 * 1.6, gap: 10 },
  tow: { max: 200 + FAR / 8, gap: 3 },
  boost: { max: max(...BOOST.map(id => gc.CARS[id].price)) * 0.35, gap: 10 },
  // Property rent fills a till of 30 minutes' income while you play.
  rent: { max: propRate * 30, budget: { perSec: propRate / 60, burst: propRate * 30 } },
  // Online: bounties, shaking a hunter, helping a friend.
  bounty: { max: 300 * MAX_STARS * 1.5, gap: 6 },
  shook: { max: 150 * MAX_STARS, gap: 15 },
  backup: { max: 150, gap: 1.2 },
  chopper: { max: 300, gap: 1.2 },
};
for (const s of Object.values(src)) if (s.max != null) s.max = Math.ceil(s.max);

// A board score carried over from before the ledger, more than this, is wiped: about a hundred
// hours of the best-paying work in the game.
const seedCap = 25000000;

const table = { game: 'getaway-city', seedCap, worlds: Object.fromEntries(worlds.map(w => [w, {}])), heists, story, side, src };
const json = JSON.stringify(table, null, 1) + '\n';
if (process.argv.includes('--check')) {
  const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (now !== json) { console.error('ledger-table.json is out of date: run node tools/anticheat/getaway-table.js'); process.exit(1); }
  console.log('ledger-table.json is up to date');
} else {
  fs.writeFileSync(OUT, json);
  console.log(`wrote ${path.relative(ROOT, OUT)}: ${heists.length} heists, ${story.length} chapters, ${Object.values(side).flat().length} side quests, ${Object.keys(src).length} payout kinds`);
}
