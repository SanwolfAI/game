// GPS route checks (part of `npm test`), no browser needed:
//  1. routes between known Durban spots follow the roads: every segment of the
//     line lies on a road piece (or is a <=3 m join where a side street touches
//     its main road without a shared OSM node); one-ways are driven the right
//     way; the line starts at the car's spot on its road;
//  2. a search split over many small slices gives the same route;
//  3. a missed turn (driving straight on past it) and driving the wrong way
//     both trigger a reroute, with a cooldown, and the new route starts at the
//     car and follows the roads again; the line is trimmed behind the car;
//  4. synthetic roads: a bridge over a street never joins it; a dead end that
//     stops 0.6 m short of a road does; a one-way is not driven against.
// The road pieces are cut from durban-game.json the way roads.js cuts them
// (at shared OSM nodes), without the render-side welds, so the router's own
// junction repair is exercised on real data.
import fs from 'node:fs';
import { Router } from '../src/game/router.js';
import { GPS, OFF_ROUTE, REROUTE_COOLDOWN } from '../src/game/gps.js';
import { specFor } from '../src/world/roads.js';
import { toXZ, CENTER } from '../src/core/geo.js';

let fails = 0;
const ok = (cond, msg) => {
  if (!cond) {
    fails++;
    console.error('  FAIL:', msg);
  }
};

// ---------- road pieces from the OSM extract (CBD and around) ----------
const data = JSON.parse(fs.readFileSync('src/data/durban-game.json', 'utf8'));
const BOX = 4500; // m around the CBD centre
function buildPieces(ways) {
  const roads = [];
  for (const r of ways) {
    const spec = specFor(r.h);
    const pts = [];
    const keys = [];
    for (const p of r.p) {
      const q = toXZ(p[0], p[1]);
      const last = pts[pts.length - 1];
      if (last && Math.abs(last[0] - q[0]) < 0.05 && Math.abs(last[1] - q[1]) < 0.05) continue;
      pts.push(q);
      keys.push(p[0] + ',' + p[1]);
    }
    if (pts.length < 2) continue;
    roads.push({ cls: r.h, name: r.n || '', ref: r.r || '', oneway: !!r.o, bridge: !!r.b, layer: r.L || 1, speed: spec.speed, rank: spec.rank, pts, keys });
  }
  const use = new Map();
  for (const road of roads) for (const k of road.keys) use.set(k, (use.get(k) || 0) + 1);
  const nodes = new Map();
  const nodeFor = (k, p) => {
    let n = nodes.get(k);
    if (!n) nodes.set(k, (n = { x: p[0], z: p[1] }));
    return n;
  };
  const pieces = [];
  for (const road of roads) {
    let s = 0;
    for (let i = 1; i < road.pts.length; i++) {
      if (i !== road.pts.length - 1 && !(use.get(road.keys[i]) > 1)) continue;
      const pts = road.pts.slice(s, i + 1);
      let len = 0;
      for (let j = 1; j < pts.length; j++) len += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]);
      if (len > 0.3) pieces.push({ road, pts, len, bridge: road.bridge, nA: nodeFor(road.keys[s], pts[0]), nB: nodeFor(road.keys[i], pts[pts.length - 1]) });
      s = i;
    }
  }
  return { pieces, roads };
}
const inBox = (r) => r.p.some((p) => {
  const [x, z] = toXZ(p[0], p[1]);
  return Math.abs(x) < BOX && Math.abs(z) < BOX;
});
const net = buildPieces(data.roads.filter(inBox));
const router = new Router({ pieces: net.pieces });
const tb = performance.now();
router.ensure();
const buildMs = performance.now() - tb;
ok(router.stats.joins > 20, `router joins side streets that touch a road without a shared node (got ${router.stats.joins})`);

