import * as THREE from '../../vendor/three/three.module.js';

// Moving parts cut at load time out of car models whose wheels and doors are
// baked into one mesh (the HiAce Quantum taxi, the TRELLIS.2 police Polo and
// Hilux). The GLB files on disk are never changed: the cut happens on the
// geometry in memory, in vehicle space (metres, nose toward +Z, wheels on
// y = 0, +X = the car's left / kerb side).
//
//  - wheels: found from the tyre contact patches (the only vertices on the
//    ground), radius fitted to the tyre outline; the triangles inside each
//    tyre cylinder leave the body and become a wheel that can spin and steer.
//  - sliding door: the side skin inside a door rectangle is copied (same
//    texture coordinates, so it looks exactly like the painted door) to make
//    a door panel that slides back; the same patch in a dark material covers
//    the doorway while it is open.

function nonIndexed(geo) {
  return geo.index ? geo.toNonIndexed() : geo;
}

// Four wheels from the tyre contact patches: [{ sx, sz, x (outer face), xi
// (inner face), z, r }] or null when the model does not look like a car on
// four wheels standing on y = 0.
export function findWheels(geometry) {
  const p = geometry.attributes.position;
  const quads = [];
  for (let sx = 1; sx >= -1; sx -= 2) {
    for (let sz = 1; sz >= -1; sz -= 2) {
      let zMin = Infinity;
      let zMax = -Infinity;
      let xo = 0;
      let xi = Infinity;
      let n = 0;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        if (y > 0.03) continue;
        const x = p.getX(i) * sx;
        const z = p.getZ(i) * sz;
        if (x <= 0.2 || z <= 0.3) continue;
        n++;
        if (z < zMin) zMin = z;
        if (z > zMax) zMax = z;
        if (x > xo) xo = x;
        if (x < xi) xi = x;
      }
      if (n < 3 || zMax - zMin > 0.5 || xo - xi < 0.08) return null;
      const zc = ((zMin + zMax) / 2) * sz;
      // radius: the circle (centre r above the ground) the most tyre-side
      // vertices lie on
      const bz = [];
      const by = [];
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        const dz = p.getZ(i) - zc;
        if (p.getX(i) * sx < xi - 0.05 || y > 1.05 || dz > 0.55 || dz < -0.55) continue;
        bz.push(dz);
        by.push(y);
      }
      let best = 0;
      let bestN = -1;
      for (let r = 0.22; r <= 0.5; r += 0.005) {
        let c = 0;
        for (let i = 0; i < bz.length; i++) {
          const d = Math.hypot(bz[i], by[i] - r);
          if (Math.abs(d - r) < 0.015) c++;
        }
        if (c > bestN) {
          bestN = c;
          best = r;
        }
      }
      quads.push({ sx, sz, x: xo * sx, xi: xi * sx, z: zc, r: best });
    }
  }
  return quads;
}

