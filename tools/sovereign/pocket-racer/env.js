'use strict';
// Headless Pocket Racer races for the training lab: Sovereign's car on a built-in or random
// track, alone or against rule rivals driving the game's racing line. Fixed 60 Hz, one decision
// per IO.REPEAT frames, the last controls held in between. The handling is games/pocket-racer/
// core.js, the same code the game runs.
const Core = require('../../../games/pocket-racer/core.js');
const IO = require('../../../games/pocket-racer/sovereign-io.js');
const Sov = require('../../../assets/js/sovereign.js');
const D = require('../../../games/pocket-racer/data.js');
const { W, H, TRACK_W, CAR_R, STEP, TURN, TOP_SPEED, clamp, angleDiff } = Core;

const DT = 1 / 60;
// The game's boost and slipstream numbers (game.js).
const DRAFT_RANGE = 110, DRAFT_ANGLE = 0.6, BOOST_DRAIN = 2.2, BOOST_CHARGE = 0.35, BOOST_IDLE = 0.06;
// Reward: 1 per 300 px of progress, a small sting for running off the road, a bonus for
// finishing (more for finishing first), and a penalty for getting stuck or turning round.
const PROGRESS = STEP / 300, OFF_ROAD = 0.01, FINISH = 1, WIN = 1, STUCK = -1;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Tracks ----------

const prepared = new Map();
function prepare(t) {
  const key = t.id + ':' + t.points.join(';');
  if (!prepared.has(key)) {
    const { path, length } = Core.buildPath(t.points);
    const rad = Core.radii(path);
    prepared.set(key, { track: t, path, length, line: Core.planRacingLine(path, rad) });
  }
  return prepared.get(key);
}

// A random layout the track builder would accept: corners round a wobbly ring, in driving order.
function randomTrack(rng, id = 'rand') {
  for (let tries = 0; tries < 400; tries++) {
    const n = 5 + Math.floor(rng() * 8), cx = W / 2 + (rng() - 0.5) * 60, cy = H / 2 + (rng() - 0.5) * 40;
    const a0 = rng() * Math.PI * 2, dir = rng() < 0.5 ? 1 : -1, pts = [];
    for (let i = 0; i < n; i++) {
      const a = a0 + dir * (i + (rng() - 0.5) * 0.6) * Math.PI * 2 / n;
      const r = 0.45 + rng() * 0.55;
      pts.push([Math.round(cx + Math.cos(a) * r * (W / 2 - 70)), Math.round(cy + Math.sin(a) * r * (H / 2 - 60))]);
    }
    if (Core.checkTrack(pts).ok) return { id: `${id}-${tries}`, name: 'Random', points: pts };
  }
  return D.TRACKS[0];
}

// ---------- Cars ----------

// The game's grid (makeCar in game.js): two abreast, nine steps between rows.
function makeCar(trk, slot, extra) {
  const { path } = trk, N = path.length;
  const back = 8 + Math.floor(slot / 2) * 9, i = (N - back) % N, p = path[i], side = slot % 2 ? 1 : -1;
  return Object.assign({ x: p.x + Math.cos(p.a + Math.PI / 2) * side * 18, y: p.y + Math.sin(p.a + Math.PI / 2) * side * 18,
    a: p.a, v: 0, idx: i, dist: -back, lap: 0, offTrack: false, steer: 0, slide: 0, finished: null }, extra);
}

// The game's rival driver (aiInput in game.js, without blocking or catch-up): chase a point on
// the racing line ahead, hold its planned speed times pace, boost on long straights.
function rivalInput(trk, car, dt, rng) {
  const { path, line } = trk, N = path.length, { off, nx, ny, lim, speed } = line;
  car.laneT -= dt;
  if (car.laneT <= 0) { car.lane = (rng() * 2 - 1) * car.wander; car.laneT = 1.5 + rng() * 2; }
  const j = (car.idx + Math.round((24 + Math.max(0, car.v) * 0.22) / STEP)) % N;
  const o = clamp(off[j] + car.lane, -lim, lim);
  const dx = path[j].x + nx[j] * o - car.x, dy = path[j].y + ny[j] * o - car.y;
  const yaw = 2 * car.v * Math.sin(angleDiff(Math.atan2(dy, dx), car.a)) / Math.max(1, Math.hypot(dx, dy));
  const grip = Math.max(0.2, Math.min(1, Math.abs(car.v) / 110));
  const steer = clamp(yaw / (TURN * grip), -1, 1);
  const target = speed[(car.idx + 2) % N] * car.pace;
  let boost = false;
  if (car.boostRate) {
    car.tank = Math.min(1, car.tank + dt * 0.05 * car.boostRate);
    const ahead = speed[(car.idx + 12) % N] >= TOP_SPEED * 0.92 && speed[(car.idx + 2) % N] >= TOP_SPEED * 0.92;
    if (ahead && car.tank > 0.05 && car.v > TOP_SPEED * 0.8 && car.finished === null) { boost = true; car.tank = Math.max(0, car.tank - dt / BOOST_DRAIN); }
  }
  return { gas: car.v < target || boost, brake: car.v > target + 10 && !boost, steer, boost };
}

function drafting(me, cars) {
  for (const c of cars) {
    if (c === me) continue;
    const dx = c.x - me.x, dy = c.y - me.y, d = Math.hypot(dx, dy);
    if (d > DRAFT_RANGE || d < 14) continue;
    if (Math.abs(angleDiff(Math.atan2(dy, dx), me.a)) > DRAFT_ANGLE) continue;
    return true;
  }
  return false;
}

