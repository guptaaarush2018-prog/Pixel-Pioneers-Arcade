// Plays whole Inkwell Atlas runs with a simple greedy bot, to catch rule crashes and check balance.
//   node tools/inkwell-sim/sim.js [runs per hero, default 200] [--verbose]
const Core = require('../../games/inkwell-atlas/core.js');
const D = Core.D;
const runsPer = +(process.argv[2] || 200);
const verbose = process.argv.includes('--verbose');
const smart = process.argv.includes('--smart');

function fight(run, enemies, kind) {
  const cb = Core.startCombat(run, enemies, kind);
  let turns = 0;
  while (!cb.over && turns < 80) {
    turns++;
    // Play cards until nothing is playable: powers first, then whatever costs most.
    for (let guard = 0; guard < 30 && !cb.over; guard++) {
      const hand = cb.hand.filter(c => Core.playable(run, c));
      if (!hand.length) break;
      const incoming = Core.alive(cb).reduce((s, e) => s + (e.intent?.move?.dmg || 0) * (e.intent?.move?.times || 1), 0);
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
  const rank = id => ({ r: 3, u: 2, c: 1 }[D.CARDS[id]?.rar] || 0);
  const best = rw.cards.slice().sort((a, b) => rank(b.id || b) - rank(a.id || a))[0];
  if (best && (smart ? rank(best.id || best) >= 2 || run.deck.length < 18 : Math.random() < 0.7)) Core.addCard(run, best.id || best);
  if (rw.relic) Core.gainRelic(run, rw.relic);
  if (rw.bossRelics?.length) Core.gainRelic(run, rw.bossRelics[0]);
}

function playRun(hero, seed) {
  const run = Core.newRun({ hero, seed });
  const seenTypes = {};
  for (let safety = 0; safety < 200 && !run.over; safety++) {
    const opts = Core.reachable(run);
    if (!opts.length) throw new Error('no reachable nodes at row ' + run.row);
    const hurt = run.hp < run.maxHp * 0.6;
    const pref = n => (n.type === 'rest' && hurt ? 5 : 0) + (n.type === 'elite' ? (hurt ? -5 : 1) : 0) + (n.type === 'shop' && run.gold > 150 ? 2 : 0) + Math.random();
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
      else Core.upgrade(run, Core.upgradable(run)[0].uid);
    } else if (what.type === 'treasure') {
      if (what.relic) Core.gainRelic(run, what.relic);
      run.gold += what.gold || 0;
    }
    if (run.over) break;
    const r = Core.completeNode(run);
    if (r === 'win') break;
  }
  return { killer: run.killer, won: run.won, act: run.act, floors: run.stats.floors, score: Core.score(run), deck: run.deck.length, relics: run.relics.length, seenTypes };
}

let crashes = 0;
for (const hero of Object.keys(D.HEROES)) {
  const res = [];
  for (let i = 0; i < runsPer; i++) {
    try { res.push(playRun(hero, 1000 + i)); }
    catch (e) { crashes++; if (crashes <= 5) console.log(`CRASH ${hero} seed ${1000 + i}:`, e.stack.split('\n').slice(0, 4).join('\n  ')); }
  }
  const wins = res.filter(r => r.won).length;
  const acts = [1, 2, 3].map(a => res.filter(r => r.act === a && !r.won).length);
  const avg = k => (res.reduce((s, r) => s + r[k], 0) / Math.max(1, res.length)).toFixed(1);
  console.log(`${hero.padEnd(11)} runs ${res.length}  wins ${wins} (${(100 * wins / Math.max(1, res.length)).toFixed(0)}%)  died in act1/2/3: ${acts.join('/')}  avg floors ${avg('floors')}  avg score ${avg('score')}  max score ${Math.max(...res.map(r => r.score))}`);
  if (verbose) { const k = {}; res.forEach(r => r.killer && (k[r.killer.split('@')[0]] = (k[r.killer.split('@')[0]] || 0) + 1)); console.log(Object.entries(k).sort((a, b) => b[1] - a[1]).slice(0, 8)); }
}
console.log(crashes ? `${crashes} crashes` : 'no crashes');
process.exit(crashes ? 1 : 0);
