(() => {
  const E = Solitaire;
  const ID = 'solitaire-suite';
  const W = 1000, H = 660;
  const CW = 84, CH = 118;
  const TOP_Y = 16, TAB_Y = 160;

  const canvas = document.getElementById('game');
  const ctx = Arcade.setupCanvas(canvas, W, H);
  const overlayEl = document.getElementById('overlay');
  const ui = Arcade.overlay(overlayEl);
  const $ = id => document.getElementById(id);

  const NAMES = { klondike: 'Klondike', spider: 'Spider', freecell: 'FreeCell' };
  const BASE = { k1: 500, k3: 900, s1: 300, s2: 700, s4: 1400, fc: 800 };
  const LABEL = { k1: 'Klondike (draw 1)', k3: 'Klondike (draw 3)', s1: 'Spider (1 suit)', s2: 'Spider (2 suits)', s4: 'Spider (4 suits)', fc: 'FreeCell' };

  // ---------- Saved settings and stats ----------

  const settings = { variant: 'klondike', draw: 1, suits: 1, winnable: true, fourColor: false, ...Arcade.load('solitaire:settings', {}) };
  const saveSettings = () => Arcade.save('solitaire:settings', settings);
  const stats = Arcade.load('solitaire:stats', {});
  const dailyDone = Arcade.load('solitaire:daily', {});
  const emptyStats = () => ({ played: 0, won: 0, streak: 0, bestStreak: 0, bestTime: 0, bestMoves: 0, bestScore: 0 });
  const statsFor = key => stats[key] || (stats[key] = emptyStats());

  const cfgOf = () => settings.variant === 'klondike' ? { kind: 'klondike', draw: settings.draw }
    : settings.variant === 'spider' ? { kind: 'spider', suits: settings.suits } : { kind: 'freecell' };
  const keyOf = cfg => cfg.kind === 'klondike' ? 'k' + cfg.draw : cfg.kind === 'spider' ? 's' + cfg.suits : 'fc';
  const todayStr = () => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  const fmtTime = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  // ---------- Game state ----------

  let S = null;              // engine state
  let C = [];                // per-card display data
  let slots = null;          // pile positions for this variant
  let hist = [];             // undo snapshots
  let histVer = 0;
  let mode = 'menu';         // menu | play | auto | cascade | finding
  let vkey = 'k1', isDaily = false, dealSeed = 0, verified = false;
  let elapsed = 0, started = false, counted = false, finished = false;
  let hint = null, hintIdx = 0, hintVer = -1;
  let drag = null, lastClick = { id: -1, t: 0 };
  let msg = null;
  let autoQueue = null, autoTimer = 0;
  let cascade = null;
  let bg = null;
  let shake = 0;

  // ---------- Sprites ----------

  const dprS = Math.min(window.devicePixelRatio || 1, 2);
  const faces = [];
  let backSprite = null;
  const SUIT_COL = () => settings.fourColor ? ['#1c2230', '#d12f3b', '#1f6fd1', '#1d8a4b'] : ['#1c2230', '#d12f3b', '#d12f3b', '#1c2230'];

  function suitPath(c, s, size) {
    const k = size / 2;
    c.beginPath();
    if (s === 1) {
      c.moveTo(0, .9 * k);
      c.bezierCurveTo(-1.35 * k, .05 * k, -.95 * k, -.95 * k, 0, -.4 * k);
      c.bezierCurveTo(.95 * k, -.95 * k, 1.35 * k, .05 * k, 0, .9 * k);
    } else if (s === 2) {
      c.moveTo(0, -k); c.lineTo(.72 * k, 0); c.lineTo(0, k); c.lineTo(-.72 * k, 0);
    } else if (s === 0) {
      c.moveTo(0, -.95 * k);
      c.bezierCurveTo(-1.35 * k, -.05 * k, -.95 * k, .95 * k, 0, .45 * k);
      c.bezierCurveTo(.95 * k, .95 * k, 1.35 * k, -.05 * k, 0, -.95 * k);
      c.moveTo(-.06 * k, .3 * k); c.lineTo(-.4 * k, k); c.lineTo(.4 * k, k); c.lineTo(.06 * k, .3 * k);
    } else {
      c.arc(0, -.5 * k, .42 * k, 0, 7);
      c.moveTo(-.5 * k + .42 * k, .22 * k); c.arc(-.5 * k, .22 * k, .42 * k, 0, 7);
      c.moveTo(.5 * k + .42 * k, .22 * k); c.arc(.5 * k, .22 * k, .42 * k, 0, 7);
      c.moveTo(0, -.2 * k); c.lineTo(-.55 * k, .3 * k); c.lineTo(.55 * k, .3 * k);
      c.moveTo(-.07 * k, .1 * k); c.lineTo(-.32 * k, k); c.lineTo(.32 * k, k); c.lineTo(.07 * k, .1 * k);
    }
  }
  function drawSuit(c, s, x, y, size, color, flip) {
    c.save();
    c.translate(x, y);
    if (flip) c.rotate(Math.PI);
    suitPath(c, s, size);
    c.fillStyle = color;
    c.fill();
    c.restore();
  }

  const PIPS = {
    2: [[.5, 0], [.5, 1]],
    3: [[.5, 0], [.5, .5], [.5, 1]],
    4: [[0, 0], [1, 0], [0, 1], [1, 1]],
    5: [[0, 0], [1, 0], [.5, .5], [0, 1], [1, 1]],
    6: [[0, 0], [1, 0], [0, .5], [1, .5], [0, 1], [1, 1]],
    7: [[0, 0], [1, 0], [.5, .25], [0, .5], [1, .5], [0, 1], [1, 1]],
    8: [[0, 0], [1, 0], [.5, .25], [0, .5], [1, .5], [.5, .75], [0, 1], [1, 1]],
    9: [[0, 0], [1, 0], [0, 1 / 3], [1, 1 / 3], [.5, .5], [0, 2 / 3], [1, 2 / 3], [0, 1], [1, 1]],
    10: [[0, 0], [1, 0], [.5, 1 / 6], [0, 1 / 3], [1, 1 / 3], [0, 2 / 3], [1, 2 / 3], [.5, 5 / 6], [0, 1], [1, 1]],
  };
  const RANK = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };

  function buildSprites() {
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = Math.ceil(CW * dprS); c.height = Math.ceil(CH * dprS);
      const x = c.getContext('2d');
      x.scale(dprS, dprS);
      return [c, x];
    };
    const cols = SUIT_COL();
    faces.length = 0;
    for (let s = 0; s < 4; s++) {
      for (let r = 1; r <= 13; r++) {
        const [c, x] = mk();
        const col = cols[s];
        const g = x.createLinearGradient(0, 0, 0, CH);
        g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#eeece4');
        x.fillStyle = g;
        x.beginPath(); x.roundRect(.5, .5, CW - 1, CH - 1, 8); x.fill();
        x.strokeStyle = '#b9b5a8'; x.lineWidth = 1; x.stroke();
        // Corner indices.
        x.fillStyle = col;
        x.font = '700 19px system-ui, "Segoe UI", sans-serif';
        x.textAlign = 'center'; x.textBaseline = 'middle';
        const label = RANK[r] || String(r);
        x.font = (r === 10 ? '700 16px' : '700 19px') + ' system-ui, "Segoe UI", sans-serif';
        x.fillText(label, 13, 16);
        drawSuit(x, s, 13, 33, 13, col, false);
        x.save(); x.translate(CW, CH); x.rotate(Math.PI);
        x.fillText(label, 13, 16);
        drawSuit(x, s, 13, 33, 13, col, false);
        x.restore();
        if (r === 1) {
          drawSuit(x, s, CW / 2, CH / 2, 40, col, false);
        } else if (r <= 10) {
          const x0 = CW * .33, x1 = CW * .67, y0 = CH * .2, y1 = CH * .8;
          for (const [px, py] of PIPS[r]) {
            drawSuit(x, s, px === .5 ? CW / 2 : px ? x1 : x0, y0 + py * (y1 - y0), 17, col, py > .5);
          }
        } else {
          // Court cards: a framed panel with a big letter and a crest.
          const px = 22, py = 14, pw = CW - 44, ph = CH - 28;
          const pg = x.createLinearGradient(0, py, 0, py + ph);
          pg.addColorStop(0, s === 1 || s === 2 ? '#fbe3e1' : '#e1e7f3');
          pg.addColorStop(1, s === 1 || s === 2 ? '#f3c9c5' : '#c9d3ea');
          x.fillStyle = pg;
          x.beginPath(); x.roundRect(px, py, pw, ph, 6); x.fill();
          x.strokeStyle = col; x.globalAlpha = .55; x.lineWidth = 1.5; x.stroke(); x.globalAlpha = 1;
          x.fillStyle = col;
          x.font = '800 30px Georgia, serif';
          x.fillText(label, CW / 2, CH / 2 - 2);
          drawSuit(x, s, CW / 2, py + 14, 14, col, false);
          drawSuit(x, s, CW / 2, py + ph - 14, 14, col, true);
          // crown (K, Q) or plume (J)
          x.fillStyle = '#e8b422';
          x.beginPath();
          const cy = CH / 2 - 22;
          if (r === 13) {
            x.moveTo(CW / 2 - 12, cy + 6); x.lineTo(CW / 2 - 14, cy - 6); x.lineTo(CW / 2 - 6, cy); x.lineTo(CW / 2, cy - 8);
            x.lineTo(CW / 2 + 6, cy); x.lineTo(CW / 2 + 14, cy - 6); x.lineTo(CW / 2 + 12, cy + 6);
          } else if (r === 12) {
            x.arc(CW / 2 - 8, cy, 3, 0, 7); x.moveTo(CW / 2 + 3, cy); x.arc(CW / 2, cy - 3, 3, 0, 7); x.moveTo(CW / 2 + 11, cy); x.arc(CW / 2 + 8, cy, 3, 0, 7);
          } else {
            x.moveTo(CW / 2 - 8, cy + 5); x.quadraticCurveTo(CW / 2 + 2, cy - 12, CW / 2 + 12, cy - 4); x.quadraticCurveTo(CW / 2 + 2, cy - 2, CW / 2 - 8, cy + 5);
          }
          x.fill();
        }
        faces[s * 13 + r - 1] = c;
      }
    }
    // Back: deep teal with a diamond lattice and a star.
    const [c, x] = mk();
    const g = x.createLinearGradient(0, 0, CW, CH);
    g.addColorStop(0, '#2c5fcf'); g.addColorStop(1, '#1b2f86');
    x.fillStyle = '#f4f2ea';
    x.beginPath(); x.roundRect(.5, .5, CW - 1, CH - 1, 8); x.fill();
    x.fillStyle = g;
    x.beginPath(); x.roundRect(4.5, 4.5, CW - 9, CH - 9, 5); x.fill();
    x.save();
    x.beginPath(); x.roundRect(4.5, 4.5, CW - 9, CH - 9, 5); x.clip();
    x.strokeStyle = 'rgba(255,255,255,.2)'; x.lineWidth = 1;
    for (let i = -CH; i < CW + CH; i += 11) {
      x.beginPath(); x.moveTo(i, 0); x.lineTo(i + CH, CH); x.stroke();
      x.beginPath(); x.moveTo(i, CH); x.lineTo(i + CH, 0); x.stroke();
    }
    x.restore();
    x.fillStyle = '#ffc53d';
    x.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 6 : 14;
      x.lineTo(CW / 2 + Math.cos(a) * rr, CH / 2 + Math.sin(a) * rr);
    }
    x.closePath(); x.fill();
    x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 1;
    x.beginPath(); x.roundRect(4.5, 4.5, CW - 9, CH - 9, 5); x.stroke();
    backSprite = c;
  }

  // ---------- Layout ----------

  function makeSlots(kind) {
    const n = kind === 'spider' ? 10 : kind === 'klondike' ? 7 : 8;
    const pitch = Math.min(CW + 36, (W - 40 - CW) / (n - 1));
    const x0 = (W - (pitch * (n - 1) + CW)) / 2;
    const colX = Array.from({ length: n }, (_, i) => x0 + i * pitch);
    const sl = { colX, pitch, n, f: [], c: [], done: [], stock: null, waste: null };
    if (kind === 'klondike') {
      sl.stock = { x: colX[0], y: TOP_Y };
      sl.waste = { x: colX[1], y: TOP_Y };
      for (let i = 0; i < 4; i++) sl.f.push({ x: colX[3 + i], y: TOP_Y });
    } else if (kind === 'freecell') {
      for (let i = 0; i < 4; i++) { sl.c.push({ x: colX[i], y: TOP_Y }); sl.f.push({ x: colX[4 + i], y: TOP_Y }); }
    } else {
      sl.stock = { x: colX[9], y: TOP_Y };
      for (let i = 0; i < 8; i++) sl.done.push({ x: colX[0] + i * 50, y: TOP_Y + 8 });
    }
    return sl;
  }

  function colGaps(col) {
    let gd = 13, gu = S.cfg.kind === 'freecell' ? 32 : 30;
    const down = col.reduce((n, id) => n + (S.up[id] ? 0 : 1), 0);
    const up = col.length - down;
    const need = down * gd + Math.max(0, up - 1) * gu + CH;
    const avail = H - TAB_Y - 12;
    if (need > avail && col.length > 1) {
      const f = Math.max(0.35, (avail - CH) / (need - CH));
      gd = Math.max(5, gd * f); gu = Math.max(13, gu * f);
    }
    return { gd, gu };
  }
  function tabPos(i, idx) {
    const col = S.t[i];
    const { gd, gu } = colGaps(col);
    let y = TAB_Y;
    for (let j = 0; j < idx; j++) y += S.up[col[j]] ? gu : gd;
    return { x: slots.colX[i], y };
  }

  function layout() {
    const st = S;
    const set = (id, x, y, sc, fa) => { const c = C[id]; c.tx = x; c.ty = y; c.tsc = sc; c.tfa = fa; };
    const order = [];
    st.stock.forEach((id, j) => {
      set(id, slots.stock.x + Math.min(j, 8) * 0.12, slots.stock.y - Math.min(j, 8) * 0.12, 1, 0);
      order.push(id);
    });
    const wl = st.waste.length, vis = Math.min(st.ws, 3, wl);
    st.waste.forEach((id, j) => {
      const p = Math.max(0, j - (wl - vis));
      set(id, slots.waste.x + (j < wl - vis ? 0 : p) * 24, slots.waste.y, 1, 1);
      order.push(id);
    });
    st.c.forEach((p, i) => p.forEach(id => { set(id, slots.c[i].x, slots.c[i].y, 1, 1); order.push(id); }));
    st.f.forEach((p, i) => p.forEach((id, j) => {
      if (st.cfg.kind === 'spider') set(id, slots.done[i].x, slots.done[i].y, .55, 1);
      else set(id, slots.f[i].x, slots.f[i].y, 1, 1);
      order.push(id);
    }));
    st.t.forEach((p, i) => p.forEach((id, j) => {
      const pos = tabPos(i, j);
      set(id, pos.x, pos.y, 1, st.up[id] ? 1 : 0);
      order.push(id);
    }));
    S.order = order;
  }

  function buildBackground() {
    bg = document.createElement('canvas');
    bg.width = W * dprS; bg.height = H * dprS;
    const x = bg.getContext('2d');
    x.scale(dprS, dprS);
    const g = x.createRadialGradient(W / 2, H * .45, 60, W / 2, H * .5, W * .75);
    g.addColorStop(0, '#1f8159'); g.addColorStop(.6, '#136144'); g.addColorStop(1, '#093524');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    // Cloth speckle.
    let seed = 7;
    const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 1800; i++) {
      x.fillStyle = r() < .5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.05)';
      x.fillRect(r() * W, r() * H, 1.5, 1.5);
    }
    const slot = (p, sc = 1, label = '') => {
      x.save();
      x.strokeStyle = 'rgba(255,255,255,.22)'; x.lineWidth = 2; x.setLineDash([6, 5]);
      x.fillStyle = 'rgba(0,0,0,.14)';
      x.beginPath(); x.roundRect(p.x, p.y, CW * sc, CH * sc, 8 * sc); x.fill(); x.stroke();
      if (label) {
        x.setLineDash([]); x.fillStyle = 'rgba(255,255,255,.28)';
        x.font = `700 ${Math.round(30 * sc)}px Georgia, serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(label, p.x + CW * sc / 2, p.y + CH * sc / 2);
      }
      x.restore();
    };
    const kind = S.cfg.kind;
    slots.colX.forEach(cx => slot({ x: cx, y: TAB_Y }, 1, kind === 'klondike' ? 'K' : ''));
    if (kind === 'klondike') {
      slot(slots.stock, 1, '↻'); slot(slots.waste);
      slots.f.forEach(p => slot(p, 1, 'A'));
    } else if (kind === 'freecell') {
      slots.c.forEach(p => slot(p)); slots.f.forEach(p => slot(p, 1, 'A'));
    } else {
      slot(slots.stock, 1, '');
      slots.done.forEach(p => slot(p, .55));
    }
  }

  // ---------- Animation ----------

  function newCardData() {
    C = S.cards.map(() => ({ x: 0, y: 0, sc: 1, fa: 0, tx: 0, ty: 0, tsc: 1, tfa: 0, delay: 0, lift: 0, drag: false }));
  }

  function settle(now, dt) {
    const k = 1 - Math.exp(-dt * 15);
    for (const c of C) {
      if (c.drag || now < c.delay) continue;
      c.x += (c.tx - c.x) * k; c.y += (c.ty - c.y) * k; c.sc += (c.tsc - c.sc) * k;
      c.fa += (c.tfa - c.fa) * Math.min(1, k * 1.2);
      if (Math.abs(c.tx - c.x) + Math.abs(c.ty - c.y) < .4) { c.x = c.tx; c.y = c.ty; }
      if (Math.abs(c.fa - c.tfa) < .02) c.fa = c.tfa;
      if (Math.abs(c.tsc - c.sc) < .01) c.sc = c.tsc;
    }
  }
  const moving = c => Math.abs(c.tx - c.x) + Math.abs(c.ty - c.y) > 1.5 || c.fa !== c.tfa;

  // ---------- Drawing ----------

  function drawCard(id, c) {
    const s = S.cards[id];
    const w = CW * c.sc, h = CH * c.sc;
    const flip = Math.abs(c.fa * 2 - 1);
    const showFace = c.fa > .5;
    const dw = Math.max(2, w * flip);
    const dx = c.x + (w - dw) / 2, dy = c.y - c.lift;
    ctx.fillStyle = c.lift ? 'rgba(0,0,0,.34)' : 'rgba(0,0,0,.26)';
    ctx.beginPath(); ctx.roundRect(dx + 2 + c.lift * .3, dy + 3 + c.lift * .7, dw, h, 8 * c.sc); ctx.fill();
    ctx.drawImage(showFace ? faces[s.s * 13 + s.r - 1] : backSprite, dx, dy, dw, h);
  }

  function frame(now, dt) {
    if (cascade) { drawCascade(now, dt); return; }
    ctx.save();
    if (shake > 0.2) ctx.translate((Math.random() - .5) * shake, (Math.random() - .5) * shake);
    ctx.drawImage(bg, 0, 0, W, H);
    if (S) {
      const flying = [];
      for (const id of S.order) {
        const c = C[id];
        if (c.drag) continue;
        if (moving(c)) flying.push(id); else drawCard(id, c);
      }
      // Spider stock shows how many deals are left.
      if (S.cfg.kind === 'spider' && S.stock.length) {
        ctx.fillStyle = '#fff'; ctx.font = '700 15px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(Math.ceil(S.stock.length / 10) + ' deal' + (S.stock.length > 10 ? 's' : ''), slots.stock.x + CW / 2, slots.stock.y + CH + 17);
      }
      if (S.cfg.kind === 'klondike' && !S.stock.length && S.waste.length) {
        ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('click to flip over', slots.stock.x + CW / 2, slots.stock.y + CH + 16);
      }
      for (const id of flying) drawCard(id, C[id]);
      if (hint) drawHint(now);
      if (drag && drag.moved) for (const id of drag.ids) drawCard(id, C[id]);
    }
    ctx.restore();
    if (msg) {
      const a = Math.min(1, (msg.until - now) / 300);
      if (a <= 0) msg = null;
      else {
        ctx.save();
        ctx.globalAlpha = a;
        ctx.font = '700 16px system-ui, sans-serif';
        const tw = ctx.measureText(msg.text).width + 36;
        ctx.fillStyle = 'rgba(10,20,16,.85)';
        ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2, H - 52, tw, 34, 17); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(msg.text, W / 2, H - 35);
        ctx.restore();
      }
    }
  }

  function pileRectNext(k, i) {
    // Where a card landing on this pile would sit.
    if (k === 't') return tabPos(i, S.t[i].length);
    if (k === 'f') return S.cfg.kind === 'spider' ? slots.done[i] : slots.f[i];
    return slots.c[i];
  }
  function drawHint(now) {
    if (now > hint.until) { hint = null; return; }
    const pulse = .5 + .5 * Math.sin(now / 130);
    ctx.save();
    ctx.shadowColor = '#ffc53d'; ctx.shadowBlur = 12 + pulse * 10;
    ctx.strokeStyle = '#ffd866'; ctx.lineWidth = 3;
    const m = hint.m;
    if (m.draw) {
      ctx.beginPath(); ctx.roundRect(slots.stock.x - 2, slots.stock.y - 2, CW + 4, CH + 4, 9); ctx.stroke();
    } else {
      const src = E.get(S, m.from.k, m.from.i);
      for (let j = m.from.idx; j < src.length; j++) {
        const c = C[src[j]];
        const hh = j === src.length - 1 ? CH : Math.max(14, (C[src[j + 1]].ty - c.ty));
        ctx.beginPath(); ctx.roundRect(c.x - 2, c.y - 2, CW + 4, hh + 3, 9); ctx.stroke();
      }
      ctx.setLineDash([8, 6]);
      const p = pileRectNext(m.to.k, m.to.i);
      const dest = E.get(S, m.to.k, m.to.i);
      const base = m.to.k === 't' && dest.length ? { x: p.x, y: p.y } : p;
      ctx.beginPath(); ctx.roundRect(base.x - 2, base.y - 2, CW + 4, CH + 4, 9); ctx.stroke();
    }
    ctx.restore();
  }

  // ---------- Win cascade ----------

  function startCascade() {
    const emit = [];
    const piles = S.f;
    const maxLen = Math.max(...piles.map(p => p.length));
    for (let j = maxLen - 1; j >= 0; j--) piles.forEach(p => { if (p[j] !== undefined) emit.push(p[j]); });
    cascade = { emit, i: 0, t: 0, parts: [], showed: false };
    mode = 'cascade';
    // Freeze the table as the first frame; cards then leave it one by one.
    for (const c of C) { c.x = c.tx; c.y = c.ty; c.sc = c.tsc; c.fa = c.tfa; }
    frameStatic();
  }
  function frameStatic() {
    ctx.drawImage(bg, 0, 0, W, H);
    for (const id of S.order) drawCard(id, C[id]);
  }
  function drawCascade(now, dt) {
    cascade.t += dt;
    while (cascade.i < cascade.emit.length && cascade.t > cascade.i * 0.1) {
      const id = cascade.emit[cascade.i++];
      const c = C[id];
      const dir = Math.random() < .5 ? -1 : 1;
      cascade.parts.push({ id, x: c.x, y: c.y, vx: dir * (110 + Math.random() * 280), vy: -(60 + Math.random() * 380), sc: 1 });
      Arcade.tone({ freq: 500 + (cascade.i % 13) * 55, dur: .07, type: 'triangle', vol: .03 });
    }
    const keep = [];
    for (const p of cascade.parts) {
      p.vy += 1500 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.y > H - CH) { p.y = H - CH; p.vy *= -.78; if (Math.abs(p.vy) < 60) p.vy = -(120 + Math.random() * 90); }
      // No clearing: each frame leaves a trail.
      const c = { x: p.x, y: p.y, sc: 1, fa: 1, lift: 0 };
      drawCard(p.id, c);
      if (p.x > -CW - 10 && p.x < W + 10) keep.push(p);
    }
    cascade.parts = keep;
    if (!cascade.showed && cascade.t > Math.min(3.2, cascade.emit.length * .1 + 0.4)) {
      cascade.showed = true;
      showWin();
    }
  }

  // ---------- Stock, moves, undo ----------

  const say = (text, ms = 2200) => { msg = { text, until: performance.now() + ms }; };

  function touch() { histVer++; hint = null; }
  function pushHist() { hist.push(E.snapshot(S)); }

  function afterMove(info, sound) {
    touch();
    if (!started) started = true;
    for (const id of info.flipped || []) C[id].tfa = 1;
    layout();
    if (info.completed) {
      shake = 8;
      Arcade.tone({ freq: 520, to: 1040, dur: .35, type: 'triangle', vol: .06 });
      say('Suit complete!');
    } else if (sound) Arcade.tone(sound);
    refreshHud();
    if (E.isWon(S)) { win(); return; }
    if (mode === 'play') {
      const plan = E.autoPlan(S);
      $('btn-auto').hidden = !plan;
      if (plan && plan.length) runAuto(plan, 350);
    }
  }

  function doMove(from, to) {
    pushHist();
    const info = E.move(S, from, to);
    const toF = to.k === 'f';
    afterMove(info, toF ? { freq: 660 + S.f[to.i].length * 30, dur: .1, type: 'triangle', vol: .05 } : { freq: 300, to: 220, dur: .06, type: 'sine', vol: .05 });
    return info;
  }

  function drawFromStock() {
    if (mode !== 'play') return;
    pushHist();
    const before = S.cards.length;
    const res = E.drawStock(S);
    if (!res) { hist.pop(); return; }
    if (res.error) { hist.pop(); say('Fill every empty column before dealing'); Arcade.tone({ freq: 160, dur: .12, type: 'sawtooth', vol: .04 }); return; }
    if (S.cfg.kind === 'spider') res.ids.forEach((id, i) => { C[id].delay = performance.now() + i * 45; });
    afterMove(res, { freq: 380, to: 300, dur: .05, type: 'triangle', vol: .04 });
  }

  function undo() {
    if (mode !== 'play' || !hist.length) return;
    E.restore(S, hist.pop());
    touch();
    S.order = null;
    layout();
    $('btn-auto').hidden = true;
    refreshHud();
    Arcade.tone({ freq: 360, to: 260, dur: .08, type: 'sine', vol: .04 });
  }

  // Click-to-move: foundation, then a tableau column, then a free cell or an empty column.
  function bestDest(from, foundationOnly) {
    const src = E.get(S, from.k, from.i);
    const first = src[from.idx];
    const kind = S.cfg.kind;
    for (let j = 0; j < S.f.length; j++) {
      const to = { k: 'f', i: j };
      if (from.k !== 'f' && E.canDrop(S, from, to)) return to;
    }
    if (foundationOnly || from.k === 'f') return null;
    let pick = null, pickScore = -1;
    for (let j = 0; j < S.t.length; j++) {
      const dest = S.t[j];
      if (!dest.length) continue;
      const to = { k: 't', i: j };
      if (!E.canDrop(S, from, to)) continue;
      let sc = 1;
      if (kind === 'spider' && S.cards[dest[dest.length - 1]].s === S.cards[first].s) sc += 5;
      if (kind === 'spider' && from.k === 't' && from.idx > 0 && S.up[src[from.idx - 1]] && E.linked(S, src[from.idx - 1], first)) sc -= 1;
      sc += dest.length * .01;
      if (sc > pickScore) { pick = to; pickScore = sc; }
    }
    if (pick) return pick;
    const n = src.length - from.idx;
    if (kind === 'freecell' && n === 1) {
      const ci = S.c.findIndex(a => !a.length);
      if (ci >= 0 && from.k !== 'c') return { k: 'c', i: ci };
    }
    if (from.k === 't' && from.idx === 0) return null;
    const ei = S.t.findIndex(a => !a.length);
    if (ei >= 0 && E.canDrop(S, from, { k: 't', i: ei })) return { k: 't', i: ei };
    return null;
  }

  // ---------- Auto-complete ----------

  function runAuto(plan, delay) {
    mode = 'auto';
    autoQueue = plan.slice();
    autoTimer = performance.now() + delay;
    hint = null;
    $('btn-auto').hidden = true;
  }
  function stepAuto(now) {
    if (now < autoTimer) return;
    const step = autoQueue.shift();
    if (!step) { mode = 'play'; return; }
    autoTimer = now + (step.draw ? 60 : 90);
    if (step.draw) {
      E.drawStock(S);
      layout(); histVer++;
      refreshHud();
      return;
    }
    const info = E.move(S, step.from, step.to);
    histVer++;
    layout();
    Arcade.tone({ freq: 600 + S.f[step.to.i].length * 40, dur: .08, type: 'triangle', vol: .04 });
    refreshHud();
    if (E.isWon(S)) { autoQueue = null; win(); }
  }

  // ---------- Hints ----------

  function showHint() {
    if (mode !== 'play') return;
    const mv = E.legalMoves(S);
    if (!mv.length) { say('No moves left. Try Undo, or start a new deal.'); return; }
    if (hintVer !== histVer) { hintIdx = 0; hintVer = histVer; } else hintIdx = (hintIdx + 1) % Math.min(mv.length, 4);
    hint = { m: mv[hintIdx], until: performance.now() + 4500 };
    Arcade.tone({ freq: 880, dur: .08, type: 'sine', vol: .04 });
  }

  // ---------- Win / stats ----------

  function scoreFor() {
    const sec = Math.round(elapsed);
    const timeB = Math.max(0, Math.round(700 - sec * 1.2));
    const moveB = Math.max(0, Math.round(400 - S.moves * 2));
    return { base: BASE[vkey], timeB, moveB, sec };
  }

  function recordLoss() {
    if (S && started && !finished && !counted) {
      const st = statsFor(vkey);
      st.played++; st.streak = 0;
      counted = true;
      Arcade.save('solitaire:stats', stats);
    }
  }

  let winInfo = null;
  function win() {
    if (finished) return;
    finished = true;
    const sc = scoreFor();
    let total = sc.base + sc.timeB + sc.moveB;
    let dailyBonus = 0;
    if (isDaily && dailyDone[vkey] !== todayStr()) { dailyBonus = 300; dailyDone[vkey] = todayStr(); Arcade.save('solitaire:daily', dailyDone); }
    total += dailyBonus;
    const st = statsFor(vkey);
    if (!counted) st.played++;
    counted = true;
    st.won++; st.streak++;
    st.bestStreak = Math.max(st.bestStreak, st.streak);
    if (!st.bestTime || sc.sec < st.bestTime) st.bestTime = sc.sec;
    if (!st.bestMoves || S.moves < st.bestMoves) st.bestMoves = S.moves;
    st.bestScore = Math.max(st.bestScore, total);
    Arcade.save('solitaire:stats', stats);
    if (vkey === 's4') Arcade.flag('solitaire-suite-spider4');
    if (sc.sec < 180) Arcade.flag('solitaire-suite-speedy');
    winInfo = { total, sc, dailyBonus, moves: S.moves };
    startCascade();
  }
  function showWin() {
    const w = winInfo;
    Arcade.finish(ui, {
      score: w.total,
      title: 'Table cleared!',
      lines: [
        `${LABEL[vkey]}${isDaily ? ' · daily deal' : ''}`,
        `${fmtTime(w.sc.sec)} · ${w.moves} moves`,
        `Base ${w.sc.base} + time ${w.sc.timeB} + moves ${w.sc.moveB}${w.dailyBonus ? ' + daily ' + w.dailyBonus : ''}`,
      ],
      button: 'Play again',
      onAction: () => { cascade = null; startNew(false); },
    });
  }

  // ---------- Starting games ----------

  function randomSeed() { return (Math.random() * 4294967296) >>> 0; }

  function begin(cfg, seed, daily, ok) {
    recordLoss();
    isDaily = daily; dealSeed = seed; verified = !!ok;
    vkey = keyOf(cfg);
    S = E.newGame(cfg, seed);
    slots = makeSlots(cfg.kind);
    newCardData();
    buildBackground();
    hist = []; histVer++; hint = null; hintVer = -1;
    elapsed = 0; started = false; counted = false; finished = false;
    cascade = null; autoQueue = null; drag = null; msg = null; shake = 0;
    layout();
    // Deal animation: every card starts on the stock pile and flies out in deal order.
    const now = performance.now();
    const sp = cfg.kind === 'freecell' ? { x: W / 2 - CW / 2, y: TOP_Y } : slots.stock;
    C.forEach(c => { c.x = sp.x; c.y = sp.y; c.fa = 0; c.sc = 1; });
    let seq = 0;
    const depth = Math.max(...S.t.map(t => t.length));
    for (let r = 0; r < depth; r++) S.t.forEach(col => { if (col[r] !== undefined) C[col[r]].delay = now + 120 + (seq++) * 16; });
    S.stock.forEach(id => { C[id].delay = 0; });
    ui.hide();
    mode = 'play';
    $('btn-auto').hidden = true;
    $('variant-label').textContent = LABEL[vkey];
    refreshHud();
    Arcade.tone({ freq: 440, to: 660, dur: .15, type: 'triangle', vol: .04 });
    if (mode === 'play') {
      const plan = E.autoPlan(S);
      $('btn-auto').hidden = !plan;
    }
  }

  function startNew(daily) {
    const cfg = cfgOf();
    const key = keyOf(cfg);
    const seed0 = daily ? E.hashString(todayStr() + key) : randomSeed();
    if (cfg.kind === 'klondike' && (settings.winnable || daily)) {
      mode = 'finding';
      ui.show({ title: 'Shuffling…', html: '<p>Finding a deal that can be won.</p>', button: null });
      let attempt = 0;
      const tryNext = () => {
        const seed = (seed0 + attempt * 7919) >>> 0;
        const st = E.newGame(cfg, seed);
        const r = E.solveKlondike(st, 30000);
        attempt++;
        if (r === 1 || attempt >= 60) begin(cfg, seed, daily, r === 1);
        else setTimeout(tryNext, 0);
      };
      setTimeout(tryNext, 30);
    } else begin(cfg, seed0, daily, false);
  }

  function restartDeal() {
    if (!S || mode === 'finding') return;
    begin(S.cfg, dealSeed, isDaily, verified);
  }

  // ---------- Menu ----------

  function statsHtml(key) {
    const s = statsFor(key);
    const pct = s.played ? Math.round(100 * s.won / s.played) + '%' : '-';
    return `<div class="sp-stats">
      <div><b>${s.played}</b>played</div><div><b>${s.won}</b>won</div><div><b>${pct}</b>win rate</div><div><b>${s.streak}</b>streak</div>
      <div><b>${s.bestTime ? fmtTime(s.bestTime) : '-'}</b>best time</div><div><b>${s.bestMoves || '-'}</b>fewest moves</div>
      <div><b>${s.bestStreak}</b>best streak</div><div><b>${s.bestScore || '-'}</b>best score</div></div>`;
  }

  function showMenu() {
    if (mode === 'finding' || mode === 'auto') return;
    const wasPlaying = S && started && !finished && mode !== 'cascade';
    const cfg = cfgOf(), key = keyOf(cfg);
    const pill = (attr, val, text, on) => `<button type="button" class="sp-pill${on ? ' on' : ''}" data-${attr}="${val}">${text}</button>`;
    let opts = '';
    if (settings.variant === 'klondike') {
      opts = `<div class="sp-row"><label>Draw</label>${pill('draw', 1, 'One card', settings.draw === 1)}${pill('draw', 3, 'Three cards', settings.draw === 3)}</div>
        <div class="sp-row"><label class="sp-check"><input type="checkbox" id="sp-winnable" ${settings.winnable ? 'checked' : ''}> Winnable deals only (checked by a solver)</label></div>`;
    } else if (settings.variant === 'spider') {
      opts = `<div class="sp-row"><label>Suits</label>${pill('suits', 1, '1 suit · easy', settings.suits === 1)}${pill('suits', 2, '2 suits', settings.suits === 2)}${pill('suits', 4, '4 suits · hard', settings.suits === 4)}</div>`;
    } else {
      opts = '<p class="sp-note">Every card is face up and four free cells help you shuffle. Almost every deal can be won.</p>';
    }
    const dailyText = dailyDone[key] === todayStr() ? 'Daily deal ✓' : 'Daily deal';
    ui.show({
      title: 'Patience Parlor',
      html: `<div class="sp-menu">
        <div class="sp-row">${['klondike', 'spider', 'freecell'].map(v => `<button type="button" class="sp-pill sp-tab${settings.variant === v ? ' on' : ''}" data-v="${v}">${NAMES[v]}</button>`).join('')}</div>
        ${opts}
        <div class="sp-row"><label class="sp-check"><input type="checkbox" id="sp-four" ${settings.fourColor ? 'checked' : ''}> Four-colour suits</label></div>
        ${statsHtml(key)}
        <p class="sp-note">Everyone gets the same daily deal for ${LABEL[key]}. First daily win each day scores +300.</p>
        <div class="sp-actions"><button class="btn secondary" type="button" id="sp-daily">${dailyText}</button>${wasPlaying ? '<button class="btn secondary" type="button" id="sp-back">Back to game</button>' : ''}</div>
      </div>`,
      button: 'Deal',
      onAction: () => startNew(false),
      onRender: panel => {
        panel.querySelectorAll('[data-v]').forEach(b => b.addEventListener('click', () => { settings.variant = b.dataset.v; saveSettings(); showMenu(); }));
        panel.querySelectorAll('[data-draw]').forEach(b => b.addEventListener('click', () => { settings.draw = +b.dataset.draw; saveSettings(); showMenu(); }));
        panel.querySelectorAll('[data-suits]').forEach(b => b.addEventListener('click', () => { settings.suits = +b.dataset.suits; saveSettings(); showMenu(); }));
        panel.querySelector('#sp-winnable')?.addEventListener('change', e => { settings.winnable = e.target.checked; saveSettings(); });
        panel.querySelector('#sp-four').addEventListener('change', e => { settings.fourColor = e.target.checked; saveSettings(); buildSprites(); });
        panel.querySelector('#sp-daily').addEventListener('click', () => startNew(true));
        panel.querySelector('#sp-back')?.addEventListener('click', () => { ui.hide(); mode = 'play'; });
      },
    });
    if (mode === 'play') mode = 'menu';
    if (!S) mode = 'menu';
  }

  // ---------- HUD ----------

  function refreshHud() {
    $('moves').textContent = S ? S.moves : 0;
    $('time').textContent = fmtTime(elapsed);
    $('best').textContent = Arcade.getBest(ID).toLocaleString();
  }

  // ---------- Input ----------

  function pt(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
  }

  function hit(x, y) {
    const inside = (rx, ry, w, h) => x >= rx && x <= rx + w && y >= ry && y <= ry + h;
    for (let i = 0; i < S.t.length; i++) {
      const col = S.t[i];
      for (let j = col.length - 1; j >= 0; j--) {
        const c = C[col[j]];
        const pos = tabPos(i, j);
        const hh = j === col.length - 1 ? CH : Math.max(8, tabPos(i, j + 1).y - pos.y);
        if (inside(pos.x, pos.y, CW, hh)) return { k: 't', i, idx: j };
      }
    }
    if (S.waste.length && inside(slots.waste.x + (Math.min(S.ws, 3, S.waste.length) - 1) * 24, slots.waste.y, CW, CH)) return { k: 'w', i: 0, idx: S.waste.length - 1 };
    for (let i = 0; i < S.c.length; i++) if (S.c[i].length && inside(slots.c[i].x, slots.c[i].y, CW, CH)) return { k: 'c', i, idx: 0 };
    if (S.cfg.kind !== 'spider') for (let i = 0; i < S.f.length; i++) if (S.f[i].length && inside(slots.f[i].x, slots.f[i].y, CW, CH)) return { k: 'f', i, idx: S.f[i].length - 1 };
    if (slots.stock && inside(slots.stock.x, slots.stock.y, CW, CH)) return { k: 's', i: 0, idx: 0 };
    return null;
  }

  function dropTarget(first) {
    const ax = first.x, ay = first.y;
    let best = null, bestArea = 700;
    const test = (to, rx, ry, rw, rh) => {
      const ox = Math.min(ax + CW, rx + rw) - Math.max(ax, rx);
      const oy = Math.min(ay + CH, ry + rh) - Math.max(ay, ry);
      if (ox <= 0 || oy <= 0) return;
      const area = ox * oy;
      if (area > bestArea && E.canDrop(S, drag.from, to)) { best = to; bestArea = area; }
    };
    S.t.forEach((col, i) => {
      const last = tabPos(i, Math.max(0, col.length - 1));
      test({ k: 't', i }, slots.colX[i] - 6, TAB_Y, CW + 12, last.y + CH - TAB_Y);
    });
    if (S.cfg.kind !== 'spider') S.f.forEach((_, i) => test({ k: 'f', i }, slots.f[i].x, slots.f[i].y, CW, CH));
    S.c.forEach((_, i) => test({ k: 'c', i }, slots.c[i].x, slots.c[i].y, CW, CH));
    return best;
  }

  canvas.addEventListener('pointerdown', e => {
    if (!overlayEl.hidden || mode !== 'play' || !S) return;
    const p = pt(e);
    const h = hit(p.x, p.y);
    if (!h) return;
    if (h.k === 's') { drawFromStock(); return; }
    if (!E.canGrab(S, h.k, h.i, h.idx)) return;
    const pile = E.get(S, h.k, h.i);
    const ids = pile.slice(h.idx);
    const base = C[ids[0]];
    drag = { from: h, ids, sx: p.x, sy: p.y, ox: p.x - base.tx, oy: p.y - base.ty, moved: false, pid: e.pointerId, t: performance.now() };
    try { canvas.setPointerCapture(e.pointerId); } catch {}
  });

  canvas.addEventListener('pointermove', e => {
    const p = pt(e);
    if (!drag) {
      if (mode === 'play' && overlayEl.hidden && S) {
        const h = hit(p.x, p.y);
        canvas.style.cursor = h && (h.k === 's' || E.canGrab(S, h.k, h.i, h.idx)) ? 'pointer' : 'default';
      }
      return;
    }
    if (!drag.moved && Math.hypot(p.x - drag.sx, p.y - drag.sy) > 7) {
      drag.moved = true;
      hint = null;
      for (const id of drag.ids) { C[id].drag = true; C[id].lift = 8; }
      Arcade.tone({ freq: 500, dur: .04, type: 'sine', vol: .03 });
    }
    if (drag.moved) {
      const b = C[drag.ids[0]];
      drag.ids.forEach(id => {
        const c = C[id];
        c.x = p.x - drag.ox + (c.tx - b.tx); c.y = p.y - drag.oy + (c.ty - b.ty);
        c.sc = 1;
      });
    }
  });

  function endDrag(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    try { canvas.releasePointerCapture(d.pid); } catch {}
    if (d.moved) {
      const target = (() => { drag = d; const t = dropTarget(C[d.ids[0]]); drag = null; return t; })();
      for (const id of d.ids) { C[id].drag = false; C[id].lift = 0; }
      if (target) doMove(d.from, target);
      else { Arcade.tone({ freq: 200, dur: .07, type: 'sine', vol: .03 }); }
      return;
    }
    // A click.
    const id = E.get(S, d.from.k, d.from.i)[d.from.idx];
    const now = performance.now();
    const dbl = lastClick.id === id && now - lastClick.t < 380;
    lastClick = { id, t: now };
    const to = bestDest(d.from, dbl);
    if (to) doMove(d.from, to);
    else {
      Arcade.tone({ freq: 170, dur: .08, type: 'sawtooth', vol: .035 });
      C[id].x += 5;
    }
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', () => {
    if (!drag) return;
    for (const id of drag.ids) { C[id].drag = false; C[id].lift = 0; }
    drag = null;
  });

  $('btn-undo').addEventListener('click', undo);
  $('btn-hint').addEventListener('click', showHint);
  $('btn-restart').addEventListener('click', restartDeal);
  $('btn-menu').addEventListener('click', () => { if (overlayEl.hidden) showMenu(); });
  $('btn-auto').addEventListener('click', () => {
    if (mode !== 'play') return;
    const plan = E.autoPlan(S);
    if (plan) runAuto(plan, 0);
  });
  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (!overlayEl.hidden) { if (e.code === 'Escape' && S && !finished && mode === 'menu') { ui.hide(); mode = 'play'; } return; }
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); undo(); }
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (k === 'u') undo();
    else if (k === 'h') showHint();
    else if (k === 'n' || e.code === 'Escape') showMenu();
    else if (k === 'a' && !$('btn-auto').hidden) $('btn-auto').click();
  });

  Arcade.onBlur(() => {
    if (mode === 'play' && started && !finished && overlayEl.hidden) {
      mode = 'menu';
      ui.show({ title: 'Paused', html: `<p>${fmtTime(elapsed)} · ${S.moves} moves</p>`, button: 'Resume', onAction: () => { ui.hide(); mode = 'play'; } });
    }
  });

  // ---------- Main loop ----------

  let last = performance.now(), tick = 0;
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (S) {
      if (mode === 'play' && started && !finished && overlayEl.hidden) {
        elapsed += dt;
        if (++tick % 6 === 0) $('time').textContent = fmtTime(elapsed);
      }
      if (mode === 'auto') stepAuto(now);
      if (mode !== 'cascade') settle(now, dt);
      shake *= Math.exp(-dt * 9);
    }
    if (!S) { ctx.fillStyle = '#0f5039'; ctx.fillRect(0, 0, W, H); }
    else frame(now, dt);
    requestAnimationFrame(loop);
  }

  buildSprites();
  // A table behind the menu on first load.
  begin(cfgOf(), Math.floor(Math.random() * 4294967296), false, false);
  mode = 'menu';
  showMenu();
  requestAnimationFrame(loop);

  // The screen as text, for screen readers and AI agents (see Arcade.describe).
  Arcade.describe?.(canvas, [W, H], at => {
    if (!S || !slots || mode === 'finding') return ['No game dealt yet.'];
    const card = id => ['A', 2, 3, 4, 5, 6, 7, 8, 9, 10, 'J', 'Q', 'K'][S.cards[id].r - 1] + '♠♥♦♣'[S.cards[id].s];
    const top = p => (p.length ? card(p[p.length - 1]) : 'empty');
    const spider = S.cfg.kind === 'spider';
    const buttons = [];
    if (slots.stock && (S.stock.length || S.waste.length)) buttons.push({ label: spider ? 'Deal from stock' : S.stock.length ? 'Turn over from stock' : 'Restart the stock', x: slots.stock.x, y: slots.stock.y, w: CW, h: CH });
    const wasteX = slots.waste && slots.waste.x + (Math.min(S.ws, 3, S.waste.length) - 1) * 24;
    if (S.waste.length) buttons.push({ label: `Play ${top(S.waste)} from waste`, x: wasteX, y: slots.waste.y, w: CW, h: CH });
    S.c.forEach((p, i) => p.length && buttons.push({ label: `Play ${top(p)} from cell ${i + 1}`, x: slots.c[i].x, y: slots.c[i].y, w: CW, h: CH }));
    const columns = S.t.map((col, i) => {
      const cards = col.map((id, j) => {
        if (!S.up[id]) return 'face-down';
        const pos = tabPos(i, j), box = { x: pos.x, y: pos.y, w: CW, h: j === col.length - 1 ? CH : Math.max(8, tabPos(i, j + 1).y - pos.y) };
        if (E.canGrab(S, 't', i, j)) buttons.push({ label: `Play ${card(id)} from column ${i + 1}`, ...box });
        return `${card(id)} ${at(box.x, box.y, box.w, box.h)}`;
      });
      return `Column ${i + 1}, bottom of the pile to the front: ${cards.join(', ') || `empty ${at(slots.colX[i], TAB_Y, CW, CH)}`}`;
    });
    const pile = m => (m.k === 't' ? `column ${m.i + 1}` : m.k === 'f' ? 'the foundations' : m.k === 'c' ? `cell ${m.i + 1}` : 'the waste');
    return {
      lines: [
        `${LABEL[vkey] || S.cfg.kind}. ${S.moves} moves.${finished ? ' Finished.' : ''}`,
        msg && performance.now() < msg.until && msg.text,
        slots.stock && `Stock: ${S.stock.length} cards at ${at(slots.stock.x, slots.stock.y, CW, CH)}.`,
        slots.waste && `Waste: ${S.waste.length ? `${S.waste.slice(-Math.max(1, Math.min(S.ws, 3))).map(card).join(', ')}, last one on top at ${at(wasteX, slots.waste.y, CW, CH)}` : 'empty'}.`,
        S.c.length > 0 && `Free cells: ${S.c.map((p, i) => `${top(p)} ${at(slots.c[i].x, slots.c[i].y, CW, CH)}`).join(', ')}.`,
        spider ? `Completed runs: ${S.f.filter(p => p.length).length} of 8.` : `Foundations: ${S.f.map((p, i) => `${top(p)} ${at(slots.f[i].x, slots.f[i].y, CW, CH)}`).join(', ')}.`,
        ...columns,
        hint && (hint.m.draw ? 'Hint: use the stock.' : `Hint: move ${card(E.get(S, hint.m.from.k, hint.m.from.i)[hint.m.from.idx])} from ${pile(hint.m.from)} to ${pile(hint.m.to)}.`),
        'Click a face-up card to move it, with any cards in front of it, to the best place it fits. To choose the place, drag it there. U undoes, H gives a hint.',
      ],
      buttons: mode === 'play' ? buttons : [],
    };
  });
})();
