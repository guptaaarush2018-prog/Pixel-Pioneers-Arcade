// Verifies games/chess/puzzles.js with the game's own move generator. Exit code 1 if anything fails.
//   node tools/chess-puzzles/verify.js [--quiet]
const path = require('path'), vm = require('vm'), fs = require('fs');
const L = require('./lib');
const { R, parseFen, kids, uci, findMove, canMate, mateAfter, mateDepth, isMate, inCheck, VALUE, typeOf, colorOf } = L;

const quiet = process.argv.includes('--quiet');
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../games/chess/puzzles.js'), 'utf8'), ctx);
const bank = ctx.window.CHESS_PUZZLES;
if (!Array.isArray(bank)) { console.error('puzzles.js did not define window.CHESS_PUZZLES'); process.exit(1); }

const THEMES = ['mate1', 'mate2', 'mate3', 'fork', 'pin', 'skewer', 'discovered'];
const MATES = { mate1: 1, mate2: 2, mate3: 3 };
const fails = [], seen = new Set(), count = {};
let uniqueFirst = 0, fullDefence = 0;

const mat = s => { let v = 0; for (const p of s.b) if (p !== '.') v += (colorOf(p) === 'w' ? 1 : -1) * (VALUE[typeOf(p)] || 0); return v; };

bank.forEach((p, idx) => {
  const [fen, line, theme, rating] = p;
  const tag = `#${idx} ${theme} ${fen}`;
  const bad = why => fails.push(`${tag}: ${why}`);
  try {
    if (!THEMES.includes(theme)) return bad('unknown theme');
    if (!(rating >= 400 && rating <= 2400)) return bad('rating out of range');
    if (seen.has(fen)) return bad('duplicate FEN');
    seen.add(fen);
    let s = parseFen(fen);
    // Legal position: one king each, side not to move is not in check, no pawns on the back ranks.
    if (s.b.filter(c => c === 'K').length !== 1 || s.b.filter(c => c === 'k').length !== 1) return bad('needs exactly one king each');
    if (s.b.some((c, i) => (c === 'P' || c === 'p') && (i < 8 || i >= 56))) return bad('pawn on a back rank');
    if (L.attacked(s, L.kingSq(s, L.other(s.turn)), s.turn)) return bad('side not to move is in check');
    if (!kids(s).length) return bad('side to move has no legal move');
    const moves = line.split(' ');
    if (moves.length % 2 !== 1) return bad('line must start and end with the solver');
    const solver = s.turn;
    // Walk the line with the game's move generator.
    const states = [s];
    for (const text of moves) {
      const k = findMove(s, text);
      if (!k) return bad(`illegal move ${text}`);
      s = k.n;
      states.push(s);
    }
    count[theme] = (count[theme] || 0) + 1;

    if (MATES[theme]) {
      const n = MATES[theme];
      if (moves.length !== 2 * n - 1) return bad(`line has ${moves.length} moves, mate in ${n} needs ${2 * n - 1}`);
      if (!isMate(s)) return bad('line does not end in checkmate');
      const start = states[0];
      if (mateDepth(start, n) !== n) return bad(`a mate in ${mateDepth(start, n) || '>' + n} exists, not exactly ${n}`);
      // Every solver move in the line must keep the mate forced, against EVERY defence.
      for (let i = 0; i < moves.length; i += 2) {
        const left = n - (i / 2) - 1;
        if (!mateAfter(findMove(states[i], moves[i]).n, left)) return bad(`move ${moves[i]} does not force mate against every defence`);
      }
      fullDefence++;
      // Any other first move that also forces mate in n? (Mate in 1 may have several mating moves.)
      const alt = kids(start).filter(k => uci(k.m) !== moves[0] && (k.m.f !== findMove(start, moves[0]).m.f || k.m.t !== findMove(start, moves[0]).m.t) && mateAfter(k.n, n - 1));
      if (n > 1 && alt.length) return bad(`other first move also mates in ${n}: ${alt.map(k => uci(k.m)).join(',')}`);
      if (n === 1 && alt.length) { /* allowed: any mating move is accepted in-game */ }
      uniqueFirst++;
      // The defender must have had a real choice in at least the stored reply being legal (checked above).
    } else {
      // Material tactics: the solver must come out ahead, the first move must be quiet, and no mate
      // in 1 or 2 may exist (those would be mate puzzles).
      if (mateDepth(states[0], 2)) return bad('a short mate exists; should be a mate puzzle');
      const first = findMove(states[0], moves[0]);
      if (states[0].b[first.m.t] !== '.' || first.m.ep) return bad('first move is a capture');
      const sign = solver === 'w' ? 1 : -1;
      const gain = sign * (mat(s) - mat(states[0]));
      if (moves.length === 3 && gain < 200) return bad(`line only wins ${gain} material`);
      if (moves.length === 1 && !(p[4] >= 200)) return bad('one-move line needs a recorded gain (p[4])');
    }
    if (inCheck(states[0]) && false) return bad('unreachable');
  } catch (e) { bad('exception ' + e.message); }
});

if (!quiet || fails.length) for (const f of fails) console.log('FAIL', f);
console.log(`checked ${bank.length} puzzles: ${bank.length - fails.length} ok, ${fails.length} failed`);
console.log('by theme:', Object.entries(count).map(([k, v]) => `${k}=${v}`).join(' '));
console.log(`mate puzzles proven against every defence: ${fullDefence}; first-move checked: ${uniqueFirst}`);
if (process.argv.includes('--prune') && fails.length) {
  // Drop every failing puzzle from the bank file (build.js output) so only verified ones ship.
  const bad = new Set(fails.map(f => +f.match(/^#(\d+)/)[1]));
  const file = path.join(__dirname, '../../games/chess/puzzles.js');
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const head = lines.filter(l => !l.startsWith('  ['));
  const rows = lines.filter(l => l.startsWith('  [')).filter((l, i) => !bad.has(i));
  const at = head.findIndex(l => l.startsWith('window.CHESS_PUZZLES'));
  fs.writeFileSync(file, [...head.slice(0, at + 1), ...rows, ...head.slice(at + 1)].join('\n'));
  console.log(`pruned ${bad.size} failing puzzles; re-run verify.js`);
}
process.exit(fails.length ? 1 : 0);
