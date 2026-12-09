/* Checks Getaway City's Act 2 headless: property, the ferry to Port Sol, the rocket to the Moon,
   story chapters 8-14, PvP bounties and the stamina fix.
     node tools/getaway-playtest/act2-check.js */
const { load } = require('./harness');
const fails = [];
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) fails.push(msg); };
const runOn = g => (sec, dt = 1 / 60) => { for (let t = 0; t < sec; t += dt) if (!g.step(dt)) g.close(); };
const dropCops = gc => { for (let i = gc.cars.length - 1; i >= 0; i--) if (gc.cars[i].role === 'cop') gc.cars.splice(i, 1); gc.officers.length = 0; };
function loseHeat(gc, run) { for (let i = 0; i < 400 && gc.stars; i++) { dropCops(gc); run(0.5); if (i === 120) gc.clearStars("test"); } }
const at = (gc, kind) => { const m = gc.markerOf(kind); gc.player.car = null; gc.player.x = m.x; gc.player.y = m.y; };
const away = (gc, kind) => { const m = gc.markerOf(kind); gc.player.car = null; gc.player.x = m.x; gc.player.y = m.y + 300; };
// Start a chapter from the world's story marker.
function startChapter(g, gc, run) { away(gc, 'story'); run(0.2); gc.storyPanel(); g.press(); return gc.mission; }

const beatBoss = (gc, run) => { run(0.2); const st = gc.mission.steps[gc.mission.i]; ok(st.t === 'boss' && st.mob, `boss appears: ${st.mob && st.mob.boss}`); gc.hurtMob(st.mob, 1e6); run(0.2); };

// ---------- City ----------
let g = load({ seed: 3 }), gc = g.gc, run = runOn(g);
run(1);
ok(gc.WORLD_ID === 'city' && gc.markerOf('realty') && gc.markerOf('ferry'), 'city has a realty office and a ferry pier');
ok(gc.kaneDoor, "Kane's house still there");

// Stamina: sprint until winded, can't sprint, then it comes back.
{
  const P = gc.player; P.car = null; at(gc, 'hideout'); P.y += 60;
  gc.setInput({ x: 1, y: 0, boost: true });
  let winded = false, t = 0;
  for (; t < 15 && !winded; t += 1 / 60) { run(1 / 60); winded = P.winded; }
  ok(winded && t > 4, `sprint runs dry after ${t.toFixed(1)} s and you're winded`);
  run(0.5);
  ok(!gc.sprinting, 'no sprinting while winded, even holding Shift');
  for (t = 0; t < 10 && P.winded; t += 1 / 60) run(1 / 60);
  ok(!P.winded && t > 1, `breath back after ${t.toFixed(1)} s`);
  gc.setInput(null);
}

// Property: buy, earn into the till, collect.
gc.s.cash = 1e6;
ok(!gc.buyProp('beach'), "can't buy a Port Sol property from the city");
ok(gc.buyProp('wash') && gc.hasProp('wash'), 'bought the car wash');
run(120);
ok(gc.s.till > 70 && gc.s.till < 90, `till filled to ${gc.s.till.toFixed(0)} after 2 min at $40/min`);
const c0 = gc.s.cash; gc.collectTill(0, 0);
ok(gc.s.cash - c0 > 70, 'collected the rent');
run(60 * 40);
ok(Math.round(gc.s.till) === 40 * 30, 'till caps at 30 minutes of income');

// Chapter 8 then 9 (story starts at 7 for this test).
gc.s.story = 7;
let m = startChapter(g, gc, run);
ok(m && m.kind === 'story' && m.ch.title === 'Headlines', 'chapter 8 starts at the diner');
run(0.2); // already owns a property
ok(gc.mission && gc.mission.i === 1, 'property step done');
at(gc, 'story'); run(0.3);
ok(gc.s.story === 8 && !gc.mission, 'chapter 8 complete');

