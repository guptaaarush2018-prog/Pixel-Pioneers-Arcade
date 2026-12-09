/* Online features over the Firebase Realtime Database REST API: plain fetch() for reads and
   writes, EventSource for live updates. No SDK, and the site itself stays fully static. */
const Online = (() => {
  const base = (window.ARCADE_CONFIG?.firebaseUrl || '').trim().replace(/\/+$/, '');
  const enabled = !!base;
  const TIMESTAMP = { '.sv': 'timestamp' };

  const url = (path, query = '') => `${base}/${path}.json${query}`;
  const q = params => '?' + Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

  // Sends one request, signed with the player's account token when there is one.
  async function send(method, path, body, query = '', options = {}, token = null) {
    if (!enabled) throw new Error('Online is not configured');
    if (token) query += (query ? '&' : '?') + 'auth=' + encodeURIComponent(token);
    const res = await fetch(url(path, query), {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      ...options,
    });
    if (!res.ok) {
      const err = new Error(`${method} ${path} failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }
  // Everything else waits for the account to be ready, so writes go out under the right id.
  const request = async (method, path, body, query, options) => send(method, path, body, query, options, await Auth.ready());
  const get = (path, query) => request('GET', path, undefined, query);
  const put = (path, body) => request('PUT', path, body);
  const patch = (path, body, options) => request('PATCH', path, body, '', options);
  const post = (path, body) => request('POST', path, body);
  const remove = (path, options) => request('DELETE', path, undefined, '', options);

  // ---------- Accounts (Firebase Authentication over REST) ----------
  //
  // Every player gets a guest account on their first visit, with nothing to fill in. The database
  // rules only let an account write its own entries, so nobody can post as someone else. Adding an
  // email and password ("saving" the account) keeps the same account, backs progress up to
  // profiles/<id>, and lets the player log back in from any browser.
  const Auth = (() => {
    const apiKey = (window.ARCADE_CONFIG?.firebaseApiKey || '').trim();
    const on = enabled && !!apiKey;
    const ID = 'https://identitytoolkit.googleapis.com/v1/accounts:';
    const KEY = 'auth', ACCOUNT = 'account', SYNC = 'sync';
    const PRIVATE = k => k === KEY || k === ACCOUNT || k === SYNC || k === 'board-sync' || k.startsWith('ghost:');
    let state = on ? Arcade.load(KEY, null) : null; // { uid, token, refresh, exp, email }
    let pending = null, started = false, chain = Promise.resolve(), persisted = !!state;

    const MESSAGES = {
      EMAIL_EXISTS: 'That email already has an account. Log in instead.',
      INVALID_LOGIN_CREDENTIALS: 'Wrong email or password.',
      INVALID_PASSWORD: 'Wrong email or password.',
      EMAIL_NOT_FOUND: 'Wrong email or password.',
      INVALID_EMAIL: 'That doesn\'t look like an email address.',
      MISSING_PASSWORD: 'Type a password.',
      WEAK_PASSWORD: 'Use a password with at least 6 characters.',
      TOO_MANY_ATTEMPTS_TRY_LATER: 'Too many tries. Wait a few minutes and try again.',
      USER_DISABLED: 'This account has been switched off.',
      OPERATION_NOT_ALLOWED: 'Accounts aren\'t switched on for this arcade yet.',
    };
    const message = e => MESSAGES[e?.code] || 'Couldn\'t reach the server. Check your connection.';

    async function call(endpoint, body, form = false) {
      let res;
      try {
        res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
          body: form ? new URLSearchParams(body) : JSON.stringify(body),
        });
      } catch {
        throw Object.assign(new Error('offline'), { code: 'NETWORK' });
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = String(data.error?.message || 'NETWORK').split(/[ :]/)[0];
        throw Object.assign(new Error(code), { code, detail: data.error?.message || '' });
      }
      return data;
    }

    // Sign-in and refresh replies name the same things differently.
    function keep(d, email = state?.email || '') {
      state = {
        uid: d.localId || d.user_id,
        token: d.idToken || d.id_token,
        refresh: d.refreshToken || d.refresh_token,
        exp: Date.now() + (Number(d.expiresIn || d.expires_in || 3600) - 120) * 1000,
        email: d.email || email,
      };
      Arcade.save(KEY, state);
      persisted = Arcade.load(KEY, null)?.uid === state.uid;
    }

    // Tabs opened together mustn't each make their own guest account.
    const locked = fn => (navigator.locks ? navigator.locks.request('ppa-auth', fn) : fn());

    async function signIn() {
      await locked(async () => {
        state = Arcade.load(KEY, null);
        if (state?.token && Date.now() < state.exp) return;
        if (state?.refresh) {
          try {
            keep(await call(`https://securetoken.googleapis.com/v1/token?key=${apiKey}`, { grant_type: 'refresh_token', refresh_token: state.refresh }, true));
            return;
          } catch (e) {
            if (e.code === 'NETWORK') throw e;
            // The account is gone (or switched off): carry on as a new guest.
          }
        }
        keep(await call(ID + 'signUp?key=' + apiKey, { returnSecureToken: true }));
      });
      // From here on this browser plays as the account. The old id stays on as the friend code.
      const p = Arcade.profile();
      if (p.id !== state.uid) Arcade.save('profile', { ...p, id: state.uid });
      return state.token;
    }

    // Another tab logged out or into a different account. This tab's sign-in is stale and its
    // localStorage now belongs to someone else, so it must not write anything as the old account
    // (it once overwrote a saved account's name and backup with a fresh guest's). Reload instead.
    // Only when storage works: if the sign-in couldn't be stored, it would look switched forever.
    const switched = () => persisted && !!state && Arcade.load(KEY, null)?.uid !== state.uid;
    let reloading = false;
    const reloadStale = () => {
      if (reloading) return;
      reloading = true;
      location.reload();
    };

    // A valid token, or null when accounts are off or the server can't be reached.
    function token() {
      if (!on) return Promise.resolve(null);
      if (switched()) {
        reloadStale();
        return Promise.resolve(null);
      }
      if (state?.token && Date.now() < state.exp) return Promise.resolve(state.token);
      return (pending ||= signIn().catch(() => null).finally(() => { pending = null; }));
    }
    const raw = async (method, path, body, query) => send(method, path, body, query, {}, await token());
    const enqueue = fn => (chain = chain.then(fn).catch(() => {}));

    async function ready() {
      if (!on) return null;
      if (!(await token())) return null;
      if (!started) {
        started = true;
        enqueue(setup);
      }
      await chain;
      return token();
    }

    // ---------- One-time setup per account ----------

    const account = () => {
      const a = Arcade.load(ACCOUNT, {});
      return a.uid === state?.uid ? a : { uid: state?.uid };
    };
    const note = changes => Arcade.save(ACCOUNT, { ...account(), ...changes });
    // Anything stored at all: worth looking for old leaderboard entries to bring over.
    const hasData = () => Object.keys(localStorage).some(k => k.startsWith('ppa:') && !['profile', KEY, ACCOUNT, SYNC].includes(k.slice(4)));
    // Progress a player would miss if logging in replaced it.
    const hasProgress = () => Arcade.stats().totalPlays > 0 || Arcade.tickets() > 0;

    async function setup() {
      if (state.email && (await pullNewer())) return;
      await publishName();
      await claimCode();
      window.dispatchEvent(new Event('arcade:account'));
      await moveOld();
    }

    // Names are unique (names/<name> points at its owner), so nobody can take on someone else's.
    async function publishName() {
      if (switched()) return;
      const p = Arcade.profile();
      const before = account().name;
      if (before === p.name) return;
      let name = p.name;
      for (let tries = 0; tries < 6; tries++) {
        const update = { [`names/${name}`]: p.id, [`profiles/${p.id}/name`]: name };
        if (before && before !== name) update[`names/${before}`] = null;
        try {
          await raw('PATCH', '', update);
          break;
        } catch (e) {
          if (e.status !== 401 && e.status !== 403) throw e;
          const owner = await raw('GET', `names/${name}`);
          if (!owner || owner === p.id || tries === 5) throw e;
          name = Arcade.randomName();
        }
      }
      note({ name });
      if (name !== p.name) {
        Arcade.save('profile', { ...Arcade.profile(), name });
        Arcade.toast('New player name', `Someone else is ${p.name}, so you're now ${name}.`);
      }
    }

    // codes/<friend code> points at the account. Claiming your old id also brings over the
    // leaderboard entries and Kingdom you had under it.
    async function claimCode() {
      if (account().code) return;
      const p = Arcade.profile();
      let code = p.code;
      const owner = await raw('GET', `codes/${code}`);
      if (owner && owner !== p.id) {
        do code = Arcade.randomId(); while (await raw('GET', `codes/${code}`));
      }
      if (owner !== p.id) await raw('PUT', `codes/${code}`, p.id);
      if (code !== p.code) Arcade.save('profile', { ...Arcade.profile(), code });
      note({ code: true });
    }

    // Brings over what this browser posted under its old id. Kept apart from claiming the code so
    // it runs again on a later visit if it was cut short.
    async function moveOld() {
      const p = Arcade.profile();
      const tries = account().moveTries || 0;
      if (account().moved || !account().code || tries >= 3) return;
      note({ moveTries: tries + 1 });
      if (p.code !== p.id && hasData() && (await raw('GET', `codes/${p.code}`)) === p.id) await moveFrom(p.code, p.id, p.name);
      note({ moved: true });
    }

    async function moveFrom(old, uid, name) {
      // Every board the arcade knows about, plus any others the database lists.
      const listed = await raw('GET', 'scores', undefined, '?shallow=true').catch(() => null);
      const boards = [...new Set([...(window.CATALOG || []).filter(g => !g.url).map(g => g.id), ...Object.keys(listed || {})])];
      await Promise.all(boards.map(async board => {
        const e = await raw('GET', `scores/${board}/${old}`).catch(() => null);
        if (!e || typeof e.score !== 'number') return;
        // The rules turn this down when the account already has a higher score, which is fine.
        await raw('PUT', `scores/${board}/${uid}`, { name, score: e.score, t: e.t }).catch(() => {});
        // Only drop the old entry once the account really holds that score, or it would be lost.
        const now = await raw('GET', `scores/${board}/${uid}`).catch(() => null);
        if (now && now.score >= e.score) await raw('DELETE', `scores/${board}/${old}`);
      }));
      const k = await raw('GET', `kingdoms/${old}`).catch(() => null);
      if (k) {
        await raw('PUT', `kingdoms/${uid}`, { ...k, name, t: TIMESTAMP }).catch(() => {});
        await raw('DELETE', `kingdoms/${old}`).catch(() => {});
      }
    }

    // ---------- Backing up progress (saved accounts only) ----------

    function snapshot() {
      const out = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith('ppa:') && !PRIVATE(k.slice(4))) out[k.slice(4)] = localStorage.getItem(k);
      }
      return JSON.stringify(out);
    }

    // Replaces this browser's progress with the account's, keeping the higher of each best score.
    function apply(json, t) {
      const remote = JSON.parse(json || '{}');
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith('ppa:') || PRIVATE(k.slice(4))) continue;
        const key = k.slice(4);
        if (key.startsWith('best:') && remote[key] !== undefined) remote[key] = String(Math.max(+remote[key] || 0, +localStorage.getItem(k) || 0));
        else if (key.startsWith('best:')) continue;
        localStorage.removeItem(k);
      }
      for (const [k, v] of Object.entries(remote)) localStorage.setItem('ppa:' + k, v);
      localStorage.setItem('ppa:' + SYNC, JSON.stringify(t));
    }

    async function upload() {
      if (!state?.email || switched()) return;
      const t = Date.now();
      await raw('PATCH', `profiles/${state.uid}`, { save: snapshot(), saveT: t });
      Arcade.save(SYNC, t);
    }

    // Played on another device since? Take that progress, then reload so the page shows it.
    async function pullNewer() {
      const t = await raw('GET', `profiles/${state.uid}/saveT`);
      if (!t || t <= Arcade.load(SYNC, 0)) return false;
      apply(await raw('GET', `profiles/${state.uid}/save`), t);
      try { sessionStorage.setItem('ppa:synced', '1'); } catch {}
      location.reload();
      return true;
    }

    let uploadTimer = null;
    if (on) {
      // storage only fires for changes made by other tabs.
      window.addEventListener('storage', e => {
        if ((e.key === null || e.key === 'ppa:' + KEY) && switched()) reloadStale();
      });
      Arcade.onSave(key => {
        if (switched()) return reloadStale();
        if (key === 'profile' && started) enqueue(publishName);
        if (!state?.email || PRIVATE(key)) return;
        clearTimeout(uploadTimer);
        uploadTimer = setTimeout(() => enqueue(upload), 8000);
      });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && uploadTimer) {
          clearTimeout(uploadTimer);
          uploadTimer = null;
          enqueue(upload);
        }
      });
      try {
        if (sessionStorage.getItem('ppa:synced')) {
          sessionStorage.removeItem('ppa:synced');
          setTimeout(() => Arcade.toast('Progress synced', 'Picked up where you left off on your other device.'), 500);
        }
      } catch {}
    }

    // ---------- What the Profile page offers ----------

    // Guest -> saved account: same id, same progress, now with an email and password.
    async function register(email, password) {
      try {
        const idToken = await token();
        if (!idToken) throw Object.assign(new Error('offline'), { code: 'NETWORK' });
        // accounts:update can't link an email while email enumeration protection is on, but
        // accounts:signUp with the guest's token is the supported way and keeps the same id.
        keep(await call(ID + 'signUp?key=' + apiKey, { idToken, email, password, returnSecureToken: true }), email);
        await enqueue(upload);
        return '';
      } catch (e) {
        return message(e);
      }
    }

    // Swaps this browser over to an existing account and its saved progress.
    async function logIn(email, password) {
      try {
        const d = await call(ID + 'signInWithPassword?key=' + apiKey, { email, password, returnSecureToken: true });
        const [save, t] = await Promise.all([
          send('GET', `profiles/${d.localId}/save`, undefined, '', {}, d.idToken),
          send('GET', `profiles/${d.localId}/saveT`, undefined, '', {}, d.idToken),
        ]);
        clearTimeout(uploadTimer);
        apply(save, t || 0);
        if (!save) Arcade.save('profile', { ...Arcade.profile(), id: d.localId });
        keep(d, email);
        location.reload();
        return '';
      } catch (e) {
        return message(e);
      }
    }

    async function resetPassword(email) {
      try {
        await call(ID + 'sendOobCode?key=' + apiKey, { requestType: 'PASSWORD_RESET', email });
        return '';
      } catch (e) {
        return message(e);
      }
    }

    // Backs everything up, then clears this browser back to a brand-new guest.
    async function logOut() {
      clearTimeout(uploadTimer);
      await enqueue(upload);
      for (const k of Object.keys(localStorage)) if (k.startsWith('ppa:')) localStorage.removeItem(k);
      location.reload();
    }

    return {
      on, ready, register, logIn, logOut, resetPassword, hasProgress,
      email: () => state?.email || '',
    };
  })();

  const escape = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

  // ---------- Leaderboards ----------

  async function top(game, n = 10) {
    const data = await get(`scores/${game}`, q({ orderBy: '"score"', limitToLast: n }));
    return Object.entries(data || {})
      .map(([id, v]) => ({ id, name: v.name, score: v.score, t: v.t }))
      .sort((a, b) => b.score - a.score);
  }

  // Keep in step with the cap in database.rules.json (scores/$game/$player).
  const MAX_SCORE = 1e15;
  const boardScore = s => Math.min(MAX_SCORE - 1, Math.max(0, Math.floor(Number(s) || 0)));

  // game -> the score the board is known to hold for this account. Only filled in once the server
  // has said so, so a post that fails (offline, still signing in, turned down) is tried again later.
  let book = null;
  function known(id) {
    if (!book || book.id !== id) {
      const b = Arcade.load('board-sync', null);
      book = b && b.id === id ? b : { id, games: {} };
    }
    return book.games;
  }
  function remember(id, game, score) {
    known(id)[game] = score;
    Arcade.save('board-sync', book);
  }

  // Makes sure the board has this account's best score for `game`. Resolves true once it does.
  // One request at a time per game, so a game-over report and a timed post can't race.
  const syncing = {};
  // Boards the game server writes after checking every payout (arcade-ledger.js on the relay).
  // The browser never posts these; the database rules refuse it anyway.
  const SERVER_SCORED = new Set(['getaway-city']);
  function syncBest(game, options = {}) {
    if (!enabled || SERVER_SCORED.has(game)) return Promise.resolve(false);
    const run = () => syncNow(game, options).catch(() => false);
    return (syncing[game] = (syncing[game] || Promise.resolve()).then(run, run));
  }
  async function syncNow(game, options) {
    await Auth.ready();
    const me = Arcade.profile(); // read after sign-in, so it's the account id and current name
    const best = boardScore(Arcade.getBest(game));
    const games = known(me.id);
    if (best <= 0 || games[game] >= best) return true;
    const there = async () => {
      const v = await get(`scores/${game}/${me.id}`);
      return v && typeof v.score === 'number' ? v.score : 0;
    };
    // First time this browser checks a game for this account: look before writing.
    if (!(game in games)) {
      const now = await there();
      if (now >= best) { remember(me.id, game, now); return true; }
    }
    try {
      await request('PUT', `scores/${game}/${me.id}`, { name: me.name, score: best, t: TIMESTAMP }, '', options);
    } catch {
      // The rules only take improvements, so a refusal can mean the board already has this score
      // (say, from another device). Anything else is retried on a later visit.
      const now = await there().catch(() => 0);
      if (now < best) return false;
    }
    remember(me.id, game, best);
    return true;
  }

  // Posts the player's best, then returns the top 100 and the player's rank in it.
  async function reportScore(game) {
    await syncBest(game);
    const me = Arcade.profile();
    const list = await top(game, 100);
    const i = list.findIndex(r => r.id === me.id);
    if (i >= 0) nudge();
    return { list, rank: i >= 0 ? i + 1 : null };
  }

  // Games that never reach a game-over screen (the idle and tycoon ones) only save a new best as
  // they go. Those are posted too: at most once a minute, and when the page is left.
  const due = new Set();
  let postTimer = null;
  const isBoard = game => (window.CATALOG || []).some(g => g.id === game && !g.url);
  function postBests(options = {}) {
    clearTimeout(postTimer);
    postTimer = null;
    for (const game of due) syncBest(game, options);
    due.clear();
  }
  function postSoon(game) {
    if (!isBoard(game)) return;
    due.add(game);
    postTimer ||= setTimeout(postBests, 60000);
  }
  // Any best the board is missing (a post that failed before, or one lost when guest ids became
  // accounts) goes up on the next visit to any page, one game at a time.
  async function healBoards() {
    await Auth.ready();
    const games = known(Arcade.profile().id);
    for (const g of (window.CATALOG || []).filter(g => !g.url)) {
      const best = boardScore(Arcade.getBest(g.id));
      if (best > 0 && !(games[g.id] >= best)) await syncBest(g.id);
    }
  }
  if (enabled) {
    Arcade.onSave(key => { if (key.startsWith('best:')) postSoon(key.slice(5)); });
    window.addEventListener('pagehide', () => postBests({ keepalive: true }));
    setTimeout(() => healBoards().catch(() => {}), 3000);
  }

  // You and your friends on one board, best first. Empty when none of your friends have a score.
  async function friendsBoard(game) {
    if (typeof Friends === 'undefined') return [];
    const me = Arcade.profile().id;
    const ids = [me, ...Friends.all().map(f => f.id)];
    const rows = await Promise.all(ids.map(id => get(`scores/${game}/${id}`).then(v => (v && typeof v.score === 'number' ? { id, name: v.name, score: v.score, t: v.t } : null)).catch(() => null)));
    const list = rows.filter(Boolean).sort((a, b) => b.score - a.score);
    return list.some(r => r.id !== me) ? list : [];
  }

  function renderFriends(list) {
    if (!list.length) return '';
    const me = Arcade.profile().id;
    return `<p class="board-title">Friends</p><ol class="board-list">${list.slice(0, 5).map((r, i) => `
      <li class="${r.id === me ? 'me' : ''}">
        <span class="rank">${i + 1}</span><span class="name">${escape(r.id === me ? r.name : Friends.display(r.id, r.name))}</span><b>${Number(r.score).toLocaleString()}</b>
      </li>`).join('')}</ol>`;
  }

  // Friends who went past one of your best scores in the last week, newest first. Looks at the
  // games you've played most, and is remembered for ten minutes so the hub doesn't keep asking.
  async function passedBy() {
    if (typeof Friends === 'undefined' || !Friends.all().length) return [];
    try {
      const c = JSON.parse(sessionStorage.getItem('ppa:passed') || 'null');
      if (c && Date.now() - c.t < 600000) return c.items.filter(i => Friends.get(i.id) && i.score > Arcade.getBest(i.game));
    } catch {}
    const time = Arcade.stats().time || {};
    const games = (window.CATALOG || []).filter(g => !g.url && Arcade.getBest(g.id) > 0)
      .sort((a, b) => (time[b.id] || 0) - (time[a.id] || 0)).slice(0, 8);
    const since = Date.now() - 7 * 86400000;
    const items = [];
    await Promise.all(games.map(async g => {
      const mine = Arcade.getBest(g.id);
      for (const r of await top(g.id, 100).catch(() => [])) {
        if (Friends.get(r.id) && r.score > mine && r.t > since) items.push({ game: g.id, title: g.title, id: r.id, name: r.name, score: r.score, mine, t: r.t });
      }
    }));
    items.sort((a, b) => b.t - a.t);
    try { sessionStorage.setItem('ppa:passed', JSON.stringify({ t: Date.now(), items })); } catch {}
    return items;
  }

  // On a leaderboard but still a guest? Every few days, suggest saving the account.
  function nudge() {
    if (!Auth.on || Auth.email() || Date.now() - Arcade.load('nudged', 0) < 3 * 86400000) return;
    Arcade.save('nudged', Date.now());
    Arcade.toast('Save your account', 'Add your email on the Profile page so this score is never lost.');
  }

  function renderBoard(list, rank) {
    const me = Arcade.profile().id;
    if (!list.length) return '<p class="board-note">No scores yet. Be the first!</p>';
    const rows = list.map((r, i) => `
      <li class="${r.id === me ? 'me' : ''}">
        <span class="rank">${i + 1}</span><span class="name">${escape(typeof Friends === 'undefined' ? r.name : Friends.display(r.id, r.name))}</span><b>${Number(r.score).toLocaleString()}</b>
      </li>`).join('');
    const note = rank ? `<p class="board-note">You're #${rank} worldwide</p>` : '';
    return `<p class="board-title">Global leaderboard</p><ol class="board-list">${rows}</ol>${note}`;
  }

  // ---------- Presence ----------

  function heartbeat(where) {
    if (!enabled) return;
    const beat = () => Auth.ready().then(() => put(`presence/${Arcade.profile().id}`, { at: where, name: Arcade.profile().name, t: TIMESTAMP })).catch(() => {});
    beat();
    setInterval(() => { if (!document.hidden) beat(); }, 30000);
  }

  // Players seen in the last 90 seconds, grouped by where they are.
  async function whoIsOnline() {
    const data = await get('presence', q({ orderBy: '"t"', startAt: Date.now() - 90000 }));
    const byGame = {};
    for (const v of Object.values(data || {})) byGame[v.at] = (byGame[v.at] || 0) + 1;
    return { total: Object.keys(data || {}).length, byGame };
  }

  // ---------- Live data ----------

  // Keeps a local copy of `path` (optionally narrowed by a query) in sync and calls onChange(data) on every update.
  function subscribe(path, onChange, query = '') {
    let root = null;
    const set = (p, value) => {
      const parts = p.split('/').filter(Boolean);
      if (!parts.length) { root = value; return; }
      if (root === null || typeof root !== 'object') root = {};
      let node = root;
      for (const part of parts.slice(0, -1)) {
        if (node[part] === null || typeof node[part] !== 'object') node[part] = {};
        node = node[part];
      }
      const last = parts[parts.length - 1];
      if (value === null) delete node[last];
      else node[last] = value;
    };
    const source = new EventSource(url(path, query));
    source.addEventListener('put', e => {
      const { path: p, data } = JSON.parse(e.data);
      set(p, data);
      onChange(root);
    });
    source.addEventListener('patch', e => {
      const { path: p, data } = JSON.parse(e.data);
      for (const [k, v] of Object.entries(data)) set(`${p.replace(/\/$/, '')}/${k}`, v);
      onChange(root);
    });
    return () => source.close();
  }

  // ---------- Lobby (players waiting in public matchmaking) ----------

  // relay.js lists a player here while they wait in a public queue room, so others can join
  // them straight from the Lobby page. Private rooms are never listed.
  // These read the profile after sign-in, so they go out under the account id and current name.
  const listWaiting = async (game, room, label) => {
    await Auth.ready();
    return put(`lobby/${Arcade.profile().id}`, { game, room, label, name: Arcade.profile().name, t: TIMESTAMP });
  };
  const unlistWaiting = async options => {
    await Auth.ready();
    return remove(`lobby/${Arcade.profile().id}`, options);
  };

  // Entries refresh every 20 seconds, so anything older than 45 seconds has gone stale.
  async function waiting(game = null) {
    const data = await get('lobby', q({ orderBy: '"t"', startAt: Date.now() - 45000 }));
    const me = Arcade.profile().id;
    return Object.entries(data || {})
      .filter(([id, v]) => id !== me && (!game || v.game === game))
      .map(([id, v]) => ({ id, ...v }))
      .sort((a, b) => a.t - b.t);
  }

  // ---------- Ghosts (racing) ----------

  const getGhost = track => get(`ghosts/${track}`);
  const saveGhost = async (track, time, frames) => {
    await Auth.ready();
    return put(`ghosts/${track}`, { name: Arcade.profile().name, time, frames, t: TIMESTAMP });
  };

  async function updateFriendCodes() {
    if (typeof Friends === 'undefined' || Date.now() - Arcade.load('friends:checked', 0) < 3600000) return;
    Arcade.save('friends:checked', Date.now());
    const old = new Set([...Friends.all(), ...Friends.recent()].map(f => f.id).filter(id => id.length <= 12));
    for (const id of old) {
      const uid = await get(`codes/${id}`).catch(() => null);
      if (typeof uid === 'string') Friends.rekey(id, uid);
    }
  }

  if (enabled) heartbeat(Arcade.gameId || 'hub');
  if (Auth.on) Auth.ready().then(updateFriendCodes);

  return {
    enabled, Auth, TIMESTAMP, get, put, patch, post, remove, escape, top, reportScore, renderBoard, friendsBoard, renderFriends, passedBy,
    whoIsOnline, subscribe, listWaiting, unlistWaiting, waiting, getGhost, saveGhost,
  };
})();
