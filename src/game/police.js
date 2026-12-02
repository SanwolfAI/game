import * as THREE from '../../vendor/three/three.module.js';
import { GLTFLoader } from '../../vendor/three/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../../vendor/three/libs/meshopt_decoder.module.js';
import { GFX } from '../core/gfx.js';
import { mergeVertices } from '../../vendor/three/BufferGeometryUtils.js';
import { splitWheels } from './bakedParts.js';

// Police cars in traffic and at police stations: a VW Polo sedan and a Toyota
// Hilux single cab with canopy, both generated with Microsoft TRELLIS.2 (MIT)
// from the owner's reference renders, then re-baked to game size in
// tools outside the repo: Polo 18.8k triangles, Hilux 26.3k, one 1024 webp
// colour map each (clean painted "POLICE" lettering, blue band with yellow
// edges and a plain gold star, NOT the official SAPS emblem), a 512 roughness
// map and a 512 light-bar mask. Metres, wheels on y = 0, nose toward +Z.
//
// Drawing: one InstancedMesh per model and light state (lights off / light
// bar flashing) for the nearest few police cars (2 on budget / PowerVR
// phones), and one far InstancedMesh per model for every other police car: a
// light LOD made at load time FROM THE SAME GLB (vertex clustering, same
// texture and material), so a frame costs at most six police draw calls
// whatever the number of cars. The old code-made SAPS van is never drawn
// while these models are loaded (owner, 2 Dec 2026: cops kept flicking
// between the real model and the box van when the "nearest 2" changed); it
// is only the fallback when the GLB files fail to load. The light bar is a
// cheap emissive flash on the lens texels plus two small blue dots per car;
// no real lights.

export const POLICE_MODELS = [
  // id, file, length, width (for traffic spacing), light bar dots (x, y, z)
  { id: 'polo', file: './src/assets/vehicles/police-polo.glb', L: 4.4, W: 1.75, bar: [0.42, 1.56, -0.25] },
  { id: 'hilux', file: './src/assets/vehicles/police-hilux.glb', L: 5.3, W: 1.86, bar: [0.44, 1.91, 0.05] }
];

function toFloat(geo) {
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(geo.attributes)) {
    const a = geo.attributes[name];
    const f = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) f[i * a.itemSize + k] = a.getComponent(i, k);
    out.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
  }
  out.setIndex(geo.index);
  return out;
}

// how many police cars may draw the full model at once, and how far out
export function policeNearCap() {
  return GFX.caps.budget || GFX.powervr ? 2 : 4;
}
export function policeNearDist() {
  return GFX.caps.budget || GFX.powervr ? 90 : 140;
}