g.close();
m = startChapter(g, gc, run);
ok(m && m.ch.title === 'Ferry Tickets', 'chapter 9 starts');
const st = m.steps[0];
ok(st.carRef && st.carRef.type === 'beast', 'a Bulldog 4x4 to steal');
gc.player.x = st.carRef.x; gc.player.y = st.carRef.y; gc.enterNearest(); run(0.2);
loseHeat(gc, run);
const dock = gc.markerOf('docks'); st.carRef.x = dock.x; st.carRef.y = dock.y; st.carRef.vx = st.carRef.vy = 0; run(0.3);
ok(gc.s.story === 9, 'chapter 9 complete: the ferry opens');

// The ferry.
gc.exitCar(true); run(0.1); g.close();
gc.ferryPanel(gc.markerOf('ferry'));
ok(/Port Sol/.test(g.panel.title), 'ferry offers Port Sol');
const pk = gc.s.pkgs.length;
g.press();
ok(gc.travelling && gc.travelling.to === 'port', 'boarded');
ok(g.store['getaway:save'].world === 'port' && g.store['getaway:save'].arrive === 'ferry', 'save says Port Sol, arriving by ferry');
let save = g.store['getaway:save'];

// ---------- Port Sol ----------
g = load({ seed: 4, save }); gc = g.gc; run = runOn(g);
run(1);
ok(gc.WORLD_ID === 'port', 'loaded Port Sol');
const pier = gc.markerOf('ferry');
ok(Math.hypot(gc.player.x - pier.x, gc.player.y - pier.y) < 80, 'arrived at the pier');
for (const k of ['hideout', 'police', 'paint', 'dealer', 'pizza', 'taxi', 'race', 'guns', 'pawn', 'courier', 'tow', 'docks', 'story', 'rocket', 'realty', 'metro']) ok(!!gc.markerOf(k), `Port Sol has a ${k}`);
ok(gc.markers.filter(x => x.kind === 'heist').map(x => x.heist).join() === '6,7,8', 'Port Sol heists 6-8');
ok(gc.packages.length === 60 && gc.s.pkgs.length === 0, 'Port Sol has its own 60 seashells');
ok(gc.kaneDoor === null && gc.doors.length > 20, 'houses and shops to rob');
ok(gc.RACE.length === 14 && gc.RACE.every(p => !gc.inBuilding(p.x, p.y)), 'coast race route is on roads');
gc.s.pkgs.push(0);
gc.s.cash = 1e6;
ok(gc.saveView().pkgs.length === pk, "the city's packages are kept for when you go back");
ok(gc.buyProp('berth'), 'bought the marina berth');
// Chapter 10.
m = startChapter(g, gc, run);
ok(m && m.ch.title === 'New Port, New Rules', 'chapter 10 starts at the Lighthouse Cafe');
gc.s.holdups++; run(0.2); loseHeat(gc, run); run(0.2);
at(gc, 'story'); run(0.3);
ok(gc.s.story === 10, 'chapter 10 complete');
// Chapter 11 needs the yacht vault.
g.close(); away(gc, 'story'); gc.storyPanel();
ok(/Marina/.test(g.panel.html), 'chapter 11 asks for the yacht vault first');
g.close(); gc.s.heistDone[6] = 1;
m = startChapter(g, gc, run);
ok(m && m.ch.title === 'Salt and Sirens' && gc.stars >= 3, 'chapter 11: patrols incoming');
loseHeat(gc, run); beatBoss(gc, run); at(gc, 'story'); run(0.3);
ok(gc.s.story === 11, 'chapter 11 complete');
// Rocket locked until 13.
g.close(); gc.rocketPanel(gc.markerOf('rocket'));
ok(/Authorized/.test(g.panel.html), 'rocket locked before the story gets there');
g.close();
gc.s.story = 12; gc.s.guns = { pistol: 30 };
m = startChapter(g, gc, run);
ok(m && m.ch.title === 'Liftoff' && gc.stars >= 4, 'chapter 13: four-star chase');
loseHeat(gc, run);
ok(!gc.stars, 'lost the chase');
at(gc, 'rocket'); run(0.3);
ok(gc.s.story === 13 && gc.travelling && gc.travelling.to === 'moon', 'chapter 13 launches the rocket');
save = g.store['getaway:save'];
ok(save.world === 'moon', 'save says the Moon');

