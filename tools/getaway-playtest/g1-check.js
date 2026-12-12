/* Checks the street-heat and Shady Deliveries systems headless:
   node tools/getaway-playtest/g1-check.js */
const { load } = require('./harness');
const g = load({ seed: 7 });
const gc = g.gc, fails = [];
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) fails.push(msg); };
const run = (sec, dt = 1 / 60) => { for (let t = 0; t < sec; t += dt) if (!g.step(dt)) g.close(); };
const P = gc.player, S = () => gc.s;
const dropCops = () => { for (let i = gc.cars.length - 1; i >= 0; i--) if (gc.cars[i].role === 'cop') gc.cars.splice(i, 1); gc.officers.length = 0; };
run(1);

// Dot's Back Alley exists and offers three jobs.
const dot = gc.markers.find(m => m.kind === 'fixer');
ok(!!dot, 'fixer marker placed');
P.x = dot.x; P.y = dot.y + 120; run(0.2);
gc.fixerPanel(dot);
ok(g.panel && /Dot/.test(g.panel.title), 'fixer panel opens');
g.close();
const offers = gc.makeShadyOffers(dot);
ok(offers.length === 3 && offers.every(o => o.pay > 0 && o.timer > 0), 'three paid offers');

// A plain delivery: go to the drop and get paid.
const plain = { ...offers[0], hot: false, heavy: false };
const cash0 = S().cash, rep0 = S().rep || 0;
gc.startShady(dot, plain);
ok(gc.mission && gc.mission.kind === 'shady', 'shady mission started');
P.x = plain.drop.x; P.y = plain.drop.y; run(0.3);
ok(!gc.mission, 'delivery completes at the drop');
ok(S().cash > cash0 && S().rep === rep0 + 1 && S().inv[plain.item] >= 1, `paid cash, rep and a ${plain.item}`);

// A hot one: starts a star, and the buyer refuses while you're wanted.
const hot = { ...gc.makeShadyOffers(dot)[2], hot: true };
gc.startShady(dot, hot);
ok(gc.stars >= 1, 'hot crate brings a star');
P.x = hot.drop.x; P.y = hot.drop.y; run(0.3);
ok(gc.mission && gc.mission.kind === 'shady', 'buyer refuses while wanted');
run(hot.timer + 2);
ok(!gc.mission || gc.mission.kind !== 'shady', 'shady job times out');
for (let i = 0; i < 200 && gc.stars; i++) { dropCops(); run(0.5); }
ok(!gc.stars, 'lost the heat');

// Items: Turbo Soda makes you faster on foot.
gc.giveItem('soda'); gc.giveItem('bandage');
g.close();
// Down the middle of a road, so nothing is in the way.
const road = () => { P.x = 3 * gc.consts.P + gc.consts.R / 2; P.y = 3 * gc.consts.P + gc.consts.R / 2 + 200; P.a = Math.PI / 2; };
gc.setInput({ x: 0, y: 1 });
road(); let x0 = P.y; run(1); const base = Math.abs(P.y - x0);
gc.useItem('soda'); g.close();
road(); x0 = P.y; run(1); const fast = Math.abs(P.y - x0);
gc.setInput(null);
ok(gc.buffs.soda > 0 && fast > base * 1.2, `soda speeds you up (${base.toFixed(0)} → ${fast.toFixed(0)} px/s)`);

// Props: grab and throw.
run(2);
const pr = gc.props.find(p => p.z <= 0);
ok(!!pr, `props spawn (${gc.props.length})`);
if (pr) {
  P.x = pr.x; P.y = pr.y; run(0.05);
  gc.grabOrThrow();
  ok(gc.carried === pr, 'picked up a prop');
  gc.grabOrThrow();
  run(0.05);
  ok(!gc.carried && (pr.z > 0 || Math.hypot(pr.vx, pr.vy) > 0), 'threw it');
}

