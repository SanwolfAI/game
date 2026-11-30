import * as THREE from '../../vendor/three/three.module.js';
import { mergeGeometries } from '../../vendor/three/BufferGeometryUtils.js';
import { makeCarMaterial } from './hdCars.js';

// HD player car: "Low Poly Small car" by scailman (Sketchfab, CC BY 4.0,
// credited in #model-credits and CREDITS.md), src/assets/vehicles/small-car.glb.
//
// The glTF keeps its moving parts as separate nodes (FL/FR/RL/RR_Wheel,
// FL/FR/RL/RR_Door, Steerwheel). They are baked here into a few merged
// meshes so the whole car costs ~17 draw calls with only two materials:
//  - one shared HD car material (hdCars.js makeCarMaterial: vertex colours,
//    per-vertex metalness / roughness, lamps glow at night) for every opaque
//    part, paint baked into the vertex colours
//  - one see-through glass material (single pass, no depth write)
//  - a dark grey wiper material (the model has no wipers; two are built here)
// Parts:
//  - wheels: 'wheelSteer' / 'wheelFixed' > 'wheelSpin' pivots, the same names
//    as the other player cars, so carModels.animateWheels() rolls and steers them
//  - doors: a pivot on the front (hinge) edge of each door, swing ~65°
//  - steering wheel: turns about its own (tilted) column axis
//  - wipers: sweep while it rains, park when dry
// The model is left-hand drive; it is mirrored (x -> -x) into a South
// African right-hand-drive car. It has no text or logos, so mirroring is safe.
// Vehicle space: front = +Z, left = +X, y up, origin on the ground centre.

export const SMALL_CAR = {
  id: 'smallcar',
  file: './src/assets/vehicles/small-car.glb',
  title: 'Low Poly Small car',
  length: 3.5
};

// [paint mask, metalness, roughness, lamp] (same layout as hdCars.js)
const SURF = {
  Chassis: [1, 0.35, 0.3, 0],
  Tire: [0, 0, 0.9, 0],
  material: [0, 0.85, 0.28, 0], // the rims
  Handler: [0, 0.6, 0.3, 0],
  InteriorPanel: [0, 0, 0.75, 0],
  InteriorPanel_0: [0, 0, 0.8, 0],
  Bumpers: [0, 0, 0.62, 0],
  Turn_lights: [0, 0.2, 0.2, 0.35],
  Mirror: [0, 0.9, 0.1, 0],
  Front_lights: [0, 0.5, 0.06, 1],
  Brake_lights: [0, 0.2, 0.18, 1]
};
const SURF_DEFAULT = [0, 0, 0.6, 0];

const DOOR_OPEN = (65 * Math.PI) / 180;
const DOOR_TIME = 0.5; // seconds for a full swing
const WIPE_MAX = 1.72; // ~98° sweep
const WIPE_HZ = 0.9; // full back-and-forth cycles per second
const WHEEL_TURN = 2.4; // steering wheel radians per unit of steer (as cockpit.js)

let glassMat = null;
let wiperMat = null;
function glassMaterial() {
  if (glassMat) return glassMat;
  glassMat = new THREE.MeshStandardMaterial({
    color: 0x1c2630,
    transparent: true,
    opacity: 0.22,
    roughness: 0.05,
    metalness: 0.1,
    envMapIntensity: 1.6,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  // both faces in ONE draw (not the default back-then-front two passes)
  glassMat.forceSinglePass = true;
  glassMat.name = 'smallcar-glass';
  return glassMat;
}
function wiperMaterial() {
  if (wiperMat) return wiperMat;
  wiperMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.55, metalness: 0.25 });
  wiperMat.name = 'smallcar-wiper';
  return wiperMat;
}

const isGlass = (m) => /window/i.test((m && m.name) || '');

// glTF world space -> vehicle space: mirror x (LHD -> RHD), scale, ground centre
function vehicleSpace(scene, length) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  const s = length / size.z;
  const M = new THREE.Matrix4().makeScale(-s, s, s).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z));
  return { M, s };
}

