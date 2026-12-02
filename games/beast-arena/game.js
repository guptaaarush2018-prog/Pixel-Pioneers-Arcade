/* Beast Arena: real-time creature duels from above. Eight original beasts, each with three evolution
   stages. Move with WASD, aim with the mouse, fire bolts, dash to dodge, and charge a beam: two beams
   that cross CLASH, and mashing the bolt key while you clash adds power. Landing hits and grabbing orbs
   earns XP, and a beast evolves in the middle of the fight (bigger, tougher, partly healed).
   Modes: Duel (best of 3), Free-for-All (four beasts, last one standing) and the League (eight bouts). */
(() => {
  const ID = 'beast-arena';
  const W = 960, H = 540, TAU = Math.PI * 2;
  const BX0 = 34, BX1 = W - 34, BY0 = 78, BY1 = H - 30;
  const $ = id => document.getElementById(id);
  const canvas = $('game');
  const ctx = Arcade.setupCanvas(canvas, W, H);
  const overlayEl = $('overlay');
  const ui = Arcade.overlay(overlayEl);
  const R = Gfx.rand;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fx = Gfx.particles(900), floats = Gfx.floaters(), shake = Gfx.shaker();

  // ---------- Beasts ----------
  const TYPES = {
    ember: { icon: '🔥', color: '#ff6a3d', dark: '#b3331a', beats: ['leaf', 'frost'] },
    tide:  { icon: '💧', color: '#3fa7ff', dark: '#1d68b3', beats: ['ember', 'volt'] },
    leaf:  { icon: '🌿', color: '#5fd35f', dark: '#2f8a3a', beats: ['tide', 'stone'] },
    volt:  { icon: '⚡', color: '#ffd23f', dark: '#b88a00', beats: ['gale', 'shade'] },
    stone: { icon: '🪨', color: '#b49a78', dark: '#6b5a42', beats: ['volt', 'ember'] },
    frost: { icon: '❄️', color: '#9fe6ff', dark: '#4f9cc0', beats: ['leaf', 'gale'] },
    gale:  { icon: '🌪️', color: '#b9f0c8', dark: '#5fa57a', beats: ['stone', 'shade'] },
    shade: { icon: '🌑', color: '#a070e0', dark: '#4a2a86', beats: ['tide', 'frost'] },
  };
  const BEASTS = [
    { id: 'embrix',  type: 'ember', names: ['Embrix', 'Pyrodon', 'Infernox'] },
    { id: 'tidlet',  type: 'tide',  names: ['Tidlet', 'Surgefin', 'Tsunagon'] },
    { id: 'sproutle', type: 'leaf', names: ['Sproutle', 'Thornback', 'Verdantor'] },
    { id: 'voltik',  type: 'volt',  names: ['Voltik', 'Zapwing', 'Stormarch'] },
    { id: 'pebblo',  type: 'stone', names: ['Pebblo', 'Bouldrake', 'Titanor'] },
    { id: 'frostel', type: 'frost', names: ['Frostel', 'Glacior', 'Blizzarch'] },
    { id: 'gustling', type: 'gale', names: ['Gustling', 'Cyclowl', 'Tempestral'] },
    { id: 'gloomp',  type: 'shade', names: ['Gloomp', 'Nightcrawl', 'Umbravor'] },
  ];
  const HP = [100, 135, 175], SPEED = [225, 240, 255], BOLT_DMG = [8, 11, 13], BOLT_CD = [0.34, 0.3, 0.3], RAD = [17, 21, 26];
  const EVO = [70, 180];            // XP needed for stage 2 and stage 3
  const BOLT_SPEED = 560, BEAM_COST = 60, BEAM_WIND = 0.4, BEAM_TIME = 0.55, DASH_CD = 1.1;
  const mult = (a, b) => (TYPES[a].beats.includes(b) ? 1.4 : TYPES[b].beats.includes(a) ? 0.7 : 1);

  const LEVELS = [
    { name: 'Easy',   aim: 0.45, dodge: 0.12, beam: 0.35, fire: 0.55, spd: 0.88, mul: 0.7 },
    { name: 'Normal', aim: 0.7,  dodge: 0.35, beam: 0.6,  fire: 0.8,  spd: 0.97, mul: 1 },
    { name: 'Hard',   aim: 0.92, dodge: 0.7,  beam: 0.85, fire: 1,    spd: 1.05, mul: 1.4 },
  ];
  const lerpLevel = t => {
    const a = LEVELS[0], b = LEVELS[2], o = {};
    for (const k of ['aim', 'dodge', 'beam', 'fire', 'spd']) o[k] = a[k] + (b[k] - a[k]) * t;
    return o;
  };
  const THEMES = [
    { a: '#1f4a2c', b: '#143420', line: 'rgba(255,255,255,.05)', rock: '#6f7f6a' },
    { a: '#3a2a4a', b: '#1c1228', line: 'rgba(255,255,255,.05)', rock: '#7a6a8a' },
    { a: '#2a4a5a', b: '#122633', line: 'rgba(255,255,255,.07)', rock: '#8aa0b0' },
  ];

  // ---------- State ----------
  const prefs = { beast: 0, level: 1, ...Arcade.load('ba:prefs', {}) };
  let mode = 'duel', state = 'menu', fighters = [], projs = [], orbs = [], rocks = [], beams = [], time = 0, countT = 0;
  let theme = THEMES[0], roundWins = [], round = 0, banner = null, orbT = 3, bout = 0, leagueFoes = [];
  let run = { dmg: 0, kos: 0, evos: 0, maxStage: 1, lostRound: false, bouts: 0 };
  let matchLevel = 1;

  const keys = new Set();
  const mouse = { x: W / 2, y: H / 2, down: false, moved: -99, beamPress: false, dashPress: false };
  const pressed = { beam: false, dash: false, bolt: false };

  const nameOf = f => BEASTS[f.b].names[f.stage - 1];
  function makeFighter(i, b, human, spawn, ai, xp0 = 0) {
    const f = {
      i, b, type: BEASTS[b].type, human, x: spawn.x, y: spawn.y, vx: 0, vy: 0, stage: 1, xp: 0, hp: HP[0], maxHp: HP[0], r: RAD[0],
      energy: 40, cd: 0.4, dashT: 0, dashCd: 0, dvx: 0, dvy: 0, inv: 0, stun: 0, beam: null, face: i % 2 ? Math.PI : 0, flash: 0, alive: true,
      ai: ai ? { t: 0, strafe: 1, err: 0, want: 220, P: ai } : null, blink: R(0, 5), out: false, evoT: 0, dealt: 0,
    };
    if (xp0) gainXp(f, xp0, true);
    return f;
  }

  function gainXp(f, n, quiet) {
    f.xp += n;
    while (f.stage < 3 && f.xp >= EVO[f.stage - 1]) {
      const oldMax = f.maxHp;
      f.stage++;
      f.maxHp = HP[f.stage - 1];
      f.r = RAD[f.stage - 1];
      f.hp = Math.min(f.maxHp, f.hp + (f.maxHp - oldMax) + f.maxHp * 0.2);
      f.evoT = 1.2;
      if (!quiet) {
        floats.add(`EVOLVED: ${nameOf(f)}!`, f.x, f.y - 40, { color: '#fff', size: 20, life: 1.6 });
        shake.add(0.5);
        fx.burst(40, () => ({ x: f.x, y: f.y, vx: R(-260, 260), vy: R(-260, 260), life: R(0.4, 0.9), size: R(3, 6), color: R(0, 1) < 0.5 ? '#fff' : TYPES[f.type].color, drag: 2 }));
        Arcade.tone({ freq: 330, to: 990, dur: 0.5, type: 'triangle', vol: 0.06 });
        if (f.human) { run.evos++; run.maxStage = Math.max(run.maxStage, f.stage); if (f.stage === 3) Arcade.flag('beast-arena-final'); }
      }
    }
  }

  // ---------- Arena ----------
  function buildRocks() {
    rocks = [];
    const n = 4 + Math.floor(R(0, 3));
    let tries = 0;
    while (rocks.length < n && tries++ < 200) {
      const r = R(24, 42), x = R(190, W - 190), y = R(150, H - 100);
      if (Math.hypot(x - W / 2, y - H / 2) < 50 && rocks.length < 1) { rocks.push({ x, y, r }); continue; }
      if (rocks.every(k => Math.hypot(k.x - x, k.y - y) > k.r + r + 90)) rocks.push({ x, y, r });
    }
  }
  const SPAWNS = {
    2: [{ x: 130, y: H / 2 + 24 }, { x: W - 130, y: H / 2 + 24 }],
    4: [{ x: 130, y: 170 }, { x: W - 130, y: 170 }, { x: 130, y: H - 80 }, { x: W - 130, y: H - 80 }],
  };

  function startRound() {
    projs = []; orbs = []; beams = []; orbT = 3;
    theme = THEMES[Math.floor(R(0, THEMES.length))];
    buildRocks();
    // Keep the rocks off the spawn points.
    rocks = rocks.filter(k => SPAWNS[fighters.length].every(s => Math.hypot(k.x - s.x, k.y - s.y) > k.r + 70));
    fighters.forEach((f, i) => {
      const s = SPAWNS[fighters.length][i];
      Object.assign(f, { x: s.x, y: s.y, vx: 0, vy: 0, stage: 1, xp: f.startXp || 0, hp: HP[0], maxHp: HP[0], r: RAD[0], energy: 40, cd: 0.4, dashT: 0, dashCd: 0, inv: 0, stun: 0, beam: null, alive: true, out: false, evoT: 0, face: s.x < W / 2 ? 0 : Math.PI });
      if (f.xp) { const x = f.xp; f.xp = 0; gainXp(f, x, true); }
    });
    state = 'countdown'; countT = 2.4;
    banner = null;
    ui.hide();
    updateHud();
  }

  function pickFoe(avoid) {
    const pool = BEASTS.map((_, i) => i).filter(i => !avoid.includes(i));
    return pool[Math.floor(R(0, pool.length))];
  }

  function startMatch(m) {
    mode = m;
    matchLevel = prefs.level;
    run = { dmg: 0, kos: 0, evos: 0, maxStage: 1, lostRound: false, bouts: 0 };
    round = 0; bout = 0;
    if (m === 'league') {
      const others = BEASTS.map((_, i) => i).filter(i => i !== prefs.beast);
      for (let i = others.length - 1; i > 0; i--) { const j = Math.floor(R(0, i + 1)); [others[i], others[j]] = [others[j], others[i]]; }
      leagueFoes = others.slice(0, 7);
      leagueFoes.push(pickFoe([prefs.beast])); // the Champion
      setupLeagueBout();
    } else if (m === 'ffa') {
      const foes = []; const av = [prefs.beast];
      for (let k = 0; k < 3; k++) { const b = pickFoe(av); av.push(b); foes.push(b); }
      fighters = [makeFighter(0, prefs.beast, true, SPAWNS[4][0]), ...foes.map((b, k) => makeFighter(k + 1, b, false, SPAWNS[4][k + 1], LEVELS[matchLevel]))];
      roundWins = [0, 0, 0, 0];
      startRound();
    } else {
      const foe = pickFoe([prefs.beast]);
      fighters = [makeFighter(0, prefs.beast, true, SPAWNS[2][0]), makeFighter(1, foe, false, SPAWNS[2][1], LEVELS[matchLevel])];
      roundWins = [0, 0];
      startRound();
    }
  }

  function setupLeagueBout() {
    const t = bout / 7;
    const ai = lerpLevel(t);
    if (bout === 7) { ai.spd = 1.08; ai.aim = 0.95; }
    const foe = makeFighter(1, leagueFoes[bout], false, SPAWNS[2][1], ai);
    foe.startXp = bout === 7 ? EVO[0] : bout * 9;
    fighters = [makeFighter(0, prefs.beast, true, SPAWNS[2][0]), foe];
    roundWins = [0, 0];
    startRound();
    banner = { text: bout === 7 ? 'Champion bout!' : `League bout ${bout + 1} of 8`, sub: `${nameOf(foe)} · ${TYPES[foe.type].icon} ${foe.type}`, t: 2.4 };
  }

  // ---------- Geometry ----------
  function rayRock(x, y, ang, maxLen) {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    let best = maxLen;
    for (const k of rocks) {
      const ox = k.x - x, oy = k.y - y, t = ox * dx + oy * dy;
      if (t < 0) continue;
      const d2 = ox * ox + oy * oy - t * t;
      if (d2 > k.r * k.r) continue;
      const hit = t - Math.sqrt(k.r * k.r - d2);
      if (hit >= 0 && hit < best) best = hit;
    }
    return best;
  }
  function rayBounds(x, y, ang) {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    let t = 2000;
    if (dx > 0) t = Math.min(t, (BX1 - x) / dx); else if (dx < 0) t = Math.min(t, (BX0 - x) / dx);
    if (dy > 0) t = Math.min(t, (BY1 - y) / dy); else if (dy < 0) t = Math.min(t, (BY0 - y) / dy);
    return Math.max(0, t);
  }
  // Intersection of two rays (a then b), as distances along each. null if they don't cross.
  function rayCross(ax, ay, aa, bx, by, ba) {
    const adx = Math.cos(aa), ady = Math.sin(aa), bdx = Math.cos(ba), bdy = Math.sin(ba);
    const det = adx * bdy - ady * bdx;
    if (Math.abs(det) < 1e-4) return null;
    const ox = bx - ax, oy = by - ay;
    const ta = (ox * bdy - oy * bdx) / det, tb = (ox * ady - oy * adx) / det;
    return ta > 0 && tb > 0 ? { ta, tb } : null;
  }
  const distToRay = (px, py, x, y, ang) => {
    const dx = Math.cos(ang), dy = Math.sin(ang), ox = px - x, oy = py - y;
    const t = ox * dx + oy * dy;
    return { t, d: Math.abs(ox * dy - oy * dx) };
  };

  // ---------- Combat ----------
  function hurt(target, src, raw, kx, ky) {
    if (!target.alive || target.inv > 0 || !src) return;
    const m = mult(src.type, target.type);
    const dmg = Math.round(raw * m * 10) / 10;
    target.hp -= dmg;
    target.flash = 0.12;
    target.vx += kx; target.vy += ky;
    target.energy = Math.min(100, target.energy + dmg * 0.5);
    src.energy = Math.min(100, src.energy + dmg * 0.4);
    src.dealt += dmg;
    gainXp(src, dmg * 1.1);
    gainXp(target, dmg * 0.35);
    if (src.human) run.dmg += dmg;
    floats.add(String(Math.round(dmg)), target.x + R(-10, 10), target.y - target.r - 6, { color: m > 1 ? '#ff8a3d' : m < 1 ? '#9aa4b2' : '#fff', size: m > 1 ? 22 : 16 });
    if (m !== 1 && R(0, 1) < 0.3) floats.add(m > 1 ? 'Super effective!' : 'Not very effective', target.x, target.y - target.r - 26, { color: m > 1 ? '#ffb347' : '#9aa4b2', size: 12 });
    fx.burst(5, () => ({ x: target.x, y: target.y, vx: R(-140, 140), vy: R(-140, 140), life: R(0.2, 0.45), size: R(2, 4), color: TYPES[src.type].color, drag: 3 }));
    Arcade.tone({ freq: 220, to: 120, dur: 0.08, type: 'square', vol: 0.03 });
    if (target.hp <= 0) knockOut(target, src);
  }
  function knockOut(f, by) {
    f.alive = false; f.hp = 0; f.beam = null; f.out = true;
    f.deathOrder = fighters.filter(x => !x.alive).length;
    shake.add(0.6);
    fx.burst(34, () => ({ x: f.x, y: f.y, vx: R(-280, 280), vy: R(-280, 280), life: R(0.5, 1.1), size: R(3, 7), color: R(0, 1) < 0.5 ? TYPES[f.type].color : '#fff', drag: 2 }));
    Arcade.tone({ freq: 400, to: 60, dur: 0.4, type: 'sawtooth', vol: 0.05 });
    if (by && by.human && f !== by) { run.kos++; }
  }

  function fireBolt(f, ang) {
    if (f.cd > 0 || f.beam || f.stun > 0) return;
    f.cd = BOLT_CD[f.stage - 1];
    const shots = f.stage === 3 ? [-0.1, 0.1] : [0];
    for (const o of shots) {
      const a = ang + o;
      projs.push({ x: f.x + Math.cos(a) * f.r, y: f.y + Math.sin(a) * f.r, vx: Math.cos(a) * BOLT_SPEED, vy: Math.sin(a) * BOLT_SPEED, r: 6 + f.stage, dmg: BOLT_DMG[f.stage - 1], owner: f, life: 1.1 });
    }
    f.vx -= Math.cos(ang) * 14; f.vy -= Math.sin(ang) * 14;
    Arcade.tone({ freq: 640, to: 900, dur: 0.07, type: 'square', vol: 0.025 });
  }
  function fireBeam(f, ang) {
    if (f.beam || f.energy < BEAM_COST || f.stun > 0) return;
    f.energy -= BEAM_COST;
    f.beam = { ang, wind: BEAM_WIND, t: BEAM_TIME, len: 0, power: f.stage * 10 + R(0, 6), clashing: false, won: false, ticks: {}, spark: null };
    Arcade.tone({ freq: 200, to: 520, dur: BEAM_WIND, type: 'sawtooth', vol: 0.03 });
  }
  function dash(f, mx, my) {
    if (f.dashCd > 0 || f.beam || f.stun > 0) return;
    const l = Math.hypot(mx, my);
    if (l < 0.1) { mx = Math.cos(f.face); my = Math.sin(f.face); } else { mx /= l; my /= l; }
    f.dvx = mx * 640; f.dvy = my * 640; f.dashT = 0.17; f.inv = 0.26; f.dashCd = DASH_CD;
    Arcade.tone({ freq: 300, to: 700, dur: 0.12, type: 'triangle', vol: 0.03 });
  }

  // ---------- Update ----------
  function intentPlayer(f) {
    let mx = 0, my = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx--;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx++;
    if (keys.has('KeyW') || keys.has('ArrowUp')) my--;
    if (keys.has('KeyS') || keys.has('ArrowDown')) my++;
    let ang = f.face;
    if (time - mouse.moved < 3) ang = Math.atan2(mouse.y - f.y, mouse.x - f.x);
    else {
      let best = 1e9, tg = null;
      for (const o of fighters) if (o !== f && o.alive) { const d = Math.hypot(o.x - f.x, o.y - f.y); if (d < best) { best = d; tg = o; } }
      if (tg) ang = Math.atan2(tg.y - f.y, tg.x - f.x);
    }
    const it = { mx, my, ang, fire: keys.has('KeyJ') || mouse.down, beam: pressed.beam, dash: pressed.dash };
    pressed.beam = pressed.dash = false;
    return it;
  }

  function intentBot(f, dt) {
    const ai = f.ai, P = ai.P;
    ai.t -= dt;
    let tgt = null, best = 1e9;
    for (const o of fighters) if (o !== f && o.alive) { const d = Math.hypot(o.x - f.x, o.y - f.y); if (d < best) { best = d; tgt = o; } }
    if (!tgt) return { mx: 0, my: 0, ang: f.face, fire: false, beam: false, dash: false };
    if (ai.t <= 0) { ai.t = 0.3 + R(0, 0.5); ai.strafe = R(0, 1) < 0.5 ? -1 : 1; ai.err = (R(0, 1) - 0.5) * (1 - P.aim) * 0.9; ai.want = 170 + R(0, 140); }
    const dx = tgt.x - f.x, dy = tgt.y - f.y, d = best || 1, nx = dx / d, ny = dy / d;
    let mx = 0, my = 0;
    if (d > ai.want + 40) { mx += nx; my += ny; } else if (d < ai.want - 40) { mx -= nx; my -= ny; }
    mx += -ny * ai.strafe * 0.8; my += nx * ai.strafe * 0.8;
    // Grab an orb when it's close and no one is in your face.
    let orb = null, od = 280;
    for (const o of orbs) { const dd = Math.hypot(o.x - f.x, o.y - f.y); if (dd < od) { od = dd; orb = o; } }
    if (orb && d > 150) { mx += (orb.x - f.x) / od * 1.4; my += (orb.y - f.y) / od * 1.4; }
    if (f.x < BX0 + 80) mx += 1.5; if (f.x > BX1 - 80) mx -= 1.5; if (f.y < BY0 + 70) my += 1.5; if (f.y > BY1 - 70) my -= 1.5;
    // Sidestep beams.
    for (const o of fighters) {
      if (o === f || !o.beam) continue;
      const { t, d: pd } = distToRay(f.x, f.y, o.x, o.y, o.beam.ang);
      if (t > 0 && pd < 60) { const s = Math.sign((f.x - o.x) * -Math.sin(o.beam.ang) + (f.y - o.y) * Math.cos(o.beam.ang)) || 1; mx += -Math.sin(o.beam.ang) * s * 3; my += Math.cos(o.beam.ang) * s * 3; }
    }
    const lead = d / BOLT_SPEED * P.aim;
    const ang = Math.atan2(tgt.y + tgt.vy * lead - f.y, tgt.x + tgt.vx * lead - f.x) + ai.err;
    const fire = d < 560 && R(0, 1) < P.fire * dt * 7;
    const beam = !f.beam && f.energy >= BEAM_COST && d < 650 && R(0, 1) < P.beam * dt * 1.3;
    let dsh = false;
    if (f.dashCd <= 0) {
      for (const p of projs) {
        if (p.owner === f) continue;
        const rx = f.x - p.x, ry = f.y - p.y, rd = Math.hypot(rx, ry);
        if (rd < 150 && (p.vx * rx + p.vy * ry) / (rd * BOLT_SPEED) > 0.8 && R(0, 1) < P.dodge * dt * 9) { dsh = true; mx = -p.vy / BOLT_SPEED * ai.strafe; my = p.vx / BOLT_SPEED * ai.strafe; break; }
      }
    }
    // While a beam is clashing, a bot mashes too.
    if (f.beam && f.beam.clashing && R(0, 1) < P.aim * dt * 9) f.beam.power += 3;
    return { mx, my, ang, fire, beam, dash: dsh, spd: P.spd };
  }

  function stepFighter(f, it, dt) {
    f.blink -= dt; if (f.blink < -4) f.blink = R(1, 5);
    f.cd -= dt; f.dashCd -= dt; f.inv -= dt; f.stun -= dt; f.flash -= dt; f.evoT -= dt;
    f.energy = Math.min(100, f.energy + dt * 9);
    if (!f.alive) return;
    f.face = it.ang;
    if (it.dash) dash(f, it.mx, it.my);
    if (it.fire) fireBolt(f, it.ang);
    if (it.beam) fireBeam(f, it.ang);
    let slow = f.beam ? (f.beam.wind > 0 ? 0.25 : 0.5) : 1;
    if (f.stun > 0) slow = 0;
    const sp = SPEED[f.stage - 1] * (it.spd || 1) * slow;
    const l = Math.hypot(it.mx, it.my);
    const tx = l > 0.05 ? it.mx / Math.max(1, l) * sp : 0, ty = l > 0.05 ? it.my / Math.max(1, l) * sp : 0;
    f.vx += (tx - f.vx) * Math.min(1, dt * 9);
    f.vy += (ty - f.vy) * Math.min(1, dt * 9);
    let mvx = f.vx, mvy = f.vy;
    if (f.dashT > 0) { f.dashT -= dt; mvx += f.dvx; mvy += f.dvy; if (R(0, 1) < 0.8) fx.emit({ x: f.x, y: f.y, life: 0.3, size: f.r * 0.7, color: Gfx.alpha(TYPES[f.type].color, 0.5), grow: -f.r * 2 }); }
    f.x += mvx * dt; f.y += mvy * dt;
    f.x = clamp(f.x, BX0 + f.r, BX1 - f.r); f.y = clamp(f.y, BY0 + f.r, BY1 - f.r);
    for (const k of rocks) {
      const dx = f.x - k.x, dy = f.y - k.y, d = Math.hypot(dx, dy), min = k.r + f.r;
      if (d < min && d > 0) { f.x = k.x + dx / d * min; f.y = k.y + dy / d * min; }
    }
    // Beasts push each other apart.
    for (const o of fighters) {
      if (o === f || !o.alive) continue;
      const dx = f.x - o.x, dy = f.y - o.y, d = Math.hypot(dx, dy), min = f.r + o.r;
      if (d < min && d > 0) { const p = (min - d) / 2; f.x += dx / d * p; f.y += dy / d * p; }
    }
    // Orbs.
    for (let i = orbs.length - 1; i >= 0; i--) {
      const o = orbs[i];
      if (Math.hypot(o.x - f.x, o.y - f.y) < f.r + 12) {
        orbs.splice(i, 1);
        f.energy = Math.min(100, f.energy + 14);
        f.hp = Math.min(f.maxHp, f.hp + 4);
        gainXp(f, 14);
        fx.burst(8, () => ({ x: o.x, y: o.y, vx: R(-100, 100), vy: R(-100, 100), life: 0.4, size: 3, color: '#ffe066', drag: 3 }));
        Arcade.tone({ freq: 700, to: 1100, dur: 0.1, type: 'triangle', vol: 0.03 });
      }
    }
  }

  function stepBeams(dt) {
    // Work out each active beam's reach: rocks and walls stop it, and a crossing beam can too.
    const live = [];
    for (const f of fighters) {
      const b = f.beam;
      if (!b) continue;
      if (!f.alive) { f.beam = null; continue; }
      if (b.wind > 0) { b.wind -= dt; b.len = Math.min(rayBounds(f.x, f.y, b.ang), rayRock(f.x, f.y, b.ang, 2000)); continue; }
      b.t -= dt;
      b.clashing = false;
      b.len = Math.min(rayBounds(f.x, f.y, b.ang), rayRock(f.x, f.y, b.ang, 2000));
      b.spark = null;
      live.push(f);
    }
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const A = live[i], B = live[j], a = A.beam, b = B.beam;
      const c = rayCross(A.x, A.y, a.ang, B.x, B.y, b.ang);
      if (!c || c.ta > a.len || c.tb > b.len) continue;
      a.clashing = b.clashing = true;
      const px = A.x + Math.cos(a.ang) * c.ta, py = A.y + Math.sin(a.ang) * c.ta;
      a.spark = b.spark = { x: px, y: py };
      if (a.power > b.power) { b.len = c.tb; a.won = true; } else if (b.power > a.power) { a.len = c.ta; b.won = true; } else { a.len = c.ta; b.len = c.tb; }
      if (R(0, 1) < 0.9) fx.burst(2, () => ({ x: px, y: py, vx: R(-220, 220), vy: R(-220, 220), life: R(0.15, 0.35), size: R(2, 5), color: R(0, 1) < 0.5 ? '#fff' : '#ffe066', drag: 3 }));
      shake.add(0.03);
    }
    for (const f of live) {
      const b = f.beam;
      for (const o of fighters) {
        if (o === f || !o.alive || o.inv > 0) continue;
        const { t, d } = distToRay(o.x, o.y, f.x, f.y, b.ang);
        if (t < 0 || t - o.r > b.len || d > o.r + 8) continue;
        b.ticks[o.i] = (b.ticks[o.i] ?? 0) - dt;
        if (b.ticks[o.i] <= 0) { b.ticks[o.i] = 0.1; hurt(o, f, 4 + 2 * f.stage, Math.cos(b.ang) * 40, Math.sin(b.ang) * 40); }
      }
      if (b.t <= 0) {
        if (b.won && f.human) Arcade.flag('beast-arena-clash');
        f.beam = null;
      }
    }
  }

  function update(dt) {
    time += dt;
    fx.update(dt); floats.update(dt); shake.update(dt);
    if (banner) { banner.t -= dt; if (banner.t <= 0) banner = null; }
    if (state === 'countdown') {
      countT -= dt;
      for (const f of fighters) { f.evoT -= dt; f.flash -= dt; }
      if (countT <= 0) { state = 'play'; banner = { text: 'FIGHT!', t: 0.8, sub: '' }; Arcade.tone({ freq: 440, to: 880, dur: 0.25, type: 'square', vol: 0.05 }); }
      return;
    }
    if (state !== 'play' && state !== 'roundover') return;
    for (const f of fighters) {
      const it = state === 'roundover' ? { mx: 0, my: 0, ang: f.face, fire: false, beam: false, dash: false } : f.human ? intentPlayer(f) : f.alive ? intentBot(f, dt) : { mx: 0, my: 0, ang: f.face };
      stepFighter(f, it, dt);
    }
    stepBeams(dt);
    // Bolts.
    for (let i = projs.length - 1; i >= 0; i--) {
      const p = projs[i];
      p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
      let dead = p.life <= 0 || p.x < BX0 || p.x > BX1 || p.y < BY0 || p.y > BY1;
      if (!dead) for (const k of rocks) if (Math.hypot(p.x - k.x, p.y - k.y) < k.r + p.r) { dead = true; break; }
      if (!dead) for (const f of fighters) {
        if (f === p.owner || !f.alive) continue;
        if (Math.hypot(p.x - f.x, p.y - f.y) < f.r + p.r) {
          if (f.inv > 0) continue;
          hurt(f, p.owner, p.dmg, p.vx * 0.05, p.vy * 0.05);
          dead = true; break;
        }
      }
      if (R(0, 1) < 0.6) fx.emit({ x: p.x, y: p.y, life: 0.2, size: p.r * 0.8, color: Gfx.alpha(TYPES[p.owner.type].color, 0.6), grow: -p.r * 3 });
      if (dead) { fx.burst(3, () => ({ x: p.x, y: p.y, vx: R(-80, 80), vy: R(-80, 80), life: 0.25, size: 2, color: TYPES[p.owner.type].color, drag: 3 })); projs.splice(i, 1); }
    }
    // Orbs appear now and then.
    if (state === 'play') {
      orbT -= dt;
      if (orbT <= 0 && orbs.length < 3) {
        orbT = 4 + R(0, 2.5);
        for (let tries = 0; tries < 20; tries++) {
          const x = R(BX0 + 60, BX1 - 60), y = R(BY0 + 50, BY1 - 50);
          if (rocks.every(k => Math.hypot(k.x - x, k.y - y) > k.r + 20)) { orbs.push({ x, y }); break; }
        }
      }
      const alive = fighters.filter(f => f.alive);
      const pl = fighters[0];
      if (alive.length <= 1 || (mode === 'ffa' && !pl.alive && !pl.over)) endRound(alive[0] || null);
    }
  }

  // ---------- Round / match flow ----------
  function endRound(winner) {
    state = 'roundover';
    round++;
    const pl = fighters[0];
    if (mode === 'ffa' && !pl.alive && winner !== pl) pl.over = true;
    if (winner) {
      roundWins[winner.i]++;
      banner = { text: `${nameOf(winner)} ${winner.human ? 'wins' : 'wins'} the round!`, t: 2.4, color: TYPES[winner.type].color, sub: '' };
      if (!winner.human) run.lostRound = true;
      Arcade.tone({ freq: winner.human ? 523 : 262, to: winner.human ? 1046 : 200, dur: 0.35, type: 'triangle', vol: 0.05 });
    } else banner = { text: 'Draw!', t: 2.4, color: '#fff', sub: '' };
    updateHud();
    const need = mode === 'duel' || mode === 'league' ? 2 : 1;
    const champ = roundWins.findIndex(w => w >= need);
    setTimeout(() => {
      if (state !== 'roundover') return;
      if (champ >= 0 || (mode === 'ffa')) endMatch(champ >= 0 ? champ : -1);
      else { fighters.forEach(f => (f.dealt = f.dealt)); startRound(); }
    }, 2300);
  }

  function scoreNow(won, extra = 0) {
    return Math.round((run.dmg * 1.5 + run.kos * 200 + run.maxStage * 100 + (won ? 500 : 0) + extra) * (mode === 'league' ? 1 : LEVELS[matchLevel].mul));
  }

  function endMatch(champ) {
    const pl = fighters[0];
    if (mode === 'league') {
      if (champ === 0) {
        run.bouts++;
        Arcade.flag('beast-arena-win');
        if (run.bouts >= 8) { finishScore(true, `League cleared! ${nameOf(pl)} is the new Champion.`); return; }
        bout++;
        run.leagueScore = (run.leagueScore || 0) + 500;
        state = 'bout';
        ui.show({ title: `Bout ${bout} won!`, html: `<p>${nameOf(pl)} fought through ${run.bouts} of 8 bouts. Next: bout ${bout + 1}${bout === 7 ? ', the Champion' : ''}.</p>`, button: 'Next bout', onAction: () => setupLeagueBout(), delay: 300 });
        updateHud();
        return;
      }
      finishScore(false, `Knocked out in bout ${bout + 1} of 8.`);
      return;
    }
    if (mode === 'ffa') {
      const won = champ === 0;
      const placeNo = won ? 1 : fighters.filter(f => f.alive || (f.deathOrder > pl.deathOrder)).length + 1;
      if (won) Arcade.flag('beast-arena-ffa');
      finishScore(won, won ? 'Last beast standing!' : `You finished ${['', '1st', '2nd', '3rd', '4th'][placeNo]} of 4.`, (4 - placeNo) * 300);
      return;
    }
    const won = champ === 0;
    if (won) {
      Arcade.flag('beast-arena-win');
      Arcade.flag('beast-arena-duel');
      if (!run.lostRound) Arcade.flag('beast-arena-flawless');
    }
    finishScore(won, won ? `You won ${roundWins[0]}–${roundWins[1]}.` : `${nameOf(fighters[1])} wins ${roundWins[1]}–${roundWins[0]}.`);
  }

  function finishScore(won, line, extra = 0) {
    state = 'over';
    const lg = mode === 'league';
    const sc = scoreNow(won, extra + (lg ? run.bouts * 500 + (won ? 1500 : 0) : 0));
    if (lg && run.bouts >= 8) Arcade.flag('beast-arena-league');
    Arcade.finish(ui, {
      score: sc,
      title: won ? (lg ? 'League Champion! 🏆' : 'Victory! 🏆') : 'Knocked out',
      lines: [line, `${Math.round(run.dmg)} damage · ${run.kos} KO${run.kos === 1 ? '' : 's'} · ${run.evos} evolution${run.evos === 1 ? '' : 's'}${lg ? '' : ' · ' + LEVELS[matchLevel].name}`],
      button: 'Play again',
      onAction: () => startMatch(mode),
    });
    const panel = overlayEl.querySelector('.panel');
    if (panel) {
      panel.insertAdjacentHTML('beforeend', '<div class="menu" style="margin-top:8px"><button class="btn secondary" type="button" data-menu>Menu</button></div>');
      panel.querySelector('[data-menu]').addEventListener('click', showMenu);
    }
    updateHud();
  }

  // ---------- Input ----------
  const mpos = e => {
    const r = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - r.left) / r.width * W; mouse.y = (e.clientY - r.top) / r.height * H;
    mouse.moved = time;
  };
  canvas.addEventListener('mousemove', mpos);
  canvas.addEventListener('mousedown', e => {
    mpos(e);
    if (state !== 'play') return;
    if (e.button === 2) pressed.beam = true; else { mouse.down = true; boltMash(); }
    e.preventDefault();
  });
  addEventListener('mouseup', e => { if (e.button !== 2) mouse.down = false; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  const boltMash = () => { const p = fighters[0]; if (p && p.beam && p.beam.clashing) p.beam.power += 3; };
  addEventListener('keydown', e => {
    keys.add(e.code);
    if (state !== 'play' && state !== 'countdown') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyL') pressed.dash = true;
    if (e.code === 'KeyK' || e.code === 'KeyE') pressed.beam = true;
    if (e.code === 'KeyJ') boltMash();
    if (e.code === 'KeyP' || e.code === 'Escape') pause();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); mouse.down = false; });
  function pause() {
    if (state !== 'play' && state !== 'countdown') return;
    const was = state;
    state = 'paused';
    ui.show({ title: 'Paused', html: '<div class="menu"><button class="btn secondary" type="button" data-menu>Quit to menu</button></div>', button: 'Resume', onAction: () => { state = was; ui.hide(); }, onRender: p => p.querySelector('[data-menu]').addEventListener('click', showMenu) });
  }
  Arcade.onBlur(() => { if (state === 'play' || state === 'countdown') pause(); });

  // ---------- Drawing ----------
  function drawBeast(f, x, y, scale = 1, now = time) {
    const T = TYPES[f.type], st = f.stage, r = f.r * scale, face = f.face;
    ctx.save();
    ctx.translate(x, y);
    Gfx.shadow(ctx, 0, r * 0.9, r * 1.2, r * 0.5, 0.3);
    if (st === 3) { ctx.strokeStyle = Gfx.alpha(T.color, 0.35 + 0.2 * Math.sin(now * 5)); ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, r + 8 + Math.sin(now * 5) * 2, 0, TAU); ctx.stroke(); }
    ctx.rotate(face);
    const wob = Math.sin(now * 9 + f.i) * 0.06;
    ctx.rotate(wob);
    const body = f.flash > 0 ? '#fff' : T.color, dark = f.flash > 0 ? '#fff' : T.dark;
    ctx.fillStyle = dark; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 2;
    // Back adornments, by type.
    switch (f.type) {
      case 'ember': for (let k = 0; k < st; k++) { const s = 1 - k * 0.22; ctx.fillStyle = k ? '#ffd23f' : '#ff9a3d'; ctx.beginPath(); ctx.moveTo(-r * 0.7 - k * r * 0.5, -r * 0.3 * s); ctx.lineTo(-r * 1.5 - k * r * 0.55, Math.sin(now * 12 + k) * r * 0.2); ctx.lineTo(-r * 0.7 - k * r * 0.5, r * 0.3 * s); ctx.fill(); } break;
      case 'tide': ctx.fillStyle = dark; for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(-r * 0.1, s * r * 0.8); ctx.lineTo(-r * (0.9 + st * 0.2), s * r * (1.3 + st * 0.15)); ctx.lineTo(-r * 0.6, s * r * 0.6); ctx.fill(); ctx.stroke(); } break;
      case 'leaf': ctx.fillStyle = '#2f8a3a'; for (let k = 0; k < st + 1; k++) { const a = Math.PI + (k - st / 2) * 0.55; ctx.beginPath(); ctx.ellipse(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9, r * 0.5, r * 0.22, a, 0, TAU); ctx.fill(); ctx.stroke(); } break;
      case 'volt': ctx.fillStyle = '#fff3a0'; for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(-r * 0.2, s * r * 0.5); ctx.lineTo(-r * 0.7, s * r * 1.1); ctx.lineTo(-r * 0.5, s * r * 0.9); ctx.lineTo(-r * (1 + st * 0.15), s * r * (1.5 + st * 0.2)); ctx.lineTo(-r * 0.35, s * r * 0.6); ctx.closePath(); ctx.fill(); ctx.stroke(); } break;
      case 'stone': ctx.fillStyle = dark; for (let k = 0; k < st + 1; k++) { const a = Math.PI + (k - st / 2) * 0.7; ctx.save(); ctx.translate(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85); ctx.rotate(a + 0.6); ctx.fillRect(-r * 0.3, -r * 0.3, r * 0.6, r * 0.6); ctx.strokeRect(-r * 0.3, -r * 0.3, r * 0.6, r * 0.6); ctx.restore(); } break;
      case 'frost': ctx.fillStyle = '#e6faff'; for (let k = 0; k < st + 2; k++) { const a = Math.PI + (k - (st + 1) / 2) * 0.5; ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7); ctx.lineTo(Math.cos(a) * r * (1.3 + st * 0.15), Math.sin(a) * r * (1.3 + st * 0.15)); ctx.lineTo(Math.cos(a + 0.2) * r * 0.75, Math.sin(a + 0.2) * r * 0.75); ctx.fill(); ctx.stroke(); } break;
      case 'gale': ctx.fillStyle = '#e6fff0'; for (const s of [-1, 1]) { const fl = Math.sin(now * 10) * 0.25; ctx.beginPath(); ctx.ellipse(-r * 0.2, s * r * (1 + st * 0.12), r * (0.55 + st * 0.2), r * 0.3, s * (0.6 + fl), 0, TAU); ctx.fill(); ctx.stroke(); } break;
      case 'shade': ctx.fillStyle = Gfx.alpha('#c9a8ff', 0.6); for (let k = 0; k < st + 1; k++) { ctx.beginPath(); ctx.arc(-r * (1 + k * 0.4), Math.sin(now * 6 + k * 2) * r * 0.4, r * (0.35 - k * 0.05), 0, TAU); ctx.fill(); } break;
    }
    // Body.
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.2, 0, 0, r * 1.1);
    g.addColorStop(0, f.flash > 0 ? '#fff' : Gfx.shade(body, 0.35)); g.addColorStop(1, body);
    ctx.fillStyle = g; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.stroke();
    // Front features: ears / horns, more with each stage.
    ctx.fillStyle = dark;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(r * 0.2, s * r * 0.55); ctx.lineTo(r * (0.55 + st * 0.1), s * r * (1.1 + st * 0.15)); ctx.lineTo(r * 0.7, s * r * 0.4); ctx.fill(); ctx.stroke();
    }
    if (f.type === 'ember' && st >= 2) { ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.moveTo(r * 0.9, 0); ctx.lineTo(r * 0.5, -r * 0.25); ctx.lineTo(r * 0.5, r * 0.25); ctx.fill(); }
    // Eyes.
    const blink = f.blink < 0 && f.blink > -0.12;
    ctx.fillStyle = '#fff';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(r * 0.45, s * r * 0.32, r * 0.2, blink ? 1.5 : r * 0.24, 0, 0, TAU); ctx.fill(); }
    if (!blink) { ctx.fillStyle = f.alive || f.out ? '#111' : '#111'; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(r * 0.52, s * r * 0.32, r * 0.1, 0, TAU); ctx.fill(); } }
    if (st >= 2) { ctx.strokeStyle = '#111'; ctx.lineWidth = 2; for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(r * 0.28, s * r * 0.5 - s * r * 0.1); ctx.lineTo(r * 0.7, s * r * 0.28 - s * r * 0.1 + (st === 3 ? s * r * 0.1 : 0)); ctx.stroke(); } }
    ctx.restore();
  }

  function drawArena() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, theme.a); g.addColorStop(1, theme.b);
    ctx.fillStyle = '#0a0d12'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = g; Gfx.roundRect(ctx, BX0, BY0, BX1 - BX0, BY1 - BY0, 18); ctx.fill();
    ctx.save(); Gfx.roundRect(ctx, BX0, BY0, BX1 - BX0, BY1 - BY0, 18); ctx.clip();
    ctx.strokeStyle = theme.line; ctx.lineWidth = 1;
    for (let x = BX0; x < BX1; x += 48) { ctx.beginPath(); ctx.moveTo(x, BY0); ctx.lineTo(x, BY1); ctx.stroke(); }
    for (let y = BY0; y < BY1; y += 48) { ctx.beginPath(); ctx.moveTo(BX0, y); ctx.lineTo(BX1, y); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(W / 2, (BY0 + BY1) / 2, 70, 0, TAU); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 3; Gfx.roundRect(ctx, BX0, BY0, BX1 - BX0, BY1 - BY0, 18); ctx.stroke();
    for (const k of rocks) {
      Gfx.shadow(ctx, k.x, k.y + k.r * 0.8, k.r * 1.2, k.r * 0.5, 0.35);
      const rg = ctx.createRadialGradient(k.x - k.r * 0.3, k.y - k.r * 0.3, 3, k.x, k.y, k.r);
      rg.addColorStop(0, Gfx.shade(theme.rock, 0.3)); rg.addColorStop(1, Gfx.shade(theme.rock, -0.3));
      ctx.fillStyle = rg; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(k.x, k.y, k.r, 0, TAU); ctx.fill(); ctx.stroke();
    }
  }

  function drawBeams() {
    for (const f of fighters) {
      const b = f.beam;
      if (!b) continue;
      const T = TYPES[f.type];
      const ex = f.x + Math.cos(b.ang) * b.len, ey = f.y + Math.sin(b.ang) * b.len;
      ctx.save();
      ctx.lineCap = 'round';
      if (b.wind > 0) {
        const p = 1 - b.wind / BEAM_WIND;
        ctx.strokeStyle = Gfx.alpha(T.color, 0.25 + 0.4 * p); ctx.lineWidth = 2 + p * 4; ctx.setLineDash([10, 10]);
        ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = Gfx.alpha('#fff', 0.5 + 0.5 * p); ctx.beginPath(); ctx.arc(f.x + Math.cos(b.ang) * f.r, f.y + Math.sin(b.ang) * f.r, 4 + p * 10, 0, TAU); ctx.fill();
      } else {
        const w = 10 + f.stage * 4 + Math.sin(time * 40) * 2;
        ctx.strokeStyle = Gfx.alpha(T.color, 0.35); ctx.lineWidth = w * 2.2; ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.strokeStyle = T.color; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = w * 0.4; ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(ex, ey); ctx.stroke();
        if (b.spark) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(b.spark.x, b.spark.y, 12 + Math.sin(time * 50) * 4, 0, TAU); ctx.fill(); }
        // The end of the beam sparkles.
        ctx.fillStyle = Gfx.alpha('#fff', 0.8); ctx.beginPath(); ctx.arc(ex, ey, w * 0.7, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  }

  function draw() {
    const off = shake.offset(8);
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.translate(off.x, off.y);
    drawArena();
    for (const o of orbs) {
      const bob = Math.sin(time * 4 + o.x) * 3;
      Gfx.shadow(ctx, o.x, o.y + 12, 10, 4, 0.3);
      ctx.fillStyle = 'rgba(255,224,102,.3)'; ctx.beginPath(); ctx.arc(o.x, o.y + bob, 15, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffe066'; ctx.strokeStyle = '#b88a00'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(o.x, o.y + bob, 8, 0, TAU); ctx.fill(); ctx.stroke();
    }
    // Aim lines for the player.
    const pl = fighters[0];
    if (state === 'play' && pl && pl.alive) {
      ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 2; ctx.setLineDash([4, 8]);
      ctx.beginPath(); ctx.moveTo(pl.x, pl.y); ctx.lineTo(pl.x + Math.cos(pl.face) * 90, pl.y + Math.sin(pl.face) * 90); ctx.stroke(); ctx.setLineDash([]);
    }
    drawBeams();
    const order = fighters.filter(f => f.alive).sort((a, b) => a.y - b.y);
    for (const f of order) {
      if (f.inv > 0 && f.dashT > 0) ctx.globalAlpha = 0.6;
      drawBeast(f, f.x, f.y);
      ctx.globalAlpha = 1;
      // Name tag and health bar over each beast.
      const w = 52 + f.r;
      Gfx.bar(ctx, f.x - w / 2, f.y - f.r - 18, w, 6, f.hp / f.maxHp, f.hp / f.maxHp > 0.5 ? '#6bdc6b' : f.hp / f.maxHp > 0.25 ? '#ffc93d' : '#ff5a5f');
      if (f.human) Gfx.text(ctx, '▼', f.x, f.y - f.r - 26, { size: 11, stroke: null, color: '#fff' });
    }
    for (const p of projs) {
      const T = TYPES[p.owner.type];
      ctx.fillStyle = Gfx.alpha(T.color, 0.35); ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 2, 0, TAU); ctx.fill();
      ctx.fillStyle = T.color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill(); ctx.stroke();
    }
    fx.draw(ctx);
    floats.draw(ctx);
    ctx.restore();
    drawHud();
  }

  function drawHud() {
    if (state === 'menu') return;
    const n = fighters.length, cw = n === 2 ? 300 : 215;
    fighters.forEach((f, i) => {
      const x = n === 2 ? (i === 0 ? 20 : W - 20 - cw) : 20 + i * ((W - 40 - cw) / (n - 1));
      Gfx.card(ctx, x, 8, cw, 58, { edge: f.human ? 'rgba(255,255,255,.4)' : 'rgba(255,255,255,.12)' });
      const T = TYPES[f.type];
      ctx.fillStyle = T.color; ctx.beginPath(); ctx.arc(x + 18, 24, 9, 0, TAU); ctx.fill();
      Gfx.text(ctx, T.icon, x + 18, 25, { size: 11, stroke: null });
      Gfx.text(ctx, nameOf(f), x + 34, 20, { size: 13, align: 'left', stroke: null, color: f.alive ? '#fff' : '#8d94a1' });
      for (let k = 0; k < 3; k++) { ctx.fillStyle = k < f.stage ? '#ffd23f' : 'rgba(255,255,255,.2)'; ctx.beginPath(); ctx.arc(x + cw - 56 + k * 12, 20, 4, 0, TAU); ctx.fill(); }
      const need = f.stage < 3 ? EVO[f.stage - 1] : 1;
      const base = f.stage > 1 ? EVO[f.stage - 2] : 0;
      Gfx.bar(ctx, x + 10, 32, cw - 20, 9, f.hp / f.maxHp, f.hp / f.maxHp > 0.5 ? '#6bdc6b' : f.hp / f.maxHp > 0.25 ? '#ffc93d' : '#ff5a5f');
      Gfx.bar(ctx, x + 10, 45, (cw - 20) * 0.5 - 3, 5, f.stage < 3 ? (f.xp - base) / (need - base) : 1, '#b58bff');
      Gfx.bar(ctx, x + 10 + (cw - 20) * 0.5 + 3, 45, (cw - 20) * 0.5 - 3, 5, f.energy / 100, f.energy >= BEAM_COST ? '#4fe0ff' : '#3a7a8a');
      if (mode === 'ffa' || true) for (let k = 0; k < (mode === 'ffa' ? 1 : 2); k++) { ctx.fillStyle = k < roundWins[i] ? '#ffd23f' : 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.arc(x + cw - 12 - k * 11, 56, 3.5, 0, TAU); ctx.fill(); }
    });
    if (mode === 'ffa') { /* single round */ }
    const p = fighters[0];
    if (p && state !== 'menu') {
      Gfx.text(ctx, p.dashCd <= 0 ? 'Dash ready' : 'Dash …', 28, H - 14, { size: 11, align: 'left', stroke: null, color: p.dashCd <= 0 ? '#9fe6ff' : '#6b7380' });
      Gfx.text(ctx, p.energy >= BEAM_COST ? 'BEAM READY (right-click / K)' : 'Beam charging', W - 28, H - 14, { size: 11, align: 'right', stroke: null, color: p.energy >= BEAM_COST ? '#4fe0ff' : '#6b7380' });
      if (p.beam && p.beam.clashing) Gfx.text(ctx, 'CLASH! Mash J / click!', W / 2, H - 14, { size: 14, color: '#ffe066' });
    }
    if (state === 'countdown') Gfx.text(ctx, countT > 0.4 ? String(Math.ceil(countT - 0.4)) : 'Go!', W / 2, H / 2, { size: 70, width: 8 });
    if (banner) {
      ctx.globalAlpha = Math.min(1, banner.t * 2);
      Gfx.text(ctx, banner.text, W / 2, 110, { size: 30, color: banner.color || '#fff', width: 6 });
      if (banner.sub) Gfx.text(ctx, banner.sub, W / 2, 140, { size: 15, color: '#cfd6e2', width: 4 });
      ctx.globalAlpha = 1;
    }
  }

  function updateHud() {
    const p = fighters[0];
    $('stage').textContent = p ? p.stage : 1;
    $('kos').textContent = run.kos;
    $('best').textContent = Arcade.getBest(ID).toLocaleString();
  }

  // ---------- Menu ----------
  function menuHtml() {
    const beasts = BEASTS.map((b, i) => `<button class="ba-pick ${i === prefs.beast ? 'on' : ''}" type="button" data-beast="${i}"><span>${TYPES[b.type].icon}</span><b>${b.names[0]}</b><small>${b.type} · ${b.names[1]} · ${b.names[2]}</small></button>`).join('');
    return `<p>Real-time beast duels. Pick a beast, dodge, blast, and <b>evolve mid-fight</b>: land hits and grab gold orbs to grow stronger.</p>
      <div class="ba-picks">${beasts}</div>
      <div class="row" style="margin-top:8px">${LEVELS.map((l, i) => `<button class="btn ${i === prefs.level ? '' : 'secondary'}" type="button" data-level="${i}">${l.name}</button>`).join('')}</div>
      <div class="ba-modes"><button class="btn" type="button" data-mode="duel">Duel · best of 3</button><button class="btn" type="button" data-mode="ffa">Free-for-all · 4 beasts</button><button class="btn" type="button" data-mode="league">League · 8 bouts</button></div>
      <p class="ba-hint">Type edge: 🔥>🌿❄️ · 💧>🔥⚡ · 🌿>💧🪨 · ⚡>🌪️🌑 · 🪨>⚡🔥 · ❄️>🌿🌪️ · 🌪️>🪨🌑 · 🌑>💧❄️ (×1.4 damage)</p>`;
  }
  function wireMenu(p) {
    p.querySelectorAll('[data-beast]').forEach(b => b.addEventListener('click', () => {
      prefs.beast = +b.dataset.beast; Arcade.save('ba:prefs', prefs);
      p.querySelectorAll('[data-beast]').forEach(x => x.classList.toggle('on', +x.dataset.beast === prefs.beast));
    }));
    p.querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', () => {
      prefs.level = +b.dataset.level; Arcade.save('ba:prefs', prefs);
      p.querySelectorAll('[data-level]').forEach(x => x.classList.toggle('secondary', +x.dataset.level !== prefs.level));
    }));
    p.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => startMatch(b.dataset.mode)));
  }
  function showMenu() {
    state = 'menu'; projs = []; orbs = []; beams = []; rocks = []; run = { dmg: 0, kos: 0, evos: 0, maxStage: 1, lostRound: false, bouts: 0 };
    fighters = [makeFighter(0, prefs.beast, true, { x: W / 2, y: H / 2 })];
    ui.show({ title: '🐾 Beast Arena', html: menuHtml(), button: null, onRender: wireMenu });
    updateHud();
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    if ((state === 'play' || state === 'countdown' || state === 'roundover') && overlayEl.hidden) update(dt);
    else { time += dt; fx.update(dt); floats.update(dt); shake.update(dt); }
    if (state === 'menu') { ctx.clearRect(0, 0, W, H); drawArena(); } else draw();
    requestAnimationFrame(frame);
  }
  showMenu();
  requestAnimationFrame(frame);
})();
