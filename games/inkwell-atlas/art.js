/* Inkwell Atlas art: icons, hero and creature portraits (inline SVG), and card markup.
   Everything is drawn from data, so new cards and enemies get art automatically. */
(function (root) {
  const D = root.InkData, C = root.InkCore;
  const { CARDS, RELICS, STATUS, KEYWORDS, CH_COLOR, HEROES } = D;

  // Icon names used by cards, curios, statuses and events, drawn as classic emoji (they render
  // on every school laptop) on top of painted backgrounds.
  const ICON = {
    quill: '✒️', shield: '🛡️', burst: '💥', arc: '🌙', twin: '⚔️', book: '📖', ribbon: '🎀', feather: '🪶', fist: '✊',
    scribble: '〰️', drop: '💧', thorn: '🌵', arrowup: '⏫', spiral: '🌀', bolt: '⚡', shield2: '🔰', sword: '🗡️', flag: '🚩',
    flame: '🔥', hammer: '🔨', heart: '❤️', dart: '🎯', fog: '🌫️', wave: '🌊', cards: '🃏', bubble: '🔵', rain: '🌧️',
    flask: '⚗️', drops: '💦', cloud: '☁️', wrench: '🔧', key: '🔑', gear: '⚙️', steam: '♨️', clock: '⏰', piston: '🔩',
    spring: '➰', battery: '🔋', magnet: '🧲', infinity: '♾️', tower: '🗼', lantern: '🏮', star: '⭐', sparkle: '✨',
    crown: '👑', blot: '⚫', pot: '🏺', gem: '💎', acorn: '🌰', anchor: '⚓', orb: '🔮', thimble: '🧵', cup: '☕',
    sun: '☀️', scissors: '✂️', fan: '🪭', pie: '🥧', kite: '🪁', map: '🗺️', compass: '🧭', stone: '🪨', pearl: '🦪',
    mirror: '🪞', hourglass: '⏳', bell: '🔔', eye: '👁️', coin: '🪙', heartgear: '💗', golem: '🗿', shrine: '⛩️',
    page: '📜', pirate: '🏴‍☠️', mighttemp: '💪', poise: '🧘', dazed: '💫', exposed: '🎯', brittle: '🧊', ward: '✳️',
    cogs: '⚙️', enrage: '😤', mend: '💚', metal: '🔩', demon: '😈', venom: '🐍', noxious: '☠️', storm: '⛈️', minion: '🔗',
    candle: '🕯️', purse: '👛', stamp: '📮', seal: '🔴', satchel: '🎒',
  };
  // Older laptops miss a few newer emoji; fall back to safer ones there.
  const RISKY = { '🪶': '🖋️', '🪭': '🎐', '🪁': '🎏', '🪨': '🌑', '🪞': '🔍', '🪙': '💰' };
  let safe = true;
  try {
    const c = document.createElement('canvas').getContext('2d');
    c.font = '16px sans-serif';
    safe = c.measureText('🪶').width < c.measureText('🪶🪶').width * 0.6 + 1;
  } catch (e) { safe = true; }
  const icon = name => { const e = ICON[name] || '✦'; return safe ? e : (RISKY[e] || e); };

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- Card text ----------
  const KW_RE = new RegExp(`\\b(${Object.keys(KEYWORDS).join('|')})\\b`, 'g');
  // live: { p, t } in combat, to show damage and Block after Might, Dazed, Exposed and so on.
  function cardText(c, live) {
    const d = C.cardDef(c);
    const v = C.vals(c);
    const base = d.v || {};
    let txt = d.txt.replace(/\{(\w+)(?::(\w+))?\}/g, (m, k, word) => {
      let n = v[k];
      if (n === undefined) return m;
      // {n:card} reads "1 card" or "3 cards".
      if (word) return `<b class="${c.up && d.u && k in d.u ? 'up' : ''}">${n}</b> ${word}${n === 1 ? '' : 's'}`;
      let cls = c.up && d.u && k in d.u ? 'up' : '';
      if (live && k === 'd' && d.type === 'atk') {
        const shown = C.attackValue(live.p, live.t, n);
        if (shown > n) cls = 'buff'; else if (shown < n) cls = 'nerf';
        n = shown;
      } else if (live && k === 'b') {
        const shown = C.blockValue(live.p, n);
        if (shown > n) cls = 'buff'; else if (shown < n) cls = 'nerf';
        n = shown;
      } else if (!cls && base[k] !== undefined && base[k] !== n) cls = 'up';
      return `<b class="${cls}">${n}</b>`;
    });
    txt = txt.replace(KW_RE, '<u>$1</u>');
    if (v.ex && !/Exhaust/.test(d.txt)) txt += ' <u>Exhaust</u>.';
    return txt;
  }
  function keywordsOf(c) {
    const d = C.cardDef(c);
    const found = new Set((d.txt.match(KW_RE) || []));
    if (C.vals(c).ex) found.add('Exhaust');
    return [...found].filter(k => KEYWORDS[k]).map(k => ({ k, desc: KEYWORDS[k] }));
  }

  const TYPE = { atk: 'Attack', skl: 'Skill', pow: 'Power', cur: 'Curse' };
  const RAR = { s: 'Starter', c: 'Common', u: 'Uncommon', r: 'Rare', x: 'Curse' };

  // opts: { live, cls, attrs, price, sold, playable, small }
  function card(c, opts = {}) {
    const d = C.cardDef(c);
    const col = CH_COLOR[d.ch] || '#8f86d8';
    const k = C.cost(c);
    const costTxt = k === -2 ? '' : k === -1 ? 'X' : k;
    const costCls = opts.live && typeof c.costTurn === 'number' && c.costTurn < d.cost ? 'cheap' : '';
    const name = esc(C.cardName(c));
    const long = d.txt.length > 52 ? 'long' : '';
    return `<div class="card ${d.type} r-${d.rar} ${long} ${c.up ? 'is-up' : ''} ${opts.playable === false ? 'unplayable' : ''} ${opts.cls || ''}" style="--cc:${col}" ${opts.attrs || ''}>
      <div class="card-in">
        ${costTxt !== '' ? `<i class="cost ${costCls}">${costTxt}</i>` : ''}
        <div class="card-name">${name}</div>
        <div class="card-art"><span>${icon(d.icon)}</span></div>
        <div class="card-type">${TYPE[d.type] || ''}</div>
        <div class="card-txt"><span>${cardText(c, opts.live)}</span></div>
      </div>
      ${opts.price !== undefined ? `<div class="price ${opts.sold ? 'sold' : ''}">${opts.sold ? 'Sold' : `💰 ${opts.price}`}</div>` : ''}
    </div>`;
  }
  // Tooltip body for a card: flavor plus keyword explanations.
  function cardTip(c) {
    const d = C.cardDef(c);
    const kws = keywordsOf(c).map(x => `<p><b>${x.k}</b> ${esc(x.desc)}</p>`).join('');
    return `<p class="tip-flavor">${esc(d.flavor || '')}</p>${kws}<p class="tip-meta">${RAR[d.rar] || ''} ${TYPE[d.type] || ''}${C.canUpgrade(c) ? ' · upgrades' : ''}</p>`;
  }

  function relic(id, opts = {}) {
    const r = RELICS[id];
    if (!r) return '';
    return `<div class="relic r-${r.rar} ${opts.cls || ''}" style="--rc:${r.color || '#c9a86a'}" data-tip-relic="${id}" ${opts.attrs || ''}><span>${icon(r.icon)}</span>${opts.count ? `<i>${opts.count}</i>` : ''}</div>`;
  }
  const relicTip = id => { const r = RELICS[id]; return `<h4>${esc(r.name)}</h4><p>${esc(r.desc)}</p><p class="tip-meta">${{ start: 'Starter', c: 'Common', u: 'Uncommon', r: 'Rare', boss: 'Boss' }[r.rar] || ''} curio</p>`; };

  function statusChips(who) {
    return Object.entries(who.st || {}).filter(([k, n]) => STATUS[k] && (n || k === 'might')).map(([k, n]) => {
      const s = STATUS[k];
      return `<span class="chip-st ${s.debuff ? 'debuff' : ''}" style="--sc:${s.color}" data-tip-status="${k}" data-n="${n}">${icon(s.icon || k)}<b>${n}</b></span>`;
    }).join('');
  }
  const statusTip = (k, n) => { const s = STATUS[k]; return `<h4>${esc(s.name)}</h4><p>${esc(s.desc.replace(/\{n\}/g, n))}</p>`; };

  // ---------- Portraits ----------
  const shade = (hex, amt) => {
    const n = parseInt(hex.slice(1), 16);
    const f = x => Math.max(0, Math.min(255, Math.round(x + amt * (amt > 0 ? 255 - x : x))));
    return '#' + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map(x => x.toString(16).padStart(2, '0')).join('');
  };
  let gid = 0;
  // A painted body gradient plus an outline, shared by every creature.
  function paint(color) {
    const id = 'g' + (++gid);
    return {
      id,
      defs: `<radialGradient id="${id}" cx="38%" cy="30%" r="80%"><stop offset="0" stop-color="${shade(color, 0.45)}"/><stop offset=".55" stop-color="${color}"/><stop offset="1" stop-color="${shade(color, -0.45)}"/></radialGradient>`,
      fill: `fill="url(#${id})" stroke="${shade(color, -0.6)}" stroke-width="2.5" stroke-linejoin="round"`,
    };
  }
  const eye = (x, y, r = 6, look = 1) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="#1d1626" stroke-width="1.5"/><circle cx="${x + look}" cy="${y + 1}" r="${r * 0.5}" fill="#1d1626"/><circle cx="${x + look + r * 0.2}" cy="${y - r * 0.15}" r="${r * 0.18}" fill="#fff"/>`;
  const eyes = (x1, x2, y, r) => eye(x1, y, r) + eye(x2, y, r);
  const angry = (x1, x2, y, r) => eyes(x1, x2, y, r) + `<path d="M${x1 - r} ${y - r - 3} L${x1 + r} ${y - r + 1} M${x2 + r} ${y - r - 3} L${x2 - r} ${y - r + 1}" stroke="#1d1626" stroke-width="3" stroke-linecap="round"/>`;
  const glowEye = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r * 1.8}" fill="${c}" opacity=".25"/><circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.3}" r="${r * 0.3}" fill="#fff"/>`;
  const mouth = (x, y, w, teeth) => `<path d="M${x - w} ${y} Q${x} ${y + w * 0.8} ${x + w} ${y}" fill="#3a1222" stroke="#1d1626" stroke-width="2"/>${teeth ? `<path d="M${x - w * 0.5} ${y + 1} l3 4 l3 -4 M${x + w * 0.2} ${y + 1} l3 4 l3 -4" fill="#fff"/>` : ''}`;

  const CREATURES = {
    blob: (p, c) => `<path d="M20 98 Q16 60 38 40 Q60 22 82 40 Q104 60 100 98 Q92 92 84 98 Q76 92 68 98 Q60 92 52 98 Q44 92 36 98 Q28 92 20 98Z" ${p.fill}/>${eyes(48, 72, 62, 8)}${mouth(60, 78, 8)}<ellipse cx="44" cy="44" rx="7" ry="4" fill="#fff" opacity=".35"/>`,
    beetle: (p, c) => `<path d="M30 78 l-12 14 M40 84 l-8 16 M90 78 l12 14 M80 84 l8 16" stroke="#1d1626" stroke-width="4" stroke-linecap="round"/><ellipse cx="60" cy="70" rx="38" ry="28" ${p.fill}/><path d="M60 42 V98" stroke="${shade(c, -0.6)}" stroke-width="2.5"/><circle cx="60" cy="44" r="16" fill="${shade(c, -0.35)}" stroke="#1d1626" stroke-width="2.5"/>${angry(53, 67, 42, 5)}<path d="M50 30 q-6 -14 -14 -14 M70 30 q6 -14 14 -14" stroke="#1d1626" stroke-width="3" fill="none"/>`,
    moth: (p, c) => `<path d="M60 60 Q20 20 14 50 Q10 80 60 70Z M60 60 Q100 20 106 50 Q110 80 60 70Z" ${p.fill}/><circle cx="32" cy="48" r="7" fill="#fff" opacity=".5"/><circle cx="88" cy="48" r="7" fill="#fff" opacity=".5"/><ellipse cx="60" cy="70" rx="10" ry="24" fill="${shade(c, -0.4)}" stroke="#1d1626" stroke-width="2.5"/>${eyes(55, 65, 54, 4)}<path d="M56 46 q-8 -16 -16 -16 M64 46 q8 -16 16 -16" stroke="#1d1626" stroke-width="2.5" fill="none"/>`,
    imp: (p, c) => `<path d="M42 40 L34 16 L52 34 Z M78 40 L86 16 L68 34 Z" ${p.fill}/><path d="M60 96 Q100 96 92 112" stroke="${shade(c, -0.4)}" stroke-width="4" fill="none"/><ellipse cx="60" cy="88" rx="22" ry="16" ${p.fill}/><circle cx="60" cy="56" r="26" ${p.fill}/>${angry(50, 70, 54, 7)}${mouth(60, 68, 9, true)}`,
    fox: (p, c) => `<path d="M88 76 Q114 60 108 92 Q100 104 86 92Z" ${p.fill}/><path d="M102 82 Q110 86 104 94" stroke="#fff" stroke-width="5" fill="none"/><ellipse cx="62" cy="84" rx="30" ry="18" ${p.fill}/><path d="M28 60 L40 28 L50 50 L70 50 L80 28 L92 60 Q92 82 60 86 Q28 82 28 60Z" ${p.fill}/><path d="M44 70 Q60 92 76 70 Q60 76 44 70Z" fill="#fff" opacity=".85"/>${angry(48, 72, 60, 6)}<circle cx="60" cy="74" r="4" fill="#1d1626"/>`,
    bear: (p, c) => `<circle cx="34" cy="32" r="12" ${p.fill}/><circle cx="86" cy="32" r="12" ${p.fill}/><path d="M18 106 Q14 50 60 44 Q106 50 102 106Z" ${p.fill}/><circle cx="60" cy="50" r="30" ${p.fill}/><ellipse cx="60" cy="62" rx="14" ry="10" fill="${shade(c, 0.35)}"/>${angry(48, 72, 46, 6)}<ellipse cx="60" cy="57" rx="5" ry="4" fill="#1d1626"/>${mouth(60, 66, 7, true)}`,
    lantern: (p, c) => `<path d="M60 10 V22" stroke="#1d1626" stroke-width="3"/><rect x="44" y="20" width="32" height="8" rx="3" fill="#4a3b2a" stroke="#1d1626" stroke-width="2"/><path d="M40 30 H80 L86 84 H34Z" ${p.fill}/><circle cx="60" cy="60" r="22" fill="#fff4b0" opacity=".55"/>${glowEye(52, 58, 5, '#ff7b2e')}${glowEye(68, 58, 5, '#ff7b2e')}<rect x="38" y="84" width="44" height="8" rx="3" fill="#4a3b2a" stroke="#1d1626" stroke-width="2"/>`,
    knight: (p, c) => `<path d="M30 108 L36 62 H84 L90 108Z" ${p.fill}/><path d="M36 64 Q34 20 60 18 Q86 20 84 64Z" ${p.fill}/><rect x="40" y="40" width="40" height="8" rx="2" fill="#1d1626"/>${glowEye(50, 44, 3, '#ff5a5a')}${glowEye(70, 44, 3, '#ff5a5a')}<path d="M60 18 Q66 2 80 6" stroke="#e0524f" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M96 30 V100" stroke="#cfd6e0" stroke-width="6"/><path d="M88 92 H104" stroke="#6b5a3e" stroke-width="5"/>`,
    mushroom: (p, c) => `<path d="M44 66 Q40 104 52 106 H68 Q80 104 76 66Z" fill="#f4e6c8" stroke="#1d1626" stroke-width="2.5"/><path d="M10 66 Q14 14 60 14 Q106 14 110 66Z" ${p.fill}/><circle cx="36" cy="40" r="8" fill="#fff" opacity=".8"/><circle cx="72" cy="30" r="6" fill="#fff" opacity=".8"/><circle cx="88" cy="50" r="7" fill="#fff" opacity=".8"/>${angry(52, 68, 82, 5)}${mouth(60, 94, 6)}`,
    wyrm: (p, c) => `<path d="M14 100 Q30 70 50 86 Q70 102 80 70 Q86 46 70 34" stroke="${shade(c, -0.55)}" stroke-width="26" fill="none" stroke-linecap="round"/><path d="M14 100 Q30 70 50 86 Q70 102 80 70 Q86 46 70 34" stroke="url(#${p.id})" stroke-width="20" fill="none" stroke-linecap="round"/><path d="M54 18 Q90 10 100 34 Q96 52 70 50 Q50 46 54 18Z" ${p.fill}/><path d="M60 20 L54 4 L68 16 M80 16 L84 2 L90 20" ${p.fill}/>${angry(70, 86, 30, 5)}<path d="M94 42 L104 46 L96 48" fill="#fff"/><path d="M100 40 q12 -2 14 -10" stroke="#ff7b2e" stroke-width="3" fill="none"/>`,
    crab: (p, c) => `<path d="M24 70 L10 50 M96 70 L110 50" stroke="${shade(c, -0.5)}" stroke-width="5"/><path d="M4 42 Q10 28 22 40 Q14 50 4 42Z M116 42 Q110 28 98 40 Q106 50 116 42Z" ${p.fill}/><path d="M30 90 l-10 14 M40 94 l-6 14 M90 90 l10 14 M80 94 l6 14" stroke="#1d1626" stroke-width="4" stroke-linecap="round"/><ellipse cx="60" cy="78" rx="38" ry="22" ${p.fill}/><path d="M50 58 V44 M70 58 V44" stroke="#1d1626" stroke-width="3"/>${eyes(50, 70, 42, 6)}${mouth(60, 84, 8)}`,
    gull: (p, c) => `<path d="M60 64 Q24 30 6 50 Q30 52 46 74Z M60 64 Q96 30 114 50 Q90 52 74 74Z" fill="#f2f4f8" stroke="#1d1626" stroke-width="2.5"/><ellipse cx="60" cy="74" rx="18" ry="22" ${p.fill}/><path d="M62 62 L86 66 L62 72Z" fill="#ffb02e" stroke="#1d1626" stroke-width="2"/>${angry(52, 66, 58, 4)}`,
    drone: (p, c) => `<path d="M24 40 H96" stroke="#1d1626" stroke-width="4"/><ellipse cx="24" cy="38" rx="16" ry="4" fill="#cfd6e0" opacity=".8"/><ellipse cx="96" cy="38" rx="16" ry="4" fill="#cfd6e0" opacity=".8"/><rect x="34" y="44" width="52" height="40" rx="12" ${p.fill}/>${glowEye(60, 64, 10, '#7ef2ff')}<path d="M44 84 L40 98 M76 84 L80 98" stroke="#1d1626" stroke-width="4"/>`,
    sprite: (p, c) => `<path d="M60 60 Q30 30 30 60 Q34 76 60 66Z M60 60 Q90 30 90 60 Q86 76 60 66Z" fill="#fff" opacity=".55" stroke="${shade(c, -0.3)}" stroke-width="2"/><circle cx="60" cy="64" r="20" ${p.fill}/>${eyes(53, 67, 62, 5)}<path d="M54 74 Q60 78 66 74" stroke="#1d1626" stroke-width="2" fill="none"/><circle cx="60" cy="40" r="4" fill="#fff8b0"/>`,
    pirate: (p, c) => `<path d="M30 108 Q30 70 60 68 Q90 70 90 108Z" ${p.fill}/><circle cx="60" cy="54" r="24" fill="#f2c99a" stroke="#1d1626" stroke-width="2.5"/><path d="M28 40 Q60 6 92 40 Q60 30 28 40Z" fill="#2a2230" stroke="#1d1626" stroke-width="2.5"/><circle cx="60" cy="28" r="5" fill="#fff"/>${eye(68, 54, 5)}<path d="M44 46 L58 60 M42 54 H58" stroke="#1d1626" stroke-width="3"/><ellipse cx="50" cy="54" rx="7" ry="6" fill="#1d1626"/><path d="M50 66 Q60 74 72 66" stroke="#1d1626" stroke-width="2.5" fill="none"/>`,
    golem: (p, c) => `<rect x="20" y="58" width="80" height="50" rx="10" ${p.fill}/><rect x="34" y="18" width="52" height="44" rx="8" ${p.fill}/><path d="M40 30 L52 34 M80 30 L68 34" stroke="#1d1626" stroke-width="3"/>${glowEye(48, 42, 5, '#7ef2ff')}${glowEye(72, 42, 5, '#7ef2ff')}<path d="M48 54 H72" stroke="#1d1626" stroke-width="3"/><path d="M30 76 l14 6 M80 70 l-8 12 M56 90 l10 -6" stroke="${shade(c, -0.5)}" stroke-width="2"/>`,
    duelist: (p, c) => `<path d="M36 108 L44 66 H76 L84 108Z" ${p.fill}/><circle cx="60" cy="50" r="20" fill="#f2c99a" stroke="#1d1626" stroke-width="2.5"/><path d="M36 38 Q60 18 84 38 L90 34 Q60 6 30 34Z" fill="${shade(c, -0.3)}" stroke="#1d1626" stroke-width="2.5"/><path d="M86 30 q10 -14 20 -10" stroke="#ffd34d" stroke-width="4" fill="none"/>${angry(52, 68, 50, 4)}<path d="M54 62 H66" stroke="#1d1626" stroke-width="2.5"/><path d="M90 60 L112 18" stroke="#e8eef6" stroke-width="4"/><path d="M86 66 L96 58" stroke="#c9a86a" stroke-width="6"/>`,
    engine: (p, c) => `<rect x="14" y="40" width="92" height="64" rx="10" ${p.fill}/><rect x="70" y="10" width="16" height="32" fill="#5a4a5e" stroke="#1d1626" stroke-width="2.5"/><circle cx="78" cy="6" r="6" fill="#ddd" opacity=".7"/><circle cx="92" cy="0" r="8" fill="#ddd" opacity=".5"/><circle cx="40" cy="72" r="16" fill="#3a2f3e" stroke="#1d1626" stroke-width="2.5"/>${glowEye(40, 72, 7, '#ff7b2e')}<circle cx="80" cy="72" r="16" fill="#3a2f3e" stroke="#1d1626" stroke-width="2.5"/>${glowEye(80, 72, 7, '#ff7b2e')}<path d="M24 96 H96" stroke="#1d1626" stroke-width="3" stroke-dasharray="6 4"/>`,
    admiral: (p, c) => `<path d="M26 110 Q26 66 60 64 Q94 66 94 110Z" ${p.fill}/><path d="M40 72 H52 M68 72 H80" stroke="#ffd34d" stroke-width="5"/><circle cx="60" cy="48" r="22" fill="#f2c99a" stroke="#1d1626" stroke-width="2.5"/><path d="M22 34 Q60 0 98 34 Q60 22 22 34Z" fill="#1f2a4a" stroke="#1d1626" stroke-width="2.5"/><path d="M52 18 L60 10 L68 18" stroke="#ffd34d" stroke-width="3" fill="none"/>${angry(52, 68, 48, 4)}<path d="M46 60 Q60 54 74 60" stroke="#e8e0d0" stroke-width="6" fill="none" stroke-linecap="round"/>`,
    wisp: (p, c) => `<path d="M60 110 Q40 90 50 76 Q30 70 40 50 Q44 24 60 14 Q76 24 80 50 Q90 70 70 76 Q80 90 60 110Z" ${p.fill} opacity=".9"/>${glowEye(52, 54, 5, '#fff')}${glowEye(68, 54, 5, '#fff')}`,
    eye: (p, c) => `<path d="M14 60 Q60 4 106 60 Q60 116 14 60Z" ${p.fill}/><circle cx="60" cy="60" r="26" fill="#fff" stroke="#1d1626" stroke-width="2.5"/><circle cx="62" cy="62" r="14" fill="${shade(c, -0.5)}"/><circle cx="62" cy="62" r="7" fill="#1d1626"/><circle cx="56" cy="54" r="4" fill="#fff"/><path d="M24 40 L16 28 M40 26 L36 12 M60 20 V6 M80 26 L84 12 M96 40 L104 28" stroke="${shade(c, -0.5)}" stroke-width="4" stroke-linecap="round"/>`,
    eater: (p, c) => `<path d="M10 70 Q10 20 60 20 Q110 20 110 70 Q110 104 60 104 Q10 104 10 70Z" ${p.fill}/><path d="M22 66 Q60 100 98 66 Q60 80 22 66Z" fill="#3a1222" stroke="#1d1626" stroke-width="2.5"/><path d="M30 70 l5 8 l5 -6 l5 9 l5 -8 l5 9 l5 -8 l5 9 l5 -8 l5 9 l5 -8 l5 6" fill="#fff" stroke="#1d1626" stroke-width="1"/>${angry(44, 76, 44, 8)}`,
    comet: (p, c) => `<path d="M20 20 Q50 40 56 56 M10 44 Q40 52 52 64 M36 8 Q56 32 62 50" stroke="${shade(c, 0.4)}" stroke-width="8" fill="none" stroke-linecap="round" opacity=".7"/><circle cx="74" cy="72" r="28" ${p.fill}/>${angry(66, 84, 68, 6)}${mouth(75, 84, 7)}`,
    unwritten: (p, c) => `<path d="M24 112 Q20 40 60 20 Q100 40 96 112 Q84 100 76 112 Q66 100 60 112 Q52 100 44 112 Q34 100 24 112Z" ${p.fill}/><path d="M36 50 H56 M64 50 H84 M34 64 H86 M38 78 H70" stroke="${shade(c, 0.5)}" stroke-width="2" opacity=".5"/>${glowEye(48, 46, 6, '#fff')}${glowEye(72, 46, 6, '#fff')}<path d="M50 66 Q60 60 70 66" stroke="#fff" stroke-width="3" fill="none"/>`,
    archivist: (p, c) => `<path d="M24 112 L34 54 Q60 40 86 54 L96 112Z" ${p.fill}/><circle cx="60" cy="40" r="20" fill="#d8cfe8" stroke="#1d1626" stroke-width="2.5"/><circle cx="52" cy="40" r="7" fill="none" stroke="#1d1626" stroke-width="2.5"/><circle cx="68" cy="40" r="7" fill="none" stroke="#1d1626" stroke-width="2.5"/>${glowEye(52, 40, 3, '#ffd34d')}${glowEye(68, 40, 3, '#ffd34d')}<path d="M34 24 Q60 0 86 24" stroke="${shade(c, -0.3)}" stroke-width="8" fill="none"/><rect x="74" y="70" width="26" height="32" rx="2" fill="#7a3b2a" stroke="#1d1626" stroke-width="2.5" transform="rotate(12 87 86)"/>`,
    page: (p, c) => `<path d="M30 20 H78 L92 34 V104 H30Z" fill="#f3ead2" stroke="#1d1626" stroke-width="2.5"/><path d="M78 20 V34 H92" fill="#d9ccaa" stroke="#1d1626" stroke-width="2"/><path d="M40 70 H82 M40 80 H76 M40 90 H80" stroke="${c}" stroke-width="3" opacity=".6"/>${angry(50, 70, 46, 6)}${mouth(60, 58, 6)}`,
    // Act 4: The Drowned Library
    angler: (p, c) => `<path d="M62 34 Q70 4 94 14" stroke="${shade(c, -0.5)}" stroke-width="4" fill="none"/><circle cx="97" cy="18" r="15" fill="#fff2a0" opacity=".3"/><circle cx="97" cy="18" r="7" fill="#fff6c0" stroke="#1d1626" stroke-width="2"/><path d="M14 62 L2 44 Q0 70 6 96 L18 80Z" ${p.fill}/><path d="M12 70 Q22 30 66 32 Q110 36 110 66 Q106 106 60 106 Q22 104 12 70Z" ${p.fill}/><path d="M58 76 Q90 66 110 64 Q108 100 72 98 Q58 92 58 76Z" fill="#240d1c" stroke="#1d1626" stroke-width="2.5"/><path d="M62 76 l5 11 l5 -13 l6 12 l5 -14 l6 12 l5 -14 l6 11 M68 97 l4 -9 l5 10 l6 -10 l6 8 l5 -10" fill="#fff" stroke="#1d1626" stroke-width="1"/>${angry(60, 84, 54, 7)}<path d="M36 70 Q28 84 40 90" stroke="${shade(c, -0.5)}" stroke-width="3" fill="none"/>`,
    jelly: (p, c) => `<path d="M34 64 Q26 86 36 108 M48 66 Q56 88 46 110 M62 66 Q54 90 64 110 M76 66 Q86 88 78 108 M88 62 Q98 82 90 102" stroke="${shade(c, 0.2)}" stroke-width="5" fill="none" stroke-linecap="round" opacity=".85"/><circle cx="60" cy="46" r="45" fill="${shade(c, 0.5)}" opacity=".16"/><path d="M18 62 Q18 14 60 14 Q102 14 102 62 Q92 72 82 62 Q72 72 60 62 Q48 72 38 62 Q28 72 18 62Z" ${p.fill}/><ellipse cx="44" cy="30" rx="12" ry="7" fill="#fff" opacity=".4"/>${eyes(48, 72, 48, 6)}<path d="M54 58 Q60 62 66 58" stroke="#1d1626" stroke-width="2.5" fill="none"/>`,
    eel: (p, c) => `<path d="M16 104 Q4 78 34 76 Q70 76 66 96 Q62 112 88 106 Q112 98 98 66 Q88 46 72 40" stroke="${shade(c, -0.6)}" stroke-width="25" fill="none" stroke-linecap="round"/><path d="M16 104 Q4 78 34 76 Q70 76 66 96 Q62 112 88 106 Q112 98 98 66 Q88 46 72 40" stroke="${c}" stroke-width="19" fill="none" stroke-linecap="round"/><path d="M18 98 Q12 84 34 82 Q58 82 70 94 M92 98 Q102 88 92 68" stroke="${shade(c, 0.5)}" stroke-width="4" fill="none" stroke-linecap="round" stroke-dasharray="2 9"/><path d="M28 40 Q30 16 62 16 Q92 18 88 42 Q84 58 58 58 Q32 58 28 40Z" ${p.fill}/>${angry(46, 66, 34, 6)}${mouth(52, 46, 11, true)}<path d="M14 24 l9 5 l-6 6 l9 5 M104 20 l-6 8 l8 3 l-6 8" stroke="#ffe066" stroke-width="3.5" fill="none" stroke-linejoin="round"/>`,
    worm: (p, c) => `<circle cx="98" cy="94" r="14" ${p.fill}/><circle cx="80" cy="84" r="17" ${p.fill}/><circle cx="62" cy="92" r="18" ${p.fill}/><circle cx="42" cy="58" r="30" ${p.fill}/><path d="M18 44 Q42 16 66 44" fill="none" stroke="${shade(c, -0.5)}" stroke-width="3"/><circle cx="32" cy="52" r="10" fill="#e8f6ff" stroke="#1d1626" stroke-width="3"/><circle cx="54" cy="52" r="10" fill="#e8f6ff" stroke="#1d1626" stroke-width="3"/><circle cx="34" cy="54" r="4" fill="#1d1626"/><circle cx="54" cy="54" r="4" fill="#1d1626"/><path d="M30 70 Q42 80 56 70 L52 78 L46 74 L40 79 L35 74Z" fill="#fff" stroke="#1d1626" stroke-width="2"/><path d="M8 84 L36 78 L40 102 L12 108Z" fill="#f3ead2" stroke="#1d1626" stroke-width="2.5"/><path d="M16 90 L34 86 M17 97 L30 94" stroke="#8a7a5a" stroke-width="2"/><path d="M36 80 q-6 4 1 8 q-6 4 2 8" fill="${c}" stroke="#1d1626" stroke-width="1.5"/>`,
    puffer: (p, c) => `<path d="M60 8 L66 26 L54 26Z M60 112 L66 94 L54 94Z M8 60 L26 54 L26 66Z M24 22 L40 32 L32 40Z M96 22 L80 32 L88 40Z M24 98 L40 88 L32 80Z M96 98 L80 88 L88 80Z M40 10 L48 28 L38 30Z M80 10 L72 28 L82 30Z" fill="#fff4d0" stroke="#1d1626" stroke-width="2" stroke-linejoin="round"/><path d="M96 60 L116 44 L114 76Z" ${p.fill}/><circle cx="60" cy="60" r="39" ${p.fill}/><path d="M28 72 Q60 112 92 72 Q60 84 28 72Z" fill="#fff" opacity=".7"/>${angry(44, 72, 50, 8)}<ellipse cx="58" cy="70" rx="7" ry="5" fill="#3a1222" stroke="#1d1626" stroke-width="2.5"/><circle cx="34" cy="64" r="5" fill="#ff8a8a" opacity=".5"/><circle cx="84" cy="64" r="5" fill="#ff8a8a" opacity=".5"/>`,
    shark: (p, c) => `<path d="M62 34 L74 6 L86 36Z" ${p.fill}/><path d="M102 66 L118 42 L114 74 L118 100 L100 82Z" ${p.fill}/><path d="M4 66 Q30 26 78 32 Q108 42 108 74 Q92 100 52 98 Q20 92 4 66Z" ${p.fill}/><path d="M6 68 Q30 76 60 74 Q90 76 104 84 Q86 100 52 98 Q20 92 6 68Z" fill="#eef3f8" opacity=".85"/><path d="M12 70 Q36 78 56 72 Q46 92 28 88 Q16 80 12 70Z" fill="#5a1020" stroke="#1d1626" stroke-width="2.5"/><path d="M15 71 l4 8 l5 -7 l5 9 l5 -8 l5 9 l5 -9 l4 7" fill="#fff" stroke="#1d1626" stroke-width="1"/>${angry(34, 54, 52, 6)}<path d="M76 54 v14 M83 53 v16 M90 54 v14" stroke="${shade(c, -0.5)}" stroke-width="3" stroke-linecap="round"/><path d="M58 96 L104 114" stroke="#e0322f" stroke-width="8" stroke-linecap="round"/><path d="M58 96 l-10 -4 l6 9Z" fill="#f2d7a8" stroke="#1d1626" stroke-width="1.5"/>`,
    siren: (p, c) => `<path d="M44 78 Q36 104 64 106 Q96 106 100 88 L116 96 L110 76 L116 64 L98 76 Q88 92 76 78Z" fill="#2fa7a0" stroke="#1d1626" stroke-width="2.5"/><path d="M50 92 q6 5 12 0 M64 96 q6 5 12 0 M56 84 q6 5 12 0" stroke="#bff3ef" stroke-width="2" fill="none"/><path d="M28 78 Q20 18 60 14 Q100 18 92 78 Q84 64 82 48 H38 Q36 64 28 78Z" ${p.fill}/><path d="M42 82 Q42 62 60 62 Q78 62 78 82 Q60 90 42 82Z" fill="#5a3f8a" stroke="#1d1626" stroke-width="2.5"/><path d="M48 66 Q60 74 72 66" stroke="#ffd34d" stroke-width="3" fill="none"/><circle cx="60" cy="44" r="19" fill="#f6d5b4" stroke="#1d1626" stroke-width="2.5"/><path d="M40 42 Q46 22 62 28 Q78 24 80 42 Q70 34 60 36 Q50 34 40 42Z" ${p.fill}/>${eyes(52, 68, 44, 4.5)}<ellipse cx="60" cy="55" rx="4" ry="5" fill="#8a1f3a"/><path d="M46 20 l4 -10 l6 8 l5 -10 l5 10 l6 -8 l3 10" fill="#ffd34d" stroke="#1d1626" stroke-width="2"/><path d="M14 40 v-16 l10 -3 v15 M104 30 v-16 l9 -3 v14" stroke="#ffe8f4" stroke-width="3" fill="none"/><circle cx="11" cy="41" r="4" fill="#ffe8f4"/><circle cx="101" cy="31" r="4" fill="#ffe8f4"/>`,
    diver: (p, c) => `<path d="M30 110 Q24 72 60 70 Q96 72 90 110Z" fill="#8a7350" stroke="#1d1626" stroke-width="2.5"/><path d="M36 84 H84 M60 72 V110" stroke="#5a4a30" stroke-width="3"/><rect x="28" y="64" width="64" height="12" rx="5" ${p.fill}/><circle cx="60" cy="42" r="31" ${p.fill}/><circle cx="60" cy="43" r="18" fill="#0e2f3a" stroke="${shade(c, -0.5)}" stroke-width="5"/>${glowEye(54, 43, 3.5, '#7ef2ff')}${glowEye(67, 43, 3.5, '#7ef2ff')}<path d="M48 32 Q56 26 66 28" stroke="#fff" stroke-width="3" opacity=".6" fill="none"/><circle cx="30" cy="42" r="6" fill="${shade(c, -0.3)}" stroke="#1d1626" stroke-width="2"/><circle cx="90" cy="42" r="6" fill="${shade(c, -0.3)}" stroke="#1d1626" stroke-width="2"/><path d="M72 14 Q92 -4 112 12" stroke="#3a4a52" stroke-width="5" fill="none"/><path d="M14 64 V102 M4 92 Q14 112 26 92 M8 70 H20" stroke="#9aa6b6" stroke-width="5" fill="none" stroke-linecap="round"/>`,
    kraken: (p, c) => `<path d="M34 78 Q8 80 10 56 Q12 44 22 50 M40 88 Q20 112 6 98 M52 92 Q46 116 30 112 M68 92 Q74 116 90 112 M80 88 Q100 112 114 98 M86 78 Q112 80 110 56 Q108 44 98 50" stroke="${shade(c, -0.6)}" stroke-width="15" fill="none" stroke-linecap="round"/><path d="M34 78 Q8 80 10 56 Q12 44 22 50 M40 88 Q20 112 6 98 M52 92 Q46 116 30 112 M68 92 Q74 116 90 112 M80 88 Q100 112 114 98 M86 78 Q112 80 110 56 Q108 44 98 50" stroke="${c}" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M28 72 Q18 8 60 6 Q102 8 92 72 Q84 98 60 98 Q36 98 28 72Z" ${p.fill}/><circle cx="46" cy="22" r="5" fill="${shade(c, 0.4)}" opacity=".7"/><circle cx="74" cy="18" r="4" fill="${shade(c, 0.4)}" opacity=".7"/><circle cx="62" cy="30" r="3" fill="${shade(c, 0.4)}" opacity=".7"/>${angry(46, 74, 58, 10)}<path d="M52 78 L60 92 L68 78 Q60 72 52 78Z" fill="#ffb02e" stroke="#1d1626" stroke-width="2.5"/><rect x="0" y="32" width="22" height="16" rx="2" fill="#b8403a" stroke="#1d1626" stroke-width="2" transform="rotate(-14 11 40)"/><rect x="98" y="32" width="22" height="16" rx="2" fill="#3a7ab8" stroke="#1d1626" stroke-width="2" transform="rotate(14 109 40)"/>`,
    tentacle: (p, c) => `<path d="M46 112 Q30 76 58 60 Q88 44 70 24 Q58 12 46 26" stroke="${shade(c, -0.6)}" stroke-width="29" fill="none" stroke-linecap="round"/><path d="M46 112 Q30 76 58 60 Q88 44 70 24 Q58 12 46 26" stroke="${c}" stroke-width="23" fill="none" stroke-linecap="round"/><g fill="#ffd9ec" stroke="${shade(c, -0.4)}" stroke-width="1.5"><circle cx="39" cy="100" r="5"/><circle cx="38" cy="84" r="5"/><circle cx="47" cy="70" r="4.5"/><circle cx="60" cy="60" r="4.5"/><circle cx="71" cy="50" r="4"/><circle cx="72" cy="36" r="4"/></g>`,
    librarian: (p, c) => `<path d="M24 112 Q18 62 60 60 Q102 62 96 112 Q88 104 80 112 Q70 102 60 112 Q50 102 40 112 Q32 104 24 112Z" ${p.fill}/><path d="M46 64 L60 84 L74 64" fill="#e8f2ee" stroke="#1d1626" stroke-width="2"/><circle cx="60" cy="40" r="22" fill="#bfe0d4" stroke="#1d1626" stroke-width="2.5"/><path d="M36 38 Q34 14 60 12 Q86 14 84 38 Q74 24 60 26 Q46 24 36 38Z" fill="#33565a" stroke="#1d1626" stroke-width="2.5"/><circle cx="60" cy="10" r="10" fill="#33565a" stroke="#1d1626" stroke-width="2.5"/><path d="M44 10 L78 6" stroke="#ffd34d" stroke-width="4" stroke-linecap="round"/><path d="M40 40 H50 M70 40 H80 M56 40 H64" stroke="#1d1626" stroke-width="2"/><path d="M42 36 H56 V42 Q49 50 42 42Z M64 36 H78 V42 Q71 50 64 42Z" fill="#fff" stroke="#1d1626" stroke-width="2.5"/>${glowEye(50, 41, 2.6, '#1fb8c8')}${glowEye(70, 41, 2.6, '#1fb8c8')}<path d="M54 54 H66" stroke="#1d1626" stroke-width="2.5"/><path d="M88 78 Q100 62 92 44" stroke="#bfe0d4" stroke-width="9" stroke-linecap="round" fill="none"/><path d="M92 44 V30" stroke="#bfe0d4" stroke-width="5" stroke-linecap="round"/><rect x="8" y="76" width="28" height="22" rx="2" fill="#7a2f3a" stroke="#1d1626" stroke-width="2.5" transform="rotate(-10 22 87)"/><circle cx="14" cy="40" r="4" fill="none" stroke="#bff8ff" stroke-width="2"/><circle cx="22" cy="24" r="6" fill="none" stroke="#bff8ff" stroke-width="2"/>`,
    // Act 5: The Burning Press
    stamper: (p, c) => `<path d="M40 104 V84 M80 104 V84" stroke="#1d1626" stroke-width="9" stroke-linecap="round"/><rect x="48" y="6" width="24" height="26" rx="10" fill="#8a5a34" stroke="#1d1626" stroke-width="2.5"/><path d="M38 34 H82 L88 58 H32Z" fill="#a8703f" stroke="#1d1626" stroke-width="2.5"/><rect x="22" y="56" width="76" height="32" rx="6" ${p.fill}/><path d="M30 80 H90" stroke="#ffd9c8" stroke-width="3" stroke-dasharray="7 4"/>${angry(48, 72, 66, 6)}<path d="M96 62 L114 46 M24 62 L6 74" stroke="#1d1626" stroke-width="6" stroke-linecap="round"/><rect x="102" y="28" width="16" height="20" rx="2" fill="#f3ead2" stroke="#1d1626" stroke-width="2"/><path d="M105 34 l9 9 M114 34 l-9 9" stroke="#e0322f" stroke-width="3"/>`,
    letter: (p, c) => `<path d="M42 100 l-5 12 M78 100 l5 12" stroke="#1d1626" stroke-width="6" stroke-linecap="round"/><path d="M22 34 L36 20 H102 L88 34Z" fill="${shade(c, 0.35)}" stroke="#1d1626" stroke-width="2.5"/><path d="M88 34 L102 20 V86 L88 102Z" fill="${shade(c, -0.4)}" stroke="#1d1626" stroke-width="2.5"/><rect x="22" y="34" width="66" height="68" rx="3" ${p.fill}/><path d="M34 96 L52 42 H58 L76 96 H66 L62 82 H48 L44 96Z M51 73 H59 L55 58Z" fill="#1d1626" fill-rule="evenodd" opacity=".5"/>${angry(44, 68, 56, 7)}${mouth(56, 74, 9, true)}`,
    salamander: (p, c) => `<path d="M88 88 Q118 90 112 60 Q108 46 98 54" stroke="${shade(c, -0.6)}" stroke-width="15" fill="none" stroke-linecap="round"/><path d="M88 88 Q118 90 112 60 Q108 46 98 54" stroke="${c}" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M54 98 l-6 13 M82 98 l6 13 M36 92 l-12 14" stroke="${shade(c, -0.5)}" stroke-width="8" stroke-linecap="round"/><path d="M26 70 Q54 52 92 74 Q104 96 80 102 Q44 106 26 70Z" ${p.fill}/><path d="M60 58 q-4 -18 6 -26 q0 12 8 14 q6 -10 2 -18 q18 12 10 36Z" fill="#ffd34d" stroke="#e0521f" stroke-width="2.5"/><path d="M6 58 Q8 32 38 32 Q62 36 58 62 Q50 82 28 80 Q8 76 6 58Z" ${p.fill}/><circle cx="72" cy="84" r="5" fill="#ffd34d" opacity=".8"/><circle cx="86" cy="86" r="4" fill="#ffd34d" opacity=".8"/>${angry(24, 44, 50, 6)}<path d="M14 66 Q30 74 48 64" stroke="#1d1626" stroke-width="2.5" fill="none"/><path d="M14 67 q-10 2 -12 10" stroke="#ff4d3a" stroke-width="3" fill="none"/>`,
    roller: (p, c) => `<path d="M84 10 L98 22 L86 50" stroke="#8a5a34" stroke-width="10" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 70 V48 H100 V70" stroke="#9aa6b6" stroke-width="7" fill="none" stroke-linejoin="round"/><rect x="14" y="54" width="92" height="48" rx="22" ${p.fill}/><ellipse cx="102" cy="78" rx="9" ry="22" fill="${shade(c, -0.45)}" stroke="#1d1626" stroke-width="2.5"/><path d="M26 102 Q28 114 38 108 Q46 118 56 108 Q68 116 76 106 Q86 112 88 102Z" fill="#171425"/><path d="M28 60 Q50 54 76 58" stroke="#fff" stroke-width="4" opacity=".3" fill="none" stroke-linecap="round"/>${angry(44, 72, 74, 8)}${mouth(58, 88, 9, true)}`,
    typesetter: (p, c) => `<path d="M26 112 Q22 62 60 58 Q98 62 94 112Z" ${p.fill}/><path d="M40 72 H80 V112 H40Z" fill="#33405a" stroke="#1d1626" stroke-width="2.5"/><path d="M46 80 H74 M46 88 H70 M46 96 H74" stroke="#8fa3c8" stroke-width="2.5" stroke-dasharray="5 3"/><circle cx="60" cy="40" r="22" fill="#e8b98a" stroke="#1d1626" stroke-width="2.5"/><path d="M34 34 Q60 18 86 34 L96 38 Q60 28 24 38Z" fill="#3f8f5a" stroke="#1d1626" stroke-width="2.5"/><path d="M40 32 Q42 14 60 14 Q78 14 80 32" fill="none" stroke="#1d1626" stroke-width="3"/>${angry(51, 69, 42, 5)}<path d="M44 54 Q60 44 76 54 Q68 62 60 56 Q52 62 44 54Z" fill="#5a3a22" stroke="#1d1626" stroke-width="2"/><path d="M92 74 L106 46" stroke="#6b4a2a" stroke-width="6" stroke-linecap="round"/><rect x="92" y="26" width="28" height="18" rx="3" fill="#9aa6b6" stroke="#1d1626" stroke-width="2.5" transform="rotate(26 106 35)"/><rect x="4" y="76" width="24" height="24" rx="3" fill="#b8c0d0" stroke="#1d1626" stroke-width="2.5"/><path d="M10 95 L16 81 L22 95 M12 90 H20" stroke="#1d1626" stroke-width="2.5" fill="none"/>`,
    phoenix: (p, c) => `<path d="M60 78 Q52 106 34 116 Q50 112 56 104 Q56 114 62 118 Q66 112 64 104 Q74 112 88 114 Q68 104 66 78Z" fill="#ffd34d" stroke="#e0521f" stroke-width="2.5"/><path d="M54 62 Q34 18 2 24 Q12 34 10 42 Q2 42 0 50 Q14 54 16 60 Q10 64 12 70 Q34 80 54 72Z M66 62 Q86 18 118 24 Q108 34 110 42 Q118 42 120 50 Q106 54 104 60 Q110 64 108 70 Q86 80 66 72Z" ${p.fill}/><path d="M50 60 Q34 36 18 34 M70 60 Q86 36 102 34" stroke="#ffd34d" stroke-width="3.5" fill="none" stroke-linecap="round"/><ellipse cx="60" cy="66" rx="17" ry="22" ${p.fill}/><circle cx="60" cy="38" r="15" ${p.fill}/><path d="M52 26 Q46 12 54 4 Q56 14 60 18 Q60 6 68 2 Q66 14 70 24Z" fill="#ffd34d" stroke="#e0521f" stroke-width="2"/>${angry(54, 66, 36, 4)}<path d="M55 44 H65 L60 54Z" fill="#3a2a1a" stroke="#1d1626" stroke-width="1.5"/>`,
    censor: (p, c) => `<path d="M22 112 Q20 54 60 50 Q100 54 98 112Z" ${p.fill}/><path d="M52 58 L60 70 L68 58 M60 70 V108" stroke="#8a8296" stroke-width="3" fill="none"/><circle cx="60" cy="38" r="21" fill="#d8d2e0" stroke="#1d1626" stroke-width="2.5"/><path d="M28 24 H92 L86 18 H80 V4 H40 V18 H34Z" fill="#1d1626" stroke="${shade(c, 0.3)}" stroke-width="2"/><rect x="32" y="32" width="56" height="12" fill="#0a080e"/><path d="M50 54 H70" stroke="#1d1626" stroke-width="3"/><rect x="2" y="66" width="36" height="9" fill="#0a080e" stroke="#e0322f" stroke-width="1.5" transform="rotate(-8 20 70)"/><rect x="82" y="58" width="36" height="9" fill="#0a080e" stroke="#e0322f" stroke-width="1.5" transform="rotate(10 100 62)"/><rect x="80" y="92" width="38" height="9" fill="#0a080e" stroke="#e0322f" stroke-width="1.5" transform="rotate(-6 99 96)"/>`,
    press: (p, c) => `<rect x="12" y="4" width="96" height="16" rx="4" ${p.fill}/><path d="M18 20 H32 V104 H18Z M88 20 H102 V104 H88Z" ${p.fill}/><path d="M54 18 H66 V46 H54Z" fill="#9aa6b6" stroke="#1d1626" stroke-width="2.5"/><path d="M54 26 L66 22 M54 34 L66 30 M54 42 L66 38" stroke="#1d1626" stroke-width="2"/><path d="M66 12 H116" stroke="#6b4a2a" stroke-width="7" stroke-linecap="round"/><circle cx="116" cy="12" r="5" fill="#ffd34d" stroke="#1d1626" stroke-width="2"/><rect x="32" y="44" width="56" height="28" rx="3" fill="#4a3f52" stroke="#1d1626" stroke-width="2.5"/>${glowEye(48, 57, 6, '#ffb02e')}${glowEye(72, 57, 6, '#ffb02e')}<path d="M40 48 L54 54 M80 48 L66 54" stroke="#1d1626" stroke-width="3.5"/><path d="M34 72 l6 9 l6 -9 l7 9 l7 -9 l7 9 l7 -9 l6 9 l6 -9" fill="#cfd6e0" stroke="#1d1626" stroke-width="1.5"/><path d="M26 94 H94 L104 110 H16Z" fill="#f3ead2" stroke="#1d1626" stroke-width="2.5"/><path d="M36 99 H84 M33 104 H76" stroke="#8a7a5a" stroke-width="2"/><path d="M4 112 q-2 -16 6 -22 q0 8 6 10 q2 8 -2 12Z M116 112 q2 -16 -6 -22 q0 8 -6 10 q-2 8 2 12Z" fill="#ff8a3d" stroke="#e0521f" stroke-width="2"/>`,
    author: (p, c) => `<path d="M20 112 Q16 60 60 56 Q104 60 100 112Z" fill="#4a2f5a" stroke="#1d1626" stroke-width="2.5"/><path d="M42 60 L60 92 L78 60 Q60 54 42 60Z" fill="#f3ead2" stroke="#1d1626" stroke-width="2"/><path d="M34 62 Q60 80 86 62 L90 72 Q60 92 30 72Z" ${p.fill}/><circle cx="60" cy="38" r="23" fill="#f0cfa4" stroke="#1d1626" stroke-width="2.5"/><path d="M34 36 Q28 10 50 12 Q56 0 70 8 Q92 8 88 36 Q80 24 72 26 Q60 18 48 26 Q40 24 34 36Z" fill="#e8e4ee" stroke="#1d1626" stroke-width="2.5"/><circle cx="50" cy="40" r="8" fill="#fff" stroke="#8a6a2a" stroke-width="3"/><circle cx="70" cy="40" r="8" fill="#fff" stroke="#8a6a2a" stroke-width="3"/><path d="M58 40 H62" stroke="#8a6a2a" stroke-width="3"/><circle cx="51" cy="41" r="3.5" fill="#1d1626"/><circle cx="70" cy="41" r="3.5" fill="#1d1626"/><path d="M42 30 L55 33 M78 30 L65 33" stroke="#8a8296" stroke-width="4" stroke-linecap="round"/><path d="M52 54 Q60 50 68 54" stroke="#1d1626" stroke-width="2.5" fill="none"/><path d="M92 108 L106 34" stroke="#1d1626" stroke-width="8" stroke-linecap="round"/><path d="M104 46 Q94 20 114 2 Q122 24 108 46Z" ${p.fill}/><path d="M106 42 L113 12" stroke="#fff" stroke-width="2"/><path d="M92 108 l-5 8 l9 -5Z" fill="#171425"/><path d="M4 92 L26 84 L32 104 L10 112Z M2 68 L20 70 L18 86 L0 84Z" fill="#f3ead2" stroke="#1d1626" stroke-width="2"/><path d="M10 94 L24 89 M12 101 L26 96 M5 74 L16 75 M4 79 L14 80" stroke="#8a7a5a" stroke-width="2"/>`,
  };

  function creature(shape, color, size = 120) {
    const p = paint(color || '#8f86d8');
    const draw = CREATURES[shape] || CREATURES.blob;
    return `<svg class="art" viewBox="0 0 120 120" width="${size}" height="${size}" aria-hidden="true"><defs>${p.defs}</defs><ellipse cx="60" cy="112" rx="40" ry="6" fill="#000" opacity=".22"/>${draw(p, color || '#8f86d8')}</svg>`;
  }

  const HERO_ART = {
    inkblade: (h, p) => `<path d="M26 112 Q22 62 60 58 Q98 62 94 112Z" ${p.fill}/><path d="M38 64 Q60 90 82 64" stroke="#ffd34d" stroke-width="4" fill="none"/><circle cx="60" cy="42" r="22" fill="#f2c99a" stroke="#1d1626" stroke-width="2.5"/><path d="M36 40 Q38 14 60 14 Q84 14 84 40 Q72 26 60 30 Q48 26 36 40Z" fill="#2a1a1a" stroke="#1d1626" stroke-width="2"/>${eyes(52, 68, 44, 4)}<path d="M54 54 Q60 58 66 54" stroke="#1d1626" stroke-width="2" fill="none"/><path d="M92 102 L112 22" stroke="#1d1626" stroke-width="7" stroke-linecap="round"/><path d="M92 102 L112 22" stroke="#e8eef6" stroke-width="4" stroke-linecap="round"/><path d="M106 26 Q120 8 114 2 Q104 12 106 26Z" fill="#fff" stroke="#1d1626" stroke-width="1.5"/><path d="M86 92 L100 98" stroke="#c9a86a" stroke-width="6" stroke-linecap="round"/>`,
    tidecaller: (h, p) => `<path d="M22 112 Q20 50 60 40 Q100 50 98 112Z" ${p.fill}/><path d="M30 60 Q60 4 90 60 Q76 40 60 40 Q44 40 30 60Z" fill="${shade(h.color, -0.35)}" stroke="#1d1626" stroke-width="2.5"/><circle cx="60" cy="56" r="18" fill="#d9e6dc" stroke="#1d1626" stroke-width="2.5"/>${eyes(53, 67, 56, 4)}<path d="M55 66 Q60 69 65 66" stroke="#1d1626" stroke-width="2" fill="none"/><path d="M14 96 Q24 84 34 96 Q44 108 54 96" stroke="#7ef2ff" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="98" cy="70" r="10" fill="#7ef2ff" opacity=".35"/><circle cx="98" cy="70" r="6" fill="#bff8ff" stroke="#1d1626" stroke-width="1.5"/><path d="M98 80 V112" stroke="#6b5a3e" stroke-width="4"/>`,
    clocksmith: (h, p) => `<circle cx="28" cy="58" r="20" fill="#9a7b4a" stroke="#1d1626" stroke-width="2.5"/><circle cx="28" cy="58" r="8" fill="#5a4a2e"/><path d="M28 34 V38 M28 78 V82 M4 58 H8 M48 58 H52" stroke="#1d1626" stroke-width="4"/><path d="M26 112 Q24 64 60 60 Q96 64 94 112Z" ${p.fill}/><rect x="50" y="76" width="20" height="16" rx="3" fill="#5a4a2e" stroke="#1d1626" stroke-width="2"/><circle cx="60" cy="42" r="21" fill="#f2c99a" stroke="#1d1626" stroke-width="2.5"/><path d="M38 34 Q60 10 82 34" fill="#7a4a1e" stroke="#1d1626" stroke-width="2.5"/><rect x="40" y="30" width="40" height="6" fill="#4a3b2a"/><circle cx="51" cy="34" r="7" fill="#bff8ff" stroke="#1d1626" stroke-width="2.5"/><circle cx="69" cy="34" r="7" fill="#bff8ff" stroke="#1d1626" stroke-width="2.5"/>${eyes(52, 68, 46, 3.5)}<path d="M54 54 Q60 58 66 54" stroke="#1d1626" stroke-width="2" fill="none"/><path d="M90 74 L108 56" stroke="#9aa6b6" stroke-width="6" stroke-linecap="round"/><circle cx="110" cy="54" r="5" fill="none" stroke="#9aa6b6" stroke-width="4"/>`,
  };
  function hero(id, size = 120) {
    const h = HEROES[id];
    const p = paint(h.color);
    return `<svg class="art" viewBox="0 0 120 120" width="${size}" height="${size}" aria-hidden="true"><defs>${p.defs}</defs><ellipse cx="60" cy="113" rx="38" ry="6" fill="#000" opacity=".25"/>${HERO_ART[id](h, p)}</svg>`;
  }

  root.InkArt = { ICON, icon, esc, card, cardText, cardTip, keywordsOf, relic, relicTip, statusChips, statusTip, creature, hero, shade, TYPE, RAR };
})(typeof window !== 'undefined' ? window : globalThis);
