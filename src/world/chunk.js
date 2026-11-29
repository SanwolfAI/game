// Split city-wide static meshes into map tiles (debug pass, 30 Nov 2026).
//
// Owner, Hisense E32 Pro (PowerVR GE8322): 15 fps in KwaMashu in the chase
// view, 7 fps in the driver view. Measured in KwaMashu: about 1.1 million
// triangles a frame, and the biggest parts were single meshes spanning the
// whole map: the palisade fences around schools and grounds (~180k
// triangles), the median barriers (concrete, Armco, posts ~330k), the train
// rails and the rivers. Three.js can only skip a mesh as a whole, so these
// were drawn in full every frame, and again in every car mirror (a mirror
// only looks ~100 m but still drew the whole city's fences).
//
// Here each of them becomes a few meshes, one per map tile (same geometry
// data, same material, nothing new on screen), so whatever is outside the
// view or past the draw distance (farCull.js 'near' mode) is skipped.
import * as THREE from '../../vendor/three/three.module.js';

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();

function copyLook(src, dst, name) {
  dst.name = name;
  dst.renderOrder = src.renderOrder;
  dst.castShadow = src.castShadow;
  dst.receiveShadow = src.receiveShadow;
  dst.layers.mask = src.layers.mask;
  dst.frustumCulled = true;
}

function replace(mesh, parts) {
  const parent = mesh.parent;
  const g = new THREE.Group();
  g.name = mesh.name;
  g.position.copy(mesh.position);
  g.quaternion.copy(mesh.quaternion);
  g.scale.copy(mesh.scale);
  for (const p of parts) g.add(p);
  const i = parent.children.indexOf(mesh);
  parent.remove(mesh);
  parent.add(g);
  // keep the draw order the parent had
  parent.children.splice(parent.children.indexOf(g), 1);
  parent.children.splice(i, 0, g);
  g.updateMatrixWorld(true);
  return g;
}

// an InstancedMesh -> one InstancedMesh per tile (geometry and material shared)
export function chunkInstanced(mesh, cell = 400, minCount = 48) {
  if (!mesh || !mesh.isInstancedMesh || !mesh.parent || mesh.count < minCount) return null;
  if (mesh.morphTexture) return null;
  const cells = new Map();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, _m);
    _v.setFromMatrixPosition(_m);
    const k = Math.floor(_v.x / cell) * 100000 + Math.floor(_v.z / cell);
    let l = cells.get(k);
    if (!l) cells.set(k, (l = []));
    l.push(i);
  }
  if (cells.size < 2) return null;
  const parts = [];
  const col = mesh.instanceColor;
  const c = new THREE.Color();
  for (const list of cells.values()) {
    const im = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length);
    list.forEach((i, j) => {
      mesh.getMatrixAt(i, _m);
      im.setMatrixAt(j, _m);
      if (col) {
        mesh.getColorAt(i, c);
        im.setColorAt(j, c);
      }
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    copyLook(mesh, im, mesh.name + '#' + parts.length);
    parts.push(im);
  }
  mesh.dispose(); // its own instance buffers only (geometry and material are shared)
  return replace(mesh, parts);
}

// a plain Mesh -> one Mesh per tile, triangles grouped by their centre
export function chunkGeometry(mesh, cell = 400, minTris = 4000) {
  if (!mesh || !mesh.isMesh || mesh.isInstancedMesh || !mesh.parent) return null;
  const geo = mesh.geometry;
  if (!geo || !geo.attributes.position || Object.values(geo.attributes).some((a) => a.isInterleavedBufferAttribute) || Array.isArray(mesh.material) || (geo.groups && geo.groups.length > 1) || geo.morphAttributes.position) return null;
  const pos = geo.attributes.position;
  const index = geo.index;
  const triCount = (index ? index.count : pos.count) / 3;
  if (triCount < minTris) return null;
  const vi = (t, k) => (index ? index.getX(t * 3 + k) : t * 3 + k);
  const cells = new Map();
  for (let t = 0; t < triCount; t++) {
    const a = vi(t, 0);
    const b = vi(t, 1);
    const c = vi(t, 2);
    const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    const k = Math.floor(x / cell) * 100000 + Math.floor(z / cell);
    let l = cells.get(k);
    if (!l) cells.set(k, (l = []));
    l.push(t);
  }
  if (cells.size < 2) return null;
  const names = Object.keys(geo.attributes);
  const parts = [];
  for (const tris of cells.values()) {
    const remap = new Map();
    const newIndex = [];
    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        const v = vi(t, k);
        let n = remap.get(v);
        if (n === undefined) {
          n = remap.size;
          remap.set(v, n);
        }
        newIndex.push(n);
      }
    }
    const g = new THREE.BufferGeometry();
    for (const name of names) {
      const src = geo.attributes[name];
      const size = src.itemSize;
      const Arr = src.array.constructor;
      const out = new Arr(remap.size * size);
      for (const [v, n] of remap) for (let s = 0; s < size; s++) out[n * size + s] = src.array[v * size + s];
      g.setAttribute(name, new THREE.BufferAttribute(out, size, src.normalized));
    }
    g.setIndex(remap.size > 65535 ? new THREE.Uint32BufferAttribute(newIndex, 1) : new THREE.Uint16BufferAttribute(newIndex, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    const m = new THREE.Mesh(g, mesh.material);
    copyLook(mesh, m, mesh.name + '#' + parts.length);
    parts.push(m);
  }
  geo.dispose();
  return replace(mesh, parts);
}
