/* Runs the real Getaway City (games/getaway-city/game.js) headless in Node, with no browser.
   The page, canvas, sound and online bits are stubbed out; the game's own simulation runs as is,
   stepped by hand (no requestAnimationFrame), so an hour of play takes a minute or so. The game
   is loaded with #dev, which hands us its window.__gc handle. Date.now() follows the simulated
   clock, so cooldowns measured in real minutes (heists, robbed houses) pass at game speed. */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');

// A 2D context that accepts anything: every method is a no-op, every property reads back.
function fakeCtx() {
  const grad = { addColorStop() {} };
  const store = {};
  return new Proxy(store, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return s => ({ width: String(s).length * 7 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => grad;
      if (k === 'getImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'canvas') return fakeEl('canvas');
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
function fakeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(), hidden: false, style: {}, dataset: {}, width: 300, height: 150, children: [],
    textContent: '', innerHTML: '', classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    getContext: () => fakeCtx(), addEventListener() {}, removeEventListener() {}, setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 540 }),
    querySelector: () => null, querySelectorAll: () => [], appendChild(c) { return c; }, insertAdjacentHTML() {}, remove() {},
    setAttribute() {}, focus() {},
  };
  el.parentElement = el.parentElement || { getBoundingClientRect: el.getBoundingClientRect, appendChild() {} };
  return el;
}

function load({ save = null, seed = 1, live = null, gl = false, ledger = null } = {}) {
  let raf = null;
  const els = {};
  let simNow = Date.UTC(2026, 10, 29, 12);
  const store = {};
  if (save) store['getaway:save'] = JSON.parse(JSON.stringify(save));
  const flags = new Set();
  const panels = [];          // every overlay the game showed, newest last
  let overlayHidden = true;
  const listeners = {};

  // A seeded Math.random so runs can be repeated.
  let r = seed >>> 0 || 1;
  const random = () => { r = (r + 0x6D2B79F5) >>> 0; let x = r; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const SimDate = class extends Date { static now() { return simNow; } };
  const math = {};
  for (const k of Object.getOwnPropertyNames(Math)) math[k] = Math[k];
  math.random = random;

  const ctx = {
    console, Math: math, Date: SimDate, JSON, Object, Array, Map, Set, Number, String, Boolean, Symbol, Promise, Error, Float32Array, Uint8Array, Uint8ClampedArray, Int32Array, Uint16Array, Float64Array, Proxy, Reflect, parseInt, parseFloat, isFinite, isNaN, Infinity, NaN, structuredClone,
    location: { hash: '#dev', search: '', href: 'file:///getaway#dev', pathname: '/games/getaway-city/' },
    navigator: { userAgent: 'node' },
    performance: { now: () => simNow },
    requestAnimationFrame: fn => { raf = fn; return 0; },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    ResizeObserver: class { observe() {} },
    devicePixelRatio: 1,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {} },
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    document: {
      getElementById: id => {
        if (!els[id]) {
          els[id] = fakeEl(id === 'game' || id === 'game3d' || id === 'hud' ? 'canvas' : 'div');
          if (id === 'overlay') Object.defineProperty(els[id], 'hidden', { get: () => overlayHidden, set: v => { overlayHidden = v; } });
        }
        return els[id];
      },
      createElement: tag => fakeEl(tag),
      addEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
      body: fakeEl('body'), documentElement: fakeEl('html'), hidden: false,
    },
  };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.Arcade = {
    setupCanvas: () => fakeCtx(),
    overlay: () => ({
      show: cfg => { panels.push(cfg); overlayHidden = false; },
      hide: () => { overlayHidden = true; },
    }),
    load: (k, fb) => (k in store ? JSON.parse(JSON.stringify(store[k])) : fb),
    save: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
    submitScore: () => false, dailyScore: () => {}, flag: id => flags.add(id), tone: () => {}, onBlur: () => {},
    rand: (a, b) => a + random() * (b - a),
    randInt: (a, b) => a + Math.floor(random() * (b - a + 1)),
    pick: arr => arr[Math.floor(random() * arr.length)],
  };
  // `live` swaps in a fake friend connection (see linkPair in shared-check.js).
  ctx.Live = live || { create: () => ({ on: false, them: '', enabled: () => false, leave() {}, connect() {}, send() {}, event() {}, state() {} }), invite: () => null };
  ctx.PublicLobby = { join: async () => { throw new Error('offline'); } };
  ctx.Relay = { CONNECTING: '', ticker() {}, result() {} };
  ctx.Online = { escape: s => String(s) };
  // ledger: stands in for ledger.js (the game server's payout checks), to watch every payout.
  // global.__ledgerHook(clock) does the same for every load (tools/anticheat/getaway-ledger-check.js).
  if (!ledger && global.__ledgerHook) ledger = global.__ledgerHook(() => simNow);
  if (ledger) ctx.GCLedger = ledger;
  // Run gfx.js and game.js as one plain function, with the page's globals passed in as arguments.
  // (A vm sandbox would do, but every global lookup in one is slow: the sim ran 4x slower.)
  const names = Object.keys(ctx);
  // gl: also load gl3d.js (on the fake context) so the 3D drawing code can be run for crashes.
  // Its real matrix maths runs; the WebGL side is a stand-in that accepts every call.
  const files = ['assets/js/gfx.js', ...(gl ? ['assets/js/gl3d.js'] : []), 'games/getaway-city/expansion.js', 'games/getaway-city/tales.js', 'games/getaway-city/casino.js', 'games/getaway-city/game.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8'));
  if (gl) {
    ctx.__fakeG3 = () => { const hud = fakeCtx(), any = () => new Proxy(function () {}, { get: (t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? function* () {} : any()), apply: () => any() }); return new Proxy({}, { get: (t, k) => (k === 'hud' ? hud : k === 'then' ? undefined : any()) }); };
    files.splice(2, 0, 'GL3D.setup = () => window.__fakeG3();');
  }
  const src = files.join('\n;\n');
  new Function(...names, src + '\n//# sourceURL=getaway-bundle.js')(...names.map(k => ctx[k]));
  const gc = ctx.__gc;
  if (!gc) throw new Error('game did not expose __gc (is the #dev handle still there?)');
  // The intro panel is up at the start; close it.
  panels.length = 0;
  overlayHidden = true;
  return {
    gc,
    ctx,
    flags,
    panels,
    store,
    get overlayOpen() { return !overlayHidden; },
    // The most recent panel, if the overlay is showing it.
    get panel() { return overlayHidden ? null : panels[panels.length - 1]; },
    press() { const p = this.panel; if (p) p.onAction(); },   // the panel's main button
    close() { overlayHidden = true; },
    // Like the real page, the city doesn't move while a panel is open.
    // Run one real animation frame: the update and all the drawing, onto the fake canvas.
    frame() { if (raf) raf(simNow); },
    step(dt) { if (!overlayHidden) return false; simNow += dt * 1000; gc.step(dt); return true; },
    get now() { return simNow; },
    key(type, code) { for (const fn of listeners[type] || []) fn({ code, target: { tagName: 'CANVAS' }, preventDefault() {} }); },
  };
}

module.exports = { load };
