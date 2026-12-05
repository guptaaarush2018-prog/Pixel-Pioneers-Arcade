/* Kart Kaboom, headless: solo battles on every arena and bot level with a scripted driver, then
   two browsers in one public lobby (an in-memory relay) to check everyone agrees on shields.
   node tools/smoke3d/kart-kaboom.js */
const { load } = require('./harness');
const fails = [];
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails.push(m); };

function makeBus() {
  const members = [], q = [];
  const bus = {
    authority: 0,
    flush() { while (q.length) q.shift()(); },
    join(name, h) {
      const slot = members.length;
      const names = new Map(members.map(m => [m.slot, m.name]));
      names.set(slot, name);
      const m = { slot, name, h, names };
      const others = () => members.filter(o => o !== m);
      const lobby = {
        get slot() { return slot; },
        get isAuthority() { return bus.authority === slot; },
        names,
        clock: () => 0,
        state: s => others().forEach(o => q.push(() => o.h.onState?.(slot, JSON.parse(JSON.stringify(s))))),
        world: w => others().forEach(o => q.push(() => o.h.onWorld?.(JSON.parse(JSON.stringify(w))))),
        send: (type, d) => others().forEach(o => q.push(() => o.h.onEvent?.(slot, type, JSON.parse(JSON.stringify(d))))),
        leave() {},
      };
      for (const o of members) { q.push(() => o.h.onJoined?.({ slot, name })); o.names.set(slot, name); }
      members.push(m);
      return Promise.resolve(lobby);
    },
  };
  return bus;
}
function boot(name, bus, storage = {}) {
  return load({
    scripts: ['games/kart-kaboom/game.js'],
    storage,
    arcade: { profile: () => ({ name }), countPlay() {}, getBest: () => 0 },
    before: win => {
      win.Relay = { enabled: !!bus, CONNECTING: '', ticker() {} };
      win.PublicLobby = { enabled: !!bus, join: (game, h) => bus.join(name, h) };
    },
  });
}

// A simple human-ish driver: gas, steer toward the nearest kart, drift on big turns, fire items.
function drive(g, K) {
  const me = K.me;
  if (!me || me.out) return;
  let best = null, bd = Infinity;
  for (const k of K.karts) if (k !== me && !k.out) { const d = Math.hypot(k.x - me.x, k.z - me.z); if (d < bd) { bd = d; best = k; } }
  const want = best ? Math.atan2(best.x - me.x, best.z - me.z) : 0;
  const diff = Math.atan2(Math.sin(me.yaw - want), Math.cos(me.yaw - want));
  const keys = { KeyW: true, KeyD: diff > 0.15, KeyA: diff < -0.15, ShiftLeft: Math.abs(diff) > 0.8 };
  for (const [k, v] of Object.entries(keys)) if (!!g._k?.[k] !== v) { g.key(k, v); (g._k ||= {})[k] = v; }
  if (me.item && Math.random() < 0.05) g.tap('Space');
}

const stats = { kos: 0, fired: 0, air: 0, drifts: 0, matches: 0, wins: 0, timeUps: 0, lens: [] };
for (const arenaIdx of [0, 1]) for (const diffIdx of [0, 1, 2]) {
  const g = boot('Solo', null, { 'kartkaboom:prefs': { arena: arenaIdx, diff: diffIdx, color: 1 } });
  const K = g.win.__kk;
  g.run(0.5);
  ok(K.state === 'menu' && !g.errors.length, `menu loads (arena ${arenaIdx}, diff ${diffIdx})`);
  K.startSolo();
  ok(K.state === 'count', 'countdown starts');
  let t = 0, maxProj = 0, maxDriftLv = 0, nan = false, airMax = 0, lowSpeedT = {};
  g.run(200, 1 / 60, dt => {
    t = dt;
    drive(g, K);
    maxProj = Math.max(maxProj, K.projectiles.length);
    for (const k of K.karts) {
      if (!Number.isFinite(k.x + k.y + k.z + k.vx + k.vz + k.yaw)) nan = true;
      if (k.drift) maxDriftLv = Math.max(maxDriftLv, k.drift.lv);
      airMax = Math.max(airMax, k.airT);
      if (k.isBot && !k.out && K.state === 'play' && Math.hypot(k.vx, k.vz) < 1.5) lowSpeedT[k.name] = (lowSpeedT[k.name] || 0) + 1 / 60;
    }
    if (K.state === 'over') return false;
  });
  const kos = K.karts.reduce((a, k) => a + k.kos, 0);
  const me = K.me;
  const fin = g.overlay.current;
  ok(!g.errors.length, `no errors (${g.errors.map(e => e.message).join('; ') || 'none'})`);
  ok(!nan, 'no NaN positions');
  ok(K.state === 'over', `match ended in ${t.toFixed(0)}s (${kos} KOs, you placed ${me.place})`);
  ok(fin && typeof fin.score === 'number' && fin.score >= 0, `finish screen with score ${fin && fin.score}`);
  ok(maxProj > 0, `projectiles flew (max ${maxProj} at once)`);
  const stuck = Object.entries(lowSpeedT).filter(([, s]) => s > 20);
  ok(!stuck.length, `no bot crawled for >20 s (${stuck.map(([n, s]) => `${n} ${s.toFixed(0)}s`).join(', ') || 'none'})`);
  console.log(`     drift level max ${maxDriftLv}, longest air ${airMax.toFixed(2)} s, flags: ${[...g.flags].join(', ') || '-'}`);
  stats.kos += kos; stats.matches++; stats.lens.push(Math.round(t)); if (me.place === 1) stats.wins++;
}
console.log(`     match lengths: ${stats.lens.join(', ')} s · player wins ${stats.wins}/${stats.matches}`);

