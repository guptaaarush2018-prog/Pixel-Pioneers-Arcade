/* The Getaway City playtest bot. It plays the real game through the same controls a person has
   (steer, throttle, handbrake, nitro, walk, hold E, fire) and the same panel buttons, reading the
   screen state a player can see (the radar's cop dots and the chopper's light included). It works
   down everything "City completion" counts, and logs what happened and how long it took. It is
   a scripted player, not a learned one: the point is to find out whether the game can be beaten
   and where it's unfair, not to play it well. */
const { Nav } = require('./nav');

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const speedOf = c => Math.hypot(c.vx, c.vy);
const fwd = c => c.vx * Math.cos(c.a) + c.vy * Math.sin(c.a);

const CAR_ORDER = ['sedan', 'van', 'muscle', 'sports', 'beast', 'super'];
const CAR_RANK = { compact: 0, taxi: 1, sedan: 2, van: 1, muscle: 4, sports: 6, beast: 5, super: 8, police: 5, tow: 1, riot: 3 };

class Bot {
  constructor(h, { verbose = false, seed = 1 } = {}) {
    let r = (seed * 2654435761) >>> 0 || 1;
    this.rand = () => { r ^= r << 13; r >>>= 0; r ^= r >>> 17; r ^= r << 5; r >>>= 0; return r / 4294967296; };
    this.h = h;
    this.gc = h.gc;
    this.verbose = verbose;
    this.nav = new Nav(this.gc);
    this.t = 0;
    this.events = [];
    this.stats = { busts: 0, chases: [], missionsFailed: {}, heistAttempts: 0, panels: 0, stuck: 0, carsWrecked: 0, choppers: 0, empUsed: 0, shots: 0 };
    this.route = null;
    this.goal = null;
    this.goalT = 0;
    this.input = { x: 0, y: 0, brake: false, boost: false, fire: false, grab: false };
    this.stuckT = 0; this.reverseT = 0;
    this.flee = null; this.fleeT = 0;
    this.chase = null;
    this.lastMission = null;
    this.tries = {};          // how many times each goal key was given up on
    this.blocked = {};        // goal key -> sim time it's off the menu until
    this.areaPlan = null;
    this.badCars = new WeakSet();     // cars we tried and failed to get to
    this.backOff = 0;
    this.prevCar = null;
    this.prev = { story: 0, heists: 0, owned: 1, stars: 0 };
  }

  log(msg) {
    const m = (this.t / 60).toFixed(1).padStart(6);
    this.events.push({ t: this.t, msg });
    if (this.verbose) console.log(`${m} min  ${msg}`);
  }

  // ---------- One frame ----------

  tick(dt) {
    const gc = this.gc, h = this.h;
    if (h.panel) { this.onPanel(h.panel); return; }
    this.t += dt;
    this.watch();
    const inp = this.input;
    inp.x = inp.y = 0; inp.brake = inp.boost = inp.fire = inp.grab = false;
    if (gc.area) this.inArea(dt);
    else this.decide(dt);
    gc.setInput(inp);
    h.step(dt);
  }

  // Noticing what happened: chapters, heists, busts, chases, broken cars.
  watch() {
    const gc = this.gc, s = gc.s;
    if ((s.story || 0) > this.prev.story) { this.log(`📖 Story chapter ${s.story} done: ${gc.STORY[s.story - 1].title}`); this.prev.story = s.story; }
    if (s.heists > this.prev.heists) { this.log(`💼 Heist paid (${s.heistDone.join('/')})`); this.prev.heists = s.heists; }
    if (s.owned.length > this.prev.owned) { this.log(`🚗 Bought ${s.owned[s.owned.length - 1]} (cash ${Math.round(s.cash)})`); this.prev.owned = s.owned.length; }
    const st = gc.stars;
    if (st > 0 && !this.chase) this.chase = { start: this.t, max: st, seenT: 0, how: null };
    if (this.chase) {
      this.chase.max = Math.max(this.chase.max, st);
      if (gc.seen) this.chase.seenT = this.t;
      if (st === 0) {
        const c = this.chase;
        c.dur = this.t - c.start;
        c.how = c.how || 'escaped';
        this.stats.chases.push(c);
        if (c.max >= 4 || c.how !== 'escaped') this.log(`🚔 ${c.max}★ chase ${c.how} after ${c.dur.toFixed(0)} s`);
        this.chase = null;
        this.flee = null;
      }
    }
    const m = gc.mission;
    if (this.lastMission && !m) {
      // Did it end well? A job that ends without paying is a fail (or a deliberate quit).
      this.lastMission = null;
    }
    if (m && !this.lastMission) this.lastMission = m;
    if (this.prevCar && this.prevCar.broken && gc.player.car !== this.prevCar) { this.stats.carsWrecked++; if (gc.stars) this.stats.wreckedInChase = (this.stats.wreckedInChase || 0) + 1; }
    this.prevCar = gc.player.car;
  }

  // ---------- Panels ----------