// Bake meshes into one non-indexed geometry in vehicle space, minus `origin`,
// with HD car vertex colours (paint baked in) and the "surf" attribute.
function bake(meshes, M, origin, paint) {
  const list = [];
  const W = new THREE.Matrix4();
  for (const o of meshes) {
    let g = o.geometry.clone();
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    W.multiplyMatrices(M, o.matrixWorld);
    g.applyMatrix4(W);
    if (origin) g.translate(-origin.x, -origin.y, -origin.z);
    if (!g.attributes.normal) g.computeVertexNormals();
    // the mirror flips the winding: swap two corners of every triangle so
    // front faces stay front faces (lighting on double-sided parts)
    const p = g.attributes.position.array;
    const nr = g.attributes.normal.array;
    for (let i = 0; i < p.length; i += 9) {
      for (let k = 0; k < 3; k++) {
        let t = p[i + 3 + k];
        p[i + 3 + k] = p[i + 6 + k];
        p[i + 6 + k] = t;
        t = nr[i + 3 + k];
        nr[i + 3 + k] = nr[i + 6 + k];
        nr[i + 6 + k] = t;
      }
    }
    const n = g.attributes.position.count;
    const name = (o.material && o.material.name) || '';
    const surf = SURF[name] || SURF_DEFAULT;
    const col = surf[0] > 0.5 && paint ? paint : o.material && o.material.color ? o.material.color : new THREE.Color(1, 1, 1);
    const ca = new Float32Array(n * 3);
    const sa = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      ca[i * 3] = col.r;
      ca[i * 3 + 1] = col.g;
      ca[i * 3 + 2] = col.b;
      sa[i * 4] = surf[0];
      sa[i * 4 + 1] = surf[1];
      sa[i * 4 + 2] = surf[2];
      sa[i * 4 + 3] = surf[3];
    }
    g.setAttribute('color', new THREE.BufferAttribute(ca, 3));
    g.setAttribute('surf', new THREE.BufferAttribute(sa, 4));
    list.push(g);
  }
  if (!list.length) return null;
  const merged = list.length === 1 ? list[0] : mergeGeometries(list);
  merged.computeBoundingSphere();
  return merged;
}

function meshesUnder(node, filter) {
  const out = [];
  node.traverse((o) => {
    if (o.isMesh && (!filter || filter(o))) out.push(o);
  });
  return out;
}

// world-space box of `meshes` in vehicle space
function boxOf(meshes, M) {
  const b = new THREE.Box3();
  const t = new THREE.Box3();
  const W = new THREE.Matrix4();
  for (const o of meshes) {
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    W.multiplyMatrices(M, o.matrixWorld);
    t.copy(o.geometry.boundingBox).applyMatrix4(W);
    b.union(t);
  }
  return b;
}

// One wiper: arm + blade + pivot cap along local +X (length L), lying in the
// local XY plane (the glass), local +Z = out of the glass.
function wiperGeometry(L) {
  const arm = new THREE.BoxGeometry(L, 0.016, 0.012);
  arm.translate(L / 2, 0, 0.012);
  const blade = new THREE.BoxGeometry(L * 0.86, 0.012, 0.02);
  blade.translate(L * 0.55, 0.004, 0.004);
  const cap = new THREE.CylinderGeometry(0.02, 0.022, 0.03, 10);
  cap.rotateX(Math.PI / 2);
  cap.translate(0, 0, 0.012);
  const parts = [arm, blade, cap].map((g) => {
    const ng = g.toNonIndexed();
    ng.deleteAttribute('uv');
    return ng;
  });
  return mergeGeometries(parts);
}

