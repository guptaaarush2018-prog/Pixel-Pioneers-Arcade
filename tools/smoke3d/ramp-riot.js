/* Ramp Riot, headless: the park heightfield, the mega ramp launch, flips/spins/rolls being
   counted and banked on a clean landing, a crash losing the jump, rings and crates, and a full
   jam session ending with a score.  node tools/smoke3d/ramp-riot.js */
const { load } = require('./harness');
const fails = [];
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails.push(m); };

function boot(storage = {}) {
  return load({ scripts: ['games/ramp-riot/game.js'], storage, arcade: { countPlay() {}, getBest: () => 0 } });
}
const finite = c => Number.isFinite(c.x + c.y + c.z + c.v.x + c.v.y + c.v.z + c.q.x + c.q.y + c.q.z + c.q.w);

// Heightfield sanity.
{
  const g = boot(), R = g.win.__rr;
  g.run(0.3);
  ok(R.state === 'menu' && !g.errors.length, `menu loads (${g.errors.map(e => e.message).join('; ') || 'clean'})`);
  ok(Math.abs(R.H(0, 78) - 24) < 0.01, `mega deck is 24 m (${R.H(0, 78).toFixed(2)})`);
  ok(R.H(0, 2) > 4, `mega kicker lip ${R.H(0, 2).toFixed(2)} m`);
  ok(Math.abs(R.H(-19, 40) - R.H(-19, 41)) < 0.5 && R.H(-19, 60) > 15, `access road climbs (${R.H(-19, 20).toFixed(1)} → ${R.H(-19, 60).toFixed(1)})`);
  ok(R.H(60, -45) < -6, `bowl dips (${R.H(60, -45).toFixed(2)})`);
  ok(R.H(92, 0) > 8, `quarter pipe rises (${R.H(92, 0).toFixed(2)})`);
  let nan = false, max = -99, min = 99;
  for (let x = -93; x <= 93; x += 0.5) for (let z = -93; z <= 93; z += 0.5) { const h = R.H(x, z); if (!Number.isFinite(h)) nan = true; max = Math.max(max, h); min = Math.min(min, h); }
  ok(!nan, `heightfield finite (range ${min.toFixed(1)}..${max.toFixed(1)})`);
  // Rings must be above the ground and reachable-ish (under 20 m over the surface).
  const bad = R.rings.filter(r => r.y - R.H(r.x, r.z) < 2 || r.y - R.H(r.x, r.z) > 20);
  ok(!bad.length, `rings float sensibly (${bad.map(r => r.i).join(',') || 'all fine'})`);
}

// The mega ramp: hold W from the deck and see how far it throws you.
function megaRun(carIdx, airKeys = [], holdFrom = 0.25, holdFor = 99) {
  const g = boot({ 'rampriot:save': { car: carIdx, done: {} } }), R = g.win.__rr;
  g.run(0.2);
  R.startRun('free');
  g.key('KeyW', true);
  let air = 0, maxY = 0, launched = false, landed = false, crash = false, pressed = false, released = false, nan = false, landX = 0, landZ = 0, trickScore = null;
  const c = R.car;
  g.run(14, 1 / 60, () => {
    if (!finite(c)) nan = true;
    if (!c.ground && c.crashT <= 0 && c.z < 12) { launched = true; air = Math.max(air, c.airT); maxY = Math.max(maxY, c.y); }
    if (launched && !pressed && c.airT > holdFrom) { g.key('KeyW', false); for (const k of airKeys) g.key(k, true); pressed = true; }
    if (pressed && !released && c.airT > holdFrom + holdFor) { for (const k of airKeys) g.key(k, false); released = true; }
    if (launched && c.crashT > 0) crash = true;
    if (launched && c.ground && !landed) { landed = true; landX = c.x; landZ = c.z; trickScore = R.stats.best; return false; }
    if (crash) return false;
  });
  for (const k of airKeys) g.key(k, false);
  return { g, R, air, maxY, launched, landed, crash, nan, landX, landZ, trickScore };
}
for (const [i, name] of [[0, 'buggy'], [1, 'monster'], [2, 'rocket']]) {
  const r = megaRun(i);
  ok(!r.nan && !r.g.errors.length, `${name}: clean physics (${r.g.errors.map(e => e.message).join('; ') || 'ok'})`);
  ok(r.launched && r.air > 1.5, `${name}: mega ramp gives ${r.air.toFixed(2)} s of air, ${r.maxY.toFixed(1)} m high`);
  ok(r.landed && !r.crash, `${name}: lands clean with no input at z=${r.landZ.toFixed(1)} (landing ramp is z -17..-56)`);
}

