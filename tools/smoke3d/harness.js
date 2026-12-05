// Headless smoke-test harness for the arcade's Three.js games.
// Runs a game's real scripts in a Node vm with the real three.js math, a stub WebGL renderer,
// a forgiving fake DOM and a stub Arcade API, and lets a test drive frames and key presses.
// It can't show pictures; it catches crashes and lets tests check game state.
//
//   const H = require('./harness');
//   const g = H.load({ scripts: ['games/sky-obby/data.js', 'games/sky-obby/game.js'] });
//   g.key('KeyW', true); g.run(2); g.key('KeyW', false);
//   g.errors  // exceptions thrown inside frames or listeners
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '../..');

// Something you can call, read, set and iterate without it ever throwing.
function soft(name = 'stub') {
  const store = {};
  const fn = function () { return soft(name + '()'); };
  return new Proxy(fn, {
    get(t, k) {
      if (k in store) return store[k];
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === Symbol.iterator) return function* () {};
      if (k === 'then') return undefined;
      if (k === 'length') return 0;
      if (k === 'toString' || k === 'valueOf') return () => '';
      return (store[k] = soft(name + '.' + String(k)));
    },
    set(t, k, v) { store[k] = v; return true; },
    apply() { return soft(name + '()'); },
    construct() { return soft('new ' + name); },
  });
}

function element(tag = 'div', doc) {
  const listeners = {};
  const kids = [];
  const el = {
    tagName: tag.toUpperCase(), nodeName: tag.toUpperCase(),
    style: {}, dataset: {}, hidden: false, disabled: false, value: '', textContent: '', innerHTML: '',
    width: 300, height: 150, clientWidth: 1280, clientHeight: 800, offsetWidth: 1280, offsetHeight: 800,
    children: kids, childNodes: kids, parentNode: null, parentElement: null,
    classList: { _s: new Set(), add(...c) { c.forEach(x => this._s.add(x)); }, remove(...c) { c.forEach(x => this._s.delete(x)); }, toggle(c, on) { const v = on ?? !this._s.has(c); v ? this._s.add(c) : this._s.delete(c); return v; }, contains(c) { return this._s.has(c); } },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    dispatchEvent(e) { (listeners[e.type] || []).forEach(f => f(e)); return true; },
    _listeners: listeners,
    appendChild(c) { kids.push(c); c.parentNode = c.parentElement = el; return c; },
    removeChild(c) { const i = kids.indexOf(c); if (i >= 0) kids.splice(i, 1); return c; },
    remove() {}, append(...c) { c.forEach(x => typeof x === 'object' && el.appendChild(x)); }, prepend() {},
    insertAdjacentHTML() {}, insertBefore(c) { return el.appendChild(c); }, replaceChildren() { kids.length = 0; },
    setAttribute(k, v) { el['_attr_' + k] = v; }, getAttribute(k) { return el['_attr_' + k] ?? null; }, removeAttribute() {}, hasAttribute() { return false; },
    querySelector() { return element('div', doc); }, querySelectorAll() { return Array.from({ length: 8 }, () => element('div', doc)); }, closest() { return null; }, matches() { return false; }, contains() { return false; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 800, right: 1280, bottom: 800, x: 0, y: 0 }; },
    focus() {}, blur() {}, click() { el.dispatchEvent({ type: 'click', target: el, preventDefault() {}, stopPropagation() {} }); },
    requestPointerLock() {}, setPointerCapture() {}, releasePointerCapture() {}, animate() { return soft('anim'); },
    getContext(kind) { return kind === '2d' ? ctx2d(el) : null; },
    toDataURL() { return 'data:,'; },
  };
  return el;
}

function ctx2d(canvas) {
  const c = soft('ctx2d');
  c.canvas = canvas;
  c.measureText = t => ({ width: String(t).length * 8, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
  c.getImageData = (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w * h * 4)) });
  c.createImageData = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w * h * 4)) });
  return c;
}

