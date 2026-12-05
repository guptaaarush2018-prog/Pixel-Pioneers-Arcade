// Tankfield arenas and team rounds (core.js): terrain, friendly fire, scoring, and that bot-only
// rounds on every arena finish with nobody stuck inside a wall.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../../games/tankfield/core.js');

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function teamWorld(mapId, size, seed = 1, rules = { goal: 25, time: 360 }) {
  const w = C.createWorld({ rng: mulberry32(seed), shapes: 60, map: C.MAPS[mapId] });
  C.setupTeams(w, rules);
  for (const k of [0, 1]) for (let i = 0; i < size; i++) {
    const t = C.makeTank(w, { name: `T${k}${i}`, color: '#fff', bot: true });
    w.tanks.push(t);
    C.setTeam(w, t, k, i);
    C.gainXp(w, t, C.xpFor(9));
    C.teamRespawn(w, t);
  }
  w.events.length = 0;
  return w;
}

test('at least four arenas, each mirrored and with a hill and two bases', () => {
  assert.ok(C.MAP_IDS.length >= 4);
  const kinds = new Set();
  for (const id of C.MAP_IDS) {
    const m = C.MAPS[id];
    assert.ok(m.name && m.desc && m.hill && m.bases.length === 2);
    for (const b of m.walls) assert.ok(m.walls.some(o => Math.abs(o.x - (m.w - b.x - b.w)) < 1e-6 && o.y === b.y), `${id} wall mirrored`);
    if (m.walls.length) kinds.add('walls');
    if (m.bushes.length) kinds.add('bushes');
    for (const z of m.zones) kinds.add(z.k);
    // Nothing solid on a base or the hill.
    for (const p of [...m.bases, m.hill]) assert.ok(!C.pointBlocked({ map: m }, p.x, p.y, 40), `${id} spawn/hill clear`);
  }
  assert.deepEqual([...kinds].sort(), ['boost', 'bushes', 'mud', 'walls']);
});

test('no map: the classic open field is unchanged', () => {
  const w = C.createWorld({ rng: mulberry32(1), shapes: 10 });
  assert.equal(w.map, null);
  assert.equal(w.w, C.AW);
  assert.equal(w.h, C.AH);
  assert.equal(w.team, undefined);
});

test('friendly fire is off: shots pass through teammates and hit enemies', () => {
  const w = teamWorld('field', 2);
  const [a, mate, foe] = [w.tanks[0], w.tanks[1], w.tanks[2]];
  for (const t of w.tanks) { t.spawnSafe = 0; t.x = 2000; t.y = 200; }
  a.x = 500; a.y = 900; mate.x = 540; mate.y = 900; foe.x = 600; foe.y = 900;
  const mateHp = mate.hp, foeHp = foe.hp;
  w.shots.push({ x: 540, y: 900, vx: 0, vy: 0, r: 5, dmg: 10, life: 1, owner: a, pierce: 1, color: '#fff' });
  w.shots.push({ x: 600, y: 900, vx: 0, vy: 0, r: 5, dmg: 10, life: 1, owner: a, pierce: 1, color: '#fff' });
  C.step(w, 1 / 60, new Map([[a, { mx: 0, my: 0, fire: false }], [mate, { mx: 0, my: 0, fire: false }], [foe, { mx: 0, my: 0, fire: false }]]), { spawnShapes: false });
  assert.equal(mate.hp, mateHp);
  assert.ok(foe.hp < foeHp);
});

test('a kill scores for the killer\'s team; the goal ends the round', () => {
  const w = teamWorld('field', 2, 1, { goal: 2, time: 300 });
  const a = w.tanks[0], foe = w.tanks[2];
  foe.spawnSafe = 0;
  C.damage(w, foe, 1e9, a);
  assert.deepEqual(w.team.score, [1, 0]);
  assert.equal(a.kills, 1);
  assert.equal(foe.deaths, 1);
  C.teamRespawn(w, foe); foe.spawnSafe = 0;
  C.damage(w, foe, 1e9, a);
  assert.equal(w.team.winner, 0);
  assert.ok(w.events.some(e => e.type === 'teamWin' && e.team === 0));
});