// Build the car. Returns a Group with userData.size / lamps (for carLights),
// userData.cockpit (driver eye + mirror layout for the driver view) and
// userData.parts (the animated pieces, see SmallCarParts).
export function prepareSmallCar(gltf, paintHex) {
  const scene = gltf.scene;
  const { M } = vehicleSpace(scene, SMALL_CAR.length);
  const paint = new THREE.Color(paintHex || 0x2f6fb5);
  const opaque = makeCarMaterial(true);
  opaque.side = THREE.DoubleSide; // the low-poly model has single-sided panels
  opaque.name = 'smallcar-body';
  const glass = glassMaterial();
  const root = new THREE.Group();
  root.name = 'smallcar';

  const moving = new Set();
  const node = (n) => scene.getObjectByName(n);
  for (const n of ['FL_Wheel', 'FR_Wheel', 'RL_Wheel', 'RR_Wheel', 'FL_Door', 'FR_Door', 'RL_Door', 'RR_Door', 'Steerwheel']) {
    const o = node(n);
    if (o) o.traverse((c) => moving.add(c));
  }

  // ---- static body: opaque + glass
  const body = meshesUnder(scene, (o) => !moving.has(o));
  const bodyOpaque = bake(body.filter((o) => !isGlass(o.material)), M, null, paint);
  const bodyGlassMeshes = body.filter((o) => isGlass(o.material));
  const bodyGlass = bake(bodyGlassMeshes, M, null, null);
  if (bodyOpaque) root.add(new THREE.Mesh(bodyOpaque, opaque));
  if (bodyGlass) {
    const gm = new THREE.Mesh(bodyGlass, glass);
    gm.renderOrder = 2;
    root.add(gm);
  }

  // ---- wheels
  const P = new THREE.Vector3();
  for (const n of ['FL_Wheel', 'FR_Wheel', 'RL_Wheel', 'RR_Wheel']) {
    const w = node(n);
    if (!w) continue;
    const ms = meshesUnder(w);
    const box = boxOf(ms, M);
    box.getCenter(P);
    const steer = new THREE.Group();
    steer.name = n[0] === 'F' ? 'wheelSteer' : 'wheelFixed';
    steer.position.copy(P);
    const spin = new THREE.Group();
    spin.name = 'wheelSpin';
    spin.userData.radius = Math.max(0.2, (box.max.y - box.min.y) / 2);
    spin.add(new THREE.Mesh(bake(ms, M, P, paint), opaque));
    steer.add(spin);
    root.add(steer);
  }

  // ---- doors: pivot on the hinge (front) edge, swing the rear edge outward
  const doors = [];
  for (const n of ['FL_Door', 'FR_Door', 'RL_Door', 'RR_Door']) {
    const d = node(n);
    if (!d) continue;
    const ms = meshesUnder(d);
    const box = boxOf(ms, M);
    const o = new THREE.Vector3().setFromMatrixPosition(d.matrixWorld).applyMatrix4(M);
    // hinge: the node origin across, the front edge of the door along the car
    const hinge = new THREE.Vector3(o.x, o.y, box.max.z);
    const side = Math.sign(box.getCenter(P).x) || 1; // +1 = left (+X)
    const pivot = new THREE.Group();
    pivot.name = 'door';
    pivot.position.copy(hinge);
    const op = bake(ms.filter((m) => !isGlass(m.material)), M, hinge, paint);
    const gl = bake(ms.filter((m) => isGlass(m.material)), M, hinge, null);
    if (op) pivot.add(new THREE.Mesh(op, opaque));
    if (gl) {
      const gm = new THREE.Mesh(gl, glass);
      gm.renderOrder = 2;
      pivot.add(gm);
    }
    root.add(pivot);
    // rotation about +Y by -a moves a point behind the hinge toward +X
    doors.push({ pivot, sign: -side, side, front: n[0] === 'F', open: 0, target: 0, closeIn: 0 });
  }

  // ---- steering wheel: rotate about its own column axis
  let wheel = null;
  const sw = node('Steerwheel');
  if (sw) {
    const ms = meshesUnder(sw);
    const box = boxOf(ms, M);
    const c = box.getCenter(new THREE.Vector3());
    // the rim lies in its mesh's local XY plane: the column is local Z
    const rimNode = ms[0].parent || ms[0];
    const axis = new THREE.Vector3(0, 0, 1).transformDirection(rimNode.matrixWorld);
    const lin = new THREE.Matrix3().setFromMatrix4(M);
    axis.applyMatrix3(lin).normalize();
    if (axis.z > 0) axis.negate(); // point back at the driver
    const mesh = new THREE.Mesh(bake(ms, M, c, paint), opaque);
    const holder = new THREE.Group();
    holder.name = 'steeringWheel';
    holder.position.copy(c);
    holder.add(mesh);
    root.add(holder);
    // steer > 0 is left: the top of the rim must move toward +X
    const up = new THREE.Vector3(0, 1, 0);
    const turnDir = new THREE.Vector3().crossVectors(axis, up);
    wheel = { holder, axis, sign: turnDir.x >= 0 ? 1 : -1, centre: c };
  }

  // ---- windscreen (for the wipers and the driver-view mirrors)
  // glass vertices of the front screen: the forward-most band of body glass
  const glassBox = bodyGlass ? (bodyGlass.computeBoundingBox(), bodyGlass.boundingBox.clone()) : null;
  const screen = glassBox ? windscreen(bodyGlass, glassBox) : null;

  // ---- wipers
  const wipers = [];
  if (screen) {
    const { base, top, halfW } = screen;
    const u = new THREE.Vector3().subVectors(top, base);
    const slant = u.length();
    u.normalize();
    const x = new THREE.Vector3(1, 0, 0);
    const nrm = new THREE.Vector3().crossVectors(x, u).normalize(); // out of the glass
    const L = Math.min(halfW * 0.92, slant * 0.88);
    const geo = wiperGeometry(L);
    const basis = new THREE.Matrix4().makeBasis(x, u, nrm);
    // tandem wipers, parked along the base pointing to +X, sweeping up
    for (const px of [-halfW * 0.62, halfW * 0.02]) {
      const mount = new THREE.Group();
      mount.name = 'wiperMount';
      mount.quaternion.setFromRotationMatrix(basis);
      mount.position.set(px, base.y, base.z).addScaledVector(u, 0.05).addScaledVector(nrm, 0.015);
      const arm = new THREE.Mesh(geo, wiperMaterial());
      arm.name = 'wiper';
      mount.add(arm);
      root.add(mount);
      wipers.push(arm);
    }
  }

  // ---- size, lamps, driver view
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  root.userData.size = size;
  const lampBox = (n) => {
    const o = node(n);
    return o ? boxOf(meshesUnder(o), M) : new THREE.Box3();
  };
  root.userData.lamps = { head: lampBox('Front_Lights'), tail: lampBox('Brake_Lights') };

  if (wheel) {
    const c = wheel.centre;
    // seated eye: ~0.5 m behind the rim and ~0.36 m above its centre
    const eye = [c.x, c.y + 0.36, c.z - 0.5];
    const mirrorMs = [];
    for (const n of ['FL_Door', 'FR_Door']) {
      const d = node(n);
      if (d) for (const m of meshesUnder(d)) if (/mirror/i.test(m.material.name || '')) mirrorMs.push(m);
    }
    const mb = mirrorMs.length ? boxOf(mirrorMs, M) : null;
    const wingY = mb ? (mb.min.y + mb.max.y) / 2 : c.y + 0.1;
    const wingZ = mb ? (mb.min.z + mb.max.z) / 2 : c.z + 0.3;
    const roofY = glassBox ? glassBox.max.y - 0.04 : c.y + 0.8;
    const rearY = screen ? screen.top.y - 0.1 : roofY - 0.1;
    const rearZ = screen ? screen.top.z - 0.08 : c.z + 0.2;
    root.userData.cockpit = { eye, fixedLift: 0, hub: wheel.holder, mirror: { rearY, rearZ, roofY, wingY, wingZ, wingZL: wingZ, camZ: wingZ - 0.1 } };
  }

  root.userData.paint = paint.getHex(); // the driver-view bonnet (cockpit.js)
  root.userData.parts = new SmallCarParts(doors, wheel, wipers);
  return root;
}

