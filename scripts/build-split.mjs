// Split the big world data into small per-township JSON files, so a phone can
// load only the part of Durban the player is in (plus its neighbours).
//
//   npm run build:split
//
// Reads (all already in the repo, nothing is downloaded):
//   src/data/durban-game.json       roads, rail, beaches, landuse, places (lon/lat)
//   src/data/durban-landmarks.json  fuel, schools, hospitals, police, malls... (x/z)
//   src/data/durban-grounds.json    hospital/clinic/school/police/taxi rank sites (x/z polygons)
//   src/data/durban-public.json     malls (x/z polygons)
//   src/data/durban-buses.json      bus and coach stops (x/z)
//   src/data/durban-shelters.json   bus shelters (x/z)
//   src/game/models.js              built-in car stats (parsed as text, no THREE needed)
//   scripts/data/vehicle-catalog-pr1.js  268-entry SA car catalogue
//   src/data/sections.json          township sections (KwaMashu K, Umlazi AA...), scripts/fetch-sections.py
//
// Writes:
//   src/data/world/index.json       townships: id, name, bbox, centre, neighbours, files
//   src/data/world/global.json      things that are not per-township (coastline, centre)
//   src/data/townships/<id>.json    that township's roads, rail, beaches, landuse, places, POIs
//   src/data/places/index.json      compact list of hospitals, clinics, schools, police...
//   src/data/cars.json              car catalogue
//   src/data/missions/*.json        licence, uber, truck, taxi, testing (100 levels each)
//   src/data/rewards/daily.json     daily reward calendar
//
// The township files are LOSSLESS: global.json + every township's roads,
// rail, beaches, landuse and places put back together equal durban-game.json
// (scripts/check-split.mjs proves it on every `npm test`).
import fs from 'node:fs';
import path from 'node:path';
import { toXZ, toLonLat } from '../src/core/geo.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA = path.join(ROOT, 'src/data');
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const written = [];
function writeJson(rel, obj) {
  const full = path.join(DATA, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const txt = JSON.stringify(obj);
  fs.writeFileSync(full, txt);
  written.push([rel, txt.length]);
}
const r1 = (v) => Math.round(v * 10) / 10;
const r5 = (v) => Math.round(v * 1e5) / 1e5;
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Small deterministic RNG so the generated files never change between builds.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const game = readJson('durban-game.json');
const landmarks = readJson('durban-landmarks.json').landmarks;
const grounds = readJson('durban-grounds.json').sites;
const pub = readJson('durban-public.json');
const buses = readJson('durban-buses.json').sites;
const shelters = readJson('durban-shelters.json').shelters;

// ------------------------------------------------------------------ townships
// Recognisable townships / suburbs. Each is seeded at an OSM place of that
// name (durban-game.json places); durban-areas.json has no names (it is
// land cover: wood, grass, parking...), so it cannot name townships.
// Every road, place and POI goes to the NEAREST seed, so the townships tile
// the whole map with no gaps and no overlaps.
const TOWNSHIPS = [
  ['durban-cbd', 'Durban CBD', 'Durban Central'],
  ['point', 'Point & South Beach', 'Point'],
  ['berea', 'Berea & Musgrave', 'Berea'],
  ['morningside', 'Morningside', 'Morningside'],
  ['stamford-hill', 'Stamford Hill & Greyville', 'Stamford Hill'],
  ['overport', 'Overport', 'Overport'],
  ['sydenham', 'Sydenham', 'Sydenham'],
  ['umbilo', 'Umbilo & Glenwood', 'Umbilo'],
  ['congella', 'Congella', 'Congella'],
  ['bayhead', 'Harbour & Bayhead', 'Bayhead'],
  ['bluff', 'Bluff', null, [31.033, -29.918]],
  ['brighton-beach', 'Brighton Beach', 'Brighton Beach'],
  ['wentworth', 'Wentworth', 'Wentworth'],
  ['merebank', 'Merebank', 'Merebank'],
  ['clairwood', 'Clairwood', 'Clairwood'],
  ['mobeni', 'Mobeni', 'Mobeni West'],
  ['lamontville', 'Lamontville', 'Lamont'],
  ['chatsworth', 'Chatsworth', 'Chatsworth'],
  ['shallcross', 'Shallcross', 'Shallcross'],
  ['yellowwood-park', 'Yellowwood Park', 'Yellowwood Park'],
  ['umlazi', 'Umlazi', 'Umlazi'],
  ['isipingo', 'Isipingo', 'Isipingo'],
  ['folweni', 'Folweni', 'Folweni'],
  ['kwamakhutha', 'KwaMakhutha', 'KwaMakhutha'],
  ['umbogintwini', 'Umbogintwini', 'Umbogintwini'],
  ['amanzimtoti', 'Amanzimtoti', 'Amanzimtoti'],
  ['winklespruit', 'Winklespruit', 'Winklespruit'],
  ['warner-beach', 'Warner Beach', 'Warner Beach'],
  ['queensburgh', 'Queensburgh', 'Queensburgh'],
  ['malvern', 'Malvern', 'Malvern'],
  ['sherwood', 'Sherwood', 'Sherwood'],
  ['cato-manor', 'Cato Manor', 'Cato Manor'],
  ['chesterville', 'Chesterville', 'Chesterville'],
  ['reservoir-hills', 'Reservoir Hills', 'Reservoir Hills'],
  ['springfield', 'Springfield', 'Springfield'],
  ['pinetown', 'Pinetown', 'Pinetown'],
  ['new-germany', 'New Germany', 'New Germany'],
  ['clermont', 'Clermont', 'Clermont'],
  ['kwadabeka', 'KwaDabeka', 'KwaDabeka'],
  ['mariannhill', 'Mariannhill', 'Mariannhill'],
  ['kwandengezi', 'KwaNdengezi', 'KwaNdengezi'],
  ['kloof', 'Kloof', 'Kloof'],
  ['forest-hills', 'Forest Hills', 'Forest Hills'],
  ['gillitts', 'Gillitts', 'Gillitts'],
  ['hillcrest', 'Hillcrest', 'Hillcrest'],
  ['bothas-hill', "Botha's Hill", "Botha's Hill"],
  ['waterfall', 'Waterfall', 'Waterfall'],
  ['durban-north', 'Durban North', 'Durban North'],
  ['greenwood-park', 'Greenwood Park', 'Greenwood Park'],
  ['newlands', 'Newlands', 'Newlands'],
  ['kwamashu', 'KwaMashu', 'KwaMashu'],
  ['bridge-city', 'Bridge City', 'Bridge City'],
  ['inanda', 'Inanda', 'Inanda'],
  ['phoenix', 'Phoenix', 'Phoenix'],
  ['mount-edgecombe', 'Mount Edgecombe', 'Mount Edgecombe'],
  ['umhlanga', 'Umhlanga', 'Umhlanga Rocks'],
  ['verulam', 'Verulam', 'Verulam'],
  ['la-mercy', 'La Mercy', 'La Mercy']
];

const seeds = TOWNSHIPS.map(([id, name, osm, manual]) => {
  let lonlat = manual;
  if (osm) {
    const p = game.places.find((q) => q.n === osm);
    if (!p) throw new Error(`township seed place not found: ${osm}`);
    lonlat = p.c;
  }
  const [x, z] = toXZ(lonlat[0], lonlat[1]);
  return { id, name, osm: osm || null, x, z, lon: lonlat[0], lat: lonlat[1] };
});
const nearestSeed = (x, z) => {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < seeds.length; i++) {
    const d = (seeds[i].x - x) ** 2 + (seeds[i].z - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
};
const mid = (pts) => pts[Math.floor(pts.length / 2)];
const midXZ = (lonlatPts) => toXZ(mid(lonlatPts)[0], mid(lonlatPts)[1]);
const centroidXZ = (pts) => {
  let x = 0;
  let z = 0;
  for (const p of pts) {
    x += p[0];
    z += p[1];
  }
  return [x / pts.length, z / pts.length];
};

const T = seeds.map((s) => ({
  ...s,
  roads: [],
  rail: [],
  beaches: [],
  landuse: [],
  places: [],
  pois: [],
  box: { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity }
}));
const grow = (t, x, z) => {
  const b = t.box;
  if (x < b.minX) b.minX = x;
  if (x > b.maxX) b.maxX = x;
  if (z < b.minZ) b.minZ = z;
  if (z > b.maxZ) b.maxZ = z;
};
const growLonLat = (t, pts) => {
  for (const [lon, lat] of pts) {
    const [x, z] = toXZ(lon, lat);
    grow(t, x, z);
  }
};

for (const r of game.roads) {
  const t = T[nearestSeed(...midXZ(r.p))];
  t.roads.push(r);
  growLonLat(t, r.p);
}
for (const r of game.rail) {
  const t = T[nearestSeed(...midXZ(r.p))];
  t.rail.push(r);
  growLonLat(t, r.p);
}
for (const b of game.beaches) {
  const t = T[nearestSeed(...midXZ(b.p))];
  t.beaches.push(b);
  growLonLat(t, b.p);
}
for (const l of game.landuse) {
  const [x, z] = centroidXZ(l.p.map(([lon, lat]) => toXZ(lon, lat)));
  const t = T[nearestSeed(x, z)];
  t.landuse.push(l);
  growLonLat(t, l.p);
}
for (const p of game.places) {
  const [x, z] = toXZ(p.c[0], p.c[1]);
  T[nearestSeed(x, z)].places.push(p);
}

// ------------------------------------------------------------------ POIs
// One flat list in game x/z metres (+X east, -Z north; src/core/geo.js).
const TYPE = {
  fuel: 'fuel', hospital: 'hospital', clinic: 'clinic', police: 'police', fire: 'fire_station', school: 'school',
  library: 'library', hall: 'community_hall', station: 'train_station', campus: 'university', market: 'market',
  shop: 'shop', playground: 'playground', sports: 'sports_centre', field: 'sports_field', mall: 'mall',
  stadium: 'stadium', factory: 'factory', taxi: 'taxi_rank', coach: 'coach_terminal', coachstop: 'coach_stop',
  city: 'bus_station', shelter: 'bus_shelter'
};
const raw = [];
for (const l of landmarks) raw.push({ type: TYPE[l.k] || l.k, n: l.n || '', x: l.x, z: l.z, src: 'landmarks' });
for (const g of grounds) {
  const [x, z] = Array.isArray(g.p) ? centroidXZ(g.p) : g.c;
  raw.push({ type: TYPE[g.k] || g.k, n: g.n || '', x, z, src: 'grounds' });
}
for (const m of pub.malls) {
  const [x, z] = centroidXZ(m.p);
  raw.push({ type: 'mall', n: m.n || '', x, z, src: 'public' });
}
for (const b of buses) {
  const [x, z] = b.c || centroidXZ(b.p);
  raw.push({ type: TYPE[b.k] || b.k, n: b.n || '', x, z, src: 'buses' });
}
for (const s of shelters) raw.push({ type: 'bus_shelter', n: s.n || '', x: s.c[0], z: s.c[1], src: 'shelters' });

// Merge duplicates: same type within 150 m and same (or one empty) name.
raw.sort((a, b) => (a.n ? 0 : 1) - (b.n ? 0 : 1)); // named ones first, so they win
const cell = new Map();
const pois = [];
for (const p of raw) {
  const cx = Math.floor(p.x / 150);
  const cz = Math.floor(p.z / 150);
  let dup = null;
  for (let i = -1; i <= 1 && !dup; i++)
    for (let j = -1; j <= 1 && !dup; j++)
      for (const q of cell.get(`${cx + i},${cz + j}`) || [])
        if (q.type === p.type && Math.hypot(q.x - p.x, q.z - p.z) < 150 && (!p.n || !q.n || q.n === p.n)) {
          dup = q;
          break;
        }
  if (dup) continue;
  const key = `${cx},${cz}`;
  if (!cell.has(key)) cell.set(key, []);
  cell.get(key).push(p);
  pois.push(p);
}
pois.sort((a, b) => a.type.localeCompare(b.type) || a.x - b.x || a.z - b.z);
const perTypeTown = new Map();
for (const p of pois) {
  const t = T[nearestSeed(p.x, p.z)];
  p.township = t.id;
  const k = `${p.type}/${t.id}`;
  const n = (perTypeTown.get(k) || 0) + 1;
  perTypeTown.set(k, n);
  p.id = `${p.type}-${t.id}-${n}`;
  t.pois.push({ id: p.id, k: p.type, n: p.n, x: r1(p.x), z: r1(p.z) });
  grow(t, p.x, p.z);
}

// ------------------------------------------------------------------ neighbours
// Townships whose nearest-seed regions touch, sampled on a 200 m grid over
// the area that actually has roads (so far-off sea/empty land adds nothing).
const roadCells = new Set();
const G = 200;
for (const t of T)
  for (const r of t.roads)
    for (const [lon, lat] of r.p) {
      const [x, z] = toXZ(lon, lat);
      roadCells.add(`${Math.floor(x / G)},${Math.floor(z / G)}`);
    }
// POIs and place centres count too, so townships past the road data
// (Kloof, Hillcrest, La Mercy...) still get neighbours.
for (const t of T) {
  for (const p of t.pois) roadCells.add(`${Math.floor(p.x / G)},${Math.floor(p.z / G)}`);
  for (const p of t.places) {
    const [x, z] = toXZ(p.c[0], p.c[1]);
    roadCells.add(`${Math.floor(x / G)},${Math.floor(z / G)}`);
  }
}
const owner = new Map();
for (const key of roadCells) {
  const [i, j] = key.split(',').map(Number);
  owner.set(key, nearestSeed((i + 0.5) * G, (j + 0.5) * G));
}
const nb = T.map(() => new Set());
for (const [key, a] of owner) {
  const [i, j] = key.split(',').map(Number);
  for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const b = owner.get(`${i + di},${j + dj}`);
    if (b != null && b !== a) {
      nb[a].add(b);
      nb[b].add(a);
    }
  }
}

// A township whose region touches nobody (isolated data) still gets its two
// nearest townships, so the streamer always has something to preload.
for (let a = 0; a < T.length; a++) {
  if (nb[a].size) continue;
  const near = T.map((t, b) => [b, (t.x - T[a].x) ** 2 + (t.z - T[a].z) ** 2]).filter(([b]) => b !== a).sort((p, q) => p[1] - q[1]);
  for (const [b] of near.slice(0, 2)) {
    nb[a].add(b);
    nb[b].add(a);
  }
}

// ------------------------------------------------------------------ sections
// Township sections (Census 2011 sub-places, see scripts/fetch-sections.py)
// go to the township whose centre is nearest their own centre. Only townships
// that have sections get the extra `sections` key.
const secByT = T.map(() => []);
if (fs.existsSync(path.join(DATA, 'sections.json'))) {
  for (const sc of readJson('sections.json').sections) {
    const [x, z] = toXZ(sc.c[0], sc.c[1]);
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < T.length; i++) {
      const d = (T[i].x - x) ** 2 + (T[i].z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    secByT[best].push(sc);
  }
}

// ------------------------------------------------------------------ write townships
const FILE = (id) => `townships/${id}.json`;
const index = [];
for (let i = 0; i < T.length; i++) {
  const t = T[i];
  const b = t.box;
  const out = {
    v: 1,
    id: t.id,
    name: t.name,
    coords: 'roads/rail/beaches/landuse/places: [lon, lat] like durban-game.json; pois: game x/z metres',
    roads: t.roads,
    rail: t.rail,
    beaches: t.beaches,
    landuse: t.landuse,
    places: t.places,
    pois: t.pois
  };
  if (secByT[i].length) out.sections = secByT[i];
  writeJson(FILE(t.id), out);
  const [lonA, latA] = toLonLat(b.minX, b.maxZ);
  const [lonB, latB] = toLonLat(b.maxX, b.minZ);
  index.push({
    id: t.id,
    name: t.name,
    centre: { x: r1(t.x), z: r1(t.z), lon: r5(t.lon), lat: r5(t.lat) },
    bbox: { minX: r1(b.minX), maxX: r1(b.maxX), minZ: r1(b.minZ), maxZ: r1(b.maxZ) },
    bboxLonLat: [r5(lonA), r5(latA), r5(lonB), r5(latB)],
    neighbours: [...nb[i]].map((k) => T[k].id).sort(),
    suburbs: t.places.map((p) => p.n),
    counts: { roads: t.roads.length, rail: t.rail.length, landuse: t.landuse.length, places: t.places.length, pois: t.pois.length },
    files: { township: FILE(t.id) },
    bytes: written[written.length - 1][1]
  });
}
writeJson('world/global.json', {
  v: 1,
  center: game.center,
  fetched: game.fetched,
  attribution: game.attribution,
  coast: game.coast,
  coastChains: game.coastChains
});
writeJson('world/index.json', {
  v: 1,
  note: 'Townships tile the map: a point belongs to the township whose centre is nearest. Coordinates x/z are game metres (+X east, -Z north, origin Durban CBD), see src/core/geo.js.',
  attribution: game.attribution,
  global: 'world/global.json',
  townships: index
});

// ------------------------------------------------------------------ places index
const PLACE_TYPES = ['hospital', 'clinic', 'school', 'university', 'police', 'fire_station', 'mall', 'market', 'shop', 'taxi_rank', 'fuel', 'train_station', 'bus_station', 'coach_terminal', 'coach_stop', 'bus_shelter', 'library', 'community_hall', 'stadium', 'sports_centre'];
const placeList = pois.filter((p) => PLACE_TYPES.includes(p.type));
const byType = {};
for (const p of placeList) byType[p.type] = (byType[p.type] || 0) + 1;
writeJson('places/index.json', {
  v: 1,
  coords: 'x/z game metres (+X east, -Z north, origin Durban CBD lon 31.0218 lat -29.8587); lon/lat WGS84',
  source: 'OpenStreetMap contributors (ODbL), via durban-landmarks/grounds/public/buses/shelters.json',
  types: byType,
  missingTypes: ['pharmacy', 'bank/ATM', 'car dealer', 'mechanic/panel beater', 'car wash', 'tyre shop', 'driving school (only in game code, src/game/licence.js)', 'licence testing centre (only in game code)', 'post office', 'church/mosque/temple', 'hotel', 'restaurant/shisanyama/tavern', 'court', 'parking (only as shapes in durban-detail.json)'],
  places: placeList.map((p) => {
    const [lon, lat] = toLonLat(p.x, p.z);
    return { id: p.id, n: p.n, t: p.type, tw: p.township, x: r1(p.x), z: r1(p.z), lon: r5(lon), lat: r5(lat) };
  })
});

// ------------------------------------------------------------------ cars
// Built-in stats come from src/game/models.js VEHICLE_TYPES (parsed as text).
const modelsSrc = fs.readFileSync(path.join(ROOT, 'src/game/models.js'), 'utf8');
const builtin = [];
const re = /\{\s*id:\s*'([^']+)',\s*name:\s*'([^']+)',\s*max:\s*([\d.]+),\s*boost:\s*([\d.]+),\s*handling:\s*([\d.]+)\s*\}/g;
let m;
while ((m = re.exec(modelsSrc))) builtin.push({ id: m[1], name: m[2], max: +m[3], boost: +m[4], handling: +m[5] });
if (builtin.length < 5) throw new Error('could not read VEHICLE_TYPES from src/game/models.js');
const PAINT = {
  default: ['#f2f2f0', '#c9ccd0', '#a7abb0', '#1d1f22', '#8c1d1d', '#1f3f7a', '#d8d2c0', '#5a6066', '#2c5a3a', '#b8bcc0'],
  quantum: ['#f4f4f0', '#eeeeea', '#d9dadb'],
  gusheshe: ['#b7332c', '#f2f2f0', '#1d1f22', '#c9ccd0', '#8c1d1d', '#1f3f7a'],
  saps: ['#ffffff'],
  golf7: ['#f2f2f0', '#c62828', '#1d1f22', '#1f65a8', '#c9ccd0', '#5a6066']
};
const CREDIT = {
  gusheshe: { title: '1991 BMW 325i (E30) — Pink Slip Kings', author: 'micorlov', license: 'CC BY 4.0', source: 'https://sketchfab.com/3d-models/1991-bmw-325i-e30-pink-slip-kings-f0399f2b18394643bf57d20ba3b72a98' },
  hiace: { title: 'Toyota Hiace 2004', author: 'Abdelrahman Elbaqsawi', license: 'CC BY 4.0', source: 'https://sketchfab.com/3d-models/toyota-hiace-2004-0b7aa3f313e5469f83d6bf03a88299d1' },
  bmwLow: { title: 'Low-Poly BMW', author: 'Luka.Fox', license: 'CC BY 4.0', source: 'https://sketchfab.com/3d-models/low-poly-bmw-8dd6a439eed349b9a4d073ca20166ac3' },
  golf7: { title: 'Golf 7 Sport exterior and dashboard (AI-generated)', author: 'Microsoft TRELLIS.2', license: 'MIT', source: 'https://github.com/microsoft/TRELLIS.2' },
  small: { title: 'Low Poly Small car', author: 'scailman', license: 'CC BY 4.0', source: 'https://sketchfab.com/3d-models/low-poly-small-car-ebe7c5e98a7448b5abb2eaf0cb22b766' }
};
const kmh = (ms) => Math.round(ms * 3.6);
const LIC = { car: 'B', hatch: 'B', suv: 'B', sport: 'B', luxury: 'B', pickup: 'B', van: 'B', minibus: 'C1+PrDP', taxi: 'C1+PrDP', bus: 'EC+PrDP', coach: 'EC+PrDP', truck: 'C', motorcycle: 'A', sportbike: 'A', cruiser: 'A', scooter: 'A1', police: 'B (SAPS only)' };
const PRICE = { hatch: 120000, car: 260000, suv: 420000, sport: 950000, luxury: 1600000, pickup: 450000, van: 520000, minibus: 150000, taxi: 150000, bus: 2500000, coach: 3500000, motorcycle: 90000, sportbike: 220000, cruiser: 260000, scooter: 25000 };
const BUILT = {
  gusheshe: { make: 'BMW', model: '325i (E30) Gusheshe', type: 'car', modelFile: 'src/assets/vehicles/gusheshe.glb', trafficModelFile: 'src/assets/vehicles/bmw-lowpoly.glb', credit: [CREDIT.gusheshe, CREDIT.bmwLow], price: 85000, status: 'in game' },
  quantum: { make: 'Toyota', model: 'Quantum minibus taxi', type: 'minibus', modelFile: 'src/assets/vehicles/hiace.glb', trafficModelFile: 'src/assets/vehicles/hiace.glb', credit: [CREDIT.hiace], price: 150000, status: 'in game' },
  polo: { make: 'Volkswagen', model: 'Polo Vivo', type: 'hatch', modelFile: null, credit: [], price: 120000, status: 'in game (procedural model, src/game/hdCars.js)' },
  hilux: { make: 'Toyota', model: 'Hilux single cab', type: 'pickup', modelFile: null, credit: [], price: 380000, status: 'in game (procedural model, src/game/hdCars.js)' },
  saps: { make: 'Toyota', model: 'Hilux SAPS patrol van', type: 'police', modelFile: null, credit: [], price: null, status: 'in game, not for sale (police)' },
  golf7: { make: 'Generic', model: 'Golf 7 Sport (hot hatch)', type: 'hatch', modelFile: 'src/assets/vehicles/golf7.glb', credit: [CREDIT.golf7], price: 250000, traffic: false, status: 'in game (TRELLIS.2 model, src/game/golf7.js)' }
};
const cars = [];
for (const b of builtin) {
  const x = BUILT[b.id] || {};
  cars.push({
    id: b.id,
    make: x.make || '',
    model: x.model || b.name,
    name: b.name,
    type: x.type || 'car',
    modelFile: x.modelFile ?? null,
    ...(x.trafficModelFile ? { trafficModelFile: x.trafficModelFile } : {}),
    price: x.price ?? null,
    pricePlaceholder: true,
    stats: { topSpeedKmh: kmh(b.max), topSpeed: b.max, accel: b.boost, handling: b.handling },
    paint: PAINT[b.id] || PAINT.default,
    credit: x.credit || [],
    licence: LIC[x.type] || 'B',
    player: b.id !== 'saps',
    traffic: x.traffic ?? true,
    status: x.status || 'in game'
  });
}
cars.push({
  id: 'small-car',
  make: 'Generic',
  model: 'Low Poly Small car',
  name: 'Small car (HD player car)',
  type: 'hatch',
  modelFile: 'src/assets/vehicles/small-car.glb',
  price: 65000,
  pricePlaceholder: true,
  stats: { topSpeedKmh: kmh(46), topSpeed: 46, accel: 66, handling: 1.75 },
  paint: ['#f2f2f0', '#c62828', '#1f65a8', '#d6b42d', '#20252b', '#477c55'],
  credit: [CREDIT.small],
  licence: 'B',
  player: true,
  traffic: false,
  status: 'pending PR (hd-small-car branch); file not on main yet'
});
const { EXPANSION_TYPES } = await import('./data/vehicle-catalog-pr1.js');
for (const e of EXPANSION_TYPES) {
  cars.push({
    id: e.id,
    make: e.brand,
    model: e.model,
    name: e.name,
    type: e.kind,
    modelFile: null,
    price: PRICE[e.kind] || 300000,
    pricePlaceholder: true,
    stats: { topSpeedKmh: kmh(e.max), topSpeed: e.max, accel: e.boost, handling: e.handling },
    paint: [e.color].concat(PAINT.default.slice(0, 5)),
    credit: [],
    licence: LIC[e.kind] || 'B',
    player: true,
    traffic: false,
    status: 'catalogue only (no 3D model yet)'
  });
}
writeJson('cars.json', {
  v: 1,
  note: 'Prices are placeholders in Rand. topSpeed/accel/handling are the game units of src/game/models.js (topSpeed in m/s; topSpeedKmh = topSpeed x 3.6). licence = SA driving licence code needed.',
  schema: { id: 'string', make: 'string', model: 'string', type: 'hatch|car|suv|sport|luxury|pickup|van|minibus|taxi|bus|coach|police|motorcycle|sportbike|cruiser|scooter', modelFile: 'path or null', price: 'Rand or null', stats: '{topSpeedKmh, topSpeed, accel, handling}', paint: 'hex colours', credit: '[{title, author, license, source}]', licence: 'licence code', status: 'string' },
  cars
});

// ------------------------------------------------------------------ missions
// Data only: the game does not read these yet. Every level is generated
// from the rules stored next to it, so the curve can be re-tuned by editing
// the rules here and re-running the build.
const ids = T.map((t) => t.id);
const nbOf = Object.fromEntries(index.map((t) => [t.id, t.neighbours]));
const curve = (n) => Math.round((1 + 9 * Math.pow((n - 1) / 99, 1.15)) * 10) / 10; // 1.0 .. 10.0
const tier = (n) => (n <= 10 ? 'starter' : n <= 30 ? 'easy' : n <= 60 ? 'medium' : n <= 85 ? 'hard' : 'expert');
const areaRule = (n) => (n <= 20 ? 'same' : n <= 50 ? 'neighbour' : 'anywhere');
function pickArea(R, n) {
  const a = ids[Math.floor(R() * ids.length)];
  const rule = areaRule(n);
  if (rule === 'same') return { from: a, to: a, rule };
  if (rule === 'neighbour') {
    const list = nbOf[a];
    return { from: a, to: list.length ? list[Math.floor(R() * list.length)] : a, rule };
  }
  let b = ids[Math.floor(R() * ids.length)];
  if (b === a) b = ids[(ids.indexOf(a) + 7) % ids.length];
  return { from: a, to: b, rule };
}
const round = (v, s) => Math.round(v / s) * s;
const stars = (t) => ({ three: Math.round(t * 0.6), two: Math.round(t * 0.8), one: t });
const MISSION_COMMON = {
  difficulty: '1.0 (level 1) to 10.0 (level 100), curve 1 + 9 x ((n-1)/99)^1.15',
  tiers: 'starter 1-10, easy 11-30, medium 31-60, hard 61-85, expert 86-100',
  area: "same township for levels 1-20, a neighbouring township 21-50, anywhere 51-100 (ids from world/index.json; the game may re-pick around the player's home)",
  stars: '3 stars at 60% of the time limit, 2 at 80%, 1 for finishing'
};

function missionFile(id, title, extra, levelFn, seed) {
  const R = rng(seed);
  const levels = [];
  for (let n = 1; n <= 100; n++) levels.push(levelFn(n, curve(n), R));
  writeJson(`missions/${id}.json`, { v: 1, id, title, status: 'data only (no game logic yet)', ...extra, levels });
}

const LICENCE_SKILLS = ['pre-trip inspection', 'moving off', 'stop street', 'robot (traffic light)', 'traffic circle', 'hill start', 'alley dock', 'parallel park', '3-point turn', 'lane change', 'yield to pedestrians', 'freeway on-ramp', 'emergency stop', 'night drive', 'rain drive'];
missionFile(
  'licence',
  'Licence',
  {
    unlock: { required: true, locks: ['uber', 'truck', 'taxi'], note: 'Licence comes first: Uber, Truck and Taxi jobs stay locked until the learner level (10) and the driving test, Code 10 (level 30), are passed. PrDP (level 60) is needed for Taxi, Code 14 (truck test, level 80) for Truck.' },
    rules: {
      ...MISSION_COMMON,
      stages: 'levels 1-10 learner quiz (K53 questions), 11-30 yard skills, 31-60 road drives, 61-100 advanced (PrDP, Code 14 truck test, night/rain, freeway)',
      gates: { learner: 10, driving: 30, prdp: 60, code14: 80 },
      faults: 'max faults allowed drops from 12 to 2',
      reward: 'R50 + R10 per level (+ licence card at gate levels)'
    },
    schema: { n: 'level 1-100', difficulty: '1-10', stage: 'quiz|yard|road|advanced', skill: 'what is tested', questions: 'quiz only', passMark: 'quiz only, %', timeLimitS: 'seconds', distanceM: 'road only', maxFaults: 'int', gate: 'licence earned on pass or null', reward: '{cash, xp}', stars: '{three, two, one} seconds' }
  },
  (n, d, R) => {
    const stage = n <= 10 ? 'quiz' : n <= 30 ? 'yard' : n <= 60 ? 'road' : 'advanced';
    const gate = n === 10 ? 'learner' : n === 30 ? 'driving' : n === 60 ? 'prdp' : n === 80 ? 'code14' : null;
    const skill = stage === 'quiz' ? ['vehicle controls', 'road signs', 'rules of the road'][(n - 1) % 3] : LICENCE_SKILLS[(n * 7 + Math.floor(R() * 3)) % LICENCE_SKILLS.length];
    const lv = { n, difficulty: d, tier: tier(n), stage, skill };
    if (stage === 'quiz') {
      lv.questions = n === 10 ? 64 : 8 + n * 2;
      lv.passMark = n === 10 ? 84 : 70 + n;
      lv.timeLimitS = lv.questions * 30;
    } else {
      lv.distanceM = stage === 'yard' ? 0 : round(800 + (n - 30) * 120, 50);
      lv.timeLimitS = stage === 'yard' ? round(240 - n * 3, 5) : round(lv.distanceM / (8 + d * 0.4) + 60, 5);
      lv.area = stage === 'yard' ? null : pickArea(R, n);
    }
    lv.maxFaults = Math.max(2, Math.round(12 - d));
    lv.gate = gate;
    lv.reward = { cash: 50 + n * 10, xp: 20 + n * 5 };
    lv.stars = stars(lv.timeLimitS);
    return lv;
  },
  101
);

missionFile(
  'uber',
  'Job 1: Uber driver',
  {
    unlock: { requires: ['licence:driving'], note: 'Needs the driving licence (Licence level 30).' },
    rules: {
      ...MISSION_COMMON,
      trip: 'distance 1.2 km (level 1) to ~19 km (level 100)',
      passengers: '1 up to level 20, up to 2 by 50, up to 4 after',
      rating: 'minimum passenger rating rises 3.5 to 4.8 stars',
      timeLimit: 'distance at 7 m/s (L1) to 13 m/s (L100) average + 45 s pickup',
      fare: 'R12 base + R9 per km + R1 per minute, tips up to 20% at 5 stars',
      events: 'from level 15 some trips add a stop; from 40 some passengers are in a hurry (bonus x1.5, tighter time)'
    },
    schema: { n: 'level', difficulty: '1-10', area: '{from, to, rule}', distanceM: 'm', passengers: 'int', stops: 'extra stops', minRating: 'stars', timeLimitS: 's', fare: 'Rand', bonus: 'multiplier', reward: '{cash, xp}', stars: '{three, two, one}' }
  },
  (n, d, R) => {
    const distanceM = round(1200 + Math.pow(n, 1.35) * 35 + R() * 400, 50);
    const passengers = n <= 20 ? 1 : 1 + Math.floor(R() * (n <= 50 ? 2 : 4));
    const stops = n >= 15 && R() < 0.25 + n / 400 ? 1 + (n > 60 && R() < 0.4 ? 1 : 0) : 0;
    const hurry = n >= 40 && R() < 0.3;
    const speed = 7 + (6 * (n - 1)) / 99;
    let timeLimitS = round(distanceM / speed + 45 + stops * 40, 5);
    if (hurry) timeLimitS = round(timeLimitS * 0.85, 5);
    const fare = Math.round(12 + (distanceM / 1000) * 9 + timeLimitS / 60);
    return { n, difficulty: d, tier: tier(n), area: pickArea(R, n), distanceM, passengers, stops, minRating: Math.round((3.5 + (1.3 * (n - 1)) / 99) * 10) / 10, timeLimitS, fare, bonus: hurry ? 1.5 : 1, reward: { cash: Math.round(fare * (hurry ? 1.5 : 1)), xp: 15 + n * 4 }, stars: stars(timeLimitS) };
  },
  202
);

const CARGO = [
  ['groceries', 4, false], ['building sand', 10, false], ['bricks', 12, false], ['furniture', 3, true], ['fuel', 16, false],
  ['sugar cane', 14, false], ['containers', 20, false], ['electronics', 5, true], ['cool drinks', 8, true], ['steel', 18, false]
];
missionFile(
  'truck',
  'Job 2: Truck driver',
  {
    unlock: { requires: ['licence:code14', 'uber:20'], note: 'Needs Code 14 (truck test, Licence level 80) and Uber level 20.' },
    rules: {
      ...MISSION_COMMON,
      trip: 'distance 3 km (level 1) to ~42 km (level 100), often from the harbour (bayhead) or industrial areas',
      cargo: 'mass = 2 t + cargo base x level/100 (+0-2 t), about 2 t to 24 t, capped at 30 t; fragile loads lose pay per bump',
      trailer: 'rigid truck to level 30, semi-trailer 31-70, interlink 71-100',
      timeLimit: 'distance at 6 m/s (L1) to 10 m/s (L100) average + 90 s loading',
      pay: 'R150 + R14 per km + R20 per tonne; fragile x1.3; -5% per bump on fragile loads'
    },
    schema: { n: 'level', difficulty: '1-10', area: '{from, to, rule}', distanceM: 'm', cargo: 'string', massT: 'tonnes', fragile: 'bool', trailer: 'rigid|semi|interlink', timeLimitS: 's', maxBumps: 'int', reward: '{cash, xp}', stars: '{three, two, one}' }
  },
  (n, d, R) => {
    const distanceM = round(3000 + Math.pow(n, 1.4) * 60 + R() * 800, 100);
    const [cargo, baseT, fragile] = CARGO[Math.floor(R() * CARGO.length)];
    const massT = Math.min(30, Math.round((2 + baseT * (n / 100) + R() * 2) * 10) / 10);
    const trailer = n <= 30 ? 'rigid' : n <= 70 ? 'semi' : 'interlink';
    const area = pickArea(R, n);
    if (n > 20 && R() < 0.4) area.from = R() < 0.6 ? 'bayhead' : 'mobeni';
    const timeLimitS = round(distanceM / (6 + (4 * (n - 1)) / 99) + 90, 5);
    const cash = Math.round((150 + (distanceM / 1000) * 14 + massT * 20) * (fragile ? 1.3 : 1));
    return { n, difficulty: d, tier: tier(n), area, distanceM, cargo, massT, fragile, trailer, timeLimitS, maxBumps: Math.max(0, Math.round(6 - d / 2)), reward: { cash, xp: 25 + n * 6 }, stars: stars(timeLimitS) };
  },
  303
);

const RANKS = ['Durban station', 'Berea Road', 'Warwick', 'Umlazi Mega City', 'KwaMashu', 'Chatsworth Centre', 'Pinetown', 'Isipingo', 'Phoenix Plaza', 'Clermont', 'Lamontville', 'Bridge City'];
missionFile(
  'taxi',
  'Job 3: Minibus taxi driver',
  {
    unlock: { requires: ['licence:prdp', 'uber:10'], note: 'Needs a PrDP (Licence level 60) and Uber level 10. Uses the Quantum.' },
    rules: {
      ...MISSION_COMMON,
      seats: 'Quantum: 15 passengers; load target grows 4 to 15',
      stops: 'drop-off stops 1 to 8',
      fare: 'R18 (short local) to R32 (long route) per passenger, paid in coins/notes forward to the front',
      timeLimit: 'route at 7 m/s (L1) to 12 m/s (L100) + 15 s per stop',
      target: 'daily-target style: pay the owner R700 + R3 per level, keep the rest (shown, not enforced yet)'
    },
    schema: { n: 'level', difficulty: '1-10', area: '{from, to, rule}', rank: 'start rank', distanceM: 'm', passengers: 'int', stops: 'int', farePerPassenger: 'Rand', timeLimitS: 's', ownerTarget: 'Rand', reward: '{cash, xp}', stars: '{three, two, one}' }
  },
  (n, d, R) => {
    const distanceM = round(2000 + Math.pow(n, 1.3) * 50 + R() * 600, 50);
    const passengers = Math.min(15, 4 + Math.floor((11 * n) / 100 + R() * 2));
    const stops = Math.min(8, 1 + Math.floor(n / 14 + R() * 1.5));
    const farePerPassenger = Math.min(32, 18 + Math.round((distanceM / 1000) * 0.9));
    const timeLimitS = round(distanceM / (7 + (5 * (n - 1)) / 99) + stops * 15, 5);
    return { n, difficulty: d, tier: tier(n), area: pickArea(R, n), rank: RANKS[Math.floor(R() * RANKS.length)], distanceM, passengers, stops, farePerPassenger, timeLimitS, ownerTarget: 700 + n * 3, reward: { cash: passengers * farePerPassenger, xp: 20 + n * 5 }, stars: stars(timeLimitS) };
  },
  404
);

const TESTS = ['slalom', 'braking', 'top speed', 'drift', 'time trial', 'parking precision', 'figure eight', 'hill climb', 'reverse course', 'cone dodge'];
missionFile(
  'testing',
  'Testing Ground',
  {
    unlock: { requires: [], note: 'Always open: no licence needed (closed private ground).' },
    rules: {
      ...MISSION_COMMON,
      area: 'the Testing Ground only (no township)',
      challenges: TESTS.join(', ') + ' (one per level, rotating)',
      targets: 'target time shrinks / target speed grows with difficulty',
      reward: 'R30 + R6 per level; every 10th level gives a tune part'
    },
    schema: { n: 'level', difficulty: '1-10', challenge: 'string', cones: 'int', targetTimeS: 's (time challenges)', targetSpeedKmh: 'km/h (speed challenges)', precisionM: 'm (parking)', reward: '{cash, xp, part}' }
  },
  (n, d) => {
    const challenge = TESTS[(n - 1) % TESTS.length];
    const lv = { n, difficulty: d, tier: tier(n), challenge, cones: 6 + Math.floor(n / 4) };
    if (challenge === 'top speed') lv.targetSpeedKmh = 80 + Math.round(d * 12);
    else if (challenge === 'braking') lv.targetStopM = Math.max(8, Math.round(30 - d * 2));
    else if (challenge === 'parking precision') lv.precisionM = Math.round((1.2 - d * 0.1) * 100) / 100;
    else if (challenge === 'drift') lv.targetDriftS = Math.round(3 + d * 1.5);
    else lv.targetTimeS = Math.round(70 - d * 3.5);
    lv.reward = { cash: 30 + n * 6, xp: 10 + n * 3, part: n % 10 === 0 ? ['tyres', 'brakes', 'suspension', 'exhaust', 'ecu', 'turbo', 'gearbox', 'weight', 'intake', 'nitrous'][n / 10 - 1] : null };
    return lv;
  },
  505
);

// ------------------------------------------------------------------ daily rewards
const days = [];
for (let d = 1; d <= 30; d++) {
  const big = d % 7 === 0;
  const reward = d === 30 ? { cash: 5000, item: 'paint: gold' } : big ? { cash: 500 * (d / 7), item: ['rims: steelies', 'tyres: sport', 'paint: pearl white', 'tune: stage 1'][d / 7 - 1] } : { cash: 100 + d * 20, item: null };
  days.push({ day: d, ...reward, xp: 25 + d * 5 });
}
writeJson('rewards/daily.json', {
  v: 1,
  status: 'data only (no game logic yet)',
  rules: {
    cycle: '30 days, then starts again at day 1',
    claim: 'one claim per calendar day on the phone clock (Africa/Johannesburg in SA)',
    streak: 'missing a full day sends the streak back to day 1; claiming late the same day is fine',
    bigDays: 'every 7th day gives an item; day 30 gives the jackpot'
  },
  schema: { day: '1-30', cash: 'Rand', item: 'string or null', xp: 'int' },
  days
});

// ------------------------------------------------------------------ report
let total = 0;
for (const [, n] of written) total += n;
const tw = written.filter(([f]) => f.startsWith('townships/'));
console.log(`townships: ${tw.length}, biggest ${Math.max(...tw.map((x) => x[1]))} B, smallest ${Math.min(...tw.map((x) => x[1]))} B`);
console.log(`places: ${placeList.length} (${JSON.stringify(byType)})`);
console.log(`cars: ${cars.length}`);
console.log(`files: ${written.length}, total ${(total / 1024 / 1024).toFixed(2)} MB`);
