'use strict';
/*
 * tools/oddball-bank/build.js: builds Oddball's big prompt bank from Wikidata. DEV ONLY.
 *
 *   node tools/oddball-bank/build.js [--only=family,family] [--dry] [--cached] [--list]
 *   (--cached: never ask Wikidata; --list: print every prompt the daily can pick)
 *
 * Every family in families.js becomes prompts ("Name a film directed by ..."), each listing every
 * answer Wikidata knows, best known first (by how many people read its Wikipedia article: views.js).
 * That order is the guess at how common an answer is. Prompts whose answers hardly anyone reads
 * about are marked as deep cuts, which the daily never picks.
 * Output: games/oddball/bank/index.js (ids and questions, loaded with the page) and c<n>.js
 * chunks (answers, loaded when a prompt comes up). ids.json keeps every prompt's id forever:
 * the day's answers are stored under it, so a rebuild must never renumber.
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const wd = require('./wd.js');
const { FAMILIES, OCCUPATIONS } = require('./families.js');
const Oddball = require('../../games/oddball/engine.js');
const VIEWS = require('./views.js').load();

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'games', 'oddball', 'bank');
const IDS = path.join(__dirname, 'ids.json');
const CHUNK_BYTES = 110000;
const args = Object.fromEntries(process.argv.slice(2).map(a => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] ?? true] : [a, true]; }));
const only = args.only ? new Set(String(args.only).split(',')) : null;

// The game's own answer normaliser and word filter, so the builder agrees with it exactly.
const norm = Oddball.norm;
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
      let hit = null;
      try { hit = /^Q\d+$/.test(name) ? { id: name, ...(await wd.describe([name]))[name] } : await wd.search(name, want || undefined); } catch (e) { console.warn(`  [${f.id}] "${name}": ${e.message}`); continue; }
      if (hit && want && !want.test(hit.desc)) console.warn(`  [${f.id}] "${name}" -> ${hit.id} (${hit.desc})`);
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

// Names that are the same in every language ("Jurassic Park", most people) are only stored under
// "mul", with no English label, so both have to be asked for.
function answerQuery(pattern, ids, minSl) {
  return `SELECT ?s ?item ?label ?sl (GROUP_CONCAT(DISTINCT ?alt; separator="|") AS ?alts) WHERE {
  ${ids ? `VALUES ?s { ${ids.map(i => 'wd:' + i).join(' ')} }` : ''}
  ${pattern}
  ?item wikibase:sitelinks ?sl. FILTER(?sl >= ${minSl})
  OPTIONAL { ?item rdfs:label ?en. FILTER(lang(?en) = "en") }
  OPTIONAL { ?item rdfs:label ?mul. FILTER(lang(?mul) = "mul") }
  BIND(COALESCE(?en, ?mul) AS ?label) FILTER(BOUND(?label))
  OPTIONAL { ?item skos:altLabel ?alt. FILTER(lang(?alt) IN ("en", "mul")) }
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
function tidy(rows, { people, cap, brand, skip }) {
  const byKey = new Map();
  for (const r of rows) {
    let show = String(r.label || '').trim();
    if (!show || /^Q\d+$/.test(show)) continue;
    const bare = show.replace(SUFFIX, '').trim();
    if (bare) show = bare;
    // "mushroom gravy" -> "Mushroom gravy", but not "iPhone" or "will.i.am".
    if (!people && /^[a-zà-ÿ][^A-Z\s]*(\s|$)/.test(show)) show = show[0].toUpperCase() + show.slice(1);
    if (show.length > 48 || !clean(show) || skip?.test(show)) continue;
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
    // "Star Wars: Episode V – The Empire Strikes Back" is also "The Empire Strikes Back".
    const parts = show.split(/:\s+|\s+[–—-]\s+/), end = parts[parts.length - 1];
    if (parts.length > 1 && norm(end).length >= 5) alts.add(end);
    // "Toyota Corolla" is also just "Corolla".
    if (brand && show.toLowerCase().startsWith(brand.toLowerCase() + ' ') && norm(show.slice(brand.length)).length >= 2) alts.add(show.slice(brand.length + 1));
    // Readers a day; the number of Wikipedias only breaks ties among the unread.
    const views = VIEWS.get(r.item) || 0, rank = views + Math.min(0.4, (r.sl || 0) / 100);
    const prev = byKey.get(key);
    if (prev && prev.rank >= rank) { for (const a of alts) prev.alts.add(a); continue; }
    byKey.set(key, { show, key, alts: prev ? new Set([...prev.alts, ...alts]) : alts, views, rank });
  }
  let list = [...byKey.values()].sort((a, b) => b.rank - a.rank || a.show.localeCompare(b.show)).slice(0, cap);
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

// ---------- Categories and difficulty ----------

const CAT = {
  director: 'film', songs: 'music', 'band-songs': 'music', albums: 'music', 'solo-albums': 'music', members: 'music', 'bands-from': 'music',
  author: 'books', series: 'books', characters: 'film', universe: 'film', studio: 'film', network: 'film', developer: 'books',
  cars: 'things', companies: 'things', dishes: 'things', 'league-teams': 'sport', 'team-players': 'sport', clubs: 'sport',
  office: 'people', award: 'people', occupation: 'people', taxa: 'nature', moons: 'nature',
};
// The one-off prompts, by what they ask for. Anything not listed is a thing.
const KIND_CAT = [
  ['film', /film|sitcom|TV show|cartoon|soap opera|talk show|game show|anime|YouTube|podcast/i],
  ['music', /music|song|\bopera\b|ballet|symphony|carol|anthem|nursery|instrument|dance/i],
  ['books', /book|game|manga|comic|fairy|console|MMORPG|newspaper|magazine|creature|dragon|god|myth|Knight|board/i],
  ['sport', /sport|martial|yoga|stadium/i],
  ['nature', /breed|cloud|mineral|gemstone|rock|chemical|particle|bone|muscle|disease|phobia|vitamin|hormone|enzyme|constellation|star |galaxy|comet|asteroid|exoplanet|space|rocket|meteor|variety|unit|mathematical|polyg|polyh|herb/i],
  ['world', /World Heritage|skyscraper|bridge|park|zoo|museum|desert|waterfall|volcano|mountain|sea$|strait|canal|cave|glacier|archipelago|peninsula|hurricane|earthquake|territory|ethnic|empire|war$|battle|revolution|dynasty|period|civilization|treaty|religion|festival|holiday|party|organization|currency|alphabet|language|airline|subway/i],
];
const catOf = p => (p.fam === 'kinds' ? (KIND_CAT.find(([, re]) => re.test(p.q)) || ['things'])[0]
  : p.fam === 'occupation' && /player|boxer|swimmer|cricketer|driver|rower|athlete|cyclist|skier|golfer|skater|boarder/.test(p.q) ? 'sport'
  : p.fam === 'occupation' && /singer|rapper|composer|musician|songwriter|guitarist|pianist|conductor/.test(p.q) ? 'music'
  : p.fam === 'series' && p.q.startsWith('Name a film') ? 'film'
  : CAT[p.fam] || 'world');
// Well known enough for the daily: the best DAILY prompts of each category, by how many people read
// about the 8th answer on the list and about the subject. Below the floor a prompt is a deep cut
// however thin its category is. No family takes more than half a category while others have some left.
const DAILY = 90;
function markKnown(prompts) {
  const by = {};
  for (const p of prompts) {
    const v = p.answers.map(a => a.views), s = p.subjectViews;
    p.known = false;
    p.fame = Math.log(v[7] + 1) + 0.5 * Math.log(Math.min(4000, s ?? 2000) + 1);
    if (v[7] >= 60 && v.filter(x => x >= 25).length >= 12 && (s ?? 1e9) >= 500) (by[p.cat] = by[p.cat] || []).push(p);
  }
  for (const list of Object.values(by)) {
    list.sort((a, b) => b.fame - a.fame);
    const fams = {}, take = list.filter(p => (fams[p.fam] = (fams[p.fam] || 0) + 1) <= DAILY / 2).slice(0, DAILY);
    for (const p of list) if (take.length < DAILY && !take.includes(p)) take.push(p);
    for (const p of take) p.known = true;
  }
}

// ---------- Build ----------

// Students play this: no prompts about people best known, besides their work, for abuse cases.
const NO_SUBJECT = new Set(['Woody Allen', 'Roman Polanski', 'Leni Riefenstahl', 'Bill Cosby', 'R. Kelly', 'Sean Combs', 'Gary Glitter', 'Marilyn Manson', 'Chris Brown', 'XXXTentacion', '6ix9ine', 'Burzum', 'Mayhem']);
// Answers a family should leave out: songs that are medleys, and states that no longer exist.
const SKIP = [
  [/songs$/, /\/|medley/i],
  [/^(continent|neighbours)$/, /\bEmpire\b|Soviet|Yugoslavia|Czechoslovakia|^(German Democratic|Prussia|Nazi)|^Kingdom of/],
];

async function main() {
  const ids = fs.existsSync(IDS) ? JSON.parse(fs.readFileSync(IDS, 'utf8')) : { next: 1000, keys: {} };
  const prompts = [], augs = [];
  const handQ = new Set(HAND.map(p => qKey(p.q)));
  const seenQ = new Set(handQ);

  for (const f of FAMILIES) {
    if (only && !only.has(f.id)) continue;
    const t0 = Date.now();
    const minSl = f.minSl ?? 1, cap = f.cap || 1500, min = Math.max(f.min || 0, Oddball.MIN_ANSWERS);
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
          if (NO_SUBJECT.has(s.label)) continue;
          const q = f.id === 'kinds' ? s.extra.q : job.q(s);
          const qk = qKey(q);
          if (seenQ.has(qk)) continue;
          const list = tidy(by[s.id] || [], { people: f.people, cap, skip: SKIP.find(([id]) => id.test(f.id))?.[1], brand: f.id === 'cars' ? q.replace('Name a car model made by ', '') : null });
          if (list.length < min) continue;
          seenQ.add(qk);
          const key = `${f.id}:${job.tag ? job.tag + ':' : ''}${s.id}`;
          if (!ids.keys[key]) ids.keys[key] = ids.next++;
          prompts.push({ id: ids.keys[key], key, q, answers: list, fam: f.id, people: !!f.people, subjectViews: f.id === 'kinds' || f.fixed ? undefined : VIEWS.get(s.id) || 0 });
          made++;
        }
      }
    }
    console.log(`${f.id}: ${made} prompts from ${tried} subjects (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  if (ids.next > 9999) throw new Error('prompt ids must stay under 10000 (database rule)');

  // A prompt dropped this build (too few answers now) keeps its id reserved in ids.json.
  prompts.sort((a, b) => a.id - b.id);
  for (const p of prompts) p.cat = catOf(p);
  markKnown(prompts);
  report(prompts, augs);
  if (args.list) for (const c of Object.keys(Oddball.CATS)) console.log(`\n${c}: ` + prompts.filter(p => p.cat === c && p.known).sort((a, b) => b.fame - a.fame).map(p => `${p.q.replace(/^Name (an?|the|someone who has) /, '')} [${Math.round(p.answers[7].views)}]`).join('; '));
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
  const cats = {};
  for (const p of prompts) (cats[p.cat] = cats[p.cat] || [0, 0])[p.known ? 0 : 1]++;
  console.log(`\n${prompts.length} prompts (${JSON.stringify(fams)})`);
  console.log(`[well known, deep cuts] per category: ${JSON.stringify(cats)}`);
  if (sizes.length) console.log(`answers per prompt: median ${sizes[sizes.length >> 1]}, min ${sizes[0]}, max ${sizes[sizes.length - 1]}; ${augs.length} hand prompts extended`);
}

function write(prompts, augs) {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (/^c\d+\.js$/.test(f)) fs.unlinkSync(path.join(OUT, f));
  const chunks = [[]];
  let bytes = 0;
  const entries = [
    ...augs.map(a => ({ aug: a.hand, a: a.answers.map(x => [x.show, ...x.alts]) })),
    ...prompts.map(p => ({ id: p.id, a: p.answers.map(x => [x.show, ...x.alts]) })),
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
    p: prompts.map(p => [p.id, p.q, where[p.id], p.cat, p.known ? 1 : 0, p.people ? 1 : 0]),
    aug: Object.fromEntries(augs.map(a => [a.hand, where['h' + a.hand]])),
  };
  fs.writeFileSync(path.join(OUT, 'index.js'), `/* Oddball's Wikidata prompt bank: [id, question, chunk, category, well known?, people?]. Built by tools/oddball-bank/build.js; don't edit by hand. */\nwindow.ODDBALL_BANK = ${JSON.stringify(index)};\n`);
  const total = fs.readdirSync(OUT).reduce((t, f) => t + fs.statSync(path.join(OUT, f)).size, 0);
  console.log(`wrote ${chunks.length} chunks + index (${(total / 1e6).toFixed(1)} MB) to ${path.relative(ROOT, OUT)}`);
}

main().catch(e => { console.error(e); process.exit(1); });
