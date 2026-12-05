// Material-only search + motif detection, used both to find tactics and to re-check them.
const L = require('./lib');
const { R, kids, inCheck, colorOf, typeOf, other, VALUE, attacked } = L;
const V = { p: 100, n: 310, b: 330, r: 500, q: 900, k: 0 };
const KV = { p: 100, n: 310, b: 330, r: 500, q: 900, k: 10000 };

function mat(s) {
  let v = 0;
  for (const p of s.b) if (p !== '.') v += (colorOf(p) === 'w' ? 1 : -1) * V[typeOf(p)];
  return s.turn === 'w' ? v : -v;
}
const loud = (s, k) => s.b[k.m.t] !== '.' || k.m.ep || k.m.promo === 'q';
const mvv = (s, k) => (s.b[k.m.t] !== '.' ? V[typeOf(s.b[k.m.t])] * 10 - V[typeOf(s.b[k.m.f])] : 0) + (k.m.promo === 'q' ? 800 : 0);

function quiesce(s, alpha, beta, depth = 6) {
  const stand = mat(s);
  if (depth === 0 || stand >= beta) return stand;
  alpha = Math.max(alpha, stand);
  const list = kids(s).filter(k => loud(s, k)).sort((a, b) => mvv(s, b) - mvv(s, a));
  for (const k of list) {
    const v = -quiesce(k.n, -beta, -alpha, depth - 1);
    if (v >= beta) return v;
    if (v > alpha) alpha = v;
  }
  return alpha;
}

function nega(s, depth, alpha, beta) {
  const list = kids(s);
  if (!list.length) return inCheck(s) ? -100000 - depth : 0;
  if (depth === 0) return quiesce(s, alpha, beta);
  list.sort((a, b) => mvv(s, b) - mvv(s, a) || (inCheck(b.n) ? 1 : 0) - (inCheck(a.n) ? 1 : 0));
  let best = -Infinity;
  for (const k of list) {
    const v = -nega(k.n, depth - 1, -beta, -alpha);
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

// Root moves ranked: [{ k, v }] best first. Values below best - margin may be loose bounds.
function rank(s, depth, margin = 200) {
  const out = [];
  let best = -Infinity;
  for (const k of kids(s).sort((a, b) => mvv(s, b) - mvv(s, a))) {
    const v = -nega(k.n, depth - 1, -Infinity, -(best - margin - 1));
    out.push({ k, v });
    if (v > best) best = v;
  }
  return out.sort((a, b) => b.v - a.v);
}

// Principal reply for the defender at `depth` plies.
function reply(ns, depth) {
  const r = rank(ns, depth, 0);
  return r[0] && r[0].k;
}

// ---- motifs ----
const DIRS = { r: [[-1, 0], [1, 0], [0, -1], [0, 1]], b: [[-1, -1], [-1, 1], [1, -1], [1, 1]] };
DIRS.q = DIRS.r.concat(DIRS.b);
const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const on = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;

// Squares a piece attacks (board occupancy respected), pawns by capture direction.
function reach(b, sq) {
  const p = b[sq], t = typeOf(p), r = sq >> 3, c = sq & 7, out = [];
  if (t === 'p') {
    const dr = colorOf(p) === 'w' ? -1 : 1;
    for (const dc of [-1, 1]) if (on(r + dr, c + dc)) out.push((r + dr) * 8 + c + dc);
  } else if (t === 'n' || t === 'k') {
    for (const [dr, dc] of t === 'n' ? KNIGHT : KING) if (on(r + dr, c + dc)) out.push((r + dr) * 8 + c + dc);
  } else {
    for (const [dr, dc] of DIRS[t]) {
      let rr = r + dr, cc = c + dc;
      while (on(rr, cc)) {
        out.push(rr * 8 + cc);
        if (b[rr * 8 + cc] !== '.') break;
        rr += dr; cc += dc;
      }
    }
  }
  return out;
}

// Which motif does the first move create? Returns a theme string or null.
function motif(s, m, line) {
  const me = s.turn, foe = other(me);
  const ns = L.findMove(s, L.uci(m)).n;
  const pieceAt = (b, i) => b[i];
  const mover = ns.b[m.t], mt = typeOf(mover);
  const val = i => KV[typeOf(ns.b[i])];
  const enemy = i => colorOf(ns.b[i]) === foe;
  const defended = i => attacked(ns, i, foe); // attacked by the other side's pieces => defended
  const worthy = i => enemy(i) && (typeOf(ns.b[i]) === 'k' || val(i) > KV[mt] || !defended(i)) && typeOf(ns.b[i]) !== 'p';
  // Discovered: another slider of ours now hits something it did not hit before.
  for (let i = 0; i < 64; i++) {
    if (i === m.t || colorOf(ns.b[i]) !== me || !'rbq'.includes(typeOf(ns.b[i]))) continue;
    if (s.b[i] !== ns.b[i]) continue;
    const before = new Set(reach(s.b, i));
    for (const t of reach(ns.b, i)) {
      if (before.has(t) || !enemy(t)) continue;
      if (typeOf(ns.b[t]) === 'k' || (KV[typeOf(ns.b[t])] >= 300 && (typeOf(ns.b[t]) !== 'p'))) {
        // The mover must itself be something (it left the line); require it to have a job too.
        if (typeOf(ns.b[t]) === 'k' || worthy(t)) return 'discovered';
      }
    }
  }
  // Skewer / pin along the mover's own lines.
  if ('rbq'.includes(mt)) {
    const r0 = m.t >> 3, c0 = m.t & 7;
    for (const [dr, dc] of DIRS[mt]) {
      let rr = r0 + dr, cc = c0 + dc, x = -1;
      while (on(rr, cc)) {
        const i = rr * 8 + cc;
        if (ns.b[i] !== '.') {
          if (colorOf(ns.b[i]) !== foe) break;
          if (x < 0) x = i;
          else {
            const vx = KV[typeOf(ns.b[x])], vy = KV[typeOf(ns.b[i])];
            const third = line[2];
            const tt = third ? L.sqIdx(third.slice(2, 4)) : -1;
            if (vx > vy && (tt === i || line.length === 1)) return 'skewer';
            if (vx < vy && (tt === x || line.length === 1)) return 'pin';
            break;
          }
        }
        rr += dr; cc += dc;
      }
    }
  }
  // Fork: the moved piece attacks two or more things worth winning.
  let n = 0;
  for (const t of reach(ns.b, m.t)) if (worthy(t)) n++;
  if (n >= 2) return 'fork';
  return null;
}

module.exports = { mat, quiesce, nega, rank, reply, motif, reach, V, KV };
