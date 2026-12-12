/* Doodle Duel: one player draws a word, the others guess it. The drawer picks one of three
   words and has 80 seconds; letters of the word show up as hints along the way. A right guess
   scores for the guesser and the artist: more the faster it comes. Play in an online room of up
   to 10 (party.js; strokes are sent live as they're drawn, everyone takes a turn drawing) or pass
   one device back and forth for six rounds. */
(() => {
  const ID = 'doodle-duel';
  const CW = 800, CH = 500, ROUNDS = 6, TIME = 80;
  const COLORS = ['#1b1b2a', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa', '#6d4c41', '#ff80ab', '#ffffff'];
  const SIZES = [3, 7, 14, 26];
  const $ = id => document.getElementById(id);
  const overlayEl = $('overlay');
  const ui = Arcade.overlay(overlayEl);
  const canvas = $('game'), paper = $('paper');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = CW * dpr; canvas.height = CH * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const norm = s => String(s).toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  const W = window.DOODLE_WORDS;

  // m: the match. players[i] = { name, score }; me = my index (both in a local game: -1).
  let peek = false;
  let m = null, strokes = [], cur = null, color = COLORS[0], size = SIZES[1], eraser = false, tick = null;

  // ---------- Drawing ----------

  function redraw() {
    ctx.fillStyle = '#fffdf7';
    ctx.fillRect(0, 0, CW, CH);
    for (const s of strokes) drawStroke(s, 0);
  }
  function drawStroke(s, from) {
    ctx.strokeStyle = s.c;
    ctx.lineWidth = s.w;
    const p = s.p;
    if (p.length <= 2) { ctx.fillStyle = s.c; ctx.beginPath(); ctx.arc(p[0], p[1], s.w / 2, 0, Math.PI * 2); ctx.fill(); return; }
    ctx.beginPath();
    const k = Math.max(0, from - 2);
    ctx.moveTo(p[k], p[k + 1]);
    for (let i = k + 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.stroke();
  }

  const iDraw = () => m && m.phase === 'draw' && (m.local || m.drawer === m.me);
  const toCanvas = e => { const r = canvas.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * CW / r.width), Math.round((e.clientY - r.top) * CH / r.height)]; };
  canvas.addEventListener('pointerdown', e => {
    if (!iDraw()) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    const [x, y] = toCanvas(e);
    cur = { c: eraser ? '#fffdf7' : color, w: eraser ? size * 2 : size, p: [x, y] };
    strokes.push(cur);
    drawStroke(cur, 0);
    cur.sent = 0;
  });
  canvas.addEventListener('pointermove', e => {
    if (!cur) return;
    const [x, y] = toCanvas(e), p = cur.p;
    if (Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) < 2) return;
    p.push(x, y);
    drawStroke(cur, p.length - 4);
  });
  const endStroke = () => { if (cur) { flush(); cur = null; } };
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  // Online, new points go out in small batches.
  function flush() {
    if (!m || m.local || !cur) return;
    const p = cur.p;
    if (cur.sent >= p.length) return;
    party.send('st', { i: strokes.indexOf(cur), c: cur.c, w: cur.w, p: p.slice(cur.sent) });
    cur.sent = p.length;
  }
  setInterval(flush, 60);

  function undo() {
    if (!iDraw() || !strokes.length) return;
    strokes.pop(); cur = null; redraw();
    if (!m.local) party.send('undo', { n: strokes.length });
  }
  function clearAll() {
    if (!iDraw()) return;
    strokes = []; cur = null; redraw();
    if (!m.local) party.send('clear', {});
  }

  function buildTools() {
    const t = $('tools');
    t.innerHTML = COLORS.map(c => `<button type="button" data-c="${c}" style="background:${c};${c === '#ffffff' ? 'border-color:#ccc' : ''}" title="Colour"></button>`).join('')
      + SIZES.map(s => `<button type="button" class="size" data-s="${s}" title="Brush size"><i style="width:${Math.min(20, s)}px;height:${Math.min(20, s)}px"></i></button>`).join('')
      + '<button type="button" class="wide" data-er>Eraser</button><button type="button" class="wide" data-undo>Undo (Z)</button><button type="button" class="wide" data-clear>Clear</button>';
    const mark = () => {
      t.querySelectorAll('[data-c]').forEach(b => b.classList.toggle('on', !eraser && b.dataset.c === color));
      t.querySelectorAll('[data-s]').forEach(b => b.classList.toggle('on', +b.dataset.s === size));
      t.querySelector('[data-er]').classList.toggle('on', eraser);
    };
    t.querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', () => { color = b.dataset.c; eraser = false; mark(); }));
    t.querySelectorAll('[data-s]').forEach(b => b.addEventListener('click', () => { size = +b.dataset.s; mark(); }));
    t.querySelector('[data-er]').addEventListener('click', () => { eraser = !eraser; mark(); });
    t.querySelector('[data-undo]').addEventListener('click', undo);
    t.querySelector('[data-clear]').addEventListener('click', clearAll);
    mark();
  }
  addEventListener('keydown', e => { if (e.target.tagName !== 'INPUT' && e.code === 'KeyZ') undo(); });

  // ---------- Match ----------
  // m.players[i] = { name, score, slot, gone, got }; m.me = my index (-1 on a shared device).
  // Online, each player draws once (twice in a room of two or three), in room order.

  function newMatch(local, players, me) {
    const n = players.length;
    m = { local, me, players: players.map(p => ({ score: 0, gone: false, got: false, drawn: 0, ...p })), r: -1, phase: 'idle', rounds: local ? ROUNDS : n * (n <= 3 ? 2 : 1), quick: false };
    strokes = []; redraw();
    $('log').innerHTML = '';
    nextRound();
  }
  const drawerOf = r => r % m.players.length;
  const guessers = () => m.players.filter((p, i) => i !== m.drawer && !p.gone);

  // The next round with an artist still in the room. Online, the artist's machine starts it.
  function nextRound() {
    do m.r++; while (m.r < m.rounds && m.players[drawerOf(m.r)].gone);
    if (m.r >= m.rounds) return endMatch();
    m.drawer = drawerOf(m.r);
    m.phase = 'pick';
    m.word = null; m.mask = ''; m.order = 0;
    for (const p of m.players) p.got = false;
    strokes = []; redraw();
    render();
    if (m.local) {
      const guesser = m.players[1 - m.drawer].name;
      banner(`${esc(m.players[m.drawer].name)} draws this round.<br><small style="font-size:15px;font-weight:600">${esc(guesser)}, look away while they pick a word!</small>`);
      ui.show({ title: `Round ${m.r + 1} of ${m.rounds}`, html: `<p><b>${esc(m.players[m.drawer].name)}</b>, it's your turn to draw.</p><p>${esc(guesser)}: no peeking!</p>`, button: 'Show me the words', onAction: pickPanel });
    } else if (m.drawer === m.me) pickPanel();
    else banner(`${esc(m.players[m.drawer].name)} is picking a word…`);
  }

  function choices() {
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    const seen = new Set();
    return ['easy', 'medium', 'hard'].map(k => { let w; do { w = pick(W[k]); } while (seen.has(w)); seen.add(w); return { w, k }; });
  }
  function pickPanel() {
    const opts = choices();
    const r = m.r;
    ui.show({
      title: 'Pick a word to draw',
      html: `<p style="font-size:13px;color:var(--muted)">Harder words score more if they get it.</p><div class="dd-picks">${opts.map((o, i) => `<button class="btn ${i ? 'secondary' : ''}" type="button" data-w="${i}">${esc(o.w)} <small style="opacity:.7">· ${o.k}</small></button>`).join('')}</div>`,
      button: null,
      onRender: p => p.querySelectorAll('[data-w]').forEach(b => b.addEventListener('click', () => { if (!m || m.r !== r) return; ui.hide(); startDrawing(opts[+b.dataset.w]); })),
    });
  }

  const maskOf = (w, shown) => [...w].map((c, i) => (c === ' ' ? '  ' : shown.has(i) ? c.toUpperCase() : '_')).join(' ');
  function startDrawing(o) {
    m.word = o.w; m.kind = o.k; m.shown = new Set();
    m.mask = maskOf(m.word, m.shown);
    m.left = TIME; m.phase = 'draw';
    banner(null);
    if (!m.local) party.send('round', { r: m.r, mask: m.mask, kind: o.k });
    log(`${m.players[m.drawer].name} is drawing (${m.word.replace(/[^ ]/g, '').length ? 'two words' : `${m.word.length} letters`})`, 'sys');
    startClock();
    render();
  }

  // The artist's machine runs the clock and checks guesses (only it knows the word).
  function startClock() {
    clearInterval(tick);
    tick = setInterval(() => {
      if (!m || m.phase !== 'draw') return clearInterval(tick);
      m.left -= 0.25;
      if (m.local || m.drawer === m.me) {
        // Hints at the halfway mark and at a quarter left.
        const want = m.left < TIME * 0.25 ? 2 : m.left < TIME * 0.5 ? 1 : 0;
        const letters = [...m.word].map((c, i) => (c === ' ' ? -1 : i)).filter(i => i >= 0 && !m.shown.has(i));
        if (m.shown.size < want && letters.length > 2) {
          m.shown.add(letters[Math.floor(Math.random() * letters.length)]);
          m.mask = maskOf(m.word, m.shown);
          if (!m.local) party.send('hint', { mask: m.mask });
          render();
        }
        if (m.left <= 0) endRound();
      }
      renderClock();
    }, 250);
  }

  // Faster is better; in a room, the first to get it also beats the rest.
  function guessPoints() {
    const k = { easy: 1, medium: 1.25, hard: 1.6 }[m.kind] || 1;
    return Math.round((50 + 150 * Math.max(0, m.left) / TIME) * k * Math.max(0.6, 1 - m.order * 0.1));
  }

  // A guess from guesser g (an index), typed here or sent to the artist's machine.
  function checkGuess(g, text) {
    if (!m || m.phase !== 'draw' || m.players[g]?.got || g === m.drawer) return;
    const gw = norm(text), w = norm(m.word);
    if (!gw) return;
    const right = gw === w || gw.replace(/ /g, '') === w.replace(/ /g, '');
    const close = !right && w.length >= 4 && lev(gw, w) <= (w.length > 7 ? 2 : 1);
    if (right) {
      const pts = guessPoints(), dp = Math.round(pts / (m.local ? 2 : Math.max(2, guessers().length)));
      const quick = TIME - m.left < 10 ? 1 : 0;
      if (!m.local) party.send('verdict', { g, ok: 1, pts, dp, quick });
      award(g, pts, dp, quick);
      if (guessers().every(p => p.got)) endRound();
    } else {
      if (!m.local) party.send('verdict', { g, t: text, ok: 0, close: close ? 1 : 0 });
      heard(g, text, close);
    }
  }
  function award(g, pts, dp, quick) {
    const p = m.players[g];
    if (!p || p.got) return;
    p.got = true; p.score += pts; m.order++;
    m.players[m.drawer].score += dp;
    m.got = true;
    log(`${g === m.me ? 'You' : p.name} got it! +${pts}${m.local ? '' : ` · artist +${dp}`}`, 'ok');
    Arcade.tone({ freq: 660, to: 990, dur: 0.15, type: 'triangle', vol: 0.04 });
    if (quick && (m.local || g === m.me)) Arcade.flag('doodle-duel-quick');
    render();
  }
  function heard(g, text, close) {
    const p = m.players[g];
    // A close guess stays between the guesser and the artist, so it can't help anyone else.
    if (close) log(g === m.me || m.drawer === m.me || m.local ? `${p.name}: ${text}  (so close!)` : `${p.name} is so close!`, 'close');
    else log(`${g === m.me ? 'You' : p.name}: ${text}`, '');
  }

  function endRound() {
    if (m.phase !== 'draw') return;
    const got = guessers().filter(p => p.got).length;
    if (!m.local) party.send('end', { r: m.r, word: m.word });
    reveal(m.word, got);
  }

  function reveal(word, got) {
    m.phase = 'reveal';
    clearInterval(tick);
    m.mask = word ? word.toUpperCase().split('').join(' ') : '';
    const n = guessers().length;
    if (!word) log(`${m.players[m.drawer].name} left, so that round is skipped`, 'sys');
    else log(got ? `It was "${word}" · ${m.local ? 'guessed!' : `${got} of ${n} got it`}` : `Time's up! It was "${word}"`, got ? 'ok' : 'sys');
    banner(word ? `${got ? '🎉 ' : '⏰ '}It was <b>${esc(word)}</b>${!m.local && got ? `<br><small style="font-size:15px">${got} of ${n} got it</small>` : ''}` : 'The artist left');
    if (!got) Arcade.tone({ freq: 400, to: 200, dur: 0.3, type: 'sine', vol: 0.04 });
    if (!m.local && m.drawer === m.me && got) { m.players[m.me].drawn++; if (m.players[m.me].drawn >= 3) Arcade.flag('doodle-duel-artist'); }
    render();
    // The next artist starts the next round (the host ends the match).
    const r = m.r;
    setTimeout(() => {
      if (!m || m.phase !== 'reveal' || m.r !== r) return;
      let nr = m.r + 1;
      while (nr < m.rounds && m.players[drawerOf(nr)].gone) nr++;
      if (m.local || (nr < m.rounds ? drawerOf(nr) === m.me : party.isHost)) nextRound();
      else if (nr < m.rounds) banner(`${esc(m.players[drawerOf(nr)].name)} is picking a word…`);
    }, 3500);
  }

  function endMatch() {
    m.phase = 'over';
    clearInterval(tick);
    render();
    if (m.local) {
      const [a, b] = m.players;
      Arcade.countPlay();
      return ui.show({
        title: a.score === b.score ? "It's a tie!" : `${esc(a.score > b.score ? a.name : b.name)} wins!`,
        html: `<p class="big">${a.score} – ${b.score}</p><p>${esc(a.name)} vs ${esc(b.name)}</p><div class="menu"><button class="btn secondary" type="button" data-menu>Menu</button></div>`,
        button: 'Play again', onAction: () => newMatch(true, [{ name: a.name }, { name: b.name }], -1),
        onRender: p => p.querySelector('[data-menu]').addEventListener('click', showMenu),
      });
    }
    if (!party.isHost) return;
    const order = m.players.map((p, i) => ({ p, i })).sort((a, b) => b.p.score - a.p.score);
    const top = order[0].p.score;
    party.end({
      title: order.filter(o => o.p.score === top).length > 1 ? "It's a tie!" : `${order[0].p.name} wins! 🎨`,
      rows: order.map(o => ({ name: o.p.name, text: `${o.p.score} pts${o.p.gone ? ' · left' : ''}`, win: o.p.score === top && top > 0 })),
    });
  }

  function lev(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }

  // ---------- Guess box ----------

  $('guess').addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('guessIn'), text = inp.value.trim().slice(0, 30);
    inp.value = '';
    if (!text || !m || m.phase !== 'draw') return;
    if (!m.local && (m.drawer === m.me || m.players[m.me].got)) return;
    const ok = Filter.check(text, 30);
    if (ok.error !== undefined) { log(ok.error || "That guess can't be sent.", 'sys'); return; }
    if (m.local) checkGuess(1 - m.drawer, ok.text);
    else party.send('guess', { t: ok.text }, m.players[m.drawer].slot);
  });

  // ---------- Online (party.js) ----------

  const party = Party.create({
    ui, title: 'Doodle Duel', max: 10, min: 2,
    onStart: mt => {
      const players = mt.roster.filter(r => !r.bot).map(r => ({ name: r.name, slot: r.slot }));
      ui.hide();
      newMatch(false, players, players.findIndex(p => p.slot === mt.me));
    },
    onEvent: (from, name, d) => {
      d = d || {};
      if (!m || m.local) return;
      const fi = m.players.findIndex(p => p.slot === from);
      if (fi < 0) return;
      if (name === 'round') {
        if (fi !== drawerOf(d.r | 0)) return;
        m.r = d.r | 0; m.drawer = fi; m.phase = 'draw'; m.mask = String(d.mask || ''); m.kind = d.kind; m.left = TIME; m.order = 0;
        for (const p of m.players) p.got = false;
        strokes = []; redraw(); banner(null); ui.hide();
        log(`${m.players[m.drawer].name} is drawing`, 'sys');
        startClock(); render();
        setTimeout(() => $('guessIn').focus(), 50);
        return;
      }
      if (fi !== m.drawer) {
        // A guess for us to check (we're the artist).
        if (name === 'guess' && m.drawer === m.me) { const shown = Filter.display(String(d.t || '').slice(0, 30), 30); if (shown) checkGuess(fi, shown); }
        return;
      }
      // Everything else comes from the artist.
      if (m.drawer === m.me) return;
      if (name === 'st') {
        const i = d.i | 0;
        if (i > 2000) return;
        if (!strokes[i]) strokes[i] = { c: typeof d.c === 'string' ? d.c : '#000', w: Math.min(60, +d.w || 3), p: [] };
        const s = strokes[i], from2 = s.p.length;
        for (const v of (d.p || []).slice(0, 400)) s.p.push(+v || 0);
        drawStroke(s, from2);
      } else if (name === 'undo') { strokes.length = Math.max(0, d.n | 0); redraw(); }
      else if (name === 'clear') { strokes = []; redraw(); }
      else if (name === 'hint') { m.mask = String(d.mask || ''); render(); }
      else if (name === 'verdict' && m.phase === 'draw') {
        const g = d.g | 0;
        if (!m.players[g]) return;
        if (d.ok) award(g, d.pts | 0, d.dp | 0, d.quick);
        else heard(g, Filter.display(String(d.t || '').slice(0, 30), 30) || '…', !!d.close);
      } else if (name === 'end' && m.phase === 'draw') {
        reveal(String(d.word || ''), guessers().filter(p => p.got).length);
      }
    },
    onLeft: slot => {
      if (!m || m.local) return;
      const i = m.players.findIndex(p => p.slot === slot);
      if (i < 0) return;
      m.players[i].gone = true;
      log(`${m.players[i].name} left`, 'sys');
      if (i === m.drawer && (m.phase === 'draw' || m.phase === 'pick')) { m.phase = 'draw'; reveal('', 0); }
      else if (m.phase === 'draw' && m.drawer === m.me && guessers().length && guessers().every(p => p.got)) endRound();
      render();
    },
    onHost: () => { if (m && !m.local && m.phase === 'over') endMatch(); },
    onEnd: () => { if (m) { m.phase = 'over'; clearInterval(tick); } Arcade.countPlay(); Arcade.flag('online-match'); if (m && m.players[m.me] && m.players.every(p => p.score <= m.players[m.me].score) && m.players[m.me].score > 0) Arcade.flag('doodle-duel-win'); },
    onRoom: () => { m = null; clearInterval(tick); strokes = []; redraw(); banner('🎨 Doodle Duel'); render(); },
    onExit: () => showMenu(),
  });

  // ---------- Screen ----------

  function banner(html) { const b = $('banner'); if (html) { b.innerHTML = `<div>${html}</div>`; b.hidden = false; } else b.hidden = true; }
  function log(text, cls) {
    const p = document.createElement('p');
    p.className = cls || '';
    p.textContent = text;
    const l = $('log');
    l.appendChild(p);
    l.scrollTop = l.scrollHeight;
  }
  function renderClock() {
    const t = $('timer');
    const left = m && m.phase === 'draw' ? Math.max(0, m.left) : 0;
    t.style.setProperty('--p', `${left / TIME * 100}%`);
    $('secs').textContent = m && m.phase === 'draw' ? Math.ceil(left) : '-';
  }
  function render() {
    if (!m) { $('word').innerHTML = ''; $('scores').innerHTML = ''; $('tools').hidden = true; return; }
    const drawing = iDraw();
    // On a shared screen the guesser is right there, so the drawer holds a button to peek.
    const word = drawing && !m.local ? `${m.word.toUpperCase()}<small>Draw this! No letters or numbers.</small>`
      : drawing ? `${peek ? m.word.toUpperCase() : esc(m.mask)}<small><button class="btn secondary" type="button" data-peek style="padding:2px 10px;font-size:12px">👁 Hold to see your word</button></small>`
      : m.mask ? `${esc(m.mask)}<small>${m.phase === 'draw' ? 'Guess the word' : ''}</small>` : '';
    $('word').innerHTML = word;
    const pk = $('word').querySelector('[data-peek]');
    if (pk) {
      const on = v => e => { e.preventDefault(); peek = v; render(); };
      pk.addEventListener('pointerdown', on(true));
      pk.addEventListener('pointerup', on(false));
      pk.addEventListener('pointerleave', on(false));
    }
    $('tools').hidden = !drawing;
    paper.classList.toggle('watch', !drawing);
    const PAL = ['#4fc3ff', '#ff5a5f', '#ffb02e', '#7ed957', '#c77dff', '#ff7ae0', '#2ee6c8', '#f4d35e', '#9aa5ff', '#ff9f68'];
    $('scores').innerHTML = m.players.map((p, i) => `<div class="dd-score ${m.drawer === i && m.phase === 'draw' ? 'drawing' : ''}" style="--c:${PAL[i % PAL.length]};${p.gone ? 'opacity:.45' : ''}"><span>${esc(p.name)}${!m.local && i === m.me ? ' (you)' : ''}${p.got && m.phase === 'draw' ? ' ✓' : ''}</span><span>${p.score}</span></div>`).join('');
    const canGuess = m.phase === 'draw' && (m.local || (m.drawer !== m.me && !m.players[m.me].got));
    $('guessIn').disabled = !canGuess;
    $('guessIn').placeholder = canGuess ? 'Type your guess…' : m.phase === 'draw' ? (m.drawer === m.me ? 'You\'re drawing!' : 'You got it! Waiting for the others…') : 'Waiting…';
    $('round').textContent = m.r >= 0 ? `${Math.min(m.r + 1, m.rounds)}/${m.rounds}` : '-';
    $('mine').textContent = m.local ? '-' : m.players[m.me].score;
    $('best').textContent = Arcade.getBest(ID).toLocaleString();
    renderClock();
  }

  function showMenu() {
    if (party.on) party.leave(false);
    m = null; clearInterval(tick);
    strokes = []; redraw(); banner('🎨 Doodle Duel'); render();
    ui.show({
      title: '🎨 Doodle Duel',
      html: `<p>One draws, everyone else guesses. Pick a word, draw it before the clock runs out, and score when they get it: the faster, the more you get. The artist scores for every right guess.</p>
        <div class="menu"><button class="btn secondary" type="button" data-local>Pass and play on this device (2 players)</button></div>
        ${party.html('Online room · 2 to 10 players, everyone takes a turn drawing')}`,
      button: null,
      onRender: p => {
        party.wire(p);
        p.querySelector('[data-local]').addEventListener('click', () => { ui.hide(); newMatch(true, [{ name: 'Player 1' }, { name: 'Player 2' }], -1); });
      },
    });
  }

  addEventListener('pointerup', () => { if (peek) { peek = false; render(); } });
  buildTools();
  redraw();
  render();
  showMenu();
  party.autoJoin();
})();
