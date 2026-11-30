import * as THREE from '../../vendor/three/three.module.js';
import { GLTFLoader } from '../../vendor/three/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../../vendor/three/libs/meshopt_decoder.module.js';
import { GFX } from '../core/gfx.js';

// Police cars in traffic and at police stations: a VW Polo sedan and a Toyota
// Hilux single cab with canopy, both generated with Microsoft TRELLIS.2 (MIT)
// from the owner's reference renders, then re-baked to game size in
// tools outside the repo: Polo 18.8k triangles, Hilux 26.3k, one 1024 webp
// colour map each (clean painted "POLICE" lettering, blue band with yellow
// edges and a plain gold star, NOT the official SAPS emblem), a 512 roughness
// map and a 512 light-bar mask. Metres, wheels on y = 0, nose toward +Z.
//
// Drawing: one InstancedMesh per model and light state (lights off / light
// bar flashing), so a frame costs at most four extra draw calls and only the
// nearest few police cars get the full model (2 on budget / PowerVR phones);
// the rest keep the light code-made LOD. The light bar is a cheap emissive
// flash on the lens texels plus two small blue dots per car; no real lights.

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

let loading = null;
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
            return { spec, geometry, base, lit };
          })
          .catch((err) => {
            console.warn(`[IZK] police ${spec.id} model unavailable, using the built-in van.`, err);
            return null;
          })
      )
    ).then((list) => (list.some(Boolean) ? list : null));
  }
  return loading;
}

// Light-bar flash pattern (double flash, ~1.4 Hz): 0..1 for time t.
export function barFlash(t) {
  const p = t % 0.72;
  return p < 0.08 || (p > 0.16 && p < 0.24) ? 1 : 0;
}

const DOT = new THREE.Color(0.35, 0.55, 1.6);

// Per-frame packer used by traffic and by the police-station car parks.
export class PoliceDraw {
  constructor(group, max = 6, name = 'police') {
    this.group = group;
    this.max = max;
    this.name = name;
    this.sets = null; // [modelIndex] -> { base, lit } InstancedMesh
    this.n = null;
    this.time = 0;
    const g = new THREE.SphereGeometry(0.11, 6, 4);
    this.total = 0;
    this.dots = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: DOT, toneMapped: false }), max * 2);
    this.dots.frustumCulled = false;
    this.dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dots.count = 0;
    this.dots.name = name + '-bar';
    group.add(this.dots);
    this._m = new THREE.Matrix4();
    loadPoliceModels().then((models) => {
      if (!models) return;
      this.sets = models.map((m) => {
        if (!m) return null;
        const mk = (mat, tag) => {
          const im = new THREE.InstancedMesh(m.geometry, mat, max);
          im.frustumCulled = false;
          im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          im.count = 0;
          im.visible = false;
          im.name = `${name}-${m.spec.id}${tag}`;
          group.add(im);
          return im;
        };
        return { model: m, base: mk(m.base, ''), lit: mk(m.lit, '-lit'), nb: 0, nl: 0 };
      });
    });
  }

  get ready() {
    return !!this.sets;
  }

  // model index 0 / 1 is available?
  has(k) {
    return !!(this.sets && this.sets[k]);
  }

  begin(dt) {
    this.time += dt;
    this.dn = 0;
    this.total = 0; // cars drawn this pass, all models together (cap = max)
    if (!this.sets) return;
    for (const s of this.sets) if (s) s.nb = s.nl = 0;
  }

  // Add one car (matrix = its world matrix). Returns false when full.
  push(k, matrix, lights, phase = 0) {
    const s = this.sets && this.sets[k];
    if (!s || this.total >= this.max) return false;
    this.total++;
    if (lights) {
      if (s.nl >= this.max) return false;
      s.lit.setMatrixAt(s.nl++, matrix);
      // two dots at the light-bar ends, flashing left / right in turn
      const on = barFlash(this.time + phase);
      const side = ((this.time + phase) % 1.44) < 0.72 ? 1 : -1;
      if (on && this.dn < this.max * 2) {
        const [bx, by, bz] = s.model.spec.bar;
        this._m.makeTranslation(bx * side, by, bz);
        this._m.premultiply(matrix);
        this.dots.setMatrixAt(this.dn++, this._m);
      }
    } else {
      if (s.nb >= this.max) return false;
      s.base.setMatrixAt(s.nb++, matrix);
    }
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
