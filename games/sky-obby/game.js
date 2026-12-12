/* Skyhop Trials: a 3D obstacle-course platformer. Five sky worlds, four stages each: moving
   platforms, spinning bars, crumbling and blinking tiles, conveyor belts, bounce pads, lava,
   wind and ice. Third-person orbit camera, coyote time and jump buffering, checkpoints, a speedrun
   timer, a ghost of your best run and three stars per stage. Rendered with Three.js.

   Performance notes (school laptops): pixel ratio capped and lowered automatically if frames run
   long; every static platform of a stage is merged into a few meshes with baked shading (unlit
   materials); repeated things (moving tiles, spinners, stars, flags, decor, clouds) are
   InstancedMeshes; shadows are a blob decal plus baked vertex shading, no shadow maps.

   Race rooms (party.js): up to 8 players run the same stage from the same countdown and see each
   other live as coloured runners. Everyone gets the Cloud Boots for the race. Each player times
   their own run; the host ranks the finish times. */
(() => {
  const { PHYS, WORLDS, STAGE_LIST, SKINS } = SKY;
  const $ = id => document.getElementById(id);
  const PI = Math.PI, TAU = PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ---------- Save ----------
  const defaultSave = () => ({ stages: {}, skin: 'sunny', seen: false, ghost: true, sens: 1 });
  let save = { ...defaultSave(), ...Arcade.load('skyobby:save', {}) };
  const persist = () => Arcade.save('skyobby:save', save);
  const stageRec = id => save.stages[id];
  const starCount = id => { const m = stageRec(id)?.mask || 0; return (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1); };
  const totalStars = () => STAGE_LIST.reduce((a, s) => a + starCount(s.id), 0);
  const isCleared = id => !!stageRec(id)?.best;
  const hasDJ = () => isCleared('1-4') || !!race;
  const isUnlocked = i => i === 0 || isCleared(STAGE_LIST[i - 1].id);
  // Per-stage score: 1,000 for a clear, 500 per star, and a time bonus that grows the further
  // under par (×1.5) your best time is.
  const parOf = {};
  const stageScore = st => {
    const r = stageRec(st.id);
    if (!r?.best) return 0;
    const par = parOf[st.id] || 30;
    return 1000 + 500 * starCount(st.id) + Math.max(0, Math.round((par * 1.5 - r.best) * 40));
  };
  const leaderboardScore = () => STAGE_LIST.reduce((a, s) => a + stageScore(s), 0);
  for (const s of STAGE_LIST) parOf[s.id] = s.build().par;

  // Ghost runs live outside the synced save (they're big and only useful on this laptop).
  const GHOST_KEY = id => 'skyobby-ghost:' + id;
  const GHOST_HZ = 15;
  function saveGhost(id, frames) {
    try {
      const a = new Int16Array(frames.length);
      for (let i = 0; i < frames.length; i++) a[i] = frames[i];
      let s = '';
      const u8 = new Uint8Array(a.buffer);
      for (let i = 0; i < u8.length; i += 4096) s += String.fromCharCode.apply(null, u8.subarray(i, i + 4096));
      localStorage.setItem(GHOST_KEY(id), btoa(s));
    } catch {}
  }
  function loadGhost(id) {
    try {
      const s = localStorage.getItem(GHOST_KEY(id));
      if (!s) return null;
      const bin = atob(s), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return new Int16Array(u8.buffer);
    } catch { return null; }
  }

  // ---------- Renderer ----------
  const view = $('view');
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  let pixelCap = Math.min(devicePixelRatio || 1, 1.25);
  renderer.setPixelRatio(pixelCap);
  view.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 420);
  scene.fog = new THREE.Fog(0xcdeeff, 45, 150);
  function resize() {
    const w = Math.max(200, view.clientWidth), h = Math.max(200, view.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(view);
  resize();

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7aa0, 2.1));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-4, 10, -3);
  scene.add(sun);
  const SUN_DIR = new THREE.Vector3(-0.45, 0.85, -0.3).normalize();

  // ---------- Textures ----------
  function canvasTex(w, h, draw, repeat = true) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  }
  // Platform tops: a soft bevelled tile, multiplied by each vertex colour.
  const topTex = canvasTex(128, 128, (g, s) => {
    g.fillStyle = '#d9dde6'; g.fillRect(0, 0, s, s);
    const grd = g.createLinearGradient(0, 0, s, s);
    grd.addColorStop(0, '#ffffff'); grd.addColorStop(1, '#eceff5');
    g.fillStyle = grd;
    g.beginPath(); g.roundRect(4, 4, s - 8, s - 8, 16); g.fill();
    g.fillStyle = 'rgba(255,255,255,.7)';
    g.beginPath(); g.roundRect(10, 8, s - 20, 6, 3); g.fill();
    g.fillStyle = 'rgba(0,0,0,.05)';
    for (let i = 0; i < 14; i++) { g.beginPath(); g.arc(18 + (i * 37) % 92, 20 + (i * 53) % 88, 3 + (i % 3), 0, TAU); g.fill(); }
  });
  // Cliff sides: soft rock strata.
  const sideTex = canvasTex(128, 128, (g, s) => {
    g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 16) {
      g.fillStyle = y % 32 ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.35)';
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= s; x += 16) g.lineTo(x, y + Math.sin(x * 0.09 + y) * 3);
      g.lineTo(s, y + 9); g.lineTo(0, y + 9); g.fill();
    }
    g.fillStyle = 'rgba(0,0,0,.08)';
    for (let i = 0; i < 18; i++) { g.beginPath(); g.arc((i * 41) % s, (i * 67) % s, 2 + (i % 4), 0, TAU); g.fill(); }
  });
  const beltTex = canvasTex(64, 64, (g, s) => {
    g.fillStyle = '#3a3f52'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#ffd23d';
    g.beginPath(); g.moveTo(12, 40); g.lineTo(32, 20); g.lineTo(52, 40); g.lineTo(44, 40); g.lineTo(32, 28); g.lineTo(20, 40); g.fill();
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, 0, 4, s); g.fillRect(s - 4, 0, 4, s);
  });
  const lavaTex = canvasTex(128, 128, (g, s) => {
    g.fillStyle = '#ff5a14'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 26; i++) {
      const x = (i * 47) % s, y = (i * 71) % s, r = 6 + (i * 13) % 18;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, i % 3 ? 'rgba(255,214,70,.9)' : 'rgba(255,250,190,.95)'); rg.addColorStop(1, 'rgba(255,120,20,0)');
      g.fillStyle = rg;
      for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) { g.save(); g.translate(ox, oy); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.restore(); }
    }
  });
  const cloudTex = canvasTex(256, 256, (g, s) => {
    g.clearRect(0, 0, s, s);
    for (let i = 0; i < 40; i++) {
      const x = (i * 97) % s, y = (i * 61) % s, r = 18 + (i * 29) % 40;
      for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
        const rg = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        rg.addColorStop(0, 'rgba(255,255,255,.75)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = rg; g.beginPath(); g.arc(x + ox, y + oy, r, 0, TAU); g.fill();
      }
    }
  });
  const panelTex = canvasTex(64, 64, (g, s) => {
    g.fillStyle = '#bfc4d0'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(4, 4, s - 8, s - 8, 10); g.fill();
    g.fillStyle = 'rgba(0,0,0,.06)'; g.beginPath(); g.roundRect(14, 14, s - 28, s - 28, 6); g.fill();
  }, false);
  const stripeTex = canvasTex(64, 16, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ff3b5c';
    for (let x = -16; x < w + 16; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 8, 0); g.lineTo(x, h); g.lineTo(x - 8, h); g.fill(); }
  });
  const dotTex = canvasTex(64, 64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.7)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  }, false);
  const shadowTex = canvasTex(64, 64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(0,0,0,.5)'); r.addColorStop(0.6, 'rgba(0,0,0,.25)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  }, false);
  const beamTex = canvasTex(8, 64, (g, w, h) => {
    const l = g.createLinearGradient(0, 0, 0, h);
    l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(1, 'rgba(255,255,255,.9)');
    g.fillStyle = l; g.fillRect(0, 0, w, h);
  }, false);

  // ---------- Geometry helpers ----------
  const C = new THREE.Color();
  const col = hex => new THREE.Color(hex);
  // Unit box (non-indexed, centred) with flat shading baked into vertex colours.
  function shadedGeo(geo, ambient = 0.62) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.computeVertexNormals();
    const n = g.attributes.normal, cols = new Float32Array(n.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < n.count; i++) {
      v.fromBufferAttribute(n, i);
      const s = ambient + (1 - ambient) * Math.max(0, v.dot(SUN_DIR)) + (v.y < -0.5 ? -0.15 : 0);
      cols[i * 3] = cols[i * 3 + 1] = cols[i * 3 + 2] = s;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return g;
  }
  // A growing triangle soup with world UVs and per-vertex colours, built into one mesh.
  function Batch() {
    const pos = [], colr = [], uv = [];
    return {
      pos, colr, uv,
      // Adds a geometry (non-indexed) transformed by (offset, scale), tinted by `color`.
      // uvMode: 'top' tiles across the box, 'world' uses world coordinates.
      add(geo, ox, oy, oz, sx, sy, sz, color, opts = {}) {
        const p = geo.attributes.position, n = geo.attributes.normal;
        const nv = new THREE.Vector3();
        const uvs = opts.uvScale || 0.5;
        for (let i = 0; i < p.count; i++) {
          const x = ox + p.getX(i) * sx, y = oy + p.getY(i) * sy, z = oz + p.getZ(i) * sz;
          nv.fromBufferAttribute(n, i);
          if (opts.only && !opts.only(nv)) { i += 2 - (i % 3); continue; }
          pos.push(x, y, z);
          let s = 0.6 + 0.4 * Math.max(0, nv.dot(SUN_DIR));
          if (nv.y > 0.5) s = 1; else if (nv.y < -0.5) s = 0.42;
          // Fake ambient occlusion: darker towards the bottom of a side.
          if (opts.aoBottom !== undefined && nv.y < 0.5) s *= y < opts.aoBottom ? 0.72 : 1;
          colr.push(color.r * s, color.g * s, color.b * s);
          if (opts.tile) uv.push((x - opts.tile.x0) / opts.tile.w * opts.tile.nx, (z - opts.tile.z0) / opts.tile.d * opts.tile.nz);
          else if (Math.abs(nv.x) > 0.5) uv.push(z * uvs, y * uvs);
          else if (Math.abs(nv.z) > 0.5) uv.push(x * uvs, y * uvs);
          else uv.push(x * uvs, z * uvs);
        }
      },
      build(map) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.computeBoundingSphere();
        return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, vertexColors: true }));
      },
    };
  }
  // The `only` filter above skips whole triangles; make it skip exactly three vertices.
  const BOX = (() => { const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(); return g; })();
  const ROCK = (() => {
    const g = new THREE.ConeGeometry(0.5, 1, 6, 1).toNonIndexed();
    g.rotateX(PI); g.translate(0, -0.5, 0);
    // Jitter the tip so islands don't all look identical.
    g.computeVertexNormals();
    return g;
  })();

  // Instanced helper.
  function instanced(geo, mat, cap, opts = {}) {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, cap));
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (opts.color !== false) {
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, cap) * 3).fill(1), 3);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    m.frustumCulled = false;
    m.count = 0;
    return m;
  }
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S3 = new THREE.Vector3(), E = new THREE.Euler();
  const setInst = (mesh, i, x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0) => {
    E.set(rx, ry, rz); Q.setFromEuler(E);
    M4.compose(V.set(x, y, z), Q, S3.set(sx, sy, sz));
    mesh.setMatrixAt(i, M4);
  };

  // ---------- Sky, floor, background ----------
  const sky = (() => {
    const g = new THREE.SphereGeometry(380, 20, 12);
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    m.renderOrder = -10;
    scene.add(m);
    return m;
  })();
  function paintSky(W) {
    const top = col(W.sky[0]), bot = col(W.sky[1]);
    const pos = sky.geometry.attributes.position, c = sky.geometry.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      const t = clamp(pos.getY(i) / 380 * 1.4 + 0.25, 0, 1);
      C.copy(bot).lerp(top, t);
      c.setXYZ(i, C.r, C.g, C.b);
    }
    c.needsUpdate = true;
  }
  const floorMat = new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, depthWrite: false });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), floorMat);
  floor.rotation.x = -PI / 2;
  floor.renderOrder = -5;
  scene.add(floor);
  const floor2 = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, depthWrite: false, opacity: 0.6 }));
  floor2.rotation.x = -PI / 2;
  floor2.renderOrder = -4;
  scene.add(floor2);

  // Drifting clouds and distant islands, instanced.
  const cloudGeo = shadedGeo(new THREE.IcosahedronGeometry(1, 0), 0.82);
  const clouds = instanced(cloudGeo, new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xffffff }), 48, { color: false });
  clouds.count = 48;
  scene.add(clouds);
  const cloudData = [];
  const islandTop = instanced(shadedGeo(new THREE.CylinderGeometry(0.5, 0.45, 0.25, 7)), new THREE.MeshBasicMaterial({ vertexColors: true }), 16);
  const islandRock = instanced(shadedGeo(ROCK.clone()), new THREE.MeshBasicMaterial({ vertexColors: true }), 16);
  scene.add(islandTop, islandRock);

  // ---------- Particles ----------
  const PMAX = 900;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(PMAX * 3).fill(-9999), pCol = new Float32Array(PMAX * 3);
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  pGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const points = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.32, map: dotTex, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true }));
  points.frustumCulled = false;
  scene.add(points);
  const parts = [];
  for (let i = 0; i < PMAX; i++) parts.push({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, r: 1, gg: 1, b: 1 });
  let pNext = 0;
  function spawnP(x, y, z, vx, vy, vz, life, hex, g = 12, drag = 1.5) {
    const p = parts[pNext]; pNext = (pNext + 1) % PMAX;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.life = p.max = life; p.g = g; p.drag = drag;
    C.set(hex); p.r = C.r; p.gg = C.g; p.b = C.b;
  }
  function burst(x, y, z, hex, n, speed, up = 0.6, life = 0.8, g = 14) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, e = Math.random() * 2 - 1, s = speed * (0.35 + Math.random() * 0.65);
      const h = Math.sqrt(1 - e * e);
      spawnP(x, y, z, Math.cos(a) * h * s, (e * 0.5 + up) * s, Math.sin(a) * h * s, life * (0.6 + Math.random() * 0.6), hex, g);
    }
  }
  function ring(x, y, z, hex, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU;
      spawnP(x, y, z, Math.cos(a) * speed, 0.4, Math.sin(a) * speed, 0.45, hex, 0, 4);
    }
  }
  function updateParticles(dt) {
    for (let i = 0; i < PMAX; i++) {
      const p = parts[i];
      if (p.life <= 0) { if (pPos[i * 3 + 1] !== -9999) pPos[i * 3 + 1] = -9999; continue; }
      p.life -= dt;
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const f = clamp(p.life / p.max * 1.6, 0, 1);
      pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.life > 0 ? p.y : -9999; pPos[i * 3 + 2] = p.z;
      pCol[i * 3] = p.r * f; pCol[i * 3 + 1] = p.gg * f; pCol[i * 3 + 2] = p.b * f;
    }
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.color.needsUpdate = true;
  }
  // Additive blending makes the faded (darkened) particles vanish gracefully.
  points.material.blending = THREE.AdditiveBlending;

  // ---------- Player model ----------
  const player = new THREE.Group();
  const body = new THREE.Group();
  player.add(body);
  const bodyMat = new THREE.MeshLambertMaterial({ color: 0xffcc33 });
  const trimMat = new THREE.MeshLambertMaterial({ color: 0xff7a1a });
  const darkMat = new THREE.MeshBasicMaterial({ color: 0x1a1d2e });
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.55, 4, 10), bodyMat);
  torso.position.y = 0.82;
  body.add(torso);
  const visor = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.32, 3, 8), darkMat);
  visor.rotation.z = PI / 2; visor.position.set(0, 1.05, 0.36); visor.scale.set(1, 1, 0.7);
  body.add(visor);
  for (const sx of [-0.12, 0.12]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 4), whiteMat);
    eye.position.set(sx, 1.08, 0.47);
    body.add(eye);
  }
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 6), trimMat);
  belly.scale.set(1, 0.9, 0.5); belly.position.set(0, 0.66, 0.28);
  body.add(belly);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 5), trimMat);
  antenna.position.set(0, 1.58, 0);
  body.add(antenna);
  const bobble = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4d6d }));
  bobble.position.set(0, 1.76, 0);
  body.add(bobble);
  const feet = [-0.2, 0.2].map(sx => {
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), trimMat);
    f.scale.set(1, 0.7, 1.4);
    f.position.set(sx, 0.12, 0.04);
    body.add(f);
    return f;
  });
  const hands = [-0.5, 0.5].map(sx => {
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), bodyMat);
    h.position.set(sx, 0.78, 0);
    body.add(h);
    return h;
  });
  scene.add(player);
  function applySkin() {
    const s = SKINS.find(k => k.id === save.skin) || SKINS[0];
    bodyMat.color.set(s.body); trimMat.color.set(s.trim);
    bodyMat.emissive.set(s.shiny ? 0x553a00 : 0x000000);
  }
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  blob.rotation.x = -PI / 2;
  scene.add(blob);

  // Ghost: a see-through copy that replays your best run.
  const ghost = new THREE.Group();
  {
    const gm = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.38, depthWrite: false });
    const t = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.55, 3, 8), gm); t.position.y = 0.82; ghost.add(t);
    const v = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.32, 3, 6), new THREE.MeshBasicMaterial({ color: 0x2a3a6a, transparent: true, opacity: 0.5, depthWrite: false }));
    v.rotation.z = PI / 2; v.position.set(0, 1.05, 0.36); v.scale.set(1, 1, 0.7); ghost.add(v);
  }
  ghost.visible = false;
  scene.add(ghost);

  // ---------- Stage objects ----------
  const stageGroup = new THREE.Group();
  scene.add(stageGroup);
  let stage = null;           // the built stage data
  let W = WORLDS[0];
  let solids = [], movers = [], fades = [], blinks = [], spins = [], lavas = [], winds = [], stars = [], cps = [], goal = null;
  let dyn = null, spinPosts = null, spinBars = null, starMesh = null, flagPoles = null, flags = null, windMesh = null, goalGroup = null;
  let beltMesh = null, lavaMesh = null, signMeshes = [];

  const starGeo = (() => {
    const sh = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.26 : 0.6, a = i / 10 * TAU + PI / 2;
      i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.22, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.07, bevelThickness: 0.08 });
    g.center();
    return g;
  })();
  const dynGeo = shadedGeo(new THREE.BoxGeometry(1, 1, 1), 0.66);
  const postGeo = shadedGeo(new THREE.CylinderGeometry(0.22, 0.3, 1, 8));
  const barGeo = (() => { const g = new THREE.BoxGeometry(1, 0.4, 0.4); return g; })();
  const poleGeo = shadedGeo(new THREE.CylinderGeometry(0.07, 0.07, 2.6, 6));
  const flagGeo = (() => { const g = new THREE.BoxGeometry(1, 0.62, 0.06); g.translate(0.5, 0, 0); return shadedGeo(g, 0.75); })();
  const windGeo = new THREE.BoxGeometry(1, 1, 1);

  function disposeStage() {
    stageGroup.traverse(o => {
      if (o.geometry && ![dynGeo, postGeo, barGeo, poleGeo, flagGeo, starGeo, windGeo].includes(o.geometry)) o.geometry.dispose();
      if (o.material && o.userData.ownMat) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.map?.dispose(); m.dispose(); }); }
    });
    stageGroup.clear();
    signMeshes = [];
  }

  // Seeded random for decoration.
  function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

  // World-specific decoration built from primitives, merged into the static batch.
  const decoParts = {
    tree: [[new THREE.CylinderGeometry(0.12, 0.16, 0.9, 5), 0, 0.45, 0, '#8a5a35'], [new THREE.ConeGeometry(0.7, 1.4, 6), 0, 1.5, 0, '#3fae4a'], [new THREE.ConeGeometry(0.5, 1, 6), 0, 2.2, 0, '#5cc95a']],
    lolly: [[new THREE.CylinderGeometry(0.07, 0.07, 1.4, 5), 0, 0.7, 0, '#ffffff'], [new THREE.SphereGeometry(0.5, 8, 6), 0, 1.6, 0, '#ff6fa8'], [new THREE.TorusGeometry(0.32, 0.08, 4, 10), 0, 1.6, 0.42, '#ffe680']],
    pine: [[new THREE.CylinderGeometry(0.12, 0.16, 0.6, 5), 0, 0.3, 0, '#7a5a40'], [new THREE.ConeGeometry(0.75, 1.3, 6), 0, 1.1, 0, '#3f8f7a'], [new THREE.ConeGeometry(0.55, 0.9, 6), 0, 1.75, 0, '#f4fbff']],
    crystal: [[new THREE.OctahedronGeometry(0.45, 0), 0, 0.7, 0, '#ff8a3d'], [new THREE.OctahedronGeometry(0.3, 0), 0.4, 0.4, 0.2, '#ffd23d']],
    spike: [[new THREE.OctahedronGeometry(0.5, 0), 0, 0.9, 0, '#ffe14d'], [new THREE.ConeGeometry(0.3, 1.2, 5), -0.4, 0.6, 0.1, '#a77bff']],
  };
  const decoForWorld = ['tree', 'lolly', 'pine', 'crystal', 'spike'];
  for (const k in decoParts) decoParts[k] = decoParts[k].map(([g, x, y, z, c]) => { const ng = g.toNonIndexed(); ng.computeVertexNormals(); return [ng, x, y, z, col(c)]; });

  function buildStage(idx) {
    disposeStage();
    stage = STAGE_LIST[idx].build();
    W = WORLDS[stage.w];
    const rand = rng(idx * 7919 + 17);
    solids = []; movers = []; fades = []; blinks = []; spins = []; lavas = []; winds = []; stars = []; cps = []; goal = null;

    const topC = col(W.top), sideC = col(W.side);
    const iceTop = col('#d8f2ff'), iceSide = col('#7fb6e6'), stoneTop = col('#c9b49a'), stoneSide = col('#6b5a6e');
    const beltSide = col('#2b2f40'), wood = col('#a8703e'), woodDark = col('#6e4524');
    const tops = Batch(), sides = Batch(), belts = Batch(), lavaB = Batch();
    const deco = decoParts[decoForWorld[stage.w]];

    for (const e of stage.els) {
      if (e.t === 'solid') {
        const s = { ...e, on: true };
        solids.push(s);
        const k = e.kind;
        const tc = k === 'ice' ? iceTop : k === 'stone' ? stoneTop : topC;
        const sc = k === 'ice' ? iceSide : k === 'stone' ? stoneSide : k === 'belt' ? beltSide : sideC;
        const yTop = e.y + e.h / 2, yBot = e.y - e.h / 2;
        if (k === 'belt') {
          const speed = Math.hypot(e.bv[0], e.bv[1]);
          const ax = Math.abs(e.bv[0]) > Math.abs(e.bv[1]);
          // UVs run along the belt so one scrolling offset animates every belt at its own speed.
          const sign = ax ? Math.sign(e.bv[0]) : Math.sign(e.bv[1]);
          const k2 = 0.5 / speed * 1.0;
          const p = BOX.attributes.position;
          for (let i = 0; i < p.count; i += 3) {
            // top face only
            if (BOX.attributes.normal.getY(i) < 0.5) continue;
            for (let j = 0; j < 3; j++) {
              const x = e.x + p.getX(i + j) * e.w, z = e.z + p.getZ(i + j) * e.d;
              belts.pos.push(x, yTop + 0.001, z);
              belts.colr.push(1, 1, 1);
              const along = (ax ? x : z) * sign, across = ax ? (z - e.z) / e.d + 0.5 : (x - e.x) / e.w + 0.5;
              belts.uv.push(across * (ax ? Math.max(1, Math.round(e.d / 2)) : Math.max(1, Math.round(e.w / 2))), -along * k2 * speed * 0.5 / 0.5 * (1 / speed) * speed / speed * 0 + -along * 0.5);
            }
          }
          s.beltScale = 1;
          sides.add(BOX, e.x, e.y, e.z, e.w, e.h, e.d, sc, { only: n => n.y < 0.5, aoBottom: yBot + 0.4 });
        } else {
          const lip = Math.min(0.35, e.h * 0.4);
          const tile = { x0: e.x - e.w / 2, z0: e.z - e.d / 2, w: e.w, d: e.d, nx: Math.max(1, Math.round(e.w / 2)), nz: Math.max(1, Math.round(e.d / 2)) };
          tops.add(BOX, e.x, yTop - lip / 2, e.z, e.w, lip, e.d, tc, { only: n => n.y > 0.5, tile });
          const lipC = tc.clone().multiplyScalar(0.86);
          tops.add(BOX, e.x, yTop - lip / 2, e.z, e.w, lip, e.d, lipC, { only: n => Math.abs(n.y) < 0.5, uvScale: 0.5 });
          sides.add(BOX, e.x, e.y - lip / 2, e.z, e.w, e.h - lip, e.d, sc, { only: n => n.y < 0.5, aoBottom: yBot + 0.35 });
        }
        // Floating-island rock under bigger platforms.
        const m = Math.min(e.w, e.d);
        if (m >= 2.4 && k !== 'belt') {
          const rx = e.w * 0.92, rz = e.d * 0.92, rh = clamp(m * (0.7 + rand() * 0.5), 1.5, 7);
          sides.add(ROCK, e.x, yBot + 0.02, e.z, rx, rh, rz, sc.clone().multiplyScalar(0.85));
        }
        // Decor on the corners of big platforms (never in the middle where you run).
        if (e.w >= 6 && e.d >= 6 && k !== 'belt' && rand() < 0.85) {
          const n = 1 + (rand() < 0.5 ? 1 : 0);
          for (let i = 0; i < n; i++) {
            const cx = e.x + (rand() < 0.5 ? -1 : 1) * (e.w / 2 - 0.8), cz = e.z + (rand() < 0.5 ? -1 : 1) * (e.d / 2 - 0.8);
            const sc2 = 0.8 + rand() * 0.5;
            for (const [g, dx, dy, dz, c] of deco) sides.add(g, cx + dx * sc2, yTop + dy * sc2, cz + dz * sc2, sc2, sc2, sc2, c);
            s.deco = s.deco || [];
            s.deco.push([cx, cz]);
          }
        }
      } else if (e.t === 'move' || e.t === 'fade' || e.t === 'blink' || e.t === 'pad') {
        const s = { ...e, on: true, bx: e.x, by: e.y, bz: e.z, dx: 0, dy: 0, dz: 0, state: 0, timer: 0 };
        solids.push(s);
        if (e.t === 'move') movers.push(s);
        if (e.t === 'fade') fades.push(s);
        if (e.t === 'blink') blinks.push(s);
      } else if (e.t === 'spin') spins.push({ ...e, ang: e.phase || 0 });
      else if (e.t === 'lava') {
        lavas.push(e);
        lavaB.add(BOX, e.x, e.y, e.z, e.w, e.h, e.d, col('#ffffff'), { only: n => n.y > 0.5, uvScale: 0.25 });
      } else if (e.t === 'wind') winds.push({ ...e, acc: 0 });
      else if (e.t === 'star') stars.push({ ...e, got: false, had: false, i: stars.length });
      else if (e.t === 'cp') cps.push({ ...e, on: false, wave: 0 });
      else if (e.t === 'goal') goal = e;
      else if (e.t === 'sign') {
        sides.add(BOX, e.x, e.y + 0.6, e.z, 0.16, 1.2, 0.16, wood);
        const board = makeSign(e.text);
        board.position.set(e.x, e.y + 1.45, e.z);
        stageGroup.add(board);
        signMeshes.push(board);
      }
    }
    const add = (mesh, order) => { mesh.userData.ownMat = true; if (order) mesh.renderOrder = order; stageGroup.add(mesh); return mesh; };
    add(tops.build(topTex));
    add(sides.build(sideTex));
    beltMesh = belts.pos.length ? add(belts.build(beltTex.clone())) : null;
    if (beltMesh) { beltMesh.material.map.needsUpdate = true; beltMesh.material.map.wrapS = beltMesh.material.map.wrapT = THREE.RepeatWrapping; }
    lavaMesh = lavas.length ? add(lavaB.build(lavaTex)) : null;
    if (lavaMesh) lavaMesh.userData.ownMat = false;
    void woodDark;

    // Dynamic boxes: moving, crumbling, blinking and bounce tiles share one instanced mesh.
    const dynList = solids.filter(s => s.t !== 'solid');
    dyn = instanced(dynGeo, new THREE.MeshBasicMaterial({ map: panelTex, vertexColors: true }), dynList.length);
    dyn.count = dynList.length;
    dynList.forEach((s, i) => {
      s.inst = i;
      s.color = col(s.t === 'move' ? W.accent : s.t === 'fade' ? '#e0a060' : s.t === 'blink' ? '#ffffff' : '#ff5fa8');
      dyn.setColorAt(i, s.color);
    });
    stageGroup.add(dyn);

    spinPosts = instanced(postGeo, new THREE.MeshBasicMaterial({ vertexColors: true, color: 0x5a6078 }), spins.length, { color: false });
    const barsN = spins.reduce((a, s) => a + s.arms, 0);
    spinBars = instanced(barGeo, new THREE.MeshLambertMaterial({ map: stripeTex, emissive: 0x401018 }), barsN, { color: false });
    stageGroup.add(spinPosts, spinBars);

    starMesh = instanced(starGeo, new THREE.MeshLambertMaterial({ color: 0xffd23d, emissive: 0x8a5a00 }), 3);
    stageGroup.add(starMesh);
    flagPoles = instanced(poleGeo, new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xeeeeee }), cps.length, { color: false });
    flags = instanced(flagGeo, new THREE.MeshBasicMaterial({ vertexColors: true }), cps.length);
    stageGroup.add(flagPoles, flags);
    cps.forEach((c, i) => { flags.setColorAt(i, col('#c9ccd6')); });

    windMesh = instanced(windGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, depthWrite: false }), winds.length, { color: false });
    windMesh.count = winds.length;
    winds.forEach((w, i) => setInst(windMesh, i, w.x, w.y, w.z, w.w, w.h, w.d));
    windMesh.instanceMatrix.needsUpdate = true;
    stageGroup.add(windMesh);

    // Goal arch with a light beam.
    goalGroup = new THREE.Group();
    const arch = new THREE.Mesh(new THREE.TorusGeometry(2, 0.28, 8, 28, PI), new THREE.MeshLambertMaterial({ color: 0xffd23d, emissive: 0x7a4a00 }));
    arch.userData.ownMat = true;
    goalGroup.add(arch);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 7, 20, 1, true), new THREE.MeshBasicMaterial({ map: beamTex, color: col(W.accent), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, opacity: 0.6 }));
    beam.position.y = 3.5; beam.rotation.x = PI;
    beam.userData.ownMat = true;
    goalGroup.add(beam);
    const padG = new THREE.Mesh(new THREE.CylinderGeometry(2, 2.1, 0.16, 24), new THREE.MeshBasicMaterial({ color: col(W.accent) }));
    padG.position.y = 0.08; padG.userData.ownMat = true;
    goalGroup.add(padG);
    goalGroup.position.set(goal.x, goal.y, goal.z);
    stageGroup.add(goalGroup);

    // World look.
    paintSky(W);
    scene.fog.color.set(W.fog);
    const lava = W.floor === 'lava';
    floorMat.map = lava ? lavaTex : cloudTex;
    floorMat.transparent = !lava;
    floorMat.color.set(lava ? 0xffffff : 0xffffff);
    floorMat.fog = !lava;
    floorMat.needsUpdate = true;
    floor.position.y = lava ? stage.lavaY : stage.killY + 6;
    floor2.visible = !lava;
    floor2.position.y = stage.killY + 9;
    scene.fog.near = lava ? 40 : 45;

    // Distant islands and clouds around the course.
    const zs = stage.els.map(e => e.z), zMin = Math.min(...zs), zMax = Math.max(...zs);
    const ys = stage.els.filter(e => e.y !== undefined).map(e => e.y), yMid = (Math.min(...ys) + Math.max(...ys)) / 2;
    islandTop.count = islandRock.count = 14;
    for (let i = 0; i < 14; i++) {
      const side = i % 2 ? 1 : -1, x = side * (35 + rand() * 50), z = zMin - 20 + rand() * (zMax - zMin + 60), y = yMid - 10 + rand() * 24, s = 6 + rand() * 12;
      setInst(islandTop, i, x, y, z, s, s * 0.6, s);
      islandTop.setColorAt(i, col(i % 3 === 0 ? W.side : W.top).lerp(col(W.fog), 0.35));
      setInst(islandRock, i, x, y - 0.1 * s, z, s * 0.95, s * 0.9, s * 0.95, rand() * TAU);
      islandRock.setColorAt(i, col(W.side).lerp(col(W.fog), 0.45));
    }
    islandTop.instanceMatrix.needsUpdate = islandRock.instanceMatrix.needsUpdate = true;
    islandTop.instanceColor.needsUpdate = islandRock.instanceColor.needsUpdate = true;
    cloudData.length = 0;
    for (let i = 0; i < 48; i++) {
      const side = rand() < 0.5 ? -1 : 1;
      cloudData.push({ x: side * (12 + rand() * 80), y: yMid - 16 + rand() * 30, z: zMin - 30 + rand() * (zMax - zMin + 80), s: 2 + rand() * 4, v: 0.4 + rand() * 0.8 });
    }
    clouds.material.color.set(stage.w === 4 ? 0x9a92d8 : stage.w === 3 ? 0xffe2cc : 0xffffff);
  }

  function makeSign(text) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#d9a066'); grd.addColorStop(1, '#a8703e');
    g.fillStyle = '#6e4524'; g.beginPath(); g.roundRect(0, 0, 512, 256, 28); g.fill();
    g.fillStyle = grd; g.beginPath(); g.roundRect(10, 10, 492, 236, 22); g.fill();
    g.strokeStyle = 'rgba(110,69,36,.35)'; g.lineWidth = 3;
    for (const y of [70, 130, 190]) { g.beginPath(); g.moveTo(20, y); g.lineTo(492, y); g.stroke(); }
    g.fillStyle = '#3b2310'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '800 42px system-ui, sans-serif';
    const words = text.split(' '), lines = [];
    let line = '';
    for (const w of words) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > 450 && line) { lines.push(line); line = w; } else line = t; }
    lines.push(line);
    const lh = 50, y0 = 128 - (lines.length - 1) * lh / 2;
    lines.forEach((l, i) => g.fillText(l, 256, y0 + i * lh));
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const edge = new THREE.MeshBasicMaterial({ color: 0x8a5a30 });
    const face = new THREE.MeshBasicMaterial({ map: tex });
    const m = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.3, 0.12), [edge, edge, edge, edge, face, face]);
    // Face the player as they arrive (they run towards +z, the camera looks along +z).
    m.rotation.y = PI;
    m.userData.ownMat = true;
    return m;
  }

  // ---------- Game state ----------
  let state = 'menu';        // menu | playing | dead | done | paused
  let stageIdx = 0;
  const P = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ground: null, coyote: 0, jumpBuf: 0, airJumps: 0, jumping: false, knock: 0, yaw: 0, landT: 0, squash: 0, runPhase: 0 };
  let spawn = { x: 0, y: 0, z: 0, yaw: 0 };
  let camYaw = 0, camPitch = 0.38, camDist = 8;
  const camT = new THREE.Vector3();
  let clock = 0, stageTime = 0, timing = false, deaths = 0, runMask = 0, chainTotal = 0, deadT = 0, shake = 0;
  let recording = [], recAcc = 0, ghostData = null, ghostLen = 0;
  let freshPress = false, jumpHeld = false;
  const keys = {};
  let stick = { x: 0, y: 0 };

  function resetStageObjects() {
    for (const f of fades) { f.state = 0; f.timer = 0; f.on = true; }
    for (const s of stars) s.got = false;
  }
  function placeAtSpawn() {
    P.x = spawn.x; P.y = spawn.y + 0.05; P.z = spawn.z;
    P.vx = P.vy = P.vz = 0; P.ground = null; P.coyote = 0; P.jumpBuf = 0; P.jumping = false; P.knock = 0;
    P.airJumps = hasDJ() ? 1 : 0;
    P.yaw = spawn.yaw;
    camYaw = spawn.yaw; camPitch = 0.38;
    camT.set(P.x, P.y + 1.4, P.z);
    player.visible = true;
  }

  function startStage(idx, chained = false) {
    stageIdx = idx;
    buildStage(idx);
    const start = stage.els[0];
    spawn = { x: start.x, y: start.y + start.h / 2, z: start.z - start.d / 2 + 2, yaw: 0 };
    deaths = 0; runMask = 0; stageTime = 0; timing = false; clock = 0;
    if (!chained) chainTotal = 0;
    recording = []; recAcc = 0;
    ghostData = save.ghost ? loadGhost(stage.id) : null;
    ghostLen = ghostData ? ghostData.length / 4 : 0;
    ghost.visible = false;
    const rec = stageRec(stage.id);
    for (const s of stars) s.had = !!(rec && rec.mask & (1 << s.i));
    resetStageObjects();
    placeAtSpawn();
    ui.hide();
    $('so-hud').hidden = false;
    $('s-stage').textContent = stage.id;
    $('so-sname').textContent = `${stage.id} · ${stage.name}`;
    state = 'playing';
    banner(stage.name, `${W.name} · Stage ${stage.s + 1}`, 1800);
    hint(stage.w === 0 && stage.s === 0 ? 'WASD to run · Space to jump · mouse or arrows to look' : stage.w === 1 && stage.s === 0 ? 'New: press Space again in the air to double jump!' : '');
    updateHud(true);
    lastHud = '';
    musicT = 0; step = 0;
    last = performance.now();
  }

  let bannerTimer = 0;
  function banner(title, sub, ms) {
    const el = $('so-banner');
    el.querySelector('b').textContent = title;
    el.querySelector('small').textContent = sub || '';
    el.classList.add('on');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => el.classList.remove('on'), ms);
  }
  let hintTimer = 0;
  function hint(text) {
    const el = $('so-hint');
    el.hidden = !text;
    el.textContent = text;
    clearTimeout(hintTimer);
    if (text) hintTimer = setTimeout(() => { el.hidden = true; }, 7000);
  }
  function flash(op = 0.6, ms = 220) {
    const el = $('so-flash');
    el.style.transition = 'none'; el.style.opacity = op;
    requestAnimationFrame(() => { el.style.transition = `opacity ${ms}ms`; el.style.opacity = 0; });
  }

  // ---------- Sound ----------
  const tone = o => Arcade.tone(o);
  const sfx = {
    jump: () => tone({ freq: 330, to: 620, dur: 0.12, type: 'triangle', vol: 0.05 }),
    dj: () => { tone({ freq: 520, to: 980, dur: 0.14, type: 'triangle', vol: 0.05 }); tone({ freq: 780, to: 1300, dur: 0.1, type: 'sine', vol: 0.03, delay: 0.04 }); },
    land: () => tone({ freq: 140, to: 80, dur: 0.06, type: 'sine', vol: 0.04 }),
    bounce: () => { tone({ freq: 200, to: 900, dur: 0.25, type: 'sine', vol: 0.07 }); tone({ freq: 400, to: 1200, dur: 0.18, type: 'triangle', vol: 0.03, delay: 0.05 }); },
    star: () => { [880, 1175, 1568].forEach((f, i) => tone({ freq: f, dur: 0.14, type: 'triangle', vol: 0.05, delay: i * 0.06 })); },
    cp: () => { tone({ freq: 523, to: 784, dur: 0.18, type: 'triangle', vol: 0.06 }); tone({ freq: 784, to: 1046, dur: 0.25, type: 'triangle', vol: 0.05, delay: 0.12 }); },
    die: () => { tone({ freq: 420, to: 60, dur: 0.45, type: 'sawtooth', vol: 0.06 }); tone({ freq: 90, to: 40, dur: 0.3, type: 'square', vol: 0.04, delay: 0.05 }); },
    sizzle: () => tone({ freq: 900, to: 200, dur: 0.35, type: 'sawtooth', vol: 0.05 }),
    bonk: () => tone({ freq: 220, to: 110, dur: 0.12, type: 'square', vol: 0.06 }),
    crumble: () => tone({ freq: 180, to: 120, dur: 0.1, type: 'square', vol: 0.025 }),
    win: () => { [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, to: f * 1.01, dur: 0.3, type: 'triangle', vol: 0.06, delay: i * 0.1 })); },
    thunder: () => tone({ freq: 70, to: 30, dur: 0.9, type: 'sawtooth', vol: 0.05 }),
  };
  let musicT = 0, step = 0;
  function music(dt) {
    const dur = 60 / W.bpm / 2;
    musicT += dt;
    while (musicT >= dur) {
      musicT -= dur;
      step = (step + 1) % 32;
      const root = W.root, sc = W.scale;
      if (step % 4 === 0) tone({ freq: root * (step % 16 === 8 ? 1.5 : 1) / 2, dur: dur * 1.8, type: 'triangle', vol: 0.03 });
      if (step % 2 === 0 || step % 8 === 7) {
        const n = sc[(step * 3 + (step >> 3)) % sc.length];
        tone({ freq: root * 2 ** ((n + (step % 16 >= 8 ? 7 : 0)) / 12), dur: dur * 0.8, type: 'sine', vol: 0.016 });
      }
      if (step % 8 === 4) tone({ freq: 2000, to: 1500, dur: 0.03, type: 'square', vol: 0.006 });
    }
  }

  // ---------- Input ----------
  const MOVE_KEYS = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1 };
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.code === 'KeyP' || (e.code === 'Escape' && !document.pointerLockElement)) {
      if (state === 'playing' || state === 'dead') pause(); else if (state === 'paused') resume();
      return;
    }
    if (state !== 'playing' && state !== 'dead') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.code === 'Space') {
      if (!e.repeat) { P.jumpBuf = 0.14; freshPress = true; startTimer(); }
      jumpHeld = true;
    }
    if (MOVE_KEYS[e.code]) startTimer();
    if (e.code === 'KeyR' && !e.repeat && !race) startStage(stageIdx, false);
    if (e.code === 'KeyG' && !e.repeat) { save.ghost = !save.ghost; persist(); if (save.ghost && !ghostData) { ghostData = loadGhost(stage.id); ghostLen = ghostData ? ghostData.length / 4 : 0; } hint(save.ghost ? 'Ghost on' : 'Ghost off'); }
    keys[e.code] = true;
  });
  addEventListener('keyup', e => {
    keys[e.code] = false;
    if (e.code === 'Space') jumpHeld = false;
  });
  function startTimer() { if (state === 'playing' && !timing && !race) timing = true; }
  Arcade.onBlur(() => { if (state === 'playing') pause(); for (const k in keys) keys[k] = false; jumpHeld = false; stick.x = stick.y = 0; });

  // Mouse: click to lock the pointer for mouse-look; dragging also works without the lock.
  const canvas = renderer.domElement;
  let dragging = false, lastMX = 0, lastMY = 0;
  const sens = () => 0.0032 * (save.sens || 1);
  canvas.addEventListener('mousedown', e => {
    if (state !== 'playing' && state !== 'dead') return;
    dragging = true; lastMX = e.clientX; lastMY = e.clientY;
    if (!document.pointerLockElement && canvas.requestPointerLock) {
      try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch {}
    }
  });
  addEventListener('mouseup', () => { dragging = false; });
  addEventListener('mousemove', e => {
    if (state !== 'playing' && state !== 'dead') return;
    if (document.pointerLockElement === canvas) { orbit(e.movementX, e.movementY); return; }
    if (!dragging) return;
    orbit(e.clientX - lastMX, e.clientY - lastMY);
    lastMX = e.clientX; lastMY = e.clientY;
  });
  document.addEventListener('pointerlockchange', () => view.classList.toggle('locked', document.pointerLockElement === canvas));
  function orbit(dx, dy) {
    camYaw -= dx * sens();
    camPitch = clamp(camPitch + dy * sens(), -0.2, 1.25);
  }
  canvas.addEventListener('wheel', e => { e.preventDefault(); camDist = clamp(camDist + Math.sign(e.deltaY) * 0.8, 4.5, 13); }, { passive: false });

  // Touch: left half is a joystick, right half turns the camera, the button jumps.
  const touches = new Map();
  canvas.addEventListener('touchstart', e => {
    for (const t of e.changedTouches) {
      const r = canvas.getBoundingClientRect();
      touches.set(t.identifier, { kind: t.clientX - r.left < r.width / 2 ? 'stick' : 'cam', x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY });
    }
    startTimer();
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('touchmove', e => {
    for (const t of e.changedTouches) {
      const o = touches.get(t.identifier);
      if (!o) continue;
      if (o.kind === 'cam') orbit((t.clientX - o.x) * 1.4, (t.clientY - o.y) * 1.4);
      o.x = t.clientX; o.y = t.clientY;
      if (o.kind === 'stick') { stick.x = clamp((o.x - o.x0) / 50, -1, 1); stick.y = clamp((o.y - o.y0) / 50, -1, 1); }
    }
    e.preventDefault();
  }, { passive: false });
  const endTouch = e => {
    for (const t of e.changedTouches) {
      const o = touches.get(t.identifier);
      if (o?.kind === 'stick') stick.x = stick.y = 0;
      touches.delete(t.identifier);
    }
  };
  canvas.addEventListener('touchend', endTouch);
  canvas.addEventListener('touchcancel', endTouch);
  {
    const b = $('t-jump');
    b.addEventListener('pointerdown', e => { e.preventDefault(); P.jumpBuf = 0.14; freshPress = true; jumpHeld = true; startTimer(); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => { jumpHeld = false; });
  }

  // ---------- Physics ----------
  const { G, FALL, JUMP, DJ, SPEED, BOUNCE, TERMINAL, HX, HY } = PHYS;
  const EPS = 1e-4;
  const overlaps = (s, x, y, z) => s.on &&
    x + HX > s.x - s.w / 2 + EPS && x - HX < s.x + s.w / 2 - EPS &&
    y + HY > s.y - s.h / 2 + EPS && y < s.y + s.h / 2 - EPS &&
    z + HX > s.z - s.d / 2 + EPS && z - HX < s.z + s.d / 2 - EPS;

  function updateObjects(dt) {
    for (const m of movers) {
      const t = (1 - Math.cos(TAU * (clock / m.period + m.phase))) / 2;
      const nx = m.bx + m.off[0] * t, ny = m.by + m.off[1] * t, nz = m.bz + m.off[2] * t;
      m.dx = nx - m.x; m.dy = ny - m.y; m.dz = nz - m.z;
      m.x = nx; m.y = ny; m.z = nz;
    }
    for (const b of blinks) {
      const ph = (clock / b.period + b.phase) % 1;
      const was = b.on;
      b.on = ph < 0.62;
      b.warn = ph > 0.47 && ph < 0.62;
      if (was && !b.on && P.ground === b) P.ground = null;
    }
    for (const f of fades) {
      if (f.state === 1) { f.timer -= dt; if (f.timer <= 0) { f.state = 2; f.timer = 2.2; f.on = false; burst(f.x, f.y, f.z, '#e0a060', 14, 4, 0.2, 0.6); } }
      else if (f.state === 2) { f.timer -= dt; if (f.timer <= 0 && !overlaps({ ...f, on: true }, P.x, P.y, P.z)) { f.state = 0; f.on = true; } }
    }
    for (const s of spins) s.ang += s.speed * dt;
  }

  function moveAxis(axis, amt) {
    if (!amt) return;
    P[axis] += amt;
    for (const s of solids) {
      if (!overlaps(s, P.x, P.y, P.z)) continue;
      if (axis === 'y') {
        if (amt < 0) { P.y = s.y + s.h / 2; land(s); }
        else { P.y = s.y - s.h / 2 - HY; if (P.vy > 0) P.vy = 0; }
      } else {
        // Step up small ledges instead of stopping dead.
        const topY = s.y + s.h / 2;
        if (topY - P.y <= 0.36 && topY - P.y > 0 && !solids.some(o => o !== s && overlaps(o, P.x, topY + 0.01, P.z))) { P.y = topY; continue; }
        const half = axis === 'x' ? s.w / 2 : s.d / 2;
        const c = axis === 'x' ? s.x : s.z;
        P[axis] = amt > 0 ? c - half - HX : c + half + HX;
        if (axis === 'x') P.vx = 0; else P.vz = 0;
      }
    }
  }
  function land(s) {
    const wasAir = !P.ground && P.vy < -6;
    P.ground = s;
    if (s.t === 'pad') {
      P.vy = BOUNCE; P.ground = null; P.jumping = false; P.airJumps = hasDJ() ? 1 : 0; P.coyote = 0;
      P.squash = 0.5;
      s.pop = 0.3;
      sfx.bounce();
      ring(P.x, P.y + 0.1, P.z, '#ff9fd0', 18, 7);
      return;
    }
    if (wasAir) {
      P.squash = clamp(-P.vy / 40, 0.12, 0.45);
      sfx.land();
      for (let i = 0; i < 8; i++) spawnP(P.x, P.y + 0.05, P.z, (Math.random() - 0.5) * 5, 0.5 + Math.random(), (Math.random() - 0.5) * 5, 0.4, '#ffffff', 4, 4);
    }
    P.vy = 0;
    P.jumping = false;
    if (s.t === 'fade' && s.state === 0) { s.state = 1; s.timer = 0.55; sfx.crumble(); }
  }
  // Pushes the player out of a platform that moved into them.
  function depenetrate() {
    for (const s of movers) {
      if (!overlaps(s, P.x, P.y, P.z)) continue;
      const top = s.y + s.h / 2;
      const pen = [
        [top - P.y, 'up'], [P.y + HY - (s.y - s.h / 2), 'down'],
        [P.x + HX - (s.x - s.w / 2), '-x'], [s.x + s.w / 2 - (P.x - HX), '+x'],
        [P.z + HX - (s.z - s.d / 2), '-z'], [s.z + s.d / 2 - (P.z - HX), '+z'],
      ].sort((a, b) => a[0] - b[0])[0];
      if (pen[1] === 'up') { P.y = top; P.vy = Math.max(0, P.vy); P.ground = s; }
      else if (pen[1] === 'down') P.y -= pen[0];
      else if (pen[1] === '-x') P.x -= pen[0]; else if (pen[1] === '+x') P.x += pen[0];
      else if (pen[1] === '-z') P.z -= pen[0]; else P.z += pen[0];
    }
  }

  function inputDir() {
    let f = 0, r = 0;
    if (keys.KeyW) f += 1; if (keys.KeyS) f -= 1;
    if (keys.KeyD) r += 1; if (keys.KeyA) r -= 1;
    f -= stick.y; r += stick.x;
    const len = Math.hypot(f, r);
    if (len > 1) { f /= len; r /= len; }
    // forward = (sin yaw, cos yaw); right = (-cos yaw, sin yaw)
    const sy = Math.sin(camYaw), cy = Math.cos(camYaw);
    return { x: f * sy - r * cy, z: f * cy + r * sy, mag: Math.min(1, len) };
  }

  function physicsStep(dt) {
    clock += dt;
    updateObjects(dt);
    if (state !== 'playing') return;
    // Ride whatever you are standing on.
    if (P.ground && P.ground.t === 'move') { P.x += P.ground.dx; P.y += P.ground.dy; P.z += P.ground.dz; }
    depenetrate();
    const g0 = P.ground;
    if (g0 && !g0.on) P.ground = null;
    // Still standing? Check just below the feet.
    if (P.ground && !overlaps(P.ground, P.x, P.y - 0.05, P.z)) P.ground = null;
    const grounded = !!P.ground;
    if (grounded) { P.coyote = 0.11; P.airJumps = hasDJ() ? 1 : 0; }
    else P.coyote -= dt;

    // Run.
    const inp = inputDir();
    const kind = grounded ? (P.ground.kind || P.ground.t) : 'air';
    const ice = kind === 'ice';
    const tx = inp.x * SPEED, tz = inp.z * SPEED;
    let accel;
    if (grounded) accel = inp.mag > 0.05 ? (ice ? 9 : 70) : (ice ? 1.8 : 60);
    else accel = P.knock > 0 ? 5 : (inp.mag > 0.05 ? 34 : 7);
    const dvx = tx - P.vx, dvz = tz - P.vz, dl = Math.hypot(dvx, dvz), mx = accel * dt;
    if (dl > mx) { P.vx += dvx / dl * mx; P.vz += dvz / dl * mx; } else { P.vx = tx; P.vz = tz; }
    if (inp.mag > 0.1) {
      const want = Math.atan2(inp.x, inp.z);
      let d = want - P.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      P.yaw += d * Math.min(1, dt * 14);
    }
    P.knock = Math.max(0, P.knock - dt);

    // Jump: buffered presses, coyote time, then the double jump.
    if (P.jumpBuf > 0) {
      if (P.coyote > 0) {
        P.vy = JUMP; P.jumping = true; P.coyote = 0; P.jumpBuf = 0; P.ground = null; P.squash = -0.3;
        sfx.jump();
        for (let i = 0; i < 6; i++) spawnP(P.x, P.y + 0.05, P.z, (Math.random() - 0.5) * 3, 0.5, (Math.random() - 0.5) * 3, 0.35, '#ffffff', 2, 4);
      } else if (freshPress && P.airJumps > 0) {
        P.vy = DJ; P.jumping = true; P.airJumps--; P.jumpBuf = 0; P.squash = -0.35;
        sfx.dj();
        ring(P.x, P.y + 0.2, P.z, '#bff4ff', 16, 5);
      }
    }
    freshPress = false;
    P.jumpBuf = Math.max(0, P.jumpBuf - dt);

    // Wind and updrafts.
    let wx = 0, wz = 0;
    for (const w of winds) {
      if (Math.abs(P.x - w.x) < w.w / 2 && Math.abs(P.z - w.z) < w.d / 2 && P.y + 0.5 > w.y - w.h / 2 && P.y < w.y + w.h / 2) {
        wx += w.v[0]; wz += w.v[2];
        if (w.v[1]) { P.vy = Math.min(P.vy + w.v[1] * dt, 11); P.ground = null; P.jumping = false; }
      }
    }
    // Gravity: heavier when falling, and a short hop if you let go of jump early.
    let g = G * (P.vy < 0 ? FALL : 1);
    if (P.jumping && P.vy > 0 && !jumpHeld) g *= 2.3;
    if (!P.ground) P.vy = Math.max(TERMINAL, P.vy - g * dt);
    else P.vy = Math.min(P.vy, 0) - G * dt;

    // Belts carry you.
    let bx = 0, bz = 0;
    if (P.ground && P.ground.kind === 'belt') { bx = P.ground.bv[0]; bz = P.ground.bv[1]; }

    const wasGround = P.ground;
    P.ground = null;
    moveAxis('x', (P.vx + bx + wx) * dt);
    moveAxis('z', (P.vz + bz + wz) * dt);
    moveAxis('y', P.vy * dt);
    if (!P.ground && wasGround && P.vy <= 0 && !P.jumping) {
      // Walked off: keep coyote time ticking from here.
    }

    // Spinners.
    for (const s of spins) {
      if (P.y > s.y + 0.2 || P.y + HY < s.y - 0.2) continue;
      const rx = P.x - s.x, rz = P.z - s.z;
      for (let k = 0; k < s.arms; k++) {
        const a = s.ang + k * PI / s.arms, ca = Math.cos(a), sa = Math.sin(a);
        const along = rx * ca + rz * sa, perp = -rx * sa + rz * ca;
        if (Math.abs(along) > s.len + HX * 0.7 || Math.abs(perp) > 0.2 + HX) continue;
        const dir = Math.sign(along * s.speed) || 1;
        const push = Math.max(9, Math.abs(along * s.speed) * 1.4);
        const px = -sa * dir, pz = ca * dir;
        P.vx = px * push; P.vz = pz * push; P.vy = Math.max(P.vy, 7.5);
        P.x += px * (0.2 + HX - Math.abs(perp) + 0.05) * Math.sign(perp * dir || 1);
        P.z += pz * (0.2 + HX - Math.abs(perp) + 0.05) * Math.sign(perp * dir || 1);
        P.knock = 0.45; P.ground = null; P.jumping = false;
        shake = Math.max(shake, 0.35);
        sfx.bonk();
        burst(P.x, P.y + 1, P.z, '#ffffff', 10, 4);
        break;
      }
    }

    // Hazards.
    for (const l of lavas) {
      if (Math.abs(P.x - l.x) < l.w / 2 + HX - 0.15 && Math.abs(P.z - l.z) < l.d / 2 + HX - 0.15 && P.y < l.y + l.h / 2 + 0.03 && P.y + HY > l.y - l.h / 2) return die('lava');
    }
    if (stage.lavaY !== null && P.y < stage.lavaY + 0.2) return die('lava');
    if (P.y < stage.killY) return die('fell');

    // Checkpoints, stars, goal.
    for (const c of cps) {
      if (!c.on && Math.hypot(P.x - c.x, P.z - c.z) < 1.7 && P.y > c.y - 0.5 && P.y < c.y + 2.5) {
        for (const o of cps) o.on = false;
        c.on = true; c.wave = 1;
        spawn = { x: c.x, y: c.y, z: c.z, yaw: camYaw };
        sfx.cp();
        burst(c.x, c.y + 2.4, c.z, '#7dff9a', 30, 6);
        banner('Checkpoint!', '', 900);
      }
    }
    for (const s of stars) {
      if (!s.got && Math.hypot(P.x - s.x, P.y + 0.8 - s.y, P.z - s.z) < 1.25) {
        s.got = true;
        runMask |= 1 << s.i;
        sfx.star();
        burst(s.x, s.y, s.z, '#ffd23d', 40, 7, 0.4, 0.9);
        ring(s.x, s.y, s.z, '#fff2a8', 20, 6);
        updateHud(true);
      }
    }
    if (goal && Math.hypot(P.x - goal.x, P.z - goal.z) < 2 && P.y > goal.y - 0.3 && P.y < goal.y + 3) finishStage();
  }

  function die(why) {
    if (state !== 'playing') return;
    state = 'dead'; deadT = 0;
    deaths++;
    shake = 0.7;
    const hex = why === 'lava' ? '#ff7b2e' : (SKINS.find(k => k.id === save.skin) || SKINS[0]).body;
    burst(P.x, P.y + 0.8, P.z, hex, 50, 8, 0.6, 0.9);
    burst(P.x, P.y + 0.8, P.z, '#ffffff', 18, 6);
    (why === 'lava' ? sfx.sizzle : sfx.die)();
    player.visible = false;
    updateHud(true);
  }
  function respawn() {
    for (const f of fades) { f.state = 0; f.on = true; }
    placeAtSpawn();
    state = 'playing';
    burst(P.x, P.y + 0.8, P.z, '#ffffff', 24, 4, 0.8, 0.6, 2);
  }

  // ---------- Finishing ----------
  const fmt = t => {
    const m = Math.floor(t / 60), s = t - m * 60;
    return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
  };
  function finishStage() {
    if (state !== 'playing') return;
    if (race) return raceFinish();
    state = 'done';
    const t = stageTime;
    chainTotal += t;
    const id = stage.id;
    const prev = stageRec(id) || {};
    const prevStars = starCount(id);
    const hadDJ = hasDJ();
    const newBest = !prev.best || t < prev.best;
    const prevScore = leaderboardScore();
    save.stages[id] = {
      best: newBest ? Math.round(t * 100) / 100 : prev.best,
      mask: (prev.mask || 0) | runMask,
      deaths: Math.min(prev.deaths ?? 999, deaths),
    };
    persist();
    if (newBest) saveGhost(id, recording);
    const runStars = [0, 1, 2].filter(i => runMask & (1 << i)).length;
    const par = parOf[id];
    Arcade.flag('sky-obby-clear');
    if (runStars === 3) Arcade.flag('sky-obby-stars');
    if (deaths === 0) Arcade.flag('sky-obby-flawless');
    if (t <= par) Arcade.flag('sky-obby-par');
    if (prev.best && newBest) Arcade.flag('sky-obby-ghost');
    if (!hadDJ && hasDJ()) Arcade.flag('sky-obby-boots');
    if (id === '5-4') Arcade.flag('sky-obby-summit');
    if (totalStars() >= 60) Arcade.flag('sky-obby-allstars');
    sfx.win();
    burst(P.x, P.y + 1.5, P.z, W.accent, 80, 9, 0.8, 1.2);
    burst(P.x, P.y + 1.5, P.z, '#ffd23d', 50, 7, 1, 1.2);
    banner('Stage clear!', fmt(t), 1500);
    const hasNext = stageIdx < STAGE_LIST.length - 1;
    const starStr = [0, 1, 2].map(i => `<span class="${runMask & (1 << i) ? '' : 'off'}">★</span>`).join('');
    const gain = leaderboardScore() - prevScore;
    setTimeout(() => {
      if (state !== 'done') return;
      $('so-hud').hidden = true;
      if (document.pointerLockElement) document.exitPointerLock?.();
      Arcade.finish(ui, {
        score: leaderboardScore(),
        title: `${stage.name} clear!`,
        html: `<div class="so-big-stars">${starStr}</div>
          <table class="so-table">
            <tr><td>Time</td><td>${fmt(t)}${newBest ? ' · new best!' : ''}</td></tr>
            <tr><td>Best</td><td>${fmt(save.stages[id].best)} · par ${fmt(par)}</td></tr>
            ${chainTotal > t + 0.01 ? `<tr><td>Run total</td><td>${fmt(chainTotal)}</td></tr>` : ''}
            <tr><td>Falls</td><td>${deaths}</td></tr>
            <tr><td>Stars here</td><td>${starCount(id)}/3${starCount(id) > prevStars ? ` (+${starCount(id) - prevStars})` : ''}</td></tr>
          </table>
          <p class="muted-note">Score is the sum of every stage: clears, stars and time under par${gain > 0 ? ` · +${gain.toLocaleString()} this run` : ''}.</p>
          ${!hadDJ && hasDJ() ? '<p class="new-best">You got the Cloud Boots! Press Space in mid-air to double jump.</p>' : ''}
          ${id === '5-4' ? '<p class="new-best">You conquered Stormspire. Every sky is yours!</p>' : ''}
          <div class="so-row"><button class="btn secondary" data-act="replay" type="button">Replay (R)</button><button class="btn secondary" data-act="worlds" type="button">Worlds</button></div>`,
        button: hasNext ? 'Next stage' : 'Worlds',
        onAction: () => (hasNext ? startStage(stageIdx + 1, true) : showWorlds()),
        delay: 400,
      });
    }, 1300);
  }

  // ---------- Per-frame visuals ----------
  const tmpV = new THREE.Vector3();
  function groundBelow(x, y, z) {
    let best = -Infinity;
    for (const s of solids) {
      if (!s.on) continue;
      const top = s.y + s.h / 2;
      if (top > y + 0.05 || top < best) continue;
      if (Math.abs(x - s.x) < s.w / 2 && Math.abs(z - s.z) < s.d / 2) best = top;
    }
    return best;
  }

  function animateStage(dt) {
    // Dynamic tiles.
    for (const s of solids) {
      if (s.inst === undefined) continue;
      let sx = s.w, sy = s.h, sz = s.d, ox = 0, oz = 0;
      C.copy(s.color);
      if (s.t === 'fade') {
        if (s.state === 1) { ox = (Math.random() - 0.5) * 0.12; oz = (Math.random() - 0.5) * 0.12; C.lerp(col('#ff6b4a'), 0.35); }
        if (s.state === 2) { sx = sy = sz = 0; }
      } else if (s.t === 'blink') {
        if (!s.on) { sx = sy = sz = 0; }
        else if (s.warn && Math.floor(clock * 12) % 2) C.multiplyScalar(0.45);
        else C.setRGB(1, 1, 0.85);
      } else if (s.t === 'pad') {
        s.pop = Math.max(0, (s.pop || 0) - dt);
        sy = s.h * (1 + Math.sin(s.pop * 30) * s.pop * 1.5);
      }
      setInst(dyn, s.inst, s.x + ox, s.y + (sy - s.h) / 2, s.z + oz, sx, sy, sz);
      dyn.setColorAt(s.inst, C);
    }
    dyn.instanceMatrix.needsUpdate = true;
    if (dyn.instanceColor) dyn.instanceColor.needsUpdate = true;

    // Spinners.
    let bi = 0;
    spinPosts.count = spins.length;
    spins.forEach((s, i) => {
      setInst(spinPosts, i, s.x, s.y - 0.55 + (s.y - s.y) + 0.35, s.z, 1, 1.1 + 0.2, 1);
      for (let k = 0; k < s.arms; k++) {
        const a = s.ang + k * PI / s.arms;
        setInst(spinBars, bi++, s.x, s.y, s.z, s.len * 2, 1, 1, -a);
      }
    });
    spinBars.count = bi;
    spinPosts.instanceMatrix.needsUpdate = spinBars.instanceMatrix.needsUpdate = true;

    // Stars spin and bob.
    starMesh.count = stars.length;
    stars.forEach((s, i) => {
      const k = s.got ? 0 : 1;
      setInst(starMesh, i, s.x, s.y + Math.sin(clock * 2.4 + i) * 0.15, s.z, k, k, k, clock * 2.2 + i);
      starMesh.setColorAt(i, s.had ? col('#bfe3ff') : col('#ffffff'));
      if (!s.got && Math.random() < dt * 4) spawnP(s.x + (Math.random() - 0.5) * 1.2, s.y + (Math.random() - 0.5) * 1.2, s.z + (Math.random() - 0.5) * 1.2, 0, 0.6, 0, 0.7, '#ffe27a', 0, 1);
    });
    starMesh.instanceMatrix.needsUpdate = true;
    if (starMesh.instanceColor) starMesh.instanceColor.needsUpdate = true;

    // Checkpoint flags.
    flagPoles.count = flags.count = cps.length;
    cps.forEach((c, i) => {
      c.wave = Math.max(0, c.wave - dt);
      setInst(flagPoles, i, c.x + 1.4, c.y + 1.3, c.z, 1, 1, 1);
      const rise = c.on ? 1 : 0.55;
      setInst(flags, i, c.x + 1.4, c.y + 1.3 + rise * 0.95, c.z, 1, 1, 1, Math.sin(clock * 3 + i) * 0.25 + c.wave * Math.sin(clock * 30) * 0.4);
      flags.setColorAt(i, col(c.on ? '#4dff88' : '#e6e8f0'));
    });
    flagPoles.instanceMatrix.needsUpdate = flags.instanceMatrix.needsUpdate = true;
    if (flags.instanceColor) flags.instanceColor.needsUpdate = true;

    // Goal shimmer.
    if (goalGroup) {
      goalGroup.children[1].material.opacity = 0.45 + Math.sin(clock * 3) * 0.15;
      if (Math.random() < dt * 20) spawnP(goal.x + (Math.random() - 0.5) * 3, goal.y + 0.2, goal.z + (Math.random() - 0.5) * 3, 0, 3 + Math.random() * 2, 0, 1.2, W.accent, -0.5, 0.2);
    }

    // Wind streaks.
    for (const w of winds) {
      w.acc += dt * Math.min(40, w.w * w.d * 0.35);
      while (w.acc > 1) {
        w.acc -= 1;
        const up = w.v[1] > 0;
        const x = w.x + (Math.random() - 0.5) * w.w, z = w.z + (Math.random() - 0.5) * w.d, y = w.y + (Math.random() - 0.5) * w.h;
        if (up) spawnP(x, w.y - w.h / 2, z, 0, 9 + Math.random() * 4, 0, w.h / 11, '#a8e8ff', -2, 0);
        else spawnP(x, y, z, w.v[0] * 3, 0, w.v[2] * 3, 0.6, '#ffffff', 0, 0);
      }
    }

    // Belts and lava scroll.
    if (beltMesh) beltMesh.material.map.offset.y = (clock * 2) % 1;
    lavaTex.offset.set((clock * 0.03) % 1, (clock * 0.05) % 1);
    cloudTex.offset.x = (clock * 0.004) % 1;

    // Ambient weather.
    if (stage.w === 2 && Math.random() < dt * 30) spawnP(P.x + (Math.random() - 0.5) * 40, P.y + 12, P.z + (Math.random() - 0.3) * 40, 0.5, -2, 0, 5, '#ffffff', 0, 0);
    if (stage.w === 3 && Math.random() < dt * 24) spawnP(P.x + (Math.random() - 0.5) * 40, stage.lavaY + 0.5, P.z + (Math.random() - 0.2) * 40, 0, 2 + Math.random() * 2, 0, 2.5, '#ffb347', 0, 0);
    if (stage.w === 4 && Math.random() < dt * 30) spawnP(P.x + (Math.random() - 0.5) * 40, P.y + 14, P.z + (Math.random() - 0.3) * 40, -1, -14, 0, 2, '#c9c2ff', 0, 0);
    if (stage.w === 4 && state === 'playing' && Math.random() < dt / 9) { flash(0.55, 500); setTimeout(sfx.thunder, 200); }

    // Clouds drift.
    clouds.count = cloudData.length;
    cloudData.forEach((c, i) => {
      c.x += c.v * dt;
      if (c.x > 110) c.x = -110;
      setInst(clouds, i, c.x, c.y, c.z, c.s * 2.2, c.s * 0.8, c.s * 1.4);
    });
    clouds.instanceMatrix.needsUpdate = true;
  }

  function animatePlayer(dt) {
    player.position.set(P.x, P.y, P.z);
    player.rotation.y = P.yaw;
    const speed = Math.hypot(P.vx, P.vz);
    const grounded = !!P.ground;
    P.squash += (0 - P.squash) * Math.min(1, dt * 10);
    const sq = P.squash;
    body.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);
    if (grounded && speed > 0.5) P.runPhase += dt * speed * 1.7;
    const sw = grounded ? Math.sin(P.runPhase) * Math.min(1, speed / SPEED) : 0;
    feet[0].position.z = 0.04 + sw * 0.28; feet[1].position.z = 0.04 - sw * 0.28;
    feet[0].position.y = 0.12 + Math.max(0, sw) * 0.12; feet[1].position.y = 0.12 + Math.max(0, -sw) * 0.12;
    hands[0].position.z = -sw * 0.25; hands[1].position.z = sw * 0.25;
    const airUp = !grounded ? clamp(P.vy / 12, -1, 1) : 0;
    hands[0].position.y = hands[1].position.y = 0.78 + airUp * 0.3;
    body.position.y = grounded ? Math.abs(Math.sin(P.runPhase)) * 0.08 * Math.min(1, speed / SPEED) : 0;
    body.rotation.x = grounded ? Math.min(1, speed / SPEED) * 0.12 : -airUp * 0.1;
    antenna.rotation.x = -body.rotation.x * 2 - airUp * 0.3;
    bobble.position.z = Math.sin(antenna.rotation.x) * -0.18;
    // Dust when running.
    if (grounded && speed > 6 && Math.random() < dt * 14) spawnP(P.x, P.y + 0.05, P.z, (Math.random() - 0.5), 0.6, (Math.random() - 0.5), 0.35, '#ffffff', 1, 3);

    // Blob shadow on the ground below.
    const gy = groundBelow(P.x, P.y + 0.1, P.z);
    if (gy > -Infinity && player.visible) {
      const h = P.y - gy;
      blob.visible = true;
      blob.position.set(P.x, gy + 0.03, P.z);
      const s = clamp(1.3 - h * 0.06, 0.5, 1.3);
      blob.scale.set(s, s, 1);
      blob.material.opacity = clamp(1 - h * 0.07, 0.25, 1);
    } else blob.visible = false;
  }

  function animateGhost() {
    if (!ghostData || !save.ghost || !timing || state === 'done') { ghost.visible = false; return; }
    const f = stageTime * GHOST_HZ, i = Math.floor(f);
    if (i >= ghostLen - 1) { ghost.visible = false; return; }
    const k = f - i, a = i * 4, b = a + 4;
    const lerp = (o) => (ghostData[a + o] + (ghostData[b + o] - ghostData[a + o]) * k) / 20;
    ghost.position.set(lerp(0), lerp(1), lerp(2));
    let ya = ghostData[a + 3] / 1000, yb = ghostData[b + 3] / 1000;
    let d = yb - ya; d = Math.atan2(Math.sin(d), Math.cos(d));
    ghost.rotation.y = ya + d * k;
    // Fade it out when it's right on top of you so it doesn't block the view.
    const near = Math.hypot(ghost.position.x - P.x, ghost.position.y - P.y, ghost.position.z - P.z);
    ghost.children[0].material.opacity = clamp(near / 3, 0.08, 0.38);
    ghost.visible = true;
  }
  function record(dt) {
    if (!timing || state === 'done') return;
    recAcc += dt;
    while (recAcc >= 1 / GHOST_HZ || recording.length === 0) {
      if (recording.length) recAcc -= 1 / GHOST_HZ;
      if (recording.length >= 4 * GHOST_HZ * 600) return;
      recording.push(Math.round(P.x * 20), Math.round(P.y * 20), Math.round(P.z * 20), Math.round(Math.atan2(Math.sin(P.yaw), Math.cos(P.yaw)) * 1000));
    }
  }

  function updateCamera(dt) {
    // Arrow keys orbit too.
    const kr = 2.4 * dt;
    if (keys.ArrowLeft) camYaw += kr;
    if (keys.ArrowRight) camYaw -= kr;
    if (keys.ArrowUp) camPitch = clamp(camPitch - kr * 0.6, -0.2, 1.25);
    if (keys.ArrowDown) camPitch = clamp(camPitch + kr * 0.6, -0.2, 1.25);
    const kx = 1 - Math.exp(-dt * 16), ky = 1 - Math.exp(-dt * 7);
    camT.x += (P.x - camT.x) * kx;
    camT.z += (P.z - camT.z) * kx;
    camT.y += (P.y + 1.4 - camT.y) * ky;
    const cp = Math.cos(camPitch), sp = Math.sin(camPitch);
    let d = camDist;
    camera.position.set(camT.x - Math.sin(camYaw) * cp * d, camT.y + sp * d, camT.z - Math.cos(camYaw) * cp * d);
    if (shake > 0) {
      camera.position.x += (Math.random() - 0.5) * shake * 0.5;
      camera.position.y += (Math.random() - 0.5) * shake * 0.5;
      shake = Math.max(0, shake - dt * 2.2);
    }
    camera.lookAt(camT.x, camT.y + 0.2, camT.z);
    // Sky, floors and far scenery follow the camera.
    sky.position.copy(camera.position);
    floor.position.x = floor2.position.x = camera.position.x;
    floor.position.z = floor2.position.z = camera.position.z;
    const tex = floorMat.map;
    tex.repeat.set(900 / 40, 900 / 40);
    tex.offset.set(camera.position.x / 40 + (tex === lavaTex ? clock * 0.03 : clock * 0.004), -camera.position.z / 40);
    floor2.material.map.repeat.set(900 / 70, 900 / 70);
  }

  // ---------- HUD ----------
  let lastHud = '';
  function updateHud(force) {
    if (!stage) return;
    const t = fmt(stageTime);
    let split = '';
    const best = stageRec(stage.id)?.best;
    if (best) split = `Best ${fmt(best)} · par ${fmt(parOf[stage.id])}`;
    else split = `Par ${fmt(parOf[stage.id])}`;
    if (chainTotal > 0) split += ` · run ${fmt(chainTotal + stageTime)}`;
    const key = t + split + deaths + runMask;
    if (!force && key === lastHud) return;
    lastHud = key;
    $('so-timer').textContent = t;
    const sp = $('so-split');
    sp.textContent = split;
    sp.className = best ? (stageTime <= best ? 'ahead' : 'behind') : '';
    $('so-deaths').textContent = `💥 ${deaths}`;
    const spans = $('so-stars').children;
    for (let i = 0; i < 3; i++) spans[i].className = runMask & (1 << i) ? 'on' : (stars[i]?.had ? 'had' : '');
    $('s-deaths').textContent = deaths;
    $('s-stars').textContent = totalStars();
  }

  // ---------- Main loop ----------
  let last = performance.now(), acc = 0;
  let perfT = 0, perfN = 0, perfSum = 0;
  function frame(now) {
    let dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    // Automatic resolution: drop the pixel ratio if frames run long for a couple of seconds.
    perfT += dt; perfN++; perfSum += dt;
    if (perfT > 2.5) {
      const avg = perfSum / perfN;
      if (avg > 1 / 45 && pixelCap > 0.7) { pixelCap = Math.max(0.7, pixelCap - 0.15); renderer.setPixelRatio(pixelCap); resize(); }
      perfT = perfN = perfSum = 0;
    }
    if (state === 'playing' || state === 'dead' || state === 'done') {
      acc += dt;
      const STEP = 1 / 120;
      let n = 0;
      while (acc >= STEP && n < 12) { physicsStep(STEP); acc -= STEP; n++; }
      if (n === 12) acc = 0;
      if (race) raceTick(dt);
      if (state === 'playing' && timing) stageTime += dt;
      if (state === 'dead') { deadT += dt; if (deadT > 0.75) respawn(); }
      record(dt);
      music(dt);
      updateHud(false);
    } else if (state === 'menu') {
      clock += dt;
      updateObjects(dt);
      // Slow orbit behind the menu.
      camYaw += dt * 0.12;
    }
    if (stage) {
      animateStage(dt);
      animatePlayer(dt);
      animateGhost();
      updateCamera(dt);
    }
    if (state !== 'paused') updateParticles(dt);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  // ---------- Menus ----------
  const ui = Arcade.overlay($('overlay'));
  const overlayEl = $('overlay');

  // ---------- Race rooms (party.js) ----------
  // race: { id, countT, others: Map slot -> runner, firstFin, ended, sendT }
  let race = null;
  const RUN_COLORS = [0x4fc3ff, 0xff5a5f, 0x7ed957, 0xc77dff, 0xff7ae0, 0x2ee6c8, 0xffb02e, 0xf4f4f4];
  let raceStage = Arcade.load('skyobby:race', -1);
  const party = Party.create({
    ui, title: 'Skyhop Trials', max: 8, min: 2,
    startData: () => ({ stage: raceStage >= 0 && raceStage < STAGE_LIST.length ? raceStage : Math.floor(Math.random() * 12) }),
    options: {
      html: () => `<p class="muted-note" style="margin:4px 0">Course</p><select class="field" data-race-stage style="width:100%">
        <option value="-1">Random (worlds 1 to 3)</option>${STAGE_LIST.map((st, i) => `<option value="${i}" ${i === raceStage ? 'selected' : ''}>${st.id} · ${st.name}</option>`).join('')}</select>`,
      label: () => (raceStage >= 0 && STAGE_LIST[raceStage] ? `Course: ${STAGE_LIST[raceStage].id} · ${STAGE_LIST[raceStage].name}` : 'Course: random'),
      wire: (el, say) => el?.querySelector('[data-race-stage]')?.addEventListener('change', e => {
        raceStage = +e.target.value; Arcade.save('skyobby:race', raceStage);
        say(party ? (raceStage >= 0 ? `Course: ${STAGE_LIST[raceStage].id} · ${STAGE_LIST[raceStage].name}` : 'Course: random') : '');
      }),
    },
    onStart: m => raceStart(m),
    onState: (slot, st) => {
      const o = race?.others.get(slot);
      if (!o || !st) return;
      o.tx = +st.x || 0; o.ty = +st.y || 0; o.tz = +st.z || 0; o.tyaw = +st.r || 0;
      if (!o.seen) { o.seen = true; o.g.position.set(o.tx, o.ty, o.tz); }
    },
    onEvent: (from, type, d) => {
      const o = race?.others.get(from);
      if (!o || type !== 'fin' || o.fin) return;
      o.fin = Math.max(0.01, +d?.t || 0);
      hint(`${o.name} finished · ${fmt(o.fin)}`);
      if (party.isHost) raceCheck();
    },
    onLeft: slot => {
      const o = race?.others.get(slot);
      if (!o) return;
      o.left = true; o.g.visible = false;
      hint(`${o.name} left`);
      if (party.isHost) raceCheck();
    },
    onHost: () => raceCheck(),
    onEnd: () => {
      if (race) race.over = true;
      $('so-hud').hidden = true;
      if (document.pointerLockElement) document.exitPointerLock?.();
      if (state === 'playing' || state === 'dead') state = 'done';
      Arcade.countPlay();
      Arcade.flag('online-match');
    },
    onRoom: () => { raceClear(); state = 'menu'; menuBackdrop(); },
    onExit: () => showMenu(),
  });

  function runnerMesh(color, name) {
    const g = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.85 });
    const t = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.55, 3, 8), mat); t.position.y = 0.82; g.add(t);
    const v = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.32, 3, 6), darkMat);
    v.rotation.z = PI / 2; v.position.set(0, 1.05, 0.36); v.scale.set(1, 1, 0.7); g.add(v);
    const tex = canvasTex(256, 64, (c, w, h) => {
      c.font = 'bold 28px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 6; c.strokeStyle = 'rgba(0,0,0,.6)'; c.strokeText(name, w / 2, h / 2);
      c.fillStyle = '#' + color.toString(16).padStart(6, '0'); c.fillText(name, w / 2, h / 2);
    }, false);
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    label.scale.set(2.6, 0.65, 1); label.position.y = 2.2; g.add(label);
    scene.add(g);
    return g;
  }

  function raceClear() {
    if (!race) return;
    for (const o of race.others.values()) scene.remove(o.g);
    race = null;
  }

  function raceStart(m) {
    raceClear();
    race = { id: m.id, countT: 3.5, others: new Map(), firstFin: 0, ended: false, over: false, sendT: 0, mine: 0, names: new Map() };
    m.roster.forEach((r, i) => {
      race.names.set(r.slot, r.name);
      if (r.slot === m.me || r.bot) return;
      race.others.set(r.slot, { name: r.name, g: runnerMesh(RUN_COLORS[i % RUN_COLORS.length], r.name), fin: 0, left: false });
    });
    startStage(clamp(m.data?.stage | 0, 0, STAGE_LIST.length - 1));
    ghostData = null; ghostLen = 0; ghost.visible = false;
    banner('Get ready…', `${stage.id} · ${stage.name} · race of ${m.roster.length}`, 2400);
    if (!('ontouchstart' in window)) { const p = canvas.requestPointerLock?.(); p?.catch?.(() => {}); }
  }

  function raceTick(dt) {
    if (race.countT > 0) {
      const before = Math.ceil(race.countT);
      race.countT -= dt;
      // Held at the start line until GO.
      P.x = spawn.x; P.z = spawn.z; P.vx = P.vz = 0; if (P.y < spawn.y) P.y = spawn.y + 0.05;
      if (Math.ceil(race.countT) !== before && race.countT > 0) { banner(String(Math.ceil(race.countT)), 'Race!', 700); sfx.star?.(); }
      if (race.countT <= 0) { timing = true; banner('GO!', '', 700); sfx.win?.(); }
    }
    for (const o of race.others.values()) {
      if (o.left || o.tx == null) continue;
      const k = Math.min(1, dt * 12);
      o.g.position.x += (o.tx - o.g.position.x) * k; o.g.position.y += (o.ty - o.g.position.y) * k; o.g.position.z += (o.tz - o.g.position.z) * k;
      let d = o.tyaw - o.g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      o.g.rotation.y += d * k;
    }
    race.sendT -= dt;
    if (race.sendT <= 0 && !race.mine) {
      race.sendT = 1 / 12;
      party.state({ x: Math.round(P.x * 100) / 100, y: Math.round(P.y * 100) / 100, z: Math.round(P.z * 100) / 100, r: Math.round(P.yaw * 100) / 100 });
    }
    if (party.isHost) raceCheck();
  }

  function raceFinish() {
    state = 'done';
    race.mine = Math.max(0.01, stageTime);
    party.send('fin', { t: Math.round(race.mine * 1000) / 1000 });
    sfx.win();
    burst(P.x, P.y + 1.5, P.z, W.accent, 80, 9, 0.8, 1.2);
    const ahead = [...race.others.values()].filter(o => o.fin && o.fin < race.mine).length;
    banner(`Finished ${['1st', '2nd', '3rd'][ahead] || `${ahead + 1}th`} so far!`, fmt(race.mine), 1800);
    if (ahead === 0) Arcade.flag('sky-obby-clear');
    // A real clear: it counts for the stage's best and stars.
    const id = stage.id, prev = stageRec(id) || {};
    save.stages[id] = { best: !prev.best || race.mine < prev.best ? Math.round(race.mine * 100) / 100 : prev.best, mask: (prev.mask || 0) | runMask, deaths: Math.min(prev.deaths ?? 999, deaths) };
    persist();
    setTimeout(() => {
      if (!race || race.over) return;
      if (document.pointerLockElement) document.exitPointerLock?.();
      ui.show({ title: `You finished · ${fmt(race.mine)}`, html: '<p>Waiting for the other racers…</p><div class="so-row"><button class="btn secondary" type="button" data-leave-race>Leave room</button></div>', button: null, onRender: p => p.querySelector('[data-leave-race]').addEventListener('click', () => party.leave()) });
    }, 1500);
    if (party.isHost) raceCheck();
  }

  // Host: everyone in (or 90 s after the first finisher, or 6 minutes in all)? Rank the times.
  function raceCheck() {
    if (!race || race.ended || !party.isHost || race.countT > 0) return;
    const now = performance.now();
    const times = [race.mine, ...[...race.others.values()].filter(o => !o.left).map(o => o.fin)];
    if (!race.firstFin && times.some(t => t > 0)) race.firstFin = now;
    race.startAt ||= now;
    const allIn = times.every(t => t > 0);
    if (!allIn && !(race.firstFin && now - race.firstFin > 90000) && now - race.startAt < 360000) return;
    race.ended = true;
    const rows = [{ name: Arcade.profile().name, t: race.mine }, ...[...race.others.values()].map(o => ({ name: o.name, t: o.fin, left: o.left }))]
      .sort((a, b) => (a.t > 0) !== (b.t > 0) ? (a.t > 0 ? -1 : 1) : a.t - b.t);
    party.end({
      title: rows[0].t > 0 ? `${rows[0].name} wins the race! 🏁` : 'Nobody made it!',
      line: `${stage.id} · ${stage.name}`,
      rows: rows.map((r, i) => ({ name: r.name, text: r.t > 0 ? fmt(r.t) : r.left ? 'left' : 'did not finish', win: i === 0 && r.t > 0 })),
    });
  }

  function racePause() {
    if (!overlayEl.hidden) return;
    if (document.pointerLockElement) document.exitPointerLock?.();
    ui.show({
      title: 'Race still going!',
      html: `<p>${stage.id} · ${stage.name} · ${fmt(stageTime)}</p><div class="so-row"><button class="btn secondary" type="button" data-leave-race>Leave room</button></div>`,
      button: 'Back to the race',
      onAction: () => { ui.hide(); const p = canvas.requestPointerLock?.(); p?.catch?.(() => {}); },
      onRender: p => p.querySelector('[data-leave-race]').addEventListener('click', () => party.leave()),
    });
  }
  const skinSvg = s => `<svg viewBox="0 0 54 54" aria-hidden="true"><ellipse cx="27" cy="50" rx="13" ry="3" fill="rgba(0,0,0,.25)"/><rect x="14" y="10" width="26" height="36" rx="13" fill="${s.body}"/><rect x="18" y="17" width="18" height="8" rx="4" fill="#1a1d2e"/><circle cx="23" cy="21" r="1.6" fill="#fff"/><circle cx="31" cy="21" r="1.6" fill="#fff"/><ellipse cx="27" cy="34" rx="7" ry="6" fill="${s.trim}"/><rect x="26" y="3" width="2" height="8" fill="${s.trim}"/><circle cx="27" cy="3" r="2.6" fill="#ff4d6d"/></svg>`;

  function menuBackdrop() {
    // Show the furthest unlocked stage behind the menu.
    let idx = 0;
    for (let i = 0; i < STAGE_LIST.length; i++) if (isUnlocked(i)) idx = i;
    if (!stage || stage.id !== STAGE_LIST[idx].id) {
      buildStage(idx);
      const st = stage.els[0];
      spawn = { x: st.x, y: st.y + st.h / 2, z: st.z - st.d / 2 + 2, yaw: 0 };
      resetStageObjects();
      placeAtSpawn();
      for (const s of stars) s.had = false;
    }
    return idx;
  }

  function showMenu() {
    if (party.on) party.leave(false);
    raceClear();
    state = 'menu';
    $('so-hud').hidden = true;
    $('s-stage').textContent = '–';
    $('s-stars').textContent = totalStars();
    const next = menuBackdrop();
    const cleared = STAGE_LIST.filter(s => isCleared(s.id)).length;
    const allBest = STAGE_LIST.every(s => isCleared(s.id)) ? STAGE_LIST.reduce((a, s) => a + stageRec(s.id).best, 0) : 0;
    ui.show({
      title: 'Pixel Pioneers Arcade',
      html: `<h2 class="so-title">SKYHOP TRIALS</h2>
        <p class="so-sub">Five sky worlds. Twenty obstacle courses. One very bouncy hero.</p>
        <div class="so-menu">
          <button class="btn" data-act="play" data-i="${next}" type="button">${cleared ? 'Continue' : 'Play'} · ${STAGE_LIST[next].id} ${STAGE_LIST[next].name}</button>
          <button class="btn secondary" data-act="worlds" type="button">Worlds · ${totalStars()}/60 ★</button>
          <button class="btn secondary" data-act="skins" type="button">Skins</button>
          <button class="btn secondary" data-act="howto" type="button">How to play</button>
        </div>
        <p class="muted-note">${cleared}/20 stages cleared · score ${leaderboardScore().toLocaleString()}${allBest ? ` · all-stage best total ${fmt(allBest)}` : ''}</p>
        ${party.html('Race rooms · up to 8 players on the same course, Cloud Boots included')}`,
      button: null,
      onRender: p => party.wire(p),
    });
  }
  function showHowTo() {
    state = 'menu';
    ui.show({
      title: 'How to play',
      html: `<ul style="text-align:left">
        <li><b>W A S D</b> to run, <b>Space</b> to jump. Hold Space for a higher jump. Jumps are forgiving: you can still jump a moment after running off an edge, and a press just before landing counts.</li>
        <li>Turn the camera with the <b>mouse</b> (click the game to lock it, Esc to let go), by dragging, or with the <b>arrow keys</b>. The scroll wheel zooms.</li>
        <li>Finish World 1 to earn the <b>Cloud Boots</b>: press Space again in mid-air to <b>double jump</b>.</li>
        <li>Flags are <b>checkpoints</b>. Fall off or touch lava and you're back at the last one, with the clock still running.</li>
        <li>Pink pads bounce you high. Tan cookie tiles crumble. White tiles blink on and off. Belts carry you. Ice is slippery. Wind pushes, blue updrafts lift. Red-striped bars knock you flying.</li>
        <li>Each stage hides <b>3 stars</b>. Your score adds up every stage: 1,000 per clear, 500 per star and a bonus for beating par. Your <b>ghost</b> races your best time (<b>G</b> toggles it, <b>R</b> restarts).</li>
      </ul>
      <div class="so-row"><button class="btn" data-act="menu" type="button">Got it</button></div>`,
      button: null,
    });
  }
  function showWorlds() {
    state = 'menu';
    $('so-hud').hidden = true;
    menuBackdrop();
    const html = WORLDS.map((Wd, w) => {
      const list = STAGE_LIST.filter(s => s.w === w);
      const got = list.reduce((a, s) => a + starCount(s.id), 0);
      const locked = !isUnlocked(STAGE_LIST.indexOf(list[0]));
      const btns = list.map(s => {
        const i = STAGE_LIST.indexOf(s), ok = isUnlocked(i), r = stageRec(s.id), n = starCount(s.id);
        return `<button class="so-st" data-act="play" data-i="${i}" type="button" ${ok ? '' : 'disabled'}>${ok ? s.id : '🔒 ' + s.id}<em>${s.name}</em><small>${ok ? '★'.repeat(n) + '☆'.repeat(3 - n) : ''}</small><em>${r?.best ? fmt(r.best) : ok ? 'new' : ''}</em></button>`;
      }).join('');
      return `<div class="so-world ${locked ? 'locked' : ''}" style="border-left:4px solid ${Wd.top}"><h3>${w + 1}. ${Wd.name}<small>${got}/12 ★</small></h3><p>${Wd.blurb}${w === 1 ? ' <b>Needs the Cloud Boots (double jump).</b>' : ''}</p><div class="so-stages">${btns}</div></div>`;
    }).join('');
    ui.show({
      title: 'Worlds',
      html: `<div class="so-top"><button class="btn secondary" data-act="menu" type="button">← Menu</button><span>${totalStars()}/60 ★ · score ${leaderboardScore().toLocaleString()}</span></div>${html}`,
      button: null,
    });
  }
  function showSkins() {
    state = 'menu';
    const have = totalStars();
    const cards = SKINS.map(s => {
      const ok = have >= s.stars, on = save.skin === s.id;
      return `<div class="so-skin ${on ? 'on' : ''}">${skinSvg(s)}<b>${s.name}</b>${on ? '<button class="btn secondary" disabled type="button">Wearing</button>' : ok ? `<button class="btn" data-act="skin" data-id="${s.id}" type="button">Wear</button>` : `<button class="btn secondary" disabled type="button">${s.stars} ★</button>`}</div>`;
    }).join('');
    ui.show({
      title: 'Skins',
      html: `<div class="so-top"><button class="btn secondary" data-act="menu" type="button">← Menu</button><span>${have}/60 ★ · stars unlock skins</span></div><div class="so-skins">${cards}</div>`,
      button: null,
    });
  }
  function pause() {
    if (race) return racePause();
    if (state !== 'playing' && state !== 'dead') return;
    if (state === 'dead') respawn();
    state = 'paused';
    if (document.pointerLockElement) document.exitPointerLock?.();
    ui.show({
      title: 'Paused',
      html: `<p>${stage.id} · ${stage.name} · ${fmt(stageTime)}</p>
        <div class="so-row">
          <button class="btn secondary" data-act="restart" type="button">Restart stage</button>
          <button class="btn secondary" data-act="ghost" type="button">Ghost: ${save.ghost ? 'on' : 'off'}</button>
          <button class="btn secondary" data-act="sens" type="button">Mouse speed: ${['slow', 'normal', 'fast'][[0.6, 1, 1.6].indexOf(save.sens)] || 'normal'}</button>
          <button class="btn secondary" data-act="worlds" type="button">Worlds</button>
        </div>`,
      button: 'Resume',
      onAction: resume,
    });
  }
  function resume() {
    if (state !== 'paused') return;
    ui.hide();
    $('so-hud').hidden = false;
    state = 'playing';
    last = performance.now();
  }

  overlayEl.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const d = b.dataset;
    switch (d.act) {
      case 'menu': showMenu(); break;
      case 'worlds': showWorlds(); break;
      case 'skins': showSkins(); break;
      case 'howto': showHowTo(); break;
      case 'play': startStage(+d.i); break;
      case 'replay': startStage(stageIdx); break;
      case 'restart': startStage(stageIdx); break;
      case 'skin': save.skin = d.id; persist(); applySkin(); showSkins(); break;
      case 'ghost': save.ghost = !save.ghost; persist(); if (save.ghost && !ghostData) { ghostData = loadGhost(stage.id); ghostLen = ghostData ? ghostData.length / 4 : 0; } state = 'playing'; pause(); break;
      case 'sens': { const o = [0.6, 1, 1.6]; save.sens = o[(o.indexOf(save.sens) + 1) % 3] || 1; persist(); state = 'playing'; pause(); break; }
    }
  });

  // Exposed for automated smoke tests.
  window.__skyobby = { party, get race() { return race; }, finishStage, P, get state() { return state; }, get stage() { return stage; }, startStage, keys, get stageTime() { return stageTime; }, solids: () => solids };

  applySkin();
  showMenu();
  if (!party.autoJoin() && !save.seen) { save.seen = true; persist(); showHowTo(); }
  requestAnimationFrame(frame);
})();
