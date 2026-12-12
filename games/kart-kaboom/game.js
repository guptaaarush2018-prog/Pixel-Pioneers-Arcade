/* Kart Kaboom: a 3D kart battle arena. Every kart carries three orbiting shields; item boxes give
   bouncing balls, homing seekers, goo puddles, nitro, spare shields and Mega Mode. Lose all three
   shields and you're out. Solo: last kart standing against five bots on two arenas and three bot
   levels. Public lobby (public-lobby.js): an endless free-for-all with real players, topped up with
   bots; a knocked-out kart respawns and the board counts knockouts.

   Arenas are heightfields (banks, hills and tabletop ramps are all one smooth function), so karts
   ride up slopes, fly off crests and land. Rendered with Three.js, lit with cheap Lambert materials,
   blob shadows and pooled additive particles; the pixel ratio drops if frames run long.

   Online: each browser simulates the karts it owns (its player; the bots too if it is the lobby's
   authority) and streams them. Projectiles are announced with 'fire' and simulated everywhere;
   only the victim's owner decides a hit and tells everyone, so shields never disagree. */
(() => {
  const ID = 'kart-kaboom';
  const $ = id => document.getElementById(id);
  const PI = Math.PI, TAU = PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

  const KARTS = 6, SHIELDS = 3, MATCH_TIME = 180;
  const G = 30, MAXV = 25, ACC = 21, BRAKE = 38, REV = -9, TURN = 2.25, GRIP = 9, DRIFT_GRIP = 2.4;
  const KART_R = 1.25, MEGA_R = 2.05;
  const DRIFT_LV = [0.8, 1.7, 2.6], DRIFT_BOOST = [0.5, 0.9, 1.35];
  const COLORS = ['#ff4f6d', '#4fc3ff', '#ffc53d', '#7ed957', '#b07cff', '#ff8a3c', '#2ee6c9', '#ff7ae0', '#f4f4f4', '#5b6cff'];
  const NAMES = ['Zippy', 'Nugget', 'Sprocket', 'Fizzle', 'Noodle', 'Zoomer', 'Wheely', 'Pebble', 'Rumbly', 'Tinker', 'Buzzy', 'Wobble', 'Doodle', 'Twirly'];
  const SHOUTS = ['Kaboom!', 'Wipeout!', 'Popped!', 'Kersplat!', 'Boing!', 'Poof! Gone!', 'Knocked silly!', 'Off you pop!', 'Bonked out!', 'Pop goes the kart!', 'Booped out!', 'Sent packing!', 'Toodle-oo!'];
  const DIFFS = [
    { id: 'easy', name: 'Easy', desc: 'Sleepy bots', speed: 0.84, err: 0.32, react: 0.5, drift: 0, mult: 0.6 },
    { id: 'normal', name: 'Normal', desc: 'Fair fight', speed: 0.94, err: 0.16, react: 0.3, drift: 0.4, mult: 1 },
    { id: 'hard', name: 'Hard', desc: 'Sharp bots', speed: 1, err: 0.06, react: 0.16, drift: 1, mult: 1.5 },
  ];
  const ITEMS = {
    bouncer: { icon: '🟠', name: 'Bouncer', desc: 'A fast ball that bounces off walls.' },
    seeker: { icon: '🐝', name: 'Buzz Seeker', desc: 'Chases the nearest kart ahead.' },
    goo: { icon: '🟢', name: 'Goo Glob', desc: 'Drop it behind you, or Space to lob it ahead.' },
    nitro: { icon: '🔥', name: 'Nitro', desc: 'A big burst of speed.' },
    shield: { icon: '🛡️', name: 'Spare Shield', desc: 'Get a lost shield back.' },
    mega: { icon: '⭐', name: 'Mega Mode', desc: 'Grow huge: ram karts to steal shields.' },
  };
  const ITEM_IDS = Object.keys(ITEMS);

  // ---------- Arenas ----------
  // h(x, z) is the ground height. Ramps are "tabletops": up, flat, down, with soft sides, so a kart
  // can cross them from either end and flies off the top when it's fast.
  function tabletop(x, z, r) {
    const dx = x - r.x, dz = z - r.z, c = Math.cos(r.a), s = Math.sin(r.a);
    const u = dx * s + dz * c, v = dx * c - dz * s; // u along the ramp, v across
    const hl = r.len / 2;
    if (Math.abs(u) > hl || Math.abs(v) > r.w + 1.6) return 0;
    const along = Math.abs(u) < hl - r.up ? 1 : (hl - Math.abs(u)) / r.up;
    const across = smooth(r.w + 1.6, r.w, Math.abs(v));
    return r.h * along * across;
  }
  function makeBowl() {
    const R = 58, RIM = 15, WALL = 10;
    const ramps = [];
    for (let i = 0; i < 4; i++) {
      const a = i * PI / 2 + PI / 4, rr = 27;
      ramps.push({ x: Math.sin(a) * rr, z: Math.cos(a) * rr, a: a + PI / 2, len: 15, up: 5.5, w: 3.4, h: 2.5 });
    }
    const height = (x, z) => {
      const r = Math.hypot(x, z);
      if (r > R) return WALL;
      let h = 0;
      if (r > R - RIM) { const t = (r - (R - RIM)) / RIM; h = WALL * t * t; }
      h += 2.8 * Math.exp(-(r * r) / 60);
      for (const rp of ramps) h += tabletop(x, z, rp);
      return h;
    };
    const obstacles = [];
    for (let i = 0; i < 6; i++) { const a = i * TAU / 6; obstacles.push({ t: 'c', x: Math.sin(a) * 17, z: Math.cos(a) * 17, r: 1.5, h: 2.2, kind: 'tires' }); }
    const boxes = [];
    for (let i = 0; i < 4; i++) {
      const a = i * PI / 2, rr = 36, c = Math.cos(a), s = Math.sin(a);
      for (const k of [-3.2, 0, 3.2]) boxes.push([s * rr + c * k, c * rr - s * k]);
    }
    for (const k of [-2.6, 2.6]) boxes.push([k, 0]);
    const spawns = [];
    for (let i = 0; i < 10; i++) { const a = i * TAU / 10 + 0.3; spawns.push([Math.sin(a) * 38, Math.cos(a) * 38, a + PI]); }
    return {
      id: 'bowl', name: 'Sunset Bowl', desc: 'Banked bowl, ramps', shape: 'circle', R, WALL, height, ramps, obstacles, boxes, spawns,
      sky: ['#2b1d55', '#ff7b54', '#ffd18a'], fog: '#f6a07a', fogNear: 70, fogFar: 230, sun: '#ffe2b0',
      ground: (x, z, h, r) => {
        if (r > R - 0.4) return '#6fbf5a';
        if (r > R - 2.2) return Math.floor((Math.atan2(x, z) + PI) / TAU * 48) % 2 ? '#ffffff' : '#e8413c';
        if (h > 0.25 && r < R - RIM - 0.5 && r > 14) return (Math.floor((x + z) * 0.9) & 1) ? '#ffcf3a' : '#3b2f4a';
        if (r > R - RIM) return (Math.floor(r / 2.5) & 1) ? '#e07b55' : '#d4694a';
        return ((Math.floor(x / 4) + Math.floor(z / 4)) & 1) ? '#f2c27b' : '#e7b06a';
      },
    };
  }
  function makeDocks() {
    const S = 50, WALL = 0;
    const ramps = [];
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) ramps.push({ x: sx * 33, z: sz * 33, a: Math.atan2(-sx, -sz), len: 14, up: 5, w: 3.2, h: 2.4 });
    const height = (x, z) => {
      const d = Math.max(Math.abs(x), Math.abs(z));
      if (d > S) return -2.5;
      let h = 3.2 * smooth(23, 13, d);
      for (const rp of ramps) h += tabletop(x, z, rp);
      return h;
    };
    const obstacles = [];
    const container = (x, z, w, d, c) => obstacles.push({ t: 'b', x0: x - w / 2, z0: z - d / 2, x1: x + w / 2, z1: z + d / 2, h: 2.6, kind: 'container', c });
    container(-36, 0, 2.6, 8, '#d9463b'); container(36, 0, 2.6, 8, '#2f7fd6');
    container(0, -38, 8, 2.6, '#f0a92e'); container(0, 38, 8, 2.6, '#3fae6a');
    container(-20, -28, 6, 2.6, '#8e5bd6'); container(20, 28, 6, 2.6, '#d9463b');
    container(28, -20, 2.6, 6, '#3fae6a'); container(-28, 20, 2.6, 6, '#2f7fd6');
    for (const [x, z] of [[-8, -8], [8, -8], [-8, 8], [8, 8]]) obstacles.push({ t: 'c', x, z, r: 0.8, h: 1.4, kind: 'bollard' });
    const boxes = [];
    for (const [x, z] of [[0, 0], [-2.8, 0], [2.8, 0], [-42, -18], [-42, 18], [42, -18], [42, 18], [-18, -42], [18, -42], [-18, 42], [18, 42], [0, -26], [0, 26], [-26, 0], [26, 0]]) boxes.push([x, z]);
    const spawns = [];
    for (let i = 0; i < 10; i++) { const a = i * TAU / 10 + 0.2; spawns.push([Math.sin(a) * 40, Math.cos(a) * 40, a + PI]); }
    return {
      id: 'docks', name: 'Crate Docks', desc: 'Containers, deck, kickers', shape: 'square', S, WALL, height, ramps, obstacles, boxes, spawns,
      sky: ['#2f6fd0', '#8ccaf5', '#e8f6ff'], fog: '#bfe2f7', fogNear: 70, fogFar: 240, sun: '#ffffff',
      ground: (x, z, h) => {
        const d = Math.max(Math.abs(x), Math.abs(z));
        if (d > S + 0.3) return '#3a3f4a';
        if (d > S - 1.6) return (Math.floor((x + z) / 2) & 1) ? '#ffd23d' : '#2a2d36';
        if (h > 0.25 && d > 24) return (Math.floor((x - z) * 0.9) & 1) ? '#ffcf3a' : '#2c3140';
        if (d < 23) return (Math.floor(d < 13 ? x / 1.6 : z / 1.6) & 1) ? '#b98552' : '#a7744a';
        return ((Math.floor(x / 5) + Math.floor(z / 5)) & 1) ? '#9aa3ad' : '#8d96a1';
      },
    };
  }
  const ARENAS = [makeBowl(), makeDocks()];

  // ---------- Save ----------
  const PREFS = 'kartkaboom:prefs';
  let prefs = { arena: 0, diff: 1, color: 0, seen: false, ...Arcade.load(PREFS, {}) };
  const savePrefs = () => Arcade.save(PREFS, prefs);
  let arena = ARENAS[prefs.arena] || ARENAS[0], diff = DIFFS[prefs.diff] || DIFFS[1];

  // ---------- Renderer ----------
  const view = $('view');
  let renderer = null;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); } catch {}
  if (!renderer) {
    Arcade.overlay($('overlay')).show({ title: 'Kart Kaboom', html: '<p>This game needs WebGL, which this browser has turned off.</p>', button: 'Back to the arcade', onAction: () => { location.href = '../../index.html'; } });
    return;
  }
  let pixelCap = Math.min(devicePixelRatio || 1, 1.25);
  renderer.setPixelRatio(pixelCap);
  view.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(64, 1, 0.1, 600);
  function resize() {
    const w = Math.max(200, view.clientWidth), h = Math.max(200, view.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(view);
  resize();
  const hemi = new THREE.HemisphereLight(0xffffff, 0x6a5a7a, 1.9);
  const sun = new THREE.DirectionalLight(0xffffff, 2.1);
  sun.position.set(-30, 60, -20);
  scene.add(hemi, sun);

  const C = new THREE.Color();
  function canvasTex(w, h, draw, repeat = false) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  const glowTex = canvasTex(64, 64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
  const shadowTex = canvasTex(64, 64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(0,0,0,.55)'); r.addColorStop(0.6, 'rgba(0,0,0,.3)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
  const noiseTex = canvasTex(128, 128, (g, s) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.07})`; g.fillRect(Math.random() * s, Math.random() * s, 2, 2); }
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.15})`; g.fillRect(Math.random() * s, Math.random() * s, 2, 2); }
  }, true);
  noiseTex.repeat.set(40, 40);
  const boxTex = canvasTex(128, 128, (g, s) => {
    const gr = g.createLinearGradient(0, 0, s, s);
    gr.addColorStop(0, '#ff6bd5'); gr.addColorStop(0.5, '#6be4ff'); gr.addColorStop(1, '#ffe66b');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 8; g.strokeRect(4, 4, s - 8, s - 8);
    g.font = 'bold 84px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillText('?', s / 2 + 3, s / 2 + 7);
    g.fillStyle = '#fff'; g.fillText('?', s / 2, s / 2 + 4);
  });
  const waterTex = canvasTex(128, 128, (g, s) => {
    g.fillStyle = '#2c8fd0'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(255,255,255,${0.1 + Math.random() * 0.2})`; g.lineWidth = 2; const x = Math.random() * s, y = Math.random() * s; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 6, y - 3, x + 14, y); g.stroke(); }
  }, true);
  waterTex.repeat.set(24, 24);

  // ---------- Arena build ----------
  let world = null; // THREE.Group with everything for the current arena
  let waterMesh = null, crowd = [], boxMeshes = [];
  const lambert = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });

  function buildArena() {
    if (world) {
      scene.remove(world);
      world.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    }
    world = new THREE.Group();
    scene.add(world);
    crowd = []; boxMeshes = []; waterMesh = null;
    const A = arena;
    scene.fog = new THREE.Fog(A.fog, A.fogNear, A.fogFar);
    sun.color.set(A.sun);

    // Sky dome with a vertical gradient.
    const skyGeo = new THREE.SphereGeometry(500, 24, 12);
    const sp = skyGeo.attributes.position, sc = new Float32Array(sp.count * 3);
    const top = new THREE.Color(A.sky[0]), mid = new THREE.Color(A.sky[1]), low = new THREE.Color(A.sky[2]);
    for (let i = 0; i < sp.count; i++) {
      const y = sp.getY(i) / 500;
      if (y > 0.15) C.copy(mid).lerp(top, Math.min(1, (y - 0.15) / 0.6)); else C.copy(low).lerp(mid, clamp((y + 0.05) / 0.2, 0, 1));
      sc[i * 3] = C.r; sc[i * 3 + 1] = C.g; sc[i * 3 + 2] = C.b;
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(sc, 3));
    world.add(new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));
    const sunDisc = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: A.sun, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    sunDisc.position.set(-260, A.id === 'bowl' ? 60 : 200, -300); sunDisc.scale.setScalar(A.id === 'bowl' ? 140 : 90);
    world.add(sunDisc);

    // Ground: a displaced grid with baked vertex colours.
    const ext = (A.shape === 'circle' ? A.R : A.S) + 40, segs = 150;
    const geo = new THREE.PlaneGeometry(ext * 2, ext * 2, segs, segs);
    geo.rotateX(-PI / 2);
    const gp = geo.attributes.position, gc = new Float32Array(gp.count * 3);
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i), z = gp.getZ(i), h = A.height(x, z);
      gp.setY(i, h);
      C.set(A.ground(x, z, h, Math.hypot(x, z)));
      gc[i * 3] = C.r; gc[i * 3 + 1] = C.g; gc[i * 3 + 2] = C.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(gc, 3));
    geo.computeVertexNormals();
    world.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, map: noiseTex })));

    if (A.id === 'bowl') decorBowl(A); else decorDocks(A);

    // Obstacles.
    for (const o of A.obstacles) {
      if (o.kind === 'tires') {
        const g = new THREE.Group();
        for (let k = 0; k < 3; k++) {
          const t = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.42, 6, 14), lambert(k % 2 ? '#2b2b33' : '#1d1d24'));
          t.rotation.x = PI / 2; t.position.y = 0.45 + k * 0.72;
          g.add(t);
          const band = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.12, 4, 14), lambert(k % 2 ? '#ffffff' : '#e8413c'));
          band.rotation.x = PI / 2; band.position.y = 0.45 + k * 0.72 + 0.32;
          g.add(band);
        }
        g.position.set(o.x, A.height(o.x, o.z) - 0.1, o.z);
        world.add(g);
      } else if (o.kind === 'container') {
        const w = o.x1 - o.x0, d = o.z1 - o.z0;
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, o.h, d), lambert(o.c));
        m.position.set((o.x0 + o.x1) / 2, A.height((o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2) + o.h / 2, (o.z0 + o.z1) / 2);
        world.add(m);
        // Corrugated ribs along the long sides.
        const long = w > d, n = Math.floor((long ? w : d) / 0.7);
        for (let k = 1; k < n; k++) {
          const f = -0.5 + k / n;
          const rib = new THREE.Mesh(new THREE.BoxGeometry(long ? 0.12 : w + 0.08, o.h - 0.3, long ? d + 0.08 : 0.12), lambert(new THREE.Color(o.c).multiplyScalar(0.8)));
          rib.position.set(m.position.x + (long ? f * w : 0), m.position.y, m.position.z + (long ? 0 : f * d));
          world.add(rib);
        }
      } else if (o.kind === 'bollard') {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.75, o.h, 10), lambert('#ffd23d'));
        m.position.set(o.x, A.height(o.x, o.z) + o.h / 2, o.z);
        world.add(m);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.25, 10), lambert('#2a2d36'));
        cap.position.set(o.x, m.position.y + o.h / 2, o.z);
        world.add(cap);
      }
    }

    // Item boxes.
    const bg = new THREE.BoxGeometry(1.5, 1.5, 1.5);
    const bm = new THREE.MeshLambertMaterial({ map: boxTex, transparent: true, opacity: 0.88, emissive: 0x553366 });
    boxes = A.boxes.map(([x, z], i) => {
      const m = new THREE.Mesh(bg, bm);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffe6ff, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.setScalar(3.6);
      const grp = new THREE.Group();
      grp.add(m, glow);
      grp.position.set(x, A.height(x, z) + 1.3, z);
      world.add(grp);
      return { i, x, z, up: true, t: 0, grp, m, spin: i * 0.7 };
    });
  }

  function decorBowl(A) {
    // Fence along the top of the bank.
    const posts = 72;
    for (let i = 0; i < posts; i++) {
      const a = i / posts * TAU, x = Math.sin(a) * (A.R + 0.6), z = Math.cos(a) * (A.R + 0.6);
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.4, 0.25), lambert('#ffffff'));
      p.position.set(x, A.WALL + 0.7, z);
      world.add(p);
    }
    const rail = new THREE.Mesh(new THREE.TorusGeometry(A.R + 0.6, 0.12, 4, 96), lambert('#e8413c'));
    rail.rotation.x = PI / 2; rail.position.y = A.WALL + 1.3;
    world.add(rail);
    // Grandstands with a bobbing crowd.
    const crowdGeo = new THREE.BoxGeometry(0.7, 1.1, 0.5);
    for (let s = 0; s < 6; s++) {
      const a0 = s * TAU / 6 + 0.25, span = 0.7;
      const stand = new THREE.Group();
      for (let row = 0; row < 4; row++) {
        const rr = A.R + 5 + row * 2.2, y = A.WALL + 0.6 + row * 1.3;
        const step = new THREE.Mesh(new THREE.CylinderGeometry(rr + 1.1, rr + 1.1, 1.3, 24, 1, true, a0, span), lambert(row % 2 ? '#5a4b7a' : '#4a3d66', { side: THREE.DoubleSide }));
        step.position.y = y - 0.65;
        stand.add(step);
        const n = 22, inst = new THREE.InstancedMesh(crowdGeo, new THREE.MeshLambertMaterial(), n);
        const m4 = new THREE.Matrix4();
        for (let k = 0; k < n; k++) {
          const a = a0 + (k + 0.5) / n * span;
          m4.makeRotationY(a + PI);
          m4.setPosition(Math.sin(a) * (rr + 0.5), y + 0.55, Math.cos(a) * (rr + 0.5));
          inst.setMatrixAt(k, m4);
          inst.setColorAt(k, C.set(COLORS[(k * 7 + row * 3 + s) % COLORS.length]));
        }
        const holder = new THREE.Group();
        holder.add(inst);
        stand.add(holder);
        crowd.push({ g: holder, ph: s * 1.3 + row * 0.8 });
      }
      world.add(stand);
    }
    // Palm trees and light towers around the outside.
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * TAU + 0.12, r = A.R + 16 + (i % 3) * 5;
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      const t = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 7, 6), lambert('#8a5a34'));
      trunk.position.y = 3.5; trunk.rotation.z = 0.12;
      t.add(trunk);
      for (let k = 0; k < 6; k++) {
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.7, 4.2, 4), lambert(k % 2 ? '#3fae6a' : '#2f9658'));
        leaf.position.y = 7; leaf.rotation.set(1.15, k * TAU / 6, 0, 'YXZ');
        leaf.translateY(1.8);
        t.add(leaf);
      }
      t.position.set(x, A.WALL, z);
      world.add(t);
    }
    for (let i = 0; i < 4; i++) {
      const a = i * PI / 2 + PI / 4 + 0.35, r = A.R + 14;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 22, 6), lambert('#3a3550'));
      pole.position.set(Math.sin(a) * r, A.WALL + 11, Math.cos(a) * r);
      world.add(pole);
      const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xfff1c4, depthWrite: false, blending: THREE.AdditiveBlending }));
      lamp.position.set(pole.position.x, A.WALL + 22.5, pole.position.z); lamp.scale.setScalar(9);
      world.add(lamp);
    }
  }

  function decorDocks(A) {
    waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshLambertMaterial({ map: waterTex, color: 0x7fc4ff }));
    waterMesh.rotation.x = -PI / 2; waterMesh.position.y = -1.2;
    world.add(waterMesh);
    // Low crash barriers on the edge of the pier.
    const S = A.S;
    for (const [x, z, w, d] of [[0, -S - 0.4, S * 2 + 1.6, 0.8], [0, S + 0.4, S * 2 + 1.6, 0.8], [-S - 0.4, 0, 0.8, S * 2], [S + 0.4, 0, 0.8, S * 2]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), lambert('#e8e8ee'));
      m.position.set(x, 0.55, z);
      world.add(m);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.3, d + 0.02), lambert('#e8413c'));
      stripe.position.set(x, 0.75, z);
      world.add(stripe);
    }
    // Cranes, a lighthouse and stacked containers beyond the barrier.
    for (const [x, z, ry] of [[-S - 16, -20, 0], [S + 16, 22, PI], [10, -S - 18, PI / 2]]) {
      const g = new THREE.Group();
      for (const [lx, lz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.8, 18, 0.8), lambert('#f0a92e'));
        leg.position.set(lx, 9, lz); g.add(leg);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 30), lambert('#f0a92e'));
      beam.position.set(0, 18.5, 6); g.add(beam);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(3, 2.4, 3), lambert('#2a2d36'));
      cab.position.set(0, 16.5, 0); g.add(cab);
      g.position.set(x, -1, z); g.rotation.y = ry;
      world.add(g);
    }
    const cols = ['#d9463b', '#2f7fd6', '#f0a92e', '#3fae6a', '#8e5bd6'];
    for (let i = 0; i < 26; i++) {
      const side = i % 4, k = Math.floor(i / 4) - 3;
      const along = k * 12 + (i % 3) * 2, out = S + 7 + (i % 2) * 3;
      const [x, z] = side === 0 ? [along, -out] : side === 1 ? [along, out] : side === 2 ? [-out, along] : [out, along];
      for (let lv = 0; lv < 1 + (i % 3); lv++) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(side < 2 ? 6 : 2.6, 2.6, side < 2 ? 2.6 : 6), lambert(cols[(i + lv) % cols.length]));
        m.position.set(x, -1 + 1.3 + lv * 2.6, z);
        world.add(m);
      }
    }
    const lh = new THREE.Group();
    for (let k = 0; k < 6; k++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(2.2 - k * 0.2, 2.4 - k * 0.2, 3, 10), lambert(k % 2 ? '#e8413c' : '#ffffff'));
      seg.position.y = 1.5 + k * 3; lh.add(seg);
    }
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xfff3b0, depthWrite: false, blending: THREE.AdditiveBlending }));
    lamp.position.y = 19.5; lamp.scale.setScalar(10); lh.add(lamp);
    lh.position.set(-S - 30, -1, S + 30);
    world.add(lh);
  }

  // ---------- Physics helpers ----------
  const H = (x, z) => arena.height(x, z);
  function grad(x, z) {
    const e = 0.35;
    return [(H(x + e, z) - H(x - e, z)) / (2 * e), (H(x, z + e) - H(x, z - e)) / (2 * e)];
  }
  // Push a circle (x, z, r) out of obstacles and the arena edge. Returns the push normal or null.
  function collideStatic(o, r) {
    let hit = null;
    for (const ob of arena.obstacles) {
      if (ob.t === 'c') {
        const dx = o.x - ob.x, dz = o.z - ob.z, d = Math.hypot(dx, dz), min = r + ob.r;
        if (d < min && d > 1e-4) { o.x = ob.x + dx / d * min; o.z = ob.z + dz / d * min; hit = [dx / d, dz / d]; }
      } else {
        const cx = clamp(o.x, ob.x0, ob.x1), cz = clamp(o.z, ob.z0, ob.z1);
        const dx = o.x - cx, dz = o.z - cz, d = Math.hypot(dx, dz);
        if (d < r) {
          if (d > 1e-4) { o.x = cx + dx / d * r; o.z = cz + dz / d * r; hit = [dx / d, dz / d]; }
          else { // centre inside the box: push out the nearest side
            const pen = [[o.x - ob.x0, -1, 0], [ob.x1 - o.x, 1, 0], [o.z - ob.z0, 0, -1], [ob.z1 - o.z, 0, 1]].sort((a, b) => a[0] - b[0])[0];
            o.x += pen[1] * (pen[0] + r); o.z += pen[2] * (pen[0] + r); hit = [pen[1], pen[2]];
          }
        }
      }
    }
    if (arena.shape === 'circle') {
      const d = Math.hypot(o.x, o.z), max = arena.R - r * 0.6;
      if (d > max) { o.x *= max / d; o.z *= max / d; hit = [-o.x / max, -o.z / max]; }
    } else {
      const m = arena.S - r * 0.6;
      if (o.x > m) { o.x = m; hit = [-1, 0]; } if (o.x < -m) { o.x = -m; hit = [1, 0]; }
      if (o.z > m) { o.z = m; hit = [0, -1]; } if (o.z < -m) { o.z = -m; hit = [0, 1]; }
    }
    return hit;
  }

  // ---------- Particles ----------
  function makePoints(max, size, blending) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(max * 3).fill(-9999), col = new Float32Array(max * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true, blending }));
    pts.frustumCulled = false;
    scene.add(pts);
    const list = [];
    for (let i = 0; i < max; i++) list.push({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, r: 1, gg: 1, b: 1 });
    let next = 0;
    return {
      spawn(x, y, z, vx, vy, vz, life, hex, g = 10, drag = 1.5) {
        const p = list[next]; next = (next + 1) % max;
        p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.life = p.max = life; p.g = g; p.drag = drag;
        C.set(hex); p.r = C.r; p.gg = C.g; p.b = C.b;
      },
      update(dt) {
        for (let i = 0; i < max; i++) {
          const p = list[i];
          if (p.life <= 0) { if (pos[i * 3 + 1] !== -9999) pos[i * 3 + 1] = -9999; continue; }
          p.life -= dt;
          const k = Math.max(0, 1 - p.drag * dt);
          p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.g * dt;
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          const f = clamp(p.life / p.max * 1.5, 0, 1);
          pos[i * 3] = p.x; pos[i * 3 + 1] = p.life > 0 ? p.y : -9999; pos[i * 3 + 2] = p.z;
          col[i * 3] = p.r * f; col[i * 3 + 1] = p.gg * f; col[i * 3 + 2] = p.b * f;
        }
        geo.attributes.position.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;
      },
    };
  }
  const sparks = makePoints(1100, 0.5, THREE.AdditiveBlending);
  const puffs = makePoints(260, 1.6, THREE.AdditiveBlending);
  function burst(x, y, z, hex, n, speed, up = 0.6, life = 0.7, g = 14, sys = sparks) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, e = Math.random() * 2 - 1, s = speed * (0.35 + Math.random() * 0.65), hh = Math.sqrt(1 - e * e);
      sys.spawn(x, y, z, Math.cos(a) * hh * s, (e * 0.5 + up) * s, Math.sin(a) * hh * s, life * (0.6 + Math.random() * 0.6), hex, g);
    }
  }
  function ringFx(x, y, z, hex, n, speed) {
    for (let i = 0; i < n; i++) { const a = i / n * TAU; sparks.spawn(x, y, z, Math.cos(a) * speed, 0.5, Math.sin(a) * speed, 0.5, hex, 0, 3); }
  }

  // ---------- Sound ----------
  const tone = o => Arcade.tone(o);
  const sfx = {
    box: () => { tone({ freq: 700, to: 1400, dur: 0.12, type: 'triangle', vol: 0.05 }); tone({ freq: 1400, to: 2100, dur: 0.1, type: 'sine', vol: 0.03, delay: 0.06 }); },
    tick: () => tone({ freq: 900 + Math.random() * 500, dur: 0.03, type: 'square', vol: 0.012 }),
    got: () => tone({ freq: 520, to: 1040, dur: 0.16, type: 'triangle', vol: 0.05 }),
    fire: () => tone({ freq: 420, to: 160, dur: 0.16, type: 'sawtooth', vol: 0.04 }),
    buzz: () => tone({ freq: 220, to: 260, dur: 0.3, type: 'sawtooth', vol: 0.025 }),
    goo: () => tone({ freq: 180, to: 70, dur: 0.22, type: 'sine', vol: 0.07 }),
    boost: () => { tone({ freq: 200, to: 900, dur: 0.35, type: 'sawtooth', vol: 0.04 }); tone({ freq: 90, to: 60, dur: 0.4, type: 'square', vol: 0.03 }); },
    hit: () => { tone({ freq: 160, to: 50, dur: 0.3, type: 'square', vol: 0.07 }); tone({ freq: 1200, to: 300, dur: 0.15, type: 'triangle', vol: 0.04 }); },
    shieldUp: () => tone({ freq: 600, to: 1200, dur: 0.25, type: 'sine', vol: 0.05 }),
    ko: () => { tone({ freq: 110, to: 35, dur: 0.6, type: 'sawtooth', vol: 0.08 }); tone({ freq: 2000, to: 200, dur: 0.4, type: 'square', vol: 0.025, delay: 0.05 }); },
    bump: v => tone({ freq: 120 + v * 4, to: 60, dur: 0.1, type: 'square', vol: Math.min(0.06, 0.012 + v * 0.002) }),
    drift: lv => tone({ freq: [0, 700, 950, 1250][lv], dur: 0.08, type: 'sine', vol: 0.04 }),
    land: () => tone({ freq: 140, to: 70, dur: 0.12, type: 'triangle', vol: 0.04 }),
    count: last => tone({ freq: last ? 1046 : 523, dur: last ? 0.4 : 0.18, type: 'square', vol: 0.05 }),
    mega: () => { for (let i = 0; i < 5; i++) tone({ freq: 400 + i * 120, dur: 0.1, type: 'square', vol: 0.03, delay: i * 0.06 }); },
    win: () => { [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.22, type: 'triangle', vol: 0.06, delay: i * 0.12 })); },
  };
  let musicT = 0, mstep = 0;
  function music(dt) {
    const dur = 60 / 138 / 2;
    musicT += dt;
    while (musicT >= dur) {
      musicT -= dur;
      mstep = (mstep + 1) % 32;
      const root = arena.id === 'bowl' ? 110 : 98, sc = [0, 3, 5, 7, 10, 12];
      if (mstep % 4 === 0) tone({ freq: root * (mstep % 16 === 12 ? 1.335 : 1), dur: dur * 1.6, type: 'triangle', vol: 0.032 });
      if (mstep % 2 === 1) tone({ freq: 4200, to: 3000, dur: 0.02, type: 'square', vol: 0.004 });
      if (mstep % 3 === 0 || mstep % 8 === 7) tone({ freq: root * 4 * 2 ** (sc[(mstep * 5 + (mstep >> 3)) % sc.length] / 12), dur: dur * 0.7, type: 'square', vol: 0.008 });
    }
  }

  // ---------- Kart models ----------
  const geoCache = {
    body: new THREE.BoxGeometry(1.7, 0.38, 2.5),
    nose: new THREE.BoxGeometry(1.25, 0.3, 0.9),
    bumper: new THREE.BoxGeometry(1.9, 0.22, 0.3),
    pod: new THREE.BoxGeometry(0.34, 0.34, 1.4),
    seat: new THREE.BoxGeometry(0.95, 0.65, 0.22),
    torso: new THREE.CylinderGeometry(0.34, 0.42, 0.62, 8),
    head: new THREE.SphereGeometry(0.33, 10, 8),
    helmet: new THREE.SphereGeometry(0.4, 12, 8, 0, TAU, 0, PI * 0.58),
    visor: new THREE.BoxGeometry(0.56, 0.16, 0.12),
    wing: new THREE.BoxGeometry(1.7, 0.09, 0.45),
    strut: new THREE.BoxGeometry(0.08, 0.45, 0.12),
    wheel: new THREE.CylinderGeometry(0.4, 0.4, 0.34, 12).rotateZ(PI / 2),
    hub: new THREE.CylinderGeometry(0.17, 0.17, 0.36, 8).rotateZ(PI / 2),
    pipe: new THREE.CylinderGeometry(0.1, 0.13, 0.5, 6).rotateX(PI / 2),
    orb: new THREE.SphereGeometry(0.3, 12, 8),
  };
  const darkMat = lambert('#24242c'), hubMat = lambert('#c9cdd6'), skinMat = lambert('#ffcf9e'), shirtMat = lambert('#f4f4f4'), visorMat = lambert('#1a1d2e'), pipeMat = lambert('#9aa0ad');
  function labelSprite(text, color) {
    const tex = canvasTex(256, 64, (g, w, h) => {
      g.font = 'bold 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.6)'; g.strokeText(text, w / 2, h / 2);
      g.fillStyle = color; g.fillText(text, w / 2, h / 2);
    });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
    s.scale.set(4, 1, 1);
    return s;
  }
  function buildKartModel(k) {
    const root = new THREE.Group(), tilt = new THREE.Group(), body = new THREE.Group();
    root.add(tilt); tilt.add(body);
    const paint = new THREE.MeshLambertMaterial({ color: k.color, flatShading: true, emissive: 0x000000 });
    const trim = lambert(new THREE.Color(k.color).multiplyScalar(0.6));
    const add = (geo, mat, x, y, z, parent = body) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
    add(geoCache.body, paint, 0, 0.5, 0);
    add(geoCache.nose, paint, 0, 0.45, 1.55).rotation.x = 0.18;
    add(geoCache.bumper, darkMat, 0, 0.32, 1.95);
    add(geoCache.bumper, darkMat, 0, 0.36, -1.32);
    add(geoCache.pod, trim, 0.98, 0.5, 0.1); add(geoCache.pod, trim, -0.98, 0.5, 0.1);
    add(geoCache.seat, darkMat, 0, 0.95, -0.55).rotation.x = -0.15;
    add(geoCache.torso, shirtMat, 0, 1.0, -0.2);
    add(geoCache.head, skinMat, 0, 1.5, -0.15);
    add(geoCache.helmet, paint, 0, 1.52, -0.18);
    add(geoCache.visor, visorMat, 0, 1.55, 0.18);
    add(geoCache.wing, paint, 0, 1.12, -1.3);
    add(geoCache.strut, darkMat, 0.5, 0.86, -1.25); add(geoCache.strut, darkMat, -0.5, 0.86, -1.25);
    add(geoCache.pipe, pipeMat, 0.35, 0.5, -1.45); add(geoCache.pipe, pipeMat, -0.35, 0.5, -1.45);
    const wheels = [];
    for (const [x, z, front] of [[0.98, 0.95, 1], [-0.98, 0.95, 1], [0.98, -0.9, 0], [-0.98, -0.9, 0]]) {
      const holder = new THREE.Group(); holder.position.set(x, 0.4, z); body.add(holder);
      const spin = new THREE.Group(); holder.add(spin);
      spin.add(new THREE.Mesh(geoCache.wheel, darkMat), new THREE.Mesh(geoCache.hub, hubMat));
      wheels.push({ holder, spin, front });
    }
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 4.2), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    shadow.rotation.x = -PI / 2;
    scene.add(shadow);
    const orbs = [];
    const orbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(k.color).lerp(new THREE.Color('#ffffff'), 0.45) });
    for (let i = 0; i < SHIELDS; i++) {
      const o = new THREE.Group();
      o.add(new THREE.Mesh(geoCache.orb, orbMat));
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: k.color, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.setScalar(1.7); o.add(glow);
      root.add(o); orbs.push(o);
    }
    let label = null;
    if (k !== me) { label = labelSprite(k.name, k.color); label.position.y = 3.3; root.add(label); }
    scene.add(root);
    k.m = { root, tilt, body, paint, wheels, shadow, orbs, label };
  }
  function disposeKart(k) {
    if (!k.m) return;
    scene.remove(k.m.root, k.m.shadow);
    k.m = null;
  }

  // ---------- Karts ----------
  let karts = [], me = null, projectiles = [], boxes = [], feed = [], projN = 0;
  function makeKart(name, color, isBot) {
    return {
      nid: '', name, color, isBot, local: true, remote: false,
      x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, yaw: 0, ground: true, gPrev: 0, airT: 0, bestAir: 0,
      steer: 0, throttle: 0, driftKey: false, drift: null, boost: 0, mega: 0, spin: 0, inv: 0,
      shields: SHIELDS, lost: 0, out: false, outT: 0, kos: 0, deaths: 0, place: 0,
      item: null, rollT: 0, holdT: 0, wheelRot: 0, ai: { t: 0, target: null, rev: 0, stuck: 0, aimErr: 0 }, net: null,
    };
  }
  function placeKart(k, sp) {
    k.x = sp[0]; k.z = sp[1]; k.yaw = sp[2];
    k.y = H(k.x, k.z); k.gPrev = k.y; k.vx = k.vz = k.vy = 0; k.ground = true;
    k.drift = null; k.boost = k.mega = k.spin = 0; k.out = false;
  }
  const fwd = k => [Math.sin(k.yaw), Math.cos(k.yaw)];
  const radius = k => (k.mega > 0 ? MEGA_R : KART_R);
  const alive = () => karts.filter(k => !k.out);

  function stepKart(k, dt) {
    if (k.out) return;
    k.inv = Math.max(0, k.inv - dt); k.mega = Math.max(0, k.mega - dt); k.boost = Math.max(0, k.boost - dt);
    const [fx, fz] = fwd(k);
    let vf = k.vx * fx + k.vz * fz, vl = k.vx * fz - k.vz * fx;
    const spinning = k.spin > 0;
    if (spinning) k.spin -= dt;
    const thr = spinning || state === 'count' ? 0 : k.throttle;
    const top = MAXV * (k.isBot ? diffOf(k).speed : 1) * (k.boost > 0 ? 1.45 : 1) * (k.mega > 0 ? 1.12 : 1);
    if (k.ground) {
      if (k.boost > 0) vf += 55 * dt;
      if (thr > 0) vf += (vf < 0 ? BRAKE : ACC * (1 - clamp(vf / top, 0, 1) * 0.55)) * thr * dt;
      else if (thr < 0) vf += (vf > 0.5 ? -BRAKE : -ACC * 0.6) * -thr * dt;
      else vf -= vf * 0.9 * dt;
      if (vf > top) vf = lerp(vf, top, 1 - Math.exp(-3 * dt));
      if (vf < REV) vf = REV;
      if (spinning) vf *= Math.exp(-2.5 * dt);
      // Steering (lower at a crawl; reversed when backing up). Drifting: locked toward the drift side.
      let steer = k.steer, turn = TURN;
      if (k.drift) { steer = k.drift.dir * 0.55 + k.steer * 0.45; turn *= 1.3; }
      const speedF = clamp(Math.abs(vf) / 7, 0, 1) * (vf < 0 ? -1 : 1);
      if (!spinning) k.yaw -= steer * turn * speedF * dt * (k.mega > 0 ? 0.85 : 1);
      // Grip kills sideways slide; drifting keeps a lot of it.
      vl *= Math.exp(-(k.drift ? DRIFT_GRIP : GRIP) * dt);
      const [nx, nz] = fwd(k);
      k.vx = nx * vf + nz * vl; k.vz = nz * vf - nx * vl;
      // Slopes pull you downhill.
      const [gx, gz] = grad(k.x, k.z);
      k.vx -= gx * G * 0.55 * dt; k.vz -= gz * G * 0.55 * dt;
    } else {
      k.yaw -= k.steer * 1.1 * dt;
      k.vx *= Math.exp(-0.15 * dt); k.vz *= Math.exp(-0.15 * dt);
    }
    // Drift: charge while sliding, boost on release.
    if (k.drift) {
      const d = k.drift;
      d.t += dt * (k.steer * d.dir > 0.3 ? 1.45 : 1) * (k.ground ? 1 : 0.5);
      const lv = DRIFT_LV.filter(t => d.t >= t).length;
      if (lv > d.lv) { d.lv = lv; if (k === me) sfx.drift(lv); }
      if (!k.driftKey || Math.abs(vf) < 6 || spinning) {
        if (d.lv > 0 && !spinning) {
          k.boost = Math.max(k.boost, DRIFT_BOOST[d.lv - 1]);
          if (k === me) { sfx.boost(); if (d.lv === 3) Arcade.flag('kart-kaboom-turbo'); }
        }
        k.drift = null;
      }
    } else if (k.driftKey && !k.driftHeld && k.ground && Math.abs(k.steer) > 0.2 && vf > 9 && !spinning) {
      k.drift = { dir: Math.sign(k.steer), t: 0, lv: 0 };
      k.vy = 4.2; k.ground = false; k.y += 0.05;
    }
    k.driftHeld = k.driftKey;

    // Move and collide.
    const px = k.x, pz = k.z;
    k.x += k.vx * dt; k.z += k.vz * dt;
    const n = collideStatic(k, radius(k));
    if (n) {
      const vn = k.vx * n[0] + k.vz * n[1];
      if (vn < 0) {
        k.vx -= 1.5 * vn * n[0]; k.vz -= 1.5 * vn * n[1];
        if (-vn > 7 && k === me) { sfx.bump(-vn); shake = Math.max(shake, Math.min(0.5, -vn * 0.03)); }
        if (-vn > 7) burst(k.x - n[0] * 1.2, k.y + 0.6, k.z - n[1] * 1.2, '#ffe08a', 8, 7, 0.4, 0.35);
      }
    }
    // Vertical: follow the ground, fly off crests.
    const g = H(k.x, k.z);
    if (g - k.y > 1.2 && k.ground) { k.x = px; k.z = pz; k.vx *= -0.3; k.vz *= -0.3; }
    k.vy -= G * dt;
    k.y += k.vy * dt;
    const gNow = H(k.x, k.z);
    if (k.y <= gNow) {
      if (!k.ground) {
        if (k.airT > 0.45) {
          if (k === me) { sfx.land(); shake = Math.max(shake, 0.18); }
          burst(k.x, gNow + 0.2, k.z, '#6a6052', 10, 6, 0.3, 0.4, 8, puffs);
          if (k.airT > 0.7 && !spinning) { k.boost = Math.max(k.boost, 0.45); if (k === me) sfx.boost(); }
        }
        if (k === me && k.airT > 1.5) Arcade.flag('kart-kaboom-air');
        k.airT = 0;
      }
      k.y = gNow;
      k.vy = clamp((gNow - k.gPrev) / dt, -20, 14);
      k.ground = true;
    } else if (k.y - gNow > 0.12) {
      k.ground = false;
      k.airT += dt;
    }
    k.gPrev = gNow;
    if (k.y < -20) respawnNow(k);
  }
  const diffOf = k => (k.diff || diff);

  // Kart-to-kart bumps. Only karts this browser owns get pushed; remote ones act as walls.
  function collideKarts() {
    for (let i = 0; i < karts.length; i++) for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i], b = karts[j];
      if (a.out || b.out || (!a.local && !b.local)) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), min = radius(a) + radius(b);
      if (d >= min || d < 1e-4 || Math.abs(a.y - b.y) > 2.2) continue;
      const nx = dx / d, nz = dz / d, pen = min - d;
      const wa = a.local ? (b.local ? 0.5 : 1) : 0, wb = b.local ? (a.local ? 0.5 : 1) : 0;
      a.x -= nx * pen * wa; a.z -= nz * pen * wa; b.x += nx * pen * wb; b.z += nz * pen * wb;
      const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      if (rv < 0) {
        const ma = a.mega > 0 ? 3 : 1, mb = b.mega > 0 ? 3 : 1, imp = -1.7 * rv / (1 / ma + 1 / mb);
        if (a.local) { a.vx -= imp / ma * nx; a.vz -= imp / ma * nz; }
        if (b.local) { b.vx += imp / mb * nx; b.vz += imp / mb * nz; }
        if (-rv > 6) {
          burst((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.7, (a.z + b.z) / 2, '#ffe08a', 12, 8, 0.5, 0.4);
          if (a === me || b === me) { sfx.bump(-rv); shake = Math.max(shake, Math.min(0.45, -rv * 0.03)); }
        }
      }
      // Mega Mode rams take a shield (the victim's owner decides).
      if (a.mega > 0 && b.mega <= 0 && b.local && b.inv <= 0) hitKart(b, a, null, 'ram');
      else if (b.mega > 0 && a.mega <= 0 && a.local && a.inv <= 0) hitKart(a, b, null, 'ram');
    }
  }

  // A kart loses a shield. Called only on the victim's owner; tells the lobby.
  function hitKart(v, by, projId, how) {
    if (v.out || v.inv > 0) return;
    applyHit(v, by, v.shields - 1, projId, how);
    if (netMode === 'pub') pub.lobby.send('hit', { v: v.nid, a: by ? by.nid : '', p: projId || '', s: v.shields, h: how || '' });
  }
  function applyHit(v, by, left, projId, how) {
    if (projId) removeProj(projId);
    if (v.out) return;
    const was = v.shields;
    v.shields = clamp(left, 0, SHIELDS);
    if (v.shields >= was) return;
    v.lost += was - v.shields;
    v.inv = 1.8; v.spin = 0.9; v.drift = null;
    const s = Math.min(Math.hypot(v.vx, v.vz), 6); const a = Math.atan2(v.vx, v.vz);
    v.vx = Math.sin(a) * s; v.vz = Math.cos(a) * s; v.vy = Math.max(v.vy, 6); v.ground = false;
    burst(v.x, v.y + 1.4, v.z, v.color, 26, 10, 0.6, 0.7);
    burst(v.x, v.y + 1.4, v.z, '#ffffff', 10, 6, 0.8, 0.5);
    if (v === me || by === me) sfx.hit();
    if (v === me) { shake = 0.55; flash(0.35); }
    // Mega rams hand the shield to the rammer.
    if (how === 'ram' && by && !by.out && by.shields < SHIELDS) {
      by.shields++;
      if (by === me) { Arcade.flag('kart-kaboom-steal'); toast('Shield stolen!'); sfx.shieldUp(); }
    }
    if (v.shields <= 0) knockOut(v, by);
    else if (v === me) toast(`${v.shields} shield${v.shields === 1 ? '' : 's'} left!`);
  }
  function knockOut(v, by) {
    v.out = true; v.outT = 0; v.deaths++;
    if (by && by !== v) by.kos++;
    v.drift = null; v.item = null; v.rollT = 0;
    burst(v.x, v.y + 1, v.z, v.color, 60, 16, 0.8, 1.1, 18);
    burst(v.x, v.y + 1, v.z, '#ffe66b', 40, 12, 1, 0.9);
    burst(v.x, v.y + 1, v.z, '#5a5560', 16, 5, 0.6, 1.2, 2, puffs);
    ringFx(v.x, v.y + 0.4, v.z, '#ffffff', 36, 20);
    sfx.ko();
    const shout = SHOUTS[Math.floor(Math.random() * SHOUTS.length)];
    addFeed(by && by !== v ? `${by === me ? 'You' : by.name} 💥 ${v === me ? 'you' : v.name}` : `${v === me ? 'You' : v.name} spun out`);
    if (by === me && v !== me) {
      banner(shout, `You knocked out ${v.name}`, 1300);
      shake = Math.max(shake, 0.3);
      if (netMode === 'pub') Arcade.flag('kart-kaboom-lobby');
      else if (me.kos >= 3) Arcade.flag('kart-kaboom-triple');
    }
    if (v === me) { banner(shout, netMode === 'pub' ? 'Back in 3 seconds' : 'You are out', 1600); shake = 0.8; }
    if (netMode !== 'pub') {
      v.place = alive().length + 1;
      checkEnd();
    }
  }
  function respawnNow(k) {
    const sp = bestSpawn();
    placeKart(k, sp);
    k.shields = SHIELDS; k.inv = 2.2; k.out = false; k.item = null; k.rollT = 0;
    burst(k.x, k.y + 1, k.z, '#ffffff', 24, 8, 0.8, 0.6);
  }
  function bestSpawn() {
    let best = arena.spawns[0], bd = -1;
    for (const sp of arena.spawns) {
      let d = Infinity;
      for (const o of karts) if (!o.out) d = Math.min(d, Math.hypot(o.x - sp[0], o.z - sp[1]));
      d += Math.random() * 6;
      if (d > bd) { bd = d; best = sp; }
    }
    return best;
  }

  // ---------- Items and projectiles ----------
  function rollItem(k) {
    const w = { bouncer: 30, seeker: 16, goo: 20, nitro: 14, shield: k.shields >= SHIELDS ? 0 : k.shields === 1 ? 20 : 9, mega: k.shields === 1 ? 13 : 7 };
    let r = Math.random() * Object.values(w).reduce((a, b) => a + b, 0);
    for (const id of ITEM_IDS) { r -= w[id]; if (r <= 0) return id; }
    return 'bouncer';
  }
  function takeBox(b, k, quiet) {
    if (!b.up) return;
    b.up = false; b.t = 6;
    b.grp.visible = false;
    burst(b.x, b.grp.position.y, b.z, '#ff9ef0', 18, 7, 0.6, 0.5);
    burst(b.x, b.grp.position.y, b.z, '#9ef3ff', 14, 7, 0.6, 0.5);
    if (k && !k.item && !k.rollT) { k.rollT = 1.1; if (k === me) sfx.box(); }
    if (!quiet && netMode === 'pub') pub.lobby.send('box', { i: b.i });
  }
  function useItem(k, back) {
    if (!k.item || k.out || state !== 'play') return;
    const it = k.item;
    k.item = null; k.holdT = 0;
    const [fx, fz] = fwd(k), sp = Math.hypot(k.vx, k.vz);
    if (it === 'nitro') { k.boost = Math.max(k.boost, 1.6); if (k === me) sfx.boost(); burst(k.x - fx * 1.6, k.y + 0.6, k.z - fz * 1.6, '#ff9a3c', 20, 8, 0.4, 0.5); return; }
    if (it === 'shield') { k.shields = Math.min(SHIELDS, k.shields + 1); if (k === me) { sfx.shieldUp(); toast('Shield back!'); } burst(k.x, k.y + 1.5, k.z, k.color, 20, 6, 0.8, 0.6); return; }
    if (it === 'mega') { k.mega = 6; if (k === me) sfx.mega(); burst(k.x, k.y + 1.5, k.z, '#ffe66b', 30, 10, 0.8, 0.7); return; }
    const dir = back ? -1 : 1;
    const p = { id: k.nid + ':' + (projN++), kind: it, owner: k.nid, x: k.x + fx * dir * 2.4, z: k.z + fz * dir * 2.4, y: 0, vx: 0, vz: 0, vy: 0, age: 0, bounces: 0, target: null };
    if (it === 'bouncer') { const s = Math.max(36, sp * dir + 26); p.vx = fx * dir * s; p.vz = fz * dir * s; }
    else if (it === 'seeker') { const s = 27; p.vx = fx * dir * s; p.vz = fz * dir * s; }
    else if (it === 'goo') {
      if (back) { p.x = k.x - fx * 2.6; p.z = k.z - fz * 2.6; p.landed = true; }
      else { p.vx = fx * (sp + 12); p.vz = fz * (sp + 12); p.vy = 9; p.y = k.y + 1.5; p.air = true; }
    }
    if (!p.air) p.y = H(p.x, p.z);
    spawnProj(p);
    if (it === 'goo') sfx.goo(); else if (k === me || dist(k, me) < 30) sfx.fire();
    if (netMode === 'pub') pub.lobby.send('fire', { id: p.id, k: p.kind, o: p.owner, x: r2(p.x), y: r2(p.y), z: r2(p.z), vx: r2(p.vx), vz: r2(p.vz), vy: r2(p.vy), a: p.air ? 1 : 0, l: p.landed ? 1 : 0 });
  }
  const dist = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.z - b.z) : Infinity);
  const projGeo = {
    ball: new THREE.SphereGeometry(0.6, 14, 10),
    bee: new THREE.SphereGeometry(0.5, 10, 8).scale(1, 0.9, 1.4),
    stripe: new THREE.CylinderGeometry(0.47, 0.47, 0.18, 10).rotateX(PI / 2),
    wingG: new THREE.PlaneGeometry(0.7, 0.4),
    goo: new THREE.CylinderGeometry(1.5, 1.6, 0.14, 14),
    blob: new THREE.SphereGeometry(0.4, 8, 6),
  };
  const projMat = {
    ball: new THREE.MeshLambertMaterial({ color: '#ff8a1f', emissive: 0x662200 }),
    bee: lambert('#ffd23d', { emissive: 0x332200 }), stripe: lambert('#22222a'),
    wing: new THREE.MeshBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
    goo: new THREE.MeshLambertMaterial({ color: '#6be04f', emissive: 0x114400 }),
  };
  function spawnProj(p) {
    const g = new THREE.Group();
    if (p.kind === 'bouncer') {
      g.add(new THREE.Mesh(projGeo.ball, projMat.ball));
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff9a3c, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.setScalar(2.6); g.add(glow);
    } else if (p.kind === 'seeker') {
      g.add(new THREE.Mesh(projGeo.bee, projMat.bee));
      const s1 = new THREE.Mesh(projGeo.stripe, projMat.stripe); s1.position.z = -0.15; g.add(s1);
      const s2 = new THREE.Mesh(projGeo.stripe, projMat.stripe); s2.position.z = -0.5; s2.scale.setScalar(0.75); g.add(s2);
      p.wings = [];
      for (const sx of [-1, 1]) { const w = new THREE.Mesh(projGeo.wingG, projMat.wing); w.position.set(sx * 0.45, 0.4, 0); g.add(w); p.wings.push(w); }
    } else {
      const disc = new THREE.Mesh(projGeo.goo, projMat.goo); disc.position.y = 0.07; g.add(disc);
      for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(projGeo.blob, projMat.goo); b.position.set(Math.cos(i * 1.7) * 0.8, 0.15, Math.sin(i * 1.7) * 0.8); b.scale.y = 0.55; g.add(b); }
      g.scale.setScalar(p.landed ? 1 : 0.4);
    }
    scene.add(g);
    p.g = g;
    p.life = p.kind === 'goo' ? 20 : p.kind === 'seeker' ? 6 : 5;
    projectiles.push(p);
  }
  function removeProj(id, fx = true) {
    const i = projectiles.findIndex(p => p.id === id);
    if (i < 0) return;
    const p = projectiles[i];
    if (fx) burst(p.x, p.y + 0.6, p.z, p.kind === 'goo' ? '#6be04f' : p.kind === 'seeker' ? '#ffd23d' : '#ff8a1f', 18, 8, 0.6, 0.5);
    scene.remove(p.g);
    projectiles.splice(i, 1);
  }
  function stepProj(p, dt) {
    p.age += dt; p.life -= dt;
    if (p.life <= 0) return removeProj(p.id);
    if (p.kind === 'goo') {
      if (p.air) {
        p.vy -= G * dt; p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt;
        collideStatic(p, 0.5);
        const g = H(p.x, p.z);
        if (p.y <= g) { p.air = false; p.landed = true; p.y = g; burst(p.x, g + 0.3, p.z, '#6be04f', 14, 5, 0.6, 0.5); }
      } else p.y = H(p.x, p.z);
      p.g.scale.setScalar(Math.min(1, p.g.scale.x + dt * 4) * (1 + Math.sin(p.age * 5) * 0.04));
      if (p.life < 1) p.g.scale.multiplyScalar(p.life);
    } else {
      if (p.kind === 'seeker') {
        if (p.age > 0.25) {
          if (!p.target || p.target.out) p.target = seekTarget(p);
          const t = p.target;
          if (t) {
            const want = Math.atan2(t.x - p.x, t.z - p.z), cur = Math.atan2(p.vx, p.vz);
            const na = cur + clamp(angDiff(want, cur), -2.8 * dt, 2.8 * dt), s = Math.hypot(p.vx, p.vz);
            p.vx = Math.sin(na) * s; p.vz = Math.cos(na) * s;
          }
        }
        if (Math.random() < 0.5) sparks.spawn(p.x, p.y + 0.8, p.z, 0, 0.5, 0, 0.3, '#ffe66b', 0, 0);
      } else if (Math.random() < 0.7) sparks.spawn(p.x, p.y + 0.6, p.z, 0, 0.5, 0, 0.35, '#ff8a1f', 0, 0);
      p.x += p.vx * dt; p.z += p.vz * dt;
      const n = collideStatic(p, 0.6);
      if (n) {
        if (p.kind === 'seeker') return removeProj(p.id);
        const vn = p.vx * n[0] + p.vz * n[1];
        if (vn < 0) { p.vx -= 2 * vn * n[0]; p.vz -= 2 * vn * n[1]; p.bounces++; if (dist(p, me) < 25) tone({ freq: 500, to: 250, dur: 0.07, type: 'square', vol: 0.025 }); }
        if (p.bounces > 4) return removeProj(p.id);
      }
      p.y = H(p.x, p.z) + (p.kind === 'seeker' ? 0.9 + Math.sin(p.age * 9) * 0.15 : 0.6);
    }
    p.g.position.set(p.x, p.y, p.z);
    if (p.kind === 'seeker') { p.g.rotation.y = Math.atan2(p.vx, p.vz); for (const w of p.wings) w.rotation.z = Math.sin(p.age * 60) * 0.6 * Math.sign(w.position.x); }
    if (p.kind === 'bouncer') p.g.rotation.x += dt * 12;
    // Hits: only on karts this browser owns.
    for (const k of karts) {
      if (k.out || !k.local || k.inv > 0) continue;
      if (k.nid === p.owner && p.age < 0.8) continue;
      const r = radius(k) + (p.kind === 'goo' ? 1.2 : 0.6);
      if ((k.x - p.x) ** 2 + (k.z - p.z) ** 2 < r * r && Math.abs(k.y - p.y) < 2.4) {
        hitKart(k, byNid.get(p.owner) || null, p.id, p.kind);
        return;
      }
    }
  }
  function seekTarget(p) {
    let best = null, bd = 70;
    const a = Math.atan2(p.vx, p.vz);
    for (const k of karts) {
      if (k.out || k.nid === p.owner) continue;
      const d = dist(p, k);
      if (d < bd && Math.abs(angDiff(Math.atan2(k.x - p.x, k.z - p.z), a)) < 1.3) { bd = d; best = k; }
    }
    return best;
  }

  // ---------- Bots ----------
  function stepBot(k, dt) {
    const ai = k.ai, D = diffOf(k);
    ai.t -= dt;
    if (k.out) return;
    if (ai.t <= 0) {
      ai.t = D.react * (0.7 + Math.random() * 0.6);
      ai.aimErr = (Math.random() - 0.5) * D.err * 2;
      // Want an item? Go for a box. Otherwise hunt the nearest kart (stick to a target a while).
      const wantBox = !k.item && !k.rollT;
      let box = null;
      if (wantBox) {
        let bd = 34;
        for (const b of boxes) if (b.up) { const d = Math.hypot(b.x - k.x, b.z - k.z); if (d < bd) { bd = d; box = b; } }
      }
      if (!ai.target || ai.target.out || Math.random() < 0.15) {
        let best = null, bd = Infinity;
        for (const o of karts) {
          if (o === k || o.out) continue;
          const d = dist(k, o) * (0.75 + Math.random() * 0.5) * (o.inv > 0 ? 1.6 : 1);
          if (d < bd) { bd = d; best = o; }
        }
        ai.target = best;
      }
      ai.box = k.mega > 0 ? null : box;
      botItems(k);
    }
    const tg = ai.target, lead = k.mega > 0 ? 0 : 0.5;
    const goal = ai.box && ai.box.up ? ai.box : tg && !tg.out ? { x: tg.x + tg.vx * lead, z: tg.z + tg.vz * lead } : { x: 0, z: 0 };
    let want = Math.atan2(goal.x - k.x, goal.z - k.z) + ai.aimErr;
    // Steer around obstacles and away from the edge.
    const [fx, fz] = fwd(k), look = 7;
    const ax = k.x + fx * look, az = k.z + fz * look;
    for (const ob of arena.obstacles) {
      const ox = ob.t === 'c' ? ob.x : clamp(ax, ob.x0, ob.x1), oz = ob.t === 'c' ? ob.z : clamp(az, ob.z0, ob.z1);
      const r = (ob.t === 'c' ? ob.r : 0) + 3, d = Math.hypot(ax - ox, az - oz);
      if (d < r) { const side = Math.sign((ox - k.x) * fz - (oz - k.z) * fx) || 1; want += side * 0.9 * (1 - d / r); }
    }
    const edge = arena.shape === 'circle' ? Math.hypot(k.x, k.z) / (arena.R - 6) : Math.max(Math.abs(k.x), Math.abs(k.z)) / (arena.S - 5);
    if (edge > 0.92) want = lerp(want, Math.atan2(-k.x, -k.z), clamp((edge - 0.92) * 6, 0, 0.8));
    // Dodge incoming bouncers (Normal and Hard).
    if (D.drift > 0) for (const p of projectiles) {
      if (p.owner === k.nid || p.kind === 'goo') continue;
      const d = dist(p, k);
      if (d < 12 && (p.vx * (k.x - p.x) + p.vz * (k.z - p.z)) > 0) { want += Math.sign((p.x - k.x) * fz - (p.z - k.z) * fx || 1) * 0.6; break; }
    }
    // Goo puddles: steer around.
    for (const p of projectiles) if (p.kind === 'goo' && !p.air && Math.hypot(p.x - ax, p.z - az) < 3.5) { want += 0.7; break; }
    const diffA = angDiff(k.yaw, want);
    k.steer = clamp(diffA * 2.2, -1, 1);
    const sp = Math.hypot(k.vx, k.vz);
    // Stuck? Back up and turn.
    if (sp < 2 && state === 'play' && k.spin <= 0) ai.stuck += dt; else ai.stuck = Math.max(0, ai.stuck - dt * 2);
    if (ai.stuck > 1) { ai.rev = 0.9; ai.stuck = 0; }
    if (ai.rev > 0) { ai.rev -= dt; k.throttle = -1; k.steer = -k.steer || 1; }
    else k.throttle = Math.abs(diffA) > 1.9 && sp > 14 ? 0.3 : 1;
    // Drift through big turns.
    const wantDrift = D.drift > 0 && Math.abs(diffA) > 0.7 && sp > 13 && Math.random() < D.drift;
    if (k.drift) k.driftKey = Math.abs(diffA) > 0.2 && k.drift.t < (D.drift >= 1 ? 1.9 : 1.0);
    else k.driftKey = wantDrift;
  }
  function botItems(k) {
    if (!k.item) return;
    k.holdT += 0.3;
    const it = k.item, t = k.ai.target, [fx, fz] = fwd(k);
    const ahead = o => { const dx = o.x - k.x, dz = o.z - k.z, d = Math.hypot(dx, dz); return { d, dot: (dx * fx + dz * fz) / (d || 1) }; };
    if (it === 'nitro' && k.ground && Math.abs(k.steer) < 0.3) return useItem(k);
    if (it === 'shield') return useItem(k);
    if (it === 'mega' && t && ahead(t).d < 18) return useItem(k);
    if (it === 'bouncer' && t) { const a = ahead(t); if (a.d < 28 && a.dot > 0.96 - diffOf(k).err) return useItem(k); }
    if (it === 'seeker') { for (const o of karts) if (o !== k && !o.out) { const a = ahead(o); if (a.d < 45 && a.dot > 0.5) return useItem(k); } }
    if (it === 'goo') {
      for (const o of karts) if (o !== k && !o.out) { const a = ahead(o); if (a.d < 14 && a.dot < -0.6) return useItem(k, true); }
      if (k.holdT > 8) return useItem(k, true);
    }
    if (k.holdT > 14) useItem(k, it === 'goo');
  }

  // ---------- Input ----------
  const keys = {};
  let touch = { l: 0, r: 0, gas: 0, brake: 0, drift: 0 };
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && $('overlay').hidden) e.preventDefault();
    if (e.repeat) return;
    keys[e.code] = true;
    if ((e.code === 'Escape' || e.code === 'KeyP') && (state === 'play' || state === 'count' || state === 'spectate')) { pause(); return; }
    if (state === 'play' && me && !me.out) {
      if (e.code === 'Space' || e.code === 'KeyE' || e.code === 'KeyJ') useItem(me, keys.KeyS || keys.ArrowDown);
      if (e.code === 'KeyQ' || e.code === 'KeyK') useItem(me, true);
    }
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  renderer.domElement.addEventListener('mousedown', e => { if (state === 'play' && me && !me.out) useItem(me, e.button === 2); });
  renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
  for (const [id, key] of [['t-left', 'l'], ['t-right', 'r'], ['t-gas', 'gas'], ['t-brake', 'brake'], ['t-drift', 'drift']]) {
    const b = $(id);
    b.addEventListener('pointerdown', e => { e.preventDefault(); touch[key] = 1; });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => { touch[key] = 0; });
  }
  $('t-item').addEventListener('pointerdown', e => { e.preventDefault(); if (state === 'play' && me && !me.out) useItem(me, touch.brake > 0); });
  let touchUsed = false;
  addEventListener('pointerdown', e => { if (e.pointerType === 'touch') touchUsed = true; });
  function readInput() {
    if (!me) return;
    const right = keys.KeyD || keys.ArrowRight || touch.r, left = keys.KeyA || keys.ArrowLeft || touch.l;
    me.steer = (right ? 1 : 0) - (left ? 1 : 0);
    const gas = keys.KeyW || keys.ArrowUp || touch.gas || (touchUsed && !touch.brake), brake = keys.KeyS || keys.ArrowDown || touch.brake;
    me.throttle = gas && !brake ? 1 : brake ? -1 : 0;
    me.driftKey = !!(keys.ShiftLeft || keys.ShiftRight || touch.drift);
  }

  // ---------- Camera ----------
  let shake = 0, camYaw = 0, camInit = false, spectate = null;
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  function updateCamera(dt) {
    if (state === 'menu' || !me) {
      camYaw += dt * 0.15;
      const r = (arena.shape === 'circle' ? arena.R : arena.S) * 0.95;
      camPos.set(Math.sin(camYaw) * r, 26, Math.cos(camYaw) * r);
      camera.position.copy(camPos); camera.lookAt(0, 2, 0);
      camInit = false;
      return;
    }
    let k = me;
    if (k.out && netMode !== 'pub') {
      if (!spectate || spectate.out) spectate = alive().sort((a, b) => b.kos - a.kos)[0] || me;
      k = spectate;
    }
    const back = keys.KeyC ? -1 : 1;
    const targetYaw = k.yaw + (k.drift ? k.drift.dir * -0.22 : 0);
    if (!camInit) { camYaw = targetYaw; camInit = true; }
    camYaw += angDiff(targetYaw, camYaw) * (1 - Math.exp(-(back < 0 ? 30 : 5.5) * dt));
    const sp = Math.hypot(k.vx, k.vz), dist0 = 7.2 + sp * 0.05 + (k.mega > 0 ? 2.5 : 0);
    const yawUse = back < 0 ? camYaw + PI : camYaw;
    const tx = k.x - Math.sin(yawUse) * dist0, tz = k.z - Math.cos(yawUse) * dist0;
    let ty = k.y + 3.3 + (k.mega > 0 ? 1.4 : 0);
    ty = Math.max(ty, H(tx, tz) + 1.6);
    const f = 1 - Math.exp(-9 * dt);
    camPos.x = lerp(camPos.x, tx, back < 0 ? 1 : f); camPos.z = lerp(camPos.z, tz, back < 0 ? 1 : f); camPos.y = lerp(camPos.y, ty, 1 - Math.exp(-6 * dt));
    camera.position.copy(camPos);
    if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 1.6); }
    camLook.set(k.x + Math.sin(yawUse) * 3, k.y + 1.3, k.z + Math.cos(yawUse) * 3);
    camera.lookAt(camLook);
    const fov = 64 + clamp(sp - 12, 0, 20) * 0.45 + (k.boost > 0 ? 7 : 0);
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = lerp(camera.fov, fov, 1 - Math.exp(-5 * dt)); camera.updateProjectionMatrix(); }
  }

  // ---------- Kart visuals ----------
  function drawKart(k, dt, t) {
    if (!k.m) buildKartModel(k);
    const m = k.m;
    const showOut = k.out && k.outT > 0.25;
    m.root.visible = !showOut;
    m.shadow.visible = !showOut;
    if (showOut) return;
    m.root.position.set(k.x, k.y, k.z);
    const slide = k.drift ? k.drift.dir * -0.38 : 0;
    m.root.rotation.y = k.yaw + (k.spin > 0 ? (0.9 - k.spin) * TAU * 1.6 : 0);
    m.body.rotation.y = lerp(m.body.rotation.y, slide, 1 - Math.exp(-10 * dt));
    // Tilt to the slope and lean into turns.
    const [gx, gz] = grad(k.x, k.z), [fx, fz] = fwd(k);
    const pitchT = k.ground ? -Math.atan(gx * fx + gz * fz) : clamp(-k.vy * 0.03, -0.4, 0.4);
    const rollT = k.ground ? Math.atan(gx * fz - gz * fx) + k.steer * 0.06 : 0;
    m.tilt.rotation.x = lerp(m.tilt.rotation.x, pitchT, 1 - Math.exp(-12 * dt));
    m.tilt.rotation.z = lerp(m.tilt.rotation.z, rollT, 1 - Math.exp(-12 * dt));
    const sc = k.mega > 0 && !(k.mega < 1 && Math.sin(t * 30) > 0) ? 1.65 : 1;
    m.root.scale.setScalar(lerp(m.root.scale.x, sc, 0.2));
    const vf = k.vx * fx + k.vz * fz;
    k.wheelRot += vf * dt / 0.4;
    for (const w of m.wheels) { w.spin.rotation.x = k.wheelRot; if (w.front) w.holder.rotation.y = -k.steer * 0.45; }
    m.body.position.y = k.ground ? Math.sin(t * 40 + k.x) * 0.02 * clamp(Math.abs(vf) / MAXV, 0, 1) : 0;
    // Hurt blink, mega glow.
    m.body.visible = k.inv <= 0 || Math.sin(t * 40) > -0.3;
    if (k.mega > 0) m.paint.emissive.setHSL((t * 2) % 1, 1, 0.35); else if (k.boost > 0) m.paint.emissive.setRGB(0.25, 0.12, 0); else m.paint.emissive.setRGB(0, 0, 0);
    // Orbiting shields.
    for (let i = 0; i < SHIELDS; i++) {
      const o = m.orbs[i];
      o.visible = i < k.shields;
      const a = t * 2.4 + i * TAU / SHIELDS;
      o.position.set(Math.sin(a) * 1.75, 1.55 + Math.sin(t * 3 + i) * 0.15, Math.cos(a) * 1.75);
    }
    const g = H(k.x, k.z);
    m.shadow.position.set(k.x, g + 0.06, k.z);
    m.shadow.rotation.z = -k.yaw;
    const air = clamp((k.y - g) / 6, 0, 0.8);
    m.shadow.scale.setScalar((1 - air * 0.5) * (k.mega > 0 ? 1.6 : 1));
    m.shadow.material.opacity = 1 - air;
    // Exhaust, drift sparks and boost flames.
    if (Math.random() < 0.6 && !k.out) {
      const bx = k.x - fx * 1.6, bz = k.z - fz * 1.6;
      if (k.boost > 0) for (let i = 0; i < 2; i++) sparks.spawn(bx + rnd(-0.3, 0.3), k.y + 0.55, bz + rnd(-0.3, 0.3), -fx * 6 + rnd(-1, 1), rnd(0.5, 2), -fz * 6 + rnd(-1, 1), 0.3, i ? '#ff6a1f' : '#ffd23d', 0, 2);
      else if (Math.abs(vf) > 3 && Math.random() < 0.25) puffs.spawn(bx, k.y + 0.6, bz, -fx * 2, 1, -fz * 2, 0.5, '#45414c', -1, 1);
    }
    if (k.drift && k.ground) {
      const col = ['#ffffff', '#4fc3ff', '#ff9a3c', '#c77dff'][k.drift.lv];
      for (const side of [-1, 1]) {
        const wx = k.x - fx * 0.9 + fz * side * 0.95, wz = k.z - fz * 0.9 - fx * side * 0.95;
        sparks.spawn(wx, k.y + 0.15, wz, rnd(-2, 2) - fx * 3, rnd(1, 4), rnd(-2, 2) - fz * 3, 0.25, col, 14, 1);
      }
      if (Math.random() < 0.3) puffs.spawn(k.x - fx * 1.2, k.y + 0.3, k.z - fz * 1.2, rnd(-1, 1), 0.8, rnd(-1, 1), 0.6, '#5a524a', -0.5, 1);
    }
  }

  // ---------- HUD ----------
  const hudEl = $('kk-hud'), mapCanvas = $('kk-map'), mapCtx = mapCanvas.getContext('2d');
  let bannerT = 0, lastHud = '', mapT = 0, flashT = 0;
  function banner(big, small = '', ms = 1200) {
    const b = $('kk-banner');
    b.querySelector('b').textContent = big;
    b.querySelector('small').textContent = small;
    b.classList.add('on');
    bannerT = ms / 1000;
  }
  function toast(text) { addFeed(text); }
  function addFeed(text) {
    feed.unshift({ text, t: 4.5 });
    if (feed.length > 5) feed.pop();
    lastHud = '';
  }
  function flash(a) { flashT = a; }
  function fmtClock(s) { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  function updateHud(dt) {
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('kk-banner').classList.remove('on'); }
    if (flashT > 0) { flashT = Math.max(0, flashT - dt * 1.8); $('kk-flash').style.opacity = flashT; }
    for (const f of feed) f.t -= dt;
    if (feed.length && feed[feed.length - 1].t <= 0) { feed.pop(); lastHud = ''; }
    if (!me) return;
    const roll = me.rollT > 0;
    const itemKey = roll ? 'roll' + Math.floor(me.rollT * 12) : me.item || '';
    const list = [...karts].sort((a, b) => (netMode === 'pub' ? b.kos - a.kos : (a.out - b.out) || b.shields - a.shields || b.kos - a.kos));
    const boardKey = list.map(k => `${k.name}${k.shields}${k.out}${k.kos}`).join('|');
    const clock = netMode === 'pub' ? `${pub?.lobby.code ? `${pub.lobby.code} · ` : ''}${pub ? pub.lobby.names.size : 1} online` : state === 'count' ? fmtClock(MATCH_TIME) : fmtClock(matchT);
    const key = [me.shields, me.kos, itemKey, boardKey, clock, feed.map(f => f.text).join('/')].join('#');
    $('kk-spd').textContent = Math.round(Math.hypot(me.vx, me.vz) * 3.6);
    const dr = $('kk-drift');
    if (me.drift) { dr.classList.add('on'); dr.style.background = ['rgba(255,255,255,.3)', '#2f8fd6', '#e8742a', '#9b4dff'][me.drift.lv]; dr.textContent = me.drift.lv ? ['', 'MINI TURBO', 'SUPER TURBO', 'ULTRA TURBO'][me.drift.lv] : 'DRIFT'; }
    else dr.classList.remove('on');
    if (key === lastHud) return;
    lastHud = key;
    const sh = $('kk-shields').children;
    for (let i = 0; i < SHIELDS; i++) sh[i].className = i < me.shields ? '' : 'off';
    $('kk-shields').style.cssText = `--c:${me.color}`;
    $('kk-kos').textContent = me.kos;
    $('s-kos').textContent = me.kos;
    $('kk-clock').textContent = clock;
    $('s-time').textContent = clock;
    const itemEl = $('kk-item');
    itemEl.classList.toggle('roll', roll);
    itemEl.querySelector('span').textContent = roll ? ITEMS[ITEM_IDS[Math.floor(me.rollT * 12) % ITEM_IDS.length]].icon : me.item ? ITEMS[me.item].icon : '';
    itemEl.querySelector('small').textContent = roll ? '' : me.item ? ITEMS[me.item].name : '';
    $('kk-board').innerHTML = list.map(k => `<div class="${k === me ? 'me' : ''} ${k.out && netMode !== 'pub' ? 'out' : ''}"><span><span style="color:${k.color}">●</span> ${esc(k === me ? 'You' : k.name)}</span><i>${netMode === 'pub' ? `${k.kos} KO` : '◆'.repeat(k.shields) + '◇'.repeat(SHIELDS - k.shields)}</i></div>`).join('');
    $('kk-feed').innerHTML = feed.slice().reverse().map(f => `<div>${esc(f.text)}</div>`).join('');
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function drawMap() {
    const c = mapCtx, s = 240, ext = arena.shape === 'circle' ? arena.R : arena.S, k = s / 2 / (ext + 3);
    const P = (x, z) => [s / 2 - x * k, s / 2 - z * k]; // north-up from the start view
    c.clearRect(0, 0, s, s);
    c.save();
    c.beginPath(); c.arc(s / 2, s / 2, s / 2 - 2, 0, TAU); c.clip();
    c.fillStyle = 'rgba(255,255,255,.12)';
    if (arena.shape === 'circle') { c.beginPath(); c.arc(s / 2, s / 2, arena.R * k, 0, TAU); c.fill(); c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 2; c.beginPath(); c.arc(s / 2, s / 2, (arena.R - 15) * k, 0, TAU); c.stroke(); }
    else { c.fillRect(s / 2 - arena.S * k, s / 2 - arena.S * k, arena.S * 2 * k, arena.S * 2 * k); }
    c.fillStyle = 'rgba(255,207,58,.55)';
    for (const r of arena.ramps) { const [x, y] = P(r.x, r.z); c.save(); c.translate(x, y); c.rotate(-r.a); c.fillRect(-r.w * k, -r.len / 2 * k, r.w * 2 * k, r.len * k); c.restore(); }
    c.fillStyle = 'rgba(20,10,30,.7)';
    for (const o of arena.obstacles) {
      if (o.t === 'c') { const [x, y] = P(o.x, o.z); c.beginPath(); c.arc(x, y, o.r * k + 1, 0, TAU); c.fill(); }
      else { const [x0, y0] = P(o.x1, o.z1); c.fillRect(x0, y0, (o.x1 - o.x0) * k, (o.z1 - o.z0) * k); }
    }
    c.fillStyle = '#ff9ef0';
    for (const b of boxes) if (b.up) { const [x, y] = P(b.x, b.z); c.fillRect(x - 2.5, y - 2.5, 5, 5); }
    for (const p of projectiles) { const [x, y] = P(p.x, p.z); c.fillStyle = p.kind === 'goo' ? '#6be04f' : '#ffb347'; c.beginPath(); c.arc(x, y, 3, 0, TAU); c.fill(); }
    for (const kk of karts) {
      if (kk.out) continue;
      const [x, y] = P(kk.x, kk.z);
      c.fillStyle = kk.color; c.strokeStyle = kk === me ? '#fff' : 'rgba(0,0,0,.6)'; c.lineWidth = kk === me ? 3 : 1.5;
      c.save(); c.translate(x, y); c.rotate(-kk.yaw);
      c.beginPath(); c.moveTo(0, -8); c.lineTo(6, 6); c.lineTo(-6, 6); c.closePath(); c.fill(); c.stroke();
      c.restore();
    }
    c.restore();
  }

  // ---------- Match flow ----------
  let state = 'menu', matchT = MATCH_TIME, countT = 0, endT = 0, netMode = null, rocketStart = false;
  const ui = Arcade.overlay($('overlay'));
  const overlayEl = $('overlay');
  function clearMatch() {
    for (const k of karts) disposeKart(k);
    for (const p of [...projectiles]) removeProj(p.id, false);
    karts = []; projectiles = []; feed = []; byNid.clear();
    spectate = null; camInit = false; lastHud = '';
  }
  function startSolo() {
    netMode = null;
    leavePub();
    arena = ARENAS[prefs.arena] || ARENAS[0];
    diff = DIFFS[prefs.diff] || DIFFS[1];
    buildArena();
    clearMatch();
    me = reg(makeKart('You', COLORS[prefs.color] || COLORS[0], false), 'p0');
    karts.push(me);
    const used = new Set([me.color]);
    const names = NAMES.slice().sort(() => Math.random() - 0.5);
    for (let i = 1; i < KARTS; i++) {
      const color = COLORS.find(c => !used.has(c));
      used.add(color);
      karts.push(reg(makeKart(names[i], color, true), 'b' + i));
    }
    const spawns = arena.spawns.filter((_, i) => i % 2 === 0).concat(arena.spawns.filter((_, i) => i % 2));
    karts.forEach((k, i) => placeKart(k, spawns[i % spawns.length]));
    matchT = MATCH_TIME;
    countT = 3.6;
    state = 'count';
    rocketStart = false;
    hudEl.hidden = false;
    ui.hide();
    Arcade.countPlay();
    shake = 0;
  }
  function placeOf(k) {
    if (k.out) return k.place;
    const ranked = alive().sort((a, b) => b.shields - a.shields || b.kos - a.kos);
    return ranked.indexOf(k) + 1;
  }
  function checkEnd() {
    if (state !== 'play' && state !== 'spectate') return;
    const left = alive();
    if (me.out && state === 'play') { state = 'spectate'; endT = 2.4; }
    if (left.length <= 1) { if (left[0]) left[0].place = 1; if (state !== 'over') { state = 'spectate'; endT = Math.min(endT || 2, 2); } }
  }
  function score() {
    const place = placeOf(me);
    const bonus = [0, 600, 300, 150, 60, 0, 0][place] || 0;
    return Math.round((me.kos * 150 + bonus + (place === 1 ? me.shields * 100 : 0)) * diff.mult);
  }
  function endMatch(timeUp) {
    if (state === 'over') return;
    // Finish order for everyone still in: shields, then knockouts.
    const left = alive().sort((a, b) => b.shields - a.shields || b.kos - a.kos);
    left.forEach((k, i) => { k.place = i + 1; });
    state = 'over';
    hudEl.hidden = true;
    const place = me.place || placeOf(me);
    if (place === 1) {
      sfx.win();
      Arcade.flag('kart-kaboom-win');
      if (diff.id === 'hard') Arcade.flag('kart-kaboom-hard');
      if (me.lost === 0) Arcade.flag('kart-kaboom-flawless');
    }
    const rows = [...karts].sort((a, b) => a.place - b.place)
      .map(k => `<tr class="${k === me ? 'me' : ''}"><td>${k.place}.</td><td><span style="color:${k.color}">●</span> ${esc(k === me ? 'You' : k.name)}</td><td>${k.kos} KO · ${k.out ? 'out' : '◆'.repeat(k.shields)}</td></tr>`).join('');
    Arcade.finish(ui, {
      score: score(),
      title: place === 1 ? 'Last kart standing! 🏆' : `${['', '1st', '2nd', '3rd', '4th', '5th', '6th'][place]} place`,
      lines: [`${arena.name} · ${diff.name} bots · ${me.kos} knockout${me.kos === 1 ? '' : 's'}${timeUp ? ' · time up' : ''}`],
      html: `<table class="kk-table">${rows}</table><div class="menu" style="margin-bottom:8px"><button class="btn secondary" type="button" data-menu>Change arena or bots</button></div>`,
      button: 'Battle again',
      onAction: startSolo,
    });
    $('best').textContent = Arcade.getBest(ID).toLocaleString();
    overlayEl.querySelector('[data-menu]')?.addEventListener('click', showMenu);
  }

  function pause() {
    if (netMode === 'pub') {
      ui.show({ title: 'Public lobby', html: `<p>You're still in the arena while this is open.</p><div class="menu"><button class="btn secondary" type="button" data-leave>Leave lobby</button></div>`, button: 'Back to the battle', onAction: () => ui.hide(), onRender: p => p.querySelector('[data-leave]').addEventListener('click', showMenu) });
      return;
    }
    if (state === 'paused') return;
    const was = state;
    state = 'paused';
    ui.show({
      title: 'Paused',
      html: `<p>${me.kos} KO · ${me.out ? 'out' : `${me.shields} shield${me.shields === 1 ? '' : 's'}`} · ${fmtClock(matchT)} left</p><div class="menu"><button class="btn secondary" type="button" data-quit>Quit battle</button></div>`,
      button: 'Resume',
      onAction: () => { state = was; ui.hide(); },
      onRender: p => p.querySelector('[data-quit]').addEventListener('click', showMenu),
    });
  }
  Arcade.onBlur(() => { if ((state === 'play' || state === 'count') && overlayEl.hidden && netMode !== 'pub') pause(); });

  function menuHtml() {
    const pick = (list, cur, key, label) => `<p class="kk-label">${label}</p><div class="kk-pick">${list.map((x, i) => `<button class="btn ${i === cur ? '' : 'secondary'}" type="button" data-${key}="${i}">${x.name}${x.desc ? `<small>${x.desc}</small>` : ''}</button>`).join('')}</div>`;
    return `<div class="kk-title">KART KABOOM</div>
      <div class="kk-sub">Six karts, three shields each. Grab <b>?</b> boxes for items. Last kart rolling wins.</div>
      <div class="kk-items">${ITEM_IDS.map(id => `<div title="${ITEMS[id].desc}"><b>${ITEMS[id].icon} ${ITEMS[id].name}</b>${ITEMS[id].desc}</div>`).join('')}</div>
      ${pick(ARENAS, prefs.arena, 'arena', 'Arena')}${pick(DIFFS, prefs.diff, 'diff', 'Bots')}
      <p class="kk-label">Your kart</p><div class="kk-colors">${COLORS.map((c, i) => `<button type="button" data-color="${i}" class="${i === prefs.color ? 'on' : ''}" style="background:${c}" aria-label="Colour ${i + 1}"></button>`).join('')}</div>
      ${typeof PublicLobby !== "undefined" && PublicLobby.enabled ? `<div class="menu" style="margin-top:4px"><button class="btn secondary" type="button" data-pub>Join a public lobby <small style="font-weight:400;opacity:.8">· endless battle with real players</small></button>
        <div class="row"><button class="btn secondary" type="button" data-room>Create private room</button><input class="field" data-code maxlength="4" placeholder="CODE" autocomplete="off" aria-label="Room code"><button class="btn secondary" type="button" data-join>Join</button></div></div><p class="error">${pubError}</p>` : ''}`;
  }
  function showMenu() {
    state = 'menu';
    netMode = null;
    leavePub();
    hudEl.hidden = true;
    clearMatch();
    me = null;
    if (!world || arena !== (ARENAS[prefs.arena] || ARENAS[0])) { arena = ARENAS[prefs.arena] || ARENAS[0]; buildArena(); }
    ui.show({
      title: '', html: menuHtml(), button: 'Start battle', onAction: startSolo,
      onRender: p => {
        p.querySelector('h2')?.remove();
        p.querySelector('[data-pub]')?.addEventListener('click', () => joinPub());
        p.querySelector('[data-room]')?.addEventListener('click', () => joinPub({ create: true }));
        const code = p.querySelector('[data-code]');
        p.querySelector('[data-join]')?.addEventListener('click', () => joinPub({ room: code.value }));
        code?.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') joinPub({ room: code.value }); });
        p.querySelectorAll('[data-arena]').forEach(b => b.addEventListener('click', () => { prefs.arena = +b.dataset.arena; savePrefs(); showMenu(); }));
        p.querySelectorAll('[data-diff]').forEach(b => b.addEventListener('click', () => { prefs.diff = +b.dataset.diff; savePrefs(); showMenu(); }));
        p.querySelectorAll('[data-color]').forEach(b => b.addEventListener('click', () => { prefs.color = +b.dataset.color; savePrefs(); showMenu(); }));
      },
    });
  }

  // ---------- Public lobby ----------
  const PUB_KARTS = 6;
  let pub = null, pubError = '', pubToken = 0, pubSendT = 0, pubWorldT = 0, botN = 0;
  const byNid = new Map();
  const reg = (k, nid) => { k.nid = nid; byNid.set(nid, k); return k; };
  const r2 = v => Math.round(v * 100) / 100;
  const pubAuth = () => netMode === 'pub' && !!pub && pub.lobby.isAuthority;
  const okNum = (...v) => v.every(n => typeof n === 'number' && isFinite(n) && Math.abs(n) < 500);

  // opts: { create: true } makes a private room with a fresh code; { room: 'ABCD' } joins one.
  async function joinPub(opts = {}) {
    leavePub();
    const token = ++pubToken;
    let room = opts.room ? String(opts.room).trim().toUpperCase() : '';
    if (opts.room !== undefined && !/^[A-Z]{4}$/.test(room)) { pubError = 'Room codes are 4 letters.'; return showMenu(); }
    ui.show({ title: opts.create ? 'Opening a private room…' : room ? `Joining room ${room}…` : 'Joining a public lobby…', html: Relay.CONNECTING, button: 'Cancel', onAction: () => { pubToken++; showMenu(); }, onRender: Relay.ticker });
    try {
      const join = extra => PublicLobby.join(ID, { ...extra, ...hooks });
      const hooks = {
        color: COLORS[prefs.color] || COLORS[0],
        onJoined: d => { if (pub) { addPeer(d.slot, d.name); addFeed(`${d.name} joined`); balanceBots(); } },
        onLeft: d => { if (pub) { removeNid('p' + d.slot); if (d.name) addFeed(`${d.name} left`); balanceBots(); } },
        onAuthority: slot => { if (pub && slot === pub.lobby.slot) takeOver(); },
        onState: (slot, st) => { const k = byNid.get('p' + slot); if (k && st) applyNet(k, st); },
        onWorld: w => { if (pub && !pub.lobby.isAuthority) applyWorld(w); },
        onEvent: (from, type, d) => { if (pub) pubEvent(from, type, d); },
        onClosed: () => { if (pub) { pubError = 'Lost the connection to the game server.'; showMenu(); } },
      };
      let lobby = null;
      if (opts.create) {
        const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
        for (let i = 0; i < 6 && !lobby; i++) {
          const c = Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join('');
          try { lobby = await join({ room: c, create: true }); } catch (e) { if (e.message !== 'taken') throw e; }
        }
        if (!lobby) throw new Error("Couldn't open a room. Try again.");
      } else if (opts.link) {
        // A challenge link: whoever gets there first opens the room.
        for (let i = 0; i < 3 && !lobby; i++) {
          try { lobby = await join({ room }); }
          catch (e) { if (e.message !== 'No room with that code.') throw e; try { lobby = await join({ room, create: true }); } catch (e2) { if (e2.message !== 'taken') throw e2; } }
        }
        if (!lobby) throw new Error("Couldn't open that room.");
      } else lobby = await join(room ? { room } : {});
      if (token !== pubToken) return lobby.leave();
      startPub(lobby);
    } catch (e) {
      if (token !== pubToken) return;
      pubError = esc(e.message || "Couldn't join a lobby.");
      showMenu();
    }
  }
  function leavePub() {
    if (pub) { const l = pub.lobby; pub = null; try { l.leave(); } catch {} }
  }
  function startPub(lobby) {
    netMode = 'pub';
    arena = ARENAS[0];
    buildArena();
    clearMatch();
    pub = { lobby };
    me = reg(makeKart('You', COLORS[prefs.color] || COLORS[0], false), 'p' + lobby.slot);
    karts.push(me);
    for (const [slot, name] of lobby.names) if (slot !== lobby.slot) addPeer(slot, name);
    balanceBots();
    placeKart(me, bestSpawn());
    me.inv = 2;
    state = 'play';
    hudEl.hidden = false;
    if (lobby.code) { banner(`ROOM ${lobby.code}`, 'Share the code · friends drop in any time', 4000); addFeed(`Room code: ${lobby.code}`); }
    else banner('PUBLIC LOBBY', 'Endless battle · knockouts count', 2200);
    Arcade.countPlay();
    ui.hide();
  }
  function addPeer(slot, name) {
    removeNid('p' + slot);
    const k = reg(makeKart(String(name || 'Player').slice(0, 20), COLORS[(slot + 1) % COLORS.length], false), 'p' + slot);
    k.local = false; k.remote = true; k.out = true; k.net = null;
    karts.push(k);
  }
  function removeNid(nid) {
    const k = byNid.get(nid);
    if (!k) return;
    disposeKart(k);
    karts = karts.filter(x => x !== k);
    byNid.delete(nid);
  }
  function balanceBots() {
    if (!pubAuth()) return;
    const players = karts.filter(k => !k.isBot).length, want = clamp(PUB_KARTS - players, 0, 5);
    let bots = karts.filter(k => k.isBot);
    while (bots.length < want) {
      const used = new Set(karts.map(k => k.name));
      const name = NAMES.find(n => !used.has(n)) || 'Bot';
      const k = reg(makeKart(name, COLORS[(botN + 4) % COLORS.length], true), 'b' + botN++);
      k.diff = DIFFS[1];
      karts.push(k);
      placeKart(k, bestSpawn());
      bots = karts.filter(x => x.isBot);
    }
    while (bots.length > want) { removeNid(bots[bots.length - 1].nid); bots = karts.filter(x => x.isBot); }
  }
  function takeOver() {
    for (const k of karts) if (k.isBot && k.remote) { k.remote = false; k.local = true; k.net = null; k.diff = DIFFS[1]; if (k.out) k.outT = 2; }
    botN = Math.max(botN, ...karts.filter(k => k.isBot).map(k => +k.nid.slice(1) + 1), 0);
    balanceBots();
  }
  const packKart = k => [r2(k.x), r2(k.y), r2(k.z), r2(k.yaw), r2(k.vx), r2(k.vz), r2(k.vy), k.shields, k.out ? 1 : 0, k.deaths, k.kos, r2(k.mega), r2(k.spin), k.drift ? k.drift.dir * (1 + k.drift.lv) : 0, r2(k.boost), r2(k.inv), r2(k.steer)];
  function applyNet(k, s) {
    const a = Array.isArray(s) ? s : s.k;
    if (!Array.isArray(a) || !okNum(a[0], a[1], a[2], a[3])) return;
    const [x, y, z, yaw, vx, vz, vy, sh, out, deaths, kos, mega, spin, dr, boost, inv, steer] = a;
    k.net = { x, y, z, yaw, vx, vz, vy, at: performance.now() };
    if (!k.m || (k.out && !out) || Math.hypot(x - k.x, z - k.z) > 8) { k.x = x; k.y = y; k.z = z; k.yaw = yaw; }
    k.out = !!out; k.shields = clamp(sh | 0, 0, SHIELDS); k.deaths = deaths | 0; k.kos = Math.max(k.kos, kos | 0);
    k.mega = +mega || 0; k.spin = +spin || 0; k.boost = +boost || 0; k.inv = +inv || 0; k.steer = clamp(+steer || 0, -1, 1);
    k.drift = dr ? { dir: Math.sign(dr), lv: Math.abs(dr) - 1, t: 0 } : null;
    if (!Array.isArray(s) && typeof s.c === 'string' && /^#[0-9a-f]{6}$/i.test(s.c) && k.color !== s.c) { k.color = s.c; disposeKart(k); }
  }
  function syncRemote(k, dt) {
    const s = k.net;
    if (!s) return;
    const lag = Math.min(0.15, (performance.now() - s.at) / 1000);
    const tx = s.x + s.vx * lag, tz = s.z + s.vz * lag;
    k.x = lerp(k.x, tx, 1 - Math.exp(-14 * dt)); k.z = lerp(k.z, tz, 1 - Math.exp(-14 * dt));
    k.y = lerp(k.y, Math.max(H(k.x, k.z), s.y + s.vy * lag), 1 - Math.exp(-14 * dt));
    k.yaw += angDiff(s.yaw, k.yaw) * (1 - Math.exp(-14 * dt));
    k.vx = s.vx; k.vz = s.vz; k.vy = s.vy;
    k.ground = k.y - H(k.x, k.z) < 0.15;
    if (k.out) k.outT += dt;
  }
  function sendWorld() {
    pub.lobby.world({ b: karts.filter(k => k.isBot).map(k => [k.nid, k.name, k.color, ...packKart(k)]), x: boxes.map(b => (b.up ? 1 : 0)).join('') });
  }
  function applyWorld(w) {
    if (!w || !Array.isArray(w.b)) return;
    const seen = new Set();
    for (const row of w.b.slice(0, 8)) {
      const [nid, name, color, ...a] = row;
      if (typeof nid !== 'string' || nid[0] !== 'b') continue;
      seen.add(nid);
      let k = byNid.get(nid);
      if (!k) {
        k = reg(makeKart(String(name || 'Bot').slice(0, 20), /^#[0-9a-f]{6}$/i.test(color) ? color : '#ffffff', true), nid);
        k.local = false; k.remote = true;
        karts.push(k);
      }
      applyNet(k, a);
    }
    for (const k of [...karts]) if (k.isBot && k.remote && !seen.has(k.nid)) removeNid(k.nid);
    if (typeof w.x === 'string') boxes.forEach((b, i) => { if (w.x[i] === '1' && !b.up && b.t > 1.5) { b.t = 0.01; } });
  }
  function pubEvent(from, type, d) {
    if (!d || typeof d !== 'object') return;
    if (type === 'fire') {
      if (!okNum(d.x, d.y, d.z, d.vx, d.vz, d.vy) || !ITEMS[d.k] || typeof d.id !== 'string' || projectiles.some(p => p.id === d.id) || projectiles.length > 60) return;
      if (!byNid.has(d.o)) return;
      spawnProj({ id: d.id.slice(0, 40), kind: d.k, owner: d.o, x: d.x, y: d.y, z: d.z, vx: d.vx, vz: d.vz, vy: d.vy, air: !!d.a, landed: !!d.l, age: 0, bounces: 0, target: null });
      if (dist(d, me) < 30) d.k === 'goo' ? sfx.goo() : sfx.fire();
    } else if (type === 'hit') {
      const v = byNid.get(d.v);
      if (!v || v.local) { if (d.p) removeProj(String(d.p)); return; }
      applyHit(v, byNid.get(d.a) || null, d.s | 0, d.p ? String(d.p) : null, d.h);
      if (v.out && v.remote) v.outT = 0;
    } else if (type === 'box') {
      const b = boxes[d.i | 0];
      if (b) takeBox(b, null, true);
    }
  }
  function pubTick(dt) {
    pubSendT -= dt; pubWorldT -= dt;
    if (pubSendT <= 0) { pubSendT = 1 / 12; pub.lobby.state({ k: packKart(me), c: me.color }); }
    if (pubAuth() && pubWorldT <= 0) { pubWorldT = 1 / 8; sendWorld(); }
    // Respawn local karts a few seconds after a knockout.
    for (const k of karts) if (k.local && k.out && k.outT > 3) respawnNow(k);
  }

  // ---------- Main loop ----------
  let last = performance.now(), acc = 0, clockT = 0;
  let perfT = 0, perfN = 0, perfSum = 0;
  function frame(now) {
    let dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    clockT += dt;
    perfT += dt; perfN++; perfSum += dt;
    if (perfT > 2.5) {
      const avg = perfSum / perfN;
      if (avg > 1 / 45 && pixelCap > 0.7) { pixelCap = Math.max(0.7, pixelCap - 0.15); renderer.setPixelRatio(pixelCap); resize(); }
      perfT = perfN = perfSum = 0;
    }
    const live = state === 'play' || state === 'count' || state === 'spectate';
    if (live) {
      readInput();
      if (state === 'count') {
        const before = Math.ceil(countT);
        countT -= dt;
        if (me.throttle > 0 && !rocketStart) rocketStart = countT > 0.7 ? 'burnt' : 'good';
        if (Math.ceil(countT) !== before && countT > 0) { const n = Math.ceil(countT); if (n <= 3) { banner(String(n), '', 700); sfx.count(false); } }
        if (countT <= 0) {
          state = 'play';
          banner('GO!', 'Hold Shift while turning to drift', 900);
          sfx.count(true);
          if (rocketStart === 'good' && me.throttle > 0) { me.boost = 1; sfx.boost(); addFeed('Rocket start!'); }
        }
      }
      if (state === 'play' && netMode !== 'pub') { matchT -= dt; if (matchT <= 0) endMatch(true); }
      if (state === 'spectate' && netMode !== 'pub') { endT -= dt; if (endT <= 0) endMatch(false); }
      acc += dt;
      const STEP = 1 / 120;
      let n = 0;
      while (acc >= STEP && n < 14) {
        for (const k of karts) {
          if (!k.local) continue;
          if (k.isBot) stepBot(k, STEP);
          if (k.out) { k.outT += STEP; continue; }
          stepKart(k, STEP);
        }
        collideKarts();
        acc -= STEP; n++;
      }
      if (n === 14) acc = 0;
      for (const k of karts) if (!k.local) syncRemote(k, dt);
      for (const p of [...projectiles]) stepProj(p, dt);
      // Item boxes: pick up, roll, respawn.
      for (const b of boxes) {
        if (!b.up) { b.t -= dt; if (b.t <= 0) { b.up = true; b.grp.visible = true; b.grp.scale.setScalar(0.01); } continue; }
        for (const k of karts) {
          if (k.out || !k.local) continue;
          if ((k.x - b.x) ** 2 + (k.z - b.z) ** 2 < (radius(k) + 0.9) ** 2 && Math.abs(k.y + 0.8 - b.grp.position.y) < 2.5) { takeBox(b, k); break; }
        }
      }
      for (const k of karts) {
        if (k.rollT > 0) {
          const before = Math.floor(k.rollT * 12);
          k.rollT -= dt;
          if (k === me && Math.floor(k.rollT * 12) !== before) sfx.tick();
          if (k.rollT <= 0) { k.rollT = 0; if (!k.out) { k.item = rollItem(k); k.holdT = 0; if (k === me) sfx.got(); } }
        }
      }
      if (netMode === 'pub' && pub) pubTick(dt);
      music(dt);
      updateHud(dt);
      mapT -= dt;
      if (mapT <= 0) { mapT = 1 / 15; drawMap(); }
    }
    // Visuals.
    for (const k of karts) drawKart(k, dt, clockT);
    for (const b of boxes) {
      if (!b.up) continue;
      b.spin += dt * 1.6;
      b.m.rotation.set(0.25, b.spin, 0.25);
      const s = Math.min(1, b.grp.scale.x + dt * 3);
      b.grp.scale.setScalar(s);
      b.grp.position.y = H(b.x, b.z) + 1.3 + Math.sin(clockT * 2.5 + b.i) * 0.2;
    }
    for (const c of crowd) c.g.position.y = Math.max(0, Math.sin(clockT * 7 + c.ph)) * 0.25;
    if (waterMesh) { waterTex.offset.x = clockT * 0.01; waterTex.offset.y = clockT * 0.006; }
    if (state !== 'paused') { sparks.update(dt); puffs.update(dt); }
    updateCamera(dt);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  $('best').textContent = Arcade.getBest(ID).toLocaleString();
  arena = ARENAS[prefs.arena] || ARENAS[0];
  buildArena();
  showMenu();
  // A ?party=CODE invite link drops straight into that room.
  { const q = new URLSearchParams(location.search), c = q.get('party'); if (c && typeof PublicLobby !== 'undefined' && PublicLobby.enabled) { history.replaceState(null, '', location.pathname); joinPub({ room: c, link: true }); } }
  requestAnimationFrame(frame);

  // For automated checks (tools/smoke3d).
  window.__kk = { get state() { return state; }, get karts() { return karts; }, get me() { return me; }, get projectiles() { return projectiles; }, get boxes() { return boxes; }, startSolo, endMatch, useItem, joinPub, H, ARENAS, setArena: i => { prefs.arena = i; arena = ARENAS[i]; } };
})();
