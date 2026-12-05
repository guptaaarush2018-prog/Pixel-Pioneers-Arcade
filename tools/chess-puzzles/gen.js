// Finds puzzle candidates by playing noisy games with the game's engine rules and testing every
// position with exact searches. Nothing here is trusted: verify.js re-checks the final bank.
//   node tools/chess-puzzles/gen.js --seed 1 --games 50 --out file.json [--mate3]
const fs = require('fs');
const L = require('./lib'), S = require('./search');
const { kids, toFen, uci, canMate, mateAfter, mateDepth, bestDefence, inCheck, colorOf, typeOf } = L;

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const seed = +arg('seed', 1), games = +arg('games', 20), out = arg('out', null), tryMate3 = process.argv.includes('--mate3');
let st = seed * 2654435761 >>> 0;
const rnd = () => { st = (st + 0x6D2B79F5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const found = [];
const note = (theme, s, line, extra) => { found.push({ fen: toFen(s), line: line.join(' '), theme, ...extra }); };

function mateLine(s, n) {
  const line = [];
  let cur = s;
  for (let left = n; left >= 1; left--) {
    const mates = kids(cur).filter(k => mateAfter(k.n, left - 1));
    const pairs = new Set(mates.map(k => k.m.f * 64 + k.m.t));
    if (left === n && n > 1 && pairs.size !== 1) return null;
    // Prefer an immediate mate when there is one.
    const pick = mates.find(k => !kids(k.n).length) || mates[0];
    line.push(uci(pick.m));
    if (left === 1) break;
    const d = bestDefence(pick.n, left - 1);
    line.push(uci(d.m));
    cur = d.n;
  }
  return line;
}

function pieces(s) { return s.b.filter(p => p !== '.').length; }

function test(s) {
  const np = pieces(s);
  if (np < 5 || np > 28) return;
  const check = inCheck(s);
  if (canMate(s, 1)) { const l = mateLine(s, 1); if (l) note('mate1', s, l); return; }
  if (canMate(s, 2)) { const l = mateLine(s, 2); if (l) note('mate2', s, l); return; }
  if (tryMate3 && canMate(s, 3)) { const l = mateLine(s, 3); if (l) note('mate3', s, l); return; }
  if (check) return;
  const ranked = S.rank(s, 4);
  const [a, b] = ranked;
  if (!a || !b) return;
  const base = S.quiesce(s, -Infinity, Infinity);
  if (a.v - b.v < 200 || a.v - base < 200 || a.v > 5000) return;
  const m = a.k.m;
  if (s.b[m.t] !== '.' || m.ep || m.promo) return;
  const d = S.reply(a.k.n, 3);
  if (!d) return;
  let line = [uci(m), uci(d.m)];
  // A second solver move when it is clearly best.
  const r2 = S.rank(d.n, 2, 150);
  let gain = a.v - base;
  if (r2.length > 1 && r2[0].v - r2[1].v >= 150 && !L.isMate(d.n) && r2[0].k.m.t !== undefined && d.n.b[r2[0].k.m.t] !== '.') line.push(uci(r2[0].k.m));
  const theme = S.motif(s, m, line);
  if (!theme) return;
  if (line.length === 2) line = line.slice(0, 1);
  note(theme, s, line, { gain });
}

for (let g = 0; g < games; g++) {
  let s = L.R.fresh('classic');
  for (let ply = 0; ply < 140; ply++) {
    const list = kids(s);
    if (!list.length || s.half >= 60) break;
    if (ply >= 10 && ply % 2 === (rnd() < 0.5 ? 0 : 1) || ply >= 10 && rnd() < 0.5) { try { test(s); } catch (e) { console.error(e); } }
    let pick;
    if (rnd() < (ply < 8 ? 0.3 : 0.12)) pick = list[Math.floor(rnd() * list.length)];
    else {
      let bestV = -Infinity;
      for (const k of list) { const v = -S.quiesce(k.n, -Infinity, Infinity) + rnd() * 70; if (v > bestV) { bestV = v; pick = k; } }
    }
    s = pick.n;
  }
}
const json = JSON.stringify(found);
if (out) fs.writeFileSync(out, json); else console.log(json);
console.error(`seed ${seed}: ${found.length} candidates`, found.reduce((a, c) => (a[c.theme] = (a[c.theme] || 0) + 1, a), {}));
