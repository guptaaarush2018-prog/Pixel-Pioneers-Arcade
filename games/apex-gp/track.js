/* Apex GP circuit shapes. A circuit spec (data.js) becomes a closed 2D path sampled once per road
   segment. The chase and cockpit cameras use the bend of each segment (curve) and its height; the
   top-down camera and the minimap use the 2D points themselves, so all views agree.
   Shapes: a star-shaped polygon with rounded corners (tight radii for street circuits, wide for
   fast ones), a four-bend bowl, or a figure of eight with a bridge over the crossing. */
const ApexTrack = (() => {
  const TAU = Math.PI * 2;
  const K = 100;           // segment heading change (radians) to road curve units: a hairpin is ~6
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- Polygon with rounded corners ----------

  function polygon(spec, rnd) {
    const st = spec.style;
    if (st === 'bowl') {
      const a = 1.25 + rnd() * 0.4;
      return { verts: [[-a, -1], [a, -1], [a, 1], [-a, 1]], radii: [70, 70, 70, 70] };
    }
    const n = spec.verts || { street: 11 + Math.floor(rnd() * 4), flow: 8 + Math.floor(rnd() * 4), fast: 5 + Math.floor(rnd() * 3), hilly: 7 + Math.floor(rnd() * 3) }[st];
    // Corner radii in segments: some tight (hairpins, slow 90s), the rest wider.
    const [tightP, tight, wide] = { street: [0.6, [11, 16], [18, 30]], flow: [0.4, [12, 18], [22, 55]], fast: [0.3, [13, 20], [40, 100]], hilly: [0.4, [13, 19], [22, 60]] }[st];
    const minR = { street: 0.5, flow: 0.45, fast: 0.68, hilly: 0.5 }[st];
    const stretch = 1 + rnd() * 0.6;
    let verts = [];
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * TAU + (rnd() - 0.5) * (TAU / n) * 0.7;
      const rad = minR + rnd() * (1 - minR);
      verts.push([Math.cos(ang) * rad * stretch, Math.sin(ang) * rad]);
    }
    // Kinks: a vertex pushed sideways on some long edges makes esses and fast kinks.
    if (st !== 'street') {
      const out = [];
      for (let i = 0; i < verts.length; i++) {
        const a = verts[i], b = verts[(i + 1) % verts.length];
        out.push(a);
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L > 0.7 && rnd() < 0.45) {
          const f = 0.4 + rnd() * 0.2, off = (rnd() < 0.5 ? -1 : 1) * L * (0.05 + rnd() * 0.07);
          const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
          out.push([a[0] + (b[0] - a[0]) * f + nx * off, a[1] + (b[1] - a[1]) * f + ny * off]);
        }
      }
      verts = out;
    }
    const radii = verts.map(() => { const r = rnd() < tightP ? tight : wide; return r[0] + rnd() * (r[1] - r[0]); });
    return { verts, radii };
  }

  // The rounded path: arcs at each vertex joined by straights. Returns primitives in world units.
  function rounded(verts, radii) {
    const n = verts.length;
    const corners = verts.map((b, i) => {
      const a = verts[(i - 1 + n) % n], c = verts[(i + 1) % n];
      const L1 = Math.hypot(b[0] - a[0], b[1] - a[1]), L2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const d1 = [(b[0] - a[0]) / L1, (b[1] - a[1]) / L1], d2 = [(c[0] - b[0]) / L2, (c[1] - b[1]) / L2];
      const th1 = Math.atan2(d1[1], d1[0]);
      const phi = wrap(Math.atan2(d2[1], d2[0]) - th1);
      if (Math.abs(phi) < 1e-3) return { pin: b, pout: b, r: 0, phi: 0, th1 };
      const tn = Math.tan(Math.abs(phi) / 2);
      let t = Math.min(radii[i] * tn, 0.48 * Math.min(L1, L2));
      const r = t / tn;
      const pin = [b[0] - d1[0] * t, b[1] - d1[1] * t], pout = [b[0] + d2[0] * t, b[1] + d2[1] * t];
      const s = Math.sign(phi);
      const rn = [-d1[1], d1[0]];   // right of travel (y points down)
      const ctr = [pin[0] + rn[0] * r * s, pin[1] + rn[1] * r * s];
      return { pin, pout, r, phi, th1, ctr, a0: Math.atan2(pin[1] - ctr[1], pin[0] - ctr[0]) };
    });
    const prims = [];
    for (let i = 0; i < n; i++) {
      const k = corners[i], nx = corners[(i + 1) % n];
      if (k.r > 0) prims.push({ arc: true, ctr: k.ctr, r: k.r, a0: k.a0, phi: k.phi, th0: k.th1, len: k.r * Math.abs(k.phi) });
      const dx = nx.pin[0] - k.pout[0], dy = nx.pin[1] - k.pout[1];
      prims.push({ arc: false, p: k.pout, d: [dx, dy], len: Math.hypot(dx, dy), th0: Math.atan2(dy, dx) });
    }
    return prims;
  }

  const primsLength = prims => prims.reduce((t, p) => t + p.len, 0);

  // Sample a path once per unit of length.
  function sample(prims) {
    const pts = [], head = [];
    let carry = 0;
    for (const p of prims) {
      let s = carry;
      for (; s < p.len; s += 1) {
        if (p.arc) {
          const da = (s / p.r) * Math.sign(p.phi);
          pts.push([p.ctr[0] + Math.cos(p.a0 + da) * p.r, p.ctr[1] + Math.sin(p.a0 + da) * p.r]);
          head.push(p.th0 + da);
        } else {
          const k = p.len ? s / p.len : 0;
          pts.push([p.p[0] + p.d[0] * k, p.p[1] + p.d[1] * k]);
          head.push(p.th0);
        }
      }
      carry = s - p.len;
    }
    return { pts, head };
  }

  // A parametric closed curve, resampled by arc length to exactly `len` points.
  function parametric(fn, len) {
    const M = 6000, raw = [];
    for (let i = 0; i <= M; i++) raw.push(fn((i / M) * TAU));
    const acc = [0];
    for (let i = 1; i <= M; i++) acc.push(acc[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
    const total = acc[M], sc = len / total;
    const pts = [], head = [];
    let j = 0;
    for (let i = 0; i < len; i++) {
      const target = (i / len) * total;
      while (acc[j + 1] < target) j++;
      const k = (target - acc[j]) / (acc[j + 1] - acc[j] || 1);
      const x = raw[j][0] + (raw[j + 1][0] - raw[j][0]) * k, y = raw[j][1] + (raw[j + 1][1] - raw[j][1]) * k;
      pts.push([x * sc, y * sc]);
      head.push(Math.atan2(raw[j + 1][1] - raw[j][1], raw[j + 1][0] - raw[j][0]));
    }
    return { pts, head };
  }

  // ---------- Build ----------

  const cache = new Map();
  function build(spec) {
    if (cache.has(spec.id)) return cache.get(spec.id);
    const rnd = rng(spec.seed * 7919 + 13);
    let pts, head;
    if (spec.style === 'eight') {
      ({ pts, head } = parametric(t => [Math.cos(t) * 1.25, Math.sin(2 * t) * 0.62], spec.len));
    } else {
      let { verts, radii } = polygon(spec, rnd);
      // Clockwise (mostly right-hand bends) or anticlockwise.
      const area = verts.reduce((t, v, i) => { const w = verts[(i + 1) % verts.length]; return t + v[0] * w[1] - w[0] * v[1]; }, 0);
      const cw = rnd() < 0.7;
      if ((area > 0) !== cw) { verts = verts.reverse(); radii = radii.reverse(); }
      // Scale the polygon until the rounded lap is the right length (radii are in world units).
      let S = spec.len / verts.reduce((t, v, i) => { const w = verts[(i + 1) % verts.length]; return t + Math.hypot(w[0] - v[0], w[1] - v[1]); }, 0);
      let prims;
      for (let k = 0; k < 6; k++) {
        prims = rounded(verts.map(([x, y]) => [x * S, y * S]), radii);
        S *= spec.len / primsLength(prims);
      }
      prims = rounded(verts.map(([x, y]) => [x * S, y * S]), radii);
      ({ pts, head } = sample(prims));
    }
    let N = pts.length;

    // Curve per segment from the heading change, smoothed so bends ease in and out.
    const raw = head.map((h, i) => wrap(head[(i + 1) % N] - h) * K);
    let curve = raw.map((_, i) => {
      let s = 0;
      for (let k = -4; k <= 4; k++) s += raw[(i + k + N) % N];
      return Math.max(-8, Math.min(8, s / 9));
    });

    // Heights: a few gentle waves that close on themselves, plus the bridge on a figure of eight.
    const amp = { street: 250, flow: 1300, fast: 700, hilly: 3400, bowl: 200, eight: 500 }[spec.style];
    const waves = [1, 2, 3, 5].map((k, i) => ({ k, a: amp * [1, 0.55, 0.35, 0.2][i] * (0.5 + rnd() * 0.5), ph: rnd() * TAU }));
    let height = pts.map((_, i) => waves.reduce((t, w) => t + w.a * Math.sin(TAU * w.k * (i / N) + w.ph), 0));
    if (spec.style === 'eight') height = height.map((h, i) => h + 2600 * Math.exp(-(((i / N - 0.25) / 0.045) ** 2)));

    // Put the start line two thirds of the way down the longest straight.
    let best = [0, 0], runStart = -1;
    for (let i = 0; i < N * 2; i++) {
      const straight = Math.abs(curve[i % N]) < 0.35;
      if (straight && runStart < 0) runStart = i;
      if ((!straight || i === N * 2 - 1) && runStart >= 0) {
        if (i - runStart > best[1] - best[0] && i - runStart < N) best = [runStart, i];
        runStart = -1;
      }
    }
    const runLen = best[1] - best[0];
    const s0 = (best[0] + Math.round(Math.min(runLen - 12, Math.max(36, runLen * 0.62)))) % N;
    const rot = arr => arr.slice(s0).concat(arr.slice(0, s0));
    pts = rot(pts); head = rot(head); curve = rot(curve); height = rot(height);
    const h0 = height[0];
    height = height.map(h => h - h0);

    // DRS zones: long straights, opened a little after the corner exit.
    const drs = [];
    runStart = -1;
    for (let i = 0; i <= N; i++) {
      const straight = i < N && Math.abs(curve[i]) < 0.6;
      if (straight && runStart < 0) runStart = i;
      if (!straight && runStart >= 0) {
        if (i - runStart >= 110) drs.push([runStart + 14, i - 10]);
        runStart = -1;
      }
    }
    // The straight the line sits on is split by the wrap: join it.
    if (drs.length > 1 && drs[0][0] <= 14 && drs[drs.length - 1][1] >= N - 11) {
      const last = drs.pop();
      drs[0] = [last[0], drs[0][1] + N];
    }

    // At most three zones: the longest straights.
    drs.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).splice(3);
    drs.sort((a, b) => a[0] - b[0]);
    const out = { N, pts, head, curve, height, drs };
    cache.set(spec.id, out);
    return out;
  }

  // ---------- Racing line ----------

  // The line that bends least while staying on the road: each point is pulled to where its
  // neighbours would put a smooth curve through it, coarse spacing first, then finer.
  // half: road half-width in segments. off[i] is -1..1 across the road, curv[i] is the line's
  // own curvature (radians per segment) and len[i] the distance to the next point on it.
  function racingLine(shape, half, edge = 0.86) {
    if (shape.line) return shape.line;
    const { N, pts, head } = shape;
    const nx = head.map(h => -Math.sin(h)), ny = head.map(h => Math.cos(h));
    const off = new Float64Array(N);
    const qx = i => pts[i][0] + nx[i] * off[i] * half, qy = i => pts[i][1] + ny[i] * off[i] * half;
    for (const k of [48, 32, 24, 16, 12, 8, 6, 4, 2, 1]) {
      for (let pass = 0; pass < 80; pass++) {
        for (let i = 0; i < N; i++) {
          const a = (i - k + N) % N, b = (i + k) % N, aa = (i - 2 * k + N * 2) % N, bb = (i + 2 * k) % N;
          const x = (4 * (qx(a) + qx(b)) - qx(aa) - qx(bb)) / 6, y = (4 * (qy(a) + qy(b)) - qy(aa) - qy(bb)) / 6;
          const o = ((x - pts[i][0]) * nx[i] + (y - pts[i][1]) * ny[i]) / half;
          off[i] = Math.max(-edge, Math.min(edge, o));
        }
      }
    }
    const q = pts.map((_, i) => [qx(i), qy(i)]);
    const len = q.map((p, i) => Math.hypot(q[(i + 1) % N][0] - p[0], q[(i + 1) % N][1] - p[1]));
    const dir = q.map((p, i) => Math.atan2(q[(i + 1) % N][1] - p[1], q[(i + 1) % N][0] - p[0]));
    const raw = dir.map((h, i) => wrap(h - dir[(i - 1 + N) % N]) / (len[i] || 1));
    const curv = raw.map((_, i) => { let s = 0; for (let k = -5; k <= 5; k++) s += raw[(i + k + N) % N]; return s / 11; });
    shape.line = { off: Float32Array.from(off), curv, len };
    return shape.line;
  }

  return { build, rng, racingLine };
})();
