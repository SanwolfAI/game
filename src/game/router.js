// Shortest-path routing over the real road graph (road pieces split at shared
// OSM nodes, built in roads.js). A* with a binary heap over typed arrays.
//
// GPS accuracy (owner, 1 Dec 2026: "fix the map GPS line, to be accurate"):
//  - the line follows every vertex of every road it uses, from the car's own
//    spot on its road to the closest spot on a road next to the destination
//    (start and end used to snap to the nearest *junction*, with straight
//    lines across blocks from the car and to the pin);
//  - ~650 side streets in the OSM extract touch their main road without a
//    shared node (OSM ways are simplified one by one), so the router could not
//    turn into them and drew long straight lines instead. The router graph now
//    joins a road end (or node) that lies on another road at the same height
//    (within 3 m / 1 m), splitting that road there. Bridges and the roads under
//    them never join (height check), and the render network is untouched;
//  - one-way streets are respected (a costly against-the-flow edge is used
//    only when no legal route exists, so the GPS always shows a line);
//  - the start is the piece the car is actually driving (layer-aware: on a
//    bridge deck you are not routed from the road under it), heading-aware.
// Searches can run in slices (begin() + step()) so a reroute never stalls a
// frame on a budget phone. NOTE: loops only (no spread / recursion).

const JOIN_END = 3.0; // m: a dead end this close to another road joins it
const JOIN_ANY = 1.0; // m: any node this close to another road joins it
const JOIN_DY = 2.5; // m: max height difference for such a join
const UTURN_S = 25; // s: cost of turning round at the start
const CELL = 50; // m: snapping grid

class Heap {
  constructor(cap = 4096) {
    this.k = new Float64Array(cap);
    this.v = new Int32Array(cap);
    this.n = 0;
  }
  clear() {
    this.n = 0;
  }
  push(key, val) {
    if (this.n === this.k.length) {
      const k2 = new Float64Array(this.n * 2);
      const v2 = new Int32Array(this.n * 2);
      k2.set(this.k);
      v2.set(this.v);
      this.k = k2;
      this.v = v2;
    }
    const k = this.k;
    const v = this.v;
    let i = this.n++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop() {
    const k = this.k;
    const v = this.v;
    const top = v[0];
    const n = --this.n;
    if (n > 0) {
      const lk = k[n];
      const lv = v[n];
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        if (l >= n) break;
        const r = l + 1;
        const m = r < n && k[r] < k[l] ? r : l;
        if (k[m] >= lk) break;
        k[i] = k[m];
        v[i] = v[m];
        i = m;
      }
      k[i] = lk;
      v[i] = lv;
    }
    return top;
  }
}

function projSeg(x, z, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-9 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = ax + dx * t;
  const pz = az + dz * t;
  return [t, px, pz, Math.hypot(x - px, z - pz)];
}

// height of a road piece near (x, z) from its sampled profile (roads.js);
// null when the piece has no profile (headless tests)
function pieceY(pc, x, z) {
  const s = pc && pc.s;
  if (!s || !s.m) return null;
  if (s.m === 1) return s.ys[0];
  // closest stretch between two samples, height interpolated along it
  let by = s.ys[0];
  let bd = Infinity;
  for (let i = 1; i < s.m; i++) {
    const ax = s.xs[i - 1];
    const az = s.zs[i - 1];
    const dx = s.xs[i] - ax;
    const dz = s.zs[i] - az;
    const l2 = dx * dx + dz * dz;
    let t = l2 > 1e-9 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + dx * t - x;
    const ez = az + dz * t - z;
    const d = ex * ex + ez * ez;
    if (d < bd) {
      bd = d;
      by = s.ys[i - 1] + (s.ys[i] - s.ys[i - 1]) * t;
    }
  }
  return by;
}

// Per-search scratch (typed arrays, reused between searches). The router has
// one for synchronous route() calls; the GPS keeps its own for sliced reroutes.
export class SearchState {
  constructor() {
    this.N = 0;
    this.heap = new Heap();
  }
  ensure(N) {
    if (this.N === N) return;
    this.N = N;
    this.g = new Float64Array(N);
    this.prev = new Int32Array(N); // edge index into the node, or <0 = start
    this.stamp = new Uint32Array(N);
    this.closed = new Uint32Array(N);
    this.gen = 0;
  }
}

