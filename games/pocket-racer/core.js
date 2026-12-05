/* Pocket Racer's driving rules, with no drawing, sound or input: track geometry, the handling
   and the rivals' racing line. The game (game.js) and the Sovereign trainer (tools/sovereign)
   both run this, so a car behaves the same in both. The handling must never change: old ghosts
   and records were set with it (tools/sovereign/test/racer-core.test.js checks it against
   recorded runs). */
(function (root) {
  const W = 800, H = 560, TRACK_W = 80, CAR_R = 13, STEP = 6;
  const TURN = 2.9;          // rad/s a car can turn once its tyres have full grip
  const TOP_SPEED = 300;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

  // Smooth closed curve through the control points, resampled to evenly spaced points.
  function buildPath(points) {
    const raw = [];
    const n = points.length;
    for (let i = 0; i < n; i++) {
      const p0 = points[(i - 1 + n) % n], p1 = points[i], p2 = points[(i + 1) % n], p3 = points[(i + 2) % n];
      for (let s = 0; s < 24; s++) {
        const t = s / 24, t2 = t * t, t3 = t2 * t;
        raw.push({
          x: 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          y: 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
        });
      }
    }
    const out = [raw[0]];
    let carry = 0, total = 0;
    for (let i = 1; i <= raw.length; i++) {
      const a = raw[i - 1], b = raw[i % raw.length];
      const seg = Math.hypot(b.x - a.x, b.y - a.y);
      total += seg;
      let along = STEP - carry;
      while (along <= seg) {
        const t = along / seg;
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        along += STEP;
      }
      carry = seg - (along - STEP);
    }
    if (Math.hypot(out[out.length - 1].x - out[0].x, out[out.length - 1].y - out[0].y) < STEP / 2) out.pop();
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length], b = out[(i + 1) % out.length];
      out[i].a = Math.atan2(b.y - a.y, b.x - a.x);
    }
    return { path: out, length: total };
  }

  // Radius of the curve at each point, measured across a few neighbours either side.
  function radii(p) {
    const n = p.length, k = 3, out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = p[(i - k + n) % n], b = p[i], c = p[(i + k) % n];
      const turn = Math.abs(angleDiff(Math.atan2(c.y - b.y, c.x - b.x), Math.atan2(b.y - a.y, b.x - a.x)));
      const arc = Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y);
      out[i] = turn > 1e-4 ? arc / turn : Infinity;
    }
    return out;
  }

  // Works out whether a layout can be raced, and where the trouble spots are so the editor can mark them.
  function checkTrack(points) {
    if (points.length < 3) return { ok: false, msg: 'Tap to place corners in driving order', bad: [], path: null };
    const { path: p, length } = buildPath(points);
    const n = p.length, bad = [], edge = TRACK_W / 2 + 6;
    let msg = '';
    const flag = (pt, why) => { bad.push(pt); msg ||= why; };
    p.forEach(pt => { if (pt.x < edge || pt.x > W - edge || pt.y < edge || pt.y > H - edge) flag(pt, 'Keep the track inside the field'); });
    radii(p).forEach((r, i) => { if (r < 35) flag(p[i], 'A corner is too tight to drive'); });
    // Points far apart along the track must also be far apart on screen, or the road overlaps itself.
    const apart = Math.ceil(170 / STEP);
    for (let i = 0; i < n; i += 2) {
      for (let j = i + apart; j < Math.min(n, i + n - apart); j += 2) {
        if (Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y) < TRACK_W + 14) { flag(p[i], 'The road runs into itself'); break; }
      }
    }
    if (!msg && length < 1000) msg = 'Make the loop a little longer';
    return { ok: !msg, msg, bad, path: p, length };
  }

  // The rivals' racing line: the centreline relaxed toward its neighbours, which straightens it
  // and cuts across apexes, while staying on the tarmac. Every point then gets a top speed: what
  // the car can turn through there, lowered ahead of corners to leave room for braking.
  function planRacingLine(path, rad) {
    const N = path.length;
    const lim = TRACK_W / 2 - CAR_R - 4;
    const nx = path.map(p => Math.cos(p.a + Math.PI / 2)), ny = path.map(p => Math.sin(p.a + Math.PI / 2));
    const lo = new Float32Array(N).fill(-lim), hi = new Float32Array(N).fill(lim);
    rad.forEach((r, i) => {
      const room = clamp(r - 110 / TURN, -lim, lim);
      if (angleDiff(path[(i + 3) % N].a, path[(i - 3 + N) % N].a) > 0) hi[i] = Math.min(hi[i], room);
      else lo[i] = Math.max(lo[i], -room);
    });
    const off = new Float32Array(N);
    for (const span of [24, 12, 6]) {
      for (let it = 0; it < 120; it++) {
        for (let i = 0; i < N; i++) {
          const a = (i - span + N) % N, b = (i + span) % N;
          const mx = (path[a].x + nx[a] * off[a] + path[b].x + nx[b] * off[b]) / 2;
          const my = (path[a].y + ny[a] * off[a] + path[b].y + ny[b] * off[b]) / 2;
          off[i] = clamp((mx - path[i].x) * nx[i] + (my - path[i].y) * ny[i], lo[i], hi[i]);
        }
      }
    }
    const line = path.map((p, i) => ({ x: p.x + nx[i] * off[i], y: p.y + ny[i] * off[i] }));
    const speed = Float32Array.from(radii(line), r => clamp(r * TURN * 0.9, 70, TOP_SPEED));
    for (let k = 0; k < 2 * N; k++) {
      const i = (N * 2 - 1 - k) % N, j = (i + 1) % N;
      const ds = Math.hypot(line[j].x - line[i].x, line[j].y - line[i].y);
      speed[i] = Math.min(speed[i], Math.sqrt(speed[j] ** 2 + 2 * 520 * ds));
    }
    return { off, nx, ny, lim, speed };
  }

  // Nearest path index to (x, y), searching around a hint index.
  function nearest(path, x, y, hint) {
    const N = path.length;
    let best = hint, bestD = Infinity;
    for (let k = -40; k <= 40; k++) {
      const i = (hint + k + N) % N;
      const d = (path[i].x - x) ** 2 + (path[i].y - y) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    return { i: best, d: Math.sqrt(bestD) };
  }

  // Cars drive straight through each other, so rivals never get in the way of a good lap.
  // The handling is the same as it always was, so old ghosts and records stay fair.
  function drive(path, car, dt, gas, brake, steer, useBoost) {
    const N = path.length;
    const top = car.offTrack ? 120 : TOP_SPEED * (useBoost ? 1.18 : 1);
    if (gas) car.v += (useBoost ? 760 : 420) * dt;
    if (brake) car.v -= (car.v > 0 ? 700 : 300) * dt;
    car.v -= car.v * (car.offTrack ? 2.2 : 0.5) * dt;
    car.v = Math.max(-90, Math.min(top, car.v));
    const grip = Math.min(1, Math.abs(car.v) / 110);
    car.a += steer * TURN * grip * Math.sign(car.v || 1) * dt;
    car.x += Math.cos(car.a) * car.v * dt;
    car.y += Math.sin(car.a) * car.v * dt;
    car.x = Math.max(CAR_R, Math.min(W - CAR_R, car.x));
    car.y = Math.max(CAR_R, Math.min(H - CAR_R, car.y));
    // Only for looks and sound: how hard the tyres are working.
    car.steer += (steer - car.steer) * Math.min(1, dt * 14);
    car.gas = gas;
    car.braking = brake && car.v > 20;
    const work = Math.abs(steer) * grip * clamp((car.v - 150) / 130, 0, 1) + (car.braking && car.v > 160 ? 0.5 : 0);
    car.slide += (Math.min(1, work) - car.slide) * Math.min(1, dt * 10);

    const near = nearest(path, car.x, car.y, car.idx);
    let step = near.i - car.idx;
    if (step > N / 2) step -= N;
    if (step < -N / 2) step += N;
    car.idx = near.i;
    car.dist += step;
    car.offTrack = near.d > TRACK_W / 2 + 4;
  }

  const api = { W, H, TRACK_W, CAR_R, STEP, TURN, TOP_SPEED, clamp, angleDiff, buildPath, radii, checkTrack, planRacingLine, nearest, drive };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RacerCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