// Physics spot checks: a kart driving at a ramp gets airborne; the bowl's bank pulls you back.
{
  const g = boot('Phys', null, { 'kartkaboom:prefs': { arena: 0, diff: 0 } });
  const K = g.win.__kk;
  g.run(0.2);
  K.startSolo();
  g.run(4);
  const me = K.me, A = K.ARENAS[0], r = A.ramps[0];
  for (const k of K.karts) if (k !== me) { k.x = 0; k.z = -200; k.out = true; }
  // Start 20 m before the ramp, facing along it.
  me.yaw = r.a; me.x = r.x - Math.sin(r.a) * 22; me.z = r.z - Math.cos(r.a) * 22; me.y = K.H(me.x, me.z); me.vx = Math.sin(r.a) * 24; me.vz = Math.cos(r.a) * 24; me.vy = 0;
  let air = 0;
  g.key('KeyW', true);
  g.run(2, 1 / 60, () => { air = Math.max(air, me.airT); });
  g.key('KeyW', false);
  ok(air > 0.3, `ramp launches the kart (air ${air.toFixed(2)} s)`);
  me.x = 0; me.z = 52; me.vx = me.vz = 0; me.y = K.H(0, 52);
  g.run(3);
  ok(Math.hypot(me.x, me.z) < 46, `bank rolls you back toward the middle (r=${Math.hypot(me.x, me.z).toFixed(1)})`);
  ok(!g.errors.length, 'physics checks ran clean');
}

// Public lobby: two browsers, the first is the authority and runs the bots.
(async () => {
  const bus = makeBus();
  const a = boot('Alpha', bus), b = boot('Beta', bus);
  a.run(0.2); b.run(0.2);
  const KA = a.win.__kk, KB = b.win.__kk;
  // The menu button isn't clickable in the fake DOM, so join through the debug hook.
  await KA.joinPub(); bus.flush();
  await KB.joinPub(); bus.flush();
  ok(KA.state === 'play' && KB.state === 'play', `both in the lobby (${KA.state}/${KB.state})`);
  let mismatch = 0, checks = 0;
  for (let i = 0; i < 60 * 60; i++) {
    drive(a, KA); drive(b, KB);
    a.step(); b.step(); bus.flush();
    if (i % 120 === 119) {
      bus.flush();
      for (const k of KA.karts) {
        const o = KB.karts.find(x => x.nid === k.nid);
        if (!o) continue;
        checks++;
        if (o.shields !== k.shields && !k.out && !o.out) mismatch++;
      }
    }
  }
  const kosA = KA.karts.reduce((s, k) => s + k.kos, 0);
  ok(!a.errors.length && !b.errors.length, `lobby ran clean (${[...a.errors, ...b.errors].map(e => e.message).join('; ') || 'no errors'})`);
  ok(KB.karts.filter(k => k.isBot).length >= 3, `client sees the authority's bots (${KB.karts.filter(k => k.isBot).length})`);
  ok(mismatch <= Math.max(2, checks * 0.05), `shields agree across browsers (${mismatch}/${checks} momentary mismatches)`);
  ok(kosA > 0, `knockouts happen in the lobby (${kosA})`);
  finish();
})();

function finish() {
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed');
  process.exit(fails.length ? 1 : 0);
}
