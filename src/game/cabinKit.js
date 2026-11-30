import * as THREE from '../../vendor/three/three.module.js';
import { mergeGeometries } from '../../vendor/three/BufferGeometryUtils.js';

// Shared parts for the driver-view interiors (cockpit.js, cabins.js).
//
// Budget rules (Hisense E32 Pro, PowerVR GE8322, little RAM, 60 FPS):
//  - every cabin is baked into a handful of merged meshes: one per material,
//    and the colour of each part rides in its vertex colours, so a whole
//    dashboard, its doors and seats cost ~5 draw calls;
//  - Lambert only (no normal / bump maps, no transparent glass);
//  - 512 px photo textures (Poly Haven, CC0) shared between the cars and
//    loaded only when a cabin is first shown;
//  - live gauges are small canvases redrawn only when a shown value changes,
//    and never faster than ~15 times a second (LiveScreen).

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

// A rounded, bevelled slab: w (x) by h (y), d deep along z, corner radius r.
export function slab(w, h, d, r = 0.02, bevel = 0.008) {
  // thin strips, vanes and seams: a plain box (12 triangles) reads the same
  if (Math.min(w, h, d) < 0.013 || r <= 0.004) return new THREE.BoxGeometry(w, h, d);
  const s = new THREE.Shape();
  const bw = Math.min(bevel, w * 0.3, h * 0.3, d * 0.3);
  const x = -w / 2 + bw;
  const y = -h / 2 + bw;
  const W = w - bw * 2;
  const H = h - bw * 2;
  const R = Math.max(0.0005, Math.min(r, W / 2 - 1e-4, H / 2 - 1e-4));
  s.moveTo(x + R, y);
  s.lineTo(x + W - R, y);
  s.quadraticCurveTo(x + W, y, x + W, y + R);
  s.lineTo(x + W, y + H - R);
  s.quadraticCurveTo(x + W, y + H, x + W - R, y + H);
  s.lineTo(x + R, y + H);
  s.quadraticCurveTo(x, y + H, x, y + H - R);
  s.lineTo(x, y + R);
  s.quadraticCurveTo(x, y, x + R, y);
  const depth = Math.max(0.0005, d - bw * 2);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bw, bevelSize: bw, bevelSegments: 1, curveSegments: R < 0.03 ? 1 : 2 });
  g.translate(0, 0, -depth / 2);
  return g;
}

// Smooth closed outline through points (Catmull-Rom), for curved profiles.
function outline(points, smooth) {
  const s = new THREE.Shape();
  if (!smooth) {
    s.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) s.lineTo(points[i][0], points[i][1]);
    s.closePath();
    return s;
  }
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], 0)), true, 'centripetal', 0.5);
  const pts = curve.getPoints(points.length * smooth);
  s.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i].x, pts[i].y);
  s.closePath();
  return s;
}

// Extrude a side profile (points in z, y) across the car (along x), centred
// on x = cx, `width` wide. smooth > 0 rounds the profile through its points.
export function across(points, width, cx = 0, bevel = 0.015, smooth = 0) {
  const geo = new THREE.ExtrudeGeometry(outline(points, smooth), { depth: width, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4 });
  // shape (u, v) extruded along w  ->  car (x = cx + width/2 - w, y = v, z = u)
  geo.applyMatrix4(new THREE.Matrix4().set(0, 0, -1, cx + width / 2, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  geo.computeVertexNormals();
  return geo;
}

// Extrude a front profile (points in x, y) along the car (z), from z0 to z0+depth.
export function along(points, depth, z0 = 0, bevel = 0.01, smooth = 0) {
  const geo = new THREE.ExtrudeGeometry(outline(points, smooth), { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4 });
  geo.translate(0, 0, z0);
  geo.computeVertexNormals();
  return geo;
}

// A side panel (points in z, y) extruded `thick` across, its inner face at x.
export function sidePanel(points, thick, x, bevel = 0.01, smooth = 0) {
  return across(points, thick, x, bevel, smooth);
}

// A tube from a to b (car space), radius r0 -> r1, flattened by `flat` (z).
export function tubeMatrix(a, b) {
  const len = a.distanceTo(b);
  const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()), new THREE.Vector3(1, 1, 1));
  return { m, len };
}

