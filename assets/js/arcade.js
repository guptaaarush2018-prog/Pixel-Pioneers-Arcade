/* Shared helpers for every Pixel Pioneers game: storage, canvas sizing, input, overlays, sound. */
const Arcade = (() => {
  const PREFIX = 'ppa:';

  function load(key, fallback) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  // online.js listens here to back up a signed-in player's progress to their account.
  const saveHooks = [];
  const onSave = fn => saveHooks.push(fn);

  function save(key, value) {
    try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch {}
    for (const fn of saveHooks) fn(key);
  }

  const getBest = id => load('best:' + id, 0);

  // Returns true when the score is a new personal best. A run where a command was used (see
  // Commands below) saves nothing, so it can never reach a leaderboard.
  function submitScore(id, score) {
    if (tainted) return false;
    if (score > getBest(id)) {
      save('best:' + id, score);
      return true;
    }
    return false;
  }

  // Gives the canvas a fixed logical size (w x h), keeps it sharp on high-DPI screens,
  // and scales it to fit its parent while keeping the aspect ratio.
  function setupCanvas(canvas, w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const stage = canvas.parentElement;
    const fit = () => {
      const r = stage.getBoundingClientRect();
      const s = Math.min((r.width - 16) / w, (r.height - 16) / h);
      canvas.style.width = Math.floor(w * s) + 'px';
      canvas.style.height = Math.floor(h * s) + 'px';
    };
    new ResizeObserver(fit).observe(stage);
    fit();
    if (w / h > 1.25) rotateTip(stage);
    return ctx;
  }

  // Wide games are small on a phone held upright; suggest turning it (CSS shows this in portrait only).
  function rotateTip(stage) {
    if (!matchMedia('(pointer: coarse)').matches) return;
    try { if (sessionStorage.getItem(PREFIX + 'rotate-tip')) return; } catch {}
    const tip = document.createElement('button');
    tip.type = 'button';
    tip.className = 'rotate-tip';
    tip.textContent = '⟳ Turn your phone sideways for a bigger view';
    tip.addEventListener('click', () => {
      tip.remove();
      try { sessionStorage.setItem(PREFIX + 'rotate-tip', '1'); } catch {}
    });
    stage.appendChild(tip);
  }

  // Offscreen canvas at the same DPR, drawn back with ctx.drawImage(c, 0, 0, w, h).
  function makeLayer(w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const c = document.createElement('canvas');
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { canvas: c, ctx };
  }

  const DIRS = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  };
  const VEC = {
    up: { x: 0, y: -1 }, down: { x: 0, y: 1 },
    left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
  };

  // Stop arrows and space from scrolling the page while playing.
  window.addEventListener('keydown', e => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  });

  // Swipe gestures fire as soon as the finger travels far enough, so repeated swipes chain.
  // A touch that barely moves counts as a tap. Each finger is tracked on its own, and both
  // callbacks also get where that finger first landed (0 = left edge of el, 1 = right edge),
  // so two players can share a screen.
  function onSwipe(el, onDir, onTap) {
    const live = new Map();
    el.addEventListener('touchstart', e => {
      const r = el.getBoundingClientRect();
      for (const t of e.changedTouches) {
        live.set(t.identifier, { sx: t.clientX, sy: t.clientY, moved: false, side: (t.clientX - r.left) / (r.width || 1) });
      }
    }, { passive: true });
    el.addEventListener('touchmove', e => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        const s = live.get(t.identifier);
        if (!s) continue;
        const dx = t.clientX - s.sx, dy = t.clientY - s.sy;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) continue;
        onDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'), s.side);
        s.sx = t.clientX; s.sy = t.clientY; s.moved = true;
      }
    }, { passive: false });
    const end = e => {
      for (const t of e.changedTouches) {
        const s = live.get(t.identifier);
        live.delete(t.identifier);
        if (s && !s.moved && onTap && e.type === 'touchend') onTap(s.side);
      }
    };
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', end, { passive: true });
  }

  // Calls fn when the tab loses focus, so games can auto-pause.
  function onBlur(fn) {
    window.addEventListener('blur', fn);
    document.addEventListener('visibilitychange', () => { if (document.hidden) fn(); });
  }

  // Start / pause / game-over panel laid over the canvas. Enter or Space presses its main button.
  // Pass button: null for a menu with only custom buttons, wired up in onRender(panel).
  // While the overlay is hidden the game counts as being played, which drives playtime stats.
  let lastUi = null; // the page's game panel, which /win uses
  function overlay(el) {
    let action = null, readyAt = 0;
    window.addEventListener('keydown', e => {
      if (el.hidden || !action) return;
      if (e.code !== 'Enter' && e.code !== 'Space') return;
      if (e.target.tagName === 'INPUT') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (performance.now() >= readyAt) action();
    }, true);

    return lastUi = {
      show({ title, html = '', button = 'Play', onAction = null, delay = 0, onRender }) {
        const main = button ? `<button class="btn" type="button" data-main>${button}</button>` : '';
        el.innerHTML = `<div class="panel"><h2>${title}</h2>${html}${main}</div>`;
        el.hidden = false;
        playing = false;
        action = button ? onAction : null;
        readyAt = performance.now() + delay;
        el.querySelector('[data-main]')?.addEventListener('click', () => {
          if (performance.now() >= readyAt) onAction();
        });
        onRender?.(el.querySelector('.panel'));
      },
      hide() {
        el.hidden = true;
        action = null;
        playing = true;
      },
    };
  }

  // ---------- Player profile ----------

  // Names are generated rather than typed, so nothing inappropriate ends up on a leaderboard.
  const ADJECTIVES = ['Swift', 'Brave', 'Clever', 'Lucky', 'Mighty', 'Quiet', 'Rapid', 'Sunny', 'Cosmic', 'Pixel', 'Turbo', 'Happy', 'Bold', 'Calm', 'Fuzzy', 'Jolly', 'Nimble', 'Witty', 'Zippy', 'Epic', 'Silent', 'Golden', 'Frosty', 'Rocket'];
  const NOUNS = ['Otter', 'Falcon', 'Panda', 'Tiger', 'Koala', 'Fox', 'Owl', 'Lynx', 'Gecko', 'Bison', 'Raven', 'Shark', 'Moose', 'Yak', 'Llama', 'Badger', 'Heron', 'Puffin', 'Comet', 'Wizard', 'Ninja', 'Pilot', 'Knight', 'Robot'];

  const randomName = () => pick(ADJECTIVES) + pick(NOUNS) + randInt(10, 99);
  const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => (b % 36).toString(36)).join('');

  // id: who you are online (your account id once signed in). code: the short friend code you share.
  // seed: never changes, so anything generated from it (like your Kingdom's spot on the map) stays put.
  function profile() {
    let p = load('profile', null);
    if (!p || !p.id) {
      const id = randomId();
      p = { id, code: id, seed: id, name: randomName() };
      save('profile', p);
    } else if (!p.code || !p.seed) {
      p = { code: p.id, seed: p.id, ...p };
      save('profile', p);
    }
    return p;
  }

  function setName(name) {
    save('profile', { ...profile(), name });
  }

  // ---------- Stats & achievements ----------

  const gameId = document.body?.dataset.game || null;
  let playing = false;

  function stats() {
    return { time: {}, plays: {}, totalTime: 0, totalPlays: 0, days: [], flags: {}, ...load('stats', {}) };
  }

  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  function updateStats(fn) {
    const s = stats();
    fn(s);
    if (!s.days.includes(today())) s.days.push(today());
    save('stats', s);
    checkAchievements();
  }

  // Marks a one-off accomplishment, e.g. Arcade.flag('box-battle-win'). Catalog games can
  // list these under `extras` to turn them into achievements.
  // Games may call this every frame once a goal is met, so repeats within a day are skipped.
  const flaggedToday = new Set();
  function flag(name) {
    const key = today() + ':' + name;
    if (flaggedToday.has(key)) return;
    flaggedToday.add(key);
    updateStats(s => { s.flags[name] = true; });
    dailyEvent({ flag: name });
  }

  function achievementList() {
    const games = (window.CATALOG || []).filter(g => !g.url); // linked games keep their own scores
    const SOVEREIGN_GAMES = ['tankfield'];   // games with Sovereign, the neural boss
    const list = [
      { id: 'first-finish', title: 'First Run', desc: 'Finish your first game.', test: s => s.totalPlays >= 1 },
      { id: 'ten-games', title: 'Warmed Up', desc: 'Finish 10 games.', test: s => s.totalPlays >= 10 },
      { id: 'fifty-games', title: 'Arcade Regular', desc: 'Finish 50 games.', test: s => s.totalPlays >= 50 },
      { id: 'explorer', title: 'Explorer', desc: 'Play 5 different games.', test: s => Object.keys(s.plays).length >= 5 },
      { id: 'all-games', title: 'Completionist', desc: 'Play every game in the arcade.', test: s => games.length > 0 && games.every(g => s.plays[g.id]) },
      { id: 'time-10', title: 'Ten Minutes In', desc: 'Play for 10 minutes in total.', test: s => s.totalTime >= 600 },
      { id: 'time-60', title: 'One Hour Club', desc: 'Play for 1 hour in total.', test: s => s.totalTime >= 3600 },
      { id: 'time-300', title: 'Five Hour Legend', desc: 'Play for 5 hours in total.', test: s => s.totalTime >= 18000 },
      { id: 'days-3', title: 'Coming Back', desc: 'Play on 3 different days.', test: s => s.days.length >= 3 },
      { id: 'days-7', title: 'Weekly Player', desc: 'Play on 7 different days.', test: s => s.days.length >= 7 },
      { id: 'top-ten', title: 'On the Board', desc: 'Reach the top 10 of a global leaderboard.', test: s => s.flags['top-ten'] },
      { id: 'online-match', title: 'Good Game', desc: 'Finish an online match.', test: s => s.flags['online-match'] },
      { id: 'sovereign-slayer', title: 'Sovereign Slayer', desc: 'Beat Sovereign in every game he appears in.', test: s => SOVEREIGN_GAMES.every(g => s.flags[g + '-sovereign']) },
    ];
    for (const g of games) {
      ['Bronze', 'Silver', 'Gold'].forEach((tier, i) => list.push({
        id: `${g.id}-${tier.toLowerCase()}`, game: g.id, tier,
        title: `${g.title}: ${tier}`,
        desc: `Score ${g.goals[i].toLocaleString()} or more.`,
        test: () => getBest(g.id) >= g.goals[i],
      }));
      for (const x of g.extras || []) list.push({ ...x, game: g.id, test: s => s.flags[x.id] });
    }
    return list;
  }

  const unlocked = () => load('achievements', {});

  function checkAchievements() {
    const s = stats();
    const got = unlocked();
    let changed = false;
    for (const a of achievementList()) {
      if (got[a.id] || !a.test(s)) continue;
      got[a.id] = Date.now();
      changed = true;
      toast('Achievement unlocked', a.title);
    }
    if (changed) save('achievements', got);
  }

  function toast(label, text) {
    if (!document.body) return;
    let stack = document.querySelector('.toasts');
    if (!stack) {
      stack = document.createElement('div');
      stack.className = 'toasts';
      stack.setAttribute('role', 'status');
      document.body.appendChild(stack);
    }
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = `<span>${label}</span><b>${text}</b>`;
    stack.appendChild(t);
    tone({ freq: 660, to: 990, dur: 0.15, type: 'triangle', vol: 0.05 });
    setTimeout(() => t.classList.add('out'), 3500);
    setTimeout(() => t.remove(), 4000);
  }

  // Count playtime once a second while a game is actually being played.
  let unsaved = 0;
  setInterval(() => {
    if (!gameId || !playing || document.hidden) return;
    unsaved++;
    if (unsaved >= 10) flushTime();
  }, 1000);
  function flushTime() {
    if (!unsaved) return;
    const secs = unsaved;
    unsaved = 0;
    updateStats(s => {
      s.time[gameId] = (s.time[gameId] || 0) + secs;
      s.totalTime += secs;
    });
  }
  window.addEventListener('pagehide', flushTime);

  // Standard game-over flow: saves the score, counts the play, shows the panel,
  // and (when online is set up) posts the score and shows the global top 5.
  function countPlay() {
    flushTime();
    updateStats(s => {
      s.plays[gameId] = (s.plays[gameId] || 0) + 1;
      s.totalPlays++;
    });
    addTickets(1);
    dailyEvent({ play: gameId });
  }

  function finish(ui, { score, title = 'Game Over', lines = [], button = 'Play again', onAction, delay = 600, html = '' }) {
    // A command used during this run: show the result, but keep it off every leaderboard and
    // personal best. The next run counts again.
    const usedCommand = tainted;
    if (usedCommand && scoreOverride !== null) score = scoreOverride;
    const isBest = submitScore(gameId, score);
    tainted = false;
    scoreOverride = null;
    commandBadge();
    countPlay();
    // A ticket for finishing, plus one for each medal score this run reached.
    const goals = (window.CATALOG || []).find(g => g.id === gameId)?.goals || [];
    const medals = usedCommand ? 0 : goals.filter(goal => score >= goal).length;
    addTickets(medals);
    if (!usedCommand) dailyEvent({ score });
    // During an online duel (versus.js) the panel also shows the duel result and a rematch button.
    const duel = (typeof Versus !== 'undefined' && Versus.finished(score)) || {};
    ui.show({
      title,
      html: `<p class="big">${score.toLocaleString()}</p>
        ${isBest && score > 0 ? '<p class="new-best">New personal best</p>' : ''}
        <p class="ticket-note">+${1 + medals} ticket${medals ? 's' : ''} · ${tickets().toLocaleString()} total</p>
        ${usedCommand ? '<p class="board-note">A command was used, so this run doesn\'t count for leaderboards or your best.</p>' : ''}
        ${duel.html || ''}
        ${lines.map(l => `<p>${l}</p>`).join('')}${html}
        <div class="board" data-board></div>`,
      button: duel.button || button,
      onAction: duel.onAction || onAction,
      delay,
      onRender: duel.onRender,
    });
    if (typeof Online !== 'undefined' && Online.enabled && score > 0 && !usedCommand) {
      const slot = document.querySelector('[data-board]');
      slot.innerHTML = '<p class="board-note">Checking the global leaderboard…</p>';
      Online.reportScore(gameId, score)
        .then(({ list, rank }) => {
          if (rank && rank <= 10) flag('top-ten');
          slot.innerHTML = Online.renderBoard(list.slice(0, 5), rank);
          // Then how you stand among your friends, if any of them have played this one.
          return Online.friendsBoard(gameId).then(friends => {
            if (friends.length && slot.isConnected) slot.insertAdjacentHTML('beforeend', Online.renderFriends(friends));
          }).catch(() => {});
        })
        .catch(() => { slot.innerHTML = '<p class="board-note">Couldn\'t reach the leaderboard.</p>'; });
    }
  }

  // ---------- Tickets & prize shop ----------
  // Every finished game pays a ticket (more for medal scores, and for daily challenges). Tickets buy
  // cosmetics; a game reads what's equipped with Arcade.equipped(slot).

  const SHOP = [
    { slot: 'chess-board', game: 'chess', title: 'Chess board', items: [
      { id: 'wood', name: 'Wood', cost: 0, colors: ['#d9c49a', '#9a7650', '#3a2c1d'] },
      { id: 'ocean', name: 'Ocean', cost: 40, colors: ['#bfe3ef', '#4f8fae', '#1d3a4a'] },
      { id: 'candy', name: 'Candy', cost: 60, colors: ['#ffd6e5', '#e5739f', '#5a2340'] },
      { id: 'midnight', name: 'Midnight', cost: 80, colors: ['#8c93a8', '#3c4358', '#151824'] },
    ] },
    { slot: 'rune-team', game: 'rune-rumble', title: 'Rune Rumble team colour', items: [
      { id: 'blue', name: 'Royal blue', cost: 0, colors: ['#4f8cff'] },
      { id: 'emerald', name: 'Emerald', cost: 40, colors: ['#3ccf8e'] },
      { id: 'violet', name: 'Violet', cost: 40, colors: ['#b07cff'] },
      { id: 'gold', name: 'Gold', cost: 80, colors: ['#ffc53d'] },
    ] },
    { slot: 'gem-sparkle', game: 'gem-mine', title: 'Gem Mine sparkles', items: [
      { id: 'classic', name: 'Classic', cost: 0, colors: ['#7fdbff', '#b388ff', '#9be37a', '#ffd54f'] },
      { id: 'fire', name: 'Fire', cost: 30, colors: ['#ff7043', '#ffb300', '#ff5252', '#ffe082'] },
      { id: 'ice', name: 'Ice', cost: 30, colors: ['#e1f5fe', '#81d4fa', '#4fc3f7', '#b3e5fc'] },
      { id: 'rainbow', name: 'Rainbow', cost: 60, colors: ['#ff5252', '#ffb300', '#ffee58', '#66bb6a', '#42a5f5', '#ab47bc'] },
    ] },
    { slot: 'nova-ship', game: 'nova-barrage', title: 'Nova Barrage ship', items: [
      { id: 'classic', name: 'Comet', cost: 0, colors: ['#3ef0ff', '#e8f6ff'] },
      { id: 'ember', name: 'Ember', cost: 30, colors: ['#ff7a45', '#ffe0c4'] },
      { id: 'jade', name: 'Jade', cost: 30, colors: ['#5cf2c0', '#e0fff4'] },
      { id: 'royal', name: 'Royal', cost: 60, colors: ['#ffd23f', '#fff4c4'] },
    ] },
  ];

  const tickets = () => load('tickets', 0);
  function addTickets(n) {
    if (n > 0) save('tickets', tickets() + n);
  }
  const owned = () => load('shop:owned', {});
  // The equipped item for a slot (falling back to the free one).
  function equipped(slot) {
    const group = SHOP.find(g => g.slot === slot);
    const id = load(`shop:${slot}`, null);
    return group?.items.find(i => i.id === id && (i.cost === 0 || owned()[`${slot}:${i.id}`])) || group?.items[0] || null;
  }
  // Buys (if needed) and equips. Returns false when there aren't enough tickets.
  function equip(slot, id) {
    const item = SHOP.find(g => g.slot === slot)?.items.find(i => i.id === id);
    if (!item) return false;
    const have = owned();
    if (item.cost && !have[`${slot}:${id}`]) {
      if (tickets() < item.cost) return false;
      save('tickets', tickets() - item.cost);
      have[`${slot}:${id}`] = Date.now();
      save('shop:owned', have);
    }
    save(`shop:${slot}`, id);
    return true;
  }

  // ---------- Daily challenges ----------
  // Three a day, the same for everyone (picked from the date): one score, one win, one general.

  const DAILY_REWARD = 5, DAILY_BONUS = 5;

  function dailyPool() {
    const games = (window.CATALOG || []).filter(g => !g.url && g.goals);
    const scores = games.map(g => ({ id: `score:${g.id}`, text: `Score ${g.goals[0].toLocaleString()} in ${g.title}`, game: g.id, min: g.goals[0] }));
    const wins = games.flatMap(g => (g.extras || []).filter(x => /-win$/.test(x.id) && !/online|realm/.test(x.id))
      .map(x => ({ id: `flag:${x.id}`, text: `${x.desc.replace(/\.$/, '')} in ${g.title}`, game: g.id, flag: x.id })));
    const general = [
      { id: 'plays:5', text: 'Finish 5 games', plays: 5 },
      { id: 'plays:10', text: 'Finish 10 games', plays: 10 },
      { id: 'variety:3', text: 'Play 3 different games', variety: 3 },
      { id: 'variety:5', text: 'Play 5 different games', variety: 5 },
      { id: 'flag:online-match', text: 'Finish an online match', flag: 'online-match' },
    ];
    return [scores, wins, general];
  }

  function daily() {
    const day = today();
    let d = load('daily', null);
    if (!d || d.day !== day) {
      let h = 2166136261;
      for (const c of day) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
      const tasks = dailyPool().map((pool, i) => pool.length ? pool[((h >>> 0) + i * 7919) % pool.length] : null).filter(Boolean);
      d = { day, tasks, done: [], plays: 0, games: [] };
      save('daily', d);
    }
    return d;
  }

  function dailyEvent({ flag: f, play, score }) {
    if (!window.CATALOG) return;
    const d = daily();
    if (play) {
      d.plays++;
      if (!d.games.includes(play)) d.games.push(play);
    }
    for (const t of d.tasks) {
      if (d.done.includes(t.id)) continue;
      const hit = (t.flag && t.flag === f) || (t.plays && d.plays >= t.plays) || (t.variety && d.games.length >= t.variety)
        || (t.min && score !== undefined && gameId === t.game && score >= t.min);
      if (!hit) continue;
      d.done.push(t.id);
      addTickets(DAILY_REWARD);
      toast('Daily challenge done', `${t.text} · +${DAILY_REWARD} tickets`);
      if (d.done.length === d.tasks.length) {
        addTickets(DAILY_BONUS);
        toast('All daily challenges done', `+${DAILY_BONUS} bonus tickets`);
      }
    }
    save('daily', d);
  }

  // Tiny synth for sound effects; no audio files needed.
  let audio = null;
  let muted = load('muted', false);
  function tone({ freq = 440, to = freq, dur = 0.1, type = 'square', vol = 0.05, delay = 0 } = {}) {
    if (muted) return;
    try {
      audio ||= new (window.AudioContext || window.webkitAudioContext)();
      const t = audio.currentTime + delay;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + dur);
    } catch {}
  }

  function wireMuteButton() {
    const btn = document.getElementById('mute');
    if (!btn) return;
    // Phones show only the icon (see .mute-label in arcade.css).
    const render = () => {
      btn.innerHTML = `<span aria-hidden="true">${muted ? '🔇' : '🔊'}</span><span class="mute-label">${muted ? 'Sound off' : 'Sound on'}</span>`;
      btn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
    };
    btn.addEventListener('click', () => {
      muted = !muted;
      save('muted', muted);
      render();
      btn.blur();
    });
    render();
  }
  document.addEventListener('DOMContentLoaded', wireMuteButton);

  // Groups a game's touch buttons into a left and a right half. Upright they still read as one row;
  // on a sideways phone each half becomes a stack at its edge of the screen, clear of the canvas.
  function splitTouchpad() {
    const pad = document.querySelector('.touchpad');
    if (!pad || pad.querySelector('.tp-side')) return;
    const buttons = [...pad.children];
    const cut = Math.floor(buttons.length / 2);
    for (const [part, side] of [[buttons.slice(0, cut), 'left'], [buttons.slice(cut), 'right']]) {
      const wrap = document.createElement('div');
      wrap.className = `tp-side tp-${side}`;
      wrap.append(...part);
      pad.appendChild(wrap);
    }
  }
  document.addEventListener('DOMContentLoaded', splitTouchpad);

  // ---------- Commands (moderator accounts only) ----------
  // The ` key (or the Cmd button) opens a command box on game pages. Using any command marks the
  // current run: it isn't saved as a best or posted anywhere, until the run ends with Arcade.finish.
  // Only local things change here; the database rules don't trust any of it.

  let tainted = false, scoreOverride = null, scoreSource = null;
  const isAdmin = () => (window.ARCADE_CONFIG?.admins || []).includes(profile().id);
  // versus.js hands over the game's live score so /win can end the run with it.
  const setScoreSource = fn => { scoreSource = fn; };
  const inOnlineMatch = () => (typeof Versus !== 'undefined' && Versus.active()) || (typeof Match !== 'undefined' && Match.mode === 'online') || (typeof Party !== 'undefined' && Party.active());

  const COMMANDS = {
    help: { args: '', desc: 'List the commands.', run: () => Object.entries(COMMANDS).map(([k, c]) => `/${k}${c.args ? ' ' + c.args : ''}: ${c.desc}`).join('\n') },
    tickets: { args: '<n>', desc: 'Add (or with a minus, remove) tickets.', run: ([n]) => {
      const k = Math.trunc(Number(n));
      if (!k) return 'Give a number, e.g. /tickets 50';
      save('tickets', Math.max(0, tickets() + k));
      return `Tickets: ${tickets().toLocaleString()}`;
    } },
    achievements: { args: '', desc: 'List this game\'s achievement ids.', run: () => achievementList().filter(a => a.game === gameId).map(a => `${a.id}${unlocked()[a.id] ? ' ✓' : ''}`).join('\n') || 'No achievements here.' },
    unlock: { args: '<id|all>', desc: 'Unlock an achievement, or all of this game\'s.', run: ([id]) => {
      const got = unlocked();
      const list = achievementList().filter(a => (id === 'all' ? a.game === gameId : a.id === id));
      if (!list.length) return 'No such achievement. Try /achievements';
      for (const a of list) got[a.id] ||= Date.now();
      save('achievements', got);
      return `Unlocked ${list.length}.`;
    } },
    score: { args: '<n>', desc: 'Set the score this run ends with.', run: ([n]) => {
      const k = Math.max(0, Math.floor(Number(n)));
      if (!Number.isFinite(k)) return 'Give a number, e.g. /score 5000';
      scoreOverride = k;
      return `This run will end with ${k.toLocaleString()}.`;
    } },
    win: { args: '', desc: 'End the run now (with /score, or the current score).', run: () => {
      if (!lastUi) return 'Nothing to end here.';
      const score = scoreOverride ?? Math.max(0, Math.round(scoreSource?.() || 0));
      finish(lastUi, { score, title: 'You win!', lines: ['Ended with /win.'], button: 'Restart', onAction: () => location.reload(), delay: 0 });
      return 'Run ended.';
    } },
  };

  function runCommand(line) {
    const [name, ...args] = line.trim().replace(/^\//, '').split(/\s+/);
    const cmd = COMMANDS[(name || '').toLowerCase()];
    if (!cmd) return `Unknown command. Try /help`;
    if (name !== 'help' && name !== 'achievements') {
      if (inOnlineMatch()) return 'Commands are off during online matches.';
      tainted = true;
      commandBadge();
    }
    return cmd.run(args);
  }

  let box = null, cmdBtn = null;
  function commandBadge() {
    cmdBtn?.classList.toggle('tainted', tainted);
    if (cmdBtn) cmdBtn.title = tainted ? 'A command was used: this run won\'t count' : 'Commands';
  }
  function toggleCommands() {
    if (!box) {
      box = document.createElement('div');
      box.className = 'cmd-box';
      box.innerHTML = `<pre class="cmd-out">Type /help. Any command keeps this run off the leaderboards.</pre>
        <input class="field" placeholder="/command" autocomplete="off" spellcheck="false" aria-label="Command">`;
      document.body.appendChild(box);
      const input = box.querySelector('input'), out = box.querySelector('.cmd-out');
      for (const type of ['keydown', 'keyup', 'keypress']) input.addEventListener(type, e => e.stopPropagation());
      input.addEventListener('keydown', e => {
        if (e.key === 'Escape' || e.key === '`') { e.preventDefault(); return toggleCommands(); }
        if (e.key !== 'Enter' || !input.value.trim()) return;
        out.textContent = String(runCommand(input.value));
        input.value = '';
      });
      box.hidden = true;
    }
    box.hidden = !box.hidden;
    if (!box.hidden) box.querySelector('input').focus();
  }
  document.addEventListener('DOMContentLoaded', () => {
    if (!gameId || !isAdmin()) return;
    const bar = document.getElementById('mute');
    if (bar) {
      cmdBtn = document.createElement('button');
      cmdBtn.type = 'button';
      cmdBtn.className = 'btn secondary cmd-btn';
      cmdBtn.textContent = 'Cmd';
      cmdBtn.addEventListener('click', () => { toggleCommands(); cmdBtn.blur(); });
      bar.parentElement.insertBefore(cmdBtn, bar);
      commandBadge();
    }
    window.addEventListener('keydown', e => {
      if (e.key !== '`' || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      e.preventDefault();
      toggleCommands();
    });
  });

  // ---------- Screen text ----------
  // Canvas pictures can't be read by screen readers or by AI agents driving the browser, so every
  // game page also keeps an invisible text copy of its canvas in #screen-text. A game can say what
  // is on screen with Arcade.describe; for the rest, the words drawn on the canvas are collected.
  // It isn't a live region, so screen readers don't announce every change.

  let describer = null, textBox = null, picked = null, grouped = false;

  // fn returns { lines, buttons }, or just the lines. A button is { label, x, y, w, h, press } in the
  // game's own canvas units (pass those as `size`, e.g. [900, 560]). It becomes a transparent button
  // over that spot, for tools that click by element. Real mouse clicks and Tab pass straight by it.
  // Without `press`, it does what a mouse click on the middle of that spot would do.
  // (Not opacity: 0, which those tools take to mean hidden.)
  // Only describe what a player can see: never a face-down card or an opponent's hand.
  function describe(canvas, size, fn) {
    describer = { canvas, size, fn };
    refreshText();
  }

  function screenTextBox() {
    if (textBox) return textBox;
    textBox = document.createElement('section');
    textBox.id = 'screen-text';
    textBox.setAttribute('aria-label', 'Game screen as text');
    // Styled here, not in arcade.css, so an old cached stylesheet can't leave it showing.
    textBox.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;margin:0;overflow:hidden;clip-path:inset(50%);white-space:pre;pointer-events:none';
    (document.querySelector('main') || document.body).appendChild(textBox);
    return textBox;
  }

  function setText(lines) {
    const text = lines.filter(Boolean).join('\n');
    if (screenTextBox().textContent !== text) textBox.textContent = text;
  }

  // Page position of the middle of a canvas-unit box, for tools that click by coordinates.
  function pagePoint(x, y, w = 0, h = 0) {
    const r = describer.canvas.getBoundingClientRect();
    return `(${Math.round(r.left + ((x + w / 2) / describer.size[0]) * r.width)}, ${Math.round(r.top + ((y + h / 2) / describer.size[1]) * r.height)})`;
  }

  // For evenly spaced boards: where the first square is and how far apart the rest are. x, y, w and h
  // are that square's box in canvas units.
  pagePoint.grid = (x, y, w, h, first = 'Column 1, row 1') => {
    const r = describer.canvas.getBoundingClientRect();
    const dx = (w / describer.size[0]) * r.width, dy = (h / describer.size[1]) * r.height;
    return `${first} is at page position ${pagePoint(x, y, w, h)}. Each square to the right adds ${+dx.toFixed(1)} to x, each square down adds ${+dy.toFixed(1)} to y.`;
  };

  function clickCanvas({ x, y, w, h }) {
    const c = describer.canvas, r = c.getBoundingClientRect();
    const at = {
      clientX: r.left + ((x + w / 2) / describer.size[0]) * r.width,
      clientY: r.top + ((y + h / 2) / describer.size[1]) * r.height,
      pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true,
    };
    c.setPointerCapture = () => {}; // capturing throws for a pointer that isn't really down
    try {
      for (const type of ['pointermove', 'pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(type, at));
    } finally { delete c.setPointerCapture; }
  }

  const hotspots = [];
  function setButtons(list) {
    const c = describer.canvas;
    const kx = c.offsetWidth / describer.size[0], ky = c.offsetHeight / describer.size[1];
    list.forEach((b, i) => {
      let el = hotspots[i];
      if (!el) {
        el = hotspots[i] = document.createElement('button');
        el.type = 'button';
        el.tabIndex = -1;
        el.className = 'screen-hotspot';
        el.addEventListener('click', () => { el.press(); refreshText(); });
        c.parentElement.appendChild(el);
      }
      el.press = b.press || (() => clickCanvas(b));
      if (el.getAttribute('aria-label') !== b.label) el.setAttribute('aria-label', b.label);
      const css = `position:absolute;appearance:none;background:none;color:transparent;border:0;outline:0;padding:0;margin:0;pointer-events:none;left:${Math.round(c.offsetLeft + b.x * kx)}px;top:${Math.round(c.offsetTop + b.y * ky)}px;width:${Math.round(b.w * kx)}px;height:${Math.round(b.h * ky)}px`;
      if (el.css !== css) el.style.cssText = el.css = css;
    });
    while (hotspots.length > list.length) hotspots.pop().remove();
  }

  function refreshText() {
    if (!describer) return;
    const out = describer.fn(pagePoint) || [];
    setText(out.lines || out);
    const covered = document.getElementById('overlay')?.hidden === false;
    setButtons(covered ? [] : out.buttons || []);
  }

  // Collecting: twice a second, note every fillText on a visible canvas for one frame.
  if (gameId) {
    let waiting = false;
    const proto = CanvasRenderingContext2D.prototype, fillText = proto.fillText;
    proto.fillText = function (str, x, y, ...rest) {
      if (picked && this.canvas.isConnected && this.globalAlpha > 0.05) notePick(this, String(str), x, y);
      return fillText.call(this, str, x, y, ...rest);
    };
    setInterval(() => {
      if (describer) return refreshText();
      if (document.hidden || waiting) return; // a slow frame can outlast the timer
      waiting = true;
      requestAnimationFrame(() => {
        picked = [];
        requestAnimationFrame(() => {
          const items = picked;
          picked = null;
          waiting = false;
          setText(pickedLines(items));
        });
      });
    }, 500);
  }

  function notePick(ctx, str, x, y) {
    if (grouped || !str.trim()) return;
    const m = ctx.getTransform(), c = ctx.canvas, r = c.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const px = r.left + ((m.a * x + m.c * y + m.e) / c.width) * r.width;
    const py = r.top + ((m.b * x + m.d * y + m.f) / c.height) * r.height;
    if (px < r.left - 40 || px > r.right + 40 || py < r.top - 10 || py > r.bottom + 10) return;
    // Text is often drawn twice, once as its own shadow.
    if (picked.some(p => p.str === str && Math.abs(p.x - px) < 6 && Math.abs(p.y - py) < 6)) return;
    picked.push({ str, x: Math.round(px), y: Math.round(py) });
  }

  // Reading order: rows from top to bottom, each left to right.
  function pickedLines(items) {
    if (!items.length) return [];
    items.sort((a, b) => a.y - b.y || a.x - b.x);
    const rows = [];
    for (const it of items.slice(0, 250)) {
      const row = rows[rows.length - 1];
      if (row && it.y - row[0].y < 8) row.push(it); else rows.push([it]);
    }
    return ['Text drawn on the game screen, with page positions:',
      ...rows.map(r => r.sort((a, b) => a.x - b.x).map(p => `${p.str.trim()} (${p.x}, ${p.y})`).join(' | '))];
  }

  // For things drawn from several pieces of text, like a playing card: notes `label` once in place
  // of whatever fn draws.
  function drawAs(ctx, label, x, y, fn) {
    if (!picked) return fn();
    if (ctx.canvas.isConnected) notePick(ctx, label, x, y);
    grouped = true;
    try { return fn(); } finally { grouped = false; }
  }

  const rand = (a, b) => a + Math.random() * (b - a);
  const randInt = (a, b) => Math.floor(rand(a, b + 1));
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  document.addEventListener('DOMContentLoaded', checkAchievements);

  return {
    load, save, getBest, submitScore, setupCanvas, makeLayer, describe, drawAs, DIRS, VEC, onSwipe, onBlur, overlay, tone, rand, randInt, pick,
    gameId, profile, setName, randomName, randomId, onSave, stats, flag, achievementList, unlocked, finish, countPlay, toast,
    SHOP, tickets, addTickets, equipped, equip, owned, daily, DAILY_REWARD, DAILY_BONUS,
    isAdmin, setScoreSource, commandUsed: () => tainted,
    // For games with no game-over screen (open worlds, sandboxes): counts a running score toward
    // today's score challenge.
    dailyScore: score => { if (!tainted) dailyEvent({ score }); },
  };
})();
