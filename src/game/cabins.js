import * as THREE from '../../vendor/three/three.module.js';
import { slab, across, Baker, cabinMaterial, shinyMaterial, canvasTex, LiveScreen, drawDial, addNeedle, buildWheel, addHands, glowFace, tubeMatrix, dashWarp, bonnetGeo, bonnetMaterial } from './cabinKit.js';
import { gearLabel } from './drive.js';

// Driver-view cabins for the Polo Vivo, the Toyota Quantum taxi and the
// Toyota Hilux bakkie (the E30 "gusheshe" lives in cockpit.js). Owner,
// 30 Nov 2026: the old inside "feels cartoon"; he wants "something like this
// but different depending on car" (a sim cockpit with a big gear digit, and a
// modern car with glowing blue gauges and a centre screen with the map).
//  - Polo Vivo: modern cabin, blue-lit dials, a centre display with a big
//    gear digit, and a touchscreen showing the live map and your GPS route.
//  - Quantum: a working taxi cab, high and upright: big flat dash, Toyota
//    white-on-black dials, the engine hump with a coin tray between the
//    seats, a route card on the dash, fluffy dash mat and an air freshener.
//  - Hilux: utilitarian bakkie: hard grey plastics, rubber mats, chunky
//    wheel, plain dials with a small display, 4x4 lever, grab handle.
// South African right-hand drive: the driver sits on the right (x < 0).
// Vehicle space: front = +Z, left = +X, y up from the road, metres.
// Everything is baked into a few meshes (cabinKit.js Baker): about 12-16
// draw calls and 6-9k triangles a cabin. Built only when first shown.

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function mats(fabric, floor) {
  return {
    plastic: cabinMaterial('grain', 4.5),
    leather: cabinMaterial('grain', 9),
    cloth: cabinMaterial(fabric, 3.2),
    floor: cabinMaterial(floor, floor === 'rubber' ? 1.4 : 3),
    metal: shinyMaterial(70)
  };
}

// The shell every cabin shares: A-pillars and windscreen header, headliner,
// sun visors, doors with cards, armrests, pulls and speakers, B-pillars,
// window frames, floor, pedals, seats and the steering column shroud.
// S: { D, HW, BELT, ROOF, WS: { by, bz, ty, tz, bw, tw }, BP, back, floor,
//      dashZ, seatZ, col: {...} }
function shell(B, M, S) {
  const { D, HW, BELT, ROOF, WS, BP, floor, col } = S;
  // ---- A-pillars (tapered, trimmed) and the dark ceramic band beside them
  for (const s of [-1, 1]) {
    const a = V(s * (WS.bw - 0.03), WS.by + 0.01, WS.bz - 0.02);
    const b = V(s * (WS.tw - 0.03), WS.ty - 0.01, WS.tz + 0.02);
    const { m, len } = tubeMatrix(a, b);
    // thin (30 Nov: they hid the cars at junctions)
    const pg = new THREE.CylinderGeometry(0.03, 0.034, len, 8, 1);
    pg.scale(1.05, 1, 0.6);
    B.addM(M.plastic, pg, col.pillar, m);
    const a2 = V(s * (WS.bw - 0.085), WS.by + 0.02, WS.bz - 0.01);
    const b2 = V(s * (WS.tw - 0.08), WS.ty - 0.02, WS.tz + 0.02);
    const t2 = tubeMatrix(a2, b2);
    const fg = new THREE.CylinderGeometry(0.01, 0.01, t2.len, 6);
    fg.scale(1, 1, 0.3);
    B.addM(M.plastic, fg, 0x0c0c0d, t2.m);
  }
  // ---- header rail, headliner and side rails
  const lineLen = WS.tz - S.back;
  B.add(M.cloth, slab(WS.tw * 2 + 0.04, 0.07, 0.13, 0.03, 0.015), col.liner, 0, WS.ty + 0.005, WS.tz - 0.03);
  B.add(M.cloth, slab(HW * 2 - 0.02, 0.035, lineLen, 0.03, 0.012), col.liner, 0, ROOF + 0.025, S.back + lineLen / 2);
  for (const s of [-1, 1]) B.add(M.cloth, slab(0.09, 0.07, lineLen, 0.025, 0.012), col.liner, s * (HW - 0.03), ROOF - 0.01, S.back + lineLen / 2);
  // sun visors folded up, a vanity clip each
  for (const s of [-1, 1]) {
    B.add(M.cloth, slab(0.38, 0.024, 0.17, 0.03, 0.01), col.liner, s * 0.36, ROOF - 0.006, WS.tz - 0.14, 0.12);
    B.add(M.plastic, slab(0.03, 0.02, 0.03, 0.008, 0.004), col.trimDark, s * 0.17, ROOF - 0.01, WS.tz - 0.08);
  }
  // rear-view mirror stem (the glass is mirrors.js)
  B.add(M.plastic, slab(0.05, 0.045, 0.035, 0.012, 0.006), 0x121214, 0, WS.ty - 0.03, WS.tz + 0.0);
  // interior light
  B.add(M.metal, slab(0.13, 0.014, 0.07, 0.02, 0.004), 0xb9bdc2, 0, ROOF + 0.003, (WS.tz + S.back) * 0.5 + 0.2);

  // ---- doors (front pair; the rear of the cabin is per car)
  for (const s of [-1, 1]) {
    const x = s * HW;
    const zf = S.doorFront;
    const zb = BP + 0.03;
    // door card: one profiled panel, thicker at the armrest line
    const card = [[zf, floor + 0.06], [zf + 0.01, BELT - 0.06], [zf - 0.02, BELT - 0.005], [zb, BELT - 0.005], [zb, floor + 0.06]];
    B.add(M.plastic, across(card, 0.05, 0, 0.012), col.door, x + s * 0.005, 0, 0);
    // fabric insert, armrest with pull pocket, sill cap, handle, speaker
    const ins = [[zf - 0.08, BELT - 0.27], [zf - 0.06, BELT - 0.1], [zb + 0.06, BELT - 0.1], [zb + 0.06, BELT - 0.27]];
    B.add(M.cloth, across(ins, 0.02, 0, 0.008, 0), col.insert, x - s * 0.026, 0, 0);
    const armY = BELT - 0.31;
    B.add(M.plastic, slab(0.085, 0.06, (zf - zb) * 0.55, 0.025, 0.014), col.trimDark, x - s * 0.05, armY, zb + (zf - zb) * 0.38);
    B.add(M.plastic, slab(0.03, 0.035, 0.16, 0.012, 0.006), col.trimDark, x - s * 0.08, armY + 0.05, zb + (zf - zb) * 0.55);
    B.add(M.plastic, slab(0.07, 0.04, zf - zb + 0.06, 0.018, 0.01), col.sill, x - s * 0.012, BELT, (zf + zb) / 2);
    B.add(M.metal, slab(0.014, 0.025, 0.1, 0.008, 0.003), col.chrome, x - s * 0.03, BELT - 0.13, zf - 0.17);
    B.add(M.plastic, new THREE.CylinderGeometry(0.062, 0.066, 0.014, 12), 0x16171a, x - s * 0.03, floor + 0.2, zf - 0.16, 0, 0, Math.PI / 2);
    B.add(M.metal, new THREE.TorusGeometry(0.05, 0.003, 3, 16), 0x3a3d42, x - s * 0.038, floor + 0.2, zf - 0.16, 0, Math.PI / 2, 0);
    // B-pillar trim and the rubber window frame
    B.add(M.plastic, slab(0.07, ROOF - BELT + 0.02, 0.12, 0.03, 0.012), col.pillar, x - s * 0.01, (ROOF + BELT) / 2, BP);
    B.add(M.plastic, slab(0.025, 0.025, WS.tz - BP + 0.25, 0.008, 0.004), 0x111113, x + s * 0.012, ROOF - 0.025, (WS.tz + BP) / 2 + 0.1);
  }
  // ---- floor and pedals
  B.add(M.floor, slab(HW * 2, 0.03, S.dashZ - S.back + 0.4, 0.02, 0.01), col.floor, 0, floor, (S.dashZ + S.back) / 2 + 0.1);
  for (const [px, w] of [[-0.13, 0.05], [0.0, 0.07], [0.12, 0.07]]) B.add(M.metal, slab(w, 0.085, 0.016, 0.01, 0.004), 0x55585e, D + px, floor + 0.14, S.dashZ - 0.08, -0.45);
  B.add(M.plastic, slab(0.16, 0.06, 0.02, 0.01, 0.004), 0x1c1d20, D + 0.12, floor + 0.075, S.dashZ - 0.11, -0.2);
  // ---- seats
  seat(B, M, S, -D, S.seatZ);
  seat(B, M, S, D, S.seatZ, true);
}

function seat(B, M, S, x, z, driver = false) {
  const { floor, col } = S;
  const h = S.seatH;
  if (driver) {
    // the driver's own seat is only ever seen in the rear-view mirror
    B.add(M.cloth, slab(0.46, 0.11, 0.48, 0.05, 0.03), col.seat, x, h, z);
    B.add(M.cloth, slab(0.5, 0.62, 0.13, 0.05, 0.03), col.seat, x, h + 0.36, z - 0.3, -0.16);
    B.add(M.plastic, slab(0.26, 0.17, 0.1, 0.05, 0.03), col.bolster, x, h + 0.78, z - 0.4, -0.08);
    return;
  }
  // cushion with raised side bolsters, fabric centre
  B.add(M.cloth, slab(0.46, 0.11, 0.48, 0.05, 0.03), col.seat, x, h, z);
  for (const s of [-1, 1]) B.add(M.plastic, slab(0.07, 0.12, 0.5, 0.035, 0.025), col.bolster, x + s * 0.235, h + 0.03, z);
  B.add(M.plastic, slab(0.5, 0.06, 0.1, 0.03, 0.02), col.bolster, x, h - 0.02, z + 0.23, 0.25);
  // backrest
  const back = z - 0.3;
  B.add(M.cloth, slab(0.44, 0.6, 0.11, 0.05, 0.03), col.seat, x, h + 0.36, back, -0.16);
  for (const s of [-1, 1]) B.add(M.plastic, slab(0.08, 0.56, 0.15, 0.04, 0.025), col.bolster, x + s * 0.23, h + 0.35, back + 0.01, -0.16);
  // headrest on two posts
  B.add(M.plastic, slab(0.26, 0.17, 0.1, 0.05, 0.03), col.bolster, x, h + 0.78, back - 0.1, -0.08);
  for (const s of [-1, 1]) B.add(M.metal, new THREE.CylinderGeometry(0.0055, 0.0055, 0.1, 6), 0xa9adb2, x + s * 0.07, h + 0.67, back - 0.085);
  // base and runners
  B.add(M.plastic, slab(0.4, h - floor - 0.05, 0.42, 0.02, 0.01), 0x151618, x, (h + floor) / 2 - 0.02, z);
}

