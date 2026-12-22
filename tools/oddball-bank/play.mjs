// Plays Oddball in headless Chrome: a daily (with a wrong answer, a typo, a twist, a dig, time up and
// a reload half way), a past day, every free-play category, an online duel and a party room whose
// host leaves. Fails on any page error or wrong result.
//   node tools/oddball-bank/play.mjs [--only=daily,archive,free,duel,party] [--shots=dir]
// Nothing outside is reached: the relay is played by this script and the score database is a stub.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = Object.fromEntries(process.argv.slice(2).map(a => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] ?? true] : [a, true]; }));
const only = args.only ? String(args.only).split(',') : null, SHOTS = args.shots;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- The local site, with the online database stubbed ----------

const STUB = `
;window.__puts = []; window.__scores = []; window.__counts = {};
Online.put = async (path, v) => { __puts.push([path, v]); };
Online.get = async path => __counts[path] ?? null;
Online.reportScore = async (...a) => { __scores.push(a); };
Online.Auth.ready = async () => ({});`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)), f = join(ROOT, p);
  if (!f.startsWith(ROOT) || !extname(f) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' });
  res.end(p.endsWith('/online.js') ? readFileSync(f, 'utf8') + STUB : readFileSync(f));
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const URL_ = `http://127.0.0.1:${server.address().port}/games/oddball/index.html`;

// ---------- Chrome ----------

const profile = mkdtempSync(join(tmpdir(), 'oddball-play-')), port = 9400 + Math.floor(Math.random() * 500);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  // No GPU: on this Mac headless Chrome's GPU path can stall a page that animates (any game, not just this one).
  '--disable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--mute-audio', '--no-first-run', '--autoplay-policy=no-user-gesture-required',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', 'about:blank'], { stdio: 'ignore' });
let wsUrl;
for (let i = 0; i < 80 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; } catch { await sleep(150); } }
const ws = new WebSocket(wsUrl);
await new Promise(r => { ws.onopen = r; });
let id = 0;
const pend = new Map(), sessions = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { pend.get(m.id)?.(m); pend.delete(m.id); } else if (m.sessionId) sessions.get(m.sessionId)?.(m); };
const send = (method, params = {}, sessionId) => new Promise(r => {
  const i = ++id, t = setTimeout(() => { pend.delete(i); r({ error: { message: 'timeout' } }); }, 20000);
  pend.set(i, m => { clearTimeout(t); r(m); });
  ws.send(JSON.stringify({ id: i, method, params, sessionId }));
});

// ---------- The relay: what the page's WebSocket talks to ----------

const rooms = new Map();   // name -> [{ slot, name, emit }], room.auth, room.arc
function relay(sock, text) {
  if (text === '40') return sock.raw('40{}');
  if (!text.startsWith('42')) return;
  const [ev, d] = JSON.parse(text.slice(2)), room = rooms.get(sock.room), others = () => room.filter(s => s !== sock);
  if (ev === 'joinRoom') {
    const r = rooms.get(d) || []; rooms.set(d, r);
    if (r.length > 1) return sock.emit('roomFull');
    sock.room = d; sock.slot = r.length + 1; r.push(sock);
    sock.emit('joined', { slot: sock.slot });
    if (r.length === 2) r.forEach(s => s.emit('bothConnected'));
  } else if (ev === 'gameEvent') others().forEach(s => s.emit('remoteGameEvent', d));
  else if (ev === 'arc:join') {
    const name = 'arc-' + (d.room || 'public'), had = rooms.get(name);
    if (d.create && had?.length) return sock.emit('arc:fail', { reason: 'taken' });
    if (d.room && !d.create && !had?.length) return sock.emit('arc:fail', { reason: 'No room with that code.' });
    const r = had || []; rooms.set(name, r);
    sock.room = name; sock.arc = true; sock.name = d.name; sock.slot = Math.max(-1, ...r.map(s => s.slot)) + 1; r.push(sock);
    r.auth ??= sock.slot;
    sock.emit('arc:welcome', { slot: sock.slot, authority: r.auth, roster: r.map(s => ({ slot: s.slot, name: s.name })), code: d.room || '', max: d.max || 8, age: 0 });
    r.filter(s => s !== sock).forEach(s => s.emit('arc:joined', { slot: sock.slot, name: sock.name }));
  } else if (ev === 'arc:ev') others().filter(s => d.to == null || s.slot === (d.to === 'auth' ? room.auth : d.to)).forEach(s => s.emit('arc:ev', { from: sock.slot, type: d.type, data: d.data }));
  else if (ev === 'arc:leave') gone(sock);
}
function gone(sock) {
  const r = rooms.get(sock.room);
  if (!r?.includes(sock)) return;
  r.splice(r.indexOf(sock), 1);
  if (!sock.arc) return r.forEach(s => s.emit('opponentDisconnected'));
  r.forEach(s => s.emit('arc:left', { slot: sock.slot }));
  if (r.auth === sock.slot) { r.auth = r.length ? Math.min(...r.map(s => s.slot)) : undefined; r.forEach(s => s.emit('arc:authority', { slot: r.auth })); }
}

