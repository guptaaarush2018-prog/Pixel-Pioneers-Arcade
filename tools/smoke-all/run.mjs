// Opens every game in headless Chrome, starts it, mashes keys and the mouse for a few seconds, and
// reports page errors, missing files and games that never started or stopped drawing.
//   node tools/smoke-all/run.mjs [--only=id,id] [--jobs=6] [--play=5] [--shots=dir] [--text=dir] [--soft]
// --text saves each game's #screen-text (what AI agents and screen readers get) to dir/<game>.txt.
// --soft draws 3D in software, for machines without a GPU (several times slower).
// Nothing but the local server can be reached (websockets included) and score posting is stubbed, so a run never touches live data.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = Object.fromEntries(process.argv.slice(2).map(a => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] ?? true] : [a, true]; }));
const only = args.only ? String(args.only).split(',') : null;
const JOBS = +(args.jobs || 6), PLAY = +(args.play || 5) * 1000, SHOTS = args.shots;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
if (args.text) mkdirSync(args.text, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  let f = join(ROOT, p);
  if (f.startsWith(ROOT) && existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
  if (!f.startsWith(ROOT) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' });
  res.end(readFileSync(f));
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

const profile = mkdtempSync(join(tmpdir(), 'smoke-all-'));
const port = 9400 + Math.floor(Math.random() * 500);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  ...(args.soft ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal']), '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--mute-audio', '--no-first-run', '--autoplay-policy=no-user-gesture-required',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', 'about:blank'], { stdio: 'ignore' });
let wsUrl;
for (let i = 0; i < 80 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; } catch { await sleep(150); } }
const ws = new WebSocket(wsUrl);
await new Promise(r => { ws.onopen = r; });
let id = 0;
const pend = new Map(), sessions = new Map();
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id) { pend.get(m.id)?.(m); pend.delete(m.id); } else if (m.sessionId) sessions.get(m.sessionId)?.(m);
};
const send = (method, params = {}, sessionId) => new Promise(r => {
  const i = ++id;
  const t = setTimeout(() => { pend.delete(i); r({ error: { message: 'timeout' } }); }, 20000);
  pend.set(i, m => { clearTimeout(t); r(m); });
  ws.send(JSON.stringify({ id: i, method, params, sessionId }));
});

const BLOCK = ['*firebaseio.com*', '*googleapis.com*', '*gstatic.com*', '*onrender.com*', '*opentdb.com*'];
const PRELUDE = `
  window.__frames = 0; (function f(){ window.__frames++; requestAnimationFrame(f); })();
  window.alert = window.confirm = () => true; window.prompt = () => 'test';
  addEventListener('DOMContentLoaded', () => { try { Online.enabled = false; Online.reportScore = () => Promise.reject(new Error('test')); } catch {} });
  addEventListener('unhandledrejection', e => { if (!/^test$|fetch|network/i.test(e.reason?.message || '')) console.error('REJECT ' + (e.reason?.stack || e.reason)); });`;
// Clicks the likeliest "start" button on screen that hasn't been pressed yet; returns its text.
// Options (difficulty, map, skin) only change a setting, so they're the last resort.
const CLICK_START = `(() => {
  const used = window.__used = window.__used || new Set();
  const seen = b => { const r = b.getBoundingClientRect(); const s = getComputedStyle(b); return r.width > 4 && r.height > 4 && s.visibility !== 'hidden' && s.display !== 'none' && !b.disabled; };
  const ov = document.querySelector('#overlay'), open = ov && !ov.hidden && seen(ov);
  const txt = b => (b.textContent || '').trim().replace(/\\s+/g, ' ');
  const bs = [...(open ? ov : document).querySelectorAll('button, .btn, [role=button], a.btn')].filter(b => seen(b) && !used.has(txt(b)) && !b.closest('.topbar, .chat, header') && !b.matches('.screen-hotspot'));
  const no = /online|public|join|public|create room|sound|mute|menu|^.? ?back$|leaderboard|settings|shop|upgrades|quit|share|how to|reset|erase|delete|invite|friend|garage|skins|career|two players, |two players$/i;
  const option = b => b.matches('.chip, [aria-pressed], [data-level], [data-map], [data-skin], [data-tab], [data-bot]') || /^(easy|normal|medium|hard|insane|rookie|pro)\\b/i.test(txt(b));
  const verb = /^[^a-z0-9]*(play|start|campaign|endless|deal|begin|go|race|quick|new game|new run|hit the streets|let.?s|launch|fight|kick ?off|tee off|dive|drop|run|brawl|battle|free play|enter|continue|next|duel|got it|deploy|ride|light)/i;
  const ok = bs.filter(b => !no.test(txt(b)));
  const b = ok.find(x => x.matches('[data-main]') && open) || ok.find(x => !option(x) && verb.test(txt(x)))
    || ok.find(x => !option(x) && /start|(?<!public.*)play|begin|race|solo|bots?|cpu|computer|level|ladder|arcade/i.test(txt(x))) || (open && (bs.find(x => /^(easy|normal)\\b/i.test(txt(x))) || ok.find(x => !option(x) && !x.matches('.secondary')) || ok.find(x => !option(x)) || ok[0]));
  if (!b) return null;
  used.add(txt(b));
  b.click();
  return txt(b).slice(0, 40) || '(icon)';
})()`;
const STATE = `(() => { const ov = document.querySelector('#overlay'), st = document.querySelector('#screen-text')?.textContent || ''; return { frames: __frames, screenText: st, spots: document.querySelectorAll('.screen-hotspot').length, open: !!ov && !ov.hidden && getComputedStyle(ov).display !== 'none', text: document.body.innerText.replace(st, '').replace(/\\s+/g, ' ').slice(0, 4000), title: document.title }; })()`;
const KEYS = [['ArrowUp', 38], ['ArrowLeft', 37], ['ArrowRight', 39], ['ArrowDown', 40], [' ', 32, 'Space'], ['w', 87, 'KeyW'], ['a', 65, 'KeyA'], ['s', 83, 'KeyS'], ['d', 68, 'KeyD'], ['f', 70, 'KeyF'], ['Enter', 13], ['e', 69, 'KeyE'], ['1', 49, 'Digit1']];