// The dashboard: one moulded profile across the car, lowered in front of the
// driver into a recess (a shelf and a back wall) the instrument face sits on.
// rwarp (optional) lowers the recess and everything in front of the driver
// (binnacle, cluster) so the bonnet shows over it; shade darkens the dash
// toward its foot, vary gives each moulding a slightly different tone.
function dashboard(B, M, color, prof, recess, D, rw, half, rwarp = null) {
  const l0 = D + rw / 2;
  const r0 = D - rw / 2;
  let top = -1e9;
  let foot = 1e9;
  for (const p of prof) {
    top = Math.max(top, p[1]);
    foot = Math.min(foot, p[1]);
  }
  B.shade = { y0: foot, y1: top, k: 0.38 };
  B.add(M.plastic, across(prof, half - l0, (half + l0) / 2, 0.008, 2), color);
  B.add(M.plastic, across(prof, r0 + half, (r0 - half) / 2, 0.008, 2), color);
  B.warp = rwarp;
  B.add(M.plastic, across(recess, rw, D, 0.002, 0), new THREE.Color(color).multiplyScalar(0.9));
  B.warp = null;
  B.shade = null;
}

// The binnacle: a hood over the cluster with two cheeks running down into
// the dash (a profile in z, y for the brow, its depth and the cheek line).
function binnacle(B, M, color, D, w, brow, cheek, warp) {
  B.warp = warp;
  B.add(M.plastic, across(brow, w, D, 0.006, 2), color);
  for (const s of [-1, 1]) B.add(M.plastic, across(cheek, 0.028, D + s * (w / 2 - 0.012), 0.006, 0), new THREE.Color(color).multiplyScalar(0.92));
  B.warp = null;
}
const warpAt = (w, x, y, z) => (w ? w(x, y, z) : 0);

// The bonnet over the dash in the car's own paint, with its fake gloss
// (cabinKit bonnetMaterial). Returns the material (its colour follows the car).
function addBonnet(g, w, z0, y0, z1, y1, opt, color) {
  const paint = bonnetMaterial(color);
  const m = new THREE.Mesh(bonnetGeo(w, z0, y0, z1, y1, opt), paint);
  m.matrixAutoUpdate = false;
  m.name = 'bonnet';
  g.add(m);
  return paint;
}

// Steering column + wheel + hands. Returns { column, wheel }.
function steering(g, M, S, style) {
  const { D } = S;
  const B = new Baker();
  // column shroud from the dash to the hub
  const col = new THREE.Group();
  col.position.set(D, S.hub[1], S.hub[2]);
  col.rotation.x = S.colTilt; // the rim's top leans away, its face up to the driver
  g.add(col);
  const shroud = new Baker();
  shroud.add(M.plastic, slab(0.11, 0.1, 0.26, 0.045, 0.02), 0x1a1b1e, 0, -0.02, 0.17);
  // indicator and wiper stalks
  for (const s of [-1, 1]) shroud.add(M.plastic, new THREE.CylinderGeometry(0.008, 0.008, 0.13, 6), 0x18191b, s * 0.11, 0.0, 0.11, 0, 0, Math.PI / 2 + s * 0.12);
  shroud.into(col);
  const wheel = new THREE.Group();
  wheel.name = 'steeringWheel';
  col.add(wheel);
  const W = buildWheel(style, { leather: M.leather, metal: M.metal });
  if (style.hands !== false) addHands(W, style.R, M.leather, S.sleeve);
  W.into(wheel);
  B.into(g);
  return { column: col, wheel };
}

function baseUserData(g, S, extra) {
  Object.assign(g.userData, {
    eye: S.eye,
    fixedLift: 0,
    mirror: S.mirror,
    drive: { rpm: 800, gear: 1, odo: S.odo || 0, shift: 0 },
    car: S.car,
    ...extra
  });
}

// ---------------------------------------------------------------------------
// Instrument faces
// ---------------------------------------------------------------------------
function poloClusterFace() {
  // two blue-lit dials either side of the centre display (the display itself
  // is a LiveScreen plane laid over the middle)
  return canvasTex(1024, 320, (g, W, H) => {
    g.fillStyle = '#050608';
    g.fillRect(0, 0, W, H);
    const S = Math.PI * 1.42;
    const face = ['#0d1118', '#04060a'];
    drawDial(g, 200, 166, 138, { max: 220, major: 20, minor: 10, sweep: S, numbers: (v) => (v % 40 === 0 ? String(v) : ''), face, tick: '#e9f4ff', num: '#f3f8ff', ring: '#2f9bff', glow: '#6fc0ff', label: 'km/h', labelColor: '#8fb9e6', numSize: 0.15 });
    drawDial(g, 824, 166, 138, { max: 7, major: 1, minor: 0.5, sweep: S, numbers: (v) => String(v), face, tick: '#e9f4ff', num: '#f3f8ff', ring: '#2f9bff', glow: '#6fc0ff', red: 5.8 / 7, redColor: '#ff3b2f', label: 'x1000 r/min', labelColor: '#8fb9e6' });
    // the centre display's bezel
    g.fillStyle = '#000';
    g.fillRect(392, 30, 240, 262);
    g.strokeStyle = '#1f5fa8';
    g.lineWidth = 3;
    g.strokeRect(392, 30, 240, 262);
  });
}

function drawPoloMFD(g, W, H, d) {
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#071224');
  bg.addColorStop(1, '#02060d');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // big gear digit
  g.fillStyle = d.gear === 'R' ? '#ff6a4a' : '#ffffff';
  g.shadowColor = '#4fb3ff';
  g.shadowBlur = 12;
  g.font = 'bold 120px Helvetica, Arial, sans-serif';
  g.fillText(d.gear, W / 2, H * 0.37);
  g.shadowBlur = 0;
  // digital speed
  g.fillStyle = '#bfe2ff';
  g.font = 'bold 40px Helvetica, Arial, sans-serif';
  g.fillText(String(d.kmh), W / 2 - 18, H * 0.74);
  g.font = '18px Helvetica, Arial, sans-serif';
  g.fillStyle = '#6f9cc9';
  g.fillText('km/h', W / 2 + 46, H * 0.76);
  // fuel bar and odometer
  g.fillStyle = '#1d3555';
  g.fillRect(24, H - 26, W - 48, 8);
  g.fillStyle = '#4fb3ff';
  g.fillRect(24, H - 26, (W - 48) * d.fuel, 8);
  g.fillStyle = '#6f9cc9';
  g.font = '15px Helvetica, Arial, sans-serif';
  g.textAlign = 'left';
  g.fillText('E', 10, H - 22);
  g.textAlign = 'right';
  g.fillText('F', W - 8, H - 22);
  g.textAlign = 'center';
  g.fillText(`${d.odo} km`, W / 2, H - 44);
}

// The Polo's touchscreen: your live position on the road map (heading up),
// the GPS route in blue, the road you are on and the distance to go.
const navIndex = new WeakMap();
function roadIndex(roads) {
  let idx = navIndex.get(roads);
  if (idx) return idx;
  const C = 250;
  const cells = new Map();
  for (const r of roads.roads) {
    const pts = r.pts;
    if (!pts || pts.length < 2) continue;
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const p of pts) {
      const x = p[0] !== undefined ? p[0] : p.x;
      const z = p[1] !== undefined ? p[1] : p.z;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    for (let cx = Math.floor(minX / C); cx <= Math.floor(maxX / C); cx++) {
      for (let cz = Math.floor(minZ / C); cz <= Math.floor(maxZ / C); cz++) {
        const k = cx * 100003 + cz;
        let l = cells.get(k);
        if (!l) cells.set(k, (l = []));
        l.push(r);
      }
    }
  }
  idx = { C, cells };
  navIndex.set(roads, idx);
  return idx;
}

