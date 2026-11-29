/* Path finding over the city for the playtest bot: A* on a 15 px grid built from the game's own
   collision shapes (buildings, trees, ponds). Cars prefer the roads; walkers go anywhere open. */
const CELL = 15;

class Heap {
  constructor(n) { this.k = new Int32Array(n); this.f = new Float64Array(n); this.n = 0; }
  push(k, f) {
    let i = this.n++;
    this.k[i] = k; this.f[i] = f;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.f[p] <= this.f[i]) break;
      this.swap(i, p); i = p;
    }
  }
  pop() {
    const top = this.k[0];
    this.n--;
    if (this.n > 0) {
      this.k[0] = this.k[this.n]; this.f[0] = this.f[this.n];
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < this.n && this.f[l] < this.f[m]) m = l;
        if (r < this.n && this.f[r] < this.f[m]) m = r;
        if (m === i) break;
        this.swap(i, m); i = m;
      }
    }
    return top;
  }
  swap(a, b) { const k = this.k[a], f = this.f[a]; this.k[a] = this.k[b]; this.f[a] = this.f[b]; this.k[b] = k; this.f[b] = f; }
}

class Nav {
  constructor(gc) {
    const { WORLD, P, R } = gc.consts;
    this.gc = gc;
    this.n = Math.ceil(WORLD / CELL);
    const n = this.n, N2 = n * n;
    this.car = new Float32Array(N2);      // cost to drive through a cell (0 = blocked)
    this.foot = new Float32Array(N2);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = i * CELL + CELL / 2, y = j * CELL + CELL / 2, k = j * n + i;
      const road = (x % P) < R || (y % P) < R;
      // Lanes away from the edge of the road are best; the curb, then lawns, cost more.
      const mid = Math.min(Math.abs((x % P) - R / 2), Math.abs((y % P) - R / 2));
      this.car[k] = gc.inBuilding(x, y, 15) ? 0 : road ? (mid < 34 ? 1 : 1.6) : 4;
      this.foot[k] = gc.inBuilding(x, y, 9) ? 0 : 1;
    }
    // Only the big connected part of each grid counts as open: a pocket between trees or in a
    // backyard would otherwise be a start (or end) with no way out.
    for (const grid of [this.car, this.foot]) {
      const comp = new Int32Array(N2).fill(-1), sizes = [];
      for (let s = 0; s < N2; s++) {
        if (!grid[s] || comp[s] >= 0) continue;
        const id = sizes.length, q = [s];
        comp[s] = id;
        for (let k = 0; k < q.length; k++) {
          const c = q[k], i = c % n, j = (c / n) | 0;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const a = i + di, b = j + dj;
            if (a < 0 || b < 0 || a >= n || b >= n) continue;
            const nc = b * n + a;
            if (grid[nc] && comp[nc] < 0) { comp[nc] = id; q.push(nc); }
          }
        }
        sizes.push(q.length);
      }
      const main = sizes.indexOf(Math.max(...sizes));
      for (let s = 0; s < N2; s++) if (grid[s] && comp[s] !== main) grid[s] = 0;
    }
    this.g = new Float32Array(N2);
    this.from = new Int32Array(N2);
    this.seen = new Int32Array(N2);
    this.closed = new Int32Array(N2);
    this.gen = 0;
    this.heap = new Heap(N2 * 4);
  }
  cellOf(x, y) { const n = this.n; return Math.max(0, Math.min(n - 1, Math.floor(y / CELL))) * n + Math.max(0, Math.min(n - 1, Math.floor(x / CELL))); }
  // The nearest open cell to (x, y), searching outward.
  open(grid, x, y) {
    const n = this.n, c = this.cellOf(x, y);
    if (grid[c] > 0) return c;
    const ci = c % n, cj = (c / n) | 0;
    for (let r = 1; r < 30; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const i = ci + di, j = cj + dj;
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      if (grid[j * n + i] > 0) return j * n + i;
    }
    return c;
  }
  // A list of {x, y} from a to b, or null. mode: 'car' or 'foot'.
  path(ax, ay, bx, by, mode = 'car') {
    const p = this.search(ax, ay, bx, by, mode);
    if (p) return p;
    // Rarely the search gives up one way round but not the other.
    const q = this.search(bx, by, ax, ay, mode);
    if (!q) return null;
    q.reverse();
    q[0] = { x: ax, y: ay };
    q[q.length - 1] = { x: bx, y: by };
    return q;
  }
  search(ax, ay, bx, by, mode) {
    const grid = mode === 'car' ? this.car : this.foot, n = this.n;
    const s = this.open(grid, ax, ay), t = this.open(grid, bx, by);
    const gen = ++this.gen, g = this.g, from = this.from, seen = this.seen, closed = this.closed, heap = this.heap;
    heap.n = 0;
    const ti = t % n, tj = (t / n) | 0;
    // A little greedy (x1.3): routes come out a touch less than shortest, and long ones across
    // the whole city search far fewer cells.
    const h = k => { const dx = Math.abs(k % n - ti), dy = Math.abs(((k / n) | 0) - tj); return 1.3 * (dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy)); };
    g[s] = 0; seen[s] = gen; from[s] = -1;
    heap.push(s, h(s));
    let found = false, pops = 0;
    while (heap.n) {
      const k = heap.pop();
      if (k === t) { found = true; break; }
      if (closed[k] === gen) continue;      // already expanded (a stale heap entry)
      closed[k] = gen;
      if (++pops > 1500000) break;
      const ki = k % n, kj = (k / n) | 0, gk = g[k];
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const i = ki + di, j = kj + dj;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const q = j * n + i, c = grid[q];
        if (!c) continue;
        // No cutting corners past a blocked cell.
        if (di && dj && (!grid[kj * n + i] || !grid[j * n + ki])) continue;
        const ng = gk + c * (di && dj ? Math.SQRT2 : 1);
        if (closed[q] === gen || (seen[q] === gen && ng >= g[q])) continue;
        seen[q] = gen; g[q] = ng; from[q] = k;
        heap.push(q, ng + h(q));
      }
    }
    if (!found) return null;
    const pts = [];
    for (let k = t; k !== -1; k = from[k]) pts.push({ x: (k % n) * CELL + CELL / 2, y: ((k / n) | 0) * CELL + CELL / 2 });
    pts.reverse();
    pts.push({ x: bx, y: by });
    // Thin it out: a point every 3 cells is plenty for steering.
    const out = [];
    for (let i = 0; i < pts.length; i++) if (i % 3 === 0 || i === pts.length - 1) out.push(pts[i]);
    out[0] = { x: ax, y: ay };
    return out;
  }
}

module.exports = { Nav, CELL };
