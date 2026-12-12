/* Ramp Riot: a 3D stunt park. Drive a buggy, a monster truck or a rocket kart off a mega ramp,
   quarter pipes, a bowl, a funbox and a line of kickers. In the air, W/S flip, A/D spin and Q/E
   barrel roll; land wheels-down to bank the tricks. Clean landings in a row build a combo
   multiplier (up to x8); a crash loses that jump and the combo. Rings and crate stacks add points.
   Jam Session: 3 minutes for the best score (goes on the leaderboard). Free Ride: no clock, for the
   ten challenges, which stay done between visits.

   The park is one heightfield (every ramp is part of the same smooth function). On the ground the
   car follows the surface; when the surface curves away faster than the car it leaves the ground
   and becomes a free body with a quaternion and air-control spin rates. On landing, the car's up
   vector against the ground normal decides clean landing or crash.

   Jam rooms (party.js): up to 8 players ride the same park at once for a 3-minute jam. Each
   machine runs its own car and streams it; the others appear as live cars with name tags and
   a live scoreboard. Rings and crates are each player's own. Highest score wins. */
(() => {
  const ID = 'ramp-riot';
  const $ = id => document.getElementById(id);
  const PI = Math.PI, TAU = PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  const rnd = (a, b) => a + Math.random() * (b - a);

  const G = 30, SESSION = 180, LIMIT = 93, COMBO_GAP = 3, MAX_MULT = 8;
  const CARS = [
    { id: 'buggy', name: 'Dune Buggy', desc: 'All-rounder', maxV: 31, acc: 22, turn: 2.2, grip: 8, rot: [5.2, 5.8, 5.2], bounce: 0.12, color: '#ff8a3c', wheel: 0.55 },
    { id: 'monster', name: 'Monster Truck', desc: 'Big bounce, slow spins', maxV: 28, acc: 20, turn: 1.9, grip: 9, rot: [4.4, 4.8, 4.4], bounce: 0.32, color: '#4fc3ff', wheel: 0.85 },
    { id: 'rocket', name: 'Rocket Kart', desc: 'Fast, twitchy', maxV: 35, acc: 25, turn: 2.45, grip: 6, rot: [6.1, 6.8, 6.1], bounce: 0.04, color: '#ff4f6d', wheel: 0.42 },
  ];
  const CALLS = [['NICE!', 'SWEET!', 'COOL!', 'GREAT!'], ['RADICAL!', 'BIG AIR!', 'AWESOME!', 'SUPER!'], ['EPIC COMBO!', 'MIND-BLOWING!', 'JAW-DROPPING!', 'SHOWSTOPPER!'], ['OFF THE CHARTS!', 'NEXT LEVEL!', 'LEGENDARY!', 'UNREAL!']];
  const CHALLENGES = [
    { id: 'megaflip', text: 'Backflip off the mega ramp' },
    { id: 'double', text: 'Land a double flip' },
    { id: 'spin720', text: 'Land a 720 spin' },
    { id: 'roll', text: 'Land a barrel roll' },
    { id: 'air3', text: 'Stay in the air for 3 seconds' },
    { id: 'high', text: 'Fly 15 m above the ground' },
    { id: 'rings', text: 'Collect all 12 rings in one run' },
    { id: 'crates', text: 'Smash 40 crates in one run' },
    { id: 'combo6', text: 'Build a x6 combo' },
    { id: 'score20', text: 'Score 20,000 in a jam session' },
  ];

  // ---------- Save ----------
  const SAVE = 'rampriot:save';
  let save = { car: 0, done: {}, cam: 0, ...Arcade.load(SAVE, {}) };
  const persist = () => Arcade.save(SAVE, save);

  // ---------- The park (heightfield) ----------
  // Kickers: local u runs along the jump, v across. Up ramp (concave) to a lip, a gap, then a
  // landing that starts with a short steep face and rolls down.
  function kicker(x0, z0, a, { w = 4, up = 7, H = 3, gap = 12, face = 1.5, land = 10, H2 = 2.6 }) {
    const c = Math.cos(a), s = Math.sin(a), len = up + gap + face + land;
    const cx = x0 + s * len / 2, cz = z0 + c * len / 2, R = len / 2 + w + 2;
    return {
      box: [cx - R, cz - R, cx + R, cz + R], kind: 'kicker',
      local: (x, z) => { const dx = x - x0, dz = z - z0; return [dx * s + dz * c, dx * c - dz * s]; },
      h(x, z) {
        const [u, v] = this.local(x, z);
        const side = smooth(w + 1.8, w, Math.abs(v));
        if (side <= 0 || u < 0 || u > len) return 0;
        let h = 0;
        if (u < up) h = H * (u / up) ** 2;
        else if (u < up + gap) h = 0;
        else if (u < up + gap + face) h = H2 * smooth(0, 1, (u - up - gap) / face);
        else h = H2 * (1 - smooth(0, 1, (u - up - gap - face) / land));
        return h * side;
      },
      col(x, z, h) { if (h < 0.08) return null; const [u] = this.local(x, z); return Math.floor(u / 2.5) % 2 ? '#ff8a3c' : '#fff1de'; },
    };
  }
  const FEATURES = [
    // The mega ramp: a deck at 24 m, a long in-run, a kicker, a canyon gap and a long landing.
    { box: [-11, -58, 11, 90], kind: 'mega',
      h(x, z) {
        const side = smooth(9, 7, Math.abs(x));
        if (side <= 0) return 0;
        let h = 0;
        if (z >= 70) h = 24;
        else if (z >= 30) h = 24 * ((z - 30) / 40) ** 2;
        else if (z >= 10) h = 0;
        else if (z >= 2) h = 4.6 * ((10 - z) / 8) ** 2;
        else if (z >= -15) h = 0;
        else if (z >= -17) h = 8.5 * smooth(-15, -17, z);
        else h = 8.5 * (1 - smooth(-17, -56, z));
        return h * side;
      },
      col(x, z, h) {
        if (Math.abs(x) > 8.6) return null;
        if (z >= 70) return Math.abs(x) > 7 ? '#ffd23d' : '#5a5f6e';
        if (h < 0.06) return null;
        return Math.floor(z / 2.5) % 2 ? '#3a7bd5' : '#e8f1ff';
      } },
    // Access road up the west side to the deck, and the deck itself.
    { box: [-27, -14, 11, 90], kind: 'road',
      h(x, z) {
        const road = smooth(6, 4, Math.abs(x + 19)) * (z < 70 ? 24 * clamp((z + 10) / 80, 0, 1) : 24);
        const deck = z > 68 ? smooth(-25, -23, x) * smooth(11, 9, x) * smooth(68, 70, z) * smooth(88, 86, z) * 24 : 0;
        return Math.max(road, deck);
      },
      col(x, z, h) { if (h < 0.06) return null; if (z < 70 && Math.abs(x + 19) < 4.2) return Math.abs(x + 19) < 0.18 && Math.floor(z / 3) % 2 ? '#ffd23d' : '#4a4d57'; return h > 23.5 ? '#5a5f6e' : '#8a8f9c'; } },
    // Quarter pipes along the east fence.
    { box: [74, -66, 96, 66], kind: 'qp',
      h(x, z) { const t = clamp((x - 76) / 17, 0, 1); return 10.5 * t ** 3 * smooth(64, 58, Math.abs(z)); },
      col(x, z, h) { if (h < 0.06) return null; if (x > 92.2) return '#e8413c'; return Math.floor(z / 4) % 2 ? '#c4c8d2' : '#b4b9c4'; } },
    // The bowl (a dip, so it takes the minimum).
    { box: [42, -63, 78, -27], kind: 'bowl', neg: true,
      h(x, z) { const r = Math.hypot(x - 60, z + 45); return r < 16 ? -6.5 * (1 - (r / 16) ** 2) : 0; },
      col(x, z, h) { const r = Math.hypot(x - 60, z + 45); if (r > 16.8) return null; if (r > 15.6) return '#f0e6d2'; return Math.floor(r / 2) % 2 ? '#36a3b5' : '#2f93a5'; } },
    // Funbox: a flat-topped pyramid you can launch off from any side.
    { box: [-67, 8, -43, 32], kind: 'funbox',
      h(x, z) { const d = Math.max(Math.abs(x + 55), Math.abs(z - 20)); return 3.2 * smooth(10.5, 6, d); },
      col(x, z, h) { if (h < 0.06) return null; return h > 3.15 ? '#d8a868' : '#c8935a'; } },
    // Rollers.
    { box: [-92, -52, -38, -18], kind: 'rollers',
      h(x, z) { const edge = smooth(-92, -88, x) * smooth(-38, -42, x) * smooth(-52, -48, z) * smooth(-18, -22, z); return 1.15 * (0.5 - 0.5 * Math.cos((x + 92) * TAU / 7)) * edge; },
      col(x, z, h) { return h > 0.05 ? (h > 0.8 ? '#c99a6a' : '#b0835a') : null; } },
    // Tabletops in the open lot.
    ...[[18, 22, 0.3], [42, 6, 1.9], [34, 48, -0.6]].map(([x, z, a]) => ({ box: [x - 13, z - 13, x + 13, z + 13], kind: 'table',
      h(px, pz) { const c = Math.cos(a), s = Math.sin(a), dx = px - x, dz = pz - z, u = dx * s + dz * c, v = dx * c - dz * s; return 2.4 * smooth(10, 4, Math.abs(u)) * smooth(5.5, 3.6, Math.abs(v)); },
      col(px, pz, h) { if (h < 0.06) return null; return h > 2.35 ? '#ffd23d' : '#7ed957'; } })),
    // A line of kickers along the south side.
    ...[-84, -48, -12, 24].map(x => kicker(x, -78, PI / 2, {})),
  ];
  function H(x, z) {
    let h = 0, dip = 0;
    for (const f of FEATURES) {
      const b = f.box;
      if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
      const v = f.h(x, z);
      if (f.neg) dip = Math.min(dip, v); else if (v > h) h = v;
    }
    return h + dip;
  }
  function normalAt(x, z, out) {
    // At a crease (a kicker lip, the foot of a face) the two sides disagree; take the gentler side,
    // which is the surface the car is actually on, rather than averaging in the drop.
    const e = 0.3, h0 = H(x, z);
    const slope = (a, b) => (Math.abs(a - b) > 0.6 ? (Math.abs(a) < Math.abs(b) ? a : b) : (a + b) / 2);
    const gx = slope((H(x + e, z) - h0) / e, (h0 - H(x - e, z)) / e), gz = slope((H(x, z + e) - h0) / e, (h0 - H(x, z - e)) / e);
    return out.set(-gx, 1, -gz).normalize();
  }
  function colorAt(x, z, h) {
    if (Math.abs(x) > 95 || Math.abs(z) > 95) return '#6fbf5a';
    for (const f of FEATURES) {
      const b = f.box;
      if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
      const c = f.col(x, z, h);
      if (c) return c;
    }
    if (Math.abs(x) > 93.5 || Math.abs(z) > 93.5) return '#e8413c';
    return (Math.abs(x % 12) < 0.25 || Math.abs(z % 12) < 0.25) ? '#9aa0ae' : ((Math.floor(x / 6) + Math.floor(z / 6)) & 1 ? '#7b8090' : '#767b8a');
  }

  // Rings to fly through, and crate stacks.
  const RINGS = [[0, 13, -11, 0], [0, 16.5, -15, 0], [-55, 8, 20, PI / 2], [-72, 6, -78, PI / 2], [-36, 6, -78, PI / 2], [0, 6, -78, PI / 2], [36, 6, -78, PI / 2],
    [91, 17, 0, PI / 2], [91, 15, -38, PI / 2], [60, 4, -45, 0], [-19, 17, 40, 0], [18, 6.5, 22, 0.3]];
  const STACKS = [[30, -10], [-25, -30], [70, 30], [-70, 60], [-45, 76], [-60, -5], [55, -12], [-30, 55]];

  // ---------- Renderer ----------
  const view = $('view');
  let renderer = null;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); } catch {}
  if (!renderer) {
    Arcade.overlay($('overlay')).show({ title: 'Ramp Riot', html: '<p>This game needs WebGL, which this browser has turned off.</p>', button: 'Back to the arcade', onAction: () => { location.href = '../../index.html'; } });
    return;
  }
  let pixelCap = Math.min(devicePixelRatio || 1, 1.25);
  renderer.setPixelRatio(pixelCap);
  view.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xcfe8ff, 120, 330);
  const camera = new THREE.PerspectiveCamera(66, 1, 0.1, 700);
  function resize() {
    const w = Math.max(200, view.clientWidth), h = Math.max(200, view.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(view);
  resize();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x7a8a6a, 1.9));
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.2);
  sun.position.set(-40, 80, 30);
  scene.add(sun);

  const C = new THREE.Color(), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), N = new THREE.Vector3(), Qa = new THREE.Quaternion(), M4 = new THREE.Matrix4();
  const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1), RIGHT = new THREE.Vector3(1, 0, 0);
  function canvasTex(w, h, draw, repeat = false) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  const glowTex = canvasTex(64, 64, (g, s) => { const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.5)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, s, s); });
  const shadowTex = canvasTex(64, 64, (g, s) => { const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); r.addColorStop(0, 'rgba(0,0,0,.5)'); r.addColorStop(0.6, 'rgba(0,0,0,.28)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, s, s); });
  const noiseTex = canvasTex(128, 128, (g, s) => { g.fillStyle = '#fff'; g.fillRect(0, 0, s, s); for (let i = 0; i < 1200; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.06})`; g.fillRect(Math.random() * s, Math.random() * s, 2, 2); } }, true);
  noiseTex.repeat.set(60, 60);
  const lambert = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });

  function buildPark() {
    // Sky.
    const skyGeo = new THREE.SphereGeometry(600, 24, 12), sp = skyGeo.attributes.position, sc = new Float32Array(sp.count * 3);
    const top = new THREE.Color('#2f78d8'), low = new THREE.Color('#d8efff');
    for (let i = 0; i < sp.count; i++) { C.copy(low).lerp(top, clamp(sp.getY(i) / 600 * 1.8, 0, 1)); sc[i * 3] = C.r; sc[i * 3 + 1] = C.g; sc[i * 3 + 2] = C.b; }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(sc, 3));
    scene.add(new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));
    const sunS = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xfff6d0, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    sunS.position.set(-260, 300, 160); sunS.scale.setScalar(160); scene.add(sunS);
    // Clouds.
    const cloudGeo = new THREE.IcosahedronGeometry(1, 1);
    const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, emissive: 0x9aaabb });
    const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, 60);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 60; i++) {
      const c = Math.floor(i / 5), a = c * 0.53 + 0.4, r = 220 + (c % 3) * 60, k = i % 5;
      m.compose(new THREE.Vector3(Math.cos(a) * r + (k - 2) * 9, 70 + (c % 4) * 14 + (k % 2) * 4, Math.sin(a) * r + (k % 3) * 5), new THREE.Quaternion(), new THREE.Vector3(10 + (k % 3) * 4, 6 + (k % 2) * 3, 9));
      clouds.setMatrixAt(i, m);
    }
    scene.add(clouds);
    // Ground: one displaced grid (1 m) with baked vertex colours.
    const ext = 140, segs = 280;
    const geo = new THREE.PlaneGeometry(ext * 2, ext * 2, segs, segs);
    geo.rotateX(-PI / 2);
    const gp = geo.attributes.position, gc = new Float32Array(gp.count * 3);
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i), z = gp.getZ(i), h = Math.abs(x) < 96 && Math.abs(z) < 96 ? H(x, z) : 0;
      gp.setY(i, h);
      C.set(colorAt(x, z, h));
      gc[i * 3] = C.r; gc[i * 3 + 1] = C.g; gc[i * 3 + 2] = C.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(gc, 3));
    geo.computeVertexNormals();
    scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, map: noiseTex })));
    // Fence.
    const postGeo = new THREE.BoxGeometry(0.25, 1.6, 0.25), postMat = lambert('#ffffff');
    const posts = new THREE.InstancedMesh(postGeo, postMat, 4 * 48);
    let n = 0;
    for (let k = 0; k < 48; k++) {
      const t = -94 + k * 4;
      for (const [x, z] of [[t, -94.5], [t, 94.5], [-94.5, t], [94.5, t]]) { m.makeTranslation(x, H(clamp(x, -93, 93), clamp(z, -93, 93)) + 0.8 + (x > 93 ? 10.5 : 0), z); posts.setMatrixAt(n++, m); }
    }
    scene.add(posts);
    for (const [x, z, w, d] of [[0, -94.5, 189, 0.12], [0, 94.5, 189, 0.12], [-94.5, 0, 0.12, 189]]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.15, d), lambert('#e8413c')); rail.position.set(x, 1.4, z); scene.add(rail);
    }
    // Bleachers and crowd on the west and north, trees all round.
    for (const [x0, z0, rot] of [[-112, -30, PI / 2], [-112, 40, PI / 2], [-40, 112, PI], [40, 112, PI]]) {
      const g = new THREE.Group();
      for (let r = 0; r < 5; r++) { const step = new THREE.Mesh(new THREE.BoxGeometry(40, 1, 2.2), lambert(r % 2 ? '#5a6278' : '#4a5168')); step.position.set(0, 0.5 + r, -r * 2.2); g.add(step); }
      const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.8, 1.2, 0.6), new THREE.MeshLambertMaterial(), 80);
      const cols = ['#ff4f6d', '#4fc3ff', '#ffc53d', '#7ed957', '#b07cff', '#ff8a3c', '#f4f4f4'];
      for (let i = 0; i < 80; i++) { const r = i % 5, k = Math.floor(i / 5); m.makeTranslation(-18 + k * 2.4 + (r % 2) * 0.8, 1.6 + r, -r * 2.2); crowd.setMatrixAt(i, m); crowd.setColorAt(i, C.set(cols[(i * 7) % cols.length])); }
      g.add(crowd); g.userData.crowd = crowd;
      g.position.set(x0, 0, z0); g.rotation.y = rot;
      scene.add(g); crowds.push(g);
    }
    const trunk = new THREE.CylinderGeometry(0.4, 0.6, 4, 6), leaves = new THREE.ConeGeometry(3, 7, 7);
    const trunks = new THREE.InstancedMesh(trunk, lambert('#8a5a34'), 70), tops = new THREE.InstancedMesh(leaves, lambert('#3f9a55'), 70);
    for (let i = 0; i < 70; i++) {
      const a = i / 70 * TAU, r = 118 + (i % 4) * 9, x = Math.cos(a) * r, z = Math.sin(a) * r, s = 0.8 + (i % 3) * 0.25;
      m.compose(new THREE.Vector3(x, 2 * s, z), new THREE.Quaternion(), new THREE.Vector3(s, s, s)); trunks.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(x, 7 * s, z), new THREE.Quaternion(), new THREE.Vector3(s, s, s)); tops.setMatrixAt(i, m);
    }
    scene.add(trunks, tops);
    // Billboard on the deck.
    const sign = canvasTex(512, 128, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#ff8a3c'); gr.addColorStop(1, '#ff4f6d'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.font = '900 84px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(0,0,0,.25)'; g.fillText('RAMP RIOT', w / 2 + 4, h / 2 + 6); g.fillStyle = '#fff'; g.fillText('RAMP RIOT', w / 2, h / 2 + 2); });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(20, 5), new THREE.MeshBasicMaterial({ map: sign, side: THREE.DoubleSide }));
    board.position.set(-7, 33, 88); board.rotation.y = PI; scene.add(board);
    for (const x of [-15, 1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8, 0.5), lambert('#3a3f4a')); leg.position.set(x, 28, 88.2); scene.add(leg); }
    // Rails along the in-run, the road and the deck.
    const railMat = lambert('#ffd23d'), postM = lambert('#3a3f4a');
    const railLine = (pts) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(len / 2));
        for (let k = 0; k < n; k++) {
          const ax = lerp(x0, x1, k / n), az = lerp(z0, z1, k / n), bx = lerp(x0, x1, (k + 1) / n), bz = lerp(z0, z1, (k + 1) / n);
          const ha = H(ax - Math.sign(ax - (ax < -12 ? -19 : 0)) * 0.6, az) + 0.9, hb = H(bx - Math.sign(bx - (bx < -12 ? -19 : 0)) * 0.6, bz) + 0.9;
          if (ha < 3.3 && hb < 3.3) continue;
          const seg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1), railMat);
          seg.position.set((ax + bx) / 2, (ha + hb) / 2, (az + bz) / 2);
          seg.scale.z = Math.hypot(bx - ax, hb - ha, bz - az);
          seg.lookAt(bx, hb, bz);
          scene.add(seg);
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.12), postM); post.position.set(ax, ha - 0.45, az); scene.add(post);
        }
      }
    };
    railLine([[7.6, 12], [7.6, 68.7], [8.7, 68.7], [8.7, 86.7], [-22.7, 86.7], [-22.7, 68.7]]);
    railLine([[-7.6, 12], [-7.6, 68.7], [-14.6, 68.7]]);
    railLine([[-14.6, 68.7], [-14.6, 4]]);
    railLine([[-22.7, 68.7], [-23.4, 68.7], [-23.4, 4]]);
    // Flags along the mega ramp.
    for (let z = 34; z <= 68; z += 8) for (const x of [-9.5, 9.5]) {
      const h = H(x * 0.8, z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3, 5), lambert('#ddd')); pole.position.set(x, h + 1.5, z); scene.add(pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.7), new THREE.MeshLambertMaterial({ color: z % 16 ? '#ffd23d' : '#ff4f6d', side: THREE.DoubleSide })); flag.position.set(x + (x > 0 ? 0.6 : -0.6), h + 2.6, z); scene.add(flag); flags.push(flag);
    }
  }
  const crowds = [], flags = [];
  buildPark();

  // Rings.
  const ringGeo = new THREE.TorusGeometry(2.6, 0.32, 8, 28);
  const rings = RINGS.map(([x, y, z, a], i) => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshLambertMaterial({ color: 0xffd23d, emissive: 0x996600 }));
    m.position.set(x, y, z); m.rotation.y = a;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffe08a, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(8); m.add(glow);
    scene.add(m);
    return { i, x, y, z, a, m, got: false };
  });
  // Crates (instanced).
  const crateTex = canvasTex(64, 64, (g, s) => { g.fillStyle = '#c89a66'; g.fillRect(0, 0, s, s); g.strokeStyle = '#8a5a34'; g.lineWidth = 8; g.strokeRect(4, 4, s - 8, s - 8); g.beginPath(); g.moveTo(6, 6); g.lineTo(s - 6, s - 6); g.stroke(); });
  const crateMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), new THREE.MeshLambertMaterial({ map: crateTex }), STACKS.length * 6);
  scene.add(crateMesh);
  let crates = [];
  function resetCrates() {
    crates = [];
    STACKS.forEach(([x, z], si) => {
      const g = H(x, z);
      for (const [dx, lvl] of [[-1.5, 0], [0, 0], [1.5, 0], [-0.75, 1], [0.75, 1], [0, 2]]) crates.push({ x: x + dx, y: g + 0.7 + lvl * 1.4, z, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, awake: false, hit: false, stack: si, t: 0 });
    });
    syncCrates();
  }
  const cq = new THREE.Quaternion(), ce = new THREE.Euler();
  function syncCrates() {
    crates.forEach((c, i) => { M4.compose(V1.set(c.x, c.y, c.z), cq.setFromEuler(ce.set(c.rx, c.ry, c.rz)), V2.set(1, 1, 1)); crateMesh.setMatrixAt(i, M4); });
    crateMesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- Particles ----------
  const PMAX = 900;
  const pGeo = new THREE.BufferGeometry(), pPos = new Float32Array(PMAX * 3).fill(-9999), pCol = new Float32Array(PMAX * 3);
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  pGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const points = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.6, map: glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  points.frustumCulled = false; scene.add(points);
  const parts = Array.from({ length: PMAX }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, r: 1, gg: 1, b: 1 }));
  let pNext = 0;
  function spawnP(x, y, z, vx, vy, vz, life, hex, g = 10) { const p = parts[pNext]; pNext = (pNext + 1) % PMAX; Object.assign(p, { x, y, z, vx, vy, vz, life, max: life, g }); C.set(hex); p.r = C.r; p.gg = C.g; p.b = C.b; }
  function burst(x, y, z, hex, n, speed, life = 0.8, g = 10) { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, e = Math.random() * 2 - 1, s = speed * (0.3 + Math.random() * 0.7), hh = Math.sqrt(1 - e * e); spawnP(x, y, z, Math.cos(a) * hh * s, e * s * 0.6 + speed * 0.4, Math.sin(a) * hh * s, life * (0.6 + Math.random() * 0.6), hex, g); } }
  function updateParticles(dt) {
    for (let i = 0; i < PMAX; i++) {
      const p = parts[i];
      if (p.life <= 0) { if (pPos[i * 3 + 1] !== -9999) pPos[i * 3 + 1] = -9999; continue; }
      p.life -= dt; p.vx *= 1 - dt * 1.4; p.vz *= 1 - dt * 1.4; p.vy = p.vy * (1 - dt * 1.4) - p.g * dt;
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
    land: k => { tone({ freq: 120, to: 60, dur: 0.15, type: 'triangle', vol: 0.05 + k * 0.03 }); },
    clean: m => [523, 659, 784, 1046].slice(0, 1 + Math.min(3, m)).forEach((f, i) => tone({ freq: f, dur: 0.12, type: 'triangle', vol: 0.05, delay: i * 0.06 })),
    crash: () => { tone({ freq: 160, to: 40, dur: 0.5, type: 'sawtooth', vol: 0.07 }); tone({ freq: 900, to: 200, dur: 0.3, type: 'square', vol: 0.03 }); },
    ring: () => { tone({ freq: 880, to: 1760, dur: 0.18, type: 'sine', vol: 0.05 }); tone({ freq: 1320, to: 2200, dur: 0.15, type: 'sine', vol: 0.03, delay: 0.08 }); },
    crate: () => tone({ freq: 180 + Math.random() * 80, to: 80, dur: 0.12, type: 'square', vol: 0.04 }),
    flip: () => tone({ freq: 600, to: 900, dur: 0.06, type: 'sine', vol: 0.02 }),
    hop: () => tone({ freq: 300, to: 500, dur: 0.08, type: 'triangle', vol: 0.03 }),
    challenge: () => [784, 988, 1175, 1568].forEach((f, i) => tone({ freq: f, dur: 0.15, type: 'square', vol: 0.04, delay: i * 0.08 })),
    end: () => [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.22, type: 'triangle', vol: 0.06, delay: i * 0.12 })),
  };
  // Engine hum: one oscillator whose pitch follows speed (respects the mute button via Arcade's state).
  let engine = null;
  function engineHum(speed, on) {
    try {
      if (Arcade.load('muted', false) || !on) { if (engine) engine.g.gain.value = 0; return; }
      if (!engine) {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 600; g.gain.value = 0;
        o.connect(f).connect(g).connect(ctx.destination); o.start();
        engine = { ctx, o, g };
      }
      engine.o.frequency.value = 55 + speed * 4.5 + (car.nitroOn ? 30 : 0);
      engine.g.gain.value = 0.018;
    } catch {}
  }
  let musicT = 0, mstep = 0;
  function music(dt) {
    const dur = 60 / 128 / 2;
    musicT += dt;
    while (musicT >= dur) {
      musicT -= dur; mstep = (mstep + 1) % 32;
      const root = 98, prog = [0, 0, 5, 7][Math.floor(mstep / 8)];
      if (mstep % 2 === 0) tone({ freq: root * 2 ** (prog / 12) * (mstep % 4 === 0 ? 1 : 2), dur: dur * 0.9, type: 'square', vol: 0.016 });
      if (mstep % 4 === 2) tone({ freq: 5000, to: 3000, dur: 0.03, type: 'square', vol: 0.006 });
      if (mstep % 8 === 0) tone({ freq: 70, to: 40, dur: 0.15, type: 'sine', vol: 0.06 });
    }
  }

  // ---------- The car ----------
  const car = { x: 0, y: 24, z: 78, v: new THREE.Vector3(), yaw: PI, q: new THREE.Quaternion(), vq: new THREE.Quaternion(), ground: true, w: new THREE.Vector3(), acc: new THREE.Vector3(),
    airT: 0, takeoffY: 0, maxY: 0, crashT: 0, nitro: 60, nitroOn: false, hopCd: 0, squash: 0, steer: 0, throttle: 0, wheelRot: 0, groundT: 0, lastSafe: null };
  let carDef = CARS[save.car] || CARS[0], carModel = null;
  function buildCar() {
    if (carModel) scene.remove(carModel.root, carModel.shadow);
    carModel = makeCarModel(carDef);
  }
  function makeCarModel(d) {
    const root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    const paint = lambert(d.color), dark = lambert('#24242c'), metal = lambert('#c9cdd6'), cage = lambert('#2a2d36');
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = body) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m; };
    const wr = d.wheel, lift = d.id === 'monster' ? 1.0 : d.id === 'rocket' ? 0.1 : 0.35;
    if (d.id === 'rocket') {
      add(new THREE.BoxGeometry(1.6, 0.4, 3.0), paint, 0, wr + 0.1, 0);
      add(new THREE.BoxGeometry(1.1, 0.3, 1.0), paint, 0, wr + 0.2, 1.7, 0.2);
      add(new THREE.CylinderGeometry(0.3, 0.38, 1.0, 10), metal, 0, wr + 0.45, -1.7, PI / 2);
      add(new THREE.BoxGeometry(1.9, 0.1, 0.5), paint, 0, wr + 0.8, -1.5);
      add(new THREE.SphereGeometry(0.36, 12, 8), paint, 0, wr + 0.75, -0.2);
      add(new THREE.BoxGeometry(0.5, 0.15, 0.1), lambert('#1a1d2e'), 0, wr + 0.78, 0.13);
    } else {
      add(new THREE.BoxGeometry(1.9, 0.5, 3.0), paint, 0, wr + lift + 0.1, 0);
      add(new THREE.BoxGeometry(1.7, 0.35, 1.0), paint, 0, wr + lift + 0.2, 1.6, 0.15);
      add(new THREE.BoxGeometry(2.1, 0.25, 0.3), dark, 0, wr + lift - 0.05, 1.95);
      // Roll cage.
      for (const sx of [-0.8, 0.8]) for (const sz of [-0.9, 0.5]) add(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 6), cage, sx, wr + lift + 0.85, sz);
      for (const sz of [-0.9, 0.5]) add(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6), cage, 0, wr + lift + 1.4, sz, 0, 0, PI / 2);
      for (const sx of [-0.8, 0.8]) add(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 6), cage, sx, wr + lift + 1.4, -0.2, PI / 2);
      add(new THREE.SphereGeometry(0.34, 12, 8), lambert('#ffffff'), 0, wr + lift + 0.75, -0.2);
      add(new THREE.BoxGeometry(0.46, 0.14, 0.1), lambert('#1a1d2e'), 0, wr + lift + 0.78, 0.11);
      add(new THREE.CylinderGeometry(0.1, 0.13, 0.6, 6), metal, 0.6, wr + lift + 0.3, -1.65, PI / 2);
      add(new THREE.CylinderGeometry(0.1, 0.13, 0.6, 6), metal, -0.6, wr + lift + 0.3, -1.65, PI / 2);
      if (d.id === 'monster') add(new THREE.BoxGeometry(2.0, 0.5, 1.2), paint, 0, wr + lift + 0.55, -1.0);
    }
    const wheels = [];
    const wGeo = new THREE.CylinderGeometry(wr, wr, wr * 0.75, 14).rotateZ(PI / 2), hGeo = new THREE.CylinderGeometry(wr * 0.45, wr * 0.45, wr * 0.8, 8).rotateZ(PI / 2);
    const tread = new THREE.TorusGeometry(wr * 0.92, wr * 0.12, 4, 14).rotateY(PI / 2);
    const wx = d.id === 'monster' ? 1.35 : 1.15, wz = d.id === 'rocket' ? 1.1 : 1.15;
    for (const [x, z, front] of [[wx, wz, 1], [-wx, wz, 1], [wx, -wz, 0], [-wx, -wz, 0]]) {
      const holder = new THREE.Group(); holder.position.set(x, wr, z); body.add(holder);
      const spin = new THREE.Group(); holder.add(spin);
      spin.add(new THREE.Mesh(wGeo, dark), new THREE.Mesh(hGeo, metal), new THREE.Mesh(tread, lambert('#3a3a44')));
      wheels.push({ holder, spin, front });
    }
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4, 5), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    shadow.rotation.x = -PI / 2; scene.add(shadow);
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff8a3c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    flame.position.set(0, wr + 0.4, -2.1); flame.scale.setScalar(0); body.add(flame);
    scene.add(root);
    return { root, body, wheels, shadow, flame };
  }
  // Basis on the ground: up = surface normal, forward = heading projected onto the surface.
  function groundQuat(x, z, yaw, out) {
    normalAt(x, z, N);
    V1.set(Math.sin(yaw), 0, Math.cos(yaw));
    V1.addScaledVector(N, -V1.dot(N)).normalize();
    V2.crossVectors(N, V1).normalize();
    M4.makeBasis(V2, N, V1);
    return out.setFromRotationMatrix(M4);
  }
  function placeCar(x, z, yaw, y) {
    car.x = x; car.z = z; car.yaw = yaw; car.y = y ?? H(x, z);
    car.v.set(0, 0, 0); car.w.set(0, 0, 0); car.acc.set(0, 0, 0);
    car.ground = car.y <= H(x, z) + 0.05; car.crashT = 0; car.airT = 0;
    groundQuat(x, z, yaw, car.q); car.vq.copy(car.q);
  }

  // ---------- Input ----------
  const keys = {};
  const touch = { l: 0, r: 0, f: 0, b: 0, nitro: 0 };
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && $('overlay').hidden) e.preventDefault();
    if (e.repeat) return;
    keys[e.code] = true;
    if ((e.code === 'Escape' || e.code === 'KeyP') && state === 'play') { pause(); return; }
    if (state !== 'play') return;
    if (e.code === 'Space') hop();
    if (e.code === 'KeyR') resetCar();
    if (e.code === 'KeyT') toTop();
    if (e.code === 'KeyC') { save.cam = (save.cam + 1) % 2; persist(); }
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  for (const [id, k] of [['t-left', 'l'], ['t-right', 'r'], ['t-fwd', 'f'], ['t-back', 'b'], ['t-nitro', 'nitro']]) {
    const b = $(id);
    b.addEventListener('pointerdown', e => { e.preventDefault(); touch[k] = 1; touchUsed = true; });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => { touch[k] = 0; });
  }
  $('t-top').addEventListener('pointerdown', e => { e.preventDefault(); if (state === 'play') toTop(); });
  $('t-hop').addEventListener('pointerdown', e => { e.preventDefault(); touchUsed = true; if (state === 'play') hop(); });
  let touchUsed = false;
  function readInput() {
    const L = keys.KeyA || keys.ArrowLeft || touch.l, R = keys.KeyD || keys.ArrowRight || touch.r;
    const F = keys.KeyW || keys.ArrowUp || touch.f, B = keys.KeyS || keys.ArrowDown || touch.b;
    car.steer = (R ? 1 : 0) - (L ? 1 : 0);
    // Touch: always on the gas on the ground; the flip buttons double as gas/brake.
    car.throttle = F ? 1 : B ? -1 : touchUsed ? 1 : 0;
    car.pitchIn = (F ? 1 : 0) - (B ? 1 : 0);
    car.rollIn = (keys.KeyE ? 1 : 0) - (keys.KeyQ ? 1 : 0);
    car.nitroOn = !!(keys.ShiftLeft || keys.ShiftRight || touch.nitro) && car.nitro > 0;
  }
  function hop() {
    if (!car.ground || car.hopCd > 0 || car.crashT > 0) return;
    car.hopCd = 0.7;
    normalAt(car.x, car.z, N);
    car.v.addScaledVector(N, 7);
    car.y += 0.2;
    takeoff();
    sfx.hop();
  }
  function toTop() {
    if (car.crashT > 0) return;
    placeCar(0, 80, PI); combo.mult = 1; camPos.set(0, 30, 90); camYaw = PI;
    call('BACK ON TOP', 'Hold W to drop in', 900);
  }
  function resetCar() {
    const s = car.lastSafe || { x: 0, z: 78, yaw: PI };
    placeCar(s.x, s.z, s.yaw);
    combo.mult = 1; combo.list = [];
    shake = 0;
  }

  // ---------- Physics ----------
  let shake = 0;
  function takeoff() {
    car.ground = false;
    car.airT = 0; car.takeoffY = H(car.x, car.z); car.maxY = car.y; car.acc.set(0, 0, 0); car.w.set(0, 0, 0);
    car.fromMega = Math.abs(car.x) < 8 && car.z < 12 && car.z > -4;
    car.liveTricks = '';
    // Gas held over the lip isn't a flip: W/S only steer the nose once pressed fresh in the air.
    car.pitchLatch = car.pitchIn || 0;
  }
  function stepCar(dt) {
    const d = carDef;
    car.hopCd = Math.max(0, car.hopCd - dt);
    if (car.crashT > 0) {
      car.crashT -= dt;
      // Tumble.
      car.v.y -= G * dt;
      car.x += car.v.x * dt; car.y += car.v.y * dt; car.z += car.v.z * dt;
      const g = H(car.x, car.z);
      if (car.y < g) { car.y = g; car.v.multiplyScalar(0.4); car.v.y = Math.abs(car.v.y) * 0.3; }
      Qa.setFromAxisAngle(V1.set(1, 0.3, 0.6).normalize(), dt * 9); car.q.multiply(Qa);
      if (car.crashT <= 0) { const s = { x: clamp(car.x, -LIMIT, LIMIT), z: clamp(car.z, -LIMIT, LIMIT), yaw: car.yaw }; placeCar(s.x, s.z, s.yaw); }
      return;
    }
    if (car.nitroOn) car.nitro = Math.max(0, car.nitro - 34 * dt);
    if (car.ground) {
      normalAt(car.x, car.z, N);
      const f = V1.set(Math.sin(car.yaw), 0, Math.cos(car.yaw));
      f.addScaledVector(N, -f.dot(N)).normalize();
      const side = V2.crossVectors(N, f).normalize();
      let vf = car.v.dot(f), vl = car.v.dot(side);
      const top = d.maxV * (car.nitroOn ? 1.35 : 1);
      if (car.throttle > 0) vf += (vf < 0 ? 40 : d.acc * (1 - clamp(vf / top, 0, 1) * 0.6)) * dt;
      else if (car.throttle < 0) vf += (vf > 0.5 ? -40 : -d.acc * 0.5) * dt;
      else vf -= vf * 0.6 * dt;
      if (car.nitroOn) vf += 26 * dt;
      if (vf > top) vf = lerp(vf, top, 1 - Math.exp(-2 * dt));
      vf = Math.max(vf, -10);
      vl *= Math.exp(-d.grip * dt);
      const speedF = clamp(Math.abs(vf) / 6, 0, 1) * (vf < 0 ? -1 : 1);
      car.yaw -= car.steer * d.turn * speedF * dt * (1 - clamp((Math.abs(vf) - 20) / 40, 0, 0.35));
      car.v.copy(f).multiplyScalar(vf).addScaledVector(side, vl);
      // Gravity along the slope.
      car.v.y -= G * dt; car.v.addScaledVector(N, G * N.y * dt);
      const px = car.x, py = car.y, pz = car.z;
      car.x += car.v.x * dt; car.y += car.v.y * dt; car.z += car.v.z * dt;
      bounds();
      const h = H(car.x, car.z);
      if (h - py > 1.0) { car.x = px; car.z = pz; car.y = py; car.v.multiplyScalar(-0.3); shake = 0.3; return; }
      if (car.y > h + 0.18) takeoff();
      else {
        car.y = h;
        normalAt(car.x, car.z, N);
        const into = car.v.dot(N);
        if (into < 0) car.v.addScaledVector(N, -into);
        groundQuat(car.x, car.z, car.yaw, car.q);
        car.groundT += dt;
        if (car.groundT > 1 && N.y > 0.9 && Math.abs(vf) < 25) car.lastSafe = { x: car.x, z: car.z, yaw: car.yaw };
      }
    } else {
      car.airT += dt;
      if (car.pitchLatch && car.pitchIn !== car.pitchLatch) car.pitchLatch = 0;
      const pitchIn = car.pitchLatch ? 0 : car.pitchIn;
      const target = V3.set(pitchIn * d.rot[0], car.steer * -d.rot[1], car.rollIn * d.rot[2]);
      car.w.x = lerp(car.w.x, target.x, 1 - Math.exp(-(target.x ? 9 : 4) * dt));
      car.w.y = lerp(car.w.y, target.y, 1 - Math.exp(-(target.y ? 9 : 4) * dt));
      car.w.z = lerp(car.w.z, target.z, 1 - Math.exp(-(target.z ? 9 : 4) * dt));
      // Local rotations: x = flip (W nose down), y = spin, z = roll.
      Qa.setFromAxisAngle(RIGHT, car.w.x * dt); car.q.multiply(Qa);
      Qa.setFromAxisAngle(UP, car.w.y * dt); car.q.multiply(Qa);
      Qa.setFromAxisAngle(FWD, car.w.z * dt); car.q.multiply(Qa);
      car.acc.x += car.w.x * dt; car.acc.y += car.w.y * dt; car.acc.z += car.w.z * dt;
      // With no flip input, the nose slowly follows the flight path (not counted as a trick).
      if (!pitchIn && Math.abs(car.w.x) < 1 && car.v.lengthSq() > 25) {
        const fw = V1.set(0, 0, 1).applyQuaternion(car.q), up = V2.set(0, 1, 0).applyQuaternion(car.q);
        if (up.y > 0.3) {
          const vf = car.v.dot(fw), err = (vf >= 0 ? 1 : -1) * Math.atan2(-car.v.dot(up), Math.abs(vf));
          Qa.setFromAxisAngle(RIGHT, clamp(err, -1, 1) * 1.6 * dt); car.q.multiply(Qa);
        }
      }
      car.v.y -= G * dt;
      if (car.nitroOn) { V1.set(0, 0, 1).applyQuaternion(car.q); car.v.addScaledVector(V1, 14 * dt); }
      car.v.multiplyScalar(1 - 0.03 * dt);
      car.x += car.v.x * dt; car.y += car.v.y * dt; car.z += car.v.z * dt;
      car.maxY = Math.max(car.maxY, car.y);
      bounds();
      const h = H(car.x, car.z);
      if (car.y <= h) land(h);
    }
  }
  // Guard rails on the raised bits (the in-run, the access road and the deck): sheer drops otherwise.
  function rails() {
    if (car.y < 2.5) return;
    const hit = (axis, lim, sign) => { car[axis] = lim; const k = axis === 'x' ? 'x' : 'z'; if (car.v[k] * sign > 0) car.v[k] *= -0.25; shake = Math.max(shake, 0.12); };
    if (car.z > 68.5) {
      if (car.x < -22.3) hit('x', -22.3, -1); if (car.x > 8.3) hit('x', 8.3, 1); if (car.z > 86.3) hit('z', 86.3, 1);
    } else if (car.z > 12 && Math.abs(car.x) < 9.5) {
      if (Math.abs(car.x) > 7.2) hit('x', Math.sign(car.x) * 7.2, Math.sign(car.x));
    } else if (car.z > 4 && Math.abs(car.x + 19) < 6.5) {
      if (Math.abs(car.x + 19) > 4) hit('x', -19 + Math.sign(car.x + 19) * 4, Math.sign(car.x + 19));
    }
  }
  function bounds() {
    rails();
    if (Math.abs(car.x) > LIMIT) { car.x = Math.sign(car.x) * LIMIT; car.v.x *= -0.4; shake = Math.max(shake, 0.25); }
    if (Math.abs(car.z) > LIMIT) { car.z = Math.sign(car.z) * LIMIT; car.v.z *= -0.4; shake = Math.max(shake, 0.25); }
  }
  function land(h) {
    normalAt(car.x, car.z, N);
    const up = V1.set(0, 1, 0).applyQuaternion(car.q), fw = V2.set(0, 0, 1).applyQuaternion(car.q);
    const align = up.dot(N), impact = -car.v.dot(N);
    car.y = h;
    if (align < 0.45) return crash(impact);
    // Clean (or close enough): face where the nose points.
    const flat = Math.hypot(fw.x, fw.z);
    if (flat > 0.25) car.yaw = Math.atan2(fw.x, fw.z);
    if (impact > 0) car.v.addScaledVector(N, impact * (1 + carDef.bounce * (impact > 6 ? 1 : 0)));
    if (impact > 18) car.v.multiplyScalar(0.85);
    // Landing sideways scrubs speed.
    const hv = Math.hypot(car.v.x, car.v.z);
    if (hv > 2) { const off = Math.abs(angDiff(Math.atan2(car.v.x, car.v.z), car.yaw)); if (off > 0.6 && off < PI - 0.6) car.v.multiplyScalar(0.6); }
    const bounced = car.v.dot(N) > 2.5;
    if (!bounced) { car.ground = true; groundQuat(car.x, car.z, car.yaw, car.q); }
    else { car.y += 0.05; }
    car.squash = clamp(impact / 25, 0.1, 0.6);
    sfx.land(clamp(impact / 20, 0, 1));
    burst(car.x, h + 0.3, car.z, '#d8cfc0', 10 + Math.min(20, impact | 0), 5, 0.5, 6);
    if (impact > 14) shake = Math.max(shake, clamp(impact / 40, 0.2, 0.6));
    scoreJump(align);
    car.groundT = 0;
  }
  function crash(impact) {
    car.crashT = 1.1;
    car.ground = false;
    car.v.y = Math.max(4, impact * 0.3);
    sfx.crash();
    shake = 0.7;
    burst(car.x, car.y + 0.8, car.z, '#ffb347', 30, 9, 0.8, 12);
    burst(car.x, car.y + 0.8, car.z, '#5a5560', 16, 4, 1.2, 1);
    if (combo.mult > 1 || car.airT > 0.6) showCombo(`Wipeout! Combo lost`, '', true);
    combo.mult = 1; combo.list = [];
    call('WIPEOUT!', 'Land on your wheels', 900);
    stats.crashes++;
  }

  // ---------- Tricks, combo, score ----------
  let score = 0, stats = {}, combo = { mult: 1, list: [], lastLand: -99, pending: 0 };
  function describe(acc) {
    const flipsRaw = Math.abs(acc.x) / TAU, rollsRaw = Math.abs(acc.z) / TAU;
    const flips = flipsRaw >= 0.75 ? Math.round(flipsRaw) : 0, rolls = rollsRaw >= 0.75 ? Math.round(rollsRaw) : 0;
    const spins = Math.floor((Math.abs(acc.y) + 0.6) / PI);
    const out = [];
    let pts = 0;
    if (flips) {
      const n = ['', '', 'Double ', 'Triple ', 'Quad '][Math.min(flips, 4)] || `${flips}x `;
      out.push(`${n}${acc.x < 0 ? 'Backflip' : 'Frontflip'}`);
      pts += [0, 600, 1600, 3000, 5000][Math.min(flips, 4)];
    }
    if (spins) { out.push(`${spins * 180}`); pts += Math.round(150 * spins * (1 + 0.15 * (spins - 1))); }
    if (rolls) { out.push(`${['', '', 'Double ', 'Triple '][Math.min(rolls, 3)]}Barrel Roll`); pts += [0, 500, 1300, 2500][Math.min(rolls, 3)]; }
    return { flips, spins, rolls, back: acc.x < 0, out, pts };
  }
  function scoreJump(align) {
    const t = describe(car.acc);
    let pts = t.pts;
    const names = [...t.out];
    if (car.airT > 0.7) { const a = Math.floor(car.airT * 10) * 20; pts += a; if (!names.length) names.push(`Air ${car.airT.toFixed(1)}s`); }
    const height = car.maxY - car.takeoffY;
    if (height > 10) { pts += 300; names.push('Big Air'); }
    if (pts < 100) { combo.pending = 0; return; }
    const perfect = align > 0.94;
    if (perfect) { pts = Math.round(pts * 1.25); names.push('Perfect landing'); }
    const now = clockT;
    if (now - combo.lastLand < COMBO_GAP + car.airT && t.pts > 0) combo.mult = Math.min(MAX_MULT, combo.mult + 1);
    else if (now - combo.lastLand >= COMBO_GAP + car.airT) combo.mult = 1;
    combo.lastLand = now;
    const gained = pts * combo.mult;
    score += mode === 'jam' ? gained : 0;
    stats.best = Math.max(stats.best || 0, gained);
    car.nitro = Math.min(100, car.nitro + pts / 40);
    const tier = gained >= 6000 ? 3 : gained >= 2500 ? 2 : gained >= 900 ? 1 : 0;
    call(CALLS[tier][Math.floor(Math.random() * CALLS[tier].length)], `${names.join(' + ')}`, 1100 + tier * 200);
    showCombo(`+${gained.toLocaleString()}${combo.mult > 1 ? ` <em>x${combo.mult}</em>` : ''}`, names.join(' + '));
    sfx.clean(combo.mult);
    burst(car.x, car.y + 1.5, car.z, '#ffe66b', 12 + tier * 10, 6, 0.7, 4);
    // Challenges.
    if (t.flips && t.back && car.fromMega) complete('megaflip');
    if (t.flips >= 2) complete('double');
    if (t.spins >= 4) complete('spin720');
    if (t.rolls >= 1) complete('roll');
    if (car.airT >= 3) complete('air3');
    if (height >= 15) complete('high');
    if (combo.mult >= 6) complete('combo6');
    if (t.flips && t.back) Arcade.flag('ramp-riot-backflip');
    if (t.flips >= 2) Arcade.flag('ramp-riot-double');
    if (t.spins >= 5) Arcade.flag('ramp-riot-900');
    if (combo.mult >= MAX_MULT) Arcade.flag('ramp-riot-combo');
    stats.tricks++;
  }
  function complete(id) {
    stats.doneNow ||= new Set();
    if (save.done[id] || stats.doneNow.has(id)) return;
    save.done[id] = true; persist();
    stats.doneNow.add(id);
    const ch = CHALLENGES.find(c => c.id === id);
    sfx.challenge();
    toast(`✔ Challenge: ${ch.text}`);
    lastHud = '';
    if (CHALLENGES.every(c => save.done[c.id])) Arcade.flag('ramp-riot-all');
  }

  // ---------- HUD ----------
  const hudEl = $('rr-hud');
  let callT = 0, comboT = 0, toastT = 0, lastHud = '';
  function call(big, small, ms) { const c = $('rr-call'); c.querySelector('b').textContent = big; c.querySelector('small').textContent = small; c.classList.add('on'); callT = ms / 1000; }
  function showCombo(big, small, crashed = false) { const c = $('rr-combo'); c.querySelector('b').innerHTML = big; c.querySelector('span').textContent = small; c.className = 'rr-combo' + (crashed ? ' crash' : ''); c.style.opacity = 1; comboT = 2.2; }
  function toast(text) { const t = $('rr-toast'); t.textContent = text; t.classList.add('on'); toastT = 2.6; }
  const fmt = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function updateHud(dt) {
    if (callT > 0) { callT -= dt; if (callT <= 0) $('rr-call').classList.remove('on'); }
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('rr-toast').classList.remove('on'); }
    // While in the air, show the tricks so far.
    if (!car.ground && car.crashT <= 0 && car.airT > 0.35) {
      const t = describe(car.acc);
      const live = t.out.join(' + ') || `Air ${car.airT.toFixed(1)}s`;
      if (live !== car.liveTricks) { car.liveTricks = live; if (t.out.length) sfx.flip(); }
      showCombo(live, combo.mult > 1 ? `combo x${combo.mult} · land it!` : 'land on your wheels!');
    } else if (comboT > 0) { comboT -= dt; if (comboT <= 0) $('rr-combo').style.opacity = 0; }
    if (combo.mult > 1 && clockT - combo.lastLand > COMBO_GAP && car.ground) { combo.mult = 1; }
    const sp = Math.round(Math.hypot(car.v.x, car.v.z) * 3.6);
    $('rr-spd').textContent = sp;
    $('rr-alt').textContent = car.ground ? (combo.mult > 1 ? `combo x${combo.mult} ${'●'.repeat(Math.max(0, Math.ceil(COMBO_GAP - (clockT - combo.lastLand))))}` : 'on the ground') : `${Math.max(0, car.y - H(car.x, car.z)).toFixed(1)} m up`;
    $('rr-nitro').style.width = car.nitro + '%';
    const key = [score, mode, Math.ceil(timeLeft), Object.keys(save.done).length, stats.rings, stats.crates, jam ? jamKey() : ''].join('#');
    if (key === lastHud) return;
    lastHud = key;
    $('rr-score').textContent = mode === 'jam' ? score.toLocaleString() : `${stats.rings} rings · ${stats.crates} crates`;
    $('rr-mode').textContent = mode === 'jam' ? 'Jam session' : 'Free ride';
    $('rr-clock').textContent = mode === 'jam' ? `${fmt(timeLeft)} left · ${stats.rings}/12 rings` : 'T: back to the top · R: reset';
    $('s-score').textContent = mode === 'jam' ? score.toLocaleString() : '-';
    $('s-time').textContent = mode === 'jam' ? fmt(timeLeft) : '∞';
    if (jam) { $('rr-ch').innerHTML = jamBoard(); return; }
    $('rr-ch').innerHTML = `<div style="opacity:1"><b>Challenges ${Object.keys(save.done).length}/${CHALLENGES.length}</b></div>` + CHALLENGES.filter(c => stats.doneNow?.has(c.id)).concat(CHALLENGES.filter(c => !save.done[c.id]).slice(0, 3)).map(c => `<div class="${save.done[c.id] ? 'fresh' : ''}">${save.done[c.id] ? '✔' : '○'} ${c.text}</div>`).join('');
  }

  // ---------- Camera ----------
  let camYaw = PI;
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  function updateCamera(dt) {
    if (state === 'menu') {
      const t = clockT * 0.07;
      camera.position.set(Math.sin(t) * 60 - 10, 34, Math.cos(t) * 60 + 10);
      camera.lookAt(0, 6, 0);
      return;
    }
    // On the ground the camera swings in behind; in the air it holds still so flips read clearly.
    if (car.ground) camYaw += angDiff(car.yaw, camYaw) * (1 - Math.exp(-4 * dt));
    else { const vh = Math.hypot(car.v.x, car.v.z); if (vh > 8) camYaw += angDiff(Math.atan2(car.v.x, car.v.z), camYaw) * (1 - Math.exp(-0.8 * dt)); }
    const far = save.cam === 1, dist = (far ? 12 : 8) + (carDef.id === 'monster' ? 1.5 : 0), up = far ? 5 : 3.2;
    const tx = car.x - Math.sin(camYaw) * dist, tz = car.z - Math.cos(camYaw) * dist;
    let ty = car.y + up;
    ty = Math.max(ty, H(clamp(tx, -95, 95), clamp(tz, -95, 95)) + 2.4);
    const f = 1 - Math.exp(-7 * dt);
    camPos.x = lerp(camPos.x, tx, f); camPos.z = lerp(camPos.z, tz, f); camPos.y = lerp(camPos.y, ty, 1 - Math.exp(-5 * dt));
    camPos.y = Math.max(camPos.y, H(clamp(camPos.x, -95, 95), clamp(camPos.z, -95, 95)) + 1.8);
    if (Math.hypot(camPos.x - car.x, camPos.z - car.z) > 40) camPos.set(tx, ty, tz);
    camera.position.copy(camPos);
    if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 1.5); }
    camLook.set(car.x, car.y + 1.2, car.z);
    camera.lookAt(camLook);
    const sp = car.v.length(), fov = 64 + clamp(sp - 15, 0, 25) * 0.4 + (car.nitroOn ? 6 : 0);
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = lerp(camera.fov, fov, 1 - Math.exp(-4 * dt)); camera.updateProjectionMatrix(); }
  }
  function drawCar(dt) {
    if (!carModel) return;
    const m = carModel;
    car.vq.slerp(car.q, car.ground ? 1 - Math.exp(-18 * dt) : 1);
    m.root.position.set(car.x, car.y, car.z);
    m.root.quaternion.copy(car.vq);
    car.squash = Math.max(0, car.squash - dt * 2.5);
    m.body.scale.set(1 + car.squash * 0.15, 1 - car.squash * 0.4, 1 + car.squash * 0.1);
    const vf = car.v.dot(V1.set(Math.sin(car.yaw), 0, Math.cos(car.yaw)));
    car.wheelRot += (car.ground ? vf : vf * 0.3) * dt / carDef.wheel;
    for (const w of m.wheels) { w.spin.rotation.x = car.wheelRot; if (w.front) w.holder.rotation.y = -car.steer * 0.4; }
    const g = H(car.x, car.z), air = clamp((car.y - g) / 14, 0, 0.85);
    m.shadow.position.set(car.x, g + 0.08, car.z); m.shadow.rotation.z = -car.yaw;
    m.shadow.material.opacity = 1 - air; m.shadow.scale.setScalar(1 - air * 0.4);
    m.flame.scale.setScalar(car.nitroOn ? 1.6 + Math.random() * 0.8 : 0);
    // Dust and nitro sparks.
    const sp = Math.hypot(car.v.x, car.v.z);
    if (car.ground && sp > 12 && Math.random() < 0.5) spawnP(car.x - Math.sin(car.yaw) * 1.8 + rnd(-0.8, 0.8), g + 0.3, car.z - Math.cos(car.yaw) * 1.8 + rnd(-0.8, 0.8), rnd(-1, 1), rnd(0.5, 2), rnd(-1, 1), 0.5, '#7a7268', -1);
    if (car.nitroOn) { V2.set(0, carDef.wheel + 0.4, -2.2).applyQuaternion(car.vq); spawnP(car.x + V2.x, car.y + V2.y, car.z + V2.z, rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), 0.3, Math.random() < 0.5 ? '#ffd23d' : '#ff6a1f', 0); }
  }

  // ---------- Rings and crates ----------
  function updateWorld(dt) {
    for (const r of rings) {
      r.m.rotation.z += dt * 0.6;
      if (r.got) { r.m.scale.setScalar(Math.max(0.001, r.m.scale.x - dt * 3)); continue; }
      if ((car.x - r.x) ** 2 + (car.y + 0.8 - r.y) ** 2 + (car.z - r.z) ** 2 < 2.7 ** 2) {
        r.got = true; stats.rings++;
        if (mode === 'jam') score += 250;
        sfx.ring(); burst(r.x, r.y, r.z, '#ffe66b', 30, 7, 0.7, 2);
        toast(`Ring ${stats.rings}/12${mode === 'jam' ? ' · +250' : ''}`);
        if (stats.rings >= RINGS.length) complete('rings');
      }
    }
    let moved = false;
    for (const c of crates) {
      if (!c.hit) {
        const dx = c.x - car.x, dy = c.y - (car.y + 0.9), dz = c.z - car.z;
        if (dx * dx + dy * dy + dz * dz < 2.3 ** 2 && car.crashT <= 0) {
          // Knock the whole stack.
          for (const o of crates) if (o.stack === c.stack && !o.awake) {
            o.awake = true; o.t = 0;
            o.vx = car.v.x * 0.7 + rnd(-4, 4); o.vz = car.v.z * 0.7 + rnd(-4, 4); o.vy = rnd(4, 10) + Math.hypot(car.v.x, car.v.z) * 0.15;
            o.wx = rnd(-8, 8); o.wy = rnd(-8, 8); o.wz = rnd(-8, 8);
          }
          for (const o of crates) if (o.stack === c.stack && !o.hit) { o.hit = true; stats.crates++; if (mode === 'jam') score += 40; }
          sfx.crate(); sfx.crate();
          burst(c.x, c.y, c.z, '#c89a66', 20, 6, 0.6, 12);
          toast(`Crates smashed: ${stats.crates}`);
          if (stats.crates >= 40) complete('crates');
          shake = Math.max(shake, 0.2);
        }
      }
      if (!c.awake) continue;
      c.t += dt;
      c.vy -= G * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      c.rx += c.wx * dt; c.ry += c.wy * dt; c.rz += c.wz * dt;
      const g = H(c.x, c.z) + 0.7;
      if (c.y < g) { c.y = g; c.vy = Math.abs(c.vy) * 0.3; c.vx *= 0.6; c.vz *= 0.6; c.wx *= 0.5; c.wy *= 0.5; c.wz *= 0.5; if (Math.abs(c.vy) < 1 && Math.hypot(c.vx, c.vz) < 0.5) { c.awake = false; c.rx = Math.round(c.rx / (PI / 2)) * PI / 2; c.rz = Math.round(c.rz / (PI / 2)) * PI / 2; } }
      moved = true;
    }
    if (moved) syncCrates();
  }

  // ---------- Flow ----------
  let state = 'menu', mode = 'jam', timeLeft = SESSION, clockT = 0;
  const ui = Arcade.overlay($('overlay'));
  const overlayEl = $('overlay');
  function startRun(m) {
    mode = m;
    carDef = CARS[save.car] || CARS[0];
    buildCar();
    placeCar(0, 78, PI);
    car.lastSafe = { x: 0, z: 78, yaw: PI };
    car.nitro = 60;
    camYaw = PI; camPos.set(0, 30, 88);
    score = 0; timeLeft = SESSION;
    stats = { rings: 0, crates: 0, tricks: 0, crashes: 0, best: 0, doneNow: new Set() };
    combo = { mult: 1, list: [], lastLand: -99, pending: 0 };
    for (const r of rings) { r.got = false; r.m.scale.setScalar(1); }
    resetCrates();
    state = 'play';
    hudEl.hidden = false;
    ui.hide();
    lastHud = '';
    call(mode === 'jam' ? 'DROP IN!' : 'FREE RIDE', mode === 'jam' ? 'Hold W down the mega ramp · 3 minutes' : 'No clock · go get those challenges', 1800);
    Arcade.countPlay();
  }
  function endRun() {
    if (state !== 'play') return;
    if (jam) return jamOver();
    state = 'over';
    hudEl.hidden = true;
    engineHum(0, false);
    if (mode === 'jam') {
      if (score >= 20000) complete('score20');
      sfx.end();
      Arcade.finish(ui, {
        score,
        title: score >= 20000 ? 'Riot! 🔥' : 'Session over',
        html: `<table class="rr-table">
          <tr><td>Tricks landed</td><td>${stats.tricks}</td></tr>
          <tr><td>Best single jump</td><td>${(stats.best || 0).toLocaleString()}</td></tr>
          <tr><td>Rings</td><td>${stats.rings}/12</td></tr>
          <tr><td>Crates smashed</td><td>${stats.crates}</td></tr>
          <tr><td>Wipeouts</td><td>${stats.crashes}</td></tr>
          <tr><td>Challenges done</td><td>${Object.keys(save.done).length}/${CHALLENGES.length}</td></tr></table>
          <div class="menu" style="margin-bottom:8px"><button class="btn secondary" type="button" data-menu>Menu</button></div>`,
        button: 'Ride again',
        onAction: () => startRun('jam'),
      });
      $('best').textContent = Arcade.getBest(ID).toLocaleString();
      overlayEl.querySelector('[data-menu]')?.addEventListener('click', showMenu);
    } else showMenu();
  }
  function pause() {
    if (state !== 'play') return;
    if (jam) return jamPause();
    state = 'paused';
    engineHum(0, false);
    ui.show({
      title: 'Paused',
      html: `<p>${mode === 'jam' ? `${score.toLocaleString()} points · ${fmt(timeLeft)} left` : 'Free ride'}</p><div class="menu"><button class="btn secondary" type="button" data-quit>${mode === 'jam' ? 'Quit session' : 'Back to the menu'}</button></div>`,
      button: 'Resume',
      onAction: () => { state = 'play'; ui.hide(); },
      onRender: p => p.querySelector('[data-quit]').addEventListener('click', () => { state = 'menu'; showMenu(); }),
    });
  }
  Arcade.onBlur(() => { if (state === 'play' && overlayEl.hidden) pause(); });
  const carSvg = c => `<svg viewBox="0 0 120 54" aria-hidden="true"><ellipse cx="60" cy="50" rx="44" ry="4" fill="rgba(0,0,0,.25)"/>${c.id === 'rocket' ? `<rect x="24" y="26" width="72" height="12" rx="5" fill="${c.color}"/><circle cx="58" cy="22" r="8" fill="${c.color}"/><rect x="18" y="20" width="12" height="4" fill="${c.color}"/><circle cx="36" cy="40" r="7" fill="#24242c"/><circle cx="84" cy="40" r="7" fill="#24242c"/><circle cx="16" cy="32" r="5" fill="#ffb347"/>` : c.id === 'monster' ? `<rect x="26" y="12" width="68" height="16" rx="4" fill="${c.color}"/><rect x="40" y="2" width="30" height="12" rx="3" fill="${c.color}"/><circle cx="34" cy="36" r="14" fill="#24242c"/><circle cx="86" cy="36" r="14" fill="#24242c"/><circle cx="34" cy="36" r="5" fill="#c9cdd6"/><circle cx="86" cy="36" r="5" fill="#c9cdd6"/>` : `<rect x="26" y="22" width="68" height="12" rx="4" fill="${c.color}"/><path d="M40 22 L48 6 H74 L82 22" fill="none" stroke="#2a2d36" stroke-width="3"/><circle cx="60" cy="16" r="6" fill="#fff"/><circle cx="36" cy="38" r="10" fill="#24242c"/><circle cx="84" cy="38" r="10" fill="#24242c"/>`}</svg>`;
  function showMenu() {
    if (party.on) party.leave(false);
    jamClear();
    state = 'menu';
    hudEl.hidden = true;
    engineHum(0, false);
    if (carModel) { scene.remove(carModel.root, carModel.shadow); carModel = null; }
    const done = Object.keys(save.done).length;
    ui.show({
      title: '',
      html: `<div class="rr-title">RAMP RIOT</div>
        <div class="rr-sub">Flip it, spin it, land it. A stunt park with a 24 m mega ramp.</div>
        <p class="rr-label">Your ride</p>
        <div class="rr-cars">${CARS.map((c, i) => `<button type="button" data-car="${i}" class="${i === save.car ? 'on' : ''}">${carSvg(c)}<b>${c.name}</b><small>${c.desc}</small></button>`).join('')}</div>
        <p class="rr-label">Challenges ${done}/${CHALLENGES.length}</p>
        <div class="rr-list">${CHALLENGES.map(c => `<div class="${save.done[c.id] ? 'done' : ''}">${save.done[c.id] ? '✔' : '○'} ${c.text}</div>`).join('')}</div>
        <p class="rr-sub" style="margin:0 0 8px">In the air: <b>W/S</b> flip · <b>A/D</b> spin · <b>Q/E</b> barrel roll. Land on your wheels to score; land again within 3 s to build the combo.</p>
        <div class="rr-modes"><button class="btn secondary" type="button" data-free>Free ride</button></div>
        ${party.html('Jam rooms · up to 8 riders in the park at once, best 3-minute score wins')}`,
      button: 'Jam session (3:00)',
      onAction: () => startRun('jam'),
      onRender: p => {
        p.querySelector('h2')?.remove();
        p.querySelectorAll('[data-car]').forEach(b => b.addEventListener('click', () => { save.car = +b.dataset.car; persist(); showMenu(); }));
        p.querySelector('[data-free]').addEventListener('click', () => startRun('free'));
        party.wire(p);
      },
    });
  }

  // ---------- Main loop ----------
  let last = performance.now(), acc = 0, perfT = 0, perfN = 0, perfSum = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now; clockT += dt;
    perfT += dt; perfN++; perfSum += dt;
    if (perfT > 2.5) { if (perfSum / perfN > 1 / 45 && pixelCap > 0.7) { pixelCap = Math.max(0.7, pixelCap - 0.15); renderer.setPixelRatio(pixelCap); resize(); } perfT = perfN = perfSum = 0; }
    if (state === 'play') {
      readInput();
      acc += dt;
      const STEP = 1 / 120;
      let n = 0;
      while (acc >= STEP && n < 14) { stepCar(STEP); acc -= STEP; n++; }
      if (n === 14) acc = 0;
      updateWorld(dt);
      if (jam) jamTick(dt);
      if (mode === 'jam') { timeLeft -= dt; if (timeLeft <= 0) { timeLeft = 0; endRun(); } }
      music(dt);
      engineHum(Math.hypot(car.v.x, car.v.z), state === 'play');
      updateHud(dt);
    }
    if (state === 'play' || state === 'over' || state === 'paused') drawCar(dt);
    if (jam) jamDraw(dt);
    for (const g of crowds) g.userData.crowd.position.y = Math.max(0, Math.sin(clockT * 6 + g.position.x)) * 0.2;
    for (const f of flags) f.rotation.y = Math.sin(clockT * 4 + f.position.z) * 0.4;
    if (state !== 'paused') updateParticles(dt);
    updateCamera(dt);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  // ---------- Jam rooms (party.js) ----------
  // jam: { id, riders: Map slot -> { name, k, model, tag, x.., q, s, fin }, sendT, mine, ended }
  let jam = null;
  const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const TAG_COLORS = ['#4fc3ff', '#ff5a5f', '#7ed957', '#c77dff', '#ff7ae0', '#2ee6c8', '#ffb02e', '#f4f4f4'];
  const party = Party.create({
    ui, title: 'Ramp Riot', max: 8, min: 2,
    onStart: m => jamStart(m),
    onState: (slot, st) => {
      const r = jam?.riders.get(slot);
      if (!r || !st) return;
      if ((st.k | 0) !== r.k || !r.model) jamModel(r, st.k | 0);
      r.tx = +st.x || 0; r.ty = +st.y || 0; r.tz = +st.z || 0;
      if (Array.isArray(st.q) && st.q.length === 4) r.tq.set(+st.q[0] || 0, +st.q[1] || 0, +st.q[2] || 0, +st.q[3] || 1).normalize();
      r.s = Math.max(0, st.s | 0); r.n = !!st.n;
      r.vx = +st.vx || 0; r.vy = +st.vy || 0; r.vz = +st.vz || 0; r.at = performance.now();
      if (!r.seen) { r.seen = true; r.model.root.position.set(r.tx, r.ty, r.tz); r.model.root.quaternion.copy(r.tq); }
    },
    onEvent: (from, type, d) => {
      const r = jam?.riders.get(from);
      if (!r || !d) return;
      if (type === 'fin') { r.fin = true; r.s = Math.max(0, d.s | 0); if (party.isHost) jamCheck(); }
    },
    onLeft: slot => {
      const r = jam?.riders.get(slot);
      if (!r) return;
      r.left = true; if (r.model) { scene.remove(r.model.root, r.model.shadow); r.model = null; }
      toast(`${r.name} left`);
      if (party.isHost) jamCheck();
    },
    onHost: () => jamCheck(),
    onEnd: () => {
      if (jam) jam.over = true;
      state = 'over'; hudEl.hidden = true; engineHum(0, false);
      Arcade.countPlay();
      Arcade.flag('online-match');
    },
    onRoom: () => { jamClear(); state = 'menu'; if (carModel) { scene.remove(carModel.root, carModel.shadow); carModel = null; } },
    onExit: () => showMenu(),
  });

  function jamModel(r, k) {
    if (r.model) scene.remove(r.model.root, r.model.shadow);
    r.k = k;
    r.model = makeCarModel(CARS[k] || CARS[0]);
    const tag = canvasTex(256, 64, (g, w, h) => {
      g.font = 'bold 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.6)'; g.strokeText(r.name, w / 2, h / 2);
      g.fillStyle = r.color; g.fillText(r.name, w / 2, h / 2);
    });
    r.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tag, transparent: true, depthWrite: false }));
    r.tag.scale.set(5, 1.25, 1);
    r.model.root.add(r.tag);
    r.tag.position.set(0, 4.2, 0);
  }

  function jamClear() {
    if (!jam) return;
    for (const r of jam.riders.values()) if (r.model) scene.remove(r.model.root, r.model.shadow);
    jam = null;
  }

  function jamStart(m) {
    jamClear();
    jam = { id: m.id, riders: new Map(), sendT: 0, mine: -1, ended: false, over: false, names: new Map() };
    m.roster.forEach((r, i) => {
      if (r.slot === m.me || r.bot) return;
      jam.riders.set(r.slot, { name: r.name, color: TAG_COLORS[i % TAG_COLORS.length], k: -1, model: null, tq: new THREE.Quaternion(), s: 0, fin: false, left: false });
    });
    startRun('jam');
    // Spread the riders along the top deck so nobody spawns inside anyone.
    const idx = m.roster.findIndex(r => r.slot === m.me);
    const x = (idx - (m.roster.length - 1) / 2) * 4;
    placeCar(x, 78, PI);
    car.lastSafe = { x, z: 78, yaw: PI };
    call('JAM ROOM!', `${m.roster.length} riders · 3 minutes · best score wins`, 2200);
  }

  const q3 = v => Math.round(v * 1000) / 1000;
  function jamTick(dt) {
    jam.sendT -= dt;
    if (jam.sendT > 0 || jam.mine >= 0) return;
    jam.sendT = 1 / 12;
    party.state({ x: q3(car.x), y: q3(car.y), z: q3(car.z), q: [q3(car.vq.x), q3(car.vq.y), q3(car.vq.z), q3(car.vq.w)], k: save.car | 0, s: score, n: car.nitroOn ? 1 : 0, vx: q3(car.v.x), vy: q3(car.v.y), vz: q3(car.v.z) });
  }

  function jamDraw(dt) {
    const k = 1 - Math.exp(-12 * dt);
    for (const r of jam.riders.values()) {
      if (!r.model || r.tx == null) continue;
      const root = r.model.root;
      // Run on from the last update at its speed (up to a quarter second), then ease there.
      const age = Math.min(0.25, (performance.now() - (r.at || 0)) / 1000);
      const tx = r.tx + (r.vx || 0) * age, tz = r.tz + (r.vz || 0) * age, ty = Math.max(H(tx, tz), r.ty + (r.vy || 0) * age);
      root.position.x += (tx - root.position.x) * k; root.position.y += (ty - root.position.y) * k; root.position.z += (tz - root.position.z) * k;
      root.quaternion.slerp(r.tq, k);
      const g = H(root.position.x, root.position.z), air = clamp((root.position.y - g) / 14, 0, 0.85);
      r.model.shadow.position.set(root.position.x, g + 0.08, root.position.z);
      r.model.shadow.material.opacity = 1 - air;
      r.model.flame.scale.setScalar(r.n ? 1.6 : 0);
    }
  }

  const jamRows = () => [{ name: 'You', s: score, me: true }, ...[...jam.riders.values()].filter(r => !r.left).map(r => ({ name: r.name, s: r.s }))].sort((a, b) => b.s - a.s);
  const jamKey = () => jamRows().map(r => r.s).join(',');
  function jamBoard() {
    return `<div style="opacity:1"><b>Jam room</b></div>` + jamRows().map((r, i) => `<div class="${r.me ? 'fresh' : ''}">${i + 1}. ${esc(r.name)} · ${r.s.toLocaleString()}</div>`).join('');
  }

  // Our 3 minutes are up: send the score, wait for the room.
  function jamOver() {
    state = 'over';
    engineHum(0, false);
    jam.mine = score;
    party.send('fin', { s: score });
    sfx.end();
    if (score >= 20000) complete('score20');
    hudEl.hidden = true;
    if (!jam.over) ui.show({ title: `Time! ${score.toLocaleString()} points`, html: '<p>Waiting for the other riders…</p><div class="menu"><button class="btn secondary" type="button" data-leave-jam>Leave room</button></div>', button: null, onRender: p => p.querySelector('[data-leave-jam]').addEventListener('click', () => party.leave()) });
    if (party.isHost) jamCheck();
  }

  // Host: everyone's 3 minutes are up (or 20 s after ours)? Rank the scores.
  function jamCheck() {
    if (!jam || jam.ended || !party.isHost || jam.mine < 0) return;
    const others = [...jam.riders.values()].filter(r => !r.left);
    jam.doneAt ||= performance.now();
    if (!others.every(r => r.fin) && performance.now() - jam.doneAt < 20000) return setTimeout(jamCheck, 1000);
    jam.ended = true;
    const rows = [{ name: Arcade.profile().name, s: jam.mine }, ...[...jam.riders.values()].map(r => ({ name: r.name, s: r.s, left: r.left }))].sort((a, b) => b.s - a.s);
    party.end({
      title: `${rows[0].name} wins the jam! 🔥`,
      rows: rows.map((r, i) => ({ name: r.name, text: `${r.s.toLocaleString()} pts${r.left ? ' · left' : ''}`, win: i === 0 })),
    });
  }

  function jamPause() {
    if (!overlayEl.hidden) return;
    ui.show({
      title: 'The jam is still going!',
      html: `<p>${score.toLocaleString()} points · ${fmt(timeLeft)} left</p><div class="menu"><button class="btn secondary" type="button" data-leave-jam>Leave room</button></div>`,
      button: 'Back to the park',
      onAction: () => ui.hide(),
      onRender: p => p.querySelector('[data-leave-jam]').addEventListener('click', () => party.leave()),
    });
  }

  $('best').textContent = Arcade.getBest(ID).toLocaleString();
  resetCrates();
  showMenu();
  party.autoJoin();
  requestAnimationFrame(frame);

  // For automated checks (tools/smoke3d).
  window.__rr = { party, get jam() { return jam; }, get state() { return state; }, car, get score() { return score; }, get stats() { return stats; }, get combo() { return combo; }, H, startRun, endRun, placeCar, describe, CHALLENGES, save, rings, get timeLeft() { return timeLeft; }, set timeLeft(v) { timeLeft = v; } };
})();
