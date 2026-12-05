/* Neon Noodle Arena: the .io mode. One big walled arena, free steering, and up to 14 noodles at
   once. Hit another noodle's body with your head and you're cut off: you burst into glowing food
   for everyone else. Your own body never hurts you. Boost to cut others off, at the cost of length.

   Offline ("Arena vs bots") and online (a public lobby, public-lobby.js) run the same code; offline
   just uses a stand-in lobby where you are the only player and the authority.

   Online, as in Zap Arena's public lobby:
   - Every player's browser runs its own noodle and streams it (head, angle, mass, boost) about 15
     times a second. Bodies are never sent: each browser rebuilds a noodle's body from the path its
     head has taken, which is why remote noodles are drawn eased toward a dead-reckoned head.
   - The lobby's authority runs the bots and streams them in the world snapshot.
   - Each browser decides when its own noodle dies (the authority does it for bots) and tells
     everyone, along with the food it bursts into. The victim's view is the one that counts.
   - Food is FOOD_N slots whose spot comes from a hash of (slot, generation), so every browser can
     place it. Eating bumps the slot's generation and is broadcast; generations only ever go up, so
     merging is just max(). Dropped food (deaths, boosting) has ids and lives for DROP_LIFE s. */
const NoodleArena = (() => {
  const ID = 'neon-noodle';
  const W = 960, H = 600;
  const SIZE = 3600, WALL = 18;
  const FOOD_N = 900, DROP_LIFE = 24, MAX_DROPS = 900;
  const SNAKES = 14;                       // players + bots
  const SPEED = 165, BOOST = 310, TURN = 4.4;
  const START_MASS = 12;
  const SHIELD = 3, NEWBIE = 20;            // s: can't be cut off at all / bots won't hunt you
  const BEST_KEY = 'neon-noodle:arena-best';
  const PALETTE = ['#3ef0ff', '#ff4fd8', '#9dff6a', '#ffd23f', '#ff8a3d', '#b07cff', '#ff5d7a', '#4fffb0', '#5d8bff', '#ffe066', '#ff9ff3', '#7dffea', '#c6ff3d', '#ff6bd6'];
  const FOOD_COLORS = ['#3ef0ff', '#ff4fd8', '#9dff6a', '#ffd23f', '#ff8a3d', '#b07cff', '#ffffff'];
  const BOT_NAMES = ['Zippy', 'Glowworm', 'Nibbles', 'Squiggle', 'Lumen', 'Wiggles', 'Neonix', 'Spark', 'Doodle', 'Slinky', 'Pixel', 'Ramen', 'Udon', 'Soba', 'Twirl', 'Volt', 'Fizz', 'Comet', 'Bloop', 'Swoosh', 'Jolt', 'Quasar', 'Mochi', 'Zigzag'];
  const TAU = Math.PI * 2;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
  const r1 = v => Math.round(v * 10) / 10;
  const radiusOf = m => 9 + Math.min(17, Math.sqrt(m) * 0.62);
  const lengthOf = m => 40 + (m < 300 ? m * 3.4 : 1020 + (m - 300) * 1.4);
  const esc = s => (typeof Online !== 'undefined' ? Online.escape(s) : String(s).replace(/[<>&"]/g, ''));

  // Hash for food spots: the same on every machine.
  function h32(a, b) {
    let x = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
    x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; x = Math.imul(x, 0x297a2d39); x ^= x >>> 15;
    return (x >>> 0) / 4294967296;
  }

  let canvas = null, ctx = null, ui = null, onExit = null, hidden = [];
  let active = false, online = false, lobby = null, token = 0, paused = false;
  let snakes = [], me = null, byNid = new Map(), botN = 0;
  const foodGen = new Uint32Array(FOOD_N), foodX = new Float32Array(FOOD_N), foodY = new Float32Array(FOOD_N), foodV = new Uint8Array(FOOD_N), foodC = new Uint8Array(FOOD_N);
  let drops = new Map(), dropSeq = 0, sid = '';
  let pendEat = [], pendDrop = [], pendNewDrops = [];
  let feed = [], time = 0, cam = { x: SIZE / 2, y: SIZE / 2, z: 1 }, sendT = 0, worldT = 0, genT = 0, flushT = 0;
  let life = null, dead = false, deathT = 0, banner = null;
  const fx = Gfx.particles(500), pops = Gfx.floaters(), shaker = Gfx.shaker();
  const input = { mx: W / 2, my: H / 2, mouse: false, boost: false, keys: new Set(), touches: new Map() };

  // ---------- Food ----------

  function placeFood(i) {
    const g = foodGen[i];
    foodX[i] = 60 + h32(i, g * 4) * (SIZE - 120);
    foodY[i] = 60 + h32(i, g * 4 + 1) * (SIZE - 120);
    const v = h32(i, g * 4 + 2);
    foodV[i] = v < 0.8 ? 1 : v < 0.97 ? 2 : 5;
    foodC[i] = Math.floor(h32(i, g * 4 + 3) * (FOOD_COLORS.length - 1));
  }
  function bumpFood(i, g) {
    if (i < 0 || i >= FOOD_N || !(g >= foodGen[i])) return;
    foodGen[i] = g + 1;
    placeFood(i);
  }
  function addDrop(id, x, y, v, c) {
    if (drops.has(id) || !isFinite(x) || !isFinite(y)) return;
    if (drops.size >= MAX_DROPS) drops.delete(drops.keys().next().value);
    drops.set(id, { x: clamp(x, WALL + 6, SIZE - WALL - 6), y: clamp(y, WALL + 6, SIZE - WALL - 6), v: clamp(v | 0, 1, 20), c: clamp(c | 0, 0, FOOD_COLORS.length - 1), t: 0 });
  }
  const newDropId = () => sid + (dropSeq++).toString(36);

  // ---------- Snakes ----------

  function makeSnake(nid, name, color, bot) {
    return {
      nid, name: String(name || 'Player').slice(0, 24), color, dark: Gfx.shade(color, -0.32), bot, remote: false,
      alive: false, x: SIZE / 2, y: SIZE / 2, a: 0, ta: 0, mass: START_MASS, shown: START_MASS, boost: false, deaths: 0, kills: 0,
      px: [], py: [], seg: [], r: radiusOf(START_MASS), net: null, born: -99, ai: bot ? newAi() : null, respawnT: 0, dropT: 0, glow: 0,
    };
  }
  const newAi = () => ({ thinkT: 0, aggro: 0.3 + Math.random() * 0.7, skill: 0.55 + Math.random() * 0.45, goal: null, wander: Math.random() * TAU, boostT: 0 });
  const reg = s => { byNid.set(s.nid, s); snakes.push(s); return s; };
  function unreg(nid) {
    const s = byNid.get(nid);
    if (!s) return;
    byNid.delete(nid);
    snakes = snakes.filter(x => x !== s);
  }

  // Lays the body out straight behind the head, so a new noodle appears whole.
  function layPath(s) {
    s.px.length = 0; s.py.length = 0;
    const len = lengthOf(s.mass);
    for (let d = len; d >= 0; d -= 6) { s.px.push(s.x - Math.cos(s.a) * d); s.py.push(s.y - Math.sin(s.a) * d); }
  }

  // Somewhere far from everyone's heads and bodies.
  function safeSpot() {
    let best = null, bestD = -1;
    for (let k = 0; k < 40; k++) {
      const x = 300 + Math.random() * (SIZE - 600), y = 300 + Math.random() * (SIZE - 600);
      let d = Infinity;
      for (const s of snakes) {
        if (!s.alive) continue;
        for (let i = 0; i < s.seg.length; i += 6) d = Math.min(d, Math.hypot(s.seg[i] - x, s.seg[i + 1] - y));
      }
      if (d > bestD) { bestD = d; best = { x, y }; }
      if (d > 600) break;
    }
    return best;
  }

  function spawnSnake(s, mass = START_MASS) {
    const p = safeSpot();
    s.x = p.x; s.y = p.y;
    s.a = s.ta = Math.atan2(SIZE / 2 - p.y, SIZE / 2 - p.x) + (Math.random() - 0.5);
    s.mass = s.shown = mass; s.r = radiusOf(mass);
    s.alive = true; s.boost = false; s.glow = 1; s.born = time;
    layPath(s);
    sampleBody(s);
    if (s.ai) Object.assign(s.ai, newAi());
  }

  // Body circles every half radius back along the path the head has travelled.
  function sampleBody(s) {
    const gap = Math.max(4, s.r * 0.5), out = s.seg, px = s.px, py = s.py;
    out.length = 0;
    let x0 = s.x, y0 = s.y, need = gap, left = lengthOf(s.shown);
    out.push(x0, y0);
    let i = px.length - 1;
    for (; i >= 0 && left > 0; i--) {
      const x1 = px[i], y1 = py[i];
      let d = Math.hypot(x1 - x0, y1 - y0);
      while (d >= need && left > 0) {
        const t = need / d;
        x0 += (x1 - x0) * t; y0 += (y1 - y0) * t;
        d -= need; left -= need;
        out.push(x0, y0);
        need = gap;
      }
      need -= d; left -= d;
      x0 = x1; y0 = y1;
    }
    if (i > 80) { px.splice(0, i - 20); py.splice(0, i - 20); }
  }

  function recordPath(s) {
    const n = s.px.length;
    if (!n || Math.hypot(s.x - s.px[n - 1], s.y - s.py[n - 1]) >= 3) { s.px.push(s.x); s.py.push(s.y); }
  }

  // ---------- Spatial hash of body circles ----------

  const HC = 100, HN = Math.ceil(SIZE / HC);
  const buckets = Array.from({ length: HN * HN }, () => []);
  let usedBuckets = [];
  function buildHash() {
    for (const b of usedBuckets) buckets[b].length = 0;
    usedBuckets = [];
    for (let si = 0; si < snakes.length; si++) {
      const s = snakes[si];
      if (!s.alive || time - s.born < SHIELD) continue;   // a fresh noodle is a ghost: no cutting either way
      const seg = s.seg;
      for (let i = 0; i < seg.length; i += 2) {
        const bx = clamp(Math.floor(seg[i] / HC), 0, HN - 1), by = clamp(Math.floor(seg[i + 1] / HC), 0, HN - 1), b = by * HN + bx;
        const list = buckets[b];
        if (!list.length) usedBuckets.push(b);
        list.push(seg[i], seg[i + 1], s.r, si, i);
      }
    }
  }
  // The first other noodle whose body touches a circle at (x, y) of radius r.
  function hitAt(x, y, r, self) {
    const x0 = clamp(Math.floor((x - 50) / HC), 0, HN - 1), x1 = clamp(Math.floor((x + 50) / HC), 0, HN - 1);
    const y0 = clamp(Math.floor((y - 50) / HC), 0, HN - 1), y1 = clamp(Math.floor((y + 50) / HC), 0, HN - 1);
    for (let by = y0; by <= y1; by++) for (let bx = x0; bx <= x1; bx++) {
      const l = buckets[by * HN + bx];
      for (let k = 0; k < l.length; k += 5) {
        const o = snakes[l[k + 3]];
        if (o === self) continue;
        const rr = r + l[k + 2] * 0.85, dx = l[k] - x, dy = l[k + 1] - y;
        if (dx * dx + dy * dy < rr * rr) return o;
      }
    }
    return null;
  }

  // ---------- Moving and eating ----------

  function moveSnake(s, dt) {
    const turn = TURN * (1 - Math.min(0.45, s.mass / 2400));
    s.a += clamp(angDiff(s.ta, s.a), -turn * dt, turn * dt);
    if (s.boost && s.mass <= 10) s.boost = false;
    const v = s.boost ? BOOST : SPEED;
    s.x += Math.cos(s.a) * v * dt;
    s.y += Math.sin(s.a) * v * dt;
    if (s.boost) {
      s.mass -= 4.2 * dt;
      s.dropT -= dt;
      if (s.dropT <= 0) {
        s.dropT = 0.22;
        const n = s.seg.length, tx = s.seg[n - 2] ?? s.x, ty = s.seg[n - 1] ?? s.y, id = newDropId(), c = PALETTE.indexOf(s.color) % (FOOD_COLORS.length - 1);
        addDrop(id, tx + Gfx.rand(-6, 6), ty + Gfx.rand(-6, 6), 1, Math.max(0, c));
        if (online) pendNewDrops.push([id, r1(tx), r1(ty), 1, Math.max(0, c)]);
      }
    }
    s.shown += (s.mass - s.shown) * Math.min(1, dt * 6);
    s.r = radiusOf(s.shown);
    recordPath(s);
  }

  function eatAround(s) {
    const reach = s.r + 16, reach2 = reach * reach;
    let ate = 0;
    for (let i = 0; i < FOOD_N; i++) {
      const dx = foodX[i] - s.x, dy = foodY[i] - s.y;
      if (dx * dx + dy * dy > reach2) continue;
      ate += foodV[i];
      pendEat.push(i, foodGen[i]);
      sparkle(foodX[i], foodY[i], FOOD_COLORS[foodC[i]], s);
      bumpFood(i, foodGen[i]);
    }
    for (const [id, d] of drops) {
      const dx = d.x - s.x, dy = d.y - s.y;
      if (dx * dx + dy * dy > reach2) continue;
      ate += d.v;
      pendDrop.push(id);
      sparkle(d.x, d.y, FOOD_COLORS[d.c], s);
      drops.delete(id);
    }
    if (ate) {
      s.mass += ate;
      if (s === me) {
        life.peak = Math.max(life.peak, Math.floor(s.mass));
        Arcade.tone({ freq: 620 + Math.min(500, ate * 40), to: 980 + Math.min(500, ate * 40), dur: 0.05, vol: 0.025 });
        if (s.mass >= 40) Arcade.flag('neon-noodle-long');
      }
    }
  }
  function sparkle(x, y, color, s) {
    if (Math.abs(x - cam.x) > W / cam.z || Math.abs(y - cam.y) > H / cam.z) return;
    fx.burst(4, () => ({ x, y, vx: (s.x - x) * 4 + Gfx.rand(-40, 40), vy: (s.y - y) * 4 + Gfx.rand(-40, 40), drag: 5, life: 0.25, size: 2.2, color }));
  }

  // A noodle bursts into food: a dot every few body circles, worth most of its mass.
  function burstDrops(s) {
    const seg = s.seg, n = seg.length / 2, count = clamp(Math.round(s.mass / 3), 4, 90), step = Math.max(1, Math.floor(n / count));
    const each = Math.max(1, Math.round(s.mass * 0.75 / Math.min(count, n)));
    const c = Math.max(0, PALETTE.indexOf(s.color) % (FOOD_COLORS.length - 1)), out = [];
    for (let k = 0; k < n && out.length < count; k += step) {
      const id = newDropId(), x = seg[k * 2] + Gfx.rand(-s.r, s.r), y = seg[k * 2 + 1] + Gfx.rand(-s.r, s.r);
      addDrop(id, x, y, each, c);
      out.push([id, r1(x), r1(y), each, c]);
    }
    return out;
  }

  function killFx(s) {
    for (let i = 0; i < s.seg.length; i += 6) {
      const x = s.seg[i], y = s.seg[i + 1];
      fx.burst(2, () => { const a = Gfx.rand(0, TAU), v = Gfx.rand(40, 200); return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 3, life: Gfx.rand(0.4, 0.8), size: Gfx.rand(2, 4.5), color: s.color, shape: Gfx.rand() < 0.5 ? 'square' : 'circle' }; });
    }
  }

  // Someone (me, or a bot when we're the authority) died here. how: 'cut' | 'wall'.
  function die(s, by, how) {
    if (!s.alive) return;
    s.alive = false;
    s.deaths++;
    s.boost = false;
    const dr = burstDrops(s);
    killFx(s);
    if (online) lobby.send('die', { v: s.nid, o: by?.nid || null, h: how, n: s.deaths, dr });
    obituary(s, by, how);
    if (s.bot) s.respawnT = 2 + Math.random() * 3;
    if (s === me) meDied(by, how);
  }

  function obituary(v, by, how) {
    const text = how === 'wall' ? `${v.name} hit the wall` : by ? `${by.name} cut ${v.name} off` : `${v.name} was cut off`;
    feed.unshift({ text, mine: v === me || by === me, t: 5 });
    if (feed.length > 6) feed.pop();
    if (by) by.kills++;
    if (by === me) {
      life.kills++;
      pops.add(`Cut off ${v.name}!`, me.x, me.y - me.r - 18, { size: 18, color: '#ffe066', life: 1.2 });
      Arcade.tone({ freq: 660, to: 1320, dur: 0.18, type: 'triangle', vol: 0.06 });
      shaker.add(0.25);
    }
  }

  function meDied(by, how) {
    dead = true;
    deathT = 0.9;
    shaker.add(0.8);
    Arcade.tone({ freq: 300, to: 60, dur: 0.5, type: 'sawtooth', vol: 0.06 });
    const best = Arcade.load(BEST_KEY, 0);
    if (life.peak > best) Arcade.save(BEST_KEY, life.peak);
    life.by = by ? by.name : null;
    life.how = how;
    life.time = time - life.start;
    life.newBest = life.peak > best;
  }

  // ---------- Bots (run by the authority) ----------

  // How far along heading `ang` the bot can go before hitting a wall or a body (up to `look`).
  function clearance(s, ang, look) {
    const c = Math.cos(ang), sn = Math.sin(ang);
    for (let d = s.r; d <= look; d += 14) {
      const x = s.x + c * d, y = s.y + sn * d;
      if (x < WALL + s.r || y < WALL + s.r || x > SIZE - WALL - s.r || y > SIZE - WALL - s.r) return d;
      if (hitAt(x, y, s.r * 0.9 + 4, s)) return d;
    }
    return look;
  }

  function think(s) {
    const ai = s.ai;
    const look = 110 + s.r * 5 + (s.boost ? 120 : 0);
    let goal = null, wantBoost = false;

    // Threat: a bigger head close by and heading our way.
    let threat = null, prey = null, preyD = Infinity;
    for (const o of snakes) {
      if (o === s || !o.alive) continue;
      const d = Math.hypot(o.x - s.x, o.y - s.y);
      if (d > 520) continue;
      if (o.mass > s.mass * 1.2 && d < 220 && Math.cos(angDiff(Math.atan2(s.y - o.y, s.x - o.x), o.a)) > 0.3) threat = o;
      if (s.mass > o.mass * 1.25 && s.mass > 25 && time - o.born > NEWBIE && d < preyD && d < 160 + 360 * ai.aggro) { prey = o; preyD = d; }
    }
    if (threat) {
      goal = Math.atan2(s.y - threat.y, s.x - threat.x);
      wantBoost = s.mass > 20 && Math.random() < ai.skill;
    } else if (prey && Math.random() < ai.aggro) {
      // Cut it off: aim at a point ahead of its head, a little to the side we're already on.
      const lead = 70 + prey.r * 3 + preyD * 0.35;
      const tx = prey.x + Math.cos(prey.a) * lead, ty = prey.y + Math.sin(prey.a) * lead;
      goal = Math.atan2(ty - s.y, tx - s.x);
      wantBoost = preyD < 320 && s.mass > 28;
    } else {
      // Food: the best value for the distance, death bursts especially.
      let best = 0;
      for (let i = 0; i < FOOD_N; i++) {
        const dx = foodX[i] - s.x, dy = foodY[i] - s.y;
        if (Math.abs(dx) > 420 || Math.abs(dy) > 420) continue;
        const sc = foodV[i] / (Math.hypot(dx, dy) + 60);
        if (sc > best) { best = sc; goal = Math.atan2(dy, dx); }
      }
      let pile = 0, pileGoal = null;
      for (const d of drops.values()) {
        const dx = d.x - s.x, dy = d.y - s.y;
        if (Math.abs(dx) > 520 || Math.abs(dy) > 520) continue;
        const sc = d.v * 1.6 / (Math.hypot(dx, dy) + 60);
        if (sc > best) { best = sc; goal = Math.atan2(dy, dx); }
        if (d.v >= 3 && sc > pile) { pile = sc; pileGoal = goal; }
      }
      if (pileGoal !== null && pile > 0.02 && s.mass > 30 && Math.random() < ai.aggro * 0.5) wantBoost = true;
      if (goal === null) {
        ai.wander += (Math.random() - 0.5) * 0.8;
        const cx = SIZE / 2 - s.x, cy = SIZE / 2 - s.y;
        goal = Math.hypot(cx, cy) > SIZE * 0.35 ? Math.atan2(cy, cx) : ai.wander;
      }
    }

    // Pick the heading closest to the goal that is still safe.
    let bestA = s.a, bestScore = -Infinity, bestClear = 0;
    for (let k = -5; k <= 5; k++) {
      const ang = s.a + k * 0.34;
      const clear = clearance(s, ang, look) / look;
      const score = (clear < 0.55 ? -6 + clear * 4 : clear * 2) + Math.cos(angDiff(goal, ang)) * 1.3 - Math.abs(k) * 0.03;
      if (score > bestScore) { bestScore = score; bestA = ang; bestClear = clear; }
    }
    // Boxed in: try straight back the other way.
    if (bestClear < 0.3) for (const ang of [s.a + 2.2, s.a - 2.2, s.a + Math.PI]) {
      const clear = clearance(s, ang, look) / look;
      if (clear > bestClear) { bestClear = clear; bestA = ang; }
    }
    // Weaker bots react a touch late and wobble.
    s.ta = bestA + (1 - ai.skill) * (Math.random() - 0.5) * 0.5;
    s.boost = wantBoost && bestClear > 0.7 && s.mass > 15;
    ai.thinkT = 0.09 + (1 - ai.skill) * 0.16 + Math.random() * 0.04;
  }

  function balanceBots() {
    if (!lobby?.isAuthority) return;
    const players = snakes.filter(s => !s.bot).length, want = clamp(SNAKES - players, 3, SNAKES - 1);
    let bots = snakes.filter(s => s.bot);
    while (bots.length < want) {
      const used = new Set(snakes.map(s => s.name));
      const name = BOT_NAMES.find(n => !used.has(n)) || 'Noodle';
      const s = reg(makeSnake('b' + botN, name, PALETTE[(botN * 5 + 3) % PALETTE.length], true));
      botN++;
      // Bots start at a spread of sizes so the board has a pecking order from the first second.
      spawnSnake(s, START_MASS + Math.floor(Math.random() ** 2 * 140));
      bots = snakes.filter(x => x.bot);
    }
    while (bots.length > want) { unreg(bots[bots.length - 1].nid); bots = snakes.filter(x => x.bot); }
  }

  function takeOver() {
    for (const s of snakes) if (s.bot && s.remote) {
      s.remote = false; s.net = null; s.ai = newAi(); s.ta = s.a;
      s.mass = s.shown;
      if (!s.alive) s.respawnT = 1.5;
    }
    botN = Math.max(botN, ...snakes.filter(s => s.bot).map(s => parseInt(s.nid.slice(1), 10) + 1 || 0), 0);
    balanceBots();
    if (online) feedLine('You are now hosting the bots');
  }

  // ---------- Online ----------

  function offlineLobby() {
    const born = performance.now();
    return { slot: 0, isAuthority: true, names: new Map([[0, Arcade.profile().name]]), clock: () => performance.now() - born, state() {}, world() {}, send() {}, leave() {} };
  }

  async function joinOnline() {
    const t = ++token;
    ui.show({ title: 'Joining a public arena…', html: Relay.CONNECTING, button: 'Cancel', onAction: () => { token++; exit(); }, onRender: Relay.ticker });
    let mine = null;
    const here = () => !!mine && lobby === mine;
    try {
      const l = await PublicLobby.join(ID, {
        color: PALETTE[0],
        onJoined: d => { if (here()) { addPeer(d.slot, d.name); feedLine(`${d.name} joined`); balanceBots(); sendGens(d.slot); } },
        onLeft: d => { if (here()) { unreg('p' + d.slot); if (d.name) feedLine(`${d.name} left`); balanceBots(); } },
        onAuthority: slot => { if (here() && slot === lobby.slot) takeOver(); },
        onState: (slot, s) => { const o = byNid.get('p' + slot); if (o && s && here()) o.net = { ...s, at: performance.now() }; },
        onWorld: w => { if (here() && !lobby.isAuthority) applyWorld(w); },
        onEvent: (from, type, d) => { if (here()) onNet(from, type, d); },
        onClosed: () => { if (here()) lost(); },
      });
      if (t !== token || !active) { l.leave(); return; }
      mine = l;
      begin(l, true);
    } catch (e) {
      if (t !== token || !active) return;
      const msg = /unknown game/i.test(e.message || '') ? "Public arenas for Neon Noodle aren't on the game server yet." : (e.message || "Couldn't join a public arena.");
      ui.show({
        title: 'No public arena',
        html: `<p>${esc(msg)}</p><p>You can still play the arena against bots.</p>
          <div class="menu"><button class="btn secondary" type="button" data-back>Back</button></div>`,
        button: 'Arena vs bots',
        onAction: () => begin(offlineLobby(), false),
        onRender: p => p.querySelector('[data-back]').addEventListener('click', exit),
      });
    }
  }

  function addPeer(slot, name) {
    unreg('p' + slot);
    const s = reg(makeSnake('p' + slot, name, PALETTE[slot % PALETTE.length], false));
    s.remote = true;
    return s;
  }

  // A joining player gets the food generations straight away (and everyone gets them every few s).
  function sendGens(to) {
    if (!lobby?.isAuthority) return;
    lobby.send('gens', { g: Array.from(foodGen) }, to);
    const list = [...drops].slice(-300).map(([id, d]) => [id, r1(d.x), r1(d.y), d.v, d.c]);
    for (let i = 0; i < list.length; i += 150) lobby.send('drops', { nd: list.slice(i, i + 150) }, to);
  }
  function mergeGens(g) {
    if (!Array.isArray(g)) return;
    for (let i = 0; i < Math.min(FOOD_N, g.length); i++) if ((g[i] | 0) > foodGen[i]) { foodGen[i] = g[i] | 0; placeFood(i); }
  }

  function onNet(from, type, d) {
    if (!d || typeof d !== 'object') return;
    if (type === 'eat') {
      const f = Array.isArray(d.f) ? d.f : [];
      for (let k = 0; k + 1 < f.length && k < 400; k += 2) bumpFood(f[k] | 0, f[k + 1] | 0);
      if (Array.isArray(d.d)) for (const id of d.d.slice(0, 300)) drops.delete(String(id));
      if (Array.isArray(d.nd)) for (const r of d.nd.slice(0, 100)) addDrop(String(r[0]), +r[1], +r[2], r[3], r[4]);
    } else if (type === 'drops') {
      if (Array.isArray(d.nd)) for (const r of d.nd.slice(0, 160)) addDrop(String(r[0]), +r[1], +r[2], r[3], r[4]);
    } else if (type === 'gens') {
      mergeGens(d.g);
    } else if (type === 'die') {
      const v = byNid.get(d.v), by = byNid.get(d.o);
      if (Array.isArray(d.dr)) for (const r of d.dr.slice(0, 100)) addDrop(String(r[0]), +r[1], +r[2], r[3], r[4]);
      if (!v || v === me || !v.remote) return;
      v.deaths = Math.max(v.deaths + 1, d.n | 0);
      if (v.alive) { killFx(v); v.alive = false; }
      obituary(v, by, d.h === 'wall' ? 'wall' : 'cut');
    }
  }

  function applyWorld(w) {
    if (!w || typeof w !== 'object') return;
    if (w.g) mergeGens(w.g);
    if (!Array.isArray(w.b)) return;
    const seen = new Set();
    for (const row of w.b.slice(0, 20)) {
      const [nid, x, y, a, m, b, al, n, k, name, color] = row;
      if (typeof nid !== 'string' || nid[0] !== 'b' || ![x, y, a, m].every(isFinite)) continue;
      seen.add(nid);
      let s = byNid.get(nid);
      if (!s) {
        s = reg(makeSnake(nid, name || 'Bot', /^#[0-9a-f]{6}$/i.test(color) ? color : '#ffffff', true));
        s.remote = true;
      }
      s.kills = Math.max(s.kills, k | 0);
      s.net = { x, y, a, m, b, al, n, at: performance.now() };
    }
    for (const s of [...snakes]) if (s.bot && s.remote && !seen.has(s.nid)) unreg(s.nid);
  }

  // Someone else's noodle (a player, or a bot run elsewhere): ease toward the dead-reckoned head.
  function syncRemote(s, dt) {
    const n = s.net;
    if (!n) return;
    const alive = !!n.al && (n.n | 0) >= s.deaths;
    if (!alive) { if (s.alive && (n.n | 0) > s.deaths) { s.deaths = n.n | 0; s.alive = false; } return; }
    s.deaths = Math.max(s.deaths, n.n | 0);
    const lag = Math.min(0.25, (performance.now() - n.at) / 1000), v = n.b ? BOOST : SPEED;
    const tx = n.x + Math.cos(n.a) * v * lag, ty = n.y + Math.sin(n.a) * v * lag;
    s.mass = n.m;
    if (!s.alive || Math.hypot(tx - s.x, ty - s.y) > 260) {
      s.alive = true; s.x = tx; s.y = ty; s.a = n.a; s.shown = n.m; s.r = radiusOf(n.m); s.glow = 1; s.born = time;
      layPath(s);
    } else {
      s.x = Gfx.approach(s.x, tx, 11, dt);
      s.y = Gfx.approach(s.y, ty, 11, dt);
      s.a += angDiff(n.a, s.a) * Math.min(1, dt * 14);
    }
    s.boost = !!n.b;
    s.shown += (s.mass - s.shown) * Math.min(1, dt * 5);
    s.r = radiusOf(s.shown);
    recordPath(s);
  }

  function updateNet(dt) {
    sendT -= dt; worldT -= dt; flushT -= dt; genT -= dt;
    if (sendT <= 0) {
      sendT = 0.066;
      lobby.state({ x: r1(me.x), y: r1(me.y), a: Math.round(me.a * 100) / 100, m: r1(me.mass), b: me.boost ? 1 : 0, al: me.alive ? 1 : 0, n: me.deaths });
    }
    if (flushT <= 0) {
      flushT = 0.1;
      if (pendEat.length || pendDrop.length || pendNewDrops.length) {
        lobby.send('eat', { f: pendEat.splice(0, 400), d: pendDrop.splice(0, 300), nd: pendNewDrops.splice(0, 100) });
      }
    }
    if (lobby.isAuthority && worldT <= 0) {
      worldT = 0.1;
      const w = { b: snakes.filter(s => s.bot).map(s => [s.nid, r1(s.x), r1(s.y), Math.round(s.a * 100) / 100, r1(s.mass), s.boost ? 1 : 0, s.alive ? 1 : 0, s.deaths, s.kills, s.name, s.color]) };
      if (genT <= 0) { genT = 3; w.g = Array.from(foodGen); }
      lobby.world(w);
    }
  }

  function lost() {
    if (!active || !online) return;
    lobby = null;
    online = false;
    ui.show({ title: 'Connection lost', html: '<p>Lost the connection to the game server.</p>', button: 'Back', onAction: exit });
  }

  const feedLine = text => { feed.unshift({ text, mine: false, t: 4, note: true }); if (feed.length > 6) feed.pop(); };

  // ---------- Flow ----------

  function setup() {
    if (canvas) return;
    canvas = document.getElementById('arena');
    canvas.style.display = '';
    ctx = Arcade.setupCanvas(canvas, W, H);
    canvas.style.display = 'none';
    const pos = e => {
      const r = canvas.getBoundingClientRect();
      input.mx = (e.clientX - r.left) / r.width * W;
      input.my = (e.clientY - r.top) / r.height * H;
    };
    canvas.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' && input.touches.size && !input.touches.has(e.pointerId)) return;
      pos(e); input.mouse = true;
    });
    canvas.addEventListener('pointerdown', e => {
      pos(e); input.mouse = true;
      if (e.pointerType === 'touch') { input.touches.set(e.pointerId, 1); if (input.touches.size >= 2) input.boost = true; }
      else input.boost = true;
    });
    const up = e => {
      if (e.pointerType === 'touch') { input.touches.delete(e.pointerId); if (input.touches.size < 2) input.boost = false; }
      else input.boost = false;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('keydown', e => {
      if (!active) return;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
      if (e.code === 'Escape' || e.code === 'KeyP') { if (!dead && overlayHidden()) menu(); return; }
      input.keys.add(e.code);
      if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(e.code)) input.mouse = false;
    });
    addEventListener('keyup', e => input.keys.delete(e.code));
    addEventListener('blur', () => { input.keys.clear(); input.boost = false; });
  }
  const overlayHidden = () => document.getElementById('overlay').hidden;

  // Opens the arena. how: 'bots' | 'online'.
  function open(opts) {
    ui = opts.ui;
    onExit = opts.onExit;
    setup();
    active = true;
    hidden = [...document.querySelectorAll('.stage canvas')].filter(c => c !== canvas && c.style.display !== 'none');
    for (const c of hidden) c.style.display = 'none';
    canvas.style.display = '';
    labels(true);
    snakes = []; byNid.clear(); drops.clear(); feed = []; fx.clear();
    for (let i = 0; i < FOOD_N; i++) { foodGen[i] = 0; placeFood(i); }
    if (!running) { running = true; last = 0; requestAnimationFrame(loop); }
    if (opts.how === 'online' && typeof PublicLobby !== 'undefined' && PublicLobby.enabled) joinOnline();
    else begin(offlineLobby(), false);
  }

  function begin(l, isOnline) {
    lobby = l;
    online = isOnline;
    sid = Math.random().toString(36).slice(2, 5) + l.slot + '.';
    dropSeq = 0; pendEat = []; pendDrop = []; pendNewDrops = [];
    snakes = []; byNid.clear(); botN = 0;
    me = reg(makeSnake('p' + l.slot, Arcade.profile().name, PALETTE[l.slot % PALETTE.length], false));
    for (const [slot, name] of l.names) if (slot !== l.slot) addPeer(slot, name);
    balanceBots();
    buildHash();
    respawn();
    Arcade.countPlay();
    banner = { text: online ? 'PUBLIC ARENA' : 'ARENA', sub: online ? `${l.names.size} player${l.names.size === 1 ? '' : 's'} · bots fill the rest` : 'Bots fill the arena', t: 2.6 };
  }

  function respawn() {
    if (!me) return;
    spawnSnake(me);
    dead = false;
    life = { peak: START_MASS, kills: 0, start: time, by: null, how: null };
    cam.x = me.x; cam.y = me.y;
    input.boost = false;
    ui.hide();
  }

  function respawnPanel() {
    const best = Arcade.load(BEST_KEY, 0);
    const rank = 1 + snakes.filter(s => s.alive && s.mass > life.peak).length;
    ui.show({
      title: life.how === 'wall' ? 'You hit the wall!' : life.by ? `Cut off by ${esc(life.by)}!` : 'Cut off!',
      html: `<p class="big">${life.peak.toLocaleString()}</p><p>Longest this life${life.newBest ? ' · <b class="new-best">new arena best</b>' : ` · arena best ${best.toLocaleString()}`}</p>
        <p>${life.kills} cut off${life.kills === 1 ? '' : 's'} · alive ${Math.floor(life.time)} s · would rank #${rank} now</p>
        <div class="menu"><button class="btn secondary" type="button" data-leave>Leave arena</button></div>`,
      button: 'Respawn',
      delay: 400,
      onAction: respawn,
      onRender: p => {
        // Main action on top, full width; leaving goes underneath it.
        const main = p.querySelector('[data-main]'), menu = p.querySelector('[data-leave]').parentElement;
        if (main) { main.style.width = '100%'; main.style.justifyContent = 'center'; menu.before(main); menu.style.marginTop = '8px'; }
        p.querySelector('[data-leave]').addEventListener('click', exit);
      },
    });
  }

  function menu() {
    if (!online) paused = true;
    ui.show({
      title: online ? 'Menu' : 'Paused',
      html: `${online ? '<p>The arena keeps going while this is open.</p>' : ''}<p>Length ${Math.floor(me.mass)} · ${life.kills} cut off${life.kills === 1 ? '' : 's'}</p>
        <div class="menu"><button class="btn secondary" type="button" data-leave>Leave arena</button></div>`,
      button: 'Back in',
      onAction: () => { paused = false; ui.hide(); },
      onRender: p => {
        // Main action on top, full width; leaving goes underneath it.
        const main = p.querySelector('[data-main]'), menu = p.querySelector('[data-leave]').parentElement;
        if (main) { main.style.width = '100%'; main.style.justifyContent = 'center'; menu.before(main); menu.style.marginTop = '8px'; }
        p.querySelector('[data-leave]').addEventListener('click', exit);
      },
    });
  }

  function exit() {
    token++;
    if (lobby) lobby.leave();
    lobby = null; online = false; active = false; paused = false; dead = false; me = null;
    snakes = []; byNid.clear(); drops.clear();
    canvas.style.display = 'none';
    for (const c of hidden) c.style.display = '';
    labels(false);
    onExit?.();
  }

  // The page's top bar: Score / Combo / Best become Length / Rank / Best (arena).
  const LABELS = { score: ['Score', 'Length'], combo: ['Combo', 'Rank'], best: ['Best', 'Arena best'] };
  function labels(on) {
    for (const [id, pair] of Object.entries(LABELS)) {
      const b = document.getElementById(id);
      if (b?.previousSibling?.nodeType === 3) b.previousSibling.textContent = pair[on ? 1 : 0];
    }
  }
  let hudT = 0;
  function hud() {
    if (!me) return;
    const $ = id => document.getElementById(id);
    $('score').textContent = me.alive ? Math.floor(me.mass) : 0;
    $('combo').textContent = me.alive ? '#' + (1 + snakes.filter(s => s.alive && s.mass > me.mass).length) : '-';
    $('best').textContent = Math.max(Arcade.load(BEST_KEY, 0), life?.peak || 0).toLocaleString();
  }

  // ---------- Loop ----------

  let last = 0, running = false;
  function loop(now) {
    if (!active) { running = false; return; }
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    if (lobby && me && !paused) update(dt);
    fx.update(dt); pops.update(dt); shaker.update(dt);
    if (me) draw();
    hudT -= dt;
    if (hudT <= 0) { hudT = 0.2; hud(); }
    requestAnimationFrame(loop);
  }

  function steerMe(dt) {
    const k = input.keys;
    const left = k.has('ArrowLeft') || k.has('KeyA'), right = k.has('ArrowRight') || k.has('KeyD');
    if (left || right) me.ta = me.a + (right ? 1 : -1) * 0.9;
    else if (input.mouse) {
      const sx = (me.x - cam.x) * cam.z + W / 2, sy = (me.y - cam.y) * cam.z + H / 2;
      if (Math.hypot(input.mx - sx, input.my - sy) > 6) me.ta = Math.atan2(input.my - sy, input.mx - sx);
    } else me.ta = me.a;
    me.boost = (input.boost || k.has('Space') || k.has('ArrowUp') || k.has('KeyW')) && me.mass > 12 && overlayHidden();
  }

  function update(dt) {
    time += dt;
    const auth = lobby.isAuthority;
    for (const s of snakes) if (s.alive) sampleBody(s);
    buildHash();

    if (me.alive) {
      steerMe(dt);
      moveSnake(me, dt);
      if (me.x < WALL + me.r * 0.6 || me.y < WALL + me.r * 0.6 || me.x > SIZE - WALL - me.r * 0.6 || me.y > SIZE - WALL - me.r * 0.6) die(me, null, 'wall');
      else {
        const hit = time - me.born > SHIELD && hitAt(me.x, me.y, me.r * 0.7, me);
        if (hit) die(me, hit, 'cut');
        else eatAround(me);
      }
    } else if (dead) {
      deathT -= dt;
      if (deathT <= 0 && deathT > -1) { deathT = -5; respawnPanel(); }
    }

    for (const s of snakes) {
      if (s === me) continue;
      if (s.remote) { syncRemote(s, dt); continue; }
      if (!s.bot) continue;
      if (!s.alive) {
        if (auth) { s.respawnT -= dt; if (s.respawnT <= 0) spawnSnake(s, START_MASS + Math.floor(Math.random() * 30)); }
        continue;
      }
      s.ai.thinkT -= dt;
      if (s.ai.thinkT <= 0) think(s);
      moveSnake(s, dt);
      if (s.x < WALL + s.r * 0.6 || s.y < WALL + s.r * 0.6 || s.x > SIZE - WALL - s.r * 0.6 || s.y > SIZE - WALL - s.r * 0.6) die(s, null, 'wall');
      else {
        const hit = time - s.born > SHIELD && hitAt(s.x, s.y, s.r * 0.7, s);
        if (hit) die(s, hit, 'cut');
        else eatAround(s);
      }
    }

    for (const [id, d] of drops) { d.t += dt; if (d.t > DROP_LIFE) drops.delete(id); }
    for (const f of feed) f.t -= dt;
    feed = feed.filter(f => f.t > 0);
    for (const s of snakes) s.glow = Math.max(0, s.glow - dt);
    if (banner) { banner.t -= dt; if (banner.t <= 0) banner = null; }
    if (online) updateNet(dt);
    else { pendEat.length = 0; pendDrop.length = 0; pendNewDrops.length = 0; }

    const focus = me.alive ? me : null;
    if (focus) {
      cam.x = Gfx.approach(cam.x, focus.x, 9, dt);
      cam.y = Gfx.approach(cam.y, focus.y, 9, dt);
      cam.z = Gfx.approach(cam.z, clamp(1.15 - (focus.r - 9) * 0.03, 0.62, 1.1), 2, dt);
    }
  }

  // ---------- Drawing ----------

  const ballCache = new Map();
  function ball(color) {
    let b = ballCache.get(color);
    if (b) return b;
    const make = (base, hi) => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(24, 22, 4, 32, 32, 31);
      grad.addColorStop(0, hi);
      grad.addColorStop(0.45, base);
      grad.addColorStop(1, Gfx.shade(base, -0.45));
      g.fillStyle = grad;
      g.beginPath(); g.arc(32, 32, 31, 0, TAU); g.fill();
      return c;
    };
    const glow = document.createElement('canvas');
    glow.width = glow.height = 64;
    const gg = glow.getContext('2d'), gr = gg.createRadialGradient(32, 32, 4, 32, 32, 32);
    gr.addColorStop(0, Gfx.alpha(color, 0.55)); gr.addColorStop(1, Gfx.alpha(color, 0));
    gg.fillStyle = gr; gg.fillRect(0, 0, 64, 64);
    b = { a: make(color, Gfx.mix(color, '#ffffff', 0.7)), b: make(Gfx.shade(color, -0.2), Gfx.mix(color, '#ffffff', 0.45)), glow };
    ballCache.set(color, b);
    return b;
  }
  const foodSprites = FOOD_COLORS.map(c => {
    const s = document.createElement('canvas');
    s.width = s.height = 32;
    const g = s.getContext('2d'), gr = g.createRadialGradient(16, 16, 1, 16, 16, 16);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.25, c); gr.addColorStop(0.5, Gfx.alpha(c, 0.35)); gr.addColorStop(1, Gfx.alpha(c, 0));
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
    return s;
  });
  let floorPattern = null;
  function floor() {
    if (floorPattern) return floorPattern;
    const t = document.createElement('canvas');
    t.width = 104; t.height = 90;
    const g = t.getContext('2d');
    g.fillStyle = '#0a0920'; g.fillRect(0, 0, 104, 90);
    g.strokeStyle = 'rgba(80, 70, 170, 0.28)'; g.lineWidth = 2;
    // A hexagon grid tile.
    const hex = (cx, cy) => { g.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; g.lineTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30); } g.closePath(); g.stroke(); };
    hex(0, 0); hex(104, 0); hex(0, 90); hex(104, 90); hex(52, 45);
    g.fillStyle = 'rgba(62, 240, 255, 0.10)';
    g.beginPath(); g.arc(52, 45, 3, 0, TAU); g.fill();
    floorPattern = ctx.createPattern(t, 'repeat');
    return floorPattern;
  }

  function draw() {
    const z = cam.z, so = shaker.offset(8);
    const vx0 = cam.x - W / 2 / z, vy0 = cam.y - H / 2 / z, vx1 = cam.x + W / 2 / z, vy1 = cam.y + H / 2 / z;
    ctx.save();
    ctx.fillStyle = '#05040f';
    ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2 + so.x, H / 2 + so.y);
    ctx.scale(z, z);
    ctx.translate(-cam.x, -cam.y);

    // Floor inside the walls, dark outside.
    ctx.fillStyle = floor();
    ctx.fillRect(Math.max(0, vx0), Math.max(0, vy0), Math.min(SIZE, vx1) - Math.max(0, vx0), Math.min(SIZE, vy1) - Math.max(0, vy0));
    const pulse = 0.55 + Math.sin(time * 3) * 0.2;
    ctx.strokeStyle = `rgba(255, 79, 140, ${pulse})`;
    ctx.lineWidth = WALL;
    ctx.strokeRect(WALL / 2, WALL / 2, SIZE - WALL, SIZE - WALL);
    ctx.strokeStyle = `rgba(255, 79, 140, ${pulse * 0.25})`;
    ctx.lineWidth = WALL * 3;
    ctx.strokeRect(WALL * 1.5, WALL * 1.5, SIZE - WALL * 3, SIZE - WALL * 3);

    // Food.
    const tw = time * 4;
    for (let i = 0; i < FOOD_N; i++) {
      const x = foodX[i], y = foodY[i];
      if (x < vx0 - 20 || x > vx1 + 20 || y < vy0 - 20 || y > vy1 + 20) continue;
      const s = (foodV[i] === 5 ? 26 : foodV[i] === 2 ? 18 : 13) * (1 + Math.sin(tw + i) * 0.15);
      ctx.drawImage(foodSprites[foodC[i]], x - s / 2, y - s / 2, s, s);
    }
    for (const d of drops.values()) {
      if (d.x < vx0 - 30 || d.x > vx1 + 30 || d.y < vy0 - 30 || d.y > vy1 + 30) continue;
      const fade = d.t > DROP_LIFE - 3 ? (Math.floor(d.t * 8) % 2 ? 0.4 : 1) : 1;
      const s = (12 + Math.min(20, d.v * 2.2)) * (1 + Math.sin(tw + d.x) * 0.15);
      ctx.globalAlpha = fade;
      ctx.drawImage(foodSprites[d.c], d.x - s / 2, d.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;

    // Noodles: smaller ones first, so the big ones sit on top; yours always on top.
    const order = snakes.filter(s => s.alive && s !== me).sort((a, b) => a.mass - b.mass);
    if (me?.alive) order.push(me);
    for (const s of order) drawSnake(s, vx0, vy0, vx1, vy1);

    fx.draw(ctx);
    pops.draw(ctx);
    ctx.restore();

    drawHud();
  }

  function drawSnake(s, vx0, vy0, vx1, vy1) {
    const seg = s.seg, r = s.r, sp = ball(s.color), pad = r + 4;
    if (!seg.length) return;
    // Skip noodles entirely off screen (checking every few circles is enough).
    let vis = false;
    for (let i = 0; i < seg.length; i += 8) if (seg[i] > vx0 - pad && seg[i] < vx1 + pad && seg[i + 1] > vy0 - pad && seg[i + 1] < vy1 + pad) { vis = true; break; }
    if (!vis) return;
    const n = seg.length / 2;
    const shielded = time - s.born < SHIELD;
    if (shielded) ctx.globalAlpha = 0.5 + Math.sin(time * 14) * 0.2;
    if (s.boost || s.glow > 0) {
      ctx.globalAlpha = s.boost ? 0.7 + Math.sin(time * 20) * 0.2 : s.glow;
      for (let k = n - 1; k >= 0; k -= 2) { const x = seg[k * 2], y = seg[k * 2 + 1]; ctx.drawImage(sp.glow, x - r * 2.1, y - r * 2.1, r * 4.2, r * 4.2); }
      ctx.globalAlpha = shielded ? 0.6 : 1;
    }
    // Soft shadow under the body.
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let k = n - 1; k >= 0; k -= 3) { const x = seg[k * 2], y = seg[k * 2 + 1]; ctx.beginPath(); ctx.arc(x + 3, y + 5, r, 0, TAU); ctx.fill(); }
    for (let k = n - 1; k >= 0; k--) {
      const x = seg[k * 2], y = seg[k * 2 + 1];
      if (x < vx0 - pad || x > vx1 + pad || y < vy0 - pad || y > vy1 + pad) continue;
      const rr = r * (k > n - 6 ? 0.7 + 0.3 * (n - 1 - k) / 5 : 1);
      ctx.drawImage(Math.floor(k / 3) % 2 ? sp.b : sp.a, x - rr, y - rr, rr * 2, rr * 2);
    }
    ctx.globalAlpha = 1;
    // Eyes look where it's steering.
    const look = s === me ? s.ta : s.a, ca = Math.cos(s.a), sa = Math.sin(s.a);
    for (const side of [-1, 1]) {
      const ex = s.x + ca * r * 0.35 - sa * side * r * 0.45, ey = s.y + sa * r * 0.35 + ca * side * r * 0.45;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(ex, ey, r * 0.32, 0, TAU); ctx.fill();
      ctx.fillStyle = '#0b0a1a';
      ctx.beginPath(); ctx.arc(ex + Math.cos(look) * r * 0.13, ey + Math.sin(look) * r * 0.13, r * 0.17, 0, TAU); ctx.fill();
    }
    Gfx.text(ctx, s.name, s.x, s.y - r - 14, { size: 12 / Math.max(0.7, cam.z) * 0.9, color: s === me ? '#ffffff' : Gfx.mix(s.color, '#ffffff', 0.5), width: 3 });
  }

  function drawHud() {
    // Leaderboard: top 10 by length, plus you if you're further down.
    const ranked = snakes.filter(s => s.alive).sort((a, b) => b.mass - a.mass);
    const top = ranked.slice(0, 10), myRank = ranked.indexOf(me);
    const rows = top.length + (myRank >= 10 ? 1 : 0);
    const bx = W - 196, by = 10, bw = 186, bh = 30 + rows * 17;
    Gfx.card(ctx, bx, by, bw, bh, { fill: 'rgba(10, 8, 30, 0.72)' });
    Gfx.text(ctx, 'LEADERBOARD', bx + bw / 2, by + 14, { size: 11, color: '#3ef0ff', stroke: null });
    const row = (s, i, y) => {
      const mine = s === me;
      ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(bx + 30, y, 4, 0, TAU); ctx.fill();
      Gfx.text(ctx, `${i + 1}.`, bx + 20, y, { size: 11, align: 'right', stroke: null, color: mine ? '#ffe066' : '#9aa0c8', weight: 700 });
      const nm = s.name.length > 13 ? s.name.slice(0, 12) + '…' : s.name;
      Gfx.text(ctx, nm, bx + 40, y, { size: 12, align: 'left', stroke: null, color: mine ? '#ffe066' : '#e8e8ff', weight: mine ? 800 : 600 });
      Gfx.text(ctx, Math.floor(s.mass).toLocaleString(), bx + bw - 10, y, { size: 12, align: 'right', stroke: null, color: mine ? '#ffe066' : '#b8b8e0', weight: 700 });
    };
    top.forEach((s, i) => row(s, i, by + 34 + i * 17));
    if (myRank >= 10) row(me, myRank, by + 34 + 10 * 17);

    // Minimap.
    const mm = 132, mx = W - mm - 12, my = H - mm - 12, k = mm / SIZE;
    Gfx.card(ctx, mx - 4, my - 4, mm + 8, mm + 8, { fill: 'rgba(10, 8, 30, 0.72)' });
    ctx.strokeStyle = 'rgba(255, 79, 140, 0.6)'; ctx.lineWidth = 1.5;
    ctx.strokeRect(mx, my, mm, mm);
    for (const s of ranked) {
      ctx.fillStyle = s === me ? '#ffffff' : Gfx.alpha(s.color, 0.85);
      const seg = s.seg, step = Math.max(2, Math.floor(seg.length / 24) & ~1);
      for (let i = 0; i < seg.length; i += step) ctx.fillRect(mx + seg[i] * k - 1, my + seg[i + 1] * k - 1, 2, 2);
      ctx.beginPath(); ctx.arc(mx + s.x * k, my + s.y * k, s === me ? 3.5 : 2.5, 0, TAU); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
    ctx.strokeRect(mx + (cam.x - W / 2 / cam.z) * k, my + (cam.y - H / 2 / cam.z) * k, W / cam.z * k, H / cam.z * k);

    // Kill feed.
    feed.forEach((f, i) => {
      ctx.globalAlpha = Math.min(1, f.t);
      Gfx.text(ctx, f.text, 12, 18 + i * 20, { size: 13, align: 'left', color: f.note ? '#9aa0c8' : f.mine ? '#ffe066' : '#ffffff', width: 3 });
    });
    ctx.globalAlpha = 1;

    // You.
    if (me?.alive) {
      Gfx.text(ctx, `Length ${Math.floor(me.mass)}`, 14, H - 40, { size: 18, align: 'left', color: '#ffffff' });
      Gfx.text(ctx, `${life.kills} cut off${life.kills === 1 ? '' : 's'} · rank #${myRank + 1} of ${ranked.length}${online ? ` · ${lobby?.names.size || 1} online` : ''}`, 14, H - 18, { size: 12, align: 'left', color: '#9aa0c8', width: 3 });
      if (time - life.start < 6) Gfx.text(ctx, 'Steer with the mouse or ←/→ · hold click, Space or ↑ to boost', W / 2, H - 22, { size: 13, color: '#3ef0ff', width: 3 });
    }
    if (banner) {
      ctx.globalAlpha = Math.min(1, banner.t);
      Gfx.text(ctx, banner.text, W / 2, H * 0.3, { size: 34, color: '#3ef0ff', width: 5 });
      Gfx.text(ctx, banner.sub, W / 2, H * 0.3 + 32, { size: 15, color: '#ffffff', width: 4 });
      ctx.globalAlpha = 1;
    }
    if (paused) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, W, H); }
  }

  return {
    open,
    get active() { return active; },
    // Exposed for the headless checks in tools: not used by the game itself.
    _debug: () => ({ snakes, me, lobby, drops, foodGen }),
  };
})();
