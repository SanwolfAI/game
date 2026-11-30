import * as THREE from '../../vendor/three/three.module.js';
import { WORLD } from './worldLight.js';
import { BEAM } from '../game/carLights.js';

// Cat's eyes / road studs (owner, 1 Dec 2026: "put those shining things on
// the road for easy road spotting"). SA style: white on the centre line and
// lane lines, red on the left edge, yellow on the right (median) edge of a
// one-way carriageway. Main roads only (tertiary and up), only within
// ~170 m of the player, rebuilt about once a second as you drive.
//
// They do not glow by themselves: the vertex shader lights each stud by the
// player's headlight beam (distance along it, how far off to the side, longer
// reach on bright lights), with a faint glint from the street lights.
// One instanced additive draw call, 2 triangles per stud, no real lights.

const R = 170; // metres around the player
const STEP = 12; // metres between studs
const MAX = 1600;
const WHITE = new THREE.Color(1, 1, 1);
const RED = new THREE.Color(1, 0.08, 0.04);
const YELLOW = new THREE.Color(1, 0.72, 0.05);

const VERT = /* glsl */ `
uniform vec3 uBeamPos;
uniform vec2 uBeamDir;
uniform float uReach;
uniform float uSpread;
uniform float uAmb;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  vUv = uv;
  vec4 c = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec2 d = c.xz - uBeamPos.xz;
  float along = dot(d, uBeamDir);
  float side = abs(d.x * uBeamDir.y - d.y * uBeamDir.x);
  float inCone = 1.0 - smoothstep(along * uSpread + 2.0, along * uSpread + 6.0, side);
  float reach = (1.0 - smoothstep(uReach * 0.55, uReach, along)) * smoothstep(1.0, 5.0, along);
  float lit = clamp(inCone * reach + uAmb, 0.0, 1.2);
  vCol = instanceColor * lit;
  // grow with distance so a stud stays a few pixels wide far down the road
  float dist = length(cameraPosition - c.xyz);
  float grow = clamp(1.0 + dist / 30.0, 1.0, 5.0);
  vec3 p = position * vec3(grow, grow, 1.0);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  vec2 q = (vUv - 0.5) * vec2(2.0, 2.0);
  float m = 1.0 - smoothstep(0.35, 1.0, length(q));
  gl_FragColor = vec4(vCol * m * uOpacity, 1.0);
}`;

export class RoadStuds {
  constructor(roads) {
    this.roads = roads;
    this.list = [];
    for (const r of roads.roads) {
      if (r.unpaved || (r.rank || 0) < 5 || r.pts.length < 2) continue;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const [x, z] of r.pts) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      this.list.push({ r, minX, maxX, minZ, maxZ });
    }
    const geo = new THREE.PlaneGeometry(0.24, 0.12); // faces +Z: turned to face along the road
    geo.translate(0, 0.07, 0);
    this.uni = {
      uBeamPos: { value: new THREE.Vector3() },
      uBeamDir: { value: new THREE.Vector2(0, 1) },
      uReach: { value: 0 },
      uSpread: { value: 0.35 },
      uAmb: { value: 0.05 },
      uOpacity: { value: 1 }
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uni,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    this.mesh.name = 'road-studs';
    this.lastX = Infinity;
    this.lastZ = Infinity;
    this.t = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
    this._up = new THREE.Vector3(0, 1, 0);
  }

  update(dt, px, pz) {
    const n = WORLD.night.value;
    const on = n > 0.2;
    this.mesh.visible = on && this.mesh.count > 0;
    if (!on) {
      this.lastX = Infinity; // rebuild as soon as night comes
      return;
    }
    this.t -= dt;
    const moved = (px - this.lastX) ** 2 + (pz - this.lastZ) ** 2;
    if (moved > 25 * 25 || (this.t <= 0 && moved > 4)) {
      this.t = 1;
      this.lastX = px;
      this.lastZ = pz;
      this.#rebuild(px, pz);
      this.mesh.visible = this.mesh.count > 0;
    }
    const u = this.uni;
    u.uBeamPos.value.set(BEAM.x, BEAM.y, BEAM.z);
    u.uBeamDir.value.set(BEAM.fx, BEAM.fz);
    u.uReach.value = BEAM.reach * 1.25; // retro-reflectors shine back from past the beam's road pool
    u.uSpread.value = BEAM.high ? 0.22 : 0.4;
    u.uAmb.value = 0.06;
    u.uOpacity.value = Math.min(1, n * 1.4);
  }

  #put(i, x, y, z, yaw, col) {
    this._p.set(x, y, z);
    this._q.setFromAxisAngle(this._up, yaw);
    this._m.compose(this._p, this._q, this._s);
    this.mesh.setMatrixAt(i, this._m);
    this.mesh.setColorAt(i, col);
  }

  #rebuild(px, pz) {
    const roads = this.roads;
    let k = 0;
    const R2 = R * R;
    for (const e of this.list) {
      if (k >= MAX) break;
      if (e.maxX < px - R || e.minX > px + R || e.maxZ < pz - R || e.minZ > pz + R) continue;
      const r = e.r;
      const pts = r.pts;
      const half = r.width / 2 - 0.35;
      // offsets (+ = left of the way's drawing direction) and colours
      const lanes = [];
      if (r.oneway) {
        lanes.push([half, RED], [-half, YELLOW]);
        for (let l = 1; l < r.lanes; l++) lanes.push([half - (r.width - 0.7) * (l / r.lanes), WHITE]);
      } else {
        lanes.push([0, WHITE], [half, RED], [-half, RED]);
      }
      let acc = 0;
      let next = STEP * 0.5;
      for (let i = 1; i < pts.length && k < MAX; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const seg = Math.hypot(dx, dz);
        if (seg < 1e-3) continue;
        const fx = dx / seg;
        const fz = dz / seg;
        const lx = fz; // left of travel (SA keep-left convention used by the traffic AI)
        const lz = -fx;
        const yaw = Math.atan2(fx, fz);
        while (next <= acc + seg && k < MAX) {
          const t = next - acc;
          const x = a[0] + fx * t;
          const z = a[1] + fz * t;
          next += STEP;
          if ((x - px) ** 2 + (z - pz) ** 2 > R2) continue;
          const y = roads.roadHeightAt(r, next - STEP, x, z) + 0.02;
          for (const [off, col] of lanes) {
            if (k >= MAX) break;
            this.#put(k++, x + lx * off, y, z + lz * off, yaw, col);
          }
        }
        acc += seg;
      }
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
