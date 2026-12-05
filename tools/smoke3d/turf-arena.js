/* Turf Trail Arena, headless: an offline run against bots, then two browsers in one public lobby
   (an in-memory stand-in for the relay) to check the client's map stays the same as the host's.
   node tools/smoke3d/turf-arena.js */
const { load } = require('./harness');
const fails = [];
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails.push(m); };

// An in-memory lobby: messages are queued and delivered in order on flush().
function makeBus() {
  const members = [];
  const q = [];
  const bus = {
    authority: 0,
    flush() { while (q.length) q.shift()(); },
    join(name, h) {
      const slot = members.length;
      const names = new Map(members.map(m => [m.slot, m.name]));
      names.set(slot, name);
      const m = { slot, name, h };
      const others = () => members.filter(o => o !== m);
      const lobby = {
        get slot() { return slot; },
        get isAuthority() { return bus.authority === slot; },
        names,
        state: s => others().forEach(o => q.push(() => o.h.onState?.(slot, JSON.parse(JSON.stringify(s))))),
        world: w => others().forEach(o => q.push(() => o.h.onWorld?.(JSON.parse(JSON.stringify(w))))),
        send: (type, d, to) => others().filter(o => to === undefined || to === o.slot || (to === 'auth' && bus.authority === o.slot)).forEach(o => q.push(() => o.h.onEvent?.(slot, type, JSON.parse(JSON.stringify(d))))),
        leave() {},
      };
      for (const o of members) { q.push(() => o.h.onJoined?.({ slot, name })); o.names?.set(slot, name); }
      members.push({ ...m, names });
      m.names = names;
      return Promise.resolve(lobby);
    },
  };
  return bus;
}

function boot(name, bus) {
  return load({
    scripts: ['assets/js/gfx.js', 'games/turf-trail/arena.js'],
    arcade: { profile: () => ({ name }), countPlay() {}, setupCanvas: () => require('./harness').soft('ctx') },
    before: win => {
      win.Relay = { enabled: true, CONNECTING: '', ticker() {} };
      win.PublicLobby = { enabled: !!bus, join: (game, h) => bus.join(name, h) };
    },
  });
}
const uiOf = g => g.win.Arcade.overlay();

// 1. Offline vs bots.
{
  const g = boot('Solo');
  const A = g.win.TurfArena || g.win.eval?.('TurfArena');
  const arena = require('vm').runInContext('TurfArena', g.win);
  arena.open({ ui: uiOf(g), how: 'bots', onExit() {} });
  g.run(0.1);
  const d = arena._debug();
  ok(d.players.size === 12, `12 painters (${d.players.size})`);
  let kos = 0, maxPct = 0;
  g.run(120, 1 / 30, () => {
    for (const p of d.players.values()) if (p.bot) maxPct = Math.max(maxPct, p.cells / (180 * 120) * 100);
    // Keep the player alive-ish: respawn when the panel shows.
    if (g.overlay.current && /Knocked/.test(g.overlay.current.title)) { kos++; g.overlay.current.onAction(); }
  });
  ok(g.errors.length === 0, `no errors offline${g.errors.length ? ': ' + g.errors[0].stack : ''}`);
  ok(maxPct > 1, `bots claim land (best bot ${maxPct.toFixed(1)}%)`);
  ok([...d.players.values()].filter(p => p.alive).length >= 8, 'most painters alive at any time');
  console.log(`     you were knocked out ${kos} times while idle`);
}

// 2. Online: host + guest; the guest's map must match.
(async () => {
  const tick = () => new Promise(r => setImmediate(r));
  const bus = makeBus();
  const gA = boot('Host', bus), gB = boot('Guest', bus);
  const vm = require('vm');
  const A = vm.runInContext('TurfArena', gA.win), B = vm.runInContext('TurfArena', gB.win);
  A.open({ ui: uiOf(gA), how: 'online', onExit() {} });
  await tick(); gA.run(0.05); bus.flush();
  B.open({ ui: uiOf(gB), how: 'online', onExit() {} });
  await tick();
  for (let i = 0; i < 10; i++) { gA.step(); gB.step(); bus.flush(); }
  const a = A._debug(), b = B._debug();
  ok(a.lobby.isAuthority && !b.lobby.isAuthority, 'host is the authority');
  ok(a.players.has(2), 'host sees the guest');
  let maxDiff = 0, samples = 0;
  for (let t = 0; t < 60 * 40; t++) {
    gA.step(); gB.step(); bus.flush();
    if (t % 30 === 0) {
      // The guest steers at random.
      gB.key(['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'][Math.floor(Math.random() * 4)]);
      if (gB.overlay.current && /Knocked/.test(gB.overlay.current.title)) gB.overlay.current.onAction();
      if (gA.overlay.current && /Knocked/.test(gA.overlay.current.title)) gA.overlay.current.onAction();
    }
    if (t % 60 === 59) {
      let diff = 0;
      for (let i = 0; i < a.owner.length; i++) if (a.owner[i] !== b.owner[i] || a.trail[i] !== b.trail[i]) diff++;
      maxDiff = Math.max(maxDiff, diff); samples++;
    }
  }
  ok(samples > 30 && maxDiff === 0, `guest map matches host every second (worst diff ${maxDiff} cells over ${samples} checks)`);
  const guestOnHost = a.players.get(2);
  ok(guestOnHost && guestOnHost.sp > 0, 'guest spawned through the host');
  ok(b.players.size === a.players.size, `same roster (${a.players.size} / ${b.players.size})`);
  ok(gA.errors.length === 0 && gB.errors.length === 0, `no errors online${gA.errors.concat(gB.errors).length ? ': ' + gA.errors.concat(gB.errors)[0].stack : ''}`);
  console.log(fails.length ? `${fails.length} FAILED` : 'ALL OK');
  process.exit(fails.length ? 1 : 0);
})();
