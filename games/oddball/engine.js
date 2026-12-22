/* Oddball's rules, with no screen or network in them (game.js draws, this decides):
   the prompt bank, matching what was typed to an answer, how rare an answer is, the twists,
   and which prompts a day gets. tools/oddball-bank/test.js runs it under Node. */
const Oddball = (() => {
  // Rarity tiers, commonest first. `x` is where the tier ends on the 0-1 rarity scale (0 is the
  // best-known answer on the list, 1 the least known); `share` is the fewest players, out of
  // everyone, who'd say an answer in the tier.
  const TIERS = [
    { name: 'Common', pts: 10, x: 0.22, share: 0.108, ball: 0, color: '#f3ead6', emoji: '⚪' },
    { name: 'Familiar', pts: 25, x: 0.42, share: 0.038, ball: 1, color: '#ffc93c', emoji: '🟡' },
    { name: 'Uncommon', pts: 45, x: 0.6, share: 0.015, ball: 2, color: '#3f8efc', emoji: '🔵' },
    { name: 'Rare', pts: 70, x: 0.76, share: 0.0065, ball: 3, color: '#f0474f', emoji: '🔴' },
    { name: 'Very rare', pts: 95, x: 0.9, share: 0.003, ball: 4, color: '#9b5de5', emoji: '🟣' },
    { name: 'Oddball', pts: 125, x: 1.01, share: 0, ball: 8, color: '#16161c', emoji: '⚫' },
  ];
  const TOP = TIERS.length - 1;
  const CATS = {
    film: 'Film & TV', music: 'Music', books: 'Books & games', sport: 'Sport',
    people: 'People', world: 'Around the world', nature: 'Nature & science', things: 'Food & things',
  };
  const MIN_ANSWERS = 15;   // shorter lists are too easy to learn by heart

  // ---------- Text ----------

  const plain = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/&/g, ' and ').trim();
  const norm = s => plain(s).replace(/^(the|a|an)\s+/, '').replace(/[^a-z0-9]/g, '');
  // Plurals count as the same answer ("cookies" = "cookie", "berries" = "berry").
  const stem = k => (k.length > 4 && k.endsWith('ies') ? k.slice(0, -3) + 'y'
    : k.length > 4 && /(ss|x|z|ch|sh)es$/.test(k) ? k.slice(0, -2)
    : k.length > 3 && k.endsWith('s') && !k.endsWith('ss') && !k.endsWith('us') ? k.slice(0, -1) : k);
  const words = s => plain(s).split(/[^a-z0-9]+/).filter(Boolean);

  // Edit distance, stopping past `max`; swapping two neighbouring letters counts as one typo.
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let pp = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let low = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (pp && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], pp[j - 2] + 1);
        low = Math.min(low, cur[j]);
      }
      if (low > max) return max + 1;
      pp = prev;
      prev = cur;
    }
    return prev[b.length];
  }

  // ---------- Prompts ----------

  // The rarity of place `rank` (from 1) on a list of `n`. A log scale: the step from the 1st to
  // the 5th best-known answer matters more than from the 101st to the 105th.
  const rankX = (rank, n) => Math.min(1, Math.log(rank) / Math.log(Math.max(20, Math.min(400, n))));
  const MID = [0.1, 0.32, 0.51, 0.68, 0.83, 0.95];   // the middle of each tier

  function blank(p) { return { twist: null, answers: [], keys: new Map(), byKey: new Map(), ready: false, ...p }; }
  function addAnswer(p, x, names) {
    const key = norm(names[0]).slice(0, 32);
    if (!key || p.byKey.has(key)) return;
    const ans = { key, show: names[0], x };
    p.answers.push(ans);
    p.byKey.set(key, ans);
    for (const n of names) { const k = stem(norm(n)); if (k && !p.keys.has(k)) p.keys.set(k, ans); }
  }
  // A hand-written prompt: up to five groups, commonest first. The last group is split between the
  // top two tiers however many groups there are (half the prompts have three or four, and those
  // could never make an Oddball), and answers the bank adds are rarer than anything written by hand.
  function handPrompt(raw) {
    const p = blank({ id: raw.id, q: raw.q, cat: raw.cat || 'things', known: true, hand: true });
    const groups = raw.a.split('|'), last = Math.min(4, groups.length - 1);
    groups.forEach((group, g) => {
      const list = group.split(',').map(r => r.split('/').map(s => s.trim()).filter(Boolean)).filter(r => r.length);
      list.forEach((names, i) => addAnswer(p, MID[g < last ? g : i < list.length / 2 ? 4 : 5], names.map((n, k) => (k ? n : n.replace(/(^|[\s-])([a-zà-ÿ])/g, (_, a, b) => a + b.toUpperCase())))));
    });
    p.ready = true;
    return p;
  }
  // A bank prompt's answers, best known first: [[shown name, other spellings...]].
  function fill(p, rows) {
    if (p.hand) rows.forEach(names => addAnswer(p, MID[5], names));
    else rows.forEach((names, i) => addAnswer(p, rankX(i + 1, rows.length), names));
    p.ready = true;
  }

  // The answer a guess means, or null. Exact spellings first, then a typo or two in longer
  // words, then part of a longer name ("phantom menace") when only one answer has it.
  function match(p, text) {
    const k = stem(norm(text));
    if (!k) return null;
    if (p.keys.has(k)) return p.keys.get(k);
    const max = k.length >= 9 ? 2 : k.length >= 5 ? 1 : 0;
    let best = null, bd = max + 1;
    if (max) for (const [key, ans] of p.keys) {
      if (/\d/.test(key + k) && key.replace(/\D/g, '') !== k.replace(/\D/g, '')) continue;   // "Rocky 3" isn't a typo of "Rocky 4"
      const d = lev(k, key, max);
      if (d < bd) { bd = d; best = ans; }
    }
    if (best) return best;
    const w = words(text).filter((x, i) => i || !/^(the|a|an)$/.test(x)), typed = w.join(' ');
    if (typed.length < 5) return null;
    const asked = new Set(words(p.q));
    if (w.every(x => asked.has(x) || x.length < 3)) return null;
    let hit = null;
    for (const ans of p.answers) {
      if (!(' ' + words(ans.show).join(' ') + ' ').includes(' ' + typed + ' ')) continue;
      if (hit) return null;
      hit = ans;
    }
    return hit;
  }

  // ---------- Twists: an extra rule on some prompts, so a memorised answer isn't enough ----------

  const letters = s => norm(s).replace(/[^a-z]/g, '');
  const people = p => !!p.people;
  const names = s => { const w = words(s).filter(x => !/^(jr|sr|ii|iii|iv)$/.test(x)); return [w[0], w[w.length - 1]]; };
  const TWISTS = {
    start: { text: (v, p) => (people(p) ? `First or last name starts with ${v.toUpperCase()}` : `Starts with ${v.toUpperCase()}`),
      ok: (s, v, p) => (people(p) ? names(s).some(n => n && n[0] === v) : letters(s)[0] === v), vals: 'abcdefghijklmnoprstvw'.split('') },
    end: { text: v => `Ends with ${v.toUpperCase()}`, ok: (s, v) => letters(s).endsWith(v), vals: 'adeghiklnorsty'.split('') },
    has: { text: v => `Has the letter ${v.toUpperCase()} in it`, ok: (s, v) => letters(s).includes(v), vals: 'bfgjkpvwxyz'.split('') },
    not: { text: v => `No letter ${v.toUpperCase()} in it`, ok: (s, v) => !letters(s).includes(v), vals: ['e', 'a', 'o', 'i'] },
    twin: { text: () => 'Has a double letter', ok: s => words(s).some(w => /([a-z])\1/.test(w)), vals: [1] },
    long: { text: v => `${v} letters or more`, ok: (s, v) => letters(s).length >= v, vals: [10, 12, 14] },
    short: { text: v => `${v} letters or fewer`, ok: (s, v) => letters(s).length <= v, vals: [4, 5, 6] },
    two: { text: () => 'Exactly two words', ok: s => words(s.replace(/['’.]/g, '')).length === 2, vals: [1], skip: people },
    pair: { text: () => 'First and last name start with the same letter', ok: s => { const [a, b] = names(s); return a !== undefined && a !== b && a[0] === b[0]; }, vals: [1], only: people },
  };
  // A copy of a loaded prompt with a twist that leaves enough answers (at least 12, some of them
  // well known) and rules out most of the obvious ones. The prompt itself when none does.
  function twisted(p, rnd) {
    const kinds = Object.keys(TWISTS).filter(k => !TWISTS[k].skip?.(p) && (!TWISTS[k].only || TWISTS[k].only(p)));
    for (let tries = 0; tries < 24; tries++) {
      const kind = kinds[Math.floor(rnd() * kinds.length)], t = TWISTS[kind], v = t.vals[Math.floor(rnd() * t.vals.length)];
      const fits = p.answers.filter(a => t.ok(a.show, v, p));
      if (fits.length < 12 || fits.length > p.answers.length * 0.5) continue;
      if (p.answers.slice(0, 40).filter(a => t.ok(a.show, v, p)).length < 5) continue;
      if (p.answers.slice(0, 5).filter(a => t.ok(a.show, v, p)).length > 2) continue;
      // Half its place on the whole list, half its place among those that fit, stretched so the
      // rarest one left is always an Oddball.
      const raw = fits.map((a, i) => (a.x + rankX(i + 1, fits.length)) / 2), top = Math.max(...raw);
      const x = new Map(fits.map((a, i) => [a.key, raw[i] / top]));
      return { ...p, twist: { kind, v, text: t.text(v, p), x } };
    }
    return p;
  }
  // Does this answer meet the twist, as shown or as typed?
  function fits(p, ans, typed = '') {
    if (!p.twist) return true;
    const t = TWISTS[p.twist.kind];
    return p.twist.x.has(ans.key) || (!people(p) && p.keys.get(stem(norm(typed))) === ans && t.ok(typed, p.twist.v, p));
  }

  // ---------- How rare ----------

  const tierOf = x => TIERS.findIndex(t => x < t.x);
  const guessShare = x => 0.34 * Math.exp(-5.2 * x);
  const WEIGHT = 10, ENOUGH = 8;
  // counts: { answerKey: players } today, without you. Real answers move the built-in guess by
  // one tier at most, so a handful of early players can't make "Paris" an Oddball.
  function rarity(p, ans, counts, usedBefore = false) {
    const x = p.twist?.x.get(ans.key) ?? ans.x;
    const n = counts ? Object.values(counts).reduce((t, c) => t + c, 0) : 0, c = counts?.[ans.key] || 0;
    let tier = tierOf(x), share = guessShare(x);
    if (n >= ENOUGH) {
      share = (c + WEIGHT * share) / (n + WEIGHT);
      tier = Math.max(tier - 1, Math.min(tier + 1, TIERS.findIndex(t => share >= t.share)));
    }
    const dropped = usedBefore && tier > 0;
    if (dropped) tier--;
    return { tier, share, n, c, dropped };
  }

  // ---------- Which prompts ----------

  // mulberry32
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shuffled(list, rnd) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  // Day `no` (from 1): one hand-written prompt and six from the bank, all different subjects.
  // Each category goes through its own shuffled list, in the same order every time round, so a prompt comes back only after the whole list.
  function dailyPrompts(all, no, size = 7) {
    const d = no - 1, hand = all.filter(p => p.hand), bank = all.filter(p => !p.hand && p.known);
    const at = (list, i, salt) => shuffled(list, rng(salt * 7919 + 3))[i % list.length];
    const cats = Object.keys(CATS).filter(c => bank.some(p => p.cat === c));
    const set = [];
    if (hand.length) set.push(at(hand, d, 99));
    const per = size - set.length;
    for (let k = 0; k < per && cats.length; k++) {
      const s = d * per + k, c = s % cats.length;
      const p = at(bank.filter(q => q.cat === cats[c]), Math.floor(s / cats.length), c + 1);
      if (!set.includes(p)) set.push(p);
    }
    for (let k = 0; set.length < size; k++) { const p = at(hand.length ? hand : bank, d + 37 + k, 98); if (!set.includes(p)) set.push(p); }
    return shuffled(set, rng(no * 31 + 7));
  }
  // The round's prompts with their twists on, the same for everyone with the same seed: about
  // three of seven, never the first. A prompt no twist suits passes its turn to another.
  function addTwists(prompts, seed) {
    const out = prompts.slice(), order = shuffled(prompts.map((_, i) => i).slice(1), rng(seed));
    let left = Math.round(prompts.length * 0.43);
    for (const i of order) {
      if (!left) break;
      out[i] = twisted(prompts[i], rng(seed + 101 * (i + 1)));
      if (out[i] !== prompts[i]) left--;
    }
    return out;
  }

  return { TIERS, TOP, CATS, MIN_ANSWERS, TWISTS, norm, stem, words, handPrompt, blank, fill, match, twisted, fits, rarity, guessShare, tierOf, rankX, rng, shuffled, dailyPrompts, addTwists };
})();
if (typeof module !== 'undefined') module.exports = Oddball; else window.Oddball = Oddball;