// Split the wheels out of `geometry` (any BufferGeometry with position, and
// normal / uv when present). Returns { body, wheels: [{ geometry (in place),
// sx, sz, x, z, r }], unit, layout } or null. `unit` is the left front wheel
// re-centred on its axle and scaled to radius 1 (outer face toward +x), for
// instanced traffic wheels; layout = { track, base, mid, r } as traffic.js
// places wheels.
export function splitWheels(geometry) {
  const geo = nonIndexed(geometry);
  const found = findWheels(geo);
  if (!found) return null;
  const p = geo.attributes.position;
  const names = Object.keys(geo.attributes);
  const tri = p.count / 3;
  const owner = new Int8Array(tri).fill(-1);
  for (let t = 0; t < tri; t++) {
    for (let w = 0; w < found.length; w++) {
      const W = found[w];
      let inside = true;
      for (let k = 0; k < 3 && inside; k++) {
        const i = t * 3 + k;
        const x = p.getX(i) * W.sx;
        if (x < Math.abs(W.xi) - 0.06 || x > Math.abs(W.x) + 0.04) inside = false;
        else if (Math.hypot(p.getZ(i) - W.z, p.getY(i) - W.r) > W.r * 1.02) inside = false;
      }
      if (inside) {
        owner[t] = w;
        break;
      }
    }
  }
  const pick = (w) => {
    let n = 0;
    for (let t = 0; t < tri; t++) if (owner[t] === w) n++;
    const g = new THREE.BufferGeometry();
    for (const name of names) {
      const a = geo.attributes[name];
      const s = a.itemSize;
      const out = new Float32Array(n * 3 * s);
      let o = 0;
      for (let t = 0; t < tri; t++) {
        if (owner[t] !== w) continue;
        for (let k = 0; k < 3; k++) for (let c = 0; c < s; c++) out[o++] = a.getComponent(t * 3 + k, c);
      }
      g.setAttribute(name, new THREE.BufferAttribute(out, s));
    }
    return { g, n };
  };
  const wheels = [];
  for (let w = 0; w < found.length; w++) {
    const { g, n } = pick(w);
    if (n < 4) return null; // a contact patch without a tyre: not a wheel
    wheels.push({ geometry: g, ...found[w] });
  }
  const body = pick(-1).g;
  const fl = wheels.find((w) => w.sx > 0 && w.sz > 0) || wheels[0];
  const unit = fl.geometry.clone();
  unit.translate(-(fl.x + fl.xi) / 2, -fl.r, -fl.z);
  unit.scale(1 / fl.r, 1 / fl.r, 1 / fl.r);
  unit.computeBoundingSphere();
  const r = wheels.reduce((s, w) => s + w.r, 0) / wheels.length;
  const zF = wheels.filter((w) => w.sz > 0).reduce((s, w) => s + w.z, 0) / 2;
  const zR = wheels.filter((w) => w.sz < 0).reduce((s, w) => s + w.z, 0) / 2;
  const track = wheels.reduce((s, w) => s + Math.abs((w.x + w.xi) / 2), 0) / wheels.length;
  // traffic.js puts the wheel origin at the axle and scales by r; the unit
  // wheel above has its centre at its middle across, so `track` is the middle
  return { body, wheels, unit, layout: { track, base: (zF - zR) / 2, r, mid: (zF + zR) / 2 } };
}

// --------------------------------------------------------------- side panels
// Sutherland-Hodgman clip of one triangle (vertex records = flat arrays of
// every attribute) against an axis plane: keep where v[axis] * s >= lim * s.
function clipPoly(poly, axis, lim, s) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = (a[axis] - lim) * s;
    const db = (b[axis] - lim) * s;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      out.push(a.map((v, k) => v + (b[k] - v) * t));
    }
  }
  return out;
}

