// Pocket Racer share codes (games/pocket-racer/share.js): tracks, ghosts and rival cards must
// survive a copy/paste round trip, and broken codes must be refused rather than half-loaded.
const test = require('node:test');
const assert = require('node:assert/strict');
const Share = require('../../../games/pocket-racer/share.js');
const Core = require('../../../games/pocket-racer/core.js');
const D = require('../../../games/pocket-racer/data.js');

const sample = {
  name: 'Loop de Loop', theme: 'snow',
  points: [[400, 80], [680, 120], [720, 280], [680, 440], [400, 480], [120, 440], [80, 280], [120, 120]],
  items: [{ k: 'boost', u: 0.25, o: -0.4 }, { k: 'ramp', u: 0.5, o: 0 }, { k: 'cp', u: 0.75, o: 0 }, { k: 'snowman', x: 400, y: 280 }],
};

test('track codes round-trip, and grid-aligned tracks stay short', () => {
  const code = Share.encodeTrack(sample);
  assert.equal(Share.detect(code), 'track');
  assert.ok(code.length < 90, `code is ${code.length} chars`);
  const t = Share.decodeTrack(code);
  assert.equal(t.name, sample.name);
  assert.equal(t.theme, 'snow');
  assert.deepEqual(t.points, sample.points);
  assert.equal(t.items.length, 4);
  assert.ok(Math.abs(t.items[0].u - 0.25) < 1e-4 && Math.abs(t.items[0].o + 0.4) < 0.01);
  assert.deepEqual(t.items[3], { k: 'snowman', x: 400, y: 280 });
  assert.equal(Share.trackSig(t), Share.trackSig(sample));
  assert.equal(Share.trackSig({ ...t, name: 'Other name' }), Share.trackSig(sample), 'the name is not part of the layout');
});

test('every built-in track survives a code round trip exactly', () => {
  for (const tr of D.ALL_TRACKS) {
    const t = Share.decodeTrack(Share.encodeTrack(tr));
    assert.deepEqual(t.points, tr.points, tr.id);
  }
});

test('broken or cut-off codes are refused', () => {
  const code = Share.encodeTrack(sample);
  assert.throws(() => Share.decodeTrack(code.slice(0, -4)));
  assert.throws(() => Share.decodeTrack(code.slice(0, 12) + (code[12] === 'A' ? 'B' : 'A') + code.slice(13)));
  assert.throws(() => Share.decodeGhost(code), /ghost/);
  assert.equal(Share.detect('hello'), null);
  assert.equal(Share.detect('  ' + code.slice(0, 20) + '\n' + code.slice(20)), 'track', 'line breaks from chat apps are ignored');
  assert.deepEqual(Share.decodeTrack(code.slice(0, 20) + '\n ' + code.slice(20)).points, sample.points);
});

test('a driven lap packs into a ghost code and replays within a few pixels', () => {
  const { path } = Core.buildPath(D.TRACKS[0].points);
  const rad = Core.radii(path);
  const line = Core.planRacingLine(path, rad);
  const N = path.length;
  // Drive a lap along the racing line at its planned speed, sampling every 0.1 s.
  const frames = [];
  let s = 0, t = 0;
  while (s < N) {
    const i = Math.floor(s) % N;
    frames.push({ x: path[i].x + line.nx[i] * line.off[i], y: path[i].y + line.ny[i] * line.off[i], a: path[i].a + t * 0 });
    s += (line.speed[i] * 0.1) / Core.STEP;
    t += 0.1;
  }
  const g = { name: 'Sam', skin: 'cherry', time: t, lap: true, trackId: 'harbor', frames, step: 0.1 };
  const code = Share.encodeGhost(g);
  assert.equal(Share.detect(code), 'ghost');
  assert.ok(code.length < 700, `ghost code is ${code.length} chars`);
  const back = Share.decodeGhost(code);
  assert.equal(back.name, 'Sam');
  assert.equal(back.skin, 'cherry');
  assert.equal(back.trackId, 'harbor');
  assert.ok(back.lap);
  assert.ok(Math.abs(back.time - t) < 0.002);
  assert.equal(back.step, 0.2);
  const ref = Share.resample(frames, 0.1, 0.2);
  assert.equal(back.frames.length, ref.length);
  for (let i = 0; i < ref.length; i++) {
    assert.ok(Math.hypot(back.frames[i].x - ref[i].x, back.frames[i].y - ref[i].y) < 1.5, `frame ${i} drifted`);
    assert.ok(Math.abs(Share.wrapA(back.frames[i].a - ref[i].a)) < 0.03, `frame ${i} angle drifted`);
  }
});

test('a ghost on a custom track carries the track with it', () => {
  const frames = [{ x: 400, y: 80, a: 0 }, { x: 420, y: 82, a: 0.05 }, { x: 440, y: 85, a: 0.1 }];
  const back = Share.decodeGhost(Share.encodeGhost({ name: 'Ana', time: 21.5, lap: true, track: sample, frames, step: 0.2 }));
  assert.equal(back.trackId, undefined);
  assert.deepEqual(back.track.points, sample.points);
  assert.equal(Share.trackSig(back.track), Share.trackSig(sample));
});

test('rival cards round-trip, and every track id has its own tag', () => {
  const ids = D.ALL_TRACKS.map(t => t.id);
  assert.equal(new Set(ids.map(Share.trackTag)).size, ids.length, 'track tags collide');
  const card = { name: 'Rex', id: 'abc123XYZ', times: { harbor: 17.234, 'pines-r': 21.5, nope: 30 } };
  const back = Share.decodeCard(Share.encodeCard(card), ids);
  assert.equal(back.name, 'Rex');
  assert.equal(back.id, 'abc123XYZ');
  assert.deepEqual(back.times, { harbor: 17.234, 'pines-r': 21.5 });
});
