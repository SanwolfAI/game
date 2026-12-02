// Township sections for the HUD badge: "KwaMashu · K Section".
//
// OpenStreetMap has no section data for Durban's townships, so the outlines
// come from the Census 2011 sub-places (Statistics South Africa), fetched once
// by scripts/fetch-sections.py into src/data/sections.json:
//   { sections: [{ n: 'K Section', t: 'KwaMashu', c: [lon, lat], p: [[[lon, lat], ...]] }] }
//
// Lookup is cheap: outlines are converted to game metres once and put in a
// 250 m grid; a query tests only the few outlines whose box covers its cell.
// The HUD asks about twice a second, never per frame. No THREE here, so
// scripts/check-names.mjs can test it in node.
import { toXZ } from './geo.js';

const CELL = 250;
let SECTIONS = [];
const GRID = new Map();

const key = (gx, gz) => gx * 100000 + gz;

export function configureSections(doc) {
  SECTIONS = [];
  GRID.clear();
  const list = doc && Array.isArray(doc.sections) ? doc.sections : [];
  for (const s of list) {
    if (!s || !s.n || !Array.isArray(s.p)) continue;
    const rings = [];
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const ring of s.p) {
      if (!Array.isArray(ring) || ring.length < 3) continue;
      const a = new Float32Array(ring.length * 2);
      for (let i = 0; i < ring.length; i++) {
        const [x, z] = toXZ(ring[i][0], ring[i][1]);
        a[i * 2] = x;
        a[i * 2 + 1] = z;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      rings.push(a);
    }
    if (!rings.length) continue;
    const sec = { name: s.n, town: s.t || '', label: s.t ? `${s.t} · ${s.n}` : s.n, rings, minX, minZ, maxX, maxZ };
    const idx = SECTIONS.length;
    SECTIONS.push(sec);
    for (let gz = Math.floor(minZ / CELL); gz <= Math.floor(maxZ / CELL); gz++) {
      for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx++) {
        const k = key(gx, gz);
        let l = GRID.get(k);
        if (!l) GRID.set(k, (l = []));
        l.push(idx);
      }
    }
  }
  return SECTIONS.length;
}

function inRing(x, z, a) {
  let inside = false;
  const n = a.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = a[i * 2];
    const zi = a[i * 2 + 1];
    const xj = a[j * 2];
    const zj = a[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// The section at game x/z, or null: { name: 'K Section', town: 'KwaMashu', label: 'KwaMashu · K Section' }
export function sectionAt(x, z) {
  const l = GRID.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!l) return null;
  for (const i of l) {
    const s = SECTIONS[i];
    if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
    for (const r of s.rings) if (inRing(x, z, r)) return s;
  }
  return null;
}

export function sectionCount() {
  return SECTIONS.length;
}
