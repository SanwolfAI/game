import * as THREE from '../../vendor/three/three.module.js';
import { clamp } from '../core/utils.js';
import { VEHICLE_TYPES, buildVehicleMesh, BUILTIN_WHEELS, buildWheelGeometry } from './models.js';
import { trafficCarModel } from './carModels.js';
import { glowTexture } from './carLights.js';
import { hdPaint, updateCarLamps } from './hdCars.js';
import { hdTrafficType, hdTrafficWheels, hdPlates, pushPlates, hdNearCut2 } from './hdTraffic.js';
import { GFX } from '../core/gfx.js';
import { WORLD } from '../world/worldLight.js';
import { honkFar, crashSound } from './audio.js';
import { POLICE_MODELS, PoliceDraw, policeNearCap, policeNearDist } from './police.js';
import { doorwayMaterial, slideOffset } from './bakedParts.js';

const PAINTS = ['#f2f2f0', '#c9ccd0', '#1d1f22', '#8c1d1d', '#1f3f7a', '#d8d2c0', '#5a6066', '#9a9ea3', '#2c5a3a', '#f2f2f0'].map((h) => new THREE.Color(h));

// Head/tail lamp glow quads for every traffic car (one instanced draw call).
function lampGeometry() {
  // Per car: a bright core + a wide soft halo for each lamp, so headlights
  // read as glowing points from far down the road at night and tail lights
  // as red ones (owner, 1 Dec 2026: "I can't see oncoming cars"). Still one
  // instanced additive draw for all traffic. [x, y, z, r, g, b, facing, size]
  const quads = [
    [0.55, 0.62, 2.25, 1, 0.97, 0.88, 1, 0.3],
    [-0.55, 0.62, 2.25, 1, 0.97, 0.88, 1, 0.3],
    [0.55, 0.62, 2.27, 0.55, 0.5, 0.4, 1, 1.15],
    [-0.55, 0.62, 2.27, 0.55, 0.5, 0.4, 1, 1.15],
    [0.6, 0.78, -2.25, 1, 0.12, 0.06, -1, 0.32],
    [-0.6, 0.78, -2.25, 1, 0.12, 0.06, -1, 0.32],
    [0.6, 0.78, -2.27, 0.6, 0.05, 0.02, -1, 0.75],
    [-0.6, 0.78, -2.27, 0.6, 0.05, 0.02, -1, 0.75]
  ];
  const pos = [];
  const col = [];
  const uv = [];
  for (const [x, y, z, r, g, b, f, s] of quads) {
    const v = [
      [x - s, y - s * 0.6],
      [x + s, y - s * 0.6],
      [x + s, y + s * 0.6],
      [x - s, y + s * 0.6]
    ];
    const order = f > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const k of order) {
      pos.push(v[k][0], v[k][1], z);
      col.push(r, g, b);
      uv.push(uvs[k][0], uvs[k][1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

// Brake lamps: the two tail lamps again, brighter and a little bigger, for
// cars that are braking or holding the brake in a queue (day and night).
// One instanced additive draw for all traffic. Same layout as lampGeometry.
function brakeGeometry() {
  const quads = [
    [0.6, 0.78, -2.29, 1, 0.1, 0.05, 0.3],
    [-0.6, 0.78, -2.29, 1, 0.1, 0.05, 0.3],
    [0.6, 0.78, -2.31, 0.8, 0.06, 0.03, 0.85],
    [-0.6, 0.78, -2.31, 0.8, 0.06, 0.03, 0.85]
  ];
  const pos = [];
  const col = [];
  const uv = [];
  for (const [x, y, z, r, g, b, s] of quads) {
    const v = [
      [x - s, y - s * 0.6],
      [x + s, y - s * 0.6],
      [x + s, y + s * 0.6],
      [x - s, y + s * 0.6]
    ];
    const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const k of [0, 2, 1, 0, 3, 2]) {
      pos.push(v[k][0], v[k][1], z);
      col.push(r, g, b);
      uv.push(uvs[k][0], uvs[k][1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

// Longitudinal control (owner, 2 Dec 2026: "smooth cruise"): the car's
// acceleration eases toward what the target speed needs (jerk-limited), so
// cars pull off gently and brake progressively instead of snapping between
// speeds. Hard braking for a close hazard still bites at once.
// a: current acceleration (m/s²), returns the new one; the caller adds a*dt.
export const JERK_UP = 3.2; // m/s³ (pulling off, easing onto the gas)
export const JERK_DOWN = 7; // m/s³ (ordinary braking)
export const BRAKE_COMFORT = 4; // m/s²: ordinary braking never harder than this
// Stop points are aimed this many seconds of travel short, so the eased
// braking (which bites a little later than an instant one) ends on the line.
export const STOP_PREVIEW = 0.4;
export function easeAccel(a, v, desired, accMax, brakeMax, urgent, dt) {
  let aT = desired > v ? (desired - v) / 0.8 : (desired - v) / 0.3;
  if (aT > accMax) aT = accMax;
  if (aT < -brakeMax) aT = -brakeMax;
  if (!urgent && aT < -BRAKE_COMFORT) aT = -BRAKE_COMFORT;
  // coming to rest: no lurch at the end (the last bit of braking fades out)
  if (desired < 0.05 && v < 2.2 && aT < -v * 1.4 - 0.3) aT = -v * 1.4 - 0.3;
  const up = JERK_UP * dt;
  const down = (urgent ? 40 : JERK_DOWN) * dt;
  let d = aT - a;
  // letting off the brake / gas is quick; only building them up is eased
  if (d > 0 && a < 0) d = Math.min(d, Math.max(up, -a * 6 * dt));
  else if (d > up) d = up;
  if (d < -down) d = -down;
  return a + d;
}

function pointAlong(road, dir, dist, out) {
  const pts = road.pts;
  const n = pts.length;
  const d = clamp(dist, 0, road.len);
  let acc = 0;

  if (dir > 0) {
    for (let i = 1; i < n; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const seg = hyp(b[0] - a[0], b[1] - a[1]);
      if (acc + seg >= d || i === n - 1) {
        const t = seg > 0 ? clamp((d - acc) / seg, 0, 1) : 0;
        return setPt(out, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / (seg || 1), (b[1] - a[1]) / (seg || 1));
      }
      acc += seg;
    }
  } else {
    for (let i = n - 1; i >= 1; i--) {
      const a = pts[i];
      const b = pts[i - 1];
      const seg = hyp(b[0] - a[0], b[1] - a[1]);
      if (acc + seg >= d || i === 1) {
        const t = seg > 0 ? clamp((d - acc) / seg, 0, 1) : 0;
        return setPt(out, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / (seg || 1), (b[1] - a[1]) / (seg || 1));
      }
      acc += seg;
    }
  }
  const p = pts[0];
  return setPt(out, p[0], p[1], 0, 1);
}

// A double zero (-0 is not a small integer), so number fields start out with a
// double representation and later writes never re-box them.
const F0 = -0;

// Junction disc height (copy of roads.js junctionY): ends' heights weighted
// by inverse square distance.
function junctionY(nd, x, z) {
  const ep = nd.ep;
  if (!ep) return nd.y;
  let ws = 0;
  let ys = 0;
  for (let k = 0; k < ep.length; k += 3) {
    const dx = x - ep[k];
    const dz = z - ep[k + 1];
    const w = 1 / (dx * dx + dz * dz + 0.25);
    ws += w;
    ys += w * ep[k + 2];
  }
  return ys / ws;
}

// Math.hypot allocates (it boxes its arguments); this does not.
function hyp(a, b) {
  return Math.sqrt(a * a + b * b);
}

function setPt(out, x, z, fx, fz) {
  if (!out) return { x, z, fx, fz };
  out.x = x;
  out.z = z;
  out.fx = fx;
  out.fz = fz;
  return out;
}

// Kinematic (bicycle) model for traffic: the lane path is only the target.
const WB = 2.6; // wheelbase (m)
const STEER_MAX = 0.6; // front wheel lock (rad)
const STEER_RATE = 1.6; // how fast the wheel turns (rad/s at the road wheels)
const A_LAT = 3.6; // comfortable cornering (m/s²)

const COUNTS = { gusheshe: 28, quantum: 36, polo: 26, hilux: 18, saps: 9, golf7: 0 };
// Spawn weight by road class: busy arterials and the CBD, quiet side streets.
const CLASS_WEIGHT = { motorway: 1, trunk: 1, primary: 1, secondary: 0.85, motorway_link: 0.5, trunk_link: 0.5, primary_link: 0.5, secondary_link: 0.45, tertiary: 0.5, tertiary_link: 0.35, unclassified: 0.14, residential: 0.1, living_street: 0.05, service: 0, pedestrian: 0 };
const SPAWN_R = 650;
// Body sizes (m) and masses (kg) for collisions.
const BODY = { gusheshe: [4.4, 1.7, 1250], quantum: [5.4, 1.9, 2300], polo: [4.0, 1.7, 1100], hilux: [5.3, 1.85, 1900], saps: [5.2, 1.9, 2100] };
const CELL = 24;
const SLOTS = 4096; // power of two
function slotOf(gx, gz) {
  return (Math.imul(gx, 73856093) ^ Math.imul(gz, 19349663)) & (SLOTS - 1);
}
const LANE = 2.1;
// No car may pop in or out where you can see it (owner, 2 Dec 2026: cars kept
// appearing / disappearing at robots). Respawns and the far "density" share
// only change while a car is out of the camera view and past these distances.
const POP_MIN = 150; // m: nearest a car may respawn / be despawned
const HIDE_FAR = 200; // m: a far car may join the not-drawn share past this, out of view
const SHOW_NEAR = 170; // m: ... and leaves it inside this (out of view), or inside 130 m always
const FAR_DRIVE2 = 230 * 230; // beyond this the AI runs at half rate (budget phones)

export class Traffic {
  constructor(roads, hf, rng, px, pz) {
    this.roads = roads;
    this.hf = hf;
    this.rng = rng;
    this.group = new THREE.Group();
    this.group.name = 'traffic';
    this.matrix = new THREE.Matrix4();
    this.quat = new THREE.Quaternion();
    this.pos = new THREE.Vector3();
    this.axis = new THREE.Vector3(0, 1, 0);
    this.scale = new THREE.Vector3(1, 1, 1);
    this.buckets = [];
    this.meshes = [];
    // scratch path points (pointAlong `out`), one per user so none clobbers another
    this._pp = { x: 0, z: 0, fx: 0, fz: 1 }; // update(): this car's lane point
    this._ta = { x: 0, z: 0, fx: 0, fz: 1 }; // #steerBody look-ahead
    this._tq = { x: 0, z: 0, fx: 0, fz: 1 }; // #steerBody curve probe
    this._spP = { x: 0, z: 0, fx: 0, fz: 1 }; // #startPass
    this._ocP = { x: 0, z: 0, fx: 0, fz: 1 }; // #oncomingClear
    this._cnA = { x: 0, z: 0, fx: 0, fz: 1 }; // #chooseNext heading in
    this._cnB = { x: 0, z: 0, fx: 0, fz: 1 }; // #chooseNext heading out
    // reused per-frame buffers: nothing in update() allocates
    this._nb = new Array(128).fill(null); // #gather result (cars in the 3x3 cells round a point)
    this._nb2 = new Array(128).fill(null); // #collisions neighbours (used while _nb may be live)
    // spatial hash: CELL m cells folded into a fixed table of slots (two far
    // cells may share a slot; every user filters by distance anyway)
    this._slots = [];
    // lists pre-sized so a car entering a fresh slot never grows an array
    for (let i = 0; i < SLOTS; i++) this._slots.push({ n: 0, a: new Array(8).fill(null) });
    this._used = new Int32Array(SLOTS); // slots holding cars this frame
    this._usedN = 0;
    this._seen = new Int32Array(9); // #gather: slots already visited
    this._lead = { gap: 0, v: 0, who: null }; // #leader result
    this._bA = { x: 0, z: 0, hx: 0, hz: 1, vx: 0, vz: 0, len: 0, wid: 0, mass: 1, dx: 0, dz: 0, ivx: 0, ivz: 0, w: 0 };
    this._bB = { x: 0, z: 0, hx: 0, hz: 1, vx: 0, vz: 0, len: 0, wid: 0, mass: 1, dx: 0, dz: 0, ivx: 0, ivz: 0, w: 0 };
    this.cops = new Array(16).fill(null);
    this.copsN = 0;
    // police cars (police.js): every cop draws the TRELLIS.2 Polo / Hilux GLB,
    // the nearest few at full detail and the rest as its far LOD (same GLB)
    this.police = new PoliceDraw(this.group, policeNearCap(), 'traffic-police', 32);
    this.copLog = null; // tests: set to [] to record how each drawn cop was drawn per frame
    this.pullJob = null; // the one police pull-over running (cop + car, both on the shoulder)
    this.pullCd = 20; // s until the next pull-over may start
    this.pullRate = 0.02; // chance per second a cop on a suitable road starts one
    this.pullLog = null; // tests: set to [] to record pull-overs
    this._px = px;
    this._pz = pz;

    let total = 0;
    for (const type of VEHICLE_TYPES) {
      const count = COUNTS[type.id] ?? 10;
      total += count;
      const model = trafficCarModel(type.id);
      const parts = [];
      // HD cars (hdCars.js): packed near/far meshes, see hdTraffic.js
      const hd = model && model.hd ? hdTrafficType(model, count, this.group) : null;
      (this.hd = this.hd || []).push(hd);
      if (hd) {
        // parts stays empty: hd.always / hd.hi / hd.lo are drawn instead
      } else if (model) {
        for (const part of model.parts) {
          const mesh = new THREE.InstancedMesh(part.geometry, part.material, count);
          if (part.paint) {
            mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
            for (let i = 0; i < count; i++) mesh.setColorAt(i, PAINTS[Math.floor(this.rng() * PAINTS.length)]);
          }
          parts.push(mesh);
        }
      } else {
        const proto = buildVehicleMesh(type.id);
        parts.push(new THREE.InstancedMesh(proto.geometry, proto.material, count));
      }
      for (const mesh of parts) {
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        this.group.add(mesh);
      }
      // spinning wheels over the baked ones (traffic bodies are one merged mesh)
      let wl;
      if (hd) wl = [hd.layout.track, hd.layout.base, hd.layout.r];
      else if (model && model.size) {
        const sz = model.size;
        const r = Math.min(0.46, Math.max(0.3, sz.y * 0.2));
        wl = [sz.x / 2 - 0.13, sz.z * 0.31, r];
      } else wl = BUILTIN_WHEELS[type.id] || [0.96, 1.44, 0.4];
      if (!this.wheelGeo) {
        this.wheelGeo = buildWheelGeometry();
        this.wheelMat = new THREE.MeshLambertMaterial({ vertexColors: true });
      }
      // (a one-mesh model whose own wheels were cut out at load: those, see bakedParts.js)
      const own = !hd && model && model.wheel;
      const wm = hd ? hdTrafficWheels(count) : own ? new THREE.InstancedMesh(own.geometry, own.material, count * 4) : new THREE.InstancedMesh(this.wheelGeo, this.wheelMat, count * 4);
      wm.frustumCulled = false;
      wm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      wm.count = 0;
      wm.userData.layout = hd ? hd.layout : own ? own.layout : { track: model ? wl[0] : wl[0] + 0.03, base: wl[1], r: wl[2] * 1.04 };
      this.group.add(wm);
      (this.wheelMeshes = this.wheelMeshes || []).push(wm);
      this.meshes.push(parts);
      // taxi sliding door (HiAce): door panel + dark doorway, drawn only for
      // the few taxis standing with the door open (two draw calls, often none)
      if (!hd && model && model.door && !this.doors) {
        const mk = (mat) => {
          const m = new THREE.InstancedMesh(model.door.geometry, mat, 8);
          m.frustumCulled = false;
          m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          m.count = 0;
          m.visible = false;
          this.group.add(m);
          return m;
        };
        this.doors = { b: this.meshes.length - 1, spec: model.door.spec, panel: mk(model.door.material), hole: mk(doorwayMaterial()), off: [0, 0], m: new THREE.Matrix4() };
      }
      const bucket = [];
      for (let i = 0; i < count; i++) {
        const car = this.#makeCar(type, px, pz);
        if (car) bucket.push(car);
      }
      this.buckets.push(bucket);
    }
    this.plates = hdPlates(160);
    this.group.add(this.plates);
    this.lamps = new THREE.InstancedMesh(
      lampGeometry(),
      new THREE.MeshBasicMaterial({ map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide }),
      total
    );
    this.lamps.frustumCulled = false;
    this.lamps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.lamps.count = 0;
    this.lamps.renderOrder = 4;
    this.group.add(this.lamps);
    // brake lamps (one instanced additive draw, only cars braking / held at a stop)
    this.brakes = new THREE.InstancedMesh(
      brakeGeometry(),
      new THREE.MeshBasicMaterial({ map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide }),
      total
    );
    this.brakes.frustumCulled = false;
    this.brakes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.brakes.count = 0;
    this.brakes.renderOrder = 4;
    this.group.add(this.brakes);
    this.wet = 0; // weather rain 0..1 (main.js): heavy rain switches lights on too
    // amber indicator / hazard flashes (one instanced draw call)
    this.blinkMax = 64;
    const bg = new THREE.SphereGeometry(0.13, 6, 4);
    this.blinkers = new THREE.InstancedMesh(bg, new THREE.MeshBasicMaterial({ color: 0xffa21a, toneMapped: false }), this.blinkMax);
    this.blinkers.frustumCulled = false;
    this.blinkers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.blinkers.count = 0;
    this.group.add(this.blinkers);
  }

  #makeCar(type, px, pz, minR = 0) {
    if (!this.edgeOf) {
      this.edgeOf = new Map();
      for (const e of this.roads.edges) this.edgeOf.set(e.road, e);
    }
    let edge = null;
    let mid = null;
    for (let tries = 0; tries < 30; tries++) {
      const a = this.rng() * Math.PI * 2;
      // busy CBD: pack the cars into the streets around you
      const sr = SPAWN_R * (1 - 0.62 * (this.busy || 0));
      const mr = Math.min(minR, sr * 0.55);
      const r = mr + Math.sqrt(this.rng()) * (sr - mr);
      const sx = px + Math.cos(a) * r;
      const sz = pz + Math.sin(a) * r;
      const near = this.roads.nearestRoad(sx, sz, 90);
      if (!near) continue;
      const candidate = this.edgeOf.get(near.road);
      if (!candidate || candidate.road.len < 12 || candidate.road.rank <= 1) continue;
      let w = CLASS_WEIGHT[candidate.road.cls] ?? 0.2;
      if (candidate.road.lanes >= 4) w = Math.max(w, 0.9);
      if (this.rng() > w) continue;
      const m = pointAlong(candidate.road, 1, candidate.road.len * this.rng());
      if (this.hf.isWater(m.x, m.z)) continue;
      edge = candidate;
      mid = m;
      break;
    }
    if (!edge) {
      for (let tries = 0; tries < 40 && !edge; tries++) {
        const c = this.roads.edges[Math.floor(this.rng() * this.roads.edges.length)];
        if (c && c.road.len >= 12) {
          const m = pointAlong(c.road, 1, c.road.len * 0.5);
          if (hyp(m.x - px, m.z - pz) < 900) {
            edge = c;
            mid = m;
          }
        }
      }
      if (!edge) edge = this.roads.randomEdge(this.rng);
      if (!edge) return null;
      if (!mid) mid = pointAlong(edge.road, 1, edge.road.len * 0.5);
    }
    const kind = type.id;
    const taxi = kind === 'quantum';
    const cop = kind === 'saps';
    // personality: 1 = drives at the limit; taxis push well past it
    const aggr = taxi ? 1.12 + this.rng() * 0.22 : cop ? 0.95 + this.rng() * 0.1 : 0.82 + this.rng() * 0.3;
    const road = edge.road;
    const nl = this.roads.lanesPerDir ? this.roads.lanesPerDir(road) : 1;
    const laneIdx = Math.floor(this.rng() * nl);
    const lane = this.#laneOff(road, laneIdx);
    const body = BODY[kind] || [4.5, 1.8, 1500];
    // police: half Polo sedans, half Hilux bakkies; about a third patrol with the light bar on
    const pol = cop && this.rng() < 0.5 ? 0 : 1;
    const pm = cop ? POLICE_MODELS[pol] : null;
    const lights = cop && this.rng() < 0.35;
    return {
      type,
      edge,
      dir: edge.reverse && this.rng() > 0.5 ? -1 : 1,
      dist: this.rng() * road.len,
      speed: F0,
      v: Math.min(road.speed * aggr * 0.8, 30),
      aggr,
      taxi,
      cop,
      patience: taxi ? 1.0 : aggr > 1 ? 1.8 : 3.2 + this.rng() * 2,
      laneIdx,
      lane,
      laneTarget: lane,
      len: pm ? pm.L : body[0],
      wid: pm ? pm.W : body[1],
      mass: body[2],
      stuck: F0,
      honkCd: F0,
      stopT: F0,
      nextStop: taxi ? 25 + this.rng() * 70 : 1e9,
      blink: 0, // -1 left, 1 right, 2 hazards
      next: null,
      turn: 0,
      crash: null,
      checkpoint: mid,
      // Every field the AI ever writes is declared here, in one order, with
      // its final type, so all cars share one hidden class: property access
      // stays monomorphic and numbers are written in place (no boxing).
      id: -1,
      posd: false, // has a position (px/pz/py/hx/hz) yet
      px: NaN,
      pz: NaN,
      py: F0,
      hx: F0,
      hz: F0,
      cx0: F0,
      cz0: F0,
      why: '',
      redT: F0,
      wx: NaN,
      wz: NaN,
      wa: F0,
      dmg: F0,
      hooted: F0,
      laneChangeCd: F0,
      node: null,
      nodeArms: 0,
      otherRank: 0,
      turnSharp: false,
      crashRec: null,
      nextBuf: null,
      // body (bicycle model) state; placed = false puts it on the lane path
      placed: false,
      bx: 0,
      bz: 0,
      vb: F0,
      lag: F0,
      passOff: F0,
      passBlock: false,
      yaw: F0,
      steer: F0,
      vCurve: 99,
      pass: 0, // 2 = going round the stopped player
      passT: F0,
      surprise: undefined,
      brakeCap: 8,
      paint: hdPaint(kind, this.rng),
      pol,
      lights,
      hid: false, // in the not-drawn far share (density < 1); changes only out of view, see POP_MIN
      polNear: false, // holds a full-model police slot (police.js), sticky so the nearest few don't swap every frame
      pull: 0, // police pull-over: 1 = moving onto the shoulder, 2 = stopped there, 3 = rejoining
      pullT: F0,
      acc: F0, // current acceleration (m/s², easeAccel)
      braking: false, // brake lamps on
      door: F0, // taxi sliding door 0 shut .. 1 open
      doorT: F0, // ... where it is going
      skipDt: F0, // far cars: time not yet driven (#drive runs every other frame)
      inLaneStop: F0, // seconds stopped inside a lane (tests)
      inLaneFree: F0 // ... of which not queued at a robot / behind stopped traffic (tests)
    };
  }

  #laneOff(road, i) {
    if (this.roads.laneOffsetAt) return this.roads.laneOffsetAt(road, i);
    return LANE;
  }

  // Respawn a car elsewhere. Only where you can't see it appear: at least
  // POP_MIN from the player, outside the camera view, and not in a queue at a
  // robot (no signal within 40 m ahead). Returns false (car left as it is,
  // tried again later) when no such spot turned up.
  #relocate(car, px, pz) {
    let fresh = null;
    for (let k = 0; k < 3 && !fresh; k++) {
      const f = this.#makeCar(car.type, px, pz, 220);
      if (f && this.#spawnOk(f, px, pz)) fresh = f;
    }
    if (!fresh) return false;
    const id = car.id;
    const rec = car.crashRec;
    const nb = car.nextBuf;
    Object.assign(car, fresh); // same fields, same order: the hidden class is kept
    car.id = id;
    car.crashRec = rec;
    car.nextBuf = nb;
    return true;
  }

  #spawnOk(f, px, pz) {
    const pp = pointAlong(f.edge.road, f.dir, f.dist, this._spawnPt || (this._spawnPt = { x: 0, z: 0, fx: 0, fz: 1 }));
    const x = pp.x + pp.fz * f.lane;
    const z = pp.z - pp.fx * f.lane;
    if (hyp(x - px, z - pz) < POP_MIN || this.hf.isWater(x, z)) return false;
    if (this.#inView(x, z, this.hf.heightAt(x, z))) return false;
    if (this.props && this.props.signalAhead(x, z, pp.fx, pp.fz, 40)) return false;
    return true;
  }

  // Camera view test (main.js sets this.camera; the frustum is made once per
  // update). A car-sized sphere, so a car half on screen counts as seen.
  #inView(x, z, y) {
    if (!this._frOk) return false;
    const S = this._frS;
    S.center.set(x, y + 1, z);
    return this._fr.intersectsSphere(S);
  }

  // Pick the edge after this one (once, ahead of time, so the car can get
  // into the right lane and slow for the turn).
  #chooseNext(car) {
    const edge = car.edge;
    const arrival = car.dir > 0 ? edge.to : edge.from;
    const node = this.roads.nodes[arrival];
    // candidate exits in two reused parallel arrays; the pick goes into the
    // car's own [edge, dir] pair (car.next points at it)
    const oe = this._optE || (this._optE = []);
    const od = this._optD || (this._optD = []);
    let no = 0;
    if (node) {
      for (let k = 0; k < node.edges.length; k++) {
        const e = this.roads.edges[node.edges[k]];
        if (!e || e === edge || e.len < 4) continue;
        let dir = 0;
        if (e.from === arrival) dir = 1;
        else if (e.reverse && e.to === arrival) dir = -1;
        if (dir && e.road.rank > 1) {
          if (no < oe.length) {
            oe[no] = e;
            od[no] = dir;
          } else {
            oe.push(e);
            od.push(dir);
          }
          no++;
        }
      }
    }
    const next = car.nextBuf || (car.nextBuf = [null, 0]);
    if (no) {
      let sum = 0;
      for (let k = 0; k < no; k++) sum += (CLASS_WEIGHT[oe[k].road.cls] ?? 0.2) + 0.05;
      let pick = this.rng() * sum;
      let w = no - 1;
      for (let k = 0; k < no; k++) {
        pick -= (CLASS_WEIGHT[oe[k].road.cls] ?? 0.2) + 0.05;
        if (pick <= 0) {
          w = k;
          break;
        }
      }
      next[0] = oe[w];
      next[1] = od[w];
    } else {
      next[0] = edge;
      next[1] = edge.road.oneway ? car.dir : -car.dir;
    }
    const options = no; // count, for nodeArms below
    car.next = next;
    car.node = node;
    car.nodeArms = options + 1;
    // turn direction: cross product of heading in vs heading out
    const a = pointAlong(edge.road, car.dir, edge.road.len - 0.5, this._cnA);
    const b = pointAlong(next[0].road, next[1], 3, this._cnB);
    const cross = a.fx * b.fz - a.fz * b.fx;
    const dot = a.fx * b.fx + a.fz * b.fz;
    car.turn = dot > 0.85 ? 0 : cross > 0 ? -1 : 1; // -1 left, 1 right (x = east, z = south)
    car.turnSharp = dot < 0.3;
    car.otherRank = 0;
    if (node) {
      for (const id of node.edges) {
        const e = this.roads.edges[id];
        if (e && e.road !== edge.road) car.otherRank = Math.max(car.otherRank, e.road.rank);
      }
    }
  }

  #advance(car) {
    if (!car.next) this.#chooseNext(car);
    const edge = car.edge;
    const next = car.next;
    car.edge = next[0];
    car.dir = next[1];
    car.dist = Math.max(0, car.dist - edge.road.len);
    car.next = null;
    car.turn = 0;
    // a pass belongs to the segment it started on
    const passing = car.pass !== 0;
    car.pass = 0;
    car.passBlock = false;
    car.passT = 0;
    if (passing) car.laneTarget = this.#laneOff(car.edge.road, car.laneIdx);
    if (car.edge.road !== edge.road) {
      const nl = this.roads.lanesPerDir ? this.roads.lanesPerDir(car.edge.road) : 1;
      car.laneIdx = Math.min(car.laneIdx, nl - 1);
      car.laneTarget = this.#laneOff(car.edge.road, car.laneIdx);
      car.lane = car.laneTarget;
    }
    if (car.blink !== 2) car.blink = 0;
  }

  // Nearest n cars to (px, pz) as [{d, v}] (engine sounds). Reuses arrays.
  nearest(px, pz, n = 3) {
    const out = this._near || (this._near = []);
    out.length = 0;
    for (const bucket of this.buckets) {
      for (const car of bucket) {
        if (!car.posd) continue;
        const d = hyp(car.px - px, car.pz - pz);
        if (d > 60) continue;
        let k = out.length;
        if (k >= n && d >= out[n - 1].d) continue;
        const item = { d, v: car.v || 0 };
        while (k > 0 && out[k - 1].d > d) k--;
        out.splice(k, 0, item);
        if (out.length > n) out.length = n;
      }
    }
    return out;
  }

  #hash() {
    const slots = this._slots;
    const used = this._used;
    // (counts, not .length = 0: emptying an array frees its store, so the next
    // push would allocate a new one)
    for (let i = 0; i < this._usedN; i++) slots[used[i]].n = 0;
    this._usedN = 0;
    const cops = this.cops;
    let nc = 0;
    for (let b = 0; b < this.buckets.length; b++) {
      const bucket = this.buckets[b];
      for (let j = 0; j < bucket.length; j++) {
        const car = bucket[j];
        if (!car.posd) continue;
        const si = slotOf(Math.floor(car.px / CELL), Math.floor(car.pz / CELL));
        const l = slots[si];
        if (l.n === 0) used[this._usedN++] = si;
        if (l.n < l.a.length) l.a[l.n] = car;
        else l.a.push(car); // grows once, then reused
        l.n++;
        if (car.cop && !car.crash) {
          if (nc < cops.length) cops[nc] = car;
          else cops.push(car);
          nc++;
        }
      }
    }
    this.copsN = nc;
  }

  // Cars in the 3x3 cells round (x, z) into the reused array `out`;
  // returns how many (entries past that are stale).
  #gather(x, z, out) {
    let n = 0;
    let ns = 0;
    const seen = this._seen;
    const gx = Math.floor(x / CELL);
    const gz = Math.floor(z / CELL);
    for (let a = gx - 1; a <= gx + 1; a++) {
      for (let b = gz - 1; b <= gz + 1; b++) {
        const si = slotOf(a, b);
        let dup = false;
        for (let k = 0; k < ns; k++) if (seen[k] === si) dup = true;
        if (dup) continue;
        seen[ns++] = si;
        const l = this._slots[si];
        for (let i = 0; i < l.n; i++) {
          if (n < out.length) out[n] = l.a[i];
          else out.push(l.a[i]);
          n++;
        }
      }
    }
    return n;
  }

  // Closest thing in our path within `look` m: another car or the player.
  #leader(car, look) {
    const best = this._lead;
    best.who = null;
    best.gap = look;
    const nb = this._nb;
    const nbN = this.#gather(car.px, car.pz, this._nb);
    for (let i = 0; i < nbN; i++) {
      const o = nb[i];
      if (o === car || !o.posd) continue;
      this.#leadTest(car, look, o.px, o.pz, o.hx, o.hz, o.crash ? 0 : o.v, o.len, o.wid, o);
    }
    const P = this.player;
    if (P && this.playerActive && car.pass !== 2) this.#leadTest(car, look, P.x, P.z, Math.sin(P.yaw), Math.cos(P.yaw), P.speed, 4.4, 1.8, 'player');
    return best.who === null ? null : best;
  }

  #leadTest(car, look, ox, oz, ohx, ohz, ov, olen, owid, who) {
    const hx = car.hx;
    const hz = car.hz;
    const dx = ox - car.px;
    const dz = oz - car.pz;
    const ahead = dx * hx + dz * hz;
    if (ahead <= 0.5 || ahead > look + 6) return;
    const lat = Math.abs(dx * hz - dz * hx);
    if (lat > (car.wid + owid) * 0.5 + 0.35) return;
    // only things moving with us or across us (ignore oncoming in the other lane: lat filter does that)
    const gap = ahead - (car.len + olen) * 0.5;
    const best = this._lead;
    if (gap < best.gap) {
      best.gap = gap;
      best.v = Math.max(0, (ohx * hx + ohz * hz) * ov);
      best.who = who;
    }
  }

  // Is a lateral move to offset `off` clear (no car alongside / close behind)?
  #laneClear(car, off) {
    const lx = car.hz;
    const lz = -car.hx;
    const tx = car.cx0 + lx * off;
    const tz = car.cz0 + lz * off;
    const nb = this._nb;
    const nbN = this.#gather(tx, tz, this._nb);
    for (let i = 0; i < nbN; i++) {
      const o = nb[i];
      if (o !== car && o.px !== undefined && !this.#roomOk(car, tx, tz, o.px, o.pz, o.v || 0)) return false;
    }
    const P = this.player;
    if (P && this.playerActive && !this.#roomOk(car, tx, tz, P.x, P.z, P.speed)) return false;
    return true;
  }

  #roomOk(car, tx, tz, ox, oz, ov) {
    const dx = ox - tx;
    const dz = oz - tz;
    const ahead = dx * car.hx + dz * car.hz;
    const lat = Math.abs(dx * car.hz - dz * car.hx);
    if (lat > 2.2) return true;
    const room = ahead >= 0 ? 9 + Math.max(0, car.v - ov) * 1.2 : 8 + Math.max(0, ov - car.v) * 1.6;
    return Math.abs(ahead) >= room;
  }

  #nearCop(car) {
    for (let i = 0; i < this.copsN; i++) {
      const c = this.cops[i];
      if (Math.abs(c.px - car.px) + Math.abs(c.pz - car.pz) < 220) return true;
    }
    if (this.playerIsCop && this.player && Math.abs(this.player.x - car.px) + Math.abs(this.player.z - car.pz) < 160) return true;
    return false;
  }

  // Is the player just sitting in a queue (a car close ahead of them, or a
  // robot)? Then nobody is surprised by a stopped car.
  #playerQueued(car) {
    const P = this.player;
    const fx = Math.sin(P.yaw);
    const fz = Math.cos(P.yaw);
    let q = false;
    const nb = this._nb;
    const nbN = this.#gather(P.x, P.z, this._nb);
    for (let i = 0; i < nbN && !q; i++) {
      const o = nb[i];
      if (o === car || !o.posd) continue;
      const dx = o.px - P.x;
      const dz = o.pz - P.z;
      const ahead = dx * fx + dz * fz;
      if (ahead > 0 && ahead < 14 && Math.abs(dx * fz - dz * fx) < 2.2) q = true;
    }
    if (!q && this.props) {
      const sig = this.props.signalAhead(P.x, P.z, fx, fz, 30);
      if (sig && sig.state !== 2) q = true;
    }
    return q;
  }

  // Overtake a stopped player (hazards / indicator on): pick a line to their
  // right with room, and only go when the oncoming side is clear.
  #startPass(car, road) {
    const P = this.player;
    const sp = pointAlong(road, car.dir, car.dist, this._spP);
    // player's offset from the centre line, + = left (our lane side)
    const pOff = (P.x - car.cx0) * sp.fz - (P.z - car.cz0) * sp.fx;
    const off = pOff - (1.8 + car.wid) * 0.5 - 0.9;
    // the line must stay on the tar; if it does not, wait behind
    const edge = (road.width || 2 * LANE * 2) * 0.5 - car.wid * 0.5 - 0.2;
    if (off < -edge || off > edge) {
      car.why = 'no-room';
      return;
    }
    if (!this.#oncomingClear(car, road, off)) {
      car.why = 'wait-oncoming';
      return;
    }
    car.pass = 2;
    car.passT = 0;
    car.passOff = off;
    car.laneTarget = off;
    car.blink = 1;
  }

  #oncomingClear(car, road, off) {
    const op = pointAlong(road, car.dir, car.dist, this._ocP);
    const fx = op.fx;
    const fz = op.fz;
    const lx = fz;
    const lz = -fx;
    const ox = car.cx0 + lx * off + fx * 30;
    const oz = car.cz0 + lz * off + fz * 30;
    const nb = this._nb;
    const nbN = this.#gather(ox, oz, this._nb);
    for (let i = 0; i < nbN; i++) {
      const o = nb[i];
      if (o === car || !o.posd) continue;
      // along from our body, sideways from the centre line
      const ahead = (o.px - car.px) * fx + (o.pz - car.pz) * fz;
      if (ahead < -6 || ahead > 75) continue;
      const lat = (o.px - car.cx0) * lx + (o.pz - car.cz0) * lz - off;
      if (Math.abs(lat) > 2.6) continue;
      // oncoming, or anything sitting on the line we want
      if (o.hx * fx + o.hz * fz < -0.3 || o.v < 1 || ahead < 18) return false;
    }
    return true;
  }

  #passTick(car, road, dt) {
    const P = this.player;
    car.passT += dt;
    const dx = P.x - car.px;
    const dz = P.z - car.pz;
    const ahead = dx * car.hx + dz * car.hz;
    const lat = Math.abs(dx * car.hz - dz * car.hx);
    // still clipping the player's corner: wait for the body to swing out
    car.passBlock = ahead > 0 && ahead < car.len * 0.5 + 3.4 && lat < (car.wid + 1.8) * 0.5 + 0.15;
    // not alongside yet and something now comes the other way: abort, tuck back in
    const before = ahead > car.len * 0.5 + 3.4;
    const abort = before && car.passT > 0.3 && !this.#oncomingClear(car, road, car.passOff);
    if (abort || ahead < -(car.len * 0.5 + 4.5) || car.passT > 20 || !this.playerActive) {
      if (abort) car.why = 'pass-abort';
      car.pass = 0;
      car.passBlock = false;
      car.laneTarget = this.#laneOff(road, car.laneIdx);
      car.blink = -1;
      car.laneChangeCd = 2;
    } else car.blink = car.passT < 3 ? 1 : 0;
  }

  #drive(car, dt) {
    const road = car.edge.road;
    const remain = road.len - car.dist;
    if (!car.next && remain < 70) this.#chooseNext(car);
    const nl = this.roads.lanesPerDir ? this.roads.lanesPerDir(road) : 1;
    const copNear = car.taxi && this.#nearCop(car);

    car.why = '';
    // ---- target speed --------------------------------------------------------
    let aggr = car.aggr;
    if (car.taxi && copNear) aggr = 0.95; // behave when the cops are watching
    let desired = Math.min(road.speed * aggr, 38);
    // corners: never faster than the bend ahead allows (bicycle-model grip)
    if (car.vCurve < desired) desired = Math.max(3, car.vCurve);
    if (car.next && car.turn !== 0 && remain < 45) {
      const vt = car.turnSharp ? (car.taxi ? 9 : 7) : 13;
      desired = Math.min(desired, Math.sqrt(vt * vt + 2 * 3.0 * Math.max(0, remain - 6)));
    }

    // robots (taxis go on amber; nobody runs a red)
    if (this.props) {
      const sig = this.props.signalAhead(car.px, car.pz, car.hx, car.hz, 50);
      const amberGo = car.taxi && !copNear;
      const red = sig && (sig.state === 0 || (sig.state === 1 && !amberGo && sig.dist > 9));
      // a robot that never turns green (broken / bad data): treat as a 4-way stop after a long wait
      if (red && car.v < 0.5) car.redT = (car.redT || 0) + dt;
      else if (!red) car.redT = 0;
      if (red && car.redT < 150) {
        const stop = sig.dist - 2.6 - car.v * STOP_PREVIEW;
        if (stop > -2) desired = Math.min(desired, stop < 0.4 ? 0 : Math.sqrt(2 * 3.4 * stop));
        car.why = 'sig';
      }
    }

    // give way at uncontrolled junctions when joining a bigger road
    if (car.next && remain < 22 && car.node && car.nodeArms >= 3 && car.otherRank > road.rank && !(this.props && this.props.signalAhead(car.px, car.pz, car.hx, car.hz, 30))) {
      const nx = car.node.x;
      const nz = car.node.z;
      let busy = false;
      const nb = this._nb;
      const nbN = this.#gather(nx, nz, this._nb);
      for (let i = 0; i < nbN && !busy; i++) {
        const o = nb[i];
        if (o === car || o.crash || !o.posd || o.edge.road === road) continue;
        const dx = nx - o.px;
        const dz = nz - o.pz;
        const d = hyp(dx, dz);
        if (d < 28 && (dx * o.hx + dz * o.hz) > 0 && o.v > 2) busy = true;
      }
      const P = this.player;
      if (!busy && P && this.playerActive) {
        const dx = nx - P.x;
        const dz = nz - P.z;
        if (hyp(dx, dz) < 30 && dx * Math.sin(P.yaw) + dz * Math.cos(P.yaw) > 0 && P.speed > 2) busy = true;
      }
      if (busy) {
        car.why = 'gw';
        const stop = remain - (car.taxi ? 3 : 5) - car.v * STOP_PREVIEW;
        desired = Math.min(desired, stop < 0.4 ? 0 : Math.sqrt(2 * 3.0 * stop));
      }
    }

    // taxi stops: pull over to the kerb, hazards on, load / drop, go
    if (car.taxi) {
      car.nextStop -= dt;
      if (car.stopT > 0) {
        car.stopT -= dt;
        desired = 0;
        car.blink = 2;
        // the sliding door opens once it stands, shuts before it goes
        car.doorT = car.v < 0.3 && car.stopT > 1.3 ? 1 : 0;
        if (car.stopT <= 0 && car.door > 0.02) car.stopT = 0.02;
        if (car.stopT <= 0) {
          car.blink = 0;
          car.laneTarget = this.#laneOff(road, car.laneIdx);
          car.nextStop = 40 + this.rng() * 90;
        }
      } else if (car.nextStop <= 0 && road.rank <= 7 && road.rank >= 3 && remain > 40) {
        car.stopT = 4 + this.rng() * 6;
        car.laneIdx = 0;
        car.laneTarget = this.#laneOff(road, 0) + 0.9;
        car.blink = 2;
      }
    }

    // police pull-over (police.js models): start one, or run this car's part
    if (car.cop && !car.pull && !car.crash) this.#tryPull(car, road, remain, nl, dt);

    // ---- car / player ahead: follow with a time gap ------------------------
    const look = 12 + car.v * 2.2;
    let lead = this.#leader(car, look);
    // the two cars of a pull-over never queue behind each other in a lane
    // (the cop's own gap control below keeps it behind on the shoulder)
    const J = this.pullJob;
    if (car.pull && J && lead && (lead.who === J.cop || lead.who === J.car)) lead = null;
    car.brakeCap = 8;
    // the player stopped in the road ahead of us
    const P = this.player;
    const pStopped = P && this.playerActive && Math.abs(P.speed) < 0.6;
    if (lead && lead.who === 'player' && pStopped && car.pass === 0) {
      const warned = P.indicator === 'hazard' || P.indicator === 'left' || P.indicator === 'right';
      if (warned) {
        // hazards / indicator: slow down, stop well back, then go round
        car.surprise = undefined;
        const stop = lead.gap - 8;
        desired = Math.min(desired, stop < 0.4 ? 0 : Math.sqrt(2 * 3.0 * stop));
        car.why = 'player-hz';
        if (lead.gap < 16 && car.v < 3) this.#startPass(car, road);
      } else {
        // no warning: the driver only notices late (and brakes too late)
        if (car.surprise === undefined) car.surprise = this.rng() < 0.6 && !this.#playerQueued(car);
        if (car.surprise) {
          const notice = 3 + car.v * 0.45;
          if (lead.gap > notice) lead = null;
          else car.brakeCap = 6.5;
        }
      }
    } else if (!lead || lead.who !== 'player') car.surprise = undefined;
    if (car.pass === 2) this.#passTick(car, road, dt);
    const headway = car.taxi && !copNear ? 0.8 : car.aggr > 1.05 ? 1.1 : 1.6;
    if (lead) {
      if (lead.gap < 8) car.why = lead.who === 'player' ? 'player' : lead.who.crash ? 'lead:wreck' : lead.who.v < 0.5 ? 'lead:stopped' : 'lead:moving';
      const safe = 2.2 + car.v * headway;
      const room = lead.gap - 2.0;
      const vFollow = room <= 0 ? 0 : Math.sqrt(lead.v * lead.v + 2 * 4.5 * room);
      if (lead.gap < safe) desired = Math.min(desired, lead.v + (lead.gap - safe) * 0.6, vFollow);
      else desired = Math.min(desired, vFollow);
      if (desired < 0) desired = 0;
    }

    if (car.pull) desired = this.#pullTick(car, road, desired, dt, lead);
    // a cop caught in a jam that is not clearing (wreck / gridlock, not a
    // robot) and well away from the player leaves the map and comes back
    // elsewhere, so police vans never stand for minutes in a live lane
    if (car.cop && !car.pull && car.stuck > 12 && car.v < 0.5 && car.why !== 'sig' && hyp(car.px - this._px, car.pz - this._pz) > 160 && !this.#inView(car.px, car.pz, car.py)) {
      if (this.#relocate(car, this._px, this._pz)) return;
    }

    // stuck behind something slow: hoot, then overtake when there's a lane
    const slowAhead = lead && lead.gap < 18 && lead.v < Math.max(3, road.speed * car.aggr * 0.5);
    if (slowAhead) car.stuck += dt;
    else car.stuck = Math.max(0, car.stuck - dt * 2);
    car.honkCd -= dt;
    if (slowAhead && car.stuck > car.patience && car.honkCd <= 0 && car.stopT <= 0 && !(this.props && this.props.signalAhead(car.px, car.pz, car.hx, car.hz, 25)?.state === 0)) {
      const P = this.player;
      const d = P ? hyp(P.x - car.px, P.z - car.pz) : 99;
      if (d < 70) honkFar(d, car.taxi ? 1.18 : 0.9 + this.rng() * 0.2, !car.taxi && this.rng() < 0.4);
      car.honkCd = (car.taxi ? 2.5 + this.rng() * 2 : 5 + this.rng() * 5) / (1 + 1.6 * (this.busy || 0));
    }
    // lane changes
    if (car.laneChangeCd > 0) car.laneChangeCd -= dt;
    else if (nl > 1 && car.stopT <= 0 && !car.pull && Math.abs(car.lane - car.laneTarget) < 0.2) {
      let want = car.laneIdx;
      if (car.next && car.turn !== 0 && remain < 90) want = car.turn < 0 ? 0 : nl - 1; // turn lanes
      else if (slowAhead && car.stuck > car.patience * 0.6) want = car.laneIdx + 1 < nl ? car.laneIdx + 1 : car.laneIdx - 1; // overtake
      else if (!lead && car.laneIdx > 0 && !car.taxi && this.rng() < dt * 0.15) want = car.laneIdx - 1; // keep left
      else if (car.taxi && !copNear && lead && lead.gap < 25 && this.rng() < dt * 0.8) want = car.laneIdx > 0 ? car.laneIdx - 1 : car.laneIdx + 1; // weave
      want = Math.max(0, Math.min(nl - 1, want));
      if (want !== car.laneIdx) {
        const off = this.#laneOff(road, want);
        if (this.#laneClear(car, off) || (car.taxi && !copNear && this.rng() < 0.08)) {
          car.blink = want > car.laneIdx ? 1 : -1;
          car.laneIdx = want;
          car.laneTarget = off;
          car.laneChangeCd = car.taxi ? 1.2 : 3;
        } else car.laneChangeCd = 0.6;
      }
    }
    if (car.hooted > 0 && !car.pull) {
      car.hooted -= dt;
      const atRed = this.props && this.props.signalAhead(car.px, car.pz, car.hx, car.hz, 30)?.state === 0;
      if (!atRed) {
        if (nl > 1 && Math.abs(car.lane - car.laneTarget) < 0.2) {
          const want = car.laneIdx > 0 ? car.laneIdx - 1 : car.laneIdx + 1;
          const off = want >= 0 && want < nl ? this.#laneOff(road, want) : null;
          if (off !== null && this.#laneClear(car, off)) {
            car.blink = want > car.laneIdx ? 1 : -1;
            car.laneIdx = want;
            car.laneTarget = off;
            car.laneChangeCd = 3;
            car.hooted = 0;
          } else if (!lead || lead.gap > 20) desired = Math.max(desired, Math.min(road.speed * 1.15, car.v + 6));
        } else if (nl === 1) {
          if (!lead || lead.gap > 25) desired = Math.max(desired, Math.min(road.speed * 1.1, car.v + 5));
          else {
            // pull over to the kerb and slow so the player can pass
            car.laneTarget = this.#laneOff(road, 0) - 1.4;
            car.blink = -1;
            desired = Math.min(desired, 2);
          }
        }
      }
    }
    // single-lane road: go around something that has stopped dead (a crash)
    if (nl === 1 && lead && lead.v < 0.5 && lead.gap < 12 && car.stuck > 5 && typeof lead.who === 'object' && lead.who.crash) {
      car.laneTarget = this.#laneOff(road, 0) - 3.2;
      car.blink = 1;
      desired = Math.max(desired, 3);
    }
    // indicate before a turn
    if (car.next && car.turn !== 0 && remain < 45 && car.blink !== 2) car.blink = car.turn;

    // ---- integrate -----------------------------------------------------------
    const acc = car.taxi ? 3.0 : 2.2 * car.aggr;
    if (car.pass === 2) desired = Math.min(desired, Math.abs(car.lane - car.laneTarget) > 0.4 ? 4.5 : 8);
    if (car.pass === 2 && car.passBlock) desired = 0;
    // the body can't keep up with its lane point (a sharp corner): slow down
    // and let the lane point wait, so the body never ends up cutting across
    // the kerb towards a target metres ahead of it
    if (car.lag > 1.5) desired = Math.min(desired, car.vb + 1);
    // jerk-limited (easeAccel); full braking at once only for a close hazard
    // (closing on the car ahead inside ~1 s + 6 m, or a stopped car / wreck
    // inside 10 m + 1.2 s, brakes at once: no pile-ups in queues)
    const urgent = car.brakeCap < 8 || (lead !== null && desired < car.v - 0.5 && (lead.gap < 6 + car.v || (lead.v < 0.5 && lead.gap < 10 + car.v * 1.2))) || car.v - desired > 6;
    car.acc = easeAccel(car.acc, car.v, desired, acc, car.brakeCap, urgent, dt);
    car.v += car.acc * dt;
    if (car.v <= 0.02 && desired < 0.05) {
      car.v = 0;
      if (car.acc < 0) car.acc = 0;
    } else if (car.v < 0) {
      car.v = 0;
      car.acc = 0;
    }
    // brake lamps: braking, or holding the brake standing in traffic
    car.braking = car.acc < -0.9 || (car.v < 0.3 && desired < 0.3);
    car.dist += (car.lag > 2.5 ? Math.min(car.v, car.vb) : car.v) * dt;
    // ease across lanes (~2.5 s per lane, quicker for taxis)
    const ld = car.laneTarget - car.lane;
    if (Math.abs(ld) > 0.01) {
      const rate = (car.taxi || car.pass === 2 || car.pull ? 2.0 : 1.3) * dt;
      car.lane += Math.max(-rate, Math.min(rate, ld));
      if (Math.abs(car.laneTarget - car.lane) < 0.05 && car.blink !== 2 && !(car.next && car.turn !== 0)) car.blink = 0;
    }
    if (car.stopT <= 0) car.doorT = 0;
    if (car.door !== car.doorT) {
      const dd = car.doorT - car.door;
      car.door += Math.sign(dd) * Math.min(Math.abs(dd), dt / 0.9);
    }
  }

  // Mark the cops that get the full police model this frame (car.polNear):
  // the nearest few inside the police draw range, from last frame's spots.
  // A cop that already has a slot keeps it unless another is clearly nearer
  // (its distance counts 20 % less), so two cops at about the same distance
  // don't trade full model / far LOD back and forth every frame.
  #policeNear(px, pz) {
    const n = Math.min(8, policeNearCap());
    const r2 = policeNearDist() ** 2;
    const best = this._polBest || (this._polBest = new Float64Array(8));
    const who = this._polWho || (this._polWho = new Array(8).fill(null));
    best.fill(Infinity);
    for (let k = 0; k < 8; k++) who[k] = null;
    for (let i = 0; i < this.copsN; i++) {
      const c = this.cops[i];
      const d2 = (c.px - px) * (c.px - px) + (c.pz - pz) * (c.pz - pz);
      const held = c.polNear;
      c.polNear = false;
      if (d2 > (held ? r2 * 1.21 : r2)) continue;
      const sc = held ? d2 * 0.64 : d2;
      let k = n - 1;
      if (sc >= best[k]) continue;
      while (k > 0 && best[k - 1] > sc) {
        best[k] = best[k - 1];
        who[k] = who[k - 1];
        k--;
      }
      best[k] = sc;
      who[k] = c;
    }
    for (let k = 0; k < n; k++) if (who[k]) who[k].polNear = true;
  }

  // Tests: how long cops / pulled-over cars sit stopped INSIDE a lane.
  #stopWatch(dt) {
    const st = this.stopStats || (this.stopStats = { cop: 0, copFree: 0, pull: 0, samples: 0 });
    st.samples++;
    for (let i = 0; i < this.copsN; i++) this.#stopCheck(this.cops[i], dt, st);
    const J = this.pullJob;
    if (J && !J.car.cop) this.#stopCheck(J.car, dt, st);
  }

  #stopCheck(car, dt, st) {
    if (!car.edge || car.crash) return;
    // where the BODY is (not its lane point): sideways offset from the road centre line
    const lat = (car.bx - car.cx0) * car.hz - (car.bz - car.cz0) * car.hx;
    const inLane = Math.abs(lat - this.#laneOff(car.edge.road, car.laneIdx)) < 1.2;
    const stopped = car.v < 0.3 && inLane;
    // queues at robots and behind stopped traffic are normal; anything else is a block
    const w = car.why;
    const queued = w === 'sig' || w === 'gw' || w === 'player' || w === 'player-hz' || w.startsWith('lead');
    car.inLaneStop = stopped ? car.inLaneStop + dt : 0;
    car.inLaneFree = stopped ? car.inLaneFree + (queued ? 0 : dt) : 0;
    if (car.cop) st.cop = Math.max(st.cop, car.inLaneStop);
    if (car.cop) st.copFree = Math.max(st.copFree, car.inLaneFree);
    if (car.pull) st.pull = Math.max(st.pull, car.inLaneStop);
    if (car.pull && this.pullJob && this.pullJob.log) this.pullJob.log.maxInLane = Math.max(this.pullJob.log.maxInLane, car.inLaneStop);
  }

  // ---- police pull-over ------------------------------------------------------
  // Cosmetic only (no chase, nothing for the player to do). Rules (owner,
  // 30 Nov 2026): a cop never stops in a live lane; when it pulls a car over
  // BOTH move fully off the carriageway onto the left shoulder / kerb (SA
  // keeps left) before stopping, traffic keeps flowing past, and only one
  // pull-over runs at a time. Cops obey robots like everyone else.
  #shoulderOff(road) {
    const edge = Math.max(this.#laneOff(road, 0) + (road.laneW || 3.2) * 0.5, (road.width || 7) * 0.5);
    return edge + 1.05; // car centre 1 m past the road edge: the whole car is off the lane
  }

  #tryPull(cop, road, remain, nl, dt) {
    if (this.pullJob || this.pullCd > 0 || this.rng() > dt * this.pullRate) return;
    // a plain stretch: not a motorway / bridge / kerbside-parking street, no junction or robot soon
    if (road.rank < 3 || road.rank > 8 || road.parking || road.prof || remain < 120 || cop.v < 5 || cop.laneIdx !== 0) return;
    if (this.props && this.props.signalAhead(cop.px, cop.pz, cop.hx, cop.hz, 120)) return;
    const lead = this.#leader(cop, 45);
    const o = lead && lead.who;
    if (!o || typeof o !== 'object' || o.cop || o.taxi || o.crash || o.pull || o.pass || o.stopT > 0) return;
    if (o.edge !== cop.edge || o.dir !== cop.dir || o.laneIdx !== 0 || lead.gap < 12 || lead.gap > 40) return;
    // not right beside the player
    const P = this.player;
    if (P && this.playerActive && hyp(P.x - o.px, P.z - o.pz) < 25) return;
    const off = this.#shoulderOff(road);
    this.pullJob = { cop, car: o, road, off, t: 0, log: null, copDone: false, carDone: false };
    cop.pull = o.pull = 1;
    cop.pullT = o.pullT = 0;
    cop.lights = true;
    if (this.pullLog) this.pullJob.log = this.pullLog[this.pullLog.push({ cop: cop.id, car: o.id, road: road.name || road.id || '', off, t0: this.time || 0, onShoulder: null, maxInLane: 0, done: null }) - 1];
  }

  #endPull(J) {
    if (J.log) J.log.done = this.time || 0;
    for (const c of [J.cop, J.car]) {
      if (c.pull) {
        c.pull = 0;
        if (c.edge && c.edge.road) c.laneTarget = this.#laneOff(c.edge.road, c.laneIdx);
        if (c.blink === 2) c.blink = 0;
      }
    }
    this.pullJob = null;
    this.pullCd = 60 + this.rng() * 60;
  }

  // This car's part of the pull-over; returns the capped target speed.
  #pullTick(car, road, desired, dt, lead) {
    const J = this.pullJob;
    // job gone, the other car was respawned / crashed, or we left the road: back to normal
    if (!J || (car !== J.cop && car !== J.car) || (J.cop.pull === 0 && !J.copDone) || (J.car.pull === 0 && !J.carDone) || J.cop.crash || J.car.crash || car.edge.road !== J.road) {
      if (J && (car === J.cop || car === J.car)) this.#endPull(J);
      else {
        car.pull = 0;
        car.laneTarget = this.#laneOff(road, car.laneIdx);
      }
      return desired;
    }
    const isCop = car === J.cop;
    if (isCop) car.lights = true;
    car.pullT += dt;
    const onShoulder = Math.abs(car.lane - J.off) < 0.15;
    if (car.pull === 1) {
      car.laneIdx = 0;
      car.laneTarget = J.off;
      car.blink = isCop ? 0 : -1;
      // keep rolling while crossing to the shoulder: never stop inside the lane
      // (unless something has stopped right ahead: then the normal follow rules win)
      desired = Math.min(desired, 8);
      if (!lead || lead.gap > 7) desired = Math.max(desired, isCop ? 3 : 4);
      if (onShoulder) {
        car.pull = 2;
        car.pullT = 0;
        if (J.log && !isCop) J.log.onShoulder = this.time || 0;
      }
    }
    if (car.pull === 2) {
      car.blink = isCop ? 0 : 2;
      if (isCop) {
        // stop a few metres behind the other car, both on the shoulder
        const o = J.car;
        const along = (o.px - car.px) * car.hx + (o.pz - car.pz) * car.hz;
        const room = along - (o.len + car.len) * 0.5 - 4;
        desired = o.pull === 2 ? Math.min(desired, room <= 0.3 ? 0 : Math.sqrt(2 * 3.0 * room)) : Math.min(desired, 6);
      } else desired = 0;
      const wait = isCop ? 26 : 22;
      if (car.pullT > wait) {
        car.pull = 3;
        car.pullT = 0;
      }
    }
    if (car.pull === 3) {
      // rejoin the kerb lane when it is clear; until then wait on the shoulder
      const lane0 = this.#laneOff(road, 0);
      if (Math.abs(car.laneTarget - J.off) < 0.01) {
        if (car.v < 0.5 && !this.#laneClear(car, lane0)) return 0;
        car.laneTarget = lane0;
        car.blink = 1;
      }
      desired = Math.min(desired, 9);
      if (Math.abs(car.lane - lane0) < 0.25) {
        car.pull = 0;
        car.blink = 0;
        if (isCop) {
          car.lights = this.rng() < 0.35;
          J.copDone = true;
        } else J.carDone = true;
        if (J.copDone && J.carDone) {
          if (J.log) J.log.done = this.time || 0;
          this.pullJob = null;
          this.pullCd = 60 + this.rng() * 60;
        }
      }
    }
    return desired;
  }

  // Crashed car: slides free of the road, spins, comes to rest with hazards.
  #slide(car, dt) {
    const c = car.crash;
    c.t += dt;
    c.x += c.vx * dt;
    c.z += c.vz * dt;
    c.yaw += c.w * dt;
    const sp = hyp(c.vx, c.vz);
    if (sp > 0) {
      const ns = Math.max(0, sp - 7 * dt);
      c.vx *= ns / sp;
      c.vz *= ns / sp;
    }
    c.w *= Math.max(0, 1 - dt * 2.2);
    if (this.buildings) {
      const hit = this.buildings.collide(c.x, c.z, 1.1);
      if (hit) {
        c.x = hit.x;
        c.z = hit.z;
        const into = c.vx * hit.nx + c.vz * hit.nz;
        if (into < 0) {
          c.vx -= 1.4 * into * hit.nx;
          c.vz -= 1.4 * into * hit.nz;
        }
      }
    }
    car.v = sp;
    car.blink = 2;
  }

  // Two-circle bodies for a car-on-car contact test.
  #circles(x, z, hx, hz, len, out, o) {
    const r = 0.95;
    const a = Math.max(0, len * 0.5 - r);
    out[o] = x + hx * a;
    out[o + 1] = z + hz * a;
    out[o + 2] = x - hx * a;
    out[o + 3] = z - hz * a;
  }

  // Resolve a contact between bodies A and B. Returns impact speed (m/s).
  #contact(A, B) {
    const cA = this._ca || (this._ca = new Float64Array(4));
    const cB = this._cb || (this._cb = new Float64Array(4));
    this.#circles(A.x, A.z, A.hx, A.hz, A.len, cA, 0);
    this.#circles(B.x, B.z, B.hx, B.hz, B.len, cB, 0);
    const rA = A.wid * 0.5 + 0.05;
    const rB = B.wid * 0.5 + 0.05;
    let best = Infinity;
    let nx = 0;
    let nz = 0;
    for (let i = 0; i < 4; i += 2) {
      for (let j = 0; j < 4; j += 2) {
        const dx = cB[j] - cA[i];
        const dz = cB[j + 1] - cA[i + 1];
        const d = hyp(dx, dz);
        if (d < best) {
          best = d;
          nx = d > 1e-4 ? dx / d : 1;
          nz = d > 1e-4 ? dz / d : 0;
        }
      }
    }
    const overlap = rA + rB - best;
    if (overlap <= 0) return -1;
    const vrel = (B.vx - A.vx) * nx + (B.vz - A.vz) * nz; // < 0 closing
    const iA = 1 / A.mass;
    const iB = 1 / B.mass;
    // push apart by mass
    const sA = overlap * iA / (iA + iB);
    const sB = overlap * iB / (iA + iB);
    A.dx = -nx * sA;
    A.dz = -nz * sA;
    B.dx = nx * sB;
    B.dz = nz * sB;
    A.ivx = 0;
    A.ivz = 0;
    B.ivx = 0;
    B.ivz = 0;
    if (vrel >= 0) return 0;
    const e = 0.22;
    const j = -(1 + e) * vrel / (iA + iB);
    A.ivx = -j * iA * nx;
    A.ivz = -j * iA * nz;
    B.ivx = j * iB * nx;
    B.ivz = j * iB * nz;
    // spin from an off-centre hit
    const tA = (nx * A.hz - nz * A.hx);
    const tB = (nx * B.hz - nz * B.hx);
    A.w = tA * Math.min(2.5, -vrel * 0.12);
    B.w = -tB * Math.min(2.5, -vrel * 0.12);
    return -vrel;
  }

  #knockCar(car, b, impact) {
    if (!car.crash) {
      // one crash record per car, reused for every later wreck
      const r = car.crashRec || (car.crashRec = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, w: 0, t: 0, y: 0 });
      r.x = car.px;
      r.z = car.pz;
      r.yaw = Math.atan2(car.hx, car.hz);
      r.vx = car.hx * car.v;
      r.vz = car.hz * car.v;
      r.w = 0;
      r.t = 0;
      r.y = car.py;
      car.crash = r;
    }
    const c = car.crash;
    c.x += b.dx;
    c.z += b.dz;
    c.vx += b.ivx;
    c.vz += b.ivz;
    c.w += b.w || 0;
    if (impact > 2) car.dmg = Math.min(1, (car.dmg || 0) + impact / 25);
  }

  #collisions(dt) {
    const P = this.player;
    // player <-> traffic
    if (P && this.playerActive) {
      const fx = Math.sin(P.yaw);
      const fz = Math.cos(P.yaw);
      const rx = Math.cos(P.yaw);
      const rz = -Math.sin(P.yaw);
      const nb = this._nb;
      const nbN = this.#gather(P.x, P.z, this._nb);
      for (let n = 0; n < nbN; n++) {
        const car = nb[n];
        if (!car.posd) continue;
        const bx = car.crash ? car.crash.x : car.px;
        const bz = car.crash ? car.crash.z : car.pz;
        if (Math.abs(bx - P.x) > 7 || Math.abs(bz - P.z) > 7) continue;
        // a taxi / e-hail you ride in follows its path: no crash, no knock.
        // If it touches a traffic car, both stop and the ride waits behind it.
        if (P.isRide) {
          if (car.crash) continue;
          const ddx = bx - P.x;
          const ddz = bz - P.z;
          const along = ddx * fx + ddz * fz;
          const side = ddx * rx + ddz * rz;
          if (Math.abs(along) < 4.6 && Math.abs(side) < 2.0) {
            car.v = Math.min(car.v, 0.5);
            if (along > 0) P.blockT = 0.6; // car in front: the ride waits
          }
          continue;
        }
        const A = this._bA;
        A.x = P.x;
        A.z = P.z;
        A.hx = fx;
        A.hz = fz;
        A.vx = fx * P.speed + rx * P.lateral + P.knockX;
        A.vz = fz * P.speed + rz * P.lateral + P.knockZ;
        A.len = 4.4;
        A.wid = 1.75;
        A.mass = (P.phys && P.phys.mass) || 1300;
        const B = this.#body(car, this._bB);
        const impact = this.#contact(A, B);
        if (impact < 0) continue;
        P.x += A.dx;
        P.z += A.dz;
        if (impact > 0) {
          const nvx = A.vx + A.ivx;
          const nvz = A.vz + A.ivz;
          P.speed = nvx * fx + nvz * fz;
          P.lateral = 0;
          P.knockX = (nvx * rx + nvz * rz) * rx;
          P.knockZ = (nvx * rx + nvz * rz) * rz;
          P.spin = (P.spin || 0) + A.w;
        }
        if (impact > 1.2 || car.crash) this.#knockCar(car, B, impact);
        else {
          car.v = Math.min(car.v, 0.5);
          car.dist -= 0.15;
        }
        if (impact > 1.0) {
          crashSound(Math.min(1, impact / 18), 0);
          if (this.onCrash) this.onCrash(impact, car);
        }
      }
    }
    // traffic <-> traffic (anything near a crash, plus close rail cars)
    for (let ci = 0; ci < this._usedN; ci++) {
      const l = this._slots[this._used[ci]];
      for (let i = 0; i < l.n; i++) {
        const a = l.a[i];
        const nb = this._nb2;
        const nbN = this.#gather(a.crash ? a.crash.x : a.px, a.crash ? a.crash.z : a.pz, this._nb2);
        for (let n = 0; n < nbN; n++) {
          const b = nb[n];
          if (b === a || (!a.crash && !b.crash && a.edge === b.edge && a.dir === b.dir)) continue;
          if (b.id <= a.id) continue;
          const ax = a.crash ? a.crash.x : a.px;
          const az = a.crash ? a.crash.z : a.pz;
          const bx = b.crash ? b.crash.x : b.px;
          const bz = b.crash ? b.crash.z : b.pz;
          if (Math.abs(ax - bx) > 6 || Math.abs(az - bz) > 6) continue;
          const A = this.#body(a, this._bA);
          const B = this.#body(b, this._bB);
          const impact = this.#contact(A, B);
          if (impact < 0) continue;
          const wreckMoving = (a.crash && hyp(a.crash.vx, a.crash.vz) > 2) || (b.crash && hyp(b.crash.vx, b.crash.vz) > 2);
          if (impact > 7 || wreckMoving) {
            this.#knockCar(a, A, impact);
            this.#knockCar(b, B, impact);
            if (impact > 2.5 && P) {
              const d = hyp(ax - P.x, az - P.z);
              if (d < 90) crashSound(Math.min(1, impact / 18), d);
            }
          } else {
            // near miss / nudge: the one behind (or the one on the smaller road) stops;
            // a parked wreck just blocks
            if (a.crash && !b.crash) b.v = 0;
            else if (b.crash && !a.crash) a.v = 0;
            else {
              const behind = (bx - ax) * a.hx + (bz - az) * a.hz > 0 ? a : b;
              behind.v = 0;
              behind.acc = 0;
              behind.dist -= 0.3;
            }
          }
        }
      }
    }
  }

  // Contact body of a car, written into the reused `out`.
  #body(car, out) {
    const c = car.crash;
    out.x = c ? c.x : car.px;
    out.z = c ? c.z : car.pz;
    out.hx = car.hx;
    out.hz = car.hz;
    out.vx = c ? c.vx : car.hx * car.v;
    out.vz = c ? c.vz : car.hz * car.v;
    out.len = car.len;
    out.wid = car.wid;
    out.mass = car.mass;
    out.dx = out.dz = out.ivx = out.ivz = out.w = 0;
    return out;
  }

  // Player hooted: the car ahead in our direction (within ~35 m) makes way.
  // Multi-lane: it moves over a lane if clear; otherwise it hurries along,
  // or on a narrow road pulls to the kerb and lets us pass. Nobody runs a
  // red robot for a hoot, and cops ignore it.
  playerHoot(px, pz, hx, hz) {
    let best = null;
    let bd = 36;
    for (const bucket of this.buckets) for (const car of bucket) {
      if (!car.edge || car.crash || car.cop) continue;
      const dx = car.px - px;
      const dz = car.pz - pz;
      const ahead = dx * hx + dz * hz;
      if (ahead < 3 || ahead > bd) continue;
      if (Math.abs(dx * hz - dz * hx) > 4) continue;
      if (car.hx * hx + car.hz * hz < 0.6) continue;
      best = car;
      bd = ahead;
    }
    if (!best) return false;
    best.hooted = 4 + this.rng() * 2;
    return true;
  }

  update(dt, px, pz) {
    // auto lights: dusk / night (the day-night cycle and Time of day setting
    // drive WORLD.night) or heavy rain / a storm
    const dark = Math.max(WORLD.night.value, this.wet > 0.6 ? 0.5 : 0);
    const night = dark > 0.08;
    updateCarLamps();
    let pn = 0; // number plates drawn
    this.time = (this.time || 0) + dt;
    this.pullCd -= dt;
    this._px = px;
    this._pz = pz;
    this._frOk = false;
    if (this.camera) {
      if (!this._fr) {
        this._fr = new THREE.Frustum();
        this._frM = new THREE.Matrix4();
        this._frS = new THREE.Sphere(new THREE.Vector3(), 4);
      }
      this.camera.updateMatrixWorld();
      this._frM.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
      this._fr.setFromProjectionMatrix(this._frM);
      this._frOk = true;
    }
    const blinkOn = this.time % 0.8 < 0.42;
    if (!this.ids) {
      this.ids = true;
      let n = 0;
      for (const bucket of this.buckets) for (const car of bucket) car.id = n++;
    }
    this.#hash();
    // far cars (> FAR_DRIVE m) think every other frame, with both frames' time
    const fr = (this._driveFrame = (this._driveFrame || 0) + 1);
    for (const bucket of this.buckets) {
      for (const car of bucket) {
        if (car.crash) this.#slide(car, dt);
        else if (car.posd) {
          const fx = car.px - px;
          const fz = car.pz - pz;
          if (fx * fx + fz * fz > FAR_DRIVE2 && !car.pull && ((car.id + fr) & 1) === 1 && car.skipDt === 0) car.skipDt = dt;
          else {
            this.#drive(car, dt + car.skipDt);
            car.skipDt = 0;
          }
        } else car.dist += car.v * dt;
      }
    }
    this.#collisions(dt);
    if (this.pullLog) this.#stopWatch(dt);

    let li = 0;
    let bri = 0; // brake lamps drawn
    let di = 0; // taxi doors drawn
    const D = this.doors;
    // police: every cop draws the Polo / Hilux GLB (nearest few at full
    // detail, the rest its far LOD); the code-made van only if the GLBs failed
    const pol = this.police;
    pol.begin(dt);
    if (pol.ready) this.#policeNear(px, pz);
    const polOld = !pol.ready && pol.failed; // models failed to load: old van
    const clog = this.copLog;
    let bi = 0;
    // budget phones: full HD model for the nearest few cars only
    const hdCut2 = hdNearCut2(this.buckets, px, pz, GFX.caps.hdCars);
    for (let b = 0; b < this.buckets.length; b++) {
      const bucket = this.buckets[b];
      const parts = this.meshes[b];
      const hd = this.hd[b];
      if (hd) hd.ni = hd.fi = hd.wi = 0;
      for (let i = 0; i < bucket.length; i++) {
        const car = bucket[i];
        let cx;
        let cz;
        let y;
        let yaw;
        if (car.crash) {
          const c = car.crash;
          // tidy up wrecks once they're well behind you
          const far = hyp(c.x - px, c.z - pz);
          // (only once it is out of view and past POP_MIN: no wreck vanishes in front of you)
          if (far > 800 || (c.t > 25 && far > POP_MIN && !this.#inView(c.x, c.z, c.y !== undefined ? c.y : car.py))) {
            if (this.#relocate(car, px, pz)) {
              car.crash = null;
              car.dmg = 0;
              car.blink = 0;
            }
          }
        }
        if (car.crash) {
          const c = car.crash;
          cx = c.x;
          cz = c.z;
          yaw = c.yaw;
          const near = this.roads.nearestRoad ? null : null;
          y = c.y !== undefined ? c.y : this.hf.heightAt(cx, cz);
          car.hx = Math.sin(yaw);
          car.hz = Math.cos(yaw);
          car.px = cx;
          car.pz = cz;
          car.posd = true;
          void near;
        } else {
          let guard = 0;
          while (car.dist > car.edge.road.len && guard++ < 4) this.#advance(car);
          const pp = pointAlong(car.edge.road, car.dir, car.dist, this._pp);
          let rx = pp.x + pp.fz * car.lane;
          let rz = pp.z - pp.fx * car.lane;
          const away = hyp(rx - px, rz - pz);
          // far car: respawn nearer, but only out of view (the radius shrinks
          // when the area gets busy, which must not wipe cars you can see)
          if ((this.hf.isWater(rx, rz) || (away > 800 - 440 * (this.busy || 0) && (away > 800 || !this.#inView(rx, rz, car.py)))) && this.#relocate(car, px, pz)) {
            pointAlong(car.edge.road, car.dir, car.dist, pp);
            rx = pp.x + pp.fz * car.lane;
            rz = pp.z - pp.fx * car.lane;
          }
          car.cx0 = pp.x;
          car.cz0 = pp.z;
          // the lane path is the target; the body steers after it like a car
          if (!car.placed || Math.abs(car.bx - rx) + Math.abs(car.bz - rz) > 12) {
            car.placed = true;
            car.bx = rx;
            car.bz = rz;
            car.yaw = Math.atan2(pp.fx, pp.fz);
            car.steer = 0;
          } else this.#steerBody(car, dt, rx, rz);
          cx = car.bx;
          cz = car.bz;
          car.hx = Math.sin(car.yaw);
          car.hz = Math.cos(car.yaw);
          // Height where the BODY is, not where its lane point is: the body
          // trails the lane point by metres at junctions and corners (and in a
          // pass), so the lane point's height left cars floating or sunk on
          // slopes. The lane profile only picks the layer (deck vs ground).
          // (body's distance along the road = lane point's + how far the body is
          // ahead of it along the path)
          const lag = (cx - rx) * pp.fx + (cz - rz) * pp.fz;
          car.lag = -lag; // + = the lane point is ahead of the body (#drive holds it back)
          let along = (car.dir > 0 ? car.dist : car.edge.road.len - car.dist) + car.dir * lag;
          // An elevated road's profile only spans its raised pieces; off its
          // ends roadHeightAt drops to the terrain, so a car on the deck or
          // junction disc just past them sank to the ground under the bridge
          // (or flew off it). Clamp onto the profile so the hint stays on the
          // deck layer; #deckY then snaps to the drawn surface.
          const prof = car.edge.road.prof;
          if (prof) {
            const d0 = prof.d[0];
            const d1 = prof.d[prof.d.length - 1];
            // only just past an end (the junction / abutment there); further
            // away the road is back on the ground
            if (along < d0 && along > d0 - 20) along = d0;
            else if (along > d1 && along < d1 + 20) along = d1;
          }
          const yHint = this.roads.roadHeightAt ? this.roads.roadHeightAt(car.edge.road, along, cx, cz) : this.hf.heightAt(cx, cz);
          y = this.#deckY(car.edge.road, cx, cz, yHint);
          car.py = y;
          car.px = cx;
          car.pz = cz;
          car.posd = true;
          yaw = car.yaw;
        }
        // performance safety: at density < 1 a share of the FAR cars is not
        // drawn (still driven, so nothing pops or ghosts near the player)
        // The share is per car with hysteresis and only changes out of view
        // (the frame-rate guard moves density up and down every few seconds;
        // a fixed 110 m line used to flick queued cars at robots on and off)
        const dens = this.density ?? 1;
        const want = dens < 0.999 && (car.id % 20) >= dens * 20;
        if (want || car.hid) {
          const d = Math.sqrt((cx - px) * (cx - px) + (cz - pz) * (cz - pz));
          const seen = this.#inView(cx, cz, y);
          if (car.hid) {
            if (d < 130 || (!seen && (!want || d < SHOW_NEAR))) car.hid = false;
          } else if (want && d > HIDE_FAR && !seen) car.hid = true;
        }
        const hide = car.hid;
        if (!car.dmg) {
          // upright car: yaw about Y + position, written straight into the
          // matrix (no Vector3/Quaternion calls boxing numbers per car)
          const me = this.matrix.elements;
          const cyw = Math.cos(yaw);
          const syw = Math.sin(yaw);
          me[0] = cyw;
          me[1] = 0;
          me[2] = -syw;
          me[3] = 0;
          me[4] = 0;
          me[5] = 1;
          me[6] = 0;
          me[7] = 0;
          me[8] = syw;
          me[9] = 0;
          me[10] = cyw;
          me[11] = 0;
          me[12] = cx;
          me[13] = y;
          me[14] = cz;
          me[15] = 1;
        } else {
          this.pos.set(cx, y, cz);
          this.quat.setFromAxisAngle(this.axis, yaw);
          // battered: sits a little crooked
          this.tilt = this.tilt || new THREE.Quaternion();
          this.tiltE = this.tiltE || new THREE.Euler();
          this.tiltE.set(car.dmg * 0.05, 0, ((car.id % 2) - 0.5) * car.dmg * 0.09);
          this.tilt.setFromEuler(this.tiltE);
          this.quat.multiply(this.tilt);
          this.matrix.compose(this.pos, this.quat, this.scale);
        }
        if (hide) {
          // collapse to a point: no pixels drawn (wheels follow the zero matrix)
          const me = this.matrix.elements;
          for (let q = 0; q < 11; q++) me[q] = 0;
        }
        if (!hd && car.cop && !polOld) {
          // (non-HD fallback types) the cop draws the police GLB; its old
          // code-made parts collapse to a point like a hidden car
          if (!hide && pol.ready) pol.push(car.pol, this.matrix, car.lights || car.pull > 0, car.id * 0.37, car.polNear);
          const me = this.matrix.elements;
          for (let q = 0; q < 11; q++) me[q] = 0;
        }
        for (let pi = 0; pi < parts.length; pi++) parts[pi].setMatrixAt(i, this.matrix);
        if (hd) {
          for (let pi = 0; pi < hd.always.length; pi++) hd.always[pi].setMatrixAt(i, this.matrix);
          if (hide) continue;
          const nd2 = (cx - px) * (cx - px) + (cz - pz) * (cz - pz);
          if (clog && car.cop && polOld) clog.push(car.id, 'van', Math.round(Math.sqrt(nd2)));
          if (car.cop && !polOld) {
            // never the code-made van while the GLBs are loading or loaded:
            // until they are in (they load on the loading screen) the cop is
            // simply not drawn
            const near = car.polNear || (car.crash !== null && nd2 < policeNearDist() ** 2);
            // full model: its wheels (cut out at load, police.js) roll and steer
            if (near && pol.ready) {
              const moved = car.wx !== car.wx ? 0 : hyp(cx - car.wx, cz - car.wz); // NaN = first frame
              car.wx = cx;
              car.wz = cz;
              if (moved < 5) car.wa = ((car.wa || 0) + moved / pol.wheelR(car.pol)) % (Math.PI * 2);
            } else car.wx = NaN; // far LOD: wheels are part of the model (static)
            const how = pol.ready && pol.push(car.pol, this.matrix, car.lights || car.pull > 0, car.id * 0.37, near, car.wa || 0, car.crash ? 0 : car.steer || 0) ? (pol.lastNear ? 'glb' : 'glb-far') : 'hidden';
            if (clog) clog.push(car.id, how, Math.round(Math.sqrt(nd2)));
          } else if (nd2 < hd.near2 && nd2 <= hdCut2) {
            hd.hi.setMatrixAt(hd.ni, this.matrix);
            hd.hi.setColorAt(hd.ni, car.paint);
            this.#wheels(b, hd.wi++, car, cx, cz);
            pn = pushPlates(this.plates, pn, this.matrix, hd, car.id);
            hd.ni++;
          } else {
            hd.lo.setMatrixAt(hd.fi, this.matrix);
            hd.lo.setColorAt(hd.fi, car.paint);
            hd.fi++;
            // light body, but still real rolling wheels within 75 m so cars
            // don't look dragged along the road (28 Nov 2026, Sandile)
            if (nd2 < hd.near2) this.#wheels(b, hd.wi++, car, cx, cz);
            else car.wx = NaN;
          }
          const brake = car.braking && !car.crash && nd2 < 40000;
          if (night || brake) {
            this._lm = this._lm || new THREE.Matrix4();
            this._lm.multiplyMatrices(this.matrix, hd.lampAdj);
            if (night) this.lamps.setMatrixAt(li++, this._lm);
            if (brake) this.brakes.setMatrixAt(bri++, this._lm);
          }
        } else {
          this.#wheels(b, i, car, cx, cz);
          if (hide) continue;
          if (night) this.lamps.setMatrixAt(li++, this.matrix);
          if (car.braking && !car.crash && (cx - px) * (cx - px) + (cz - pz) * (cz - pz) < 40000) this.brakes.setMatrixAt(bri++, this.matrix);
          // taxi standing with its sliding door open (near the player only)
          if (D && D.b === b && car.door > 0.01 && di < 8 && (cx - px) * (cx - px) + (cz - pz) * (cz - pz) < 22500) {
            D.hole.setMatrixAt(di, this.matrix);
            slideOffset(car.door, D.spec, D.off);
            D.m.makeTranslation(D.off[0], 0, D.off[1]);
            D.panel.setMatrixAt(di, D.m.premultiply(this.matrix));
            di++;
          }
        }
        // indicators / hazards: amber flashes at the four corners
        if (car.blink && blinkOn && bi < this.blinkMax - 4) {
          const hx = car.hx;
          const hz = car.hz;
          const lx = hz;
          const lz = -hx;
          const fl = car.len * 0.5 - 0.1;
          const sw = car.wid * 0.5 - 0.05;
          const s0 = car.blink === 2 ? -1 : car.blink;
          const s1 = car.blink === 2 ? 1 : car.blink;
          for (let side = s0; side <= s1; side += 2) {
            // side -1 = left: +lane offset is the driver's left
            const s = side < 0 ? 1 : -1;
            for (let fi = 0; fi < 2; fi++) {
              const f = fi === 0 ? fl : -fl;
              // the car's rotation, moved to this corner
              const me = this.matrix.elements;
              const ba = this.blinkers.instanceMatrix.array;
              const o = bi++ * 16;
              for (let q = 0; q < 12; q++) ba[o + q] = me[q];
              ba[o + 12] = cx + hx * f + lx * sw * s;
              ba[o + 13] = y + 0.75;
              ba[o + 14] = cz + hz * f + lz * sw * s;
              ba[o + 15] = 1;
            }
          }
        }
      }
      for (let pi = 0; pi < parts.length; pi++) {
        parts[pi].count = bucket.length;
        parts[pi].instanceMatrix.needsUpdate = true;
      }
      const wm = this.wheelMeshes[b];
      wm.count = (hd ? hd.wi : bucket.length) * 4;
      wm.instanceMatrix.needsUpdate = true;
      if (hd) {
        for (const m of hd.always) {
          m.count = bucket.length;
          m.instanceMatrix.needsUpdate = true;
        }
        for (const m of [hd.hi, hd.lo]) {
          m.count = m === hd.hi ? hd.ni : hd.fi;
          m.visible = m.count > 0;
          m.instanceMatrix.needsUpdate = true;
          m.instanceColor.needsUpdate = true;
        }
      }
    }
    pol.end(WORLD.night.value);
    this.plates.count = pn;
    this.plates.visible = pn > 0;
    if (pn) {
      this.plates.instanceMatrix.needsUpdate = true;
      this.plates.userData.cell.needsUpdate = true;
    }
    this.lamps.count = li;
    this.lamps.visible = li > 0;
    this.lamps.material.opacity = Math.min(1, 0.4 + dark * 1.2);
    if (li) this.lamps.instanceMatrix.needsUpdate = true;
    this.brakes.count = bri;
    this.brakes.visible = bri > 0;
    this.brakes.material.opacity = night ? 1 : 0.8;
    if (bri) this.brakes.instanceMatrix.needsUpdate = true;
    if (D) {
      for (const m of [D.panel, D.hole]) {
        m.count = di;
        m.visible = di > 0;
        if (di) m.instanceMatrix.needsUpdate = true;
      }
    }
    this.blinkers.count = bi;
    this.blinkers.visible = bi > 0;
    if (bi) this.blinkers.instanceMatrix.needsUpdate = true;
  }
  // Height of the DRAWN road surface at (x, z): the road pieces / junction
  // discs from the roads' surface index (what the asphalt mesh is built from;
  // it can sit ~0.5 m off the terrain + lift that roadHeightAt samples).
  // Of the surfaces there, the one closest to `hint` (the lane profile, which
  // knows deck vs ground), own road first. Same rules as roads.surfaceAt but
  // without its per-call closure, so nothing allocates.
  #deckY(road, x, z, hint) {
    const R = this.roads;
    if (!R.sGrid) return hint;
    const SC = R.sCell;
    const list = R.sGrid.get(Math.floor(x / SC) * 100000 + Math.floor(z / SC));
    if (!list) return hint;
    let best = hint;
    let bestScore = 2.5; // never snap more than this far off the profile
    for (let k = 0; k < list.length; k++) {
      const item = list[k];
      let yc;
      let own = false;
      let pen = 0;
      if (item.node) {
        const nd = item.node;
        const dx = x - nd.x;
        const dz = z - nd.z;
        if (dx * dx + dz * dz > nd.r * nd.r) continue;
        yc = junctionY(nd, x, z);
      } else {
        const pc = item.pc;
        const sp = pc.s;
        const i = item.i;
        const ax = sp.xs[i - 1];
        const az = sp.zs[i - 1];
        const dx = sp.xs[i] - ax;
        const dz = sp.zs[i] - az;
        const l2 = dx * dx + dz * dz;
        if (l2 < 1e-6) continue;
        const t = ((x - ax) * dx + (z - az) * dz) / l2;
        if (t < -0.02 || t > 1.02) continue;
        const lat = ((x - ax) * dz - (z - az) * dx) / Math.sqrt(l2);
        // a wheel over the kerb when a corner is cut still counts (the
        // pavement beside the road is drawn at about road height)
        const out = (lat < 0 ? -lat : lat) - pc.hw;
        if (out > 3.5) continue;
        const tc = t < 0 ? 0 : t > 1 ? 1 : t;
        yc = sp.ys[i - 1] + (sp.ys[i] - sp.ys[i - 1]) * tc;
        if (out > 0.3) {
          yc += 0.16; // KERB_H: on the pavement
          pen = 0.8;
        }
        own = pc.road === road;
      }
      const score = Math.abs(yc - hint) - (own ? 0.6 : 0) + pen;
      if (score < bestScore) {
        bestScore = score;
        best = yc;
      }
    }
    return best;
  }

  // Point on the lane path `d` m ahead of the car (into the next road at a
  // junction), written into `out` with the path heading.
  #ahead(car, d, out) {
    const road = car.edge.road;
    const s = car.dist + d;
    if (s <= road.len || !car.next) {
      pointAlong(road, car.dir, Math.min(s, road.len), out);
      out.x += out.fz * car.lane;
      out.z -= out.fx * car.lane;
      return out;
    }
    const nr = car.next[0].road;
    let off = car.lane;
    if (nr !== road) {
      const nl = this.roads.lanesPerDir ? this.roads.lanesPerDir(nr) : 1;
      off = this.#laneOff(nr, Math.min(car.laneIdx, nl - 1));
    } else if (car.next[1] !== car.dir) off = this.#laneOff(road, 0);
    pointAlong(nr, car.next[1], s - road.len, out);
    out.x += out.fz * off;
    out.z -= out.fx * off;
    return out;
  }

  // Bicycle model: pure-pursuit steering at a look-ahead point on the lane
  // path, wheel angle limited by lock, turn rate and grip; the body only ever
  // moves along its own heading (no sideways sliding).
  #steerBody(car, dt, rx, rz) {
    const hx = Math.sin(car.yaw);
    const hz = Math.cos(car.yaw);
    // keep the body level with its point on the path (longitudinally)
    const eAlong = (rx - car.bx) * hx + (rz - car.bz) * hz;
    let vb = car.v + eAlong * 1.5;
    if (vb < 0) vb = 0;
    if (vb > car.v + 4) vb = car.v + 4;
    if (car.v < 0.05 && Math.abs(eAlong) < 0.3) vb = 0;
    // short look-ahead at town speeds so tight corners are not cut over the kerb
    const ld = clamp(2.5 + car.v * 0.7, 3.5, 22);
    const t = this.#ahead(car, ld, this._ta);
    const dx = t.x - car.bx;
    const dz = t.z - car.bz;
    const l2 = Math.max(4, dx * dx + dz * dz);
    const latL = dx * hz - dz * hx; // + = target to our left (yaw grows to the left)
    let want = Math.atan((2 * WB * latL) / l2);
    // speed for the curve ahead: path bend over the next stretch + the wheel we need now
    const pv = Math.max(14, car.v * 1.8);
    const q = this.#ahead(car, pv, this._tq);
    const dot = clamp(q.fx * hx + q.fz * hz, -1, 1);
    const bend = Math.acos(dot);
    const rBend = bend > 0.02 ? pv / bend : 1e4;
    const rNow = WB / Math.max(0.01, Math.tan(Math.min(STEER_MAX, Math.abs(want))));
    car.vCurve = Math.sqrt(A_LAT * Math.max(4, Math.min(rBend, rNow * 1.4)));
    // limits: lock, grip at this speed, and how fast the wheel can turn
    const gripLim = Math.atan((A_LAT * 1.8 * WB) / Math.max(1, vb * vb));
    const lim = Math.min(STEER_MAX, gripLim);
    if (want > lim) want = lim;
    else if (want < -lim) want = -lim;
    const ds = STEER_RATE * dt;
    car.steer += Math.max(-ds, Math.min(ds, want - car.steer));
    car.yaw += (vb / WB) * Math.tan(car.steer) * dt;
    const nhx = Math.sin(car.yaw);
    const nhz = Math.cos(car.yaw);
    car.bx += nhx * vb * dt;
    car.bz += nhz * vb * dt;
    car.vb = vb;
  }

  // Screenshot / debug hook: show one car of each type at the given poses
  // ([{ b, x, y, z, yaw }]); the next update() puts traffic back.
  poseShowcase(list) {
    let li = 0;
    let pn = 0;
    const q = new THREE.Quaternion();
    for (const L of list) {
      const b = L.b;
      const car = this.buckets[b][0];
      if (!car) continue;
      this.matrix.compose(this.pos.set(L.x, L.y, L.z), q.setFromAxisAngle(this.axis, L.yaw), this.scale);
      const hd = this.hd[b];
      for (const m of this.meshes[b]) m.count = 0;
      if (hd) {
        for (const m of hd.always) {
          m.setMatrixAt(0, this.matrix);
          m.count = 1;
          m.instanceMatrix.needsUpdate = true;
        }
        hd.hi.setMatrixAt(0, this.matrix);
        hd.hi.setColorAt(0, car.paint);
        hd.hi.count = 1;
        hd.hi.visible = true;
        hd.hi.instanceMatrix.needsUpdate = hd.hi.instanceColor.needsUpdate = true;
        hd.lo.count = 0;
        pn = pushPlates(this.plates, pn, this.matrix, hd, car.id);
      } else {
        for (const m of this.meshes[b]) {
          m.setMatrixAt(0, this.matrix);
          m.count = 1;
          m.instanceMatrix.needsUpdate = true;
        }
      }
      car.wx = NaN;
      car.steer = 0;
      this.#wheels(b, 0, car, L.x, L.z);
      this.wheelMeshes[b].count = 4;
      this.wheelMeshes[b].instanceMatrix.needsUpdate = true;
      this._lm = this._lm || new THREE.Matrix4();
      this.lamps.setMatrixAt(li++, hd ? this._lm.multiplyMatrices(this.matrix, hd.lampAdj) : this.matrix);
    }
    this.lamps.count = li;
    this.lamps.visible = WORLD.night.value > 0.15;
    this.lamps.instanceMatrix.needsUpdate = true;
    this.plates.count = pn;
    this.plates.visible = pn > 0;
    this.plates.instanceMatrix.needsUpdate = true;
    this.plates.userData.cell.needsUpdate = true;
    this.blinkers.count = 0;
  }

  // four rolling wheels per car, placed off the car's own matrix (this.matrix)
  #wheels(b, i, car, cx, cz) {
    const wm = this.wheelMeshes[b];
    const L = wm.userData.layout;
    const moved = car.wx !== car.wx ? 0 : hyp(cx - car.wx, cz - car.wz); // NaN = first frame
    car.wx = cx;
    car.wz = cz;
    if (moved < 5) car.wa = (car.wa || 0) + moved / L.r;
    // wheel = car * T(sx*track, r, sz*base) * Ry(steer, front) * Ry(pi, left side)
    //         * Rx(±spin) * S(r), written straight into the instance buffer
    // (same result as the Matrix4 chain, without boxing a number per call)
    const e = this.matrix.elements;
    const arr = wm.instanceMatrix.array;
    const r = L.r;
    let k = i * 4;
    for (let sx = 1; sx >= -1; sx -= 2) {
      const a = sx < 0 ? -car.wa : car.wa;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (let sz = 1; sz >= -1; sz -= 2) {
        const th = (sz > 0 ? car.steer : 0) + (sx < 0 ? Math.PI : 0);
        const ct = Math.cos(th);
        const st = Math.sin(th);
        // local 3x3 (columns) = Ry(th) * Rx(a), scaled by r
        const c0x = ct * r;
        const c0z = -st * r;
        const c1x = st * sa * r;
        const c1y = ca * r;
        const c1z = ct * sa * r;
        const c2x = st * ca * r;
        const c2y = -sa * r;
        const c2z = ct * ca * r;
        const tx = sx * L.track;
        const ty = r;
        const tz = sz * L.base + (L.mid || 0);
        const o = k * 16;
        // world column = car 3x3 * local column (c0y = 0)
        arr[o] = e[0] * c0x + e[8] * c0z;
        arr[o + 1] = e[1] * c0x + e[9] * c0z;
        arr[o + 2] = e[2] * c0x + e[10] * c0z;
        arr[o + 3] = 0;
        arr[o + 4] = e[0] * c1x + e[4] * c1y + e[8] * c1z;
        arr[o + 5] = e[1] * c1x + e[5] * c1y + e[9] * c1z;
        arr[o + 6] = e[2] * c1x + e[6] * c1y + e[10] * c1z;
        arr[o + 7] = 0;
        arr[o + 8] = e[0] * c2x + e[4] * c2y + e[8] * c2z;
        arr[o + 9] = e[1] * c2x + e[5] * c2y + e[9] * c2z;
        arr[o + 10] = e[2] * c2x + e[6] * c2y + e[10] * c2z;
        arr[o + 11] = 0;
        arr[o + 12] = e[0] * tx + e[4] * ty + e[8] * tz + e[12];
        arr[o + 13] = e[1] * tx + e[5] * ty + e[9] * tz + e[13];
        arr[o + 14] = e[2] * tx + e[6] * ty + e[10] * tz + e[14];
        arr[o + 15] = 1;
        k++;
      }
    }
  }
}

export { pointAlong };