function drawNav(g, W, H, d) {
  g.fillStyle = '#101820';
  g.fillRect(0, 0, W, H);
  const { roads, x, z, yaw, route } = d;
  const mPerPx = 0.95; // ~480 m across
  const cx = W / 2;
  const cy = H * 0.66;
  g.save();
  g.translate(cx, cy);
  // heading up: the car's forward direction (sin yaw, cos yaw) points up
  g.rotate(-Math.PI / 2 - Math.atan2(Math.cos(yaw), Math.sin(yaw)));
  g.scale(1 / mPerPx, 1 / mPerPx);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (roads) {
    const idx = roadIndex(roads);
    const seen = new Set();
    const R = 2;
    const ccx = Math.floor(x / idx.C);
    const ccz = Math.floor(z / idx.C);
    const minor = [];
    const major = [];
    for (let i = -R; i <= R; i++) {
      for (let j = -R; j <= R; j++) {
        const l = idx.cells.get((ccx + i) * 100003 + (ccz + j));
        if (!l) continue;
        for (const r of l) {
          if (seen.has(r)) continue;
          seen.add(r);
          (r.major ? major : minor).push(r);
        }
      }
    }
    const stroke = (list, color, wPx) => {
      g.beginPath();
      for (const r of list) {
        const pts = r.pts;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const px = (p[0] !== undefined ? p[0] : p.x) - x;
          const pz = (p[1] !== undefined ? p[1] : p.z) - z;
          if (i === 0) g.moveTo(px, pz);
          else g.lineTo(px, pz);
        }
      }
      g.strokeStyle = color;
      g.lineWidth = wPx * mPerPx;
      g.stroke();
    };
    stroke(minor, '#3a4652', 6);
    stroke(major, '#56626e', 10);
    stroke(minor, '#5d6a77', 3.2);
    stroke(major, '#c7d0d8', 6);
  }
  if (route && route.pts && route.pts.length > 1) {
    g.beginPath();
    let started = false;
    const pts = route.pts;
    // trimmed to the car's spot on the line (gps tracking)
    const i0 = d.rseg >= 0 ? d.rseg + 1 : 0;
    if (d.rseg >= 0) {
      g.moveTo(d.rhx - x, d.rhz - z);
      started = true;
    }
    for (let i = i0; i < pts.length; i++) {
      const p = pts[i];
      const px = p[0] - x;
      const pz = p[1] - z;
      if (Math.abs(px) > 1200 || Math.abs(pz) > 1200) {
        started = false;
        continue;
      }
      if (!started) g.moveTo(px, pz);
      else g.lineTo(px, pz);
      started = true;
    }
    g.strokeStyle = '#0d3b66';
    g.lineWidth = 12 * mPerPx;
    g.stroke();
    g.strokeStyle = '#3fa9ff';
    g.lineWidth = 7 * mPerPx;
    g.stroke();
  }
  g.restore();
  // the car: a white arrow, always pointing up
  g.save();
  g.translate(cx, cy);
  g.beginPath();
  g.moveTo(0, -13);
  g.lineTo(9, 9);
  g.lineTo(0, 4);
  g.lineTo(-9, 9);
  g.closePath();
  g.fillStyle = '#ffffff';
  g.shadowColor = '#3fa9ff';
  g.shadowBlur = 8;
  g.fill();
  g.restore();
  // top bar: time and destination; bottom: the road you are on
  g.fillStyle = 'rgba(6,10,16,0.82)';
  g.fillRect(0, 0, W, 30);
  g.fillRect(0, H - 30, W, 30);
  g.fillStyle = '#e8f1fa';
  g.font = 'bold 18px Helvetica, Arial, sans-serif';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText(d.time || '', 10, 15);
  g.textAlign = 'right';
  g.fillStyle = '#7fc4ff';
  g.fillText(d.dest || 'No route set', W - 10, 15);
  g.textAlign = 'center';
  g.fillStyle = '#e8f1fa';
  g.fillText(d.street || '', W / 2, H - 15);
}

function simpleCluster(opts) {
  // two dials (speed, revs) with a small display between them
  // opts.W: a narrower canvas (the Golf's two big dials); fx: null leaves out
  // the fuel and temperature strips
  return canvasTex(opts.W || 1024, 300, (g, W, H) => {
    g.fillStyle = opts.bg;
    g.fillRect(0, 0, W, H);
    const S = Math.PI * 1.45;
    drawDial(g, opts.sx, 152, opts.sr, { max: opts.speedMax, major: 20, minor: 10, sweep: S, numbers: (v) => (v % opts.every === 0 ? String(v) : ''), face: opts.face, tick: opts.tick, num: opts.num, glow: opts.glow, ring: opts.ring, label: 'km/h', numSize: 0.16 });
    drawDial(g, opts.rx, 152, opts.rr, { max: opts.rpmMax, major: 1, minor: 0.5, sweep: S, numbers: (v) => String(v), face: opts.face, tick: opts.tick, num: opts.num, glow: opts.glow, ring: opts.ring, red: opts.red, label: 'x1000r/min', numSize: 0.17 });
    // fuel and temperature strips (static: the game has no fuel use yet)
    for (const [x, frac, lo, hi, lab] of opts.fx == null ? [] : [[opts.fx, 0.72, '#ff7a1a', opts.tick, 'FUEL'], [opts.tx, 0.48, '#4b8ef0', '#e0321f', 'TEMP']]) {
      g.strokeStyle = '#2a2d33';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(x, 170, 56, Math.PI * 1.15, Math.PI * 1.85);
      g.stroke();
      g.strokeStyle = opts.tick;
      for (let i = 0; i <= 4; i++) {
        const a = Math.PI * (1.15 + 0.175 * i);
        g.beginPath();
        g.moveTo(x + Math.cos(a) * 46, 170 + Math.sin(a) * 46);
        g.lineTo(x + Math.cos(a) * 56, 170 + Math.sin(a) * 56);
        g.stroke();
      }
      g.strokeStyle = lo;
      g.lineWidth = 5;
      g.beginPath();
      g.arc(x, 170, 52, Math.PI * 1.15, Math.PI * 1.25);
      g.stroke();
      g.strokeStyle = hi;
      g.beginPath();
      g.arc(x, 170, 52, Math.PI * 1.75, Math.PI * 1.85);
      g.stroke();
      const a = Math.PI * (1.15 + 0.7 * frac);
      g.strokeStyle = opts.needle;
      g.lineWidth = 5;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, 170);
      g.lineTo(x + Math.cos(a) * 50, 170 + Math.sin(a) * 50);
      g.stroke();
      g.lineCap = 'butt';
      g.fillStyle = opts.num;
      g.font = '16px Helvetica, Arial, sans-serif';
      g.textAlign = 'center';
      g.fillText(lab, x, 196);
    }
  });
}

function drawLCD(style) {
  return (g, W, H, d) => {
    g.fillStyle = style.bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = style.fg;
    g.shadowColor = style.fg;
    g.shadowBlur = 6;
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.font = `bold ${Math.round(H * 0.78)}px Helvetica, Arial, sans-serif`;
    g.fillText(d.gear, H * 0.42, H * 0.54);
    g.shadowBlur = 0;
    g.font = `bold ${Math.round(H * 0.36)}px monospace`;
    g.textAlign = 'right';
    g.fillText(String(d.kmh).padStart(3, ' ') + ' km/h', W - 6, H * 0.3);
    g.fillStyle = style.dim;
    g.fillText(String(d.odo).padStart(6, '0') + ' km', W - 6, H * 0.74);
  };
}

