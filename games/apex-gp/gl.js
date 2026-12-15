/* Apex GP 3D view: a low-resolution WebGL render of the circuit, drawn with crisp pixels.
   The track, kerbs, grass and props are built once per circuit from the same shape the race
   runs on. Cars are voxel models made from each livery's top-view pixel art, so every paint
   job in the garage carries over. The 2D sky and hills are drawn behind it by game.js. */
const ApexGL = (() => {
  const M = GL3D.mat4;
  const RW = 5.4;        // road half-width in world units (one unit is one track segment)
  const HS = 1 / 200;    // track heights are in old road units; this turns them into world units
  const VERGE = 7;       // grass strip each side, in road half-widths

  const VS = `
    attribute vec3 a_pos; attribute vec3 a_col; attribute vec2 a_uv;
    uniform mat4 u_proj, u_view, u_model;
    varying vec3 v_col; varying vec2 v_uv; varying float v_dist; varying float v_glow;
    void main() {
      vec4 vp = u_view * u_model * vec4(a_pos, 1.0);
      gl_Position = u_proj * vp;
      v_glow = a_col.r > 1.5 ? 1.0 : 0.0;
      v_col = vec3(a_col.r - v_glow * 2.0, a_col.gb);
      v_uv = a_uv;
      v_dist = length(vp.xyz);
    }`;
  const FS = `
    precision mediump float;
    uniform sampler2D u_tex; uniform float u_useTex; uniform vec3 u_fog; uniform vec2 u_fogRange;
    uniform vec3 u_light; uniform float u_alpha;
    varying vec3 v_col; varying vec2 v_uv; varying float v_dist; varying float v_glow;
    void main() {
      vec3 base = u_useTex > 0.5 ? texture2D(u_tex, v_uv).rgb : vec3(1.0);
      vec3 c = base * v_col * mix(u_light, vec3(1.0), v_glow);
      float f = clamp((v_dist - u_fogRange.x) / (u_fogRange.y - u_fogRange.x), 0.0, 1.0);
      f = f * f * (1.0 - v_glow * 0.6);
      gl_FragColor = vec4(mix(c, u_fog, f) * u_alpha, u_alpha);
    }`;

  // ---------- Colours ----------

  function rgb(col) {
    if (!col) return [1, 0, 1];
    if (col[0] === '#') {
      let h = col.slice(1);
      if (h.length === 3) h = h.split('').map(ch => ch + ch).join('');
      const n = parseInt(h.slice(0, 6), 16);
      return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
    }
    const m = col.match(/[\d.]+/g);
    return m ? [m[0] / 255, m[1] / 255, m[2] / 255] : [1, 0, 1];
  }
  const mixc = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const css = c => `rgb(${c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(',')})`;

  // ---------- Geometry ----------

  // A box in a frame: origin o = [x, y, z], heading h. Local x runs along the heading,
  // local z to its right, y up.
  const SH = { top: 1, bottom: 0.5, front: 0.78, back: 0.7, right: 0.86, left: 0.9 };
  function box(out, o, h, x0, x1, y0, y1, z0, z1, col, glow = false) {
    const ch = Math.cos(h), sh = Math.sin(h);
    const P = (x, y, z) => [o[0] + ch * x - sh * z, o[1] + y, o[2] + sh * x + ch * z];
    const c = [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)];
    const quad = (a, b, d, e, k) => {
      const r = col[0] * k + (glow ? 2 : 0), g = col[1] * k, bl = col[2] * k;
      for (const p of [a, b, d, a, d, e]) out.push(p[0], p[1], p[2], r, g, bl, 0, 0);
    };
    quad(c[4], c[5], c[6], c[7], SH.top);
    quad(c[0], c[1], c[2], c[3], SH.bottom);
    quad(c[1], c[2], c[6], c[5], SH.front);
    quad(c[0], c[3], c[7], c[4], SH.back);
    quad(c[3], c[2], c[6], c[7], SH.right);
    quad(c[0], c[1], c[5], c[4], SH.left);
  }
  // A flat quad from four world points, textured with world-space uv (scale s) or given uvs.
  function quad(out, a, b, c, d, col, uvs) {
    const pts = [a, b, c, a, c, d];
    const uv = uvs ? [uvs[0], uvs[1], uvs[2], uvs[0], uvs[2], uvs[3]] : null;
    pts.forEach((p, i) => out.push(p[0], p[1], p[2], col[0], col[1], col[2], uv ? uv[i][0] : p[0] / 8, uv ? uv[i][1] : p[2] / 8));
  }

  // An upright round shape from radius r0 at y0 to r1 at y1 (a cone when r1 is 0), with a
  // sunlit side. Centre at (x, z) in the frame of origin o and heading h.
  function cone(out, o, h, x, z, y0, y1, r0, r1, col, sides = 9) {
    const ch = Math.cos(h), sh = Math.sin(h);
    const P = (a, r, y) => { const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; return [o[0] + ch * px - sh * pz, o[1] + y, o[2] + sh * px + ch * pz]; };
    const put = (p, k) => out.push(p[0], p[1], p[2], col[0] * k, col[1] * k, col[2] * k, 0, 0);
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      const lit = v => 0.82 + 0.2 * Math.cos(v - 0.9);
      put(P(a, r0, y0), lit(a) * 0.82); put(P(b, r0, y0), lit(b) * 0.82); put(P(b, r1, y1), lit(b) * 1.08);
      put(P(a, r0, y0), lit(a) * 0.82); put(P(b, r1, y1), lit(b) * 1.08); put(P(a, r1, y1), lit(a) * 1.08);
      if (r1 > 0) { put(P(0, 0, y1), 1.1); put(P(a, r1, y1), 1.1); put(P(b, r1, y1), 1.1); }
    }
  }
  // A wheel: a disc of radius r on a sideways axle, from z0 to z1, centred at (x, y).
  function disc(out, x, y, z0, z1, r, col, sides = 16) {
    const P = (a, z, k = 1) => [x + Math.cos(a) * r * k, y + Math.sin(a) * r * k, z];
    const put = (p, k) => out.push(p[0], p[1], p[2], col[0] * k, col[1] * k, col[2] * k, 0, 0);
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      const lit = v => 0.75 + 0.35 * Math.max(0, Math.sin(v));
      put(P(a, z0), lit(a)); put(P(b, z0), lit(b)); put(P(b, z1), lit(b));
      put(P(a, z0), lit(a)); put(P(b, z1), lit(b)); put(P(a, z1), lit(a));
      for (const z of [z0, z1]) { put([x, y, z], 1); put(P(a, z), 0.92); put(P(b, z), 0.92); }
    }
  }

  // ---------- Textures ----------

  function noiseTex(base, specks, seed) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const c = cv.getContext('2d');
    let r = seed >>> 0;
    const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
    c.fillStyle = css(base);
    c.fillRect(0, 0, 256, 256);
    // Each speck colour at half strength and many times over, for a fine even grain.
    for (const [col, n, w, h] of specks) {
      c.fillStyle = css(mixc(base, col, 0.6));
      for (let i = 0; i < n * 9; i++) c.fillRect(Math.floor(rnd() * 256), Math.floor(rnd() * 256), w + (rnd() < 0.3), h + (rnd() < 0.3));
    }
    return cv;
  }
  function boardTex(boards) {
    const cv = document.createElement('canvas');
    cv.width = 1024; cv.height = 1024;
    const c = cv.getContext('2d');
    c.scale(4, 4);
    boards.forEach(([text, bg, fg], i) => {
      const x = (i % 2) * 128, y = Math.floor(i / 2) * 32;
      c.fillStyle = bg; c.fillRect(x, y, 128, 32);
      c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x, y + 28, 128, 4);
      c.fillStyle = fg;
      c.font = 'bold 15px monospace';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(text, x + 64, y + 15, 120);
    });
    return cv;
  }

  // ---------- Setup ----------

  function create(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    let gl = null;
    try { gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true }); } catch (e) { gl = null; }
    if (!gl || typeof gl.createShader !== 'function') return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (gl.getProgramParameter(prog, gl.LINK_STATUS) === false) return null;
    gl.useProgram(prog);
    const U = n => gl.getUniformLocation(prog, n);
    const u = { proj: U('u_proj'), view: U('u_view'), model: U('u_model'), tex: U('u_tex'), useTex: U('u_useTex'), fog: U('u_fog'), fogRange: U('u_fogRange'), light: U('u_light'), alpha: U('u_alpha') };
    const a = { pos: gl.getAttribLocation(prog, 'a_pos'), col: gl.getAttribLocation(prog, 'a_col'), uv: gl.getAttribLocation(prog, 'a_uv') };
    gl.enable(gl.DEPTH_TEST);
    gl.uniform1i(u.tex, 0);

    const proj = M.create(), view = M.create(), ident = M.create(), model = M.create();
    const aniso = gl.getExtension?.('EXT_texture_filter_anisotropic');
    const mesh = (data, old) => {
      const m = old || { buf: gl.createBuffer(), count: 0 };
      gl.bindBuffer(gl.ARRAY_BUFFER, m.buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      m.count = data.length / 8;
      return m;
    };
    const free = m => { if (m) gl.deleteBuffer(m.buf); };
    const texture = (cv, repeat) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      if (repeat) {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      } else {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      return t;
    };
    const draw = (m, tex, mdl = ident) => {
      if (!m || !m.count) return;
      gl.uniformMatrix4fv(u.model, false, mdl);
      gl.uniform1f(u.useTex, tex ? 1 : 0);
      if (tex) gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.buf);
      gl.enableVertexAttribArray(a.pos); gl.vertexAttribPointer(a.pos, 3, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(a.col); gl.vertexAttribPointer(a.col, 3, gl.FLOAT, false, 32, 12);
      gl.enableVertexAttribArray(a.uv); gl.vertexAttribPointer(a.uv, 2, gl.FLOAT, false, 32, 24);
      gl.drawArrays(gl.TRIANGLES, 0, m.count);
    };

    // ---------- Circuit ----------

    let T = null;          // the built circuit
    let PT = null;         // its scenery theme, while building
    const statics = [];    // [mesh, texture] pairs

    function build(o) {
      for (const [m, t] of statics) { free(m); if (t && t !== T?.boardTex) gl.deleteTexture(t); }
      statics.length = 0;
      const { shape, segments, theme, spec } = o;
      // Track boards, plus the braking-distance boards.
      const boards = o.boards.concat([['300', '#f4f4f4', '#1b1e24'], ['200', '#f4f4f4', '#1b1e24'], ['100', '#f4f4f4', '#1b1e24']]);
      const N = shape.N, pts = shape.pts, head = shape.head;
      const hy = i => shape.height[((i % N) + N) % N] * HS;
      const nrm = i => { const hh = head[((i % N) + N) % N]; return [-Math.sin(hh), Math.cos(hh)]; };
      const at = (i, x, dy = 0) => { const p = pts[((i % N) + N) % N], n = nrm(i); return [p[0] + n[0] * x * RW, hy(i) + dy, p[1] + n[1] * x * RW]; };

      const grassC = rgb(theme.grass[0]), roadC = rgb(theme.road[0]);
      const texGrass = texture(noiseTex(grassC, [[mixc(grassC, [0, 0, 0], 0.13), 420, 2, 1], [mixc(grassC, [1, 1, 1], 0.14), 160, 1, 1], [mixc(grassC, [0.9, 0.85, 0.3], 0.3), 30, 1, 1]], 11), true);
      const texRoad = texture(noiseTex(roadC, [[mixc(roadC, [0, 0, 0], 0.2), 700, 1, 1], [mixc(roadC, [1, 1, 1], 0.12), 380, 1, 1], [mixc(roadC, [0, 0, 0], 0.32), 80, 2, 1]], 23), true);
      const dirtC = [0.6, 0.48, 0.33];
      const texDirt = texture(noiseTex(dirtC, [[mixc(dirtC, [0, 0, 0], 0.2), 600, 1, 1], [mixc(dirtC, [1, 1, 1], 0.15), 300, 1, 1]], 5), true);
      const sandC = rgb(theme.off);
      const texSand = texture(noiseTex(sandC, [[mixc(sandC, [0, 0, 0], 0.15), 700, 1, 1], [mixc(sandC, [1, 1, 1], 0.2), 300, 1, 1]], 7), true);
      const texBoard = texture(boardTex(boards), false);

      const ground = [], road = [], dirt = [], sand = [], solid = [], board = [];
      const street = spec.style === 'street';
      PT = theme;
      const W1 = [1, 1, 1];

      // Track strips: road, white edge lines, kerbs on bends, gravel, and the grass verge.
      for (let i = 0; i < N; i++) {
        const s = segments[i], j = i + 1;
        const strip = (out, x0, x1, dy, col, outer) => {
          const a = at(i, x0, dy), b = at(i, x1, outer ? dy - 0.2 : dy), c = at(j, x1, outer ? dy - 0.2 : dy), d = at(j, x0, dy);
          quad(out, a, b, c, d, col);
        };
        strip(s.dirt ? dirt : road, -1, 1, 0, W1);
        // Verge both sides (the outer edge dips into the ground).
        const mow = Math.floor(i / 8) % 2 ? W1 : [0.92, 0.96, 0.9];
        const pitSide = !street && (i > N - 52 || i < 44);
        strip(ground, 1, VERGE, -0.03, mow, true);
        strip(ground, pitSide ? -4.6 : -1, -VERGE, -0.03, mow, true);
        if (pitSide) {
          // Pit lane: tarmac behind the pit wall, a white line, and the garages.
          strip(ground, -1, -1.45, -0.03, mow);
          strip(road, -1.6, -3.2, 0, W1);
          strip(solid, -3.2, -3.3, 0.01, [0.95, 0.95, 0.95]);
          strip(solid, -3.3, -4.6, 0.005, [0.55, 0.57, 0.6]);
          if (i % 6 === 0 && (i > N - 46 || i < 38)) {
            const o2 = at(i, -4.6), hh = head[i], team = Math.floor(((i + 46) % N) / 6) % 6;
            const tc = rgb(['#ffc53d', '#e03a3a', '#2f6fd6', '#3ddc84', '#a46bff', '#ff8a3d'][team]);
            box(solid, o2, hh, 0, 6.05, 0, 3.6, -5.5, 0, [0.78, 0.8, 0.84]);
            box(solid, o2, hh, 0.4, 5.6, 0, 2.6, -0.02, 0.05, [0.12, 0.13, 0.16]);
            box(solid, o2, hh, 0.4, 5.6, 2.7, 3.2, -0.02, 0.08, tc);
            box(solid, o2, hh, -0.1, 6.15, 3.6, 4.0, -5.7, 0.3, [0.55, 0.58, 0.64]);
          }
        }
        // Armco barrier beyond the run-off, with posts.
        if (!street && !s.tunnel) for (const side of [1, -1]) {
          if (side < 0 && pitSide) continue;
          const xb = side * (s.gravel === side ? 3.4 : 4.2);
          const a1 = at(i, xb, 0.55), b1 = at(j, xb, 0.55), a0 = at(i, xb, 0.25), b0 = at(j, xb, 0.25);
          quad(solid, a0, b0, b1, a1, [0.78, 0.8, 0.84]);
          if (i % 2 === 0) box(solid, at(i, xb + side * 0.05, -0.03), head[i], 0, 0.12, 0, 0.6, -0.06, 0.06, [0.4, 0.42, 0.46]);
        }
        // Marshal posts.
        if (!street && i % 160 === 80 && !s.tunnel) {
          const side = Math.floor(i / 160) % 2 ? 1 : -1;
          if (!(side < 0 && pitSide)) {
            const o2 = at(i, side * 4.6, -0.03), hh = head[i];
            box(solid, o2, hh, -0.6, 0.6, 0, 1.6, -0.5, 0.5, [1, 0.55, 0.15]);
            box(solid, o2, hh, -0.7, 0.7, 1.6, 1.8, -0.6, 0.6, [0.95, 0.95, 0.95]);
            box(solid, o2, hh, 0.7, 0.76, 0, 2.6, -0.03, 0.03, [0.3, 0.3, 0.3]);
            box(solid, o2, hh, 0.76, 1.5, 2, 2.5, -0.02, 0.02, [1, 0.85, 0.1]);
          }
        }
        if (s.gravel) strip(sand, s.gravel > 0 ? 1.25 : -1.25, s.gravel > 0 ? 3 : -3, -0.015, W1);
        // Edge lines.
        for (const side of [-1, 1]) strip(solid, side * 0.93, side * 0.97, 0.01, [0.95, 0.95, 0.95]);
        let m = 0;
        for (let k = -3; k <= 3; k++) { const cv = segments[(i + k + N) % N].curve; if (Math.abs(cv) > Math.abs(m)) m = cv; }
        if (Math.abs(m) > 1.6 && !s.tunnel) {
          const col = rgb(theme.rumble[i % 2]);
          for (const side of [-1, 1]) {
            strip(solid, side * 0.99, side * 1.22, 0.04, col);
            // Painted run-off on the outside of the bend.
            if (side === -Math.sign(m) && !s.gravel && spec.style !== 'street') strip(solid, side * 1.22, side * 1.7, 0.015, [0.22, 0.55, 0.3]);
          }
        }
        // The racing line is darker where the cars have laid rubber on it.
        if (!s.dirt && shape.line) {
          const a0 = shape.line.off[i], a1 = shape.line.off[j % N];
          for (const [half, dy, k] of [[0.26, 0.004, 0.9], [0.13, 0.007, 0.8]]) quad(road, at(i, a0 - half, dy), at(i, a0 + half, dy), at(j, a1 + half, dy), at(j, a1 - half, dy), [k, k, k * 1.01]);
        }
        if (!street && !s.tunnel && Math.abs(s.curve) > 3 && i % 2 === 0) {
          const side = -Math.sign(s.curve), xb = side * (s.gravel === side ? 3.15 : 3.95);
          if (!(side < 0 && pitSide)) cone(solid, at(i, xb, -0.03), 0, 0, 0, 0, 0.9, 0.42, 0.42, i % 8 < 4 ? [0.85, 0.2, 0.18] : [0.92, 0.92, 0.94], 8);
        }
        // Advertising hoardings along the barrier.
        if (!street && !s.tunnel && i % 46 === 20) {
          const side = Math.floor(i / 46) % 2 ? 1 : -1;
          if (!(side < 0 && pitSide)) panel(board, at(i, side * 4.12, -0.03), head[i], side, o.boards[Math.floor(i / 46) % o.boards.length], boards, 0, 4.4, 0.6, 1.7, 0);
        }
        // Start line: a chequered band.
        if (i === 0) {
          for (let k = 0; k < 16; k++) for (let r = 0; r < 2; r++) {
            const x0 = -1 + k / 8, x1 = x0 + 1 / 8, f0 = r / 2, f1 = f0 + 0.5;
            const P = (x, f) => { const A = at(0, x, 0.012), B = at(1, x, 0.012); return [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, A[2] + (B[2] - A[2]) * f]; };
            quad(solid, P(x0, f0), P(x1, f0), P(x1, f1), P(x0, f1), (k + r) % 2 ? [0.1, 0.1, 0.12] : [0.95, 0.95, 0.95]);
          }
        }
        // Tunnel: walls and a roof with lights.
        if (s.tunnel) {
          const o = at(i, 0), hh = head[i];
          box(solid, o, hh, 0, 1.02, 0, 4.2, -RW * 1.35, -RW * 1.2, [0.42, 0.43, 0.47]);
          box(solid, o, hh, 0, 1.02, 0, 4.2, RW * 1.2, RW * 1.35, [0.42, 0.43, 0.47]);
          box(solid, o, hh, 0, 1.02, 4.2, 4.6, -RW * 1.35, RW * 1.35, [0.3, 0.31, 0.35]);
          if (i % 6 === 0) box(solid, o, hh, 0.2, 0.8, 4.05, 4.2, -0.6, 0.6, [1, 0.93, 0.7], true);
        }
      }

      // Ground: a height grid under everything, following the track's height nearby.
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
      const MARGIN = 220, CELL = 10;
      x0 -= MARGIN; x1 += MARGIN; z0 -= MARGIN; z1 += MARGIN;
      const nx = Math.ceil((x1 - x0) / CELL), nz = Math.ceil((z1 - z0) / CELL);
      const sub = [];
      for (let i = 0; i < N; i += 4) sub.push([pts[i][0], pts[i][1], hy(i)]);
      const gh = new Float32Array((nx + 1) * (nz + 1));
      const nearD = new Float32Array((nx + 1) * (nz + 1));
      for (let gz = 0; gz <= nz; gz++) for (let gx = 0; gx <= nx; gx++) {
        const X = x0 + gx * CELL, Z = z0 + gz * CELL;
        let ws = 0, hs = 0, best = Infinity;
        for (const [px, pz, py] of sub) {
          const d2 = (px - X) ** 2 + (pz - Z) ** 2;
          if (d2 < best) best = d2;
          const w = 1 / ((d2 + 40) * (d2 + 40));
          ws += w; hs += w * py;
        }
        gh[gz * (nx + 1) + gx] = hs / ws - 0.45;
        nearD[gz * (nx + 1) + gx] = Math.sqrt(best);
      }
      const G = (gx, gz) => [x0 + gx * CELL, gh[gz * (nx + 1) + gx], z0 + gz * CELL];
      for (let gz = 0; gz < nz; gz++) for (let gx = 0; gx < nx; gx++) quad(ground, G(gx, gz), G(gx + 1, gz), G(gx + 1, gz + 1), G(gx, gz + 1), W1);
      const groundAt = (X, Z) => {
        const fx = Math.max(0, Math.min(nx - 0.001, (X - x0) / CELL)), fz = Math.max(0, Math.min(nz - 0.001, (Z - z0) / CELL));
        const gx = Math.floor(fx), gz = Math.floor(fz), u = fx - gx, v = fz - gz;
        const h00 = gh[gz * (nx + 1) + gx], h10 = gh[gz * (nx + 1) + gx + 1], h01 = gh[(gz + 1) * (nx + 1) + gx], h11 = gh[(gz + 1) * (nx + 1) + gx + 1];
        return (h00 * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v;
      };

      // Braking boards before the big stops: 300, 200 and 100 to go.
      for (let i = 0; i < N; i++) {
        if (street) break;
        const c0 = Math.abs(segments[i].curve), cPrev = Math.abs(segments[(i - 1 + N) % N].curve);
        if (!(c0 > 3 && cPrev <= 3)) continue;
        let straight = true;
        for (let k = 20; k < 90; k++) if (Math.abs(segments[(i - k + N) % N].curve) > 1.5) { straight = false; break; }
        if (!straight) continue;
        const side = -Math.sign(segments[i].curve) || 1;
        [['300', 36], ['200', 24], ['100', 12]].forEach(([t, d]) => {
          const k = (i - d + N) % N, o2 = at(k, side * 1.9, -0.03), hh = head[k];
          box(solid, o2, hh, -0.06, 0.06, 0, 1.2, -0.06, 0.06, [0.5, 0.52, 0.56]);
          box(solid, o2, hh, -0.04, 0.04, 1.1, 2.1, -0.75, 0.75, [0.95, 0.95, 0.95]);
          // A face toward the oncoming cars: a quad across the track at the board.
          const ch = Math.cos(hh), sh = Math.sin(hh);
          const P = (y, z) => [o2[0] - ch * 0.06 - sh * z, o2[1] + y, o2[2] - sh * 0.06 + ch * z];
          const bi = boards.findIndex(b => b[0] === t), u0 = (bi % 2) * 0.5, v0 = Math.floor(bi / 2) * 0.125;
          quad(board, P(1.15, -0.7), P(1.15, 0.7), P(2.05, 0.7), P(2.05, -0.7), [1, 1, 1], [[u0 + 0.1, v0 + 0.125], [u0 + 0.4, v0 + 0.125], [u0 + 0.4, v0], [u0 + 0.1, v0]]);
        });
      }
      // Grid slots: a white bar just ahead of each car's nose (slots are 4.5 segments apart).
      for (let k = 0; k < 16; k++) {
        const z = -(k + 1) * 4.5 - 2 + 2, seg = Math.floor(z + N) % N, f = z - Math.floor(z);
        const side = k % 2 ? 0.42 : -0.42;
        const P = (x, df) => { const A = at(seg, x, 0.012), B = at(seg + 1, x, 0.012), t = Math.min(1, f + df); return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]; };
        quad(solid, P(side - 0.2, 0), P(side + 0.2, 0), P(side + 0.2, 0.3), P(side - 0.2, 0.3), [0.95, 0.95, 0.95]);
      }
      // Start gantry over the line.
      {
        const o2 = at(0, 0, 0), hh = head[0], col = [0.2, 0.21, 0.25];
        box(solid, o2, hh, -0.3, 0.3, 0, 6, -RW * 1.45, -RW * 1.3, col);
        box(solid, o2, hh, -0.3, 0.3, 0, 6, RW * 1.3, RW * 1.45, col);
        box(solid, o2, hh, -0.35, 0.35, 5.2, 6.4, -RW * 1.45, RW * 1.45, col);
        for (let k = 0; k < 5; k++) box(solid, o2, hh, -0.4, -0.34, 5.5, 6.1, -1.5 + k * 0.65, -1.05 + k * 0.65, [0.45, 0.05, 0.05]);
        box(solid, o2, hh, -0.4, -0.34, 5.35, 6.25, RW * 0.4, RW * 1.2, [0.1, 0.1, 0.12]);
      }

      // Props along the track.
      const night = spec.cond === 'night' || spec.cond === 'dusk';
      let rs = (spec.seed || 1) * 7919 >>> 0;
      const rnd = () => ((rs = (rs * 1664525 + 1013904223) >>> 0) / 4294967296);
      for (let i = 0; i < N; i++) {
        for (const sp of segments[i].sprites) {
          const o = at(i, sp.offset, -0.03), hh = head[i], side = Math.sign(sp.offset) || 1;
          const small = /palm|pine|oak|blossom|autumn|cactus/.test(sp.kind) ? 0.75 : 1;
          prop(solid, board, sp.kind, small < 1 ? at(i, sp.offset + side * 0.6, -0.03) : o, hh, side, sp.board, rnd, night, boards, small);
        }
      }
      // Scenery away from the track: trees, rocks or buildings scattered over the land.
      const kinds = theme.sprites.filter(k => k !== 'billboard' && k !== 'flag' && k !== 'lamp' && k !== 'tent');
      if (kinds.length) {
        for (let n = 0; n < 1600; n++) {
          const X = x0 + rnd() * (x1 - x0), Z = z0 + rnd() * (z1 - z0);
          const gx = Math.round((X - x0) / CELL), gz = Math.round((Z - z0) / CELL);
          const d = nearD[gz * (nx + 1) + gx];
          if (d < RW * VERGE + 4 || d > 200) continue;
          const kind = rnd() < 0.3 && !street ? 'bush' : kinds[Math.floor(rnd() * kinds.length)];
          prop(solid, board, kind, [X, groundAt(X, Z), Z], rnd() * 6.28, 1, null, rnd, night, boards, 0.9 + rnd() * 0.5);
        }
      }

      statics.push([mesh(ground), texGrass], [mesh(road), texRoad], [mesh(dirt), texDirt], [mesh(sand), texSand], [mesh(solid), null], [mesh(board), texBoard]);
      T = { N, pts, head, hy, at, boardTex: texBoard, theme, spec };
    }

    // ---------- Props ----------

    function prop(out, bout, kind, o, h, side, brd, rnd, night, boards, sc = 1) {
      const B = (x0, x1, y0, y1, z0, z1, col, glow) => box(out, o, h, x0 * sc, x1 * sc, y0 * sc, y1 * sc, z0 * sc, z1 * sc, typeof col === 'string' ? rgb(col) : col, glow);
      const leaf = (cols) => cols.map(rgb);
      // Round part: centre (x, z), from y0 to y1, radius r0 at the bottom and r1 at the top.
      const R = (x, z, y0, y1, r0, r1, col, sides) => cone(out, o, h, x * sc, z * sc, y0 * sc, y1 * sc, r0 * sc, r1 * sc, typeof col === 'string' ? rgb(col) : col, sides);
      switch (kind) {
        case 'palm': {
          const bend = (rnd() - 0.5) * 0.5;
          for (let k = 0; k < 6; k++) B(-0.2 + bend * k, 0.2 + bend * k, k * 0.9, k * 0.9 + 0.95, -0.2, 0.2, k % 2 ? '#8a5a32' : '#7a4c28');
          const top = 5.4, cx = bend * 6, L = leaf(['#3fa04a', '#358a3e', '#4cb556']);
          B(cx - 2.6, cx + 2.6, top, top + 0.35, -0.4, 0.4, L[0]);
          B(cx - 0.4, cx + 0.4, top, top + 0.35, -2.6, 2.6, L[1]);
          B(cx - 1.8, cx + 1.8, top - 0.5, top, -1.8, -1.2, L[2]); B(cx - 1.8, cx + 1.8, top - 0.5, top, 1.2, 1.8, L[2]);
          B(cx - 0.5, cx + 0.5, top + 0.3, top + 0.8, -0.5, 0.5, L[1]);
          break;
        }
        case 'pine': case 'snowpine': {
          const snow = kind === 'snowpine', g = leaf(['#2a6a34', '#2f7a3a', '#245c2d']);
          R(0, 0, 0, 1.5, 0.28, 0.22, '#5a3a22', 6);
          [[1.7, 1.1], [1.35, 2.3], [1.0, 3.45], [0.65, 4.5]].forEach(([r, y], k) => {
            R(0, 0, y, y + 1.9, r, 0, g[k % 3], 9);
            if (snow) R(0, 0, y + 1.15, y + 1.93, r * 0.42, 0, '#eef4f8', 9);
          });
          break;
        }
        case 'oak': case 'blossom': case 'autumn': {
          const cols = leaf(kind === 'oak' ? ['#3a8a3a', '#45a045', '#2f7a32'] : kind === 'blossom' ? ['#ff9ec8', '#ffc0dc', '#f07ab0'] : ['#d8602a', '#f0a030', '#b8402a']);
          R(0, 0, 0, 2.3, 0.38, 0.26, kind === 'blossom' ? '#6a4030' : '#6a4a2a', 6);
          // A crown of rounded clumps, each a double cone.
          for (const [x, z, y, r, k] of [[0, 0, 3.1, 1.75, 0], [0.2, -0.1, 4.15, 1.2, 1], [1.15, 0.4, 2.9, 1.05, 2], [-1.0, -0.6, 2.8, 1.0, 1]]) {
            R(x, z, y - r * 0.75, y, r * 0.55, r, cols[k]);
            R(x, z, y, y + r * 0.8, r, r * 0.35, cols[k]);
          }
          break;
        }
        case 'cactus':
          B(-0.3, 0.3, 0, 3, -0.3, 0.3, '#3f8a4a');
          B(0.3, 1.0, 1.2, 1.6, -0.25, 0.25, '#3f8a4a'); B(0.7, 1.0, 1.6, 2.4, -0.25, 0.25, '#4a9a55');
          B(-1.0, -0.3, 1.6, 2.0, -0.25, 0.25, '#3f8a4a'); B(-1.0, -0.7, 2.0, 2.7, -0.25, 0.25, '#4a9a55');
          break;
        case 'rock':
          R(0, 0, 0, 0.9, 1.45, 1.15, '#8a6a58', 7); R(0.15, 0.1, 0.9, 1.8, 1.15, 0.4, '#9a7a66', 7);
          R(-1.1, 0.7, 0, 0.8, 0.7, 0.25, '#7a5c4c', 6);
          break;
        case 'lamp': {
          const zIn = -side * 0.9;
          B(-0.1, 0.1, 0, 5, -0.1, 0.1, '#3a3f4a');
          B(-0.1, 0.1, 4.8, 5, Math.min(0, zIn), Math.max(0, zIn), '#3a3f4a');
          B(-0.3, 0.3, 4.6, 4.85, zIn - 0.3, zIn + 0.3, night ? '#fff2c0' : '#d8dce4', night);
          break;
        }
        case 'building': case 'tower': {
          const tw = kind === 'tower';
          const w = (tw ? 3 : 4) + rnd() * 3, hgt = (tw ? 14 : 6) + rnd() * (tw ? 10 : 8), d = 4 + rnd() * 3;
          const base = tw ? rgb('#262a40') : rgb(['#8a93a6', '#b89a7a', '#a8b0bc', '#c4a888', '#7a8496'][Math.floor(rnd() * 5)]);
          const z0 = side > 0 ? 0 : -d, z1 = side > 0 ? d : 0;
          B(-w, w, 0, hgt, z0, z1, base);
          B(-w - 0.2, w + 0.2, hgt, hgt + 0.4, z0 - 0.2, z1 + 0.2, mixc(base, [0, 0, 0], 0.25));
          // Windows on the side facing the road.
          const fz = side > 0 ? z0 - 0.05 : z1 + 0.05;
          for (let y = 1; y < hgt - 1; y += 1.6) for (let x = -w + 0.8; x < w - 0.8; x += 1.4) {
            const lit = night && rnd() < 0.55;
            B(x, x + 0.7, y, y + 0.8, fz - 0.05, fz + 0.05, lit ? '#ffd890' : tw ? '#3a4466' : '#5a6a88', lit);
          }
          break;
        }
        case 'hangar':
          B(-6, 6, 0, 4.5, side > 0 ? 0 : -8, side > 0 ? 8 : 0, '#9aa3b0');
          B(-6.3, 6.3, 4.5, 5.2, side > 0 ? -0.3 : -8.3, side > 0 ? 8.3 : 0.3, '#7a8290');
          B(-4, 4, 0, 3.4, side > 0 ? -0.05 : -0.05, side > 0 ? 0.05 : 0.05, '#3a3f4a');
          break;
        case 'tent':
          B(-2, 2, 0, 2, -1.5, 1.5, '#f4f4f4');
          B(-2.1, 2.1, 2, 2.4, -1.6, 1.6, '#e03a3a');
          B(-1.4, 1.4, 2.4, 2.8, -1.0, 1.0, '#f4f4f4');
          break;
        case 'flag': {
          const fc = rgb(['#e03a3a', '#ffc53d', '#2f6fd6', '#3ddc84'][Math.floor(rnd() * 4)]);
          B(-0.08, 0.08, 0, 4.5, -0.08, 0.08, '#cfd5dd');
          B(0.08, 1.8, 3.4, 4.4, -0.05, 0.05, fc);
          break;
        }
        case 'stand': {
          // Grandstand: stepped rows of spectators facing the track, with a roof.
          const dz = side;
          for (let r = 0; r < 4; r++) {
            const za = dz * r * 1.1, zb = dz * (r + 1) * 1.1;
            B(-4.6, 4.6, 0, 0.8 + r * 0.8, Math.min(za, zb), Math.max(za, zb), '#8a909c');
            for (let k = 0; k < 15; k++) {
              const x = -4.3 + k * 0.6, zc = dz * (r * 1.1 + 0.55);
              const pc = ['#e03a3a', '#ffc53d', '#2f6fd6', '#f4f4f4', '#3ddc84', '#ff8ad8', '#202020'][Math.floor(rnd() * 7)];
              B(x, x + 0.35, 0.8 + r * 0.8, 1.35 + r * 0.8, zc - 0.2, zc + 0.15, pc);
            }
          }
          B(-4.8, 4.8, 4.6, 4.9, Math.min(0, dz * 4.6), Math.max(0, dz * 4.6), '#e8eaee');
          for (const x of [-4.6, 4.4]) B(x, x + 0.2, 0, 4.6, dz * 4.3 - 0.1, dz * 4.3 + 0.1, '#5a606c');
          break;
        }
        case 'barrier':
          for (let k = 0; k < 6; k++) for (let y = 0; y < 2; y++) B(-1.8 + k * 0.6, -1.25 + k * 0.6, y * 0.45, y * 0.45 + 0.45, -0.3, 0.3, (k + y) % 2 ? '#f4f4f4' : '#e03a3a');
          break;
        case 'wall': case 'wallboard': {
          const z0 = side > 0 ? 0 : -0.4, z1 = side > 0 ? 0.4 : 0;
          B(-0.02, 3.02, 0, 1.1, z0, z1, '#b8bcc4');
          B(-0.02, 3.02, 1.1, 1.2, z0, z1, '#8a8e96');
          if (kind === 'wallboard' && brd) panel(bout, o, h, side, brd, boards, -0.1, 3.1, 0.15, 1.05, side > 0 ? -0.02 : 0.02);
          break;
        }
        case 'billboard': {
          const b = brd || boards[0];
          for (const x of [-2, 1.8]) B(x, x + 0.2, 0, 2.2, -0.1, 0.1, '#5a606c');
          B(-2.5, 2.5, 2.1, 4.4, -0.15, 0.15, rgb(b[1]));
          panel(bout, o, h, side, b, boards, -2.4, 2.4, 2.2, 4.3, side > 0 ? -0.17 : 0.17);
          break;
        }
        case 'bush': {
          const g = rgb(PT.grass[0]);
          B(-0.9, 0.9, 0, 0.9, -0.7, 0.7, mixc(g, [0, 0.1, 0], 0.3));
          B(-0.5, 0.7, 0.6, 1.3, -0.4, 0.5, mixc(g, [0.1, 0.25, 0.05], 0.4));
          break;
        }
        default:
          B(-0.5, 0.5, 0, 1, -0.5, 0.5, '#888888');
      }
    }
    // A board face that reads correctly from the road.
    function panel(out, o, h, side, brd, boards, x0, x1, y0, y1, z) {
      const i = Math.max(0, boards.findIndex(b => b[0] === brd[0]));
      const u0 = (i % 2) * 0.5, v0 = Math.floor(i / 2) * 0.125;
      const ch = Math.cos(h), sh = Math.sin(h);
      const P = (x, y) => [o[0] + ch * x - sh * z, o[1] + y, o[2] + sh * x + ch * z];
      // On the right of the road the text reads backwards along the track; on the left, forwards.
      const [ua, ub] = side > 0 ? [u0 + 0.5, u0] : [u0, u0 + 0.5];
      quad(out, P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1), [1, 1, 1], [[ua, v0 + 0.125], [ub, v0 + 0.125], [ub, v0], [ua, v0]]);
    }

    // ---------- Cars ----------

    const carMeshes = new Map();
    const CAR_W = 0.14 * RW;              // half a car's width: the race treats a car as 0.28 road half-widths wide
    const V = CAR_W * 2 / 20;             // one voxel: the car is 20 voxels wide and 44 long
    // A voxel F1 car. Local frame: x forward (the nose at +x), z right, y up. Boxes are given in
    // voxels from the nose (x), the centre line (z) and the ground (y), mirrored left and right.
    function carMesh(L) {
      const k = JSON.stringify([L.pattern, L.c, L.helmet, L.stripe]);
      if (carMeshes.has(k)) return carMeshes.get(k);
      if (carMeshes.size > 40) { for (const m of carMeshes.values()) free(m); carMeshes.clear(); }
      const out = [], o = [0, 0, 0];
      const P = rgb(L.c[0]), S = rgb(L.c[1] || L.c[0]), A = rgb(L.c[2] || L.c[1] || L.c[0]);
      const K = [0.09, 0.09, 0.11], C = [0.14, 0.15, 0.18], RIM = [0.32, 0.34, 0.38];
      const TS = rgb(L.stripe || '#e8e8e8');
      const Hc = rgb(L.helmet?.c?.[0] || '#f4f4f4'), H2 = rgb(L.helmet?.c?.[1] || '#e03a3a');
      const PD = mixc(P, [0, 0, 0], 0.18), PL = mixc(P, [1, 1, 1], 0.12);
      const HALF = 22;
      // b: one box; m: the box and its mirror image on the other side.
      const b = (x0, x1, y0, y1, z0, z1, col, glow) => box(out, o, 0, (HALF - x1) * V, (HALF - x0) * V, y0 * V, y1 * V, z0 * V, z1 * V, col, glow);
      const m = (x0, x1, y0, y1, z0, z1, col, glow) => { b(x0, x1, y0, y1, z0, z1, col, glow); b(x0, x1, y0, y1, -z1, -z0, col, glow); };
      // Front wing with endplates.
      b(0, 3, 0.4, 1.4, -9, 9, S);
      b(1, 3, 1.4, 2, -8, 8, P);
      m(0, 4, 0.2, 3.2, 9, 10, A);
      // Nose and tip.
      b(0, 2, 1.2, 2.6, -1.5, 1.5, A);
      b(2, 13, 1.4, 3.4, -1.5, 1.5, P);
      b(4, 13, 3.4, 3.8, -0.6, 0.6, S);
      // A round wheel on each side: tyre, coloured sidewall band, rim and hub.
      const wheels = (x, r, z0, z1) => {
        for (const side of [1, -1]) {
          const at = (rad, a, b2, col) => disc(out, (HALF - x) * V, r * V, side * a * V, side * b2 * V, rad * V, col);
          at(r, z0, z1, K);
          at(r * 0.74, z1, z1 + 0.08, TS);
          at(r * 0.62, z1 + 0.08, z1 + 0.14, K);
          at(r * 0.48, z1 + 0.14, z1 + 0.22, RIM);
          at(r * 0.14, z1 + 0.22, z1 + 0.4, [0.75, 0.77, 0.8]);
        }
      };
      // Front tyres and suspension arms.
      wheels(9, 3.25, 6.5, 10);
      // Mirrors.
      m(16, 17.2, 5.2, 6.4, 3.6, 5.6, P);
      m(16.4, 17, 4.8, 5.3, 3, 4, C);
      // Front wing flaps.
      b(2.4, 3.8, 2, 2.5, -8.6, -1.8, A); b(2.4, 3.8, 2, 2.5, 1.8, 8.6, A);
      m(8, 9, 3, 3.6, 1.5, 6.5, C);
      m(10, 11, 2.2, 2.8, 1.5, 6.5, C);
      // Floor.
      b(12, 39, 0, 0.8, -8, 8, C);
      // Monocoque, cockpit, helmet, halo.
      b(13, 23, 0.8, 5, -3, 3, P);
      b(13, 23, 4.2, 5, -3.2, 3.2, PD);
      b(17, 22, 4.4, 5.2, -2, 2, C);
      b(17.5, 21, 4.4, 7.4, -1.6, 1.6, Hc);
      b(17.5, 21, 6.4, 7.4, -1.65, 1.65, H2);
      b(17.4, 18.2, 5.4, 6.4, -1.4, 1.4, [0.06, 0.07, 0.1]);
      b(15.5, 16.5, 5, 8, -0.5, 0.5, C);
      b(15.5, 21, 7.6, 8.2, -2.2, 2.2, C);
      // Sidepods with an accent line.
      m(19, 33, 0.8, 4.6, 3, 7.6, P);
      m(19, 21, 3.4, 4.6, 7.6, 7.8, C);
      m(21, 33, 4.6, 5, 3.5, 6.5, S);
      m(26, 33, 0.8, 3.2, 7.6, 8, PD);
      // Engine cover, airbox and fin.
      b(21, 27, 0.8, 7.4, -2.5, 2.5, P);
      b(22, 25, 7.4, 9, -1.3, 1.3, PL);
      b(22.2, 23, 7.6, 8.6, -0.9, 0.9, C);
      b(27, 33, 0.8, 6.2, -2.2, 2.2, P);
      b(33, 38, 0.8, 5, -1.8, 1.8, P);
      b(24, 38, 7.4, 7.6, -0.4, 0.4, A);
      b(27, 38, 5, 7.4, -0.3, 0.3, A);
      // Rear tyres.
      wheels(36.2, 4.1, 6, 10.5);
      m(35, 37, 3.6, 4.3, 1.8, 6, C);
      // Diffuser and rain light.
      b(38, 44, 0, 2.4, -6, 6, C);
      b(43.4, 44, 2.6, 3.6, -0.6, 0.6, [1, 0.15, 0.15], true);
      // Rear wing: pillar, two elements and endplates.
      b(39, 41, 3, 8, -0.5, 0.5, C);
      b(38.5, 42.5, 8, 9, -8, 8, P);
      b(41, 44, 9, 10.2, -8, 8, S);
      m(38, 44, 4, 10.6, 8, 9, A);
      const mm = mesh(out);
      carMeshes.set(k, mm);
      return mm;
    }
    const shadow = mesh((() => {
      const out = [];
      for (const [x, z, y] of [[24, 12, 0.028], [21.5, 10.2, 0.032], [18, 8, 0.036]]) quad(out, [-x * V, y, -z * V], [x * V, y, -z * V], [x * V, y, z * V], [-x * V, y, z * V], [0, 0, 0]);
      return out;
    })());

    // ---------- Frame ----------

    const pose = new WeakMap();   // car -> { dist, x, yaw }
    const tmp = M.create();
    let camYaw = null, lineMesh = null;
    const camState = { yaw: 0, pitch: 0 };

    // dist/x -> world position and heading, with the height of the road there.
    function place(dist, x, SEG) {
      const z = dist / SEG, N = T.N;
      const zi = Math.floor(z), f = z - zi, i = ((zi % N) + N) % N;
      const a = T.at(i, x), b = T.at(i + 1, x);
      const h0 = T.head[i];
      let dh = T.head[(i + 1) % N] - h0;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, h0 + dh * f];
    }

    // Draws the 3D view. Returns where the horizon sits (in px of the given height) and where
    // your car is on screen.
    function render(o) {
      if (!T) return null;
      const { cars, player, mode, SEG, dt, dark, tunnel, ghost } = o;
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      // Each car's visual yaw follows its sideways movement.
      for (const car of cars) {
        let p = pose.get(car);
        if (!p) { p = { dist: car.dist, x: car.x, yaw: 0 }; pose.set(car, p); }
        const dd = car.dist - p.dist, dx = car.x - p.x;
        // Your car and the bots know their own heading; online rivals are worked out from movement.
        const own = !car.remote && car.psi !== undefined;
        const target = own ? car.psi : Math.abs(dd) > 0.01 && Math.abs(dd) < SEG * 20 ? Math.atan2(dx * RW, dd / SEG) : 0;
        // A known heading is used as it is: easing it would lag behind the road and judder.
        p.yaw += (Math.max(-1.1, Math.min(1.1, target)) - p.yaw) * (own ? 1 : Math.min(1, dt * 10));
        p.dist = car.dist; p.x = car.x;
      }

      const me = place(player.dist, player.x, SEG);
      const pyaw = pose.get(player)?.yaw || 0;
      const fov = mode === 'cockpit' ? 1.2 : 1.0;
      let eye, yaw, pitch;
      if (mode === 'chase') {
        const tgt = me[3] + pyaw;   // the camera sits behind the car, not the road
        if (camYaw === null || Math.abs(Math.atan2(Math.sin(tgt - camYaw), Math.cos(tgt - camYaw))) > 1.2) camYaw = tgt;
        camYaw += Math.atan2(Math.sin(tgt - camYaw), Math.cos(tgt - camYaw)) * Math.min(1, dt * 9);
        const back = 5.6, up = 2.1;
        const bh = place(player.dist - back * SEG, player.x, SEG)[1];
        eye = [me[0] - Math.cos(camYaw) * back, Math.max(me[1], bh) + up, me[2] - Math.sin(camYaw) * back];
        yaw = camYaw;
        pitch = -0.2;
      } else if (mode === 'cockpit') {
        yaw = me[3] + pyaw;
        eye = [me[0] + Math.cos(yaw) * 0.15, me[1] + 0.55, me[2] + Math.sin(yaw) * 0.15];
        pitch = -0.04;
        camYaw = null;
      } else {
        yaw = me[3] + pyaw + Math.PI;
        eye = [me[0] - Math.cos(yaw) * 1.0, me[1] + 1.0, me[2] - Math.sin(yaw) * 1.0];
        pitch = -0.1;
        camYaw = null;
      }
      camState.yaw = yaw; camState.pitch = pitch;
      M.perspective(proj, fov, w / h, 0.2, 700);
      M.fps(view, eye[0], eye[1], eye[2], yaw + Math.PI / 2, pitch);
      gl.uniformMatrix4fv(u.proj, false, proj);
      gl.uniformMatrix4fv(u.view, false, view);
      const fogC = mixc(rgb(T.theme.fog), [0.04, 0.05, 0.14], Math.min(1, dark));
      gl.uniform3f(u.fog, fogC[0], fogC[1], fogC[2]);
      gl.uniform2f(u.fogRange, 30, 420);
      const lv = Math.max(dark, tunnel ? 0.45 : 0);
      gl.uniform3f(u.light, 1 - lv * 0.68, 1 - lv * 0.62, 1 - lv * 0.42);
      gl.uniform1f(u.alpha, 1);

      gl.disable(gl.BLEND);
      gl.depthMask(true);
      for (const [m, t] of statics) draw(m, t);

      // Racing line: a dashed ribbon over the tarmac, coloured by the braking it asks for.
      if (o.line) {
        const data = [], N = T.N;
        for (let k = 2; k < 170; k++) {
          const i = (o.line.from + k) % N, j = (i + 1) % N;
          if (i % 4 === 3) continue;
          const col = rgb(o.line.color(i)), a0 = o.line.off[i], a1 = o.line.off[j];
          const glow = [col[0] + 2, col[1], col[2]];
          quad(data, T.at(i, a0 - 0.035, 0.024), T.at(i, a0 + 0.035, 0.024), T.at(j, a1 + 0.035, 0.024), T.at(j, a1 - 0.035, 0.024), glow);
        }
        lineMesh = mesh(data, lineMesh);
        draw(lineMesh, null);
      }

      // Cars.
      const drawCar = (car, L, alpha) => {
        const p = place(car.dist, car.x, SEG);
        const yawC = p[3] + (pose.get(car)?.yaw || 0);
        M.trs(tmp, p[0], p[1] + 0.02, p[2], -yawC);
        if (alpha < 1) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1f(u.alpha, alpha); }
        draw(carMesh(L), null, tmp);
        if (alpha < 1) { gl.uniform1f(u.alpha, 1); gl.disable(gl.BLEND); }
      };
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.uniform1f(u.alpha, 0.17);
      for (const car of cars) {
        if (car === player && mode !== 'chase') continue;
        const p = place(car.dist, car.x, SEG);
        M.trs(tmp, p[0], p[1], p[2], -(p[3] + (pose.get(car)?.yaw || 0)));
        draw(shadow, null, tmp);
      }
      gl.uniform1f(u.alpha, 1);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      for (const car of cars) if (car !== player || mode === 'chase') drawCar(car, car.livery, 1);
      if (ghost) drawCar(ghost, ghost.livery, 0.4);

      // Horizon and your car on screen, for the 2D layers.
      const f = 1 / Math.tan(fov / 2);
      const horizon = h / 2 - Math.tan(-pitch) * f * h / 2;
      M.mul(tmp, proj, view);
      const proj3 = (X, Y, Z) => {
        const cx = tmp[0] * X + tmp[4] * Y + tmp[8] * Z + tmp[12], cy = tmp[1] * X + tmp[5] * Y + tmp[9] * Z + tmp[13], cw = tmp[3] * X + tmp[7] * Y + tmp[11] * Z + tmp[15];
        return [(cx / cw + 1) / 2 * w, (1 - cy / cw) / 2 * h, cw];
      };
      const sp = proj3(me[0], me[1], me[2]);
      const scale = sp[2] > 0 ? f * h / 2 / sp[2] : 0;
      return { horizon, car: { x: sp[0], y: sp[1], w: CAR_W * 2 * scale, h: CAR_W * scale } };
    }

    return { canvas, build, render, RW, ok: true };
  }

  return { create, RW };
})();
