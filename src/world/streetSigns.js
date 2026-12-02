import * as THREE from '../../vendor/three/three.module.js';
import { KERB_H } from './roads.js';
import { classifyExits, hintParts, displayName } from '../core/junctionExits.js';

// Street name signs at junctions (SA style: white on green blades on a pole
// at the corner) and the data behind the HUD "next road" hint.
//
// Every junction arm you can drive in on gets one pole at its near-left
// corner (SA drives on the left), just before the stop line:
//   - blade 1 faces you and names the road(s) you are about to cross,
//   - blade 2 is crossed at 90 degrees and names the road you are on (so
//     traffic on the crossing road reads it), like real Durban corners.
// Each blade shows the new name big and the old (pre-2008) name under it in
// brackets when there is one.
//
// Phone budget (PowerVR GE8322 / Samsung A04, 60 FPS): 2 draw calls in total
// (all poles = one InstancedMesh, all blades = one InstancedMesh), blades are
// 2 triangles, poles 12. Text comes from ONE shared 1024x1024 canvas atlas
// (16 slots of 512x128), drawn on demand per name and reused (LRU). Only
// poles within VIEW m of the camera exist; they dither in from VIEW to
// VIEW - FADE m so nothing pops. The near set is rebuilt ~4x a second, the
// per-blade fade/scale every frame (a few dozen matrices). No lights: the
// blades are Lambert lit by the scene plus a little self-glow at night
// (retro-reflective look).

const VIEW = 165; // m: signs exist and fade in from here
const FADE = 30; // m: dither-in distance
const GRID = 100;
const SLOT_W = 512;
const SLOT_H = 128;
const SLOTS_X = 2;
const SLOTS_Y = 8;
const SLOTS = SLOTS_X * SLOTS_Y;
const MAX_POLES = 96;
const MAX_BLADES = MAX_POLES * 3;
const BLADE_W = 2.5; // m at close range
const BLADE_H = BLADE_W * (SLOT_H / SLOT_W);
const MOUNT = 2.55; // m: bottom of the lowest blade above the pavement
// Distance boost so a blade reads from further away in driver view: real size
// up close, growing to SCALE_MAX at SCALE_FAR m (a game liberty, like the big
// direction boards).
const SCALE_NEAR = 30;
const SCALE_FAR = 110;
const SCALE_MAX = 2.1;

const SKIP_IN = { motorway: 1, trunk: 1, motorway_link: 1, trunk_link: 1, primary_link: 1, secondary_link: 1, tertiary_link: 1, service: 1, track: 1, path: 1, footway: 1, cycleway: 1, pedestrian: 1 };

