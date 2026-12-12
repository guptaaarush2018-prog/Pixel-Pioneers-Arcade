// Links point at index.html directly so the site also works when opened from disk.
// Games hosted elsewhere (catalog `url`) open in a new tab.
const gameUrl = g => g.url || `games/${g.id}/index.html`;
const thumbUrl = g => g.thumb || `games/${g.id}/thumb.svg`;
const linkAttrs = g => (g.url ? ' target="_blank" rel="noopener"' : '');
let playing = {};
const BADGES = { ghost: 'Online ghosts', live: 'Online multiplayer', party: 'Online rooms', duel: 'Online duels' };
const badgeOn = g => (g.online === 'ghost' ? Online.enabled : g.url || !!window.ARCADE_CONFIG?.relayUrl);

const grid = document.getElementById('games');
const filters = document.getElementById('filters');
let active = 'All';

document.getElementById('all-title').textContent = `All games (${CATALOG.length})`;

function renderFeatured() {
  // A different game is featured each day.
  const g = CATALOG[Math.floor(Date.now() / 86400000) % CATALOG.length];
  document.getElementById('featured').innerHTML = `
    <a href="${gameUrl(g)}"${linkAttrs(g)} tabindex="-1"><img src="${thumbUrl(g)}" alt="${g.title}"></a>
    <div class="featured-body">
      <span class="eyebrow">Featured today · ${g.genre}</span>
      <h1>${g.title}</h1>
      <p>${g.desc}</p>
      <a class="btn" href="${gameUrl(g)}"${linkAttrs(g)}>Play now${g.url ? ' ↗' : ''}</a>
    </div>`;
}

function renderCards() {
  grid.innerHTML = '';
  const ordered = [...CATALOG.filter(g => g.isNew), ...CATALOG.filter(g => !g.isNew)];
  for (const g of ordered) {
    if (active !== 'All' && g.genre !== active) continue;
    const best = Arcade.getBest(g.id);
    const tags = [g.isNew && 'New', g.online && badgeOn(g) && BADGES[g.online]].filter(Boolean);
    const badge = tags.length ? `<span class="badge">${tags.join(' · ')}</span>` : '';
    const live = playing[g.id] ? `<span class="live">${playing[g.id]} playing</span>` : '';
    const card = document.createElement('a');
    card.className = g.url ? 'card external' : 'card';
    card.href = gameUrl(g);
    if (g.url) Object.assign(card, { target: '_blank', rel: 'noopener' });
    card.innerHTML = `
      <div class="thumb">${badge}${live}<img src="${thumbUrl(g)}" alt="" loading="lazy"></div>
      <div class="card-body">
        <h3>${g.title}</h3>
        <div class="meta">
          <span>${g.genre}</span>
          <span>${g.url ? (g.by || 'External') : best ? `Best <b>${best.toLocaleString()}</b>` : 'New'}</span>
        </div>
      </div>`;
    grid.appendChild(card);
  }
}

function renderFilters() {
  const genres = ['All', ...new Set(CATALOG.map(g => g.genre))];
  filters.innerHTML = '';
  for (const genre of genres) {
    const chip = document.createElement('button');
    chip.className = 'chip';
    chip.type = 'button';
    chip.textContent = genre;
    chip.setAttribute('aria-pressed', String(genre === active));
    chip.addEventListener('click', () => {
      active = genre;
      renderFilters();
      renderCards();
    });
    filters.appendChild(chip);
  }
}

// Flagship games: the big, full-length titles get their own shelf above everything else.
function renderFlagships() {
  const list = CATALOG.filter(g => g.flagship);
  const el = document.getElementById('flagships');
  if (!el || !list.length) return;
  el.hidden = false;
  el.innerHTML = `<div class="section-head"><h2>Flagship games</h2><span class="flag-note">Full-length, with campaigns, unlocks and saves</span></div>
    <div class="flag-row">${list.map(g => {
      const best = Arcade.getBest(g.id);
      return `<a class="flag-card" href="${gameUrl(g)}">
        <img src="${thumbUrl(g)}" alt="">
        <div class="flag-body"><span class="eyebrow">${g.tagline || g.genre}</span><h3>${g.title}</h3>
        <p>${g.desc}</p><span class="flag-cta">${best ? `Best ${best.toLocaleString()} · Continue` : 'Play now'}</span></div></a>`;
    }).join('')}</div>`;
}

renderFeatured();
renderFlagships();
renderFilters();
renderCards();

// "N playing" on each card, from the same presence data as the header's counter.
if (Online.enabled) {
  const refreshPlaying = () => Online.whoIsOnline()
    .then(({ byGame }) => {
      playing = byGame;
      renderCards();
    })
    .catch(() => {});
  refreshPlaying();
  setInterval(() => { if (!document.hidden) refreshPlaying(); }, 30000);
}
// Refresh best scores when coming back from a game via the browser's back button.
window.addEventListener('pageshow', renderCards);

renderDaily(document.getElementById('daily'));

// Friends who beat one of your scores this week, each with a link to go and take it back.
if (Online.enabled) {
  Online.passedBy().then(items => {
    if (!items.length) return;
    const el = document.getElementById('passed');
    const esc = Online.escape;
    el.innerHTML = `<h2>Friends who passed you</h2>
      <ul class="waiting-list">${items.slice(0, 3).map(i => `<li>
        <span class="who"><b>${esc(Friends.display(i.id, i.name))} beat you at ${esc(i.title)}</b>
          <span>${Number(i.score).toLocaleString()} to your ${Number(i.mine).toLocaleString()}</span></span>
        <a class="btn" href="games/${esc(i.game)}/index.html">Win it back</a></li>`).join('')}</ul>`;
    el.hidden = false;
  }).catch(() => {});
}