// ---------- One race ----------

// track: a track object (D.TRACKS entry or randomTrack). rivals: [{ pace, wander, boostRate }].
// Returns the transitions for training plus { outcome, place, time, laps }.
function runEpisode({ seed, net, greedy = false, track, laps = 2, rivals = [], maxT = 100, record = true }) {
  const rng = mulberry32(seed), actRng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const trk = prepare(track || D.TRACKS[Math.floor(rng() * D.TRACKS.length)]);
  const N = trk.path.length;
  const field = rivals.map((r, i) => makeCar(trk, i, { rival: true, pace: r.pace, wander: r.wander || 0, boostRate: r.boostRate || 0, lane: 0, laneT: rng() * 2, tank: 0.3 + rng() * 0.3 }));
  const me = makeCar(trk, rivals.length ? Math.max(3, rivals.length) : 0, { sov: true });
  const cars = [me, ...field];
  const obsBuf = new Float32Array(IO.OBS_DIM), act = new Int32Array(IO.HEADS.length), h = Sov.newState(net);
  const obs = [], acts = [], logps = [], rews = [];
  let tank = 0.4, t = 0, ctl = { gas: false, brake: false, steer: 0, boost: false }, stuckT = 0, best = me.dist, offT = 0, boostT = 0;
  let outcome = 'timeout', reward = 0, steps = 0;
  const maxSteps = Math.round(maxT / DT);

  while (steps < maxSteps) {
    if (steps % IO.REPEAT === 0) {
      if (obs.length) rews.push(reward);
      reward = 0;
      IO.observe(trk, me, cars, tank, obsBuf);
      const logits = Sov.forward(net, obsBuf, h);
      const logp = Sov.sample(logits, IO.HEADS, act, greedy, actRng);
      if (record) { obs.push(Float32Array.from(obsBuf)); acts.push(Int32Array.from(act)); logps.push(logp); }
      else obs.push(null);
      ctl = IO.applyAction(act);
    }
    // Sovereign's car: the player's boost rules (tank refills in a slipstream).
    tank = Math.min(1, tank + DT * (drafting(me, cars) ? BOOST_CHARGE : BOOST_IDLE));
    let useBoost = false;
    if (ctl.boost && tank > 0.01 && me.v > 40) { useBoost = true; tank = Math.max(0, tank - DT / BOOST_DRAIN); boostT += DT; }
    const before = me.dist;
    Core.drive(trk.path, me, DT, ctl.gas, ctl.brake, ctl.steer, useBoost);
    reward += (me.dist - before) * PROGRESS - (me.offTrack ? OFF_ROAD * DT * 20 : 0);
    if (me.offTrack) offT += DT;
    for (const c of field) {
      if (c.finished !== null) { const s = rivalInput(trk, c, DT, rng).steer; Core.drive(trk.path, c, DT, false, true, s, false); continue; }
      const inp = rivalInput(trk, c, DT, rng);
      Core.drive(trk.path, c, DT, inp.gas, inp.brake, inp.steer, inp.boost);
      if (Math.floor(c.dist / N) >= laps && c.finished === null) c.finished = t;
    }
    t += DT; steps++;
    // Stuck: no new ground for 4 seconds (spun round, wedged on the grass).
    if (me.dist > best) { best = me.dist; stuckT = 0; } else stuckT += DT;
    if (stuckT > 4) { reward += STUCK; outcome = 'stuck'; break; }
    if (Math.floor(me.dist / N) >= laps) {
      me.finished = t;
      const place = 1 + field.filter(c => c.finished !== null && c.finished < t).length;
      reward += FINISH + (field.length && place === 1 ? WIN : 0);
      outcome = 'finish';
      break;
    }
  }
  if (obs.length) rews.push(reward);
  const place = me.finished !== null ? 1 + field.filter(c => c.finished !== null && c.finished < me.finished).length : field.length + 1;
  const len = obs.length;
  return {
    obs: record ? concat(obs, Float32Array) : null, acts: record ? concat(acts, Int32Array) : null,
    logps: Float32Array.from(logps), rews: Float32Array.from(rews), len, outcome,
    trunc: outcome === 'timeout', place, time: me.finished, track: trk.track.id,
    progress: Math.max(0, me.dist) / N, offT, boostT, rivals: field.length,
  };
}

function concat(parts, T) {
  let n = 0; for (const p of parts) n += p.length;
  const a = new T(n); let o = 0;
  for (const p of parts) { a.set(p, o); o += p.length; }
  return a;
}

// A rule rival's lap time on a track at a pace (a clean run, no wander): the yardstick.
function ruleTime(track, { pace = 1, laps = 2, maxT = 100 } = {}) {
  const trk = prepare(track), N = trk.path.length;
  const c = makeCar(trk, 0, { pace, wander: 0, boostRate: 0, lane: 0, laneT: 99, tank: 0 });
  const rng = mulberry32(1);
  for (let t = 0; t < maxT; t += DT) {
    const inp = rivalInput(trk, c, DT, rng);
    Core.drive(trk.path, c, DT, inp.gas, inp.brake, inp.steer, false);
    if (Math.floor(c.dist / N) >= laps) return t + DT;
  }
  return null;
}

module.exports = { DT, mulberry32, prepare, randomTrack, makeCar, rivalInput, runEpisode, ruleTime };
