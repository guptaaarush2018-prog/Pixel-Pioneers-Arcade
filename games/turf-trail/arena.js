/* Turf Trail Arena: the .io mode. One huge map, up to 12 painters at once (real players plus bots),
   and you respawn when you're knocked out. Same rules as the classic game: leave your land to draw
   a trail, get home to claim the loop, cross a trail to knock its owner out.

   Offline ("Arena vs bots") and online (a public lobby, public-lobby.js) run the same code; offline
   uses a stand-in lobby where you are the only player and the authority.

   Online, the lobby's authority runs the whole map: every player's moves, the bots, captures and
   knockouts. Everyone else streams just their wanted direction (and a respawn counter), and draws
   what the authority sends each tick: positions, the land that changed (as runs) and whose trails
   were wiped. The relay keeps messages in order, so ticks apply as deltas; a full copy of the map
   goes to anyone who joins and to everyone every few seconds. If the authority leaves, the next
   player carries on from the map they already have. */
const TurfArena = (() => {
  const ID = 'turf-trail';
  const W = 960, H = 540, CELL = 14, GW = 180, GH = 120, N = GW * GH;
  const TICK = 1 / 9.5;
  const PLAYERS = 12;
  const BEST_KEY = 'turf-trail:arena-best';
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const PALETTE = ['#4fc3ff', '#ff5a5f', '#7ed957', '#ffb02e', '#b07cff', '#ff7ae0', '#2ee6c9', '#ffe066', '#5d8bff', '#ff8a3d', '#c6ff3d', '#ff9ff3', '#7dffea', '#ff6b9d', '#a0e7ff', '#ffd1a0'];
  const BOT_NAMES = ['Zig', 'Blot', 'Scoot', 'Patch', 'Doodle', 'Inky', 'Swoop', 'Gizmo', 'Tango', 'Pixel', 'Smudge', 'Dash', 'Crayon', 'Swatch', 'Brushy', 'Tint', 'Daub', 'Splotch'];
  const esc = s => (typeof Online !== 'undefined' ? Online.escape(s) : String(s).replace(/[<>&"]/g, ''));
  const idx = (x, y) => y * GW + x;
  const inside = (x, y) => x >= 0 && y >= 0 && x < GW && y < GH;

  // owner/trail hold player ids: humans are slot + 1 (1..16), bots 20 and up.
  const owner = new Uint8Array(N), trail = new Uint8Array(N);
  const players = new Map();
  let ui, onExit, canvas, ctx, lobby = null, online = false, active = false, running = false, token = 0, hidden = [];
  let me = null, myId = 0, dead = false, wantDir = 0, spawnSeq = 0, tickAcc = 0, worldT = 0, fullT = 0, stateT = 0, time = 0, last = 0;
  let botN = 0, life = null, feed = [], banner = null, paused = false;
  let chg = [], clr = [], kos = [];
  const fx = Gfx.particles(400), pops = Gfx.floaters(), shaker = Gfx.shaker();

  function makePlayer(id, name, color, bot) {
    return { id, name, color, light: Gfx.mix(color, '#ffffff', 0.45), dark: Gfx.shade(color, -0.3), bot, x: 0, y: 0, px: 0, py: 0, lt: 1, dir: 0, want: 0, alive: false, out: false, path: [], cells: 0, kos: 0, respawnT: 0, sp: 0, ai: bot ? { plan: [], bold: 0.35 + Math.random() * 0.6 } : null };
  }
  const colorFor = id => PALETTE[(id - 1) % PALETTE.length];

  // ---------- The map (the authority's side) ----------

  function setOwner(i, id) { if (owner[i] !== id) { owner[i] = id; chg.push(i); paint(i); } }

  function spawn(p) {
    let bx = 0, by = 0;
    for (let k = 0; k < 300; k++) {
      const x = 5 + Math.floor(Math.random() * (GW - 10)), y = 5 + Math.floor(Math.random() * (GH - 10));
      let ok = true;
      for (let dy = -5; dy <= 5 && ok; dy++) for (let dx = -5; dx <= 5; dx++) if (owner[idx(x + dx, y + dy)] || trail[idx(x + dx, y + dy)]) { ok = false; break; }
      bx = x; by = y;
      if (ok) break;
    }
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setOwner(idx(bx + dx, by + dy), p.id);
    p.x = p.px = bx; p.y = p.py = by; p.lt = 1;
    p.dir = p.want = bx < GW / 2 ? 0 : 2;
    p.alive = true; p.out = false; p.path = []; p.kos = 0;
    if (p.ai) p.ai.plan = [];
    count();
  }

  function step(p) {
    if (p.ai) think(p);
    if ((p.want + 2) % 4 !== p.dir) p.dir = p.want;
    const nx = p.x + DIRS[p.dir][0], ny = p.y + DIRS[p.dir][1];
    if (!inside(nx, ny)) { if (p.ai) p.want = (p.dir + (Math.random() < 0.5 ? 1 : 3)) % 4; return; }
    const i = idx(nx, ny);
    const tr = trail[i];
    if (tr) { const v = players.get(tr); if (v && v.alive) knockOut(v, p); if (!p.alive) return; }
    for (const q of players.values()) {
      if (q === p || !q.alive || q.x !== nx || q.y !== ny) continue;
      if (q.cells >= p.cells) { knockOut(p, q); return; }
      knockOut(q, p);
    }
    p.px = p.x; p.py = p.y; p.lt = 0;
    p.x = nx; p.y = ny;
    if (owner[i] === p.id) { if (p.out) capture(p); }
    else { p.out = true; trail[i] = p.id; p.path.push(i); paint(i); }
  }

  function capture(p) {
    for (const i of p.path) { trail[i] = 0; setOwner(i, p.id); }
    const seen = new Uint8Array(N), stack = [];
    const seed = i => { if (!seen[i] && owner[i] !== p.id) { seen[i] = 1; stack.push(i); } };
    for (let x = 0; x < GW; x++) { seed(idx(x, 0)); seed(idx(x, GH - 1)); }
    for (let y = 0; y < GH; y++) { seed(idx(0, y)); seed(idx(GW - 1, y)); }
    while (stack.length) {
      const i = stack.pop(), x = i % GW, y = (i / GW) | 0;
      if (x > 0) seed(i - 1);
      if (x < GW - 1) seed(i + 1);
      if (y > 0) seed(i - GW);
      if (y < GH - 1) seed(i + GW);
    }
    let gained = p.path.length;
    for (let i = 0; i < N; i++) {
      if (seen[i] || owner[i] === p.id) continue;
      setOwner(i, p.id);
      if (trail[i] && trail[i] !== p.id) { const v = players.get(trail[i]); if (v?.alive) knockOut(v, p); }
      gained++;
    }
    p.path = []; p.out = false;
    clr.push(p.id);
    count();
    if (p === me && gained > 0) gainFx(gained);
    for (const q of players.values()) if (q.alive && q !== p && q.cells === 0) knockOut(q, p);
  }

  function knockOut(v, by) {
    if (!v.alive) return;
    v.alive = false;
    for (const i of v.path) { trail[i] = 0; paint(i); }
    v.path = []; v.out = false;
    for (let i = 0; i < N; i++) if (owner[i] === v.id) setOwner(i, 0);
    clr.push(v.id);
    v.respawnT = 3;
    if (by && by !== v) by.kos++;
    kos.push([v.id, by ? by.id : 0]);
    count();
    koFx(v, by);
  }

  function count() {
    for (const p of players.values()) p.cells = 0;
    for (let i = 0; i < N; i++) if (owner[i]) { const p = players.get(owner[i]); if (p) p.cells++; }
  }

  // ---------- Bots ----------

  function think(p) {
    const ai = p.ai;
    const home = owner[idx(p.x, p.y)] === p.id;
    if (p.out) {
      let danger = false;
      for (const q of players.values()) {
        if (q === p || !q.alive) continue;
        if (Math.abs(q.x - p.x) + Math.abs(q.y - p.y) > 40) continue;
        for (let k = p.path.length - 1; k >= Math.max(0, p.path.length - 50); k -= 2) {
          const i = p.path[k];
          if (Math.abs(q.x - i % GW) + Math.abs(q.y - ((i / GW) | 0)) < 7) { danger = true; break; }
        }
        if (danger) break;
      }
      if (danger || p.path.length > 28 + ai.bold * 36) ai.plan = [];
      if (!ai.plan.length) return goHome(p);
    }
    // A trail close by: go for it.
    if (!ai.plan.length || ai.plan.length > 3) {
      for (const q of players.values()) {
        if (q === p || !q.alive || !q.out || !q.path.length) continue;
        const i = q.path[Math.max(0, q.path.length - 4)], tx = i % GW, ty = (i / GW) | 0, d = Math.abs(tx - p.x) + Math.abs(ty - p.y);
        if (d > 0 && d < 7 && Math.random() < 0.5 + ai.bold * 0.4) {
          const dx = Math.sign(tx - p.x), dy = Math.sign(ty - p.y);
          const k = Math.abs(tx - p.x) > Math.abs(ty - p.y) ? (dx > 0 ? 0 : 2) : (dy > 0 ? 1 : 3);
          if (safeDir(p, k)) { p.want = k; ai.plan = []; return; }
        }
      }
    }
    if (!ai.plan.length) {
      if (!home) return goHome(p);
      const a = Math.floor(Math.random() * 4), turn = Math.random() < 0.5 ? 1 : 3;
      const out = 3 + Math.floor(Math.random() * (5 + ai.bold * 10)), across = 3 + Math.floor(Math.random() * (5 + ai.bold * 12));
      ai.plan = [...Array(1 + Math.floor(Math.random() * 3)).fill(p.dir), ...Array(out).fill(a), ...Array(across).fill((a + turn) % 4), ...Array(out + 2).fill((a + 2) % 4)];
    }
    let d = ai.plan.shift();
    if (!safeDir(p, d)) { ai.plan = []; d = [p.dir, (p.dir + 1) % 4, (p.dir + 3) % 4].find(k => safeDir(p, k)) ?? p.dir; }
    p.want = d;
  }
  function safeDir(p, k) {
    const X = p.x + DIRS[k][0], Y = p.y + DIRS[k][1];
    return inside(X, Y) && trail[idx(X, Y)] !== p.id && (k + 2) % 4 !== p.dir;
  }
  function goHome(p) {
    let best = null, bd = Infinity;
    const R = 30;
    for (let k = 0; k < 4; k++) {
      if (!safeDir(p, k)) continue;
      const X = p.x + DIRS[k][0], Y = p.y + DIRS[k][1];
      let d = owner[idx(X, Y)] === p.id ? -1 : Infinity;
      if (d > 0) for (let y = Math.max(0, Y - R); y < Math.min(GH, Y + R); y += 2) for (let x = Math.max(0, X - R); x < Math.min(GW, X + R); x += 2) if (owner[idx(x, y)] === p.id) d = Math.min(d, Math.abs(x - X) + Math.abs(y - Y));
      if (d < bd) { bd = d; best = k; }
    }
    if (best !== null) p.want = best;
  }

  function balanceBots() {
    if (!lobby?.isAuthority) return;
    const humans = [...players.values()].filter(p => !p.bot).length;
    let bots = [...players.values()].filter(p => p.bot);
    while (humans + bots.length < PLAYERS) {
      const id = 20 + (botN++ % 200);
      if (players.has(id)) continue;
      const b = makePlayer(id, BOT_NAMES[id % BOT_NAMES.length], colorFor(id), true);
      players.set(id, b);
      spawn(b);
      bots.push(b);
    }
    while (humans + bots.length > PLAYERS) removePlayer(bots.pop().id);
  }
  function removePlayer(id) {
    const p = players.get(id);
    if (!p) return;
    for (const i of p.path) { trail[i] = 0; paint(i); }
    for (let i = 0; i < N; i++) if (owner[i] === id) setOwner(i, 0);
    clr.push(id);
    players.delete(id);
    count();
  }

  // ---------- The tick ----------

  function simTick() {
    for (const p of players.values()) {
      if (p.alive) continue;
      if (p.bot) { p.respawnT -= TICK; if (p.respawnT <= 0) spawn(p); }
    }
    for (const p of [...players.values()]) if (p.alive) step(p);
    if (online) {
      const w = { k: 1, p: [...players.values()].map(q => [q.id, q.x, q.y, q.dir, q.alive ? 1 : 0, q.out ? 1 : 0, q.kos]), c: runs(chg), cl: clr, ko: kos };
      worldT -= TICK;
      if (worldT <= 0) { worldT = 2; w.r = [...players.values()].map(q => [q.id, q.name, q.bot ? 1 : 0]); }
      lobby.world(w);
      fullT -= TICK;
      if (fullT <= 0) { fullT = 5; sendFull(); }
    }
    chg = []; clr = []; kos = [];
  }
  // Changed cells as [start, length, owner] runs.
  function runs(list) {
    if (!list.length) return [];
    const u = [...new Set(list)].sort((a, b) => a - b), out = [];
    let s = u[0], n = 1, id = owner[s];
    for (let k = 1; k < u.length; k++) {
      const i = u[k];
      if (i === s + n && owner[i] === id) n++;
      else { out.push(s, n, id); s = i; n = 1; id = owner[i]; }
    }
    out.push(s, n, id);
    return out;
  }
  const rle = arr => { const out = []; let v = arr[0], n = 1; for (let i = 1; i < N; i++) { if (arr[i] === v) n++; else { out.push(v, n); v = arr[i]; n = 1; } } out.push(v, n); return out; };
  const unrle = (r, arr) => { let i = 0; for (let k = 0; k < r.length; k += 2) { arr.fill(r[k], i, i + r[k + 1]); i += r[k + 1]; } };
  function sendFull(to) {
    if (!online || !lobby?.isAuthority) return;
    lobby.send('full', { o: rle(owner), t: rle(trail), p: [...players.values()].map(q => [q.id, q.name, q.bot ? 1 : 0, q.path]) }, to);
  }

  // ---------- Online (the non-authority side) ----------

  function applyWorld(w) {
    if (w.r) for (const [id, name, bot] of w.r) if (!players.has(id)) players.set(id, makePlayer(id, name, colorFor(id), !!bot));
    for (let k = 0; k < (w.c || []).length; k += 3) { const [s, n, id] = [w.c[k], w.c[k + 1], w.c[k + 2]]; for (let i = s; i < s + n; i++) { owner[i] = id; paint(i); } }
    for (const id of w.cl || []) { const p = players.get(id); if (p) { for (const i of p.path) { if (trail[i] === id) trail[i] = 0; paint(i); } p.path = []; } }
    const ids = new Set();
    for (const [id, x, y, dir, alive, out, k] of w.p || []) {
      ids.add(id);
      let p = players.get(id);
      if (!p) { p = makePlayer(id, id === myId ? Arcade.profile().name : '…', colorFor(id), id >= 20); players.set(id, p); }
      if (p.x !== x || p.y !== y) { p.px = Math.abs(p.x - x) + Math.abs(p.y - y) === 1 ? p.x : x; p.py = Math.abs(p.x - x) + Math.abs(p.y - y) === 1 ? p.y : y; p.lt = 0; }
      p.x = x; p.y = y; p.dir = dir; p.kos = k;
      p.alive = !!alive; p.out = !!out;
      if (alive && out) { const i = idx(x, y); if (trail[i] !== id) { trail[i] = id; p.path.push(i); paint(i); } }
    }
    for (const id of [...players.keys()]) if (!ids.has(id)) players.delete(id);
    count();
    for (const [v, by] of w.ko || []) koFx(players.get(v), players.get(by));
  }
  function applyFull(d) {
    unrle(d.o, owner); unrle(d.t, trail);
    for (const [id, name, bot, path] of d.p) { let p = players.get(id); if (!p) { p = makePlayer(id, name, colorFor(id), !!bot); players.set(id, p); } p.name = name; p.path = path || []; }
    repaintAll();
    count();
  }

  function onNet(from, type, d) {
    if (type === 'full' && !lobby.isAuthority) applyFull(d);
  }

  function offlineLobby() {
    return { slot: 0, isAuthority: true, names: new Map([[0, Arcade.profile().name]]), state() {}, world() {}, send() {}, leave() {} };
  }

  async function joinOnline() {
    const t = ++token;
    ui.show({ title: 'Joining a public arena…', html: Relay.CONNECTING, button: 'Cancel', onAction: () => { token++; exit(); }, onRender: Relay.ticker });
    let mine = null;
    const here = () => !!mine && lobby === mine;
    try {
      const l = await PublicLobby.join(ID, {
        color: PALETTE[0],
        onJoined: d => { if (!here()) return; addHuman(d.slot, d.name); feedLine(`${d.name} joined`); balanceBots(); sendFull(d.slot); },
        onLeft: d => { if (!here()) return; if (lobby.isAuthority) removePlayer(d.slot + 1); else players.delete(d.slot + 1); if (d.name) feedLine(`${d.name} left`); balanceBots(); },
        onAuthority: slot => { if (here() && slot === lobby.slot) { feedLine('You are now hosting the bots'); for (const p of players.values()) if (p.bot && !p.ai) p.ai = { plan: [], bold: 0.5 }; botN = Math.max(0, ...[...players.keys()].map(id => id - 19)); balanceBots(); } },
        onState: (slot, s) => {
          if (!here() || !lobby.isAuthority || !s) return;
          const p = players.get(slot + 1);
          if (!p) return;
          if (s.w >= 0 && s.w < 4) p.want = s.w;
          if (s.sp > p.sp) { p.sp = s.sp; if (!p.alive) spawn(p); }
        },
        onWorld: w => { if (here() && !lobby.isAuthority) applyWorld(w); },
        onEvent: (from, type, d) => { if (here()) onNet(from, type, d); },
        onClosed: () => { if (here()) lost(); },
      });
      if (t !== token || !active) { l.leave(); return; }
      mine = l;
      begin(l, true);
    } catch (e) {
      if (t !== token || !active) return;
      const msg = /unknown game/i.test(e.message || '') ? "Public arenas for Turf Trail aren't on the game server yet." : (e.message || "Couldn't join a public arena.");
      ui.show({
        title: 'No public arena',
        html: `<p>${esc(msg)}</p><p>You can still play the arena against bots.</p><div class="menu"><button class="btn secondary" type="button" data-back>Back</button></div>`,
        button: 'Arena vs bots',
        onAction: () => begin(offlineLobby(), false),
        onRender: p => p.querySelector('[data-back]').addEventListener('click', exit),
      });
    }
  }
  function addHuman(slot, name) {
    const id = slot + 1;
    if (players.has(id)) { players.get(id).name = name; return players.get(id); }
    const p = makePlayer(id, name, colorFor(id), false);
    players.set(id, p);
    return p;
  }
  function lost() {
    if (!active || !online) return;
    lobby = null; online = false;
    ui.show({ title: 'Connection lost', html: '<p>Lost the connection to the game server.</p>', button: 'Back', onAction: exit });
  }
  const feedLine = text => { feed.unshift({ text, t: 4 }); if (feed.length > 5) feed.pop(); };

  // ---------- Flow ----------

  function setup() {
    if (canvas) return;
    canvas = document.getElementById('arena');
    canvas.style.display = '';
    ctx = Arcade.setupCanvas(canvas, W, H);
    canvas.style.display = 'none';
    addEventListener('keydown', e => {
      if (!active) return;
      const d = { ArrowRight: 0, KeyD: 0, ArrowDown: 1, KeyS: 1, ArrowLeft: 2, KeyA: 2, ArrowUp: 3, KeyW: 3 }[e.code];
      if (d !== undefined) { e.preventDefault(); turn(d); }
      if ((e.code === 'Escape' || e.code === 'KeyP') && !dead && document.getElementById('overlay').hidden) menu();
    });
    Arcade.onSwipe(canvas, dir => { if (active) turn({ right: 0, down: 1, left: 2, up: 3 }[dir] ?? wantDir); });
  }
  function turn(d) {
    wantDir = d;
    if (me && lobby?.isAuthority) me.want = d;
    else if (online) { lobby.state({ w: d, sp: spawnSeq }); stateT = 0.5; }
  }

  function open(opts) {
    ui = opts.ui; onExit = opts.onExit;
    setup();
    active = true;
    hidden = [...document.querySelectorAll('.stage canvas')].filter(c => c !== canvas && c.style.display !== 'none');
    for (const c of hidden) c.style.display = 'none';
    canvas.style.display = '';
    owner.fill(0); trail.fill(0); players.clear(); fx.clear();
    repaintAll();
    if (!running) { running = true; last = 0; requestAnimationFrame(loop); }
    if (opts.how === 'online' && typeof PublicLobby !== 'undefined' && PublicLobby.enabled) joinOnline();
    else begin(offlineLobby(), false);
  }

  function begin(l, isOnline) {
    lobby = l; online = isOnline;
    myId = l.slot + 1;
    botN = 0; chg = []; clr = []; kos = []; feed = []; tickAcc = 0; worldT = 0; fullT = 3; spawnSeq = 0;
    me = addHuman(l.slot, Arcade.profile().name);
    for (const [slot, name] of l.names) if (slot !== l.slot) addHuman(slot, name);
    balanceBots();
    respawn();
    Arcade.countPlay();
    banner = { text: online ? 'PUBLIC ARENA' : 'ARENA', sub: online ? `${l.names.size} player${l.names.size === 1 ? '' : 's'} · bots fill the rest` : 'Bots fill the map', t: 2.6 };
  }

  function respawn() {
    dead = false;
    life = { peak: 0, kos: 0, start: time, by: null };
    if (lobby.isAuthority) spawn(me);
    else { spawnSeq++; lobby.state({ w: wantDir, sp: spawnSeq }); }
    wantDir = me.dir;
    ui.hide();
  }

  function respawnPanel() {
    const best = Arcade.load(BEST_KEY, 0);
    ui.show({
      title: life.by ? `Knocked out by ${esc(life.by)}!` : 'Knocked out!',
      html: `<p>Most land: <b>${life.peak.toFixed(1)}%</b> · ${life.kos} knockout${life.kos === 1 ? '' : 's'} · ${Math.floor(time - life.start)} s</p><p class="muted-note">Your best: ${best.toFixed(1)}% of the arena</p>
        <div class="menu"><button class="btn secondary" type="button" data-leave>Leave arena</button></div>`,
      button: 'Respawn',
      onAction: respawn,
      onRender: p => p.querySelector('[data-leave]').addEventListener('click', exit),
    });
  }

  function menu() {
    if (!online) paused = true;
    ui.show({
      title: online ? 'Menu' : 'Paused',
      html: `${online ? '<p>The arena keeps going while this is open.</p>' : ''}<p>${pct(me).toFixed(1)}% of the map · ${life.kos} knockout${life.kos === 1 ? '' : 's'}</p>
        <div class="menu"><button class="btn secondary" type="button" data-leave>Leave arena</button></div>`,
      button: 'Back in',
      onAction: () => { paused = false; ui.hide(); },
      onRender: p => p.querySelector('[data-leave]').addEventListener('click', exit),
    });
  }

  function exit() {
    token++;
    if (lobby) lobby.leave();
    lobby = null; online = false; active = false; paused = false; dead = false; me = null;
    players.clear();
    canvas.style.display = 'none';
    for (const c of hidden) c.style.display = '';
    onExit?.();
  }

  const pct = p => (p ? p.cells / N * 100 : 0);

  function update(dt) {
    time += dt;
    if (lobby.isAuthority) {
      tickAcc += dt;
      while (tickAcc >= TICK) { tickAcc -= TICK; simTick(); }
    } else if (online) {
      stateT -= dt;
      if (stateT <= 0) { stateT = 0.5; lobby.state({ w: wantDir, sp: spawnSeq }); }
    }
    for (const p of players.values()) p.lt = Math.min(1, p.lt + dt / TICK);
    if (me && me.alive && life) {
      life.up = true;
      const v = pct(me);
      if (v > life.peak) life.peak = v;
      if (v >= 5) Arcade.flag('turf-arena-five');
      if (online && v >= 3 && [...players.values()].every(q => q === me || q.cells <= me.cells)) Arcade.flag('turf-arena-top');
    }
    if (me && !me.alive && !dead && life && life.up) {
      dead = true;
      if (life.peak > Arcade.load(BEST_KEY, 0)) Arcade.save(BEST_KEY, life.peak);
      setTimeout(() => { if (active && dead) respawnPanel(); }, 900);
    }
    for (const f of feed) f.t -= dt;
    feed = feed.filter(f => f.t > 0);
    if (banner && (banner.t -= dt) <= 0) banner = null;
  }

  // ---------- Effects ----------

  function gainFx(gained) {
    pops.add(`+${(gained / N * 100).toFixed(1)}%`, (me.x + 0.5) * CELL, (me.y + 0.5) * CELL - 12, { color: '#fff', size: 14 + Math.min(14, gained / 60) });
    Arcade.tone({ freq: 500, to: 900 + Math.min(600, gained), dur: 0.15, type: 'triangle', vol: 0.05 });
    if (gained > 600) shaker.add(0.2);
  }
  function koFx(v, by) {
    if (!v) return;
    const x = (v.x + 0.5) * CELL, y = (v.y + 0.5) * CELL;
    fx.burst(22, () => { const a = Gfx.rand(0, 6.28), s = Gfx.rand(40, 180); return { x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: Gfx.rand(0.4, 0.9), size: Gfx.rand(2, 5), color: v.color, drag: 2, shape: 'square' }; });
    if (v === me) {
      life.by = by && by !== me ? by.name : null;
      shaker.add(0.5);
      Arcade.tone({ freq: 300, to: 60, dur: 0.6, type: 'sawtooth', vol: 0.06 });
    } else if (by === me) {
      life.kos++;
      pops.add(`Knocked out ${v.name}!`, x, y - 14, { color: '#ffd23f', size: 16 });
      Arcade.tone({ freq: 660, to: 1320, dur: 0.18, type: 'triangle', vol: 0.06 });
      if (life.kos >= 5) Arcade.flag('turf-trail-five');
    }
    if (by && v) feedLine(`${by === v ? v.name + ' crossed their own trail' : `${by.name} knocked out ${v.name}`}`);
  }

  // ---------- Drawing ----------

  const mapC = document.createElement('canvas');
  mapC.width = GW; mapC.height = GH;
  const mg = mapC.getContext('2d');
  const img = mg.createImageData(GW, GH);
  const rgbCache = {};
  const rgb = hex => { if (!rgbCache[hex]) { const c = Gfx.rgb(hex); rgbCache[hex] = [c[0] ?? c.r, c[1] ?? c.g, c[2] ?? c.b]; } return rgbCache[hex]; };
  let dirty = true;
  function paint(i) {
    const t = trail[i], o = owner[i];
    let c;
    if (t) c = rgb(Gfx.mix(colorFor(t), '#ffffff', 0.45));
    else if (o) c = rgb(colorFor(o));
    else { const x = i % GW, y = (i / GW) | 0; c = (x + y) % 2 ? [36, 42, 58] : [40, 47, 64]; }
    const k = i * 4;
    img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = 255;
    dirty = true;
  }
  function repaintAll() { for (let i = 0; i < N; i++) paint(i); }

  const cam = { x: 0, y: 0 };
  function draw() {
    if (dirty) { mg.putImageData(img, 0, 0); dirty = false; }
    const focus = me && me.alive ? me : null;
    if (focus) {
      const fx_ = (focus.px + (focus.x - focus.px) * focus.lt + 0.5) * CELL, fy = (focus.py + (focus.y - focus.py) * focus.lt + 0.5) * CELL;
      cam.x += (fx_ - W / 2 - cam.x) * 0.15; cam.y += (fy - H / 2 - cam.y) * 0.15;
    }
    cam.x = Math.max(-60, Math.min(GW * CELL - W + 60, cam.x));
    cam.y = Math.max(-60, Math.min(GH * CELL - H + 60, cam.y));
    const off = shaker.offset(6);
    ctx.fillStyle = '#10131c';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(Math.round(-cam.x + off.x), Math.round(-cam.y + off.y));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mapC, 0, 0, GW * CELL, GH * CELL);
    // Cell bevel, just over the visible part.
    const x0 = Math.max(0, Math.floor(cam.x / CELL)), y0 = Math.max(0, Math.floor(cam.y / CELL)), x1 = Math.min(GW, x0 + Math.ceil(W / CELL) + 2), y1 = Math.min(GH, y0 + Math.ceil(H / CELL) + 2);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let y = y0; y < y1; y++) ctx.fillRect(x0 * CELL, y * CELL, (x1 - x0) * CELL, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let x = x0; x < x1; x++) ctx.fillRect(x * CELL, y0 * CELL, 1, (y1 - y0) * CELL);
    ctx.strokeStyle = '#ff5a5f'; ctx.lineWidth = 4;
    ctx.strokeRect(-2, -2, GW * CELL + 4, GH * CELL + 4);
    // Heads.
    for (const p of players.values()) {
      if (!p.alive) continue;
      const x = (p.px + (p.x - p.px) * p.lt) * CELL, y = (p.py + (p.y - p.py) * p.lt) * CELL;
      if (x < cam.x - 40 || x > cam.x + W + 40 || y < cam.y - 40 || y > cam.y + H + 40) continue;
      Gfx.shadow(ctx, x + CELL / 2 + 2, y + CELL / 2 + 4, CELL * 0.7, CELL * 0.4, 0.35);
      ctx.fillStyle = p.dark;
      Gfx.roundRect(ctx, x - 3, y - 3, CELL + 6, CELL + 6, 5); ctx.fill();
      ctx.fillStyle = p.color;
      Gfx.roundRect(ctx, x - 2, y - 4, CELL + 4, CELL + 4, 5); ctx.fill();
      // Eyes look where it's going.
      const [dx, dy] = DIRS[p.dir];
      ctx.fillStyle = '#fff';
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(x + CELL / 2 + dx * 3 - dy * s * 3.5, y + CELL / 2 - 2 + dy * 3 + dx * s * 3.5, 2.6, 0, 6.28); ctx.fill(); }
      Gfx.text(ctx, p === me ? 'You' : p.name, x + CELL / 2, y - 12, { size: 12, color: p === me ? '#fff' : p.light, width: 3 });
    }
    fx.draw(ctx);
    pops.draw(ctx);
    ctx.restore();
    drawHud();
  }

  function drawHud() {
    // Leaderboard.
    const top = [...players.values()].filter(p => p.alive).sort((a, b) => b.cells - a.cells).slice(0, 6);
    Gfx.card(ctx, W - 196, 10, 186, 26 + top.length * 20, { fill: 'rgba(10,12,20,0.72)' });
    Gfx.text(ctx, online ? 'PUBLIC ARENA' : 'ARENA', W - 103, 24, { size: 11, color: '#9aa4b8', stroke: null });
    top.forEach((p, k) => {
      Gfx.text(ctx, `${k + 1}. ${p === me ? 'You' : p.name}`, W - 186, 44 + k * 20, { size: 13, align: 'left', color: p === me ? '#ffd23f' : p.light, stroke: null });
      Gfx.text(ctx, `${pct(p).toFixed(1)}%`, W - 18, 44 + k * 20, { size: 13, align: 'right', color: '#fff', stroke: null });
    });
    if (me && me.alive && !top.includes(me)) Gfx.text(ctx, `You · ${pct(me).toFixed(1)}%`, W - 103, 34 + top.length * 20, { size: 12, color: '#ffd23f', stroke: null });
    // Minimap.
    const mw = 150, mh = mw * GH / GW, mx = W - mw - 12, my = H - mh - 12;
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#000'; ctx.fillRect(mx - 3, my - 3, mw + 6, mh + 6);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mapC, mx, my, mw, mh);
    ctx.globalAlpha = 1;
    if (me && me.alive) { ctx.fillStyle = '#fff'; ctx.fillRect(mx + me.x / GW * mw - 2, my + me.y / GH * mh - 2, 4, 4); }
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1;
    ctx.strokeRect(mx + cam.x / CELL / GW * mw, my + cam.y / CELL / GH * mh, W / CELL / GW * mw, H / CELL / GH * mh);
    // Feed.
    feed.forEach((f, k) => { ctx.globalAlpha = Math.min(1, f.t); Gfx.text(ctx, f.text, 14, H - 20 - k * 18, { size: 12, align: 'left', color: '#dfe6f3', width: 3 }); });
    ctx.globalAlpha = 1;
    if (banner) {
      ctx.globalAlpha = Math.min(1, banner.t / 0.4);
      Gfx.text(ctx, banner.text, W / 2, H * 0.3, { size: 34, color: '#ffd23f', width: 6 });
      Gfx.text(ctx, banner.sub, W / 2, H * 0.3 + 32, { size: 15, color: '#fff', width: 4 });
      ctx.globalAlpha = 1;
    }
    if (paused) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, W, H); }
  }

  let hudT = 0;
  function hud() {
    const $ = id => document.getElementById(id);
    if (!me || !$('land')) return;
    $('land').textContent = `${pct(me).toFixed(1)}%`;
    $('kos').textContent = life ? life.kos : 0;
    $('best').textContent = `${Arcade.load(BEST_KEY, 0).toFixed(1)}%`;
  }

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

  return {
    open,
    get active() { return active; },
    // For the headless checks in tools: not used by the game itself.
    _debug: () => ({ players, me, lobby, owner, trail, simTick, applyWorld, applyFull, runs, rle, unrle, step: update }),
  };
})();
