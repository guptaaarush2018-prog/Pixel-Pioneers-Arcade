/* Mod page: chat reports, recent chat, muted players, leaderboards (with a scan for scores over
   their ceiling), the anticheat log and a database cleaner, for the accounts in ARCADE_CONFIG.admins.
   The database rules list the same accounts, so for anyone else every action here is refused. */
(async () => {
  const page = document.getElementById('page');
  const esc = Online.escape;
  const DAY = 86400000, FOREVER = 8.64e15;

  if (!Online.enabled) return void (page.innerHTML = '<div class="page-head"><h1>Mod</h1><p>Online features are off.</p></div>');
  await Online.Auth.ready();
  if (!Arcade.isAdmin()) {
    page.innerHTML = '<div class="page-head"><h1>Mod</h1><p>This page is for the arcade\'s moderators.</p></div>';
    return;
  }

  page.innerHTML = `
    <div class="page-head">
      <h1>Mod</h1>
      <p>Reported chat messages, recent chat, muted players and the leaderboards. Chat messages clear themselves after a day.</p>
    </div>
    <section class="box"><div class="section-head"><h2>Reports</h2><button class="btn secondary" type="button" data-refresh>Refresh</button></div><div id="reports"></div></section>
    <section class="box"><div class="section-head"><h2>Muted players</h2></div><div id="bans"></div></section>
    <section class="box"><div class="section-head"><h2>Recent chat</h2></div><div id="chat"></div></section>
    <section class="box"><div class="section-head"><h2>Leaderboards</h2></div>
      <p class="board-note">Look through any board and delete scores that can't be real. A score over the board's ceiling is marked: the rules refuse those now, so it got in before the ceilings were published. There is no undo.</p>
      <div class="row"><select id="board-pick"></select><button class="btn secondary" type="button" data-scan>Scan every board</button></div>
      <div id="scores"></div></section>
    <section class="box"><div class="section-head"><h2>Anticheat log</h2><button class="btn secondary" type="button" data-cheat-refresh>Refresh</button></div>
      <p class="board-note">Getaway City scores are checked payout by payout on the game server. When a payout can't happen in the game, the server wipes that player's score and logs it here.</p>
      <div id="cheatlog"></div></section>
    <section class="box"><div class="section-head"><h2>Database</h2></div>
      <p class="board-note">Remove hacked or junk entries. Open a collection, then delete one entry or a whole group. There is no undo.</p>
      <div id="db"></div></section>`;

  const when = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const names = {}; // id -> name, from whatever this page has seen
  const banButtons = id => `
    <button class="btn secondary" type="button" data-ban="${esc(id)}" data-for="${DAY}">Mute 1 day</button>
    <button class="btn secondary" type="button" data-ban="${esc(id)}" data-for="${7 * DAY}">Mute 7 days</button>
    <button class="btn secondary" type="button" data-ban="${esc(id)}" data-for="${FOREVER}">Chat off</button>`;

  async function act(fn, el) {
    el.disabled = true;
    try {
      await fn();
      load();
    } catch {
      el.disabled = false;
      Arcade.toast('Mod', 'That didn\'t go through. Did you publish the latest database rules?');
    }
  }

  function wire(root) {
    root.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => act(() => Promise.all([
      Online.remove(`chat/${b.dataset.del}`), Online.remove(`reports/${b.dataset.del}`)]), b)));
    root.querySelectorAll('[data-dismiss]').forEach(b => b.addEventListener('click', () => act(() => Online.remove(`reports/${b.dataset.dismiss}`), b)));
    root.querySelectorAll('[data-ban]').forEach(b => b.addEventListener('click', () => {
      const span = +b.dataset.for;
      act(() => Online.put(`chatban/${b.dataset.ban}`, span >= FOREVER ? FOREVER : Date.now() + span), b);
    }));
    root.querySelectorAll('[data-unban]').forEach(b => b.addEventListener('click', () => act(() => Online.remove(`chatban/${b.dataset.unban}`), b)));
  }

  async function load() {
    const [reports, bans, chat] = await Promise.all([
      Online.get('reports').catch(() => null),
      Online.get('chatban').catch(() => null),
      Online.get('chat', `?orderBy=${encodeURIComponent('"t"')}&limitToLast=60`).catch(() => null),
    ]);
    for (const m of Object.values(chat || {})) if (m?.id) names[m.id] = m.name;

    // Reports, one row per message, most-reported first.
    const rows = Object.entries(reports || {}).map(([key, by]) => {
      const list = Object.values(by || {});
      const first = list[0] || {};
      if (first.id) names[first.id] = first.name;
      return { key, count: list.length, id: first.id, name: first.name, text: first.text, t: Math.max(...list.map(r => r.t || 0)), live: !!chat?.[key] };
    }).sort((a, b) => b.count - a.count || b.t - a.t);
    const rep = document.getElementById('reports');
    rep.innerHTML = rows.length ? `<ul class="mod-list">${rows.map(r => `
      <li><span class="mod-meta"><b>${esc(r.name || '?')}</b> · reported ${r.count}× · last ${when(r.t)}${r.live ? '' : ' · already gone from chat'}</span>
        <p class="mod-text">${esc(r.text || '')}</p>
        <div class="row">
          <button class="btn" type="button" data-del="${esc(r.key)}">Delete message</button>
          <button class="btn secondary" type="button" data-dismiss="${esc(r.key)}">Dismiss</button>
          ${r.id ? banButtons(r.id) : ''}
        </div></li>`).join('')}</ul>` : '<p class="board-note">No reports. All quiet.</p>';
    wire(rep);

    // Mutes still in force; expired ones are tidied away.
    const now = Date.now();
    const live = Object.entries(bans || {}).filter(([id, until]) => {
      if (until > now) return true;
      Online.remove(`chatban/${id}`).catch(() => {});
      return false;
    });
    const ban = document.getElementById('bans');
    ban.innerHTML = live.length ? `<ul class="mod-list">${live.map(([id, until]) => `
      <li><span class="mod-meta"><b>${esc(names[id] || id)}</b> · ${until >= FOREVER ? 'chat off' : `until ${when(until)}`}</span>
        <div class="row" style="margin-top:6px"><button class="btn secondary" type="button" data-unban="${esc(id)}">Unmute</button></div></li>`).join('')}</ul>`
      : '<p class="board-note">Nobody is muted.</p>';
    wire(ban);

    // Recent chat, newest first, unfiltered so you see what was actually sent.
    const msgs = Object.entries(chat || {}).map(([key, m]) => ({ key, ...m })).sort((a, b) => b.t - a.t);
    const box = document.getElementById('chat');
    box.innerHTML = msgs.length ? `<ul class="mod-list">${msgs.map(m => `
      <li><span class="mod-meta"><b>${esc(m.name)}</b> · ${when(m.t)}${Filter.display(m.text, 140) === null ? ' · hidden by the filter' : ''}</span>
        <p class="mod-text">${esc(m.text)}</p>
        <div class="row"><button class="btn secondary" type="button" data-del="${esc(m.key)}">Delete</button>${m.id === Arcade.profile().id ? '' : banButtons(m.id)}</div></li>`).join('')}</ul>`
      : '<p class="board-note">No chat in the last day.</p>';
    wire(box);
  }

  // ---------- Leaderboards ----------
  // Every board: the catalog's games, their extra boards, and whatever else the database holds
  // (Pocket Racer's lap boards). Ceilings come from the same file the rules are built from.
  const caps = await fetch('tools/anticheat/caps.json', { cache: 'no-store' }).then(r => r.json()).catch(() => null);
  const ceilingOf = game => {
    if (!caps) return Infinity;
    const c = caps.games[game] || Object.entries(caps.prefixes).find(([p]) => game.startsWith(p))?.[1] || caps.default;
    return c.server ? Infinity : c.max;
  };
  const titles = Object.fromEntries((window.CATALOG || []).filter(g => !g.url).map(g => [g.id, g.title]));
  const boardList = Object.keys(await Online.get('scores', '?shallow=true').catch(() => ({})) || {}).sort((a, b) => (titles[a] || a).localeCompare(titles[b] || b));
  const pick = document.getElementById('board-pick');
  pick.innerHTML = boardList.map(id => `<option value="${esc(id)}">${esc(titles[id] || id)}</option>`).join('');
  pick.value = boardList.includes('getaway-city') ? 'getaway-city' : boardList[0] || '';
  const fmt = n => Number(n).toLocaleString();

  // Two clicks to delete: the first arms the button.
  function armed(b) {
    if (b.dataset.armed) return true;
    b.dataset.armed = '1';
    b.textContent = 'Click again to confirm';
    return false;
  }
  async function wipeEverywhere(id) {
    // Every board this player is on. Deleting where they have nothing is harmless.
    await Promise.all(boardList.map(g => Online.remove(`scores/${g}/${id}`)));
  }
  function scoreRow(game, r, cap) {
    const over = r.score > cap;
    return `<li><div class="row"><span style="flex:1;overflow-wrap:anywhere"><b>${esc(r.name || '?')}</b> · ${esc(titles[game] || game)} · <b${over ? ' style="color:#ff8a80"' : ''}>${fmt(r.score)}</b>${over ? ` · over the ceiling (${fmt(cap)})` : ''}${r.t ? ` · ${when(r.t)}` : ''}</span>
      <button class="btn" type="button" data-wipe-score="${esc(game)}/${esc(r.id)}">Delete</button>
      <button class="btn secondary" type="button" data-wipe-all="${esc(r.id)}" title="Remove this player from every leaderboard">Delete everywhere</button></div></li>`;
  }
  function wireScores(root, again) {
    root.querySelectorAll('[data-wipe-score]').forEach(b => b.addEventListener('click', () => armed(b) && act(() => Online.remove(`scores/${b.dataset.wipeScore}`).then(again), b)));
    root.querySelectorAll('[data-wipe-all]').forEach(b => b.addEventListener('click', () => armed(b) && act(() => wipeEverywhere(b.dataset.wipeAll).then(again), b)));
  }
  async function showBoard() {
    const box = document.getElementById('scores'), game = pick.value;
    if (!game) return void (box.innerHTML = '<p class="board-note">No boards yet.</p>');
    const list = await Online.top(game, 100).catch(() => null);
    const cap = ceilingOf(game);
    box.innerHTML = !list ? '<p class="board-note">Couldn\'t read that board.</p>' : list.length
      ? `<ul class="mod-list">${list.map(r => scoreRow(game, r, cap)).join('')}</ul>` : '<p class="board-note">Nobody on this board yet.</p>';
    wireScores(box, showBoard);
  }
  async function scan() {
    // Every score over its board's ceiling, across the whole arcade.
    const box = document.getElementById('scores');
    box.innerHTML = '<p class="board-note">Scanning…</p>';
    const all = await Online.get('scores').catch(() => null);
    const found = [];
    for (const [game, rows] of Object.entries(all || {})) {
      const cap = ceilingOf(game);
      for (const [id, v] of Object.entries(rows || {})) if (v && v.score > cap) found.push({ game, cap, r: { id, name: v.name, score: v.score, t: v.t } });
    }
    found.sort((a, b) => b.r.score / b.cap - a.r.score / a.cap);
    box.innerHTML = `<p class="board-note">${found.length ? `${found.length} score${found.length > 1 ? 's' : ''} over the ceiling.` : 'Every score is under its ceiling.'} <button class="btn secondary" type="button" data-back>Back to the board</button></p>
      ${found.length ? `<ul class="mod-list">${found.map(f => scoreRow(f.game, f.r, f.cap)).join('')}</ul>` : ''}`;
    box.querySelector('[data-back]').addEventListener('click', showBoard);
    wireScores(box, scan);
  }
  pick.addEventListener('change', showBoard);
  page.querySelector('[data-scan]').addEventListener('click', scan);
  showBoard();

  // ---------- Anticheat log ----------
  async function showCheats() {
    const box = document.getElementById('cheatlog');
    const log = await Online.get('cheatlog', `?orderBy=${encodeURIComponent('"$key"')}&limitToLast=100`).catch(() => undefined);
    if (log === undefined) return void (box.innerHTML = '<p class="board-note">Couldn\'t read the log. Did you publish the latest database rules?</p>');
    const rows = Object.entries(log || {}).map(([key, v]) => ({ key, ...v })).sort((a, b) => (b.t || 0) - (a.t || 0));
    box.innerHTML = rows.length ? `<ul class="mod-list">${rows.map(r => `
      <li><span class="mod-meta"><b>${esc(r.name || r.uid || '?')}</b> · ${esc(titles[r.game] || r.game || '')} · ${fmt(r.score || 0)} wiped · ${r.t ? when(r.t) : ''}</span>
        <p class="mod-text">${esc(r.reason || '')}</p>
        <div class="row"><button class="btn secondary" type="button" data-clear-cheat="${esc(r.key)}">Dismiss</button>
          ${r.uid ? `<button class="btn secondary" type="button" data-wipe-all="${esc(r.uid)}">Delete all their scores</button>` : ''}</div></li>`).join('')}</ul>`
      : '<p class="board-note">Nothing caught yet.</p>';
    box.querySelectorAll('[data-clear-cheat]').forEach(b => b.addEventListener('click', () => act(() => Online.remove(`cheatlog/${b.dataset.clearCheat}`).then(showCheats), b)));
    wireScores(box, showCheats);
  }
  page.querySelector('[data-cheat-refresh]').addEventListener('click', showCheats);
  showCheats();

  // ---------- Database cleaner ----------
  // Reads keys only (shallow), so opening a big collection stays cheap. The rules allow admins to
  // delete, never to write, so nothing here can forge an entry.
  const COLLECTIONS = ['scores', 'profiles', 'names', 'codes', 'ghosts', 'pghosts', 'kingdoms', 'kinbox', 'invites', 'lobby', 'presence', 'chat', 'chatban', 'reports', 'oddball', 'trainrec', 'ledger', 'cheatlog'];
  let at = [];                      // where we are: ['scores', 'getaway-city']
  const url = parts => parts.map(encodeURIComponent).join('/');

  async function browse() {
    const box = document.getElementById('db');
    const crumbs = `<div class="row"><button class="btn secondary" type="button" data-up="0">All collections</button>${at.map((k, i) => `<button class="btn secondary" type="button" data-up="${i + 1}">${esc(k)}</button>`).join('')}</div>`;
    let value = null, failed = false;
    if (at.length) {
      try { value = await Online.get(url(at), '?shallow=true'); } catch { failed = true; }
    }
    const isGroup = value && typeof value === 'object';
    const keys = at.length ? (isGroup ? Object.keys(value).sort() : []) : COLLECTIONS;
    const shown = keys.slice(0, 200);
    box.innerHTML = crumbs + (failed ? '<p class="board-note">Couldn\'t read that. Did you publish the latest database rules?</p>'
      : at.length && !isGroup ? `<p class="mod-text">${value === null ? 'Nothing here.' : esc(String(value).slice(0, 500))}</p>`
      : `<ul class="mod-list">${shown.map(k => `<li><div class="row"><b style="flex:1;overflow-wrap:anywhere">${esc(k)}</b>
          <button class="btn secondary" type="button" data-open="${esc(k)}">Open</button>
          ${at.length ? `<button class="btn" type="button" data-wipe="${esc(k)}">Delete</button>` : ''}</div></li>`).join('')}</ul>${keys.length > shown.length ? `<p class="board-note">Showing 200 of ${keys.length}.</p>` : ''}`);
    box.querySelectorAll('[data-up]').forEach(b => b.addEventListener('click', () => { at = at.slice(0, +b.dataset.up); browse(); }));
    box.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => { at = [...at, b.dataset.open]; browse(); }));
    // Two clicks to delete: the first arms the button.
    box.querySelectorAll('[data-wipe]').forEach(b => b.addEventListener('click', async () => {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Click again to delete'; return; }
      b.disabled = true;
      try {
        await Online.remove(url([...at, b.dataset.wipe]));
        browse();
      } catch {
        b.disabled = false;
        Arcade.toast('Mod', 'That didn\'t go through. Did you publish the latest database rules?');
      }
    }));
  }
  browse();

  page.querySelector('[data-refresh]').addEventListener('click', load);
  load();
  setInterval(() => { if (!document.hidden) load(); }, 30000);
})();
