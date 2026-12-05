const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../../../games/pocket-racer/core.js');
const IO = require('../../../games/pocket-racer/sovereign-io.js');
const Sov = require('../../../assets/js/sovereign.js');
const D = require('../../../games/pocket-racer/data.js');
const E = require('../pocket-racer/env.js');
const { MLP } = require('../nn/ppo.js');

const A = IO.HEADS.reduce((a, b) => a + b, 0);
const randomNet = () => Sov.loadNet(new MLP([IO.OBS_DIM, 32, 32, A], 0.01).addGru(16).toJSON());

test('observe fills OBS_DIM finite values and sees the road ahead', () => {
  const trk = E.prepare(D.TRACKS[0]);
  const car = E.makeCar(trk, 0, {});
  const out = new Float32Array(IO.OBS_DIM);
  IO.observe(trk, car, [car], 0.4, out);
  assert.ok(out.every(Number.isFinite));
  assert.ok(Math.abs(out[1] - 1) < 0.05, 'a grid car faces along the road');
  // The first look-ahead point is in front of the car (positive x in its frame).
  assert.ok(out[IO.LAYOUT.ahead] > 0);
});

test('observe lists the nearest rival in the car frame', () => {
  const trk = E.prepare(D.TRACKS[0]);
  const me = E.makeCar(trk, 0, {}), other = E.makeCar(trk, 0, {});
  other.x += Math.cos(me.a) * 50; other.y += Math.sin(me.a) * 50;
  const out = IO.observe(trk, me, [me, other], 0, new Float32Array(IO.OBS_DIM));
  const o = IO.LAYOUT.rivals;
  assert.equal(out[o], 1);
  assert.ok(out[o + 1] > 0.1 && Math.abs(out[o + 2]) < 0.01, 'dead ahead');
});

test('applyAction maps heads to controls', () => {
  assert.deepEqual(IO.applyAction(Int32Array.from([4, 0, 1])), { steer: 1, gas: true, brake: false, boost: true });
  assert.deepEqual(IO.applyAction(Int32Array.from([2, 2, 0])), { steer: 0, gas: false, brake: true, boost: false });
});

test('random tracks pass the track builder rules', () => {
  const rng = E.mulberry32(3);
  for (let i = 0; i < 10; i++) assert.ok(Core.checkTrack(E.randomTrack(rng).points).ok);
});

test('rule rivals finish every game track', () => {
  for (const t of D.ALL_TRACKS) assert.ok(E.ruleTime(t, { pace: 1.1, laps: 2 }) > 5, t.id);
});

test('an episode returns one reward per decision and is deterministic per seed', () => {
  const net = randomNet();
  const a = E.runEpisode({ seed: 11, net, track: D.TRACKS[2], rivals: [{ pace: 1 }], maxT: 20 });
  const b = E.runEpisode({ seed: 11, net, track: D.TRACKS[2], rivals: [{ pace: 1 }], maxT: 20 });
  assert.equal(a.rews.length, a.len);
  assert.equal(a.obs.length, a.len * IO.OBS_DIM);
  assert.equal(a.acts.length, a.len * IO.HEADS.length);
  assert.deepEqual(Array.from(a.rews), Array.from(b.rews));
});

test('a driver that never presses the gas gets stuck with a negative return', () => {
  // A net whose output biases pick coast/brake every time (heads: steer 5, pedals 3, boost 2).
  const bias = [0, 0, 0, 0, 0, 0, 10, 10, 0, 0];
  const net = Sov.loadNet({ sizes: [IO.OBS_DIM, 1, 1, A], W: [new Array(IO.OBS_DIM).fill(0), [0], new Array(A).fill(0)], b: [[0], [0], bias] });
  const r = E.runEpisode({ seed: 1, net, greedy: true, track: D.TRACKS[0], maxT: 30 });
  assert.equal(r.outcome, 'stuck');
  let ret = 0; for (const x of r.rews) ret += x;
  assert.ok(ret < 0);
});
