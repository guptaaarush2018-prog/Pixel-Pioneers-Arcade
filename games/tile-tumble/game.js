/* Tile Tumble: a sliding merge puzzle. Slide every glowing gem at once; two of the same fuse into
   the next one up and evolve (spark, ember, flame ... cosmos). Power tiles drop in now and then:
   a bomb that blasts its neighbours, a prism wildcard that fuses with anything, and a frost
   crystal that freezes new spawns for a few moves. Big fuses earn undo charges.
   Modes: Classic (endless), Blitz (3 minutes) and Daily (same deal for everyone today).
   Online duel (versus.js): same seed, 3-minute Blitz on a 5x5 board, higher score wins. */
(() => {
  const ID = 'tile-tumble';
  const W = 960, H = 540, TAU = Math.PI * 2;
  const BX = 40, BY = 50, BS = 450, PAD = 14;
  const MOVE_DUR = 0.11, BLITZ_TIME = 180, MAX_LV = 15, MAX_UNDO = 3;
  const canvas = document.getElementById('game');
  const ctx = Arcade.setupCanvas(canvas, W, H);
  const overlayEl = document.getElementById('overlay');
  const ui = Arcade.overlay(overlayEl);
  const $ = id => document.getElementById(id);
  const R = Gfx.rand;
  const fx = Gfx.particles(500), floats = Gfx.floaters(), shake = Gfx.shaker();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const outCubic = t => 1 - Math.pow(1 - t, 3);

  const NAMES = ['', 'Spark', 'Ember', 'Flame', 'Wisp', 'Bubble', 'Wave', 'Frost', 'Jade', 'Amethyst', 'Sun', 'Nova', 'Pulsar', 'Quasar', 'Galaxy', 'Cosmos'];
  const HUES = [0, 48, 24, 6, 330, 285, 255, 215, 175, 150, 42, 20, 305, 195, 265, 340];
  const light = lv => `hsl(${HUES[lv]},100%,76%)`;
  const mid = lv => `hsl(${HUES[lv]},95%,56%)`;
  const dark = lv => `hsl(${HUES[lv]},85%,34%)`;
  const valueOf = lv => 2 ** lv;

  const LINES = {};
  let N = 4, cell = 100, gap = 12;
  let grid = [], ghosts = [], undoStack = [];
  let state = 'menu', mode = 'classic', score = 0, biggest = 0, moves = 0, frozen = 0, undos = 1;
  let moveT = 1, time = 0, left = BLITZ_TIME, stuck = false, rs = 1, idN = 0, seedLabel = '';
  let sprites = [], glows = [], pwr = {};
  let prefs = Arcade.load('tt-prefs', { mode: 'classic', size: 4 });

  // ---------- Seeded random (so the daily and duel deals match) ----------

  function rnd() {
    rs = (rs + 0x6d2b79f5) >>> 0;
    let t = rs;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function dailySeed(size) {
    const d = new Date();
    const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}-${size}`;
    let h = 2166136261;
    for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return { seed: h >>> 0, label: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` };
  }

  // ---------- Board setup ----------

  function setupGeometry() {
    gap = N === 4 ? 12 : N === 5 ? 10 : 8;
    cell = (BS - PAD * 2 - gap * (N - 1)) / N;
    for (const dir of ['left', 'right', 'up', 'down']) {
      LINES[dir] = [];
      for (let a = 0; a < N; a++) {
        const l = [];
        for (let b = 0; b < N; b++) {
          let r, c;
          if (dir === 'left') { r = a; c = b; } else if (dir === 'right') { r = a; c = N - 1 - b; }
          else if (dir === 'up') { r = b; c = a; } else { r = N - 1 - b; c = a; }
          l.push(r * N + c);
        }
        LINES[dir].push(l);
      }
    }
    buildSprites();
  }

  const mk = (kind, lv, r, c) => ({ id: ++idN, kind, lv, r, c, fr: r, fc: c, tr: r, tc: c, delay: 0, age: 1, pop: 'spawn', locked: false, isNew: false });

  // ---------- Sprites: every level is a different shape and colour, painted once ----------

  function shapePath(g, cx, cy, r, lv) {
    g.beginPath();
    if (lv === 1) g.arc(cx, cy, r * 0.9, 0, TAU);
    else if (lv === 2) Gfx.roundRect(g, cx - r * 0.78, cy - r * 0.78, r * 1.56, r * 1.56, r * 0.4);
    else if (lv <= 5) {
      const n = lv + 2, rot = -Math.PI / 2;
      for (let i = 0; i < n; i++) { const a = rot + i / n * TAU; g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
      g.closePath();
    } else {
      const pts = Math.min(12, lv + 1), inner = lv > 10 ? 0.74 : 0.8;
      for (let i = 0; i < pts * 2; i++) {
        const a = -Math.PI / 2 + i / (pts * 2) * TAU, rr = i % 2 ? r * inner : r;
        g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.closePath();
    }
  }

  function buildSprites() {
    const m = cell * 0.3, size = cell + m * 2, c = size / 2, r = cell * 0.46;
    sprites = [null]; glows = [null];
    for (let lv = 1; lv <= MAX_LV; lv++) {
      sprites.push(Gfx.sprite(size, size, c, c, g => {
        shapePath(g, c, c, r + 2, lv);
        g.shadowColor = mid(lv); g.shadowBlur = cell * 0.22; g.fillStyle = mid(lv); g.fill();
        g.shadowBlur = 0;
        const gr = g.createRadialGradient(c - r * 0.35, c - r * 0.4, r * 0.1, c, c, r * 1.1);
        gr.addColorStop(0, light(lv)); gr.addColorStop(0.55, mid(lv)); gr.addColorStop(1, dark(lv));
        shapePath(g, c, c, r, lv);
        g.fillStyle = gr; g.fill();
        g.lineJoin = 'round'; g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.45)'; g.stroke();
        // facets
        g.save(); shapePath(g, c, c, r, lv); g.clip();
        g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1.5;
        shapePath(g, c, c, r * 0.62, lv); g.stroke();
        g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(c - r, c + r * 0.15, r * 2, r);
        g.restore();
        g.fillStyle = 'rgba(255,255,255,0.32)';
        g.beginPath(); g.ellipse(c - r * 0.3, c - r * 0.5, r * 0.3, r * 0.14, -0.6, 0, TAU); g.fill();
        const v = String(valueOf(lv)), fs = cell * (v.length <= 3 ? 0.34 : v.length === 4 ? 0.28 : 0.23);
        Gfx.text(g, v, c, c + cell * 0.02, { size: fs, color: '#fff', stroke: 'rgba(20,10,50,0.75)', width: 4 });
      }));
      glows.push(Gfx.sprite(size, size, c, c, g => {
        const gr = g.createRadialGradient(c, c, r * 0.3, c, c, c);
        gr.addColorStop(0, `hsla(${HUES[lv]},100%,70%,0.55)`); gr.addColorStop(1, `hsla(${HUES[lv]},100%,60%,0)`);
        g.fillStyle = gr; g.fillRect(0, 0, size, size);
      }));
    }
    const mkp = (draw) => Gfx.sprite(size, size, c, c, g => draw(g));
    pwr.bomb = mkp(g => {
      g.shadowColor = '#ff5a3c'; g.shadowBlur = cell * 0.22;
      const gr = g.createRadialGradient(c - r * 0.3, c - r * 0.3, r * 0.1, c, c + r * 0.05, r);
      gr.addColorStop(0, '#6a708f'); gr.addColorStop(0.6, '#2a2e48'); gr.addColorStop(1, '#10122a');
      g.fillStyle = gr; g.beginPath(); g.arc(c, c + r * 0.08, r * 0.82, 0, TAU); g.fill();
      g.shadowBlur = 0;
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2.5; g.stroke();
      g.strokeStyle = '#c8a46a'; g.lineWidth = 3; g.lineCap = 'round';
      g.beginPath(); g.moveTo(c + r * 0.3, c - r * 0.6); g.quadraticCurveTo(c + r * 0.5, c - r * 0.95, c + r * 0.8, c - r * 0.85); g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.3)'; g.beginPath(); g.ellipse(c - r * 0.3, c - r * 0.3, r * 0.22, r * 0.12, -0.6, 0, TAU); g.fill();
      Gfx.text(g, '!', c, c + r * 0.12, { size: cell * 0.42, color: '#ff7a4d', stroke: 'rgba(0,0,0,0.6)' });
    });
    pwr.freeze = mkp(g => {
      g.shadowColor = '#8fe8ff'; g.shadowBlur = cell * 0.22;
      shapePath(g, c, c, r, 4); // hexagon-ish
      g.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; g[i ? 'lineTo' : 'moveTo'](c + Math.cos(a) * r, c + Math.sin(a) * r); } g.closePath();
      const gr = g.createRadialGradient(c - r * 0.3, c - r * 0.4, r * 0.1, c, c, r);
      gr.addColorStop(0, '#f2fdff'); gr.addColorStop(0.6, '#8fe0ff'); gr.addColorStop(1, '#2a8bc4');
      g.fillStyle = gr; g.fill(); g.shadowBlur = 0;
      g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 3; g.lineJoin = 'round'; g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = 3; g.lineCap = 'round';
      for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI; g.beginPath(); g.moveTo(c + Math.cos(a) * r * 0.68, c + Math.sin(a) * r * 0.68); g.lineTo(c - Math.cos(a) * r * 0.68, c - Math.sin(a) * r * 0.68); g.stroke(); }
    });
    pwr.glowBomb = glowSprite(size, c, r, '255,90,60');
    pwr.glowFreeze = glowSprite(size, c, r, '140,230,255');
    pwr.glowWild = glowSprite(size, c, r, '255,255,255');
  }
  function glowSprite(size, c, r, rgb) {
    return Gfx.sprite(size, size, c, c, g => {
      const gr = g.createRadialGradient(c, c, r * 0.3, c, c, c);
      gr.addColorStop(0, `rgba(${rgb},0.55)`); gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, size, size);
    });
  }

  // ---------- Game rules ----------

  function mergeKind(a, b) {
    const an = a.kind === 'n', bn = b.kind === 'n';
    if (an && bn) return a.lv === b.lv && a.lv < MAX_LV ? 'merge' : null;
    if (an === bn) return null; // two power tiles never combine
    const num = an ? a : b, p = an ? b : a;
    if (p.kind === 'wild') return num.lv < MAX_LV ? 'wild' : null;
    return p.kind; // 'bomb' | 'freeze'
  }

  function settle() {
    moveT = 1; ghosts.length = 0;
    for (const t of grid) if (t) { t.fr = t.r; t.fc = t.c; t.delay = 0; t.age = 1; t.isNew = false; }
  }

  const snap = () => ({ cells: grid.map(t => t ? { k: t.kind, lv: t.lv } : null), score, rs, frozen, moves, biggest });
  function restore(s) {
    grid = s.cells.map((o, i) => o ? mk(o.k, o.lv, Math.floor(i / N), i % N) : null);
    score = s.score; rs = s.rs; frozen = s.frozen; moves = s.moves; biggest = s.biggest;
    settle();
  }

  function canMove() {
    for (let i = 0; i < N * N; i++) {
      const t = grid[i];
      if (!t) return true;
      const c = i % N;
      if (c < N - 1 && grid[i + 1] && mergeKind(t, grid[i + 1])) return true;
      if (i + N < N * N && grid[i + N] && mergeKind(t, grid[i + N])) return true;
    }
    return false;
  }

  const cx = c => BX + PAD + c * (cell + gap) + cell / 2;
  const cy = r => BY + PAD + r * (cell + gap) + cell / 2;

  function tryMove(dir) {
    if (state !== 'play') return false;
    settle();
    const saved = snap();
    const next = new Array(N * N).fill(null);
    const ghostList = [], bombs = [], made = [];
    let moved = false, freezeHits = 0;
    const toRC = i => [Math.floor(i / N), i % N];

    for (const line of LINES[dir]) {
      const out = [];
      for (const idx of line) {
        const t = grid[idx];
        if (!t) continue;
        const a = out[out.length - 1];
        const kind = a && !a.locked ? mergeKind(a, t) : null;
        if (!kind) { out.push(t); continue; }
        if (kind === 'merge' || kind === 'wild') {
          const slot = out.length - 1, [sr, sc] = toRC(line[slot]);
          const num = a.kind === 'n' ? a : t;
          const nt = mk('n', num.lv + 1, sr, sc);
          nt.locked = true; nt.isNew = true; nt.pop = 'merge';
          out[slot] = nt;
          ghostList.push({ t: a, tr: sr, tc: sc }, { t, tr: sr, tc: sc });
          made.push({ nt, wild: kind === 'wild' });
        } else if (kind === 'bomb') {
          out.pop();
          const [sr, sc] = toRC(line[out.length]);
          ghostList.push({ t: a, tr: sr, tc: sc }, { t, tr: sr, tc: sc });
          bombs.push([sr, sc]);
        } else { // freeze: the crystal melts into the gem
          const slot = out.length - 1, [sr, sc] = toRC(line[slot]);
          if (a.kind === 'freeze') { out[slot] = t; ghostList.push({ t: a, tr: sr, tc: sc }); }
          else ghostList.push({ t, tr: sr, tc: sc });
          freezeHits++;
        }
      }
      out.forEach((t, k) => {
        const [r, c] = toRC(line[k]);
        next[line[k]] = t; t.tr = r; t.tc = c;
        if (t.r !== r || t.c !== c) moved = true;
      });
    }
    if (!moved && !ghostList.length) return false;

    undoStack.push(saved);
    if (undoStack.length > 8) undoStack.shift();
    for (const g of ghostList) { g.fr = g.t.r; g.fc = g.t.c; }
    for (const t of next) if (t) { t.fr = t.r; t.fc = t.c; t.r = t.tr; t.c = t.tc; t.locked = false; }
    grid = next;
    ghosts = ghostList;
    moveT = 0;
    moves++;
    time = time || 0;

    // Score the fuses.
    let sum = 0, top = 0;
    for (const m of made) {
      const lv = m.nt.lv, pts = valueOf(lv);
      sum += pts; top = Math.max(top, lv);
      if (lv > biggest) biggest = lv;
      if (lv >= 7 && undos < MAX_UNDO) { undos++; floats.add('+1 undo', cx(m.nt.c), cy(m.nt.r) - cell * 0.5, { color: '#9fe8ff', size: 16 }); }
      if (mode === 'blitz' && lv >= 6) left = Math.min(BLITZ_TIME + 30, left + 2);
      const col = light(lv);
      floats.add(`+${pts}`, cx(m.nt.c), cy(m.nt.r) - cell * 0.35, { color: '#fff', size: 12 + Math.min(12, lv * 1.2) });
      burst(cx(m.nt.c), cy(m.nt.r), col, 8 + lv * 2, 100 + lv * 22);
      if (lv >= 6) ring(cx(m.nt.c), cy(m.nt.r), col);
      if (m.wild) burst(cx(m.nt.c), cy(m.nt.r), '#fff', 12, 160);
    }
    const mult = 1 + 0.5 * Math.max(0, made.length - 1);
    let gain = Math.round(sum * mult);
    if (made.length >= 2) {
      floats.add(`COMBO x${made.length}`, BX + BS / 2, BY + 24, { color: '#ffd23f', size: 24, life: 1.2 });
      shake.add(0.12 * made.length);
    }
    if (made.length >= 4) Arcade.flag('tile-tumble-combo');
    if (top) shake.add(0.03 + top * 0.012);

    if (freezeHits) {
      frozen += 3 * freezeHits;
      floats.add(`Frozen for ${frozen} moves`, BX + BS / 2, BY + BS / 2, { color: '#8fe8ff', size: 22, life: 1.3 });
      Arcade.tone({ freq: 1200, to: 700, dur: 0.3, type: 'sine', vol: 0.05 });
    }

    // Bombs blast the 3x3 around where they landed.
    for (const [br, bc] of bombs) {
      let count = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const r = br + dr, c = bc + dc;
        if (r < 0 || c < 0 || r >= N || c >= N) continue;
        const t = grid[r * N + c];
        if (!t) continue;
        grid[r * N + c] = null;
        count++;
        if (t.kind === 'n') gain += valueOf(t.lv) >> 1;
        if (!t.isNew) ghosts.push({ t, fr: t.fr, fc: t.fc, tr: t.r, tc: t.c });
        burst(cx(c), cy(r), t.kind === 'n' ? light(t.lv) : '#ffb36b', 8, 200);
      }
      burst(cx(bc), cy(br), '#ff7a4d', 30, 380);
      ring(cx(bc), cy(br), '#ff9a6b');
      shake.add(0.7);
      floats.add(count ? `BOOM x${count}` : 'BOOM', cx(bc), cy(br) - cell * 0.4, { color: '#ff9a6b', size: 22, life: 1.2 });
      if (count >= 4) Arcade.flag('tile-tumble-blast');
      Arcade.tone({ freq: 140, to: 40, dur: 0.4, type: 'sawtooth', vol: 0.07 });
    }

    score += gain;
    if (made.length) {
      Arcade.tone({ freq: 320 + top * 55, to: 520 + top * 80, dur: 0.14, type: 'triangle', vol: 0.05 });
      if (top >= 10) Arcade.flag('tile-tumble-sun');
      if (top >= 11) Arcade.flag('tile-tumble-nova');
    } else if (!bombs.length) Arcade.tone({ freq: 180, dur: 0.04, type: 'sine', vol: 0.02 });

    // Spawn a new gem unless frozen.
    if (frozen > 0) frozen--;
    else spawn();
    stuck = false;
    updateHud();
    if (!canMove()) {
      if (undos > 0 && undoStack.length) { stuck = true; floats.add('No moves! Press U to undo', BX + BS / 2, BY + BS / 2, { color: '#ff8a80', size: 22, life: 2 }); }
      else setTimeout(() => gameOver('No moves left!'), 500);
    }
    return true;
  }

  function spawn() {
    const roll = rnd(), kindRoll = rnd(), pos = rnd();
    const empties = [];
    for (let i = 0; i < N * N; i++) if (!grid[i]) empties.push(i);
    if (!empties.length) return;
    const i = empties[Math.floor(pos * empties.length)];
    const r = Math.floor(i / N), c = i % N;
    const powers = grid.filter(t => t && t.kind !== 'n').length;
    let t;
    if (moves > 6 && powers < 2 && roll < 0.07) t = mk(kindRoll < 0.4 ? 'bomb' : kindRoll < 0.75 ? 'wild' : 'freeze', 0, r, c);
    else t = mk('n', kindRoll < 0.88 ? 1 : 2, r, c);
    t.delay = MOVE_DUR; t.age = 0; t.pop = 'spawn';
    grid[i] = t;
  }

  function undo() {
    if (state !== 'play' || !undos || !undoStack.length) return;
    undos--;
    restore(undoStack.pop());
    stuck = false;
    burst(BX + BS / 2, BY + BS / 2, '#9fe8ff', 24, 260);
    Arcade.tone({ freq: 500, to: 250, dur: 0.18, type: 'triangle', vol: 0.05 });
    updateHud();
  }

  function burst(x, y, color, n, sp) {
    fx.burst(n, () => { const a = R(0, TAU), v = R(sp * 0.3, sp); return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: R(0.35, 0.8), size: R(2, 4.5), color, drag: 3, shape: R() < 0.5 ? 'circle' : 'spark' }; });
  }
  function ring(x, y, color) {
    fx.burst(18, i => { const a = i / 18 * TAU, v = cell * 2.2; return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.4, size: 3, color, drag: 4, shape: 'spark' }; });
  }

  // ---------- Flow ----------

  function start() {
    const duel = typeof Versus !== 'undefined' && Versus.active();
    mode = duel ? 'blitz' : prefs.mode;
    N = duel ? 5 : prefs.size;
    setupGeometry();
    if (mode === 'daily') { const d = dailySeed(N); rs = d.seed; seedLabel = d.label; }
    else { rs = Math.floor(Math.random() * 2 ** 31) >>> 0; seedLabel = ''; }
    grid = new Array(N * N).fill(null); ghosts = []; undoStack = []; fx.clear();
    score = 0; biggest = 0; moves = 0; frozen = 0; undos = 1; left = BLITZ_TIME; time = 0; stuck = false; moveT = 1;
    state = 'play';
    spawn(); spawn();
    for (const t of grid) if (t) { t.delay = 0; t.age = 0; }
    ui.hide();
    updateHud();
  }

  function gameOver(title) {
    if (state !== 'play') return;
    state = 'over';
    shake.add(0.5);
    Arcade.tone({ freq: 300, to: 90, dur: 0.6, type: 'sawtooth', vol: 0.05 });
    Arcade.finish(ui, {
      score,
      title: title || (mode === 'blitz' ? 'Time\'s up!' : 'No moves left!'),
      lines: [`Top tile: ${biggest ? NAMES[biggest] : 'none'} (${biggest ? valueOf(biggest) : 0})`, `${moves} moves · ${N}x${N} ${mode}${seedLabel ? ' ' + seedLabel : ''}`],
      html: '<div class="menu" style="margin-top:8px"><button class="btn secondary" type="button" data-menu>Change mode</button></div>',
      button: 'Play again',
      onAction: start,
    });
  }

  function updateHud() {
    $('score').textContent = score.toLocaleString();
    $('biggest').textContent = biggest ? NAMES[biggest] : '-';
    $('best').textContent = Arcade.getBest(ID).toLocaleString();
  }

  function update(dt) {
    time += dt;
    if (moveT < 1) {
      moveT = Math.min(1, moveT + dt / MOVE_DUR);
      if (moveT >= 1) ghosts.length = 0;
    }
    for (const t of grid) if (t) { if (t.delay > 0) t.delay -= dt; else if (t.age < 1) t.age += dt / 0.2; }
    if (mode === 'blitz') {
      left -= dt;
      if (left <= 0) { left = 0; gameOver('Time\'s up!'); }
    }
  }

  // ---------- Input ----------

  const KEYDIR = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down' };
  const live = () => state === 'play' && (overlayEl.hidden || (typeof Versus !== 'undefined' && Versus.active()));
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (KEYDIR[e.code]) { if (state === 'play') e.preventDefault(); if (live()) tryMove(KEYDIR[e.code]); return; }
    if (state !== 'play') return;
    if (e.code === 'KeyU' || e.code === 'KeyZ') undo();
    if (e.code === 'KeyP' || e.code === 'Escape') pause();
  });
  Arcade.onSwipe(canvas, dir => { if (live()) tryMove(dir); });
  const UNDO_BTN = { x: 560, y: 268, w: 150, h: 44 };
  canvas.addEventListener('pointerdown', e => {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) * W / r.width, y = (e.clientY - r.top) * H / r.height;
    if (live() && x >= UNDO_BTN.x && x <= UNDO_BTN.x + UNDO_BTN.w && y >= UNDO_BTN.y && y <= UNDO_BTN.y + UNDO_BTN.h) undo();
  });
  overlayEl.addEventListener('click', e => { if (e.target.closest('[data-menu]')) location.reload(); });
  function pause() {
    if (state !== 'play' || (typeof Versus !== 'undefined' && Versus.active())) return;
    state = 'paused';
    ui.show({
      title: 'Paused',
      html: `<p>${score.toLocaleString()} points</p><div class="menu" style="margin-top:8px"><button class="btn secondary" type="button" data-menu>Change mode</button></div>`,
      button: 'Resume', onAction: () => { state = 'play'; ui.hide(); },
    });
  }
  Arcade.onBlur(pause);

  // ---------- Drawing ----------

  const backdrop = Gfx.sprite(W, H, 0, 0, g => {
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#080d28'); bg.addColorStop(1, '#2a1250');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const r = Gfx.rng(11);
    for (let i = 0; i < 160; i++) { g.globalAlpha = 0.25 + r() * 0.6; g.fillStyle = '#fff'; g.fillRect(r() * W, r() * H, r() < 0.9 ? 1 : 2, 1.5); }
    g.globalAlpha = 1;
    for (const [x, y, rad, c] of [[150, 100, 260, 'rgba(120,90,255,0.16)'], [820, 470, 280, 'rgba(255,90,170,0.12)']]) {
      const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  });

  function drawBoard() {
    const gr = ctx.createLinearGradient(BX, BY, BX, BY + BS);
    gr.addColorStop(0, '#1a2050'); gr.addColorStop(1, '#0f1236');
    ctx.save();
    ctx.shadowColor = 'rgba(110,130,255,0.55)'; ctx.shadowBlur = 24;
    ctx.fillStyle = gr; Gfx.roundRect(ctx, BX, BY, BS, BS, 20); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(150,170,255,0.45)'; ctx.lineWidth = 3; Gfx.roundRect(ctx, BX, BY, BS, BS, 20); ctx.stroke();
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const x = cx(c) - cell / 2, y = cy(r) - cell / 2;
      ctx.fillStyle = 'rgba(5,8,30,0.7)'; Gfx.roundRect(ctx, x, y, cell, cell, cell * 0.2); ctx.fill();
      ctx.strokeStyle = 'rgba(120,140,255,0.2)'; ctx.lineWidth = 1.5; ctx.stroke();
    }
  }

  function drawTile(t, x, y, scale, alpha) {
    if (scale <= 0.01 || alpha <= 0) return;
    ctx.globalAlpha = alpha;
    const pulse = 0.55 + Math.sin(time * 3 + t.id) * 0.25;
    if (t.kind === 'n') {
      if (t.lv >= 4) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha * pulse * clamp(t.lv / 8, 0.3, 1); glows[t.lv].draw(ctx, x, y, scale * 1.15); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha; }
      const rot = t.lv >= 6 ? Math.sin(time * 1.2 + t.id) * 0.08 : 0;
      sprites[t.lv].draw(ctx, x, y, scale, rot);
      if (t.lv >= 8) { // orbiting ring on the late tiles
        ctx.strokeStyle = `hsla(${HUES[t.lv]},100%,85%,0.6)`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(x, y, cell * 0.5 * scale, cell * 0.16 * scale, time * 0.8 + t.id, 0, TAU); ctx.stroke();
      }
    } else if (t.kind === 'bomb') {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha * pulse; pwr.glowBomb.draw(ctx, x, y, scale * 1.1);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha;
      pwr.bomb.draw(ctx, x, y, scale);
      const sp = (Math.sin(time * 20) + 1) * 0.5;
      ctx.fillStyle = sp > 0.5 ? '#ffe07a' : '#ff8a3c';
      ctx.beginPath(); ctx.arc(x + cell * 0.36 * scale, y - cell * 0.39 * scale, 3 + sp * 3, 0, TAU); ctx.fill();
    } else if (t.kind === 'freeze') {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha * pulse; pwr.glowFreeze.draw(ctx, x, y, scale * 1.1);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha;
      pwr.freeze.draw(ctx, x, y, scale);
    } else { // wild prism: colours cycle
      const rr = cell * 0.46 * scale, h = (time * 90) % 360;
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha * pulse; pwr.glowWild.draw(ctx, x, y, scale * 1.1);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha;
      const g = ctx.createLinearGradient(x - rr, y - rr, x + rr, y + rr);
      g.addColorStop(0, `hsl(${h},95%,65%)`); g.addColorStop(0.5, `hsl(${(h + 120) % 360},95%,65%)`); g.addColorStop(1, `hsl(${(h + 240) % 360},95%,60%)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(x, y - rr); ctx.lineTo(x + rr * 0.9, y); ctx.lineTo(x, y + rr); ctx.lineTo(x - rr * 0.9, y); ctx.closePath(); ctx.fill();
      ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.moveTo(x, y - rr * 0.4); ctx.lineTo(x + rr * 0.12, y - rr * 0.12); ctx.lineTo(x + rr * 0.4, y); ctx.lineTo(x + rr * 0.12, y + rr * 0.12); ctx.lineTo(x, y + rr * 0.4); ctx.lineTo(x - rr * 0.12, y + rr * 0.12); ctx.lineTo(x - rr * 0.4, y); ctx.lineTo(x - rr * 0.12, y - rr * 0.12); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawTiles() {
    const e = outCubic(moveT);
    for (const g of ghosts) {
      const fade = moveT > 0.7 ? 1 - (moveT - 0.7) / 0.3 : 1;
      drawTile(g.t, lerp(cx(g.fc), cx(g.tc), e), lerp(cy(g.fr), cy(g.tr), e), 0.75 + 0.25 * fade, fade);
    }
    for (const t of grid) {
      if (!t || t.delay > 0) continue;
      const k = clamp(t.age, 0, 1);
      let s = 1;
      if (t.age < 1) s = t.pop === 'merge' ? 1 + 0.3 * Math.sin(k * Math.PI) * (1 - k * 0.3) : Gfx.ease.outBack(k);
      drawTile(t, lerp(cx(t.fc), cx(t.c), e), lerp(cy(t.fr), cy(t.r), e), s, 1);
    }
  }

  function drawPanel() {
    const PX = 540;
    Gfx.card(ctx, PX, 50, 390, 130);
    Gfx.text(ctx, mode === 'daily' ? `Daily ${seedLabel}` : mode === 'blitz' ? 'Blitz' : 'Classic', PX + 20, 72, { size: 15, color: '#9fb4ff', stroke: null, align: 'left' });
    Gfx.text(ctx, state === 'menu' ? '0' : score.toLocaleString(), PX + 20, 112, { size: 44, align: 'left' });
    Gfx.text(ctx, `${N}x${N} · ${moves} moves`, PX + 20, 152, { size: 14, color: '#9aa3b5', stroke: null, align: 'left' });
    if (mode === 'blitz' && state !== 'menu') {
      const t = Math.ceil(left), warn = left < 20;
      Gfx.text(ctx, `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, PX + 370, 100, { size: 40, align: 'right', color: warn ? (Math.sin(time * 12) > 0 ? '#ff6b6b' : '#fff') : '#fff' });
      Gfx.bar(ctx, PX + 250, 130, 120, 10, clamp(left / BLITZ_TIME, 0, 1), warn ? '#ff6b6b' : '#4fc3f7');
    } else if (frozen > 0) {
      Gfx.text(ctx, `Frozen ${frozen}`, PX + 370, 100, { size: 28, align: 'right', color: '#8fe8ff' });
    }
    // Undo button
    const b = UNDO_BTN, ok = undos > 0 && undoStack.length > 0 && state === 'play';
    ctx.fillStyle = ok ? 'rgba(60,140,200,0.55)' : 'rgba(40,50,80,0.6)';
    Gfx.roundRect(ctx, b.x, b.y, b.w, b.h, 12); ctx.fill();
    ctx.strokeStyle = ok ? '#9fe8ff' : 'rgba(255,255,255,0.15)'; ctx.lineWidth = 2; ctx.stroke();
    Gfx.text(ctx, `Undo (U)  x${undos}`, b.x + b.w / 2, b.y + b.h / 2, { size: 16, stroke: null, color: ok ? '#fff' : '#7c869c' });
    Gfx.text(ctx, 'Fuse a 128 or bigger to earn a charge', b.x + b.w + 12, b.y + b.h / 2, { size: 12, color: '#8d94a1', stroke: null, align: 'left' });
    // Power legend
    Gfx.card(ctx, PX, 330, 390, 120);
    const items = [['bomb', 'Bomb', 'Hit any gem: blasts the 3x3 around it'], ['wild', 'Prism', 'Fuses with any gem and evolves it'], ['freeze', 'Frost', 'Melts into a gem: 3 moves with no spawns']];
    items.forEach(([k, name, desc], i) => {
      const y = 355 + i * 34;
      drawTile({ kind: k, id: i, lv: 0 }, PX + 28, y, 0.36, 1);
      Gfx.text(ctx, name, PX + 58, y, { size: 14, align: 'left', stroke: null, color: '#fff' });
      Gfx.text(ctx, desc, PX + 118, y, { size: 12, align: 'left', stroke: null, color: '#aab4cc' });
    });
    // Evolution ladder
    Gfx.card(ctx, PX, 462, 390, 52);
    for (let lv = 1; lv <= MAX_LV; lv++) {
      const x = PX + 20 + (lv - 1) * 25.5, seen = state !== 'menu' && lv <= biggest;
      ctx.globalAlpha = seen ? 1 : 0.28;
      if (sprites[lv]) sprites[lv].draw(ctx, x, 488, 18 / cell * 1.4);
      ctx.globalAlpha = 1;
    }
  }

  function draw() {
    const off = shake.offset(7);
    ctx.save();
    ctx.translate(off.x, off.y);
    backdrop.draw(ctx, 0, 0);
    if (sprites.length) { drawBoard(); drawTiles(); fx.draw(ctx); }
    drawPanel();
    floats.draw(ctx);
    if (stuck && state === 'play') Gfx.text(ctx, 'No moves - undo!', BX + BS / 2, BY + BS + 18, { size: 18, color: '#ff8a80' });
    ctx.restore();
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    if (live()) update(dt);
    else { time += dt; if (moveT < 1) { moveT = Math.min(1, moveT + dt / MOVE_DUR); if (moveT >= 1) ghosts.length = 0; } }
    fx.update(dt); floats.update(dt); shake.update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  // ---------- Start panel ----------

  const MODE_INFO = {
    classic: 'Endless. Play until the board locks up.',
    blitz: 'Three minutes. Fusing a 64 or bigger adds 2 seconds.',
    daily: 'Everybody gets the same deal today. Retry as often as you like.',
  };
  function menuHtml() {
    const chip = (attr, val, text) => `<button class="btn secondary" type="button" data-${attr}="${val}">${text}</button>`;
    return `<p>Slide every gem at once. Two of the same <b>fuse and evolve</b>: Spark, Ember, Flame ... all the way to Cosmos.</p>
      <p>Watch for <b style="color:#ff9a6b">bombs</b>, <b style="color:#e0b3ff">prisms</b> and <b style="color:#8fe8ff">frost</b> crystals. Big fuses earn undo charges.</p>
      <div class="menu"><div class="row" data-group="mode">${chip('mode', 'classic', 'Classic')}${chip('mode', 'blitz', 'Blitz 3:00')}${chip('mode', 'daily', 'Daily')}</div>
      <div class="row" data-group="size">${chip('size', 4, '4x4')}${chip('size', 5, '5x5')}${chip('size', 6, '6x6')}</div></div>
      <p class="muted-note" data-info></p>
      <p class="muted-note">Online duel: a 3-minute Blitz on a 5x5 board, same deal for both players.</p>`;
  }
  function menuRender(panel) {
    const paint = () => {
      panel.querySelectorAll('[data-mode],[data-size]').forEach(b => {
        const on = b.dataset.mode ? b.dataset.mode === prefs.mode : +b.dataset.size === prefs.size;
        b.style.boxShadow = on ? '0 0 0 3px #ffd23f' : '';
        b.style.filter = on ? 'brightness(1.2)' : '';
      });
      panel.querySelector('[data-info]').textContent = MODE_INFO[prefs.mode];
    };
    panel.querySelectorAll('[data-mode],[data-size]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.mode) prefs.mode = b.dataset.mode; else prefs.size = +b.dataset.size;
      Arcade.save('tt-prefs', prefs);
      paint();
    }));
    paint();
  }

  N = prefs.size; setupGeometry();
  updateHud();
  Versus.attach({
    ui, start, score: () => score,
    intro: { title: 'Tile Tumble', html: menuHtml(), button: 'Play', onAction: start, onRender: menuRender },
  });
  requestAnimationFrame(frame);

  // The screen as text, for screen readers and AI agents (see Arcade.describe).
  Arcade.describe?.(canvas, [W, H], () => {
    if (state === 'menu') return ['No game started yet.'];
    const mark = t => (!t || t.delay > 0 ? '.' : t.kind === 'n' ? String(valueOf(t.lv)) : { bomb: 'Bomb', wild: 'Prism', freeze: 'Frost' }[t.kind]).padEnd(6);
    return {
      lines: [
        `${mode === 'daily' ? `Daily ${seedLabel}` : mode === 'blitz' ? `Blitz, ${Math.ceil(left)} s left` : 'Classic'}. Score ${score}, ${moves} moves.${frozen > 0 ? ` Frozen: no new tiles for ${frozen} moves.` : ''}`,
        `The board, ${N} by ${N}, . = empty:`,
        ...Array.from({ length: N }, (_, r) => grid.slice(r * N, r * N + N).map(mark).join('').trimEnd()),
        'Arrow keys slide every tile that way, and two tiles with the same number fuse into double. Bomb: hit any gem to blast the 3 by 3 around it. Prism: fuses with any gem and doubles it. Frost: melts into a gem for 3 moves with no new tiles.',
        `Undos left: ${undos} (U).`,
      ],
      buttons: undos > 0 && undoStack.length > 0 && live() ? [{ label: 'Undo', ...UNDO_BTN }] : [],
    };
  });
})();
