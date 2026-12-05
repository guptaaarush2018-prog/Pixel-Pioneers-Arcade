/* Tankfield rules, with no drawing, audio or input. The browser game and the Node trainer both
   run this, so the numbers here are the single source of truth. Everything random goes through
   world.rng, and everything the player should see or hear comes out as world.events. */
(function (root) {
  const TAU = Math.PI * 2;
  const AW = 4000, AH = 2800;
  // The middle, where pentagons and the rare big hexagon gather (half sizes).
  const MID_W = 700, MID_H = 480;
  const LEVEL_CAP = 45;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const rand = (w, a, b) => a + w.rng() * (b - a);

  const STATS = [
    { id: 'armor', name: 'Armor', color: '#3ccf8e' },
    { id: 'repair', name: 'Repair', color: '#9be37a' },
    { id: 'ram', name: 'Ram', color: '#ff7ae0' },
    { id: 'shotSpeed', name: 'Shot speed', color: '#4fc3ff' },
    { id: 'shotPower', name: 'Shot power', color: '#ff5a5f' },
    { id: 'reload', name: 'Reload', color: '#ffd23f' },
    { id: 'speed', name: 'Engine', color: '#b07cff' },
  ];
  const MAX_STAT = 7;
  // Turrets: barrels are [angle offset, side offset, length, width, delay fraction]. Optional
  // hp and move scale the hull's armour and engine. Balanced on 2026-11-30 with round-robin bot
  // duels at levels 15 and 30 (every final turret wins 40-58% on average; Ram builds beat brawlers
  // and lose to snipers).
  const TURRETS = {
    basic: { name: 'Basic', barrels: [[0, 0, 26, 12, 0]], reload: 1, power: 1, speed: 1, spread: 0.03, next: ['twin', 'longshot', 'spray', 'guard'], desc: 'One barrel' },
    twin: { name: 'Twin', barrels: [[0, -6, 26, 10, 0], [0, 6, 26, 10, 0.5]], reload: 1, power: 0.58, speed: 1, spread: 0.04, next: ['triple', 'quad'], desc: 'Two barrels side by side' },
    longshot: { name: 'Long Shot', barrels: [[0, 0, 36, 11, 0]], reload: 1.6, power: 1.2, speed: 1.4, spread: 0.01, range: 1.3, next: ['rail', 'hunter'], desc: 'Slow, hard-hitting, far' },
    spray: { name: 'Spray', barrels: [[0, 0, 24, 16, 0]], reload: 0.5, power: 0.66, speed: 0.95, spread: 0.2, hp: 1.05, move: 1.06, next: ['hose', 'shotgun'], desc: 'Fast and messy' },
    guard: { name: 'Rear Guard', barrels: [[0, 0, 26, 12, 0], [Math.PI, 0, 22, 12, 0.5]], reload: 1, power: 1.04, speed: 1, spread: 0.03, hp: 1.1, next: ['star', 'tri'], desc: 'Front and back, extra armour' },
    triple: { name: 'Triple', barrels: [[0, 0, 28, 10, 0], [0.18, 0, 25, 10, 0.33], [-0.18, 0, 25, 10, 0.66]], reload: 1, power: 0.49, speed: 1, spread: 0.04, desc: 'A three-way fan' },
    quad: { name: 'Quad Twin', barrels: [[0, -6, 26, 9, 0], [0, 6, 26, 9, 0.5], [0.15, -14, 22, 8, 0.25], [-0.15, 14, 22, 8, 0.75]], reload: 1.05, power: 0.3, speed: 1, spread: 0.05, desc: 'Four forward barrels' },
    rail: { name: 'Railgun', barrels: [[0, 0, 44, 10, 0]], reload: 2.1, power: 1.34, speed: 1.85, spread: 0, range: 1.5, pierce: 3, desc: 'Shots go through targets' },
    hunter: { name: 'Hunter', barrels: [[0, 0, 36, 13, 0], [0, 0, 28, 17, 0.12]], reload: 1.7, power: 0.66, speed: 1.3, spread: 0.01, range: 1.3, desc: 'A double long shot' },
    hose: { name: 'Fire Hose', barrels: [[0, -5, 24, 12, 0], [0, 5, 24, 12, 0.5]], reload: 0.45, power: 0.49, speed: 0.95, spread: 0.22, hp: 1.05, move: 1.08, desc: 'A wall of shots' },
    shotgun: { name: 'Scattergun', barrels: [[0, 0, 26, 20, 0]], reload: 1.9, power: 0.54, speed: 1.1, spread: 0.35, pellets: 6, move: 1.06, desc: 'Six pellets per shot' },
    star: { name: 'Starburst', barrels: [0, 1, 2, 3, 4, 5].map(k => [k * TAU / 6, 0, 23, 10, k % 2 / 2]), reload: 1.15, power: 1.5, speed: 1, spread: 0.03, hp: 1.5, desc: 'Six barrels all around, heavy armour' },
    tri: { name: 'Thruster', barrels: [[0, 0, 28, 12, 0], [Math.PI - 0.45, 0, 22, 10, 0.5], [Math.PI + 0.45, 0, 22, 10, 0.5]], reload: 0.95, power: 1.29, speed: 1.05, spread: 0.03, thrust: true, hp: 1.3, move: 1.2, desc: 'Back barrels push you forward; built to ram' },
  };
  const SHAPE_KINDS = [
    { sides: 4, r: 14, hp: 10, xp: 10, color: '#ffd23f', w: 60 },
    { sides: 3, r: 15, hp: 30, xp: 25, color: '#ff6b6b', w: 28 },
    { sides: 5, r: 24, hp: 100, xp: 130, color: '#7aa2ff', w: 10 },
    { sides: 6, r: 44, hp: 600, xp: 1200, color: '#b07cff', w: 1 },
  ];
  // Rival bot builds: the turret path they take and the order they buy stats in (indexes into
  // STATS), plus the range they like to fight at.
  const KITS = {
    sniper: { paths: [['longshot', 'rail'], ['longshot', 'hunter']], pref: [3, 4, 5, 6, 0, 1, 2], range: 620 },
    gunner: { paths: [['twin', 'triple'], ['twin', 'quad']], pref: [5, 4, 3, 0, 1, 6, 2], range: 330 },
    sprayer: { paths: [['spray', 'hose'], ['spray', 'shotgun']], pref: [5, 4, 0, 6, 1, 3, 2], range: 240 },
    guard: { paths: [['guard', 'star'], ['guard', 'tri']], pref: [4, 5, 0, 1, 3, 6, 2], range: 300 },
    rammer: { paths: [['guard', 'tri']], pref: [2, 0, 6, 1, 5, 4, 3], range: 0 },
  };
  const KIT_IDS = Object.keys(KITS);
  const xpFor = lv => Math.round(20 * Math.pow(lv, 1.75));   // total xp needed to reach level lv+1

  const T = t => TURRETS[t.turret];
  const maxHp = t => Math.round((100 + t.stats.armor * 30 + (t.level - 1) * 4) * (T(t).hp || 1));
  const moveSpeed = t => (210 + t.stats.speed * 16 - t.level * 1.2) * (T(t).move || 1);
  const reloadTime = t => 0.42 * T(t).reload * Math.pow(0.88, t.stats.reload);
  // boost: optional per-tank gun multipliers { dmg, speed, range } (Sovereign's assassin kit uses one).
  const shotDamage = t => 7 * T(t).power * (1 + t.stats.shotPower * 0.22) * (t.boost?.dmg || 1);
  const shotSpeed = t => 460 * T(t).speed * (1 + t.stats.shotSpeed * 0.1) * (t.boost?.speed || 1);
  const radius = t => 22 + Math.min(14, (t.level - 1) * 0.45);
  const freshStats = () => Object.fromEntries(STATS.map(s => [s.id, 0]));

  // map: one of MAPS (walls, bushes, boost pads, mud; its own size). Without one it's the classic
  // open field, AW x AH, exactly as before (the Sovereign trainer and the online lobby use that).
  function createWorld({ rng, shapes = 70, map = null } = {}) {
    const world = { tanks: [], shapes: [], shots: [], time: 0, events: [], pending: [], rng: rng || Math.random, shapeId: 0, tankId: 0, shapeTarget: shapes,
      map, w: map ? map.w : AW, h: map ? map.h : AH, midW: map ? map.w * 0.17 : MID_W, midH: map ? map.h * 0.17 : MID_H };
    for (let i = 0; i < shapes; i++) spawnShape(world);
    return world;
  }

  // ---------- Tanks ----------

  function makeTank(world, { name, color, bot }) {
    const t = { id: ++world.tankId, name, color, bot, x: 0, y: 0, vx: 0, vy: 0, a: 0, r: 22, hp: 100, max: 100, xp: 0, level: 1, points: 0, stats: freshStats(), turret: 'basic', reload: 0, phase: 0, alive: true, hitT: 0, regenT: 0, respawnT: 0, recoilT: 0,
      ai: bot ? { mode: 'farm', target: null, thinkT: 0, wander: rand(world, 0, TAU), aimErr: 0, courage: rand(world, 0.5, 1.2) } : null };
    if (bot) { t.ai.kit = KIT_IDS[Math.floor(world.rng() * KIT_IDS.length)]; t.ai.path = Math.floor(world.rng() * 2); t.ai.dodge = 0; }
    place(world, t);
    return t;
  }
  function place(world, t) {
    const ww = world.w || AW, wh = world.h || AH, walls = hasWalls(world);
    for (let k = 0; k < 50; k++) {
      t.x = 150 + world.rng() * (ww - 300); t.y = 150 + world.rng() * (wh - 300);
      if (walls && pointBlocked(world, t.x, t.y, radius(t) + 10)) continue;
      if (world.tanks.every(o => o === t || !o.alive || Math.hypot(o.x - t.x, o.y - t.y) > 600)) break;
    }
  }

  function gainXp(world, t, n) {
    t.xp += n;
    while (t.level < LEVEL_CAP && t.xp >= xpFor(t.level)) {
      t.level++;
      if (t.level <= 34) t.points++;
      t.max = maxHp(t);
      t.hp = Math.min(t.max, t.hp + 20);
      world.events.push({ type: 'levelUp', t });
      // New turrets at 10 and 20.
      if ((t.level === 10 || t.level === 20) && T(t).next) {
        const options = T(t).next;
        if (t.bot) {
          const kit = t.ai && KITS[t.ai.kit], want = kit && kit.paths[t.ai.path % kit.paths.length][t.level === 10 ? 0 : 1];
          setTurret(world, t, options.includes(want) ? want : options[Math.floor(world.rng() * options.length)]);
        }
        else world.events.push({ type: 'turretPick', t, options });
      }
      if (t.bot) botSpend(world, t);
    }
  }
  function spend(world, t, i) {
    const s = STATS[i];
    if (!s || t.points <= 0 || t.stats[s.id] >= MAX_STAT) return false;
    t.stats[s.id]++;
    t.points--;
    t.max = maxHp(t);
    if (s.id === 'armor') t.hp += 30;
    return true;
  }
  function botSpend(world, t) {
    const kit = t.ai && KITS[t.ai.kit];
    const pref = kit ? kit.pref : [4, 5, 0, 3, 6, 1, 2];
    while (t.points > 0) {
      const opts = pref.filter(i => t.stats[STATS[i].id] < MAX_STAT);
      if (!opts.length) break;
      // Kit bots mostly stick to their order (a build that hangs together); the rest pick from their top three.
      spend(world, t, opts[kit ? (world.rng() < 0.75 ? 0 : Math.floor(world.rng() * Math.min(2, opts.length))) : Math.floor(world.rng() * Math.min(3, opts.length))]);
    }
  }
  // Some hulls carry more armour, so a new turret rescales max armour (keeping the same fraction).
  function setTurret(world, t, id) {
    if (!TURRETS[id]) return;
    const frac = t.max > 0 ? t.hp / t.max : 1;
    t.turret = id;
    t.max = maxHp(t);
    t.hp = Math.max(1, Math.min(t.max, t.max * frac));
  }

  // ---------- Shooting ----------

  function fire(world, t) {
    if (t.reload > 0 || !t.alive) return;
    const tur = T(t);
    t.reload = reloadTime(t);
    t.revealUntil = world.time + REVEAL;   // firing gives away a tank hiding in a bush
    for (const [ao, side, len, wid, delay] of tur.barrels) {
      const go = () => {
        if (!t.alive) return;
        const a = t.a + ao, ca = Math.cos(a), sa = Math.sin(a), sc = radius(t) / 22;
        const bx = t.x + ca * len * sc - sa * side * sc, by = t.y + sa * len * sc + ca * side * sc;
        for (let p = 0; p < (tur.pellets || 1); p++) {
          const aa = a + rand(world, -1, 1) * tur.spread, sp = shotSpeed(t) * (tur.pellets ? rand(world, 0.8, 1.1) : 1);
          const shot = { x: bx, y: by, vx: Math.cos(aa) * sp + t.vx * 0.3, vy: Math.sin(aa) * sp + t.vy * 0.3, r: wid * 0.42 * sc, dmg: shotDamage(t), life: 1.3 * (tur.range || 1) * (t.boost?.range || 1), owner: t, pierce: tur.pierce || 1, hits: tur.pierce > 1 ? [] : null, color: t.color };
          world.shots.push(shot);
          // snap: the shot as fired, before step moves it (live sends this).
          world.events.push({ type: 'shot', t, shot, snap: { x: shot.x, y: shot.y, vx: shot.vx, vy: shot.vy, r: shot.r, dmg: shot.dmg, life: shot.life, pierce: shot.pierce } });
        }
        // Recoil (forward thrust for the Thruster's back barrels).
        const k = tur.thrust && Math.abs(angDiff(a, t.a)) > 1 ? -28 : 9;
        t.vx -= ca * k; t.vy -= sa * k;
        t.recoilT = 0.08;
      };
      if (delay) world.pending.push({ at: world.time + delay * t.reload, fn: go }); else go();
    }
  }

  // `at` is the shot that did it (if any); the hit event carries its position for the spark.
  function damage(world, target, n, by, at) {
    if (target.shield > 0 || target.dead || target.alive === false) return;
    // Teams: no friendly fire (shots pass through teammates; bumps don't hurt), and a moment of
    // safety after a respawn at base.
    if (by && by !== target && by.team !== undefined && by.team === target.team) return;
    if (target.spawnSafe > world.time) return;
    // A truce (public lobby raids: players can't hurt each other while Sovereign is up).
    if (world.truce && by && world.truce(target, by)) return;
    // Spawn protection works both ways: a player in their grace and the bots can't hurt each other
    // (stray shots and bumps included), so nobody gets picked off while finding their feet.
    if (by && by.bot && !target.bot && target.safeUntil > world.time) return;
    if (target.bot && by && !by.bot && by.safeUntil > world.time) return;
    // Live: each machine owns its own tank, so damage to the other player only happens over
    // there (they report it). The spark still shows.
    if (target.remote) {
      if (at) world.events.push({ type: 'hit', target, n, by, x: target.x, y: target.y, sx: at.x, sy: at.y });
      return;
    }
    if (target.sides) world.events.push({ type: 'shapeHit', s: target, n, by });
    target.hp -= n;
    target.hitT = 0.1;
    if (!target.sides) target.revealUntil = world.time + REVEAL;
    target.regenT = 0;
    // A player who really goes after a bot (20% of its armour inside the grudge window, so a
    // stray shot or a bump while farming doesn't count) makes it fair game for that bot for a
    // while: grace and the no-bullying rule stop applying to them.
    if (target.ai && by && !by.bot) {
      const ai = target.ai;
      if (ai.hurtBy !== by || world.time - ai.hurtT > GRUDGE) { ai.hurtBy = by; ai.hurtDmg = 0; }
      ai.hurtDmg += n; ai.hurtT = world.time;
      if (ai.hurtDmg >= target.max * 0.2) { ai.provokedBy = by; ai.provokedT = world.time; }
    }
    if (!target.sides) world.events.push({ type: 'hit', target, n, by, x: target.x, y: target.y, sx: at ? at.x : undefined, sy: at ? at.y : undefined });
    if (target.hp <= 0) {
      if (target.sides) killShape(world, target, by);
      else killTank(world, target, by);
    }
  }

  function killShape(world, s, by) {
    s.dead = true;
    world.events.push({ type: 'shapeKilled', s, by });
    if (by && by.alive !== undefined && !by.remote) gainXp(world, by, s.k.xp);
  }

  function killTank(world, t, by) {
    t.alive = false;
    // Team rounds hand everyone a head start, so a kill there pays a smaller share.
    const xp = Math.round(t.xp * (world.team ? 0.2 : 0.5)) + 50;
    world.events.push({ type: 'tankKilled', t, by, xp });
    if (by && !by.remote) gainXp(world, by, xp);
    t.deaths = (t.deaths || 0) + 1;
    if (by && by !== t) by.kills = (by.kills || 0) + 1;
    t.respawnT = world.team ? TEAM_RESPAWN : 4;
    if (world.team && by && by.team !== undefined && by.team !== t.team) teamScore(world, by.team, 'kill', by);
  }

  // ---------- Shapes ----------

  function spawnShape(world) {
    let r = world.rng() * 99, k = SHAPE_KINDS[0];
    for (const kk of SHAPE_KINDS) { if (r < kk.w) { k = kk; break; } r -= kk.w; }
    // Pentagons and the rare big hexagon gather in the middle.
    const mid = k.sides >= 5;
    const ww = world.w || AW, wh = world.h || AH, mw = world.midW || MID_W, mh = world.midH || MID_H;
    let x, y, tries = 0;
    do {
      x = mid ? ww / 2 + rand(world, -mw * 0.9, mw * 0.9) : 60 + world.rng() * (ww - 120);
      y = mid ? wh / 2 + rand(world, -mh * 0.9, mh * 0.9) : 60 + world.rng() * (wh - 120);
    } while (hasWalls(world) && pointBlocked(world, x, y, k.r + 6) && ++tries < 20);
    const s = makeShape(world, k, x, y, ++world.shapeId);
    world.shapes.push(s);
    return s;
  }
  function makeShape(world, k, x, y, id) {
    return { id, k, sides: k.sides, x, y, vx: 0, vy: 0, a: rand(world, 0, TAU), spin: rand(world, -0.6, 0.6), hp: k.hp, max: k.hp, r: k.r, hitT: 0, drift: rand(world, 0, TAU) };
  }

  // ---------- Bots ----------

  // Grace for a new or respawned player (seconds), the level gap past which bots leave a player
  // alone, and how long a bot stays after a player who hit it.
  const GRACE = 40, BULLY_GAP = 3, GRUDGE = 12, PLAYER_SHY = 0.35;
  const provokedBy = (world, ai, o) => ai.provokedBy === o && world.time - ai.provokedT < GRUDGE;
  const giveGrace = (world, t, s = GRACE) => { t.safeUntil = world.time + s; };

  // How far this tank's shots fly before they fade.
  const shotRange = t => shotSpeed(t) * 1.3 * (T(t).range || 1) * (t.boost?.range || 1);

  function botControl(world, t, dt, opts = {}) {
    const ai = t.ai;
    const kit = KITS[ai.kit] || KITS.gunner;
    const reach = Math.min(shotRange(t) * 0.85, 1100);
    ai.thinkT -= dt;
    if (ai.thinkT <= 0) {
      ai.thinkT = 0.3 + rand(world, 0, 0.3);
      // Enemies in sight: pick the best one to fight (close, hurt, not too strong for us).
      let foe = null, best = -Infinity, fd = Infinity;
      const sight = Math.max(800, reach + 150);
      const team = !!world.team;
      for (const o of world.tanks) {
        if (o === t || !o.alive) continue;
        if (opts.ignore && opts.ignore.has(o)) continue;
        if (team && o.team === t.team) continue;
        if (hiddenFrom(world, o, t)) continue;
        // In a team round everyone is fair game: no grace, no level-gap rule, no shyness.
        if (!team && !o.bot && o !== opts.hunt && !provokedBy(world, ai, o)) {
          // A freshly spawned player gets a grace period to find their feet.
          if (o.safeUntil > world.time) continue;
          // And bots don't go hunting players far below their level.
          if (o.level <= t.level - BULLY_GAP) continue;
        }
        const d = Math.hypot(o.x - t.x, o.y - t.y);
        if (d > sight) continue;
        // Bots would rather fight each other than a player who hasn't come at them.
        const sc = -d / sight - (o.hp / o.max) * 0.6 - Math.max(0, o.level - t.level) * 0.03 + (o === ai.target ? 0.25 : 0)
          - (!team && !o.bot && o !== opts.hunt && !provokedBy(world, ai, o) ? PLAYER_SHY : 0)
          - (hasWalls(world) && lineBlocked(world, t.x, t.y, o.x, o.y) ? 0.5 : 0);
        if (sc > best) { best = sc; foe = o; fd = d; }
      }
      const strong = foe && (t.level * ai.courage >= foe.level * 0.8 || t.hp > foe.hp * 1.3);
      // Low on armour: break off and heal (repair kicks in once nothing has hit us for a while).
      if (t.hp < t.max * 0.3 && foe && fd < sight) { ai.mode = 'flee'; ai.target = foe; }
      else if (foe && strong && t.hp > t.max * 0.45) { ai.mode = 'fight'; ai.target = foe; }
      else if (foe && fd < 500 && !(team && t.hp > t.max * 0.6)) { ai.mode = 'flee'; ai.target = foe; }
      else if (team && world.team.hill && (ai.role === 'hill' || world.team.holder === 1 - t.team)) { ai.mode = 'hill'; ai.target = world.team.hill; }
      else {
        ai.mode = 'farm';
        let bs = -Infinity, pick = null;
        for (const s of world.shapes) { const d = Math.hypot(s.x - t.x, s.y - t.y); const sc = s.k.xp / (d + 150) - (s.k.sides === 6 && t.level < 15 ? 1 : 0); if (sc > bs) { bs = sc; pick = s; } }
        ai.target = pick;
      }
      ai.blocked = !!(ai.target && hasWalls(world) && ai.mode !== 'hill' && lineBlocked(world, t.x, t.y, ai.target.x, ai.target.y));
      // Stuck on a wall: try going round the other way for a moment.
      if (hasWalls(world)) {
        if (ai.lastX !== undefined && Math.hypot(t.x - ai.lastX, t.y - ai.lastY) < 12 && !(ai.mode === 'hill' && inHill(world, t))) { ai.side = -(ai.side || 1); ai.unstickT = 0.8; ai.wander = rand(world, 0, TAU); }
        ai.lastX = t.x; ai.lastY = t.y;
      }
      // Aim gets steadier as a bot levels up.
      const err = 0.12 * Math.max(0.25, 1 - t.level / 40);
      ai.aimErr = rand(world, -err, err);
      // Incoming fire: sidestep the closest shot that's coming our way.
      ai.dodge = 0;
      let near = 380;
      for (const s of world.shots) {
        if (s.owner === t) continue;
        const rx = t.x - s.x, ry = t.y - s.y, d = Math.hypot(rx, ry);
        if (d > near) continue;
        const v = Math.hypot(s.vx, s.vy) || 1;
        const along = (rx * s.vx + ry * s.vy) / v;                 // > 0: heading our way
        const miss = Math.abs(rx * s.vy - ry * s.vx) / v;           // how wide it would pass
        if (along > 0 && miss < radius(t) + s.r + 18) { near = d; ai.dodge = (rx * s.vy - ry * s.vx) >= 0 ? 1 : -1; ai.dodgeX = -s.vy / v; ai.dodgeY = s.vx / v; }
      }
    }
    const tg = ai.target && (ai.target.alive !== false) && !ai.target.dead ? ai.target : null;
    let mx = 0, my = 0;
    if (tg) {
      const dx = tg.x - t.x, dy = tg.y - t.y, d = Math.hypot(dx, dy) || 1;
      const lead = d / shotSpeed(t);
      t.a += angDiff(Math.atan2(tg.y + (tg.vy || 0) * lead - t.y, tg.x + (tg.vx || 0) * lead - t.x) + ai.aimErr, t.a) * Math.min(1, dt * 7);
      const want = ai.mode === 'fight' ? Math.min(kit.range, reach * 0.8) : ai.mode === 'flee' ? 99999 : ai.mode === 'hill' ? (tg.r || 100) * 0.45 : 160;
      const dir = ai.mode === 'flee' ? -1 : d > want ? 1 : d < want * 0.7 ? -1 : 0;
      mx = dx / d * dir; my = dy / d * dir;
      if (ai.mode !== 'flee' && ai.mode !== 'hill') { const s = Math.sin(world.time * 1.3 + ai.wander) * 0.7; mx += -dy / d * s; my += dx / d * s; }
      const inRange = d < (ai.mode === 'farm' ? 520 * (T(t).range || 1) : reach);
      if (ai.mode !== 'hill' && !ai.blocked && (ai.mode !== 'flee' || d < reach)) if (Math.abs(angDiff(Math.atan2(dy, dx), t.a)) < 0.3 && inRange) fire(world, t);
    } else {
      mx = Math.cos(ai.wander); my = Math.sin(ai.wander);
      ai.wander += rand(world, -0.5, 0.5) * dt;
    }
    if (ai.dodge && ai.mode !== 'farm') { mx += ai.dodgeX * ai.dodge * 1.6; my += ai.dodgeY * ai.dodge * 1.6; }
    // Keep off the walls, where a tank is easy to pin.
    const m = 140, ww = world.w || AW, wh = world.h || AH;
    if (t.x < m) mx += 1; else if (t.x > ww - m) mx -= 1;
    if (t.y < m) my += 1; else if (t.y > wh - m) my -= 1;
    if (hasWalls(world)) {
      if (ai.unstickT > 0) { ai.unstickT -= dt; mx = Math.cos(ai.wander); my = Math.sin(ai.wander); }
      return steer(world, t, mx, my);
    }
    return { mx, my };
  }

  function drive(world, t, mx, my, dt) {
    const m = Math.hypot(mx, my);
    const sp = moveSpeed(t) * (world.map ? zoneAt(world, t.x, t.y) : 1);
    if (m > 0) { t.vx += mx / m * sp * 5 * dt; t.vy += my / m * sp * 5 * dt; }
    const v = Math.hypot(t.vx, t.vy);
    if (v > sp) { t.vx *= sp / v; t.vy *= sp / v; }
    t.vx *= 1 - 3 * dt; t.vy *= 1 - 3 * dt;
    const r = radius(t);
    t.x = clamp(t.x + t.vx * dt, r, (world.w || AW) - r);
    t.y = clamp(t.y + t.vy * dt, r, (world.h || AH) - r);
    if (hasWalls(world)) pushOut(world, t, r);
  }

  function respawnBot(world, t) {
    if (world.team) return teamRespawn(world, t);
    // Back with a fraction of what it had, so the arena keeps some strong rivals.
    const keep = Math.floor(t.xp * 0.3);
    Object.assign(t, { xp: 0, level: 1, points: 0, stats: freshStats(), turret: 'basic', alive: true, vx: 0, vy: 0 });
    t.max = maxHp(t); t.hp = t.max;
    place(world, t);
    gainXp(world, t, keep);
    t.hp = t.max;
  }

  // Body damage when two tanks bump: Ram hits harder and also braces you against the knock.
  const bump = (from, to) => (6 + from.stats.ram * 12) * (1 - to.stats.ram * 0.07);

  // ---------- Arenas and terrain ----------
  // Team arenas are TW x TH, smaller than the free-for-all field. Each layout is mirrored
  // left-right so neither team's side is better (team 0 starts on the left). Terrain:
  //   walls: block tanks, shots and shapes      bushes: hide a tank from enemies further than
  //   boost pads: faster (BOOST)                 BUSH_SEE away, until it fires or is hit
  //   mud: slower (MUD)
  // Every arena has a hill in the middle: the capture point of a team round.
  const TW = 2800, TH = 1800, BUSH_SEE = 240, REVEAL = 1.2, BOOST = 1.45, MUD = 0.6;
  const TEAM_RESPAWN = 4, SPAWN_SAFE = 2.5, HILL_TIME = 4, HILL_R = 170;
  const flipRect = o => ({ ...o, x: TW - o.x - o.w });
  const flipCirc = o => ({ ...o, x: TW - o.x });
  // half: the left side's pieces (mirrored onto the right); mid: pieces on the centre line.
  function arena(id, name, desc, look, half = {}, mid = {}) {
    const both = (k, flip) => [...(half[k] || []), ...(half[k] || []).map(flip), ...(mid[k] || [])];
    return { id, name, desc, look, w: TW, h: TH, walls: both('walls', flipRect), bushes: both('bushes', flipCirc),
      zones: both('zones', flipRect), hill: { x: TW / 2, y: TH / 2, r: HILL_R }, bases: [{ x: 230, y: TH / 2 }, { x: TW - 230, y: TH / 2 }] };
  }
  const MAPS = {
    field: arena('field', 'Open Field', 'No cover anywhere. Pure aim and nerve.', { ground: '#d8dde6', line: 'rgba(80,90,110,0.12)' }),
    meadow: arena('meadow', 'Bramble Meadow', 'Thick bushes to hide in and a few stone walls.', { ground: '#d5e6c8', line: 'rgba(60,100,50,0.12)' }, {
      walls: [{ x: 620, y: 380, w: 60, h: 300 }, { x: 620, y: 1120, w: 60, h: 300 }, { x: 990, y: 840, w: 120, h: 120 }],
      bushes: [{ x: 430, y: 260, r: 110 }, { x: 430, y: 1540, r: 110 }, { x: 860, y: 620, r: 125 }, { x: 860, y: 1180, r: 125 }, { x: 1150, y: 300, r: 130 }, { x: 1150, y: 1500, r: 130 }],
      zones: [{ x: 300, y: 820, w: 200, h: 160, k: 'mud' }],
    }, { bushes: [{ x: TW / 2, y: 420, r: 125 }, { x: TW / 2, y: 1380, r: 125 }] }),
    citadel: arena('citadel', 'Citadel', 'A walled keep round the hill; boost lanes run outside.', { ground: '#e2dccf', line: 'rgba(110,90,60,0.12)' }, {
      walls: [{ x: 950, y: 550, w: 50, h: 250 }, { x: 950, y: 1000, w: 50, h: 250 }, { x: 950, y: 550, w: 350, h: 50 }, { x: 950, y: 1200, w: 350, h: 50 },
        { x: 560, y: 300, w: 160, h: 50 }, { x: 560, y: 1450, w: 160, h: 50 }],
      bushes: [{ x: 1110, y: 700, r: 70 }, { x: 1110, y: 1100, r: 70 }, { x: 620, y: 900, r: 110 }],
      zones: [{ x: 300, y: 110, w: 1100, h: 110, k: 'boost' }, { x: 300, y: 1580, w: 1100, h: 110, k: 'boost' }],
    }),
    speedway: arena('speedway', 'Speedway', 'Boost strips and pillars. The hill sits in mud.', { ground: '#d9dbe4', line: 'rgba(70,70,110,0.12)' }, {
      walls: [{ x: 700, y: 820, w: 80, h: 160 }, { x: 1000, y: 590, w: 90, h: 90 }, { x: 1000, y: 1120, w: 90, h: 90 }, { x: 500, y: 140, w: 60, h: 180 }, { x: 500, y: 1480, w: 60, h: 180 }],
      bushes: [{ x: 200, y: 170, r: 120 }, { x: 200, y: 1630, r: 120 }, { x: 1230, y: 220, r: 105 }, { x: 1230, y: 1580, r: 105 }],
      zones: [{ x: 350, y: 390, w: 1050, h: 120, k: 'boost' }, { x: 350, y: 1290, w: 1050, h: 120, k: 'boost' }],
    }, { zones: [{ x: TW / 2 - 230, y: TH / 2 - 230, w: 460, h: 460, k: 'mud' }] }),
    canyon: arena('canyon', 'Canyon Run', 'Two long ridges split the field; the middle lane is muddy.', { ground: '#e6d6c3', line: 'rgba(120,80,40,0.12)' }, {
      walls: [{ x: 350, y: 560, w: 350, h: 50 }, { x: 880, y: 560, w: 370, h: 50 }, { x: 350, y: 1190, w: 350, h: 50 }, { x: 880, y: 1190, w: 370, h: 50 }],
      bushes: [{ x: 790, y: 480, r: 90 }, { x: 790, y: 1320, r: 90 }],
      zones: [{ x: 450, y: 760, w: 500, h: 280, k: 'mud' }, { x: 400, y: 180, w: 1000, h: 100, k: 'boost' }, { x: 400, y: 1520, w: 1000, h: 100, k: 'boost' }],
    }, { bushes: [{ x: TW / 2, y: 300, r: 120 }, { x: TW / 2, y: 1500, r: 120 }] }),
  };
  const MAP_IDS = Object.keys(MAPS);

  const hasWalls = world => !!(world.map && world.map.walls.length);
  // Is a circle (r 0: a point) at x, y inside any wall?
  function pointBlocked(world, x, y, r) {
    for (const b of world.map.walls) {
      const cx = clamp(x, b.x, b.x + b.w), cy = clamp(y, b.y, b.y + b.h);
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) return true;
    }
    return false;
  }
  // Push a circle out of the walls, keeping the speed along the wall (so tanks slide round corners).
  function pushOut(world, o, r) {
    for (const b of world.map.walls) {
      const cx = clamp(o.x, b.x, b.x + b.w), cy = clamp(o.y, b.y, b.y + b.h);
      let dx = o.x - cx, dy = o.y - cy, d2 = dx * dx + dy * dy;
      if (d2 >= r * r) continue;
      let nx, ny, pen;
      if (d2 > 1e-9) { const d = Math.sqrt(d2); nx = dx / d; ny = dy / d; pen = r - d; }
      else {
        // Centre inside the wall: out through the nearest side.
        const l = o.x - b.x, rr = b.x + b.w - o.x, t = o.y - b.y, bt = b.y + b.h - o.y, m = Math.min(l, rr, t, bt);
        if (m === l) { nx = -1; ny = 0; } else if (m === rr) { nx = 1; ny = 0; } else if (m === t) { nx = 0; ny = -1; } else { nx = 0; ny = 1; }
        pen = m + r;
      }
      o.x += nx * pen; o.y += ny * pen;
      const vn = o.vx * nx + o.vy * ny;
      if (vn < 0) { o.vx -= nx * vn; o.vy -= ny * vn; }
    }
  }
  // Does the segment cross a wall? (slab test)
  function lineBlocked(world, x1, y1, x2, y2) {
    if (!hasWalls(world)) return false;
    const dx = x2 - x1, dy = y2 - y1;
    for (const b of world.map.walls) {
      let t0 = 0, t1 = 1, ok = true;
      for (const [p, d, lo, hi] of [[x1, dx, b.x, b.x + b.w], [y1, dy, b.y, b.y + b.h]]) {
        if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) { ok = false; break; } continue; }
        let a = (lo - p) / d, c = (hi - p) / d;
        if (a > c) [a, c] = [c, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, c);
        if (t0 > t1) { ok = false; break; }
      }
      if (ok) return true;
    }
    return false;
  }
  // Speed factor of the ground under x, y.
  function zoneAt(world, x, y) {
    for (const z of world.map.zones) if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return z.k === 'boost' ? BOOST : MUD;
    return 1;
  }
  function inBush(world, x, y) {
    if (!world.map) return null;
    for (const b of world.map.bushes) if ((x - b.x) ** 2 + (y - b.y) ** 2 < b.r * b.r) return b;
    return null;
  }
  // Is tank t hidden from viewer? (in a bush, not firing, not a teammate, not too close)
  function hiddenFrom(world, t, viewer) {
    if (!world.map || !world.map.bushes.length || t === viewer) return false;
    if (t.revealUntil > world.time) return false;
    if (viewer && viewer.team !== undefined && viewer.team === t.team) return false;
    if (!inBush(world, t.x, t.y)) return false;
    return !viewer || Math.hypot(viewer.x - t.x, viewer.y - t.y) > BUSH_SEE;
  }
  const inHill = (world, t) => { const h = world.team && world.team.hill; return !!h && Math.hypot(t.x - h.x, t.y - h.y) < h.r; };
  // A bot's wanted direction, bent round any wall just ahead.
  function steer(world, t, mx, my) {
    const m = Math.hypot(mx, my);
    if (!m) return { mx, my };
    const r = radius(t) + 10, a0 = Math.atan2(my, mx), side = t.ai && t.ai.side || 1;
    for (const da of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3]) {
      const a = a0 + da * side;
      if (!pointBlocked(world, t.x + Math.cos(a) * 75, t.y + Math.sin(a) * 75, r)) return { mx: Math.cos(a) * m, my: Math.sin(a) * m };
    }
    return { mx, my };
  }

  // ---------- Team rounds ----------
  // Two teams; score a point per enemy destroyed and a point for every HILL_TIME seconds your team
  // holds the hill alone. First to `goal`, or the most when the clock runs out, wins.
  function setupTeams(world, { goal = 20, time = 300 } = {}) {
    const m = world.map;
    world.team = { score: [0, 0], goal, timeLeft: time, hill: m ? { ...m.hill } : { x: (world.w || AW) / 2, y: (world.h || AH) / 2, r: HILL_R },
      bases: m ? m.bases : [{ x: 230, y: (world.h || AH) / 2 }, { x: (world.w || AW) - 230, y: (world.h || AH) / 2 }], cap: [0, 0], holder: -1, inHill: [0, 0], winner: null };
    return world.team;
  }
  // Put a tank on a team (bots get a job: about half go for the hill, the rest hunt and farm).
  function setTeam(world, t, k, i = 0) {
    t.team = k; t.kills = 0; t.deaths = 0;
    if (t.ai) t.ai.role = i % 2 === 0 ? 'hill' : 'fight';
  }
  function teamRespawn(world, t) {
    const b = world.team.bases[t.team] || { x: 200, y: 200 };
    t.alive = true; t.vx = t.vy = 0; t.max = maxHp(t); t.hp = t.max;
    for (let k = 0; k < 12; k++) {
      t.x = b.x + rand(world, -110, 110); t.y = b.y + rand(world, -330, 330);
      if (!hasWalls(world) || !pointBlocked(world, t.x, t.y, radius(t) + 6)) break;
    }
    t.a = t.team === 0 ? 0 : Math.PI;
    t.spawnSafe = world.time + SPAWN_SAFE;
    if (t.ai) { t.ai.target = null; t.ai.thinkT = 0; }
  }
  function teamScore(world, k, why, by) {
    const tm = world.team;
    if (tm.winner !== null) return;
    tm.score[k]++;
    world.events.push({ type: 'teamScore', team: k, why, by });
    if (tm.score[k] >= tm.goal) { tm.winner = k; world.events.push({ type: 'teamWin', team: k }); }
  }
  function teamStep(world, dt) {
    const tm = world.team;
    if (tm.winner !== null) return;
    tm.timeLeft -= dt;
    if (tm.timeLeft <= 0) {
      tm.timeLeft = 0;
      tm.winner = tm.score[0] === tm.score[1] ? -1 : tm.score[0] > tm.score[1] ? 0 : 1;
      world.events.push({ type: 'teamWin', team: tm.winner });
      return;
    }
    const n = tm.inHill; n[0] = n[1] = 0;
    for (const t of world.tanks) if (t.alive && (t.team === 0 || t.team === 1) && inHill(world, t)) n[t.team]++;
    const only = n[0] && !n[1] ? 0 : n[1] && !n[0] ? 1 : -1;
    if (only >= 0) {
      if (tm.holder !== only) world.events.push({ type: 'hillTaken', team: only });
      tm.holder = only;
      tm.cap[only] += dt * Math.min(1.5, 0.75 + 0.25 * n[only]);   // more tanks, a little faster
      tm.cap[1 - only] = Math.max(0, tm.cap[1 - only] - dt * 2);
      if (tm.cap[only] >= HILL_TIME) { tm.cap[only] = 0; teamScore(world, only, 'hill'); }
    } else if (!n[0] && !n[1]) { tm.cap[0] = Math.max(0, tm.cap[0] - dt * 0.5); tm.cap[1] = Math.max(0, tm.cap[1] - dt * 0.5); }
  }

  // ---------- One tick ----------

  // controls: Map<tank, { mx, my, aim, fire }>. Callers smooth turret angle (t.a) themselves;
  // step never writes t.a for a controlled tank and ignores `aim`.
  function step(world, dt, controls, opts = {}) {
    const spawnShapes = opts.spawnShapes !== false;
    world.time += dt;
    const tanks = world.tanks;
    for (const t of tanks) {
      if (t.remote) continue;
      if (!t.alive) {
        if (t.bot && !(controls && controls.has(t))) { t.respawnT -= dt; if (t.respawnT <= 0) respawnBot(world, t); }
        continue;
      }
      const c = controls && controls.get(t);
      if (c) {
        drive(world, t, c.mx || 0, c.my || 0, dt);
        if (c.fire) fire(world, t);
      } else if (t.bot) {
        const b = botControl(world, t, dt, opts);
        drive(world, t, b.mx, b.my, dt);
      }
      t.reload = Math.max(0, t.reload - dt);
      t.hitT = Math.max(0, t.hitT - dt);
      t.recoilT = Math.max(0, t.recoilT - dt);
      t.regenT += dt;
      if (t.regenT > 5 - t.stats.repair * 0.4) t.hp = Math.min(t.max, t.hp + (2 + t.stats.repair * 2.2) * dt);
    }
    // Shots.
    for (const s of world.shots) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      if (s.x < 0 || s.y < 0 || s.x > (world.w || AW) || s.y > (world.h || AH)) s.life = 0;
      if (s.life > 0 && hasWalls(world) && pointBlocked(world, s.x, s.y, 0)) { s.life = 0; world.events.push({ type: 'wallHit', x: s.x - s.vx * dt * 0.5, y: s.y - s.vy * dt * 0.5, color: s.color }); }
      if (s.life <= 0) continue;
      for (const sh of world.shapes) {
        if (sh.dead || Math.hypot(sh.x - s.x, sh.y - s.y) > sh.r + s.r) continue;
        // A piercing shot hits each thing once (it used to hit again every frame it overlapped).
        if (s.hits) { if (s.hits.includes(sh)) continue; s.hits.push(sh); }
        // The other player's shots only knock shapes about here; their machine sends the damage.
        if (!s.owner.remote) damage(world, sh, s.dmg, s.owner);
        sh.hitT = 0.08;
        sh.vx += s.vx * 0.02; sh.vy += s.vy * 0.02;
        if (--s.pierce <= 0) { s.life = 0; break; }
      }
      if (s.life <= 0) continue;
      for (const t of tanks) {
        if (t === s.owner || !t.alive || t.shield > 0 || Math.hypot(t.x - s.x, t.y - s.y) > radius(t) + s.r) continue;
        if (t.team !== undefined && t.team === s.owner.team) continue;   // through teammates
        if (s.hits) { if (s.hits.includes(t)) continue; s.hits.push(t); }
        damage(world, t, s.dmg, s.owner, s);
        if (--s.pierce <= 0) { s.life = 0; break; }
      }
    }
    world.shots = world.shots.filter(s => s.life > 0);
    // Shapes drift and spin; bodies bump.
    for (const sh of world.shapes) {
      sh.drift += dt * 0.2;
      sh.vx += Math.cos(sh.drift) * 4 * dt; sh.vy += Math.sin(sh.drift) * 4 * dt;
      sh.vx *= 1 - 2 * dt; sh.vy *= 1 - 2 * dt;
      sh.x = clamp(sh.x + sh.vx * dt, sh.r, (world.w || AW) - sh.r); sh.y = clamp(sh.y + sh.vy * dt, sh.r, (world.h || AH) - sh.r);
      if (hasWalls(world)) pushOut(world, sh, sh.r);
      sh.a += sh.spin * dt;
      sh.hitT = Math.max(0, sh.hitT - dt);
      // Live guest: ease toward where the host says the shape is.
      if (sh.tx !== undefined) { const k = Math.min(1, dt * 3); sh.x += (sh.tx - sh.x) * k; sh.y += (sh.ty - sh.y) * k; }
      for (const t of tanks) {
        if (!t.alive || t.remote) continue;
        const dx = sh.x - t.x, dy = sh.y - t.y, d = Math.hypot(dx, dy), min = sh.r + radius(t);
        if (d >= min || d === 0) continue;
        const nx = dx / d, ny = dy / d;
        sh.vx += nx * 140; sh.vy += ny * 140; t.vx -= nx * 70; t.vy -= ny * 70;
        damage(world, sh, 4 + t.stats.ram * 4, t);
        damage(world, t, sh.k.sides === 3 ? 6 : 3, null);
      }
    }
    world.shapes = world.shapes.filter(s => !s.dead);
    if (spawnShapes) while (world.shapes.length < world.shapeTarget) spawnShape(world);
    // Tanks ramming tanks.
    for (let i = 0; i < tanks.length; i++) for (let j = i + 1; j < tanks.length; j++) {
      const a = tanks[i], b = tanks[j];
      if (!a.alive || !b.alive) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = radius(a) + radius(b);
      if (d >= min || d === 0) continue;
      const nx = dx / d, ny = dy / d;
      // Live: only our own side of a bump (the other player's machine does theirs).
      if (!a.remote) { a.vx -= nx * 200; a.vy -= ny * 200; damage(world, a, bump(b, a), b); }
      if (!b.remote) { b.vx += nx * 200; b.vy += ny * 200; damage(world, b, bump(a, b), a); }
    }
    if (world.team && opts.teamRules !== false) teamStep(world, dt);
    // Delayed barrels.
    if (world.pending.length) {
      const due = world.pending.filter(p => world.time >= p.at);
      if (due.length) {
        world.pending = world.pending.filter(p => world.time < p.at);
        for (const p of due) p.fn();
      }
    }
  }

  const api = { GRACE, BULLY_GAP, GRUDGE, giveGrace, AW, AH, MID_W, MID_H, KITS, STATS, MAX_STAT, TURRETS, SHAPE_KINDS, xpFor, LEVEL_CAP,
    maxHp, moveSpeed, reloadTime, shotDamage, shotSpeed, shotRange, radius,
    createWorld, makeTank, makeShape, killShape, place, gainXp, spend, botSpend, setTurret, fire, damage, drive, botControl, respawnBot, spawnShape, step,
    // Arenas and team rounds.
    MAPS, MAP_IDS, BUSH_SEE, BOOST, MUD, HILL_TIME, TEAM_RESPAWN, pointBlocked, lineBlocked, zoneAt, inBush, hiddenFrom, inHill,
    setupTeams, setTeam, teamRespawn, teamStep };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TankCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
