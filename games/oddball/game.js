/* Oddball: name something that fits the prompt, but pick what nobody else will. Every right
   answer scores by how rare it is: its place on a list ordered by how well known each answer
   is, moved by what everyone actually answered today. Seven prompts a round, 25 seconds each,
   some with a twist (a rule about the letters), and two chances to dig deeper: give up an
   answer to look for a rarer one.

   The Daily is the same seven for everyone; past days are in the archive; Free play deals
   random prompts (and is the online score duel); party rooms put everyone on the same prompt,
   where two players with the same answer both get nothing.

   engine.js has the rules, table.js the pool table; this file is the screens and the modes. */
(() => {
  const ID = 'oddball', E = Oddball, { TIERS, TOP, CATS } = E;
  const ROUND = 7, TIME = 25, WRONG_COST = 2, DIGS = 2, DIG_TIME = 15, PARTY_ROUND = 5;
  const DAYS_KEY = 'oddball:days', STATS_KEY = 'oddball:stats', USED_KEY = 'oddball:used', SEEN_KEY = 'oddball:seen';
  const EPOCH = Date.UTC(2026, 10, 21);       // Daily Oddball #1
  const COUNTS_FROM = Date.UTC(2026, 11, 22); // days before this had other prompts, so their answers don't apply
  const FULL = (ROUND + 1) * TIERS[TOP].pts;

  const $ = id => document.getElementById(id);
  const el = $('ui'), overlayEl = $('overlay'), ui = Arcade.overlay(overlayEl);
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const online = typeof Online !== 'undefined' && Online.enabled;
  const inDuel = () => typeof Versus !== 'undefined' && Versus.active();
  const tone = o => Arcade.tone(o);
  let lastClack = 0;
  const table = OddTable.create($('cv'), { onHit(kind, v = 1) {
    if (kind === 'break') { tone({ freq: 900, to: 240, dur: 0.09, type: 'square', vol: 0.06 }); tone({ freq: 160, to: 70, dur: 0.18, type: 'triangle', vol: 0.09 }); }
    else if (kind === 'pot') tone({ freq: 150, to: 90, dur: 0.07, type: 'sine', vol: 0.05 });
    else if (performance.now() - lastClack > 45) { lastClack = performance.now(); tone({ freq: 1200 + Math.random() * 500, to: 700, dur: 0.03, type: 'triangle', vol: 0.03 * v }); }
  } });

  // ---------- The prompts ----------

  const BANK = window.ODDBALL_BANK || { p: [], aug: {} };
  const HAND = (window.ODDBALL_PROMPTS || []).map(E.handPrompt)
    .filter(p => p.answers.length >= E.MIN_ANSWERS || BANK.aug[p.id] != null);
  for (const p of HAND) if (BANK.aug[p.id] != null) { p.chunk = BANK.aug[p.id]; p.ready = false; }
  const PROMPTS = HAND.concat(BANK.p.map(([id, q, chunk, cat, known, people]) => E.blank({ id, q, chunk, cat, known: !!known, people: !!people })));
  const byId = new Map(PROMPTS.map(p => [p.id, p]));
  const handById = new Map(HAND.map(p => [p.id, p]));

  const loads = new Map();
  function loadChunk(n) {
    if (!loads.has(n)) loads.set(n, new Promise((ok, fail) => {
      const tag = document.createElement('script');
      tag.src = `bank/c${n}.js?v=${BANK.built || ''}`;
      tag.onload = () => {
        const rows = window.ODDBALL_CHUNKS?.[n];
        if (!rows) return fail(new Error('empty chunk'));
        for (const e of rows) { const p = e.aug ? handById.get(e.aug) : byId.get(e.id); if (p && !p.ready) E.fill(p, e.a); }
        ok();
      };
      tag.onerror = () => { loads.delete(n); tag.remove(); fail(new Error('chunk ' + n)); };
      document.head.appendChild(tag);
    }));
    return loads.get(n);
  }
  // Loads these prompts' answers. False if any couldn't be loaded.
  async function ready(prompts) {
    await Promise.allSettled([...new Set(prompts.filter(p => !p.ready).map(p => p.chunk))].map(loadChunk));
    // A hand-written prompt whose extras are missing still plays with its own list.
    for (const p of prompts) if (p.hand) p.ready = true;
    return prompts.every(p => p.ready);
  }

  // ---------- Days, saved rounds and stats ----------

  const dayDate = no => new Date(EPOCH + (no - 1) * 86400000);
  const dayKey = no => dayDate(no).toISOString().slice(0, 10);
  const today = () => { const d = new Date(); return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - EPOCH) / 86400000) + 1; };
  const dayName = no => dayDate(no).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const days = () => Arcade.load(DAYS_KEY, {});
  function saveDay(no, rec) { const all = days(); all[no] = rec; Arcade.save(DAYS_KEY, all); }
  const stats = () => ({ rounds: 0, total: 0, best: 0, tiers: TIERS.map(() => 0), misses: 0, streak: 0, longest: 0, last: 0, digs: 0, dug: 0, ...Arcade.load(STATS_KEY, {}) });
  const streakNow = (s = stats()) => (s.last >= today() - 1 ? s.streak : 0);

  // Answers used in earlier rounds. Leaning on the same one again is worth a tier less.
  const usedBefore = key => (run?.mode === 'free' || run?.mode === 'daily' || run?.mode === 'archive') && run.used.has(key);
  function rememberAnswers(results) {
    const list = Arcade.load(USED_KEY, []), keys = results.map(r => r.key).filter(Boolean);
    Arcade.save(USED_KEY, [...list.filter(k => !keys.includes(k)), ...keys].slice(-400));
  }

  // ---------- Everyone's answers: oddball/<day>/<prompt>/<uid> = answer key ----------

  async function fetchCounts(no) {
    if (!online || dayDate(no).getTime() < COUNTS_FROM) return null;
    try {
      const raw = await Online.get(`oddball/${dayKey(no)}`) || {}, me = Arcade.profile().id, out = {};
      for (const [pid, byUid] of Object.entries(raw)) {
        const c = out[pid] = {};
        for (const [uid, key] of Object.entries(byUid || {})) if (uid !== me && typeof key === 'string') c[key] = (c[key] || 0) + 1;
      }
      return out;
    } catch { return null; }
  }
  // Today's answers only, and only once each (the database keeps the first).
  function postAnswer(r) {
    if (!online || run?.mode !== 'daily' || !r?.key || r.sent) return;
    r.sent = 1;
    Online.Auth.ready().then(() => Online.put(`oddball/${dayKey(run.no)}/${r.id}/${Arcade.profile().id}`, r.key)).catch(() => {});
  }

  // ---------- Starting a round ----------

  // { mode, no, prompts, i, results, score, phase, deadline, hold }
  let run = null, timer = null;
  const digsLeft = () => (run.mode === 'party' ? 0 : DIGS - run.results.filter(r => r?.dug).length);
  const worth = (tier, i) => (tier < 0 ? 0 : TIERS[tier].pts * (i === run.prompts.length - 1 ? 2 : 1));
  const total = results => results.reduce((t, r) => t + (r?.pts || 0), 0);

  function startDay(no) {
    const saved = days()[no];
    if (saved?.done) return dayResults(no, saved);
    run = { mode: no === today() ? 'daily' : 'archive', no, results: saved?.results || [], resume: saved?.open, used: new Set(Arcade.load(USED_KEY, [])) };
    run.i = run.results.length;
    run.score = total(run.results);
    begin(run, E.dailyPrompts(PROMPTS, no, ROUND), no * 1009, fetchCounts(no).then(c => { if (run) run.counts = c; }));
  }

  // Free play skips prompts you've had lately, except in a duel, where both players must draw
  // the same ones from the same seeded Math.random.
  let freeCat = '';
  function startFree() {
    const duel = inDuel(), seen = new Set(duel ? [] : Arcade.load(SEEN_KEY, []));
    const fits = p => (duel || !freeCat ? p.known : freeCat === 'deep' ? !p.known : p.cat === freeCat && p.known);
    const all = PROMPTS.filter(fits);
    let pool = all.filter(p => !seen.has(p.id));
    if (pool.length < ROUND) pool = all.length >= ROUND ? all : PROMPTS.slice();
    const prompts = [];
    while (prompts.length < ROUND) {
      const p = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      // Not two of the same kind of prompt in a mixed round, while there's a choice.
      if ((duel || !freeCat) && pool.length > 60 && prompts.filter(q => q.cat === p.cat).length >= 2) continue;
      prompts.push(p);
    }
    const seed = Math.floor(Math.random() * 2 ** 31);
    if (!duel) Arcade.save(SEEN_KEY, [...seen, ...prompts.map(p => p.id)].slice(-1200));
    run = { mode: duel ? 'duel' : 'free', results: [], i: 0, score: 0, used: new Set(Arcade.load(USED_KEY, [])) };
    begin(run, prompts, seed);
  }

  function begin(r, prompts, seed, also) {
    clearInterval(timer);
    ui.hide();
    r.prompts = prompts;
    r.phase = 'load';
    card('<p class="ob-note">Racking up…</p>');
    Promise.all([ready(prompts), also]).then(([ok]) => {
      if (run !== r) return;
      if (!ok && (r.mode === 'free' || r.mode === 'duel')) {
        const spare = E.shuffled(HAND.filter(p => !prompts.includes(p)), E.rng(seed));
        prompts = prompts.map(p => (p.ready ? p : spare.pop()));
        for (const p of prompts) p.ready = true;
      } else if (!ok) {
        card('<p class="ob-note">Couldn\'t load these prompts. Check your connection.</p><div class="ob-row"><button class="ob-btn" type="button" data-go="retry">Try again</button><button class="ob-btn plain" type="button" data-go="menu">Menu</button></div>', { retry: () => begin(r, prompts, seed, also), menu: showMenu });
        return;
      }
      r.prompts = E.addTwists(prompts, seed);
      if (r.mode === 'party') return partyReady();
      ask();
    });
  }

  // ---------- Screen ----------

  // A pool ball for a tier: numbered, or the white cue ball for the commonest.
  const ball = (tier, cls = '') => (tier < 0 ? `<i class="ball miss ${cls}">×</i>` : `<i class="ball b${tier} ${cls}"><b>${TIERS[tier].ball || ''}</b></i>`);
  const twistHtml = p => (p.twist ? `<div class="ob-twist"><span>Twist</span>${esc(p.twist.text)}</div>` : '');

  function topHtml() {
    const name = { daily: `Daily #${run.no}`, archive: `Day #${run.no}`, free: freeCat ? CATS[freeCat] || 'Deep cuts' : 'Free play', duel: 'Duel', party: 'Party' }[run.mode];
    const slots = run.prompts.map((_, k) => { const r = run.results[k]; return r ? ball(r.tier, 'sm') : `<i class="slot${k === run.i ? ' now' : ''}"></i>`; }).join('');
    return `<div class="ob-top"><span class="ob-mode">${esc(name)}</span><span class="ob-rack" role="img" aria-label="Prompt ${run.i + 1} of ${run.prompts.length}">${slots}</span><span class="ob-score"><b>${run.score}</b></span></div>`;
  }
  // The question card on the table, with the balls in the space below it.
  function card(html, acts = {}, { top = '', side = '', cls = '' } = {}) {
    el.innerHTML = `${top}<section class="ob-card ${cls}">${html}</section>${side}<div class="ob-zone"></div>`;
    el.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => acts[b.dataset.go]?.(b)));
    placeZone();
  }
  function placeZone() {
    const z = el.querySelector('.ob-zone');
    if (!z) return;
    const a = z.getBoundingClientRect(), b = $('cv').getBoundingClientRect();
    if (a.height > 20) table.zone({ x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height });
  }
  addEventListener('resize', () => requestAnimationFrame(placeZone));

  function updateHud() {
    $('score').textContent = run ? run.score.toLocaleString() : 0;
    $('round').textContent = run?.prompts ? `${Math.min(run.i + 1, run.prompts.length)}/${run.prompts.length}` : '-';
    $('best').textContent = Arcade.getBest(ID).toLocaleString();
  }

  // ---------- Asking ----------

  function ask() {
    if (run.i >= run.prompts.length) return finishRun();
    let time = TIME;
    if (run.no) {
      // Reloading the page doesn't stop the clock.
      if (run.resume?.i === run.i) time = Math.max(6, TIME - (Date.now() - run.resume.at) / 1000);
      else saveDay(run.no, { results: run.results, open: { i: run.i, at: Date.now() } });
      run.resume = null;
    }
    run.phase = 'ask';
    run.hold = null;
    askScreen(time);
  }

  function askScreen(time) {
    const p = run.prompts[run.i], digging = run.phase === 'dig', last = run.i === run.prompts.length - 1;
    const hint = digging ? `Beat <b>${esc(run.hold.show)}</b>: find one rarer than ${TIERS[run.hold.tier].name}, or keep half.`
      : last ? 'Last prompt: <b>double points</b>.' : run.mode === 'party' ? 'Same answer as someone else? You both get nothing.' : 'Think of one nobody else will.';
    run.time = time;
    run.deadline = performance.now() + time * 1000;
    run.tried = new Set();
    card(`<div class="ob-clock"><i data-bar></i></div>
      <div class="ob-tag">${digging ? 'Digging deeper' : esc(CATS[p.cat] || '')}${last ? '<em>×2</em>' : ''}</div>
      <h2 class="ob-q">${esc(p.q)}</h2>${twistHtml(p)}
      <form class="ob-form" data-form autocomplete="off"><input data-in maxlength="48" placeholder="Type your answer" aria-label="Your answer" spellcheck="false" autocapitalize="off" autocorrect="off" enterkeyhint="go"><button class="ob-btn" type="submit">Shoot</button></form>
      <p class="ob-msg" data-msg role="status">${hint}</p>
      <button class="ob-pass" type="button" data-go="pass">${digging ? 'Give up, keep half' : 'Pass'} <kbd>Esc</kbd></button>`,
    { pass: () => settle(null, '') }, { top: topHtml(), side: run.mode === 'party' ? '<div class="ob-seats" data-seats></div>' : '', cls: digging ? 'dig' : '' });
    table.rack();
    table.mood('idle');
    const input = el.querySelector('[data-in]');
    el.querySelector('[data-form]').addEventListener('submit', e => { e.preventDefault(); guess(input.value); });
    input.addEventListener('input', () => table.look(Math.min(1, input.value.length / 14) * 1.6 - 0.6));
    table.look(0.2);
    setTimeout(() => { input.focus({ preventScroll: true }); placeZone(); }, 30);
    clearInterval(timer);
    timer = setInterval(tick, 100);
    tick();
    updateHud();
  }

  let beeped = 0;
  function tick() {
    if (run?.phase !== 'ask' && run?.phase !== 'dig') return clearInterval(timer);
    const left = (run.deadline - performance.now()) / 1000, bar = el.querySelector('[data-bar]');
    if (bar) { bar.style.transform = `scaleX(${Math.max(0, left / run.time)})`; bar.classList.toggle('low', left < 6); }
    if (left < 6 && !run.locked) table.mood('worry');
    if (left < 5 && left > 0 && Math.ceil(left) !== beeped && !run.locked) { beeped = Math.ceil(left); tone({ freq: 520, to: 500, dur: 0.05, type: 'sine', vol: 0.035 }); }
    if (left <= 0) settle(null, "Time's up");
  }

  function say(text, bad) {
    const msg = el.querySelector('[data-msg]'), input = el.querySelector('[data-in]');
    if (!msg) return;
    msg.className = 'ob-msg' + (bad ? ' bad' : ' near');
    msg.textContent = text;
    input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake');
    input.select();
    tone(bad ? { freq: 180, to: 120, dur: 0.15, type: 'square', vol: 0.04 } : { freq: 330, to: 260, dur: 0.12, type: 'triangle', vol: 0.05 });
  }

  function guess(text) {
    if ((run?.phase !== 'ask' && run?.phase !== 'dig') || run.locked || !text.trim()) return;
    const p = run.prompts[run.i], typed = text.trim().slice(0, 30), ans = E.match(p, text);
    if (!ans) {
      const k = E.norm(text);
      if (run.tried.has(k)) return say(`You've tried "${typed}".`, false);
      run.tried.add(k);
      run.deadline -= WRONG_COST * 1000;
      return say(`"${typed}" isn't on our list. −${WRONG_COST} s`, true);
    }
    // Right answer, wrong letters: say so, and don't charge for it.
    if (!E.fits(p, ans, text)) return say(`${ans.show} fits the prompt, but not the twist: ${p.twist.text[0].toLowerCase()}${p.twist.text.slice(1)}.`, false);
    const r = E.rarity(p, ans, run.counts?.[p.id], usedBefore(ans.key));
    if (run.phase === 'dig' && r.tier <= run.hold.tier) return say(ans.key === run.hold.key ? 'That\'s the one you gave up.' : `${ans.show} is only ${TIERS[r.tier].name}. Rarer!`, false);
    settle({ ans, r });
  }

  // The prompt is over: an answer, a pass, or time up.
  function settle(hit, why = '') {
    if ((run?.phase !== 'ask' && run?.phase !== 'dig') || run.locked) return;
    if (run.mode === 'party') return partyAnswer(hit?.ans || null, hit?.r);
    const digging = run.phase === 'dig', p = run.prompts[run.i], was = run.hold;
    clearInterval(timer);
    let res;
    if (hit) res = { id: p.id, key: hit.ans.key, show: hit.ans.show, tier: hit.r.tier, pts: worth(hit.r.tier, run.i), share: hit.r.share, n: hit.r.n, c: hit.r.c, drop: hit.r.dropped ? 1 : 0, dug: digging ? 1 : 0 };
    else if (digging) res = { ...was, pts: Math.floor(was.pts / 2), dug: -1 };
    else res = { id: p.id, key: '', show: '', tier: -1, pts: 0, share: 0, n: 0, c: 0, dug: 0 };
    run.score += res.pts - (digging ? was.pts : 0);
    run.results[run.i] = res;
    if (run.no) saveDay(run.no, { results: run.results });
    if (res.tier === TOP && !inDuel()) Arcade.flag('oddball-oddball');
    if (res.dug === 1) Arcade.flag('oddball-dig');
    reveal(p, res, why);
    updateHud();
  }

  // ---------- The break ----------

  const hundred = share => (share * 100 < 0.75 ? 0 : Math.max(1, Math.round(share * 100)));
  function shareText(res, n = hundred(res.share)) {
    const live = res.n >= 8;
    if (live && !res.c) return `None of today's ${res.n} other players said it`;
    return `${n ? `${n} in 100` : 'Fewer than 1 in 100'} players ${live ? 'said' : 'would say'} it`;
  }

  function reveal(p, res, why) {
    run.phase = 'break';
    const last = run.i + 1 >= run.prompts.length, lost = res.tier < 0, half = res.dug < 0;
    const t = TIERS[res.tier], canDig = !lost && !res.dug && res.tier < TOP && digsLeft() > 0;
    card(`<h2 class="ob-q small">${esc(p.q)}</h2>${twistHtml(p)}
      <div class="ob-shot">${lost ? `<div class="ob-ans">${esc(why || 'Passed')}</div>` : `<div class="ob-ans">${esc(res.show)}</div>
        <div class="ob-count" data-count><b>${table.left}</b><span>of 100 players would say it too</span></div>`}</div>
      <div class="ob-after" data-after hidden>${lost ? '<p class="ob-note">No points this time.</p>' : `
        <div class="ob-stamp" style="--c:${t.color}">${ball(res.tier, 'big')}<div><b>${t.name}</b><span>${shareText(res)}</span></div><strong>+${res.pts}</strong></div>
        ${res.drop ? '<p class="ob-note">You\'ve used this one before, so it counts one ball lower. Try new ones!</p>' : ''}${half ? '<p class="ob-note">The dig came up empty: half points.</p>' : ''}`}
        <div class="ob-row">${canDig ? `<button class="ob-btn plain" type="button" data-go="dig">Dig deeper <small>${digsLeft()} left</small></button>` : ''}<button class="ob-btn" type="button" data-go="next">${last ? 'See results' : 'Next'}</button></div></div>`,
    { next, dig }, { top: topHtml() });
    const show = () => {
      if (!run || run.results[run.i] !== res || run.phase !== 'break') return;
      run.phase = 'reveal';
      shownAt = performance.now();
      const a = el.querySelector('[data-after]');
      if (!a) return;
      a.hidden = false;
      el.querySelector('[data-count]')?.remove();
      table.mood(lost || half ? 'sad' : res.tier >= 4 ? 'wow' : 'idle');
      if (!lost && !half) chime(res.tier);
      setTimeout(() => el.querySelector('[data-go=next]')?.focus({ preventScroll: true }), 30);
    };
    if (lost || half) { tone({ freq: 200, to: 130, dur: 0.22, type: 'sine', vol: 0.05 }); return show(); }
    table.mood('idle');
    const n = el.querySelector('[data-count] b');
    table.strike({ remain: hundred(res.share), party: res.tier === TOP, onCount: v => { if (n) n.textContent = v; }, done: show });
  }
  function chime(tier) {
    const notes = [392, 494, 587, 740, 880, 1175];
    for (let k = 0; k <= Math.min(tier, 4); k++) tone({ freq: notes[k] , to: notes[k] * 1.01, dur: 0.12, type: 'triangle', vol: 0.05, delay: k * 0.07 });
    if (tier === TOP) tone({ freq: 1175, to: 1480, dur: 0.4, type: 'triangle', vol: 0.06, delay: 0.38 });
  }

  let shownAt = 0;
  function next() {
    // An Enter meant to hurry the balls along can land just as they stop: don't skip the result.
    if (run?.phase !== 'reveal' || performance.now() - shownAt < 250) return;
    if (run.mode === 'party') return partyNext();   // does nothing unless you're the host
    postAnswer(run.results[run.i]);
    run.i++;
    ask();
  }
  function dig() {
    if (run?.phase !== 'reveal' || digsLeft() < 1) return;
    run.hold = run.results[run.i];
    run.phase = 'dig';
    askScreen(DIG_TIME);
  }

  // Esc passes. Enter hurries a break along, then moves on, wherever the focus is.
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && !e.repeat && overlayEl.hidden && !e.target.closest?.('.chat-root') && (run?.phase === 'ask' || run?.phase === 'dig')) { e.preventDefault(); return settle(null, ''); }
    if (e.key !== 'Enter' || !overlayEl.hidden) return;
    if (e.repeat && run?.phase === 'reveal') return e.preventDefault();   // holding Enter down
    if (run?.phase === 'break') { e.preventDefault(); table.skip(); }
    else if (run?.phase === 'reveal' && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); next(); }
  });

  // ---------- The end of a round ----------

  const ballRow = results => `<div class="ob-balls">${results.map(r => ball(r.tier)).join('')}</div>`;
  const shareOf = (no, results) => `Oddball #${no}: ${total(results)}/${FULL}\n${results.map(r => (r.tier < 0 ? '✖️' : TIERS[r.tier].emoji)).join('')}\n${location.origin}${location.pathname}`;
  function shareButton(b, no, results) {
    const text = shareOf(no, results), said = t => { b.textContent = t; setTimeout(() => { b.textContent = 'Share'; }, 1600); };
    if (navigator.share && matchMedia('(pointer: coarse)').matches) navigator.share({ text }).catch(() => {});
    else (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => said('Copied!')).catch(() => said("Couldn't copy"));
  }

  function finishRun() {
    clearInterval(timer);
    const r = run, good = r.results.filter(x => x.tier >= 3).length;
    r.phase = 'over';
    if (r.mode !== 'duel') {
      rememberAnswers(r.results);
      const s = stats();
      s.rounds++; s.total += r.score; s.best = Math.max(s.best, r.score);
      for (const x of r.results) { if (x.tier < 0) s.misses++; else s.tiers[x.tier]++; if (x.dug) s.digs++; if (x.dug > 0) s.dug++; }
      if (r.mode === 'daily') { s.streak = s.last === r.no - 1 ? s.streak + 1 : 1; s.last = r.no; s.longest = Math.max(s.longest, s.streak); if (s.streak >= 7) Arcade.flag('oddball-streak'); }
      Arcade.save(STATS_KEY, s);
    }
    if (good === r.prompts.length) Arcade.flag('oddball-sweep');
    if (r.mode === 'daily') Arcade.flag('oddball-daily');
    if (r.no) saveDay(r.no, { results: r.results, score: r.score, done: true });
    const best = r.results.reduce((m, x) => (x.tier > (m?.tier ?? -1) ? x : m), null);
    card('', {}, { cls: 'gone' });
    table.rack(); table.mood('idle');
    Arcade.finish(ui, {
      score: r.score,
      title: r.no ? `Oddball #${r.no}` : r.mode === 'duel' ? 'Duel over' : 'Round over',
      html: `${ballRow(r.results)}<p>${best && best.tier >= 3 ? `Best shot: <b>${esc(best.show)}</b> (${TIERS[best.tier].name}).` : 'Nothing past the 2 ball. Think stranger!'}${r.mode === 'daily' && streakNow() > 1 ? ` ${streakNow()} days in a row.` : ''}</p>
        <div class="menu"><div class="row"><button class="btn secondary" type="button" data-see>Answers</button>${r.no ? '<button class="btn secondary" type="button" data-share>Share</button>' : ''}</div></div>`,
      button: r.no ? 'Menu' : 'Play again',
      onAction: r.no ? showMenu : startFree,
    });
    overlayEl.querySelector('[data-see]')?.addEventListener('click', () => answersPage(r));
    overlayEl.querySelector('[data-share]')?.addEventListener('click', e => shareButton(e.currentTarget, r.no, r.results));
    if (!r.no && !inDuel()) {
      overlayEl.querySelector('.panel')?.insertAdjacentHTML('beforeend', '<div class="menu" style="margin-top:8px"><button class="btn secondary" type="button" data-menu>Menu</button></div>');
      overlayEl.querySelector('[data-menu]')?.addEventListener('click', showMenu);
    }
    updateHud();
  }

  async function dayResults(no, saved) {
    ui.hide();
    run = null;
    card('<p class="ob-note">Counting everyone\'s answers…</p>');
    const prompts = E.dailyPrompts(PROMPTS, no, ROUND);
    const [counts] = await Promise.all([fetchCounts(no), ready(prompts)]);
    if (run) return;
    answersPage({ no, mode: 'done', prompts: E.addTwists(prompts, no * 1009), results: saved.results, score: saved.score, counts });
  }

  // Every prompt with your answer, what most people said, and good ones you could have had.
  function answersPage(r) {
    ui.hide();
    run = null;
    const rows = r.prompts.map((p, k) => {
      const mine = r.results[k], c = { ...(r.counts?.[p.id] || {}) };
      if (r.no && mine?.key && r.counts) c[mine.key] = (c[mine.key] || 0) + 1;   // you count too, now
      const n = Object.values(c).reduce((t, v) => t + v, 0);
      const alone = mine?.key && c[mine.key] === 1 && n >= 10;
      if (alone && r.no) Arcade.flag('oddball-unique');
      const pool = p.twist ? p.answers.filter(a => p.twist.x.has(a.key)) : p.answers;
      const could = [3, 4, 5].map(t => pool.find(a => E.tierOf(p.twist?.x.get(a.key) ?? a.x) === t && a.key !== mine?.key)).filter(Boolean);
      const top = n >= 3 ? Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([key, v]) => `${esc(p.byKey.get(key)?.show || key)} ${Math.round(v / n * 100)}%`) : pool.slice(0, 3).map(a => esc(a.show));
      return `<li>${ball(mine?.tier ?? -1)}<div><h3>${esc(p.q)}${p.twist ? ` <em>${esc(p.twist.text)}</em>` : ''}</h3>
        <p class="mine">${mine?.key ? esc(mine.show) : 'No answer'}<span>+${mine?.pts || 0}</span></p>
        <p>${n >= 3 ? `Most said (${n} players)` : 'Most would say'}: ${top.join(', ')}${alone ? '. <b>Only you said yours!</b>' : ''}</p>
        <p>Could have had: ${could.map(a => `<span class="nb">${ball(E.tierOf(p.twist?.x.get(a.key) ?? a.x), 'xs')} ${esc(a.show)}</span>`).join(' ')}</p></div></li>`;
    }).join('');
    el.innerHTML = `<section class="ob-card ob-page"><header><h2>${r.no ? `Oddball #${r.no}` : 'Your round'}</h2><strong>${r.score ?? total(r.results)}<small> / ${FULL}</small></strong></header>
      <ol class="ob-list">${rows}</ol>
      <div class="ob-row">${r.no ? '<button class="ob-btn plain" type="button" data-go="share">Share</button>' : '<button class="ob-btn plain" type="button" data-go="free">Play again</button>'}<button class="ob-btn" type="button" data-go="menu">Menu</button></div></section>`;
    const acts = { menu: showMenu, free: startFree, share: b => shareButton(b, r.no, r.results) };
    el.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => acts[b.dataset.go](b)));
    updateHud();
  }

  // ---------- Menus ----------

  const tierStrip = () => `<div class="ob-tiers">${TIERS.map((t, k) => `<span>${ball(k)}<b>${t.pts}</b><small>${t.name}</small></span>`).join('')}</div>`;
  const CHOICES = () => [['', 'Everything'], ...Object.entries(CATS).filter(([c]) => PROMPTS.filter(p => p.cat === c && p.known).length >= ROUND), ...(PROMPTS.some(p => !p.known) ? [['deep', 'Deep cuts']] : [])];
  function menuHtml() {
    const no = today(), d = days()[no], s = streakNow();
    const label = d?.done ? `See today's results` : d ? "Finish today's seven" : "Play today's seven";
    return `<p class="ob-lead">Name something that fits. Score for the answer <b>nobody else</b> thinks of.</p>${tierStrip()}
      <div class="menu"><button class="btn ob-daily" type="button" data-m="daily"><span>${label}</span><small>#${no} · ${d?.done ? `you scored ${d.score}` : dayName(no)}${s ? ` · ${s} day streak` : ''}</small></button></div>
      <div class="ob-pick" role="group" aria-label="Free play category">${CHOICES().map(([c, n]) => `<button type="button" data-cat="${c}" aria-pressed="${c === freeCat}">${n}</button>`).join('')}</div>
      <div class="menu"><button class="btn secondary" type="button" data-m="free">Free play</button>
        <div class="row"><button class="btn secondary" type="button" data-m="archive">Past days</button><button class="btn secondary" type="button" data-m="stats">Stats</button><button class="btn secondary" type="button" data-m="how">How to play</button></div></div>
      ${party ? party.html('Party room · same prompt, matching answers cancel out') : ''}`;
  }
  function wireMenu(panel) {
    const acts = { daily: () => startDay(today()), free: startFree, archive: () => showArchive(), stats: showStats, how: showHow };
    panel.classList.add('ob-menu');
    panel.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => acts[b.dataset.m]()));
    panel.querySelectorAll('[data-cat]').forEach(b => b.addEventListener('click', () => { freeCat = b.dataset.cat; panel.querySelectorAll('[data-cat]').forEach(x => x.setAttribute('aria-pressed', x === b)); }));
    party?.wire(panel);
  }
  // Read afresh each time the menu shows (Versus adds its duel button to it).
  const intro = { get title() { return 'Oddball'; }, get html() { return menuHtml(); }, button: null, onRender: wireMenu };
  function idle() {
    clearInterval(timer);
    run = null;
    card('', {}, { cls: 'gone' });
    table.rack(); table.mood('idle');
    updateHud();
  }
  function showMenu() {
    if (party?.on) party.leave(false);
    idle();
    if (typeof Versus !== 'undefined') Versus.showIntro(); else ui.show(intro);
  }
  function sub(title, html, wire) {
    ui.show({ title, html, button: 'Back', onAction: showMenu, onRender: p => { p.classList.add('ob-menu'); wire?.(p); } });
  }
  function showArchive(from = today()) {
    const saved = days(), list = [];
    for (let no = from; no > Math.max(0, from - 28); no--) { const d = saved[no]; list.push(`<button type="button" data-no="${no}" class="${d?.done ? 'done' : d ? 'part' : ''}"><b>#${no}</b><span>${dayName(no)}</span><em>${d?.done ? d.score : d ? '…' : ''}</em></button>`); }
    sub('Past days', `<div class="ob-days">${list.join('')}</div><div class="menu"><div class="row"><button class="btn secondary" type="button" data-newer ${from >= today() ? 'disabled' : ''}>Newer</button><button class="btn secondary" type="button" data-older ${from <= 28 ? 'disabled' : ''}>Older</button></div></div>`, p => {
      p.querySelectorAll('[data-no]').forEach(b => b.addEventListener('click', () => startDay(+b.dataset.no)));
      p.querySelector('[data-newer]').addEventListener('click', () => showArchive(Math.min(today(), from + 28)));
      p.querySelector('[data-older]').addEventListener('click', () => showArchive(from - 28));
    });
  }
  function showStats() {
    const s = stats(), most = Math.max(1, ...s.tiers);
    sub('Stats', `<div class="ob-stats"><span><b>${s.rounds}</b>rounds</span><span><b>${s.rounds ? Math.round(s.total / s.rounds) : 0}</b>average</span><span><b>${s.best}</b>best</span><span><b>${streakNow(s)}</b>day streak</span><span><b>${s.longest}</b>longest</span><span><b>${s.dug}/${s.digs}</b>digs landed</span></div>
      <div class="ob-bars">${TIERS.map((t, k) => `<div>${ball(k, 'xs')}<span>${t.name}</span><i><u style="width:${s.tiers[k] / most * 100}%;background:${t.color}"></u></i><b>${s.tiers[k]}</b></div>`).join('')}</div>`);
  }
  function showHow() {
    sub('How to play', `${tierStrip()}<ul>
      <li><b>Seven prompts, ${TIME} seconds each.</b> One right answer counts. Typos are fine.</li>
      <li><b>Rarer is better.</b> A hundred balls are a hundred players: the fewer left on the table, the more you score. The last prompt counts double.</li>
      <li><b>Twists</b> add a rule about the letters. An answer that fits the prompt but not the twist costs nothing.</li>
      <li><b>Dig deeper</b> twice a round: give up your answer to hunt for a rarer one. Miss and you keep half.</li>
      <li><b>Answers not on our list</b> cost ${WRONG_COST} seconds.</li>
      <li><b>Used it before?</b> An answer from one of your earlier rounds counts one ball lower.</li></ul>`);
  }

  // ---------- Party rooms: everyone on the same prompt ----------

  // While in a round: { players: [{ slot, name, bot, gone, score }], ans: { slot: {i, key, tier} }, shown }
  let P = null, hostTimer = null, botTimers = [];
  const party = typeof Party === 'undefined' ? null : Party.create({
    ui, title: 'Oddball', max: 8, min: 2,
    bots: n => Math.max(0, 4 - n),
    botNames: ['Pip', 'Zuzu', 'Moxie', 'Fizz'],
    onStart(m) {
      stopParty();
      P = { players: m.roster.map(p => ({ ...p, score: 0 })), ans: {}, want: -1, loaded: false };
      run = { mode: 'party', results: [], i: 0, score: 0, used: new Set() };
      const rnd = E.rng(m.seed), pool = E.shuffled(PROMPTS.filter(p => p.known), rnd), prompts = [];
      for (const p of pool) if (prompts.length < PARTY_ROUND && !prompts.some(q => q.cat === p.cat)) prompts.push(p);
      for (const p of pool) if (prompts.length < PARTY_ROUND && !prompts.includes(p)) prompts.push(p);
      begin(run, prompts, m.seed);
    },
    onEvent(from, type, d) {
      if (!P || !run || !d) return;
      const host = from === hostSlot();
      if (type === 'ask' && host) { P.want = d.i | 0; if (P.loaded) partyAsk(P.want); }
      else if (type === 'ans') {
        const slot = host && d.b != null ? d.b : from;
        if ((d.i | 0) !== run.i && run.phase !== 'load') return;
        P.ans[slot] = { i: d.i | 0, key: String(d.key || '').slice(0, 32), tier: Math.max(-1, Math.min(TOP, d.tier | 0)) };
        seats(); allIn();
      } else if (type === 'rev' && host) partyReveal(d);
    },
    onLeft(slot) { const p = P?.players.find(x => x.slot === slot); if (p) { p.gone = true; seats(); allIn(); } },
    onHost() {
      if (!P || !run) return;
      if (run.phase === 'reveal' || run.phase === 'break') hostTimer = setTimeout(partyNext, 6000);
      else if (P.loaded) { if (P.want < 0) hostAsk(0); else hostWatch(); }
    },
    onEnd(res) { stopParty(); idle(); Arcade.countPlay(); Arcade.flag('online-match'); const me = res?.rows?.[0]; if (me?.slot === party.me && me.pts > 0) Arcade.flag('oddball-party'); },
    onRoom() { stopParty(); idle(); },
    onExit() { stopParty(); showMenu(); },
  });
  const hostSlot = () => party.host;
  function stopParty() { clearTimeout(hostTimer); botTimers.forEach(clearTimeout); botTimers = []; P = null; }

  function partyReady() {
    if (!P) return;
    P.loaded = true;
    if (party.isHost) hostAsk(P.want < 0 ? 0 : P.want);
    else if (P.want >= 0) partyAsk(P.want);
    else card('<p class="ob-note">Waiting for the host…</p>', {}, { top: topHtml() });
  }
  function hostAsk(i) {
    P.want = i;
    party.send('ask', { i });
    partyAsk(i);
    hostWatch();
  }
  // The host's clock for the prompt, and the bots' answers.
  function hostWatch() {
    clearTimeout(hostTimer); botTimers.forEach(clearTimeout); botTimers = [];
    const i = run.i, p = run.prompts[i];
    hostTimer = setTimeout(() => hostReveal(i), Math.max(1000, run.deadline - performance.now() + 900));
    for (const b of P.players.filter(x => x.bot && !P.ans[x.slot])) botTimers.push(setTimeout(() => {
      if (!P || run.i !== i || run.phase !== 'ask') return;
      const pool = p.twist ? p.answers.filter(a => p.twist.x.has(a.key)) : p.answers;
      // Bots know the better-known half of the rarity scale, and draw a blank now and then.
      const want = Math.random() ** 1.3 * 0.85, a = Math.random() < 0.12 ? null : pool.reduce((m, q) => (Math.abs((p.twist?.x.get(q.key) ?? q.x) - want) < Math.abs((p.twist?.x.get(m.key) ?? m.x) - want) ? q : m), pool[0]);
      const rec = { i, key: a?.key || '', tier: a ? E.rarity(p, a).tier : -1 };
      P.ans[b.slot] = rec;
      party.send('ans', { ...rec, b: b.slot });
      seats(); allIn();
    }, 5000 + Math.random() * 14000));
  }
  function partyAsk(i) {
    if (!P || run.i === i && run.phase === 'ask') return;
    run.i = i; run.phase = 'ask'; run.locked = false; run.hold = null;
    P.ans = {};
    askScreen(TIME);
    seats();
  }
  // Your answer is in: wait for the others.
  function partyAnswer(ans, r) {
    if (!P || P.ans[party.me]) return;
    const rec = { i: run.i, key: ans?.key || '', tier: ans ? r.tier : -1 };
    run.locked = true;
    P.ans[party.me] = rec;
    P.mine = { show: ans?.show || '', share: r?.share || 0 };
    party.send('ans', rec);
    el.querySelector('[data-form]')?.remove();
    el.querySelector('.ob-pass')?.remove();
    const msg = el.querySelector('[data-msg]');
    if (msg) { msg.className = 'ob-msg'; msg.innerHTML = ans ? `Locked in: <b>${esc(ans.show)}</b>` : 'No answer this time.'; }
    table.mood('idle');
    tone({ freq: 440, to: 660, dur: 0.1, type: 'triangle', vol: 0.05 });
    seats(); allIn();
  }
  function seats() {
    const box = el.querySelector('[data-seats]');
    if (box && P) box.innerHTML = P.players.filter(p => !p.gone).map(p => `<span class="${P.ans[p.slot] ? 'in' : ''}">${esc(p.name)}<b>${p.score}</b></span>`).join('');
  }
  function allIn() {
    if (!P || !party.isHost || run.phase !== 'ask') return;
    if (P.players.every(p => p.gone || P.ans[p.slot])) { clearTimeout(hostTimer); hostTimer = setTimeout(() => hostReveal(run?.i), 500); }
  }
  // The host settles it: matching answers cancel out.
  function hostReveal(i) {
    if (!P || !party.isHost || run.i !== i || run.phase !== 'ask') return;
    const count = {}, a = {};
    for (const p of P.players) { const r = P.ans[p.slot]; if (r?.key && !p.gone) count[r.key] = (count[r.key] || 0) + 1; }
    for (const p of P.players) { const r = P.ans[p.slot]; a[p.slot] = { key: r?.key || '', tier: r?.key ? r.tier : -1, clash: r?.key && count[r.key] > 1 ? 1 : 0 }; }
    const d = { i, a, scores: Object.fromEntries(P.players.map(p => [p.slot, p.score])) };
    party.send('rev', d);
    partyReveal(d);
    clearTimeout(hostTimer);
    hostTimer = setTimeout(partyNext, 8500);
  }
  function partyReveal(d) {
    if (!P || !run?.prompts || !P.loaded || !d.a) return;
    clearInterval(timer);
    run.i = d.i | 0; run.phase = 'break'; run.locked = false;
    const p = run.prompts[run.i];
    if (!p) return;
    const rows = P.players.filter(x => !x.gone).map(x => {
      const r = d.a[x.slot] || { key: '', tier: -1 }, pts = r.clash ? 0 : worth(Math.min(TOP, r.tier), run.i);
      x.score = (d.scores?.[x.slot] | 0) + pts;
      return { x, r, pts, show: p.byKey.get(r.key)?.show || '' };
    }).sort((a, b) => b.pts - a.pts || b.r.tier - a.r.tier);
    const me = rows.find(r => r.x.slot === party.me);
    run.results[run.i] = { tier: me && !me.r.clash ? me.r.tier : -1, pts: me?.pts || 0 };
    run.score = me?.x.score || 0;
    card(`<h2 class="ob-q small">${esc(p.q)}</h2>${twistHtml(p)}
      <ul class="ob-table">${rows.map(({ x, r, pts, show }, k) => `<li style="--i:${k}" class="${x.slot === party.me ? 'me' : ''}${r.clash ? ' clash' : ''}">${ball(r.clash ? -1 : r.tier)}<span><b>${esc(x.name)}</b>${show ? esc(show) : 'no answer'}${r.clash ? ' · clash!' : ''}</span><strong>+${pts}</strong><em>${x.score}</em></li>`).join('')}</ul>
      ${party.isHost ? `<div class="ob-row"><button class="ob-btn" type="button" data-go="next">${run.i + 1 >= run.prompts.length ? 'Final scores' : 'Next'}</button></div>` : ''}`,
    { next: () => { clearTimeout(hostTimer); partyNext(); } }, { top: topHtml() });
    const good = me && !me.r.clash && me.r.tier >= 0;
    table.mood(good ? (me.r.tier >= 4 ? 'wow' : 'idle') : 'sad');
    if (good) { table.strike({ remain: hundred(P.mine?.share ?? 0), party: me.r.tier === TOP }); chime(me.r.tier); }
    else tone({ freq: 200, to: 130, dur: 0.22, type: 'sine', vol: 0.05 });
    run.phase = 'reveal';
    updateHud();
  }
  function partyNext() {
    clearTimeout(hostTimer);
    if (!P || !party.isHost) return;
    if (run.i + 1 < run.prompts.length) return hostAsk(run.i + 1);
    const rank = P.players.filter(p => !p.gone).sort((a, b) => b.score - a.score);
    party.end({ title: rank[0]?.score ? `${rank[0].name} wins!` : 'Nobody scored', rows: rank.map(p => ({ name: p.name, text: `${p.score} points`, win: p.score === rank[0].score && p.score > 0, slot: p.slot, pts: p.score })) });
  }

  // ---------- Go ----------

  idle();
  if (typeof Versus !== 'undefined') Versus.attach({ ui, start: startFree, score: () => run?.score || 0, intro });
  else ui.show(intro);
  party?.autoJoin();
  // For tests (tools/oddball-bank/play.mjs).
  window.__oddball = { PROMPTS, today, get run() { return run; }, get P() { return P; }, party, startDay, startFree, showMenu, table };
})();
