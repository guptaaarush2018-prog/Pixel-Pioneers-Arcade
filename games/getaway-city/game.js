/* Getaway City: an open-world city, in 3D with a chase camera or top-down (Classic view). Walk or take any car, run heists and escape the
   police, drive taxi fares and pizza runs, race checkpoints, hit stunt ramps and hunt hidden
   packages. Cash buys faster cars and perks. Progress saves; the score is lifetime earnings.
   Walk into front doors to burgle houses and hold up shops (each is its own area: the city pauses
   while you're inside), ride the subway, run courier, tow and car-boosting jobs, and follow the
   fourteen-chapter story from Vinnie's Diner. Guns only stop cars: nobody gets hurt, and pedestrians
   always dive out of the way. Public lobbies put up to 8 players in the same city.
   Dot's Back Alley hands out Shady Deliveries (mystery crates, some of them "hot") paid in cash,
   consumables and rep; you can pick up and throw crates, cans and cones; and a stats sheet (Speed,
   Strength, Stamina, Toughness) grows with rep and rare finds.
   Act 2: properties pay rent into a till; the story carries on by ferry to Port Sol (an island
   city with its own map, heists and jobs) and by rocket to the Moon (low gravity, no police).
   Each world is its own seeded map: travelling saves and reloads into the other one. Online PvP
   is opt-in: wanted players carry bounties, and you can go on duty as a player cop. */
(() => {
  const ID = 'getaway-city';
  const W = 960, H = 540;
  const B = 360, R = 90, P = B + R, N = 16;          // block size, road width, pitch, blocks per side
  const WORLD = N * P + R;
  const MAX_STARS = 8;                               // the wanted scale runs all the way to eight
  const SAVE_KEY = 'getaway:save';
  const TAU = Math.PI * 2;
  const LANE = 23;

  const canvas = document.getElementById('game');
  const ctx2d = Arcade.setupCanvas(canvas, W, H);
  let ctx = ctx2d;            // the 2D canvas in Classic view, the HUD layer over WebGL in 3D
  const overlayEl = document.getElementById('overlay');
  const ui = Arcade.overlay(overlayEl);
  const $ = id => document.getElementById(id);
  const { shade } = Gfx;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const money = n => '$' + Math.floor(n).toLocaleString();
  const roadC = i => i * P + R / 2;                  // centre line of road i
  const blockX = b => b * P + R;                      // left (or top) edge of block b

  // ---------- City layout (seeded, so it's the same city every visit) ----------

  // ---------- Worlds: the city, Port Sol (by ferry) and the Moon (by rocket) ----------
  // Each world is its own seeded map with its own landmarks, colours and rules. Travelling saves,
  // then reloads the page into the other world (the save's "world" field picks which one loads).
  const WORLDS = {
    city: { id: 'city', name: 'Getaway City', seed: 20261118, pkgs: 120, ramps: 30, pkgName: 'package', pkgIcon: '📦' },
    port: { id: 'port', name: 'Port Sol', seed: 20261205, pkgs: 60, ramps: 24, pkgName: 'seashell', pkgIcon: '🐚' },
    moon: { id: 'moon', name: 'the Moon', seed: 19690720, pkgs: 40, ramps: 36, pkgName: 'moon rock', pkgIcon: '🌑', noPolice: true, gravity: 0.3, park: 0.28 },
  };
  const PLACES = GC_EXPANSION.PLACES;
  for (const [id, x] of Object.entries(PLACES)) {
    WORLDS[id] = { id, name: x.name, seed: x.seed, pkgs: x.moon ? 40 : 50, ramps: x.moon ? 34 : 24, pkgName: x.moon ? 'crystal' : 'souvenir', pkgIcon: x.moon ? '💠' : '🎁', noPolice: x.noPolice, gravity: x.gravity, park: x.park };
  }
  const WORLD_ID = (() => { const raw = Arcade.load(SAVE_KEY, null); return raw && WORLDS[raw.world] ? raw.world : 'city'; })();
  const WD = WORLDS[WORLD_ID];
  const X = PLACES[WORLD_ID];                   // an expansion place, or undefined for the first three
  const ON_MOON = WORLD_ID === 'moon' || !!(X && X.moon);
  const isMoon = id => id === 'moon' || !!(PLACES[id] && PLACES[id].moon);
  // How each place looks and polices itself. The first three are set here, the rest in expansion.js.
  const STYLE = X || {
    city: { icon: '🌆', police: { name: 'Police', color: '#eceff1', speed: 1, count: 1, riot: 6, heli: 4, search: 1 }, props: 'hydrant', weather: 'showers', peds: 120 },
    port: { icon: '🏝️', police: { name: 'Harbor Police', color: '#29b6f6', speed: 1, count: 1, riot: 6, heli: 4, search: 1 }, props: 'palm', weather: 'petals', peds: 110 },
    moon: { icon: '🌑', police: { name: 'Lunar Security', color: '#eceff1', speed: 1, count: 1, riot: 6, heli: 4, search: 1 }, props: 'beacon', weather: 'stars', peds: 25 },
  }[WORLD_ID];
  const POLICE = STYLE.police;
  // Ground, water and sky colours per world (Classic view tiles and the 3D city mesh share them).
  const BASE_THEME = {
    city: { road: '#41474f', road3: [0.27, 0.29, 0.32], line: '#e8c547', curb: '#9aa0a6', walk: '#b9bec4', park: '#5fa35a', yard: '#79b26a', lot: '#4a5058', works: '#8e8a80', plaza: '#a3a8ae', path: '#d7c79e', pond: '#3d8fd1', rim: '#cfd8dc', sea: '#2f6f9f', quay: '#7d8288', drive: '#a8a8a8', fogDay: [0.6, 0.76, 0.92], fogNight: [0.05, 0.07, 0.17] },
    port: { road: '#4b4a52', road3: [0.3, 0.3, 0.33], line: '#fafafa', curb: '#c9b99a', walk: '#efe2c4', park: '#4caf50', yard: '#9ccc65', lot: '#5b5a60', works: '#9e8e7a', plaza: '#e6d3a8', path: '#f5deb3', pond: '#26c6da', rim: '#fff3e0', sea: '#1aa3c4', quay: '#d7c49e', drive: '#d8c8a8', fogDay: [0.66, 0.85, 0.95], fogNight: [0.06, 0.08, 0.2] },
    moon: { road: '#5d5f63', road3: [0.36, 0.37, 0.39], line: '#90caf9', curb: '#7d7f83', walk: '#9ea1a6', park: '#6e7075', yard: '#8a8c90', lot: '#54565a', works: '#76787c', plaza: '#8f9296', path: '#a7aaae', pond: '#3a3c40', rim: '#b0b3b8', sea: '#1b1c20', quay: '#606266', drive: '#8a8c90', fogDay: [0.02, 0.02, 0.05], fogNight: [0.02, 0.02, 0.05] },
  }[WORLD_ID];
  const LOOK = X ? { ...{ road: '#41474f', road3: [0.27, 0.29, 0.32], line: '#e8c547', curb: '#9aa0a6', walk: '#b9bec4', park: '#5fa35a', yard: '#79b26a', lot: '#4a5058', works: '#8e8a80', plaza: '#a3a8ae', path: '#d7c79e', pond: '#3d8fd1', rim: '#cfd8dc', sea: '#2f6f9f', quay: '#7d8288', drive: '#a8a8a8' }, ...X.theme } : BASE_THEME;
  const THEME = LOOK;

  const rng = Gfx.rng(WD.seed);
  const rr = (a, b) => a + rng() * (b - a);
  const blocks = [];      // [bx][by] -> { kind, buildings, trees }
  const CENTER = (N - 1) / 2;

  // Landmarks by block: each has a marker on the sidewalk on the block's south edge.
  const CITY_LANDMARKS = {
    '4,11': { kind: 'hideout', name: 'Hideout', color: '#7c4dff', icon: '🏠' },
    '11,2': { kind: 'police', name: 'Police HQ', color: '#1e88e5', icon: '🚓' },
    '12,11': { kind: 'paint', name: 'Spray Shop', color: '#26c6da', icon: '🎨' },
    '2,4': { kind: 'paint', name: 'Spray Shop', color: '#26c6da', icon: '🎨' },
    '9,12': { kind: 'dealer', name: 'Car Dealer', color: '#ffb300', icon: '🚗' },
    '5,2': { kind: 'pizza', name: 'Pizza Pronto', color: '#ff7043', icon: '🍕' },
    '7,11': { kind: 'taxi', name: 'Taxi Stand', color: '#fdd835', icon: '🚕' },
    '1,7': { kind: 'race', name: 'Street Race', color: '#eeeeee', icon: '🏁' },
    '11,7': { kind: 'heist', heist: 0, name: 'Corner Store', color: '#ef5350', icon: '💼' },
    '9,9': { kind: 'heist', heist: 1, name: 'Jewel Box', color: '#ef5350', icon: '💎' },
    '13,4': { kind: 'heist', heist: 2, name: 'Gold Depot', color: '#ef5350', icon: '🥇' },
    '8,5': { kind: 'heist', heist: 3, name: 'City Bank', color: '#ef5350', icon: '🏦' },
    '13,12': { kind: 'heist', heist: 4, name: 'Golden Mile Casino', color: '#ef5350', icon: '🎰' },
    '1,1': { kind: 'heist', heist: 5, name: 'Airport Hangar', color: '#ef5350', icon: '✈️' },
  };
  const PORT_LANDMARKS = {
    '3,12': { kind: 'hideout', name: 'Beach Shack', color: '#7c4dff', icon: '🏠' },
    '10,3': { kind: 'police', name: 'Harbor Police', color: '#1e88e5', icon: '🚓' },
    '12,12': { kind: 'paint', name: 'Spray Shop', color: '#26c6da', icon: '🎨' },
    '4,4': { kind: 'paint', name: 'Spray Shop', color: '#26c6da', icon: '🎨' },
    '8,13': { kind: 'dealer', name: 'Car Dealer', color: '#ffb300', icon: '🚗' },
    '6,2': { kind: 'pizza', name: 'Pizza Playa', color: '#ff7043', icon: '🍕' },
    '6,10': { kind: 'taxi', name: 'Taxi Stand', color: '#fdd835', icon: '🚕' },
    '13,8': { kind: 'race', name: 'Coast Race', color: '#eeeeee', icon: '🏁' },
    '2,7': { kind: 'heist', heist: 6, name: 'Marina Yacht Vault', color: '#ef5350', icon: '🛥️' },
    '9,6': { kind: 'heist', heist: 7, name: 'Port Sol Mint', color: '#ef5350', icon: '🪙' },
    '13,2': { kind: 'heist', heist: 8, name: 'Tidewater Tower', color: '#ef5350', icon: '🏢' },
  };
  const MOON_LANDMARKS = {
    '7,8': { kind: 'hideout', name: 'Moon Base', color: '#7c4dff', icon: '🏠' },
    '9,8': { kind: 'police', name: 'Lunar Security', color: '#1e88e5', icon: '🛰️' },
    '4,12': { kind: 'race', name: 'Crater Rally', color: '#eeeeee', icon: '🏁' },
  };
  // Expansion places: the same kinds of landmark, dealt onto different blocks by each one's seed.
  const SPOTS = ['2,2', '7,2', '12,2', '4,4', '10,4', '14,5', '2,6', '7,5', '12,7', '4,8', '9,8', '14,9', '1,10', '6,10', '11,10', '3,13', '8,12', '13,13', '1,14', '10,14', '6,14', '14,1', '1,1', '9,1', '5,1', '12,12', '3,11', '8,6'];
  const dealt = (() => {
    if (!X) return null;
    const r = Gfx.rng(X.seed + 7), a = [...SPOTS];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  })();
  // Heist numbers: the first nine are the originals, then each place's three in order.
  const HEIST_BASE = {};
  { let n = 9; for (const [id, x] of Object.entries(PLACES)) { HEIST_BASE[id] = n; n += x.heists.length; } }
  const named = (kind, fallback) => (X && X.places[kind]) || fallback;
  const baseLand = X && Object.fromEntries([
    { kind: 'hideout', name: named('hideout', 'Hideout'), color: '#7c4dff', icon: '🏠' },
    { kind: 'police', name: named('police', 'Police'), color: '#1e88e5', icon: ON_MOON ? '🛰️' : '🚓' },
    { kind: 'race', name: `${X.name} Race`, color: '#eeeeee', icon: '🏁' },
    ...X.heists.map((h, i) => ({ kind: 'heist', heist: HEIST_BASE[WORLD_ID] + i, name: h.name, color: '#ef5350', icon: h.icon })),
  ].map((land, i) => [dealt[i], land]));
  const LANDMARKS = baseLand || { city: CITY_LANDMARKS, port: PORT_LANDMARKS, moon: MOON_LANDMARKS }[WORLD_ID];
  // crack: seconds standing in the circle. alarm: stars when the alarm trips halfway through (0 =
  // silent). rest: minutes before the place can be hit again. Each heist needs the one before it.
  const HEISTS = [
    { name: 'Corner Store Safe', reward: 900, stars: 2, crack: 4, alarm: 0, rest: 4 },
    { name: 'Jewel Box Display', reward: 2500, stars: 3, crack: 6, alarm: 1, rest: 8 },
    { name: 'Gold Depot', reward: 6000, stars: 4, crack: 9, alarm: 2, rest: 12 },
    { name: 'City Bank Vault', reward: 15000, stars: 5, crack: 12, alarm: 3, rest: 20 },
    { name: 'Casino High Roller Cage', reward: 30000, stars: 6, crack: 14, alarm: 4, rest: 25 },
    { name: 'Airport Bullion Run', reward: 50000, stars: 7, crack: 16, alarm: 5, rest: 30 },
    // Port Sol. The first needs the Airport job done back home.
    { name: 'Marina Yacht Vault', reward: 40000, stars: 5, crack: 12, alarm: 3, rest: 20, world: 'port', after: 3 },
    { name: 'Port Sol Mint', reward: 65000, stars: 6, crack: 15, alarm: 4, rest: 25, world: 'port' },
    { name: 'Tidewater Tower Penthouse', reward: 90000, stars: 8, crack: 18, alarm: 6, rest: 35, world: 'port' },
  ];
  for (const [id, x] of Object.entries(PLACES)) HEISTS.push(...x.heists);
  const heistHere = i => (HEISTS[i].world || 'city') === WORLD_ID;
  const DROP_MIN = 1800;     // the fence's drop point is at least this far from the job

  const PALETTES = {
    city: {
      downtown: ['#5c7a99', '#6d8fb3', '#4f6d8a', '#7f97b0', '#5a6a7a', '#3f5f7f'],
      midtown: ['#b07a5a', '#c49a6c', '#9e8a7a', '#c1b59b', '#a1665e', '#8d9da6'],
      suburb: ['#e57373', '#64b5f6', '#81c784', '#ffb74d', '#ba68c8', '#f06292', '#4db6ac'],
      industrial: ['#90a4ae', '#a1887f', '#78909c', '#8d8f7a'],
    },
    // Pastel stucco and sea glass.
    port: {
      downtown: ['#4fc3f7', '#80deea', '#26a69a', '#90caf9', '#b2ebf2', '#4db6ac'],
      midtown: ['#ffcc80', '#f8bbd0', '#fff59d', '#ffab91', '#c5e1a5', '#ce93d8'],
      suburb: ['#ff8a65', '#4dd0e1', '#fff176', '#f48fb1', '#aed581', '#ffb74d', '#ffffff'],
      industrial: ['#b0bec5', '#bcaaa4', '#90a4ae', '#a1887f'],
    },
    // White habitat modules and grey hangars.
    moon: {
      downtown: ['#eceff1', '#cfd8dc', '#e0e0e0', '#b0bec5'],
      midtown: ['#f5f5f5', '#e0e0e0', '#cfd8dc', '#ffe0b2'],
      suburb: ['#eeeeee', '#e0e0e0'],
      industrial: ['#90a4ae', '#78909c', '#9e9e9e', '#b0bec5'],
    },
  }[WORLD_ID] || X.palettes;

  function district(bx, by) {
    const d = Math.max(Math.abs(bx - CENTER), Math.abs(by - CENTER));
    if (ON_MOON) return d <= 1.5 ? 'downtown' : d <= 3.5 ? 'midtown' : 'industrial';
    switch (X && X.layout) {
      case 'strip': { const k = Math.abs(bx - CENTER); return k <= 1.5 ? 'downtown' : k <= 3.5 ? 'midtown' : 'suburb'; }
      case 'coast': return by >= 13 ? 'industrial' : by >= 8 ? 'midtown' : by >= 6 && d <= 3 ? 'downtown' : 'suburb';
      case 'dense': return d <= 3.5 ? 'downtown' : d <= 6 ? 'midtown' : 'suburb';
      case 'sprawl': return d <= 2.5 ? 'midtown' : 'suburb';
      case 'works': return bx <= 4 ? 'industrial' : d <= 2 ? 'downtown' : d <= 4.5 ? 'midtown' : 'suburb';
    }
    if (WORLD_ID === 'port' && bx <= 3 && by <= 2) return 'industrial';
    if (WORLD_ID === 'city' && bx >= 11 && by <= 3) return 'industrial';
    if (d <= 2) return 'downtown';
    if (d <= 4.5) return 'midtown';
    return 'suburb';
  }

  for (let bx = 0; bx < N; bx++) {
    blocks.push([]);
    for (let by = 0; by < N; by++) {
      const x1 = blockX(bx), y1 = blockX(by), x2 = x1 + B, y2 = y1 + B;
      const land = LANDMARKS[`${bx},${by}`];
      const dist4 = district(bx, by);
      let kind = 'city';
      if (!land && ((bx === 4 && by === 4) || rng() < (WD.park || 0.1))) kind = 'park';
      else if (!land && rng() < 0.08) kind = 'lot';
      const blk = { bx, by, x1, y1, x2, y2, kind, district: dist4, land, buildings: [], trees: [] };
      const IN = 26;
      if (kind === 'park' && ON_MOON) {
        // A crater: a rim of boulders round a pit you have to drive around.
        for (let i = 0; i < 7; i++) {
          const a = rng() * TAU, x = (x1 + x2) / 2 + Math.cos(a) * rr(95, 140), y = (y1 + y2) / 2 + Math.sin(a) * rr(95, 140);
          blk.trees.push({ x, y, r: rr(8, 14), rock: true });
        }
        blk.pond = { x: (x1 + x2) / 2, y: (y1 + y2) / 2, r: rr(55, 80) };
      } else if (kind === 'park') {
        for (let i = 0; i < 16; i++) {
          const x = rr(x1 + 40, x2 - 40), y = rr(y1 + 40, y2 - 40);
          if (Math.hypot(x - (x1 + x2) / 2, y - (y1 + y2) / 2) < 70) continue;
          blk.trees.push({ x, y, r: rr(14, 22) });
        }
        blk.pond = { x: (x1 + x2) / 2, y: (y1 + y2) / 2, r: 50 };
      } else if (kind === 'lot') {
        blk.buildings.push(makeBuilding(x1 + IN, y1 + IN, x2 - IN, y1 + 120, 22, '#9e9e9e', 'shed'));
      } else if (land) {
        // Landmark: one big building at the back, open forecourt in front where the marker sits.
        const h = land.kind === 'police' ? 90 : land.kind === 'heist' && land.heist >= 3 ? 160 : 60;
        const col = ON_MOON ? (land.kind === 'hideout' ? '#e0e0e0' : '#b0bec5') : { hideout: '#5e548e', police: '#37474f', paint: '#00838f', dealer: '#f9a825', pizza: '#d84315', taxi: '#f9a825', race: '#424242', heist: '#8e5a5a' }[land.kind];
        blk.buildings.push(makeBuilding(x1 + IN, y1 + IN, x2 - IN, y2 - 150, h, col, land.kind === 'heist' && land.heist >= 3 ? 'bank' : 'flat'));
        blk.forecourt = true;
      } else {
        // Split the block into 1-4 lots with a building each.
        const split = dist4 === 'suburb' ? 3 : dist4 === 'downtown' ? (rng() < 0.4 ? 1 : 2) : 2;
        const cells = [];
        if (split === 1) cells.push([x1 + IN, y1 + IN, x2 - IN, y2 - IN]);
        else {
          const sx = x1 + B / 2, sy = y1 + B / 2;
          if (split === 2) {
            if (rng() < 0.5) cells.push([x1 + IN, y1 + IN, sx - 12, y2 - IN], [sx + 12, y1 + IN, x2 - IN, y2 - IN]);
            else cells.push([x1 + IN, y1 + IN, x2 - IN, sy - 12], [x1 + IN, sy + 12, x2 - IN, y2 - IN]);
          } else {
            for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
              cells.push([a ? sx + 14 : x1 + IN + 10, b ? sy + 14 : y1 + IN + 10, a ? x2 - IN - 10 : sx - 14, b ? y2 - IN - 10 : sy - 14]);
            }
          }
        }
        for (const [a, b, c, d] of cells) {
          const pal = PALETTES[dist4];
          const col = pal[Math.floor(rng() * pal.length)];
          let h, style;
          if (dist4 === 'downtown') { h = rr(140, 260); style = rng() < 0.3 ? 'helipad' : 'tower'; }
          else if (dist4 === 'midtown') { h = rr(60, 140); style = rng() < 0.5 ? 'garden' : 'flat'; }
          else if (dist4 === 'industrial') { h = rr(40, 70); style = 'warehouse'; }
          else { h = rr(26, 44); style = 'house'; }
          // Suburb houses are smaller than their lots, with a yard around them.
          const shrink = style === 'house' ? 22 : 0;
          blk.buildings.push(makeBuilding(a + shrink, b + shrink, c - shrink, d - shrink, h, col, style));
          if (style === 'house') blk.trees.push({ x: c - 10, y: d - 10, r: 12 });
        }
      }
      blocks[bx].push(blk);
    }
  }

  function makeBuilding(x1, y1, x2, y2, h, color, style) {
    // Low-slung modules on the Moon: nothing needs to be tall when there's no weather.
    if (ON_MOON) { h = Math.min(h, style === 'tower' || style === 'helipad' ? 90 : 50); if (style === 'garden') style = 'flat'; }
    if (X && style !== 'house') h *= X.heights;
    return { x1, y1, x2, y2, h, color, style, roof: null };
  }

  // Roof art, drawn once per building into its own small canvas.
  function roofSprite(b) {
    const w = Math.max(8, Math.round(b.x2 - b.x1)), h = Math.max(8, Math.round(b.y2 - b.y1));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const r = Gfx.rng(Math.round(b.x1 * 7 + b.y1 * 13));
    const top = shade(b.color, b.style === 'house' ? -0.05 : 0.1);
    g.fillStyle = top;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = shade(b.color, -0.25);
    g.lineWidth = 3;
    g.strokeRect(1.5, 1.5, w - 3, h - 3);
    const decorate = () => {
      const k = STYLE.roof;
      if (k === 'snow') { g.fillStyle = 'rgba(245,250,255,0.85)'; g.fillRect(3, 3, w - 6, h - 6); }
      else if (k === 'neon' || k === 'marquee') { g.strokeStyle = k === 'neon' ? (b.x1 % 2 < 1 ? '#00e5ff' : '#ff4081') : '#ffd600'; g.lineWidth = 4; g.strokeRect(4, 4, w - 8, h - 8); }
      else if (k === 'pagoda') for (let i = 0; i < 3; i++) { g.fillStyle = i % 2 ? '#c62828' : '#00695c'; g.fillRect(i * w * 0.14, i * h * 0.14, w - i * w * 0.28, h - i * h * 0.28); }
      else if (k === 'chalet') { g.fillStyle = '#5d4037'; g.fillRect(2, 2, w / 2 - 2, h - 4); g.fillStyle = '#6d4c41'; g.fillRect(w / 2, 2, w / 2 - 2, h - 4); }
      else if (k === 'smokestack') { g.fillStyle = '#3e2f2c'; g.beginPath(); g.arc(w * 0.25, h * 0.3, 9, 0, TAU); g.fill(); g.fillStyle = '#ff6d00'; g.beginPath(); g.arc(w * 0.25, h * 0.3, 4, 0, TAU); g.fill(); }
      else if (k === 'dome') { const r2 = Math.min(w, h) * 0.34; g.fillStyle = '#b3e5fc'; g.beginPath(); g.arc(w / 2, h / 2, r2, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(w / 2 - r2 * 0.3, h / 2 - r2 * 0.3, r2 * 0.3, 0, TAU); g.fill(); }
    };
    if (b.style === 'house') {
      // Gable roof: two slopes and a ridge.
      g.fillStyle = shade(b.color, -0.15);
      g.fillRect(0, h / 2, w, h / 2);
      g.fillStyle = shade(b.color, 0.25);
      g.fillRect(0, h / 2 - 2, w, 4);
      g.strokeStyle = 'rgba(0,0,0,0.12)';
      g.lineWidth = 1;
      for (let y = 4; y < h; y += 6) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      g.fillStyle = '#8d6e63';
      g.fillRect(w * 0.7, h * 0.15, 8, 8);
    } else if (b.style === 'warehouse' || b.style === 'shed') {
      g.strokeStyle = 'rgba(0,0,0,0.15)';
      g.lineWidth = 2;
      for (let x = 6; x < w; x += 10) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,0.35)';
      for (let k = 0; k < 3; k++) g.fillRect(w * (0.2 + k * 0.25), h * 0.3, 10, h * 0.4);
    } else {
      // Flat roofs: vents, AC units, a water tank, maybe a garden or a helipad.
      for (let k = 0; k < 3 + r() * 4; k++) {
        const ux = 8 + r() * (w - 30), uy = 8 + r() * (h - 30), us = 8 + r() * 12;
        g.fillStyle = 'rgba(0,0,0,0.2)';
        g.fillRect(ux + 3, uy + 3, us, us);
        g.fillStyle = shade(b.color, 0.35);
        g.fillRect(ux, uy, us, us);
        g.fillStyle = shade(b.color, -0.1);
        g.beginPath(); g.arc(ux + us / 2, uy + us / 2, us * 0.3, 0, TAU); g.fill();
      }
      if (b.style === 'garden') {
        g.fillStyle = '#66bb6a';
        g.fillRect(w * 0.15, h * 0.55, w * 0.5, h * 0.3);
        g.fillStyle = '#43a047';
        for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(w * 0.2 + r() * w * 0.4, h * 0.6 + r() * h * 0.2, 5, 0, TAU); g.fill(); }
      }
      if (b.style === 'helipad') {
        const cx = w / 2, cy = h / 2, rad = Math.min(w, h) * 0.28;
        g.fillStyle = '#455a64';
        g.beginPath(); g.arc(cx, cy, rad, 0, TAU); g.fill();
        g.strokeStyle = '#ffeb3b';
        g.lineWidth = 3;
        g.beginPath(); g.arc(cx, cy, rad - 4, 0, TAU); g.stroke();
        g.fillStyle = '#fff';
        g.font = `900 ${Math.round(rad)}px system-ui, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('H', cx, cy + 1);
      }
      if (b.style === 'bank') {
        g.fillStyle = '#ffd54f';
        g.font = '900 28px system-ui, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('$', w / 2, h / 2);
      }
    }
    decorate();
    return c;
  }

  const blockAt = (x, y) => {
    const bx = Math.floor((x - R) / P), by = Math.floor((y - R) / P);
    return bx >= 0 && by >= 0 && bx < N && by < N ? blocks[bx][by] : null;
  };
  function nearbyBlocks(x, y, fn) {
    const bx = Math.floor((x - R) / P), by = Math.floor((y - R) / P);
    for (let i = bx - 1; i <= bx + 1; i++) for (let j = by - 1; j <= by + 1; j++) if (i >= 0 && j >= 0 && i < N && j < N) fn(blocks[i][j]);
  }
  const allBlocks = blocks.flat();

  // Markers, hidden packages and stunt ramps.
  const markers = [];
  for (const blk of allBlocks) {
    if (!blk.land) continue;
    markers.push({ ...blk.land, x: (blk.x1 + blk.x2) / 2, y: blk.y2 - 60, blk });
  }
  const markerOf = kind => markers.find(m => m.kind === kind);
  const hideout = markerOf('hideout'), policeHQ = markerOf('police');

  const inBuilding = (x, y, pad = 0) => {
    const blk = blockAt(x, y);
    return !!blk && (blk.buildings.some(b => x > b.x1 - pad && x < b.x2 + pad && y > b.y1 - pad && y < b.y2 + pad) || blk.trees.some(t => Math.hypot(t.x - x, t.y - y) < t.r + pad) || (blk.pond && Math.hypot(blk.pond.x - x, blk.pond.y - y) < blk.pond.r + pad));
  };
  const packages = [];
  for (let tries = 0; packages.length < WD.pkgs && tries < 9000; tries++) {
    const blk = allBlocks[Math.floor(rng() * allBlocks.length)];
    const x = rr(blk.x1 + 12, blk.x2 - 12), y = rr(blk.y1 + 12, blk.y2 - 12);
    if (inBuilding(x, y, 16) || packages.some(p => Math.hypot(p.x - x, p.y - y) < 300) || markers.some(m => Math.hypot(m.x - x, m.y - y) < 80)) continue;
    packages.push({ id: packages.length, x, y });
  }
  const ramps = [];
  for (let tries = 0; ramps.length < WD.ramps && tries < 2000; tries++) {
    const horiz = rng() < 0.5, i = Math.floor(rng() * (N + 1)), seg = Math.floor(rng() * N);
    const along = seg * P + R + B / 2 + rr(-80, 80);
    const x = horiz ? along : roadC(i), y = horiz ? roadC(i) : along;
    if (ramps.some(r => Math.hypot(r.x - x, r.y - y) < 480)) continue;
    const dir = horiz ? (rng() < 0.5 ? 0 : Math.PI) : (rng() < 0.5 ? Math.PI / 2 : -Math.PI / 2);
    ramps.push({ id: ramps.length, x, y, a: dir });
  }

  // Race route: a loop through these intersections.
  const RACE = {
    city: [[1, 11], [1, 4], [4, 4], [4, 1], [9, 1], [9, 4], [13, 4], [13, 9], [13, 14], [9, 14], [9, 11], [5, 11], [5, 14], [1, 14]],
    // Round the coast road, then a dash through the old town.
    port: [[14, 9], [14, 15], [8, 15], [8, 12], [2, 12], [2, 15], [0, 15], [0, 1], [5, 1], [5, 5], [10, 5], [10, 1], [15, 1], [15, 9]],
    moon: [[4, 13], [1, 13], [1, 8], [3, 8], [3, 3], [8, 3], [8, 1], [14, 1], [14, 7], [11, 7], [11, 12], [14, 12], [14, 15], [4, 15]],
  }[WORLD_ID]?.map(([i, j]) => ({ x: roadC(i), y: roadC(j) })) || (() => {
    // Expansion places: a loop of their own, from their seed.
    const r = Gfx.rng(X.seed + 3), n = k => k + Math.floor(r() * 3);
    const a = n(1), b = n(6), c = n(11), d = n(1), e = n(6), f = n(11);
    const loop = [[a, d], [b, d], [b, e], [c, e], [c, f], [b, f], [a, f], [a, e]];
    return loop.map(([i, j]) => ({ x: roadC(X.seed % 2 ? i : N - i), y: roadC(j) }));
  })();
  const raceLen = RACE.reduce((t, p, k) => t + dist(p, RACE[(k + 1) % RACE.length]), 0);
  const RACE_MEDALS = [raceLen / 360, raceLen / 300, raceLen / 240];      // gold, silver, bronze seconds

  // ---------- More places to go ----------
  // Added after the original city was laid out, without touching its random stream, so the
  // streets, packages and ramps stay exactly where they were (and old saves stay valid).
  const CITY_EXTRA = [
    ['6,8', { kind: 'guns', name: 'Bullseye Guns', color: '#8d6e63', icon: '🔫' }],
    ['10,13', { kind: 'pawn', name: 'Lucky Pawn', color: '#ab47bc', icon: '💰' }],
    ['3,9', { kind: 'courier', name: 'Swift Parcel', color: '#8bc34a', icon: '📦' }],
    ['12,5', { kind: 'tow', name: 'Hook & Haul Towing', color: '#ff9800', icon: '🛻' }],
    ['14,2', { kind: 'docks', name: 'Export Docks', color: '#29b6f6', icon: '🚢' }],
    ['7,7', { kind: 'story', name: "Vinnie's Diner", color: '#ffca28', icon: '🍝' }],
    ['12,8', { kind: 'herald', name: 'City Herald', color: '#eceff1', icon: '📰' }],
    ['2,14', { kind: 'metro', name: 'Southside Station', color: '#ec407a', icon: '🚇' }],
    ['14,10', { kind: 'metro', name: 'Eastgate Station', color: '#ec407a', icon: '🚇' }],
    ['6,0', { kind: 'metro', name: 'Northpoint Station', color: '#ec407a', icon: '🚇' }],
    ['10,6', { kind: 'metro', name: 'Central Station', color: '#ec407a', icon: '🚇' }],
    ['0,9', { kind: 'metro', name: 'Westside Station', color: '#ec407a', icon: '🚇' }],
    // An empty parking lot off midtown: the shed stays, Dot works out of it.
    ['8,10', { kind: 'fixer', name: "Dot's Back Alley", color: '#b388ff', icon: '🗝️' }],
    // Act 2: property, and the ferry out to Port Sol.
    ['5,6', { kind: 'realty', name: 'Skyline Realty', color: '#00e676', icon: '🏢' }],
    ['15,1', { kind: 'ferry', name: 'Ferry Pier', color: '#4fc3f7', icon: '⛴️' }],
  ];
  const PORT_EXTRA = [
    ['5,9', { kind: 'guns', name: 'Bullseye Guns', color: '#8d6e63', icon: '🔫' }],
    ['11,10', { kind: 'pawn', name: 'Shell Pawn', color: '#ab47bc', icon: '💰' }],
    ['3,5', { kind: 'courier', name: 'Island Parcel', color: '#8bc34a', icon: '📦' }],
    ['11,5', { kind: 'tow', name: 'Seaside Towing', color: '#ff9800', icon: '🛻' }],
    ['1,1', { kind: 'docks', name: 'Cargo Docks', color: '#29b6f6', icon: '🚢' }],
    ['7,7', { kind: 'story', name: 'Lighthouse Cafe', color: '#ffca28', icon: '☕' }],
    ['0,14', { kind: 'ferry', name: 'Ferry Pier', color: '#4fc3f7', icon: '⛴️' }],
    ['14,14', { kind: 'rocket', name: 'Space Center', color: '#ff6e40', icon: '🚀' }],
    ['9,9', { kind: 'realty', name: 'Sol Realty', color: '#00e676', icon: '🏢' }],
    ['2,10', { kind: 'metro', name: 'Old Town Station', color: '#ec407a', icon: '🚇' }],
    ['12,6', { kind: 'metro', name: 'Harbor Station', color: '#ec407a', icon: '🚇' }],
    ['7,1', { kind: 'metro', name: 'Clifftop Station', color: '#ec407a', icon: '🚇' }],
  ];
  const MOON_EXTRA = [
    ['7,6', { kind: 'story', name: 'Mission Control', color: '#ffca28', icon: '📡' }],
    ['10,10', { kind: 'rocket', name: 'Launch Pad', color: '#ff6e40', icon: '🚀' }],
    ['5,7', { kind: 'courier', name: 'Lunar Post', color: '#8bc34a', icon: '📦' }],
    ['9,5', { kind: 'dealer', name: 'Rover Depot', color: '#ffb300', icon: '🚙' }],
  ];
  const casinoMark = name => ({ kind: 'casino', name, color: '#ffd600', icon: '🎲' });
  const airMark = name => ({ kind: 'airbase', name, color: '#b3e5fc', icon: '🛫' });
  CITY_EXTRA.push(['6,6', casinoMark('Lucky Star Casino')], ['0,0', airMark('Getaway Airbase')]);
  PORT_EXTRA.push(['8,8', casinoMark('Pearl Casino')], ['15,15', airMark('Port Sol Airbase')]);
  const placeExtra = () => {
    const cityKinds = [
      ['paint', 'Spray Shop', '#26c6da', '🎨'], ['paint', 'Spray Shop', '#26c6da', '🎨'], ['dealer', 'Car Dealer', '#ffb300', '🚗'],
      ['pizza', 'Food Run', '#ff7043', '🍕'], ['taxi', 'Taxi Stand', '#fdd835', '🚕'], ['guns', 'Bullseye Guns', '#8d6e63', '🔫'],
      ['pawn', 'Pawn Shop', '#ab47bc', '💰'], ['courier', 'Parcel Office', '#8bc34a', '📦'], ['tow', 'Towing Yard', '#ff9800', '🛻'],
      ['docks', 'Export Docks', '#29b6f6', '🚢'], ['metro', 'North Station', '#ec407a', '🚇'], ['metro', 'South Station', '#ec407a', '🚇'],
      ['metro', 'East Station', '#ec407a', '🚇'], ['metro', 'West Station', '#ec407a', '🚇']];
    const moonKinds = [['courier', 'Colony Post', '#8bc34a', '📦'], ['dealer', 'Rover Depot', '#ffb300', '🚙']];
    const list = (ON_MOON ? moonKinds : cityKinds).map(([kind, name, color, icon]) => ({ kind, name, color, icon }));
    list.push({ kind: 'story', name: named('story', 'Hangout'), color: '#ffca28', icon: STYLE.icon });
    if (ON_MOON) list.push({ kind: 'rocket', name: 'Launch Pad', color: '#ff6e40', icon: '🚀' });
    else list.push(airMark(`${X.name} Airbase`));
    if (X.places.casino) list.push(casinoMark(X.places.casino));
    const used = Object.keys(baseLand).length;
    return list.map((land, i) => [dealt[used + i], land]);
  };
  const NEW_LANDMARKS = { city: CITY_EXTRA, port: PORT_EXTRA, moon: MOON_EXTRA }[WORLD_ID] || placeExtra();
  const NEW_COLORS = ON_MOON ? new Proxy({}, { get: () => '#cfd8dc' }) : { guns: '#5d4037', pawn: '#6a1b9a', courier: '#558b2f', tow: '#e65100', docks: '#607d8b', story: '#c62828', herald: '#455a64', metro: '#ad1457', fixer: '#4527a0', realty: '#00695c', ferry: '#0277bd', rocket: '#eceff1', paint: '#00838f', dealer: '#f9a825', pizza: '#d84315', taxi: '#f9a825', casino: '#880e4f', airbase: '#546e7a' };
  for (const [key, land] of NEW_LANDMARKS) {
    const [bx, by] = key.split(',').map(Number);
    let blk = blocks[bx][by];
    const keepLot = land.kind === 'fixer' && blk.kind === 'lot' && !blk.land;
    // Something there already: take the nearest plain city block instead.
    if (!keepLot && (blk.land || blk.kind !== 'city')) blk = allBlocks.filter(b => !b.land && b.kind === 'city').sort((a, b) => Math.hypot(a.bx - bx, a.by - by) - Math.hypot(b.bx - bx, b.by - by))[0];
    const IN = 26;
    blk.land = land;
    if (!keepLot) {
      blk.buildings = [makeBuilding(blk.x1 + IN, blk.y1 + IN, blk.x2 - IN, blk.y2 - 150, land.kind === 'metro' ? 34 : land.kind === 'herald' ? 120 : land.kind === 'rocket' ? 150 : land.kind === 'casino' ? 130 : 56, NEW_COLORS[land.kind], land.kind === 'docks' ? 'warehouse' : 'flat')];
      blk.trees = [];
    }
    blk.forecourt = true;
    markers.push({ ...land, x: (blk.x1 + blk.x2) / 2, y: blk.y2 - 60, blk });
  }
  // A package that ended up inside a new building moves out to its forecourt.
  for (const p of packages) if (inBuilding(p.x, p.y, 4)) p.y = blockAt(p.x, p.y).y2 - 14;
  const stations = markers.filter(m => m.kind === 'metro');

  // Street furniture along the sidewalks, in each place's own style. Scenery only: you drive through.
  const scenery = [];
  {
    const prng = Gfx.rng(WD.seed + 11);
    for (const blk of allBlocks) {
      for (let k = 0; k < 6; k++) {
        const side = Math.floor(prng() * 4), f = 0.08 + prng() * 0.84, kind = prng() < 0.65 ? STYLE.props : ON_MOON ? 'beacon' : prng() < 0.5 ? 'bench' : 'cart';
        const x = side === 1 ? blk.x2 - 10 : side === 3 ? blk.x1 + 10 : blk.x1 + B * f;
        const y = side === 0 ? blk.y1 + 10 : side === 2 ? blk.y2 - 10 : blk.y1 + B * f;
        scenery.push({ x, y, kind, v: prng() });
      }
    }
  }
  // Each prop as a few boxes: [half width, bottom, top, colour, glows].
  const SCENERY = {
    hydrant: () => [[2.5, 0, 8, '#e53935'], [3.5, 5, 7, '#e53935']],
    bench: () => [[7, 3, 5, '#8d6e63'], [2, 0, 3, '#455a64']],
    cart: q => [[7, 2, 11, '#eceff1'], [10, 20, 23, q.v < 0.5 ? '#ef5350' : '#42a5f5'], [1, 11, 20, '#546e7a']],
    palm: () => [[1.8, 0, 34, '#8d6e63'], [13, 34, 37, '#43a047'], [6, 37, 41, '#66bb6a']],
    pine: () => [[2, 0, 8, '#6d4c41'], [10, 8, 18, '#2e5d3a'], [7, 18, 27, '#356b43'], [4, 27, 34, '#e8f1f8']],
    holo: q => [[1.2, 0, 16, '#37474f'], [8, 16, 30, q.v < 0.5 ? '#00e5ff' : '#ff4081', true]],
    reeds: () => [[1, 0, 14, '#7d8b3a'], [4, 0, 9, '#9aa84a']],
    rock: q => [[5 + q.v * 4, 0, 7, '#3a3032'], [3, 7, 9, '#ff6d00', true]],
    lantern: () => [[1.2, 0, 24, '#5d4037'], [5, 24, 33, '#ff5252', true]],
    barrel: q => [[4.5, 0, 12, q.v < 0.5 ? '#8d4a3a' : '#4a6a5a'], [5, 5, 7, '#37474f']],
    beacon: () => [[1, 0, 18, '#90a4ae'], [2.5, 18, 23, '#80d8ff', true]],
    crystal: q => [[3, 0, 10 + q.v * 14, '#81d4fa', true], [6, 0, 5, '#b3e5fc']],
  };
  function drawScenery(q) {
    for (const [hw, , top, color] of SCENERY[q.kind](q)) {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(q.x, q.y - Math.min(10, top * 0.2), Math.min(11, hw), 0, TAU); ctx.fill();
    }
  }

  // Doors: every suburb house can be burgled, and some midtown shops can be held up. Walking into
  // a door takes you inside (a separate area: the city stops while you're in there).
  const SHOP_NAMES = ['Quik Stop', 'Snack Shack', 'Gadget Hut', 'Donut Den', 'Corner Deli', 'Gas & Go', 'Pop Shop', 'Mini Mart'];
  const doors = [];
  {
    const drng = Gfx.rng(20261125);      // a stream of its own, so the city's stays untouched
    for (const blk of allBlocks) {
      if (blk.land || ON_MOON) continue;
      for (const b of blk.buildings) {
        const x = (b.x1 + b.x2) / 2, y = b.y2 + 7;
        if (inBuilding(x, y, 4)) continue;
        if (b.style === 'house') doors.push({ id: doors.length, kind: 'house', x, y, name: 'House' });
        else if ((b.style === 'flat' || b.style === 'garden') && blk.district === 'midtown' && b.y2 > blk.y2 - 40 && drng() < 0.3) {
          doors.push({ id: doors.length, kind: 'shop', x, y, name: SHOP_NAMES[Math.floor(drng() * SHOP_NAMES.length)] });
        }
      }
    }
  }
  // Detective Kane's house, for the story: the one farthest from the hideout.
  const kaneDoor = WORLD_ID !== 'city' ? null : doors.filter(d => d.kind === 'house').sort((a, b) => dist(b, hideout) - dist(a, hideout))[0];
  if (kaneDoor) { kaneDoor.kane = true; kaneDoor.name = "Kane's house"; }

  // ---------- Cars ----------

  //   accel px/s², max px/s, grip (sideways friction), turn rad/s, hp, mass, size
  const CARS = {
    compact: { name: 'Pip Compact', price: 0, accel: 300, max: 330, grip: 8, turn: 2.8, hp: 100, mass: 1, len: 38, wid: 20, colors: ['#e53935', '#43a047', '#1e88e5', '#fdd835', '#8e24aa', '#fb8c00'] },
    sedan: { name: 'Cruiser Sedan', price: 1500, accel: 330, max: 370, grip: 7.5, turn: 2.6, hp: 120, mass: 1.2, len: 44, wid: 22, colors: ['#546e7a', '#37474f', '#eeeeee', '#6d4c41', '#1565c0'] },
    van: { name: 'Box Van', price: 2500, accel: 220, max: 300, grip: 7, turn: 2.2, hp: 200, mass: 2, len: 52, wid: 25, colors: ['#eceff1', '#90a4ae', '#a1887f'] },
    taxi: { name: 'Cab', price: 0, accel: 320, max: 360, grip: 7.5, turn: 2.6, hp: 120, mass: 1.2, len: 44, wid: 22, colors: ['#fdd835'], hidden: true },
    muscle: { name: 'Thunder Muscle', price: 4000, accel: 470, max: 440, grip: 5.5, turn: 2.6, hp: 140, mass: 1.4, len: 46, wid: 23, colors: ['#d32f2f', '#212121', '#ff6f00'] },
    sports: { name: 'Vento Sport', price: 9000, accel: 520, max: 500, grip: 8.5, turn: 3, hp: 110, mass: 1.1, len: 44, wid: 22, colors: ['#ffeb3b', '#00e5ff', '#ff4081'] },
    beast: { name: 'Bulldog 4x4', price: 15000, accel: 420, max: 420, grip: 9, turn: 2.4, hp: 320, mass: 2.6, len: 50, wid: 28, colors: ['#33691e', '#4e342e', '#263238'] },
    super: { name: 'Zenith Hyper', price: 30000, accel: 680, max: 590, grip: 9, turn: 3.1, hp: 120, mass: 1.1, len: 46, wid: 23, colors: ['#76ff03', '#ffffff', '#ff1744', '#651fff'] },
    police: { name: 'Interceptor', price: 0, accel: 480, max: 460, grip: 8.5, turn: 2.9, hp: 180, mass: 1.5, len: 46, wid: 23, colors: ['#eceff1'], hidden: true },
    tow: { name: 'Tow Truck', price: 0, accel: 300, max: 360, grip: 8, turn: 2.3, hp: 260, mass: 2.4, len: 54, wid: 25, colors: ['#ff9800'], hidden: true },
    armored: { name: 'Armored Truck', price: 0, accel: 240, max: 330, grip: 8, turn: 2.1, hp: 520, mass: 3.2, len: 56, wid: 27, colors: ['#546e7a'], hidden: true },
    rover: { name: 'Moon Rover', price: 0, accel: 360, max: 400, grip: 6, turn: 2.7, hp: 260, mass: 1.6, len: 44, wid: 30, colors: ['#eceff1', '#ffb300', '#90caf9'], hidden: true },
    riot: { name: 'Riot Van', price: 0, accel: 380, max: 410, grip: 8, turn: 2.2, hp: 400, mass: 2.8, len: 52, wid: 26, colors: ['#263238'], hidden: true },
  };
  Object.assign(CARS, GC_EXPANSION.CARS);
  // Which cars this place's dealer sells.
  const sellsHere = id => !CARS[id].extra || CARS[id].everywhere || (STYLE.special || []).includes(id);
  const TRAFFIC = X ? X.traffic : ON_MOON ? ['rover'] : WORLD_ID === 'port' ? ['compact', 'compact', 'sports', 'sedan', 'van', 'taxi', 'beast', 'compact'] : ['compact', 'compact', 'sedan', 'sedan', 'van', 'taxi', 'muscle', 'sports'];

  // Panels on a police car contrast with its paint, so dark forces still read as police.
  const copTrim = color => (parseInt(color.slice(1, 3), 16) + parseInt(color.slice(3, 5), 16) + parseInt(color.slice(5, 7), 16) < 300 ? '#eceff1' : '#263238');
  const spriteCache = new Map();
  function carSprite(type, color) {
    const key = type + color;
    if (spriteCache.has(key)) return spriteCache.get(key);
    const T = CARS[type], L = T.len, Wd = T.wid;
    const sp = Gfx.sprite(L + 8, Wd + 8, (L + 8) / 2, (Wd + 8) / 2, c => {
      c.translate(4, 4);
      // Body (the car points right, +x).
      c.fillStyle = shade(color, -0.35);
      Gfx.roundRect(c, 0, 0, L, Wd, 6); c.fill();
      const bg = c.createLinearGradient(0, 0, 0, Wd);
      bg.addColorStop(0, shade(color, 0.25)); bg.addColorStop(0.5, color); bg.addColorStop(1, shade(color, -0.2));
      c.fillStyle = bg;
      Gfx.roundRect(c, 1, 1, L - 2, Wd - 2, 5); c.fill();
      // Cabin and glass.
      const boxy = type === 'van' || T.shape === 'van';
      const cabX = boxy ? L * 0.55 : L * 0.3, cabW = boxy ? L * 0.3 : L * 0.42;
      c.fillStyle = '#263238';
      Gfx.roundRect(c, cabX, 3, cabW, Wd - 6, 4); c.fill();
      c.fillStyle = '#80cbc4';
      c.globalAlpha = 0.85;
      Gfx.roundRect(c, cabX + cabW - 7, 4, 6, Wd - 8, 2); c.fill();
      c.globalAlpha = 0.5;
      Gfx.roundRect(c, cabX + 1, 4, 4, Wd - 8, 2); c.fill();
      c.globalAlpha = 1;
      c.fillStyle = shade(color, 0.05);
      Gfx.roundRect(c, cabX + 6, 4, Math.max(0, cabW - 14), Wd - 8, 3); c.fill();   // short cars have no roof panel
      // Lights.
      c.fillStyle = '#fff59d';
      c.fillRect(L - 3, 2, 3, 5); c.fillRect(L - 3, Wd - 7, 3, 5);
      c.fillStyle = '#e53935';
      c.fillRect(0, 2, 2, 5); c.fillRect(0, Wd - 7, 2, 5);
      if (type === 'taxi') {
        c.fillStyle = '#212121';
        c.fillRect(cabX + cabW / 2 - 4, Wd / 2 - 4, 8, 8);
        c.fillStyle = '#212121';
        for (let k = 0; k < 4; k++) c.fillRect(4 + k * 8, Wd / 2 - 1, 4, 2);
      }
      if (type === 'police') {
        c.fillStyle = copTrim(color);
        c.fillRect(2, 1, cabX - 4, Wd - 2);
        c.fillRect(cabX + cabW + 1, 1, L - cabX - cabW - 4, Wd - 2);
        c.fillStyle = copTrim(color) === '#eceff1' ? '#ffca28' : '#eceff1';
        c.fillRect(cabX + cabW / 2 - 3, 2, 6, Wd - 4);
      }
      if (type === 'armored') {
        c.fillStyle = '#ffca28';
        c.fillRect(4, Wd / 2 - 2, L - 8, 4);
      }
      if (type === 'riot') {
        c.fillStyle = '#eceff1';
        c.fillRect(3, 3, L - 6, 4);
        c.fillRect(3, Wd - 7, L - 6, 4);
        c.fillStyle = '#ffca28';
        for (let k = 0; k < 4; k++) c.fillRect(cabX + cabW + 3 + k * 5, Wd / 2 - 2, 3, 4);
      }
      if (type === 'muscle' || type === 'super') {
        c.fillStyle = 'rgba(255,255,255,0.8)';
        c.fillRect(2, Wd / 2 - 3, cabX - 2, 2); c.fillRect(2, Wd / 2 + 1, cabX - 2, 2);
        c.fillRect(cabX + cabW, Wd / 2 - 3, L - cabX - cabW - 2, 2); c.fillRect(cabX + cabW, Wd / 2 + 1, L - cabX - cabW - 2, 2);
      }
      if (type === 'beast' || type === 'rover' || T.shape === 'beast') {
        c.fillStyle = '#212121';
        for (const [x, y] of [[6, -2], [L - 14, -2], [6, Wd - 2], [L - 14, Wd - 2]]) c.fillRect(x, y, 9, 4);
      }
    });
    spriteCache.set(key, sp);
    return sp;
  }

  const cars = [];
  let carSeq = 0;      // every car gets an id, so other players can point at your cruisers
  function makeCar(type, x, y, a, role, color) {
    const T = CARS[type];
    const car = {
      nid: ++carSeq, type, T, x, y, a, vx: 0, vy: 0, z: 0, vz: 0, role, color: color || (type === 'police' ? POLICE.color : null) || T.colors[Math.floor(Math.random() * T.colors.length)],
      hp: T.hp, broken: false, smokeT: 0, stuck: 0, ai: null, siren: 0, honk: 0, flash: 0,
    };
    cars.push(car);
    return car;
  }
  const speedOf = c => Math.hypot(c.vx, c.vy);
  const fwdSpeed = c => c.vx * Math.cos(c.a) + c.vy * Math.sin(c.a);

  // ---------- Save ----------

  let s;
  // Bump this to send everyone back to chapter 1. Money, cars, guns and property are kept.
  const STORY_V = 2;
  let storyReset = false;
  function fresh() {
    return { cash: 200, lifetime: 0, owned: ['compact'], perks: { engine: 0, armor: 0, nitro: 0, scanner: 0 }, heists: 0, heistDone: [0, 0, 0, 0, 0, 0], heistNext: [0, 0, 0, 0, 0, 0], raceMedal: 3,
      fares: 0, bestFares: 0, deliveries: 0, raceBest: 0, medal: 0, pkgs: [], stunts: [], intro: false, maxStars: 0, map: N,
      bag: [], guns: {}, gun: null, story: 0, robbed: {}, items: [], holdups: 0, burgles: 0, copsDown: 0, boosts: 0, tows: 0, couriers: 0,
      // Shady Deliveries: consumables (inv), the stats sheet, unspent stat points, Dot's rep.
      inv: {}, stats: { speed: 0, strength: 0, stamina: 0, toughness: 0 }, statPts: 0, rep: 0, shady: 0, shadyHot: 0,
      // Act 2: which world you're in, where you arrived, each other world's own collections (wx),
      // properties you own and the income waiting in their till, and online PvP.
      world: 'city', arrive: null, wx: {}, props: {}, till: 0, pvp: false, pvpCop: false, bounties: 0, visited: [], mods: {}, casinoWon: 0, storyV: STORY_V, tales: {}, files: [], mini: {} };
  }
  // Packages and stunt jumps belong to a world. Away from the city, s.pkgs and s.stunts point at
  // that world's own lists (in s.wx) and the city's are kept aside, then put back for saving.
  let cityKeep = null;
  function loadSave() {
    const raw = Arcade.load(SAVE_KEY, null);
    // The city grew: packages and ramps moved, so an old save starts those collections again.
    if (raw && raw.map !== N) { raw.pkgs = []; raw.stunts = []; }
    if (raw && raw.storyV !== STORY_V) {
      storyReset = !!(raw.story || Object.values(raw.wx || {}).some(w => w.story));
      raw.story = 0; raw.items = []; raw.storyV = STORY_V;
      for (const w of Object.values(raw.wx || {})) delete w.story;
    }
    s = raw ? { ...fresh(), ...raw, perks: { ...fresh().perks, ...(raw.perks || {}) }, stats: { ...fresh().stats, ...(raw.stats || {}) } } : fresh();
    if (!Array.isArray(s.heistNext)) s.heistNext = [0, 0, 0, 0, 0, 0];
    if (!s.inv || typeof s.inv !== 'object') s.inv = {};
    while (s.heistDone.length < HEISTS.length) s.heistDone.push(0);
    while (s.heistNext.length < HEISTS.length) s.heistNext.push(0);
    if (!s.props || typeof s.props !== 'object') s.props = {};
    if (!s.wx || typeof s.wx !== 'object') s.wx = {};
    s.world = WORLD_ID;
    if (!Array.isArray(s.visited)) s.visited = [];
    if (!s.visited.includes(WORLD_ID)) s.visited.push(WORLD_ID);
    if (!s.mods || typeof s.mods !== 'object') s.mods = {};
    if (!s.tales || typeof s.tales !== 'object') s.tales = {};
    if (!Array.isArray(s.files)) s.files = [];
    if (!s.mini || typeof s.mini !== 'object') s.mini = {};
    if (WORLD_ID !== 'city') {
      const w = s.wx[WORLD_ID] = s.wx[WORLD_ID] || { pkgs: [], stunts: [] };
      cityKeep = { pkgs: s.pkgs, stunts: s.stunts };
      s.pkgs = w.pkgs; s.stunts = w.stunts;
    }
  }
  // Race records: the city's live on the save itself, the other worlds' in s.wx.
  const raceRec = () => (WORLD_ID === 'city' ? s : s.wx[WORLD_ID]);
  const saveView = () => (cityKeep ? { ...s, pkgs: cityKeep.pkgs, stunts: cityKeep.stunts } : s);
  const score = () => Math.floor(s.lifetime);
  function persist() {
    if (!s) return;
    Arcade.submitScore(ID, score());
    Arcade.dailyScore?.(score());
    Arcade.save(SAVE_KEY, saveView());
    if (WORLD_ID === 'city' && progressPct() >= 100) Arcade.flag('getaway-100');
  }
  // src (and k, for a heist or chapter): what paid, so the game server can check it. The
  // leaderboard counts only payouts the server has checked (see ledger.js).
  function earn(n, x, y, label, src, k) {
    n = Math.round(n);
    s.cash += n;
    s.lifetime += n;
    if (src) window.GCLedger?.earn(src, n, WORLD_ID, k);
    if (x !== undefined) pops.add(`${label ? label + ' ' : ''}+${money(n)}`, x, y, { color: '#9be37a', size: 20, life: 1.4, rise: 50 });
    sfx.cash();
  }

  const PERKS = [
    { id: 'engine', icon: '⚙️', name: 'Engine tune', desc: lv => `+${lv * 8}% top speed and acceleration in any car`, costs: [2000, 6000, 15000] },
    { id: 'armor', icon: '🛡️', name: 'Armor plating', desc: lv => `Cars you drive take ${lv * 20}% less damage`, costs: [1500, 5000, 12000] },
    { id: 'nitro', icon: '🔥', name: 'Nitro', desc: lv => (lv ? `Hold Shift to boost · ${2 + lv} s tank` : 'Hold Shift to boost'), costs: [4000, 8000, 16000] },
    { id: 'scanner', icon: '📻', name: 'Police scanner', desc: lv => (lv ? `Wanted stars fade ${lv * 30}% faster` : 'Wanted stars fade faster'), costs: [3000, 9000] },
  ];

  // ---------- Effects and sound ----------

  const fx = Gfx.particles(900);
  const pops = Gfx.floaters();
  const shake = Gfx.shaker();
  let audio = null, engineOsc, engineGain, sirenOsc, sirenGain;
  function ensureAudio() {
    if (audio) return;
    try {
      audio = new (window.AudioContext || window.webkitAudioContext)();
      engineOsc = audio.createOscillator(); engineOsc.type = 'sawtooth';
      const lp = audio.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
      engineGain = audio.createGain(); engineGain.gain.value = 0;
      engineOsc.connect(lp); lp.connect(engineGain); engineGain.connect(audio.destination); engineOsc.start();
      sirenOsc = audio.createOscillator(); sirenOsc.type = 'square';
      sirenGain = audio.createGain(); sirenGain.gain.value = 0;
      sirenOsc.connect(sirenGain); sirenGain.connect(audio.destination); sirenOsc.start();
    } catch { audio = null; }
  }
  addEventListener('pointerdown', ensureAudio);
  addEventListener('keydown', ensureAudio);
  const sfx = {
    cash: () => Arcade.tone({ freq: 880, to: 1320, dur: 0.12, type: 'triangle', vol: 0.05 }),
    crash: v => Arcade.tone({ freq: 120, to: 50, dur: 0.18, type: 'square', vol: Math.min(0.06, 0.015 + v / 8000) }),
    door: () => Arcade.tone({ freq: 300, to: 220, dur: 0.08, type: 'square', vol: 0.03 }),
    star: () => Arcade.tone({ freq: 500, to: 900, dur: 0.2, type: 'sawtooth', vol: 0.04 }),
    good: () => [523, 659, 784, 1047].forEach((f, i) => Arcade.tone({ freq: f, dur: 0.15, type: 'triangle', vol: 0.05, delay: i * 0.08 })),
    bad: () => Arcade.tone({ freq: 400, to: 120, dur: 0.5, type: 'sawtooth', vol: 0.05 }),
    horn: () => Arcade.tone({ freq: 392, dur: 0.15, type: 'square', vol: 0.03 }),
    pickup: () => Arcade.tone({ freq: 700, to: 1400, dur: 0.15, type: 'sine', vol: 0.05 }),
  };

  // ---------- Player ----------

  // stam: sprint stamina on foot (the Stamina stat makes the tank bigger).
  const player = { x: 0, y: 0, a: -Math.PI / 2, vx: 0, vy: 0, car: null, walk: 0, nitro: 0, stam: 100 };
  // evadeT: seconds out of sight in this chase (the police search, then give up). lastSeen: where
  // they last had eyes on you, which is where they look. heliCool: the chopper is grounded.
  let stars = 0, evadeT = 0, seen = false, bustT = 0, heli = null, mission = null, banner = null;
  let lastSeen = { x: 0, y: 0 }, heliCool = 0, copCool = 0, chaseTip = 0, tipLater = null;
  // unseenT: seconds in a row that nobody has had eyes on you (raw seconds, unlike evadeT, which
  // perks speed up). The subway wants a clean 8 of them.
  let unseenT = 0, roadblockT = 0;
  let time = 0, dayT = 0.3, mapOpen = false, inMarker = null;
  // How long you have to stay out of sight to shake them: 10.5 s at one star, 28 s at eight.
  const searchNeed = () => (8 + stars * 2.5) * POLICE.search;
  // Seconds of a cop on you before you're busted: Toughness adds to it.
  const bustNeed = () => 2.2 + stat('toughness') * 0.3;
  const HELI_HP = 260, HELI_SPEED = 300, HELI_BEAM = 150;

  const engineMul = () => 1 + s.perks.engine * 0.08;
  const nitroCap = () => (s.perks.nitro ? 2 + s.perks.nitro : 0);

  function say(text, sub = '', t = 2.6, color = '#ffffff') { banner = { text, sub, t, color }; }

  function addStars(n, reason) {
    if (WD.noPolice) return;      // nobody to call on the Moon
    const before = stars;
    stars = clamp(Math.max(stars, n), 0, MAX_STARS);
    evadeT = 0;
    unseenT = 0;
    // A crime is reported where it happens.
    lastSeen = { x: player.x, y: player.y };
    if (stars > before) {
      sfx.star();
      if (reason) pops.add(reason, player.x, player.y - 50, { color: '#ff5252', size: 18, life: 1.2 });
      // The first big chase of a session gets a word on how to get out of it.
      if (stars >= 4 && before < 4 && chaseTip < 2) {
        chaseTip++;
        tipLater = { t: 2.8, text: 'The chopper is up', sub: 'Get out of its spotlight, hide under park trees, or shoot it down' };
      }
    }
    if (stars > s.maxStars) s.maxStars = stars;
    if (stars > before && stars >= 5) reportCrime('stars', stars);
    if (stars >= 5) Arcade.flag('getaway-five-stars');
    if (stars >= MAX_STARS) Arcade.flag('getaway-eight-stars');
  }
  function bumpStars(reason) { addStars(Math.min(MAX_STARS, stars + 1), reason); }
  function clearStars(msg) {
    if (stars >= 4 && msg) Arcade.flag('getaway-escape');
    if (stars >= MAX_STARS && msg) Arcade.flag('getaway-ghost');
    if (msg && stars > 0) { s.escapes = (s.escapes || 0) + 1; pvpEscaped(stars); }
    stars = 0;
    evadeT = 0;
    unseenT = 0;
    bustT = 0;
    heli = null;
    for (const c of cars) if (c.role === 'cop') { c.role = 'leaving'; c.block = false; }
    for (const o of officers) o.leave = true;
    spikes.length = 0;
    if (msg) say(msg, '', 2, '#80deea');
  }

  function spawnAtHideout() {
    player.x = hideout.x;
    player.y = hideout.y + 48;
    player.a = Math.PI / 2;      // facing the street
    player.car = null;
  }

  // ---------- Traffic, cops and pedestrians ----------

  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];      // E S W N
  const laneOff = d => { const [dx, dy] = DIRS[d]; return { x: -dy * LANE, y: dx * LANE }; };
  const iPos = (i, j) => ({ x: roadC(i), y: roadC(j) });

  function aiApproach(car) {
    const { i, j, d } = car.ai;
    const c = iPos(i, j), [dx, dy] = DIRS[d], o = laneOff(d);
    return { x: c.x - dx * (R / 2 + 12) + o.x, y: c.y - dy * (R / 2 + 12) + o.y };
  }
  function aiExit(car) {
    const { i, j, nd } = car.ai;
    const c = iPos(i, j), [dx, dy] = DIRS[nd], o = laneOff(nd);
    return { x: c.x + dx * (R / 2 + 12) + o.x, y: c.y + dy * (R / 2 + 12) + o.y };
  }

  function spawnTraffic(type) {
    for (let tries = 0; tries < 10; tries++) {
      const d = Math.floor(Math.random() * 4), [dx, dy] = DIRS[d];
      const i = Arcade.randInt(0, N), j = Arcade.randInt(0, N);
      const pi = i - dx, pj = j - dy;
      if (pi < 0 || pj < 0 || pi > N || pj > N) continue;
      const a = iPos(pi, pj), b = iPos(i, j), f = Arcade.rand(0.25, 0.75), o = laneOff(d);
      const x = a.x + (b.x - a.x) * f + o.x, y = a.y + (b.y - a.y) * f + o.y;
      const dp = Math.hypot(x - camX(), y - camY());
      if (view3d ? dp < 950 || dp > 1450 : dp < 640 || dp > 1300) continue;
      if (cars.some(c => Math.hypot(c.x - x, c.y - y) < 70)) continue;
      const car = makeCar(type || Arcade.pick(TRAFFIC), x, y, Math.atan2(dy, dx), 'traffic');
      car.ai = { i, j, d, nd: d, phase: 'go', speed: Arcade.rand(150, 200), wait: 0, stuck: 0 };
      const sp = car.ai.speed * 0.8;
      car.vx = dx * sp; car.vy = dy * sp;
      return car;
    }
    return null;
  }

  // Backup arrives at a junction out of view: near you while they can see you, otherwise near
  // the place they last saw you (they don't know where you've gone).
  function spawnCop() {
    const near = stars >= 6 ? 520 : 650;
    const type = stars >= POLICE.riot && Math.random() < Math.min(0.45, (stars - POLICE.riot + 1) * 0.15) ? 'riot' : 'police';
    const aim = seen || !stars ? player : lastSeen;
    let best = null, bd = Infinity;
    for (let tries = 0; tries < 24; tries++) {
      const i = Arcade.randInt(0, N), j = Arcade.randInt(0, N);
      const p = iPos(i, j), d = Math.hypot(p.x - player.x, p.y - player.y);
      if (d < (view3d ? 850 : near) || d > 1300) continue;
      const k = Math.hypot(p.x - aim.x, p.y - aim.y);
      if (k < bd) { bd = k; best = p; }
    }
    if (!best) return;
    const car = makeCar(type, best.x, best.y, Math.atan2(aim.y - best.y, aim.x - best.x), 'cop');
    car.nav = null;
    // Not every cruiser just rams: some cut you off ahead, some come up alongside.
    const n = cars.filter(c => c.role === 'cop').length;
    car.tactic = stars < 2 ? 'ram' : ['ram', 'intercept', 'flank', 'ram', 'intercept', 'flank'][n % 6];
    car.flankSide = Math.random() < 0.5 ? -1 : 1;
    car.spin = Math.random() * TAU;
  }

  const peds = [];
  const PED_COLORS = ['#e57373', '#64b5f6', '#81c784', '#ffd54f', '#ba68c8', '#4db6ac', '#ff8a65', '#f06292', '#a1887f', '#90a4ae'];
  function spawnPed() {
    for (let tries = 0; tries < 10; tries++) {
      const blk = blockAt(player.x + Arcade.rand(-900, 900), player.y + Arcade.rand(-700, 700));
      if (!blk) continue;
      const ring = 9, side = Arcade.randInt(0, 3), f = Math.random();
      const x1 = blk.x1 + ring, y1 = blk.y1 + ring, x2 = blk.x2 - ring, y2 = blk.y2 - ring;
      const pts = [[x1 + (x2 - x1) * f, y1], [x2, y1 + (y2 - y1) * f], [x2 - (x2 - x1) * f, y2], [x1, y2 - (y2 - y1) * f]];
      const [x, y] = pts[side];
      const dp = Math.hypot(x - camX(), y - camY());
      if (dp < (view3d ? 750 : 560) || dp > 1100) continue;
      peds.push({ x, y, blk, dir: Math.random() < 0.5 ? 1 : -1, speed: Arcade.rand(35, 55), color: ON_MOON ? '#eceff1' : Arcade.pick(PED_COLORS), skin: ON_MOON ? '#90caf9' : Arcade.pick(['#ffe0bd', '#f1c27d', '#c68642', '#8d5524']), dive: 0, dvx: 0, dvy: 0, flee: 0, step: Math.random() * 10 });
      return;
    }
  }
  function pedTarget(p) {
    // Walk the sidewalk loop around the block, clockwise or not.
    const ring = 9, b = p.blk;
    const x1 = b.x1 + ring, y1 = b.y1 + ring, x2 = b.x2 - ring, y2 = b.y2 - ring;
    const corners = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
    let best = 0, bd = Infinity;
    corners.forEach(([cx, cy], k) => {
      const d = Math.hypot(cx - p.x, cy - p.y);
      if (d < bd) { bd = d; best = k; }
    });
    const k = bd < 6 ? (best + p.dir + 4) % 4 : best;
    // Head for the next corner along the edge we're on.
    const onTop = Math.abs(p.y - y1) < 3, onBot = Math.abs(p.y - y2) < 3, onL = Math.abs(p.x - x1) < 3, onR = Math.abs(p.x - x2) < 3;
    if (bd >= 6) {
      if (onTop) return p.dir > 0 ? corners[1] : corners[0];
      if (onR) return p.dir > 0 ? corners[2] : corners[1];
      if (onBot) return p.dir > 0 ? corners[3] : corners[2];
      if (onL) return p.dir > 0 ? corners[0] : corners[3];
    }
    return corners[k];
  }

  // ---------- Collisions ----------

  function circleRect(o, cx, cy, r, b) {
    const nx = clamp(cx, b.x1, b.x2), ny = clamp(cy, b.y1, b.y2);
    let dx = cx - nx, dy = cy - ny, d = Math.hypot(dx, dy);
    if (d >= r) return null;
    if (d === 0) {
      const opts = [[cx - b.x1, -1, 0], [b.x2 - cx, 1, 0], [cy - b.y1, 0, -1], [b.y2 - cy, 0, 1]].sort((p, q) => p[0] - q[0]);
      return { nx: opts[0][1], ny: opts[0][2], pen: opts[0][0] + r };
    }
    return { nx: dx / d, ny: dy / d, pen: r - d };
  }
  // Pushes a body (car or walker) out of buildings, trees, ponds and the world edge. Returns the
  // hardest impact speed, for damage.
  function collideWorld(o, pts, r) {
    let impact = 0;
    const hit = (nx, ny, pen) => {
      o.x += nx * pen; o.y += ny * pen;
      const vn = o.vx * nx + o.vy * ny;
      if (vn < 0) {
        impact = Math.max(impact, -vn);
        o.vx -= 1.3 * vn * nx; o.vy -= 1.3 * vn * ny;
      }
    };
    for (const [px, py] of pts(o)) {
      nearbyBlocks(px, py, blk => {
        for (const b of blk.buildings) { const h = circleRect(o, px, py, r, b); if (h) hit(h.nx, h.ny, h.pen); }
        for (const t of blk.trees) {
          const dx = px - t.x, dy = py - t.y, d = Math.hypot(dx, dy), min = r + t.r * 0.55;
          if (d < min && d > 0) hit(dx / d, dy / d, min - d);
        }
        if (blk.pond) {
          const p = blk.pond, dx = px - p.x, dy = py - p.y, d = Math.hypot(dx, dy), min = r + p.r;
          if (d < min && d > 0) hit(dx / d, dy / d, min - d);
        }
      });
      if (px < r) hit(1, 0, r - px);
      if (py < r) hit(0, 1, r - py);
      if (px > WORLD - r) hit(-1, 0, px - (WORLD - r));
      if (py > WORLD - r) hit(0, -1, py - (WORLD - r));
    }
    return impact;
  }
  const carPts = c => {
    const k = c.T.len * 0.28, cx = Math.cos(c.a) * k, cy = Math.sin(c.a) * k;
    return [[c.x + cx, c.y + cy], [c.x - cx, c.y - cy]];
  };

  function damage(car, amount) {
    if (car.broken || amount <= 0) return;
    // Someone else's cruiser: their game decides what happens to it (see hitGhosts).
    if (car.ghost) { car.pend = (car.pend || 0) + amount; car.flash = 0.1; return; }
    if (car === player.car) amount *= 1 - s.perks.armor * 0.2;
    car.hp -= amount;
    if (car.hp <= 0) {
      car.hp = 0;
      car.broken = true;
      for (let i = 0; i < 26; i++) fx.emit({ x: car.x, y: car.y, vx: Gfx.rand(-160, 160), vy: Gfx.rand(-160, 160), drag: 2, life: Gfx.rand(0.5, 1), size: Gfx.rand(3, 6), color: Gfx.rand() < 0.5 ? '#ff9800' : '#616161', shape: 'square', spin: 5 });
      boom(car.x, car.y, 70);
      shake.add(0.5);
      sfx.crash(400);
      queueFx(1, car.x, car.y);
      if (car === player.car) {
        exitCar(true);
        say('Your car broke down!', 'Find another one', 2.4, '#ff8a65');
      }
      // A cruiser out of action takes a while to replace.
      if (car.role === 'cop') { car.role = 'wreck'; copCool += 6; }
      if (car.armored) armoredDown(car);
    }
  }

  function carVsCar(a, b) {
    if (a.z > 4 || b.z > 4) return;
    const ra = a.T.wid * 0.62, rb = b.T.wid * 0.62;
    for (const [ax, ay] of carPts(a)) for (const [bx, by] of carPts(b)) {
      const dx = ax - bx, dy = ay - by, d = Math.hypot(dx, dy), min = ra + rb;
      if (d >= min || d === 0) continue;
      const nx = dx / d, ny = dy / d, pen = min - d;
      const ma = a.T.mass, mb = b.T.mass, tot = ma + mb;
      a.x += nx * pen * mb / tot; a.y += ny * pen * mb / tot;
      b.x -= nx * pen * ma / tot; b.y -= ny * pen * ma / tot;
      const rv = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (rv < 0) {
        const j = -(1.4) * rv / tot;
        a.vx += j * mb * nx; a.vy += j * mb * ny;
        b.vx -= j * ma * nx; b.vy -= j * ma * ny;
        const impact = -rv;
        // Another player's cruiser snaps back to where their game has it, so one crash would land
        // over and over: it only counts once a moment. Its shove goes to their game with the damage.
        const g = a.ghost ? a : b.ghost ? b : null, fresh = !g || !(g.bumpT > time);
        if (g && fresh) {
          g.bumpT = time + 0.5;
          const k = g === a ? j * mb : -j * ma;
          g.kick = [(g.kick ? g.kick[0] : 0) + k * nx, (g.kick ? g.kick[1] : 0) + k * ny];
        }
        if (impact > 90 && fresh) {
          // The police ram to box you in, not to wreck you: your car takes half from them.
          const soft = (x, y) => (x === player.car && (y.role === 'cop' || y.ghost) ? 0.5 : 1);
          damage(a, (impact - 90) * 0.1 * mb / tot * 2 * soft(a, b));
          damage(b, (impact - 90) * 0.1 * ma / tot * 2 * soft(b, a));
          if (impact > 160) {
            shake.add(Math.min(0.4, impact / 1200));
            sfx.crash(impact);
            for (let k = 0; k < 6; k++) fx.emit({ x: (ax + bx) / 2, y: (ay + by) / 2, vx: Gfx.rand(-150, 150), vy: Gfx.rand(-150, 150), drag: 3, life: 0.35, size: 2, color: '#ffe082', shape: 'spark' });
          }
          // Ramming a police car, or ramming traffic in front of one, raises your wanted level.
          const pc = player.car;
          if (pc && (a === pc || b === pc)) {
            const other = a === pc ? b : a;
            if ((other.role === 'cop' || other.ghost) && stars < 1) bumpStars('Rammed a cop!');
            else if (other.role === 'traffic' && copSees(900) && impact > 200 && stars < 2) bumpStars('Reckless driving!');
            if (other.role === 'cop') evadeT = 0;
          }
        }
      }
    }
  }

  // Line of sight across the city: blocked by any building on the way.
  function clearLine(ax, ay, bx, by) {
    const d = Math.hypot(bx - ax, by - ay), n = Math.ceil(d / 40);
    for (let k = 1; k < n; k++) {
      const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n;
      const blk = blockAt(x, y);
      if (blk && blk.buildings.some(b => x > b.x1 && x < b.x2 && y > b.y1 && y < b.y2)) return false;
    }
    return true;
  }
  function copSees(range) {
    return cars.some(c => c.role === 'cop' && !c.broken && Math.hypot(c.x - player.x, c.y - player.y) < range && clearLine(c.x, c.y, player.x, player.y));
  }

  // ---------- Driving ----------

  function drive(car, throttle, steer, brake, nitro, dt) {
    const T = car.T, mul = (car === player.car ? engineMul() * (buffOn('foam') ? 1.12 : 1) : car.role === 'cop' ? (1 + stars * 0.035) * POLICE.speed : 1) * (car.flat ? 0.6 : 1);
    const nitroOn = nitro && car === player.car && player.nitro > 0 && throttle > 0;
    const max = T.max * mul * (nitroOn ? 1.35 : 1), accel = T.accel * mul * (nitroOn ? 1.9 : 1);
    const fx_ = Math.cos(car.a), fy = Math.sin(car.a), rx = -fy, ry = fx_;
    let vF = car.vx * fx_ + car.vy * fy, vR = car.vx * rx + car.vy * ry;
    if (car.z > 0) {
      // Airborne: keep flying.
    } else {
      if (car.broken) throttle = 0;
      if (throttle > 0) vF += (vF < max ? accel : -accel * 0.5) * throttle * dt;
      else if (throttle < 0) vF += (vF > 0 ? -T.accel * 2.2 : vF > -max * 0.4 ? -accel * 0.6 : 0) * -throttle * dt * (vF > 0 ? 1 : 1);
      else vF *= Math.exp(-0.9 * dt);
      vF *= Math.exp(-0.15 * dt);
      const grip = T.grip * (STYLE.grip || 1) * (brake ? 0.18 : 1) * (car.flat ? 0.65 : 1) * (car === player.car && buffOn('foam') ? 1.3 : 1);
      vR *= Math.exp(-grip * dt);
      if (brake) vF *= Math.exp(-1.2 * dt);
      const turn = T.turn * (brake ? 1.35 : 1) * clamp(Math.abs(vF) / 110, 0, 1) * Math.sign(vF);
      car.a += steer * turn * dt;
      // Tyre smoke when sliding.
      if (Math.abs(vR) > 110 && !car.broken) {
        skids.push({ x: car.x - fx_ * car.T.len * 0.3, y: car.y - fy * car.T.len * 0.3, a: car.a });
        if (skids.length > 260) skids.shift();
      }
      if (Math.abs(vR) > 140 && Gfx.rand() < dt * 30) fx.emit({ x: car.x - fx_ * 14, y: car.y - fy * 14, vx: Gfx.rand(-20, 20), vy: Gfx.rand(-20, 20), life: 0.7, size: 4, grow: 10, color: 'rgba(220,220,220,0.35)' });
    }
    car.vx = fx_ * vF + rx * vR;
    car.vy = fy * vF + ry * vR;
    if (nitroOn) {
      player.nitro = Math.max(0, player.nitro - dt);
      if (Gfx.rand() < dt * 40) fx.emit({ x: car.x - fx_ * car.T.len * 0.55, y: car.y - fy * car.T.len * 0.55, vx: -fx_ * 200 + Gfx.rand(-30, 30), vy: -fy * 200 + Gfx.rand(-30, 30), life: 0.25, size: 4, color: Gfx.rand() < 0.5 ? '#40c4ff' : '#ffffff' });
    }
  }

  function moveCar(car, dt) {
    car.x += car.vx * dt;
    car.y += car.vy * dt;
    if (car.z > 0 || car.vz > 0) {
      car.vz -= 900 * (WD.gravity || 1) * dt;
      car.z += car.vz * dt;
      if (car.z <= 0) {
        car.z = 0;
        if (car.vz < -200) { shake.add(0.25); sfx.crash(200); }
        car.vz = 0;
        if (car === player.car && car.stunt) landStunt(car);
      }
    }
    const impact = collideWorld(car, carPts, car.T.wid * 0.6);
    if (impact > 120) {
      damage(car, (impact - 120) * 0.12);
      if (car === player.car) { shake.add(Math.min(0.5, impact / 900)); sfx.crash(impact); }
    }
    if (car.broken) {
      car.smokeT -= dt;
      if (car.smokeT <= 0) {
        car.smokeT = 0.12;
        fx.emit({ x: car.x + Gfx.rand(-6, 6), y: car.y + Gfx.rand(-6, 6), vx: Gfx.rand(-10, 10), vy: Gfx.rand(-30, -10), life: 1.2, size: 5, grow: 12, color: 'rgba(60,60,60,0.45)' });
      }
    }
  }

  // Ramps launch you if you hit them fast and roughly straight.
  function checkRamps(car) {
    if (car.z > 0) return;
    for (const r of ramps) {
      const dx = car.x - r.x, dy = car.y - r.y;
      const along = dx * Math.cos(r.a) + dy * Math.sin(r.a), side = -dx * Math.sin(r.a) + dy * Math.cos(r.a);
      if (Math.abs(along) > 14 || Math.abs(side) > 30) continue;
      const v = car.vx * Math.cos(r.a) + car.vy * Math.sin(r.a);
      if (v < 220) continue;
      car.vz = v * 0.9;
      car.z = 1;
      if (car === player.car) {
        car.stunt = { id: r.id, start: time, x: car.x, y: car.y };
        Arcade.tone({ freq: 300, to: 700, dur: 0.3, type: 'triangle', vol: 0.05 });
      }
    }
  }
  function landStunt(car) {
    const st = car.stunt;
    car.stunt = null;
    const air = time - st.start, far = Math.hypot(car.x - st.x, car.y - st.y);
    const first = !s.stunts.includes(st.id);
    const pay = Math.round((far * 1.2 + air * 300) * (first ? 1 : 0.1));
    earn(pay, car.x, car.y - 40, first ? 'New stunt!' : 'Stunt', 'stunt');
    say(`STUNT JUMP · ${Math.round(far / 10)} m`, first ? `${air.toFixed(1)} s of air` : 'Already landed this one: find a new ramp for full pay', 1.8, '#ffd54f');
    if (first) {
      s.stunts.push(st.id);
      if (s.stunts.length >= 5) Arcade.flag('getaway-stunt');
    }
  }

  // ---------- Getting in and out ----------

  function enterNearest() {
    let best = null, bd = 46;
    for (const c of cars) {
      if (c.broken || c.role === 'wreck' || c.z > 0 || c.armored || c.ghost) continue;
      const d = Math.hypot(c.x - player.x, c.y - player.y);
      if (d < bd) { bd = d; best = c; }
    }
    if (!best) return;
    if (best.role === 'cop') {
      if (stars < 3) bumpStars('Took a police car!');
    } else if (best.role === 'traffic' && copSees(700)) {
      bumpStars('Car theft!');
    }
    if (best.role === 'traffic') {
      // The driver hops out and runs off.
      const ped = { x: best.x + Math.cos(best.a + Math.PI / 2) * 22, y: best.y + Math.sin(best.a + Math.PI / 2) * 22, blk: blockAt(best.x + 60, best.y + 60) || allBlocks[0], dir: 1, speed: 70, color: Arcade.pick(PED_COLORS), skin: '#f1c27d', dive: 0, dvx: 0, dvy: 0, flee: 4, step: 0 };
      peds.push(ped);
      pops.add('Hey!', ped.x, ped.y - 20, { color: '#fff', size: 16 });
    }
    best.role = 'player';
    best.ai = null;
    player.car = best;
    sfx.door();
    player.nitro = nitroCap();
  }
  function exitCar(force) {
    const c = player.car;
    if (!c) return;
    if (!force && speedOf(c) > 60) return;
    player.car = null;
    c.role = c.broken ? 'wreck' : 'parked';
    const side = c.a + Math.PI / 2;
    player.x = c.x + Math.cos(side) * (c.T.wid / 2 + 12);
    player.y = c.y + Math.sin(side) * (c.T.wid / 2 + 12);
    player.vx = player.vy = 0;
    collideWorld(player, o => [[o.x, o.y]], 8);
    sfx.door();
    if (mission && mission.needsCar) failMission('You left the car');
  }

  // ---------- Missions ----------

  function randomSidewalk(minD, maxD, from = player) {
    for (let k = 0; k < 200; k++) {
      const blk = allBlocks[Math.floor(Math.random() * allBlocks.length)];
      const side = Arcade.randInt(0, 3), f = Arcade.rand(0.2, 0.8);
      const pts = [[blk.x1 + B * f, blk.y1 + 8], [blk.x2 - 8, blk.y1 + B * f], [blk.x1 + B * f, blk.y2 - 8], [blk.x1 + 8, blk.y1 + B * f]];
      const [x, y] = pts[side];
      const d = Math.hypot(x - from.x, y - from.y);
      // Room for a car to pull right up to it (a tree or a wall next to the spot would block one).
      if (d >= minD && d <= maxD && !inBuilding(x, y, 14)) return { x, y };
    }
    return { x: hideout.x, y: hideout.y };
  }

  function startMission(m) {
    if (m.kind === 'heist') {
      const h = HEISTS[m.heist];
      mission = { kind: 'heist', h, idx: m.heist, stage: 'crack', crack: 0, alarmed: false, target: m, label: h.name };
      say(h.name, `Stay in the red circle to crack it (${h.crack} s)${h.alarm ? ' · the alarm trips halfway' : ''}`, 2.6, '#ff8a80');
    } else if (m.kind === 'taxi') {
      mission = { kind: 'taxi', needsCar: true, fares: 0, earned: 0, label: 'Taxi shift' };
      nextFare();
    } else if (m.kind === 'pizza') {
      const drops = [];
      let from = m;
      for (let k = 0; k < 4; k++) { const p = randomSidewalk(350, 1000, from); drops.push(p); from = p; }
      mission = { kind: 'pizza', needsCar: true, drops, done: 0, timer: 100, label: 'Pizza run', earned: 0 };
      say('Pizza run!', '4 deliveries in 100 seconds', 2.4, '#ffab91');
    } else if (JOB_INFO[m.kind]) {
      startJob(m);
    } else if (m.kind === 'race') {
      mission = { kind: 'race', needsCar: true, cp: 1, t: 0, label: 'Street race', countdown: 3 };
      // The pit crew patches you up on the line, and the streets on the route are cleared a bit.
      if (player.car) player.car.hp = player.car.T.hp;
      say('Street race', `Gold ${RACE_MEDALS[0].toFixed(0)} s · Silver ${RACE_MEDALS[1].toFixed(0)} s · Bronze ${RACE_MEDALS[2].toFixed(0)} s · pit crew fixed your car`, 3, '#ffffff');
    }
  }
  function nextFare() {
    const pick = randomSidewalk(300, 900);
    mission.stage = 'pickup';
    mission.pick = pick;
    mission.timer = Math.hypot(pick.x - player.x, pick.y - player.y) / 160 + 14;
  }
  function failMission(why) {
    if (!mission) return;
    const m = mission;
    mission = null;
    if (m.kind === 'taxi' && m.fares > 0) {
      say(`Shift over: ${m.fares} fare${m.fares > 1 ? 's' : ''}`, `${money(m.earned)} earned · ${why}`, 3, '#fff59d');
      s.bestFares = Math.max(s.bestFares, m.fares);
    } else {
      say('Mission failed', why, 2.6, '#ff8a80');
      sfx.bad();
    }
    persist();
  }

  function updateMission(dt) {
    const m = mission;
    if (!m) return;
    if (m.kind === 'duel') return updateDuel(dt);
    if (m.kind === 'story') return updateStory(dt);
    if (m.kind === 'mini') return updateMini(dt);
    const pc = player.car, here = pc || player, slow = !pc || speedOf(pc) < 70;
    if (m.kind === 'shady') return updateShady(dt);
    if (m.needsCar && !pc) return failMission('You need a car');
    if (m.kind === 'courier' || m.kind === 'tow' || m.kind === 'boost') return updateJob(dt);
    if (m.kind === 'heist') {
      if (m.stage === 'crack') {
        const at = m.at || m.target;
        const d = Math.hypot(here.x - at.x, here.y - at.y);
        if (d < 46 && slow) {
          m.crack += dt;
          if (m.h.twist === 'multi') {
            // Three locks: after each third, the next one is round the other side.
            const k = Math.min(2, Math.floor(m.crack / (m.h.crack / 3)));
            if (k !== (m.lock || 0)) {
              m.lock = k;
              m.at = { x: m.target.x + (k === 1 ? -130 : 130), y: m.target.y };
              say(`Lock ${k} of 3 open`, 'Move to the next red ring', 1.8, '#ffd54f');
              return;
            }
          }
          if (Gfx.rand() < dt * 10) Arcade.tone({ freq: 1200 + m.crack * 100, dur: 0.03, type: 'square', vol: 0.02 });
          if (m.h.alarm && !m.alarmed && m.crack >= (m.h.twist === 'hot' ? 0 : m.h.crack / 2)) {
            m.alarmed = true;
            addStars(m.h.alarm, 'ALARM!');
            reportCrime('alarm', m.target.name);
            say('The alarm went off!', 'Keep cracking: the cops are on their way', 2.2, '#ff5252');
            for (let k = 0; k < m.h.alarm; k++) spawnCop();
          }
          if (m.crack >= m.h.crack) {
            m.stage = 'escape';
            m.drop = randomSidewalk(DROP_MIN, 3400, m.target);
            m.left = m.h.twist === 'timed' ? 100 : 0;
            m.worst = 1;
            s.heistNext[m.idx] = Date.now() + m.h.rest * 60000;
            window.GCLedger?.earn('crack', 0, WORLD_ID, m.idx);   // the cool-down starts here
            addStars(m.h.stars);
            reportCrime('heist', m.target.name);
            say('Got the loot!', 'Lose every cop, then meet the fence at the drop point', 3, '#ffd54f');
            sfx.good();
            for (let k = 0; k < m.h.stars * 2; k++) spawnCop();
          }
        } else if (m.h.twist !== 'multi') m.crack = Math.max(0, m.crack - dt * 0.5);
      } else if (m.left && (m.left -= dt) <= 0) {
        return failMission('The fence gave up waiting');
      } else if ((pc && (m.worst = Math.min(m.worst, pc.hp / pc.T.hp))) < 0) {
        return;
      } else if (Math.hypot(here.x - m.drop.x, here.y - m.drop.y) < 50 && slow) {
        if (stars > 0) {
          if (!m.warned) { say('The fence won\'t show with cops after you', 'Lose your wanted level first', 2.2, '#ff8a80'); m.warned = true; }
        } else {
          const pay = Math.round(m.h.reward * (m.h.twist === 'clean' ? 0.5 + 0.5 * m.worst : 1));
          earn(pay, m.drop.x, m.drop.y - 50, m.h.name, 'heist', m.idx);
          s.heists++;
          s.heistDone[m.idx] = (s.heistDone[m.idx] || 0) + 1;
          Arcade.flag('getaway-heist');
          if (m.idx === 3) Arcade.flag('getaway-bank');
          say('Heist complete!', `The fence paid ${money(pay)}`, 3, '#9be37a');
          sfx.good();
          mission = m.resume || null;
          if (m.resume) nextStep();
          persist();
        }
      } else if (m.warned) m.warned = false;
    } else if (m.kind === 'taxi') {
      m.timer -= dt;
      if (m.timer <= 0) return failMission(m.stage === 'pickup' ? 'The passenger gave up' : 'Too slow!');
      const tgt = m.stage === 'pickup' ? m.pick : m.drop;
      const d = Math.hypot(pc.x - tgt.x, pc.y - tgt.y);
      if (d < 55 && speedOf(pc) < 60) {
        if (m.stage === 'pickup') {
          m.stage = 'drop';
          m.drop = randomSidewalk(700, 1900);
          const far = Math.hypot(m.drop.x - pc.x, m.drop.y - pc.y);
          m.timer = far / 190 + 10;
          m.fareBase = 50 + far / 7;
          sfx.door();
          say('Passenger in', 'Take them to the yellow marker', 1.6, '#fff59d');
        } else {
          const pay = (m.fareBase + m.timer * 6 + (pc.hp / pc.T.hp) * 30) * (hasProp('cabs') ? 1.5 : 1);
          earn(pay, pc.x, pc.y - 40, 'Fare', 'fare');
          m.fares++;
          m.earned += pay;
          s.fares++;
          if (m.fares >= 10) Arcade.flag('getaway-taxi');
          nextFare();
        }
      }
    } else if (m.kind === 'pizza') {
      m.timer -= dt;
      if (m.timer <= 0) return failMission('The pizzas went cold');
      const tgt = m.drops[m.done];
      if (Math.hypot(pc.x - tgt.x, pc.y - tgt.y) < 50 && speedOf(pc) < 90) {
        m.done++;
        earn(80, pc.x, pc.y - 40, 'Delivered', 'pizza');
        m.earned += 80;
        sfx.pickup();
        if (m.done >= m.drops.length) {
          const bonus = Math.round(m.timer * 12);
          earn(bonus, pc.x, pc.y - 70, 'Time bonus', 'pizzaBonus');
          s.deliveries++;
          say('All pizzas delivered!', `${money(m.earned + bonus)} earned`, 2.6, '#9be37a');
          sfx.good();
          mission = null;
          persist();
        }
      }
    } else if (m.kind === 'race') {
      if (m.countdown > 0) {
        m.countdown -= dt;
        pc.vx *= 0.8; pc.vy *= 0.8;
        if (m.countdown <= 0) Arcade.tone({ freq: 880, dur: 0.3, type: 'square', vol: 0.05 });
        return;
      }
      m.t += dt;
      if (m.t > RACE_MEDALS[2] * 1.6) return failMission('Out of time');
      const cp = RACE[m.cp % RACE.length];
      if (Math.hypot(pc.x - cp.x, pc.y - cp.y) < 60) {
        Arcade.tone({ freq: 660, to: 990, dur: 0.1, type: 'triangle', vol: 0.05 });
        if (m.cp === RACE.length) {
          const medal = RACE_MEDALS.findIndex(t => m.t <= t);
          const names = ['Gold', 'Silver', 'Bronze'];
          const rank = medal >= 0 ? medal : 3, better = rank < (raceRec().raceMedal ?? 3);
          const pay = Math.round((medal >= 0 ? [1200, 700, 350][medal] : 120) * (better ? 1 : 0.2));
          if (better) raceRec().raceMedal = rank;
          earn(pay, pc.x, pc.y - 40, medal >= 0 ? names[medal] + (better ? ' (new best)' : '') : 'Finished', 'race');
          if (!raceRec().raceBest || m.t < raceRec().raceBest) raceRec().raceBest = m.t;
          if (medal === 0) Arcade.flag('getaway-race');
          say(medal >= 0 ? `${names[medal]} medal!` : 'Race finished', `${m.t.toFixed(2)} s · best ${raceRec().raceBest.toFixed(2)} s`, 3, medal === 0 ? '#ffd54f' : '#ffffff');
          sfx.good();
          mission = null;
          persist();
        } else m.cp++;
      }
    }
  }

  function missionTarget() {
    const m = mission;
    if (!m) return null;
    if (m.kind === 'heist') return m.stage === 'crack' ? { x: (m.at || m.target).x, y: (m.at || m.target).y, color: '#ff5252' } : { x: m.drop.x, y: m.drop.y, color: '#b388ff' };
    if (m.kind === 'taxi') return { ...(m.stage === 'pickup' ? m.pick : m.drop), color: '#fdd835' };
    if (m.kind === 'pizza') return { ...m.drops[m.done], color: '#ff7043' };
    if (m.kind === 'race') return { ...RACE[m.cp % RACE.length], color: '#ffffff' };
    if (m.kind === 'duel') return { ...m.dest, color: '#69f0ae' };
    if (m.kind === 'story') return storyTarget();
    if (m.kind === 'mini') return miniTarget(m);
    if (m.kind === 'shady') return { x: m.drop.x, y: m.drop.y, color: '#b388ff' };
    return jobTarget();
  }
  // What the arrows point at: the job, or else a cash truck to rob (once you've got a gun).
  function hintTarget() {
    const tg = missionTarget();
    if (tg) return tg;
    if (waypoint) {
      if (Math.hypot(waypoint.x - player.x, waypoint.y - player.y) > 90) return waypoint;
      waypoint = null;                      // you're there
    }
    if (stars) return null;
    if (drops.length) return { x: drops[0].x, y: drops[0].y, color: '#ffd54f' };
    if (armored && !armored.broken && s.gun) return { x: armored.x, y: armored.y, color: '#ffd54f' };
    return null;
  }
  function objectiveText() {
    const m = mission;
    if (!m) {
      if (stars) return seen ? 'Lose the cops: break their line of sight' : 'Stay hidden till they give up, or reach a 🎨 Spray Shop or 🚇 station';
      return drops.length ? '💰 Grab the cash bags!' : armored && !armored.broken && s.gun ? '💰 An armored truck is out: shoot it to a stop' : '';
    }
    if (m.kind === 'heist' && m.left && m.stage === 'escape') return `${stars ? 'Lose the cops, then reach' : 'Reach'} the drop · ${Math.ceil(m.left)} s`;
    if (m.kind === 'heist') return m.stage === 'crack' ? `Crack the ${m.h.name}: stay in the circle` : stars ? `Lose the cops (${'★'.repeat(stars)}), then get the loot to the drop` : 'Get the loot to the purple drop point';
    if (m.kind === 'taxi') return `${m.stage === 'pickup' ? 'Pick up the passenger' : 'Drop them off'} · ${Math.ceil(m.timer)} s · fares ${m.fares}`;
    if (m.kind === 'pizza') return `Deliver pizza ${m.done + 1}/${m.drops.length} · ${Math.ceil(m.timer)} s`;
    if (m.kind === 'race') return m.countdown > 0 ? `Get ready… ${Math.ceil(m.countdown)}` : `Checkpoint ${m.cp}/${RACE.length} · ${m.t.toFixed(1)} s`;
    if (m.kind === 'story') return storyText();
    if (m.kind === 'mini') return miniText(m);
    if (m.kind === 'shady') return `${m.hot ? '🔥 Hot crate' : '📦 Crate'}${m.heavy ? ' (heavy)' : ''} to the buyer · ${Math.ceil(m.left)} s${stars ? ' · lose the cops first' : ''}`;
    if (m.kind === 'courier' || m.kind === 'tow' || m.kind === 'boost') return jobText();
    if (m.kind === 'duel') {
      if (m.countdown > 0) return `Race vs ${live.them} · ${Math.ceil(m.countdown)}…`;
      const mine = Math.hypot((player.car || player).x - m.dest.x, (player.car || player).y - m.dest.y), theirs = Math.hypot(friend.x - m.dest.x, friend.y - m.dest.y);
      return `Race vs ${live.them} · ${m.t.toFixed(1)} s · ${mine <= theirs ? 'you lead' : 'they lead'} by ${Math.round(Math.abs(mine - theirs) / 10)} m`;
    }
    return '';
  }

  // ---------- Shops ----------

  function hideoutPanel(tab = 'garage') {
    const garage = s.owned.map(t => {
      const T = CARS[t];
      return `<div class="gc-row"><span class="gc-ico">🚗</span><span class="gc-info"><b>${T.name}</b><small>Top speed ${T.max} · toughness ${T.hp}</small></span>
        <button class="btn gc-buy" type="button" data-take="${t}">Take it</button></div>`;
    }).join('');
    const perks = PERKS.map(p => {
      const lv = s.perks[p.id], cost = p.costs[lv];
      return `<div class="gc-row"><span class="gc-ico">${p.icon}</span><span class="gc-info"><b>${p.name}</b> <em>Lv ${lv}/${p.costs.length}</em><small>${p.desc(Math.max(1, lv + (cost ? 1 : 0)))}</small></span>
        <button class="btn gc-buy" type="button" data-perk="${p.id}" ${!cost || s.cash < cost ? 'disabled' : ''}>${cost ? money(cost) : 'Max'}</button></div>`;
    }).join('');
    ui.show({
      title: `🏠 ${hideout.name}`,
      html: `<p class="gc-cash">${money(s.cash)}</p>
        <div class="gc-tabs"><button class="btn ${tab === 'garage' ? '' : 'secondary'}" type="button" data-tab="garage">Garage</button><button class="btn ${tab === 'perks' ? '' : 'secondary'}" type="button" data-tab="perks">Perks</button><button class="btn secondary" type="button" data-board>Board</button></div>
        <div class="gc-list">${tab === 'garage' ? garage : perks}</div>
        <p style="font-size:12px;color:var(--muted)">Buy more cars at the 🚗 Car Dealer.</p>`,
      button: 'Back to the streets',
      onAction: () => ui.hide(),
      onRender: panel => {
        panel.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => hideoutPanel(b.dataset.tab)));
        panel.querySelectorAll('[data-board]').forEach(b => b.addEventListener('click', () => boardPanel()));
        panel.querySelectorAll('[data-take]').forEach(b => b.addEventListener('click', () => { takeCar(b.dataset.take); ui.hide(); }));
        panel.querySelectorAll('[data-perk]').forEach(b => b.addEventListener('click', () => { if (buyPerk(b.dataset.perk)) hideoutPanel('perks'); }));
      },
    });
  }
  // Shop actions, kept apart from the panels so they read plainly (and the playtest bot can use them).
  function takeCar(type) {
    if (!s.owned.includes(type)) return false;
    if (player.car) exitCar(true);
    const c = makeCar(type, hideout.x + 70, hideout.y + 70, 0, 'parked');
    player.x = c.x; player.y = c.y;
    enterNearest();
    return true;
  }
  function buyPerk(id) {
    const p = PERKS.find(x => x.id === id), lv = s.perks[p.id], cost = p.costs[lv];
    if (!cost || s.cash < cost) return false;
    s.cash -= cost;
    s.perks[p.id]++;
    player.nitro = nitroCap();
    sfx.good();
    persist();
    return true;
  }
  function buyCar(id) {
    const T = CARS[id];
    if (!T || T.hidden || !sellsHere(id) || s.owned.includes(id) || s.cash < T.price) return false;
    s.cash -= T.price;
    s.owned.push(id);
    if (id === 'super') Arcade.flag('getaway-super');
    const m = markerOf('dealer');
    makeCar(id, m.x + 60, m.y + 80, 0, 'parked');
    sfx.good();
    persist();
    return true;
  }
  function dealerPanel() {
    const rows = Object.entries(CARS).filter(([id, T]) => !T.hidden && T.price > 0 && sellsHere(id)).map(([id, T]) => {
      const own = s.owned.includes(id);
      return `<div class="gc-row"><span class="gc-ico">🏎️</span><span class="gc-info"><b>${T.name}</b><small>Top speed ${T.max} · accel ${T.accel} · grip ${T.grip} · toughness ${T.hp}</small></span>
        <button class="btn gc-buy" type="button" data-buy="${id}" ${own || s.cash < T.price ? 'disabled' : ''}>${own ? 'Owned' : money(T.price)}</button></div>`;
    }).join('');
    ui.show({
      title: '🚗 Car Dealer',
      html: `<p class="gc-cash">${money(s.cash)}</p><div class="gc-list">${rows}</div><p style="font-size:12px;color:var(--muted)">Cars you buy wait for you in the Hideout garage. Your new one is parked right here.</p>`,
      button: 'Leave',
      onAction: () => ui.hide(),
      onRender: panel => panel.querySelectorAll('[data-buy]').forEach(b => b.addEventListener('click', () => { if (buyCar(b.dataset.buy)) dealerPanel(); })),
    });
  }
  function missionPanel(m) {
    const info = {
      heist: () => {
        const h = HEISTS[m.heist], pi = h.after ?? m.heist - 1, prev = HEISTS[pi], locked = prev && !s.heistDone[pi];
        const wait = (s.heistNext[m.heist] || 0) - Date.now();
        if (locked) return { title: `💼 ${h.name}`, html: `<p>Pull off the ${prev.name} first to be trusted with this one.</p>`, ok: false };
        if (wait > 0) return { title: `💼 ${h.name}`, html: `<p>Security is still on high alert after your last visit. Come back in <b>${Math.floor(Math.ceil(wait / 1000) / 60)}:${String(Math.ceil(wait / 1000) % 60).padStart(2, '0')}</b>.</p>`, ok: false };
        return { title: `💼 ${h.name}`, html: `${h.twist ? `<p style="color:#ffd54f">${GC_EXPANSION.TWIST_TEXT[h.twist]}</p>` : ''}<p>Stand in the circle for ${h.crack} seconds to crack it${h.alarm ? `; the alarm trips halfway and brings <b>${'★'.repeat(h.alarm)}</b>` : ''}. Then escape <b>${'★'.repeat(h.stars)}</b>, lose every cop, and meet the fence at a drop point across town.</p><p class="gc-cash">${money(h.reward)}</p>`, ok: true };
      },
      taxi: () => ({ title: '🚕 Taxi shift', html: '<p>Pick up passengers and drive them across town before the meter runs out. Fast, careful driving earns tips. The shift goes on until you miss one.</p>', ok: true }),
      pizza: () => ({ title: '🍕 Pizza run', html: '<p>Four hot pizzas, 100 seconds. Every second left over is a bonus.</p>', ok: true }),
      race: () => ({ title: '🏁 Street race', html: `<p>${RACE.length} checkpoints around ${WORLD_ID === 'city' ? 'the city' : WD.name}. Beat ${RACE_MEDALS[0].toFixed(0)} s for gold: you'll want a fast car. The pit crew fixes yours at the start, and there's less traffic on race day.${raceRec().raceBest ? ` Your best: ${raceRec().raceBest.toFixed(2)} s.` : ''}</p>`, ok: true }),
      ...JOB_INFO,
    }[m.kind](m);
    const needCar = m.kind !== 'heist' && !info.noCar && !player.car;
    ui.show({
      title: info.title,
      html: info.html + (needCar ? '<p style="color:#ff8a80">You need a car for this one.</p>' : '') + (mission ? '<p style="color:#ff8a80">Finish your current job first.</p>' : ''),
      button: info.ok && !needCar && !mission ? 'Start' : 'OK',
      onAction: () => { ui.hide(); if (info.ok && !needCar && !mission) startMission(m); },
    });
  }

  function busted(pvpFine, byName) {
    const fine = pvpFine !== undefined ? pvpFine : Math.min(10000, Math.round(s.cash * 0.15));
    s.cash -= fine;
    if (player.car) { player.car.role = 'parked'; player.car = null; }
    const lostLoot = mission && mission.kind === 'heist' && mission.stage === 'escape';
    // The job's blown, but the crew can go again soon rather than wait out the full cooldown.
    if (lostLoot) s.heistNext[mission.idx] = Date.now() + 2 * 60000;
    const lostBag = (s.bag || []).length > 0;
    s.bag = [];
    if (mission && mission.kind === 'story') for (const st of mission.steps) if (st.carRef) st.carRef.keep = false;
    if (mission && (mission.kind === 'boost' || mission.kind === 'tow')) { if (mission.target) mission.target.keep = false; if (mission.truck) mission.truck.keep = false; }
    if (mission) { mission = null; }
    carried = null;
    officers.length = 0;
    clearStars(null);
    for (let i = cars.length - 1; i >= 0; i--) if (cars[i].role === 'leaving') cars.splice(i, 1);
    player.x = policeHQ.x;
    player.y = policeHQ.y + 50;
    sfx.bad();
    persist();
    ui.show({ title: '🚔 Busted!', html: `<p>${byName ? `${Online.escape(byName)} caught you and claimed your bounty.` : 'The police caught you.'} You paid a ${money(fine)} fine${lostLoot ? ' and the loot was taken' : ''}${lostBag ? '. They emptied your bag, too' : ''}.</p>${lostLoot ? '<p class="muted-note">The crew can try that job again in 2 minutes.</p>' : ''}`, button: 'Back to the streets', onAction: () => ui.hide() });
  }

  // ---------- Input ----------

  const keys = new Set();
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    keys.add(e.code);
    if (!overlayEl.hidden) return;
    if (e.code === 'Space') e.preventDefault();
    if (area) { if (e.code === 'KeyP' || e.code === 'Escape') pause(); if (e.code === 'KeyV') { toggleView(); cam3i.ready = false; } return; }
    if (e.code === 'KeyQ') switchGun();
    if (e.code === 'KeyG') grabOrThrow();
    if (e.code === 'KeyI') { invPanel(); return; }
    if (e.code === 'KeyJ') { bookPanel(); return; }
    if (e.code === 'KeyB') { boardPanel(); return; }
    if (/^Digit[1-6]$/.test(e.code)) useItem(ITEM_IDS[+e.code.slice(5) - 1]);
    if (e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'Enter') {
      if (player.car) exitCar(false); else enterNearest();
    }
    if (e.code === 'KeyM') mapOpen = !mapOpen;
    if (e.code === 'KeyV') toggleView();
    if (e.code === 'KeyH' && player.car) { sfx.horn(); player.car.honk = 0.3; }
    if (e.code === 'KeyP' || e.code === 'Escape') pause();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  const held = (...codes) => codes.some(c => keys.has(c));

  // Touch: drag anywhere to steer (and drive toward the drag); tap the buttons in the corner.
  let joy = null;
  const toCanvas = e => { const r = e.currentTarget.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; };
  const TOUCH_BTNS = [{ id: 'enter', x: W - 70, y: H - 150, r: 32, label: 'E' }, { id: 'brake', x: W - 150, y: H - 70, r: 32, label: '⏸' }];
  let touchBrake = false;
  const onDown = e => {
    const p = toCanvas(e);
    if (mapOpen) return mapClick(p);
    if (e.pointerType === 'mouse' && view3d && !area && !botIn && e.currentTarget === glCanvas) {
      // 3D with a mouse: the first click grabs the pointer for mouse aim; right button zooms in.
      if (document.pointerLockElement !== glCanvas) {
        if (e.button === 0) { try { glCanvas.requestPointerLock()?.catch?.(() => {}); } catch {} }
        return;
      }
      if (e.button === 2) { aim3.ads = true; return; }
    }
    if (e.pointerType === 'mouse' && e.button === 0 && s.gun && !area) { clickFire = true; return; }
    if (e.pointerType !== 'mouse') {
      const b = TOUCH_BTNS.find(b => Math.hypot(p.x - b.x, p.y - b.y) < b.r);
      if (b) {
        if (b.id === 'enter') { if (player.car) exitCar(false); else enterNearest(); }
        else touchBrake = e.pointerId;
        return;
      }
    }
    joy = { id: e.pointerId, sx: p.x, sy: p.y, x: p.x, y: p.y };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
  };
  const onMove = e => { if (joy && joy.id === e.pointerId) { const p = toCanvas(e); joy.x = p.x; joy.y = p.y; } };
  const endPtr = e => { if (joy && joy.id === e.pointerId) joy = null; if (touchBrake === e.pointerId) touchBrake = false; if (e.pointerType === 'mouse') clickFire = false; };
  addEventListener('pointerup', e => { if (e.pointerType === 'mouse') { if (e.button === 2) aim3.ads = false; else clickFire = false; } });
  addEventListener('blur', () => { clickFire = false; aim3.ads = false; });

  // Mouse aim in 3D. Click the view and the pointer locks: on foot the mouse turns you and an
  // over-the-shoulder camera (WASD walks and strafes), and shots go where the crosshair is; hold
  // the right button to zoom. In a car the mouse swings the camera round for drive-bys and it
  // drifts back behind the car when you let go. Esc frees the cursor and pauses; menus free it too.
  const aim3 = { pitch: 0.06, off: 0, cp: 0, idle: 0, ads: false, zoom: 0, quiet: false, hit: 0, kick: 0, car: null, tip: false };
  const SENS = 0.0024;
  const aimLocked = () => !botIn && view3d && !area && document.pointerLockElement === glCanvas;
  function releaseAim() {
    aim3.ads = false;
    if (document.pointerLockElement) { aim3.quiet = true; document.exitPointerLock?.(); }
  }
  addEventListener('mousemove', e => {
    if (!aimLocked() || !overlayEl.hidden) return;
    const k = SENS * (1 - aim3.zoom * 0.5), mx = clamp(e.movementX || 0, -150, 150) * k, my = clamp(e.movementY || 0, -150, 150) * k;
    if (player.car) {
      aim3.off = clamp(aim3.off + mx, -Math.PI, Math.PI);
      aim3.cp = clamp(aim3.cp - my, -0.15, 0.75);
      aim3.idle = 0;
    } else {
      player.a += mx;
      aim3.pitch = clamp(aim3.pitch - my, -0.5, 1.05);
    }
  });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement) {
      if (!aim3.tip) { aim3.tip = true; say('Mouse aim', 'Move to look · click to fire · right-click to zoom · Esc frees the mouse', 3, '#80deea'); }
      return;
    }
    clickFire = false; aim3.ads = false;
    if (aim3.quiet) { aim3.quiet = false; return; }
    if (overlayEl.hidden) pause();          // Esc frees the cursor, and pauses
  });
  for (const el of [canvas, document.getElementById('game3d')]) {
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', endPtr);
    el.addEventListener('pointercancel', endPtr);
    el.addEventListener('contextmenu', e => e.preventDefault());
  }

  // botIn: the playtest bot's controls (dev only), used instead of the keyboard when set.
  let botIn = null;
  function controls() {
    if (botIn) return { x: botIn.x || 0, y: botIn.y || 0, stick: null, brake: !!botIn.brake, boost: !!botIn.boost, grab: !!botIn.grab };
    let x = 0, y = 0;
    if (held('KeyW', 'ArrowUp')) y -= 1;
    if (held('KeyS', 'ArrowDown')) y += 1;
    if (held('KeyA', 'ArrowLeft')) x -= 1;
    if (held('KeyD', 'ArrowRight')) x += 1;
    let stick = null;
    if (joy) {
      const dx = joy.x - joy.sx, dy = joy.y - joy.sy, m = Math.hypot(dx, dy);
      if (m > 8) stick = { x: dx / m, y: dy / m, m: Math.min(1, m / 60) };
    }
    return { x, y, stick, brake: held('Space') || touchBrake !== false, boost: held('ShiftLeft', 'ShiftRight') };
  }

  // ---------- Progress: everything there is to finish ----------
  function progressList() {
    const buyable = Object.keys(CARS).filter(id => !CARS[id].hidden && !CARS[id].extra && CARS[id].price > 0);
    const jobs = [['Taxi: 10 fares', (s.fares || 0) >= 10], ['Pizza run', (s.deliveries || 0) > 0], ['Street race gold', s.raceMedal === 0], ['Courier run', (s.couriers || 0) > 0], ['Tow shift', (s.tows || 0) > 0],
      ['Boost a car', (s.boosts || 0) > 0], ['Burgle a house', (s.burgles || 0) > 0], ['Hold up a shop', (s.holdups || 0) > 0], ['Rob an armored truck', (s.trucks || 0) > 0], ['Shady delivery', (s.shady || 0) > 0]];
    return [
      { icon: '📖', label: 'Story chapters', have: Math.min(s.story || 0, ACT1), need: ACT1 },
      { icon: '💼', label: 'Heists', have: HEISTS.filter((h, i) => !h.world && s.heistDone[i] > 0).length, need: HEISTS.filter(h => !h.world).length },
      { icon: '🚗', label: 'Cars', have: buyable.filter(id => s.owned.includes(id)).length, need: buyable.length },
      { icon: '⚙️', label: 'Perks maxed', have: PERKS.filter(p => s.perks[p.id] >= p.costs.length).length, need: PERKS.length },
      { icon: '🔫', label: 'Guns', have: Object.keys(GUNS).filter(id => !GUNS[id].extra && (s.guns || {})[id] !== undefined).length, need: Object.keys(GUNS).filter(id => !GUNS[id].extra).length },
      { icon: '🧰', label: 'Jobs', have: jobs.filter(j => j[1]).length, need: jobs.length, todo: jobs.filter(j => !j[1]).map(j => j[0]) },
      { icon: '📦', label: 'Packages', have: s.pkgs.length, need: packages.length },
      { icon: '🦘', label: 'Stunt jumps', have: s.stunts.length, need: ramps.length },
    ];
  }
  // Port Sol and the Moon have checklists of their own.
  function worldProgress() {
    const ids = HEISTS.map((h, i) => i).filter(heistHere);
    const story = LOCAL_STORY ? [] : STORY.map((c, i) => i).filter(i => (STORY[i].world || 'city') === WORLD_ID);
    const L = [
      { icon: '📖', label: 'Story chapters', have: LOCAL_STORY ? s.wx[WORLD_ID].story || 0 : story.filter(i => (s.story || 0) > i).length, need: LOCAL_STORY ? LOCAL_STORY.length : story.length },
      { icon: WD.pkgIcon, label: WD.pkgName[0].toUpperCase() + WD.pkgName.slice(1) + 's', have: s.pkgs.length, need: packages.length },
      { icon: '🦘', label: 'Stunt jumps', have: s.stunts.length, need: ramps.length },
      { icon: '🏁', label: 'Race finished', have: (raceRec().raceBest ? 1 : 0), need: 1 },
    ];
    if (ids.length) L.splice(1, 0, { icon: '💼', label: 'Heists', have: ids.filter(i => s.heistDone[i] > 0).length, need: ids.length });
    const props = PROPS.filter(p => p.world === WORLD_ID);
    if (props.length) L.push({ icon: '🏢', label: 'Properties', have: props.filter(p => hasProp(p.id)).length, need: props.length });
    return L;
  }
  function progressPct() { const L = progressList(); return Math.floor(L.reduce((t, p) => t + p.have / p.need, 0) / L.length * 100); }
  function progressHtml() {
    if (WORLD_ID !== 'city') {
      const L = worldProgress(), pct = Math.floor(L.reduce((t, p) => t + Math.min(1, p.have / p.need), 0) / L.length * 100);
      return `<p style="margin:6px 0 4px"><b>${WD.name} completion: ${pct}%</b></p><div class="gc-progs">${L.map(p => `<div class="gc-prog${p.have >= p.need ? ' done' : ''}"><span>${p.icon}</span><b>${p.label}</b><em>${p.have >= p.need ? '✓' : `${p.have}/${p.need}`}</em></div>`).join('')}</div>`;
    }
    const L = progressList(), todo = (L.find(p => p.todo) || {}).todo || [];
    const cells = L.map(p => `<div class="gc-prog${p.have >= p.need ? ' done' : ''}"><span>${p.icon}</span><b>${p.label}</b><em>${p.have >= p.need ? '✓' : `${p.have}/${p.need}`}</em></div>`).join('');
    return `<p style="margin:6px 0 4px"><b>City completion: ${progressPct()}%</b></p><div class="gc-progs">${cells}</div>${todo.length && todo.length <= 4 ? `<p class="muted-note" style="margin:4px 0 0">Jobs left: ${todo.join(', ')}</p>` : ''}`;
  }
  function pause() {
    if (!overlayEl.hidden) return;
    persist();
    const lg = window.GCLedger?.status(), board = lg === 'live' ? `🏆 Leaderboard: ${money(GCLedger.total() || 0)} checked` : lg === 'off' ? '' : '🏆 Leaderboard offline: earnings now don\'t count toward it';
    ui.show({ title: 'Paused', html: `<p>${money(s.cash)} · lifetime ${money(s.lifetime)}</p>${board ? `<p class="muted-note">${board}</p>` : ''}${progressHtml()}${live.on ? '<p class="muted-note">Your friend keeps playing while you\'re paused.</p>' : ''}${onlineHtml()}`, button: 'Resume', onAction: () => ui.hide(), onRender: p => {
      viewButton(p, () => { ui.hide(); pause(); });
      wireOnline(p, () => { ui.hide(); pause(); });
      p.insertAdjacentHTML('beforeend', '<div class="menu" style="margin-top:8px"><button class="btn secondary" type="button" data-world>World map</button><button class="btn secondary" type="button" data-book>Story book (J)</button></div>');
      p.querySelector('[data-book]')?.addEventListener('click', bookPanel);
      p.querySelector('[data-world]')?.addEventListener('click', () => worldMapPanel(null));
    } });
  }
  Arcade.onBlur(pause);

  // ---------- Update ----------

  const camX = () => cam.x + W / 2 / cam.z, camY = () => cam.y + H / 2 / cam.z;
  const cam = { x: 0, y: 0, z: 1 };

  // Walking pace: Speed stat, Turbo Soda, and a heavy crate (no sprinting, and slower).
  // Stamina: sprinting drains it; run it dry and you're winded (no sprint) until it's back to 35%,
  // and it only starts refilling half a second after you let go of Shift.
  let sprinting = false;
  function sprintGate(boost) {
    const heavy = mission && mission.kind === 'shady' && mission.heavy;
    if (player.winded && player.stam >= stamCap() * 0.35) player.winded = false;
    return boost && !heavy && !player.winded && player.stam > 0;
  }
  function tickStamina(dt) {
    if (sprinting) {
      player.stam = Math.max(0, player.stam - dt * 16);
      player.stamRest = 0.5;
      if (player.stam <= 0 && !player.winded) { player.winded = true; say('Winded!', 'Catch your breath before you can sprint again', 1.2, '#ffcc80'); }
    } else if ((player.stamRest = Math.max(0, (player.stamRest || 0) - dt)) <= 0) {
      player.stam = Math.min(stamCap(), player.stam + dt * (player.winded ? 14 : 22));
    }
  }
  function footSpeed(boost) {
    const heavy = mission && mission.kind === 'shady' && mission.heavy;
    sprinting = sprintGate(boost);
    const k = (1 + stat('speed') * 0.06) * (buffOn('soda') ? 1.4 : 1) * (heavy ? 0.7 + stat('strength') * 0.06 : 1);
    return (sprinting ? 210 : 130) * k;
  }
  function updatePlayer(dt) {
    const c = controls();
    if (player.car) sprinting = false;
    if (player.car) {
      const car = player.car;
      let throttle = -c.y, steer = c.x;
      if (c.stick && view3d) {
        // Touch in 3D: the stick is a wheel and pedals (up to drive, sideways to steer).
        steer = clamp(c.stick.x * 1.5, -1, 1);
        throttle = -c.stick.y * c.stick.m;
      } else if (c.stick) {
        // Touch: point the stick where you want to go.
        const want = Math.atan2(c.stick.y, c.stick.x), d = angDiff(want, car.a);
        steer = clamp(d * 2, -1, 1);
        throttle = Math.abs(d) > 2.4 ? -c.stick.m : c.stick.m;
      }
      drive(car, throttle, steer, c.brake, c.boost, dt);
      if (!c.boost && player.nitro < nitroCap()) player.nitro = Math.min(nitroCap(), player.nitro + dt * 0.25);
      player.x = car.x; player.y = car.y;
    } else if (aimLocked()) {
      // Mouse aim on foot: the mouse faces you, W/S walk, A/D strafe; zooming in slows you to a walk.
      const fwd = -c.y, side = c.x, m = Math.hypot(fwd, side);
      const sp = footSpeed(c.boost && fwd > 0 && !aim3.ads) * (fwd < 0 ? 0.65 : fwd > 0 ? 1 : 0.85) * (aim3.ads ? 0.55 : 1);
      if (m) {
        const ca = Math.cos(player.a), sa = Math.sin(player.a);
        player.vx = (ca * fwd - sa * side) / m * sp;
        player.vy = (sa * fwd + ca * side) / m * sp;
        player.walk += dt * (sprinting ? 14 : 9);
      } else { player.vx = 0; player.vy = 0; }
      player.x += player.vx * dt;
      player.y += player.vy * dt;
      collideWorld(player, o => [[o.x, o.y]], 8);
    } else if (view3d) {
      // On foot in 3D: turn with left/right, walk with up/down; the camera follows behind.
      let turn = c.x, move = -c.y;
      if (c.stick) { turn = c.stick.x * c.stick.m; move = -c.stick.y * c.stick.m; }
      player.a += turn * 3.2 * dt;
      const sp = footSpeed(c.boost && move > 0) * (move < 0 ? 0.6 : 1) * move;
      player.vx = Math.cos(player.a) * sp;
      player.vy = Math.sin(player.a) * sp;
      if (move || turn) player.walk += dt * (sprinting ? 14 : 9);
      player.x += player.vx * dt;
      player.y += player.vy * dt;
      collideWorld(player, o => [[o.x, o.y]], 8);
    } else {
      let mx = c.x, my = c.y;
      if (c.stick) { mx = c.stick.x * c.stick.m; my = c.stick.y * c.stick.m; }
      const m = Math.hypot(mx, my), sp = footSpeed(c.boost && m > 0);
      if (m > 0) {
        player.vx = mx / Math.max(1, m) * sp;
        player.vy = my / Math.max(1, m) * sp;
        player.a = Math.atan2(my, mx);
        player.walk += dt * (sprinting ? 14 : 9);
      } else { player.vx = 0; player.vy = 0; }
      player.x += player.vx * dt;
      player.y += player.vy * dt;
      collideWorld(player, o => [[o.x, o.y]], 8);
    }
    tickStamina(dt);
  }

  function updateTraffic(car, dt) {
    const ai = car.ai;
    if (!ai) { drive(car, 0, 0, true, false, dt); return; }
    const target = ai.phase === 'turn' ? aiExit(car) : aiApproach(car);
    const dx = target.x - car.x, dy = target.y - car.y, dd = Math.hypot(dx, dy);
    if (dd < 16) {
      if (ai.phase !== 'turn') {
        // At the junction: pick a way on (never straight back), staying inside the city.
        const opts = [0, 1, 3].map(t => (ai.d + t) % 4).filter(nd => {
          const [ex, ey] = DIRS[nd];
          const ni = ai.i + ex, nj = ai.j + ey;
          return ni >= 0 && nj >= 0 && ni <= N && nj <= N;
        });
        ai.nd = opts.length ? (Math.random() < 0.55 && opts.includes(ai.d) ? ai.d : Arcade.pick(opts)) : (ai.d + 2) % 4;
        ai.phase = 'turn';
      } else {
        const [ex, ey] = DIRS[ai.nd];
        ai.d = ai.nd;
        ai.i += ex; ai.j += ey;
        ai.phase = 'go';
      }
    }
    // Slow for anything in front.
    const fx_ = Math.cos(car.a), fy = Math.sin(car.a);
    let blocked = false;
    const check = (ox, oy) => {
      const rx = ox - car.x, ry = oy - car.y, ahead = rx * fx_ + ry * fy, side = Math.abs(-rx * fy + ry * fx_);
      if (ahead > 0 && ahead < 70 && side < 22) blocked = true;
    };
    if (ai.wait <= 0) {
      for (const o of cars) if (o !== car && Math.abs(o.x - car.x) < 80 && Math.abs(o.y - car.y) < 80) check(o.x, o.y);
      if (!player.car) check(player.x, player.y);
    } else ai.wait -= dt;
    if (blocked) { ai.stuck += dt; if (ai.stuck > 2.5) { ai.wait = 1.2; ai.stuck = 0; car.honk = 0.3; } } else ai.stuck = 0;
    const want = Math.atan2(dy, dx), d = angDiff(want, car.a);
    const turning = ai.phase === 'turn' && ai.nd !== ai.d;
    const targetSpeed = blocked ? 0 : turning ? 105 : ai.speed;
    const vF = fwdSpeed(car);
    const throttle = blocked ? (vF > 5 ? -0.8 : 0) : vF < targetSpeed ? 0.7 : vF > targetSpeed + 30 ? -0.6 : 0;
    drive(car, throttle, clamp(d * 2.5, -1, 1), false, false, dt);
  }

  function updateCop(car, dt) {
    // Part of a roadblock: parked across the road, lights on.
    if (car.block) { drive(car, 0, 0, true, false, dt); car.siren += dt; return; }
    const d = Math.hypot(player.x - car.x, player.y - car.y);
    let tx, ty, searching = false;
    // While anyone has eyes on you (another cruiser, the chopper) the radio says where you are.
    if (seen && (d < 280 || clearLine(car.x, car.y, player.x, player.y))) {
      const v = player.car ? { x: player.car.vx, y: player.car.vy } : { x: player.vx, y: player.vy };
      let lead = player.car ? 0.35 : 0.1, side = 0;
      // Far enough off to play a part: interceptors aim where you'll be, flankers come alongside.
      if (d > 240 && car.tactic === 'intercept') lead = 1.2;
      else if (d > 240 && car.tactic === 'flank') side = 130;
      tx = player.x + v.x * lead;
      ty = player.y + v.y * lead;
      if (side) { const sp = Math.hypot(v.x, v.y) || 1; tx += -v.y / sp * side * car.flankSide; ty += v.x / sp * side * car.flankSide; }
      car.nav = null;
      car.search = null;
    } else {
      // Otherwise drive the road grid, one junction at a time: toward you if you're spotted, or
      // to search points round where you were last seen (spreading out as the search goes on).
      let goal = player;
      if (!seen) {
        searching = true;
        car.searchT = (car.searchT || 0) + dt;
        if (!car.search || car.searchT > 14 || Math.hypot(car.search.x - car.x, car.search.y - car.y) < 90) {
          // A widening spiral round where you were last seen; each car starts at its own angle.
          car.spin = (car.spin || 0) + 2.4;
          const r = 60 + evadeT * 32;
          car.search = { x: clamp(lastSeen.x + Math.cos(car.spin) * r, R, WORLD - R), y: clamp(lastSeen.y + Math.sin(car.spin) * r, R, WORLD - R) };
          car.searchT = 0;
        }
        goal = car.search;
      }
      const i = clamp(Math.round((car.x - R / 2) / P), 0, N), j = clamp(Math.round((car.y - R / 2) / P), 0, N);
      if (!car.nav || Math.hypot(car.nav.x - car.x, car.nav.y - car.y) < 40) {
        const here = iPos(i, j);
        if (Math.hypot(here.x - car.x, here.y - car.y) > 60 && !car.nav) car.nav = here;
        else {
          let best = null, bd = Infinity;
          for (const [ex, ey] of DIRS) {
            const ni = i + ex, nj = j + ey;
            if (ni < 0 || nj < 0 || ni > N || nj > N) continue;
            const p = iPos(ni, nj), pd = Math.hypot(p.x - goal.x, p.y - goal.y);
            if (pd < bd) { bd = pd; best = p; }
          }
          car.nav = best;
        }
      }
      tx = car.nav.x; ty = car.nav.y;
    }
    const want = Math.atan2(ty - car.y, tx - car.x), da = angDiff(want, car.a);
    let throttle = Math.abs(da) > 2.2 && fwdSpeed(car) < 60 ? -1 : searching ? 0.75 : 1;
    // Stuck against something: back up and turn.
    if (speedOf(car) < 25) car.stuck += dt; else car.stuck = Math.max(0, car.stuck - dt);
    if (car.stuck > 1.2) { throttle = -1; if (car.stuck > 2.4) car.stuck = 0; }
    drive(car, throttle, clamp(da * 3, -1, 1) * (throttle < 0 ? -1 : 1), Math.abs(da) > 1.2 && speedOf(car) > 260, false, dt);
    car.siren += dt;
  }

  function updateCars(dt) {
    for (const car of cars) {
      if (car === player.car || car.ghost) continue;
      if (car.role === 'traffic') updateTraffic(car, dt);
      else if (car.role === 'cop') { car.stuck = car.stuck || 0; updateCop(car, dt); }
      else drive(car, 0, 0, true, false, dt);
      if (car.honk > 0) car.honk -= dt;
    }
    for (const car of cars) if (!car.ghost) { moveCar(car, dt); checkRamps(car); }
    // Car-on-car collisions, only between nearby pairs. Other players' cruisers only touch your car.
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      if ((a.ghost || b.ghost) && ((a.ghost && b.ghost) || (a !== player.car && b !== player.car))) continue;
      if (Math.abs(a.x - b.x) < 70 && Math.abs(a.y - b.y) < 70) carVsCar(a, b);
    }
    // A walking player gets nudged by cars rather than hurt.
    if (!player.car) for (const c of cars) {
      const d = Math.hypot(c.x - player.x, c.y - player.y);
      if (d < c.T.wid * 0.6 + 8 && d > 0) {
        player.x += (player.x - c.x) / d * (c.T.wid * 0.6 + 8 - d);
        player.y += (player.y - c.y) / d * (c.T.wid * 0.6 + 8 - d);
      }
    }
    // Keep the traffic and cop counts near their targets, and clear out far-away cars.
    const px = camX(), py = camY();
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      if (c === player.car) continue;
      const d = Math.hypot(c.x - px, c.y - py);
      const keepOwned = c.role === 'parked' && s.owned.includes(c.type) && d < 2600;
      if (c.keep) continue;
      if ((d > (view3d ? 1700 : 1500) && !keepOwned) || (c.role === 'leaving' && d > 700) || (c.role === 'wreck' && d > 1000)) cars.splice(i, 1);
    }
    const traffic = cars.filter(c => c.role === 'traffic').length;
    if (traffic < (view3d ? 42 : 54) * (mission && mission.kind === 'race' ? 0.4 : 1) * (ON_MOON ? 0.25 : 1)) spawnTraffic();
    const cops = cars.filter(c => c.role === 'cop').length;
    copCool = stars ? Math.max(0, copCool - dt) : 0;
    if (cops < Math.ceil([0, 1, 2, 3, 4, 6, 8, 10, 12][stars] * POLICE.count) && copCool <= 0 && Math.random() < dt * 1.5) spawnCop();
    updateArmored(dt);
  }

  function updatePeds(dt) {
    while (peds.length < STYLE.peds) { const n = peds.length; spawnPed(); if (peds.length === n) break; }
    for (let i = peds.length - 1; i >= 0; i--) {
      const p = peds[i];
      p.step += dt * 8;
      if (Math.hypot(p.x - camX(), p.y - camY()) > 1300) { peds.splice(i, 1); continue; }
      if (p.dive > 0) {
        p.dive -= dt;
        p.x += p.dvx * dt; p.y += p.dvy * dt;
        p.dvx *= Math.exp(-3 * dt); p.dvy *= Math.exp(-3 * dt);
        collideWorld(p, o => [[o.x, o.y]], 6);
        p.vx = p.vy = 0;
        continue;
      }
      // Dive out of the way of anything fast coming at you.
      for (const c of cars) {
        const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy), sp = speedOf(c);
        if (d < 26 + sp * 0.18 && sp > 70) {
          const toward = (c.vx * dx + c.vy * dy) / (sp * d + 1e-6);
          if (toward > 0.3 || d < 24) {
            const sx = -c.vy / sp, sy = c.vx / sp, side = Math.sign(sx * dx + sy * dy) || 1;
            p.dvx = sx * side * 260; p.dvy = sy * side * 260;
            p.dive = 0.45;
            p.flee = 3;
            if (Gfx.rand() < 0.4) pops.add(Arcade.pick(['Whoa!', 'Hey!', 'Watch it!', 'Yikes!']), p.x, p.y - 20, { color: '#fff', size: 14, life: 0.8 });
            break;
          }
        }
      }
      if (p.dive > 0) continue;
      const [tx, ty] = pedTarget(p);
      const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1, sp = p.speed * (p.flee > 0 ? 2.6 : 1);
      p.flee = Math.max(0, p.flee - dt);
      p.x += dx / d * Math.min(d, sp * dt);
      p.y += dy / d * Math.min(d, sp * dt);
      p.a = Math.atan2(dy, dx);
    }
  }

  // The chase. Cruisers see you along clear streets; from four stars a helicopter sweeps a
  // spotlight, and it only sees what's in the beam. Out of everyone's sight, the police search
  // round where they last saw you, and give up once the search runs out (searchNeed seconds).
  // The chopper is quick but not as quick as a fast car, and park trees hide you from it.
  function underCover() {
    const blk = blockAt(player.x, player.y);
    return !!blk && blk.kind === 'park' && blk.trees.some(t => Math.hypot(t.x - player.x, t.y - player.y) < t.r + 16);
  }
  function updateHeli(dt) {
    heliCool = Math.max(0, heliCool - dt);
    if (stars >= POLICE.heli && !heli && heliCool <= 0) {
      // It flies in from the edge of the screen, toward the last sighting.
      const a = Math.random() * TAU;
      heli = { x: lastSeen.x + Math.cos(a) * 700, y: lastSeen.y + Math.sin(a) * 700, a: 0, hp: HELI_HP, flash: 0 };
      heli.sx = heli.x; heli.sy = heli.y;
    }
    if (!heli) return false;
    if (stars < POLICE.heli) { heli = null; return false; }
    // The beam heads for you while you're seen, and sweeps a widening circle when you're not.
    let tx, ty;
    if (seen) { tx = player.x; ty = player.y; }
    else {
      const r = 80 + evadeT * 26;
      tx = lastSeen.x + Math.cos(time * 0.9) * r;
      ty = lastSeen.y + Math.sin(time * 0.9) * r;
    }
    const dx = tx - heli.sx, dy = ty - heli.sy, d = Math.hypot(dx, dy), step = HELI_SPEED * (1 + (stars - 4) * 0.06) * dt;
    if (d > step) { heli.sx += dx / d * step; heli.sy += dy / d * step; } else { heli.sx = tx; heli.sy = ty; }
    // The body hangs back a little from where its light is pointed.
    heli.x = Gfx.approach(heli.x, heli.sx - 90, 2, dt);
    heli.y = Gfx.approach(heli.y, heli.sy - 70, 2, dt);
    heli.a += dt * 20;
    heli.flash = Math.max(0, heli.flash - dt);
    return !underCover() && Math.hypot(player.x - heli.sx, player.y - heli.sy) < HELI_BEAM;
  }
  // Shot down... well, shot at enough that it pulls back for repairs. Nobody gets hurt.
  function heliDown() {
    if (!heli) return;
    for (let i = 0; i < 30; i++) fx.emit({ x: heli.x, y: heli.y, vx: Gfx.rand(-160, 160), vy: Gfx.rand(-160, 160), drag: 2, life: Gfx.rand(0.5, 1.2), size: Gfx.rand(3, 6), color: Gfx.rand() < 0.5 ? '#ff9800' : '#616161', shape: 'square', spin: 5 });
    pops.add('Chopper pulling back!', heli.x, heli.y - 30, { color: '#80deea', size: 20, life: 1.6 });
    queueFx(1, heli.x, heli.y);
    heli = null;
    heliCool = 75;
    s.choppers = (s.choppers || 0) + 1;
    Arcade.flag('getaway-chopper');
    shake.add(0.3);
    sfx.crash(500);
  }
  function updateWanted(dt) {
    if (stars <= 0) { seen = false; heliCool = Math.max(0, heliCool - dt); return; }
    const heliSees = updateHeli(dt);
    seen = copSees(stars >= 6 ? 560 : 500) || heliSees || officerSees(320);
    if (seen) { evadeT = 0; unseenT = 0; lastSeen = { x: player.x, y: player.y }; }
    else {
      unseenT += dt;
      // The police scanner perk tells you where they're looking: the search ends sooner.
      evadeT += dt * (1 + s.perks.scanner * 0.3 + (buffOn('scanner') ? 0.4 : 0));
      if (evadeT >= searchNeed()) clearStars(stars >= 6 ? 'You vanished!' : 'You lost them!');
    }
    // Busted: stopped (or on foot) with a cop right on you.
    let close = false;
    for (const c of cars) if (c.role === 'cop' && !c.broken && Math.hypot(c.x - player.x, c.y - player.y) < (player.car ? 70 : 60)) close = true;
    if (officerNear(player.car ? 40 : 26)) close = true;
    const stopped = !player.car || speedOf(player.car) < 80;
    if (close && stopped) bustT += dt * (player.car ? 1 : 1.6);
    else bustT = Math.max(0, bustT - dt * 0.7);
    if (bustT > bustNeed()) busted();
  }

  function updateWorldBits(dt) {
    const here = player.car || player;
    for (const p of packages) {
      if (s.pkgs.includes(p.id)) continue;
      if (Math.hypot(p.x - here.x, p.y - here.y) < 26) {
        s.pkgs.push(p.id);
        earn(ON_MOON ? 600 : WORLD_ID === 'city' ? 250 : 400, p.x, p.y - 30, `${WD.pkgIcon} ${s.pkgs.length}/${packages.length}`, 'pkg');
        sfx.pickup();
        if (s.pkgs.length >= 20) Arcade.flag('getaway-packages');
        if (s.pkgs.length === packages.length) { earn(10000, p.x, p.y - 60, 'FOUND THEM ALL', 'pkgAll'); say(`Every ${WD.pkgName} found!`, '+$10,000', 3, '#ffd54f'); }
        persist();
      }
    }
    // Front doors (on foot): in you go.
    doorCool = Math.max(0, doorCool - 1 / 60);
    if (!player.car && doorCool <= 0) {
      // The door you just came out of (or were turned away from) waits until you've walked off.
      if (lastDoor && Math.hypot(lastDoor.x - player.x, lastDoor.y - player.y) > 40) lastDoor = null;
      for (const d of doors) if (d !== lastDoor && Math.abs(d.x - player.x) < 14 && Math.abs(d.y - player.y) < 12) { lastDoor = d; enterArea(d); doorCool = 1; break; }
    }
    // Markers.
    let on = null;
    for (const m of markers) if (Math.hypot(m.x - here.x, m.y - here.y) < 40 && (!player.car || speedOf(player.car) < 120)) on = m;
    if (on && on !== inMarker) {
      if (on.kind === 'hideout') {
        if (stars > 0 && hasProp('loft') && !seen) clearStars('Safe in the loft. They lost you.');
        else if (stars > 0) say('Not with cops on your tail!', hasProp('loft') ? 'They can see you: break line of sight, then come back' : 'Lose them first: the hideout stays secret', 2, '#ff8a80');
        else if (!mission) { if (player.car) player.car.vx = player.car.vy = 0; collectTill(player.x, player.y); hideoutPanel(); }
      } else if (on.kind === 'paint') {
        if (stars > 0 && player.car && seen) say('They saw you pull in!', 'Get out of sight before a respray', 2, '#ff8a80');
        else if (stars > 0 && player.car) {
          const cost = 400 * stars * (hasProp('garage') ? 0.5 : 1);
          if (s.cash >= cost) {
            s.cash -= cost;
            player.car.color = Arcade.pick(['#e53935', '#43a047', '#1e88e5', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#f06292']);
            player.car.hp = player.car.T.hp;
            player.car.flat = false;
            clearStars(`Fresh paint! (−${money(cost)})`);
          } else say('Not enough cash for a respray', `${money(cost)} needed`, 2, '#ff8a80');
        } else if (stars > 0) say('Bring a car to respray', '', 1.6, '#80deea');
        else if (player.car && (player.car.hp < player.car.T.hp || player.car.flat)) { player.car.hp = player.car.T.hp; player.car.flat = false; say('Car fixed up', 'Free when you are not wanted', 1.6, '#80deea'); }
      } else if (on.kind === 'dealer') { if (player.car) player.car.vx = player.car.vy = 0; dealerPanel(); }
      else if (on.kind === 'police' || on.kind === 'herald') { /* nothing to do here */ }
      else if (on.kind === 'casino') { if (player.car) player.car.vx = player.car.vy = 0; openCasino(on); }
      else if (on.kind === 'airbase') { if (player.car) player.car.vx = player.car.vy = 0; worldMapPanel('airbase'); }
      else if (on.kind === 'guns') { if (player.car) player.car.vx = player.car.vy = 0; gunPanel(); }
      else if (on.kind === 'pawn') { if (player.car) player.car.vx = player.car.vy = 0; pawnPanel(); }
      else if (on.kind === 'metro') {
        if (player.car) player.car.vx = player.car.vy = 0;
        // Wanted and not clean yet: wait on the platform; the ticket window opens when it's safe.
        if (metroBlock()) metroWait = on;
        else metroPanel(on);
      }
      else if (on.kind === 'fixer') { if (player.car) player.car.vx = player.car.vy = 0; fixerPanel(on); }
      else if (on.kind === 'realty') { if (player.car) player.car.vx = player.car.vy = 0; realtyPanel(on); }
      else if (on.kind === 'ferry') { if (!mission) { if (player.car) player.car.vx = player.car.vy = 0; ferryPanel(on); } }
      else if (on.kind === 'rocket') { if (!mission) { if (player.car) player.car.vx = player.car.vy = 0; rocketPanel(on); } }
      else if (on.kind === 'story') { if (!mission) { if (player.car) player.car.vx = player.car.vy = 0; storyPanel(); } }
      else if (!mission || mission.kind === 'heist') { if (player.car) player.car.vx = player.car.vy = 0; if (!(mission && mission.target === on)) missionPanel(on); }
    }
    inMarker = on;
  }

  let saveT = 0, doorCool = 0, lastDoor = null;
  function update(dt) {
    time += dt;
    dayT = (dayT + dt / 480) % 1;
    updateProps2(dt);
    if (area) {
      // Inside: the city waits. Only you, the room and the people online move.
      updateArea(dt);
      updateOnline(dt);
      if (mission && mission.kind === 'story') updateStory(dt);
      pops.update(dt);
      if (banner) { banner.t -= dt; if (banner.t <= 0) banner = null; }
      return;
    }
    updatePlayer(dt);
    updateGun(dt);
    updateOnline(dt);
    updatePvp(dt);
    updateCars(dt);
    updatePeds(dt);
    updateOfficers(dt);
    updateGangs(dt);
    updateRoadblocks(dt);
    updateProps(dt);
    updateBuffs(dt);
    updateWanted(dt);
    updateMission(dt);
    updateWorldBits(dt);
    updateMetroWait();
    fx.update(dt);
    pops.update(dt);
    shake.update(dt);
    if (banner) { banner.t -= dt; if (banner.t <= 0) banner = null; }
    if (tipLater && (tipLater.t -= dt) <= 0) { if (tipLater.force || (stars >= 4 && heli)) say(tipLater.text, tipLater.sub, 3.4, '#80deea'); tipLater = null; }
    // Camera: pulls ahead of the car and zooms out with speed.
    const pc = player.car, sp = pc ? speedOf(pc) : 0;
    const zt = pc ? clamp(1.05 - sp / 1400, 0.66, 1) : 1.15;
    cam.z = Gfx.approach(cam.z, zt, 1.5, dt);
    const lx = pc ? pc.vx * 0.35 : 0, ly = pc ? pc.vy * 0.35 : 0;
    const tx = player.x + lx - W / 2 / cam.z, ty = player.y + ly - H / 2 / cam.z;
    cam.x = Gfx.approach(cam.x, tx, 4, dt);
    cam.y = Gfx.approach(cam.y, ty, 4, dt);
    saveT += dt;
    if (saveT > 10) { saveT = 0; persist(); }
    // Sound.
    if (audio) {
      const muted = Arcade.load('muted', false);
      const now = audio.currentTime;
      engineGain.gain.setTargetAtTime(!muted && pc ? 0.03 + Math.min(0.03, sp / 15000) : 0, now, 0.08);
      engineOsc.frequency.setTargetAtTime(45 + sp * 0.28 + (keys.has('KeyW') || keys.has('ArrowUp') ? 15 : 0), now, 0.08);
      let near = Infinity;
      for (const c of cars) if ((c.role === 'cop' && stars > 0) || (c.ghost && !c.broken)) near = Math.min(near, Math.hypot(c.x - player.x, c.y - player.y));
      sirenGain.gain.setTargetAtTime(!muted && near < 900 ? 0.012 * (1 - near / 900) : 0, now, 0.1);
      sirenOsc.frequency.setTargetAtTime(Math.floor(time * 2.5) % 2 ? 640 : 880, now, 0.02);
    }
  }

  // ---------- Drawing ----------

  // The ground (roads, sidewalks, parks) is drawn once into 512 px tiles, made as they're needed.
  const TILE = 512, tiles = new Map();
  function groundTile(tx, ty) {
    const key = tx * 100 + ty;
    let t = tiles.get(key);
    if (t) return t;
    t = document.createElement('canvas');
    t.width = t.height = TILE;
    const g = t.getContext('2d');
    g.translate(-tx * TILE, -ty * TILE);
    const x0 = tx * TILE, y0 = ty * TILE;
    g.fillStyle = THEME.road;
    g.fillRect(x0, y0, TILE, TILE);
    // Asphalt grain.
    const r = Gfx.rng(key + 7);
    for (let k = 0; k < 300; k++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)'; g.fillRect(x0 + r() * TILE, y0 + r() * TILE, 2, 2); }
    // Lane markings.
    for (let i = 0; i <= N; i++) {
      const c = roadC(i);
      g.fillStyle = THEME.line;
      g.fillRect(x0, c - 2, TILE, 1.5); g.fillRect(x0, c + 0.5, TILE, 1.5);
      g.fillRect(c - 2, y0, 1.5, TILE); g.fillRect(c + 0.5, y0, 1.5, TILE);
    }
    for (const blk of allBlocks) {
      if (blk.x2 + 20 < x0 || blk.x1 - 20 > x0 + TILE || blk.y2 + 20 < y0 || blk.y1 - 20 > y0 + TILE) continue;
      // Crosswalks at the corners.
      g.fillStyle = 'rgba(255,255,255,0.7)';
      for (let k = 0; k < 6; k++) {
        g.fillRect(blk.x1 - R + 12 + k * 12, blk.y1 - 16, 6, 12);
        g.fillRect(blk.x1 - 16, blk.y1 - R + 12 + k * 12, 12, 6);
      }
      // Curb, sidewalk, then the block's own ground.
      g.fillStyle = THEME.curb;
      g.fillRect(blk.x1, blk.y1, B, B);
      g.fillStyle = THEME.walk;
      g.fillRect(blk.x1 + 2, blk.y1 + 2, B - 4, B - 4);
      g.strokeStyle = 'rgba(0,0,0,0.08)';
      g.lineWidth = 1;
      for (let k = 18; k < B; k += 18) {
        g.beginPath(); g.moveTo(blk.x1 + k, blk.y1); g.lineTo(blk.x1 + k, blk.y1 + 18); g.moveTo(blk.x1 + k, blk.y2 - 18); g.lineTo(blk.x1 + k, blk.y2); g.stroke();
        g.beginPath(); g.moveTo(blk.x1, blk.y1 + k); g.lineTo(blk.x1 + 18, blk.y1 + k); g.moveTo(blk.x2 - 18, blk.y1 + k); g.lineTo(blk.x2, blk.y1 + k); g.stroke();
      }
      const ix1 = blk.x1 + 18, iy1 = blk.y1 + 18, iw = B - 36;
      if (blk.kind === 'park' || blk.district === 'suburb') {
        g.fillStyle = blk.kind === 'park' ? THEME.park : THEME.yard;
        g.fillRect(ix1, iy1, iw, iw);
        for (let k = 0; k < 120; k++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,50,0,0.08)'; g.fillRect(ix1 + r() * iw, iy1 + r() * iw, 3, 3); }
        if (blk.kind === 'park' && ON_MOON) {
          // Crater: a dark pit with a bright rim.
          const p = blk.pond;
          g.fillStyle = THEME.rim;
          g.beginPath(); g.arc(p.x, p.y, p.r + 10, 0, TAU); g.fill();
          g.fillStyle = THEME.pond;
          g.beginPath(); g.arc(p.x, p.y, p.r, 0, TAU); g.fill();
          g.fillStyle = 'rgba(0,0,0,0.25)';
          g.beginPath(); g.arc(p.x + 8, p.y + 8, p.r * 0.8, 0, TAU); g.fill();
        } else if (blk.kind === 'park') {
          g.strokeStyle = THEME.path;
          g.lineWidth = 12;
          g.beginPath(); g.moveTo(blk.x1 + 18, (blk.y1 + blk.y2) / 2); g.lineTo(blk.x2 - 18, (blk.y1 + blk.y2) / 2);
          g.moveTo((blk.x1 + blk.x2) / 2, blk.y1 + 18); g.lineTo((blk.x1 + blk.x2) / 2, blk.y2 - 18); g.stroke();
          const p = blk.pond;
          g.fillStyle = THEME.pond;
          g.beginPath(); g.arc(p.x, p.y, p.r, 0, TAU); g.fill();
          g.strokeStyle = THEME.rim; g.lineWidth = 5;
          g.beginPath(); g.arc(p.x, p.y, p.r, 0, TAU); g.stroke();
          g.fillStyle = 'rgba(255,255,255,0.4)';
          g.beginPath(); g.arc(p.x - 14, p.y - 12, 8, 0, TAU); g.fill();
        } else {
          // Driveways.
          g.fillStyle = THEME.drive;
          for (const b of blk.buildings) g.fillRect(b.x2 - 30, b.y2, 18, Math.min(30, blk.y2 - 18 - b.y2));
        }
      } else {
        g.fillStyle = blk.kind === 'lot' ? THEME.lot : blk.district === 'industrial' ? THEME.works : THEME.plaza;
        g.fillRect(ix1, iy1, iw, iw);
        if (blk.kind === 'lot' || blk.forecourt) {
          g.strokeStyle = 'rgba(255,255,255,0.55)';
          g.lineWidth = 2;
          for (let k = 0; k < 8; k++) { const x = ix1 + 20 + k * 38; g.beginPath(); g.moveTo(x, blk.y2 - 120); g.lineTo(x, blk.y2 - 70); g.stroke(); }
        }
      }
    }
    // Water past the city edge.
    g.fillStyle = THEME.sea;
    if (x0 < 0) g.fillRect(x0, y0, -x0, TILE);
    if (y0 < 0) g.fillRect(x0, y0, TILE, -y0);
    if (x0 + TILE > WORLD) g.fillRect(WORLD, y0, x0 + TILE - WORLD, TILE);
    if (y0 + TILE > WORLD) g.fillRect(x0, WORLD, TILE, y0 + TILE - WORLD);
    // Ramps are painted on the road.
    for (const rp of ramps) {
      if (rp.x < x0 - 60 || rp.x > x0 + TILE + 60 || rp.y < y0 - 60 || rp.y > y0 + TILE + 60) continue;
      g.save();
      g.translate(rp.x, rp.y);
      g.rotate(rp.a);
      const rg = g.createLinearGradient(-16, 0, 16, 0);
      rg.addColorStop(0, '#5d4037'); rg.addColorStop(1, '#ffca28');
      g.fillStyle = rg;
      g.fillRect(-16, -30, 32, 60);
      g.fillStyle = '#212121';
      for (let k = -24; k < 30; k += 12) g.fillRect(-12, k, 24, 4);
      g.restore();
    }
    if (tiles.size > 40) tiles.delete(tiles.keys().next().value);
    tiles.set(key, t);
    return t;
  }

  // Buildings rise toward the viewer: the roof is the footprint pushed away from the screen's
  // centre in proportion to height, and the two walls facing the centre are drawn between.
  const VIEW_H = 900;
  function drawBuilding(b, cxw, cyw) {
    const k = 1 + b.h / VIEW_H;
    const rx1 = cxw + (b.x1 - cxw) * k, ry1 = cyw + (b.y1 - cyw) * k, rx2 = cxw + (b.x2 - cxw) * k, ry2 = cyw + (b.y2 - cyw) * k;
    const night = darkness();
    const wall = (pts, col) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
    };
    // Shadow to the south-east.
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(b.x1 + b.h * 0.12, b.y1 + b.h * 0.12, b.x2 - b.x1, b.y2 - b.y1);
    const side = shade(b.color, -0.32), front = shade(b.color, -0.18);
    if (rx1 > b.x1) wall([[b.x1, b.y1], [rx1, ry1], [rx1, ry2], [b.x1, b.y2]], side);
    if (rx2 < b.x2) wall([[b.x2, b.y1], [rx2, ry1], [rx2, ry2], [b.x2, b.y2]], side);
    if (ry1 > b.y1) wall([[b.x1, b.y1], [rx1, ry1], [rx2, ry1], [b.x2, b.y1]], front);
    if (ry2 < b.y2) wall([[b.x1, b.y2], [rx1, ry2], [rx2, ry2], [b.x2, b.y2]], front);
    // Windows on the tall ones: rows of lit squares along the walls at night.
    if (b.h > 80 && (b.style === 'tower' || b.style === 'helipad' || b.style === 'flat' || b.style === 'garden' || b.style === 'bank')) {
      ctx.fillStyle = night > 0.3 ? `rgba(255,230,140,${0.35 + night * 0.4})` : 'rgba(180,220,255,0.35)';
      const rows = Math.floor(b.h / 26);
      for (let rw = 1; rw <= rows; rw++) {
        const t = rw / (rows + 1), kk = 1 + (b.h * t) / VIEW_H;
        if (ry2 < b.y2) {
          const y = cyw + (b.y2 - cyw) * kk, xa = cxw + (b.x1 - cxw) * kk, xb = cxw + (b.x2 - cxw) * kk;
          for (let x = xa + 6; x < xb - 6; x += 14) ctx.fillRect(x, y - 3, 6, 3);
        }
        if (ry1 > b.y1) {
          const y = cyw + (b.y1 - cyw) * kk, xa = cxw + (b.x1 - cxw) * kk, xb = cxw + (b.x2 - cxw) * kk;
          for (let x = xa + 6; x < xb - 6; x += 14) ctx.fillRect(x, y, 6, 3);
        }
      }
    }
    if (!b.roof) b.roof = roofSprite(b);
    ctx.drawImage(b.roof, rx1, ry1, rx2 - rx1, ry2 - ry1);
  }

  function drawTree(t) {
    if (t.rock) {
      Gfx.shadow(ctx, t.x + 3, t.y + 4, t.r, t.r * 0.6, 0.35);
      ctx.fillStyle = '#8a8c90';
      ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, TAU); ctx.fill();
      ctx.fillStyle = '#b0b3b8';
      ctx.beginPath(); ctx.arc(t.x - t.r * 0.3, t.y - t.r * 0.3, t.r * 0.45, 0, TAU); ctx.fill();
      return;
    }
    Gfx.shadow(ctx, t.x + 6, t.y + 6, t.r * 1.1, t.r * 0.8, 0.3);
    ctx.fillStyle = '#2e7d32';
    ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, TAU); ctx.fill();
    ctx.fillStyle = '#43a047';
    ctx.beginPath(); ctx.arc(t.x - t.r * 0.2, t.y - t.r * 0.25, t.r * 0.75, 0, TAU); ctx.fill();
    ctx.fillStyle = '#66bb6a';
    ctx.beginPath(); ctx.arc(t.x - t.r * 0.35, t.y - t.r * 0.4, t.r * 0.35, 0, TAU); ctx.fill();
  }

  function drawCar(c) {
    const sp = carSprite(c.type, c.color);
    const lift = c.z * 0.06;
    Gfx.shadow(ctx, c.x + 3 + c.z * 0.3, c.y + 4 + c.z * 0.3, c.T.len * 0.6, c.T.wid * 0.7, 0.35);
    sp.draw(ctx, c.x, c.y - c.z * 0.4, 1 + lift, c.a);
    if ((c.type === 'police' || c.type === 'riot') && (c.role === 'cop' || c.siren > 0)) {
      const on = Math.floor(time * 8) % 2;
      ctx.fillStyle = on ? '#ff1744' : '#2979ff';
      ctx.beginPath(); ctx.arc(c.x, c.y - c.z * 0.4, 4, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.14;
      ctx.beginPath(); ctx.arc(c.x, c.y, 26, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (c.honk > 0) Gfx.text(ctx, '📯', c.x, c.y - 26, { size: 14, stroke: null });
    if (c.broken) {
      ctx.fillStyle = 'rgba(30,30,30,0.35)';
      ctx.beginPath(); ctx.arc(c.x, c.y, c.T.len * 0.45, 0, TAU); ctx.fill();
    }
  }

  function drawPerson(x, y, a, color, skin, step, diving) {
    Gfx.shadow(ctx, x + 2, y + 3, 8, 5, 0.3);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    const sw = diving ? 0 : Math.sin(step) * 4;
    ctx.fillStyle = '#37474f';
    ctx.fillRect(-2 + sw, -5, 6, 3); ctx.fillRect(-2 - sw, 2, 6, 3);
    ctx.fillStyle = color;
    Gfx.roundRect(ctx, -5, -7, 10, 14, 4); ctx.fill();
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(1, 0, 4.2, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // A front door you can walk into: a small mat and an icon, brighter when it's on a story job.
  function drawDoor(d) {
    const st = storyStep(), hot = st && st.t === 'burgle' && st.door === d, closed = ((s.robbed || {})[(d.kind === 'shop' ? 's' : 'h') + d.id] || 0) > Date.now();
    ctx.fillStyle = closed ? 'rgba(80,80,80,0.5)' : hot ? '#ffd54f' : d.kind === 'shop' ? '#4fc3f7' : '#ffb74d';
    ctx.globalAlpha = hot ? 0.6 + 0.4 * Math.sin(time * 6) : 0.85;
    Gfx.roundRect(ctx, d.x - 11, d.y - 6, 22, 12, 3); ctx.fill();
    ctx.globalAlpha = 1;
    Gfx.text(ctx, d.kind === 'shop' ? '🏪' : d.kane ? '🕵️' : '🚪', d.x, d.y - 14, { size: 12, stroke: null });
  }

  function drawMarker(m) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 4);
    const active = mission && mission.kind === 'heist' && mission.target === m;
    ctx.save();
    ctx.globalAlpha = 0.25 + pulse * 0.2;
    ctx.fillStyle = m.color;
    ctx.beginPath(); ctx.arc(m.x, m.y, active ? 46 : 32, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = m.color;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(m.x, m.y, active ? 46 : 32, 0, TAU); ctx.stroke();
    if (active && mission.stage === 'crack') {
      ctx.strokeStyle = '#ffd54f';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(m.x, m.y, 52, -Math.PI / 2, -Math.PI / 2 + TAU * mission.crack / mission.h.crack); ctx.stroke();
    }
    ctx.restore();
    Gfx.text(ctx, m.icon, m.x, m.y - 2 - pulse * 4, { size: 22, stroke: null });
    Gfx.text(ctx, m.name, m.x, m.y + 44, { size: 12, color: '#fff', width: 3 });
  }

  // ---------- Effects: explosions, skid marks, weather and screen polish ----------
  const skids = [];
  let flashT = 0;
  function boom(x, y, size) {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * TAU, v = Math.random() * size * 2.4;
      fx.emit({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 2.5, life: 0.35 + Math.random() * 0.5, size: 4 + Math.random() * 5, grow: 8, color: ['#ffeb3b', '#ff9800', '#ff5722', 'rgba(70,70,70,0.6)'][i % 4] });
    }
    if (Math.hypot(x - player.x, y - player.y) < 400) flashT = Math.min(0.25, size / 600);
  }
  // Weather lives on the screen, worked out from the clock, so it costs nothing to keep.
  const WEATHER = {
    rain: { n: 130, color: 'rgba(170,200,255,0.5)', vx: -90, vy: 760, len: 14 },
    snow: { n: 120, color: 'rgba(255,255,255,0.85)', vx: 18, vy: 60, r: 2.2, sway: 18 },
    dust: { n: 70, color: 'rgba(240,200,130,0.4)', vx: 190, vy: 12, r: 1.8, sway: 6 },
    embers: { n: 60, color: 'rgba(255,130,40,0.85)', vx: 14, vy: -55, r: 2, sway: 14 },
    fireflies: { n: 34, color: 'rgba(200,255,90,0.9)', vx: 7, vy: -5, r: 2.2, sway: 30 },
    petals: { n: 30, color: 'rgba(255,175,200,0.8)', vx: 40, vy: 38, r: 3, sway: 24 },
    stars: { n: 70, color: 'rgba(255,255,255,0.75)', vx: 0, vy: 0, r: 1.1, sky: true },
  };
  function drawWeather() {
    // The home city gets passing showers: one minute in every four.
    const kind = STYLE.weather === 'showers' ? (time % 240 > 180 ? 'rain' : null) : STYLE.weather;
    if (kind === 'smog') { ctx.fillStyle = 'rgba(130,110,80,0.14)'; ctx.fillRect(0, 0, W, H); }
    const w = WEATHER[kind];
    if (w && !(w.sky && !view3d)) {
      ctx.fillStyle = ctx.strokeStyle = w.color;
      ctx.lineWidth = 1.2;
      const wrap = (v, m) => ((v % m) + m) % m, tall = w.sky ? H * 0.3 : H;
      ctx.beginPath();
      for (let i = 0; i < w.n; i++) {
        const a = (i * 0.618034) % 1, b = (i * 0.414214) % 1, speed = 0.7 + ((i * 0.732) % 1) * 0.6;
        const x = wrap(a * W + time * w.vx * speed + Math.sin(time * 1.5 + i) * (w.sway || 0), W), y = wrap(b * tall + time * w.vy * speed, tall);
        if (w.len) { ctx.moveTo(x, y); ctx.lineTo(x + w.vx * 0.018, y + w.len); }
        else { ctx.moveTo(x + w.r, y); ctx.arc(x, y, w.r * speed, 0, TAU); }
      }
      if (w.len) ctx.stroke(); else ctx.fill();
    }
    // Speed lines past about 400 px/s.
    const sp = player.car ? speedOf(player.car) : 0;
    if (sp > 400) {
      ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.35, (sp - 400) / 600)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 26; i++) {
        const a = i / 26 * TAU + Math.floor(time * 20) * 0.7, r0 = 330 + ((i * 53) % 90);
        ctx.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0 * 0.6);
        ctx.lineTo(W / 2 + Math.cos(a) * (r0 + 90), H / 2 + Math.sin(a) * (r0 + 90) * 0.6);
      }
      ctx.stroke();
    }
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.65);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.32)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    if (flashT > 0) { flashT -= 1 / 60; ctx.fillStyle = `rgba(255,190,90,${Math.max(0, flashT)})`; ctx.fillRect(0, 0, W, H); }
  }

  function darkness() {
    if (ON_MOON) return 0.08;
    // 0 at noon, ~0.6 in the middle of the night.
    const d = Math.cos(dayT * TAU);
    return clamp((d + 0.25) * 0.55 + (STYLE.night || 0), 0, 0.6);
  }

  function drawWorld() {
    const sh = shake.offset(10);
    ctx.save();
    ctx.scale(cam.z, cam.z);
    ctx.translate(-cam.x + sh.x / cam.z, -cam.y + sh.y / cam.z);
    const vw = W / cam.z, vh = H / cam.z;
    const x0 = cam.x, y0 = cam.y;
    // Ground tiles.
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + vw) / TILE); tx++) {
      for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + vh) / TILE); ty++) ctx.drawImage(groundTile(tx, ty), tx * TILE, ty * TILE);
    }
    const vis = (x, y, m = 80) => x > x0 - m && x < x0 + vw + m && y > y0 - m && y < y0 + vh + m;
    ctx.fillStyle = 'rgba(15,15,20,0.28)';
    for (const k of skids) {
      if (!vis(k.x, k.y, 20)) continue;
      ctx.save(); ctx.translate(k.x, k.y); ctx.rotate(k.a); ctx.fillRect(-4, -9, 8, 3); ctx.fillRect(-4, 6, 8, 3); ctx.restore();
    }
    // Packages and the mission target ring.
    for (const p of packages) {
      if (s.pkgs.includes(p.id) || !vis(p.x, p.y)) continue;
      const bob = Math.sin(time * 3 + p.id) * 3;
      Gfx.shadow(ctx, p.x, p.y + 6, 10, 4, 0.3);
      Gfx.box(ctx, p.x - 9, p.y - 7 + bob, 18, 12, 10, ON_MOON ? '#9e9e9e' : WORLD_ID === 'port' ? '#ffab91' : '#a1887f', 2);
      ctx.fillStyle = '#ffd54f';
      ctx.fillRect(p.x - 1.5, p.y - 17 + bob, 3, 12);
    }
    const tg = missionTarget();
    if (tg && vis(tg.x, tg.y, 100)) {
      ctx.strokeStyle = tg.color;
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.6 + 0.4 * Math.sin(time * 6);
      ctx.beginPath(); ctx.arc(tg.x, tg.y, 40, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
      if (mission.kind === 'taxi' && mission.stage === 'pickup') drawPerson(tg.x, tg.y, Math.sin(time * 3), '#fdd835', '#ffe0bd', time * 6, false);
    }
    if (mission && mission.kind === 'race') {
      RACE.forEach((p, i) => {
        if (i < mission.cp % RACE.length && mission.cp !== RACE.length) return;
        if (!vis(p.x, p.y)) return;
        ctx.fillStyle = i === mission.cp % RACE.length ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.1)';
        ctx.beginPath(); ctx.arc(p.x, p.y, 40, 0, TAU); ctx.fill();
      });
    }
    for (const m of markers) if (vis(m.x, m.y)) drawMarker(m);
    for (const d of doors) if (vis(d.x, d.y, 20) && Math.hypot(d.x - player.x, d.y - player.y) < 500) drawDoor(d);
    // People, cars and trees.
    for (const p of peds) if (vis(p.x, p.y)) drawPerson(p.x, p.y, p.a || 0, p.color, p.skin, p.step, p.dive > 0);
    drawSpikes2d(vis);
    drawOfficers2d(vis);
    drawGangs2d(vis);
    drawProps2d(vis);
    if (!player.car) { drawPerson(player.x, player.y, player.a, '#7c4dff', '#ffe0bd', player.walk, false); if (s.gun) drawGunInHand(player.x, player.y, player.a); }
    const air = [];
    for (const c of cars) { if (!vis(c.x, c.y)) continue; if (c.z > 2) air.push(c); else drawCar(c); }
    for (const f of others()) if (vis(f.x, f.y)) drawPuppet2d(f);
    fx.draw(ctx);
    drawDrops2d();
    drawTracers2d();
    // Buildings and trees, far ones first so near ones overlap them.
    const cxw = x0 + vw / 2, cyw = y0 + vh / 2;
    for (const q of scenery) if (vis(q.x, q.y)) drawScenery(q);
    const bs = [];
    for (const blk of allBlocks) {
      if (blk.x2 < x0 - 200 || blk.x1 > x0 + vw + 200 || blk.y2 < y0 - 200 || blk.y1 > y0 + vh + 200) continue;
      for (const b of blk.buildings) bs.push(b);
      for (const t of blk.trees) if (vis(t.x, t.y)) drawTree(t);
    }
    bs.sort((a, b) => a.h - b.h);
    for (const b of bs) drawBuilding(b, cxw, cyw);
    for (const c of air) drawCar(c);
    // Night: darken, then add light back with headlights and street lamps.
    const dk = darkness();
    if (dk > 0.02) {
      ctx.fillStyle = `rgba(8,12,40,${dk})`;
      ctx.fillRect(x0 - 20, y0 - 20, vw + 40, vh + 40);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
        const lx = roadC(i) + 50, ly = roadC(j) + 50;
        if (!vis(lx, ly, 120)) continue;
        const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, 110);
        g.addColorStop(0, `rgba(255,200,120,${dk * 0.45})`);
        g.addColorStop(1, 'rgba(255,200,120,0)');
        ctx.fillStyle = g;
        ctx.fillRect(lx - 110, ly - 110, 220, 220);
      }
      for (const c of cars) {
        if (!vis(c.x, c.y, 200) || c.broken) continue;
        const fx_ = Math.cos(c.a), fy = Math.sin(c.a);
        const hx = c.x + fx_ * c.T.len * 0.5, hy = c.y + fy * c.T.len * 0.5;
        const g = ctx.createRadialGradient(hx + fx_ * 60, hy + fy * 60, 5, hx + fx_ * 60, hy + fy * 60, 90);
        g.addColorStop(0, `rgba(255,250,210,${dk * 0.55})`);
        g.addColorStop(1, 'rgba(255,250,210,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(hx + fx_ * 60, hy + fy * 60, 90, 0, TAU); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    if (heli) drawHeli2d(heli, seen);
    for (const g of ghostHelis()) drawHeli2d(g, false);
    pops.draw(ctx);
    ctx.restore();
  }

  // A police chopper (yours, or one chasing another player): spotlight, then the helicopter.
  function drawHeli2d(h, bright) {
    ctx.fillStyle = bright ? 'rgba(255,255,220,0.2)' : 'rgba(255,255,220,0.12)';
    ctx.beginPath(); ctx.arc(h.sx, h.sy, HELI_BEAM, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,220,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(h.sx, h.sy, HELI_BEAM, 0, TAU); ctx.stroke();
    Gfx.shadow(ctx, h.x + 40, h.y + 60, 30, 14, 0.3);
    ctx.save();
    ctx.translate(h.x, h.y);
    ctx.fillStyle = h.flash > 0 ? '#ffffff' : '#263238';
    Gfx.roundRect(ctx, -22, -11, 44, 22, 10); ctx.fill();
    ctx.fillRect(-48, -3, 30, 6);
    ctx.fillStyle = '#80deea';
    Gfx.roundRect(ctx, 6, -8, 14, 16, 6); ctx.fill();
    ctx.rotate(h.a);
    ctx.fillStyle = 'rgba(30,30,30,0.6)';
    ctx.fillRect(-46, -2.5, 92, 5);
    ctx.fillRect(-2.5, -46, 5, 92);
    ctx.restore();
  }
  function drawArrow() {
    const tg = hintTarget();
    if (!tg) return;
    const sx = (tg.x - cam.x) * cam.z, sy = (tg.y - cam.y) * cam.z, m = 50;
    if (sx > m && sx < W - m && sy > m && sy < H - m) return;
    const cx = W / 2, cy = H / 2, a = Math.atan2(sy - cy, sx - cx);
    const k = Math.min((W / 2 - m) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - m) / Math.abs(Math.sin(a) || 1e-6));
    ctx.save();
    ctx.translate(cx + Math.cos(a) * k, cy + Math.sin(a) * k);
    ctx.rotate(a);
    ctx.fillStyle = tg.color;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(-10, -13); ctx.lineTo(-4, 0); ctx.lineTo(-10, 13); ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.restore();
  }

  // The minimap is the city drawn once, small; dots go on top each frame.
  const MAP_S = 0.045;
  const mapCanvas = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = Math.ceil(WORLD * MAP_S);
    const g = c.getContext('2d');
    g.fillStyle = shade(THEME.road, -0.05);
    g.fillRect(0, 0, c.width, c.height);
    for (const blk of allBlocks) {
      g.fillStyle = shade(blk.kind === 'park' ? THEME.park : blk.district === 'suburb' ? THEME.yard : THEME.plaza, -0.15);
      g.fillRect(blk.x1 * MAP_S, blk.y1 * MAP_S, B * MAP_S, B * MAP_S);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      for (const b of blk.buildings) g.fillRect(b.x1 * MAP_S, b.y1 * MAP_S, (b.x2 - b.x1) * MAP_S, (b.y2 - b.y1) * MAP_S);
    }
    return c;
  })();
  // ---------- The full street map (M) ----------
  const BIG = { x: 20, y: 46, size: 476, rowH: 22 };
  let waypoint = null, bigCanvas = null, legendHits = [];
  // A sharper copy of the city than the minimap's, drawn the first time the map opens.
  function bigArt() {
    if (bigCanvas) return bigCanvas;
    bigCanvas = document.createElement('canvas');
    bigCanvas.width = bigCanvas.height = BIG.size * 2;
    const g = bigCanvas.getContext('2d'), k = BIG.size * 2 / WORLD;
    g.fillStyle = shade(THEME.road, -0.05);
    g.fillRect(0, 0, bigCanvas.width, bigCanvas.height);
    for (const blk of allBlocks) {
      g.fillStyle = shade(blk.kind === 'park' ? THEME.park : blk.district === 'suburb' ? THEME.yard : blk.district === 'industrial' ? THEME.works : THEME.walk, -0.08);
      g.fillRect(blk.x1 * k, blk.y1 * k, B * k, B * k);
      for (const b of blk.buildings) {
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.fillRect(b.x1 * k + 2, b.y1 * k + 2, (b.x2 - b.x1) * k, (b.y2 - b.y1) * k);
        g.fillStyle = b.color || '#90a4ae';
        g.fillRect(b.x1 * k, b.y1 * k, (b.x2 - b.x1) * k, (b.y2 - b.y1) * k);
      }
    }
    return bigCanvas;
  }
  // One legend line per kind of place, pointing at the closest one.
  function mapPlaces() {
    const by = new Map();
    for (const m of markers) {
      const d = Math.hypot(m.x - player.x, m.y - player.y), had = by.get(m.name);
      if (!had || d < had.d) by.set(m.name, { m, d, n: (had ? had.n : 0) + 1 });
      else had.n++;
    }
    return [...by.values()].sort((a, b) => a.d - b.d);
  }
  function setWaypoint(m) {
    waypoint = waypoint && waypoint.x === m.x && waypoint.y === m.y ? null : { x: m.x, y: m.y, color: '#40c4ff', name: m.name };
  }
  function mapClick(p) {
    const k = BIG.size / WORLD;
    const row = legendHits.find(r => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
    if (row) return setWaypoint(row.m);
    if (p.x < BIG.x || p.x > BIG.x + BIG.size || p.y < BIG.y || p.y > BIG.y + BIG.size) return;
    const wx = (p.x - BIG.x) / k, wy = (p.y - BIG.y) / k;
    let best = null, bd = 16 / k;
    for (const m of markers) { const d = Math.hypot(m.x - wx, m.y - wy); if (d < bd) { bd = d; best = m; } }
    setWaypoint(best || { x: wx, y: wy, name: 'Pinned spot' });
  }
  function drawStreetMap() {
    const { x: mx, y: my, size, rowH } = BIG, k = size / WORLD;
    const X_ = v => mx + v * k, Y_ = v => my + v * k;
    const disc = (x, y, r, fill, line) => { ctx.beginPath(); ctx.arc(X_(x), Y_(y), r, 0, TAU); ctx.fillStyle = fill; ctx.fill(); if (line) { ctx.strokeStyle = line; ctx.lineWidth = 2; ctx.stroke(); } };
    ctx.fillStyle = 'rgba(8,10,18,0.93)';
    ctx.fillRect(0, 0, W, H);
    Gfx.text(ctx, `${STYLE.icon} ${WORLD_ID === 'moon' ? 'The Moon' : WD.name}`, mx, 24, { size: 22, align: 'left', stroke: null });
    ctx.drawImage(bigArt(), mx, my, size, size);
    // The line to where you're headed.
    const goal = missionTarget() || waypoint;
    if (goal) {
      ctx.save();
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = goal.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(X_(player.x), Y_(player.y)); ctx.lineTo(X_(goal.x), Y_(goal.y)); ctx.stroke();
      ctx.restore();
    }
    if (s.pkgs.length >= 10) for (const q of packages) if (!s.pkgs.includes(q.id)) disc(q.x, q.y, 2.5, '#ffe0b2');
    for (const m of markers) {
      disc(m.x, m.y, 10, '#101820', m.color);
      Gfx.text(ctx, m.icon, X_(m.x), Y_(m.y) + 1, { size: 12, stroke: null });
    }
    if (heli) disc(heli.sx, heli.sy, Math.max(4, HELI_BEAM * k), 'rgba(255,255,200,0.3)');
    for (const c of cars) if (c.role === 'cop' || (c.ghost && !c.broken)) disc(c.x, c.y, 4, Math.floor(time * 6) % 2 ? '#ff1744' : '#2979ff');
    for (const al of alerts) disc(al.x, al.y, 7, '#ff5252');
    if (armored && !armored.broken) disc(armored.x, armored.y, 6, '#ffd54f', '#000');
    for (const f of others()) disc(f.x, f.y, 6, f.tagColor, '#000');
    if (mission && mission.kind === 'race') RACE.forEach((q, i) => { if (i >= mission.cp % RACE.length) disc(q.x, q.y, 3, '#fff'); });
    if (goal) { disc(goal.x, goal.y, 13, 'rgba(0,0,0,0)', goal.color); disc(goal.x, goal.y, 4, goal.color, '#000'); }
    ctx.save();
    ctx.translate(X_(player.x), Y_(player.y));
    ctx.rotate(player.car ? player.car.a : player.a);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(11, 0); ctx.lineTo(-8, -8); ctx.lineTo(-3, 0); ctx.lineTo(-8, 8); ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.restore();
    // The key, closest first.
    const list = mapPlaces(), left = mx + size + 18, colW = (W - left - 12) / 2, perCol = Math.ceil(list.length / 2);
    Gfx.text(ctx, 'Places, closest first', left, 24, { size: 13, align: 'left', stroke: null, color: '#90a4ae' });
    legendHits = list.map(({ m, d, n }, i) => {
      const x = left + Math.floor(i / perCol) * colW, y = my + (i % perCol) * rowH;
      const on = waypoint && waypoint.name === m.name;
      if (on) { ctx.fillStyle = 'rgba(64,196,255,0.25)'; ctx.fillRect(x - 3, y, colW - 4, rowH - 2); }
      Gfx.text(ctx, m.icon, x + 8, y + rowH / 2, { size: 13, stroke: null });
      ctx.save();
      ctx.beginPath(); ctx.rect(x + 20, y, colW - 62, rowH); ctx.clip();
      Gfx.text(ctx, n > 1 ? `${m.name} ×${n}` : m.name, x + 20, y + rowH / 2, { size: 11, align: 'left', stroke: null });
      ctx.restore();
      Gfx.text(ctx, `${Math.round(d / 10) * 10} m`, x + colW - 8, y + rowH / 2, { size: 10, align: 'right', stroke: null, color: '#90a4ae' });
      return { x: x - 3, y, w: colW - 4, h: rowH - 2, m };
    });
    Gfx.text(ctx, `${WD.pkgIcon} ${s.pkgs.length}/${packages.length} ${WD.pkgName}s${s.pkgs.length >= 10 ? '' : ' (find 10 to see the rest)'} · 🦘 ${s.stunts.length}/${ramps.length} jumps`, left, H - 40, { size: 12, align: 'left', stroke: null });
    Gfx.text(ctx, 'Click a place to set a waypoint (again to clear) · M to close', left, H - 20, { size: 12, align: 'left', stroke: null, color: '#80deea' });
  }

  function drawMap(big) {
    if (big) return drawStreetMap();
    const size = big ? 460 : 150, scale = size / (WORLD * MAP_S);
    const mx = big ? (W - size) / 2 : W - size - 12, my = big ? (H - size) / 2 : H - size - 12;
    Gfx.card(ctx, mx - 5, my - 5, size + 10, size + 10, { r: 10 });
    ctx.drawImage(mapCanvas, mx, my, size, size);
    const k = MAP_S * scale;
    const dot = (x, y, c, r) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(mx + x * k, my + y * k, r, 0, TAU); ctx.fill(); };
    for (const m of markers) {
      if (big) Gfx.text(ctx, m.icon, mx + m.x * k, my + m.y * k, { size: 16, stroke: null });
      else dot(m.x, m.y, m.color, 2.5);
    }
    if (big) for (const p of packages) if (!s.pkgs.includes(p.id) && s.pkgs.length >= 10) dot(p.x, p.y, '#a1887f', 2.5);
    if (heli) { ctx.fillStyle = 'rgba(255,255,200,0.3)'; ctx.beginPath(); ctx.arc(mx + heli.sx * k, my + heli.sy * k, Math.max(3, HELI_BEAM * k), 0, TAU); ctx.fill(); }
    for (const g of ghostHelis()) { ctx.fillStyle = 'rgba(255,255,200,0.2)'; ctx.beginPath(); ctx.arc(mx + g.sx * k, my + g.sy * k, Math.max(3, HELI_BEAM * k), 0, TAU); ctx.fill(); }
    for (const c of cars) if (c.role === 'cop' || (c.ghost && !c.broken)) dot(c.x, c.y, Math.floor(time * 6) % 2 ? '#ff1744' : '#2979ff', big ? 4 : 2.5);
    for (const al of alerts) if (Math.floor(time * 4) % 2) dot(al.x, al.y, '#ff5252', big ? 9 : 5);
    if (armored && !armored.broken) dot(armored.x, armored.y, '#ffd54f', big ? 6 : 3.5);
    for (const f of others()) dot(f.x, f.y, f.tagColor, big ? 6 : 3.5);
    const tg = missionTarget();
    if (tg) dot(tg.x, tg.y, tg.color, big ? 7 : 4);
    if (mission && mission.kind === 'race') RACE.forEach((p, i) => { if (i >= mission.cp % RACE.length) dot(p.x, p.y, 'rgba(255,255,255,0.5)', 2); });
    // You: an arrow.
    ctx.save();
    ctx.translate(mx + player.x * k, my + player.y * k);
    ctx.rotate(player.car ? player.car.a : player.a);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-5, -5); ctx.lineTo(-2, 0); ctx.lineTo(-5, 5); ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.restore();
    if (big) Gfx.text(ctx, `${WD.pkgIcon} ${s.pkgs.length}/${packages.length} ${WD.pkgName}s${s.pkgs.length >= 10 ? '' : ' (find 10 to see the rest on the map)'} · 🦘 ${s.stunts.length}/${ramps.length} stunt jumps · M to close`, W / 2, my + size + 20, { size: 13 });
  }

  function drawHud() {
    drawBountyList();
    drawNews();
    // Wanted stars: eight slots now, so the scale keeps climbing past the old five.
    const starL = W - 36 - (MAX_STARS - 1) * 22;
    for (let i = 0; i < MAX_STARS && !ON_MOON; i++) {
      const on = i < stars, flash = on && !seen && Math.floor(time * 3) % 2;
      Gfx.text(ctx, '★', starL + i * 22, 24, { size: 22, color: on ? (flash ? '#90a4ae' : i >= 5 ? '#ff7043' : '#ffd54f') : 'rgba(255,255,255,0.18)', stroke: 'rgba(0,0,0,0.6)', width: 3 });
    }
    if (stars > 0) {
      const busy = bustT > 0.2;
      const bx = W - 36 - (MAX_STARS - 1) * 22 - 10, bw = (MAX_STARS - 1) * 22 + 20;
      if (busy) Gfx.text(ctx, `BUSTED IN ${Math.max(0, bustNeed() - bustT).toFixed(1)}`, bx + bw / 2, 54, { size: 12, color: '#ff5252' });
      else if (seen) Gfx.text(ctx, heli && Math.hypot(player.x - heli.sx, player.y - heli.sy) < HELI_BEAM ? 'SPOTTED · IN THE SPOTLIGHT' : 'SPOTTED', bx + bw / 2, 54, { size: 12, color: '#ff8a80' });
      else {
        // The search: how long until they give up.
        const left = Math.max(0, (searchNeed() - evadeT) / (1 + s.perks.scanner * 0.3));
        Gfx.bar(ctx, bx, 44, bw, 7, evadeT / searchNeed(), '#80deea');
        Gfx.text(ctx, `SEARCHING · ${Math.ceil(left)} s`, bx + bw / 2, 62, { size: 11, color: '#80deea' });
      }
      if (heliCool > 0 && stars >= 4) Gfx.text(ctx, `🚁 grounded ${Math.ceil(heliCool)} s`, bx + bw / 2, 78, { size: 11, color: '#cfd8dc' });
    }
    // Cash.
    Gfx.card(ctx, 12, 12, 190, 40);
    Gfx.text(ctx, money(s.cash), 24, 32, { size: 20, align: 'left', color: '#9be37a', stroke: null });
    // Objective.
    const obj = objectiveText();
    if (obj) {
      ctx.font = '700 14px system-ui, sans-serif';
      const w = ctx.measureText(obj).width + 30;
      Gfx.card(ctx, W / 2 - w / 2, 12, w, 32, { fill: 'rgba(20,20,30,0.82)' });
      Gfx.text(ctx, obj, W / 2, 28, { size: 14, stroke: null, color: mission ? '#fff' : '#80deea' });
    }
    // Car status.
    if (player.car) {
      const c = player.car;
      Gfx.card(ctx, 12, H - 74, 210, 62);
      Gfx.text(ctx, c.T.name, 24, H - 60, { size: 12, align: 'left', stroke: null, color: '#cfd8dc' });
      Gfx.text(ctx, `${Math.round(speedOf(c) * 0.25)} km/h`, 210, H - 60, { size: 12, align: 'right', stroke: null });
      Gfx.bar(ctx, 24, H - 48, 186, 9, c.hp / c.T.hp, c.hp / c.T.hp > 0.35 ? '#66bb6a' : '#ef5350');
      if (nitroCap()) Gfx.bar(ctx, 24, H - 33, 186, 7, player.nitro / nitroCap(), '#40c4ff');
      else Gfx.text(ctx, 'E to get out', 24, H - 28, { size: 11, align: 'left', stroke: null, color: '#90a4ae' });
    } else {
      let near = null, bd = 46;
      for (const c of cars) { const d = Math.hypot(c.x - player.x, c.y - player.y); if (d < bd && !c.broken && !c.armored && !c.ghost) { bd = d; near = c; } }
      if (near) Gfx.text(ctx, `Press E to take the ${near.T.name}`, W / 2, H - 40, { size: 15 });
    }
    if ((s.bag || []).length || s.gun) {
      Gfx.card(ctx, 12, 58, 190, 26);
      Gfx.text(ctx, `${(s.bag || []).length ? `🎒 ${money(bagValue())}` : ''}${(s.bag || []).length && s.gun ? ' · ' : ''}${s.gun ? `🔫 ${GUNS[s.gun].name} ${s.guns[s.gun]}` : ''}`, 22, 71, { size: 12, align: 'left', stroke: null, color: '#ffe0b2' });
    }
    drawG1Hud();
    drawBossBar();
    if (mission && mission.kind === 'heist' && mission.stage === 'crack' && mission.crack > 0) Gfx.bar(ctx, W / 2 - 90, 50, 180, 8, mission.crack / mission.h.crack, '#ffd54f');
    if (view3d) { if (!mapOpen) drawRadar(); drawArrows3d(); }
    else { if (!mapOpen) drawMap(false); drawArrow(); friendArrow2d(); }
    if (banner) {
      const a = clamp(banner.t / 0.4, 0, 1);
      ctx.globalAlpha = a;
      Gfx.text(ctx, banner.text, W / 2, H / 2 - 90, { size: 32, color: banner.color, width: 6 });
      if (banner.sub) Gfx.text(ctx, banner.sub, W / 2, H / 2 - 58, { size: 15, width: 4 });
      ctx.globalAlpha = 1;
    }
    if (mapOpen) drawMap(true);
    if (matchMedia('(pointer: coarse)').matches) {
      for (const b of TOUCH_BTNS) {
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
        Gfx.text(ctx, b.label, b.x, b.y, { size: 20 });
      }
    }
    if (joy) {
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(joy.sx, joy.sy, 50, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      const dx = joy.x - joy.sx, dy = joy.y - joy.sy, m = Math.hypot(dx, dy), k = m > 50 ? 50 / m : 1;
      ctx.beginPath(); ctx.arc(joy.sx + dx * k, joy.sy + dy * k, 20, 0, TAU); ctx.fill();
    }
  }

  const shown = {};
  function updateStats() {
    const vals = { cash: money(s.cash), wanted: stars ? '★'.repeat(stars) : '-', earned: money(s.lifetime) };
    for (const k in vals) if (shown[k] !== vals[k]) { $(k).textContent = vals[k]; shown[k] = vals[k]; }
  }

  // ---------- 3D view ----------
  // The same city and the same simulation, drawn in WebGL behind a chase camera. The 2D world's
  // (x, y) is the 3D world's (x, z), with y pointing up; one unit is about 10 cm. Classic (the
  // top-down drawing above) is the fallback when WebGL is missing or too slow, and V switches.

  const glWrap = $('glwrap'), glCanvas = $('game3d'), hudCanvas = $('hud');
  const VIEW_KEY = 'getaway:view';
  let viewPref = Arcade.load(VIEW_KEY, 'auto');      // auto · 3d · classic · auto-classic (fell back for speed)
  let view3d = false, G3 = null, city3d = null;
  const HS = 1.6, CURB = 1.5;                         // building height stretch, sidewalk height
  const hex = h => GL3D.hex(h);
  const M4 = typeof GL3D !== 'undefined' ? GL3D.mat4 : null;
  const model = M4 ? M4.create() : null, PV = M4 ? M4.create() : null;
  const mulCol = (c, k) => c.map(v => v * k);

  function init3d() {
    if (G3 !== null) return !!G3;
    if (typeof GL3D === 'undefined') { G3 = false; return false; }
    try {
      G3 = GL3D.setup(glCanvas, hudCanvas, W, H) || false;
      if (G3) buildCity3d();
    } catch (e) {
      console.error(e);
      G3 = false;
    }
    return !!G3;
  }
  function setView(want3d, save) {
    if (want3d && !init3d()) want3d = false;
    view3d = want3d;
    canvas.hidden = want3d;
    glWrap.hidden = !want3d;
    ctx = want3d ? G3.hud : ctx2d;
    cam3.ready = false;
    if (save) { viewPref = want3d ? '3d' : 'classic'; Arcade.save(VIEW_KEY, viewPref); }
  }
  function toggleView() {
    if (!view3d && !init3d()) { say('3D view unavailable', 'This browser has WebGL turned off', 2.4, '#ff8a80'); return; }
    setView(!view3d, true);
    say(view3d ? '3D view' : 'Classic view', 'Press V to switch', 1.4, '#80deea');
  }
  function viewButton(panel, reshow) {
    if (G3 === false) return;
    panel.insertAdjacentHTML('beforeend', `<div class="menu" style="margin-top:8px"><button class="btn secondary" type="button" data-view>${view3d ? 'Switch to Classic (top-down) view' : 'Switch to 3D view'}</button></div>`);
    panel.querySelector('[data-view]').addEventListener('click', () => {
      if (!view3d && !init3d()) return;
      setView(!view3d, true);
      reshow();
    });
  }

  // Slow computers: if the first few seconds of 3D run under 24 fps, drop to Classic once.
  const perf = { warm: 0, t: 0, n: 0, done: false };
  function checkSpeed(raw) {
    if (perf.done || viewPref !== 'auto' || !overlayEl.hidden || raw > 0.5) return;
    if ((perf.warm += raw) < 2) return;
    perf.t += raw;
    perf.n++;
    if (perf.t < 6) return;
    perf.done = true;
    if (perf.n / perf.t < 24) {
      setView(false, false);
      viewPref = 'auto-classic';
      Arcade.save(VIEW_KEY, viewPref);
      say('Switched to Classic view', '3D was running slowly here. Press V to try it again.', 4, '#80deea');
    }
  }

  // ---------- 3D geometry helpers ----------

  // A convex polygon as a triangle fan, wound so its front faces along n.
  function poly(out, pts, col, n, glow = false) {
    const [a, b, c] = pts;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const d = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    const p = d < 0 ? [...pts].reverse() : pts;
    const r = col[0] + (glow ? 2 : 0);
    for (let i = 1; i < p.length - 1; i++) for (const q of [p[0], p[i], p[i + 1]]) out.push(q[0], q[1], q[2], r, col[1], col[2], -1, -1);
  }
  const flat = (out, x0, z0, x1, z1, y, col, glow = false) => GL3D.box(out, x0, y, z0, x1, y, z1, col, { skip: 'bewsn', glow });
  // Big flat areas are cut into tiles: fog is worked out per vertex, so one huge quad would come
  // out fogged all over.
  function tiled(out, x0, z0, x1, z1, y, col, step) {
    for (let x = x0; x < x1; x += step) for (let z = z0; z < z1; z += step) flat(out, x, z, Math.min(x1, x + step), Math.min(z1, z + step), y, col);
  }
  const ring = (n, r, cx, cz, y) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * TAU) * r, y, cz + Math.sin(i / n * TAU) * r]);
  // A flat rectangle on the ground, turned to angle a; tex gives it 0..1 texture coordinates.
  function rect3(out, x, z, y, hl, hw, a, col, tex = false) {
    const ca = Math.cos(a), sa = Math.sin(a);
    const P = (l, w) => [x + ca * l - sa * w, z + sa * l + ca * w];
    const pts = [P(-hl, -hw), P(-hl, hw), P(hl, hw), P(hl, -hw)], uv = [[0, 0], [0, 1], [1, 1], [1, 0]];
    for (const i of [0, 1, 2, 0, 2, 3]) out.push(pts[i][0], y, pts[i][1], col[0] + 2, col[1], col[2], tex ? uv[i][0] : -1, tex ? uv[i][1] : -1);
  }
  // An open tube from (a, ra) to (b, rb): beacons and the helicopter's spotlight.
  function tube(out, ax, ay, az, ra, bx, by, bz, rb, col, n = 12) {
    for (let i = 0; i < n; i++) {
      const c0 = Math.cos(i / n * TAU), s0 = Math.sin(i / n * TAU), c1 = Math.cos((i + 1) / n * TAU), s1 = Math.sin((i + 1) / n * TAU);
      const p = [[ax + c0 * ra, ay, az + s0 * ra], [ax + c1 * ra, ay, az + s1 * ra], [bx + c1 * rb, by, bz + s1 * rb], [bx + c0 * rb, by, bz + s0 * rb]];
      for (const k of [0, 1, 2, 0, 2, 3]) out.push(p[k][0], p[k][1], p[k][2], col[0] + 2, col[1], col[2], -1, -1);
    }
  }
  // A flat ring on the ground (marker outlines).
  function flatRing(out, x, z, y, r0, r1, col, n = 20) {
    for (let i = 0; i < n; i++) {
      const c0 = Math.cos(i / n * TAU), s0 = Math.sin(i / n * TAU), c1 = Math.cos((i + 1) / n * TAU), s1 = Math.sin((i + 1) / n * TAU);
      poly(out, [[x + c0 * r0, y, z + s0 * r0], [x + c1 * r0, y, z + s1 * r0], [x + c1 * r1, y, z + s1 * r1], [x + c0 * r1, y, z + s0 * r1]], col, [0, 1, 0], true);
    }
  }
  const groundAt = (x, y) => { const b = blockAt(x, y); return b && x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2 ? CURB : 0; };
  const solidAt = (x, y) => { const b = blockAt(x, y); return !!b && b.buildings.some(q => x > q.x1 - 3 && x < q.x2 + 3 && y > q.y1 - 3 && y < q.y2 + 3); };

  // Rows of windows on one wall of a building: one quad with a repeating window texture, set just
  // off the wall. Its texels are see-through between panes, so the wall shows there. The quad is
  // marked as glowing so lit windows shine at night; by day it is tinted to look like glass.
  const WIN_CELLS = 8;
  function windows(out, x0, z0, x1, z1, y0, y1, face, cw, ch, seed) {
    if (y1 - y0 < ch * 0.7) return;
    const o = 0.5, off = (seed % WIN_CELLS) / WIN_CELLS;
    const pts = {
      s: [[x0, y0, z1 + o], [x1, y0, z1 + o], [x1, y1, z1 + o], [x0, y1, z1 + o]],
      n: [[x0, y0, z0 - o], [x0, y1, z0 - o], [x1, y1, z0 - o], [x1, y0, z0 - o]],
      e: [[x1 + o, y0, z0], [x1 + o, y1, z0], [x1 + o, y1, z1], [x1 + o, y0, z1]],
      w: [[x0 - o, y0, z0], [x0 - o, y0, z1], [x0 - o, y1, z1], [x0 - o, y1, z0]],
    }[face];
    const ns = face === 'n' || face === 's';
    const uv = ([x, y, z]) => [off + (ns ? x - x0 : z - z0) / cw / WIN_CELLS, (Math.floor(seed / 8) % WIN_CELLS) / WIN_CELLS + (y1 - y) / ch / WIN_CELLS];
    for (const i of [0, 1, 2, 0, 2, 3]) { const p = pts[i], [u, v] = uv(p); out.push(p[0], p[1], p[2], 3, 1, 1, u, v); }
  }
  function windowTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 16 * WIN_CELLS;
    const g = c.getContext('2d'), r = Gfx.rng(77);
    for (let i = 0; i < WIN_CELLS; i++) for (let j = 0; j < WIN_CELLS; j++) {
      const lit = r() < 0.45;
      g.fillStyle = lit ? (r() < 0.7 ? '#ffe39a' : '#fff6dc') : '#3e4c63';
      g.fillRect(i * 16 + 3, j * 16 + 3, 10, 10);
      g.fillStyle = lit ? 'rgba(255,190,90,0.6)' : 'rgba(120,150,190,0.5)';
      g.fillRect(i * 16 + 3, j * 16 + 8, 10, 1);
    }
    return c;
  }
  // A soft white spot on black: light pools (added on) and soft shadows (multiplied in).
  function spotTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, 64, 64);
    const rg = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    rg.addColorStop(0, '#fff'); rg.addColorStop(0.5, '#888'); rg.addColorStop(1, '#000');
    g.fillStyle = rg;
    g.fillRect(0, 0, 64, 64);
    return c;
  }

  // ---------- The city mesh (built once) ----------

  function building3d(out, night, b, land) {
    const x0 = b.x1, z0 = b.y1, x1 = b.x2, z1 = b.y2, base = CURB, top = CURB + b.h * HS;
    const col = hex(b.color), r = Gfx.rng(Math.round(b.x1 * 7 + b.y1 * 13) || 1);
    const seed = Math.floor(r() * 4096);
    const xm = (x0 + x1) / 2, zm = (z0 + z1) / 2;
    const allWin = (ya, yb, cw, ch, bx0 = x0, bz0 = z0, bx1 = x1, bz1 = z1) => {
      let k = 0;
      for (const f of 'nsew') windows(night, bx0, bz0, bx1, bz1, ya, yb, f, cw, ch, seed + 37 * k++);
    };
    topper(out, night, b, x0, z0, x1, z1, top);
    if (b.style === 'house') {
      const wallTop = base + b.h * HS * 0.62, roof = STYLE.roof === 'snow' ? [0.94, 0.96, 1] : mulCol(col, 0.55), ov = 3;
      GL3D.box(out, x0, base, z0, x1, wallTop, z1, col, { skip: 'bt' });
      if (x1 - x0 >= z1 - z0) {
        poly(out, [[x0 - ov, wallTop, z0 - ov], [x1 + ov, wallTop, z0 - ov], [x1 + ov, top, zm], [x0 - ov, top, zm]], mulCol(roof, 0.82), [0, 1, -1]);
        poly(out, [[x0 - ov, wallTop, z1 + ov], [x1 + ov, wallTop, z1 + ov], [x1 + ov, top, zm], [x0 - ov, top, zm]], roof, [0, 1, 1]);
        poly(out, [[x0, wallTop, z0], [x0, wallTop, z1], [x0, top, zm]], mulCol(col, 0.74), [-1, 0, 0]);
        poly(out, [[x1, wallTop, z0], [x1, wallTop, z1], [x1, top, zm]], mulCol(col, 0.8), [1, 0, 0]);
      } else {
        poly(out, [[x0 - ov, wallTop, z0 - ov], [x0 - ov, wallTop, z1 + ov], [xm, top, z1 + ov], [xm, top, z0 - ov]], mulCol(roof, 0.82), [-1, 1, 0]);
        poly(out, [[x1 + ov, wallTop, z0 - ov], [x1 + ov, wallTop, z1 + ov], [xm, top, z1 + ov], [xm, top, z0 - ov]], roof, [1, 1, 0]);
        poly(out, [[x0, wallTop, z0], [x1, wallTop, z0], [xm, top, z0]], mulCol(col, 0.64), [0, 0, -1]);
        poly(out, [[x0, wallTop, z1], [x1, wallTop, z1], [xm, top, z1]], mulCol(col, 0.7), [0, 0, 1]);
      }
      // Chimney, door and a row of windows.
      GL3D.box(out, x0 + (x1 - x0) * 0.7, top - 14, z0 + (z1 - z0) * 0.3, x0 + (x1 - x0) * 0.7 + 7, top + 6, z0 + (z1 - z0) * 0.3 + 7, hex('#8d6e63'), { skip: 'b' });
      GL3D.box(out, xm - 5, base, z1, xm + 5, base + 17, z1 + 0.7, hex('#5d4037'), { skip: 'b' });
      allWin(base + 8, wallTop - 4, 18, wallTop - base - 12);
      return;
    }
    GL3D.box(out, x0, base, z0, x1, top, z1, col, { skip: 'b' });
    if (b.style === 'warehouse' || b.style === 'shed') {
      for (let x = x0 + 8; x < x1 - 4; x += 14) GL3D.box(out, x, top, z0, x + 3, top + 1.5, z1, mulCol(col, 0.82), { skip: 'b' });
      GL3D.box(out, xm - 18, base, z1, xm + 18, base + Math.min(30, top - base - 6), z1 + 0.6, mulCol(col, 0.55), { skip: 'b' });
      for (let x = xm - 16; x < xm + 16; x += 4) GL3D.box(out, x, base + 1, z1 + 0.6, x + 0.8, base + Math.min(30, top - base - 6) - 1, z1 + 0.9, mulCol(col, 0.45), { skip: 'b' });
      if (b.style === 'warehouse') for (const f of 'ns') windows(night, x0 + 10, z0, x1 - 10, z1, top - 13, top - 4, f, 22, 9, seed + f.charCodeAt(0));
      return;
    }
    // Offices and apartments: windows, a rim round the roof, and something on the roof.
    allWin(base + 12, top - 7, 20, 24);
    const rim = mulCol(col, 0.72), t = 2.5;
    GL3D.box(out, x0 - 1, top, z0 - 1, x1 + 1, top + 3, z0 + t, rim, { skip: 'b' });
    GL3D.box(out, x0 - 1, top, z1 - t, x1 + 1, top + 3, z1 + 1, rim, { skip: 'b' });
    GL3D.box(out, x0 - 1, top, z0 + t, x0 + t, top + 3, z1 - t, rim, { skip: 'bns' });
    GL3D.box(out, x1 - t, top, z0 + t, x1 + 1, top + 3, z1 - t, rim, { skip: 'bns' });
    const w = x1 - x0, d = z1 - z0;
    if (b.style === 'helipad') {
      const rad = Math.min(w, d) * 0.3;
      flat(out, xm - rad, zm - rad, xm + rad, zm + rad, top + 0.3, hex('#455a64'));
      for (const [a0, b0, a1, b1] of [[-rad, -rad, rad, -rad + 3], [-rad, rad - 3, rad, rad], [-rad, -rad, -rad + 3, rad], [rad - 3, -rad, rad, rad]]) flat(out, xm + a0, zm + b0, xm + a1, zm + b1, top + 0.5, hex('#ffeb3b'));
      const hs = rad * 0.45, white = [0.95, 0.95, 0.95];
      flat(out, xm - hs, zm - hs, xm - hs * 0.6, zm + hs, top + 0.6, white);
      flat(out, xm + hs * 0.6, zm - hs, xm + hs, zm + hs, top + 0.6, white);
      flat(out, xm - hs * 0.6, zm - hs * 0.15, xm + hs * 0.6, zm + hs * 0.15, top + 0.6, white);
    } else if (b.style === 'garden') {
      flat(out, x0 + w * 0.15, z0 + d * 0.5, x0 + w * 0.65, z0 + d * 0.85, top + 0.3, hex('#66bb6a'));
      for (let k = 0; k < 6; k++) {
        const bx = x0 + w * (0.2 + r() * 0.4), bz = z0 + d * (0.55 + r() * 0.25), s = 3 + r() * 3;
        GL3D.box(out, bx - s, top, bz - s, bx + s, top + s * 1.6, bz + s, hex('#43a047'), { skip: 'b' });
      }
    } else if (b.style === 'bank') {
      const ch = Math.min(70, top - base - 20);
      for (let k = 0; k < 7; k++) {
        const cx = x0 + 14 + k * (w - 28) / 6;
        GL3D.box(out, cx - 3, base, z1 + 2, cx + 3, base + ch, z1 + 8, [0.93, 0.92, 0.88], { skip: 'b' });
      }
      GL3D.box(out, x0 + 6, base + ch, z1, x1 - 6, base + ch + 8, z1 + 10, [0.88, 0.86, 0.8], { skip: 'b' });
      GL3D.box(out, xm - 16, top + 3, zm - 4, xm + 16, top + 30, zm + 4, hex('#ffd54f'), { glow: true });
    } else {
      // Air-con units, vents and sometimes a water tank.
      for (let k = 0; k < 3 + r() * 4; k++) {
        const s = 4 + r() * 7, ux = x0 + 8 + s + r() * (w - 16 - 2 * s), uz = z0 + 8 + s + r() * (d - 16 - 2 * s);
        GL3D.box(out, ux - s, top, uz - s, ux + s, top + 4 + r() * 6, uz + s, mulCol(hex(shade(b.color, 0.35)), 1), { skip: 'b' });
      }
      if (b.style === 'flat' && r() < 0.5) {
        const tx = x0 + w * 0.7, tz = z0 + d * 0.3;
        for (const [a, c] of [[-6, -6], [4, -6], [-6, 4], [4, 4]]) GL3D.box(out, tx + a, top, tz + c, tx + a + 2, top + 10, tz + c + 2, hex('#5d4037'), { skip: 'b' });
        GL3D.box(out, tx - 8, top + 10, tz - 8, tx + 8, top + 26, tz + 8, hex('#8d6e63'), { skip: 'b' });
      }
    }
    // The tallest towers get a narrower crown on top.
    if (b.style === 'tower' && b.h > 200) {
      const cx0 = x0 + w * 0.22, cx1 = x1 - w * 0.22, cz0 = z0 + d * 0.22, cz1 = z1 - d * 0.22, ct = top + b.h * HS * 0.14;
      GL3D.box(out, cx0, top, cz0, cx1, ct, cz1, mulCol(col, 0.92), { skip: 'b' });
      let k = 0;
      for (const f of 'nsew') windows(night, cx0, cz0, cx1, cz1, top + 4, ct - 4, f, 20, 24, seed + 91 * ++k);
      GL3D.box(out, (cx0 + cx1) / 2 - 1, ct, (cz0 + cz1) / 2 - 1, (cx0 + cx1) / 2 + 1, ct + 40, (cz0 + cz1) / 2 + 1, [0.3, 0.3, 0.32], { skip: 'b' });
      GL3D.box(night, (cx0 + cx1) / 2 - 1.6, ct + 40, (cz0 + cz1) / 2 - 1.6, (cx0 + cx1) / 2 + 1.6, ct + 43, (cz0 + cz1) / 2 + 1.6, [1, 0.2, 0.15], { glow: true });
    }
    // Landmarks carry a glowing sign in their own colour over the forecourt.
    if (land) {
      const sy = Math.min(top - 6, base + 54);
      GL3D.box(out, x0 + 14, sy - 8, z1, x1 - 14, sy, z1 + 1.4, hex(land.color), { glow: true, skip: 'b' });
    }
  }

  // What sits on a roof, place by place.
  function topper(out, night, b, x0, z0, x1, z1, top) {
    const kind = STYLE.roof, w = x1 - x0, d = z1 - z0, xm = (x0 + x1) / 2, zm = (z0 + z1) / 2;
    if (!kind) return;
    const box = (a, y0, c, e, y1, f, color, o) => GL3D.box(out, a, y0, c, e, y1, f, hex(color), o);
    const flatTop = b.style !== 'house';
    if (kind === 'snow' && flatTop) box(x0 - 1, top + 2, z0 - 1, x1 + 1, top + 7, z1 + 1, '#f4f9fd');
    else if (kind === 'neon') {
      const c = hex(['#00e5ff', '#ff4081', '#b388ff', '#76ff03'][Math.floor(Math.abs(x0 + z0)) % 4]);
      for (const y of [top - 3, top * 0.55]) GL3D.box(night, x0 - 1, y, z0 - 1, x1 + 1, y + 2.5, z1 + 1, c, { glow: true });
    } else if (kind === 'marquee') {
      GL3D.box(night, x0 - 1.5, top - 6, z0 - 1.5, x1 + 1.5, top - 2, z1 + 1.5, hex('#ffd600'), { glow: true });
      if (flatTop && b.h > 100) GL3D.box(night, xm - 4, top, zm - 4, xm + 4, top + 44, zm + 4, hex('#ff4081'), { glow: true });
    } else if (kind === 'pagoda') {
      for (let k = 0; k < (flatTop ? 3 : 1); k++) {
        const in_ = k * Math.min(w, d) * 0.12, y = top + k * 16;
        box(x0 - 8 + in_, y + (flatTop ? 12 : -2), z0 - 8 + in_, x1 + 8 - in_, y + (flatTop ? 16 : 2), z1 + 8 - in_, '#00695c');
        if (flatTop) box(x0 + in_ + 6, y, z0 + in_ + 6, x1 - in_ - 6, y + 12, z1 - in_ - 6, '#c62828');
      }
    } else if (kind === 'chalet' && flatTop) {
      poly(out, [[x0 - 6, top, z0], [x1 + 6, top, z0], [xm, top + 30, z0]], hex('#6d4c41'), [0, 0, -1]);
      poly(out, [[x0 - 6, top, z1], [x1 + 6, top, z1], [xm, top + 30, z1]], hex('#6d4c41'), [0, 0, 1]);
      poly(out, [[x0 - 6, top, z0], [x0 - 6, top, z1], [xm, top + 30, z1], [xm, top + 30, z0]], hex('#4e342e'), [-1, 1, 0]);
      poly(out, [[x1 + 6, top, z0], [x1 + 6, top, z1], [xm, top + 30, z1], [xm, top + 30, z0]], hex('#5d4037'), [1, 1, 0]);
    } else if (kind === 'porch') {
      box(x0 - 5, CURB + 18, z1, x1 + 5, CURB + 21, z1 + 12, '#6d4c41');
      for (const x of [x0 - 4, x1 + 2]) box(x, CURB, z1 + 9, x + 2, CURB + 18, z1 + 11, '#8d6e63', { skip: 'b' });
    } else if (kind === 'smokestack' && flatTop) {
      const sx = x0 + w * 0.2, sz = z0 + d * 0.25;
      box(sx - 7, top, sz - 7, sx + 7, top + 46, sz + 7, '#8d4a3a', { skip: 'b' });
      box(sx - 8, top + 40, sz - 8, sx + 8, top + 46, sz + 8, '#3e2f2c');
      GL3D.box(night, sx - 5, top + 46, sz - 5, sx + 5, top + 48, sz + 5, hex('#ff6d00'), { glow: true });
    } else if (kind === 'dome') {
      const r = Math.min(w, d) * 0.34;
      for (let k = 0; k < 4; k++) {
        const q = r * Math.cos(k / 4 * 1.4);
        box(xm - q, top + k * r * 0.2, zm - q, xm + q, top + (k + 1) * r * 0.2, zm + q, k % 2 ? '#b3e5fc' : '#e1f5fe', { skip: 'b' });
      }
    }
  }

  function tree3d(out, t) {
    const y = CURB, r = t.r;
    if (t.rock) {
      GL3D.box(out, t.x - r, y, t.y - r * 0.8, t.x + r, y + r * 1.1, t.y + r * 0.8, hex('#8a8c90'), { skip: 'b' });
      GL3D.box(out, t.x - r * 0.6, y + r * 1.1, t.y - r * 0.5, t.x + r * 0.5, y + r * 1.6, t.y + r * 0.5, hex('#a4a6aa'), { skip: 'b' });
      return;
    }
    GL3D.box(out, t.x - 2, y, t.y - 2, t.x + 2, y + 12, t.y + 2, hex('#6d4c41'), { skip: 'b' });
    GL3D.box(out, t.x - r * 0.8, y + 10, t.y - r * 0.8, t.x + r * 0.8, y + 10 + r * 1.1, t.y + r * 0.8, hex('#2e7d32'));
    GL3D.box(out, t.x - r * 0.5, y + 10 + r * 1.1, t.y - r * 0.5, t.x + r * 0.5, y + 10 + r * 1.6, t.y + r * 0.5, hex('#43a047'), { skip: 'b' });
  }

  function buildCity3d() {
    const main = [], night = [];
    const LINE = hex(THEME.line), WHITE = [0.92, 0.92, 0.92];
    // The sea, the quay wall round the city, and the road surface over all of it.
    tiled(main, -2400, -2400, WORLD + 2400, WORLD + 2400, -5, hex(THEME.sea), 300);
    GL3D.box(main, -4, -5, -4, WORLD + 4, 0, WORLD + 4, hex(THEME.quay), { skip: 'tb' });
    tiled(main, -4, -4, WORLD + 4, WORLD + 4, 0, THEME.road3, 120);
    for (let i = 0; i <= N; i++) {
      const c = roadC(i);
      for (const d of [-2, 0.5]) {
        for (let t = 0; t < WORLD; t += 150) {
          flat(main, t, c + d, Math.min(WORLD, t + 150), c + d + 1.5, 0.1, LINE);
          flat(main, c + d, t, c + d + 1.5, Math.min(WORLD, t + 150), 0.1, LINE);
        }
      }
    }
    const lamps = [];
    for (const blk of allBlocks) {
      const { x1, y1, x2, y2 } = blk;
      for (let k = 0; k < 6; k++) {
        flat(main, x1 - R + 12 + k * 12, y1 - 16, x1 - R + 18 + k * 12, y1 - 4, 0.15, WHITE);
        flat(main, x1 - 16, y1 - R + 12 + k * 12, x1 - 4, y1 - R + 18 + k * 12, 0.15, WHITE);
      }
      GL3D.box(main, x1, 0, y1, x2, CURB, y2, hex(THEME.walk), { skip: 'b' });
      const ix1 = x1 + 18, iy1 = y1 + 18, ix2 = x2 - 18, iy2 = y2 - 18, gy = CURB + 0.05;
      const grass = blk.kind === 'park' || blk.district === 'suburb';
      flat(main, ix1, iy1, ix2, iy2, gy, hex(grass ? (blk.kind === 'park' ? THEME.park : THEME.yard) : blk.kind === 'lot' ? THEME.lot : blk.district === 'industrial' ? THEME.works : THEME.plaza));
      if (blk.kind === 'park' && ON_MOON) {
        const p = blk.pond;
        poly(main, ring(20, p.r + 10, p.x, p.y, gy + 0.1), hex(THEME.rim), [0, 1, 0]);
        poly(main, ring(20, p.r, p.x, p.y, gy + 0.15), hex(THEME.pond), [0, 1, 0]);
      } else if (blk.kind === 'park') {
        const cx = (x1 + x2) / 2, cz = (y1 + y2) / 2, sand = hex(THEME.path), p = blk.pond;
        flat(main, ix1, cz - 6, ix2, cz + 6, gy + 0.05, sand);
        flat(main, cx - 6, iy1, cx + 6, iy2, gy + 0.05, sand);
        poly(main, ring(20, p.r + 4, p.x, p.y, gy + 0.1), hex(THEME.rim), [0, 1, 0]);
        poly(main, ring(20, p.r, p.x, p.y, gy + 0.15), hex(THEME.pond), [0, 1, 0]);
        // Benches along the paths.
        for (const [bx, bz, a] of [[cx - 90, cz - 14, 0], [cx + 90, cz + 14, 0], [cx - 14, cz + 90, 1], [cx + 14, cz - 90, 1]]) {
          const hl = a ? 2 : 8, hw = a ? 8 : 2;
          GL3D.box(main, bx - hl, gy, bz - hw, bx + hl, gy + 4, bz + hw, hex('#8d6e63'), { skip: 'b' });
        }
      } else if (grass) {
        for (const b of blk.buildings) flat(main, b.x2 - 30, b.y2, b.x2 - 12, Math.min(b.y2 + 30, iy2), gy + 0.05, hex(THEME.drive));
      }
      if (blk.kind === 'lot' || blk.forecourt) for (let k = 0; k < 8; k++) { const x = ix1 + 20 + k * 38; flat(main, x - 1, y2 - 120, x + 1, y2 - 70, gy + 0.05, WHITE); }
      blk.buildings.forEach((b, i) => building3d(main, night, b, i === 0 ? blk.land : null));
      for (const t of blk.trees) tree3d(main, t);
      // A street lamp on the block's corner, leaning out over the junction.
      const lx = x1 + 6, lz = y1 + 6;
      GL3D.box(main, lx - 1.2, CURB, lz - 1.2, lx + 1.2, CURB + 58, lz + 1.2, hex('#455a64'), { skip: 'b' });
      GL3D.box(main, lx - 14, CURB + 56, lz - 1, lx + 1, CURB + 58, lz + 1, hex('#455a64'));
      GL3D.box(night, lx - 15, CURB + 53, lz - 3, lx - 7, CURB + 56, lz + 3, [1, 0.88, 0.6], { glow: true });
      lamps.push({ x: lx - 11, z: lz });
    }
    for (const q of scenery) {
      for (const [hw, lo, hi, color, glow] of SCENERY[q.kind](q)) GL3D.box(glow ? night : main, q.x - hw, CURB + lo, q.y - hw, q.x + hw, CURB + hi, q.y + hw, hex(color), { glow, skip: 'b' });
    }
    // Stunt ramps: striped wedges.
    for (const r of ramps) {
      const ca = Math.cos(r.a), sa = Math.sin(r.a);
      const P3 = (al, sd, h) => [r.x + ca * al - sa * sd, h, r.y + sa * al + ca * sd];
      for (let k = 0; k < 5; k++) {
        const s0 = -30 + k * 12, s1 = s0 + 12;
        poly(main, [P3(-16, s0, 0.2), P3(16, s0, 10), P3(16, s1, 10), P3(-16, s1, 0.2)], hex(k % 2 ? '#212121' : '#ffca28'), [0, 1, 0]);
      }
      poly(main, [P3(16, -30, 0), P3(16, 30, 0), P3(16, 30, 10), P3(16, -30, 10)], hex('#5d4037'), [ca, 0, sa]);
      poly(main, [P3(-16, -30, 0), P3(16, -30, 0), P3(16, -30, 10)], hex('#6d4c41'), [sa, 0, -ca]);
      poly(main, [P3(-16, 30, 0), P3(16, 30, 0), P3(16, 30, 10)], hex('#6d4c41'), [-sa, 0, ca]);
    }
    const winTex = G3.texture(windowTexture());
    const gl = G3.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    const spotTex = G3.texture(spotTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    city3d = { main: G3.mesh(main), night: G3.mesh(night), winTex, spotTex, lamps, dyn: {} };
    buildActors3d();
  }

  // ---------- Cars, people and the helicopter ----------

  const carMeshes = new Map(), personMeshes = new Map();
  let lightBar, riotBar, legMesh, heliBody, heliRotor, pkgMesh;
  const CAB = (L) => [-L / 2 + L * 0.3, -L / 2 + L * 0.72];
  function carMesh(type, color) {
    const key = type + color;
    if (carMeshes.has(key)) return carMeshes.get(key);
    const T = CARS[type], L = T.len, hl = L / 2, hw = T.wid / 2, out = [];
    const c = hex(color), dark = [0.1, 0.11, 0.13], glass = [0.16, 0.23, 0.3];
    const van = type === 'van' || type === 'riot' || type === 'armored' || T.shape === 'van', beast = type === 'beast' || type === 'rover' || T.shape === 'beast', low = type === 'sports' || type === 'super' || T.shape === 'low';
    const wr = beast ? 6 : 4.2, base = beast ? 6 : 3, top = van ? 23 : low ? 9 : beast ? 15 : 11;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const wx = sx * L * 0.31, wz = sz * (hw - 2.2);
      GL3D.box(out, wx - wr, 0, wz - 2.4, wx + wr, wr * 2, wz + 2.4, dark);
      GL3D.box(out, wx - wr * 0.45, wr * 0.55, wz - 2.5, wx + wr * 0.45, wr * 1.45, wz + 2.5, [0.62, 0.64, 0.68]);
    }
    GL3D.box(out, -hl, base, -hw, hl, top, hw, c);
    GL3D.box(out, -hl - 0.2, base, -hw - 0.2, hl + 0.2, base + 2, hw + 0.2, mulCol(c, 0.55));
    let roofY = top;
    if (van) {
      GL3D.box(out, hl - 0.3, top - 10, -hw + 2, hl + 0.3, top - 2, hw - 2, glass);
      GL3D.box(out, hl - 12, top - 10, -hw - 0.3, hl - 2, top - 3, hw + 0.3, glass);
    } else {
      const [cx0, cx1] = CAB(L), ch = low ? 6.5 : beast ? 8 : 7.5;
      GL3D.box(out, cx0, top, -hw + 2, cx1, top + ch, hw - 2, glass);
      GL3D.box(out, cx0 + 2.5, top + ch - 0.3, -hw + 2.3, cx1 - 2, top + ch + 1, hw - 2.3, c);
      const mid = (cx0 + cx1) / 2;
      GL3D.box(out, mid - 1, top, -hw + 1.8, mid + 1, top + ch, hw - 1.8, c);
      roofY = top + ch + 1;
      if (type === 'police') {
        const trim = hex(copTrim(color));
        GL3D.box(out, cx1, top, -hw - 0.1, hl + 0.1, top + 0.3, hw + 0.1, trim);
        GL3D.box(out, -hl - 0.1, top, -hw - 0.1, cx0, top + 0.3, hw + 0.1, trim);
        GL3D.box(out, cx0 - 2, base + 2, -hw - 0.25, cx1 + 2, top - 1, hw + 0.25, trim);
      }
      if (type === 'taxi') GL3D.box(out, -3, roofY, -5, 3, roofY + 3.5, 5, [1, 0.85, 0.2], { glow: true });
      if (type === 'muscle' || type === 'super') {
        for (const z of [-2.6, 0.8]) {
          GL3D.box(out, cx1, top, z, hl + 0.05, top + 0.3, z + 1.8, [0.95, 0.95, 0.95]);
          GL3D.box(out, -hl - 0.05, top, z, cx0, top + 0.3, z + 1.8, [0.95, 0.95, 0.95]);
        }
      }
      if (low) {
        for (const z of [-hw + 4, hw - 5]) GL3D.box(out, -hl + 1.5, top, z, -hl + 3, top + 4, z + 1, dark);
        GL3D.box(out, -hl, top + 4, -hw + 2, -hl + 5, top + 5, hw - 2, mulCol(c, 0.7));
      }
      if (beast) {
        GL3D.box(out, hl, base, -hw + 2, hl + 2.5, base + 8, hw - 2, dark);
        GL3D.box(out, cx0 + 2, roofY, -hw + 3, cx1 - 2, roofY + 1.5, hw - 3, dark);
      }
    }
    for (const sz of [-1, 1]) {
      const za = sz > 0 ? hw - 6 : -hw + 1.5, zb = sz > 0 ? hw - 1.5 : -hw + 6;
      GL3D.box(out, hl - 0.2, base + 4, za, hl + 0.5, base + 6.5, zb, [1, 0.96, 0.78], { glow: true });
      GL3D.box(out, -hl - 0.5, base + 4, za, -hl + 0.2, base + 6.5, zb, [1, 0.12, 0.1], { glow: true });
    }
    if (type === 'armored') for (const sz of [-1, 1]) GL3D.box(out, -hl + 4, base + 9, sz * hw - 0.3, hl - 14, base + 12, sz * hw + 0.3, [1, 0.8, 0.16]);
    const m = G3.mesh(out);
    carMeshes.set(key, m);
    return m;
  }
  function personMesh(color, skin) {
    const key = color + skin;
    if (personMeshes.has(key)) return personMeshes.get(key);
    const out = [], c = hex(color);
    GL3D.box(out, -2, 7, -3.6, 2, 13.5, 3.6, c);
    GL3D.box(out, -2.2, 13.5, -2.2, 2.2, 17.6, 2.2, hex(skin));
    GL3D.box(out, -2.4, 16.6, -2.4, 1.2, 18.3, 2.4, [0.24, 0.17, 0.12]);
    GL3D.box(out, -1, 8, -5, 1, 13, -3.6, mulCol(c, 0.8));
    GL3D.box(out, -1, 8, 3.6, 1, 13, 5, mulCol(c, 0.8));
    const m = G3.mesh(out);
    personMeshes.set(key, m);
    return m;
  }
  function buildActors3d() {
    const T = CARS.police, [cx0, cx1] = CAB(T.len), y = 11 + 7.5 + 1, mid = (cx0 + cx1) / 2;
    const bar = (z0, z1, col, glow) => G3.mesh(GL3D.box([], mid - 3, y, z0, mid + 3, y + 2.5, z1, col, { glow }));
    lightBar = { red: bar(-7, -0.4, [1, 0.1, 0.15], true), blue: bar(0.4, 7, [0.15, 0.45, 1], true), redOff: bar(-7, -0.4, [0.45, 0.1, 0.12], false), blueOff: bar(0.4, 7, [0.1, 0.18, 0.45], false) };
    // Riot vans are van-shaped, so their bar sits on the taller roof near the front.
    const RV = CARS.riot, rx = RV.len / 2 - 12, ry = 23;
    const rbar = (z0, z1, col, glow) => G3.mesh(GL3D.box([], rx - 3, ry, z0, rx + 3, ry + 2.5, z1, col, { glow }));
    riotBar = { red: rbar(-7, -0.4, [1, 0.1, 0.15], true), blue: rbar(0.4, 7, [0.15, 0.45, 1], true), redOff: rbar(-7, -0.4, [0.45, 0.1, 0.12], false), blueOff: rbar(0.4, 7, [0.1, 0.18, 0.45], false) };
    legMesh = G3.mesh(GL3D.box([], -1.3, 0, -1.3, 1.3, 7.2, 1.3, [0.22, 0.27, 0.33]));
    const body = [], dark = hex('#263238');
    GL3D.box(body, -20, 0, -10, 20, 16, 10, dark);
    GL3D.box(body, 8, 3, -8.5, 20.6, 14, 8.5, hex('#80deea'));
    GL3D.box(body, -52, 6, -2, -20, 11, 2, dark);
    GL3D.box(body, -54, 6, -1, -47, 22, 1, hex('#37474f'));
    GL3D.box(body, -1.5, 16, -1.5, 1.5, 20, 1.5, dark);
    for (const z of [-9, 9]) {
      GL3D.box(body, -15, -6, z - 1, 15, -4.5, z + 1, hex('#90a4ae'));
      for (const x of [-8, 6]) GL3D.box(body, x, -4.5, z - 0.6, x + 2, 0, z + 0.6, hex('#90a4ae'));
    }
    GL3D.box(body, 19, -3, -2, 21.5, 1, 2, [1, 1, 0.85], { glow: true });
    GL3D.box(body, -55, 20, -0.5, -53, 22, 0.5, [1, 0.1, 0.1], { glow: true });
    heliBody = G3.mesh(body);
    const rot = [];
    GL3D.box(rot, -50, 0, -2.2, 50, 1, 2.2, [0.12, 0.12, 0.12]);
    GL3D.box(rot, -2.2, 0, -50, 2.2, 1, 50, [0.12, 0.12, 0.12]);
    heliRotor = G3.mesh(rot);
    const pk = [];
    GL3D.box(pk, -7, 0, -6, 7, 10, 6, hex('#a1887f'));
    GL3D.box(pk, -1.5, -0.05, -6.2, 1.5, 10.2, 6.2, hex('#ffd54f'));
    GL3D.box(pk, -7.2, 4, -6.2, 7.2, 6, 6.2, hex('#8d6e63'));
    pkgMesh = G3.mesh(pk);
  }

  function drawPerson3d(x, z, a, color, skin, step, diving, y0) {
    const y = y0 ?? groundAt(x, z), sy = diving ? 0.45 : 1;
    M4.trs(model, x, y, z, -a, 1, sy, 1);
    G3.draw(personMesh(color, skin), model);
    const ca = Math.cos(a), sa = Math.sin(a), sw = diving ? 0 : Math.sin(step) * 2.2;
    for (const side of [-1, 1]) {
      const lx = sw * side, lz = side * 1.7;
      M4.trs(model, x + ca * lx - sa * lz, y, z + sa * lx + ca * lz, -a, 1, sy, 1);
      G3.draw(legMesh, model);
    }
  }

  // ---------- Camera and frame ----------

  const cam3 = { a: 0, dist: 90, cur: 90, fov: 1.1, ready: false };
  const view3 = { ex: 0, ez: 0, ca: 0, f: 1, back: false };
  function project(x, y, z) {
    const m = PV;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13], w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (w < 2) return null;
    return { x: (cx / w * 0.5 + 0.5) * W, y: (0.5 - cy / w * 0.5) * H, w };
  }

  function render3d(dt) {
    const gl = G3.gl, pc = player.car, tgt = pc || player, sp = pc ? speedOf(pc) : 0;
    // Chase camera: swings round behind your heading (half-following a drift), pulls in front of
    // buildings, and backs off and widens with speed. Hold C to look behind.
    let heading = pc ? pc.a : player.a;
    if (pc && sp > 80 && fwdSpeed(pc) > 0) heading = pc.a + angDiff(Math.atan2(pc.vy, pc.vx), pc.a) * 0.6;
    if (!cam3.ready) { cam3.a = heading; cam3.cur = cam3.dist = pc ? 90 : 50; cam3.ready = true; }
    const aiming = aimLocked();
    if (aim3.car !== pc) { aim3.car = pc; aim3.off = 0; aim3.cp = 0; }
    if (pc && aiming && (aim3.idle += dt) > 1.6) { aim3.off *= Math.exp(-3 * dt); aim3.cp *= Math.exp(-3 * dt); }
    aim3.zoom = Gfx.approach(aim3.zoom, aiming && aim3.ads && !pc ? 1 : 0, 9, dt);
    aim3.kick *= Math.exp(-14 * dt);
    if (aiming && !pc) cam3.a = player.a;   // mouse aim on foot: the camera is your eyes, no lag
    else cam3.a += angDiff(heading, cam3.a) * (1 - Math.exp(-(pc ? 4 : 6) * dt));
    view3.back = keys.has('KeyC') && !(aiming && !pc);
    const ca = cam3.a + (view3.back ? Math.PI : 0) + (aiming && pc ? aim3.off : 0);
    const baseY = groundAt(tgt.x, tgt.y) + (pc ? pc.z : 0);
    const sh = shake.offset(8);
    let ex, ey, ez, lx, ly, lz;
    if (aiming && !pc) {
      // Over the right shoulder, pitched with the mouse; the screen centre is where you aim.
      const p = aim3.pitch + aim3.kick, cp = Math.cos(p), spp = Math.sin(p), fx = Math.cos(ca), fz = Math.sin(ca);
      const side = 12 + aim3.zoom * 8, px = tgt.x - fz * side, pz = tgt.y + fx * side, py = baseY + 19;
      const want = 46 - aim3.zoom * 10;
      cam3.dist = Gfx.approach(cam3.dist, want, 6, dt);
      let d = cam3.dist;
      for (let k = 6; k <= cam3.dist; k += 4) if (solidAt(px - fx * cp * k, pz - fz * cp * k)) { d = Math.max(6, k - 5); break; }
      cam3.cur = d < cam3.cur ? d : Gfx.approach(cam3.cur, d, 4, dt);
      ex = px - fx * cp * cam3.cur + sh.x * 0.3; ez = pz - fz * cp * cam3.cur + sh.y * 0.3;
      ey = Math.max(groundAt(ex, ez) + 3, py - spp * cam3.cur);
      lx = px + fx * cp * 40; lz = pz + fz * cp * 40; ly = py + spp * 40;
    } else {
      const want = pc ? 88 + sp * 0.05 : 50, hgt = pc ? 34 + sp * 0.015 : 24;
      cam3.dist = Gfx.approach(cam3.dist, want, 3, dt);
      let d = cam3.dist;
      for (let k = 12; k <= cam3.dist; k += 6) if (solidAt(tgt.x - Math.cos(ca) * k, tgt.y - Math.sin(ca) * k)) { d = Math.max(10, k - 8); break; }
      cam3.cur = d < cam3.cur ? d : Gfx.approach(cam3.cur, d, 2.5, dt);
      ex = tgt.x - Math.cos(ca) * cam3.cur + sh.x * 0.5; ez = tgt.y - Math.sin(ca) * cam3.cur + sh.y * 0.5; ey = baseY + hgt;
      // Mouse aim in a car looks further down the road, so the crosshair clears your own roof.
      const look = aiming && pc ? 110 : 30;
      lx = tgt.x + Math.cos(ca) * look; lz = tgt.y + Math.sin(ca) * look; ly = baseY + (aiming && pc ? 14 : pc ? 10 : 14);
      // Mouse aim in a car: tilt the view up (to the chopper, say) as well as round.
      if (aiming && pc) ly += Math.tan(aim3.cp + aim3.kick) * Math.hypot(lx - ex, lz - ez);
    }
    const yaw = Math.atan2(lx - ex, -(lz - ez)), pitch = Math.atan2(ly - ey, Math.hypot(lx - ex, lz - ez));
    const boosting = pc && player.nitro > 0 && held('ShiftLeft', 'ShiftRight') && held('KeyW', 'ArrowUp');
    const fovWant = aiming && !pc ? 1.05 - aim3.zoom * 0.32 : 1.05 + Math.min(0.22, sp / 2200) + (boosting ? 0.1 : 0);
    cam3.fov = aiming && !pc ? fovWant : Gfx.approach(cam3.fov, fovWant, 3, dt);
    Object.assign(view3, { ex, ez, ca, f: 1 / Math.tan(cam3.fov / 2) });

    // Sky and light follow the clock.
    const dk = darkness(), kn = dk / 0.6;
    const F0 = THEME.fogDay, F1 = THEME.fogNight;
    const fog = [F0[0] + (F1[0] - F0[0]) * kn, F0[1] + (F1[1] - F0[1]) * kn, F0[2] + (F1[2] - F0[2]) * kn];
    const FOG0 = 520, FOG1 = 1200;
    G3.begin(cam3.fov, 2, 1700, fog, FOG0, FOG1, 1 - dk * 1.15);
    G3.camera(ex, ey, ez, yaw, pitch);
    M4.mul(PV, G3.proj, G3.view);
    const near = (x, y, r) => Math.abs(x - ex) < r && Math.abs(y - ez) < r && Math.hypot(x - ex, y - ez) < r;

    G3.bindTexture(null);
    G3.draw(city3d.main);
    G3.bindTexture(city3d.winTex);
    G3.tint(0.42, 0.56, 0.7, 0.85 * (1 - clamp(dk / 0.3, 0, 1)));
    G3.draw(city3d.night);
    G3.tint(0, 0, 0, 0);
    G3.bindTexture(null);

    // Cars.
    const flash = Math.floor(time * 8) % 2;
    for (const c of cars) {
      if (!near(c.x, c.y, 1300)) continue;
      M4.trs(model, c.x, groundAt(c.x, c.y) + c.z, c.y, -c.a);
      if (c.broken) G3.tint(0.08, 0.08, 0.08, 0.6);
      G3.draw(carMesh(c.type, c.color), model);
      if (c.broken) G3.tint(0, 0, 0, 0);
      if (c.type === 'police' || c.type === 'riot') {
        const on = !c.broken && (c.role === 'cop' || c.siren > 0), lb = c.type === 'riot' ? riotBar : lightBar;
        G3.draw(on && flash ? lb.red : lb.redOff, model);
        G3.draw(on && !flash ? lb.blue : lb.blueOff, model);
      }
    }
    // People.
    for (const p of peds) if (near(p.x, p.y, 900)) drawPerson3d(p.x, p.y, p.a || 0, p.color, p.skin, p.step, p.dive > 0);
    if (!pc) drawPerson3d(player.x, player.y, player.a, '#7c4dff', '#ffe0bd', player.walk, false);
    for (const o of officers) if (near(o.x, o.y, 900)) drawPerson3d(o.x, o.y, o.a, OFFICER_COLOR, '#f1c27d', o.step, o.stun > 0);
    // Gang members; bosses are doubled up so they stand out.
    for (const o of mobs) if (near(o.x, o.y, 900)) { drawPerson3d(o.x, o.y, o.a, mobColor(o), '#e0ac69', o.step, !!o.ko); if (o.boss && !o.ko) drawPerson3d(o.x, o.y, o.a, mobColor(o), '#e0ac69', o.step, false, groundAt(o.x, o.y) + 12); }
    draw3dBits(near);
    drawFriend3d();
    const tg = missionTarget();
    if (tg && mission.kind === 'taxi' && mission.stage === 'pickup') drawPerson3d(tg.x, tg.y, Math.atan2(player.y - tg.y, player.x - tg.x), '#fdd835', '#ffe0bd', time * 6, false);
    // Hidden packages spin and bob.
    for (const p of packages) {
      if (s.pkgs.includes(p.id) || !near(p.x, p.y, 900)) continue;
      M4.trs(model, p.x, groundAt(p.x, p.y) + 3 + Math.sin(time * 3 + p.id) * 2, p.y, time * 1.5 + p.id);
      G3.draw(pkgMesh, model);
    }
    // The police helicopter.
    // Yours, plus any chasing the other players nearby.
    const helis = (heli ? [heli] : []).concat(ghostHelis().filter(h => near(h.x, h.y, 1500)));
    for (const h of helis) {
      M4.trs(model, h.x, 240, h.y, -Math.atan2(h.sy - h.y, h.sx - h.x));
      if (h.flash > 0) G3.tint(1, 1, 1, 0.6);
      G3.draw(heliBody, model);
      if (h.flash > 0) G3.tint(0, 0, 0, 0);
      M4.trs(model, h.x, 260, h.y, h.a);
      G3.draw(heliRotor, model);
    }

    // See-through things: soft shadows (multiplied in), then markers and beacons, then light
    // pools (added on). Depth testing keeps all of them behind buildings.
    const dyn = city3d.dyn;
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    const shadows = [], shadowK = 0.55 * (1 - kn * 0.6);
    for (const c of cars) {
      if (!near(c.x, c.y, 480)) continue;
      const lift = Math.max(0.5, 1 - c.z / 120);
      rect3(shadows, c.x, c.y, groundAt(c.x, c.y) + 0.3, c.T.len * 0.72 * lift, c.T.wid * 0.85 * lift, c.a, [shadowK, shadowK, shadowK], true);
    }
    for (const p of peds) if (near(p.x, p.y, 350)) rect3(shadows, p.x, p.y, groundAt(p.x, p.y) + 0.3, 7, 7, 0, [shadowK, shadowK, shadowK], true);
    if (!pc) rect3(shadows, player.x, player.y, groundAt(player.x, player.y) + 0.3, 8, 8, 0, [shadowK, shadowK, shadowK], true);
    for (const k of skids) if (near(k.x, k.y, 420)) rect3(shadows, k.x, k.y, groundAt(k.x, k.y) + 0.25, 7, 11, k.a, [0.4, 0.4, 0.4], true);
    G3.bindTexture(city3d.spotTex);
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_COLOR);
    G3.draw(dyn.shadows = G3.mesh(shadows, dyn.shadows));

    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    G3.bindTexture(null);
    const rings = [], beams = [], pulse = 0.5 + 0.5 * Math.sin(time * 4);
    const outside = (x, z, r) => Math.hypot(x - ex, z - ez) > r + 14;      // a beacon with the camera inside it would tint the whole screen
    for (const m of markers) {
      if (!near(m.x, m.y, 1000)) continue;
      const active = mission && mission.kind === 'heist' && mission.target === m, r = active ? 46 : 32, col = hex(m.color);
      flatRing(rings, m.x, m.y, CURB + 0.4, r - 3, r, col);
      if (outside(m.x, m.y, r)) tube(beams, m.x, CURB, m.y, r, m.x, CURB + 22 + pulse * 6, m.y, r, col);
      if (active && mission.stage === 'crack') {
        const n = Math.max(1, Math.round(28 * mission.crack / mission.h.crack));
        for (let i = 0; i < n; i++) {
          const a0 = -Math.PI / 2 + i / 28 * TAU, a1 = a0 + TAU / 28;
          poly(rings, [[m.x + Math.cos(a0) * 50, CURB + 0.5, m.y + Math.sin(a0) * 50], [m.x + Math.cos(a1) * 50, CURB + 0.5, m.y + Math.sin(a1) * 50], [m.x + Math.cos(a1) * 56, CURB + 0.5, m.y + Math.sin(a1) * 56], [m.x + Math.cos(a0) * 56, CURB + 0.5, m.y + Math.sin(a0) * 56]], hex('#ffd54f'), [0, 1, 0], true);
        }
      }
    }
    for (const b of drops) if (near(b.x, b.y, 600)) flatRing(rings, b.x, b.y, groundAt(b.x, b.y) + 0.5, 10, 15, hex('#ffd54f'));
    for (const d of doors) {
      if (!near(d.x, d.y, 420)) continue;
      const closed = ((s.robbed || {})[(d.kind === 'shop' ? 's' : 'h') + d.id] || 0) > Date.now();
      flatRing(rings, d.x, d.y, CURB + 0.45, 7, 11, hex(closed ? '#616161' : d.kind === 'shop' ? '#4fc3f7' : '#ffb74d'));
    }
    if (tg) {
      const g = groundAt(tg.x, tg.y), col = hex(tg.color);
      flatRing(rings, tg.x, tg.y, g + 0.5, 36, 40, col);
      if (outside(tg.x, tg.y, 34)) tube(beams, tg.x, g, tg.y, 34, tg.x, g + 260, tg.y, 34, col);
    }
    if (mission && mission.kind === 'race') {
      const next = RACE[(mission.cp + 1) % RACE.length];
      if (mission.cp < RACE.length && outside(next.x, next.y, 30)) tube(beams, next.x, 0, next.y, 30, next.x, 120, next.y, 30, [0.8, 0.8, 0.8]);
    }
    const spot = [];
    for (const h of helis) tube(spot, h.x, 236, h.y, 3, h.sx, groundAt(h.sx, h.sy), h.sy, HELI_BEAM, [1, 1, 0.85]);
    G3.alpha(0.85);
    G3.draw(dyn.rings = G3.mesh(rings, dyn.rings));
    gl.disable(gl.CULL_FACE);
    G3.alpha(0.22 + pulse * 0.08);
    G3.draw(dyn.beams = G3.mesh(beams, dyn.beams));
    if (spot.length) { G3.alpha(0.07); G3.draw(dyn.spot = G3.mesh(spot, dyn.spot)); }
    gl.enable(gl.CULL_FACE);
    G3.alpha(1);

    const pools = [];
    if (kn > 0.05) {
      for (const L of city3d.lamps) {
        if (!near(L.x, L.z, 800)) continue;
        const k = kn * 0.5 * (1 - Math.hypot(L.x - ex, L.z - ez) / 800);
        rect3(pools, L.x, L.z, CURB + 0.45, 75, 75, 0, [k, k * 0.8, k * 0.5], true);
      }
      for (const c of cars) {
        if (c.broken || !near(c.x, c.y, 700)) continue;
        const k = kn * 0.6 * (1 - Math.hypot(c.x - ex, c.y - ez) / 700), f = c.T.len / 2 + 44;
        rect3(pools, c.x + Math.cos(c.a) * f, c.y + Math.sin(c.a) * f, groundAt(c.x, c.y) + 0.5, 52, 34, c.a, [k, k * 0.97, k * 0.8], true);
        if ((c.type === 'police' || c.type === 'riot') && (c.role === 'cop' || c.siren > 0)) rect3(pools, c.x, c.y, groundAt(c.x, c.y) + 0.55, 55, 55, 0, flash ? [k * 1.2, 0, 0] : [0, k * 0.4, k * 1.3], true);
      }
    }
    for (const h of helis) { const k = 0.25 + kn * 0.6; rect3(pools, h.sx, h.sy, groundAt(h.sx, h.sy) + 0.6, HELI_BEAM * 1.25, HELI_BEAM * 1.25, 0, [k, k, k * 0.85], true); }
    if (pools.length) {
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.uniform2f(G3.u.fogRange, 1e6, 2e6);
      G3.bindTexture(city3d.spotTex);
      G3.draw(dyn.pools = G3.mesh(pools, dyn.pools));
      gl.uniform2f(G3.u.fogRange, FOG0, FOG1);
      G3.bindTexture(null);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  // World-space bits on the HUD layer: particles, floating text and landmark labels.
  function drawWorldHud3d() {
    const scale = view3.f * H / 2;
    for (const p of fx.list) {
      const lift = p.grow ? 6 + p.t * 22 : 5 + (p.z || 0);
      const q = project(p.x, groundAt(p.x, p.y) + lift, p.y);
      if (!q || q.w > 700) continue;
      ctx.globalAlpha = clamp(p.fade ? 1 - p.t / p.life : 1, 0, 1) * 0.75;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(0.6, Math.min(40, p.size * 0.7 * scale / q.w)), 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const m of markers) {
      const d = Math.hypot(m.x - player.x, m.y - player.y);
      if (d > 750) continue;
      const q = project(m.x, CURB + 48, m.y);
      if (!q) continue;
      ctx.globalAlpha = clamp((750 - d) / 150, 0, 1);
      Gfx.text(ctx, m.icon, q.x, q.y, { size: clamp(22 * 300 / q.w, 12, 28), stroke: null });
      if (d < 400) Gfx.text(ctx, m.name, q.x, q.y + clamp(22 * 300 / q.w, 12, 28) * 0.9, { size: 12, color: '#fff', width: 3 });
    }
    ctx.globalAlpha = 1;
    for (const f of pops.list) {
      if (f.t < 0) continue;
      const k = f.t / f.life, q = project(f.x, 34 + f.rise * k * 0.7, f.y);
      if (!q || q.w > 900) continue;
      ctx.globalAlpha = clamp(1 - k * k, 0, 1);
      Gfx.text(ctx, f.str, q.x, q.y, { size: clamp(f.size * 220 / q.w, 11, f.size * 1.4), color: f.color });
    }
    ctx.globalAlpha = 1;
    for (const d of doors) {
      const dd = Math.hypot(d.x - player.x, d.y - player.y);
      if (dd > 260) continue;
      const q = project(d.x, CURB + 20, d.y);
      if (q) Gfx.text(ctx, d.kind === 'shop' ? `🏪 ${d.name}` : d.kane ? "🕵️ Kane's house" : '🚪', q.x, q.y, { size: clamp(16 * 200 / q.w, 10, 16), color: '#fff', width: 3 });
    }
    for (const b of drops) {
      const q = project(b.x, groundAt(b.x, b.y) + 8 + Math.sin(time * 5 + b.x) * 2, b.y);
      if (q && q.w < 700) Gfx.text(ctx, '💰', q.x, q.y, { size: clamp(26 * 160 / q.w, 12, 30), stroke: null });
    }
    if (armored && !armored.broken) {
      const q = project(armored.x, groundAt(armored.x, armored.y) + 40, armored.y);
      if (q && q.w < 900) Gfx.text(ctx, '💰', q.x, q.y + Math.sin(time * 4) * 3, { size: clamp(22 * 250 / q.w, 12, 26), stroke: null });
    }
    drawTracers3d();
    friendTag3d();
    if (overlayEl.hidden && !mapOpen) drawCrosshair();
    if (view3.back) Gfx.text(ctx, 'REAR VIEW', W / 2, H - 24, { size: 14, color: '#80deea' });
  }

  // Off-screen things you need to know about: the job target, and cops closing in from behind.
  function edgeArrow(x, y, color, size) {
    const rel = angDiff(Math.atan2(y - player.y, x - player.x), view3.ca);
    const px = W / 2 + Math.sin(rel) * (W / 2 - 70), py = H / 2 - Math.cos(rel) * (H / 2 - 64);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rel - Math.PI / 2);
    ctx.scale(size, size);
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(-10, -13); ctx.lineTo(-4, 0); ctx.lineTo(-10, 13); ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.restore();
  }
  function drawArrows3d() {
    const tg = hintTarget();
    if (tg) {
      const q = project(tg.x, groundAt(tg.x, tg.y) + 70, tg.y), dist = Math.hypot(tg.x - player.x, tg.y - player.y);
      if (q && q.x > 30 && q.x < W - 30 && q.y > 70 && q.y < H - 30) {
        Gfx.text(ctx, '▼', q.x, q.y + Math.sin(time * 5) * 4, { size: 22, color: tg.color });
        Gfx.text(ctx, `${Math.round(dist / 10)} m`, q.x, q.y - 20, { size: 12 });
      } else edgeArrow(tg.x, tg.y, tg.color, 1);
    }
    for (const c of cars) {
      if (c.role !== 'cop' || c.broken || Math.hypot(c.x - player.x, c.y - player.y) > 900) continue;
      const q = project(c.x, 10, c.y);
      if (q && q.x > 0 && q.x < W && q.y > 0 && q.y < H) continue;
      edgeArrow(c.x, c.y, Math.floor(time * 6) % 2 ? '#ff1744' : '#2979ff', 0.65);
    }
    if (online()) {
      const q = project(friend.x, 20, friend.y);
      if (!(q && q.x > 0 && q.x < W && q.y > 0 && q.y < H)) edgeArrow(friend.x, friend.y, FRIEND_COLOR, 0.7);
    }
  }

  // A round radar that turns with the camera, so "up" is always the way you're looking.
  function drawRadar() {
    const R0 = 74, cx = W - R0 - 14, cy = H - R0 - 14, k = 0.065, rot = -Math.PI / 2 - view3.ca;
    ctx.save();
    ctx.fillStyle = 'rgba(20,28,40,0.78)';
    ctx.beginPath(); ctx.arc(cx, cy, R0 + 5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, R0, 0, TAU); ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.fillStyle = THEME.sea;
    ctx.fillRect(-R0 * 1.5, -R0 * 1.5, R0 * 3, R0 * 3);
    ctx.drawImage(mapCanvas, -player.x * k, -player.y * k, WORLD * k, WORLD * k);
    const dot = (x, y, c, r, pin) => {
      let dx = (x - player.x) * k, dy = (y - player.y) * k;
      const m = Math.hypot(dx, dy);
      if (m > R0 - 6) { if (!pin) return; dx *= (R0 - 6) / m; dy *= (R0 - 6) / m; }
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(dx, dy, r, 0, TAU); ctx.fill();
    };
    for (const m of markers) dot(m.x, m.y, m.color, 3);
    if (mission && mission.kind === 'race') RACE.forEach((p, i) => { if (i >= mission.cp % RACE.length) dot(p.x, p.y, 'rgba(255,255,255,0.55)', 2); });
    if (heli) { ctx.fillStyle = 'rgba(255,255,200,0.25)'; ctx.beginPath(); ctx.arc((heli.sx - player.x) * k, (heli.sy - player.y) * k, HELI_BEAM * k, 0, TAU); ctx.fill(); }
    for (const g of ghostHelis()) { ctx.fillStyle = 'rgba(255,255,200,0.18)'; ctx.beginPath(); ctx.arc((g.sx - player.x) * k, (g.sy - player.y) * k, HELI_BEAM * k, 0, TAU); ctx.fill(); }
    for (const c of cars) if (c.role === 'cop' || (c.ghost && !c.broken)) dot(c.x, c.y, Math.floor(time * 6) % 2 ? '#ff1744' : '#2979ff', 3, c.role === 'cop');
    for (const al of alerts) if (Math.floor(time * 4) % 2) dot(al.x, al.y, '#ff5252', 5, true);
    if (armored && !armored.broken) dot(armored.x, armored.y, '#ffd54f', 4.5, true);
    for (const b of drops) dot(b.x, b.y, '#ffd54f', 2.5);
    for (const f of others()) dot(f.x, f.y, f.tagColor, 4.5, true);
    const tg = missionTarget();
    if (tg) { ctx.strokeStyle = '#000'; dot(tg.x, tg.y, tg.color, 5, true); }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, R0, 0, TAU); ctx.stroke();
    const na = -Math.PI / 2 + rot;
    Gfx.text(ctx, 'N', cx + Math.cos(na) * (R0 - 9), cy + Math.sin(na) * (R0 - 9), { size: 11, color: '#ff8a80', width: 3 });
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((player.car ? player.car.a : player.a) + rot);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-6, -6); ctx.lineTo(-2, 0); ctx.lineTo(-6, 6); ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.restore();
  }

  // ---------- Inside: houses and shops ----------
  // Walking into a door loads a separate area (the city pauses until you come out). Houses are
  // burglaries: grab what you can carry before anyone notices. By night the owner is asleep and
  // noise wakes them; by day there's an alarm keypad by the door to beat. Shops can be held up
  // with a gun. What you steal goes in your bag, and the Lucky Pawn buys it.

  const IW = 760, IH = 480;               // interior size
  const BAG_SLOTS = 6;
  const LOOT = {
    tv: { icon: '📺', name: 'TV', value: 350, grab: 2, slots: 2, noise: 14 },
    laptop: { icon: '💻', name: 'Laptop', value: 280, grab: 1, slots: 1, noise: 5 },
    jewels: { icon: '💍', name: 'Jewelry', value: 450, grab: 0.8, slots: 1, noise: 3 },
    console: { icon: '🎮', name: 'Game console', value: 220, grab: 1, slots: 1, noise: 5 },
    painting: { icon: '🖼️', name: 'Painting', value: 600, grab: 1.6, slots: 2, noise: 9 },
    guitar: { icon: '🎸', name: 'Guitar', value: 300, grab: 1, slots: 2, noise: 10 },
    watch: { icon: '⌚', name: 'Watch', value: 380, grab: 0.6, slots: 1, noise: 2 },
    cash: { icon: '💵', name: 'Cash stash', cash: [80, 400], grab: 0.6, slots: 0, noise: 2 },
    safe: { icon: '🔐', name: 'Wall safe', cash: [900, 2400], grab: 7, slots: 0, noise: 30 },
    snacks: { icon: '🍫', name: 'Snacks', cash: [10, 30], grab: 0.5, slots: 0, noise: 0 },
    register: { icon: '🧾', name: 'Cash register', cash: [300, 1100], grab: 3.5, slots: 0, noise: 0, holdup: true },
    ledger: { icon: '📒', name: "The councilman's ledger", grab: 1.2, slots: 0, noise: 3, story: true },
    file: { icon: '🗂️', name: "Kane's evidence file", grab: 2, slots: 0, noise: 6, story: true },
  };
  const bagValue = () => (s.bag || []).reduce((t, id) => t + (LOOT[id]?.value || 0), 0);
  const bagUsed = () => (s.bag || []).reduce((t, id) => t + (LOOT[id]?.slots || 0), 0);
  const wall = (x1, y1, x2, y2) => ({ x1, y1, x2, y2, wall: true });
  const thing = (x1, y1, x2, y2, color, label) => ({ x1, y1, x2, y2, color, label });

  // Two house plans, either way round; what's lying about depends on the house.
  function houseArea(door) {
    const r = Gfx.rng(5000 + door.id), flip = r() < 0.5, plan = r() < 0.5 ? 0 : 1, T = 14;
    let solids = [wall(0, 0, IW, T), wall(0, 0, T, IH), wall(IW - T, 0, IW, IH), wall(0, IH - T, IW / 2 - 44, IH), wall(IW / 2 + 44, IH - T, IW, IH)];
    let spots;
    if (plan === 0) {
      solids.push(wall(300, 0, 300 + T, 170), wall(300, 250, 300 + T, IH), wall(300, 230, 470, 230 + T), wall(550, 230, IW, 230 + T));
      solids.push(thing(40, 40, 200, 90, '#8d6e63', 'Sofa'), thing(90, 150, 180, 200, '#a1887f', 'Table'), thing(340, 30, 720, 70, '#b0bec5', 'Kitchen'), thing(560, 300, 720, 430, '#7986cb', 'Bed'), thing(330, 262, 410, 300, '#6d4c41', 'Wardrobe'));
      spots = [[60, 300, ['tv', 'console', 'guitar']], [230, 60, ['painting', 'tv']], [140, 400, ['console', 'laptop', 'guitar']], [400, 120, ['cash', 'laptop']], [690, 140, ['cash', 'watch']], [480, 300, ['jewels', 'watch']], [690, 260, ['safe', 'painting', 'jewels']], [360, 330, ['laptop', 'cash']]];
    } else {
      solids.push(wall(0, 210, 250, 210 + T), wall(330, 210, IW, 210 + T), wall(380, 0, 380 + T, 120), wall(380, 160, 380 + T, 210));
      solids.push(thing(40, 300, 220, 350, '#8d6e63', 'Sofa'), thing(560, 300, 700, 360, '#a1887f', 'Dining table'), thing(40, 30, 180, 150, '#7986cb', 'Bed'), thing(430, 30, 720, 70, '#b0bec5', 'Kitchen'), thing(250, 30, 340, 70, '#6d4c41', 'Desk'));
      spots = [[290, 110, ['laptop', 'watch']], [60, 180, ['jewels', 'cash']], [330, 170, ['safe', 'painting']], [120, 410, ['tv', 'guitar', 'console']], [400, 420, ['painting', 'tv']], [700, 420, ['cash', 'console']], [600, 120, ['cash', 'laptop']], [240, 300, ['console', 'guitar']]];
    }
    const fx_ = x => (flip ? IW - x : x);
    if (flip) solids = solids.map(b => ({ ...b, x1: IW - b.x2, x2: IW - b.x1 }));
    const loot = [];
    for (const [x, y, kinds] of spots) if (r() < 0.75) loot.push({ x: fx_(x), y, id: kinds[Math.floor(r() * kinds.length)] });
    const bed = solids.find(b => b.label === 'Bed');
    // The story's special items wait in the bedroom.
    const st = storyStep();
    if (st && st.t === 'burgle' && st.door === door) loot.push({ x: (bed.x1 + bed.x2) / 2, y: bed.y2 + 26, id: st.item });
    const night = darkness() > 0.25 || door.kane;
    return { kind: 'house', door, w: IW, h: IH, solids, loot, exit: { x: IW / 2, y: IH - 24 }, floor: ['#d7ccc8', '#bcaaa4'][plan],
      owner: night ? { x: (bed.x1 + bed.x2) / 2, y: (bed.y1 + bed.y2) / 2, awake: false } : null,
      keypad: night ? null : { x: IW / 2 + 70, y: IH - 40, left: 7, done: false } };
  }

  function shopArea(door) {
    const r = Gfx.rng(9000 + door.id), T = 14;
    const solids = [wall(0, 0, IW, T), wall(0, 0, T, IH), wall(IW - T, 0, IW, IH), wall(0, IH - T, IW / 2 - 44, IH), wall(IW / 2 + 44, IH - T, IW, IH),
      thing(250, 60, 510, 100, '#5d4037', 'Counter'), thing(60, 180, 90, 380, '#90a4ae', 'Shelf'), thing(200, 180, 230, 380, '#90a4ae', 'Shelf'), thing(530, 180, 560, 380, '#90a4ae', 'Shelf'), thing(670, 180, 700, 380, '#90a4ae', 'Shelf'), thing(620, 30, 740, 70, '#4fc3f7', 'Fridges')];
    const loot = [{ x: 380, y: 124, id: 'register' }];
    for (const sx of [75, 215, 545, 685]) for (const sy of [200, 280, 360]) if (r() < 0.45) loot.push({ x: sx + (sx < 380 ? 30 : -30), y: sy, id: 'snacks' });
    return { kind: 'shop', door, w: IW, h: IH, solids, loot, exit: { x: IW / 2, y: IH - 24 }, floor: '#eceff1', clerk: { x: 380, y: 40 } };
  }

  let area = null;
  function enterArea(door) {
    const key = (door.kind === 'shop' ? 's' : 'h') + door.id, until = (s.robbed || {})[key] || 0;
    const st = storyStep(), storyHere = st && st.t === 'burgle' && st.door === door;
    if (until > Date.now() && !storyHere) {
      const left = Math.ceil((until - Date.now()) / 60000);
      return say(door.kind === 'shop' ? 'Closed after your last visit' : 'Already cleaned out', `Try again in ${left} min`, 2, '#ff8a80');
    }
    if (player.car) return;
    area = door.kind === 'shop' ? shopArea(door) : houseArea(door);
    Object.assign(area, { px: area.exit.x, py: area.exit.y - 20, a: -Math.PI / 2, walk: 0, noise: 0, grab: null, grabT: 0, took: 0, called: false, callT: 0, t: 0, watched: stars > 0 && seen });
    cam3i.ready = false;
    sfx.door();
    if (area.watched) return say('They saw you go in!', 'The police are waiting outside: hiding in here won\'t work', 2.8, '#ff5252');
    if (area.kind === 'shop') say(door.name, s.gun ? 'Hold E at the register to rob it' : 'Grab a snack, or come back with a gun', 2.4, '#fff59d');
    else if (area.owner) say('Someone\'s asleep in here', 'Walk, don\'t run (Shift is loud). Hold E to grab things.', 2.8, '#b39ddb');
    else say('House alarm!', 'Hold E at the keypad by the door before it goes off', 2.6, '#ff8a80');
  }

  function leaveArea() {
    const A = area, d = A.door;
    area = null;
    if (A.mesh) G3.freeMesh(A.mesh);
    player.x = d.x; player.y = d.y + 16; player.a = Math.PI / 2; player.vx = player.vy = 0;
    cam.x = player.x - W / 2 / cam.z; cam.y = player.y - H / 2 / cam.z;
    cam3.ready = false;
    sfx.door();
    if (A.took) {
      s.robbed = s.robbed || {};
      s.robbed[(d.kind === 'shop' ? 's' : 'h') + d.id] = Date.now() + (d.kind === 'shop' ? 8 : 12) * 60000;
      if (d.kind === 'house') { s.burgles = (s.burgles || 0) + 1; if (s.burgles >= 5) Arcade.flag('getaway-burglar'); }
    }
    if (A.called) {
      addStars(Math.max(stars, 2), 'Police on the way!');
      reportCrime(d.kind === 'shop' ? 'holdup' : 'burglary', d.name);
      for (let k = 0; k < 2; k++) spawnCop();
    }
    if (A.watched && stars) { seen = true; evadeT = 0; lastSeen = { x: player.x, y: player.y }; }
    persist();
  }

  function areaSolid(x, y, r) {
    if (x < r || y < r || x > area.w - r || y > area.h - r) return true;
    return area.solids.some(b => x > b.x1 - r && x < b.x2 + r && y > b.y1 - r && y < b.y2 + r);
  }

  function updateArea(dt) {
    const A = area;
    if (A.kind === 'metro') return updateMetro(dt);
    A.t += dt;
    const m = areaWalk(A, dt, areaSolid);
    A.noise = Math.max(0, A.noise - (m > 0 ? 1 : 6) * dt);
    updateRoom(A, dt);
  }

  // Walking inside an area: top-down in Classic view; in 3D, turn and walk like outside.
  // Returns how hard you pushed the stick (0 when standing still).
  function areaWalk(A, dt, solid) {
    const c = controls();
    let mx = c.x, my = c.y, m;
    const wantMove = view3d ? (c.stick ? -c.stick.y * c.stick.m : -c.y) > 0 : (c.stick ? c.stick.m > 0 : !!(c.x || c.y));
    sprinting = sprintGate(c.boost && wantMove);
    const sp = sprinting ? 190 : 110;
    if (view3d) {
      let turn = c.x, move = -c.y;
      if (c.stick) { turn = c.stick.x * c.stick.m; move = -c.stick.y * c.stick.m; }
      A.a += turn * 3 * dt;
      m = Math.abs(move);
      mx = Math.cos(A.a) * move * (move < 0 ? 0.6 : 1);
      my = Math.sin(A.a) * move * (move < 0 ? 0.6 : 1);
      if (turn) A.walk += dt * 5;
    } else {
      if (c.stick) { mx = c.stick.x * c.stick.m; my = c.stick.y * c.stick.m; }
      m = Math.hypot(mx, my);
      if (m > 0) A.a = Math.atan2(my, mx);
    }
    if (m > 0) {
      const k = Math.max(1, Math.hypot(mx, my)), vx = mx / k * sp, vy = my / k * sp;
      A.walk += dt * (sprinting ? 14 : 9);
      if (!solid(A.px + vx * dt, A.py, 9)) A.px += vx * dt;
      if (!solid(A.px, A.py + vy * dt, 9)) A.py += vy * dt;
      A.noise += (sprinting ? 22 : 1.5) * dt;
    } else sprinting = false;
    tickStamina(dt);
    return m;
  }

  // A house or a shop: the front door, grabbing things, the alarm and the owner.
  function updateRoom(A, dt) {
    // Out the front door.
    if (A.py > A.h - 22 && Math.abs(A.px - A.w / 2) < 44) return leaveArea();
    // The nearest thing you can grab, or the keypad, held with E.
    const holding = botIn ? !!botIn.grab : keys.has('KeyE') || keys.has('KeyF') || touchBrake !== false;
    let near = null, bd = 40;
    for (const l of A.loot) { const d = Math.hypot(l.x - A.px, l.y - A.py); if (d < bd) { bd = d; near = l; } }
    if (A.keypad && !A.keypad.done && Math.hypot(A.keypad.x - A.px, A.keypad.y - A.py) < 40) near = A.keypad;
    if (near !== A.grab) { A.grab = near; A.grabT = 0; }
    if (near && holding) {
      if (near === A.keypad) {
        A.grabT += dt;
        if (A.grabT >= 2.2) { near.done = true; A.grab = null; say('Alarm off', 'Now help yourself', 1.6, '#9be37a'); sfx.pickup(); }
      } else {
        const L = LOOT[near.id];
        if (L.holdup && !s.gun) { if (A.grabT === 0) say('The clerk laughs at you', 'You need a gun to rob a shop: try 🔫 Bullseye Guns', 2.4, '#ff8a80'); A.grabT = 0.001; }
        else if (L.slots && bagUsed() + L.slots > BAG_SLOTS) { if (A.grabT === 0) say('Your bag is full', 'Sell it at the 💰 Lucky Pawn', 2, '#ff8a80'); A.grabT = 0.001; }
        else {
          A.grabT += dt;
          A.noise += L.noise * dt;
          if (L.holdup && !A.called) { A.called = true; say('"Don\'t shoot! Take it!"', 'The clerk hit the panic button: the police are coming', 2.6, '#ff8a80'); }
          if (A.grabT >= L.grab) takeLoot(near);
        }
      }
    } else if (A.grab && A.grabT > 0 && !holding) A.grabT = 0;
    // The day alarm: beat the keypad before it runs out.
    if (A.keypad && !A.keypad.done && !A.called) {
      A.keypad.left -= dt;
      if (A.keypad.left <= 0) { A.called = true; say('ALARM!', 'The police are on their way: grab what you can and go', 2.6, '#ff5252'); sfx.bad(); }
    }
    // The night owner: too much noise and they wake up and call it in.
    if (A.owner && !A.owner.awake && A.noise >= 100) {
      A.owner.awake = true;
      A.callT = 10;
      say('The owner woke up!', 'They\'re calling the police: get out!', 2.6, '#ff5252');
      sfx.bad();
    }
    if (A.owner && A.owner.awake && !A.called) { A.callT -= dt; if (A.callT <= 0) A.called = true; }
    // Hiding indoors: the police keep searching outside, and give up in the usual time (unless
    // they watched you walk in).
    if (stars > 0 && !A.called && !A.watched) {
      evadeT += dt * (1 + s.perks.scanner * 0.3);
      if (evadeT >= searchNeed()) clearStars('They lost you while you hid');
    }
  }

  function takeLoot(l) {
    const A = area, L = LOOT[l.id];
    A.loot = A.loot.filter(x => x !== l);
    A.grab = null; A.grabT = 0; A.took++;
    sfx.pickup();
    if (L.cash) {
      const n = Math.round(L.cash[0] + Math.random() * (L.cash[1] - L.cash[0]));
      earn(n, undefined, undefined, undefined, 'loot');
      pops.add(`${L.icon} +${money(n)}`, player.x, player.y - 40, { color: '#9be37a', size: 18 });
      floatsIn.push({ text: `${L.icon} +${money(n)}`, x: l.x, y: l.y, t: 1.2 });
      if (L.holdup) { s.holdups = (s.holdups || 0) + 1; Arcade.flag('getaway-holdup'); }
    } else if (L.story) {
      s.items = [...new Set([...(s.items || []), l.id])];
      floatsIn.push({ text: `${L.icon} Got it!`, x: l.x, y: l.y, t: 1.5 });
      say(L.name, 'That\'s what you came for', 2, '#ffd54f');
    } else {
      s.bag = [...(s.bag || []), l.id];
      floatsIn.push({ text: `${L.icon} ${L.name} · ${money(L.value)}`, x: l.x, y: l.y, t: 1.2 });
    }
  }
  const floatsIn = [];

  function drawArea() {
    if (area.kind === 'metro') return drawMetro();
    const A = area, g = ctx;
    // The whole room fits on screen.
    const z = Math.min(W / (A.w + 40), H / (A.h + 40)), cx = A.w / 2, cy = A.h / 2;
    g.fillStyle = '#111318';
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(W / 2, H / 2); g.scale(z, z); g.translate(-cx, -cy);
    // Floor.
    g.fillStyle = A.floor;
    g.fillRect(0, 0, A.w, A.h);
    g.strokeStyle = 'rgba(0,0,0,0.06)'; g.lineWidth = 1;
    for (let x = 0; x < A.w; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, A.h); g.stroke(); }
    for (let y = 0; y < A.h; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(A.w, y); g.stroke(); }
    // Rug by the door.
    g.fillStyle = 'rgba(120,60,40,0.35)';
    g.fillRect(A.w / 2 - 50, A.h - 70, 100, 50);
    for (const b of A.solids) {
      if (b.wall) { g.fillStyle = '#3e4451'; g.fillRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1); continue; }
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(b.x1 + 4, b.y1 + 5, b.x2 - b.x1, b.y2 - b.y1);
      g.fillStyle = b.color; Gfx.roundRect(g, b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1, 6); g.fill();
      Gfx.text(g, b.label, (b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2, { size: 11, color: 'rgba(255,255,255,0.8)', stroke: null });
    }
    // Loot glints.
    for (const l of A.loot) {
      const L = LOOT[l.id], bob = Math.sin(time * 4 + l.x) * 2;
      g.fillStyle = L.story ? 'rgba(255,213,79,0.45)' : 'rgba(255,255,255,0.35)';
      g.beginPath(); g.arc(l.x, l.y, 18 + Math.sin(time * 5) * 2, 0, TAU); g.fill();
      Gfx.text(g, L.icon, l.x, l.y + bob, { size: 22, stroke: null });
    }
    if (A.keypad && !A.keypad.done) {
      g.fillStyle = A.keypad.left < 3 && Math.floor(time * 6) % 2 ? '#ff1744' : '#263238';
      Gfx.roundRect(g, A.keypad.x - 10, A.keypad.y - 14, 20, 28, 4); g.fill();
      Gfx.text(g, '🔢', A.keypad.x, A.keypad.y - 26, { size: 14, stroke: null });
    }
    if (A.owner) {
      drawPerson(A.owner.x, A.owner.y, A.owner.awake ? Math.sin(time * 6) : 0, '#ffccbc', '#ffe0bd', 0, false);
      if (!A.owner.awake) Gfx.text(g, 'z Z', A.owner.x + 18, A.owner.y - 22 - Math.sin(time * 2) * 4, { size: 14, color: '#fff' });
      else Gfx.text(g, '📞 !', A.owner.x, A.owner.y - 28, { size: 16, color: '#ff5252' });
    }
    if (A.clerk) {
      drawPerson(A.clerk.x, A.clerk.y, Math.PI / 2, '#4db6ac', '#ffe0bd', 0, false);
      if (A.called) Gfx.text(g, '😱', A.clerk.x, A.clerk.y - 26, { size: 16, stroke: null });
    }
    // You (with your gun out if you have one).
    drawPerson(A.px, A.py, A.a, '#7c4dff', '#ffe0bd', A.walk, false);
    if (s.gun) drawGunInHand(A.px, A.py, A.a);
    // Grab ring.
    if (A.grab && A.grabT > 0) {
      const need = A.grab === A.keypad ? 2.2 : LOOT[A.grab.id].grab;
      g.strokeStyle = '#ffd54f'; g.lineWidth = 4;
      g.beginPath(); g.arc(A.grab.x, A.grab.y, 24, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, A.grabT / need)); g.stroke();
    }
    for (let i = floatsIn.length - 1; i >= 0; i--) {
      const f = floatsIn[i];
      f.t -= 1 / 60;
      if (f.t <= 0) { floatsIn.splice(i, 1); continue; }
      Gfx.text(g, f.text, f.x, f.y - 30 - (1.2 - f.t) * 30, { size: 15, color: '#9be37a' });
    }
    // Night: dim the room, with a pool of light around you.
    if (A.owner) {
      g.fillStyle = 'rgba(10,14,40,0.45)';
      g.fillRect(0, 0, A.w, A.h);
      g.globalCompositeOperation = 'lighter';
      const lg = g.createRadialGradient(A.px, A.py, 5, A.px, A.py, 120);
      lg.addColorStop(0, 'rgba(255,240,200,0.25)'); lg.addColorStop(1, 'rgba(255,240,200,0)');
      g.fillStyle = lg; g.fillRect(A.px - 120, A.py - 120, 240, 240);
      g.globalCompositeOperation = 'source-over';
    }
    g.restore();
  }

  function drawAreaHud() {
    if (area.kind === 'metro') return drawMetroHud();
    const A = area;
    const title = A.kind === 'shop' ? `🏪 ${A.door.name}` : A.door.kane ? "🏠 Kane's house" : '🏠 House';
    Gfx.card(ctx, 12, 12, 260, 40);
    Gfx.text(ctx, `${title} · ${money(s.cash)}`, 24, 32, { size: 15, align: 'left', stroke: null, color: '#fff' });
    // The bag.
    Gfx.card(ctx, 12, H - 64, 260, 52);
    Gfx.text(ctx, `🎒 ${bagUsed()}/${BAG_SLOTS} · worth ${money(bagValue())}`, 24, H - 46, { size: 13, align: 'left', stroke: null });
    Gfx.text(ctx, 'Hold E to grab · walk out the front door to leave', 24, H - 26, { size: 11, align: 'left', stroke: null, color: '#90a4ae' });
    drawStamina(H - 104);
    if (A.owner && !A.called) {
      Gfx.card(ctx, W - 232, 12, 220, 40);
      Gfx.text(ctx, A.owner.awake ? `Calling the police… ${Math.ceil(A.callT)}` : 'Noise', W - 220, 26, { size: 11, align: 'left', stroke: null, color: A.owner.awake ? '#ff5252' : '#cfd8dc' });
      Gfx.bar(ctx, W - 220, 34, 196, 9, Math.min(1, A.noise / 100), A.noise > 70 ? '#ff5252' : '#ffd54f');
    }
    if (A.keypad && !A.keypad.done && !A.called) {
      Gfx.card(ctx, W - 232, 12, 220, 40);
      Gfx.text(ctx, `Alarm in ${A.keypad.left.toFixed(1)} s`, W - 122, 32, { size: 15, stroke: null, color: '#ff8a80' });
    }
    if (A.called) Gfx.text(ctx, '🚨 The police are coming. Get out!', W / 2, 30, { size: 16, color: '#ff5252' });
    else if (A.watched && stars) Gfx.text(ctx, '🚔 The police are waiting outside', W / 2, 30, { size: 16, color: '#ff8a80' });
    else if (stars) Gfx.text(ctx, `🤫 Hiding · they give up in ${Math.ceil(Math.max(0, searchNeed() - evadeT) / (1 + s.perks.scanner * 0.3))} s`, W / 2, 30, { size: 16, color: '#80deea' });
    const near = A.grab;
    if (near && near !== A.keypad) { const L = LOOT[near.id]; Gfx.text(ctx, `${L.icon} ${L.name}${L.value ? ' · ' + money(L.value) : ''} · hold E`, W / 2, H - 90, { size: 14 }); }
    else if (near) Gfx.text(ctx, '🔢 Hold E to disarm', W / 2, H - 90, { size: 14 });
    if (banner) {
      ctx.globalAlpha = clamp(banner.t / 0.4, 0, 1);
      Gfx.text(ctx, banner.text, W / 2, H / 2 - 120, { size: 28, color: banner.color, width: 6 });
      if (banner.sub) Gfx.text(ctx, banner.sub, W / 2, H / 2 - 90, { size: 14, width: 4 });
      ctx.globalAlpha = 1;
    }
  }

  // ---------- Inside, in 3D ----------
  // The same room and rules as above, drawn in WebGL with the chase camera up above your
  // shoulder. The room's (x, y) is the 3D (x, z); walls are short enough to see over.

  const WALL_H = 46;
  const FURN = {
    Sofa: { h: 12, top: 20 }, Table: { h: 13 }, Kitchen: { h: 26 }, Bed: { h: 10 }, Wardrobe: { h: 44 }, Desk: { h: 14 },
    'Dining table': { h: 13 }, Counter: { h: 18 }, Shelf: { h: 36 }, Fridges: { h: 44 },
  };
  const LOOT_COL = { tv: '#263238', laptop: '#90a4ae', jewels: '#ffd54f', console: '#37474f', painting: '#d84315', guitar: '#8d6e63', watch: '#cfd8dc', cash: '#66bb6a', safe: '#546e7a', snacks: '#ef5350', register: '#455a64', ledger: '#3e2723', file: '#f9a825' };
  const cam3i = { a: 0, ready: false };

  function areaMesh(A) {
    const out = [], night = !!A.owner;
    const floor = hex(A.floor), wallCol = hex(A.kind === 'shop' ? '#cfd8dc' : '#e0d6c8'), trim = hex('#5d4037');
    // Floor boards (or tiles in a shop), the outside step beyond the door, and a rug.
    for (let x = 0; x < A.w; x += 40) for (let z = 0; z < A.h; z += 40) {
      const k = A.kind === 'shop' ? ((x / 40 + z / 40) % 2 ? 0.93 : 1) : 0.95 + ((x * 7 + z * 3) % 5) * 0.012;
      GL3D.box(out, x, -1, z, Math.min(A.w, x + 40), 0, Math.min(A.h, z + 40), mulCol(floor, k), { skip: 'bnsew' });
    }
    GL3D.box(out, A.w / 2 - 60, -1, A.h, A.w / 2 + 60, 0, A.h + 60, hex('#9e9e9e'), { skip: 'b' });
    GL3D.box(out, A.w / 2 - 50, 0, A.h - 70, A.w / 2 + 50, 0.4, A.h - 20, hex('#8d4a3a'), { skip: 'b' });
    for (const b of A.solids) {
      if (b.wall) {
        // The front wall (the one the camera looks over) is cut away low.
        const front = b.y1 >= A.h - 15;
        GL3D.box(out, b.x1, 0, b.y1, b.x2, front ? 12 : WALL_H, b.y2, wallCol, { skip: 'b' });
        GL3D.box(out, b.x1 - 0.3, 0, b.y1 - 0.3, b.x2 + 0.3, 4, b.y2 + 0.3, trim, { skip: 'bt' });
        continue;
      }
      const f = FURN[b.label] || { h: 14 }, col = hex(b.color), x0 = b.x1, z0 = b.y1, x1 = b.x2, z1 = b.y2;
      if (b.label === 'Sofa') {
        GL3D.box(out, x0, 0, z0, x1, f.h, z1, col);
        const back = (z1 - z0) * 0.3;
        GL3D.box(out, x0, f.h, z0, x1, f.top, z0 + back, mulCol(col, 0.85));
        GL3D.box(out, x0, f.h, z0, x0 + 8, f.h + 5, z1, mulCol(col, 0.85));
        GL3D.box(out, x1 - 8, f.h, z0, x1, f.h + 5, z1, mulCol(col, 0.85));
      } else if (b.label === 'Bed') {
        GL3D.box(out, x0, 0, z0, x1, f.h, z1, hex('#6d4c41'));
        GL3D.box(out, x0 + 3, f.h, z0 + 3, x1 - 3, f.h + 4, z1 - 3, col);
        GL3D.box(out, x0 + 8, f.h + 4, z0 + 6, x0 + (x1 - x0) * 0.45, f.h + 8, z0 + 26, hex('#eceff1'));
        GL3D.box(out, x0 + (x1 - x0) * 0.55, f.h + 4, z0 + 6, x1 - 8, f.h + 8, z0 + 26, hex('#eceff1'));
        GL3D.box(out, x0, 0, z0 - 3, x1, f.h + 16, z0, hex('#5d4037'));
      } else if (b.label === 'Table' || b.label === 'Dining table' || b.label === 'Desk') {
        GL3D.box(out, x0, f.h - 2, z0, x1, f.h, z1, col);
        for (const [lx, lz] of [[x0 + 3, z0 + 3], [x1 - 6, z0 + 3], [x0 + 3, z1 - 6], [x1 - 6, z1 - 6]]) GL3D.box(out, lx, 0, lz, lx + 3, f.h - 2, lz + 3, mulCol(col, 0.7));
        if (b.label === 'Dining table') for (let x = x0 + 18; x < x1 - 10; x += 34) for (const zz of [z0 - 12, z1 + 4]) GL3D.box(out, x, 0, zz, x + 10, 8, zz + 8, mulCol(col, 0.8));
      } else if (b.label === 'Kitchen' || b.label === 'Counter') {
        GL3D.box(out, x0, 0, z0, x1, f.h, z1, col);
        GL3D.box(out, x0 - 1, f.h, z0 - 1, x1 + 1, f.h + 2, z1 + 1, hex(b.label === 'Counter' ? '#8d6e63' : '#eceff1'));
        if (b.label === 'Kitchen') for (let x = x0 + 30; x < x1 - 30; x += 90) GL3D.box(out, x, f.h + 2, z0 + 8, x + 26, f.h + 3, z1 - 8, hex('#37474f'));
      } else if (b.label === 'Shelf') {
        GL3D.box(out, x0, 0, z0, x1, f.h, z1, col);
        const r = Gfx.rng(Math.round(x0 * 3 + z0));
        for (let z = z0 + 4; z < z1 - 8; z += 12) for (const y of [8, 18, 28]) {
          const pc = ['#ef5350', '#42a5f5', '#ffca28', '#66bb6a', '#ab47bc', '#ff7043'][Math.floor(r() * 6)];
          const side = x0 < A.w / 2 ? x1 : x0 - 3;
          GL3D.box(out, side, y, z, side + 3, y + 6, z + 8, hex(pc));
        }
      } else if (b.label === 'Fridges') {
        GL3D.box(out, x0, 0, z0, x1, f.h, z1, hex('#eceff1'));
        for (let x = x0 + 4; x < x1 - 4; x += 30) GL3D.box(out, x, 4, z1, x + 26, f.h - 4, z1 + 0.6, col, { glow: !night });
      } else if (b.label === 'Wardrobe') {
        GL3D.box(out, x0, 0, z0, x1, f.h, z1, col);
        GL3D.box(out, (x0 + x1) / 2 - 0.4, 6, z1, (x0 + x1) / 2 + 0.4, f.h - 6, z1 + 0.4, mulCol(col, 0.5));
      } else GL3D.box(out, x0, 0, z0, x1, f.h, z1, col);
    }
    // Windows in the outer walls, a lamp, and some pictures.
    const glass = hex(night ? '#1a237e' : '#b3e5fc');
    for (let x = 90; x < A.w - 90; x += 170) if (Math.abs(x - A.w / 2) > 70) GL3D.box(out, x, 18, 13.5, x + 60, 38, 14.5, glass, { glow: !night, skip: 'n' });
    for (let z = 90; z < A.h - 90; z += 160) { GL3D.box(out, 13.5, 18, z, 14.5, 38, z + 50, glass, { glow: !night, skip: 'w' }); GL3D.box(out, A.w - 14.5, 18, z, A.w - 13.5, 38, z + 50, glass, { glow: !night, skip: 'e' }); }
    return G3.mesh(out);
  }

  function renderArea3d(dt) {
    if (area.kind === 'metro') return renderMetro3d(dt);
    const A = area, gl = G3.gl;
    if (!A.mesh) A.mesh = areaMesh(A);
    if (!cam3i.ready) { cam3i.a = A.a; cam3i.ready = true; }
    cam3i.a += angDiff(A.a, cam3i.a) * (1 - Math.exp(-5 * dt));
    const ca = cam3i.a, back = 80, hgt = 92;
    const ex = clamp(A.px - Math.cos(ca) * back, 18, A.w - 18), ez = clamp(A.py - Math.sin(ca) * back, 18, A.h + 40), ey = hgt;
    const lx = A.px + Math.cos(ca) * 40, lz = A.py + Math.sin(ca) * 40, ly = 6;
    const yaw = Math.atan2(lx - ex, -(lz - ez)), pitch = Math.atan2(ly - ey, Math.hypot(lx - ex, lz - ez));
    const night = !!A.owner;
    G3.begin(1.15, 2, 1600, [0.07, 0.08, 0.1], 1e5, 2e5, night ? 0.42 : 1);
    G3.camera(ex, ey, ez, yaw, pitch);
    M4.mul(PV, G3.proj, G3.view);
    Object.assign(view3, { ex, ez, ca, f: 1 / Math.tan(1.15 / 2) });
    G3.bindTexture(null);
    G3.draw(A.mesh);
    // Loot, bobbing a little, and the people.
    const dyn = [];
    for (const l of A.loot) {
      const col = hex(LOOT_COL[l.id] || '#ffffff'), y = 2 + Math.sin(time * 3 + l.x) * 1.5, big = LOOT[l.id].slots >= 2 || l.id === 'safe' || l.id === 'register';
      const sx = big ? 9 : 5, sy = big ? 12 : 5;
      GL3D.box(dyn, l.x - sx, y + (l.id === 'register' ? 18 : 0), l.y - sx * 0.6, l.x + sx, y + sy + (l.id === 'register' ? 18 : 0), l.y + sx * 0.6, col, { glow: true });
    }
    if (A.keypad && !A.keypad.done) {
      const kx = A.keypad.x, kz = A.keypad.y;
      GL3D.box(dyn, kx - 1.5, 0, kz - 1.5, kx + 1.5, 16, kz + 1.5, [0.22, 0.25, 0.28]);
      GL3D.box(dyn, kx - 5, 16, kz - 1.2, kx + 5, 25, kz + 1.2, [0.15, 0.17, 0.2]);
      GL3D.box(dyn, kx - 4, 17, kz - 1.4, kx + 4, 24, kz - 1.2, A.keypad.left < 3 && Math.floor(time * 6) % 2 ? [1, 0.1, 0.2] : [0.3, 1, 0.5], { glow: true });
    }
    if (A.owner && !A.owner.awake) {
      const bed = A.solids.find(b => b.label === 'Bed');
      GL3D.box(dyn, bed.x1 + 14, 14, bed.y1 + 30, bed.x2 - 14, 20 + Math.sin(time * 1.5) * 0.6, bed.y2 - 10, hex('#9fa8da'));
      GL3D.box(dyn, (bed.x1 + bed.x2) / 2 - 5, 14, bed.y1 + 10, (bed.x1 + bed.x2) / 2 + 5, 22, bed.y1 + 22, hex('#ffe0bd'));
    }
    G3.draw(city3d.dyn.areaDyn = G3.mesh(dyn, city3d.dyn.areaDyn));
    if (A.owner && A.owner.awake) drawPerson3d(A.owner.x, A.owner.y + 60, Math.atan2(A.py - A.owner.y - 60, A.px - A.owner.x), '#ffccbc', '#ffe0bd', 0, false, 0);
    if (A.clerk) drawPerson3d(A.clerk.x, A.clerk.y, Math.PI / 2, '#4db6ac', '#ffe0bd', 0, false, 0);
    drawPerson3d(A.px, A.py, A.a, '#7c4dff', '#ffe0bd', A.walk, false, 0);
    // Glow rings under the loot, and your torch at night.
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const rings = [];
    for (const l of A.loot) flatRing(rings, l.x, l.y, 0.6, 14, 18 + Math.sin(time * 5) * 1.5, hex(LOOT[l.id].story ? '#ffd54f' : '#ffffff'));
    if (A.grab && A.grabT > 0) {
      const need = A.grab === A.keypad ? 2.2 : LOOT[A.grab.id].grab, n = Math.max(1, Math.round(28 * Math.min(1, A.grabT / need)));
      const gx = A.grab.x, gz = A.grab === A.keypad ? A.grab.y : A.grab.y;
      for (let i = 0; i < n; i++) {
        const a0 = -Math.PI / 2 + i / 28 * TAU, a1 = a0 + TAU / 28;
        poly(rings, [[gx + Math.cos(a0) * 22, 0.8, gz + Math.sin(a0) * 22], [gx + Math.cos(a1) * 22, 0.8, gz + Math.sin(a1) * 22], [gx + Math.cos(a1) * 27, 0.8, gz + Math.sin(a1) * 27], [gx + Math.cos(a0) * 27, 0.8, gz + Math.sin(a0) * 27]], hex('#ffd54f'), [0, 1, 0], true);
      }
    }
    G3.alpha(0.8);
    G3.draw(city3d.dyn.areaRings = G3.mesh(rings, city3d.dyn.areaRings));
    G3.alpha(1);
    if (night) {
      const pools = [];
      rect3(pools, A.px + Math.cos(A.a) * 50, A.py + Math.sin(A.a) * 50, 0.9, 85, 85, 0, [0.5, 0.45, 0.32], true);
      gl.blendFunc(gl.ONE, gl.ONE);
      G3.bindTexture(city3d.spotTex);
      G3.draw(city3d.dyn.areaPools = G3.mesh(pools, city3d.dyn.areaPools));
      G3.bindTexture(null);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  // Labels over the loot and the people, on the HUD layer.
  function drawAreaLabels3d() {
    if (area.kind === 'metro') return drawMetroLabels3d();
    const A = area;
    for (const l of A.loot) {
      const q = project(l.x, 22 + (l.id === 'register' ? 18 : 0) + Math.sin(time * 4 + l.x) * 2, l.y);
      if (q) Gfx.text(ctx, LOOT[l.id].icon, q.x, q.y, { size: clamp(24 * 120 / q.w, 14, 30), stroke: null });
    }
    if (A.keypad && !A.keypad.done) { const q = project(A.keypad.x, 34, A.keypad.y); if (q) Gfx.text(ctx, '🔢', q.x, q.y, { size: 16, stroke: null }); }
    if (A.owner) {
      const q = A.owner.awake ? project(A.owner.x, 30, A.owner.y + 60) : project(A.owner.x + 14, 34 + Math.sin(time * 2) * 3, A.owner.y);
      if (q) Gfx.text(ctx, A.owner.awake ? '📞 !' : 'z Z', q.x, q.y, { size: 16, color: A.owner.awake ? '#ff5252' : '#fff' });
    }
    if (A.clerk && A.called) { const q = project(A.clerk.x, 30, A.clerk.y); if (q) Gfx.text(ctx, '😱', q.x, q.y, { size: 18, stroke: null }); }
    for (let i = floatsIn.length - 1; i >= 0; i--) {
      const f = floatsIn[i];
      f.t -= 1 / 60;
      if (f.t <= 0) { floatsIn.splice(i, 1); continue; }
      const q = project(f.x, 30 + (1.2 - f.t) * 24, f.y);
      if (q) Gfx.text(ctx, f.text, q.x, q.y, { size: 15, color: '#9be37a' });
    }
  }

  function drawGunInHand(x, y, a) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = '#212121';
    ctx.fillRect(4, 3, s.gun === 'pistol' ? 9 : 14, 3);
    ctx.restore();
  }

  // ---------- Guns ----------
  // Guns only stop vehicles: a shot car smokes and breaks down, the police chopper pulls back for
  // repairs, and people dive for cover rather than get hit. On foot, Space (or a click) fires the
  // way you face; from a car, X (or a click) fires at the nearest police car, chopper or armored
  // truck around you. A cruiser taken out of a chase takes a while to replace, so shooting your
  // way out thins the chase, and grounding the chopper is often what gets you away at 4+ stars.

  const GUNS = {
    pistol: { name: 'Pistol', price: 1500, ammo: 30, ammoPrice: 80, dmg: 30, rate: 0.28, range: 460, spread: 0.03, pellets: 1, tone: 900 },
    smg: { name: 'SMG', price: 6000, ammo: 120, ammoPrice: 160, dmg: 14, rate: 0.08, range: 400, spread: 0.07, pellets: 1, tone: 1200 },
    shotgun: { name: 'Shotgun', price: 9000, ammo: 20, ammoPrice: 180, dmg: 16, rate: 0.8, range: 280, spread: 0.2, pellets: 6, tone: 300 },
    rifle: { name: 'Marksman Rifle', price: 16000, ammo: 15, ammoPrice: 250, dmg: 95, rate: 0.75, range: 720, spread: 0.008, pellets: 1, tone: 600 },
    emp: { name: 'EMP Launcher', price: 32000, ammo: 3, ammoPrice: 1500, emp: 380, rate: 1.5, range: 380, tone: 140 },
    // The expansion's three don't count toward 100%.
    magnum: { name: 'Magnum', price: 4500, ammo: 18, ammoPrice: 150, dmg: 70, rate: 0.5, range: 500, spread: 0.015, pellets: 1, tone: 450, extra: true },
    minigun: { name: 'Minigun', price: 28000, ammo: 300, ammoPrice: 600, dmg: 12, rate: 0.04, range: 430, spread: 0.1, pellets: 1, tone: 1500, extra: true },
    rocket: { name: 'Boom Tube', price: 55000, ammo: 4, ammoPrice: 2000, dmg: 160, blast: 150, rate: 1.2, range: 620, spread: 0.01, pellets: 1, tone: 90, extra: true },
    zap: { name: 'Zap Pistol', price: 7000, ammo: 24, ammoPrice: 120, dmg: 6, rate: 0.35, range: 330, spread: 0.02, pellets: 1, tone: 1800, stun: 2.2, extra: true },
    flamer: { name: 'Flamethrower', price: 18000, ammo: 200, ammoPrice: 300, dmg: 5, rate: 0.05, range: 150, spread: 0.3, pellets: 3, tone: 220, burn: 3, extra: true },
    lobber: { name: 'Frag Lobber', price: 24000, ammo: 6, ammoPrice: 700, dmg: 90, blast: 110, rate: 0.9, range: 420, spread: 0.02, pellets: 1, tone: 130, extra: true },
    rail: { name: 'Rail Gun', price: 42000, ammo: 8, ammoPrice: 900, dmg: 140, rate: 1.1, range: 900, spread: 0.002, pellets: 1, tone: 2400, pierce: true, extra: true },
  };
  // Workshop levels: each adds 25% damage (or EMP radius) and 10% fire rate.
  const MOD_COSTS = [3000, 9000, 20000];
  const modOf = id => (s.mods && s.mods[id]) || 0;
  const tuned = id => { const G = GUNS[id], k = modOf(id); return { ...G, dmg: G.dmg * (1 + k * 0.25), emp: G.emp && G.emp * (1 + k * 0.25), rate: G.rate * (1 - k * 0.1) }; };
  function upgradeGun(id) {
    const cost = MOD_COSTS[modOf(id)];
    if (!cost || (s.guns || {})[id] === undefined || s.cash < cost) return false;
    s.cash -= cost;
    s.mods[id] = modOf(id) + 1;
    sfx.good();
    persist();
    return true;
  }
  const GUN_INFO = {
    pistol: 'Cheap and steady.',
    smg: 'Sprays fast: shreds a cruiser up close.',
    shotgun: 'Six pellets: huge damage close in.',
    rifle: 'Long range and hits hard: the one for the chopper.',
    emp: 'A pulse that kills every police engine near you and grounds a chopper overhead.',
    magnum: 'Slow, heavy and accurate.',
    minigun: 'A wall of fire. Eats ammo.',
    rocket: 'The blast takes out every vehicle near where it lands.',
    zap: 'Stuns gang members for a couple of seconds and staggers a boss, so your fists land.',
    flamer: 'Short and nasty: sets gang members alight and chews through cars up close.',
    lobber: 'A frag with a wide blast: great against a crowd of gang members.',
    rail: 'Goes straight through everything in a line: the answer to a gang in a row.',
  };
  let gunT = 0, clickFire = false, empRing = null, driveByTip = false;
  const tracers = [];
  const firing = () => (botIn ? !!botIn.fire : (held('Space') && !player.car) || held('KeyX') || clickFire);
  function switchGun() {
    const owned = Object.keys(GUNS).filter(id => (s.guns || {})[id] !== undefined);
    if (!owned.length) return say('No guns yet', 'Bullseye Guns sells them', 1.6, '#90a4ae');
    const order = [null, ...owned], i = order.indexOf(s.gun || null);
    s.gun = order[(i + 1) % order.length];
    say(s.gun ? GUNS[s.gun].name : 'Holstered', s.gun ? `${s.guns[s.gun]} ${GUNS[s.gun].emp ? 'charges' : 'rounds'} · ${player.car ? 'X or click to fire from the car' : 'Space or click to fire'}` : '', 1.4, '#cfd8dc');
  }
  // Firing while you're wanted gives your position away to any cop close enough to hear it.
  function gunNoise(hitCop) {
    if (!stars) return;
    if (hitCop || cars.some(c => c.role === 'cop' && !c.broken && Math.hypot(c.x - player.x, c.y - player.y) < 650)) { evadeT = 0; lastSeen = { x: player.x, y: player.y }; }
  }
  function updateGun(dt) {
    gunT = Math.max(0, gunT - dt);
    aim3.hit = Math.max(0, aim3.hit - dt);
    for (let i = tracers.length - 1; i >= 0; i--) { tracers[i].t -= dt; if (tracers[i].t <= 0) tracers.splice(i, 1); }
    if (empRing) { empRing.t += dt; if (empRing.t > 0.6) empRing = null; }
    if (!s.gun || !firing() || gunT > 0) return;
    const G = tuned(s.gun);
    if (!(s.guns[s.gun] > 0)) { gunT = 0.4; Arcade.tone({ freq: 200, dur: 0.04, type: 'square', vol: 0.03 }); return say('Out of ammo', 'Bullseye Guns sells more', 1.4, '#ff8a80'); }
    gunT = G.rate;
    s.guns[s.gun]--;
    if (G.emp) return firePulse(G);
    const pc = player.car, from = pc || player, face = pc ? pc.a : player.a, mouse = aimLocked();
    if (pc && !driveByTip) { driveByTip = true; say('Drive-by', mouse ? 'Swing the view with the mouse and fire where the crosshair is' : 'Shots lock onto police cars, the chopper and armored trucks', 1.8, '#cfd8dc'); }
    // Aim help: the best target roughly where you're facing on foot, or anywhere round the car.
    // Police first, then the chopper, then armored trucks; from a car, only those.
    const cone = pc ? Math.PI : 0.6;
    let best = null, bs = Infinity;
    const consider = (x, y, pri, t, extra = 0) => {
      const dx = x - from.x, dy = y - from.y, d = Math.hypot(dx, dy);
      // The chopper's overhead, so on foot you can hit it from most directions.
      if (d > G.range + extra || Math.abs(angDiff(Math.atan2(dy, dx), face)) > (t.heli ? Math.max(cone, 1.6) : cone)) return;
      if (!t.heli && !clearLine(from.x, from.y, x, y)) return;
      if (d - pri < bs) { bs = d - pri; best = t; }
    };
    if (mouse) best = crossTarget(G, from, pc);
    else {
      for (const c of cars) {
        if (c.broken || c === pc || c.role === 'wreck') continue;
        if (pc && c.role !== 'cop' && !c.armored && !c.ghost) continue;
        consider(c.x, c.y, c.role === 'cop' || c.ghost ? 250 : c.armored ? 200 : 0, { car: c });
      }
      if (heli) consider(heli.x, heli.y, 320, { heli }, 160);
      for (const o of mobs) if (!o.ko && (o.awake || o.boss)) consider(o.x, o.y, o.boss ? 270 : 180, { car: o });
      for (const g of ghostHelis()) consider(g.x, g.y, 300, { heli: g }, 160);
    }
    const tgt = best && (best.heli || best.car);
    const aim = tgt ? Math.atan2(tgt.y - from.y, tgt.x - from.x) : mouse ? view3.ca : face;
    if (mouse) aim3.kick += ({ pistol: 0.025, smg: 0.01, shotgun: 0.06, rifle: 0.05 })[s.gun] || 0.02;
    const start = pc ? pc.T.len * 0.55 : 10;
    let hitCop = false;
    if (best && best.heli) {
      // Shooting up at the chopper: the rifle almost always connects, the rest often miss.
      const H = best.heli, hits = Math.random() < (s.gun === 'rifle' ? 0.95 : 0.6);
      tracers.push({ x1: from.x + Math.cos(aim) * start, y1: from.y + Math.sin(aim) * start, x2: H.x, y2: H.y, t: 0.07, up: true });
      queueFx(3, from.x + Math.cos(aim) * start, from.y + Math.sin(aim) * start, H.x, H.y);
      if (hits) {
        const dmg = G.dmg * G.pellets * (s.gun === 'shotgun' ? 0.5 : 1);
        H.flash = 0.08;
        aim3.hit = 0.2;
        if (H !== heli) H.pend = (H.pend || 0) + dmg;      // someone else's chopper: tell them
        else { heli.hp -= dmg; if (heli.hp <= 0) heliDown(); }
      }
      hitCop = true;
    } else {
      for (let p = 0; p < G.pellets; p++) {
        const a = aim + (Math.random() * 2 - 1) * G.spread, ca = Math.cos(a), sa = Math.sin(a);
        let x = from.x, y = from.y, hit = null, mob = null;
        for (let d = start; d <= G.range; d += 10) {
          x = from.x + ca * d; y = from.y + sa * d;
          if (inBuilding(x, y)) break;
          hit = cars.find(c => c !== pc && !c.broken && Math.hypot(c.x - x, c.y - y) < c.T.len * 0.42);
          if (hit || (!G.pierce && (mob = mobAt(x, y)))) break;
        }
        if (mob) { hurtMob(mob, G.dmg, 'gun'); if (G.stun) stunMob(mob, G.stun); if (G.burn && !mob.ko) mob.burn = G.burn; }
        if (G.pierce) for (const o of mobs) if (!o.ko && segDist(o.x, o.y, from.x, from.y, x, y) < (o.boss ? 16 : 11)) hurtMob(o, G.dmg, 'gun');
        if (G.blast) for (const o of mobs) if (o !== mob && Math.hypot(o.x - x, o.y - y) < G.blast) hurtMob(o, G.dmg * 0.7, 'gun');
        tracers.push({ x1: from.x + ca * start, y1: from.y + sa * start, x2: x, y2: y, t: G.pierce ? 0.2 : 0.07, h2: mouse ? (hit ? groundAt(x, y) + (hit.z || 0) + 8 : mob ? groundAt(x, y) + 8 : aimHeight(from, x, y)) : undefined, c: G.burn ? 'rgba(255,130,40,0.9)' : G.stun ? 'rgba(128,216,255,0.95)' : G.pierce ? 'rgba(255,255,255,0.95)' : null });
        queueFx(0, from.x + ca * start, from.y + sa * start, x, y);
        if (G.blast) {
          // Bystanders have already dived clear.
          boom(x, y, G.blast);
          for (const c of cars) {
            if (c === pc || c === hit || c.broken || Math.hypot(c.x - x, c.y - y) > G.blast) continue;
            const cop = c.role === 'cop';
            damage(c, G.dmg * 0.7);
            if (cop) { hitCop = true; if (c.broken) s.copsDown = (s.copsDown || 0) + 1; }
          }
        }
        if (!hit) continue;
        const wasCop = hit.role === 'cop' || !!hit.ghost;
        damage(hit, G.dmg);
        aim3.hit = 0.2;
        hit.flash = 0.1;
        for (let k = 0; k < 4; k++) fx.emit({ x, y, vx: Gfx.rand(-120, 120), vy: Gfx.rand(-120, 120), drag: 3, life: 0.25, size: 2, color: '#ffe082', shape: 'spark' });
        if (wasCop) {
          hitCop = true;
          if (hit.broken) { s.copsDown = (s.copsDown || 0) + 1; pops.add('Cruiser disabled!', hit.x, hit.y - 30, { color: '#80deea', size: 16 }); }
        } else if (hit.armored && hit.ai) {
          hit.ai.speed = 300;
          if (stars < 2) addStars(2, 'Armored truck under fire!');
        } else if (hit.role === 'traffic' && hit.ai) { hit.ai.speed = 280; hit.honk = 0.4; }
      }
    }
    Arcade.tone({ freq: G.tone, to: G.tone / 4, dur: 0.07, type: 'square', vol: 0.04 });
    shake.add(s.gun === 'shotgun' || s.gun === 'rifle' || s.gun === 'rail' || s.gun === 'lobber' ? 0.18 : 0.06);
    // People scatter.
    for (const p of peds) if (Math.hypot(p.x - player.x, p.y - player.y) < 340) { p.flee = 4; if (Math.random() < 0.05) pops.add(Arcade.pick(['Run!', 'Aaah!', 'Get down!']), p.x, p.y - 20, { color: '#fff', size: 14, life: 0.8 }); }
    if (hitCop && stars < 2) addStars(2, 'Shot at the police!');
    else if (stars < 1 && (copSees(800) || Math.random() < 0.06)) bumpStars('Shots fired!');
    gunNoise(hitCop);
  }
  // The EMP: every police engine in range dies, traffic stalls for a moment, and a chopper
  // overhead loses its electrics and limps home.
  function firePulse(G) {
    const from = player.car || player;
    empRing = { x: from.x, y: from.y, t: 0, r: G.emp };
    let n = 0;
    for (const c of cars) {
      if (c === player.car || c.broken) continue;
      const d = Math.hypot(c.x - from.x, c.y - from.y);
      if (d > G.emp) continue;
      if (c.ghost) { damage(c, 9999); n++; }
      else if (c.role === 'cop') { damage(c, 9999); s.copsDown = (s.copsDown || 0) + 1; n++; }
      else if (c.armored) damage(c, 9999);
      else if (c.ai) { c.ai.wait = 2.5; c.vx *= 0.3; c.vy *= 0.3; }
    }
    if (heli && Math.hypot(heli.x - from.x, heli.y - from.y) < G.emp + 220) heliDown();
    for (const g of ghostHelis()) if (Math.hypot(g.x - from.x, g.y - from.y) < G.emp + 220) g.pend = (g.pend || 0) + 9999;
    queueFx(2, from.x, from.y, G.emp);
    pops.add(n ? `EMP! ${n} cruiser${n > 1 ? 's' : ''} down` : 'EMP!', from.x, from.y - 50, { color: '#80d8ff', size: 20, life: 1.4 });
    Arcade.tone({ freq: 140, to: 1200, dur: 0.5, type: 'sawtooth', vol: 0.05 });
    shake.add(0.35);
    if (n && stars < 2) addStars(2, 'EMP on the police!');
    else if (!stars && copSees(800)) bumpStars('Shots fired!');
  }
  function drawTracers2d() {
    ctx.lineWidth = 2;
    for (const t of tracers) { ctx.strokeStyle = t.c || 'rgba(255,236,160,0.9)'; ctx.beginPath(); ctx.moveTo(t.x1, t.y1); ctx.lineTo(t.x2, t.y2); ctx.stroke(); }
    drawBossFx2d();
    if (empRing) {
      ctx.strokeStyle = `rgba(128,216,255,${1 - empRing.t / 0.6})`; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(empRing.x, empRing.y, empRing.r * Math.min(1, empRing.t / 0.25), 0, TAU); ctx.stroke();
    }
  }
  // Mouse aim: what's under the crosshair (the screen centre), with a little give that grows with
  // the gun's spread and shrinks when zoomed. A car counts if the crosshair is on its body.
  function crossTarget(G, from, pc) {
    const cx = W / 2, cy = H / 2, scale = view3.f * H / 2;
    const tol = ((pc ? 46 : 22) + (G.spread || 0.05) * scale * 0.6) * (1 - aim3.zoom * 0.35);
    let best = null, bs = Infinity;
    const test = (x, y, h, t, size, extra = 0) => {
      if (Math.hypot(x - from.x, y - from.y) > G.range + extra) return;
      const q = project(x, h, y);
      if (!q) return;
      const r = tol + size * scale / q.w, k = Math.hypot(q.x - cx, q.y - cy) / r;
      if (k > 1 || k >= bs) return;
      if (!t.heli && !clearLine(from.x, from.y, x, y)) return;
      bs = k; best = t;
    };
    for (const c of cars) {
      if (c.broken || c === pc || c.role === 'wreck') continue;
      test(c.x, c.y, groundAt(c.x, c.y) + (c.z || 0) + 8, { car: c }, c.T.len * 0.45);
    }
    for (const o of mobs) if (!o.ko) test(o.x, o.y, groundAt(o.x, o.y) + 8, { car: o }, o.boss ? 15 : 10);
    if (heli) test(heli.x, heli.y, 240, { heli }, 40, 160);
    for (const g of ghostHelis()) test(g.x, g.y, 240, { heli: g }, 40, 160);
    return best;
  }
  // How high the crosshair's line of sight is at (x, y), so a missed shot's tracer follows it.
  function aimHeight(from, x, y) {
    const base = groundAt(from.x, from.y) + (player.car ? player.car.z || 0 : 0);
    const p = player.car ? aim3.cp : aim3.pitch;
    return clamp(base + 19 + Math.tan(p) * Math.hypot(x - from.x, y - from.y), groundAt(x, y) + 1, 400);
  }
  function drawCrosshair() {
    if (!aimLocked()) {
      // A mouse player with a gun out who hasn't clicked in yet: tell them how.
      if (s.gun && !area && !matchMedia('(pointer: coarse)').matches) Gfx.text(ctx, '🖱️ Click the view to aim with the mouse', W / 2, H - 50, { size: 13, color: '#cfd8dc', width: 3 });
      return;
    }
    const cx = W / 2, cy = H / 2, G = s.gun && GUNS[s.gun];
    const on = G && !G.emp && crossTarget(G, player.car || player, player.car);
    const col = on ? '#ff5252' : 'rgba(255,255,255,0.92)';
    ctx.save();
    ctx.lineCap = 'round';
    if (!G) {
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, TAU); ctx.fill();
    } else if (G.emp) {
      ctx.strokeStyle = '#80d8ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, 16, 0, TAU); ctx.stroke();
    } else {
      // Four ticks that open up with the gun's spread and the recoil, closing in when zoomed.
      const gap = (5 + G.spread * 120 + aim3.kick * 160 + (gunT > 0 ? 3 : 0)) * (1 - aim3.zoom * 0.4) + (player.car ? 6 : 0);
      ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 4;
      const ticks = () => {
        ctx.beginPath();
        ctx.moveTo(cx - gap - 8, cy); ctx.lineTo(cx - gap, cy); ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + 8, cy);
        ctx.moveTo(cx, cy - gap - 8); ctx.lineTo(cx, cy - gap); ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + 8);
        ctx.stroke();
      };
      ticks();
      ctx.strokeStyle = col; ctx.lineWidth = 2; ticks();
      ctx.fillStyle = col; ctx.fillRect(cx - 1, cy - 1, 2, 2);
      const n = s.guns[s.gun] || 0;
      Gfx.text(ctx, `${n}`, cx + gap + 26, cy + 14, { size: 12, color: n ? '#fff' : '#ff8a80', width: 3 });
    }
    if (aim3.hit > 0) {
      // Hit marker.
      ctx.globalAlpha = aim3.hit / 0.2; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { ctx.moveTo(cx + sx * 7, cy + sy * 7); ctx.lineTo(cx + sx * 14, cy + sy * 14); }
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawTracers3d() {
    drawGangBars3d();
    drawBossFx3d();
    ctx.lineWidth = 2;
    for (const t of tracers) {
      const a = project(t.x1, groundAt(t.x1, t.y1) + 12, t.y1), b = project(t.x2, t.up ? 240 : t.h2 ?? groundAt(t.x2, t.y2) + 10, t.y2);
      if (!a || !b) continue;
      ctx.strokeStyle = t.c || 'rgba(255,236,160,0.9)';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    if (empRing) {
      ctx.strokeStyle = `rgba(128,216,255,${1 - empRing.t / 0.6})`; ctx.lineWidth = 4;
      const r = empRing.r * Math.min(1, empRing.t / 0.25);
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const q = project(empRing.x + Math.cos(i / 32 * TAU) * r, CURB + 4, empRing.y + Math.sin(i / 32 * TAU) * r);
        if (!q) continue;
        if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
      }
      ctx.stroke();
    }
  }

  // ---------- Armored trucks ----------
  // Every few minutes of calm, a cash truck drives the streets. It's tough; shoot it to a stop and
  // it spills cash bags, and its alarm brings three stars.

  let armored = null, armoredT = 45;
  const drops = [];
  function updateArmored(dt) {
    const here = player.car || player;
    for (let i = drops.length - 1; i >= 0; i--) {
      const b = drops[i];
      b.t -= dt;
      if (Math.hypot(b.x - here.x, b.y - here.y) < 32) {
        earn(b.v, b.x, b.y - 30, '💰', 'truck');
        sfx.pickup();
        drops.splice(i, 1);
        if (!drops.length) { s.trucks = (s.trucks || 0) + 1; Arcade.flag('getaway-armored'); persist(); }
      } else if (b.t <= 0) drops.splice(i, 1);
    }
    if (armored) {
      const gone = !cars.includes(armored);
      if (gone || (!armored.broken && Math.hypot(armored.x - player.x, armored.y - player.y) > 3000)) { armored.keep = false; armored = null; armoredT = 60; }
      else if (armored.broken && !drops.length) { armored.keep = false; armored = null; armoredT = Arcade.rand(100, 160); }
      return;
    }
    if (stars || area || ON_MOON) return;
    armoredT -= dt;
    if (armoredT > 0) return;
    const car = spawnTraffic('armored');
    if (!car) return;
    car.keep = true;
    car.armored = true;
    car.ai.speed = 160;
    armored = car;
    say('💰 Armored truck nearby', s.gun ? 'Shoot it to a stop and grab the cash' : 'With a gun from 🔫 Bullseye, you could stop it and take the cash', 3, '#ffd54f');
  }
  function armoredDown(car) {
    for (let k = 0; k < 4; k++) drops.push({ x: car.x + Gfx.rand(-34, 34), y: car.y + Gfx.rand(-34, 34), v: Math.round(Arcade.rand(550, 900)), t: 70 });
    addStars(Math.max(stars, 3), 'Armored truck alarm!');
    reportCrime('truck');
    spawnCop(); spawnCop();
    say('The truck is down!', 'Grab the cash bags before the police get here', 2.6, '#ffd54f');
  }
  function drawDrops2d() {
    for (const b of drops) {
      const bob = Math.sin(time * 5 + b.x) * 2;
      Gfx.shadow(ctx, b.x, b.y + 6, 9, 4, 0.3);
      Gfx.text(ctx, '💰', b.x, b.y - 4 + bob, { size: 20, stroke: null });
    }
  }

  // ---------- Shops and the subway ----------

  function buyGun(id) {
    const G = GUNS[id];
    s.guns = s.guns || {};
    if (s.guns[id] !== undefined) { if (s.cash < G.ammoPrice) return false; s.cash -= G.ammoPrice; s.guns[id] += G.ammo; }
    else { if (s.cash < G.price) return false; s.cash -= G.price; s.guns[id] = G.ammo; s.gun = id; Arcade.flag('getaway-armed'); }
    sfx.good();
    persist();
    return true;
  }
  function gunPanel() {
    const mods = Object.keys(GUNS).filter(id => (s.guns || {})[id] !== undefined).map(id => `<div class="gc-row"><span class="gc-ico">🔧</span><span class="gc-info"><b>${GUNS[id].name}</b> <em>Lv ${modOf(id)}/3</em><small>+25% power and +10% fire rate a level</small></span>
      <button class="btn gc-buy" type="button" data-mod="${id}" ${!MOD_COSTS[modOf(id)] || s.cash < MOD_COSTS[modOf(id)] ? 'disabled' : ''}>${MOD_COSTS[modOf(id)] ? money(MOD_COSTS[modOf(id)]) : 'Max'}</button></div>`).join('');
    const rows = Object.entries(GUNS).map(([id, G]) => {
      const own = (s.guns || {})[id] !== undefined, unit = G.emp ? 'charges' : 'rounds';
      return `<div class="gc-row"><span class="gc-ico">${G.emp ? '⚡' : '🔫'}</span><span class="gc-info"><b>${G.name}</b><small>${own ? `${s.guns[id]} ${unit} · ` : G.emp ? `Radius ${G.emp} · ` : `Damage ${G.dmg}${G.pellets > 1 ? ' × ' + G.pellets : ''} · range ${G.range} · `}${GUN_INFO[id]}</small></span>
        <button class="btn gc-buy" type="button" data-gun="${id}" ${own ? (s.cash < G.ammoPrice ? 'disabled' : '') : s.cash < G.price ? 'disabled' : ''}>${own ? `+${G.ammo} ${money(G.ammoPrice)}` : money(G.price)}</button></div>`;
    }).join('');
    ui.show({
      title: '🔫 Bullseye Guns',
      html: `<p class="gc-cash">${money(s.cash)}</p><div class="gc-list">${rows}${mods}</div><p style="font-size:12px;color:var(--muted)"><b>Q</b> draws or switches guns. On foot, <b>Space</b> or a click fires; in a car, <b>X</b> or a click fires at the nearest police car, chopper or armored truck. In 3D, click the view for <b>mouse aim</b>: shots go where the crosshair is, right-click zooms, Esc frees the mouse. Guns stop vehicles and knock out gang members; bystanders always dive clear.</p>`,
      button: 'Leave',
      onAction: () => ui.hide(),
      onRender: panel => {
        panel.querySelectorAll('[data-gun]').forEach(b => b.addEventListener('click', () => { if (buyGun(b.dataset.gun)) gunPanel(); }));
        panel.querySelectorAll('[data-mod]').forEach(b => b.addEventListener('click', () => { if (upgradeGun(b.dataset.mod)) gunPanel(); }));
      },
    });
  }

  function sellBag() {
    if (!(s.bag || []).length || stars) return false;
    const v = bagValue();
    s.bag = [];
    earn(v, player.x, player.y - 40, 'Sold', 'sold');
    persist();
    return true;
  }
  function pawnPanel() {
    const bag = s.bag || [];
    const counts = {};
    for (const id of bag) counts[id] = (counts[id] || 0) + 1;
    const rows = Object.entries(counts).map(([id, n]) => `<div class="gc-row"><span class="gc-ico">${LOOT[id].icon}</span><span class="gc-info"><b>${LOOT[id].name}${n > 1 ? ' × ' + n : ''}</b><small>${money(LOOT[id].value)} each</small></span></div>`).join('');
    ui.show({
      title: '💰 Lucky Pawn',
      html: `<p class="gc-cash">${money(s.cash)}</p>${bag.length ? `<div class="gc-list">${rows}</div>` : '<p>Your bag is empty. Rob a house (walk up to a front door in the suburbs) and bring me what you find.</p>'}${stars ? '<p style="color:#ff8a80">"Not with the cops on you. Lose them and come back."</p>' : ''}`,
      button: bag.length && !stars ? `Sell it all for ${money(bagValue())}` : 'Leave',
      onAction: () => { ui.hide(); sellBag(); },
    });
  }

  // The subway: a quick way across town, and a way out of a chase if nobody sees you go down.
  // The ticket window is on the street; the trains themselves run below (see "The subway: real
  // trains"). buyTicket takes you down to the platform; arriveMetro puts you up the stairs at the
  // other end once your train gets in.
  const METRO_FARE = 25;
  function buyTicket(from, to) {
    const fare = metroFare();
    if (area || metroBlock() || s.cash < fare || to === from || stations.indexOf(to) < 0) return false;
    s.cash -= fare;
    if (player.car) exitCar(true);
    carried = null;
    metroWait = null;
    enterPlatform(from, to, fare);
    return true;
  }
  function arriveMetro(to, wanted) {
    player.x = to.x; player.y = to.y + 46; player.vx = player.vy = 0; player.a = Math.PI / 2;
    cam.x = player.x - W / 2 / cam.z; cam.y = player.y - H / 2 / cam.z;
    cam3.ready = false;
    // A fresh street around you, and the police (if any) left behind.
    for (let i = cars.length - 1; i >= 0; i--) if (cars[i].role === 'traffic' || cars[i].role === 'cop' || cars[i].role === 'leaving') cars.splice(i, 1);
    peds.length = 0;
    officers.length = 0;
    spikes.length = 0;
    carried = null;
    inMarker = to;
    metroWait = null;
    // A train shakes two-thirds of the heat. Whatever's left, they radio ahead to that station.
    const left = Math.floor(wanted / 3);
    if (wanted && !left) clearStars('Slipped away on the subway');
    else if (wanted) { stars = left; evadeT = 0; unseenT = 0; heli = null; lastSeen = { x: to.x, y: to.y }; say('They radioed ahead', `${'★'.repeat(left)} left: they'll search round ${to.name}`, 2.4, '#ff8a80'); }
    else say(to.name, 'Up the stairs and out', 1.8, '#f48fb1');
    Arcade.tone({ freq: 660, to: 440, dur: 0.3, type: 'triangle', vol: 0.05 });
    persist();
  }
  function metroPanel(from) {
    const block = metroBlock(), fare = metroFare();
    const rows = stations.filter(m => m !== from).map(m => `<div class="gc-row"><span class="gc-ico">🚇</span><span class="gc-info"><b>${m.name}</b><small>${Math.round(dist(m, from) / 10)} m away</small></span>
      <button class="btn gc-buy" type="button" data-go="${stations.indexOf(m)}" ${block || s.cash < fare ? 'disabled' : ''}>${money(fare)}</button></div>`).join('');
    ui.show({
      title: `🚇 ${from.name}`,
      html: `<p>Buy a ticket and head down to the platform: the next train is due in a few seconds. Your car stays parked up here, and the stairs back up refund the fare if you change your mind.${stars && !block ? ` <b>Nobody saw you come in. A train shakes most of the heat${stars >= 3 ? `, but they'll radio ahead (${'★'.repeat(Math.floor(stars / 3))} left)` : ''}.</b>` : ''}</p><div class="gc-list">${rows}</div>${block ? `<p style="color:#ff8a80">${block}</p>` : ''}`,
      button: 'Leave',
      onAction: () => ui.hide(),
      onRender: panel => panel.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { if (buyTicket(from, stations[+b.dataset.go])) ui.hide(); })),
    });
  }

  // ---------- Story: Rise of the Getaway King ----------
  // Seven chapters told by Vinnie (who runs the diner and fences on the side), Mara (a hacker at the
  // docks) and Detective Kane (who wants you in a cell). Each chapter is a list of steps built from
  // the city's own pieces: steal a car, burgle a house, hold up a shop, lose the police, deliver.

  const STORY = [
    { title: 'New Wheels', who: 'Vinnie', reward: 600,
      lines: ['"New in town? Nobody respects a pedestrian, kid."', '"Bring me a Cruiser Sedan. Clean. No dents, no cops."'],
      steps: [{ t: 'steal', car: 'sedan', label: 'Steal the marked Cruiser Sedan' }, { t: 'deliver', to: 'story', minHp: 0.5, label: "Bring it to Vinnie's Diner" }] },
    { title: 'House Call', who: 'Vinnie', reward: 900,
      lines: ['"Councilman Reyes keeps a little black ledger at home. Who pays him, and how much."', '"Night is best: people sleep. Walk soft."'],
      steps: [{ t: 'burgle', item: 'ledger', label: "Get the ledger from the councilman's house" }, { t: 'lose', label: 'Lose any cops' }, { t: 'goto', to: 'story', label: 'Take it to Vinnie' }] },
    { title: 'Hardware', who: 'Vinnie', reward: 800, advance: 1500,
      lines: ['"The ledger names a cop, Kane. And over every payment, one word: Meridian."', '"Here\'s $1,500. Buy a pistol at Bullseye, then show me you can use it: rob a shop."'],
      steps: [{ t: 'buy', gun: 'pistol', label: 'Buy a pistol at 🔫 Bullseye Guns' }, { t: 'holdup', label: 'Hold up a corner shop' }, { t: 'lose', label: 'Lose the police' }, { t: 'goto', to: 'story', label: 'Back to the diner' }] },
    { title: 'Kane', who: 'Detective Kane', reward: 1200,
      lines: ['A grey sedan idles outside the diner. A man in a long coat leans on it.', '"Detective Kane. That ledger belongs to people far bigger than me. Run along, I\'ll catch up."'],
      steps: [{ t: 'stars', n: 3, why: "Kane's crew is on you!" }, { t: 'lose', label: "Shake off Kane's crew" }, { t: 'goto', to: 'docks', label: 'Hide out at the 🚢 Export Docks' }] },
    { title: 'Showroom Fresh', who: 'Mara', reward: 2500,
      lines: ['A woman with a laptop sits on a shipping crate. "Mara. Vinnie said you\'re quick."', '"My buyer wants a Vento Sport, and he pays for paint, not dents."'],
      steps: [{ t: 'steal', car: 'sports', label: 'Steal the marked Vento Sport' }, { t: 'deliver', to: 'docks', minHp: 0.7, label: 'Deliver it to the docks (keep it above 70%)' }] },
    { title: 'Blind Spots', who: 'Mara', reward: 3000, needs: () => Object.keys(s.guns || {}).length ? '' : 'Mara wants you armed: buy a gun at 🔫 Bullseye Guns first.',
      lines: ['"Meridian pays for every one of Kane\'s old cruisers. Take three out of service."', '"I\'ll loop the traffic cameras. You make some noise."'],
      steps: [{ t: 'stars', n: 2, why: 'Patrols incoming!' }, { t: 'shoot', n: 3, label: 'Disable 3 police cruisers (shoot them)' }, { t: 'lose', label: 'Lose the police' }, { t: 'goto', to: 'docks', label: 'Report back to Mara' }] },
    { title: "Kane's File", who: 'Vinnie', reward: 15000, needs: () => (s.heists ? '' : 'Vinnie wants proof you can handle a real job: pull off any 💼 heist first.'),
      lines: ['"Kane\'s dirty. He keeps an evidence file at home on everyone he squeezes."', '"Get it to the City Herald and he\'s finished. Then we go after the people paying him."'],
      steps: [{ t: 'burgle', item: 'file', kane: true, label: "Get the evidence file from Kane's house" }, { t: 'stars', n: 5, why: 'Kane sent everyone!' }, { t: 'lose', label: 'Lose them all' }, { t: 'goto', to: 'herald', label: 'Deliver the file to the 📰 City Herald' }] },
  ];

  const LOCAL_STORY = X ? X.story(HEIST_BASE[WORLD_ID]) : null;
  const branches = () => Object.keys(PLACES).filter(id => ((s.wx[id] || {}).story || 0) >= PLACES[id].story(0).length).length;
  const meridianDone = () => (s.story || 0) >= STORY.length;
  const sideCount = () => `Side quests finished: ${branches()} of ${Object.keys(PLACES).length}`;
  function finale() {
    Arcade.flag('getaway-meridian');
    ui.show({ title: '🌍 Meridian is finished', html: `<p>${GC_EXPANSION.FINALE}</p>`, button: 'Keep playing', onAction: () => ui.hide() });
  }
  // ---------- The story book: every plot point you've played, in order ----------
  // Built from your progress, so old saves get their whole history and nothing ahead is spoiled.
  function bookHtml() {
    const at = s.story || 0;
    const entry = (n, c, done, extra = []) => `<div style="text-align:left;margin:0 0 10px"><b>${n}. ${c.title}</b> ${done ? '✓' : '<em>(up next)</em>'}<br><small>${c.who} · ${WORLD_NAME(c.world || 'city')}</small>${[...extra, ...c.lines].map(l => `<p style="margin:4px 0">${l}</p>`).join('')}${done ? `<small>What you did: ${c.steps.filter(x => x.label).map(x => x.label).join(' → ')}</small>` : ''}</div>`;
    const part = (title, body, open) => `<details${open ? ' open' : ''}><summary style="cursor:pointer;margin:8px 0"><b>${title}</b></summary>${body}</details>`;
    const acts = [['Act 1: The Getaway King', 0, ACT1], ['Act 2: Meridian', ACT1, ACT1 + ACT2.length], ['Act 3: The Director', ACT1 + ACT2.length, STORY.length]];
    const main = acts.filter(([, from]) => at >= from).map(([title, from, end]) =>
      part(title, STORY.slice(from, Math.min(end, at + 1)).map((c, i) => entry(from + i + 1, c, from + i < at)).join(''), at >= from && (at < end || end === STORY.length))).join('');
    const sides = Object.keys(PLACES).map(id => {
      const done = (s.wx[id] || {}).story || 0;
      if (!done) return '';
      const chs = PLACES[id].story(0), over = done >= chs.length;
      return part(`${PLACES[id].name} (${Math.min(done, chs.length)}/${chs.length})`,
        chs.slice(0, done + 1).map((c, i) => entry(i + 1, { ...c, world: id }, i < done)).join('') + (over ? `<p style="text-align:left">${GC_EXPANSION.THREAD[id].outro}</p>` : ''));
    }).join('');
    return `${main}${filesHtml()}${meridianDone() ? `<p style="text-align:left"><b>The end.</b> ${GC_EXPANSION.FINALE}</p>` : ''}<p style="margin:14px 0 4px"><b>Side quests</b></p>${sides || '<p class="muted-note">Finish part of a side quest in a tour city and it is written down here.</p>'}`;
  }
  function bookPanel() {
    ui.show({ title: '📕 Story book', html: `<div style="max-height:50vh;overflow-y:auto">${bookHtml()}</div>`, button: 'Close', onAction: () => ui.hide() });
  }

  // Put each boss into the story: before the last step of the chapter that earns the showdown.
  function addBoss(ch, extra = {}) {
    const name = extra.voss ? VOSS[0] : extra.foe ? extra.foe[0] : GANG[3];
    // A chapter that ends steal-then-deliver gets its showdown before the theft, so the delivery
    // still follows straight on from the car it's about. One that ends on a "go back" step gets
    // it just before that; anything else, at the end.
    const last = ch.steps[ch.steps.length - 1], at = last.t === 'deliver' ? ch.steps.map(x => x.t).lastIndexOf('steal') : last.t === 'goto' ? ch.steps.length - 1 : -1;
    if (at >= 0) ch.steps.splice(at, 0, { t: 'boss', label: `Beat ${name}`, ...extra });
    else ch.steps.push({ t: 'boss', label: `Beat ${name}`, ...extra });
    ch.lines = [...ch.lines, extra.voss ? '"Voss won\'t come quietly, and has hired muscle."' : `"One more thing: ${name} and the ${GANG[0]} will be waiting."`];
  }
  const heistMark = i => markers.find(m => m.kind === 'heist' && m.heist === i);

  function storyStep() { return mission && mission.kind === 'story' ? mission.steps[mission.i] : null; }
  const placeOf = kind => markerOf(kind);

  function storyPanel() {
    // The main story comes first; a tour city's side quest runs whenever the main story is elsewhere.
    const main = STORY[s.story || 0], local = !!LOCAL_STORY && !(main && (main.world || 'city') === WORLD_ID);
    const at = local ? s.wx[WORLD_ID].story || 0 : s.story || 0;
    const ch = local ? LOCAL_STORY[at] : main, here = markerOf('story');
    // Mara and Juno only call about a side quest once you've met them.
    const intro = local && !at && (s.story || 0) >= (X.moon ? 12 : 5) ? [GC_EXPANSION.THREAD[WORLD_ID].intro] : [];
    if (!ch && local) return ui.show({ title: `${here.icon} ${here.name}`, html: `<p>"${X.name} is yours. Nothing left to prove here."</p><p class="muted-note">${main ? `Main story: <b>${main.title}</b>, in ${WORLD_NAME(main.world)}.` : sideCount()}</p>`, button: 'Leave', onAction: () => ui.hide() });
    if (!ch) return ui.show({ title: `${here.icon} ${here.name}`, html: `<p>${GC_EXPANSION.FINALE}</p><p class="muted-note">${sideCount()}</p>`, button: 'Leave', onAction: () => ui.hide() });
    if (!local && (ch.world || 'city') !== WORLD_ID) return ui.show({ title: `${here.icon} ${here.name}`, html: `<p>Your next chapter, <b>${ch.title}</b>, is waiting in <b>${WORLD_NAME(ch.world)}</b>.</p><p class="muted-note">${ch.world === 'port' ? 'Take the ⛴️ ferry from the Ferry Pier.' : ch.world === 'moon' ? 'Take the 🚀 rocket from the Space Center.' : ch.world === 'farside' || ch.world === 'shackle' ? 'Fly there from a 🚀 launch pad.' : 'Take the ⛴️ ferry back to the city.'}</p>`, button: 'OK', onAction: () => ui.hide() });
    const armed = !local || !ch.steps.some(x => x.t === 'holdup' || x.t === 'shoot') || Object.keys(s.guns || {}).length;
    const blocked = !armed ? 'You\'ll need a gun for this one: try 🔫 Bullseye Guns.' : ch.needs ? ch.needs() : '';
    ui.show({
      title: local ? `🗒️ Side quest ${at + 1}/${LOCAL_STORY.length}: ${ch.title}` : `📖 Chapter ${at + 1}: ${ch.title}`,
      html: `<p style="text-align:left"><b>${ch.who}</b></p>${[...intro, ...ch.lines].map(l => `<p style="text-align:left">${l}</p>`).join('')}<p class="gc-cash">${money(ch.reward)}</p>${blocked ? `<p style="color:#ff8a80">${blocked}</p>` : ''}${mission ? '<p style="color:#ff8a80">Finish your current job first.</p>' : ''}<p class="muted-note">Press <b>B</b> for this place's side stories and mini modes.</p>`,
      button: blocked || mission ? 'OK' : 'Let\'s go',
      onAction: () => {
        ui.hide();
        if (blocked || mission) return;
        if (ch.advance) earn(ch.advance, player.x, player.y - 40, 'Advance', 'advance', at);
        mission = { kind: 'story', ch, local, steps: ch.steps.map(x => ({ ...x })), i: 0, label: ch.title };
        startStep();
      },
    });
  }

  function startStep() {
    const m = mission, st = m.steps[m.i];
    m.base = { holdups: s.holdups || 0, copsDown: s.copsDown || 0, pkgs: s.pkgs.length, stunts: s.stunts.length };
    // Never ask for more rocks or jumps than are left.
    if (st.t === 'rocks') st.n = Math.min(st.n, packages.length - s.pkgs.length);
    if (st.t === 'stunt') st.n = Math.min(st.n, ramps.length - s.stunts.length);
    if (st.t === 'steal') {
      const p = randomSidewalk(1100, 2600);
      st.carRef = makeCar(st.car, p.x, p.y, Math.random() * TAU, 'parked');
      st.carRef.keep = true;
    } else if (st.t === 'deliver') {
      for (let k = m.i - 1; k >= 0 && !st.carRef; k--) st.carRef = m.steps[k].carRef;
    } else if (st.t === 'burgle') {
      st.door = st.kane ? kaneDoor : doors.filter(d => d.kind === 'house' && !d.kane).sort((a, b) => Math.abs(dist(a, placeOf('story')) - 1600) - Math.abs(dist(b, placeOf('story')) - 1600))[0];
      s.items = (s.items || []).filter(x => x !== st.item);
    } else if (st.t === 'survive') {
      st.left = st.secs; st.spawnT = 0.5;
    } else if (st.t === 'stars') {
      addStars(st.n, st.why);
      for (let k = 0; k < st.n; k++) spawnCop();
      return nextStep();
    }
    say(m.ch.title, st.label, 2.6, '#ffd54f');
  }
  function nextStep() {
    const m = mission;
    m.i++;
    if (m.i < m.steps.length) return startStep();
    // Chapter done.
    for (const st of m.steps) if (st.carRef) { const k = cars.indexOf(st.carRef); if (k >= 0 && st.carRef !== player.car) cars.splice(k, 1); else st.carRef.keep = false; }
    const ch = m.ch;
    mission = null;
    if (m.tale) return taleChapterDone(m, ch);
    if (m.local) {
      const w = s.wx[WORLD_ID];
      w.story = (w.story || 0) + 1;
      earn(ch.reward, player.x, player.y - 40, ch.title, 'side', w.story - 1);
      const done = w.story >= LOCAL_STORY.length;
      say(done ? `${X.name} side quest complete!` : `Part complete: ${ch.title}`, done ? 'This place is yours' : `${markerOf('story').name} has your next job`, 3.4, '#ffd54f');
      sfx.good();
      if (done) {
        Arcade.flag('getaway-local-story');
        ui.show({ title: `${STYLE.icon} ${X.name} is free`, html: `<p>${GC_EXPANSION.THREAD[WORLD_ID].outro}</p><p class="muted-note">${sideCount()}</p>`, button: 'Keep playing', onAction: () => ui.hide() });
      }
      persist();
      return;
    }
    s.story = (s.story || 0) + 1;
    earn(ch.reward, player.x, player.y - 40, ch.title, 'story', s.story - 1);
    const next = STORY[s.story];
    const where = !next ? '' : (next.world || 'city') !== WORLD_ID ? `Next chapter: ${WORLD_NAME(next.world)}` : `${markerOf('story').name} has your next job`;
    say(`Chapter complete: ${ch.title}`, s.story === ACT1 ? 'You are the Getaway King · ' + where : !next ? 'Meridian is finished' : where, 3.4, '#ffd54f');
    sfx.good();
    Arcade.flag('getaway-story-1');
    if (s.story >= ACT1) Arcade.flag('getaway-story');
    if (ch.title === 'Ferry Tickets') tipLater = { t: 3.6, text: 'The ferry is yours', sub: 'Ride it to Port Sol from the ⛴️ Ferry Pier', force: true };
    if (ch.act2) { Arcade.flag('getaway-story2'); ui.show({ title: '👑 Tranquility is yours', html: `<p>${ACT2_TEXT.ending}</p><p class="gc-cash">${money(ch.reward)}</p>`, button: 'Keep playing', onAction: () => ui.hide() }); }
    if (ch.final) finale();
    persist();
    if (ch.launch) travel('moon', 'rocket');
  }
  function updateStory(dt = 0) {
    const m = mission, st = m.steps[m.i], here = player.car || player, slow = !player.car || speedOf(player.car) < 80;
    const at = kind => { const p = placeOf(kind); return Math.hypot(here.x - p.x, here.y - p.y) < 60 && slow; };
    if (st.carRef && st.carRef.broken) return failMission('The car got wrecked');
    if (st.t === 'steal' && player.car === st.carRef) { if (Math.random() < 0.4) bumpStars('Car alarm!'); nextStep(); }
    else if (st.t === 'deliver' && player.car === st.carRef && at(st.to)) {
      if (stars) { if (!m.warned) { say('Not with the cops on you', 'Lose them first', 2, '#ff8a80'); m.warned = true; } return; }
      if (st.minHp && st.carRef.hp / st.carRef.T.hp < st.minHp) return failMission(`Too banged up: it needed to be over ${Math.round(st.minHp * 100)}%`);
      player.car.vx = player.car.vy = 0;
      nextStep();
    } else if (st.t === 'goto' && at(st.to)) {
      if (stars) { if (!m.warned) { say('Not with the cops on you', 'Lose them first', 2, '#ff8a80'); m.warned = true; } return; }
      nextStep();
    } else if (st.t === 'burgle' && (s.items || []).includes(st.item) && !area) nextStep();
    else if (st.t === 'buy' && (s.guns || {})[st.gun] !== undefined) nextStep();
    else if (st.t === 'holdup' && (s.holdups || 0) > m.base.holdups && !area) nextStep();
    else if (st.t === 'shoot' && (s.copsDown || 0) - m.base.copsDown >= st.n) nextStep();
    else if (st.t === 'lose' && stars === 0) nextStep();
    else if (st.t === 'heist') {
      // The story walks you into its own heist, then picks up where it left off.
      const mark = heistMark(st.i);
      if (Math.hypot(here.x - mark.x, here.y - mark.y) < 46 && slow && !stars && (s.heistNext[st.i] || 0) <= Date.now()) {
        const h = HEISTS[st.i];
        mission = { kind: 'heist', h, idx: st.i, stage: 'crack', crack: 0, alarmed: false, target: mark, label: h.name, resume: m };
        say(h.name, h.twist ? GC_EXPANSION.TWIST_TEXT[h.twist] : 'Stay in the red circle to crack it', 2.6, '#ff8a80');
      } else if (Math.hypot(here.x - mark.x, here.y - mark.y) < 46 && (s.heistNext[st.i] || 0) > Date.now() && !m.warned) { say('Still on high alert', 'Come back in a few minutes', 2, '#ff8a80'); m.warned = true; }
    }
    else if (st.t === 'boss') { if (st.mob && st.mob.ko) nextStep(); }
    else if (st.t === 'survive') updateSurvive(dt, st);
    else if (st.t === 'prop' && Object.keys(s.props || {}).length >= st.n) nextStep();
    else if (st.t === 'rocks' && s.pkgs.length - m.base.pkgs >= st.n) nextStep();
    else if (st.t === 'stunt' && s.stunts.length - m.base.stunts >= st.n) nextStep();
    else if (st.t === 'shoot' && stars < 2) { addStars(2, 'More patrols!'); spawnCop(); }
  }
  function storyTarget() {
    const st = storyStep();
    if (!st) return null;
    if (st.t === 'steal') return { x: st.carRef.x, y: st.carRef.y, color: '#ffd54f' };
    if (st.t === 'boss') return st.mob && { x: st.mob.x, y: st.mob.y, color: '#ff5252' };
    if (st.t === 'heist') { const p = heistMark(st.i); return { x: p.x, y: p.y, color: '#ffd54f' }; }
    if ((st.t === 'deliver' && player.car === st.carRef) || st.t === 'goto') { const p = placeOf(st.to); return { x: p.x, y: p.y, color: '#ffd54f' }; }
    if (st.t === 'deliver') return st.carRef && { x: st.carRef.x, y: st.carRef.y, color: '#ffd54f' };
    if (st.t === 'burgle') return { x: st.door.x, y: st.door.y, color: '#ffd54f' };
    if (st.t === 'buy') { const p = placeOf('guns'); return { x: p.x, y: p.y, color: '#ffd54f' }; }
    if (st.t === 'prop') { const p = placeOf('realty'); return p && { x: p.x, y: p.y, color: '#ffd54f' }; }
    if (st.t === 'rocks') { let b = null, bd = Infinity; for (const p of packages) if (!s.pkgs.includes(p.id)) { const k = dist(p, player); if (k < bd) { bd = k; b = p; } } return b && { x: b.x, y: b.y, color: '#ffd54f' }; }
    if (st.t === 'stunt') { let b = null, bd = Infinity; for (const r of ramps) if (!s.stunts.includes(r.id)) { const k = dist(r, player); if (k < bd) { bd = k; b = r; } } return b && { x: b.x, y: b.y, color: '#ffd54f' }; }
    if (st.t === 'holdup') { let b = null, bd = Infinity; for (const d of doors) if (d.kind === 'shop') { const k = dist(d, player); if (k < bd) { bd = k; b = d; } } return b && { x: b.x, y: b.y, color: '#ffd54f' }; }
    return null;
  }
  function storyText() {
    const m = mission, st = m.steps[m.i];
    if (st.t === 'deliver' && player.car !== st.carRef) return `${m.ch.title}: get back in the car`;
    if (st.t === 'shoot') return `${m.ch.title}: disable cruisers ${(s.copsDown || 0) - m.base.copsDown}/${st.n}`;
    if (st.t === 'rocks') return `${m.ch.title}: ${WD.pkgName}s ${s.pkgs.length - m.base.pkgs}/${st.n}`;
    if (st.t === 'survive') return `${m.ch.title}: hold out ${Math.ceil(Math.max(0, st.left))} s`;
    return `${m.ch.title}: ${st.label}${stars && (st.t === 'goto' || st.t === 'deliver') ? ' (lose the cops first)' : ''}`;
  }

  // ---------- Gangs and bosses ----------
  // Every place has its own gang, hanging round its turf, and its own boss, met in its story.
  // Nobody gets hurt for keeps: a beaten mobster sees stars and a beaten player wakes up at home.
  // You throw punches by yourself when one is next to you; guns and your car work too.
  const MOB_KINDS = {
    brawler: { hp: 60, speed: 105, hit: 8, reach: 20 },
    runner: { hp: 35, speed: 160, hit: 5, reach: 20 },
    bruiser: { hp: 150, speed: 75, hit: 16, reach: 24 },
    shooter: { hp: 45, speed: 85, hit: 7, reach: 230 },
  };
  // [gang, colour, who turns up, boss, boss move, boss health]
  const GANGS = {
    city: ['Brass Knuckle Boys', '#8d6e63', ['brawler', 'brawler', 'bruiser'], 'Knuckles Moretti', 'charge', 420],
    port: ['Tidewater Crew', '#00838f', ['brawler', 'runner', 'shooter'], 'Admiral Crane', 'shots', 520],
    moon: ['Dust Devils', '#bdbdbd', ['runner', 'runner', 'shooter'], 'Crater Kate', 'slam', 600],
    mirage: ['The Loaded Dice', '#d81b60', ['brawler', 'shooter', 'shooter'], 'Sal Monte', 'summon', 600],
    frost: ['Ice Breakers', '#4fc3f7', ['bruiser', 'bruiser', 'brawler'], 'Chief Halvorsen', 'charge', 800],
    neon: ['Chrome Vipers', '#76ff03', ['runner', 'runner', 'shooter'], 'Madame Zero', 'shots', 650],
    bayou: ['Mudcat Gang', '#558b2f', ['brawler', 'brawler', 'runner'], 'Big Gator Boudreaux', 'slam', 700],
    alpine: ['The Quiet Men', '#eceff1', ['shooter', 'shooter', 'brawler'], 'The Banker', 'summon', 650],
    cinder: ['Ash Dogs', '#ff5722', ['runner', 'brawler', 'bruiser'], 'Vulcan Vance', 'slam', 750],
    jade: ['Paper Tigers', '#fbc02d', ['runner', 'runner', 'brawler'], 'Master Lo', 'charge', 650],
    iron: ['Scab Squad', '#78909c', ['bruiser', 'brawler', 'shooter'], 'Foreman Krug', 'charge', 850],
    farside: ['Void Rats', '#ab47bc', ['runner', 'shooter', 'brawler'], 'Warden Pike', 'shots', 750],
    shackle: ['Frost Jackals', '#80deea', ['runner', 'bruiser', 'shooter'], 'The Signalman', 'summon', 700],
  };
  // [name, move, health, second move (joins in at half health), twist]
  const VOSS = ['Director Voss', 'summon', 1400, 'spin', 'shield'];
  // Each place's boss: the second move it learns at half health, and how it has to be beaten.
  const BOSS_KIT = { city: ['leap', 'armor'], port: ['spin', 'swarm'], moon: ['leap', 'shield'], mirage: ['shots', 'shield'], frost: ['mines', 'armor'], neon: ['spin', 'enrage'], bayou: ['mines', 'swarm'], alpine: ['shots', 'shield'], cinder: ['spin', 'enrage'], jade: ['spin', 'swarm'], iron: ['slam', 'armor'], farside: ['leap', 'enrage'], shackle: ['mines', 'shield'] };
  const TWIST_TAG = { shield: '🛡️ the guards shield it: drop them first', armor: '🪖 armored: bullets bounce, fists and fenders hurt', enrage: '🔥 enrages at half health', swarm: '🐀 keeps calling the gang' };
  const GANG = GANGS[WORLD_ID] || GANGS.city;
  const MOVE_TEXT = { charge: 'Charges in a straight line: step aside', shots: 'Fires a fan of bolts: weave between them', slam: 'Stamps the ground: leave the red circle', summon: 'Calls in more of the gang', spin: 'Fires a ring of bolts: find the gap', leap: 'Leaps onto your spot: keep moving', mines: 'Drops mines around you: get clear before they blow' };
  const mobs = [];
  let turf = null, turfT = 5, grit = 100, hurtT = 99, punchT = 0;
  function spawnMob(x, y, kind, extra = {}) {
    const K = MOB_KINDS[kind];
    const o = { x, y, a: 0, vx: 0, vy: 0, step: 0, kind, hp: K.hp, max: K.hp, speed: K.speed, hit: K.hit, reach: K.reach, cool: 1, ko: 0, awake: false, ...extra };
    mobs.push(o);
    return o;
  }
  const around = (p, k) => ({ x: p.x + Math.cos(k * 2.4) * (36 + k * 9), y: p.y + Math.sin(k * 2.4) * (36 + k * 9) });
  const telegraphs = [], bolts = [];
  const segDist = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
    return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
  };
  // A boss is [name, move, health, move 2, twist]. Its guards stand with it.
  function makeBoss(foe, p, extra = {}) {
    const [name, move, hp, move2, twist] = foe;
    const boss = spawnMob(p.x, p.y, 'bruiser', { boss: name, move, move2, twist, hp, max: hp, speed: 90, hit: 18, reach: 28, moveT: 3, tired: 0, atk: null, phase2: false, alt: 0, ...extra });
    GANG[2].forEach((kind, i) => { const q = around(p, i + 1); spawnMob(q.x, q.y, kind, { guard: boss, ...(extra.pit ? { pit: true, awake: true, pay: 0 } : {}) }); });
    return boss;
  }
  function spawnBoss(st) {
    const foe = st.foe || (st.voss ? VOSS : [GANG[3], GANG[4], GANG[5], ...(BOSS_KIT[WORLD_ID] || BOSS_KIT.city)]);
    st.mob = makeBoss(foe, randomSidewalk(500, 1200), st.foe ? { pay: 2500 } : {});
    say(`BOSS: ${foe[0]}`, `${MOVE_TEXT[foe[1]]}${foe[4] ? ' · ' + TWIST_TAG[foe[4]] : ''}`, 4, '#ff5252');
  }
  // Stunned gang members stand and sway; a boss only loses its footing for a moment.
  function stunMob(o, t) {
    if (o.ko) return;
    if (o.boss) { o.atk = null; o.tired = Math.max(o.tired || 0, 0.9); o.openPop = false; } else o.stun = Math.max(o.stun || 0, t);
  }
  function hurtMob(o, n, src = 'melee') {
    if (o.ko) return;
    if (o.boss) {
      if (o.twist === 'shield' && mobs.some(g => g.guard === o && !g.ko)) {
        n *= 0.2;
        if (!(o.shieldPop > time)) { o.shieldPop = time + 1.6; pops.add('Shielded: drop the guards', o.x, o.y - 42, { color: '#80deea', size: 13, life: 1 }); }
      }
      if (o.twist === 'armor' && src === 'gun') {
        n *= 0.3;
        if (!(o.shieldPop > time)) { o.shieldPop = time + 1.6; pops.add('Armored: use fists or a fender', o.x, o.y - 42, { color: '#ffcc80', size: 13, life: 1 }); }
      }
      if (o.tired > 0) {
        n *= 1.75;
        if (!o.openPop) { o.openPop = true; pops.add('OPEN!', o.x, o.y - 42, { color: '#ffd54f', size: 16, life: 0.8 }); }
      }
    }
    o.hp -= n; o.awake = true; o.flash = 0.12;
    if (o.boss && !o.phase2 && o.hp > 0 && o.hp <= o.max / 2) enrageBoss(o);
    if (o.hp > 0) return;
    o.ko = 0.01;
    if (o.range && mission && mission.kind === 'mini') mission.hits++;
    const pay = o.pay !== undefined ? o.pay : o.boss ? 5000 : 60;
    if (pay) earn(pay, o.x, o.y - 24, o.boss ? `${o.boss} is down!` : 'Knocked out', o.boss ? 'boss' : 'mob');
    if (o.boss) { s.bosses = (s.bosses || 0) + 1; sfx.good(); shake.add(0.4); if (!pay) pops.add(`${o.boss} is down!`, o.x, o.y - 30, { color: '#ffd54f', size: 18 }); }
  }
  // Halfway: a second move, a faster temper, and a fresh pair of guards.
  function enrageBoss(o) {
    o.phase2 = true; o.atk = null; o.tired = 0.9; o.openPop = false;
    if (o.twist === 'enrage') o.speed *= 1.35;
    say(`${o.boss} is furious!`, o.move2 ? `New move: ${MOVE_TEXT[o.move2]}` : '', 2.8, '#ff8a65');
    shake.add(0.3); sfx.bad();
    for (let k = 0; k < 2; k++) { const q = around(o, k + 2); spawnMob(q.x, q.y, GANG[2][k], { guard: o, awake: true, ...(o.pit ? { pit: true, pay: 0 } : {}) }); }
  }
  function hurtPlayer(n) {
    if (player.car) return damage(player.car, n * 1.5);
    grit -= n * (1 - 0.08 * ((s.stats || {}).toughness || 0));
    hurtT = 0;
    shake.add(0.08);
    if (grit <= 0) jumped();
  }
  function jumped() {
    const lost = Math.min(2000, Math.round(s.cash * 0.05));
    s.cash -= lost;
    if (mission && mission.kind === 'mini') endMini(mission, false, 'Knocked out of the ' + mission.label);
    if (mission && mission.kind === 'story') { for (const st of mission.steps) if (st.carRef) st.carRef.keep = false; mission = null; }
    mobs.length = 0; bolts.length = 0; telegraphs.length = 0; turf = null; turfT = 30; grit = 100;
    const home = markerOf('hideout');
    player.x = home.x; player.y = home.y + 50;
    sfx.bad();
    persist();
    ui.show({ title: '💫 Jumped!', html: `<p>The ${GANG[0]} got the better of you. You came round at home, ${money(lost)} lighter.</p><p class="muted-note">Keep moving, thin out the gang first, and bring a gun.</p>`, button: 'Back to the streets', onAction: () => ui.hide() });
  }
  const hurtAt = (x, y, r, n) => { const h = player.car || player; if (Math.hypot(h.x - x, h.y - y) < r) hurtPlayer(n); };
  const bossRest = (o, t) => { o.tired = t; o.openPop = false; o.atk = null; };
  const guardsOf = o => mobs.filter(g => g.guard === o && !g.ko).length;
  function bolt(o, a, speed, dmg) { bolts.push({ x: o.x + Math.cos(a) * 14, y: o.y + Math.sin(a) * 14, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, t: 2.6, dmg }); }
  function pickAttack(o) {
    const pool = o.phase2 && o.move2 ? [o.move, o.move2, o.move2] : [o.move];
    if (o.twist === 'swarm') pool.push('summon');
    let k = pool[o.alt++ % pool.length];
    if (k === 'summon' && guardsOf(o) >= (o.twist === 'swarm' ? 6 : 4)) k = pool.find(m => m !== 'summon') || 'slam';
    return k;
  }
  // The boss's brain. Every attack winds up first (a flash, a red circle or line), then lands, then
  // leaves the boss tired for a moment: that is when it takes extra damage. Returns its walking speed.
  function bossAI(o, dt, here, d) {
    if (o.tired > 0) { o.tired -= dt; return 0; }
    const A = o.atk;
    if (!A) {
      if ((o.moveT -= dt) > 0 || d > 560) return o.speed;
      const k = pickAttack(o);
      o.moveT = (o.twist === 'enrage' && o.phase2 ? 1.4 : o.twist === 'swarm' ? 1.8 : 2.6) + Math.random() * 0.8;
      const wind = { charge: 0.75, slam: 0.95, leap: 1.0, spin: 0.6, shots: 0.5, mines: 0.55, summon: 0.8 }[k] || 0.7;
      o.atk = { k, t: wind, wind };
      if (k === 'slam') telegraphs.push({ x: o.x, y: o.y, r: 115, t: wind, max: wind, dmg: 26 });
      if (k === 'leap') { o.atk.to = { x: here.x, y: here.y }; telegraphs.push({ x: here.x, y: here.y, r: 80, t: wind, max: wind, dmg: 24 }); }
      return 0;
    }
    A.t -= dt; o.flash = Math.max(o.flash, 0.04);
    if (A.k === 'charge') {
      if (A.t > 0) { A.ang = o.a; return 0; }
      if (A.dash === undefined) A.dash = 0.6;
      A.dash -= dt; o.a = A.ang;
      if (!A.hit && d < 30) { A.hit = true; hurtPlayer(20); }
      if (A.dash <= 0) bossRest(o, 1.3);
      return 340;
    }
    if (A.t > 0) return 0;
    if (A.k === 'slam') { shake.add(0.4); bossRest(o, 1.1); }
    else if (A.k === 'leap') {
      if (!inBuilding(A.to.x, A.to.y, 8)) { o.x = A.to.x; o.y = A.to.y; }
      shake.add(0.4); bossRest(o, 1.2);
    } else if (A.k === 'spin') {
      const rings = o.phase2 ? 2 : 1;
      for (let r = 0; r < rings; r++) { const off = Math.random() * TAU + r * 0.3, n = 10 + r * 2; for (let i = 0; i < n; i++) bolt(o, off + i * TAU / n, 150 + r * 60, 8); }
      bossRest(o, 0.9);
    } else if (A.k === 'shots') {
      const n = o.phase2 ? 7 : 5, a0 = Math.atan2(here.y - o.y, here.x - o.x);
      for (let i = 0; i < n; i++) bolt(o, a0 + (i - (n - 1) / 2) * 0.22, 270, 9);
      bossRest(o, 0.7);
    } else if (A.k === 'mines') {
      const n = o.phase2 ? 6 : 4;
      for (let i = 0; i < n; i++) { const a = i * TAU / n + Math.random(), r = 45 + Math.random() * 80, t = 1.5 + i * 0.12; telegraphs.push({ x: here.x + Math.cos(a) * r, y: here.y + Math.sin(a) * r, r: 52, t, max: t, dmg: 20 }); }
      bossRest(o, 0.9);
    } else if (A.k === 'summon') {
      const n = o.twist === 'swarm' ? 3 : 2;
      for (let i = 0; i < n; i++) { const q = around(o, i + 1); spawnMob(q.x, q.y, GANG[2][i % GANG[2].length], { guard: o, awake: true, ...(o.pit ? { pit: true, pay: 0 } : {}) }); }
      bossRest(o, 0.6);
    } else bossRest(o, 0.5);
    return 0;
  }
  function updateBossFx(dt) {
    for (let i = telegraphs.length - 1; i >= 0; i--) {
      const t = telegraphs[i];
      if ((t.t -= dt) > 0) continue;
      telegraphs.splice(i, 1);
      if (t.dmg) hurtAt(t.x, t.y, t.r, t.dmg);
      for (let k = 0; k < 8; k++) fx.emit({ x: t.x, y: t.y, vx: Gfx.rand(-140, 140), vy: Gfx.rand(-140, 140), drag: 3, life: 0.35, size: 3, color: '#ff8a65', shape: 'spark' });
      shake.add(0.12);
    }
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      if (!b) continue;
      b.t -= dt; b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.t <= 0 || inBuilding(b.x, b.y)) { bolts.splice(i, 1); continue; }
      const h = player.car || player;
      if (Math.hypot(h.x - b.x, h.y - b.y) < (player.car ? 22 : 11)) { bolts.splice(i, 1); hurtPlayer(b.dmg); }
    }
  }
  function drawBossFx2d() {
    for (const t of telegraphs) {
      const k = 1 - t.t / t.max;
      ctx.fillStyle = `rgba(255,60,60,${0.1 + 0.25 * k})`; ctx.strokeStyle = `rgba(255,120,100,${0.5 + 0.4 * k})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(t.x, t.y, t.r * k, 0, TAU); ctx.stroke();
    }
    for (const o of mobs) if (o.boss && o.atk && o.atk.k === 'charge' && o.atk.t > 0) {
      ctx.strokeStyle = 'rgba(255,80,80,0.55)'; ctx.lineWidth = 16;
      ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(o.x + Math.cos(o.a) * 260, o.y + Math.sin(o.a) * 260); ctx.stroke();
    }
    ctx.fillStyle = '#ff8a65';
    for (const b of bolts) { ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, TAU); ctx.fill(); }
  }
  function drawBossFx3d() {
    for (const t of telegraphs) {
      const k = 1 - t.t / t.max;
      ctx.strokeStyle = `rgba(255,110,90,${0.5 + 0.4 * k})`; ctx.fillStyle = `rgba(255,60,60,${0.1 + 0.2 * k})`; ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i <= 28; i++) {
        const q = project(t.x + Math.cos(i / 28 * TAU) * t.r, groundAt(t.x, t.y) + 2, t.y + Math.sin(i / 28 * TAU) * t.r);
        if (!q) continue;
        if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
      }
      ctx.fill(); ctx.stroke();
    }
    for (const o of mobs) if (o.boss && o.atk && o.atk.k === 'charge' && o.atk.t > 0) {
      const a = project(o.x, groundAt(o.x, o.y) + 3, o.y), b = project(o.x + Math.cos(o.a) * 260, groundAt(o.x, o.y) + 3, o.y + Math.sin(o.a) * 260);
      if (a && b) { ctx.strokeStyle = 'rgba(255,80,80,0.6)'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    }
    ctx.fillStyle = '#ff8a65';
    for (const b of bolts) { const q = project(b.x, groundAt(b.x, b.y) + 14, b.y); if (q) { ctx.beginPath(); ctx.arc(q.x, q.y, 4, 0, TAU); ctx.fill(); } }
  }
  function drawBossBar() {
    const o = mobs.find(m => m.boss && !m.ko && (m.awake || m.hp < m.max));
    if (!o) return;
    const w = 320, x = W / 2 - w / 2, y = 62;
    Gfx.card(ctx, x - 8, y - 20, w + 16, 44);
    Gfx.text(ctx, `${o.boss}${o.phase2 ? ' · furious' : ''}${o.tired > 0 ? ' · OPEN!' : ''}`, W / 2, y - 7, { size: 13, stroke: null, color: o.tired > 0 ? '#ffd54f' : '#ffcdd2' });
    Gfx.bar(ctx, x, y + 3, w, 9, Math.max(0, o.hp) / o.max, o.phase2 ? '#ff7043' : '#ff5252');
    if (o.twist) Gfx.text(ctx, TWIST_TAG[o.twist], W / 2, y + 20, { size: 10, stroke: null, color: '#b0bec5' });
  }
  // Janitor: gang members that belonged to a finished mini mode or siege go home.
  function sweepSpecials() {
    const inMini = mission && mission.kind === 'mini', st = storyStep();
    for (let i = mobs.length - 1; i >= 0; i--) {
      const o = mobs[i], boss = o.boss ? o : o.guard;
      if ((o.pit || o.dummy || (boss && boss.pit)) && !inMini) mobs.splice(i, 1);
      else if (o.wave && !(st && st.t === 'survive')) mobs.splice(i, 1);
    }
    if (!inMini) {
      for (const c of cars) if (c.derby) { c.derby = false; c.keep = false; }
      if (rangeSave) { if (s.guns && s.guns[rangeSave.id] !== undefined) s.guns[rangeSave.id] = rangeSave.n; rangeSave = null; }
    }
  }
  function updateGangs(dt) {
    if (area) return;
    hurtT += dt; punchT -= dt;
    if (hurtT > 3) grit = Math.min(100, grit + dt * 20);
    const here = player.car || player, st = storyStep();
    sweepSpecials();
    if (st && st.t === 'boss' && !mobs.includes(st.mob)) spawnBoss(st);
    // The gang's turf: a few of them loitering somewhere in town.
    if (!turf && !(mission && mission.kind === 'mini') && (turfT -= dt) <= 0) {
      turf = randomSidewalk(700, 1800);
      for (let k = 0; k < 4; k++) { const q = around(turf, k); spawnMob(q.x, q.y, GANG[2][k % GANG[2].length], { turf: true }); }
    }
    if (turf && !mobs.some(o => o.turf && !o.ko)) { turf = null; turfT = 90; }
    else if (turf && dist(turf, here) > 2600) { for (let i = mobs.length - 1; i >= 0; i--) if (mobs[i].turf) mobs.splice(i, 1); turf = null; turfT = 20; }
    updateBossFx(dt);
    const car = player.car, fast = car && speedOf(car) > 90;
    for (let i = mobs.length - 1; i >= 0; i--) {
      const o = mobs[i];
      if (!o) continue;
      o.flash = Math.max(0, (o.flash || 0) - dt);
      if (o.ko) { if ((o.ko += dt) > 4) mobs.splice(i, 1); continue; }
      if (o.dummy) { if ((o.life -= dt) <= 0) mobs.splice(i, 1); continue; }
      // A boss you've walked away from the job on goes home, and takes the guards along.
      const boss = o.boss ? o : o.guard;
      if (boss && !boss.ko && !boss.pit && !(st && st.mob === boss)) { mobs.splice(i, 1); continue; }
      const dx = here.x - o.x, dy = here.y - o.y, d = Math.hypot(dx, dy) || 1;
      if (fast && d < 28 && o.cool <= 0.5) { o.cool = 1; hurtMob(o, o.boss ? 40 : 200); if (o.ko) continue; }
      if (o.burn > 0) { o.burn -= dt; hurtMob(o, 9 * dt, 'gun'); if (o.ko) continue; }
      if (!o.awake && d < (o.turf ? 170 : 260)) { o.awake = true; if (o.turf) say(`${GANG[0]} turf`, 'They want you gone', 2, '#ff8a80'); }
      if (d > 700 && !o.boss && !o.pit && !o.wave) o.awake = false;
      o.cool -= dt;
      if (!o.awake) continue;
      if (o.stun > 0) { o.stun -= dt; continue; }
      o.a = Math.atan2(dy, dx);
      let sp = o.speed;
      if (o.boss) { sp = bossAI(o, dt, here, d); if (mobs[i] !== o) return; }
      const ranged = o.kind === 'shooter' && !o.boss;
      if (ranged && d < 170) sp = 0;
      if (d > 14) {
        o.x += Math.cos(o.a) * sp * dt; o.y += Math.sin(o.a) * sp * dt;
        o.step += dt * (sp ? 11 : 0);
        collideWorld(o, q => [[q.x, q.y]], 7);
      }
      const busy = o.boss && (o.atk || o.tired > 0);
      if (o.cool <= 0 && d < o.reach && (!car || ranged) && !busy) {
        o.cool = ranged ? 1.8 : 1.1;
        if (ranged) mobShot(o, here, o.hit); else hurtPlayer(o.hit);
        if (!mobs.length) return;      // you were jumped
      }
      if (!car && d < 26 && punchT <= 0) {
        punchT = 0.45;
        hurtMob(o, 22 + 6 * ((s.stats || {}).strength || 0));
        Arcade.tone({ freq: 160, to: 70, dur: 0.06, type: 'square', vol: 0.05 });
      }
    }
  }
  function mobShot(o, at, n) {
    if (!clearLine(o.x, o.y, at.x, at.y)) return;
    tracers.push({ x1: o.x, y1: o.y, x2: at.x, y2: at.y, t: 0.07 });
    if (Math.random() < 0.65) hurtPlayer(n);
  }
  const mobAt = (x, y) => mobs.find(o => !o.ko && Math.hypot(o.x - x, o.y - y) < (o.boss ? 15 : 10));
  const mobColor = o => (o.flash ? '#ffffff' : o.dummy ? '#ff9800' : o.boss ? (o.phase2 ? '#ff3d00' : '#b71c1c') : o.stun > 0 ? '#80deea' : GANG[1]);
  function mobBar(o, x, y) {
    if (o.ko) return Gfx.text(ctx, '💫', x, y, { size: 11, stroke: null });
    if (!o.boss && o.hp >= o.max) return;
    if (o.dummy && o.hp >= o.max) return;
    const w = o.boss ? 46 : 18;
    ctx.fillStyle = '#000000aa'; ctx.fillRect(x - w / 2, y, w, 4);
    ctx.fillStyle = o.boss ? '#ff5252' : '#ffd54f'; ctx.fillRect(x - w / 2, y, w * o.hp / o.max, 4);
    if (o.boss) Gfx.text(ctx, o.boss, x, y - 8, { size: 11 });
    if (o.boss && o.tired > 0) Gfx.text(ctx, '⭐ OPEN', x, y + 14, { size: 11, color: '#ffd54f' });
    else if (o.stun > 0) Gfx.text(ctx, '⚡', x, y - 8, { size: 11, stroke: null });
    else if (o.burn > 0) Gfx.text(ctx, '🔥', x, y - 8, { size: 11, stroke: null });
  }
  function drawGangs2d(vis) {
    for (const o of mobs) if (vis(o.x, o.y)) {
      ctx.save(); ctx.translate(o.x, o.y); if (o.boss) ctx.scale(1.7, 1.7);
      drawPerson(0, 0, o.a, mobColor(o), '#e0ac69', o.step, !!o.ko);
      ctx.restore();
      if (o.boss && !o.ko && o.twist === 'shield' && mobs.some(g => g.guard === o && !g.ko)) { ctx.strokeStyle = `rgba(128,216,255,${0.5 + 0.3 * Math.sin(time * 8)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(o.x, o.y, 24, 0, TAU); ctx.stroke(); }
      mobBar(o, o.x, o.y - (o.boss ? 26 : 18));
    }
    if (!player.car && grit < 100) { ctx.fillStyle = '#000000aa'; ctx.fillRect(player.x - 14, player.y + 14, 28, 4); ctx.fillStyle = '#66bb6a'; ctx.fillRect(player.x - 14, player.y + 14, 28 * Math.max(0, grit) / 100, 4); }
  }
  function drawGangBars3d() {
    for (const o of mobs) { const q = project(o.x, groundAt(o.x, o.y) + (o.boss ? 40 : 26), o.y); if (q) mobBar(o, q.x, q.y); }
    const q = !player.car && grit < 100 && project(player.x, groundAt(player.x, player.y) + 30, player.y);
    if (q) { ctx.fillStyle = '#000000aa'; ctx.fillRect(q.x - 14, q.y, 28, 4); ctx.fillStyle = '#66bb6a'; ctx.fillRect(q.x - 14, q.y, 28 * Math.max(0, grit) / 100, 4); }
  }

  // ---------- Street heat: foot officers, roadblocks, spike strips ----------
  // Officers get out of cruisers that pull up near you while you're on foot (riot vans drop three).
  // They walk you down, they count as eyes on you, and an officer right next to you busts you.
  // A car going fast makes them dive aside; a thrown crate knocks them flat for a few seconds.
  const officers = [], spikes = [];
  const OFFICER_MAX = 6;
  function dropOfficers(car, n) {
    car.dropped = true;
    for (let k = 0; k < n && officers.length < OFFICER_MAX; k++) {
      const a = car.a + (k % 2 ? 1 : -1) * Math.PI / 2;
      officers.push({ x: car.x + Math.cos(a) * 24, y: car.y + Math.sin(a) * 24, vx: 0, vy: 0, a, step: 0, stun: 0, leave: false, lt: 0, spin: Math.random() * TAU, goal: null });
    }
  }
  const officerSpeed = () => Math.min(175, 140 + stars * 5);
  function officerSees(range) {
    const r = range * (buffOn('hoodie') ? 0.6 : 1);
    return officers.some(o => !o.leave && o.stun <= 0 && Math.hypot(o.x - player.x, o.y - player.y) < r && clearLine(o.x, o.y, player.x, player.y));
  }
  function updateOfficers(dt) {
    if (stars >= 2 && !player.car) for (const c of cars) {
      if (c.role !== 'cop' || c.broken || c.dropped || c.block) continue;
      if (Math.hypot(c.x - player.x, c.y - player.y) < 230 && speedOf(c) < 90) dropOfficers(c, c.type === 'riot' ? 3 : 1);
    }
    for (let i = officers.length - 1; i >= 0; i--) {
      const o = officers[i], d = Math.hypot(player.x - o.x, player.y - o.y);
      if (d > 1500 || (o.leave && (o.lt += dt) > 7)) { officers.splice(i, 1); continue; }
      // A car coming through: dive out of the way.
      for (const c of cars) if (!c.broken && speedOf(c) > 120 && Math.abs(c.x - o.x) < 30 && Math.abs(c.y - o.y) < 30 && Math.hypot(c.x - o.x, c.y - o.y) < c.T.wid * 0.6 + 10) {
        o.stun = 2.2; o.vx = -c.vy * 0.4; o.vy = c.vx * 0.4;
      }
      if (o.stun > 0) {
        o.stun -= dt; o.vx *= Math.exp(-4 * dt); o.vy *= Math.exp(-4 * dt);
        o.x += o.vx * dt; o.y += o.vy * dt;
        collideWorld(o, q => [[q.x, q.y]], 7);
        continue;
      }
      let gx, gy, sp = officerSpeed();
      if (o.leave) { gx = o.x + (o.x - player.x); gy = o.y + (o.y - player.y); sp = 80; }
      else if (seen && (d < 260 || clearLine(o.x, o.y, player.x, player.y))) { gx = player.x; gy = player.y; o.goal = null; }
      else {
        // Searching on foot: a widening spiral round where you were last seen.
        if (!o.goal || Math.hypot(o.goal.x - o.x, o.goal.y - o.y) < 20) {
          o.spin += 2.4;
          const r = 40 + evadeT * 18;
          o.goal = { x: clamp(lastSeen.x + Math.cos(o.spin) * r, R, WORLD - R), y: clamp(lastSeen.y + Math.sin(o.spin) * r, R, WORLD - R) };
        }
        gx = o.goal.x; gy = o.goal.y; sp *= 0.7;
      }
      const dx = gx - o.x, dy = gy - o.y, dd = Math.hypot(dx, dy) || 1;
      o.vx = dx / dd * sp; o.vy = dy / dd * sp;
      o.a = Math.atan2(dy, dx);
      o.x += o.vx * dt; o.y += o.vy * dt;
      o.step += dt * 11;
      const before = { x: o.x, y: o.y };
      collideWorld(o, q => [[q.x, q.y]], 7);
      // Walked into a wall: try a new search point next time.
      if (Math.hypot(before.x - o.x, before.y - o.y) > 0.5 && o.goal) o.goal = null;
    }
  }
  const officerNear = r => officers.some(o => !o.leave && o.stun <= 0 && Math.hypot(o.x - player.x, o.y - player.y) < r);

  // At four stars and up, the police throw a roadblock across a junction ahead of you: two
  // cruisers parked across the road and a spike strip before them. Spiked tyres slow the car
  // until a Spray Shop fixes it. Drive round on the sidewalk, or ram the gap between the cruisers.
  function updateRoadblocks(dt) {
    for (let i = spikes.length - 1; i >= 0; i--) {
      const k = spikes[i];
      if ((k.t -= dt) <= 0) { spikes.splice(i, 1); continue; }
      const pc = player.car;
      if (!pc || pc.flat || pc.z > 2) continue;
      const along = k.horiz ? pc.x - k.x : pc.y - k.y, side = k.horiz ? pc.y - k.y : pc.x - k.x;
      if (Math.abs(along) < 12 && Math.abs(side) < k.len / 2) {
        pc.flat = true;
        shake.add(0.3);
        sfx.bad();
        say('Tyres shredded!', 'Your car is slow now: a 🎨 Spray Shop fixes it', 2.2, '#ff8a80');
      }
    }
    for (const c of cars) if (c.block && c.role === 'cop') {
      c.blockT = (c.blockT || 0) + dt;
      if (c.blockT > 9 && Math.hypot(c.x - player.x, c.y - player.y) > 500) c.block = false;
    }
    roadblockT = Math.max(0, roadblockT - dt);
    const pc = player.car;
    if (stars < 4 || !pc || !seen || roadblockT > 0 || speedOf(pc) < 160) return;
    const horiz = Math.abs(pc.vx) > Math.abs(pc.vy), dir = Math.sign(horiz ? pc.vx : pc.vy);
    let i = clamp(Math.round((pc.x - R / 2) / P), 0, N), j = clamp(Math.round((pc.y - R / 2) / P), 0, N);
    // Only on a straight run along a road: the junction two ahead.
    const onRoad = horiz ? Math.abs(pc.y - roadC(j)) < R / 2 : Math.abs(pc.x - roadC(i)) < R / 2;
    if (!onRoad) return;
    let J = null;
    for (let k = 1; k <= 3; k++) {
      const ni = horiz ? i + dir * k : i, nj = horiz ? j : j + dir * k;
      if (ni < 0 || nj < 0 || ni > N || nj > N) break;
      const p = iPos(ni, nj), dd = Math.hypot(p.x - pc.x, p.y - pc.y);
      if (dd > 520) { J = p; break; }
    }
    if (!J) return;
    roadblockT = 30 - stars * 2;
    const ax = horiz ? dir : 0, ay = horiz ? 0 : dir, across = horiz ? Math.PI / 2 : 0;
    for (const off of [-1, 1]) {
      const c = makeCar(stars >= 6 ? 'riot' : 'police', J.x - ax * 30 + (horiz ? 0 : off * 24), J.y - ay * 30 + (horiz ? off * 24 : 0), across + (off < 0 ? Math.PI : 0), 'cop');
      c.block = true; c.blockT = 0; c.nav = null; c.siren = 0;
    }
    spikes.push({ x: J.x - ax * (R / 2 + 60), y: J.y - ay * (R / 2 + 60), horiz, len: R - 6, t: 40 });
    say('Roadblock ahead!', 'Swerve round the spikes or find another way', 1.8, '#ff8a80');
  }
  // The stamina card sits bottom-left (where the car's health card goes when you drive), so it never
  // covers the "Press E" prompts in the middle. Hidden when full and not winded.
  function drawStamina(y) {
    const cap = stamCap(), f = clamp(player.stam / cap, 0, 1);
    if (f > 0.995 && !player.winded) return;
    Gfx.card(ctx, 12, y, 170, 34);
    Gfx.text(ctx, player.winded ? '🫁 Winded' : '🫁 Stamina', 22, y + 11, { size: 11, align: 'left', stroke: null, color: player.winded ? '#ff8a80' : '#cfd8dc' });
    Gfx.bar(ctx, 22, y + 20, 150, 7, f, player.winded ? '#ef5350' : f < 0.25 ? '#ffa726' : '#ffee58');
  }
  // Buffs, stamina, the subway wait and carry prompts.
  function drawG1Hud() {
    let y = (s.bag || []).length || s.gun ? 90 : 58;
    const active = ITEM_IDS.filter(buffOn);
    if (active.length) {
      Gfx.card(ctx, 12, y, 190, 26);
      Gfx.text(ctx, active.map(id => `${ITEMS[id].icon} ${Math.ceil(buffs[id])}s`).join('  '), 22, y + 13, { size: 12, align: 'left', stroke: null, color: '#e1bee7' });
      y += 32;
    }
    if (s.statPts > 0) { Gfx.text(ctx, `📈 ${s.statPts} stat point${s.statPts > 1 ? 's' : ''}: press I`, 22, y + 8, { size: 12, align: 'left', color: '#b388ff' }); y += 22; }
    if (!player.car) drawStamina(H - 46);
    if (metroWait) {
      const why = metroBlock();
      if (why) {
        ctx.font = '700 14px system-ui, sans-serif';
        const t = `🚇 ${why}`, w = ctx.measureText(t).width + 30;
        Gfx.card(ctx, W / 2 - w / 2, 50, w, 30, { fill: 'rgba(60,10,40,0.85)' });
        Gfx.text(ctx, t, W / 2, 65, { size: 14, stroke: null, color: '#f48fb1' });
      }
    }
    if (!player.car && !area) {
      if (carried) Gfx.text(ctx, `G to throw the ${carried.kind}`, W / 2, H - 64, { size: 14, color: '#ffe0b2' });
      else if (props.some(p => p.z <= 0 && Math.hypot(p.x - player.x, p.y - player.y) < 30)) Gfx.text(ctx, 'G to pick it up', W / 2, H - 64, { size: 14, color: '#ffe0b2' });
    }
  }
  function drawSpikes2d(vis) {
    for (const k of spikes) {
      if (!vis(k.x, k.y)) continue;
      ctx.save();
      ctx.translate(k.x, k.y);
      if (!k.horiz) ctx.rotate(Math.PI / 2);
      // The strip lies across the road: along the local y axis.
      ctx.fillStyle = '#263238';
      ctx.fillRect(-5, -k.len / 2, 10, k.len);
      ctx.fillStyle = '#cfd8dc';
      for (let y = -k.len / 2 + 4; y < k.len / 2; y += 8) { ctx.beginPath(); ctx.moveTo(-5, y); ctx.lineTo(-9, y + 3); ctx.lineTo(-5, y + 6); ctx.fill(); ctx.beginPath(); ctx.moveTo(5, y); ctx.lineTo(9, y + 3); ctx.lineTo(5, y + 6); ctx.fill(); }
      ctx.restore();
    }
  }
  const OFFICER_COLOR = '#1a237e';
  function drawOfficers2d(vis) {
    for (const o of officers) if (vis(o.x, o.y)) {
      drawPerson(o.x, o.y, o.a, OFFICER_COLOR, '#f1c27d', o.step, o.stun > 0);
      if (o.stun > 0) Gfx.text(ctx, '💫', o.x, o.y - 16, { size: 11, stroke: null });
      else { ctx.fillStyle = '#ffd54f'; ctx.fillRect(o.x - 1.5, o.y - 1.5, 3, 3); }
    }
  }

  // ---------- The subway, now with rules ----------
  // You can't just duck in mid-chase: no cop (car or foot) within 250 px, and nobody has had eyes on
  // you for 8 seconds. Standing on the platform marker counts down, and the ticket window opens on
  // its own when it's clear. The fare goes up with your stars, and a train only drops two-thirds of
  // them: what's left, they radio ahead and search round the station you got out at.
  const METRO_CLEAN = 8;
  const metroFare = () => METRO_FARE + 40 * stars;
  let metroWait = null;
  function metroBlock() {
    if (!stars) return null;
    if (seen) return 'The police can see you. Break their line of sight first.';
    for (const c of cars) if (c.role === 'cop' && !c.broken && Math.hypot(c.x - player.x, c.y - player.y) < 250) return 'A cruiser is right outside the station.';
    if (officerNear(250)) return 'An officer is on the platform.';
    if (unseenT < METRO_CLEAN) return `Lie low: the platform is being watched (${Math.ceil(METRO_CLEAN - unseenT)} s)`;
    return null;
  }
  function updateMetroWait() {
    if (!metroWait) return;
    if (inMarker !== metroWait || !overlayEl.hidden) { if (inMarker !== metroWait) metroWait = null; return; }
    if (!metroBlock()) { const m = metroWait; metroWait = null; metroPanel(m); }
  }

  // ---------- The subway: real trains ----------
  // A ticket takes you down to the platform: its own area, like a house, so the city waits up top
  // and nothing on the map changes. A three-car train pulls in out of the west tunnel, stops and
  // opens its doors. Walk in through any open door and it chimes, shuts up and pulls out east;
  // you watch the platform, the tunnel lights and then the city slide past the windows, and the
  // next station loads. Nobody on board after two minutes: the doors close and it leaves without
  // you (another one's along soon). The stairs at the back take you up again, fare refunded.
  // The platform's (x, y) is the 3D (x, z), as indoors. The track runs along x, the train heads +x,
  // and the platform is on the train's +y side.
  const PW = 1000, PH = 430;                      // the platform area
  const EDGE = 124;                               // where the platform drops away to the track
  const CAR_L = 300, CAR_GAP = 8, CARS_N = 3;
  const TRAIN_L = CARS_N * CAR_L + (CARS_N - 1) * CAR_GAP;
  const STOP_X = (PW - TRAIN_L) / 2;              // where the back of the train stops
  const DOOR_W = 44, DOOR_AT = [75, 225];         // door openings (centres along each car)
  const WIN_AT = [[14, 47], [103, 147], [153, 197], [253, 286]];
  const SEATS_S = [[8, 53], [97, 203], [247, 292]];
  const WIN0 = 9, WIN1 = 26, ROOF = 29;          // window band and ceiling height inside the cars
  const HALL = 70;                                // the station's ceiling
  const PILLARS = [150, 330, 670, 850], BENCHES = [[120, 220], [780, 880]];
  const OPEN0 = 1500, OPEN1 = 4300;               // the stretch of line that runs in the open air
  const FAR = 1150;                               // how far up the tunnel an arriving train starts
  const T_DUE = 5, T_NEXT = 20, T_COME = 6, T_DOOR = 0.9, T_DWELL = 120, T_BEAT = 2.5, T_VIEW = 6, T_LOAD = 2.4;
  const LINE_COL = '#ec407a';

  const carX = (T, c) => T.x + c * (CAR_L + CAR_GAP);
  function metroDoors(T) { const out = []; for (let c = 0; c < CARS_N; c++) for (const d of DOOR_AT) out.push(carX(T, c) + d); return out; }
  const trainHere = T => T.st !== 'due';
  // Standing inside the train (in the cars or the gangways between them, not the doorway).
  const inTrain = (x, y, A = area) => !!A && A.kind === 'metro' && trainHere(A.tr) && y > 28 && y < 108 && x > A.tr.x + 4 && x < A.tr.x + TRAIN_L - 4;

  function enterPlatform(from, to, fare) {
    const T = 14;
    area = {
      kind: 'metro', from, to, fare, wanted: stars, w: PW, h: PH,
      solids: [wall(0, EDGE, T, PH), wall(PW - T, EDGE, PW, PH), wall(0, PH - T, PW / 2 - 44, PH), wall(PW / 2 + 44, PH - T, PW, PH),
        ...PILLARS.map(x => thing(x - 12, 290, x + 12, 314, '#cfd8dc', '')), ...BENCHES.map(([a, b]) => thing(a, 374, b, 392, '#8d6e63', ''))],
      px: PW / 2, py: PH - 40, a: -Math.PI / 2, walk: 0, t: 0, noise: 0, loot: [],
      tr: { st: 'due', wait: T_DUE, t: 0, x: STOP_X - FAR, v: 0, door: 0, dwell: 0, beat: 0 },
      rects: [], aboard: false, ride: 0, look: 0, view: 150, load: null, missed: 0,
    };
    area.rects = trainRects(area.tr);
    cam3i.ready = false;
    sfx.door();
    say(`🚇 ${from.name}`, `Train to ${to.name} due in ${T_DUE} s`, 2.4, '#f48fb1');
  }

  // Back up the stairs without riding: the ticket's refunded.
  function leavePlatform() {
    const A = area;
    if (!A || A.kind !== 'metro') return;
    area = null;
    s.cash += A.fare;
    player.x = A.from.x; player.y = A.from.y + 46; player.a = Math.PI / 2; player.vx = player.vy = 0;
    cam.x = player.x - W / 2 / cam.z; cam.y = player.y - H / 2 / cam.z;
    cam3.ready = false;
    inMarker = A.from;
    sfx.door();
    say('Back up on the street', `Ticket refunded (${money(A.fare)})`, 2, '#f48fb1');
    persist();
  }

  function finishRide() {
    const A = area;
    area = null;
    arriveMetro(A.to, A.wanted);
  }

  // What you can't walk through: the track (except into the train, through an open door), the
  // train's walls, seats and gangways, and the platform's own walls, pillars and benches.
  function trainRects(T) {
    if (!trainHere(T)) return [{ x1: -1e5, y1: -1e3, x2: 1e5, y2: EDGE }];
    const x0 = T.x, x1 = T.x + TRAIN_L, r = [];
    const R = (a, b, c, d) => r.push({ x1: a, y1: b, x2: c, y2: d });
    R(-1e5, -1e3, x0 + 6, EDGE); R(x1 - 14, -1e3, 1e5, EDGE);     // off either end, and the driver's cab
    R(x0, -1e3, x1, 28);                                          // the far wall
    // The near wall, down to the platform edge, with gaps where the doors stand open.
    if (T.door < 0.75) R(x0, 110, x1, EDGE);
    else {
      let a = x0;
      for (const dx of metroDoors(T)) { R(a, 110, dx - DOOR_W / 2, EDGE); a = dx + DOOR_W / 2; }
      R(a, 110, x1, EDGE);
    }
    for (let c = 0; c < CARS_N; c++) {
      const cx = carX(T, c);
      R(cx + 10, 28, cx + CAR_L - 10, 42);                          // the long bench on the far side
      for (const [a, b] of SEATS_S) R(cx + a, 98, cx + b, 110);    // seats between the doors
      if (c) { R(cx - CAR_GAP - 4, 28, cx + 4, 51); R(cx - CAR_GAP - 4, 87, cx + 4, 110); }   // the gangway from the car behind
    }
    return r;
  }
  function metroSolid(x, y, r) {
    const A = area, hit = b => x > b.x1 - r && x < b.x2 + r && y > b.y1 - r && y < b.y2 + r;
    if (y > EDGE - r && (x < r || x > PW - r || y > PH - r)) return true;
    return A.solids.some(hit) || A.rects.some(hit);
  }

  // Someone in a doorway as the doors shut ends up on whichever side they were leaning.
  function settleDoorway(A) {
    for (const dx of metroDoors(A.tr)) {
      if (Math.abs(A.px - dx) > DOOR_W / 2 + 9 || A.py < 101 || A.py > EDGE + 10) continue;
      A.py = A.py < EDGE ? 100 : EDGE + 12;
      A.px = clamp(A.px, dx - DOOR_W / 2 + 10, dx + DOOR_W / 2 - 10);
    }
  }

  const chime = (hi = true) => { Arcade.tone({ freq: hi ? 988 : 784, dur: 0.22, type: 'sine', vol: 0.05 }); Arcade.tone({ freq: hi ? 784 : 659, dur: 0.3, type: 'sine', vol: 0.05, delay: 0.24 }); };

  function stepTrain(A, dt) {
    const T = A.tr;
    T.t += dt;
    if (T.st === 'due') {
      if ((T.wait -= dt) <= 0) { T.st = 'coming'; T.t = 0; Arcade.tone({ freq: 70, to: 110, dur: 1.4, type: 'sawtooth', vol: 0.03 }); }
    } else if (T.st === 'coming') {
      // Brakes all the way in from the tunnel, and stops with every door on the platform.
      const u = Math.min(1, T.t / T_COME);
      T.x = STOP_X - FAR * (1 - u) * (1 - u);
      T.v = 2 * FAR * (1 - u) / T_COME;
      if (u >= 1) { T.st = 'opening'; T.t = 0; T.v = 0; chime(true); }
    } else if (T.st === 'opening') {
      T.door = Math.min(1, T.t / T_DOOR);
      if (T.door >= 1) { T.st = 'open'; T.t = 0; T.dwell = 0; T.beat = 0; }
    } else if (T.st === 'open') {
      T.dwell += dt;
      const on = inTrain(A.px, A.py, A);
      T.beat = on ? T.beat + dt : 0;
      if ((on && T.beat >= T_BEAT) || T.dwell >= T_DWELL) { T.st = 'closing'; T.t = 0; settleDoorway(A); chime(false); }
    } else if (T.st === 'closing') {
      T.door = Math.max(0, 1 - T.t / T_DOOR);
      if (T.door <= 0) {
        T.st = 'leaving'; T.t = 0; T.v = 0;
        A.aboard = inTrain(A.px, A.py, A);
        A.ride = 0;
        // The view out: the big two-window bay in the middle of whichever car you're in.
        const c = clamp(Math.floor((A.px - T.x) / (CAR_L + CAR_GAP)), 0, CARS_N - 1);
        A.view = c * (CAR_L + CAR_GAP) + 150;
        Arcade.tone({ freq: 90, to: 260, dur: 2.2, type: 'sawtooth', vol: 0.025 });
        if (A.aboard) say('Next stop', A.to.name, 2.4, '#f48fb1');
        else say('The doors closed without you', `Next train in ${T_NEXT} s · the stairs take you back up`, 3, '#ff8a80');
      }
    } else if (T.st === 'leaving') {
      T.v = Math.min(900, T.v + 170 * dt);
      const dx = T.v * dt;
      T.x += dx;
      if (A.aboard) {
        A.px += dx;
        A.ride += dt;
        if (A.ride >= T_VIEW && !A.load) A.load = { t: 0 };
      } else if (T.x > PW + 60) {
        // Gone. The next one's on its way.
        Object.assign(T, { st: 'due', wait: T_NEXT, t: 0, x: STOP_X - FAR, v: 0, door: 0, dwell: 0, beat: 0 });
        A.missed++;
      }
    }
  }

  function updateMetro(dt) {
    const A = area;
    A.t += dt;
    if (A.load) {
      A.load.t += dt;
      A.tr.x += A.tr.v * dt;
      A.px += A.tr.v * dt;
      if (A.load.t >= T_LOAD) finishRide();
      return;
    }
    stepTrain(A, dt);
    A.rects = trainRects(A.tr);
    if (A.aboard && A.tr.st === 'leaving') {
      // On the way: look up and down the car out of the windows (3D), nothing else to do.
      const c = controls(), turn = c.stick ? c.stick.x * c.stick.m : c.x;
      A.look = clamp(A.look + turn * 1.4 * dt, -0.9, 0.9);
      return;
    }
    // Stand clear of the closing doors (whoever's in the doorway was nudged to one side).
    if (A.tr.st !== 'closing') areaWalk(A, dt, metroSolid);
    A.noise = 0;
    // The stairs at the back of the platform.
    if (A.py > PH - 22 && Math.abs(A.px - PW / 2) < 44) leavePlatform();
  }

  // ---------- The subway, drawn ----------

  const mmss = t => { t = Math.max(0, Math.ceil(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  function metroStatus(A) {
    const T = A.tr;
    if (T.st === 'due') return A.missed ? `Next train in ${mmss(T.wait)}` : `Train in ${mmss(T.wait)}`;
    if (T.st === 'coming') return 'Arriving…';
    if (T.st === 'opening') return 'Doors opening';
    if (T.st === 'open') return inTrain(A.px, A.py, A) ? `Doors closing in ${Math.ceil(T_BEAT - T.beat)} s` : `Doors open · leaves in ${mmss(T_DWELL - T.dwell)}`;
    if (T.st === 'closing') return 'Doors closing';
    return A.aboard ? 'On the way' : 'Departed';
  }

  // The buildings beside the open-air stretch: two rows, the same every ride in this place.
  let metroCityCache = null;
  function metroCity() {
    if (metroCityCache) return metroCityCache;
    const r = Gfx.rng(WD.seed + 77), out = [];
    const cols = ['#90a4ae', '#a1887f', '#b0bec5', '#bcaaa4', '#c5cae9', '#ffe0b2', '#b2dfdb', '#d7ccc8', '#cfd8dc', '#f8bbd0'];
    for (const [z0, h0, hr] of [[440, 50, 170], [650, 110, 300]]) {
      for (let x = OPEN0 - 200; x < OPEN1 + 200;) {
        const w = 60 + r() * 110, d = 80 + r() * 140, zz = z0 + r() * 50;
        out.push({ x0: x, x1: x + w, z0: zz, z1: zz + d, h: h0 + r() * hr, col: cols[Math.floor(r() * cols.length)] });
        x += w + 12 + r() * 40;
      }
    }
    return (metroCityCache = out);
  }
  const skyNow = () => {
    const dk = darkness(), kn = dk / 0.6, F0 = THEME.fogDay || [0.6, 0.76, 0.92], F1 = THEME.fogNight || [0.05, 0.07, 0.17];
    return [F0[0] + (F1[0] - F0[0]) * kn, F0[1] + (F1[1] - F0[1]) * kn, F0[2] + (F1[2] - F0[2]) * kn];
  };
  const rgb = c => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;

  // Classic view: the whole platform from above. The train's roof comes off when its doors are
  // open or you're aboard, so you can see in.
  function drawMetro() {
    const A = area, T = A.tr, g = ctx;
    if (A.aboard && T.st === 'leaving') return drawMetroRide2d();
    const z = Math.min(W / (PW + 40), H / (PH + 40));
    g.fillStyle = '#0b0d12';
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(W / 2, H / 2); g.scale(z, z); g.translate(-PW / 2, -PH / 2);
    g.beginPath(); g.rect(0, 0, PW, PH + 30); g.clip();
    // The track: ballast, sleepers and rails, darkening into the tunnel mouths at each end.
    g.fillStyle = '#2b2825'; g.fillRect(0, 14, PW, EDGE - 14);
    g.fillStyle = '#4e342e';
    for (let x = 0; x < PW; x += 20) g.fillRect(x, 53, 6, 32);
    g.fillStyle = '#9e9e9e'; g.fillRect(0, 60, PW, 3); g.fillRect(0, 75, PW, 3);
    for (const [x0, x1] of [[0, 90], [PW, PW - 90]]) {
      const lg = g.createLinearGradient(x0, 0, x1, 0);
      lg.addColorStop(0, 'rgba(0,0,0,0.92)'); lg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = lg; g.fillRect(Math.min(x0, x1), 14, 90, EDGE - 14);
    }
    // The back wall with the station's name on it.
    g.fillStyle = '#e8dcc4'; g.fillRect(0, 0, PW, 14);
    g.fillStyle = LINE_COL; g.fillRect(0, 10, PW, 4);
    Gfx.text(g, A.from.name.toUpperCase(), PW / 2, 6, { size: 9, stroke: null, color: '#37474f' });
    // The platform: tiles, the yellow line, walls, pillars, benches and the stairs up.
    g.fillStyle = '#b0bec5'; g.fillRect(0, EDGE, PW, PH - EDGE);
    g.strokeStyle = 'rgba(0,0,0,0.07)'; g.lineWidth = 1;
    for (let x = 0; x < PW; x += 50) { g.beginPath(); g.moveTo(x, EDGE); g.lineTo(x, PH); g.stroke(); }
    for (let y = EDGE; y < PH; y += 50) { g.beginPath(); g.moveTo(0, y); g.lineTo(PW, y); g.stroke(); }
    g.fillStyle = '#fdd835'; g.fillRect(14, EDGE, PW - 28, 8);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    for (let x = 18; x < PW - 18; x += 8) g.fillRect(x, EDGE + 3, 2, 2);
    g.fillStyle = '#e8dcc4';
    for (const b of A.solids) if (b.wall) g.fillRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
    g.fillStyle = '#9e9e9e'; g.fillRect(PW / 2 - 44, PH - 14, 88, 44);
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    for (let y = PH - 10; y < PH + 30; y += 6) { g.beginPath(); g.moveTo(PW / 2 - 44, y); g.lineTo(PW / 2 + 44, y); g.stroke(); }
    Gfx.text(g, '⬆ EXIT', PW / 2, PH - 30, { size: 11, color: '#eceff1' });
    for (const x of PILLARS) {
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x - 9, 293, 24, 24);
      g.fillStyle = '#cfd8dc'; g.fillRect(x - 12, 290, 24, 24);
      g.fillStyle = LINE_COL; g.fillRect(x - 12, 300, 24, 4);
    }
    for (const [a, b] of BENCHES) { g.fillStyle = '#8d6e63'; Gfx.roundRect(g, a, 374, b - a, 18, 4); g.fill(); g.fillStyle = '#6d4c41'; g.fillRect(a, 386, b - a, 6); }
    if (trainHere(T)) drawTrain2d(A, T);
    if (!(A.aboard && T.st === 'leaving')) {
      drawPerson(A.px, A.py, A.a, '#7c4dff', '#ffe0bd', A.walk, false);
      if (s.gun) drawGunInHand(A.px, A.py, A.a);
    }
    g.restore();
  }

  function drawTrain2d(A, T) {
    const g = ctx, cut = T.door > 0.02 || inTrain(A.px, A.py, A), off = T.door * DOOR_W / 2;
    const glass = (x, y, w, h) => { g.fillStyle = '#4fc3f7'; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(x + 2, y, Math.min(6, w / 4), h); };
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(T.x + 4, 30, TRAIN_L, 90);
    for (let c = 0; c < CARS_N; c++) {
      const cx = carX(T, c);
      if (c) { g.fillStyle = '#263238'; g.fillRect(cx - CAR_GAP, 47, CAR_GAP, 44); }
      g.fillStyle = '#cfd8dc';
      Gfx.roundRect(g, cx, 24, CAR_L, 90, c === CARS_N - 1 ? 12 : 4); g.fill();
      if (cut) {
        // Inside: floor, the blue seats, poles by the doors, and the windows in the walls.
        g.fillStyle = '#90a4ae'; g.fillRect(cx + 4, 28, CAR_L - 8, 82);
        g.fillStyle = '#3949ab';
        g.fillRect(cx + 10, 28, CAR_L - 20, 14);
        for (const [a, b] of SEATS_S) g.fillRect(cx + a, 98, b - a, 12);
        g.fillStyle = '#283593';
        for (let x = cx + 16; x < cx + CAR_L - 16; x += 14) g.fillRect(x, 30, 1.5, 10);
        g.fillStyle = '#eceff1';
        for (const d of DOOR_AT) { g.beginPath(); g.arc(cx + d, 69, 2.2, 0, TAU); g.fill(); }
        for (const [a, b] of WIN_AT) { glass(cx + a, 24, b - a, 4); glass(cx + a, 110, b - a, 4); }
        if (c) { g.fillStyle = '#90a4ae'; g.fillRect(cx - CAR_GAP - 4, 51, CAR_GAP + 8, 36); }
      } else {
        // The roof: air-con, a stripe in the line colour and the window bands down each side.
        g.fillStyle = '#b0bec5'; g.fillRect(cx + 4, 30, CAR_L - 8, 78);
        g.fillStyle = '#78909c'; Gfx.roundRect(g, cx + 90, 50, 120, 38, 6); g.fill();
        g.fillStyle = '#90a4ae'; for (let k = 0; k < 4; k++) g.fillRect(cx + 100 + k * 28, 56, 18, 26);
        for (const [a, b] of WIN_AT) { glass(cx + a, 25, b - a, 4); glass(cx + a, 109, b - a, 4); }
      }
      g.fillStyle = LINE_COL; g.fillRect(cx, 24, CAR_L, 1.5); g.fillRect(cx, 112.5, CAR_L, 1.5);
      // The doors on the platform side: two leaves each, sliding apart.
      for (const d of DOOR_AT) {
        const dx = cx + d;
        if (T.door > 0.3) { g.fillStyle = 'rgba(255,241,118,0.22)'; g.fillRect(dx - DOOR_W / 2, EDGE, DOOR_W, 18); }
        g.fillStyle = '#37474f'; g.fillRect(dx - DOOR_W / 2 - 1, 110, DOOR_W + 2, 2);
        g.fillStyle = '#eceff1';
        g.fillRect(dx - DOOR_W / 2 - off, 112, DOOR_W / 2, 4);
        g.fillRect(dx + off, 112, DOOR_W / 2, 4);
        g.fillStyle = LINE_COL;
        g.fillRect(dx - 1 - off, 112, 1, 4); g.fillRect(dx + off, 112, 1, 4);
      }
    }
    // The driver's end: headlights and the destination board.
    const fx = T.x + TRAIN_L;
    g.fillStyle = '#263238'; g.fillRect(fx - 14, 30, 10, 78);
    g.fillStyle = '#fff59d'; g.fillRect(fx - 3, 34, 3, 10); g.fillRect(fx - 3, 94, 3, 10);
    g.fillStyle = '#ef5350'; g.fillRect(T.x, 34, 2, 8); g.fillRect(T.x, 96, 2, 8);
    if (T.st === 'coming' || T.st === 'leaving') {
      const lg = g.createLinearGradient(fx, 0, fx + 120, 0);
      lg.addColorStop(0, 'rgba(255,245,157,0.35)'); lg.addColorStop(1, 'rgba(255,245,157,0)');
      g.fillStyle = lg; g.fillRect(fx, 30, 120, 78);
    }
  }

  // Classic view, on board: looking out of the side of the car. A simple pinhole camera at your
  // eye, looking across the car at the window side, so the far things slide by slower.
  function drawMetroRide2d() {
    const A = area, T = A.tr, g = ctx, cx = T.x + A.view, F = 600, HZ = 250;
    const sway = Math.sin(time * 9) * Math.min(1.6, T.v / 400);
    const sxOf = (wx, d) => W / 2 + (wx - cx) * F / d;
    const syOf = (h, d) => HZ + sway - (h - 18) * F / d;
    const box = (x0, x1, h0, h1, d, col) => { const a = sxOf(x0, d), b = sxOf(x1, d); if (b < 0 || a > W) return; g.fillStyle = col; g.fillRect(a, syOf(h1, d), b - a, syOf(h0, d) - syOf(h1, d)); };
    const groundQuad = (x0, x1, d0, d1, h, col) => {
      g.fillStyle = col;
      g.beginPath(); g.moveTo(sxOf(x0, d0), syOf(h, d0)); g.lineTo(sxOf(x1, d0), syOf(h, d0)); g.lineTo(sxOf(x1, d1), syOf(h, d1)); g.lineTo(sxOf(x0, d1), syOf(h, d1)); g.fill();
    };
    const dz = z => Math.max(4, z - 60);       // the camera stands at z = 60 in the car
    const lo = cx - 1200, hi = cx + 1200;
    // Outside, far to near.
    const dk = darkness(), sky = skyNow();
    const outdoors = cx > OPEN0 - 300 && cx < OPEN1 + 300;
    g.fillStyle = outdoors ? rgb(sky) : '#07080b';
    g.fillRect(0, 0, W, H);
    if (outdoors) {
      groundQuad(Math.max(lo, OPEN0), Math.min(hi, OPEN1), dz(EDGE + 14), 3000, -14, THEME.park);
      groundQuad(Math.max(lo, OPEN0), Math.min(hi, OPEN1), dz(300), dz(380), -13.6, THEME.road);
      const city = metroCity().filter(b => b.x1 > lo && b.x0 < hi).sort((a, b) => b.z0 - a.z0);
      for (const b of city) {
        const d = dz(b.z0);
        box(b.x0, b.x1, -14, -14 + b.h, d, b.col);
        g.fillStyle = dk > 0.25 ? 'rgba(255,233,168,0.85)' : 'rgba(120,150,180,0.55)';
        for (let wy = -6; wy < -14 + b.h - 10; wy += 18) for (let wx = b.x0 + 8; wx < b.x1 - 10; wx += 16) {
          const a = sxOf(wx, d), y0 = syOf(wy + 9, d);
          if (a > -10 && a < W + 10) g.fillRect(a, y0, 8 * F / d, 9 * F / d);
        }
      }
      if (dk > 0.25) { g.fillStyle = `rgba(10,14,40,${(dk - 0.25) * 0.9})`; g.fillRect(0, 0, W, H); }
      for (let x = Math.floor(lo / 180) * 180; x < hi; x += 180) if (x > OPEN0 && x < OPEN1) { box(x, x + 2, -14, 20, dz(295), '#546e7a'); box(x - 4, x + 6, 18, 21, dz(295), dk > 0.25 ? '#fff59d' : '#cfd8dc'); }
      for (let x = Math.floor(lo / 40) * 40; x < hi; x += 40) if (x > OPEN0 && x < OPEN1) box(x, x + 2, -14, -2, dz(150), '#795548');
      box(Math.max(lo, OPEN0), Math.min(hi, OPEN1), -5, -4, dz(150), '#8d6e63');
      for (let x = Math.floor(lo / 300) * 300; x < hi; x += 300) if (x > OPEN0 && x < OPEN1) box(x, x + 3, -12, 46, dz(EDGE + 6), '#455a64');
    }
    // The tunnels: dark walls and lamps going past (stretched into streaks at speed).
    const streak = Math.min(60, T.v * 0.05);
    for (const [a, b] of [[-3000, 0], [PW, OPEN0], [OPEN1, 9000]]) {
      if (b < lo || a > hi) continue;
      box(Math.max(a, lo), Math.min(b, hi), -16, HALL + 20, dz(EDGE), '#1c1f26');
      for (let x = Math.ceil(Math.max(a, lo) / 110) * 110; x < Math.min(b, hi); x += 110) {
        const sx = sxOf(x, dz(EDGE)), sy = syOf(32, dz(EDGE));
        g.fillStyle = 'rgba(255,224,130,0.9)'; g.fillRect(sx - streak, sy, 16 * F / dz(EDGE) + streak, 3 * F / dz(EDGE));
      }
    }
    // The platform you just left, across the way.
    if (hi > 0 && lo < PW) {
      box(0, PW, -1, HALL, dz(PH - 14), '#e8dcc4');
      box(0, PW, 34, 38, dz(PH - 14), LINE_COL);
      for (const sx of [250, 750]) { box(sx - 110, sx + 110, 40, 54, dz(PH - 14), '#263238'); const q = sxOf(sx, dz(PH - 14)); if (q > -200 && q < W + 200) Gfx.text(g, A.from.name, q, syOf(47, dz(PH - 14)), { size: 18, stroke: null, color: '#fff' }); }
      groundQuad(Math.max(lo, 14), Math.min(hi, PW - 14), dz(EDGE), dz(PH - 14), 0, '#b0bec5');
      groundQuad(Math.max(lo, 14), Math.min(hi, PW - 14), dz(EDGE), dz(EDGE + 8), 0.1, '#fdd835');
      for (const [a, b] of BENCHES) box(a, b, 0, 8, dz(374), '#8d6e63');
      for (const x of PILLARS) { box(x - 12, x + 12, 0, HALL, dz(290), '#cfd8dc'); box(x - 12, x + 12, 34, 38, dz(290), LINE_COL); }
      box(Math.max(lo, 0), Math.min(hi, PW), -16, 0, dz(EDGE), '#9e9e9e');
    }
    // The car you're in: the wall with its windows cut out, the seats, the ceiling and its lights.
    const D = 50, k = F / D;
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    for (let c = 0; c < CARS_N; c++) {
      const base = carX(T, c);
      for (const [a, b] of WIN_AT) g.rect(sxOf(base + a, D), syOf(WIN1, D), (b - a) * k, (WIN1 - WIN0) * k);
      for (const d of DOOR_AT) for (const s0 of [-DOOR_W / 2 + 3, 3]) g.rect(sxOf(base + d + s0, D), syOf(WIN1 - 1, D), 16 * k, (WIN1 - WIN0 - 2) * k);
    }
    g.fillStyle = '#dfe4e8';
    g.fill('evenodd');
    g.restore();
    g.fillStyle = 'rgba(144,202,249,0.14)';
    for (let c = 0; c < CARS_N; c++) for (const [a, b] of WIN_AT) g.fillRect(sxOf(carX(T, c) + a, D), syOf(WIN1, D), (b - a) * k, (WIN1 - WIN0) * k);
    for (let c = 0; c < CARS_N; c++) {
      const base = carX(T, c);
      for (const d of DOOR_AT) {
        // The doors: a darker frame and the line-colour edge where the two leaves meet.
        const a = sxOf(base + d - DOOR_W / 2, D);
        g.strokeStyle = '#90a4ae'; g.lineWidth = 4; g.strokeRect(a, syOf(WIN1 + 2, D), DOOR_W * k, (WIN1 + 2) * k);
        g.fillStyle = LINE_COL; g.fillRect(sxOf(base + d, D) - 2, syOf(WIN1 + 2, D), 4, (WIN1 + 2) * k);
      }
      for (const [a, b] of SEATS_S) {
        g.fillStyle = '#283593'; g.fillRect(sxOf(base + a, D), syOf(15, D), (b - a) * k, 7 * k);
        g.fillStyle = '#3949ab'; g.fillRect(sxOf(base + a, 46), syOf(8, 46), (b - a) * F / 46, 3 * F / 46);
      }
    }
    g.fillStyle = '#eceff1'; g.fillRect(0, 0, W, syOf(ROOF, D));
    g.fillStyle = 'rgba(255,253,231,0.95)'; g.fillRect(0, syOf(ROOF, D) - 10, W, 6);
    g.fillStyle = '#b0bec5'; g.fillRect(0, syOf(ROOF - 1.5, 33), W, 5);
    g.fillStyle = '#78909c'; g.fillRect(0, syOf(0, 38), W, H);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, syOf(0, 38), W, 6);
  }

  // The platform and the ride in 3D. Built once (the same station layout everywhere; the city
  // beside the line takes this place's colours), then the train is drawn where it is.
  let metro3d = null;
  function buildMetro3d() {
    const B3 = GL3D.box, C = hex, st = [], cap = [], win = [], tr = [], roof = [], glass = [], leaf = [], leafGlass = [];
    const X0 = -1600, X1 = OPEN1 + 1400, dark = C('#2a2d33'), tile = C('#e8dcc4'), line = C(LINE_COL), lamp = C('#ffe082');
    // The track.
    B3(st, X0, -16, 14, X1, -12, EDGE, C('#3a3632'), { skip: 'b' });
    for (let x = X0; x < X1; x += 20) B3(st, x, -12.4, 53, x + 6, -11.6, 85, C('#5d4037'), { skip: 'b' });
    for (const z of [61, 76]) B3(st, X0, -12, z, X1, -10.5, z + 2, C('#b0bec5'), { skip: 'b' });
    // Walls either side of the track: tiles along the platform, bare concrete in the tunnels,
    // a low wall and open air along the open stretch.
    B3(st, 0, -16, 0, PW, HALL, 14, tile, { skip: 'b' });
    B3(st, 0, -12, 13.8, PW, 6, 14.2, C('#455a64'), { skip: 'nb' });
    B3(st, 0, 34, 13.8, PW, 38, 14.3, line, { skip: 'nb' });
    for (const sx of [250, 750]) B3(st, sx - 110, 40, 13.8, sx + 110, 54, 14.8, C('#263238'), { skip: 'nb' });
    for (const [a, col] of [[30, '#ff7043'], [400, '#26c6da'], [530, '#ffca28'], [890, '#7e57c2']]) B3(st, a, 10, 13.8, a + 70, 30, 14.5, C(col), { skip: 'nb' });
    for (const [a, b] of [[X0, 0], [PW, OPEN0], [OPEN1, X1]]) {
      B3(st, a, -16, 0, b, HALL + 20, 14, dark, { skip: 'b' });
      B3(st, a, -16, EDGE, b, HALL + 20, EDGE + 14, dark, { skip: 'b' });
      for (let x = Math.ceil(a / 110) * 110; x < b - 16; x += 110) {
        B3(st, x, 30, 14, x + 16, 33, 14.6, lamp, { glow: true, skip: 'nb' });
        B3(st, x, 30, EDGE - 0.6, x + 16, 33, EDGE, lamp, { glow: true, skip: 'sb' });
      }
    }
    B3(st, OPEN0, -16, 0, OPEN1, 10, 14, C('#78909c'), { skip: 'b' });
    for (const x of [0, PW, OPEN0, OPEN1]) B3(st, x - 14, 36, 0, x, HALL + 20, EDGE + (x === 0 || x === PW ? 0 : 14), C('#37474f'));
    // The platform.
    for (let x = 14; x < PW - 14; x += 50) for (let z = EDGE + 8; z < PH - 14; z += 50) {
      const k = 0.95 + ((x * 7 + z * 3) % 5) * 0.012;
      B3(st, x, -1, z, Math.min(PW - 14, x + 50), 0, Math.min(PH - 14, z + 50), mulCol(C('#b0bec5'), k), { skip: 'bnsew' });
    }
    B3(st, 14, -1, EDGE, PW - 14, 0.2, EDGE + 8, C('#fdd835'), { skip: 'b' });
    B3(st, 14, -12, EDGE - 0.4, PW - 14, -1, EDGE, C('#9e9e9e'), { skip: 'bt' });
    B3(st, 0, -1, EDGE, 14, HALL, PH, tile, { skip: 'b' });
    B3(st, PW - 14, -1, EDGE, PW, HALL, PH, tile, { skip: 'b' });
    B3(st, 0, -1, PH - 14, PW / 2 - 44, 12, PH, tile, { skip: 'b' });
    B3(st, PW / 2 + 44, -1, PH - 14, PW, 12, PH, tile, { skip: 'b' });
    for (let k = 0; k < 8; k++) B3(st, PW / 2 - 44, -1, PH - 14 + k * 8, PW / 2 + 44, k * 4 + 3, PH - 6 + k * 8, C('#9e9e9e'));
    for (const x of PILLARS) { B3(st, x - 12, 0, 290, x + 12, HALL, 314, C('#cfd8dc'), { skip: 'b' }); B3(st, x - 12.4, 34, 289.6, x + 12.4, 38, 314.4, line, { skip: 'b' }); }
    for (const [a, b] of BENCHES) { B3(st, a, 0, 374, b, 8, 392, C('#8d6e63')); B3(st, a, 8, 386, b, 16, 392, C('#6d4c41')); }
    // Overhead (only drawn for the ride, so the chase camera can see in from above): the ceilings,
    // the platform's far wall at full height with the station's name, and the lights.
    B3(cap, 0, 12, PH - 14, PW / 2 - 44, HALL, PH, tile, { skip: 'b' });
    B3(cap, PW / 2 + 44, 12, PH - 14, PW, HALL, PH, tile, { skip: 'b' });
    B3(cap, PW / 2 - 44, 30, PH - 14, PW / 2 + 44, HALL, PH, tile, { skip: 'b' });
    B3(cap, 0, 34, PH - 14.3, PW, 38, PH - 14, line, { skip: 'sb' });
    for (const sx of [250, 750]) B3(cap, sx - 110, 40, PH - 14.8, sx + 110, 54, PH - 14, C('#263238'), { skip: 'sb' });
    B3(cap, 0, HALL, 0, PW, HALL + 4, PH, C('#cfd8dc'));
    for (let x = 40; x < PW - 40; x += 120) B3(cap, x, HALL - 1, 200, x + 70, HALL, 208, C('#fffde7'), { glow: true, skip: 't' });
    for (const [a, b] of [[X0, 0], [PW, OPEN0], [OPEN1, X1]]) B3(cap, a, HALL + 20, 0, b, HALL + 24, EDGE + 14, dark);
    // Beside the open stretch: grass, a fence, a road with street lights, and the city.
    B3(st, OPEN0, -18, EDGE + 14, OPEN1, -14, 2400, C(THEME.park), { skip: 'b' });
    B3(st, OPEN0, -18, EDGE, OPEN1, -14, EDGE + 14, C(THEME.park), { skip: 'b' });
    for (let x = OPEN0; x < OPEN1; x += 40) B3(st, x, -14, 149, x + 2, -2, 151, C('#795548'));
    B3(st, OPEN0, -5, 149.5, OPEN1, -4, 150.5, C('#8d6e63'));
    for (let x = OPEN0; x < OPEN1; x += 300) { B3(st, x, -12, EDGE + 4, x + 3, 46, EDGE + 7, C('#455a64')); B3(st, x, 42, 50, x + 3, 45, EDGE + 7, C('#455a64')); }
    B3(st, OPEN0, -14, 300, OPEN1, -13.6, 380, C(THEME.road), { skip: 'b' });
    for (let x = OPEN0; x < OPEN1; x += 60) B3(st, x, -13.6, 339, x + 28, -13.4, 341, C(THEME.line), { skip: 'b' });
    B3(st, OPEN0, -14, 380, OPEN1, -12.5, 410, C(THEME.walk), { skip: 'b' });
    for (let x = OPEN0 + 60; x < OPEN1; x += 180) { B3(st, x, -14, 294, x + 2, 20, 296, C('#546e7a')); B3(win, x - 4, 18, 293, x + 6, 21, 299, lamp, { glow: true }); }
    for (const b of metroCity()) {
      B3(st, b.x0, -14, b.z0, b.x1, -14 + b.h, b.z1, C(b.col), { skip: 'b' });
      for (let wy = -6; wy < -14 + b.h - 10; wy += 18) for (let wx = b.x0 + 8; wx < b.x1 - 10; wx += 16) B3(win, wx, wy, b.z0 - 0.5, wx + 8, wy + 9, b.z0, C('#ffe9a8'), { glow: true, skip: 'tbesw' });
    }

    // The train, three cars long, built from x = 0 (its back) and drawn at its position.
    const body = C('#cfd8dc'), seat = C('#3949ab'), steel = C('#b0bec5');
    for (let c = 0; c < CARS_N; c++) {
      const cx = c * (CAR_L + CAR_GAP), first = c === 0, last = c === CARS_N - 1;
      B3(tr, cx, -6, 24, cx + CAR_L, 0, 114, C('#546e7a'));
      B3(tr, cx + 4, 0, 28, cx + CAR_L - 4, 0.2, 110, C('#90a4ae'), { skip: 'bnsew' });
      B3(tr, cx + 20, -11, 34, cx + CAR_L - 20, -6, 104, C('#263238'));
      for (const b of [cx + 40, cx + CAR_L - 40]) B3(tr, b - 24, -12, 52, b + 24, -7, 86, C('#1b1b1b'));
      // Both long sides: panels below and above the windows, piers between them, door frames.
      for (const [z0, z1, near] of [[110, 114, true], [24, 28, false]]) {
        for (const [a, b] of [[0, 53], [97, 203], [247, CAR_L]]) {
          B3(tr, cx + a, 0, z0, cx + b, WIN0, z1, body);
          B3(tr, cx + a, WIN1, z0, cx + b, ROOF + 4, z1, body);
          let pos = a;
          for (const [wa, wb] of WIN_AT) if (wa >= a && wb <= b) { if (wa > pos) B3(tr, cx + pos, WIN0, z0, cx + wa, WIN1, z1, body); B3(glass, cx + wa, WIN0, (z0 + z1) / 2 - 0.3, cx + wb, WIN1, (z0 + z1) / 2 + 0.3, C('#90caf9')); pos = wb; }
          if (b > pos) B3(tr, cx + pos, WIN0, z0, cx + b, WIN1, z1, body);
        }
        for (const d of DOOR_AT) {
          B3(tr, cx + d - DOOR_W / 2, 23, z0, cx + d + DOOR_W / 2, ROOF + 4, z1, body);
          if (!near) {
            // The far side's doors stay shut (the platform's on the other side).
            B3(tr, cx + d - DOOR_W / 2, 0, z0, cx + d + DOOR_W / 2, 12, z1, steel);
            for (const sx of [-DOOR_W / 2, -3, 3, DOOR_W / 2 - 3]) B3(tr, cx + d + sx, 12, z0, cx + d + sx + 3, 23, z1, steel);
            B3(glass, cx + d - DOOR_W / 2 + 3, 12, 25.7, cx + d - 3, 23, 26.3, C('#90caf9'));
            B3(glass, cx + d + 3, 12, 25.7, cx + d + DOOR_W / 2 - 3, 23, 26.3, C('#90caf9'));
          }
        }
        B3(tr, cx, 4, near ? 114 : 23.4, cx + CAR_L, 7, near ? 114.6 : 24, line, { skip: near ? 'n' : 's' });
      }
      // Ends: a gangway through to the next car, or the closed back and the driver's cab.
      for (const [e0, e1, open] of [[cx, cx + 4, !first], [cx + CAR_L - 4, cx + CAR_L, !last]]) {
        if (open) { B3(tr, e0, 0, 28, e1, ROOF + 4, 51, body); B3(tr, e0, 0, 87, e1, ROOF + 4, 110, body); B3(tr, e0, 24, 51, e1, ROOF + 4, 87, body); }
        else B3(tr, e0, -6, 24, e1, ROOF + 4, 114, body);
      }
      if (!last) {
        const gx = cx + CAR_L;
        B3(tr, gx, 0, 47, gx + CAR_GAP, 26, 51, C('#263238')); B3(tr, gx, 0, 87, gx + CAR_GAP, 26, 91, C('#263238'));
        B3(tr, gx, 24, 47, gx + CAR_GAP, 28, 91, C('#263238')); B3(tr, gx, -1, 51, gx + CAR_GAP, 0, 87, C('#546e7a'));
      }
      // Seats, poles and rails.
      B3(tr, cx + 10, 0, 28, cx + CAR_L - 10, 8, 42, seat);
      B3(tr, cx + 10, 8, 28, cx + CAR_L - 10, 16, 31, mulCol(seat, 0.8));
      for (const [a, b] of SEATS_S) { B3(tr, cx + a, 0, 98, cx + b, 8, 110, seat); B3(tr, cx + a, 8, 107, cx + b, 14, 110, mulCol(seat, 0.8)); }
      for (const d of DOOR_AT) B3(tr, cx + d - 0.8, 0, 68.2, cx + d + 0.8, ROOF, 69.8, steel);
      for (const z of [45, 93]) B3(tr, cx + 10, ROOF - 2, z - 0.5, cx + CAR_L - 10, ROOF - 1.2, z + 0.5, steel);
      // The roof (left off when you're looking in from above), with the ceiling lights under it.
      B3(roof, cx, ROOF, 24, cx + CAR_L, ROOF + 4.5, 114, C('#b0bec5'));
      B3(roof, cx + 90, ROOF + 4.5, 50, cx + 210, ROOF + 9, 88, C('#78909c'));
      B3(roof, cx + 4, ROOF - 0.4, 28, cx + CAR_L - 4, ROOF, 110, C('#eceff1'), { skip: 't' });
      B3(roof, cx + 20, ROOF - 0.8, 64, cx + CAR_L - 20, ROOF - 0.4, 74, C('#fffde7'), { glow: true, skip: 't' });
    }
    const TL = TRAIN_L;
    B3(tr, TL - 14, 0, 28, TL - 12, ROOF, 110, C('#37474f'));
    B3(tr, TL, -6, 26, TL + 8, ROOF + 2, 112, body);
    B3(tr, TL + 8, 12, 34, TL + 8.6, 25, 104, C('#263238'), { skip: 'w' });
    B3(tr, TL + 8, 26, 46, TL + 8.8, 29, 92, C('#ffab40'), { glow: true, skip: 'w' });
    for (const z of [34, 94]) B3(tr, TL + 8, 3, z, TL + 8.6, 7, z + 10, C('#fffde7'), { glow: true, skip: 'w' });
    for (const z of [32, 98]) B3(tr, -0.6, 4, z, 0, 8, z + 8, C('#ff1744'), { glow: true, skip: 'e' });
    // One door leaf (22 wide): a frame round a window, drawn at each door, slid open or shut.
    B3(leaf, 0, 0, 0, 22, 12, 2, body); B3(leaf, 0, 21, 0, 22, 23, 2, body);
    B3(leaf, 0, 12, 0, 3, 21, 2, body); B3(leaf, 19, 12, 0, 22, 21, 2, body);
    B3(leaf, 0, 4, 2, 22, 7, 2.3, line, { skip: 'n' });
    B3(leafGlass, 3, 12, 0.7, 19, 21, 1.3, C('#90caf9'));
    const m = a => G3.mesh(a);
    return { st: m(st), cap: m(cap), win: m(win), tr: m(tr), roof: m(roof), glass: m(glass), leaf: m(leaf), leafGlass: m(leafGlass) };
  }

  function renderMetro3d(dt) {
    const A = area, T = A.tr, gl = G3.gl;
    if (!metro3d) metro3d = buildMetro3d();
    const M = metro3d, ride = A.aboard && T.st === 'leaving';
    let ex, ey, ez, lx, ly, lz, fov;
    if (ride) {
      // Standing in the aisle, looking out of the platform-side windows (A / D look along the car).
      ex = T.x + A.view; ey = 19; ez = 58; fov = 0.95;
      lx = ex + Math.sin(A.look) * 100; lz = ez + Math.cos(A.look) * 100; ly = 19.5;
    } else {
      if (!cam3i.ready) { cam3i.a = A.a; cam3i.ready = true; }
      cam3i.a += angDiff(A.a, cam3i.a) * (1 - Math.exp(-5 * dt));
      const ca = cam3i.a;
      ex = clamp(A.px - Math.cos(ca) * 80, 18, PW - 18); ez = clamp(A.py - Math.sin(ca) * 80, 30, PH + 40); ey = 92;
      lx = A.px + Math.cos(ca) * 40; lz = A.py + Math.sin(ca) * 40; ly = 6; fov = 1.15;
    }
    const yaw = Math.atan2(lx - ex, -(lz - ez)), pitch = Math.atan2(ly - ey, Math.hypot(lx - ex, lz - ez));
    // Underground it's lamp-lit; along the open stretch the sky and the light follow the clock.
    const k = clamp((ex - OPEN0 + 60) / 160, 0, 1) * clamp((OPEN1 - ex + 60) / 160, 0, 1), dk = darkness(), sky = skyNow(), deep = [0.03, 0.035, 0.05];
    const fog = deep.map((v, i) => v + (sky[i] - v) * k);
    const outLight = 1 - dk * 1.1 * k;
    G3.begin(fov, 2, 3200, fog, k > 0 ? 500 : 1200, k > 0 ? 1600 : 3000, outLight);
    G3.camera(ex, ey, ez, yaw, pitch);
    M4.mul(PV, G3.proj, G3.view);
    Object.assign(view3, { ex, ez, ca: Math.atan2(lz - ez, lx - ex), f: 1 / Math.tan(fov / 2) });
    G3.bindTexture(null);
    G3.draw(M.st);
    if (ride) G3.draw(M.cap);
    // Windows in the city: lit at night, glassy by day.
    G3.tint(0.42, 0.56, 0.7, 0.85 * (1 - clamp(dk / 0.3, 0, 1)));
    G3.draw(M.win);
    G3.tint(0, 0, 0, 0);
    gl.uniform1f(G3.u.light, 1);           // the train has its own lights
    const leaves = [];
    if (trainHere(T)) {
      M4.trs(model, T.x, 0, 0, 0);
      G3.draw(M.tr, model);
      if (ride || !inTrain(A.px, A.py, A)) G3.draw(M.roof, model);
      const off = T.door * DOOR_W / 2;
      for (const dx of metroDoors(T)) for (const x of [dx - DOOR_W / 2 - off, dx + off]) leaves.push(x);
      for (const x of leaves) { M4.trs(model, x, 0, 112.5, 0); G3.draw(M.leaf, model); }
    }
    if (!ride) drawPerson3d(A.px, A.py, A.a, '#7c4dff', '#ffe0bd', A.walk, false, 0);
    // Glass last, see-through.
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    G3.alpha(0.22);
    if (trainHere(T)) {
      M4.trs(model, T.x, 0, 0, 0);
      G3.draw(M.glass, model);
      for (const x of leaves) { M4.trs(model, x, 0, 112.5, 0); G3.draw(M.leafGlass, model); }
    }
    G3.alpha(1);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.uniform1f(G3.u.light, outLight);
  }

  // Names on the station signs, and a nudge toward the nearest open door.
  function drawMetroLabels3d() {
    const A = area, T = A.tr, ride = A.aboard && T.st === 'leaving';
    for (const [sx, z] of ride ? [[250, PH - 15], [750, PH - 15]] : [[250, 15], [750, 15]]) {
      const q = project(sx, 47, z);
      if (q && q.x > -300 && q.x < W + 300) Gfx.text(ctx, A.from.name, q.x, q.y, { size: clamp(2600 / q.w, 9, 30), stroke: null, color: '#ffffff' });
    }
    if (!ride && T.st === 'open' && !inTrain(A.px, A.py, A)) {
      const dx = metroDoors(T).sort((a, b) => Math.abs(a - A.px) - Math.abs(b - A.px))[0], q = project(dx, 30, 116);
      if (q) Gfx.text(ctx, '⬆ Board', q.x, q.y - Math.sin(time * 5) * 3, { size: 15, color: '#fff59d' });
    }
  }

  function drawMetroHud() {
    const A = area, T = A.tr, ride = A.aboard && T.st === 'leaving';
    if (A.load) return drawMetroLoading(A);
    if (ride) {
      Gfx.card(ctx, 12, 12, 300, 40);
      Gfx.text(ctx, `🚇 Next stop: ${A.to.name}`, 24, 32, { size: 15, align: 'left', stroke: null, color: '#f8bbd0' });
      if (view3d) Gfx.text(ctx, 'A / D to look along the car', W / 2, H - 24, { size: 12, color: '#cfd8dc', width: 3 });
    } else {
      Gfx.card(ctx, 12, 12, 280, 40);
      Gfx.text(ctx, `🚇 ${A.from.name} · ${money(s.cash)}`, 24, 32, { size: 15, align: 'left', stroke: null, color: '#fff' });
      // The departures board.
      Gfx.card(ctx, W - 312, 12, 300, 56, { fill: 'rgba(12,14,20,0.88)' });
      Gfx.text(ctx, `→ ${A.to.name}`, W - 298, 30, { size: 15, align: 'left', stroke: null, color: '#ffb74d' });
      Gfx.text(ctx, metroStatus(A), W - 298, 52, { size: 13, align: 'left', stroke: null, color: T.st === 'open' && T.dwell > T_DWELL - 15 ? '#ff8a80' : '#fff3e0' });
      const tip = T.st === 'open' || T.st === 'opening' ? (inTrain(A.px, A.py, A) ? 'On board: stay inside and the doors close' : 'Walk in through an open door to board')
        : T.st === 'closing' ? 'Stand clear of the doors' : 'Wait behind the yellow line · the stairs (bottom) go back up, fare refunded';
      Gfx.card(ctx, 12, H - 52, 460, 40);
      Gfx.text(ctx, tip, 24, H - 32, { size: 13, align: 'left', stroke: null, color: '#cfd8dc' });
      if (stars) Gfx.text(ctx, `🤫 ${'★'.repeat(stars)} · nobody saw you come down. A ride shakes most of it.`, W / 2, 86, { size: 14, color: '#80deea' });
      drawStamina(H - 92);
    }
    if (banner) {
      ctx.globalAlpha = clamp(banner.t / 0.4, 0, 1);
      Gfx.text(ctx, banner.text, W / 2, H / 2 - 120, { size: 28, color: banner.color, width: 6 });
      if (banner.sub) Gfx.text(ctx, banner.sub, W / 2, H / 2 - 90, { size: 14, width: 4 });
      ctx.globalAlpha = 1;
    }
    // Fading to the loading screen as the ride ends.
    if (ride && A.ride > T_VIEW - 0.5) { ctx.fillStyle = `rgba(8,9,16,${clamp((A.ride - (T_VIEW - 0.5)) / 0.5, 0, 1)})`; ctx.fillRect(0, 0, W, H); }
  }

  // Between stations: the line, where you are on it, and the station coming up.
  function drawMetroLoading(A) {
    const g = ctx, u = clamp(A.load.t / T_LOAD, 0, 1);
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0d1020'); bg.addColorStop(1, '#1c0d1a');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    Gfx.text(g, '🚇', W / 2, 120, { size: 54, stroke: null });
    Gfx.text(g, 'NEXT STOP', W / 2, 186, { size: 14, stroke: null, color: '#f48fb1' });
    Gfx.text(g, A.to.name, W / 2, 222, { size: 34, color: '#ffffff', width: 5 });
    const x0 = 200, x1 = W - 200, y = 300;
    g.fillStyle = LINE_COL; g.fillRect(x0, y - 4, x1 - x0, 8);
    for (const [x, name] of [[x0, A.from.name], [x1, A.to.name]]) {
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 11, 0, TAU); g.fill();
      g.fillStyle = LINE_COL; g.beginPath(); g.arc(x, y, 6, 0, TAU); g.fill();
      Gfx.text(g, name, x, y + 32, { size: 13, stroke: null, color: '#cfd8dc' });
    }
    const tx = x0 + (x1 - x0) * (0.12 + 0.88 * u);
    g.fillStyle = '#eceff1'; Gfx.roundRect(g, tx - 22, y - 10, 44, 20, 6); g.fill();
    g.fillStyle = '#4fc3f7'; for (let k = 0; k < 3; k++) g.fillRect(tx - 16 + k * 12, y - 6, 8, 6);
    Gfx.bar(g, W / 2 - 160, 400, 320, 8, u, '#f48fb1');
    Gfx.text(g, A.wanted ? (Math.floor(A.wanted / 3) ? 'The police will be watching the next station' : 'Nobody followed you down') : 'Mind the gap', W / 2, 432, { size: 13, stroke: null, color: '#90a4ae' });
    g.fillStyle = `rgba(8,9,16,${1 - clamp(A.load.t / 0.35, 0, 1)})`;
    g.fillRect(0, 0, W, H);
  }

  // ---------- Pockets: consumables, buffs and the stats sheet ----------
  const ITEM_FLAVOR = {
    soda: 'Fizzes you into a blur of sneakers.', foam: 'Spray the tyres: they hug corners like koalas.', shake: 'One gulp and you become a walking forklift.',
    bandage: 'Slap it on the bumper: dents and flats, fixed.', scanner: 'Listen in: the search ends sooner.', hoodie: 'Hood up: officers on foot barely notice you.',
  };
  const ITEMS = {
    soda: { icon: '🥤', name: 'Turbo Soda', what: 'Run 40% faster for 30 s', t: 30 },
    foam: { icon: '🧴', name: 'Grip Foam', what: 'Your car is faster and grippier for 40 s', t: 40 },
    shake: { icon: '🥛', name: 'Power Shake', what: '+3 Strength for 45 s: throw things much farther', t: 45 },
    bandage: { icon: '🩹', name: 'Fix-It Patch', what: 'Fully repairs the car you\'re in, flat tyres too', t: 0 },
    scanner: { icon: '📻', name: 'Burner Scanner', what: 'The police search ends 40% sooner, for 60 s', t: 60 },
    hoodie: { icon: '🧥', name: 'Grey Hoodie', what: 'Foot officers see you from much closer, for 45 s', t: 45 },
  };
  const ITEM_IDS = Object.keys(ITEMS);
  const STATS = [
    { id: 'speed', icon: '👟', name: 'Speed', what: lv => `Run ${lv * 6}% faster` },
    { id: 'strength', icon: '💪', name: 'Strength', what: lv => `Throw ${lv * 20}% farther; heavy crates slow you less` },
    { id: 'stamina', icon: '🫁', name: 'Stamina', what: lv => `Sprint ${lv * 30}% longer` },
    { id: 'toughness', icon: '🦺', name: 'Toughness', what: lv => `Takes ${(lv * 0.3).toFixed(1)} s longer to get busted` },
  ];
  const STAT_MAX = 5;
  // Dot's rep: each level is a stat point.
  const REP_LEVELS = [3, 7, 12, 18, 25, 33, 42, 52, 63, 75, 90, 110, 135, 165, 200, 240, 285, 335, 390, 450];
  const repLevel = () => REP_LEVELS.filter(n => (s.rep || 0) >= n).length;
  const buffs = {};
  const buffOn = id => (buffs[id] || 0) > 0;
  const stat = id => (s.stats && s.stats[id]) || 0;
  const strength = () => stat('strength') + (buffOn('shake') ? 3 : 0);
  const stamCap = () => 100 * (1 + stat('stamina') * 0.3);
  function giveItem(id, n = 1) { s.inv[id] = (s.inv[id] || 0) + n; }
  function useItem(id) {
    if (!(s.inv[id] > 0)) return false;
    const it = ITEMS[id];
    if (id === 'bandage') {
      const c = player.car;
      if (!c || (c.hp >= c.T.hp && !c.flat)) { say('Nothing to patch', 'Use it in a damaged car', 1.4, '#ffcc80'); return false; }
      c.hp = c.T.hp; c.flat = false;
    } else buffs[id] = it.t;
    s.inv[id]--;
    sfx.pickup();
    say(`${it.icon} ${it.name}`, it.what, 1.6, '#b388ff');
    persist();
    return true;
  }
  function updateBuffs(dt) { for (const k in buffs) if (buffs[k] > 0) buffs[k] = Math.max(0, buffs[k] - dt); }
  function invPanel(tab = 'items') {
    const pts = s.statPts || 0;
    const items = ITEM_IDS.map(id => `<div class="gc-row"><span class="gc-ico">${ITEMS[id].icon}</span><span class="gc-info"><b>${ITEMS[id].name} × ${s.inv[id] || 0}</b><small>${ITEMS[id].what}. <i>${ITEM_FLAVOR[id]}</i></small></span>
      <button class="btn gc-buy" type="button" data-use="${id}" ${s.inv[id] > 0 ? '' : 'disabled'}>Use (${ITEM_IDS.indexOf(id) + 1})</button></div>`).join('');
    const stats = STATS.map(st => `<div class="gc-row"><span class="gc-ico">${st.icon}</span><span class="gc-info"><b>${st.name} ${'●'.repeat(stat(st.id))}${'○'.repeat(STAT_MAX - stat(st.id))}</b><small>${st.what(stat(st.id))}</small></span>
      <button class="btn gc-buy" type="button" data-up="${st.id}" ${pts > 0 && stat(st.id) < STAT_MAX ? '' : 'disabled'}>+1</button></div>`).join('');
    ui.show({
      title: tab === 'items' ? '🎒 Pockets' : '📈 Stats',
      html: `<div class="gc-tabs"><button class="btn ${tab === 'items' ? '' : 'secondary'}" data-tab="items" type="button">Items</button><button class="btn ${tab === 'stats' ? '' : 'secondary'}" data-tab="stats" type="button">Stats${pts ? ` (${pts})` : ''}</button></div>
        ${tab === 'items' ? `<div class="gc-list">${items}</div><p class="muted-note">Number keys 1 to 6 use an item without opening this. Dot pays in these: 🗝️ Dot's Back Alley.</p>`
          : `<p>Dot's rep: <b>${s.rep || 0}</b> · level ${repLevel()}${repLevel() < REP_LEVELS.length ? ` (next at ${REP_LEVELS[repLevel()]})` : ''}. Every level is a stat point; rare tonics give one too.</p><div class="gc-list">${stats}</div>`}`,
      button: 'Close',
      onAction: () => ui.hide(),
      onRender: p => {
        p.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => invPanel(b.dataset.tab)));
        p.querySelectorAll('[data-use]').forEach(b => b.addEventListener('click', () => { if (useItem(b.dataset.use)) ui.hide(); }));
        p.querySelectorAll('[data-up]').forEach(b => b.addEventListener('click', () => {
          if (!(s.statPts > 0) || stat(b.dataset.up) >= STAT_MAX) return;
          s.statPts--; s.stats[b.dataset.up]++;
          if (STATS.every(st => stat(st.id) >= STAT_MAX)) Arcade.flag('getaway-maxed');
          persist(); invPanel('stats');
        }));
      },
    });
  }

  // ---------- Carry and throw (G) ----------
  // Cones, bins and crates on the sidewalks. Pick one up on foot, throw it where you face: it dents
  // cruisers and knocks officers flat. Strength throws farther.
  const props = [];
  const PROP_KINDS = { cone: { color: '#ff7043', h: 8, r: 6, dmg: 8 }, bin: { color: '#607d8b', h: 12, r: 8, dmg: 14 }, crate: { color: '#a1887f', h: 11, r: 9, dmg: 20 } };
  let carried = null;
  function updateProps(dt) {
    const px = camX(), py = camY();
    for (let i = props.length - 1; i >= 0; i--) if (props[i] !== carried && Math.hypot(props[i].x - px, props[i].y - py) > 1200) props.splice(i, 1);
    if (props.length < 14) {
      const p = randomSidewalk(250, 900, { x: px, y: py });
      if (p.x !== hideout.x || p.y !== hideout.y) props.push({ x: p.x, y: p.y, z: 0, vx: 0, vy: 0, vz: 0, a: Math.random() * TAU, kind: Arcade.pick(['cone', 'cone', 'bin', 'crate']) });
    }
    if (carried) {
      if (player.car) { carried = null; } else { carried.x = player.x + Math.cos(player.a) * 6; carried.y = player.y + Math.sin(player.a) * 6; carried.z = 14; }
    }
    for (const p of props) {
      if (p === carried || (p.z <= 0 && !p.vx && !p.vy)) continue;
      p.vz -= 520 * (WD.gravity || 1) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.a += dt * 8 * Math.sign(p.vx || 1);
      if (p.z <= 0) { p.z = 0; p.vz = 0; p.vx *= Math.exp(-6 * dt); p.vy *= Math.exp(-6 * dt); if (Math.hypot(p.vx, p.vy) < 8) p.vx = p.vy = 0; }
      if (!p.live) continue;
      const K = PROP_KINDS[p.kind];
      for (const c of cars) if (!c.broken && c !== player.car && Math.hypot(c.x - p.x, c.y - p.y) < c.T.wid * 0.6 + K.r) {
        const wasCop = c.role === 'cop' || !!c.ghost;
        damage(c, K.dmg * (1 + strength() * 0.25));
        c.flash = 0.1; p.live = false; p.vx *= -0.3; p.vy *= -0.3;
        if (wasCop && c.broken) { s.copsDown = (s.copsDown || 0) + 1; pops.add('Cruiser disabled!', c.x, c.y - 30, { color: '#80deea', size: 16 }); }
        if (wasCop && !stars) bumpStars('Assaulting a cruiser!');
        sfx.crash(160);
        break;
      }
      for (const o of officers) if (p.live && o.stun <= 0 && Math.hypot(o.x - p.x, o.y - p.y) < 14) { o.stun = 3.5; o.vx = p.vx * 0.3; o.vy = p.vy * 0.3; p.live = false; pops.add('Bonk!', o.x, o.y - 20, { color: '#fff', size: 14, life: 0.8 }); }
      if (p.z <= 0 && Math.hypot(p.vx, p.vy) < 60) p.live = false;
      const hitWall = collideWorld(p, q => [[q.x, q.y]], 5);
      if (hitWall) p.live = false;
    }
  }
  function grabOrThrow() {
    if (player.car || area) return;
    if (carried) {
      const p = carried, sp = 330 * (1 + strength() * 0.2);
      p.vx = Math.cos(player.a) * sp + player.vx * 0.5; p.vy = Math.sin(player.a) * sp + player.vy * 0.5; p.vz = 150; p.live = true;
      carried = null;
      Arcade.tone({ freq: 300, to: 160, dur: 0.12, type: 'triangle', vol: 0.05 });
      return;
    }
    let best = null, bd = 30;
    for (const p of props) { const d = Math.hypot(p.x - player.x, p.y - player.y); if (d < bd && p.z <= 0) { bd = d; best = p; } }
    if (best) { carried = best; best.vx = best.vy = 0; Arcade.tone({ freq: 220, to: 330, dur: 0.08, type: 'triangle', vol: 0.04 }); }
  }
  function drawProps2d(vis) {
    for (const p of props) {
      if (!vis(p.x, p.y)) continue;
      const K = PROP_KINDS[p.kind], y = p.y - p.z * 0.6;
      if (p.z > 0) Gfx.shadow(ctx, p.x, p.y + 2, K.r, K.r * 0.6, 0.3);
      ctx.save(); ctx.translate(p.x, y); ctx.rotate(p.a);
      ctx.fillStyle = K.color;
      if (p.kind === 'cone') { ctx.beginPath(); ctx.moveTo(0, -K.r); ctx.lineTo(K.r * 0.8, K.r * 0.7); ctx.lineTo(-K.r * 0.8, K.r * 0.7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillRect(-3, -1, 6, 2); }
      else if (p.kind === 'bin') { ctx.beginPath(); ctx.arc(0, 0, K.r, 0, TAU); ctx.fill(); ctx.strokeStyle = '#37474f'; ctx.lineWidth = 2; ctx.stroke(); }
      else { ctx.fillRect(-K.r, -K.r, K.r * 2, K.r * 2); ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 1.5; ctx.strokeRect(-K.r, -K.r, K.r * 2, K.r * 2); ctx.beginPath(); ctx.moveTo(-K.r, -K.r); ctx.lineTo(K.r, K.r); ctx.stroke(); }
      ctx.restore();
    }
  }
  // Spikes, props and the shady crate in 3D: one small mesh rebuilt each frame.
  function draw3dBits(near) {
    const out = [];
    for (const k of spikes) if (near(k.x, k.y, 900)) {
      const g = groundAt(k.x, k.y), hl = k.horiz ? 5 : k.len / 2, hw = k.horiz ? k.len / 2 : 5;
      GL3D.box(out, k.x - hl, g, k.y - hw, k.x + hl, g + 1.5, k.y + hw, hex('#263238'));
      const n = Math.floor(k.len / 10);
      for (let t = 0; t < n; t++) {
        const o = -k.len / 2 + 5 + t * 10, sx = k.horiz ? k.x : k.x + o, sz = k.horiz ? k.y + o : k.y;
        GL3D.box(out, sx - 1, g + 1.5, sz - 1, sx + 1, g + 4, sz + 1, hex('#cfd8dc'));
      }
    }
    for (const p of props) if (near(p.x, p.y, 700)) {
      const K = PROP_KINDS[p.kind], g = groundAt(p.x, p.y) + p.z, r = K.r * 0.8;
      if (p.kind === 'cone') { GL3D.box(out, p.x - r, g, p.y - r, p.x + r, g + 2, p.y + r, hex('#212121')); GL3D.box(out, p.x - r * 0.55, g + 2, p.y - r * 0.55, p.x + r * 0.55, g + K.h, p.y + r * 0.55, hex(K.color)); GL3D.box(out, p.x - r * 0.6, g + 5, p.y - r * 0.6, p.x + r * 0.6, g + 6.5, p.y + r * 0.6, hex('#ffffff')); }
      else GL3D.box(out, p.x - r, g, p.y - r, p.x + r, g + K.h, p.y + r, hex(K.color));
    }
    if (mission && mission.kind === 'shady' && !player.car) {
      const g = groundAt(player.x, player.y), x = player.x - Math.cos(player.a) * 5, z = player.y - Math.sin(player.a) * 5;
      GL3D.box(out, x - 5, g + 10, z - 5, x + 5, g + 20, z + 5, hex(mission.hot ? '#ff7043' : '#8d6e63'));
    }
    if (out.length) G3.draw(city3d.dyn.g1bits = G3.mesh(out, city3d.dyn.g1bits));
  }

  // ---------- Dot's Shady Deliveries ----------
  // Dot hands you a sealed crate and an address. Hot crates pay more but the alley is being
  // watched: you leave with a star, and the buyer won't open the door while you're wanted.
  // Heavy crates mean no sprinting on foot. Pay is cash, a consumable and rep.
  const SHADY_TEXT = {
    greet: ['Hey, kid. Need a quick gig?', 'No questions, just deliver, okay?', 'My back alley\'s buzzing today.', 'Keep it hush, keep it moving.'],
    mystery: ['Definitely not 400 rubber ducks.', 'Maybe a mountain of marshmallows.', 'Could be a chorus of kazoos.', 'Might contain a herd of hamsters.', 'Perhaps a crate of confetti cannons.', 'Not a single squeaky toy, promise.', 'Could hide a flock of flamingos.', 'Definitely not a ton of toast.'],
    done: ['Package delivered. You\'re a legend!', 'Thanks, kid, the alley owes you.', 'You nailed it, smooth operator.', 'Delivery done. Keep it moving.'],
    fail: ['Late again? The crate\'s gone cold.', 'You lost it. The alley sighs.', 'Missed the window, the buyer walked.'],
  };
  let shadyOffers = null, shadyOffersAt = 0;
  function makeShadyOffers(from) {
    const out = [];
    for (let k = 0; k < 3; k++) {
      const hot = k === 2 || Math.random() < 0.2, heavy = Math.random() < 0.35;
      const drop = randomSidewalk(900 + k * 400, 2200 + k * 600, from), d = Math.hypot(drop.x - from.x, drop.y - from.y);
      const timer = Math.round(d / 130 + 45 + (heavy ? 15 : 0));
      const pay = Math.round((160 + d / 5) * (hot ? 1.9 : 1) * (heavy ? 1.3 : 1) * (1 + repLevel() * 0.04));
      out.push({ drop, d, hot, heavy, timer, pay, item: Arcade.pick(ITEM_IDS), what: Arcade.pick(SHADY_TEXT.mystery) });
    }
    return out;
  }
  function fixerPanel(m) {
    if (!shadyOffers || Date.now() - shadyOffersAt > 180000) { shadyOffers = makeShadyOffers(m); shadyOffersAt = Date.now(); }
    const busy = !!mission, hotNow = stars > 0;
    const rows = shadyOffers.map((o, i) => `<div class="gc-row"><span class="gc-ico">${o.hot ? '🔥' : '📦'}</span><span class="gc-info"><b>${o.hot ? 'Hot crate' : 'Sealed crate'}${o.heavy ? ' · heavy' : ''} · ${Math.round(o.d / 10)} m · ${o.timer} s</b><small>"${o.what}" Pays ${money(o.pay)} + ${ITEMS[o.item].icon} ${ITEMS[o.item].name}${o.hot ? ' · you leave with ★' : ''}${o.heavy ? ' · no sprinting on foot' : ''}</small></span>
      <button class="btn gc-buy" type="button" data-job="${i}" ${busy || hotNow ? 'disabled' : ''}>Take it</button></div>`).join('');
    ui.show({
      title: `🗝️ ${m.name}`,
      html: `<p>"${Arcade.pick(SHADY_TEXT.greet)}" Dot's rep: <b>${s.rep || 0}</b> · ${s.shady || 0} delivered.</p><div class="gc-list">${rows}</div>${busy ? '<p style="color:#ff8a80">Finish your current job first.</p>' : hotNow ? '<p style="color:#ff8a80">"Not with sirens on you. Lose them, then talk."</p>' : ''}<p class="muted-note">Press I any time for your pockets and stats.</p>`,
      button: 'Leave',
      onAction: () => ui.hide(),
      onRender: p => p.querySelectorAll('[data-job]').forEach(b => b.addEventListener('click', () => { ui.hide(); startShady(m, shadyOffers[+b.dataset.job]); })),
    });
  }
  function startShady(m, o) {
    if (mission || stars) return;
    shadyOffers = null;
    mission = { kind: 'shady', ...o, fixer: m, label: 'Shady delivery', left: o.timer };
    if (o.hot) { addStars(1, 'Somebody tipped them off!'); lastSeen = { x: m.x, y: m.y }; }
    say(o.hot ? 'Hot crate!' : 'Crate loaded', o.hot ? 'Lose the cop, then get it to the buyer' : `Get it to the buyer in ${o.timer} s`, 2.4, '#b388ff');
  }
  function updateShady(dt) {
    const m = mission, here = player.car || player;
    m.left -= dt;
    if (m.left <= 0) return failMission(Arcade.pick(SHADY_TEXT.fail));
    if (Math.hypot(here.x - m.drop.x, here.y - m.drop.y) < 46 && (!player.car || speedOf(player.car) < 90)) {
      if (stars) { if (!m.warned) { m.warned = true; say('The buyer won\'t open up', 'Not with the cops on you', 1.8, '#ff8a80'); } return; }
      const lvl = repLevel();
      earn(m.pay, here.x, here.y - 40, 'Delivered', 'shady');
      giveItem(m.item);
      s.rep = (s.rep || 0) + (m.hot ? 2 : 1);
      s.shady = (s.shady || 0) + 1;
      if (m.hot) s.shadyHot = (s.shadyHot || 0) + 1;
      let extra = '';
      const gained = repLevel() - lvl;
      if (gained > 0) { s.statPts = (s.statPts || 0) + gained; extra = ` · rep level ${repLevel()}: +1 stat point (press I)`; }
      // A rare tonic: a free stat point.
      if (Math.random() < (m.hot ? 0.14 : 0.07)) { s.statPts = (s.statPts || 0) + 1; extra += ' · 🧪 rare tonic: +1 stat point!'; }
      if (s.shady >= 10) Arcade.flag('getaway-shady');
      say(Arcade.pick(SHADY_TEXT.done), `${ITEMS[m.item].icon} ${ITEMS[m.item].name}${extra}`, 3, '#b388ff');
      sfx.good(); mission = null; persist();
    }
  }

  // ---------- New jobs: courier, tow truck, car boosting ----------

  const BOOST_MODELS = ['muscle', 'sports', 'beast', 'super'];
  function startJob(m) {
    if (m.kind === 'courier') {
      const drops = [];
      let from = m;
      for (let k = 0; k < 5; k++) { const p = randomSidewalk(400, 1300, from); drops.push(p); from = p; }
      mission = { kind: 'courier', needsCar: true, drops, done: 0, timer: 170, label: 'Courier run', earned: 0, hp0: player.car ? player.car.hp / player.car.T.hp : 1 };
      say('Courier run', '5 parcels, 170 seconds. They\'re fragile: drive nicely.', 2.6, '#c5e1a5');
    } else if (m.kind === 'tow') {
      if (player.car) exitCar(true);
      const truck = makeCar('tow', m.x + 70, m.y + 80, 0, 'player');
      truck.keep = true;
      player.car = truck; player.x = truck.x; player.y = truck.y;
      player.nitro = nitroCap();
      mission = { kind: 'tow', needsCar: true, truck, done: 0, stage: 'find', target: towTarget(), label: 'Tow shift', yard: m };
      say('Tow shift', 'Hook up broken-down cars and haul them back to the yard', 2.6, '#ffcc80');
    } else if (m.kind === 'docks') {
      const model = BOOST_MODELS[Math.min(BOOST_MODELS.length - 1, Math.floor(Math.random() * (1 + Math.min(3, (s.boosts || 0)))))];
      const p = randomSidewalk(1500, 3200);
      const car = makeCar(model, p.x, p.y, Math.random() * TAU, 'parked');
      car.keep = true;
      mission = { kind: 'boost', target: car, stage: 'steal', model, label: `Boost a ${CARS[model].name}`, dock: m };
      say('Car boosting', `The client wants a ${CARS[model].name}. Bring it here without wrecking it.`, 2.8, '#81d4fa');
    }
  }
  function towTarget() {
    const p = randomSidewalk(900, 2600);
    const car = makeCar(Arcade.pick(['compact', 'sedan', 'van', 'muscle']), p.x, p.y, Math.random() * TAU, 'parked');
    car.broken = true; car.hp = 0; car.keep = true;
    return car;
  }
  function updateJob(dt) {
    const m = mission, pc = player.car;
    if (m.kind === 'courier') {
      m.timer -= dt;
      if (m.timer <= 0) return failMission('Too slow: the parcels went back to the depot');
      const tgt = m.drops[m.done];
      if (Math.hypot(pc.x - tgt.x, pc.y - tgt.y) < 50 && speedOf(pc) < 90) {
        m.done++;
        const fragile = pc.hp / pc.T.hp < m.hp0 * 0.6 ? 0.5 : 1;
        const pay = Math.round(110 * fragile);
        earn(pay, pc.x, pc.y - 40, fragile < 1 ? 'Dented parcel' : 'Delivered', 'courier');
        m.earned += pay;
        sfx.pickup();
        if (m.done >= m.drops.length) {
          const bonus = Math.round(m.timer * 8);
          earn(bonus, pc.x, pc.y - 70, 'Time bonus', 'courierBonus');
          s.couriers = (s.couriers || 0) + 1;
          say('All parcels delivered!', `${money(m.earned + bonus)} earned`, 2.6, '#9be37a');
          sfx.good(); mission = null; persist();
        }
      }
    } else if (m.kind === 'tow') {
      if (pc !== m.truck) return failMission('You left the tow truck');
      const t = m.target, T = m.truck;
      if (m.stage === 'find') {
        if (Math.hypot(T.x - t.x, T.y - t.y) < 70 && speedOf(T) < 60) { m.stage = 'haul'; t.role = 'towed'; t.haulFrom = { x: t.x, y: t.y }; say('Hooked up', 'Haul it back to the yard', 1.6, '#ffcc80'); sfx.door(); }
      } else {
        const back = T.T.len / 2 + t.T.len / 2 + 16;
        t.x = T.x - Math.cos(T.a) * back; t.y = T.y - Math.sin(T.a) * back;
        t.a += angDiff(T.a, t.a) * Math.min(1, dt * 6);
        t.vx = T.vx; t.vy = T.vy; t.z = 0;
        if (Math.hypot(T.x - m.yard.x, T.y - m.yard.y) < 80 && speedOf(T) < 80) {
          const pay = Math.round(200 + Math.hypot(t.haulFrom.x - m.yard.x, t.haulFrom.y - m.yard.y) / 8);
          earn(pay, T.x, T.y - 40, 'Towed', 'tow');
          cars.splice(cars.indexOf(t), 1);
          m.done++;
          if (m.done >= 3) { s.tows = (s.tows || 0) + 1; say('Shift done!', 'Three cars hauled', 2.4, '#9be37a'); sfx.good(); mission = null; T.keep = false; persist(); }
          else { m.target = towTarget(); m.stage = 'find'; say('Next call', 'Another breakdown across town', 1.6, '#ffcc80'); }
        }
      }
    } else if (m.kind === 'boost') {
      const t = m.target;
      if (t.broken) { t.keep = false; return failMission('The car is wrecked: the client walked'); }
      if (m.stage === 'steal' && pc === t) { m.stage = 'deliver'; if (Math.random() < 0.5) bumpStars('Car alarm!'); say('Got it', 'Get it to the docks. Clean.', 1.6, '#81d4fa'); }
      if (m.stage === 'deliver' && pc === t && Math.hypot(t.x - m.dock.x, t.y - m.dock.y) < 70 && speedOf(t) < 80) {
        if (stars) { if (!m.warned) { say('The buyer won\'t take a hot car', 'Lose the cops first', 2, '#ff8a80'); m.warned = true; } return; }
        const pay = Math.round(CARS[m.model].price * 0.35 * (0.4 + 0.6 * t.hp / t.T.hp));
        exitCar(true);
        cars.splice(cars.indexOf(t), 1);
        earn(pay, player.x, player.y - 40, 'Boosted', 'boost');
        s.boosts = (s.boosts || 0) + 1;
        if (s.boosts >= 3) Arcade.flag('getaway-boost');
        say('Sold to the exporter', `${money(pay)} for the ${CARS[m.model].name}`, 2.6, '#9be37a');
        sfx.good(); mission = null; persist();
      }
    }
  }
  function jobTarget() {
    const m = mission;
    if (m.kind === 'courier') return { ...m.drops[m.done], color: '#9ccc65' };
    if (m.kind === 'tow') return m.stage === 'find' ? { x: m.target.x, y: m.target.y, color: '#ff9800' } : { x: m.yard.x, y: m.yard.y, color: '#ff9800' };
    if (m.kind === 'boost') return player.car === m.target ? { x: m.dock.x, y: m.dock.y, color: '#29b6f6' } : { x: m.target.x, y: m.target.y, color: '#29b6f6' };
    return null;
  }
  function jobText() {
    const m = mission;
    if (m.kind === 'courier') return `Deliver parcel ${m.done + 1}/${m.drops.length} · ${Math.ceil(m.timer)} s`;
    if (m.kind === 'tow') return m.stage === 'find' ? `Find the broken-down car (${m.done + 1}/3)` : 'Haul it back to the tow yard';
    if (m.kind === 'boost') return player.car === m.target ? `Deliver the ${CARS[m.model].name} to the docks${stars ? ' (lose the cops first)' : ''}` : m.stage === 'steal' ? `Steal the marked ${CARS[m.model].name}` : 'Get back in the car';
    return '';
  }
  const JOB_INFO = {
    courier: m => ({ title: `📦 ${m.name}`, html: '<p>Five parcels across town in 170 seconds. Smash up your car and the parcels get dented: half pay.</p>', ok: true }),
    tow: m => ({ title: `🛻 ${m.name}`, html: '<p>Take the company tow truck, hook up three broken-down cars and haul them back to the yard. Longer hauls pay more.</p>', ok: true, noCar: true }),
    docks: m => ({ title: `🚢 ${m.name}`, html: '<p>The exporter has a client. Steal the model they want, lose any heat, and deliver it in one piece. The better its condition, the better the pay.</p>', ok: true, noCar: true }),
  };

  // ---------- Act 2: property, the ferry to Port Sol and the rocket to the Moon ----------
  // Properties are bought at a 🏢 realty office. Each pays into a till every minute you play (the
  // till holds 30 minutes' worth, so come back for it), and some have a perk. Collect at the
  // realty office or your hideout.
  const PROPS = [
    { id: 'wash', world: 'city', icon: '🧽', name: 'Suds Car Wash', price: 8000, rate: 40 },
    { id: 'loft', world: 'city', icon: '🛏️', name: 'Safehouse Loft', price: 15000, rate: 20, perk: 'Reach your Hideout unseen and the police lose you' },
    { id: 'arcade', world: 'city', icon: '🕹️', name: 'Neon Arcade', price: 20000, rate: 100 },
    { id: 'garage', world: 'city', icon: '🔧', name: 'Back Lot Garage', price: 25000, rate: 80, perk: 'Spray Shop resprays cost half' },
    { id: 'cabs', world: 'city', icon: '🚕', name: 'Yellow Top Cab Co.', price: 40000, rate: 150, perk: 'Taxi fares pay 50% more' },
    { id: 'tower', world: 'city', icon: '🏙️', name: 'Skyline Penthouse', price: 120000, rate: 500 },
    { id: 'beach', world: 'port', icon: '🍹', name: 'Sunny Side Smoothie Bar', price: 30000, rate: 200 },
    { id: 'berth', world: 'port', icon: '⚓', name: 'Marina Berth', price: 60000, rate: 250, perk: 'Free ferry rides' },
    { id: 'pad', world: 'port', icon: '🛰️', name: 'Launch Sponsor', price: 200000, rate: 600, perk: 'Free rocket rides' },
  ];
  const hasProp = id => !!(s.props && s.props[id]);
  const propRate = () => PROPS.reduce((t, p) => t + (hasProp(p.id) ? p.rate : 0), 0);
  const tillCap = () => propRate() * 30;
  function updateProps2(dt) {
    const r = propRate();
    if (r) s.till = Math.min(tillCap(), (s.till || 0) + r * dt / 60);
  }
  function collectTill(x, y) {
    const n = Math.floor(s.till || 0);
    if (n < 1) return 0;
    s.till -= n;
    earn(n, x, y - 40, 'Rent', 'rent');
    return n;
  }
  function buyProp(id) {
    const p = PROPS.find(q => q.id === id);
    if (!p || hasProp(id) || p.world !== WORLD_ID || s.cash < p.price) return false;
    s.cash -= p.price;
    s.props[id] = true;
    sfx.good();
    if (Object.keys(s.props).length >= 3) Arcade.flag('getaway-property');
    persist();
    return true;
  }
  const WORLD_NAME = id => WORLDS[id].name;
  function realtyPanel(m) {
    const got = collectTill(player.x, player.y);
    const rows = PROPS.map(p => {
      const own = hasProp(p.id), here = p.world === WORLD_ID;
      return `<div class="gc-row"><span class="gc-ico">${p.icon}</span><span class="gc-info"><b>${p.name}</b>${here ? '' : `<em>${WORLD_NAME(p.world)}</em>`}<small>${money(p.rate)} a minute${p.perk ? ' · ' + p.perk : ''}</small></span>
        <button class="btn gc-buy" type="button" data-prop="${p.id}" ${own || !here || s.cash < p.price ? 'disabled' : ''}>${own ? 'Owned' : money(p.price)}</button></div>`;
    }).join('');
    ui.show({
      title: `🏢 ${m ? m.name : 'Realty'}`,
      html: `<p class="gc-cash">${money(s.cash)}</p>${got ? `<p>Collected ${money(got)} in rent.</p>` : ''}<div class="gc-list">${rows}</div>
        <p style="font-size:12px;color:var(--muted)">Income: ${money(propRate())} a minute while you play. The till holds 30 minutes' worth: collect here or at your hideout.</p>`,
      button: 'Leave',
      onAction: () => ui.hide(),
      onRender: panel => panel.querySelectorAll('[data-prop]').forEach(b => b.addEventListener('click', () => { if (buyProp(b.dataset.prop)) realtyPanel(m); })),
    });
  }

  // Travel: save with the new world, then load it fresh. The playtest harness has no reload; it
  // reads the save and loads the other world itself.
  const FERRY_FARE = 500, ROCKET_FARE = 10000;
  let travelling = null;
  function travel(to, via) {
    if (!WORLDS[to]) return false;
    if (player.car) { player.car.role = 'parked'; player.car = null; }
    mission = null;
    clearStars(null);
    s.world = to; s.arrive = via;
    persist();
    travelling = { to, via };
    leavePub(); live.leave();
    const line = via === 'rocket' ? (isMoon(to) ? `🚀 3… 2… 1… liftoff! Next stop: ${WORLD_NAME(to)}.` : '🚀 Strap in: splashdown off Port Sol.') : via === 'airbase' ? `🛫 Wheels up for ${WORLD_NAME(to)}.` : `⛴️ All aboard for ${WORLD_NAME(to)}.`;
    ui.show({ title: via === 'rocket' ? '🚀 Launch' : via === 'airbase' ? '🛫 Flight' : '⛴️ Ferry', html: `<p>${line}</p><p class="muted-note">Your cash, cars, perks and story come with you.</p>`, button: 'Go', onAction: () => { if (typeof location.reload === 'function') location.reload(); } });
    return true;
  }
  function travelBlock() {
    if (stars) return 'Not with the police on you. Lose them first.';
    if (mission) return 'Finish your current job first.';
    return '';
  }
  function ferryPanel(m) {
    const to = WORLD_ID === 'city' ? 'port' : 'city';
    if (WORLD_ID === 'city' && (s.story || 0) < 9 && !s.visited.includes('port')) return ui.show({ title: `⛴️ ${m.name}`, html: '<p>"Port Sol? The Tidewater Crew decides who rides this boat, pal." The ferry won\'t take you yet.</p><p class="muted-note">Keep going with the story at 🍝 Vinnie\'s Diner (chapter 9 opens the ferry).</p>', button: 'OK', onAction: () => ui.hide() });
    const fare = hasProp('berth') ? 0 : FERRY_FARE, why = travelBlock() || (s.cash < fare ? `The fare is ${money(fare)}.` : '');
    ui.show({
      title: `⛴️ Ferry to ${WORLD_NAME(to)}`,
      html: `<p>${to === 'port' ? 'Sun, sea and a whole new island city: its own heists, race, jobs and properties.' : 'Back across the bay to Getaway City.'}</p><p class="gc-cash">${fare ? money(fare) : 'Free (Marina Berth)'}</p>${why ? `<p style="color:#ff8a80">${why}</p>` : ''}${live.on || pub ? '<p class="muted-note">You\'ll leave the online city.</p>' : ''}`,
      button: why ? 'OK' : 'Board',
      onAction: () => { if (why) return ui.hide(); s.cash -= fare; travel(to, 'ferry'); },
    });
  }
  function rocketPanel(m) {
    if (ON_MOON) return worldMapPanel('rocket');
    if ((s.story || 0) < 13 && !s.visited.includes('moon')) return ui.show({ title: `🚀 ${m.name}`, html: '<p>The guards wave you off: "Authorized crew only." Somebody here needs a favour first.</p><p class="muted-note">Follow the story at the ☕ Lighthouse Cafe.</p>', button: 'OK', onAction: () => ui.hide() });
    const fare = hasProp('pad') ? 0 : ROCKET_FARE, why = travelBlock() || (s.cash < fare ? `A seat costs ${money(fare)}.` : '');
    ui.show({
      title: '🚀 Rocket to the Moon',
      html: `<p>Low gravity, huge jumps, moon rocks to find and no police at all.</p><p class="gc-cash">${fare ? money(fare) : 'Free (Launch Sponsor)'}</p>${why ? `<p style="color:#ff8a80">${why}</p>` : ''}`,
      button: why ? 'OK' : 'Launch',
      onAction: () => { if (why) return ui.hide(); s.cash -= fare; travel('moon', 'rocket'); },
    });
  }
  // ---------- The world map and the airbases ----------
  const FLIGHT_FARE = 600, HOP_FARE = 2000;
  const CITY_IDS = Object.keys(WORLDS).filter(id => !isMoon(id));
  // Why a place is still closed to you, if it is. Anywhere you've been stays open.
  function locked(id) {
    if (s.visited.includes(id)) return '';
    if (id === 'port' && (s.story || 0) < 9) return 'Story chapter 9 opens Port Sol';
    if (isMoon(id) && (s.story || 0) < 13) return 'Reach space in the main story first';
    return '';
  }
  // via: 'airbase' (city to city), 'rocket' (from a moon colony) or null (just looking).
  function flightFare(to, via) { return via === 'rocket' ? (to === 'port' ? 0 : HOP_FARE) : FLIGHT_FARE; }   // the ride home is free
  function canFly(to, via) {
    if (!via || to === WORLD_ID || locked(to)) return false;
    return via === 'rocket' ? isMoon(to) || to === 'port' : !isMoon(to);
  }
  function fly(to, via) {
    const fare = flightFare(to, via);
    if (!canFly(to, via) || travelBlock() || s.cash < fare) return false;
    s.cash -= fare;
    return travel(to, via);
  }
  // A place's story so far: [chapters done, chapters in all].
  function storyOf(id) {
    if (PLACES[id]) return [(id === WORLD_ID ? s.wx[id] : s.wx[id] || {}).story || 0, PLACES[id].story(0).length];
    // The first three share one story, told across all of them.
    const mine = STORY.map((c, i) => i).filter(i => (STORY[i].world || 'city') === id);
    return [mine.filter(i => (s.story || 0) > i).length, mine.length];
  }
  const placeIcon = id => (PLACES[id] ? PLACES[id].icon : { city: '🌆', port: '🏝️', moon: '🌑' }[id]);
  // The chart: the globe on top, the moon in its own strip of sky underneath.
  const MOON_PINS = { moon: [112, 292], farside: [210, 276], shackle: [308, 296] };
  const pinAt = id => MOON_PINS[id] || [GC_EXPANSION.MAP[id][0] * 4, GC_EXPANSION.MAP[id][1] * 2.35];
  function worldChart(via) {
    const land = [
      'M18 70 Q40 40 95 52 Q150 62 148 100 Q175 130 156 165 Q125 175 128 208 Q96 228 78 192 Q30 180 34 140 Q6 112 18 70Z',
      'M150 14 Q196 2 236 22 Q262 56 242 92 Q250 142 216 160 Q176 168 176 132 Q154 94 170 66 Q140 40 150 14Z',
      'M276 52 Q322 40 372 66 Q392 98 356 112 Q336 140 320 150 Q334 176 308 196 Q268 192 276 158 Q258 108 276 52Z',
    ].map(d => `<path d="${d}" fill="#2f5d46" stroke="#79a97f" stroke-width="1.5"/>`).join('');
    const grid = [40, 80, 120, 160, 200].map(y => `<path d="M0 ${y}H400"/>`).join('') + [50, 100, 150, 200, 250, 300, 350].map(x => `<path d="M${x} 0V232"/>`).join('');
    const sky = Array.from({ length: 46 }, (_, i) => `<circle cx="${(i * 89) % 397}" cy="${240 + (i * 37) % 96}" r="${i % 7 ? 0.7 : 1.3}"/>`).join('');
    // Dashed lines to everywhere you can go from where you are.
    const [hx, hy] = pinAt(WORLD_ID);
    const routes = Object.keys(GC_EXPANSION.MAP).filter(id => canFly(id, via)).map(id => {
      const [x, y] = pinAt(id);
      return `<path d="M${hx} ${hy} Q${(hx + x) / 2} ${(hy + y) / 2 - Math.hypot(x - hx, y - hy) * 0.2} ${x} ${y}"/>`;
    }).join('');
    const pins = Object.keys(GC_EXPANSION.MAP).map(id => {
      const [x, y] = pinAt(id), here = id === WORLD_ID, shut = locked(id), [done, all] = storyOf(id);
      const ring = here ? '#ffd54f' : shut ? '#78909c' : done >= all ? '#9be37a' : isMoon(id) ? '#ce93d8' : '#4fc3f7';
      return `<g data-pin="${id}" style="cursor:pointer"><title>${WORLDS[id].name}: ${shut || `story ${done} of ${all}`}</title>
        ${here ? `<circle cx="${x}" cy="${y}" r="17" fill="none" stroke="#ffd54f" stroke-width="1.5"><animate attributeName="r" values="14;21;14" dur="2s" repeatCount="indefinite"/></circle>` : ''}
        <circle cx="${x}" cy="${y}" r="12" fill="#101820" stroke="${ring}" stroke-width="2.5"/>
        <text x="${x}" y="${y + 4.5}" text-anchor="middle" font-size="13" opacity="${shut ? 0.45 : 1}">${shut ? '🔒' : placeIcon(id)}</text>
        <text x="${x}" y="${y + 23}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#fff" stroke="#000" stroke-width="2.5" paint-order="stroke">${id === 'moon' ? 'Tranquility' : WORLDS[id].name}</text></g>`;
    }).join('');
    return `<svg viewBox="0 0 400 336" role="img" aria-label="World map of ten cities and three moon colonies" style="width:100%;display:block;border-radius:10px;background:#123a5a">
      <g stroke="#ffffff14" fill="none">${grid}</g>${land}
      <rect y="232" width="400" height="104" fill="#120d24"/><g fill="#fff9">${sky}</g>
      <ellipse cx="210" cy="372" rx="250" ry="112" fill="#4a4a56" stroke="#8d8d9c"/>
      <text x="8" y="247" font-size="9" font-weight="700" fill="#ce93d8">THE MOON</text>
      <g stroke="#ffd54f" stroke-width="1" stroke-dasharray="3 4" fill="none" opacity="0.55">${routes}</g>${pins}</svg>`;
  }
  function worldMapPanel(via) {
    const why = via ? travelBlock() : '';
    const rows = Object.keys(GC_EXPANSION.MAP).map(id => {
      const x = PLACES[id], shut = locked(id), here = id === WORLD_ID, fare = flightFare(id, via), [done, all] = storyOf(id);
      const info = x ? `${x.police.name} · ${x.blurb}` : { city: 'Home turf: Vinnie\'s story and six heists', port: 'Sun, sea and the Tidewater Crew', moon: 'Low gravity, no police' }[id];
      return `<div class="gc-row" data-row="${id}"><span class="gc-ico">${placeIcon(id)}</span><span class="gc-info"><b>${WORLDS[id].name}</b>${here ? '<em>You are here</em>' : ''}<small>${shut || info}</small><small>${x ? '🗒️ Side quest' : '📖 Main story'} ${done}/${all}${done >= all ? ' ✓' : ''}</small></span>
        ${canFly(id, via) ? `<button class="btn gc-buy" type="button" data-fly="${id}" ${why || s.cash < fare ? 'disabled' : ''}>${money(fare)}</button>` : ''}</div>`;
    }).join('');
    ui.show({
      title: via === 'rocket' ? '🚀 Where to?' : via ? '🛫 Departures' : '🗺️ World map',
      html: `${worldChart(via)}
        <p class="muted-note">Tap a pin for details. Gold: you are here. Green: all done.</p>
        <p class="muted-note">${sideCount()}</p>
        <p class="gc-cash">${money(s.cash)}</p>${why ? `<p style="color:#ff8a80">${why}</p>` : ''}<div class="gc-list">${rows}</div>${via && (live.on || pub) ? '<p class="muted-note">Flying leaves the online city.</p>' : ''}${via ? '' : '<p class="muted-note">Fly from any 🛫 airbase.</p>'}`,
      // On a launch pad the main button is the ride home to Port Sol.
      button: via === 'rocket' && !why ? 'Return to Port Sol' : 'Close',
      onAction: () => { if (!(via === 'rocket' && fly('port', via))) ui.hide(); },
      onRender: panel => {
        panel.querySelectorAll('[data-fly]').forEach(b => b.addEventListener('click', () => fly(b.dataset.fly, via)));
        // A pin only jumps to its card: the fare button is what spends money.
        panel.querySelectorAll('[data-pin]').forEach(pin => pin.addEventListener('click', () => {
          panel.querySelectorAll('[data-row]').forEach(row => {
            const on = row.dataset.row === pin.dataset.pin;
            row.style.outline = on ? '2px solid #ffd54f' : '';
            if (on) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          });
        }));
      },
    });
  }
  function openCasino(m) {
    if (stars) return say('The doorman shakes his head', 'Lose the police first', 2, '#ff8a80');
    GCCasino.open({
      ui, name: m.name,
      cash: () => s.cash,
      pay: n => { s.cash += n; },
      played: (game, net) => {
        if (net > 0) s.casinoWon = (s.casinoWon || 0) + net;
        if (net >= 5000) Arcade.flag('getaway-jackpot');
        persist();
      },
      leave: () => ui.hide(),
    });
  }

  // Where you come in: by the pier or the pad, with a car waiting.
  function arrive() {
    const via = s.arrive, m = via && markerOf(via);
    s.arrive = null;
    if (!m) return false;
    if (X) say(`Welcome to ${X.name}`, X.blurb, 5, '#b3e5fc');
    player.x = m.x; player.y = m.y + 48; player.a = Math.PI / 2;
    makeCar(ON_MOON ? 'rover' : s.owned[s.owned.length - 1], m.x + 70, m.y + 75, 0, 'parked');
    if (WORLD_ID === 'port') { Arcade.flag('getaway-port'); say('Welcome to Port Sol', ACT2_TEXT.portIntro, 4, '#4fc3f7'); }
    if (WORLD_ID === 'moon') { Arcade.flag('getaway-moon'); say('The Moon', 'Low gravity: ramps send you flying. No police up here.', 4, '#90caf9'); }
    return true;
  }

  // Act 2 of the story: chapters 8 to 14, across all three worlds. Each starts at that world's
  // story marker (Vinnie's Diner, the Lighthouse Cafe, Mission Control).
  const ACT1 = STORY.length;
  const ACT2_TEXT = {
    "chapters": [
      {
        "who": "Vinnie",
        "lines": [
          "Your name is on every front page in town. So is Kane's. The company that paid him isn't mentioned once.",
          "\"Meridian will come looking, kid. Own a door they can't kick in: buy a place at Skyline Realty, then swing back.\""
        ]
      },
      {
        "who": "Mara",
        "lines": [
          "\"I traced Kane's pay. Meridian sends it through the Tidewater Crew in Port Sol, who ship them stolen cars.\"",
          "\"Tonight's cargo is a marked Bulldog 4x4. Grab it, drop it at the Export Docks, and their ferry pass is yours.\""
        ]
      },
      {
        "who": "Captain Inez",
        "lines": [
          "Port Sol's market bustles under bright awnings; police hover like curious gulls.",
          "\"Captain Inez. Mara says you're after Meridian. Show me first: hit a shop, lose the cuffs, then meet me at the Lighthouse Cafe.\""
        ]
      },
      {
        "who": "Captain Inez",
        "lines": [
          "\"You cracked Tidewater's yacht vault? That was Meridian's money. Every cop they pay is coming for you.\"",
          "\"Shake off the patrols and come back. There's someone who knows where the money goes.\""
        ]
      },
      {
        "who": "Dr. Juno Park",
        "lines": [
          "\"Dr. Juno Park. I built Meridian's rockets until Director Voss took my launch money and my seat.\"",
          "\"My guidance chip is in a Pip Compact that Tidewater swiped. Bring it to the Space Center, then lose the bribed cruisers.\""
        ]
      },
      {
        "who": "Dr. Juno Park",
        "lines": [
          "\"Voss runs Meridian from the Moon, out of reach of every newspaper. Not out of reach of us.\"",
          "\"Tidewater tipped off the police. Lose them all and get to the pad before they close the gates!\""
        ]
      },
      {
        "who": "Dr. Juno Park",
        "lines": [
          "Moon dust drifts past the rover. Juno's voice crackles over the radio.",
          "\"Meridian mines this place. Five rocks for proof, one low-gravity stunt past their sensors, then back to Moon Base.\""
        ]
      }
    ],
    "ending": "\"From the diner to the Moon, and Voss has bolted for the far side. Don't let the trail go cold: Juno is waiting at Mission Control.\"",
    "portIntro": "\"Welcome ashore, speedster. Meridian's cars leave from these docks. Let's change that.\""
  };
  const ACT2 = [
    { title: 'Headlines', world: 'city', reward: 3000,
      steps: [{ t: 'prop', n: 1, label: 'Buy a property at 🏢 Skyline Realty' }, { t: 'goto', to: 'story', label: "Back to Vinnie's Diner" }] },
    { title: 'Ferry Tickets', world: 'city', reward: 6000,
      steps: [{ t: 'steal', car: 'beast', label: "Steal the Tidewater Crew's marked Bulldog 4x4" }, { t: 'deliver', to: 'docks', minHp: 0.6, label: 'Deliver it to the 🚢 Export Docks (keep it above 60%)' }] },
    { title: 'New Port, New Rules', world: 'port', reward: 5000,
      steps: [{ t: 'holdup', label: 'Hold up a Port Sol shop' }, { t: 'lose', label: 'Lose the police' }, { t: 'goto', to: 'story', label: 'Back to the ☕ Lighthouse Cafe' }] },
    { title: 'Salt and Sirens', world: 'port', reward: 12000, needs: () => (s.heistDone[6] ? '' : 'Inez wants the 🛥️ Marina Yacht Vault cracked first (it opens once you\'ve done the City Bank).'),
      steps: [{ t: 'stars', n: 3, why: "Tidewater's paid-off patrols!" }, { t: 'lose', label: 'Shake off the patrols' }, { t: 'goto', to: 'story', label: 'Back to the ☕ Lighthouse Cafe' }] },
    { title: 'Launch Window', world: 'port', reward: 15000, needs: () => (Object.keys(s.guns || {}).length ? '' : 'Juno says you\'ll need a gun: Bullseye Guns has a shop here too.'),
      steps: [{ t: 'steal', car: 'compact', label: 'Steal the marked Pip Compact (the chip is in the glovebox)' }, { t: 'deliver', to: 'rocket', minHp: 0.5, label: 'Bring it to the 🚀 Space Center' }, { t: 'stars', n: 2, why: 'Bribed cruisers!' }, { t: 'shoot', n: 2, label: 'Disable 2 police cruisers' }, { t: 'lose', label: 'Lose the police' }, { t: 'goto', to: 'rocket', label: 'Meet Juno at the 🚀 Space Center' }] },
    { title: 'Liftoff', world: 'port', reward: 20000, launch: true,
      steps: [{ t: 'stars', n: 4, why: 'Tidewater tipped off the police!' }, { t: 'lose', label: 'Lose the 4-star chase' }, { t: 'goto', to: 'rocket', label: 'Get to the 🚀 launch pad' }] },
    { title: 'Sea of Tranquility', world: 'moon', reward: 50000, act2: true,
      steps: [{ t: 'rocks', n: 5, label: 'Collect 5 moon rocks' }, { t: 'stunt', n: 1, label: 'Land a new stunt jump in low gravity' }, { t: 'goto', to: 'hideout', label: 'Drive back to the 🏠 Moon Base' }] },
  ];
  ACT2.forEach((ch, i) => { const t = ACT2_TEXT.chapters[i]; ch.who = t.who; ch.lines = t.lines; STORY.push(ch); });

  // Act 3: chapters 15 to 19. Voss runs from the Moon and the trail leads back to the diner.
  STORY.push(
    { title: 'Tyre Tracks', world: 'moon', who: 'Dr. Juno Park', reward: 30000,
      lines: ['"Those rocks prove what Meridian dug up. They don\'t put Voss in a cell."', '"Voss left a rover behind in a hurry. Its navigator knows where they went. Get it to the Launch Pad in one piece."'],
      steps: [{ t: 'steal', car: 'rover', label: "Take Voss's marked Moon Rover" }, { t: 'deliver', to: 'rocket', minHp: 0.6, label: 'Bring it to the 🚀 Launch Pad (keep it above 60%)' }] },
    { title: 'Drill Bay Nine', world: 'farside', who: 'Chief Okoro', reward: 40000,
      lines: ['"Juno sent you? Voss came through here and bought every guard we have."', '"Lead them off my crew, lose them, then we talk."'],
      steps: [{ t: 'stars', n: 3, why: "Voss's guards!" }, { t: 'lose', label: 'Lose Colony Security' }, { t: 'goto', to: 'story', label: 'Back to Drill Bay Nine' }] },
    { title: 'Last Transmission', world: 'shackle', who: 'Dr. Imani', reward: 45000,
      lines: ['"Okoro says you are looking for a Director. My telescope heard one."', '"A single message, sent to Port Sol: bring the boat. Take my rover to the pad and go."'],
      steps: [{ t: 'steal', car: 'rover', label: 'Take the marked Moon Rover' }, { t: 'deliver', to: 'rocket', minHp: 0.5, label: 'Drive to the 🚀 Launch Pad' }] },
    { title: 'The Boat', world: 'port', who: 'Captain Inez', reward: 50000,
      lines: ['"Voss landed an hour ago. Tidewater is holding a Vento Sport for the ride to the boat."', '"No car, no boat. Take it to the Export Docks and Voss has to run home the long way."'],
      steps: [{ t: 'steal', car: 'sports', label: "Steal Voss's marked Vento Sport" }, { t: 'deliver', to: 'docks', minHp: 0.6, label: 'Deliver it to the 🚢 Export Docks' }, { t: 'lose', label: 'Lose any cops' }, { t: 'goto', to: 'story', label: 'Back to the ☕ Lighthouse Cafe' }] },
    { title: 'Where It Started', world: 'city', who: 'Vinnie', reward: 100000, final: true,
      lines: ['"Your Director is in town, kid, buying back Kane\'s ledger. Only I\'ve still got it."', '"Every cop Meridian ever paid wants it. Get it to the City Herald."'],
      steps: [{ t: 'stars', n: 5, why: 'Every paid cop in town!' }, { t: 'lose', label: 'Lose them all' }, { t: 'goto', to: 'herald', label: 'Take the ledger to the 📰 City Herald' }] },
  );

  // One boss per world, in the main story, and one to finish each side quest.
  if (LOCAL_STORY) addBoss(LOCAL_STORY[LOCAL_STORY.length - 1]);
  for (const [title, world] of [['Blind Spots', 'city'], ['Salt and Sirens', 'port'], ['Sea of Tranquility', 'moon'], ['Drill Bay Nine', 'farside'], ['Last Transmission', 'shackle']]) if (world === WORLD_ID) addBoss(STORY.find(c => c.title === title));
  if (WORLD_ID === 'city') addBoss(STORY[STORY.length - 1], { voss: true });

  // ---------- Side stories ----------
  // Every place has two or three of its own (tales.js): three short chapters each, ending in a
  // lieutenant of Voss's with moves of its own, and a page of the Meridian file for the book.
  const cloneCh = ch => ({ ...ch, lines: [...ch.lines], steps: ch.steps.map(x => ({ ...x })) });
  const TALE_LIST = (GC_TALES.TALES[WORLD_ID] || []).map(t => ({ ...t, chapters: t.chapters.map(cloneCh) }));
  for (const t of TALE_LIST) addBoss(t.chapters[t.chapters.length - 1], { foe: t.foe });
  const TALE_TOTAL = Object.values(GC_TALES.TALES).reduce((n, l) => n + l.length, 0);
  const taleById = id => { for (const [w, l] of Object.entries(GC_TALES.TALES)) { const t = l.find(x => x.id === id); if (t) return { ...t, world: w }; } return null; };
  function filesHtml() {
    const got = s.files.map(taleById).filter(Boolean);
    if (!got.length) return '';
    return `<p style="margin:14px 0 4px"><b>The Meridian file (${got.length}/${TALE_TOTAL})</b></p>${got.map(t => `<p style="text-align:left;margin:4px 0"><b>${t.name}</b> <small>· ${WORLD_NAME(t.world)}</small><br>${t.file}</p>`).join('')}${got.length >= TALE_TOTAL ? `<p style="text-align:left"><b>The whole file.</b> ${GC_TALES.DOSSIER}</p>` : ''}`;
  }
  function startTale(t) {
    const at = s.tales[t.id] || 0, ch = t.chapters[at];
    if (!ch || mission) return;
    mission = { kind: 'story', ch, tale: t, steps: ch.steps.map(x => ({ ...x })), i: 0, label: ch.title };
    startStep();
  }
  function talePanel(t) {
    const at = s.tales[t.id] || 0, ch = t.chapters[at];
    if (!ch) return boardPanel('tales');
    const armed = !ch.steps.some(x => x.t === 'holdup' || x.t === 'shoot') || Object.keys(s.guns || {}).length;
    const blocked = !armed ? 'You\'ll need a gun for this one: try 🔫 Bullseye Guns.' : mission ? 'Finish your current job first.' : stars ? 'Lose the cops first.' : '';
    ui.show({
      title: `🗒️ ${t.name} · ${at + 1}/${t.chapters.length}: ${ch.title}`,
      html: `<p style="text-align:left"><b>${ch.who}</b></p>${ch.lines.map(l => `<p style="text-align:left">${l}</p>`).join('')}<p class="gc-cash">${money(ch.reward)}</p>${blocked ? `<p style="color:#ff8a80">${blocked}</p>` : ''}${at === t.chapters.length - 1 ? `<p class="muted-note">A showdown with ${t.foe[0]} ends this one.</p>` : ''}`,
      button: blocked ? 'Back' : 'Let\'s go',
      onAction: () => { if (blocked) return boardPanel('tales'); ui.hide(); startTale(t); },
    });
  }
  function taleChapterDone(m, ch) {
    const t = m.tale, n = (s.tales[t.id] = (s.tales[t.id] || 0) + 1), done = n >= t.chapters.length;
    earn(ch.reward, player.x, player.y - 40, ch.title);
    sfx.good();
    if (done) {
      if (!s.files.includes(t.id)) s.files.push(t.id);
      Arcade.flag('getaway-tale');
      if (s.files.length >= TALE_TOTAL) { Arcade.flag('getaway-files'); earn(150000, player.x, player.y - 70, 'The whole file'); }
      persist();
      ui.show({ title: `🗒️ ${t.name}: done`, html: `<p style="text-align:left">${t.file}</p><p class="muted-note">Added to the Meridian file in your story book (J): ${s.files.length}/${TALE_TOTAL} pages.</p>${s.files.length >= TALE_TOTAL ? `<p style="text-align:left"><b>${GC_TALES.DOSSIER}</b></p>` : ''}`, button: 'Keep playing', onAction: () => ui.hide() });
    } else {
      say(`${t.name}: ${ch.title} done`, `Next: ${t.chapters[n].title} (press B)`, 3, '#ffd54f');
      persist();
    }
  }
  function updateSurvive(dt, st) {
    st.left -= dt;
    const here = player.car || player;
    if ((st.spawnT -= dt) <= 0 && mobs.filter(o => o.wave && !o.ko).length < 5) {
      st.spawnT = 3.2;
      const p = ringPos(here, 260 + Math.random() * 80);
      spawnMob(p.x, p.y, GANG[2][Math.floor(Math.random() * GANG[2].length)], { wave: true, awake: true, pay: 0 });
    }
    if (st.left <= 0) { for (const o of mobs) if (o.wave && !o.ko) o.ko = 0.01; nextStep(); }
  }
  function ringPos(c, r) {
    for (let k = 0; k < 12; k++) {
      const a = Math.random() * TAU, x = c.x + Math.cos(a) * r, y = c.y + Math.sin(a) * r;
      if (!inBuilding(x, y, 14)) return { x, y };
    }
    return { x: c.x, y: c.y };
  }

  // ---------- Mini modes ----------
  // Short, self-contained challenges you can start anywhere from the board (B). They pay cash, keep
  // a personal best, and never touch your story.
  const MINI = {
    pit: { name: 'Brawl Pit', icon: '🥊', on: 'foot', blurb: 'Five waves of the local gang, then their champion. Fists, guns and fenders all work.' },
    rush: { name: 'Checkpoint Rush', icon: '🏁', on: 'car', blurb: 'Drive through eight rings. Each one buys you five more seconds.' },
    derby: { name: 'Demolition Derby', icon: '💥', on: 'car', blurb: 'Six old wrecks are parked round town. Smash them all in 60 seconds.' },
    range: { name: 'Shooting Range', icon: '🎯', on: 'foot', blurb: 'Pop target dummies for 45 seconds with whichever gun you have drawn. Ammo is on the house.' },
  };
  const miniBest = id => (s.mini || {})[id] || 0;
  const miniBestText = id => ({ pit: `${miniBest(id)}/6 waves`, rush: `${miniBest(id)}/8 rings`, derby: `${miniBest(id)}/6 wrecks`, range: `${miniBest(id)} targets` })[id];
  let rangeSave = null;
  function startMini(id) {
    if (mission) return say('Finish your job first', '', 2, '#ff8a80');
    if (stars) return say('Lose the cops first', '', 2, '#ff8a80');
    if ((id === 'rush' || id === 'derby') && !player.car) return say('Get in a car first', 'Press E next to one', 2.4, '#ff8a80');
    if (id === 'range' && !s.gun) return say('Draw a gun first', 'Press Q (Bullseye Guns sells them)', 2.6, '#ff8a80');
    ui.hide();
    if ((id === 'pit' || id === 'range') && player.car) exitCar(false);
    const M = MINI[id], m = mission = { kind: 'mini', mode: id, label: M.name, t: 0 };
    if (id === 'pit') { m.wave = 0; m.gap = 1.5; }
    else if (id === 'rush') { m.needsCar = true; m.i = 0; m.left = 35; m.rings = []; let from = player; for (let k = 0; k < 8; k++) { const q = randomSidewalk(350, 900, from); m.rings.push(q); from = q; } }
    else if (id === 'derby') {
      m.needsCar = true; m.left = 60; m.cars = [];
      for (let k = 0; k < 6; k++) { const q = randomSidewalk(250, 800), c = makeCar(Arcade.pick(['sedan', 'van', 'taxi', 'compact']), q.x, q.y, Math.random() * TAU, 'parked'); c.keep = c.derby = true; c.hp = Math.min(c.hp, 90); m.cars.push(c); }
    } else if (id === 'range') { m.left = 45; m.hits = 0; m.spawnT = 0; rangeSave = { id: s.gun, n: s.guns[s.gun] }; s.guns[s.gun] = 60; }
    say(M.name, M.blurb, 3.4, '#ffd54f');
  }
  function endMini(m, ok, text, pay = 0, score = 0) {
    if (mission !== m) return;
    mission = null;
    for (const c of cars) if (c.derby) { c.derby = false; c.keep = false; }
    if (rangeSave) { if (s.guns && s.guns[rangeSave.id] !== undefined) s.guns[rangeSave.id] = rangeSave.n; rangeSave = null; }
    const best = score > miniBest(m.mode);
    if (best) s.mini[m.mode] = score;
    if (pay) earn(pay, player.x, player.y - 40, m.label);
    say(ok ? `${m.label}: done!` : `${m.label}: over`, `${text}${pay ? ' · ' + money(pay) : ''}${best ? ' · new best!' : ''}`, 3.6, ok ? '#9be37a' : '#fff59d');
    if (ok) { sfx.good(); Arcade.flag('getaway-mini'); } else sfx.bad();
    persist();
  }
  function updateMini(dt) {
    const m = mission, pc = player.car, here = pc || player;
    m.t += dt;
    if (m.needsCar && !pc) return endMini(m, false, 'You left the car');
    if (m.mode === 'pit') {
      const alive = mobs.some(o => o.pit && !o.ko);
      if (alive) { m.gap = 2.2; return; }
      if ((m.gap -= dt) > 0) return;
      if (m.wave >= 6) return endMini(m, true, 'The pit is clear', 9000, 6);
      m.wave++;
      m.gap = 2.2;
      if (m.wave < 6) {
        for (let k = 0; k < 2 + m.wave; k++) { const p = ringPos(here, 220 + Math.random() * 90); spawnMob(p.x, p.y, GANG[2][k % GANG[2].length], { pit: true, awake: true, pay: 0 }); }
        say(`Wave ${m.wave} of 5`, '', 1.6, '#ffd54f');
      } else {
        const kit = BOSS_KIT[WORLD_ID] || BOSS_KIT.city;
        makeBoss([`${GANG[3]}'s Champion`, GANG[4], 480, kit[0], kit[1]], ringPos(here, 260), { pit: true, awake: true, pay: 0 });
        say('The champion steps in', MOVE_TEXT[GANG[4]], 3, '#ff5252');
      }
    } else if (m.mode === 'rush') {
      m.left -= dt;
      const r = m.rings[m.i];
      if (Math.hypot(here.x - r.x, here.y - r.y) < 48) {
        m.i++; m.left += 5;
        pops.add('+5 s', r.x, r.y - 30, { color: '#9be37a', size: 16 });
        sfx.pickup();
        if (m.i >= m.rings.length) return endMini(m, true, `${Math.ceil(m.left)} s to spare`, 2500 + Math.round(m.left) * 60, 8);
      }
      if (m.left <= 0) endMini(m, false, `${m.i}/8 rings`, m.i * 250, m.i);
    } else if (m.mode === 'derby') {
      m.left -= dt;
      const n = m.cars.filter(c => c.broken).length;
      if (n >= m.cars.length) return endMini(m, true, `All ${n} wrecked`, 3000 + Math.round(m.left) * 50, n);
      if (m.left <= 0) endMini(m, false, `${n}/6 wrecked`, n * 400, n);
    } else if (m.mode === 'range') {
      m.left -= dt;
      if (rangeSave && s.gun === rangeSave.id && s.guns[s.gun] < 5) s.guns[s.gun] = 30;
      const alive = mobs.filter(o => o.dummy && !o.ko).length;
      if (alive < 4 && (m.spawnT -= dt) <= 0) {
        m.spawnT = 0.6;
        const p = ringPos(here, 130 + Math.random() * 190);
        spawnMob(p.x, p.y, 'brawler', { dummy: true, range: true, hp: 20, max: 20, life: 6, pay: 0, awake: true });
      }
      if (m.left <= 0) endMini(m, m.hits >= 8, `${m.hits} targets`, m.hits * 250, m.hits);
    }
  }
  function miniTarget(m) {
    if (m.mode === 'rush') { const r = m.rings[m.i]; return r && { x: r.x, y: r.y, color: '#ffffff' }; }
    if (m.mode === 'derby') { let b = null, bd = Infinity; for (const c of m.cars) if (!c.broken) { const k = dist(c, player); if (k < bd) { bd = k; b = c; } } return b && { x: b.x, y: b.y, color: '#ff8a65' }; }
    return null;
  }
  function miniText(m) {
    if (m.mode === 'pit') return m.wave < 6 ? `Brawl Pit: wave ${Math.max(1, m.wave)}/5 · ${mobs.filter(o => o.pit && !o.ko).length} left` : `Brawl Pit: beat the champion`;
    if (m.mode === 'rush') return `Checkpoint Rush: ring ${m.i + 1}/8 · ${Math.ceil(m.left)} s`;
    if (m.mode === 'derby') return `Demolition Derby: ${m.cars.filter(c => c.broken).length}/6 wrecked · ${Math.ceil(m.left)} s`;
    return `Shooting Range: ${m.hits} hit · ${Math.ceil(m.left)} s`;
  }

  // ---------- The board (B) ----------
  function boardPanel(tab = 'tales') {
    if (area) return;
    const tabs = [['tales', 'Side stories'], ['mini', 'Mini modes'], ['files', 'File']];
    let body = '';
    if (tab === 'tales') {
      body = TALE_LIST.map(t => {
        const at = s.tales[t.id] || 0, done = at >= t.chapters.length;
        return `<div class="gc-row"><span class="gc-ico">${done ? '✅' : '🗒️'}</span><span class="gc-info"><b>${t.name}</b> <em>${Math.min(at, t.chapters.length)}/${t.chapters.length}</em><small>${done ? 'Finished · ' + t.who : `${t.who}: ${t.blurb}`}${done ? '' : ` · next: ${t.chapters[at].title}`}</small></span>
          <button class="btn gc-buy" type="button" data-tale="${t.id}" ${done ? 'disabled' : ''}>${done ? 'Done' : at ? 'Continue' : 'Start'}</button></div>`;
      }).join('') + `<p class="muted-note" style="margin-top:8px">${Object.entries(GC_TALES.TALES).filter(([id]) => id !== WORLD_ID).map(([id, l]) => `${placeIcon(id)} ${WORLD_NAME(id)} ${l.reduce((n, t) => n + Math.min(s.tales[t.id] || 0, 3), 0)}/${l.length * 3}`).join(' · ')}</p>`;
    } else if (tab === 'mini') {
      body = Object.entries(MINI).map(([id, M]) => `<div class="gc-row"><span class="gc-ico">${M.icon}</span><span class="gc-info"><b>${M.name}</b> <em>${M.on === 'car' ? 'in a car' : 'on foot'}</em><small>${M.blurb} Best: ${miniBestText(id)}</small></span>
          <button class="btn gc-buy" type="button" data-mini="${id}">Play</button></div>`).join('');
    } else {
      body = `<div style="max-height:46vh;overflow-y:auto">${filesHtml() || '<p class="muted-note">Finish a side story and a page of the Meridian file turns up here.</p>'}</div>`;
    }
    ui.show({
      title: `📋 ${WORLD_NAME(WORLD_ID)} board`,
      html: `<div class="gc-tabs">${tabs.map(([id, label]) => `<button class="btn ${tab === id ? '' : 'secondary'}" type="button" data-btab="${id}">${label}</button>`).join('')}</div><div class="gc-list">${body}</div><p style="font-size:12px;color:var(--muted)">Side stories: ${s.files.length}/${TALE_TOTAL} pages of the Meridian file.</p>`,
      button: 'Close',
      onAction: () => ui.hide(),
      onRender: panel => {
        panel.querySelectorAll('[data-btab]').forEach(b => b.addEventListener('click', () => boardPanel(b.dataset.btab)));
        panel.querySelectorAll('[data-tale]').forEach(b => b.addEventListener('click', () => talePanel(TALE_LIST.find(t => t.id === b.dataset.tale))));
        panel.querySelectorAll('[data-mini]').forEach(b => b.addEventListener('click', () => startMini(b.dataset.mini)));
      },
    });
  }

  // ---------- PvP online: bounties and player cops (opt-in) ----------
  // Free roam stays friendly unless you switch PvP on. With it on, being wanted (2★ or more) puts a
  // bounty on you that other PvP players can see. Ram a wanted player's car (or, as a player cop,
  // catch them on foot) to bust them: their game checks it, they pay the fine, and you get the
  // bounty. Player cops ("on duty") get an Interceptor and 1.5× bounties; break the law and you're
  // off duty. Shake a player cop off your tail for an escape bonus.
  const bountyOf = () => (s.pvp && !s.pvpCop && stars >= 2 ? 300 * stars : 0);
  let pvpShield = 0, pvpPaidT = 0, huntedT = -99, huntedBy = '';
  function sendTo(f, type, data) {
    if (f === friend) live.send(type, data);
    else if (pub && f.slot !== undefined) pub.lobby.send(type, data, f.slot);
  }
  function setPvp(on) {
    s.pvp = !!on;
    if (!on) s.pvpCop = false;
    persist();
  }
  function setDuty(on) {
    if (on && stars) { say('Not while you\'re wanted', 'Lose the police first', 2, '#ff8a80'); return false; }
    s.pvpCop = !!on && s.pvp;
    if (s.pvpCop) {
      if (player.car) exitCar(true);
      const c = makeCar('police', player.x + 40, player.y + 40, player.a, 'parked');
      player.x = c.x; player.y = c.y;
      enterNearest();
      say('On duty', 'Catch wanted players (💰 on their tag) to collect their bounty', 3, '#64b5f6');
    }
    persist();
    return true;
  }
  // Called every frame for each other player you can see.
  function pvpTouch(f, rel, dt) {
    f.tagCool = Math.max(0, (f.tagCool || 0) - dt);
    if (!s.pvp || !f.pvp || !f.bounty || f.tagCool > 0) return;
    const pc = player.car, d = Math.hypot(f.x - player.x, f.y - player.y);
    const rammed = pc && f.car && rel > 150 && d < (pc.T.len + CARS[f.car].len) * 0.5;
    const nabbed = !pc && !f.car && s.pvpCop && d < 26;
    if (rammed || nabbed) { f.tagCool = 3; sendTo(f, 'pvp-tag', {}); say(`Tagged ${f.name || "them"}!`, 'Waiting for the bust…', 1.4, '#64b5f6'); }
  }
  function onPvp(f, type, d) {
    if (type === 'pvp-tag') {
      const b = bountyOf();
      if (!b || pvpShield > 0 || area) return;
      pvpShield = 30;
      sendTo(f, 'pvp-paid', { n: b });
      busted(Math.min(s.cash, b), f.name);
    } else if (type === 'pvp-paid') {
      const n = clamp(+d.n || 0, 0, 300 * MAX_STARS);
      if (!n || !s.pvp || time < pvpPaidT) return;
      pvpPaidT = time + 8;
      s.bounties = (s.bounties || 0) + 1;
      Arcade.flag('getaway-bounty');
      earn(n * (s.pvpCop ? 1.5 : 1), player.x, player.y - 40, `Bounty: ${f.name}`, 'bounty');
      say(`You busted ${f.name}!`, 'Bounty collected', 2.6, '#64b5f6');
      sfx.good();
      persist();
    }
  }
  function updatePvp(dt) {
    pvpShield = Math.max(0, pvpShield - dt);
    if (s.pvpCop && stars) { s.pvpCop = false; say('Off duty', 'You broke the law: no badge for you', 2.4, '#ff8a80'); }
    if (!s.pvp || !stars) return;
    for (const f of others()) if (f.pvp && f.cop && Math.hypot(f.x - player.x, f.y - player.y) < 700) { huntedT = time; huntedBy = f.name; }
  }
  // Called when you lose the police: a player cop chasing you in the last 20 s pays an escape bonus.
  function pvpEscaped(n) {
    if (s.pvp && n >= 2 && time - huntedT < 20) { earn(150 * n, player.x, player.y - 60, `Shook ${huntedBy}`, 'shook'); huntedT = -99; }
  }
  // The wanted list: every PvP player with a bounty, nearest first.
  function drawBountyList() {
    if (!s.pvp) return;
    const list = others().filter(f => f.pvp && f.bounty).map(f => ({ f, d: Math.hypot(f.x - player.x, f.y - player.y) })).sort((a, b) => a.d - b.d).slice(0, 4);
    let y = 96;
    Gfx.text(ctx, s.pvpCop ? '👮 ON DUTY' : '⚔️ PvP ON', W - 16, y, { size: 12, align: 'right', color: s.pvpCop ? '#64b5f6' : '#ff8a80' });
    for (const { f, d } of list) {
      y += 18;
      const a = Math.atan2(f.y - player.y, f.x - player.x);
      const arrow = '→↘↓↙←↖↑↗'[(Math.round(a / (Math.PI / 4)) + 8) % 8];
      Gfx.text(ctx, `🎯 ${f.name} ${'★'.repeat(f.stars)} 💰${money(f.bounty)} · ${Math.round(d / 10)} m ${arrow}`, W - 16, y, { size: 12, align: 'right', color: '#ffe0b2' });
    }
    if (bountyOf()) Gfx.text(ctx, `💰 Bounty on you: ${money(bountyOf())}`, W - 16, y + 20, { size: 12, align: 'right', color: '#ff5252' });
  }

  // ---------- Online: two friends in one city (live.js) ----------
  // The city is the same for everyone (it's seeded), so nothing big has to be sent. Each player
  // keeps their own save, cash, jobs, traffic and police; what goes back and forth is where you
  // are and what you're driving, 15 times a second. On top of that: bumping into each other,
  // "Join my friend" to meet up, and a head-to-head race to a finish line you both see.

  const FRIEND_COLOR = '#26c6da';
  const friend = { x: 0, y: 0, a: 0, car: null, color: '#fff', z: 0, walk: 0, stars: 0, net: null };
  let netT = 0, onlineError = '';
  const live = Live.create({
    ui,
    tag: 'getaway',
    label: 'Free roam',
    title: 'Free roam',
    onReady: () => { friend.net = null; ui.hide(); say('Online with a friend', 'You each keep your own cash, jobs and police. Pause for a race!', 3.2, FRIEND_COLOR); },
    onEvent: onNet,
    onState: d => {
      if (!d) return;
      const first = !friend.net;
      friend.net = { ...d, at: performance.now() };
      if (first) { friend.x = +d.x || 0; friend.y = +d.y || 0; friend.a = +d.a || 0; }
      friend.name = live.them;
      ingest(friend, d);
    },
    onGone: lost => {
      friend.net = null;
      if (mission && mission.kind === 'duel') mission = null;
      say(lost ? 'Lost the connection' : `${live.them} left the city`, '', 2.4, FRIEND_COLOR);
    },
    onCancel: msg => { onlineError = msg || ''; showIntro(); },
  });
  const online = () => live.on && !!friend.net;

  // ---------- Public lobby: up to 8 players in one city (public-lobby.js) ----------
  // Like a friend session, with whoever drops in. Everyone keeps their own save, jobs, traffic and
  // police; you see each other drive and walk about, and bump cars.
  const CROWD_COLORS = ['#ffb74d', '#81c784', '#f06292', '#64b5f6', '#ba68c8', '#4db6ac', '#fff176', '#ff8a65'];
  const crowd = new Map();      // slot -> puppet
  let pub = null, pubError = '', pubToken = 0;
  const pubOn = () => !!pub;
  const addPuppet = (slot, name) => crowd.set(slot, { slot, x: 0, y: 0, a: 0, car: null, color: '#fff', z: 0, walk: 0, stars: 0, net: null, name: String(name || 'Player').slice(0, 24), tagColor: CROWD_COLORS[slot % CROWD_COLORS.length] });
  async function joinPub(reshow) {
    live.leave(); friend.net = null;
    const token = ++pubToken;
    ui.show({ title: 'Finding a public city…', html: Relay.CONNECTING, button: 'Cancel', onAction: () => { pubToken++; reshow(); }, onRender: Relay.ticker });
    try {
      const lobby = await PublicLobby.join(ID, {
        onJoined: d => { addPuppet(d.slot, d.name); say(`${d.name} rolled into town`, '', 1.8, '#ffe0b2'); },
        onLeft: d => { crowd.delete(d.slot); if (d.name) say(`${d.name} left town`, '', 1.6, '#cfd8dc'); },
        onState: (slot, st) => {
          const p = crowd.get(slot);
          if (!p || !st) return;
          const first = !p.net;
          p.net = { ...st, at: performance.now() };
          if (first) { p.x = +st.x || 0; p.y = +st.y || 0; p.a = +st.a || 0; }
          ingest(p, st);
        },
        onEvent: (from, type, data) => {
          const p = crowd.get(from);
          if (!p || typeof type !== 'string') return;
          if (type.startsWith('pvp-')) onPvp(p, type, data || {});
          else if (SHARED_EVENTS.has(type)) onShared(p, type, data || {});
        },
        onClosed: () => { leavePub(); say('Lost the connection', 'You\'re back on your own', 2.4, '#ff8a80'); },
      });
      if (token !== pubToken) return lobby.leave();
      pub = { lobby };
      crowd.clear();
      for (const [slot, name] of lobby.names) if (slot !== lobby.slot) addPuppet(slot, name);
      Arcade.flag('getaway-public');
      ui.hide();
      say('Public city', `${lobby.names.size} player${lobby.names.size === 1 ? '' : 's'} in town. Everyone keeps their own cash and cops.`, 3, '#ffe0b2');
    } catch (e) {
      if (token !== pubToken) return;
      pubError = e.message || "Couldn't join a public city.";
      reshow();
    }
  }
  function leavePub() {
    if (pub) pub.lobby.leave();
    pub = null;
    crowd.clear();
  }

  function onlineHtml() {
    if (live.on) {
      return `<p class="bf-label" style="color:${FRIEND_COLOR};text-align:left;margin:10px 0 4px">Online with ${Online.escape(live.them)}</p>
        <div class="menu">
          <button class="btn secondary" type="button" data-race ${online() && !mission ? '' : 'disabled'}>🏁 Race ${Online.escape(live.them)} to a finish line</button>
          <button class="btn secondary" type="button" data-meet ${online() ? '' : 'disabled'}>📍 Join my friend</button>
          ${pvpHtml()}
          <button class="btn secondary" type="button" data-leave-online>Leave online</button>
        </div>`;
    }
    if (pub) {
      return `<p class="bf-label" style="color:#ffe0b2;text-align:left;margin:10px 0 4px">In a public city · ${pub.lobby.names.size} player${pub.lobby.names.size === 1 ? '' : 's'}</p>
        <div class="menu">${pvpHtml()}<button class="btn secondary" type="button" data-leave-pub>Leave the public city</button></div>`;
    }
    if (!live.enabled()) return '';
    const err = onlineError || pubError;
    onlineError = ''; pubError = '';
    return `<p style="text-align:left;margin:10px 0 4px;font-size:13px"><b>Public city:</b> drop into a city with up to 7 other players.</p>
      <div class="menu"><button class="btn" type="button" data-pub>Join a public city</button></div>
      <p style="text-align:left;margin:10px 0 4px;font-size:13px"><b>Play with a friend online:</b> drive the same city together, meet up and race each other.</p>
      ${live.html()}<p class="error">${Online.escape(err)}</p>`;
  }
  function pvpHtml() {
    return `<button class="btn secondary" type="button" data-pvp>${s.pvp ? '⚔️ PvP is ON: switch to friendly free roam' : '⚔️ Turn on PvP (bounties on wanted players)'}</button>
      ${s.pvp ? `<button class="btn secondary" type="button" data-duty ${!s.pvpCop && stars ? 'disabled' : ''}>${s.pvpCop ? '👮 Go off duty' : '👮 Go on duty as a player cop'}</button>` : ''}`;
  }
  function wireOnline(panel, reshow) {
    live.wire(panel);
    panel.querySelector('[data-pvp]')?.addEventListener('click', () => { setPvp(!s.pvp); reshow(); });
    panel.querySelector('[data-duty]')?.addEventListener('click', () => { if (setDuty(!s.pvpCop)) ui.hide(); });
    panel.querySelector('[data-pub]')?.addEventListener('click', () => joinPub(reshow));
    panel.querySelector('[data-leave-pub]')?.addEventListener('click', () => { leavePub(); reshow(); });
    panel.querySelector('[data-race]')?.addEventListener('click', () => { ui.hide(); challenge(); });
    panel.querySelector('[data-meet]')?.addEventListener('click', () => { ui.hide(); meetUp(); });
    panel.querySelector('[data-leave-online]')?.addEventListener('click', () => {
      if (mission && mission.kind === 'duel') mission = null;
      live.leave();
      friend.net = null;
      reshow();
    });
  }

  function onNet(name, d) {
    d = d || {};
    if (typeof name === 'string' && name.startsWith('pvp-')) { friend.name = live.them; return onPvp(friend, name, d); }
    if (SHARED_EVENTS.has(name)) { friend.name = live.them; return onShared(friend, name, d); }
    if (name === 'race') {
      // Your friend wants a race. Say no if you're in the middle of something.
      if (mission || bustT > 0) return live.send('race-busy', { why: mission ? mission.label || 'a job' : 'busted' });
      live.send('race-ok', {});
      startDuel(+d.x, +d.y);
    } else if (name === 'race-ok' && pendingRace) {
      startDuel(pendingRace.x, pendingRace.y);
      pendingRace = null;
    } else if (name === 'race-busy') {
      pendingRace = null;
      say(`${live.them} is busy`, `They're on ${String(d.why || 'a job').slice(0, 30)}`, 2.2, '#ff8a80');
    } else if (name === 'race-won' && mission && mission.kind === 'duel') {
      mission = null;
      Relay.result('l');
      say(`${live.them} won the race`, `They crossed the line in ${(+d.t || 0).toFixed(1)} s`, 3, '#ff8a80');
      sfx.bad();
    } else if (name === 'race-quit' && mission && mission.kind === 'duel') {
      mission = null;
      Relay.result('w');
      earn(250, player.x, player.y - 40, 'Walkover', 'walkover');
      say(`${live.them} gave up`, 'The race is yours', 2.6, '#9be37a');
    }
  }

  // A finish line about as far from you as from your friend, a good drive away for both.
  let pendingRace = null;
  function challenge() {
    if (!online() || mission) return;
    const me = player.car || player, f = friend;
    const mid = { x: (me.x + f.x) / 2, y: (me.y + f.y) / 2 };
    let best = null, bs = Infinity;
    for (let k = 0; k < 40; k++) {
      const p = randomSidewalk(1300, 3400, mid);
      const d1 = Math.hypot(p.x - me.x, p.y - me.y), d2 = Math.hypot(p.x - f.x, p.y - f.y);
      const sc = Math.abs(d1 - d2) + Math.max(0, 1300 - Math.min(d1, d2)) * 2;
      if (sc < bs) { bs = sc; best = p; }
    }
    pendingRace = { x: Math.round(best.x), y: Math.round(best.y) };
    live.send('race', pendingRace);
    say('Challenge sent', `Waiting for ${live.them}…`, 2, FRIEND_COLOR);
  }
  function startDuel(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    mission = { kind: 'duel', dest: { x, y }, countdown: 3, t: 0, label: `Race vs ${live.them}` };
    say(`Race vs ${live.them}!`, 'First to the green finish line wins. Any car, any route.', 3, '#69f0ae');
  }
  function updateDuel(dt) {
    const m = mission;
    if (!online()) { mission = null; return; }
    if (m.countdown > 0) {
      const before = Math.ceil(m.countdown);
      m.countdown -= dt;
      if (Math.ceil(m.countdown) !== before) Arcade.tone({ freq: m.countdown <= 0 ? 880 : 440, dur: 0.15, type: 'square', vol: 0.05 });
      if (m.countdown <= 0) say('GO!', '', 0.8, '#69f0ae');
      // Hold still until the lights change.
      if (player.car) player.car.vx = player.car.vy = 0;
      else player.vx = player.vy = 0;
      return;
    }
    m.t += dt;
    const here = player.car || player;
    if (Math.hypot(here.x - m.dest.x, here.y - m.dest.y) < 45) {
      mission = null;
      live.send('race-won', { t: Math.round(m.t * 10) / 10 });
      Relay.result('w');
      Arcade.flag('getaway-friend-race');
      earn(500, here.x, here.y - 40, 'Race win', 'raceWin');
      say(`You beat ${live.them}!`, `${m.t.toFixed(1)} s`, 3, '#9be37a');
      sfx.good();
      persist();
    } else if (m.t > 300) {
      mission = null;
      live.send('race-quit', {});
      say('Race timed out', '', 2, '#ff8a80');
    }
  }

  // Jump next to your friend, as long as nobody's chasing you and you're not on a job.
  function meetUp() {
    if (!online()) return;
    if (stars > 0) return say('Not with the cops after you', 'Lose them first', 2, '#ff8a80');
    if (mission) return say('Finish your job first', '', 2, '#ff8a80');
    const back = friend.a + Math.PI;
    let x = friend.x, y = friend.y;
    for (const [da, d] of [[0, 70], [0.6, 70], [-0.6, 70], [Math.PI / 2, 45], [-Math.PI / 2, 45], [0, 0]]) {
      const tx = friend.x + Math.cos(back + da) * d, ty = friend.y + Math.sin(back + da) * d;
      if (!inBuilding(tx, ty, player.car ? 24 : 10)) { x = tx; y = ty; break; }
    }
    if (player.car) {
      const c = player.car;
      c.x = x; c.y = y; c.a = friend.a; c.vx = c.vy = 0; c.z = 0;
    }
    player.x = x; player.y = y; player.a = friend.a;
    cam.x = x - W / 2 / cam.z; cam.y = y - H / 2 / cam.z;
    cam3.ready = false;
    say(`Met up with ${live.them}`, '', 1.6, FRIEND_COLOR);
  }

  function myState() {
    const c = player.car, r = v => Math.round(v * 10) / 10;
    const o = c || player;
    return chaseState({ x: r(o.x), y: r(o.y), a: Math.round((c ? c.a : player.a) * 100) / 100, vx: r(o.vx || 0), vy: r(o.vy || 0), c: c ? c.type : 0, col: c ? c.color : 0, z: c ? r(c.z) : 0, w: r(player.walk % 100), st: stars, in: area ? 1 : 0, wd: WORLD_ID, pv: s.pvp ? 1 : 0, cop: s.pvpCop ? 1 : 0, bt: bountyOf() });
  }
  function updateOnline(dt) {
    updateShared(dt);
    if (!live.on && !pub) return;
    netT -= dt;
    if (netT <= 0) {
      netT = 1 / 15;
      const st = myState();
      if (live.on) live.state(st);
      if (pub) pub.lobby.state(st);
    }
    if (live.on) easePuppet(friend, dt);
    for (const p of crowd.values()) easePuppet(p, dt);
  }
  // Ease someone's puppet toward where they should be by now, and bump cars with them.
  function easePuppet(f, dt) {
    const n = f.net;
    if (!n) return;
    const lag = Math.min(0.2, (performance.now() - n.at) / 1000);
    const tx = (+n.x || 0) + (+n.vx || 0) * lag, ty = (+n.y || 0) + (+n.vy || 0) * lag;
    if (Math.hypot(tx - f.x, ty - f.y) > 200) { f.x = tx; f.y = ty; }
    else { f.x = Gfx.approach(f.x, tx, 14, dt); f.y = Gfx.approach(f.y, ty, 14, dt); }
    f.a += angDiff(+n.a || 0, f.a) * Math.min(1, dt * 14);
    f.car = CARS[n.c] ? n.c : null;
    f.color = typeof n.col === 'string' && /^#[0-9a-f]{3,8}$/i.test(n.col) ? n.col : '#ffffff';
    f.z = +n.z || 0;
    f.walk = +n.w || 0;
    f.stars = clamp(n.st | 0, 0, MAX_STARS);
    f.inside = !!n.in;
    f.world = WORLDS[n.wd] ? n.wd : 'city';
    f.pvp = !!n.pv; f.cop = !!n.cop; f.bounty = clamp(+n.bt || 0, 0, 300 * MAX_STARS);
    if (f.world !== WORLD_ID) return;
    // Bumping into their car: you bounce off on your screen, and they do on theirs.
    const pc = player.car;
    if (pc && f.car && !f.inside && f.z < 6 && pc.z < 6) {
      const dx = pc.x - f.x, dy = pc.y - f.y, d = Math.hypot(dx, dy);
      const min = (pc.T.len + CARS[f.car].len) * 0.42;
      if (d > 0.01 && d < min) {
        const nx = dx / d, ny = dy / d;
        pc.x += nx * (min - d); pc.y += ny * (min - d);
        const rel = (pc.vx - (+n.vx || 0)) * nx + (pc.vy - (+n.vy || 0)) * ny;
        if (rel < 0) {
          pc.vx -= nx * rel * 1.3; pc.vy -= ny * rel * 1.3;
          if (-rel > 80) { shake.add(Math.min(0.5, -rel / 900)); sfx.crash(-rel); damage(pc, -rel * 0.02); }
          f.lastRel = -rel;
        }
      }
    }
    pvpTouch(f, f.lastRel || 0, dt);
    f.lastRel = 0;
  }

  // Everyone else you can see: your friend (live.js) and the people in your public lobby.
  function others() {
    const out = [];
    if (online() && !friend.inside && (friend.world || 'city') === WORLD_ID) { friend.name = live.them; friend.tagColor = FRIEND_COLOR; out.push(friend); }
    for (const p of crowd.values()) if (p.net && !p.inside && (p.world || 'city') === WORLD_ID) out.push(p);
    return out;
  }
  const puppetCar = f => ({ type: f.car, T: CARS[f.car], color: f.color, x: f.x, y: f.y, z: f.z, a: f.a, role: 'friend', honk: 0, broken: false, siren: 0 });
  const puppetTag = f => `${f.cop ? '👮 ' : ''}${f.name}${f.stars ? ' ' + '★'.repeat(f.stars) : ''}${s.pvp && f.pvp && f.bounty ? ` 💰${money(f.bounty)}` : ''}`;
  function drawPuppet2d(f) {
    if (f.car) drawCar(puppetCar(f));
    else drawPerson(f.x, f.y, f.a, f.tagColor, '#ffe0bd', f.walk, false);
    Gfx.text(ctx, puppetTag(f), f.x, f.y - (f.car ? 32 : 22), { size: 13, color: f.tagColor, width: 3 });
  }
  function drawFriend3d() {
    for (const f of others()) {
      if (Math.hypot(f.x - player.x, f.y - player.y) > 1300) continue;
      if (f.car) {
        M4.trs(model, f.x, groundAt(f.x, f.y) + f.z, f.y, -f.a);
        G3.draw(carMesh(f.car, f.color), model);
      } else drawPerson3d(f.x, f.y, f.a, f.tagColor, '#ffe0bd', f.walk, false);
    }
  }
  function friendTag3d() {
    for (const f of others()) {
      const d = Math.hypot(f.x - player.x, f.y - player.y);
      if (d > 1300) continue;
      const q = project(f.x, groundAt(f.x, f.y) + (f.car ? 34 : 26), f.y);
      if (q && q.x > 0 && q.x < W && q.y > 0 && q.y < H) Gfx.text(ctx, puppetTag(f), q.x, q.y, { size: clamp(14 * 300 / q.w, 11, 16), color: f.tagColor, width: 3 });
    }
  }
  // An arrow at the screen's edge pointing to your friend (Classic view).
  function friendArrow2d() {
    if (!online()) return;
    const sx = (friend.x - cam.x) * cam.z, sy = (friend.y - cam.y) * cam.z, m = 40;
    if (sx > m && sx < W - m && sy > m && sy < H - m) return;
    const cx = W / 2, cy = H / 2, a = Math.atan2(sy - cy, sx - cx);
    const k = Math.min((W / 2 - m) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - m) / Math.abs(Math.sin(a) || 1e-6));
    ctx.save();
    ctx.translate(cx + Math.cos(a) * k, cy + Math.sin(a) * k);
    ctx.rotate(a);
    ctx.scale(0.75, 0.75);
    ctx.fillStyle = FRIEND_COLOR;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(-10, -13); ctx.lineTo(-4, 0); ctx.lineTo(-10, 13); ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.restore();
  }


  // ---------- Shared chases: everyone's police, choppers, gunfire and crimes ----------
  // Each game still runs its own police: nothing about your chase is decided by anyone else.
  // What's shared is what you can see. The cruisers near you (wrecks and roadblocks too) and your
  // chopper ride along in your state, and the other players' games draw them as "ghost" cars:
  // lights, sirens, solid to their car. Ram or shoot a ghost and the damage goes to the player it
  // belongs to; their game applies it to the real cruiser, so you can knock cops off a friend's
  // tail (it's still hitting a cop, so you'll get stars of your own). Shots, explosions and EMP
  // blasts show for everyone nearby, and big crimes go out as news with a blip on the map.
  const SHARED_EVENTS = new Set(['cop-hit', 'cop-down', 'heli-hit', 'heli-down', 'crime']);
  const GHOST_MS = 1500;      // a ghost with no update for this long is gone
  const MAX_GHOSTS = 8;
  let fxOut = [], hitT = 0, backupT = 0;
  const news = [], alerts = [], crimeAt = {};
  const netOn = () => live.on || !!pub;
  // Things other players should see happen: 0 shot, 1 explosion, 2 EMP, 3 shot at a chopper.
  function queueFx(...a) { if (netOn() && fxOut.length < 12) fxOut.push(a.map(Math.round)); }
  const peers = () => (online() ? [friend] : []).concat([...crowd.values()]);
  function ghostHelis() {
    const out = [];
    for (const f of peers()) if (f.heli) out.push(f.heli);
    return out;
  }

  // What goes out with your position: your nearest cruisers, your chopper, and recent fx.
  function chaseState(st) {
    const fx = fxOut;
    fxOut = [];
    if (area) return st;
    const near = [];
    for (const c of cars) {
      if (c.ghost || (c.type !== 'police' && c.type !== 'riot') || (c.role !== 'cop' && c.role !== 'wreck')) continue;
      const d = Math.hypot(c.x - player.x, c.y - player.y);
      if (d < 1400) near.push([d, c]);
    }
    if (near.length) {
      near.sort((a, b) => a[0] - b[0]);
      st.cp = near.slice(0, MAX_GHOSTS).flatMap(([, c]) => [c.nid, Math.round(c.x), Math.round(c.y), Math.round(c.a * 100), Math.round(c.vx), Math.round(c.vy), (c.type === 'riot' ? 1 : 0) | (c.broken ? 2 : 0) | (c.block ? 4 : 0)]);
    }
    if (heli) st.hl = [heli.x, heli.y, heli.sx, heli.sy].map(Math.round);
    if (fx.length) st.fx = fx;
    return st;
  }

  // Someone's state arrived: refresh the ghosts of their cruisers and chopper, and play their fx.
  function ingest(f, st) {
    const now = performance.now();
    const here = (WORLDS[st.wd] ? st.wd : 'city') === WORLD_ID && !st.in && !area;
    if (!here) { f.heli = null; return; }
    f.ghosts = f.ghosts || new Map();
    const cp = Array.isArray(st.cp) ? st.cp.slice(0, MAX_GHOSTS * 7) : [];
    for (let i = 0; i + 6 < cp.length; i += 7) {
      const [id, x, y, a, vx, vy, fl] = cp.slice(i, i + 7).map(v => +v || 0);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      let g = f.ghosts.get(id);
      if (!g || !cars.includes(g)) {
        g = makeCar(fl & 1 ? 'riot' : 'police', x, y, a / 100, 'ghost');
        g.ghost = f; g.gid = id; g.keep = true;
        f.ghosts.set(id, g);
      }
      g.net = { x, y, a: a / 100, vx: clamp(vx, -900, 900), vy: clamp(vy, -900, 900), at: now };
      g.seenAt = now;
      g.block = !!(fl & 4);
      if (fl & 2) { g.broken = true; g.hp = 0; }
      g.siren = g.broken ? 0 : 1;
    }
    const hl = Array.isArray(st.hl) && st.hl.length === 4 ? st.hl.map(v => +v || 0) : null;
    if (!hl) f.heli = null;
    else {
      if (!f.heli) f.heli = { x: hl[0], y: hl[1], sx: hl[2], sy: hl[3], a: 0, flash: 0, owner: f };
      f.heli.to = hl; f.heli.at = now;
    }
    if (!Array.isArray(st.fx)) return;
    let bang = 0;
    for (const e of st.fx.slice(0, 12)) {
      if (!Array.isArray(e)) continue;
      const [k, a, b, c, d] = e.map(v => +v || 0);
      const dist = Math.hypot(a - player.x, b - player.y);
      if (dist > 1500) continue;
      bang = Math.max(bang, 1 - dist / 1500);
      if (k === 0 || k === 3) {
        tracers.push({ x1: a, y1: b, x2: c, y2: d, t: 0.09, up: k === 3 });
        for (const p of peds) if (Math.hypot(p.x - a, p.y - b) < 300) p.flee = 3;
      } else if (k === 1) {
        for (let n = 0; n < 22; n++) fx.emit({ x: a, y: b, vx: Gfx.rand(-160, 160), vy: Gfx.rand(-160, 160), drag: 2, life: Gfx.rand(0.5, 1), size: Gfx.rand(3, 6), color: Gfx.rand() < 0.5 ? '#ff9800' : '#616161', shape: 'square', spin: 5 });
        if (dist < 700) { shake.add(0.3 * (1 - dist / 700)); sfx.crash(400 * (1 - dist / 1500)); }
      } else if (k === 2 && !empRing) empRing = { x: a, y: b, t: 0, r: clamp(c, 50, 600) };
    }
    if (bang > 0.05) Arcade.tone({ freq: 480, to: 120, dur: 0.07, type: 'square', vol: 0.035 * bang });
  }

  // Every frame: ease the ghosts toward where they should be, drop stale ones, send off hits.
  function updateShared(dt) {
    const now = performance.now(), on = netOn();
    for (let i = cars.length - 1; i >= 0; i--) {
      const g = cars[i];
      if (!g.ghost) continue;
      if (!on || area || now - g.seenAt > GHOST_MS) {
        cars.splice(i, 1);
        g.ghost.ghosts?.delete(g.gid);
        continue;
      }
      const n = g.net, lag = Math.min(0.2, (now - n.at) / 1000);
      const tx = n.x + n.vx * lag, ty = n.y + n.vy * lag;
      if (Math.hypot(tx - g.x, ty - g.y) > 200) { g.x = tx; g.y = ty; }
      else { g.x = Gfx.approach(g.x, tx, 14, dt); g.y = Gfx.approach(g.y, ty, 14, dt); }
      g.a += angDiff(n.a, g.a) * Math.min(1, dt * 14);
      g.vx = n.vx; g.vy = n.vy;
      g.flash = Math.max(0, (g.flash || 0) - dt);
    }
    for (const f of peers()) {
      const h = f.heli;
      if (!h) continue;
      if (now - h.at > GHOST_MS || area) { f.heli = null; continue; }
      h.x = Gfx.approach(h.x, h.to[0], 8, dt); h.y = Gfx.approach(h.y, h.to[1], 8, dt);
      h.sx = Gfx.approach(h.sx, h.to[2], 8, dt); h.sy = Gfx.approach(h.sy, h.to[3], 8, dt);
      h.a += dt * 20;
      h.flash = Math.max(0, h.flash - dt);
    }
    // Hits on other players' cops go out ten times a second, added up.
    hitT -= dt;
    if (on && hitT <= 0) {
      hitT = 0.1;
      for (const g of cars) if (g.ghost && (g.pend > 0 || g.kick)) {
        sendTo(g.ghost, 'cop-hit', { id: g.gid, d: Math.round(g.pend || 0), kx: g.kick ? Math.round(g.kick[0]) : 0, ky: g.kick ? Math.round(g.kick[1]) : 0 });
        g.pend = 0; g.kick = null;
      }
      for (const h of ghostHelis()) if (h.pend > 0) { sendTo(h.owner, 'heli-hit', { d: Math.round(h.pend) }); h.pend = 0; }
    }
    backupT = Math.max(0, backupT - dt);
    for (let i = news.length - 1; i >= 0; i--) if ((news[i].t -= dt) <= 0) news.splice(i, 1);
    for (let i = alerts.length - 1; i >= 0; i--) if ((alerts[i].t -= dt) <= 0) alerts.splice(i, 1);
  }

  function addNews(text, color = '#ffe0b2') {
    news.unshift({ text, color, t: 7 });
    if (news.length > 3) news.length = 3;
  }

  // Tell everyone about a big crime (at most one of each kind every few seconds).
  function reportCrime(k, place) {
    if (!netOn() || WD.noPolice || time - (crimeAt[k] ?? -99) < 4) return;
    crimeAt[k] = time;
    const d = { k, p: typeof place === 'number' ? place : String(place || '').slice(0, 40), x: Math.round(player.x), y: Math.round(player.y), w: WORLD_ID };
    if (live.on) live.send('crime', d);
    if (pub) pub.lobby.send('crime', d);
  }
  const CRIME_NEWS = {
    heist: (n, p) => `🚨 ${n} just cracked the ${p}`,
    alarm: (n, p) => `🔔 Alarm at the ${p}: ${n} is inside`,
    holdup: (n, p) => `🏪 ${n} held up ${p}`,
    burglary: n => `🏠 ${n} got caught burgling a house`,
    truck: n => `💰 ${n} knocked over an armored truck`,
    stars: (n, p) => `${'★'.repeat(clamp(p | 0, 1, MAX_STARS))} ${n} is at ${clamp(p | 0, 1, MAX_STARS)} stars`,
  };

  function onShared(f, type, d) {
    const name = String(f.name || 'Someone').slice(0, 24);
    if (type === 'cop-hit') {
      // Another player hit one of your cruisers.
      const c = cars.find(c => c.nid === (d.id | 0) && c.role === 'cop');
      if (!c || c.broken) return;
      c.vx += clamp(+d.kx || 0, -700, 700); c.vy += clamp(+d.ky || 0, -700, 700);
      if (!(+d.d > 0)) return;
      damage(c, clamp(+d.d, 0, 9999));
      c.flash = 0.1;
      if (c.broken) {
        sendTo(f, 'cop-down', { id: d.id | 0 });
        addNews(`🚓 ${name} took out a cruiser on your tail`, '#80deea');
      }
    } else if (type === 'cop-down') {
      // A cruiser you hit was someone else's, and it's out of action.
      const g = f.ghosts && f.ghosts.get(d.id | 0);
      s.copsDown = (s.copsDown || 0) + 1;
      pops.add('Cruiser disabled!', g ? g.x : player.x, (g ? g.y : player.y) - 30, { color: '#80deea', size: 16 });
      if (backupT <= 0) { backupT = 1.5; earn(150, player.x, player.y - 50, `Backup for ${name}`, 'backup'); }
    } else if (type === 'heli-hit') {
      if (!heli) return;
      heli.hp -= clamp(+d.d || 0, 0, 9999);
      heli.flash = 0.08;
      if (heli.hp <= 0) {
        heliDown();
        sendTo(f, 'heli-down', {});
        addNews(`🚁 ${name} drove off your chopper`, '#80deea');
      }
    } else if (type === 'heli-down') {
      s.choppers = (s.choppers || 0) + 1;
      if (backupT <= 0) { backupT = 1.5; earn(300, player.x, player.y - 50, `Grounded ${name}'s chopper`, 'chopper'); }
    } else if (type === 'crime') {
      const say_ = CRIME_NEWS[d.k];
      if (!say_ || d.w !== WORLD_ID) return;
      addNews(say_(name, typeof d.p === 'number' ? d.p : String(d.p || '').slice(0, 40)));
      const x = +d.x, y = +d.y;
      if (Number.isFinite(x) && Number.isFinite(y)) {
        alerts.push({ x: clamp(x, 0, WORLD), y: clamp(y, 0, WORLD), t: 25 });
        if (alerts.length > 6) alerts.shift();
      }
    }
  }

  // The news feed: bottom left, newest at the bottom, fading out.
  function drawNews() {
    let y = H - 96;
    for (const n of news) {
      ctx.globalAlpha = clamp(n.t / 0.8, 0, 1);
      ctx.font = '700 13px system-ui, sans-serif';
      const w = ctx.measureText(n.text).width + 22;
      Gfx.card(ctx, 12, y - 12, w, 24, { fill: 'rgba(20,20,30,0.8)' });
      Gfx.text(ctx, n.text, 23, y, { size: 13, align: 'left', stroke: null, color: n.color });
      y -= 28;
    }
    ctx.globalAlpha = 1;
  }

  // ---------- Loop and start ----------

  let last = performance.now();
  function frame(now) {
    const raw = (now - last) / 1000, dt = Math.min(0.05, raw);
    last = now;
    if (document.pointerLockElement && (!overlayEl.hidden || area || !view3d || mapOpen)) releaseAim();
    if (overlayEl.hidden && !mapOpen) update(dt);
    else if (live.on || pubOn()) updateOnline(dt);   // a menu open online: keep the others moving
    if (area && view3d) {
      renderArea3d(dt);
      ctx.clearRect(0, 0, W, H);
      drawAreaLabels3d();
      drawAreaHud();
    } else if (area) {
      ctx.clearRect(0, 0, W, H);
      drawArea();
      drawAreaHud();
    } else if (view3d) {
      render3d(dt);
      ctx.clearRect(0, 0, W, H);
      drawWorldHud3d();
      checkSpeed(raw);
    } else drawWorld();
    if (!area) { drawWeather(); drawHud(); }
    updateStats();
    requestAnimationFrame(frame);
  }

  loadSave();
  window.GCLedger?.start(() => ({ world: WORLD_ID, story: s.story || 0, side: (s.wx[WORLD_ID] || {}).story || 0 }), {
    wiped: reason => ui.show({
      title: '🚫 Leaderboard score removed',
      html: `<p>The game server checks every payout against what that heist, job or chapter can really pay. One of yours couldn't have happened:</p><p><b>${Online.escape ? Online.escape(reason) : String(reason).replace(/[<>&"]/g, '')}</b></p><p class="muted-note">Your Getaway City leaderboard score is back to $0. Your save is untouched, and new earnings count again from now.</p>`,
      button: 'OK', onAction: () => ui.hide(),
    }),
  });
  setView(viewPref === '3d' || viewPref === 'auto', false);
  if (!arrive()) {
    spawnAtHideout();
    // Your starter car waits outside the hideout (a rover on the Moon).
    makeCar(ON_MOON ? 'rover' : s.owned[s.owned.length - 1], hideout.x + 70, hideout.y + 75, 0, 'parked');
  }
  cam.x = player.x - W / 2; cam.y = player.y - H / 2;
  for (let i = 0; i < 32; i++) spawnTraffic();
  setInterval(() => { if (overlayEl.hidden) persist(); }, 15000);
  addEventListener('pagehide', persist);

  const tips = `<ul>
      <li><b>WASD</b> or arrows to walk or drive. <b>E</b> gets in or out of any car. <b>Space</b> is the handbrake for drifting.</li>
      <li>Walk into a marker to start a job: <b>💼 heists</b>, <b>🚕 taxi</b> shifts, <b>🍕 pizza</b> runs and the <b>🏁 street race</b>.</li>
      <li>Heists and reckless driving bring the police. The wanted scale runs to <b>8 stars</b>: past five, riot vans join the chase. The fence only pays once you've lost them, and getting <b>busted</b> costs you the loot and a fine.</li>
      <li>Hit the yellow <b>ramps</b> fast for stunt cash, and hunt for 120 hidden <b>📦 packages</b> across the city. <b>M</b> shows the map, hold <b>C</b> to look behind you, and <b>V</b> switches between the 3D and Classic (top-down) views. In 3D, click the view to <b>aim with the mouse</b> (WASD walks and strafes, right-click zooms, Esc frees the mouse).</li>
      <li>Spend your cash on cars at the <b>🚗 Dealer</b> and perks at the Hideout.</li>
      <li><b>Chases:</b> the police search where they last saw you. Stay out of sight till the search runs out, or reach a <b>🎨 Spray Shop</b> or <b>🚇 station</b> unseen. From 4 stars a chopper sweeps a spotlight: outrun it, hide under park trees, or shoot it until it pulls back. In a car, <b>X</b> or a click fires at police cars, the chopper and armored trucks.</li>
      <li><b>New:</b> <b>🗝️ Dot's Back Alley</b> hands out Shady Deliveries paid in cash, items and rep. <b>I</b> opens your pockets and stats, <b>1</b> to <b>6</b> use items, <b>G</b> picks up and throws cones, bins and crates. Cops now set roadblocks and spike strips, get out on foot, and the subway only runs once nobody's watching you.</li>
      <li>Walk into a <b>🚪 front door</b> to burgle a house (sell the haul at the <b>💰 Lucky Pawn</b>) or a <b>🏪 shop</b> to hold it up. Buy guns at <b>🔫 Bullseye Guns</b> (<b>Q</b> to draw, <b>Space</b> to fire: they stop cars, not people). Ride the <b>🚇 subway</b>, take <b>📦 courier</b>, <b>🛻 tow</b> and <b>🚢 boosting</b> jobs, and start the story at <b>🍝 Vinnie's Diner</b>.</li>
      <li><b>Act 2:</b> buy businesses at <b>🏢 Skyline Realty</b> for income every minute, then follow the story to the <b>⛴️ Ferry Pier</b>: an island city and, past that, the Moon. Online, <b>PvP</b> (in the pause menu) puts bounties on wanted players, and you can go on duty as a player cop.</li>
    </ul>`;
  const worldTips = {
    port: `<ul>
      <li>An island city with its own <b>💼 heists</b> (the 🛥️ Marina Yacht Vault opens once you've done the City Bank), a coast race, taxi, pizza, courier, tow and boosting jobs, and 60 hidden <b>🐚 seashells</b>.</li>
      <li>The story goes on at the <b>☕ Lighthouse Cafe</b>. Buy property at <b>🏢 Sol Realty</b>.</li>
      <li>The <b>⛴️ Ferry Pier</b> takes you back to the city, and the <b>🚀 Space Center</b> flies to the Moon once the story gets you a seat.</li>
    </ul>`,
    moon: `<ul>
      <li><b>Low gravity:</b> hit a ramp fast and you'll fly for seconds. 36 ramps, 40 hidden <b>🌑 moon rocks</b>, and the Crater Rally.</li>
      <li>No police up here. Drive round the craters, not into them.</li>
      <li>Check in at <b>📡 Mission Control</b> for the story, deliver for the <b>📦 Lunar Post</b>, and the <b>🚀 Launch Pad</b> flies you back to Port Sol.</li>
    </ul>`,
  };
  function showIntro() {
    const html = WORLD_ID !== 'city' ? `<p>${money(s.cash)} in your pocket · you're in <b>${WD.name}</b></p>${worldTips[WORLD_ID] || `<p>${X.blurb}</p><ul><li>Police: <b>${X.police.name}</b>. Story: <b>${X.places.story}</b>.</li><li><b>M</b> shows the street map. Travel from the ${ON_MOON ? '🚀 launch pad' : '🛫 airbase'}.</li></ul>`}` : s.intro ? `<p>${money(s.cash)} in your pocket · ${s.heists} heists pulled</p>${tips}` : `<p>A whole city to drive around, and plenty of ways to make money in it.</p>${tips}`;
    const news = storyReset ? '<p style="color:#ffd54f"><b>The story starts over.</b> Gangs and bosses have moved in, so everyone begins again at chapter 1 at Vinnie\'s Diner. Your money, cars, guns and property are safe.</p>' : '';
    ui.show({ title: `${STYLE.icon} ${WORLD_ID === 'moon' ? 'The Moon' : WD.name}`, html: news + html + onlineHtml(), button: 'Hit the streets', onAction: () => { s.intro = true; persist(); ui.hide(); }, onRender: p => { viewButton(p, showIntro); wireOnline(p, showIntro); } });
  }
  showIntro();
  const invite = Live.invite('getaway');
  if (invite) live.connect('public', invite);
  // Console handle for testing (only with #dev in the address).
  // The playtest bot (tools/getaway-playtest) drives the game through this too.
  if (location.hash === '#dev') window.__gc = {
    get s() { return s; }, player, doors, markers, cars, peds, stations, packages, ramps, allBlocks, drops, RACE, CARS, HEISTS, STORY, GUNS, PERKS, LOOT,
    consts: { N, P, R, B, WORLD, BAG_SLOTS, IW, IH, METRO_FARE, HELI_BEAM, RACE_MEDALS, METRO: { PW, PH, EDGE, T_DWELL, T_NEXT } },
    get area() { return area; }, get mission() { return mission; }, get stars() { return stars; }, get seen() { return seen; }, get heli() { return heli; },
    get lastSeen() { return lastSeen; }, get evadeT() { return evadeT; }, get bustT() { return bustT; }, set bustT(v) { bustT = v; }, get armored() { return armored; }, get time() { return time; },
    get inMarker() { return inMarker; }, get dayT() { return dayT; }, searchNeed, missionTarget, storyStep, progressList, progressPct, inBuilding, blockAt, markerOf, kaneDoor,
    step: dt => update(dt), setInput: v => { botIn = v; }, setGun: id => { s.gun = id; }, addStars, spawnTraffic,
    enterNearest, exitCar, enterArea, buyCar, buyPerk, buyGun, sellBag, takeCar, buyTicket, arriveMetro, metroDoors, inTrain, leavePlatform,
    officers, spikes, props, buffs, get carried() { return carried; }, get metroWait() { return metroWait; }, get unseenT() { return unseenT; }, metroBlock, metroFare,
    fixerPanel, startShady, makeShadyOffers, useItem, giveItem, invPanel, grabOrThrow, repLevel, spawnCop, makeCar,
    storyPanel, mobs, hurtMob, GANGS, TALE_LIST, startTale, startMini, boardPanel, bolts, telegraphs, makeBoss, BOSS_KIT, taleChapterDone, get storyReset() { return storyReset; }, bookPanel, bookHtml, gunPanel, pawnPanel, setDay: v => { dayT = v; }, startJob, get pub() { return pub; }, crowd,
    CARS, carSprite, nextStep, mapClick, hintTarget, get waypoint() { return waypoint; }, WORLD_ID, WORLDS, LOCAL_STORY, POLICE, fly, locked, worldMapPanel, openCasino, upgradeGun, PROPS, buyProp, hasProp, collectTill, realtyPanel, ferryPanel, rocketPanel, travel, get travelling() { return travelling; },
    worldProgress, clearStars, onPvp, setPvp, setDuty, bountyOf, saveView, checkRamps, sprintGate, footSpeed, get sprinting() { return sprinting; },
    ghostHelis, news, alerts, reportCrime, get friend() { return friend; }, get tracers() { return tracers; },
  };
  requestAnimationFrame(frame);
})();
