/* Mimic Mansion, headless: layout sanity, the disguise / flash / tag mechanics, and a balance run of
   whole rounds against bots at every level.  node tools/smoke3d/mimic-mansion.js [rounds] */
const { load } = require('./harness');
const fails = [];
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails.push(m); };
const ROUNDS = +process.argv[2] || 6;
const boot = (storage = {}) => load({ scripts: ['games/mimic-mansion/game.js'], storage, arcade: { getBest: () => 0, countPlay() {} } });

// 1. Layout.
{
  const g = boot();
  const M = g.win.__mm;
  g.run(0.3);
  ok(M.state === 'menu' && !g.errors.length, `menu loads (${g.errors.map(e => e.message).join('; ') || 'clean'})`);
  for (const r of M.ROOMS) {
    const want = r.items.reduce((s, i) => s + i[1], 0), got = M.props.filter(p => p.room === r.id).length;
    ok(got >= want - 1, `${r.name}: ${got}/${want} props placed`);
  }
  for (const r of M.ROOMS) {
    const path = M.findPath(0, -6, (r.x0 + r.x1) / 2 + 0.3, (r.z0 + r.z1) / 2 + 0.3);
    ok(path.length > 0 || r.id === 'foyer', `${r.name} reachable from the foyer (${path.length} steps)`);
  }
  // Every prop reachable from the foyer (bots need to get next to them).
  let unreachable = 0;
  const blockedAt = (x, z) => M.props.some(q => x > q.x0 - 0.3 && x < q.x1 + 0.3 && z > q.z0 - 0.3 && z < q.z1 + 0.3) || M.walls.some(w => w.y0 === 0 && x > w.x0 - 0.3 && x < w.x1 + 0.3 && z > w.z0 - 0.3 && z < w.z1 + 0.3);
  for (const p of M.props) {
    const sides = [[p.x1 + 0.7, p.z], [p.x0 - 0.7, p.z], [p.x, p.z1 + 0.7], [p.x, p.z0 - 0.7]].filter(([x, z]) => !blockedAt(x, z));
    if (!sides.some(([x, z]) => { const path = M.findPath(0, -6, x, z); const end = path[path.length - 1]; return end && Math.hypot(end[0] - x, end[1] - z) < 1.3; })) unreachable++;
  }
  ok(unreachable <= 3, `props a bot can walk up to (${M.props.length - unreachable}/${M.props.length})`);
}

// 2. Mechanics: aim at a prop and morph; as a Seeker, flash a Mimic and a real prop.
{
  const g = boot({ 'mimicmansion:prefs': { role: 'hide', diff: 1 } });
  const M = g.win.__mm;
  g.run(0.2);
  M.startRound();
  g.run(0.2);
  const me = M.me, p = M.props.find(q => q.room === 'foyer');
  me.x = p.x + (p.z < -9 ? 0 : 0); me.z = p.z - 4.5; me.y = 0;
  if (Math.abs(me.z) > 17) me.z = p.z + 4.5;
  M.camYaw = Math.atan2(p.x - me.x, p.z - me.z);
  g.run(0.3, 1 / 60, () => { M.camYaw = Math.atan2(p.x - me.x, p.z - me.z); });
  M.act();
  ok(me.prop === p.t, `aiming at a ${p.t.name} and pressing E turns you into one (${me.prop ? me.prop.name : 'nothing'})`);
  ok(!g.errors.length, `no errors in hide mechanics (${g.errors.map(e => e.message).join('; ') || 'clean'})`);

  const g2 = boot({ 'mimicmansion:prefs': { role: 'seek', diff: 1 } });
  const M2 = g2.win.__mm;
  g2.run(0.2);
  M2.startRound();
  M2.phaseT = 0.01; g2.run(0.1);
  ok(M2.phase === 'seek', 'seek phase starts after the count');
  const s = M2.me, h = M2.actors.find(a => a.role === 'hide');
  h.x = 0; h.z = -8; h.y = 0; h.ai.plan = { room: 'foyer', type: M2.TYPES.crate, x: 0, z: -8, yaw: 0, arrived: true }; M2.morph(h, M2.TYPES.crate);
  s.x = 0; s.z = -13; s.battery = 100;
  g2.run(0.2, 1 / 60, () => { M2.camYaw = 0; h.x = 0; h.z = -8; });
  M2.act();
  ok(h.out, 'flashing a Mimic finds it');
  const wrongProp = M2.props.find(q => q.room === 'foyer' && q.t.h > 0.8);
  s.x = wrongProp.x; s.z = wrongProp.z - 4; s.flashCd = 0;
  if (Math.abs(s.z) > 17.5) s.z = wrongProp.z + 4;
  const bat = s.battery;
  g2.run(0.6, 1 / 60, () => { M2.camYaw = Math.atan2(wrongProp.x - s.x, wrongProp.z - s.z); });
  M2.act();
  ok(s.battery < bat - 10, `flashing real furniture costs battery (${bat.toFixed(0)} → ${s.battery.toFixed(0)})`);
  ok(!g2.errors.length, `no errors in seek mechanics (${g2.errors.map(e => e.message).join('; ') || 'clean'})`);
}