// ---------------------------------------------------------------------------
// VW Polo Vivo (the HD small car's shell: windscreen, doors and roof sit
// where the small car model has them; its wipers stay drawn)
// ---------------------------------------------------------------------------
// 30 Nov (later): the sim-style seat: 11 cm closer to the wheel and the glass
// than the small car's own eye point, 1 cm lower (was +3 cm up, +3 cm forward)
const POLO_EYE = [0, -0.01, 0.11];
export function buildPolo(spec) {
  const g = new THREE.Group();
  g.name = 'cabinPolo';
  const eye = spec && spec.eye ? spec.eye.map((v, i) => v + POLO_EYE[i]) : [-0.343, 1.412, 0.09];
  const D = eye[0];
  const S = {
    D,
    HW: 0.64,
    BELT: 1.15,
    ROOF: 1.765,
    WS: { by: 1.13, bz: 0.93, ty: 1.775, tz: 0.38, bw: 0.71, tw: 0.63 },
    BP: -0.17,
    back: -1.5,
    floor: 0.42,
    dashZ: 0.66,
    doorFront: 0.62,
    seatZ: -0.12,
    seatH: 0.72,
    hub: [D, 0.95, 0.5],
    colTilt: 0.4,
    eye,
    sleeve: 0x2e3440,
    mirror: { rearY: 1.59, rearZ: 0.42, roofY: 1.74, wingY: 1.25, wingZ: 0.57, wingZL: 0.57, camZ: 0.47 },
    car: { idle: 800, redline: 6200, gears: 5 },
    odo: 48213,
    col: { pillar: 0x34373c, liner: 0xb9b6ae, trimDark: 0x1d1f22, door: 0x2a2c30, insert: 0x4b5361, sill: 0x1b1c1f, chrome: 0xc9ced4, floor: 0x2a2b2d, seat: 0x55606e, bolster: 0x1f2023 }
  };
  const M = mats('melange', 'carpet');
  const B = new Baker();
  shell(B, M, S);
  // ---- dashboard: soft-touch moulding, recess for the cluster
  const prof = [[0.64, 0.6], [0.63, 0.88], [0.62, 0.975], [0.655, 1.07], [0.74, 1.125], [0.86, 1.14], [0.95, 1.13], [0.97, 1.1], [0.97, 0.6]];
  const recess = [[0.64, 0.6], [0.63, 0.88], [0.62, 0.975], [0.645, 1.06], [0.7, 1.075], [0.745, 1.078], [0.81, 1.235], [0.86, 1.16], [0.95, 1.13], [0.97, 1.1], [0.97, 0.6]];
  // the recess, binnacle and cluster sit 5 cm lower than the shell's line so
  // the bonnet shows over them (fading back to the dash at the glass)
  const RW = dashWarp(0.05, 0.98, 0.1, 0.5, 0.6, 0.86, 0.95);
  dashboard(B, M, 0x4a4d53, prof, recess, D, 0.42, S.HW + 0.02, RW);
  // decor strip across the passenger side (titanium grey) and glovebox
  B.add(M.metal, slab(0.62, 0.035, 0.012, 0.01, 0.004), 0x7d838b, 0.31, 0.985, 0.612, -0.12);
  B.add(M.plastic, slab(0.5, 0.004, 0.004, 0.002, 0.001), 0x101113, 0.33, 0.8, 0.632);
  B.add(M.metal, slab(0.07, 0.016, 0.01, 0.006, 0.002), 0x9aa0a7, 0.33, 0.9, 0.632);
  // binnacle: a curved brow hooding the cluster, cheeks down into the dash
  binnacle(B, M, 0x3f4247, D, 0.46, [[0.65, 1.232], [0.69, 1.262], [0.79, 1.274], [0.87, 1.25], [0.88, 1.17], [0.81, 1.246], [0.73, 1.242], [0.68, 1.226]], [[0.655, 1.06], [0.655, 1.2], [0.68, 1.245], [0.8, 1.26], [0.88, 1.17], [0.88, 1.06]], RW);
  // round side vents with chrome rings, two square centre vents
  for (const s of [-1, 1]) {
    B.add(M.plastic, new THREE.CylinderGeometry(0.05, 0.05, 0.03, 12), 0x0e0f11, s * 0.56, 1.03, 0.625, Math.PI / 2 - 0.15, 0, 0);
    B.add(M.metal, new THREE.TorusGeometry(0.05, 0.005, 4, 18), 0xc4c9cf, s * 0.56, 1.03, 0.608, -0.15, 0, 0);
    for (let i = 0; i < 4; i++) B.add(M.plastic, slab(0.085, 0.006, 0.01, 0.002, 0.001), 0x2c2e32, s * 0.56, 1.0 + i * 0.019, 0.61, -0.15);
  }
  for (const s of [-1, 1]) {
    B.add(M.plastic, slab(0.085, 0.055, 0.025, 0.012, 0.005), 0x0e0f11, 0.05 + s * 0.06, 1.065, 0.628, -0.2);
    B.add(M.metal, slab(0.088, 0.004, 0.006, 0.002, 0.001), 0xc4c9cf, 0.05 + s * 0.06, 1.094, 0.615, -0.2);
    for (let i = 0; i < 4; i++) B.add(M.plastic, slab(0.075, 0.005, 0.01, 0.002, 0.001), 0x2e3034, 0.05 + s * 0.06, 1.045 + i * 0.013, 0.617, -0.2);
  }
  // ---- centre stack: screen surround, climate panel with three knobs
  B.add(M.metal, slab(0.25, 0.15, 0.03, 0.02, 0.006), 0x0b0c0e, 0.05, 0.955, 0.6, -0.2);
  B.add(M.plastic, slab(0.24, 0.12, 0.05, 0.02, 0.01), 0x2a2c30, 0.05, 0.83, 0.6, -0.32);
  for (const kx of [-0.075, 0, 0.075]) {
    B.add(M.plastic, new THREE.CylinderGeometry(0.022, 0.024, 0.026, 12), 0x15161a, 0.05 + kx, 0.83, 0.567, Math.PI / 2 - 0.32, 0, 0);
    B.add(M.metal, new THREE.TorusGeometry(0.022, 0.0025, 3, 14), 0xc4c9cf, 0.05 + kx, 0.83, 0.56, -0.32, 0, 0);
  }
  // ---- centre console: gear lever in a leather boot, handbrake, cup holders
  B.add(M.plastic, slab(0.2, 0.2, 0.86, 0.05, 0.02), 0x1f2023, 0.05, 0.55, 0.12);
  B.add(M.metal, slab(0.15, 0.012, 0.2, 0.025, 0.004), 0x0b0c0e, 0.05, 0.655, 0.36);
  const boot = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    boot.push(new THREE.Vector2(0.05 - t * 0.036 + Math.sin(t * Math.PI * 5) * 0.003, t * 0.09));
  }
  B.add(M.leather, new THREE.LatheGeometry(boot, 12), 0x1a1a1c, 0.05, 0.66, 0.36);
  B.add(M.metal, new THREE.CylinderGeometry(0.008, 0.009, 0.1, 8), 0xa7acb2, 0.05, 0.78, 0.35, -0.15);
  B.add(M.leather, new THREE.SphereGeometry(0.03, 12, 8), 0x1a1a1c, 0.05, 0.84, 0.34, 0, 0, 0, 1, 1.15, 1);
  B.add(M.metal, slab(0.05, 0.008, 0.008, 0.002, 0.001), 0xc4c9cf, 0.05, 0.858, 0.34);
  B.add(M.leather, slab(0.035, 0.03, 0.26, 0.012, 0.006), 0x1a1a1c, 0.05, 0.69, -0.15, 0.3);
  for (const s of [-1, 1]) B.add(M.plastic, new THREE.CylinderGeometry(0.035, 0.03, 0.04, 16, 1, true), 0x0b0c0e, 0.05 + s * 0.045, 0.64, 0.08);

  // ---- bonnet seen through the windscreen (car colour, glossy), black
  // cowl. Short and sloping, but lifted so its edge shows over the dash
  // (30 Nov: "you can't even see a tiny bit of the front of the car")
  const paint = addBonnet(g, 1.44, 0.99, 1.13, 1.82, 1.085, { crown: 0.035, nose: 0.055, side: 0.06 }, 0x2f6fb5);
  B.add(M.plastic, slab(1.36, 0.02, 0.1, 0.01, 0.005), 0x0e0f10, 0, 1.12, 0.985, 0.15);

  B.into(g);

  // ---- instruments: dial faces + needles, the centre display, the nav screen
  const faceW = 0.34;
  const faceH = (faceW * 320) / 1024;
  const face = glowFace(faceW, faceH, poloClusterFace(), D, 1.134 + warpAt(RW, D, 1.134, 0.758), 0.758, 0.42);
  g.add(face);
  const needleMat = new THREE.MeshBasicMaterial({ color: 0xff3b2f, toneMapped: false });
  const u = (px) => ((px - 512) / 1024) * faceW;
  const v = (py) => ((160 - py) / 320) * faceH;
  const speedNeedle = addNeedle(face, u(200), v(166), faceW * 0.115, 0.0042, needleMat);
  const revNeedle = addNeedle(face, u(824), v(166), faceW * 0.115, 0.0042, needleMat);
  const mfd = new LiveScreen(256, 256, drawPoloMFD, 15);
  const mfdW = (240 / 1024) * faceW;
  const mfdFace = glowFace(mfdW * 0.92, mfdW * 0.92, mfd.tex, 0, v(161), 0.0015, 0, 0, 0);
  face.add(mfdFace);
  const nav = new LiveScreen(512, 256, drawNav, 6);
  const navFace = glowFace(0.22, 0.11, nav.tex, 0.05, 0.955, 0.583, -0.2);
  g.add(navFace);

  const { column, wheel } = steering(g, M, S, { R: 0.185, tube: 0.019, spokes: [0, Math.PI, -Math.PI / 2], spokeW: 0.04, hub: [0.12, 0.1, 0.05], flatBottom: true, rimColor: 0x18181a, hubColor: 0x1d1e21, trimColor: 0xb7bcc2, buttons: true });

  baseUserData(g, S, {
    wheel,
    hub: wheel,
    speedNeedle,
    revNeedle,
    sweep: Math.PI * 1.42,
    speedMax: 220,
    rpmMax: 7000,
    paint,
    screens: [
      { s: mfd, kind: 'mfd' },
      { s: nav, kind: 'nav' }
    ],
    hideInMirror: [column],
    // 30 Nov: a touch higher and further forward than the small car's own
    // eye point, looking less far down: the road, the bonnet edge, then the dash
    eyeAdj: POLO_EYE,
    // 30 Nov (later): the mobile-sim view: the wheel's top rim and the gauges
    // at the bottom edge, the dash top ~2/3 down, the windscreen filling the rest
    lookDown: 0.9,
    seat: { fwd: 0.1, back: 0.14, up: 0.1, down: 0.1 },
    keepWipers: true // the small car's own wipers, copied in, sweep in the rain
  });
  return g;
}

// ---------------------------------------------------------------------------
// Toyota Quantum taxi (HiAce 2004 model: cab-over, flat upright windscreen)
// ---------------------------------------------------------------------------
function quantumDecals() {
  // one atlas for the taxi's dash bits: route card, radio face, stickers
  return canvasTex(512, 256, (g) => {
    // route card in a plastic sleeve (0..256 x 0..128)
    g.fillStyle = '#f4f1e6';
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#c21d1d';
    g.fillRect(0, 0, 256, 34);
    g.fillStyle = '#fff';
    g.font = 'bold 24px Helvetica, Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('KWAMASHU', 128, 18);
    g.fillStyle = '#111';
    g.font = 'bold 30px Helvetica, Arial, sans-serif';
    g.fillText('<> TOWN', 128, 66);
    g.font = 'bold 20px Helvetica, Arial, sans-serif';
    g.fillText('via Inanda Rd  R18', 128, 104);
    // radio face (256..512 x 0..64)
    g.fillStyle = '#060607';
    g.fillRect(256, 0, 256, 64);
    g.fillStyle = '#18d4ff';
    g.shadowColor = '#18d4ff';
    g.shadowBlur = 8;
    g.font = 'bold 26px monospace';
    g.fillText('FM 91.2', 384, 24);
    g.fillStyle = '#ff2bd6';
    g.shadowColor = '#ff2bd6';
    g.fillRect(276, 46, 20, 8);
    g.fillRect(300, 42, 20, 12);
    g.fillRect(324, 38, 20, 16);
    g.fillRect(348, 44, 20, 10);
    g.fillRect(372, 40, 20, 14);
    g.fillRect(396, 46, 20, 8);
    g.shadowBlur = 0;
    // sticker (256..384 x 64..128)
    g.fillStyle = '#ffd23f';
    g.fillRect(256, 64, 128, 64);
    g.fillStyle = '#111';
    g.font = 'bold 15px Helvetica, Arial, sans-serif';
    g.fillText('PAY BEFORE', 320, 86);
    g.fillText('YOU SIT', 320, 106);
    // second sticker (384..512 x 64..128)
    g.fillStyle = '#0f7a3a';
    g.fillRect(384, 64, 128, 64);
    g.fillStyle = '#fff';
    g.font = 'bold 18px Helvetica, Arial, sans-serif';
    g.fillText('15 SEATS', 448, 96);
  });
}

function decalGeo(w, h, rect) {
  // plane w x h facing -z (toward the driver) with UVs from an atlas rect
  // rect: [u0, v0, u1, v1] in 0..1 (v from the top of the canvas)
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const uu = uv.getX(i);
    const vv = uv.getY(i);
    uv.setXY(i, rect[0] + (rect[2] - rect[0]) * uu, 1 - (rect[1] + (rect[3] - rect[1]) * (1 - vv)));
  }
  geo.rotateY(Math.PI);
  return geo;
}

