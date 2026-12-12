// Plays whole Inkwell Atlas runs with a simple greedy bot, to catch rule crashes and check balance.
//   node tools/inkwell-sim/sim.js [runs per hero, default 200] [--verbose] [--smart] [--plan] [--endless] [hero]
// --plan tries every play on a copy of the fight and keeps the best one, which is close to a
// careful player; use it to tune the later acts and Endless.
const Core = require('../../games/inkwell-atlas/core.js');
const D = Core.D;
const runsPer = +(process.argv[2] || 200);
const verbose = process.argv.includes('--verbose');
const plan = process.argv.includes('--plan');
const endless = process.argv.includes('--endless');
const smart = plan || process.argv.includes('--smart');

// ---------- Planning bot ----------
function cloneRun(run) {
  const cb = run.cb, card = c => ({ ...c });
  return {
    ...run, rng: { ...run.rng }, stats: { ...run.stats }, deck: run.deck.map(card), relics: run.relics.slice(),
    cb: {
      ...cb, hand: cb.hand.map(card), draw: cb.draw.map(card), discard: cb.discard.map(card), exhaust: cb.exhaust.map(card), powers: cb.powers.slice(),
      p: { ...cb.p, st: { ...cb.p.st } }, enemies: cb.enemies.map(e => ({ ...e, st: { ...e.st }, hist: e.hist.slice() })),
    },
  };
}
const P_VAL = { might: 9, mightTemp: 0, poise: 7, cogs: 7, ward: 4, brambles: 3, metal: 5, demon: 24, venom: 8, noxious: 14, storm: 14, flywheel: 16, capacitor: 8, grand: 22, perpetual: 22, nextEnergy: 6, nextDraw: 4, mend: 5, keepBlock: 2, contagion: 6, dazed: -5, exposed: -6, brittle: -4, blight: -4, soaked: -6, glow: 2.2, pilot: 16, tallflame: 5, prism: 4, ashes: 4, everflame: 16 };
function value(run) {
  const cb = run.cb, p = cb.p;
  if (cb.over) return cb.won ? 1e5 + p.hp * 10 : -1e6;
  let v = 0, inc = 0;
  for (const e of Core.alive(cb)) {
    const m = e.intent?.move || {};
    if (m.dmg) inc += Core.attackValue(e, p, m.dmg) * (m.hits || 1);
    const b = e.st.blight || 0;
    v -= Math.max(1, e.hp - b * Math.min(4, (b + 1) / 2)) + 14 + e.block * 0.6;
    v -= (e.st.might || 0) * 2 + (e.st.reborn ? e.max / 2 + 14 : 0);
    v += Math.min(3, e.st.exposed || 0) * 5 + Math.min(3, e.st.dazed || 0) * 3;
  }
  const lost = Math.max(0, inc - p.block);
  if (lost >= p.hp) v -= 5000;
  v -= lost * (p.hp < p.max * 0.5 ? 3 : 2);
  v += p.hp * 2.2 + Math.min(p.block, inc) * 0.1;
  const rush = cb.turn > 6 ? 0.5 : 1;
  for (const [k, n] of Object.entries(p.st)) v += (P_VAL[k] || 0) * n * rush;
  v += cb.energy * 1.5 + cb.hand.filter(c => Core.playable(run, c)).length * 1.5;
  return v;
}
function bestPlay(run) {
  const base = value(run);
  let best = null, bv = base - cbWaste(run);
  const seen = new Set();
  run.cb.hand.forEach((c, i) => {
    if (!Core.playable(run, c)) return;
    const targets = Core.needsTarget(c) ? run.cb.enemies.map((e, j) => j).filter(j => !run.cb.enemies[j].dead) : [-1];
    for (const j of targets) {
      const key = `${c.id}${c.up}:${j}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const r = cloneRun(run);
      Core.play(r, r.cb.hand[i], j < 0 ? null : r.cb.enemies[j]);
      const v = value(r);
      if (v > bv) { bv = v; best = { c, t: j < 0 ? null : run.cb.enemies[j] }; }
    }
  });
  return best;
}
// Deck choices by rehearsal: fight this act's boss a few times with each option.
function rehearse(run, change, n = 10) {
  const boss = run.bosses[run.act - 1];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const r = { ...run, cb: null, rng: { ...run.rng, cmb: 7919 * (i + 1) }, stats: { ...run.stats }, deck: run.deck.map(c => ({ ...c })), relics: run.relics.slice(), hp: run.maxHp, phoenix: true };
    change(r);
    r.hp = Math.min(r.maxHp, Math.max(r.hp, Math.round(r.maxHp * 0.85)));
    const cb = Core.startCombat(r, boss, 'boss');
    for (let t = 0; t < 40 && !cb.over; t++) {
      for (let g = 0, b; g < 40 && !cb.over && (b = bestPlay(r)); g++) Core.play(r, b.c, b.t);
      if (!cb.over) for (const step of Core.endTurn(r)) step();
    }
    const foe = cb.enemies.filter(e => e.boss), left = foe.reduce((x, e) => x + e.hp, 0) / foe.reduce((x, e) => x + e.max, 0);
    total += cb.won ? 1 + cb.p.hp / cb.p.max : 1 - left;
  }
  return total / n;
}
function choose(run, opts, baseline = -1) {
  let best = -1, bv = baseline;
  opts.forEach((o, i) => { const v = rehearse(run, o); if (v > bv) { bv = v; best = i; } });
  return best;
}
const cbWaste = run => run.cb.energy * 1.5;

function fight(run, enemies, kind) {
  const cb = Core.startCombat(run, enemies, kind);
  let turns = 0;
  while (!cb.over && turns < 80) {
    turns++;
    if (plan) for (let g = 0, b; g < 40 && !cb.over && (b = bestPlay(run)); g++) Core.play(run, b.c, b.t);
    // Play cards until nothing is playable: powers first, then whatever costs most.
    for (let guard = 0; !plan && guard < 30 && !cb.over; guard++) {
      const hand = cb.hand.filter(c => Core.playable(run, c));
      if (!hand.length) break;
      const incoming = Core.alive(cb).reduce((s, e) => s + (e.intent?.move?.dmg || 0) * (e.intent?.move?.hits || 1), 0);
      const score = c => {
        const d = Core.cardDef(c);
        if (d.type === 'pow') return 100;
        if (d.type === 'skl' && incoming > cb.p.block) return 50 + Core.cost(c);
        if (d.type === 'atk') return 40 + Core.cost(c);
        return 10 + Core.cost(c);
      };
      hand.sort((a, b) => score(b) - score(a));
      const c = hand[0];
      const live = Core.alive(cb).sort((a, b) => a.hp - b.hp);
      if (!Core.play(run, c, live[0])) break;
    }
    if (cb.over) break;
    for (const step of Core.endTurn(run)) step();
  }
  if (!cb.over) throw new Error(`fight never ended (${enemies.join(',')})`);
  return cb.won;
}

function rewards(run, kind) {
  const rw = Core.finishCombat(run, kind);
  run.gold += rw.gold;
  if (plan) {
    const i = choose(run, rw.cards.map(c => r => Core.addCard(r, c.id, c.up)), rehearse(run, () => {}) - 0.01);
    if (i >= 0) Core.addCard(run, rw.cards[i].id, rw.cards[i].up);
    if (rw.relic) Core.gainRelic(run, rw.relic);
    if (rw.bossRelics?.length) Core.gainRelic(run, rw.bossRelics[choose(run, rw.bossRelics.map(id => r => Core.gainRelic(r, id)))]);
    return;
  }
  const rank = id => ({ r: 3, u: 2, c: 1 }[D.CARDS[id]?.rar] || 0);
  const best = rw.cards.slice().sort((a, b) => rank(b.id || b) - rank(a.id || a))[0];
  if (best && (smart ? (rank(best.id || best) >= 2 && run.deck.length < 26) || run.deck.length < 18 : Math.random() < 0.7)) Core.addCard(run, best.id || best);
  if (rw.relic) Core.gainRelic(run, rw.relic);
  if (rw.bossRelics?.length) Core.gainRelic(run, rw.bossRelics[0]);
}

function playRun(hero, seed) {
  const run = Core.newRun({ hero, seed });
  const seenTypes = {};
  for (let safety = 0; safety < 2000 && !run.over; safety++) {
    const opts = Core.reachable(run);
    if (!opts.length) throw new Error('no reachable nodes at row ' + run.row);
    const hurt = run.hp < run.maxHp * 0.65;
    const pref = n => (n.type === 'rest' && hurt ? 5 : 0) + (n.type === 'elite' ? (hurt || (run.act === 1 && run.row < 4) ? -5 : 1) : 0) + (n.type === 'shop' && run.gold > 150 ? 2 : 0) + Math.random();
    const node = smart ? opts.slice().sort((a, b) => pref(b) - pref(a))[0] : opts[Math.floor(Math.random() * opts.length)];
    const what = Core.enter(run, node);
    seenTypes[what.type] = (seenTypes[what.type] || 0) + 1;
    if (what.enemies) {
      const kind = what.boss ? 'boss' : what.elite ? 'elite' : 'fight';
      if (!fight(run, what.enemies, kind)) { run.over = true; run.killer = `${kind}:${what.enemies.join('+')}@${run.act}.${run.row}`; break; }
      rewards(run, kind);
    } else if (what.type === 'event') {
      const ev = D.EVENTS.find(e => e.id === what.event);
      const choices = ev.choices(run, Core.API).filter(c => c.ok);
      const pick = choices[Math.floor(Math.random() * choices.length)];
      const res = pick.go(run) || {};
      if (res.fight) {
        if (!fight(run, res.fight, res.elite ? 'elite' : 'fight')) { run.over = true; break; }
        rewards(run, res.elite ? 'elite' : 'fight');
      }
    } else if (what.type === 'shop') {
      const shop = what.shop;
      const items = [...(shop.cards || []), ...(shop.relics || [])];
      for (const it of items) if (run.gold >= (it.price || 1e9) && Math.random() < 0.5) Core.buy(run, shop, it);
      const bad = Core.removable(run)[0];
      if (bad && run.gold >= run.removeCost) Core.buyRemoval(run, shop, bad.uid);
    } else if (what.type === 'rest') {
      if (run.hp < run.maxHp * 0.6 || !Core.upgradable(run).length) Core.restHeal(run);
      else {
        const ups = Core.upgradable(run).filter((c, i, a) => a.findIndex(x => x.id === c.id) === i);
        Core.upgrade(run, ups[plan ? Math.max(0, choose(run, ups.map(c => r => Core.upgrade(r, c.uid)))) : 0].uid);
      }
    } else if (what.type === 'treasure') {
      if (what.relic) Core.gainRelic(run, what.relic);
      run.gold += what.gold || 0;
    }
    if (run.over) break;
    const r = Core.completeNode(run);
    if (r === 'win' && !endless) break;
    if (r === 'win' || r === 'endless') { Core.nextEndless(run); Core.takeOmen(run, Core.omenChoices(run)[0]); }
  }
  return { killer: run.killer, won: run.won, act: run.act, floors: run.stats.floors, score: Core.score(run), deck: run.deck.length, relics: run.relics.length, seenTypes };
}

let crashes = 0;
const only = process.argv.find(a => D.HEROES[a]);
for (const hero of only ? [only] : Object.keys(D.HEROES)) {
  const res = [];
  for (let i = 0; i < runsPer; i++) {
    try { res.push(playRun(hero, 1000 + i)); }
    catch (e) { crashes++; if (crashes <= 5) console.log(`CRASH ${hero} seed ${1000 + i}:`, e.stack.split('\n').slice(0, 4).join('\n  ')); }
  }
  const wins = res.filter(r => r.won).length;
  const acts = [1, 2, 3, 4, 5].map(a => res.filter(r => r.act === a && !r.won).length);
  const avg = k => (res.reduce((s, r) => s + r[k], 0) / Math.max(1, res.length)).toFixed(1);
  console.log(`${hero.padEnd(11)} runs ${res.length}  wins ${wins} (${(100 * wins / Math.max(1, res.length)).toFixed(0)}%)  died in act 1-5: ${acts.join('/')}  avg floors ${avg('floors')}  reached act 2-5: ${[2, 3, 4, 5].map(a => res.filter(r => r.act >= a).length).join('/')}  avg score ${avg('score')}  max score ${Math.max(...res.map(r => r.score))}`);
  if (endless) console.log('            endless acts reached by winners:', res.filter(r => r.won).map(r => r.act - Core.LAST_ACT).sort((a, b) => a - b).join(' '));
  if (verbose) { const k = {}; res.forEach(r => r.killer && (k[r.killer.split('@')[0]] = (k[r.killer.split('@')[0]] || 0) + 1)); console.log(Object.entries(k).sort((a, b) => b[1] - a[1]).slice(0, 8)); }
}
console.log(crashes ? `${crashes} crashes` : 'no crashes');
process.exit(crashes ? 1 : 0);