  onPanel(p) {
    const gc = this.gc, h = this.h, s = gc.s, title = p.title || '';
    this.stats.panels++;
    if (title.includes('Busted')) {
      this.stats.busts++;
      if (this.chase) { this.chase.how = 'busted'; }
      const m = gc.mission, doing = m ? m.kind + (m.stage ? '/' + m.stage : '') + (m.steps ? '/' + m.steps[m.i].t : '') : this.goal ? this.goal.key : 'escaping';
      this.stats.bustedDoing = this.stats.bustedDoing || {};
      this.stats.bustedDoing[doing] = (this.stats.bustedDoing[doing] || 0) + 1;
      this.log(`🚔 BUSTED at ${this.chase ? this.chase.max : '?'}★ while ${doing}, ${gc.player.car ? 'in a ' + gc.player.car.type : 'on foot'}`);
      this.route = null; this.goal = null;
      return h.press();
    }
    const want = this.goal && this.goal.panel;
    if (title.includes('Hideout')) {
      this.shop('hideout');
      const best = this.bestOwned();
      if (best && (!gc.player.car || (CAR_RANK[gc.player.car.type] ?? 0) < CAR_RANK[best])) gc.takeCar(best);
      return h.close();
    }
    if (title.includes('Car Dealer')) { this.shop('dealer'); return h.close(); }
    if (title.includes('Bullseye')) { this.shop('guns'); return h.close(); }
    if (title.includes('Lucky Pawn')) return h.press();
    if (title.startsWith('🚇')) {
      if (want === 'metro' || (gc.stars && !gc.seen)) {
        const from = gc.inMarker || gc.stations[0];
        const to = gc.stations.filter(x => x !== from).sort((a, b) => D(b, gc.player) - D(a, gc.player))[0];
        if (gc.buyTicket(from, to)) { this.log(gc.stars ? '🚇 Escaped on the subway' : '🚇 Rode the subway'); if (this.chase) this.chase.how = 'escaped (subway)'; }
        this.route = null;
        if (this.goal && this.goal.panel === 'metro') this.goal = null;
      }
      return h.close();
    }
    if (title.startsWith('📖') || title.includes("Vinnie's Diner")) {
      if (want === 'story' && !/Finish your current job|first|needs/.test(p.html) && p.button !== 'OK' && p.button !== 'Leave') { h.press(); this.log(`📖 Started chapter ${(s.story || 0) + 1}`); this.goal = null; return; }
      return h.close();
    }
    if (title.includes('Dot') && want === 'shady') {
      // A plain crate (not hot, not heavy): the checklist only needs one delivery.
      const dot = gc.markerOf('fixer'), o = gc.makeShadyOffers(dot).find(x => !x.hot && !x.heavy) || gc.makeShadyOffers(dot)[0];
      h.close();
      gc.startShady(dot, o);
      this.goal = null;
      this.log(`🗝️ Shady delivery${o.hot ? ' (hot)' : ''}`);
      return;
    }
    if (/^(💼|🚕|🍕|🏁|📦|🛻|🚢)/.test(title)) {
      if (want === 'mission' && p.button === 'Start') { h.press(); this.goal = null; this.log(`▶ ${title.replace(/^\S+ /, '')}`); if (title.startsWith('💼')) this.stats.heistAttempts++; return; }
      if (want === 'mission' && this.goal) { this.block(this.goal.key, 90); this.goal = null; }
      return h.close();
    }
    return h.close();
  }

  shop(where) {
    const gc = this.gc, s = gc.s;
    const reserve = 500;
    if (where === 'dealer') for (const id of CAR_ORDER) if (!s.owned.includes(id) && s.cash - gc.CARS[id].price >= reserve) gc.buyCar(id);
    if (where === 'hideout') {
      for (let pass = 0; pass < 4; pass++) for (const id of ['scanner', 'engine', 'armor', 'nitro']) {
        const P = gc.PERKS.find(p => p.id === id), cost = P.costs[s.perks[id]];
        // Cars and guns first: only spend on perks what they don't need right now.
        if (cost && s.cash - cost >= reserve + this.nextBigBuy()) gc.buyPerk(id);
      }
    }
    if (where === 'guns') {
      for (const id of ['pistol', 'smg', 'rifle', 'shotgun', 'emp']) if ((s.guns || {})[id] === undefined && s.cash - gc.GUNS[id].price >= reserve) gc.buyGun(id);
      for (const id of Object.keys(s.guns || {})) {
        const G = gc.GUNS[id], want = G.emp ? 3 : G.ammo * 2;
        while (s.guns[id] < want && s.cash - G.ammoPrice >= reserve) gc.buyGun(id);
      }
    }
  }
  nextBigBuy() {
    const s = this.gc.s;
    const car = CAR_ORDER.find(id => !s.owned.includes(id));
    return car ? this.gc.CARS[car].price : 0;
  }
  bestOwned() { return this.gc.s.owned.slice().sort((a, b) => (CAR_RANK[b] ?? 0) - (CAR_RANK[a] ?? 0))[0]; }

  block(key, secs) { if (!key) return; this.blocked[key] = this.t + secs; this.tries[key] = (this.tries[key] || 0) + 1; }
  ok(key) { return !(this.blocked[key] > this.t); }

  // ---------- Choosing what to do ----------

  decide(dt) {
    const gc = this.gc, s = gc.s, pl = gc.player, m = gc.mission;
    this.goalT += dt;
    // A cash truck is worth a few stars: finish it (and grab the bags) before running.
    const truckJob = !m && gc.stars <= 3 && (gc.drops.length || (gc.armored && !gc.armored.broken && this.goal && this.goal.key === 'armored'));
    if (gc.stars > 0 && !this.missionWantsStars() && !truckJob) return this.escape(dt);
    if (m) return this.doMission(dt);
    if (this.goal && this.goal.until && this.t > this.goal.until) { if (this.goal.car) this.badCars.add(this.goal.car); this.block(this.goal.key, 120); this.goal = null; }
    if (!this.goal || this.goalT > 0.5) { const g = this.pick(); if (!this.goal || !g || g.key !== this.goal.key) { this.goal = g; this.route = null; this.routeFor = null; } this.goalT = 0; }
    if (!this.goal) return;
    this.doGoal(dt);
  }

  missionWantsStars() {
    const m = this.gc.mission;
    if (!m) return false;
    if (m.kind === 'heist' && m.stage === 'crack') return true;
    if (m.kind === 'story') { const st = m.steps[m.i]; return st.t === 'shoot'; }
    return false;
  }

  heistReady(i) {
    const s = this.gc.s;
    if (i > 0 && !s.heistDone[i - 1]) return false;
    return (s.heistNext[i] || 0) <= this.h.now;
  }