export function buildQuantum() {
  const g = new THREE.Group();
  g.name = 'cabinQuantum';
  const D = -0.46;
  const S = {
    D,
    HW: 0.86,
    BELT: 1.33,
    ROOF: 1.95,
    WS: { by: 1.33, bz: 1.9, ty: 1.95, tz: 1.2, bw: 0.85, tw: 0.8 },
    BP: 0.62,
    back: -2.1,
    floor: 0.8,
    dashZ: 1.24,
    doorFront: 1.5,
    seatZ: 0.32,
    seatH: 1.12,
    hub: [D, 1.27, 0.98],
    colTilt: 0.72,
    eye: [D, 1.68, 0.61], // high and upright, over the front wheels (30 Nov: 15 cm closer to the glass, 8 cm lower)
    sleeve: 0x3b3f2f,
    mirror: { rearY: 1.84, rearZ: 1.26, roofY: 1.94, wingY: 1.52, wingZ: 1.55, wingZL: 1.55, camZ: 1.45 },
    car: { idle: 750, redline: 5200, gears: 5 },
    odo: 412876,
    col: { pillar: 0x8d8a84, liner: 0xc7c3b8, trimDark: 0x3a3b3f, door: 0x6f6d69, insert: 0x5e6166, sill: 0x2a2b2e, chrome: 0xb9bdc2, floor: 0x222326, seat: 0x6a6e74, bolster: 0x2b2c30 }
  };
  const M = mats('herringbone', 'rubber');
  const B = new Baker();
  shell(B, M, S);
  // ---- the big flat dash, deep to the glass, cluster recess and hood
  const prof = [[1.2, 0.86], [1.18, 1.1], [1.19, 1.21], [1.25, 1.285], [1.45, 1.315], [1.86, 1.325], [1.93, 1.3], [1.93, 0.86]];
  const recess = [[1.2, 0.86], [1.18, 1.1], [1.19, 1.2], [1.215, 1.232], [1.225, 1.235], [1.29, 1.36], [1.45, 1.33], [1.86, 1.325], [1.93, 1.3], [1.93, 0.86]];
  dashboard(B, M, 0x605e59, prof, recess, D, 0.46, S.HW + 0.02);
  binnacle(B, M, 0x515256, D, 0.5, [[1.19, 1.39], [1.235, 1.422], [1.33, 1.434], [1.41, 1.41], [1.41, 1.33], [1.33, 1.392], [1.26, 1.386], [1.22, 1.374]], [[1.195, 1.2], [1.195, 1.36], [1.23, 1.41], [1.33, 1.42], [1.41, 1.33], [1.41, 1.2]], null);
  // the deep dash top: a darker anti-glare pad toward the glass, a tray line
  B.shade = { y0: 1.29, y1: 1.33, k: 0.25 };
  B.add(M.leather, slab(1.5, 0.012, 0.36, 0.004, 0.002), 0x4a4945, 0, 1.326, 1.7);
  B.add(M.plastic, slab(0.5, 0.02, 0.012, 0.004, 0.002), 0x3e3d3a, -0.25, 1.33, 1.5);
  B.shade = null;
  // centre stack: radio (decal) and heater slides, two square vents
  B.add(M.plastic, slab(0.3, 0.3, 0.06, 0.02, 0.01), 0x6a6862, 0.02, 1.07, 1.15, -0.1);
  for (const s of [-1, 1]) {
    B.add(M.plastic, slab(0.11, 0.07, 0.03, 0.012, 0.005), 0x161719, 0.02 + s * 0.075, 1.18, 1.122, -0.1);
    for (let i = 0; i < 4; i++) B.add(M.plastic, slab(0.1, 0.006, 0.012, 0.002, 0.001), 0x3a3b3e, 0.02 + s * 0.075, 1.157 + i * 0.016, 1.112, -0.1);
  }
  B.add(M.plastic, slab(0.2, 0.06, 0.03, 0.008, 0.004), 0x101012, 0.02, 1.07, 1.115, -0.1);
  for (let i = 0; i < 3; i++) B.add(M.metal, slab(0.022, 0.016, 0.014, 0.004, 0.002), 0xd2d5d9, -0.04 + i * 0.06, 0.975, 1.115, -0.1);
  // side vents at the dash ends
  for (const s of [-1, 1]) B.add(M.plastic, slab(0.12, 0.08, 0.03, 0.02, 0.006), 0x161719, s * 0.74, 1.18, 1.2);
  // fluffy dash mat on the passenger side and a coin tray on the engine hump
  B.add(M.cloth, slab(0.7, 0.03, 0.5, 0.05, 0.014), 0x5e1a22, 0.42, 1.335, 1.55, 0.03);
  // engine hump between the seats (cab-over), coin tray, cup holder
  B.add(M.plastic, slab(0.42, 0.3, 0.95, 0.06, 0.03), 0x5a5853, 0.02, 0.96, 0.62);
  B.add(M.plastic, slab(0.26, 0.03, 0.2, 0.02, 0.01), 0x1b1c1e, 0.02, 1.115, 0.78);
  for (let i = 0; i < 5; i++) B.add(M.metal, new THREE.CylinderGeometry(0.012, 0.012, 0.003, 12), [0xc9a64a, 0xb7bcc2, 0xc9a64a, 0xb7bcc2, 0xd1b060][i], -0.06 + i * 0.035, 1.132, 0.76 + (i % 2) * 0.03);
  // floor gear lever leaning back from the hump
  B.add(M.leather, new THREE.LatheGeometry([new THREE.Vector2(0.05, 0), new THREE.Vector2(0.035, 0.05), new THREE.Vector2(0.015, 0.08)], 12), 0x161617, -0.12, 1.11, 1.02);
  B.add(M.metal, new THREE.CylinderGeometry(0.008, 0.009, 0.32, 8), 0x6f7378, -0.15, 1.27, 0.95, -0.35, 0, 0.12);
  B.add(M.leather, new THREE.SphereGeometry(0.032, 12, 8), 0x161617, -0.17, 1.42, 0.9);
  // the second front passenger seat (a bench of two on the left)
  seat(B, M, S, 0.2, S.seatZ);
  // bulkhead behind the front row: grab rail for the passengers behind
  B.add(M.metal, new THREE.CylinderGeometry(0.016, 0.016, 1.4, 10), 0xb9bdc2, 0.1, 1.62, 0.02, 0, 0, Math.PI / 2);
  B.add(M.plastic, slab(1.7, 0.03, 0.5, 0.02, 0.01), 0x1c1d20, 0, 0.82, -0.7);

  const decals = new THREE.MeshBasicMaterial({ map: quantumDecals(), toneMapped: false, color: 0xd8d8d8 });
  decals.vertexColors = true;
  decals.userData.uvScale = 0;
  const DB = new Baker();
  DB.add(decals, decalGeo(0.2, 0.1, [0, 0, 0.5, 0.5]), 0xffffff, 0.48, 1.38, 1.62, -1.2);
  DB.add(decals, decalGeo(0.19, 0.05, [0.5, 0, 1, 0.25]), 0xffffff, 0.02, 1.071, 1.098, -0.1);
  DB.add(decals, decalGeo(0.12, 0.06, [0.5, 0.25, 0.75, 0.5]), 0xffffff, 0.3, 1.9, 1.105, -0.5);
  DB.add(decals, decalGeo(0.1, 0.05, [0.75, 0.25, 1, 0.5]), 0xffffff, -0.16, 1.02, 1.118, -0.1);
  DB.into(g);
  // pine air freshener hanging from the mirror
  const tree = new THREE.Shape();
  tree.moveTo(0, 0.06);
  for (let i = 0; i < 3; i++) {
    tree.lineTo(0.016 + i * 0.008, 0.04 - i * 0.02);
    tree.lineTo(0.006 + i * 0.004, 0.04 - i * 0.02);
  }
  tree.lineTo(0.006, -0.02);
  tree.lineTo(-0.006, -0.02);
  for (let i = 2; i >= 0; i--) {
    tree.lineTo(-0.006 - i * 0.004, 0.04 - i * 0.02);
    tree.lineTo(-0.016 - i * 0.008, 0.04 - i * 0.02);
  }
  tree.closePath();
  B.add(M.plastic, new THREE.ShapeGeometry(tree), 0x1f9a3c, 0.0, S.WS.ty - 0.26, S.WS.tz + 0.02, 0, Math.PI, 0);
  B.add(M.plastic, new THREE.CylinderGeometry(0.0012, 0.0012, 0.14, 4), 0xdddddd, 0.0, S.WS.ty - 0.13, S.WS.tz + 0.02);
  // the nose you see from the cab-over seat: wiper cowl, parked wipers and
  // the front edge of the cab rolling down (30 Nov: "a flat nose is fine
  // but show the wiper cowl/nose edge")
  B.add(M.plastic, slab(1.66, 0.03, 0.14, 0.01, 0.005), 0x0f1011, 0, 1.35, 1.99, 0.1);
  for (const x of [0.36, -0.36]) B.add(M.plastic, slab(0.62, 0.014, 0.018, 0.004, 0.002), 0x141416, x, 1.372, 1.98, -0.55, 0, 0.06);
  const paint = addBonnet(g, 1.7, 2.03, 1.372, 2.32, 1.362, { crown: 0.015, nose: 0.05, side: 0.06 }, 0xf2f2ee);
  B.into(g);

  // ---- instruments: Toyota white-on-black, orange needles, small display
  const faceW = 0.42;
  const faceH = (faceW * 300) / 1024;
  const face = glowFace(faceW, faceH, simpleCluster({ bg: '#07080a', face: ['#101114', '#050607'], tick: '#f6f7f9', num: '#f6f7f9', glow: '#ffffff', needle: '#ff6a1a', speedMax: 180, every: 20, rpmMax: 6, red: 5 / 6, sx: 330, sr: 128, rx: 694, rr: 128, fx: 100, tx: 924 }), D, 1.296, 1.246, 0.55);
  g.add(face);
  const needleMat = new THREE.MeshBasicMaterial({ color: 0xff6a1a, toneMapped: false });
  const u = (px) => ((px - 512) / 1024) * faceW;
  const v = (py) => ((150 - py) / 300) * faceH;
  const speedNeedle = addNeedle(face, u(330), v(152), faceW * 0.11, 0.005, needleMat);
  const revNeedle = addNeedle(face, u(694), v(152), faceW * 0.11, 0.005, needleMat);
  const lcd = new LiveScreen(256, 80, drawLCD({ bg: '#0b1208', fg: '#9dff7a', dim: '#5fa04a' }), 15);
  face.add(glowFace(0.085, 0.0266, lcd.tex, u(512), v(240), 0.0015, 0, 0, 0));

  const { column, wheel } = steering(g, M, S, { R: 0.2, tube: 0.02, spokes: [-0.25, Math.PI + 0.25, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5], spokeW: 0.036, hub: [0.14, 0.11, 0.05], rimColor: 0x1c1c1e, hubColor: 0x232427 });

  baseUserData(g, S, {
    wheel,
    hub: wheel,
    speedNeedle,
    revNeedle,
    sweep: Math.PI * 1.45,
    speedMax: 180,
    rpmMax: 6000,
    paint,
    lookDown: 1.5,
    seat: { fwd: 0.08, back: 0.16, up: 0.1, down: 0.1 },
    screens: [{ s: lcd, kind: 'lcd' }],
    hideInMirror: [column]
  });
  return g;
}

