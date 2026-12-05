// Loads the chess game's own rules (games/chess/game.js) into node so tools can use its move
// generator. The game is run against stub browser objects; it exposes window.ChessRules.
const fs = require('fs'), path = require('path'), vm = require('vm');

function load() {
  const src = fs.readFileSync(path.join(__dirname, '../../games/chess/game.js'), 'utf8');
  const stub = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : stub()), apply: () => stub(), set: () => true });
  const ctx = {
    Arcade: { load: (k, f) => f, save() {}, equipped: () => ({ colors: ['#eee', '#777', '#333'] }), setupCanvas: () => stub(), overlay: () => stub(), tone() {}, pick: a => a[0], flag() {}, finish() {}, getBest: () => 0 },
    Gfx: stub(), Match: stub(), Online: stub(),
    document: { getElementById: () => stub(), addEventListener() {} },
    location: { search: '' }, performance: { now: () => 0 }, requestAnimationFrame() {},
    setTimeout() {}, clearTimeout() {}, URLSearchParams, Math, console,
  };
  ctx.window = ctx;
  ctx.addEventListener = () => {};
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'games/chess/game.js' });
  if (!ctx.ChessRules) throw new Error('game.js did not expose ChessRules');
  return ctx.ChessRules;
}

module.exports = load();