export class Router {
  constructor(roads) {
    this.roads = roads;
    this.built = false;
    this.state = new SearchState();
  }

  // ---- graph ---------------------------------------------------------------
  #build() {
    const roads = this.roads;
    const pieces = (roads.pieces || []).filter((pc) => pc.road && pc.pts && pc.pts.length >= 2);
    const NX = [];
    const NZ = [];
    const index = new Map(); // render node -> graph node
    const nodeOf = (n) => {
      let i = index.get(n);
      if (i === undefined) {
        i = NX.length;
        index.set(n, i);
        NX.push(n.x);
        NZ.push(n.z);
      }
      return i;
    };
    const newNode = (x, z) => {
      NX.push(x);
      NZ.push(z);
      return NX.length - 1;
    };
    // piece ends; a closed loop (one way, both ends the same node) gets a
    // middle node so it still has two distinct ends
    const pA = new Int32Array(pieces.length);
    const pB = new Int32Array(pieces.length);
    const pMid = new Int32Array(pieces.length).fill(-1);
    const deg = [];
    for (let i = 0; i < pieces.length; i++) {
      const pc = pieces[i];
      pA[i] = nodeOf(pc.nA);
      pB[i] = nodeOf(pc.nB);
      if (pA[i] === pB[i]) {
        if (pc.pts.length < 3) continue;
        const m = pc.pts.length >> 1;
        pMid[i] = m;
      }
    }
    for (let i = 0; i < NX.length; i++) deg.push(0);
    for (let i = 0; i < pieces.length; i++) {
      deg[pA[i]]++;
      deg[pB[i]]++;
    }
    // node heights (for joins): from a piece profile at that end
    const NY = new Float64Array(NX.length).fill(NaN);
    const nodeBridge = new Uint8Array(NX.length);
    for (let i = 0; i < pieces.length; i++) {
      const pc = pieces[i];
      const s = pc.s;
      if (pc.bridge) {
        nodeBridge[pA[i]] = 1;
        nodeBridge[pB[i]] = 1;
      }
      if (s && s.m) {
        if (Number.isNaN(NY[pA[i]])) NY[pA[i]] = s.ys[0];
        if (Number.isNaN(NY[pB[i]])) NY[pB[i]] = s.ys[s.m - 1];
      }
    }

