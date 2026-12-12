/* Inkwell Atlas: a roguelike deckbuilder. Pick a hero, climb five acts of a hand-inked atlas,
   fight with a deck of cards, collect curios and beat each act's boss. After Act V a run can
   carry on into Endless, with an omen to pick before every act.
   Rules live in core.js (no DOM), art in art.js; this file is the screens, input and effects.
   Every screen is plain HTML redrawn into #ink; effects (numbers, flashes, particles) are
   layered on top from the core's fx events. */
(() => {
  const D = InkData, Core = InkCore, A = InkArt;
  const { HEROES, HERO_LIST, RELICS, ENEMIES, LAST_ACT, OMENS, EVENTS, STATUS } = D;
  const $ = id => document.getElementById(id);
  const esc = A.esc;
  const ink = $('ink');
  const ui = Arcade.overlay($('overlay'));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ---------- Saves ----------
  const META_KEY = 'inkwell:meta', RUN_KEY = 'inkwell:run';
  const meta = Object.assign({ runs: [], unlocks: {}, elites: 0, wins: {}, best: 0, seen: false, lastHero: 'inkblade', daily: {}, endless: 0 }, Arcade.load(META_KEY, {}));
  const saveMeta = () => Arcade.save(META_KEY, meta);
  let run = null;
  const saveRun = () => { if (run && !run.cb && !run.over) Arcade.save(RUN_KEY, run); };
  const clearRun = () => Arcade.save(RUN_KEY, null);
  const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // ---------- Sound ----------
  const tone = o => Arcade.tone(o);
  const sfx = {
    click: () => tone({ freq: 520, dur: 0.04, type: 'triangle', vol: 0.03 }),
    card: () => { tone({ freq: 340, to: 620, dur: 0.08, type: 'triangle', vol: 0.04 }); },
    draw: () => tone({ freq: 880, to: 990, dur: 0.03, type: 'sine', vol: 0.015 }),
    hit: big => { tone({ freq: big ? 140 : 220, to: 60, dur: big ? 0.2 : 0.12, type: 'sawtooth', vol: big ? 0.07 : 0.05 }); tone({ freq: 900, to: 300, dur: 0.05, type: 'square', vol: 0.02 }); },
    block: () => tone({ freq: 300, to: 420, dur: 0.1, type: 'square', vol: 0.03 }),
    blocked: () => tone({ freq: 700, to: 500, dur: 0.06, type: 'triangle', vol: 0.04 }),
    buff: () => tone({ freq: 440, to: 880, dur: 0.15, type: 'triangle', vol: 0.04 }),
    debuff: () => tone({ freq: 400, to: 200, dur: 0.15, type: 'triangle', vol: 0.04 }),
    heal: () => { tone({ freq: 523, dur: 0.08, type: 'sine', vol: 0.04 }); tone({ freq: 784, dur: 0.12, type: 'sine', vol: 0.04, delay: 0.07 }); },
    die: () => { tone({ freq: 300, to: 40, dur: 0.4, type: 'sawtooth', vol: 0.05 }); },
    gold: () => { tone({ freq: 1200, dur: 0.05, type: 'square', vol: 0.025 }); tone({ freq: 1600, dur: 0.08, type: 'square', vol: 0.025, delay: 0.05 }); },
    win: () => [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.14, type: 'triangle', vol: 0.05, delay: i * 0.09 })),
    lose: () => [392, 330, 262, 196].forEach((f, i) => tone({ freq: f, dur: 0.22, type: 'triangle', vol: 0.05, delay: i * 0.15 })),
    turn: () => tone({ freq: 660, to: 880, dur: 0.1, type: 'triangle', vol: 0.03 }),
    page: () => tone({ freq: 2000, to: 600, dur: 0.09, type: 'sawtooth', vol: 0.012 }),
  };

  // ---------- Particles ----------
  const fxc = $('fxc'), fctx = fxc.getContext('2d');
  const parts = [];
  function sizeFx() {
    const r = ink.getBoundingClientRect(), s = fxc.parentElement.getBoundingClientRect();
    const dpr = Math.min(1.5, devicePixelRatio || 1);
    fxc.style.left = (r.left - s.left) + 'px'; fxc.style.top = (r.top - s.top) + 'px';
    fxc.style.width = r.width + 'px'; fxc.style.height = r.height + 'px';
    fxc.width = Math.round(r.width * dpr); fxc.height = Math.round(r.height * dpr);
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  new ResizeObserver(sizeFx).observe(ink);
  function burst(x, y, color, n = 16, speed = 220, kind = 'dot') {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.8);
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.3, life: 0.5 + Math.random() * 0.5, t: 0, color, r: 2 + Math.random() * 3.5, kind });
    }
  }
  // Ink splats drawn as wobbly blobs, the game's signature hit effect.
  function splat(x, y, color, n = 7) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 90 + Math.random() * 200;
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.45 + Math.random() * 0.3, t: 0, color, r: 4 + Math.random() * 7, kind: 'ink' });
    }
  }
  let lastT = performance.now();
  function tick(now) {
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    const w = fxc.width, h = fxc.height;
    if (parts.length || fxc.dataset.dirty) {
      fctx.clearRect(0, 0, w, h);
      fxc.dataset.dirty = parts.length ? '1' : '';
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.t += dt;
        if (p.t >= p.life) { parts.splice(i, 1); continue; }
        p.vy += (p.kind === 'ink' ? 500 : 420) * dt;
        p.vx *= 1 - 2 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        const k = 1 - p.t / p.life;
        fctx.globalAlpha = Math.min(1, k * 1.6);
        fctx.fillStyle = p.color;
        fctx.beginPath();
        if (p.kind === 'ink') fctx.ellipse(p.x, p.y, p.r * (0.6 + k * 0.6), p.r * (0.45 + k * 0.4), Math.atan2(p.vy, p.vx), 0, Math.PI * 2);
        else if (p.kind === 'star') { const r = p.r * 1.6 * k + 1; for (let j = 0; j < 4; j++) { const a = j * Math.PI / 2 + p.t * 4; fctx.lineTo(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r); fctx.lineTo(p.x + Math.cos(a + Math.PI / 4) * r * 0.35, p.y + Math.sin(a + Math.PI / 4) * r * 0.35); } }
        else fctx.arc(p.x, p.y, p.r * k + 0.5, 0, Math.PI * 2);
        fctx.fill();
      }
      fctx.globalAlpha = 1;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // Position of an element's centre inside #ink.
  function centre(el) {
    const r = el.getBoundingClientRect(), b = ink.getBoundingClientRect();
    return { x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height / 2, w: r.width, h: r.height };
  }
  function floater(el, text, cls) {
    if (!el) return;
    const c = centre(el);
    const f = document.createElement('div');
    f.className = 'floater ' + (cls || '');
    f.textContent = text;
    f.style.left = (c.x + (Math.random() - 0.5) * 30) + 'px';
    f.style.top = (c.y - c.h * 0.15) + 'px';
    ink.appendChild(f);
    setTimeout(() => f.remove(), 1100);
  }
  function shake(power = 1) {
    ink.style.setProperty('--shake', power);
    ink.classList.remove('shake');
    void ink.offsetWidth;
    ink.classList.add('shake');
  }
  function flashEl(el, cls, ms = 380) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), ms);
  }

  // ---------- Tooltips ----------
  const tip = document.createElement('div');
  tip.className = 'ink-tip';
  tip.hidden = true;
  document.body.appendChild(tip);
  let tipFor = null;
  function showTip(el, html) {
    tip.innerHTML = html;
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = r.left + r.width / 2 - tw / 2, y = r.top - th - 10;
    if (y < 8) y = r.bottom + 10;
    x = Math.max(8, Math.min(innerWidth - tw - 8, x));
    tip.style.left = x + 'px'; tip.style.top = y + scrollY + 'px';
  }
  const hideTip = () => { tip.hidden = true; tipFor = null; };
  document.addEventListener('pointerover', e => {
    const el = e.target.closest?.('[data-tip-relic],[data-tip-status],[data-tip-card],[data-tip-intent],[data-tip]');
    if (!el || el === tipFor) { if (!el) hideTip(); return; }
    tipFor = el;
    if (el.dataset.tipRelic) showTip(el, A.relicTip(el.dataset.tipRelic));
    else if (el.dataset.tipStatus) showTip(el, A.statusTip(el.dataset.tipStatus, el.dataset.n));
    else if (el.dataset.tipCard) { const c = cardFromKey(el.dataset.tipCard); if (c) showTip(el, A.cardTip(c)); }
    else if (el.dataset.tipIntent) showTip(el, intentTip(el.dataset.tipIntent));
    else if (el.dataset.tip) showTip(el, `<p>${esc(el.dataset.tip)}</p>`);
  });
  document.addEventListener('pointerdown', hideTip);
  const cardFromKey = key => {
    const [id, up] = key.split('|');
    return D.CARDS[id] ? { id, up: +up || 0 } : null;
  };

  // ---------- HUD ----------
  function hud() {
    $('s-hp').textContent = run ? `${run.cb ? run.cb.p.hp : run.hp}/${run.cb ? run.cb.p.max : run.maxHp}` : '-';
    $('s-gold').textContent = run ? run.gold : '-';
    $('s-floor').textContent = run ? `${actNo()}-${Math.max(0, run.row + 1)}` : '-';
    $('s-best').textContent = meta.best.toLocaleString();
  }
  // "3" in the atlas, "∞2" in the second endless act.
  const actNo = (r = run) => (Core.depth(r) ? `∞${Core.depth(r)}` : r.act);
  // The run bar across the top of the map and other run screens.
  function runBar() {
    const h = HEROES[run.hero];
    const hp = run.cb ? run.cb.p : { hp: run.hp, max: run.maxHp };
    return `<div class="runbar" style="--hc:${h.color}">
      <div class="rb-hero">${A.hero(run.hero, 40)}<b>${esc(h.short)}</b></div>
      <span class="rb-stat hp" data-tip="Health">❤️ <b>${hp.hp}</b>/${hp.max}</span>
      <span class="rb-stat gold" data-tip="Gold">💰 <b>${run.gold}</b></span>
      <span class="rb-stat" data-tip="Act and floor">🗺️ ${Core.depth(run) ? '' : `Act ${run.act} · `}${esc(Core.actInfo(run).name)}</span>
      ${run.omens.length ? `<div class="rb-omens">${omenChips()}</div>` : ''}
      ${run.daily ? '<span class="rb-stat daily">📅 Daily</span>' : ''}
      <div class="rb-relics">${run.relics.map(id => A.relic(id)).join('')}</div>
      <button class="rb-deck" type="button" data-act="deck" data-tip="Your deck (D)">🂠 <b>${run.deck.length}</b></button>
    </div>`;
  }

  function omenChips() {
    return [...new Set(run.omens)].map(id => {
      const n = run.omens.filter(o => o === id).length;
      return `<span class="omen-chip" data-tip="${esc(OMENS[id].name)}: ${esc(OMENS[id].bad)}${n > 1 ? ` (×${n})` : ''}">${A.icon(OMENS[id].icon)}${n > 1 ? `<i>${n}</i>` : ''}</span>`;
    }).join('');
  }

  // ---------- Views ----------
  let view = 'title';
  function show(html, cls = '') {
    hideTip();
    ink.className = 'ink ' + cls;
    ink.innerHTML = html;
    hud();
  }

  // Title: hero select, normal or daily run, continue, history.
  let pickHero = HEROES[meta.lastHero] ? meta.lastHero : 'inkblade';
  function titleView() {
    view = 'title';
    run = null;
    const saved = Arcade.load(RUN_KEY, null);
    const today = todayKey();
    const dailyDone = meta.daily[today];
    const h = HEROES[pickHero];
    const recent = meta.runs.slice(-5).reverse();
    show(`<div class="title-wrap">
      <div class="title-card">
        <h2 class="logo">Inkwell <span>Atlas</span></h2>
        <p class="tagline">Ink your way across a living map. Five acts, one deck, no do-overs.</p>
        <div class="heroes">${HERO_LIST.map(id => {
          const x = HEROES[id];
          const wins = meta.wins[id] || 0;
          return `<button type="button" class="hero-pick ${id === pickHero ? 'on' : ''}" data-act="hero" data-id="${id}" style="--hc:${x.color};--hd:${x.deep}">
            ${A.hero(id, 96)}<b>${esc(x.short)}</b><small>❤️ ${x.hp}${wins ? ` · 🏆 ${wins}` : ''}</small></button>`;
        }).join('')}</div>
        <div class="hero-info" style="--hc:${h.color}">
          <p>${esc(h.blurb)}</p>
          <p class="starter">Starts with ${A.relic(h.relic)} <b>${esc(RELICS[h.relic].name)}</b>: ${esc(RELICS[h.relic].desc)}</p>
        </div>
        <div class="title-btns">
          ${saved && !saved.over ? `<button class="btn" type="button" data-act="continue">Continue · ${esc(HEROES[saved.hero].short)} · ${saved.act > LAST_ACT ? `Endless ${saved.act - LAST_ACT}` : `Act ${saved.act}`}${saved.daily ? ' · Daily' : ''}</button>` : ''}
          <button class="btn ${saved && !saved.over ? 'secondary' : ''}" type="button" data-act="new">New run as ${esc(h.short)}</button>
          <button class="btn secondary" type="button" data-act="daily" ${dailyDone ? 'disabled' : ''}>📅 Daily Atlas${dailyDone ? ` · done (${dailyDone.toLocaleString()})` : ' · same map for everyone'}</button>
          <button class="btn secondary" type="button" data-act="howto">How to play</button>
        </div>
        ${recent.length ? `<div class="history"><p class="section">Recent runs</p>${recent.map(r => `<div class="hist ${r.won ? 'won' : ''}">${A.hero(r.hero, 28)}<span>${r.endless ? `♾️ Endless ${r.endless}, floor ${r.floor}` : r.won ? '🏆 Atlas complete' : `Fell in Act ${r.act}, floor ${r.floor}`}${r.daily ? ' · 📅' : ''}</span><b>${r.score.toLocaleString()}</b></div>`).join('')}</div>` : ''}
        ${meta.endless ? `<p class="unlock-note">♾️ Deepest Endless act: <b>${meta.endless}</b></p>` : ''}
        ${unlockNote()}
      </div>
    </div>`, 'v-title');
  }
  function unlockNote() {
    const locks = [['boss1', 'Beat any boss'], ['elites10', 'Defeat 10 elites in total'], ['win1', 'Complete the atlas once']];
    const left = locks.filter(([k]) => !meta.unlocks[k]);
    if (!left.length) return '<p class="unlock-note">Every curio is unlocked.</p>';
    return `<p class="unlock-note">🔒 New curios join the pool when you: ${left.map(([, t]) => t.toLowerCase()).join(' · ')}.</p>`;
  }

  function howTo(back = titleView) {
    ui.show({
      title: 'How to play',
      html: `<div class="howto">
        <p><b>The atlas.</b> Pick a path up the map. ⚔️ fights, 😈 elites (tough, drop curios), ❓ events, 💰 shops, 🏕️ rest sites, 🎁 treasure. A boss 👑 waits at the top of each of the five acts. Finishing an act heals you and raises your max HP.</p>
        <p><b>Fights.</b> You get 3 energy and 5 cards each turn. The number on a card is its energy cost. Click a card, then click an enemy. Press <kbd>E</kbd> to end your turn.</p>
        <p><b>Read their minds.</b> The icon above each enemy shows what it will do next: ⚔️ attack (with damage), 🛡️ block, 💪 power up, 🌀 curse you. Block soaks damage until your next turn.</p>
        <p><b>Build your deck.</b> After each fight, pick a card or skip. A smaller, sharper deck draws your best cards more often. Rest sites upgrade cards, shops remove them.</p>
        <p><b>Curios</b> are lasting bonuses. Hover anything for details.</p>
        <p><b>Endless.</b> Beat Act V and you can keep going. Every endless act is stronger than the last, and you pick an omen before each one: a gift now, a problem for the rest of the run.</p>
        <p><b>Score</b> comes from floors climbed, elites and bosses beaten, and how fast you clear each act.</p>
      </div>`,
      button: 'Got it',
      onAction: () => { ui.hide(); back(); },
    });
  }

  function startRun(daily = false) {
    const seed = daily ? Core.hash('inkwell-daily:' + todayKey()) : (Math.random() * 4294967296) >>> 0;
    const hero = daily ? HERO_LIST[Core.hash('hero:' + todayKey()) % HERO_LIST.length] : pickHero;
    run = Core.newRun({ hero, seed, daily, unlocks: meta.unlocks });
    run.date = daily ? todayKey() : null;
    meta.lastHero = pickHero;
    saveMeta();
    sfx.page();
    if (daily) Arcade.toast?.('Daily Atlas', `Today's hero: ${HEROES[hero].short}`);
    mapView(true);
  }

  // ---------- Map ----------
  const NODE_ICON = { fight: '⚔️', elite: '😈', event: '❓', shop: '💰', rest: '🏕️', treasure: '🎁', boss: '👑' };
  const NODE_NAME = { fight: 'Fight', elite: 'Elite', event: 'Unknown', shop: 'Shop', rest: 'Rest site', treasure: 'Treasure', boss: 'Boss' };
  function mapView(fresh = false) {
    view = 'map';
    saveRun();
    const act = Core.actInfo(run);
    const g = run.map.grid;
    const reach = new Set(Core.reachable(run));
    const W = 700, H = 640, top = 96, bottom = 592;
    const X = c => 70 + c * ((W - 140) / (Core.COLS - 1));
    const Y = r => bottom - r * ((bottom - top - 40) / (Core.ROWS - 1));
    // Small seeded wobble so the atlas looks hand-drawn.
    const wob = (r, c, k) => ((Core.hash(`${run.seed}:${run.act}:${r}:${c}:${k}`) % 1000) / 1000 - 0.5) * 18;
    const px = n => X(n.c) + wob(n.r, n.c, 'x'), py = n => Y(n.r) + wob(n.r, n.c, 'y');
    let paths = '';
    for (const row of g) for (const n of row) {
      if (!n) continue;
      for (const nc of n.next) {
        const m = g[n.r + 1]?.[nc];
        if (!m) continue;
        const walked = n.visited && m.visited;
        paths += `<path d="M${px(n)} ${py(n)} Q${(px(n) + px(m)) / 2 + wob(n.r, nc, 'q')} ${(py(n) + py(m)) / 2} ${px(m)} ${py(m)}" class="trail ${walked ? 'walked' : ''}"/>`;
      }
      if (n.r === Core.ROWS - 1) paths += `<path d="M${px(n)} ${py(n)} Q${(px(n) + W / 2) / 2} ${(py(n) + 50) / 2 + 10} ${W / 2} 58" class="trail ${n.visited && run.row === Core.ROWS ? 'walked' : ''}"/>`;
    }
    let nodes = '';
    for (const row of g) for (const n of row) {
      if (!n) continue;
      const here = run.row === n.r && run.col === n.c;
      const can = reach.has(n);
      nodes += `<g class="node t-${n.type} ${n.visited ? 'visited' : ''} ${can ? 'can' : ''} ${here ? 'here' : ''}" ${can ? `data-act="go" data-r="${n.r}" data-c="${n.c}" tabindex="0"` : ''} transform="translate(${px(n)} ${py(n)})" data-tip="${NODE_NAME[n.type]}">
        <circle r="21" class="ring"/><circle r="17" class="disc"/><text y="7" text-anchor="middle">${NODE_ICON[n.type]}</text>${n.visited && !here ? '<path class="cross" d="M-13 -13 L13 13 M13 -13 L-13 13"/>' : ''}</g>`;
    }
    const boss = run.map.boss, bossCan = reach.has(boss);
    const bossKey = run.bosses[run.act - 1][0];
    const bdef = ENEMIES[bossKey];
    nodes += `<g class="node boss ${bossCan ? 'can' : ''}" ${bossCan ? 'data-act="go" data-boss="1" tabindex="0"' : ''} transform="translate(${W / 2} 52)" data-tip="Boss: ${esc(bdef.name)}">
      <circle r="44" class="ring"/><foreignObject x="-40" y="-44" width="80" height="80"><div xmlns="http://www.w3.org/1999/xhtml" class="boss-art">${A.creature(bdef.shape, bdef.color, 80)}</div></foreignObject></g>`;
    show(`${runBar()}
      <div class="map-wrap" style="--paper:${act.paper};--inkc:${act.ink};--acc:${act.accent};--sky1:${act.sky[0]};--sky2:${act.sky[1]}">
        <div class="map-head"><h2>${esc(act.name)}</h2><span>${esc(act.sub)} · ${run.row < 0 ? 'Choose where to start' : run.row === Core.ROWS - 1 ? 'The boss awaits' : 'Choose your next stop'}</span></div>
        <svg class="atlas ${fresh ? 'fresh' : ''}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
          <defs><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><path d="M0 0 V8" stroke="rgba(60,40,20,.08)" stroke-width="3"/></pattern></defs>
          <rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="18" class="paper"/>
          <rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="18" fill="url(#hatch)"/>
          <g class="compass" transform="translate(${W - 60} ${H - 60})"><circle r="30"/><path d="M0 -26 L6 0 L0 26 L-6 0Z"/><text y="-34" text-anchor="middle">N</text></g>
          ${paths}${nodes}
        </svg>
        <div class="legend">${Object.entries(NODE_ICON).map(([k, v]) => `<span>${v} ${NODE_NAME[k]}</span>`).join('')}</div>
      </div>`, 'v-map');
    if (fresh) sfx.page();
  }

  async function goNode(node) {
    sfx.click();
    const what = Core.enter(run, node);
    hud();
    if (what.enemies) return startFight(what.enemies, what.boss ? 'boss' : what.elite ? 'elite' : 'fight');
    if (what.type === 'event') return eventView(what.event);
    if (what.type === 'shop') return shopView(what.shop);
    if (what.type === 'rest') return restView();
    if (what.type === 'treasure') return treasureView(what);
  }
  function nodeDone() {
    const r = Core.completeNode(run);
    if (r === 'win') return atlasDone();
    if (r === 'endless') { Core.nextEndless(run); return omenView(); }
    if (r === 'act') {
      saveRun();
      const A = Core.actInfo(run);
      ui.show({
        title: `Act ${run.act}: ${A.name}`,
        html: `<p>${esc(A.sub)} of V. You catch your breath, heal to full and gain ${Core.ACT_HP} max HP.</p>`,
        button: 'Onward',
        onAction: () => { ui.hide(); mapView(true); },
      });
      return;
    }
    mapView();
  }

  // ---------- The atlas is finished: stop here, or go on into Endless ----------
  function creditWin() {
    if (run.credited) return;
    run.credited = true;
    meta.wins[run.hero] = (meta.wins[run.hero] || 0) + 1;
    meta.unlocks.win1 = true;
    meta.best = Math.max(meta.best, Core.score(run));
    Arcade.flag('inkwell-win');
    if (run.hero === 'lampwright') Arcade.flag('inkwell-lamp');
    if (['inkblade', 'tidecaller', 'clocksmith'].every(h => meta.wins[h])) Arcade.flag('inkwell-all3');
    saveMeta();
  }
  function atlasDone() {
    view = 'done';
    creditWin();
    saveRun();
    sfx.win();
    show(`${runBar()}
      <div class="sheet ending won">
        <div class="end-art">${A.hero(run.hero, 130)}</div>
        <h2>The atlas is yours!</h2>
        <p class="ev-text">Every page is inked. But behind the last one there is another, and it has your name on it.</p>
        <div class="rest-opts">
          <button class="rest-opt" type="button" data-act="done-stop"><span>📕</span><b>Close the atlas</b><small>Finish with ${Core.score(run).toLocaleString()} points</small></button>
          <button class="rest-opt" type="button" data-act="done-on"><span>♾️</span><b>Turn the page</b><small>Endless: keep this deck and keep scoring until you fall</small></button>
        </div>
      </div>`, 'v-done');
    actions.done = {
      'done-stop': () => { actions.done = null; endRun(true); },
      'done-on': () => { actions.done = null; Core.nextEndless(run); omenView(); },
    };
  }
  function omenView() {
    view = 'omen';
    const n = Core.depth(run), A0 = Core.actInfo(run);
    meta.endless = Math.max(meta.endless || 0, n);
    saveMeta();
    Arcade.flag('inkwell-endless');
    if (n >= 5) Arcade.flag('inkwell-endless5');
    // Kept on the run, so reloading the page can't deal three different ones.
    run.omenPick ||= Core.omenChoices(run);
    saveRun();
    sfx.page();
    show(`${runBar()}
      <div class="sheet omen" style="--acc:${A0.accent}">
        <p class="section">Endless ${n}</p>
        <h2>${esc(A0.name)}</h2>
        <p>Choose an omen. The gift is yours now. The trouble stays for the rest of the run.</p>
        <div class="omens">${run.omenPick.map(id => {
          const o = OMENS[id];
          return `<button type="button" class="omen-card" data-act="omen" data-id="${id}"><span>${A.icon(o.icon)}</span><b>${esc(o.name)}</b><small class="bad">${esc(o.bad)}</small><small class="good">${esc(o.good)}</small></button>`;
        }).join('')}</div>
      </div>`, 'v-omen');
    actions.omen = {
      omen: el => {
        actions.omen = null;
        delete run.omenPick;
        Core.takeOmen(run, el.dataset.id);
        sfx.buff();
        mapView(true);
      },
    };
  }

  // ---------- Combat ----------
  let cbKind = 'fight', busy = false, selected = null, prevHand = new Set(), dying = new Set(), fxq = [];
  Core.fx = (t, d) => fxq.push([t, d]);
  const P_KEY = 'p';
  const whoKey = w => (w.isPlayer ? P_KEY : 'e' + w.uid);
  const whoEl = w => w && ink.querySelector(`[data-who="${whoKey(w)}"]`);

  function intentInfo(e) {
    const m = e.intent?.move;
    if (!m) return { icon: '…', txt: '', cls: '' };
    const p = run.cb.p;
    if (m.dmg) {
      const d = Core.attackValue(e, p, m.dmg);
      return { icon: d >= 20 ? '🗡️' : '⚔️', txt: m.hits > 1 ? `${d}×${m.hits}` : `${d}`, cls: 'atk' + (m.block || m.might ? ' plus' : '') };
    }
    if (m.summon) return { icon: '✨', txt: '', cls: 'buff' + (m.block ? ' plus' : '') };
    if (m.apply || m.add || m.addDraw || m.steal) return { icon: m.steal ? '💰' : '🌀', txt: '', cls: 'debuff' };
    if (m.might || m.mightAll || m.enrage || m.rising || m.brambles || m.metal) return { icon: '💪', txt: '', cls: 'buff' + (m.block ? ' plus' : '') };
    if (m.block || m.blockAll || m.shield) return { icon: '🛡️', txt: '', cls: 'def' };
    if (m.heal) return { icon: '💚', txt: '', cls: 'buff' };
    return { icon: '❔', txt: '', cls: '' };
  }
  function intentTip(uid) {
    const e = run?.cb?.enemies.find(x => String(x.uid) === uid);
    if (!e || !e.intent) return '';
    const m = e.intent.move, p = run.cb.p, bits = [];
    if (m.dmg) bits.push(`attack for <b>${Core.attackValue(e, p, m.dmg)}</b>${m.hits > 1 ? ` × ${m.hits}` : ''}`);
    if (m.drain) bits.push('heal by the damage dealt');
    if (m.block) bits.push(`gain <b>${m.block}</b> Block`);
    if (m.blockAll) bits.push(`give every enemy <b>${m.blockAll}</b> Block`);
    if (m.shield) bits.push(`shield an ally for <b>${m.shield}</b>`);
    if (m.might) bits.push(`gain <b>${m.might}</b> Might`);
    if (m.mightAll) bits.push(`give every enemy <b>${m.mightAll}</b> Might`);
    if (m.enrage) bits.push(`grow stronger whenever you play a Skill`);
    if (m.rising) bits.push(`gain more Might every turn`);
    if (m.brambles) bits.push(`grow <b>${m.brambles}</b> Brambles`);
    if (m.metal) bits.push(`gain <b>${m.metal}</b> extra Block at the end of every turn`);
    if (m.apply) bits.push('give you ' + Object.entries(m.apply).map(([s, n]) => `<b>${n}</b> ${STATUS[s]?.name || s}`).join(', '));
    if (m.add || m.addDraw) bits.push('shuffle junk cards into your deck');
    if (m.heal) bits.push(`heal an ally for <b>${m.heal}</b>`);
    if (m.steal) bits.push(`steal up to <b>${m.steal}</b> gold`);
    if (m.summon) bits.push('call for help');
    return `<h4>${esc(m.name)}</h4><p>It will ${bits.join(', then ') || 'do something'}.</p>`;
  }

  function startFight(enemies, kind) {
    view = 'combat';
    cbKind = kind;
    selected = null;
    prevHand = new Set();
    dying = new Set();
    fxq = [];
    Core.startCombat(run, enemies, kind);
    renderCombat(true);
    flushFx();
    if (kind === 'boss') { shake(1.4); sfx.hit(true); }
  }

  function renderCombat(intro = false) {
    const cb = run.cb, p = cb.p, act = Core.actInfo(run);
    const h = HEROES[run.hero];
    const tgt = selected && Core.needsTarget(selected);
    const live = { p, t: Core.alive(cb).length === 1 ? Core.alive(cb)[0] : null };
    const hand = cb.hand;
    const n = hand.length;
    const handHtml = hand.map((c, i) => {
      const mid = (n - 1) / 2, off = i - mid;
      const rot = off * Math.min(5, 26 / Math.max(1, n));
      const lift = Math.abs(off) * Math.abs(off) * 1.4;
      const fresh = !prevHand.has(c.uid);
      const can = Core.playable(run, c) && !busy;
      return `<div class="slot ${fresh ? 'deal' : ''} ${selected === c ? 'sel' : ''}" style="--rot:${rot}deg;--lift:${lift}px;--i:${i};--d:${fresh ? (i * 55) : 0}ms;z-index:${selected === c ? 50 : i + 1}" data-act="card" data-i="${i}">
        ${A.card(c, { live, playable: can, attrs: `data-tip-card="${c.id}|${c.up ? 1 : 0}"` })}<kbd class="hk">${i < 9 ? i + 1 : ''}</kbd></div>`;
    }).join('');
    prevHand = new Set(hand.map(c => c.uid));
    const enemies = cb.enemies.map(e => {
      if (e.dead && !dying.has(e.uid)) return '';
      const it = intentInfo(e);
      const pct = Math.max(0, e.hp / e.max * 100);
      const def = ENEMIES[e.key];
      return `<div class="foe ${e.dead ? 'dying' : ''} ${tgt && !e.dead ? 'targetable' : ''} ${e.boss ? 'is-boss' : ''} ${e.elite ? 'is-elite' : ''} ${e.minion ? 'is-minion' : ''}" data-who="e${e.uid}" ${tgt && !e.dead ? `data-act="target" data-uid="${e.uid}"` : ''} style="--fc:${def.color}">
        ${!e.dead ? `<div class="intent ${it.cls}" data-tip-intent="${e.uid}"><span>${it.icon}</span>${it.txt ? `<b>${it.txt}</b>` : ''}</div>` : ''}
        <div class="foe-art">${A.creature(def.shape, def.color, e.boss ? 190 : e.minion ? 96 : 132)}</div>
        <div class="foe-name">${esc(e.name)}</div>
        <div class="bar ${e.block ? 'blocked' : ''}"><i style="width:${pct}%"></i><span>${e.block ? `<em>🛡️${e.block}</em>` : ''}${Math.max(0, e.hp)}/${e.max}</span></div>
        <div class="sts">${A.statusChips(e)}</div>
      </div>`;
    }).join('');
    const ppct = Math.max(0, p.hp / p.max * 100);
    const energyMax = 3 + run.relics.reduce((s, id) => s + (RELICS[id].energy || 0), 0);
    show(`${runBar()}
      <div class="arena" style="--sky1:${act.sky[0]};--sky2:${act.sky[1]};--acc:${act.accent}">
        <div class="arena-bg"></div>
        <div class="side hero-side" data-who="p" style="--hc:${h.color}">
          <div class="hero-art">${A.hero(run.hero, 150)}</div>
          <div class="bar me ${p.block ? 'blocked' : ''}"><i style="width:${ppct}%"></i><span>${p.block ? `<em>🛡️${p.block}</em>` : ''}${p.hp}/${p.max}</span></div>
          <div class="sts">${A.statusChips(p)}</div>
        </div>
        <div class="side foes ${tgt ? 'aiming' : ''}">${enemies}</div>
      </div>
      <div class="table">
        <button class="pile draw" type="button" data-act="pile" data-pile="draw" data-tip="Draw pile">🂠<b>${cb.draw.length}</b></button>
        <div class="energy ${cb.energy ? '' : 'empty'}" data-tip="Energy"><b>${cb.energy}</b><small>/${energyMax}</small></div>
        <div class="hand" style="--n:${n}">${handHtml}</div>
        <div class="table-right">
          <button class="btn end-turn ${busy ? 'wait' : ''} ${!busy && !hand.some(c => Core.playable(run, c)) ? 'pulse' : ''}" type="button" data-act="end" ${busy || cb.over ? 'disabled' : ''}>${busy ? 'Enemy turn…' : 'End turn'}</button>
          <div class="piles-sm">
            <button class="pile disc" type="button" data-act="pile" data-pile="discard" data-tip="Discard pile">♻️<b>${cb.discard.length}</b></button>
            ${cb.exhaust.length ? `<button class="pile ex" type="button" data-act="pile" data-pile="exhaust" data-tip="Exhausted">🔥<b>${cb.exhaust.length}</b></button>` : ''}
          </div>
        </div>
      </div>
      ${selected ? `<div class="aim-hint">${tgt ? 'Click an enemy to play' : 'Click again to play'} <b>${esc(Core.cardName(selected))}</b> · <kbd>Esc</kbd> cancel</div>` : ''}`, 'v-combat' + (intro ? ' intro' : ''));
  }

  // Turns queued fx into numbers, flashes and particles after a render.
  function flushFx() {
    const q = fxq;
    fxq = [];
    let drew = 0;
    for (const [t, d] of q) {
      if (t === 'hurt') {
        const el = whoEl(d.who);
        if (!el) continue;
        const c = centre(el);
        if (d.dmg > 0) {
          floater(el, `-${d.dmg}`, d.who.isPlayer ? 'dmg me' : (d.dmg >= 20 ? 'dmg big' : 'dmg'));
          flashEl(el, 'hit');
          splat(c.x, c.y - c.h * 0.1, d.who.isPlayer ? '#e0524f' : '#1d1626', Math.min(14, 4 + Math.round(d.dmg / 3)));
          sfx.hit(d.dmg >= 15);
          if (d.who.isPlayer) shake(Math.min(2, 0.4 + d.dmg / 12));
          else if (d.dmg >= 20) shake(0.8);
          if (d.src?.isPlayer && d.attack && d.dmg + d.blocked >= 50) Arcade.flag('inkwell-bighit');
        }
        if (d.blocked > 0) { floater(el, d.dmg > 0 ? `🛡️${d.blocked}` : 'Blocked', 'blk'); sfx.blocked(); burst(c.x, c.y, '#8fd8ff', 8, 160); }
      } else if (t === 'block') {
        const el = whoEl(d.who);
        if (el) { floater(el, `+${d.n}🛡️`, 'blk'); flashEl(el, 'shield'); }
        sfx.block();
      } else if (t === 'heal') {
        const el = whoEl(d.who);
        if (el) { floater(el, `+${d.n}`, 'heal'); const c = centre(el); burst(c.x, c.y, '#7be08a', 12, 150, 'star'); }
        sfx.heal();
      } else if (t === 'status') {
        if (!STATUS[d.key] || !d.n) continue;
        const el = whoEl(d.who);
        const s = STATUS[d.key];
        if (el) floater(el, `${A.icon(s.icon || d.key)} ${d.n > 0 ? '+' : ''}${d.n} ${s.name}`, s.debuff ? 'st bad' : 'st');
        (s.debuff ? sfx.debuff : sfx.buff)();
      } else if (t === 'ward') {
        const el = whoEl(d.who); if (el) floater(el, '✳️ Warded', 'st');
      } else if (t === 'die') {
        const el = whoEl(d.who);
        if (el) { const c = centre(el); splat(c.x, c.y, ENEMIES[d.who.key].color, 18); burst(c.x, c.y, '#fff3c4', 18, 260, 'star'); }
        sfx.die();
      } else if (t === 'draw') {
        if (drew++ < 6) setTimeout(sfx.draw, drew * 50);
      } else if (t === 'gold' || t === 'steal') {
        const el = whoEl(d.who);
        if (el) floater(el, t === 'gold' ? `+${d.n} 💰` : `-${d.n} 💰`, 'gold');
        sfx.gold();
      } else if (t === 'cog') {
        const el = whoEl(d.target);
        if (el) { const c = centre(el); burst(c.x, c.y, '#e3a23b', 10, 200, 'star'); }
      } else if (t === 'flare') {
        const el = whoEl(d.who);
        if (el) { floater(el, '🏮 Flare!', 'heal'); const c = centre(el); burst(c.x, c.y, '#ffd76a', 34, 420, 'star'); }
        sfx.hit(true);
      } else if (t === 'burn') {
        const el = whoEl(run.cb.p);
        if (el) { floater(el, `🔥 ${Core.cardName(d.card)}`, 'st'); const c = centre(el); burst(c.x, c.y + c.h * 0.4, '#ff8a3d', 10, 180); }
      } else if (t === 'energy') {
        const el = ink.querySelector('.energy'); if (el) flashEl(el, 'pop');
      } else if (t === 'phoenix') {
        const el = whoEl(d.who);
        if (el) { floater(el, '🔥 Reborn!', 'heal'); const c = centre(el); burst(c.x, c.y, '#ff8a3d', 40, 300, 'star'); }
        sfx.win();
      } else if (t === 'junk') {
        const el = whoEl(d.from);
        if (el) floater(el, `+ ${D.CARDS[d.id].name}`, 'st bad');
      } else if (t === 'summon') {
        const el = whoEl(d.who); if (el) flashEl(el, 'appear', 600);
      } else if (t === 'relic') {
        const el = ink.querySelector(`.rb-relics [data-tip-relic="${d.id}"]`); if (el) flashEl(el, 'pop', 500);
      } else if (t === 'enemyAct') {
        const el = whoEl(d.who); if (el) flashEl(el, d.move.dmg ? 'lunge' : 'flex', 420);
      }
    }
  }

  function refresh() {
    renderCombat();
    flushFx();
    if (run.cb?.over) combatOver();
  }

  async function playCard(c, target) {
    if (busy || !run.cb || run.cb.over) return;
    if (!Core.playable(run, c)) { shakeCard(c); return; }
    // Fly the card toward its target before the effects land.
    const i = run.cb.hand.indexOf(c);
    const slot = ink.querySelector(`.slot[data-i="${i}"]`);
    if (slot) {
      const to = target ? whoEl(target) : whoEl(run.cb.p);
      const a = centre(slot), b = to ? centre(to) : { x: a.x, y: a.y - 200 };
      slot.style.setProperty('--fx', `${b.x - a.x}px`);
      slot.style.setProperty('--fy', `${b.y - a.y}px`);
      slot.classList.add('fly');
      sfx.card();
      busy = true;
      await sleep(170);
      busy = false;
    }
    selected = null;
    Core.play(run, c, target);
    if (Core.cardDef(c).type === 'pow') { const el = whoEl(run.cb.p); if (el) { const k = centre(el); burst(k.x, k.y, HEROES[run.hero].color, 24, 220, 'star'); } }
    refresh();
  }
  function shakeCard(c) {
    const i = run.cb.hand.indexOf(c);
    const slot = ink.querySelector(`.slot[data-i="${i}"]`);
    if (slot) flashEl(slot, 'nope', 350);
    const d = Core.cardDef(c);
    const msg = d.cost === -2 || !d.play ? 'That card can\'t be played' : 'Not enough energy';
    const el = ink.querySelector('.energy');
    if (el) { floater(el, msg, 'st bad'); flashEl(el, 'nope', 350); }
    tone({ freq: 150, dur: 0.1, type: 'square', vol: 0.03 });
  }
  function clickCard(i) {
    const cb = run.cb;
    const c = cb.hand[i];
    if (!c || busy || cb.over) return;
    if (!Core.playable(run, c)) { shakeCard(c); return; }
    const foes = Core.alive(cb);
    if (Core.needsTarget(c)) {
      if (foes.length === 1) return playCard(c, foes[0]);
      selected = selected === c ? null : c;
      sfx.click();
      renderCombat();
      return;
    }
    if (selected === c) return playCard(c, null);
    // Untargeted cards play on the first click; a second click isn't needed.
    return playCard(c, null);
  }

  async function endTurn() {
    if (busy || !run.cb || run.cb.over) return;
    selected = null;
    busy = true;
    const steps = Core.endTurn(run);
    renderCombat();
    flushFx();
    await sleep(320);
    for (let i = 0; i < steps.length; i++) {
      steps[i]();
      if (i === steps.length - 1) { busy = false; prevHand = new Set(); sfx.turn(); }
      renderCombat();
      flushFx();
      if (run.cb.over) break;
      await sleep(i === steps.length - 1 ? 0 : 430);
    }
    busy = false;
    if (run.cb.over) combatOver();
    else renderCombat();
  }

  let overHandled = false;
  async function combatOver() {
    if (overHandled) return;
    overHandled = true;
    const cb = run.cb;
    busy = true;
    await sleep(cb.won ? 700 : 900);
    busy = false;
    overHandled = false;
    if (!cb.won) return endRun(false);
    sfx.win();
    if (cbKind === 'elite') { meta.elites++; if (meta.elites >= 10) meta.unlocks.elites10 = true; }
    if (cbKind === 'boss') { meta.unlocks.boss1 = true; Arcade.flag('inkwell-boss'); }
    saveMeta();
    const rw = Core.finishCombat(run, cbKind);
    rewardView(rw);
  }

  // ---------- Rewards ----------
  function rewardView(rw) {
    view = 'reward';
    const state = { gold: rw.gold > 0, relic: !!rw.relic, cards: rw.cards.length > 0, boss: !!rw.bossRelics };
    const draw = () => {
      show(`${runBar()}
        <div class="sheet reward">
          <h2>${cbKind === 'boss' ? '👑 Boss defeated!' : cbKind === 'elite' ? '😈 Elite defeated!' : 'Victory!'}</h2>
          <div class="loot">
            ${state.gold ? `<button class="loot-row" type="button" data-act="take-gold">💰 <b>${rw.gold} gold</b></button>` : ''}
            ${state.relic ? `<button class="loot-row" type="button" data-act="take-relic">${A.relic(rw.relic)} <b>${esc(RELICS[rw.relic].name)}</b><small>${esc(RELICS[rw.relic].desc)}</small></button>` : ''}
          </div>
          ${state.cards ? `<p class="section">Add a card to your deck</p><div class="pick-cards">${rw.cards.map((c, i) => `<button type="button" class="pick" data-act="take-card" data-i="${i}" data-tip-card="${c.id}|${c.up}">${A.card(c)}</button>`).join('')}</div>
            <button class="btn secondary skip" type="button" data-act="skip-card">Skip the card</button>` : ''}
          ${state.boss ? `<p class="section">Choose a boss curio</p><div class="boss-relics">${rw.bossRelics.map(id => `<button class="loot-row" type="button" data-act="take-boss" data-id="${id}">${A.relic(id)} <b>${esc(RELICS[id].name)}</b><small>${esc(RELICS[id].desc)}</small></button>`).join('')}</div>` : ''}
          ${!state.cards && !state.boss ? '<button class="btn" type="button" data-act="leave">Continue</button>' : (!state.cards ? '' : '')}
        </div>`, 'v-reward');
    };
    actions.rewards = {
      'take-gold': () => { run.gold += rw.gold; state.gold = false; sfx.gold(); draw(); },
      'take-relic': () => { Core.gainRelic(run, rw.relic); state.relic = false; sfx.buff(); draw(); },
      'take-card': el => { const c = rw.cards[+el.dataset.i]; Core.addCard(run, c.id, c.up); state.cards = false; sfx.page(); draw(); autoLeave(); },
      'skip-card': () => { state.cards = false; draw(); autoLeave(); },
      'take-boss': el => { Core.gainRelic(run, el.dataset.id); state.boss = false; sfx.buff(); draw(); autoLeave(); },
      leave: () => leaveRewards(),
    };
    // Gold is always worth taking; grab it automatically after a beat so the screen is about choices.
    const autoLeave = () => { if (!state.cards && !state.boss) { if (state.gold) actions.rewards['take-gold'](); if (state.relic) actions.rewards['take-relic'](); draw(); } };
    const leaveRewards = () => { if (state.gold) run.gold += rw.gold; if (state.relic) Core.gainRelic(run, rw.relic); actions.rewards = null; nodeDone(); };
    draw();
  }
  const actions = { rewards: null };

  // ---------- Card picker (deck view, remove, upgrade, transform, copy) ----------
  function deckPicker({ title, cards, mode = 'view', onPick, onCancel, note = '' }) {
    const list = cards.slice().sort((a, b) => (Core.cardDef(a).type > Core.cardDef(b).type ? 1 : -1) || Core.cardDef(a).name.localeCompare(Core.cardDef(b).name));
    const preview = c => (mode === 'upgrade' ? { ...c, up: 1 } : c);
    const box = document.createElement('div');
    box.className = 'picker';
    box.innerHTML = `<div class="picker-in">
      <div class="picker-head"><h3>${esc(title)}</h3>${note ? `<p>${note}</p>` : ''}<button class="btn secondary" type="button" data-x>${mode === 'view' ? 'Close' : 'Cancel'}</button></div>
      <div class="picker-grid">${list.map((c, i) => `<button type="button" class="pick ${mode}" data-i="${i}" data-tip-card="${c.id}|${preview(c).up ? 1 : 0}">${A.card(preview(c))}</button>`).join('') || '<p class="empty">Nothing here.</p>'}</div></div>`;
    ink.appendChild(box);
    const close = () => { box.remove(); hideTip(); document.removeEventListener('keydown', esck, true); };
    const esck = e => { if (e.code === 'Escape' || (e.code === 'KeyD' && mode === 'view')) { e.stopPropagation(); close(); onCancel?.(); } };
    document.addEventListener('keydown', esck, true);
    box.querySelector('[data-x]').addEventListener('click', () => { close(); onCancel?.(); });
    box.addEventListener('click', e => {
      if (e.target === box) { close(); onCancel?.(); return; }
      const b = e.target.closest('.pick');
      if (!b || mode === 'view') return;
      close();
      onPick(list[+b.dataset.i]);
    });
  }

  // ---------- Shop ----------
  function shopView(shop) {
    view = 'shop';
    const draw = () => {
      show(`${runBar()}
        <div class="sheet shop">
          <div class="shop-head"><div class="keeper">${A.creature('sprite', '#c9a86a', 90)}</div><div><h2>The Map Peddler</h2><p>"Everything's for sale. Even the margins."</p></div></div>
          <div class="shop-cards">${shop.cards.map((it, i) => `<button type="button" class="pick buy ${run.gold < it.price && !it.sold ? 'poor' : ''}" data-act="buy-card" data-i="${i}" ${it.sold ? 'disabled' : ''} data-tip-card="${it.id}|${it.up}">${A.card({ id: it.id, up: it.up }, { price: it.price, sold: it.sold })}</button>`).join('')}</div>
          <div class="shop-row">
            ${shop.relics.map((it, i) => `<button type="button" class="loot-row buy ${run.gold < it.price && !it.sold ? 'poor' : ''}" data-act="buy-relic" data-i="${i}" ${it.sold ? 'disabled' : ''}>${A.relic(it.id)}<b>${esc(RELICS[it.id].name)}</b><small>${esc(RELICS[it.id].desc)}</small><i class="price ${it.sold ? 'sold' : ''}">${it.sold ? 'Sold' : `💰 ${it.price}`}</i></button>`).join('')}
            <button type="button" class="loot-row buy ${run.gold < shop.remove.price && !shop.remove.used ? 'poor' : ''}" data-act="buy-remove" ${shop.remove.used ? 'disabled' : ''}><span class="relic"><span>✂️</span></span><b>Card removal</b><small>Remove a card from your deck.</small><i class="price ${shop.remove.used ? 'sold' : ''}">${shop.remove.used ? 'Sold' : `💰 ${shop.remove.price}`}</i></button>
          </div>
          <button class="btn leave" type="button" data-act="leave-shop">Leave shop</button>
        </div>`, 'v-shop');
    };
    const poor = () => { tone({ freq: 150, dur: 0.12, type: 'square', vol: 0.03 }); const el = ink.querySelector('.rb-stat.gold'); if (el) { flashEl(el, 'nope', 350); floater(el, 'Not enough gold', 'st bad'); } };
    actions.shop = {
      'buy-card': el => { const it = shop.cards[+el.dataset.i]; if (Core.buy(run, shop, it)) { sfx.gold(); draw(); } else poor(); },
      'buy-relic': el => { const it = shop.relics[+el.dataset.i]; if (Core.buy(run, shop, it)) { sfx.gold(); sfx.buff(); draw(); } else poor(); },
      'buy-remove': () => {
        if (shop.remove.used) return;
        if (run.gold < shop.remove.price) return poor();
        deckPicker({ title: 'Remove a card', cards: Core.removable(run), mode: 'remove', note: `Costs ${shop.remove.price} gold.`, onPick: c => { Core.buyRemoval(run, shop, c.uid); sfx.page(); draw(); } });
      },
      'leave-shop': () => { actions.shop = null; nodeDone(); },
    };
    draw();
  }

  // ---------- Rest ----------
  function restView() {
    view = 'rest';
    const canHeal = Core.canRestHeal(run);
    const healN = Math.round(run.maxHp * 0.3) + run.relics.reduce((s, id) => s + (RELICS[id].restBonus || 0), 0);
    const ups = Core.upgradable(run);
    show(`${runBar()}
      <div class="sheet rest">
        <div class="campfire"><span>🔥</span></div>
        <h2>A quiet campsite</h2>
        <p>The fire crackles. You have time for one thing before you move on.</p>
        <div class="rest-opts">
          <button class="rest-opt" type="button" data-act="rest-heal" ${canHeal ? '' : 'disabled'}><span>💤</span><b>Rest</b><small>${canHeal ? `Heal ${healN} HP` : 'A curio keeps you awake'}</small></button>
          <button class="rest-opt" type="button" data-act="rest-up" ${ups.length ? '' : 'disabled'}><span>✒️</span><b>Ink up</b><small>${ups.length ? 'Upgrade a card' : 'Nothing to upgrade'}</small></button>
        </div>
      </div>`, 'v-rest');
    actions.rest = {
      'rest-heal': () => { const h = Core.restHeal(run); sfx.heal(); floater(ink.querySelector('.rb-stat.hp'), `+${h}`, 'heal'); actions.rest = null; setTimeout(nodeDone, 500); },
      'rest-up': () => deckPicker({ title: 'Upgrade a card', cards: ups, mode: 'upgrade', note: 'Cards are shown upgraded.', onPick: c => { Core.upgrade(run, c.uid); sfx.buff(); actions.rest = null; nodeDone(); } }),
    };
  }

  // ---------- Treasure ----------
  function treasureView(what) {
    view = 'treasure';
    show(`${runBar()}
      <div class="sheet treasure">
        <button class="chest" type="button" data-act="open-chest"><span>🎁</span><small>Open it</small></button>
        <h2>A chest wedged between two pages</h2>
      </div>`, 'v-treasure');
    actions.treasure = {
      'open-chest': () => {
        if (what.relic) Core.gainRelic(run, what.relic);
        run.gold += what.gold || 0;
        sfx.gold(); sfx.buff();
        const c = centre(ink.querySelector('.chest'));
        burst(c.x, c.y, '#ffd34d', 40, 320, 'star');
        show(`${runBar()}
          <div class="sheet treasure">
            <h2>Treasure!</h2>
            <div class="loot">
              ${what.relic ? `<div class="loot-row shown">${A.relic(what.relic)} <b>${esc(RELICS[what.relic].name)}</b><small>${esc(RELICS[what.relic].desc)}</small></div>` : ''}
              <div class="loot-row shown">💰 <b>${what.gold} gold</b></div>
            </div>
            <button class="btn" type="button" data-act="leave-treasure">Continue</button>
          </div>`, 'v-treasure');
      },
      'leave-treasure': () => { actions.treasure = null; nodeDone(); },
    };
  }

  // ---------- Events ----------
  function eventView(id) {
    view = 'event';
    const ev = EVENTS.find(e => e.id === id);
    const choices = ev.choices(run, Core.API);
    const act = Core.actInfo(run);
    show(`${runBar()}
      <div class="sheet event" style="--acc:${act.accent}">
        <div class="ev-art"><span>${A.icon(ev.icon)}</span></div>
        <h2>${esc(ev.title)}</h2>
        <p class="ev-text">${esc(ev.text)}</p>
        <div class="ev-choices">${choices.map((c, i) => `<button type="button" class="ev-choice" data-act="choose" data-i="${i}" ${c.ok ? '' : 'disabled'}><b>${esc(c.label)}</b><small>${esc(c.desc)}</small></button>`).join('')}</div>
      </div>`, 'v-event');
    actions.event = {
      choose: el => {
        const c = choices[+el.dataset.i];
        if (!c?.ok) return;
        sfx.click();
        actions.event = null;
        const res = c.go(run) || {};
        eventResult(ev, res);
      },
    };
  }
  function eventResult(ev, res) {
    const msg = `<p class="ev-text">${esc(res.msg || '')}</p>`;
    if (res.fight) {
      show(`${runBar()}<div class="sheet event"><div class="ev-art"><span>${A.icon(ev.icon)}</span></div><h2>${esc(ev.title)}</h2>${msg}<button class="btn" type="button" data-act="ev-fight">Fight!</button></div>`, 'v-event');
      actions.event = { 'ev-fight': () => { actions.event = null; startFight(res.fight, res.elite ? 'elite' : 'fight'); } };
      return;
    }
    if (res.pick) {
      const kinds = {
        remove: ['Leave a card behind', Core.removable(run), c => Core.removeCard(run, c.uid)],
        upgrade: ['Polish a card', Core.upgradable(run), c => Core.upgrade(run, c.uid)],
        transform: ['Trade a card away', Core.removable(run), c => Core.transform(run, c.uid)],
        dupe: ['Copy a card', run.deck, c => Core.addCard(run, c.id, c.up)],
      };
      const [title, cards, apply] = kinds[res.pick] || kinds.remove;
      show(`${runBar()}<div class="sheet event"><div class="ev-art"><span>${A.icon(ev.icon)}</span></div><h2>${esc(ev.title)}</h2>${msg}</div>`, 'v-event');
      deckPicker({ title, cards, mode: res.pick === 'upgrade' ? 'upgrade' : 'remove', onPick: c => { apply(c); sfx.page(); nodeDone(); }, onCancel: () => nodeDone() });
      return;
    }
    if (res.offer) {
      show(`${runBar()}<div class="sheet event"><h2>${esc(ev.title)}</h2>${msg}
        <div class="pick-cards">${res.offer.map((c, i) => `<button type="button" class="pick" data-act="ev-take" data-i="${i}" data-tip-card="${c.id}|${c.up}">${A.card(c)}</button>`).join('')}</div>
        <button class="btn secondary skip" type="button" data-act="ev-skip">Skip</button></div>`, 'v-event');
      actions.event = {
        'ev-take': el => { const c = res.offer[+el.dataset.i]; Core.addCard(run, c.id, c.up); sfx.page(); actions.event = null; nodeDone(); },
        'ev-skip': () => { actions.event = null; nodeDone(); },
      };
      return;
    }
    show(`${runBar()}<div class="sheet event"><div class="ev-art"><span>${A.icon(ev.icon)}</span></div><h2>${esc(ev.title)}</h2>${msg}
      ${res.relic ? `<div class="loot"><div class="loot-row shown">${A.relic(res.relic)} <b>${esc(RELICS[res.relic].name)}</b><small>${esc(RELICS[res.relic].desc)}</small></div></div>` : ''}
      <button class="btn" type="button" data-act="ev-done">Continue</button></div>`, 'v-event');
    if (res.relic) sfx.buff();
    actions.event = { 'ev-done': () => { actions.event = null; nodeDone(); } };
  }

  // ---------- End of run ----------
  function endRun(won) {
    run.over = true;
    // Falling in Endless still counts as a finished atlas.
    run.won = run.won || won;
    const score = Core.score(run);
    clearRun();
    const deep = Core.depth(run);
    const rec = { hero: run.hero, won, act: run.act, endless: deep, floor: Math.max(0, run.row + 1), score, daily: run.daily, t: Date.now() };
    meta.runs.push(rec);
    if (meta.runs.length > 30) meta.runs.splice(0, meta.runs.length - 30);
    meta.best = Math.max(meta.best, score);
    if (run.daily) { meta.daily[run.date || todayKey()] = score; Arcade.flag('inkwell-daily'); }
    saveMeta();
    hud();
    (won ? sfx.win : sfx.lose)();
    const s = run.stats;
    const ended = run;
    show(`<div class="sheet ending ${won ? 'won' : 'lost'}"><div class="end-art">${A.hero(ended.hero, 140)}</div><h2>${won ? 'The atlas is yours!' : 'The ink runs dry…'}</h2></div>`, 'v-end');
    setTimeout(() => Arcade.finish(ui, {
      score,
      title: won ? 'Atlas complete!' : deep ? `Fell in Endless ${deep}` : `Fell in Act ${ended.act}`,
      html: `<table class="ink-table">
        <tr><td>Floors climbed</td><td>${s.floors}</td></tr>
        <tr><td>Elites beaten</td><td>${s.elites}</td></tr>
        <tr><td>Bosses beaten</td><td>${s.bosses}${deep ? '' : `/${LAST_ACT}`}</td></tr>
        <tr><td>Enemies defeated</td><td>${s.kills}</td></tr>
        <tr><td>Biggest hit</td><td>${s.maxHit}</td></tr>
        <tr><td>Deck</td><td>${ended.deck.length} cards · ${ended.relics.length} curios</td></tr>
      </table>${ended.daily ? '<p class="muted-note">Daily Atlas: everyone gets this map and hero today.</p>' : ''}`,
      button: 'Back to the atlas',
      onAction: () => { ui.hide(); titleView(); },
    }), 1200);
  }

  // ---------- Input ----------
  ink.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) {
      // Clicking empty space cancels a selected card.
      if (view === 'combat' && selected && !e.target.closest('.slot')) { selected = null; renderCombat(); }
      return;
    }
    const act = el.dataset.act;
    for (const group of Object.values(actions)) if (group && group[act]) { sfx.click(); return group[act](el); }
    switch (act) {
      case 'hero': pickHero = el.dataset.id; sfx.click(); titleView(); break;
      case 'new': startRun(false); break;
      case 'daily': startRun(true); break;
      case 'continue': {
        run = Arcade.load(RUN_KEY, null);
        if (!run) { titleView(); break; }
        Core.migrate(run);
        if (run.won && !run.endless) atlasDone();
        else if (run.omenPick) omenView();
        else mapView(true);
        break;
      }
      case 'howto': howTo(); break;
      case 'go': {
        const node = el.dataset.boss ? run.map.boss : Core.nodeAt(run, +el.dataset.r, +el.dataset.c);
        if (node) goNode(node);
        break;
      }
      case 'deck': if (run) deckPicker({ title: `Your deck · ${run.deck.length} cards`, cards: run.deck }); break;
      case 'pile': {
        const cb = run.cb, which = el.dataset.pile;
        const cards = which === 'draw' ? cb.draw.slice().sort(() => 0) : which === 'discard' ? cb.discard : cb.exhaust;
        deckPicker({ title: which === 'draw' ? `Draw pile · ${cards.length} (in no particular order)` : which === 'discard' ? `Discard pile · ${cards.length}` : `Exhausted · ${cards.length}`, cards });
        break;
      }
      case 'card': clickCard(+el.dataset.i); break;
      case 'target': if (selected) { const t = run.cb.enemies.find(x => String(x.uid) === el.dataset.uid); if (t && !t.dead) playCard(selected, t); } break;
      case 'end': endTurn(); break;
    }
  });
  // Keyboard: number keys pick cards, E ends the turn, D opens the deck.
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || !$('overlay').hidden || ink.querySelector('.picker')) return;
    if (view === 'combat' && run?.cb && !run.cb.over) {
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= 9) { e.preventDefault(); clickCard(n - 1); return; }
      if (e.code === 'KeyE') { e.preventDefault(); endTurn(); return; }
      if (e.code === 'Escape' && selected) { selected = null; renderCombat(); return; }
      // With a targeted card selected, arrow keys or Enter pick the first enemy.
      if (selected && (e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); const t = Core.alive(run.cb)[0]; if (t) playCard(selected, t); return; }
    }
    if (e.code === 'KeyD' && run && view !== 'title') { e.preventDefault(); deckPicker({ title: `Your deck · ${run.deck.length} cards`, cards: run.deck }); }
  });
  // Keyboard map navigation: Enter on a focused node.
  ink.addEventListener('keydown', e => {
    if ((e.code === 'Enter' || e.code === 'Space') && e.target.matches?.('.node.can')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  });

  // Run clock for the act speed bonus; only counts while the tab is visible and a run is going.
  setInterval(() => {
    if (!run || run.over || view === 'title' || document.hidden || !$('overlay').hidden) return;
    run.time++; run.actTime++;
  }, 1000);
  Arcade.onBlur?.(() => { if (run && !run.cb) saveRun(); });

  // Exposed for automated smoke tests.
  window.__inkwell = { get run() { return run; }, get view() { return view; }, clickCard, endTurn, startRun, goNode, playCard, nodeDone, atlasDone, omenView, mapView,
    load(r) { run = r; }, startFight, get busy() { return busy; } };

  titleView();
  if (!meta.seen) { meta.seen = true; saveMeta(); howTo(); }
})();
