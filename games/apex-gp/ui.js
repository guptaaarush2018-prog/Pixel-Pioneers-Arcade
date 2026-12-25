/* Apex GP menus: the title screen, career hub (development, sponsors, standings, team offers),
   championship, quick race, time trial, the garage and shop (liveries, paint, helmets, numbers,
   tyre stripes), trophies, settings, results, and live races against a real player. */
(() => {
  const D = ApexData, A = ApexArt, S = ApexSave, R = ApexRace, CA = ApexCareer;
  const ui = Arcade.overlay(document.getElementById('overlay'));
  const esc = s => Online.escape(String(s));
  const fmt = R.fmt;
  const set = () => S.data.settings;
  const byId = id => D.CIRCUITS.find(c => c.id === id) || D.CIRCUITS[0];
  const ord = n => `P${n}`;

  // ---------- Screen helper ----------
  // Elements with data-act="name" call actions[name](el) when clicked.
  function screen(title, html, actions = {}, opts = {}) {
    ui.show({
      title,
      html: `<div class="ax">${html}</div>`,
      button: opts.button || null,
      onAction: opts.onAction,
      delay: opts.delay || 0,
      onRender: panel => {
        panel.classList.add('ax-panel');
        panel.querySelectorAll('[data-act]').forEach(el => el.addEventListener('click', e => {
          e.preventDefault();
          const fn = actions[el.dataset.act];
          if (fn) { Sports.sfx.select(); fn(el); }
        }));
        opts.onRender?.(panel);
      },
    });
  }
  const btn = (act, label, cls = 'secondary', arg = '', extra = '') => `<button class="btn ${cls}" type="button" data-act="${act}" data-arg="${esc(arg)}" ${extra}>${label}</button>`;
  const chip = (act, arg, on, label, extra = '') => `<button class="chip" type="button" data-act="${act}" data-arg="${esc(arg)}" aria-pressed="${on}" ${extra}>${label}</button>`;
  const credits = () => `<span class="ax-cr">${S.data.credits.toLocaleString()} cr</span>`;
  const back = (act = 'back') => btn(act, '← Back', 'secondary ax-back');

  // A small drawing of a circuit's layout.
  function drawMap(cv, c, color = '#f4f4f4') {
    const t = ApexTrack.build(c), g = cv.getContext('2d');
    const xs = t.pts.map(p => p[0]), ys = t.pts.map(p => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const sc = Math.min((cv.width - 12) / (maxX - minX), (cv.height - 12) / (maxY - minY));
    const ox = (cv.width - (maxX - minX) * sc) / 2, oy = (cv.height - (maxY - minY) * sc) / 2;
    g.clearRect(0, 0, cv.width, cv.height);
    g.strokeStyle = color;
    g.lineWidth = 3;
    g.lineJoin = 'round';
    g.beginPath();
    t.pts.forEach(([x, y], i) => (i ? g.lineTo(ox + (x - minX) * sc, oy + (y - minY) * sc) : g.moveTo(ox + (x - minX) * sc, oy + (y - minY) * sc)));
    g.closePath();
    g.stroke();
    g.strokeStyle = '#3ddc84';
    for (const [a, b] of t.drs) {
      g.beginPath();
      for (let i = a; i <= b; i += 2) { const [x, y] = t.pts[i % t.N]; i === a ? g.moveTo(ox + (x - minX) * sc, oy + (y - minY) * sc) : g.lineTo(ox + (x - minX) * sc, oy + (y - minY) * sc); }
      g.stroke();
    }
    const [sx, sy] = t.pts[0];
    g.fillStyle = '#ffc53d';
    g.fillRect(ox + (sx - minX) * sc - 4, oy + (sy - minY) * sc - 4, 8, 8);
  }
  const mapCanvas = (c, w = 150, h = 90, cls = '') => `<canvas class="ax-map ${cls}" width="${w}" height="${h}" data-map="${c.id}"></canvas>`;
  const fillMaps = panel => panel.querySelectorAll('[data-map]').forEach(cv => drawMap(cv, byId(cv.dataset.map), cv.dataset.dim ? '#5a6070' : '#f4f4f4'));
  const condTag = cond => `<span class="ax-tag ax-${cond}">${D.COND_NAMES[cond]}</span>`;
  function circuitCard(c, extra = '') {
    return `<div class="ax-circuit">${mapCanvas(c, 180, 110)}<div><b class="ax-cname">${esc(c.name)}</b><br><span class="muted">${esc(c.place)} · ${(c.len * 0.0029).toFixed(2)} km · ${c.style}</span><br>${condTag(c.cond)}${extra}</div></div>`;
  }

  // Car previews: rear, top and helmet at 4x with hard pixels.
  function preview(cv, L) {
    // Twice the laid-out size, so it stays crisp on fine screens.
    if (cv.width === 340) { cv.width = 680; cv.height = 224; }
    const g = cv.getContext('2d');
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.clearRect(0, 0, 340, 112);
    // The car side on (the top view turned to face right), then the helmet.
    g.save(); g.translate(132, 56); g.rotate(Math.PI / 2); g.drawImage(A.carTopHD(L, true), -52, -114, 105, 228); g.restore();
    g.drawImage(A.helmet(L.helmet, 64), 264, 24, 64, 64);
  }
  const previewHtml = () => '<canvas class="ax-preview" width="340" height="112" data-preview></canvas>';
  const fillPreview = (panel, L = S.data.livery) => panel.querySelectorAll('[data-preview]').forEach(cv => preview(cv, L));

  // ---------- Idle backdrop ----------

  let backdrop = byId(S.data.quick.circuit);
  let pv = null;
  function setBackdrop(c) { backdrop = c; pv = null; }
  R.setIdle((ctx, t) => {
    if (!pv) pv = R.preview(backdrop);
    const W = R.W, H = R.H, bg = pv.bgDay;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bg.sky, 0, 0, W, H);
    const off = (t * 8) % W, k = bg.sky.width / W;
    ctx.drawImage(bg.far, off * k, 0, W * k, H * k, 0, 0, W, H);
    ctx.drawImage(bg.mid, ((off * 2) % W) * k, 0, W * k, H * k, 0, 0, W, H);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = pv.theme.grass[0];
    ctx.fillRect(0, bg.horizon - 2, W, H);
    ctx.fillStyle = pv.theme.road[0];
    ctx.beginPath(); ctx.moveTo(W / 2 - 24, bg.horizon); ctx.lineTo(W / 2 + 24, bg.horizon); ctx.lineTo(W + 60, H); ctx.lineTo(-60, H); ctx.fill();
    for (let i = 0; i < 12; i++) {
      const k = ((i + t * 2) % 12) / 12, y = bg.horizon + (H - bg.horizon) * k * k, w = 24 + (W / 2 + 36) * k * k;
      ctx.fillStyle = i % 2 ? pv.theme.rumble[0] : pv.theme.rumble[1];
      ctx.fillRect(W / 2 - w - 8 * k, y, 10 * k + 2, 4 * k + 2);
      ctx.fillRect(W / 2 + w - 2 * k, y, 10 * k + 2, 4 * k + 2);
    }
    ctx.drawImage(A.carRear(S.data.livery, 0), W / 2 - 144, H - 170, 288, 156);
  });

  // ---------- Results bookkeeping ----------

  function trophyStats(res, kind) {
    S.bump('laps', res.lapTimes.length);
    if (res.session === 'practice') S.bump('practiceLaps', res.cleanLaps);
    if (res.session === 'race' || res.session === 'live') {
      S.bump('races');
      S.bump('circuitsRaced', res.circuit.id);
      S.bump('overtakes', res.overtakes);
      S.bump('drs', res.drsUses);
      if (res.laps >= 20) S.bump('longRaces');
      const won = res.pos === 1;
      if (res.pos <= 3) S.bump('podiums');
      if (won) {
        S.bump('wins');
        S.bump('circuitsWon', res.circuit.id);
        S.bump('streakNow');
        S.max('bestStreak', S.data.stats.streakNow);
        if (res.grid >= 8) S.bump('backWins');
        if (res.wet) S.bump('wetWins');
        if (res.cond === 'night') S.bump('nightWins');
        if (res.cond === 'storm') S.bump('stormWins');
        if (res.cond === 'dusk') S.bump('duskWins');
        if (kind !== 'live' && (kind === 'champ' ? S.data.champ?.level : set().level) >= 4) S.bump('legendWins');
        if (res.cam === 'cockpit') S.bump('cockpitWins');
        if (res.cam === 'top') S.bump('topWins');
        if (!res.assisted) S.bump('pureWins');
        if (res.grid === 1 && res.fastestYou) S.bump('slams');
      } else S.data.stats.streakNow = 0;
      if (res.fastestYou) S.bump('fastestLaps');
    }
    S.commit();
    S.checkTrophies();
  }

  // Arcade leaderboard score for a race.
  function raceScore(res, level) {
    const lm = D.LEVELS[level].mult;
    const lapK = Math.min(2, Math.max(0.6, res.laps / 5));
    return Math.min(59000, Math.round(((13 - res.pos) * 100 + res.overtakes * 15 + Math.max(0, res.grid - res.pos) * 20 + (res.fastestYou ? 150 : 0)) * lm * lapK * (res.wet ? 1.15 : 1)));
  }

  const resultTable = (order, n = 12) => `<ol class="board-list ax-table">${order.slice(0, n).map((r, k) => `<li class="${r.you ? 'me' : ''}"><span class="rank">${k + 1}</span><span class="swatch" style="background:${r.team.color}"></span><span class="name">${esc(r.name)} <small>${esc(r.team.name)}</small></span><b>${k === 0 ? fmt(r.time) : `+${r.gap.toFixed(1)}s`}</b></li>`).join('')}</ol>`;

  // ---------- Fields ----------

  // Quick race: your car is mid-field (level 12 parts), rivals drive their teams' cars.
  function quickField(level) {
    const lv = D.LEVELS[level];
    const out = [];
    D.TEAMS.forEach((t, ti) => [0, 1].forEach(k => {
      const d = ti * 2 + k;
      if (d === 11) return;
      out.push({ driver: d, name: D.DRIVERS[d].name, team: t, perf: D.perf(Array(7).fill(t.base)), skill: D.DRIVERS[d].skill * lv.pace, livery: A.teamLivery(t, D.DRIVERS[d].num) });
    }));
    out.push({ driver: CA.ME, name: Arcade.profile().name, team: { id: 'you', name: 'Your team', color: S.data.livery.c[0] }, you: true, perf: D.EQUAL, skill: 1, livery: S.data.livery });
    return out;
  }

  // A race weekend in progress (any mode).
  let wk = null;

  function runSession(session, onDone) {
    ui.hide();
    const c = wk.circuit;
    setBackdrop(c);
    R.start({
      circuit: c, session, laps: session === 'practice' ? 4 : session === 'quali' ? 2 : session === 'trial' ? 5 : wk.laps,
      cond: wk.cond, field: wk.field, grid: wk.grid, level: wk.level, ghost: session === 'trial' ? S.ghost(`${c.id}:${wk.cond}`) : null,
      onDone: res => { res.fastestYou = res.fastest >= 0 && wk.field[res.fastest]?.you; onDone(res); },
    });
  }

  // Qualifying result: your best lap against the simulated field sets the grid.
  function qualiGrid(res) {
    const times = R.qualiTimes(wk.circuit, wk.field, wk.level, wk.cond);
    const me = wk.field.findIndex(e => e.you);
    times[me] = res.best;
    const grid = times.map((t, i) => i).sort((a, b) => times[a] - times[b]);
    return { grid, times };
  }
  function simulatedGrid(slot) {
    const me = wk.field.findIndex(e => e.you);
    const bots = wk.field.map((e, i) => i).filter(i => i !== me).sort((a, b) => wk.field[b].skill * wk.field[b].perf.top * wk.field[b].perf.grip - wk.field[a].skill * wk.field[a].perf.top * wk.field[a].perf.grip);
    bots.splice(Math.min(slot, bots.length), 0, me);
    return bots;
  }
  function qualiTable(grid, times) {
    const pole = times[grid[0]];
    return `<ol class="board-list ax-table">${grid.map((i, k) => { const e = wk.field[i]; return `<li class="${e.you ? 'me' : ''}"><span class="rank">${k + 1}</span><span class="swatch" style="background:${e.team.color}"></span><span class="name">${esc(e.name)} <small>${esc(e.team.name)}</small></span><b>${k ? (isFinite(times[i]) ? `+${(times[i] - pole).toFixed(3)}` : 'no time') : fmt(times[i])}</b></li>`; }).join('')}</ol>`;
  }

  // ---------- Title ----------

  function menu() {
    R.stop();
    wk = null;
    liveOff();
    ui.show({ ...duelOpts.intro });
  }
  function titleHtml() {
    const c = S.data.career;
    const got = Object.keys(S.data.trophies).length;
    return `<div class="ax">
      <p class="ax-sub">Pixel Grand Prix racing. ${D.CIRCUITS.length} circuits, six teams, a career to build.</p>
      <canvas class="ax-preview" width="340" height="112" data-preview></canvas>
      <div class="ax-modes">
        ${btn('career', `<b>Career</b><small>${c ? `Season ${c.season} · round ${Math.min(c.round + 1, c.calendar.length)} of ${c.calendar.length} · ${esc(D.TEAMS[CA.myTeam(c)].name)}` : 'Start as a rookie in the slowest team'}</small>`, 'ax-mode')}
        ${btn('champ', `<b>Championship</b><small>${S.data.champ ? `Round ${S.data.champ.round + 1} of ${S.data.champ.calendar.length}` : 'One season, equal cars'}</small>`, 'ax-mode')}
        ${btn('quick', '<b>Quick race</b><small>Any unlocked circuit</small>', 'ax-mode')}
        ${btn('trial', '<b>Time trial</b><small>Race your ghost</small>', 'ax-mode')}
      </div>
      <div class="ax-row">${btn('garage', 'Garage &amp; shop')}${btn('trophies', `Trophies ${got}/${D.TROPHIES.length}`)}${btn('settings', 'Settings')}</div>
      <p class="muted-note">${credits()} · <span class="kbd-only">↑ ↓ ← → or WASD · C camera · Q look back · R reset lap (practice) · E pit stop (race) · P pause · F full screen</span><span class="touch-only">Steer, brake and gas buttons below; change touch controls in Settings</span></p>
    </div>`;
  }
  const titleActions = {
    career: () => careerHub(),
    champ: () => champHub(),
    quick: () => quickSetup(),
    trial: () => trialSetup(),
    garage: () => garage('liveries'),
    trophies: () => trophies(),
    settings: () => settings(menu),
  };
  const duelOpts = {
    ui,
    start: () => quickWeekend('race'),
    score: () => (R.player ? Math.max(0, 13 - (R.cars.indexOf(R.player) + 1)) * 100 : 0),
    intro: {
      title: 'Apex GP',
      get html() {
        return `${titleHtml()}${party.html("Online race · up to 8 players on the host's circuit (the host's Quick race settings)")}
          ${Party.enabled() ? `<div class="ax-row">${['Real players only', 'Fill the grid with bots'].map((l, i) => chip('netbots', String(i), botFill === !!i, l)).join('')}</div>` : ''}
          <p class="error" data-live-error>${liveError}</p>`;
      },
      button: null,
      onRender: panel => {
        panel.classList.add('ax-panel');
        party.wire(panel);
        liveError = '';
        panel.querySelectorAll('[data-act="netbots"]').forEach(el => el.addEventListener('click', e => { e.stopImmediatePropagation(); botFill = el.dataset.arg === '1'; Arcade.save('apex:netbots', botFill); menu(); }, true));
        fillPreview(panel);
        panel.querySelectorAll('[data-act]').forEach(el => el.addEventListener('click', () => { Sports.sfx.select(); titleActions[el.dataset.act]?.(); }));
      },
    },
  };

  // ---------- Career ----------

  function careerHub() {
    const c = S.data.career;
    if (!c) return careerIntro();
    if (c.offers) return teamOffers();
    if (!c.sponsor && c.round === 0) return sponsors(true);
    const ti = CA.myTeam(c), team = D.TEAMS[ti];
    const circuit = CA.circuitNow(c);
    setBackdrop(circuit);
    const { drivers, teams } = CA.standings(c);
    const myPos = drivers.findIndex(r => r.you) + 1;
    const sp = D.SPONSORS.find(s => s.id === c.sponsor);
    const w = c.weekend || {};
    screen(`Season ${c.season} · Round ${c.round + 1}/${c.calendar.length}`, `
      <div class="ax-hub">
        <div class="ax-teamcard" style="--team:${team.color};--team2:${team.dark}">
          <b>${esc(team.name)}</b><span>${esc(Arcade.profile().name)} · #${S.data.livery.num}</span>
          <span>Drivers' ${ord(myPos)} · ${c.pts[CA.ME]} pts</span>
          <span>${c.dp} DP · ${credits()}</span>
          ${sp ? `<span class="ax-sponsor" style="background:${sp.color};color:${sp.ink}">${esc(sp.name)}: ${esc(sp.text)} (+${sp.pay} cr)</span>` : ''}
        </div>
        ${circuitCard(circuit, `<br><span class="muted">${c.laps} laps${w.practiced ? ' · practice done' : ''}${w.grid ? ` · starting ${ord(w.grid.indexOf(w.field.findIndex(e => e.you)) + 1)}` : ''}</span>`)}
      </div>
      <div class="ax-row">
        ${btn('practice', `Practice${w.practiced ? ' ✓' : ''}`, 'secondary', '', w.grid ? 'disabled' : '')}
        ${btn('quali', w.grid ? 'Qualified ✓' : 'Qualifying', 'secondary', '', w.grid ? 'disabled' : '')}
        ${btn('race', 'Race', '')}
      </div>
      <div class="ax-row">${btn('dev', `Develop car (${c.dp} DP)`)}${btn('standings', 'Standings')}${btn('calendar', 'Calendar')}</div>
      <div class="ax-row">${btn('garage', 'Garage')}${btn('settings', 'Settings')}${back()}</div>
      <p class="muted-note">Practice: 4 laps, ${5} DP for each clean lap (three clean laps on a circuit count it as learned). Qualifying: two flying laps set your grid slot. Skip it and you start from P10.</p>`, {
      practice: () => careerSession('practice'),
      quali: () => careerSession('quali'),
      race: () => careerSession('race'),
      dev: () => development(),
      standings: () => standings(),
      calendar: () => calendarView(),
      garage: () => garage('liveries', careerHub),
      settings: () => settings(careerHub),
      back: () => menu(),
    }, { onRender: fillMaps });
  }

  function careerIntro() {
    let laps = 5;
    const draw = () => screen('Career', `
      <p>You're the new driver at <b>${esc(D.TEAMS[5].name)}</b>, the slowest car on the grid. Score points, earn DP to develop seven parts of the car, sign sponsors, and earn offers from faster teams. New circuits open each season.</p>
      ${previewHtml()}
      <p class="ax-label">Race length</p>
      <div class="ax-row">${[3, 5, 10, 20].map(n => chip('laps', n, n === laps, `${n} laps`)).join('')}</div>
      <p class="ax-label">Rivals</p>
      <div class="ax-row ax-wrap">${D.LEVELS.map((l, i) => chip('level', i, i === set().level, l.name)).join('')}</div>
      <div class="ax-row">${back()}${btn('go', 'Sign the contract', '')}</div>`, {
      laps: el => { laps = +el.dataset.arg; draw(); },
      level: el => { set().level = +el.dataset.arg; S.commit(); draw(); },
      go: () => { CA.start(laps); S.checkTrophies(); careerHub(); },
      back: () => menu(),
    }, { onRender: p => fillPreview(p) });
    draw();
  }

  function careerWeekend() {
    const c = S.data.career;
    if (!c.weekend) c.weekend = {};
    const w = c.weekend;
    w.field = CA.field(c);
    wk = { kind: 'career', circuit: CA.circuitNow(c), laps: c.laps, cond: CA.circuitNow(c).cond, field: w.field, grid: w.grid || null, level: set().level };
    return w;
  }

  function careerSession(session) {
    const c = S.data.career;
    const w = careerWeekend();
    if (session === 'race' && !w.grid) wk.grid = w.grid = simulatedGrid(9);
    runSession(session, res => {
      trophyStats(res, 'career');
      if (session === 'practice') {
        const dp = res.cleanLaps * 5;
        c.dp += dp;
        w.practiced = true;
        S.earn(res.cleanLaps * 5);
        S.commit();
        S.checkTrophies();
        return screen('Practice over', `<p class="big">${fmt(res.best)}</p><p>${res.cleanLaps} clean lap${res.cleanLaps === 1 ? '' : 's'} · <b>+${dp} DP</b></p>
          <p class="muted-note">${S.lineUnlocked(res.circuit.id) ? 'You have learned this circuit.' : `${Math.max(0, 3 - (S.data.lines[res.circuit.id] || 0))} more clean laps to learn this circuit.`}</p>`, {}, { button: 'Back to the hub', onAction: careerHub });
      }
      if (session === 'quali') {
        const { grid, times } = qualiGrid(res);
        w.grid = grid;
        const me = w.field.findIndex(e => e.you);
        const slot = grid.indexOf(me) + 1;
        if (slot === 1) { S.bump('poles'); c.dp += 10; }
        S.commit();
        S.checkTrophies();
        return screen(slot === 1 ? 'Pole position!' : `Qualified ${ord(slot)}`, `<p class="big">${fmt(res.best)}</p>${qualiTable(grid, times)}${slot === 1 ? '<p class="new-best">+10 DP for pole</p>' : ''}`, {}, { button: 'Back to the hub', onAction: careerHub });
      }
      // The race.
      const order = res.order.map(r => wk.field[r.i].driver);
      const fastest = res.fastest >= 0 ? wk.field[res.fastest].driver : -1;
      const grid = res.grid;
      const r = CA.raceDone(c, order, { grid, fastest });
      trophyEndOfSeason(r);
      const score = raceScore(res, set().level);
      if (res.pos === 1) Arcade.flag('apex-gp-win');
      if (res.wet && res.pos === 1) Arcade.flag('apex-gp-wet');
      if (r.end?.pos === 1) Arcade.flag('apex-gp-career-title');
      S.checkTrophies();
      Arcade.finish(ui, {
        score,
        title: res.pos === 1 ? 'Victory!' : res.pos <= 3 ? `Podium! ${ord(res.pos)}` : `Finished ${ord(res.pos)}`,
        lines: [`${esc(res.circuit.name)} · started ${ord(grid)} · best lap ${fmt(res.best)}`, `+${r.dp} DP · +${r.cr} cr${r.sponsorPaid ? ` (sponsor +${r.sponsorPaid})` : ''}${r.arrived.length ? ` · new parts fitted: ${r.arrived.map(esc).join(', ')}` : ''}`],
        html: resultTable(res.order, 8),
        button: r.end ? 'Season review' : 'Continue',
        onAction: () => (r.end ? seasonReview(r.end) : careerHub()),
      });
    });
  }
  function trophyEndOfSeason() { S.commit(); }

  function development() {
    const c = S.data.career, ti = CA.myTeam(c);
    const best = D.PARTS.map((p, k) => Math.max(...c.levels.map((lv, t) => (t === ti ? 0 : lv[k]))));
    screen('Car development', `
      <p>${c.dp} DP to spend. A part you develop is fitted after the next race. Rival teams develop too.</p>
      <div class="ax-parts">${D.PARTS.map((p, k) => {
        const lv = c.levels[ti][k], pend = c.pending.filter(x => x === k).length, nxt = lv + pend;
        const cost = D.partCost(nxt);
        return `<div class="ax-part"><div><b>${esc(p.name)}</b> <span class="muted">${esc(p.desc)}</span></div>
          <div class="ax-bar" title="Your level ${lv}${pend ? ` (+${pend} coming)` : ''} · best rival ${best[k]}">${Array.from({ length: D.MAX_LEVEL }, (_, i) => `<i class="${i < lv ? 'on' : i < nxt ? 'pend' : ''}${i === best[k] - 1 ? ' rival' : ''}"></i>`).join('')}</div>
          ${nxt >= D.MAX_LEVEL ? '<span class="muted">Max</span>' : btn('up', `+1 · ${cost} DP`, c.dp >= cost ? '' : 'secondary', k, c.dp >= cost ? '' : 'disabled')}</div>`;
      }).join('')}</div>
      <p class="muted-note">Green: your level. Yellow: in development. The white mark is the best rival team's level.</p>
      <div class="ax-row">${back()}</div>`, {
      up: el => { if (CA.upgrade(c, +el.dataset.arg)) Sports.sfx.good(); S.checkTrophies(); development(); },
      back: () => careerHub(),
    });
  }

  function sponsors(first) {
    const c = S.data.career;
    screen('Sponsors', `<p>${first ? 'Pick a sponsor for the season. ' : ''}Each pays credits after every race where you meet its goal.</p>
      <div class="ax-cards">${c.offersSponsor.map(id => { const s = D.SPONSORS.find(x => x.id === id); return `<button class="ax-sp" type="button" data-act="sign" data-arg="${s.id}" style="background:${s.color};color:${s.ink}"><b>${esc(s.name)}</b><span>${esc(s.text)}</span><span>+${s.pay} cr per race</span></button>`; }).join('')}</div>
      <div class="ax-row">${btn('skip', 'No sponsor this season')}</div>`, {
      sign: el => { CA.signSponsor(c, el.dataset.arg); S.checkTrophies(); careerHub(); },
      skip: () => { c.sponsor = 'none'; S.commit(); careerHub(); },
    });
  }

  function standings() {
    const c = S.data.career;
    const { drivers, teams } = CA.standings(c);
    screen('Standings', `<div class="ax-two">
      <div><p class="ax-label">Drivers</p><ol class="board-list ax-table">${drivers.map((r, k) => `<li class="${r.you ? 'me' : ''}"><span class="rank">${k + 1}</span><span class="swatch" style="background:${r.team.color}"></span><span class="name">${esc(r.name)}</span><b>${r.pts}</b></li>`).join('')}</ol></div>
      <div><p class="ax-label">Constructors</p><ol class="board-list ax-table">${teams.map((r, k) => `<li class="${r.mine ? 'me' : ''}"><span class="rank">${k + 1}</span><span class="swatch" style="background:${r.t.color}"></span><span class="name">${esc(r.t.name)}</span><b>${r.pts}</b></li>`).join('')}</ol></div>
      </div><p class="muted-note">Points for the top eight: ${D.POINTS.join(', ')}.</p><div class="ax-row">${back()}</div>`, { back: () => careerHub() });
  }

  function calendarView() {
    const c = S.data.career;
    screen(`Season ${c.season} calendar`, `<div class="ax-cal">${c.calendar.map((id, k) => {
      const ci = byId(id), r = c.results[k];
      return `<div class="ax-calrow ${k === c.round ? 'now' : ''}">${mapCanvas(ci, 60, 40)}<span>${k + 1}. ${esc(ci.name)}</span>${condTag(ci.cond)}<b>${r ? ord(r.pos) : k === c.round ? 'next' : ''}</b></div>`;
    }).join('')}</div>
    ${c.history.length ? `<p class="ax-label">Past seasons</p><ol class="board-list">${c.history.map(h => `<li><span class="name">Season ${h.season} · ${esc(h.team)}</span><b>${ord(h.pos)} · ${h.pts} pts</b></li>`).join('')}</ol>` : ''}
    <div class="ax-row">${back()}${btn('retire', 'Retire (end this career)')}</div>`, {
      back: () => careerHub(),
      retire: el => { if (el.dataset.sure) { S.data.career = null; S.commit(); menu(); } else { el.dataset.sure = 1; el.textContent = 'Tap again to retire'; } },
    }, { onRender: fillMaps });
  }

  function seasonReview(end) {
    const c = S.data.career;
    screen(end.pos === 1 ? 'World Champion!' : `Season ${c.season} over`, `
      <p class="big">${ord(end.pos)}</p>
      <p>Drivers' champion: <b>${esc(end.champion.name)}</b> · Constructors': <b>${esc(end.teamChampion.name)}</b></p>
      <p>${end.offers.length ? `${end.offers.length} team${end.offers.length > 1 ? 's want' : ' wants'} you next season.` : 'No offers from faster teams this time. Develop the car and go again.'}</p>`, {}, { button: 'Continue', onAction: () => { S.checkTrophies(); careerHub(); } });
    if (end.pos === 1) Sports.sfx.win();
  }

  function teamOffers() {
    const c = S.data.career, me = CA.myTeam(c);
    screen('Team offers', `<p>Faster teams make you an offer. Your know-how comes too: your two most developed parts gain a level at the new team.</p>
      <div class="ax-cards">${c.offers.map(ti => { const t = D.TEAMS[ti]; const lv = c.levels[ti]; return `<button class="ax-sp" type="button" data-act="join" data-arg="${ti}" style="background:${t.color};color:${t.dark}"><b>${esc(t.name)}</b><span>Car: ${Math.round(lv.reduce((a, b) => a + b, 0) / 7 * 10) / 10} avg level</span></button>`; }).join('')}
      <button class="ax-sp" type="button" data-act="stay" style="background:${D.TEAMS[me].color};color:${D.TEAMS[me].dark}"><b>Stay at ${esc(D.TEAMS[me].name)}</b><span>Car: ${Math.round(c.levels[me].reduce((a, b) => a + b, 0) / 7 * 10) / 10} avg level</span></button></div>`, {
      join: el => { const k = CA.nextSeason(c, +el.dataset.arg); S.checkTrophies(); newSeason(k); },
      stay: () => { CA.nextSeason(c, -1); S.checkTrophies(); newSeason([]); },
    });
  }
  function newSeason(knowHow) {
    const c = S.data.career;
    const fresh = D.CIRCUITS.filter(x => x.tier === Math.min(c.season, 6) && c.season <= 6);
    screen(`Season ${c.season}`, `<p>${c.calendar.length} rounds${fresh.length ? `, with ${fresh.length} new circuits: ${fresh.map(x => esc(x.name)).join(', ')}` : ''}.</p>
      ${knowHow.length ? `<p>Your know-how improved: ${knowHow.map(esc).join(', ')}.</p>` : ''}
      <p class="muted-note">The other teams developed their cars over the winter.</p>`, {}, { button: 'To the hub', onAction: careerHub });
  }

  // ---------- Championship ----------

  function champHub() {
    const ch = S.data.champ;
    if (!ch) {
      let rounds = 6, laps = 5;
      const draw = () => screen('Championship', `<p>Every car is identical, so only your driving counts. Circuits come from those you've unlocked.</p>
        <p class="ax-label">Rounds</p><div class="ax-row">${[4, 6, 8, 12].map(n => chip('rounds', n, n === rounds, `${n}`)).join('')}</div>
        <p class="ax-label">Race length</p><div class="ax-row">${[3, 5, 10, 20].map(n => chip('laps', n, n === laps, `${n} laps`)).join('')}</div>
        <p class="ax-label">Rivals</p><div class="ax-row ax-wrap">${D.LEVELS.map((l, i) => chip('level', i, i === set().level, l.name)).join('')}</div>
        <div class="ax-row">${back()}${btn('go', 'Start the season', '')}</div>`, {
        rounds: el => { rounds = +el.dataset.arg; draw(); },
        laps: el => { laps = +el.dataset.arg; draw(); },
        level: el => { set().level = +el.dataset.arg; S.commit(); draw(); },
        go: () => { CA.startChamp(rounds, laps); champHub(); },
        back: () => menu(),
      });
      return draw();
    }
    const circuit = byId(ch.calendar[ch.round]);
    setBackdrop(circuit);
    const table = ch.seats.map(d => ({ d, name: CA.driverName(d), pts: ch.pts[d], you: d === CA.ME, team: D.TEAMS[Math.floor(ch.seats.indexOf(d) / 2)] })).sort((a, b) => b.pts - a.pts);
    const w = ch.weekend || {};
    screen(`Championship · Round ${ch.round + 1}/${ch.calendar.length}`, `${circuitCard(circuit, `<br><span class="muted">${ch.laps} laps · ${D.LEVELS[ch.level].name} rivals</span>`)}
      <div class="ax-row">${btn('quali', w.grid ? 'Qualified ✓' : 'Qualifying', 'secondary', '', w.grid ? 'disabled' : '')}${btn('race', 'Race', '')}</div>
      <ol class="board-list ax-table">${table.slice(0, 6).map((r, k) => `<li class="${r.you ? 'me' : ''}"><span class="rank">${k + 1}</span><span class="swatch" style="background:${r.team.color}"></span><span class="name">${esc(r.name)}</span><b>${r.pts}</b></li>`).join('')}</ol>
      <div class="ax-row">${back()}${btn('quit', 'Abandon season')}</div>`, {
      quali: () => champSession('quali'),
      race: () => champSession('race'),
      back: () => menu(),
      quit: el => { if (el.dataset.sure) { S.data.champ = null; S.commit(); menu(); } else { el.dataset.sure = 1; el.textContent = 'Tap again to abandon'; } },
    }, { onRender: fillMaps });
  }
  function champSession(session) {
    const ch = S.data.champ;
    ch.weekend ||= {};
    const w = ch.weekend;
    const field = CA.champField(ch);
    wk = { kind: 'champ', circuit: byId(ch.calendar[ch.round]), laps: ch.laps, cond: byId(ch.calendar[ch.round]).cond, field, grid: w.grid || null, level: ch.level };
    if (session === 'race' && !w.grid) wk.grid = w.grid = simulatedGrid(9);
    runSession(session, res => {
      trophyStats(res, 'champ');
      if (session === 'quali') {
        const { grid, times } = qualiGrid(res);
        w.grid = grid;
        const slot = grid.indexOf(field.findIndex(e => e.you)) + 1;
        if (slot === 1) S.bump('poles');
        S.commit();
        S.checkTrophies();
        return screen(slot === 1 ? 'Pole position!' : `Qualified ${ord(slot)}`, `<p class="big">${fmt(res.best)}</p>${qualiTable(grid, times)}`, {}, { button: 'Back', onAction: champHub });
      }
      const order = res.order.map(r => field[r.i].driver);
      const { table, over } = CA.champRaceDone(ch, order);
      const cr = Math.round((D.CR_RACE[res.pos - 1] || 20) * Math.min(2, Math.max(0.6, res.laps / 5)));
      S.earn(cr);
      S.commit();
      if (over && table[0].you) Arcade.flag('apex-gp-season');
      if (res.pos === 1) Arcade.flag('apex-gp-win');
      S.checkTrophies();
      Arcade.finish(ui, {
        score: raceScore(res, ch.level),
        title: over ? (table[0].you ? 'Champion!' : `Season over · ${ord(table.findIndex(r => r.you) + 1)}`) : res.pos === 1 ? 'Victory!' : `Finished ${ord(res.pos)}`,
        lines: [`${esc(res.circuit.name)} · best lap ${fmt(res.best)} · +${cr} cr`],
        html: resultTable(res.order, 6) + `<p class="ax-label">Standings</p><ol class="board-list ax-table">${table.slice(0, 6).map((r, k) => `<li class="${r.you ? 'me' : ''}"><span class="rank">${k + 1}</span><span class="name">${esc(r.name)}</span><b>${r.pts}</b></li>`).join('')}</ol>`,
        button: over ? 'Back to menu' : 'Next round',
        onAction: () => (over ? menu() : champHub()),
      });
    });
  }

  // ---------- Quick race and time trial ----------

  function circuitPicker(cur, act) {
    const tiers = [...new Set(D.CIRCUITS.map(c => c.tier))];
    return tiers.map(t => `<p class="ax-label">Season ${t}${CA.unlocked(D.CIRCUITS.find(c => c.tier === t)) ? '' : ' · reach it in Career to unlock'}</p><div class="ax-picker">${D.CIRCUITS.filter(c => c.tier === t).map(c => {
      const open = CA.unlocked(c);
      return `<button class="ax-pick ${c.id === cur ? 'on' : ''}" type="button" data-act="${open ? act : ''}" data-arg="${c.id}" ${open ? '' : 'disabled'}>${open ? mapCanvas(c, 90, 56) : '<span class="ax-lock">🔒</span>'}<span>${esc(c.name)}</span>${condTag(c.cond)}</button>`;
    }).join('')}</div>`).join('');
  }

  function quickSetup() {
    const q = S.data.quick;
    if (!CA.unlocked(byId(q.circuit))) q.circuit = D.CIRCUITS[0].id;
    const c = byId(q.circuit);
    setBackdrop(c);
    const conds = ['auto', 'day', 'night', 'rain', 'storm', 'dusk'];
    screen('Quick race', `${circuitCard(c)}
      <p class="ax-label">Conditions</p><div class="ax-row ax-wrap">${conds.map(k => chip('cond', k, k === q.cond, k === 'auto' ? `Circuit (${D.COND_NAMES[c.cond]})` : D.COND_NAMES[k])).join('')}</div>
      <p class="ax-label">Laps</p><div class="ax-row">${[3, 5, 10, 20].map(n => chip('laps', n, n === q.laps, `${n}`)).join('')}</div>
      <p class="ax-label">Rivals</p><div class="ax-row ax-wrap">${D.LEVELS.map((l, i) => chip('level', i, i === set().level, l.name)).join('')}</div>
      <p class="ax-label">Weekend</p><div class="ax-row">${chip('prac', 0, q.practice, 'Practice first')}${chip('quali', 0, q.quali, 'Qualifying')}</div>
      <div class="ax-row">${back()}${btn('go', 'Go racing', '')}</div>
      <details class="ax-more"><summary>Choose circuit</summary>${circuitPicker(q.circuit, 'circuit')}</details>`, {
      cond: el => { q.cond = el.dataset.arg; S.commit(); quickSetup(); },
      laps: el => { q.laps = +el.dataset.arg; S.commit(); quickSetup(); },
      level: el => { set().level = +el.dataset.arg; S.commit(); quickSetup(); },
      prac: () => { q.practice = !q.practice; S.commit(); quickSetup(); },
      quali: () => { q.quali = !q.quali; S.commit(); quickSetup(); },
      circuit: el => { q.circuit = el.dataset.arg; S.commit(); quickSetup(); },
      go: () => quickWeekend(),
      back: () => menu(),
    }, { onRender: fillMaps });
  }
  function quickWeekend(step = null) {
    const q = S.data.quick, c = byId(q.circuit);
    if (!step || wk?.kind !== 'quick') wk = { kind: 'quick', circuit: c, laps: q.laps, cond: q.cond === 'auto' ? c.cond : q.cond, field: quickField(set().level), grid: null, level: set().level };
    const next = step || (q.practice ? 'practice' : q.quali ? 'quali' : 'race');
    if (next === 'race' && !wk.grid) wk.grid = simulatedGrid(6);
    runSession(next, res => {
      trophyStats(res, 'quick');
      if (next === 'practice') {
        S.earn(res.cleanLaps * 5); S.commit(); S.checkTrophies();
        return screen('Practice over', `<p class="big">${fmt(res.best)}</p><p>${res.cleanLaps} clean laps · +${res.cleanLaps * 5} cr</p>`, { again: () => quickWeekend('practice') }, { button: q.quali ? 'Qualifying' : 'Race', onAction: () => quickWeekend(q.quali ? 'quali' : 'race') });
      }
      if (next === 'quali') {
        const { grid, times } = qualiGrid(res);
        wk.grid = grid;
        const slot = grid.indexOf(wk.field.findIndex(e => e.you)) + 1;
        if (slot === 1) S.bump('poles');
        S.earn(20 + (slot === 1 ? 30 : 0)); S.commit(); S.checkTrophies();
        if (slot === 1) Arcade.flag('apex-gp-pole-position');
        return screen(slot === 1 ? 'Pole position!' : `Qualified ${ord(slot)}`, `<p class="big">${fmt(res.best)}</p>${qualiTable(grid, times)}`, {}, { button: 'Start the race', onAction: () => quickWeekend('race') });
      }
      const cr = Math.round((D.CR_RACE[res.pos - 1] || 20) * Math.min(2, Math.max(0.6, res.laps / 5)));
      S.earn(cr); S.commit();
      if (res.pos === 1) Arcade.flag('apex-gp-win');
      if (res.pos === 1 && res.wet) Arcade.flag('apex-gp-wet');
      if (res.pos === 1 && set().level >= 4) Arcade.flag('apex-gp-legend');
      S.checkTrophies();
      Arcade.finish(ui, {
        score: raceScore(res, set().level),
        title: res.pos === 1 ? 'Victory!' : res.pos <= 3 ? `Podium! ${ord(res.pos)}` : `Finished ${ord(res.pos)}`,
        lines: [`${esc(res.circuit.name)} · ${res.laps} laps · ${D.COND_NAMES[res.cond]} · started ${ord(res.grid)}`, `Best lap ${fmt(res.best)} · ${res.overtakes} overtakes · +${cr} cr`],
        html: resultTable(res.order, 8),
        button: 'Race again',
        onAction: () => quickWeekend(),
      });
      // A second way back: the menu.
      setTimeout(() => {
        const p = document.querySelector('.overlay .panel');
        if (p && !p.querySelector('[data-menu]')) { const b = document.createElement('button'); b.className = 'btn secondary'; b.dataset.menu = 1; b.textContent = 'Change race'; b.style.marginTop = '8px'; b.onclick = () => quickSetup(); p.appendChild(b); }
      }, 50);
    });
  }

  function trialSetup() {
    const q = S.data.quick;
    if (!CA.unlocked(byId(q.circuit))) q.circuit = D.CIRCUITS[0].id;
    const c = byId(q.circuit);
    setBackdrop(c);
    const key = `${c.id}:${c.cond}`;
    const rec = S.data.records[key];
    screen('Time trial', `${circuitCard(c, `<br><span class="muted">Record: ${rec ? fmt(rec) : '—'}${S.ghost(key) ? ' · ghost saved' : ''}</span>`)}
      <p class="muted-note">Five laps alone. Your best clean lap becomes your ghost. R resets to a fresh flying lap.</p>
      <div class="ax-row">${back()}${btn('go', 'Start', '')}</div>
      <details class="ax-more" open><summary>Choose circuit</summary>${circuitPicker(q.circuit, 'circuit')}</details>`, {
      circuit: el => { q.circuit = el.dataset.arg; S.commit(); trialSetup(); },
      go: () => trialRun(),
      back: () => menu(),
    }, { onRender: fillMaps });
  }
  function trialRun() {
    const c = byId(S.data.quick.circuit);
    wk = { kind: 'trial', circuit: c, laps: 5, cond: c.cond, field: quickField(set().level), grid: null, level: set().level };
    const key = `${c.id}:${c.cond}`;
    runSession('trial', res => {
      trophyStats(res, 'trial');
      const prev = S.data.records[key];
      const rec = isFinite(res.best) && (!prev || res.best < prev);
      if (rec) { S.data.records[key] = res.best; if (res.ghost) S.saveGhost(key, res.ghost); }
      S.earn(30 + (rec ? 50 : 0));
      S.commit();
      S.checkTrophies();
      const score = isFinite(res.best) ? Math.min(20000, Math.round(Math.max(0, 9000 - res.best * 60))) : 0;
      Arcade.finish(ui, {
        score,
        title: rec ? 'New lap record!' : 'Session over',
        lines: [`${esc(c.name)} · best lap ${fmt(res.best)}${prev ? ` · record ${fmt(Math.min(prev, res.best))}` : ''}`, `${res.cleanLaps} clean laps · +${30 + (rec ? 50 : 0)} cr`],
        button: 'Go again',
        onAction: () => trialRun(),
      });
    });
  }

  // ---------- Garage and shop ----------

  function garage(tab = 'liveries', from = menu) {
    const L = S.data.livery, own = S.data.owned;
    const tabs = [['liveries', 'Liveries'], ['paint', 'Paint'], ['helmet', 'Helmet'], ['number', 'Number'], ['tyres', 'Tyres']];
    const buyOrUse = (kind, item, on) => {
      const owned = own[kind].includes(item.id);
      return owned ? chip(`use-${kind}`, item.id, on, esc(item.name)) : chip(`buy-${kind}`, item.id, false, `${esc(item.name)} · ${item.cost} cr`, S.data.credits >= item.cost ? '' : 'disabled');
    };
    const swatches = (act, cur) => `<div class="ax-swatches">${D.PALETTE.map(col => `<button type="button" class="ax-sw ${col === cur ? 'on' : ''}" data-act="${act}" data-arg="${col}" style="background:${col}" aria-label="${col}"></button>`).join('')}</div>`;
    let body = '';
    if (tab === 'liveries') body = `<div class="ax-livs">${D.LIVERIES.map(l => { const owned = own.liveries.includes(l.id); return `<button class="ax-liv" type="button" data-act="${owned ? 'use-liv' : 'buy-liv'}" data-arg="${l.id}" ${owned || S.data.credits >= l.cost ? '' : 'disabled'}><canvas width="208" height="96" data-liv="${l.id}"></canvas><span>${esc(l.name)}</span><small>${owned ? 'Owned · use' : `${l.cost} cr`}</small></button>`; }).join('')}</div>`;
    if (tab === 'paint') body = `<p class="ax-label">Pattern</p><div class="ax-row ax-wrap">${D.PATTERNS.map(p => buyOrUse('patterns', p, p.id === L.pattern)).join('')}</div>
      <p class="ax-label">Body</p>${swatches('c0', L.c[0])}<p class="ax-label">Second colour</p>${swatches('c1', L.c[1])}<p class="ax-label">Accent and number</p>${swatches('c2', L.c[2])}`;
    if (tab === 'helmet') body = `<p class="ax-label">Design</p><div class="ax-row ax-wrap">${D.HELMETS.map(p => buyOrUse('helmets', p, p.id === L.helmet.d)).join('')}</div>
      <p class="ax-label">Main colour</p>${swatches('h0', L.helmet.c[0])}<p class="ax-label">Design colour</p>${swatches('h1', L.helmet.c[1])}`;
    if (tab === 'number') {
      const champ = (S.data.stats.careerTitles || 0) + (S.data.stats.champTitles || 0) > 0;
      body = `<p>Your number is <b class="ax-num">#${L.num}</b>. Changing it costs ${D.NUMBER_COST} cr. #1 is for champions.</p>
        <div class="ax-row"><input class="field" data-num type="number" min="1" max="99" value="${L.num}" aria-label="Race number">${btn('num', `Set number · ${D.NUMBER_COST} cr`, '', '', S.data.credits >= D.NUMBER_COST ? '' : 'disabled')}</div>
        <p class="muted-note">${champ ? 'You can run #1.' : 'Win a title to unlock #1.'}</p>`;
    }
    if (tab === 'tyres') body = `<p class="ax-label">Tyre stripe</p><div class="ax-row ax-wrap">${D.STRIPES.map(p => buyOrUse('stripes', p, (L.stripe || null) === p.color)).join('')}</div>`;
    const refresh = () => { S.commit(); S.checkTrophies(); garage(tab, from); };
    const buy = (kind, list, stat) => el => {
      const it = list.find(x => x.id === el.dataset.arg);
      if (!it || !S.spend(it.cost)) return;
      own[kind].push(it.id);
      S.bump(stat);
      Sports.sfx.good();
      actions[`use-${kind}`](el);
    };
    const actions = {
      tab: el => garage(el.dataset.arg, from),
      back: () => from(),
      'use-liv': el => { const l = D.LIVERIES.find(x => x.id === el.dataset.arg); L.pattern = l.pattern; L.c = [...l.c]; if (!own.patterns.includes(l.pattern)) own.patterns.push(l.pattern); refresh(); },
      'buy-liv': el => { const l = D.LIVERIES.find(x => x.id === el.dataset.arg); if (!S.spend(l.cost)) return; own.liveries.push(l.id); S.bump('liveriesBought'); Sports.sfx.good(); actions['use-liv'](el); },
      'use-patterns': el => { L.pattern = el.dataset.arg; refresh(); },
      'buy-patterns': buy('patterns', D.PATTERNS, 'patternsBought'),
      'use-helmets': el => { L.helmet.d = el.dataset.arg; refresh(); },
      'buy-helmets': buy('helmets', D.HELMETS, 'helmetsBought'),
      'use-stripes': el => { L.stripe = D.STRIPES.find(x => x.id === el.dataset.arg).color; refresh(); },
      'buy-stripes': buy('stripes', D.STRIPES, 'stripesBought'),
      c0: el => { L.c[0] = el.dataset.arg; refresh(); },
      c1: el => { L.c[1] = el.dataset.arg; refresh(); },
      c2: el => { L.c[2] = el.dataset.arg; refresh(); },
      h0: el => { L.helmet.c[0] = el.dataset.arg; refresh(); },
      h1: el => { L.helmet.c[1] = el.dataset.arg; refresh(); },
      num: () => {
        const n = Math.round(+document.querySelector('[data-num]').value);
        const champ = (S.data.stats.careerTitles || 0) + (S.data.stats.champTitles || 0) > 0;
        if (!(n >= 1 && n <= 99) || n === L.num || (n === 1 && !champ)) return;
        if (!S.spend(D.NUMBER_COST)) return;
        L.num = n;
        S.bump('numbers');
        refresh();
      },
    };
    S.data.stats.patternsOwned = own.patterns.length;
    screen('Garage', `<div class="ax-garage-top">${previewHtml()}<div>${credits()}<p class="muted-note">Credits come from every race, practice and time trial.</p></div></div>
      <div class="ax-tabs">${tabs.map(([k, n]) => chip('tab', k, k === tab, n)).join('')}</div>${body}<div class="ax-row">${back()}</div>`, actions, {
      onRender: panel => {
        fillPreview(panel);
        panel.querySelectorAll('[data-liv]').forEach(cv => {
          const l = D.LIVERIES.find(x => x.id === cv.dataset.liv);
          const g = cv.getContext('2d');
          g.imageSmoothingQuality = 'high';
          g.translate(104, 48);
          g.rotate(Math.PI / 2);
          g.drawImage(A.carTopHD({ ...L, pattern: l.pattern, c: l.c }, true), -46, -101, 92, 200);
        });
      },
    });
  }

  // ---------- Trophies ----------

  function trophies() {
    const got = S.data.trophies;
    const groups = [...new Set(D.TROPHIES.map(t => t.group))];
    screen(`Trophies ${Object.keys(got).length}/${D.TROPHIES.length}`, groups.map(g => `<p class="ax-label">${g}</p><div class="ax-troph">${D.TROPHIES.filter(t => t.group === g).map(t => `<div class="ax-t ${got[t.id] ? 'on' : ''}"><b>${got[t.id] ? '🏆' : '·'} ${esc(t.name)}</b><span>${esc(t.desc)}</span></div>`).join('')}</div>`).join('') + `<div class="ax-row">${back()}</div>`, { back: () => menu() });
  }

  // ---------- Settings ----------

  function settings(from = menu) {
    const s = set();
    const toggle = (k, label, desc) => `<div class="ax-set"><div><b>${label}</b><span class="muted">${desc}</span></div>${chip('tog', k, !!s[k], s[k] ? 'On' : 'Off')}</div>`;
    const names = { gas: 'Accelerate', brake: 'Brake', left: 'Steer left', right: 'Steer right', camera: 'Camera', look: 'Look back', pause: 'Pause', full: 'Full screen' };
    const keyName = c => c.replace(/^Key/, '').replace(/^Arrow/, '').replace(/^Digit/, '');
    screen('Settings', `
      <p class="ax-label">Camera</p><div class="ax-row">${[['chase', 'Chase'], ['cockpit', 'Cockpit'], ['top', 'Top-down']].map(([k, n]) => chip('cam', k, s.cam === k, n)).join('')}</div>
      <p class="ax-label">Driving help (never reduces your rewards)</p>
      <p class="muted-note">Nothing steers for you. Brake before the corner, start wide, clip the inside, run wide on the way out: the line on the road shows how.</p>
      ${toggle('brakeHelp', 'Braking help', 'Brakes for you when you arrive too fast.')}
      ${toggle('line', 'Racing line', 'Painted on the road: red means brake now.')}
      ${toggle('careerLivery', 'My livery in Career', 'Off: your car wears your team\'s colours.')}
      <p class="ax-label">Touch controls</p><div class="ax-row ax-wrap">${[['buttons', 'Buttons'], ['auto', 'Auto throttle (steer only)'], ['joystick', 'Joystick (slide left half)']].map(([k, n]) => chip('touch', k, s.touch === k, n)).join('')}</div>
      <p class="ax-label">Keys</p><div class="ax-keys">${Object.keys(names).map(k => `<div><span>${names[k]}</span><b>${s.keys[k].map(keyName).join(' / ')}</b>${btn('bind', 'Change', 'secondary ax-small', k)}</div>`).join('')}</div>
      <div class="ax-row">${btn('resetkeys', 'Default keys')}${back()}</div>`, {
      cam: el => { s.cam = el.dataset.arg; S.commit(); settings(from); },
      tog: el => { s[el.dataset.arg] = !s[el.dataset.arg]; S.commit(); settings(from); },
      touch: el => { s.touch = el.dataset.arg; S.commit(); settings(from); },
      bind: el => {
        el.textContent = 'Press a key…';
        R.rebind(code => {
          for (const k of Object.keys(s.keys)) s.keys[k] = s.keys[k].filter(c => c !== code);
          s.keys[el.dataset.arg] = [code, ...s.keys[el.dataset.arg]].slice(0, 2);
          S.commit();
          settings(from);
        });
      },
      resetkeys: () => { s.keys = JSON.parse(JSON.stringify(S.DEFAULT_KEYS)); S.commit(); settings(from); },
      back: () => from(),
    });
  }

  // ---------- Pause ----------

  R.onPause(liveRace => {
    const hub = () => (wk?.kind === 'career' ? careerHub() : wk?.kind === 'champ' ? champHub() : wk?.kind === 'quick' ? quickSetup() : wk?.kind === 'trial' ? trialSetup() : menu());
    if (liveRace) {
      return screen('Menu', `<p>The race keeps going while this is open.</p><div class="ax-row">${btn('quit', 'Leave the race')}</div>`, {
        quit: () => party.leave(),
      }, { button: 'Back to the race', onAction: () => ui.hide() });
    }
    const s = set();
    screen('Paused', `<div class="ax-row">${[['chase', 'Chase'], ['cockpit', 'Cockpit'], ['top', 'Top-down']].map(([k, n]) => chip('cam', k, s.cam === k, n)).join('')}</div>
      <div class="ax-row">${chip('tog', 'brakeHelp', s.brakeHelp, 'Braking help')}${chip('tog', 'line', s.line, 'Racing line')}</div>
      <div class="ax-row">${btn('quit', R.solo() ? 'Leave session' : 'Retire')}</div>`, {
      cam: el => { s.cam = el.dataset.arg; S.commit(); R.setCam(s.cam); R.resume(); ui.hide(); R.pause(); },
      tog: el => { s[el.dataset.arg] = !s[el.dataset.arg]; S.commit(); R.resume(); ui.hide(); R.pause(); },
      quit: () => { R.stop(); hub(); },
    }, { button: 'Resume', onAction: () => { ui.hide(); R.resume(); } });
  });

  // ---------- Online race (party.js) ----------
  // Each browser drives its own car and streams where it is; the other cars follow those updates.
  // The host's browser drives the bots and streams them, and ranks the room once every real
  // player is home (or a minute after the winner).

  let liveError = '', liveOn = false, net = null, sendT = 0, worldT = 0;
  let botFill = Arcade.load('apex:netbots', true);
  const party = Party.create({
    ui, title: 'Apex GP', max: 8, min: 2,
    bots: n => (botFill ? Math.max(0, 8 - n) : 0),
    botNames: D.DRIVERS.map(d => d.name),
    startData: () => {
      const q = S.data.quick, c = byId(q.circuit);
      return { c: c.id, laps: Math.min(10, q.laps), cond: q.cond === 'auto' ? c.cond : q.cond, lv: S.data.settings.level ?? 1, go: Math.round(Math.random() * 8) / 10 };
    },
    onStart: m => startLive(m),
    onState: (slot, st) => {
      const c = liveCar(slot);
      if (c && st) c.net = { ...st, at: performance.now() };
    },
    onWorld: w => {
      if (!liveOn || party.isHost || !net || w?.id !== net.id) return;
      for (const [slot, d, x, sp, l, fin] of w.b || []) {
        const c = R.cars.find(o => o.slot === slot && o.netBot);
        if (!c) continue;
        c.net = { d, x, s: sp, l, at: performance.now() };
        if (fin > 0 && !c.finished) { c.finished = true; c.finishT = fin; c.lapsDone = net.laps; }
      }
    },
    onEvent: (from, type, d) => {
      if (!liveOn || !d) return;
      const c = liveCar(from);
      if (!c) return;
      if (type === 'car') { c.livery = sanitizeLivery(d.liv); c.team = { ...c.team, color: c.livery.c[0] }; }
      if (type === 'fin' && !c.finished) {
        c.finished = true;
        c.finishT = Math.max(0, +d.t || 0);
        if (+d.b > 0) c.best = +d.b;
        c.lapsDone = net.laps;
        if (R.state === 'racing') Sports.sting(`${c.name} finished`, fmt(c.finishT), c.livery.c[0], 1.8);
      }
    },
    onLeft: slot => {
      const c = liveCar(slot);
      if (!c) return;
      c.left = true;
      const k = R.cars.indexOf(c);
      if (k >= 0) R.cars.splice(k, 1);
      if (R.state === 'racing') Sports.sting(`${c.name} left`, '', '#9aa3b5', 1.4);
    },
    onHost: () => {
      // The old host left mid-race: drive the bots from where they are.
      for (const c of R.cars) if (c.netBot) {
        c.netBot = false; c.remote = false;
        if (c.net) { c.dist = c.net.d; c.speed = c.net.s; c.lapsDone = c.net.l | 0; }
      }
    },
    onEnd: () => { Arcade.countPlay(); Arcade.flag('online-match'); },
    onRoom: () => { R.stop(); liveOn = false; },
    onExit: msg => { R.stop(); liveOn = false; liveError = msg ? esc(msg) : ''; menu(); },
  });
  const liveCar = slot => (liveOn ? R.cars.find(c => c.slot === slot && c.remote && !c.netBot) : null);
  function liveOff() { if (liveOn) { liveOn = false; R.stop(); } if (party.on) party.leave(false); }

  function startLive(m) {
    const o = m.data || {};
    const c = byId(o.c) || D.CIRCUITS[0];
    const laps = Math.max(1, Math.min(10, o.laps | 0));
    const level = Math.max(0, Math.min(D.LEVELS.length - 1, o.lv | 0));
    const host = party.isHost;
    net = { id: m.id, laps, firstFin: 0, humansDone: 0, ended: false };
    liveOn = true;
    sendT = 0; worldT = 0;
    const field = m.roster.slice(0, 12).map((r, k) => {
      const team = D.TEAMS[k % D.TEAMS.length];
      if (r.slot === m.me) return { driver: CA.ME, slot: r.slot, name: Arcade.profile().name, team: { id: 'you', name: 'You', color: S.data.livery.c[0] }, you: true, perf: D.EQUAL, skill: 1, livery: S.data.livery };
      const e = { driver: k, slot: r.slot, name: r.name, team: { id: team.id, name: r.bot ? team.name : 'Online', color: team.color }, perf: D.EQUAL, skill: D.LEVELS[level].pace, livery: A.teamLivery(team, 2 + k) };
      if (!r.bot) { e.remote = true; e.livery = sanitizeLivery(null); }
      else if (!host) { e.remote = true; e.netBot = true; }
      return e;
    });
    wk = { kind: 'live', circuit: c, laps, cond: D.COND_NAMES[o.cond] ? o.cond : c.cond, field, grid: field.map((_, k) => k), level };
    ui.hide();
    R.start({
      circuit: c, session: 'live', laps, cond: wk.cond, field, grid: wk.grid, level, goDelay: Math.max(0, Math.min(0.8, +o.go || 0)),
      live: { tick: liveTick, finish: p => party.send('fin', { t: Math.round(p.finishT * 1000) / 1000, b: isFinite(p.best) ? Math.round(p.best * 1000) / 1000 : 0 }) },
      onDone: res => liveResults(res),
    });
    party.send('car', { liv: S.data.livery });
    const humans = m.roster.filter(r => !r.bot).length;
    Sports.sting(`Online race · ${humans} driver${humans === 1 ? '' : 's'}`, `${c.name} · ${laps} lap${laps === 1 ? '' : 's'} · starting P${m.roster.findIndex(r => r.slot === m.me) + 1}`, '#ffc53d', 2.6);
  }

  function liveTick(dt, p) {
    sendT -= dt;
    if (sendT <= 0) {
      sendT = 0.05;
      party.state({ d: Math.round(p.dist), x: Math.round(p.x * 1000) / 1000, s: Math.round(p.speed), l: p.lapsDone });
    }
    if (!party.isHost || !net) return;
    worldT -= dt;
    if (worldT <= 0) {
      worldT = 0.1;
      const bots = R.cars.filter(c => !c.you && !c.remote);
      if (bots.length) party.world({ id: net.id, b: bots.map(c => [c.slot, Math.round(c.dist), Math.round(c.x * 1000) / 1000, Math.round(c.speed), c.lapsDone, c.finished ? Math.round(c.finishT * 1000) / 1000 : 0]) });
    }
    checkDone();
  }

  // Host: once every real player is home (or a minute after the winner), rank the whole room.
  function checkDone() {
    if (net.ended) return;
    const cars = R.cars;
    const humans = cars.filter(c => c.you || (c.remote && !c.netBot));
    if (!net.firstFin && cars.some(c => c.finished)) net.firstFin = performance.now();
    const timeUp = net.firstFin && performance.now() - net.firstFin > 60000;
    if (!humans.every(c => c.finished) && !timeUp) return;
    // Give the bots still on track a few seconds to come home.
    net.humansDone ||= performance.now();
    if (!timeUp && cars.some(c => !c.finished) && performance.now() - net.humansDone < 10000) return;
    net.ended = true;
    const order = [...cars].sort((a, b) => (a.finished !== b.finished ? (a.finished ? -1 : 1) : a.finished ? a.finishT - b.finishT : (b.lapsDone * 1e9 + b.dist) - (a.lapsDone * 1e9 + a.dist)));
    const lead = order[0];
    const nameOf = c => (c.you ? Arcade.profile().name : c.name) + (c.netBot || (!c.you && !c.remote) ? ' (bot)' : '');
    party.end({
      title: `${esc(nameOf(lead))} wins! 🏁`,
      rows: order.map((c, i) => ({
        name: nameOf(c),
        text: c.finished ? (i === 0 ? fmt(c.finishT) : `+${(c.finishT - lead.finishT).toFixed(2)}s`) : `lap ${Math.min(net.laps, c.lapsDone + 1)} · DNF`,
        win: i === 0,
      })),
    });
  }

  function sanitizeLivery(l) {
    const hex = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null);
    const base = A.teamLivery(D.TEAMS[2], 2);
    if (!l || typeof l !== 'object') return base;
    const c = Array.isArray(l.c) ? l.c.map(hex) : [];
    return {
      pattern: D.PATTERNS.some(p => p.id === l.pattern) ? l.pattern : 'solid',
      c: [c[0] || base.c[0], c[1] || base.c[1], c[2] || base.c[2]],
      num: Math.max(1, Math.min(99, l.num | 0)) || 2,
      helmet: { d: D.HELMETS.some(h => h.id === l.helmet?.d) ? l.helmet.d : 'plain', c: [hex(l.helmet?.c?.[0]) || '#f4f4f4', hex(l.helmet?.c?.[1]) || '#e03a3a'] },
      stripe: hex(l.stripe),
    };
  }

  // Our own race is done: credits and trophies now, then wait for the host's results for the room.
  function liveResults(res) {
    const realRivals = R.cars.some(c => c.remote && !c.netBot);
    S.bump('liveRaces');
    if (res.pos === 1 && realRivals) { S.bump('liveWins'); Arcade.flag('apex-gp-online-win'); }
    if (res.pos === 1 && res.wet) Arcade.flag('apex-gp-wet');
    S.earn(res.pos === 1 ? 100 : 40);
    S.commit();
    S.checkTrophies();
    screen(`You finished P${res.pos}`, `<p class="big">${fmt(res.order.find(r => r.you).time)}</p>
      <p class="muted-note">${esc(res.circuit.name)} · ${res.laps} laps · your best lap ${fmt(res.best)}</p>
      <p>Waiting for the other drivers to finish…</p>
      <div class="ax-row">${btn('leave', 'Leave room')}</div>`, { leave: () => party.leave() }, { button: null });
  }

  // Load the pixel font for the HUD, then show the title.
  document.fonts?.load(`12px "Press Start 2P"`).catch(() => {});
  Arcade.setScoreSource?.(duelOpts.score);
  menu();
  party.autoJoin();
})();