// Foot officers: at 3 stars, a cruiser that pulls up drops an officer, who busts you.
g.close();
gc.addStars(3);
const cop = gc.makeCar('police', P.x + 120, P.y, 0, 'cop');
run(0.2);
ok(gc.officers.length >= 1, `officer got out (${gc.officers.length})`);
const n0 = g.panels.length;
for (let i = 0; i < 900 && !g.overlayOpen; i++) g.step(1 / 60);
ok(g.panels.length > n0 && /Busted/.test(g.panel ? g.panel.title : ''), 'officers bust a player standing still');
g.close();

// Roadblock: 5 stars, a fast car on a straight road, seen.
const { P: Pp, R } = gc.consts;
P.x = 2 * Pp + R / 2 + 10; P.y = 8 * Pp + R / 2 + 20;
const car = gc.makeCar('sports', P.x, P.y, 0, 'parked');
gc.enterNearest();
ok(gc.player.car === car, 'in a car');
gc.addStars(5);
car.vx = 300; car.vy = 0; car.a = 0;
gc.makeCar('police', P.x - 150, P.y, 0, 'cop');
gc.setInput({ y: -1 });
for (let i = 0; i < 240 && !gc.spikes.length; i++) run(1 / 60);
ok(gc.spikes.length >= 1, `roadblock with spikes placed (seen=${gc.seen})`);
ok(gc.cars.filter(c => c.block).length === 2, 'two cruisers across the road');
gc.setInput(null);
if (gc.spikes.length) {
  const k = gc.spikes[0];
  if (k.horiz) { car.x = k.x - 40; car.y = k.y; car.vx = 300; car.vy = 0; car.a = 0; }
  else { car.x = k.x; car.y = k.y - 40; car.vx = 0; car.vy = 300; car.a = Math.PI / 2; }
  run(0.4);
  ok(car.flat, 'spikes flatten the tyres');
  gc.useItem('bandage');
  ok(!car.flat, 'a patch fixes the flat');
}

// Subway: wanted, unseen but not long enough: it waits, then opens by itself.
g.close();
gc.exitCar(true);
const st = gc.stations[0];
dropCops(); gc.spikes.length = 0;
gc.addStars(3);
P.x = st.x; P.y = st.y;
run(0.1);
ok(!!gc.metroBlock() && gc.metroWait, `metro waits right after a crime: "${gc.metroBlock()}"`);
let opened = false;
for (let i = 0; i < 60 * 14 && !opened; i++) {
  dropCops();
  if (!g.step(1 / 60)) opened = /🚇/.test(g.panel.title);
}
ok(opened, `ticket window opened by itself after ${gc.unseenT.toFixed(1)} s unseen`);
const cash1 = S().cash, fare = gc.metroFare(), had = gc.stars;
ok(fare === gc.consts.METRO_FARE + 40 * had, `fare scales with stars ($${fare} at ${had}★)`);
g.close();
const M = gc.consts.METRO, dest = gc.stations[2];
const until = (cond, sec) => { for (let t = 0; t < sec && !cond(); t += 1 / 60) if (!g.step(1 / 60)) g.close(); return cond(); };
ok(gc.buyTicket(st, dest), 'bought a ticket');
ok(gc.area && gc.area.kind === 'metro' && S().cash === cash1 - fare, `down on the platform, $${fare} paid`);
ok(gc.area.tr.st === 'due' && !gc.inTrain(gc.area.px, gc.area.py), 'no train yet, standing on the platform');
// You can't walk onto the track.
gc.area.px = 500; gc.area.py = 150;
run(1.2, 1 / 60); gc.setInput({ y: -1 }); run(1); gc.setInput(null);
ok(gc.area.py > M.EDGE, `the platform edge stops you (y ${gc.area.py.toFixed(0)})`);
ok(until(() => gc.area.tr.st === 'open', 20), `the train pulled in and opened its doors (${gc.metroDoors(gc.area.tr).length} doors)`);
ok(gc.stars === had, 'the heat waits while you are underground');
// Walk in through the nearest door.
{ const A = gc.area, dx = gc.metroDoors(A.tr).sort((a, b) => Math.abs(a - A.px) - Math.abs(b - A.px))[0]; A.px = dx; A.py = 150; }
gc.setInput({ y: -1 }); run(0.9); gc.setInput(null);
ok(gc.inTrain(gc.area.px, gc.area.py), `boarded (at y ${gc.area.py.toFixed(0)})`);
ok(until(() => gc.area.tr.st === 'leaving', 5) && gc.area.aboard, 'doors closed behind you and the train pulled out with you on it');
const trainX0 = gc.area.tr.x;
run(2);
ok(gc.area && gc.area.tr.x > trainX0 + 200 && gc.inTrain(gc.area.px, gc.area.py), 'riding along: the train moves and carries you');
ok(until(() => gc.area && gc.area.load, 8), 'the view out of the window, then the loading screen');
ok(until(() => !gc.area, 5), 'arrived');
ok(Math.hypot(P.x - dest.x, P.y - dest.y) < 60, `up the stairs at ${dest.name}`);
ok(gc.stars === Math.floor(had / 3) && S().cash === cash1 - fare, `${had} stars → ${gc.stars} after the ride`);

