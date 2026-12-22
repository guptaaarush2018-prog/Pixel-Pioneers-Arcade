'use strict';
/* How well known each answer is: how many people read its English Wikipedia article in a day.
 *
 *   node tools/oddball-bank/views.js <dir>
 *
 * <dir> holds two kinds of download (about 500 MB each) from dumps.wikimedia.org:
 *   props.sql.gz   enwiki/latest/enwiki-latest-page_props.sql.gz (page id -> Wikidata id)
 *   *.bz2          one or more days of other/pageview_complete/<year>/<month>/pageviews-<day>-user.bz2
 *                  (page id -> views). Two days a few weeks apart smooth out the news.
 * The result, cache/views.tsv, covers every article, so it doesn't need redoing when the bank
 * grows. build.js reads it through load(). */
const fs = require('fs'), path = require('path'), zlib = require('zlib'), readline = require('readline');
const { spawn } = require('child_process');
const VIEWS = path.join(__dirname, 'cache', 'views.tsv');

// Map of Wikidata id -> views a day. Missing = no English article, or hardly anyone reads it.
function load() {
  if (!fs.existsSync(VIEWS)) throw new Error('cache/views.tsv is missing: run views.js first (see the note at its top)');
  return new Map(fs.readFileSync(VIEWS, 'utf8').split('\n').filter(Boolean).map(l => { const [id, n] = l.split('\t'); return [id, +n]; }));
}

// { page id: views } from one day's file: "wiki title pageid platform views hours".
async function day(file) {
  const sum = new Map();
  const p = spawn('sh', ['-c', 'bzip2 -dc "$1" | LC_ALL=C grep "^en.wikipedia "', 'sh', file], { stdio: ['ignore', 'pipe', 'inherit'] });
  for await (const l of readline.createInterface({ input: p.stdout, crlfDelay: Infinity })) {
    const [, , id, , n] = l.split(' ');
    if (id !== 'null') sum.set(+id, (sum.get(+id) || 0) + (+n || 0));
  }
  return sum;
}
async function qids(file) {
  const out = new Map();
  for await (const l of readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity }))
    if (l.includes("'wikibase_item'")) for (const m of l.matchAll(/\((\d+),'wikibase_item','(Q\d+)'/g)) out.set(+m[1], m[2]);
  return out;
}

async function main(dir) {
  const days = fs.readdirSync(dir).filter(f => f.endsWith('.bz2'));
  const [ids, ...sums] = await Promise.all([qids(path.join(dir, 'props.sql.gz')), ...days.map(f => day(path.join(dir, f)))]);
  const out = [];
  for (const [page, q] of ids) {
    // The geometric mean: a page in the news on one of the days doesn't jump the queue.
    const v = Math.exp(sums.reduce((t, s) => t + Math.log(1 + (s.get(page) || 0)), 0) / sums.length) - 1;
    if (v >= 0.5) out.push(`${q}\t${Math.round(v * 10) / 10}`);
  }
  fs.writeFileSync(VIEWS, out.join('\n') + '\n');
  console.log(`${out.length} of ${ids.size} articles, ${days.length} days: VIEWSDONE`);
}

module.exports = { load };
if (require.main === module) main(process.argv[2]).catch(e => { console.error(e); process.exit(1); });
