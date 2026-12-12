// Proves every Shadow Step level can be finished as a ghost (never seen, walking).
//   node tools/shadow-step-check/check.js
// Runs the real game's guards on their patrols, records which tiles they can see at every moment,
// then searches tile by tile through time for a route: start, key and gems in some order, exit.
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '../..');
const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : any()), apply: () => any(), set: () => true });
Object.assign(globalThis, {
  window: globalThis, addEventListener() {}, requestAnimationFrame() {}, Path2D: function () {},
  document: { getElementById: () => ({ addEventListener() {}, hidden: true, querySelector: () => null }), createElement: () => any() },
  Arcade: { setupCanvas: any, overlay: () => ({ show() {}, hide() {} }), load: (k, d) => d, save() {}, tone() {}, flag() {}, finish() {}, countPlay() {}, getBest: () => 0, onBlur() {} },
});
vm.runInThisContext(fs.readFileSync(root + '/assets/js/gfx.js', 'utf8') + ';globalThis.Gfx = Gfx;');
vm.runInThisContext(fs.readFileSync(root + '/games/shadow-step/levels.js', 'utf8'));
let src = fs.readFileSync(root + '/games/shadow-step/game.js', 'utf8');
const end = src.lastIndexOf('})();');
src = src.slice(0, end) + `globalThis.SS = { load, updateGuard, canSee, solidAt, CONE, get guards() { return guards; }, get cams() { return cams; }, get gems() { return gems; }, get player() { return player; }, get map() { return map; } };` + src.slice(end);
vm.runInThisContext(src);
const T = 32, OY = 28, COLS = 30, ROWS = 16, STEP = T / 100, MAX = 900;   // seconds to walk one tile
let bad = 0;
SHADOW_LEVELS.forEach((L, li) => {
  const errs = [];
  if (L.map.length !== ROWS || L.map.some(r => r.length !== COLS)) errs.push('map is not 30x16');
  const find = c => { for (let y = 0; y < ROWS; y++) { const x = L.map[y].indexOf(c); if (x >= 0) return [x, y]; } return null; };
  SS.load(li);
  // Patrol legs must be wall-free: guards walk in straight lines.
  for (const g of L.guards) g.route.forEach((a, i) => {
    const b = g.route[(i + 1) % g.route.length], n = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), 1);
    for (let k = 0; k <= n; k++) { const x = Math.round(a[0] + (b[0] - a[0]) * k / n), y = Math.round(a[1] + (b[1] - a[1]) * k / n); if ('#D'.includes(L.map[y][x])) { errs.push(`guard walks into a wall at ${x},${y}`); break; } }
  });
  const P = find('P'), E = find('E'), K = find('k');
  const seen = [];
  const px = { x: SS.player.x, y: SS.player.y };
  for (let t = 0; t < MAX; t++) {
    const vis = new Uint8Array(COLS * ROWS);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (L.map[y][x] === '#') continue;
      SS.player.x = x * T + 16; SS.player.y = OY + y * T + 16;
      if (SS.guards.some(g => SS.canSee(g, SS.CONE + 0.06) || Math.hypot(g.x - SS.player.x, g.y - SS.player.y) < 26) || SS.cams.some(c => SS.canSee(c, 0.48))) vis[y * COLS + x] = 1;
    }
    seen.push(vis);
    // Hide the player far away while the patrols move on.
    SS.player.x = -999; SS.player.y = -999;
    for (let s = 0; s < 8; s++) {
      for (const g of SS.guards) SS.updateGuard(g, STEP / 8);
      for (const c of SS.cams) { c.a += c.dir * c.speed * STEP / 8; if (c.a > c.to) { c.a = c.to; c.dir = -1; } else if (c.a < c.from) { c.a = c.from; c.dir = 1; } }
    }
  }
  Object.assign(SS.player, px);
  // Earliest unseen arrival from a tile and time to each wanted tile. Standing still is allowed.
  function go(from, t0, goals, key) {
    let front = new Set([from[1] * COLS + from[0]]);
    for (let t = t0; t < MAX - 1; t++) {
      for (const i of front) if (goals.some(g => g[1] * COLS + g[0] === i)) return { t, at: [i % COLS, Math.floor(i / COLS)] };
      const next = new Set();
      for (const i of front) for (const d of [0, 1, -1, COLS, -COLS]) {
        const j = i + d, c = L.map[Math.floor(j / COLS)]?.[j % COLS];
        if (!c || c === '#' || (c === 'D' && !key) || (c === 'E' && !goals.some(g => g[1] * COLS + g[0] === j)) || seen[t + 1][j] || seen[t][j]) continue;
        next.add(j);
      }
      front = next;
      if (!front.size) return null;
    }
    return null;
  }
  const gems = [];
  L.map.forEach((r, y) => [...r].forEach((c, x) => { if (c === '$') gems.push([x, y]); }));
  const run = (wants) => {
    let at = P, t = 0, key = !K, left = wants.slice();
    if (K) left.push(K);
    while (left.length) {
      const r = go(at, t, left, key);
      if (!r) return null;
      at = r.at; t = r.t;
      if (K && at[0] === K[0] && at[1] === K[1]) key = true;
      left = left.filter(g => g[0] !== at[0] || g[1] !== at[1]);
    }
    const r = go(at, t, [E], key);
    return r && r.t * STEP;
  };
  if (!errs.length) {
    const quick = run([]), full = run(gems);
    if (quick === null) errs.push('no unseen route to the exit'); 
        console.log(`${li + 1}. ${L.name}: exit unseen in ${quick?.toFixed(0)} s, ${full === null ? 'taking every gem means being seen' : `with all ${gems.length} gems in ${full.toFixed(0)} s`}`);
  }
  for (const e of errs) { bad++; console.log(`   PROBLEM in ${li + 1}. ${L.name}: ${e}`); }
});
process.exit(bad ? 1 : 0);
