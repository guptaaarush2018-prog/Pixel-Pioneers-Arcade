/* Inkwell Atlas: cards, curios, enemies and events. Pure data plus small effect functions;
   no DOM, so tools can load it in node for balance sims. Names and flavor were drafted with
   tools/llm/ask.mjs and then edited; numbers are hand-balanced. */
(function (root) {
  // ---------- Heroes ----------
  const HEROES = {
    inkblade: {
      id: 'inkblade', name: 'The Inkblade', short: 'Inkblade', hp: 80, color: '#e0524f', deep: '#5a1420',
      relic: 'inkpot', deck: ['i_strike', 'i_strike', 'i_strike', 'i_strike', 'i_strike', 'i_guard', 'i_guard', 'i_guard', 'i_guard', 'i_bash'],
      blurb: 'A duelist with a quill for a sword. Big hits, Might, and hard Block.',
    },
    tidecaller: {
      id: 'tidecaller', name: 'The Tidecaller', short: 'Tidecaller', hp: 70, color: '#22b3aa', deep: '#0c3f45',
      relic: 'seaglass', deck: ['t_strike', 't_strike', 't_strike', 't_strike', 't_strike', 't_guard', 't_guard', 't_guard', 't_guard', 't_guard', 't_undertow'],
      blurb: 'A sea-witch of brine and fog. Blight wears foes down while cheap cards chain.',
    },
    clocksmith: {
      id: 'clocksmith', name: 'The Clocksmith', short: 'Clocksmith', hp: 74, color: '#e3a23b', deep: '#4a2c0c',
      relic: 'mainspring', deck: ['c_strike', 'c_strike', 'c_strike', 'c_strike', 'c_guard', 'c_guard', 'c_guard', 'c_guard', 'c_windup', 'c_windup'],
      blurb: 'A tinkerer with a backpack of gears. Cogs zap enemies at the end of every turn.',
    },
    lampwright: {
      id: 'lampwright', name: 'The Lampwright', short: 'Lampwright', hp: 76, color: '#5b8cff', deep: '#16255a',
      relic: 'wick', deck: ['l_strike', 'l_strike', 'l_strike', 'l_strike', 'l_guard', 'l_guard', 'l_guard', 'l_guard', 'l_kindle', 'l_tinder'],
      blurb: 'A night-walker with a lamp on a pole. Build Glow until it Flares, and burn spare cards for fuel.',
    },
  };
  const HERO_LIST = ['inkblade', 'tidecaller', 'clocksmith', 'lampwright'];
  const CH = { i: 'inkblade', t: 'tidecaller', c: 'clocksmith', l: 'lampwright', n: 'neutral', x: 'curse' };
  const CH_COLOR = { i: '#e0524f', t: '#22b3aa', c: '#e3a23b', l: '#5b8cff', n: '#8f86d8', x: '#5b4a6e' };

  // ---------- Keywords (tooltips) ----------
  const KEYWORDS = {
    Block: 'Stops incoming damage. Wears off at the start of your next turn.',
    Might: 'Each attack hit deals +1 damage per Might.',
    Poise: 'Block gained from cards is +1 per Poise.',
    Dazed: 'Deals 25% less attack damage. Goes down by 1 each turn.',
    Exposed: 'Takes 50% more attack damage. Goes down by 1 each turn.',
    Brittle: 'Gains 25% less Block from cards. Goes down by 1 each turn.',
    Blight: 'Loses HP equal to its Blight at the start of its turn, then Blight goes down by 1.',
    Brambles: 'Whoever attacks this takes that much damage back.',
    Ward: 'Cancels the next debuff that would be applied.',
    Cogs: 'At the end of your turn, your Cogs zap a random enemy for damage equal to the number of Cogs.',
    Glow: 'When you reach 5 Glow, you spend 5 and Flare: 10 damage to ALL enemies.',
    Flare: 'Deals 10 damage to ALL enemies. Might does not change it.',
    Burn: 'Exhaust another card from your hand: a curse if you are holding one, otherwise a random card. If you run out of attacks, you are dealt an Ember Flick.',
    Exhaust: 'Removed from your deck until the end of this fight.',
    Unplayable: 'This card cannot be played.',
    Droplet: 'A 0-cost attack: deal 4 damage, Exhaust.',
    Mend: 'Heals that much HP at the end of your turn, then goes down by 1.',
    Power: 'Powers stay in effect for the rest of the fight.',
  };

  // ---------- Statuses ----------
  // debuff: wears down each turn (dur) or is a harmful status. show: label for the badge.
  const STATUS = {
    might: { name: 'Might', color: '#ff7a59', icon: 'fist', desc: 'Attacks deal +{n} damage per hit.' },
    mightTemp: { name: 'Might (turn)', color: '#ff9f80', icon: 'fist', desc: '+{n} Might until the end of this turn.' },
    poise: { name: 'Poise', color: '#7fc8ff', icon: 'shield', desc: 'Block from cards is +{n}.' },
    dazed: { name: 'Dazed', color: '#c4b5fd', icon: 'spiral', debuff: true, dur: true, desc: 'Deals 25% less attack damage for {n} turn(s).' },
    exposed: { name: 'Exposed', color: '#ff6b9a', icon: 'crack', debuff: true, dur: true, desc: 'Takes 50% more attack damage for {n} turn(s).' },
    brittle: { name: 'Brittle', color: '#b0a089', icon: 'crackshield', debuff: true, dur: true, desc: 'Gains 25% less Block for {n} turn(s).' },
    blight: { name: 'Blight', color: '#8ee05a', icon: 'drop', debuff: true, desc: 'Loses {n} HP at the start of its turn, then Blight goes down by 1.' },
    brambles: { name: 'Brambles', color: '#79c267', icon: 'thorn', desc: 'Attackers take {n} damage back.' },
    ward: { name: 'Ward', color: '#ffe08a', icon: 'star', desc: 'Cancels the next {n} debuff(s).' },
    cogs: { name: 'Cogs', color: '#f0b54a', icon: 'gear', desc: 'End of turn: zap a random enemy for {n} damage.' },
    glow: { name: 'Glow', color: '#ffd76a', icon: 'lantern', desc: 'At 5 Glow, spend 5 and Flare: 10 damage to ALL enemies.' },
    tallflame: { name: 'Taller Flame', color: '#ff9a4a', icon: 'flame', desc: 'Each Flare deals {n} more damage.' },
    prism: { name: 'Prism Glass', color: '#9ecbff', icon: 'gem', desc: 'Whenever you Flare, gain {n} Block.' },
    pilot: { name: 'Pilot Light', color: '#ffd76a', icon: 'candle', desc: 'Start of turn: gain {n} Glow.' },
    ashes: { name: 'Banked Ashes', color: '#b8b0c4', icon: 'pot', desc: 'Whenever one of your cards is Exhausted, gain {n} Block.' },
    everflame: { name: 'Everflame', color: '#ffe066', icon: 'bolt', desc: 'Your first Flare each turn gives {n} Energy.' },
    rising: { name: 'Rising', color: '#ff5e7e', icon: 'arrowup', desc: 'Gains {n} Might at the end of each of its turns.' },
    enrage: { name: 'Enrage', color: '#ff4040', icon: 'flame', desc: 'Gains {n} Might whenever you play a Skill.' },
    mend: { name: 'Mend', color: '#6fe0a2', icon: 'heart', desc: 'Heals {n} HP at the end of turn, then goes down by 1.' },
    keepBlock: { name: 'Bubble', color: '#8fd8ff', icon: 'bubble', desc: 'Block is kept at the start of your next turn.' },
    metal: { name: 'Iron Binding', color: '#b8c4d4', icon: 'shield', desc: 'Gains {n} Block at the end of its turn.' },
    demon: { name: 'Living Ink', color: '#ff5f5f', icon: 'fist', desc: 'Gain {n} Might at the start of your turn.' },
    venom: { name: 'Stinging Current', color: '#8ee05a', icon: 'drop', desc: 'Unblocked attack damage applies {n} Blight.' },
    noxious: { name: 'Noxious Drift', color: '#8ee05a', icon: 'fog', desc: 'Start of turn: apply {n} Blight to ALL enemies.' },
    storm: { name: 'Stormcaller', color: '#7fd4ff', icon: 'cards', desc: 'Draw {n} extra card(s) each turn.' },
    flywheel: { name: 'Flywheel', color: '#f0b54a', icon: 'gear', desc: 'Start of turn: gain {n} Cog(s).' },
    capacitor: { name: 'Capacitor', color: '#ffd166', icon: 'bolt', desc: 'Whenever you gain Cogs, gain {n} Block.' },
    grand: { name: 'Grand Escapement', color: '#ffcf70', icon: 'gear', desc: 'Your Cogs fire twice.' },
    perpetual: { name: 'Perpetual Motion', color: '#ffe066', icon: 'bolt', desc: 'Start of turn: gain {n} Energy.' },
    nextEnergy: { name: 'Charged', color: '#ffe066', icon: 'bolt', desc: 'Gain {n} Energy next turn.' },
    nextDraw: { name: 'Prepared', color: '#9ecbff', icon: 'cards', desc: 'Draw {n} extra card(s) next turn.' },
    contagion: { name: 'Red Tide', color: '#ff7a8a', icon: 'drop', desc: 'When an enemy with Blight falls, its Blight spreads to ALL other enemies.' },
    soaked: { name: 'Soaked', color: '#5fb4e8', icon: 'drops', debuff: true, desc: 'Gain {n} less Energy at the start of your next turn.' },
    reborn: { name: 'Reborn', color: '#ff9a4a', icon: 'flame', desc: 'The first time this falls, it gets back up with half its HP.' },
    minion: { name: 'Minion', color: '#a9a9c8', icon: 'link', desc: 'Leaves when its summoner falls.' },
  };

  // ---------- Cards ----------
  // ch: i/t/c/l/n/x · type: atk/skl/pow/cur · rar: s(tarter) c u r x(special) · tgt: one/all/none
  // v: values ({d} damage, {b} block, {n} {m} numbers, ex: exhaust) · u: upgrade overrides · play(k)
  const CARDS = {};
  function C(id, ch, name, type, rar, cost, tgt, icon, v, u, txt, play, flavor = '', extra = {}) {
    CARDS[id] = { id, ch, name, type, rar, cost, tgt, icon, v, u, txt, play, flavor, ...extra };
  }

  // Inkblade
  C('i_strike', 'i', 'Quill Slash', 'atk', 's', 1, 'one', 'quill', { d: 6 }, { d: 9 }, 'Deal {d} damage.', k => k.hit(k.t, k.v.d), 'A quick scratch across the page.');
  C('i_guard', 'i', 'Paper Guard', 'skl', 's', 1, 'none', 'shield', { b: 5 }, { b: 8 }, 'Gain {b} Block.', k => k.block(k.v.b), 'Folded fibers turn aside blows.');
  C('i_bash', 'i', 'Ink Sunder', 'atk', 's', 2, 'one', 'burst', { d: 8, n: 2 }, { d: 10, n: 3 }, 'Deal {d} damage. Apply {n} Exposed.', k => { k.hit(k.t, k.v.d); k.apply(k.t, 'exposed', k.v.n); }, 'A heavy stroke that splits the margin.');
  C('i_cleave', 'i', 'Margin Sweep', 'atk', 'c', 1, 'all', 'arc', { d: 8 }, { d: 11 }, 'Deal {d} damage to ALL enemies.', k => k.hitAll(k.v.d), 'One arc across the whole line.');
  C('i_twin', 'i', 'Double Stroke', 'atk', 'c', 1, 'one', 'twin', { d: 5 }, { d: 7 }, 'Deal {d} damage twice.', k => k.hit(k.t, k.v.d, 2), 'Two strokes, one breath.');
  C('i_bodyslam', 'i', 'Weighty Tome', 'atk', 'c', 1, 'one', 'book', {}, { cost: 0 }, 'Deal damage equal to your Block.', k => k.hit(k.t, k.p.block, 1, true), 'Your defense becomes offense.');
  C('i_ironwave', 'i', 'Steel Ribbon', 'atk', 'c', 1, 'one', 'ribbon', { d: 5, b: 5 }, { d: 7, b: 7 }, 'Gain {b} Block. Deal {d} damage.', k => { k.block(k.v.b); k.hit(k.t, k.v.d); }, 'Parry and riposte in one flow.');
  C('i_flourish', 'i', 'Flourish', 'atk', 'c', 0, 'one', 'feather', { d: 3, n: 1 }, { d: 5 }, 'Deal {d} damage. Draw {n:card}.', k => { k.hit(k.t, k.v.d); k.draw(k.v.n); }, 'A flashy nib, then turn the page.');
  C('i_shrug', 'i', 'Shake It Loose', 'skl', 'c', 1, 'none', 'shield', { b: 8, n: 1 }, { b: 11 }, 'Gain {b} Block. Draw {n:card}.', k => { k.block(k.v.b); k.draw(k.v.n); }, 'Brush it off and keep writing.');
  C('i_pommel', 'i', 'Nib Knock', 'atk', 'c', 1, 'one', 'fist', { d: 9, n: 1 }, { d: 10, n: 2 }, 'Deal {d} damage. Draw {n:card}.', k => { k.hit(k.t, k.v.d); k.draw(k.v.n); }, 'The blunt end works too.');
  C('i_flex', 'i', 'Ink Surge', 'skl', 'c', 0, 'none', 'fist', { n: 2 }, { n: 4 }, 'Gain {n} Might this turn.', k => k.self('mightTemp', k.v.n), 'Fresh ink, fresh strength.');
  C('i_wild', 'i', 'Wild Scrawl', 'atk', 'c', 2, 'one', 'scribble', { d: 14, n: 2 }, { d: 18, n: 3 }, 'Deal {d} damage. Apply {n} Dazed.', k => { k.hit(k.t, k.v.d); k.apply(k.t, 'dazed', k.v.n); }, 'Messy, loud, effective.');
  C('i_letting', 'i', 'Ink Tap', 'skl', 'u', 0, 'none', 'drop', { n: 3, m: 2 }, { m: 3 }, 'Lose {n} HP. Gain {m} Energy.', k => { k.lose(k.v.n); k.energy(k.v.m); }, 'A little of yourself, a lot of power.');
  C('i_brambles', 'i', 'Thorny Margins', 'pow', 'u', 1, 'none', 'thorn', { n: 3 }, { n: 5 }, 'Gain {n} Brambles.', k => k.self('brambles', k.v.n), 'Paper thorns, sharp edges.');
  C('i_uppercut', 'i', 'Rising Script', 'atk', 'u', 2, 'one', 'arrowup', { d: 13, n: 1 }, { n: 2 }, 'Deal {d} damage. Apply {n} Dazed and {n} Exposed.', k => { k.hit(k.t, k.v.d); k.apply(k.t, 'dazed', k.v.n); k.apply(k.t, 'exposed', k.v.n); }, 'Up and under the guard.');
  C('i_whirl', 'i', 'Cyclone Quill', 'atk', 'u', -1, 'all', 'spiral', { d: 5 }, { d: 8 }, 'Deal {d} damage to ALL enemies X times.', k => k.hitAll(k.v.d, k.x), 'Spend it all on one spin.');
  C('i_hemo', 'i', 'Reckless Line', 'atk', 'u', 1, 'one', 'bolt', { n: 2, d: 15 }, { d: 20 }, 'Lose {n} HP. Deal {d} damage.', k => { k.lose(k.v.n); k.hit(k.t, k.v.d); }, 'Draw outside the lines.');
  C('i_entrench', 'i', 'Double Fold', 'skl', 'u', 2, 'none', 'shield2', {}, { cost: 1 }, 'Double your Block.', k => k.gainBlockRaw(k.p.block), 'Fold it again. And again.');
  C('i_metal', 'i', 'Iron Binding', 'pow', 'u', 1, 'none', 'shield', { n: 3 }, { n: 4 }, 'At the end of your turn, gain {n} Block.', k => k.self('metal', k.v.n), 'The spine grows stronger.');
  C('i_sever', 'i', 'Clean Cut', 'atk', 'u', 1, 'one', 'quill', { d: 7 }, { d: 10 }, 'Deal {d} damage. If the enemy is Exposed, gain 1 Energy and draw 1 card.', k => { const ex = k.t && k.t.st.exposed > 0; k.hit(k.t, k.v.d); if (ex) { k.energy(1); k.draw(1); } }, 'Find the crease and cut.');
  C('i_carnage', 'i', 'Downstroke', 'atk', 'u', 2, 'one', 'sword', { d: 18 }, { d: 24 }, 'Deal {d} damage.', k => k.hit(k.t, k.v.d), 'The heaviest line on the page.');
  C('i_rally', 'i', 'Battle Ink', 'skl', 'u', 1, 'none', 'flag', { b: 4, n: 2 }, { b: 7 }, 'Gain {b} Block. Draw {n:card}.', k => { k.block(k.v.b); k.draw(k.v.n); }, 'Write the next chapter.');
  C('i_demon', 'i', 'Living Ink', 'pow', 'r', 3, 'none', 'flame', { n: 2 }, { cost: 2 }, 'At the start of your turn, gain {n} Might.', k => k.self('demon', k.v.n), 'The ink writes itself now.');
  C('i_bludgeon', 'i', 'Heavy Manuscript', 'atk', 'r', 3, 'one', 'hammer', { d: 32 }, { d: 42 }, 'Deal {d} damage.', k => k.hit(k.t, k.v.d), 'Nine hundred pages. Hardcover.');
  C('i_impervious', 'i', 'Final Fold', 'skl', 'r', 2, 'none', 'shield2', { b: 30, ex: true }, { b: 40 }, 'Gain {b} Block.', k => k.block(k.v.b), 'Nothing gets through this crease.');
  C('i_feed', 'i', 'Fold Away', 'atk', 'r', 1, 'one', 'heart', { d: 10, n: 3, ex: true }, { d: 12, n: 4 }, 'Deal {d} damage. If this defeats the enemy, gain {n} max HP.', k => { const r = k.hit(k.t, k.v.d); if (r.killed) k.maxHp(k.v.n); }, 'Close the chapter, keep the lesson.');
  C('i_limit', 'i', 'Ink Overflow', 'skl', 'r', 1, 'none', 'fist', { ex: true }, { ex: false }, 'Double your Might.', k => { if (k.p.st.might > 0) k.self('might', k.p.st.might); }, 'The well runs over.');
  C('i_parry', 'i', 'Parry', 'skl', 'c', 1, 'none', 'thorn', { b: 6, n: 2 }, { b: 8, n: 3 }, 'Gain {b} Block and {n} Brambles.', k => { k.block(k.v.b); k.self('brambles', k.v.n); }, 'Catch the blade, return the favor.');
  C('i_hatch', 'i', 'Crosshatch', 'atk', 'c', 1, 'one', 'twin', { d: 3, n: 1 }, { d: 4, n: 2 }, 'Apply {n} Exposed. Deal {d} damage twice.', k => { k.apply(k.t, 'exposed', k.v.n); k.hit(k.t, k.v.d, 2); }, 'Shade in all the weak spots.');
  C('i_redline', 'i', 'Red Line', 'atk', 'u', 2, 'one', 'sword', { d: 14, n: 3 }, { d: 16, n: 5 }, 'Deal {d} damage. Might counts {n} times here.', k => k.hit(k.t, k.v.d + (k.v.n - 1) * ((k.p.st.might || 0) + (k.p.st.mightTemp || 0))), 'The editor has opinions.');
  C('i_warpaint', 'i', 'War Paint', 'pow', 'u', 1, 'none', 'fist', { n: 2 }, { n: 3 }, 'Gain {n} Might.', k => k.self('might', k.v.n), 'Two stripes under each eye.');
  C('i_lastword', 'i', 'The Last Word', 'atk', 'r', 2, 'one', 'quill', { d: 16 }, { d: 21 }, 'Deal {d} damage. If the enemy is at or below half HP, do it again.', k => { const low = k.t && k.t.hp <= k.t.max / 2; k.hit(k.t, k.v.d, low ? 2 : 1); }, 'And another thing.');

  // Tidecaller
  C('t_strike', 't', 'Brine Dart', 'atk', 's', 1, 'one', 'dart', { d: 6 }, { d: 9 }, 'Deal {d} damage.', k => k.hit(k.t, k.v.d), 'A salty sting from the deep.');
  C('t_guard', 't', 'Fog Veil', 'skl', 's', 1, 'none', 'fog', { b: 5 }, { b: 8 }, 'Gain {b} Block.', k => k.block(k.v.b), 'Mist coils into a soft wall.');
  C('t_undertow', 't', 'Undertow', 'atk', 's', 0, 'one', 'wave', { d: 3, n: 1 }, { d: 4, n: 2 }, 'Deal {d} damage. Apply {n} Dazed.', k => { k.hit(k.t, k.v.d); k.apply(k.t, 'dazed', k.v.n); }, 'A gentle pull, then a stumble.');
  C('t_brine', 't', 'Brine Bath', 'skl', 'c', 1, 'one', 'drop', { n: 5 }, { n: 7 }, 'Apply {n} Blight.', k => k.apply(k.t, 'blight', k.v.n), 'Soak it in salt.');
  C('t_spray', 't', 'Salt Spray', 'atk', 'c', 1, 'one', 'drop', { d: 6, n: 3 }, { d: 8, n: 4 }, 'Deal {d} damage. Apply {n} Blight.', k => { k.hit(k.t, k.v.d); k.apply(k.t, 'blight', k.v.n); }, 'Sting now, sting later.');
  C('t_fog', 't', 'Thick Fog', 'skl', 'c', 2, 'one', 'fog', { b: 11, n: 2 }, { b: 14, n: 3 }, 'Gain {b} Block. Apply {n} Dazed.', k => { k.block(k.v.b); k.apply(k.t, 'dazed', k.v.n); }, 'Where did everyone go?');
  C('t_ebb', 't', 'Ebb and Flow', 'skl', 'c', 1, 'none', 'cards', { n: 2 }, { n: 3 }, 'Draw {n:card}.', k => k.draw(k.v.n), 'The tide recedes; spells surface.');
  C('t_splash', 't', 'Tidal Splash', 'atk', 'c', 1, 'all', 'wave', { d: 4, n: 2 }, { d: 6, n: 3 }, 'Deal {d} damage and apply {n} Blight to ALL enemies.', k => { k.hitAll(k.v.d); k.applyAll('blight', k.v.n); }, 'Everyone gets wet.');
  C('t_backflow', 't', 'Backflow', 'skl', 'c', 1, 'none', 'bubble', { b: 5, n: 2 }, { b: 8 }, 'Gain {b} Block. Draw {n:card}.', k => { k.block(k.v.b); k.draw(k.v.n); }, 'The current carries you back.');
  C('t_needle', 't', 'Needle Rain', 'atk', 'c', 1, 'one', 'rain', { d: 3 }, { d: 4 }, 'Deal {d} damage 3 times.', k => k.hit(k.t, k.v.d, 3), 'Three fine, cold stings.');
  C('t_deflect', 't', 'Mirror Mist', 'skl', 'c', 0, 'none', 'fog', { b: 4 }, { b: 7 }, 'Gain {b} Block.', k => k.block(k.v.b), 'A shimmer, a sidestep.');
  C('t_surge', 't', 'Swell', 'atk', 'c', 1, 'one', 'wave', { d: 3, n: 3 }, { d: 4, n: 4 }, 'Deal {d} damage, plus {n} for each other card played this turn.', k => k.hit(k.t, k.v.d + k.v.n * k.played), 'Every wave makes the next one bigger.');
  C('t_catalyst', 't', 'Catalyst', 'skl', 'u', 1, 'one', 'flask', { ex: true }, { cost: 0 }, 'Double the enemy\'s Blight.', k => { if (k.t && k.t.st.blight > 0) k.apply(k.t, 'blight', k.t.st.blight, true); }, 'Just add a pinch more salt.');
  C('t_venom', 't', 'Stinging Current', 'pow', 'u', 2, 'none', 'drop', { n: 1 }, { cost: 1 }, 'Whenever your attack deals unblocked damage, apply {n} Blight.', k => k.self('venom', k.v.n), 'Jellyfish approved.');
  C('t_bubble', 't', 'Bubble Shield', 'skl', 'u', 1, 'none', 'bubble', { b: 5 }, { b: 8 }, 'Gain {b} Block. Your Block is kept at the start of next turn.', k => { k.block(k.v.b); k.self('keepBlock', 1); }, 'A sphere that lingers.');
  C('t_wave', 't', 'Crashing Wave', 'atk', 'u', 2, 'all', 'wave', { d: 10 }, { d: 14 }, 'Deal {d} damage to ALL enemies.', k => k.hitAll(k.v.d), 'Here comes the big one.');
  C('t_noxious', 't', 'Noxious Drift', 'pow', 'u', 1, 'none', 'fog', { n: 2 }, { n: 3 }, 'At the start of your turn, apply {n} Blight to ALL enemies.', k => k.self('noxious', k.v.n), 'A briny haze settles in.');
  C('t_droplets', 't', 'Droplet Trio', 'skl', 'u', 1, 'none', 'drops', { n: 3 }, { n: 4 }, 'Add {n} Droplets to your hand.', k => k.add('n_droplet', 'hand', k.v.n), 'Conjure tiny brine shards.');
  C('t_reflux', 't', 'Reflux', 'skl', 'u', 1, 'none', 'bolt', { n: 2 }, { n: 3 }, 'Next turn, gain {n} Energy.', k => k.self('nextEnergy', k.v.n), 'What goes out comes back.');
  C('t_leech', 't', 'Leech Current', 'atk', 'u', 2, 'one', 'heart', { d: 9, ex: true }, { d: 12 }, 'Deal {d} damage. Heal HP equal to the unblocked damage.', k => { const r = k.hit(k.t, k.v.d); k.heal(r.dmg); }, 'Drink from the undertow.');
  C('t_corrode', 't', 'Corrosion', 'skl', 'u', 2, 'all', 'flask', { n: 3, m: 1 }, { n: 4, m: 2 }, 'Apply {n} Blight and {m} Exposed to ALL enemies.', k => { k.applyAll('blight', k.v.n); k.applyAll('exposed', k.v.m); }, 'Salt gets into everything.');
  C('t_maelstrom', 't', 'Maelstrom', 'atk', 'r', 3, 'all', 'spiral', { d: 6 }, { d: 8 }, 'Deal {d} damage to ALL enemies 3 times.', k => k.hitAll(k.v.d, 3), 'The sea spins the world.');
  C('t_undercurrent', 't', 'Undercurrent', 'skl', 'r', 1, 'one', 'drop', { n: 2 }, { n: 3 }, 'The enemy\'s Blight deals its damage {n} times now.', k => k.triggerBlight(k.t, k.v.n), 'Deep water pulls twice.');
  C('t_storm', 't', 'Stormcaller', 'pow', 'r', 2, 'none', 'cloud', { n: 1 }, { cost: 1 }, 'Draw {n} extra card each turn.', k => k.self('storm', k.v.n), 'Each turn, another spell rises.');
  C('t_riptide', 't', 'Riptide', 'skl', 'r', 0, 'none', 'wave', { n: 1, m: 1, ex: true }, { n: 2, m: 2 }, 'Gain {n} Energy. Draw {m:card}.', k => { k.energy(k.v.n); k.draw(k.v.m); }, 'Caught in a fast current.');
  C('t_jelly', 't', 'Jelly Sting', 'atk', 'c', 0, 'one', 'drop', { d: 2, n: 2 }, { d: 3, n: 3 }, 'Deal {d} damage. Apply {n} Blight.', k => { k.hit(k.t, k.v.d); k.apply(k.t, 'blight', k.v.n); }, 'Wobbly. Rude. Free.');
  C('t_squall', 't', 'Squall', 'atk', 'c', 1, 'all', 'rain', { d: 5, n: 1 }, { d: 8 }, 'Deal {d} damage to ALL enemies. Draw {n:card}.', k => { k.hitAll(k.v.d); k.draw(k.v.n); }, 'Small storm, big mood.');
  C('t_spring', 't', 'Warm Spring', 'skl', 'u', 1, 'none', 'heart', { b: 6, n: 3, ex: true }, { b: 8, n: 4 }, 'Gain {b} Block and {n} Mend.', k => { k.block(k.v.b); k.self('mend', k.v.n); }, 'Five more minutes.');
  C('t_crush', 't', 'Crush Depth', 'atk', 'u', 2, 'one', 'anchor', { d: 10, n: 2 }, { d: 12, n: 3 }, 'Deal {d} damage, plus {n} for each Blight on the enemy.', k => k.hit(k.t, k.v.d + k.v.n * (k.t?.st.blight || 0)), 'The deeper it goes, the more it weighs.');
  C('t_redtide', 't', 'Red Tide', 'pow', 'r', 1, 'all', 'wave', { n: 3 }, { n: 5 }, 'Apply {n} Blight to ALL enemies. When an enemy with Blight falls, its Blight spreads to ALL others.', k => { k.applyAll('blight', k.v.n); k.self('contagion', 1); }, 'It gets around.');

  // Clocksmith
  C('c_strike', 'c', 'Gear Strike', 'atk', 's', 1, 'one', 'wrench', { d: 6 }, { d: 9 }, 'Deal {d} damage.', k => k.hit(k.t, k.v.d), 'A precise, cog-driven poke.');
  C('c_guard', 'c', 'Plate Guard', 'skl', 's', 1, 'none', 'shield', { b: 5 }, { b: 8 }, 'Gain {b} Block.', k => k.block(k.v.b), 'Interlocking plates hold fast.');
  C('c_windup', 'c', 'Wind Up', 'skl', 's', 1, 'none', 'key', { n: 2 }, { n: 3 }, 'Gain {n} Cogs.', k => k.cogs(k.v.n), 'Click, click, click.');
  C('c_rivet', 'c', 'Rivet Shot', 'atk', 'c', 1, 'one', 'bolt', { d: 7, n: 1 }, { d: 10 }, 'Deal {d} damage. Gain {n} Cog.', k => { k.hit(k.t, k.v.d); k.cogs(k.v.n); }, 'The rivet sticks. So does the cog.');
  C('c_plate', 'c', 'Cog Plating', 'skl', 'c', 1, 'none', 'shield', { b: 6 }, { b: 9 }, 'Gain {b} Block, plus 1 for each Cog.', k => k.block(k.v.b + (k.p.st.cogs || 0)), 'Every gear is a shield.');
  C('c_ratchet', 'c', 'Ratchet', 'atk', 'c', 1, 'one', 'wrench', { d: 5 }, { d: 7 }, 'Deal {d} damage twice.', k => k.hit(k.t, k.v.d, 2), 'Two quick clicks.');
  C('c_sprocket', 'c', 'Sprocket', 'skl', 'c', 0, 'none', 'gear', { n: 1, ex: true }, { ex: false }, 'Gain {n} Cog.', k => k.cogs(k.v.n), 'One more for the pile.');
  C('c_vent', 'c', 'Steam Vent', 'skl', 'c', 1, 'all', 'steam', { b: 4, n: 1 }, { b: 6, n: 2 }, 'Gain {b} Block. Apply {n} Dazed to ALL enemies.', k => { k.block(k.v.b); k.applyAll('dazed', k.v.n); }, 'Hssssss.');
  C('c_tick', 'c', 'Tick Tock', 'skl', 'c', 1, 'none', 'clock', { n: 1, m: 1 }, { n: 2 }, 'Draw {n:card}. Next turn, gain {m} Energy.', k => { k.draw(k.v.n); k.self('nextEnergy', k.v.m); }, 'Now, and then later.');
  C('c_piston', 'c', 'Piston Drive', 'atk', 'c', 2, 'one', 'piston', { d: 12, n: 2 }, { d: 15, n: 3 }, 'Deal {d} damage, plus {n} for each Cog.', k => k.hit(k.t, k.v.d + k.v.n * (k.p.st.cogs || 0)), 'Pressure builds with every gear.');
  C('c_bulwark', 'c', 'Bulwark', 'skl', 'c', 2, 'none', 'shield2', { b: 13, n: 1 }, { b: 17 }, 'Gain {b} Block. Gain {n} Cog.', k => { k.block(k.v.b); k.cogs(k.v.n); }, 'Heavy brass, fresh gear.');
  C('c_spark', 'c', 'Spark', 'atk', 'c', 1, 'one', 'bolt', { d: 6, n: 1 }, { d: 9 }, 'Deal {d} damage. Next turn, gain {n} Energy.', k => { k.hit(k.t, k.v.d); k.self('nextEnergy', k.v.n); }, 'Zap now, hum later.');
  C('c_overclock', 'c', 'Overclock', 'skl', 'u', 1, 'none', 'gear', { ex: true }, { cost: 0 }, 'Double your Cogs.', k => { if (k.p.st.cogs > 0) k.cogs(k.p.st.cogs); }, 'Faster. Louder. More.');
  C('c_unwind', 'c', 'Unwind', 'atk', 'u', 1, 'one', 'spring', { n: 3 }, { n: 4 }, 'Deal {n} damage for each Cog. Lose all Cogs.', k => { const c = k.p.st.cogs || 0; k.hit(k.t, k.v.n * c); k.p.st.cogs = 0; k.fx('status', { who: k.p, key: 'cogs', n: 0 }); }, 'Let the spring go.');
  C('c_flywheel', 'c', 'Flywheel', 'pow', 'u', 2, 'none', 'gear', { n: 1 }, { cost: 1 }, 'At the start of your turn, gain {n} Cog.', k => k.self('flywheel', k.v.n), 'It just keeps turning.');
  C('c_capacitor', 'c', 'Capacitor', 'pow', 'u', 1, 'none', 'battery', { n: 2 }, { n: 3 }, 'Whenever you gain Cogs, gain {n} Block.', k => k.self('capacitor', k.v.n), 'Store the spin as shielding.');
  C('c_arc', 'c', 'Arc Light', 'atk', 'u', 1, 'all', 'bolt', { d: 5, n: 1 }, { d: 8 }, 'Deal {d} damage to ALL enemies. Gain {n} Cog.', k => { k.hitAll(k.v.d); k.cogs(k.v.n); }, 'Lightning, politely chained.');
  C('c_charge', 'c', 'Full Charge', 'skl', 'u', 1, 'none', 'battery', { n: 2, m: 1 }, { m: 2 }, 'Next turn, gain {n} Energy and draw {m} extra card(s).', k => { k.self('nextEnergy', k.v.n); k.self('nextDraw', k.v.m); }, 'Plug in tonight, sprint tomorrow.');
  C('c_alloy', 'c', 'Alloy Wall', 'skl', 'u', 1, 'none', 'shield2', { n: 3 }, { n: 4 }, 'Gain {n} Block for each Cog.', k => k.block(k.v.n * (k.p.st.cogs || 0), true), 'Melt the gears, pour the wall.');
  C('c_recal', 'c', 'Recalibrate', 'skl', 'u', 1, 'none', 'cards', { n: 3 }, { n: 4 }, 'Draw {n:card}.', k => k.draw(k.v.n), 'Three cards snap into focus.');
  C('c_magnet', 'c', 'Magnet Snap', 'atk', 'u', 2, 'one', 'magnet', { d: 14, n: 2 }, { d: 18 }, 'Deal {d} damage. Gain {n} Cogs.', k => { k.hit(k.t, k.v.d); k.cogs(k.v.n); }, 'Everything metal comes home.');
  C('c_grand', 'c', 'Grand Escapement', 'pow', 'r', 3, 'none', 'clock', {}, { cost: 2 }, 'Your Cogs fire twice each turn.', k => k.self('grand', 1), 'A marvel of tiny engineering.');
  C('c_hammer', 'c', 'Trip Hammer', 'atk', 'r', 3, 'one', 'hammer', { d: 24, n: 3 }, { d: 32 }, 'Deal {d} damage. Gain {n} Cogs.', k => { k.hit(k.t, k.v.d); k.cogs(k.v.n); }, 'Bang. Clank. Whirr.');
  C('c_perpetual', 'c', 'Perpetual Motion', 'pow', 'r', 3, 'none', 'infinity', { n: 1 }, { cost: 2 }, 'At the start of your turn, gain {n} Energy.', k => k.self('perpetual', k.v.n), 'Totally possible, probably.');
  C('c_fortress', 'c', 'Brass Fortress', 'skl', 'r', 2, 'none', 'tower', { b: 20, n: 2 }, { b: 26 }, 'Gain {b} Block. Gain {n} Cogs.', k => { k.block(k.v.b); k.cogs(k.v.n); }, 'A castle in a backpack.');
  C('c_shift', 'c', 'Gear Shift', 'skl', 'c', 0, 'none', 'cards', { n: 2, m: 1 }, { n: 3 }, 'Lose {m} Cog. Draw {n:card}.', k => { if (k.p.st.cogs > 0) k.self('cogs', -1); k.draw(k.v.n); }, 'Grind, clunk, go.');
  C('c_shrapnel', 'c', 'Shrapnel', 'atk', 'c', 1, 'all', 'burst', { d: 4, n: 1 }, { d: 7 }, 'Deal {d} damage to ALL enemies, plus {n} for each Cog.', k => k.hitAll(k.v.d + k.v.n * (k.p.st.cogs || 0)), 'Spare parts, airborne.');
  C('c_chain', 'c', 'Chain Drive', 'atk', 'u', 1, 'one', 'gear', { n: 1, m: 1 }, { n: 2 }, 'Your Cogs zap this enemy {n} time(s) now. Draw {m:card}.', k => { k.hit(k.t, k.p.st.cogs || 0, k.v.n, true); k.draw(k.v.m); }, 'Hook it up and let it rip.');
  C('c_failsafe', 'c', 'Failsafe', 'skl', 'u', 1, 'none', 'shield', { b: 8, n: 1 }, { b: 11 }, 'Gain {b} Block and {n} Ward.', k => { k.block(k.v.b); k.self('ward', k.v.n); }, 'For when, not if.');
  C('c_meltdown', 'c', 'Meltdown', 'atk', 'r', 2, 'all', 'flame', { d: 8, n: 2, ex: true }, { n: 3 }, 'Deal {d} damage to ALL enemies, plus {n} for each Cog.', k => k.hitAll(k.v.d + k.v.n * (k.p.st.cogs || 0)), 'That smell is fine. Probably.');

  // Lampwright: Glow builds to a Flare at 5; Burn feeds spare cards (and curses) to the lamp
  C('l_strike', 'l', 'Ember Flick', 'atk', 's', 1, 'one', 'flame', { d: 6 }, { d: 9 }, 'Deal {d} damage.', k => k.hit(k.t, k.v.d), 'Mind the sparks.');
  C('l_guard', 'l', 'Lamp Guard', 'skl', 's', 1, 'none', 'shield', { b: 5 }, { b: 8 }, 'Gain {b} Block.', k => k.block(k.v.b), 'The dark keeps its distance.');
  C('l_kindle', 'l', 'Kindle', 'skl', 's', 1, 'none', 'lantern', { n: 5 }, { n: 7 }, 'Gain {n} Glow.', k => k.glow(k.v.n), 'A small light is still a light.');
  C('l_tinder', 'l', 'Tinder', 'skl', 's', 0, 'none', 'page', { n: 2, m: 1 }, { n: 3 }, 'Burn {m:card}. Draw {n:card}.', k => { k.burn(k.v.m); k.draw(k.v.n); }, 'Old drafts burn best.');
  C('l_match', 'l', 'Strike a Match', 'atk', 'c', 0, 'one', 'candle', { d: 3, n: 1 }, { d: 5, n: 2 }, 'Deal {d} damage. Gain {n} Glow.', k => { k.hit(k.t, k.v.d); k.glow(k.v.n); }, 'Away from you, always.');
  C('l_singe', 'l', 'Singe', 'atk', 'c', 1, 'one', 'flame', { d: 8, n: 2 }, { d: 11, n: 3 }, 'Deal {d} damage. Gain {n} Glow.', k => { k.hit(k.t, k.v.d); k.glow(k.v.n); }, 'Crisp around the edges.');
  C('l_glass', 'l', 'Blown Glass', 'skl', 'c', 1, 'none', 'bubble', { b: 7, n: 1 }, { b: 9, n: 2 }, 'Gain {b} Block and {n} Glow.', k => { k.block(k.v.b); k.glow(k.v.n); }, 'Do not lean on it.');
  C('l_sweep', 'l', 'Beam Sweep', 'atk', 'c', 1, 'all', 'arc', { d: 6, n: 1 }, { d: 8, n: 2 }, 'Deal {d} damage to ALL enemies. Gain {n} Glow.', k => { k.hitAll(k.v.d); k.glow(k.v.n); }, 'Nowhere left to lurk.');
  C('l_poker', 'l', 'Hot Poker', 'atk', 'c', 1, 'one', 'sword', { d: 12, m: 1 }, { d: 16 }, 'Burn {m:card}. Deal {d} damage.', k => { k.burn(k.v.m); k.hit(k.t, k.v.d); }, 'Fresh from the grate.');
  C('l_smoke', 'l', 'Smoke Screen', 'skl', 'c', 1, 'all', 'fog', { b: 5, n: 1 }, { b: 8 }, 'Gain {b} Block. Apply {n} Dazed to ALL enemies.', k => { k.block(k.v.b); k.applyAll('dazed', k.v.n); }, 'Cough.');
  C('l_trim', 'l', 'Trim the Wick', 'skl', 'c', 1, 'none', 'scissors', { n: 2, m: 1 }, { n: 3 }, 'Draw {n:card}. Gain {m} Glow.', k => { k.draw(k.v.n); k.glow(k.v.m); }, 'Less smoke, more light.');
  C('l_shutter', 'l', 'Storm Shutter', 'skl', 'c', 1, 'none', 'shield2', { b: 7, n: 6 }, { b: 9, n: 8 }, 'Gain {b} Block. If you have had a Flare this turn, gain {n} more.', k => { k.block(k.v.b); if (k.cb.flares > 0) k.gainBlockRaw(k.v.n); }, 'Let the wind try.');
  C('l_flint', 'l', 'Flint and Steel', 'atk', 'c', 1, 'one', 'twin', { d: 4, n: 1 }, { d: 5, n: 2 }, 'Deal {d} damage twice. Gain {n} Glow.', k => { k.hit(k.t, k.v.d, 2); k.glow(k.v.n); }, 'Click. Click. Whoosh.');
  C('l_harsh', 'l', 'Harsh Light', 'atk', 'c', 1, 'one', 'eye', { d: 6, n: 2 }, { d: 8, n: 3 }, 'Deal {d} damage. Apply {n} Exposed.', k => { k.hit(k.t, k.v.d); k.apply(k.t, 'exposed', k.v.n); }, 'Every flaw shows.');
  C('l_wax', 'l', 'Wax Wall', 'skl', 'c', 1, 'none', 'candle', { b: 11, m: 1 }, { b: 15 }, 'Burn {m:card}. Gain {b} Block.', k => { k.burn(k.v.m); k.block(k.v.b); }, 'Sets in seconds.');
  C('l_pilot', 'l', 'Pilot Light', 'pow', 'u', 1, 'none', 'candle', { n: 2 }, { n: 3 }, 'At the start of your turn, gain {n} Glow.', k => k.self('pilot', k.v.n), 'It never quite goes out.');
  C('l_tall', 'l', 'Taller Flame', 'pow', 'u', 1, 'none', 'flame', { n: 5 }, { n: 8 }, 'Each Flare deals {n} more damage.', k => k.self('tallflame', k.v.n), 'Watch the curtains.');
  C('l_prism', 'l', 'Prism Glass', 'pow', 'u', 1, 'none', 'gem', { n: 5 }, { n: 7 }, 'Whenever you Flare, gain {n} Block.', k => k.self('prism', k.v.n), 'Seven colors, all of them solid.');
  C('l_ashes', 'l', 'Banked Ashes', 'pow', 'u', 1, 'none', 'pot', { n: 4 }, { n: 6 }, 'Whenever one of your cards is Exhausted, gain {n} Block.', k => k.self('ashes', k.v.n), 'Still warm underneath.');
  C('l_bonfire', 'l', 'Bonfire', 'atk', 'u', 2, 'all', 'burst', { d: 14, m: 1 }, { d: 19 }, 'Burn {m:card}. Deal {d} damage to ALL enemies.', k => { k.burn(k.v.m); k.hitAll(k.v.d); }, 'Bring marshmallows.');
  C('l_stoke', 'l', 'Stoke', 'skl', 'u', 0, 'none', 'steam', { m: 1, n: 1 }, { n: 2 }, 'Burn {m:card}. Gain {n} Energy.', k => { k.burn(k.v.m); k.energy(k.v.n); }, 'Feed it. It is hungry.');
  C('l_lens', 'l', 'Burning Lens', 'atk', 'u', 1, 'one', 'sun', { d: 9, n: 3 }, { d: 11, n: 4 }, 'Deal {d} damage, plus {n} for each Glow you have.', k => k.hit(k.t, k.v.d + k.v.n * (k.p.st.glow || 0)), 'Hold still, please.');
  C('l_flash', 'l', 'Flashover', 'skl', 'u', 1, 'all', 'sparkle', { ex: true }, { ex: false }, 'Flare now. Your Glow stays.', k => k.flare(), 'Everything catches at once.');
  C('l_night', 'l', 'Night Light', 'skl', 'u', 1, 'none', 'heart', { b: 6, n: 3, ex: true }, { b: 8, n: 4 }, 'Gain {b} Block and {n} Mend.', k => { k.block(k.v.b); k.self('mend', k.v.n); }, 'Nothing under the bed. Checked.');
  C('l_soot', 'l', 'Soot Coat', 'skl', 'u', 1, 'none', 'cloud', { b: 6, n: 2 }, { b: 8, n: 3 }, 'Gain {b} Block, plus {n} for each card in your Exhaust pile.', k => k.block(k.v.b + k.v.n * k.cb.exhaust.length), 'It suits you.');
  C('l_firefly', 'l', 'Firefly Swarm', 'atk', 'u', 1, 'one', 'star', { d: 2, n: 4 }, { n: 5 }, 'Deal {d} damage {n} times. Gain 1 Glow.', k => { k.hit(k.t, k.v.d, k.v.n); k.glow(1); }, 'Tiny. Furious. Glowing.');
  C('l_ever', 'l', 'Everflame', 'pow', 'r', 2, 'none', 'infinity', { n: 1 }, { cost: 1 }, 'Your first Flare each turn gives {n} Energy.', k => k.self('everflame', k.v.n), 'Older than the atlas.');
  C('l_sunrise', 'l', 'Sunrise', 'atk', 'r', 3, 'all', 'sun', { d: 16, n: 5 }, { d: 22 }, 'Deal {d} damage to ALL enemies. Gain {n} Glow.', k => { k.hitAll(k.v.d); k.glow(k.v.n); }, 'The night shift is over.');
  C('l_pyre', 'l', 'Pyre', 'atk', 'r', 1, 'one', 'flame', { d: 8, ex: true }, { d: 11 }, 'Burn your whole hand. Deal {d} damage for each card burned.', k => { const n = k.burn(99); k.hit(k.t, k.v.d, n); }, 'Everything must go.');
  C('l_lighthouse', 'l', 'Lighthouse', 'skl', 'r', 2, 'none', 'tower', { b: 17, n: 5 }, { b: 23 }, 'Gain {b} Block and {n} Glow.', k => { k.block(k.v.b); k.glow(k.v.n); }, 'Home is this way.');
  C('l_wildfire', 'l', 'Wildfire', 'atk', 'r', 2, 'one', 'burst', { d: 14, n: 4 }, { d: 16, n: 6 }, 'Deal {d} damage, plus {n} for each card in your Exhaust pile.', k => k.hit(k.t, k.v.d + k.v.n * k.cb.exhaust.length), 'It remembers all its fuel.');

  // Neutral (shops, events)
  C('n_bandage', 'n', 'Paper Patch', 'skl', 'u', 0, 'none', 'heart', { n: 4, ex: true }, { n: 6 }, 'Heal {n} HP.', k => k.heal(k.v.n), 'Mends a torn corner.');
  C('n_lantern', 'n', 'Glowworm Jar', 'skl', 'u', 0, 'none', 'lantern', { n: 2, ex: true }, { n: 3 }, 'Draw {n:card}.', k => k.draw(k.v.n), 'Light shows two new paths.');
  C('n_mirror', 'n', 'Mirror Shard', 'skl', 'u', 1, 'none', 'star', { n: 1, ex: true }, { n: 2 }, 'Gain {n} Ward.', k => k.self('ward', k.v.n), 'Bounces the next bad thing.');
  C('n_flash', 'n', 'Flashpowder', 'atk', 'u', 0, 'all', 'burst', { d: 4, n: 1, ex: true }, { d: 6, n: 2 }, 'Deal {d} damage and apply {n} Dazed to ALL enemies.', k => { k.hitAll(k.v.d); k.applyAll('dazed', k.v.n); }, 'Look away! Too late.');
  C('n_swift', 'n', 'Swift Quill', 'skl', 'u', 0, 'none', 'bolt', { n: 1, ex: true }, { n: 2 }, 'Gain {n} Energy.', k => k.energy(k.v.n), 'One burst of inspiration.');
  C('n_panacea', 'n', 'Clean Slate', 'skl', 'u', 0, 'none', 'sparkle', { n: 0, ex: true }, { n: 1 }, 'Remove all your debuffs. Draw {n:card}.', k => { k.cleanse(); if (k.v.n) k.draw(k.v.n); }, 'Erase the smudges.');
  C('n_masterwork', 'n', 'Golden Nib', 'skl', 'r', 1, 'none', 'crown', { ex: true }, { cost: 0 }, 'Upgrade every card in your hand for this fight.', k => k.upgradeHand(), 'Everything you write turns gold.');
  C('n_stencil', 'n', 'Stencil', 'pow', 'u', 1, 'none', 'shield', { n: 2 }, { n: 3 }, 'Gain {n} Poise.', k => k.self('poise', k.v.n), 'Stay inside the lines.');
  C('n_vial', 'n', 'Rot Vial', 'skl', 'u', 1, 'one', 'flask', { n: 6, m: 2, ex: true }, { n: 9 }, 'Apply {n} Blight and {m} Exposed.', k => { k.apply(k.t, 'blight', k.v.n); k.apply(k.t, 'exposed', k.v.m); }, 'Do not sniff.');
  C('n_bomb', 'n', 'Ink Bomb', 'atk', 'r', 2, 'all', 'blot', { d: 20, ex: true }, { d: 28 }, 'Deal {d} damage to ALL enemies.', k => k.hitAll(k.v.d), 'Stand well back. Further.');
  C('n_fold', 'n', 'Fold the Map', 'skl', 'r', 0, 'none', 'map', { n: 2, m: 2, ex: true }, { n: 3 }, 'Next turn, gain {n} Energy and draw {m} extra cards.', k => { k.self('nextEnergy', k.v.n); k.self('nextDraw', k.v.m); }, 'The long way around is now the short way.');
  C('n_droplet', 'n', 'Droplet', 'atk', 'x', 0, 'one', 'drop', { d: 4, ex: true }, { d: 6 }, 'Deal {d} damage.', k => k.hit(k.t, k.v.d), 'A tiny splash of brine.');

  // Curses and junk
  C('x_blot', 'x', 'Blot', 'cur', 'x', -2, 'none', 'blot', {}, {}, 'Unplayable.', null, 'An ugly stain on the page.');
  C('x_writer', 'x', 'Writer\'s Block', 'cur', 'x', -2, 'none', 'blot', {}, {}, 'Unplayable. If this is in your hand at the end of your turn, lose 2 HP.', null, 'Nothing comes out.', { endTurn: k => k.lose(2) });
  C('x_smudge', 'x', 'Smudge', 'cur', 'x', -2, 'none', 'scribble', { ex: true }, {}, 'Unplayable. If this is in your hand at the end of your turn, gain 1 Dazed.', null, 'The edge of the page, creeping in.', { endTurn: k => k.selfDebuff('dazed', 1), tmp: true });
  C('x_scald', 'x', 'Scald', 'cur', 'x', -2, 'none', 'flame', {}, {}, 'Unplayable. If this is in your hand at the end of your turn, take 2 damage.', null, 'Hot steam, hot ink.', { endTurn: k => k.lose(2), tmp: true });

  // ---------- Curios (relics) ----------
  // rar: start c u r boss · ch: hero only · lock: unlock key needed · hooks run in core.js
  const RELICS = {};
  function R(id, name, rar, icon, color, desc, hooks = {}, extra = {}) {
    RELICS[id] = { id, name, rar, icon, color, desc, ...hooks, ...extra };
  }
  R('inkpot', 'Ink Pot', 'start', 'pot', '#e0524f', 'At the end of each fight, heal 6 HP.', { combatEnd: k => k.healRun(6) }, { ch: 'inkblade' });
  R('seaglass', 'Sea Glass', 'start', 'gem', '#22b3aa', 'Draw 2 extra cards on your first turn of each fight.', { firstDraw: 2 }, { ch: 'tidecaller' });
  R('mainspring', 'Mainspring', 'start', 'gear', '#e3a23b', 'Start each fight with 2 Cogs.', { combatStart: k => k.cogs(2) }, { ch: 'clocksmith' });
  R('wick', 'Everburning Wick', 'start', 'candle', '#5b8cff', 'Start each fight with 4 Glow.', { combatStart: k => k.glow(4) }, { ch: 'lampwright' });

  R('acorn', 'Paper Acorn', 'c', 'acorn', '#c98d5a', 'Raise your max HP by 10.', { pickup: run => { run.maxHp += 10; run.hp += 10; } });
  R('nib', 'Opening Nib', 'c', 'quill', '#ffd166', 'Your first attack each fight deals 8 extra damage.', { combatStart: k => { k.cb.nib = 8; } });
  R('anchor', 'Iron Anchor', 'c', 'anchor', '#9aa7b8', 'Start each fight with 10 Block.', { combatStart: k => k.gainBlockRaw(10) });
  R('lantern', 'Paper Lantern', 'c', 'lantern', '#ffb347', 'Gain 1 extra Energy on your first turn of each fight.', { firstEnergy: 1 });
  R('bead', 'Ember Bead', 'c', 'orb', '#ff7a59', 'Start each fight with 1 Might.', { combatStart: k => k.self('might', 1) });
  R('thimble', 'Brass Thimble', 'c', 'thimble', '#e8c06a', 'Start each fight with 1 Poise.', { combatStart: k => k.self('poise', 1) });
  R('brooch', 'Thorn Brooch', 'c', 'thorn', '#79c267', 'Start each fight with 3 Brambles.', { combatStart: k => k.self('brambles', 3) });
  R('feather', 'Magpie Feather', 'c', 'feather', '#7fa7ff', 'Win 12 extra gold from every fight.', { goldBonus: 12 });
  R('tea', 'Chamomile Tin', 'c', 'cup', '#c7e08a', 'Resting heals 15 extra HP.', { restBonus: 15 });
  R('sunclock', 'Sundial Charm', 'c', 'sun', '#ffe066', 'Every 3rd turn, gain 1 extra Energy.', { turnStart: k => { if (k.cb.turn % 3 === 0) k.energy(1); } });
  R('marble', 'Swirl Marble', 'c', 'orb', '#ff6b9a', 'At the start of each fight, apply 1 Exposed to ALL enemies.', { combatStart: k => k.applyAll('exposed', 1) });
  R('purse', 'Coin Purse', 'c', 'purse', '#d9a441', 'When picked up, gain 130 gold.', { pickup: run => { run.gold += 130; } });
  R('candle', 'Candle Stub', 'c', 'candle', '#ffd98a', 'On turn 2 of each fight, gain 12 Block.', { turnStart: k => { if (k.cb.turn === 2) k.gainBlockRaw(12); } });
  R('blotter', 'Blotting Paper', 'c', 'page', '#bfe0c8', 'Start each fight with 2 Mend.', { combatStart: k => k.self('mend', 2) });
  R('stamp', 'Wax Stamp', 'c', 'stamp', '#e0705a', 'Whenever you play a Power, gain 8 Block.', { play: (k, c) => { if (c.type === 'pow') k.gainBlockRaw(8); } });

  R('cutter', 'Paper Cutter', 'u', 'scissors', '#d8d8e8', 'Every 3rd Skill you play in a turn deals 5 damage to ALL enemies.', { play: (k, c) => { if (c.type === 'skl' && k.cb.skills % 3 === 0) k.hitAll(5, 1, true); } });
  R('knuckle', 'Brass Knuckle', 'u', 'fist', '#e8b04a', 'Every 3rd attack you play in a turn gives 1 Might.', { play: (k, c) => { if (c.type === 'atk' && k.cb.attacks % 3 === 0) k.self('might', 1); } });
  R('fan', 'Folding Fan', 'u', 'fan', '#ff9fc8', 'Every 3rd attack you play in a turn gives 4 Block.', { play: (k, c) => { if (c.type === 'atk' && k.cb.attacks % 3 === 0) k.gainBlockRaw(4); } });
  R('pie', 'Hearty Pie', 'u', 'pie', '#e0a86a', 'After a fight, if your HP is at or below half, heal 12.', { combatEnd: k => { if (k.run.hp <= k.run.maxHp / 2) k.healRun(12); } });
  R('kite', 'Kite String', 'u', 'kite', '#8fd8ff', 'Whenever you play a Power, draw 1 card.', { play: (k, c) => { if (c.type === 'pow') k.draw(1); } });
  R('map', 'Gilded Map', 'u', 'map', '#ffd166', 'Everything in shops costs 20% less.', { shopDiscount: 0.8 });
  R('compass', 'Compass Rose', 'u', 'compass', '#9ecbff', 'Card rewards offer 4 choices instead of 3.', { extraChoice: 1 });
  R('whetstone', 'Whetstone', 'u', 'stone', '#b8c4d4', 'When picked up, upgrade 2 random attacks.', { pickup: (run, api) => api.upgradeRandom(run, 2, 'atk') });
  R('pearl', 'Tidal Pearl', 'u', 'pearl', '#bff3ef', 'Whenever you apply Blight, apply 1 more.', {}, { ch: 'tidecaller' });
  R('oldcog', 'Old Cog', 'u', 'gear', '#c9a35a', 'Whenever you gain Cogs, gain 1 more.', {}, { ch: 'clocksmith' });
  R('tinderbox', 'Tinderbox', 'u', 'flame', '#ffb347', 'Whenever you Flare, apply 1 Exposed to ALL enemies.', {}, { ch: 'lampwright' });
  R('ribbon', 'Grudge Ribbon', 'u', 'ribbon', '#ff5f5f', 'Whenever you lose HP from one of your cards, gain 1 Might.', {}, { ch: 'inkblade' });
  R('urchin', 'Urchin Spine', 'u', 'thorn', '#b07cff', 'Whenever an enemy is defeated, deal 7 damage to ALL other enemies.', { kill: k => k.hitAll(7, 1, true) });
  R('seal', 'Red Wax Seal', 'u', 'seal', '#e0524f', 'Start elite and boss fights with 3 Might.', { combatStart: k => { if (k.cb.kind !== 'fight') k.self('might', 3); } });
  R('ashjar', 'Ash Jar', 'u', 'pot', '#a0a0b0', 'Whenever you play a card that Exhausts, gain 5 Block.', { play: k => { if (k.v.ex) k.gainBlockRaw(5); } });

  R('phoenix', 'Phoenix Quill', 'r', 'feather', '#ff8a3d', 'Once per run, when you would be defeated, heal to half your max HP instead.', {}, { lock: 'elites10' });
  R('pmirror', 'Pocket Mirror', 'r', 'mirror', '#d6f0ff', 'Start each fight with 1 Ward.', { combatStart: k => k.self('ward', 1) });
  R('hourglass', 'Sand Hourglass', 'r', 'hourglass', '#f2d28b', 'At the end of your turn, if you have no Block, gain 6 Block.', { turnEnd: k => { if (k.p.block <= 0) k.gainBlockRaw(6); } }, { lock: 'boss1' });
  R('chart', 'Star Chart', 'r', 'star', '#b7a6ff', 'Whenever an enemy is defeated, gain 1 Energy and draw 1 card.', { kill: k => { k.energy(1); k.draw(1); } }, { lock: 'win1' });
  R('bell', 'Brass Bell', 'r', 'bell', '#ffcf5a', 'At the start of each fight, draw 2 extra cards and gain 4 Block.', { firstDraw: 2, combatStart: k => k.gainBlockRaw(4) });
  R('metronome', 'Metronome', 'r', 'clock', '#8fd8ff', 'Every 4th card you play in a turn gives 1 Energy.', { play: k => { if (k.cb.played % 4 === 0) k.energy(1); } });
  R('sextant', 'Sextant', 'r', 'compass', '#ffcf5a', 'On turn 3 of each fight, gain 4 Might.', { turnStart: k => { if (k.cb.turn === 3) k.self('might', 4); } });
  R('sap', 'Golden Sap', 'r', 'drop', '#ffc84a', 'Whenever an enemy is defeated, heal 3 HP.', { kill: k => k.heal(3) });

  R('crown', 'Ember Crown', 'boss', 'crown', '#ff7a45', '+1 Energy every turn. You can no longer heal at campfires.', { energy: 1, noRestHeal: true });
  R('lens', 'Blind Lens', 'boss', 'eye', '#9a8cff', '+1 Energy every turn. You can\'t see what enemies plan to do.', { energy: 1, hideIntents: true });
  R('coin', 'Cursed Coin', 'boss', 'coin', '#d4af37', '+1 Energy every turn. Adds 2 Blots to your deck.', { energy: 1, pickup: (run, api) => { api.addCard(run, 'x_blot'); api.addCard(run, 'x_blot'); } });
  R('clockheart', 'Clockwork Heart', 'boss', 'heartgear', '#e3a23b', '+1 Energy every turn. Start every fight with 2 Brittle.', { energy: 1, combatStart: k => k.selfDebuff('brittle', 2) });
  R('inkwell', 'Bottomless Inkwell', 'boss', 'pot', '#5b7cff', 'Draw 1 extra card every turn.', { drawBonus: 1 });
  R('heartwood', 'Heartwood Seed', 'boss', 'acorn', '#6fe0a2', 'Raise your max HP by 25 and heal to full.', { pickup: run => { run.maxHp += 25; run.hp = run.maxHp; } });
  R('pocketpress', 'Pocket Press', 'boss', 'stamp', '#c96a4a', '+1 Energy every turn. Enemies start each fight with 1 Might.', { energy: 1, combatStart: k => { for (const e of k.cb.enemies) k.apply(e, 'might', 1); } });
  R('twinnib', 'Twin Nibs', 'boss', 'twin', '#8ab4ff', 'Start each fight with 2 Might and 2 Poise.', { combatStart: k => { k.self('might', 2); k.self('poise', 2); } });
  R('tidebook', 'Book of Tides', 'boss', 'book', '#3fb6c9', '+1 Energy every turn. Lose 1 HP at the start of each turn.', { energy: 1, turnStart: k => k.lose(1) });
  R('satchel', 'Endless Satchel', 'boss', 'satchel', '#c98d5a', 'When picked up, gain 3 random curios.', { pickup: (run, api) => { for (let i = 0; i < 3; i++) api.gainRelic(run, api.randomRelic(run)); } });

  // ---------- Enemies ----------
  // hp: [min, max] · moves: name + effects · ai(e, cb, r) picks the next move key.
  // Move fields: dmg, hits, block, blockAll (allies), might, mightAll, apply {status: n} to hero,
  // add {cardId: n} to hero's discard, drain (heals by the damage dealt), metal (Iron Binding),
  // heal (lowest ally), shield (lowest ally), steal (gold), summon [keys]
  const ENEMIES = {};
  function E(id, name, hp, shape, color, moves, ai, extra = {}) {
    ENEMIES[id] = { id, name, hp, shape, color, moves, ai, ...extra };
  }
  const last = (e, n = 1) => e.hist[e.hist.length - n];
  const cycle = list => (e, cb, r) => list[e.hist.length % list.length];
  // Weighted random that never picks the same move three times running.
  const weighted = (w, first) => (e, cb, r) => {
    if (first && !e.hist.length) return first;
    let keys = Object.keys(w);
    if (e.hist.length >= 2 && last(e) === last(e, 2)) keys = keys.filter(k => k !== last(e));
    const tot = keys.reduce((s, k) => s + w[k], 0);
    let x = r() * tot;
    for (const k of keys) if ((x -= w[k]) < 0) return k;
    return keys[0];
  };
  const noRepeat = (w, first) => (e, cb, r) => {
    if (first && !e.hist.length) return first;
    const keys = Object.keys(w).filter(k => k !== last(e));
    const tot = keys.reduce((s, k) => s + w[k], 0);
    let x = r() * tot;
    for (const k of keys) if ((x -= w[k]) < 0) return k;
    return keys[0];
  };

  // Act 1: The Inkwood
  E('blot', 'Ink Blot', [11, 14], 'blob', '#3b4a8f', {
    splat: { name: 'Splat', dmg: 5 }, ooze: { name: 'Ooze', dmg: 3, apply: { dazed: 1 } },
  }, weighted({ splat: 60, ooze: 40 }), { desc: 'A wiggly blob of spilled ink.' });
  E('beetle', 'Quill Beetle', [40, 44], 'beetle', '#4f7a3a', {
    chomp: { name: 'Chomp', dmg: 11 }, thrash: { name: 'Thrash', dmg: 7, block: 5 }, bellow: { name: 'Bellow', might: 3, block: 6 },
  }, weighted({ chomp: 30, thrash: 35, bellow: 35 }, 'chomp'), { desc: 'A paper beetle with a quill for a horn.' });
  E('moth', 'Chant Moth', [44, 50], 'moth', '#a58bd6', {
    chant: { name: 'Chant', rising: 3 }, flutter: { name: 'Flutter', dmg: 6 },
  }, (e) => (e.hist.length ? 'flutter' : 'chant'), { desc: 'Hums a little louder every turn.' });
  E('imp', 'Bramble Imp', [13, 17], 'imp', '#6c9c3c', {
    jab: { name: 'Jab', dmg: 6 }, hunker: { name: 'Hunker', block: 7 }, prick: { name: 'Prick', dmg: 4, apply: { exposed: 1 } },
  }, noRepeat({ jab: 45, hunker: 25, prick: 30 }), { desc: 'Tiny, thorny and very rude.' });
  E('fox', 'Origami Fox', [28, 32], 'fox', '#e88a3a', {
    swoop: { name: 'Swoop', dmg: 4, hits: 2 }, tear: { name: 'Tear', dmg: 7, apply: { exposed: 1 } },
  }, noRepeat({ swoop: 50, tear: 50 }), { desc: 'A kite folded into a fox. Sharp corners.' });
  E('bear', 'Bookbinder Bear', [82, 86], 'bear', '#8b5a3c', {
    roar: { name: 'Roar', enrage: 2 }, maul: { name: 'Maul', dmg: 14 }, snap: { name: 'Snap', dmg: 6, apply: { exposed: 2 } },
  }, (e) => (!e.hist.length ? 'roar' : (e.hist.length % 3 === 0 ? 'snap' : 'maul')), { desc: 'Gets angry whenever you play a Skill.', elite: true });
  E('lantern', 'Lantern Sentry', [38, 42], 'lantern', '#ffb347', {
    glare: { name: 'Glare', add: { x_scald: 2 } }, beam: { name: 'Beam', dmg: 9 },
  }, (e) => ((e.hist.length + e.slot) % 2 === 0 ? 'glare' : 'beam'), { desc: 'Three lanterns that glare and beam.', elite: true });
  E('knight', 'Ink Knight', [100, 106], 'knight', '#3a4766', {
    brace: { name: 'Brace', block: 14, might: 2 }, cleave: { name: 'Cleave', dmg: 18 }, siphon: { name: 'Siphon', apply: { dazed: 2, brittle: 2 } },
  }, cycle(['siphon', 'cleave', 'brace', 'cleave']), { desc: 'Armored in a hundred stiff pages.', elite: true });
  E('inkcap', 'Great Inkcap', [148, 148], 'mushroom', '#6a4c93', {
    spores: { name: 'Spores', apply: { blight: 4, dazed: 1 } }, slam: { name: 'Slam', dmg: 16 }, grow: { name: 'Grow', might: 3, block: 12 }, spit: { name: 'Spit', dmg: 5, hits: 3 },
  }, cycle(['spores', 'slam', 'spit', 'grow']), { desc: 'A towering mushroom dripping ink.', boss: true });
  E('wyrm', 'Paper Wyrm', [156, 156], 'wyrm', '#d6c9a8', {
    rustle: { name: 'Rustle', block: 15, might: 2 }, bite: { name: 'Bite', dmg: 7, hits: 2 }, blaze: { name: 'Blaze', dmg: 22, add: { x_scald: 2 } },
  }, cycle(['bite', 'rustle', 'bite', 'blaze']), { desc: 'A dragon folded from a thousand pages.', boss: true });

  // Act 2: The Brass Archipelago
  E('crab', 'Cog Crab', [52, 56], 'crab', '#d0703c', {
    pinch: { name: 'Pinch', dmg: 6, hits: 2 }, shell: { name: 'Shell', block: 14 }, crush: { name: 'Crush', dmg: 14 },
  }, noRepeat({ pinch: 40, shell: 25, crush: 35 }), { desc: 'Clockwork pincers, clicky legs.' });
  E('gull', 'Gear Gull', [26, 30], 'gull', '#cfd8e3', {
    dive: { name: 'Dive', dmg: 9 }, screech: { name: 'Screech', apply: { dazed: 2 } },
  }, noRepeat({ dive: 65, screech: 35 }), { desc: 'A mechanical gull with a squeaky screech.' });
  E('drone', 'Tinker Drone', [20, 24], 'drone', '#7fb2c9', {
    zap: { name: 'Zap', dmg: 7 }, patch: { name: 'Patch', heal: 10 }, shield: { name: 'Shield', shield: 9 },
  }, noRepeat({ zap: 50, patch: 25, shield: 25 }), { desc: 'Buzzes around fixing its friends.' });
  E('sprite', 'Steam Sprite', [46, 50], 'sprite', '#e6eef5', {
    hiss: { name: 'Hiss', dmg: 12 }, scald: { name: 'Scald', dmg: 6, add: { x_scald: 2 } },
  }, noRepeat({ hiss: 55, scald: 45 }, 'scald'), { desc: 'A puff of angry steam.' });
  E('pirate', 'Sky Pirate', [58, 62], 'pirate', '#7a5bb0', {
    cutlass: { name: 'Cutlass', dmg: 13 }, plunder: { name: 'Plunder', dmg: 9, steal: 15 }, smoke: { name: 'Smoke', block: 14 },
  }, noRepeat({ cutlass: 45, plunder: 30, smoke: 25 }, 'plunder'), { desc: 'Wears a cog-shaped hat. Wants your gold.' });
  E('golem', 'Lighthouse Golem', [150, 156], 'golem', '#c9ccd6', {
    charge: { name: 'Charge', block: 20, might: 3 }, sweep: { name: 'Sweep', dmg: 22 }, beam: { name: 'Beam', dmg: 9, hits: 2 },
  }, cycle(['sweep', 'beam', 'charge']), { desc: 'Its lamp-eye never blinks.', elite: true });
  E('duelist', 'Clockwork Duelist', [120, 126], 'duelist', '#b84f6a', {
    riposte: { name: 'Riposte', brambles: 4, block: 10 }, flurry: { name: 'Flurry', dmg: 6, hits: 3 }, feint: { name: 'Feint', dmg: 8, apply: { exposed: 2 } },
  }, cycle(['feint', 'flurry', 'riposte', 'flurry']), { desc: 'En garde, tick, tock.', elite: true });
  E('captain', 'Pirate Captain', [110, 116], 'pirate', '#4a3a8c', {
    cutlass: { name: 'Cutlass', dmg: 15 }, plunder: { name: 'Plunder', dmg: 10, steal: 25 }, rally: { name: 'Rally', mightAll: 3, blockAll: 8 },
  }, cycle(['plunder', 'cutlass', 'rally', 'cutlass']), { desc: 'The hat has two cogs. Very fancy.', elite: true });
  E('engine', 'The Tidal Engine', [300, 300], 'engine', '#3d8fb0', {
    pump: { name: 'Pump', block: 20, might: 2 }, flood: { name: 'Flood', dmg: 8, hits: 3 }, pressure: { name: 'Pressure', dmg: 10, apply: { exposed: 2, brittle: 2 } }, blast: { name: 'Blast', dmg: 32 },
  }, cycle(['pressure', 'flood', 'pump', 'blast']), { desc: 'A clanking machine that drinks the sea.', boss: true });
  E('admiral', 'Admiral Clank', [250, 250], 'admiral', '#2f4a7a', {
    whistle: { name: 'Whistle', summon: ['drone', 'drone'] }, broadside: { name: 'Broadside', dmg: 18 }, rally: { name: 'Rally', mightAll: 2, blockAll: 10 },
  }, (e, cb) => {
    const minions = cb.enemies.filter(x => !x.dead && x.minion).length;
    if (minions < 2 && last(e) !== 'whistle') return 'whistle';
    return last(e) === 'broadside' ? 'rally' : 'broadside';
  }, { desc: 'Commands a fleet of buzzing drones.', boss: true });

  // Act 3: The Starless Margin
  E('wisp', 'Void Wisp', [28, 32], 'wisp', '#6b5bd6', {
    flicker: { name: 'Flicker', dmg: 9 }, gather: { name: 'Gather', mightAll: 2 },
  }, noRepeat({ flicker: 70, gather: 30 }), { desc: 'A cold little light from nowhere.' });
  E('comet', 'Comet Moth', [68, 72], 'moth', '#8fd3ff', {
    streak: { name: 'Streak', dmg: 17 }, tail: { name: 'Tail', dmg: 5, hits: 3, apply: { dazed: 1 } },
  }, noRepeat({ streak: 50, tail: 50 }), { desc: 'Leaves a glittering trail.' });
  E('eye', 'Eclipse Eye', [86, 92], 'eye', '#2b2244', {
    stare: { name: 'Stare', apply: { exposed: 2, dazed: 2 } }, lance: { name: 'Lance', dmg: 24 }, blink: { name: 'Blink', block: 22 },
  }, cycle(['stare', 'lance', 'blink', 'lance']), { desc: 'It sees everything you plan.' });
  E('eater', 'Star Eater', [90, 96], 'eater', '#3b2a5e', {
    gulp: { name: 'Gulp', dmg: 14, add: { x_scald: 1 } }, grow: { name: 'Grow', might: 3, block: 12 },
  }, noRepeat({ gulp: 65, grow: 35 }, 'gulp'), { desc: 'Swallows stars, burps comets.', startStatus: { rising: 1 } });
  E('nebula', 'Nebula Slime', [44, 48], 'blob', '#c06bd6', {
    slap: { name: 'Slap', dmg: 12 }, mist: { name: 'Mist', apply: { blight: 4 } },
  }, noRepeat({ slap: 65, mist: 35 }), { desc: 'Sparkly, squishy, surprisingly heavy.' });
  E('constellation', 'Star Knight', [230, 236], 'knight', '#3f4fa0', {
    aim: { name: 'Aim', might: 3, block: 15 }, sevenfold: { name: 'Sevenfold', dmg: 4, hits: 6 }, guard: { name: 'Guard', block: 30 },
  }, cycle(['sevenfold', 'aim', 'sevenfold', 'guard']), { desc: 'Armor made of connected stars.', elite: true });
  E('twin', 'Twin Comet', [112, 118], 'comet', '#ffb35a', {
    crash: { name: 'Crash', dmg: 18 }, orbit: { name: 'Orbit', block: 14, might: 2 },
  }, (e) => ((e.hist.length + e.slot) % 2 === 0 ? 'crash' : 'orbit'), { desc: 'Two comets, never apart.', elite: true });
  E('herald', 'Eclipse Herald', [190, 196], 'eye', '#5a2a6a', {
    stare: { name: 'Stare', apply: { exposed: 2, brittle: 2 } }, lance: { name: 'Lance', dmg: 28 }, dim: { name: 'Dim', mightAll: 2, block: 20 },
  }, cycle(['stare', 'lance', 'dim', 'lance']), { desc: 'The dark that comes before the dark.', elite: true });
  E('unwritten', 'The Unwritten', [405, 405], 'unwritten', '#f4efe2', {
    erase: { name: 'Erase', apply: { dazed: 2, exposed: 2, brittle: 2 } }, storm: { name: 'Storm', dmg: 9, hits: 4 }, scribble: { name: 'Scribble', block: 25, addDraw: { x_smudge: 2 } }, finale: { name: 'Finale', dmg: 42 },
  }, cycle(['erase', 'storm', 'scribble', 'finale']), { desc: 'The blank edge of the atlas. It erases.', boss: true, startStatus: { rising: 1 } });
  E('archivist', 'Moon Archivist', [380, 380], 'archivist', '#a9b8ff', {
    summon: { name: 'Summon', summon: ['page', 'page'] }, hush: { name: 'Hush', dmg: 10, apply: { dazed: 3, brittle: 2 } }, tome: { name: 'Tome', dmg: 26 },
  }, (e, cb) => {
    const minions = cb.enemies.filter(x => !x.dead && x.minion).length;
    if (minions === 0 && last(e) !== 'summon') return 'summon';
    return last(e) === 'tome' ? 'hush' : 'tome';
  }, { desc: 'Keeper of every page ever written.', boss: true });
  E('page', 'Living Page', [18, 22], 'page', '#f2e6c8', {
    flutter: { name: 'Flutter', dmg: 8 }, fold: { name: 'Fold', block: 8 },
  }, noRepeat({ flutter: 70, fold: 30 }), { desc: 'A loose page with a papercut attitude.' });
  // Act 4: The Drowned Library
  E('angler', 'Index Angler', [104, 112], 'angler', '#2f6f8f', {
    lure: { name: 'Lure', apply: { exposed: 2, dazed: 1 } }, chomp: { name: 'Chomp', dmg: 25 }, gulp: { name: 'Gulp', dmg: 15, drain: true },
  }, (e) => (!e.hist.length ? 'lure' : ['chomp', 'gulp', 'lure', 'chomp'][(e.hist.length - 1) % 4]), { desc: 'Follow the little light. Go on.' });
  E('jelly', 'Lamp Jelly', [40, 46], 'jelly', '#c77dff', {
    sting: { name: 'Sting', dmg: 10, apply: { blight: 2 } }, pulse: { name: 'Pulse', mightAll: 2, blockAll: 6 },
  }, noRepeat({ sting: 70, pulse: 30 }, 'sting'), { desc: 'A reading lamp with feelings.' });
  E('eel', 'Ribbon Eel', [64, 70], 'eel', '#3fbf9f', {
    shock: { name: 'Shock', dmg: 12, apply: { soaked: 1 } }, coil: { name: 'Coil', dmg: 7, hits: 2, block: 8 },
  }, noRepeat({ shock: 50, coil: 50 }), { desc: 'A bookmark that bites. Drains your Energy.' });
  E('bookworm', 'Deep Bookworm', [84, 92], 'worm', '#d9a05a', {
    nibble: { name: 'Nibble', dmg: 6, hits: 3 }, digest: { name: 'Digest', block: 14, might: 3 }, spit: { name: 'Spit', dmg: 12, addDraw: { x_smudge: 1 } },
  }, noRepeat({ nibble: 40, digest: 25, spit: 35 }, 'nibble'), { desc: 'Has eaten every ending in the building.' });
  E('puffer', 'Pin Puffer', [58, 64], 'puffer', '#e8b04a', {
    puff: { name: 'Puff Up', brambles: 2, block: 14 }, bonk: { name: 'Bonk', dmg: 15 },
  }, noRepeat({ puff: 40, bonk: 60 }, 'puff'), { desc: 'Do not hug.' });
  E('shark', 'Red-Pen Shark', [270, 280], 'shark', '#7a8fa8', {
    circle: { name: 'Circle', might: 4, block: 18 }, strike: { name: 'Strike Out', dmg: 30 }, rend: { name: 'Rend', dmg: 8, hits: 3, apply: { exposed: 1 } },
  }, cycle(['rend', 'strike', 'circle', 'rend', 'strike']), { desc: 'The harshest editor in the sea.', elite: true });
  E('siren', 'Siren Scribe', [225, 235], 'siren', '#e07ab0', {
    aria: { name: 'Aria', apply: { dazed: 2, brittle: 2, soaked: 1 } }, crescendo: { name: 'Crescendo', dmg: 9, hits: 3 }, verse: { name: 'Verse', dmg: 18, drain: true },
  }, cycle(['aria', 'crescendo', 'verse', 'crescendo']), { desc: 'Her lullabies have footnotes.', elite: true });
  E('diver', 'Rusted Diver', [130, 138], 'diver', '#b8763a', {
    anchor: { name: 'Anchor Swing', dmg: 21 }, seal: { name: 'Seal Up', metal: 4, block: 12 }, flare: { name: 'Flare', dmg: 10, add: { x_scald: 1 } },
  }, (e) => (!e.hist.length ? (e.slot % 2 ? 'seal' : 'flare') : ['anchor', 'flare', 'anchor', 'seal'][(e.hist.length + e.slot) % 4]), { desc: 'Nobody has opened the helmet to check.', elite: true });
  E('kraken', 'Kraken of Volumes', [520, 520], 'kraken', '#7a3f9f', {
    call: { name: 'Call the Arms', summon: ['tentacle', 'tentacle'] }, ink: { name: 'Ink Cloud', dmg: 12, apply: { dazed: 2, soaked: 1 } }, crush: { name: 'Crush', dmg: 30 }, squeeze: { name: 'Squeeze', dmg: 8, hits: 4 },
  }, (e, cb) => {
    const arms = cb.enemies.filter(x => !x.dead && x.minion).length;
    const calls = e.hist.filter(h => h === 'call').length;
    if (!arms && last(e) !== 'call' && e.hist.length >= calls * 4) return 'call';
    return { call: 'ink', ink: 'crush', crush: 'squeeze', squeeze: 'ink' }[last(e)] || 'ink';
  }, { desc: 'Eight arms, eight overdue books.', boss: true });
  E('tentacle', 'Grabby Arm', [38, 44], 'tentacle', '#9a5fc0', {
    slap: { name: 'Slap', dmg: 10 }, grab: { name: 'Grab', dmg: 6, apply: { brittle: 1 } },
  }, noRepeat({ slap: 60, grab: 40 }), { desc: 'It wants your book back.' });
  E('librarian', 'The Drowned Librarian', [560, 560], 'librarian', '#4f9fb8', {
    hush: { name: 'Hush', apply: { dazed: 2, brittle: 2, exposed: 1 } }, fine: { name: 'Late Fee', dmg: 18, steal: 30 }, wave: { name: 'Flood the Stacks', dmg: 11, hits: 3 }, catalog: { name: 'Catalog', block: 30, might: 3 }, rage: { name: 'Closing Time', might: 5, block: 25, enrage: 1 },
  }, (e) => {
    if (e.hp <= e.max / 2 && !e.hist.includes('rage')) return 'rage';
    return ['hush', 'wave', 'fine', 'catalog'][e.hist.filter(h => h !== 'rage').length % 4];
  }, { desc: 'Shhh. At half HP, the library closes.', boss: true });

  // Act 5: The Burning Press
  E('stamper', 'Stamp Trooper', [78, 84], 'stamper', '#c0463a', {
    press: { name: 'Press', dmg: 17 }, approve: { name: 'Approve', mightAll: 2, block: 10 }, deny: { name: 'Deny', dmg: 9, apply: { brittle: 2 } },
  }, noRepeat({ press: 50, approve: 20, deny: 30 }), { desc: 'DENIED. DENIED. DENIED.' });
  E('letter', 'Loose Type', [34, 40], 'letter', '#9aa3b5', {
    clack: { name: 'Clack', dmg: 11 }, shuffle: { name: 'Shuffle', block: 8, might: 2 },
  }, noRepeat({ clack: 70, shuffle: 30 }), { desc: 'One angry letter. They travel in words.' });
  E('salamander', 'Ember Newt', [112, 120], 'salamander', '#ff7a3a', {
    spit: { name: 'Fire Spit', dmg: 16, add: { x_scald: 2 } }, lash: { name: 'Tail Lash', dmg: 10, hits: 2 }, bask: { name: 'Bask', might: 4, block: 12 },
  }, noRepeat({ spit: 40, lash: 40, bask: 20 }, 'spit'), { desc: 'Sleeps in the furnace. Wakes up grumpy.' });
  E('roller', 'Ink Roller', [140, 150], 'roller', '#4a4f6a', {
    rev: { name: 'Rev', might: 3, block: 16 }, flatten: { name: 'Flatten', dmg: 30 }, smear: { name: 'Smear', dmg: 14, apply: { exposed: 2 } },
  }, cycle(['smear', 'flatten', 'rev', 'flatten']), { desc: 'Everything is flat if you push hard enough.' });
  E('cinder', 'Cinder Wisp', [44, 50], 'wisp', '#ff9a3a', {
    flare: { name: 'Flare', dmg: 13 }, kindle: { name: 'Kindle', mightAll: 2 },
  }, noRepeat({ flare: 70, kindle: 30 }), { desc: 'A spark that learned to hold a grudge.', startStatus: { reborn: 1 } });
  E('typesetter', 'The Typesetter', [300, 310], 'typesetter', '#8a6a4a', {
    set: { name: 'Set the Line', summon: ['letter', 'letter'] }, hammer: { name: 'Hammer', dmg: 27 }, justify: { name: 'Justify', mightAll: 2, blockAll: 14 },
  }, (e, cb) => {
    const n = cb.enemies.filter(x => !x.dead && x.minion).length;
    if (!n && last(e) !== 'set') return 'set';
    return last(e) === 'hammer' ? 'justify' : 'hammer';
  }, { desc: 'Spells out your doom, one letter at a time.', elite: true });
  E('ashbird', 'Ash Phoenix', [190, 200], 'phoenix', '#ff8a3d', {
    dive: { name: 'Dive', dmg: 24 }, feathers: { name: 'Burning Feathers', dmg: 7, hits: 3, add: { x_scald: 1 } }, preen: { name: 'Preen', might: 3, block: 18 },
  }, cycle(['feathers', 'dive', 'preen', 'dive']), { desc: 'Beat it once. Then beat it again.', elite: true, startStatus: { reborn: 1 } });
  E('censor', 'The Censor', [330, 340], 'censor', '#2a2430', {
    redact: { name: 'Redact', addDraw: { x_smudge: 2 }, apply: { soaked: 1, exposed: 2 } }, blackout: { name: 'Blackout', dmg: 34 }, bar: { name: 'Black Bar', block: 28, might: 3 },
  }, cycle(['redact', 'blackout', 'bar', 'blackout']), { desc: '[THIS DESCRIPTION HAS BEEN REMOVED]', elite: true });
  E('press', 'The Great Press', [700, 700], 'press', '#a8483a', {
    heat: { name: 'Heat Up', might: 3, metal: 5, add: { x_scald: 2 } }, stamp: { name: 'Stamp', dmg: 15, hits: 2 }, steam: { name: 'Steam', dmg: 16, apply: { dazed: 1, brittle: 2 } }, gather: { name: 'Wind the Screw', block: 35 }, slam: { name: 'FULL PAGE', dmg: 52 },
  }, cycle(['heat', 'stamp', 'steam', 'gather', 'slam']), { desc: 'When it winds the screw, get ready.', boss: true });
  E('author', 'The Author', [640, 640], 'author', '#d8b25a', {
    outline: { name: 'Outline', apply: { exposed: 2, brittle: 2, dazed: 1 } }, draft: { name: 'First Draft', dmg: 9, hits: 4 }, edit: { name: 'Edit', dmg: 24, apply: { soaked: 1 } }, coffee: { name: 'Coffee Break', block: 28, might: 3 },
    rewrite: { name: 'Rewrite!', summon: ['page', 'page'], block: 30, might: 3 }, twist: { name: 'Plot Twist', dmg: 14, hits: 3 }, ending: { name: 'The End', dmg: 46 },
  }, (e) => {
    const cut = e.hist.indexOf('rewrite');
    if (e.hp <= e.max / 2 && cut < 0) return 'rewrite';
    if (cut < 0) return ['outline', 'draft', 'edit', 'coffee'][e.hist.length % 4];
    return ['twist', 'outline', 'ending', 'coffee'][(e.hist.length - cut - 1) % 4];
  }, { desc: 'Wrote all of this. Is not happy with how it is going.', boss: true });

  // Event foes scale with the act they appear in.
  E('papergolem', 'Paper Golem', [56, 60], 'golem', '#efe4c6', {
    fold: { name: 'Fold', block: 10, might: 2 }, crumple: { name: 'Crumple', dmg: 12 }, riddle: { name: 'Riddle', apply: { dazed: 2 } },
  }, cycle(['riddle', 'crumple', 'fold', 'crumple']), { desc: 'A riddle wrapped in a paper body.', elite: true, scales: true });
  E('tollpirate', 'Toll Pirate', [40, 44], 'pirate', '#8a4fb0', {
    cutlass: { name: 'Cutlass', dmg: 10 }, smoke: { name: 'Smoke', block: 10 },
  }, noRepeat({ cutlass: 70, smoke: 30 }), { desc: 'Collects tolls nobody agreed to.', scales: true });

  const ACTS = [
    null,
    {
      name: 'The Inkwood', sub: 'Act I', sky: ['#1c2a22', '#3a5240'], ink: '#e8e0c8', paper: '#efe4c6', accent: '#8ccf6e',
      easy: [['blot', 'blot'], ['imp', 'imp'], ['moth'], ['fox']],
      hard: [['beetle'], ['fox', 'blot'], ['blot', 'blot', 'blot'], ['moth', 'imp'], ['imp', 'fox'], ['beetle', 'blot']],
      elite: [['bear'], ['lantern', 'lantern', 'lantern'], ['knight']],
      boss: [['inkcap'], ['wyrm']],
    },
    {
      name: 'The Brass Archipelago', sub: 'Act II', sky: ['#1a2a3a', '#4a6a7a'], ink: '#f2e2c0', paper: '#e9dcc0', accent: '#f0b54a',
      easy: [['gull', 'gull'], ['crab'], ['pirate']],
      hard: [['drone', 'drone', 'drone'], ['sprite', 'gull'], ['crab', 'gull'], ['pirate', 'drone'], ['sprite', 'drone'], ['crab', 'drone']],
      elite: [['golem'], ['duelist'], ['captain', 'gull']],
      boss: [['engine'], ['admiral']],
    },
    {
      name: 'The Starless Margin', sub: 'Act III', sky: ['#0d0b1e', '#2a2050'], ink: '#e6e0ff', paper: '#dcd6ee', accent: '#b7a6ff',
      easy: [['wisp', 'wisp'], ['nebula']],
      hard: [['wisp', 'wisp', 'wisp'], ['comet'], ['eye'], ['eater'], ['nebula', 'nebula'], ['comet', 'wisp']],
      elite: [['constellation'], ['twin', 'twin'], ['herald']],
      boss: [['unwritten'], ['archivist']],
    },
    {
      name: 'The Drowned Library', sub: 'Act IV', hp: 1.1, dmg: 1, sky: ['#04222f', '#0f5666'], ink: '#d6f4f0', paper: '#cfe3dc', accent: '#5fe0d0',
      easy: [['eel', 'jelly'], ['angler'], ['puffer', 'puffer']],
      hard: [['bookworm', 'jelly'], ['jelly', 'jelly', 'jelly'], ['eel', 'eel'], ['angler', 'jelly'], ['puffer', 'eel'], ['bookworm', 'puffer']],
      elite: [['shark'], ['siren'], ['diver', 'diver']],
      boss: [['kraken'], ['librarian']],
    },
    {
      name: 'The Burning Press', sub: 'Act V', hp: 1.2, dmg: 1.15, sky: ['#2a0d08', '#7a2e14'], ink: '#ffe6c8', paper: '#ecd0ac', accent: '#ff8a4a',
      easy: [['stamper', 'letter'], ['salamander'], ['cinder', 'cinder']],
      hard: [['letter', 'letter', 'letter', 'letter'], ['roller'], ['salamander', 'cinder'], ['stamper', 'stamper'], ['stamper', 'letter', 'letter'], ['roller', 'letter']],
      elite: [['typesetter'], ['ashbird'], ['censor']],
      boss: [['press'], ['author']],
    },
  ];
  const LAST_ACT = 5;

  // ---------- Endless ----------
  // After Act V the atlas can keep going. Each endless act revisits a place from the atlas with
  // everything in it raised to Act V strength (base), then GROW per endless act on top.
  const ENDLESS = {
    hp: [0, 4.4, 2.5, 1.6, 1.2, 1], dmg: [0, 2.5, 1.9, 1.35, 1.12, 1],
    growHp: 1.22, growDmg: 1.12,
    names: ['Unnumbered', 'Torn', 'Twice-Folded', 'Upside-Down', 'Forgotten', 'Backwards', 'Smudged', 'Overdue', 'Borrowed', 'Impossible'],
  };
  // Omens: one is picked at the start of every endless act and lasts for the rest of the run.
  // hp: enemy HP multiplier · foe(k, e, n): set up each enemy · start(k, n): set up the fight · go: the gift
  const OMENS = {
    thick: { name: 'Thick Ink', icon: 'blot', bad: 'Enemies have 15% more HP.', good: 'Gain 150 gold.', hp: 1.15, go: run => { run.gold += 150; } },
    sharp: { name: 'Sharpened Nibs', icon: 'quill', bad: 'Enemies start with 2 Might.', good: 'Gain a random rare curio.', foe: { might: 2 }, go: (run, api) => api.gainRelic(run, api.randomRelic(run, 'rew', 'r')) },
    thorned: { name: 'Thorned Pages', icon: 'thorn', bad: 'Enemies start with 2 Brambles.', good: 'Raise your max HP by 15.', foe: { brambles: 2 }, go: run => { run.maxHp += 15; run.hp += 15; } },
    warded: { name: 'Sealed Covers', icon: 'ward', bad: 'Enemies start with 2 Ward.', good: 'Upgrade 5 random cards.', foe: { ward: 2 }, go: (run, api) => api.upgradeRandom(run, 5) },
    bound: { name: 'Iron Spines', icon: 'metal', bad: 'Enemies gain 5 Block every turn.', good: 'Gain 2 random curios.', foe: { metal: 5 }, go: (run, api) => { for (let i = 0; i < 2; i++) api.gainRelic(run, api.randomRelic(run, 'rew')); } },
    margins: { name: 'Creeping Margins', icon: 'scribble', bad: 'Start each fight with 2 Smudges in your draw pile.', good: 'Add 2 upgraded rare cards to your deck.', junk: { x_smudge: 2 }, go: (run, api) => { for (const c of api.rollCards(run, 2, 'r')) api.addCard(run, c.id, 1); } },
    damp: { name: 'Damp Paper', icon: 'drops', bad: 'Start each fight with 2 Dazed and 2 Brittle.', good: 'Raise your max HP by 10 and gain 80 gold.', me: { dazed: 2, brittle: 2 }, go: run => { run.maxHp += 10; run.hp += 10; run.gold += 80; } },
    hungry: { name: 'Hungry Dark', icon: 'noxious', bad: 'Enemies gain 1 Might at the end of every turn.', good: 'Gain a random boss curio.', foe: { rising: 1 }, go: (run, api) => api.gainRelic(run, api.randomRelic(run, 'rew', 'boss')) },
  };

  // ---------- Events ----------
  // choices(run, api) -> [{ label, desc, ok, go }] · go returns { msg, pick?, fight?, offer?, relic? }
  const EVENTS = [
    {
      id: 'wish', title: 'Wishing Inkwell', icon: 'pot', acts: [1, 2, 3, 4, 5],
      text: 'A bubbling inkwell sits on a stump, humming softly. Coins glint at the bottom. Somebody\'s wishes came true here, maybe.',
      choices: (run, api) => [
        { label: 'Toss in 70 gold', desc: 'Gain a random curio.', ok: run.gold >= 70, go: () => { run.gold -= 70; const r = api.randomRelic(run, 'evt'); api.gainRelic(run, r); return { msg: 'The ink swirls and spits out a curio!', relic: r }; } },
        { label: 'Drink the ink', desc: 'Heal 33% of max HP. Add a Blot to your deck.', ok: true, go: () => { api.heal(run, Math.round(run.maxHp / 3)); api.addCard(run, 'x_blot'); return { msg: 'It tastes like blueberries and regret. You feel better, mostly.' }; } },
        { label: 'Leave it be', desc: 'Nothing happens.', ok: true, go: () => ({ msg: 'You leave the wishes to someone else.' }) },
      ],
    },
    {
      id: 'cartographer', title: 'Lost Cartographer', icon: 'map', acts: [1, 2, 3, 4, 5],
      text: 'A mapmaker in a very large hat waves you down. "I\'ve drawn myself into a corner! Help me out and I\'ll tune up your spells."',
      choices: (run, api) => [
        { label: 'Pay 40 gold', desc: 'Upgrade 2 random cards.', ok: run.gold >= 40, go: () => { run.gold -= 40; const n = api.upgradeRandom(run, 2); return { msg: `They scribble in your margins. ${n} card${n === 1 ? '' : 's'} upgraded.` }; } },
        { label: 'Help redraw the map', desc: 'Lose 6 HP. Gain 60 gold.', ok: run.hp > 6, go: () => { api.damage(run, 6); run.gold += 60; return { msg: 'You trudge through brambles holding a measuring tape. They pay well.' }; } },
        { label: 'Decline politely', desc: 'Nothing happens.', ok: true, go: () => ({ msg: '"Fine, fine. I\'ll ask the moths."' }) },
      ],
    },
    {
      id: 'riddle', title: 'Paper Golem\'s Riddle', icon: 'golem', acts: [1, 2, 3, 4, 5],
      text: 'A golem of crumpled paper unfolds across the path. "What has a spine but no bones?" It doesn\'t wait for an answer. It wants a duel.',
      choices: () => [
        { label: 'Accept the duel', desc: 'Fight an elite-strength Paper Golem. Win a curio.', ok: true, go: () => ({ msg: 'The golem cracks its paper knuckles.', fight: ['papergolem'], elite: true }) },
        { label: '"A book!"', desc: 'Gain 25 gold.', ok: true, go: (run) => { run.gold += 25; return { msg: 'The golem sulks, drops a coin purse, and folds itself away.' }; } },
      ],
    },
    {
      id: 'shrine', title: 'Mossy Shrine', icon: 'shrine', acts: [1, 2, 3, 4, 5],
      text: 'A quiet shrine covered in moss and tiny paper cranes. A sign reads: "Leave what weighs you down, or polish what you love."',
      choices: (run, api) => [
        { label: 'Leave a card behind', desc: 'Remove a card from your deck.', ok: api.removable(run).length > 0, go: () => ({ msg: 'Pick a card to leave at the shrine.', pick: 'remove' }) },
        { label: 'Polish a card', desc: 'Upgrade a card.', ok: api.upgradable(run).length > 0, go: () => ({ msg: 'Pick a card to polish.', pick: 'upgrade' }) },
        { label: 'Bow and move on', desc: 'Nothing happens.', ok: true, go: () => ({ msg: 'The paper cranes rustle approvingly.' }) },
      ],
    },
    {
      id: 'torn', title: 'The Torn Page', icon: 'page', acts: [1, 2, 3, 4, 5],
      text: 'A loose page flaps against a tree, its edge sharp as a knife. The writing on it glows. Grabbing it will sting.',
      choices: (run, api) => [
        { label: 'Grab the page', desc: 'Lose 8 HP. Choose 1 of 2 rare cards.', ok: run.hp > 8, go: () => { api.damage(run, 8); return { msg: 'Ow. Papercut. But look at these spells...', offer: api.rollCards(run, 2, 'r') }; } },
        { label: 'Leave it flapping', desc: 'Nothing happens.', ok: true, go: () => ({ msg: 'Some pages are better left unread.' }) },
      ],
    },
    {
      id: 'stall', title: 'Gear Market Stall', icon: 'gear', acts: [1, 2, 3, 4, 5],
      text: 'A rattling cart piled with gears and odd cards. The owner, a sleepy crab, offers a trade: "One of yours for a mystery one of mine."',
      choices: (run, api) => [
        { label: 'Trade a card', desc: 'Transform a card into a random card.', ok: api.removable(run).length > 0, go: () => ({ msg: 'Pick a card to trade away.', pick: 'transform' }) },
        { label: 'Buy a mystery card (35 gold)', desc: 'Add a random uncommon card.', ok: run.gold >= 35, go: () => { run.gold -= 35; const id = api.rollCards(run, 1, 'u')[0]; api.addCard(run, id); return { msg: `The crab hands over ${api.cardName(id)}.` }; } },
        { label: 'Walk away', desc: 'Nothing happens.', ok: true, go: () => ({ msg: 'The crab goes back to sleep.' }) },
      ],
    },
    {
      id: 'fortune', title: 'Clockwork Fortune', icon: 'clock', acts: [1, 2, 3, 4, 5],
      text: 'A brass fortune-teller in a glass box clicks to life. "INSERT COIN," it says, in a voice like a music box.',
      choices: (run, api) => [
        { label: 'Insert 20 gold', desc: 'Something random happens. Probably good.', ok: run.gold >= 20, go: () => {
          run.gold -= 20;
          const x = api.rand(run, 'evt');
          if (x < 0.4) { run.gold += 55; return { msg: 'JACKPOT! Coins spill out. You gain 55 gold.' }; }
          if (x < 0.7) { api.upgradeRandom(run, 1); return { msg: '"YOUR FUTURE IS BRIGHT." A random card is upgraded.' }; }
          if (x < 0.9) { const r = api.randomRelic(run, 'evt', 'c'); api.gainRelic(run, r); return { msg: 'A tiny curio drops into the tray.', relic: r }; }
          api.addCard(run, 'x_blot'); return { msg: '"BAD LUCK." It spits an ink Blot at you. A Blot joins your deck.' };
        } },
        { label: 'Ignore the machine', desc: 'Nothing happens.', ok: true, go: () => ({ msg: '"COWARD," it chimes, sweetly.' }) },
      ],
    },
    {
      id: 'tidepool', title: 'Warm Tidepool', icon: 'wave', acts: [2, 3, 4, 5],
      text: 'A glowing tidepool, warm as bathwater. Something shiny glimmers at the very bottom, past a lot of grabby anemones.',
      choices: (run, api) => [
        { label: 'Soak for a while', desc: 'Heal 30% of max HP.', ok: true, go: () => { api.heal(run, Math.round(run.maxHp * 0.3)); return { msg: 'Your toes are wrinkly. You feel great.' }; } },
        { label: 'Dive for the shiny thing', desc: 'Lose 10 HP. Gain a random uncommon curio.', ok: run.hp > 10, go: () => { api.damage(run, 10); const r = api.randomRelic(run, 'evt', 'u'); api.gainRelic(run, r); return { msg: 'The anemones nibble, but you got it!', relic: r }; } },
        { label: 'Keep walking', desc: 'Nothing happens.', ok: true, go: () => ({ msg: 'You stay dry and a little curious.' }) },
      ],
    },
    {
      id: 'star', title: 'Fallen Star Fragment', icon: 'star', acts: [2, 3, 4, 5],
      text: 'A shard of star lies half-buried, pulsing gently. It\'s heavy and humming with power. Carrying it would be a burden.',
      choices: (run, api) => [
        { label: 'Take the shard', desc: 'Gain a random rare curio. Add Writer\'s Block to your deck.', ok: true, go: () => { const r = api.randomRelic(run, 'evt', 'r'); api.gainRelic(run, r); api.addCard(run, 'x_writer'); return { msg: 'It hums in your bag. Your thoughts feel slower.', relic: r }; } },
        { label: 'Bask in its glow', desc: 'Raise max HP by 6.', ok: true, go: () => { run.maxHp += 6; run.hp += 6; return { msg: 'Warm starlight fills you up.' }; } },
      ],
    },
    {
      id: 'library', title: 'Library of Echoes', icon: 'book', acts: [1, 2, 3, 4, 5],
      text: 'Whispering shelves stretch into the dark. Three books glow on a lectern. A comfy armchair sits in the corner, very tempting.',
      choices: (run, api) => [
        { label: 'Read a book', desc: 'Choose 1 of 3 cards to add.', ok: true, go: () => ({ msg: 'The pages whisper. Choose one.', offer: api.rollCards(run, 3) }) },
        { label: 'Nap in the armchair', desc: 'Heal 35% of max HP.', ok: true, go: () => { api.heal(run, Math.round(run.maxHp * 0.35)); return { msg: 'You wake up refreshed with a book on your face.' }; } },
      ],
    },
    {
      id: 'toll', title: 'Sky Pirate Toll', icon: 'pirate', acts: [2],
      text: 'Two sky pirates in cog-shaped hats swing down on ropes. "Toll bridge!" There is no bridge. "Pay up anyway!"',
      choices: (run, api) => [
        { label: 'Pay 50 gold', desc: 'They let you pass.', ok: run.gold >= 50, go: () => { run.gold -= 50; return { msg: '"Pleasure doing business!" They swing off.' }; } },
        { label: 'Refuse', desc: 'Fight two Toll Pirates. Normal fight reward.', ok: true, go: () => ({ msg: '"Cutlasses out, lads!"', fight: ['tollpirate', 'tollpirate'] }) },
        { label: 'Distract them', desc: 'Lose 7 HP sneaking past.', ok: run.hp > 7, go: () => { api.damage(run, 7); return { msg: 'You point at a seagull. It works, mostly.' }; } },
      ],
    },
    {
      id: 'mirror', title: 'Mirror Lake', icon: 'mirror', acts: [2, 3, 4, 5],
      text: 'The lake is so still it reflects your whole spellbook. Dip a card in and it comes out... twice.',
      choices: (run, api) => [
        { label: 'Dip a card', desc: 'Duplicate a card in your deck.', ok: true, go: () => ({ msg: 'Pick a card to copy.', pick: 'dupe' }) },
        { label: 'Skip a stone', desc: 'Nothing happens. Very relaxing.', ok: true, go: () => ({ msg: 'Four skips! Nice.' }) },
      ],
    },
    {
      id: 'dictionary', title: 'The Hungry Dictionary', icon: 'book', acts: [1, 2, 3, 4, 5],
      text: 'A huge dictionary blocks the path, chewing. "Feed me a word," it mumbles. "A good one. Or a bad one. I am not picky."',
      choices: (run, api) => [
        { label: 'Feed it a card', desc: 'Lose 4 HP to its teeth. Remove a card from your deck.', ok: run.hp > 4 && api.removable(run).length > 0, go: () => { api.damage(run, 4); return { msg: 'It opens wide. Mind your fingers.', pick: 'remove' }; } },
        { label: 'Read it a story', desc: 'Upgrade a random card.', ok: true, go: () => { api.upgradeRandom(run, 1); return { msg: 'It falls asleep halfway through and mutters a useful synonym.' }; } },
      ],
    },
    {
      id: 'contract', title: 'The Blank Contract', icon: 'page', acts: [3, 4, 5],
      text: 'A contract hangs in the air with a pen beside it. Every line is blank except the last: "Sign here." The pen is warm.',
      choices: (run, api) => [
        { label: 'Sign it', desc: 'Gain 180 gold. Add 2 Blots to your deck.', ok: true, go: () => { run.gold += 180; api.addCard(run, 'x_blot'); api.addCard(run, 'x_blot'); return { msg: 'Coins pour out of the signature. So does quite a lot of ink.' }; } },
        { label: 'Cross out the last line', desc: 'Raise max HP by 5.', ok: true, go: () => { run.maxHp += 5; run.hp += 5; return { msg: 'The contract sighs and folds itself into a small, proud hat.' }; } },
      ],
    },
    {
      id: 'squid', title: 'Three-Shell Squid', icon: 'orb', acts: [2, 3, 4, 5],
      text: 'A squid in a waistcoat shuffles three shells with far too many arms. "Find the pearl, friend! Easy money!"',
      choices: (run, api) => [
        { label: 'Bet 60 gold', desc: 'Half the time, win 150 gold back.', ok: run.gold >= 60, go: () => { run.gold -= 60; if (api.rand(run, 'evt') < 0.5) { run.gold += 150; return { msg: 'The pearl! The squid counts out 150 gold, one arm at a time.' }; } return { msg: 'Empty. The squid shrugs, which takes a while.' }; } },
        { label: 'Bet your blood', desc: 'Lose 10 HP. Half the time, gain an uncommon curio.', ok: run.hp > 10, go: () => { api.damage(run, 10); if (api.rand(run, 'evt') < 0.5) { const r = api.randomRelic(run, 'evt', 'u'); api.gainRelic(run, r); return { msg: 'The pearl! And something better underneath it.', relic: r }; } return { msg: 'Empty. "Dramatic, though," says the squid.' }; } },
        { label: 'Watch the arms', desc: 'Gain 20 gold.', ok: true, go: () => { run.gold += 20; return { msg: 'You spot the trick. The squid pays you to keep quiet.' }; } },
      ],
    },
    {
      id: 'candles', title: 'Room of Candles', icon: 'candle', acts: [3, 4, 5],
      text: 'A thousand unlit candles and one match. Each candle has a name written on it. One of them is yours.',
      choices: (run, api) => [
        { label: 'Light your own', desc: 'Raise max HP by 8.', ok: true, go: () => { run.maxHp += 8; run.hp += 8; return { msg: 'It burns steadily. You feel a little more certain of yourself.' }; } },
        { label: 'Light them all', desc: 'Lose 20% of your max HP as damage. Gain a random rare curio.', ok: run.hp > run.maxHp * 0.2, go: () => { api.damage(run, Math.round(run.maxHp * 0.2)); const r = api.randomRelic(run, 'evt', 'r'); api.gainRelic(run, r); return { msg: 'Very bright. Very warm. Slightly on fire. Worth it.', relic: r }; } },
      ],
    },
    {
      id: 'whale', title: 'The Reading Whale', icon: 'wave', acts: [4],
      text: 'A whale drifts between the shelves wearing tiny glasses. "Oh, a visitor! Would you read to me? My flippers are no good for pages."',
      choices: (run, api) => [
        { label: 'Read a bedtime story', desc: 'Heal 40% of max HP.', ok: true, go: () => { api.heal(run, Math.round(run.maxHp * 0.4)); return { msg: 'You both nod off. The whale hums in its sleep.' }; } },
        { label: 'Read it your spells', desc: 'Upgrade 2 random cards.', ok: true, go: () => { const n = api.upgradeRandom(run, 2); return { msg: `"Have you considered a comma there?" ${n} card${n === 1 ? '' : 's'} upgraded.` }; } },
        { label: 'Ask about the treasure', desc: 'Lose 12 HP. Gain 110 gold.', ok: run.hp > 12, go: () => { api.damage(run, 12); run.gold += 110; return { msg: 'It is in the whale. You go and get it.' }; } },
      ],
    },
    {
      id: 'ghostship', title: 'The Ghost Ship', icon: 'pirate', acts: [2, 4],
      text: 'A paper ship rests on the sand with its lamps still lit. Somebody is snoring below deck. The captain\'s chest is right there.',
      choices: (run, api) => [
        { label: 'Wake the crew', desc: 'Fight three Toll Pirates. Win an elite reward.', ok: true, go: () => ({ msg: '"Who goes there? ...Oh. It\'s a Tuesday. Attack!"', fight: ['tollpirate', 'tollpirate', 'tollpirate'], elite: true }) },
        { label: 'Grab the chest', desc: 'Gain 90 gold. Add Writer\'s Block to your deck.', ok: true, go: () => { run.gold += 90; api.addCard(run, 'x_writer'); return { msg: 'The gold is real. So is the curse on it.' }; } },
        { label: 'Tiptoe away', desc: 'Nothing happens.', ok: true, go: () => ({ msg: 'A plank creaks. The snoring continues.' }) },
      ],
    },
    {
      id: 'apprentice', title: 'The Press Apprentice', icon: 'hammer', acts: [5],
      text: 'A soot-covered kid leans out of the machinery. "Quick, while the boss is busy! I can reprint your cards. Good paper, too."',
      choices: (run, api) => [
        { label: 'Pay 70 gold', desc: 'Upgrade 4 random cards.', ok: run.gold >= 70, go: () => { run.gold -= 70; const n = api.upgradeRandom(run, 4); return { msg: `Clank, hiss, done. ${n} card${n === 1 ? '' : 's'} upgraded.` }; } },
        { label: 'Reprint one card', desc: 'Duplicate a card in your deck.', ok: true, go: () => ({ msg: 'Pick a card to copy.', pick: 'dupe' }) },
        { label: 'Swap one for a misprint', desc: 'Transform a card into a random card.', ok: api.removable(run).length > 0, go: () => ({ msg: 'Pick a card to feed the press.', pick: 'transform' }) },
      ],
    },
    {
      id: 'draft', title: 'The Discarded Draft', icon: 'scribble', acts: [4, 5],
      text: 'A crumpled page shows a hero who looks exactly like you, winning a fight you have not had yet. The ink is still wet.',
      choices: (run, api) => [
        { label: 'Learn the moves', desc: 'Choose 1 of 3 rare cards.', ok: true, go: () => ({ msg: 'You study the drawings. Choose one.', offer: api.rollCards(run, 3, 'r') }) },
        { label: 'Fix the ending', desc: 'Lose 10 HP. Raise max HP by 12.', ok: run.hp > 10, go: () => { api.damage(run, 10); run.maxHp += 12; return { msg: 'You cross out "barely survives" and write "thrives".' }; } },
      ],
    },
  ];

  const DATA = { HEROES, HERO_LIST, CH, CH_COLOR, KEYWORDS, STATUS, CARDS, RELICS, ENEMIES, ACTS, LAST_ACT, ENDLESS, OMENS, EVENTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
  else root.InkData = DATA;
})(typeof window !== 'undefined' ? window : globalThis);
