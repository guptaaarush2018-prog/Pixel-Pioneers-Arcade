/* Apex GP career and championship rules (no drawing or DOM here).
   Twelve seats in six teams, two per team; drivers 0..11 are rivals and 12 is you. You start in
   the second seat of the slowest team. Each team has seven part levels; your DP develops your
   team's parts (the new level arrives after the next race), and rival teams develop too. At the
   end of a season faster teams may offer you a seat, and your know-how comes with you. */
const ApexCareer = (() => {
  const D = ApexData, S = ApexSave;
  const ME = 12;
  const seasonLength = s => (s === 1 ? 8 : s <= 3 ? 10 : 12);
  // Circuits open in every mode: tier 1, plus whatever your career has reached (or ever reached).
  const maxTier = () => Math.max(1, S.data.stats.maxSeason || 1, S.data.career?.season || 1);
  const unlocked = c => c.tier <= Math.min(6, maxTier());

  function calendar(season, lastRaced, rnd) {
    const pool = D.CIRCUITS.filter(c => c.tier <= Math.min(season, 6));
    const n = Math.min(seasonLength(season), pool.length);
    // Favour the circuits raced least recently, then shuffle the running order.
    const pick = pool.map(c => ({ c, k: (lastRaced[c.id] ?? -1) + rnd() * 0.5 })).sort((a, b) => a.k - b.k).slice(0, n).map(x => x.c.id);
    for (let i = pick.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pick[i], pick[j]] = [pick[j], pick[i]]; }
    return pick;
  }

  function sponsorOffers(rnd) {
    const ids = D.SPONSORS.map(s => s.id).sort(() => rnd() - 0.5);
    return ids.slice(0, 3);
  }

  function start(laps = 5) {
    const rnd = Math.random;
    const seats = [...Array(12).keys()];
    seats[11] = ME;   // you replace the rookie team's second driver
    const c = {
      season: 1, round: 0, laps, seats,
      levels: D.TEAMS.map(t => D.PARTS.map(() => Math.max(0, Math.min(20, t.base + Math.round((rnd() - 0.5) * 4))))),
      dp: 40, pending: [], dev: D.PARTS.map(() => 0),
      sponsor: null, offersSponsor: sponsorOffers(rnd),
      pts: Array(13).fill(0), tpts: Array(6).fill(0),
      results: [], weekend: null, lastRaced: {}, counter: 0, history: [], offers: null, streak: 0,
    };
    c.calendar = calendar(1, c.lastRaced, rnd);
    S.data.career = c;
    S.bump('careers');
    S.max('maxSeason', 1);
    S.commit();
    return c;
  }

  const myTeam = c => Math.floor(c.seats.indexOf(ME) / 2);
  const teamOfDriver = (c, d) => Math.floor(c.seats.indexOf(d) / 2);
  const mateOf = c => { const s = c.seats.indexOf(ME); return c.seats[s ^ 1]; };
  const circuitNow = c => D.CIRCUITS.find(x => x.id === c.calendar[c.round]);
  const driverName = d => (d === ME ? Arcade.profile().name : D.DRIVERS[d].name);

  // The field for a race: one entry per seat.
  function field(c) {
    const lv = D.LEVELS[S.data.settings.level];
    return c.seats.map((d, s) => {
      const ti = Math.floor(s / 2), team = D.TEAMS[ti];
      const you = d === ME;
      return {
        driver: d, name: driverName(d), team, you,
        perf: D.perf(c.levels[ti]),
        skill: you ? 1 : D.DRIVERS[d].skill * lv.pace,
        livery: you && S.data.settings.careerLivery ? S.data.livery : ApexArt.teamLivery(team, you ? S.data.livery.num : D.DRIVERS[d].num),
      };
    });
  }

  // A finished career race. order: driver ids in finishing order; grid: your grid slot;
  // fastest: driver id with the fastest lap; clean: clean practice laps already paid.
  function raceDone(c, order, { grid, fastest }) {
    const pos = order.indexOf(ME) + 1;
    const me = myTeam(c);
    order.forEach((d, i) => {
      const p = D.POINTS[i] || 0;
      c.pts[d] += p;
      c.tpts[teamOfDriver(c, d)] += p;
    });
    const dp = D.DP_RACE[pos - 1] || 5;
    c.dp += dp;
    let cr = D.CR_RACE[pos - 1] || 20;
    // Sponsor deal.
    let sponsorPaid = 0;
    const sp = D.SPONSORS.find(s => s.id === c.sponsor);
    const mate = mateOf(c);
    const r = { pos, grid, beatMate: order.indexOf(ME) < order.indexOf(mate), fastest: fastest === ME };
    if (sp && sp.goal(r)) { sponsorPaid = sp.pay; cr += sp.pay; }
    S.earn(cr);
    // Parts in development arrive now.
    const arrived = c.pending.map(p => D.PARTS[p].name);
    for (const p of c.pending) c.levels[me][p] = Math.min(D.MAX_LEVEL, c.levels[me][p] + 1);
    c.pending = [];
    // Rival teams develop as the season goes on.
    c.levels.forEach((lv, ti) => {
      if (ti === me) return;
      if (Math.random() < 0.4) { const p = Math.floor(Math.random() * 7); lv[p] = Math.min(D.MAX_LEVEL, lv[p] + 1); }
    });
    c.results.push({ circuit: c.calendar[c.round], pos, grid });
    c.lastRaced[c.calendar[c.round]] = ++c.counter;
    c.round++;
    c.weekend = null;
    c.streak = pos === 1 ? c.streak + 1 : 0;
    if (D.POINTS[pos - 1]) S.bump('careerPoints', D.POINTS[pos - 1]);
    if (pos === 1) S.bump('careerWins');
    const over = c.round >= c.calendar.length;
    let end = null;
    if (over) end = seasonEnd(c);
    S.commit();
    return { pos, dp, cr, sponsorPaid, arrived, end };
  }

  function standings(c) {
    const drivers = c.seats.map(d => ({ d, name: driverName(d), team: D.TEAMS[teamOfDriver(c, d)], pts: c.pts[d], you: d === ME })).sort((a, b) => b.pts - a.pts);
    const teams = D.TEAMS.map((t, i) => ({ t, i, pts: c.tpts[i], mine: i === myTeam(c) })).sort((a, b) => b.pts - a.pts);
    return { drivers, teams };
  }

  // Season over: titles, then team offers from faster teams.
  function seasonEnd(c) {
    const { drivers, teams } = standings(c);
    const pos = drivers.findIndex(r => r.you) + 1;
    const tpos = teams.findIndex(r => r.mine) + 1;
    S.bump('careerSeasons');
    if (pos === 1) S.bump('careerTitles');
    if (tpos === 1) S.bump('teamTitles');
    const strength = ti => c.levels[ti].reduce((a, b) => a + b, 0);
    const me = myTeam(c);
    const ranked = D.TEAMS.map((t, i) => i).sort((a, b) => strength(b) - strength(a));
    // A team offers a seat if you finished high enough for its standing.
    c.offers = ranked.filter((ti, r) => ti !== me && strength(ti) > strength(me) && pos <= 1 + r * 2);
    if (!c.offers.length && pos <= 6) c.offers = ranked.filter(ti => strength(ti) > strength(me)).slice(-1);
    c.history.push({ season: c.season, team: D.TEAMS[me].name, pos, tpos, pts: c.pts[ME] });
    return { pos, tpos, champion: drivers[0], teamChampion: teams[0].t, offers: c.offers };
  }

  // Move to another team (or stay with -1) and start the next season.
  function nextSeason(c, toTeam = -1) {
    const me = myTeam(c);
    const knowHow = [];
    if (toTeam >= 0 && toTeam !== me) {
      // Swap with the slower driver in the new team.
      const a = toTeam * 2, b = a + 1;
      const seat = D.DRIVERS[c.seats[a]].skill < D.DRIVERS[c.seats[b]].skill ? a : b;
      const mySeat = c.seats.indexOf(ME);
      c.seats[mySeat] = c.seats[seat];
      c.seats[seat] = ME;
      // Know-how: your two most developed parts gain a level at the new team.
      const top = c.dev.map((n, i) => [n, i]).sort((x, y) => y[0] - x[0]).slice(0, 2).filter(x => x[0] > 0);
      for (const [, p] of top) { c.levels[toTeam][p] = Math.min(D.MAX_LEVEL, c.levels[toTeam][p] + 1); knowHow.push(D.PARTS[p].name); }
      S.bump('moves');
      if (D.TEAMS[toTeam].id === 'solaris') S.bump('topSeat');
    }
    // Everyone develops over the winter, the slower teams a little more.
    c.levels.forEach((lv, ti) => {
      if (ti === myTeam(c)) return;
      const gains = 1 + Math.floor(Math.random() * 3) + (ti >= 4 ? 1 : 0);
      for (let k = 0; k < gains; k++) { const p = Math.floor(Math.random() * 7); lv[p] = Math.min(D.MAX_LEVEL, lv[p] + 1); }
    });
    c.season++;
    c.round = 0;
    c.pts = Array(13).fill(0);
    c.tpts = Array(6).fill(0);
    c.results = [];
    c.offers = null;
    c.sponsor = null;
    c.offersSponsor = sponsorOffers(Math.random);
    c.dev = D.PARTS.map(() => 0);
    c.calendar = calendar(c.season, c.lastRaced, Math.random);
    S.max('maxSeason', c.season);
    S.commit();
    return knowHow;
  }

  function upgrade(c, p) {
    const ti = myTeam(c);
    const cur = c.levels[ti][p] + c.pending.filter(x => x === p).length;
    if (cur >= D.MAX_LEVEL) return false;
    const cost = D.partCost(cur);
    if (c.dp < cost) return false;
    c.dp -= cost;
    c.pending.push(p);
    c.dev[p]++;
    S.bump('upgrades');
    if (cur + 1 >= D.MAX_LEVEL) S.bump('maxedParts');
    S.commit();
    return true;
  }

  function signSponsor(c, id) {
    c.sponsor = id;
    S.bump('sponsors');
    S.commit();
  }

  // ---------- Championship (equal cars, one-off) ----------

  function startChamp(rounds, laps) {
    const pool = D.CIRCUITS.filter(unlocked).map(c => c.id).sort(() => Math.random() - 0.5);
    const cal = [];
    while (cal.length < rounds) cal.push(pool[cal.length % pool.length]);
    S.data.champ = { round: 0, calendar: cal, laps, level: S.data.settings.level, pts: Array(13).fill(0), seats: [...Array(11).keys(), ME], weekend: null };
    S.commit();
    return S.data.champ;
  }
  function champField(ch) {
    const lv = D.LEVELS[ch.level];
    return ch.seats.map((d, s) => {
      const team = D.TEAMS[Math.floor(s / 2)], you = d === ME;
      return { driver: d, name: driverName(d), team, you, perf: D.EQUAL, skill: you ? 1 : D.DRIVERS[d].skill * lv.pace, livery: you ? S.data.livery : ApexArt.teamLivery(team, D.DRIVERS[d].num) };
    });
  }
  function champRaceDone(ch, order) {
    order.forEach((d, i) => { ch.pts[d] += D.POINTS[i] || 0; });
    ch.round++;
    ch.weekend = null;
    const table = ch.seats.map(d => ({ d, name: driverName(d), pts: ch.pts[d], you: d === ME, team: D.TEAMS[Math.floor(ch.seats.indexOf(d) / 2)] })).sort((a, b) => b.pts - a.pts);
    const over = ch.round >= ch.calendar.length;
    if (over) {
      const won = table[0].you;
      if (won) { S.bump('champTitles'); if (ch.level >= 4) S.bump('champLegend'); }
      S.data.champ = null;
    }
    S.commit();
    return { table, over };
  }

  return { ME, start, field, raceDone, standings, nextSeason, upgrade, signSponsor, myTeam, mateOf, circuitNow, driverName, seasonLength, unlocked, maxTier, startChamp, champField, champRaceDone };
})();