// Front screen from the body glass: vertices in the forward 30 % of the glass,
// their lowest-front edge (base) and highest-rear edge (top), and half-width.
function windscreen(geo, box) {
  const p = geo.attributes.position.array;
  const zCut = box.max.z - (box.max.z - box.min.z) * 0.3;
  let n = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  let maxX = 0;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 2] < zCut) continue;
    n++;
    if (p[i + 1] < minY) minY = p[i + 1];
    if (p[i + 1] > maxY) maxY = p[i + 1];
  }
  if (!n) return null;
  // base = front-most z at the bottom band, top = z at the top band, centre line
  let zb = -Infinity;
  let zt = Infinity;
  const band = (maxY - minY) * 0.12;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i];
    const y = p[i + 1];
    const z = p[i + 2];
    if (z < zCut) continue;
    if (y < minY + band) {
      if (z > zb) zb = z;
      if (Math.abs(x) > maxX) maxX = Math.abs(x);
    }
    if (y > maxY - band && z < zt) zt = z;
  }
  return { base: new THREE.Vector3(0, minY, zb), top: new THREE.Vector3(0, maxY, zt), halfW: maxX };
}

// The moving parts of one car. update() runs every frame, allocation free.
export class SmallCarParts {
  constructor(doors, wheel, wipers) {
    this.doors = doors;
    this.wheel = wheel;
    this.wipers = wipers;
    this.wipePhase = 0;
    this.wiping = false;
    this.wipeAngle = 0;
    this.doorsMoving = false;
  }