// ---------- The Moon ----------
g = load({ seed: 5, save }); gc = g.gc; run = runOn(g);
run(1);
ok(gc.WORLD_ID === 'moon', 'loaded the Moon');
ok(gc.cars.some(c => c.type === 'rover'), 'a rover is waiting');
gc.addStars(5, 'test');
ok(gc.stars === 0, 'no police on the Moon');
ok(gc.doors.length === 0, 'nothing to burgle');
// Low gravity: a ramp sends you a long way.
{
  const r = gc.ramps[0], car = gc.makeCar('rover', r.x - Math.cos(r.a) * 10, r.y - Math.sin(r.a) * 10, r.a, 'parked');
  gc.player.x = car.x; gc.player.y = car.y; gc.enterNearest();
  car.vx = Math.cos(r.a) * 320; car.vy = Math.sin(r.a) * 320; car.x = r.x; car.y = r.y;
  gc.checkRamps(car);
  let air = 0; while (car.z > 0 || car.vz > 0) { run(1 / 60); air += 1 / 60; if (air > 10) break; }
  ok(air > 2, `moon jump: ${air.toFixed(1)} s of air`);
  gc.exitCar(true);
}
// Chapter 14.
gc.s.story = 13;
const s0 = gc.s.stunts.length;
m = startChapter(g, gc, run);
ok(m && m.ch.title === 'Sea of Tranquility', 'chapter 14 starts at Mission Control');
for (const p of gc.packages.filter(p => !gc.s.pkgs.includes(p.id)).slice(0, 5)) { gc.player.x = p.x; gc.player.y = p.y; run(0.1); }
ok(gc.mission && gc.mission.i === 1, 'five moon rocks found');
gc.s.stunts.push(gc.ramps.find(r => !gc.s.stunts.includes(r.id)).id); run(0.1);
ok(gc.mission && gc.mission.i === 2, 'stunt done');
beatBoss(gc, run);
at(gc, 'hideout'); run(0.3);
ok(gc.s.story === 14 && g.flags.has('getaway-story2'), 'Act 2 finished');
ok(gc.worldProgress().length >= 4, 'Moon checklist');
// Fly home.
g.close(); gc.rocketPanel(gc.markerOf('rocket')); g.press();
ok(g.store['getaway:save'].world === 'port', 'return flight to Port Sol');

// ---------- PvP ----------
g = load({ seed: 6 }); gc = g.gc; run = runOn(g); run(1);
const foe = { name: 'Rival', x: 0, y: 0 };
gc.s.cash = 5000;
gc.addStars(3, 'test');
gc.onPvp(foe, 'pvp-tag', {});
ok(gc.stars === 3 && !g.panel, 'PvP off: tags are ignored');
gc.setPvp(true);
ok(gc.bountyOf() === 900, 'a 3-star bounty is $900');
gc.onPvp(foe, 'pvp-tag', {});
ok(g.panel && /Rival caught you/.test(g.panel.html) && gc.s.cash === 4100 && !gc.stars, 'tagged: busted by the player, paid the bounty');
g.close();
const c1 = gc.s.cash;
gc.onPvp(foe, 'pvp-paid', { n: 1e9 });
ok(gc.s.cash - c1 === 2400, 'bounty payout is capped');
gc.onPvp(foe, 'pvp-paid', { n: 900 });
ok(gc.s.cash - c1 === 2400, 'payouts are rate-limited');
ok(gc.setDuty(true) && gc.s.pvpCop && gc.player.car && gc.player.car.type === 'police', 'on duty with an Interceptor');
gc.addStars(1, 'test'); run(0.1);
ok(!gc.s.pvpCop, 'breaking the law takes your badge');

console.log(fails.length ? `\n${fails.length} FAILED` : '\nall good');
process.exit(fails.length ? 1 : 0);
