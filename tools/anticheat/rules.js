/* Builds the leaderboard part of database.rules.json from tools/anticheat/caps.json:
   - every board has a ceiling (the highest believable score),
   - running-total boards (an idle game's lifetime earnings) can only grow so fast, and a first
     post can't start at the top,
   - boards the game server keeps (Getaway City) can't be written from a browser at all; the
     server signs in as a service account, which the rules don't apply to,
   - the game server's own records (ledger/) and its cheat log (cheatlog/) are readable by the
     moderators, and the log can be cleared by them.
     node tools/anticheat/rules.js           rewrite database.rules.json
     node tools/anticheat/rules.js --check   fail if it's out of date
   Then publish database.rules.json in the Firebase console (Realtime Database → Rules). */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const FILE = path.join(ROOT, 'database.rules.json');
const caps = require('./caps.json');
const rules = JSON.parse(fs.readFileSync(FILE, 'utf8'));

// The moderators, as the rest of the file already spells them.
const ADMIN = "(auth.uid === '752wPcnuvebo8gQ1Er5NSSwzeV62' || auth.uid === 'Ig8ni8i35yaOBvEBg47GJComeqF2')";
const S = "newData.child('score').val()";
const OLD = "data.child('score').val()";
const num = n => String(Math.round(n));

function ceiling(c) {
  let e = `${S} <= ${num(c.max)}`;
  if (c.perSec != null) {
    // A running total: a first post starts low, then it grows by at most burst + perSec a second.
    e += ` && ((!data.exists() && ${S} <= ${num(c.first)}) || (data.exists() && ${S} <= ${OLD} + ${num(c.burst)} + (now - data.child('t').val()) * ${c.perSec / 1000}))`;
  }
  return e;
}

const ids = Object.keys(caps.games).filter(id => !caps.games[id].server);
const serverOnly = Object.keys(caps.games).filter(id => caps.games[id].server);
const clauses = ids.map(id => `($game === '${id}' && ${ceiling(caps.games[id])})`);
for (const [prefix, c] of Object.entries(caps.prefixes)) clauses.push(`($game.beginsWith('${prefix}') && ${ceiling(c)})`);
const known = [...ids.map(id => `$game === '${id}'`), ...Object.keys(caps.prefixes).map(p => `$game.beginsWith('${p}')`)];
clauses.push(`(!(${known.join(' || ')}) && ${ceiling(caps.default)})`);
const capExpr = `(${clauses.join(' || ')})`;

const board = rules.rules.scores.$game.$player;
board['.validate'] = "newData.hasChildren(['name', 'score', 't']) && newData.child('score').isNumber() && newData.child('score').val() >= 0 && " + capExpr +
  " && newData.child('name').isString() && newData.child('name').val() === root.child('profiles').child(auth.uid).child('name').val() && newData.child('t').val() <= now";
const notServer = serverOnly.map(id => `$game !== '${id}'`).join(' && ') || 'true';
board['.write'] = `(${ADMIN} && !newData.exists()) || (auth != null && ((auth.uid === $player && ${notServer} && (!data.exists() || ${S} > ${OLD})) || (!newData.exists() && root.child('codes').child($player).val() === auth.uid)))`;

rules.rules.ledger = { '.read': ADMIN, $game: { $uid: { '.read': `auth != null && auth.uid === $uid`, '.write': `${ADMIN} && !newData.exists()` } } };
rules.rules.cheatlog = { '.read': ADMIN, $id: { '.write': `${ADMIN} && !newData.exists()` } };

const json = JSON.stringify(rules, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (fs.readFileSync(FILE, 'utf8') !== json) { console.error('database.rules.json is out of date: run node tools/anticheat/rules.js'); process.exit(1); }
  console.log('database.rules.json is up to date');
} else {
  fs.writeFileSync(FILE, json);
  console.log(`database.rules.json: ceilings for ${ids.length} boards + ${Object.keys(caps.prefixes).length} board families, ${serverOnly.length} kept by the game server (${capExpr.length.toLocaleString()} characters of score checks)`);
}