test('holding the hill alone scores; a contested hill does not', () => {
  const w = teamWorld('field', 1);
  const [a, b] = w.tanks;
  const h = w.team.hill;
  a.x = h.x; a.y = h.y; b.x = 200; b.y = 200;
  for (let i = 0; i < 60 * (C.HILL_TIME / 0.75 + 0.5); i++) C.teamStep(w, 1 / 60);
  assert.equal(w.team.score[0], 1);
  b.x = h.x + 20; b.y = h.y;
  const before = w.team.cap[0];
  for (let i = 0; i < 120; i++) C.teamStep(w, 1 / 60);
  assert.equal(w.team.cap[0], before);
  assert.equal(w.team.score[0], 1);
});

test('walls stop shots and tanks; mud and boost change speed', () => {
  const w = C.createWorld({ rng: mulberry32(2), shapes: 0, map: C.MAPS.citadel });
  const wall = w.map.walls[0];
  const t = C.makeTank(w, { name: 'A', color: '#fff', bot: false }); w.tanks.push(t);
  t.x = wall.x - 60; t.y = wall.y + wall.h / 2;
  for (let i = 0; i < 120; i++) C.step(w, 1 / 60, new Map([[t, { mx: 1, my: 0, fire: false }]]), { spawnShapes: false });
  assert.ok(t.x + C.radius(t) <= wall.x + 0.5, 'tank stays outside the wall');
  w.shots.push({ x: wall.x - 10, y: wall.y + 20, vx: 600, vy: 0, r: 5, dmg: 5, life: 1, owner: t, pierce: 1, color: '#fff' });
  C.step(w, 1 / 30, new Map(), { spawnShapes: false });
  assert.equal(w.shots.length, 0);
  assert.ok(w.events.some(e => e.type === 'wallHit'));
  const boost = w.map.zones.find(z => z.k === 'boost');
  assert.equal(C.zoneAt(w, boost.x + 5, boost.y + 5), C.BOOST);
  assert.equal(C.zoneAt(w, -50, -50), 1);
  assert.ok(C.lineBlocked(w, wall.x - 50, wall.y + 10, wall.x + wall.w + 50, wall.y + 10));
});

test('bushes hide a tank from far enemies until it fires', () => {
  const w = teamWorld('meadow', 1);
  const [a, b] = w.tanks;
  const bush = w.map.bushes[0];
  a.x = bush.x; a.y = bush.y;
  b.x = bush.x + C.BUSH_SEE + 200; b.y = bush.y;
  assert.equal(C.hiddenFrom(w, a, b), true);
  b.x = bush.x + 50;
  assert.equal(C.hiddenFrom(w, a, b), false, 'close up you can see in');
  b.x = bush.x + C.BUSH_SEE + 200;
  C.fire(w, a);
  assert.equal(C.hiddenFrom(w, a, b), false, 'firing reveals');
});

test('bot-only rounds finish on every arena, 2v2 and 4v4, with nobody inside a wall', () => {
  for (const id of C.MAP_IDS) for (const size of [2, 4]) {
    const w = teamWorld(id, size, 5, { goal: size === 2 ? 20 : 35, time: 360 });
    let steps = 0;
    while (w.team.winner === null && steps < 60 * 400) {
      C.step(w, 1 / 60, new Map());
      w.events.length = 0;
      steps++;
      if (steps % 120 === 0 && w.map.walls.length) for (const t of w.tanks) if (t.alive) assert.ok(!C.pointBlocked(w, t.x, t.y, 2), `${id}: ${t.name} inside a wall`);
    }
    assert.notEqual(w.team.winner, null, `${id} ${size}v${size} finished`);
  }
});