// ---------------------------------------------------------------------------
// Toyota Hilux bakkie (and the SAPS van): single cab, utilitarian
// ---------------------------------------------------------------------------
export function buildHilux(variant = 'hilux') {
  const g = new THREE.Group();
  g.name = variant === 'saps' ? 'cabinSaps' : 'cabinHilux';
  const D = -0.4;
  const S = {
    D,
    HW: 0.78,
    BELT: 1.12,
    ROOF: 1.75,
    WS: { by: 1.14, bz: 1.12, ty: 1.76, tz: 0.58, bw: 0.74, tw: 0.66 },
    BP: -0.24,
    back: -0.52,
    floor: 0.56,
    dashZ: 0.66,
    doorFront: 0.7,
    seatZ: -0.12,
    seatH: 0.86,
    hub: [D, 0.99, 0.47],
    colTilt: 0.42,
    eye: [D, 1.47, 0.1], // 30 Nov: high seat; later 10 cm closer to the glass and 8 cm lower (sim view)
    sleeve: variant === 'saps' ? 0x1d2a4a : 0x4a4f3a,
    mirror: { rearY: 1.66, rearZ: 0.6, roofY: 1.74, wingY: 1.25, wingZ: 0.78, wingZL: 0.78, camZ: 0.68 },
    car: { idle: 780, redline: 4600, gears: 5 },
    odo: 238540,
    col: { pillar: 0x585b60, liner: 0x9c9890, trimDark: 0x2a2c2f, door: 0x4d5055, insert: 0x3c3f44, sill: 0x26282b, chrome: 0x9ea3a9, floor: 0x1e1f21, seat: 0x45484d, bolster: 0x26282b }
  };
  const M = mats('herringbone', 'rubber');
  const B = new Baker();
  shell(B, M, S);
  // ---- tall, chunky dash: hard grained grey plastic, cluster recess
  const prof = [[0.64, 0.6], [0.61, 0.9], [0.62, 1.02], [0.68, 1.1], [0.8, 1.15], [1.05, 1.16], [1.13, 1.13], [1.13, 0.6]];
  const recess = [[0.64, 0.6], [0.61, 0.9], [0.62, 1.02], [0.65, 1.06], [0.735, 1.062], [0.8, 1.21], [0.86, 1.17], [1.05, 1.16], [1.13, 1.13], [1.13, 0.6]];
  const RW = dashWarp(0.03, 1.0, 0.1, 0.5, 0.6, 1.0, 1.1);
  dashboard(B, M, 0x54585e, prof, recess, D, 0.4, S.HW + 0.02, RW);
  binnacle(B, M, 0x4b4f55, D, 0.46, [[0.655, 1.222], [0.695, 1.252], [0.79, 1.264], [0.87, 1.24], [0.88, 1.17], [0.8, 1.236], [0.73, 1.233], [0.685, 1.218]], [[0.66, 1.06], [0.66, 1.19], [0.69, 1.235], [0.8, 1.25], [0.88, 1.17], [0.88, 1.06]], RW);
  // a raised, textured top pad across the passenger side (rubbery grey)
  B.add(M.floor, slab(0.62, 0.012, 0.3, 0.004, 0.002), 0x2e3135, 0.36, 1.162, 0.92);
  // passenger grab handle and glovebox
  B.add(M.plastic, slab(0.3, 0.035, 0.04, 0.017, 0.008), 0x232528, 0.42, 1.02, 0.6);
  for (const s of [-1, 1]) B.add(M.plastic, slab(0.035, 0.06, 0.05, 0.012, 0.006), 0x232528, 0.42 + s * 0.15, 1.0, 0.615);
  B.add(M.plastic, slab(0.46, 0.005, 0.005, 0.002, 0.001), 0x16171a, 0.42, 0.86, 0.615);
  // centre stack: single-DIN radio, three rotary heater knobs, 12V socket
  B.add(M.plastic, slab(0.26, 0.3, 0.06, 0.02, 0.01), 0x3f4246, 0.04, 0.9, 0.595, -0.12);
  B.add(M.plastic, slab(0.19, 0.05, 0.02, 0.006, 0.003), 0x0d0e10, 0.04, 0.99, 0.562, -0.12);
  for (const kx of [-0.07, 0, 0.07]) {
    B.add(M.plastic, new THREE.CylinderGeometry(0.026, 0.028, 0.03, 12), 0x1d1f22, 0.04 + kx, 0.88, 0.555, Math.PI / 2 - 0.12, 0, 0);
    B.add(M.plastic, slab(0.006, 0.03, 0.006, 0.002, 0.001), 0xd0d3d7, 0.04 + kx, 0.888, 0.538, -0.12);
  }
  B.add(M.plastic, new THREE.CylinderGeometry(0.012, 0.012, 0.012, 12), 0x0b0b0c, 0.12, 0.8, 0.562, Math.PI / 2, 0, 0);
  for (const s of [-1, 1]) {
    B.add(M.plastic, slab(0.11, 0.07, 0.03, 0.012, 0.006), 0x141517, 0.04 + s * 0.075, 1.08, 0.635, -0.12);
    for (let i = 0; i < 4; i++) B.add(M.plastic, slab(0.1, 0.006, 0.012, 0.002, 0.001), 0x3c3f43, 0.04 + s * 0.075, 1.058 + i * 0.016, 0.625, -0.12);
  }
  for (const s of [-1, 1]) B.add(M.plastic, slab(0.12, 0.08, 0.03, 0.02, 0.006), 0x141517, s * 0.66, 1.06, 0.66);
  // console: gear lever and the 4x4 transfer lever, cup holders, handbrake
  B.add(M.plastic, slab(0.22, 0.16, 0.6, 0.04, 0.02), 0x2b2d30, 0.04, 0.66, 0.25);
  for (const [lx, lz, len, knob] of [[0.04, 0.4, 0.26, 0.032], [0.1, 0.3, 0.18, 0.024]]) {
    B.add(M.leather, new THREE.LatheGeometry([new THREE.Vector2(0.045, 0), new THREE.Vector2(0.03, 0.04), new THREE.Vector2(0.012, 0.07)], 12), 0x151617, lx, 0.74, lz);
    B.add(M.metal, new THREE.CylinderGeometry(0.008, 0.009, len, 8), 0x5f6368, lx, 0.74 + len / 2, lz - 0.02, -0.15);
    B.add(M.leather, new THREE.SphereGeometry(knob, 12, 8), 0x151617, lx, 0.74 + len, lz - 0.04);
  }
  for (const s of [-1, 1]) B.add(M.plastic, new THREE.CylinderGeometry(0.036, 0.03, 0.04, 14, 1, true), 0x0b0c0e, 0.04 + s * 0.05, 0.74, 0.08);
  B.add(M.plastic, slab(0.04, 0.035, 0.28, 0.014, 0.007), 0x1e2023, 0.04, 0.78, -0.15, 0.3);
  // back wall of the single cab with the small rear window frame
  B.add(M.plastic, slab(S.HW * 2, S.BELT - S.floor + 0.1, 0.05, 0.02, 0.01), 0x3a3c40, 0, (S.BELT + S.floor) / 2, S.back);
  B.add(M.plastic, slab(S.HW * 2, 0.05, 0.05, 0.02, 0.01), 0x2a2c2f, 0, S.ROOF - 0.02, S.back);
  for (const s of [-1, 1]) B.add(M.plastic, slab(0.3, S.ROOF - S.BELT, 0.05, 0.02, 0.01), 0x3a3c40, s * (S.HW - 0.15), (S.ROOF + S.BELT) / 2, S.back);
  // bonnet (car colour) and cowl; the SAPS van gets a dash radio handset
  // long, flat and high: you see most of it (30 Nov owner: "Hilux: high
  // seat, long bonnet visible")
  const paint = addBonnet(g, 1.64, 1.15, 1.14, 2.55, 1.1, { crown: 0.03, nose: 0.05, side: 0.05 }, variant === 'saps' ? 0xffffff : 0xe8e6df);
  B.add(M.plastic, slab(1.5, 0.02, 0.12, 0.01, 0.005), 0x0e0f10, 0, 1.15, 1.17, 0.12);
  for (const x of [0.36, -0.32]) B.add(M.plastic, slab(0.55, 0.014, 0.018, 0.004, 0.002), 0x141416, x, 1.165, 1.16, 0, 0.06, 0);
  if (variant === 'saps') {
    B.add(M.plastic, slab(0.16, 0.05, 0.12, 0.012, 0.006), 0x111214, 0.3, 1.18, 0.82);
    B.add(M.plastic, new THREE.CapsuleGeometry(0.018, 0.05, 3, 8), 0x111214, 0.22, 1.12, 0.6, 0, 0, Math.PI / 2);
  }
  B.into(g);

  // ---- instruments: plain white-on-black, a small amber display
  const faceW = 0.36;
  const faceH = (faceW * 300) / 1024;
  const face = glowFace(faceW, faceH, simpleCluster({ bg: '#07080a', face: ['#121316', '#060708'], tick: '#fff4e2', num: '#ffd9a0', glow: '#ff9a2a', needle: '#ff5a1a', speedMax: 200, every: 40, rpmMax: 5, red: 4.2 / 5, sx: 330, sr: 128, rx: 694, rr: 128, fx: 100, tx: 924 }), D, 1.115 + warpAt(RW, D, 1.115, 0.75), 0.75, 0.4);
  g.add(face);
  const needleMat = new THREE.MeshBasicMaterial({ color: 0xff5a1a, toneMapped: false });
  const u = (px) => ((px - 512) / 1024) * faceW;
  const v = (py) => ((150 - py) / 300) * faceH;
  const speedNeedle = addNeedle(face, u(330), v(152), faceW * 0.11, 0.0045, needleMat);
  const revNeedle = addNeedle(face, u(694), v(152), faceW * 0.11, 0.0045, needleMat);
  const lcd = new LiveScreen(256, 80, drawLCD({ bg: '#140b02', fg: '#ffb43a', dim: '#a87228' }), 15);
  face.add(glowFace(0.075, 0.0234, lcd.tex, u(512), v(240), 0.0015, 0, 0, 0));

  const { column, wheel } = steering(g, M, S, { R: 0.19, tube: 0.021, spokes: [-0.2, Math.PI + 0.2, -Math.PI / 2], spokeW: 0.045, hub: [0.15, 0.12, 0.06], rimColor: 0x1a1b1d, hubColor: 0x1f2124 });

  baseUserData(g, S, {
    wheel,
    hub: wheel,
    speedNeedle,
    revNeedle,
    sweep: Math.PI * 1.45,
    speedMax: 200,
    rpmMax: 5000,
    paint,
    lookDown: 1.5,
    seat: { fwd: 0.08, back: 0.12, up: 0.1, down: 0.1 },
    screens: [{ s: lcd, kind: 'lcd' }],
    hideInMirror: [column]
  });
  return g;
}

