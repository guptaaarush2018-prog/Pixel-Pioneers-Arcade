/* Tests the leaderboard rules in database.rules.json against the Firebase database emulator.
     java -jar ~/.cache/firebase/emulators/firebase-database-emulator-*.jar --port 9123
     node tools/anticheat/rules-test.js [http://127.0.0.1:9123]
   Signs in with unsigned test tokens, which only the emulator accepts. */
const fs = require('fs');
const path = require('path');

const BASE = (process.argv[2] || 'http://127.0.0.1:9123').replace(/\/+$/, '');
const NS = 'ppa-rules-test';
const ADMIN = '752wPcnuvebo8gQ1Er5NSSwzeV62', ME = 'playerAAAAAAAAAAAAAA', YOU = 'playerBBBBBBBBBBBBBB';
const caps = require('./caps.json');

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = uid => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, user_id: uid, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, aud: NS, iss: 'https://securetoken.google.com/' + NS, firebase: { sign_in_provider: 'password' } })}.`;
async function call(method, p, body, uid) {
  const q = uid === 'owner' ? '' : uid ? `&auth=${token(uid)}` : '';
  const res = await fetch(`${BASE}/${p}.json?ns=${NS}${q}`, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: uid === 'owner' ? { Authorization: 'Bearer owner' } : {},
  });
  return res.status;
}

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) fails++; };
const post = (game, uid, score) => call('PUT', `scores/${game}/${uid}`, { name: uid === ME ? 'TestPlayer11' : 'OtherPlayer22', score, t: { '.sv': 'timestamp' } }, uid);
const can = async (game, uid, score) => (await post(game, uid, score)) === 200;

(async () => {
  const rules = fs.readFileSync(path.join(__dirname, '..', '..', 'database.rules.json'), 'utf8');
  if ((await call('PUT', '.settings/rules', JSON.parse(rules), 'owner')) !== 200) throw new Error('could not load the rules into the emulator');
  await call('PUT', '', {
    names: { TestPlayer11: ME, OtherPlayer22: YOU },
    profiles: { [ME]: { name: 'TestPlayer11' }, [YOU]: { name: 'OtherPlayer22' } },
    scores: { 'getaway-city': { [YOU]: { name: 'OtherPlayer22', score: 5000, t: 1 } } },
    ledger: { 'getaway-city': { [ME]: { total: 100 }, [YOU]: { total: 5000 } } },
    cheatlog: { x1: { uid: YOU, reason: 'test' } },
  }, 'owner');

  // Ceilings.
  const pr = caps.games['pocket-racer'].max;
  ok(await can('pocket-racer', ME, pr), `Pocket Racer at its ceiling (${pr}) is taken`);
  ok(!(await can('pocket-racer', ME, pr + 1)), 'one over the ceiling is refused');
  ok(!(await can('stack-up', ME, 1e15 - 1)), 'a 999-trillion Stack Up score is refused');
  ok(await can('prt-tunnel', ME, 1e7 - 4430), 'a 4.43 s lap is taken');
  ok(!(await can('prt-tunnel', ME, 1e7 - 1000)), 'a 1 s lap is refused');
  ok(await can('some-new-game', ME, 5000), 'a board not in caps.json takes an ordinary score');
  ok(!(await can('some-new-game', ME, 5e6)), '...but not past the default ceiling');
  ok(!(await can('pocket-racer', ME, 10)), 'scores still only go up');

  // Running totals: a first post starts low, then grows at a believable rate.
  const tm = caps.games['timber-haul'];
  ok(!(await can('timber-haul', ME, tm.first + 1)), `a first Timber Haul post over ${tm.first} is refused`);
  ok(await can('timber-haul', ME, tm.first), 'a first post at the limit is taken');
  ok(await can('timber-haul', ME, tm.first + tm.burst / 2), 'growing a little right away is fine');
  ok(!(await can('timber-haul', ME, tm.first + tm.burst * 3)), 'jumping far past the growth limit is refused');
  ok(!(await can('timber-haul', ME, 999999999999999)), 'a 1,000-trillion Timber Haul post is refused');

  // Getaway City: only the game server writes it.
  ok(!(await can('getaway-city', ME, 1000)), 'a browser can\'t post a Getaway City score, even a small one');
  ok((await call('DELETE', `scores/getaway-city/${YOU}`, undefined, YOU)) !== 200, 'nor delete someone else\'s');
  ok((await call('DELETE', `scores/getaway-city/${YOU}`, undefined, ADMIN)) === 200, 'a moderator can delete one');
  ok((await call('PUT', `scores/getaway-city/${YOU}`, { name: 'OtherPlayer22', score: 9, t: 1 }, ADMIN)) !== 200, 'a moderator can delete but not write');

  // The server's records and the cheat log.
  ok((await call('GET', `ledger/getaway-city/${ME}`, undefined, ME)) === 200, 'a player can read their own ledger');
  ok((await call('GET', `ledger/getaway-city/${YOU}`, undefined, ME)) !== 200, '...not someone else\'s');
  ok((await call('PUT', `ledger/getaway-city/${ME}`, { total: 1e9 }, ME)) !== 200, '...and can\'t write their own');
  ok((await call('GET', 'ledger', undefined, ADMIN)) === 200, 'moderators can read every ledger');
  ok((await call('GET', 'cheatlog', undefined, ME)) !== 200, 'players can\'t read the cheat log');
  ok((await call('PUT', 'cheatlog/x2', { uid: ME }, ME)) !== 200, '...or write to it');
  ok((await call('GET', 'cheatlog', undefined, ADMIN)) === 200, 'moderators can read the cheat log');
  ok((await call('DELETE', 'cheatlog/x1', undefined, ADMIN)) === 200, '...and clear an entry');

  console.log(fails ? `\n${fails} failed` : '\nall good');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