// segment index over the pieces, to check a line lies on the roads
const G = 25;
const sgrid = new Map();
for (const pc of net.pieces) {
  const p = pc.pts;
  for (let i = 0; i < p.length - 1; i++) {
    const L = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
    const n = Math.max(1, Math.ceil(L / 10));
    for (let s = 0; s <= n; s++) {
      const x = p[i][0] + ((p[i + 1][0] - p[i][0]) * s) / n;
      const z = p[i][1] + ((p[i + 1][1] - p[i][1]) * s) / n;
      const k = Math.floor(x / G) * 100000 + Math.floor(z / G);
      let l = sgrid.get(k);
      if (!l) sgrid.set(k, (l = []));
      if (l[l.length - 2] !== pc || l[l.length - 1] !== i) l.push(pc, i);
    }
  }
}
// near-duplicate route points (<0.5 m) are merged, so allow that much
const TOL = 0.6;
function onSeg(x, z, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz || 1;
  let t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
// the piece segment a route segment runs along (both ends on it), or null
function carrier(a, b) {
  const mx = (a[0] + b[0]) / 2;
  const mz = (a[1] + b[1]) / 2;
  const gx = Math.floor(mx / G);
  const gz = Math.floor(mz / G);
  for (let cz = gz - 1; cz <= gz + 1; cz++)
    for (let cx = gx - 1; cx <= gx + 1; cx++) {
      const l = sgrid.get(cx * 100000 + cz) || [];
      for (let j = 0; j < l.length; j += 2) {
        const pc = l[j];
        const i = l[j + 1];
        const p = pc.pts;
        if (onSeg(a[0], a[1], p[i], p[i + 1]) < TOL && onSeg(b[0], b[1], p[i], p[i + 1]) < TOL) return { pc, i };
      }
    }
  return null;
}
function checkOnRoads(r, label) {
  let offLen = 0;
  let wrongWay = 0;
  for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i];
    const b = r.pts[i + 1];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const c = carrier(a, b);
    if (!c) {
      if (L > 3.01) {
        offLen += L; // only short joins may leave the pieces
        if (process.env.ROUTE_DEBUG) {
          console.log('   off', label, i, r.pts.length, a.map((v) => +v.toFixed(1)), b.map((v) => +v.toFixed(1)), L.toFixed(1), r.roads[i + 1] && r.roads[i + 1].name);
          for (const q of [a, b]) {
            const hits = [];
            for (const pc of net.pieces) for (let j = 0; j < pc.pts.length - 1; j++) { const d = onSeg(q[0], q[1], pc.pts[j], pc.pts[j + 1]); if (d < 0.6) hits.push(pc.road.name + '#' + j + '/' + (pc.pts.length - 1) + ' d=' + d.toFixed(2)); }
            console.log('      pt', q.map((v) => +v.toFixed(1)), hits.join(' | '));
          }
        }
      }
      continue;
    }
    const p = c.pc.pts;
    if (c.pc.road.oneway && !r.against && L > 1.5) { // (shorter: a join beside the one-way)
      const dot = (b[0] - a[0]) * (p[c.i + 1][0] - p[c.i][0]) + (b[1] - a[1]) * (p[c.i + 1][1] - p[c.i][1]);
      if (dot < 0) {
        wrongWay += L;
        if (process.env.ROUTE_DEBUG) console.log('   against', label, i, r.pts.length, a.map((v) => +v.toFixed(1)), b.map((v) => +v.toFixed(1)), c.pc.road.name);
      }
    }
  }
  ok(offLen === 0, `${label}: line follows the roads (${offLen.toFixed(0)} m off the road pieces)`);
  ok(wrongWay === 0, `${label}: one-ways driven the right way (${wrongWay.toFixed(0)} m against)`);
  return offLen;
}
// closest road the destination can be reached on (the main network: the
// router never routes into a part of the map no road connects to)
function nearestRoadDist(x, z) {
  let bd = Infinity;
  for (const pc of net.pieces) {
    if (router.comp[router.index.get(pc.nA)] !== router.mainComp) continue;
    const p = pc.pts;
    for (let i = 0; i < p.length - 1; i++) bd = Math.min(bd, onSeg(x, z, p[i], p[i + 1]));
  }
  return bd;
}

