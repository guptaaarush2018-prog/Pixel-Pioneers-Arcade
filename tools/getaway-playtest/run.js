#!/usr/bin/env node
/* Plays Getaway City from a fresh save until City completion hits 100% (or the time runs out) and
   prints what happened.

     node tools/getaway-playtest/run.js [--hours 6] [--seed 1] [--verbose] [--json report.json]

   Simulated time, not real time: six game hours take a few minutes. */
const { load } = require('./harness');
const { Bot } = require('./bot');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i < 0 ? def : args[i + 1]; };
const hours = +opt('hours', 6), seed = +opt('seed', 1), verbose = args.includes('--verbose'), jsonOut = opt('json', null);

const h = load({ seed });
const bot = new Bot(h, { verbose, seed });
const gc = h.gc;
const DT = 1 / 60;
const limit = hours * 3600;
const wall = Date.now();
const milestones = [];
let lastPct = -1, nextReport = 600, nextWatch = 300, lastSig = null;
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

while (bot.t < limit) {
  bot.tick(DT);
  const pct = gc.progressPct();
  if (pct !== lastPct) { milestones.push({ t: bot.t, pct }); lastPct = pct; }
  if (pct >= 100) break;
  // Watchdog: nothing earned and nobody moved far for five minutes means the bot is stuck.
  if (bot.t >= nextWatch) {
    nextWatch += 300;
    const pl = gc.player, sig = { e: Math.round(gc.s.lifetime), x: pl.x, y: pl.y };
    if (lastSig && sig.e === lastSig.e && Math.hypot(sig.x - lastSig.x, sig.y - lastSig.y) < 600) {
      const m = gc.mission, A = gc.area;
      console.log(`!! stuck at ${fmt(bot.t)}: pos ${pl.x | 0},${pl.y | 0} car ${pl.car ? pl.car.type : 'none'} stars ${gc.stars} seen ${gc.seen} area ${A ? A.kind + (A.watched ? ' watched' : '') + (A.called ? ' called' : '') : '-'} mission ${m ? m.kind + (m.stage ? '/' + m.stage : '') + (m.steps ? '/' + m.steps[m.i].t : '') : '-'} goal ${bot.goal ? bot.goal.key : '-'} panel ${h.panel ? h.panel.title : '-'} flee ${bot.flee ? (bot.flee.x | 0) + ',' + (bot.flee.y | 0) : '-'} route ${bot.route ? bot.route.length : 0}`);
      bot.stats.stuckDumps = (bot.stats.stuckDumps || 0) + 1;
    }
    lastSig = sig;
  }
  if (bot.t >= nextReport) {
    nextReport += 600;
    const s = gc.s;
    console.log(`[${fmt(bot.t)}] ${pct}% · cash $${Math.round(s.cash)} · earned $${Math.round(s.lifetime)} · story ${s.story}/7 · heists ${s.heistDone.join('/')} · cars ${s.owned.length} · pkgs ${s.pkgs.length} · stunts ${s.stunts.length} · busts ${bot.stats.busts} · goal ${bot.goal ? bot.goal.key : gc.mission ? gc.mission.kind : '-'}`);
  }
}

const s = gc.s, st = bot.stats;
const byStars = {};
for (const c of st.chases) {
  const k = c.max;
  const b = byStars[k] = byStars[k] || { chases: 0, escaped: 0, busted: 0, other: 0, secs: [] };
  b.chases++;
  if (c.how.startsWith('escaped')) { b.escaped++; b.secs.push(c.dur); } else if (c.how === 'busted') b.busted++; else b.other++;
}
console.log('\n===== Getaway City playtest =====');
console.log(`Simulated ${fmt(bot.t)} (h:mm of play) in ${((Date.now() - wall) / 1000).toFixed(0)} s. City completion: ${gc.progressPct()}%`);
for (const p of gc.progressList()) console.log(`  ${p.have >= p.need ? '✅' : '  '} ${p.label.padEnd(16)} ${p.have}/${p.need}${p.todo && p.todo.length ? '  (left: ' + p.todo.join(', ') + ')' : ''}`);
console.log(`Earned $${Math.round(s.lifetime)} · busted ${st.busts} times · ${st.chases.length} chases · cars wrecked ${st.carsWrecked} (${st.wreckedInChase || 0} in chases) · choppers grounded ${s.choppers || 0} · cruisers disabled ${s.copsDown || 0} · armored trucks ${s.trucks || 0}`);
if (st.bustedDoing) console.log('Busted while: ' + Object.entries(st.bustedDoing).map(([k, v]) => `${k} ×${v}`).join(', '));
console.log('Chases by top wanted level:');
for (const k of Object.keys(byStars).sort((a, b) => a - b)) {
  const b = byStars[k], avg = b.secs.length ? (b.secs.reduce((a, c) => a + c, 0) / b.secs.length).toFixed(0) : '-';
  console.log(`  ${k}★  ${b.chases} chases · ${b.escaped} escaped (avg ${avg} s) · ${b.busted} busted · ${b.other} other`);
}
const key = milestones.filter((m, i) => i === 0 || Math.floor(m.pct / 10) > Math.floor(milestones[i - 1].pct / 10));
console.log('Completion over time: ' + key.map(m => `${m.pct}% @${fmt(m.t)}`).join(', '));
console.log('Story and heists:');
for (const e of bot.events.filter(e => /Story chapter|Heist paid|BUSTED|Bought/.test(e.msg))) console.log(`  ${fmt(e.t)}  ${e.msg}`);
console.log('Achievements:', [...h.flags].join(', '));
if (jsonOut) require('fs').writeFileSync(jsonOut, JSON.stringify({ seed, simSeconds: bot.t, pct: gc.progressPct(), progress: gc.progressList(), stats: st, byStars, milestones, events: bot.events, save: s, flags: [...h.flags] }, null, 1));
