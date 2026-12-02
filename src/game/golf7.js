import * as THREE from '../../vendor/three/three.module.js';

// "Golf 7 Sport" (player car, sold in the Dealer). Exterior and dashboard
// were generated with Microsoft TRELLIS.2 (MIT licence) from AI-made,
// badge-free reference images, then decimated and re-baked (2 Dec 2026).
//  - golf7.glb: body (one texture, its alpha = where the paint is, so Tune
//    recolours only the paint), tinted glass, four wheels that spin/steer.
//    Front = +Z, left = +X, wheels on y = 0, 4.26 m long.
//  - golf7-cabin.glb: the right-hand-drive dashboard, console and seats,
//    used by the driver view (cabins.js buildGolf7). Loaded with the car.
export const GOLF7 = {
  id: 'golf7',
  file: './src/assets/vehicles/golf7.glb',
  cabinFile: './src/assets/vehicles/golf7-cabin.glb',
  title: 'Golf 7 Sport (TRELLIS.2)'
};

let cabinGltf = null;
export function setGolf7Cabin(gltf) {
  cabinGltf = gltf;
}
export function golf7CabinScene() {
  return cabinGltf ? cabinGltf.scene : null;
}

// Paint through the texture's alpha mask: masked texels take the paint colour
// (keeping the baked shading), the rest (lights, grille, trim) stay as made.
function paintMaterial(map) {
  const m = new THREE.MeshStandardMaterial({ map, color: 0xf2f2f0, metalness: 0.25, roughness: 0.34, envMapIntensity: 1.3 });
  m.name = 'carpaint';
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <map_fragment>',
      `#ifdef USE_MAP
  vec4 golfTex = texture2D( map, vMapUv );
  float golfLum = dot( golfTex.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  diffuseColor.rgb = mix( golfTex.rgb, diffuse * clamp( golfLum / 0.72, 0.0, 1.15 ), golfTex.a );
#endif`
    );
  };
  m.customProgramCacheKey = () => 'golf7-paint';
  return m;
}

export function prepareGolf7(gltf) {
  const src = new Map();
  gltf.scene.traverse((o) => {
    if (o.isMesh) src.set(o.name || o.parent.name, o);
  });
  const any = [...src.values()][0];
  const map = any.material.map;
  if (map) map.anisotropy = 2;
  const paint = paintMaterial(map);
  const glass = new THREE.MeshStandardMaterial({ map, color: 0x6f7880, transparent: true, opacity: 0.93, metalness: 0.1, roughness: 0.06, envMapIntensity: 1.8, depthWrite: false });
  glass.name = 'glass';
  const rubber = new THREE.MeshStandardMaterial({ map, metalness: 0.35, roughness: 0.5 });
  rubber.name = 'wheel';
  const root = new THREE.Group();
  root.name = 'golf7';
  for (const [name, o] of src) {
    if (/^wheel_/.test(name)) continue;
    const m = new THREE.Mesh(o.geometry, name === 'glass' ? glass : paint);
    m.name = name;
    // quantised (meshopt) files keep their scale/offset on the node
    o.updateWorldMatrix(true, false);
    o.matrixWorld.decompose(m.position, m.quaternion, m.scale);
    if (name === 'glass') m.renderOrder = 2;
    root.add(m);
  }
  for (const [name, o] of src) {
    if (!/^wheel_/.test(name)) continue;
    o.updateWorldMatrix(true, false);
    const wb = new THREE.Box3().setFromObject(o);
    const c = wb.getCenter(new THREE.Vector3());
    const steer = new THREE.Group();
    steer.name = /^wheel_f/.test(name) ? 'wheelSteer' : 'wheelFixed';
    // pivot on the axle: the wheel face's middle, at the hub height
    steer.position.set(c.x, 0.322, c.z);
    const spin = new THREE.Group();
    spin.name = 'wheelSpin';
    spin.userData.radius = 0.322;
    steer.add(spin);
    const m = new THREE.Mesh(o.geometry, rubber);
    m.name = name;
    o.matrixWorld.decompose(m.position, m.quaternion, m.scale);
    m.position.sub(steer.position);
    spin.add(m);
    root.add(steer);
  }
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  root.userData.size = box.getSize(new THREE.Vector3());
  // lamp boxes (vehicle lights): headlamps low on the nose, tails high on the hatch
  root.userData.lamps = {
    head: new THREE.Box3(new THREE.Vector3(-0.72, 0.66, 1.9), new THREE.Vector3(0.72, 0.8, 2.05)),
    tail: new THREE.Box3(new THREE.Vector3(-0.8, 0.88, -2.1), new THREE.Vector3(0.8, 1.0, -2.0))
  };
  return root;
}
