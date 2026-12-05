/* Pocket Racer share codes: tracks, ghost laps and rival cards packed into short text a player
   can copy and paste to a friend. No server needed. Every code is bytes in URL-safe base64 with
   a prefix saying what it is and a checksum byte, so a code that got cut off is refused instead
   of loading garbage.
     PRT1.<…>  a track from the builder (name, theme, corners, road pieces, scenery)
     PRG1.<…>  a ghost: someone's best lap (or race) on a track, with the track inside if it's custom
     PRR1.<…>  a rival card: a player's name, friend id and best lap on every built-in track
   Pure functions: the game (window.RacerShare) and the node tests both load this file. */
(function (root) {
  const PREFIX = { track: 'PRT1.', ghost: 'PRG1.', card: 'PRR1.' };

  // Road pieces sit on the road at a fraction `u` of the way round the lap and a sideways offset
  // `o` (-1..1 of half the road). Scenery sits anywhere at x, y.
  const ROAD_ITEMS = ['boost', 'ramp', 'cp'];
  const PROPS = ['tree', 'pine', 'bush', 'flowers', 'rock', 'mesa', 'shrub', 'cactus', 'snowpine', 'snowman', 'building', 'lamp', 'cone', 'tyrestack', 'flag'];
  const KINDS = [...ROAD_ITEMS, ...PROPS];
  const isRoad = k => ROAD_ITEMS.includes(k);

  // ---------- Bytes ----------

  function writer() {
    const out = [];
    const w = {
      u8: v => { out.push(v & 255); return w; },
      i8: v => w.u8(Math.max(-128, Math.min(127, Math.round(v))) & 255),
      u16: v => w.u8(v).u8(v >> 8),
      i16: v => w.u16(Math.max(-32768, Math.min(32767, Math.round(v))) & 65535),
      u24: v => w.u16(v & 65535).u8(v >>> 16),
      u32: v => w.u16(v & 65535).u16(v >>> 16),
      str: (s, max = 48) => {
        let b = new TextEncoder().encode(String(s || ''));
        if (b.length > max) b = b.slice(0, max);
        w.u8(b.length);
        b.forEach(x => out.push(x));
        return w;
      },
      bytes: b => { w.u16(b.length); b.forEach(x => out.push(x)); return w; },
      done: () => Uint8Array.from(out),
    };
    return w;
  }

  function reader(bytes) {
    let i = 0;
    const need = n => { if (i + n > bytes.length) throw new Error('short'); };
    const r = {
      u8: () => { need(1); return bytes[i++]; },
      i8: () => { const v = r.u8(); return v > 127 ? v - 256 : v; },
      u16: () => r.u8() | (r.u8() << 8),
      i16: () => { const v = r.u16(); return v > 32767 ? v - 65536 : v; },
      u24: () => r.u16() | (r.u8() << 16),
      u32: () => (r.u16() + r.u16() * 65536),
      str: () => { const n = r.u8(); need(n); const s = new TextDecoder().decode(bytes.slice(i, i + n)); i += n; return s; },
      bytes: () => { const n = r.u16(); need(n); const b = bytes.slice(i, i + n); i += n; return b; },
      left: () => bytes.length - i,
    };
    return r;
  }

  const sum = b => b.reduce((a, x) => (a + x) & 255, 0);

  function toB64(bytes) {
    let s = '';
    bytes.forEach(b => { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64(text) {
    const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, c => c.charCodeAt(0));
  }

  // Adds the checksum and prefix; unwrap() checks both and hands back the payload.
  function wrap(kind, bytes) {
    const all = new Uint8Array(bytes.length + 1);
    all.set(bytes);
    all[bytes.length] = sum(bytes);
    return PREFIX[kind] + toB64(all);
  }
  function unwrap(kind, code) {
    const text = clean(code);
    if (!text.startsWith(PREFIX[kind])) throw new Error('That isn\'t a ' + kind + ' code.');
    let all;
    try { all = fromB64(text.slice(PREFIX[kind].length)); } catch { throw new Error('That code is broken. Copy it again.'); }
    if (all.length < 2) throw new Error('That code is too short.');
    const body = all.slice(0, -1);
    if (sum(body) !== all[all.length - 1]) throw new Error('That code is incomplete. Copy the whole thing.');
    return body;
  }

  const clean = code => String(code || '').replace(/\s+/g, '');
  function detect(code) {
    const text = clean(code);
    for (const [kind, p] of Object.entries(PREFIX)) if (text.startsWith(p)) return kind;
    return null;
  }

  // Short, stable hash for ids and signatures (FNV-1a).
  function hash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  // ---------- Tracks ----------

  // Corners on a 4 px grid pack into one byte per coordinate; anything else uses two.
  function trackBytes(t) {
    const w = writer().u8(1).str(t.name, 32).str(t.theme || 'meadow', 16);
    const pts = t.points;
    const compact = pts.every(([x, y]) => x % 4 === 0 && y % 4 === 0 && x >= 0 && y >= 0 && x <= 1020 && y <= 1020);
    w.u8(compact ? 1 : 2).u8(pts.length);
    for (const [x, y] of pts) {
      if (compact) w.u8(x / 4).u8(y / 4);
      else w.u16(Math.max(0, Math.round(x))).u16(Math.max(0, Math.round(y)));
    }
    const items = (t.items || []).filter(it => KINDS.includes(it.k));
    w.u8(Math.min(255, items.length));
    for (const it of items.slice(0, 255)) {
      w.u8(KINDS.indexOf(it.k));
      if (isRoad(it.k)) w.u16(Math.round(((it.u % 1) + 1) % 1 * 65535)).i8((it.o || 0) * 100);
      else w.u16(Math.max(0, Math.round(it.x))).u16(Math.max(0, Math.round(it.y)));
    }
    return w.done();
  }

  function readTrack(bytes) {
    const r = reader(bytes);
    if (r.u8() !== 1) throw new Error('That track code is from a newer version.');
    const name = r.str(), theme = r.str();
    const fmt = r.u8(), n = r.u8();
    if (n < 3 || n > 60) throw new Error('That track code is broken.');
    const points = [];
    for (let i = 0; i < n; i++) points.push(fmt === 1 ? [r.u8() * 4, r.u8() * 4] : [r.u16(), r.u16()]);
    const items = [];
    const m = r.u8();
    for (let i = 0; i < m; i++) {
      const k = KINDS[r.u8()];
      if (!k) throw new Error('That track code is broken.');
      if (isRoad(k)) items.push({ k, u: r.u16() / 65535, o: r.i8() / 100 });
      else items.push({ k, x: r.u16(), y: r.u16() });
    }
    return { name, theme, points, items };
  }

  const encodeTrack = t => wrap('track', trackBytes(t));
  const decodeTrack = code => readTrack(unwrap('track', code));
  // Identifies a layout regardless of its name: same corners, pieces and theme = same track.
  const trackSig = t => hash(Array.from(trackBytes({ ...t, name: '' })).join(',')).toString(36);

  // ---------- Ghosts ----------

  // frames: [{x, y, a}] every `step` seconds. Packed as one exact first frame, then small moves
  // from the previous (rebuilt) frame, so rounding never adds up along the lap.
  const TAU = Math.PI * 2;
  const wrapA = a => a - TAU * Math.floor((a + Math.PI) / TAU);
  const A_UNIT = 0.02;

  function resample(frames, step, want) {
    if (want <= step + 1e-9) return frames;
    const out = [];
    const total = (frames.length - 1) * step;
    for (let t = 0; t <= total + 1e-9; t += want) {
      const f = t / step, i = Math.min(frames.length - 2, Math.floor(f)), k = f - i;
      const a = frames[i], b = frames[i + 1] || a;
      out.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, a: a.a + wrapA(b.a - a.a) * k });
    }
    return out;
  }

  // g: { name, skin, time (s), lap (bool), laps, trackId (built-in) or track (custom track), frames, step }
  function encodeGhost(g, outStep = 0.2) {
    const frames = resample(g.frames, g.step, outStep);
    const w = writer().u8(1).str(g.name, 40).str(g.skin || '', 20).u32(Math.round(g.time * 1000)).u8(g.lap ? 0 : (g.laps || 3));
    if (g.track) w.u8(1).bytes(trackBytes(g.track));
    else w.u8(0).str(g.trackId, 40);
    w.u8(Math.round(outStep * 100)).u16(frames.length);
    let px = Math.round(frames[0].x), py = Math.round(frames[0].y), pa = Math.round(wrapA(frames[0].a) * 1000) / 1000;
    w.u16(px).u16(py).i16(pa * 1000);
    for (let i = 1; i < frames.length; i++) {
      const f = frames[i];
      const dx = Math.max(-127, Math.min(127, Math.round(f.x - px)));
      const dy = Math.max(-127, Math.min(127, Math.round(f.y - py)));
      const da = Math.max(-127, Math.min(127, Math.round(wrapA(f.a - pa) / A_UNIT)));
      w.i8(dx).i8(dy).i8(da);
      px += dx; py += dy; pa += da * A_UNIT;
    }
    return wrap('ghost', w.done());
  }

  function decodeGhost(code) {
    const r = reader(unwrap('ghost', code));
    if (r.u8() !== 1) throw new Error('That ghost code is from a newer version.');
    const name = r.str(), skin = r.str(), time = r.u32() / 1000, lapsByte = r.u8();
    const g = { name, skin, time, lap: lapsByte === 0, laps: lapsByte || 1 };
    if (r.u8() === 1) g.track = readTrack(r.bytes());
    else g.trackId = r.str();
    g.step = r.u8() / 100;
    const n = r.u16();
    if (!g.step || n < 2) throw new Error('That ghost code is broken.');
    let x = r.u16(), y = r.u16(), a = r.i16() / 1000;
    const frames = [{ x, y, a }];
    for (let i = 1; i < n; i++) {
      x += r.i8(); y += r.i8(); a += r.i8() * A_UNIT;
      frames.push({ x, y, a });
    }
    g.frames = frames;
    return g;
  }

  // ---------- Rival cards ----------

  // card: { name, id (friend code, may be ''), times: { trackId: seconds } }. Tracks go by a
  // 16-bit hash of their id, so new tracks can be added without breaking old cards.
  const trackTag = id => hash(id) & 65535;
  function encodeCard(card) {
    const entries = Object.entries(card.times || {}).filter(([, t]) => t > 0 && t < 16000);
    const w = writer().u8(1).str(card.name, 40).str(card.id || '', 40).u8(Math.min(255, entries.length));
    for (const [id, t] of entries.slice(0, 255)) w.u16(trackTag(id)).u24(Math.round(t * 1000));
    return wrap('card', w.done());
  }
  // trackIds: the ids this game knows, to turn hashes back into ids.
  function decodeCard(code, trackIds) {
    const r = reader(unwrap('card', code));
    if (r.u8() !== 1) throw new Error('That rival card is from a newer version.');
    const name = r.str(), id = r.str(), n = r.u8();
    const byTag = new Map(trackIds.map(t => [trackTag(t), t]));
    const times = {};
    for (let i = 0; i < n; i++) {
      const tag = r.u16(), ms = r.u24();
      if (byTag.has(tag)) times[byTag.get(tag)] = ms / 1000;
    }
    return { name, id, times };
  }

  const api = { PREFIX, ROAD_ITEMS, PROPS, KINDS, isRoad, detect, clean, hash, encodeTrack, decodeTrack, trackSig, encodeGhost, decodeGhost, resample, encodeCard, decodeCard, trackTag, wrapA };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RacerShare = api;
})(typeof window !== 'undefined' ? window : globalThis);
