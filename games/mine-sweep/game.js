(() => {
  const W = 760, H = 620;
  const AREA = { x: 20, y: 60, w: 720, h: 548 };
  const LEVELS = [
    { name: 'Easy', w: 9, h: 9, m: 10 },
    { name: 'Medium', w: 16, h: 16, m: 40 },
    { name: 'Hard', w: 30, h: 16, m: 99 },
  ];
  const RACE = { name: 'Race', w: 16, h: 16, m: 40 };
  const BOTS = [
    { name: 'Rookie', total: 150 },
    { name: 'Pro', total: 80 },
  ];
  const WIN_BONUS = 600, LOCK_TIME = 3;
  const LIMITS = { minW: 6, maxW: 30, minH: 6, maxH: 20, minM: 5, maxDensity: 0.3 };
  const NUM_COLORS = ['', '#5cc8ff', '#6be38a', '#ff7a7a', '#b48cff', '#ffb347', '#4fe0d0', '#f2f2f2', '#9aa6b5'];

  const canvas = document.getElementById('game');
  const ctx = Arcade.setupCanvas(canvas, W, H);
  const ui = Arcade.overlay(document.getElementById('overlay'));
  const $ = id => document.getElementById(id);
  const esc = s => Online.escape(s);
  const { ease } = Gfx;
  const parts = Gfx.particles(500), floats = Gfx.floaters(), shake = Gfx.shaker();
  const rings = [];

  // <gen>
  // ---------- Board generation: seeded, safe first click, no-guess ----------

  function mulberry(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const NB_CACHE = new Map();
  function neighbours(w, h) {
    const key = w * 1000 + h;
    let nb = NB_CACHE.get(key);
    if (nb) return nb;
    nb = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const l = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((dx || dy) && nx >= 0 && ny >= 0 && nx < w && ny < h) l.push(ny * w + nx);
      }
      nb.push(Int16Array.from(l));
    }
    NB_CACHE.set(key, nb);
    return nb;
  }

  function countsOf(w, h, mine) {
    const nb = neighbours(w, h), num = new Uint8Array(w * h);
    for (let i = 0; i < num.length; i++) {
      if (mine[i]) continue;
      let c = 0;
      for (const j of nb[i]) c += mine[j];
      num[i] = c;
    }
    return num;
  }

  // Plays the board with logic only (counting, subset and total-mine rules). Returns whether it
  // cleared every safe cell, and the order of safe clicks it used (the bot replays these).
  function solve(w, h, mine, num, start, totalMines) {
    const n = w * h, nb = neighbours(w, h);
    const st = new Uint8Array(n);  // 0 hidden, 1 open, 2 known mine
    const clicks = [];
    let open = 0, known = 0;
    const stack = [];
    const reveal = i => {
      if (st[i]) return;
      clicks.push(i);
      stack.push(i);
      while (stack.length) {
        const c = stack.pop();
        if (st[c]) continue;
        st[c] = 1; open++;
        if (!num[c]) for (const j of nb[c]) if (!st[j]) stack.push(j);
      }
    };
    reveal(start);
    const safeTotal = n - totalMines;
    let hid = [], cons = [];
    while (open < safeTotal) {
      let changed = false;
      cons.length = 0;
      for (let i = 0; i < n; i++) {
        if (st[i] !== 1 || !num[i]) continue;
        let k = 0, hc = 0;
        for (const j of nb[i]) { if (st[j] === 2) k++; else if (!st[j]) hc++; }
        if (!hc) continue;
        const rem = num[i] - k;
        if (rem === 0) { for (const j of nb[i]) if (!st[j]) reveal(j); changed = true; }
        else if (rem === hc) { for (const j of nb[i]) if (!st[j]) { st[j] = 2; known++; } changed = true; }
        else cons.push(i);
      }
      if (changed) continue;
      // Subset rule between neighbouring numbers.
      const cl = cons.map(i => {
        const cells = [];
        let k = 0;
        for (const j of nb[i]) { if (st[j] === 2) k++; else if (!st[j]) cells.push(j); }
        return { i, cells, rem: num[i] - k, x: i % w, y: (i / w) | 0 };
      });
      for (const a of cl) {
        for (const b of cl) {
          if (a === b || a.cells.length >= b.cells.length) continue;
          if (Math.abs(a.x - b.x) > 2 || Math.abs(a.y - b.y) > 2) continue;
          if (!a.cells.every(c => b.cells.includes(c))) continue;
          const diff = b.cells.filter(c => !a.cells.includes(c)), d = b.rem - a.rem;
          if (d === 0) { for (const c of diff) reveal(c); changed = true; }
          else if (d === diff.length) { for (const c of diff) if (!st[c]) { st[c] = 2; known++; } changed = true; }
        }
        if (changed) break;
      }
      if (changed) continue;
      // Total mine count.
      const left = totalMines - known, hidden = n - open - known;
      if (hidden > 0 && left === 0) { for (let i = 0; i < n; i++) if (!st[i]) reveal(i); continue; }
      break;
    }
    return { ok: open >= safeTotal, clicks, open };
  }

  // Random boards (mine-free around `start`) until the solver clears one with no guessing.
  // Everything comes from `seed`, so the same seed gives the same board on every machine.
  // If a density is too hard to find after a while, one mine is dropped now and then.
  function generate(w, h, mines, start, seed, deadline = Infinity) {
    const rnd = mulberry(seed), n = w * h, nb = neighbours(w, h);
    const safe = new Set([start, ...nb[start]]);
    const pool = [];
    for (let i = 0; i < n; i++) if (!safe.has(i)) pool.push(i);
    mines = Math.min(mines, pool.length);
    const floor = Math.max(1, Math.floor(mines * 0.7));
    let m = mines;
    for (let attempt = 1; ; attempt++) {
      if (attempt % 60 === 0 && m > floor) m--;
      if (attempt > 3000 || (attempt % 20 === 0 && Date.now() > deadline)) m = Math.max(1, m - 1);
      const p = pool.slice();
      const mine = new Uint8Array(n);
      for (let k = 0; k < m; k++) {
        const r = k + Math.floor(rnd() * (p.length - k));
        const t = p[r]; p[r] = p[k]; p[k] = t;
        mine[t] = 1;
      }
      const num = countsOf(w, h, mine);
      const res = solve(w, h, mine, num, start, m);
      if (res.ok) return { mine, num, mines: m, attempts: attempt, clicks: res.clicks };
    }
  }
  // </gen>

  // ---------- State ----------

  let state = 'menu', mode = 'solo';  // mode: 'solo' | 'daily' | 'bot' | 'online'; state: menu playing paused dying winning over waiting
  let conf = LEVELS[0], level = Arcade.load('fuse:level', 0);
  let custom = Arcade.load('fuse:custom', { w: 20, h: 14, m: 50 });
  let w = 9, h = 9, n = 81, total = 10, safeTotal = 71;
  let mine, num, st, flag, revAt, flagAt, mineAt;
  let ready = false, started = false, opened = 0, flags = 0, clock = 0, lockT = 0, tt = 0, endT = 0, blast = -1, lost = false, usedFlags = false;
  let cs = 40, ox = 0, oy = 0, cur = -1, curVisible = false, tool = 'dig';
  let rival = { filled: 0, total: 1 }, bot = null, net = null, board = null;
  let spr = null, sprSize = 0;

  const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const nbs = i => neighbours(w, h)[i];
  const cx = i => ox + (i % w) * cs + cs / 2, cy = i => oy + Math.floor(i / w) * cs + cs / 2;

  // Score: bigger boards with more fuses are worth more, and a faster clear multiplies it.
  function scoreFor(bw, bh, bm, t) {
    const base = bm * 20 + bw * bh * 2, par = bw * bh * 0.35;
    return Math.round(base * (0.5 + 1.5 * par / (par + t)));
  }

  // ---------- Sprites (pre-rendered per tile size so a 480-tile board stays cheap) ----------

  function buildSprites() {
    const c = cs;
    const tile = (top, bot, hi, lo) => Gfx.sprite(c, c, 0, 0, g => {
      const p = Math.max(1, c * 0.04), r = c * 0.14;
      const gr = g.createLinearGradient(0, 0, 0, c);
      gr.addColorStop(0, top); gr.addColorStop(1, bot);
      g.fillStyle = lo;
      Gfx.roundRect(g, p, p + c * 0.06, c - 2 * p, c - 2 * p - c * 0.06, r); g.fill();
      g.fillStyle = gr;
      Gfx.roundRect(g, p, p, c - 2 * p, c - 2 * p - c * 0.07, r); g.fill();
      g.strokeStyle = hi; g.lineWidth = Math.max(1, c * 0.05);
      g.beginPath(); g.moveTo(p + r, p + c * 0.04); g.lineTo(c - p - r, p + c * 0.04); g.stroke();
    });
    const open = (a, b) => Gfx.sprite(c, c, 0, 0, g => {
      const gr = g.createLinearGradient(0, 0, 0, c);
      gr.addColorStop(0, a); gr.addColorStop(1, b);
      g.fillStyle = gr; g.fillRect(0, 0, c, c);
      g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, 0, c, Math.max(1, c * 0.06));
    });
    spr = {
      hid: [tile('#4a86a8', '#2f5f7e', 'rgba(255,255,255,0.45)', '#17384c'), tile('#427c9f', '#2a5876', 'rgba(255,255,255,0.4)', '#143345')],
      open: [open('#122431', '#0e1b26'), open('#10202c', '#0c1822')],
      blast: Gfx.sprite(c, c, 0, 0, g => {
        const gr = g.createRadialGradient(c / 2, c / 2, 0, c / 2, c / 2, c * 0.75);
        gr.addColorStop(0, '#ff9a3c'); gr.addColorStop(0.55, '#c8321f'); gr.addColorStop(1, '#4a0f0f');
        g.fillStyle = gr; g.fillRect(0, 0, c, c);
      }),
      bomb: Gfx.sprite(c, c, 0, 0, g => {
        const r = c * 0.26, bx = c * 0.48, by = c * 0.58;
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.beginPath(); g.ellipse(bx, by + r * 0.9, r * 0.95, r * 0.35, 0, 0, 7); g.fill();
        const gr = g.createRadialGradient(bx - r * 0.35, by - r * 0.4, r * 0.1, bx, by, r * 1.1);
        gr.addColorStop(0, '#8a96a8'); gr.addColorStop(0.45, '#2b3240'); gr.addColorStop(1, '#0b0e14');
        g.fillStyle = gr; g.beginPath(); g.arc(bx, by, r, 0, 7); g.fill();
        g.fillStyle = '#3a4252'; g.fillRect(bx - r * 0.3, by - r * 1.18, r * 0.6, r * 0.35);
        g.strokeStyle = '#ffb347'; g.lineWidth = Math.max(1.2, c * 0.05); g.lineCap = 'round';
        g.beginPath(); g.moveTo(bx, by - r * 1.15); g.quadraticCurveTo(bx + r * 0.2, by - r * 1.8, bx + r * 0.8, by - r * 1.55); g.stroke();
        const sx = bx + r * 0.85, sy = by - r * 1.6;
        g.fillStyle = '#fff6a8';
        g.beginPath();
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, rr = k % 2 ? c * 0.06 : c * 0.13; g.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr); }
        g.closePath(); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.7)';
        g.beginPath(); g.arc(bx - r * 0.4, by - r * 0.4, r * 0.18, 0, 7); g.fill();
      }),
      flag: Gfx.sprite(c, c, 0, 0, g => {
        const px = c * 0.38;
        g.fillStyle = 'rgba(0,0,0,0.3)';
        g.beginPath(); g.ellipse(c * 0.45, c * 0.82, c * 0.22, c * 0.06, 0, 0, 7); g.fill();
        g.fillStyle = '#e9edf3'; g.fillRect(px, c * 0.16, Math.max(2, c * 0.07), c * 0.66);
        const gr = g.createLinearGradient(px, 0, c * 0.85, 0);
        gr.addColorStop(0, '#ff8a3c'); gr.addColorStop(1, '#ff3d5a');
        g.fillStyle = gr;
        g.beginPath(); g.moveTo(px + c * 0.07, c * 0.18); g.lineTo(c * 0.82, c * 0.34); g.lineTo(px + c * 0.07, c * 0.52); g.closePath(); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.3)';
        g.beginPath(); g.moveTo(px + c * 0.07, c * 0.18); g.lineTo(c * 0.82, c * 0.34); g.lineTo(px + c * 0.07, c * 0.3); g.closePath(); g.fill();
        g.fillStyle = '#2d3646'; g.fillRect(c * 0.28, c * 0.78, c * 0.34, c * 0.06);
      }),
    };
    sprSize = c;
  }

  function layout() {
    cs = Math.max(14, Math.min(46, Math.floor(AREA.w / w), Math.floor(AREA.h / h)));
    ox = Math.round(AREA.x + (AREA.w - cs * w) / 2);
    oy = Math.round(AREA.y + (AREA.h - cs * h) / 2);
    if (sprSize !== cs) buildSprites();
  }

  // ---------- Board flow ----------

  function begin(m, cfg, o = {}) {
    mode = m;
    conf = cfg;
    w = cfg.w; h = cfg.h; n = w * h; total = cfg.m;
    st = new Uint8Array(n); flag = new Uint8Array(n);
    revAt = new Float32Array(n); flagAt = new Float32Array(n); mineAt = new Float32Array(n);
    mine = null; num = null;
    ready = started = false; opened = 0; flags = 0; clock = 0; lockT = 0; blast = -1; lost = false; usedFlags = false;
    parts.clear(); rings.length = 0; floats.list.length = 0;
    cur = -1; bot = null; board = null;
    layout();
    state = 'playing';
    ui.hide();
    if (o.seed != null) {
      const start = o.start ?? Math.floor(mulberry(o.seed ^ 0x9e3779b9)() * n);
      install(generate(w, h, cfg.m, start, o.seed), start);
    } else if (o.board) install(o.board, o.board.start);
    if (m === 'bot' || m === 'online') {
      started = true;
      rival = { filled: 0, total: safeTotal };
    }
    if (m === 'bot') {
      const clicks = board.clicks;
      bot = { st: new Uint8Array(n), clicks, idx: 0, every: BOTS[o.botLevel].total / clicks.length, wait: 2 };
      bot.level = o.botLevel;
    }
    updateHud();
  }

  // A seeded or hosted board is fixed up front, so its opening is dug for you.
  function install(b, start) {
    board = b;
    mine = b.mine; num = b.num; total = b.mines; safeTotal = n - total;
    ready = true;
    dig(start, true);
  }

  function makeBoard(first) {
    const seed = (Math.random() * 4294967296) >>> 0;
    const b = generate(w, h, conf.m, first, seed, Date.now() + 900);
    mine = b.mine; num = b.num; total = b.mines; safeTotal = n - total; board = b;
    ready = true;
  }

  function dig(i, auto = false) {
    if (st[i] || flag[i]) return;
    if (!ready) makeBoard(i);
    if (!auto) started = true;
    if (mine[i]) { hitMine(i); return; }
    const q = [i], dist = new Int16Array(n);
    st[i] = 1;
    let cnt = 0;
    for (let k = 0; k < q.length; k++) {
      const c = q[k];
      cnt++;
      revAt[c] = tt + (auto ? 0.25 : 0) + dist[c] * 0.035;
      if (!num[c]) for (const j of nbs(c)) if (!st[j] && !flag[j]) { st[j] = 1; dist[j] = dist[c] + 1; q.push(j); }
      if (cnt % 3 === 1 && parts.list.length < 380) dust(c, revAt[c] - tt);
    }
    opened += cnt;
    if (!auto) {
      Arcade.tone({ freq: 360 + Math.min(cnt, 40) * 8, dur: 0.07, type: 'triangle', vol: 0.045 });
      if (cnt >= 8) {
        Arcade.tone({ freq: 520, to: 780, dur: 0.18, type: 'triangle', vol: 0.03, delay: 0.05 });
        floats.add(`+${cnt}`, cx(i), cy(i) - cs * 0.3, { color: '#7fe3ff', size: 16, delay: 0.05 });
      }
    }
    net?.conn.send('prog', { n: opened });
    checkWin();
  }

  function dust(c, delay) {
    const x = cx(c), y = cy(c);
    parts.emit({ x, y, vx: Gfx.rand(-40, 40), vy: Gfx.rand(-40, 20), vz: Gfx.rand(30, 90), g: 400, life: 0.5 + Math.max(0, delay), t: -Math.max(0, delay),
      size: Gfx.rand(1.5, 3), color: '#6fb0d4', shape: 'square', spin: Gfx.rand(-8, 8) });
  }

  function chord(i) {
    if (st[i] !== 1 || !num[i]) return;
    let f = 0;
    for (const j of nbs(i)) if (flag[j]) f++;
    if (f !== num[i]) { Arcade.tone({ freq: 150, dur: 0.06, type: 'square', vol: 0.03 }); return; }
    started = true;
    for (const j of nbs(i)) if (!st[j] && !flag[j] && state === 'playing' && lockT <= 0) dig(j);
  }

  function toggleFlag(i) {
    if (st[i] === 1 || st[i] === 3) return;
    started = true;
    usedFlags = true;
    if (flag[i]) {
      flag[i] = 0; flags--;
      for (let k = 0; k < 4; k++) parts.emit({ x: cx(i), y: cy(i), vx: Gfx.rand(-50, 50), vy: Gfx.rand(-50, 10), vz: Gfx.rand(30, 80), g: 400, life: 0.4, size: 2, color: '#ff8a5c' });
      Arcade.tone({ freq: 300, to: 200, dur: 0.06, type: 'triangle', vol: 0.03 });
    } else {
      flag[i] = 1; flags++;
      flagAt[i] = tt;
      rings.push({ x: cx(i), y: cy(i), t: 0, max: 0.35, r: cs * 0.7, color: '255,138,92' });
      Arcade.tone({ freq: 620, to: 880, dur: 0.09, type: 'square', vol: 0.03 });
    }
    updateHud();
  }

  // ---------- Explosions ----------

  function boom(i, big) {
    const x = cx(i), y = cy(i);
    rings.push({ x, y, t: 0, max: big ? 0.6 : 0.4, r: cs * (big ? 3.2 : 1.8), color: '255,190,90' });
    parts.burst(big ? 36 : 12, () => ({
      x, y, vx: Gfx.rand(-260, 260) * (big ? 1 : 0.6), vy: Gfx.rand(-260, 260) * (big ? 1 : 0.6), vz: Gfx.rand(80, 300), g: 700, drag: 1.2,
      life: Gfx.rand(0.5, 1.0), size: Gfx.rand(2, 4.5), color: Gfx.rand() < 0.5 ? '#ffb347' : Gfx.rand() < 0.5 ? '#fff2a0' : '#ff5a3c', shape: Gfx.rand() < 0.4 ? 'spark' : 'circle',
    }));
    parts.burst(big ? 14 : 4, () => ({
      x, y, vx: Gfx.rand(-200, 200), vy: Gfx.rand(-200, 200), vz: Gfx.rand(120, 320), g: 800, drag: 0.8,
      life: Gfx.rand(0.7, 1.2), size: Gfx.rand(3, 6), color: '#2b3240', shape: 'chip', spin: Gfx.rand(-12, 12),
    }));
    Arcade.tone({ freq: big ? 140 : 220, to: 40, dur: big ? 0.5 : 0.25, type: 'sawtooth', vol: big ? 0.07 : 0.04 });
    if (big) Arcade.tone({ freq: 90, to: 30, dur: 0.6, type: 'sine', vol: 0.08 });
  }

  function hitMine(i) {
    st[i] = 3;
    blast = i;
    if (mode === 'bot' || mode === 'online') {
      lockT = LOCK_TIME;
      boom(i, false);
      shake.add(0.5);
      return;
    }
    lost = true;
    state = 'dying';
    endT = 0;
    boom(i, true);
    shake.add(0.95);
    const bx = i % w, by = Math.floor(i / w);
    let late = 0;
    for (let k = 0; k < n; k++) {
      if (!mine[k] || k === i || flag[k]) continue;
      const d = Math.hypot((k % w) - bx, Math.floor(k / w) - by);
      mineAt[k] = tt + 0.35 + Math.min(1.4, d * 0.05) + Gfx.rand(0, 0.12);
      late = Math.max(late, mineAt[k] - tt);
    }
    endT = -(late + 0.9);
    updateHud();
  }

  function checkWin() {
    if (state !== 'playing' || opened < safeTotal) return;
    if (mode === 'online') { finished(); return; }
    state = 'winning';
    endT = 0;
    let k = 0;
    for (let c = 0; c < n; c++) {
      if (mine[c] && !flag[c]) { flag[c] = 1; flags++; flagAt[c] = tt + 0.2 + k++ * 0.015; }
    }
    for (let q = 0; q < 70; q++) {
      parts.emit({ x: Gfx.rand(AREA.x, AREA.x + AREA.w), y: Gfx.rand(40, 120), vx: Gfx.rand(-40, 40), vy: Gfx.rand(20, 80), vz: Gfx.rand(-60, 60), g: 120, drag: 0.3,
        life: Gfx.rand(1.2, 2.2), size: Gfx.rand(3, 6), shape: 'chip', spin: Gfx.rand(-10, 10), color: ['#ff8a3c', '#7fe3ff', '#ffe066', '#6be38a', '#ff6b8a'][q % 5], t: -Gfx.rand(0, 0.5) });
    }
    [523, 659, 784, 1046, 1318].forEach((f, j) => Arcade.tone({ freq: f, dur: 0.16, type: 'triangle', vol: 0.05, delay: j * 0.09 }));
    updateHud();
  }

  // ---------- Bests, daily, results ----------

  const bests = () => Arcade.load('fuse:best', {});
  const dayKey = () => new Date().toISOString().slice(0, 10);
  const dayShift = (key, d) => new Date(Date.parse(key) + d * 864e5).toISOString().slice(0, 10);
  const dailySeed = () => {
    let hsh = 2166136261;
    for (const ch of 'fuse-field:' + dayKey()) hsh = Math.imul(hsh ^ ch.charCodeAt(0), 16777619);
    return hsh >>> 0;
  };

  function finished() {
    if (mode === 'online') {
      state = 'waiting';
      if (net.host) decide(0);
      else net.conn.send('done');
      return;
    }
    state = 'over';
    const won = mode === 'bot';
    const t = clock;
    let s = scoreFor(w, h, total, t) + (won ? WIN_BONUS : 0);
    const lines = [`${mode === 'daily' ? 'Daily board' : conf.name} · ${fmt(t)}${total !== conf.m ? ` · ${total} fuses` : ''}`];
    if (mode === 'solo' && !conf.custom) {
      const b = bests();
      if (b[conf.name] === undefined || t < b[conf.name]) {
        if (b[conf.name] !== undefined) lines.push(`New best time! (was ${fmt(b[conf.name])})`);
        else lines.push('First clear on this level. Best time saved.');
        b[conf.name] = t;
        Arcade.save('fuse:best', b);
      } else lines.push(`Best: ${fmt(b[conf.name])}`);
      if (conf.name === 'Hard') Arcade.flag('fuse-field-hard');
    }
    if (mode === 'daily') {
      const d = Arcade.load('fuse:daily', { day: '', best: 0, streak: 0, last: '' });
      const today = dayKey();
      if (d.last !== today) {
        d.streak = d.last === dayShift(today, -1) ? d.streak + 1 : 1;
        d.last = today;
        d.best = t;
      } else d.best = Math.min(d.best || t, t);
      Arcade.save('fuse:daily', d);
      lines.push(`Streak: ${d.streak} day${d.streak === 1 ? '' : 's'} · today's best ${fmt(d.best)}`);
      Arcade.flag('fuse-field-daily');
    }
    if (!usedFlags) { Arcade.flag('fuse-field-barehand'); lines.push('No flags used!'); }
    Arcade.finish(ui, {
      score: s,
      title: won ? 'You beat the bot!' : 'Field cleared!',
      lines,
      button: 'Play again',
      onAction: () => replay(),
    });
  }

  function loseScreen(title, line) {
    state = 'over';
    const s = Math.round((conf.m * 20 + n * 2) * 0.15 * opened / safeTotal);
    Arcade.tone({ freq: 330, to: 160, dur: 0.5, type: 'sawtooth', vol: 0.04 });
    Arcade.finish(ui, {
      score: s,
      title,
      lines: [line || `You cleared ${opened} of ${safeTotal} safe tiles.`],
      button: mode === 'daily' ? 'Try again' : 'Play again',
      onAction: () => replay(),
    });
  }

  function replay() {
    if (mode === 'daily') startDaily();
    else if (mode === 'bot') startBot(bot?.level ?? 0);
    else if (mode === 'online') showMenu();
    else startSolo(conf);
  }

  function startSolo(cfg) {
    conf = cfg;
    if (!cfg.custom) { level = Math.max(0, LEVELS.indexOf(LEVELS.find(l => l.name === cfg.name))); Arcade.save('fuse:level', level); }
    begin('solo', cfg);
  }
  function startDaily() { begin('daily', { ...LEVELS[1], name: 'Daily' }, { seed: dailySeed() }); }
  function startBot(lv) { begin('bot', RACE, { seed: (Math.random() * 4294967296) >>> 0, botLevel: lv }); }

  function pause() {
    if (state !== 'playing' || mode === 'online' || mode === 'bot') return;
    state = 'paused';
    ui.show({ title: 'Paused', html: '<p>The fuse timer is stopped and the field is hidden.</p>', button: 'Resume', onAction: resume });
  }
  function resume() { state = 'playing'; ui.hide(); }

  function updateHud() {
    $('time').textContent = fmt(clock || 0);
    $('mines').textContent = total - flags;
    $('mode').textContent = mode === 'solo' ? conf.name : mode === 'daily' ? 'Daily' : mode === 'bot' ? `vs ${BOTS[bot?.level ?? 0].name}` : 'Online';
  }

  // ---------- Menu ----------

  function showMenu(error = '') {
    leaveNet();
    state = 'menu';
    mode = 'solo';
    const b = bests(), d = Arcade.load('fuse:daily', { last: '', streak: 0, best: 0 });
    const today = dayKey(), doneToday = d.last === today;
    const online = Relay.enabled;
    ui.show({
      title: 'Fuse Field',
      html: `<p>Every tile hides sparks or a fuse bomb. Numbers count the bombs touching a tile. Mark them and clear everything else.</p>
        <ul>
          <li><b>Your first click is always safe</b>, and every board can be cleared with logic alone. No coin flips.</li>
          <li>Click a number once its fuses are flagged to dig around it at once (a <b>chord</b>).</li>
          <li><b>Race:</b> same board, first to clear wins. A bomb just freezes you for ${LOCK_TIME} seconds.</li>
        </ul>
        <div class="menu">
          <div class="row">${LEVELS.map((l, i) => `<button class="btn ${i === level ? '' : 'secondary'}" type="button" data-solo="${i}">${l.name}${b[l.name] !== undefined ? `<small style="display:block;font-weight:500;opacity:.75">${fmt(b[l.name])}</small>` : ''}</button>`).join('')}</div>
          <div class="row">
            <input class="field" id="cw" type="number" min="${LIMITS.minW}" max="${LIMITS.maxW}" value="${custom.w}" aria-label="Columns" title="Columns">
            <input class="field" id="ch" type="number" min="${LIMITS.minH}" max="${LIMITS.maxH}" value="${custom.h}" aria-label="Rows" title="Rows">
            <input class="field" id="cm" type="number" min="${LIMITS.minM}" value="${custom.m}" aria-label="Fuses" title="Fuses">
            <button class="btn secondary" type="button" data-custom>Custom</button>
          </div>
          <button class="btn secondary" type="button" data-daily>Daily board · ${doneToday ? `done ${fmt(d.best)}` : 'new'}${d.streak ? ` · ${d.streak} day streak` : ''}</button>
          <div class="row">${BOTS.map((bt, i) => `<button class="btn secondary" type="button" data-bot="${i}">Race ${bt.name} bot</button>`).join('')}</div>
          ${online ? `<button class="btn secondary" type="button" data-net="quick">Quick race online</button>
          <button class="btn secondary" type="button" data-net="create">Create private room</button>
          <div class="row">
            <input class="field" id="code" maxlength="4" placeholder="CODE" autocomplete="off" aria-label="Room code">
            <button class="btn secondary" type="button" data-net="join">Join</button>
          </div>` : ''}
        </div>
        <p class="error">${esc(error)}</p>
        <div data-waiting></div>`,
      button: null,
      onRender: panel => {
        panel.querySelectorAll('[data-solo]').forEach(el => el.addEventListener('click', () => startSolo(LEVELS[+el.dataset.solo])));
        panel.querySelector('[data-custom]').addEventListener('click', () => {
          const cw = Math.max(LIMITS.minW, Math.min(LIMITS.maxW, Math.round(+panel.querySelector('#cw').value) || 16));
          const chh = Math.max(LIMITS.minH, Math.min(LIMITS.maxH, Math.round(+panel.querySelector('#ch').value) || 16));
          const cm = Math.max(LIMITS.minM, Math.min(Math.floor(cw * chh * LIMITS.maxDensity), Math.round(+panel.querySelector('#cm').value) || 40));
          custom = { w: cw, h: chh, m: cm };
          Arcade.save('fuse:custom', custom);
          startSolo({ name: 'Custom', custom: true, ...custom });
        });
        panel.querySelector('[data-daily]').addEventListener('click', startDaily);
        panel.querySelectorAll('[data-bot]').forEach(el => el.addEventListener('click', () => startBot(+el.dataset.bot)));
        const code = panel.querySelector('#code');
        panel.querySelectorAll('[data-net]').forEach(el => el.addEventListener('click', () => goOnline(el.dataset.net, code.value)));
        code?.addEventListener('keydown', e => { if (e.key === 'Enter') goOnline('join', code.value); });
        Relay.showWaiting(panel.querySelector('[data-waiting]'), room => goOnline('public', room));
      },
    });
  }

  // ---------- Bot rival ----------

  function botStep(dt) {
    bot.wait -= dt;
    if (bot.wait > 0) return;
    bot.wait = bot.every * Arcade.rand(0.6, 1.4);
    let i;
    while ((i = bot.clicks[bot.idx++]) !== undefined && bot.st[i]) { /* already opened by a cascade */ }
    if (i === undefined) return;
    const q = [i];
    bot.st[i] = 1;
    for (let k = 0; k < q.length; k++) {
      rival.filled++;
      if (!num[q[k]]) for (const j of nbs(q[k])) if (!bot.st[j]) { bot.st[j] = 1; q.push(j); }
    }
    if (rival.filled >= safeTotal) loseRace('The bot cleared the field first');
  }

  function loseRace(title) {
    if (state !== 'playing') return;
    loseScreen(title, `You cleared ${opened} of ${safeTotal} safe tiles.`);
  }

  // ---------- Online race ----------
  // The host builds the board and sends it over. Both boards are played locally; progress goes back
  // and forth as events, and the host decides who finished first.

  async function goOnline(how, code) {
    let cancelled = false;
    const cancel = () => { cancelled = true; showMenu(); };
    ui.show({ title: 'Connecting…', html: Relay.CONNECTING, button: 'Cancel', onAction: cancel, onRender: Relay.ticker });
    const handlers = {
      ready: () => {
        if (cancelled || !net) return;
        net.conn.send('hello', { name: Arcade.profile().name });
        if (net.host) newRound(0);
      },
      event: onNet,
      left: opponentLeft,
      closed: () => { if (net) opponentLeft(true); },
    };
    try {
      const res = how === 'quick' ? await Relay.quickMatch('fusefield', handlers, 'Race')
        : how === 'create' ? await Relay.createRoom('fusefield', handlers)
        : how === 'public' ? await Relay.joinPublic(code, handlers)
        : await Relay.joinRoom('fusefield', code, handlers);
      if (cancelled) { res.conn.close(); return; }
      net = { conn: res.conn, host: res.slot === 1, names: [Arcade.profile().name, 'Opponent'], round: -1, want: false, theirWant: false };
      if (net.host) {
        ui.show({
          title: how === 'create' ? 'Waiting for a friend' : 'Looking for an opponent…',
          html: how === 'create'
            ? `<p>Share this code. The race starts as soon as they join.</p><p class="code">${res.code}</p>`
            : '<p>You\'ll be matched with the next player who presses Quick race.</p>',
          button: 'Cancel',
          onAction: cancel,
        });
      } else {
        ui.show({ title: 'Opponent found', html: '<p>Starting…</p>', button: null });
      }
    } catch (e) {
      if (!cancelled) showMenu(e.message);
    }
  }

  function newRound(round) {
    const start = Math.floor(Math.random() * RACE.w * RACE.h);
    const b = generate(RACE.w, RACE.h, RACE.m, start, (Math.random() * 4294967296) >>> 0, Date.now() + 900);
    net.conn.send('start', { round, w: RACE.w, h: RACE.h, s: start, b: Array.from(b.mine).join('') });
    beginRound(round, RACE.w, RACE.h, start, b.mine);
  }

  function beginRound(round, bw, bh, start, mineArr) {
    net.round = round;
    net.want = net.theirWant = false;
    net.decided = false;
    const m = mineArr.reduce((a, v) => a + v, 0);
    const b = { mine: mineArr, num: countsOf(bw, bh, mineArr), mines: m, start };
    begin('online', { name: 'Race', w: bw, h: bh, m }, { board: b });
  }

  // Host only: whoever reports a finished board first wins.
  function decide(winner) {
    if (net.decided) return;
    net.decided = true;
    net.conn.send('result', { w: winner });
    showResult(winner === 0);
  }

  function onNet(name, data) {
    if (!net) return;
    if (name === 'hello') net.names[1] = String(data?.name || 'Opponent').slice(0, 24);
    else if (name === 'start' && !net.host) {
      const bw = data.w | 0, bh = data.h | 0, start = data.s | 0, str = String(data.b || '');
      if (bw >= 6 && bw <= 30 && bh >= 6 && bh <= 30 && str.length === bw * bh && start >= 0 && start < bw * bh) {
        const arr = Uint8Array.from(str, ch => (ch === '1' ? 1 : 0));
        beginRound(data.round | 0, bw, bh, start, arr);
      }
    } else if (name === 'prog' && rival) rival.filled = Math.max(0, Math.min(rival.total, data.n | 0));
    else if (name === 'done' && net.host) decide(1);
    else if (name === 'result' && !net.host) showResult(data.w === 1);
    else if (name === 'rematch') {
      net.theirWant = true;
      if (net.host && net.want) newRound(net.round + 1);
    } else if (name === 'quit') opponentLeft();
  }

  function showResult(won) {
    state = 'over';
    Arcade.countPlay();
    Arcade.flag('online-match');
    Relay.result(won ? 'w' : 'l');
    if (won) Arcade.flag('fuse-field-online-win');
    Arcade.tone(won ? { freq: 660, to: 1320, dur: 0.4, type: 'triangle', vol: 0.06 } : { freq: 330, to: 160, dur: 0.5, type: 'sawtooth', vol: 0.04 });
    ui.show({
      title: won ? 'You win the race!' : `${esc(net.names[1])} wins`,
      html: `<p>${won ? `Cleared in ${fmt(clock)}.` : `You cleared ${opened} of ${rival.total} safe tiles.`}</p>
        <div class="menu"><button class="btn secondary" type="button" data-leave>Leave</button></div>
        <p class="muted-note" data-wait>A rematch starts when you both press it.</p>`,
      button: 'Rematch',
      onAction: () => {
        if (!net) return showMenu();
        net.want = true;
        net.conn.send('rematch');
        document.querySelector('[data-wait]').textContent = 'Waiting for your opponent…';
        if (net.host && net.theirWant) newRound(net.round + 1);
      },
      onRender: panel => panel.querySelector('[data-leave]').addEventListener('click', () => showMenu()),
    });
  }

  // lost: our own connection dropped. Nobody wins that, so it isn't counted.
  function opponentLeft(dropped = false) {
    if (!net) return;
    const name = net.names[1];
    const wasPlaying = state === 'playing' || state === 'waiting';
    leaveNet(false);
    if (dropped) {
      if (wasPlaying) state = 'over';
      ui.show({ title: 'Connection lost', html: '<p>Lost the connection to the game server, so this match doesn\'t count.</p>', button: 'Back to menu', onAction: () => showMenu() });
      return;
    }
    if (wasPlaying) {
      state = 'over';
      Arcade.countPlay();
      Relay.result('w');
      ui.show({ title: `${esc(name)} left`, html: '<p>You win by forfeit.</p>', button: 'Back to menu', onAction: () => showMenu() });
    } else if (state === 'over') {
      const el = document.querySelector('[data-wait]');
      if (el) el.textContent = `${name} left.`;
    } else showMenu(`${name} left.`);
  }

  function leaveNet(tell = true) {
    if (!net) return;
    if (tell) net.conn.send('quit');
    net.conn.close();
    net = null;
  }
  window.addEventListener('pagehide', () => net?.conn.send('quit'));

  // ---------- Input ----------

  const canPlay = () => state === 'playing' && lockT <= 0;

  function primary(i) {
    if (!canPlay() || i < 0) return;
    if (tool === 'flag' && st[i] !== 1) toggleFlag(i);
    else if (st[i] === 1) chord(i);
    else dig(i);
  }
  function secondary(i) {
    if (!canPlay() || i < 0) return;
    if (st[i] === 1) chord(i);
    else toggleFlag(i);
  }

  function cellAt(e) {
    const r = canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W, py = ((e.clientY - r.top) / r.height) * H;
    const c = Math.floor((px - ox) / cs), rr = Math.floor((py - oy) / cs);
    return c >= 0 && c < w && rr >= 0 && rr < h ? rr * w + c : -1;
  }

  let press = null;
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointermove', e => {
    if (!st) return;
    const i = cellAt(e);
    cur = i; curVisible = i >= 0;
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 12) { clearTimeout(press.timer); press = null; }
  });
  canvas.addEventListener('pointerleave', () => { curVisible = false; });
  canvas.addEventListener('pointerdown', e => {
    if (!st || (state !== 'playing')) return;
    const i = cellAt(e);
    cur = i; curVisible = i >= 0;
    if (i < 0) return;
    if (e.pointerType === 'mouse') {
      if (e.button === 0) primary(i);
      else if (e.button === 2) secondary(i);
      else if (e.button === 1) { e.preventDefault(); if (st[i] === 1) chord(i); }
      return;
    }
    press = { x: e.clientX, y: e.clientY, i, long: false, timer: setTimeout(() => {
      if (!press) return;
      press.long = true;
      secondary(press.i);
      if (navigator.vibrate) navigator.vibrate(15);
    }, 380) };
  });
  const release = () => {
    if (!press) return;
    clearTimeout(press.timer);
    if (!press.long) primary(press.i);
    press = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', () => { if (press) clearTimeout(press.timer); press = null; });

  window.addEventListener('keydown', e => {
    if (e.code === 'Escape') {
      if (state === 'playing') pause();
      else if (state === 'paused') resume();
      return;
    }
    if (state !== 'playing' || e.target.tagName === 'INPUT') return;
    const dir = Arcade.DIRS[e.code];
    if (dir) {
      const v = Arcade.VEC[dir];
      if (cur < 0) cur = Math.floor(h / 2) * w + Math.floor(w / 2);
      else cur = ((Math.floor(cur / w) + v.y + h) % h) * w + (cur % w + v.x + w) % w;
      curVisible = true;
      e.preventDefault();
    } else if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); primary(cur); }
    else if (e.code === 'KeyF') secondary(cur);
  });
  $('tool').addEventListener('click', () => {
    tool = tool === 'dig' ? 'flag' : 'dig';
    $('tool').textContent = tool === 'dig' ? 'Tap: dig' : 'Tap: flag';
  });
  $('menu').addEventListener('click', () => { if (state !== 'menu') showMenu(); });
  Arcade.onBlur(pause);

  // ---------- Drawing ----------

  let bg = null;
  function drawBackground() {
    if (!bg) {
      bg = ctx.createRadialGradient(W / 2, H * 0.45, 40, W / 2, H * 0.45, W * 0.75);
      bg.addColorStop(0, '#16283a'); bg.addColorStop(1, '#080d14');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
  }

  function drawRaceBars() {
    const label = mode === 'bot' ? `${BOTS[bot?.level ?? 0].name} bot` : net?.names[1] || 'Opponent';
    const mine_ = opened / Math.max(1, safeTotal), theirs = rival.filled / Math.max(1, rival.total);
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    [['You', mine_, '#4fc3ff', 14], [label, theirs, '#ff7a7a', 33]].forEach(([name, f, col, y]) => {
      ctx.fillStyle = '#8d9bb0';
      ctx.fillText(name, AREA.x, y);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      Gfx.roundRect(ctx, AREA.x + 110, y - 5, AREA.w - 110, 10, 5); ctx.fill();
      if (f > 0.005) {
        ctx.fillStyle = col;
        Gfx.roundRect(ctx, AREA.x + 110, y - 5, Math.max(10, (AREA.w - 110) * f), 10, 5); ctx.fill();
      }
    });
  }

  function drawBoard() {
    const parity = i => ((i % w) + Math.floor(i / w)) & 1;
    ctx.font = `800 ${Math.round(cs * 0.6)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // frame
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    Gfx.roundRect(ctx, ox - 8, oy - 6, cs * w + 16, cs * h + 18, 12); ctx.fill();
    ctx.fillStyle = '#0a121b';
    Gfx.roundRect(ctx, ox - 6, oy - 6, cs * w + 12, cs * h + 12, 10); ctx.fill();
    const over = state === 'dying' || (state === 'over' && lost) || state === 'winning';
    for (let i = 0; i < n; i++) {
      const x = ox + (i % w) * cs, y = oy + Math.floor(i / w) * cs, par = parity(i);
      const s = st[i];
      let p = -1;  // reveal progress, -1 when not animating
      let showOpen = false;
      if (s === 1) {
        p = (tt - revAt[i]) / 0.3;
        showOpen = p >= 0;
      }
      const exposed = !s && over && mine[i] && !flag[i] && tt >= mineAt[i];
      if (s === 3) {
        spr.blast.draw(ctx, x, y);
        spr.bomb.draw(ctx, x, y);
        continue;
      }
      if (exposed) {
        spr.open[par].draw(ctx, x, y);
        spr.bomb.draw(ctx, x, y);
        continue;
      }
      if (showOpen) {
        spr.open[par].draw(ctx, x, y);
        if (num[i]) {
          const k = Math.min(1, Math.max(0, p * 1.3));
          const sc = k < 1 ? ease.outBack(k) : 1;
          ctx.fillStyle = NUM_COLORS[num[i]];
          if (sc !== 1) { ctx.save(); ctx.translate(x + cs / 2, y + cs / 2 + 1); ctx.scale(sc, sc); ctx.fillText(num[i], 0, 0); ctx.restore(); }
          else ctx.fillText(num[i], x + cs / 2, y + cs / 2 + 1);
        }
        if (p < 1) {
          const k = Math.max(0, p);
          ctx.globalAlpha = 1 - k;
          const sc = 1 - 0.45 * k, off = cs * (1 - sc) / 2;
          ctx.save(); ctx.translate(x + off, y + off - k * cs * 0.15); ctx.scale(sc, sc);
          spr.hid[par].draw(ctx, 0, 0);
          ctx.restore();
          ctx.globalAlpha = 1;
        }
        continue;
      }
      // hidden (or waiting for its cascade turn)
      spr.hid[par].draw(ctx, x, y);
      if (i === cur && curVisible && state === 'playing' && !flag[i]) {
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        Gfx.roundRect(ctx, x + 1, y + 1, cs - 2, cs - 2 - cs * 0.07, cs * 0.14); ctx.fill();
      }
      if (flag[i] && tt >= flagAt[i]) {
        const k = Math.min(1, (tt - flagAt[i]) / 0.3), sc = ease.outBack(k);
        ctx.save();
        ctx.translate(x + cs * 0.45, y + cs * 0.82);
        ctx.scale(sc, sc);
        ctx.translate(-cs * 0.45, -cs * 0.82 - (1 - k) * cs * 0.3);
        spr.flag.draw(ctx, 0, 0);
        ctx.restore();
        if (state === 'over' && lost && !mine[i]) {
          ctx.strokeStyle = '#ff3d3d'; ctx.lineWidth = Math.max(2, cs * 0.1); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(x + cs * 0.2, y + cs * 0.2); ctx.lineTo(x + cs * 0.8, y + cs * 0.8); ctx.moveTo(x + cs * 0.8, y + cs * 0.2); ctx.lineTo(x + cs * 0.2, y + cs * 0.8); ctx.stroke();
        }
      }
    }
    if (curVisible && cur >= 0 && state === 'playing') {
      ctx.strokeStyle = 'rgba(255,224,102,0.9)';
      ctx.lineWidth = 2;
      Gfx.roundRect(ctx, ox + (cur % w) * cs + 1.5, oy + Math.floor(cur / w) * cs + 1.5, cs - 3, cs - 3, cs * 0.14);
      ctx.stroke();
    }
  }

  function draw() {
    drawBackground();
    if (!st || state === 'menu') return;
    if (mode === 'bot' || mode === 'online') drawRaceBars();
    if (state === 'paused') return;
    const o = shake.offset(14);
    ctx.save();
    ctx.translate(o.x, o.y);
    drawBoard();
    for (const r of rings) {
      const k = r.t / r.max;
      ctx.strokeStyle = `rgba(${r.color},${1 - k})`;
      ctx.lineWidth = 6 * (1 - k) + 1;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r * ease.outCubic(k), 0, Math.PI * 2); ctx.stroke();
    }
    parts.draw(ctx);
    floats.draw(ctx);
    ctx.restore();
    if (lockT > 0) {
      ctx.fillStyle = 'rgba(255,90,60,0.14)';
      ctx.fillRect(ox, oy, cs * w, cs * h);
      Gfx.text(ctx, `Boom! Frozen ${lockT.toFixed(1)}s`, W / 2, oy + cs * h / 2, { size: 26, color: '#ffb347' });
    }
    if (state === 'waiting') {
      ctx.fillStyle = 'rgba(8,13,20,0.7)';
      ctx.fillRect(ox, oy, cs * w, cs * h);
      Gfx.text(ctx, 'Checking who finished first…', W / 2, oy + cs * h / 2, { size: 22 });
    }
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    tt += dt;
    parts.update(dt); floats.update(dt); shake.update(dt);
    for (let i = rings.length - 1; i >= 0; i--) { rings[i].t += dt; if (rings[i].t >= rings[i].max) rings.splice(i, 1); }
    if (state === 'playing' || state === 'waiting') {
      if (started && state === 'playing') clock += dt;
      if (lockT > 0) lockT = Math.max(0, lockT - dt);
      if (bot && state === 'playing') botStep(dt);
      if (state === 'playing') updateHud();
    } else if (state === 'dying') {
      endT += dt;
      // Unflagged mines pop as their turn comes up.
      for (let i = 0; i < n; i++) {
        if (mine[i] && !st[i] && !flag[i] && mineAt[i] > 0 && tt >= mineAt[i] && tt - dt < mineAt[i]) {
          boom(i, false);
          shake.add(0.12);
        }
      }
      if (endT >= 0) { updateHud(); loseScreen(mode === 'daily' ? 'Boom! Try the daily again' : 'Boom!'); }
    } else if (state === 'winning') {
      endT += dt;
      if (endT > 1.6) finished();
    }
    draw();
    requestAnimationFrame(frame);
  }

  showMenu();
  const invite = Relay.takeInvite();
  if (invite) goOnline('public', invite);
  requestAnimationFrame(frame);

  // The screen as text, for screen readers and AI agents (see Arcade.describe).
  Arcade.describe?.(canvas, [W, H], at => {
    if (!st || state === 'menu') return ['No game started yet.'];
    const over = state === 'dying' || (state === 'over' && lost) || state === 'winning';
    const show = i => (st[i] === 1 ? (num[i] ? String(num[i]) : '.') : st[i] === 3 || (over && mine[i] && !flag[i]) ? '*' : flag[i] ? 'F' : '#');
    const race = mode === 'bot' || mode === 'online';
    const part = f => `${Math.round(f * 100)}%`;
    return {
      lines: [
        `${state === 'playing' ? 'In play' : over ? (state === 'winning' ? 'Cleared!' : 'You hit a mine') : 'Not in play'}. Board ${w} wide and ${h} high, ${total} mines, ${flags} flags placed, ${opened} of ${n - total} safe squares open.`,
        lockT > 0 && `You hit a mine: locked for ${Math.ceil(lockT)} s.`,
        race && `Race: you ${part(opened / Math.max(1, safeTotal))}, rival ${part(rival.filled / Math.max(1, rival.total))}.`,
        '# = closed, F = flag, . = open with no mines next to it, 1-8 = mines touching that square, * = mine:',
        ...Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_, c) => show(r * w + c)).join(' ')),
        at.grid(ox, oy, cs, cs),
        `Click a closed square to ${tool}, right-click to flag. Clicking a number with all its flags placed opens the squares around it. Keys: arrows move the marker (${cur >= 0 ? `now at column ${cur % w + 1}, row ${Math.floor(cur / w) + 1}` : 'starts in the middle'}), Space digs, F flags.`,
      ],
      // Bigger boards would mean hundreds of buttons; those are played by position or with the keys.
      buttons: canPlay() && n <= 100 ? Array.from(st, (v, i) => i).filter(i => !st[i])
        .map(i => ({ label: `${flag[i] ? 'Flagged' : 'Closed'} square column ${i % w + 1} row ${Math.floor(i / w) + 1}`, x: ox + (i % w) * cs, y: oy + Math.floor(i / w) * cs, w: cs, h: cs })) : [],
    };
  });
})();