// ---------- 1. known points ----------
const spot = (lon, lat) => toXZ(lon, lat);
const SPOTS = {
  cbd: spot(CENTER.lon, CENTER.lat),
  victoriaMarket: spot(31.0209, -29.857),
  ushaka: spot(31.0281, -29.8706),
  goldenMile: spot(31.0305, -29.8775),
  kingsPark: spot(31.0255, -29.8339),
  berea: spot(31.008, -29.872),
  snell: spot(31.022, -29.876)
};
const PAIRS = [
  ['cbd', 'ushaka'],
  ['victoriaMarket', 'goldenMile'],
  ['kingsPark', 'berea'],
  ['berea', 'cbd'],
  ['snell', 'kingsPark'],
  ['ushaka', 'victoriaMarket']
];
let totalLen = 0;
const info = [];
let maxMs = 0;
for (const [a, b] of PAIRS) {
  const [sx, sz] = SPOTS[a];
  const [tx, tz] = SPOTS[b];
  const t0 = performance.now();
  const r = router.route(sx, sz, 1, 0, tx, tz, { onRoad: true });
  maxMs = Math.max(maxMs, performance.now() - t0);
  ok(!!r, `${a} -> ${b}: route found`);
  if (!r) continue;
  totalLen += r.len;
  checkOnRoads(r, `${a} -> ${b}`);
  const d0 = Math.hypot(r.pts[0][0] - sx, r.pts[0][1] - sz);
  // (the car's heading may prefer the road it drives along over one a few metres nearer)
  ok(d0 <= nearestRoadDist(sx, sz) + 10, `${a} -> ${b}: line starts at the car's spot on its road (${d0.toFixed(1)} m away)`);
  const de = Math.hypot(r.end[0] - tx, r.end[1] - tz);
  if (process.env.ROUTE_DEBUG) console.log('   ', a, b, 'start', d0.toFixed(1), nearestRoadDist(sx, sz).toFixed(1), 'end', de.toFixed(1), nearestRoadDist(tx, tz).toFixed(1), 'comp', router.comp[router.geoms[router.snap(tx, tz, { maxR: 2000 }).g].from], router.mainComp);
  ok(de <= nearestRoadDist(tx, tz) + 0.5, `${a} -> ${b}: line ends on the road closest to the destination (${de.toFixed(1)} m away)`);
}

// ---------- 2. sliced search = one-go search ----------
{
  const [sx, sz] = SPOTS.kingsPark;
  const [tx, tz] = SPOTS.goldenMile;
  const one = router.route(sx, sz, 0, 1, tx, tz, { onRoad: true });
  const job = router.begin(sx, sz, 0, 1, tx, tz, { onRoad: true });
  let slices = 0;
  while (!router.step(job, 0.05) && slices < 100000) slices++;
  ok(job.result && one && Math.abs(job.result.len - one.len) < 0.01, `sliced search gives the same route (${slices} slices)`);
}

