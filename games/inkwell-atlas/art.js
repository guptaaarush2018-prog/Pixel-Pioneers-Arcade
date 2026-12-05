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
    crown: '👑', blot: '⚫', pot: '🏺', gem: '💎', acorn: '🌰', anchor: '⚓', orb: '🔮', thimble: '🧵', cup: '🏆',
    sun: '☀️', scissors: '✂️', fan: '🪭', pie: '🥧', kite: '🪁', map: '🗺️', compass: '🧭', stone: '🪨', pearl: '🦪',
    mirror: '🪞', hourglass: '⏳', bell: '🔔', eye: '👁️', coin: '🪙', heartgear: '💗', golem: '🗿', shrine: '⛩️',
    page: '📜', pirate: '🏴‍☠️', mighttemp: '💪', poise: '🧘', dazed: '💫', exposed: '🎯', brittle: '🧊', ward: '✳️',
    cogs: '⚙️', enrage: '😤', mend: '💚', metal: '🔩', demon: '😈', venom: '🐍', noxious: '☠️', storm: '⛈️', minion: '🔗',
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
