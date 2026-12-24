(() => {
  const N = 8, CELL = 60, W = N * CELL, H = N * CELL;
  const KINDS = 6;
  const COLORS = ['#ff6b6b', '#4f8cff', '#3ddc84', '#ffc53d', '#c77dff', '#5ec8d8'];
  const ROUND_TIME = 60;
  // Flow chain: each matching swap within FLOW_WINDOW seconds of the last adds FLOW_STEP to the
  // points multiplier, up to FLOW_MAX.
  const FLOW_WINDOW = 3, FLOW_STEP = 0.1, FLOW_MAX = 2;
  const PRISM = -1;   // a prism has no colour, so it never lines up in a normal match
  const fx = Gfx.particles(600);
  const pops = Gfx.floaters();
  const shake = Gfx.shaker();

  const canvas = document.getElementById('game');
  const ctx = Arcade.setupCanvas(canvas, W, H);
  const ui = Arcade.overlay(document.getElementById('overlay'));
  const $ = id => document.getElementById(id);

  let state = 'ready';
  let grid, phase, selected, swapPair, cascade, score, timeLeft, dragFrom, bestCombo;
  let flow = 0, lastMatch = -99, clock = 0;
  const flowMult = () => Math.min(FLOW_MAX, 1 + flow * FLOW_STEP);

  // ---------- Board ----------

  const gem = k => ({ k, dx: 0, dy: 0, dying: 0, special: null });
  const inside = (r, c) => r >= 0 && c >= 0 && r < N && c < N;

  function fill() {
    grid = [];
    for (let r = 0; r < N; r++) {
      grid.push([]);
      for (let c = 0; c < N; c++) {
        let k;
        do k = Arcade.randInt(0, KINDS - 1);
        while ((c >= 2 && grid[r][c - 1].k === k && grid[r][c - 2].k === k) || (r >= 2 && grid[r - 1][c].k === k && grid[r - 2][c].k === k));
        grid[r].push(gem(k));
        grid[r][c].dy = -N - r * 0.3; // drop in at the start
      }
    }
  }

  // Every run of 3+ in a row or column. Returns the cells to clear and each run's cells.
  function findMatches() {
    const cells = new Set(), runs = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N;) {
        let e = c;
        while (e + 1 < N && grid[r][e + 1].k === grid[r][c].k) e++;
        if (e - c >= 2 && grid[r][c].k !== PRISM) {
          const run = [];
          for (let i = c; i <= e; i++) { cells.add(r * N + i); run.push(r * N + i); }
          runs.push(run);
        }
        c = e + 1;
      }
    }
    for (let c = 0; c < N; c++) {
      for (let r = 0; r < N;) {
        let e = r;
        while (e + 1 < N && grid[e + 1][c].k === grid[r][c].k) e++;
        if (e - r >= 2 && grid[r][c].k !== PRISM) {
          const run = [];
          for (let i = r; i <= e; i++) { cells.add(i * N + c); run.push(i * N + c); }
          runs.push(run);
        }
        r = e + 1;
      }
    }
    return { cells, runs };
  }

  // Blast crystals caught in a clear take the 3×3 around them too (and can set off more).
  function expandBlasts(cells) {
    const done = new Set();
    let grew = true;
    while (grew) {
      grew = false;
      for (const i of [...cells]) {
        const r = Math.floor(i / N), c = i % N;
        if (grid[r][c].special !== 'blast' || done.has(i)) continue;
        done.add(i);
        grew = true;
        shake.add(0.3);
        fx.burst(18, () => {
          const a = Gfx.rand(0, Math.PI * 2), sp = Gfx.rand(80, 300);
          return { x: c * CELL + CELL / 2, y: r * CELL + CELL / 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, drag: 3, life: Gfx.rand(0.3, 0.55), size: Gfx.rand(3, 6), grow: -5, color: Gfx.rand() < 0.5 ? '#fff' : COLORS[grid[r][c].k] };
        });
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (inside(r + dr, c + dc)) cells.add((r + dr) * N + c + dc);
      }
    }
    if (done.size) {
      Arcade.flag('crystal-swap-blast');
      Arcade.tone({ freq: 140, to: 50, dur: 0.3, type: 'sawtooth', vol: 0.05 });
    }
  }

  function swap(a, b) {
    const t = grid[a.r][a.c];
    grid[a.r][a.c] = grid[b.r][b.c];
    grid[b.r][b.c] = t;
  }

  function hasMoves() {
    if (grid.some(row => row.some(g => g.k === PRISM))) return true;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        for (const [dr, dc] of [[0, 1], [1, 0]]) {
          if (!inside(r + dr, c + dc)) continue;
          const a = { r, c }, b = { r: r + dr, c: c + dc };
          swap(a, b);
          const ok = findMatches().cells.size > 0;
          swap(a, b);
          if (ok) return true;
        }
      }
    }
    return false;
  }

  function reshuffle() {
    do fill(); while (!hasMoves());
    pops.add('Shuffle!', W / 2, H / 2, { size: 28, color: '#fff', life: 1 });
  }

  const animating = () => grid.some(row => row.some(g => g.dx || g.dy || g.dying));

  // ---------- Turn flow ----------

  function trySwap(a, b) {
    if (phase !== 'idle' || Math.abs(a.r - b.r) + Math.abs(a.c - b.c) !== 1) return;
    swap(a, b);
    // Animate from where each crystal came from.
    grid[a.r][a.c].dx = b.c - a.c; grid[a.r][a.c].dy = b.r - a.r;
    grid[b.r][b.c].dx = a.c - b.c; grid[b.r][b.c].dy = a.r - b.r;
    swapPair = [a, b];
    phase = 'swapping';
    selected = null;
    Arcade.tone({ freq: 500, dur: 0.05, vol: 0.03 });
  }

  // A matching swap keeps the flow chain going if it came quickly enough after the last one.
  function bumpFlow() {
    flow = clock - lastMatch <= FLOW_WINDOW ? flow + 1 : 0;
    lastMatch = clock;
    if (flowMult() >= FLOW_MAX) Arcade.flag('crystal-swap-flow');
  }

  function resolve() {
    const { cells, runs } = findMatches();
    if (!cells.size) {
      cascade = 1;
      swapPair = null;
      phase = 'idle';
      if (!hasMoves()) reshuffle();
      return;
    }
    if (cascade === 1 && swapPair) bumpFlow();
    // Match 4 makes a blast crystal, 5 or more a prism. It forms where you moved, if that's in the run.
    const makes = new Map();
    const moved = swapPair ? swapPair.map(p => p.r * N + p.c) : [];
    for (const run of runs) {
      if (run.length < 4) continue;
      const at = run.find(i => moved.includes(i)) ?? run[Math.floor(run.length / 2)];
      if (makes.get(at) !== 'prism') makes.set(at, run.length >= 5 ? 'prism' : 'blast');
    }
    swapPair = null;
    for (const at of makes.keys()) cells.delete(at);
    expandBlasts(cells);
    for (const at of makes.keys()) cells.delete(at);
    const mult = cascade * flowMult();
    let gained = 0;
    for (const run of runs) {
      gained += run.length * 20 * mult;
      if (run.length >= 4) timeLeft += run.length - 2; // big matches buy time
      if (run.length >= 5) Arcade.flag('crystal-swap-five');
    }
    const counted = runs.reduce((n, run) => n + run.length, 0);
    gained += Math.max(0, cells.size + makes.size - counted) * 20 * mult;   // extra crystals from blasts
    gained = Math.round(gained);
    score += gained;
    bestCombo = Math.max(bestCombo, cascade);
    if (cascade >= 4) Arcade.flag('crystal-swap-cascade');
    const first = [...cells][0] ?? [...makes.keys()][0];
    const label = [cascade > 1 ? `x${cascade}` : '', flow > 0 ? `flow ×${flowMult().toFixed(2)}` : ''].filter(Boolean).join(' · ');
    pops.add(`+${gained}${label ? ' ' + label : ''}`, (first % N) * CELL + CELL / 2, Math.floor(first / N) * CELL + CELL / 2, { size: 18 + Math.min(8, cascade * 2), color: cascade > 2 ? '#ffc53d' : '#fff', life: 0.9 });
    for (const [at, kind] of makes) {
      const g = grid[Math.floor(at / N)][at % N];
      g.special = kind;
      if (kind === 'prism') g.k = PRISM;
      g.dying = 0;
      pops.add(kind === 'prism' ? 'Prism!' : 'Blast!', (at % N) * CELL + CELL / 2, Math.floor(at / N) * CELL + 10, { size: 16, color: kind === 'prism' ? '#fff' : '#ffc53d', life: 0.9 });
    }
    for (const i of cells) {
      const g = grid[Math.floor(i / N)][i % N];
      g.dying = 1;
      burstAt(Math.floor(i / N), i % N, g.k === PRISM ? '#ffffff' : COLORS[g.k], 6);
    }
    Arcade.tone({ freq: 520 + cascade * 110, to: 780 + cascade * 110, dur: 0.12, type: 'triangle', vol: 0.05 });
    cascade++;
    phase = 'clearing';
    updateHud();
  }

  function burstAt(r, c, color, n) {
    fx.burst(n, () => ({
      x: c * CELL + CELL / 2, y: r * CELL + CELL / 2, vx: Gfx.rand(-160, 160), vy: Gfx.rand(-200, 60), drag: 2.5,
      life: Gfx.rand(0.35, 0.65), size: Gfx.rand(2.5, 4.5), color, shape: Gfx.rand() < 0.5 ? 'square' : 'chip', spin: Gfx.rand(-10, 10),
    }));
  }

  // A prism swapped with a crystal clears every crystal of that colour (two prisms clear the board).
  function firePrism(a, b) {
    const ga = grid[a.r][a.c], gb = grid[b.r][b.c];
    const color = ga.k === PRISM ? gb.k : ga.k;
    const cells = new Set();
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const g = grid[r][c];
      if (color === PRISM || g.k === color) cells.add(r * N + c);
    }
    cells.add(a.r * N + a.c);
    cells.add(b.r * N + b.c);
    expandBlasts(cells);
    bumpFlow();
    const gained = Math.round(cells.size * 30 * flowMult());
    score += gained;
    timeLeft += 3;
    shake.add(0.5);
    Arcade.flag('crystal-swap-prism');
    pops.add(`PRISM +${gained} · +3s`, W / 2, H / 2, { size: 26, color: '#fff', life: 1.2 });
    for (const i of cells) {
      const g = grid[Math.floor(i / N)][i % N];
      g.dying = 1;
      burstAt(Math.floor(i / N), i % N, g.k === PRISM ? '#ffffff' : COLORS[g.k], 8);
    }
    Arcade.tone({ freq: 400, to: 1600, dur: 0.45, type: 'triangle', vol: 0.06 });
    swapPair = null;
    cascade = 2;
    phase = 'clearing';
    updateHud();
  }

  // Remove cleared crystals, drop the rest down, and refill from the top.
  function collapse() {
    for (let c = 0; c < N; c++) {
      const keep = [];
      for (let r = N - 1; r >= 0; r--) if (!grid[r][c].dead) keep.push({ g: grid[r][c], from: r });
      for (let r = N - 1, i = 0; r >= 0; r--, i++) {
        if (i < keep.length) {
          grid[r][c] = keep[i].g;
          grid[r][c].dy = keep[i].from - r;
        } else {
          // New crystals start above the board and fall in with the rest.
          grid[r][c] = gem(Arcade.randInt(0, KINDS - 1));
          grid[r][c].dy = -(N - keep.length);
        }
      }
    }
    phase = 'falling';
  }

  function update(dt) {
    clock += dt;
    timeLeft = Math.max(0, timeLeft - dt);
    if (flow && clock - lastMatch > FLOW_WINDOW) flow = 0;
    for (const row of grid) {
      for (const g of row) {
        const step = dt * 9;
        g.dx = Math.abs(g.dx) <= step ? 0 : g.dx - Math.sign(g.dx) * step;
        g.dy = Math.abs(g.dy) <= step * 1.4 ? 0 : g.dy - Math.sign(g.dy) * step * 1.4;
        if (g.dying) {
          g.dying = Math.max(0, g.dying - dt * 5);
          if (!g.dying) g.dead = true;
        }
      }
    }
    updateHud();

    if (animating()) return;
    if (phase === 'swapping') {
      const [a, b] = swapPair;
      if (grid[a.r][a.c].k === PRISM || grid[b.r][b.c].k === PRISM) firePrism(a, b);
      else if (findMatches().cells.size) resolve();
      else {
        // Not a match: swap back.
        swap(a, b);
        grid[a.r][a.c].dx = b.c - a.c; grid[a.r][a.c].dy = b.r - a.r;
        grid[b.r][b.c].dx = a.c - b.c; grid[b.r][b.c].dy = a.r - b.r;
        phase = 'unswapping';
        Arcade.tone({ freq: 200, dur: 0.08, vol: 0.03 });
      }
    } else if (phase === 'unswapping') {
      phase = 'idle';
    } else if (phase === 'clearing') {
      collapse();
    } else if (phase === 'falling' || phase === 'start') {
      resolve();
    }
    if (phase === 'idle' && timeLeft <= 0) end();
  }

  function updateHud() {
    $('score').textContent = score.toLocaleString();
    $('time').textContent = Math.ceil(timeLeft);
    $('best').textContent = Math.max(score, Arcade.getBest(Arcade.gameId)).toLocaleString();
  }

  function end() {
    state = 'over';
    Arcade.tone({ freq: 660, to: 330, dur: 0.4, type: 'triangle', vol: 0.06 });
    Arcade.finish(ui, {
      score,
      title: "Time's up!",
      lines: [`Biggest cascade: x${bestCombo}`],
      onAction: start,
    });
  }

  function start() {
    fx.clear();
    flow = 0;
    lastMatch = -99;
    clock = 0;
    fill();
    while (!hasMoves()) fill();
    phase = 'start';
    selected = null;
    cascade = 1;
    bestCombo = 1;
    score = 0;
    timeLeft = ROUND_TIME;
    state = 'playing';
    ui.hide();
    updateHud();
  }

  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    ui.show({ title: 'Paused', button: 'Resume', onAction: resume });
  }

  function resume() {
    state = 'playing';
    ui.hide();
  }

  // ---------- Input ----------

  function cellAt(e) {
    const r = canvas.getBoundingClientRect();
    const c = Math.floor(((e.clientX - r.left) / r.width) * N);
    const row = Math.floor(((e.clientY - r.top) / r.height) * N);
    return inside(row, c) ? { r: row, c } : null;
  }

  canvas.addEventListener('pointerdown', e => {
    if (state !== 'playing' || phase !== 'idle') return;
    const cell = cellAt(e);
    if (!cell) return;
    canvas.setPointerCapture(e.pointerId);
    if (selected && Math.abs(selected.r - cell.r) + Math.abs(selected.c - cell.c) === 1) {
      trySwap(selected, cell);
      return;
    }
    selected = cell;
    dragFrom = cell;
  });
  canvas.addEventListener('pointermove', e => {
    if (!dragFrom || phase !== 'idle') return;
    const cell = cellAt(e);
    if (cell && (cell.r !== dragFrom.r || cell.c !== dragFrom.c)) {
      const dr = Math.sign(cell.r - dragFrom.r), dc = Math.sign(cell.c - dragFrom.c);
      // Dragging diagonally picks the bigger direction.
      const target = Math.abs(cell.r - dragFrom.r) >= Math.abs(cell.c - dragFrom.c)
        ? { r: dragFrom.r + dr, c: dragFrom.c } : { r: dragFrom.r, c: dragFrom.c + dc };
      trySwap(dragFrom, target);
      dragFrom = null;
    }
  });
  canvas.addEventListener('pointerup', () => { dragFrom = null; });

  window.addEventListener('keydown', e => {
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state === 'playing') pause();
      else if (state === 'paused') resume();
    }
  });
  Arcade.onBlur(pause);

  // ---------- Drawing ----------

  function shape(k, x, y, s) {
    if (k === PRISM) return drawPrism(x, y, s);
    const grad = ctx.createLinearGradient(x, y - s, x, y + s);
    grad.addColorStop(0, Gfx.shade(COLORS[k], 0.3));
    grad.addColorStop(1, Gfx.shade(COLORS[k], -0.2));
    ctx.fillStyle = grad;
    ctx.beginPath();
    if (k === 0) ctx.arc(x, y, s, 0, Math.PI * 2);
    else if (k === 1) { ctx.moveTo(x, y - s * 1.15); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s * 1.15); ctx.lineTo(x - s, y); }
    else if (k === 2) ctx.roundRect(x - s * 0.88, y - s * 0.88, s * 1.76, s * 1.76, 5);
    else if (k === 3) { ctx.moveTo(x, y - s * 1.05); ctx.lineTo(x + s * 1.05, y + s * 0.85); ctx.lineTo(x - s * 1.05, y + s * 0.85); }
    else if (k === 4) for (let i = 0; i < 6; i++) ctx.lineTo(x + Math.cos(i * Math.PI / 3) * s, y + Math.sin(i * Math.PI / 3) * s);
    else for (let i = 0; i < 10; i++) {
      const rad = i % 2 ? s * 0.48 : s * 1.08, a = -Math.PI / 2 + i * Math.PI / 5;
      ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = Gfx.shade(COLORS[k], -0.45);
    ctx.lineWidth = 2;
    ctx.stroke();
    // Shine.
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.arc(x - s * 0.3, y - s * 0.35, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  // A rainbow star that spins.
  function drawPrism(x, y, s) {
    const t = performance.now() / 600;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t);
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 14;
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = COLORS[i];
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, s * 1.05, (i / 6) * Math.PI * 2, ((i + 1) / 6) * Math.PI * 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    const sh = shake.offset(7);
    ctx.save();
    ctx.translate(sh.x, sh.y);
    ctx.fillStyle = '#161920';
    ctx.fillRect(-10, -10, W + 20, H + 20);
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if ((r + c) % 2) {
          ctx.fillStyle = '#1b1f27';
          ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
        }
      }
    }
    if (!grid) { ctx.restore(); return; }
    if (selected) {
      ctx.strokeStyle = '#eceef2';
      ctx.lineWidth = 3;
      ctx.strokeRect(selected.c * CELL + 3, selected.r * CELL + 3, CELL - 6, CELL - 6);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const g = grid[r][c];
        if (g.dead) continue;
        const size = 20 * (g.dying ? g.dying : 1);
        const gx = (c + g.dx) * CELL + CELL / 2, gy = (r + g.dy) * CELL + CELL / 2;
        if (g.special === 'blast') {
          const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 150);
          ctx.strokeStyle = `rgba(255,255,255,${0.4 + pulse * 0.5})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(gx, gy, size * 1.32, 0, Math.PI * 2);
          ctx.stroke();
        }
        shape(g.k, gx, gy, size);
        if (g.special === 'blast') {
          ctx.fillStyle = '#fff';
          ctx.fillRect(gx - 2, gy - 7, 4, 14);
          ctx.fillRect(gx - 7, gy - 2, 14, 4);
        }
      }
    }
    ctx.restore();

    fx.draw(ctx);
    pops.draw(ctx);
    if (state === 'playing' && flow > 0) {
      Gfx.card(ctx, W / 2 - 70, 6, 140, 26, { r: 13 });
      Gfx.text(ctx, `Flow ×${flowMult().toFixed(2)}`, W / 2, 16, { size: 13, color: flowMult() >= FLOW_MAX ? '#ffc53d' : '#7fdbff', width: 3 });
      Gfx.bar(ctx, W / 2 - 50, 25, 100, 3, Math.max(0, 1 - (clock - lastMatch) / FLOW_WINDOW), '#7fdbff');
    }

    if (state === 'playing' && timeLeft < 10) {
      ctx.fillStyle = `rgba(255,107,107,${0.1 + Math.sin(timeLeft * 10) * 0.05})`;
      ctx.fillRect(0, 0, W, 4);
      ctx.fillRect(0, H - 4, W, 4);
    }
    ctx.restore();
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    if (state === 'playing') {
      update(dt);
      fx.update(dt);
      pops.update(dt);
      shake.update(dt);
    }
    draw();
    requestAnimationFrame(frame);
  }

  Versus.attach({
    ui,
    start,
    score: () => score,
    intro: {
      title: 'Crystal Swap',
      html: `<ul>
        <li>Swap two neighboring crystals to line up 3 or more of the same kind.</li>
        <li>Chain reactions multiply your points, and quick matches build your <b>flow</b> (up to ×${FLOW_MAX}).</li>
        <li>Match 4 for a <b>blast crystal</b> (clears the 3×3 around it). Match 5 for a <b>prism</b>: swap it with any crystal to clear that whole colour.</li>
        <li>You have 60 seconds. Matching 4 or 5 adds extra time.</li>
      </ul>`,
      button: 'Start',
      onAction: start,
    },
  });
  requestAnimationFrame(frame);

  // The screen as text, for screen readers and AI agents (see Arcade.describe).
  Arcade.describe?.(canvas, [W, H], at => {
    if (!grid || state === 'ready') return ['No game started yet.'];
    const NAME = ['red', 'blue', 'green', 'yellow', 'purple', 'teal'];
    const mark = o => (o.k === PRISM ? '*' : 'RBGYPT'[o.k]) + (o.special === 'blast' ? '+' : ' ');
    const spot = (r, c) => ({ x: c * CELL, y: r * CELL, w: CELL, h: CELL });
    const idle = state === 'playing' && phase === 'idle';
    return {
      lines: [
        idle ? 'Ready for a swap.' : state === 'playing' ? 'Crystals are still moving.' : 'Not in play.',
        flow > 0 && `Flow ×${flowMult().toFixed(2)}.`,
        'R = red, B = blue, G = green, Y = yellow, P = purple, T = teal, + = blast crystal, * = prism (swap it with any crystal to clear that colour):',
        ...grid.map(row => row.map(mark).join(' ').trimEnd()),
        at.grid(0, 0, CELL, CELL),
        'To swap two neighbours, click one and then the other. A swap must line up three or more of a colour.',
        selected && `Selected: column ${selected.c + 1}, row ${selected.r + 1}.`,
      ],
      buttons: idle ? grid.flatMap((row, r) => row.map((o, c) => ({ label: `${o.k === PRISM ? 'Prism' : NAME[o.k]} column ${c + 1} row ${r + 1}`, ...spot(r, c) }))) : [],
    };
  });
})();
