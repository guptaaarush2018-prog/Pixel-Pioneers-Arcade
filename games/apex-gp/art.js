/* Apex GP drawing. Cars are pixel art built from rectangles on a small grid, painted with a
   livery: a body pattern and three colours, a helmet design, a race number and a tyre stripe.
   Three views of each car (rear for the chase camera, front for looking back, top for the
   top-down camera) plus the cockpit. Scenery and backgrounds are drawn once and reused. */
const ApexArt = (() => {
  const TAU = Math.PI * 2;
  const hex = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const shade = (h, k) => {
    const [r, g, b] = hex(h);
    const f = c => Math.max(0, Math.min(255, Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k)));
    return `rgb(${f(r)},${f(g)},${f(b)})`;
  };
  const mix = (a, b, k) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(',')})`; };
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const rr = (c, x, y, w, h, r, fill) => { c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };

  // ---------- Liveries ----------

  // A livery: { pattern, c: [body, second, accent], num, helmet: { d, c: [main, design] }, stripe }.
  function teamLivery(team, num) {
    const pattern = { solaris: 'nose', vanta: 'pinstripe', kestrel: 'stripe', meridian: 'halves', thistle: 'chevron', pioneer: 'stripe' }[team.id] || 'solid';
    return { pattern, c: [team.color, team.dark, team.accent], num, helmet: { d: 'visor', c: [team.dark, team.color] }, stripe: null };
  }
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  // Body colour at a point: u across the car (-1..1), v nose (0) to tail (1), px/py the pixel.
  function paint(L, u, v, px, py) {
    const [c1, c2, c3] = L.c;
    switch (L.pattern) {
      case 'stripe': return Math.abs(u) < 0.2 ? c2 : c1;
      case 'twin': return Math.abs(u) > 0.16 && Math.abs(u) < 0.4 ? c2 : c1;
      case 'halves': return u < 0 ? c1 : c2;
      case 'nose': return v < 0.42 ? c2 : Math.abs(v - 0.45) < 0.03 ? c3 : c1;
      case 'sash': return Math.abs(u - (v * 2.6 - 1.3)) < 0.35 ? c2 : c1;
      case 'chevron': return ((v * 5 + Math.abs(u) * 1.4) % 1) < 0.34 ? c2 : c1;
      case 'fade': { const t = (v - 0.35) / 0.3; return t > 1 || (t > 0 && ((px + py) % 2 === 0 ? t > 0.33 : t > 0.66)) ? c2 : c1; }
      case 'pinstripe': return Math.abs(u) < 0.07 || Math.abs(Math.abs(u) - 0.62) < 0.08 ? c2 : c1;
      case 'checker': return v > 0.5 ? ((Math.floor(px / 2) + Math.floor(py / 2)) % 2 ? c2 : c3) : c1;
      case 'bolt': { const z = Math.abs(((v * 4) % 2) - 1) * 1.2 - 0.6; return Math.abs(u - z) < 0.2 ? c2 : c1; }
      case 'camo': { const h = hash(Math.floor(px / 3), Math.floor(py / 3)); return h < 0.5 ? c1 : h < 0.8 ? c2 : c3; }
      case 'hoops': return Math.floor(v * 9) % 2 ? c2 : c1;
      case 'diagonal': return u + v * 1.6 > 0.85 ? (u + v * 1.6 < 1.05 ? c3 : c2) : c1;
      case 'arrow': { const t = v - Math.abs(u) * 0.3; return t < 0.3 ? c2 : t < 0.36 ? c3 : c1; }
      case 'wave': return u > Math.sin(v * 11) * 0.35 + 0.15 ? c2 : u > Math.sin(v * 11) * 0.35 - 0.05 ? c3 : c1;
      case 'dots': return (Math.floor(px) % 3 === 1 && Math.floor(py) % 3 === 1) ? c2 : (Math.floor(px) % 3 === 2 && Math.floor(py) % 6 === 4) ? c3 : c1;
      case 'edge': return Math.abs(u) > 0.68 ? (Math.abs(u) > 0.86 ? c3 : c2) : c1;
      case 'quarters': return (u < 0) === (v < 0.55) ? c1 : c2;
      case 'speed': { const k = Math.abs(u) * 5; return v > 0.35 + (Math.floor(k) % 3) * 0.17 && Math.floor(k * 2) % 2 === 0 ? c2 : c1; }
      default: return c1;
    }
  }
  const HELMET_DESIGNS = {
    plain: () => 0,
    visor: (x, y) => (y === 1 ? 1 : 0),
    crown: (x, y) => (y === 0 ? 1 : 0),
    split: (x, y, w) => (x >= w / 2 ? 1 : 0),
    star: (x, y, w, h) => (Math.abs(x - (w - 1) / 2) + Math.abs(y - (h - 1) / 2) < 1.6 ? 1 : 0),
    dots: (x, y) => ((x + y * 2) % 3 === 0 ? 1 : 0),
    flame: (x, y, w, h) => (y >= h - 1 - (x % 3) ? 1 : 0),
    chequer: (x, y) => ((x + y) % 2),
  };

  // 3x5 digits for race numbers.
  const DIGITS = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001', '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111'];
  function number(c, n, x, y, col) {
    const s = String(n);
    c.fillStyle = col;
    for (let k = 0; k < s.length; k++) {
      const g = DIGITS[+s[k]];
      for (let i = 0; i < 15; i++) if (g[i] === '1') c.fillRect(x + k * 4 + (i % 3), y + Math.floor(i / 3), 1, 1);
    }
  }

  // Paint a grid of rectangles. Codes: B body (livery), W wing (body colour, lighter), V wing flap
  // (second colour), E endplate (accent), k tyre, g tyre shine, t tyre stripe, d carbon, m halo,
  // H helmet, v visor, L rain light, S shadow.
  function paintParts(c, w, h, L, parts, uvOf, steer = 0) {
    const stripe = L.stripe || '#15161a';
    const helm = L.helmet || { d: 'plain', c: ['#f4f4f4', '#e03a3a'] };
    const hd = HELMET_DESIGNS[helm.d] || HELMET_DESIGNS.plain;
    for (const [x0, y0, pw, ph, code, opt] of parts) {
      for (let y = y0; y < y0 + ph; y++) for (let x = x0; x < x0 + pw; x++) {
        let col;
        switch (code) {
          case 'B': { const [u, v] = uvOf(x, y); col = paint(L, u, v, x, y); break; }
          case 'W': col = shade(L.c[0].startsWith('#') ? L.c[0] : '#888888', 0.1); break;
          case 'V': col = L.c[1]; break;
          case 'E': col = L.c[2]; break;
          case 'k': col = '#15161a'; break;
          case 'g': col = '#2e3038'; break;
          case 't': col = stripe; break;
          case 'd': col = '#1d1f25'; break;
          case 'm': col = '#3a3f4a'; break;
          case 'H': col = hd(x - x0, y - y0, pw, ph) ? helm.c[1] : helm.c[0]; break;
          case 'v': col = '#101218'; break;
          case 'L': col = '#ff3030'; break;
          case 'S': col = 'rgba(0,0,0,0.35)'; break;
          default: col = code;
        }
        if (opt === 'shade') col = shadeAny(col, -0.25);
        c.fillStyle = col;
        c.fillRect(x, y, 1, 1);
      }
    }
  }
  const shadeAny = (col, k) => (col.startsWith('#') ? shade(col, k) : col);

  // Rear view, 48x26. steer -1/0/1 turns the front tyres.
  function rearParts(steer) {
    const s = steer;
    return [
      [3, 24, 42, 2, 'S'],
      [11 + s, 11, 4, 9, 'k'], [33 + s, 11, 4, 9, 'k'],
      [19, 4, 10, 1, 'm'],
      [9, 21, 30, 2, 'd'],
      [12, 15, 24, 6, 'B'], [13, 14, 22, 1, 'B'],
      [19, 8, 10, 13, 'B'], [20, 6, 8, 2, 'B'],
      [21, 5, 6, 4, 'H'],
      [18, 5, 1, 3, 'm'], [29, 5, 1, 3, 'm'],
      [23, 2, 2, 6, 'd'],
      [6, 1, 36, 3, 'W'], [6, 4, 36, 1, 'V'],
      [5, 0, 2, 8, 'E'], [41, 0, 2, 8, 'E'],
      [16, 20, 16, 4, 'd'], [19, 21, 1, 3, 'm'], [23, 21, 1, 3, 'm'], [28, 21, 1, 3, 'm'],
      [23, 18, 2, 2, 'L'],
      [1, 11, 10, 13, 'k'], [37, 11, 10, 13, 'k'],
      [2, 12, 2, 11, 'g'], [38, 12, 2, 11, 'g'],
      [1, 17, 10, 1, 't'], [37, 17, 10, 1, 't'],
    ];
  }
  // Front view (seen in the mirror / looking back), 48x26.
  function frontParts() {
    return [
      [3, 24, 42, 2, 'S'],
      [10, 9, 5, 9, 'k'], [33, 9, 5, 9, 'k'],
      [8, 2, 32, 2, 'W'], [7, 1, 2, 5, 'E'], [39, 1, 2, 5, 'E'],
      [12, 12, 24, 6, 'B'],
      [22, 2, 4, 3, 'd'],
      [21, 5, 6, 5, 'H'], [21, 7, 6, 2, 'v'],
      [19, 6, 10, 1, 'm'], [23, 6, 2, 5, 'm'],
      [19, 10, 10, 3, 'B'], [20, 13, 8, 4, 'B'], [21, 17, 6, 3, 'B'],
      [14, 11, 3, 1, 'd'], [31, 11, 3, 1, 'd'],
      [3, 20, 42, 2, 'W'], [3, 22, 42, 1, 'V'], [2, 18, 2, 6, 'E'], [44, 18, 2, 6, 'E'],
      [1, 12, 9, 12, 'k'], [38, 12, 9, 12, 'k'],
      [2, 13, 2, 10, 'g'], [39, 13, 2, 10, 'g'],
      [1, 18, 9, 1, 't'], [38, 18, 9, 1, 't'],
    ];
  }
  // Top view, nose up, 12x26.
  function topParts() {
    return [
      [0, 3, 2, 5, 'k'], [10, 3, 2, 5, 'k'], [0, 3, 1, 5, 't'], [11, 3, 1, 5, 't'],
      [0, 17, 2, 6, 'k'], [10, 17, 2, 6, 'k'], [0, 17, 1, 6, 't'], [11, 17, 1, 6, 't'],
      [2, 5, 2, 1, 'd'], [8, 5, 2, 1, 'd'], [2, 19, 2, 1, 'd'], [8, 19, 2, 1, 'd'],
      [5, 1, 2, 7, 'B'], [4, 5, 4, 3, 'B'],
      [3, 8, 6, 5, 'B'],
      [2, 12, 8, 7, 'B'],
      [4, 18, 4, 5, 'B'],
      [4, 9, 4, 3, 'd'], [5, 10, 2, 2, 'H'], [4, 9, 4, 1, 'm'],
      [1, 0, 10, 2, 'W'], [1, 1, 10, 1, 'V'], [0, 0, 1, 2, 'E'], [11, 0, 1, 2, 'E'],
      [1, 23, 10, 2, 'W'], [1, 24, 10, 1, 'V'], [0, 22, 1, 4, 'E'], [11, 22, 1, 4, 'E'],
    ];
  }

  const key = L => `${L.pattern}|${L.c.join()}|${L.num}|${L.helmet?.d}|${L.helmet?.c?.join()}|${L.stripe}`;
  const cache = new Map();
  const cached = (k, w, h, fn) => {
    if (!cache.has(k)) {
      if (cache.size > 400) cache.clear();
      const cv = canvas(w, h);
      fn(cv.getContext('2d'));
      cache.set(k, cv);
    }
    return cache.get(k);
  };
  function carRear(L, steer = 0) {
    return cached(`r${steer}${key(L)}`, 48, 26, c => {
      paintParts(c, 48, 26, L, rearParts(steer), (x, y) => [(x - 23.5) / 12, 0.45 + (y / 26) * 0.55]);
      if (L.num != null) number(c, L.num, L.num > 9 ? 20 : 22, 12, L.c[2] === L.c[0] ? L.c[1] : L.c[2]);
    });
  }
  // Seen from behind and a little above (the chase camera): the top of the car foreshortened,
  // with the rear of the car in front of it. 48x40.
  function carChase(L, steer = 0) {
    return cached(`c${steer}${key(L)}`, 48, 40, c => {
      c.imageSmoothingEnabled = false;
      // Top view, nose up, squashed to a third of its length and stretched to the rear's width.
      c.drawImage(carTop(L), 0, 0, 12, 26, 2 + steer, 0, 44, 22);
      c.drawImage(carRear(L, steer), 0, 14);
    });
  }
  function carFront(L) {
    return cached(`f${key(L)}`, 48, 26, c => {
      paintParts(c, 48, 26, L, frontParts(), (x, y) => [(x - 23.5) / 12, (y / 26) * 0.5]);
      if (L.num != null) number(c, L.num, L.num > 9 ? 20 : 22, 12, L.c[2] === L.c[0] ? L.c[1] : L.c[2]);
    });
  }
  function carTop(L) {
    return cached(`t${key(L)}`, 12, 26, c => paintParts(c, 12, 26, L, topParts(), (x, y) => [(x - 5.5) / 4, y / 26]));
  }
  // The top view as a grid of { code, col } for building a voxel car: 12 wide, 26 long, nose first.
  function carGrid(L) {
    const grid = Array.from({ length: 26 }, () => Array(12).fill(null));
    let fill = null;
    const fake = { set fillStyle(v) { fill = v; }, get fillStyle() { return fill; }, fillRect(x, y) { if (grid[y] && x >= 0 && x < 12) grid[y][x] = { col: fill }; } };
    const parts = topParts();
    for (const part of parts) {
      paintParts(fake, 12, 26, L, [part], (x, y) => [(x - 5.5) / 4, y / 26]);
      const [x0, y0, w, h, code] = part;
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (grid[y]?.[x]) grid[y][x].code = code;
    }
    return grid;
  }
  function helmet(h, size = 10) {
    return cached(`h${h.d}${h.c.join()}${size}`, size, size, c => {
      const hd = HELMET_DESIGNS[h.d] || HELMET_DESIGNS.plain;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const dx = x - (size - 1) / 2, dy = y - (size - 1) / 2 + 0.5;
        if (dx * dx + dy * dy > (size / 2) * (size / 2)) continue;
        const vis = y >= size * 0.45 && y < size * 0.68 && x > 1 && x < size - 2;
        c.fillStyle = vis ? '#101218' : hd(Math.floor(x / (size / 6)), Math.floor(y / (size / 4)), 6, 4) ? h.c[1] : h.c[0];
        c.fillRect(x, y, 1, 1);
      }
    });
  }

  // The cockpit: nose cone, front suspension, mirrors and halo. Laid out on a 320x180 grid and
  // drawn at three times that, with smooth edges. Once per livery.
  const bar = (c, x1, y1, x2, y2, w, col) => { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  function cockpit(L) {
    return cached(`k${key(L)}`, 960, 540, c => {
      c.scale(3, 3);
      // Suspension arms out to the front wheels.
      for (const s of [-1, 1]) {
        bar(c, 160 + s * 22, 146, 160 + s * 112, 137, 2.6, '#14151a');
        bar(c, 160 + s * 32, 166, 160 + s * 112, 154, 3.4, '#1d1f25');
        bar(c, 160 + s * 32, 165, 160 + s * 112, 153, 0.8, '#565c6a');
      }
      // Nose cone, widening toward you.
      const nose = () => {
        c.beginPath();
        c.moveTo(154, 114); c.quadraticCurveTo(160, 108, 166, 114);
        c.bezierCurveTo(174, 140, 196, 160, 228, 182);
        c.lineTo(92, 182);
        c.bezierCurveTo(124, 160, 146, 140, 154, 114);
        c.closePath();
      };
      c.save();
      nose(); c.clip();
      for (let y = 108; y < 182; y += 0.67) {
        const k = Math.max(0, (y - 112) / 68), half = 6 + k * k * 36 + k * 30;
        for (let x = 92; x < 228; x += 0.67) {
          c.fillStyle = paint(L, Math.max(-1, Math.min(1, (x - 160) / half)), 0.05 + k * 0.4, Math.floor(x / 2), Math.floor(y / 2));
          c.fillRect(x, y, 0.8, 0.8);
        }
      }
      // Rounded in the light: dark flanks and a shine along the top.
      const side = c.createLinearGradient(100, 0, 220, 0);
      for (const [at, col] of [[0, 'rgba(0,0,0,0.55)'], [0.34, 'rgba(0,0,0,0.05)'], [0.42, 'rgba(255,255,255,0.22)'], [0.56, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.6)']]) side.addColorStop(at, col);
      c.fillStyle = side; c.fillRect(90, 105, 140, 80);
      c.restore();
      c.strokeStyle = '#101115'; c.lineWidth = 1.2; nose(); c.stroke();
      for (const s of [-1, 1]) {
        // Cockpit sides sweeping up at the corners.
        const g = c.createLinearGradient(160 + s * 160, 146, 160 + s * 90, 180);
        g.addColorStop(0, shadeAny(L.c[0], 0.12)); g.addColorStop(1, shadeAny(L.c[0], -0.45));
        c.fillStyle = g;
        c.beginPath(); c.moveTo(160 + s * 84, 182); c.quadraticCurveTo(160 + s * 118, 160, 160 + s * 161, 154); c.lineTo(160 + s * 161, 182); c.closePath(); c.fill();
        bar(c, 160 + s * 88, 180, 160 + s * 160, 154, 2.2, '#14151a');
        // Mirror on a stalk.
        bar(c, 160 + s * 107, 132, 160 + s * 132, 154, 2.6, '#1d1f25');
        const mx = s < 0 ? 40 : 254;
        rr(c, mx, 117, 26, 16, 5, shadeAny(L.c[0], -0.05));
        rr(c, mx + 2, 119, 22, 11, 3.5, '#43536b');
        rr(c, mx + 3, 120, 20, 4, 2, 'rgba(190,215,255,0.3)');
      }
      // Halo: a slim post and the hoop overhead.
      c.fillStyle = '#1d1f25';
      c.beginPath(); c.moveTo(157, 182); c.lineTo(158.8, 6); c.lineTo(161.2, 6); c.lineTo(163, 182); c.fill();
      bar(c, 159.3, 8, 158, 170, 0.7, '#565c6a');
      c.strokeStyle = '#1d1f25'; c.lineWidth = 7;
      c.beginPath(); c.moveTo(34, -6); c.quadraticCurveTo(92, 8, 160, 9); c.quadraticCurveTo(228, 8, 286, -6); c.stroke();
      c.strokeStyle = '#4a505e'; c.lineWidth = 0.9;
      c.beginPath(); c.moveTo(40, -2); c.quadraticCurveTo(96, 10, 160, 11); c.quadraticCurveTo(224, 10, 280, -2); c.stroke();
    });
  }
  // Front tyre seen from the cockpit, with tread that rolls. phase 0..1.
  function cockpitTyre(c, x, y, w, h, phase, stripe) {
    c.save();
    c.beginPath(); c.roundRect(x, y, w, h + 12, 13); c.clip();
    const g = c.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, '#08090b'); g.addColorStop(0.45, '#2b2d34'); g.addColorStop(1, '#0b0c0f');
    c.fillStyle = g;
    c.fillRect(x, y, w, h + 12);
    c.strokeStyle = 'rgba(255,255,255,0.07)'; c.lineWidth = 1;
    for (let i = 0; i < 9; i++) {
      // Grooves bunch up toward the top, where the tyre curves away.
      const t = (i / 9 + phase) % 1, ty = y + Math.sin(t * Math.PI / 2) * h;
      c.beginPath(); c.moveTo(x, ty + 3); c.quadraticCurveTo(x + w / 2, ty - 2, x + w, ty + 3); c.stroke();
    }
    if (stripe) { c.fillStyle = stripe; c.fillRect(x < 160 ? x + w - 5 : x + 2, y, 3, h + 12); }
    c.restore();
  }
  function wheel(L, gear, kmh, drs) {
    const cv = canvas(336, 160), c = cv.getContext('2d');
    c.scale(4, 4);
    // Grips, then the body between them.
    rr(c, 0, 9, 14, 30, 6, '#17181d'); rr(c, 70, 9, 14, 30, 6, '#17181d');
    rr(c, 2, 14, 5, 20, 2.5, shadeAny(L.c[0], -0.1)); rr(c, 77, 14, 5, 20, 2.5, shadeAny(L.c[0], -0.1));
    rr(c, 8, 4, 68, 33, 8, '#24262d');
    rr(c, 10, 5, 64, 2, 1, 'rgba(255,255,255,0.12)');
    rr(c, 22, 11, 40, 18, 2.5, '#06140b');
    c.fillStyle = '#3ddc84';
    c.textAlign = 'center';
    c.font = 'bold 13px monospace'; c.fillText(`${gear}`, 30, 25);
    c.font = 'bold 9px monospace'; c.fillText(`${kmh}`, 50, 23);
    c.font = '4px monospace'; c.fillStyle = '#5a9a74'; c.fillText('KM/H', 50, 27.5);
    for (let i = 0; i < 9; i++) { c.fillStyle = i < 3 ? '#3ddc84' : i < 6 ? '#ff3a3a' : '#4fa0ff'; c.beginPath(); c.arc(26 + i * 4, 8.6, 1.2, 0, TAU); c.fill(); }
    for (const [x, y, col] of [[15, 15, '#ffc53d'], [15, 24, '#4fa0ff'], [69, 15, '#ff5d5d'], [69, 24, '#f4f4f4']]) { c.fillStyle = col; c.beginPath(); c.arc(x, y, 2.4, 0, TAU); c.fill(); }
    rr(c, 13, 30, 9, 4, 1.5, drs ? '#3ddc84' : '#3a3d46');
    return cv;
  }

  // The car from above for the top-down camera: ten times the pixel car's size, with round
  // edges and the livery's pattern.
  function carTopHD(L, side) {
    return cached(`T${side ? 's' : ''}${key(L)}`, 120, 260, c => {
      const stripe = L.stripe || '#e8e8e8';
      // Suspension, then tyres.
      for (const [y, half] of [[54, 46], [70, 46], [184, 46], [204, 46]]) bar(c, 60 - half, y, 60 + half, y, 4, '#1d1f25');
      for (const [x, y, w, h] of [[2, 36, 24, 52], [94, 36, 24, 52], [0, 166, 28, 62], [92, 166, 28, 62]]) {
        rr(c, x, y, w, h, 9, '#141519');
        rr(c, x + 3, y + 4, w - 6, h - 8, 6, '#23252b');
        rr(c, x < 60 ? x + 2 : x + w - 5, y + 8, 3, h - 16, 1.5, stripe);
      }
      const body = () => {
        c.beginPath();
        c.moveTo(56, 6); c.quadraticCurveTo(60, 2, 64, 6);
        c.lineTo(70, 70); c.bezierCurveTo(74, 96, 94, 100, 94, 128); c.lineTo(90, 170);
        c.quadraticCurveTo(82, 196, 72, 226); c.lineTo(48, 226); c.quadraticCurveTo(38, 196, 30, 170);
        c.lineTo(26, 128); c.bezierCurveTo(26, 100, 46, 96, 50, 70);
        c.closePath();
      };
      c.save(); body(); c.clip();
      for (let y = 0; y < 230; y += 3) for (let x = 24; x < 96; x += 3) {
        c.fillStyle = paint(L, (x - 60) / 36, y / 260, Math.floor(x / 10), Math.floor(y / 10));
        c.fillRect(x, y, 3.4, 3.4);
      }
      const g = c.createLinearGradient(24, 0, 96, 0);
      for (const [at, col] of [[0, 'rgba(0,0,0,0.45)'], [0.3, 'rgba(0,0,0,0)'], [0.45, 'rgba(255,255,255,0.2)'], [0.7, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.45)']]) g.addColorStop(at, col);
      c.fillStyle = g; c.fillRect(24, 0, 72, 230);
      c.restore();
      c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = 2; body(); c.stroke();
      // Wings and their endplates.
      rr(c, 10, 8, 100, 16, 5, L.c[1] || L.c[0]); rr(c, 14, 11, 92, 4, 2, L.c[0]);
      rr(c, 18, 230, 84, 22, 5, L.c[1] || L.c[0]); rr(c, 18, 240, 84, 5, 2, '#14151a');
      for (const [x, y, h] of [[8, 4, 26], [106, 4, 26], [14, 224, 32], [100, 224, 32]]) rr(c, x, y, 6, h, 2, L.c[2] || L.c[0]);
      // Cockpit, helmet, halo.
      rr(c, 47, 104, 26, 44, 12, '#14151a');
      const helm = L.helmet || { c: ['#f4f4f4', '#e03a3a'] };
      c.fillStyle = helm.c[0]; c.beginPath(); c.arc(60, 128, 10, 0, TAU); c.fill();
      c.fillStyle = helm.c[1]; c.fillRect(57, 119, 6, 18);
      c.strokeStyle = '#3a3f4a'; c.lineWidth = 4; c.beginPath(); c.arc(60, 126, 14, Math.PI, TAU); c.stroke();
      bar(c, 60, 112, 60, 100, 4, '#3a3f4a');
      if (L.num != null) {
        // Side on, the number is turned so it reads once the picture is rotated.
        c.save(); c.translate(60, 170); if (side) c.rotate(-Math.PI / 2); c.scale(5, 5);
        number(c, L.num, L.num > 9 ? -3.5 : -1.5, -2.5, L.c[2] === L.c[0] ? L.c[1] : L.c[2]); c.restore();
      }
    });
  }

  // ---------- Scenery ----------

  // Each sprite: a canvas plus its width in road units (the road is 2000 either side of centre).
  const tree = (c, cols, trunk = '#5a3a20') => {
    c.fillStyle = trunk; c.fillRect(100, 140, 22, 100);
    for (const [x, y, r, k] of [[70, 110, 60, 0], [150, 100, 60, 0], [110, 70, 70, 1], [110, 130, 55, 2]]) {
      c.fillStyle = cols[k]; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    }
    c.fillStyle = 'rgba(255,255,255,0.14)'; c.beginPath(); c.arc(90, 50, 30, 0, TAU); c.fill();
  };
  const SPRITES = {
    palm: { w: 180, h: 300, world: 900, top: '#3fa04a', draw(c) {
      c.strokeStyle = '#8a6a45'; c.lineWidth = 16; c.lineCap = 'round';
      c.beginPath(); c.moveTo(90, 298); c.quadraticCurveTo(70, 180, 100, 70); c.stroke();
      for (let i = 0; i < 7; i++) {
        const a = -Math.PI / 2 + (i - 3) * 0.55;
        c.fillStyle = i % 2 ? '#2f8a3a' : '#3fa04a';
        c.beginPath(); c.moveTo(100, 70);
        c.quadraticCurveTo(100 + Math.cos(a) * 60, 70 + Math.sin(a) * 40 - 20, 100 + Math.cos(a) * 85, 70 + Math.sin(a) * 30 + 40);
        c.quadraticCurveTo(100 + Math.cos(a) * 50, 70 + Math.sin(a) * 20, 100, 76); c.fill();
      }
    } },
    pine: { w: 140, h: 260, world: 800, top: '#2a6a34', draw(c) {
      c.fillStyle = '#5a3a20'; c.fillRect(62, 220, 16, 40);
      for (let i = 0; i < 4; i++) {
        c.fillStyle = i % 2 ? '#2a6a34' : '#2f7a3a';
        const y = 20 + i * 50;
        c.beginPath(); c.moveTo(70, y); c.lineTo(70 + 30 + i * 12, y + 90); c.lineTo(70 - 30 - i * 12, y + 90); c.fill();
      }
      c.fillStyle = 'rgba(0,0,0,0.15)';
      c.beginPath(); c.moveTo(70, 20); c.lineTo(118, 230); c.lineTo(70, 230); c.fill();
    } },
    snowpine: { w: 140, h: 260, world: 800, top: '#e8f0f4', draw(c) {
      SPRITES.pine.draw(c);
      c.fillStyle = '#f4f8fc';
      for (let i = 0; i < 4; i++) {
        const y = 20 + i * 50;
        c.beginPath(); c.moveTo(70, y); c.lineTo(70 + 14 + i * 5, y + 34); c.lineTo(70 - 14 - i * 5, y + 34); c.fill();
      }
    } },
    oak: { w: 220, h: 240, world: 900, top: '#3a8a3a', draw: c => tree(c, ['#3a8a3a', '#45a045', '#348034']) },
    blossom: { w: 220, h: 240, world: 900, top: '#ffb0d0', draw: c => tree(c, ['#ff9ec8', '#ffc0dc', '#f07ab0'], '#6a4030') },
    autumn: { w: 220, h: 240, world: 900, top: '#e0782a', draw: c => tree(c, ['#d8602a', '#f0a030', '#b8402a']) },
    cactus: { w: 120, h: 200, world: 520, top: '#3f8a4a', draw(c) {
      c.strokeStyle = '#3f8a4a'; c.lineCap = 'round'; c.lineWidth = 26;
      c.beginPath(); c.moveTo(60, 195); c.lineTo(60, 20); c.stroke();
      c.lineWidth = 16;
      c.beginPath(); c.moveTo(60, 110); c.lineTo(25, 110); c.lineTo(25, 60); c.stroke();
      c.beginPath(); c.moveTo(60, 90); c.lineTo(95, 90); c.lineTo(95, 45); c.stroke();
    } },
    rock: { w: 220, h: 140, world: 900, top: '#9a6a4a', draw(c) {
      c.fillStyle = '#9a6a4a';
      c.beginPath(); c.moveTo(10, 138); c.lineTo(30, 60); c.lineTo(80, 20); c.lineTo(150, 30); c.lineTo(200, 80); c.lineTo(212, 138); c.fill();
      c.fillStyle = 'rgba(0,0,0,0.2)';
      c.beginPath(); c.moveTo(150, 30); c.lineTo(200, 80); c.lineTo(212, 138); c.lineTo(130, 138); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.15)';
      c.beginPath(); c.moveTo(30, 60); c.lineTo(80, 20); c.lineTo(90, 50); c.fill();
    } },
    lamp: { w: 80, h: 300, world: 420, top: '#3a3f4a', light: [17, 36], draw(c) {
      c.fillStyle = '#3a3f4a'; c.fillRect(36, 30, 8, 270);
      c.fillRect(10, 26, 40, 6);
      c.fillStyle = '#ffe9a8'; c.fillRect(6, 32, 22, 6);
    } },
    building: { w: 200, h: 320, world: 1800, top: '#8a93a6', draw(c) {
      c.fillStyle = '#8a93a6'; c.fillRect(10, 20, 180, 300);
      c.fillStyle = '#6a7388'; c.fillRect(150, 20, 40, 300);
      for (let y = 36; y < 300; y += 22) for (let x = 22; x < 180; x += 22) {
        c.fillStyle = (x * 7 + y * 3) % 5 ? '#bfe0f8' : '#5a7a9a';
        c.fillRect(x, y, 12, 14);
      }
    } },
    tower: { w: 160, h: 320, world: 1400, top: '#20243a', draw(c) {
      c.fillStyle = '#20243a'; c.fillRect(10, 20, 140, 300);
      for (let y = 34; y < 310; y += 18) for (let x = 20; x < 140; x += 18) {
        c.fillStyle = Math.sin(x * 7.1 + y * 3.3) > 0.1 ? '#ffd86b' : '#2c3150';
        c.fillRect(x, y, 10, 10);
      }
    } },
    hangar: { w: 320, h: 180, world: 2600, top: '#9aa3b0', draw(c) {
      c.fillStyle = '#9aa3b0';
      c.beginPath(); c.moveTo(0, 180); c.lineTo(0, 70); c.quadraticCurveTo(160, -20, 320, 70); c.lineTo(320, 180); c.fill();
      c.fillStyle = '#6a7380'; c.fillRect(60, 90, 200, 90);
      c.strokeStyle = '#5a6370'; c.lineWidth = 3;
      for (let x = 70; x < 260; x += 20) { c.beginPath(); c.moveTo(x, 90); c.lineTo(x, 180); c.stroke(); }
    } },
    tent: { w: 220, h: 140, world: 1300, top: '#f4f4f4', draw(c) {
      for (let i = 0; i < 6; i++) {
        c.fillStyle = i % 2 ? '#f4f4f4' : '#e03a3a';
        c.beginPath(); c.moveTo(110, 10); c.lineTo(i * 36 + 2, 70); c.lineTo(i * 36 + 38, 70); c.fill();
      }
      c.fillStyle = '#e8e2d4'; c.fillRect(10, 70, 200, 70);
      c.fillStyle = '#3a3f4a'; c.fillRect(90, 90, 40, 50);
    } },
    flag: { w: 120, h: 200, world: 520, top: '#cfd5dd', draw(c) {
      c.fillStyle = '#cfd5dd'; c.fillRect(20, 10, 6, 190);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) {
        c.fillStyle = (x + y) % 2 ? '#1b1d22' : '#f4f4f4';
        c.fillRect(26 + x * 14, 12 + y * 14, 14, 14);
      }
    } },
    stand: { w: 320, h: 180, world: 2600, top: '#3a3f4a', draw(c) {
      c.fillStyle = '#3a3f4a'; c.fillRect(0, 40, 320, 140);
      c.fillStyle = '#e03a3a'; c.fillRect(0, 20, 320, 22);
      c.fillStyle = '#f4f4f4'; c.font = '900 16px monospace'; c.textAlign = 'center'; c.fillText('APEX GRAND PRIX', 160, 37);
      const cols = ['#ffc53d', '#4f8cff', '#ff5d5d', '#f4f4f4', '#3ddc84', '#a46bff'];
      for (let r = 0; r < 6; r++) for (let x = 6 + (r % 2) * 5; x < 316; x += 10) {
        c.fillStyle = cols[(x * 7 + r * 13) % cols.length];
        c.fillRect(x - 3, 52 + r * 20, 6, 7);
      }
    } },
    barrier: { w: 200, h: 60, world: 900, top: '#e03a3a', draw(c) {
      for (let i = 0; i < 5; i++) {
        c.fillStyle = i % 2 ? '#f4f4f4' : '#e03a3a';
        c.beginPath(); c.ellipse(20 + i * 40, 44, 20, 14, 0, 0, TAU); c.fill();
        c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.ellipse(20 + i * 40, 40, 10, 5, 0, 0, TAU); c.fill();
      }
      c.fillStyle = '#1b1d22'; c.fillRect(0, 54, 200, 6);
    } },
    wall: { w: 200, h: 70, world: 1100, top: '#b8bcc4', draw(c) {
      c.fillStyle = '#b8bcc4'; c.fillRect(0, 20, 200, 50);
      c.fillStyle = '#8a8f99'; c.fillRect(0, 58, 200, 12);
      c.fillStyle = '#cfd3da'; c.fillRect(0, 0, 200, 20);
      c.strokeStyle = '#6a6f79'; c.lineWidth = 2;
      for (let y = 4; y < 20; y += 5) { c.beginPath(); c.moveTo(0, y); c.lineTo(200, y); c.stroke(); }
    } },
  };
  const spriteCache = new Map();
  function sprite(kind, board) {
    const k = kind + (board ? board[0] : '');
    if (spriteCache.has(k)) return spriteCache.get(k);
    let out;
    if (kind === 'billboard' || kind === 'wallboard') {
      const wall = kind === 'wallboard';
      const cv = canvas(260, wall ? 80 : 170), c = cv.getContext('2d');
      if (!wall) { c.fillStyle = '#3a3f4a'; c.fillRect(40, 90, 10, 80); c.fillRect(210, 90, 10, 80); }
      rr(c, 4, 4, 252, wall ? 72 : 100, wall ? 2 : 8, board[1]);
      c.fillStyle = board[2]; c.font = `900 ${wall ? 30 : 34}px monospace`; c.textAlign = 'center';
      c.fillText(board[0], 130, wall ? 52 : 68, 230);
      out = { img: cv, world: wall ? 1300 : 1300, top: board[1] };
    } else {
      const s = SPRITES[kind], cv = canvas(s.w, s.h);
      s.draw(cv.getContext('2d'));
      out = { img: cv, world: s.world, top: s.top, light: s.light && [s.light[0] / s.w, s.light[1] / s.h] };
    }
    spriteCache.set(k, out);
    return out;
  }

  // ---------- Backgrounds ----------

  const NIGHT = { sky: ['#060a1e', '#1a1f48'] };
  // Sky plus two parallax layers, each twice as wide as the screen so they wrap as the road
  // bends; every ridge repeats once per screen width, so there is no seam. Drawn at K times
  // the screen grid. night: darker colours, stars, a moon, and lit windows in the skyline.
  function backgrounds(theme, W, H, night) {
    const K = 2;
    const paper = w => { const cv = canvas(w * K, H * K), c = cv.getContext('2d'); c.scale(K, K); return [cv, c]; };
    const [sky, s] = paper(W);
    const top = night ? NIGHT.sky : theme.sky;
    const g = s.createLinearGradient(0, 0, 0, H * 0.55);
    g.addColorStop(0, top[0]);
    g.addColorStop(0.55, night ? mix(top[0], top[1], 0.5) : mix(theme.sky[0], theme.sky[1], 0.45));
    g.addColorStop(1, top[1]);
    s.fillStyle = g;
    s.fillRect(0, 0, W, H);
    const disc = (c, x, y, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };
    const glow = (x, y, r, col) => {
      const gr = s.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(255,255,255,0)');
      s.fillStyle = gr; s.fillRect(x - r, y - r, r * 2, r * 2);
    };
    if (night) {
      for (let i = 0; i < 260; i++) disc(s, hash(i, 1) * W, hash(i, 2) * H * 0.46, 0.5 + (hash(i, 3) > 0.93 ? 0.9 : hash(i, 4) * 0.5), `rgba(255,255,255,${0.25 + hash(i, 5) * 0.7})`);
      glow(W * 0.78, H * 0.14, 90, 'rgba(200,210,255,0.28)');
      disc(s, W * 0.78, H * 0.14, 22, '#f4f0d8');
      disc(s, W * 0.78 - 6, H * 0.14 - 4, 4, 'rgba(160,160,140,0.35)');
      disc(s, W * 0.78 + 7, H * 0.14 + 6, 6, 'rgba(160,160,140,0.3)');
    } else if (theme.sun) {
      glow(W * 0.7, H * 0.18, 150, 'rgba(255,245,200,0.55)');
      disc(s, W * 0.7, H * 0.18, 26, theme.sun);
      // Clouds: soft heaps of round puffs, shaded underneath.
      for (let i = 0; i < 7; i++) {
        const x = (i * 151 + hash(i, 7) * 80) % W, y = 46 + hash(i, 8) * 100, size = 0.6 + hash(i, 9) * 0.8;
        for (const [dy, col] of [[4, 'rgba(120,140,190,0.16)'], [0, 'rgba(255,255,255,0.62)']]) {
          s.fillStyle = col;
          s.beginPath();
          for (const [dx, oy, r] of [[-34, 6, 13], [-16, -2, 19], [6, -8, 23], [28, 0, 17], [44, 7, 11], [4, 7, 17]]) {
            s.moveTo(x + dx * size + r * size, y + (oy + dy) * size);
            s.arc(x + dx * size, y + (oy + dy) * size, r * size, 0, TAU);
          }
          s.fill();
        }
      }
    }
    const dim = col => (night ? mix(col, '#0a0e24', 0.62) : col);
    const horizon = H * 0.52;
    const wave = (x, k, p) => Math.sin(TAU * k * x / W + p);
    const layer = fn => { const [cv, c] = paper(W * 2); fn(c, W * 2); return cv; };
    const ridge = (c, w, yOf, fill) => {
      c.fillStyle = fill;
      c.beginPath(); c.moveTo(0, horizon + 8);
      for (let x = 0; x <= w; x += 3) c.lineTo(x, yOf(x));
      c.lineTo(w, horizon + 8); c.closePath(); c.fill();
    };
    const shaded = (c, col, from) => {
      const gr = c.createLinearGradient(0, from, 0, horizon);
      gr.addColorStop(0, col); gr.addColorStop(1, night ? mix(theme.far, '#0a0e24', 0.45) : mix(theme.far, theme.fog, 0.6));
      return gr;
    };
    const far = layer((c, w) => {
      const back = x => horizon - 96 - Math.abs(wave(x, 2, 0.6)) * 62 - wave(x, 7, 2) * 14 - wave(x, 19, 1) * 5;
      const front = x => horizon - 46 - Math.abs(wave(x, 3, 2.1)) * 54 - wave(x, 11, 0.3) * 11 - wave(x, 29, 2) * 3;
      ridge(c, w, back, shaded(c, dim(mix(theme.far, theme.sky[1], 0.45)), horizon - 160));
      if (theme.snowcaps) {
        c.save(); c.beginPath();
        for (let x = 0; x <= w; x += 3) c.lineTo(x, back(x));
        for (let x = w; x >= 0; x -= 3) c.lineTo(x, Math.max(back(x), horizon - 138 + wave(x, 23, 0) * 9));
        c.fillStyle = night ? '#8a94b0' : '#f4f8fc'; c.fill(); c.restore();
      }
      ridge(c, w, front, shaded(c, dim(theme.far), horizon - 110));
    });
    const mid = layer((c, w) => {
      if (theme.skyline) {
        for (let row = 0; row < 2; row++) for (let i = 0; i < w / 40; i++) {
          const j = i % (W / 40), x = i * 40 + row * 18;
          const bh = 34 + hash(j, row) * (row ? 78 : 128);
          const col = dim(row ? theme.mid : mix(theme.mid, theme.sky[1], 0.35));
          c.fillStyle = col; c.fillRect(x, horizon - bh, 34, bh + 8);
          if (hash(j, row + 5) > 0.6) c.fillRect(x + 15, horizon - bh - 16, 3, 16);
          c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(x + 26, horizon - bh, 8, bh + 8);
          for (let y = horizon - bh + 6; y < horizon - 6; y += 9) for (let wx = x + 4; wx < x + 28; wx += 7) {
            const lit = hash(wx % W, y) > 0.55;
            c.fillStyle = night ? (lit ? '#ffd86b' : 'rgba(255,255,255,0.05)') : `rgba(255,255,255,${lit ? 0.3 : 0.12})`;
            c.fillRect(wx, y, 4, 5);
          }
        }
      } else {
        const hill = x => horizon - 24 - Math.abs(wave(x, 4, 1)) * 34 - wave(x, 13, 2) * 6;
        ridge(c, w, hill, dim(theme.mid));
        // A treeline or boulders along the crest, by what grows here.
        const conifer = theme.sprites.some(k => /pine/.test(k)), leafy = theme.sprites.some(k => /oak|palm|blossom|autumn/.test(k));
        if (conifer || leafy) for (let x = 0; x < w; x += 7) {
          const j = x % W, y = hill(x) + 3 + hash(j, 2) * 9, h = 8 + hash(j, 3) * 11;
          c.fillStyle = dim(shadeAny(theme.mid, hash(j, 4) * 0.22 - 0.16));
          if (conifer) { c.beginPath(); c.moveTo(x, y - h); c.lineTo(x + 5, y + 2); c.lineTo(x - 5, y + 2); c.fill(); }
          else disc(c, x, y - h * 0.3, h * 0.45, c.fillStyle);
        }
      }
      if (theme.sea) {
        c.fillStyle = dim(theme.sea);
        c.fillRect(0, horizon - 9, w, 17);
        c.fillStyle = night ? 'rgba(255,230,160,0.25)' : 'rgba(255,255,255,0.45)';
        for (let x = 0; x < w; x += 16) c.fillRect(x, horizon - 6 + hash(x % W, 6) * 9, 3 + hash(x % W, 7) * 9, 1.5);
      }
    });
    return { sky, far, mid, horizon };
  }

  return { carRear, carChase, carFront, carGrid, carTop, carTopHD, helmet, cockpit, cockpitTyre, wheel, sprite, backgrounds, teamLivery, shade, mix, paint, number };
})();
