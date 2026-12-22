/* Party rooms: online rounds for 2 to 10 players (public-lobby.js underneath), for games where
   everybody plays the same round together: prop hunt, brawls, races, draw-and-guess.

   A room is either a public lobby (strangers, a countdown starts the round once two people are
   in) or a private room with a 4-letter code (the host presses Start). Between rounds everyone
   sits in the waiting room; the host's browser (the lobby authority) starts each round, picks the
   seed and the roster, fills empty seats with bots, and sends the results. Players who arrive
   mid-round wait for the next one. If the host leaves, the next player becomes host, and a round
   under way carries on (onHost tells the game to take over the shared world).

     const party = Party.create({
       ui, title,                 the game's overlay and name
       max: 8, min: 2,            seats; humans needed for a public countdown (host can always start)
       bots: n => count,          optional: bots to add for n humans (default none)
       botNames: [...],           optional
       queue: () => '',           optional: separate public lobbies per mode/map
       options: { html, wire, label },  optional: host-only controls in a private room (map
                                  picker…); wire(el, say) calls say(text) to tell the room; label()
                                  is that text for people who join later
       startData: roster => ({}), optional: host's choices sent with the round (roster includes bots)
       onStart(match),            a round begins: { id, seed, roster: [{ slot, name, bot }], data, me }
       onState(slot, s), onWorld(w), onEvent(from, type, data),
       onLeft(slot, name),        someone left (the game drops their player)
       onHost(),                  this browser just became host during a round
       onEnd(results), onRoom()   optional: a round's results are up; back in the waiting room
       onExit(error) })           back to the game's own menu (left, or the connection dropped)
     party.html() / party.wire(panel)   "Play online" buttons for a menu panel
     party.state(s)  party.world(w)  party.send(type, data, to)
     party.end({ title, rows: [{ name, text, win }] })   host only: the round is over
     party.leave()   party.on   party.isHost   party.host   party.me   party.names   party.match   party.inRound
     Party.invite()  the ?party=CODE in the URL (taken off it), if any; party.autoJoin() joins that
                     room, or opens it if nobody has yet (a friend challenge) */