// ---------- 3. missed turn / wrong way -> reroute ----------
function driveAlong(gps, path, speed, dt, onStep) {
  // move along a polyline at `speed`, calling gps.update each frame
  let i = 0;
  let x = path[0][0];
  let z = path[0][1];
  let t = 0;
  while (i < path.length - 1) {
    const b = path[i + 1];
    const dx = b[0] - x;
    const dz = b[1] - z;
    const L = Math.hypot(dx, dz);
    const step = speed * dt;
    if (L <= step) {
      x = b[0];
      z = b[1];
      i++;
      continue;
    }
    x += (dx / L) * step;
    z += (dz / L) * step;
    t += dt;
    const yaw = Math.atan2(dx, dz);
    gps.update(x, z, yaw, dt);
    if (onStep && onStep(x, z, t)) return { x, z, t };
  }
  return { x, z, t };
}
{
  const gps = new GPS([]);
  gps.router = router;
  let toasts = 0;
  let lastAt = null;
  gps.onReroute = (g) => {
    toasts++;
    lastAt = { x: g.lastX, z: g.lastZ };
  };
  const [sx, sz] = SPOTS.berea;
  const [tx, tz] = SPOTS.ushaka;
  gps.setDestination(tx, tz, 'uShaka');
  gps.update(sx, sz, Math.PI / 2, 1 / 60);
  const r0 = gps.route;
  ok(!!r0, 'missed-turn route found');
  const turn = r0 && r0.turns.find((t) => t.d > 120 && (t.dir === 'left' || t.dir === 'right'));
  ok(!!turn, 'route has a left/right turn to miss');
  if (r0 && turn) {
    // drive the route up to the turn ...
    let k = 0;
    while (k < r0.pts.length - 1 && r0.cum[k + 1] <= turn.d) k++;
    const upTo = r0.pts.slice(0, k + 1);
    const v0 = gps.version;
    driveAlong(gps, upTo, 12, 1 / 60);
    ok(gps.reroutes === 0, `no reroute while following the line (${gps.reroutes})`);
    ok(gps.seg > 0 && Math.hypot(gps.headX - upTo[k][0], gps.headZ - upTo[k][1]) < 3, 'line is trimmed behind the car');
    // ... then miss it: carry straight on for 250 m
    const a = r0.pts[Math.max(0, k - 1)];
    const b = r0.pts[k];
    const hl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const straight = [b, [b[0] + ((b[0] - a[0]) / hl) * 250, b[1] + ((b[1] - a[1]) / hl) * 250]];
    let at = null;
    driveAlong(gps, straight, 12, 1 / 60, (x, z, t) => {
      if (gps.reroutes > 0 && !at) at = { x, z, t };
      return false;
    });
    ok(!!at, 'missing the turn triggers a reroute');
    if (at) info.push(`missed turn -> reroute after ${at.t.toFixed(1)} s`);
    if (at) ok(at.t < 4.5, `reroute within ~${OFF_ROUTE} m + 1.5 s of leaving the line (after ${at.t.toFixed(1)} s)`);
    ok(toasts === gps.reroutes && toasts >= 1, `one "Rerouting…" toast per reroute (${toasts})`);
    ok(gps.reroutes <= 1 + Math.floor(250 / 12 / REROUTE_COOLDOWN), `cooldown keeps reroutes few (${gps.reroutes})`);
    // let the sliced search finish
    for (let f = 0; f < 600 && gps.job; f++) gps.update(straight[1][0], straight[1][1], 0, 1 / 60);
    ok(!gps.job && gps.version > v0 && gps.route !== r0, 'a new route replaced the old one');
    if (gps.route) {
      checkOnRoads(gps.route, 'rerouted line');
      const p0 = gps.route.pts[0];
      // (from where the latest reroute was asked: driving on, it may reroute again)
      const dp = lastAt ? Math.hypot(p0[0] - lastAt.x, p0[1] - lastAt.z) : Infinity;
      const nr = lastAt ? nearestRoadDist(lastAt.x, lastAt.z) : 0;
      ok(dp <= nr + 10, `new route starts at the road where the car is (${dp.toFixed(0)} m away, nearest road ${nr.toFixed(0)} m)`);
    }
  }
}
{
  // wrong way: drive the first stretch of a two-way route backwards
  const gps = new GPS([]);
  gps.router = router;
  const [sx, sz] = SPOTS.kingsPark;
  const [tx, tz] = SPOTS.cbd;
  gps.setDestination(tx, tz, 'CBD');
  gps.update(sx, sz, 0, 1 / 60);
  const r = gps.route;
  ok(!!r, 'wrong-way route found');
  if (r) {
    // start 150 m into the route and drive back towards its start
    let k = 0;
    while (k < r.pts.length - 1 && r.cum[k] < 150) k++;
    const back = r.pts.slice(0, k + 1).reverse();
    gps.update(back[0][0], back[0][1], 0, 1 / 60);
    gps.cooldown = 0;
    let when = null;
    driveAlong(gps, back, 10, 1 / 60, (x, z, t) => {
      if (gps.reroutes > 0) {
        when = t;
        return true;
      }
      return false;
    });
    if (when !== null) info.push(`wrong way -> reroute after ${when.toFixed(1)} s`);
    ok(when !== null && when < 3.5, `driving the wrong way triggers a reroute (${when === null ? 'never' : when.toFixed(1) + ' s'})`);
  }
}

