// Plays whole Dice Delve runs with a decent bot (no browser), to check balance and catch crashes.
//   node tools/dice-delve-sim/sim.js [runs, default 400] [path to another game.js, to compare]
const fs = require('fs'), path = require('path');
const runs = +(process.argv[2] || 400);
const file = process.argv[3] || path.join(__dirname, '../../games/dice-delve/game.js');
let src = fs.readFileSync(file, 'utf8');
// Hand the closure's state to the bot, just before it closes.
src = src.replace(/\}\)\(\);\s*$/, `globalThis.DD = { DICE, CHARMS, start: newRun, tally, reroll, resolve, take, buy, chooseDie, nextFloor, intent, score,
  get s() { return { state, run, foe, dice, rerolls, picked, offers, chooseFor }; }, settle() { for (const d of dice) d.rolling = 0; } }; })();`);
const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'addColorStop' ? () => {} : any()), apply: () => any(), set: () => true });
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.requestAnimationFrame = () => {};
globalThis.document = { getElementById: () => ({ addEventListener() {}, getBoundingClientRect: () => ({}), textContent: '' }) };
globalThis.Arcade = { setupCanvas: any, overlay: () => ({ show() {}, hide() {} }), pick: a => a[Math.floor(Math.random() * a.length)], rand: (a, b) => a + Math.random() * (b - a), tone() {}, flag() {}, toast() {}, finish() {}, getBest: () => 0 };
globalThis.Versus = { attach() {} };
eval(src);

const WORTH = { atk: 1, pierce: 1.15, fire: 1.5, def: 0.8, chill: 0.9, heal: 0.9, gold: 0.35, wild: 3.5, blank: 0 };
const val = f => WORTH[f.t] * (f.v || 1);
const avg = d => d.faces.reduce((s, f) => s + val(f), 0) / 6;
const sharpGain = d => d.faces.filter(f => f.v).length;
function turn() {
  for (let g = 0; g < 6 && DD.s.rerolls > 0; g++) {
    const { dice, picked, run, foe } = DD.s, m = DD.intent();
    const danger = ['atk', 'multi'].includes(m.t) ? (m.v + foe.str) * (m.n || 1) - run.block : 0;
    const types = {};
    for (const d of dice) if (!d.locked) types[d.face.t] = (types[d.face.t] || 0) + 1;
    dice.forEach((d, i) => {
      if (d.locked) return;
      let v = val(d.face);
      if (['def', 'chill'].includes(d.face.t)) v *= danger > 0 ? (danger > run.hp * 0.3 ? 1.8 : 1.1) : 0.2;
      if (d.face.t === 'heal' && run.hp > run.max * 0.85) v *= 0.2;
      if (types[d.face.t] >= 3 && d.face.t !== 'blank') v *= 1.5;
      if (v < avg(d.die) * 0.95) picked.add(i);
    });
    if (!picked.size) break;
    DD.reroll();
    DD.settle();
  }
  DD.resolve();
}
const CH = { heart: 6, whet: 9, fang: 7, iron: 5, spikes: 5, clover: 7, wind: 7, combo: 8 };
function offerValue(o, run) {
  const hurt = 1 - run.hp / run.max;
  if (o.kind === 'charm') return CH[o.id] || 5;
  if (o.kind === 'rest') return hurt * 12;
  if (o.kind === 'sharpen') return run.dice.length >= 5 ? 5 : 3;
  if (o.kind === 'trim') return 2.5;
  if (o.kind === 'skip') return 0.5;
  const a = avg({ faces: DD.DICE[o.id].faces });
  return run.dice.length < 8 ? a * 3.4 : (a - Math.min(...run.dice.map(avg))) * 3;
}
function play() {
  DD.start(false);
  for (let i = 0; i < 20000; i++) {
    const { state, run, offers, chooseFor } = DD.s;
    if (state === 'over') break;
    if (run.floor > 80) break;
    if (state === 'roll') { DD.settle(); turn(); }
    else if (state === 'loot') DD.take(offers.slice().sort((a, b) => offerValue(b, run) - offerValue(a, run))[0]);
    else if (state === 'shop') {
      const o = offers.filter(x => !x.sold && x.price <= run.gold && !(x.kind === 'trim' && !run.dice.some(d => d.faces.some(f => f.t === 'blank')))).sort((a, b) => offerValue(b, run) - offerValue(a, run))[0];
      if (o && offerValue(o, run) > 1.5) DD.buy(o); else DD.nextFloor();
    } else if (state === 'choose') {
      const rank = run.dice.map((d, i2) => [i2, chooseFor.kind === 'replace' ? -avg(d) : chooseFor.kind === 'trim' ? (d.faces.some(f => f.t === 'blank') ? 1 : -99) : sharpGain(d) + (d.faces[0].t === 'atk' ? 1 : 0)]);
      DD.chooseDie(rank.sort((a, b) => b[1] - a[1])[0][0]);
    } else throw new Error('stuck in ' + state);
  }
  return { floor: DD.s.run.floor, score: DD.score(), by: DD.s.foe.name };
}
const res = Array.from({ length: runs }, play).sort((a, b) => a.floor - b.floor);
const at = p => res[Math.floor((runs - 1) * p)].floor;
const reach = f => (100 * res.filter(r => r.floor > f).length / runs).toFixed(0) + '%';
console.log(`floor reached: median ${at(0.5)}, top 10% ${at(0.9)}, best ${at(1)} · beat floor 4 ${reach(4)}, 8 ${reach(8)}, 12 ${reach(12)}, 16 ${reach(16)}, 20 ${reach(20)}`);
const sc = res.map(r => r.score).sort((a, b) => a - b);
console.log(`score: median ${sc[Math.floor(runs / 2)]}, top 10% ${sc[Math.floor(runs * 0.9)]}, best ${sc[runs - 1]}`);
const by = {};
for (const r of res) by[r.by] = (by[r.by] || 0) + 1;
console.log('killers:', Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 9).map(([k, n]) => `${k} ${n}`).join(', '));