// ---------------------------------------------------------------------------
// Baker: collects static parts per material and merges each set into ONE
// mesh. Parts carry their own colour (vertex colours) and get box-projected
// UVs in car space (texel density from material.userData.uvScale, in
// repeats per metre), so one photo texture tiles evenly over every part.
// ---------------------------------------------------------------------------
const _c = new THREE.Color();
export class Baker {
  constructor() {
    this.sets = new Map();
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.p = new THREE.Vector3();
    this.s = new THREE.Vector3();
    this.tris = 0;
    // optional per-vertex tweaks for the parts added while they are set:
    //  warp(x, y, z) -> dy  (lower a dashboard without rewriting its profile)
    //  shade { y0, y1, k }  (darker toward y0: cheap baked occlusion)
    //  vary  (0..0.1: each part's colour a little lighter or darker)
    this.warp = null;
    this.shade = null;
    this.vary = 0;
    this.seed = 1;
  }
  // add(mat, geo, colour, x, y, z, rx, ry, rz, sx, sy, sz)
  add(mat, geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e.set(rx, ry, rz)), this.s.set(sx, sy, sz));
    return this.bake(mat, geo, color, this.m);
  }
  addM(mat, geo, color, matrix) {
    return this.bake(mat, geo, color, matrix);
  }
  bake(mat, geo, color, matrix) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(matrix);
    const n = g.attributes.position.count;
    if (this.warp) {
      const pa = g.attributes.position.array;
      for (let i = 0; i < n * 3; i += 3) pa[i + 1] += this.warp(pa[i], pa[i + 1], pa[i + 2]);
    }
    // box-projected UVs (car space metres x density)
    const k = (mat.userData && mat.userData.uvScale) || 0;
    if (k > 0) {
      const p = g.attributes.position.array;
      const nr = g.attributes.normal.array;
      const uv = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const ax = Math.abs(nr[i * 3]);
        const ay = Math.abs(nr[i * 3 + 1]);
        const az = Math.abs(nr[i * 3 + 2]);
        const x = p[i * 3];
        const y = p[i * 3 + 1];
        const z = p[i * 3 + 2];
        if (ax >= ay && ax >= az) {
          uv[i * 2] = z * k;
          uv[i * 2 + 1] = y * k;
        } else if (ay >= az) {
          uv[i * 2] = x * k;
          uv[i * 2 + 1] = z * k;
        } else {
          uv[i * 2] = x * k;
          uv[i * 2 + 1] = y * k;
        }
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    } else if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    _c.set(color === undefined || color === null ? 0xffffff : color);
    if (this.vary) {
      this.seed = (this.seed * 16807) % 2147483647;
      _c.multiplyScalar(1 + this.vary * ((this.seed / 2147483647) * 2 - 1));
    }
    const ca = new Float32Array(n * 3);
    const sh = this.shade;
    const pa = g.attributes.position.array;
    for (let i = 0; i < n; i++) {
      let f = 1;
      if (sh) f = 1 - sh.k * (1 - Math.min(1, Math.max(0, (pa[i * 3 + 1] - sh.y0) / (sh.y1 - sh.y0))));
      ca[i * 3] = _c.r * f;
      ca[i * 3 + 1] = _c.g * f;
      ca[i * 3 + 2] = _c.b * f;
    }
    g.setAttribute('color', new THREE.BufferAttribute(ca, 3));
    let list = this.sets.get(mat);
    if (!list) this.sets.set(mat, (list = []));
    list.push(g);
    this.tris += n / 3;
    geo.dispose();
    return g;
  }
  into(parent) {
    for (const [mat, list] of this.sets) {
      const geo = list.length === 1 ? list[0] : mergeGeometries(list);
      if (!geo) continue;
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      parent.add(mesh);
    }
    this.sets.clear();
  }
}

// ---------------------------------------------------------------------------
// Materials and textures
// ---------------------------------------------------------------------------
const TEX_BASE = './src/assets/interior/';
const texCache = new Map();
const loader = new THREE.TextureLoader();
// Photo textures (Poly Haven, CC0; see src/assets/interior/CREDITS.txt).
// grain: soft-touch dash plastic / leather; carpet; rubber (floor mats);
// herringbone, melange (seat cloth); e30-check (E30 plaid seat cloth).
export function interiorTexture(name) {
  let t = texCache.get(name);
  if (t) return t;
  t = loader.load(TEX_BASE + name + '.jpg');
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  texCache.set(name, t);
  return t;
}