const PRELUDE = `
  window.__socks = [];
  window.WebSocket = class { constructor() { this.readyState = 0; this.n = __socks.push(this) - 1; setTimeout(() => { this.readyState = 1; this.onopen?.(); this.onmessage?.({ data: '0{}' }); }, 20); }
    send(t) { __relay(JSON.stringify([this.n, t])); } close() { if (this.readyState > 1) return; this.readyState = 3; __relay(JSON.stringify([this.n, null])); setTimeout(() => this.onclose?.({})); } };
  addEventListener('unhandledrejection', e => { if (!/fetch|network/i.test(e.reason?.message || '')) console.error('REJECT ' + (e.reason?.stack || e.reason)); });`;
// Helpers inside the page.
const HELP = `
  window.T = {
    get g() { return __oddball; }, get r() { return __oddball.run; }, get p() { return this.r.prompts[this.r.i]; },
    vis: b => !!b && b.getBoundingClientRect().width > 0,
    click(s) { const b = [...document.querySelectorAll(s)].find(this.vis); if (!b) throw new Error('nothing to click: ' + s); b.click(); },
    // An answer to this prompt that fits its twist, nearest to rarity x.
    pick(x, not = []) { const p = this.p, xs = a => p.twist?.x.get(a.key) ?? a.x; return p.answers.filter(a => Oddball.fits(p, a) && !not.includes(a.key)).sort((a, b) => Math.abs(xs(a) - x) - Math.abs(xs(b) - x))[0].show; },
    text: () => document.getElementById('ui').innerText.replace(/\\s+/g, ' '), over: () => document.getElementById('overlay').hidden ? '' : document.getElementById('overlay').innerText.replace(/\\s+/g, ' '),
    wide: () => document.documentElement.scrollWidth - innerWidth,
    // Things in the card or menu that stick out of it, or text that's cut off.
    cut: () => [...document.querySelectorAll('#ui *, #overlay *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1); }).map(e => (typeof e.className === 'string' && e.className) || e.tagName).slice(0, 5),
  };`;

const errors = [];
const problems = [];
const check = (ok, what) => { if (!ok) { problems.push(what); console.log('  BAD  ' + what); } };

