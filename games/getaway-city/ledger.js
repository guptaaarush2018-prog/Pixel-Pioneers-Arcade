/* Getaway City's leaderboard score is checked on the game server (arcade-ledger.js in the
   Stickman Battles repo), because it's lifetime earnings and a browser can be made to say anything.
   This streams every payout to the server as it happens; the server checks it against what that
   heist, job or chapter can really pay, adds it to the player's verified total, and writes the
   board itself. Payouts made while the server can't be reached simply don't count toward the board
   (the save still keeps them), so nothing is ever queued up and replayed later.

   GCLedger.start(() => ({ world, story, side })) once the save is loaded (read again at every
   (re)connect, so the server always holds the save's progress as it is now); GCLedger.earn(src, n, world, k)
   for each payout; GCLedger.status() → 'off' | 'connecting' | 'live' | 'offline'. */
const GCLedger = (() => {
  const base = (window.ARCADE_CONFIG?.relayUrl || '').trim().replace(/\/+$/, '');
  const can = !!base && 'WebSocket' in window && typeof Online !== 'undefined' && Online.enabled;
  let ws = null, live = false, status = can ? 'connecting' : 'off', claim = null, total = null, tries = 0, onWiped = null;

  async function connect() {
    if (!can || !claim) return;
    status = 'connecting';
    const token = await Online.Auth.ready().catch(() => null);
    if (!token) { status = 'offline'; return retry(); }
    const sock = ws = new WebSocket(base.replace(/^http/, 'ws') + '/socket.io/?EIO=4&transport=websocket');
    const emit = (ev, data) => { if (sock.readyState === 1) sock.send('42' + JSON.stringify([ev, data])); };
    sock.onmessage = e => {
      const m = String(e.data);
      if (m === '2') return sock.send('3');
      if (m[0] === '0') return sock.send('40');
      if (m.startsWith('40')) return emit('gl:hello', { game: 'getaway-city', uid: Arcade.profile().id, token, ...claim() });
      if (!m.startsWith('42')) return;
      let ev, d;
      try { [ev, d] = JSON.parse(m.slice(2)); } catch { return; }
      if (ev === 'gl:ok' || ev === 'gl:total') { live = true; status = 'live'; tries = 0; total = d?.total ?? total; }
      else if (ev === 'gl:wiped') { total = 0; onWiped?.(String(d?.reason || '')); }
      else if (ev === 'gl:replaced') { live = false; status = 'offline'; ws = null; try { sock.close(); } catch {} }
      else if (ev === 'gl:fail') { live = false; status = 'offline'; }
    };
    sock.onclose = () => {
      if (ws !== sock) return;
      live = false; ws = null;
      if (status !== 'off') status = 'offline';
      retry();
    };
  }
  function retry() {
    // Back off: 5 s, 10 s, 20 s… up to two minutes. A reconnect sends a fresh hello, so the
    // server picks up the save's progress as it is now.
    const wait = Math.min(120, 5 * 2 ** Math.min(5, tries++)) * 1000;
    setTimeout(() => { if (!ws && status !== 'off') connect(); }, wait);
  }

  return {
    start(read, opts = {}) {
      onWiped = opts.wiped || null;
      claim = () => { const c = read(); return { world: String(c.world || 'city'), story: c.story | 0, side: c.side | 0 }; };
      if (can && !ws) connect();
    },
    earn(src, n, world, k) {
      if (!live || !ws || ws.readyState !== 1) {
        // A chapter finished before the server said hello back: reconnect, so the next hello
        // carries the new chapter count and the server doesn't fall a chapter behind.
        if ((src === 'story' || src === 'side') && ws) try { ws.close(); } catch {}
        return;
      }
      ws.send('42' + JSON.stringify(['gl:earn', { src, n: Math.round(n), w: world, k }]));
    },
    status: () => status,
    total: () => total,
  };
})();
