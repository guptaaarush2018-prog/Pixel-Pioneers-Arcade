'use strict';
/* Wikidata access for the Oddball bank builder: SPARQL queries and entity lookups, each cached
   on disk (cache/, gitignored) so a rebuild only asks Wikidata about what changed. Requests go
   one at a time with a pause between, as Wikidata's query service asks of bots. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const CACHE = path.join(__dirname, 'cache');
const UA = 'trivia-list-builder/1.0 (offline build script)';
const ENDPOINT = 'https://query.wikidata.org/sparql';
const PREFIXES = `PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX bd: <http://www.bigdata.com/rdf#>
`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let last = 0;
// --cached: build from what's already on disk and never ask Wikidata (anything missing is skipped).
const offline = process.argv.includes('--cached');

async function polite() {
  const wait = last + 1200 - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now();
}

function cached(kind, key, make) {
  fs.mkdirSync(CACHE, { recursive: true });
  const f = path.join(CACHE, `${kind}-${crypto.createHash('sha1').update(key).digest('hex').slice(0, 20)}.json`);
  if (fs.existsSync(f)) return Promise.resolve(JSON.parse(fs.readFileSync(f, 'utf8')));
  if (offline) return Promise.reject(new Error('not in the cache'));
  return make().then(v => { if (v !== undefined) fs.writeFileSync(f, JSON.stringify(v)); return v; });
}

// Rows as plain objects: entity URIs become their Q-ids, numbers become numbers.
function rows(json) {
  return json.results.bindings.map(b => Object.fromEntries(Object.entries(b).map(([k, v]) => {
    let x = v.value;
    if (v.type === 'uri' && x.startsWith('http://www.wikidata.org/entity/')) x = x.slice(31);
    else if (v.datatype && /#(integer|decimal|double)$/.test(v.datatype)) x = Number(x);
    return [k, x];
  })));
}

async function sparql(query, { tries = 8 } = {}) {
  return cached('q', query, async () => {
    for (let k = 0; k < tries; k++) {
      await polite();
      let res;
      try {
        res = await fetch(ENDPOINT, { method: 'POST', headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ query: PREFIXES + query }), signal: AbortSignal.timeout(90000) });
      } catch (e) { console.warn('  [wd] network', e.message); await sleep(5000 * (k + 1)); continue; }
      if (res.ok) return rows(await res.json());
      const body = (await res.text()).slice(0, 300).replace(/\s+/g, ' ');
      if (res.status === 429 || res.status >= 500) {
        const ra = +res.headers.get('retry-after') || 0;
        console.warn(`  [wd] ${res.status}, retrying (${body.slice(0, 120)})`);
        // A query that times out (500 with TimeoutException) won't succeed by retrying.
        if (/TimeoutException|timeout/i.test(body)) throw new Error('query timed out');
        // 429: the service's per-minute query-time budget is spent; it says when to come back.
        await sleep(Math.max(ra * 1000, res.status === 429 ? 30000 * (k + 1) : 8000 * (k + 1)));
        continue;
      }
      throw new Error(`SPARQL ${res.status}: ${body}`);
    }
    throw new Error('SPARQL failed after retries');
  });
}

// Labels and descriptions for a list of Q-ids (to check a hand-picked list says what we think).
async function describe(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    const json = await cached('e', 'mul,' + part.join(','), async () => {
      const u = `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels|descriptions&languages=en|mul&ids=${part.join('|')}`;
      for (let k = 0; ; k++) {
        await polite();
        const res = await fetch(u, { headers: { 'User-Agent': UA } });
        if (res.ok) return res.json();
        if (k > 5 || (res.status !== 429 && res.status < 500)) throw new Error('wbgetentities ' + res.status);
        await sleep(Math.max((+res.headers.get('retry-after') || 0) * 1000, 10000 * (k + 1)));
      }
    });
    for (const [id, e] of Object.entries(json.entities || {})) out[id] = { label: e.labels?.en?.value || e.labels?.mul?.value || null, desc: e.descriptions?.en?.value || '' };
  }
  return out;
}

// The best match for a name (wbsearchentities' top hit, optionally the first whose
// description matches `want`).
async function search(name, want) {
  const json = await cached('s', name, async () => {
    const u = `https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=10&search=${encodeURIComponent(name)}`;
    for (let k = 0; k < 6; k++) {
      await polite();
      const res = await fetch(u, { headers: { 'User-Agent': UA } });
      const out = res.ok ? await res.json() : null;
      // "Search is too busy" comes back as a 200 with an error in it: wait, and never cache it.
      if (out && !out.error) return out;
      console.warn(`  [wd] search ${out ? out.error.code : res.status}, retrying`);
      await sleep(5000 * (k + 1));
    }
    throw new Error('search failed after retries');
  });
  const hits = json.search || [];
  // Descriptions get reworded, so an exact name counts too when none of them match.
  const hit = !want ? hits[0] : hits.find(h => want.test(h.description || ''))
    || hits.find(h => (h.label || '').toLowerCase() === name.toLowerCase() && !/family name|given name|disambiguation|scientific article|album|single|song|film by|painting/i.test(h.description || ''));
  return hit ? { id: hit.id, label: hit.label, desc: hit.description || '' } : null;
}

module.exports = { sparql, describe, search };