async function page(label, { phone = false, still = false, name = label } = {}) {
  const { result: ctx } = await send('Target.createBrowserContext');
  const { result: t } = await send('Target.createTarget', { url: 'about:blank', browserContextId: ctx.browserContextId, newWindow: true, width: 1280, height: 800 });
  const { result: a } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  const S = a.sessionId, cmd = (m, p) => send(m, p, S), socks = new Map();
  const closeSocks = () => { socks.forEach(gone); socks.clear(); };
  sessions.set(S, m => {
    const p = m.params;
    if (m.method === 'Runtime.exceptionThrown') { const d = p.exceptionDetails; errors.push(`${label}: ${(d.exception?.description || d.text).split('\n').slice(0, 4).join(' ')}`); }
    if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') errors.push(`${label}: ${p.args.map(x => x.value ?? x.description).join(' ').slice(0, 400)}`);
    if (m.method === 'Network.responseReceived' && p.response.status >= 400) errors.push(`${label}: ${p.response.status} ${p.response.url}`);
    if (m.method === 'Runtime.bindingCalled') {
      const [n, text] = JSON.parse(p.payload);
      if (!socks.has(n)) { const raw = x => cmd('Runtime.evaluate', { expression: `__socks[${n}]?.onmessage?.({ data: ${JSON.stringify(x)} })` }); socks.set(n, { raw, emit: (ev, d) => raw('42' + JSON.stringify(d === undefined ? [ev] : [ev, d])) }); }
      if (text === null) { gone(socks.get(n)); socks.delete(n); } else relay(socks.get(n), text);
    }
  });
  const ev = async js => { const r = (await cmd('Runtime.evaluate', { expression: js, returnByValue: true, awaitPromise: true })).result; if (r?.exceptionDetails) throw new Error(`${label}: ${r.exceptionDetails.exception?.description?.split('\n')[0] || r.exceptionDetails.text} in ${js.slice(0, 90)}`); return r?.result?.value; };
  await Promise.all([cmd('Runtime.enable'), cmd('Page.enable'), cmd('Network.enable'), cmd('Runtime.addBinding', { name: '__relay' }),
    cmd('Emulation.setDeviceMetricsOverride', phone ? { width: 390, height: 760, deviceScaleFactor: 2, mobile: true } : { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }),
    ...(still ? [cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })] : []),
    cmd('Page.addScriptToEvaluateOnNewDocument', { source: PRELUDE })]);
  const pg = {
    ev,
    async wait(js, what = js, ms = 12000) { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(`!!(${js})`).catch(() => false)) return true; await sleep(60); } throw new Error(`${label}: waited for ${what}; screen: ${(await ev('T.over() || T.text()').catch(() => '?'))?.slice(0, 200)}`); },
    async open(q = '') { closeSocks(); await cmd('Page.navigate', { url: URL_ + q }); await sleep(250); await pg.wait('window.__oddball', 'the game to load'); await ev(HELP); if (name) await ev(`Arcade.profile().name = ${JSON.stringify(name)}`); },
    click: s => ev(`T.click(${JSON.stringify(s)})`),
    async key(key) { const k = { key, code: key, windowsVirtualKeyCode: key === 'Enter' ? 13 : 27, ...(key === 'Enter' ? { text: '\r' } : {}) }; await cmd('Input.dispatchKeyEvent', { type: 'keyDown', ...k }); await cmd('Input.dispatchKeyEvent', { type: 'keyUp', ...k }); },
    async type(text) { await pg.wait("document.activeElement?.matches('[data-in]')", 'the answer box to have the focus'); await ev("document.querySelector('[data-in]').value = ''"); await cmd('Input.insertText', { text }); await pg.key('Enter'); await sleep(40); },
    phase: (ph, ms) => pg.wait(`T.r?.phase === '${ph}'`, `phase ${ph}`, ms),
    shown: ms => pg.wait("/break|reveal/.test(T.r?.phase)", 'the answer to be taken', ms),
    // Hurries the balls along, then waits as long as the Next button does.
    async pot() { await pg.shown(1500); await ev("T.r.phase === 'break' && dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))"); await pg.phase('reveal'); await sleep(300); },
    async answer(x, not) { const a = await ev(`T.pick(${x}, ${JSON.stringify(not || [])})`); await pg.type(a); return a; },
    async shot(n) { const over = await ev('T.wide()'), cut = await ev('T.cut()'); check(over <= 0 && !cut.length, `${label} ${n}: sticks out of the window (${over}px: ${cut.join(', ')})`); if (!SHOTS) return; const s = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); if (s.result) writeFileSync(join(SHOTS, `${label}-${n}.jpg`), Buffer.from(s.result.data, 'base64')); },
    async close() { closeSocks(); sessions.delete(S); await send('Target.disposeBrowserContext', { browserContextId: ctx.browserContextId }); },
  };
  await pg.open();
  return pg;
}

