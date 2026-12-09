/* Checks Getaway City's shared chases headless: two games linked as online friends, each with its
   own police. The other player's cruisers and chopper show up as ghosts, hits on them go back to
   their owner, and crimes go out as news.
     node tools/getaway-playtest/shared-check.js */
const { load } = require('./harness');
const fails = [];
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) fails.push(msg); };

// Two fake friend connections that hand each other's messages over between steps.
const queue = [], sides = [], conns = [];
let maxState = 0, paused = false;
const fake = (i, them) => ({
  invite: () => null,
  create: opts => {
    sides[i] = opts;
    return conns[i] = {
      on: true, them, enabled: () => true, leave() { this.on = false; }, connect() {}, wire() {}, html: () => '',
      send: (name, data) => queue.push({ to: 1 - i, name, data: JSON.parse(JSON.stringify(data)) }),
      state: data => {
        const json = JSON.stringify(data);
        maxState = Math.max(maxState, json.length);
        if (!paused) queue.push({ to: 1 - i, state: JSON.parse(json) });
      },
    };
  },
});
// gl: B's screen is drawn now and then (onto stand-in canvases), in 3D and in Classic view, so the
// drawing code for ghosts, choppers, news and map blips runs too.
const A = load({ seed: 1, live: fake(0, 'Bea'), gl: true }), B = load({ seed: 2, live: fake(1, 'Al'), gl: true });
const a = A.gc, b = B.gc;
let hold = true;     // keep A from being busted while the test stands still
let steps = 0, frames = 0;
function run(sec, each) {
  for (let t = 0; t < sec; t += 1 / 60) {
    if (++steps % 20 === 0) { B.frame(); A.frame(); frames++; }
    if (steps % 600 === 0) B.key('keydown', 'KeyV'), B.key('keyup', 'KeyV');
    if (hold) a.bustT = 0;
    each && each();
    for (const g of [A, B]) if (!g.step(1 / 60)) { g.close(); g.step(1 / 60); }
    while (queue.length) {
      const m = queue.shift(), side = sides[m.to];
      if (!conns[m.to].on) continue;
      if (m.state) side.onState(m.state); else side.onEvent(m.name, m.data);
    }
  }
}

// Both on foot on the same street, a little apart.
const P = a.player, Q = b.player;
P.car = Q.car = null;
Q.x = P.x + 120; Q.y = P.y;
run(1);
ok(b.friend.net && Math.hypot(b.friend.x - P.x, b.friend.y - P.y) < 40, 'B sees A where A is');

// A's chase: B gets ghosts of A's cruisers.
a.addStars(3, 'test');
for (let k = 0; k < 4; k++) a.spawnCop();
run(4);
const aCops = a.cars.filter(c => c.role === 'cop' && !c.broken);
const ghosts = () => b.cars.filter(c => c.role === 'ghost');
ok(aCops.length >= 3, `A has ${aCops.length} cruisers on them`);
ok(ghosts().length >= Math.min(aCops.length, 8) && ghosts().length > 0, `B sees ${ghosts().length} of them as ghosts`);
const pairErr = Math.max(...ghosts().map(g => { const c = a.cars.find(c => c.nid === g.gid); return c ? Math.hypot(c.x - g.x, c.y - g.y) : 999; }));
ok(pairErr < 80, `ghosts track the real cruisers (worst gap ${pairErr.toFixed(0)} px)`);
ok(b.stars === 0, "A's chase doesn't make B wanted");
ok(maxState < 1900, `state stays under the relay's 2000-byte cap (biggest ${maxState})`);
ok(b.cars.filter(c => c.role === 'cop').length === 0, "B's own police didn't spawn");

// B shoots A's cruisers with a rifle.
b.s.guns = { rifle: 60, emp: 3 }; b.setGun('rifle');
const cash0 = b.s.cash, downs0 = b.s.copsDown || 0, broken0 = a.cars.filter(c => c.nid && c.broken && c.type === 'police').length;
let sawTracer = false, bMax = 0, aTold = false;
run(8, () => {
  bMax = Math.max(bMax, b.stars); b.bustT = 0;
  if (a.news.some(n => /Bea took out a cruiser/.test(n.text))) aTold = true;
  const g = ghosts().filter(g => !g.broken).sort((x, y) => Math.hypot(x.x - Q.x, x.y - Q.y) - Math.hypot(y.x - Q.x, y.y - Q.y))[0];
  // Walk up to it (onto open road, in sight) and face it.
  if (g && Math.hypot(g.x - Q.x, g.y - Q.y) > 90) for (let k = 0; k < 8; k++) {
    const x = g.x + Math.cos(k * Math.PI / 4) * 60, y = g.y + Math.sin(k * Math.PI / 4) * 60;
    if (!b.inBuilding(x, y, 10)) { Q.x = x; Q.y = y; break; }
  }
  if (g) Q.a = Math.atan2(g.y - Q.y, g.x - Q.x);
  b.setInput({ fire: true });
  if (a.tracers.length) sawTracer = true;
});
b.setInput({});
const broken1 = a.cars.filter(c => c.broken && (c.type === 'police' || c.type === 'riot')).length;
ok(broken1 > broken0, `B's shots wrecked ${broken1 - broken0} of A's cruisers in A's game`);
ok((b.s.copsDown || 0) > downs0, `B gets credit (${(b.s.copsDown || 0) - downs0} cruisers)`);
ok(b.s.cash > cash0, `B gets backup cash (+$${b.s.cash - cash0})`);
ok(bMax >= 2, `shooting a cop is a crime: B got to ${bMax} stars`);
ok(sawTracer, "A sees B's gunfire");
ok(aTold, 'A gets told who helped');
ok(ghosts().some(g => g.broken), 'wrecked cruisers stay as wrecks for B');