    // segment grid over pieces (for the joins)
    const pgrid = new Map();
    const addCells = (grid, a, b, id, seg) => {
      const x0 = Math.floor(Math.min(a[0], b[0]) / CELL);
      const x1 = Math.floor(Math.max(a[0], b[0]) / CELL);
      const z0 = Math.floor(Math.min(a[1], b[1]) / CELL);
      const z1 = Math.floor(Math.max(a[1], b[1]) / CELL);
      if ((x1 - x0 + 1) * (z1 - z0 + 1) <= 36) {
        for (let cz = z0; cz <= z1; cz++)
          for (let cx = x0; cx <= x1; cx++) {
            const k = cx * 100000 + cz;
            let l = grid.get(k);
            if (!l) grid.set(k, (l = []));
            l.push(id, seg);
          }
        return;
      }
      // long segment: only the cells it passes through (+ neighbours)
      // (samples every CELL/4, each widened by 5 m so no corner cell is missed)
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.ceil(L / (CELL * 0.25));
      for (let s = 0; s <= n; s++) {
        const x = a[0] + ((b[0] - a[0]) * s) / n;
        const z = a[1] + ((b[1] - a[1]) * s) / n;
        for (let q = 0; q < 4; q++) {
          const k = Math.floor((x + (q & 1 ? 5 : -5)) / CELL) * 100000 + Math.floor((z + (q & 2 ? 5 : -5)) / CELL);
          let l = grid.get(k);
          if (!l) grid.set(k, (l = []));
          // skip if this segment is already in the cell (it was added last)
          if (l.length >= 2 && l[l.length - 2] === id && l[l.length - 1] === seg) continue;
          l.push(id, seg);
        }
      }
    };
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i].pts;
      for (let s = 0; s < p.length - 1; s++) addCells(pgrid, p[s], p[s + 1], i, s);
    }

    // ---- joins: nodes lying on another road ----
    const splits = new Map(); // piece -> [{ seg, t, x, z, node }]
    const links = []; // [nodeA, nodeB] straight connectors
    let joins = 0;
    for (let n = 0; n < NX.length; n++) {
      const thr = deg[n] === 1 ? JOIN_END : JOIN_ANY;
      const x = NX[n];
      const z = NZ[n];
      let best = null;
      let bd = thr;
      // only the cells within `thr` of the node (usually one)
      const cx0 = Math.floor((x - thr) / CELL);
      const cx1 = Math.floor((x + thr) / CELL);
      const cz0 = Math.floor((z - thr) / CELL);
      const cz1 = Math.floor((z + thr) / CELL);
      for (let cz = cz0; cz <= cz1; cz++)
        for (let cx = cx0; cx <= cx1; cx++) {
          const l = pgrid.get(cx * 100000 + cz);
          if (!l) continue;
          for (let j = 0; j < l.length; j += 2) {
            const pi = l[j];
            if (pA[pi] === n || pB[pi] === n) continue;
            const s = l[j + 1];
            const p = pieces[pi].pts;
            const ax = p[s][0];
            const az = p[s][1];
            const sx = p[s + 1][0] - ax;
            const sz = p[s + 1][1] - az;
            const l2 = sx * sx + sz * sz;
            let t = l2 > 1e-9 ? ((x - ax) * sx + (z - az) * sz) / l2 : 0;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const px = ax + sx * t;
            const pz = az + sz * t;
            const d = Math.hypot(x - px, z - pz);
            if (d >= bd) continue;
            // same level only: never join a bridge deck and the road under it
            const pc = pieces[pi];
            const y = pieceY(pc, px, pz);
            if (y !== null && !Number.isNaN(NY[n])) {
              if (Math.abs(y - NY[n]) > JOIN_DY) continue;
            } else if (!!pc.bridge !== !!nodeBridge[n]) continue;
            bd = d;
            best = { pi, seg: s, t, x: px, z: pz };
          }
        }
      if (!best) continue;
      const p = pieces[best.pi].pts;
      // at (or right by) an end of that piece: connect the two nodes
      const dA = Math.hypot(best.x - p[0][0], best.z - p[0][1]);
      const dB = Math.hypot(best.x - p[p.length - 1][0], best.z - p[p.length - 1][1]);
      if (dA < 0.75 || dB < 0.75) {
        const m = dA <= dB ? pA[best.pi] : pB[best.pi];
        if (m !== n) {
          links.push(n, m);
          joins++;
        }
        continue;
      }
      let l = splits.get(best.pi);
      if (!l) splits.set(best.pi, (l = []));
      l.push({ seg: best.seg, t: best.t, x: best.x, z: best.z, node: n });
      joins++;
    }

    // ---- geometry pieces (a road piece, cut at the joins) ----
    const geoms = []; // { pts, from, to, road, pc, len, conn }
    const pieceGeoms = new Array(pieces.length); // piece -> [geom, firstSeg, ...]
    const addGeom = (pts, from, to, pc, conn = false, pi = -1, seg0 = 0) => {
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (from === to && len < 0.3) return;
      if (pi >= 0) {
        let l = pieceGeoms[pi];
        if (!l) pieceGeoms[pi] = l = [];
        l.push(geoms.length, seg0, seg0 + pts.length - 2);
      }
      geoms.push({ pts, from, to, road: pc ? pc.road : null, pc, len, conn });
    };
    for (let i = 0; i < pieces.length; i++) {
      const pc = pieces[i];
      const p = pc.pts;
      const cuts = splits.get(i) || [];
      if (pMid[i] >= 0) cuts.push({ seg: pMid[i], t: 0, x: p[pMid[i]][0], z: p[pMid[i]][1], node: -1, mid: true });
      if (!cuts.length) {
        if (pA[i] !== pB[i]) addGeom(p, pA[i], pB[i], pc, false, i, 0);
        continue;
      }
      cuts.sort((a, b) => a.seg - b.seg || a.t - b.t);
      let from = pA[i];
      let cur = [p[0]];
      let si = 0; // next polyline vertex to copy
      let lastCut = null;
      let seg0 = 0;
      for (const c of cuts) {
        // reuse a cut node a few cm from the previous one
        if (lastCut && Math.hypot(c.x - lastCut.x, c.z - lastCut.z) < 0.5) {
          if (c.node >= 0) links.push(c.node, lastCut.at);
          continue;
        }
        for (; si <= c.seg; si++) if (si > 0) cur.push(p[si]);
        const at = newNode(c.x, c.z);
        cur.push([c.x, c.z]);
        addGeom(cur, from, at, pc, false, i, seg0);
        seg0 = c.seg;
        if (c.node >= 0) links.push(c.node, at);
        from = at;
        cur = [[c.x, c.z]];
        lastCut = { x: c.x, z: c.z, at };
      }
      for (; si < p.length; si++) if (si > 0) cur.push(p[si]);
      addGeom(cur, from, pB[i], pc, false, i, seg0);
    }
    for (let k = 0; k < links.length; k += 2) {
      const a = links[k];
      const b = links[k + 1];
      if (a === b) continue;
      addGeom([[NX[a], NZ[a]], [NX[b], NZ[b]]], a, b, null, true);
    }

    // ---- directed edges (CSR) ----
    const N = NX.length;
    const cnt = new Int32Array(N + 1);
    for (const gm of geoms) {
      cnt[gm.from]++;
      cnt[gm.to]++;
    }
    const start = new Int32Array(N + 1);
    for (let i = 0; i < N; i++) start[i + 1] = start[i] + cnt[i];
    const E = start[N];
    const eTo = new Int32Array(E);
    const eFrom = new Int32Array(E);
    const eW = new Float64Array(E);
    const eGeom = new Int32Array(E);
    const eFwd = new Uint8Array(E);
    const eRev = new Uint8Array(E);
    const fill = start.slice(0, N);
    for (let gi = 0; gi < geoms.length; gi++) {
      const gm = geoms[gi];
      const r = gm.road;
      // car speed weighting: prefer main roads a little (time-like cost);
      // lanes/passages only when nothing else gets there
      const w = gm.conn ? gm.len / 8 : (gm.len / Math.max(8, r.speed)) * (r.rank <= 1 ? 4 : 1);
      gm.w = w;
      gm.oneway = !!(r && r.oneway);
      let e = fill[gm.from]++;
      eFrom[e] = gm.from;
      eTo[e] = gm.to;
      eW[e] = w;
      eGeom[e] = gi;
      eFwd[e] = 1;
      e = fill[gm.to]++;
      eFrom[e] = gm.to;
      eTo[e] = gm.from;
      eW[e] = gm.oneway ? w * 8 : w;
      eGeom[e] = gi;
      eFwd[e] = 0;
      eRev[e] = gm.oneway ? 1 : 0;
    }

    // ---- connected pieces of the network ----
    const parent = new Int32Array(N);
    for (let i = 0; i < N; i++) parent[i] = i;
    const find = (a) => {
      while (parent[a] !== a) {
        parent[a] = parent[parent[a]];
        a = parent[a];
      }
      return a;
    };
    for (const gm of geoms) {
      const a = find(gm.from);
      const b = find(gm.to);
      if (a !== b) parent[a] = b;
    }
    const comp = new Int32Array(N);
    const size = new Map();
    for (let i = 0; i < N; i++) {
      comp[i] = find(i);
      size.set(comp[i], (size.get(comp[i]) || 0) + 1);
    }
    let best = -1;
    let bestSize = 0;
    for (const [c, s] of size) if (s > bestSize) {
      bestSize = s;
      best = c;
    }

    // ---- snapping grid over the geometry pieces ----
    // (the pieces grid, renumbered to geometry pieces: no second grid build)
    const ggrid = pgrid;
    for (const [key, l] of pgrid) {
      const out = [];
      for (let j = 0; j < l.length; j += 2) {
        const pg = pieceGeoms[l[j]];
        if (!pg) continue;
        const s = l[j + 1];
        for (let k = 0; k < pg.length; k += 3) if (s >= pg[k + 1] && s <= pg[k + 2]) out.push(pg[k], s - pg[k + 1]);
      }
      ggrid.set(key, out);
    }

    this.NX = Float64Array.from(NX);
    this.NZ = Float64Array.from(NZ);
    this.N = N;
    this.estart = start;
    this.eTo = eTo;
    this.eFrom = eFrom;
    this.eW = eW;
    this.eGeom = eGeom;
    this.eFwd = eFwd;
    this.eRev = eRev;
    this.geoms = geoms;
    this.comp = comp;
    this.mainComp = best;
    this.ggrid = ggrid;
    this.index = index;
    this.stats = { nodes: N, geoms: geoms.length, joins, mainNodes: bestSize };
    // compatibility (older callers / debug): node list with x, z
    this.nodes = { length: N };
    this.built = true;
  }

  ensure() {
    if (!this.built) this.#build();
    return this;
  }

  nearestNode(x, z, maxR = 600, mainOnly = false) {
    this.ensure();
    const s = this.snap(x, z, { maxR, comp: mainOnly ? this.mainComp : -1 });
    if (!s) return -1;
    const gm = this.geoms[s.g];
    const dA = s.along;
    return dA <= gm.len - dA ? gm.from : gm.to;
  }

  // Nearest spot on a road to (x, z). opt: { maxR, comp, fx, fz, y, pc }
  // fx/fz (heading) prefer the road you drive along; y / pc (the piece the
  // car stands on, from roads.surfaceAt) keep you on your own level.
  // Returns { g, seg, t, x, z, d, along } or null.
  snap(x, z, opt = {}) {
    this.ensure();
    const maxR = opt.maxR ?? 600;
    const comp = opt.comp ?? -1;
    const fx = opt.fx || 0;
    const fz = opt.fz || 0;
    const hasH = fx !== 0 || fz !== 0;
    const y = opt.y ?? null;
    const own = opt.pc || null;
    const geoms = this.geoms;
    const gx = Math.floor(x / CELL);
    const gz = Math.floor(z / CELL);
    const rings = Math.ceil(maxR / CELL) + 1;
    let best = null;
    let bs = Infinity;
    for (let r = 0; r <= rings; r++) {
      // nothing in this ring can beat the best any more
      if (best && (r - 1) * CELL > bs + 60) break;
      for (let cz = gz - r; cz <= gz + r; cz++) {
        const edge = cz === gz - r || cz === gz + r;
        for (let cx = gx - r; cx <= gx + r; cx += edge ? 1 : 2 * r || 1) {
          const l = this.ggrid.get(cx * 100000 + cz);
          if (!l) continue;
          for (let j = 0; j < l.length; j += 2) {
            const gi = l[j];
            const gm = geoms[gi];
            if (gm.conn) continue;
            if (comp >= 0 && this.comp[gm.from] !== comp) continue;
            const s = l[j + 1];
            const a = gm.pts[s];
            const b = gm.pts[s + 1];
            const [t, px, pz, d] = projSeg(x, z, a[0], a[1], b[0], b[1]);
            if (d > maxR) continue;
            let score = d;
            if (own && gm.pc === own) score -= 1000;
            else if (y !== null && gm.pc) {
              const py = pieceY(gm.pc, px, pz);
              if (py !== null && Math.abs(py - y) > 3) score += 60; // another level
            }
            if (hasH) {
              const sx = b[0] - a[0];
              const sz = b[1] - a[1];
              const sl = Math.hypot(sx, sz) || 1;
              const c = (sx * fx + sz * fz) / sl;
              score += 6 * (1 - Math.abs(c));
              if (gm.oneway && c < -0.3) score += 4;
            }
            if (score < bs) {
              bs = score;
              best = { g: gi, seg: s, t, x: px, z: pz, d };
            }
          }
        }
      }
    }
    if (!best) return null;
    const p = geoms[best.g].pts;
    let along = 0;
    for (let i = 0; i < best.seg; i++) along += Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
    along += best.t * Math.hypot(p[best.seg + 1][0] - p[best.seg][0], p[best.seg + 1][1] - p[best.seg][1]);
    best.along = along;
    return best;
  }

  // ---- searching -----------------------------------------------------------
  // Start a (possibly sliced) search. opt: { y, road, pc, onRoad, state }.
  // Call job.step(ms) until it returns true, then read job.result.
  begin(sx, sz, fx, fz, tx, tz, opt = {}) {
    this.ensure();
    const job = { done: false, result: null, router: this };
    const geoms = this.geoms;
    // goal: closest road spot on the main network (a tap far from any road or
    // next to an isolated stub still gets a route; the rest is a dashed hint)
    let goal = this.snap(tx, tz, { maxR: 400, comp: this.mainComp });
    if (!goal) goal = this.snap(tx, tz, { maxR: 6000, comp: this.mainComp });
    if (!goal) {
      job.done = true;
      return job;
    }
    // start: the piece the car is on (layer-aware), else the closest road
    let pc = opt.pc || null;
    if (!pc && this.roads.surfaceAt) {
      const surf = this.roads.surfaceAt(sx, sz, opt.y ?? null, opt.road || null, fx, fz);
      pc = surf && surf.pc;
    }
    const gcomp = this.comp[geoms[goal.g].from];
    let st = this.snap(sx, sz, { maxR: 600, fx, fz, y: opt.y ?? null, pc });
    if (!st || this.comp[geoms[st.g].from] !== gcomp) {
      // you are on a road the destination can't be reached from: start on
      // the closest road that can
      st = this.snap(sx, sz, { maxR: 3000, comp: gcomp, fx, fz });
    }
    if (!st) {
      job.done = true;
      return job;
    }
    const S = opt.state || this.state;
    S.ensure(this.N + 1);
    Object.assign(job, { sx, sz, fx, fz, tx, tz, st, goal, S, opt, pass: 0, pops: 0 });
    this.#initPass(job);
    return job;
  }

  #initPass(job) {
    const { S, st, goal } = job;
    const geoms = this.geoms;
    const allowRev = job.pass === 1;
    S.gen++;
    if (S.gen > 0xfffffff0) {
      S.stamp.fill(0);
      S.closed.fill(0);
      S.gen = 1;
    }
    S.heap.clear();
    const G = this.N; // virtual goal slot
    job.G = G;
    const gm = geoms[st.g];
    const v = gm.conn ? 8 : Math.max(8, gm.road.speed) / (gm.road.rank <= 1 ? 4 : 1);
    // facing along the piece (towards its `to` end)?
    const p = gm.pts;
    const sxs = p[st.seg + 1][0] - p[st.seg][0];
    const szs = p[st.seg + 1][1] - p[st.seg][1];
    const towardTo = sxs * job.fx + szs * job.fz >= 0;
    const goalG = geoms[goal.g];
    const gv = goalG.conn ? 8 : Math.max(8, goalG.road.speed) / (goalG.road.rank <= 1 ? 4 : 1);
    job.gv = gv;
    const set = (n, c, mark) => {
      if (S.stamp[n] !== S.gen || c < S.g[n]) {
        S.stamp[n] = S.gen;
        S.g[n] = c;
        S.prev[n] = mark;
        S.heap.push(c + this.#H(n, goal), n);
      }
    };
    // -1: start runs forward to `to`, -2: backward to `from`, -3: direct to goal
    set(gm.to, (gm.len - st.along) / v + (towardTo ? 0 : UTURN_S), -1); // forward: always legal
    if (!gm.oneway || allowRev) set(gm.from, st.along / v + (towardTo ? UTURN_S : 0) + (gm.oneway ? 60 : 0), -2);
    if (st.g === goal.g) {
      const fwd = goal.along >= st.along;
      if (fwd || !gm.oneway || allowRev) {
        const c = Math.abs(goal.along - st.along) / v + (fwd === towardTo ? 0 : UTURN_S) + (!fwd && gm.oneway ? 60 : 0);
        set(G, c, -3);
      }
    }
  }

  #H(n, goal) {
    if (n === this.N) return 0;
    return Math.hypot(this.NX[n] - goal.x, this.NZ[n] - goal.z) / 30; // admissible (30 m/s)
  }

  // Run up to `ms` milliseconds (Infinity = to the end). Returns true when done.
  step(job, ms = Infinity, maxPops = 400000) {
    if (job.done) return true;
    const { S, goal } = job;
    const G = job.G;
    const geoms = this.geoms;
    const goalG = geoms[goal.g];
    const t0 = ms === Infinity ? 0 : performance.now();
    const allowRev = job.pass === 1;
    const heap = S.heap;
    let k = 0;
    while (heap.n) {
      const u = heap.pop();
      if (S.closed[u] === S.gen) continue;
      S.closed[u] = S.gen;
      if (u === G) {
        job.result = this.#path(job);
        job.done = true;
        return true;
      }
      if (++job.pops > maxPops) break;
      const gu = S.g[u];
      for (let e = this.estart[u], e1 = this.estart[u + 1]; e < e1; e++) {
        if (this.eRev[e] && !allowRev) continue;
        const to = this.eTo[e];
        const ng = gu + this.eW[e];
        if (S.stamp[to] !== S.gen || ng < S.g[to]) {
          S.stamp[to] = S.gen;
          S.g[to] = ng;
          S.prev[to] = e;
          heap.push(ng + this.#H(to, goal), to);
        }
      }
      // reaching an end of the goal's piece: on to the goal spot
      if (u === goalG.from || u === goalG.to) {
        const fromSide = u === goalG.from;
        if (fromSide || !goalG.oneway || allowRev) {
          const part = fromSide ? goal.along : goalG.len - goal.along;
          const ng = gu + part / job.gv + (!fromSide && goalG.oneway ? 60 : 0);
          if (S.stamp[G] !== S.gen || ng < S.g[G]) {
            S.stamp[G] = S.gen;
            S.g[G] = ng;
            S.prev[G] = fromSide ? -10 - u : -10 - u; // via node u (sign-coded)
            heap.push(ng, G);
          }
        }
      }
      if ((++k & 255) === 0 && ms !== Infinity && performance.now() - t0 > ms) return false;
    }
    // no legal route: allow one-ways against the flow, once
    if (job.pass === 0) {
      job.pass = 1;
      job.pops = 0;
      this.#initPass(job);
      return ms === Infinity ? this.step(job, ms, maxPops) : false;
    }
    job.done = true;
    return true;
  }

  // Synchronous route (taxi rides, story, licence). Returns
  // { pts: [[x,z]...], cum, len, turns, dest, end, roads, roadSet } or null.
  // opt.onRoad: the line stops at the road spot next to the destination (GPS);
  // without it the destination point itself is appended (cars that drive it).
  route(sx, sz, fx, fz, tx, tz, opt = {}) {
    const job = this.begin(sx, sz, fx, fz, tx, tz, opt);
    this.step(job, Infinity);
    return job.result;
  }

  #path(job) {
    const { S, st, goal, G } = job;
    const geoms = this.geoms;
    // walk back from the goal to the start
    const chain = []; // directed edge ids, start -> goal
    let via = -1;
    let startMark = S.prev[G];
    if (startMark <= -10) {
      via = -10 - startMark;
      let n = via;
      let guard = 0;
      while (S.prev[n] >= 0 && guard++ < 1e6) {
        const e = S.prev[n];
        chain.push(e);
        n = this.eFrom[e];
      }
      startMark = S.prev[n];
      chain.reverse();
    }
    const pts = [];
    const rd = []; // road of the segment that ends at pts[i]
    const nodeIdx = [];
    const names = [];
    const push = (p, road) => {
      pts.push(p);
      rd.push(road);
    };
    const sg = geoms[st.g];
    const sp = sg.pts;
    push([st.x, st.z], sg.road);
    if (startMark === -3) {
      // start and goal on the same piece
      if (goal.along >= st.along) {
        for (let i = st.seg + 1; i <= goal.seg; i++) push(sp[i], sg.road);
      } else {
        for (let i = st.seg; i > goal.seg; i--) push(sp[i], sg.road);
      }
    } else {
      if (startMark === -1) for (let i = st.seg + 1; i < sp.length; i++) push(sp[i], sg.road);
      else for (let i = st.seg; i >= 0; i--) push(sp[i], sg.road);
      nodeIdx.push(pts.length - 1);
      names.push(sg.road ? sg.road.name || sg.road.ref || '' : '');
      for (const e of chain) {
        const gm = geoms[this.eGeom[e]];
        const p = gm.pts;
        if (this.eFwd[e]) for (let i = 1; i < p.length; i++) push(p[i], gm.road);
        else for (let i = p.length - 2; i >= 0; i--) push(p[i], gm.road);
        nodeIdx.push(pts.length - 1);
        names.push(gm.road ? gm.road.name || gm.road.ref || '' : '');
      }
      const gg = geoms[goal.g];
      const gp = gg.pts;
      if (via === gg.from) for (let i = 1; i <= goal.seg; i++) push(gp[i], gg.road);
      else for (let i = gp.length - 2; i > goal.seg; i--) push(gp[i], gg.road);
      names.push(gg.road ? gg.road.name || gg.road.ref || '' : '');
    }
    push([goal.x, goal.z], geoms[goal.g].road);
    const end = [goal.x, goal.z];
    const onRoad = !!job.opt.onRoad;
    if (!onRoad) {
      // cars that drive the route: from their own spot, to the real point
      if (Math.hypot(job.sx - st.x, job.sz - st.z) > 3) {
        pts.unshift([job.sx, job.sz]);
        rd.unshift(sg.road);
        for (let i = 0; i < nodeIdx.length; i++) nodeIdx[i]++;
      }
      push([job.tx, job.tz], geoms[goal.g].road);
    }
    // drop near-duplicate points
    const clean = [pts[0]];
    const roadsOf = [rd[0]];
    const remap = new Int32Array(pts.length);
    for (let i = 1; i < pts.length; i++) {
      const l = clean[clean.length - 1];
      if (Math.hypot(pts[i][0] - l[0], pts[i][1] - l[1]) > 0.5) {
        clean.push(pts[i]);
        roadsOf.push(rd[i]);
      }
      remap[i] = clean.length - 1;
    }
    if (clean.length < 2) {
      clean.push(end[0] !== clean[0][0] || end[1] !== clean[0][1] ? end : [clean[0][0] + 0.6, clean[0][1]]);
      roadsOf.push(rd[rd.length - 1]);
    }
    const cum = new Float64Array(clean.length);
    for (let i = 1; i < clean.length; i++) cum[i] = cum[i - 1] + Math.hypot(clean[i][0] - clean[i - 1][0], clean[i][1] - clean[i - 1][1]);
    // turns at piece joins where the heading changes a lot
    const turns = [];
    const heading = (i, back) => {
      // direction over ~12 m before (back) / after a point
      const p = clean[i];
      let j = i;
      if (back) {
        while (j > 0 && cum[i] - cum[j] < 12) j--;
        return [p[0] - clean[j][0], p[1] - clean[j][1]];
      }
      while (j < clean.length - 1 && cum[j] - cum[i] < 12) j++;
      return [clean[j][0] - p[0], clean[j][1] - p[1]];
    };
    for (let k = 0; k < nodeIdx.length; k++) {
      const i = remap[nodeIdx[k]];
      if (i <= 0 || i >= clean.length - 1) continue;
      const a = heading(i, true);
      const b = heading(i, false);
      const ang = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
      // x east / z south: a positive cross product is a turn to the right
      const deg = (ang * 180) / Math.PI;
      if (Math.abs(deg) < 32) continue;
      const dir = Math.abs(deg) > 150 ? 'uturn' : deg > 0 ? 'right' : 'left';
      const name = names[k + 1] || '';
      const last = turns[turns.length - 1];
      if (last && cum[i] - last.d < 15) continue;
      turns.push({ d: cum[i], dir, sharp: Math.abs(deg) > 110, name, x: clean[i][0], z: clean[i][1] });
    }
    const roadSet = new Set();
    for (const r of roadsOf) if (r) roadSet.add(r);
    return {
      pts: clean,
      cum,
      len: cum[cum.length - 1],
      turns,
      dest: { x: job.tx, z: job.tz },
      end,
      start: [st.x, st.z],
      roads: roadsOf,
      roadSet,
      against: job.pass === 1
    };
  }
}
