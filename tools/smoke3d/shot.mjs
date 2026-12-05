// Screenshots of WebGL games (agent-chrome has no WebGL): system Chrome, headless, with SwiftShader,
// driven over CDP. Stubs Online.reportScore so test runs never post scores.
//   node tools/smoke3d/shot.mjs <url> <outPrefix> [setupJS] [waits, e.g. "3,4"] [stepJS run every 100 ms]
//   e.g. node tools/smoke3d/shot.mjs "file://$PWD/games/kart-kaboom/index.html" /tmp/kk "__kk.startSolo()" 5
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const [url, out, setup = '', waits = '3', step = ''] = process.argv.slice(2);
const port = 9333 + Math.floor(Math.random() * 500);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,800', '--user-data-dir=' + join(tmpdir(), 'ppa-shot-chrome'), '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); const l = await r.json(); const p = l.find(x => x.type === 'page'); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; } } catch {} await sleep(200); }
await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map(); const logs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + JSON.stringify(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300)); if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push('ERR ' + m.params.args.map(a => a.value || a.description).join(' ').slice(0, 300)); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: "addEventListener('DOMContentLoaded',()=>{try{Online.enabled=false;Online.reportScore=()=>Promise.reject(new Error('test'))}catch{}})" });
await send('Page.navigate', { url });
await sleep(2500);
const ev = async js => { const r = await send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true }); return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description; };
await ev("try{Online.enabled=false;Online.reportScore=()=>Promise.reject(new Error('test'))}catch(e){}");
if (setup) console.log('setup:', await ev(setup));
let n = 0;
for (const w of waits.split(',')) {
  const t0 = Date.now();
  while (Date.now() - t0 < +w * 1000) { if (step) await ev(step); await sleep(100); }
  const s = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${out}-${n++}.png`, Buffer.from(s.result.data, 'base64'));
}
console.log(logs.join('\n') || 'no page errors');
chrome.kill();
process.exit(0);