// ---------- The tests ----------

const TESTS = {
  async daily(label = 'daily', opt = {}) {
    const g = await page(label, opt);
    await sleep(500);
    await g.shot('menu');
    await g.click('[data-m=daily]');
    await g.phase('ask');
    const first = await g.ev('T.r.prompts.map(p => p.id).join()');
    await sleep(300);
    // A wrong answer costs two seconds, once.
    const d0 = await g.ev('T.r.deadline');
    await g.type('zzxxqq vvkk');
    check(Math.round(d0 - await g.ev('T.r.deadline')) === 2000, 'a wrong answer should cost 2 s');
    await g.type('zzxxqq vvkk');
    check(Math.round(d0 - await g.ev('T.r.deadline')) === 2000, 'the same wrong answer should not cost twice');
    await g.shot('ask');
    // A common answer with a typo in it, then a dig for a rarer one.
    const long = await g.ev(`T.p.answers.find(a => Oddball.fits(T.p, a) && Oddball.norm(a.show).length > 8 && a.x < 0.6)?.show || T.pick(0.1)`);
    const typo = long.length > 8 ? long.slice(0, 3) + long[4] + long[3] + long.slice(5) : long;
    await g.type(typo);
    await g.shown(1500);
    await sleep(500);
    await g.shot('break');
    await g.phase('reveal');
    check(await g.ev(`T.r.results[0].show`) === long, `"${typo}" should be taken for "${long}"`);
    const was = await g.ev('T.r.results[0].tier');
    await sleep(500);
    await g.shot('reveal');
    if (await g.ev("T.vis(document.querySelector('[data-go=dig]'))")) {
      await g.click('[data-go=dig]');
      await g.phase('dig');
      await g.type(long);
      check(await g.ev("T.r.phase") === 'dig', 'a dig should not take the answer you gave up');
      await sleep(200);
      await g.shot('dig');
      await g.answer(0.95);
      await g.pot();
      check(await g.ev('T.r.results[0].dug') === 1 && await g.ev('T.r.results[0].tier') > was, 'the dig should land on a rarer tier');
      await sleep(700);
      await g.shot('oddball');
    } else check(false, 'no dig button on a common answer');
    // On to the next with Enter, and a reload half way: same prompts, clock still running.
    await sleep(100); await g.key('Enter');
    await g.phase('ask');
    check(await g.ev('T.r.i') === 1, 'Enter should go to the next prompt');
    const puts = await g.ev('__puts');
    await sleep(3000);
    await g.open();
    check(/Finish today/.test(await g.ev('T.over()')), 'the menu should offer to finish the daily');
    await g.click('[data-m=daily]');
    await g.phase('ask');
    check(await g.ev('T.r.i') === 1 && await g.ev('T.r.prompts.map(p => p.id).join()') === first, 'a reload should come back to the same prompt');
    check(await g.ev('T.r.time') < 22.5, 'a reload should not reset the clock');
    // The rest: twists where there are any, a pass, time up, a failed dig.
    let twists = 0, shotTwist = false;
    for (let i = 1; i < 7; i++) {
      await g.wait(`T.r?.i === ${i} && T.r.phase === 'ask'`, `prompt ${i + 1}`);
      if (await g.ev('!!T.p.twist')) {
        twists++;
        const off = await g.ev('T.p.answers.find(a => !Oddball.fits(T.p, a, a.show))?.show'), dl = await g.ev('T.r.deadline');
        await g.type(off);
        check(/not the twist/.test(await g.ev('T.text()')) && await g.ev('T.r.deadline') === dl, `"${off}" misses the twist: should say so and cost nothing`);
        if (!shotTwist) { shotTwist = true; await sleep(200); await g.shot('twist'); }
      }
      if (i === 2) { await g.key('Escape'); await g.phase('reveal'); check(await g.ev('T.r.results[2].tier') === -1, 'Esc should pass'); }
      else if (i === 3) { await g.ev('T.r.deadline = performance.now() + 50'); await g.phase('reveal'); check(/Time's up/.test(await g.ev('T.text()')), "time up should say so"); await sleep(200); await g.shot('miss'); }
      else {
        await g.answer(i === 4 ? 0.1 : i / 7);
        await g.pot();
        if (i === 4) {
          const pts = await g.ev('T.r.results[4].pts'), before = await g.ev('T.r.score');
          await g.click('[data-go=dig]'); await g.phase('dig'); await g.key('Escape'); await g.phase('reveal');
          check(await g.ev('T.r.results[4].pts') === Math.floor(pts / 2) && await g.ev('T.r.score') === before - Math.ceil(pts / 2), 'a failed dig should keep half');
        }
        if (i === 6) check(await g.ev('T.r.results[6].pts === Oddball.TIERS[T.r.results[6].tier].pts * 2'), 'the last prompt should count double');
      }
      const score = await g.ev('T.r.score'), sum = await g.ev('T.r.results.reduce((t, r) => t + r.pts, 0)');
      check(score === sum, `score ${score} should be the sum of the answers ${sum}`);
      await sleep(300);
      await g.click('[data-go=next]');
    }
    check(twists === 3, `a day should have three twists, got ${twists}`);
    await g.phase('over');
    await sleep(400);
    await g.shot('results');
    const all = puts.concat(await g.ev('__puts'));
    check(all.length === 5 && new Set(all.map(p => p[0])).size === 5 && all.every(p => /^oddball\/\d{4}-\d\d-\d\d\/[^/]+\/[^/]+$/.test(p[0]) && p[1]), `should send five answers once each, sent ${JSON.stringify(all).slice(0, 300)}`);
    const day = await g.ev("Object.values(Arcade.load('oddball:days', {}))[0]"), scores = await g.ev('__scores');
    check(day.done && day.results.length === 7, 'the day should be saved as done');
    check(scores.length <= 1, `the score should go to the leaderboard once, went ${scores.length} times`);
    await g.click('[data-see]');
    await sleep(300);
    await g.shot('answers');
    check((await g.ev("document.querySelectorAll('.ob-list li').length")) === 7, 'the answers page should have seven rows');
    await g.click('[data-go=menu]');
    check(/See today's results/.test(await g.ev('T.over()')) && /1 day streak/.test(await g.ev('T.over()')), 'the menu should show the day as done with a streak');
    // Results again, with other players' answers in.
    await g.ev(`(() => { const date = __puts[0]?.[0].split('/')[1] || new Date().toLocaleDateString('en-CA'), day = Object.values(Arcade.load('oddball:days', {}))[0], c = {}; for (const r of day.results) { c[r.id] = {}; for (let i = 0; i < 12; i++) c[r.id]['u' + i] = i < 9 ? 'paris' : 'rome'; } __counts['oddball/' + date] = c; })()`);
    await g.click('[data-m=daily]');
    await g.wait("document.querySelectorAll('.ob-list li').length === 7", 'the day\'s results');
    check(/Most said \(1[23] players\)/.test(await g.ev('T.text()')) && /Only you said yours/.test(await g.ev('T.text()')), 'the results should count the other players');
    await g.click('[data-go=menu]');
    for (const m of ['stats', 'how', 'archive']) { await g.click(`[data-m=${m}]`); await sleep(250); await g.shot(m); await g.ev("[...document.querySelectorAll('#overlay button')].find(b => b.textContent.trim() === 'Back').click()"); }
    await g.close();
  },
  phone: () => TESTS.daily('phone', { phone: true, still: true }),
  async archive() {
    const g = await page('archive');
    await g.click('[data-m=archive]');
    await g.click('[data-no="5"]');
    for (let i = 0; i < 7; i++) { await g.wait(`T.r?.i === ${i} && T.r.phase === 'ask'`, `prompt ${i + 1}`); await g.click('[data-go=pass]'); await g.phase('reveal'); await sleep(300); await g.click('[data-go=next]'); }
    await g.phase('over');
    check(await g.ev('__puts.length') === 0, 'a past day should not post answers');
    check(await g.ev('T.r.score') === 0, 'seven passes should score 0');
    await g.close();
  },
  async free() {
    const g = await page('free');
    const cats = await g.ev("[...document.querySelectorAll('[data-cat]')].map(b => b.dataset.cat)");
    check(cats.length >= 9, `free play should offer every category, offers ${cats.join()}`);
    for (const c of cats) {
      await g.click(`[data-cat="${c}"]`);
      await g.click('[data-m=free]');
      await g.phase('ask');
      const got = await g.ev('T.r.prompts.map(p => [p.cat, p.known, p.answers.length, p.id])');
      check(got.length === 7 && new Set(got.map(p => p[3])).size === 7 && got.every(p => p[2] >= 15), `${c || 'all'}: seven different prompts with answers`);
      check(got.every(p => !c || (c === 'deep' ? !p[1] : p[0] === c && p[1])), `${c || 'all'}: prompts from another category`);
      await g.ev('__oddball.showMenu()');
    }
    // One whole round, always the rarest answer: the most points there are.
    await g.click('[data-cat=""]'); await g.click('[data-m=free]');
    for (let i = 0; i < 7; i++) { await g.wait(`T.r?.i === ${i} && T.r.phase === 'ask'`, `prompt ${i + 1}`); await g.answer(1); await g.pot(); if (i === 6) await g.shot('last'); await g.click('[data-go=next]'); }
    await g.phase('over');
    check(await g.ev('T.r.score') === 1000, `the rarest answers should make 1000, made ${await g.ev('T.r.score')}`);
    await sleep(700); await g.shot('results');
    await g.ev("[...document.querySelectorAll('#overlay button')].find(b => /Play again/.test(b.textContent)).click()");
    await g.phase('ask');
    await g.close();
  },
  async duel() {
    const [a, b] = await Promise.all([page('duel-a'), page('duel-b')]);
    await a.click('[data-duel]'); await b.click('[data-duel]');
    await sleep(200);
    await a.ev("[...document.querySelectorAll('#overlay button')].find(b => /create/i.test(b.textContent)).click()");
    await a.wait("document.querySelector('#overlay .code')", 'a duel code');
    const code = await a.ev("document.querySelector('#overlay .code').textContent");
    await b.ev(`(() => { const i = document.querySelector('#overlay input'); i.value = ${JSON.stringify(code)}; [...document.querySelectorAll('#overlay button')].find(b => /^join/i.test(b.textContent.trim())).click(); })()`);
    await Promise.all([a, b].map(g => g.phase('ask', 15000)));
    check(await a.ev('T.r.prompts.map(p => p.id + (p.twist?.text || "")).join()') === await b.ev('T.r.prompts.map(p => p.id + (p.twist?.text || "")).join()'), 'both sides of a duel should get the same prompts and twists');
    await Promise.all([[a, 0.9], [b, 0.1]].map(async ([g, x]) => { for (let i = 0; i < 7; i++) { await g.wait(`T.r?.i === ${i} && T.r.phase === 'ask'`, `prompt ${i + 1}`); await g.answer(x); await g.pot(); if (g === a && i === 3) await a.shot('mid'); await g.click('[data-go=next]'); } }));
    await a.wait("/You win the duel/.test(T.over())", 'the duel result');
    await b.wait("/wins the duel/.test(T.over())", 'the duel result');
    await sleep(700); await a.shot('result');
    await a.ev("[...document.querySelectorAll('#overlay button')].find(b => /Rematch/.test(b.textContent)).click()");
    await b.ev("[...document.querySelectorAll('#overlay button')].find(b => /Rematch/.test(b.textContent)).click()");
    await Promise.all([a, b].map(g => g.phase('ask', 15000)));
    await Promise.all([a.close(), b.close()]);
  },
  async party() {
    const [a, b] = await Promise.all([page('party-a'), page('party-b', { phone: true })]);
    await a.click('[data-party=create]');
    await a.wait("document.querySelector('#overlay .code')", 'a room code');
    const code = await a.ev("document.querySelector('#overlay .code').textContent");
    // An invite link goes straight to the room.
    await b.open('?party=' + code);
    await b.wait("/Waiting for the host/.test(T.over())", 'the room from an invite link');
    await b.click('[data-party-leave]');
    await b.wait("document.querySelector('[data-party-code]')", 'the menu after leaving the room');
    await b.ev(`document.querySelector('[data-party-code]').value = ${JSON.stringify(code)}`);
    await b.click('[data-party=join]');
    await b.wait("/Waiting for the host/.test(T.over())", 'the room');
    await a.click('[data-party-start]');
    await Promise.all([a.phase('ask'), b.phase('ask')]);
    check(await a.ev('T.g.P.players.length') === 4, 'two players should get two bots');
    check(await a.ev('T.r.prompts.map(p => p.id + (p.twist?.text || "")).join()') === await b.ev('T.r.prompts.map(p => p.id + (p.twist?.text || "")).join()'), 'everyone in a party should get the same prompts');
    // Both say the same thing: it cancels out.
    const same = await a.ev('T.pick(0.9)');
    await a.type(same); await b.type(same);
    await sleep(200); await a.shot('locked');
    await Promise.all([a, b].map(g => g.phase('reveal', 30000)));
    check(await a.ev('T.r.score') === 0 && await b.ev('T.r.score') === 0 && /clash/.test(await b.ev('T.text()')), 'matching answers should cancel out');
    await sleep(400); await a.shot('clash'); await b.shot('clash');
    await a.click('[data-go=next]');
    await Promise.all([a, b].map(g => g.wait("T.r.i === 1 && T.r.phase === 'ask'", 'the second prompt')));
    await a.answer(0.9); await b.answer(0.3);
    await Promise.all([a, b].map(g => g.phase('reveal', 30000)));
    // A bot may have said the same as one of them.
    const [sa, sb] = [await a.ev('T.r.score'), await b.ev('T.r.score')];
    check((sa > sb && sb > 0) || /clash/.test(await b.ev('T.text()')), `the rarer answer should score more (${sa}, ${sb})`);
    check(await a.ev('JSON.stringify(T.g.P.players.map(p => p.score))') === await b.ev('JSON.stringify(T.g.P.players.map(p => p.score))'), 'both screens should show the same scores');
    await sleep(900); await a.shot('reveal'); await b.shot('reveal');
    await a.click('[data-go=next]');
    await b.wait("T.r.i === 2 && T.r.phase === 'ask'", 'the third prompt');
    // The host leaves in the middle of a prompt: the other one takes over.
    await a.close();
    await b.wait('T.g.party.isHost', 'the second player to become host');
    for (let i = 2; i < 5; i++) { await b.wait(`T.r?.i === ${i} && T.r.phase === 'ask'`, `prompt ${i + 1}`); await b.answer(0.95); await b.phase('reveal', 30000); await sleep(200); await b.click('[data-go=next]'); }
    await b.wait('/wins!/.test(T.over())', 'the party result');
    check(await b.ev('__puts.length') === 0, 'a party should not post daily answers');
    await b.shot('result');
    await b.click('[data-party-leave]');
    await b.wait("document.querySelector('[data-m=daily]')", 'the menu after leaving');
    await b.close();
  },
};

let ran = 0;
try {
  await Promise.all(Object.keys(TESTS).filter(t => !only || only.includes(t)).map(async t => {
    ran++;
    try { await TESTS[t](); console.log('done ' + t); } catch (e) { problems.push(e.message); console.log(`  BAD  ${t}: ${e.message}`); }
  }));
} finally {
  chrome.kill(); server.close();
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
for (const e of new Set(errors)) console.log('ERROR ' + e);
console.log(`\n${ran} tests: ${problems.length} problems, ${errors.length} page errors`);
process.exit(problems.length || errors.length ? 1 : 0);
