// Split-data checks (part of `npm test`), no browser needed:
//  1. world/index.json is sane: unique ids, files exist, neighbours both ways;
//  2. the township files are LOSSLESS: global.json + all townships put back
//     together give exactly the roads/rail/beaches/landuse/places of
//     durban-game.json (so the split can replace it later without losing a road);
//  3. each township file stays small enough for a budget phone;
//  4. places, cars, missions (100 levels each) and daily rewards are valid;
//  5. the streamer (src/world/streamer.js) loads the township you are in plus
//     neighbours and unloads far ones on a drive Umlazi -> CBD -> KwaMashu.
import fs from 'node:fs';
import path from 'node:path';
import { TownshipStreamer, townshipAt } from '../src/world/streamer.js';

const DATA = path.resolve('src/data');
const read = (rel) => JSON.parse(fs.readFileSync(path.join(DATA, rel), 'utf8'));
let fails = 0;
const ok = (cond, msg) => {
  if (!cond) {
    fails++;
    console.error('  FAIL:', msg);
  }
};

// ---------- 1. index ----------
const index = read('world/index.json');
const T = index.townships;
const ids = new Set(T.map((t) => t.id));
ok(ids.size === T.length, 'township ids are unique');
ok(T.length >= 30, `at least 30 townships (got ${T.length})`);
for (const name of ['umlazi', 'kwamashu', 'chatsworth', 'clermont', 'lamontville', 'wentworth', 'durban-cbd', 'durban-north']) ok(ids.has(name), `township ${name} exists`);
for (const t of T) {
  ok(fs.existsSync(path.join(DATA, t.files.township)), `${t.id}: file ${t.files.township}`);
  ok(t.neighbours.length > 0, `${t.id}: has neighbours`);
  for (const n of t.neighbours) ok(ids.has(n) && T.find((u) => u.id === n).neighbours.includes(t.id), `${t.id}<->${n} neighbours both ways`);
  ok(t.bbox.minX <= t.centre.x + 1 || t.counts.roads === 0, `${t.id}: bbox looks valid`);
}

// ---------- 2. lossless ----------
const game = read('durban-game.json');
const global = read(index.global);
ok(JSON.stringify(global.coast) === JSON.stringify(game.coast), 'coast kept in world/global.json');
ok(JSON.stringify(global.coastChains) === JSON.stringify(game.coastChains), 'coastChains kept');
const all = { roads: [], rail: [], beaches: [], landuse: [], places: [] };
let biggest = 0;
for (const t of T) {
  const f = read(t.files.township);
  biggest = Math.max(biggest, fs.statSync(path.join(DATA, t.files.township)).size);
  for (const k of Object.keys(all)) for (const x of f[k]) all[k].push(x);
}
const canon = (arr) => arr.map((x) => JSON.stringify(x)).sort().join('\n');
for (const k of Object.keys(all)) ok(canon(all[k]) === canon(game[k]), `${k}: townships together == durban-game.json (${all[k].length} vs ${game[k].length})`);

// ---------- 3. size ----------
ok(biggest < 600 * 1024, `largest township file < 600 KB (got ${Math.round(biggest / 1024)} KB)`);

// ---------- 4. other data ----------
const places = read('places/index.json');
for (const t of ['hospital', 'clinic', 'school', 'police', 'mall', 'taxi_rank', 'fuel']) ok(places.types[t] > 0, `places has ${t}`);
ok(new Set(places.places.map((p) => p.id)).size === places.places.length, 'place ids unique');
ok(places.places.every((p) => ids.has(p.tw) && Number.isFinite(p.x) && Number.isFinite(p.lat)), 'every place has a township and coordinates');