async function test(game) {
  const errors = new Set(), clicks = [];
  const { result: ctx } = await send('Target.createBrowserContext');
  const { result: t } = await send('Target.createTarget', { url: 'about:blank', browserContextId: ctx.browserContextId, newWindow: true, width: 1280, height: 800 });
  const { result: a } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  const S = a.sessionId, cmd = (m, p) => send(m, p, S);
  sessions.set(S, m => {
    const p = m.params;
    if (m.method === 'Runtime.exceptionThrown') { const d = p.exceptionDetails; errors.add('EXC ' + (d.exception?.description || d.text).split('\n').slice(0, 3).join(' ').replaceAll(base, '')); }
    if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') errors.add('LOG ' + p.args.map(x => x.value ?? x.description).join(' ').slice(0, 300));
    if (m.method === 'Network.responseReceived' && p.response.status >= 400) errors.add(`${p.response.status} ${p.response.url.replace(base, '')}`);
  });
  const ev = async js => (await cmd('Runtime.evaluate', { expression: js, returnByValue: true, awaitPromise: true })).result?.result?.value;
  const shot = async n => { if (!SHOTS) return; const s = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 60 }); if (s.result) writeFileSync(join(SHOTS, `${game}-${n}.jpg`), Buffer.from(s.result.data, 'base64')); };
  await Promise.all([cmd('Runtime.enable'), cmd('Page.enable'), cmd('Network.enable'), cmd('Network.setBlockedURLs', { urls: BLOCK }),
    cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }), cmd('Page.addScriptToEvaluateOnNewDocument', { source: PRELUDE })]);
  await cmd('Page.navigate', { url: `${base}/games/${game}/index.html` });
  await sleep(1800);
  // Slow loaders (3D models, big scripts) keep a loading screen up for a while.
  for (let k = 0; k < 12 && /^\s*loading|loading…/i.test((await ev(STATE))?.text || ''); k++) await sleep(700);
  const first = await ev(STATE);
  for (let k = 0; k < 7; k++) {
    const s = await ev(STATE);
    if (k && s && !s.open && s.text !== first?.text && !/start (race|match|game)/i.test(s.text)) break;
    const c = await ev(CLICK_START);
    if (!c) break;
    clicks.push(c);
    await sleep(700);
  }
  const started = await ev(STATE);
  await shot('a');
  const end = Date.now() + PLAY;
  let n = 0;
  while (Date.now() < end) {
    const [key, code, name] = KEYS[Math.floor(Math.random() * KEYS.length)];
    const k = { key, code: name || key, windowsVirtualKeyCode: code, ...(key === ' ' ? { text: ' ' } : {}) };
    await cmd('Input.dispatchKeyEvent', { type: 'keyDown', ...k });
    if (n++ % 2 === 0) {
      const m = { x: 340 + Math.random() * 600, y: 200 + Math.random() * 450, button: 'left', clickCount: 1 };
      await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', ...m });
      await cmd('Input.dispatchMouseEvent', { type: 'mousePressed', ...m });
      await sleep(40);
      await cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', ...m });
    }
    await sleep(90);
    await cmd('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
  }
  const last = await ev(STATE);
  await shot('b');
  if (args.text) writeFileSync(join(args.text, `${game}.txt`), `--- started\n${started?.screenText}\n--- after playing\n${last?.screenText}\n--- ${last?.spots} buttons\n`);
  const fps = started && last ? Math.round((last.frames - started.frames) / (PLAY / 1000)) : 0;
  const notes = [];
  if (!last) notes.push('PAGE STOPPED ANSWERING');
  else {
    if (!clicks.length) notes.push('no start button found');
    if (started?.open) notes.push(`still on a menu after: ${clicks.join(' > ')}`);
    if (fps < 3) notes.push(`only ${fps} fps`);
    if (!/pixel pioneers/i.test(last.title)) notes.push(`left the page (${last.title})`);
  }
  sessions.delete(S);
  await send('Target.disposeBrowserContext', { browserContextId: ctx.browserContextId });
  return { game, errors: [...errors], notes, clicks, fps };
}

const games = only || readdirSync(join(ROOT, 'games')).filter(g => existsSync(join(ROOT, 'games', g, 'index.html')));
const results = [];
const queue = games.slice();
try {
  await Promise.all(Array.from({ length: JOBS }, async () => {
    while (queue.length) {
      const g = queue.shift();
      try { results.push(await test(g)); } catch (e) { results.push({ game: g, errors: ['TEST ' + e.message], notes: [], clicks: [], fps: 0 }); }
    }
  }));
} finally {
  chrome.kill(); server.close();
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
results.sort((a, b) => a.game.localeCompare(b.game));
for (const r of results) if (r.errors.length || r.notes.length) console.log(`${r.errors.length ? 'FAIL' : 'look'} ${r.game}: ${[...r.notes, ...r.errors.slice(0, 5)].join(' | ')}`);
const bad = results.filter(r => r.errors.length).length;
console.log(`\n${results.length} games: ${results.length - bad} without errors, ${bad} with`);
process.exit(bad ? 1 : 0);
