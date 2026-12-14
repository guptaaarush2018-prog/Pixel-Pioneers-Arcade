const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../../../games/pocket-racer/core.js');
const D = require('../../../games/pocket-racer/data.js');
// Recorded on 2026-11-30 with the handling as it was inside game.js before core.js existed:
// every track, three seeded input scripts each. Old ghosts and lap records depend on it.
const GOLDEN = require('./fixtures/racer-handling.json');

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('the handling replays every recorded run exactly', () => {
  const recordedTracks = new Set(GOLDEN.map(run => run.track));
  assert.equal(GOLDEN.length, recordedTracks.size * 3);
  for (const id of recordedTracks) {
    assert.ok(D.trackById(id), `missing recorded track ${id}`);
    assert.equal(GOLDEN.filter(run => run.track === id).length, 3, `${id} run count`);
  }
  for (const run of GOLDEN) {
    const t = D.trackById(run.track);
    const { path } = Core.buildPath(t.points);
    const car = { x: path[0].x, y: path[0].y, a: path[0].a, v: 0, idx: 0, dist: 0, offTrack: false, steer: 0, slide: 0 };
    const rng = mulberry32(run.seed * 7919 + t.id.length), trace = [];
    let inp;
    for (let i = 0; i < 1200; i++) {
      if (i % 20 === 0) inp = { gas: rng() < 0.8, brake: rng() < 0.15, steer: [-1, -0.5, 0, 0.5, 1][Math.floor(rng() * 5)], boost: rng() < 0.2 };
      Core.drive(path, car, 1 / 60, inp.gas, inp.brake, inp.steer, inp.boost);
      if (i % 100 === 99) trace.push([car.x, car.y, car.a, car.v, car.dist]);
    }
    assert.deepEqual(trace, run.trace, `${run.track} seed ${run.seed}`);
  }
});

test('every built-in track passes the track builder rules', () => {
  for (const t of D.TRACKS) assert.ok(Core.checkTrack(t.points).ok, t.id);
});

test('rival difficulty increases through the new top tiers', () => {
  const apex = D.LEVELS.findIndex(level => level.id === 'apex');
  const nightmare = D.LEVELS.findIndex(level => level.id === 'nightmare');
  assert.ok(apex > 0 && nightmare > apex);
  assert.ok(D.LEVELS[apex].pace > D.LEVELS[apex - 1].pace);
  assert.ok(D.LEVELS[nightmare].pace > D.LEVELS[apex].pace);
});

test('the racing line stays on the tarmac', () => {
  for (const t of D.ALL_TRACKS.slice(0, 12)) {
    const { path } = Core.buildPath(t.points);
    const line = Core.planRacingLine(path, Core.radii(path));
    for (const o of line.off) assert.ok(Math.abs(o) <= line.lim + 1e-9, t.id);
  }
});
