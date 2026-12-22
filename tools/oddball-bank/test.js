'use strict';
/* Checks Oddball's rules (engine.js) and the built bank. DEV ONLY, no network.
 *   node tools/oddball-bank/test.js [--days=60] */
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const E = require('../../games/oddball/engine.js');
const GAME = path.join(__dirname, '..', '..', 'games', 'oddball');
const DAYS = +(process.argv.find(a => a.startsWith('--days='))?.slice(7) || 60);

const ctx = { window: {} };
vm.createContext(ctx);
const run = f => vm.runInContext(fs.readFileSync(path.join(GAME, f), 'utf8'), ctx);
run('prompts.js');
run('bank/index.js');
for (const f of fs.readdirSync(path.join(GAME, 'bank'))) if (/^c\d+\.js$/.test(f)) run('bank/' + f);
const BANK = ctx.window.ODDBALL_BANK, rows = {};
for (const c of Object.values(ctx.window.ODDBALL_CHUNKS)) for (const e of c) rows[e.aug ? 'h' + e.aug : e.id] = e.a;

const hand = ctx.window.ODDBALL_PROMPTS.map(E.handPrompt).filter(p => p.answers.length >= E.MIN_ANSWERS || BANK.aug[p.id] != null);
for (const p of hand) if (rows['h' + p.id]) E.fill(p, rows['h' + p.id]);
const bank = BANK.p.map(([id, q, chunk, cat, known, people]) => { const p = E.blank({ id, q, chunk, cat, known: !!known, people: !!people }); E.fill(p, rows[id] || []); return p; });
const all = hand.concat(bank), find = re => bank.find(p => re.test(p.q));

let n = 0, bad = 0;
const test = (name, fn) => { n++; try { fn(); console.log('ok   ' + name); } catch (e) { bad++; console.log(`FAIL ${name}\n     ${e.message.split('\n').slice(0, 6).join('\n     ')}`); } };
const says = (p, text, want) => assert.strictEqual(E.match(p, text)?.show ?? null, want, `"${text}" on "${p.q}"`);

const sample = E.blank({ id: 1, q: 'Name a film directed by Steven Spielberg', cat: 'film', known: true });
E.fill(sample, [['Jaws'], ['Jurassic Park'], ['The Lost World: Jurassic Park', 'The Lost World'], ['Indiana Jones and the Last Crusade'], ['Indiana Jones and the Temple of Doom'], ['Rocky 4'], ['Schindler\'s List'], ['Amélie'], ['Berries'], ['1941']]);
test('spelling, case, accents, articles and plurals', () => {
  says(sample, 'jaws', 'Jaws'); says(sample, 'the jaws', 'Jaws'); says(sample, 'AMELIE', 'Amélie'); says(sample, 'schindlers list', 'Schindler\'s List');
  says(sample, 'lost world', 'The Lost World: Jurassic Park'); says(sample, 'berry', 'Berries');
});
test('typos in longer words only', () => {
  says(sample, 'jurasic park', 'Jurassic Park'); says(sample, 'shindlers list', 'Schindler\'s List'); says(sample, 'jaxs', null);
});
test('numbers are never typos', () => { says(sample, 'rocky 3', null); says(sample, '1942', null); });
test('part of a title, only when one answer has it', () => { says(sample, 'temple of doom', 'Indiana Jones and the Temple of Doom'); says(sample, 'indiana jones', null); });
test('words of the question are not an answer', () => { says(sample, 'film', null); says(sample, 'spielberg', null); says(sample, '   ', null); });