  pick() {
    const gc = this.gc, s = gc.s, pl = gc.player, M = k => gc.markers.find(m => m.kind === k);
    const car = pl.car, rank = car ? CAR_RANK[car.type] ?? 0 : -1, best = this.bestOwned();
    const goals = [];
    const at = (key, x, y, extra = {}) => ({ key, x, y, ...extra });
    // A car first, for nearly everything.
    if (!car) {
      const near = this.nearestCar(500);
      if (near) return at('car', near.x, near.y, { act: 'board', car: near, until: this.t + 25 });
    }
    if ((s.bag || []).length && (this.bagFull() || this.bagValue() >= 1500)) return at('pawn', M('pawn').x, M('pawn').y, { panel: 'pawn' });
    // Shopping.
    const dealerWant = CAR_ORDER.find(id => !s.owned.includes(id));
    if (dealerWant && s.cash >= gc.CARS[dealerWant].price + 500 && this.ok('dealer')) return at('dealer', M('dealer').x, M('dealer').y, { panel: 'dealer', until: this.t + 240 });
    const gunWant = ['pistol', 'smg', 'rifle', 'shotgun', 'emp'].find(id => (s.guns || {})[id] === undefined);
    const lowAmmo = Object.keys(s.guns || {}).some(id => s.guns[id] < (gc.GUNS[id].emp ? 1 : gc.GUNS[id].ammo / 3));
    if (((gunWant && s.cash >= gc.GUNS[gunWant].price + 500 + (gunWant === 'pistol' ? 0 : this.nextBigBuy() * 0.5)) || (lowAmmo && s.cash > 1500)) && this.ok('guns')) return at('guns', M('guns').x, M('guns').y, { panel: 'guns', until: this.t + 240 });
    const perkWant = gc.PERKS.find(p => p.costs[s.perks[p.id]] && s.cash >= p.costs[s.perks[p.id]] + 500 + this.nextBigBuy());
    const swap = best && rank < (CAR_RANK[best] ?? 0) - 1 && D(pl, M('hideout')) < 2500;
    if ((perkWant || swap) && this.ok('hideout')) return at('hideout', M('hideout').x, M('hideout').y, { panel: 'hideout', until: this.t + 240 });
    // A cash truck on the streets.
    if (gc.drops.length) { const b = gc.drops.slice().sort((a, c) => D(a, pl) - D(c, pl))[0]; return at('drops', b.x, b.y, { act: 'collect' }); }
    if (gc.armored && !gc.armored.broken && s.gun && this.ok('armored')) return at('armored', gc.armored.x, gc.armored.y, { act: 'hunt', target: gc.armored, until: this.t + 90 });
    // The story.
    // Act 1 only: Act 2 (property, Port Sol, the Moon) isn't on the city checklist the bot plays
    // for; tools/getaway-playtest/act2-check.js covers it.
    const ch = (s.story || 0) < 7 ? gc.STORY[s.story || 0] : null;
    if (ch && this.ok('story')) {
      const blocked = ch.needs ? ch.needs() : '';
      if (!blocked) return at('story', M('story').x, M('story').y, { panel: 'story', until: this.t + 300 });
    }
    // One of Dot's Shady Deliveries, for the jobs checklist.
    if (!s.shady && gc.markerOf('fixer') && this.ok('shady')) { const mk = M('fixer'); return at('shady', mk.x, mk.y, { panel: 'shady', until: this.t + 300 }); }
    // Heists, in order, as they come off cooldown.
    for (let i = 0; i < gc.HEISTS.length; i++) {
      if ((gc.HEISTS[i].world || 'city') !== gc.WORLD_ID || s.heistDone[i] || !this.heistReady(i) || !this.ok('heist' + i)) continue;
      if (i >= 2 && rank < 4 && (CAR_RANK[best] ?? 0) < 4) continue;
      if (i >= 4 && (CAR_RANK[best] ?? 0) < 6) continue;
      const mk = gc.markers.find(x => x.kind === 'heist' && x.heist === i);
      return at('heist' + i, mk.x, mk.y, { panel: 'mission', until: this.t + 300 });
    }
    // Jobs on the checklist.
    const jobs = [['pizza', (s.deliveries || 0) > 0], ['courier', (s.couriers || 0) > 0], ['tow', (s.tows || 0) > 0], ['docks', (s.boosts || 0) > 0], ['taxi', (s.fares || 0) >= 10]];
    for (const [k, done] of jobs) if (!done && this.ok(k)) { const mk = M(k); return at(k, mk.x, mk.y, { panel: 'mission', until: this.t + 300 }); }
    if (!(s.burgles > 0) && this.ok('burgle')) { const d = this.pickDoor('house'); if (d) return at('burgle', d.x, d.y, { act: 'door', door: d, until: this.t + 200 }); }
    if (!(s.holdups > 0) && s.gun && this.ok('holdup')) { const d = this.pickDoor('shop'); if (d) return at('holdup', d.x, d.y, { act: 'door', door: d, until: this.t + 200 }); }
    if (s.raceMedal !== 0 && (CAR_RANK[best] ?? 0) >= 6 && this.ok('race')) { if (rank < 6 && this.ok('hideout')) return at('hideout', M('hideout').x, M('hideout').y, { panel: 'hideout', until: this.t + 240 }); const mk = M('race'); return at('race', mk.x, mk.y, { panel: 'mission', until: this.t + 300 }); }
    // Repeat heists for money while there's still things to buy.
    const shopping = dealerWant || gunWant || gc.PERKS.some(p => p.costs[s.perks[p.id]]);
    if (shopping) {
      for (let i = gc.HEISTS.length - 1; i >= 0; i--) {
        if (!s.heistDone[i] || !this.heistReady(i) || !this.ok('heist' + i)) continue;
        if (i >= 4 && (CAR_RANK[best] ?? 0) < 6) continue;
        const mk = gc.markers.find(x => x.kind === 'heist' && x.heist === i);
        return at('heist' + i, mk.x, mk.y, { panel: 'mission', until: this.t + 300 });
      }
      if (this.ok('courier')) { const mk = M('courier'); return at('courier', mk.x, mk.y, { panel: 'mission', until: this.t + 300 }); }
      if (this.ok('taxi')) { const mk = M('taxi'); return at('taxi', mk.x, mk.y, { panel: 'mission', until: this.t + 300 }); }
    }
    // Stunt jumps, then the hidden packages.
    const ramp = this.nextRamp();
    if (ramp) return at('ramp' + ramp.id, ramp.x, ramp.y, { act: 'ramp', ramp, phase: 0, until: this.t + 90 });
    const pk = this.nextPackage();
    if (pk) return at('pkg' + pk.id, pk.x, pk.y, { act: 'pkg', pkg: pk, until: this.t + 120 });
    if (shopping && this.ok('pizza')) { const mk = M('pizza'); return at('pizza', mk.x, mk.y, { panel: 'mission', until: this.t + 300 }); }
    return null;
  }

