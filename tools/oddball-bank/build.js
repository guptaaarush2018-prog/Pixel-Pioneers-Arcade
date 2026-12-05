'use strict';
/*
 * tools/oddball-bank/build.js: builds Oddball's big prompt bank from Wikidata. DEV ONLY.
 *
 *   node tools/oddball-bank/build.js [--only=family,family] [--dry]
 *
 * Every family in families.js becomes prompts ("Name a film directed by ..."), each listing every
 * answer Wikidata knows, ranked by how many Wikipedias cover it (the guess at how common it is).
 * Output: games/oddball/bank/index.js (ids and questions, loaded with the page) and c<n>.js
 * chunks (answers, loaded when a prompt comes up). ids.json keeps every prompt's id forever:
 * the day's answers are stored under it, so a rebuild must never renumber.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const wd = require('./wd.js');
const { FAMILIES, OCCUPATIONS } = require('./families.js');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'games', 'oddball', 'bank');
const IDS = path.join(__dirname, 'ids.json');
const CHUNK_BYTES = 110000;
const args = Object.fromEntries(process.argv.slice(2).map(a => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] ?? true] : [a, true]; }));
const only = args.only ? new Set(String(args.only).split(',')) : null;

// The game's own answer normaliser and word filter, so the builder agrees with it exactly.
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, 'and').trim().replace(/^(the|a|an)\s+/, '').replace(/[^a-z0-9]/g, '');
const Filter = (() => {
  const ctx = { atob: s => Buffer.from(s, 'base64').toString('binary') };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets', 'js', 'filter.js'), 'utf8') + '\nthis.Filter = Filter;', ctx);
  return ctx.Filter;
})();
const clean = t => !Filter.check(t, 200).error;

// Hand-written prompts (their questions, so the bank doesn't repeat them).
const HAND = (() => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'games', 'oddball', 'prompts.js'), 'utf8'), ctx);
  return ctx.window.ODDBALL_PROMPTS;
})();
const qKey = q => norm(q.replace(/\(.*?\)/g, ''));

// ---------- Subjects ----------

async function labelled(list) {
  const need = list.filter(s => !s.label).map(s => s.id);
  const d = need.length ? await wd.describe([...new Set(need)]) : {};
  return list.map(s => ({ ...s, label: s.label || d[s.id]?.label })).filter(s => s.label && !/^Q\d+$/.test(s.label));
}

async function subjectsOf(f) {
  if (f.fixed) return f.fixed;
  if (f.names) {
    const out = [];
    for (const [name, want, extra] of f.names) {
      const hit = await wd.search(name, want || undefined);
      if (!hit) { console.warn(`  [${f.id}] no match for "${name}"`); continue; }
      out.push({ id: hit.id, label: hit.label, desc: hit.desc, extra, asked: name });
    }
    return out;
  }
  if (f.subjects) {
    const rows = await wd.sparql(f.subjects);
    const seen = new Set();
    return labelled(rows.filter(r => !seen.has(r.s) && seen.add(r.s)).sort((a, b) => (b.sl || 0) - (a.sl || 0)).map(r => ({ id: r.s, sl: r.sl, st: r.st })));
  }
  return [];
}

// ---------- Answers ----------

function answerQuery(pattern, ids, minSl) {
  return `SELECT ?s ?item ?label ?sl (GROUP_CONCAT(DISTINCT ?alt; separator="|") AS ?alts) WHERE {
  ${ids ? `VALUES ?s { ${ids.map(i => 'wd:' + i).join(' ')} }` : ''}
  ${pattern}
  ?item wikibase:sitelinks ?sl. FILTER(?sl >= ${minSl})
  ?item rdfs:label ?label. FILTER(lang(?label) = "en")
  OPTIONAL { ?item skos:altLabel ?alt. FILTER(lang(?alt) = "en") }
} GROUP BY ?s ?item ?label ?sl`;
}

// Answers for a batch of subjects: { subjectId: rows }. A batch that times out is split in two.
async function answers(pattern, ids, minSl, tag) {
  try {
    const rows = await wd.sparql(answerQuery(pattern, ids, minSl));
    const by = {};
    for (const r of rows) (by[r.s || '_'] = by[r.s || '_'] || []).push(r);
    return by;
  } catch (e) {
    if (ids && ids.length > 1) {
      const h = ids.length >> 1;
      return { ...(await answers(pattern, ids.slice(0, h), minSl, tag)), ...(await answers(pattern, ids.slice(h), minSl, tag)) };
    }
    console.warn(`  [${tag}] skipped ${ids ? ids[0] : ''}: ${e.message}`);
    return {};
  }
}

const SUFFIX = /\s*\((?:[^()]*)\)\s*$/;
const NAME_TAIL = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i;

// Rows -> answers [{ show, alts, sl }], best known first, cleaned and de-duplicated.
function tidy(rows, { people, cap }) {
  const byKey = new Map();
  for (const r of rows) {
    let show = String(r.label || '').trim();
    if (!show || /^Q\d+$/.test(show)) continue;
    const bare = show.replace(SUFFIX, '').trim();
    if (bare) show = bare;
    if (show.length > 48 || !clean(show)) continue;
    const key = norm(show).slice(0, 32);
    if (!key) continue;
    const alts = new Set();
    for (const a of String(r.alts || '').split('|')) {
      const t = a.replace(SUFFIX, '').trim();
      if (t && t.length <= 40 && !/^Q\d+$/.test(t) && clean(t) && norm(t) && norm(t) !== key) alts.add(t);
    }
    // "Springfield, Illinois" is also just "Springfield".
    const comma = show.split(',')[0].trim();
    if (comma !== show && norm(comma).length >= 3) alts.add(comma);
    const prev = byKey.get(key);
    if (prev && prev.sl >= r.sl) { for (const a of alts) prev.alts.add(a); continue; }
    byKey.set(key, { show, key, alts: prev ? new Set([...prev.alts, ...alts]) : alts, sl: r.sl || 0 });
  }
  let list = [...byKey.values()].sort((a, b) => b.sl - a.sl || a.show.localeCompare(b.show)).slice(0, cap);
  // People: a surname alone counts when nobody else in the list shares it.
  if (people) {
    const sur = s => { const w = s.split(/\s+/).filter(x => !NAME_TAIL.test(x)); return w.length > 1 ? w[w.length - 1].replace(/,$/, '') : null; };
    const count = new Map();
    for (const a of list) { const s = sur(a.show); if (s) count.set(norm(s), (count.get(norm(s)) || 0) + 1); }
    for (const a of list) { const s = sur(a.show); if (s && norm(s).length >= 3 && count.get(norm(s)) === 1) a.alts.add(s); }
  }
  // Alternate spellings can't be another answer's name.
  const keys = new Set(list.map(a => a.key));
  for (const a of list) a.alts = [...a.alts].filter(t => !keys.has(norm(t))).slice(0, 5);
  return list;
}

// Rarity groups 0-4 (see PRIOR in game.js) by rank: a few very famous answers, then wider bands.
function grouped(list) {
  const n = list.length;
  const cuts = [Math.min(3, Math.max(1, Math.round(n * 0.03))), Math.min(8, Math.max(1, Math.round(n * 0.06))), Math.min(18, Math.max(1, Math.round(n * 0.12))), Math.min(45, Math.max(1, Math.round(n * 0.25)))];
  let i = 0, g = 0, left = cuts[0];
  return list.map(a => {
    while (g < 4 && left <= 0) { g++; left = cuts[g] ?? Infinity; }
    left--; i++;
    return [g, a.show, ...a.alts];
  });
}

// ---------- Build ----------

async function main() {
  const ids = fs.existsSync(IDS) ? JSON.parse(fs.readFileSync(IDS, 'utf8')) : { next: 1000, keys: {} };
  const prompts = [], augs = [];
  const handQ = new Set(HAND.map(p => qKey(p.q)));
  const seenQ = new Set(handQ);

  for (const f of FAMILIES) {
    if (only && !only.has(f.id)) continue;
    const t0 = Date.now();
    const minSl = f.minSl ?? 1, cap = f.cap || 1500, min = f.min || 6;
    let made = 0, tried = 0;

    if (f.aug) {
      for (const e of f.list) {
        const by = await answers(e.pattern, null, e.minSl ?? minSl, `aug ${e.hand}`);
        const list = tidy(by._ || [], { people: e.people, cap });
        augs.push({ hand: e.hand, answers: list });
        console.log(`  aug #${e.hand}: ${list.length} answers`);
      }
      continue;
    }

    let subjects;
    try { subjects = await subjectsOf(f); } catch (e) { console.warn(`${f.id}: skipped, subjects failed (${e.message})`); continue; }
    const jobs = f.cross
      ? OCCUPATIONS.map(([occ, occName]) => ({ pattern: `VALUES ?occ { wd:${occ} } ${f.pattern}`, tag: occ, q: s => f.q(s, occName), list: subjects }))
      : [{ pattern: f.pattern, tag: '', q: f.q, list: subjects }];
    for (const job of jobs) {
      const batch = f.batch || 12;
      for (let i = 0; i < job.list.length; i += batch) {
        const part = job.list.slice(i, i + batch);
        // Kinds pick instance or subclass per subject, so they go one at a time.
        let by = {};
        if (f.id === 'kinds') for (const s of part) Object.assign(by, await answers(kindPattern(s.extra.mode), [s.id], minSl, f.id));
        else by = await answers(job.pattern, part.map(s => s.id), minSl, f.id + (job.tag ? ':' + job.tag : ''));
        for (const s of part) {
          tried++;
          const q = f.id === 'kinds' ? s.extra.q : job.q(s);
          const qk = qKey(q);
          if (seenQ.has(qk)) continue;
          const list = tidy(by[s.id] || [], { people: f.people, cap });
          if (list.length < min) continue;
          seenQ.add(qk);
          const key = `${f.id}:${job.tag ? job.tag + ':' : ''}${s.id}`;
          if (!ids.keys[key]) ids.keys[key] = ids.next++;
          prompts.push({ id: ids.keys[key], key, q, answers: list, fam: f.id });
          made++;
        }
      }
    }
    console.log(`${f.id}: ${made} prompts from ${tried} subjects (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  if (ids.next > 9999) throw new Error('prompt ids must stay under 10000 (database rule)');

  // A prompt dropped this build (too few answers now) keeps its id reserved in ids.json.
  prompts.sort((a, b) => a.id - b.id);
  report(prompts, augs);
  if (args.dry) return;
  fs.writeFileSync(IDS, JSON.stringify(ids, null, 1));
  write(prompts, augs);
}

function kindPattern(mode) {
  return mode === 'inst' ? '?item wdt:P31 ?s.' : mode === 'sub' ? '?item wdt:P279 ?s.' : '{ ?item wdt:P31 ?s. } UNION { ?item wdt:P279 ?s. }';
}

function report(prompts, augs) {
  const fams = {};
  for (const p of prompts) fams[p.fam] = (fams[p.fam] || 0) + 1;
  const sizes = prompts.map(p => p.answers.length).sort((a, b) => a - b);
  console.log(`\n${prompts.length} prompts (${JSON.stringify(fams)})`);
  if (sizes.length) console.log(`answers per prompt: median ${sizes[sizes.length >> 1]}, min ${sizes[0]}, max ${sizes[sizes.length - 1]}; ${augs.length} hand prompts extended`);
}

function write(prompts, augs) {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (/^c\d+\.js$/.test(f)) fs.unlinkSync(path.join(OUT, f));
  const chunks = [[]];
  let bytes = 0;
  const entries = [
    ...augs.map(a => ({ aug: a.hand, a: a.answers.map(x => [4, x.show, ...x.alts]) })),
    ...prompts.map(p => ({ id: p.id, a: grouped(p.answers) })),
  ];
  const where = {};
  for (const e of entries) {
    const s = JSON.stringify(e).length;
    if (bytes + s > CHUNK_BYTES && chunks[chunks.length - 1].length) { chunks.push([]); bytes = 0; }
    chunks[chunks.length - 1].push(e);
    bytes += s;
    where[e.aug ? 'h' + e.aug : e.id] = chunks.length - 1;
  }
  chunks.forEach((c, k) => fs.writeFileSync(path.join(OUT, `c${k}.js`),
    `/* Oddball bank chunk ${k}: built from Wikidata (CC0) by tools/oddball-bank/build.js. */\n(window.ODDBALL_CHUNKS = window.ODDBALL_CHUNKS || {})[${k}] = ${JSON.stringify(c)};\n`));
  const index = {
    built: new Date().toISOString().slice(0, 10),
    p: prompts.map(p => [p.id, p.q, where[p.id]]),
    aug: Object.fromEntries(augs.map(a => [a.hand, where['h' + a.hand]])),
  };
  fs.writeFileSync(path.join(OUT, 'index.js'), `/* Oddball's Wikidata prompt bank: [id, question, chunk]. Built by tools/oddball-bank/build.js; don't edit by hand. */\nwindow.ODDBALL_BANK = ${JSON.stringify(index)};\n`);
  const total = fs.readdirSync(OUT).reduce((t, f) => t + fs.statSync(path.join(OUT, f)).size, 0);
  console.log(`wrote ${chunks.length} chunks + index (${(total / 1e6).toFixed(1)} MB) to ${path.relative(ROOT, OUT)}`);
}

main().catch(e => { console.error(e); process.exit(1); });
