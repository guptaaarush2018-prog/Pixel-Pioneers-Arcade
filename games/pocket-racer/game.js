/* Pocket Racer: the game page. Menus (home, career, quick race, time trial, online, garage,
   records, track builder) sit over a demo race; races use a camera that shows the whole track on
   big screens and follows your car on small ones. Content lives in data.js, drawing in art.js
   and sound in sound.js. */
(() => {
  const W = 800, H = 560, TRACK_W = RacerArt.TRACK_W, CAR_R = 13, STEP = 6;
  const TURN = 2.9;          // rad/s a car can turn once its tyres have full grip
  const TOP_SPEED = 300;
  const GHOST_STEP = 0.1;    // seconds between recorded ghost frames
  const SEND_EVERY = 1 / 15; // seconds between position updates in an online race
  const PAR_SPEED = 150;     // px/s; averaging faster than this earns an arcade time bonus
  const DRAFT_RANGE = 110;   // following this close behind a rival charges the boost
  const DRAFT_ANGLE = 0.6;   // ...and within this much of dead ahead
  const BOOST_DRAIN = 2.2;   // seconds of boost in a full tank
  const BOOST_CHARGE = 0.35; // a full tank per ~3 seconds in the slipstream
  const KO_INTERVAL = 15;    // seconds between eliminations in Knockout
  const KO_CARS = 6;         // the Knockout grid
  const CHASE_START = 20;    // seconds on the clock in Checkpoint Chase
  const CHASE_BONUS = 2.6;   // seconds added per checkpoint
  const RUSH_TIME = 60;      // seconds on the clock in Coin Rush
  const RUSH_COINS = 7;      // coins on the track at once in Coin Rush
  const DRIFT_LAPS = 3;      // laps in Drift King
  const COMEBACK_CARS = 8;   // the Comeback grid: you start last
  const PARA_POINTS = [10, 7, 5, 3]; // tournament points by finishing place
  const PLACE_POINTS = [1000, 600, 400, 200];
  const MARGIN = 160;        // world drawn around the field, for the follow camera
  const LAYER_SCALE = 2;     // resolution of the pre-drawn track layer
  const D = RacerData, A = RacerArt, S = RacerSound, Share = RacerShare;
  const RIVAL_PACE = [1, 0.97, 0.94];
  // For testing: #autopilot drives your car for you, and nothing it does is posted online.
  const AUTOPILOT = location.hash === '#autopilot';
  const posting = () => Online.enabled && !AUTOPILOT;

  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const fmt = t => (t == null || !isFinite(t) ? '–' : t.toFixed(2) + 's');
  const ordinal = n => n + (['th', 'st', 'nd', 'rd'][n] || 'th');
  const shuffle = arr => arr.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(p => p[1]);

  const canvas = $('game'), stage = $('stage'), screens = $('screens');
  const ctx = canvas.getContext('2d');
  const ui = Arcade.overlay($('overlay'));
  const body = document.body;

  // ---------- Canvas & layers ----------

  let cw = 1, ch = 1, dpr = 1;
  const nightLayer = document.createElement('canvas');
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = stage.getBoundingClientRect();
    cw = Math.max(1, r.width);
    ch = Math.max(1, r.height);
    canvas.width = nightLayer.width = Math.round(cw * dpr);
    canvas.height = nightLayer.height = Math.round(ch * dpr);
    snapCamera = true;
  }
  new ResizeObserver(resize).observe(stage);

  const makeCanvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  const sceneLayer = makeCanvas((W + MARGIN * 2) * LAYER_SCALE, (H + MARGIN * 2) * LAYER_SCALE);
  const skidLayer = makeCanvas(W * LAYER_SCALE, H * LAYER_SCALE);
  const skidCtx = skidLayer.getContext('2d');
  const miniLayer = makeCanvas(160 * 2, 112 * 2);
  let scene = null;

  // ---------- Saved progress ----------

  const coins = () => Arcade.load('racer:coins', 0);
  function addCoins(n) {
    if (!n) return;
    Arcade.save('racer:coins', coins() + n);
    updateWallet(true);
  }
  const starsMap = () => Arcade.load('racer:stars', {});
  const totalStars = () => Object.values(starsMap()).reduce((a, b) => a + b, 0);
  const starsOf = id => starsMap()[id] || 0;
  const cupDone = cup => cup.events.every((_, i) => starsOf(`${cup.id}-${i + 1}`) >= 1);
  const cupOpen = ci => ci === 0 || cupDone(D.CUPS[ci - 1]);
  const eventOpen = ev => cupOpen(ev.cupIndex) && (ev.index === 0 || starsOf(`${ev.cup.id}-${ev.index}`) >= 1);
  const owned = () => Arcade.load('racer:skins', []);
  function skinUnlocked(s) {
    const u = s.unlock;
    if (u.coins) return owned().includes(s.id);
    if (u.stars) return totalStars() >= u.stars;
    if (u.cup) return cupDone(D.CUPS.find(c => c.id === u.cup));
    return true;
  }
  const unlockText = s => s.unlock.coins ? `${s.unlock.coins} coins` : s.unlock.stars ? `${s.unlock.stars} career stars` : s.unlock.cup ? `Finish the ${D.CUPS.find(c => c.id === s.unlock.cup).name}` : 'Free';
  const mySkin = () => {
    const s = D.SKINS.find(k => k.id === Arcade.load('racer:skin', 'sunburst'));
    return s && skinUnlocked(s) ? s : D.SKINS[0];
  };
  const skinById = id => D.SKINS.find(s => s.id === id) || D.SKINS[1];

  function updateWallet(bump = false) {
    $('coins').textContent = coins().toLocaleString();
    $('stars').textContent = totalStars();
    if (bump) {
      const w = $('wallet');
      w.classList.remove('bump');
      void w.offsetWidth;
      w.classList.add('bump');
    }
  }

  // Your own tracks from the builder live in localStorage. Old saves stored a grass colour.
  const OLD_GRASS = ['#2d5f3a', '#3a5a2c', '#8a6a45', '#b8935a', '#c3d3dd', '#1d2540'];
  const customTracks = () => Arcade.load('tracks', []).map(t => ({
    ...t, custom: true, items: t.items || [], theme: t.theme || D.THEMES[Math.max(0, OLD_GRASS.indexOf(t.grass))].id,
  }));
  const findTrack = id => D.trackById(id) || customTracks().find(t => t.id === id);
  // The layout as a share code would carry it (no id, no records).
  const layoutOf = t => ({ name: t.name, theme: t.theme, points: t.points, items: t.items || [] });
  const findBySig = sig => customTracks().find(t => Share.trackSig(layoutOf(t)) === sig);
  // Names and track titles that arrive in codes go through the arcade's chat filter.
  const safeName = (s, fallback) => (typeof Filter !== 'undefined' ? Filter.check(String(s || '').slice(0, 24), 24).text : String(s || '').slice(0, 24)) || fallback;

  // Records: best lap and best race time per track (race times per lap count).
  const lapKey = id => 'lap:' + id;
  const timeKey = (id, laps) => laps === 3 ? 'time:' + id : `time:${id}:${laps}`;
  const ghostKey = (id, laps) => laps === 3 ? 'ghost:' + id : `ghost:${id}:${laps}`;
  // Your best single lap on each track, as a ghost you can share as a code. 'ghost:' keys stay
  // on this device (they're too big to back up to the account).
  const lapGhostKey = id => 'ghost:lap:' + id;
  // Ghosts pasted in from friends' codes: [{ key, track, name, skin, time, lap, code, t }].
  const GHOST_BOX = 'ghost:box';
  const ghostBox = () => Arcade.load(GHOST_BOX, []);
  const boxFor = trackId => ghostBox().filter(g => g.track === trackId).sort((a, b) => a.time - b.time);
  // Which ghost a time trial races: 'world', 'mine', or a friend's id.
  let ghostPick = Arcade.load('racer:ghostPick', 'world');
  // World leaderboards store "higher is better", so lap times go in as 10,000,000 minus milliseconds.
  const lapBoard = id => 'prt-' + id;
  const toScore = t => Math.max(0, 1e7 - Math.round(t * 1000));
  const fromScore = s => (1e7 - s) / 1000;

  // ---------- Track geometry ----------

  // Track geometry and the handling live in core.js (shared with the Sovereign trainer).
  const { buildPath, radii, checkTrack } = RacerCore;

  const pathCache = new Map();
  function pathOf(t) {
    const key = t.id + ':' + t.points.join(';');
    if (!pathCache.has(key)) pathCache.set(key, buildPath(t.points));
    return pathCache.get(key);
  }

  // The rivals' racing line: the centreline relaxed toward its neighbours, which straightens it
  // and cuts across apexes, while staying on the tarmac. Every point then gets a top speed: what
  // the car can turn through there, lowered ahead of corners to leave room for braking.
  function planRacingLine() { return RacerCore.planRacingLine(path, rad); }

  // Draws the track once into the scene layer; the race then just copies it each frame.
  function renderScene() {
    const c = sceneLayer.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, sceneLayer.width, sceneLayer.height);
    c.setTransform(LAYER_SCALE, 0, 0, LAYER_SCALE, MARGIN * LAYER_SCALE, MARGIN * LAYER_SCALE);
    scene = A.buildScene(c, track, path, rad, W, H);
    A.drawScene(c, scene);
    skidCtx.setTransform(1, 0, 0, 1, 0, 0);
    skidCtx.clearRect(0, 0, skidLayer.width, skidLayer.height);
    skidCtx.setTransform(LAYER_SCALE, 0, 0, LAYER_SCALE, 0, 0);
    // Minimap: the track outline, with the cars added each frame.
    const m = miniLayer.getContext('2d');
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.clearRect(0, 0, miniLayer.width, miniLayer.height);
    A.trackThumb(m, path, miniLayer.width, miniLayer.height, { color: 'rgba(255,255,255,0.85)', width: 7, pad: 14 });
  }

  // Nearest path index to (x, y), searching around a hint index.
  function nearest(x, y, hint) { return RacerCore.nearest(path, x, y, hint); }

  // ---------- Race state ----------

  let state = 'menu';  // menu (demo race behind the screens) · playing · paused · over · online-over · edit
  let mode = 'demo';   // demo · career · quick · trial · online
  let setup = null;    // what the current race was started with, for restarts
  let track, path, N, trackLen, rad, racing, laps, level, event;
  let cars = [], player, raceTime, countdown, lapStart, bestLap, recorded, recordAcc, ghost, finishT, lastPos;
  let boost = 0.4, boosting = false, drafting = false, overtakes = 0, raceBoostUsed = false;
  let koTimer = 0, koOut = false;
  let chaseLeft = 0, chaseNext = 0, chaseCount = 0, chaseCps = [];
  let rushLeft = 0, rushCoins = [], rushGot = 0, rushChain = 0, rushChainT = 0;
  let drift = { total: 0, pending: 0, mult: 1, t: 0, best: 0, wipe: 0 };
  let comebackGained = 0;
  let pieces = [], cps = [], cpHit = -1, shake = 0;   // builder road pieces on this track
  let lapFrames = [], lapAcc = 0, lapBoostUsed = false; // the lap being driven, for lap ghosts
  let tourney = null;   // { races, index, tracks, level, points, wins, field }
  let particles = [];
  let edit = null;
  let net = null;   // online race: { conn, host, names, skin, want, sendT, target, targetAt, lag, wins, mine, theirs }
  let raceOnline = false; // stays set if the opponent leaves mid-race, so it never scores as solo
  const online = () => raceOnline;
  const keys = { up: false, down: false, left: false, right: false, boost: false, item: false };
  let touchGas = false, lastTouch = false;
  // Launch: press the throttle in the last 0.4s before GO (or just after) for a short boost.
  // Holding it from the start of the countdown gets you away normally, with no bonus.
  let gasAt = null, launchWatch = 0;
  let demoT = 0;

  function makeCar(slot, spec) {
    const back = 8 + Math.floor(slot / 2) * 9;
    const i = (N - back) % N;
    const p = path[i];
    const side = slot % 2 ? 1 : -1;
    return {
      x: p.x + Math.cos(p.a + Math.PI / 2) * side * 18,
      y: p.y + Math.sin(p.a + Math.PI / 2) * side * 18,
      a: p.a, v: 0, idx: i, dist: -back, lap: 0,
      skin: spec.skin, name: spec.name, ai: !!spec.ai, pace: (spec.pace || 1) * level.pace,
      lane: 0, laneT: Arcade.rand(1, 3), tank: Arcade.rand(0.3, 0.6), aiBoost: false, finished: null, offTrack: false,
      steer: 0, braking: false, gas: false, slide: 0, rear: null, puff: 0, air: 0, airMax: 0, padT: 0,
    };
  }

  // Sets up the grid. Online races are just the two of you, side by side on the front row.
  function setupRace(t, opts) {
    track = t;
    ({ path, length: trackLen } = pathOf(t));
    N = path.length;
    rad = radii(path);
    racing = planRacingLine();
    laps = opts.laps;
    level = opts.level;
    event = opts.event || null;
    mode = opts.mode;
    renderScene();
    const me = mySkin();
    if (opts.vs) {
      const vs = opts.vs;
      const mine = makeCar(vs.host ? 0 : 1, { skin: me, name: 'You' });
      const theirs = makeCar(vs.host ? 1 : 0, { skin: skinById(vs.skin), name: vs.names[1] });
      theirs.remote = true;
      cars = [mine, theirs];
      vs.mine = new Map();   // track step -> race time each car first reached it, for the live gap
      vs.theirs = new Map();
    } else if (mode === 'trial' || mode === 'chase' || mode === 'rush' || mode === 'drift') {
      cars = [makeCar(0, { skin: me, name: 'You' })];
    } else if (mode === 'comeback') {
      const skins = shuffle(D.SKINS.filter(s => s.id !== me.id));
      const names = shuffle(D.RIVALS);
      cars = [makeCar(COMEBACK_CARS - 1, { skin: me, name: 'You' }), ...Array.from({ length: COMEBACK_CARS - 1 }, (_, i) => makeCar(i, { skin: skins[i % skins.length], name: names[i % names.length], ai: true, pace: 1.0 - i * 0.018 }))];
    } else if (mode === 'knockout') {
      const skins = shuffle(D.SKINS.filter(s => s.id !== me.id));
      const names = shuffle(D.RIVALS);
      cars = [makeCar(5, { skin: me, name: 'You' }), ...Array.from({ length: KO_CARS - 1 }, (_, i) => makeCar(i, { skin: skins[i], name: names[i], ai: true, pace: 0.99 - i * 0.025 }))];
    } else if (mode === 'tournament' && opts.field) {
      cars = [makeCar(3, { skin: me, name: 'You' }), ...opts.field.map((f, i) => makeCar(i, { skin: f.skin, name: f.name, ai: true, pace: f.pace }))];
    } else if (mode === 'demo') {
      const skins = shuffle(D.SKINS);
      const names = shuffle(D.RIVALS);
      cars = [0, 1, 2, 3].map(i => makeCar(i, { skin: skins[i], name: names[i], ai: true, pace: 1.02 - i * 0.03 }));
    } else {
      const skins = shuffle(D.SKINS.filter(s => s.id !== me.id));
      const names = shuffle(D.RIVALS);
      cars = [makeCar(3, { skin: me, name: 'You' }), ...RIVAL_PACE.map((pace, i) => makeCar(i, { skin: skins[i], name: names[i], ai: true, pace }))];
    }
    player = cars[0];
    raceTime = 0;
    countdown = mode === 'demo' ? 0 : 3.5 + (opts.lead || 0);
    lapStart = 0;
    bestLap = Infinity;
    recorded = [];
    recordAcc = 0;
    ghost = null;
    finishT = null;
    lastPos = cars.length;
    boost = 0.4;
    boosting = false;
    drafting = false;
    overtakes = 0;
    raceBoostUsed = false;
    gasAt = null;
    launchWatch = 0;
    koTimer = KO_INTERVAL;
    koOut = false;
    chaseLeft = CHASE_START;
    chaseNext = 0;
    chaseCount = 0;
    chaseCps = [];
    if (mode === 'chase') {
      const per = Math.max(10, Math.round(N / 16));
      for (let i = 0; i < N; i += per) chaseCps.push(i);
    }
    rushLeft = RUSH_TIME;
    rushCoins = [];
    rushGot = 0;
    rushChain = 0;
    rushChainT = 0;
    if (mode === 'rush') for (let i = 0; i < RUSH_COINS; i++) spawnRushCoin();
    drift = { total: 0, pending: 0, mult: 1, t: 0, best: 0, wipe: 0 };
    comebackGained = 0;
    pieces = scene.pieces || [];
    setupItems(opts);
    cps = pieces.filter(pc => pc.k === 'cp');
    cpHit = -1;
    shake = 0;
    lapFrames = [{ x: player.x, y: player.y, a: player.a }];
    lapAcc = 0;
    lapBoostUsed = false;
    particles = [];
    snapCamera = true;
    if (!opts.vs && ['quick', 'career', 'trial'].includes(mode)) loadGhost();
  }

  // The target time for three stars: one clean run by a rival at the cup's pace that never
  // drifts off the racing line, simulated ahead of time. Rivals wander, so it beats them all.
  const parCache = new Map();
  function parTime(ev) {
    if (parCache.has(ev.id)) return parCache.get(ev.id);
    const saved = { track, path, N, trackLen, rad, racing, level };
    track = D.trackById(ev.track);
    ({ path, length: trackLen } = pathOf(track));
    N = path.length;
    rad = radii(path);
    racing = planRacingLine();
    const lv = D.LEVELS.find(l => l.id === ev.level);
    level = { ...lv, pace: lv.parPace || lv.pace, wander: 0, rubber: 0, boost: 0, block: false };
    const car = makeCar(0, { skin: D.SKINS[0], name: '', ai: true, pace: 1 });
    let t = 0;
    const dt = 1 / 60;
    while (car.dist < N * ev.laps && t < 600) {
      const input = aiInput(car, dt);
      drive(car, dt, input.gas, input.brake, input.steer);
      t += dt;
    }
    ({ track, path, N, trackLen, rad, racing, level } = saved);
    parCache.set(ev.id, t);
    return t;
  }

  // ---------- Ghosts ----------

  const encode = frames => frames.map(f => [Math.round(f.x), Math.round(f.y), Math.round(f.a * 100)].map(n => n.toString(36)).join(',')).join(';');
  const decode = s => s.split(';').map(f => {
    const [x, y, a] = f.split(',').map(n => parseInt(n, 36));
    return { x, y, a: a / 100 };
  });

  // Ghosts come in two kinds. Race ghosts replay a whole race from the start lights: the world
  // record (fastest 3-lap race on a built-in track, the leaderboard's #1), your own best race,
  // and each friend's best race, kept online at pghosts/<track>/<id>. Lap ghosts replay one lap
  // and start again each time you cross the line: your own best lap, and laps pasted in from
  // friends' ghost codes (which also work offline and on tracks from the builder).
  const friendGhostPath = (trackId, id) => `pghosts/${trackId}/${id}`;
  function loadGhost() {
    const local = Arcade.load(ghostKey(track.id, laps), null);
    const use = g => { if (g && g.frames) ghost = prepareGhost({ ...g, frames: typeof g.frames === 'string' ? decode(g.frames) : g.frames }); };
    const mine = () => use(local && { ...local, name: 'Your best', skin: mySkin().id });
    let pick = mode === 'trial' ? ghostPick : 'world';
    if (pick === 'lap' || pick.startsWith('code:')) {
      const g = pick === 'lap' ? Arcade.load(lapGhostKey(track.id), null) : boxFor(track.id).find(x => 'code:' + x.key === pick);
      if (g && pick === 'lap') return use({ ...g, name: 'Your best lap', skin: mySkin().id, lap: true, mine: true });
      if (g) {
        try {
          const dec = Share.decodeGhost(g.code);
          return use({ name: g.name, skin: g.skin, time: dec.time, frames: dec.frames, step: dec.step, lap: dec.lap, friend: g.key });
        } catch { /* fall through to your own best */ }
      }
      pick = 'mine';
    }
    if (pick === 'mine' || !Online.enabled || track.custom || laps !== 3) return mine();
    const forTrack = track;
    const world = () => Online.getGhost(track.id)
      .then(g => { if (g && forTrack === track && laps === 3 && (!local || g.time <= local.time)) use({ ...g, name: g.name, world: true }); })
      .catch(() => {});
    const friend = pick !== 'world' && Friends.get(pick);
    if (!friend) {
      mine();
      return world();
    }
    const name = Friends.short(pick, friend.name);
    Online.get(friendGhostPath(track.id, pick))
      .then(g => {
        if (forTrack !== track) return;
        if (g && g.frames) use({ ...g, name, friend: pick });
        else {
          Arcade.toast('No ghost yet', `${name} hasn't raced ${track.name} yet. Racing the world ghost.`);
          mine();
          world();
        }
      })
      .catch(() => { mine(); world(); });
  }

  // Works out when the ghost first reached each step of the track, so the HUD can show a live
  // gap: you're at step d at time t; the ghost was there at reach[d]. Lap ghosts count from
  // the start line; race ghosts from the start of the race.
  function prepareGhost(g) {
    g.step = g.step || GHOST_STEP;
    const f = g.frames;
    if (!f || f.length < 2 || !path) return g;
    let best = 0, bestD = Infinity;
    for (let i = 0; i < N; i++) {
      const d = (path[i].x - f[0].x) ** 2 + (path[i].y - f[0].y) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    let idx = best, dist = best > N / 2 ? best - N : best;
    const span = g.lap ? N : N * Math.max(1, laps);
    const reach = new Float32Array(span + 1).fill(NaN);
    let prevDist = dist;
    for (let k = 1; k < f.length; k++) {
      const near = RacerCore.nearest(path, f[k].x, f[k].y, idx);
      let step = near.i - idx;
      if (step > N / 2) step -= N;
      if (step < -N / 2) step += N;
      idx = near.i;
      dist += step;
      // Fill the steps passed since the last frame, in time order between the two frames.
      for (let d = Math.max(0, prevDist + 1); d <= Math.min(span, dist); d++) {
        if (isNaN(reach[d])) reach[d] = (k - 1 + (d - prevDist) / Math.max(1, dist - prevDist)) * g.step;
      }
      prevDist = Math.max(prevDist, dist);
    }
    g.reach = reach;
    return g;
  }

  // Seconds into the ghost's replay right now: lap ghosts restart at every lap.
  const ghostClock = () => (ghost && ghost.lap ? raceTime - lapStart : raceTime);

  // Live gap to the ghost in seconds (negative = you're ahead), or null when there's nothing to say.
  function ghostGap() {
    if (!ghost?.reach || countdown > 0 || player.finished !== null) return null;
    const d = ghost.lap ? player.dist - player.lap * N : player.dist;
    if (d < 4 || d >= ghost.reach.length) return null;
    const at = ghost.reach[d];
    return isNaN(at) ? null : ghostClock() - at;
  }

  function saveGhost(time) {
    if (!recordsValid()) return;
    const frames = encode(recorded);
    const key = ghostKey(track.id, laps);
    const local = Arcade.load(key, null);
    if (!local || time < local.time) Arcade.save(key, { time, frames });
    if (!posting() || track.custom || laps !== 3) return;
    Online.saveGhost(track.id, time, frames).catch(() => {}); // rules keep only faster times
    // Our own best race goes up for friends to chase. 'ghost:up:<track>' remembers the time we
    // last sent, so a best set before this existed still gets uploaded once.
    const best = Arcade.load(key, null);
    const upKey = 'ghost:up:' + track.id;
    if (best && Arcade.load(upKey, null) !== best.time) {
      const me = Arcade.profile();
      Online.put(friendGhostPath(track.id, me.id), { name: me.name, time: best.time, frames: best.frames, skin: mySkin().id, t: Online.TIMESTAMP })
        .then(() => Arcade.save(upKey, best.time))
        .catch(() => {});   // a slower time than the one already up is refused: harmless
    }
  }

  // A lap counts for your lap ghost if you didn't press boost during it (boost pads are part of
  // the track, so they're fine). Overtakes don't matter: cars drive through each other.
  const LAP_GHOST_MODES = ['trial', 'quick', 'career', 'tournament'];
  function saveLapGhost(lapTime, frames) {
    if (AUTOPILOT || online() || track.test || lapBoostUsed || !LAP_GHOST_MODES.includes(mode) || frames.length < 20) return false;
    const key = lapGhostKey(track.id);
    const prev = Arcade.load(key, null);
    if (prev && prev.time <= lapTime) return false;
    Arcade.save(key, { time: lapTime, frames: encode(frames), skin: mySkin().id, t: Date.now() });
    return true;
  }

  function ghostAt(t) {
    if (!ghost) return null;
    const f = t / ghost.step;
    const i = Math.floor(f);
    if (i < 0 || i >= ghost.frames.length - 1) return null;
    const a = ghost.frames[i], b = ghost.frames[i + 1], k = f - i;
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, a: a.a + angleDiff(b.a, a.a) * k };
  }

  // ---------- Share codes: ghosts ----------

  // Your best lap on a track as a code: the track goes inside too when it's one you built.
  function lapGhostCode(t) {
    const g = Arcade.load(lapGhostKey(t.id), null);
    if (!g) return null;
    const me = Arcade.profile();
    const ref = t.custom ? { track: layoutOf(t) } : { trackId: t.id };
    return Share.encodeGhost({ name: me.name, skin: g.skin || mySkin().id, time: g.time, lap: true, frames: decode(g.frames), step: GHOST_STEP, ...ref });
  }

  function shareLapGhost(t) {
    const code = lapGhostCode(t);
    if (!code) return Arcade.toast('No lap yet', `Drive a clean lap on ${t.name} first (no boost button).`);
    showCode(`Your best lap · ${esc(t.name)}`, code, `${fmt(Arcade.load(lapGhostKey(t.id), null).time)} lap. Send this to a friend: they paste it into <b>Play a code</b> and race your ghost.`);
  }

  // Adds a friend's ghost code (and its track, if it's a custom one). Returns { track, entry }.
  function importGhost(code) {
    const g = Share.decodeGhost(code);
    let t;
    if (g.trackId) {
      t = D.trackById(g.trackId);
      if (!t) throw new Error('That ghost is on a track this copy of Pocket Racer doesn\'t have yet.');
    } else {
      t = importTrack(g.track, g.name);
    }
    const name = safeName(g.name, 'Friend');
    const entry = { key: Share.hash(t.id + ':' + name).toString(36), track: t.id, name, skin: D.SKINS.some(k => k.id === g.skin) ? g.skin : 'cherry', time: g.time, lap: g.lap, code: Share.clean(code), t: Date.now() };
    // One ghost per friend per track: keep their fastest.
    const box = ghostBox();
    const at = box.findIndex(x => x.key === entry.key);
    if (at >= 0 && box[at].time <= entry.time) return { track: t, entry: box[at], older: true };
    if (at >= 0) box.splice(at, 1);
    box.push(entry);
    // Keep the box from growing forever: oldest first out.
    while (box.length > 80) box.splice(box.reduce((o, x, i) => (x.t < box[o].t ? i : o), 0), 1);
    Arcade.save(GHOST_BOX, box);
    return { track: t, entry };
  }

  // A track from a code joins your builder tracks (once: the same layout is matched by signature).
  function importTrack(layout, by = '') {
    const sig = Share.trackSig(layout);
    const have = findBySig(sig);
    if (have) return have;
    if (!D.THEMES.some(th => th.id === layout.theme)) layout.theme = 'meadow';
    const check = checkTrack(layout.points);
    if (!check.ok) throw new Error(`That track can't be raced: ${check.msg.toLowerCase()}.`);
    const t = { id: 'custom-' + sig, name: safeName(layout.name, 'Shared track'), theme: layout.theme, points: layout.points, items: cleanItems(layout.items, check.path), by: by ? safeName(by, '') : '' };
    const stored = Arcade.load('tracks', []);
    stored.push(t);
    Arcade.save('tracks', stored);
    return findTrack(t.id);
  }

  // ---------- Driving ----------

  // Cars drive straight through each other, so rivals never get in the way of a good lap.
  // The handling is the same as it always was, so old ghosts and records stay fair.
  function drive(car, dt, gas, brake, steer, useBoost) { RacerCore.drive(path, car, dt, gas, brake, steer, useBoost); }

  // ---------- Builder pieces: boost pads, ramps, checkpoints ----------

  // In the air off a ramp the car keeps its line: no steering, no grip, barely any drag. The
  // ground handling (core.js) is untouched, so tracks without ramps drive exactly as before.
  function airMove(car, dt) {
    car.air -= dt;
    car.v -= car.v * 0.12 * dt;
    car.x = clamp(car.x + Math.cos(car.a) * car.v * dt, CAR_R, W - CAR_R);
    car.y = clamp(car.y + Math.sin(car.a) * car.v * dt, CAR_R, H - CAR_R);
    car.steer *= 0.9;
    car.slide *= 0.9;
    car.braking = false;
    const near = nearest(car.x, car.y, car.idx);
    let step = near.i - car.idx;
    if (step > N / 2) step -= N;
    if (step < -N / 2) step += N;
    car.idx = near.i;
    car.dist += step;
    car.offTrack = false;
    if (car.air <= 0) {
      car.air = 0;
      puff(car, 10, scene.theme.dust, 40);
      if (car === player && mode !== 'demo') {
        shake = Math.max(shake, 0.3);
        Arcade.tone({ freq: 150, to: 55, dur: 0.16, type: 'sine', vol: 0.09 });
      }
    }
  }

  // Did a car pass path step k going forward between two distances?
  const crossed = (from, to, k) => to > from && Math.floor((to - k) / N) > Math.floor((from - k) / N);

  function hitPieces(car, from) {
    for (const pc of pieces) {
      if (!crossed(from, car.dist, pc.i)) continue;
      const me = car === player && mode !== 'demo';
      if (pc.k === 'boost') {
        const p = path[pc.i];
        const side = (car.x - p.x) * Math.cos(p.a + Math.PI / 2) + (car.y - p.y) * Math.sin(p.a + Math.PI / 2);
        if (Math.abs(side - pc.o) > 22 || car.air > 0) continue;
        car.padT = 0.9;
        if (me) {
          shake = Math.max(shake, 0.12);
          Arcade.tone({ freq: 300, to: 900, dur: 0.22, type: 'sawtooth', vol: 0.04 });
          for (let i = 0; i < 6; i++) boostFlame();
        }
      } else if (pc.k === 'ramp') {
        if (car.air > 0 || car.v < 90) continue;
        car.airMax = car.air = clamp(0.28 + (car.v / TOP_SPEED) * 0.34, 0.28, 0.68);
        if (me) Arcade.tone({ freq: 220, to: 520, dur: 0.2, type: 'triangle', vol: 0.05 });
      } else if (pc.k === 'cp' && me && player.finished === null) {
        onCheckpoint(pc);
      }
    }
  }

  // Checkpoints show a split: against the ghost if there is one, else your lap time so far.
  function onCheckpoint(pc) {
    const n = cps.indexOf(pc);
    cpHit = n;
    const gap = ghostGap();
    const sub = gap !== null ? `${gap <= 0 ? '−' : '+'}${Math.abs(gap).toFixed(2)}s vs ${ghost.name}` : fmt(raceTime - lapStart);
    banner(`CHECKPOINT ${n + 1}/${cps.length}`, sub);
    Arcade.tone({ freq: gap !== null && gap > 0 ? 440 : 660, to: gap !== null && gap > 0 ? 330 : 990, dur: 0.12, type: 'triangle', vol: 0.05 });
  }

  // Rivals chase a point on the racing line a little ahead (further at speed) and steer along
  // the arc that reaches it, then hold the line's planned speed scaled by their pace.
  function aiInput(car, dt) {
    car.laneT -= dt;
    const racingPlayer = player && car !== player && !player.ai && player.finished === null && mode !== 'demo' && mode !== 'drift';
    const { off, nx, ny, lim, speed } = racing;
    // Ahead of you and close: swing across to cover your line (higher levels only).
    const gap = racingPlayer ? car.dist - player.dist : -1;
    const blocking = racingPlayer && level.block && gap > 6 && gap < 70 && car.v > 140;
    if (blocking) {
      const pi = player.idx;
      const mine = (player.x - path[pi].x) * nx[pi] + (player.y - path[pi].y) * ny[pi];
      car.lane += (clamp(mine - off[car.idx], -26, 26) - car.lane) * Math.min(1, dt * 3);
      car.laneT = 0.4;
    } else if (car.laneT <= 0) {
      car.lane = Arcade.rand(-1, 1) * level.wander;
      car.laneT = Arcade.rand(1.5, 3.5);
    }
    const j = (car.idx + Math.round((24 + Math.max(0, car.v) * 0.22) / STEP)) % N;
    const o = clamp(off[j] + car.lane, -lim, lim);
    const dx = path[j].x + nx[j] * o - car.x, dy = path[j].y + ny[j] * o - car.y;
    const yaw = 2 * car.v * Math.sin(angleDiff(Math.atan2(dy, dx), car.a)) / Math.max(1, Math.hypot(dx, dy));
    const grip = Math.max(0.2, Math.min(1, Math.abs(car.v) / 110));
    const steer = clamp(yaw / (TURN * grip), -1, 1);
    // Catch-up: the further behind you a rival is, the harder they push (never when you're the demo).
    let pace = car.pace;
    if (racingPlayer && level.rubber) pace *= 1 + clamp((player.dist - car.dist) / (N * 0.3), 0, 1) * level.rubber;
    const target = speed[(car.idx + 2) % N] * pace;
    // Boost on the straights, like you would: the tank fills slowly, and faster in your wake.
    car.aiBoost = false;
    if (level.boost && mode !== 'demo' && dt < 0.1) {
      car.tank = Math.min(1, car.tank + dt * 0.05 * level.boost);
      const ahead = speed[(car.idx + 12) % N] >= TOP_SPEED * 0.92 && speed[(car.idx + 2) % N] >= TOP_SPEED * 0.92;
      if (ahead && car.tank > 0.05 && car.v > TOP_SPEED * 0.8 && car.finished === null) {
        car.aiBoost = true;
        car.tank = Math.max(0, car.tank - dt / BOOST_DRAIN);
      }
    }
    return { gas: car.v < target || car.aiBoost, brake: car.v > target + 10 && !car.aiBoost, steer };
  }

  // Slipstream: sit in a rival's wake to fill the boost tank. Away from traffic it refills slowly.
  function updateDraft(dt) {
    drafting = false;
    if (mode === 'demo' || player.finished !== null || countdown > 0) return;
    for (const c of cars) {
      if (c === player) continue;
      const dx = c.x - player.x, dy = c.y - player.y, d = Math.hypot(dx, dy);
      if (d > DRAFT_RANGE || d < 14) continue;
      if (Math.abs(angleDiff(Math.atan2(dy, dx), player.a)) > DRAFT_ANGLE) continue;
      drafting = true;
      break;
    }
    boost = Math.min(1, boost + dt * (drafting ? BOOST_CHARGE : 0.06));
  }

  function boostFlame() {
    if (particles.length > 300) return;
    const m = A.MODELS[player.skin.model] || A.MODELS.coupe;
    const bx = m.wheels[0][0];
    const c = Math.cos(player.a), s = Math.sin(player.a);
    for (let i = 0; i < 2; i++) {
      const off = (i ? 1 : -1) * 5;
      particles.push({
        x: player.x + c * bx - s * off, y: player.y + s * bx + c * off,
        vx: -c * 90 + Arcade.rand(-30, 30), vy: -s * 90 + Arcade.rand(-30, 30),
        life: 0, max: Arcade.rand(0.15, 0.35), size: Arcade.rand(2, 4), grow: 18,
        color: Arcade.pick(['#ffd25e', '#ff8a1f', '#fff2b3']), kind: 'smoke',
      });
    }
  }

  // ---------- Item boxes (races against rivals) ----------
  // Drive through a box to pick up an item, Space (or the item button) uses it:
  //   oil: drops a slick behind you, a car that hits it spins out · surge: refills the boost tank
  //   and gives a burst · shield: for a few seconds a slick can't touch you.
  // Rivals pick them up and use them too. Using any item voids records, like boost does.
  const ITEM_MODES = ['quick', 'knockout', 'comeback', 'tournament'];
  const ITEMS = { oil: { name: 'Oil slick', color: '#2b2f3a' }, surge: { name: 'Surge', color: '#ffb347' }, shield: { name: 'Shield', color: '#5ef0ff' } };
  let boxes = [], slicks = [], held = null, itemWas = false;

  function setupItems(opts) {
    boxes = []; slicks = []; held = null; itemWas = false;
    for (const c of cars) { c.item = null; c.itemT = 0; c.shield = 0; c.spin = 0; }
    if (!ITEM_MODES.includes(mode) || opts.vs || mode === 'demo') return;
    for (const f of [0.14, 0.38, 0.6, 0.83]) {
      const i = Math.floor(N * f), p = path[i];
      for (const side of [-1, 1]) boxes.push({ x: p.x + Math.cos(p.a + Math.PI / 2) * side * 15, y: p.y + Math.sin(p.a + Math.PI / 2) * side * 15, t: 0 });
    }
  }

  function pickItem(car) {
    // Whoever is further back gets better items.
    const back = cars.filter(o => o.dist > car.dist).length / Math.max(1, cars.length - 1);
    const r = Math.random();
    return r < 0.3 + back * 0.1 ? 'oil' : r < 0.62 ? 'shield' : 'surge';
  }

  function updateItems(dt) {
    for (const b of boxes) b.t = Math.max(0, b.t - dt);
    for (const s of slicks) { s.t -= dt; s.age += dt; }
    slicks = slicks.filter(s => s.t > 0);
    for (const car of cars) {
      if (car.eliminated || car.finished !== null || car.remote) continue;
      car.shield = Math.max(0, car.shield - dt);
      car.spin = Math.max(0, car.spin - dt);
      car.itemT -= dt;
      if (car.air > 0) continue;
      for (const b of boxes) {
        if (b.t > 0 || Math.hypot(b.x - car.x, b.y - car.y) > 22) continue;
        const mine = car === player && !car.ai;
        if (mine ? held : car.item) continue;
        b.t = 6;
        const it = pickItem(car);
        if (mine) {
          held = it;
          raceBoostUsed = true;
          lapBoostUsed = true;
          Arcade.tone({ freq: 500, to: 900, dur: 0.12, type: 'triangle', vol: 0.05 });
        } else { car.item = it; car.itemT = Arcade.rand(1.5, 4); }
      }
      for (const s of slicks) {
        if (Math.hypot(s.x - car.x, s.y - car.y) > 17 || (s.owner === car && s.age < 1.2)) continue;
        s.t = 0;
        if (car.shield > 0) { car.shield = 0; if (car === player) banner('SHIELDED'); continue; }
        car.spin = 0.75;
        car.spinDir = Math.random() < 0.5 ? -1 : 1;
        car.v *= 0.45;
        puff(car, 10, '#222', 30);
        if (car === player && mode !== 'demo') { shake = Math.max(shake, 0.3); banner('SPUN OUT'); Arcade.tone({ freq: 380, to: 90, dur: 0.4, type: 'sawtooth', vol: 0.05 }); }
      }
    }
  }

  function applyItem(car, it) {
    if (it === 'oil') slicks.push({ x: car.x - Math.cos(car.a) * 26, y: car.y - Math.sin(car.a) * 26, t: 14, age: 0, owner: car });
    else if (it === 'surge') { car.padT = 1.2; if (car === player) { boost = 1; for (let i = 0; i < 8; i++) boostFlame(); Arcade.tone({ freq: 300, to: 900, dur: 0.22, type: 'sawtooth', vol: 0.045 }); } }
    else if (it === 'shield') car.shield = 8;
  }

  function useItem() {
    if (!held || state !== 'playing' || countdown > 0 || player.finished !== null) return;
    applyItem(player, held);
    held = null;
  }

  function aiItems(car) {
    if (!car.item || car.itemT > 0 || car.finished !== null) return;
    const it = car.item;
    if (it === 'oil' && !cars.some(o => o !== car && o.dist < car.dist && car.dist - o.dist < 40 && car.dist - o.dist > 4)) return;
    if (it === 'surge' && car.v < 200) return;
    applyItem(car, it);
    car.item = null;
  }

  function drawItems(now) {
    for (const s of slicks) {
      ctx.fillStyle = `rgba(14,16,22,${Math.min(0.85, s.t / 3)})`;
      ctx.beginPath(); ctx.ellipse(s.x, s.y, 15, 11, 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(120,150,255,0.25)';
      ctx.beginPath(); ctx.ellipse(s.x - 3, s.y - 2, 6, 3, 0.4, 0, Math.PI * 2); ctx.fill();
    }
    for (const b of boxes) {
      if (b.t > 0) continue;
      const k = Math.sin(now * 3 + b.x);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(now * 1.5);
      ctx.scale(1 + k * 0.08, 1 + k * 0.08);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.strokeStyle = '#ff8a1f';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.roundRect(-8, -8, 16, 16, 4); ctx.fill(); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#ff8a1f';
      ctx.font = '800 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('?', b.x, b.y + 4);
    }
    for (const car of cars) {
      if (car.shield > 0) {
        ctx.strokeStyle = `rgba(94,240,255,${car.shield < 2 ? 0.3 + 0.3 * Math.sin(now * 20) : 0.7})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(car.x, car.y, 17, 0, Math.PI * 2); ctx.stroke();
      }
    }
  }

  function drawHeldItem() {
    if (!ITEM_MODES.includes(mode) || !boxes.length || state === 'menu') return;
    const text = held ? `${ITEMS[held].name} · Space` : 'No item';
    const k = canvas.width / Math.max(1, canvas.getBoundingClientRect().width);   // draw at screen size
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `700 ${Math.round(15 * k)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const h = 32 * k, w = ctx.measureText(text).width + 44 * k, x = canvas.width / 2, y = canvas.height - 30 * k;
    ctx.fillStyle = 'rgba(10,12,18,0.75)';
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, 9 * k); ctx.fill();
    ctx.fillStyle = held ? ITEMS[held].color : '#555b68';
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * k;
    ctx.beginPath(); ctx.arc(x - w / 2 + 18 * k, y, 7 * k, 0, Math.PI * 2); ctx.fill(); if (held) ctx.stroke();
    ctx.fillStyle = held ? '#fff' : '#8d94a1';
    ctx.fillText(text, x + 10 * k, y + 5 * k);
    ctx.restore();
  }

  function launch() {
    if (mode === 'demo' || mode === 'trial' || mode === 'drift' || player.ai) return;
    player.padT = 1.1;
    raceBoostUsed = true;
    shake = Math.max(shake, 0.14);
    banner('PERFECT LAUNCH', 'Great start');
    Arcade.tone({ freq: 260, to: 1000, dur: 0.3, type: 'sawtooth', vol: 0.045 });
    for (let i = 0; i < 8; i++) boostFlame();
  }

  function update(dt) {
    if (countdown > 0) {
      const before = Math.ceil(countdown);
      countdown -= dt;
      const after = Math.ceil(countdown);
      if (after !== before && after > 0 && after <= 3) S.sfx.light();
      if (gasAt === null && (keys.up || touchGas)) gasAt = Math.max(0, countdown);
      if (countdown <= 0) {
        S.sfx.go();
        banner('GO!');
        if (gasAt !== null && gasAt <= 0.4) launch(); else launchWatch = gasAt === null ? 0.15 : 0;
        for (const car of cars) puff(car, 8, car.skin.smoke);
      }
      updateLights();
      updateParticles(dt);
      return;
    }
    raceTime += dt;
    boosting = false;
    if (launchWatch > 0) {
      launchWatch -= dt;
      if (keys.up || touchGas) { launchWatch = 0; launch(); }
    }
    updateDraft(dt);
    updateLights();
    if (keys.item && !itemWas) useItem();
    itemWas = keys.item;
    if (boxes.length) updateItems(dt);

    for (const car of cars) {
      if (car.remote) { followRemote(car, dt); effects(car, dt); continue; }
      if (car.eliminated) { drive(car, dt, false, true, 0); effects(car, dt); continue; }
      let input;
      if (car === player && !car.ai && car.finished === null) {
        input = { gas: keys.up || touchGas, brake: keys.down, steer: (keys.right ? 1 : 0) - (keys.left ? 1 : 0), boost: keys.boost && mode !== 'trial' && mode !== 'drift' };
      } else if (car.finished !== null && car !== player) {
        input = { gas: false, brake: true, steer: aiInput(car, dt).steer };
      } else {
        input = aiInput(car, dt); // rivals, the demo, and your car on autopilot after the flag
      }
      let useBoost = !!car.aiBoost && car !== player;
      if (car === player && input.boost && boost > 0.01 && car.v > 40 && !car.air) {
        useBoost = true;
        boosting = true;
        raceBoostUsed = true;
        lapBoostUsed = true;
        boost = Math.max(0, boost - dt / BOOST_DRAIN);
      }
      if (car.padT > 0) {
        car.padT -= dt;
        useBoost = true;
      }
      const from = car.dist;
      if (car.air > 0) airMove(car, dt);
      else if (car.spin > 0) { car.a += (car.spinDir || 1) * dt * 12; drive(car, dt, false, false, 0, false); }
      else drive(car, dt, input.gas, input.brake, input.steer, useBoost);
      if (pieces.length) hitPieces(car, from);
      if (car !== player || car.ai) aiItems(car);
      effects(car, dt);
      if (useBoost && car === player) boostFlame();
      const lap = Math.floor(car.dist / N);
      if (lap > car.lap) {
        car.lap = lap;
        if (car === player && mode !== 'demo' && lap <= laps) onPlayerLap(lap);
        if (lap >= laps && car.finished === null) car.finished = raceTime;
      }
    }
    updateParticles(dt);

    if (mode === 'knockout' && player.finished === null && finishT === null) {
      koTimer -= dt;
      if (koTimer <= 0) knockoutDrop();
    }
    if (mode === 'chase') {
      chaseLeft -= dt;
      const cp = chaseCps.length ? path[chaseCps[chaseNext]] : null;
      if (cp && Math.hypot(player.x - cp.x, player.y - cp.y) < 62) {
        chaseCount++;
        chaseNext = (chaseNext + 1) % chaseCps.length;
        const bonus = Math.max(1.6, CHASE_BONUS - chaseCount * 0.03);
        chaseLeft += bonus;
        Arcade.tone({ freq: 620 + Math.min(400, chaseCount * 15), to: 990, dur: 0.1, type: 'triangle', vol: 0.04 });
        if (chaseCount % 5 === 0) banner(`${chaseCount} CHECKPOINTS`, `+${bonus.toFixed(1)}s`);
        if (chaseCount >= 15) Arcade.flag('pocket-racer-chase');
        if (chaseCount >= 30) Arcade.flag('pocket-racer-chase30');
      }
      if (chaseLeft <= 0) {
        chaseLeft = 0;
        finishChase();
        return;
      }
    }
    if (mode === 'rush') {
      rushLeft -= dt;
      updateRush(dt);
      if (rushLeft <= 0) {
        rushLeft = 0;
        finishRush();
        return;
      }
    }
    if (mode === 'drift' && player.finished === null) updateDrift(dt);

    if (mode === 'demo') {
      demoT -= dt;
      if (demoT <= 0) startDemo();
      return;
    }

    if (player.finished === null) {
      recordAcc += dt;
      while (recordAcc >= GHOST_STEP) {
        recordAcc -= GHOST_STEP;
        recorded.push({ x: player.x, y: player.y, a: player.a });
      }
      lapAcc += dt;
      while (lapAcc >= GHOST_STEP) {
        lapAcc -= GHOST_STEP;
        if (lapFrames.length < 3000) lapFrames.push({ x: player.x, y: player.y, a: player.a });
      }
    }
    shake = Math.max(0, shake - dt);

    if (net) {
      reached(net.mine, player.dist, raceTime);
      net.sendT -= dt;
      if (net.sendT <= 0 || (player.finished !== null && !net.sentFinish)) {
        net.sendT = SEND_EVERY;
        net.sentFinish = player.finished !== null;
        net.conn.state({ x: Math.round(player.x), y: Math.round(player.y), a: Math.round(player.a * 100) / 100, v: Math.round(player.v), d: player.dist, f: player.finished });
      }
    }

    const pos = position(player);
    if (pos < lastPos && player.finished === null && raceTime > 2) {
      overtakes += lastPos - pos;
      S.sfx.overtake();
      if (mode === 'comeback') {
        comebackGained = Math.max(comebackGained, COMEBACK_CARS - pos);
        banner(pos === 1 ? 'INTO THE LEAD!' : `UP TO ${ordinal(pos)}`, `${COMEBACK_CARS - pos} places gained`);
      } else if (mode !== 'drift') banner('OVERTAKE!');
      if (overtakes >= 5) Arcade.flag('pocket-racer-overtake');
    }
    lastPos = pos;

    if (player.finished !== null && finishT === null) {
      finishT = 1.6;
      player.pace = 0.5;
      player.ai = true;
      const place = position(player);
      if (mode === 'drift') bankDrift();
      const solo = mode === 'trial' || mode === 'drift';
      banner(mode === 'drift' ? 'DRIFT OVER' : solo ? 'FINISH' : place === 1 ? 'WINNER!' : `${ordinal(place)} PLACE`, mode === 'drift' ? `${Math.round(drift.total).toLocaleString()} pts` : fmt(player.finished));
      (place === 1 || solo ? S.sfx.win : place <= 3 ? S.sfx.podium : S.sfx.lose)();
      if (place <= 3 || solo) confetti(place === 1 ? 90 : 40);
    }
    if (finishT !== null && state === 'playing') {
      finishT -= dt;
      if (finishT <= 0) {
        S.stopCar();
        if (online()) finishOnline();
        else if (mode === 'trial') finishTrial();
        else if (mode === 'drift') finishDrift();
        else if (mode === 'tournament') finishTournamentRace();
        else if (mode === 'knockout' && koOut) finishKnockout();
        else finishRace();
      }
    }
    updateHud();
  }

  function onPlayerLap(lap) {
    if (mode === 'chase' || mode === 'rush') return;
    const lapTime = raceTime - lapStart;
    lapStart = raceTime;
    // The lap just driven might be your new best lap ghost; then start recording the next one.
    const newLapGhost = saveLapGhost(lapTime, lapFrames);
    lapFrames = [{ x: player.x, y: player.y, a: player.a }];
    lapAcc = 0;
    lapBoostUsed = false;
    cpHit = -1;
    if (newLapGhost && ghost?.lap && ghost.mine) ghost.lapBeaten = true;
    const record = Arcade.load(lapKey(track.id), null);
    const fastest = lapTime < bestLap;
    bestLap = Math.min(bestLap, lapTime);
    if (lap >= laps) return;
    if (mode !== 'drift' && recordsValid() && !track.custom && (!record || lapTime < record) && fastest) {
      banner('LAP RECORD', fmt(lapTime));
      S.sfx.bestLap();
    } else if (lap === laps - 1) {
      banner('FINAL LAP', fmt(lapTime));
      S.sfx.finalLap();
    } else {
      banner(`LAP ${lap + 1}/${laps}`, fmt(lapTime));
      S.sfx.lap();
    }
  }

  const position = car => 1 + cars.filter(c => c !== car && (
    (c.finished !== null && (car.finished === null || c.finished < car.finished)) ||
    (c.finished === null && car.finished === null && c.dist > car.dist))).length;

  // Records only stand for runs with no boost and no overtakes, so the leaderboards stay a
  // pure test of driving. Time trials disable boost entirely, so every trial time is eligible.
  const recordsValid = () => !raceBoostUsed && overtakes === 0;
  const aliveCars = () => cars.filter(c => !c.eliminated && c.finished === null);

  // ---------- Effects: smoke, dust, skid marks, confetti ----------

  function rearWheels(car) {
    const m = A.MODELS[car.skin.model] || A.MODELS.coupe;
    const bx = m.wheels[0][0], by = m.wheels[0][1];
    const c = Math.cos(car.a), s = Math.sin(car.a);
    return [[car.x + c * bx - s * by, car.y + s * bx + c * by], [car.x + c * bx + s * by, car.y + s * bx - c * by]];
  }

  function puff(car, n, color, spread = 30) {
    const [l, r] = rearWheels(car);
    for (let i = 0; i < n; i++) {
      const w = i % 2 ? l : r;
      particles.push({
        x: w[0], y: w[1], vx: Arcade.rand(-spread, spread) - Math.cos(car.a) * 20, vy: Arcade.rand(-spread, spread) - Math.sin(car.a) * 20,
        life: 0, max: Arcade.rand(0.5, 0.9), size: Arcade.rand(3, 6), grow: 14, color, kind: 'smoke',
      });
    }
  }

  function effects(car, dt) {
    const wheels = rearWheels(car);
    const speed = Math.abs(car.v);
    const sliding = car.slide > 0.3 && !car.offTrack;
    if (car.rear && (sliding || (car.offTrack && speed > 60))) {
      skidCtx.strokeStyle = car.offTrack ? 'rgba(40,28,12,0.16)' : `rgba(16,16,18,${0.18 + car.slide * 0.2})`;
      skidCtx.lineWidth = 2.6;
      skidCtx.lineCap = 'round';
      skidCtx.beginPath();
      for (let k = 0; k < 2; k++) {
        skidCtx.moveTo(car.rear[k][0], car.rear[k][1]);
        skidCtx.lineTo(wheels[k][0], wheels[k][1]);
      }
      skidCtx.stroke();
    }
    car.rear = wheels;
    car.puff -= dt;
    if (car.puff > 0 || particles.length > 320) return;
    if (sliding) {
      car.puff = 0.05;
      puff(car, 2, car.skin.smoke, 14);
    } else if (car.offTrack && speed > 60) {
      car.puff = 0.06;
      puff(car, 2, scene.theme.dust, 22);
    } else if (car.gas && speed < 90 && raceTime < 3 && mode !== 'demo') {
      car.puff = 0.08;
      puff(car, 1, 'rgba(200,200,200,0.8)', 10);
    }
  }

  function confetti(n) {
    const colors = ['#ffc53d', '#ff4d5e', '#4f8cff', '#3ddc84', '#ffffff', '#c77dff'];
    for (let i = 0; i < n; i++) {
      const a = Arcade.rand(0, Math.PI * 2), sp = Arcade.rand(60, 240);
      particles.push({
        x: player.x, y: player.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: Arcade.rand(1.2, 2.2),
        size: Arcade.rand(2, 4), color: Arcade.pick(colors), kind: 'confetti', spin: Arcade.rand(-12, 12), r: Arcade.rand(0, 6),
      });
    }
  }

  function updateParticles(dt) {
    for (const p of particles) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const drag = p.kind === 'confetti' ? 1.6 : 3;
      p.vx -= p.vx * drag * dt;
      p.vy -= p.vy * drag * dt;
      if (p.grow) p.size += p.grow * dt;
      if (p.spin) p.r += p.spin * dt;
    }
    particles = particles.filter(p => p.life < p.max);
  }

  function drawParticles(kind) {
    for (const p of particles) {
      if ((p.kind === 'confetti') !== (kind === 'confetti')) continue;
      const k = 1 - p.life / p.max;
      ctx.globalAlpha = p.kind === 'confetti' ? Math.min(1, k * 2) : k * 0.5;
      ctx.fillStyle = p.color;
      if (p.kind === 'confetti') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillRect(-p.size, -p.size / 2.5, p.size * 2, p.size / 1.25);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---------- Camera ----------

  const cam = { x: W / 2, y: H / 2, z: 1 };
  let snapCamera = true;
  let camMode = Arcade.load('racer:cam', 'auto');
  const fullZoom = () => Math.min(cw / (W + 16), ch / (H + 16));
  const following = () => state !== 'edit' && (camMode === 'follow' || (camMode === 'auto' && fullZoom() < 0.72));

  function updateCamera(dt) {
    let tx = W / 2, ty = H / 2, tz = fullZoom();
    const target = mode === 'demo' ? cars.reduce((a, b) => (b.dist > a.dist ? b : a), cars[0]) : player;
    if (following() && target) {
      const speed = Math.abs(target.v) / TOP_SPEED;
      tz = Math.max(fullZoom() * 1.05, Math.min(cw, ch) / 360 * (1 - speed * 0.14));
      tx = target.x + Math.cos(target.a) * target.v * 0.32;
      ty = target.y + Math.sin(target.a) * target.v * 0.32;
      // Don't look much past the edge of the world.
      const hw = cw / 2 / tz, hh = ch / 2 / tz, slack = MARGIN * 0.9;
      tx = hw * 2 > W + slack * 2 ? W / 2 : clamp(tx, hw - slack, W - hw + slack);
      ty = hh * 2 > H + slack * 2 ? H / 2 : clamp(ty, hh - slack, H - hh + slack);
    }
    const k = snapCamera ? 1 : 1 - Math.exp(-dt * 4.5);
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
    cam.z += (tz - cam.z) * (snapCamera ? 1 : 1 - Math.exp(-dt * 3));
    snapCamera = false;
  }

  function worldMatrix() {
    let sx = 0, sy = 0;
    if (state === 'playing' && player && player.offTrack && Math.abs(player.v) > 80 && !player.ai) {
      sx = Arcade.rand(-1, 1) * 1.2;
      sy = Arcade.rand(-1, 1) * 1.2;
    }
    if (shake > 0 && state === 'playing') {
      sx += Arcade.rand(-1, 1) * shake * 14;
      sy += Arcade.rand(-1, 1) * shake * 14;
    }
    const z = cam.z * dpr;
    return new DOMMatrix([z, 0, 0, z, dpr * (cw / 2 - cam.x * cam.z + sx), dpr * (ch / 2 - cam.y * cam.z + sy)]);
  }

  function setCamMode(m) {
    camMode = m;
    Arcade.save('racer:cam', m);
    snapCamera = true;
  }

  // ---------- Drawing ----------

  function draw(dt) {
    updateCamera(dt);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0d12';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!scene) return;
    const m = worldMatrix();
    ctx.setTransform(m);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sceneLayer, -MARGIN, -MARGIN, W + MARGIN * 2, H + MARGIN * 2);
    ctx.drawImage(skidLayer, 0, 0, W, H);
    A.drawCrowd(ctx, scene, performance.now() / 1000, finishT !== null ? 1 : 0);
    drawParticles('smoke');

    const racingNow = state !== 'menu';
    const now = performance.now() / 1000;
    if (pieces.length) drawPadGlow(now);
    if (boxes.length || slicks.length) drawItems(now);
    const g = racingNow ? ghostAt(ghostClock()) : null;
    if (g) drawGhost(g, now);

    // Rivals are see-through where they overlap you, so your own car always stays visible.
    const others = cars.filter(c => c !== player || mode === 'demo');
    for (const car of others) {
      const over = mode !== 'demo' && Math.hypot(car.x - player.x, car.y - player.y) < CAR_R * 2.5;
      drawRacer(car, { steer: car.steer, brake: car.braking, boost: car.aiBoost || car.padT > 0, alpha: car.eliminated ? 0.2 : over ? 0.5 : 1 });
    }
    if (mode !== 'demo') drawRacer(player, { steer: player.steer, brake: player.braking, boost: boosting || player.padT > 0 });

    drawHeldItem();

    // Labels: ghost, the online opponent, and an arrow over you on the grid.
    ctx.textAlign = 'center';
    ctx.font = '700 10px system-ui, sans-serif';
    if (g) ghostTag(g);
    for (const car of cars) {
      if (car === player || mode === 'demo' || (!car.remote && !following())) continue;
      tag(car.eliminated ? `${car.name} · OUT` : car.name, car.x, car.y - 18, car.eliminated ? '#8d94a1' : car.skin.paint);
    }
    if (mode === 'chase' && chaseCps.length) {
      const cp = path[chaseCps[chaseNext]];
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 180);
      ctx.strokeStyle = `rgba(255,197,61,${0.5 + pulse * 0.4})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, 34 + pulse * 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (mode === 'rush') drawRushCoins();
    if (mode === 'drift' && racingNow) drawDriftMeter();
    if (racingNow && raceTime < 3 && mode !== 'demo') {
      const bob = Math.sin(performance.now() / 150) * 2;
      ctx.fillStyle = '#ffc53d';
      ctx.beginPath();
      ctx.moveTo(player.x - 7, player.y - 27 + bob);
      ctx.lineTo(player.x + 7, player.y - 27 + bob);
      ctx.lineTo(player.x, player.y - 18 + bob);
      ctx.fill();
    }
    drawParticles('confetti');
    if (scene.theme.night) A.drawNight(nightLayer, ctx, scene, cars, m);
    drawMinimap();
  }

  // A car, lifted toward the camera while it's in the air off a ramp.
  function drawRacer(car, opts) {
    if (!(car.air > 0)) return A.drawCar(ctx, car.skin, car.x, car.y, car.a, opts);
    const h = Math.sin(Math.PI * (1 - car.air / car.airMax));
    ctx.fillStyle = `rgba(0,0,0,${0.3 - h * 0.15})`;
    ctx.beginPath();
    ctx.ellipse(car.x + 4 + h * 10, car.y + 5 + h * 12, 13 - h * 2, 8 - h, car.a, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.scale(1 + h * 0.4, 1 + h * 0.4);
    ctx.translate(-car.x, -car.y);
    A.drawCar(ctx, car.skin, car.x, car.y, car.a, opts);
    ctx.restore();
  }

  // Ghosts: see-through, with a soft halo in their colour so they read as "not a real car".
  const ghostColor = () => (ghost.mine ? '#9fe8ff' : ghost.world ? '#ffffff' : '#ffd666');
  function drawGhost(g, now) {
    ctx.save();
    ctx.globalAlpha = 0.22 + 0.06 * Math.sin(now * 4);
    ctx.fillStyle = ghostColor();
    ctx.beginPath();
    ctx.ellipse(g.x, g.y, 20, 13, g.a, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    A.drawCar(ctx, ghost.skin ? skinById(ghost.skin) : mySkin(), g.x, g.y, g.a, { alpha: ghost.friend || ghost.mine ? 0.5 : 0.36 });
  }

  // Name pill over the ghost, with the live gap when you're close enough to see it.
  function ghostTag(g) {
    const gap = mode === 'trial' ? ghostGap() : null;
    const name = `${ghost.friend ? '★ ' : ghost.world ? '#1 ' : ''}${ghost.name}`;
    const text = gap !== null ? `${name}  ${gap <= 0 ? '−' : '+'}${Math.abs(gap).toFixed(2)}` : `${name} · ${ghost.time.toFixed(1)}s`;
    ctx.font = '800 10px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 14;
    ctx.fillStyle = 'rgba(10,12,18,0.62)';
    ctx.beginPath();
    ctx.roundRect(g.x - w / 2, g.y - 31, w, 15, 7.5);
    ctx.fill();
    ctx.fillStyle = gap === null ? ghostColor() : gap <= 0 ? '#3ddc84' : '#ff6b6b';
    ctx.fillText(text, g.x, g.y - 20);
  }

  // Boost pads shimmer: a cheap additive pulse over the pads painted into the scene.
  function drawPadGlow(now) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const pc of pieces) {
      if (pc.k !== 'boost') continue;
      const k = 0.5 + 0.5 * Math.sin(now * 7 + pc.i);
      ctx.globalAlpha = 0.12 + k * 0.18;
      ctx.fillStyle = '#ffb347';
      ctx.save();
      ctx.translate(pc.x, pc.y);
      ctx.rotate(pc.a);
      ctx.beginPath();
      ctx.roundRect(-20 + k * 4, -16, 40, 32, 8);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function tag(text, x, y, color) {
    const w = ctx.measureText(text).width + 10;
    ctx.fillStyle = 'rgba(10,12,18,0.7)';
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 9, w, 13, 4);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillRect(x - w / 2, y - 9, 2.5, 13);
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x + 1, y + 1);
  }

  const mini = $('minimap'), miniCtx = mini.getContext('2d');
  function drawMinimap() {
    const show = state !== 'menu' && following();
    mini.hidden = !show;
    if (!show) return;
    const r = window.devicePixelRatio > 1 ? 2 : 1;
    if (mini.width !== mini.clientWidth * r) {
      mini.width = mini.clientWidth * r;
      mini.height = mini.clientHeight * r;
    }
    miniCtx.setTransform(1, 0, 0, 1, 0, 0);
    miniCtx.clearRect(0, 0, mini.width, mini.height);
    miniCtx.drawImage(miniLayer, 0, 0, mini.width, mini.height);
    const s = Math.min((mini.width - 14 * mini.width / miniLayer.width * 2) / W, (mini.height - 14 * mini.height / miniLayer.height * 2) / H);
    const ox = (mini.width - W * s) / 2, oy = (mini.height - H * s) / 2;
    for (const car of [...cars].reverse()) {
      miniCtx.fillStyle = car === player ? '#ffc53d' : car.skin.paint;
      miniCtx.strokeStyle = '#000';
      miniCtx.lineWidth = r;
      miniCtx.beginPath();
      miniCtx.arc(ox + car.x * s, oy + car.y * s, (car === player ? 4.5 : 3.2) * r, 0, Math.PI * 2);
      miniCtx.fill();
      miniCtx.stroke();
    }
  }

  // ---------- HUD ----------

  const hudCache = {};
  const setText = (id, text) => {
    if (hudCache[id] === text) return;
    hudCache[id] = text;
    $(id).textContent = text;
  };
  let towerT = 0;
  const lapLabel = document.querySelector('.hud-lap small');
  const gapEl = $('gap');

  function updateHud() {
    const pos = position(player);
    const solo = mode === 'trial' || mode === 'chase' || mode === 'rush' || mode === 'drift';
    setText('pos', solo ? '–' : ordinal(pos));
    setText('pos-of', solo ? '' : `/${cars.length}`);
    setText('lap', mode === 'chase' ? String(chaseCount) : mode === 'rush' ? String(rushGot) : `${Math.min(laps, Math.max(1, player.lap + 1))}/${laps}`);
    if (lapLabel) lapLabel.textContent = mode === 'chase' ? 'CP' : mode === 'rush' ? 'Coins' : 'Lap';
    setText('time', raceTime.toFixed(2));
    const rec = Arcade.load(lapKey(track.id), null);
    setText('best', `Best ${isFinite(bestLap) ? bestLap.toFixed(2) : '–'}${rec ? ` · Rec ${rec.toFixed(2)}` : ''}`);
    const kmh = Math.round(Math.abs(player.v) * 0.8);
    setText('speed', String(kmh));
    $('speedo').style.setProperty('--v', (Math.abs(player.v) / TOP_SPEED).toFixed(3));
    const gg = mode === 'trial' ? ghostGap() : null;
    if (gg !== null) {
      setText('gap', `${gg <= 0 ? '▲ ' : '▼ '}${gg <= 0 ? '−' : '+'}${Math.abs(gg).toFixed(2)}s  ${ghost.name}`);
      gapEl.classList.toggle('ahead', gg <= 0);
      gapEl.classList.toggle('behind', gg > 0);
    } else {
      setText('gap', gapText());
      gapEl.classList.remove('ahead', 'behind');
    }
    const boostEl = $('boost');
    if (boostEl) {
      boostEl.style.display = mode === 'trial' || mode === 'drift' ? 'none' : '';
      $('boost-fill').style.width = `${Math.round(boost * 100)}%`;
      boostEl.classList.toggle('on', boosting);
      boostEl.classList.toggle('full', boost > 0.995);
      boostEl.firstElementChild.textContent = boosting ? 'BOOSTING' : drafting ? 'SLIPSTREAM' : boost > 0.995 ? 'BOOST READY' : 'BOOST';
    }
    towerT -= 1 / 60;
    if (towerT <= 0) {
      towerT = 0.25;
      const order = [...cars].sort((a, b) => position(a) - position(b));
      $('tower').innerHTML = solo ? '' : order.map((c, i) => `<li class="${c === player ? 'me' : ''}"><span class="n">${i + 1}</span><i style="background:${c.skin.paint}"></i>${esc(c.name)}${c.eliminated ? '<span class="done">✕</span>' : c.finished !== null ? '<span class="done">✓</span>' : ''}</li>`).join('');
    }
  }

  function updateLights() {
    const el = $('lights');
    const showing = countdown > 0 && countdown <= 3.5 || (countdown <= 0 && raceTime < 0.7 && mode !== 'demo');
    el.hidden = !showing;
    if (!showing) return;
    const lit = countdown > 0 ? clamp(4 - Math.ceil(countdown), 0, 3) : 3;
    el.classList.toggle('go', countdown <= 0);
    [...el.children].forEach((b, i) => b.classList.toggle('red', countdown > 0 && i < lit));
  }

  function banner(text, sub = '') {
    const el = $('banner');
    el.innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  // Logs the first time a car reached each step up to `dist` (updates can skip a few).
  function reached(times, dist, t) {
    for (let d = dist; d > dist - 40 && !times.has(d); d--) times.set(d, t);
  }

  // Online: how far apart you are in seconds, from when the leader passed the trailer's spot.
  function gapText() {
    if (mode === 'knockout' && state === 'playing') return `${aliveCars().length} cars left · knockout in ${Math.ceil(koTimer)}s`;
    if (mode === 'chase' && state === 'playing') return `${chaseLeft.toFixed(1)}s left · checkpoint ${chaseCount + 1}`;
    if (mode === 'rush' && state === 'playing') return `${rushLeft.toFixed(1)}s left${rushChain > 1 ? ` · chain ×${rushChain}` : ''}`;
    if (mode === 'drift' && state === 'playing') return `${Math.round(drift.total).toLocaleString()} drift pts${drift.pending > 1 ? ` · +${Math.round(drift.pending)} ×${drift.mult.toFixed(1)}` : ''}`;
    if (mode === 'comeback' && state === 'playing') return `${comebackGained} place${comebackGained === 1 ? '' : 's'} gained`;
    const rival = net && cars.find(c => c.remote);
    if (!rival || countdown > 0 || player.finished !== null || rival.finished !== null) return '';
    const [lead, trail, times] = player.dist >= rival.dist ? [player, rival, net.mine] : [rival, player, net.theirs];
    const passed = times.get(trail.dist);
    if (passed === undefined || lead.dist === trail.dist) return '';
    return `${lead === player ? 'Ahead' : 'Behind'} ${(raceTime - passed).toFixed(1)}s`;
  }

  // ---------- Starting, pausing and finishing races ----------

  function setView(v) {
    body.classList.toggle('in-menu', v === 'menu');
    body.classList.toggle('in-race', v === 'race');
    body.classList.toggle('in-edit', v === 'edit');
    $('hud').hidden = v !== 'race';
    $('pad').hidden = v !== 'race';
    $('help').hidden = v !== 'race';
    $('editor').hidden = v !== 'edit';
    if (v !== 'menu') screens.innerHTML = '';
  }

  function startDemo() {
    const options = D.ALL_TRACKS.filter(t => t !== track);
    level = D.LEVELS[2];
    setupRace(Arcade.pick(options), { mode: 'demo', laps: 99, level });
    demoT = 40;
  }

  function startRace(s) {
    setup = s;
    raceOnline = false;
    for (const k in keys) keys[k] = false;
    touchGas = lastTouch;
    setupRace(s.track, s);
    if (AUTOPILOT) player.ai = true;
    state = 'playing';
    ui.hide();
    setView('race');
    S.stopMusic();
    S.startCar();
    updateHud();
  }

  function restart() {
    if (setup && !online()) startRace(setup);
  }

  function pause() {
    if (state !== 'playing' || online() || finishT !== null) return;
    state = 'paused';
    S.stopCar();
    ui.show({
      title: 'Paused',
      html: `<p>${esc(track.name)} · lap ${Math.min(laps, player.lap + 1)}/${laps}</p>
        <div class="menu"><div class="row"><button class="btn secondary" type="button" data-restart>Restart</button><button class="btn secondary" type="button" data-quit>${track.test ? 'Back to editor' : 'Quit'}</button></div></div>
        <div class="settings" style="justify-content:center">${camChips()}</div>`,
      button: 'Resume',
      onAction: resume,
      onRender: panel => {
        panel.querySelector('[data-restart]').addEventListener('click', restart);
        panel.querySelector('[data-quit]').addEventListener('click', () => toMenu());
        wireCamChips(panel);
      },
    });
  }

  function resume() {
    state = 'playing';
    ui.hide();
    S.startCar();
  }

  // Leaves whatever is going on and goes back to the menus, with the demo race behind them.
  function toMenu(view = returnView, error = '') {
    if (setup?.track?.test && testEdit && !net) return backToEditor();
    if (net) {
      net.conn.send('quit');
      net.conn.close();
      net = null;
    }
    raceOnline = false;
    S.stopCar();
    state = 'menu';
    ui.hide();
    startDemo();
    go(view);
    if (error) Arcade.toast('Pocket Racer', error);
  }

  // Coins, stars and records shared by every finished race. Returns notes for the results panel.
  function settleRecords(time) {
    const notes = [];
    if (track.test) return { notes, coins: 0, newLap: false };
    // Your own tracks keep a best lap on this device (no coins, nothing posted online).
    if (track.custom) {
      const prev = Arcade.load(lapKey(track.id), null);
      const newLap = recordsValid() && isFinite(bestLap) && (!prev || bestLap < prev);
      if (newLap) {
        Arcade.save(lapKey(track.id), bestLap);
        notes.push(`New best lap: ${fmt(bestLap)}`);
      }
      return { notes, coins: 0, newLap, valid: recordsValid() };
    }
    let bonus = 0;
    const lapRec = Arcade.load(lapKey(track.id), null);
    const valid = recordsValid();
    const newLap = valid && isFinite(bestLap) && (!lapRec || bestLap < lapRec);
    if (newLap) {
      Arcade.save(lapKey(track.id), bestLap);
      notes.push(`New lap record: ${fmt(bestLap)}`);
      bonus += 15;
      if (posting()) {
        const me = Arcade.profile();
        Online.put(`scores/${lapBoard(track.id)}/${me.id}`, { name: me.name, score: toScore(bestLap), t: Online.TIMESTAMP }).catch(() => {});
      }
    }
    if (time != null && valid) {
      const key = timeKey(track.id, laps);
      const prev = Arcade.load(key, null);
      if (!prev || time < prev) {
        Arcade.save(key, time);
        if (prev) notes.push(`Best ${laps}-lap time: ${fmt(time)}`);
      }
      saveGhost(time);
    }
    if (!valid) notes.push('No records: boost or overtakes used');
    return { notes, coins: bonus, newLap, valid };
  }

  const unlockedIds = () => D.SKINS.filter(skinUnlocked).map(s => s.id);

  function finishRace() {
    state = 'over';
    const place = position(player);
    const time = player.finished;
    const title = mode === 'knockout'
      ? (place === 1 ? 'Last car standing!' : 'Knocked out')
      : mode === 'comeback'
        ? (place === 1 ? 'From last to first!' : `Last to ${ordinal(place)}`)
        : place === 1 ? '1st place!' : `${ordinal(place)} place`;
    const before = unlockedIds();
    const rec = settleRecords(time);

    // Career stars: 1 for a podium, 2 for a win, 3 for a win inside the target time.
    let stars = 0, par = 0;
    if (event) {
      par = parTime(event);
      stars = place === 1 ? (time <= par ? 3 : 2) : place <= 3 ? 1 : 0;
      const map = starsMap();
      if (stars > (map[event.id] || 0)) {
        const was = totalStars();
        map[event.id] = stars;
        Arcade.save('racer:stars', map);
        if (posting() && totalStars() > was) {
          const me = Arcade.profile();
          Online.put(`scores/pocket-racer-stars/${me.id}`, { name: me.name, score: totalStars(), t: Online.TIMESTAMP }).catch(() => {});
        }
      }
    }
    // The margin at the line, and a running head-to-head record against each rival.
    const order2 = [...cars].sort((a, b) => position(a) - position(b));
    const ahead = order2[1];
    const margin = ahead && ahead.finished !== null ? ahead.finished - time : null;
    const rivalry = recordRivalry();
    const topRival = Object.entries(rivalry).sort((a, b) => (b[1].w + b[1].l) - (a[1].w + a[1].l))[0];
    // Every overtake on track pays a little pocket money, so aggressive racing is rewarded.
    const overtakeCoins = track.custom ? 0 : Math.min(40, overtakes * 4);
    if (place === 1 && margin !== null && Math.abs(margin) < 0.15) Arcade.flag('pocket-racer-photo');
    const mult = event ? event.cup.reward : level.points;
    const earned = track.custom ? 0 : Math.round((D.PLACE_COINS[place - 1] || 5) * mult) + rec.coins + overtakeCoins;
    addCoins(earned);
    const fresh = unlockedIds().filter(id => !before.includes(id)).map(id => D.SKINS.find(s => s.id === id));
    if (fresh.length) setTimeout(() => S.sfx.unlock(), 900);
    else if (earned) setTimeout(() => S.sfx.coin(), 700);

    const order = [...cars].sort((a, b) => position(a) - position(b));
    const table = `<ol class="results">${order.map((c, i) => `<li class="${c === player ? 'me' : ''}"><span class="n">${i + 1}</span><i style="background:${c.skin.paint}"></i><span>${esc(c.name)}</span><span class="t">${c.finished !== null ? fmt(c.finished) : 'racing'}</span></li>`).join('')}</ol>`;
    const starHtml = event ? `<div class="big-stars">${[0, 1, 2].map(i => `<span class="${i < stars ? 'on' : ''}">★</span>`).join('')}</div><p class="muted-note">Target ${fmt(par)} · ${stars ? 'best ' + starsOf(event.id) + '★' : 'finish on the podium to unlock the next race'}</p>` : '';
    const extras = `${starHtml}${table}
      ${earned ? `<div class="reward"><span><span class="coin">●</span> +${earned}</span></div>` : ''}
      ${overtakes ? `<p class="muted-note">Overtakes: ${overtakes}${overtakeCoins ? ` · +${overtakeCoins} bonus coins` : ''}</p>` : ''}
      ${margin !== null && Math.abs(margin) < 2 ? `<p class="new-best">${place === 1 ? 'Won by' : 'Beaten by'} ${Math.abs(margin).toFixed(2)}s</p>` : ''}
      ${topRival ? `<p class="muted-note">Rivalry · ${esc(topRival[0])} ${topRival[1].w}–${topRival[1].l}</p>` : ''}
      ${rec.notes.map(n => `<p class="new-best">${esc(n)}</p>`).join('')}
      ${fresh.map(s => `<p class="unlock-note">New car unlocked: ${esc(s.name)}</p>`).join('')}`;
    const summary = `${esc(track.name)} · ${fmt(time)} · best lap ${fmt(bestLap)}`;

    const next = event && D.EVENTS[D.EVENTS.indexOf(event) + 1];
    const nextOpen = next && eventOpen(next);
    const actionLabel = event ? (nextOpen && next.cup === event.cup ? 'Next race' : 'Career') : mode === 'knockout' ? 'Knockout again' : mode === 'comeback' ? 'Comeback again' : 'Race again';
    const action = () => {
      if (event && nextOpen && next.cup === event.cup) startEvent(next);
      else if (event) toMenu('career');
      else restart();
    };

    // Anyone can build an easy track, so custom races don't score or count toward achievements.
    if (track.custom) {
      Arcade.countPlay();
      ui.show({
        title,
        html: `<p class="big">${fmt(time)}</p>${table}<p class="muted-note">Races on your own tracks don't earn coins. Best laps stay on this device.</p>`,
        button: 'Race again', onAction: restart, delay: 600,
        onRender: panel => addExtraActions(panel, false),
      });
      return;
    }

    const arcadePar = (trackLen * laps) / PAR_SPEED;
    const score = AUTOPILOT ? 0 : Math.round((PLACE_POINTS[place - 1] || 0) * level.points * laps / 3) + Math.round(Math.max(0, arcadePar / time - 1) * 4000) + (mode === 'knockout' ? 600 : 0) + (mode === 'comeback' ? (COMEBACK_CARS - place) * 120 : 0);
    if (mode === 'comeback' && place === 1) Arcade.flag('pocket-racer-comeback');
    if (place === 1) Arcade.flag('pocket-racer-win');
    if (place === 1 && mode === 'knockout') Arcade.flag('pocket-racer-knockout');
    Arcade.finish(ui, {
      score, title,
      lines: [summary, `<span class="muted-note">Arcade score · ${level.name} rivals · press R to retry</span>`],
      html: extras,
      button: actionLabel,
      onAction: action,
    });
    addExtraActions($('overlay').querySelector('.panel'), true);
  }

  // Keeps a win/loss tally against each named rival, so the next race has something on the line.
  function recordRivalry() {
    if (mode === 'demo' || mode === 'trial' || online()) return {};
    const rec = Arcade.load('racer:rivals', {});
    const mine = position(player);
    for (const c of cars) {
      if (c === player || c.remote || !c.name) continue;
      const r = rec[c.name] || { w: 0, l: 0 };
      if (position(c) > mine) r.w++; else r.l++;
      rec[c.name] = r;
    }
    Arcade.save('racer:rivals', rec);
    return rec;
  }

  function addExtraActions(panel, retry) {
    if (!panel) return;
    panel.insertAdjacentHTML('beforeend', `<div class="extra-actions">${retry ? '<button class="btn secondary" type="button" data-retry>Retry</button>' : ''}<button class="btn secondary" type="button" data-menu>Menu</button></div>`);
    panel.querySelector('[data-retry]')?.addEventListener('click', restart);
    panel.querySelector('[data-menu]').addEventListener('click', () => toMenu());
  }

  // ---------- Special modes and tournaments ----------

  function knockoutDrop() {
    const alive = aliveCars();
    if (alive.length <= 1) return;
    const last = alive.reduce((a, b) => (b.dist < a.dist ? b : a));
    if (last === player) {
      koOut = true;
      finishT = 1.4;
      banner('KNOCKED OUT', '', 1.4);
      S.sfx.lose();
      return;
    }
    last.eliminated = true;
    last.ai = false;
    last.v = 0;
    last.steer = 0;
    koTimer = KO_INTERVAL;
    Arcade.tone({ freq: 360, to: 120, dur: 0.35, type: 'sawtooth', vol: 0.05 });
    if (alive.length - 1 <= 1) {
      koOut = false;
      finishT = 1.4;
      banner('LAST CAR STANDING!', '', 1.4);
      S.sfx.win();
      confetti(70);
    } else {
      banner(`${last.name} OUT`, `${alive.length - 1} cars left`, 1.6);
    }
  }

  function finishKnockout() {
    state = 'over';
    S.stopCar();
    const left = aliveCars().length;
    const won = !koOut;
    const coins = track.custom ? 0 : Math.round((won ? 180 : 60) * level.points);
    addCoins(coins);
    settleRecords(null);
    Arcade.countPlay();
    if (won) {
      Arcade.flag('pocket-racer-knockout');
      Arcade.flag('pocket-racer-win');
    }
    Arcade.finish(ui, {
      score: Math.round((KO_CARS - left) * 250 + (won ? 900 : 0)),
      title: won ? 'Last car standing!' : 'Knocked out',
      lines: [`${KO_CARS - left} rivals eliminated · ${left} car${left === 1 ? '' : 's'} still running`],
      html: `${coins ? `<div class="reward"><span><span class="coin">●</span> +${coins}</span></div>` : ''}<p class="muted-note">Eliminations every ${KO_INTERVAL}s. Never be last when the bell rings.</p>`,
      button: 'Knockout again',
      onAction: restart,
    });
  }

  function finishChase() {
    if (state !== 'playing') return;
    state = 'over';
    S.stopCar();
    const best = Math.max(Arcade.load('racer:chase', 0), chaseCount);
    Arcade.save('racer:chase', best);
    const coins = track.custom ? 0 : 20 + chaseCount * 2;
    addCoins(coins);
    Arcade.countPlay();
    Arcade.finish(ui, {
      score: chaseCount * 100,
      title: 'Chase over',
      lines: [`${chaseCount} checkpoint${chaseCount === 1 ? '' : 's'} · best ${best}`],
      html: `<div class="reward"><span><span class="coin">●</span> +${coins}</span></div><p class="muted-note">Each checkpoint buys a little more time, but the bonus shrinks as the run goes on.</p>`,
      button: 'Chase again',
      onAction: restart,
    });
  }

  // ---------- Coin Rush: grab as many coins as you can in a minute ----------

  function spawnRushCoin() {
    for (let tries = 0; tries < 30; tries++) {
      const i = Math.floor(Math.random() * N);
      const p = path[i];
      if (player && Math.hypot(p.x - player.x, p.y - player.y) < 140) continue;
      if (rushCoins.some(c => Math.hypot(c.x - p.x, c.y - p.y) < 60)) continue;
      const off = Arcade.rand(-1, 1) * (TRACK_W / 2 - 10);
      const gold = Math.random() < 0.12;
      rushCoins.push({ x: p.x + Math.cos(p.a + Math.PI / 2) * off, y: p.y + Math.sin(p.a + Math.PI / 2) * off, gold, t: 0, born: 0 });
      return;
    }
  }

  function updateRush(dt) {
    rushChainT -= dt;
    if (rushChainT <= 0) rushChain = 0;
    for (const c of rushCoins) { c.t += dt; c.born = Math.min(1, c.born + dt * 3); }
    for (let i = rushCoins.length - 1; i >= 0; i--) {
      const c = rushCoins[i];
      if (Math.hypot(c.x - player.x, c.y - player.y) > 24) continue;
      rushCoins.splice(i, 1);
      rushChain = rushChainT > 0 ? rushChain + 1 : 1;
      rushChainT = 3;
      const worth = (c.gold ? 5 : 1) * (rushChain >= 5 ? 2 : 1);
      rushGot += worth;
      if (c.gold) rushLeft += 2;
      for (let k = 0; k < 10; k++) {
        const a = Arcade.rand(0, Math.PI * 2), sp = Arcade.rand(40, 140);
        particles.push({ x: c.x, y: c.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 0.6, size: 2.5, color: c.gold ? '#fff2b3' : '#ffc53d', kind: 'confetti', spin: 8, r: 0 });
      }
      S.sfx.coin();
      if (c.gold) banner('GOLD COIN', '+5 · +2s');
      else if (rushChain === 5) banner('COIN CHAIN', 'double coins');
      if (rushGot >= 40) Arcade.flag('pocket-racer-rush');
      spawnRushCoin();
    }
    while (rushCoins.length < RUSH_COINS) spawnRushCoin();
  }

  function drawRushCoins() {
    const now = performance.now() / 1000;
    for (const c of rushCoins) {
      const spin = Math.abs(Math.cos(now * 3 + c.x));
      const r = (c.gold ? 11 : 8) * (0.4 + 0.6 * c.born);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(2, 3, r, r * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.scale(Math.max(0.15, spin), 1);
      ctx.fillStyle = c.gold ? '#fff2b3' : '#ffc53d';
      ctx.strokeStyle = c.gold ? '#ffb000' : '#b07a10';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  function finishRush() {
    if (state !== 'playing') return;
    state = 'over';
    S.stopCar();
    const best = Math.max(Arcade.load('racer:rush', 0), rushGot);
    Arcade.save('racer:rush', best);
    const coins = track.custom ? 0 : Math.round(rushGot * 1.5);
    addCoins(coins);
    Arcade.countPlay();
    Arcade.finish(ui, {
      score: AUTOPILOT ? 0 : rushGot * 40,
      title: 'Time!',
      lines: [`${rushGot} coin${rushGot === 1 ? '' : 's'} grabbed · best ${best}`],
      html: `${coins ? `<div class="reward"><span><span class="coin">●</span> +${coins}</span></div>` : ''}<p class="muted-note">Grab five in a row to double them. Gold coins are worth five and add two seconds.</p>`,
      button: 'Rush again',
      onAction: restart,
    });
  }

  // ---------- Drift King: hold slides through corners for points ----------

  function updateDrift(dt) {
    drift.wipe = Math.max(0, drift.wipe - dt);
    if (player.offTrack && drift.pending > 0) {
      drift.pending = 0;
      drift.mult = 1;
      drift.t = 0;
      drift.wipe = 1;
      banner('WIPED OUT', 'combo lost');
      S.sfx.lose();
      return;
    }
    const sliding = player.slide > 0.35 && player.v > 120 && !player.offTrack;
    if (sliding) {
      drift.t += dt;
      drift.mult = Math.min(5, 1 + Math.floor(drift.t / 1.2) * 0.5);
      drift.pending += player.slide * player.v * dt * 0.6;
      drift.grace = 0.45;
    } else if (drift.pending > 0) {
      drift.grace -= dt;
      if (drift.grace <= 0) bankDrift();
    }
  }

  function bankDrift() {
    if (drift.pending < 1) { drift.pending = 0; drift.t = 0; drift.mult = 1; return; }
    const pts = drift.pending * drift.mult;
    drift.total += pts;
    drift.best = Math.max(drift.best, pts);
    if (pts >= 400) banner(pts >= 1500 ? 'MEGA DRIFT' : 'DRIFT', `+${Math.round(pts).toLocaleString()}`);
    if (pts >= 400) Arcade.tone({ freq: 520, to: 1040, dur: 0.16, type: 'triangle', vol: 0.05 });
    if (pts >= 2000) Arcade.flag('pocket-racer-drift');
    drift.pending = 0;
    drift.t = 0;
    drift.mult = 1;
  }

  function drawDriftMeter() {
    if (drift.pending < 1 && drift.wipe <= 0) return;
    const text = drift.wipe > 0 ? 'WIPED' : `+${Math.round(drift.pending)} ×${drift.mult.toFixed(1)}`;
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    tag(text, player.x, player.y - 24, drift.wipe > 0 ? '#ff5d5d' : drift.mult >= 3 ? '#ff8a1f' : '#ffc53d');
  }

  function finishDrift() {
    state = 'over';
    const total = Math.round(drift.total);
    const best = Math.max(Arcade.load('racer:drift', 0), total);
    Arcade.save('racer:drift', best);
    const coins = track.custom ? 0 : Math.min(200, 20 + Math.round(total / 100));
    addCoins(coins);
    Arcade.countPlay();
    Arcade.finish(ui, {
      score: AUTOPILOT ? 0 : Math.round(total / 4),
      title: 'Drift King',
      lines: [`${total.toLocaleString()} drift points · best combo ${Math.round(drift.best).toLocaleString()}`, `Personal best ${best.toLocaleString()}`],
      html: `${coins ? `<div class="reward"><span><span class="coin">●</span> +${coins}</span></div>` : ''}<p class="muted-note">Hold a slide to grow the multiplier up to ×5. Leave the track mid-drift and the combo is gone.</p>`,
      button: 'Drift again',
      onAction: restart,
    });
  }

  function startTournament(races) {
    const tracks = shuffle(D.ALL_TRACKS).slice(0, races);
    const skins = shuffle(D.SKINS.filter(s => s.id !== mySkin().id));
    const names = shuffle(D.RIVALS).slice(0, 3);
    tourney = {
      races, index: 0, tracks, level: menuLevel, points: 0, wins: 0,
      field: names.map((name, i) => ({ name, skin: skins[i], pace: RIVAL_PACE[i], points: 0, wins: 0 })),
    };
    startTournamentRace();
  }

  function startTournamentRace() {
    const t = tourney.tracks[tourney.index];
    startRace({ mode: 'tournament', track: t, laps: 3, level: tourney.level, field: tourney.field });
  }

  function tourneyRows() {
    const rows = [
      { name: 'You', points: tourney.points, wins: tourney.wins, color: mySkin().paint },
      ...tourney.field.map(f => ({ name: f.name, points: f.points, wins: f.wins, color: f.skin.paint })),
    ];
    return rows.sort((a, b) => b.points - a.points || b.wins - a.wins);
  }

  function tourneyTable() {
    return `<ol class="results">${tourneyRows().map((r, i) => `<li class="${r.name === 'You' ? 'me' : ''}"><span class="n">${i + 1}</span><i style="background:${r.color}"></i><span>${esc(r.name)}</span><span class="t">${r.points} pts</span></li>`).join('')}</ol>`;
  }

  function finishTournamentRace() {
    state = 'over';
    const time = player.finished;
    const place = position(player);
    tourney.points += PARA_POINTS[place - 1] || 0;
    if (place === 1) tourney.wins++;
    for (const f of tourney.field) {
      const c = cars.find(c => c !== player && c.name === f.name);
      if (!c) continue;
      const p = position(c);
      f.points += PARA_POINTS[p - 1] || 0;
      if (p === 1) f.wins++;
    }
    settleRecords(time);
    const coins = track.custom ? 0 : Math.round(D.PLACE_COINS[place - 1] * level.points);
    addCoins(coins);
    if (coins) setTimeout(() => S.sfx.coin(), 600);
    tourney.index++;
    if (tourney.index >= tourney.races) return finishTournament();
    ui.show({
      title: `Race ${tourney.index}/${tourney.races} complete`,
      html: `<p class="big">${ordinal(place)}</p><p>${esc(track.name)} · ${fmt(time)}</p>${tourneyTable()}
        <p class="muted-note">Next up: ${esc(tourney.tracks[tourney.index].name)}</p>
        <div class="menu"><button class="btn secondary" type="button" data-quit>Quit tournament</button></div>`,
      button: 'Next race',
      onAction: startTournamentRace,
      onRender: panel => panel.querySelector('[data-quit]').addEventListener('click', () => { tourney = null; toMenu('mode-tourney'); }),
    });
  }

  function finishTournament() {
    const rows = tourneyRows();
    const champion = rows[0].name === 'You';
    const place = rows.findIndex(r => r.name === 'You') + 1;
    const coins = champion ? 150 : 50;
    addCoins(coins);
    Arcade.countPlay();
    Arcade.flag('pocket-racer-tournament');
    if (champion) Arcade.flag('pocket-racer-tournament-win');
    if (champion && tourney.wins === tourney.races) Arcade.flag('pocket-racer-sweep');
    Arcade.finish(ui, {
      score: tourney.points * 100,
      title: champion ? 'Tournament champion!' : `${ordinal(place)} in the tournament`,
      lines: [`${tourney.points} points · ${tourney.wins} race win${tourney.wins === 1 ? '' : 's'} in ${tourney.races}`],
      html: `${tourneyTable()}<div class="reward"><span><span class="coin">●</span> +${coins}</span></div>`,
      button: 'New tournament',
      onAction: () => { tourney = null; toMenu('mode-tourney'); },
    });
  }

  // Time trial: just you and the ghost. Your best lap goes on the track's world leaderboard.
  function finishTrial() {
    state = 'over';
    const time = player.finished;
    if (track.test) return finishTestDrive(time);
    const rec = settleRecords(time);
    const earned = track.custom ? 0 : 15 + rec.coins;
    addCoins(earned);
    if (earned) setTimeout(() => S.sfx.coin(), 600);
    Arcade.countPlay();
    const board = !track.custom && posting();
    // Racing someone's ghost: did we beat it? Lap ghosts compare best laps; race ghosts, race times.
    let vsFriend = '', beat = false;
    if (ghost && (ghost.friend || ghost.lap)) {
      const mineT = ghost.lap ? bestLap : time;
      const gap = Math.abs(ghost.time - mineT).toFixed(2);
      const what = ghost.lap ? 'best lap' : 'ghost';
      beat = mineT < ghost.time;
      if (ghost.mine) vsFriend = beat ? `<p><b style="color:#3ddc84">New best lap, ${gap}s quicker!</b></p>` : '';
      else if (beat) {
        vsFriend = `<p><b style="color:#3ddc84">You beat ${esc(ghost.name)}'s ${what} by ${gap}s!</b></p>`;
        Arcade.flag('pocket-racer-ghostbuster');
      } else vsFriend = `<p>${esc(ghost.name)}'s ${what} was ${gap}s faster.</p>`;
    }
    const hasLap = !!Arcade.load(lapGhostKey(track.id), null);
    const shareNote = beat && ghost?.friend && hasLap ? '<p class="muted-note">Send your lap back so they have something to chase.</p>' : '';
    ui.show({
      title: beat && ghost?.friend ? 'Ghost beaten!' : rec.newLap ? 'New lap record!' : 'Time trial',
      html: `<p class="big">${fmt(bestLap)}</p><p>Best lap · ${esc(track.name)}</p><p>Race ${fmt(time)} · record ${fmt(Arcade.load(lapKey(track.id), null))}</p>${vsFriend}
        ${earned ? `<div class="reward"><span><span class="coin">●</span> +${earned}</span></div>` : ''}
        ${track.custom ? '<p class="muted-note">Your own tracks keep records on this device only.</p>' : ''}
        ${board ? '<div class="board" data-board><p class="board-note">Loading the track leaderboard…</p></div>' : ''}
        ${shareNote}${hasLap ? '<div class="menu" style="margin-top:6px"><button class="btn secondary" type="button" data-share-lap>📤 Share my best lap as a code</button></div>' : ''}`,
      button: 'Go again',
      onAction: restart,
      delay: 600,
      onRender: panel => {
        panel.querySelector('[data-share-lap]')?.addEventListener('click', () => shareLapGhost(track));
        addExtraActions(panel, false);
      },
    });
    if (board) {
      const id = track.id;
      // Give our own new record a moment to land before reading the board back.
      setTimeout(() => lapTop(id, 5).then(list => {
        const slot = document.querySelector('[data-board]');
        if (slot) slot.innerHTML = renderTimes(list, 'Fastest laps worldwide');
      }).catch(() => {
        const slot = document.querySelector('[data-board]');
        if (slot) slot.innerHTML = '<p class="board-note">Couldn\'t reach the leaderboard.</p>';
      }), rec.newLap ? 700 : 0);
    }
  }

  // A test drive from the builder: nothing is saved; straight back to editing.
  function finishTestDrive(time) {
    S.stopCar();
    ui.show({
      title: 'Test drive',
      html: `<p class="big">${fmt(bestLap)}</p><p>Best lap · ${fmt(time)} for ${laps} laps</p><p class="muted-note">Happy with it? Save it, then share the code with friends.</p>
        <div class="menu"><button class="btn secondary" type="button" data-again>Drive again</button></div>`,
      button: 'Back to editor',
      onAction: backToEditor,
      delay: 400,
      onRender: panel => panel.querySelector('[data-again]').addEventListener('click', restart),
    });
  }

  const lapTop = (id, n = 10) => Online.top(lapBoard(id), n).then(list => list.map(r => ({ ...r, time: fromScore(r.score) })));

  function renderTimes(list, title) {
    const me = Arcade.profile().id;
    if (!list.length) return `<p class="board-title">${title}</p><p class="board-note">No times yet. Set the first!</p>`;
    return `<p class="board-title">${title}</p><ol class="board-list">${list.map((r, i) => `<li class="${r.id === me ? 'me' : ''}"><span class="rank">${i + 1}</span><span class="name">${esc(typeof Friends === 'undefined' ? r.name : Friends.display(r.id, r.name))}</span><b>${r.time != null ? fmt(r.time) : Number(r.score).toLocaleString()}</b></li>`).join('')}</ol>`;
  }

  // ---------- Online races ----------

  // Each player drives their own car and streams where it is; the other car is drawn from that.
  // Updates arrive a beat late, so aim at where they'll be by now (along their heading at their
  // speed) rather than where they were, or the other car always trails a little behind.
  function followRemote(car, dt) {
    const t = net?.target;
    if (!t) return;
    const ahead = t.f == null ? Math.min(0.25, (performance.now() - net.targetAt) / 1000 + net.lag) * (t.v || 0) : 0;
    const k = Math.min(1, dt * 12);
    const px = car.x, py = car.y;
    car.x += (t.x + Math.cos(t.a) * ahead - car.x) * k;
    car.y += (t.y + Math.sin(t.a) * ahead - car.y) * k;
    const turn = angleDiff(t.a, car.a) * k;
    car.a += turn;
    car.v = t.v || 0;
    car.steer = clamp(turn / Math.max(dt, 1e-3) / TURN, -1, 1);
    car.slide = clamp(Math.abs(car.steer) * (car.v - 150) / 130, 0, 1);
    car.offTrack = nearest(car.x, car.y, car.idx).d > TRACK_W / 2 + 4;
    car.idx = nearest(car.x, car.y, car.idx).i;
    car.braking = Math.hypot(car.x - px, car.y - py) / Math.max(dt, 1e-3) < (car.lastSpeed || 0) - 5;
    car.lastSpeed = Math.hypot(car.x - px, car.y - py) / Math.max(dt, 1e-3);
    reached(net.theirs, t.d, raceTime - net.lag);
    car.dist = t.d;
    car.lap = Math.floor(t.d / N);
    if (t.f !== null && t.f !== undefined) car.finished = t.f;
  }

  function finishOnline() {
    state = 'online-over';
    const time = player.finished;
    const rival = cars.find(c => c.remote);
    let won = !rival || rival.finished === null || time <= rival.finished;
    settleRecords(time);
    Arcade.countPlay();
    if (net) {
      Arcade.flag('online-match');
      Relay.result(won ? 'w' : 'l');
      net.wins[won ? 0 : 1]++;
      addCoins(won ? 50 : 20);
    }
    if (won && net) Arcade.flag('pocket-racer-win');
    const them = net ? esc(net.names[1]) : 'Your opponent';
    const tally = () => net ? `Match score: you ${net.wins[0]} – ${net.wins[1]} ${net.names[1]}` : '';
    const r = cars.find(c => c.remote);
    const theirTime = r && r.finished !== null ? `${them} ${fmt(r.finished)}` : net ? `${them} is still racing…` : `${them} left`;
    ui.show({
      title: won ? 'You win the race!' : `${them} wins`,
      html: `<p class="big">${fmt(time)}</p><p>${esc(track.name)} · best lap ${fmt(bestLap)}</p><p data-them>${theirTime}</p>
        ${net ? `<div class="reward"><span><span class="coin">●</span> +${won ? 50 : 20}</span></div>` : ''}
        <p class="muted-note" data-tally>${esc(tally())}</p>
        ${net ? '<div class="menu"><button class="btn secondary" type="button" data-leave>Leave</button></div><p class="muted-note" data-wait>A rematch starts when you both press it.</p>' : ''}`,
      button: net ? 'Rematch' : 'Back to menu',
      delay: 600,
      onAction: () => {
        if (!net) return toMenu('online');
        net.want.me = true;
        net.conn.send('rematch');
        document.querySelector('[data-wait]').textContent = 'Waiting for your opponent…';
        maybeRematch();
      },
      onRender: panel => panel.querySelector('[data-leave]')?.addEventListener('click', () => leaveOnline()),
    });
    // Fill in their time when they cross the line. If they actually got there first (their
    // finish was still on its way when ours landed), the result flips.
    const poll = setInterval(() => {
      const rr = cars.find(c => c.remote);
      const slot = document.querySelector('[data-them]');
      if (state !== 'online-over' || !slot) return clearInterval(poll);
      if (rr && rr.finished !== null) {
        slot.textContent = `${net ? net.names[1] : 'Opponent'} ${fmt(rr.finished)}`;
        if (won && rr.finished < time) {
          won = false;
          if (net) {
            net.wins[0]--;
            net.wins[1]++;
          }
          $('overlay').querySelector('h2').textContent = `${net ? net.names[1] : 'Your opponent'} wins`;
          document.querySelector('[data-tally]').textContent = tally();
        }
        clearInterval(poll);
      }
    }, 250);
  }

  let onlineTrack = D.trackById(Arcade.load('racer:onlineTrack', 'harbor')) || D.TRACKS[0];

  async function goOnline(how, code) {
    let cancelled = false;
    const cancel = () => { cancelled = true; leaveOnline(); };
    ui.show({ title: 'Connecting…', html: Relay.CONNECTING, button: 'Cancel', onAction: cancel, onRender: Relay.ticker });
    const handlers = {
      ready: () => {
        if (cancelled || !net) return;
        net.conn.send('hello', { name: Arcade.profile().name, skin: mySkin().id });
        if (net.host) measureLag();
      },
      event: onNet,
      state: s => {
        if (!net) return;
        net.target = s;
        net.targetAt = performance.now();
      },
      left: opponentGone,
      closed: () => { if (net) opponentGone(); },
    };
    try {
      const res = how === 'quick' ? await Relay.quickMatch('racer', handlers, `Race · ${onlineTrack.name}`)
        : how === 'create' ? await Relay.createRoom('racer', handlers)
        : how === 'public' ? await Relay.joinPublic(code, handlers)
        : await Relay.joinRoom('racer', code, handlers);
      if (cancelled) { res.conn.close(); return; }
      net = { conn: res.conn, host: res.slot === 1, names: [Arcade.profile().name, 'Opponent'], skin: 'cherry', want: { me: false, them: false }, sendT: 0, target: null, targetAt: 0, lag: 0, wins: [0, 0] };
      if (net.host) {
        ui.show({
          title: how === 'create' ? 'Waiting for a friend' : 'Looking for an opponent…',
          html: (how === 'create'
            ? `<p>Share this code. The race starts as soon as they join.</p><p class="code">${res.code}</p>`
            : '<p>You\'ll be matched with the next player who presses Quick race.</p>') + `<p class="muted-note">Track: ${esc(onlineTrack.name)}</p>`,
          button: 'Cancel',
          onAction: cancel,
        });
      } else {
        ui.show({ title: 'Opponent found', html: '<p>Starting…</p>', button: null });
      }
    } catch (e) {
      if (!cancelled) toMenu('online', e.message);
    }
  }

  // Before the first race the host times a round trip. The race message takes about half of it
  // to arrive, so the host's countdown runs that much longer and both lights go green together.
  // An opponent on an older version never answers; after 2s the race just starts.
  function measureLag() {
    const sent = performance.now();
    const go = () => {
      if (!net || net.pong !== go) return;
      net.pong = null;
      startOnline();
    };
    net.pong = go;
    net.pingAt = sent;
    net.conn.send('ping');
    setTimeout(go, 2000);
  }

  // The host picks the track (whatever was chosen on their Online screen) and both grids start together.
  function startOnline() {
    net.want = { me: false, them: false };
    net.conn.send('race', { track: onlineTrack.id, lag: net.lag });
    beginOnline(onlineTrack, net.lag);
  }

  function beginOnline(t, lead = 0) {
    net.target = null;
    net.sentFinish = false;
    raceOnline = true;
    for (const k in keys) keys[k] = false;
    touchGas = lastTouch;
    setup = null;
    setupRace(t, { mode: 'online', laps: 3, level: D.LEVELS[1], vs: net, lead });
    state = 'playing';
    ui.hide();
    setView('race');
    S.stopMusic();
    S.startCar();
    updateHud();
  }

  function onNet(name, data) {
    if (!net) return;
    if (name === 'hello') {
      net.names[1] = String(data?.name || 'Opponent').slice(0, 24);
      if (D.SKINS.some(s => s.id === data?.skin)) net.skin = data.skin;
    } else if (name === 'race' && !net.host) {
      net.lag = clamp(Number(data.lag) || 0, 0, 1);
      beginOnline(D.trackById(data.track) || D.TRACKS[0]);
    } else if (name === 'ping') net.conn.send('pong');
    else if (name === 'pong' && net.pong) {
      net.lag = Math.min(1, (performance.now() - net.pingAt) / 2000);
      net.pong();
    } else if (name === 'rematch') {
      net.want.them = true;
      maybeRematch();
    } else if (name === 'quit') opponentGone();
  }

  function maybeRematch() {
    if (net?.host && net.want.me && net.want.them) startOnline();
  }

  // Mid-race you finish on your own; anywhere else it's back to the menu.
  function opponentGone() {
    if (!net) return;
    const name = net.names[1];
    net.conn.close();
    net = null;
    if (state === 'playing') {
      cars = cars.filter(c => !c.remote);
      Arcade.toast('Race', `${name} left. Finish for the win!`);
    } else if (state === 'online-over') {
      const slot = document.querySelector('[data-them]');
      if (slot) slot.textContent = `${name} left`;
      document.querySelector('[data-wait]')?.remove();
      document.querySelector('[data-leave]')?.remove();
      document.querySelector('[data-main]').textContent = 'Back to menu';
    } else {
      toMenu('online', `${name} left.`);
    }
  }

  function leaveOnline() {
    if (net) {
      net.conn.send('quit');
      net.conn.close();
      net = null;
    }
    toMenu('online');
  }
  window.addEventListener('pagehide', () => net?.conn.send('quit'));

  // ---------- Menus ----------

  let returnView = 'home';
  let spinners = [];
  let quickPick = { trackId: Arcade.load('racer:track', 'harbor'), laps: Arcade.load('racer:laps', 3) };
  let menuLevel = D.LEVELS.find(l => l.id === Arcade.load('racer:level', 'pro')) || D.LEVELS[1];
  let garagePick = null;
  let recordsPick = 'harbor', recordsTab = 'track';

  const head = (title, sub = '', back = 'home') => `<div class="screen-head"><button class="back-btn" type="button" data-go="${back}" aria-label="Back">←</button><div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div></div>`;

  function go(view, arg) {
    if (state !== 'menu') return;
    if (/^mode-/.test(view)) { arg = view.slice(5); view = 'mode'; }
    returnView = ['home', 'career', 'quick', 'trial', 'modes', 'online', 'garage', 'records', 'builder', 'rivals', 'codes'].includes(view) ? view : view === 'mode' && MODE_INFO[arg] ? 'mode-' + arg : 'home';
    setView('menu');
    spinners = [];
    const views = { home, career, quick: () => quick('race'), trial: () => quick('trial'), modes, mode: modeView, online: onlineView, garage, records, builder, rivals: rivalsView, codes: codesView };
    const v = (views[view] || home)(arg);
    screens.innerHTML = `<section class="screen">${v.html}</section>`;
    screens.scrollTop = 0;
    screens.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { S.sfx.back(); go(b.dataset.go); }));
    screens.querySelectorAll('canvas[data-thumb]').forEach(c => drawThumb(c, findTrack(c.dataset.thumb)));
    v.wire?.(screens);
    document.querySelectorAll('#nav [data-go]').forEach(b => b.toggleAttribute('aria-current', false));
    const navId = view === 'trial' ? 'quick' : view === 'mode' ? 'modes' : view === 'codes' ? 'builder' : view;
    document.querySelector(`#nav [data-go="${navId}"]`)?.setAttribute('aria-current', 'page');
    updateWallet();
    S.startMusic();
  }
  document.querySelectorAll('#nav [data-go]').forEach(b => b.addEventListener('click', () => {
    if (state !== 'menu') return;
    S.sfx.select();
    go(b.dataset.go);
  }));

  function drawThumb(cv, t) {
    if (!t) return;
    cv.width = 320;
    cv.height = 224;
    const c = cv.getContext('2d');
    const th = D.themeOf(t);
    const g = c.createLinearGradient(0, 0, 320, 224);
    g.addColorStop(0, th.grass);
    g.addColorStop(1, th.grass2);
    c.fillStyle = g;
    c.fillRect(0, 0, 320, 224);
    const p = pathOf(t).path;
    A.trackThumb(c, p, 320, 224, { color: th.night ? '#c9d2ff' : '#f2f2f2', width: 13, pad: 18 });
    A.trackThumb(c, p, 320, 224, { color: th.night ? '#2c3040' : '#3c4049', width: 9, pad: 18 });
  }

  // A slowly turning car on a canvas, for the home screen and the garage.
  function spinner(cv, getSkin, { speed = 0.6, zoom = 1 } = {}) {
    return now => {
      const r = Math.min(window.devicePixelRatio || 1, 2);
      const w = cv.clientWidth * r, h = cv.clientHeight * r;
      if (!w || !h) return;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      const c = cv.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, w, h);
      const s = Math.min(w / 46, h / 30) * zoom;
      c.setTransform(s, 0, 0, s * 0.82, w / 2, h / 2); // squashed a little, like looking across a turntable
      c.fillStyle = 'rgba(0,0,0,0.25)';
      c.beginPath();
      c.ellipse(0, 3, 20, 13, 0, 0, Math.PI * 2);
      c.fill();
      const a = now / 1000 * speed;
      A.drawCar(c, getSkin(), 0, 0, a, { steer: Math.sin(now / 900) * 0.6 });
    };
  }

  function staticCar(cv, skin) {
    const r = 2;
    cv.width = 100 * r;
    cv.height = 60 * r;
    const c = cv.getContext('2d');
    c.setTransform(3.2 * r, 0, 0, 3.2 * r, 50 * r, 30 * r);
    A.drawCar(c, skin, 0, 0, -0.35, { steer: 0.3 });
  }

  const camChips = () => ['auto', 'follow', 'full'].map(m => `<button class="chip" type="button" data-cam="${m}" aria-pressed="${camMode === m}">Camera: ${m === 'auto' ? 'Auto' : m === 'follow' ? 'Follow' : 'Whole track'}</button>`).join('');
  function wireCamChips(el) {
    el.querySelectorAll('[data-cam]').forEach(b => b.addEventListener('click', () => {
      setCamMode(b.dataset.cam);
      el.querySelectorAll('[data-cam]').forEach(x => x.setAttribute('aria-pressed', x.dataset.cam === camMode));
    }));
  }

  function home() {
    const skin = mySkin();
    const doneEvents = D.EVENTS.filter(e => starsOf(e.id) > 0).length;
    const tile = (go, ico, title, sub, color, extra = '') => `<button class="tile ${extra}" type="button" data-go="${go}" style="--c:${color}"><span class="ico">${ico}</span><b>${title}</b><small>${sub}</small></button>`;
    return {
      html: `<div class="home">
        <div class="card hero">
          <h2 class="hero-logo">POCKET<span>RACER</span></h2>
          <p class="tag">Top-down racing. ${D.CUPS.length} cups, ${D.ALL_TRACKS.length} tracks, ${D.SKINS.length} cars.</p>
          <div class="hero-car"><canvas id="hero-car"></canvas><span class="plate">${esc(skin.name)} · #${skin.num}</span></div>
          <div class="hero-actions"><button class="big-btn" type="button" data-go="career" style="flex:1">${doneEvents ? 'Continue career' : 'Start career'}</button></div>
        </div>
        <div>
          <div class="tiles">
            ${tile('quick', '🏁', 'Quick race', 'Any track, three rivals', '#ff4d5e')}
            ${tile('trial', '⏱️', 'Time trial', 'Chase the world or a friend', '#4f8cff')}
            ${tile('online', '🌐', 'Online', Relay.enabled ? 'Race a real player' : 'Not set up here', '#3ddc84')}
            ${tile('garage', '🚗', 'Garage', `${D.SKINS.filter(skinUnlocked).length}/${D.SKINS.length} cars`, '#c77dff')}
            ${tile('records', '🏆', 'Records', 'World leaderboards', '#ffc53d')}
            ${tile('builder', '🛠️', 'Track builder', `${customTracks().length} of your own`, '#ff8a1f')}
            ${tile('modes', '🎯', 'Special modes', 'Knockout, drift, coin rush, more', '#ff5d5d')}
            ${tile('rivals', '👥', 'Rivals', 'Your friends\' best laps vs yours', '#2ec4b6')}
            ${tile('career', '⭐', 'Career', `${totalStars()}/${D.EVENTS.length * 3} stars · ${doneEvents}/${D.EVENTS.length} races`, '#ffc53d', 'wide')}
          </div>
          <div class="settings">${camChips()}<button class="chip" type="button" data-music aria-pressed="${S.musicOn()}">Music: ${S.musicOn() ? 'On' : 'Off'}</button><button class="chip" type="button" data-go="codes">📋 Play a code</button></div>
        </div>
      </div>`,
      wire: el => {
        spinners.push(spinner(el.querySelector('#hero-car'), mySkin, { speed: 0.5, zoom: 0.9 }));
        wireCamChips(el);
        el.querySelector('[data-music]').addEventListener('click', e => {
          S.setMusic(!S.musicOn());
          e.target.setAttribute('aria-pressed', S.musicOn());
          e.target.textContent = `Music: ${S.musicOn() ? 'On' : 'Off'}`;
        });
        el.querySelector('[data-go="online"]').disabled = !Relay.enabled;
      },
    };
  }

  function career() {
    const cups = D.CUPS.map((cup, ci) => {
      const open = cupOpen(ci);
      const evs = D.EVENTS.filter(e => e.cup === cup);
      const got = evs.reduce((n, e) => n + starsOf(e.id), 0);
      const prize = D.SKINS.find(s => s.unlock.cup === cup.id);
      const cards = evs.map(e => {
        const t = D.trackById(e.track), ok = eventOpen(e), st = starsOf(e.id);
        return `<button class="track-card event ${ok ? '' : 'locked'}" type="button" data-event="${e.id}" ${ok ? '' : 'disabled'}>
          <canvas data-thumb="${t.id}"></canvas>${ok ? '' : '<span class="lock">🔒</span>'}
          <span class="badge">${e.index + 1}</span>
          <span class="meta"><b>${esc(t.name)}</b><span class="stars-row">${[0, 1, 2].map(i => `<span class="${i < st ? 'on' : ''}">★</span>`).join('')}</span></span>
        </button>`;
      }).join('');
      return `<div class="card cup ${open ? '' : 'locked'}" style="--c:${cup.color}">
        <div class="cup-head"><span class="trophy">🏆</span><div><h3>${cup.name}</h3><p>${cup.laps} laps · ${D.LEVELS.find(l => l.id === cup.level).name} rivals · ${open ? `prize: ${esc(prize.name)} car` : `finish the ${D.CUPS[ci - 1].name} to open`}</p></div><span class="stars-count">★ ${got}/${evs.length * 3}</span></div>
        <div class="events">${cards}</div>
        <div class="progress"><i style="width:${(got / (evs.length * 3)) * 100}%"></i></div>
      </div>`;
    }).join('');
    return {
      html: `${head('Career', 'Finish on the podium to unlock the next race. Win under the target time for three stars.')}<div class="cups">${cups}</div>`,
      wire: el => el.querySelectorAll('[data-event]').forEach(b => b.addEventListener('click', () => {
        S.sfx.select();
        showEvent(D.EVENTS.find(e => e.id === b.dataset.event));
      })),
    };
  }

  function showEvent(ev) {
    const t = D.trackById(ev.track);
    const par = parTime(ev);
    const st = starsOf(ev.id);
    ui.show({
      title: `${ev.cup.name} · Race ${ev.index + 1}`,
      html: `<p class="big" style="font-size:24px">${esc(t.name)}</p>
        <div class="big-stars" style="font-size:26px">${[0, 1, 2].map(i => `<span class="${i < st ? 'on' : ''}">★</span>`).join('')}</div>
        <p>${ev.laps} laps · ${D.LEVELS.find(l => l.id === ev.level).name} rivals</p>
        <p class="muted-note">★ podium · ★★ win · ★★★ win in under ${fmt(par)}</p>
        <div class="menu"><button class="btn secondary" type="button" data-cancel>Back</button></div>`,
      button: 'Race!',
      onAction: () => startEvent(ev),
      onRender: panel => panel.querySelector('[data-cancel]').addEventListener('click', () => ui.hide()),
    });
  }

  function startEvent(ev) {
    startRace({ mode: 'career', track: D.trackById(ev.track), laps: ev.laps, level: D.LEVELS.find(l => l.id === ev.level), event: ev });
  }

  function trackCard(t, selectedId) {
    const lap = Arcade.load(lapKey(t.id), null);
    return `<button class="track-card" type="button" data-track="${esc(t.id)}" aria-pressed="${t.id === selectedId}">
      <canvas data-thumb="${esc(t.id)}"></canvas>
      ${t.reverse ? '<span class="badge">Reverse</span>' : t.custom ? '<span class="badge">Yours</span>' : ''}
      <span class="meta"><b>${esc(t.name)}</b><small>${D.themeOf(t).name}${lap ? ` · lap ${lap.toFixed(2)}s` : ''}</small></span>
    </button>`;
  }

  // Special modes: a hub of tiles, and each mode on its own screen with its rules, its record,
  // a track picker and the settings it uses.
  const MODE_INFO = {
    knockout: { ico: '💥', name: 'Knockout', color: '#ff4d5e', tag: 'Last place is out',
      rules: [`Six cars on track.`, `Every ${KO_INTERVAL} seconds the car in last is eliminated.`, `Survive to the end to win.`],
      best: () => null, level: true, start: t => ({ mode: 'knockout', track: t, laps: 5 }) },
    chase: { ico: '⏱️', name: 'Checkpoint chase', color: '#4f8cff', tag: 'Beat the clock',
      rules: [`The clock starts at ${CHASE_START}s.`, `Each checkpoint buys more time.`, `The time bonus shrinks as the run goes on.`],
      best: () => `${Arcade.load('racer:chase', 0)} checkpoints`, start: t => ({ mode: 'chase', track: t, laps: 999 }) },
    rush: { ico: '🪙', name: 'Coin Rush', color: '#ffc53d', tag: `${RUSH_TIME}s coin grab`,
      rules: [`${RUSH_TIME} seconds on a track full of coins.`, `Grab five in a row to double them.`, `Gold coins are worth five and add two seconds.`],
      best: () => `${Arcade.load('racer:rush', 0)} coins`, start: t => ({ mode: 'rush', track: t, laps: 999 }) },
    drift: { ico: '🌀', name: 'Drift King', color: '#c77dff', tag: 'Slide for points',
      rules: [`${DRIFT_LAPS} laps with boost turned off.`, `Hold a slide to grow the multiplier, up to ×5.`, `Leave the track mid-drift and the combo is gone.`],
      best: () => `${Arcade.load('racer:drift', 0).toLocaleString()} pts`, start: t => ({ mode: 'drift', track: t, laps: DRIFT_LAPS }) },
    comeback: { ico: '🔥', name: 'Comeback', color: '#ff8a1f', tag: 'Start dead last',
      rules: [`An ${COMEBACK_CARS}-car grid, and you start at the back.`, `Three laps to carve through the field.`, `Every place you gain scores.`],
      best: () => null, level: true, start: t => ({ mode: 'comeback', track: t, laps: 3 }) },
    tourney: { ico: '🏆', name: 'Tournament', color: '#3ddc84', tag: 'Championship series',
      rules: [`A series on random tracks against the same three rivals.`, `Points per race: 10 / 7 / 5 / 3.`, `Most points at the end takes the trophy.`],
      best: () => null, level: true, noTrack: true },
  };

  function modes() {
    const tiles = Object.entries(MODE_INFO).map(([id, m]) => {
      const best = m.best();
      return `<button class="tile mode-tile" type="button" data-go="mode-${id}" style="--c:${m.color}"><span class="ico">${m.ico}</span><b>${m.name}</b><small>${m.tag}</small>${best ? `<span class="mode-best">Best · ${best}</span>` : ''}</button>`;
    }).join('');
    return {
      html: `${head('Special modes', 'Five race formats and a championship series. Pick one to see how it works.')}<div class="tiles mode-tiles">${tiles}</div>`,
    };
  }

  function modeView(id) {
    const m = MODE_INFO[id];
    if (!m) return modes();
    const all = [...D.ALL_TRACKS, ...customTracks()];
    if (!all.some(t => t.id === quickPick.trackId)) quickPick.trackId = 'harbor';
    const best = m.best();
    const levels = D.LEVELS.map(l => `<button class="chip" type="button" data-level="${l.id}" title="${esc(l.hint || '')}" aria-pressed="${l === menuLevel}">${l.name}</button>`).join('');
    const races = id === 'tourney' ? `<label>Races</label><div class="filters">${[3, 5].map(n => `<button class="chip" type="button" data-races="${n}" aria-pressed="${n === 3}">${n} races</button>`).join('')}</div>` : '';
    const setup = (m.level ? `<label>Rivals</label><div class="filters">${levels}</div>` : '') + races;
    return {
      html: `${head(`${m.ico} ${m.name}`, m.tag, 'modes')}
        <div class="card mode-rules" style="--c:${m.color}">
          <ol>${m.rules.map(r => `<li>${r}</li>`).join('')}</ol>
          ${best ? `<div class="mode-record"><small>Your best</small><b>${best}</b></div>` : ''}
        </div>
        ${m.noTrack ? '' : `<p class="section-title">Track</p><div class="track-grid">${all.map(t => trackCard(t, quickPick.trackId)).join('')}</div>`}
        <div class="race-setup">
          ${setup ? `<div class="setup-row">${setup}</div>` : ''}
          <button class="big-btn" type="button" data-start>Start ${m.name.toLowerCase()}</button>
        </div>`,
      wire: el => {
        el.querySelectorAll('[data-track]').forEach(b => b.addEventListener('click', () => {
          S.sfx.tick();
          quickPick.trackId = b.dataset.track;
          Arcade.save('racer:track', quickPick.trackId);
          el.querySelectorAll('[data-track]').forEach(x => x.setAttribute('aria-pressed', x === b));
        }));
        el.querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', () => {
          menuLevel = D.LEVELS.find(l => l.id === b.dataset.level);
          Arcade.save('racer:level', menuLevel.id);
          el.querySelectorAll('[data-level]').forEach(x => x.setAttribute('aria-pressed', x === b));
        }));
        let count = 3;
        el.querySelectorAll('[data-races]').forEach(b => b.addEventListener('click', () => {
          count = +b.dataset.races;
          el.querySelectorAll('[data-races]').forEach(x => x.setAttribute('aria-pressed', x === b));
        }));
        el.querySelector('[data-start]').addEventListener('click', () => {
          if (m.noTrack) return startTournament(count);
          const t = findTrack(quickPick.trackId) || D.TRACKS[0];
          startRace({ level: menuLevel, ...m.start(t) });
        });
      },
    };
  }

  function quick(kind) {
    const all = [...D.ALL_TRACKS, ...customTracks()];
    if (!all.some(t => t.id === quickPick.trackId)) quickPick.trackId = 'harbor';
    const trial = kind === 'trial';
    const levels = D.LEVELS.map(l => `<button class="chip" type="button" data-level="${l.id}" title="${esc(l.hint || '')}" aria-pressed="${l === menuLevel}">${l.name}</button>`).join('');
    const lapsChips = [1, 2, 3, 5].map(n => `<button class="chip" type="button" data-laps="${n}" aria-pressed="${n === quickPick.laps}">${n} lap${n > 1 ? 's' : ''}</button>`).join('');
    return {
      html: `${head(trial ? 'Time trial' : 'Quick race', trial ? 'Three laps against a ghost: the world #1, your own best lap or race, or a friend\'s. The live gap shows if you\'re up or down. Your best lap goes on the track\'s leaderboard; boost is off in time trials.' : 'Pick a track and race three rivals.')}
        <div class="track-grid">${all.map(t => trackCard(t, quickPick.trackId)).join('')}</div>
        <div class="race-setup">
          ${trial ? `<div class="setup-row"><label>Ghost</label><div class="filters" data-ghosts>${ghostChips()}</div></div>` : `<div class="setup-row"><label>Rivals</label><div class="filters">${levels}</div><label>Laps</label><div class="filters">${lapsChips}</div></div>`}
          <button class="big-btn" type="button" data-start>${trial ? 'Start time trial' : 'Start race'}</button>
        </div>`,
      wire: el => {
        el.querySelectorAll('[data-track]').forEach(b => b.addEventListener('click', () => {
          S.sfx.tick();
          quickPick.trackId = b.dataset.track;
          Arcade.save('racer:track', quickPick.trackId);
          el.querySelectorAll('[data-track]').forEach(x => x.setAttribute('aria-pressed', x === b));
          if (trial) wireGhosts(el);
        }));
        if (trial) wireGhosts(el);
        el.querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', () => {
          menuLevel = D.LEVELS.find(l => l.id === b.dataset.level);
          Arcade.save('racer:level', menuLevel.id);
          el.querySelectorAll('[data-level]').forEach(x => x.setAttribute('aria-pressed', x === b));
        }));
        el.querySelectorAll('[data-laps]').forEach(b => b.addEventListener('click', () => {
          quickPick.laps = +b.dataset.laps;
          Arcade.save('racer:laps', quickPick.laps);
          el.querySelectorAll('[data-laps]').forEach(x => x.setAttribute('aria-pressed', x === b));
        }));
        el.querySelector('[data-start]').addEventListener('click', () => {
          const t = findTrack(quickPick.trackId) || D.TRACKS[0];
          startRace(trial ? { mode: 'trial', track: t, laps: 3, level: menuLevel } : { mode: 'quick', track: t, laps: quickPick.laps, level: menuLevel });
        });
      },
    };
  }

  // Ghost picker for time trials: the world's #1, your best race and best lap, each friend's
  // best race (online), and laps pasted in from friends' codes, with times filled in as they load.
  function ghostChips() {
    const t = findTrack(quickPick.trackId);
    const onlineOk = Online.enabled && t && !t.custom;
    const friends = onlineOk && typeof Friends !== 'undefined' ? Friends.all().slice(0, 16) : [];
    const coded = t ? boxFor(t.id) : [];
    const ids = ['world', 'mine', 'lap', ...friends.map(f => f.id), ...coded.map(g => 'code:' + g.key)];
    if (!ids.includes(ghostPick) || (!onlineOk && (ghostPick === 'world' || Friends.get(ghostPick)))) ghostPick = 'lap';
    const chip = (id, label, cls = '') => `<button class="chip ${cls}" type="button" data-ghost="${esc(id)}" aria-pressed="${id === ghostPick}">${label}</button>`;
    return (onlineOk ? chip('world', '🌍 World #1 <small data-gtime="world"></small>') : '') +
      chip('lap', '⚡ Your best lap <small data-gtime="lap"></small>') +
      chip('mine', 'Your best race <small data-gtime="mine"></small>') +
      friends.map(f => chip(f.id, `★ ${esc(Friends.short(f.id, f.name) || 'Friend')} <small data-gtime="${esc(f.id)}"></small>`, 'friend')).join('') +
      coded.map(g => chip('code:' + g.key, `👻 ${esc(g.name)} <small>· lap ${g.time.toFixed(2)}s</small>`, 'friend')).join('') +
      `<button class="chip ghost-act" type="button" data-paste>＋ Paste a ghost code</button><button class="chip ghost-act" type="button" data-share>📤 Share my lap</button>`;
  }

  function wireGhosts(el) {
    const box = el.querySelector('[data-ghosts]');
    if (!box) return;
    box.innerHTML = ghostChips();
    box.querySelectorAll('[data-ghost]').forEach(b => b.addEventListener('click', () => {
      S.sfx.tick();
      ghostPick = b.dataset.ghost;
      Arcade.save('racer:ghostPick', ghostPick);
      box.querySelectorAll('[data-ghost]').forEach(x => x.setAttribute('aria-pressed', x === b));
    }));
    const t = findTrack(quickPick.trackId);
    box.querySelector('[data-paste]').addEventListener('click', () => go('codes'));
    box.querySelector('[data-share]').addEventListener('click', () => t && shareLapGhost(t));
    const setTime = (id, v, who = '') => {
      const slot = box.querySelector(`[data-gtime="${CSS.escape(id)}"]`);
      if (slot) slot.textContent = v == null ? '· none' : `· ${who ? who + ' ' : ''}${v.toFixed(1)}s`;
    };
    setTime('mine', Arcade.load(ghostKey(quickPick.trackId, 3), null)?.time);
    const lapG = Arcade.load(lapGhostKey(quickPick.trackId), null);
    const lapSlot = box.querySelector('[data-gtime="lap"]');
    if (lapSlot) lapSlot.textContent = lapG ? `· ${lapG.time.toFixed(2)}s` : '· none yet';
    if (!t || t.custom || !Online.enabled) return;
    const forId = t.id;
    const still = () => quickPick.trackId === forId;
    Promise.all([Online.get(`ghosts/${forId}/time`), Online.get(`ghosts/${forId}/name`).catch(() => '')])
      .then(([v, who]) => still() && setTime('world', v, who ? safeName(who, '') : '')).catch(() => {});
    for (const f of Friends.all().slice(0, 16)) {
      Online.get(`${friendGhostPath(forId, f.id)}/time`).then(v => still() && setTime(f.id, v)).catch(() => {});
    }
  }

  function onlineView() {
    if (!Relay.enabled) return { html: `${head('Online')}<div class="card" style="padding:16px"><p>Online races aren't set up on this copy of the arcade.</p></div>` };
    return {
      html: `${head('Online', 'Race a real player, one on one. Three laps; the first across the line wins.')}
        <div class="online-grid">
          <div class="card"><p class="section-title" style="margin-top:0">Track (when you host)</p>
            <div class="track-grid">${D.ALL_TRACKS.map(t => trackCard(t, onlineTrack.id)).join('')}</div></div>
          <div class="card">
            <p class="section-title" style="margin-top:0">Play</p>
            <div class="menu">
              <button class="btn" type="button" data-net="quick">Quick race</button>
              <button class="btn secondary" type="button" data-net="create">Private room</button>
              <div class="row"><input class="field" id="code" maxlength="4" placeholder="CODE" autocomplete="off" aria-label="Room code"><button class="btn secondary" type="button" data-net="join">Join</button></div>
            </div>
            <p class="muted-note">Your opponent sees your car: <b>${esc(mySkin().name)}</b>.</p>
            <div data-waiting></div>
          </div>
        </div>`,
      wire: el => {
        const code = el.querySelector('#code');
        el.querySelectorAll('[data-net]').forEach(b => b.addEventListener('click', () => goOnline(b.dataset.net, code.value)));
        code.addEventListener('keydown', e => { if (e.key === 'Enter') { e.stopPropagation(); goOnline('join', code.value); } });
        el.querySelectorAll('[data-track]').forEach(b => b.addEventListener('click', () => {
          onlineTrack = D.trackById(b.dataset.track);
          Arcade.save('racer:onlineTrack', onlineTrack.id);
          el.querySelectorAll('[data-track]').forEach(x => x.setAttribute('aria-pressed', x === b));
        }));
        Relay.showWaiting(el.querySelector('[data-waiting]'), room => goOnline('public', room));
      },
    };
  }

  function garage() {
    garagePick = garagePick || mySkin();
    const current = mySkin();
    const cards = D.SKINS.map(s => {
      const ok = skinUnlocked(s);
      return `<button class="skin ${ok ? '' : 'locked'}" type="button" data-skin="${s.id}" aria-pressed="${s === garagePick}">
        <canvas></canvas>${s === current ? '<span class="equipped">✓</span>' : ''}${esc(s.name)}<span class="tagline">${ok ? (s === current ? 'Driving' : 'Owned') : (s.unlock.coins ? '● ' + s.unlock.coins : s.unlock.stars ? '★ ' + s.unlock.stars : '🏆 Cup prize')}</span>
      </button>`;
    }).join('');
    return {
      html: `${head('Garage', 'Every car handles the same. Pick the one you like the look of.')}
        <div class="garage">
          <div class="card showroom"><h3 data-name></h3><span class="model" data-model></span><div class="spin"><canvas id="garage-car"></canvas></div><div class="buy" data-buy></div><p class="note" data-note></p></div>
          <div class="skins">${cards}</div>
        </div>`,
      wire: el => {
        D.SKINS.forEach((s, i) => staticCar(el.querySelectorAll('.skin canvas')[i], s));
        spinners.push(spinner(el.querySelector('#garage-car'), () => garagePick, { speed: 0.7 }));
        const show = () => {
          const s = garagePick, ok = skinUnlocked(s), driving = s === mySkin();
          el.querySelector('[data-name]').textContent = s.name;
          el.querySelector('[data-model]').textContent = `${s.model} · #${s.num} · ${s.pattern}`;
          const buy = el.querySelector('[data-buy]');
          if (ok) buy.innerHTML = `<button class="btn" type="button" data-equip ${driving ? 'disabled' : ''}>${driving ? 'Driving this car' : 'Drive this car'}</button>`;
          else if (s.unlock.coins) buy.innerHTML = `<button class="btn" type="button" data-purchase ${coins() >= s.unlock.coins ? '' : 'disabled'}>Buy for ● ${s.unlock.coins}</button>`;
          else buy.innerHTML = '<button class="btn secondary" type="button" disabled>Locked</button>';
          el.querySelector('[data-note]').textContent = ok ? '' : s.unlock.coins ? (coins() >= s.unlock.coins ? '' : `You have ${coins()} coins. Win races to earn more.`) : `Unlock: ${unlockText(s)}.`;
          buy.querySelector('[data-equip]')?.addEventListener('click', () => {
            Arcade.save('racer:skin', s.id);
            S.sfx.select();
            go('garage');
          });
          buy.querySelector('[data-purchase]')?.addEventListener('click', () => {
            if (coins() < s.unlock.coins) return;
            addCoins(-s.unlock.coins);
            Arcade.save('racer:skins', [...owned(), s.id]);
            Arcade.save('racer:skin', s.id);
            S.sfx.unlock();
            Arcade.toast('Garage', `${s.name} is yours!`);
            go('garage');
          });
        };
        el.querySelectorAll('[data-skin]').forEach(b => b.addEventListener('click', () => {
          garagePick = D.SKINS.find(s => s.id === b.dataset.skin);
          S.sfx.tick();
          el.querySelectorAll('[data-skin]').forEach(x => x.setAttribute('aria-pressed', x === b));
          show();
        }));
        show();
      },
    };
  }

  function records() {
    const rows = D.ALL_TRACKS.map(t => {
      const lap = Arcade.load(lapKey(t.id), null), race = Arcade.load(timeKey(t.id, 3), null);
      return `<button class="rec-row" type="button" data-rec="${t.id}" aria-pressed="${recordsTab === 'track' && t.id === recordsPick}">
        <canvas data-thumb="${t.id}"></canvas><span><b>${esc(t.name)}</b><small>3-lap race ${fmt(race)}</small></span><span class="t">${fmt(lap)}</span></button>`;
    }).join('');
    return {
      html: `${head('Records', 'Your best laps, and the fastest in the world.')}
        <div class="records">
          <div class="card rec-list">
            <div class="filters" style="padding:6px 6px 10px"><button class="chip" type="button" data-tab="stars" aria-pressed="${recordsTab === 'stars'}">Career stars</button><button class="chip" type="button" data-tab="arcade" aria-pressed="${recordsTab === 'arcade'}">Arcade score</button></div>
            ${rows}
          </div>
          <div class="card rec-board" data-board></div>
        </div>`,
      wire: el => {
        const board = el.querySelector('[data-board]');
        const load = () => {
          el.querySelectorAll('[data-rec]').forEach(x => x.setAttribute('aria-pressed', recordsTab === 'track' && x.dataset.rec === recordsPick));
          el.querySelectorAll('[data-tab]').forEach(x => x.setAttribute('aria-pressed', x.dataset.tab === recordsTab));
          const t = D.trackById(recordsPick);
          const title = recordsTab === 'track' ? esc(t.name) : recordsTab === 'stars' ? 'Career stars' : 'Arcade score';
          const mine = recordsTab === 'track' ? `Your best lap: ${fmt(Arcade.load(lapKey(t.id), null))}` : recordsTab === 'stars' ? `You have ${totalStars()} stars` : `Your best: ${Arcade.getBest('pocket-racer').toLocaleString()}`;
          const rivals = Object.entries(Arcade.load('racer:rivals', {})).sort((a, b) => (b[1].w + b[1].l) - (a[1].w + a[1].l)).slice(0, 4);
          board.innerHTML = `<h3>${title}</h3><p class="muted-note">${mine}</p><div data-list>${Online.enabled ? '<p class="board-note">Loading…</p>' : '<p class="board-note">World leaderboards aren\'t set up on this copy of the arcade.</p>'}</div>
            ${recordsTab === 'track' ? `<div class="menu" style="margin-top:12px"><button class="btn" type="button" data-trial>Time trial on this track</button></div>` : ''}
            ${rivals.length ? `<p class="muted-note" style="margin-top:14px">Rivalries · ${rivals.map(([n, r]) => `${esc(n)} ${r.w}–${r.l}`).join(' · ')}</p>` : ''}`;
          board.querySelector('[data-trial]')?.addEventListener('click', () => startRace({ mode: 'trial', track: t, laps: 3, level: menuLevel }));
          if (!Online.enabled) return;
          const want = recordsTab + recordsPick;
          const fetch = recordsTab === 'track' ? lapTop(t.id, 10) : Online.top(recordsTab === 'stars' ? 'pocket-racer-stars' : 'pocket-racer', 10);
          fetch.then(list => {
            if (want !== recordsTab + recordsPick || !board.isConnected) return;
            board.querySelector('[data-list]').innerHTML = renderTimes(list, recordsTab === 'track' ? 'Fastest laps' : 'Top 10');
          }).catch(() => {
            if (board.isConnected) board.querySelector('[data-list]').innerHTML = '<p class="board-note">Couldn\'t reach the leaderboard.</p>';
          });
        };
        el.querySelectorAll('[data-rec]').forEach(b => b.addEventListener('click', () => {
          recordsTab = 'track';
          recordsPick = b.dataset.rec;
          S.sfx.tick();
          load();
        }));
        el.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
          recordsTab = b.dataset.tab;
          S.sfx.tick();
          load();
        }));
        load();
      },
    };
  }

  // ---------- Share-code dialog ----------

  // Shows a code ready to copy. `back` reopens whatever was on screen before (default: close).
  function showCode(title, code, note = '', back = null) {
    S.sfx.select();
    const copy = () => {
      const input = $('share-code');
      const done = ok => {
        const slot = document.querySelector('[data-copied]');
        if (slot) slot.textContent = ok ? 'Copied! Paste it to a friend.' : 'Select the code and copy it (Ctrl+C).';
        if (ok) Arcade.tone({ freq: 880, to: 1320, dur: 0.08, type: 'triangle', vol: 0.04 });
      };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(() => done(true), () => { input?.select(); done(document.execCommand?.('copy')); });
      else { input?.select(); done(document.execCommand?.('copy')); }
    };
    ui.show({
      title,
      html: `${note ? `<p class="muted-note">${note}</p>` : ''}
        <div class="code-box"><input class="field code-field" id="share-code" readonly value="${esc(code)}" aria-label="Share code" spellcheck="false"><span class="code-len">${code.length} characters</span></div>
        <p class="copied" data-copied></p>
        <div class="menu"><button class="btn secondary" type="button" data-close>${back ? 'Back' : 'Done'}</button></div>`,
      button: '📋 Copy code',
      onAction: copy,
      onRender: panel => {
        const input = panel.querySelector('#share-code');
        input.addEventListener('focus', () => input.select());
        panel.querySelector('[data-close]').addEventListener('click', () => (back ? back() : ui.hide()));
      },
    });
  }

  // ---------- Builder screen ----------

  function builder() {
    const mine = customTracks();
    const cards = mine.map(t => {
      const lap = Arcade.load(lapKey(t.id), null);
      const pcs = (t.items || []).filter(i => Share.isRoad(i.k)).length;
      return `<div class="track-card built" style="cursor:default">
        <canvas data-thumb="${esc(t.id)}"></canvas>
        ${t.by ? `<span class="badge from">From ${esc(t.by)}</span>` : '<span class="badge">Yours</span>'}
        <span class="meta"><b>${esc(t.name)}</b><small>${D.themeOf(t).name}${pcs ? ` · ${pcs} piece${pcs > 1 ? 's' : ''}` : ''}${lap ? ` · lap ${lap.toFixed(2)}s` : ''}</small>
          <span class="filters" style="margin-top:8px"><button class="chip" type="button" data-race="${esc(t.id)}">🏁 Race</button><button class="chip" type="button" data-trial="${esc(t.id)}">⏱️ Trial</button><button class="chip" type="button" data-edit="${esc(t.id)}">Edit</button><button class="chip" type="button" data-share="${esc(t.id)}">📤 Share</button><button class="chip danger" type="button" data-del="${esc(t.id)}" aria-label="Delete">🗑</button></span></span>
      </div>`;
    }).join('');
    return {
      html: `${head('Track builder', 'Lay a road with the mouse, add boost pads, ramps and checkpoints, test-drive it, then send it to friends as a code.')}
        <div class="builder-tiles">
          <button class="tile" type="button" data-new style="--c:#ff8a1f"><span class="ico">＋</span><b>New track</b><small>Start from a blank field</small></button>
          <button class="tile" type="button" data-surprise style="--c:#c77dff"><span class="ico">🎲</span><b>Surprise me</b><small>A random track to tweak</small></button>
          <button class="tile" type="button" data-go="codes" style="--c:#2ec4b6"><span class="ico">📋</span><b>Play a code</b><small>Race a friend's track or ghost</small></button>
        </div>
        ${mine.length ? `<p class="section-title">Your tracks · ${mine.length}</p><div class="track-grid">${cards}</div>` : '<p class="muted-note" style="margin-top:14px">Tracks you build are saved on this device. Share one as a code and your friends can race it, and send you their ghost laps back.</p>'}`,
      wire: el => {
        el.querySelector('[data-new]').addEventListener('click', () => openEditor(null));
        el.querySelector('[data-surprise]').addEventListener('click', () => openEditor(null, { surprise: true }));
        el.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => openEditor(findTrack(b.dataset.edit))));
        el.querySelectorAll('[data-race]').forEach(b => b.addEventListener('click', () => startRace({ mode: 'quick', track: findTrack(b.dataset.race), laps: quickPick.laps, level: menuLevel })));
        el.querySelectorAll('[data-trial]').forEach(b => b.addEventListener('click', () => {
          quickPick.trackId = b.dataset.trial;
          go('trial');
        }));
        el.querySelectorAll('[data-share]').forEach(b => b.addEventListener('click', () => {
          const t = findTrack(b.dataset.share);
          showCode(`Track code · ${esc(t.name)}`, Share.encodeTrack(layoutOf(t)), 'Friends paste this into <b>Play a code</b> to race your track. Send your best lap too, so they have a ghost to chase.');
        }));
        el.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
          const t = findTrack(b.dataset.del);
          if (!confirm(`Delete "${t.name}"?`)) return;
          Arcade.save('tracks', Arcade.load('tracks', []).filter(x => x.id !== t.id));
          forgetRecords(t.id);
          go('builder');
        }));
      },
    };
  }

  function forgetRecords(id) {
    for (const key of [lapKey(id), lapGhostKey(id), ...[1, 2, 3, 5].flatMap(n => [timeKey(id, n), ghostKey(id, n)])]) Arcade.save(key, null);
  }

  // ---------- Track editor ----------

  const editLayer = makeCanvas(W * LAYER_SCALE, H * LAYER_SCALE);
  const GRID = 20;
  const EXTRA_PROPS = ['cone', 'tyrestack', 'flag'];
  const MAX_ROAD_ITEMS = 24, MAX_PROPS = 40, MAX_CORNERS = 30;
  const TOOLS = ['road', 'boost', 'ramp', 'cp', 'prop', 'erase'];
  const TOOL_HELP = {
    road: 'Click to add a corner (on the road it splits that stretch) · drag corners to move · right-click deletes',
    boost: 'Click the road to drop a boost pad · drag it along the road · right-click deletes',
    ramp: 'Click the road to place a ramp · it needs a straight after it to land on',
    cp: 'Click the road to place a checkpoint · you get a split time there against your ghost',
    prop: 'Click the grass to place scenery · click Scenery again to switch what you place',
    erase: 'Click a corner, piece or prop to remove it',
  };
  let testEdit = null;   // the editor, kept while you test-drive its track

  // Tidies items from a save or a code: known kinds only, in range, and not too many.
  function cleanItems(items) {
    const out = [];
    let road = 0, props = 0;
    for (const it of items || []) {
      if (!it || !Share.KINDS.includes(it.k)) continue;
      if (Share.isRoad(it.k)) {
        if (road++ >= MAX_ROAD_ITEMS) continue;
        out.push({ k: it.k, u: (((+it.u || 0) % 1) + 1) % 1, o: it.k === 'boost' ? clamp(+it.o || 0, -0.55, 0.55) : 0 });
      } else {
        if (props++ >= MAX_PROPS) continue;
        out.push({ k: it.k, x: clamp(Math.round(+it.x || 0), 8, W - 8), y: clamp(Math.round(+it.y || 0), 8, H - 8) });
      }
    }
    return out;
  }

  const propKinds = () => [...new Set(D.THEMES[edit.theme].scenery), ...EXTRA_PROPS];
  const snapPt = (x, y, grid = edit.snap) => {
    const g = grid ? GRID : 4;
    return [clamp(Math.round(x / g) * g, 20, W - 20), clamp(Math.round(y / g) * g, 20, H - 20)];
  };

  // Corners are placed in driving order; a new one goes in right after the selected corner.
  function openEditor(t, opts = {}) {
    state = 'edit';
    const points = t ? t.points.map(p => [...p]) : [];
    edit = {
      id: t ? t.id : null,
      name: t ? t.name : `My Track ${customTracks().length + 1}`,
      theme: Math.max(0, D.THEMES.findIndex(th => th.id === (t && t.theme))),
      points, items: t ? cleanItems(t.items) : [], history: [], sel: points.length - 1, drag: -1, dragItem: -1, moved: false,
      tool: 'road', prop: 0, snap: Arcade.load('racer:edsnap', true), hover: null, hint: null, dirty: false,
    };
    ui.hide();
    setView('edit');
    canvas.style.touchAction = 'none';
    snapCamera = true;
    if (opts.surprise) surprise(false);
    setTool('road');
    refreshEditor();
  }

  function closeEditor() {
    edit = null;
    testEdit = null;
    canvas.style.touchAction = '';
    state = 'menu';
    setView('menu');
    startDemo();
    go('builder');
  }

  // Back from a test drive, exactly where you left off.
  function backToEditor() {
    S.stopCar();
    ui.hide();
    edit = testEdit;
    testEdit = null;
    setup = null;
    state = 'edit';
    setView('edit');
    canvas.style.touchAction = 'none';
    snapCamera = true;
    refreshEditor();
  }

  // A quick drawing of the layout while you drag (the full scenery is drawn when you let go).
  function renderEditTrack(theme, p) {
    const c = editLayer.getContext('2d');
    c.setTransform(LAYER_SCALE, 0, 0, LAYER_SCALE, 0, 0);
    c.fillStyle = theme.grass;
    c.fillRect(0, 0, W, H);
    c.fillStyle = theme.grass2;
    for (let i = -H; i < W; i += 60) {
      c.beginPath();
      c.moveTo(i, 0); c.lineTo(i + 30, 0); c.lineTo(i + 30 + H, H); c.lineTo(i + H, H);
      c.fill();
    }
    if (!p) return;
    c.beginPath();
    p.forEach((pt, i) => (i ? c.lineTo(pt.x, pt.y) : c.moveTo(pt.x, pt.y)));
    c.closePath();
    c.lineJoin = 'round';
    c.strokeStyle = '#f2f2f2';
    c.lineWidth = TRACK_W + 6;
    c.stroke();
    c.strokeStyle = theme.night ? '#2c3040' : '#3c4049';
    c.lineWidth = TRACK_W;
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.22)';
    c.lineWidth = 1.6;
    c.setLineDash([16, 18]);
    c.stroke();
    c.setLineDash([]);
  }

  // The real thing: kerbs, grandstand, scenery, exactly as it will look in a race. Pieces and
  // hand-placed props are drawn live on top by drawEditor, so they can be dragged smoothly.
  function renderEditScene() {
    const th = D.THEMES[edit.theme];
    const p = edit.check.path;
    if (!p) return renderEditTrack(th, null);
    const c = editLayer.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, editLayer.width, editLayer.height);
    c.setTransform(LAYER_SCALE, 0, 0, LAYER_SCALE, 0, 0);
    const sc = A.buildScene(c, { id: 'edit', theme: th.id, points: edit.points, items: edit.items }, p, radii(p), W, H);
    sc.props = sc.props.filter(pr => !pr.placed);
    sc.pieces = [];
    A.drawScene(c, sc);
  }

  // Where a builder item sits right now: road pieces follow the road as corners move.
  function itemPos(it, p = edit.check.path) {
    if (!Share.isRoad(it.k)) return { x: it.x, y: it.y, a: 0, i: -1 };
    if (!p) return null;
    const n = p.length, i = ((Math.round(it.u * n) % n) + n) % n, pt = p[i];
    const o = (it.o || 0) * (TRACK_W / 2);
    return { x: pt.x + Math.cos(pt.a + Math.PI / 2) * o, y: pt.y + Math.sin(pt.a + Math.PI / 2) * o, a: pt.a, i, o };
  }

  function nearestOnPath(x, y, p = edit.check.path) {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < p.length; i++) {
      const d = (p[i].x - x) ** 2 + (p[i].y - y) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    const pt = p[best];
    return { i: best, d: Math.sqrt(bestD), side: (x - pt.x) * Math.cos(pt.a + Math.PI / 2) + (y - pt.y) * Math.sin(pt.a + Math.PI / 2) };
  }

  // Which stretch between corners a click lands nearest (straight-line distance is plenty).
  function nearestSegment(x, y) {
    const pts = edit.points;
    let best = -1, bestD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
      const L = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L, 0, 1);
      const d = Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return { i: best, d: bestD };
  }

  // Rules for the pieces, on top of core.js's rules for the road itself. Returns the first
  // problem ({ msg, bad: [points], item: index }) or null.
  function itemIssues(points, p, items) {
    if (!p) return null;
    const n = p.length, rr = radii(p);
    const road = items.map((it, idx) => ({ it, idx, pos: Share.isRoad(it.k) ? itemPos(it, p) : null })).filter(r => r.pos).sort((a, b) => a.pos.i - b.pos.i);
    for (const r of road) {
      if (r.pos.i > n - 22 || r.pos.i < 6) return { msg: 'Keep pieces off the start grid', bad: [r.pos], item: r.idx };
    }
    for (let k = 0; k < road.length - 1; k++) {
      if (road[k + 1].pos.i - road[k].pos.i < 8) return { msg: 'Two road pieces are too close together', bad: [road[k + 1].pos], item: road[k + 1].idx };
    }
    for (const r of road) {
      if (r.it.k !== 'ramp') continue;
      for (let k = -4; k < 45; k++) {
        if (rr[(r.pos.i + k + n) % n] < 140) return { msg: 'A ramp needs a straight after it to land on', bad: [r.pos], item: r.idx };
      }
    }
    return null;
  }

  function refreshEditor(quick = false) {
    edit.check = checkTrack(edit.points);
    edit.issue = edit.check.ok ? itemIssues(edit.points, edit.check.path, edit.items) : null;
    edit.canSave = edit.check.ok && !edit.issue;
    // A start on a sharp bend still works, but the grid looks odd: a tip, not a rule.
    edit.warn = '';
    if (edit.check.path) {
      const p = edit.check.path, n = p.length, rr = radii(p);
      for (let k = -18; k <= 6; k++) if (rr[(k + n) % n] < 70) { edit.warn = 'Tip: put S on a straighter bit for a clean start'; break; }
    }
    if (quick) renderEditTrack(D.THEMES[edit.theme], edit.check.path);
    else renderEditScene();
    $('ed-undo').disabled = !edit.history.length;
    $('ed-delete').disabled = edit.sel < 0;
    $('ed-save').disabled = $('ed-test').disabled = $('ed-share').disabled = !edit.canSave;
    $('ed-theme').textContent = `Theme: ${D.THEMES[edit.theme].name}`;
    $('ed-snap').textContent = `Grid: ${edit.snap ? 'On' : 'Off'}`;
    $('ed-snap').setAttribute('aria-pressed', edit.snap);
    $('ed-prop').textContent = edit.tool === 'prop' ? propName(propKinds()[edit.prop % propKinds().length]) : 'Scenery';
  }
  const propName = k => ({ tyrestack: 'Tyres', snowpine: 'Snowy pine', building: 'Building', flowers: 'Flowers' }[k] || k[0].toUpperCase() + k.slice(1));

  function setTool(tool) {
    if (edit.tool === 'prop' && tool === 'prop') edit.prop = (edit.prop + 1) % propKinds().length;
    edit.tool = tool;
    document.querySelectorAll('#editor [data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === tool));
    if (edit.check) refreshEditor(true);
  }

  function hint(text) {
    edit.hint = { text, t: performance.now() };
    S.sfx.back();
  }

  function remember() {
    edit.history.push({ points: edit.points.map(p => [...p]), items: edit.items.map(i => ({ ...i })) });
    if (edit.history.length > 80) edit.history.shift();
    edit.dirty = true;
  }

  function toWorld(e) {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left - (cw / 2 - cam.x * cam.z)) / cam.z;
    const y = (e.clientY - r.top - (ch / 2 - cam.y * cam.z)) / cam.z;
    return [clamp(x, 8, W - 8), clamp(y, 8, H - 8)];
  }

  // What's under the pointer: a corner, or an item (road pieces when `road`, props when not).
  function hitTest(x, y, { corners = true, road = true, props = true } = {}) {
    const reach = Math.max(14, 18 / cam.z);
    let corner = -1, item = -1, best = Infinity;
    if (corners) edit.points.forEach((p, i) => {
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < reach && d < best) { corner = i; best = d; }
    });
    edit.items.forEach((it, i) => {
      if (Share.isRoad(it.k) ? !road : !props) return;
      const pos = itemPos(it);
      if (!pos) return;
      const d = Math.hypot(pos.x - x, pos.y - y);
      if (d < (Share.isRoad(it.k) ? 22 : 14) && d < best) { item = i; corner = -1; best = d; }
    });
    return { corner, item };
  }

  canvas.addEventListener('contextmenu', e => { if (state === 'edit') e.preventDefault(); });
  canvas.addEventListener('pointerdown', e => {
    if (state !== 'edit' || !$('overlay').hidden) return;
    e.preventDefault();
    const [x, y] = toWorld(e);
    const tool = e.button === 2 ? 'erase' : edit.tool;
    const p = edit.check.path;
    remember();
    let keep = true;
    if (tool === 'erase') {
      const hit = hitTest(x, y);
      if (hit.item >= 0) edit.items.splice(hit.item, 1);
      else if (hit.corner >= 0) {
        edit.points.splice(hit.corner, 1);
        edit.sel = Math.min(edit.sel, edit.points.length - 1);
      } else keep = false;
      if (keep) Arcade.tone({ freq: 300, to: 160, dur: 0.08, type: 'square', vol: 0.03 });
    } else if (tool === 'road') {
      const hit = hitTest(x, y, { road: false, props: false });
      if (hit.corner >= 0) {
        edit.sel = edit.drag = hit.corner;
        edit.moved = false;
        canvas.setPointerCapture(e.pointerId);
        keep = false; // only a move is worth an undo step (pointerup decides)
        edit.history.push(edit.history.pop());
      } else if (edit.points.length < MAX_CORNERS) {
        // On the road: split that stretch. In the open: carry on from the selected corner.
        let at = edit.sel;
        if (p && edit.points.length >= 3) {
          const seg = nearestSegment(x, y);
          if (nearestOnPath(x, y).d < TRACK_W / 2 + 6) at = seg.i;
        }
        edit.points.splice(at + 1, 0, snapPt(x, y));
        edit.sel = at + 1;
        edit.drag = edit.sel;  // keep holding to place it exactly
        edit.moved = true;
        canvas.setPointerCapture(e.pointerId);
        S.sfx.tick();
      } else {
        keep = false;
        hint(`That's the most corners a track can have (${MAX_CORNERS})`);
      }
    } else if (tool === 'prop') {
      const hit = hitTest(x, y, { corners: false, road: false });
      if (hit.item >= 0) {
        edit.dragItem = hit.item;
        edit.moved = false;
        canvas.setPointerCapture(e.pointerId);
      } else if (p && nearestOnPath(x, y).d < TRACK_W / 2 + 8) {
        keep = false;
        hint('Scenery goes on the grass, not the road');
      } else if (edit.items.filter(i => !Share.isRoad(i.k)).length >= MAX_PROPS) {
        keep = false;
        hint(`That's plenty of scenery (${MAX_PROPS} max)`);
      } else {
        const kinds = propKinds();
        edit.items.push({ k: kinds[edit.prop % kinds.length], x: Math.round(x), y: Math.round(y) });
        edit.dragItem = edit.items.length - 1;
        edit.moved = true;
        canvas.setPointerCapture(e.pointerId);
        Arcade.tone({ freq: 520, to: 700, dur: 0.06, type: 'triangle', vol: 0.03 });
      }
    } else {
      // Road pieces: boost pads, ramps, checkpoints.
      const hit = hitTest(x, y, { corners: false, props: false });
      const near = p ? nearestOnPath(x, y) : null;
      if (hit.item >= 0) {
        edit.dragItem = hit.item;
        edit.moved = false;
        canvas.setPointerCapture(e.pointerId);
      } else if (!near || near.d > TRACK_W / 2 + 24) {
        keep = false;
        hint(p ? 'Click on the road to place it' : 'Draw a road first (Road tool)');
      } else if (edit.items.filter(i => Share.isRoad(i.k)).length >= MAX_ROAD_ITEMS) {
        keep = false;
        hint(`That's the most road pieces a track can have (${MAX_ROAD_ITEMS})`);
      } else {
        edit.items.push({ k: tool, u: near.i / p.length, o: tool === 'boost' ? clamp(near.side / (TRACK_W / 2), -0.55, 0.55) : 0 });
        edit.dragItem = edit.items.length - 1;
        edit.moved = true;
        canvas.setPointerCapture(e.pointerId);
        Arcade.tone({ freq: tool === 'boost' ? 600 : 440, to: tool === 'boost' ? 1000 : 660, dur: 0.08, type: 'triangle', vol: 0.04 });
      }
    }
    if (!keep && edit.drag < 0 && edit.dragItem < 0) edit.history.pop();
    refreshEditor(edit.drag >= 0 || edit.dragItem >= 0);
  });
  canvas.addEventListener('pointermove', e => {
    if (!edit || state !== 'edit') return;
    const [x, y] = toWorld(e);
    edit.hover = { x, y };
    if (edit.drag >= 0) {
      const np = snapPt(x, y);
      if (np[0] !== edit.points[edit.drag][0] || np[1] !== edit.points[edit.drag][1]) {
        edit.points[edit.drag] = np;
        edit.moved = true;
        refreshEditor(true);
      }
    } else if (edit.dragItem >= 0) {
      const it = edit.items[edit.dragItem];
      if (Share.isRoad(it.k)) {
        const p = edit.check.path;
        if (!p) return;
        const near = nearestOnPath(x, y);
        it.u = near.i / p.length;
        if (it.k === 'boost') it.o = clamp(near.side / (TRACK_W / 2), -0.55, 0.55);
      } else {
        it.x = Math.round(x);
        it.y = Math.round(y);
      }
      edit.moved = true;
      refreshEditor(true);
    }
  });
  canvas.addEventListener('pointerleave', () => { if (edit) edit.hover = null; });
  for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, () => {
    if (!edit || (edit.drag < 0 && edit.dragItem < 0)) return;
    if (!edit.moved) edit.history.pop(); // just selecting isn't worth an undo step
    // Scenery dropped onto the road goes back to the grass (or away, if it was new).
    if (edit.dragItem >= 0) {
      const it = edit.items[edit.dragItem];
      if (!Share.isRoad(it.k) && edit.check.path && nearestOnPath(it.x, it.y).d < TRACK_W / 2 + 8) {
        edit.items.splice(edit.dragItem, 1);
        hint('Scenery can\'t go on the road');
      }
    }
    edit.drag = -1;
    edit.dragItem = -1;
    refreshEditor();
  });

  function deleteCorner() {
    if (edit.sel < 0) return;
    remember();
    edit.points.splice(edit.sel, 1);
    edit.sel = Math.min(edit.sel, edit.points.length) - 1;
    if (edit.sel < 0 && edit.points.length) edit.sel = edit.points.length - 1;
    refreshEditor();
  }

  function undo() {
    if (!edit.history.length) return;
    const h = edit.history.pop();
    edit.points = h.points;
    edit.items = h.items;
    edit.sel = Math.min(edit.sel, edit.points.length - 1);
    refreshEditor();
  }

  // A random track: corners round a wobbly ring, the start on the middle of the longest
  // straight, then a few pieces and props. Retries until the road rules pass.
  function randomLayout() {
    for (let tries = 0; tries < 400; tries++) {
      const n = 6 + Math.floor(Math.random() * 6);
      const rot = Math.random() * Math.PI * 2;
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = rot + (i / n) * Math.PI * 2 + Arcade.rand(-0.22, 0.22);
        const r = Arcade.rand(0.45, 1);
        pts.push(snapPt(400 + Math.cos(a) * 320 * r, 280 + Math.sin(a) * 210 * r, true));
      }
      let li = 0, ld = 0;
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % n], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d > ld) { ld = d; li = i; }
      });
      const a = pts[li], b = pts[(li + 1) % n];
      let ordered = [snapPt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, true), ...pts.slice(li + 1), ...pts.slice(0, li + 1)];
      if (Math.random() < 0.5) ordered = [ordered[0], ...ordered.slice(1).reverse()];
      const check = checkTrack(ordered);
      if (check.ok) return { points: ordered, path: check.path };
    }
    return null;
  }

  function randomItems(points, p) {
    const n = p.length, rr = radii(p);
    const straight = (i, len) => { for (let k = -4; k < len; k++) if (rr[(i + k + n) % n] < 160) return false; return true; };
    const spots = [];
    for (let i = 24; i < n - 40; i += 3) if (straight(i, 45)) spots.push(i);
    const items = [];
    if (spots.length) items.push({ k: 'ramp', u: Arcade.pick(spots) / n, o: 0 });
    for (let k = 0; k < 2; k++) {
      const i = 24 + Math.floor(Math.random() * (n - 60));
      if (rr[i] > 150) items.push({ k: 'boost', u: i / n, o: Arcade.rand(-0.35, 0.35) });
    }
    for (const f of [0.25, 0.5, 0.75]) items.push({ k: 'cp', u: f, o: 0 });
    const kinds = [...new Set(D.THEMES[edit.theme].scenery), ...EXTRA_PROPS];
    for (let tries = 0, placed = 0; tries < 80 && placed < 6; tries++) {
      const x = Arcade.rand(30, W - 30), y = Arcade.rand(30, H - 30);
      if (nearestOnPath(x, y, p).d < TRACK_W / 2 + 26) continue;
      items.push({ k: Arcade.pick(kinds), x: Math.round(x), y: Math.round(y) });
      placed++;
    }
    // Drop whatever breaks a rule until the rest is fine.
    for (let k = 0; k < 12; k++) {
      const bad = itemIssues(points, p, items);
      if (!bad) break;
      items.splice(bad.item, 1);
    }
    return items;
  }

  function surprise(undoable = true) {
    const lay = randomLayout();
    if (!lay) return hint('Couldn\'t make one. Try again!');
    if (undoable) remember();
    edit.theme = Math.floor(Math.random() * D.THEMES.length);
    edit.points = lay.points;
    edit.items = randomItems(lay.points, lay.path);
    edit.sel = edit.points.length - 1;
    edit.name = edit.id ? edit.name : Arcade.pick(['Twisty', 'Turbo', 'Pocket', 'Zigzag', 'Comet', 'Rocket', 'Lucky', 'Wild']) + ' ' + Arcade.pick(['Loop', 'Ring', 'Run', 'Raceway', 'Circuit', 'Dash', 'Speedway']);
    if (undoable) {
      Arcade.tone({ freq: 400, to: 1200, dur: 0.18, type: 'triangle', vol: 0.05 });
      refreshEditor();
    }
  }

  function editedTrack() {
    return { name: edit.name, theme: D.THEMES[edit.theme].id, points: edit.points.map(p => [...p]), items: cleanItems(edit.items) };
  }

  function testDrive() {
    if (!edit.canSave) return hint(edit.check.ok ? edit.issue.msg : edit.check.msg);
    testEdit = edit;
    canvas.style.touchAction = '';
    startRace({ mode: 'trial', track: { ...editedTrack(), id: 'test', name: edit.name || 'Test drive', custom: true, test: true }, laps: 3, level: menuLevel });
    banner('TEST DRIVE', 'Esc to pause · back to the editor any time');
  }

  const tools = {
    'ed-undo': undo,
    'ed-delete': deleteCorner,
    'ed-reverse': () => {
      if (edit.points.length < 2) return;
      remember();
      // Keep the first corner as the start line, but drive the other way round. Road pieces
      // stay put on the road.
      const before = edit.check.path;
      const pos = before ? edit.items.map(it => (Share.isRoad(it.k) ? itemPos(it, before) : null)) : [];
      edit.points = [edit.points[0], ...edit.points.slice(1).reverse()];
      edit.sel = edit.sel > 0 ? edit.points.length - edit.sel : edit.sel;
      const after = checkTrack(edit.points).path;
      if (after) edit.items.forEach((it, i) => {
        if (!pos[i]) return;
        const near = nearestOnPath(pos[i].x, pos[i].y, after);
        it.u = near.i / after.length;
        if (it.k === 'boost') it.o = -it.o;
      });
      refreshEditor();
    },
    'ed-snap': () => {
      edit.snap = !edit.snap;
      Arcade.save('racer:edsnap', edit.snap);
      refreshEditor(true);
    },
    'ed-theme': () => {
      edit.theme = (edit.theme + 1) % D.THEMES.length;
      edit.prop = 0;
      refreshEditor();
    },
    'ed-random': () => surprise(true),
    'ed-clear': () => {
      if (!edit.points.length && !edit.items.length) return;
      remember();
      edit.points = [];
      edit.items = [];
      edit.sel = -1;
      refreshEditor();
    },
    'ed-test': testDrive,
    'ed-share': () => {
      if (!edit.canSave) return;
      showCode(`Track code · ${esc(edit.name)}`, Share.encodeTrack(editedTrack()), `Friends paste this into <b>Play a code</b> to race it.${edit.dirty || !edit.id ? ' Save it too, so you can race it later.' : ''}`);
    },
    'ed-save': () => { if (edit.canSave) askName(); },
    'ed-exit': () => {
      if (edit.dirty && !confirm('Leave without saving your changes?')) return;
      closeEditor();
    },
  };
  for (const [id, fn] of Object.entries(tools)) {
    $(id).addEventListener('click', () => {
      $(id).blur();
      if (state === 'edit' && $('overlay').hidden) fn();
    });
  }
  document.querySelectorAll('#editor [data-tool]').forEach(b => b.addEventListener('click', () => {
    b.blur();
    if (state !== 'edit') return;
    S.sfx.tick();
    setTool(b.dataset.tool);
  }));

  function askName(error = '') {
    ui.show({
      title: edit.id ? 'Save changes' : 'Name your track',
      html: `<div class="menu"><input class="field" id="track-name" maxlength="24" autocomplete="off" aria-label="Track name" value="${esc(edit.name)}"></div>
        <p class="error">${esc(error)}</p>
        ${edit.id ? '<p class="muted-note">If the layout changed, saving clears this track\'s best times and ghosts.</p>' : ''}`,
      button: 'Save track',
      onAction: saveTrack,
      onRender: panel => {
        const input = panel.querySelector('#track-name');
        input.focus();
        input.select();
        input.addEventListener('keydown', e => { if (e.key === 'Enter') saveTrack(); });
        panel.insertAdjacentHTML('beforeend', '<div class="menu" style="margin-top:8px"><button class="btn secondary" type="button" data-back>Keep editing</button></div>');
        panel.querySelector('[data-back]').addEventListener('click', () => {
          edit.name = input.value;
          ui.hide();
        });
      },
    });
  }

  function saveTrack() {
    const raw = $('track-name').value.trim();
    if (!raw) return askName('Give your track a name.');
    const res = typeof Filter !== 'undefined' ? Filter.check(raw, 24) : { text: raw };
    if (res.error || !res.text) return askName(res.error || 'Give your track a name.');
    const stored = Arcade.load('tracks', []);
    const t = { id: edit.id || 'custom-' + Date.now().toString(36), ...editedTrack(), name: res.text };
    const at = stored.findIndex(s => s.id === t.id);
    if (at >= 0) {
      if (Share.trackSig(layoutOf(stored[at])) !== Share.trackSig(t)) forgetRecords(t.id);
      t.by = stored[at].by || '';
      stored[at] = t;
    } else {
      stored.push(t);
    }
    Arcade.save('tracks', stored);
    edit.dirty = false;
    ui.hide();
    closeEditor();
    Arcade.toast('Track saved', `${t.name} · share it from the builder`);
  }

  function drawEditor() {
    updateCamera(0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0d12';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(worldMatrix());
    ctx.drawImage(editLayer, 0, 0, W, H);
    const { points, sel, check, tool } = edit;
    const now = performance.now();

    // Snap grid: faint lines every grid step.
    if (edit.snap && tool === 'road') {
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 1 / cam.z;
      ctx.beginPath();
      for (let x = GRID; x < W; x += GRID) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let y = GRID; y < H; y += GRID) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
    }

    // Driving direction, shown as chevrons along the road.
    if (check.path) {
      const p = check.path;
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      for (let i = Math.floor(p.length / 16); i < p.length; i += Math.max(1, Math.floor(p.length / 8))) {
        ctx.save();
        ctx.translate(p[i].x, p[i].y);
        ctx.rotate(p[i].a);
        ctx.beginPath();
        ctx.moveTo(8, 0);
        ctx.lineTo(-6, -8);
        ctx.lineTo(-2, 0);
        ctx.lineTo(-6, 8);
        ctx.fill();
        ctx.restore();
      }
    }

    // Pieces and props, live so they can be dragged.
    const th = D.THEMES[edit.theme];
    edit.items.forEach((it, i) => {
      const pos = itemPos(it);
      if (!pos) return;
      if (Share.isRoad(it.k)) A.drawPiece(ctx, { k: it.k, x: pos.x, y: pos.y, a: pos.a }, th.night);
      else A.drawProp(ctx, { kind: it.k, x: pos.x, y: pos.y, s: 1, r: (i * 1.7) % 6.28, hue: (i * 0.37) % 1 }, th);
      if (i === edit.dragItem) {
        ctx.strokeStyle = '#ffc53d';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, Share.isRoad(it.k) ? 24 : 15, 0, Math.PI * 2);
        ctx.stroke();
      }
    });

    // Trouble spots, filled as one shape so overlapping marks don't stack up darker.
    const bad = [...check.bad, ...(edit.issue ? edit.issue.bad : [])];
    ctx.fillStyle = `rgba(255,60,60,${0.32 + 0.12 * Math.sin(now / 160)})`;
    ctx.beginPath();
    for (const b of bad) {
      ctx.moveTo(b.x + 26, b.y);
      ctx.arc(b.x, b.y, 26, 0, Math.PI * 2);
    }
    ctx.fill();

    // Corners: bold with the Road tool, faded with the others so pieces are easy to see.
    const roadTool = tool === 'road' || tool === 'erase';
    ctx.globalAlpha = roadTool ? 1 : 0.45;
    if (points.length > 1) {
      ctx.lineWidth = 1.5;
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        ctx.strokeStyle = i === sel && roadTool ? 'rgba(255,197,61,0.9)' : 'rgba(255,255,255,0.35)';
        ctx.setLineDash(i === sel && roadTool ? [6, 6] : []);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    points.forEach((p, i) => {
      ctx.fillStyle = i === 0 ? '#3ddc84' : i === sel && roadTool ? '#ffc53d' : '#fff';
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p[0], p[1], i === 0 ? 12 : 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#111';
      ctx.fillText(i === 0 ? 'S' : i + 1, p[0], p[1] + 0.5);
    });
    if (points.length && roadTool) tag('START', points[0][0], points[0][1] - 20, '#3ddc84');
    ctx.globalAlpha = 1;

    // What a click would do right now.
    const hv = edit.hover;
    if (hv && edit.drag < 0 && edit.dragItem < 0 && $('overlay').hidden) {
      ctx.globalAlpha = 0.6;
      if (tool === 'road' && points.length < MAX_CORNERS && hitTest(hv.x, hv.y, { road: false, props: false }).corner < 0) {
        const [sx, sy] = snapPt(hv.x, hv.y);
        ctx.fillStyle = '#ffc53d';
        ctx.beginPath();
        ctx.arc(sx, sy, 7, 0, Math.PI * 2);
        ctx.fill();
      } else if (['boost', 'ramp', 'cp'].includes(tool) && check.path) {
        const near = nearestOnPath(hv.x, hv.y);
        if (near.d < TRACK_W / 2 + 24) {
          const pos = itemPos({ k: tool, u: near.i / check.path.length, o: tool === 'boost' ? clamp(near.side / (TRACK_W / 2), -0.55, 0.55) : 0 });
          A.drawPiece(ctx, { k: tool, x: pos.x, y: pos.y, a: pos.a }, th.night);
        }
      } else if (tool === 'prop') {
        const kinds = propKinds();
        A.drawProp(ctx, { kind: kinds[edit.prop % kinds.length], x: hv.x, y: hv.y, s: 1, r: 0, hue: 0.5 }, th);
      } else if (tool === 'erase') {
        ctx.strokeStyle = '#ff5d5d';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hv.x, hv.y, 12, 0, Math.PI * 2);
        ctx.moveTo(hv.x - 6, hv.y - 6); ctx.lineTo(hv.x + 6, hv.y + 6);
        ctx.moveTo(hv.x + 6, hv.y - 6); ctx.lineTo(hv.x - 6, hv.y + 6);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Status pill (checklist or the first problem) and tool help, in screen space.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const fresh = edit.hint && now - edit.hint.t < 1800;
    const pcs = edit.items.filter(i => Share.isRoad(i.k)).length;
    const msg = fresh ? edit.hint.text
      : !check.ok ? check.msg
      : edit.issue ? edit.issue.msg
      : `✓ Loop closed  ✓ Start line  ✓ ${Math.round(check.length)} px lap${pcs ? `  ✓ ${pcs} piece${pcs > 1 ? 's' : ''}` : ''}  ·  Test drive or save it`;
    const good = !fresh && edit.canSave;
    ctx.font = '700 13px system-ui, sans-serif';
    const w = Math.min(cw - 16, ctx.measureText(msg).width + 28);
    ctx.fillStyle = 'rgba(14,16,20,0.88)';
    ctx.beginPath();
    ctx.roundRect(cw / 2 - w / 2, 10, w, 30, 15);
    ctx.fill();
    ctx.fillStyle = good ? '#3ddc84' : fresh ? '#ffc53d' : check.ok || points.length < 3 ? '#fff' : '#ff8080';
    ctx.fillText(msg, cw / 2, 25.5, w - 16);
    const sub = edit.warn && good ? edit.warn : TOOL_HELP[tool];
    ctx.font = '600 11.5px system-ui, sans-serif';
    const w2 = Math.min(cw - 16, ctx.measureText(sub).width + 20);
    ctx.fillStyle = 'rgba(14,16,20,0.7)';
    ctx.beginPath();
    ctx.roundRect(cw / 2 - w2 / 2, ch - 32, w2, 24, 12);
    ctx.fill();
    ctx.fillStyle = edit.warn && good ? '#ffc53d' : 'rgba(255,255,255,0.8)';
    ctx.fillText(sub, cw / 2, ch - 19.5, w2 - 12);
    ctx.textBaseline = 'alphabetic';
  }

  // ---------- Play a code ----------

  const RIVAL_CARDS = 'racer:rivalCards';
  const rivalCards = () => Arcade.load(RIVAL_CARDS, {});

  // Your name, friend code and best lap on every built-in track, as one code.
  function myCardCode() {
    const me = Arcade.profile();
    const times = {};
    for (const t of D.ALL_TRACKS) {
      const lap = Arcade.load(lapKey(t.id), null);
      if (lap) times[t.id] = lap;
    }
    return { code: Share.encodeCard({ name: me.name, id: Online.enabled ? me.id : '', times }), count: Object.keys(times).length };
  }
  function shareMyCard(back) {
    const { code, count } = myCardCode();
    showCode('Your rival card', code, `Your name and ${count} best lap${count === 1 ? '' : 's'}. Friends paste it into <b>Rivals</b> or <b>Play a code</b> to compare times. Send a fresh one when you set new records.`, back);
  }

  function addRivalCard(code) {
    const c = Share.decodeCard(code, D.ALL_TRACKS.map(t => t.id));
    const me = Arcade.profile();
    if (c.id && c.id === me.id) throw new Error('That\'s your own rival card!');
    const name = safeName(c.name, 'Rival');
    const idOk = c.id && typeof Friends !== 'undefined' && Friends.ID_RE.test(c.id);
    const key = idOk ? c.id : 'card-' + Share.hash(name).toString(36);
    const cards = rivalCards();
    cards[key] = { name, times: c.times, id: idOk ? c.id : '', t: Date.now() };
    Arcade.save(RIVAL_CARDS, cards);
    if (idOk && Online.enabled && !Friends.get(c.id)) Friends.add(c.id, name);
    rivalCache.delete(key);
    return { key, name, count: Object.keys(c.times).length };
  }

  // Reads any kind of code and shows what it holds, with buttons to use it.
  function readCode(text, out) {
    const code = Share.clean(text);
    const kind = Share.detect(code);
    const fail = msg => { out.innerHTML = `<p class="error">${esc(msg)}</p>`; };
    if (!code) return fail('');
    if (!kind) {
      if (typeof Friends !== 'undefined' && Friends.ID_RE.test(code)) {
        if (!Friends.add(code, '')) return fail('That friend code didn\'t work.');
        out.innerHTML = '<p class="ok-note">Friend added. Their online best laps show up in Rivals.</p><div class="menu"><button class="btn" type="button" data-go-rivals>See rivals</button></div>';
        return out.querySelector('[data-go-rivals]').addEventListener('click', () => go('rivals'));
      }
      return fail('That doesn\'t look like a Pocket Racer code. Codes start with PRT1, PRG1 or PRR1.');
    }
    try {
      if (kind === 'track') {
        const lay = Share.decodeTrack(code);
        const check = checkTrack(lay.points);
        if (!check.ok) throw new Error(`That track can't be raced: ${check.msg.toLowerCase()}.`);
        const have = findBySig(Share.trackSig(lay));
        const t = have || importTrack(lay);
        const pcs = (t.items || []).filter(i => Share.isRoad(i.k)).length;
        out.innerHTML = `<div class="code-result"><canvas data-prev></canvas><div><p class="kind">🛣️ Track${have ? ' · already in your tracks' : ' · added to your tracks'}</p><h3>${esc(t.name)}</h3><p class="muted-note">${D.themeOf(t).name} · ${t.points.length} corners${pcs ? ` · ${pcs} road pieces` : ''}</p>
          <div class="filters"><button class="chip" type="button" data-act="race" aria-pressed="true">🏁 Race rivals</button><button class="chip" type="button" data-act="trial">⏱️ Time trial</button><button class="chip" type="button" data-act="edit">Open in builder</button></div></div></div>`;
        drawThumb(out.querySelector('[data-prev]'), t);
        out.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => {
          if (b.dataset.act === 'race') startRace({ mode: 'quick', track: t, laps: quickPick.laps, level: menuLevel });
          else if (b.dataset.act === 'trial') { quickPick.trackId = t.id; go('trial'); }
          else openEditor(t);
        }));
      } else if (kind === 'ghost') {
        const { track: t, entry, older } = importGhost(code);
        const mine = Arcade.load(lapGhostKey(t.id), null);
        const diff = mine ? mine.time - entry.time : null;
        out.innerHTML = `<div class="code-result"><canvas data-prev></canvas><div><p class="kind">👻 Ghost lap${older ? ' · you already had a faster one from them' : ''}</p><h3>${esc(entry.name)} · ${fmt(entry.time)}</h3><p class="muted-note">${esc(t.name)} · your best lap ${mine ? `${fmt(mine.time)} (${diff > 0 ? `${diff.toFixed(2)}s slower` : `${(-diff).toFixed(2)}s faster`})` : 'not set yet'}</p>
          <div class="menu"><button class="btn" type="button" data-race-ghost>Race ${esc(entry.name)}'s ghost</button></div></div></div>`;
        drawThumb(out.querySelector('[data-prev]'), t);
        out.querySelector('[data-race-ghost]').addEventListener('click', () => {
          ghostPick = 'code:' + entry.key;
          Arcade.save('racer:ghostPick', ghostPick);
          quickPick.trackId = t.id;
          startRace({ mode: 'trial', track: t, laps: 3, level: menuLevel });
        });
      } else {
        const r = addRivalCard(code);
        rivalPick = r.key;
        out.innerHTML = `<p class="ok-note">${esc(r.name)} is now one of your rivals (${r.count} lap time${r.count === 1 ? '' : 's'}).</p><div class="menu"><button class="btn" type="button" data-go-rivals>Compare times</button></div>`;
        out.querySelector('[data-go-rivals]').addEventListener('click', () => go('rivals'));
      }
      S.sfx.select();
    } catch (e) {
      fail(e.message || 'That code didn\'t work.');
    }
  }

  function codesView() {
    const all = [...D.ALL_TRACKS, ...customTracks()];
    const laps = all.map(t => ({ t, g: Arcade.load(lapGhostKey(t.id), null) })).filter(x => x.g);
    const mine = customTracks();
    return {
      html: `${head('Play a code', 'Paste a code from a friend: a track, a ghost lap or a rival card.', 'builder')}
        <div class="codes">
          <div class="card code-in">
            <div class="row"><input class="field" id="code-in" placeholder="Paste a code here (PRT1… PRG1… PRR1…)" autocomplete="off" spellcheck="false" aria-label="Code"><button class="btn" type="button" data-load>Load</button></div>
            <div data-result><p class="muted-note">Track codes add the track to your builder. Ghost codes let you race a friend's best lap. Rival cards put their times next to yours.</p></div>
          </div>
          <div class="card code-out">
            <p class="section-title" style="margin-top:0">Share yours</p>
            <button class="btn secondary wide-btn" type="button" data-card>👥 My rival card</button>
            <p class="section-title">Your best laps</p>
            ${laps.length ? `<div class="code-rows">${laps.map(({ t, g }) => `<button class="rec-row" type="button" data-lap="${esc(t.id)}"><canvas data-thumb="${esc(t.id)}"></canvas><span><b>${esc(t.name)}</b><small>Ghost lap · tap to share</small></span><span class="t">${fmt(g.time)}</span></button>`).join('')}</div>` : '<p class="muted-note">Drive a lap without pressing boost and it\'s saved as a ghost you can share.</p>'}
            ${mine.length ? `<p class="section-title">Your tracks</p><div class="code-rows">${mine.map(t => `<button class="rec-row" type="button" data-trk="${esc(t.id)}"><canvas data-thumb="${esc(t.id)}"></canvas><span><b>${esc(t.name)}</b><small>Track code · tap to share</small></span><span class="t">📤</span></button>`).join('')}</div>` : ''}
          </div>
        </div>`,
      wire: el => {
        const input = el.querySelector('#code-in'), out = el.querySelector('[data-result]');
        const load = () => readCode(input.value, out);
        el.querySelector('[data-load]').addEventListener('click', load);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.stopPropagation(); load(); } });
        input.addEventListener('paste', () => setTimeout(load, 0));
        el.querySelector('[data-card]').addEventListener('click', () => shareMyCard());
        el.querySelectorAll('[data-lap]').forEach(b => b.addEventListener('click', () => shareLapGhost(findTrack(b.dataset.lap))));
        el.querySelectorAll('[data-trk]').forEach(b => b.addEventListener('click', () => {
          const t = findTrack(b.dataset.trk);
          showCode(`Track code · ${esc(t.name)}`, Share.encodeTrack(layoutOf(t)), 'Friends paste this into <b>Play a code</b> to race your track.');
        }));
        input.focus();
      },
    };
  }

  // ---------- Rivals ----------

  // Rivals are your arcade friends (their best laps come from the online leaderboards) and
  // anyone whose rival card you pasted (works with no internet). Pick one to go track by track.
  let rivalPick = null, rivalFilter = 'all';
  const rivalCache = new Map(); // key -> { t, times }

  function rivalList() {
    const cards = rivalCards();
    const list = [];
    const friends = Online.enabled && typeof Friends !== 'undefined' ? Friends.all() : [];
    for (const f of friends) list.push({ key: f.id, name: Friends.short(f.id, f.name) || cards[f.id]?.name || 'Friend', online: true, card: cards[f.id] || null });
    for (const [key, c] of Object.entries(cards)) if (!list.some(r => r.key === key)) list.push({ key, name: c.name, online: false, card: c });
    return list;
  }

  // A rival's best lap per track: from their card, improved by the online boards for friends.
  async function rivalTimes(r) {
    const hit = rivalCache.get(r.key);
    if (hit && Date.now() - hit.t < 180000) return hit.times;
    const times = { ...(r.card?.times || {}) };
    if (r.online) {
      const queue = [...D.ALL_TRACKS];
      const worker = async () => {
        for (let t = queue.shift(); t; t = queue.shift()) {
          const v = await Online.get(`scores/${lapBoard(t.id)}/${r.key}/score`).catch(() => null);
          if (typeof v === 'number' && v > 0) {
            const s = fromScore(v);
            if (s > 0 && (!times[t.id] || s < times[t.id])) times[t.id] = s;
          }
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));
    }
    rivalCache.set(r.key, { t: Date.now(), times });
    return times;
  }

  const rivalSkin = r => D.SKINS[Share.hash(r.key) % D.SKINS.length];
  const ago = t => {
    const d = (Date.now() - t) / 86400000;
    return d < 1 ? 'today' : d < 2 ? 'yesterday' : `${Math.floor(d)} days ago`;
  };

  function rivalsView() {
    const list = rivalList();
    if (!list.some(r => r.key === rivalPick)) rivalPick = list[0]?.key || null;
    const items = list.map(r => `<button class="rival-row" type="button" data-rival="${esc(r.key)}" aria-pressed="${r.key === rivalPick}">
        <i class="avatar" style="--c:${rivalSkin(r).paint}">${esc((r.name || '?')[0].toUpperCase())}</i>
        <span><b>${esc(r.name)}</b><small>${r.online ? '★ Arcade friend' : `Rival card · ${ago(r.card.t)}`}</small></span>
        <span class="tally" data-tally="${esc(r.key)}"></span>
      </button>`).join('');
    return {
      html: `${head('Rivals', 'Who owns each track? Beat their lap, then send them your ghost.')}
        <div class="rivals">
          <div class="card rival-side">
            ${list.length ? `<div class="rival-list">${items}</div>` : `<div class="rival-empty"><span>👥</span><p>No rivals yet. Paste a friend's rival card below${Online.enabled ? ', or their friend code from their profile' : ''}.</p></div>`}
            <p class="section-title">Add a rival</p>
            <div class="row"><input class="field" id="rival-in" placeholder="${Online.enabled ? 'Rival card or friend code' : 'Paste a rival card (PRR1…)'}" autocomplete="off" spellcheck="false" aria-label="Rival card or friend code"><button class="btn" type="button" data-add>Add</button></div>
            <div data-add-out></div>
            <p class="section-title">Your rival card</p>
            <button class="btn secondary wide-btn" type="button" data-mycard>📤 Share my rival card</button>
            <p class="muted-note">It carries your name and best lap on every track.</p>
          </div>
          <div class="card rival-board" data-board></div>
        </div>`,
      wire: el => {
        const input = el.querySelector('#rival-in'), out = el.querySelector('[data-add-out]');
        const add = () => {
          const code = Share.clean(input.value);
          if (!code) return;
          if (Share.detect(code) === 'card' || (!Share.detect(code) && typeof Friends !== 'undefined' && Friends.ID_RE.test(code))) {
            try {
              if (Share.detect(code) === 'card') rivalPick = addRivalCard(code).key;
              else if (Friends.add(code, '')) rivalPick = code;
              else throw new Error('That friend code didn\'t work.');
              S.sfx.select();
              go('rivals');
            } catch (e) { out.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
          } else if (Share.detect(code)) {
            out.innerHTML = '<p class="error">That\'s a track or ghost code. Paste it into Play a code instead.</p>';
          } else out.innerHTML = '<p class="error">That isn\'t a rival card or friend code.</p>';
        };
        el.querySelector('[data-add]').addEventListener('click', add);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.stopPropagation(); add(); } });
        el.querySelector('[data-mycard]').addEventListener('click', () => shareMyCard());
        el.querySelectorAll('[data-rival]').forEach(b => b.addEventListener('click', () => {
          rivalPick = b.dataset.rival;
          S.sfx.tick();
          el.querySelectorAll('[data-rival]').forEach(x => x.setAttribute('aria-pressed', x === b));
          showRival(el, list.find(r => r.key === rivalPick));
        }));
        showRival(el, list.find(r => r.key === rivalPick));
        // Fill each rival's head-to-head score in the list as their times arrive.
        for (const r of list) rivalTimes(r).then(times => {
          const slot = el.querySelector(`[data-tally="${CSS.escape(r.key)}"]`);
          if (!slot) return;
          const s = scoreVs(times);
          slot.innerHTML = s.both ? `<b class="${s.me >= s.them ? 'up' : 'down'}">${s.me}–${s.them}</b>` : '';
        }).catch(() => {});
      },
    };
  }

  function scoreVs(times) {
    let me = 0, them = 0, both = 0;
    for (const t of D.ALL_TRACKS) {
      const a = Arcade.load(lapKey(t.id), null), b = times[t.id];
      if (!a || !b) continue;
      both++;
      if (a < b) me++; else if (b < a) them++;
    }
    return { me, them, both };
  }

  function showRival(el, r) {
    const board = el.querySelector('[data-board]');
    if (!r) {
      board.innerHTML = `<div class="rival-empty big"><span>🏁</span><h3>Race your friends without being online together</h3>
        <p>1. Share your rival card and paste theirs.<br>2. See who's faster on every track.<br>3. Beat their lap, then send them your ghost code.</p></div>`;
      return;
    }
    const me = Arcade.profile();
    board.innerHTML = `<div class="vs-head">
        <div class="vs-side"><canvas data-vs="me"></canvas><b>${esc(me.name)}</b><span class="vs-score" data-wins="me">–</span></div>
        <div class="vs-mid">VS</div>
        <div class="vs-side them"><canvas data-vs="them"></canvas><b>${esc(r.name)}</b><span class="vs-score" data-wins="them">–</span></div>
      </div>
      <div class="vs-bar"><i data-bar="me"></i><i data-bar="them"></i></div>
      <div class="filters" style="margin:12px 0 8px">${[['all', 'All tracks'], ['both', 'Both raced'], ['lose', 'Where they lead'], ['win', 'Where you lead']].map(([id, l]) => `<button class="chip" type="button" data-rf="${id}" aria-pressed="${id === rivalFilter}">${l}</button>`).join('')}${r.online ? '' : '<button class="chip danger" type="button" data-forget>Remove rival</button>'}</div>
      <div data-h2h><p class="board-note">${r.online ? 'Loading their lap times…' : ''}</p></div>`;
    staticCar(board.querySelector('[data-vs="me"]'), mySkin());
    staticCar(board.querySelector('[data-vs="them"]'), rivalSkin(r));
    board.querySelector('[data-forget]')?.addEventListener('click', () => {
      if (!confirm(`Remove ${r.name} from your rivals?`)) return;
      const cards = rivalCards();
      delete cards[r.key];
      Arcade.save(RIVAL_CARDS, cards);
      rivalPick = null;
      go('rivals');
    });
    board.querySelectorAll('[data-rf]').forEach(b => b.addEventListener('click', () => {
      rivalFilter = b.dataset.rf;
      S.sfx.tick();
      showRival(el, r);
    }));
    rivalTimes(r).then(times => {
      if (rivalPick !== r.key || !board.isConnected) return;
      const s = scoreVs(times);
      board.querySelector('[data-wins="me"]').textContent = s.me;
      board.querySelector('[data-wins="them"]').textContent = s.them;
      const total = Math.max(1, s.me + s.them);
      board.querySelector('[data-bar="me"]').style.flexGrow = s.me / total || 0.001;
      board.querySelector('[data-bar="them"]').style.flexGrow = s.them / total || 0.001;
      const coded = ghostBox();
      const rows = D.ALL_TRACKS.map(t => {
        const mine = Arcade.load(lapKey(t.id), null), theirs = times[t.id] || null;
        const d = mine && theirs ? mine - theirs : null;
        return { t, mine, theirs, d, ghost: coded.find(g => g.track === t.id && g.name === r.name) };
      }).filter(x => rivalFilter === 'all' || (rivalFilter === 'both' && x.d !== null) || (rivalFilter === 'lose' && x.theirs && (!x.mine || x.d > 0)) || (rivalFilter === 'win' && x.mine && (!x.theirs || x.d < 0)));
      board.querySelector('[data-h2h]').innerHTML = rows.length ? `<div class="h2h">
        <div class="h2h-row head"><span></span><span>Track</span><span>You</span><span>${esc(r.name)}</span><span>Gap</span><span></span></div>
        ${rows.map(x => `<div class="h2h-row ${x.d === null ? '' : x.d < 0 ? 'win' : x.d > 0 ? 'lose' : ''}">
          <canvas data-thumb="${esc(x.t.id)}"></canvas><b>${esc(x.t.name)}</b>
          <span class="t">${fmt(x.mine)}</span><span class="t">${fmt(x.theirs)}</span>
          <span class="t gap-cell">${x.d === null ? '' : `${x.d < 0 ? '−' : '+'}${Math.abs(x.d).toFixed(2)}`}</span>
          <button class="chip" type="button" data-chase="${esc(x.t.id)}">${x.ghost || (r.online && x.theirs) ? '👻 Race ghost' : x.theirs ? '⏱️ Beat it' : '⏱️ Set a time'}</button>
        </div>`).join('')}</div>` : '<p class="board-note">Nothing here yet.</p>';
      board.querySelectorAll('canvas[data-thumb]').forEach(c => drawThumb(c, findTrack(c.dataset.thumb)));
      board.querySelectorAll('[data-chase]').forEach(b => b.addEventListener('click', () => {
        const id = b.dataset.chase;
        const g = coded.find(x => x.track === id && x.name === r.name);
        ghostPick = g ? 'code:' + g.key : r.online && times[id] ? r.key : 'lap';
        Arcade.save('racer:ghostPick', ghostPick);
        quickPick.trackId = id;
        startRace({ mode: 'trial', track: findTrack(id), laps: 3, level: menuLevel });
      }));
    }).catch(() => {
      const slot = board.querySelector('[data-h2h]');
      if (slot) slot.innerHTML = '<p class="board-note">Couldn\'t reach the leaderboards.</p>';
    });
  }

  // ---------- Input ----------

  const KEYMAP = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
  window.addEventListener('pointerdown', e => { lastTouch = e.pointerType === 'touch'; }, true);
  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (state === 'edit') {
      if (!$('overlay').hidden) return;
      if (e.code === 'Delete' || e.code === 'Backspace') deleteCorner();
      if (e.code === 'KeyZ' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); undo(); }
      return;
    }
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state === 'playing') pause();
      else if (state === 'paused') resume();
      return;
    }
    if (e.code === 'KeyC' && state !== 'menu') {
      const next = { auto: 'follow', follow: 'full', full: 'auto' }[camMode];
      setCamMode(next);
      Arcade.toast('Camera', next === 'auto' ? 'Auto' : next === 'follow' ? 'Follow your car' : 'Whole track');
      return;
    }
    // Instant restart on the same track, for speedrunners. Not in online races.
    if (e.code === 'KeyR' && !online() && setup && ['playing', 'paused', 'over'].includes(state)) {
      restart();
      return;
    }
    if (KEYMAP[e.code]) {
      keys[KEYMAP[e.code]] = true;
      lastTouch = false;
      if (KEYMAP[e.code] === 'up') touchGas = false;
      if (state === 'playing') e.preventDefault();
    }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyX') keys.boost = true;
    if (e.code === 'Space' && state === 'playing') { keys.item = true; e.preventDefault(); }
  });
  window.addEventListener('keyup', e => {
    if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyX') keys.boost = false;
    if (e.code === 'Space') keys.item = false;
  });

  // On touch screens the car accelerates on its own; you steer and brake.
  document.querySelectorAll('#pad [data-key]').forEach(el => {
    const key = el.dataset.key;
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      touchGas = true;
      keys[key] = true;
      el.classList.add('on');
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, () => {
      keys[key] = false;
      el.classList.remove('on');
    });
    el.addEventListener('contextmenu', e => e.preventDefault());
  });
  $('pause').addEventListener('click', () => (state === 'paused' ? resume() : pause()));

  Arcade.onBlur(() => {
    for (const k in keys) keys[k] = false;
    pause();
  });

  // ---------- Main loop ----------

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    if (state === 'playing' || state === 'over' || state === 'online-over' || state === 'menu') update(dt);
    if (state === 'edit') drawEditor();
    else draw(dt);
    if (state === 'playing' && player && !player.remote) {
      S.updateCar({ speed: Math.abs(player.v) / TOP_SPEED, gas: player.gas, slide: player.slide, offTrack: player.offTrack });
    }
    for (const s of spinners) s(now);
    requestAnimationFrame(frame);
  }

  resize();
  updateWallet();
  startDemo();
  go('home');
  const invite = Relay.takeInvite();
  if (invite) goOnline('public', invite);
  requestAnimationFrame(frame);
})();
