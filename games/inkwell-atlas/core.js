/* Inkwell Atlas rules: runs, the atlas map, card combat, rewards, shops, events, score.
   No DOM and no drawing. Visual feedback goes out through Core.fx(type, data), which the game
   sets; in node (balance sims) it does nothing. All randomness comes from seeded streams kept on
   the run, so a run is plain JSON and the Daily Atlas is the same map for everyone. */
(function (root) {
  const D = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.InkData;
  const { HEROES, CARDS, RELICS, ENEMIES, ACTS, LAST_ACT, ENDLESS, OMENS, EVENTS, STATUS } = D;

  const ROWS = 9, COLS = 7, HAND_MAX = 10, BASE_ENERGY = 3, BASE_DRAW = 5;
  const Core = { fx: () => {}, ROWS, COLS };
  const fx = (t, d) => Core.fx(t, d);

  // ---------- Seeded random streams ----------
  function hash(str) {
    let h = 2166136261;
    for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  }
  function rand(run, s) {
    let a = run.rng[s] >>> 0;
    a = (a + 0x6d2b79f5) >>> 0;
    run.rng[s] = a;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const rint = (run, s, a, b) => a + Math.floor(rand(run, s) * (b - a + 1));
  const rpick = (run, s, arr) => arr[Math.floor(rand(run, s) * arr.length)];
  function shuffle(run, s, arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand(run, s) * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // ---------- Cards ----------
  const cardDef = c => CARDS[typeof c === 'string' ? c : c.id];
  function vals(c) {
    const d = cardDef(c);
    return c.up ? { ...d.v, ...d.u } : { ...d.v };
  }
  function cost(c) {
    const d = cardDef(c);
    if (c.costTurn !== undefined) return c.costTurn;
    return c.up && d.u && 'cost' in d.u ? d.u.cost : d.cost;
  }
  const exhausts = c => !!vals(c).ex;
  const canUpgrade = c => { const d = cardDef(c); return !c.up && d.type !== 'cur' && d.u && Object.keys(d.u).length > 0; };
  const cardName = c => cardDef(c).name + ((typeof c === 'object' && c.up) ? '+' : '');

  // ---------- Places ----------
  // run.act counts up for ever; run.env says which of the five places an endless act visits.
  const depth = run => Math.max(0, run.act - LAST_ACT);
  const envOf = run => (run.act <= LAST_ACT ? run.act : run.env);
  function actInfo(run) {
    const A = ACTS[envOf(run)], n = depth(run);
    if (!n) return A;
    const nm = ENDLESS.names;
    return { ...A, name: A.name.replace(/^The /, `The ${nm[hash(`${run.seed}:name:${run.act}`) % nm.length]} `), sub: `Endless ${n}` };
  }
  // Enemy strength multipliers for the current act: { hp, dmg }.
  function scaling(run) {
    const n = depth(run);
    if (!n) return { hp: ACTS[run.act].hp || 1, dmg: ACTS[run.act].dmg || 1 };
    const e = envOf(run);
    let hp = ENDLESS.hp[e] * ENDLESS.growHp ** n;
    for (const o of run.omens || []) hp *= OMENS[o].hp || 1;
    return { hp, dmg: ENDLESS.dmg[e] * ENDLESS.growDmg ** n };
  }
  // Runs saved before Acts IV and V existed only know three bosses.
  function migrate(run) {
    while (run.bosses.length < LAST_ACT) run.bosses.push(rpick(run, 'boss', ACTS[run.bosses.length + 1].boss));
    run.omens ||= [];
    return run;
  }
  // Three omens to choose from at the start of an endless act; ones already taken come last.
  function omenChoices(run) {
    const ids = shuffle(run, 'evt', Object.keys(OMENS));
    const count = id => run.omens.filter(o => o === id).length;
    return ids.sort((a, b) => count(a) - count(b)).slice(0, 3);
  }
  // Leave the finished atlas (or the last endless act) for the next endless act.
  function nextEndless(run) {
    const prev = envOf(run);
    run.act++;
    run.endless = true;
    run.env = rpick(run, 'map', [1, 2, 3, 4, 5].filter(e => e !== prev));
    run.bosses[run.act - 1] = rpick(run, 'boss', ACTS[run.env].boss);
    run.seenEvents = [];
    startAct(run);
  }
  function takeOmen(run, id) {
    run.omens.push(id);
    OMENS[id].go(run, API);
    run.hp = run.maxHp;
  }
  const ACT_HP = 8;   // max HP gained for every act finished
  function startAct(run) {
    run.row = -1; run.col = -1; run.fightsThisAct = 0; run.actTime = 0; run.lastGroup = null;
    run.maxHp += ACT_HP;
    run.hp = run.maxHp;
    run.map = genMap(run);
  }

  // ---------- Runs ----------
  function newRun({ hero = 'inkblade', seed = 1, daily = false, unlocks = {} } = {}) {
    const H = HEROES[hero];
    const run = {
      v: 1, hero, seed: seed >>> 0, daily, unlocks,
      rng: {}, hp: H.hp, maxHp: H.hp, gold: 99, deck: [], uid: 1, relics: [], relicState: {},
      act: 1, row: -1, col: -1, map: null, bosses: [], seenEvents: [], removeCost: 75,
      stats: { floors: 0, elites: 0, bosses: 0, kills: 0, maxHit: 0, fights: 0, cardsPlayed: 0, actTimes: [] },
      time: 0, actTime: 0, phoenix: false, over: false, won: false, fightsThisAct: 0, endless: false, env: 1, omens: [],
    };
    for (const s of ['map', 'cmb', 'rew', 'evt', 'shop', 'boss']) run.rng[s] = hash(`${seed}:${s}`);
    for (const id of H.deck) addCard(run, id);
    gainRelic(run, H.relic);
    for (let a = 1; a <= LAST_ACT; a++) run.bosses.push(rpick(run, 'boss', ACTS[a].boss));
    run.map = genMap(run);
    return run;
  }

  function addCard(run, c, up = 0) {
    const id = typeof c === 'string' ? c : c.id;
    const u = typeof c === 'string' ? up : (c.up || 0);
    const card = { uid: run.uid++, id, up: u };
    run.deck.push(card);
    return card;
  }
  function removeCard(run, uid) {
    const i = run.deck.findIndex(c => c.uid === uid);
    if (i >= 0) run.deck.splice(i, 1);
  }
  const hasRelic = (run, id) => run.relics.includes(id);
  function gainRelic(run, id) {
    if (!id || run.relics.includes(id)) return;
    run.relics.push(id);
    RELICS[id].pickup?.(run, API);
    fx('relic', { id });
  }

  // Curio pools respect the hero and unlocks.
  function relicPool(run, rar) {
    return Object.values(RELICS).filter(r => r.rar === rar && !run.relics.includes(r.id)
      && (!r.ch || r.ch === run.hero) && (!r.lock || run.unlocks[r.lock] || run.daily)).map(r => r.id);
  }
  function randomRelic(run, s = 'rew', rar) {
    if (!rar) { const x = rand(run, s); rar = x < 0.5 ? 'c' : x < 0.83 ? 'u' : 'r'; }
    let pool = relicPool(run, rar);
    if (!pool.length) pool = ['c', 'u', 'r'].flatMap(r => relicPool(run, r));
    return pool.length ? rpick(run, s, pool) : null;
  }

  // Card rewards: hero cards only. kind: fight | elite | boss, or force a rarity.
  function rollCards(run, n = 3, force, kind = 'fight', s = 'rew') {
    const ch = HEROES[run.hero].id[0];
    const out = [];
    for (let tries = 0; out.length < n && tries < 60; tries++) {
      let rar = force;
      if (!rar) {
        const x = rand(run, s);
        const [c, u] = kind === 'elite' ? [0.48, 0.88] : [0.62, 0.95];
        rar = x < c ? 'c' : x < u ? 'u' : 'r';
      }
      const pool = Object.values(CARDS).filter(d => d.ch === ch && d.rar === rar);
      const id = rpick(run, s, pool).id;
      if (out.some(o => o.id === id)) continue;
      const upChance = [0, 0, 0.12, 0.25, 0.4, 0.5][run.act] ?? 0.6;
      out.push({ id, up: rand(run, s) < upChance && canUpgrade({ id, up: 0 }) ? 1 : 0 });
    }
    return out;
  }

  // ---------- The atlas map ----------
  // ROWS rows of up to COLS nodes; paths climb left to right on screen. The boss waits after the last row.
  function genMap(run) {
    const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
    const edges = new Set();
    const key = (r, a, b) => `${r}:${a}>${b}`;
    let firstStart = -1;
    for (let p = 0; p < 6; p++) {
      let c = rint(run, 'map', 0, COLS - 1);
      if (p === 1) while (c === firstStart) c = rint(run, 'map', 0, COLS - 1);
      if (p === 0) firstStart = c;
      for (let r = 0; r < ROWS; r++) {
        if (!grid[r][c]) grid[r][c] = { r, c, type: null, next: [] };
        if (r === ROWS - 1) break;
        let nc = Math.max(0, Math.min(COLS - 1, c + rint(run, 'map', -1, 1)));
        // No crossing paths: a diagonal may not cross the opposite diagonal.
        if (nc !== c && edges.has(key(r, nc, c))) nc = c;
        edges.add(key(r, c, nc));
        if (!grid[r][c].next.includes(nc)) grid[r][c].next.push(nc);
        c = nc;
      }
    }
    for (const row of grid) for (const n of row) if (n) n.next.sort((a, b) => a - b);
    const parents = (r, c) => (r === 0 ? [] : grid[r - 1].filter(n => n && n.next.includes(c)));
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const n = grid[r][c];
        if (!n) continue;
        if (r === 0) { n.type = 'fight'; continue; }
        if (r === ROWS - 1) { n.type = 'rest'; continue; }
        if (r === 4) { n.type = 'treasure'; continue; }
        const ps = parents(r, c);
        for (let t = 0; t < 12; t++) {
          const x = rand(run, 'map');
          let type = x < 0.45 ? 'fight' : x < 0.67 ? 'event' : x < 0.81 ? 'elite' : x < 0.91 ? 'rest' : 'shop';
          if (type === 'elite' && r < 3) continue;
          if (type === 'rest' && (r < 3 || r === ROWS - 2)) continue;
          if (type === 'shop' && r < 2) continue;
          if (type !== 'fight' && type !== 'event' && ps.some(p => p.type === type)) continue;
          n.type = type;
          break;
        }
        if (!n.type) n.type = 'fight';
      }
    }
    // Every act should offer at least one shop.
    if (!grid.some(row => row.some(n => n && n.type === 'shop'))) {
      const cands = [2, 3, 5, 6].flatMap(r => grid[r].filter(n => n && n.type === 'fight'));
      if (cands.length) rpick(run, 'map', cands).type = 'shop';
    }
    return { grid, boss: { type: 'boss', done: false } };
  }

  function reachable(run) {
    const g = run.map.grid;
    if (run.row === -1) return g[0].filter(Boolean);
    if (run.row === ROWS - 1) return [run.map.boss];
    if (run.row === ROWS) return [];
    const n = g[run.row][run.col];
    return n.next.map(c => g[run.row + 1][c]);
  }
  function nodeAt(run, r, c) { return r === ROWS ? run.map.boss : run.map.grid[r]?.[c]; }

  // Move onto a node; returns what the game should open.
  function enter(run, node) {
    if (node === run.map.boss) { run.row = ROWS; run.col = 3; }
    else { run.row = node.r; run.col = node.c; }
    node.visited = true;
    const type = node.type;
    if (type === 'fight') {
      const A = ACTS[envOf(run)];
      const pool = run.fightsThisAct < (run.act === 1 ? 3 : 2) ? A.easy : A.hard;
      run.fightsThisAct++;
      let group = rpick(run, 'map', pool);
      if (run.lastGroup && group.join() === run.lastGroup && pool.length > 1) group = rpick(run, 'map', pool);
      run.lastGroup = group.join();
      return { type, enemies: group };
    }
    if (type === 'elite') return { type, enemies: rpick(run, 'map', ACTS[envOf(run)].elite), elite: true };
    if (type === 'boss') return { type, enemies: run.bosses[run.act - 1], boss: true };
    if (type === 'event') {
      let pool = EVENTS.filter(e => e.acts.includes(envOf(run)) && !run.seenEvents.includes(e.id));
      if (!pool.length) pool = EVENTS.filter(e => e.acts.includes(envOf(run)));
      const ev = rpick(run, 'evt', pool);
      run.seenEvents.push(ev.id);
      return { type, event: ev.id };
    }
    if (type === 'shop') return { type, shop: genShop(run) };
    if (type === 'treasure') {
      const r = randomRelic(run, 'rew');
      return { type, relic: r, gold: rint(run, 'rew', 20, 40) };
    }
    return { type };
  }

  // Called after a node's business is done (fight won, shop left, ...).
  function completeNode(run) {
    run.stats.floors++;
    if (run.row === ROWS) {
      // Boss down: next act, or the atlas is finished.
      run.stats.bosses++;
      run.stats.actTimes.push(Math.round(run.actTime));
      // The game decides what comes next: 'win' ends the atlas or goes on into Endless,
      // 'endless' moves on to the next endless act.
      if (run.act === LAST_ACT) { run.won = true; return 'win'; }
      if (run.act > LAST_ACT) return 'endless';
      run.act++;
      startAct(run);
      return 'act';
    }
    return 'map';
  }

  // ---------- Shop ----------
  function genShop(run) {
    const disc = run.relics.reduce((m, id) => m * (RELICS[id].shopDiscount || 1), 1);
    const price = (base) => Math.round(base * (0.92 + rand(run, 'shop') * 0.16) * disc);
    const ch = HEROES[run.hero].id[0];
    const cards = [];
    const types = ['atk', 'atk', 'skl', 'skl', 'pow'];
    for (const type of types) {
      for (let t = 0; t < 30; t++) {
        const x = rand(run, 'shop');
        const rar = x < 0.55 ? 'c' : x < 0.9 ? 'u' : 'r';
        const pool = Object.values(CARDS).filter(d => d.ch === ch && d.type === type && d.rar === rar);
        if (!pool.length) continue;
        const d = rpick(run, 'shop', pool);
        if (cards.some(c => c.id === d.id)) continue;
        cards.push({ id: d.id, up: 0, price: price({ c: 50, u: 75, r: 150 }[rar]), sold: false });
        break;
      }
    }
    const neutral = Object.values(CARDS).filter(d => d.ch === 'n' && d.rar !== 'x');
    shuffle(run, 'shop', neutral).slice(0, 2).forEach(d => cards.push({ id: d.id, up: 0, price: price(d.rar === 'r' ? 170 : 85), sold: false }));
    const sale = rint(run, 'shop', 0, 4);
    cards[sale].price = Math.round(cards[sale].price / 2);
    cards[sale].sale = true;
    const relics = [];
    for (const rar of ['c', 'u', 'r']) {
      const pool = relicPool(run, rar).filter(id => !relics.some(r => r.id === id));
      if (pool.length) relics.push({ id: rpick(run, 'shop', pool), price: price({ c: 150, u: 210, r: 280 }[rar]), sold: false });
    }
    return { cards, relics, remove: { price: Math.round(run.removeCost * disc), used: false } };
  }
  function buy(run, shop, item) {
    if (item.sold || run.gold < item.price) return false;
    run.gold -= item.price;
    item.sold = true;
    if (CARDS[item.id]) addCard(run, item.id, item.up);
    else gainRelic(run, item.id);
    return true;
  }
  function buyRemoval(run, shop, uid) {
    if (shop.remove.used || run.gold < shop.remove.price) return false;
    run.gold -= shop.remove.price;
    shop.remove.used = true;
    run.removeCost += 25;
    removeCard(run, uid);
    return true;
  }

  // ---------- Rest ----------
  function restHeal(run) {
    const bonus = run.relics.reduce((s, id) => s + (RELICS[id].restBonus || 0), 0);
    const n = Math.round(run.maxHp * 0.3) + bonus;
    return heal(run, n);
  }
  const canRestHeal = run => !run.relics.some(id => RELICS[id].noRestHeal);
  function heal(run, n) {
    const before = run.hp;
    run.hp = Math.min(run.maxHp, run.hp + n);
    return run.hp - before;
  }
  function damageRun(run, n) { run.hp = Math.max(1, run.hp - n); }
  function upgrade(run, uid) {
    const c = run.deck.find(x => x.uid === uid);
    if (c && canUpgrade(c)) c.up = 1;
  }
  function upgradeRandom(run, n, type) {
    const pool = shuffle(run, 'evt', run.deck.filter(c => canUpgrade(c) && (!type || cardDef(c).type === type)));
    pool.slice(0, n).forEach(c => { c.up = 1; });
    return Math.min(n, pool.length);
  }
  function transform(run, uid) {
    const c = run.deck.find(x => x.uid === uid);
    if (!c) return null;
    const ch = HEROES[run.hero].id[0];
    const pool = Object.values(CARDS).filter(d => d.ch === ch && d.rar !== 's' && d.id !== c.id);
    const d = rpick(run, 'evt', pool);
    removeCard(run, uid);
    return addCard(run, d.id);
  }
  const removable = run => run.deck;
  const upgradable = run => run.deck.filter(canUpgrade);

  // The helpers events and curio pickups get.
  const API = {
    rand, heal, damage: damageRun, addCard, removeCard, gainRelic, randomRelic, rollCards, upgradeRandom, transform,
    removable, upgradable, cardName, upgrade,
  };

  // ---------- Combat ----------
  function spawn(run, cb, key, slot, minion = false) {
    const def = ENEMIES[key];
    const g = scaling(run), step = Math.min(run.act, LAST_ACT);
    // Foes that scale by act are written at Act I strength; in Endless they start from Act V.
    const n = depth(run), grow = n ? { hp: g.hp / ENDLESS.hp[envOf(run)], dmg: g.dmg / ENDLESS.dmg[envOf(run)] } : g;
    const sc = def.scales ? [1, 1, 1.7, 2.4, 3, 3.6][step] * grow.hp : g.hp;
    const ds = def.scales ? [1, 1, 1.4, 1.8, 2.1, 2.4][step] * grow.dmg : g.dmg;
    // Tuned for students rather than genre veterans: elites and bosses are a bit softer than
    // their raw numbers (checked with tools/inkwell-sim).
    const soft = def.boss ? 0.82 : def.elite ? 0.88 : 1;
    const hp = Math.round(rint(run, 'cmb', def.hp[0], def.hp[1]) * sc * soft);
    const moves = {};
    for (const [k, m] of Object.entries(def.moves)) {
      const mv = moves[k] = { ...m, key: k, dmg: m.dmg ? Math.round(m.dmg * ds) : 0 };
      if (n) for (const f of ['block', 'blockAll', 'shield', 'heal']) if (mv[f]) mv[f] = Math.round(mv[f] * ds);
    }
    const e = {
      uid: cb.nextUid++, key, name: def.name, def, hp, max: hp, block: 0, st: {}, moves, hist: [], slot,
      dead: false, minion, boss: !!def.boss, elite: !!def.elite, intent: null, stolen: 0,
    };
    if (minion) e.st.minion = 1;
    for (const [s, v] of Object.entries(def.startStatus || {})) e.st[s] = v;
    for (const o of run.omens || []) for (const [s, v] of Object.entries(OMENS[o].foe || {})) e.st[s] = (e.st[s] || 0) + v;
    return e;
  }

  function startCombat(run, enemyKeys, kind = 'fight') {
    const cb = {
      kind, turn: 0, energy: 0, hand: [], draw: [], discard: [], exhaust: [], powers: [],
      enemies: [], nextUid: 1, played: 0, attacks: 0, skills: 0, over: false, won: false, nib: 0, gold: 0,
      p: { isPlayer: true, hp: run.hp, max: run.maxHp, block: 0, st: {} },
    };
    run.cb = cb;
    cb.draw = shuffle(run, 'cmb', run.deck.map(c => ({ uid: c.uid, id: c.id, up: c.up })));
    cb.nextCardUid = 100000;
    enemyKeys.forEach((k, i) => cb.enemies.push(spawn(run, cb, k, i)));
    for (const o of run.omens || []) for (const [id, v] of Object.entries(OMENS[o].junk || {})) for (let i = 0; i < v; i++) cb.draw.splice(Math.floor(rand(run, 'cmb') * (cb.draw.length + 1)), 0, { uid: cb.nextCardUid++, id, up: 0, tmp: true });
    const k = ctx(run, null, null);
    for (const o of run.omens || []) for (const [s, v] of Object.entries(OMENS[o].me || {})) k.selfDebuff(s, v);
    for (const id of run.relics) RELICS[id].combatStart?.(k);
    for (const e of cb.enemies) chooseIntent(run, e);
    startTurn(run);
    return cb;
  }

  const alive = cb => cb.enemies.filter(e => !e.dead);
  const relicSum = (run, f) => run.relics.reduce((s, id) => s + (RELICS[id][f] || 0), 0);

  function startTurn(run) {
    const cb = run.cb, p = cb.p;
    cb.turn++;
    cb.played = cb.attacks = cb.skills = cb.flares = 0;
    if (p.st.keepBlock) delete p.st.keepBlock;
    else p.block = 0;
    if (p.st.blight > 0) {
      loseHp(run, p, p.st.blight);
      p.st.blight--;
      if (cb.over) return;
    }
    const k = ctx(run, null, null);
    cb.energy = BASE_ENERGY + relicSum(run, 'energy') + (p.st.nextEnergy || 0) + (p.st.perpetual || 0) + (cb.turn === 1 ? relicSum(run, 'firstEnergy') : 0);
    if (p.st.soaked) { cb.energy = Math.max(0, cb.energy - p.st.soaked); delete p.st.soaked; }
    delete p.st.nextEnergy;
    if (p.st.demon) addStatus(run, p, 'might', p.st.demon);
    if (p.st.flywheel) gainCogs(run, p.st.flywheel);
    if (p.st.pilot) { gainGlow(run, p.st.pilot); if (cb.over) return; }
    if (p.st.noxious) for (const e of alive(cb)) applyStatus(run, e, 'blight', p.st.noxious);
    for (const id of run.relics) RELICS[id].turnStart?.(k);
    const n = BASE_DRAW + (p.st.storm || 0) + relicSum(run, 'drawBonus') + (p.st.nextDraw || 0) + (cb.turn === 1 ? relicSum(run, 'firstDraw') : 0);
    delete p.st.nextDraw;
    drawCards(run, n);
    // Burning can use up every attack; a fight must never be impossible to finish.
    if (run.hero === 'lampwright' && !cb.over && ![cb.hand, cb.draw, cb.discard].some(pile => pile.some(c => cardDef(c).type === 'atk'))) {
      k.add('l_strike', 'hand');
      cb.hand[cb.hand.length - 1].spark = true;
    }
    fx('turn', { turn: cb.turn });
  }

  function drawCards(run, n) {
    const cb = run.cb;
    let got = 0;
    for (let i = 0; i < n; i++) {
      if (cb.hand.length >= HAND_MAX) break;
      if (!cb.draw.length) {
        if (!cb.discard.length) break;
        cb.draw = shuffle(run, 'cmb', cb.discard);
        cb.discard = [];
        fx('shuffle', { n: cb.draw.length });
      }
      const c = cb.draw.pop();
      cb.hand.push(c);
      got++;
      fx('draw', { card: c, i: got });
    }
    return got;
  }

  // Damage maths, also used to preview numbers on cards and intents.
  function attackValue(src, tgt, base) {
    let d = base + (src.st.might || 0) + (src.st.mightTemp || 0);
    if (src.st.dazed > 0) d *= 0.75;
    if (tgt && tgt.st.exposed > 0) d *= 1.5;
    return Math.max(0, Math.floor(d));
  }
  function blockValue(p, base) {
    let b = base + (p.st.poise || 0);
    if (p.st.brittle > 0) b *= 0.75;
    return Math.max(0, Math.floor(b));
  }

  function addStatus(run, who, key, n) {
    who.st[key] = (who.st[key] || 0) + n;
    if (who.st[key] <= 0 && key !== 'might') delete who.st[key];
    fx('status', { who, key, n });
  }
  // Debuffs can be cancelled by Ward.
  function applyStatus(run, who, key, n, noBonus) {
    if (n <= 0 || who.dead) return;
    if (STATUS[key]?.debuff && who.st.ward > 0) {
      who.st.ward--;
      if (!who.st.ward) delete who.st.ward;
      fx('ward', { who });
      return;
    }
    if (key === 'blight' && !who.isPlayer && !noBonus && hasRelic(run, 'pearl')) n += 1;
    addStatus(run, who, key, n);
  }

  function gainBlock(run, who, n) {
    if (n <= 0) return;
    who.block += n;
    fx('block', { who, n });
  }
  function gainCogs(run, n) {
    const p = run.cb.p;
    if (hasRelic(run, 'oldcog')) n += 1;
    addStatus(run, p, 'cogs', n);
    if (p.st.capacitor) gainBlock(run, p, p.st.capacitor);
  }

  // Glow: every 5 is spent on a Flare, a burst of light that hits every enemy.
  const FLARE_AT = 5, FLARE_DMG = 10;
  function gainGlow(run, n) {
    const cb = run.cb, p = cb.p;
    addStatus(run, p, 'glow', n);
    while (!cb.over && p.st.glow >= FLARE_AT) {
      p.st.glow -= FLARE_AT;
      if (!p.st.glow) delete p.st.glow;
      flare(run);
    }
  }
  function flare(run) {
    const cb = run.cb, p = cb.p;
    if (cb.over) return;
    cb.flares = (cb.flares || 0) + 1;
    fx('flare', { who: p });
    if (p.st.everflame && cb.flares === 1) { cb.energy += p.st.everflame; fx('energy', { n: p.st.everflame }); }
    if (p.st.prism) gainBlock(run, p, p.st.prism);
    for (const e of alive(cb)) hurt(run, e, FLARE_DMG + (p.st.tallflame || 0), p, false);
    if (hasRelic(run, 'tinderbox')) for (const e of alive(cb)) applyStatus(run, e, 'exposed', 1);
  }
  function exhaustCard(run, c) {
    const cb = run.cb;
    // The free Ember Flick leaves nothing behind, so burning it every turn can't grow the pile.
    if (c.spark) return;
    cb.exhaust.push(c);
    fx('exhaust', { card: c });
    if (cb.p.st.ashes && !cb.over) gainBlock(run, cb.p, cb.p.st.ashes);
  }
  // Burn: exhaust cards from hand, curses and junk first, then at random.
  function burnCards(run, n) {
    const cb = run.cb;
    let done = 0;
    while (done < n && cb.hand.length) {
      const junk = cb.hand.filter(c => cardDef(c).type === 'cur');
      const c = rpick(run, 'cmb', junk.length ? junk : cb.hand);
      cb.hand.splice(cb.hand.indexOf(c), 1);
      fx('burn', { card: c });
      exhaustCard(run, c);
      done++;
    }
    return done;
  }

  function loseHp(run, who, n, src) {
    if (n <= 0 || who.dead) return 0;
    const before = who.hp;
    who.hp -= n;
    fx('hurt', { who, dmg: n, blocked: 0, src, attack: false });
    if (who.hp <= 0) defeated(run, who);
    return Math.min(n, before);
  }

  // Deal damage through Block. attack: triggers Brambles, Venom, Might is already in amount.
  function hurt(run, who, amount, src, attack) {
    if (who.dead || amount <= 0 || run.cb.over) return { dmg: 0, killed: false, blocked: 0 };
    const blocked = Math.min(who.block, amount);
    who.block -= blocked;
    const dmg = amount - blocked;
    who.hp -= dmg;
    fx('hurt', { who, dmg, blocked, src, attack });
    if (src && src.isPlayer && attack) run.stats.maxHit = Math.max(run.stats.maxHit, amount);
    let killed = false;
    if (who.hp <= 0) killed = defeated(run, who);
    if (attack && src && !src.dead && who.st.brambles > 0) loseHp(run, src, who.st.brambles, who);
    if (attack && src && src.isPlayer && dmg > 0 && src.st.venom && !who.dead) applyStatus(run, who, 'blight', src.st.venom);
    return { dmg, killed, blocked };
  }

  function defeated(run, who) {
    const cb = run.cb;
    if (who.isPlayer) {
      if (hasRelic(run, 'phoenix') && !run.phoenix) {
        run.phoenix = true;
        who.hp = Math.floor(who.max / 2);
        fx('phoenix', { who });
        return false;
      }
      who.hp = 0;
      cb.over = true;
      cb.won = false;
      fx('lose', {});
      return true;
    }
    if (who.st.reborn) {
      who.hp = Math.floor(who.max / 2);
      for (const s of Object.keys(who.st)) if (s === 'reborn' || STATUS[s]?.debuff) delete who.st[s];
      fx('phoenix', { who });
      return false;
    }
    who.hp = 0;
    who.dead = true;
    run.stats.kills++;
    if (who.stolen) { run.gold += who.stolen; fx('gold', { n: who.stolen, who }); }
    fx('die', { who });
    if (who.boss) for (const e of cb.enemies) if (e.minion && !e.dead) { e.dead = true; e.hp = 0; fx('die', { who: e, flee: true }); }
    if (cb.p.st.contagion && who.st.blight > 0) for (const e of alive(cb)) applyStatus(run, e, 'blight', who.st.blight, true);
    const k = ctx(run, null, null);
    for (const id of run.relics) RELICS[id].kill?.(k);
    if (!alive(cb).length && !cb.over) {
      cb.over = true;
      cb.won = true;
      fx('win', {});
    }
    return true;
  }

  // The toolkit a card or curio effect gets.
  function ctx(run, card, target, x = 0) {
    const cb = run.cb, p = cb.p;
    const isAtk = card && cardDef(card).type === 'atk';
    const k = {
      run, cb, p, t: target, x, played: cb.played, v: card ? vals(card) : {},
      fx,
      hit(t, base, times = 1, nonAttack = false) {
        let dmg = 0, killed = false;
        for (let i = 0; i < times; i++) {
          if (!t || t.dead || cb.over) break;
          let b = base;
          if (cb.nib && isAtk && !nonAttack) { b += cb.nib; cb.nib = 0; }
          const amt = nonAttack ? b : attackValue(p, t, b);
          const r = hurt(run, t, amt, p, !nonAttack);
          dmg += r.dmg;
          killed = killed || r.killed;
        }
        return { dmg, killed };
      },
      hitAll(base, times = 1, nonAttack = false) {
        for (let i = 0; i < times; i++) {
          for (const e of alive(cb)) k.hit(e, base, 1, nonAttack);
          if (i === 0 && cb.nib && isAtk) cb.nib = 0;
        }
      },
      block(n) { gainBlock(run, p, blockValue(p, n)); },
      gainBlockRaw(n) { gainBlock(run, p, n); },
      apply(t, key, n, noBonus) { if (t && !t.dead) applyStatus(run, t, key, n, noBonus); },
      applyAll(key, n) { for (const e of alive(cb)) applyStatus(run, e, key, n); },
      self(key, n) { addStatus(run, p, key, n); },
      selfDebuff(key, n) { applyStatus(run, p, key, n); },
      draw(n) { drawCards(run, n); },
      energy(n) { cb.energy += n; fx('energy', { n }); },
      lose(n) {
        loseHp(run, p, n);
        if (card && hasRelic(run, 'ribbon') && !cb.over) addStatus(run, p, 'might', 1);
      },
      heal(n) { const h = Math.min(p.max - p.hp, n); if (h > 0) { p.hp += h; fx('heal', { who: p, n: h }); } },
      healRun(n) { const h = heal(run, n); if (h > 0) fx('heal', { who: p, n: h }); },
      maxHp(n) { p.max += n; p.hp += n; run.maxHp += n; fx('heal', { who: p, n }); },
      cogs(n) { gainCogs(run, n); },
      glow(n) { gainGlow(run, n); },
      flare() { flare(run); },
      burn(n) { return burnCards(run, n); },
      add(id, where, n = 1) {
        for (let i = 0; i < n; i++) {
          const c = { uid: cb.nextCardUid++, id, up: 0, tmp: true };
          if (where === 'hand' && cb.hand.length < HAND_MAX) { cb.hand.push(c); fx('draw', { card: c, i, made: true }); }
          else cb.discard.push(c);
        }
      },
      triggerBlight(t, times) {
        if (!t || t.dead || !(t.st.blight > 0)) return;
        for (let i = 0; i < times && !t.dead; i++) loseHp(run, t, t.st.blight, p);
      },
      cleanse() {
        for (const s of Object.keys(p.st)) if (STATUS[s]?.debuff) delete p.st[s];
        fx('status', { who: p, key: 'cleanse', n: 0 });
      },
      upgradeHand() { for (const c of cb.hand) if (canUpgrade(c)) c.up = 1; fx('upgradeHand', {}); },
    };
    return k;
  }

  const needsTarget = c => cardDef(c).tgt === 'one';
  function playable(run, c) {
    const cb = run.cb;
    if (!cb || cb.over) return false;
    const d = cardDef(c);
    if (d.cost === -2 || !d.play) return false;
    const k = cost(c);
    return k === -1 || k <= cb.energy;
  }

  function play(run, c, target) {
    const cb = run.cb;
    if (!playable(run, c)) return false;
    const d = cardDef(c);
    if (needsTarget(c) && (!target || target.dead)) target = alive(cb)[0];
    const i = cb.hand.indexOf(c);
    if (i < 0) return false;
    const k0 = cost(c);
    const x = k0 === -1 ? cb.energy : 0;
    cb.energy -= k0 === -1 ? cb.energy : k0;
    cb.hand.splice(i, 1);
    const k = ctx(run, c, target, x);
    cb.played++;
    run.stats.cardsPlayed++;
    if (d.type === 'atk') cb.attacks++;
    if (d.type === 'skl') cb.skills++;
    fx('play', { card: c, target });
    d.play(k);
    if (d.type === 'skl') for (const e of alive(cb)) if (e.st.enrage) addStatus(run, e, 'might', e.st.enrage);
    for (const id of run.relics) if (!cb.over || cb.won) RELICS[id].play?.(k, d);
    if (d.type === 'pow') { cb.powers.push(c); fx('power', { card: c }); }
    else if (exhausts(c)) exhaustCard(run, c);
    else { cb.discard.push(c); fx('discard', { card: c }); }
    return true;
  }

  // Ends the hero's turn. Returns the enemy turn as a list of steps the game can space out
  // for animation (a sim just runs them back to back).
  function endTurn(run) {
    const cb = run.cb, p = cb.p;
    if (cb.over) return [];
    const k = ctx(run, null, null);
    for (const c of [...cb.hand]) { const d = cardDef(c); if (d.endTurn) { d.endTurn(k); fx('curse', { card: c }); } if (cb.over) return []; }
    if (p.st.metal) gainBlock(run, p, p.st.metal);
    for (const id of run.relics) RELICS[id].turnEnd?.(k);
    if (p.st.cogs > 0) {
      const times = p.st.grand ? 2 : 1;
      for (let i = 0; i < times; i++) {
        const live = alive(cb);
        if (!live.length) break;
        const t = rpick(run, 'cmb', live);
        fx('cog', { target: t, n: p.st.cogs });
        hurt(run, t, p.st.cogs, p, false);
      }
    }
    if (p.st.mend) { k.heal(p.st.mend); p.st.mend--; if (!p.st.mend) delete p.st.mend; }
    delete p.st.mightTemp;
    for (const c of cb.hand) { delete c.costTurn; cb.discard.push(c); fx('discard', { card: c, end: true }); }
    cb.hand = [];
    tickDebuffs(p);
    if (cb.over) return [];
    const steps = [];
    for (const e of cb.enemies) steps.push(() => enemyAct(run, e));
    steps.push(() => {
      if (cb.over) return;
      for (const e of alive(cb)) chooseIntent(run, e);
      startTurn(run);
    });
    return steps;
  }

  function tickDebuffs(who) {
    for (const s of ['dazed', 'exposed', 'brittle']) if (who.st[s] > 0) { who.st[s]--; if (!who.st[s]) delete who.st[s]; }
  }

  function chooseIntent(run, e) {
    const key = e.def.ai(e, run.cb, () => rand(run, 'cmb'));
    e.intent = { key, move: e.moves[key] };
  }

  function enemyAct(run, e) {
    const cb = run.cb, p = cb.p;
    if (e.dead || cb.over || !e.intent) return;
    e.block = 0;
    if (e.st.blight > 0) {
      loseHp(run, e, e.st.blight);
      if (e.dead) return;
      e.st.blight--;
      if (!e.st.blight) delete e.st.blight;
    }
    const m = e.intent.move;
    fx('enemyAct', { who: e, move: m });
    if (m.dmg) {
      for (let i = 0; i < (m.hits || 1); i++) {
        if (e.dead || cb.over) break;
        const r = hurt(run, p, attackValue(e, p, m.dmg), e, true);
        if (m.drain && r.dmg > 0 && !e.dead) { const h = Math.min(r.dmg, e.max - e.hp); if (h > 0) { e.hp += h; fx('heal', { who: e, n: h }); } }
      }
    }
    if (cb.over || e.dead) { e.hist.push(e.intent.key); return; }
    if (m.block) gainBlock(run, e, m.block);
    if (m.blockAll) for (const a of alive(cb)) gainBlock(run, a, m.blockAll);
    if (m.might) addStatus(run, e, 'might', m.might);
    if (m.mightAll) for (const a of alive(cb)) addStatus(run, a, 'might', m.mightAll);
    if (m.rising) addStatus(run, e, 'rising', m.rising);
    if (m.enrage) addStatus(run, e, 'enrage', m.enrage);
    if (m.brambles) addStatus(run, e, 'brambles', m.brambles);
    if (m.metal) addStatus(run, e, 'metal', m.metal);
    if (m.apply) for (const [s, n] of Object.entries(m.apply)) applyStatus(run, p, s, n);
    if (m.add) for (const [id, n] of Object.entries(m.add)) for (let i = 0; i < n; i++) { cb.discard.push({ uid: cb.nextCardUid++, id, up: 0, tmp: true }); fx('junk', { id, from: e }); }
    if (m.addDraw) for (const [id, n] of Object.entries(m.addDraw)) for (let i = 0; i < n; i++) { cb.draw.splice(Math.floor(rand(run, 'cmb') * (cb.draw.length + 1)), 0, { uid: cb.nextCardUid++, id, up: 0, tmp: true }); fx('junk', { id, from: e, draw: true }); }
    if (m.heal) {
      const t = alive(cb).filter(a => a.hp < a.max).sort((a, b) => a.hp / a.max - b.hp / b.max)[0];
      if (t) { const h = Math.min(m.heal, t.max - t.hp); t.hp += h; fx('heal', { who: t, n: h }); }
    }
    if (m.shield) {
      const others = alive(cb).filter(a => a !== e);
      const t = (others.length ? others : [e]).sort((a, b) => a.hp / a.max - b.hp / b.max)[0];
      gainBlock(run, t, m.shield);
    }
    if (m.steal) {
      const g = Math.min(run.gold, m.steal);
      run.gold -= g;
      e.stolen += g;
      if (g) fx('steal', { who: e, n: g });
    }
    if (m.summon) {
      for (const key of m.summon) {
        if (alive(cb).length >= 5) break;
        const used = new Set(alive(cb).map(a => a.slot));
        let slot = 0;
        while (used.has(slot)) slot++;
        const s = spawn(run, cb, key, slot, true);
        cb.enemies.push(s);
        chooseIntent(run, s);
        fx('summon', { who: s });
      }
    }
    e.hist.push(e.intent.key);
    if (e.st.rising) addStatus(run, e, 'might', e.st.rising);
    if (e.st.metal) gainBlock(run, e, e.st.metal);
    tickDebuffs(e);
  }

  // After a won fight: move HP back to the run, run curio hooks, roll rewards.
  function finishCombat(run, kind) {
    const cb = run.cb;
    run.hp = Math.max(1, cb.p.hp);
    run.maxHp = cb.p.max;
    run.stats.fights++;
    if (kind === 'elite') run.stats.elites++;
    const k = ctx(run, null, null);
    k.p.hp = run.hp;
    for (const id of run.relics) RELICS[id].combatEnd?.(k);
    run.cb = null;
    const rw = { gold: 0, cards: [], relic: null, bossRelics: null };
    rw.gold = kind === 'boss' ? rint(run, 'rew', 95, 105) : kind === 'elite' ? rint(run, 'rew', 28, 36) : rint(run, 'rew', 12, 20);
    rw.gold += relicSum(run, 'goldBonus');
    const n = 3 + relicSum(run, 'extraChoice');
    rw.cards = kind === 'boss' ? rollCards(run, n, 'r') : rollCards(run, n, null, kind);
    if (kind === 'elite') rw.relic = randomRelic(run, 'rew');
    if (kind === 'boss' && run.act !== LAST_ACT) {
      const pool = shuffle(run, 'rew', relicPool(run, 'boss'));
      if (pool.length) rw.bossRelics = pool.slice(0, 3);
      else rw.relic = randomRelic(run, 'rew', 'r');
    }
    return rw;
  }

  // ---------- Score ----------
  // Floors cleared, elites and bosses beaten, plus a speed bonus for each act finished quickly.
  function score(run) {
    const s = run.stats;
    let pts = s.floors * 40 + s.elites * 120 + s.bosses * 600;
    for (const t of s.actTimes) pts += Math.max(0, Math.round(400 - t / 3));
    if (run.won) pts += 1000;
    return pts;
  }

  Object.assign(Core, {
    D, hash, rand, rint, rpick, shuffle, newRun, addCard, removeCard, gainRelic, hasRelic, randomRelic, rollCards, relicPool,
    genMap, reachable, nodeAt, enter, completeNode, genShop, buy, buyRemoval, restHeal, canRestHeal, heal, upgrade, transform,
    upgradeRandom, removable, upgradable, API, startCombat, play, playable, endTurn, finishCombat, needsTarget, alive,
    attackValue, blockValue, cardDef, vals, cost, exhausts, canUpgrade, cardName, score, HAND_MAX,
    LAST_ACT, depth, envOf, actInfo, scaling, migrate, omenChoices, nextEndless, takeOmen, ACT_HP,
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  else root.InkCore = Core;
})(typeof window !== 'undefined' ? window : globalThis);
