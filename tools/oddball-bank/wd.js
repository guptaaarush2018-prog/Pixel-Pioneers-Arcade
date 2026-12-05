'use strict';
/* Wikidata access for the Oddball bank builder: SPARQL queries and entity lookups, each cached
   on disk (cache/, gitignored) so a rebuild only asks Wikidata about what changed. Requests go
   one at a time with a pause between, as Wikidata's query service asks of bots. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const CACHE = path.join(__dirname, 'cache');
const UA = 'PixelPioneersArcade-OddballBank/1.0 (offline build script; https://www.wikidata.org/wiki/Wikidata:Data_access)';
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

async function polite() {
  const wait = last + 1200 - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now();
}

function cached(kind, key, make) {
  fs.mkdirSync(CACHE, { recursive: true });
  const f = path.join(CACHE, `${kind}-${crypto.createHash('sha1').update(key).digest('hex').slice(0, 20)}.json`);
  if (fs.existsSync(f)) return Promise.resolve(JSON.parse(fs.readFileSync(f, 'utf8')));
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
    const json = await cached('e', part.join(','), async () => {
      await polite();
      const u = `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels|descriptions&languages=en&ids=${part.join('|')}`;
      const res = await fetch(u, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error('wbgetentities ' + res.status);
      return res.json();
    });
    for (const [id, e] of Object.entries(json.entities || {})) out[id] = { label: e.labels?.en?.value || null, desc: e.descriptions?.en?.value || '' };
  }
  return out;
}

// The best match for a name (wbsearchentities' top hit, optionally the first whose
// description matches `want`).
async function search(name, want) {
  const json = await cached('s', name, async () => {
    await polite();
    const u = `https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=10&search=${encodeURIComponent(name)}`;
    const res = await fetch(u, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error('wbsearchentities ' + res.status);
    return res.json();
  });
  const hits = json.search || [];
  const hit = want ? hits.find(h => want.test(h.description || '')) : hits[0];
  return hit ? { id: hit.id, label: hit.label, desc: hit.description || '' } : null;
}

module.exports = { sparql, describe, search };