// 3. Balance: whole rounds. As a Mimic the player copies a nearby native prop in a quiet room and
// holds still ("good hider") or keeps wandering ("bad hider"). As a Seeker the player does nothing,
// which measures the one bot Seeker alone.
function round(role, diff, style) {
  const g = boot({ 'mimicmansion:prefs': { role, diff } });
  const M = g.win.__mm;
  g.run(0.2);
  M.startRound();
  const me = M.me;
  if (role === 'hide') {
    const room = M.ROOMS[1 + Math.floor(Math.random() * 5)];
    const pr = M.props.filter(p => p.room === room.id && p.t.h < 1.3);
    const p = pr[Math.floor(Math.random() * pr.length)] || M.props[0];
    // Stand next to it, as the same thing, lined up.
    me.x = p.x + (p.x1 - p.x0) / 2 + 0.6; me.z = p.z; me.y = 0;
    M.morph(me, p.t); me.yaw = p.yaw; me.lock = true;
  }
  let t = 0;
  g.run(200, 1 / 30, dt => {
    t = dt;
    if (role === 'hide' && style === 'bad' && M.phase === 'seek' && !me.out) { me.vx = Math.sin(dt) * 3; me.vz = Math.cos(dt) * 3; me.x += me.vx / 30; me.z += me.vz / 30; me.moving = 3; me.x = Math.max(-23, Math.min(23, me.x)); me.z = Math.max(-17, Math.min(17, me.z)); }
    if (M.state === 'over') return false;
  });
  g.run(2);
  const hiders = M.actors.filter(a => a.role === 'hide');
  return { errors: g.errors, over: M.state === 'over', meOut: me.out, botFound: hiders.filter(a => a !== me && a.out).length, botHiders: hiders.filter(a => a !== me).length, score: g.overlay.current?.score, t };
}
for (const [d, name] of [[0, 'Easy'], [1, 'Normal'], [2, 'Hard']]) {
  let good = 0, bad = 0, found = 0, total = 0, errs = [], scores = [];
  for (let i = 0; i < ROUNDS; i++) {
    const a = round('hide', d, 'good'); if (!a.meOut) good++; errs.push(...a.errors); found += a.botFound; total += a.botHiders; scores.push(a.score);
    const b = round('hide', d, 'bad'); if (!b.meOut) bad++; errs.push(...b.errors);
  }
  let sFound = 0, sTotal = 0;
  for (let i = 0; i < ROUNDS; i++) { const c = round('seek', d); errs.push(...c.errors); sFound += c.botFound; sTotal += c.botHiders; }
  ok(!errs.length, `${name}: rounds ran clean (${errs.slice(0, 2).map(e => e.message).join('; ') || 'no errors'})`);
  console.log(`     ${name}: still hider survives ${good}/${ROUNDS}, wandering hider survives ${bad}/${ROUNDS}; 2 bot Seekers find ${found}/${total} bot Mimics; 1 bot Seeker alone finds ${sFound}/${sTotal}; hider scores ${scores.join(', ')}`);
}
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed');
process.exit(fails.length ? 1 : 0);
