/* Apex GP race engine. Draws the world into a small canvas and scales it up with hard pixels.
   Chase and cockpit cameras use the classic projected road: a loop of short segments, each with
   a bend and a height. The top-down camera draws the circuit's real 2D shape (track.js).
   Sessions: practice (4 laps, clean laps count), qualifying (2 flying laps), race (five red
   lights, DRS, slipstream), time trial (5 laps against your ghost) and live (two real players).
   Menus live in ui.js; this file only runs a session and reports what happened. */
const ApexRace = (() => {
  const W = 960, H = 540;
  const LW = 960, LH = 540;          // chase and cockpit resolution (full size)
  const TW = 480, TH = 270;          // top-down resolution (x2)
  const SEG = 200, ROAD = 2000, RUMBLE = 3, DRAW = 190;
  const FOV = 100, DEPTH = 1 / Math.tan((FOV / 2) * Math.PI / 180);
  const STEP = 1 / 60;
  const MAX = SEG / STEP;            // one segment per step at top speed
  const ACCEL = MAX / 4.6, DECEL = -MAX / 5, BRAKE = MAX * 0.95;
  const C = 0.3;                     // how hard a bend pushes you wide
  const CAR_W = 560;                 // a car's width in road units: the road is about seven cars wide
  const KMH = 330 / MAX;
  const HW = 6;                    // road half-width in top-down units
  const TOPZ = 3.6;                  // top-down pixels per unit
  const AUTOPILOT = location.hash === '#autopilot';

  const D = ApexData, A = ApexArt, S = ApexSave;
  const canvas = document.getElementById('game');
  const ctx = Arcade.setupCanvas(canvas, W, H);
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.imageSmoothingEnabled = false; return [c, x]; };
  const [low, lctx] = mk(LW, LH);
  const G3 = typeof ApexGL !== 'undefined' ? ApexGL.create(LW, LH) : null;   // the 3D view (null without WebGL)
  const [top, tctx] = mk(TW, TH);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const fx = Sports.particles();
  const FONT = '"Press Start 2P", ui-monospace, monospace';

  let cfg = null, state = 'idle';   // idle | lights | racing | finished | paused
  let spec, theme, shape, segments = [], N = 0, trackLen = 0, bgDay = null, bgNight = null, mapPts = [];
  let line = null, topPaths = null, tex = null;
  let cars = [], player = null, ghost = null;
  let laps = 3, raceT = 0, lightsT = 0, goDelay = 0, finishT = 0, done = false;
  let wet = 0, wetTarget = 0, dark = 0, profWet = -1;
  let skyOff = 0, farOff = 0, midOff = 0, shakeAmt = 0;
  let cam = 'chase', looking = false;
  let msg = null;           // { text, color, t }
  let pausedFrom = null;

  // ---------- Building ----------

  const segAt = z => segments[(Math.floor((((z % trackLen) + trackLen) % trackLen) / SEG)) % N];
  const idxAt = z => Math.floor((((z % trackLen) + trackLen) % trackLen) / SEG) % N;
  const inRange = (i, [a, b]) => (i >= a && i <= b) || (i + N >= a && i + N <= b);

  function build(c) {
    spec = c;
    theme = D.THEMES[c.theme];
    shape = ApexTrack.build(c);
    N = shape.N;
    trackLen = N * SEG;
    const rnd = ApexTrack.rng(c.seed);
    segments = [];
    for (let i = 0; i < N; i++) {
      segments.push({
        index: i, curve: shape.curve[i], sprites: [], cars: [],
        y1: shape.height[i], y2: shape.height[(i + 1) % N],
        color: Math.floor(i / RUMBLE) % 2,
        n: {}, f: {},
      });
    }
    const frac = r => [Math.floor(r[0] * N), Math.floor(r[1] * N)];
    for (let i = 0; i < 3; i++) segments[i].start = true;
    if (c.tunnel) { const [a, b] = frac(c.tunnel); for (let i = a; i <= b; i++) segments[i].tunnel = true; }
    if (c.dirt) { const [a, b] = frac(c.dirt); for (let i = a; i <= b; i++) segments[i].dirt = true; }
    for (const z of shape.drs) for (let i = z[0]; i <= z[1]; i++) segments[i % N].drs = true;
    const street = c.style === 'street';
    const lit = c.cond === 'night' || c.cond === 'dusk';
    // Gravel traps on the outside of the bends.
    if (c.gravel || c.style === 'flow' || c.style === 'fast') {
      for (let i = 0; i < N; i++) {
        let m = 0;
        for (let k = -12; k <= 12; k++) { const cv = shape.curve[(i + k + N) % N]; if (Math.abs(cv) > Math.abs(m)) m = cv; }
        if (Math.abs(m) > 3) segments[i].gravel = -Math.sign(m);
      }
    }
    // Grandstands along the start straight.
    for (let i = 8; i < 70; i += 10) {
      segments[(N - i) % N].sprites.push({ kind: 'stand', offset: street ? -2.2 : -7.2 });
      segments[i].sprites.push({ kind: 'stand', offset: street ? 2.2 : 2.4 });
    }
    // Pit wall along the left of the start straight (the pit lane and garages sit behind it).
    if (!street) for (let i = -48; i < 40; i += 3) { const s = segments[(i + N) % N]; if (!s.tunnel) s.sprites.push({ kind: 'wall', offset: -1.5, wall: true, pit: true }); }
    for (let i = 0; i < N; i++) {
      const s = segments[i];
      if (street || s.tunnel) {
        if (i % 3 === 0 && !s.tunnel) for (const side of [-1, 1]) s.sprites.push({ kind: i % 12 === 0 ? 'wallboard' : 'wall', offset: side * 1.5, board: D.BOARDS[(i / 3) % D.BOARDS.length | 0], wall: true });
        if (i % 20 === 10 && !s.tunnel) s.sprites.push({ kind: theme.sprites[Math.floor(rnd() * theme.sprites.length)], offset: (rnd() < 0.5 ? -1 : 1) * (2.4 + rnd() * 1.6), board: D.BOARDS[Math.floor(rnd() * D.BOARDS.length)] });
      } else if (i > 70 && i < N - 70 && i % (5 + Math.floor(rnd() * 6)) === 0) {
        const side = s.gravel || (rnd() < 0.5 ? -1 : 1);
        const kind = theme.sprites[Math.floor(rnd() * theme.sprites.length)];
        s.sprites.push({ kind, offset: side * ((s.gravel ? 2.6 : 1.6) + rnd() * 2), board: D.BOARDS[Math.floor(rnd() * D.BOARDS.length)] });
        if (rnd() < 0.3) s.sprites.push({ kind: theme.sprites[0], offset: -side * (1.7 + rnd() * 2.5) });
      }
      if (!street && Math.abs(s.curve) > 3.5 && i % 5 === 0) s.sprites.push({ kind: 'barrier', offset: (s.gravel || -Math.sign(s.curve)) * 2.1 });
      if (lit && !s.tunnel && i % 12 === 0) for (const side of [-1, 1]) s.sprites.push({ kind: 'lamp', offset: side * 1.32 });
    }

    // Racing line: inside at the apex, wide on the way in and out.
    const g = (sig) => {
      const out = new Float32Array(N), R = Math.ceil(sig * 2.5);
      const w = []; let ws = 0;
      for (let k = -R; k <= R; k++) { const v = Math.exp(-(k * k) / (2 * sig * sig)); w.push(v); ws += v; }
      for (let i = 0; i < N; i++) { let s = 0; for (let k = -R; k <= R; k++) s += shape.curve[(i + k + N) % N] * w[k + R]; out[i] = s / ws; }
      return out;
    };
    const near = g(10), wide = g(32);
    line = new Float32Array(N);
    for (let i = 0; i < N; i++) line[i] = clamp((near[i] * 2.2 - wide[i] * 1.5) / 3.2, -0.72, 0.72);

    // Minimap and top-down paths.
    const xs = shape.pts.map(p => p[0]), ys = shape.pts.map(p => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const sc = Math.min(150 / (maxX - minX || 1), 100 / (maxY - minY || 1));
    mapPts = shape.pts.map(([x, y]) => [(x - minX) * sc, (y - minY) * sc]);
    mapPts.w = (maxX - minX) * sc;
    mapPts.h = (maxY - minY) * sc;
    const path = new Path2D(), kerbs = new Path2D(), walls = new Path2D();
    shape.pts.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
    path.closePath();
    let inK = false;
    for (let i = 0; i <= N; i++) {
      const k = Math.abs(shape.curve[i % N]) > 1.6, [x, y] = shape.pts[i % N];
      if (k && !inK) kerbs.moveTo(x, y); else if (k) kerbs.lineTo(x, y);
      inK = k;
    }
    if (street) for (const side of [-1, 1]) {
      shape.pts.forEach(([x, y], i) => { const [nx, ny] = normal(i); const px = x + nx * side * HW * 1.45, py = y + ny * side * HW * 1.45; if (i) walls.lineTo(px, py); else walls.moveTo(px, py); });
      walls.closePath();
    }
    topPaths = { path, kerbs, walls };
    const hex = col => '#' + col.match(/\d+/g).slice(0, 3).map(v => (+v).toString(16).padStart(2, '0')).join('');
    tex = {
      road: [hex(A.shade(theme.road[0], -0.22)), hex(A.mix(theme.road[0], '#ffffff', 0.12))],
      dirt: [hex(A.shade('#9a7a55', -0.22)), hex(A.mix('#9a7a55', '#ffffff', 0.12))],
      grass: [hex(A.mix(theme.grass[0], '#000000', 0.14)), hex(A.mix(theme.grass[0], '#ffffff', 0.16))],
    };
    G3?.build({ shape, segments, theme, spec: c, boards: D.BOARDS });
    bgDay = A.backgrounds(theme, W, H, false);
    bgNight = c.cond === 'night' || c.cond === 'dusk' ? A.backgrounds(theme, W, H, true) : null;
  }
  // The right-hand normal of the track at segment i (y points down).
  const normal = i => { const h = shape.head[i % N]; return [-Math.sin(h), Math.cos(h)]; };

  // Speed profile for a car: the fastest it can be going at each segment and still make every
  // bend ahead, given its grip and brakes. Used by the bots, the braking help and the line colours.
  function profile(perf, skill) {
    const grip = perf.grip * gripWet(perf);
    const top = MAX * perf.top * (1 - wet * 0.04) * skill;
    const v = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let m = 0;
      for (let k = 0; k < 4; k++) m = Math.max(m, Math.abs(shape.curve[(i + k) % N]));
      v[i] = Math.min(top, MAX * (grip * 0.92 / (Math.max(m, 0.05) * C)) * skill);
    }
    const dec = BRAKE * perf.brake * 0.78;
    for (let pass = 0; pass < 2; pass++) for (let i = N - 1; i >= 0; i--) {
      const nx = v[(i + 1) % N];
      v[i] = Math.min(v[i], Math.sqrt(nx * nx + 2 * dec * SEG));
    }
    return v;
  }
  const gripWet = perf => 1 - wet * (0.2 - (perf.wet - 0.86) * 0.6);

  // ---------- Session setup ----------

  function makeCar(entry, i) {
    return {
      ...entry, i, x: 0, speed: 0, dist: 0, lane: 0, lapsDone: 0, lapStart: 0, best: Infinity, lapTimes: [],
      finished: false, finishT: 0, slip: 0, drs: false, drsOK: false, mistake: 0, prof: null,
      clean: true, cleanLaps: 0, offT: 0, steer: 0,
    };
  }

  // cfg: { circuit, session, laps, cond, field, grid, level, ghost, onDone, onQuit, live }
  function start(c) {
    cfg = c;
    build(c.circuit);
    const cond = c.cond || c.circuit.cond;
    cfg.condNow = cond;
    wet = cond === 'rain' ? 0.75 + Math.random() * 0.25 : 0;
    wetTarget = wet;
    dark = cond === 'night' ? 1 : 0;
    laps = c.laps;
    const solo = c.session !== 'race' && c.session !== 'live';
    const field = solo ? c.field.filter(e => e.you) : c.field;
    cars = field.map(makeCar);
    player = cars.find(x => x.you);
    for (const car of cars) car.prof = profile(car.perf, car.you ? 1 : car.skill);
    profWet = wet;
    if (solo) {
      player.dist = -SEG * 70;
      player.speed = MAX * 0.55;
      player.lapStart = null;
    } else {
      const order = c.grid ? c.grid.map(i => cars[i]) : cars;
      order.forEach((car, k) => {
        car.grid = k + 1;
        car.dist = -(k + 1) * SEG * GRID_GAP - SEG * 2;
        car.x = car.lane = k % 2 ? 0.42 : -0.42;
      });
    }
    ghost = c.ghost ? { samples: c.ghost.s, best: c.ghost.t, dist: 0, x: 0, on: false } : null;
    player.ghostRec = [];
    fx.clear();
    Sports.clearSting();
    raceT = 0; lightsT = 0; finishT = 0; done = false; looking = false;
    goDelay = c.goDelay ?? 0.3 + Math.random() * 1.2;
    skyOff = farOff = midOff = 0;
    cam = S.data.settings.cam;
    state = solo ? 'racing' : 'lights';
    msg = null;
    player.overtakes = 0;
    player.prevPos = player.grid || 1;
    player.drsUses = 0;
    player.assisted = !!(S.data.settings.brakeHelp || S.data.settings.steerHelp || touchAuto());
    engine.start();
    const name = { practice: 'Practice', quali: 'Qualifying', trial: 'Time trial', race: 'Race', live: 'Live race' }[c.session];
    Sports.sting(`${spec.name}`, `${name} · ${laps} lap${laps === 1 ? '' : 's'} · ${D.COND_NAMES[cond]}`, '#ffc53d', 2.6);
    document.body.classList.add('apex-driving');
  }

  function stop() {
    state = 'idle';
    engine.stop();
    cfg = null;
    player = null;
    document.body.classList.remove('apex-driving');
  }

  // ---------- Input ----------

  const input = { left: false, right: false, gas: false, brake: false, steer: 0, analog: false };
  const touch = { left: false, right: false, gas: false, brake: false };
  const keys = {};
  let rebinding = null;
  const bound = (act, code) => (S.data.settings.keys[act] || []).includes(code);
  const touchAuto = () => S.data.settings.touch === 'auto' && touchUsed;
  let touchUsed = false;
  function readKeys() {
    const k = act => (S.data.settings.keys[act] || []).some(code => keys[code]);
    input.left = k('left') || touch.left;
    input.right = k('right') || touch.right;
    input.gas = k('gas') || touch.gas;
    input.brake = k('brake') || touch.brake;
    if (!input.analog) input.steer = input.left && !input.right ? -1 : input.right && !input.left ? 1 : 0;
    looking = k('look') || touch.look;
  }
  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (rebinding) { e.preventDefault(); rebinding(e.code); rebinding = null; return; }
    if (state === 'idle') return;
    keys[e.code] = true;
    if (bound('pause', e.code)) { if (state === 'paused') resume(); else pause(); return; }
    if (bound('camera', e.code) && !e.repeat && state !== 'paused') cycleCam();
    if (bound('full', e.code) && !e.repeat) fullscreen();
    if (e.code === 'KeyR' && !e.repeat) skipLap();
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    touchUsed = false;
    input.analog = false;
    readKeys();
  });
  window.addEventListener('keyup', e => { keys[e.code] = false; readKeys(); });
  function cycleCam() {
    const order = ['chase', 'cockpit', 'top'];
    cam = order[(order.indexOf(cam) + 1) % 3];
    S.data.settings.cam = cam;
    S.commit();
    flash(cam === 'chase' ? 'CHASE CAM' : cam === 'cockpit' ? 'COCKPIT CAM' : 'TOP-DOWN CAM', '#ffffff');
  }
  function fullscreen() {
    const el = document.querySelector('.stage');
    if (document.fullscreenElement) document.exitFullscreen?.();
    else el?.requestFullscreen?.().catch(() => {});
  }
  // Touch: buttons (left/right/brake/gas), or a joystick: slide anywhere on the left half.
  function hold(id, k) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      touch[k] = true; touchUsed = true; input.analog = false;
      if (k === 'cam') cycleCam();
      if (k === 'skip') skipLap();
      if (k === 'pause') { if (state === 'paused') resume(); else pause(); }
      readKeys();
    });
    for (const ev of ['pointerup', 'pointercancel']) el.addEventListener(ev, () => { touch[k] = false; readKeys(); });
  }
  for (const [id, k] of [['t-left', 'left'], ['t-right', 'right'], ['t-brake', 'brake'], ['t-gas', 'gas'], ['t-cam', 'cam'], ['t-look', 'look'], ['t-skip', 'skip'], ['t-pause', 'pause']]) hold(id, k);
  let joy = null;
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || state === 'idle') return;
    touchUsed = true;
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    if (S.data.settings.touch === 'joystick' && x < r.width / 2) {
      joy = { id: e.pointerId, x0: e.clientX };
      input.analog = true;
    } else {
      touch[x < r.width / 2 ? 'left' : 'right'] = true;
    }
    canvas.setPointerCapture(e.pointerId);
    readKeys();
  });
  canvas.addEventListener('pointermove', e => {
    if (!joy || e.pointerId !== joy.id) return;
    input.steer = clamp((e.clientX - joy.x0) / 50, -1, 1);
  });
  for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, e => {
    if (joy && e.pointerId === joy.id) { joy = null; input.steer = 0; input.analog = false; }
    touch.left = touch.right = false;
    readKeys();
  });

  // ---------- Simulation ----------

  const lapPos = c => (((c.dist % trackLen) + trackLen) % trackLen);
  const solo = () => cfg && cfg.session !== 'race' && cfg.session !== 'live';
  const flash = (text, color = '#ffffff', t = 1.6) => { msg = { text, color, t }; };

  function updatePlayer(dt) {
    const p = player;
    const i = idxAt(p.dist), seg = segments[i];
    const pct = p.speed / MAX;
    const set = S.data.settings;
    let surface = seg.dirt ? 0.82 : 1;
    const grip = p.perf.grip * gripWet(p.perf) * surface;
    let steer = input.steer, gas = input.gas, brake = input.brake;
    const auto = AUTOPILOT || state === 'finished';
    if (auto) ({ steer, gas, brake } = botDrive(p, dt));
    const touchAutoOn = touchAuto();
    if (touchAutoOn) gas = !brake;
    // Braking help: brake for you when you're too fast for what's ahead.
    if (!auto && (set.brakeHelp || touchAutoOn)) {
      const tgt = p.prof[(i + 2) % N];
      if (p.speed > tgt * 1.01) { brake = true; gas = false; }
      else if (p.speed > tgt * 0.985 && gas) gas = false;
    }
    // Steering help: drift toward the racing line when you aren't steering, and away from the edge.
    if (!auto && (set.steerHelp || touchAutoOn) && Math.abs(steer) < 0.1) steer = clamp((line[(i + 6) % N] - p.x) * 3, -0.7, 0.7);
    if (!auto && (set.steerHelp || touchAutoOn) && Math.abs(p.x) > 0.9 && Math.sign(steer) !== -Math.sign(p.x)) steer = -Math.sign(p.x) * 0.8;
    p.steer = steer;

    if (state === 'lights') { p.speed = 0; p.steerV = 0; return; }

    // Steering builds up over a moment rather than snapping, is quicker at middling speeds
    // than flat out, and scrubs a little speed when held hard. The bend pushes you wide.
    p.steerV = p.steerV || 0;
    p.steerV += (steer - p.steerV) * Math.min(1, dt * (Math.abs(steer) > Math.abs(p.steerV) ? 9 : 14));
    const turn = pct < 0.35 ? pct / 0.35 : 1 - (pct - 0.35) * 0.35;
    p.x += p.steerV * dt * 2.1 * turn * Math.min(1, pct * 3);
    p.x -= dt * 2 * pct * pct * seg.curve * C / grip;
    if (Math.abs(p.steerV) > 0.6 && pct > 0.5) p.speed -= MAX * 0.04 * Math.abs(p.steerV) * dt;

    // DRS: opens on its own in a zone if you're eligible; closes when you brake.
    updateDrs(p, i, brake);
    const top = MAX * p.perf.top * (1 - wet * 0.04) * (p.drs ? 1.06 : 1) * (p.slip > 0.4 ? 1.035 : 1);
    if (gas) p.speed += ACCEL * p.perf.accel * (1.25 - pct * 0.6) * dt * (p.speed < top ? 1 : 0);
    else if (brake) p.speed -= BRAKE * p.perf.brake * dt;
    else p.speed += DECEL * dt;
    if (p.speed > top) p.speed = Math.max(top, p.speed + DECEL * dt);

    // Off the road: grass slows you, gravel slows you a lot, walls stop you.
    const ax = Math.abs(p.x);
    if (ax > 1.12) {
      if (p.clean && state === 'racing' && p.lapsDone >= 0 && p.dist > 0) { p.clean = false; if (cfg.session !== 'race') flash('TRACK LIMITS · LAP INVALID', '#ff5d5d'); }
      const gravel = seg.gravel && Math.sign(p.x) === seg.gravel && ax < 2.6;
      const stable = p.perf.stable;
      const lim = gravel ? MAX / 6 : MAX / 3.2;
      if (p.speed > lim) p.speed -= MAX * (gravel ? 1.4 : 0.7) * dt / stable;
      if (Math.random() < 0.5) fx.dust(W / 2 + (Math.random() - 0.5) * 140, H - 30, 2, gravel ? '#d8c890' : theme.grass[0], 70);
      if (Math.random() < 0.1) shakeAmt = Math.max(shakeAmt, 2);
    }
    // Walls on street circuits and in tunnels.
    if ((spec.style === 'street' || seg.tunnel) && ax > 1.17) {
      p.x = Math.sign(p.x) * 1.1;
      p.speed *= 0.72;
      p.clean = false;
      crash(0.8);
    } else if (ax > 1) {
      for (const sp of seg.sprites) {
        const s = A.sprite(sp.kind, sp.board);
        const half = s.world / ROAD / 2;
        if (Math.abs(p.x - sp.offset) < half + CAR_W / ROAD / 2 && Math.sign(p.x) === Math.sign(sp.offset) && Math.abs(sp.offset) > 1.2) {
          p.speed = MAX / 7;
          p.x = sp.offset > 0 ? sp.offset - half - CAR_W / ROAD / 2 - 0.02 : sp.offset + half + CAR_W / ROAD / 2 + 0.02;
          p.clean = false;
          crash();
          break;
        }
      }
    }
    p.x = clamp(p.x, -3.5, 3.5);
    p.speed = clamp(p.speed, 0, MAX * 1.15);

    // Contact with other cars and the slipstream behind them.
    p.slip = Math.max(0, p.slip - dt * 0.8);
    for (const c of cars) {
      if (c === p || c.remote && cfg.session === 'live' && !cfg.collide) continue;
      const gap = c.dist - p.dist;
      if (gap > SEG && gap < SEG * 14 && Math.abs(c.x - p.x) < 0.35 && p.speed > MAX * 0.6) p.slip = Math.min(1, p.slip + dt * 1.6);
    }
  }

  // Car-to-car contact. Every car is a box CAR_LEN long and CAR_W wide. Overlapping pairs are
  // pushed apart along the shallower overlap. A hit from behind slows the car behind and shoves
  // the one in front. A side hit knocks both cars sideways and scrubs a little speed.
  const CAR_LEN = SEG * 3.4;
  const GRID_GAP = 4.5;   // segments between grid slots (a car is 3.4 long)
  function contacts(dt) {
    const wid = CAR_W / ROAD;
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      if ((a.remote || b.remote) && cfg.session === 'live' && !cfg.collide) continue;
      if (a.finished || b.finished) continue;
      let dz = b.dist - a.dist;
      dz = ((dz % trackLen) + trackLen * 1.5) % trackLen - trackLen / 2;
      const dx = b.x - a.x;
      const ox = wid - Math.abs(dx), oz = CAR_LEN - Math.abs(dz);
      if (ox <= 0 || oz <= 0) continue;
      let hit;
      if (oz / CAR_LEN < ox / wid) {
        // Nose to tail.
        const [rear, front] = dz > 0 ? [a, b] : [b, a];
        const rel = rear.speed - front.speed;
        if (rel > 0) {
          rear.speed -= rel * 0.8;
          front.speed += rel * 0.45;
        }
        // Back the rear car out of the overlap, unless that would take it back over the line.
        if (!rear.remote && Math.floor((rear.dist - oz) / trackLen) === Math.floor(rear.dist / trackLen)) rear.dist -= oz;
        rear.speed = Math.min(rear.speed, front.speed * 0.98);
        // A glancing push sideways so cars don't stack up nose to tail.
        const s = Math.sign(dx) || (Math.random() < 0.5 ? -1 : 1);
        rear.x -= s * 0.02; front.x += s * 0.02;
        hit = Math.max(0, rel);
      } else {
        // Side by side.
        const s = Math.sign(dx) || 1;
        const push = ox / 2 + 0.005;
        if (!a.remote) a.x -= s * push;
        if (!b.remote) b.x += s * push;
        a.knock = -s * 0.5; b.knock = s * 0.5;
        a.speed *= 0.985; b.speed *= 0.985;
        hit = Math.abs(a.speed - b.speed) * 0.3 + MAX * 0.08;
        if (!a.you) a.lane = clamp(a.lane - s * 0.15, -0.86, 0.86);
        if (!b.you) b.lane = clamp(b.lane + s * 0.15, -0.86, 0.86);
      }
      for (const c of [a, b]) c.x = clamp(c.x, -3, 3);
      if ((a.you || b.you) && hit > MAX * 0.03 && (player.hitT || 0) <= 0) {
        crash(clamp(hit / (MAX * 0.25), 0.25, 1.2));
        player.hitT = 0.25;
        player.contacts = (player.contacts || 0) + 1;
      }
    }
    if (player.hitT > 0) player.hitT -= dt;
    // Knock-back: a sideways shove that dies away.
    for (const c of cars) if (c.knock) {
      c.x += c.knock * dt;
      c.knock *= Math.exp(-dt * 6);
      if (Math.abs(c.knock) < 0.01) c.knock = 0;
    }
  }

  function updateDrs(c, i, braking) {
    const inZone = segments[i].drs;
    if (!inZone) { c.drs = false; c.drsOK = false; c.drsSeen = false; return; }
    if (!c.drsSeen) {
      // Detection at the start of the zone: within a second of the car ahead (from lap 2 in a race).
      c.drsSeen = true;
      if (cfg.session !== 'race' && cfg.session !== 'live') c.drsOK = true;
      else {
        let gapT = Infinity;
        for (const o of cars) {
          if (o === c) continue;
          const d = o.dist - c.dist;
          if (d > 0) gapT = Math.min(gapT, d / Math.max(c.speed, MAX * 0.3));
        }
        c.drsOK = c.lapsDone >= 1 && gapT < 1;
      }
      if (c.drsOK) { c.drs = true; if (c.you) { c.drsUses++; Sports.sfx.select(); } }
    }
    if (braking) c.drs = false;
  }

  function crash(k = 1) {
    shakeAmt = Math.max(shakeAmt, 8 * k);
    Sports.sfx.thud(k);
    fx.sparks(W / 2, H - 50, Math.round(14 * k), '#ffd86b', 200);
  }

  // Bot drivers: follow their speed profile and the racing line, pass slower cars, defend,
  // and (at lower levels) make the odd mistake.
  function botDrive(c, dt) {
    const i = idxAt(c.dist);
    const ai = c.you ? 3 : D.LEVELS[cfg.level ?? 1].ai;
    let target = c.prof[(i + 2) % N];
    if (!c.you && ai <= 1) {
      c.mistake = Math.max(0, c.mistake - dt);
      if (c.mistake <= 0 && Math.random() < dt * (ai === 0 ? 0.05 : 0.02)) { c.mistake = 1.1; c.wide = Math.random() < 0.5 ? 0.5 : 0; }
      if (c.mistake > 0) target *= 0.8;
    }
    let want = line[(i + 8) % N] + (c.mistake > 0 ? (c.wide || 0) * -Math.sign(segments[i].curve) : 0);
    for (const o of cars) {
      if (o === c) continue;
      const gap = o.dist - c.dist;
      // Pass: pick the open side of a slower car ahead.
      if (gap > 0 && gap < SEG * 18 && Math.abs(o.x - want) < 0.46 && o.speed < c.speed + 150) {
        // The inside of the next bend if there's room, otherwise the wider side of the road.
        const bend = segments[(i + 20) % N].curve;
        const side = Math.abs(bend) > 1.5 ? Math.sign(bend) : (o.x > 0 ? -1 : 1);
        want = clamp(o.x + side * 0.6, -0.86, 0.86);
        if (Math.abs(want - o.x) < 0.45) want = o.x - side * 0.6;
      }
      // Defend against you on the straights (Pro and up).
      if (!c.you && ai >= 2 && o.you && gap < 0 && gap > -SEG * 10 && o.speed > c.speed * 0.98 && Math.abs(segments[i].curve) < 1.5) want = lerp(want, clamp(o.x, -0.7, 0.7), 0.45);
      // Hold off if boxed in.
      if (gap > 0 && gap < CAR_LEN * 1.4 && Math.abs(o.x - c.x) < CAR_W / ROAD * 1.1 && c.speed > o.speed) target = Math.min(target, o.speed * 0.995);
      // Leave a car's width when alongside.
      if (Math.abs(gap) < CAR_LEN && Math.abs(o.x - c.x) < CAR_W / ROAD * 1.25) want = c.x + Math.sign(c.x - o.x || 1) * 0.15;
    }
    c.lane = lerp(c.lane, clamp(want, -0.86, 0.86), 0.06);
    const steer = clamp((c.lane - c.x) * 6, -1, 1);
    return { steer, gas: c.speed < target, brake: c.speed > target * 1.03 };
  }

  function updateBot(c, dt) {
    const ctl = botDrive(c, dt);
    const i = idxAt(c.dist);
    updateDrs(c, i, ctl.brake);
    if (state === 'lights') return;
    const pct = c.speed / MAX;
    const top = MAX * c.perf.top * c.skill * (1 - wet * 0.04) * (c.drs ? 1.06 : 1) * (c.slip > 0.4 ? 1.035 : 1);
    if (ctl.gas) c.speed += ACCEL * c.perf.accel * (1.25 - pct * 0.6) * dt;
    else if (ctl.brake) c.speed -= BRAKE * c.perf.brake * 0.82 * dt;
    else c.speed += DECEL * dt * 0.4;
    c.speed = clamp(c.speed, 0, top);
    c.x = clamp(lerp(c.x, c.lane, dt * 2.4), -0.95, 0.95);
    c.slip = Math.max(0, c.slip - dt * 0.8);
    for (const o of cars) {
      if (o === c) continue;
      const gap = o.dist - c.dist;
      if (gap > SEG && gap < SEG * 14 && Math.abs(o.x - c.x) < 0.35 && c.speed > MAX * 0.6) c.slip = Math.min(1, c.slip + dt * 1.6);
    }
  }

  function skipLap() {
    if (!player || state !== 'racing' || !solo()) return;
    // Back to the run-up before the line for a fresh flying lap; the aborted lap isn't used up.
    const k = Math.floor(player.dist / trackLen);
    player.dist = Math.max(0, k) * trackLen - SEG * 70;
    if (k >= 1) player.lapsDone = k - 1;
    player.speed = MAX * 0.55;
    player.x = 0;
    player.lapStart = null;
    player.clean = true;
    player.ghostRec = [];
    if (ghost) ghost.on = false;
    flash('LAP RESET', '#ffc53d');
  }

  function step(dt) {
    if (state === 'lights') {
      lightsT += dt;
      if (lightsT > 4 + goDelay) { state = 'racing'; Sports.sfx.horn(); flash('GO!', '#3ddc84', 1); for (const c of cars) c.lapStart = 0; }
      updatePlayer(dt);
      return;
    }
    raceT += dt;
    // Weather: rain arrives in a storm; dusk turns to night past half distance.
    const prog = clamp((player.lapsDone + lapPos(player) / trackLen * (player.dist > 0 ? 1 : 0)) / laps, 0, 1);
    if (cfg.condNow === 'storm') wetTarget = prog > 0.35 ? 0.9 : 0;
    if (cfg.condNow === 'rain') wetTarget = 0.65 + 0.3 * Math.sin(raceT * 0.05);
    if (wetTarget > wet + 0.01 && wet === 0 && cfg.condNow === 'storm') flash('RAIN IS FALLING', '#9fd0ff', 2.5);
    wet = lerp(wet, wetTarget, dt * 0.05);
    if (wetTarget === 0 && wet < 0.01) wet = 0;
    if (cfg.condNow === 'dusk') {
      const was = dark;
      dark = clamp((prog - 0.3) / 0.35, 0, 1);
      if (was < 0.5 && dark >= 0.5) flash('LIGHTS ON', '#ffd86b', 2);
    }
    if (Math.abs(wet - profWet) > 0.08) { for (const c of cars) c.prof = profile(c.perf, c.you ? 1 : c.skill); profWet = wet; }

    updatePlayer(dt);
    for (const c of cars) if (!c.you && !c.remote) updateBot(c, dt);
    contacts(dt);
    if (cfg.session === 'live') cfg.live?.tick(dt, player);
    for (const c of cars) {
      const before = c.dist;
      c.dist += c.speed * dt;
      if (c.remote) { followRemote(c, dt); continue; }
      if (c.finished) continue;
      if (before < 0 && c.dist >= 0) { c.lapStart = raceT; c.clean = true; if (c.you) { c.ghostRec = []; if (ghost?.samples) ghost.on = true; } }
      // Ghost recording, every 0.1s of the lap.
      if (c.you && c.lapStart !== null && c.dist >= 0) {
        const t = raceT - c.lapStart;
        if (t >= c.ghostRec.length * 0.1) c.ghostRec.push([Math.round(lapPos(c)), Math.round(c.x * 100) / 100]);
      }
      const lapsNow = Math.floor(c.dist / trackLen);
      if (lapsNow > c.lapsDone && c.dist > 0) lapDone(c, lapsNow);
    }
    if (ghost && ghost.on) {
      const t = raceT - player.lapStart, k = Math.floor(t / 0.1), sm = ghost.samples;
      if (k < sm.length - 1) {
        const f = t / 0.1 - k, a = sm[k], b = sm[k + 1];
        let d = lerp(a[0], b[0] < a[0] ? b[0] + trackLen : b[0], f);
        ghost.dist = Math.floor(player.dist / trackLen) * trackLen + d;
        if (ghost.dist - player.dist > trackLen / 2) ghost.dist -= trackLen;
        ghost.x = lerp(a[1], b[1], f);
      } else ghost.on = false;
    }
    // Overtakes.
    if (!solo() && state === 'racing' && raceT > 4) {
      const pos = position(player);
      if (pos < player.prevPos) { player.overtakes += player.prevPos - pos; }
      player.prevPos = pos;
    }
    const seg = segAt(player.dist);
    const pct = player.speed / MAX;
    skyOff += seg.curve * pct * 0.0008;
    farOff += seg.curve * pct * 0.0016;
    midOff += seg.curve * pct * 0.0032;
    if (state === 'finished') {
      finishT += dt;
      if (finishT > (solo() ? 1.2 : 3.5) && !done) report();
    }
  }

  function lapDone(c, lapsNow) {
    const lap = raceT - (c.lapStart ?? raceT);
    const counted = c.lapStart !== null;
    if (counted) {
      c.lapTimes.push(lap);
      const valid = c.you ? c.clean : true;
      if (valid && lap < c.best) {
        c.best = lap;
        if (c.you) c.bestGhost = c.ghostRec;
      }
      if (c.you) {
        if (c.clean) {
          c.cleanLaps++;
          if (S.cleanLap(spec.id)) flash('RACING LINE UNLOCKED', '#3ddc84', 2.5);
        }
        const isBest = valid && lap <= c.best;
        if (solo()) fx.text(W / 2, H * 0.32, `${fmt(lap)}${!valid ? ' INVALID' : isBest ? ' BEST' : ''}`, !valid ? '#ff5d5d' : isBest ? '#b07aff' : '#ffffff', 30);
        else if (lapsNow < laps) fx.text(W / 2, H * 0.32, lapsNow === laps - 1 ? 'FINAL LAP' : `LAP ${lapsNow + 1}`, '#ffffff', 30);
        Sports.sfx.select();
      }
    }
    c.lapStart = raceT;
    c.lapsDone = lapsNow;
    c.clean = true;
    if (c.you) {
      c.ghostRec = [];
      if (ghost && ghost.samples) ghost.on = true;
    }
    if (lapsNow >= laps && !c.finished) {
      c.finished = true;
      c.finishT = raceT;
      if (c.you) {
        state = 'finished';
        cfg.live?.finish(player);
        if (!solo()) {
          const pos = position(player);
          fx.confetti(W / 2, H * 0.4, pos <= 3 ? 120 : 40, ['#1b1d22', '#f4f4f4', '#ffc53d']);
          if (pos === 1) Sports.sfx.win(); else Sports.sfx.good();
          Sports.sfx.cheer(pos <= 3 ? 1.4 : 0.6);
        } else Sports.sfx.good();
      }
    }
  }

  const ranking = () => [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishT - b.finishT;
    return a.finished ? -1 : b.finished ? 1 : b.dist - a.dist;
  });
  const position = c => ranking().indexOf(c) + 1;

  // Session over: hand the result to the menus.
  function report() {
    done = true;
    engine.stop();
    const order = ranking();
    const lead = order[0];
    const est = c => (c.finished ? c.finishT : raceT + (laps * trackLen - c.dist) / Math.max(1, c.speed || MAX * 0.8));
    const fastest = cars.filter(c => c.best < Infinity).sort((a, b) => a.best - b.best)[0];
    const res = {
      session: cfg.session, circuit: spec, laps, cond: cfg.condNow, wet: wet > 0.3 || cfg.condNow === 'rain', cam,
      order: order.map(c => ({ i: c.i, name: c.name, team: c.team, driver: c.driver, you: !!c.you, time: est(c), gap: c === lead ? 0 : est(c) - est(lead), best: c.best, grid: c.grid })),
      pos: order.indexOf(player) + 1,
      best: player.best, lapTimes: player.lapTimes, cleanLaps: player.cleanLaps, grid: player.grid,
      overtakes: player.overtakes, drsUses: player.drsUses, fastest: fastest ? fastest.i : -1,
      ghost: player.best < Infinity && player.bestGhost ? { t: player.best, s: player.bestGhost } : null,
      assisted: player.assisted || !!(S.data.settings.brakeHelp || S.data.settings.steerHelp),
    };
    document.body.classList.remove('apex-driving');
    // Online, the race carries on behind the results until the host has everyone's times.
    state = cfg.session === 'live' ? 'finished' : 'idle';
    const cb = cfg.onDone;
    cb?.(res);
  }

  // Simulated flying lap for a field entry (qualifying times for the bots).
  function simLap(entry) {
    const saved = cars, st = state;
    const c = makeCar(entry, 0);
    c.prof = profile(c.perf, c.skill);
    c.dist = -SEG * 120;
    c.speed = MAX * 0.6;
    cars = [c];
    state = 'racing';
    let t = 0, t0 = null;
    for (let k = 0; k < 60 * 400; k++) {
      updateBot(c, STEP);
      const before = c.dist;
      c.dist += c.speed * STEP;
      t += STEP;
      if (before < 0 && c.dist >= 0) t0 = t;
      if (t0 !== null && c.dist >= trackLen) break;
    }
    cars = saved;
    state = st;
    return t - (t0 ?? 0);
  }
  // Qualifying times for a field on a circuit (your entry gets Infinity: you set your own).
  function qualiTimes(circuit, field, level, cond) {
    const prevCfg = cfg;
    cfg = { level, session: 'quali' };
    build(circuit);
    wet = cond === 'rain' ? 0.8 : 0;
    const times = field.map(e => (e.you ? Infinity : simLap(e) * (1 + (Math.random() - 0.4) * 0.012)));
    cfg = prevCfg;
    return times;
  }

  function followRemote(c, dt) {
    const st = c.net;
    if (!st || !isFinite(st.d)) return;
    const lag = Math.min(0.2, (performance.now() - st.at) / 1000);
    const target = st.d + (+st.s || 0) * lag;
    if (Math.abs(target - c.dist) > SEG * 30) c.dist = target;
    else c.dist += (target - c.dist) * Math.min(1, dt * 6);
    c.x += (clamp(+st.x || 0, -3, 3) - c.x) * Math.min(1, dt * 10);
    c.speed = clamp(+st.s || 0, 0, MAX * 1.3);
    if (!c.finished) c.lapsDone = clamp(st.l | 0, 0, laps);
  }

  const fmt = t => (isFinite(t) ? `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}` : '—');

  // ---------- Engine sound ----------

  const engine = (() => {
    let osc = null, osc2 = null, filt = null, gain = null;
    return {
      start() {
        if (!Sports.ensure() || osc) return;
        const ac = Sports.ctx();
        osc = ac.createOscillator(); osc2 = ac.createOscillator();
        filt = ac.createBiquadFilter(); gain = ac.createGain();
        osc.type = 'sawtooth'; osc2.type = 'square';
        filt.type = 'lowpass'; filt.frequency.value = 900;
        gain.gain.value = 0;
        osc.connect(filt); osc2.connect(filt);
        filt.connect(gain).connect(Sports.master());
        osc.start(); osc2.start();
      },
      update(speed, revving) {
        const pct = speed / MAX;
        const gear = Math.min(7, Math.floor(pct * 8));
        if (!osc) return gear + 1;
        const ac = Sports.ctx();
        const rev = revving ? 0.4 + Math.sin(performance.now() / 90) * 0.1 : pct * 8 - gear;
        const f = 80 + gear * 12 + rev * 150;
        osc.frequency.setTargetAtTime(f, ac.currentTime, 0.03);
        osc2.frequency.setTargetAtTime(f * 0.5, ac.currentTime, 0.03);
        filt.frequency.setTargetAtTime(600 + pct * 1800, ac.currentTime, 0.05);
        gain.gain.setTargetAtTime(Arcade.load('muted', false) || state === 'paused' ? 0 : 0.03 + pct * 0.035, ac.currentTime, 0.05);
        return gear + 1;
      },
      stop() {
        if (!osc) return;
        gain.gain.setTargetAtTime(0, Sports.ctx().currentTime, 0.1);
        const o = osc, o2 = osc2;
        setTimeout(() => { o.stop(); o2.stop(); }, 400);
        osc = osc2 = null;
      },
    };
  })();

  // ---------- Rendering: chase and cockpit ----------

  const fogMix = (() => {
    const cache = new Map();
    const parse = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    return (col, fogCol, k) => {
      const q = Math.round(k * 12);
      const key = col + fogCol + q;
      if (!cache.has(key)) {
        const a = parse(col), b = parse(fogCol), t = q / 12;
        cache.set(key, `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`);
      }
      return cache.get(key);
    };
  })();
  const wetRoad = col => (wet > 0.2 ? fogMix(col, '#2a2e38', Math.min(0.5, wet * 0.45)) : col);

  function poly(c, x1, y1, x2, y2, x3, y3, x4, y4, color) {
    c.fillStyle = color;
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.lineTo(x3, y3); c.lineTo(x4, y4); c.closePath(); c.fill();
  }

  let HZ = H / 2;   // screen height of the horizon: high camera for the chase view
  function proj(o, relX, relY, relZ) {
    o.scale = DEPTH / relZ;
    o.x = W / 2 + o.scale * relX * W / 2;
    o.y = HZ - o.scale * relY * H / 2;
    o.w = o.scale * ROAD * W / 2;
    o.z = relZ;
  }

  function drawSegment(c, seg, fog, back) {
    // The far edge reaches 3px past itself so no seams show between strips at low resolution.
    const p1 = seg.n, p2 = { ...seg.f, y: seg.f.y - 3 };
    const k = seg.color;
    const fogC = dark > 0.5 ? '#0a0e24' : theme.fog;
    const f = col => fogMix(col, fogC, fog);
    c.fillStyle = f(theme.grass[k]);
    c.fillRect(0, p2.y, W, Math.max(0, p1.y - 3 - p2.y));
    // Gravel traps on the outside of bends.
    if (seg.gravel) {
      const s = back ? -seg.gravel : seg.gravel;
      const a1 = p1.x + s * p1.w * 1.14, a2 = p2.x + s * p2.w * 1.14, b1 = p1.x + s * p1.w * 2.5, b2 = p2.x + s * p2.w * 2.5;
      poly(c, a1, p1.y, b1, p1.y, b2, p2.y, a2, p2.y, f(k ? '#d8c890' : '#d0c088'));
    }
    const r1 = p1.w / 7, r2 = p2.w / 7;
    const rum = seg.dirt ? ['#8a6a45', '#a08060'] : theme.rumble;
    poly(c, p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, f(rum[k]));
    poly(c, p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, f(rum[k]));
    const road = seg.dirt ? (k ? '#9a7a55' : '#94744f') : wetRoad(theme.road[k]);
    poly(c, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, f(road));
    // Texture: speckles on the tarmac and the grass, fixed to the segment so they scroll with it.
    if (fog < 0.75 && p1.y - p2.y > 1.5) {
      const area = (p1.y - p2.y) * p1.w;
      const n = Math.min(70, Math.round(area / 260));
      let r = seg.index * 2654435761 >>> 0;
      const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
      const px = W / LW;
      const T = seg.dirt ? tex.dirt : tex.road;
      const dk = f(T[0]), lt = f(T[1]);
      for (let i = 0; i < n; i++) {
        const u = rnd() * 2 - 1, v = rnd();
        c.fillStyle = i % 3 ? dk : lt;
        c.fillRect(Math.round(lerp(p1.x + p1.w * u, p2.x + p2.w * u, v) / px) * px, Math.round(lerp(p1.y, p2.y, v) / px) * px, px * (1 + (rnd() < 0.3)), px);
      }
      const gd = f(tex.grass[0]), gl = f(tex.grass[1]);
      for (let i = 0; i < n; i++) {
        const side = i % 2 ? 1 : -1, u = side * (1.3 + rnd() * 5), v = rnd();
        c.fillStyle = i % 4 ? gd : gl;
        c.fillRect(Math.round(lerp(p1.x + p1.w * u, p2.x + p2.w * u, v) / px) * px, Math.round(lerp(p1.y, p2.y, v) / px) * px, px * 2, px);
      }
    }
    // White edge lines.
    const e1 = p1.w / 30, e2 = p2.w / 30;
    for (const s of [-1, 1]) poly(c, p1.x + s * p1.w, p1.y, p1.x + s * (p1.w - e1), p1.y, p2.x + s * (p2.w - e2), p2.y, p2.x + s * p2.w, p2.y, f('#e8e8e8'));
    if (seg.start) {
      const n = 10;
      for (let i = 0; i < n; i++) {
        const a = -1 + (2 * i) / n, b = -1 + (2 * (i + 1)) / n;
        poly(c, p1.x + p1.w * a, p1.y, p1.x + p1.w * b, p1.y, p2.x + p2.w * b, p2.y, p2.x + p2.w * a, p2.y, (i + seg.index) % 2 ? '#f4f4f4' : '#1b1d22');
      }
    }
    // Grid boxes behind the line.
    if (seg.index > N - 30 && seg.index % 3 === 0 && !back) {
      const g1 = p1.w / 10;
      for (const s of [-0.42, 0.42]) poly(c, p1.x + p1.w * s - g1, p1.y, p1.x + p1.w * s + g1, p1.y, p2.x + p2.w * s + g1 * 0.9, p2.y, p2.x + p2.w * s - g1 * 0.9, p2.y, f('#e8e8e8'));
    }
    // The racing line, coloured by how hard you need to brake.
    if (seg.lineCol) {
      const lx = back ? -line[seg.index] : line[seg.index];
      const l1 = p1.w / 14, l2 = p2.w / 14;
      const x1 = p1.x + p1.w * lx, x2 = p2.x + p2.w * lx;
      poly(c, x1 - l1, p1.y, x1 + l1, p1.y, x2 + l2, p2.y, x2 - l2, p2.y, seg.lineCol);
    }
  }

  // Tunnel walls and roof for one segment (drawn far to near with the sprites).
  function drawTunnel(c, seg) {
    const p1 = seg.n, p2 = seg.f, hgt = 2600;
    const t1 = p1.scale * hgt * H / 2, t2 = p2.scale * hgt * H / 2;
    const wc = seg.color ? '#3a3d46' : '#34373f';
    for (const s of [-1, 1]) {
      const a1 = p1.x + s * p1.w * 1.25, a2 = p2.x + s * p2.w * 1.25;
      poly(c, a1, p1.y, a1, p1.y - t1, a2, p2.y - t2, a2, p2.y, wc);
      poly(c, a1, p1.y - t1, s > 0 ? W * 2 : -W, p1.y - t1, s > 0 ? W * 2 : -W, p1.y + 2, a1, p1.y + 2, '#202228');
    }
    poly(c, p1.x - p1.w * 1.25, p1.y - t1, p1.x + p1.w * 1.25, p1.y - t1, p2.x + p2.w * 1.25, p2.y - t2, p2.x - p2.w * 1.25, p2.y - t2, '#24262c');
    c.fillStyle = '#202228';
    c.fillRect(-W, -H, W * 3, p1.y - t1 + H);
    if (seg.index % 4 === 0) {
      c.fillStyle = '#ffe9a8';
      const lw = p1.w * 0.4;
      c.fillRect(p1.x - lw / 2, p1.y - t1, lw, Math.max(1, t1 * 0.03));
      lights.push([p1.x, p1.y - t1, Math.max(4, p1.w * 0.25)]);
    }
  }

  const lights = [];   // glow spots for night: [x, y, r]

  function drawBackground(c, playerY, back) {
    const sky = dark >= 1 && bgNight ? bgNight : bgDay;
    const lift = clamp(playerY * 0.004, -40, 60);
    const layers = bg => {
      c.drawImage(bg.sky, 0, 0, W, H);
      for (const [img, off] of [[bg.far, farOff + (back ? 0.5 : 0)], [bg.mid, midOff + (back ? 0.5 : 0)]]) {
        const sx = ((off * W) % W + W) % W;
        c.drawImage(img, sx, 0, W, H, 0, lift, W, H);
      }
    };
    layers(sky);
    if (bgNight && dark > 0 && dark < 1) { c.globalAlpha = dark; layers(bgNight); c.globalAlpha = 1; }
    c.fillStyle = theme.grass[0];
    c.fillRect(0, bgDay.horizon + lift - 2, W, H);
    // Haze where the ground meets the sky.
    const hy0 = bgDay.horizon + lift, hz = c.createLinearGradient(0, hy0 - 30, 0, hy0 + 40);
    const fogC = dark > 0.5 ? '#0a0e24' : theme.fog;
    hz.addColorStop(0, fogC + '00'); hz.addColorStop(0.5, fogC + 'cc'); hz.addColorStop(1, fogC + '00');
    c.fillStyle = hz;
    c.fillRect(0, hy0 - 30, W, 70);
  }

  // dir 1: ahead (chase/cockpit). dir -1: looking back.
  function render3D(c, dir) {
    const cockpit = cam === 'cockpit';
    // Chase: a high camera well behind the car, looking down the road.
    const camH = cockpit ? 480 : 2300;
    const back = cockpit ? 60 : 2500;
    HZ = cockpit ? H * 0.5 : H * 0.36;
    const camZ = dir > 0 ? player.dist - back : player.dist + (cockpit ? 300 : 500);
    const base = segAt(camZ);
    const basePct = (((camZ % SEG) + SEG) % SEG) / SEG;
    const pSeg = segAt(player.dist);
    const pPct = (((player.dist % SEG) + SEG) % SEG) / SEG;
    const playerY = lerp(pSeg.y1, pSeg.y2, pPct) + (cockpit ? Math.sin(raceT * 37) * player.speed / MAX * 6 + (Math.abs(player.x) > 1 ? (Math.random() - 0.5) * 30 : 0) : 0);
    lights.length = 0;
    c.save();
    c.setTransform(LW / W, 0, 0, LH / H, 0, 0);
    c.save();
    c.translate(0, HZ - bgDay.horizon);
    drawBackground(c, playerY, dir < 0);
    c.restore();
    for (const s of segments) s.cars.length = 0;
    for (const car of cars) if (!car.you || dir < 0 || !cockpit) segAt(car.dist).cars.push(car);
    if (ghost?.on && cam !== 'top') segAt(ghost.dist).cars.push({ ghost: true, dist: ghost.dist, x: ghost.x, livery: player.livery });

    const set = S.data.settings;
    const showLine = set.line && S.lineUnlocked(spec.id) && !looking && state !== 'lights';
    const px = (dir > 0 ? player.x : -player.x) * ROAD;
    let maxy = H, x = 0, dx = -(base.curve * (dir > 0 ? basePct : 1 - basePct));
    const drawn = [];
    for (let n = 0; n < DRAW; n++) {
      const idx = ((base.index + n * dir) % N + N) % N;
      const seg = segments[idx];
      // Distance from the camera to the near and far edges of this segment.
      const nearZ = dir > 0 ? idx * SEG : (idx + 1) * SEG;
      let rz = (nearZ - camZ) * dir;
      rz = ((rz % trackLen) + trackLen) % trackLen;
      if (rz > trackLen - SEG * 2) rz -= trackLen;
      const yN = dir > 0 ? seg.y1 : seg.y2, yF = dir > 0 ? seg.y2 : seg.y1;
      seg.clip = maxy;
      proj(seg.n, x - px, yN - playerY - camH, rz);
      proj(seg.f, x + dx - px, yF - playerY - camH, rz + SEG);
      x += dx;
      dx += seg.curve;
      seg.fog = 1 - 1 / Math.exp((n / DRAW) * (n / DRAW) * 4.2);
      seg.back = dir < 0;
      drawn.push(seg);
      if (seg.n.z <= DEPTH || seg.f.y >= seg.n.y || seg.f.y >= maxy) { seg.hidden = true; continue; }
      seg.hidden = false;
      seg.lineCol = null;
      if (showLine && dir > 0) {
        const v = player.prof[idx];
        seg.lineCol = player.speed > v * 1.03 ? '#ff3a3a' : player.speed > v * 0.9 ? '#ffc53d' : 'rgba(61,220,132,0.85)';
      }
      drawSegment(c, seg, seg.fog, dir < 0);
      maxy = seg.n.y;
    }
    // Scenery, tunnels and cars, far to near.
    for (let n = drawn.length - 1; n > 0; n--) {
      const seg = drawn[n];
      if (seg.n.z <= DEPTH) continue;
      if (seg.tunnel && !seg.hidden) drawTunnel(c, seg);
      const scale = seg.n.scale;
      for (const sp of seg.sprites) {
        const s = A.sprite(sp.kind, sp.board);
        const w = s.world * scale * W / 2, h = w * (s.img.height / s.img.width);
        const off = dir > 0 ? sp.offset : -sp.offset;
        const sx = seg.n.x + scale * off * ROAD * W / 2;
        clipped(c, s.img, sx - w / 2, seg.n.y - h, w, h, seg.clip);
        if (s.light && dark > 0) lights.push([sx - w / 2 + w * s.light[0], seg.n.y - h + h * s.light[1], w * 0.3]);
      }
      for (const car of seg.cars) {
        let pct = (((car.dist % SEG) + SEG) % SEG) / SEG;
        if (dir < 0) pct = 1 - pct;
        const sc = lerp(seg.n.scale, seg.f.scale, pct);
        const cx = dir > 0 ? car.x : -car.x;
        const sx = lerp(seg.n.x, seg.f.x, pct) + sc * cx * ROAD * W / 2;
        const sy = lerp(seg.n.y, seg.f.y, pct);
        if (sc <= 0) continue;
        const w = CAR_W * 1.05 * sc * W / 2, h = w * ((dir > 0 ? 40 : 26) / 48);
        const steer = car.you ? (Math.abs(player.steer) > 0.2 ? Math.sign(player.steer) : 0) : 0;
        const img = dir > 0 ? A.carChase(car.livery, steer) : A.carFront(car.livery);
        if (car.you) car.scr = { x: sx, y: sy, w, h };
        if (car.ghost) c.globalAlpha = 0.45;
        clipped(c, img, sx - w / 2, sy - h, w, h, seg.clip);
        c.globalAlpha = 1;
        if (!car.ghost && dir > 0) {
          if (wet > 0.3 && car.speed > MAX * 0.4 && sy < seg.clip) {
            c.fillStyle = 'rgba(220,230,245,0.35)';
            for (let k = 0; k < 3; k++) c.fillRect(sx - w * 0.45 + Math.random() * w * 0.9, sy - h * (0.3 + Math.random() * 0.5), w * 0.12, h * 0.25);
          }
          if (dark > 0 || wet > 0.3) lights.push([sx, sy - h * 0.25, w * 0.2, '#ff3030']);
        }
      }
    }
    c.restore();
  }

  function clipped(c, img, x, y, w, h, clipY) {
    if (w < 1 || h < 1) return;
    const clipH = clipY ? Math.max(0, y + h - clipY) : 0;
    if (clipH >= h) return;
    const sh = img.height * (1 - clipH / h);
    c.drawImage(img, 0, 0, img.width, sh, x, y, w, h - clipH);
  }

  // Night lighting: darken, then add the light sources back.
  function lightPass(c, w, h, k, scaleX) {
    if (k <= 0) return;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = A.mix('#ffffff', '#2a3466', k * 0.8);
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'lighter';
    for (const [x, y, r, col] of lights) {
      const R = Math.max(2, r * scaleX);
      c.fillStyle = col === '#ff3030' ? `rgba(255,60,40,${0.25 * k})` : `rgba(255,220,140,${0.16 * k})`;
      c.fillRect(Math.round(x * scaleX - R), Math.round(y * scaleX - R * 0.6), Math.round(R * 2), Math.round(R * 1.2));
      c.fillRect(Math.round(x * scaleX - R / 2), Math.round(y * scaleX - R * 0.3), Math.round(R), Math.round(R * 0.6));
    }
    c.restore();
  }

  function rain(c, w, h, k, unit) {
    if (k <= 0.02) return;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = `rgba(30,45,70,${0.2 * k})`;
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(210,225,255,0.45)';
    const t = performance.now() / 1000;
    const n = Math.round(90 * k);
    for (let i = 0; i < n; i++) {
      const sx = Math.floor((i * 137.5 + t * 30 * (1 + (i % 3) * 0.3)) % w), sy = Math.floor((i * 53 + t * 300 * unit * (1 + (i % 4) * 0.2)) % h);
      c.fillRect(sx, sy, 1, 3 * unit);
    }
    c.restore();
  }

  function cockpitOverlay(c) {
    c.save();
    c.setTransform(LW / 320, 0, 0, LH / 180, 0, 0);
    cockpitDraw(c);
    c.restore();
  }
  function cockpitDraw(c) {
    const L = player.livery;
    const roll = (player.dist / 260) % 1;
    const st = player.steer;
    A.cockpitTyre(c, 6 + st * 3, 126, 46, 54, roll, L.stripe);
    A.cockpitTyre(c, 268 + st * 3, 126, 46, 54, roll, L.stripe);
    c.drawImage(A.cockpit(L), 0, 0);
    // Mirrors show the cars close behind.
    for (const o of cars) {
      if (o === player) continue;
      const gap = player.dist - o.dist;
      if (gap <= 0 || gap > SEG * 40) continue;
      const k = 1 - gap / (SEG * 40);
      const side = o.x < player.x ? 0 : 1;
      c.fillStyle = o.livery.c[0];
      const mx = side ? 256 + 11 : 42 + 11, sz = Math.max(2, Math.round(2 + k * 6));
      c.fillRect(Math.round(mx - sz / 2 + (o.x - player.x) * 4), Math.round(125 - sz / 2), sz, Math.max(1, sz - 2));
    }
    // Steering wheel.
    const gear = state === 'lights' ? 'N' : engine.update(player.speed, state === 'lights');
    const wheel = A.wheel(L, gear, Math.round(player.speed * KMH), player.drs);
    c.save();
    c.translate(160, 166);
    c.rotate(st * 0.6);
    c.drawImage(wheel, -42, -20);
    c.restore();
  }

  // ---------- Rendering: top-down ----------

  function worldPos(dist, x) {
    const z = (((dist % trackLen) + trackLen) % trackLen) / SEG;
    const i = Math.floor(z) % N, f = z - Math.floor(z);
    const a = shape.pts[i], b = shape.pts[(i + 1) % N];
    const [nx, ny] = normal(i);
    const h0 = shape.head[i];
    let dh = shape.head[(i + 1) % N] - h0;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    return [lerp(a[0], b[0], f) + nx * x * HW, lerp(a[1], b[1], f) + ny * x * HW, h0 + dh * f];
  }

  function renderTop(c) {
    const [px, py, ph] = worldPos(player.dist, player.x);
    const zoom = TOPZ * (1.15 - Math.min(0.3, player.speed / MAX * 0.3));
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = theme.grass[0];
    c.fillRect(0, 0, TW, TH);
    c.translate(TW / 2, TH * 0.66);
    c.scale(zoom, zoom);
    c.rotate(-(ph + Math.PI / 2));
    c.translate(-px, -py);
    // Grass stripes.
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = theme.grass[1];
    c.lineWidth = HW * 9;
    c.stroke(topPaths.path);
    c.strokeStyle = theme.off;
    c.lineWidth = HW * 3.4;
    c.stroke(topPaths.path);
    if (topPaths.walls) { c.strokeStyle = '#b8bcc4'; c.lineWidth = 1.2; c.stroke(topPaths.walls); }
    c.lineCap = 'butt';
    c.strokeStyle = theme.rumble[0];
    c.lineWidth = HW * 2 + 1.6;
    c.stroke(topPaths.kerbs);
    c.setLineDash([2, 2]);
    c.strokeStyle = theme.rumble[1];
    c.stroke(topPaths.kerbs);
    c.setLineDash([]);
    c.lineCap = 'round';
    c.strokeStyle = '#e8e8e8';
    c.lineWidth = HW * 2 + 0.5;
    c.stroke(topPaths.path);
    c.strokeStyle = wetRoad(theme.road[0]);
    c.lineWidth = HW * 2 - 0.4;
    c.stroke(topPaths.path);
    // Dirt sector.
    const pi = idxAt(player.dist);
    const near = [];
    for (let k = -60; k < 200; k++) near.push((pi + k + N) % N);
    for (const i of near) {
      const s = segments[i];
      if (!s.dirt && !s.start && !(s.index > N - 30 && s.index % 6 === 0)) continue;
      const [x0, y0] = shape.pts[i], [nx, ny] = normal(i), h = shape.head[i];
      c.save(); c.translate(x0, y0); c.rotate(h);
      if (s.dirt) { c.fillStyle = '#9a7a55'; c.fillRect(-0.6, -HW, 1.2, HW * 2); }
      if (s.start) for (let k = 0; k < 8; k++) { c.fillStyle = (k + i) % 2 ? '#f4f4f4' : '#1b1d22'; c.fillRect(0, -HW + k * HW / 4, 1, HW / 4); }
      if (s.index > N - 30 && s.index % 6 === 0 && !s.start) { c.fillStyle = '#e8e8e8'; for (const g of [-0.42, 0.42]) c.fillRect(0, g * HW - 0.9, 0.4, 1.8); }
      c.restore();
    }
    // Racing line.
    if (S.data.settings.line && S.lineUnlocked(spec.id)) {
      for (let k = 0; k < 160; k += 2) {
        const i = (pi + k) % N, [x0, y0] = shape.pts[i], [nx, ny] = normal(i);
        const v = player.prof[i];
        c.fillStyle = player.speed > v * 1.03 ? '#ff3a3a' : player.speed > v * 0.9 ? '#ffc53d' : '#3ddc84';
        c.fillRect(x0 + nx * line[i] * HW - 0.3, y0 + ny * line[i] * HW - 0.3, 0.6, 0.6);
      }
    }
    // Scenery near you.
    for (let k = -50; k < 140; k++) {
      const i = (pi + k + N) % N, s = segments[i];
      if (!s.sprites.length) continue;
      const [x0, y0] = shape.pts[i], [nx, ny] = normal(i);
      for (const sp of s.sprites) {
        const sx = x0 + nx * sp.offset * HW * 1.15, sy = y0 + ny * sp.offset * HW * 1.15;
        const spr = A.sprite(sp.kind, sp.board);
        if (sp.wall) continue;
        c.fillStyle = spr.top || '#888';
        const big = sp.kind === 'stand' || sp.kind === 'hangar' || sp.kind === 'building' || sp.kind === 'tent';
        if (big) { c.save(); c.translate(sx, sy); c.rotate(shape.head[i]); c.fillRect(-5, -2.5, 10, 5); c.fillStyle = 'rgba(0,0,0,0.2)'; c.fillRect(-5, 1.5, 10, 1); c.restore(); }
        else if (sp.kind === 'billboard' || sp.kind === 'barrier') { c.save(); c.translate(sx, sy); c.rotate(shape.head[i]); c.fillRect(-2.5, -0.4, 5, 0.8); c.restore(); }
        else if (sp.kind === 'lamp' || sp.kind === 'flag') { c.fillRect(sx - 0.4, sy - 0.4, 0.8, 0.8); if (sp.kind === 'lamp' && dark > 0) lights.push([sx, sy, 1.2]); }
        else { c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(sx - 1.2, sy - 0.8, 2.6, 2.6); c.fillStyle = spr.top; c.fillRect(sx - 1.4, sy - 1.4, 2.8, 2.8); }
      }
    }
    // Cars.
    const drawCar = (car, alpha = 1) => {
      const [x, y, h] = worldPos(car.dist, car.x);
      const img = A.carTop(car.livery);
      c.save();
      c.translate(x, y);
      c.rotate(h + Math.PI / 2 + (car.you ? player.steer * 0.12 : 0));
      const w = 12 / TOPZ, hh = 26 / TOPZ;
      c.globalAlpha = alpha;
      c.fillStyle = 'rgba(0,0,0,0.3)';
      c.fillRect(-w / 2 + 0.3, -hh / 2 + 0.5, w, hh);
      c.drawImage(img, -w / 2, -hh / 2, w, hh);
      c.restore();
      if (dark > 0 || wet > 0.3) { const [rx, ry] = worldPos(car.dist - SEG * 3, car.x); lights.push([rx, ry, 1.6, '#ff3030']); }
    };
    if (ghost?.on) drawCar({ dist: ghost.dist, x: ghost.x, livery: player.livery }, 0.45);
    for (const car of cars) if (!car.you) drawCar(car);
    drawCar(player);
    // Tunnel roofs.
    for (const i of near) {
      if (!segments[i].tunnel) continue;
      const [x0, y0] = shape.pts[i];
      c.save(); c.translate(x0, y0); c.rotate(shape.head[i]);
      c.fillStyle = 'rgba(40,42,48,0.85)';
      c.fillRect(-0.6, -HW * 1.5, 1.2, HW * 3);
      c.restore();
    }
    // Light positions are in world units: map them to the screen.
    const m = c.getTransform();
    for (const l of lights) { const X = m.a * l[0] + m.c * l[1] + m.e, Y = m.b * l[0] + m.d * l[1] + m.f; l[0] = X; l[1] = Y; l[2] *= zoom; }
    c.restore();
  }

  // ---------- HUD ----------

  function hud() {
    const pos = position(player);
    const pill = (x, y, w, h, a = 0.72) => { ctx.fillStyle = `rgba(10,12,20,${a})`; ctx.fillRect(x, y, w, h); ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(x, y, w, 2); };
    const txt = (s, x, y, size, col = '#f4f4f4', align = 'left') => { ctx.font = `${size}px ${FONT}`; ctx.textAlign = align; ctx.fillStyle = '#000'; ctx.fillText(s, x + 2, y + 2); ctx.fillStyle = col; ctx.fillText(s, x, y); };
    ctx.textBaseline = 'alphabetic';
    // Position tower (left), lap timer (top right, under the map).
    const box = (x, y, w, h) => { ctx.fillStyle = 'rgba(26,28,44,0.92)'; ctx.fillRect(x, y, w, h); ctx.strokeStyle = '#3a3f58'; ctx.lineWidth = 3; ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3); };
    const tag = n => n.replace(/^.\. /, '').slice(0, 3).toUpperCase();
    const lapT = player.lapStart === null || state === 'lights' ? 0 : Math.max(0, raceT - player.lapStart);
    if (solo()) {
      box(12, 12, 200, 92);
      txt(cfg.session === 'practice' ? 'PRACTICE' : cfg.session === 'quali' ? 'QUALIFYING' : 'TIME TRIAL', 26, 40, 10, '#ffc53d');
      txt(`LAP ${Math.min(laps, player.lapsDone + 1)}/${laps}`, 26, 64, 10);
      txt(`BEST ${fmt(player.best)}`, 26, 88, 8, '#b07aff');
    } else {
      const ord = ranking(), me = ord.indexOf(player);
      // Top three, then the cars around you.
      const show = [...new Set([0, 1, 2, me - 1, me, me + 1].filter(k => k >= 0 && k < ord.length))].sort((a, b) => a - b);
      const rh = 26, th = 36 + show.length * rh;
      box(12, 12, 190, th);
      txt(`LAP ${Math.min(laps, player.lapsDone + 1)}/${laps}`, 26, 38, 9, '#cfd6e6');
      show.forEach((k, r) => {
        const o = ord[k], y = 48 + r * rh;
        if (r && k - show[r - 1] > 1) { ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fillRect(26, y - 3, 160, 2); }
        if (o.you) { ctx.fillStyle = '#ffd84a'; ctx.fillRect(16, y, 182, rh - 2); }
        txt(String(k + 1), 40, y + 18, 11, o.you ? '#1a1c2c' : '#f4f4f4', 'right');
        ctx.fillStyle = o.livery.c[0]; ctx.fillRect(48, y + 4, 5, rh - 10);
        txt(o.you ? 'YOU' : tag(o.name), 62, y + 18, 11, o.you ? '#1a1c2c' : '#f4f4f4');
        if (!o.you && state === 'racing' && raceT > 3 && Math.abs(k - me) === 1) txt(`${k < me ? '+' : '-'}${(Math.abs(o.dist - player.dist) / Math.max(player.speed, MAX * 0.3)).toFixed(1)}`, 192, y + 17, 8, '#9aa3b5', 'right');
      });
    }

    // Minimap.
    const mw = mapPts.w + 20, mh = mapPts.h + 20, mx = W - mw - 12, my = 12;
    pill(mx, my, mw, mh, 0.6);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < mapPts.length; i += 4) { const [x, y] = mapPts[i]; i ? ctx.lineTo(mx + 10 + x, my + 10 + y) : ctx.moveTo(mx + 10 + x, my + 10 + y); }
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#f4f4f4';
    ctx.fillRect(mx + 10 + mapPts[0][0] - 3, my + 10 + mapPts[0][1] - 3, 6, 6);
    for (const car of [...cars].sort((a, b) => a.you - b.you)) {
      const i = idxAt(car.dist), [x, y] = mapPts[i];
      ctx.fillStyle = car.livery.c[0];
      const r = car.you ? 5 : 3;
      ctx.fillRect(mx + 10 + x - r, my + 10 + y - r, r * 2, r * 2);
      if (car.you) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(mx + 10 + x - r, my + 10 + y - r, r * 2, r * 2); }
    }

    box(W - 202, mapPts.h + 40, 190, 50);
    txt(fmt(lapT).replace(/(\.\d)\d\d$/, '$1'), W - 107, mapPts.h + 74, 16, player.clean ? '#f4f4f4' : '#ff5d5d', 'center');
    if (!solo() && isFinite(player.best)) txt(`BEST ${fmt(player.best)}`, W - 107, mapPts.h + 106, 8, '#b07aff', 'center');
    if (ghost && isFinite(ghost.best)) txt(`GHOST ${fmt(ghost.best)}`, W - 107, mapPts.h + 106, 8, '#9aa3b5', 'center');

    // Speed and gear.
    const gear = engine.update(player.speed, state === 'lights');
    if (cam !== 'cockpit') {
      box(W - 182, H - 96, 170, 84);
      txt(String(Math.round(player.speed * KMH)), W - 104, H - 50, 22, '#f4f4f4', 'right');
      txt('KM/H', W - 104, H - 26, 7, '#9aa3b5', 'right');
      ctx.fillStyle = '#ffd84a'; ctx.fillRect(W - 90, H - 84, 64, 60);
      txt(player.speed < 3 ? 'N' : String(gear), W - 58, H - 38, 26, '#1a1c2c', 'center');
    }
    // Indicators: SLIPSTREAM, DRS, REAR.
    const ind = (label, on, col, x) => { pill(x, H - 40, 108, 28, 0.6); txt(label, x + 54, H - 20, 8, on ? col : 'rgba(255,255,255,0.25)', 'center'); if (on) { ctx.fillStyle = col; ctx.fillRect(x, H - 40, 108, 3); } };
    const behind = cars.some(o => o !== player && player.dist - o.dist > 0 && player.dist - o.dist < Math.max(player.speed, MAX * 0.3) * 0.6);
    const zone = segAt(player.dist).drs;
    ind('SLIPSTREAM', player.slip > 0.4, '#ffffff', 12);
    ind('DRS', player.drs || zone, player.drs ? '#3ddc84' : '#ffc53d', 128);
    ind(looking ? 'LOOKING' : 'REAR', behind || looking, '#ff5d5d', 244);

    // Start lights: five reds, then out.
    if (state === 'lights' || (state === 'racing' && raceT < 1 && !solo())) {
      const lit = state === 'lights' ? Math.min(5, Math.floor(lightsT / 0.8)) : 0;
      pill(W / 2 - 160, 20, 320, 70, 0.85);
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = '#1b1d22';
        ctx.fillRect(W / 2 - 146 + i * 60, 28, 52, 54);
        ctx.fillStyle = i < lit ? '#ff2a2a' : '#3a1010';
        ctx.fillRect(W / 2 - 136 + i * 60, 38, 32, 32);
      }
      if (state === 'lights' && lit !== hud.lastLit) { hud.lastLit = lit; if (lit > 0) Sports.tone(440, { dur: 0.15, type: 'square', vol: 0.06 }); }
    }
    if (msg && msg.t > 0) {
      msg.t -= 1 / 60;
      txt(msg.text, W / 2, 130, 14, msg.color, 'center');
    }
    if (state === 'finished') {
      ctx.fillStyle = 'rgba(10,12,20,0.75)';
      ctx.fillRect(0, H * 0.28, W, 74);
      for (let i = 0; i < 24; i++) for (let j = 0; j < 2; j++) { ctx.fillStyle = (i + j) % 2 ? '#f4f4f4' : '#1b1d22'; ctx.fillRect(i * 40, H * 0.28 + j * 8 - 16, 40, 8); }
      txt(solo() ? `SESSION OVER  ${fmt(player.best)}` : `CHEQUERED FLAG  P${pos}`, W / 2, H * 0.28 + 48, 22, '#ffffff', 'center');
    }
    Sports.drawSting(ctx, W, H, 1 / 60);
  }

  function updateTopbar() {
    const $ = id => document.getElementById(id);
    if (!player || !$('pos')) return;
    $('pos').textContent = solo() ? { practice: 'PR', quali: 'Q', trial: 'TT' }[cfg.session] : `P${position(player)}`;
    $('lap').textContent = `${Math.min(laps, player.lapsDone + 1)}/${laps}`;
    $('speed').textContent = Math.round(player.speed * KMH);
  }

  // ---------- Pause ----------

  let onPause = null;
  function pause() {
    if (state !== 'racing' && state !== 'lights') return;
    if (cfg.session === 'live') { onPause?.(true); return; }
    pausedFrom = state;
    state = 'paused';
    onPause?.(false);
  }
  function resume() {
    if (state !== 'paused') return;
    state = pausedFrom || 'racing';
    for (const k of Object.keys(keys)) keys[k] = false;
    readKeys();
  }
  Arcade.onBlur(pause);

  // ---------- Loop ----------

  let last = performance.now(), acc = 0, idleDraw = null;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (player && (state === 'lights' || state === 'racing' || state === 'finished')) {
      acc += dt;
      while (acc >= STEP) { step(STEP); acc -= STEP; }
    } else acc = 0;
    ctx.save();
    if (shakeAmt > 0.3) ctx.translate((Math.random() - 0.5) * shakeAmt, (Math.random() - 0.5) * shakeAmt);
    shakeAmt = Math.max(0, shakeAmt - dt * 30);
    if (player && cfg && state !== 'idle') {
      ctx.imageSmoothingEnabled = false;
      const inTunnel = segAt(player.dist).tunnel;
      if (cam === 'top' && !looking) {
        lights.length = 0;
        renderTop(tctx);
        lightPass(tctx, TW, TH, Math.max(dark, inTunnel ? 0.3 : 0), 1);
        rain(tctx, TW, TH, wet, 1.5);
        ctx.drawImage(top, 0, 0, W, H);
      } else {
        if (G3) render3DGL(dt, inTunnel);
        else {
          render3D(lctx, looking ? -1 : 1);
          lightPass(lctx, LW, LH, Math.max(dark, inTunnel ? 0.45 : 0), LW / W);
        }
        if (cam === 'cockpit' && !looking) cockpitOverlay(lctx);
        else if (!looking) carEffects(lctx);
        rain(lctx, LW, LH, wet, 1);
        ctx.drawImage(low, 0, 0, W, H);
      }
      fx.update(state === 'paused' ? 0 : dt);
      fx.draw(ctx);
      hud();
      updateTopbar();
    } else if (idleDraw) {
      idleDraw(ctx, now / 1000);
    }
    ctx.restore();
    requestAnimationFrame(frame);
  }

  // The WebGL view: the 2D sky and hills behind, the 3D circuit and cars on top.
  function render3DGL(dt, inTunnel) {
    const mode = looking ? 'back' : cam === 'cockpit' ? 'cockpit' : 'chase';
    const out = G3.render({
      cars, player, mode, SEG, dt: state === 'paused' ? 0 : dt, dark, tunnel: inTunnel,
      ghost: ghost?.on ? { dist: ghost.dist, x: ghost.x, livery: player.livery } : null,
    });
    lctx.save();
    lctx.setTransform(LW / W, 0, 0, LH / H, 0, 0);
    lctx.imageSmoothingEnabled = false;
    HZ = out ? out.horizon * H / LH : H / 2;
    lctx.translate(0, HZ - bgDay.horizon);
    drawBackground(lctx, 0, looking);
    lctx.restore();
    lctx.drawImage(G3.canvas, 0, 0);
    player.scr = out && mode === 'chase' ? { x: out.car.x * W / LW, y: out.car.y * W / LW, w: out.car.w * W / LW, h: out.car.h * W / LW } : null;
  }

  // Spray and dust around your car (it is drawn with the others, at its place on the road).
  function carEffects(c) {
    const s = player.scr;
    if (!s) return;
    const k = LW / W, x = s.x * k, y = s.y * k, w = s.w * k, h = s.h * k;
    if (wet > 0.3 && player.speed > MAX * 0.3) {
      c.fillStyle = 'rgba(220,230,245,0.4)';
      for (let i = 0; i < 6; i++) c.fillRect(Math.round(x - w / 2 + Math.random() * w), Math.round(y - h * 0.3 + Math.random() * h * 0.4), 3, 2);
    }
    if (Math.abs(player.x) > 1.12 && player.speed > MAX * 0.2) {
      c.fillStyle = segAt(player.dist).gravel ? 'rgba(216,200,144,0.8)' : 'rgba(120,100,60,0.6)';
      for (let i = 0; i < 5; i++) c.fillRect(Math.round(x - w / 2 + Math.random() * w), Math.round(y - Math.random() * 6), 2, 2);
    }
  }

  requestAnimationFrame(frame);

  return {
    W, H, MAX, start, stop, pause, resume, qualiTimes, fmt, solo,
    get state() { return state; },
    get player() { return player; },
    get cars() { return cars; },
    setIdle: fn => { idleDraw = fn; },
    onPause: fn => { onPause = fn; },
    rebind: fn => { rebinding = fn; },
    setCam: c => { cam = c; },
    build,
    preview: (c) => { build(c); return { shape, theme, bgDay }; },
  };
})();