  nextRamp() {
    const gc = this.gc, pl = gc.player;
    if (!pl.car || (CAR_RANK[pl.car.type] ?? 0) < 2) return null;
    let best = null, bd = Infinity;
    for (const r of gc.ramps) {
      if (gc.s.stunts.includes(r.id) || !this.ok('ramp' + r.id)) continue;
      const d = D(r, pl);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }
  nextPackage() {
    const gc = this.gc, pl = gc.player;
    let best = null, bd = Infinity;
    for (const p of gc.packages) {
      if (gc.s.pkgs.includes(p.id) || !this.ok('pkg' + p.id)) continue;
      const d = D(p, pl);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  pickDoor(kind) {
    const gc = this.gc, pl = gc.player;
    let best = null, bd = Infinity;
    for (const d of gc.doors) {
      if (d.kind !== kind || d.kane) continue;
      const k = (kind === 'shop' ? 's' : 'h') + d.id;
      if (((gc.s.robbed || {})[k] || 0) > this.h.now) continue;
      const dd = D(d, pl);
      if (dd < bd) { bd = dd; best = d; }
    }
    return best;
  }
  nearestCar(r, pred = () => true) {
    const gc = this.gc, pl = gc.player;
    let best = null, bd = r;
    for (const c of gc.cars) {
      if (c.broken || c.role === 'wreck' || c.role === 'cop' || c.role === 'leaving' || c.role === 'towed' || c.armored || c.z > 0 || c.keep && c.role !== 'parked') continue;
      if (!pred(c) || this.badCars.has(c)) continue;
      const d = D(c, pl);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  bagValue() { const gc = this.gc; return (gc.s.bag || []).reduce((t, id) => t + (gc.LOOT[id].value || 0), 0); }
  bagFull() { const gc = this.gc; return (gc.s.bag || []).reduce((t, id) => t + (gc.LOOT[id].slots || 0), 0) >= gc.consts.BAG_SLOTS - 1; }

  // ---------- Doing it ----------

  doGoal(dt) {
    const g = this.goal, gc = this.gc, pl = gc.player;
    if (g.act === 'board') {
      const c = g.car;
      if (!gc.cars.includes(c) || c.broken) { this.goal = null; return; }
      if (D(c, pl) < 38) { gc.enterNearest(); this.goal = null; this.route = null; return; }
      g.x = c.x; g.y = c.y;
      return this.go(c.x, c.y, { stop: false, run: true, boarding: true });
    }
    if (g.act === 'door') {
      if (((gc.s.robbed || {})[(g.door.kind === 'shop' ? 's' : 'h') + g.door.id] || 0) > this.h.now) { this.goal = null; return; }
      return this.toDoor(g.door);
    }
    if (g.act === 'collect') return this.go(g.x, g.y, { stop: false });
    if (g.act === 'hunt') {
      const c = g.target;
      if (c.broken) { this.goal = null; return; }
      const d = D(c, pl);
      this.armFor('truck');
      this.input.fire = d < 380;
      return this.go(c.x - Math.cos(c.a) * 120, c.y - Math.sin(c.a) * 120, { stop: false });
    }
    if (g.act === 'ramp') return this.doRamp(g);
    if (g.act === 'pkg') {
      if (this.gc.s.pkgs.includes(g.pkg.id)) { this.goal = null; return; }
      return this.go(g.pkg.x, g.pkg.y, { stop: false, slowEnd: true });
    }
    return this.toMarker(g, dt);
  }

  // Drive (or walk) into a marker slowly. Its panel only opens as you arrive, so if we're already
  // standing in it, back out and come in again.
  toMarker(mk, dt = 1 / 60) {
    const gc = this.gc;
    if (gc.inMarker && D(gc.inMarker, mk) < 5 && !this.h.panel && this.backOff <= 0) this.backOff = 1.4;
    if (this.backOff > 0) { this.backOff -= dt; return this.go(mk.x, mk.y + 150, { stop: true }); }
    return this.go(mk.x, mk.y, { stop: true, slowEnd: true });
  }

  doRamp(g) {
    const r = g.ramp, gc = this.gc, pl = gc.player, car = pl.car;
    if (!car) { this.goal = null; return; }
    if (gc.s.stunts.includes(r.id)) { this.goal = null; return; }
    const ca = Math.cos(r.a), sa = Math.sin(r.a);
    const A = { x: r.x - ca * 420, y: r.y - sa * 420 }, Bp = { x: r.x + ca * 400, y: r.y + sa * 400 };
    if (g.phase === 0) {
      if (D(car, A) < 60) { g.phase = 1; this.route = [{ x: car.x, y: car.y }, A, { x: r.x, y: r.y }, Bp]; this.routeFor = 'ramp'; this.ri = 0; }
      else return this.go(A.x, A.y, { stop: true });
    }
    if (g.phase === 1) {
      if (this.routeFor !== 'ramp' || !this.route) { g.phase = 0; return; }
      if (car.z > 0) { g.phase = 2; return; }
      const along = (car.x - r.x) * ca + (car.y - r.y) * sa;
      if (along > 40) { this.block(g.key, 200); this.goal = null; return; }
      return this.steerCar(this.route, { stop: false, race: true });
    }
    // In the air: hold straight.
    this.input.y = -1;
    if (car.z <= 0) { this.goal = null; this.route = null; }
  }

  doMission(dt) {
    const gc = this.gc, m = gc.mission, pl = gc.player, s = gc.s;
    const tg = gc.missionTarget();
    if (m.kind === 'heist') {
      if (m.stage === 'crack') {
        // Sit in the circle; shoot whatever comes. If they're about to cuff you, move.
        this.armFor('cops');
        this.input.fire = this.copsNear(420) > 0 || (gc.heli && D(gc.heli, pl) < 500);
        if (gc.bustT > 1.1) return this.escape(dt);
        return this.go(tg.x, tg.y, { stop: true, hold: true });
      }
      return this.go(tg.x, tg.y, { stop: true, slowEnd: true });
    }
    if (m.kind === 'taxi') {
      if ((s.fares || 0) >= 10 && this.ok('taxi-more') === true && !this.wantMoney()) { if (pl.car && speedOf(pl.car) < 50) gc.exitCar(false); else this.input.y = 1; return; }
      return this.go(tg.x, tg.y, { stop: true, slowEnd: true });
    }
    if (m.kind === 'race') return this.doRace(m);
    if (m.kind === 'shady' && gc.stars) return this.escape(dt);
    if (m.kind === 'story') return this.doStory(dt, m);
    if (m.kind === 'boost' || (m.kind === 'story' && false)) {
      if (pl.car !== m.target) return this.stealCar(m.target);
      return this.go(tg.x, tg.y, { stop: true, slowEnd: true });
    }
    if (m.kind === 'tow') {
      if (!pl.car) { this.input.y = 0; return; }
      if (m.stage === 'find') return this.go(tg.x, tg.y, { stop: true, slowEnd: true, near: 50 });
      return this.go(tg.x, tg.y, { stop: true, slowEnd: true });
    }
    // Pizza, courier: drive to each drop and slow down on it.
    if (!pl.car) { const c = this.nearestCar(600); if (c) return this.go(c.x, c.y, { stop: false, run: true }) || (D(c, pl) < 38 && gc.enterNearest()); return; }
    return this.go(tg.x, tg.y, { stop: true, slowEnd: true });
  }
  wantMoney() { const s = this.gc.s; return CAR_ORDER.some(id => !s.owned.includes(id)); }

  stealCar(c) {
    const gc = this.gc, pl = gc.player;
    if (pl.car && pl.car !== c) {
      if (D(pl, c) < 130 && speedOf(pl.car) < 40) { gc.exitCar(false); this.route = null; return; }
      return this.go(c.x, c.y, { stop: true, near: 90 });
    }
    if (!pl.car) {
      // E takes the nearest car, so only press it once the one we want is the nearest.
      const closer = gc.cars.some(o => o !== c && !o.broken && o.role !== 'wreck' && !o.armored && D(o, pl) < D(c, pl));
      if (D(pl, c) < 36 && !closer) { gc.enterNearest(); this.route = null; return; }
      if (D(pl, c) < 60) return this.go(c.x, c.y, { stop: false, run: false, foot: true });
      if (D(pl, c) > 700) { const near = this.nearestCar(400, x => x !== c); if (near) { if (D(near, pl) < 38) { gc.enterNearest(); return; } return this.go(near.x, near.y, { run: true }); } }
      return this.go(c.x, c.y, { stop: false, run: true, foot: true });
    }
  }

  doRace(m) {
    const gc = this.gc, pl = gc.player, R = gc.RACE;
    if (!pl.car) return;
    if (m.countdown > 0) { this.input.y = 0; return; }
    const cp = m.cp % R.length, nx = R[cp], nn = R[(m.cp + 1) % R.length];
    if (!this.route || this.routeFor !== 'race' + m.cp) {
      const a = this.nav.path(pl.car.x, pl.car.y, nx.x, nx.y, 'car') || [{ x: pl.car.x, y: pl.car.y }, nx];
      const b = m.cp === R.length ? [] : (this.nav.path(nx.x, nx.y, nn.x, nn.y, 'car') || [nx, nn]).slice(1);
      this.route = a.concat(b); this.routeFor = 'race' + m.cp; this.ri = 0;
    }
    return this.steerCar(this.route, { stop: false, race: true });
  }

  doStory(dt, m) {
    const gc = this.gc, st = m.steps[m.i], pl = gc.player, s = gc.s;
    const tg = gc.missionTarget();
    if (st.t === 'steal' || (st.t === 'deliver' && pl.car !== st.carRef)) return this.stealCar(st.carRef);
    if (st.t === 'deliver' || st.t === 'goto') {
      if (gc.stars) return this.escape(dt);
      if (!pl.car && D(pl, tg) > 600) { const c = this.nearestCar(500); if (c) { if (D(c, pl) < 38) { gc.enterNearest(); return; } return this.go(c.x, c.y, { run: true }); } }
      return this.go(tg.x, tg.y, { stop: true, slowEnd: true });
    }
    if (st.t === 'lose') return this.escape(dt);
    // Bosses: walk up and trade punches (the game swings for you).
    if (st.t === 'boss') {
      if (!tg) return;
      if (pl.car) { if (D(pl, tg) < 200 && speedOf(pl.car) < 40) { gc.exitCar(false); this.route = null; return; } return this.go(tg.x, tg.y, { stop: true, near: 150 }); }
      this.input.fire = !!s.gun && D(pl, tg) < 300;
      return this.go(tg.x, tg.y, { foot: true, run: true });
    }
    if (st.t === 'prop') {
      const p = gc.PROPS.filter(q => q.world === gc.WORLD_ID && !gc.hasProp(q.id)).sort((a, b) => a.price - b.price)[0];
      if (!p || s.cash < p.price || !tg) return;
      if (D(pl, tg) < 60) { gc.buyProp(p.id); this.h.close(); return; }
      return this.go(tg.x, tg.y, { stop: true, slowEnd: true });
    }
    if (st.t === 'buy') { this.goal = { key: 'guns', panel: 'guns' }; return this.toMarker(tg, dt); }
    if (st.t === 'burgle') return this.toDoor(st.door);
    if (st.t === 'holdup') {
      // The nearest shop that's open.
      const d = this.pickDoor('shop');
      return d ? this.toDoor(d) : undefined;
    }
    if (st.t === 'shoot') {
      // Hunt cruisers: drive at the nearest and fire.
      if (!pl.car) { const c = this.nearestCar(600); if (c) { if (D(c, pl) < 38) { gc.enterNearest(); return; } return this.go(c.x, c.y, { run: true }); } }
      this.armFor('cops');
      const cop = this.nearestCop();
      this.input.fire = !!cop && D(cop, pl) < 450;
      if (gc.bustT > 1) return this.escape(dt);
      if (cop) return this.go(cop.x, cop.y, { stop: false });
      return;
    }
  }

  // ---------- The chase ----------

  copsNear(r) { const pl = this.gc.player; return this.gc.cars.filter(c => c.role === 'cop' && !c.broken && D(c, pl) < r).length; }
  nearestCop() { const pl = this.gc.player; let b = null, bd = Infinity; for (const c of this.gc.cars) if (c.role === 'cop' && !c.broken) { const d = D(c, pl); if (d < bd) { bd = d; b = c; } } return b; }

  // Draw the right gun for what's around.
  armFor(what) {
    const gc = this.gc, s = gc.s, g = s.guns || {}, pl = gc.player;
    const has = id => g[id] > 0;
    let pick = null;
    if (gc.heli && has('rifle') && D(gc.heli, pl) < 800) pick = 'rifle';
    else if (has('emp') && (this.copsNear(360) >= 3 || (gc.heli && D(gc.heli, pl) < 450 && !has('rifle')))) pick = 'emp';
    else if (what === 'truck' && has('smg')) pick = 'smg';
    else if (has('shotgun') && this.copsNear(260) > 0) pick = 'shotgun';
    else if (has('smg')) pick = 'smg';
    else if (has('rifle')) pick = 'rifle';
    else if (has('pistol')) pick = 'pistol';
    if (pick !== s.gun) gc.setGun(pick);
    if (pick === 'emp') this.stats.empUsed += 0;
  }

  escape(dt) {
    const gc = this.gc, pl = gc.player, s = gc.s, car = pl.car;
    // Shoot back when they can see you anyway.
    if (s.gun || Object.keys(s.guns || {}).length) {
      if (gc.seen) {
        this.armFor('cops');
        const tgt = (gc.heli && D(gc.heli, pl) < 700) || this.copsNear(car ? 420 : 300) > 0;
        this.input.fire = tgt && (car || !!s.gun);
      }
    }
    if (!car) {
      // On foot: into the nearest car, or a house if nobody's watching.
      if (!gc.seen) {
        const door = gc.doors.filter(d => d.kind === 'house' && D(d, pl) < 260 && !(((s.robbed || {})['h' + d.id] || 0) > this.h.now)).sort((a, b) => D(a, pl) - D(b, pl))[0];
        if (door) return this.go(door.x, door.y, { foot: true, run: true });
      }
      const c = this.nearestCar(700);
      if (c) { if (D(c, pl) < 38) { gc.enterNearest(); this.route = null; return; } return this.go(c.x, c.y, { run: true, foot: true }); }
      return this.fleeTo(dt, true);
    }
    if (!gc.seen) {
      // Out of sight: slip into a spray shop or a station if one's close, else keep moving away.
      const cost = 400 * gc.stars;
      const spray = gc.markers.filter(m => m.kind === 'paint').sort((a, b) => D(a, pl) - D(b, pl))[0];
      if (spray && s.cash >= cost && D(spray, pl) < 1500) { this.flee = null; return this.go(spray.x, spray.y, { stop: true, slowEnd: true }); }
      const st = gc.stations.slice().sort((a, b) => D(a, pl) - D(b, pl))[0];
      if (st && D(st, pl) < 1000) { this.flee = null; this.goal = { key: 'metro-escape', panel: 'metro' }; return this.go(st.x, st.y, { stop: true, slowEnd: true }); }
    }
    return this.fleeTo(dt, false);
  }

  // Pick a junction far from every cop and the chopper's light, mostly ahead of us, and floor it.
  fleeTo(dt, foot) {
    const gc = this.gc, pl = gc.player, { N, P, R } = gc.consts;
    this.fleeT -= dt;
    const here = pl.car || pl;
    if (!this.flee || D(this.flee, here) < 220 || this.fleeT <= 0) {
      const threats = gc.cars.filter(c => c.role === 'cop' && !c.broken).map(c => ({ x: c.x, y: c.y }));
      if (gc.heli) threats.push({ x: gc.heli.sx, y: gc.heli.sy });
      if (!gc.seen) threats.push(gc.lastSeen);
      const head = pl.car ? pl.car.a : pl.a;
      let best = null, bs = -Infinity;
      for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
        const p = { x: i * P + R / 2, y: j * P + R / 2 }, d = D(p, here);
        if (d < (foot ? 300 : 900) || d > (foot ? 900 : 2200)) continue;
        let sc = 0;
        for (const t of threats) sc += Math.min(1600, D(p, t));
        sc = threats.length ? sc / threats.length : 0;
        sc += 350 * Math.cos(angDiff(Math.atan2(p.y - here.y, p.x - here.x), head));
        // Parks hide you from the chopper.
        if (gc.heli) { const b = gc.blockAt(p.x + 60, p.y + 60); if (b && b.kind === 'park') sc += 300; }
        sc += this.rand() * 120;
        if (sc > bs) { bs = sc; best = p; }
      }
      this.flee = best || { x: here.x, y: here.y };
      this.fleeT = gc.seen ? 5 : 9;
      this.route = null;
    }
    return this.go(this.flee.x, this.flee.y, { stop: false, run: true, flee: true });
  }

  // ---------- Inside ----------

  inArea(dt) {
    if (this.gc.area.kind === 'metro') return this.inMetro();
    const gc = this.gc, A = gc.area, s = gc.s, inp = this.input;
    if (!this.areaPlan || this.areaPlan.A !== A) this.areaPlan = { A, T: 0, leave: false, skip: new Set() };
    const plan = this.areaPlan;
    plan.T += dt;
    const story = gc.storyStep();
    const wantStory = story && story.t === 'burgle' && story.door === A.door;
    const goal = this.goal || {};
    const night = !!A.owner;
    // Leave when: police called, nothing worth taking, bag full, or hiding is done.
    let target = null;
    if (A.watched && gc.stars) plan.leave = true;
    // Once the alarm's raised, finish the grab in hand (the register, the story item) and go.
    if (A.called && !(plan.holdOn && A.loot.includes(plan.holdOn) && (gc.LOOT[plan.holdOn.id].holdup || gc.LOOT[plan.holdOn.id].story))) plan.leave = true;
    if (plan.T > 60) plan.leave = true;
    if (!plan.leave) {
      if (A.keypad && !A.keypad.done) target = A.keypad;
      else {
        const opts = A.loot.filter(l => {
          const L = gc.LOOT[l.id];
          if (plan.skip.has(l)) return false;
          if (L.story) return true;
          if (L.holdup) return !!s.gun && (goal.key === 'holdup' || (story && story.t === 'holdup') || (s.holdups || 0) < 1 || this.wantMoney());
          if (L.slots && (s.bag || []).reduce((t, id) => t + (gc.LOOT[id].slots || 0), 0) + L.slots > gc.consts.BAG_SLOTS) return false;
          if (night && A.noise + L.noise * L.grab + 6 > 92) return false;
          if (A.kind === 'shop' && l.id === 'snacks') return false;
          return true;
        });
        // Story item first, then the register, then the most valuable per second.
        opts.sort((a, b) => {
          const La = gc.LOOT[a.id], Lb = gc.LOOT[b.id];
          const va = La.story ? 1e6 : La.holdup ? 1e5 : (La.value || (La.cash ? (La.cash[0] + La.cash[1]) / 2 : 0)) / (La.grab + Math.hypot(a.x - A.px, a.y - A.py) / 110);
          const vb = Lb.story ? 1e6 : Lb.holdup ? 1e5 : (Lb.value || (Lb.cash ? (Lb.cash[0] + Lb.cash[1]) / 2 : 0)) / (Lb.grab + Math.hypot(b.x - A.px, b.y - A.py) / 110);
          return vb - va;
        });
        target = opts[0] || null;
        if (!target) {
          // Nothing left: hide a while if we're wanted and they didn't see us come in.
          if (gc.stars && !A.watched && !A.called) { return; }
          plan.leave = true;
        }
      }
    }
    if (!plan.leave && A.called && plan.holdOn && A.loot.includes(plan.holdOn)) target = plan.holdOn;
    if (plan.leave) target = { x: A.w / 2, y: A.h + 10, exit: true };
    const d = Math.hypot(target.x - A.px, target.y - A.py);
    if (!target.exit && d < 26) {
      inp.grab = true;
      if (!plan.holdT || plan.holdOn !== target) { plan.holdT = 0; plan.holdOn = target; }
      plan.holdT += dt;
      if (plan.holdT > 10) { plan.skip.add(target); plan.holdT = 0; }
      return;
    }
    // Walk there round the furniture.
    const step = this.areaStep(A, target);
    inp.x = step.x; inp.y = step.y;
    inp.boost = (A.called || (A.watched && gc.stars)) && !night ? true : A.called;
  }

  // On the platform: wait by the edge, then walk in through the nearest open door and stay put.
  inMetro() {
    const gc = this.gc, A = gc.area, T = A.tr, inp = this.input, EDGE = gc.consts.METRO.EDGE;
    if (A.aboard || gc.inTrain(A.px, A.py)) return;
    let tx = A.px, ty = EDGE + 50;
    if (T.st === 'open') {
      const dx = gc.metroDoors(T).sort((a, b) => Math.abs(a - A.px) - Math.abs(b - A.px))[0];
      tx = dx; ty = Math.abs(dx - A.px) > 4 ? EDGE + 50 : 70;
    }
    const ddx = tx - A.px, ddy = ty - A.py, m = Math.hypot(ddx, ddy);
    if (m > 3) { inp.x = ddx / m; inp.y = ddy / m; }
  }

  // One step toward a point inside, on a 10 px grid round the walls and furniture.
  areaStep(A, t) {
    const n = 10, W = Math.ceil(A.w / n), H = Math.ceil((A.h + 30) / n);
    const solid = (x, y) => {
      if (y > A.h - 14 && Math.abs(x - A.w / 2) < 40) return false;      // the doorway
      if (x < 11 || y < 11 || x > A.w - 11 || y > A.h - 11) return true;
      return A.solids.some(b => x > b.x1 - 11 && x < b.x2 + 11 && y > b.y1 - 11 && y < b.y2 + 11);
    };
    if (!A._grid) { A._grid = new Uint8Array(W * H); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) A._grid[j * W + i] = solid(i * n + 5, j * n + 5) ? 1 : 0; }
    const g = A._grid;
    const ci = (x, y) => clamp(Math.floor(y / n), 0, H - 1) * W + clamp(Math.floor(x / n), 0, W - 1);
    const goal = ci(t.x, t.y);
    // Breadth-first from the goal; walk to the neighbour that's closest.
    const distA = new Int32Array(W * H).fill(-1), q = [goal];
    distA[goal] = 0;
    for (let k = 0; k < q.length; k++) {
      const c = q[k], i = c % W, j = (c / W) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= W || b >= H) continue;
        const nc = b * W + a;
        if (g[nc] || distA[nc] >= 0) continue;
        if (di && dj && (g[j * W + a] || g[b * W + i])) continue;
        distA[nc] = distA[c] + 1;
        q.push(nc);
      }
    }
    const me = ci(A.px, A.py), mi = me % W, mj = (me / W) | 0;
    let best = null, bd = distA[me] >= 0 ? distA[me] : Infinity;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const a = mi + di, b = mj + dj;
      if (a < 0 || b < 0 || a >= W || b >= H) continue;
      const v = distA[b * W + a];
      if (v >= 0 && v < bd) { bd = v; best = { x: a * n + 5, y: b * n + 5 }; }
    }
    if (bd <= 1 || !best) best = t;
    const dx = best.x - A.px, dy = best.y - A.py, m = Math.hypot(dx, dy) || 1;
    return { x: dx / m, y: dy / m };
  }

