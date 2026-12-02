// Which way each exit of a junction goes, seen from the car: left / ahead /
// right. Used by the HUD "next road" hint (src/ui/hud.js) and the street name
// signs (src/world/streetSigns.js). Pure maths, no THREE, so
// scripts/check-names.mjs tests it in node.
//
// Game axes: +X east, +Z south (north is -Z), Y up. A heading (hx, hz) is the
// direction the car drives; an exit (dx, dz) points AWAY from the junction.
// The signed turn angle is atan2(cross, dot) with cross = hz*dx - hx*dz,
// which is positive for a LEFT turn (heading north (0,-1), exit west (-1,0):
// cross = 1).

export const AHEAD_DEG = 35; // within +-35 degrees of straight on = ahead
export const UTURN_DEG = 155; // sharper than this = back the way you came

// Roads that are never named in the hint, even when OSM gives them a name
// (driveways, parking aisles, footpaths).
const MINOR = { service: 1, track: 1, path: 1, footway: 1, cycleway: 1, pedestrian: 1, steps: 1, bridleway: 1 };

export function turnAngle(hx, hz, dx, dz) {
  return Math.atan2(hz * dx - hx * dz, hx * dx + hz * dz);
}

// exits: [{ dx, dz, name, old, cls }] (the arm you arrive on left out).
// Returns { left: [...], ahead: [...], right: [...] }, each a list of
// { name, old, deg } with one entry per distinct name, ordered from the
// left-most exit to the right-most.
// Unnamed exits are skipped (nothing to show), and so are U-turn arms.
// Y junctions and odd 5-way corners: only the exit nearest straight-on stays
// "ahead"; any other exit inside the ahead cone moves to left or right by the
// side it bends to.
export function classifyExits(hx, hz, exits) {
  const hl = Math.hypot(hx, hz) || 1;
  hx /= hl;
  hz /= hl;
  const list = [];
  for (const e of exits || []) {
    if (!e) continue;
    const name = (e.name || '').trim();
    if (!name || MINOR[e.cls]) continue; // unnamed exits and service roads / paths
    const deg = (turnAngle(hx, hz, e.dx, e.dz) * 180) / Math.PI;
    if (Math.abs(deg) > UTURN_DEG) continue;
    list.push({ name, old: e.old || '', deg });
  }
  // the one nearest straight-on keeps "ahead"
  let aheadItem = null;
  for (const it of list) {
    if (Math.abs(it.deg) <= AHEAD_DEG && (!aheadItem || Math.abs(it.deg) < Math.abs(aheadItem.deg))) aheadItem = it;
  }
  const out = { left: [], ahead: [], right: [] };
  const seen = { left: new Set(), ahead: new Set(), right: new Set() };
  list.sort((a, b) => b.deg - a.deg); // left-most first
  for (const it of list) {
    const dir = it === aheadItem ? 'ahead' : it.deg > 0 ? 'left' : 'right';
    const k = normName(it.name);
    if (seen[dir].has(k)) continue;
    seen[dir].add(k);
    out[dir].push(it);
  }
  return out;
}

// The hint as parts for the HUD, in display order:
//   [{ dir: 'both'|'left'|'ahead'|'right', name, old }]
// "ahead" only when the road ahead has a different name from the one you are
// on; left and right that are the same road collapse into one 'both' part.
export function hintParts(cls, currentName = '') {
  const cur = normName(currentName);
  const parts = [];
  const L = cls.left;
  const R = cls.right;
  const sameLR = L.length === 1 && R.length === 1 && normName(L[0].name) === normName(R[0].name);
  if (sameLR) parts.push({ dir: 'both', name: L[0].name, old: L[0].old || R[0].old });
  else for (const e of L) parts.push({ dir: 'left', name: e.name, old: e.old });
  for (const e of cls.ahead) if (normName(e.name) !== cur) parts.push({ dir: 'ahead', name: e.name, old: e.old });
  if (!sameLR) for (const e of R) parts.push({ dir: 'right', name: e.name, old: e.old });
  return parts;
}

export function normName(s) {
  return String(s || '').toLowerCase().replace(/\bdoctor\b/g, 'dr').replace(/[^a-z0-9]/g, '');
}

// Badge / sign spelling: OSM writes "Doctor Pixley Kaseme Street"; signs and
// people say "Dr".
export function displayName(s) {
  return String(s || '').replace(/\bDoctor\b/g, 'Dr').trim();
}

// Short form for the one-line hint: "Joe Slovo St (Field St)".
const SHORT = [
  [/\bStreet\b/g, 'St'],
  [/\bRoad\b/g, 'Rd'],
  [/\bAvenue\b/g, 'Ave'],
  [/\bDrive\b/g, 'Dr'],
  [/\bHighway\b/g, 'Hwy'],
  [/\bPlace\b/g, 'Pl'],
  [/\bCrescent\b/g, 'Cres'],
  [/\bParade\b/g, 'Pde'],
  [/\bLane\b/g, 'Ln'],
  [/\bDoctor\b/g, 'Dr']
];
export function shortName(s) {
  let t = String(s || '');
  for (const [re, r] of SHORT) t = t.replace(re, r);
  return t.trim();
}