// ---------------------------------------------------------------------------
// Golf 7 Sport, right-hand drive. 3 Dec 2026 (owner, with a target picture):
// the natural driver view: eye at a normal seated height and well forward,
// a short, low, flat charcoal dash (bottom third of the screen) so the whole
// white bonnet shows, the wheel low on the right with the twin dials above
// its rim, thin A-pillars. Everything here is cabinKit (made in code, like
// the Polo); the generated TRELLIS.2 dash is no longer used. FOV 70 for this
// car only (seat.js default per cabin).
// ---------------------------------------------------------------------------
// Golf 7 centre screen picture (static): a map with roads, the blue route
// and the car arrow on the left two thirds, a radio/media strip on the right.
function drawGolfScreen(g, W, H) {
  g.fillStyle = '#0b0d10';
  g.fillRect(0, 0, W, H);
  const mw = 170;
  g.fillStyle = '#1b2026';
  g.fillRect(4, 4, mw - 6, H - 8);
  g.fillStyle = '#20302a';
  g.fillRect(14, 12, 46, 30);
  g.fillRect(110, 78, 50, 38);
  g.fillStyle = '#1d2a3a';
  g.fillRect(118, 10, 44, 22);
  g.strokeStyle = '#4a525c';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(4, 64); g.lineTo(166, 58);
  g.moveTo(70, 4); g.lineTo(84, 124);
  g.moveTo(10, 110); g.quadraticCurveTo(60, 90, 120, 120);
  g.stroke();
  g.lineWidth = 2;
  g.strokeStyle = '#353c45';
  g.beginPath();
  g.moveTo(30, 4); g.lineTo(36, 124);
  g.moveTo(130, 4); g.lineTo(120, 124);
  g.moveTo(4, 30); g.lineTo(166, 26);
  g.stroke();
  g.strokeStyle = '#3d9bff';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(82, 124); g.lineTo(77, 62); g.lineTo(162, 58);
  g.stroke();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(80, 92); g.lineTo(72, 108); g.lineTo(80, 103); g.lineTo(88, 108);
  g.closePath();
  g.fill();
  // media strip: album square, two bars, a progress line, three buttons
  g.fillStyle = '#2a3d55';
  g.fillRect(180, 12, 66, 44);
  g.fillStyle = '#8ab8e8';
  g.fillRect(200, 22, 26, 24);
  g.fillStyle = '#c9ced6';
  g.fillRect(180, 64, 60, 5);
  g.fillStyle = '#6c737d';
  g.fillRect(180, 74, 44, 4);
  g.fillStyle = '#3a4048';
  g.fillRect(180, 88, 66, 3);
  g.fillStyle = '#3d9bff';
  g.fillRect(180, 88, 28, 3);
  g.fillStyle = '#9aa1ab';
  for (const x of [188, 213, 238]) {
    g.beginPath();
    g.arc(x, 108, 6, 0, Math.PI * 2);
    g.fill();
  }
  // thin top status line
  g.fillStyle = '#2b3138';
  g.fillRect(0, 0, W, 3);
}