const cars = read('cars.json').cars;
ok(new Set(cars.map((c) => c.id)).size === cars.length, 'car ids unique');
for (const id of ['gusheshe', 'quantum', 'polo', 'hilux', 'saps', 'small-car']) ok(cars.some((c) => c.id === id), `car ${id} listed`);
const small = cars.find((c) => c.id === 'small-car');
ok(small && small.modelFile === 'src/assets/vehicles/small-car.glb' && /pending PR/.test(small.status) && small.credit[0].license === 'CC BY 4.0', 'small car: model path, pending PR, CC BY 4.0 credit');
for (const c of cars) {
  ok(c.stats && c.stats.topSpeed > 0 && c.stats.accel > 0 && c.stats.handling > 0, `${c.id}: stats`);
  if (c.modelFile && !/pending/.test(c.status)) ok(fs.existsSync(c.modelFile), `${c.id}: model file ${c.modelFile} exists`);
}

for (const m of ['licence', 'uber', 'truck', 'taxi', 'testing']) {
  const f = read(`missions/${m}.json`);
  ok(f.levels.length === 100, `${m}: 100 levels`);
  ok(f.rules && f.schema, `${m}: rules + schema`);
  let prev = 0;
  for (const lv of f.levels) {
    ok(lv.difficulty >= prev, `${m} L${lv.n}: difficulty never drops`);
    prev = lv.difficulty;
    ok(lv.reward && lv.reward.cash > 0, `${m} L${lv.n}: reward`);
    if (lv.area) ok(ids.has(lv.area.from) && ids.has(lv.area.to), `${m} L${lv.n}: area ids exist`);
  }
}
ok(read('missions/licence.json').unlock.locks.length === 3, 'licence locks uber/truck/taxi');
const daily = read('rewards/daily.json');
ok(daily.days.length === 30 && daily.days.every((d) => d.cash > 0), 'daily rewards: 30 days');

// ---------- 5. streamer ----------
const fetchJson = async (url) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA, url.replace('./src/data/', '')), 'utf8'));
  } catch {
    return null;
  }
};
const byId = (id) => T.find((t) => t.id === id);
const st = new TownshipStreamer({ fetchJson, maxLoaded: 10 });
await st.init();
let maxHeld = 0;
const route = ['umlazi', 'lamontville', 'mobeni', 'clairwood', 'umbilo', 'congella', 'durban-cbd', 'stamford-hill', 'morningside', 'greenwood-park', 'kwamashu'];
for (let i = 0; i < route.length - 1; i++) {
  const a = byId(route[i]).centre;
  const b = byId(route[i + 1]).centre;
  for (let s = 0; s <= 10; s++) {
    const x = a.x + ((b.x - a.x) * s) / 10;
    const z = a.z + ((b.z - a.z) * s) / 10;
    st.update(x, z);
    await st.settle();
    maxHeld = Math.max(maxHeld, st.loaded.size);
    const here = townshipAt(T, x, z);
    ok(st.loaded.has(here.id), `streamer holds the township you are in (${here.id})`);
  }
}
const end = byId('kwamashu');
ok(st.current === 'kwamashu', 'streamer current = kwamashu at the end');
for (const n of end.neighbours) ok(st.loaded.has(n), `kwamashu neighbour ${n} preloaded`);
ok(!st.loaded.has('umlazi'), 'umlazi unloaded after driving to kwamashu');
ok(maxHeld <= 10, `never more than 10 townships held (max ${maxHeld})`);
ok(st.stats.failed === 0, 'no failed township loads');
const near = st.poisNear(end.centre.x, end.centre.z, 5000);
ok(near.length > 0, 'POIs near KwaMashu found');

if (fails) {
  console.error(`Split data checks: ${fails} failed`);
  process.exit(1);
}
console.log(`Split data OK: ${T.length} townships (largest ${Math.round(biggest / 1024)} KB), lossless vs durban-game.json, ${places.places.length} places, ${cars.length} cars, 5 x 100 mission levels, streamer held max ${maxHeld} townships (${st.stats.loads} loads / ${st.stats.unloads} unloads on Umlazi -> KwaMashu)`);