// ---------- 4. synthetic roads ----------
{
  const road = (name, opt = {}) => ({ name, ref: '', oneway: !!opt.oneway, bridge: !!opt.bridge, layer: 1, speed: 11, rank: 3, cls: 'residential' });
  const node = (x, z) => ({ x, z });
  const prof = (pts, y) => ({ m: pts.length, xs: pts.map((p) => p[0]), zs: pts.map((p) => p[1]), ys: pts.map(() => y) });
  const piece = (rd, pts, nA, nB, y = 0) => ({ road: rd, pts, len: Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), bridge: rd.bridge, nA, nB, s: prof(pts, y) });
  // main street west-east (z=0), a bridge north-south over it (7 m up),
  // a side street ending 0.6 m short of the main street
  const W = node(-300, 0);
  const E = node(300, 0);
  const N = node(0, -300);
  const S = node(0, 300);
  const side = node(100, 0.6);
  const sideEnd = node(100, 200);
  const main = road('Main');
  const fly = road('Flyover', { bridge: true });
  const sideR = road('Side');
  // and a street that dead-ends right under the bridge (0.8 m from its line)
  const under = road('Under');
  const pcs = [piece(main, [[-300, 0], [300, 0]], W, E), piece(fly, [[0, -300], [0, 300]], N, S, 7), piece(sideR, [[100, 0.6], [100, 200]], side, sideEnd), piece(under, [[300, 0], [0.8, 50]], E, node(0.8, 50))];
  const R = new Router({ pieces: pcs });
  R.ensure();
  const r1 = R.route(-250, 0, 1, 0, 0, 250, { onRoad: true });
  // the flyover is not reachable from Main: the goal snaps to the main network
  // (Main + Side), never onto the bridge through a fake join under it
  const usesFly = r1 && r1.roads.some((q) => q === fly);
  ok(!usesFly, 'bridge over a street is never joined to it');
  const r2 = R.route(-250, 0, 1, 0, 100, 180, { onRoad: true });
  ok(r2 && r2.roads.some((q) => q === sideR) && Math.hypot(r2.end[0] - 100, r2.end[1] - 180) < 0.5, 'dead end 0.6 m short of a road is joined to it');
  // one-way loop: A->B one-way east, B->C->D->A two-way detour
  const A = node(0, 0);
  const B = node(200, 0);
  const C = node(200, 100);
  const D = node(0, 100);
  const ow = road('One Way', { oneway: true });
  const two = road('Two Way');
  const R2 = new Router({ pieces: [piece(ow, [[0, 0], [200, 0]], A, B), piece(two, [[200, 0], [200, 100]], B, C), piece(two, [[200, 100], [0, 100]], C, D), piece(two, [[0, 100], [0, 0]], D, A)] });
  const r3 = R2.route(180, 0, -1, 0, 20, 0, { onRoad: true });
  ok(r3 && !r3.against && r3.len > 300, `one-way street not driven against (detour ${r3 ? r3.len.toFixed(0) : '-'} m)`);
}

console.log(`route check: ${info.join(', ')}`);
console.log(`route check: ${net.pieces.length} pieces, ${router.stats.nodes} nodes, ${router.stats.joins} joins, graph ${buildMs.toFixed(0)} ms, ${PAIRS.length} routes ${(totalLen / 1000).toFixed(1)} km, slowest ${maxMs.toFixed(1)} ms`);
if (fails) {
  console.error(`check-route: ${fails} failure(s)`);
  process.exit(1);
}
console.log('check-route: ok');
