/* End-to-end test of Getaway City's server-checked score: the real relay module
   (arcade-ledger.js in the Stickman Battles repo) on a real Socket.io server, and the real browser
   client (games/getaway-city/ledger.js) talking to it over a WebSocket. The database is an
   in-memory stand-in and the clock is fake, so cool-downs can be stepped through.
     node tools/anticheat/ledger-e2e.js
   STICKMAN_DIR points at the Stickman Battles checkout (default: ../Stickman-Battles). */
const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..', '..');
const SB = path.resolve(process.env.STICKMAN_DIR || path.join(ROOT, '..', 'Stickman-Battles'));
const { Server } = require(path.join(SB, 'node_modules', 'socket.io'));
const { attachArcadeLedger } = require(path.join(SB, 'arcade-ledger.js'));
const table = require('../../games/getaway-city/ledger-table.json');

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 3000) { for (let t = 0; t < ms; t += 20) { if (fn()) return true; await wait(20); } return false; }

// ---------- The database, in memory ----------
const db = {
  scores: { 'getaway-city': {
    ALICEaaaaaaaaaaa: { name: 'AliceFox11', score: 5000, t: 1 },
    HACKERhhhhhhhhhh: { name: 'HackerCat66', score: 999999999999999, t: 1 },
  } },
};
const TOKENS = { 'tok-alice': ['ALICEaaaaaaaaaaa', 'AliceFox11'], 'tok-hacker': ['HACKERhhhhhhhhhh', 'HackerCat66'], 'tok-bob': ['BOBbbbbbbbbbbbbb', 'BobOwl22'] };
const dig = (p, make) => { let o = db; const parts = p.split('/'); for (const k of parts.slice(0, -1)) { if (!o[k]) { if (!make) return [null]; o[k] = {}; } o = o[k]; } return [o, parts[parts.length - 1]]; };
const clone = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
const resolve = v => JSON.parse(JSON.stringify(v), (k, x) => (x && x['.sv'] === 'timestamp' ? now : x));
let logN = 0;
const store = {
  get: async p => { const [o, k] = dig(p); return o ? clone(o[k]) : null; },
  put: async (p, v) => { const [o, k] = dig(p, true); o[k] = resolve(v); },
  post: async (p, v) => { const [o] = dig(p + '/x', true); o['log' + ++logN] = resolve(v); },
  remove: async p => { const [o, k] = dig(p); if (o) delete o[k]; },
  whoIs: async (uid, token) => (TOKENS[token] && TOKENS[token][0] === uid ? TOKENS[token][1] : null),
};

// ---------- The server ----------
let now = Date.UTC(2026, 11, 8, 12);
const httpServer = http.createServer();
const io = new Server(httpServer);
const logs = [];
const ledger = attachArcadeLedger(io, { store, fetchTable: async () => table, now: () => now, log: (t, m) => logs.push(m) });

// ---------- The browser client, as the game page loads it ----------
function client(uid, tok, claim) {
  const window = { ARCADE_CONFIG: { relayUrl: '' }, WebSocket };
  const Online = { enabled: true, Auth: { ready: async () => tok } };
  const Arcade = { profile: () => ({ id: uid }) };
  const src = fs.readFileSync(path.join(ROOT, 'games/getaway-city/ledger.js'), 'utf8');
  return (url) => {
    window.ARCADE_CONFIG.relayUrl = url;
    const L = new Function('window', 'Online', 'Arcade', 'WebSocket', 'setTimeout', src + '\nreturn GCLedger;')(window, Online, Arcade, WebSocket, setTimeout);
    const seen = { wiped: null };
    L.start(() => claim, { wiped: r => { seen.wiped = r; } });
    return Object.assign(L, { seen });
  };
}