// The cabin's own fill light: interiors sit in the car's shadow, so each
// surface also glows a little of its own (vertex) colour. The fill dims at
// night (setCabinFill) so the instruments stand out in the dark.
const fillMats = new Set();
let fillNow = 1;
function addFill(m, amount) {
  m.emissive = new THREE.Color(1, 1, 1).multiplyScalar(amount);
  m.emissiveIntensity = fillNow;
  m.userData.fill = amount;
  if (m.map) m.emissiveMap = m.map;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, CABIN_LIGHT);
    sh.fragmentShader = 'uniform vec3 uCabinSky;\nuniform vec3 uCabinSun;\nuniform vec3 uCabinSunDir;\n' + sh.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n\ttotalEmissiveRadiance *= vColor.rgb;\n#endif\n' +
        // daylight in the cabin: sky light through the glass + sun on the
        // faces turned to the sun (no shadow map: the roof would black it out)
        '\tfloat cabSunK = max(dot(normal, normalize((viewMatrix * vec4(uCabinSunDir, 0.0)).xyz)), 0.0);\n' +
        '\ttotalEmissiveRadiance += uCabinSky * (0.035 + diffuseColor.rgb) + uCabinSun * (diffuseColor.rgb + 0.05 * cabSunK) * cabSunK;'
    );
  };
  m.customProgramCacheKey = () => 'cabinFill';
  fillMats.add(m);
  return m;
}
// Daylight in the cabin (owner, 1 Dec 2026: "why is there never sun in the
// car"): the world's sun light is blocked by the car's roof, so the dash and
// seats were near black by day. Shared uniforms, set once per frame from the
// sky colour, the sun direction (world space) and how much day it is; at
// night both go to zero and only the dials glow.
export const CABIN_LIGHT = {
  uCabinSky: { value: new THREE.Color(0, 0, 0) },
  uCabinSun: { value: new THREE.Color(0, 0, 0) },
  uCabinSunDir: { value: new THREE.Vector3(0, 1, 0) }
};
const CABIN_SKY = new THREE.Color(0xf2f0ea); // daylight through the glass, near white
export function setCabinDaylight(skyColor, sunColor, sunDir, day, cloud = 0) {
  const d = Math.max(0, Math.min(1, day));
  void skyColor;
  CABIN_LIGHT.uCabinSky.value.copy(CABIN_SKY).multiplyScalar(0.55 * d);
  CABIN_LIGHT.uCabinSun.value.copy(sunColor).multiplyScalar(0.7 * d * (1 - cloud * 0.7));
  CABIN_LIGHT.uCabinSunDir.value.copy(sunDir);
}
export function setCabinFill(k) {
  fillNow = k;
  for (const m of fillMats) m.emissiveIntensity = k;
}

// Lambert + vertex colours + optional photo texture. uvScale: repeats per metre.
// The photo textures are normalised to a mid-light grey (src/assets/interior),
// so the material colour lifts them back to ~1: a part's vertex colour is
// then the colour you see.
const TEX_GAIN = 1.9;
export function cabinMaterial(tex = null, uvScale = 3, fill = 0.55) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, map: tex ? interiorTexture(tex) : null });
  m.userData.uvScale = tex ? uvScale : 0;
  if (tex) m.color.setScalar(tex === 'e30-check' ? 1.25 : TEX_GAIN);
  return addFill(m, tex ? fill * (tex === 'e30-check' ? 1.25 : TEX_GAIN) : fill);
}
// Shiny bits (chrome trim, piano black, paint): Phong, still vertex coloured.
export function shinyMaterial(shininess = 60, fill = 0.25) {
  const m = new THREE.MeshPhongMaterial({ color: 0xffffff, vertexColors: true, shininess, specular: 0x555555 });
  m.userData.uvScale = 0;
  return addFill(m, fill);
}

export function canvasTex(w, h, draw, repeat = null) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

