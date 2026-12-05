/* Pocket Racer Sovereign's senses and controls: what the neural driver sees each decision and
   how its three choices become gas, brake, steering and boost. The game and the trainer
   (tools/sovereign/pocket-racer) both use this file, so a net trained headless drives the same
   on the page. Changing OBS_DIM or HEADS means training a new net. */
(function (root) {
  const Core = typeof module !== 'undefined' && module.exports ? require('./core.js') : root.RacerCore;
  const { TRACK_W, TOP_SPEED, angleDiff } = Core;

  // Decisions: steering (5 levels), pedals (gas, coast, brake), boost (off, on).
  const HEADS = [5, 3, 2];
  const STEER = [-1, -0.5, 0, 0.5, 1];
  const REPEAT = 3;   // sim frames per decision at 60 Hz (20 decisions a second)

  // Track ahead: points along the centreline at these many path steps (6 px each) ahead,
  // in the car's own frame. They spell out the corners coming up.
  const AHEAD = [6, 12, 18, 24, 32, 40, 50, 62, 76, 92, 110, 135];
  const SPEED_AT = [2, 12, 30];     // the racing line's planned speed this far ahead
  const RIVALS = 2;                 // nearest rivals seen
  const SEE = 320;                  // ...within this many px

  const L = { self: 0, ahead: 7, speed: 7 + AHEAD.length * 2, rivals: 7 + AHEAD.length * 2 + SPEED_AT.length };
  const OBS_DIM = L.rivals + RIVALS * 4;

  // ctx: { path, line } (line = Core.planRacingLine). car: a racer car. rivals: other cars.
  // tank: boost left (0-1). out: Float32Array(OBS_DIM).
  function observe(ctx, car, rivals, tank, out) {
    out.fill(0);
    const { path, line } = ctx, N = path.length, p = path[car.idx];
    const ca = Math.cos(car.a), sa = Math.sin(car.a);
    const he = angleDiff(p.a, car.a);
    const nx = Math.cos(p.a + Math.PI / 2), ny = Math.sin(p.a + Math.PI / 2);
    out[0] = Math.sin(he);
    out[1] = Math.cos(he);
    out[2] = ((car.x - p.x) * nx + (car.y - p.y) * ny) / (TRACK_W / 2);
    out[3] = car.v / TOP_SPEED;
    out[4] = car.offTrack ? 1 : 0;
    out[5] = tank;
    out[6] = car.v > 40 && tank > 0.01 ? 1 : 0;
    AHEAD.forEach((k, j) => {
      const q = path[(car.idx + k) % N], dx = q.x - car.x, dy = q.y - car.y;
      out[L.ahead + 2 * j] = (dx * ca + dy * sa) / 400;
      out[L.ahead + 2 * j + 1] = (-dx * sa + dy * ca) / 400;
    });
    SPEED_AT.forEach((k, j) => { out[L.speed + j] = line.speed[(car.idx + k) % N] / TOP_SPEED; });
    const near = [];
    for (const r of rivals) {
      if (r === car) continue;
      const dx = r.x - car.x, dy = r.y - car.y, d = Math.hypot(dx, dy);
      if (d < SEE) near.push({ r, dx, dy, d });
    }
    near.sort((a, b) => a.d - b.d);
    near.slice(0, RIVALS).forEach(({ r, dx, dy }, j) => {
      const o = L.rivals + 4 * j;
      out[o] = 1;
      out[o + 1] = (dx * ca + dy * sa) / SEE;
      out[o + 2] = (-dx * sa + dy * ca) / SEE;
      out[o + 3] = (r.v - car.v) / TOP_SPEED;
    });
    return out;
  }

  // act: Int32Array(HEADS.length) from Sov.sample.
  function applyAction(act) {
    return { steer: STEER[act[0]], gas: act[1] === 0, brake: act[1] === 2, boost: act[2] === 1 };
  }

  const api = { HEADS, STEER, REPEAT, AHEAD, SPEED_AT, OBS_DIM, LAYOUT: L, observe, applyAction };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RacerSovIO = api;
})(typeof window !== 'undefined' ? window : globalThis);