// B rams a cruiser of A's: it takes the hit in A's game, and B bounces off it.
{
  b.setGun(null);
  b.clearStars(); for (let i = b.cars.length - 1; i >= 0; i--) if (b.cars[i].role === 'cop' || b.cars[i].role === 'leaving') b.cars.splice(i, 1);
  a.addStars(2, 'test');
  a.spawnCop();
  run(2);
  const g = ghosts().filter(g => !g.broken).sort((x, y) => Math.hypot(x.x - P.x, x.y - P.y) - Math.hypot(y.x - P.x, y.y - P.y))[0];
  const real = g && a.cars.find(c => c.nid === g.gid);
  const hp0 = real ? real.hp : 0;
  // Meet it head-on, in front of where it's driving: from behind, a cruiser that happens to be
  // faster than B (it depends on where it spawned) only gets clipped.
  const ga = real && Math.hypot(real.vx, real.vy) > 20 ? Math.atan2(real.vy, real.vx) : g.a;
  const car = b.makeCar('beast', g.x + Math.cos(ga) * 90, g.y + Math.sin(ga) * 90, 0, 'parked');
  Q.x = car.x; Q.y = car.y; b.enterNearest();
  const pc = b.player.car;
  pc.a = Math.atan2(g.y - pc.y, g.x - pc.x); pc.vx = Math.cos(pc.a) * 420; pc.vy = Math.sin(pc.a) * 420;
  let closest = 999, shoved = 0;
  const v0 = real ? [real.vx, real.vy] : [0, 0];
  run(0.6, () => { if (real) shoved = Math.max(shoved, (real.vx - v0[0]) * Math.cos(pc.a) + (real.vy - v0[1]) * Math.sin(pc.a)); if (b.player.car) closest = Math.min(closest, Math.hypot(b.player.car.x - g.x, b.player.car.y - g.y)); });
  ok(real && real.hp < hp0, `ramming hurt A's cruiser in A's game (${hp0} -> ${real && Math.round(real.hp)})`);
  ok(shoved > 150, `and shoved it the way B was going (+${shoved.toFixed(0)} px/s)`);
  ok(closest > 20, `B's car bounced off it (closest ${closest.toFixed(0)} px)`);
  ok(b.stars >= 1, 'ramming a cop is a crime too');
  b.exitCar(true);
}

// A hits five stars: news for B, and A's chopper shows up for B.
b.clearStars(); for (let i = b.cars.length - 1; i >= 0; i--) if (b.cars[i].role === 'cop') b.cars.splice(i, 1);
a.addStars(5, 'test');
run(5);
ok(a.heli, 'A has a chopper');
ok(b.ghostHelis().length === 1, 'B sees it');
const gh = b.ghostHelis()[0];
ok(gh && Math.hypot(gh.sx - a.heli.sx, gh.sy - a.heli.sy) < 80, 'its spotlight is where A sees it');
ok(b.news.some(n => /Al is at 5 stars/.test(n.text)), 'B hears A hit five stars');
ok(b.alerts.length > 0, 'and gets a blip on the map');

// An EMP from B knocks A's chopper back and stops cruisers near B.
b.setGun('emp');
Q.x = a.heli.x + 100; Q.y = a.heli.y + 100;
const choppers0 = b.s.choppers || 0;
run(0.2, () => b.setInput({ fire: true }));
b.setInput({});
run(1);
ok(!a.heli, "B's EMP grounded A's chopper");
ok((b.s.choppers || 0) > choppers0, 'B gets the chopper credit');

// Crimes go out as news.
a.reportCrime('heist', 'City Bank');
run(0.1);
ok(b.news.some(n => /Al just cracked the City Bank/.test(n.text)), 'a heist makes the news');

// A stops sending: the ghosts fade out. A leaves: everything's gone.
for (let k = 0; k < 3; k++) a.spawnCop();
run(2);
ok(ghosts().length > 0, 'ghosts back for the new cruisers');
paused = true;
run(2);
ok(ghosts().length === 0 && b.ghostHelis().length === 0, 'no updates for 1.5 s: ghosts gone');
paused = false;
run(1);
conns[1].on = false;
run(0.2);
ok(ghosts().length === 0, 'leaving online clears every ghost');

ok(frames > 50, `${frames} frames drawn in both views without errors`);
console.log(fails.length ? `\n${fails.length} failed` : '\nall good');
process.exit(fails.length ? 1 : 0);