export function noise(g, w, h, amp) {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amp;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

// A glowing face (instrument dial, screen): unlit, not tone mapped.
export function glowFace(w, h, tex, x, y, z, rx, ry = Math.PI, rz = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}

// ---------------------------------------------------------------------------
// LiveScreen: a small canvas texture that is redrawn only when the values it
// shows change (key), and at most `hz` times a second. No mipmaps (nothing to
// rebuild on upload), linear filtering.
// ---------------------------------------------------------------------------
export class LiveScreen {
  constructor(w, h, draw, hz = 15) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.g = this.canvas.getContext('2d');
    this.w = w;
    this.h = h;
    this.draw = draw;
    this.minGap = 1000 / hz;
    this.key = null;
    this.last = -1e9;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.magFilter = THREE.LinearFilter;
    this.redraws = 0;
  }
  // returns true when it redrew
  update(now, key, data) {
    if (key === this.key) return false;
    if (now - this.last < this.minGap && this.key !== null) return false;
    this.key = key;
    this.last = now;
    this.draw(this.g, this.w, this.h, data);
    this.tex.needsUpdate = true;
    this.redraws++;
    return true;
  }
}

// ---------------------------------------------------------------------------
// Instrument dials drawn on canvas (faces only; needles are meshes so they
// move smoothly every frame without re-uploading a texture).
// ---------------------------------------------------------------------------
// opts: { max, major, minor, sweep, numbers(v), red (fraction), face, tick,
//         num, ring (glow colour or null), label, font }
export function drawDial(g, cx, cy, r, o) {
  const S = o.sweep;
  const a0 = Math.PI / 2 + (Math.PI * 2 - S) / 2;
  if (o.face) {
    const bg = g.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 1.05);
    bg.addColorStop(0, o.face[0]);
    bg.addColorStop(1, o.face[1]);
    g.fillStyle = bg;
    g.beginPath();
    g.arc(cx, cy, r * 1.04, 0, Math.PI * 2);
    g.fill();
  }
  if (o.ring) {
    // illuminated ring: a soft glow under a crisp line
    g.save();
    g.shadowColor = o.ring;
    g.shadowBlur = r * 0.12;
    g.strokeStyle = o.ring;
    g.lineWidth = r * 0.035;
    g.beginPath();
    g.arc(cx, cy, r * 1.0, a0 - 0.05, a0 + S + 0.05);
    g.stroke();
    g.restore();
  }
  if (o.red !== undefined && o.red !== null) {
    g.strokeStyle = o.redColor || '#e0321f';
    g.lineWidth = r * 0.07;
    g.beginPath();
    g.arc(cx, cy, r * 0.9, a0 + S * o.red, a0 + S);
    g.stroke();
  }
  g.save();
  if (o.glow) {
    g.shadowColor = o.glow;
    g.shadowBlur = r * 0.05;
  }
  for (let v = 0; v <= o.max + 1e-6; v += o.minor) {
    const a = a0 + (S * v) / o.max;
    const isMajor = Math.abs(v / o.major - Math.round(v / o.major)) < 1e-6;
    const r0 = r * (isMajor ? 0.8 : 0.88);
    g.strokeStyle = o.tick;
    g.lineWidth = isMajor ? r * 0.034 : r * 0.016;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * r * 0.96, cy + Math.sin(a) * r * 0.96);
    g.stroke();
    if (isMajor && o.numbers) {
      g.fillStyle = o.num;
      g.font = `${o.font || 'bold'} ${Math.round(r * (o.numSize || 0.17))}px Helvetica, Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const rr = r * 0.62;
      g.fillText(o.numbers(v), cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
  }
  if (o.label) {
    g.fillStyle = o.labelColor || o.num;
    g.font = `${Math.round(r * 0.11)}px Helvetica, Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(o.label, cx, cy + r * 0.36);
  }
  g.restore();
}