// Missing the train: two minutes with the doors open, then it goes without you. The stairs refund the fare.
for (let i = 0; i < 200 && gc.stars; i++) { dropCops(); run(0.5); }
const cash2 = S().cash, fare2 = gc.metroFare();
ok(gc.buyTicket(dest, st) && S().cash === cash2 - fare2, 'second ticket');
ok(until(() => gc.area.tr.st === 'open', 20), 'train in');
run(M.T_DWELL - 3);
ok(gc.area.tr.st === 'open', 'doors still open just under two minutes later');
ok(until(() => gc.area.tr.st === 'leaving', 6) && !gc.area.aboard, 'after 120 s the doors closed and it left without you');
ok(until(() => gc.area.tr.st === 'due', 10) && gc.area.missed === 1, 'gone, and the next one is due');
gc.area.px = M.PW / 2; gc.area.py = M.PH - 40;
gc.setInput({ y: 1 }); run(1); gc.setInput(null);
ok(!gc.area && S().cash === cash2, 'back up the stairs, fare refunded');

// The pockets panel renders.
gc.invPanel('stats');
ok(g.panel && /Stats/.test(g.panel.title), 'stats panel opens');
g.close();
run(2);

// The platform, the train and the ride draw without errors in both views (on stand-in canvases).
{
  const h = load({ seed: 9, gl: true }), q = h.gc, from = q.stations[0], to = q.stations[1];
  let frames = 0, err = null;
  const go = (sec, fn) => { for (let t = 0; t < sec; t += 1 / 60) { if (!h.step(1 / 60)) h.close(); fn && fn(); if (Math.round(t * 60) % 6 === 0) { try { h.frame(); frames++; } catch (e) { err = err || e; } } } };
  h.step(1 / 60);
  q.buyTicket(from, to);
  for (const view of ['classic', '3d']) {
    if (!q.area) q.buyTicket(from, to);
    go(0.2);
    if (view === '3d') { h.key('keydown', 'KeyV'); h.key('keyup', 'KeyV'); }
    go(14);                                    // due, arriving, doors open
    const A = q.area, dx = q.metroDoors(A.tr)[2]; A.px = dx; A.py = 150;
    go(1, () => q.setInput({ y: -1 }));
    q.setInput(null);
    go(14);                                    // closing, the ride, loading, arrival
  }
  ok(!err, `platform and ride drawn in both views${err ? ': ' + err.stack.split('\n').slice(0, 3).join(' / ') : ''}`);
  ok(frames > 300 && !q.area, `${frames} frames, both rides arrived`);
}

console.log(fails.length ? `${fails.length} FAILED` : 'ALL OK');
process.exit(fails.length ? 1 : 0);
