import * as THREE from '../../vendor/three/three.module.js';

// Player car lights: glowing lamp discs + soft flares (cheap, always on at
// night), one real SpotLight for the headlight beam, an additive light pool
// on the road ahead, and brake / reverse lamps.

let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

// Road light from the player's headlamps, as one additive decal (no extra
// lights, no extra passes). Texture rows run from the bumper (top) to the
// far end of the beam (bottom); canvas left = the car's RIGHT side.
//  dipped ("dim"): warm, short, brightest 10-30 m out, sharp far cutoff that
//    is SHORTER on the right (SA keeps left: dipped beams must not blind
//    oncoming drivers) and kicks up along the left kerb.
//  high ("bright"): cooler, narrow hot centre that reaches far down the road.
const beamTex = {};
function beamTexture(kind) {
  if (beamTex[kind]) return beamTex[kind];
  const W = 64;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  const ss = (e0, e1, x) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = (x - 31.5) / 32; // -1 = car's right, +1 = car's left
      const v = y / (H - 1); // 0 = bumper, 1 = far end
      let a;
      if (kind === 'dip') {
        // aimed a touch left; spreads wide near the car, narrows with distance
        const cu = u - 0.12;
        const width = 0.3 + v * 0.6;
        const side = Math.max(0, 1 - Math.pow(Math.abs(cu) / width, 2));
        // cutoff: right half ends at ~62 %, left half at ~95 % (diagonal kick-up)
        const cut = 0.62 + 0.33 * ss(-0.15, 0.35, u);
        const far = 1 - ss(cut - 0.06, cut, v);
        const near = 0.08 + 0.92 * ss(0.04, 0.32, v); // dim under the bonnet: aimed at 10-30 m
        a = side * far * near * 0.95;
      } else {
        // narrow hot centre + soft wide spill, long gentle fade
        const centre = Math.exp(-Math.pow(u / (0.16 + v * 0.08), 2));
        const spill = Math.max(0, 1 - Math.pow(Math.abs(u) / (0.45 + v * 0.45), 2)) * 0.25;
        const along = (0.06 + 0.94 * ss(0.03, 0.3, v)) * (1 - ss(0.6, 1.0, v));
        a = (centre * 0.85 + spill) * along;
      }
      const i = (y * W + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * Math.min(1, Math.max(0, a)));
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  beamTex[kind] = t;
  return t;
}

// What the player's beam does right now (read by the road studs / cat's eyes).
export const BEAM = { on: false, high: false, reach: 0, x: 0, y: 0, z: 0, fx: 0, fz: 1 };