export function buildGolf7() {
  const g = new THREE.Group();
  g.name = 'cabinGolf7';
  // RHD (+X = left): the seat 0.5 m right of centre, the eye 0.35 m, the
  // wheel hub 0.58 m (column moved across after steering()): with the view
  // turned in a little, the wheel and its two dials sit centre-right of a
  // landscape phone, clear of the HUD's steering pad (bottom left) and the
  // pedals and gear stack (bottom right), as in the owner's target picture
  const D = -0.5;
  const HX = -0.565;
  const EYE_X = -0.35;
  const S = {
    D,
    // doors a little wider than the body (0.78): from the eye 0.35 m right
    // the driver's door top otherwise ran across the wheel and dials
    HW: 0.78,
    BELT: 1.1,
    ROOF: 1.66,
    WS: { by: 1.08, bz: 1.25, ty: 1.66, tz: 0.4, bw: 0.7, tw: 0.62 },
    BP: -0.36,
    back: -1.5,
    floor: 0.42,
    dashZ: 0.86,
    doorFront: 0.92,
    seatZ: -0.1,
    seatH: 0.72,
    hub: [HX, 1.005, 0.785],
    colTilt: 0.42,
    eye: [EYE_X, 1.38, 0.2],
    sleeve: 0x2b2c30,
    // a small rear-view mirror high at the top centre of the view, smaller
    // wing mirrors (mirrors.js rearX / rearScale / wingScale, Golf only)
    mirror: { rearX: -0.32, rearY: 1.525, rearZ: 0.57, rearScale: 0.6, roofY: 1.64, wingY: 1.17, wingZ: 0.9, wingZL: 0.9, camZ: 0.72, wingScale: 0.75 },
    car: { idle: 820, redline: 6600, gears: 6 },
    odo: 61852,
    col: { pillar: 0x2b2c30, liner: 0x3b3b3e, trimDark: 0x18191b, door: 0x26272a, insert: 0x3d4048, sill: 0x161719, chrome: 0xc9ced4, floor: 0x202123, seat: 0x7a7a80, bolster: 0x1d1e21 }
  };
  const M = mats('e30-check', 'carpet');
  const B = new Baker();
  shell(B, M, S);
  // ---- dashboard. 3 Dec 2026 (owner, with the Golf reference picture): a
  // mid/dark grey soft-touch moulding (no grain photo), and the details of
  // the reference painted onto flat panels on it from one 1024x512 atlas cut
  // from our own generated reference (src/assets/interior/golf7-dash.jpg):
  // passenger vent, chrome trim strip and glovebox; the centre stack (twin
  // vents with the hazard button, the screen in its gloss bezel with buttons
  // each side, the climate panel with three knobs); the driver's outer vent
  // and the light switch. DK is the panels' (linear) vertex grey: it sets how
  // bright the painted parts read, and the moulding's own colour matches the
  // atlas's dash grey times DK so the panel edges disappear.
  const DK = 0.11;
  const DASH = new THREE.Color(0.03, 0.03, 0.031);
  const Md = { ...M, plastic: cabinMaterial(null, 0, 0.5) };
  const Mt = cabinMaterial('golf7-dash', 0);
  const panelGrey = new THREE.Color(DK, DK, DK);
  // a flat panel facing the driver showing atlas pixels [u0, v0, u1, v1]
  const panel = (w, h, px, x, y, z, rx = 0) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (px[0] + uv.getX(i) * (px[2] - px[0])) / 1024, 1 - (px[3] - uv.getY(i) * (px[3] - px[1])) / 512);
    B.add(Mt, geo, panelGrey, x, y, z, rx, Math.PI, 0);
  };
  // 4 Dec (owner: "feels cramped", the dash ran up to the glass): as on the
  // car, the dash top rolls down ~12 cm short of the windscreen onto a low
  // shelf; the black cowl strip behind it tops out on the cowl line (COWL at
  // the glass base WSZ), where the glass, both A-pillar feet and the bonnet's
  // rear edge meet (E30 approach). Pillars and roof unchanged.
  const COWL = S.WS.by;
  const WSZ = S.WS.bz;
  const DASH_END = 1.1;
  const prof = [[0.88, 0.6], [0.87, 0.88], [0.865, 0.94], [0.875, 0.99], [0.9, 1.03], [0.95, 1.055], [0.99, 1.064], [1.03, 1.061], [1.065, 1.046], [1.088, 1.018], [DASH_END - 0.005, 0.985], [DASH_END, 0.6]];
  dashboard(B, Md, DASH, prof, prof, HX, 0.42, S.HW + 0.02);
  B.add(Md.plastic, slab(2 * S.HW - 0.02, 0.04, WSZ - DASH_END + 0.01, 0.01, 0.004), DASH, 0, 0.965, (DASH_END + WSZ) / 2);
  B.add(M.plastic, slab(2 * S.HW - 0.02, COWL - 0.95, 0.02, 0.004, 0.002), 0x0e0f10, 0, (COWL + 0.95) / 2, WSZ + 0.005);
  // passenger side: vent, chrome trim strip, glovebox with its handle
  panel(0.6, 0.288, [0, 0, 512, 246], 0.43, 0.86, 0.862, 0.06);
  // driver's outer vent and the light switch, right of the wheel
  panel(0.105, 0.173, [768, 0, 868, 165], -0.715, 0.915, 0.861);
  // ---- centre stack: a shallow pod standing a little proud of the dash top
  // so its screen sits high, above the HUD's button row on a phone
  const SCX = 0.03;
  const SCR = 0.25; // top tipped away from the driver
  const PW = 0.25;
  const PH = 0.276; // atlas stack 256 x 253 px
  const PY = 1.03; // pod face centre
  const PZ = 0.85;
  const cr = Math.cos(SCR);
  const sr = Math.sin(SCR);
  B.add(Md.plastic, slab(PW + 0.03, PH + 0.02, 0.16, 0.025, 0.012), DASH, SCX, PY - sr * 0.083, PZ + cr * 0.083, SCR);
  panel(PW, PH, [512, 0, 768, 253], SCX, PY, PZ, SCR);
  // a point on the pod face: v from the face centre up its slope
  const onFace = (v) => [PY + v * cr, PZ + v * sr];
  // screen glass in the atlas: x 570..712, y 78..166 of the 256 x 253 stack
  const SCW = (142 / 256) * PW;
  const SCH = (88 / 253) * PH;
  const [SCY, SCZ] = onFace(((253 / 2 - 122) / 253) * PH);
  // ---- centre console with the gear lever
  B.add(Md.plastic, slab(0.2, 0.2, 0.86, 0.05, 0.02), DASH, SCX, 0.55, 0.42);
  B.add(M.metal, new THREE.CylinderGeometry(0.008, 0.009, 0.1, 8), 0xa7acb2, 0.05, 0.72, 0.52, -0.15);
  B.add(M.leather, new THREE.SphereGeometry(0.03, 12, 8), 0x1a1a1c, 0.05, 0.78, 0.51, 0, 0, 0, 1, 1.15, 1);
  // ---- instrument pod: two big round dials under a hood, directly behind
  // the wheel's top rim (seen through the wheel)
  const FX = -0.585;
  const FY = 1.07;
  const FZ = 0.91;
  const FRX = 0.34; // the face turned up toward the eye
  const faceW = 0.42;
  const faceH = (faceW * 300) / 640;
  const nY = Math.sin(FRX);
  const nZ = -Math.cos(FRX);
  // housing behind the face, and a rounded hood over it
  B.add(M.plastic, slab(faceW + 0.05, faceH + 0.045, 0.07, 0.03, 0.01), 0x141517, FX, FY - nY * 0.04, FZ - nZ * 0.04, FRX);
  const hood = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true, Math.PI / 2, Math.PI);
  B.add(M.plastic, hood, 0x18191b, FX, FY + (faceH / 2) * Math.cos(FRX) + 0.004, FZ + 0.035, Math.PI / 2 + FRX * 0.3, 0, 0, faceW / 2 + 0.035, 0.15, 0.05);
  // bonnet (car colour) from the windscreen base, black cowl. 3 Dec (owner:
  // the long narrow bonnet read as a V / a hump in the road): short and
  // wider than the body so, at the Golf's wide FOV, its front edge is a
  // gentle arch spanning the view just over the dash, like the target;
  // its outer ends hide behind the pillars and doors, its rear edge low
  // under the dash top (no road showing between them). No fake sky band (its
  // dark stripes made the strip read as grey road): an even glow in the
  // car's own colour (dimmed with the fill at night), the crown shading it
  // 4 Dec: its rear edge is a straight line on the cowl between the pillar
  // feet; going forward it widens, its crown swells and its sides roll off
  // into the wings, so from the seat it reads as a wide smooth curved panel
  // over the dash (front edge a gentle arch, no V)
  const paint = addBonnet(g, 1.7, WSZ + 0.01, COWL + 0.004, 2.35, 1.04, { crown: 0, nose: 0.04, side: 0 }, 0xf2f2f0);
  paint.emissiveMap = null;
  const bonnet = g.getObjectByName('bonnet');
  bonnet.onBeforeRender = () => paint.emissive.copy(paint.color).multiplyScalar(0.55);
  {
    const bg = bonnet.geometry;
    const p = bg.attributes.position;
    const L = 2.35 - WSZ - 0.01;
    for (let i = 0; i < p.count; i++) {
      const xn = p.getX(i) / 0.85;
      const t = Math.max(0, (p.getZ(i) - WSZ - 0.01) / L);
      const r = Math.min(1, t / 0.35);
      const rr = r * (2 - r);
      const x4 = xn * xn * xn * xn;
      p.setY(i, p.getY(i) + 0.045 * (1 - x4) * rr - 0.04 * x4 * xn * xn * rr);
      p.setX(i, p.getX(i) * (1 + 0.3 * Math.pow(t, 0.6)));
      p.setZ(i, p.getZ(i) - 0.03 * xn * xn * t * t * t);
    }
    bg.computeVertexNormals();
  }
  B.into(g);

  // ---- live cluster: white dials, red needles, a small display between
  const face = glowFace(faceW, faceH, simpleCluster({ W: 640, bg: '#060607', face: ['#1c1d21', '#08080a'], tick: '#f4f4f4', num: '#ffffff', glow: '#ffffff', ring: '#e6e8eb', needle: '#ff2a1a', speedMax: 260, every: 40, rpmMax: 8, red: 6.6 / 8, sx: 470, sr: 112, rx: 170, rr: 112, fx: null }), FX, FY, FZ, FRX);
  g.add(face);
  const needleMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false });
  // revs on the left, speed on the right (as in the target)
  const u = (px) => ((px - 320) / 640) * faceW;
  const v = (py) => ((150 - py) / 300) * faceH;
  const speedNeedle = addNeedle(face, u(470), v(152), faceW * 0.15, 0.006, needleMat);
  const revNeedle = addNeedle(face, u(170), v(152), faceW * 0.15, 0.006, needleMat);
  const lcd = new LiveScreen(256, 80, drawLCD({ bg: '#0a0a0c', fg: '#ffffff', dim: '#c8c8cc' }), 15);
  face.add(glowFace(0.06, 0.019, lcd.tex, u(320), v(250), 0.0015, 0, 0, 0));

  // the lit screen: a simple map with a route and a radio strip (no text,
  // no logos), 256x128, slightly dimmed so it glows softly at night
  const scrTex = canvasTex(256, 128, drawGolfScreen);
  const scr = glowFace(SCW, SCH, scrTex, SCX, SCY, SCZ - 0.002, SCR);
  scr.material.color.setScalar(0.85);
  g.add(scr);

  // round black three-spoke wheel, plain hub, no hands (as in the target)
  const { column, wheel } = steering(g, M, S, { R: 0.19, tube: 0.021, spokes: [0, Math.PI, -Math.PI / 2], spokeW: 0.045, hub: [0.13, 0.11, 0.05], rimColor: 0x121214, hubColor: 0x18191b, trimColor: 0x8d939b, buttons: true, hands: false });
  column.position.x = HX;

  baseUserData(g, S, {
    wheel,
    hub: wheel,
    speedNeedle,
    revNeedle,
    sweep: Math.PI * 1.45,
    speedMax: 260,
    rpmMax: 8000,
    paint,
    lookDown: 1.8,
    seat: { fwd: 0.1, back: 0.14, up: 0.1, down: 0.1, fov: 70 },
    screens: [{ s: lcd, kind: 'lcd' }],
    hideInMirror: [column]
  });
  return g;
}

// Data for the Polo's nav screen and every small display.
export function screenData(kind, st, kmh, ctx, vehicle) {
  if (kind === 'nav') {
    const gps = ctx && ctx.gps;
    let dest = '';
    if (gps && gps.dest) {
      const dx = gps.dest.x - vehicle.x;
      const dz = gps.dest.z - vehicle.z;
      const km = (Number.isFinite(gps.distance) && gps.distance > 0 ? gps.distance : Math.hypot(dx, dz)) / 1000;
      dest = `${gps.dest.name || 'Destination'}  ${km < 1 ? Math.round(km * 100) * 10 + ' m' : km.toFixed(1) + ' km'}`;
    }
    let street = '';
    const roads = ctx && ctx.roads;
    if (roads && roads.nearestRoad) {
      const n = roads.nearestRoad(vehicle.x, vehicle.z, 25);
      street = (n && n.road && n.road.name) || '';
    }
    const now = new Date();
    const time = ctx && ctx.clock ? ctx.clock : `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const route = gps && gps.route ? gps.route : null;
    const key = `${Math.round(vehicle.x / 2)},${Math.round(vehicle.z / 2)},${Math.round((vehicle.yaw || 0) * 57.3)},${gps ? gps.version : 0},${dest},${street},${time}`;
    return { key, data: { roads, x: vehicle.x, z: vehicle.z, yaw: vehicle.yaw || 0, route, rseg: route ? gps.seg : -1, rhx: route ? gps.headX : 0, rhz: route ? gps.headZ : 0, dest, street, time } };
  }
  const gear = gearLabel(st);
  const k = Math.round(kmh);
  const odo = Math.floor(st.odo);
  return { key: `${gear}|${k}|${odo}`, data: { gear, kmh: k, odo, fuel: 0.72 } };
}

