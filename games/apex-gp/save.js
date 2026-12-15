/* Apex GP save: credits, owned cosmetics, your livery, settings, trophy stats, racing lines,
   time trial records, and the career and championship in progress. Ghost laps are kept in
   localStorage on their own, since they are large and only matter on this device. */
const ApexSave = (() => {
  const D = ApexData;
  const KEY = 'apex:save3';
  const DEFAULT_KEYS = {
    gas: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS'], left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'],
    camera: ['KeyC'], look: ['KeyQ', 'KeyB'], pause: ['KeyP', 'Escape'], full: ['KeyF'],
  };
  const fresh = () => ({
    v: 3,
    credits: 300,
    owned: { patterns: D.PATTERNS.filter(p => !p.cost).map(p => p.id), helmets: D.HELMETS.filter(p => !p.cost).map(p => p.id), stripes: D.STRIPES.filter(p => !p.cost).map(p => p.id), liveries: D.LIVERIES.filter(p => !p.cost).map(p => p.id) },
    livery: { pattern: 'stripe', c: ['#f4f4f4', '#2f6fd6', '#1b1d22'], num: 20 + Math.floor(Math.random() * 70), helmet: { d: 'visor', c: ['#f4f4f4', '#2f6fd6'] }, stripe: null },
    settings: { cam: 'chase', brakeHelp: false, line: true, level: 1, touch: 'buttons', keys: DEFAULT_KEYS, careerLivery: true, sound: true },
    stats: {},
    trophies: {},
    lines: {},
    records: {},
    career: null,
    champ: null,
    quick: { circuit: 'saltmarsh', laps: 5, cond: 'auto', practice: false, quali: true },
  });
  let data = Arcade.load(KEY, null);
  if (!data || data.v !== 3) data = fresh();
  // Fill in anything added since the save was made.
  const f = fresh();
  for (const k of Object.keys(f)) if (data[k] === undefined) data[k] = f[k];
  for (const k of Object.keys(f.settings)) if (data.settings[k] === undefined) data.settings[k] = f.settings[k];
  for (const k of Object.keys(DEFAULT_KEYS)) if (!Array.isArray(data.settings.keys[k])) data.settings.keys[k] = DEFAULT_KEYS[k];

  // Steering help is gone and braking help goes off once. Records set aside by a short-lived
  // handling change come back.
  if (data.physics !== 3) {
    data.settings.brakeHelp = false;
    delete data.settings.steerHelp;
    for (const [k, t] of Object.entries(data.oldRecords || {})) data.records[k] = Math.min(t, data.records[k] ?? t);
    delete data.oldRecords;
    data.physics = 3;
    Arcade.save(KEY, data);
  }

  const commit = () => Arcade.save(KEY, data);

  // Trophy stats. bump('wins'), bump('circuitsRaced', id) for sets, max('bestStreak', n).
  function bump(k, by = 1) {
    if (typeof by === 'string') { (data.stats[k] ||= {})[by] = true; return; }
    data.stats[k] = (data.stats[k] || 0) + by;
  }
  const max = (k, n) => { data.stats[k] = Math.max(data.stats[k] || 0, n); };

  // Award any trophies now earned; returns their names and shows a toast for each.
  function checkTrophies() {
    data.stats.lines = Object.fromEntries(Object.entries(data.lines).filter(([, n]) => n >= 3));
    data.stats.records = data.records;
    const got = [];
    for (const t of D.TROPHIES) {
      if (data.trophies[t.id] || !t.test(data.stats)) continue;
      data.trophies[t.id] = Date.now();
      got.push(t.name);
      Arcade.toast?.('Trophy', t.name);
    }
    if (got.length) commit();
    return got;
  }

  function earn(cr) {
    data.credits += cr;
    bump('creditsEarned', cr);
  }
  function spend(cr) {
    if (data.credits < cr) return false;
    data.credits -= cr;
    return true;
  }

  // Racing lines: three clean laps on a circuit unlock its line.
  const lineUnlocked = id => (data.lines[id] || 0) >= 3;
  function cleanLap(id) {
    data.lines[id] = (data.lines[id] || 0) + 1;
    bump('cleanLaps');
    return data.lines[id] === 3;
  }

  // Ghosts: samples of [dist, x] every 0.1s for your best lap, per circuit and condition.
  const ghostKey = k => `apex:ghost:${k}`;
  function ghost(k) {
    try { return JSON.parse(localStorage.getItem(ghostKey(k)) || 'null'); } catch { return null; }
  }
  function saveGhost(k, g) {
    try { localStorage.setItem(ghostKey(k), JSON.stringify(g)); } catch { /* storage full: no ghost */ }
  }

  return { get data() { return data; }, commit, bump, max, checkTrophies, earn, spend, lineUnlocked, cleanLap, ghost, saveGhost, DEFAULT_KEYS, reset: () => { data = fresh(); commit(); } };
})();
