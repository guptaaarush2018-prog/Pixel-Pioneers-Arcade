// Shared helpers for the puzzle tools. Every move comes from the game's own generator (rules.js).
const R = require('./rules');
const { children, inCheck, attacked, kingSq, colorOf, typeOf, other, VALUE } = R;

const sqName = i => 'abcdefgh'[i & 7] + (8 - (i >> 3));
const sqIdx = n => (8 - +n[1]) * 8 + 'abcdefgh'.indexOf(n[0]);
const uci = m => sqName(m.f) + sqName(m.t) + (m.promo || '');

// FEN -> game state. Throws on anything malformed, so a bad FEN can't slip into the bank.
function parseFen(fen) {
  const [place, turn, castle, ep] = fen.split(' ');
  const rows = place.split('/');
  if (rows.length !== 8) throw new Error('need 8 ranks');
  const b = [];
  for (const row of rows) {
    let n = 0;
    for (const ch of row) {
      if (/[1-8]/.test(ch)) { for (let i = 0; i < +ch; i++) b.push('.'); n += +ch; }
      else if ('pnbrqkPNBRQK'.includes(ch)) { b.push(ch); n++; }
      else throw new Error('bad piece ' + ch);
    }
    if (n !== 8) throw new Error('rank is not 8 wide');
  }
  if (turn !== 'w' && turn !== 'b') throw new Error('bad turn');
  const s = R.fresh('classic');
  s.b = b; s.turn = turn; s.castle = castle === '-' ? '' : castle; s.ep = !ep || ep === '-' ? -1 : sqIdx(ep);
  return s;
}

function toFen(s) {
  let out = '';
  for (let r = 0; r < 8; r++) {
    let n = 0;
    for (let c = 0; c < 8; c++) {
      const p = s.b[r * 8 + c];
      if (p === '.') n++;
      else { if (n) out += n; n = 0; out += p; }
    }
    if (n) out += n;
    if (r < 7) out += '/';
  }
  return `${out} ${s.turn} ${s.castle || '-'} ${s.ep >= 0 ? sqName(s.ep) : '-'}`;
}

const kids = s => children(s);
const isMate = (s, k = kids(s)) => !k.length && inCheck(s);
const findMove = (s, text) => kids(s).find(k => uci(k.m) === text);

// Can the side to move force checkmate within n of its own moves?
function canMate(s, n) {
  for (const { n: ns } of kids(s)) {
    const k = kids(ns);
    if (!k.length) { if (inCheck(ns)) return true; continue; }
    if (n > 1 && k.every(x => canMate(x.n, n - 1))) return true;
  }
  return false;
}
// After the mover plays into `ns`, is mate within `left` more moves forced?
function mateAfter(ns, left) {
  const k = kids(ns);
  if (!k.length) return inCheck(ns);
  return left > 0 && k.every(x => canMate(x.n, left));
}
// Fewest own moves in which `s` is a forced mate (up to max), or 0.
function mateDepth(s, max) {
  for (let n = 1; n <= max; n++) if (canMate(s, n)) return n;
  return 0;
}
// The defence that holds out longest, as { k, len }.
function bestDefence(ns, left) {
  let pick = null, len = -1;
  for (const k of kids(ns)) {
    let l = 1;
    while (l < left && !canMate(k.n, l)) l++;
    if (l > len) { len = l; pick = k; }
  }
  return pick;
}

module.exports = { R, sqName, sqIdx, uci, parseFen, toFen, kids, isMate, findMove, canMate, mateAfter, mateDepth, bestDefence, VALUE, colorOf, typeOf, other, inCheck, attacked, kingSq };