  // Walk in a front door. The game won't let you straight back in the door you just came out of,
  // so if it doesn't open, step back and try again.
  toDoor(door) {
    const gc = this.gc, pl = gc.player;
    if (pl.car && D(pl, door) < 220 && speedOf(pl.car) < 40) { gc.exitCar(false); this.route = null; }
    if (pl.car) return this.go(door.x, door.y + 50, { stop: true });
    if (this.doorBack > 0) { this.doorBack -= 1 / 60; return this.go(door.x, door.y + 75, { foot: true }); }
    if (D(pl, door) < 18) { this.doorWait = (this.doorWait || 0) + 1 / 60; if (this.doorWait > 0.6) { this.doorWait = 0; this.doorBack = 1.4; } }
    return this.go(door.x, door.y, { foot: true });
  }

  // ---------- Getting about ----------

  // Head for (x, y) by car or on foot; returns the distance left.
  go(x, y, o = {}) {
    const gc = this.gc, pl = gc.player, car = pl.car;
    // Long trips on foot: take a car first (any car will do).
    if (!car && !o.foot && !o.boarding && Math.hypot(x - pl.x, y - pl.y) > 600) {
      const c = this.nearestCar(650);
      if (c) {
        if (D(c, pl) < 38) { gc.enterNearest(); this.route = null; return Math.hypot(x - pl.x, y - pl.y); }
        return this.go(c.x, c.y, { run: true, boarding: true });
      }
    }
    const here = car || pl, mode = car ? 'car' : 'foot';
    const tgt = { x, y };
    const stale = !this.route || this.routeMode !== mode || D(this.routeEnd, tgt) > 70 || this.routeAge > 6;
    const rampRun = this.routeFor === 'ramp' && this.goal && this.goal.act === 'ramp' && this.goal.phase === 1 && this.route;
    if (stale && !rampRun) {
      let p = this.nav.path(here.x, here.y, x, y, mode);
      // No way through for a car (boxed into a yard): walk, unless the job needs the car.
      if (!p && car && !(gc.mission && gc.mission.needsCar) && speedOf(car) < 40) { gc.exitCar(false); this.stats.noPath = (this.stats.noPath || 0) + 1; return this.go(x, y, { ...o, foot: true }); }
      this.route = p || [{ x: here.x, y: here.y }, tgt];
      this.routeMode = mode; this.routeEnd = tgt; this.routeAge = 0; this.ri = 0; this.routeFor = 'go';
    }
    this.routeAge += 1 / 60;
    if (car) return this.steerCar(this.route, o);
    return this.walk(this.route, o);
  }