httpServer.listen(0, '127.0.0.1', async () => {
  const url = `http://127.0.0.1:${httpServer.address().port}`;
  try {
    // A player with a believable score signs in: it carries over.
    const A = client('ALICEaaaaaaaaaaa', 'tok-alice', { world: 'city', story: 0, side: 0 })(url);
    ok(await until(() => A.status() === 'live'), 'Alice connects');
    ok(A.total() === 5000, `her old board score carries over ($${A.total()})`);

    // Honest payouts count; the board is written by the server.
    A.earn('pizza', 80, 'city');
    ok(await until(() => A.total() === 5080), 'a pizza delivery counts ($5,080)');
    now += 2000; A.earn('pizza', 80, 'city');
    ok(await until(() => A.total() === 5160), 'and another, two seconds later');
    await ledger.flush();
    ok(db.scores['getaway-city'].ALICEaaaaaaaaaaa.score === 5160, 'the server wrote $5,160 to the board');

    // A heist pays once per crack the server saw, within its reward.
    now += 5000; A.earn('heist', 900, 'city', 0);
    await wait(150);
    ok(A.total() === 5160, 'a heist payout with no crack before it is not counted');
    A.earn('crack', 0, 'city', 0); now += 60000; A.earn('heist', 900, 'city', 0);
    ok(await until(() => A.total() === 6060), 'crack, then the Corner Store pays $900');
    ok(!A.seen.wiped, 'nothing so far looks like cheating');

    // The user's example: re-cracking the Airport straight after it paid.
    now += 1000; A.earn('crack', 0, 'city', 5); now += 90000; A.earn('heist', 50000, 'city', 5);
    ok(await until(() => A.total() === 56060), 'the Airport Bullion Run pays $50,000');
    now += 60000; A.earn('crack', 0, 'city', 5);
    ok(await until(() => A.seen.wiped), `cracking it again a minute later wipes the score ("${A.seen.wiped}")`);
    await ledger.flush();
    ok(!db.scores['getaway-city'].ALICEaaaaaaaaaaa, 'her board entry is gone');
    ok(Object.values(db.cheatlog || {}).some(e => e.uid === 'ALICEaaaaaaaaaaa' && e.score === 56060), 'the cheat log has her, with the $56,060 that was wiped');

    // After a wipe the account carries on from $0.
    now += 5000; A.earn('pizza', 80, 'city');
    ok(await until(() => A.total() === 80), 'new earnings count again from $0');

    // Amounts: more than a source can ever pay.
    now += 60000; A.earn('fare', 15000, 'city');
    ok(await until(() => A.total() === 0), 'a $15,000 taxi fare wipes it (fares top out under $1,800)');

    // Worlds: a Port Sol heist reported from the city.
    now += 60000; A.seen.wiped = null; A.earn('crack', 0, 'city', 8);
    ok(await until(() => A.seen.wiped && /Tidewater|port/i.test(A.seen.wiped)), `a Port Sol vault cracked in the city wipes it ("${A.seen.wiped}")`);

    // Same payout twice in a second.
    now += 60000; A.seen.wiped = null; A.earn('boost', 9000, 'city'); now += 1000; A.earn('boost', 9000, 'city');
    ok(await until(() => A.seen.wiped && /twice/.test(A.seen.wiped)), `two car boosts a second apart wipe it ("${A.seen.wiped}")`);

    // A 1,000-trillion board score is wiped the moment that player connects.
    const H = client('HACKERhhhhhhhhhh', 'tok-hacker', { world: 'city', story: 0, side: 0 })(url);
    ok(await until(() => H.status() === 'live'), 'the 1,000-trillion player connects');
    ok(H.total() === 0 && !db.scores['getaway-city'].HACKERhhhhhhhhhh, 'their score is wiped on sight');

    // Someone else's token doesn't work.
    const F = client('ALICEaaaaaaaaaaa', 'tok-bob', { world: 'city', story: 0, side: 0 })(url);
    await wait(300);
    ok(F.status() !== 'live', 'signing in as Alice with Bob\'s token is refused');

    // Story chapters: in order counts, a repeat doesn't, one done offline is skipped over.
    const B = client('BOBbbbbbbbbbbbbb', 'tok-bob', { world: 'city', story: 2, side: 0 })(url);
    ok(await until(() => B.status() === 'live'), 'Bob connects at chapter 3');
    now += 60000; B.earn('story', table.story[2].reward, 'city', 2);
    ok(await until(() => B.total() === table.story[2].reward), 'chapter 3 counts');
    now += 60000; B.earn('story', table.story[2].reward, 'city', 2);
    await wait(150);
    ok(B.total() === table.story[2].reward && !B.seen.wiped, 'chapter 3 again is not counted (not a wipe: a reset save does that)');

    // A moderator deletes Bob's board entry: the server starts his total over.
    await ledger.flush();
    delete db.scores['getaway-city'].BOBbbbbbbbbbbbbb;
    now += 60000; B.earn('pizza', 80, 'city');
    await until(() => B.total() === table.story[2].reward + 80 || B.total() === 80);
    await ledger.flush();
    ok(await until(() => B.total() === 80), 'Bob\'s game hears the new total');
    ok((db.scores['getaway-city'].BOBbbbbbbbbbbbbb || {}).score === 80, `after a moderator deletes it, the board restarts ($${(db.scores['getaway-city'].BOBbbbbbbbbbbbbb || {}).score})`);

    // A second tab takes over; the first stops sending.
    const B2 = client('BOBbbbbbbbbbbbbb', 'tok-bob', { world: 'city', story: 3, side: 0 })(url);
    ok(await until(() => B2.status() === 'live' && B.status() !== 'live'), 'a second tab takes over from the first');
  } catch (e) {
    console.error(e); fails++;
  }
  console.log(fails ? `\n${fails} failed` : '\nall good');
  io.close(); httpServer.close();
  process.exit(fails ? 1 : 0);
});