// Light far LOD from the full mesh: vertex clustering on a position grid of
// `cell` metres (plus a coarse UV grid so texture islands stay apart). Each
// cluster becomes one vertex (averaged position / normal / uv); triangles
// that collapse are dropped. Pure maths, a few ms for 20-30k triangles.
export function clusterLod(geo, cell, uvCell = 1 / 8) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal || null;
  const uv = geo.attributes.uv || null;
  const n = pos.count;
  const remap = new Int32Array(n);
  const keys = new Map();
  let acc = []; // per cluster: x y z nx ny nz u v count
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let key = Math.floor(x / cell) + ',' + Math.floor(y / cell) + ',' + Math.floor(z / cell);
    if (uv) key += ',' + Math.floor(uv.getX(i) / uvCell) + ',' + Math.floor(uv.getY(i) / uvCell);
    let c = keys.get(key);
    if (c === undefined) {
      c = keys.size;
      keys.set(key, c);
      acc.push(0, 0, 0, 0, 0, 0, 0, 0, 0);
    }
    remap[i] = c;
    const o = c * 9;
    acc[o] += x;
    acc[o + 1] += y;
    acc[o + 2] += z;
    if (nor) {
      acc[o + 3] += nor.getX(i);
      acc[o + 4] += nor.getY(i);
      acc[o + 5] += nor.getZ(i);
    }
    if (uv) {
      acc[o + 6] += uv.getX(i);
      acc[o + 7] += uv.getY(i);
    }
    acc[o + 8]++;
  }
  const m = keys.size;
  const P = new Float32Array(m * 3);
  const N = nor ? new Float32Array(m * 3) : null;
  const U = uv ? new Float32Array(m * 2) : null;
  for (let c = 0; c < m; c++) {
    const o = c * 9;
    const k = acc[o + 8];
    P[c * 3] = acc[o] / k;
    P[c * 3 + 1] = acc[o + 1] / k;
    P[c * 3 + 2] = acc[o + 2] / k;
    if (N) {
      const l = Math.hypot(acc[o + 3], acc[o + 4], acc[o + 5]) || 1;
      N[c * 3] = acc[o + 3] / l;
      N[c * 3 + 1] = acc[o + 4] / l;
      N[c * 3 + 2] = acc[o + 5] / l;
    }
    if (U) {
      U[c * 2] = acc[o + 6] / k;
      U[c * 2 + 1] = acc[o + 7] / k;
    }
  }
  acc = null;
  const src = geo.index;
  const tri = src ? src.count / 3 : n / 3;
  const idx = [];
  const seen = new Set();
  for (let t = 0; t < tri; t++) {
    const a = remap[src ? src.getX(t * 3) : t * 3];
    const b = remap[src ? src.getX(t * 3 + 1) : t * 3 + 1];
    const c = remap[src ? src.getX(t * 3 + 2) : t * 3 + 2];
    if (a === b || b === c || a === c) continue;
    // drop exact duplicates (same three clusters, same winding)
    const lo = Math.min(a, b, c);
    const key = lo === a ? a * 1e12 + b * 1e6 + c : lo === b ? b * 1e12 + c * 1e6 + a : c * 1e12 + a * 1e6 + b;
    if (seen.has(key)) continue;
    seen.add(key);
    idx.push(a, b, c);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  if (N) out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  if (U) out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  out.setIndex(m > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1));
  if (!N) out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

// Far LOD at roughly 12-20 % of the full triangles: start at 16 cm cells and
// widen until it is light enough (cars past ~90 m are a few dozen pixels).
export function farLod(geometry) {
  const full = (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
  let cell = 0.16;
  let lod = clusterLod(geometry, cell);
  for (let k = 0; k < 4 && lod.index.count / 3 > full * 0.2; k++) {
    lod.dispose();
    cell *= 1.3;
    lod = clusterLod(geometry, cell);
  }
  lod.userData.cell = cell;
  lod.userData.tris = lod.index.count / 3;
  lod.userData.fullTris = full;
  return lod;
}

let loading = null;
let loadedModels = undefined; // undefined = not finished, null = failed, array = ready
// Started during the loading screen (main.js), so traffic and the police
// stations have the models before the first frame; every caller shares it.
export function loadPoliceModels() {
  if (!loading) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loading = Promise.all(
      POLICE_MODELS.map((spec) =>
        loader
          .loadAsync(spec.file)
          .then((gltf) => {
            let mesh = null;
            gltf.scene.traverse((o) => {
              if (o.isMesh && !mesh) mesh = o;
            });
            if (!mesh) return null;
            // the file is quantized (meshopt + KHR_mesh_quantization): the node
            // carries the scale back to metres, so bake it into float positions
            gltf.scene.updateMatrixWorld(true);
            const geometry = toFloat(mesh.geometry);
            geometry.applyMatrix4(mesh.matrixWorld);
            geometry.computeBoundingSphere();
            const lod = farLod(geometry); // far LOD from the whole model (wheels stay baked in)
            // full model: wheels cut out at load (bakedParts.js, the GLB file is
            // not changed) so the nearest few cops roll and steer their wheels;
            // the whole mesh stays if the wheels can't be found
            let body = geometry;
            let wheel = null;
            const split = splitWheels(geometry);
            if (split) {
              body = mergeVertices(split.body);
              body.computeBoundingSphere();
              wheel = { geometry: mergeVertices(split.unit), layout: split.layout };
            }
            const src = mesh.material;
            const base = new THREE.MeshStandardMaterial({
              map: src.map,
              roughnessMap: src.roughnessMap || null,
              roughness: 1,
              metalness: 0,
              envMapIntensity: 1.15
            });
            base.name = 'police-' + spec.id;
            // the flashing variant: same look + light-bar mask glowing blue
            const lit = base.clone();
            lit.name = 'police-lit-' + spec.id;
            lit.emissiveMap = src.emissiveMap || null;
            lit.emissive = new THREE.Color(0, 0, 0);
            lit.emissiveIntensity = 1;
            return { spec, geometry: body, lod, base, lit, wheel };
          })
          .catch((err) => {
            console.warn(`[IZK] police ${spec.id} model unavailable, using the built-in van.`, err);
            return null;
          })
      )
    ).then((list) => {
      loadedModels = list.some(Boolean) ? list : null;
      return loadedModels;
    });
  }
  return loading;
}