  progressOn(route, here) {
    this.ri = Math.min(this.ri || 0, route.length - 1);
    let best = this.ri, bd = Infinity;
    for (let i = Math.max(0, (this.ri || 0) - 2); i < Math.min(route.length, (this.ri || 0) + 40); i++) {
      const d = Math.hypot(route[i].x - here.x, route[i].y - here.y);
      if (d < bd) { bd = d; best = i; }
    }
    this.ri = best;
    if (bd > 160) this.routeAge = 99;       // way off: plan again next frame
    return best;
  }

  walk(route, o) {
    const pl = this.gc.player, inp = this.input;
    const i = this.progressOn(route, pl);
    let k = i;
    while (k < route.length - 1 && Math.hypot(route[k].x - pl.x, route[k].y - pl.y) < 24) k++;
    const t = route[k], dx = t.x - pl.x, dy = t.y - pl.y, m = Math.hypot(dx, dy);
    const end = route[route.length - 1], left = Math.hypot(end.x - pl.x, end.y - pl.y);
    if (m > 1) { inp.x = dx / m; inp.y = dy / m; }
    inp.boost = !!o.run || left > 200;
    // Stuck on something: try a sidestep.
    const sp = Math.hypot(pl.vx, pl.vy);
    this.stuckT = m > 4 && sp < 20 ? this.stuckT + 1 / 60 : 0;
    if (this.stuckT > 0.8) { inp.x = -dy / m; inp.y = dx / m; if (this.stuckT > 1.6) { this.stuckT = 0; this.routeAge = 99; this.stats.stuck++; } }
    return left;
  }