test('rarity rises down a list and spans every tier', () => {
  for (const len of [15, 40, 200, 1500]) {
    const xs = Array.from({ length: len }, (_, i) => E.rankX(i + 1, len));
    assert(xs.every((x, i) => !i || x >= xs[i - 1]), 'order');
    assert.strictEqual(E.tierOf(xs[0]), 0);
    assert.strictEqual(new Set(xs.map(E.tierOf)).size >= 5, true, `tiers on a list of ${len}: ${[...new Set(xs.map(E.tierOf))]}`);
    if (len >= 20) assert.strictEqual(E.tierOf(xs[len - 1]), E.TOP);
  }
});
test('real answers move a tier by one at most, and reuse drops one', () => {
  const [top, last] = [sample.answers[0], sample.answers[9]], base = E.rarity(sample, last).tier;
  assert(E.rarity(sample, top, { x: 500 }).tier <= 1);
  assert(E.rarity(sample, last, { [last.key]: 500 }).tier >= base - 1);
  assert.strictEqual(E.rarity(sample, last, null, true).tier, base - 1);
  assert.strictEqual(E.rarity(sample, top, null, true).tier, 0);
});
test('twists leave enough answers and accept only those that fit', () => {
  let made = 0;
  for (const [i, p] of all.entries()) {
    const t = E.twisted(p, E.rng(i + 5));
    if (!t.twist) continue;
    made++;
    assert(t.twist.x.size >= 12, p.q);
    for (const a of p.answers.slice(0, 60)) assert.strictEqual(E.fits(t, a, a.show), t.twist.x.has(a.key), `${p.q}: ${a.show} / ${t.twist.text}`);
    assert([...t.twist.x.values()].some(x => E.tierOf(x) >= 3), `${p.q}: nothing rare with "${t.twist.text}"`);
  }
  assert(made > all.length * 0.5, `only ${made} of ${all.length} prompts can take a twist`);
});
test('the bank: enough answers, unique ids and questions, each findable by its own name', () => {
  assert.strictEqual(new Set(all.map(p => p.id)).size, all.length, 'ids');
  assert.strictEqual(new Set(all.map(p => p.q)).size, all.length, 'questions');
  for (const p of all) {
    assert(p.answers.length >= E.MIN_ANSWERS, `${p.q}: ${p.answers.length}`);
    for (const a of p.answers) assert(E.match(p, a.show), `${p.q}: ${a.show} not found`);
    assert(!/Q\d{3,}|undefined|null/.test(p.q), p.q);
    assert(E.CATS[p.cat], `${p.q}: ${p.cat}`);
  }
});
test(`${DAYS} days: seven different prompts, no repeats, same for everyone`, () => {
  const last = new Map();
  let repeats = [];
  for (let no = 32; no < 32 + DAYS; no++) {
    const set = E.dailyPrompts(all, no);
    assert.strictEqual(new Set(set).size, 7, `day ${no}`);
    assert.deepStrictEqual(set.map(p => p.id), E.dailyPrompts(all, no).map(p => p.id));
    assert(set.every(p => p.known), `day ${no} has a deep cut`);
    assert(new Set(set.map(p => p.cat)).size >= 5, `day ${no}: ${set.map(p => p.cat)}`);
    for (const p of set) { if (last.has(p.id)) repeats.push(`${p.q} (${p.cat}, day ${last.get(p.id)} and ${no})`); last.set(p.id, no); }
  }
  assert.strictEqual(repeats.length, 0, `${repeats.length} repeats:\n${repeats.slice(0, 5).join('\n')}`);
});
test('three twists a round, never on the first prompt', () => {
  for (let no = 1; no <= 60; no++) {
    const round = E.addTwists(E.dailyPrompts(all, no), no * 1009), n = round.filter(p => p.twist).length;
    assert.strictEqual(n, 3, `day ${no}: ${n}`);
    assert(!round[0].twist);
    for (const p of round) if (p.twist) assert.strictEqual(E.tierOf(Math.max(...p.twist.x.values())), E.TOP, `${p.q}: no Oddball with "${p.twist.text}"`);
  }
});

const cats = {};
for (const p of all) (cats[p.cat] = cats[p.cat] || [0, 0])[p.known ? 0 : 1]++;
console.log(`\n${all.length} prompts; [well known, deep cuts]: ${JSON.stringify(cats)}\n${n - bad} of ${n} passed`);
process.exit(bad ? 1 : 0);