  get anyDoorOpen() {
    for (const d of this.doors) if (d.target > 0 || d.open > 0.001) return true;
    return false;
  }

  // open the front door on `side` (+1 left / -1 right); close it again after
  // `closeAfter` seconds (0 = stay open)
  openDoor(side, closeAfter = 1.2) {
    for (const d of this.doors) {
      if (d.front && d.side === side) {
        d.target = 1;
        d.closeIn = closeAfter;
      }
    }
  }

  // Doors button: all open, or all shut if any is open
  toggleDoors() {
    const open = !this.doors.some((d) => d.target > 0);
    for (const d of this.doors) {
      d.target = open ? 1 : 0;
      d.closeIn = 0;
    }
    return open;
  }

  closeAll() {
    for (const d of this.doors) {
      d.target = 0;
      d.closeIn = 0;
    }
  }

  // steer: -1..1 (+ = left); rain: weather rain amount 0..1
  update(dt, steer, rain) {
    // steering wheel
    if (this.wheel) this.wheel.holder.quaternion.setFromAxisAngle(this.wheel.axis, steer * WHEEL_TURN * this.wheel.sign);
    // doors: ease-in-out swing over DOOR_TIME
    const step = dt / DOOR_TIME;
    for (const d of this.doors) {
      if (d.closeIn > 0) {
        d.closeIn -= dt;
        if (d.closeIn <= 0) {
          d.closeIn = 0;
          d.target = 0;
        }
      }
      if (d.open === d.target) continue;
      d.open = d.target > d.open ? Math.min(d.target, d.open + step) : Math.max(d.target, d.open - step);
      const e = d.open * d.open * (3 - 2 * d.open);
      d.pivot.rotation.y = d.sign * DOOR_OPEN * e;
    }
    // wipers: sweep while raining, finish the stroke and park when dry
    if (!this.wipers.length) return;
    const wet = rain > 0.03;
    if (wet) this.wiping = true;
    if (!this.wiping) return;
    this.wipePhase += dt * WIPE_HZ * Math.PI * 2;
    if (this.wipePhase >= Math.PI * 2) {
      this.wipePhase -= Math.PI * 2;
      if (!wet) {
        this.wiping = false;
        this.wipePhase = 0;
      }
    }
    const a = (WIPE_MAX * (1 - Math.cos(this.wipePhase))) / 2;
    for (const w of this.wipers) w.rotation.z = a;
  }
}
