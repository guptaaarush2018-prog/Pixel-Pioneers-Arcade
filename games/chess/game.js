(() => {
  const W = 600, H = 680;
  const SQ = 66, BX = (W - SQ * 8) / 2, BY = 72;
  const LEVELS = ['Easy', 'Normal', 'Hard'];
  const DEPTH = [1, 2, 3];
  const BASE = [300, 700, 1200];
  const VALUE = { p: 100, n: 310, b: 330, r: 500, q: 900, a: 1250, k: 0 };
  // Crystal Chess: a piece that lands on a crystal levels up. A queen becomes an Amazon (queen + knight).
  const LEVEL_UP = { p: 'n', n: 'b', b: 'r', r: 'q', q: 'a' };
  const CRYSTAL_EVERY = 6, CRYSTAL_MAX = 2;
  // The k-th crystal is due at ply 6k, or 6k + 1 for odd k, so each side gets the first move after
  // half of them. Crystals that appear alternate between Black's half (ranks 5–6) and White's
  // (ranks 3–4). Picking from the whole middle used to favour Black: White moves first and fills
  // its own half sooner, leaving most empty squares on Black's side.
  const spawnAt = k => CRYSTAL_EVERY * k + (k % 2);
  const nextSpawn = ply => {
    let k = Math.max(1, Math.floor(ply / CRYSTAL_EVERY));
    while (spawnAt(k) <= ply) k++;
    return spawnAt(k);
  };
  const START = 'rnbqkbnrpppppppp' + '.'.repeat(32) + 'PPPPPPPPRNBQKBNR';
  const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  const KING = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  const ROOK = [[-1, 0], [1, 0], [0, -1], [0, 1]], BISHOP = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const [LIGHT, DARK, FRAME] = Arcade.equipped('chess-board').colors;

  const HELP = document.getElementById('help').textContent;
  const canvas = document.getElementById('game');
  const ctx = Arcade.setupCanvas(canvas, W, H);
  const ui = Arcade.overlay(document.getElementById('overlay'));
  const $ = id => document.getElementById(id);

  let variant = Arcade.load('chess:variant', 'classic');
  let state = 'menu', mode = null, level = 1, names = ['You', 'Computer'], first = 0;
  let g = null, rep = null, taken = null, sel = -1, hover = -1, last = null, cpuTimer = null, endWhy = '';
  let promoting = null;  // { f, t } while the player picks what a pawn becomes
  // Undo history (one entry per move played), the move list in algebraic notation, and the clocks.
  let history = [], moves = [], undid = false;
  const CLOCKS = { none: null, 10: { base: 600, inc: 0, label: '10 min' }, 5: { base: 300, inc: 0, label: '5 min' }, '3+2': { base: 180, inc: 2, label: '3 + 2' } };
  let clockPick = Arcade.load('chess:clock', 'none');
  if (!(clockPick in CLOCKS)) clockPick = 'none';
  let clock = null, times = null, turnStart = 0;

  // A link from the Lobby names the queue it came from, so match the variant to it.
  const invite = new URLSearchParams(location.search).get('join') || '';
  if (/^pp-chessx-/.test(invite)) variant = 'crystal';
  else if (/^pp-chess-/.test(invite)) variant = 'classic';

  // ---------- Rules ----------
  // b: 64 squares from a8 to h1, '.' empty, uppercase white, lowercase black. A move onto the last rank
  // carries `promo`: the piece the pawn becomes ('q', 'r', 'b' or 'n').

  const colorOf = c => (c === '.' ? null : c < 'a' ? 'w' : 'b');
  const other = c => (c === 'w' ? 'b' : 'w');
  const typeOf = c => c.toLowerCase();
  const as = (col, t) => (col === 'w' ? t.toUpperCase() : t);
  const on = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;

  const fresh = v => ({ b: START.split(''), turn: 'w', castle: 'KQkq', ep: -1, half: 0, ply: 0, crystals: [], spawned: 0, variant: v });

  function attacked(s, sq, by) {
    const r = sq >> 3, c = sq & 7, b = s.b;
    const has = (rr, cc, types) => on(rr, cc) && colorOf(b[rr * 8 + cc]) === by && types.includes(typeOf(b[rr * 8 + cc]));
    const pr = by === 'w' ? r + 1 : r - 1;
    if (has(pr, c - 1, 'p') || has(pr, c + 1, 'p')) return true;
    for (const [dr, dc] of KNIGHT) if (has(r + dr, c + dc, 'na')) return true;
    for (const [dr, dc] of KING) if (has(r + dr, c + dc, 'k')) return true;
    for (const [dirs, types] of [[ROOK, 'rqa'], [BISHOP, 'bqa']]) {
      for (const [dr, dc] of dirs) {
        let rr = r + dr, cc = c + dc;
        while (on(rr, cc)) {
          const p = b[rr * 8 + cc];
          if (p !== '.') {
            if (colorOf(p) === by && types.includes(typeOf(p))) return true;
            break;
          }
          rr += dr; cc += dc;
        }
      }
    }
    return false;
  }

  const kingSq = (s, col) => s.b.indexOf(as(col, 'k'));
  const inCheck = (s, col = s.turn) => attacked(s, kingSq(s, col), other(col));

  function pseudo(s) {
    const out = [], b = s.b, me = s.turn;
    const add = (f, t, extra) => {
      if (typeOf(b[f]) === 'p' && (t < 8 || t >= 56)) for (const promo of 'qrbn') out.push({ f, t, ...extra, promo });
      else out.push({ f, t, ...extra });
    };
    for (let f = 0; f < 64; f++) {
      const p = b[f];
      if (colorOf(p) !== me) continue;
      const r = f >> 3, c = f & 7, t = typeOf(p);
      if (t === 'p') {
        const dir = me === 'w' ? -1 : 1, home = me === 'w' ? 6 : 1;
        const one = f + dir * 8;
        if (on(r + dir, c) && b[one] === '.') {
          add(f, one);
          if (r === home && b[one + dir * 8] === '.') add(f, one + dir * 8, { dbl: true });
        }
        for (const dc of [-1, 1]) {
          if (!on(r + dir, c + dc)) continue;
          const to = (r + dir) * 8 + c + dc;
          if (colorOf(b[to]) === other(me)) add(f, to);
          else if (to === s.ep) add(f, to, { ep: true });
        }
        continue;
      }
      const steps = t === 'n' ? KNIGHT : t === 'k' ? KING : t === 'a' ? KNIGHT : null;
      if (steps) {
        for (const [dr, dc] of steps) {
          if (!on(r + dr, c + dc)) continue;
          const to = (r + dr) * 8 + c + dc;
          if (colorOf(b[to]) !== me) add(f, to);
        }
      }
      const dirs = t === 'r' ? ROOK : t === 'b' ? BISHOP : t === 'q' || t === 'a' ? ROOK.concat(BISHOP) : [];
      for (const [dr, dc] of dirs) {
        let rr = r + dr, cc = c + dc;
        while (on(rr, cc)) {
          const to = rr * 8 + cc;
          if (colorOf(b[to]) === me) break;
          add(f, to);
          if (b[to] !== '.') break;
          rr += dr; cc += dc;
        }
      }
      if (t === 'k') {
        const them = other(me), row = me === 'w' ? 56 : 0;
        const [kSide, qSide] = me === 'w' ? ['K', 'Q'] : ['k', 'q'];
        if (f === row + 4 && !attacked(s, f, them)) {
          if (s.castle.includes(kSide) && b[row + 5] === '.' && b[row + 6] === '.' && !attacked(s, row + 5, them) && !attacked(s, row + 6, them)) add(f, row + 6, { castle: 'k' });
          if (s.castle.includes(qSide) && b[row + 3] === '.' && b[row + 2] === '.' && b[row + 1] === '.' && !attacked(s, row + 3, them) && !attacked(s, row + 2, them)) add(f, row + 2, { castle: 'q' });
        }
      }
    }
    return out;
  }

  // Same on both players' devices, so online games agree on where crystals appear.
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function make(s, m) {
    const b = s.b.slice();
    const p = b[m.f], me = colorOf(p);
    const capture = b[m.t] !== '.' || !!m.ep;
    b[m.t] = p;
    b[m.f] = '.';
    if (m.ep) b[m.t + (me === 'w' ? 8 : -8)] = '.';
    if (m.castle) {
      const row = me === 'w' ? 56 : 0;
      const [from, to] = m.castle === 'k' ? [row + 7, row + 5] : [row, row + 3];
      b[to] = b[from];
      b[from] = '.';
    }
    if (typeOf(p) === 'p' && (m.t < 8 || m.t >= 56)) b[m.t] = as(me, m.promo || 'q');
    let crystals = s.crystals;
    if (crystals.includes(m.t)) {
      crystals = crystals.filter(x => x !== m.t);
      const up = LEVEL_UP[typeOf(b[m.t])];
      if (up) b[m.t] = as(me, up);
    }
    let castle = s.castle;
    for (const [sq, rights] of [[60, 'KQ'], [4, 'kq'], [63, 'K'], [56, 'Q'], [7, 'k'], [0, 'q']]) {
      if (m.f === sq || m.t === sq) for (const x of rights) castle = castle.replace(x, '');
    }
    const n = {
      b, turn: other(me), castle, ep: m.dbl ? (m.f + m.t) / 2 : -1,
      half: typeOf(p) === 'p' || capture ? 0 : s.half + 1, ply: s.ply + 1, crystals, spawned: s.spawned || 0, variant: s.variant,
    };
    const k = Math.floor(n.ply / CRYSTAL_EVERY);
    if (n.variant === 'crystal' && k >= 1 && n.ply === spawnAt(k) && crystals.length < CRYSTAL_MAX) {
      // Black's half and White's half in turn; if that half is full, the other one.
      const half = n.spawned % 2;
      const empty = (from, to) => { const out = []; for (let i = from; i < to; i++) if (b[i] === '.' && !crystals.includes(i)) out.push(i); return out; };
      let spots = half === 0 ? empty(16, 32) : empty(32, 48);
      if (!spots.length) spots = half === 0 ? empty(32, 48) : empty(16, 32);
      if (spots.length) {
        n.crystals = crystals.concat(spots[hash(b.join('') + n.ply) % spots.length]);
        n.spawned++;
      }
    }
    return n;
  }

  // Legal moves with the position each one leads to.
  function children(s) {
    const out = [];
    for (const m of pseudo(s)) {
      const n = make(s, m);
      if (!attacked(n, kingSq(n, s.turn), n.turn)) out.push({ m, n });
    }
    return out;
  }

  function insufficient(s) {
    const rest = s.b.filter(p => p !== '.' && typeOf(p) !== 'k');
    if (!rest.length) return true;
    // In Crystal chess a lone knight or bishop can still level up into a mating piece.
    return s.variant !== 'crystal' && rest.length === 1 && 'nb'.includes(typeOf(rest[0]));
  }

  // null while play goes on, else { winner: 'w' | 'b' | null, why }.
  function result(s, kids = children(s)) {
    if (!kids.length) return inCheck(s) ? { winner: other(s.turn), why: 'Checkmate.' } : { winner: null, why: 'Stalemate.' };
    if (s.half >= 100) return { winner: null, why: 'Fifty moves without a capture or pawn move.' };
    if (insufficient(s)) return { winner: null, why: 'Not enough pieces left to checkmate.' };
    if ((rep.get(key(s)) || 0) >= 3) return { winner: null, why: 'Same position three times.' };
    return null;
  }
  const key = s => s.b.join('') + s.turn + s.castle + s.ep + s.crystals.join(',');

  // ---------- Computer ----------

  function evaluate(s) {
    let v = 0;
    for (let i = 0; i < 64; i++) {
      const p = s.b[i];
      if (p === '.') continue;
      const t = typeOf(p), sign = colorOf(p) === 'w' ? 1 : -1;
      const r = i >> 3, c = i & 7;
      const centre = 3.5 - Math.max(Math.abs(r - 3.5), Math.abs(c - 3.5));
      let x = VALUE[t];
      if (t === 'p') x += (sign > 0 ? 6 - r : r - 1) * 8 + (c >= 2 && c <= 5 ? 6 : 0);
      else if (t === 'n' || t === 'b') x += centre * 10;
      else if (t === 'k') x += s.ply < 40 ? (r === (sign > 0 ? 7 : 0) ? 15 : -15) : centre * 6;
      else x += centre * 3;
      v += sign * x;
    }
    // A piece next to a crystal is worth a little more.
    for (const cr of s.crystals) {
      for (const [dr, dc] of KING) {
        const r = (cr >> 3) + dr, c = (cr & 7) + dc;
        if (on(r, c) && s.b[r * 8 + c] !== '.') v += colorOf(s.b[r * 8 + c]) === 'w' ? 12 : -12;
      }
    }
    return s.turn === 'w' ? v : -v;
  }

  // Captures (best victim, cheapest attacker) and crystal grabs first, so alpha-beta cuts sooner.
  const gain = (s, m) => (s.b[m.t] !== '.' ? VALUE[typeOf(s.b[m.t])] * 10 - VALUE[typeOf(s.b[m.f])] : 0) + (m.ep ? 900 : 0) + (s.crystals.includes(m.t) ? 1500 : 0) + (m.promo ? VALUE[m.promo] * 10 : 0);
  const order = (s, kids) => kids.sort((a, b) => gain(s, b.m) - gain(s, a.m));
  const sorted = (s, moves) => moves.map(m => [gain(s, m), m]).sort((a, b) => b[0] - a[0]).map(x => x[1]);

  // The search only checks a move's legality once it gets to it, since most branches are cut first.
  function quiesce(s, alpha, beta, depth) {
    const stand = evaluate(s);
    if (depth === 0 || stand >= beta) return stand;
    alpha = Math.max(alpha, stand);
    const loud = pseudo(s).filter(m => s.b[m.t] !== '.' || m.ep || s.crystals.includes(m.t));
    for (const m of sorted(s, loud)) {
      const n = make(s, m);
      if (attacked(n, kingSq(n, s.turn), n.turn)) continue;
      const v = -quiesce(n, -beta, -alpha, depth - 1);
      if (v >= beta) return v;
      alpha = Math.max(alpha, v);
    }
    return alpha;
  }

  function search(s, depth, alpha, beta) {
    if (s.half >= 100) return 0;
    if (depth === 0) return quiesce(s, alpha, beta, 3);
    let best = -Infinity, any = false;
    for (const m of sorted(s, pseudo(s))) {
      const n = make(s, m);
      if (attacked(n, kingSq(n, s.turn), n.turn)) continue;
      any = true;
      const v = -search(n, depth - 1, -beta, -alpha);
      best = Math.max(best, v);
      alpha = Math.max(alpha, v);
      if (alpha >= beta) break;
    }
    if (!any) return inCheck(s) ? -100000 - depth : 0;
    return best;
  }

  function cpuMove() {
    const kids = order(g, children(g));
    if (level === 0 && Math.random() < 0.3) return Arcade.pick(kids).m;
    const scored = kids.map(({ m, n }) => ({ m, v: -search(n, DEPTH[level] - 1, -Infinity, Infinity) + Math.random() * (level === 2 ? 4 : 15) }));
    return scored.reduce((a, b) => (b.v > a.v ? b : a)).m;
  }

  function scheduleCpu() {
    clearTimeout(cpuTimer);
    if (mode !== 'cpu' || state !== 'playing' || playerOf(g.turn) !== 1) return;
    cpuTimer = setTimeout(() => {
      if (state === 'playing' && playerOf(g.turn) === 1) apply(cpuMove(), 1);
    }, 350);
  }

  // ---------- Move list ----------

  const sqName = i => 'abcdefgh'[i & 7] + (8 - (i >> 3));
  // Standard algebraic notation, e.g. Nbd2, exd5, e8=N+, O-O. A ◆ marks a crystal grab.
  function san(s, m, kids, n, nKids) {
    const p = s.b[m.f], t = typeOf(p);
    const capture = s.b[m.t] !== '.' || m.ep;
    let out;
    if (m.castle) out = m.castle === 'k' ? 'O-O' : 'O-O-O';
    else if (t === 'p') out = (capture ? 'abcdefgh'[m.f & 7] + 'x' : '') + sqName(m.t) + (m.promo ? '=' + m.promo.toUpperCase() : '');
    else {
      const rivals = [...new Set(kids.filter(k => k.m.t === m.t && k.m.f !== m.f && s.b[k.m.f] === p).map(k => k.m.f))];
      let dis = '';
      if (rivals.length) {
        if (!rivals.some(f => (f & 7) === (m.f & 7))) dis = 'abcdefgh'[m.f & 7];
        else if (!rivals.some(f => f >> 3 === m.f >> 3)) dis = String(8 - (m.f >> 3));
        else dis = sqName(m.f);
      }
      out = t.toUpperCase() + dis + (capture ? 'x' : '') + sqName(m.t);
    }
    if (s.crystals.includes(m.t)) out += '◆';
    return out + (inCheck(n) ? (nKids.length ? '+' : '#') : '');
  }

  function renderMoves() {
    const el = $('moves');
    const pairs = [];
    for (let i = 0; i < moves.length; i += 2) pairs.push(`<span><b>${i / 2 + 1}.</b> ${moves[i]}${moves[i + 1] ? ` ${moves[i + 1]}` : ''}</span>`);
    el.innerHTML = pairs.join(' ') || '<span class="muted">Moves will show up here.</span>';
    el.scrollLeft = el.scrollWidth;
  }

  // ---------- Flow ----------

  // Whoever opens the round plays white.
  const playerOf = col => (col === 'w' ? first : 1 - first);
  const viewer = () => (mode === 'online' ? Match.me : mode === 'cpu' ? 0 : playerOf(g.turn));
  const myColor = () => (mode === 'puzzle' ? pz.color : mode === 'local' ? 'w' : playerOf('w') === viewer() ? 'w' : 'b');

  // `ms`: the mover's clock as their device reported it (online moves only).
  function apply(m, p, ms) {
    if (state !== 'playing' || p !== playerOf(g.turn)) return false;
    const options = children(g);
    const pick = options.find(k => k.m.f === m.f && k.m.t === m.t && (k.m.promo || '') === (m.promo || ''));
    if (!pick) return false;
    const before = g;
    history.push({ g: before, taken: { w: taken.w.slice(), b: taken.b.slice() }, last, times: times && { ...times } });
    if (clock) {
      const now = performance.now();
      times[before.turn] = typeof ms === 'number' ? ms : times[before.turn] - (now - turnStart) + clock.inc * 1000;
      turnStart = now;
    }
    const victim = before.b[pick.m.t] !== '.' ? before.b[pick.m.t] : pick.m.ep ? as(other(before.turn), 'p') : null;
    if (victim) taken[before.turn].push(victim);
    const crystal = before.crystals.includes(pick.m.t);
    g = pick.n;
    rep.set(key(g), (rep.get(key(g)) || 0) + 1);
    last = pick.m;
    sel = -1;
    promoting = null;
    if (crystal && typeOf(g.b[pick.m.t]) === 'a' && (mode === 'local' || p === viewer())) Arcade.flag('chess-amazon');
    const kids = children(g);
    moves.push(san(before, pick.m, options, g, kids));
    renderMoves();
    if (crystal) Arcade.tone({ freq: 700, to: 1400, dur: 0.22, type: 'triangle', vol: 0.05 });
    else if (inCheck(g)) Arcade.tone({ freq: 520, to: 880, dur: 0.14, type: 'square', vol: 0.04 });
    else Arcade.tone(victim ? { freq: 240, to: 120, dur: 0.1, type: 'square', vol: 0.05 } : { freq: 420, dur: 0.04, vol: 0.03 });
    updateHud();
    const r = result(g, kids);
    if (r) end(r.winner === null ? -1 : playerOf(r.winner), r.why);
    else scheduleCpu();
    return true;
  }

  function end(winner, why) {
    clearTimeout(cpuTimer);
    state = 'over';
    endWhy = why;
    const me = viewer();
    if (winner === me && winner !== -1 && mode !== 'local' && variant === 'crystal') Arcade.flag('chess-crystal');
    const material = taken[first === 0 ? 'w' : 'b'].reduce((t, p) => t + VALUE[typeOf(p)], 0);
    updateHud();
    const full = winner === 0 ? BASE[level] + Math.max(0, 200 - g.ply * 2) : winner === -1 ? Math.round(BASE[level] / 4) : Math.round(material / 10);
    setTimeout(() => Match.over({
      winner,
      score: undid ? Math.round(full / 2) : full,
      practice: undid,
      lines: [why, `${variant === 'crystal' ? 'Crystal' : 'Classic'} chess · ${Math.ceil(g.ply / 2)} moves${clock ? ` · ${clock.label}` : ''}`,
        ...(undid ? ['You took moves back, so this counts as practice: half score, no achievements.'] : [])],
    }), 900);
  }

  // Takes back your last move (and the computer's reply). Not online, and a game with take-backs
  // doesn't count towards the computer achievements.
  function undo() {
    if (state !== 'playing' || mode === 'online' || !history.length) return;
    clearTimeout(cpuTimer);
    do {
      rep.set(key(g), (rep.get(key(g)) || 1) - 1);
      const h = history.pop();
      g = h.g;
      taken = h.taken;
      last = h.last;
      if (h.times) times = h.times;
      moves.pop();
    } while (mode === 'cpu' && history.length && playerOf(g.turn) !== 0);
    turnStart = performance.now();
    sel = -1;
    promoting = null;
    if (mode === 'cpu') undid = true;
    renderMoves();
    updateHud();
    scheduleCpu();
  }

  function resign() {
    if (state !== 'playing') return;
    const p = mode === 'local' ? playerOf(g.turn) : viewer();
    Match.move({ resign: 1 });
    end(1 - p, `${mode === 'local' ? names[p] : 'You'} resigned.`);
  }

  // ---------- Puzzles ----------
  // Bank rows (puzzles.js): [fen, 'e2e4 e7e5 ...', theme, rating]. The solver moves first and their
  // moves are the 1st, 3rd, ... The bank is checked by tools/chess-puzzles/verify.js with this file's rules.

  const PUZ = (window.CHESS_PUZZLES || []).map((r, id) => ({ id, fen: r[0], sol: r[1].split(' '), theme: r[2], rating: r[3] }));
  const THEME_NAME = { mate1: 'Mate in 1', mate2: 'Mate in 2', mate3: 'Mate in 3', fork: 'Fork', pin: 'Pin', skewer: 'Skewer', discovered: 'Discovered attack' };
  const RUSH_MS = 180000, STRIKES = 3, HINT_COST_MS = 5000;
  const sqIdx = n => (8 - +n[1]) * 8 + 'abcdefgh'.indexOf(n[0]);
  const uci = m => sqName(m.f) + sqName(m.t) + (m.promo || '');

  const fx = { parts: Gfx.particles(400), floats: Gfx.floaters(), shake: Gfx.shaker() };
  const progDefaults = () => ({ rating: 800, played: 0, solved: 0, streak: 0, bestStreak: 0, done: [], recent: [], rushBest: 0, dayStreak: 0, lastDay: '', dailyDay: '', dailyOk: false });
  const prog = { ...progDefaults(), ...Arcade.load('chess:puzzles', {}) };
  const saveProg = () => Arcade.save('chess:puzzles', prog);
  let pz = null;      // the puzzle on the board: { p, kind, color, step, left, failed, hint, locked, solved, msg, flash, delta }
  let run = null;     // a Puzzle Rush in progress: { start, penalty, strikes, solved, used, over }
  let anim = null;    // the piece sliding to its square

  const dayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  const dayBefore = key => { const [y, m, d] = key.split('-').map(Number); const t = new Date(y, m - 1, d - 1); return `${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`; };

  function fenState(fen) {
    const [place, turn, castle, ep] = fen.split(' ');
    const s = fresh('classic');
    s.b = [];
    for (const row of place.split('/')) for (const ch of row) { if (/\d/.test(ch)) for (let i = 0; i < +ch; i++) s.b.push('.'); else s.b.push(ch); }
    s.turn = turn;
    s.castle = castle === '-' ? '' : castle;
    s.ep = ep && ep !== '-' ? sqIdx(ep) : -1;
    return s;
  }

  // Can the side to move force mate within n of its own moves? (Used to accept any correct mating move.)
  function canMate(s, n) {
    for (const { n: ns } of children(s)) {
      const k = children(ns);
      if (!k.length) { if (inCheck(ns)) return true; continue; }
      if (n > 1 && k.every(x => canMate(x.n, n - 1))) return true;
    }
    return false;
  }
  const mateAfter = (ns, left) => { const k = children(ns); return !k.length ? inCheck(ns) : left > 0 && k.every(x => canMate(x.n, left)); };
  // The defence that lasts longest.
  function longestDefence(ns, left) {
    let pick = null, len = -1;
    for (const k of children(ns)) {
      let l = 1;
      while (l < left && !canMate(k.n, l)) l++;
      if (l > len) { len = l; pick = k; }
    }
    return pick;
  }

  const isMatePuzzle = () => /^mate/.test(pz.p.theme);
  // The move the solver should play now, as a game move.
  function solutionMove() {
    const stored = pz.onPath ? children(g).find(k => uci(k.m) === pz.p.sol[pz.step]) : null;
    if (stored) return stored.m;
    return (children(g).find(k => mateAfter(k.n, pz.left - 1)) || children(g)[0]).m;
  }

  const expected = (r, k) => 1 / (1 + Math.pow(10, (r - k) / 400));
  // Rating moves like Elo against the puzzle's own rating. Rush counts for half.
  function rateChange(result) {
    const k = (prog.played < 20 ? 40 : 24) * (pz.kind === 'rush' ? 0.5 : 1);
    let d = Math.round(k * (result - expected(pz.p.rating, prog.rating)));
    if (result === 1 && pz.hintUsed) d = Math.max(1, Math.floor(d / 2));
    d = Math.max(400 - prog.rating, d);
    prog.rating += d;
    pz.delta += d;
    return d;
  }

  function pick(kind) {
    const recent = new Set(prog.recent);
    if (kind === 'rush') {
      const target = Math.min(1900, 600 + run.used.size * 70);
      const pool = PUZ.filter(p => !run.used.has(p.id)).sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target)).slice(0, 6);
      return Arcade.pick(pool.length ? pool : PUZ);
    }
    const done = new Set(prog.done);
    const pool = PUZ.filter(p => !recent.has(p.id)).map(p => ({ p, w: Math.abs(p.rating - prog.rating - 40) + (done.has(p.id) ? 220 : 0) + Math.random() * 160 }));
    pool.sort((a, b) => a.w - b.w);
    return (pool[0] || { p: Arcade.pick(PUZ) }).p;
  }
  const dailyPuzzle = () => {
    const mid = PUZ.filter(p => p.rating >= 800 && p.rating <= 1500);
    const list = mid.length > 20 ? mid : PUZ;
    return list[hash('chess-daily:' + dayKey()) % list.length];
  };

  function hub(note = '') {
    leavePuzzle();
    const today = dayKey();
    const dailyDone = prog.dailyDay === today;
    ui.show({
      title: 'Puzzles',
      html: `<p class="big">${prog.rating}</p><p class="muted-note">Puzzle rating · ${prog.solved} solved · best streak ${prog.bestStreak}${prog.dayStreak ? ` · ${prog.dayStreak}-day daily streak` : ''}</p>
        <div class="menu">
          <button class="btn" type="button" data-puz="daily">Daily puzzle${dailyDone ? (prog.dailyOk ? ' (solved today)' : ' (tried today)') : ''}</button>
          <button class="btn" type="button" data-puz="rush">Puzzle Rush · 3:00, 3 strikes${prog.rushBest ? ` · best ${prog.rushBest}` : ''}</button>
          <button class="btn secondary" type="button" data-puz="train">Practice at your rating</button>
          <button class="btn secondary" type="button" data-puz="back">Back</button>
        </div>
        <p class="muted-note">${PUZ.length} puzzles: mates, forks, pins, skewers and discovered attacks.${note ? ' ' + note : ''}</p>`,
      button: null,
      onRender: panel => panel.querySelectorAll('[data-puz]').forEach(b => b.addEventListener('click', () => {
        const k = b.dataset.puz;
        if (k === 'back') return Match.menu();
        if (k === 'rush') return startRush();
        startPuzzle(k === 'daily' ? dailyPuzzle() : pick('train'), k);
      })),
    });
  }

  function leavePuzzle() {
    pz = null; run = null; anim = null;
    mode = null; state = 'menu'; g = null; sel = -1; last = null; promoting = null;
    fx.parts.clear(); fx.floats.list.length = 0;
    $('moves').style.display = '';
    $('help').textContent = HELP;
    for (const id of ['hint', 'next', 'pzmenu']) $(id).hidden = true;
    $('lbl-material').textContent = 'Material';
    $('lbl-turn').textContent = 'Turn';
  }

  function startRush() {
    leavePuzzle();
    run = { start: performance.now(), penalty: 0, strikes: 0, solved: 0, used: new Set(), over: false };
    startPuzzle(pick('rush'), 'rush');
  }
  const rushLeft = () => Math.max(0, RUSH_MS - (performance.now() - run.start) - run.penalty);

  function startPuzzle(p, kind) {
    clearTimeout(cpuTimer);
    const s = fenState(p.fen);
    mode = 'puzzle'; state = 'puzzle';
    g = s; rep = new Map(); taken = { w: [], b: [] }; history = []; moves = []; clock = null; times = null; endWhy = '';
    sel = -1; last = null; promoting = null; anim = null;
    if (run) run.used.add(p.id);
    pz = { p, kind, color: s.turn, step: 0, left: Math.ceil(p.sol.length / 2), onPath: true, failed: false, hint: 0, locked: false, solved: false, msg: null, flash: null, delta: 0, at: performance.now() };
    prog.recent = [p.id].concat(prog.recent).slice(0, 12);
    $('moves').style.display = 'none';
    $('help').textContent = 'Click a piece, then a highlighted square. H shows a hint. Enter or N moves on once you have solved it.';
    ui.hide();
    updateHud();
  }

  function note(text, color, ms = 1600) { pz.msg = { text, color, until: performance.now() + ms, at: performance.now() }; }

  // Plays a move on the board with a slide, a sound and a little burst when it takes something.
  function glide(k) {
    const before = g, cap = before.b[k.m.t] !== '.' || k.m.ep;
    anim = { f: k.m.f, t: k.m.t, at: performance.now(), dur: 230, piece: before.b[k.m.f] };
    g = k.n;
    last = k.m;
    if (cap) {
      const [x, y] = sqPos(k.m.t);
      fx.parts.burst(12, () => ({ x: x + SQ / 2, y: y + SQ / 2, vx: Gfx.rand(-150, 150), vy: Gfx.rand(-170, 60), g: 0, life: Gfx.rand(0.3, 0.55), size: Gfx.rand(2, 4), color: Arcade.pick(['#ffd166', '#f6f2e7', '#ff8a5c']), shape: 'square', spin: Gfx.rand(-9, 9) }));
      fx.shake.add(0.12);
    }
    if (inCheck(g)) Arcade.tone({ freq: 520, to: 880, dur: 0.14, type: 'square', vol: 0.04 });
    else Arcade.tone(cap ? { freq: 240, to: 120, dur: 0.1, type: 'square', vol: 0.05 } : { freq: 420, dur: 0.05, vol: 0.035 });
  }

  function puzzleMove(m) {
    if (!pz || pz.locked || pz.solved || state !== 'puzzle') return;
    const k = children(g).find(x => x.m.f === m.f && x.m.t === m.t && (x.m.promo || '') === (m.promo || ''));
    if (!k) return;
    sel = -1;
    const stored = pz.onPath && uci(k.m) === pz.p.sol[pz.step];
    const ok = isMatePuzzle() ? mateAfter(k.n, pz.left - 1) : stored;
    if (!ok) return wrong(k);
    const tok = pz;
    pz.hint = 0;
    pz.hintShown = 0;
    glide(k);
    if (!stored) pz.onPath = false;
    pz.left--;
    if (pz.left === 0) return solved();
    pz.locked = true;
    setTimeout(() => {
      if (pz !== tok) return;
      let reply = pz.onPath ? children(g).find(x => uci(x.m) === pz.p.sol[pz.step + 1]) : null;
      if (!reply) reply = longestDefence(g, pz.left);
      glide(reply);
      pz.step += 2;
      pz.hintShown = 0;
      pz.locked = false;
      updateHud();
    }, 430);
  }

  function wrong(k) {
    const at = performance.now();
    pz.flash = { sq: k.m.t, at };
    fx.shake.add(0.45);
    Arcade.tone({ freq: 200, to: 110, dur: 0.22, type: 'sawtooth', vol: 0.05 });
    if (!pz.failed) {
      pz.failed = true;
      prog.streak = 0;
      prog.played++;
      const d = rateChange(0);
      const [x, y] = sqPos(k.m.t);
      fx.floats.add(`${d}`, x + SQ / 2, y, { color: '#ff7a7a', size: 22 });
      saveProg();
      if (run) {
        run.strikes++;
        pz.locked = true;
        pz.hint = 2;
        note(run.strikes >= STRIKES ? 'Third strike' : `Strike ${run.strikes} of ${STRIKES}`, '#ff7a7a', 1000);
        const tok = pz;
        setTimeout(() => {
          if (pz !== tok) return;
          if (run.strikes >= STRIKES) endRush('strikes'); else startPuzzle(pick('rush'), 'rush');
        }, 1000);
      } else note('Not that one. Try again, or use the hint.', '#ff7a7a');
    } else note('Not that one.', '#ff7a7a');
    updateHud();
  }

  function solved() {
    const now = performance.now();
    pz.solved = true;
    pz.locked = true;
    pz.solvedAt = now;
    let d = 0;
    if (!pz.failed) {
      prog.played++;
      prog.streak++;
      prog.bestStreak = Math.max(prog.bestStreak, prog.streak);
      d = rateChange(1);
    }
    if (!prog.done.includes(pz.p.id)) prog.done.push(pz.p.id);
    prog.solved++;
    if (pz.kind === 'daily') {
      const today = dayKey();
      if (prog.dailyDay !== today) {
        prog.dayStreak = prog.lastDay === dayBefore(today) ? prog.dayStreak + 1 : 1;
        prog.lastDay = today;
        prog.dailyDay = today;
        prog.dailyOk = true;
        Arcade.flag('chess-daily-puzzle');
      }
    }
    if (prog.solved >= 25) Arcade.flag('chess-puzzle-25');
    if (run) run.solved++;
    saveProg();
    // Celebration: a chord, confetti from the mating square, a glowing frame and a banner.
    [523, 659, 784, 1047].forEach((f, i) => Arcade.tone({ freq: f, dur: 0.16, type: 'triangle', vol: 0.05, delay: i * 0.07 }));
    const [x, y] = sqPos(last ? last.t : 27);
    const cols = ['#7dffb0', '#ffd166', '#6ab7ff', '#ff8ad8', '#ffffff'];
    fx.parts.burst(60, () => { const a = Gfx.rand(0, 6.28), v = Gfx.rand(80, 340); return { x: x + SQ / 2, y: y + SQ / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 90, g: 0, drag: 1.4, life: Gfx.rand(0.7, 1.3), size: Gfx.rand(3, 6), color: Arcade.pick(cols), shape: 'chip', spin: Gfx.rand(-12, 12) }; });
    fx.shake.add(0.2);
    if (d) fx.floats.add(`+${d}`, W / 2 + 120, BY + SQ * 8 + 6, { color: '#7dffb0', size: 24, life: 1.3, rise: 40 });
    if (pz.kind === 'daily' || pz.kind === 'train') {
    }
    if (run) {
      const tok = pz;
      setTimeout(() => { if (pz === tok && !run.over) startPuzzle(pick('rush'), 'rush'); }, 1000);
    }
    updateHud();
  }

  function nextPuzzle() {
    if (!pz || state !== 'puzzle') return;
    if (pz.kind === 'rush') return;
    if (pz.kind === 'daily') return hub();
    if (!pz.solved && !pz.failed) {   // skipping an unsolved puzzle counts as a miss
      pz.failed = true; prog.streak = 0; prog.played++; rateChange(0); saveProg();
    }
    startPuzzle(pick('train'), 'train');
  }

  function showHint() {
    if (!pz || state !== 'puzzle' || pz.solved || pz.locked) return;
    pz.hint = 1;
    pz.hintUsed = true;
    pz.hintShown = (pz.hintShown || 0) + 1;
    if (pz.hintShown === 1 && run) { run.penalty += HINT_COST_MS; fx.floats.add('-5s', W / 2, 46, { color: '#ffd166', size: 18 }); }
    Arcade.tone({ freq: 880, to: 1175, dur: 0.12, type: 'triangle', vol: 0.04 });
    updateHud();
  }

  function endRush(why) {
    if (!run || run.over) return;
    run.over = true;
    state = 'over';
    pz.locked = true;
    const n = run.solved;
    const newBest = n > prog.rushBest;
    if (newBest) prog.rushBest = n;
    saveProg();
    if (n >= 15) Arcade.flag('chess-rush-15');
    updateHud();
    setTimeout(() => Arcade.finish(ui, {
      score: n * 100,
      title: why === 'time' ? "Time's up" : 'Three strikes',
      lines: [`${n} puzzle${n === 1 ? '' : 's'} solved in Puzzle Rush`, newBest && n ? 'New Rush record!' : `Rush record: ${prog.rushBest}`],
      button: 'Rush again',
      onAction: startRush,
      html: '<div class="menu"><button class="btn secondary" type="button" data-puz-hub>Puzzle menu</button></div>',
    }), 700);
  }
  document.getElementById('overlay').addEventListener('click', e => { if (e.target.closest('[data-puz-hub]')) hub(); });
  $('hint').addEventListener('click', showHint);
  $('next').addEventListener('click', nextPuzzle);
  $('pzmenu').addEventListener('click', () => { if (run && !run.over) endRush('quit'); else hub(); });
  window.addEventListener('keydown', e => {
    if (mode !== 'puzzle' || !ui || !document.getElementById('overlay').hidden || e.ctrlKey || e.metaKey) return;
    if (e.key === 'h' || e.key === 'H') showHint();
    else if ((e.key === 'n' || e.key === 'N' || e.key === 'Enter' || e.key === ' ') && pz && pz.solved) { e.preventDefault(); nextPuzzle(); }
  });

  // ---- drawing ----
  function flame(x, y, s, hot) {
    ctx.fillStyle = hot ? '#ff7a2e' : '#7b8190';
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.bezierCurveTo(x + s * 0.95, y - s * 0.1, x + s * 0.75, y + s * 0.85, x, y + s * 0.9);
    ctx.bezierCurveTo(x - s * 0.85, y + s * 0.85, x - s * 0.85, y - s * 0.05, x - s * 0.25, y - s * 0.55);
    ctx.bezierCurveTo(x - s * 0.15, y - s * 0.3, x - s * 0.05, y - s * 0.5, x, y - s);
    ctx.fill();
    ctx.fillStyle = hot ? '#ffd166' : '#a2a8b5';
    ctx.beginPath();
    ctx.moveTo(x, y - s * 0.2);
    ctx.bezierCurveTo(x + s * 0.45, y + s * 0.2, x + s * 0.4, y + s * 0.75, x, y + s * 0.75);
    ctx.bezierCurveTo(x - s * 0.4, y + s * 0.75, x - s * 0.4, y + s * 0.25, x, y - s * 0.2);
    ctx.fill();
  }

  function arrow(f, t, color) {
    const [x1, y1] = sqPos(f), [x2, y2] = sqPos(t);
    const ax = x1 + SQ / 2, ay = y1 + SQ / 2, bx = x2 + SQ / 2, by = y2 + SQ / 2;
    const a = Math.atan2(by - ay, bx - ax), len = Math.hypot(bx - ax, by - ay) - 14;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(a);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -5); ctx.lineTo(len - 16, -5); ctx.lineTo(len - 16, -13); ctx.lineTo(len + 6, 0); ctx.lineTo(len - 16, 13); ctx.lineTo(len - 16, 5); ctx.lineTo(0, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Under the pieces: hint ring and wrong-move flash.
  function puzzleUnder(now) {
    if (!pz) return;
    if (pz.hint && !pz.solved) {
      const m = solutionMove();
      const [x, y] = sqPos(m.f);
      const pulse = 0.5 + 0.5 * Math.sin(now / 160);
      ctx.fillStyle = `rgba(125,255,176,${0.28 + pulse * 0.25})`;
      ctx.fillRect(x, y, SQ, SQ);
      if (pz.hintShown > 1 || pz.hint > 1) {
        const [tx, ty] = sqPos(m.t);
        ctx.fillStyle = `rgba(125,255,176,${0.2 + pulse * 0.2})`;
        ctx.fillRect(tx, ty, SQ, SQ);
      }
    }
    if (pz.flash && now - pz.flash.at < 500) {
      const [x, y] = sqPos(pz.flash.sq);
      ctx.fillStyle = `rgba(255,70,70,${0.6 * (1 - (now - pz.flash.at) / 500)})`;
      ctx.fillRect(x, y, SQ, SQ);
    }
  }

  // Over the pieces: hint arrow, glowing frame, particles.
  function puzzleOver(now, dt) {
    if (!pz) return;
    if (pz.hint && !pz.solved && (pz.hintShown > 1 || pz.hint > 1)) { const m = solutionMove(); arrow(m.f, m.t, 'rgba(125,255,176,0.8)'); }
    if (pz.solved) {
      const e = (now - pz.solvedAt) / 1000, glow = 0.55 + 0.35 * Math.sin(e * 6);
      ctx.save();
      ctx.shadowColor = '#7dffb0';
      ctx.shadowBlur = 22 * glow;
      ctx.strokeStyle = `rgba(125,255,176,${0.5 + glow * 0.4})`;
      ctx.lineWidth = 5;
      ctx.strokeRect(BX - 7, BY - 7, SQ * 8 + 14, SQ * 8 + 14);
      ctx.restore();
      // A bright sweep that runs over the board once.
      if (e < 0.7) {
        const sx = BX - 80 + (SQ * 8 + 160) * (e / 0.7);
        const gr = ctx.createLinearGradient(sx - 60, 0, sx + 60, 0);
        gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.28)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(BX, BY, SQ * 8, SQ * 8);
      }
    }
    fx.parts.update(dt);
    fx.parts.draw(ctx);
    fx.floats.update(dt);
    fx.floats.draw(ctx);
  }

  // Header (above the board) and the message strip (below it).
  function puzzleHeader(now) {
    const mate = isMatePuzzle();
    ctx.textAlign = 'center';
    Gfx.text(ctx, `${pz.color === 'w' ? 'White' : 'Black'} to move · ${mate ? THEME_NAME[pz.p.theme] : 'win material'}`, W / 2, 20, { size: 15, color: pz.color === 'w' ? '#f6f2e7' : '#aab2c0', stroke: null, weight: 700 });
    // Streak flame (left).
    const pulse = pz.solved && !pz.failed ? 1 + 0.18 * Math.max(0, Math.sin((now - pz.solvedAt) / 90)) * Math.max(0, 1 - (now - pz.solvedAt) / 900) : 1;
    flame(BX + 14, 52, 11 * pulse, prog.streak > 0);
    Gfx.text(ctx, `${prog.streak}`, BX + 30, 52, { size: 18, color: prog.streak > 0 ? '#ffb066' : '#7b8190', stroke: null, align: 'left' });
    if (run) {
      const left = rushLeft(), frac = left / RUSH_MS;
      const bx = BX + 76, bw = SQ * 8 - 76 - 120;
      Gfx.roundRect(ctx, bx, 44, bw, 14, 7);
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fill();
      Gfx.roundRect(ctx, bx, 44, Math.max(10, bw * frac), 14, 7);
      ctx.fillStyle = frac > 0.33 ? '#59d98e' : frac > 0.12 ? '#ffc53d' : '#ff5d5d';
      ctx.fill();
      const secs = Math.ceil(left / 1000);
      Gfx.text(ctx, `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, bx + bw / 2, 51.5, { size: 12, color: '#fff', stroke: 'rgba(0,0,0,0.5)', width: 3 });
      for (let i = 0; i < STRIKES; i++) {
        const x = BX + SQ * 8 - 100 + i * 24, hit = i < run.strikes;
        ctx.fillStyle = hit ? '#ff5d5d' : 'rgba(255,255,255,0.12)';
        Gfx.roundRect(ctx, x, 42, 20, 20, 5);
        ctx.fill();
        if (hit) Gfx.text(ctx, '×', x + 10, 52, { size: 20, color: '#fff', stroke: null });
      }
      Gfx.text(ctx, `${run.solved}`, BX + SQ * 8 - 12, 52, { size: 20, color: '#7dffb0', stroke: null, align: 'right' });
    } else {
      Gfx.text(ctx, pz.kind === 'daily' ? `Daily puzzle · ${dayKey()}` : 'Practice', W / 2, 52, { size: 13, color: '#8d94a1', stroke: null, weight: 600 });
      Gfx.text(ctx, `Rating ${prog.rating}`, BX + SQ * 8, 52, { size: 14, color: '#cfd5e2', stroke: null, align: 'right', weight: 700 });
    }
    // Strip under the board.
    const y = BY + SQ * 8 + 30;
    if (pz.solved) {
      const e = (now - pz.solvedAt) / 1000, k = Gfx.ease.outBack(Math.min(1, e / 0.35));
      ctx.save();
      ctx.translate(W / 2, y);
      ctx.scale(0.6 + 0.4 * k, 0.6 + 0.4 * k);
      Gfx.text(ctx, pz.failed ? 'Solved' : 'SOLVED!', 0, -2, { size: 34, color: '#7dffb0', width: 6 });
      ctx.restore();
      Gfx.text(ctx, `${THEME_NAME[pz.p.theme]}${pz.hintUsed ? ' · hint used' : ''}${pz.delta ? ` · rating ${pz.delta > 0 ? '+' : ''}${pz.delta}` : ''}`, W / 2, y + 24, { size: 13, color: '#cfd5e2', stroke: null, weight: 600 });
    } else if (pz.msg && now < pz.msg.until) {
      Gfx.text(ctx, pz.msg.text, W / 2, y + 6, { size: 18, color: pz.msg.color, width: 4 });
    } else {
      Gfx.text(ctx, run ? 'Solve as many as you can' : `Puzzle rating ${pz.p.rating}`, W / 2, y + 6, { size: 13, color: '#8d94a1', stroke: null, weight: 600 });
    }
  }

  function variantRow(panel) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<button class="btn" type="button" data-v="classic">Classic</button><button class="btn" type="button" data-v="crystal">Crystal</button>`;
    const note = document.createElement('p');
    note.className = 'muted-note';
    const paint = () => {
      row.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('secondary', b.dataset.v !== variant));
      note.textContent = variant === 'crystal'
        ? 'Crystal: every 3 turns a crystal appears mid-board. Move onto it to level that piece up: pawn → knight → bishop → rook → queen → Amazon (queen + knight).'
        : 'Classic: the regular rules, castling and en passant included.';
    };
    row.querySelectorAll('[data-v]').forEach(b => b.addEventListener('click', () => {
      variant = b.dataset.v;
      Arcade.save('chess:variant', variant);
      paint();
    }));
    paint();
    const clocks = document.createElement('div');
    clocks.className = 'row clock-row';
    // Listed in this order on purpose: number-like keys would otherwise sort first.
    clocks.innerHTML = ['none', '10', '5', '3+2'].map(id => `<button class="btn" type="button" data-clock="${id}">${CLOCKS[id] ? CLOCKS[id].label : 'Untimed'}</button>`).join('');
    const paintClocks = () => clocks.querySelectorAll('[data-clock]').forEach(b => b.classList.toggle('secondary', b.dataset.clock !== clockPick));
    clocks.querySelectorAll('[data-clock]').forEach(b => b.addEventListener('click', () => {
      clockPick = b.dataset.clock;
      Arcade.save('chess:clock', clockPick);
      paintClocks();
    }));
    paintClocks();
    const menu = panel.querySelector('.menu');
    const puz = document.createElement('button');
    puz.className = 'btn';
    puz.type = 'button';
    puz.textContent = `Puzzles · rated ${prog.rating}`;
    puz.addEventListener('click', () => hub());
    menu.prepend(puz);
    menu.prepend(clocks);
    menu.prepend(note);
    menu.prepend(row);
  }

  Match.setup({
    ui,
    tag: 'chess',
    quickTag: () => (variant === 'crystal' ? 'chessx' : 'chess'),
    quickLabel: () => (variant === 'crystal' ? 'Crystal chess' : 'Classic chess'),
    startData: () => ({ variant, clock: clockPick }),
    title: 'Chess',
    levels: LEVELS,
    winFlag: 'chess-win',
    hardFlag: 'chess-hard',
    onlineWinFlag: 'chess-online-win',
    rules: `<p>Checkmate the other king. Pick a mode and a clock, then an opponent. Online, the host's choices are used.</p>`,
    onMenu: variantRow,
    onStart: s => {
      clearTimeout(cpuTimer);
      mode = s.mode;
      level = s.level;
      names = s.names;
      first = s.first;
      if (s.data?.variant) variant = s.data.variant;
      clock = CLOCKS[s.data?.clock in CLOCKS ? s.data.clock : clockPick] || null;
      times = clock ? { w: clock.base * 1000, b: clock.base * 1000 } : null;
      turnStart = performance.now();
      history = [];
      moves = [];
      undid = false;
      renderMoves();
      g = fresh(variant);
      rep = new Map([[key(g), 1]]);
      taken = { w: [], b: [] };
      sel = -1;
      last = null;
      promoting = null;
      endWhy = '';
      state = 'playing';
      updateHud();
      scheduleCpu();
    },
    onMove: data => {
      if (data.resign || data.timeout) {
        if (state === 'playing') end(Match.me, `${names[1 - Match.me]} ${data.resign ? 'resigned' : 'ran out of time'}.`);
        return;
      }
      const promo = 'qrbn'.includes(data.promo) && data.promo ? data.promo : undefined;
      apply({ f: data.f | 0, t: data.t | 0, promo }, 1 - Match.me, typeof data.ms === 'number' ? Math.max(0, data.ms) : undefined);
    },
    onStop: () => { state = 'over'; clearTimeout(cpuTimer); },
  });

  $('resign').addEventListener('click', resign);
  $('undo').addEventListener('click', undo);

  function updateHud() {
    if (!g) return;
    const puzzle = mode === 'puzzle' && pz;
    $('undo').hidden = $('resign').hidden = !!puzzle;
    if (puzzle) {
      $('mode').textContent = run ? 'Rush' : pz.kind === 'daily' ? 'Daily' : 'Practice';
      $('lbl-material').textContent = 'Rating';
      $('material').textContent = prog.rating;
      $('lbl-turn').textContent = 'Streak';
      $('turn').textContent = prog.streak;
      $('hint').hidden = state !== 'puzzle' || pz.solved;
      $('next').hidden = pz.kind === 'rush' || (pz.kind === 'daily' && !pz.solved);
      $('next').textContent = pz.kind === 'daily' ? 'Back to puzzles' : pz.solved ? 'Next puzzle' : 'Skip';
      $('pzmenu').hidden = false;
      $('pzmenu').textContent = run && !run.over ? 'End run' : 'Puzzle menu';
      return;
    }
    $('lbl-material').textContent = 'Material';
    $('lbl-turn').textContent = 'Turn';
    for (const id of ['hint', 'next', 'pzmenu']) $(id).hidden = true;
    const me = myColor();
    const worth = col => taken[col].reduce((t, p) => t + VALUE[typeOf(p)], 0);
    const diff = Math.round((worth(me) - worth(other(me))) / 100);
    $('turn').textContent = state !== 'playing' ? '-' : mode === 'local' ? names[playerOf(g.turn)] : playerOf(g.turn) === viewer() ? 'Yours' : mode === 'cpu' ? 'Computer' : 'Theirs';
    $('material').textContent = diff > 0 ? `+${diff}` : diff;
    $('mode').textContent = variant === 'crystal' ? 'Crystal' : 'Classic';
    $('resign').disabled = state !== 'playing';
    $('undo').disabled = state !== 'playing' || mode === 'online' || !history.length;
    $('undo').hidden = mode === 'online';
  }

  // ---------- Input ----------

  const flipped = () => g && myColor() === 'b';
  const sqPos = i => {
    const r = i >> 3, c = i & 7;
    return flipped() ? [BX + (7 - c) * SQ, BY + (7 - r) * SQ] : [BX + c * SQ, BY + r * SQ];
  };

  function sqAt(e) {
    const rc = canvas.getBoundingClientRect();
    const px = ((e.clientX - rc.left) / rc.width) * W, py = ((e.clientY - rc.top) / rc.height) * H;
    let c = Math.floor((px - BX) / SQ), r = Math.floor((py - BY) / SQ);
    if (!on(r, c)) return -1;
    if (flipped()) { r = 7 - r; c = 7 - c; }
    return r * 8 + c;
  }

  canvas.addEventListener('pointermove', e => { hover = sqAt(e); });
  canvas.addEventListener('pointerleave', () => { hover = -1; });
  // The promotion picker: four squares running from the target square towards the middle of the board.
  const PROMOS = ['q', 'r', 'b', 'n'];
  function promoBoxes() {
    const [x, y] = sqPos(promoting.t);
    const dir = y < BY + SQ * 4 ? 1 : -1;
    return PROMOS.map((t, k) => ({ t, x, y: y + dir * k * SQ }));
  }

  function move(m) {
    if (state === 'puzzle') return puzzleMove(m);
    if (apply(m, playerOf(g.turn))) Match.move(times ? { ...m, ms: Math.round(times[other(g.turn)]) } : m);
  }

  canvas.addEventListener('pointerdown', e => {
    if (state === 'puzzle') { if (!pz || pz.locked) return; }
    else if (state !== 'playing' || !Match.mine(playerOf(g.turn))) return;
    if (promoting) {
      const rc = canvas.getBoundingClientRect();
      const px = ((e.clientX - rc.left) / rc.width) * W, py = ((e.clientY - rc.top) / rc.height) * H;
      const box = promoBoxes().find(b => px >= b.x && px < b.x + SQ && py >= b.y && py < b.y + SQ);
      const m = { ...promoting, promo: box?.t };
      promoting = null;
      if (box) move(m);
      return;
    }
    const i = sqAt(e);
    if (i < 0) return;
    if (sel >= 0 && sel !== i) {
      const options = children(g).filter(k => k.m.f === sel && k.m.t === i);
      if (options.length > 1) {
        promoting = { f: sel, t: i };
        return;
      }
      if (options.length) return move(options[0].m);
    }
    sel = colorOf(g.b[i]) === g.turn && sel !== i ? i : -1;
    if (sel >= 0) Arcade.tone({ freq: 660, dur: 0.03, vol: 0.02 });
  });

  // ---------- Drawing ----------

  // Pieces are drawn on a unit square centred on 0,0.
  const SHAPES = {
    p: c => {
      c.moveTo(-0.2, 0.3); c.quadraticCurveTo(-0.14, 0.04, -0.07, -0.02); c.lineTo(0.07, -0.02); c.quadraticCurveTo(0.14, 0.04, 0.2, 0.3); c.closePath();
      c.moveTo(0.14, -0.15); c.arc(0, -0.15, 0.14, 0, Math.PI * 2);
    },
    r: c => {
      c.rect(-0.18, -0.12, 0.36, 0.42);
      const pts = [[-0.27, -0.1], [-0.27, -0.36], [-0.15, -0.36], [-0.15, -0.27], [-0.06, -0.27], [-0.06, -0.36], [0.06, -0.36], [0.06, -0.27], [0.15, -0.27], [0.15, -0.36], [0.27, -0.36], [0.27, -0.1]];
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
    },
    n: c => {
      const pts = [[-0.2, 0.3], [0.24, 0.3], [0.24, 0.02], [0.18, -0.22], [0.06, -0.34], [0.02, -0.42], [-0.04, -0.33], [-0.12, -0.3], [-0.3, -0.1], [-0.31, 0.02], [-0.2, 0.05], [-0.06, -0.04], [-0.04, 0.08]];
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
    },
    b: c => {
      c.moveTo(-0.17, 0.3); c.lineTo(-0.06, 0.08); c.lineTo(0.06, 0.08); c.lineTo(0.17, 0.3); c.closePath();
      c.moveTo(0.15, -0.08); c.ellipse(0, -0.08, 0.15, 0.2, 0, 0, Math.PI * 2);
      c.moveTo(0.06, -0.34); c.arc(0, -0.34, 0.06, 0, Math.PI * 2);
    },
    q: c => {
      const pts = [[-0.24, 0.3], [-0.3, -0.2], [-0.14, 0.02], [-0.08, -0.28], [0, 0], [0.08, -0.28], [0.14, 0.02], [0.3, -0.2], [0.24, 0.3]];
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      for (const [x, y] of [[-0.3, -0.24], [-0.08, -0.32], [0.08, -0.32], [0.3, -0.24]]) { c.moveTo(x + 0.05, y); c.arc(x, y, 0.05, 0, Math.PI * 2); }
    },
    k: c => {
      const pts = [[-0.24, 0.3], [-0.29, -0.08], [-0.1, -0.02], [0, -0.14], [0.1, -0.02], [0.29, -0.08], [0.24, 0.3]];
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.rect(-0.035, -0.44, 0.07, 0.28);
      c.rect(-0.12, -0.37, 0.24, 0.07);
    },
  };
  SHAPES.a = SHAPES.q;

  function drawPiece(p, x, y, size, alpha = 1) {
    const t = typeOf(p), white = colorOf(p) === 'w';
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(size, size);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 0.035;
    ctx.fillStyle = white ? '#f6f2e7' : '#22252c';
    ctx.strokeStyle = white ? '#1b1d22' : '#e4e7ee';
    ctx.beginPath();
    ctx.roundRect(-0.3, 0.28, 0.6, 0.12, 0.04);
    SHAPES[t](ctx);
    ctx.fill('evenodd');
    ctx.stroke();
    if (t === 'n') {
      ctx.fillStyle = white ? '#1b1d22' : '#e4e7ee';
      ctx.beginPath(); ctx.arc(-0.06, -0.18, 0.035, 0, Math.PI * 2); ctx.fill();
    }
    if (t === 'b') {
      ctx.strokeStyle = white ? '#1b1d22' : '#e4e7ee';
      ctx.beginPath(); ctx.moveTo(0.02, -0.18); ctx.lineTo(0.09, -0.04); ctx.stroke();
    }
    if (t === 'a') gem(0, 0.14, 0.09, '#c77dff');
    ctx.restore();
  }

  const timeLeft = col => Math.max(0, times[col] - (state === 'playing' && g.turn === col ? performance.now() - turnStart : 0));
  function drawClock(col, y) {
    const ms = timeLeft(col), secs = Math.ceil(ms / 1000);
    const running = state === 'playing' && g.turn === col;
    const x = BX + SQ * 8 - 96;
    ctx.fillStyle = running ? (ms < 20000 ? '#ff5d5d' : '#eceef2') : '#1e222a';
    ctx.beginPath();
    ctx.roundRect(x, y, 96, 30, 6);
    ctx.fill();
    ctx.fillStyle = running ? '#0e1014' : '#8d94a1';
    ctx.font = '700 17px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(ms < 10000 ? (ms / 1000).toFixed(1) : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, x + 48, y + 21);
  }

  // A flag falls on the device that owns that clock (online), so both sides agree on who timed out.
  function checkTime() {
    if (!times || state !== 'playing' || timeLeft(g.turn) > 0) return;
    const p = playerOf(g.turn);
    if (mode === 'online' && p !== Match.me) return;
    if (mode === 'online') Match.move({ timeout: 1 });
    end(1 - p, `${mode === 'online' ? 'You' : names[p]} ran out of time.`);
  }

  function gem(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.75, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.75, y);
    ctx.closePath();
    ctx.fill();
  }

  function draw(t) {
    ctx.fillStyle = '#0e1014';
    ctx.fillRect(0, 0, W, H);
    if (!g) return;
    const off = fx.shake.offset(8), now = performance.now();
    ctx.save();
    ctx.translate(off.x, off.y);
    const kids = state === 'playing' || (state === 'puzzle' && pz && !pz.locked) ? children(g) : [];
    const targets = sel >= 0 ? kids.filter(k => k.m.f === sel).map(k => k.m.t) : [];
    const check = inCheck(g) ? kingSq(g, g.turn) : -1;

    ctx.fillStyle = FRAME;
    ctx.fillRect(BX - 8, BY - 8, SQ * 8 + 16, SQ * 8 + 16);
    for (let i = 0; i < 64; i++) {
      const [x, y] = sqPos(i);
      ctx.fillStyle = ((i >> 3) + (i & 7)) % 2 ? DARK : LIGHT;
      ctx.fillRect(x, y, SQ, SQ);
      if (last && (i === last.f || i === last.t)) {
        ctx.fillStyle = 'rgba(255,197,61,0.32)';
        ctx.fillRect(x, y, SQ, SQ);
      }
      if (i === sel) {
        ctx.fillStyle = 'rgba(79,140,255,0.45)';
        ctx.fillRect(x, y, SQ, SQ);
      }
      if (i === check) {
        const rg = ctx.createRadialGradient(x + SQ / 2, y + SQ / 2, 4, x + SQ / 2, y + SQ / 2, SQ * 0.6);
        rg.addColorStop(0, 'rgba(255,60,60,0.9)');
        rg.addColorStop(1, 'rgba(255,60,60,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(x, y, SQ, SQ);
      }
    }

    // File letters along the bottom row and rank numbers down the left, in the opposite square colour.
    ctx.font = '600 10px system-ui, sans-serif';
    for (let k = 0; k < 8; k++) {
      ctx.fillStyle = (7 + k) % 2 ? LIGHT : DARK;
      ctx.textAlign = 'right';
      ctx.fillText('abcdefgh'[flipped() ? 7 - k : k], BX + (k + 1) * SQ - 4, BY + 8 * SQ - 4);
      ctx.fillStyle = k % 2 ? LIGHT : DARK;
      ctx.textAlign = 'left';
      ctx.fillText(flipped() ? k + 1 : 8 - k, BX + 4, BY + k * SQ + 12);
    }

    if (mode === 'puzzle') puzzleUnder(now);
    for (const cr of g.crystals) {
      const [x, y] = sqPos(cr);
      const pulse = 1 + Math.sin(t * 4 + cr) * 0.1;
      ctx.save();
      ctx.shadowColor = '#c77dff';
      ctx.shadowBlur = 16;
      gem(x + SQ / 2, y + SQ / 2, SQ * 0.22 * pulse, '#c77dff');
      ctx.restore();
      gem(x + SQ / 2 - 3, y + SQ / 2 - 4, SQ * 0.08, 'rgba(255,255,255,0.7)');
    }

    for (let i = 0; i < 64; i++) {
      if (g.b[i] === '.' || (anim && i === anim.t && now - anim.at < anim.dur)) continue;
      const [x, y] = sqPos(i);
      drawPiece(g.b[i], x + SQ / 2, y + SQ / 2 + 2, SQ * 0.95);
    }
    if (anim && now - anim.at < anim.dur) {
      const k = Gfx.ease.outCubic((now - anim.at) / anim.dur), [x1, y1] = sqPos(anim.f), [x2, y2] = sqPos(anim.t);
      drawPiece(g.b[anim.t], x1 + (x2 - x1) * k + SQ / 2, y1 + (y2 - y1) * k + SQ / 2 - Math.sin(k * Math.PI) * 6, SQ * 0.95);
    }

    for (const to of targets) {
      const [x, y] = sqPos(to);
      ctx.fillStyle = 'rgba(14,16,20,0.35)';
      ctx.beginPath();
      if (g.b[to] !== '.') {
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(14,16,20,0.4)';
        ctx.arc(x + SQ / 2, y + SQ / 2, SQ / 2 - 4, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.arc(x + SQ / 2, y + SQ / 2, SQ * 0.14, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (hover >= 0 && targets.includes(hover)) {
      const [x, y] = sqPos(hover);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, SQ - 2, SQ - 2);
    }

    // Captured pieces: the other side's haul above the board, yours below.
    const me = myColor();
    const row = (col, y) => taken[col].slice().sort((a, b) => VALUE[typeOf(b)] - VALUE[typeOf(a)]).forEach((p, i) => drawPiece(p, BX + 10 + i * 20, y, 26));
    row(other(me), BY - 22);
    row(me, BY + SQ * 8 + 26);
    if (times) {
      drawClock(other(me), BY - 38);
      drawClock(me, BY + SQ * 8 + 10);
    }

    ctx.textAlign = 'center';
    ctx.font = '600 14px system-ui, sans-serif';
    if (mode === 'puzzle' && pz) puzzleHeader(now);
    else if (state === 'playing') {
      const who = mode === 'local' ? `${names[playerOf(g.turn)]} (${g.turn === 'w' ? 'white' : 'black'})` : Match.mine(playerOf(g.turn)) ? 'Your move' : `${names[playerOf(g.turn)]} is thinking…`;
      ctx.fillStyle = g.turn === 'w' ? '#f6f2e7' : '#9aa3b2';
      const next = g.variant === 'crystal' && g.crystals.length < CRYSTAL_MAX ? ` · crystal in ${nextSpawn(g.ply) - g.ply}` : '';
      ctx.fillText(`${who}${check >= 0 ? ' · Check!' : ''}${next}`, W / 2, 24);
    } else if (endWhy) {
      ctx.fillStyle = '#ffc53d';
      ctx.fillText(endWhy, W / 2, 24);
    }
    ctx.fillStyle = '#8d94a1';
    ctx.font = '500 12px system-ui, sans-serif';
    ctx.fillText(Match.label(), W / 2, H - 12);

    if (mode === 'puzzle') puzzleOver(now, Math.min(0.05, dtNow));
    if (promoting && (state === 'playing' || state === 'puzzle')) {
      ctx.fillStyle = 'rgba(14,16,20,0.6)';
      ctx.fillRect(BX, BY, SQ * 8, SQ * 8);
      for (const b of promoBoxes()) {
        ctx.fillStyle = '#eceef2';
        ctx.fillRect(b.x + 2, b.y + 2, SQ - 4, SQ - 4);
        drawPiece(as(g.turn, b.t), b.x + SQ / 2, b.y + SQ / 2 + 2, SQ * 0.95);
      }
      ctx.fillStyle = '#ffc53d';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillText('Promote to… (click elsewhere to cancel)', W / 2, BY + SQ * 8 + 52);
    }
    ctx.restore();
  }

  // The rules, exposed so tools/chess-puzzles can check the puzzle bank with this very move generator.
  window.ChessRules = { fresh, children, make, pseudo, attacked, inCheck, kingSq, colorOf, typeOf, other, VALUE };

  let t0 = performance.now();
  let dtNow = 0, tPrev = performance.now();
  function frame(now) {
    dtNow = (now - tPrev) / 1000;
    tPrev = now;
    fx.shake.update(Math.min(0.05, dtNow));
    if (run && !run.over && state === 'puzzle' && rushLeft() <= 0) endRush('time');
    checkTime();
    draw((now - t0) / 1000);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // The screen as text, for screen readers and AI agents (see Arcade.describe).
  Arcade.describe?.(canvas, [W, H], at => {
    if (!g || state === 'menu') return ['No game started yet.'];
    const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king', a: 'Amazon' };
    const side = c => (c === 'w' ? 'White' : 'Black');
    const said = i => `${PIECE[typeOf(g.b[i])]} ${sqName(i)}`;
    const now = performance.now();
    const can = state === 'puzzle' ? pz && !pz.locked && !pz.solved : state === 'playing' && Match.mine(playerOf(g.turn));
    const kids = can ? children(g) : [];
    const from = [...new Set(kids.map(k => k.m.f))];
    const targets = sel >= 0 ? [...new Set(kids.filter(k => k.m.f === sel).map(k => k.m.t))] : [];
    const sq = i => ({ x: sqPos(i)[0], y: sqPos(i)[1], w: SQ, h: SQ });
    const order = flipped() ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
    const time = ms => `${Math.floor(Math.ceil(ms / 1000) / 60)}:${String(Math.ceil(ms / 1000) % 60).padStart(2, '0')}`;
    const lines = [];
    if (mode === 'puzzle' && pz) {
      lines.push(`Puzzle: ${side(pz.color)} to move, ${isMatePuzzle() ? THEME_NAME[pz.p.theme] : 'win material'}.${pz.solved ? ' Solved!' : ''}`,
        run ? `Puzzle Rush: ${run.solved} solved, ${run.strikes} of ${STRIKES} strikes, ${time(rushLeft())} left.` : `Puzzle rating ${pz.p.rating}, yours ${prog.rating}.`,
        pz.msg && now < pz.msg.until && pz.msg.text);
      if (pz.hint && !pz.solved) {
        const m = solutionMove();
        lines.push(`Hint: move the ${said(m.f)}${pz.hintShown > 1 || pz.hint > 1 ? ` to ${sqName(m.t)}` : ''}.`);
      }
    } else {
      lines.push(state === 'playing' ? `${side(g.turn)} to move (${Match.mine(playerOf(g.turn)) && mode !== 'local' ? 'your turn' : names[playerOf(g.turn)]}).` : `Game over. ${endWhy}`,
        g.variant === 'crystal' && `Crystals on ${g.crystals.map(sqName).join(', ') || 'no squares'}. A piece that lands on one levels up.`,
        times && `Clocks: White ${time(timeLeft('w'))}, Black ${time(timeLeft('b'))}.`);
    }
    lines.push(inCheck(g) && `${side(g.turn)} is in check.`,
      last && `Last move: ${sqName(last.f)} to ${sqName(last.t)}.`,
      'Capitals are White, small letters are Black, A is an Amazon (queen + knight), . is empty:',
      ...order.map(r => `${8 - r}  ${order.map(c => g.b[r * 8 + c]).join(' ')}`),
      `   ${order.map(c => 'abcdefgh'[c]).join(' ')}`,
      at.grid(...sqPos(order[0] * 9), SQ, SQ, sqName(order[0] * 9)));
    if (promoting) {
      return {
        lines: [...lines, `Pick what the pawn becomes: ${promoBoxes().map(b => `${PIECE[b.t]} at ${at(b.x, b.y, SQ, SQ)}`).join(', ')}.`],
        buttons: promoBoxes().map(b => ({ label: `Promote to ${PIECE[b.t]}`, x: b.x, y: b.y, w: SQ, h: SQ })),
      };
    }
    lines.push(can && 'To move, click one of your pieces and then the square it goes to.',
      targets.length > 0 && `Selected: ${said(sel)}. It can go to ${targets.map(sqName).join(', ')}.`,
      can && `Legal moves: ${from.map(f => `${said(f)} to ${[...new Set(kids.filter(k => k.m.f === f).map(k => sqName(k.m.t)))].join(' ')}`).join('; ')}.`);
    return {
      lines,
      buttons: [
        ...targets.map(t => ({ label: `Move to ${sqName(t)}`, ...sq(t) })),
        ...from.filter(f => f !== sel).map(f => ({ label: `Pick up ${said(f)}`, ...sq(f) })),
      ],
    };
  });
})();