// The outside skin of one side of the car inside a rectangle (z0..z1 along,
// y0..y1 up), cut exactly at the rectangle edges. side = +1 for +X (left).
export function cutSidePanel(geometry, side, z0, z1, y0, y1) {
  const geo = nonIndexed(geometry);
  const p = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const tri = p.count / 3;
  const pos = [];
  const nor = [];
  const uvs = [];
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const fn = new THREE.Vector3();
  for (let t = 0; t < tri; t++) {
    const i = t * 3;
    va.fromBufferAttribute(p, i);
    vb.fromBufferAttribute(p, i + 1);
    vc.fromBufferAttribute(p, i + 2);
    fn.subVectors(vc, vb).cross(vb.clone().sub(va)).normalize();
    // facing outward on this side, and out at the skin (not the far side)
    if (Math.abs(fn.x) < 0.55) continue;
    if (Math.min(va.x * side, vb.x * side, vc.x * side) < 0.4) continue;
    if (Math.max(va.z, vb.z, vc.z) < z0 || Math.min(va.z, vb.z, vc.z) > z1) continue;
    if (Math.max(va.y, vb.y, vc.y) < y0 || Math.min(va.y, vb.y, vc.y) > y1) continue;
    let poly = [];
    for (let k = 0; k < 3; k++) {
      const j = i + k;
      const rec = [p.getX(j), p.getY(j), p.getZ(j)];
      if (nrm) rec.push(nrm.getX(j), nrm.getY(j), nrm.getZ(j));
      else rec.push(side, 0, 0);
      if (uv) rec.push(uv.getX(j), uv.getY(j));
      else rec.push(0, 0);
      poly.push(rec);
    }
    poly = clipPoly(poly, 2, z0, 1);
    poly = clipPoly(poly, 2, z1, -1);
    poly = clipPoly(poly, 1, y0, 1);
    poly = clipPoly(poly, 1, y1, -1);
    for (let k = 1; k + 1 < poly.length; k++) {
      for (const v of [poly[0], poly[k], poly[k + 1]]) {
        pos.push(v[0], v[1], v[2]);
        nor.push(v[3], v[4], v[5]);
        uvs.push(v[6], v[7]);
      }
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeBoundingSphere();
  return g;
}

// HiAce (Quantum) sliding door on the kerb (+X) side, measured off the model
// (normalised to 4.9 m): door seams at z = -0.70 .. +0.70, sill to roof line.
export const HIACE_DOOR = { side: 1, z0: -0.7, z1: 0.7, y0: 0.3, y1: 1.92, out: 0.09, back: 0.8 };

let holeMat = null;
// The dark doorway shown while the door is open (one shared material).
export function doorwayMaterial() {
  if (!holeMat) {
    holeMat = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    holeMat.name = 'doorway';
  }
  return holeMat;
}

// open (0..1) -> [out, back] offset of the sliding door: first it steps out
// from the body, then it runs back along the side.
export function slideOffset(open, spec, out) {
  const o = open < 0 ? 0 : open > 1 ? 1 : open;
  const e = (t) => t * t * (3 - 2 * t); // ease in and out
  out[0] = spec.out * e(Math.min(1, o / 0.25)) * spec.side;
  out[1] = -spec.back * e(Math.max(0, (o - 0.25) / 0.75));
  return out;
}

// Add a sliding door rig to a model root (Object3D in vehicle space): the
// door panel (body material) and the doorway patch, found again by name.
// root.userData.slideDoor holds its state (plain numbers, so clone() copies
// it); animateSlideDoor() moves it.
export function addSlideDoor(root, material, geometry, spec = HIACE_DOOR) {
  const panel = cutSidePanel(geometry, spec.side, spec.z0, spec.z1, spec.y0, spec.y1);
  if (!panel) return false;
  const door = new THREE.Mesh(panel, material);
  door.name = 'slideDoorPanel';
  const hole = new THREE.Mesh(panel, doorwayMaterial());
  hole.name = 'slideDoorHole';
  door.visible = hole.visible = false;
  root.add(hole);
  root.add(door);
  root.userData.slideDoor = { open: 0, target: 0, holdT: 0, out: spec.out, back: spec.back, side: spec.side };
  return true;
}

const rigs = new WeakMap();
function rigOf(root) {
  let r = rigs.get(root);
  if (!r) {
    r = { door: null, hole: null };
    for (const o of root.children) {
      if (o.name === 'slideDoorPanel') r.door = o;
      else if (o.name === 'slideDoorHole') r.hole = o;
    }
    rigs.set(root, r);
  }
  return r;
}

const _off = [0, 0];
// Per frame: ease the door toward its target (about 0.9 s for a full slide).
// holdT > 0: stay open that long, then close by itself.
export function animateSlideDoor(root, dt) {
  const s = root && root.userData.slideDoor;
  if (!s) return;
  if (s.holdT > 0) {
    s.holdT -= dt;
    if (s.holdT <= 0) s.target = 0;
  }
  const d = s.target - s.open;
  // (lands exactly on the target: a float crumb left 'open' would hold a
  // hailed taxi at the kerb for ever, taxiRide.js waits for open === 0)
  if (Math.abs(d) <= dt / 0.9 || Math.abs(d) < 1e-4) s.open = s.target;
  else s.open += Math.sign(d) * (dt / 0.9);
  const r = rigOf(root);
  if (!r.door) return;
  const vis = s.open > 0.01;
  r.door.visible = r.hole.visible = vis;
  if (vis) {
    slideOffset(s.open, s, _off);
    r.door.position.set(_off[0], 0, _off[1]);
  }
}

// Open the sliding door (hold: seconds before it closes again by itself;
// 0 = stay open until closeSlideDoor).
export function openSlideDoor(root, hold = 0) {
  const s = root && root.userData.slideDoor;
  if (!s) return false;
  s.target = 1;
  s.holdT = hold;
  return true;
}

export function closeSlideDoor(root) {
  const s = root && root.userData.slideDoor;
  if (!s) return;
  s.target = 0;
  s.holdT = 0;
}

// 0 = shut, 1 = fully open; -1 = this model has no sliding door
export function slideDoorOpen(root) {
  const s = root && root.userData.slideDoor;
  return s ? s.open : -1;
}