const Party = (() => {
  const esc = s => (typeof Online !== 'undefined' ? Online.escape(s) : String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`));
  const enabled = () => typeof PublicLobby !== 'undefined' && PublicLobby.enabled;
  const COUNTDOWN = 15000, RESULTS = 12000;
  const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const DEFAULT_BOTS = ['Pip', 'Zuzu', 'Moxie', 'Bolt', 'Nova', 'Fizz', 'Rook', 'Tango', 'Wren', 'Juno'];

  function invite() {
    const p = new URLSearchParams(location.search);
    const code = (p.get('party') || '').toUpperCase();
    if (!code) return null;
    p.delete('party');
    history.replaceState(null, '', location.pathname + (p.toString() ? '?' + p : ''));
    return /^[A-Z]{4}$/.test(code) ? code : null;
  }

  const all = [];
  function create(o) {
    const min = o.min || 2;
    let lobby = null, token = 0;
    // phase: 'room' (waiting), 'play', 'results', 'joining' (asked the host what's going on)
    let phase = 'room', match = null, results = null, countAt = 0, timer = null, roundId = 0, error = '';

    const humans = () => (lobby ? lobby.names.size : 0);
    const isHost = () => !!lobby && lobby.isAuthority;

    function html(heading = '') {
      if (!enabled()) return '';
      return `${heading ? `<p class="muted-note" style="margin:10px 0 4px">${heading}</p>` : ''}
        <div class="menu">
          <button class="btn secondary" type="button" data-party="public">Play online <small style="font-weight:400;opacity:.8">· public room</small></button>
          <div class="row">
            <button class="btn secondary" type="button" data-party="create">Create room</button>
            <input class="field" data-party-code maxlength="4" placeholder="CODE" autocomplete="off" aria-label="Room code">
            <button class="btn secondary" type="button" data-party="join">Join</button>
          </div>
        </div>
        ${error ? `<p class="error">${esc(error)}</p>` : ''}`.replace(/$/, () => { error = ''; return ''; });
    }

    function wire(panel) {
      if (!enabled() || !panel) return;
      const code = panel.querySelector('[data-party-code]');
      panel.querySelectorAll('[data-party]').forEach(b => b.addEventListener('click', () => connect(b.dataset.party, code?.value || '')));
      code?.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') connect('join', code.value); });
    }

    async function connect(how, code = '') {
      leave(false);
      error = '';
      const my = ++token;
      const cancel = () => { token++; leave(false); o.onExit?.(); };
      o.ui.show({ title: 'Connecting…', html: typeof Relay !== 'undefined' ? Relay.CONNECTING : '', button: 'Cancel', onAction: cancel, onRender: p => Relay?.ticker?.(p) });
      code = String(code || '').trim().toUpperCase();
      if ((how === 'join' || how === 'link') && !/^[A-Z]{4}$/.test(code)) return fail('Room codes are 4 letters.');
      const handlers = {
        color: o.color,
        queue: how === 'public' ? (o.queue?.() || '') : '',
        max: o.max,
        onWelcome: () => {},
        onJoined: d => {
          if (isHost() && lobby?.code && o.options?.label) lobby.send('p:opts', { label: o.options.label() }, d.slot);
          if (phase === 'room') roomPanel();
          o.onJoined?.(d);
        },
        onLeft: d => {
          o.onLeft?.(d.slot, d.name);
          if (phase === 'room') { if (countAt && humans() < min) stopCount(); roomPanel(); }
        },
        onAuthority: () => {
          if (!isHost()) return;
          if (phase === 'play') { lobby.lock(true); o.onHost?.(); }
          else if (phase === 'results' || phase === 'joining') toRoom();
          else roomPanel();
        },
        onState: (slot, s) => o.onState?.(slot, s),
        onWorld: w => o.onWorld?.(w),
        onEvent: (from, type, data) => {
          if (type.startsWith('p:')) return partyEvent(from, type, data);
          o.onEvent?.(from, type, data);
        },
        onClosed: () => { if (lobby) { lobby = null; stopTimers(); o.onExit?.('Lost the connection to the game server.'); } },
      };
      try {
        let l = null;
        if (how === 'link') {
          // A challenge link: both players head to the same code, so whoever is first opens it.
          for (let i = 0; i < 3 && !l; i++) {
            try { l = await PublicLobby.join(Arcade.gameId, { ...handlers, room: code }); }
            catch (e) {
              if (e.message !== 'No room with that code.') throw e;
              try { l = await PublicLobby.join(Arcade.gameId, { ...handlers, room: code, create: true }); }
              catch (e2) { if (e2.message !== 'taken') throw e2; }
            }
          }
          if (!l) throw new Error("Couldn't open that room.");
        } else if (how === 'create') {
          for (let i = 0; i < 6 && !l; i++) {
            const c = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
            try { l = await PublicLobby.join(Arcade.gameId, { ...handlers, room: c, create: true }); }
            catch (e) { if (e.message !== 'taken') throw e; }
          }
          if (!l) throw new Error("Couldn't create a room. Try again.");
        } else {
          l = await PublicLobby.join(Arcade.gameId, how === 'join' ? { ...handlers, room: code } : handlers);
        }
        if (my !== token) return l.leave();
        lobby = l;
      } catch (e) {
        if (my === token) fail(e.message || "Couldn't join.");
        return;
      }
      phase = 'room'; match = null; results = null;
      if (isHost()) roomPanel();
      else {
        phase = 'joining';
        o.ui.show({ title: 'Joining…', html: '<p>Saying hi to the room…</p>', button: 'Leave', onAction: () => leave() });
        lobby.send('p:hi', 1, 'auth');
      }
    }

    function fail(msg) {
      error = msg;
      o.onExit?.(msg);
    }

    // ---------- Host → everyone ----------

    function partyEvent(from, type, d) {
      if (!lobby) return;
      if (type === 'p:hi') {
        if (!isHost()) return;
        const left = phase === 'room' && countAt ? countAt - performance.now() : 0;
        lobby.send('p:sync', { phase, match, results, count: left > 0 ? left : 0 }, from);
        return;
      }
      if (from !== lobby.authority) return;
      if (type === 'p:sync') {
        if (phase !== 'joining') return;
        match = d?.match || null;
        results = d?.results || null;
        if (d?.phase === 'play' && match) { phase = 'play'; latePanel(); }
        else if (d?.phase === 'results' && results) showResults(results);
        else { phase = 'room'; countAt = d?.count ? performance.now() + d.count : 0; roomPanel(); }
      } else if (type === 'p:count') {
        if (phase !== 'room' && phase !== 'joining') return;
        phase = 'room';
        countAt = d ? performance.now() + d : 0;
        roomPanel();
      } else if (type === 'p:start') {
        begin(d);
      } else if (type === 'p:end') {
        if (phase === 'play' || phase === 'joining') showResults(d);
      } else if (type === 'p:room') {
        if (phase !== 'play') toRoom();
      } else if (type === 'p:opts') {
        roomOpts = d;
        if (phase === 'room') roomPanel();
      }
    }
    let roomOpts = null;

    function begin(m) {
      if (!m || !Array.isArray(m.roster)) return;
      stopTimers();
      phase = 'play';
      match = { ...m, me: lobby.slot };
      o.onStart(match);
    }

    // ---------- Waiting room ----------

    function stopCount() {
      countAt = 0;
      if (isHost()) lobby.send('p:count', 0);
    }
    function stopTimers() { clearTimeout(timer); timer = null; countAt = 0; }

    function roomPanel() {
      if (!lobby || phase !== 'room') return;
      const host = isHost();
      const code = lobby.code;
      const seats = lobby.max || o.max || 8;
      const names = [...lobby.names.entries()].sort((a, b) => a[0] - b[0]);
      const nBots = o.bots ? Math.max(0, Math.min(seats - names.length, o.bots(names.length))) : 0;
      // Public lobbies start on their own once enough people are in.
      if (host && !code && !countAt && names.length >= min) {
        countAt = performance.now() + COUNTDOWN;
        lobby.send('p:count', COUNTDOWN);
      }
      if (host && countAt && names.length < min && !code) stopCount();
      clearTimeout(timer);
      timer = null;
      if (countAt) {
        const left = countAt - performance.now();
        if (left <= 0 && host) return start();
        timer = setTimeout(roomPanel, Math.min(1000, Math.max(50, left % 1000 || 1000)));
      }
      const secs = countAt ? Math.max(0, Math.ceil((countAt - performance.now()) / 1000)) : 0;
      const who = names.map(([slot, name]) => `<li><span class="dot"></span><span class="who"><b>${esc(name)}${slot === lobby.slot ? ' (you)' : ''}</b><span>${slot === lobby.authority ? 'Host' : 'Ready'}</span></span></li>`).join('');
      const botRow = nBots ? `<li style="opacity:.6"><span class="who"><b>+ ${nBots} bot${nBots > 1 ? 's' : ''}</b><span>fill the empty seats</span></span></li>` : '';
      const status = code
        ? (host ? (names.length < 2 ? 'Share the code with your friends, then press Start.' : 'Press Start when everyone is in.') : 'Waiting for the host to start.')
        : countAt ? `Starting in ${secs}s…` : `Waiting for players (${names.length}/${min} to start)…`;
      o.ui.show({
        title: code ? `Room ${code}` : (o.title ? `${o.title} · Public room` : 'Public room'),
        html: `${code ? `<p class="code">${code}</p>` : ''}
          <p class="muted-note" style="margin-top:0">${names.length}/${seats} players · ${esc(status)}</p>
          <ul class="waiting-list" style="max-height:210px;overflow:auto;margin:8px 0">${who}${botRow}</ul>
          ${host && code && o.options ? `<div data-party-opts>${o.options.html()}</div>` : (roomOpts?.label ? `<p class="muted-note">${esc(roomOpts.label)}</p>` : '')}
          <div class="menu" style="margin-top:8px">
            ${host ? `<button class="btn" type="button" data-party-start>${names.length < 2 && !nBots ? 'Start solo' : 'Start'}</button>` : ''}
            ${code ? `<button class="btn secondary" type="button" data-party-copy>Copy invite link</button>` : ''}
            <button class="btn secondary" type="button" data-party-leave>Leave room</button>
          </div>`,
        button: null,
        onRender: p => {
          p.querySelector('[data-party-start]')?.addEventListener('click', start);
          p.querySelector('[data-party-leave]').addEventListener('click', () => leave());
          p.querySelector('[data-party-copy]')?.addEventListener('click', e => {
            const url = `${location.origin}${location.pathname}?party=${code}`;
            navigator.clipboard?.writeText(url).then(() => { e.target.textContent = 'Link copied!'; }).catch(() => { e.target.textContent = url; });
          });
          if (host && code && o.options) o.options.wire(p.querySelector('[data-party-opts]'), label => {
            lobby.send('p:opts', { label });
          });
        },
      });
    }

    function latePanel() {
      o.ui.show({
        title: 'Round in progress',
        html: "<p>A round is already under way. You'll be in the next one.</p>",
        button: 'Leave room',
        onAction: () => leave(),
      });
    }

    function start() {
      if (!isHost() || phase !== 'room') return;
      stopTimers();
      const seats = lobby.max || o.max || 8;
      const roster = [...lobby.names.entries()].sort((a, b) => a[0] - b[0]).map(([slot, name]) => ({ slot, name }));
      const nBots = o.bots ? Math.max(0, Math.min(seats - roster.length, o.bots(roster.length))) : 0;
      const pool = (o.botNames || DEFAULT_BOTS).slice();
      for (let i = 0; i < nBots; i++) roster.push({ slot: 100 + i, name: pool[i % pool.length] + (i >= pool.length ? ' ' + (i + 1) : ''), bot: true });
      const m = { id: ++roundId + Math.floor(Math.random() * 1e6) * 100, seed: Math.floor(Math.random() * 2 ** 31), roster, data: o.startData?.(roster) ?? null };
      if (!lobby.code) lobby.lock(true);
      lobby.send('p:start', m);
      begin(m);
    }

    // ---------- Results ----------

    function end(res) {
      if (!isHost() || phase !== 'play') return;
      lobby.send('p:end', res);
      showResults(res);
    }

    function showResults(res) {
      phase = 'results';
      results = res;
      o.onEnd?.(res);
      const host = isHost();
      const at = performance.now() + RESULTS;
      const rows = (res?.rows || []).map((r, i) => `<li><span class="who"><b>${i + 1}. ${esc(r.name)}</b><span>${esc(r.text || '')}</span></span>${r.win ? '<span>🏆</span>' : ''}</li>`).join('');
      const draw = () => {
        if (phase !== 'results' || !lobby) return;
        const left = Math.max(0, Math.ceil((at - performance.now()) / 1000));
        o.ui.show({
          title: res?.title || 'Round over',
          html: `${res?.line ? `<p>${esc(res.line)}</p>` : ''}<ul class="waiting-list" style="max-height:240px;overflow:auto;margin:8px 0">${rows}</ul>
            <p class="muted-note">Back to the room in ${left}s</p>
            <div class="menu"><button class="btn secondary" type="button" data-party-leave>Leave room</button></div>`,
          button: host ? 'Back to room now' : null,
          onAction: () => backToRoom(),
          onRender: p => p.querySelector('[data-party-leave]').addEventListener('click', () => leave()),
        });
        if (left <= 0) { if (isHost()) backToRoom(); return; }
        clearTimeout(timer);
        timer = setTimeout(draw, 1000);
      };
      draw();
    }

    function backToRoom() {
      if (!isHost() || !lobby) return;
      lobby.send('p:room', 1);
      toRoom();
    }

    function toRoom() {
      stopTimers();
      phase = 'room';
      match = null;
      results = null;
      if (isHost() && !lobby.code) lobby.lock(false);
      o.onRoom?.();
      roomPanel();
    }

    function leave(back = true) {
      stopTimers();
      if (lobby) { const l = lobby; lobby = null; l.leave(); }
      phase = 'room'; match = null; results = null; roomOpts = null;
      if (back) o.onExit?.();
    }

    const api = {
      html, wire, connect, leave, end,
      // A ?party=CODE link: join that room straight away. Returns true if it did.
      autoJoin() { const c = invite(); if (c && enabled()) { connect('link', c); return true; } return false; },
      takeError() { const e = error; error = ''; return e; },
      state: s => lobby?.state(s),
      world: w => lobby?.world(w),
      send: (type, data, to) => lobby?.send(type, data, to),
      get on() { return !!lobby; },
      get isHost() { return isHost(); },
      get host() { return lobby ? lobby.authority : -1; },
      get me() { return lobby ? lobby.slot : -1; },
      get names() { return lobby ? lobby.names : new Map(); },
      get match() { return match; },
      get inRound() { return !!lobby && phase === 'play'; },
      get code() { return lobby?.code || ''; },
      enabled,
    };
    all.push(api);
    return api;
  }

  // True while this page is in an online room (commands are off then, as in other online matches).
  const active = () => all.some(p => p.on);

  return { create, invite, enabled, active };
})();