// true once the load has finished and failed (only then may callers draw the
// old code-made van instead)
export function policeModelsFailed() {
  return loadedModels === null;
}

// Light-bar flash pattern (double flash, ~1.4 Hz): 0..1 for time t.
export function barFlash(t) {
  const p = t % 0.72;
  return p < 0.08 || (p > 0.16 && p < 0.24) ? 1 : 0;
}

const DOT = new THREE.Color(0.35, 0.55, 1.6);

// Per-frame packer used by traffic and by the police-station car parks.
// `max` = how many cars may draw the full model at once; `farMax` = how many
// more may draw the far LOD (made from the same GLB). A police car never
// falls back to the code-made van while the models are loaded.
export class PoliceDraw {
  constructor(group, max = 6, name = 'police', farMax = 16) {
    this.group = group;
    this.max = max;
    this.farMax = farMax;
    this.name = name;
    this.sets = null; // [modelIndex] -> { base, lit, far } InstancedMesh
    this.failed = false; // models could not load: callers draw the old van
    this.time = 0;
    this.total = 0;
    this.farTotal = 0;
    this.dn = 0;
    this.lastNear = false; // the last push took a full-model slot (tests / logs)
    const g = new THREE.SphereGeometry(0.11, 6, 4);
    this.dots = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: DOT, toneMapped: false }), (max + farMax) * 2);
    this.dots.frustumCulled = false;
    this.dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dots.count = 0;
    this.dots.name = name + '-bar';
    group.add(this.dots);
    this._m = new THREE.Matrix4();
    loadPoliceModels().then((models) => this.install(models));
  }

  // Build the instanced meshes for the loaded models (null = load failed).
  install(models) {
    if (this.sets) return;
    if (!models) {
      this.failed = true;
      return;
    }
    const { group, max, farMax, name } = this;
    this.sets = models.map((m) => {
      if (!m) return null;
      const mk = (geo, mat, tag, n) => {
        const im = new THREE.InstancedMesh(geo, mat, n);
        im.frustumCulled = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.count = 0;
        im.visible = false;
        im.name = `${name}-${m.spec.id}${tag}`;
        group.add(im);
        return im;
      };
      // far LOD shares the full model's material (and texture): no new shader
      // wheels (full-model cars only): one instanced mesh, four per car
      const wheels = m.wheel ? mk(m.wheel.geometry, m.base, '-wheels', max * 4) : null;
      return { model: m, base: mk(m.geometry, m.base, '', max), lit: mk(m.geometry, m.lit, '-lit', max), far: mk(m.lod, m.base, '-far', farMax), wheels, nb: 0, nl: 0, nf: 0, nw: 0 };
    });
  }

  get ready() {
    return !!this.sets;
  }

  // model index 0 / 1 is available?
  has(k) {
    return !!(this.sets && this.sets[k]);
  }

  // model to use for car kind k: the one asked for, else the other one loaded
  pick(k) {
    if (!this.sets) return -1;
    if (this.sets[k]) return k;
    for (let i = 0; i < this.sets.length; i++) if (this.sets[i]) return i;
    return -1;
  }

  begin(dt) {
    this.time += dt;
    this.dn = 0;
    this.total = 0; // full-model cars this pass, all models together (cap = max)
    this.farTotal = 0; // far-LOD cars this pass (cap = farMax)
    if (!this.sets) return;
    for (const s of this.sets) if (s) s.nb = s.nl = s.nf = s.nw = 0;
  }

  #dotsFor(s, matrix, phase) {
    // two dots at the light-bar ends, flashing left / right in turn
    const on = barFlash(this.time + phase);
    const side = ((this.time + phase) % 1.44) < 0.72 ? 1 : -1;
    if (on && this.dn < this.dots.instanceMatrix.count) {
      const [bx, by, bz] = s.model.spec.bar;
      this._m.makeTranslation(bx * side, by, bz);
      this._m.premultiply(matrix);
      this.dots.setMatrixAt(this.dn++, this._m);
    }
  }

  // wheel radius of the model car kind k draws (for the wheel roll angle)
  wheelR(k) {
    const kk = this.pick(k);
    const w = kk < 0 ? null : this.sets[kk].model.wheel;
    return w ? w.layout.r : 0.3;
  }

  // four wheels of a full-model car: car * T(side * track, r, end * base + mid)
  // * Ry(steer (front) + pi (right side)) * Rx(+-roll) * S(r)
  #wheelsFor(s, matrix, roll, steer) {
    const L = s.model.wheel.layout;
    const m = this._w || (this._w = new THREE.Matrix4());
    const t = this._wt || (this._wt = new THREE.Matrix4());
    for (let sx = 1; sx >= -1; sx -= 2) {
      for (let sz = 1; sz >= -1; sz -= 2) {
        m.makeRotationX(sx < 0 ? -roll : roll);
        t.makeRotationY((sz > 0 ? steer : 0) + (sx < 0 ? Math.PI : 0));
        m.premultiply(t);
        t.makeScale(L.r, L.r, L.r);
        m.multiply(t);
        t.makeTranslation(sx * L.track, L.r, sz * L.base + (L.mid || 0));
        m.premultiply(t).premultiply(matrix);
        s.wheels.setMatrixAt(s.nw++, m);
      }
    }
  }

  // Add one car (matrix = its world matrix). near = it may take a full-model
  // slot; when those are used up (or near is false) it draws the far LOD of
  // the same GLB. roll / steer: the full model's wheel roll angle and front
  // wheel steer (rad). Returns false only when the models are not loaded or
  // every slot is full.
  push(k, matrix, lights, phase = 0, near = true, roll = 0, steer = 0) {
    const kk = this.pick(k);
    if (kk < 0) return false;
    const s = this.sets[kk];
    if (near && this.total < this.max) {
      this.total++;
      this.lastNear = true;
      if (lights) s.lit.setMatrixAt(s.nl++, matrix);
      else s.base.setMatrixAt(s.nb++, matrix);
      if (s.wheels) this.#wheelsFor(s, matrix, roll, steer);
      if (lights) this.#dotsFor(s, matrix, phase);
      return true;
    }
    this.lastNear = false;
    if (this.farTotal >= this.farMax) return false;
    this.farTotal++;
    s.far.setMatrixAt(s.nf++, matrix);
    if (lights) this.#dotsFor(s, matrix, phase);
    return true;
  }

  end(night = 0) {
    this.dots.count = this.dn;
    this.dots.visible = this.dn > 0;
    if (this.dn) this.dots.instanceMatrix.needsUpdate = true;
    if (!this.sets) return;
    const f = barFlash(this.time);
    for (const s of this.sets) {
      if (!s) continue;
      s.base.count = s.nb;
      s.base.visible = s.nb > 0;
      if (s.nb) s.base.instanceMatrix.needsUpdate = true;
      if (s.wheels) {
        s.wheels.count = s.nw;
        s.wheels.visible = s.nw > 0;
        if (s.nw) s.wheels.instanceMatrix.needsUpdate = true;
      }
      s.far.count = s.nf;
      s.far.visible = s.nf > 0;
      if (s.nf) s.far.instanceMatrix.needsUpdate = true;
      s.lit.count = s.nl;
      s.lit.visible = s.nl > 0;
      if (s.nl) {
        s.lit.instanceMatrix.needsUpdate = true;
        // brighter at night; a lens is never fully dark while the bar runs
        const k = (0.25 + 0.75 * f) * (1.6 + night * 1.4);
        s.lit.material.emissive.setRGB(k, k, k);
      }
    }
  }
}
