/* Skyhop Trials: physics constants, worlds and the 20 stages.
   Stages are built with a small cursor builder: the course runs along +z, the cursor sits on the
   top-front edge of the last path platform, and every pair of path platforms is checked against
   a jump simulation that uses the same physics as game.js, so a stage can't ask for a jump the
   player can't make. Runs in the browser (window.SKY) and in node (module.exports) for tests. */
(() => {
  const PHYS = {
    G: 34, FALL: 1.15, JUMP: 13, DJ: 11.5, SPEED: 8.5, BOUNCE: 21, TERMINAL: -32,
    HX: 0.35, HY: 1.5,
  };

  // Simulates a running jump off an edge at 90% top speed. Returns true if, somewhere at least
  // `gap` ahead horizontally, the feet are above `dy` (so the player can steer down onto it).
  function canReach(gap, dy, { dj = false, bounce = false } = {}) {
    const dt = 1 / 240, need = gap - PHYS.HX + 0.3;
    let x = 0, y = 0, vy = bounce ? PHYS.BOUNCE : PHYS.JUMP, used = !dj;
    const vx = PHYS.SPEED * 0.9;
    for (let i = 0; i < 2000; i++) {
      if (!used && vy <= 0.5) { vy = PHYS.DJ; used = true; }
      vy -= PHYS.G * (vy < 0 ? PHYS.FALL : 1) * dt;
      if (vy < PHYS.TERMINAL) vy = PHYS.TERMINAL;
      x += vx * dt; y += vy * dt;
      if (x >= need && y >= dy + 0.1) return true;
      if (y < dy - 20) return false;
    }
    return false;
  }

  const WORLDS = [
    { name: 'Meadow Isles', blurb: 'Grassy islands, lazy lifts and the springiest mushrooms in the sky.', dj: false,
      top: '#7ddc5a', side: '#b0703e', accent: '#ffd34d', sky: ['#7fd3ff', '#e9f8ff'], fog: '#cdeeff', floor: 'clouds', bpm: 112, root: 262, scale: [0, 2, 4, 7, 9] },
    { name: 'Sugarbelt Works', blurb: 'A candy factory in the clouds. Belts, crumbly cookies and a big mixer.', dj: true,
      top: '#ff9fd0', side: '#8b5cf6', accent: '#7ef2ff', sky: ['#ffb3de', '#fff0fa'], fog: '#ffe0f2', floor: 'clouds', bpm: 120, root: 294, scale: [0, 2, 4, 5, 7, 9] },
    { name: 'Frostbite Peaks', blurb: 'Slippery ice, sideways gusts and updrafts that lift you to the summit.', dj: true,
      top: '#e8f6ff', side: '#5d8fc9', accent: '#7ef2ff', sky: ['#8fb8ff', '#f2f8ff'], fog: '#dce9ff', floor: 'clouds', bpm: 104, root: 247, scale: [0, 3, 5, 7, 10] },
    { name: 'Magma Keep', blurb: 'A castle on a sea of lava. Hot floors and spinning bars that knock you flying.', dj: true,
      top: '#c9b49a', side: '#5a4a5e', accent: '#ff7b2e', sky: ['#ff8a4c', '#ffd7a8'], fog: '#ffbf8a', floor: 'lava', bpm: 128, root: 220, scale: [0, 1, 4, 5, 7, 8] },
    { name: 'Stormspire', blurb: 'The final climb through a thunderstorm. Everything you have learned, at once.', dj: true,
      top: '#b9a6ff', side: '#3b3570', accent: '#ffe14d', sky: ['#3b3f8f', '#9d8cff'], fog: '#7d74c9', floor: 'clouds', bpm: 136, root: 233, scale: [0, 2, 3, 7, 8] },
  ];

  // ---------- Builder ----------
  function Builder(world) {
    const W = WORLDS[world];
    const els = [], issues = [];
    const cur = { x: 0, y: 0, z: 0 };
    let last = null, prevPath = null, pathLen = 0, freeNext = false, signs = 0;
    const dj = W.dj;

    function rectDist(a, b) {
      const dx = Math.max(0, Math.abs(a.x - b.x) - (a.w + b.w) / 2);
      const dz = Math.max(0, Math.abs(a.z - b.z) - (a.d + b.d) / 2);
      return Math.hypot(dx, dz);
    }
    const top = e => e.y + e.h / 2;
    function checkPath(e, label) {
      if (prevPath && !freeNext) {
        const gap = rectDist(prevPath, e), dy = top(e) - top(prevPath);
        const ok = canReach(gap, dy, { dj, bounce: prevPath.t === 'pad' });
        if (!ok) issues.push(`${label}: gap ${gap.toFixed(2)} dy ${dy.toFixed(2)} not reachable`);
        pathLen += Math.hypot(gap + 2, dy);
      }
      freeNext = false;
      prevPath = e;
    }
    function box(t, w, d, o = {}) {
      const h = o.h ?? 1;
      const e = { t, x: cur.x, y: cur.y - h / 2, z: cur.z + d / 2, w, h, d, ...o };
      delete e.ox;
      return e;
    }
    const api = {
      els, issues, cur,
      go(gap, dy = 0, dx = 0) { cur.z += gap; cur.y += dy; cur.x += dx; return api; },
      // Static platform. kind: grass (default), ice, stone.
      plat(w, d, o = {}) {
        const e = box('solid', w, d, { kind: 'grass', ...o });
        els.push(e); checkPath(e, `plat@${cur.z.toFixed(1)}`);
        cur.z += d; last = e; pathLen += d;
        return api;
      },
      ice(w, d, o = {}) { return api.plat(w, d, { kind: 'ice', ...o }); },
      // Conveyor belt: v is [vx, vz] in units per second.
      belt(w, d, v, o = {}) { return api.plat(w, d, { kind: 'belt', bv: v, ...o }); },
      pad(w = 3, d = 3) {
        const e = box('pad', w, d, { h: 0.6 });
        els.push(e); checkPath(e, `pad@${cur.z.toFixed(1)}`);
        cur.z += d; last = e;
        return api;
      },
      fade(w, d) {
        const e = box('fade', w, d, { h: 0.5 });
        els.push(e); checkPath(e, `fade@${cur.z.toFixed(1)}`);
        cur.z += d; last = e;
        return api;
      },
      blink(w, d, period = 3, phase = 0) {
        const e = box('blink', w, d, { h: 0.5, period, phase });
        els.push(e); checkPath(e, `blink@${cur.z.toFixed(1)}`);
        cur.z += d; last = e;
        return api;
      },
      // Moving platform: starts at the cursor and travels by off = [dx, dy, dz] and back.
      move(w, d, off, period = 4, phase = 0) {
        const e = box('move', w, d, { h: 0.6, off, period, phase });
        els.push(e); checkPath(e, `move@${cur.z.toFixed(1)}`);
        const end = { ...e, x: e.x + off[0], y: e.y + off[1], z: e.z + off[2] };
        prevPath = end;
        cur.x += off[0]; cur.y += off[1]; cur.z += off[2] + d; last = end;
        pathLen += Math.hypot(...off);
        return api;
      },
      // Off-path platform for a star, placed relative to the last platform's top-centre.
      side(dx, dy, dz, w, d, kind = 'grass') {
        const e = { t: 'solid', kind, x: last.x + dx, y: top(last) + dy - 0.5, z: last.z + dz, w, h: 1, d };
        if (!canReach(rectDist(last, e), dy, { dj })) issues.push(`side@${e.z.toFixed(1)} unreachable`);
        els.push(e);
        return api;
      },
      star(dx = 0, dy = 1.2, dz = 0, from = 'last') {
        const ref = from === 'side' ? els[els.length - 1] : last;
        els.push({ t: 'star', x: ref.x + dx, y: top(ref) + dy, z: ref.z + dz });
        return api;
      },
      // A star on the most recent side platform.
      sstar(dy = 1.2) { return api.star(0, dy, 0, 'side'); },
      cp() { els.push({ t: 'cp', x: last.x, y: top(last), z: last.z }); return api; },
      spin(len, speed, o = {}) {
        els.push({ t: 'spin', x: last.x + (o.dx || 0), y: top(last) + (o.hy ?? 0.55), z: last.z + (o.dz || 0), len, speed, arms: o.arms || 1, phase: o.phase || 0 });
        return api;
      },
      lava(w, d, dz = 0, dx = 0) {
        els.push({ t: 'lava', x: last.x + dx, y: top(last) - 0.4 + 0.06, z: last.z + dz, w, h: 0.8, d });
        return api;
      },
      // Wind zone over the last platform. v = [vx, vy, vz]: vx/vz push, vy lifts (an acceleration).
      wind(w, h, d, v, o = {}) {
        els.push({ t: 'wind', x: last.x + (o.dx || 0), y: top(last) + h / 2 + (o.dy || 0), z: last.z + (o.dz || 0), w, h, d, v });
        return api;
      },
      sign(text, dx) {
        const sx = dx ?? (last.w / 2 - 0.8) * (signs++ % 2 ? -1 : 1);
        els.push({ t: 'sign', x: last.x + sx, y: top(last), z: last.z - last.d / 2 + 0.9, text });
        return api;
      },
      // The next path platform skips the reach check (an updraft or a bounce off-axis carries you).
      free() { freeNext = true; return api; },
      goal() { els.push({ t: 'goal', x: last.x, y: top(last), z: last.z }); return api; },
      done(name) {
        const tops = els.filter(e => e.h).map(e => e.y + e.h / 2);
        const minTop = Math.min(...tops);
        const stars = els.filter(e => e.t === 'star').length;
        if (stars !== 3) issues.push(`${stars} stars`);
        if (!els.some(e => e.t === 'goal')) issues.push('no goal');
        const moving = els.filter(e => e.t === 'move').length;
        return { name, world, els, issues, killY: minTop - (W.floor === 'lava' ? 5 : 14), lavaY: W.floor === 'lava' ? minTop - 4 : null, par: Math.round(pathLen / 6.5 + 6 + moving * 1.5) };
      },
    };
    return api;
  }

  // ---------- Stages ----------
  // Each world has four stages. Coordinates: units are about a metre; the player is 1.5 tall,
  // jumps about 2.5 high and 6 far, double jumps about 4.4 high.
  const STAGES = [
    // ===== World 1: Meadow Isles (no double jump yet) =====
    [
      ['First Steps', b => b
        .plat(10, 10).sign('Space to jump. You have totally got this.')
        .go(2.5).plat(4, 4)
        .go(3, 1).plat(4, 4).side(6, 0.5, 0, 3, 3).sstar()
        .go(3, 1).plat(6, 6).cp().sign('Checkpoint! Falling is now 40% less dramatic.')
        .go(2.5, 1).plat(3, 3).go(2.5, 1).plat(3, 3).go(2.5, 1).plat(3, 3)
        .go(3).plat(1.6, 12).star(0, 2.2, 1)
        .go(3, -1).plat(7, 6).cp()
        .go(4, -1).plat(3, 3).go(4).plat(3, 3, { ox: 0 }).side(-5.5, 1.5, 0, 2.5, 2.5).sstar()
        .go(3.5, 1).plat(9, 9).goal().done()],
      ['Drift Lane', b => b
        .plat(9, 9).sign('Moving platforms carry you. Free taxi!')
        .go(2.5).plat(4, 4)
        .go(2).move(4, 4, [0, 0, 9], 4.4)
        .go(2).plat(6, 6).cp()
        .go(2).move(3.5, 3.5, [6, 0, 0], 3.6).side(3.5, 0.5, 6, 2.5, 2.5).sstar()
        .go(2).plat(5, 5)
        .go(2).move(4, 4, [0, 5, 0], 4).free()
        .go(1.5).plat(6, 6).cp().sign('Up here the view is great. Do not look down.')
        .go(2.5).move(3, 3, [-6, 0, 4], 4.2).star(0, 1.4, 0)
        .go(2.5).plat(3, 3).go(3).plat(3, 3).go(3, -1).move(3.5, 3.5, [0, 0, 8], 3.8)
        .go(2).plat(4, 4).side(5.5, 0, 0, 2.5, 2.5).sstar()
        .go(3).plat(9, 9).goal().done()],
      ['Boing Bluffs', b => b
        .plat(9, 9).sign('Pink pads go BOING. Science!')
        .go(2).pad(3, 3)
        .go(1.5, 4.5).plat(6, 6)
        .go(2.5).plat(3, 3).go(2.5).pad(3, 3).go(2, 5).plat(5, 5).cp()
        .side(0, 2, 5.5, 2.5, 2.5).sstar()
        .go(3, -1).plat(3, 3).go(3).plat(3, 3).go(2).pad(3, 3)
        .go(4).plat(4, 4).star(0, 3.2, 0)
        .go(3).pad(2.5, 2.5).go(1.5, 5).plat(6, 6).cp()
        .go(3).plat(1.6, 8).go(3, -1).plat(3, 3).side(-5, 0.5, 0, 2.5, 2.5).sstar()
        .go(3).pad(3, 3).go(3, 3).plat(9, 9).goal().done()],
      ['Cloudtop Run', b => b
        .plat(9, 9).sign('White tiles blink. Wait for them to come back.')
        .go(2.5).blink(3, 3, 3, 0).go(2.5).blink(3, 3, 3, 0.33).go(2.5).blink(3, 3, 3, 0.66)
        .go(2.5).plat(6, 6).cp()
        .go(2).move(3.5, 3.5, [0, 0, 8], 3.5).go(2).pad(3, 3).go(2, 4).plat(5, 5)
        .side(6, 0.5, 0, 2.5, 2.5).sstar()
        .go(3).plat(1.4, 10).star(0, 1.4, 2)
        .go(3).plat(6, 6).cp().sign('Almost there! Your legs are doing great.')
        .go(2.5, 1).blink(2.5, 2.5, 2.6, 0).go(2.5, 1).blink(2.5, 2.5, 2.6, 0.4).go(2.5, 1).plat(3, 3)
        .go(2).move(3, 3, [-7, 0, 0], 3.8).side(-4.5, 0, 0, 2.5, 2.5).sstar()
        .go(5).plat(3, 3).go(3).plat(9, 9).goal().sign('Prize ahead: Cloud Boots. Jump in mid-air!').done()],
    ],
    // ===== World 2: Sugarbelt Works =====
    [
      ['Sweet Belts', b => b
        .plat(9, 9).sign('Double jump: press Space again in the air.')
        .go(5.5).plat(4, 4).go(6).plat(4, 4).cp()
        .go(2).belt(4, 12, [0, -3.5]).sign('This belt is going the wrong way. Rude.', 0)
        .go(2.5).plat(5, 5).side(7, 0, 0, 3, 3).sstar()
        .go(2).belt(3, 10, [3, 0]).go(2).belt(3, 10, [-3, 0]).star(0, 1.2, 3)
        .go(2.5).plat(6, 6).cp()
        .go(2, 3).plat(3, 3).go(2, 3).plat(3, 3).side(-6, 2, 0, 2.5, 2.5).sstar()
        .go(3).belt(4, 14, [0, 5]).go(3).plat(9, 9).goal().done()],
      ['Crumble Cookies', b => b
        .plat(9, 9).sign('Cookie tiles crumble. Do not stop for a snack.')
        .go(2).fade(3, 3).go(2).fade(3, 3).go(2).fade(3, 3).go(2).plat(5, 5).cp()
        .go(2).fade(3, 3).go(2, 1).fade(3, 3).go(2, 1).fade(3, 3).go(2, 1).plat(4, 4)
        .side(0, 4, 6.5, 2.5, 2.5).sstar()
        .go(2.5).move(4, 4, [0, 0, 8], 4).go(2).plat(5, 5).cp()
        .go(2).fade(2.5, 2.5).go(2, 0, 3).fade(2.5, 2.5).go(2, 0, -3).fade(2.5, 2.5).go(2, 0, 3).fade(2.5, 2.5).star(0, 1.2, 0)
        .go(2.5, 0, -3).plat(5, 5).cp()
        .go(6.5).fade(3, 3).go(6.5).fade(3, 3).side(-6, 0, 0, 2.5, 2.5).sstar()
        .go(3).plat(9, 9).goal().done()],
      ['Sideways Shuffle', b => b
        .plat(9, 9).sign('Belts, lifts and cookies. Bring snacks.')
        .go(2).belt(8, 6, [4, 0]).go(2).belt(8, 6, [-4, 0]).go(2).plat(5, 5).cp()
        .go(2).move(3, 3, [6, 0, 0], 3).go(2).move(3, 3, [-6, 0, 0], 3, 0.5).go(2).plat(5, 5)
        .side(0, 3.5, 7, 3, 3).sstar()
        .go(2).fade(3, 3).go(2).fade(3, 3).go(2.5, 1).plat(6, 6).cp()
        .go(2).belt(3, 16, [0, -4]).star(0, 2.4, 0)
        .go(3, 2).plat(4, 4).go(3).move(3, 3, [0, 6, 0], 3.6).free()
        .go(2).plat(5, 5).cp().side(6.5, 0, 0, 2.5, 2.5).sstar()
        .go(3).fade(3, 3).go(3, -1).plat(9, 9).goal().done()],
      ['The Big Mixer', b => b
        .plat(9, 9).sign('Spinning bars push you. Jump over them!')
        .go(2).plat(9, 9).spin(4.3, 1.6)
        .go(2.5).belt(4, 8, [0, -3]).go(2).plat(6, 6).cp()
        .go(3).plat(11, 11).spin(5.3, 1.3, { arms: 2 }).star(4, 1.2, 4)
        .go(2).fade(3, 3).go(2).fade(3, 3).go(2).plat(5, 5).cp()
        .go(2).pad(3, 3).go(2, 4.5).plat(6, 6).spin(2.8, -2.2).side(-7, 0, 0, 2.5, 2.5).sstar()
        .go(2).belt(5, 10, [3, 2]).go(2).plat(5, 5).cp()
        .go(5.5).plat(3, 3).go(5.5, 1).plat(3, 3).side(0, 3.5, 6, 2.5, 2.5).sstar()
        .go(3).plat(9, 9).goal().done()],
    ],
    // ===== World 3: Frostbite Peaks =====
    [
      ['Slip and Slide', b => b
        .plat(9, 9).sign('Ice! Turning is more of a suggestion here.')
        .go(2).ice(5, 12).go(3).ice(3, 3).go(3).ice(3, 3).go(2).plat(6, 6).cp()
        .go(2).ice(1.8, 10).star(0, 1.4, 4)
        .go(3, 1).ice(4, 4).go(3, 1).ice(4, 4).side(6.5, 0.5, 0, 2.5, 2.5, 'ice').sstar()
        .go(2.5).plat(5, 5).cp()
        .go(2).ice(8, 8).spin(3.6, 1.2)
        .go(5, 1).ice(3, 3).go(5).ice(3, 3).side(-6.5, 1, 0, 2.5, 2.5, 'ice').sstar()
        .go(3).plat(9, 9).goal().done()],
      ['Gusty Gap', b => b
        .plat(9, 9).sign('Wind pushes you sideways. Lean into it!')
        .go(2).plat(2, 14).wind(10, 4, 14, [5, 0, 0])
        .go(2.5).plat(6, 6).cp()
        .go(2).plat(2, 14).wind(10, 4, 14, [-5.5, 0, 0]).star(-2.5, 1.2, 0)
        .go(2.5).plat(6, 6).cp()
        .go(4).ice(3, 3).wind(10, 6, 14, [0, 0, -3], { dz: 3 }).go(4).ice(3, 3).go(4).plat(4, 4)
        .side(6.5, 1, 0, 2.5, 2.5).sstar()
        .go(2).plat(1.6, 16).wind(12, 4, 16, [4, 0, 0]).spin(1.6, 1.4, { dz: -4 }).spin(1.6, -1.4, { dz: 4 })
        .go(2.5).plat(6, 6).cp().side(0, 4, 7, 2.5, 2.5).sstar()
        .go(3).plat(9, 9).goal().done()],
      ['Updraft Alley', b => b
        .plat(9, 9).sign('Blue gusts blow up. Stand in them and float.')
        .go(2).plat(5, 5).wind(4, 9, 4, [0, 60, 0])
        .free().go(1.5, 7).plat(6, 6).cp()
        .go(3).fade(3, 3).go(3).plat(5, 5).wind(4, 8, 4, [0, 58, 0]).side(6, 2, 0, 2.5, 2.5).sstar()
        .free().go(1.5, 6).ice(6, 6).cp()
        .go(5.5).plat(3, 3).go(5.5).plat(3, 3).star(0, 3.5, 0)
        .go(3, -2).plat(5, 5).wind(4, 12, 4, [0, 62, 0])
        .free().go(1.5, 9).plat(6, 6).cp().side(7, 3.5, 0, 2.5, 2.5).sstar()
        .go(3).ice(3, 3).go(3).plat(9, 9).goal().done()],
      ['Blizzard Summit', b => b
        .plat(9, 9).sign('The summit! Snacks not provided.')
        .go(3).ice(3, 3).wind(14, 5, 18, [3.5, 0, 0], { dz: 6 }).go(3).ice(3, 3).go(3).ice(3, 3).go(3).plat(5, 5).cp()
        .go(2).move(3, 3, [0, 0, 8], 3.4).go(2).ice(8, 8).spin(3.6, 1.8)
        .go(2).plat(4, 4).wind(4, 9, 4, [0, 60, 0]).side(-6, 1, 0, 2.5, 2.5).sstar()
        .free().go(1.5, 7).ice(5, 5).cp()
        .go(2).fade(3, 3).go(2, 1).fade(3, 3).go(2, 1).fade(3, 3).go(2.5).plat(4, 4).star(0, 3.6, 0)
        .go(3).plat(1.6, 12).wind(10, 4, 12, [-5, 0, 0])
        .go(3).ice(6, 6).cp().side(0, 3.5, 7, 2.5, 2.5, 'ice').sstar()
        .go(4, 1).ice(3, 3).go(4, 1).plat(9, 9).goal().done()],
    ],
    // ===== World 4: Magma Keep =====
    [
      ['Hot Steps', b => b
        .plat(9, 9).sign('The floor is lava. No, really. Literally.')
        .go(3).plat(4, 4).go(4).plat(4, 4).go(3).plat(8, 8).lava(8.02, 2.5, 0).cp()
        .go(3).plat(6, 10).lava(3, 10.02, 0, -1.5).star(-1.5, 2.8, 0)
        .go(3).plat(6, 6).cp()
        .go(5).plat(3, 3).go(5, 1).plat(3, 3).side(6, 0, 0, 2.5, 2.5, 'stone').sstar()
        .go(3).plat(8, 12).lava(8.02, 2, -3).lava(8.02, 2, 2)
        .go(2.5).plat(6, 6).cp().side(0, 3.5, 7, 2.5, 2.5, 'stone').sstar()
        .go(4).plat(3, 3).go(4).plat(9, 9).goal().done()],
      ['Spin Cycle', b => b
        .plat(9, 9).sign('Spinners knock you into lava. Time your jumps!')
        .go(2).plat(9, 9).spin(4.3, 1.8)
        .go(2).plat(4, 4).cp()
        .go(2).plat(11, 11).spin(5.3, -1.5, { arms: 2 }).star(4, 1.2, -4)
        .go(2).plat(5, 5).cp()
        .go(2).plat(2, 12).spin(1.8, 2.2, { dz: -3 }).spin(1.8, -2.2, { dz: 3 })
        .go(2).plat(7, 7).spin(3.3, 2.6, { hy: 2 }).side(6.5, 0, 0, 2.5, 2.5, 'stone').sstar()
        .go(2).plat(5, 5).cp()
        .go(4, 2).plat(3, 3).go(4, 1).plat(9, 9).spin(4.3, 2.2, { arms: 2 }).side(0, 4, 8, 2.5, 2.5, 'stone').sstar()
        .go(3).plat(9, 9).goal().done()],
      ['Molten Movers', b => b
        .plat(9, 9).sign('Lifts over lava. Keep your feet on the ride.')
        .go(2).move(4, 4, [0, 0, 10], 4).go(2).plat(5, 5).cp()
        .go(2).move(3, 3, [7, 0, 0], 3.4).go(2).fade(3, 3).go(2).fade(3, 3).go(2).plat(5, 5).cp()
        .side(-7, 1, 0, 2.5, 2.5, 'stone').sstar()
        .go(2).move(3.5, 3.5, [0, 5, 6], 4).go(2).plat(6, 6).spin(2.8, 2)
        .go(2).fade(2.5, 2.5).go(2, 0, 3).fade(2.5, 2.5).go(2, 0, -3).fade(2.5, 2.5).star(0, 1.2, 0)
        .go(2.5, 0, 0).plat(5, 5).cp()
        .go(2).move(3, 3, [-6, 0, 8], 3.6).go(2).plat(4, 4).side(0, 3.5, 6.5, 2.5, 2.5, 'stone').sstar()
        .go(5.5).plat(3, 3).go(3).plat(9, 9).goal().done()],
      ['Keep Core', b => b
        .plat(9, 9).sign('The heart of the keep. It is warm in here.')
        .go(2).belt(4, 12, [0, -4]).lava(1.2, 12.02, 0, 2.6).go(2).plat(5, 5).cp()
        .go(2).pad(3, 3).go(2, 4.5).plat(8, 8).spin(3.8, 2.1)
        .go(2).blink(3, 3, 2.8, 0).go(2).blink(3, 3, 2.8, 0.5).go(2).plat(5, 5).cp()
        .side(7, 0, 0, 2.5, 2.5, 'stone').sstar()
        .go(2).plat(8, 14).lava(8.02, 2, -4).lava(8.02, 2, 0).lava(8.02, 2, 4).spin(3.8, 1.4, { dz: 0, hy: 2 })
        .go(2).plat(5, 5).cp().star(0, 3.6, 0)
        .go(2).move(3, 3, [0, 0, 8], 3).go(2).fade(3, 3).go(2, 1).fade(3, 3).go(2, 1).plat(5, 5)
        .side(-6.5, 1, 0, 2.5, 2.5, 'stone').sstar()
        .go(3).plat(9, 9).goal().done()],
    ],
    // ===== World 5: Stormspire =====
    [
      ['Blink Bridge', b => b
        .plat(9, 9).sign('Lightning tiles blink. Count to three. Then panic.')
        .go(2).blink(3, 3, 2.4, 0).go(2).blink(3, 3, 2.4, 0.25).go(2).blink(3, 3, 2.4, 0.5).go(2).blink(3, 3, 2.4, 0.75)
        .go(2).plat(5, 5).cp()
        .go(2).plat(1.6, 14).wind(10, 4, 14, [-5, 0, 0]).star(2.6, 1.2, 0)
        .go(2).plat(5, 5).cp()
        .go(2, 1).blink(2.5, 2.5, 2, 0).go(2, 1).blink(2.5, 2.5, 2, 0.33).go(2, 1).blink(2.5, 2.5, 2, 0.66)
        .go(2.5).plat(5, 5).side(6.5, 0, 0, 2.5, 2.5).sstar()
        .go(6).blink(3, 3, 3, 0).go(6).plat(5, 5).cp().side(0, 4, 7, 2.5, 2.5).sstar()
        .go(3).plat(9, 9).goal().done()],
      ['Storm Belts', b => b
        .plat(9, 9).sign('Belts AND wind. Somebody call the weather.')
        .go(2).belt(4, 12, [0, -4.5]).wind(10, 4, 12, [3, 0, 0]).go(2).plat(5, 5).cp()
        .go(2).belt(8, 5, [5, 0]).go(2).belt(8, 5, [-5, 0]).go(2).fade(3, 3).go(2).plat(5, 5).cp()
        .side(-7, 1, 0, 2.5, 2.5).sstar()
        .go(2).pad(3, 3).go(2, 4.5).ice(6, 6).spin(2.8, 2.4)
        .go(2).move(3, 3, [0, 0, 9], 3).star(0, 1.4, 0)
        .go(2).plat(5, 5).cp()
        .go(2).belt(3, 12, [0, 3.5]).wind(10, 4, 12, [-4, 0, 0])
        .go(3).plat(4, 4).side(0, 4, 6.5, 2.5, 2.5).sstar()
        .go(6).plat(3, 3).go(3).plat(9, 9).goal().done()],
      ['Tempest Twirl', b => b
        .plat(9, 9).sign('Spinners in a storm. You are basically a hero.')
        .go(2).plat(10, 10).spin(4.8, 2.4, { arms: 2 })
        .go(2).plat(4, 4).cp()
        .go(2).plat(2, 14).spin(1.8, 2.6, { dz: -4 }).spin(1.8, -2.6, { dz: 0 }).spin(1.8, 2.6, { dz: 4 })
        .go(2).plat(5, 5).cp().side(7, 0, 0, 2.5, 2.5).sstar()
        .go(2).blink(3, 3, 2.2, 0).go(2).blink(3, 3, 2.2, 0.5).go(2).plat(9, 9).spin(4.3, -2.8).spin(4.3, 1.4, { hy: 2 })
        .star(-3.5, 1.2, 3)
        .go(2).plat(5, 5).cp()
        .go(2).move(3, 3, [7, 0, 0], 3.2).go(2).move(3, 3, [-7, 0, 0], 3.2, 0.5).go(2).plat(5, 5)
        .side(0, 4, 7, 2.5, 2.5).sstar()
        .go(3).plat(9, 9).goal().done()],
      ['The Spire', b => b
        .plat(9, 9).sign('The last climb. Everyone below is cheering. Probably.')
        .go(2).pad(3, 3).go(2, 4.5).plat(5, 5)
        .go(2).plat(4, 4).wind(3.6, 10, 3.6, [0, 60, 0]).free().go(1.5, 8).plat(5, 5).cp()
        .go(2).blink(3, 3, 2.4, 0).go(2).blink(3, 3, 2.4, 0.5).go(2).ice(6, 6).spin(2.8, 2.6)
        .go(2).belt(3, 10, [0, -4]).go(2).plat(5, 5).cp().side(-7, 1, 0, 2.5, 2.5).sstar()
        .go(2).move(3, 3, [0, 6, 0], 3.4).free().go(2).plat(5, 5)
        .go(2).fade(2.5, 2.5).go(2, 1).fade(2.5, 2.5).go(2, 1).fade(2.5, 2.5).go(2, 1).plat(5, 5).cp()
        .star(0, 3.6, 0)
        .go(2).plat(1.6, 14).wind(10, 4, 14, [5, 0, 0]).spin(1.6, 2.4, { dz: 0 })
        .go(2).plat(5, 5).cp().side(0, 4, 7, 2.5, 2.5).sstar()
        .go(2).pad(3, 3).go(2, 5).plat(10, 10).goal().sign('You beat the storm. Take a bow!', 0).done()],
    ],
  ];

  const STAGE_LIST = [];
  STAGES.forEach((list, w) => list.forEach(([name, fn], s) => {
    STAGE_LIST.push({ id: `${w + 1}-${s + 1}`, name, w, s, build: () => {
      const b = Builder(w);
      const st = fn(b);
      st.name = name; st.id = `${w + 1}-${s + 1}`; st.w = w; st.s = s;
      return st;
    } });
  }));

  const SKINS = [
    { id: 'sunny', name: 'Sunny', body: '#ffcc33', trim: '#ff7a1a', stars: 0 },
    { id: 'mint', name: 'Mint', body: '#5de0b0', trim: '#1f8f7a', stars: 6 },
    { id: 'berry', name: 'Berry', body: '#ff6fa8', trim: '#a8326a', stars: 15 },
    { id: 'sky', name: 'Skyline', body: '#64b5ff', trim: '#2a5fb8', stars: 25 },
    { id: 'grape', name: 'Grape', body: '#a77bff', trim: '#5a36b0', stars: 40 },
    { id: 'gold', name: 'Gilded', body: '#ffe680', trim: '#c08a10', stars: 55, shiny: true },
  ];

  const SKY = { PHYS, canReach, WORLDS, STAGE_LIST, SKINS };
  if (typeof module !== 'undefined') module.exports = SKY;
  else window.SKY = SKY;
})();