  steerCar(route, o) {
    const gc = this.gc, car = gc.player.car, inp = this.input;
    const sp = speedOf(car), vf = fwd(car);
    const i = this.progressOn(route, car);
    // Look ahead along the route.
    const Ld = 40 + Math.abs(vf) * 0.32;
    let k = i, acc = 0;
    while (k < route.length - 1 && acc < Ld) { acc += Math.hypot(route[k + 1].x - route[k].x, route[k + 1].y - route[k].y); k++; }
    const t = route[k];
    const end = route[route.length - 1], left = Math.hypot(end.x - car.x, end.y - car.y);
    const want = Math.atan2(t.y - car.y, t.x - car.x), err = angDiff(want, car.a);
    // How sharp is the road ahead?
    let bend = 0, look = 0;
    for (let j = i; j < route.length - 2 && look < 140 + Math.abs(vf) * 0.5; j++) {
      const a1 = Math.atan2(route[j + 1].y - route[j].y, route[j + 1].x - route[j].x), a2 = Math.atan2(route[j + 2].y - route[j + 1].y, route[j + 2].x - route[j + 1].x);
      bend += Math.abs(angDiff(a2, a1));
      look += Math.hypot(route[j + 1].x - route[j].x, route[j + 1].y - route[j].y);
    }
    const top = car.T.max * (1 + gc.s.perks.engine * 0.08);
    let vt = bend > 1.2 ? (o.race ? 230 : 170) : bend > 0.6 ? (o.race ? 300 : 240) : top;
    if (o.stop || o.slowEnd) vt = Math.min(vt, Math.sqrt(2 * 380 * Math.max(0, left - (o.near || 18))) + 10);
    if (o.hold && left < 30) vt = 0;
    // Traffic ahead: ease off, nudge round it.
    let ahead = null, ad = Infinity;
    const fx = Math.cos(car.a), fy = Math.sin(car.a);
    for (const c of gc.cars) {
      if (c === car || c.z > 4) continue;
      const rx = c.x - car.x, ry = c.y - car.y, al = rx * fx + ry * fy, sd = -rx * fy + ry * fx;
      if (al > 0 && al < 60 + vf * 0.45 && Math.abs(sd) < 28 && al < ad) { ad = al; ahead = { sd }; }
    }
    let steer = clamp(err * 2.6, -1, 1);
    // Something in the way: slow to a speed we can swerve at, and steer round it. In a race or a
    // chase, only slow for things close enough to hurt.
    if (ahead) {
      const k = o.flee || o.race ? 2.4 : 1.2;
      vt = Math.min(vt, Math.max(o.flee || o.race ? 160 : 60, ad * k));
      steer = clamp(steer + (ahead.sd > 0 ? -0.6 : 0.6), -1, 1);
    }
    let throttle;
    if (Math.abs(err) > 2.0 && vf < 60) { throttle = -1; steer = -Math.sign(err); }       // pointing the wrong way: back round
    else throttle = vf < vt - 10 ? 1 : vf > vt + 35 ? -1 : 0.15;
    if (o.hold && left < 30 && vf < 30) throttle = 0;
    // Stuck against something: reverse out, then plan again.
    if (this.reverseT > 0) {
      this.reverseT -= 1 / 60;
      throttle = -1; steer = -Math.sign(err) || 1;
    } else if (throttle > 0 && sp < 22 && left > 40) {
      this.stuckT += 1 / 60;
      if (this.stuckT > 1.1) { this.reverseT = 0.9; this.stuckT = 0; this.routeAge = 99; this.stats.stuck++; }
    } else this.stuckT = 0;
    inp.x = steer;
    inp.y = -throttle;
    inp.brake = !o.hold && Math.abs(err) > 0.9 && vf > 260;
    inp.boost = throttle > 0 && Math.abs(err) < 0.15 && bend < 0.3 && (o.flee || o.race || left > 900);
    return left;
  }
}

module.exports = { Bot };
