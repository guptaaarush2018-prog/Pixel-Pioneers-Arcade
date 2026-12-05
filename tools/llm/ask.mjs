#!/usr/bin/env node
// Hand cheap, tedious work to the local FreeLLMAPI router (http://localhost:3001).
// Good for: dialogue lines, item/mission flavor text, name lists, data tables, research
// summaries, first drafts of repetitive code. The models are weaker than Claude, so
// always review what comes back before it goes into a game.
//
//   node tools/llm/ask.mjs "Write 20 taxi passenger lines" 
//   node tools/llm/ask.mjs --file prompt.txt --json --out tools/llm/out/lines.json
//   node tools/llm/ask.mjs --n 4 --json --out out.json "..."   # 4 parallel calls, merged arrays
//
// Flags: --file <path>  read the prompt from a file (stdin "-" works too)
//        --system <txt> system prompt
//        --json         ask for JSON only, strip fences, validate; retries once if invalid
//        --n <k>        run k requests in parallel; with --json, arrays are concatenated
//        --model <id>   default "auto" (router picks); "fusion" = panel + judge (slower)
//        --out <path>   write result to a file instead of stdout
// Key: FREELLM_KEY env var, else tools/llm/.key (gitignored).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = { json: false, n: 1, model: 'auto', system: '', out: '', file: '' };
const rest = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--json') opt.json = true;
  else if (a === '--n') opt.n = Math.max(1, +args[++i] || 1);
  else if (a === '--model') opt.model = args[++i];
  else if (a === '--system') opt.system = args[++i];
  else if (a === '--out') opt.out = args[++i];
  else if (a === '--file') opt.file = args[++i];
  else rest.push(a);
}
let prompt = rest.join(' ');
if (opt.file) prompt = (opt.file === '-' ? readFileSync(0, 'utf8') : readFileSync(opt.file, 'utf8')) + (prompt ? '\n\n' + prompt : '');
if (!prompt.trim()) { console.error('usage: ask.mjs [flags] "prompt"'); process.exit(2); }

const here = dirname(fileURLToPath(import.meta.url));
let key = process.env.FREELLM_KEY;
if (!key) { try { key = readFileSync(join(here, '.key'), 'utf8').trim(); } catch { console.error('No key: set FREELLM_KEY or create tools/llm/.key'); process.exit(2); } }
const BASE = process.env.FREELLM_URL || 'http://localhost:3001/v1';

function extractJson(text) {
  let t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(t); } catch {}
  const s = t.search(/[\[{]/), e = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}'));
  if (s >= 0 && e > s) return JSON.parse(t.slice(s, e + 1));
  throw new Error('not JSON');
}

async function once() {
  const messages = [];
  const sys = (opt.system ? opt.system + '\n' : '') + (opt.json ? 'Reply with valid JSON only. No markdown fences, no commentary.' : '');
  if (sys.trim()) messages.push({ role: 'system', content: sys });
  messages.push({ role: 'user', content: prompt });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(BASE + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({ model: opt.model, messages }),
        signal: AbortSignal.timeout(180000),
      });
      const body = await r.json();
      if (!r.ok) throw new Error(body?.error?.message || r.status);
      const text = body.choices?.[0]?.message?.content ?? '';
      const via = body._routed_via ? `${body._routed_via.platform}/${body._routed_via.model}` : body.model;
      if (!opt.json) return { text, via };
      return { data: extractJson(text), via };
    } catch (e) {
      if (attempt === 2) throw e;
      console.error(`[ask] retry ${attempt + 1}: ${e.message}`);
    }
  }
}

const results = await Promise.allSettled(Array.from({ length: opt.n }, once));
const ok = results.filter(r => r.status === 'fulfilled').map(r => r.value);
for (const r of results) if (r.status === 'rejected') console.error('[ask] failed:', r.reason?.message);
if (!ok.length) process.exit(1);
console.error('[ask] via ' + [...new Set(ok.map(r => r.via))].join(', '));
let output;
if (opt.json) {
  const datas = ok.map(r => r.data);
  output = JSON.stringify(datas.every(Array.isArray) ? datas.flat() : opt.n === 1 ? datas[0] : datas, null, 2);
} else output = ok.map(r => r.text.trim()).join('\n\n---\n\n');
if (opt.out) { mkdirSync(dirname(opt.out), { recursive: true }); writeFileSync(opt.out, output + '\n'); console.error('[ask] wrote ' + opt.out); }
else console.log(output);