export class CarLights {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'car-lights';
    const glow = glowTexture();
    this.headMat = new THREE.SpriteMaterial({ map: glow, color: 0xfff2d6, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
    this.tailMat = new THREE.SpriteMaterial({ map: glow, color: 0xff2a1a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
    this.revMat = new THREE.SpriteMaterial({ map: glow, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
    this.ambMat = new THREE.SpriteMaterial({ map: glow, color: 0xffa020, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
    // indicator lamps: front-left, rear-left, front-right, rear-right (left = +X)
    this.ambers = [new THREE.Sprite(this.ambMat), new THREE.Sprite(this.ambMat), new THREE.Sprite(this.ambMat), new THREE.Sprite(this.ambMat)];
    for (const a of this.ambers) {
      a.visible = false;
      a.renderOrder = 5;
      a.scale.set(0.75, 0.55, 1);
      this.group.add(a);
    }
    this.heads = [new THREE.Sprite(this.headMat), new THREE.Sprite(this.headMat)];
    this.tails = [new THREE.Sprite(this.tailMat), new THREE.Sprite(this.tailMat)];
    this.revs = [new THREE.Sprite(this.revMat), new THREE.Sprite(this.revMat)];
    for (const s of this.heads.concat(this.tails, this.revs)) {
      s.renderOrder = 5;
      this.group.add(s);
    }

    this.spot = new THREE.SpotLight(0xffe6c4, 0, 55, 0.5, 0.35, 1.2);
    this.spot.target.position.set(0, 0, 30);
    this.group.add(this.spot, this.spot.target);

    const poolGeo = new THREE.PlaneGeometry(1, 1);
    poolGeo.rotateX(-Math.PI / 2);
    poolGeo.translate(0, 0, 0.5);
    this.pool = new THREE.Mesh(
      poolGeo,
      new THREE.MeshBasicMaterial({ map: beamTexture('dip'), color: 0xffe0b0, transparent: true, fog: false, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
    );
    this.pool.renderOrder = 3;
    this.group.add(this.pool);
    this.seenFromFront = true; // set each frame by main.js from the camera
    this.layout({ length: 4.4, width: 1.7 });
  }

  // Place lamps for a car of the given size (vehicle space: front = +Z, y up).
  layout({ length, width, headY = 0.68, tailY = 0.8, lamps = null }) {
    const hz = length / 2;
    let hx = width * 0.33;
    let hy = headY;
    let tx = width * 0.36;
    let ty = tailY;
    let hzz = hz;
    let tzz = -hz;
    if (lamps && !lamps.head.isEmpty()) {
      const c = lamps.head.getCenter(new THREE.Vector3());
      const s = lamps.head.getSize(new THREE.Vector3());
      hx = Math.max(0.35, s.x * 0.36);
      hy = c.y;
      hzz = lamps.head.max.z;
    }
    if (lamps && !lamps.tail.isEmpty()) {
      const c = lamps.tail.getCenter(new THREE.Vector3());
      const s = lamps.tail.getSize(new THREE.Vector3());
      tx = Math.max(0.35, s.x * 0.38);
      ty = c.y;
      tzz = lamps.tail.min.z;
    }
    this.heads[0].position.set(hx, hy, hzz + 0.05);
    this.heads[1].position.set(-hx, hy, hzz + 0.05);
    this.tails[0].position.set(tx, ty, tzz - 0.05);
    this.tails[1].position.set(-tx, ty, tzz - 0.05);
    this.revs[0].position.set(tx * 0.55, ty - 0.08, tzz - 0.06);
    this.revs[1].position.set(-tx * 0.55, ty - 0.08, tzz - 0.06);
    const ax = width / 2 - 0.08;
    this.ambers[0].position.set(ax, hy, hzz);
    this.ambers[1].position.set(ax, ty, tzz);
    this.ambers[2].position.set(-ax, hy, hzz);
    this.ambers[3].position.set(-ax, ty, tzz);
    this.spot.position.set(0, hy + 0.1, hzz);
    this.spot.target.position.set(0, -1.5, hzz + 30);
    this.pool.position.set(0, 0.05, hzz + 0.6);
    this.pool.scale.set(9, 1, 34);
  }

  // mode: 'off' | 'on' (dipped / dim) | 'high' (bright); old saves' 'auto' acts
  // as 'on' at night; blink: { left, right } lamp states this frame
  update(night, braking, reversing, camDist = 10, mode = 'auto', blink = null) {
    const on = mode === 'on' || mode === 'high' || (mode === 'auto' && night > 0.15);
    const high = mode === 'high';
    const k = mode === 'auto' ? Math.min(1, night * 1.4) : Math.max(0.55, Math.min(1, night * 1.4));
    if (blink) {
      this.ambers[0].visible = this.ambers[1].visible = !!blink.left;
      this.ambers[2].visible = this.ambers[3].visible = !!blink.right;
    }
    const hs = on ? 1.4 + k * 0.7 : 0;
    // The lamp glows are only seen from in front of the car. From the driver
    // seat or the chase camera they used to sit right in front of the lens as
    // a big white wash over the road (owner's 1 Dec 2026 screenshot).
    for (const s of this.heads) {
      s.visible = on && this.seenFromFront;
      s.scale.set(hs, hs * 0.6, 1);
    }
    this.headMat.opacity = k;
    const tailOn = on || braking;
    const ts = braking ? 1.0 : 0.6;
    for (const s of this.tails) {
      s.visible = tailOn;
      s.scale.set(ts, ts * 0.6, 1);
    }
    this.tailMat.opacity = braking ? 1 : 0.7 * k;
    for (const s of this.revs) {
      s.visible = reversing;
      s.scale.set(0.55, 0.4, 1);
    }
    this.revMat.opacity = 0.9;
    // Dipped vs bright are clearly different (owner, 1 Dec 2026: "they light
    // up the same distance and width"): one SpotLight re-aimed per mode plus
    // the road decal. Dipped: ~45 m, low, a touch left, warm, sharp cutoff.
    // Bright: ~130 m, narrow hot centre, cooler white. Kept soft so the road
    // is not a white wash that hides oncoming cars.
    const nk = Math.max(night, 0.25);
    const hz = this.spot.position.z;
    if (high) {
      this.spot.color.setHex(0xf2f4ff);
      this.spot.intensity = on ? 190 * nk : 0;
      this.spot.distance = 140;
      this.spot.decay = 1.0;
      this.spot.angle = 0.3;
      this.spot.penumbra = 0.55;
      this.spot.target.position.set(0, -1.2, hz + 60);
      this.pool.material.map = beamTexture('high');
      this.pool.material.color.setHex(0xe8eeff);
      this.pool.scale.set(9, 1, 125);
    } else {
      this.spot.color.setHex(0xffe2b8);
      this.spot.intensity = on ? 38 * nk : 0;
      this.spot.distance = 50;
      this.spot.decay = 1.2;
      this.spot.angle = 0.5;
      this.spot.penumbra = 0.3;
      this.spot.target.position.set(1.4, -1.6, hz + 22); // +X = the car's left
      this.pool.material.map = beamTexture('dip');
      this.pool.material.color.setHex(0xffdcaa);
      this.pool.scale.set(9, 1, 46);
    }
    this.pool.visible = on && night > 0.05;
    this.pool.material.opacity = (high ? 0.6 : 0.45) * Math.min(1, night * 1.3) * (on ? 1 : 0);
    BEAM.on = on;
    BEAM.high = high;
    BEAM.reach = on ? (high ? 130 : 45) : 0;
    void camDist;
  }
}
