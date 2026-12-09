// Helmet Havoc's art: vehicles, drivers, scenery and ground. Scenery and ground are painted once
// per map into offscreen canvases, so a weak GPU only has to blit them.
const HHArt = (() => {
  const { PAINTS, TEAM } = HH;
  const TAU = Math.PI * 2, INK = '#15121f';
  const { shade, rng } = Gfx;

  const circle = (g, x, y, r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
  const ink = (g, w = 2.5) => { g.strokeStyle = INK; g.lineWidth = w; g.lineJoin = g.lineCap = 'round'; g.stroke(); };
  function path(g, pts, close = true) {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    if (close) g.closePath();
  }
  // A closed outline with rounded corners.
  function smooth(g, pts, r = 5) {
    const n = pts.length;
    g.beginPath();
    g.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
    pts.forEach((p, i) => { const q = pts[(i + 1) % n]; g.arcTo(p[0], p[1], q[0], q[1], r); });
    g.closePath();
  }
  function box(g, x, y, w, h, r, fill, line = 2) {
    Gfx.roundRect(g, x, y, w, h, r);
    g.fillStyle = fill;
    g.fill();
    if (line) ink(g, line);
  }
  function vgrad(g, y0, y1, stops) {
    const gr = g.createLinearGradient(0, y0, 0, y1);
    stops.forEach((c, i) => gr.addColorStop(i / (stops.length - 1), c));
    return gr;
  }
  function bar(g, pts, width, color) {
    path(g, pts, false);
    g.lineJoin = g.lineCap = 'round';
    g.strokeStyle = INK; g.lineWidth = width + 3; g.stroke();
    g.strokeStyle = color; g.lineWidth = width; g.stroke();
  }

  // ---------- Paint ----------

  function pattern(g, p) {
    g.fillStyle = p.b;
    if (p.pattern === 'stripes') { g.fillRect(-60, -17, 150, 5); g.fillRect(-60, -9, 150, 2.5); }
    if (p.pattern === 'spots') for (let i = 0; i < 14; i++) circle(g, -44 + ((i * 37) % 92), -32 + ((i * 23) % 40), 3.5 + (i % 3) * 2, p.b);
    if (p.pattern === 'stars') for (let i = 0; i < 26; i++) circle(g, -46 + ((i * 41) % 96), -36 + ((i * 17) % 46), i % 5 ? 0.9 : 2.2, p.b);
    if (p.pattern === 'checker') for (let x = 0; x < 18; x++) for (let y = 0; y < 8; y++) if ((x + y) % 2) g.fillRect(-60 + x * 8, -42 + y * 8, 8, 8);
    if (p.pattern === 'flames') {
      for (const [color, k] of [[p.b, 1], ['#ffe14d', 0.6]]) {
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(66, -34);
        for (let i = 0; i < 4; i++) { const y = -28 + i * 11; g.quadraticCurveTo(30, y - 4, 40 - (46 + (i % 2) * 20) * k, y + 3); g.quadraticCurveTo(28, y + 2, 66, y + 8); }
        g.fill();
      }
    }
  }

  // A glossy painted panel: base colour, pattern, light from above and a rim highlight.
  function panel(g, pts, look, r = 6) {
    smooth(g, pts, r);
    g.save();
    g.clip();
    g.fillStyle = look.base;
    g.fillRect(-80, -60, 170, 90);
    if (look.paint) pattern(g, look.paint);
    const ys = pts.map(p => p[1]), top = Math.min(...ys), bottom = Math.max(...ys);
    g.fillStyle = vgrad(g, top, bottom, ['rgba(255,255,255,0.45)', 'rgba(255,255,255,0.05)', 'rgba(0,0,0,0)', 'rgba(0,0,10,0.5)']);
    g.fillRect(-80, -60, 170, 90);
    g.translate(0, 2.5);
    smooth(g, pts, r);
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.lineWidth = 2;
    g.stroke();
    g.restore();
    smooth(g, pts, r);
    ink(g);
  }

  const lamp = (g, x, y, color) => { circle(g, x, y, 7, color + '44'); circle(g, x, y, 3.2, color); circle(g, x - 1, y - 1, 1.2, '#fff'); };

  function tyre(g, x, y, r, spin, rim, knobby) {
    g.save();
    g.translate(x, y);
    g.rotate(spin);
    if (knobby) {
      g.fillStyle = INK;
      for (let i = 0; i < 12; i++) { g.rotate(TAU / 12); g.fillRect(-r * 0.15, -r - 1.5, r * 0.3, r * 0.3); }
    }
    circle(g, 0, 0, knobby ? r - 2 : r, '#24222e');
    ink(g, 1.5);
    g.strokeStyle = '#45424f';
    g.lineWidth = 1.5;
    g.beginPath(); g.arc(0, 0, r * 0.76, 0, TAU); g.stroke();
    circle(g, 0, 0, r * 0.57, shade(rim, -0.35));
    circle(g, 0, 0, r * 0.47, rim);
    g.fillStyle = shade(rim, -0.55);
    for (let i = 0; i < 5; i++) { g.rotate(TAU / 5); g.beginPath(); g.arc(r * 0.28, 0, r * 0.1, 0, TAU); g.fill(); }
    circle(g, 0, 0, r * 0.13, '#f4f6fb');
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = 2;
    g.beginPath(); g.arc(x, y, r * 0.86, Math.PI * 1.15, Math.PI * 1.6); g.stroke();
  }

  // ---------- Driver ----------

  function driver(g, h, id, team, dead) {
    const { x, y } = h, r = h.r + 1, c = TEAM[team];
    box(g, x - 8, y + r - 3, 14, 17, 6, shade(c, -0.25));
    circle(g, x, y, r, vgrad(g, y - r, y + r, ['#ffe0bd', '#f0b285']));
    ink(g, 2);
    // eye and mouth
    if (dead) {
      path(g, [[x + 2, y - 1], [x + 8, y + 5]], false); ink(g, 1.8);
      path(g, [[x + 8, y - 1], [x + 2, y + 5]], false); ink(g, 1.8);
    } else {
      circle(g, x + 5, y + 1, 3, '#fff');
      circle(g, x + 5.8, y + 1.2, 1.7, INK);
      g.beginPath(); g.arc(x + 5, y + 6, 2.5, 0.2, 2.4); ink(g, 1.3);
    }
    const dome = (fill, rr = r + 2) => {
      g.beginPath(); g.arc(x - 0.5, y - 1, rr, Math.PI * 0.82, Math.PI * 1.98); g.quadraticCurveTo(x, y - 6, x - rr * 0.65, y + rr * 0.45); g.closePath();
      g.fillStyle = fill; g.fill(); ink(g, 2);
    };
    const gloss = () => { g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2.2; g.beginPath(); g.arc(x - 1, y - 1, r - 2, Math.PI * 1.12, Math.PI * 1.5); g.stroke(); };
    if (id === 'cone') {
      smooth(g, [[x - r - 3, y - 2], [x - 3, y - r - 18], [x + 3, y - r - 18], [x + r + 3, y - 2]], 3); g.fillStyle = '#ff7a1a'; g.fill(); ink(g, 2);
      path(g, [[x - 7, y - r - 5], [x + 7, y - r - 5], [x + 9, y - r], [x - 9, y - r]]); g.fillStyle = '#fff'; g.fill();
    } else if (id === 'viking') {
      for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(x + s * (r - 2), y - 7); g.quadraticCurveTo(x + s * (r + 11), y - 6, x + s * (r + 8), y - r - 11); g.quadraticCurveTo(x + s * (r + 1), y - r - 1, x + s * 5, y - r + 1); g.closePath();
        g.fillStyle = '#fff1cf'; g.fill(); ink(g, 1.8);
      }
      dome('#9aa6b8'); gloss();
      circle(g, x - 4, y - 5, 1.6, '#ffd54f');
    } else if (id === 'party') {
      path(g, [[x - 9, y - r + 3], [x - 1, y - r - 18], [x + 9, y - r + 3]]); g.fillStyle = '#a45cff'; g.fill(); ink(g, 2);
      bar(g, [[x - 5, y - r - 5], [x + 4, y - r - 3]], 2, '#ffe14d');
      circle(g, x - 1, y - r - 19, 4, '#ffe14d'); ink(g, 1.5);
    } else if (id === 'astro') {
      circle(g, x, y, r + 5, 'rgba(150,215,255,0.28)');
      g.strokeStyle = '#f2f6fb'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, r + 5, 0, TAU); g.stroke();
      gloss();
      bar(g, [[x - 6, y - r - 4], [x - 9, y - r - 12]], 1.5, '#f2f6fb'); lamp(g, x - 9, y - r - 13, '#ff4f6d');
    } else if (id === 'crown') {
      dome(c);
      path(g, [[x - r, y - 6], [x - r - 1, y - r - 11], [x - 5, y - r - 4], [x, y - r - 13], [x + 5, y - r - 4], [x + r + 1, y - r - 11], [x + r, y - 6]]);
      g.fillStyle = vgrad(g, y - r - 12, y - 6, ['#fff3a8', '#e8a613']); g.fill(); ink(g, 1.8);
      circle(g, x, y - r - 2, 2.2, '#ff4f6d');
    } else {
      dome(vgrad(g, y - r - 2, y + 4, [shade(c, 0.35), c, shade(c, -0.3)])); gloss();
      circle(g, x - 5, y, 2.6, '#f4f6fb'); ink(g, 1);
    }
  }

  // ---------- Vehicles ----------

  const wheelsOf = v => v.parts.filter(p => p.wheel);
  const tyres = (g, v, spin, rim, knobby) => wheelsOf(v).forEach(p => tyre(g, p.x, p.y, p.r, spin, rim, knobby));
  const struts = (g, v, y) => wheelsOf(v).forEach(p => bar(g, [[p.x * 0.55, y], [p.x, p.y]], 3.5, '#8a92a6'));
  const glass = (g, pts) => { smooth(g, pts, 3); g.fillStyle = vgrad(g, -36, -14, ['rgba(220,245,255,0.9)', 'rgba(90,150,200,0.75)']); g.fill(); ink(g, 2); };
  const exhaust = (g, x, y, len) => { box(g, x, y, len, 6, 3, vgrad(g, y, y + 6, ['#e4e8f0', '#6d7488'])); circle(g, x + 2, y + 3, 1.8, INK); };

  const RIDES = {
    buggy(g, v, look, spin, head) {
      head();
      bar(g, [[-22, -12], [-18, -40], [6, -42], [20, -10]], 3.5, '#c7cddb');
      struts(g, v, 0);
      exhaust(g, -52, -7, 16);
      panel(g, [[-44, 6], [-42, -10], [-26, -16], [-14, -12], [6, -12], [16, -18], [44, -6], [46, 8], [20, 11], [-20, 11]], look);
      lamp(g, 42, -2, '#ffe680'); lamp(g, -39, -3, '#ff4f6d');
      tyres(g, v, spin, '#ffd23f', true);
    },
    monster(g, v, look, spin, head) {
      head();
      struts(g, v, -12);
      bar(g, [[-34, 12], [34, 12]], 4, '#5c6478');
      box(g, -26, -52, 5, 28, 2, '#c7cddb'); box(g, -27, -56, 7, 5, 2, '#454a59');
      panel(g, [[-48, -4], [-48, -23], [-20, -26], [-14, -38], [14, -38], [26, -24], [48, -20], [50, -4], [24, -2], [-24, -2]], look);
      glass(g, [[2, -35], [13, -35], [22, -24], [2, -24]]);
      box(g, 42, -12, 11, 9, 3, '#c7cddb');
      lamp(g, 46, -16, '#ffe680'); lamp(g, -45, -16, '#ff4f6d');
      tyres(g, v, spin, '#d7dce8', true);
    },
    racer(g, v, look, spin, head) {
      const flick = 8 + 5 * Math.sin(spin * 5);
      if (spin) { path(g, [[-50, -5], [-58 - flick, -1], [-50, 3]]); g.fillStyle = '#ffb020'; g.fill(); path(g, [[-50, -3], [-52 - flick / 2, -1], [-50, 1]]); g.fillStyle = '#fff2a8'; g.fill(); }
      head();
      box(g, -52, -7, 9, 12, 3, '#6d7488');
      bar(g, [[-36, -2], [-42, -20]], 3, '#8a92a6');
      panel(g, [[-52, -24], [-32, -24], [-34, -18], [-52, -17]], look, 3);
      panel(g, [[-46, 6], [-44, -7], [-20, -15], [4, -13], [30, -5], [56, 3], [52, 10], [-30, 10]], look);
      glass(g, [[4, -17], [16, -9], [3, -11]]);
      lamp(g, 47, 2, '#ffe680');
      tyres(g, v, spin, '#ff5a5a', false);
    },
    bike(g, v, look, spin, head) {
      tyres(g, v, spin, '#c7cddb', true);
      bar(g, [[-24, 10], [-6, -4], [10, -2], [0, 10], [-24, 10]], 3.5, '#5c6478');
      box(g, -8, -3, 16, 12, 4, '#8a92a6');
      exhaust(g, -34, 0, 18);
      head();
      bar(g, [[-4, -14], [6, -12], [13, -18]], 4, '#ffd3a8');
      bar(g, [[24, 10], [14, -20], [8, -22]], 3.5, '#c7cddb');
      panel(g, [[-28, -10], [-6, -12], [2, -16], [14, -14], [10, -3], [-8, -2], [-24, -4]], look, 4);
      lamp(g, 17, -14, '#ffe680');
    },
    dozer(g, v, look, spin, head) {
      head();
      box(g, -32, -56, 4, 28, 1, '#454a59'); box(g, 0, -56, 4, 28, 1, '#454a59'); box(g, -38, -60, 48, 7, 3, '#454a59');
      track(g, v, spin);
      panel(g, [[-46, 4], [-46, -26], [-28, -30], [2, -30], [8, -17], [38, -14], [40, 4]], look);
      for (let x = 14; x < 34; x += 6) bar(g, [[x, -10], [x, -1]], 1.5, '#2d3040');
      bar(g, [[30, 2], [50, 2]], 5, '#8a92a6');
      g.beginPath(); g.moveTo(52, -26); g.quadraticCurveTo(40, -2, 52, 19); g.lineTo(63, 19); g.quadraticCurveTo(52, -2, 63, -25); g.closePath();
      g.fillStyle = vgrad(g, -26, 19, ['#f4f6fb', '#9aa3b5', '#666e82']); g.fill(); ink(g);
    },
    forklift(g, v, look, spin, head) {
      head();
      box(g, -26, -50, 4, 32, 1, '#454a59'); box(g, 4, -50, 4, 32, 1, '#454a59'); box(g, -32, -54, 44, 6, 3, '#454a59');
      box(g, 29, -44, 7, 60, 2, '#8a92a6'); box(g, 36, -44, 4, 60, 2, '#666e82');
      bar(g, [[39, -4], [41, 13], [70, 12]], 6, '#c7cddb');
      panel(g, [[-42, 10], [-42, -15], [-28, -19], [6, -19], [10, -6], [28, -4], [28, 10]], look, 8);
      box(g, -42, -2, 12, 8, 2, '#ffd23f');
      lamp(g, -2, -56, '#ffa21f');
      tyres(g, v, spin, '#ffd23f', false);
    },
    tank(g, v, look, spin, head) {
      head();
      bar(g, [[6, -21], [66, -24]], 7, '#8a92a6'); box(g, 62, -30, 10, 12, 2, '#666e82');
      track(g, v, spin);
      panel(g, [[-52, 2], [-42, -13], [38, -13], [52, 2]], look, 5);
      panel(g, [[-26, -12], [-20, -27], [10, -27], [18, -12]], look, 7);
      bar(g, [[-26, -26], [-32, -52]], 1.5, '#c7cddb'); lamp(g, -32, -53, '#ff4f6d');
      circle(g, 0, -19, 4, '#fff'); circle(g, 0, -19, 2, TEAM[look.team]);
    },
    ufo(g, v, look, spin, head) {
      for (const p of wheelsOf(v)) {
        const k = 1 + 0.2 * Math.sin(spin * 3 + p.x);
        path(g, [[p.x - 6, p.y], [p.x + 6, p.y], [p.x + 11 * k, p.y + 15], [p.x - 11 * k, p.y + 15]]);
        g.fillStyle = vgrad(g, p.y, p.y + 15, ['rgba(130,245,255,0.8)', 'rgba(130,245,255,0)']); g.fill();
      }
      head();
      g.beginPath(); g.ellipse(0, -14, 24, 24, 0, Math.PI, TAU); g.fillStyle = 'rgba(170,230,255,0.25)'; g.fill(); ink(g, 2);
      panel(g, [[-52, 1], [-30, -11], [-16, -15], [16, -15], [30, -11], [52, 1], [30, 11], [-30, 11]], look, 9);
      for (let i = -2; i <= 2; i++) lamp(g, i * 18, 1, (Math.floor(spin) + i) & 1 ? '#ffe14d' : '#7ff5ff');
    },
  };

  function track(g, v, spin) {
    const w = wheelsOf(v), x0 = w[0].x, x1 = w[w.length - 1].x, a = Math.min(x0, x1), b = Math.max(x0, x1);
    box(g, a - 15, -2, b - a + 30, 30, 15, '#24222e', 2.5);
    g.setLineDash([5, 4]);
    g.lineDashOffset = -spin * 9;
    Gfx.roundRect(g, a - 13, 0, b - a + 26, 26, 13); g.strokeStyle = '#6a6678'; g.lineWidth = 3; g.stroke();
    g.setLineDash([]);
    w.forEach(p => tyre(g, p.x, p.y, p.r - 3, spin, '#9aa3b5', false));
  }

  // Draws a vehicle at the origin facing right; the caller translates, rotates and mirrors.
  function drawCar(g, v, paintId, helmetId, team, spin = 0, dead = false) {
    // Wheels animate in eight steps, so each car only ever needs a handful of sprites.
    const frame = ((Math.floor(spin * 5) % 8) + 8) % 8;
    put(g, sprite(`${v.id}:${paintId}:${helmetId}:${team}:${frame}:${dead}`, 90, s => paintCar(s, v, paintId, helmetId, team, frame * 0.21, dead)));
  }

  function paintCar(g, v, paintId, helmetId, team, spin, dead) {
    const paint = PAINTS.find(p => p.id === paintId && p.a);
    const look = { team, paint, base: paint ? paint.a : TEAM[team] };
    RIDES[v.id](g, v, look, spin, () => driver(g, v.head, helmetId, team, dead));
    // The team colour stays visible under any paint job.
    if (paint) { box(g, -20, -7, 14, 7, 3, TEAM[team], 1.5); }
  }

  // ---------- Scenery ----------

  const W = 960, H = 600, PAD = 48, PX = 3, RES = 1 / PX;
  function layer() {
    const c = document.createElement('canvas');
    c.width = (W + PAD * 2) * RES;
    c.height = (H + PAD * 2) * RES;
    const g = c.getContext('2d');
    g.scale(RES, RES);
    g.translate(PAD, PAD);
    return { c, g };
  }
  const blit = (g, l) => g.drawImage(l.c, -PAD, -PAD, W + PAD * 2, H + PAD * 2);

  // ---------- Pixel art ----------

  // Snaps a small canvas to a limited palette with hard edges. `dither` breaks gradients into the
  // classic checker bands; `outline` adds a one-pixel dark border round whatever is drawn.
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function crunch(c, { dither = 0, outline = false } = {}) {
    const g = c.getContext('2d'), img = g.getImageData(0, 0, c.width, c.height), d = img.data, w = c.width, step = 28;
    for (let i = 0; i < d.length; i += 4) {
      const n = i / 4, nudge = dither ? (BAYER[(n % w) % 4 + (((n / w) | 0) % 4) * 4] / 16 - 0.5) * dither : 0;
      d[i + 3] = d[i + 3] < 110 ? 0 : 255;
      for (let k = 0; k < 3; k++) d[i + k] = Math.round((d[i + k] + nudge) / step) * step;
    }
    if (outline) {
      const solid = new Uint8Array(d.length / 4);
      for (let n = 0; n < solid.length; n++) solid[n] = d[n * 4 + 3] ? 1 : 0;
      for (let n = 0; n < solid.length; n++) {
        if (solid[n]) continue;
        if ((n % w && solid[n - 1]) || (n % w < w - 1 && solid[n + 1]) || solid[n - w] || solid[n + w]) d.set([21, 18, 31, 255], n * 4);
      }
    }
    g.putImageData(img, 0, 0);
  }

  // A sprite is painted in world units around (0, 0), then shrunk to pixel size and cached.
  const sprites = new Map();
  function sprite(key, half, paint) {
    let c = sprites.get(key);
    if (!c) {
      if (sprites.size > 600) sprites.clear();
      c = document.createElement('canvas');
      c.width = c.height = Math.ceil((half * 2) / PX);
      const g = c.getContext('2d', { willReadFrequently: true });
      g.translate(c.width / 2, c.height / 2);
      g.scale(RES, RES);
      paint(g);
      crunch(c, { outline: true });
      sprites.set(key, c);
    }
    return c;
  }
  const put = (g, c) => {
    const s = c.width * PX;
    g.imageSmoothingEnabled = false;
    g.drawImage(c, -s / 2, -s / 2, s, s);
  };

  function glow(g, x, y, r, color) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, color);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function ridge(g, base, amp, color, rand, jag) {
    g.beginPath();
    g.moveTo(-PAD, H + PAD);
    let y = base;
    for (let x = -PAD; x <= W + PAD + jag; x += jag) {
      y = base + (rand() - 0.5) * amp * 2;
      if (jag > 60) g.quadraticCurveTo(x - jag / 2, y - amp, x, y); else g.lineTo(x, y);
    }
    g.lineTo(W + PAD, H + PAD);
    g.fillStyle = color;
    g.fill();
  }
  function skyline(g, base, color, lit, rand) {
    for (let x = -PAD; x < W + PAD;) {
      const w = 40 + rand() * 46, h = 70 + rand() * 190;
      g.fillStyle = color;
      g.fillRect(x, base - h, w, h + H);
      if (rand() < 0.35) g.fillRect(x + w / 2 - 1, base - h - 22, 2, 22);
      g.fillStyle = lit;
      for (let wy = base - h + 10; wy < base; wy += 17) for (let wx = x + 7; wx < x + w - 9; wx += 13) if (rand() < 0.28) g.fillRect(wx, wy, 6, 8);
      x += w + 4;
    }
  }

  function scenery(map) {
    const { c, g } = layer(), rand = rng(map.id.length * 977 + 13);
    g.fillStyle = vgrad(g, 0, H, [map.sky[0], map.sky[1]]);
    g.fillRect(-PAD, -PAD, W + PAD * 2, H + PAD * 2);
    const stars = n => { for (let i = 0; i < n; i++) circle(g, rand() * W, rand() * 380, rand() * 1.4 + 0.3, `rgba(255,255,255,${0.3 + rand() * 0.6})`); };
    if (map.id === 'bowl') {
      glow(g, 480, 420, 420, 'rgba(255,200,120,0.75)');
      circle(g, 480, 400, 80, '#ffd98a');
      skyline(g, 430, '#8a5a78', 'rgba(255,214,150,0.5)', rand);
      skyline(g, 500, '#4a3358', 'rgba(255,214,120,0.7)', rand);
      for (const [x, y] of [[70, 470], [875, 460]]) for (let i = 0; i < 7; i++) box(g, x - 40 + rand() * 50, y - i * 15, 56 + rand() * 24, 15, 4, '#33233c', 0);
    } else if (map.id === 'hills') {
      glow(g, 780, 100, 200, 'rgba(255,250,200,0.8)');
      circle(g, 780, 100, 42, '#fff6c2');
      ridge(g, 360, 55, '#a8d3c8', rand, 190);
      ridge(g, 420, 45, '#7dbb8c', rand, 150);
      ridge(g, 480, 35, '#579d66', rand, 120);
      for (let i = 0; i < 26; i++) {
        const x = rand() * W, y = 450 + rand() * 70;
        g.fillStyle = '#4a3424'; g.fillRect(x - 2, y, 4, 18);
        for (const [dx, dy, r] of [[0, -6, 13], [-8, 2, 10], [8, 2, 10]]) circle(g, x + dx, y + dy, r, '#356f48');
      }
    } else if (map.id === 'roofs') {
      stars(120);
      glow(g, 160, 100, 160, 'rgba(190,200,255,0.45)');
      circle(g, 160, 100, 36, '#eef0ff'); circle(g, 148, 92, 8, '#d3d6ee'); circle(g, 172, 112, 5, '#d3d6ee');
      skyline(g, 440, '#33275c', 'rgba(255,200,240,0.45)', rand);
      skyline(g, 540, '#1b1638', 'rgba(130,235,255,0.6)', rand);
      glow(g, 480, 640, 360, 'rgba(255,80,180,0.45)');
    } else if (map.id === 'ice') {
      for (const [y, color] of [[110, 'rgba(110,255,200,0.35)'], [165, 'rgba(150,170,255,0.3)']]) {
        for (let x = -PAD; x < W + PAD; x += 6) { g.fillStyle = color; g.globalAlpha = 0.4 + 0.4 * Math.sin(x * 0.03 + y); g.fillRect(x, y + Math.sin(x * 0.012) * 40, 5, 70); }
        g.globalAlpha = 1;
      }
      for (const [base, color] of [[390, '#8fb4d6'], [460, '#6b93bd']]) {
        for (let x = -60; x < W + 60; x += 150) {
          const px = x + rand() * 60, py = base - 90 - rand() * 90;
          path(g, [[px - 150, H], [px, py], [px + 150, H]]); g.fillStyle = color; g.fill();
          path(g, [[px - 34, py + 55], [px, py], [px + 34, py + 55], [px + 12, py + 42], [px, py + 58], [px - 14, py + 42]]); g.fillStyle = '#f4fbff'; g.fill();
        }
      }
    } else if (map.id === 'moon') {
      stars(220);
      glow(g, 770, 120, 130, 'rgba(90,160,255,0.55)');
      circle(g, 770, 120, 56, '#3f86f0');
      g.save(); g.beginPath(); g.arc(770, 120, 56, 0, TAU); g.clip();
      for (const [x, y, r] of [[750, 100, 22], [792, 130, 18], [756, 152, 14]]) circle(g, x, y, r, '#5ec27e');
      circle(g, 800, 150, 66, 'rgba(0,0,30,0.4)'); g.restore();
      ridge(g, 440, 40, '#2b2f4a', rand, 70);
      for (const x of [160, 330, 690]) { g.beginPath(); g.arc(x, 478, 46, Math.PI, TAU); g.fillStyle = '#454c74'; g.fill(); ink(g, 2); for (let i = -1; i <= 1; i++) lamp(g, x + i * 20, 466, '#8ff0ff'); }
      ridge(g, 500, 22, '#3a3e58', rand, 55);
    } else {
      glow(g, 480, 250, 380, 'rgba(255,120,40,0.55)');
      path(g, [[170, H], [420, 210], [455, 232], [480, 214], [515, 236], [545, 208], [800, H]]); g.fillStyle = '#3d151f'; g.fill();
      bar(g, [[455, 232], [446, 290], [462, 340], [430, 430]], 6, '#ff7a1f');
      bar(g, [[515, 236], [530, 300], [520, 370], [556, 470]], 5, '#ffab2f');
      for (let i = 0; i < 12; i++) circle(g, 480 + (rand() - 0.5) * 130, 170 - i * 14, 22 + rand() * 26, 'rgba(40,18,28,0.45)');
      ridge(g, 470, 50, '#270d16', rand, 45);
    }
    // A soft vignette pulls the eye to the middle.
    const v = g.createRadialGradient(480, 330, 260, 480, 330, 700);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(8,4,20,0.45)');
    g.fillStyle = v;
    g.fillRect(-PAD, -PAD, W + PAD * 2, H + PAD * 2);
    crunch(c, { dither: 9 });
    return { c, g };
  }

  // ---------- Ground ----------

  const LOOKS = {
    bowl: { fill: ['#9a6a48', '#4d2f2c'], top: '#e8a94f', trim: 'bits' },
    hills: { fill: ['#8a5a35', '#4a2d20'], top: '#7ed348', trim: 'grass' },
    roofs: { fill: ['#4a5078', '#171a30'], top: '#ffcf5c', trim: 'windows' },
    ice: { fill: ['#bfe8fb', '#4f8fbd'], top: '#ffffff', trim: 'ice' },
    moon: { fill: ['#9297aa', '#3b3e50'], top: '#d9ddec', trim: 'craters' },
    volcano: { fill: ['#4b2d33', '#1c0f14'], top: '#ff7a3d', trim: 'cracks' },
  };

  function land(map) {
    const { c, g } = layer(), look = LOOKS[map.id], rand = rng(map.id.length * 131 + 7);
    for (const l of map.lines) {
      const pts = l.pts, first = pts[0], last = pts[pts.length - 1];
      const arena = first[1] < 0;
      const closed = first[0] === last[0] && first[1] === last[1];
      const solid = arena ? [...pts, [W + PAD, -200], [W + PAD, H + PAD], [-PAD, H + PAD], [-PAD, -200]]
        : pts.length === 2 ? [first, last, [last[0], last[1] + 16], [first[0], first[1] + 16]] : pts;
      const top = Math.min(...pts.map(p => Math.max(0, p[1])));
      path(g, solid);
      g.save();
      g.clip();
      g.fillStyle = l.bounce ? vgrad(g, 470, 500, ['#ffe45c', '#ff8a1f']) : vgrad(g, arena ? 340 : top, H, look.fill);
      g.fillRect(-PAD, -200, W + PAD * 2, H + 400);
      if (look.trim === 'windows') {
        for (let y = top + 26; y < H; y += 34) for (let x = 20; x < W; x += 32) box(g, x, y, 17, 20, 2, rand() < 0.35 ? '#ffd978' : '#232844', 1.5);
      } else {
        for (let i = 0; i < 320; i++) {
          const x = rand() * W, y = rand() * H, r = 2 + rand() * 7;
          if (look.trim === 'craters') { circle(g, x, y, r * 1.3, 'rgba(20,22,35,0.35)'); circle(g, x + 1, y + 2, r, 'rgba(255,255,255,0.12)'); }
          else if (look.trim === 'ice') path(g, [[x, y], [x + r * 5, y - r * 2]], false), (g.strokeStyle = 'rgba(255,255,255,0.35)'), (g.lineWidth = 1.5), g.stroke();
          else { circle(g, x, y + 2, r, 'rgba(0,0,0,0.2)'); circle(g, x, y, r * 0.8, 'rgba(255,225,190,0.12)'); }
        }
        if (look.trim === 'cracks') for (let i = 0; i < 34; i++) { const x = rand() * W, y = 330 + rand() * 280; bar(g, [[x, y], [x + 10 - rand() * 20, y + 12], [x + 20 - rand() * 40, y + 28]], 2, '#ff7a1f'); }
      }
      // shade just under the surface
      path(g, pts, false);
      g.lineJoin = g.lineCap = 'round';
      g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 34; g.stroke();
      g.restore();
      // surface
      path(g, pts, closed);
      g.lineJoin = g.lineCap = 'round';
      g.strokeStyle = INK; g.lineWidth = 12; g.stroke();
      g.strokeStyle = l.bounce ? '#ff4f6d' : look.top; g.lineWidth = 8; g.stroke();
      g.save(); g.translate(0, -2); path(g, pts, closed); g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 2; g.stroke(); g.restore();
      for (let k = 1; k < pts.length; k++) {
        const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
        if (bx <= ax || Math.abs(by - ay) > (bx - ax) * 1.2) continue;
        for (let x = ax + 6; x < bx - 4; x += 11) {
          const y = ay + ((by - ay) * (x - ax)) / (bx - ax);
          if (look.trim === 'grass') { path(g, [[x - 4, y - 1], [x - 2 + rand() * 4, y - 8 - rand() * 7], [x + 4, y - 1]]); g.fillStyle = rand() < 0.5 ? '#7ed348' : '#5cb038'; g.fill(); if (rand() < 0.07) circle(g, x, y - 8, 3, '#ffd4ec'); }
          if (look.trim === 'ice' && rand() < 0.3) circle(g, x, y - 1, 3 + rand() * 4, '#fff');
          if (look.trim === 'bits' && rand() < 0.12) box(g, x - 3, y - 8, 4 + rand() * 7, 4, 1, rand() < 0.5 ? '#9aa3b5' : '#c9603f', 1.2);
        }
      }
    }
    crunch(c, { dither: 6 });
    return { c, g };
  }

  let cached = null;
  function stage(map) {
    if (cached?.id !== map.id) cached = { id: map.id, back: scenery(map), front: land(map) };
    return cached;
  }

  function saw(g, x, y, r, time) {
    g.save();
    g.translate(x, y);
    g.rotate(time * 9);
    put(g, sprite(`saw:${r}`, r + 12, s => paintSaw(s, r)));
    g.restore();
  }

  function paintSaw(g, r) {
    g.beginPath();
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU;
      g.lineTo(Math.cos(a) * (r + 5), Math.sin(a) * (r + 5));
      g.lineTo(Math.cos(a + 0.28) * (r - 5), Math.sin(a + 0.28) * (r - 5));
    }
    g.closePath();
    g.fillStyle = vgrad(g, -r, r, ['#f4f6fb', '#868fa3']); g.fill(); ink(g, 2);
    circle(g, 0, 0, r * 0.45, '#c8364a'); ink(g, 2);
    for (let i = 0; i < 3; i++) { g.rotate(TAU / 3); circle(g, r * 0.65, 0, 2.5, INK); }
    circle(g, 0, 0, 4, '#f4f6fb');
  }

  // Thumbnail of a map for the garage.
  function mapPreview(g, map, w, h) {
    const s = stage(map);
    g.drawImage(s.back.c, 0, 0, w, h);
    g.drawImage(s.front.c, 0, 0, w, h);
  }

  return { drawCar, stage, blit, saw, mapPreview, PX, PAD };
})();
