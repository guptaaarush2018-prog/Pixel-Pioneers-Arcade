/* The casino floor: slots, roulette, blackjack, video poker, high dice and the big wheel, played
   with the game's pretend cash. Winnings change cash only, never lifetime earnings, so the
   leaderboard can't be gambled up. */
const GCCasino = (() => {
  const BETS = [50, 200, 1000, 5000];
  const rand = n => Math.floor(Math.random() * n);
  const money = n => '$' + Math.floor(n).toLocaleString();

  // ---------- Rules (pure, so they can be tested) ----------

  const REEL = ['🍒', '🍒', '🍒', '🍒', '🍋', '🍋', '🍋', '🔔', '🔔', '⭐', '💎'];
  const TRIPLE = { '🍒': 6, '🍋': 10, '🔔': 20, '⭐': 40, '💎': 100 };
  // Returns what comes back for a stake of 1 (the stake itself included).
  function slotPay([a, b, c]) {
    if (a === b && b === c) return TRIPLE[a];
    const cherries = [a, b, c].filter(x => x === '🍒').length;
    return cherries === 2 ? 1 : 0;
  }

  const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  const ROULETTE = {
    red: { name: 'Red', pays: 2, wins: n => RED.has(n) },
    black: { name: 'Black', pays: 2, wins: n => n > 0 && !RED.has(n) },
    even: { name: 'Even', pays: 2, wins: n => n > 0 && n % 2 === 0 },
    odd: { name: 'Odd', pays: 2, wins: n => n % 2 === 1 },
    low: { name: '1–18', pays: 2, wins: n => n >= 1 && n <= 18 },
    dozen: { name: '25–36', pays: 3, wins: n => n >= 25 },
    zero: { name: 'Zero', pays: 36, wins: n => n === 0 },
  };

  const deck = () => {
    const d = [];
    for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) d.push({ r, s });
    for (let i = d.length - 1; i > 0; i--) { const j = rand(i + 1); [d[i], d[j]] = [d[j], d[i]]; }
    return d;
  };
  const label = c => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[c.r] || c.r) + '♠♥♦♣'[c.s];
  function total(hand) {
    let t = 0, aces = 0;
    for (const c of hand) { t += Math.min(10, c.r); if (c.r === 1) aces++; }
    return aces && t + 10 <= 21 ? t + 10 : t;
  }

  // Jacks or better.
  function pokerHand(h) {
    const ranks = h.map(c => c.r).sort((a, b) => a - b);
    const counts = {};
    for (const r of ranks) counts[r] = (counts[r] || 0) + 1;
    const groups = Object.values(counts).sort((a, b) => b - a);
    const flush = h.every(c => c.s === h[0].s);
    const broadway = ranks.join() === '1,10,11,12,13';
    const straight = broadway || (groups[0] === 1 && ranks[4] - ranks[0] === 4);
    if (straight && flush) return broadway ? ['Royal flush', 250] : ['Straight flush', 50];
    if (groups[0] === 4) return ['Four of a kind', 25];
    if (groups[0] === 3 && groups[1] === 2) return ['Full house', 9];
    if (flush) return ['Flush', 6];
    if (straight) return ['Straight', 4];
    if (groups[0] === 3) return ['Three of a kind', 3];
    if (groups[0] === 2 && groups[1] === 2) return ['Two pair', 2];
    if (Object.entries(counts).some(([r, n]) => n === 2 && (+r === 1 || +r >= 11))) return ['Jacks or better', 1];
    return ['Nothing', 0];
  }

  const WHEEL = [0, 2, 0, 1, 0, 2, 0, 1, 0, 0, 0, 1, 0, 3, 0, 2, 0, 1, 0, 5];

  // ---------- The floor ----------
  // host: { ui, name, cash(), pay(delta), played(game, net), leave() }
  function open(host) {
    let bet = BETS[0], game = null, note = '', st = null;

    const GAMES = {
      slots: { icon: '🎰', name: 'Slots', blurb: 'Three of a kind pays up to 100×' },
      roulette: { icon: '🎡', name: 'Roulette', blurb: 'Colors and dozens, or 36× on zero' },
      blackjack: { icon: '🃏', name: 'Blackjack', blurb: 'Dealer stands on 17, blackjack pays 3:2' },
      poker: { icon: '♠️', name: 'Video Poker', blurb: 'Jacks or better' },
      dice: { icon: '🎲', name: 'High Dice', blurb: 'Beat the house roll; ties go to the house, doubles pay 3×' },
      wheel: { icon: '🛞', name: 'Big Wheel', blurb: 'One spin, up to 5×' },
    };

    // Takes the stake up front; settle() hands back the winnings.
    function stake(amount = bet) {
      if (host.cash() < amount) { note = 'Not enough cash for that bet.'; return false; }
      host.pay(-amount);
      return true;
    }
    function settle(back, wagered, text) {
      back = Math.floor(back);
      if (back > 0) host.pay(back);
      const net = back - wagered;
      note = `${text} ${net > 0 ? `You win ${money(net)}.` : net < 0 ? `You lose ${money(-net)}.` : 'Your stake comes back.'}`;
      host.played(game, net);
    }
    const big = t => `<p style="font-size:34px;margin:6px 0;letter-spacing:4px">${t}</p>`;
    const button = (act, text, off) => `<button class="btn secondary" type="button" data-c="${act}" ${off ? 'disabled' : ''}>${text}</button>`;

    const PLAY = {
      slots() {
        if (!stake()) return;
        const reels = [0, 1, 2].map(() => REEL[rand(REEL.length)]);
        st = { reels };
        settle(bet * slotPay(reels), bet, reels.join(' '));
      },
      roulette(pick) {
        const R = ROULETTE[pick];
        if (!R || !stake()) return;
        const n = rand(37);
        st = { n };
        settle(R.wins(n) ? bet * R.pays : 0, bet, `The ball lands on ${n}.`);
      },
      deal() {
        if (!stake()) return;
        const d = deck();
        st = { d, me: [d.pop(), d.pop()], house: [d.pop(), d.pop()], wagered: bet, live: true };
        note = '';
        if (total(st.me) === 21) PLAY.stand();
      },
      hit() {
        st.me.push(st.d.pop());
        if (total(st.me) >= 21) PLAY.stand();
      },
      double() {
        if (!stake(st.wagered)) return;
        st.wagered *= 2;
        st.me.push(st.d.pop());
        PLAY.stand();
      },
      stand() {
        st.live = false;
        const me = total(st.me), natural = me === 21 && st.me.length === 2;
        if (me <= 21 && !natural) while (total(st.house) < 17) st.house.push(st.d.pop());
        const h = total(st.house), houseNatural = h === 21 && st.house.length === 2;
        const back = me > 21 ? 0 : natural ? (houseNatural ? st.wagered : st.wagered * 2.5) : houseNatural ? 0 : h > 21 || me > h ? st.wagered * 2 : me === h ? st.wagered : 0;
        settle(back, st.wagered, me > 21 ? 'Bust.' : natural ? 'Blackjack!' : `${me} against ${h}.`);
      },
      pdeal() {
        if (!stake()) return;
        const d = deck();
        st = { d, hand: d.splice(0, 5), held: [false, false, false, false, false], wagered: bet, live: true };
        note = 'Tap the cards to keep, then draw.';
      },
      hold(i) { st.held[+i] = !st.held[+i]; },
      draw() {
        st.hand = st.hand.map((c, i) => (st.held[i] ? c : st.d.pop()));
        st.live = false;
        const [name, mult] = pokerHand(st.hand);
        settle(st.wagered * mult, st.wagered, name + '.');
      },
      dice() {
        if (!stake()) return;
        const roll = () => [1 + rand(6), 1 + rand(6)];
        const me = roll(), house = roll(), a = me[0] + me[1], b = house[0] + house[1];
        st = { me, house };
        settle(a > b ? bet * (me[0] === me[1] ? 3 : 2) : 0, bet, `You ${a}, house ${b}.`);
      },
      wheel() {
        if (!stake()) return;
        const m = WHEEL[rand(WHEEL.length)];
        st = { m };
        settle(bet * m, bet, `The wheel stops on ${m}×.`);
      },
    };

    function table() {
      const die = n => '⚀⚁⚂⚃⚄⚅'[n - 1];
      const dealing = st && st.live;
      switch (game) {
        case 'slots': return `${big(st ? st.reels.join(' ') : '❔ ❔ ❔')}<div class="menu">${button('slots', 'Spin')}</div>`;
        case 'roulette': return `${big(st ? `${st.n === 0 ? '🟢' : RED.has(st.n) ? '🔴' : '⚫'} ${st.n}` : '⚪')}<div class="menu">${Object.entries(ROULETTE).map(([id, R]) => button(`roulette:${id}`, `${R.name} ${R.pays}×`)).join('')}</div>`;
        case 'blackjack': {
          if (!st) return `<div class="menu">${button('deal', 'Deal')}</div>`;
          const house = st.live ? `${label(st.house[0])} 🂠` : `${st.house.map(label).join(' ')} (${total(st.house)})`;
          return `<p>Dealer: <b>${house}</b></p><p>You: <b>${st.me.map(label).join(' ')}</b> (${total(st.me)})</p><div class="menu">${st.live ? button('hit', 'Hit') + button('stand', 'Stand') + button('double', 'Double', st.me.length > 2 || host.cash() < st.wagered) : button('deal', 'Deal again')}</div>`;
        }
        case 'poker': {
          if (!st) return `<div class="menu">${button('pdeal', 'Deal')}</div>`;
          const cards = st.hand.map((c, i) => `<button class="btn ${st.held[i] ? '' : 'secondary'}" type="button" data-c="hold:${i}" ${st.live ? '' : 'disabled'}>${label(c)}</button>`).join('');
          return `<div style="display:flex;gap:6px;justify-content:center;margin:8px 0">${cards}</div><div class="menu">${st.live ? button('draw', 'Draw') : button('pdeal', 'Deal again')}</div>`;
        }
        case 'dice': return `${big(st ? `${st.me.map(die).join('')} vs ${st.house.map(die).join('')}` : '🎲 🎲')}<div class="menu">${button('dice', 'Roll')}</div>`;
        case 'wheel': return `${big(st ? `${st.m}×` : '🛞')}<div class="menu">${button('wheel', 'Spin the wheel')}</div>`;
        default: return `<div class="gc-list">${Object.entries(GAMES).map(([id, g]) => `<div class="gc-row"><span class="gc-ico">${g.icon}</span><span class="gc-info"><b>${g.name}</b><small>${g.blurb}</small></span><button class="btn gc-buy" type="button" data-c="sit:${id}">Play</button></div>`).join('')}</div>`;
      }
    }

    function show() {
      // A hand in progress has to be finished: the stake is already on the table.
      const dealing = !!(st && st.live);
      host.ui.show({
        title: `🎰 ${game ? GAMES[game].name : host.name}`,
        html: `<p class="gc-cash">${money(host.cash())}</p>
          ${game ? `<div class="gc-tabs">${BETS.map(b => `<button class="btn ${b === bet ? '' : 'secondary'}" type="button" data-c="bet:${b}" ${dealing ? 'disabled' : ''}>${money(b)}</button>`).join('')}</div>` : ''}
          ${table()}<p style="min-height:1.4em">${note}</p>
          <p class="muted-note">Pretend cash only. Winnings don't count toward your leaderboard score.</p>`,
        button: dealing ? 'Finish the hand first' : game ? 'Back to the floor' : 'Leave the casino',
        onAction: () => {
          if (dealing) return show();
          if (game) { game = null; st = null; note = ''; return show(); }
          host.leave();
        },
        onRender: panel => panel.querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', () => {
          const [act, arg] = b.dataset.c.split(':');
          if (act === 'sit') { game = arg; st = null; note = ''; }
          else if (act === 'bet') bet = +arg;
          else PLAY[act](arg);
          show();
        })),
      });
    }
    show();
  }

  return { open, slotPay, pokerHand, total, ROULETTE, WHEEL, REEL };
})();