// A needle on a dial face: pivot group at (u, v) on the face plane, needle
// pointing up (+y) at rest, its round hub in the same mesh (one draw call).
// rotation.z sweeps it (see setNeedle).
export function addNeedle(face, u, v, len, width, mat, tail = 0.2) {
  const piv = new THREE.Group();
  piv.position.set(u, v, 0.003);
  const w0 = width;
  const w1 = width * 0.35;
  const t = -len * tail;
  const p = [-w0 / 2, t, 0, w0 / 2, t, 0, w1 / 2, len, 0, -w0 / 2, t, 0, w1 / 2, len, 0, -w1 / 2, len, 0];
  const hr = width * 1.6;
  const N = 12;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2;
    const a1 = ((i + 1) / N) * Math.PI * 2;
    p.push(0, 0, 0.0005, Math.cos(a0) * hr, Math.sin(a0) * hr, 0.0005, Math.cos(a1) * hr, Math.sin(a1) * hr, 0.0005);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3));
  piv.add(new THREE.Mesh(geo, mat));
  face.add(piv);
  return piv;
}
// value 0..1 along a dial of sweep S (needle starts lower-left, goes clockwise)
export function setNeedle(piv, frac, S) {
  piv.rotation.z = S * 0.5 - S * Math.max(0, Math.min(1, frac));
}

// ---------------------------------------------------------------------------
// Steering wheels (built in the wheel's own space: rim in the XY plane,
// -Z toward the driver) and the driver's gloved hands.
// ---------------------------------------------------------------------------
// style: { R, tube, spokes: [angles], spokeW, hub: [w, h, d], flatBottom,
//          rimColor, hubColor, trimColor, buttons }
export function buildWheel(style, mats) {
  const W = new Baker();
  const R = style.R;
  const tube = style.tube || 0.018;
  const rimGeo = new THREE.TorusGeometry(R, tube, 6, 36);
  if (style.flatBottom) {
    // flatten the lower arc a little (sporty D shape)
    const p = rimGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < -R * 0.82) p.setY(i, -R * 0.82 + (y + R * 0.82) * 0.25);
    }
    rimGeo.computeVertexNormals();
  }
  W.add(mats.leather, rimGeo, style.rimColor, 0, 0, 0, 0, 0, 0, 1, 1, 1.15);
  const [hw, hh, hd] = style.hub;
  W.add(mats.leather, slab(hw, hh, hd, Math.min(hw, hh) * 0.35, 0.012), style.hubColor, 0, style.hubY || 0, -0.01);
  for (const a of style.spokes) {
    const len = R - Math.min(hw, hh) * 0.45;
    const cx = Math.cos(a) * (len / 2 + Math.min(hw, hh) * 0.35);
    const cy = Math.sin(a) * (len / 2 + Math.min(hw, hh) * 0.35) + (style.hubY || 0) * 0.5;
    W.add(mats.leather, slab(len, style.spokeW || 0.034, 0.016, 0.01, 0.005), style.rimColor, cx, cy, -0.004, 0, 0, a);
    if (style.trimColor) W.add(mats.metal, slab(len * 0.6, 0.006, 0.006, 0.002, 0.001), style.trimColor, cx, cy, -0.014, 0, 0, a);
  }
  if (style.buttons) {
    // small button pads on the horizontal spokes
    for (const s of [-1, 1]) {
      for (let i = 0; i < 2; i++) W.add(mats.metal, slab(0.018, 0.012, 0.006, 0.004, 0.001), 0x2a2d31, s * (R * 0.52), 0.012 - i * 0.017, -0.016);
    }
  }
  return W;
}

// Smooth gloved hands on the rim at quarter to three, with short forearms in
// a dark sleeve going back toward the driver (they turn with the wheel).
export function addHands(W, R, mat, sleeve = 0x2c3c55) {
  const glove = 0x232327;
  for (const side of [-1, 1]) {
    const x = side * R;
    W.add(mat, new THREE.SphereGeometry(1, 8, 6), glove, x, 0.006, -0.004, 0, 0, side * 0.25, 0.034, 0.05, 0.034);
    W.add(mat, new THREE.CapsuleGeometry(0.016, 0.05, 2, 6), glove, x + side * 0.006, 0.012, 0.018, 0, 0, side * 0.2);
    W.add(mat, new THREE.CapsuleGeometry(0.011, 0.034, 2, 5), glove, x - side * 0.03, 0.012, -0.016, 0, 0, side * 1.2);
    W.add(mat, new THREE.CylinderGeometry(0.03, 0.033, 0.04, 10), glove, x + side * 0.01, -0.012, -0.05, Math.PI / 2 - 0.5, 0, 0);
    W.add(mat, new THREE.CapsuleGeometry(0.037, 0.24, 2, 8), sleeve, x + side * 0.035, -0.09, -0.19, Math.PI / 2 - 0.62, 0, side * 0.08);
  }
}

