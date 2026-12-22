/* Oddball's pool table, drawn on a canvas behind the question card. A hundred cream balls stand
   for a hundred players: when an answer goes in, the one-eyed cue ball breaks the pack and
   everyone who'd have said something else is potted, leaving the ones who'd say the same. */
const OddTable = (() => {
  const TAU = Math.PI * 2, BALLS = 100;
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // A shaded ball, pre-drawn once per size and colour.
  const sprites = new Map();
  function sprite(r, color, dpr) {
    const key = r.toFixed(1) + color + dpr;
    if (sprites.has(key)) return sprites.get(key);
    const c = document.createElement('canvas'), s = Math.ceil(r * 2.6 * dpr);
    c.width = c.height = s;
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    const m = s / dpr / 2;
    let f = g.createRadialGradient(m + r * 0.15, m + r * 0.28, r * 0.5, m + r * 0.15, m + r * 0.28, r * 1.15);
    f.addColorStop(0, 'rgba(0,20,10,.55)'); f.addColorStop(1, 'rgba(0,20,10,0)');
    g.fillStyle = f; g.fillRect(0, 0, m * 2, m * 2);
    g.fillStyle = color;
    g.beginPath(); g.arc(m, m, r, 0, TAU); g.fill();
    f = g.createRadialGradient(m - r * 0.35, m - r * 0.4, r * 0.1, m, m, r);
    f.addColorStop(0, 'rgba(255,255,255,.55)'); f.addColorStop(0.35, 'rgba(255,255,255,.08)'); f.addColorStop(0.72, 'rgba(60,30,0,.08)'); f.addColorStop(1, 'rgba(50,20,0,.45)');
    g.fillStyle = f;
    g.beginPath(); g.arc(m, m, r, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,.8)';
    g.beginPath(); g.ellipse(m - r * 0.36, m - r * 0.45, r * 0.2, r * 0.12, -0.7, 0, TAU); g.fill();
    if (sprites.size > 60) sprites.clear();
    sprites.set(key, c);
    return c;
  }

  function create(canvas, { onHit } = {}) {
    const g = canvas.getContext('2d');
    let W = 0, H = 0, dpr = 1, rail = 20, felt = null, r = 8, pockets = [];
    let zone = { x: 0, y: 0, w: 100, h: 100 };
    let balls = [], sparks = [], shot = null, raf = 0, last = 0;
    const cue = { x: 0, y: 0, vx: 0, vy: 0, r: 18, spin: 0, mood: 'idle', look: 0, eye: 0, blink: 2, hop: 0 };

    // ---------- Table ----------

    function paintFelt() {
      felt = document.createElement('canvas');
      felt.width = canvas.width; felt.height = canvas.height;
      const f = felt.getContext('2d');
      f.scale(dpr, dpr);
      const rr = (x, y, w, h, q) => { f.beginPath(); f.roundRect(x, y, w, h, q); };
      // Wooden rail
      let k = f.createLinearGradient(0, 0, 0, H);
      k.addColorStop(0, '#8a4a22'); k.addColorStop(0.5, '#6b3516'); k.addColorStop(1, '#4b230d');
      f.fillStyle = k; rr(0, 0, W, H, rail * 1.1); f.fill();
      f.save(); f.clip();
      f.globalAlpha = 0.16; f.strokeStyle = '#2a1206';
      for (let i = 0; i < 26; i++) {   // grain, along each rail
        const o = (i / 26) * rail, w = Math.sin(i * 12.9) * 2;
        f.lineWidth = 0.6 + (i % 3) * 0.4;
        for (const y of [o, H - o]) { f.beginPath(); f.moveTo(0, y); f.bezierCurveTo(W * 0.3, y + w, W * 0.6, y - w, W, y); f.stroke(); }
        for (const x of [o, W - o]) { f.beginPath(); f.moveTo(x, rail); f.bezierCurveTo(x + w, H * 0.3, x - w, H * 0.6, x, H - rail); f.stroke(); }
      }
      f.restore();
      f.strokeStyle = 'rgba(255,214,160,.35)'; f.lineWidth = 1.2; rr(1, 1, W - 2, H - 2, rail * 1.05); f.stroke();
      // Cushion, then the cloth under a lamp
      const c = rail * 0.42;
      f.fillStyle = '#0a5a3b'; rr(rail - c, rail - c, W - 2 * (rail - c), H - 2 * (rail - c), 8); f.fill();
      f.fillStyle = 'rgba(255,255,255,.14)'; f.fillRect(rail, H - rail, W - 2 * rail, 1.5);
      k = f.createRadialGradient(W / 2, H * 0.42, 20, W / 2, H * 0.5, Math.max(W, H) * 0.68);
      k.addColorStop(0, '#2cae76'); k.addColorStop(0.45, '#1a8558'); k.addColorStop(1, '#0a4a33');
      f.fillStyle = k; f.fillRect(rail, rail, W - 2 * rail, H - 2 * rail);
      f.save(); f.beginPath(); f.rect(rail, rail, W - 2 * rail, H - 2 * rail); f.clip();
      f.globalAlpha = 0.05;
      for (let i = 0; i < W * H / 260; i++) { f.fillStyle = i % 2 ? '#fff' : '#000'; f.fillRect(Math.random() * W, Math.random() * H, 1.4, 0.8); }
      f.restore();
      k = f.createLinearGradient(0, rail, 0, rail + 16);
      k.addColorStop(0, 'rgba(0,25,14,.5)'); k.addColorStop(1, 'rgba(0,25,14,0)');
      f.fillStyle = k; f.fillRect(rail, rail, W - 2 * rail, 16);
      // Diamonds on the rail
      f.fillStyle = '#f7e3bd';
      const gem = (x, y) => { const s = rail * 0.13; f.beginPath(); f.moveTo(x, y - s); f.lineTo(x + s, y); f.lineTo(x, y + s); f.lineTo(x - s, y); f.fill(); };
      for (let i = 1; i < 8; i++) if (i !== 4) { gem(W * i / 8, rail * 0.3); gem(W * i / 8, H - rail * 0.3); }
      for (let i = 1; i < 4; i++) { gem(rail * 0.3, H * i / 4); gem(W - rail * 0.3, H * i / 4); }
      // Pockets
      for (const p of pockets) {
        k = f.createRadialGradient(p.x, p.y, p.r * 0.2, p.x, p.y, p.r);
        k.addColorStop(0, '#000'); k.addColorStop(0.75, '#07100c'); k.addColorStop(1, '#1b1410');
        f.fillStyle = k; f.beginPath(); f.arc(p.x, p.y, p.r, 0, TAU); f.fill();
        f.strokeStyle = 'rgba(214,170,110,.55)'; f.lineWidth = 1.5; f.stroke();
      }
    }

    function resize() {
      const b = canvas.getBoundingClientRect();
      if (!b.width || !b.height) return;
      dpr = Math.min(2, devicePixelRatio || 1);
      W = b.width; H = b.height;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      rail = W < 560 ? 14 : 24;
      canvas.style.borderRadius = rail * 1.1 + 'px';   // so the CSS shadow follows the rail's corners
      const q = rail * 0.95, i = rail * 0.85;
      pockets = [[i, i], [W - i, i], [i, H - i], [W - i, H - i], ...(W > H ? [[W / 2, i * 0.75], [W / 2, H - i * 0.75]] : [[i * 0.75, H / 2], [W - i * 0.75, H / 2]])].map(([x, y]) => ({ x, y, r: q }));
      paintFelt();
    }

    // ---------- Balls ----------

    // The pack: the hundred spots nearest the middle of a honeycomb.
    function rack() {
      shot = null; sparks = [];
      r = Math.max(3, Math.min(zone.h / 22, zone.w / 36, 11));
      cue.r = Math.max(13, Math.min(r * 2.5, zone.h * 0.3));
      const cx = zone.x + zone.w * 0.62, cy = zone.y + zone.h / 2, spots = [];
      for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) spots.push([(i + (j & 1) / 2) * r * 2.04, j * r * 1.77]);
      spots.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
      balls = spots.slice(0, BALLS).map(([x, y]) => ({ x: cx + x, y: cy + y, vx: 0, vy: 0, s: 1, goal: null, at: 0 }));
      Object.assign(cue, { x: zone.x + Math.max(cue.r + 4, zone.w * 0.16), y: cy, vx: 0, vy: 0, spin: 0 });
    }

    // Breaks the pack and pots all but `remain`. onCount(n) runs as balls drop, done() at the end.
    function strike({ remain, color, party = false, onCount, done }) {
      if (balls.length < BALLS) rack();
      if (still() || document.hidden) {
        balls = balls.slice(0, remain).map(b => ({ ...b, x: zone.x + Math.random() * zone.w, y: zone.y + Math.random() * zone.h }));
        onCount?.(remain); done?.(); wake(); return;
      }
      const order = balls.map((_, i) => i).sort(() => Math.random() - 0.5);
      shot = { t: 0, hit: false, go: order.slice(remain), remain, color, party, onCount, done, left: BALLS };
      cue.vx = Math.max(700, zone.w * 1.5); cue.vy = (Math.random() - 0.5) * 60;
      wake();
    }

    function step(dt) {
      cue.eye += (cue.look - cue.eye) * Math.min(1, dt * 9);
      cue.blink -= dt; if (cue.blink < -0.13) cue.blink = 1.6 + Math.random() * 3;
      cue.hop = Math.max(0, cue.hop - dt);
      for (const s of sparks) { s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 500 * dt; }
      sparks = sparks.filter(s => s.t < s.life);
      if (!shot && !balls.some(b => b.vx || b.vy)) return;
      if (shot) shot.t += dt;
      const lo = rail, hiX = W - rail, hiY = H - rail;
      const move = b => {
        b.x += b.vx * dt; b.y += b.vy * dt;
        const f = Math.exp(-1.9 * dt); b.vx *= f; b.vy *= f;
        if (Math.hypot(b.vx, b.vy) < 4) b.vx = b.vy = 0;
        const q = b.r || r;
        if (b.x < lo + q) { b.x = lo + q; b.vx = Math.abs(b.vx) * 0.8; } else if (b.x > hiX - q) { b.x = hiX - q; b.vx = -Math.abs(b.vx) * 0.8; }
        if (b.y < lo + q) { b.y = lo + q; b.vy = Math.abs(b.vy) * 0.8; } else if (b.y > hiY - q) { b.y = hiY - q; b.vy = -Math.abs(b.vy) * 0.8; }
      };
      move(cue); cue.spin += cue.vx * dt / cue.r;
      const live = balls.filter(b => b.s > 0 && !b.goal);
      live.forEach(move);
      const hit = (a, b, ra, rb, ma, mb) => {
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, over = ra + rb - d;
        if (over <= 0) return 0;
        const nx = dx / d, ny = dy / d, t = ma + mb;
        a.x -= nx * over * mb / t; a.y -= ny * over * mb / t; b.x += nx * over * ma / t; b.y += ny * over * ma / t;
        const v = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (v <= 0) return 0;
        const j = 1.9 * v / t;
        a.vx -= j * mb * nx; a.vy -= j * mb * ny; b.vx += j * ma * nx; b.vy += j * ma * ny;
        return v;
      };
      let loud = 0;
      for (let i = 0; i < live.length; i++) {
        loud = Math.max(loud, hit(cue, live[i], cue.r, r, 6, 1));
        for (let k = i + 1; k < live.length; k++) if (Math.abs(live[i].x - live[k].x) < 2 * r) loud = Math.max(loud, hit(live[i], live[k], r, r, 1, 1));
      }
      if (shot && !shot.hit && loud > 50) {
        shot.hit = true; shot.t = 0;
        onHit?.('break');
        // Each potted ball heads for a pocket at its own moment.
        shot.go.forEach((i, k) => { balls[i].at = 0.28 + 1.15 * k / Math.max(1, shot.go.length); });
      } else if (loud > 160) onHit?.('clack', Math.min(1, loud / 700));
      if (shot?.hit) {
        for (const i of shot.go) {
          const b = balls[i];
          if (b.s <= 0) continue;
          if (!b.goal && shot.t >= b.at) b.goal = pockets.reduce((m, p) => (Math.hypot(p.x - b.x, p.y - b.y) * (0.7 + Math.random() * 0.6) < Math.hypot(m.x - b.x, m.y - b.y) ? p : m));
          if (!b.goal) continue;
          const dx = b.goal.x - b.x, dy = b.goal.y - b.y, d = Math.hypot(dx, dy), v = Math.max(620, W * 1.1) * dt;
          if (d <= v + 2) {
            b.x = b.goal.x; b.y = b.goal.y; b.s -= dt * 9;
            if (b.s <= 0) { shot.left--; shot.onCount?.(shot.left); if (shot.left % 6 === 0) onHit?.('pot'); }
          } else { b.x += dx / d * v; b.y += dy / d * v; }
        }
        if (shot.left <= shot.remain) finish();
      } else if (shot && shot.t > 1.4) { shot.hit = true; shot.t = 0; shot.go.forEach((i, k) => { balls[i].at = k * 0.01; }); }
    }
    function finish() {
      const s = shot; shot = null;
      balls = balls.filter(b => b.s > 0);
      if (s.party) for (let i = 0; i < 90; i++) {
        const a = Math.random() * TAU, v = 160 + Math.random() * 460;
        sparks.push({ x: cue.x, y: cue.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 260, t: 0, life: 0.8 + Math.random() * 0.9, c: ['#ffc93c', '#f0474f', '#3f8efc', '#9b5de5', '#fff6e0'][i % 5], r: 2 + Math.random() * 4 });
      }
      cue.hop = s.party ? 1.2 : 0;
      s.done?.();
    }

    // ---------- Drawing ----------

    // The mascot: an orange cue ball with one big eye that follows what you type.
    function drawCue() {
      const q = cue.r, low = cue.mood === 'worry', wow = cue.mood === 'wow', sad = cue.mood === 'sad';
      const y = cue.y - (cue.hop ? Math.abs(Math.sin(cue.hop * 9)) * q * 0.7 : 0) , x = cue.x + (low && !still() ? Math.sin(last / 28) * 1.3 : 0);
      const im = sprite(q, '#ff8a1f', dpr), s = im.width / dpr;
      g.drawImage(im, x - s / 2, y - s / 2, s, s);
      g.save();
      g.translate(x, y); g.rotate(Math.abs(cue.vx) > 5 ? cue.spin : 0);
      const er = q * (wow || low ? 0.56 : 0.5), shut = cue.blink < 0 || (sad && cue.blink < 0.2);
      g.save();
      g.translate(q * 0.08, -q * 0.1);
      if (!shut) {
        g.fillStyle = '#fffdf6'; g.beginPath(); g.arc(0, 0, er, 0, TAU); g.fill();
        const px = cue.eye * er * 0.42, py = sad ? er * 0.35 : er * 0.08;
        g.fillStyle = '#23130a'; g.beginPath(); g.arc(px, py, er * (wow ? 0.62 : low ? 0.38 : 0.52), 0, TAU); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(px + er * 0.17, py - er * 0.19, er * 0.16, 0, TAU); g.fill();
        if (sad) { g.fillStyle = '#ee7a12'; g.beginPath(); g.arc(0, 0, er * 1.04, Math.PI * 1.02, Math.PI * 1.98); g.fill(); }
      } else { g.strokeStyle = '#7a3806'; g.lineWidth = q * 0.09; g.lineCap = 'round'; g.beginPath(); g.arc(0, -er * 0.15, er * 0.75, 0.35, Math.PI - 0.35); g.stroke(); }
      g.restore();
      g.strokeStyle = '#7a3806'; g.fillStyle = '#7a2606'; g.lineWidth = q * 0.09; g.lineCap = 'round';
      g.beginPath();
      if (wow) { g.ellipse(q * 0.08, q * 0.66, q * 0.17, q * 0.2, 0, 0, TAU); g.fill(); }
      else if (low) { g.moveTo(-q * 0.12, q * 0.66); g.lineTo(q * 0.28, q * 0.66); g.stroke(); }
      else if (sad) { g.arc(q * 0.08, q * 0.84, q * 0.2, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
      else { g.arc(q * 0.08, q * 0.5, q * 0.24, 0.3, Math.PI - 0.3); g.stroke(); }
      g.restore();
    }
    function draw() {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      if (felt) g.drawImage(felt, 0, 0, W, H);
      const im = sprite(r, '#f6edd8', dpr), base = im.width / dpr;
      for (const b of balls) { const s = base * Math.max(0, b.s); g.drawImage(im, b.x - s / 2, b.y - s / 2, s, s); }
      drawCue();
      for (const s of sparks) { g.globalAlpha = Math.max(0, 1 - s.t / s.life); g.fillStyle = s.c; g.beginPath(); g.arc(s.x, s.y, s.r, 0, TAU); g.fill(); }
      g.globalAlpha = 1;
    }
    function frame(t) {
      raf = 0;
      if (!canvas.isConnected) return;
      const dt = Math.min(0.033, (t - last) / 1000 || 0.016);
      last = t;
      // Two half steps keep fast balls from passing through each other.
      if (W) { step(dt / 2); step(dt / 2); draw(); }
      wake();
    }
    function wake() { if (!raf) raf = requestAnimationFrame(frame); }

    const watch = new ResizeObserver(() => { resize(); });
    watch.observe(canvas);
    resize(); wake();
    return {
      // Where the pack goes: a rectangle in canvas pixels.
      zone(z) { zone = z; if (!shot) rack(); },
      rack, strike,
      mood(m) { cue.mood = m; },
      look(v) { cue.look = Math.max(-1, Math.min(1, v)); },
      get busy() { return !!shot; },
      get left() { return balls.length; },
      // Jump to the end of a break (the player pressed Enter).
      skip() { if (!shot) return; for (const i of shot.go) balls[i].s = 0; shot.onCount?.(shot.remain); finish(); },
      stop() { cancelAnimationFrame(raf); watch.disconnect(); },
    };
  }

  return { create, BALLS };
})();
