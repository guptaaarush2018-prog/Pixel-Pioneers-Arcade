/* Patience Parlor rules engine: Klondike, Spider and FreeCell on one set of pile arrays.
   No DOM in here so it can be tested in node. Cards are ids into st.cards ({ r: 1-13, s: 0-3 }).
   Piles: t = tableau, f = foundations (Spider: completed runs), c = free cells, stock, waste.
   A pile reference is { k, i } and a grab adds idx, the first card of the dragged run. */
(function (root) {
  const isRed = s => s === 1 || s === 2;

  function rng(seed) {
    let a = seed | 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function cardList(cfg) {
    const out = [];
    if (cfg.kind === 'spider') {
      for (let set = 0; set < 8; set++) {
        const s = cfg.suits === 1 ? 0 : cfg.suits === 2 ? set % 2 : set % 4;
        for (let r = 1; r <= 13; r++) out.push({ r, s });
      }
    } else {
      for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) out.push({ r, s });
    }
    return out;
  }

  function newGame(cfg, seed) {
    const cards = cardList(cfg);
    const n = cards.length;
    const rand = rng(seed);
    const ids = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    const st = { cfg, seed, cards, up: new Uint8Array(n), t: [], f: [], c: [], stock: [], waste: [], ws: 0, moves: 0 };
    let p = 0;
    if (cfg.kind === 'klondike') {
      for (let i = 0; i < 7; i++) {
        const col = [];
        for (let j = 0; j <= i; j++) col.push(ids[p++]);
        st.up[col[i]] = 1;
        st.t.push(col);
      }
      for (let i = 0; i < 4; i++) st.f.push([]);
    } else if (cfg.kind === 'spider') {
      for (let i = 0; i < 10; i++) {
        const col = [];
        const len = i < 4 ? 6 : 5;
        for (let j = 0; j < len; j++) col.push(ids[p++]);
        st.up[col[len - 1]] = 1;
        st.t.push(col);
      }
      for (let i = 0; i < 8; i++) st.f.push([]);
    } else {
      for (let i = 0; i < 8; i++) st.t.push([]);
      for (let i = 0; i < n; i++) { st.t[i % 8].push(ids[p++]); }
      st.t.forEach(col => col.forEach(id => { st.up[id] = 1; }));
      for (let i = 0; i < 4; i++) { st.f.push([]); st.c.push([]); }
    }
    while (p < n) st.stock.push(ids[p++]);
    return st;
  }

  const get = (st, k, i) => (k === 's' ? st.stock : k === 'w' ? st.waste : st[k][i]);
  const rank = (st, id) => st.cards[id].r;
  const suit = (st, id) => st.cards[id].s;

  // A run in a tableau column that is consistent with the variant's building rule.
  function linked(st, a, b) { // b sits on a
    const A = st.cards[a], B = st.cards[b];
    if (A.r !== B.r + 1) return false;
    return st.cfg.kind === 'spider' ? A.s === B.s : isRed(A.s) !== isRed(B.s);
  }

  function canGrab(st, k, i, idx) {
    const p = get(st, k, i);
    if (!p || idx < 0 || idx >= p.length) return false;
    if (k === 'w') return idx === p.length - 1;
    if (k === 'c') return true;
    if (k === 'f') return st.cfg.kind !== 'spider' && idx === p.length - 1;
    if (k !== 't') return false;
    if (!st.up[p[idx]]) return false;
    for (let j = idx; j < p.length - 1; j++) if (!linked(st, p[j], p[j + 1])) return false;
    return true;
  }

  function maxMove(st, destEmpty) {
    let cells = 0, cols = 0;
    for (const c of st.c) if (!c.length) cells++;
    for (const t of st.t) if (!t.length) cols++;
    if (destEmpty) cols--;
    return (cells + 1) * Math.pow(2, Math.max(0, cols));
  }

  function canDrop(st, from, to) {
    if (from.k === to.k && from.i === to.i) return false;
    const src = get(st, from.k, from.i);
    const first = src[from.idx];
    const n = src.length - from.idx;
    const kind = st.cfg.kind;
    const dest = get(st, to.k, to.i);
    if (to.k === 't') {
      if (!dest.length) {
        if (kind === 'klondike') return st.cards[first].r === 13;
        if (kind === 'freecell') return n <= maxMove(st, true);
        return true;
      }
      const top = dest[dest.length - 1];
      if (!st.up[top]) return false;
      if (kind === 'spider') return st.cards[top].r === st.cards[first].r + 1;
      if (!linked(st, top, first)) return false;
      return kind === 'freecell' ? n <= maxMove(st, false) : true;
    }
    if (to.k === 'f') {
      if (kind === 'spider' || n !== 1) return false;
      const C = st.cards[first];
      if (!dest.length) return C.r === 1;
      const T = st.cards[dest[dest.length - 1]];
      return T.s === C.s && T.r + 1 === C.r;
    }
    if (to.k === 'c') return kind === 'freecell' && n === 1 && !dest.length;
    return false;
  }

  function revealTop(st, p, info) {
    if (p.length && !st.up[p[p.length - 1]]) {
      st.up[p[p.length - 1]] = 1;
      info.flipped.push(p[p.length - 1]);
    }
  }

  // Spider: a king-to-ace run of one suit at the end of a column leaves for the done row.
  function checkComplete(st, ti, info) {
    if (st.cfg.kind !== 'spider') return;
    const p = st.t[ti];
    if (p.length < 13) return;
    const s = st.cards[p[p.length - 1]].s;
    for (let j = 0; j < 13; j++) {
      const C = st.cards[p[p.length - 1 - j]];
      if (C.s !== s || C.r !== j + 1 || !st.up[p[p.length - 1 - j]]) return;
    }
    const run = p.splice(p.length - 13, 13);
    const slot = st.f.findIndex(a => !a.length);
    st.f[slot].push(...run);
    (info.completed || (info.completed = [])).push({ ids: run, slot });
    revealTop(st, p, info);
  }

  function move(st, from, to) {
    const src = get(st, from.k, from.i);
    const dest = get(st, to.k, to.i);
    const info = { flipped: [], completed: null, ids: [] };
    const moving = src.splice(from.idx, src.length - from.idx);
    info.ids = moving;
    dest.push(...moving);
    if (from.k === 'w') st.ws = st.waste.length ? Math.max(1, st.ws - 1) : 0;
    if (from.k === 't') revealTop(st, src, info);
    if (to.k === 't') checkComplete(st, to.i, info);
    st.moves++;
    return info;
  }

  // Klondike: turn the next card(s) over, or recycle the waste. Spider: deal a row.
  function drawStock(st) {
    const info = { flipped: [], completed: null, ids: [] };
    if (st.cfg.kind === 'spider') {
      if (st.stock.length < 10) return null;
      if (st.t.some(c => !c.length)) return { error: 'empty' };
      for (let i = 0; i < 10; i++) {
        const id = st.stock.pop();
        st.up[id] = 1;
        st.t[i].push(id);
        info.ids.push(id);
      }
      for (let i = 0; i < 10; i++) checkComplete(st, i, info);
      st.moves++;
      return info;
    }
    if (st.cfg.kind !== 'klondike') return null;
    if (!st.stock.length) {
      if (!st.waste.length) return null;
      while (st.waste.length) { const id = st.waste.pop(); st.up[id] = 0; st.stock.push(id); }
      st.ws = 0;
      info.recycled = true;
      st.moves++;
      return info;
    }
    const n = Math.min(st.cfg.draw, st.stock.length);
    for (let i = 0; i < n; i++) {
      const id = st.stock.pop();
      st.up[id] = 1;
      st.waste.push(id);
      info.ids.push(id);
    }
    st.ws = n;
    st.moves++;
    return info;
  }

  const snapshot = st => ({
    t: st.t.map(a => a.slice()), f: st.f.map(a => a.slice()), c: st.c.map(a => a.slice()),
    stock: st.stock.slice(), waste: st.waste.slice(), ws: st.ws, moves: st.moves, up: st.up.slice(),
  });
  function restore(st, s) {
    st.t = s.t.map(a => a.slice()); st.f = s.f.map(a => a.slice()); st.c = s.c.map(a => a.slice());
    st.stock = s.stock.slice(); st.waste = s.waste.slice(); st.ws = s.ws; st.moves = s.moves; st.up = s.up.slice();
  }

  function isWon(st) {
    if (st.cfg.kind === 'spider') return st.f.every(a => a.length === 13);
    return st.f.reduce((n, a) => n + a.length, 0) === st.cards.length;
  }

  // First foundation that accepts the card at the top of this pile, or -1.
  function foundationFor(st, k, i) {
    const p = get(st, k, i);
    if (!p.length || st.cfg.kind === 'spider') return -1;
    const from = { k, i, idx: p.length - 1 };
    for (let j = 0; j < st.f.length; j++) if (canDrop(st, from, { k: 'f', i: j })) return j;
    return -1;
  }

  // ---------- Hints ----------

  function legalMoves(st) {
    const out = [];
    const kind = st.cfg.kind;
    const srcs = [];
    st.t.forEach((p, i) => { for (let idx = 0; idx < p.length; idx++) if (canGrab(st, 't', i, idx)) srcs.push({ k: 't', i, idx }); });
    if (st.waste.length) srcs.push({ k: 'w', i: 0, idx: st.waste.length - 1 });
    st.c.forEach((p, i) => { if (p.length) srcs.push({ k: 'c', i, idx: 0 }); });
    let freeCell = st.c.findIndex(a => !a.length);
    for (const from of srcs) {
      const src = get(st, from.k, from.i);
      const first = src[from.idx];
      const dests = [];
      for (let j = 0; j < st.t.length; j++) dests.push({ k: 't', i: j });
      if (kind !== 'spider') for (let j = 0; j < st.f.length; j++) dests.push({ k: 'f', i: j });
      if (kind === 'freecell' && freeCell >= 0 && from.k !== 'c') dests.push({ k: 'c', i: freeCell });
      let doneF = false;
      for (const to of dests) {
        if (to.k === 'f') { if (doneF) continue; }
        if (!canDrop(st, from, to)) continue;
        if (to.k === 'f') doneF = true;
        // Skip moves that change nothing: a whole column to an empty column.
        if (to.k === 't' && !get(st, 't', to.i).length && from.k === 't' && from.idx === 0) continue;
        let score = 0;
        const beneath = from.k === 't' && from.idx > 0 ? src[from.idx - 1] : -1;
        const reveals = beneath >= 0 && !st.up[beneath];
        const n = src.length - from.idx;
        if (to.k === 'f') {
          score = 60 + (reveals ? 10 : 0);
        } else if (to.k === 'c') {
          if (from.idx !== src.length - 1) continue;
          score = 2 + (reveals ? 8 : 0);
        } else {
          const dest = get(st, 't', to.i);
          if (reveals) score += 40;
          else if (from.k === 't' && from.idx === 0) score += 25;
          else if (from.k === 'w') score += 30;
          else if (from.k === 'c') score += 22;
          else if (beneath >= 0) {
            // A card in the middle of a built run: only worth it if it frees something.
            if (kind === 'spider') {
              if (linked(st, beneath, first)) continue;
              score += 6;
            } else {
              const B = st.cards[beneath];
              let freesFoundation = false;
              for (const fp of st.f) {
                const T = fp.length ? st.cards[fp[fp.length - 1]] : null;
                if ((!T && B.r === 1) || (T && T.s === B.s && T.r + 1 === B.r)) freesFoundation = true;
              }
              if (!freesFoundation) continue;
              score += 28;
            }
          }
          if (kind === 'spider' && dest.length) {
            const T = st.cards[dest[dest.length - 1]];
            if (T.s === st.cards[first].s) score += 25 + n;
          }
          if (!dest.length) score -= 3;
        }
        out.push({ from, to, score });
      }
    }
    if (kind === 'klondike' && (st.stock.length || st.waste.length)) out.push({ draw: true, score: 3 });
    if (kind === 'spider' && st.stock.length >= 10 && !st.t.some(c => !c.length)) out.push({ draw: true, score: 1 });
    out.sort((a, b) => b.score - a.score);
    return out;
  }

  // ---------- Auto-complete ----------

  // A list of steps that finishes the game by moving cards up to the foundations (and turning the
  // stock over), or null. Leaves st untouched.
  function autoPlan(st) {
    const kind = st.cfg.kind;
    if (kind === 'spider') return null;
    if (kind === 'klondike' && st.t.some(col => col.some(id => !st.up[id]))) return null;
    const saved = snapshot(st);
    const steps = [];
    let idle = 0, guard = 0;
    let ok = false;
    while (guard++ < 600) {
      if (isWon(st)) { ok = true; break; }
      let did = false;
      // Lowest rank first so the plan reads naturally.
      let best = null, bestRank = 99;
      const consider = (k, i) => {
        const p = get(st, k, i);
        if (!p.length) return;
        const j = foundationFor(st, k, i);
        if (j < 0) return;
        const r = rank(st, p[p.length - 1]);
        if (r < bestRank) { bestRank = r; best = { from: { k, i, idx: p.length - 1 }, to: { k: 'f', i: j } }; }
      };
      st.t.forEach((_, i) => consider('t', i));
      st.c.forEach((_, i) => consider('c', i));
      if (st.waste.length) consider('w', 0);
      if (best) {
        steps.push(best);
        move(st, best.from, best.to);
        did = true;
        idle = 0;
      } else if (kind === 'klondike' && (st.stock.length || st.waste.length)) {
        if (++idle > 60) break;
        steps.push({ draw: true });
        drawStock(st);
        did = true;
      }
      if (!did) break;
    }
    restore(st, saved);
    return ok ? steps : null;
  }

  // ---------- Klondike solver (perfect information, node-limited) ----------

  // Returns 1 (a win exists), 0 (exhausted, none found) or -1 (gave up at the node limit).
  function solveKlondike(st, limit, trace) {
    trace = trace || [];
    const draw = st.cfg.draw;
    const R = st.cards.map(c => c.r), S = st.cards.map(c => c.s), RED = st.cards.map(c => isRed(c.s));
    const root = {
      cols: st.t.map(a => a.slice()),
      down: st.t.map(a => a.reduce((n, id) => n + (st.up[id] ? 0 : 1), 0)),
      stock: st.stock.slice(), waste: [], fnd: [0, 0, 0, 0],
    };
    const seen = new Set();
    let nodes = 0, aborted = false;

    const clone = s => ({ cols: s.cols.map(a => a.slice()), down: s.down.slice(), stock: s.stock.slice(), waste: s.waste.slice(), fnd: s.fnd.slice() });
    const popCol = (s, c) => {
      const id = s.cols[c].pop();
      if (s.cols[c].length && s.cols[c].length === s.down[c]) s.down[c]--;
      return id;
    };
    const safe = id => {
      const r = R[id];
      if (r <= 2) return true;
      const need = r - 1, f = cur.fnd;
      // Opposite colour suits must be at least r-1 high: suits 1,2 are red, 0,3 black.
      return RED[id] ? (f[0] >= need && f[3] >= need) : (f[1] >= need && f[2] >= need);
    };
    let cur = null;

    function key(s) {
      let k = '';
      for (let c = 0; c < 7; c++) k += s.down[c] + ':' + s.cols[c].join(',') + '|';
      return k + s.fnd.join(',') + '|' + s.stock.join(',') + '|' + s.waste.join(',');
    }

    function dfs(s) {
      if (++nodes > limit) { aborted = true; return false; }
      const mark = trace.length;
      // Forced-safe foundation moves.
      cur = s;
      for (let again = true; again;) {
        again = false;
        for (let c = 0; c < 7; c++) {
          const col = s.cols[c];
          if (!col.length) continue;
          const id = col[col.length - 1];
          if (s.fnd[S[id]] === R[id] - 1 && safe(id)) { trace.push({ t: 0, c }); popCol(s, c); s.fnd[S[id]]++; again = true; }
        }
        if (s.waste.length) {
          const id = s.waste[s.waste.length - 1];
          if (s.fnd[S[id]] === R[id] - 1 && safe(id)) { trace.push({ t: 1 }); s.waste.pop(); s.fnd[S[id]]++; again = true; }
        }
      }
      if (s.fnd[0] + s.fnd[1] + s.fnd[2] + s.fnd[3] === 52) return true;
      const k = key(s);
      if (seen.has(k)) { trace.length = mark; return false; }
      seen.add(k);

      const next = [];
      // Foundation moves that weren't forced.
      for (let c = 0; c < 7; c++) {
        const col = s.cols[c];
        if (!col.length) continue;
        const id = col[col.length - 1];
        if (s.fnd[S[id]] === R[id] - 1) next.push({ t: 0, c });
      }
      if (s.waste.length) {
        const id = s.waste[s.waste.length - 1];
        if (s.fnd[S[id]] === R[id] - 1) next.push({ t: 1 });
      }
      // Column runs, face-down reveals first.
      for (let c = 0; c < 7; c++) {
        const col = s.cols[c];
        for (let i = s.down[c]; i < col.length; i++) {
          const id = col[i];
          let emptyUsed = false;
          for (let d = 0; d < 7; d++) {
            if (d === c) continue;
            const dc = s.cols[d];
            if (dc.length) {
              const top = dc[dc.length - 1];
              if (R[top] === R[id] + 1 && RED[top] !== RED[id]) next.push({ t: 2, c, i, d, pr: i === s.down[c] && s.down[c] > 0 ? 0 : 2 });
            } else if (R[id] === 13 && i > 0 && !emptyUsed) {
              next.push({ t: 2, c, i, d, pr: i === s.down[c] && s.down[c] > 0 ? 0 : 3 });
              emptyUsed = true;
            }
          }
        }
      }
      if (s.waste.length) {
        const id = s.waste[s.waste.length - 1];
        let emptyDone = false;
        for (let d = 0; d < 7; d++) {
          const dc = s.cols[d];
          if (dc.length) {
            const top = dc[dc.length - 1];
            if (R[top] === R[id] + 1 && RED[top] !== RED[id]) next.push({ t: 3, d });
          } else if (R[id] === 13 && !emptyDone) { next.push({ t: 3, d }); emptyDone = true; }
        }
      }
      if (s.stock.length || s.waste.length) next.push({ t: 4 });
      next.sort((a, b) => (a.t === 4) - (b.t === 4) || (a.pr || 1) - (b.pr || 1));

      for (const m of next) {
        const n = clone(s);
        if (m.t === 0) { const id = popCol(n, m.c); n.fnd[S[id]]++; }
        else if (m.t === 1) { const id = n.waste.pop(); n.fnd[S[id]]++; }
        else if (m.t === 2) {
          const run = n.cols[m.c].splice(m.i);
          if (n.cols[m.c].length && n.cols[m.c].length === n.down[m.c]) n.down[m.c]--;
          n.cols[m.d].push(...run);
        } else if (m.t === 3) n.cols[m.d].push(n.waste.pop());
        else if (n.stock.length) { const q = Math.min(draw, n.stock.length); for (let x = 0; x < q; x++) n.waste.push(n.stock.pop()); }
        else { while (n.waste.length) n.stock.push(n.waste.pop()); }
        trace.push(m);
        if (dfs(n)) return true;
        if (aborted) return false;
        trace.length = trace.length - 1;
      }
      trace.length = mark;
      return false;
    }

    const won = dfs(clone(root));
    return won ? 1 : aborted ? -1 : 0;
  }

  const api = { isRed, rng, hashString, newGame, get, canGrab, canDrop, move, drawStock, snapshot, restore, isWon, foundationFor, legalMoves, autoPlan, solveKlondike, maxMove, linked };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Solitaire = api;
})(typeof window !== 'undefined' ? window : globalThis);
