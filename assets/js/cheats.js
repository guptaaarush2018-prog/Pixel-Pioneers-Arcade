// Hidden cheat codes for the arcade. Listens globally for classic code sequences
// (Konami, secret words) and rewards the player. Safe: only grants cosmetic/ticket
// rewards and toggles themes; never bypasses auth or scores.
(() => {
  const CODES = {
    // Pays once per player. The marker sits with the tickets, so it follows the account backup.
    'konami': () => {
      if (localStorage.getItem('ppa:cheat:konami')) return flash('KONAMI! Already claimed');
      try { localStorage.setItem('ppa:cheat:konami', '1'); } catch { return; }
      Arcade.addTickets?.(500);
      flash('KONAMI! +500 tickets');
    },
    'iddqd': () => { document.body.classList.toggle('godmode'); flash('IDDQD'); },
    'matrix': () => { document.body.classList.toggle('matrix'); flash('MATRIX'); },
    'rainbow': () => { document.body.classList.toggle('rainbow'); flash('RAINBOW'); },
    'party': () => { document.body.classList.toggle('party'); flash('PARTY'); },
  };
  const SEQ = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','b','a'];
  let buf = [];
  let word = '';
  function flash(msg){ const el = document.createElement('div'); el.className='cheat-flash'; el.textContent=msg; document.body.appendChild(el); setTimeout(()=>el.remove(),1800); }
  document.addEventListener('keydown', e => {
    // Typing in chat or any other box isn't a code.
    const el = e.target;
    if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) { buf = []; word = ''; return; }
    // Konami
    buf.push(e.key); if (buf.length > SEQ.length) buf.shift();
    if (buf.join(',') === SEQ.join(',')) { CODES.konami(); buf=[]; }
    // word codes
    if (e.key.length === 1 && /[a-z]/i.test(e.key)) {
      word = (word + e.key.toLowerCase()).slice(-12);
      for (const c in CODES) {
        if (word.endsWith(c) && c !== 'konami') { CODES[c](); word=''; break; }
      }
    }
  });
  // expose for debugging-free discovery via console (no-op hint)
  window.PPA_CHEATS = Object.keys(CODES);
})();
