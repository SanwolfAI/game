// Police car check (npm test): cops must only ever draw the real police GLBs
// (src/assets/vehicles/police-polo.glb / police-hilux.glb). Owner bug, 2 Dec
// 2026: "the cop cars keep glitching, turning to the new model then back to
// the boxed cop car" - only the nearest 2-4 cops got the GLB and the rest
// (and any cop that dropped out of that nearest few) fell back to the old
// code-made SAPS van. Now the rest draw a far LOD made from the same GLB.
//  1. the far LOD maker (clusterLod / farLod) gives a valid, much lighter mesh;
//  2. PoliceDraw puts every car on a GLB mesh: full model for the nearest
//     `max`, the far LOD for the rest, never "no slot" while slots remain;
//  3. traffic.js / grounds.js only draw a police car as the old van when the
//     GLBs failed to load (static guard on the draw code).
import fs from 'node:fs';
import * as THREE from '../vendor/three/three.module.js';
import { clusterLod, farLod, PoliceDraw, POLICE_MODELS } from '../src/game/police.js';

const problems = [];
const ok = (cond, msg) => {
  if (!cond) problems.push(msg);
};

// 1. far LOD from a dense, car-sized mesh with uvs + normals
const dense = new THREE.BoxGeometry(4.4, 1.5, 1.75, 90, 32, 36);
const full = dense.index.count / 3;
const lod = farLod(dense);
const tris = lod.index.count / 3;
ok(tris > 0 && tris <= full * 0.2, `far LOD should be <= 20 % of the full mesh (${tris} of ${full})`);
ok(!!lod.attributes.uv && !!lod.attributes.normal, 'far LOD keeps uv + normal (same texture and material as the full model)');
const nv = lod.attributes.position.count;
let badIdx = 0;
let degenerate = 0;
for (let t = 0; t < lod.index.count; t += 3) {
  const a = lod.index.getX(t), b = lod.index.getX(t + 1), c = lod.index.getX(t + 2);
  if (a >= nv || b >= nv || c >= nv) badIdx++;
  if (a === b || b === c || a === c) degenerate++;
}
ok(badIdx === 0 && degenerate === 0, `far LOD index broken (${badIdx} out of range, ${degenerate} degenerate)`);
dense.computeBoundingBox();
lod.computeBoundingBox();
const size = (g) => g.boundingBox.getSize(new THREE.Vector3());
const s0 = size(dense), s1 = size(lod);
ok(Math.abs(s0.x - s1.x) < 0.4 && Math.abs(s0.y - s1.y) < 0.4 && Math.abs(s0.z - s1.z) < 0.4, 'far LOD keeps the car size');
const small = clusterLod(new THREE.BoxGeometry(1, 1, 1, 2, 2, 2), 0.01);
ok(small.index.count === new THREE.BoxGeometry(1, 1, 1, 2, 2, 2).index.count, 'clusterLod with a tiny cell keeps every triangle');

// 2. PoliceDraw slots: budget phone = 2 full models, 9 cops in traffic
const group = new THREE.Group();
const warn = console.warn;
console.warn = (...a) => (String(a[0]).includes('police') ? null : warn(...a)); // node can't fetch the GLBs: expected
const pd = new PoliceDraw(group, 2, 'test-police', 16);
await new Promise((r) => setTimeout(r, 50)); // let the (node: failing) file load settle first
console.warn = warn;
const mat = new THREE.MeshStandardMaterial();
const fake = POLICE_MODELS.map((spec) => ({ spec, geometry: dense, lod, base: mat, lit: mat.clone() }));
pd.failed = false;
pd.sets = null;
pd.install(fake);
ok(pd.ready, 'PoliceDraw ready after install');
const m4 = new THREE.Matrix4();
let drawn = 0;
for (let frame = 0; frame < 3; frame++) {
  pd.begin(1 / 60);
  drawn = 0;
  for (let i = 0; i < 9; i++) if (pd.push(i % 2, m4, i % 3 === 0, i, i < 4)) drawn++;
  pd.end(0);
}
const counts = pd.sets.map((s) => [s.base.count + s.lit.count, s.far.count]);
const nearN = counts.reduce((a, c) => a + c[0], 0);
const farN = counts.reduce((a, c) => a + c[1], 0);
ok(drawn === 9, `every cop must draw a GLB mesh (${drawn} of 9)`);
ok(nearN === 2 && farN === 7, `2 full models + 7 far LODs expected (got ${nearN} + ${farN})`);
ok(pd.sets.every((s) => s.far.geometry === lod && s.far.material === s.base.material), 'far LOD shares the full model material');
// one model missing: the other model is used, never "no model"
pd.sets[1] = null;
pd.begin(0);
ok(pd.push(1, m4, false, 0, false), 'a missing model falls back to the other police GLB, not the van');
pd.end(0);

// 3. static guards on the draw code
const traffic = fs.readFileSync('src/game/traffic.js', 'utf8');
const draw = traffic.slice(traffic.indexOf('const polOld'), traffic.indexOf('pol.end('));
ok(draw.length > 0, 'traffic.js: police draw block (polOld) not found');
const copBranch = draw.indexOf('if (car.cop && !polOld)');
const vanHi = draw.indexOf('hd.hi.setMatrixAt');
ok(copBranch > 0 && vanHi > copBranch, 'traffic.js: cops must take the police GLB branch before the code-made van (hd.hi / hd.lo)');
ok(!/nd2\s*<=\s*polCut2/.test(traffic), 'traffic.js: cops must not depend on a nearest-N cut to avoid the van');
const grounds = fs.readFileSync('src/world/grounds.js', 'utf8');
ok(/!PD\.ready && !PD\.failed/.test(grounds) && /PD\.push\(i % 2, S\.mats\[i\], false, 0, d2 < near2\)/.test(grounds), 'grounds.js: parked police must draw only the GLB (far LOD past the near slots)');
// traffic must not pop in / out where you can see it (owner, 2 Dec 2026: cars
// at robots kept appearing and disappearing)
ok(/#relocate\(car, px, pz\) \{[\s\S]*?#spawnOk\(f, px, pz\)/.test(traffic), 'traffic.js: respawns must go through #spawnOk (out of view, >= POP_MIN, not at a robot)');
ok(/const hide = car\.hid;/.test(traffic) && /want && d > HIDE_FAR && !seen/.test(traffic), 'traffic.js: the far not-drawn share must change only out of view (car.hid hysteresis)');
ok(/traffic\.camera = camera/.test(fs.readFileSync('src/main.js', 'utf8')), 'main.js: traffic gets the camera for its view test');
const main = fs.readFileSync('src/main.js', 'utf8');
ok(/loadPoliceModels\(\)/.test(main), 'main.js: police GLBs load on the loading screen');

if (problems.length) {
  console.error('Police check FAILED:\n - ' + problems.join('\n - '));
  process.exit(1);
}
console.log(`Police OK: cops only draw the police GLBs (2 full + 7 far LOD of 9 on a budget phone), far LOD ${tris} of ${full} tris, old van only if the GLBs fail to load`);