// Count what a cabin draws (for the perf notes and tests).
export function cabinStats(root) {
  let calls = 0;
  let tris = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    calls++;
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return { calls, tris: Math.round(tris) };
}

// ---------------------------------------------------------------------------
// Driver-view framing (30 Nov 2026, owner: "you can't even see a tiny bit of
// the front of the car"; reference: a GTA-style inside cam): the dash top
// sits at ~62% of the screen height and a strip of glossy bonnet shows above
// it, so you can judge the gap to the car in front.
// ---------------------------------------------------------------------------

// A dashboard warp: parts above y0 drop by `drop` (blended in over `ramp`),
// and only toward the front (from zA, full by zB), so the dash top comes
// down without moving the console, the floor or the roof.
// Optional zC..zD fades it out again toward the glass, so the far edge
// still meets the windscreen base.
export function dashWarp(drop, y0, ramp, zA, zB, zC = 1e9, zD = 1e9 + 1) {
  const sm = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return (x, y, z) => -drop * sm(y0, y0 + ramp, y) * sm(zA, zB, z) * (1 - sm(zC, zD, z));
}

// The bonnet seen over the dash: a crowned panel from the cowl (z0, y0) to
// the nose (z1, y1), its sides rolling down into the wings and its front
// edge rounded down. UV v runs 0 (cowl) -> 1 (nose) for the reflection.
// opt: { crown, nose (front roll-off), side (wing roll-off), flat }
export function bonnetGeo(w, z0, y0, z1, y1, opt = {}) {
  const crown = opt.crown ?? 0.04;
  const nose = opt.nose ?? 0.05;
  const side = opt.side ?? 0.04;
  const geo = new THREE.PlaneGeometry(w, z1 - z0, 12, 8);
  geo.rotateX(-Math.PI / 2); // facing up, +z toward the nose
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const xn = p.getX(i) / (w / 2);
    const t = p.getZ(i) / (z1 - z0) + 0.5;
    const y = y0 + (y1 - y0) * t + crown * (1 - xn * xn) - nose * Math.pow(Math.max(0, t - 0.82) / 0.18, 2) - side * Math.pow(Math.abs(xn), 5);
    p.setY(i, y);
    p.setZ(i, z0 + t * (z1 - z0));
    uv.setXY(i, xn * 0.5 + 0.5, t);
  }
  geo.computeVertexNormals();
  return geo;
}

// Fake reflection for the bonnet (no extra render pass, no env map): the
// dark dash near the glass, a bright sky band, the street line near the
// nose. Emissive (added on top of the lit paint), dimmed with the fill.
let reflTex = null;
function bonnetReflection() {
  if (reflTex) return reflTex;
  reflTex = canvasTex(64, 128, (g, W, H) => {
    // canvas y = 0 is the nose (v = 1)
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0.0, '#4a4f55');
    gr.addColorStop(0.07, '#20242a');
    gr.addColorStop(0.13, '#8b939c');
    gr.addColorStop(0.3, '#d6e0ea');
    gr.addColorStop(0.55, '#a9b6c4');
    gr.addColorStop(0.78, '#5b6570');
    gr.addColorStop(0.9, '#16181b');
    gr.addColorStop(1.0, '#050506');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    // the A-pillars' dark reflections, slanting in from the sides
    g.fillStyle = 'rgba(0,0,0,0.55)';
    for (const s of [0, 1]) {
      g.beginPath();
      const x0 = s ? W : 0;
      const d = s ? -1 : 1;
      g.moveTo(x0, H * 0.15);
      g.lineTo(x0 + d * W * 0.16, H * 0.15);
      g.lineTo(x0 + d * W * 0.08, H);
      g.lineTo(x0, H);
      g.fill();
    }
  });
  reflTex.anisotropy = 2;
  return reflTex;
}
export function bonnetMaterial(color = 0xffffff, gloss = 0.55) {
  const m = new THREE.MeshPhongMaterial({ color, shininess: 90, specular: 0x8a8a8a });
  m.emissive = new THREE.Color(gloss, gloss, gloss);
  m.emissiveMap = bonnetReflection();
  m.emissiveIntensity = fillNow;
  m.userData.uvScale = 0;
  fillMats.add(m);
  return m;
}