// Find how long to hold S to get one backflip: try several durations and keep the best clean one.
{
  let got = null;
  for (const hold of [0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5]) {
    const r = megaRun(0, ['KeyS'], 0.15, hold);
    const done = r.R.save.done;
    console.log(`     hold S ${hold}s: ${r.crash ? 'crash' : r.landed ? `landed, best jump ${r.trickScore}` : 'no landing'}${done.megaflip ? ' · megaflip ✔' : ''}`);
    if (r.landed && !r.crash && done.megaflip) { got = { hold, r }; break; }
  }
  ok(!!got, `a held backflip off the mega ramp lands and completes the challenge${got ? ` (hold ${got.hold}s, ${got.r.trickScore} pts)` : ''}`);
  if (got) ok(got.r.g.flags.has('ramp-riot-backflip'), 'backflip flag set');
}
// A spin: hold D in the air.
{
  let best = 0, clean = false;
  for (const hold of [0.9, 1.1, 1.3, 1.6]) {
    const r = megaRun(0, ['KeyD'], 0.15, hold);
    const d = r.R.describe(r.R.car.acc);
    if (r.landed && !r.crash) { clean = true; best = Math.max(best, r.trickScore || 0); }
    console.log(`     hold D ${hold}s: ${r.crash ? 'crash' : r.landed ? `landed, ${r.trickScore} pts` : 'no landing'}`);
  }
  ok(clean && best > 0, `a spin lands clean and scores (${best})`);
}
// A half flip must crash and bank nothing.
{
  const r = megaRun(0, ['KeyS'], 0.3, 99);
  // Holding S the whole way: lands at some random angle; force a guaranteed bad one instead.
  const g = boot(), R = g.win.__rr;
  g.run(0.2); R.startRun('jam');
  g.run(0.5);
  const c = R.car;
  R.placeCar(30, 60, 0, 12);
  c.ground = false; c.v.set(0, 0, 0); c.airT = 1.2; c.acc.set(Math.PI, 0, 0);
  c.q.setFromAxisAngle(new g.win.THREE.Vector3(1, 0, 0), Math.PI);
  const before = R.score;
  let crashed = false;
  g.run(2, 1 / 60, () => { if (c.crashT > 0) crashed = true; });
  ok(crashed, 'landing on the roof crashes');
  ok(R.score === before, `crash banks nothing (score ${before} → ${R.score})`);
  g.run(2);
  ok(c.crashT <= 0 && c.ground && finite(c), 'respawns upright after the wipeout');
  void r;
}

// Combo: chain hops with tricks; scripted perfect landings in a row should build the multiplier.
{
  const g = boot(), R = g.win.__rr, T = g.win.THREE;
  g.run(0.2); R.startRun('jam');
  g.run(0.5);
  const c = R.car;
  for (let i = 0; i < 4; i++) {
    R.placeCar(30 + i * 3, 60, 0, 14);
    c.ground = false; c.v.set(0, -1, 0); c.airT = 1.5; c.takeoffY = 0; c.maxY = 14;
    c.acc.set(-Math.PI * 2, 0, 0);
    c.q.identity();
    g.run(1.2);
  }
  ok(R.combo.mult >= 3, `back-to-back clean tricks build the combo (x${R.combo.mult}, score ${R.score})`);
  ok(R.score > 4000, 'combo tricks score');
  void T;
}

// Rings and crates.
{
  const g = boot(), R = g.win.__rr;
  g.run(0.2); R.startRun('jam'); g.run(0.3);
  const c = R.car, r0 = R.rings[3];
  R.placeCar(r0.x, r0.z, 0, r0.y - 0.8); c.ground = false;
  g.step();
  ok(R.stats.rings === 1, `flying through a ring collects it (${R.stats.rings})`);
  // Drive into the first crate stack.
  R.placeCar(30, -22, 0); c.v.set(0, 0, 20);
  g.key('KeyW', true);
  g.run(2);
  g.key('KeyW', false);
  ok(R.stats.crates >= 6, `driving into a stack smashes it (${R.stats.crates})`);
  ok(!g.errors.length, 'rings/crates clean');
}

// A whole jam session with a messy scripted rider: no errors, ends, posts a score.
{
  const g = boot(), R = g.win.__rr;
  g.run(0.2); R.startRun('jam');
  const keys = ['KeyW', 'KeyA', 'KeyD', 'KeyS', 'KeyQ', 'KeyE', 'ShiftLeft'];
  const held = {};
  let t = 0, nan = false, maxAir = 0;
  g.run(200, 1 / 30, dt => {
    t = dt;
    const c = R.car;
    if (!finite(c)) nan = true;
    maxAir = Math.max(maxAir, c.airT);
    const want = {};
    if (c.ground) { want.KeyW = true; want.KeyA = Math.sin(t * 0.7) > 0.6; want.KeyD = Math.sin(t * 0.7) < -0.6; want.ShiftLeft = c.nitro > 40; if (Math.random() < 0.01) g.tap('Space'); }
    else if (c.airT < 0.6) want.KeyS = true;
    for (const k of keys) if (!!held[k] !== !!want[k]) { g.key(k, !!want[k]); held[k] = !!want[k]; }
    if (R.state !== 'play') return false;
  });
  const fin = g.overlay.current;
  ok(!g.errors.length, `session clean (${g.errors.map(e => e.message).join('; ') || 'ok'})`);
  ok(!nan, 'no NaN during the session');
  ok(R.state === 'over' && fin && typeof fin.score === 'number', `session ends after ${t.toFixed(0)}s with score ${fin && fin.score} (${R.stats.tricks} tricks, ${R.stats.crashes} wipeouts, longest air ${maxAir.toFixed(1)}s)`);
}

console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed');
process.exit(fails.length ? 1 : 0);