function load({ scripts, arcade = {}, storage = {}, before } = {}) {
  const errors = [];
  const flags = new Set();
  const overlays = [];
  const winListeners = {};
  const ids = {};
  let rafQueue = [];
  let now = 1000;

  const document = {
    body: null, documentElement: null, head: null, pointerLockElement: null, hidden: false, visibilityState: 'visible',
    getElementById(id) {
      if (ids[id]) return ids[id];
      const el = ids[id] = Object.assign(element(id === 'view' || /canvas|cv|game/.test(id) ? 'canvas' : 'div', document), { id });
      // Stand-ins for children written in the page's HTML.
      for (let i = 0; i < 8; i++) el.children.push(element('span', document));
      return el;
    },
    createElement(t) { return element(t, document); },
    createElementNS(ns, t) { return element(t, document); },
    querySelector(s) { return document.getElementById('q:' + s); },
    querySelectorAll() { return Array.from({ length: 8 }, () => element('div', document)); },
    addEventListener(t, f) { (winListeners['doc:' + t] = winListeners['doc:' + t] || []).push(f); },
    removeEventListener() {},
    exitPointerLock() { document.pointerLockElement = null; },
    fonts: { ready: Promise.resolve(), load: () => Promise.resolve() },
  };
  document.body = element('body', document); document.documentElement = element('html', document); document.head = element('head', document);

  const overlayApi = {
    show(cfg) { overlays.push(cfg); overlayApi.current = cfg; },
    hide() { overlayApi.current = null; },
    current: null,
  };
  const Arcade = Object.assign(soft('Arcade'), {
    load: (k, d) => (k in storage ? JSON.parse(JSON.stringify(storage[k])) : d),
    save: (k, v) => { storage[k] = JSON.parse(JSON.stringify(v)); },
    flag: id => flags.add(id),
    overlay: () => overlayApi,
    finish: (ui, cfg) => ui.show(cfg),
    onBlur: () => {}, tone: () => {}, sfx: () => {}, toast: () => {},
    setScore: () => {}, submit: () => {}, report: () => {},
  }, arcade);

  class FakeRenderer {
    constructor() { this.domElement = element('canvas', document); this.info = soft('info'); this.capabilities = { maxTextureSize: 4096, isWebGL2: true }; this.shadowMap = {}; this.outputColorSpace = ''; }
    setPixelRatio() {} getPixelRatio() { return 1; } setSize() {} setClearColor() {} setAnimationLoop() {} compile() {} dispose() {}
    render() { this.frames = (this.frames || 0) + 1; }
    getContext() { return soft('gl'); } setViewport() {} setScissor() {} setScissorTest() {} clear() {}
  }

  const win = {
    document, console: { ...console, warn() {}, info() {} }, Math, Date, JSON, Promise, Set, Map, WeakMap, Symbol, Array, Object, Number, String, Boolean, Error, RegExp,
    Float32Array, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Uint8ClampedArray, ArrayBuffer, DataView,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent, btoa: s => Buffer.from(s, 'binary').toString('base64'), atob: s => Buffer.from(s, 'base64').toString('binary'),
    TextEncoder, TextDecoder, structuredClone, queueMicrotask,
    devicePixelRatio: 1, innerWidth: 1280, innerHeight: 800,
    navigator: { userAgent: 'node', maxTouchPoints: 0, hardwareConcurrency: 4, vibrate() {} },
    location: { href: 'http://localhost/', search: '', hash: '', pathname: '/', origin: 'http://localhost', host: 'localhost' },
    localStorage: { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
    sessionStorage: { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
    performance: { now: () => now },
    requestAnimationFrame: f => { rafQueue.push(f); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    setTimeout: (f, ms) => { timers.push({ f, at: now + (ms || 0) }); return timers.length; },
    clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    addEventListener(t, f) { (winListeners[t] = winListeners[t] || []).push(f); },
    removeEventListener() {},
    dispatchEvent() { return true; },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} disconnect() {} },
    AudioContext: function () { return soft('audio'); },
    Image: function () { return element('img', document); },
    fetch: () => Promise.reject(new Error('offline')),
    WebSocket: function () { return soft('ws'); },
    Arcade,
  };
  win.webkitAudioContext = win.AudioContext;
  const timers = [];
  win.window = win; win.self = win; win.globalThis = win;
  const ctx = vm.createContext(win);

  const run = (file) => {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    vm.runInContext(src, ctx, { filename: file });
  };
  run('assets/vendor/three.global.js');
  vm.runInContext("THREE = Object.assign({}, THREE)", ctx);
  win.THREE.WebGLRenderer = FakeRenderer;
  if (before) before(win);
  for (const s of scripts) run(s);

  function fire(type, ev) {
    for (const f of winListeners[type] || []) { try { f(ev); } catch (e) { errors.push(e); } }
    for (const f of winListeners['doc:' + type] || []) { try { f(ev); } catch (e) { errors.push(e); } }
  }
  const api = {
    win, errors, flags, overlays, overlay: overlayApi, storage, document,
    get now() { return now; },
    key(code, down = true) {
      fire(down ? 'keydown' : 'keyup', { type: down ? 'keydown' : 'keyup', code, key: code.replace(/^Key/, '').toLowerCase(), repeat: false, target: document.body, preventDefault() {}, stopPropagation() {} });
    },
    tap(code) { api.key(code, true); api.step(); api.key(code, false); },
    // One frame of `dt` seconds.
    step(dt = 1 / 60) {
      now += dt * 1000;
      for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= now) { const t = timers.splice(i, 1)[0]; try { t.f(); } catch (e) { errors.push(e); } }
      const q = rafQueue; rafQueue = [];
      for (const f of q) { try { f(now); } catch (e) { errors.push(e); } }
    },
    run(seconds, dt = 1 / 60, each) {
      const n = Math.round(seconds / dt);
      for (let i = 0; i < n; i++) { api.step(dt); if (each && each(i * dt) === false) break; }
    },
  };
  return api;
}

module.exports = { load, soft, element };
