(() => {
  const W = 960, H = 600, STEP = 1 / 240, WIN_ROUNDS = 5;
  const SUDDEN_AFTER = 18, LAVA_RISE = 16;
  const LEVELS = ['Easy', 'Normal', 'Hard'];
  const MULT = [0.6, 1, 1.5];
  const { VEHICLES, MAPS, PAINTS, HELMETS, TEAM } = HH;
  const { drawCar } = HHArt;
  const circle = (g, x, y, r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };

  const canvas = document.getElementById('game');
  const ctx = Arcade.setupCanvas(canvas, W, H);
  const ui = Arcade.overlay(document.getElementById('overlay'));
  const $ = id => document.getElementById(id);
  const fx = Gfx.particles(), shake = Gfx.shaker();
  const low = document.createElement('canvas');
  low.width = (W + HHArt.PAD * 2) / HHArt.PX;
  low.height = (H + HHArt.PAD * 2) / HHArt.PX;
  canvas.style.imageRendering = 'pixelated';

  function sparks(x, y, n, colors, speed, size) {
    fx.burst(n, () => {
      const a = Gfx.rand(0, Math.PI * 2), v = Gfx.rand(0.3, 1) * speed;
      return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 2.5, life: Gfx.rand(0.3, 0.9), size: Gfx.rand(1, 2) * size, shape: 'square', color: colors[Math.floor(Gfx.rand(0, colors.length))] };
    });
  }

  // ---------- Garage (saved) ----------

  const garage = { coins: 0, owned: {}, ride: 'buggy', ride2: 'monster', paint: 'team', helmet: 'classic', map: 'random', ...Arcade.load('helmet-havoc:garage', {}) };
  const store = () => { Arcade.save('helmet-havoc:garage', garage); $('coins').textContent = garage.coins.toLocaleString(); };
  const has = item => !item.cost || garage.owned[item.id];
  const vehicle = id => VEHICLES.find(v => v.id === id) || VEHICLES[0];

  // phase: 'menu' | 'wait' | 'count' | 'run' | 'gap' | 'over'
  let phase = 'menu', mode = null, level = 1, me = 0, names = ['You', 'Bot'];
  let map = MAPS[0], cars = null, loadout = [], wins = [0, 0], round = 0, clock = 0, countT = 0, gapT = 0, lava = H + 80, acc = 0, sendT = 0, time = 0, banner = '';
  const input = [0, 0];

  // ---------- Simulation (offline, or on the host) ----------

  function makeCar(i) {
    const v = vehicle(loadout[i].v), face = i ? -1 : 1;
    const [x, y] = map.spawn[i];
    return {
      v, face, x, y, a: 0, vx: 0, vy: 0, w: 0, m: v.mass, I: v.mass * 900, spin: 0, grounded: 0, dead: false, padT: 0,
      parts: v.parts.map(p => ({ ...p, x: p.x * face })),
      head: { ...v.head, x: v.head.x * face },
    };
  }

  function world(c, p) {
    const cos = Math.cos(c.a), sin = Math.sin(c.a);
    return { x: c.x + p.x * cos - p.y * sin, y: c.y + p.x * sin + p.y * cos };
  }

  function impulse(c, rx, ry, jx, jy, twist = 1) {
    c.vx += jx / c.m;
    c.vy += jy / c.m;
    c.w += ((rx * jy - ry * jx) / c.I) * twist;
  }

  function closest(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return [ax + dx * t, ay + dy * t];
  }

  // Calls fn(nx, ny, depth, line) for every piece of ground the circle overlaps.
  function touching(p, r, fn) {
    for (const l of map.lines) {
      for (let k = 1; k < l.pts.length; k++) {
        const [qx, qy] = closest(p.x, p.y, l.pts[k - 1], l.pts[k]);
        const d = Math.hypot(p.x - qx, p.y - qy);
        if (d < r && d > 0.001) fn((p.x - qx) / d, (p.y - qy) / d, r - d, l);
      }
    }
  }

  function ground(c, part, drive) {
    const p = world(c, part);
    touching(p, part.r, (nx, ny, depth, l) => {
      c.x += nx * depth;
      c.y += ny * depth;
      const rx = p.x - nx * part.r - c.x, ry = p.y - ny * part.r - c.y;
      const vx = c.vx - c.w * ry, vy = c.vy + c.w * rx;
      const vn = vx * nx + vy * ny;
      let jn = 0;
      if (vn < 0) {
        const rn = rx * ny - ry * nx;
        jn = (-(vn < -90 ? 1.25 : 1) * vn) / (1 / c.m + (rn * rn) / c.I);
        impulse(c, rx, ry, nx * jn, ny * jn);
      }
      if (l.bounce && ny < -0.5 && c.padT <= 0) { c.vy = -l.bounce; c.padT = 0.3; if (!dreaming) sound('boing'); }
      const tx = -ny, ty = nx;
      const vt = (c.vx - c.w * ry) * tx + (c.vy + c.w * rx) * ty;
      const grip = map.grip || 1;
      if (part.wheel) {
        c.grounded = 0.08;
        const want = drive ? drive * c.v.speed - vt : -vt * 0.02;
        const max = c.v.accel * c.m * STEP * grip * (drive ? 1 : 0.3);
        const j = Math.max(-max, Math.min(max, want * c.m));
        impulse(c, rx, ry, tx * j, ty * j, 0.25);
      } else {
        const j = Math.max(-jn * 0.3 * grip, Math.min(jn * 0.3 * grip, -vt * c.m));
        impulse(c, rx, ry, tx * j, ty * j);
      }
    });
  }

  function collide(a, b) {
    for (const pa of a.parts) {
      for (const pb of b.parts) {
        const p = world(a, pa), q = world(b, pb);
        const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy), min = pa.r + pb.r;
        if (d >= min || d < 0.001) continue;
        const nx = dx / d, ny = dy / d, push = (min - d) / (a.m + b.m);
        a.x -= nx * push * b.m; a.y -= ny * push * b.m;
        b.x += nx * push * a.m; b.y += ny * push * a.m;
        const cx = p.x + nx * pa.r, cy = p.y + ny * pa.r;
        const ax = cx - a.x, ay = cy - a.y, bx = cx - b.x, by = cy - b.y;
        const vn = (b.vx - b.w * by - (a.vx - a.w * ay)) * nx + (b.vy + b.w * bx - (a.vy + a.w * ax)) * ny;
        if (vn >= 0) continue;
        const ra = ax * ny - ay * nx, rb = bx * ny - by * nx;
        const j = (-1.35 * vn) / (1 / a.m + 1 / b.m + (ra * ra) / a.I + (rb * rb) / b.I);
        impulse(a, ax, ay, -nx * j, -ny * j);
        impulse(b, bx, by, nx * j, ny * j);
        if (vn < -160 && !dreaming) crunch(cx, cy, -vn);
      }
    }
  }

  const sawPos = s => ({ x: s.x + (s.swing ? Math.sin(clock * s.rate) * s.swing : 0), y: s.y });

  function knocked(c, other) {
    const h = world(c, c.head), r = c.head.r;
    let hit = false;
    touching(h, r - 1, () => { hit = true; });
    for (const p of other.parts) {
      const q = world(other, p);
      if (Math.hypot(q.x - h.x, q.y - h.y) < r + p.r - 1) hit = true;
    }
    for (const s of map.saws || []) {
      const q = sawPos(s);
      if (Math.hypot(q.x - h.x, q.y - h.y) < r + s.r) hit = true;
      if (c.parts.some(p => { const w = world(c, p); return Math.hypot(q.x - w.x, q.y - w.y) < p.r + s.r; })) {
        const d = Math.hypot(c.x - q.x, c.y - q.y) || 1;
        c.vx = ((c.x - q.x) / d) * 520;
        c.vy = ((c.y - q.y) / d) * 520 - 150;
        if (!dreaming) sound('saw');
      }
    }
    return hit || h.y > lava || c.y > (map.pit || H + 100);
  }

  function step() {
    const dead = advance();
    if (dead[0] || dead[1]) {
      Match.move({ k: 'ko', d: dead, s: snapshot() });
      knockout(dead);
    }
  }

  // One physics tick. Returns who got bonked.
  function advance() {
    clock += STEP;
    if (clock > SUDDEN_AFTER) lava = Math.min(lava, H + 20) - LAVA_RISE * STEP;
    cars.forEach((c, i) => {
      const drive = input[i];
      c.padT -= STEP;
      c.grounded -= STEP;
      c.vy += map.gravity * (c.v.float && c.vy > 0 ? c.v.float : 1) * STEP;
      if (c.grounded <= 0) {
        // In the air the pedals tilt the car: right leans back, left leans forward.
        c.w -= drive * c.v.spin * STEP;
        c.vx += drive * 90 * STEP;
      }
      c.w *= 1 - 0.7 * STEP;
      c.w = Math.max(-9, Math.min(9, c.w));
      const sp = Math.hypot(c.vx, c.vy);
      if (sp > 950) { c.vx *= 950 / sp; c.vy *= 950 / sp; }
      c.x += c.vx * STEP;
      c.y += c.vy * STEP;
      c.a += c.w * STEP;
      c.spin += (drive * c.v.speed * STEP) / 14;
      for (const part of c.parts) ground(c, part, drive);
    });
    collide(cars[0], cars[1]);
    return [knocked(cars[0], cars[1]), knocked(cars[1], cars[0])];
  }

  // ---------- Bot ----------

  // The bot tries each pedal choice on a copy of the world and takes the one that ends best.
  // Better levels look further ahead, decide more often and make fewer mistakes.
  const BOT = [{ every: 0.25, ahead: 0.3, slip: 0.3 }, { every: 0.14, ahead: 0.45, slip: 0.08 }, { every: 0.08, ahead: 0.6, slip: 0 }];
  let botT = 0, dreaming = false;

  const STATE = ['x', 'y', 'a', 'vx', 'vy', 'w', 'spin', 'grounded', 'padT'];

  function imagine(d, ahead) {
    const saved = cars.map(c => STATE.map(k => c[k])), was = [clock, lava, input[1]];
    dreaming = true;
    input[1] = d;
    let score = null;
    const ticks = Math.round(ahead / STEP);
    for (let n = 0; n < ticks && score === null; n++) {
      const [them, me2] = advance();
      if (me2) score = -3000 + n * 4;
      else if (them) score = 3000 - n * 4;
    }
    if (score === null) {
      const [o, c] = cars;
      const head = world(o, o.head), mine = world(c, c.head), nose = world(c, { x: 30 * c.face, y: 0 });
      score = -Math.hypot(nose.x - head.x, nose.y - head.y)
        - Math.abs(Math.atan2(Math.sin(c.a), Math.cos(c.a))) * 90
        + Math.min(120, Math.hypot(mine.x - o.x, mine.y - o.y)) * 0.8;
      if (clock > SUDDEN_AFTER - 3) score -= c.y * 1.5;
      // Don't end up heading out over a drop.
      if (map.pit && !(floorUnder(c.x + c.vx * 0.2, c.y) && floorUnder(c.x + c.vx * 0.55, c.y))) score -= 1500;
    }
    cars.forEach((c, i) => STATE.forEach((k, j) => { c[k] = saved[i][j]; }));
    [clock, lava, input[1]] = was;
    dreaming = false;
    return score;
  }

  const floorUnder = (x, y) => map.lines.some(l => l.pts.some((p, k) => k && p[1] > y - 10 && p[1] < H && (l.pts[k - 1][0] - x) * (p[0] - x) <= 0 && l.pts[k - 1][0] !== p[0]));

  function botThink(dt) {
    botT -= dt;
    if (botT > 0) return;
    const skill = BOT[level];
    botT = skill.every;
    if (Math.random() < skill.slip) { input[1] = Math.floor(Math.random() * 3) - 1; return; }
    let best = input[1], top = -Infinity;
    for (const d of [-1, 0, 1]) {
      const score = imagine(d, skill.ahead) + Math.random() * 8;
      if (score > top) { top = score; best = d; }
    }
    input[1] = best;
  }

  // ---------- Flow ----------

  const myPick = () => ({ v: garage.ride === 'random' ? Arcade.pick(VEHICLES.filter(has)).id : garage.ride, p: garage.paint, h: garage.helmet });
  let theirPick = null;

  function startMatch(s) {
    mode = s.mode;
    level = s.level;
    me = s.me;
    names = mode === 'cpu' ? ['You', `${LEVELS[level]} bot`] : s.names;
    wins = [0, 0];
    round = 0;
    cars = null;
    input[0] = input[1] = 0;
    held.clear();
    touches.clear();
    theirPick = mode === 'cpu' ? { v: Arcade.pick(VEHICLES).id, p: Arcade.pick(PAINTS).id, h: Arcade.pick(HELMETS).id }
      : mode === 'local' ? { v: garage.ride2 === 'random' ? Arcade.pick(VEHICLES.filter(has)).id : garage.ride2, p: 'team', h: 'classic' } : null;
    map = MAPS.find(m => m.id === (mode === 'online' ? s.data.map : garage.map)) || Arcade.pick(MAPS);
    updateHud();
    if (mode !== 'online') return hostRound();
    phase = 'wait';
    if (me === 1) Match.move({ k: 'pick', ...myPick() });
  }

  function hostRound() {
    // A random map choice moves to a new arena every round.
    if (round && mode !== 'online' && garage.map === 'random') map = Arcade.pick(MAPS.filter(m => m.id !== map.id));
    loadout = [myPick(), theirPick];
    Match.move({ k: 'go', l: loadout, m: map.id, w: wins, r: round });
    newRound();
  }

  function newRound() {
    cars = [makeCar(0), makeCar(1)];
    clock = acc = sendT = 0;
    botT = 0;
    lava = H + 80;
    banner = '';
    phase = 'count';
    countT = 2.4;
    updateHud();
  }

  function knockout(dead) {
    if (phase === 'gap' || phase === 'over') return;
    phase = 'gap';
    gapT = 2.2;
    cars.forEach((c, i) => {
      c.dead = dead[i];
      if (!dead[i]) return;
      const h = world(c, c.head);
      sparks(h.x, h.y, 40, ['#ffe14d', '#ffffff', TEAM[i]], 380, 6);
    });
    shake.add(0.9);
    const winner = dead[0] && dead[1] ? -1 : dead[0] ? 1 : 0;
    if (winner >= 0) wins[winner]++;
    banner = winner < 0 ? 'Double bonk!' : mode !== 'local' && winner === me ? 'BONK! Your point' : `BONK! ${names[winner]} scores`;
    round++;
    sound('ko');
    updateHud();
  }

  function finishMatch() {
    phase = 'over';
    const winner = wins[0] > wins[1] ? 0 : 1;
    const mult = mode === 'cpu' ? MULT[level] : 1;
    const lines = [`Rounds ${wins[0]} – ${wins[1]}`];
    if (mode !== 'local') {
      const earned = Math.round((wins[me] * 8 + (winner === me ? 30 : 5)) * mult);
      if (!Arcade.commandUsed()) garage.coins += earned;
      store();
      lines.push(`+${earned} coins for the garage`);
      if (winner === me && wins[1 - me] === 0) Arcade.flag('helmet-havoc-shutout');
    }
    Match.over({ winner, score: Math.round((wins[0] * 200 + (winner === 0 ? 500 : 0)) * mult), lines });
  }

  // Online: the host simulates both cars and sends snapshots; the guest sends its pedal.
  const snapshot = () => cars.map(c => [c.x, c.y, c.a, c.vx, c.vy, c.w, c.spin].map(n => Math.round(n * 100) / 100));
  const apply = s => s.forEach((n, i) => { const c = cars[i]; [c.x, c.y, c.a, c.vx, c.vy, c.w, c.spin] = n.map(Number); });

  function onNet(d) {
    if (me === 0) {
      if (d.k === 'in') input[1] = Math.sign(d.d | 0);
      else if (d.k === 'pick') {
        theirPick = {
          v: vehicle(d.v).id,
          p: PAINTS.some(p => p.id === d.p) ? d.p : 'team',
          h: HELMETS.some(h => h.id === d.h) ? d.h : 'classic',
        };
        if (phase === 'wait') hostRound();
      }
      return;
    }
    if (d.k === 'go') {
      loadout = d.l;
      map = MAPS.find(m => m.id === d.m) || MAPS[0];
      wins = d.w;
      round = d.r | 0;
      newRound();
    } else if (!cars) return;
    else if (d.k === 't') {
      if (phase === 'count') phase = 'run';
      apply(d.s);
      clock = d.c;
      lava = d.y;
    } else if (d.k === 'ko') {
      apply(d.s);
      knockout(d.d);
    } else if (d.k === 'end') {
      wins = d.w;
      finishMatch();
    }
  }

  function update(dt) {
    time += dt;
    if (phase === 'count') {
      countT -= dt;
      if (countT <= 0) { phase = 'run'; sound('go'); }
    } else if (phase === 'gap') {
      gapT -= dt;
      if (gapT > 0 || (mode === 'online' && me === 1)) return;
      if (Math.max(...wins) >= WIN_ROUNDS) {
        Match.move({ k: 'end', w: wins });
        finishMatch();
      } else hostRound();
    } else if (phase === 'run') {
      readInput();
      if (mode === 'online' && me === 1) {
        // Coast on the last known velocity between snapshots.
        clock += dt;
        for (const c of cars) { c.x += c.vx * dt; c.y += c.vy * dt; c.a += c.w * dt; }
        return;
      }
      if (mode === 'cpu') botThink(dt);
      acc += dt;
      while (acc >= STEP && phase === 'run') { acc -= STEP; step(); }
      sendT -= dt;
      if (mode === 'online' && phase === 'run' && sendT <= 0) {
        sendT = 1 / 30;
        Match.move({ k: 't', s: snapshot(), c: clock, y: lava });
      }
    }
  }

  function updateHud() {
    const mine = mode === 'online' ? me : 0;
    $('you').textContent = wins[mine];
    $('them').textContent = wins[1 - mine];
    $('round').textContent = round + 1;
  }

  // ---------- Sound ----------

  let lastCrunch = 0;
  function crunch(x, y, force) {
    if (time - lastCrunch < 0.12) return;
    lastCrunch = time;
    sparks(x, y, 10, ['#ffd36b', '#ffffff'], 240, 3);
    shake.add(Math.min(0.4, force / 1200));
    Arcade.tone({ freq: 160, to: 50, dur: 0.1, type: 'square', vol: 0.04 });
  }

  let lastSound = 0;
  function sound(kind) {
    if (kind === 'saw' || kind === 'boing') { if (time - lastSound < 0.2) return; lastSound = time; }
    const s = {
      go: { freq: 440, to: 880, dur: 0.18, type: 'triangle' }, ko: { freq: 700, to: 80, dur: 0.45, type: 'sawtooth' },
      boing: { freq: 180, to: 720, dur: 0.22, type: 'sine' }, saw: { freq: 900, to: 300, dur: 0.15, type: 'sawtooth' },
    }[kind];
    Arcade.tone({ ...s, vol: 0.05 });
  }

  // ---------- Input ----------

  const held = new Set(), touches = new Map();
  let sent = 0;
  const axis = (l, r) => (held.has(r) ? 1 : 0) - (held.has(l) ? 1 : 0);
  // Touch: left and right halves drive. Two on one device: each player gets a half, split again.
  function touchAxis(from, to) {
    let d = 0;
    for (const x of touches.values()) if (x >= from && x < to) d = x < (from + to) / 2 ? -1 : 1;
    return d;
  }

  function readInput() {
    if (mode === 'local') {
      input[0] = axis('KeyA', 'KeyD') || touchAxis(0, 0.5);
      input[1] = axis('ArrowLeft', 'ArrowRight') || touchAxis(0.5, 1.01);
      return;
    }
    const d = axis('KeyA', 'KeyD') || axis('ArrowLeft', 'ArrowRight') || touchAxis(0, 1.01);
    if (mode === 'online' && me === 1) {
      if (d !== sent) Match.move({ k: 'in', d });
      sent = d;
    } else input[0] = d;
  }

  window.addEventListener('keydown', e => { if (e.target.tagName !== 'INPUT') held.add(e.code); });
  window.addEventListener('keyup', e => held.delete(e.code));
  const at = e => { const r = canvas.getBoundingClientRect(); return (e.clientX - r.left) / r.width; };
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', e => touches.set(e.pointerId, at(e)));
  canvas.addEventListener('pointermove', e => { if (touches.has(e.pointerId)) touches.set(e.pointerId, at(e)); });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, e => touches.delete(e.pointerId));
  Arcade.onBlur(() => { held.clear(); touches.clear(); });

  // ---------- Garage menu ----------

  const TABS = [
    { key: 'ride', label: 'Vehicle', list: VEHICLES, random: 'Shuffle' },
    { key: 'map', label: 'Map', list: MAPS, random: 'Random' },
    { key: 'paint', label: 'Paint', list: PAINTS },
    { key: 'helmet', label: 'Helmet', list: HELMETS },
    { key: 'ride2', label: 'P2 vehicle', list: VEHICLES, random: 'Shuffle' },
  ];
  let tab = TABS[0];

  function preview(c, item) {
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    if (tab.key === 'map') {
      if (!item) return;
      HHArt.mapPreview(g, item, c.width, c.height);
      for (const m of item.saws || []) HHArt.saw(g, (m.x * c.width) / W, (m.y * c.height) / H, (m.r * c.width) / W, 0);
      return;
    }
    g.translate(c.width / 2 - 8, c.height * 0.7);
    g.scale(0.98, 0.98);
    const ride = tab.key === 'ride' || tab.key === 'ride2' ? item : vehicle(garage.ride);
    if (!ride) return;
    drawCar(g, ride, tab.key === 'paint' ? item.id : tab.key === 'ride2' ? 'team' : garage.paint,
      tab.key === 'helmet' ? item.id : tab.key === 'ride2' ? 'classic' : garage.helmet, tab.key === 'ride2' ? 1 : 0);
  }

  function renderGarage(box) {
    const items = tab.random ? [null, ...tab.list] : tab.list;
    box.innerHTML = `<p><b>Garage</b> · ${garage.coins.toLocaleString()} coins</p>
      <div style="display:flex;flex-wrap:wrap;gap:4px;justify-content:center">${TABS.map(t => `<button class="btn ${t === tab ? '' : 'secondary'}" type="button" data-tab="${t.key}" style="padding:5px 9px;font-size:12px">${t.label}</button>`).join('')}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:6px;margin:8px 0">${items.map(item => {
        const id = item ? item.id : 'random';
        const picked = garage[tab.key] === id;
        const locked = item && tab.key !== 'map' && !has(item);
        return `<button type="button" data-item="${id}" title="${item?.info || ''}" aria-pressed="${picked}" style="background:#171a22;color:#eceef2;border:2px solid ${picked ? '#ffd54f' : '#2c313d'};border-radius:10px;padding:4px;cursor:pointer;font:600 11px system-ui,sans-serif">
          <canvas width="128" height="80" style="display:block;width:100%;image-rendering:pixelated;opacity:${locked ? 0.5 : 1}"></canvas>
          ${item ? item.name : tab.random}${locked ? `<br><span style="color:#ffd54f">${item.cost} coins</span>` : ''}</button>`;
      }).join('')}</div>`;
    box.querySelectorAll('[data-item] canvas').forEach((c, i) => preview(c, items[i]));
    box.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
      tab = TABS.find(t => t.key === b.dataset.tab);
      renderGarage(box);
    }));
    box.querySelectorAll('[data-item]').forEach(b => b.addEventListener('click', () => {
      const item = tab.list.find(x => x.id === b.dataset.item);
      if (item && tab.key !== 'map' && !has(item)) {
        if (garage.coins < item.cost) return Arcade.toast('Not enough coins', `${item.name} costs ${item.cost}. Win rounds to earn more.`);
        garage.coins -= item.cost;
        garage.owned[item.id] = true;
        Arcade.tone({ freq: 660, to: 1320, dur: 0.2, type: 'triangle', vol: 0.05 });
        if (VEHICLES.every(has)) Arcade.flag('helmet-havoc-collector');
      }
      garage[tab.key] = b.dataset.item;
      store();
      renderGarage(box);
    }));
  }

  Match.setup({
    ui,
    tag: 'helmethavoc',
    title: 'Helmet Havoc',
    levels: LEVELS,
    winFlag: 'helmet-havoc-win',
    hardFlag: 'helmet-havoc-hard',
    onlineWinFlag: 'helmet-havoc-online-win',
    rules: `<p>Bonk the other driver's helmet with your ride. Keep your own off the ground, the saws and the rising lava. First to ${WIN_ROUNDS} wins.</p>
      <p class="muted-note">Drive with A / D or the arrows; in mid-air they tilt you. Two players: A / D and arrows.</p>`,
    onMenu: panel => {
      const box = document.createElement('div');
      panel.querySelector('.menu').before(box);
      panel.style.width = panel.style.maxWidth = 'min(560px, 100%)';
      phase = 'menu';
      renderGarage(box);
    },
    startData: () => ({ map: (MAPS.find(m => m.id === garage.map) || Arcade.pick(MAPS)).id }),
    onStart: startMatch,
    onMove: onNet,
    onStop: () => { phase = 'over'; },
  });
  store();

  // ---------- Drawing ----------

  // The camera closes in when the two cars are near each other.
  const cam = { x: W / 2, y: H / 2, z: 1 };
  function aim(dt) {
    let x = W / 2, y = H / 2, z = 1;
    if (cars && phase !== 'menu') {
      const [a, b] = cars;
      z = Math.max(1, Math.min(1.7, (W * 0.8) / (Math.abs(a.x - b.x) + 280), (H * 0.8) / (Math.abs(a.y - b.y) + 180)));
      x = Math.max(W / 2 / z, Math.min(W - W / 2 / z, (a.x + b.x) / 2));
      y = Math.max(H / 2 / z, Math.min(H - H / 2 / z, (a.y + b.y) / 2 - 40));
    }
    const k = 1 - Math.exp(-4 * dt);
    cam.x += (x - cam.x) * k;
    cam.y += (y - cam.y) * k;
    cam.z += (z - cam.z) * k;
  }

  // Tyre dust, exhaust smoke and the weather of each arena.
  const WEATHER = {
    bowl: { color: 'rgba(255,215,160,0.5)', vy: -12, size: 2 }, hills: { color: 'rgba(255,255,255,0.7)', vy: 14, size: 2.5 },
    roofs: { color: 'rgba(150,235,255,0.6)', vy: -10, size: 1.8 }, ice: { color: '#ffffff', vy: 55, size: 2.8 },
    moon: { color: 'rgba(200,215,255,0.6)', vy: 5, size: 1.4 }, volcano: { color: '#ff9a2f', vy: -60, size: 2.6 },
  };
  let airT = 0, dustT = 0;
  function ambience(dt) {
    airT -= dt;
    dustT -= dt;
    if (airT <= 0) {
      airT = 0.09;
      const w = WEATHER[map.id];
      fx.emit({ x: Gfx.rand(0, W), y: w.vy > 20 ? -5 : Gfx.rand(80, H), vx: Gfx.rand(-18, 18), vy: w.vy, life: w.vy > 20 ? 7 : 3, size: w.size < 2 ? 3 : 6, shape: 'square', color: w.color });
    }
    if (!cars || phase !== 'run' || dustT > 0) return;
    dustT = 0.05;
    cars.forEach(c => {
      const speed = Math.hypot(c.vx, c.vy);
      if (c.grounded > 0 && speed > 110) {
        const p = world(c, c.parts[0]);
        fx.emit({ x: p.x, y: p.y + c.parts[0].r, vx: -c.vx * 0.15 + Gfx.rand(-25, 25), vy: Gfx.rand(-50, -10), drag: 3, life: 0.5, size: 6, grow: 14, shape: 'square', color: map.id === 'ice' ? 'rgba(255,255,255,0.7)' : 'rgba(190,160,140,0.55)' });
      } else if (Gfx.rand() < 0.3) {
        const p = world(c, { x: -46 * c.face, y: -4 });
        fx.emit({ x: p.x, y: p.y, vx: Gfx.rand(-15, 15), vy: Gfx.rand(-35, -10), drag: 1.5, life: 0.7, size: 6, grow: 8, shape: 'square', color: 'rgba(200,200,215,0.35)' });
      }
    });
  }

  // Chunky text: written tiny with hard edges and a dark border, then scaled up.
  const labels = new Map();
  function text(str, x, y, size, color = '#fff') {
    const k = Math.max(2, Math.round(size / 11)), px = Math.max(8, Math.round(size / k));
    const key = `${str}|${px}|${color}`;
    let c = labels.get(key);
    if (!c) {
      if (labels.size > 100) labels.clear();
      c = document.createElement('canvas');
      const g = c.getContext('2d', { willReadFrequently: true });
      const font = `bold ${px}px Menlo, Consolas, monospace`;
      g.font = font;
      c.width = Math.ceil(g.measureText(str).width) + 4;
      c.height = px + 6;
      g.font = font;
      g.textBaseline = 'middle';
      g.fillStyle = color;
      g.fillText(str, 2, c.height / 2);
      const img = g.getImageData(0, 0, c.width, c.height), d = img.data, w = c.width;
      const solid = Array.from({ length: d.length / 4 }, (_, n) => d[n * 4 + 3] > 100);
      solid.forEach((on, n) => {
        if (on) d[n * 4 + 3] = 255;
        else if (solid[n - 1] || solid[n + 1] || solid[n - w] || solid[n + w]) d.set([21, 18, 31, 255], n * 4);
        else d[n * 4 + 3] = 0;
      });
      g.putImageData(img, 0, 0);
      labels.set(key, c);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(c, Math.round(x - (c.width * k) / 2), Math.round(y - (c.height * k) * 0.7), c.width * k, c.height * k);
  }

  function draw() {
    const art = HHArt.stage(map), { PX, PAD } = HHArt;
    const off = shake.offset(14);
    // The whole arena is drawn small, then the camera blows part of it up into big square pixels.
    const g = low.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.setTransform(1 / PX, 0, 0, 1 / PX, PAD / PX, PAD / PX);
    HHArt.blit(g, art.back);
    HHArt.blit(g, art.front);
    for (const s of map.saws || []) { const p = sawPos(s); HHArt.saw(g, p.x, p.y, s.r, time); }
    cars?.forEach((c, i) => {
      g.save();
      g.translate(c.x, c.y);
      g.rotate(c.a);
      g.scale(c.face, 1);
      drawCar(g, c.v, loadout[i].p, loadout[i].h, i, c.spin * c.face, c.dead);
      g.restore();
      if (c.dead) {
        const h = world(c, c.head);
        g.fillStyle = '#ffe14d';
        for (let k = 0; k < 4; k++) g.fillRect(h.x + Math.cos(time * 6 + k * 1.57) * 22 - 3, h.y - 18 + Math.sin(time * 6 + k * 1.57) * 7 - 3, 6, 6);
      }
    });
    if (lava < H + 20) {
      for (let x = -PAD; x < W + PAD; x += PX * 2) {
        const y = Math.round((lava + Math.sin(x * 0.04 + time * 4) * 6) / PX) * PX;
        g.fillStyle = '#ffe45c'; g.fillRect(x, y, PX * 2, 9);
        g.fillStyle = '#ff6a1f'; g.fillRect(x, y + 9, PX * 2, 36);
        g.fillStyle = '#b32616'; g.fillRect(x, y + 45, PX * 2, H + PAD - y - 45);
      }
      g.fillStyle = '#ffd23f';
      for (let k = 0; k < 14; k++) g.fillRect((k * 173 + time * 14) % W, lava + 20 + ((k * 31) % 50), 9, 9);
    }
    fx.draw(g);

    const vw = W / cam.z, vh = H / cam.z;
    const left = cam.x - vw / 2 + off.x, top = cam.y - vh / 2 + off.y;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(low, (left + PAD) / PX, (top + PAD) / PX, vw / PX, vh / PX, 0, 0, W, H);
    if (cars && phase === 'count') {
      cars.forEach((c, i) => {
        if (mode !== 'local' && i !== me) return;
        text(mode === 'local' ? `P${i + 1}` : 'YOU', (c.x - left) * cam.z, (c.y - 70 - top) * cam.z + Math.sin(time * 8) * 4, 21, '#ffe14d');
      });
    }

    if (!cars) {
      if (phase === 'wait') text('Waiting for the other driver…', W / 2, H / 2, 26);
      return;
    }
    // Score pips
    for (let i = 0; i < 2; i++) {
      const bx = i ? W - 168 : 12;
      ctx.fillStyle = TEAM[i];
      ctx.fillRect(bx, 12, 156, 54);
      ctx.fillStyle = '#15121f';
      ctx.fillRect(bx + 3, 15, 150, 48);
      for (let k = 0; k < WIN_ROUNDS; k++) {
        const x = i ? W - 39 - k * 26 : 39 + k * 26;
        ctx.fillStyle = k < wins[i] ? TEAM[i] : '#3a3550';
        ctx.fillRect(x - 9, 21, 18, 18);
        if (k < wins[i]) { ctx.fillStyle = '#fff'; ctx.fillRect(x - 6, 24, 6, 3); }
      }
      text(String(names[i]).slice(0, 18), i ? W - 91 : 91, 57, 13);
    }
    if (phase === 'count') {
      text(countT > 1.8 ? map.name : String(Math.ceil(countT / 0.6)), W / 2, 190, countT > 1.8 ? 44 : 72);
    } else if (phase === 'gap') text(banner, W / 2, 190, 46, '#ffe14d');
    else if (phase === 'run' && clock > SUDDEN_AFTER && clock < SUDDEN_AFTER + 2) text('Lava rising!', W / 2, 130, 36, '#ffb03a');
    if (mode === 'online') text(Match.label(), W / 2, H - 10, 12);
  }

  let prev = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - prev) / 1000);
    prev = now;
    update(dt);
    aim(dt);
    ambience(dt);
    fx.update(dt);
    shake.update(dt);
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
