/* Mimic Mansion: 3D hide and seek with furniture. Mimics (hiders) turn into any prop they aim at
   and try to blend in; Seekers hunt them with a camera flash, and every wrong flash drains the
   battery. Pick a role and play a round against bots: 4 Mimics, 2 Seekers, 30 s to hide, then
   2:30 to seek. In the last 45 s every Mimic gives itself away with a sparkle every 15 s.

   The mansion is six rooms laid out from a fixed seed, so the furniture is always in the same
   place and you can learn what belongs where. All furniture, walls and floors are unlit meshes
   whose colours are baked from face shading and the room's lamps; a disguised Mimic is baked with
   the same function at its own position every time it moves, so it looks exactly like the real
   thing. Seeker bots notice Mimics by "suspicion" that builds faster for moving props, props that
   don't belong in the room, crooked props and props that just taunted.

   Online (party.js): up to 10 players in a room, bots fill it to six. Each player moves their own
   character and streams it; the host's browser runs the clock and the bots. A Seeker's own
   browser decides whether its flash hit a Mimic (what it sees is what counts) and tells the room,
   the same way Zap Arena's tags work. */
(() => {
  const ID = 'mimic-mansion';
  const $ = id => document.getElementById(id);
  const PI = Math.PI, TAU = PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const rnd = (a, b) => a + Math.random() * (b - a);
  function mulberry(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  const NOTICE = 0.05; // suspicion per second for a still, fitting prop in plain view
  const HIDE_T = 30, SEEK_T = 150, HINT_T = 45, HIDERS = 4, SEEKERS = 2;
  const WALL_H = 3.2, WALL_T = 0.3, DOOR_W = 3;
  const BAT_MAX = 100, BAT_WRONG = 16, BAT_MISS = 5, BAT_REGEN = 2.2, FLASH_RANGE = 14;
  const TAUNTS = ['Nothing to see here!', 'I am furniture, obviously.', 'Please ignore the breathing.', "I don't bite. Promise.", "Shhh, the furniture's sleeping.", 'Squeaky. But harmless.', 'Nice try!', 'I saw nothing. Ever.', "Dusty? That's my disguise.", 'Do not inspect my cushions.', "Go away, I'm furniture.", "You're the weird one here.", 'Totally not a Mimic.', 'Definitely just furniture.'];
  const TIPS = [
    'Mimics: pick a prop that belongs in the room. A barrel in the library looks fishy.',
    'Hold still! Moving furniture is the first thing Seekers notice.',
    'Press R to lock your rotation and line up with the furniture around you.',
    'Taunt with F for bonus points, but Seekers hear where it came from.',
    'Seekers: every wrong flash drains your battery. Look before you flash.',
    "Props that weren't there before are the giveaway. Learn the rooms.",
    'Tiny props are sneaky, but big props can blend in near walls.',
    'In the last 45 seconds, Mimics sparkle every 15 seconds. Watch for it!',
  ];
  const DIFFS = [
    { id: 'easy', name: 'Easy', desc: 'Clumsy bots', notice: 0.45, pick: 0.45, align: 0.4, mult: 0.6 },
    { id: 'normal', name: 'Normal', desc: 'Fair game', notice: 0.85, pick: 0.8, align: 0.8, mult: 1 },
    { id: 'hard', name: 'Hard', desc: 'Sharp bots', notice: 1.35, pick: 1, align: 1, mult: 1.5 },
  ];
  const NAMES = ['Pip', 'Bramble', 'Mochi', 'Tansy', 'Biscuit', 'Juniper', 'Pickle', 'Clover', 'Waffles', 'Hazel', 'Sprout', 'Figgy'];
  const HIDER_COLORS = ['#b07cff', '#7ed957', '#ff7ae0', '#2ee6c9', '#ffc53d', '#ff8a3c'];
  const SEEKER_COLORS = ['#4fc3ff', '#ff4f6d', '#ffe66b', '#5b6cff'];

  // ---------- Save ----------
  const PREFS = 'mimicmansion:prefs';
  let prefs = { role: 'hide', diff: 1, sens: 1, ...Arcade.load(PREFS, {}) };
  const savePrefs = () => Arcade.save(PREFS, prefs);
  let diff = DIFFS[prefs.diff] || DIFFS[1];

  // ---------- Renderer ----------
  const view = $('view');
  let renderer = null;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); } catch {}
  if (!renderer) {
    Arcade.overlay($('overlay')).show({ title: 'Mimic Mansion', html: '<p>This game needs WebGL, which this browser has turned off.</p>', button: 'Back to the arcade', onAction: () => { location.href = '../../index.html'; } });
    return;
  }
  let pixelCap = Math.min(devicePixelRatio || 1, 1.25);
  renderer.setPixelRatio(pixelCap);
  view.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x1a1030, 40, 110);
  const camera = new THREE.PerspectiveCamera(66, 1, 0.08, 400);
  function resize() {
    const w = Math.max(200, view.clientWidth), h = Math.max(200, view.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(view);
  resize();
  // Only characters (Mimic blobs, Seekers) are lit; everything else is baked.
  scene.add(new THREE.HemisphereLight(0xc8b8ff, 0x4a3050, 2.0));
  const moonLight = new THREE.DirectionalLight(0xffe8c8, 1.4);
  moonLight.position.set(10, 20, 6);
  scene.add(moonLight);

  const C = new THREE.Color(), V = new THREE.Vector3(), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E3 = new THREE.Euler(), S3 = new THREE.Vector3();
  function canvasTex(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  const glowTex = canvasTex(64, 64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.5)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
  const shadowTex = canvasTex(64, 64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(0,0,0,.5)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });

  // ---------- Prop builders ----------
  // A builder pushes parts (unit geometry + transform + colour) in prop space: origin on the floor
  // at the centre, front facing +z. The same parts are baked into the static mansion mesh or into a
  // Mimic's own mesh, so the two always match.
  const GEO = {
    box: new THREE.BoxGeometry(1, 1, 1).toNonIndexed(),
    sph: new THREE.SphereGeometry(1, 10, 7).toNonIndexed(),
    cyl: {},
    tor: new THREE.TorusGeometry(1, 0.22, 5, 14).toNonIndexed(),
  };
  const cylGeo = (rt, rb, seg) => {
    const k = `${(rt / Math.max(rt, rb)).toFixed(2)},${(rb / Math.max(rt, rb)).toFixed(2)},${seg}`;
    return GEO.cyl[k] ||= new THREE.CylinderGeometry(rt / Math.max(rt, rb), rb / Math.max(rt, rb), 1, seg).toNonIndexed();
  };
  function P() {
    const parts = [];
    const add = (geo, x, y, z, sx, sy, sz, c, rx = 0, ry = 0, rz = 0, glow = false) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
      parts.push({ geo, m, c: new THREE.Color(c), glow });
    };
    return {
      parts,
      box: (w, h, d, x, y, z, c, ry = 0, rx = 0, rz = 0) => add(GEO.box, x, y, z, w, h, d, c, rx, ry, rz),
      cyl: (rt, rb, h, x, y, z, c, seg = 10, rx = 0, rz = 0) => { const r = Math.max(rt, rb); add(cylGeo(rt, rb, seg), x, y, z, r, h, r, c, rx, 0, rz); },
      sph: (r, x, y, z, c, sx = 1, sy = 1, sz = 1, glow = false) => add(GEO.sph, x, y, z, r * sx, r * sy, r * sz, c, 0, 0, 0, glow),
      tor: (R, x, y, z, c, rx = PI / 2, sc = 1) => add(GEO.tor, x, y, z, R, R, R * sc, c, rx, 0, 0),
    };
  }
  const WOOD = '#9a6a42', WOOD_D = '#5e3c28', WOOD_L = '#c89a66', CREAM = '#f3e6cc', METAL = '#8d93a3';
  const BOOKS = ['#c0392b', '#2e86c1', '#27ae60', '#f1c40f', '#8e44ad', '#e67e22', '#16a085', '#d35400'];
  const TYPES = {
    chair: { name: 'Chair', w: 0.6, d: 0.6, h: 1.05, build(p) {
      for (const [x, z] of [[-0.23, -0.23], [0.23, -0.23], [-0.23, 0.23], [0.23, 0.23]]) p.box(0.07, 0.5, 0.07, x, 0.25, z, WOOD_D);
      p.box(0.58, 0.08, 0.58, 0, 0.52, 0, WOOD); p.box(0.5, 0.06, 0.5, 0, 0.59, 0.01, '#c0475a');
      p.box(0.58, 0.5, 0.07, 0, 0.82, -0.255, WOOD); p.box(0.58, 0.07, 0.09, 0, 1.06, -0.255, WOOD_D);
    } },
    table: { name: 'Table', w: 1.7, d: 1.0, h: 0.8, build(p) {
      for (const [x, z] of [[-0.72, -0.38], [0.72, -0.38], [-0.72, 0.38], [0.72, 0.38]]) p.box(0.09, 0.74, 0.09, x, 0.37, z, WOOD_D);
      p.box(1.7, 0.08, 1.0, 0, 0.77, 0, WOOD); p.box(0.9, 0.012, 1.02, 0, 0.815, 0, '#f4f0ff');
      p.cyl(0.08, 0.1, 0.18, 0.4, 0.9, 0, '#ffffff', 8); p.sph(0.07, 0.4, 1.04, 0, '#ff6b8a');
    } },
    armchair: { name: 'Armchair', w: 1.0, d: 0.95, h: 1.05, build(p) {
      const F = '#6a4c9c', FL = '#7d5cb3';
      p.box(1.0, 0.42, 0.9, 0, 0.3, 0, F); p.box(0.66, 0.14, 0.7, 0, 0.56, 0.05, FL);
      p.box(1.0, 0.62, 0.22, 0, 0.78, -0.36, F); p.box(0.17, 0.3, 0.9, -0.42, 0.62, 0, FL); p.box(0.17, 0.3, 0.9, 0.42, 0.62, 0, FL);
      for (const [x, z] of [[-0.42, -0.36], [0.42, -0.36], [-0.42, 0.36], [0.42, 0.36]]) p.box(0.08, 0.1, 0.08, x, 0.05, z, WOOD_D);
    } },
    sofa: { name: 'Sofa', w: 2.2, d: 0.95, h: 1.0, build(p) {
      const F = '#2f8a8a', FL = '#3aa3a0';
      p.box(2.2, 0.42, 0.9, 0, 0.3, 0, F); p.box(0.88, 0.14, 0.7, -0.45, 0.56, 0.05, FL); p.box(0.88, 0.14, 0.7, 0.45, 0.56, 0.05, FL);
      p.box(2.2, 0.6, 0.22, 0, 0.78, -0.36, F); p.box(0.2, 0.32, 0.9, -1.0, 0.62, 0, FL); p.box(0.2, 0.32, 0.9, 1.0, 0.62, 0, FL);
      p.box(0.4, 0.3, 0.12, -0.6, 0.75, -0.2, '#ffcf3a', 0, -0.2);
    } },
    lamp: { name: 'Lamp', w: 0.55, d: 0.55, h: 1.7, glow: 1.45, build(p) {
      p.cyl(0.2, 0.24, 0.06, 0, 0.03, 0, '#3a2f4a', 12); p.cyl(0.03, 0.03, 1.3, 0, 0.7, 0, '#c9a64a', 6);
      p.cyl(0.17, 0.3, 0.38, 0, 1.48, 0, '#fff0c8', 12); p.sph(0.08, 0, 1.36, 0, '#fff6d8', 1, 1, 1, true);
    } },
    plant: { name: 'Plant', w: 0.65, d: 0.65, h: 1.25, build(p) {
      p.cyl(0.27, 0.19, 0.42, 0, 0.21, 0, '#c8643c', 10); p.cyl(0.3, 0.3, 0.07, 0, 0.42, 0, '#d8784c', 10);
      p.sph(0.34, 0, 0.78, 0, '#3f9f5a', 1, 1.1, 1); p.sph(0.24, 0.17, 1.0, 0.08, '#55b86a'); p.sph(0.22, -0.16, 0.95, -0.06, '#358a4c');
    } },
    bookshelf: { name: 'Bookshelf', w: 1.8, d: 0.5, h: 2.2, build(p) {
      p.box(0.07, 2.2, 0.48, -0.865, 1.1, 0, WOOD_D); p.box(0.07, 2.2, 0.48, 0.865, 1.1, 0, WOOD_D); p.box(1.8, 2.2, 0.04, 0, 1.1, -0.22, WOOD_D);
      for (let s = 0; s < 5; s++) {
        const y = 0.05 + s * 0.52;
        p.box(1.7, 0.05, 0.44, 0, y, 0, WOOD);
        if (s === 4) continue;
        let x = -0.78;
        for (let b = 0; b < 11 && x < 0.7; b++) {
          const bw = 0.08 + ((b * 7 + s * 3) % 5) * 0.025, bh = 0.32 + ((b * 5 + s) % 4) * 0.04;
          p.box(bw, bh, 0.3, x + bw / 2, y + 0.025 + bh / 2, 0.02, BOOKS[(b * 3 + s * 5) % BOOKS.length], 0, 0, b % 7 === 6 ? 0.25 : 0);
          x += bw + 0.012;
        }
      }
    } },
    barrel: { name: 'Barrel', w: 0.8, d: 0.8, h: 1.05, build(p) {
      p.cyl(0.36, 0.36, 1.0, 0, 0.5, 0, '#a0683e', 12); p.sph(0.4, 0, 0.5, 0, '#a86f43', 1, 0.95, 1);
      p.cyl(0.41, 0.41, 0.06, 0, 0.2, 0, '#4a4a55', 12); p.cyl(0.41, 0.41, 0.06, 0, 0.8, 0, '#4a4a55', 12); p.cyl(0.33, 0.33, 0.03, 0, 1.01, 0, '#7a4e2e', 12);
    } },
    crate: { name: 'Crate', w: 0.9, d: 0.9, h: 0.9, build(p) {
      p.box(0.86, 0.86, 0.86, 0, 0.45, 0, WOOD_L);
      for (const y of [0.05, 0.85]) for (const [x, z, w, d] of [[0, 0.42, 0.9, 0.08], [0, -0.42, 0.9, 0.08], [0.42, 0, 0.08, 0.9], [-0.42, 0, 0.08, 0.9]]) p.box(w, 0.1, d, x, y, z, '#8a5a34');
      p.box(0.08, 0.8, 0.9, 0, 0.45, 0.43, '#8a5a34', 0, 0, 0.78);
    } },
    clock: { name: 'Clock', w: 0.65, d: 0.45, h: 2.1, build(p) {
      p.box(0.62, 0.3, 0.42, 0, 0.15, 0, WOOD_D); p.box(0.5, 1.4, 0.36, 0, 1.0, 0, '#6e4630'); p.box(0.62, 0.5, 0.42, 0, 1.85, 0, WOOD_D);
      p.cyl(0.21, 0.21, 0.04, 0, 1.85, 0.22, CREAM, 14, PI / 2); p.box(0.02, 0.15, 0.02, 0, 1.9, 0.25, '#222'); p.box(0.11, 0.02, 0.02, 0.05, 1.85, 0.25, '#222');
      p.box(0.3, 0.7, 0.02, 0, 0.95, 0.19, '#3a2a20'); p.sph(0.08, 0, 0.75, 0.2, '#e7c04a', 1, 1, 0.4);
      p.box(0.66, 0.08, 0.46, 0, 2.12, 0, '#4a2e20');
    } },
    stool: { name: 'Stool', w: 0.45, d: 0.45, h: 0.65, build(p) {
      for (let i = 0; i < 3; i++) { const a = i * TAU / 3; p.box(0.05, 0.6, 0.05, Math.sin(a) * 0.15, 0.3, Math.cos(a) * 0.15, WOOD_D, 0, Math.cos(a) * 0.12, -Math.sin(a) * 0.12); }
      p.cyl(0.22, 0.22, 0.07, 0, 0.62, 0, '#d0473a', 12);
    } },
    fridge: { name: 'Fridge', w: 0.9, d: 0.8, h: 1.95, build(p) {
      p.box(0.88, 1.92, 0.78, 0, 0.96, 0, '#bff0e0'); p.box(0.9, 0.03, 0.8, 0, 1.25, 0.001, '#8ac4b0');
      p.box(0.05, 0.4, 0.06, 0.34, 1.55, 0.42, '#e8e8f0'); p.box(0.05, 0.4, 0.06, 0.34, 0.9, 0.42, '#e8e8f0');
      p.sph(0.06, -0.2, 1.7, 0.4, '#ff6b8a', 1, 1, 0.4); p.sph(0.05, 0, 1.6, 0.4, '#ffd23d', 1, 1, 0.4);
    } },
    stove: { name: 'Stove', w: 0.9, d: 0.8, h: 0.95, build(p) {
      p.box(0.88, 0.9, 0.78, 0, 0.45, 0, '#f0ece4'); p.box(0.9, 0.05, 0.8, 0, 0.92, 0, '#2a2a33');
      for (const [x, z] of [[-0.2, -0.17], [0.2, -0.17], [-0.2, 0.17], [0.2, 0.17]]) p.cyl(0.12, 0.12, 0.03, x, 0.95, z, '#4a4a55', 10);
      p.box(0.6, 0.38, 0.02, 0, 0.42, 0.4, '#2a2a33'); p.box(0.5, 0.04, 0.05, 0, 0.7, 0.42, '#c9cdd6');
      for (let i = 0; i < 4; i++) p.cyl(0.035, 0.035, 0.04, -0.27 + i * 0.18, 0.8, 0.4, '#c9cdd6', 6, PI / 2);
    } },
    toolbox: { name: 'Toolbox', w: 0.6, d: 0.32, h: 0.45, build(p) {
      p.box(0.58, 0.3, 0.3, 0, 0.15, 0, '#d9463b'); p.box(0.6, 0.05, 0.32, 0, 0.3, 0, '#b53a30');
      p.box(0.04, 0.12, 0.04, -0.15, 0.38, 0, '#333'); p.box(0.04, 0.12, 0.04, 0.15, 0.38, 0, '#333'); p.box(0.34, 0.04, 0.05, 0, 0.44, 0, '#333');
    } },
    vase: { name: 'Vase', w: 0.36, d: 0.36, h: 0.95, build(p) {
      p.sph(0.17, 0, 0.2, 0, '#3f6fd6', 1, 1.15, 1); p.cyl(0.07, 0.11, 0.2, 0, 0.42, 0, '#3f6fd6', 10); p.cyl(0.1, 0.07, 0.05, 0, 0.53, 0, '#5a86e8', 10);
      p.cyl(0.012, 0.012, 0.35, 0.03, 0.7, 0, '#3f9f5a', 4); p.sph(0.06, 0.03, 0.9, 0, '#ff7ae0'); p.cyl(0.012, 0.012, 0.3, -0.04, 0.67, 0.02, '#3f9f5a', 4); p.sph(0.05, -0.05, 0.84, 0.02, '#ffe66b');
    } },
    globe: { name: 'Globe', w: 0.55, d: 0.55, h: 1.05, build(p) {
      p.cyl(0.2, 0.25, 0.06, 0, 0.03, 0, WOOD_D, 10); p.cyl(0.04, 0.04, 0.5, 0, 0.3, 0, WOOD_D, 6);
      p.sph(0.27, 0, 0.78, 0, '#4f9fe0'); p.sph(0.12, 0.17, 0.85, 0.12, '#5cbf6a', 1, 0.8, 0.6); p.sph(0.1, -0.15, 0.7, 0.15, '#5cbf6a', 0.8, 1, 0.6);
      p.tor(0.31, 0, 0.78, 0, '#c9a64a', 0, 0.12);
    } },
    pumpkin: { name: 'Pumpkin', w: 0.65, d: 0.65, h: 0.65, build(p) {
      for (let i = 0; i < 4; i++) p.sph(0.24, Math.sin(i * PI / 2) * 0.1, 0.27, Math.cos(i * PI / 2) * 0.1, i % 2 ? '#ff8c2a' : '#f47a1c', 1, 0.95, 1);
      p.cyl(0.04, 0.05, 0.14, 0, 0.55, 0, '#4f7a2a', 6);
      p.box(0.07, 0.07, 0.04, -0.1, 0.34, 0.31, '#3a1a08', 0, 0, 0.78); p.box(0.07, 0.07, 0.04, 0.1, 0.34, 0.31, '#3a1a08', 0, 0, 0.78); p.box(0.18, 0.04, 0.04, 0, 0.2, 0.32, '#3a1a08');
    } },
    teddy: { name: 'Teddy', w: 0.5, d: 0.45, h: 0.6, build(p) {
      const B = '#b97a4a', L = '#e0b48a';
      p.sph(0.18, 0, 0.18, 0, B, 1, 1.05, 0.9); p.sph(0.08, 0, 0.18, 0.15, L, 1, 1.1, 0.5);
      p.sph(0.14, 0, 0.44, 0, B); p.sph(0.06, 0, 0.42, 0.12, L); p.sph(0.05, -0.11, 0.56, 0, B); p.sph(0.05, 0.11, 0.56, 0, B);
      p.sph(0.06, -0.17, 0.06, 0.08, B); p.sph(0.06, 0.17, 0.06, 0.08, B); p.sph(0.05, -0.18, 0.25, 0, B); p.sph(0.05, 0.18, 0.25, 0, B);
      p.sph(0.018, -0.05, 0.47, 0.13, '#1a1a1a'); p.sph(0.018, 0.05, 0.47, 0.13, '#1a1a1a'); p.box(0.16, 0.04, 0.04, 0, 0.31, 0.06, '#d9463b');
    } },
    tv: { name: 'TV', w: 1.1, d: 0.5, h: 1.25, glow: 0.95, build(p) {
      p.box(1.1, 0.45, 0.48, 0, 0.225, 0, WOOD_D); p.box(0.48, 0.3, 0.02, -0.26, 0.23, 0.245, WOOD); p.box(0.48, 0.3, 0.02, 0.26, 0.23, 0.245, WOOD);
      p.box(0.95, 0.65, 0.35, 0, 0.8, -0.03, '#3a3a48'); p.box(0.78, 0.5, 0.02, 0, 0.8, 0.15, '#7fe0ff');
      p.box(0.02, 0.3, 0.02, -0.12, 1.25, -0.05, '#222', 0, 0, 0.4); p.box(0.02, 0.3, 0.02, 0.12, 1.25, -0.05, '#222', 0, 0, -0.4);
    } },
    bucket: { name: 'Bucket', w: 0.42, d: 0.42, h: 0.5, build(p) {
      p.cyl(0.21, 0.16, 0.4, 0, 0.2, 0, '#9aa3b5', 12); p.cyl(0.215, 0.215, 0.03, 0, 0.4, 0, '#b5bdcc', 12); p.tor(0.2, 0, 0.4, 0, '#6a7080', 0, 0.1);
    } },
    piano: { name: 'Piano', w: 1.6, d: 0.7, h: 1.35, build(p) {
      p.box(1.6, 1.2, 0.5, 0, 0.75, -0.1, '#1e1a26'); p.box(1.5, 0.08, 0.28, 0, 0.78, 0.25, '#f4f4f4');
      for (let i = 0; i < 10; i++) p.box(0.05, 0.04, 0.16, -0.65 + i * 0.145, 0.83, 0.2, '#111');
      p.box(1.6, 0.1, 0.62, 0, 1.36, -0.04, '#2a2433'); p.box(0.08, 0.7, 0.5, -0.74, 0.35, 0.1, '#1e1a26'); p.box(0.08, 0.7, 0.5, 0.74, 0.35, 0.1, '#1e1a26');
      p.cyl(0.05, 0.08, 0.16, -0.5, 1.49, -0.1, '#e7c04a', 8); p.sph(0.04, -0.5, 1.6, -0.1, '#fff6d8', 1, 1, 1, true);
    } },
    cauldron: { name: 'Cauldron', w: 0.8, d: 0.8, h: 0.75, build(p) {
      p.sph(0.38, 0, 0.38, 0, '#2a2833', 1, 0.85, 1); p.tor(0.32, 0, 0.66, 0, '#3a3845', PI / 2, 1); p.cyl(0.3, 0.3, 0.04, 0, 0.64, 0, '#7cff6b', 12);
      for (let i = 0; i < 3; i++) { const a = i * TAU / 3; p.box(0.06, 0.18, 0.06, Math.sin(a) * 0.25, 0.06, Math.cos(a) * 0.25, '#2a2833'); }
      p.sph(0.06, 0.1, 0.69, 0.05, '#b0ff9e'); p.sph(0.04, -0.12, 0.68, -0.08, '#b0ff9e');
    } },
  };
  for (const [id, t] of Object.entries(TYPES)) { t.id = id; const p = P(); t.build(p); t.parts = p.parts; }

  // ---------- Mansion layout ----------
  const ROOMS = [
    { id: 'library', name: 'Library', x0: -24, z0: -18, x1: -8, z1: 0, floor: 'planks', fc: ['#6e4630', '#7a4f35'], wall: '#5a7a6a',
      items: [['bookshelf', 6, 'wall'], ['armchair', 2, 'any'], ['globe', 1, 'any'], ['lamp', 2, 'corner'], ['table', 1, 'center'], ['chair', 2, 'table'], ['plant', 1, 'corner'], ['clock', 1, 'wall'], ['vase', 1, 'any'], ['stool', 1, 'any']] },
    { id: 'foyer', name: 'Foyer', x0: -8, z0: -18, x1: 8, z1: 0, floor: 'checker', fc: ['#ece4f4', '#3c3150'], wall: '#7a5a9a',
      items: [['clock', 1, 'wall'], ['plant', 2, 'corner'], ['vase', 2, 'any'], ['lamp', 2, 'corner'], ['sofa', 1, 'wall'], ['pumpkin', 3, 'any'], ['stool', 1, 'any'], ['armchair', 1, 'wall']] },
    { id: 'kitchen', name: 'Kitchen', x0: 8, z0: -18, x1: 24, z1: 0, floor: 'tiles', fc: ['#d6ece6', '#b2d8cc'], wall: '#e0a85a',
      items: [['fridge', 1, 'wall'], ['stove', 2, 'wall'], ['table', 1, 'center'], ['chair', 4, 'table'], ['barrel', 2, 'corner'], ['crate', 2, 'any'], ['stool', 2, 'any'], ['bucket', 1, 'any'], ['cauldron', 1, 'any'], ['pumpkin', 1, 'any'], ['lamp', 1, 'corner']] },
    { id: 'living', name: 'Living Room', x0: -24, z0: 0, x1: -8, z1: 18, floor: 'carpet', fc: ['#8a3b5a', '#7e3452'], wall: '#d9a0b0',
      items: [['sofa', 2, 'wall'], ['armchair', 2, 'any'], ['tv', 1, 'wall'], ['lamp', 2, 'corner'], ['plant', 2, 'corner'], ['table', 1, 'center'], ['piano', 1, 'wall'], ['teddy', 2, 'any'], ['vase', 1, 'any'], ['clock', 1, 'wall']] },
    { id: 'dining', name: 'Dining Hall', x0: -8, z0: 0, x1: 8, z1: 18, floor: 'planks', fc: ['#9a6a42', '#8a5d3a'], wall: '#6a5ab0',
      items: [['table', 2, 'center'], ['chair', 6, 'table'], ['clock', 1, 'wall'], ['plant', 2, 'corner'], ['vase', 2, 'any'], ['lamp', 2, 'corner'], ['bookshelf', 1, 'wall'], ['pumpkin', 1, 'any']] },
    { id: 'workshop', name: 'Workshop', x0: 8, z0: 0, x1: 24, z1: 18, floor: 'concrete', fc: ['#7d7f88', '#757780'], wall: '#8a7a5a',
      items: [['crate', 5, 'any'], ['barrel', 3, 'corner'], ['toolbox', 2, 'any'], ['bucket', 2, 'any'], ['stool', 2, 'any'], ['lamp', 1, 'corner'], ['bookshelf', 1, 'wall']] },
  ];
  const DOORS = [[-8, -9, 'x'], [-8, 9, 'x'], [8, -9, 'x'], [8, 9, 'x'], [-16, 0, 'z'], [0, 0, 'z'], [16, 0, 'z']]; // [x, z, wall runs along]
  const roomAt = (x, z) => ROOMS.find(r => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1) || null;

  // Colliders: walls and props are axis-aligned boxes {x0, z0, x1, z1, y0, y1}.
  const walls = [], props = [];
  function wallLine(x0, z0, x1, z1, doorsOn) {
    // A straight wall from (x0, z0) to (x1, z1) along x or z, with door gaps cut out.
    const alongX = z0 === z1, a0 = alongX ? x0 : z0, a1 = alongX ? x1 : z1;
    const gaps = doorsOn.map(d => (alongX ? d[0] : d[1])).sort((a, b) => a - b);
    let s = a0;
    for (const g of [...gaps, null]) {
      const e = g === null ? a1 : g - DOOR_W / 2;
      if (e - s > 0.01) walls.push(alongX ? { x0: s, x1: e, z0: z0 - WALL_T / 2, z1: z0 + WALL_T / 2, y0: 0, y1: WALL_H } : { x0: x0 - WALL_T / 2, x1: x0 + WALL_T / 2, z0: s, z1: e, y0: 0, y1: WALL_H });
      if (g !== null) { s = g + DOOR_W / 2; walls.push(alongX ? { x0: g - DOOR_W / 2, x1: g + DOOR_W / 2, z0: z0 - WALL_T / 2, z1: z0 + WALL_T / 2, y0: 2.4, y1: WALL_H, lintel: true } : { x0: x0 - WALL_T / 2, x1: x0 + WALL_T / 2, z0: g - DOOR_W / 2, z1: g + DOOR_W / 2, y0: 2.4, y1: WALL_H, lintel: true }); }
    }
  }
  wallLine(-24, -18, 24, -18, []); wallLine(-24, 18, 24, 18, []); wallLine(-24, -18, -24, 18, []); wallLine(24, -18, 24, 18, []);
  wallLine(-8, -18, -8, 18, DOORS.filter(d => d[0] === -8)); wallLine(8, -18, 8, 18, DOORS.filter(d => d[0] === 8));
  wallLine(-24, 0, 24, 0, DOORS.filter(d => d[2] === 'z'));
  const solidWalls = walls.filter(w => !w.lintel);

  // Footprint of a prop at (x, z) turned by yaw (axis-aligned box around the turned rectangle).
  function footprint(t, x, z, yaw, pad = 0) {
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    const hw = (t.w * c + t.d * s) / 2 + pad, hd = (t.w * s + t.d * c) / 2 + pad;
    return { x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd };
  }
  const overlap = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
  function layout() {
    const rng = mulberry(20261205);
    const doorZone = DOORS.map(([x, z]) => ({ x0: x - 2.2, x1: x + 2.2, z0: z - 2.2, z1: z + 2.2 }));
    doorZone.push({ x0: -2, x1: 2, z0: -18, z1: -15 }); // front door
    const place = (room, t, x, z, yaw) => {
      const f = footprint(t, x, z, yaw);
      const pad = footprint(t, x, z, yaw, 0.5);
      if (f.x0 < room.x0 + 0.2 || f.x1 > room.x1 - 0.2 || f.z0 < room.z0 + 0.2 || f.z1 > room.z1 - 0.2) return false;
      if (props.some(p => overlap(pad, p)) || doorZone.some(d => overlap(f, d))) return false;
      props.push({ ...f, y0: 0, y1: t.h, t, x, z, yaw, room: room.id, i: props.length });
      return true;
    };
    for (const room of ROOMS) {
      room.types = new Set(room.items.map(i => i[0]));
      for (const [id, n, how] of room.items) {
        const t = TYPES[id];
        for (let k = 0; k < n; k++) {
          for (let tries = 0; tries < 300; tries++) {
            let x, z, yaw;
            const ix0 = room.x0 + WALL_T / 2, ix1 = room.x1 - WALL_T / 2, iz0 = room.z0 + WALL_T / 2, iz1 = room.z1 - WALL_T / 2;
            if (how === 'wall' || how === 'corner') {
              const side = Math.floor(rng() * 4), dd = t.d / 2 + 0.05;
              const off = 0.35 + t.w / 2 + rng() * 2.2, along = how === 'corner' ? (rng() < 0.5 ? off : -off) : null;
              if (side === 0) { yaw = 0; z = iz0 + dd; x = along === null ? lerp(ix0 + 1, ix1 - 1, rng()) : (along > 0 ? ix0 + along : ix1 + along); }
              else if (side === 1) { yaw = PI; z = iz1 - dd; x = along === null ? lerp(ix0 + 1, ix1 - 1, rng()) : (along > 0 ? ix0 + along : ix1 + along); }
              else if (side === 2) { yaw = PI / 2; x = ix0 + dd; z = along === null ? lerp(iz0 + 1, iz1 - 1, rng()) : (along > 0 ? iz0 + along : iz1 + along); }
              else { yaw = -PI / 2; x = ix1 - dd; z = along === null ? lerp(iz0 + 1, iz1 - 1, rng()) : (along > 0 ? iz0 + along : iz1 + along); }
            } else if (how === 'center') {
              x = lerp(room.x0 + 4, room.x1 - 4, rng()); z = lerp(room.z0 + 4, room.z1 - 4, rng()); yaw = Math.floor(rng() * 2) * PI / 2;
            } else if (how === 'table') {
              const tables = props.filter(p => p.room === room.id && p.t.id === 'table');
              const tb = tables[k % tables.length];
              if (!tb) break;
              const slots = [[0, 1], [0, -1], [1, 0], [-1, 0], [0.5, 1], [-0.5, 1], [0.5, -1], [-0.5, -1]];
              const [sx, sz] = slots[(Math.floor(k / tables.length) + tries) % slots.length];
              const along = tb.t.w / 2 * 0.6 * sx, out = tb.t.d / 2 + 0.45;
              const c = Math.cos(tb.yaw), s = Math.sin(tb.yaw);
              const lx = sz ? along : sx * (tb.t.w / 2 + 0.45), lz = sz ? sz * out : 0;
              x = tb.x + lx * c + lz * s; z = tb.z - lx * s + lz * c;
              yaw = Math.atan2(tb.x - x, tb.z - z) + (tries > 8 ? (rng() - 0.5) * 0.3 : 0);
              yaw = Math.round(yaw / (PI / 2)) * PI / 2;
              const f = footprint(t, x, z, yaw);
              if (!props.some(p => overlap(f, p)) && !doorZone.some(d => overlap(f, d))) { props.push({ ...f, y0: 0, y1: t.h, t, x, z, yaw, room: room.id, i: props.length }); break; }
              continue;
            } else {
              x = lerp(room.x0 + 1.2, room.x1 - 1.2, rng()); z = lerp(room.z0 + 1.2, room.z1 - 1.2, rng()); yaw = Math.floor(rng() * 4) * PI / 2;
            }
            if (place(room, t, x, z, yaw)) break;
          }
        }
      }
    }
  }
  layout();
  const lamps = props.filter(p => p.t.glow).map(p => ({ x: p.x, y: p.t.glow, z: p.z }));

  // ---------- Baked lighting ----------
  const WARM = [1.0, 0.8, 0.55], AMB = [0.42, 0.42, 0.6];
  function lightAt(x, y, z, out) {
    let r = AMB[0], g = AMB[1], b = AMB[2];
    for (const l of lamps) {
      const d2 = (l.x - x) ** 2 + ((l.y - y) * 1.3) ** 2 + (l.z - z) ** 2;
      if (d2 > 64) continue;
      const k = (1 - Math.sqrt(d2) / 8) ** 2 * 1.05;
      r += WARM[0] * k; g += WARM[1] * k; b += WARM[2] * k;
    }
    // Moonlight through the windows: a cool wash near the outer walls.
    const edge = Math.min(24 - Math.abs(x), 18 - Math.abs(z));
    if (edge < 3) { const k = (1 - edge / 3) * 0.25; r += 0.3 * k; g += 0.4 * k; b += 0.7 * k; }
    out[0] = Math.min(1.5, r); out[1] = Math.min(1.5, g); out[2] = Math.min(1.5, b);
  }
  const shadeOf = (nx, ny, nz) => 0.58 + 0.32 * Math.max(0, ny) + 0.12 * Math.max(0, nx * 0.6 + nz * 0.8) - 0.12 * Math.max(0, -ny);
  // Bake parts (with a world matrix) into flat arrays: position, base colour, colour.
  function bakeParts(parts, world, out) {
    const nm = new THREE.Matrix3(), m = new THREE.Matrix4(), L = [0, 0, 0];
    for (const part of parts) {
      m.multiplyMatrices(world, part.m);
      nm.getNormalMatrix(m);
      const pos = part.geo.attributes.position, nor = part.geo.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        V.fromBufferAttribute(pos, i).applyMatrix4(m);
        out.pos.push(V.x, V.y, V.z);
        const n = S3.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        out.nrm.push(n.x, n.y, n.z);
        out.base.push(part.c.r, part.c.g, part.c.b, part.glow ? 1 : 0);
      }
    }
    return out;
  }
  function colorize(pos, nrm, base, col) {
    const L = [0, 0, 0];
    for (let i = 0, n = pos.length / 3; i < n; i++) {
      const glow = base[i * 4 + 3];
      if (glow) { col[i * 3] = base[i * 4]; col[i * 3 + 1] = base[i * 4 + 1]; col[i * 3 + 2] = base[i * 4 + 2]; continue; }
      lightAt(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], L);
      const s = shadeOf(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]);
      col[i * 3] = base[i * 4] * s * L[0]; col[i * 3 + 1] = base[i * 4 + 1] * s * L[1]; col[i * 3 + 2] = base[i * 4 + 2] * s * L[2];
    }
  }
  function bakedMesh(out) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(out.pos), nrm = new Float32Array(out.nrm), base = new Float32Array(out.base), col = new Float32Array(pos.length);
    colorize(pos, nrm, base, col);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }));
  }
  const propWorld = (x, y, z, yaw) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1));

  // ---------- Build the mansion ----------
  const glows = [];
  function buildMansion() {
    // Night sky, stars and moon.
    const skyGeo = new THREE.SphereGeometry(300, 20, 10), sp = skyGeo.attributes.position, sc = new Float32Array(sp.count * 3);
    for (let i = 0; i < sp.count; i++) { const y = sp.getY(i) / 300; C.set('#3a2466').lerp(new THREE.Color('#0c0820'), clamp(y * 1.4, 0, 1)); sc[i * 3] = C.r; sc[i * 3 + 1] = C.g; sc[i * 3 + 2] = C.b; }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(sc, 3));
    scene.add(new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));
    const starPos = [];
    for (let i = 0; i < 400; i++) { const a = Math.random() * TAU, e = 0.15 + Math.random() * 1.3; starPos.push(Math.cos(a) * Math.cos(e) * 280, Math.sin(e) * 280, Math.sin(a) * Math.cos(e) * 280); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
    scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.6, color: 0xfff4d0, fog: false, sizeAttenuation: false })));
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xfff1c4, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    moon.position.set(120, 110, -170); moon.scale.setScalar(70); scene.add(moon);
    const moonDisc = new THREE.Mesh(new THREE.CircleGeometry(9, 24), new THREE.MeshBasicMaterial({ color: 0xfff6dc, fog: false }));
    moonDisc.position.copy(moon.position); moonDisc.lookAt(0, 0, 0); scene.add(moonDisc);

    const out = { pos: [], nrm: [], base: [] };
    const I = new THREE.Matrix4();
    // Floors (1 m tiles so the lamp light shows).
    for (const r of ROOMS) {
      const p = P();
      for (let x = r.x0; x < r.x1; x++) for (let z = r.z0; z < r.z1; z++) {
        let c;
        if (r.floor === 'planks') c = r.fc[(Math.floor(x / 1) + (Math.floor(z / 4) % 2 ? 1 : 0)) & 1];
        else if (r.floor === 'checker') c = r.fc[(x + z) & 1];
        else if (r.floor === 'tiles') c = r.fc[((x >> 1) + (z >> 1)) & 1];
        else if (r.floor === 'carpet') c = (x === r.x0 + 1 || x === r.x1 - 2 || z === r.z0 + 1 || z === r.z1 - 2) ? '#e7c04a' : r.fc[(x + z) & 1];
        else c = r.fc[((x * 7 + z * 13) % 5 === 0) ? 1 : 0];
        p.box(1, 0.1, 1, x + 0.5, -0.05, z + 0.5, c);
      }
      // Rug in the middle of some rooms.
      if (r.id === 'library' || r.id === 'dining') p.box(6, 0.02, 4, (r.x0 + r.x1) / 2, 0.01, (r.z0 + r.z1) / 2, r.id === 'library' ? '#7a2e3a' : '#2e4a7a');
      bakeParts(p.parts, I, out);
    }
    // Walls: wallpaper upper half, wainscot lower half, trim. Each side takes the colour of its room.
    for (const w of walls) {
      const p = P(), cx = (w.x0 + w.x1) / 2, cz = (w.z0 + w.z1) / 2, sx = w.x1 - w.x0, sz = w.z1 - w.z0, h = w.y1 - w.y0;
      const along = sx > sz;
      for (const side of [-1, 1]) {
        const px = along ? cx : cx + side * (sx / 4), pz = along ? cz + side * (sz / 4) : cz;
        const room = roomAt(along ? cx : cx + side * 0.5, along ? cz + side * 0.5 : cz);
        const wc = room ? room.wall : '#3a2f4a';
        const tx = along ? sx : sx / 2, tz = along ? sz / 2 : sz;
        if (w.lintel) { p.box(tx, h, tz, px, w.y0 + h / 2, pz, wc); continue; }
        p.box(tx, 1.9, tz, px, 1.25 + 0.95, pz, wc);
        p.box(tx, 1.25, tz, px, 0.625, pz, new THREE.Color(wc).multiplyScalar(0.55));
        p.box(along ? tx : tx + 0.04, 0.08, along ? tz + 0.04 : tz, px + (along ? 0 : side * 0.02), 1.27, pz + (along ? side * 0.02 : 0), '#f0e0c0');
      }
      p.box(sx + 0.02, 0.06, sz + 0.02, cx, WALL_H + 0.03, cz, '#2a1f38');
      bakeParts(p.parts, I, out);
    }
    // Windows on the outer walls (glowing moonlit panes) and the front door.
    const wp = P();
    for (let x = -20; x <= 20; x += 8) for (const z of [-18, 18]) { if (Math.abs(x) < 2 && z < 0) continue; for (const s of [-1, 1]) wp.box(1.6, 1.3, 0.05, x, 1.9, z + s * 0.17, '#9fd0ff'); }
    for (let z = -13; z <= 13; z += 9) for (const x of [-24, 24]) for (const s of [-1, 1]) wp.box(0.05, 1.3, 1.6, x + s * 0.17, 1.9, z, '#9fd0ff');
    for (const part of wp.parts) part.glow = true;
    wp.box(2.2, 2.5, 0.12, 0, 1.25, -17.8, '#6a3a28'); wp.sph(0.07, 0.7, 1.2, -17.72, '#e7c04a');
    bakeParts(wp.parts, I, out);
    // Furniture.
    for (const pr of props) bakeParts(pr.t.parts, propWorld(pr.x, 0, pr.z, pr.yaw), out);
    scene.add(bakedMesh(out));
    // Glow halos for lamps and windows.
    for (const l of lamps) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.position.set(l.x, l.y, l.z); s.scale.setScalar(2.4); scene.add(s); glows.push(s);
    }
    // Garden outside: grass, hedges, a few round trees and a fence.
    const gp = P();
    gp.box(140, 0.1, 140, 0, -0.11, 0, '#2d4a3a');
    for (let i = 0; i < 26; i++) {
      const a = i / 26 * TAU, r = 34 + (i % 3) * 6, x = Math.cos(a) * r * 1.2, z = Math.sin(a) * r;
      gp.cyl(0.25, 0.35, 2, x, 1, z, '#5a3a2a', 6); gp.sph(1.6, x, 2.8, z, i % 2 ? '#3f7a4a' : '#4a8a55', 1, 1.1, 1);
    }
    for (let x = -26; x <= 26; x += 2) for (const z of [-20.5, 20.5]) gp.box(1.6, 1.2, 0.8, x, 0.6, z, '#356a40');
    for (let z = -20; z <= 20; z += 2) for (const x of [-26.5, 26.5]) gp.box(0.8, 1.2, 1.6, x, 0.6, z, '#356a40');
    for (const x of [-1.8, 1.8]) gp.box(0.12, 1.4, 6, x, 0.7, -24, '#2a2a33');
    gp.box(3.2, 0.04, 6, 0, 0.01, -24, '#8a7a6a');
    const gout = bakeParts(gp.parts, I, { pos: [], nrm: [], base: [] });
    scene.add(bakedMesh(gout));
  }
  buildMansion();

  // ---------- Nav grid (1 m cells) for the bots ----------
  const NX = 48, NZ = 36, blocked = new Uint8Array(NX * NZ);
  const cellOf = (x, z) => [clamp(Math.floor(x + 24), 0, NX - 1), clamp(Math.floor(z + 18), 0, NZ - 1)];
  const cellCenter = (i, j) => [i - 24 + 0.5, j - 18 + 0.5];
  function circleHits(x, z, r, boxes) {
    for (const b of boxes) {
      const cx = clamp(x, b.x0, b.x1), cz = clamp(z, b.z0, b.z1);
      if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return b;
    }
    return null;
  }
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) { const [x, z] = cellCenter(i, j); blocked[i + j * NX] = circleHits(x, z, 0.42, solidWalls) || circleHits(x, z, 0.42, props) ? 1 : 0; }
  function findPath(x0, z0, x1, z1) {
    let [si, sj] = cellOf(x0, z0), [ti, tj] = cellOf(x1, z1);
    const nearestFree = (i, j) => {
      if (!blocked[i + j * NX]) return [i, j];
      for (let r = 1; r < 4; r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < NX && b < NZ && !blocked[a + b * NX]) return [a, b]; }
      return [i, j];
    };
    [si, sj] = nearestFree(si, sj); [ti, tj] = nearestFree(ti, tj);
    const start = si + sj * NX, goal = ti + tj * NX;
    const g = new Float32Array(NX * NZ).fill(Infinity), came = new Int32Array(NX * NZ).fill(-1), closed = new Uint8Array(NX * NZ);
    const open = [start]; g[start] = 0;
    const h = c => Math.hypot((c % NX) - ti, Math.floor(c / NX) - tj);
    let guard = 0;
    while (open.length && guard++ < 4000) {
      let bi = 0, bf = Infinity;
      for (let k = 0; k < open.length; k++) { const f = g[open[k]] + h(open[k]); if (f < bf) { bf = f; bi = k; } }
      const cur = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      if (cur === goal) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      const ci = cur % NX, cj = Math.floor(cur / NX);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= NX || nj >= NZ) continue;
        const n = ni + nj * NX;
        if (blocked[n] || closed[n]) continue;
        if (di && dj && (blocked[ci + di + cj * NX] || blocked[ci + (cj + dj) * NX])) continue;
        const ng = g[cur] + (di && dj ? 1.414 : 1);
        if (ng < g[n]) { g[n] = ng; came[n] = cur; open.push(n); }
      }
    }
    if (came[goal] < 0 && goal !== start) return [];
    const path = [];
    for (let c = goal; c >= 0 && c !== start; c = came[c]) path.unshift(cellCenter(c % NX, Math.floor(c / NX)));
    return path;
  }

  // ---------- Particles ----------
  const PMAX = 700;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(PMAX * 3).fill(-9999), pCol = new Float32Array(PMAX * 3);
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  pGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const points = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.3, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  points.frustumCulled = false;
  scene.add(points);
  const parts = Array.from({ length: PMAX }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, r: 1, gg: 1, b: 1 }));
  let pNext = 0;
  function spawnP(x, y, z, vx, vy, vz, life, hex, g = 6) {
    const p = parts[pNext]; pNext = (pNext + 1) % PMAX;
    Object.assign(p, { x, y, z, vx, vy, vz, life, max: life, g });
    C.set(hex); p.r = C.r; p.gg = C.g; p.b = C.b;
  }
  function burst(x, y, z, hex, n, speed, life = 0.8, g = 6) {
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU, e = Math.random() * 2 - 1, s = speed * (0.3 + Math.random() * 0.7), hh = Math.sqrt(1 - e * e); spawnP(x, y, z, Math.cos(a) * hh * s, e * s * 0.7 + speed * 0.3, Math.sin(a) * hh * s, life * (0.6 + Math.random() * 0.6), hex, g); }
  }
  function updateParticles(dt) {
    for (let i = 0; i < PMAX; i++) {
      const p = parts[i];
      if (p.life <= 0) { if (pPos[i * 3 + 1] !== -9999) pPos[i * 3 + 1] = -9999; continue; }
      p.life -= dt;
      p.vx *= 1 - dt * 1.5; p.vz *= 1 - dt * 1.5; p.vy = p.vy * (1 - dt * 1.5) - p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const f = clamp(p.life / p.max * 1.5, 0, 1);
      pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.life > 0 ? p.y : -9999; pPos[i * 3 + 2] = p.z;
      pCol[i * 3] = p.r * f; pCol[i * 3 + 1] = p.gg * f; pCol[i * 3 + 2] = p.b * f;
    }
    pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
  }

  // ---------- Sound ----------
  const tone = o => Arcade.tone(o);
  const sfx = {
    morph: () => { tone({ freq: 300, to: 900, dur: 0.18, type: 'sine', vol: 0.05 }); tone({ freq: 900, to: 1300, dur: 0.1, type: 'triangle', vol: 0.03, delay: 0.12 }); },
    taunt: () => [660, 880, 660, 990].forEach((f, i) => tone({ freq: f, to: f * 1.05, dur: 0.1, type: 'sine', vol: 0.04, delay: i * 0.09 })),
    flash: () => { tone({ freq: 3000, to: 800, dur: 0.06, type: 'square', vol: 0.03 }); tone({ freq: 1200, to: 2400, dur: 0.25, type: 'sine', vol: 0.03, delay: 0.04 }); },
    found: () => { [523, 659, 784].forEach((f, i) => tone({ freq: f, dur: 0.14, type: 'triangle', vol: 0.06, delay: i * 0.08 })); tone({ freq: 200, to: 80, dur: 0.3, type: 'sine', vol: 0.06 }); },
    wrong: () => tone({ freq: 220, to: 140, dur: 0.25, type: 'square', vol: 0.035 }),
    caught: () => { tone({ freq: 500, to: 120, dur: 0.6, type: 'sawtooth', vol: 0.05 }); },
    tick: () => tone({ freq: 1400, dur: 0.04, type: 'square', vol: 0.02 }),
    go: () => { tone({ freq: 392, dur: 0.15, type: 'square', vol: 0.05 }); tone({ freq: 784, dur: 0.3, type: 'square', vol: 0.05, delay: 0.15 }); },
    sparkle: () => tone({ freq: 1800, to: 2600, dur: 0.15, type: 'sine', vol: 0.025 }),
    win: () => [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.22, type: 'triangle', vol: 0.06, delay: i * 0.12 })),
    lose: () => [392, 330, 262].forEach((f, i) => tone({ freq: f, dur: 0.3, type: 'triangle', vol: 0.05, delay: i * 0.18 })),
  };
  let musicT = 0, mstep = 0;
  function music(dt) {
    const dur = 60 / 96 / 2;
    musicT += dt;
    while (musicT >= dur) {
      musicT -= dur;
      mstep = (mstep + 1) % 32;
      const root = 110, sc = [0, 3, 7, 10, 12, 15, 14, 7];
      if (mstep % 4 === 0) tone({ freq: root * (mstep >= 16 ? 0.89 : 1), dur: dur * 3, type: 'triangle', vol: 0.03 });
      if (mstep % 2 === 0) tone({ freq: root * 4 * 2 ** (sc[(mstep / 2) % sc.length] / 12), dur: dur * 0.9, type: 'sine', vol: 0.014 });
      if (mstep % 8 === 6) tone({ freq: 3200, to: 2400, dur: 0.03, type: 'sine', vol: 0.006 });
    }
  }

  // ---------- Characters ----------
  // A Mimic in blob form (Lambert-lit), or a prop mesh baked like the furniture.
  const blobGeo = new THREE.SphereGeometry(0.42, 16, 12), eyeGeo = new THREE.SphereGeometry(0.1, 10, 8), pupilGeo = new THREE.SphereGeometry(0.05, 8, 6);
  const eyeMat = new THREE.MeshLambertMaterial({ color: 0xffffff }), pupilMat = new THREE.MeshBasicMaterial({ color: 0x15101f });
  function makeBlob(color) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(blobGeo, new THREE.MeshLambertMaterial({ color }));
    body.scale.set(1, 0.85, 1); body.position.y = 0.36; g.add(body);
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(eyeGeo, eyeMat); e.position.set(sx * 0.15, 0.5, 0.33); g.add(e);
      const p = new THREE.Mesh(pupilGeo, pupilMat); p.position.set(sx * 0.15, 0.5, 0.42); g.add(p);
    }
    const drip = new THREE.Mesh(eyeGeo, body.material); drip.position.set(0.3, 0.12, 0.2); drip.scale.set(1.2, 0.8, 1.2); g.add(drip);
    g.userData.body = body;
    return g;
  }
  const seekerBody = new THREE.CylinderGeometry(0.3, 0.36, 0.8, 12), headGeo = new THREE.SphereGeometry(0.28, 14, 10);
  const brimGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.04, 16), domeGeo = new THREE.SphereGeometry(0.29, 14, 8, 0, TAU, 0, PI / 2);
  const camGeo = new THREE.BoxGeometry(0.3, 0.2, 0.18), lensGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.08, 10);
  const beamGeo = new THREE.ConeGeometry(2.2, 9, 20, 1, true);
  beamGeo.translate(0, -4.5, 0); beamGeo.rotateX(-PI / 2);
  const beamTex = canvasTex(8, 64, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  function makeSeeker(color) {
    const g = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color });
    const body = new THREE.Mesh(seekerBody, mat); body.position.y = 0.55; g.add(body);
    const head = new THREE.Mesh(headGeo, new THREE.MeshLambertMaterial({ color: 0xffcf9e })); head.position.y = 1.2; g.add(head);
    const hatMat = new THREE.MeshLambertMaterial({ color: 0xd8b878 });
    const brim = new THREE.Mesh(brimGeo, hatMat); brim.position.y = 1.36; g.add(brim);
    const dome = new THREE.Mesh(domeGeo, hatMat); dome.position.y = 1.37; g.add(dome);
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(pupilGeo, pupilMat); e.position.set(sx * 0.1, 1.24, 0.25); g.add(e); }
    const cam = new THREE.Group(); cam.position.set(0, 0.85, 0.42);
    cam.add(new THREE.Mesh(camGeo, new THREE.MeshLambertMaterial({ color: 0x2a2a33 })));
    const lens = new THREE.Mesh(lensGeo, new THREE.MeshLambertMaterial({ color: 0x9fd0ff })); lens.rotation.x = PI / 2; lens.position.z = 0.1; cam.add(lens);
    g.add(cam);
    const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xfff2c0, map: beamTex, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    beam.position.set(0, 0.85, 0.5);
    g.add(beam);
    g.userData.beam = beam;
    return g;
  }
  function labelSprite(text, color, bg = 'rgba(20,10,40,.0)') {
    const tex = canvasTex(320, 72, (g, w, h) => {
      g.font = 'bold 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (bg !== 'rgba(20,10,40,.0)') { const tw = Math.min(w - 8, g.measureText(text).width + 30); g.fillStyle = bg; g.beginPath(); g.roundRect((w - tw) / 2, 6, tw, h - 12, 22); g.fill(); g.fillStyle = '#2a1a48'; g.fillText(text, w / 2, h / 2 + 1); return; }
      g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.6)'; g.strokeText(text, w / 2, h / 2);
      g.fillStyle = color; g.fillText(text, w / 2, h / 2);
    });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true, depthTest: bg === 'rgba(20,10,40,.0)' }));
    s.scale.set(3.4, 0.76, 1);
    return s;
  }

  // ---------- Actors ----------
  let actors = [], me = null, state = 'menu', phase = 'hide', phaseT = 0, roundT = 0, feed = [], bubbles = [];
  let hintT = 0, flashes = 0, wrong = 0, tags = 0, taunts = 0, survived = 0, seekStartT = 0;
  function makeActor(name, role, color, isBot, id = -1, remote = false) {
    const a = { name, role, color, isBot, id, remote, x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, yaw: 0, ground: true, out: false, prop: null, lock: false, moving: 0,
      battery: BAT_MAX, flashCd: 0, tauntCd: 8, tags: 0, taunts: 0, outAt: 0, path: [], ai: { t: 0, sus: new Map(), goal: null, room: null, heard: null, plan: null, look: 0 }, mesh: null };
    a.mesh = new THREE.Group();
    scene.add(a.mesh);
    a.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    a.shadow.rotation.x = -PI / 2; scene.add(a.shadow);
    setForm(a);
    if (isBot || remote) { a.label = labelSprite(name, color); scene.add(a.label); }
    return a;
  }
  // Swap an actor's mesh: Seeker, blob, or a baked prop.
  function setForm(a) {
    while (a.mesh.children.length) { const c = a.mesh.children.pop(); c.traverse?.(o => { if (o.geometry && o.userData.own) o.geometry.dispose(); }); }
    a.baked = null;
    if (a.role === 'seek') a.mesh.add(a.body = makeSeeker(a.color));
    else if (!a.prop) a.mesh.add(a.body = makeBlob(a.color));
    else {
      const out = bakeParts(a.prop.parts, new THREE.Matrix4(), { pos: [], nrm: [], base: [] });
      const local = { pos: new Float32Array(out.pos), nrm: new Float32Array(out.nrm), base: new Float32Array(out.base) };
      const geo = new THREE.BufferGeometry();
      const wpos = new Float32Array(local.pos.length), wnrm = new Float32Array(local.nrm.length), col = new Float32Array(local.pos.length);
      geo.setAttribute('position', new THREE.BufferAttribute(local.pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }));
      mesh.userData.own = true;
      a.mesh.add(a.body = mesh);
      a.baked = { local, wpos, wnrm, col, geo, lastKey: '' };
      if (a.prop.glow) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })); s.position.y = a.prop.glow; s.scale.setScalar(2.4); a.mesh.add(s); }
    }
  }
  // Re-bake a disguised Mimic's colours at its current spot (only when it moved or turned).
  function rebake(a) {
    const b = a.baked;
    const key = `${a.x.toFixed(2)},${a.y.toFixed(2)},${a.z.toFixed(2)},${a.yaw.toFixed(3)}`;
    if (key === b.lastKey) return;
    b.lastKey = key;
    const c = Math.cos(a.yaw), s = Math.sin(a.yaw), L = b.local;
    for (let i = 0, n = L.pos.length / 3; i < n; i++) {
      const x = L.pos[i * 3], z = L.pos[i * 3 + 2], nx = L.nrm[i * 3], nz = L.nrm[i * 3 + 2];
      b.wpos[i * 3] = a.x + x * c + z * s; b.wpos[i * 3 + 1] = a.y + L.pos[i * 3 + 1]; b.wpos[i * 3 + 2] = a.z - x * s + z * c;
      b.wnrm[i * 3] = nx * c + nz * s; b.wnrm[i * 3 + 1] = L.nrm[i * 3 + 1]; b.wnrm[i * 3 + 2] = -nx * s + nz * c;
    }
    colorize(b.wpos, b.wnrm, L.base, b.col);
    b.geo.attributes.color.needsUpdate = true;
  }
  const radiusOf = a => (a.role === 'seek' ? 0.38 : a.prop ? clamp(Math.min(a.prop.w, a.prop.d) / 2 * 0.9, 0.2, 0.6) : 0.36);
  const hiders = () => actors.filter(a => a.role === 'hide');
  const seekers = () => actors.filter(a => a.role === 'seek');
  const aliveHiders = () => hiders().filter(a => !a.out);
  // Box a Mimic occupies (for rays and seeing).
  function actorBox(a) {
    if (a.role === 'hide' && a.prop) { const f = footprint(a.prop, a.x, a.z, a.yaw); return { ...f, y0: a.y, y1: a.y + a.prop.h }; }
    const r = a.role === 'seek' ? 0.38 : 0.42;
    return { x0: a.x - r, x1: a.x + r, z0: a.z - r, z1: a.z + r, y0: a.y, y1: a.y + (a.role === 'seek' ? 1.55 : 0.8) };
  }

  function morph(a, t) {
    if (a.prop === t) return;
    a.prop = t;
    setForm(a);
    burst(a.x, a.y + 0.6, a.z, a.color, 22, 3.5, 0.6, 2);
    if (a === me) { sfx.morph(); addFeed(`You're a ${t.name.toLowerCase()} now`); }
  }
  function taunt(a, pick = -1) {
    if (a.out || a.role !== 'hide' || phase !== 'seek') return false;
    if (pick < 0 && a.tauntCd > 0) return false;
    a.tauntCd = 10; a.taunts++;
    const ti = pick >= 0 ? pick % TAUNTS.length : Math.floor(Math.random() * TAUNTS.length);
    const text = TAUNTS[ti];
    // Online, our own taunts and the host's bots' taunts go to the room.
    if (net && pick < 0 && (a === me || (a.isBot && party.isHost))) party.send('taunt', { a: a.id, i: ti });
    const s = labelSprite(text, '#fff', 'rgba(255,255,255,.92)');
    s.scale.set(3.6, 0.8, 1);
    scene.add(s);
    bubbles.push({ s, a, t: 2.2 });
    burst(a.x, a.y + 1.2, a.z, '#ffe66b', 14, 2.5, 0.6, 1);
    if (a === me || dist(a, me) < 14) sfx.taunt();
    // Seekers nearby hear it.
    for (const s2 of seekers()) if (s2.isBot && dist(s2, a) < 18) { s2.ai.heard = { x: a.x + rnd(-2, 2), z: a.z + rnd(-2, 2), t: 8 }; s2.ai.sus.set(a, (s2.ai.sus.get(a) || 0) + 0.25); }
    if (a === me) { taunts++; addFeed('Taunt! +60'); }
    return true;
  }
  const dist = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.z - b.z) : Infinity);

  // ---------- Rays ----------
  function rayBox(ox, oy, oz, dx, dy, dz, b) {
    let t0 = 0, t1 = Infinity;
    for (const [o, d, lo, hi] of [[ox, dx, b.x0, b.x1], [oy, dy, b.y0, b.y1], [oz, dz, b.z0, b.z1]]) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return Infinity; continue; }
      let a = (lo - o) / d, c = (hi - o) / d;
      if (a > c) [a, c] = [c, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, c);
      if (t0 > t1) return Infinity;
    }
    return t0;
  }
  // First thing a ray hits: { kind: 'wall' | 'prop' | 'actor', t, ref }.
  function castRay(ox, oy, oz, dx, dy, dz, maxT, skip) {
    let best = { kind: null, t: maxT, ref: null };
    for (const w of walls) { const t = rayBox(ox, oy, oz, dx, dy, dz, w); if (t < best.t) best = { kind: 'wall', t, ref: w }; }
    for (const p of props) { const t = rayBox(ox, oy, oz, dx, dy, dz, p); if (t < best.t) best = { kind: 'prop', t, ref: p }; }
    for (const a of actors) { if (a === skip || a.out) continue; const t = rayBox(ox, oy, oz, dx, dy, dz, actorBox(a)); if (t < best.t) best = { kind: 'actor', t, ref: a }; }
    if (dy < 0) { const t = -oy / dy; if (t < best.t) best = { kind: 'floor', t, ref: null }; }
    return best;
  }
  // Can a seeker at (a) see point (x, y, z)? Walls (not lintels) and tall props block.
  function canSee(a, x, y, z) {
    const ox = a.x, oy = 1.3, oz = a.z, dx = x - ox, dy = y - oy, dz = z - oz, d = Math.hypot(dx, dy, dz);
    for (const w of solidWalls) if (rayBox(ox, oy, oz, dx / d, dy / d, dz / d, w) < d - 0.3) return false;
    for (const p of props) if (p.y1 > 1.6 && rayBox(ox, oy, oz, dx / d, dy / d, dz / d, p) < d - 0.6) return false;
    return true;
  }

  // ---------- Movement ----------
  const GRAV = 22;
  function moveActor(a, wx, wz, speed, dt, jump) {
    const acc = a.ground ? 14 : 4;
    a.vx = lerp(a.vx, wx * speed, 1 - Math.exp(-acc * dt));
    a.vz = lerp(a.vz, wz * speed, 1 - Math.exp(-acc * dt));
    if (jump && a.ground) { a.vy = a.role === 'hide' && a.prop ? 5 : 6.5; a.ground = false; }
    a.vy -= GRAV * dt;
    a.x += a.vx * dt; a.z += a.vz * dt; a.y += a.vy * dt;
    if (a.y <= 0) { a.y = 0; a.vy = 0; a.ground = true; }
    // Push out of walls, furniture and other actors.
    const r = radiusOf(a);
    for (let it = 0; it < 2; it++) {
      for (const b of solidWalls) pushOut(a, b, r);
      for (const b of props) if (a.y < b.y1 - 0.1) pushOut(a, b, r);
    }
    for (const o of actors) {
      if (o === a || o.out) continue;
      const dx = a.x - o.x, dz = a.z - o.z, d = Math.hypot(dx, dz), min = r + radiusOf(o);
      if (d < min && d > 1e-4) { a.x += dx / d * (min - d) * 0.6; a.z += dz / d * (min - d) * 0.6; }
    }
    a.x = clamp(a.x, -23.6, 23.6); a.z = clamp(a.z, -17.6, 17.6);
    a.moving = Math.hypot(a.vx, a.vz);
  }
  function pushOut(a, b, r) {
    const cx = clamp(a.x, b.x0, b.x1), cz = clamp(a.z, b.z0, b.z1), dx = a.x - cx, dz = a.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) return;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); a.x = cx + dx / d * r; a.z = cz + dz / d * r; }
    else {
      const pen = [[a.x - b.x0, -1, 0], [b.x1 - a.x, 1, 0], [a.z - b.z0, 0, -1], [b.z1 - a.z, 0, 1]].sort((p, q) => p[0] - q[0])[0];
      a.x += pen[1] * (pen[0] + r); a.z += pen[2] * (pen[0] + r);
    }
  }

  // ---------- Input ----------
  const keys = {};
  let camYaw = 0, camPitch = 0.28, touchMove = { f: 0, l: 0, r: 0 };
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && $('overlay').hidden) e.preventDefault();
    if (e.repeat) return;
    keys[e.code] = true;
    if ((e.code === 'Escape' && !document.pointerLockElement) || e.code === 'KeyP') { if (state === 'play') pause(); return; }
    if (state !== 'play' || !me || me.out) return;
    if (e.code === 'KeyE') act();
    if (e.code === 'KeyR' && me.role === 'hide') { me.lock = !me.lock; addFeed(me.lock ? 'Rotation locked' : 'Rotation follows the camera'); }
    if (e.code === 'KeyF' && me.role === 'hide') { if (!taunt(me) && phase === 'seek') addFeed(`Taunt ready in ${Math.ceil(me.tauntCd)} s`); }
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  const canvas = renderer.domElement;
  canvas.addEventListener('click', () => {
    if (state !== 'play') return;
    if (document.pointerLockElement !== canvas) { const p = canvas.requestPointerLock?.(); p?.catch?.(() => {}); return; }
  });
  canvas.addEventListener('mousedown', e => { if (state === 'play' && document.pointerLockElement === canvas && e.button === 0) act(); });
  document.addEventListener('mousemove', e => {
    if (document.pointerLockElement !== canvas) return;
    camYaw -= e.movementX * 0.0024 * prefs.sens;
    camPitch = clamp(camPitch + e.movementY * 0.0022 * prefs.sens, -0.6, 1.2);
  });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && state === 'play' && !touchUsed) pause(); });
  // Touch: drag on the view to look; buttons to move and act.
  let touchUsed = false, drag = null;
  canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') { touchUsed = true; drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; } });
  canvas.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.id) { camYaw -= (e.clientX - drag.x) * 0.006; camPitch = clamp(camPitch + (e.clientY - drag.y) * 0.005, -0.6, 1.2); drag.x = e.clientX; drag.y = e.clientY; } });
  canvas.addEventListener('pointerup', () => { drag = null; });
  for (const [id, k] of [['t-left', 'l'], ['t-right', 'r'], ['t-fwd', 'f']]) {
    const b = $(id);
    b.addEventListener('pointerdown', e => { e.preventDefault(); touchUsed = true; touchMove[k] = 1; });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => { touchMove[k] = 0; });
  }
  $('t-act').addEventListener('pointerdown', e => { e.preventDefault(); if (state === 'play') act(); });
  $('t-lock').addEventListener('pointerdown', e => { e.preventDefault(); if (state === 'play' && me?.role === 'hide') me.lock = !me.lock; });
  $('t-taunt').addEventListener('pointerdown', e => { e.preventDefault(); if (state === 'play' && me) taunt(me); });

  // What's under the crosshair (from the camera).
  const camDir = new THREE.Vector3();
  function aimTarget(maxT) {
    camera.getWorldDirection(camDir);
    // Start the ray level with the player, so things behind them don't count.
    const skipT = camDist * 0.9, o = camera.position;
    return castRay(o.x + camDir.x * skipT, o.y + camDir.y * skipT, o.z + camDir.z * skipT, camDir.x, camDir.y, camDir.z, maxT, me);
  }
  function act() {
    if (!me || me.out || state !== 'play') return;
    if (me.role === 'hide') {
      const hit = aimTarget(7);
      if (hit.kind === 'prop') morph(me, hit.ref.t);
      else if (hit.kind === 'actor' && hit.ref.role === 'hide' && hit.ref.prop) morph(me, hit.ref.prop);
      return;
    }
    if (phase !== 'seek' || me.flashCd > 0) return;
    if (me.battery < BAT_WRONG * 0.5) { addFeed('Flash battery too low!'); sfx.wrong(); return; }
    flash(me, aimTarget(FLASH_RANGE));
  }
  // A Seeker's flash. hit comes from a ray; tags a Mimic, or costs battery.
  function flash(s, hit) {
    s.flashCd = 0.45;
    if (s === me) { flashes++; flashFx(0.5); }
    sfx.flash();
    const ox = s.x, oz = s.z;
    if (hit.kind === 'actor' && hit.ref.role === 'hide' && !hit.ref.out) return tag(s, hit.ref);
    s.battery = Math.max(0, s.battery - (hit.kind === 'prop' ? BAT_WRONG : BAT_MISS));
    if (s === me) {
      if (hit.kind === 'prop') { wrong++; sfx.wrong(); addFeed(`Just a ${hit.ref.t.name.toLowerCase()}. −${BAT_WRONG} battery`); }
    }
    if (hit.kind === 'prop') burst(hit.ref.x, 1, hit.ref.z, '#fff6c4', 10, 2, 0.4, 0);
    // Mimics near a wrong flash may get nervous (bots).
    for (const h of aliveHiders()) if (h.isBot && Math.hypot(h.x - ox, h.z - oz) < 7 && Math.random() < diff.align * 0.25) h.ai.nervous = 1.5;
  }
  function tag(s, h, heard = false) {
    if (h.out) return;
    if (net && !heard) party.send('tag', { s: s.id, h: h.id, t: Math.round(roundT * 10) / 10 });
    h.out = true; h.outAt = roundT;
    s.tags++;
    burst(h.x, h.y + 0.8, h.z, h.color, 40, 5, 0.9, 3);
    burst(h.x, h.y + 0.8, h.z, '#ffffff', 20, 3, 0.6, 1);
    h.mesh.visible = false; h.shadow.visible = false;
    if (h.label) h.label.visible = false;
    if (s === me) { tags++; sfx.found(); banner('Found one!', `${h.name} was the ${h.prop ? h.prop.name.toLowerCase() : 'blob'}`, 1400); }
    else if (h === me) { sfx.caught(); banner('Spotted!', `${s.name} flashed you`, 1800); }
    else sfx.found();
    addFeed(`${s === me ? 'You' : s.name} found ${h === me ? 'you' : h.name}${h.prop ? ` (${h.prop.name.toLowerCase()})` : ''}`);
    if (!aliveHiders().length && (!net || party.isHost)) endRound();
  }

  // ---------- Bots ----------
  function botHide(a, dt) {
    const ai = a.ai;
    if (!ai.plan) planHide(a);
    const p = ai.plan;
    ai.nervous = Math.max(0, (ai.nervous || 0) - dt);
    // Nervous (a wrong flash landed close): a careful Mimic stays still, a clumsy one shuffles.
    const fidget = ai.nervous > 0 && Math.random() < 0.35 - diff.align * 0.3;
    if (!p.arrived) {
      if (!a.path.length) a.path = findPath(a.x, a.z, p.x, p.z);
      const wp = a.path[0];
      let wx = 0, wz = 0;
      if (wp) {
        const dx = wp[0] - a.x, dz = wp[1] - a.z, d = Math.hypot(dx, dz);
        if (d < 0.5) a.path.shift(); else { wx = dx / d; wz = dz / d; }
      } else {
        const dx = p.x - a.x, dz = p.z - a.z, d = Math.hypot(dx, dz);
        if (d < 0.35) p.arrived = true; else { wx = dx / d; wz = dz / d; }
      }
      if (wx || wz) a.yaw = Math.atan2(wx, wz);
      moveActor(a, wx, wz, 4.2, dt, false);
      if (Math.hypot(p.x - a.x, p.z - a.z) < 0.35) p.arrived = true;
      // Morph on the way once close to the room, or when seeking starts.
      if (!a.prop && (Math.hypot(p.x - a.x, p.z - a.z) < 6 || phase === 'seek')) morph(a, p.type);
      if (phase === 'seek' && roundT > 4 && !p.arrived) p.arrived = true; // ran out of time: freeze here
    } else {
      if (!a.prop) morph(a, p.type);
      a.yaw = lerp(a.yaw, p.yaw, 0.2);
      moveActor(a, fidget ? rnd(-1, 1) : 0, fidget ? rnd(-1, 1) : 0, 1.2, dt, false);
      // Taunt now and then (bolder bots taunt more), not when a Seeker is right there.
      if (phase === 'seek' && a.tauntCd <= 0 && Math.random() < dt / (diff.id === 'easy' ? 14 : 26) && !seekers().some(s => dist(s, a) < 7)) taunt(a);
    }
  }
  // Pick where to hide and what to be. Smarter bots choose a prop that belongs in the room, line up
  // with the walls, and hide next to furniture of the same kind.
  function planHide(a) {
    const rooms = ROOMS.filter(r => r.id !== 'foyer' || Math.random() < 0.3);
    const taken = actors.filter(o => o !== a && o.ai.plan).map(o => o.ai.plan.room);
    const free = rooms.filter(r => !taken.includes(r.id));
    const room = (free.length ? free : rooms)[Math.floor(Math.random() * (free.length || rooms.length))];
    const native = props.filter(p => p.room === room.id && p.t.h < 2.3);
    const smart = Math.random() < diff.pick;
    const type = smart ? native[Math.floor(Math.random() * native.length)].t : Object.values(TYPES)[Math.floor(Math.random() * Object.keys(TYPES).length)];
    let best = null, bestS = -Infinity;
    for (let k = 0; k < 80; k++) {
      const x = rnd(room.x0 + 1, room.x1 - 1), z = rnd(room.z0 + 1, room.z1 - 1);
      const yaw = smart && Math.random() < diff.align ? Math.floor(Math.random() * 4) * PI / 2 : rnd(0, TAU);
      const f = footprint(type, x, z, yaw, 0.15);
      if (props.some(p => overlap(f, p)) || solidWalls.some(w => overlap(f, w))) continue;
      if (actors.some(o => o !== a && o.ai.plan && Math.hypot(o.ai.plan.x - x, o.ai.plan.z - z) < 2)) continue;
      if (DOORS.some(([dx, dz]) => Math.hypot(dx - x, dz - z) < 2.5)) continue;
      let s = Math.random();
      if (smart) {
        const same = props.filter(p => p.t === type && Math.hypot(p.x - x, p.z - z) < 3).length;
        const near = props.filter(p => Math.hypot(p.x - x, p.z - z) < 2.2).length;
        const wallD = Math.min(x - room.x0, room.x1 - x, z - room.z0, room.z1 - z);
        s += same * 1.5 + near * 0.6 + (wallD < 1.5 ? 1 : 0);
      }
      if (s > bestS) { bestS = s; best = { x, z, yaw }; }
    }
    best ||= { x: (room.x0 + room.x1) / 2, z: (room.z0 + room.z1) / 2, yaw: 0 };
    a.ai.plan = { room: room.id, type, ...best, arrived: false };
    a.path = [];
  }

  // How odd a disguised Mimic looks right now (to a Seeker bot), per second.
  function oddness(h) {
    if (!h.prop) return 3.5; // a blob in plain sight
    const room = roomAt(h.x, h.z);
    let k = 1;
    if (h.moving > 0.4) k *= 7;
    if (room && !room.types.has(h.prop.id)) k *= 2.6;
    const off = Math.abs(angDiff(h.yaw, Math.round(h.yaw / (PI / 2)) * PI / 2));
    if (off > 0.15) k *= 1.6;
    if (props.some(p => p.t === h.prop && Math.hypot(p.x - h.x, p.z - h.z) < 3)) k *= 0.7;
    return k;
  }
  function botSeek(s, dt) {
    const ai = s.ai;
    s.flashCd = Math.max(0, s.flashCd - dt);
    if (phase !== 'seek') return;
    ai.t -= dt;
    if (ai.heard) { ai.heard.t -= dt; if (ai.heard.t <= 0) ai.heard = null; }
    // Look for Mimics: suspicion builds while one is in view.
    if (ai.t <= 0) {
      ai.t = 0.25;
      for (const h of aliveHiders()) {
        const d = dist(s, h);
        if (d > 13) continue;
        const ang = Math.abs(angDiff(Math.atan2(h.x - s.x, h.z - s.z), s.yaw));
        if (ang > 1.05 && d > 2.2) continue;
        if (!canSee(s, h.x, h.y + 0.5, h.z)) continue;
        const near = clamp(1.5 - d / 10, 0.25, 1.4);
        ai.sus.set(h, (ai.sus.get(h) || 0) + NOTICE * diff.notice * oddness(h) * near * 0.25);
      }
      // Suspicious enough? Go flash it. Otherwise sometimes flash a real prop out of doubt.
      let target = null, top = 0;
      for (const [h, v] of ai.sus) if (!h.out && v > top) { top = v; target = h; }
      ai.chase = top > 0.9 ? target : null;
      if (!ai.chase && s.battery > 60 && Math.random() < 0.012 * (2 - diff.notice * 0.6)) {
        const near = props.filter(p => dist(s, p) < 6 && canSee(s, p.x, 0.6, p.z));
        if (near.length) { const p = near[Math.floor(Math.random() * near.length)]; s.yaw = Math.atan2(p.x - s.x, p.z - s.z); flash(s, { kind: 'prop', ref: p }); }
      }
    }
    let wx = 0, wz = 0, speed = 4.4;
    if (ai.chase && !ai.chase.out) {
      const h = ai.chase, d = dist(s, h);
      const want = Math.atan2(h.x - s.x, h.z - s.z);
      s.yaw += angDiff(want, s.yaw) * (1 - Math.exp(-8 * dt));
      if (d < 7 && Math.abs(angDiff(want, s.yaw)) < 0.12 && s.flashCd <= 0 && canSee(s, h.x, h.y + 0.5, h.z)) {
        flash(s, { kind: 'actor', ref: h });
        ai.sus.delete(h);
        ai.chase = null;
        s.path = [];
        return;
      }
      if (d > 4) { if (!s.path.length || ai.repathT <= 0) { s.path = findPath(s.x, s.z, h.x, h.z); ai.repathT = 1; } }
      else s.path = [];
      ai.repathT = (ai.repathT || 0) - dt;
    } else {
      // Patrol: walk to a spot in a room (or toward a heard taunt), look around on arrival.
      if (!s.path.length) {
        ai.look -= dt;
        if (ai.look > 0) { s.yaw += dt * 1.6 * (ai.lookDir || 1); moveActor(s, 0, 0, 0, dt, false); return; }
        let gx, gz;
        if (ai.heard) { gx = ai.heard.x; gz = ai.heard.z; ai.heard = null; }
        else {
          const r = ROOMS[Math.floor(Math.random() * ROOMS.length)];
          gx = rnd(r.x0 + 2, r.x1 - 2); gz = rnd(r.z0 + 2, r.z1 - 2);
        }
        s.path = findPath(s.x, s.z, gx, gz);
        ai.look = rnd(1.2, 2.6); ai.lookDir = Math.random() < 0.5 ? -1 : 1;
      }
    }
    const wp = s.path[0];
    if (wp) {
      const dx = wp[0] - s.x, dz = wp[1] - s.z, d = Math.hypot(dx, dz);
      if (d < 0.5) s.path.shift(); else { wx = dx / d; wz = dz / d; if (!ai.chase) s.yaw += angDiff(Math.atan2(wx, wz), s.yaw) * (1 - Math.exp(-6 * dt)); }
    }
    moveActor(s, wx, wz, speed, dt, false);
  }

  // ---------- Camera ----------
  let camDist = 4;
  const camTarget = new THREE.Vector3(), camPos = new THREE.Vector3();
  function updateCamera(dt) {
    if (state === 'menu' || !me) {
      const t = performance.now() / 1000 * 0.08;
      camera.position.set(Math.sin(t) * 40, 26, Math.cos(t) * 32);
      camera.lookAt(0, 0, 0);
      return;
    }
    let f = me;
    if (me.out) f = seekers().find(s => !s.isBot) || seekers()[0] || me;
    const big = f.role === 'hide' && f.prop ? Math.max(f.prop.h, f.prop.w) : 1.2;
    const want = 3.2 + big * 1.1;
    const headY = f.y + (f.role === 'seek' ? 1.45 : f.prop ? f.prop.h * 0.8 + 0.3 : 0.9);
    camTarget.set(f.x, headY, f.z);
    const cp = Math.cos(camPitch), dx = -Math.sin(camYaw) * cp, dy = Math.sin(camPitch), dz = -Math.cos(camYaw) * cp;
    // Pull the camera in if a wall is between it and the player.
    let d = want;
    for (const w of walls) { const t = rayBox(camTarget.x, camTarget.y, camTarget.z, dx, dy, dz, w); if (t < d) d = Math.max(0.6, t - 0.25); }
    camDist = lerp(camDist, d, d < camDist ? 1 : 1 - Math.exp(-4 * dt));
    camPos.set(camTarget.x + dx * camDist, Math.max(0.3, camTarget.y + dy * camDist), camTarget.z + dz * camDist);
    camera.position.copy(camPos);
    camera.lookAt(camTarget.x - dx * 4, camTarget.y - dy * 4 + 0.4, camTarget.z - dz * 4);
  }

  // ---------- HUD ----------
  const hudEl = $('mm-hud');
  let bannerT = 0, lastHud = '', flashT = 0;
  function banner(big, small = '', ms = 1200) {
    const b = $('mm-banner'); b.querySelector('b').textContent = big; b.querySelector('small').textContent = small; b.classList.add('on'); bannerT = ms / 1000;
  }
  function addFeed(text) { feed.unshift({ text, t: 4.5 }); if (feed.length > 5) feed.pop(); lastHud = ''; }
  function flashFx(a) { flashT = a; }
  const fmt = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let aimHint = '';
  function updateHud(dt) {
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('mm-banner').classList.remove('on'); }
    if (flashT > 0) { flashT = Math.max(0, flashT - dt * 2.5); $('mm-flash').style.opacity = flashT; }
    for (const f of feed) f.t -= dt;
    if (feed.length && feed[feed.length - 1].t <= 0) { feed.pop(); lastHud = ''; }
    if (!me) return;
    const left = phase === 'hide' ? phaseT : phaseT;
    const blind = me.role === 'seek' && phase === 'hide';
    $('mm-blind').hidden = !blind;
    if (blind) $('mm-count').textContent = Math.ceil(phaseT);
    // Crosshair: what would E / click do?
    aimHint = '';
    let hot = false;
    if (!me.out && state === 'play') {
      if (me.role === 'hide') {
        const hit = aimTarget(7);
        const t = hit.kind === 'prop' ? hit.ref.t : hit.kind === 'actor' && hit.ref.role === 'hide' ? hit.ref.prop : null;
        if (t && t !== me.prop) { aimHint = `<kbd>E</kbd> become the ${t.name.toLowerCase()}`; hot = true; }
        else if (!me.prop) aimHint = 'Aim at furniture and press <kbd>E</kbd> to disguise';
        else if (phase === 'seek' && me.tauntCd <= 0) aimHint = `<kbd>F</kbd> taunt for +60 · <kbd>R</kbd> ${me.lock ? 'unlock' : 'lock'} rotation`;
        else aimHint = `<kbd>R</kbd> ${me.lock ? 'unlock' : 'lock'} rotation${phase === 'seek' ? ` · taunt in ${Math.ceil(me.tauntCd)}s` : ''}`;
      } else if (phase === 'seek') { const hit = aimTarget(FLASH_RANGE); hot = hit.kind === 'prop' || hit.kind === 'actor'; aimHint = hot ? 'Click to flash' : ''; }
    }
    $('mm-cross').className = 'mm-cross' + (hot ? ' hot' : '');
    $('mm-cross').style.display = me.out ? 'none' : '';
    const roster = actors.map(a => `${a.name}${a.out}${a.prop?.id || ''}`).join('|');
    const key = [phase, Math.ceil(phaseT), me.out, me.prop?.id, me.lock, Math.round(me.battery), aimHint, roster, feed.map(f => f.text).join('/'), me.tauntCd > 0].join('#');
    if (key === lastHud) return;
    lastHud = key;
    $('mm-phase').textContent = phase === 'hide' ? (me.role === 'hide' ? 'Hide!' : 'Mimics are hiding') : phaseT <= HINT_T ? 'Seek · sparkles on!' : 'Seek!';
    $('mm-clock').textContent = fmt(left);
    const role = $('mm-role');
    if (me.role === 'hide') role.innerHTML = me.out ? '👻 Found!<i>Watching the Seekers</i>' : `🪑 Mimic${me.prop ? `: ${me.prop.name}` : ''}<i>${me.prop ? (me.lock ? 'Rotation locked' : 'Hold still to blend in') : 'Not disguised yet!'}</i>`;
    else role.innerHTML = `📸 Seeker<i>Battery</i><div class="mm-bat ${me.battery < 30 ? 'low' : ''}"><div style="width:${me.battery / BAT_MAX * 100}%"></div></div>`;
    $('mm-roster').innerHTML = `<div><span>Mimics left</span><b>${aliveHiders().length}/${hiders().length}</b></div>` + actors.filter(a => a.role === 'hide').map(a => `<div class="${a.out ? 'out' : ''} ${a === me ? 'me' : ''}"><span><span style="color:${a.color}">●</span> ${esc(a === me ? 'You' : a.name)}</span><span>${a.out ? (a.prop ? a.prop.name : 'blob') : '?'}</span></div>`).join('');
    $('mm-prompt').innerHTML = aimHint;
    $('mm-feed').innerHTML = feed.slice().reverse().map(f => `<div>${esc(f.text)}</div>`).join('');
    $('s-score').textContent = score().toLocaleString();
  }

  // ---------- Round flow ----------
  const ui = Arcade.overlay($('overlay'));
  const overlayEl = $('overlay');
  function clearActors() {
    for (const a of actors) { scene.remove(a.mesh, a.shadow); if (a.label) scene.remove(a.label); }
    for (const b of bubbles) scene.remove(b.s);
    actors = []; bubbles = []; feed = []; me = null;
  }
  function startRound() {
    diff = DIFFS[prefs.diff] || DIFFS[1];
    clearActors();
    const role = prefs.role === 'random' ? (Math.random() < 0.5 ? 'hide' : 'seek') : prefs.role;
    const names = NAMES.slice().sort(() => Math.random() - 0.5);
    me = makeActor('You', role, role === 'hide' ? HIDER_COLORS[0] : SEEKER_COLORS[0], false);
    actors.push(me);
    let hi = role === 'hide' ? 1 : 0, si = role === 'seek' ? 1 : 0;
    while (hi < HIDERS) actors.push(makeActor(names.pop(), 'hide', HIDER_COLORS[hi++], true));
    while (si < SEEKERS) actors.push(makeActor(names.pop(), 'seek', SEEKER_COLORS[si++], true));
    // Everyone starts in the foyer; Seekers by the front door.
    actors.forEach((a, i) => {
      if (a.role === 'seek') { a.x = -1.5 + (i % 2) * 3; a.z = -15.5; a.yaw = 0; }
      else { const k = i; a.x = -3 + (k % 4) * 2; a.z = -6 - Math.floor(k / 4) * 1.5; a.yaw = 0; }
    });
    camYaw = 0; camPitch = 0.3;
    phase = 'hide'; phaseT = HIDE_T; roundT = 0; hintT = 0;
    flashes = wrong = tags = taunts = 0; survived = 0;
    $('mm-tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
    state = 'play';
    hudEl.hidden = false;
    ui.hide();
    $('s-role').textContent = role === 'hide' ? 'Mimic' : 'Seeker';
    banner(role === 'hide' ? 'You are a Mimic!' : 'You are a Seeker!', role === 'hide' ? 'Hide! Aim at furniture and press E' : 'Count to 30… then find them all', 2400);
    Arcade.countPlay();
    if (!touchUsed) { const p = canvas.requestPointerLock?.(); p?.catch?.(() => {}); }
  }
  function score() {
    if (!me) return 0;
    let s;
    if (me.role === 'hide') s = Math.floor((me.out ? me.outAt : roundT) * 4) + taunts * 60 + (state === 'over' && !me.out ? 600 : 0);
    else s = tags * 350 + (state === 'over' && !aliveHiders().length ? Math.ceil(phaseT) * 6 + 300 : 0);
    return Math.round(s * diff.mult);
  }
  function endRound() {
    if (state !== 'play') return;
    if (net) return netEndRound();
    state = 'over';
    if (document.pointerLockElement) document.exitPointerLock?.();
    hudEl.hidden = true;
    $('mm-blind').hidden = true;
    const hidersWin = aliveHiders().length > 0;
    const won = me.role === 'hide' ? !me.out : !hidersWin;
    if (won) sfx.win(); else sfx.lose();
    if (me.role === 'hide' && !me.out) {
      Arcade.flag('mimic-mansion-survive');
      if (diff.id === 'hard') Arcade.flag('mimic-mansion-hard');
      if (taunts >= 5) Arcade.flag('mimic-mansion-taunt');
    }
    if (me.role === 'seek' && !hidersWin) {
      Arcade.flag('mimic-mansion-seek');
      if (wrong === 0) Arcade.flag('mimic-mansion-sharp');
      if (SEEK_T - phaseT <= 60) Arcade.flag('mimic-mansion-speedy');
    }
    const rows = actors.filter(a => a.role === 'hide').map(a => `<tr class="${a === me ? 'me' : ''}"><td><span style="color:${a.color}">●</span> ${esc(a === me ? 'You' : a.name)}</td><td>${a.prop ? a.prop.name : 'blob'}</td><td>${a.out ? `found at ${fmt(a.outAt - HIDE_T)}` : 'survived!'}</td></tr>`).join('')
      + actors.filter(a => a.role === 'seek').map(a => `<tr class="${a === me ? 'me' : ''}"><td><span style="color:${a.color}">●</span> ${esc(a === me ? 'You' : a.name)}</td><td>Seeker</td><td>${a.tags} found</td></tr>`).join('');
    const title = me.role === 'hide' ? (me.out ? 'Spotted!' : 'You blended in! 🪑') : (!hidersWin ? 'Found them all! 📸' : 'The Mimics got away');
    const line = me.role === 'hide' ? `${diff.name} Seekers · ${taunts} taunt${taunts === 1 ? '' : 's'}${me.prop ? ` · disguised as a ${me.prop.name.toLowerCase()}` : ''}` : `${diff.name} Mimics · ${tags} found · ${flashes} flash${flashes === 1 ? '' : 'es'}, ${wrong} wrong`;
    setTimeout(() => {
      Arcade.finish(ui, {
        score: score(),
        title,
        lines: [line],
        html: `<table class="mm-table">${rows}</table><div class="menu" style="margin-bottom:8px"><button class="btn secondary" type="button" data-menu>Change role or bots</button></div>`,
        button: 'Play again',
        onAction: startRound,
      });
      $('best').textContent = Arcade.getBest(ID).toLocaleString();
      overlayEl.querySelector('[data-menu]')?.addEventListener('click', showMenu);
    }, 1200);
  }
  function pause() {
    if (state !== 'play') return;
    if (net) return netPause();
    state = 'paused';
    if (document.pointerLockElement) document.exitPointerLock?.();
    ui.show({
      title: 'Paused',
      html: `<p>${me.role === 'hide' ? 'Mimic' : 'Seeker'} · ${fmt(phaseT)} left in this phase</p>
        <div class="row" style="align-items:center;margin:8px 0"><span style="flex:1;text-align:left;font-size:13px">Mouse speed</span>
        <button class="btn secondary" type="button" data-sens="-0.1">−</button><b data-sensv style="width:48px">${prefs.sens.toFixed(1)}</b><button class="btn secondary" type="button" data-sens="0.1">+</button></div>
        <div class="menu"><button class="btn secondary" type="button" data-quit>Quit round</button></div>`,
      button: 'Resume',
      onAction: () => { state = 'play'; ui.hide(); if (!touchUsed) { const p = canvas.requestPointerLock?.(); p?.catch?.(() => {}); } },
      onRender: p => {
        p.querySelectorAll('[data-sens]').forEach(b => b.addEventListener('click', () => { prefs.sens = clamp(Math.round((prefs.sens + +b.dataset.sens) * 10) / 10, 0.3, 3); savePrefs(); p.querySelector('[data-sensv]').textContent = prefs.sens.toFixed(1); }));
        p.querySelector('[data-quit]').addEventListener('click', showMenu);
      },
    });
  }
  Arcade.onBlur(() => { if (state === 'play' && overlayEl.hidden) pause(); });
  function showMenu() {
    if (party.on) party.leave(false);
    net = null;
    state = 'menu';
    hudEl.hidden = true;
    $('mm-blind').hidden = true;
    clearActors();
    const pick = (list, cur, key, label) => `<p class="mm-label">${label}</p><div class="mm-pick">${list.map((x, i) => `<button class="btn ${i === cur ? '' : 'secondary'}" type="button" data-${key}="${i}">${x.name}<small>${x.desc}</small></button>`).join('')}</div>`;
    ui.show({
      title: '',
      html: `<div class="mm-title">MIMIC MANSION</div>
        <div class="mm-sub">Hide and seek with furniture. Six rooms, four Mimics, two Seekers.</div>
        <div class="mm-roles">
          <button type="button" data-role="hide" class="${prefs.role === 'hide' ? 'on' : ''}"><b>🪑 Mimic</b><span>Turn into any prop you aim at (<b>E</b>), hold still and blend in. Survive 2:30. Taunt (<b>F</b>) for bonus points.</span></button>
          <button type="button" data-role="seek" class="${prefs.role === 'seek' ? 'on' : ''}"><b>📸 Seeker</b><span>Count to 30, then flash suspicious furniture to find all four Mimics. Wrong flashes drain your battery.</span></button>
        </div>
        ${pick(DIFFS, prefs.diff, 'diff', 'Bots')}
        ${party.html('Online prop hunt · 2 to 10 players, bots fill the gaps')}
        <p class="mm-tip">💡 ${TIPS[Math.floor(Math.random() * TIPS.length)]}</p>`,
      button: 'Start round',
      onAction: startRound,
      onRender: p => {
        p.querySelector('h2')?.remove();
        p.querySelectorAll('[data-role]').forEach(b => b.addEventListener('click', () => { prefs.role = b.dataset.role; savePrefs(); showMenu(); }));
        p.querySelectorAll('[data-diff]').forEach(b => b.addEventListener('click', () => { prefs.diff = +b.dataset.diff; savePrefs(); showMenu(); }));
        party.wire(p);
      },
    });
  }

  // ---------- Online (party.js) ----------
  // net: { id, spark, sendT, worldT }   actors carry id = roster slot (bots 100+)
  let net = null;
  const party = Party.create({
    ui, title: 'Mimic Mansion', max: 10, min: 2,
    bots: n => Math.max(0, 6 - n),
    botNames: NAMES,
    startData: roster => {
      // Seekers: 2 (3 from nine players up). Humans get a fair share of the Seeker seats.
      const total = roster.length, nSeek = total >= 9 ? 3 : 2;
      const humans = roster.filter(r => !r.bot).sort(() => Math.random() - 0.5), bots = roster.filter(r => r.bot);
      const humanSeek = Math.max(1, Math.min(humans.length - 1 || 1, Math.round(humans.length * nSeek / total)));
      const seek = [...humans.slice(0, humanSeek), ...bots.slice(0, Math.max(0, nSeek - humanSeek))].map(r => r.slot);
      return { seek, diff: prefs.diff };
    },
    onStart: m => startOnline(m),
    onState: (slot, st) => {
      const a = net && actors.find(x => x.id === slot && x.remote);
      if (!a || !st) return;
      a.tx = +st.x || 0; a.ty = +st.y || 0; a.tz = +st.z || 0; a.tyaw = +st.r || 0; a.moving = +st.m || 0;
      if (a.role === 'seek') a.battery = +st.b || 0;
      const t = st.p ? TYPES[st.p] : null;
      if (a.role === 'hide' && t !== a.prop && (t || !st.p)) { if (t) morph(a, t); }
      if (a.tx != null && a.x === 0 && a.z === 0) { a.x = a.tx; a.y = a.ty; a.z = a.tz; }
    },
    onWorld: w => { if (net && !party.isHost && w?.id === net.id) applyWorld(w); },
    onEvent: (from, type, d) => {
      if (!net || state !== 'play' || !d) return;
      const byId = id => actors.find(a => a.id === id);
      if (type === 'tag') {
        const sk = byId(d.s), h = byId(d.h);
        if (sk && h && h.role === 'hide' && sk.role === 'seek') { tag(sk, h, true); if (typeof d.t === 'number') h.outAt = d.t; }
      } else if (type === 'taunt') {
        const a = byId(d.a);
        if (a) taunt(a, d.i | 0);
      }
    },
    onLeft: slot => {
      const a = net && actors.find(x => x.id === slot && x.remote);
      if (!a) return;
      addFeed(`${a.name} left`);
      a.out = true; a.left = true; a.mesh.visible = false; a.shadow.visible = false; if (a.label) a.label.visible = false;
      if (party.isHost && state === 'play') {
        if (!aliveHiders().length || !seekers().some(s => !s.left)) endRound();
      }
    },
    onHost: () => {
      // The old host left mid-round: take over the clock and the bots from where they are.
      if (!net) return;
      for (const a of actors) {
        if (!a.isBot || a.out) continue;
        a.path = [];
        a.x = a.tx ?? a.x; a.z = a.tz ?? a.z;
        if (a.role === 'hide') a.ai.plan = { room: roomAt(a.x, a.z)?.id || 'foyer', type: a.prop || Object.values(TYPES)[0], x: a.x, z: a.z, yaw: a.yaw, arrived: phase === 'seek' };
      }
      if (state === 'play' && (!aliveHiders().length || !seekers().some(s => !s.left))) endRound();
    },
    onEnd: res => {
      netFlags(res);
      if (state === 'play') state = 'over';
      if (document.pointerLockElement) document.exitPointerLock?.();
      hudEl.hidden = true; $('mm-blind').hidden = true;
      $('s-score').textContent = '0';
    },
    onRoom: () => { state = 'menu'; hudEl.hidden = true; $('mm-blind').hidden = true; clearActors(); },
    onExit: () => { net = null; showMenu(); },
  });

  function startOnline(m) {
    diff = DIFFS[m.data?.diff ?? 1] || DIFFS[1];
    clearActors();
    const seek = new Set(m.data?.seek || []);
    let hi = 0, si = 0;
    net = { id: m.id, spark: 0, sawSpark: 0, sendT: 0, worldT: 0 };
    for (const r of m.roster.slice(0, 10)) {
      const role = seek.has(r.slot) ? 'seek' : 'hide';
      const color = role === 'hide' ? HIDER_COLORS[hi++ % HIDER_COLORS.length] : SEEKER_COLORS[si++ % SEEKER_COLORS.length];
      const mine = r.slot === m.me;
      const a = makeActor(mine ? 'You' : r.name, role, color, !!r.bot, r.slot, !r.bot && !mine);
      actors.push(a);
      if (mine) me = a;
    }
    if (!me) { me = actors.find(a => !a.isBot) || actors[0]; }
    let ki = 0;
    actors.forEach((a, i) => {
      if (a.role === 'seek') { a.x = -2.4 + (i % 3) * 2.4; a.z = -15.5; a.yaw = 0; }
      else { const k = ki++; a.x = -4 + (k % 5) * 2; a.z = -6 - Math.floor(k / 5) * 1.5; a.yaw = 0; }
      a.tx = a.x; a.ty = a.y; a.tz = a.z; a.tyaw = a.yaw;
    });
    camYaw = 0; camPitch = 0.3;
    phase = 'hide'; phaseT = HIDE_T; roundT = 0; hintT = 0;
    flashes = wrong = tags = taunts = 0; survived = 0;
    $('mm-tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
    state = 'play';
    hudEl.hidden = false;
    ui.hide();
    $('s-role').textContent = me.role === 'hide' ? 'Mimic' : 'Seeker';
    banner(me.role === 'hide' ? 'You are a Mimic!' : 'You are a Seeker!', me.role === 'hide' ? 'Hide! Aim at furniture and press E · click to look around' : 'Count to 30… then find them all · click to look around', 2600);
    if (!touchUsed) { const p = canvas.requestPointerLock?.(); p?.catch?.(() => {}); }
  }

  // Someone else's character: run on toward their last reported spot.
  function follow(a, dt) {
    if (a.tx == null) return;
    const k = 1 - Math.exp(-12 * dt);
    a.x += (a.tx - a.x) * k; a.y += (a.ty - a.y) * k; a.z += (a.tz - a.z) * k;
    a.yaw += angDiff(a.tyaw, a.yaw) * k;
  }

  const r2 = v => Math.round(v * 100) / 100;
  function netSend(dt) {
    net.sendT -= dt;
    if (net.sendT <= 0 && me && !me.out) {
      net.sendT = 1 / 12;
      party.state({ x: r2(me.x), y: r2(me.y), z: r2(me.z), r: r2(me.yaw), m: r2(me.moving), p: me.prop?.id || '', b: Math.round(me.battery) });
    }
    if (!party.isHost) return;
    net.worldT -= dt;
    if (net.worldT > 0) return;
    net.worldT = 1 / 10;
    party.world({
      id: net.id, ph: phase, t: r2(phaseT), rt: r2(roundT), sp: net.spark,
      b: actors.filter(a => a.isBot).map(a => [a.id, r2(a.x), r2(a.y), r2(a.z), r2(a.yaw), a.prop?.id || '', a.out ? 1 : 0, r2(a.moving)]),
    });
  }

  function applyWorld(w) {
    if (state !== 'play') return;
    if (w.ph === 'seek' && phase === 'hide') {
      phase = 'seek';
      sfx.go();
      banner('Ready or not!', me.role === 'seek' ? 'Find the Mimics' : 'Here they come. Hold still!', 1800);
      for (const h of hiders()) if (!h.isBot) h.tauntCd = 0;
    }
    if (Math.abs(phaseT - w.t) > 0.4) phaseT = w.t;
    roundT = w.rt;
    if (w.sp > net.sawSpark) {
      net.sawSpark = w.sp;
      for (const h of aliveHiders()) burst(h.x, h.y + (h.prop ? h.prop.h : 0.8) + 0.3, h.z, '#ffe66b', 24, 2.6, 1.1, -0.5);
      sfx.sparkle();
      if (phaseT > HINT_T - 1) addFeed('Mimics sparkle every 15 seconds now!');
    }
    for (const [id, x, y, z, yaw, p, out, mv] of w.b || []) {
      const a = actors.find(o => o.id === id);
      if (!a || a.out) continue;
      a.tx = x; a.ty = y; a.tz = z; a.tyaw = yaw; a.moving = mv;
      if (a.role === 'hide' && p && TYPES[p] && a.prop !== TYPES[p]) morph(a, TYPES[p]);
    }
  }

  // Host: the round is over for everyone.
  function netEndRound() {
    state = 'over';
    const hidersWin = aliveHiders().length > 0;
    const won = me.role === 'hide' ? !me.out : !hidersWin;
    if (won) sfx.win(); else sfx.lose();
    party.end(netResults(hidersWin));
  }
  function netResults(hidersWin) {
    const rows = [
      ...hiders().map(a => ({ a, text: `Mimic · ${a.prop ? a.prop.name : 'blob'} · ${a.left ? 'left' : a.out ? `found at ${fmt(a.outAt - HIDE_T)}` : 'survived!'}`, win: hidersWin && !a.out, k: a.out ? a.outAt : 1e6 })),
      ...seekers().map(a => ({ a, text: `Seeker · ${a.tags} found`, win: !hidersWin, k: a.tags * 1000 })),
    ].sort((x, y) => y.win - x.win || y.k - x.k);
    return {
      title: hidersWin ? 'The Mimics got away! 🪑' : 'Seekers found them all! 📸',
      rows: rows.map(r => ({ name: r.a.isBot ? `${r.a.name} (bot)` : r.a === me ? (Arcade.profile().name || 'You') : r.a.name, text: r.text, win: r.win })),
    };
  }
  // Everyone sees the results; flag our own wins.
  function netFlags(res) {
    if (!me) return;
    if (me.role === 'hide' && !me.out) { Arcade.flag('mimic-mansion-survive'); if (taunts >= 5) Arcade.flag('mimic-mansion-taunt'); }
    if (me.role === 'seek' && !aliveHiders().length) { Arcade.flag('mimic-mansion-seek'); if (wrong === 0 && tags > 0) Arcade.flag('mimic-mansion-sharp'); }
    Arcade.countPlay();
  }

  // Online there's no pausing the round; the panel only frees the mouse.
  function netPause() {
    if (!overlayEl.hidden) return;
    if (document.pointerLockElement) document.exitPointerLock?.();
    ui.show({
      title: 'Round still going!',
      html: `<p>${me.role === 'hide' ? 'Mimic' : 'Seeker'} · ${fmt(phaseT)} left in this phase</p>
        <div class="row" style="align-items:center;margin:8px 0"><span style="flex:1;text-align:left;font-size:13px">Mouse speed</span>
        <button class="btn secondary" type="button" data-sens="-0.1">−</button><b data-sensv style="width:48px">${prefs.sens.toFixed(1)}</b><button class="btn secondary" type="button" data-sens="0.1">+</button></div>
        <div class="menu"><button class="btn secondary" type="button" data-quit>Leave room</button></div>`,
      button: 'Back to the round',
      onAction: () => { ui.hide(); if (!touchUsed) { const p = canvas.requestPointerLock?.(); p?.catch?.(() => {}); } },
      onRender: p => {
        p.querySelectorAll('[data-sens]').forEach(b => b.addEventListener('click', () => { prefs.sens = clamp(Math.round((prefs.sens + +b.dataset.sens) * 10) / 10, 0.3, 3); savePrefs(); p.querySelector('[data-sensv]').textContent = prefs.sens.toFixed(1); }));
        p.querySelector('[data-quit]').addEventListener('click', () => party.leave());
      },
    });
  }

  // ---------- Update ----------
  function update(dt) {
    phaseT -= dt; roundT += dt;
    if (net && !party.isHost) phaseT = Math.max(0, phaseT);
    else if (phase === 'hide') {
      const before = Math.ceil(phaseT + dt);
      if (Math.ceil(phaseT) !== before && phaseT <= 5 && phaseT > 0) sfx.tick();
      if (phaseT <= 0) {
        phase = 'seek'; phaseT = SEEK_T; seekStartT = roundT;
        sfx.go();
        banner('Ready or not!', me.role === 'seek' ? 'Find the Mimics' : 'Here they come. Hold still!', 1800);
        for (const h of hiders()) h.tauntCd = h.isBot ? rnd(6, 20) : 0;
      }
    } else {
      if (phaseT <= HINT_T) {
        hintT -= dt;
        if (hintT <= 0) {
          hintT = 15;
          if (net) net.spark++;
          for (const h of aliveHiders()) {
            burst(h.x, h.y + (h.prop ? h.prop.h : 0.8) + 0.3, h.z, '#ffe66b', 24, 2.6, 1.1, -0.5);
            // Bot Seekers that see the sparkle get much more suspicious; ones close by go and look.
            for (const s of seekers()) {
              if (!s.isBot) continue;
              const d = dist(s, h);
              if (d < 18 && canSee(s, h.x, h.y + 0.6, h.z)) s.ai.sus.set(h, (s.ai.sus.get(h) || 0) + 0.45 * diff.notice);
              else if (d < 12 && !s.ai.chase) { s.ai.heard = { x: h.x + rnd(-1.5, 1.5), z: h.z + rnd(-1.5, 1.5), t: 8 }; s.path = []; s.ai.look = 0; }
            }
          }
          sfx.sparkle();
          if (phaseT > HINT_T - 1) addFeed('Mimics sparkle every 15 seconds now!');
        }
      }
      if (phaseT <= 0) { phaseT = 0; endRound(); return; }
    }
    // Player.
    if (me && !me.out) {
      const blind = me.role === 'seek' && phase === 'hide';
      const fw = (keys.KeyW || keys.ArrowUp || touchMove.f ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
      const st = (keys.KeyD || touchMove.r ? 1 : 0) - (keys.KeyA || touchMove.l ? 1 : 0);
      if (keys.ArrowLeft) camYaw += dt * 2.2; if (keys.ArrowRight) camYaw -= dt * 2.2;
      const fx = Math.sin(camYaw), fz = Math.cos(camYaw), rx = -Math.cos(camYaw), rz = Math.sin(camYaw);
      let wx = fx * fw + rx * st, wz = fz * fw + rz * st;
      const l = Math.hypot(wx, wz); if (l > 0) { wx /= l; wz /= l; }
      if (blind) { wx = wz = 0; }
      const speed = me.role === 'seek' ? (keys.ShiftLeft || keys.ShiftRight ? 6.6 : 4.8) : me.prop ? clamp(5 - Math.max(me.prop.w, me.prop.d), 2.8, 4.6) : 4.6;
      moveActor(me, wx, wz, speed, dt, keys.Space && !blind);
      if (me.role === 'seek') me.yaw = camYaw;
      else if (!me.lock) { if (l > 0 || !me.prop) me.yaw += angDiff(me.prop ? camYaw : Math.atan2(wx || fx, wz || fz), me.yaw) * (1 - Math.exp(-10 * dt)); }
      if (me.role === 'seek') { me.battery = Math.min(BAT_MAX, me.battery + BAT_REGEN * dt); me.flashCd = Math.max(0, me.flashCd - dt); }
      me.tauntCd = Math.max(0, me.tauntCd - dt);
    }
    // Bots (online, only the host runs them; everyone else eases them toward the host's copy).
    for (const a of actors) {
      if (a.out) continue;
      if (a.remote || (net && a.isBot && !party.isHost)) { follow(a, dt); continue; }
      if (!a.isBot) continue;
      if (a.role === 'hide') { a.tauntCd = Math.max(0, a.tauntCd - dt); botHide(a, dt); }
      else { a.battery = Math.min(BAT_MAX, a.battery + BAT_REGEN * dt); if (phase === 'hide') moveActor(a, 0, 0, 0, dt, false); else botSeek(a, dt); }
    }
    for (const b of [...bubbles]) {
      b.t -= dt;
      b.s.position.set(b.a.x, b.a.y + (b.a.prop ? b.a.prop.h : 0.8) + 0.9, b.a.z);
      b.s.material.opacity = Math.min(1, b.t * 2);
      if (b.t <= 0 || b.a.out) { scene.remove(b.s); bubbles.splice(bubbles.indexOf(b), 1); }
    }
    music(dt);
    if (net) netSend(dt);
  }
  function drawActors(t) {
    for (const a of actors) {
      if (a.out) continue;
      a.mesh.position.set(a.x, a.y, a.z);
      a.mesh.rotation.y = a.yaw;
      if (a.baked) rebake(a);
      else if (a.role === 'hide' && a.body) { const sq = 1 + Math.sin(t * 8 + a.x) * 0.04 + (a.moving > 0.3 ? Math.sin(t * 16) * 0.06 : 0); a.body.scale.set(1 / sq, sq, 1 / sq); }
      if (a.role === 'seek' && a.body?.userData.beam) a.body.userData.beam.visible = phase === 'seek';
      a.shadow.position.set(a.x, 0.02, a.z);
      const sz = a.role === 'hide' && a.prop ? Math.max(a.prop.w, a.prop.d) * 1.1 : 1.1;
      a.shadow.scale.setScalar(sz * (1 - clamp(a.y / 3, 0, 0.6)));
      a.shadow.visible = !(a.role === 'hide' && a.prop); // baked furniture has no blob shadow either
      if (a.label) {
        // Names show over Seekers always; over other Mimics only for a Mimic player (teammates).
        const show = a.role === 'seek' || (me && me.role === 'hide');
        a.label.visible = show && !a.out;
        a.label.position.set(a.x, a.y + (a.role === 'seek' ? 2.1 : a.prop ? a.prop.h + 0.5 : 1.3), a.z);
      }
    }
  }

  // ---------- Main loop ----------
  let last = performance.now(), clockT = 0, perfT = 0, perfN = 0, perfSum = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now; clockT += dt;
    perfT += dt; perfN++; perfSum += dt;
    if (perfT > 2.5) {
      if (perfSum / perfN > 1 / 45 && pixelCap > 0.7) { pixelCap = Math.max(0.7, pixelCap - 0.15); renderer.setPixelRatio(pixelCap); resize(); }
      perfT = perfN = perfSum = 0;
    }
    if (state === 'play') update(dt);
    if (state === 'play' || state === 'over') updateHud(dt);
    drawActors(clockT);
    for (const g of glows) g.material.opacity = 0.5 + Math.sin(clockT * 3 + g.position.x) * 0.06;
    if (state !== 'paused') updateParticles(dt);
    updateCamera(dt);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  $('best').textContent = Arcade.getBest(ID).toLocaleString();
  showMenu();
  party.autoJoin();
  requestAnimationFrame(frame);

  // For automated checks (tools/smoke3d).
  window.__mm = { party, get net() { return net; }, get state() { return state; }, get phase() { return phase; }, get phaseT() { return phaseT; }, set phaseT(v) { phaseT = v; }, get actors() { return actors; }, get me() { return me; }, props, ROOMS, TYPES, walls, startRound, endRound, act, morph, taunt, flash, castRay, findPath, score, setRole: r => { prefs.role = r; }, setDiff: d => { prefs.diff = d; }, aimAt: (x, y, z) => { camYaw = Math.atan2(x - (me?.x || 0), z - (me?.z || 0)); }, get camYaw() { return camYaw; }, set camYaw(v) { camYaw = v; } };
})();