function bladeMaterial(tex) {
  const mat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
  const glow = { value: 0.12 };
  mat.userData.glow = glow;
  const tw = (1 / SLOTS_X).toFixed(5);
  const th = (1 / SLOTS_Y).toFixed(5);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = glow;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aTile;\nattribute float aFade;\nvarying vec2 vTile;\nvarying float vFade;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n  vTile = aTile;\n  vFade = aFade;\n  vMapUv = vec2(aTile.x + uv.x * ${tw}, aTile.y + uv.y * ${th});`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow;\nvarying vec2 vTile;\nvarying float vFade;')
      .replace(
        '#include <map_fragment>',
        `{
  // screen-door fade (opaque, no sorting): 4x4 ordered dither
  vec2 q = mod(floor(gl_FragCoord.xy), 4.0);
  float b = mod(q.x * 4.0 + q.y * 7.0 + q.x * q.y * 3.0, 16.0) / 16.0 + 0.03;
  if (vFade < b) discard;
  vec2 uvv = vMapUv;
  // both faces read the right way round
  if (!gl_FrontFacing) uvv.x = 2.0 * vTile.x + ${tw} - uvv.x;
  diffuseColor *= texture2D(map, uvv);
}`
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * uGlow;');
  };
  mat.customProgramCacheKey = () => 'streetBlade';
  return mat;
}

// point `dist` m along a piece from the node end e (index into pc.s)
function idxAlong(e, dist) {
  const s = e.pc.s;
  if (!s) return -1;
  if (e.atStart) {
    for (let i = 0; i < s.m; i++) if (s.ds[i] >= dist) return i;
    return s.m - 1;
  }
  const L = s.ds[s.m - 1];
  for (let i = s.m - 1; i >= 0; i--) if (L - s.ds[i] >= dist) return i;
  return 0;
}

export class StreetSigns {
  constructor({ roads }) {
    this.roads = roads;
    this.group = new THREE.Group();
    this.group.name = 'street-name-signs';
    this.arms = [];
    this.grid = new Map();
    try {
      this.#genArms();
    } catch (err) {
      console.warn('[IZK] street signs failed', err);
    }

    this.canvas = document.createElement('canvas');
    this.canvas.width = SLOT_W * SLOTS_X;
    this.canvas.height = SLOT_H * SLOTS_Y;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = THREE.Texture.DEFAULT_ANISOTROPY;
    this.slotKey = new Array(SLOTS).fill(null);
    this.slotUsed = new Float64Array(SLOTS);
    this.slotOf = new Map(); // text key -> slot
    this.tick = 0;

    const bladeGeo = new THREE.PlaneGeometry(1, 1);
    bladeGeo.translate(0, 0.5, 0); // anchored at its bottom edge
    this.tile = new Float32Array(MAX_BLADES * 2);
    this.fade = new Float32Array(MAX_BLADES);
    bladeGeo.setAttribute('aTile', new THREE.InstancedBufferAttribute(this.tile, 2));
    bladeGeo.setAttribute('aFade', new THREE.InstancedBufferAttribute(this.fade, 1));
    this.mat = bladeMaterial(this.tex);
    this.blades = new THREE.InstancedMesh(bladeGeo, this.mat, MAX_BLADES);
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 6, 1, true);
    poleGeo.translate(0, 0.5, 0);
    this.poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: 0x9aa1a6 }), MAX_POLES);
    for (const m of [this.blades, this.poles]) {
      m.count = 0;
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
    this.near = []; // poles in view: { arm, d }
    this.acc = 1;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this.stats = { arms: this.arms.length, poles: 0, blades: 0, slots: 0, drawCalls: 2 };
  }

  // ---- data ----------------------------------------------------------------
  #genArms() {
    for (const node of this.roads.rnodes.values()) {
      if (node.ends.length < 3) continue;
      let named = 0;
      for (const e of node.ends) if (e.pc.road.newName) named++;
      if (!named) continue;
      for (const e of node.ends) {
        const road = e.pc.road;
        if (road.oneway && e.atStart) continue; // traffic only leaves here
        if (SKIP_IN[road.cls]) continue;
        const arm = { node, e, sign: undefined };
        this.arms.push(arm);
        const k = Math.floor(node.x / GRID) * 100000 + Math.floor(node.z / GRID);
        let l = this.grid.get(k);
        if (!l) this.grid.set(k, (l = []));
        l.push(arm);
      }
    }
  }

  // exits of an arm's junction for classifyExits (heading = into the node)
  #exits(arm, forDriving) {
    const out = [];
    for (const o of arm.node.ends) {
      if (o === arm.e) continue;
      const r = o.pc.road;
      if (forDriving && r.oneway && !o.atStart) continue; // no entry
      if (forDriving && (r.cls === 'motorway' || r.cls === 'trunk')) continue;
      out.push({ dx: o.dx, dz: o.dz, name: r.newName || '', old: r.oldName || '', cls: r.cls });
    }
    return out;
  }

  // The 3D sign of an arm (cached): pole position and its blades.
  #signFor(arm) {
    if (arm.sign !== undefined) return arm.sign;
    arm.sign = null;
    const e = arm.e;
    const pc = e.pc;
    const road = pc.road;
    if (pc.elevated || pc.bridge || road.rank < 2 || road.rank > 7 || pc.len < 10 || !pc.s) return null;
    const cls = classifyExits(-e.dx, -e.dz, this.#exits(arm, false));
    const own = road.newName || '';
    const cross = [];
    const seen = new Set([own.toLowerCase()]);
    for (const x of cls.left.concat(cls.right, cls.ahead)) {
      const k = x.name.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      cross.push(x);
    }
    if (!cross.length) return null;
    const trim = (e.atStart ? pc.trimA : pc.trimB) || arm.node.r || 6;
    const i = idxAlong(e, trim + 1.6);
    if (i < 0) return null;
    const s = pc.s;
    // left of the arriving traffic = (-dz, dx) with (dx, dz) pointing away from the node
    const lx = -e.dz;
    const lz = e.dx;
    const off = pc.hw + 0.9;
    const x = s.xs[i] + lx * off;
    const z = s.zs[i] + lz * off;
    const yaw = Math.atan2(e.dx, e.dz); // +Z of the blade faces the arriving driver
    const blades = [];
    for (const c of cross.slice(0, 2)) blades.push({ text: displayName(c.name), old: c.old ? displayName(c.old) : '', cross: false });
    if (own) blades.push({ text: displayName(own), old: road.oldName ? displayName(road.oldName) : '', cross: true });
    for (const b of blades) b.key = b.text + '|' + b.old;
    arm.sign = { x, z, y: s.ys[i] + KERB_H, yaw, lx, lz, ex: e.dx, ez: e.dz, blades };
    return arm.sign;
  }

  // ---- atlas -----------------------------------------------------------------
  #slotFor(key, b) {
    let s = this.slotOf.get(key);
    if (s !== undefined) {
      this.slotUsed[s] = this.tick;
      return s;
    }
    // free slot, else the least recently used one not needed this pass
    s = this.slotKey.indexOf(null);
    if (s < 0) {
      let best = -1;
      let bu = Infinity;
      for (let j = 0; j < SLOTS; j++) {
        if (this.slotUsed[j] >= this.tick) continue;
        if (this.slotUsed[j] < bu) {
          bu = this.slotUsed[j];
          best = j;
        }
      }
      if (best < 0) return -1;
      s = best;
      this.slotOf.delete(this.slotKey[s]);
    }
    this.slotKey[s] = key;
    this.slotOf.set(key, s);
    this.slotUsed[s] = this.tick;
    this.#draw(s, b.text, b.old);
    this.texDirty = true;
    return s;
  }

  #draw(slot, text, old) {
    const ctx = this.ctx;
    const x0 = (slot % SLOTS_X) * SLOT_W;
    const y0 = Math.floor(slot / SLOTS_X) * SLOT_H;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, SLOT_W, SLOT_H);
    ctx.clip();
    ctx.fillStyle = '#0d6b3c';
    ctx.fillRect(x0, y0, SLOT_W, SLOT_H);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.strokeRect(x0 + 6, y0 + 6, SLOT_W - 12, SLOT_H - 12);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const maxW = SLOT_W - 34;
    const cx = x0 + SLOT_W / 2;
    // never cut: shrink to fit (old name line smaller, under the new one)
    let fs = old ? 54 : 70;
    ctx.font = `bold ${fs}px Arial, Helvetica, sans-serif`;
    while (ctx.measureText(text).width > maxW && fs > 22) {
      fs -= 2;
      ctx.font = `bold ${fs}px Arial, Helvetica, sans-serif`;
    }
    if (old) {
      ctx.fillText(text, cx, y0 + 46);
      let fo = Math.min(38, fs * 0.8);
      const o = `(${old})`;
      ctx.font = `bold ${fo | 0}px Arial, Helvetica, sans-serif`;
      while (ctx.measureText(o).width > maxW && fo > 16) {
        fo -= 2;
        ctx.font = `bold ${fo | 0}px Arial, Helvetica, sans-serif`;
      }
      ctx.fillStyle = '#d6eadc';
      ctx.fillText(o, cx, y0 + 96);
    } else {
      ctx.fillText(text, cx, y0 + SLOT_H / 2 + 2);
    }
    ctx.restore();
  }

  // ---- per frame --------------------------------------------------------------
  setNight(n) {
    this.mat.userData.glow.value = 0.1 + 0.32 * Math.max(0, Math.min(1, n));
  }

  update(dt, camX, camZ) {
    this.acc += dt;
    if (this.acc >= 0.25) {
      this.acc = 0;
      this.#refill(camX, camZ);
    }
    this.#place(camX, camZ);
  }

  #refill(camX, camZ) {
    const near = [];
    const R = Math.ceil(VIEW / GRID);
    const g0x = Math.floor(camX / GRID);
    const g0z = Math.floor(camZ / GRID);
    for (let gz = g0z - R; gz <= g0z + R; gz++) {
      for (let gx = g0x - R; gx <= g0x + R; gx++) {
        const l = this.grid.get(gx * 100000 + gz);
        if (!l) continue;
        for (const arm of l) {
          const d = Math.hypot(arm.node.x - camX, arm.node.z - camZ);
          if (d > VIEW + 10) continue;
          const sg = this.#signFor(arm);
          if (sg) near.push({ arm, sg, d });
        }
      }
    }
    near.sort((a, b) => a.d - b.d);
    if (near.length > MAX_POLES) near.length = MAX_POLES;
    this.tick++;
    for (const it of near) {
      for (const b of it.sg.blades) b.slot = this.#slotFor(b.key, b);
    }
    if (this.texDirty) {
      this.tex.needsUpdate = true;
      this.texDirty = false;
    }
    this.near = near;
    let used = 0;
    for (const k of this.slotKey) if (k) used++;
    this.stats.slots = used;
  }

  #place(camX, camZ) {
    const m = this._m;
    const q = this._q;
    const p = this._p;
    const sc = this._s;
    let nb = 0;
    let np = 0;
    for (const it of this.near) {
      const sg = it.sg;
      const d = Math.hypot(sg.x - camX, sg.z - camZ);
      if (d > VIEW) continue;
      const fade = Math.min(1, (VIEW - d) / FADE);
      const k = Math.min(1, Math.max(0, (d - SCALE_NEAR) / (SCALE_FAR - SCALE_NEAR)));
      const scale = 1 + (SCALE_MAX - 1) * k;
      const w = BLADE_W * scale;
      const h = BLADE_H * scale;
      let y = sg.y + MOUNT;
      let shown = 0;
      for (const b of sg.blades) {
        if (b.slot < 0 || b.slot === undefined || nb >= MAX_BLADES) continue;
        // facing blade hangs toward the road; the crossed one toward the junction
        const yaw = b.cross ? sg.yaw + Math.PI / 2 : sg.yaw;
        const ox = b.cross ? -sg.ex : -sg.lx;
        const oz = b.cross ? -sg.ez : -sg.lz;
        const o = w * 0.5 - 0.12;
        q.setFromAxisAngle(this._up, yaw);
        p.set(sg.x + ox * o, y, sg.z + oz * o);
        sc.set(w, h, 1);
        m.compose(p, q, sc);
        this.blades.setMatrixAt(nb, m);
        this.tile[nb * 2] = (b.slot % SLOTS_X) / SLOTS_X;
        this.tile[nb * 2 + 1] = 1 - (Math.floor(b.slot / SLOTS_X) + 1) / SLOTS_Y;
        this.fade[nb] = fade;
        nb++;
        shown++;
        y += h + 0.04 * scale;
      }
      if (!shown || np >= MAX_POLES) continue;
      q.identity();
      p.set(sg.x, sg.y - 0.05, sg.z);
      sc.set(1, y - sg.y + 0.1, 1);
      m.compose(p, q, sc);
      this.poles.setMatrixAt(np++, m);
    }
    this.blades.count = nb;
    this.poles.count = np;
    this.blades.instanceMatrix.needsUpdate = true;
    this.blades.geometry.attributes.aTile.needsUpdate = true;
    this.blades.geometry.attributes.aFade.needsUpdate = true;
    this.poles.instanceMatrix.needsUpdate = true;
    this.stats.poles = np;
    this.stats.blades = nb;
  }

  // ---- HUD "next road" hint ----------------------------------------------------
  // The next junction ahead of a car at x/z heading (fx, fz) on road `road`
  // (the road object from roads.js), within `ahead` m: { dist, parts } where
  // parts come from hintParts() (left / ahead / right / both), or null.
  nextJunction(x, z, fx, fz, road, ahead = 100) {
    const fl = Math.hypot(fx, fz) || 1;
    fx /= fl;
    fz /= fl;
    let best = null;
    let bd = ahead;
    const R = Math.ceil(ahead / GRID);
    const g0x = Math.floor(x / GRID);
    const g0z = Math.floor(z / GRID);
    for (let gz = g0z - R; gz <= g0z + R; gz++) {
      for (let gx = g0x - R; gx <= g0x + R; gx++) {
        const l = this.grid.get(gx * 100000 + gz);
        if (!l) continue;
        for (const arm of l) {
          const n = arm.node;
          const vx = n.x - x;
          const vz = n.z - z;
          const d = Math.hypot(vx, vz);
          if (d > bd || d < (n.r || 6) * 0.6) continue;
          if ((vx * fx + vz * fz) / d < 0.8) continue; // not ahead of us
          const e = arm.e;
          if (-e.dx * fx - e.dz * fz < 0.6) continue; // arm runs another way
          // on this arm: same road, or close to the arm's line
          const lat = Math.abs(vx * e.dz - vz * e.dx);
          if (e.pc.road !== road && (!road || e.pc.road.newName !== road.newName || !road.newName) && lat > e.pc.hw + 4) continue;
          bd = d;
          best = arm;
        }
      }
    }
    if (!best) return null;
    const cls = classifyExits(-best.e.dx, -best.e.dz, this.#exits(best, true));
    const parts = hintParts(cls, road ? road.newName : '');
    if (!parts.length) return null;
    return { dist: bd, parts, node: best.node };
  }
}
