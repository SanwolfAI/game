import * as THREE from '../../vendor/three/three.module.js';
import { readablePlane } from '../world/readableBoard.js';
import { hdCanvas } from '../core/hdcanvas.js';
import { toXZ } from '../core/geo.js';
import { registerDialog, dialogOpen } from '../ui/dialogs.js';
import { SECTIONS, drawTest, mark, signSVG, cockpitSVG } from './k53.js';
import { PathMover, carMeshClone } from './taxiRide.js';
import { CarMirrors } from './mirrors.js';
import { bribeKind, bribeBoxHtml, setBribedAll, BRIBE_OK, BRIBE_NO } from './bribe.js';

// Licence before any driving job (Bheko, 19 Nov 2026).
// A new player starts on foot with R2,500 saved, outside a driving school.
// Driving schools: Bho's Driving Academy (real, OSM) plus one at each township
// and suburb mall (made-up names). At a school:
//   1. Learner's licence, R110: the full K53 test (k53.js), 64 questions in
//      three sections, every section must pass. Fail = write again in 2 game days.
//   2. Lessons, R300: practice in the K53 test yard. No fail.
//   3. Driving test, R450: taken at the nearest real testing ground (Umbilo
//      Motor Licensing or Amanzimtoti Testing Grounds). Going in is like a
//      different game: the screen fades and you are in the fenced K53 yard
//      (alley docking, parallel parking, three-point turn; touch a pole and
//      you fail), then the road test round the testing ground. Pass = Code 10.
//      Fail = come back in 2 days (game days), no same-day retry.
//   4. PrDP at a testing ground, R250: needed to carry paying passengers.
// Lessons can also be booked "Pick me up at home" (Bheko, 20 Nov 2026: too
// much walking): the instructor's car drives to your front door within about
// a game hour (izk.wallet.v1 licence.pickup = { at: game ms }); walk up to it
// and ACTION "Start lesson". You are dropped back home afterwards.
// Mirrors (rear-view + both side mirrors) in every car, seen in the inside view.
// State: wallet.licence (localStorage izk.wallet.v1).

const R = (n) => `R${Math.round(n).toLocaleString('en-ZA')}`;
const DAY_MS = 24 * 3600 * 1000;
export const SCHOOLS = [
  { name: "Bho's Driving Academy", lon: 30.994246, lat: -29.764138 },
  { name: 'Siyaqhuba Driving School', at: 'Midway Crossing', lon: 30.94978, lat: -29.76457 },
  { name: 'Phakama Driving School', at: 'KwaMnyandu Shopping Centre', lon: 30.90463, lat: -29.97199 },
  { name: 'Sharp Sharp Driving Academy', at: 'Phoenix Plaza', lon: 31.0057, lat: -29.70091 },
  { name: 'Hamba Kahle Driving School', at: 'Woodview Shopping Centre', lon: 31.02654, lat: -29.68662 },
  { name: 'Thuthuka Driving School', at: 'The Ridge@Shallcross', lon: 30.87965, lat: -29.89991 },
  { name: 'Isibani Driving School', at: 'Croton Plaza', lon: 30.91337, lat: -29.99797 },
  { name: 'Zama Zama Driving Academy', at: 'Lovu Plaza', lon: 31.01897, lat: -29.74353 },
  { name: 'Ubuntu Driving School', at: 'Reservoir Hills Mall', lon: 30.96258, lat: -29.80165 },
  { name: 'Khanya Driving School', at: 'City View Shopping Centre', lon: 31.02111, lat: -29.84175 },
  { name: 'Vuka Driving School', at: 'Galleria Mall', lon: 30.89921, lat: -30.03403 },
  { name: 'Hlanganani Driving School', at: 'Link Hills Shopping Centre', lon: 30.81461, lat: -29.75061 },
];
// Testing grounds (real, OSM): yard test, road test and PrDP
export const DLTCS = [
  { name: 'Umbilo Motor Licensing', lon: 30.982393, lat: -29.886883 },
  { name: 'Amanzimtoti Testing Grounds', lon: 30.85687, lat: -30.09331 },
];
const LEARNERS_FEE = 110;
const LESSON_FEE = 300;
const TEST_FEE = 450;
const PRDP_FEE = 250;
const START_CASH = 25000; // R25,000: buy a cheap house (home.js), the rest pays for school
const NEAR = 14;
const CP_R = 11;
const LIMIT = 60;

// ---- K53 test yard (local metres, +z forward; vehicle yaw 0 faces +z) ----
// Built off the map's north-west corner, where the ground is one flat height,
// so going in feels like a different place.
const YARD = {
  start: { x: 0, z: -34, yaw: 0 },
  cones: [],
  tasks: [
    // reverse into the alley (nose out)
    { id: 'alley', label: 'Alley docking: REVERSE into the bay between the poles and stop', x: -32, z: 22, yaw: Math.PI, tol: 1.4, yawTol: 0.35 },
    // parallel park beside the kerb between the two parked cars
    { id: 'parallel', label: 'Parallel parking: park in the bay by the kerb', x: 36.2, z: 14, yaw: 0, either: true, tol: 1.3, yawTol: 0.3 },
    // turn round inside the narrow road marked by poles
    { id: 'turn', label: 'Three-point turn: turn round between the two pole lines', x: 0, z: 30, box: [-11, 26, 11, 34] },
    { id: 'finish', label: 'Drive back to the start line and stop', x: 0, z: -34, tol: 3 },
  ],
};
(() => {
  const c = YARD.cones;
  // alley bay 3.2 m wide, 8 m deep, open to the south
  for (let z = 17; z <= 26; z += 1.5) c.push([-34, z], [-30, z]);
  for (let x = -33; x <= -31; x += 1) c.push([x, 26.6]);
  // parallel bay along the kerb x=38
  for (let z = 6; z <= 22; z += 2) c.push([38.2, z]);
  // three-point-turn road: two cone lines 8 m apart
  for (let x = -11; x <= 11; x += 2) c.push([x, 25.6], [x, 34.4]);
})();
const YARD_PARKED = [[36.2, 6.5], [36.2, 21.5]];

function yardCanvasTex(w, h, draw) {
  const c = hdCanvas(w, h);
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Licence {
  constructor(wallet, { hud, gps, hf, roads, save, show }) {
    this.w = wallet;
    this.hud = hud;
    this.gps = gps;
    this.hf = hf;
    this.roads = roads;
    this.save = save;
    this.show = show;
    if (!wallet.licence) {
      wallet.licence = { learner: false, code10: false, prdp: false, lessons: 0, retestAt: 0 };
      if (!wallet.r && !wallet.trips) wallet.r = START_CASH; // a new player arrives with savings
      if (wallet.trips) Object.assign(wallet.licence, { learner: true, code10: true, prdp: true }); // old saves already drove taxis
      wallet.startCash = true;
      save();
    }
    // 29 Nov 2026: a new player who claimed the front page's daily reward
    // before the city first loaded never got the R25,000 start savings (the
    // wallet was no longer empty). Give it once to anyone still at the start.
    if (!wallet.startCash && !wallet.trips && !wallet.home && !wallet.licence.learner) {
      wallet.r = (wallet.r || 0) + START_CASH;
      wallet.startCash = true;
      save();
    } else if (!wallet.startCash) {
      wallet.startCash = true;
      save();
    }
    this.L = wallet.licence;
    this.group = new THREE.Group();
    this.group.name = 'licence';
    this.schools = SCHOOLS.map((s) => ({ ...s, kind: 'school', ...this.#kerb(...toXZ(s.lon, s.lat)) }));
    this.dltcs = DLTCS.map((s) => ({ ...s, kind: 'dltc', ...this.#kerb(...toXZ(s.lon, s.lat)) }));
    for (const s of this.schools) this.#marker(s, 0x2f6fd2, ['DRIVING SCHOOL', s.name.toUpperCase()]);
    for (const s of this.dltcs) this.#marker(s, 0x1e5a32, ['TESTING GROUND', s.name.toUpperCase()]);
    this.cpMesh = new THREE.Mesh(new THREE.TorusGeometry(CP_R * 0.55, 0.35, 8, 32), new THREE.MeshBasicMaterial({ color: 0x3fd0ff }));
    this.cpMesh.rotation.x = Math.PI / 2;
    this.cpMesh.visible = false;
    this.group.add(this.cpMesh);
    // the yard sits in the rural north-west corner of the map on a flat pad
    // (the car drives the pad, not the hills under it)
    this.yardO = { x: hf.minX + 700, z: hf.minZ + 700 };
    let top = -Infinity;
    for (let a = -70; a <= 70; a += 10) for (let b = -70; b <= 70; b += 10) top = Math.max(top, hf.heightAt(this.yardO.x + a, this.yardO.z + b));
    this.yardY = top + 0.25;
    const orig = roads.surfaceAt.bind(roads);
    roads.surfaceAt = (x, z, ...rest) => {
      if (this.yard && Math.abs(x - this.yardO.x) < 70 && Math.abs(z - this.yardO.z) < 70) return { y: this.yardY, onRoad: true, deck: false, pc: null };
      return orig(x, z, ...rest);
    };
    this.yard = null; // built on first visit
    this.mode = null; // null | 'lesson' | 'test-yard' | 'test-road'
    this.near = null;
    this.hooks = {}; // put(x, z, yaw): main moves the car and seats the player
    this.#panel();
    this.#fader();
  }

  get licensed() {
    return this.L.code10;
  }

  get canTaxi() {
    return this.L.code10 && this.L.prdp;
  }

  get atSchool() {
    return !!this.mode;
  }

  // freePass: the front page's Free drive and Missions / Testing Ground
  // levels put you behind the wheel of your own car (main menu modes, not
  // the story). Career (story) keeps the real rule: the story teaches it.
  canDrive() {
    return this.L.code10 || !!this.mode || !!this.freePass;
  }

  // "The Bribe" ALL code: every licence at once (learner's, Code 10, PrDP,
  // Code 14 truck); the front page's Licence levels read the same saved flag
  passAll() {
    Object.assign(this.L, { learner: true, code10: true, prdp: true, code14: true });
    this.L.retestAt = 0;
    this.L.learnerRetestAt = 0;
    setBribedAll();
    this.save();
  }

  // the Bribe box on the quiz screen and on the desk
  #bribe() {
    const inp = this.panelEl.querySelector('.izk-bribe input');
    const kind = bribeKind(inp && inp.value);
    if (!kind) {
      this.hud.toast(BRIBE_NO, 2.5);
      if (inp) inp.value = '';
      return;
    }
    if (kind === 'all') {
      this.quiz = null;
      this.passAll();
      this.hud.toast(BRIBE_OK, 4);
      return this.from ? this.#open(this.from) : this.#close();
    }
    // quiz code: only the questionnaire, and only while writing it
    if (!this.quiz) {
      this.hud.toast('That only works while you write the learner\'s test.', 3);
      return;
    }
    this.quiz.ans = this.quiz.qs.map((q) => q.c);
    this.hud.toast(BRIBE_OK, 4);
    return this.#quizResult();
  }

  #nearest(list, x, z) {
    let best = list[0];
    let bd = Infinity;
    for (const s of list) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  why() {
    if (!this.L.learner) return 'You need a licence. GPS set to the nearest driving school.';
    if (!this.L.code10) return 'Book lessons and your driving test at a driving school (GPS set).';
    return 'Taxi work needs a PrDP from a testing ground (GPS set).';
  }

  guide(x = this.lastX || 0, z = this.lastZ || 0) {
    const t = this.L.code10 ? this.#nearest(this.dltcs, x, z) : this.#nearest(this.schools, x, z);
    this.gps.setDestination(t.x, t.z, t.name);
  }

  #kerb(x, z) {
    const nr = this.roads.nearestRoad(x, z, 150);
    if (!nr) return { x, z };
    const dx = x - nr.x;
    const dz = z - nr.z;
    const l = Math.hypot(dx, dz) || 1;
    const off = nr.road.width / 2 + 3;
    return { x: nr.x + (dx / l) * off, z: nr.z + (dz / l) * off, rx: nr.x, rz: nr.z, dirX: nr.dirX, dirZ: nr.dirZ };
  }

  #marker(p, color, lines) {
    const tex = yardCanvasTex(512, 128, (g) => {
      g.fillStyle = '#' + color.toString(16).padStart(6, '0');
      g.fillRect(0, 0, 512, 128);
      g.strokeStyle = '#fff';
      g.lineWidth = 5;
      g.strokeRect(5, 5, 502, 118);
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = 'bold 44px sans-serif';
      g.fillText(lines[0], 256, 44);
      let fs = 28;
      g.font = `bold ${fs}px sans-serif`;
      while (fs > 14 && g.measureText(lines[1]).width > 480) g.font = `bold ${--fs}px sans-serif`;
      g.fillText(lines[1], 256, 96);
    });
    const y = this.hf.heightAt(p.x, p.z);
    const board = new THREE.Mesh(readablePlane(4.4, 1.1), new THREE.MeshBasicMaterial({ map: tex }));
    board.position.set(p.x, y + 3.2, p.z);
    // face the road (the board stands beside it); both sides read left to right
    if (p.rx !== undefined) board.rotation.y = Math.atan2(p.rx - p.x, p.rz - p.z);
    else if (p.dirX !== undefined) board.rotation.y = Math.atan2(p.dirX, p.dirZ) + Math.PI / 2;
    this.group.add(board);
    const pm = new THREE.MeshStandardMaterial({ color: 0x8c9196, metalness: 0.5, roughness: 0.5 });
    for (const s of [-1.9, 1.9]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.2, 6), pm);
      post.position.set(p.x + Math.cos(board.rotation.y) * s, y + 1.6, p.z - Math.sin(board.rotation.y) * s);
      this.group.add(post);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.6, 32), new THREE.MeshBasicMaterial({ color: 0xffd21a, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(p.x, y + 0.08, p.z);
    this.group.add(ring);
  }

  // a brand-new player starts on foot at Bho's, the school car at the kerb
  startSpot() {
    const s = this.schools[0];
    const yaw = s.dirX !== undefined ? Math.atan2(s.dirX, s.dirZ) : 0;
    return { px: s.x, pz: s.z, cx: s.rx ?? s.x, cz: s.rz ?? s.z, yaw };
  }

  update(dt, ent, inVehicle, vehicle, now) {
    this.now = now;
    this.lastX = ent.x;
    this.lastZ = ent.z;
    if (!this.mode && this.passenger) return;
    if (!this.mode && this.L.pickup) this.#pickupTick(dt, ent);
    else this.pickupNear = false;
    if (!this.mode) {
      let hit = null;
      for (const s of this.schools.concat(this.dltcs)) {
        if (Math.abs(s.x - ent.x) < NEAR && Math.abs(s.z - ent.z) < NEAR && Math.hypot(s.x - ent.x, s.z - ent.z) < NEAR) {
          hit = s;
          break;
        }
      }
      // (not over another popup, e.g. the house picker on a new game)
      // nor behind the front page / menus (a new game starts at the school:
      // the desk opened behind the loading screen and then sat under the
      // house picker on Free drive)
      if (hit && this.near !== hit && !dialogOpen() && !document.body.classList.contains('front-on') && !(this.holdDesk && this.holdDesk())) {
        this.near = hit;
        this.#open(hit);
      } else if (!hit && this.near && Math.hypot(this.near.x - ent.x, this.near.z - ent.z) > NEAR + 6) {
        this.near = null;
        this.#close();
      }
      return;
    }
    if (this.mode === 'lesson' || this.mode === 'test-yard') this.#yardTick(dt, inVehicle, vehicle);
    else if (this.mode === 'test-road') this.#roadTick(dt, inVehicle, vehicle);
  }

  // ---------- the yard ----------
  #buildYard() {
    const g = new THREE.Group();
    g.name = 'k53-yard';
    const O = this.yardO;
    const y0 = this.yardY;
    g.position.set(O.x, y0, O.z);
    // HD ground (Bheko, 23 Nov 2026: "even the land was not in HD"): real
    // photo-scanned grass and asphalt (src/assets/hd, CC0) tiled every few
    // metres with full anisotropic filtering, instead of one stretched canvas.
    const hdTex = (file, rx, ry) => {
      const t = new THREE.TextureLoader().load(`./src/assets/hd/${file}`);
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.anisotropy = 16; // three clamps this to what the GPU allows
      return t;
    };
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.MeshStandardMaterial({ map: hdTex('Grass004_diff_1k.jpg', 40, 40), color: 0xb8c79a, roughness: 1 }));
    grass.rotation.x = -Math.PI / 2;
    grass.position.y = -0.05;
    g.add(grass);
    const tar = new THREE.Mesh(new THREE.PlaneGeometry(100, 80), new THREE.MeshStandardMaterial({ map: hdTex('asphalt_02_diff_1k.jpg', 30, 24), color: 0x9a9c9f, roughness: 0.95 }));
    tar.rotation.x = -Math.PI / 2;
    tar.position.set(0, 0.02, 0);
    g.add(tar);
    // painted lines as real strips of paint (crisp edges at any distance),
    // 10 cm wide like the yard lines at a DLTC
    const paint = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const white = paint(0xf2f2ee);
    const yellow = paint(0xf2c230);
    const line = (mat, x0, z0, x1, z1, w = 0.1) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len), mat);
      m.rotation.set(-Math.PI / 2, 0, Math.atan2(x1 - x0, z1 - z0));
      m.position.set((x0 + x1) / 2, 0.03, (z0 + z1) / 2);
      g.add(m);
    };
    line(white, -8, -34, 8, -34, 0.3); // start line
    line(yellow, -34, 16.5, -34, 26.6);
    line(yellow, -30, 16.5, -30, 26.6);
    line(yellow, 38.2, 4, 38.2, 24);
    line(yellow, 35, 8, 35, 20);
    line(white, -11, 25.6, 11, 25.6);
    line(white, -11, 34.4, 11, 34.4);
    // yard edge lines
    line(white, -48, -38, 48, -38, 0.15);
    line(white, -48, 38, 48, 38, 0.15);
    line(white, -48, -38, -48, 38, 0.15);
    line(white, 48, -38, 48, 38, 0.15);
    // kerb for parallel parking
    const kerb = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 22), new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.9 }));
    kerb.position.set(38.6, 0.09, 14);
    g.add(kerb);
    // fence: steel posts every 4 m, two rails, faint mesh panels
    const postGeo = new THREE.BoxGeometry(0.08, 2.2, 0.08);
    postGeo.translate(0, 1.1, 0);
    const steel = new THREE.MeshStandardMaterial({ color: 0x8d949b, metalness: 0.6, roughness: 0.45 });
    const posts = [];
    for (let x = -50; x <= 50; x += 4) posts.push([x, -40], [x, 40]);
    for (let z = -36; z <= 36; z += 4) posts.push([-50, z], [50, z]);
    const postMesh = new THREE.InstancedMesh(postGeo, steel, posts.length);
    const pm = new THREE.Matrix4();
    posts.forEach(([x, z], i) => postMesh.setMatrixAt(i, pm.makeTranslation(x, 0, z)));
    g.add(postMesh);
    const meshMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.4, roughness: 0.6, transparent: true, opacity: 0.22, depthWrite: false });
    for (const [x, z, w, d] of [[0, 40, 100, 0.03], [0, -40, 100, 0.03], [50, 0, 0.03, 80], [-50, 0, 0.03, 80]]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(w, 2.1, d), meshMat);
      f.position.set(x, 1.05, z);
      g.add(f);
      for (const ry of [2.15, 0.1]) {
        const r = new THREE.Mesh(new THREE.BoxGeometry(w + 0.05, 0.05, d + 0.05), steel);
        r.position.set(x, ry, z);
        g.add(r);
      }
    }
    // examiner's office and a board
    const office = new THREE.Mesh(new THREE.BoxGeometry(14, 3.4, 7), new THREE.MeshStandardMaterial({ map: hdTex('white_plaster_rough_01_diff_1k.jpg', 4, 1), color: 0xf1e9d4, roughness: 0.9 }));
    office.position.set(-30, 1.7, -32);
    g.add(office);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(15, 0.3, 8), new THREE.MeshStandardMaterial({ map: hdTex('corrugated_iron_02_diff_1k.jpg', 5, 3), color: 0xa8402f, roughness: 0.7 }));
    roof.position.set(-30, 3.5, -32);
    g.add(roof);
    const boardTex = yardCanvasTex(512, 128, (c) => {
      c.fillStyle = '#1e5a32';
      c.fillRect(0, 0, 512, 128);
      c.fillStyle = '#fff';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = 'bold 40px sans-serif';
      c.fillText('K53 TEST YARD', 256, 44);
      c.font = 'bold 24px sans-serif';
      c.fillText('ETHEKWINI · DRIVER LICENSING', 256, 96);
    });
    boardTex.anisotropy = 8;
    const board = new THREE.Mesh(readablePlane(6, 1.5), new THREE.MeshBasicMaterial({ map: boardTex }));
    board.position.set(-30, 4.6, -28.4);
    g.add(board);
    this.yardTitle = board;
    // K53 poles (Bheko, 23 Nov 2026: "the poles were fuzzy"): 1.2 m red and
    // white striped poles on a black rubber foot, like a real DLTC yard.
    // Thin things far away fall below one pixel and shimmer, so the pole
    // shader keeps every pole at least ~2 pixels wide on screen, and the
    // stripes are a sharp mip-mapped, anisotropic texture.
    const stripes = yardCanvasTex(16, 128, (c) => {
      for (let i = 0; i < 6; i++) {
        c.fillStyle = i % 2 ? '#f4f4f0' : '#d42a1e';
        c.fillRect(0, i * (128 / 6), 16, 128 / 6 + 1);
      }
    });
    stripes.anisotropy = 16;
    const POLE_R = 0.035;
    const poleGeo = new THREE.CylinderGeometry(POLE_R, POLE_R, 1.2, 12, 1);
    poleGeo.translate(0, 0.66, 0);
    const poleMat = new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.45 });
    this.poleU = { uPxPerM: { value: 600 } };
    poleMat.onBeforeCompile = (sh) => {
      sh.uniforms.uPxPerM = this.poleU.uPxPerM;
      sh.vertexShader = `uniform float uPxPerM;\n${sh.vertexShader}`.replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
#ifdef USE_INSTANCING
vec4 poleC = modelViewMatrix * instanceMatrix * vec4(0.0, position.y, 0.0, 1.0);
#else
vec4 poleC = modelViewMatrix * vec4(0.0, position.y, 0.0, 1.0);
#endif
float poleRpx = ${POLE_R.toFixed(3)} * uPxPerM / max(0.3, -poleC.z);
transformed.xz *= max(1.0, 1.0 / poleRpx);`);
    };
    const footGeo = new THREE.CylinderGeometry(0.13, 0.2, 0.08, 16);
    footGeo.translate(0, 0.04, 0);
    const cones = new THREE.InstancedMesh(poleGeo, poleMat, YARD.cones.length);
    const feet = new THREE.InstancedMesh(footGeo, new THREE.MeshStandardMaterial({ color: 0x151617, roughness: 0.9 }), YARD.cones.length);
    const m = new THREE.Matrix4();
    YARD.cones.forEach(([x, z], i) => {
      m.makeTranslation(x, 0, z);
      cones.setMatrixAt(i, m);
      feet.setMatrixAt(i, m);
    });
    g.add(cones, feet);
    this.coneMesh = cones;
    // the two parked cars either side of the parallel bay (real car models)
    for (const [x, z] of YARD_PARKED) {
      let car = null;
      try { car = carMeshClone('polo'); } catch (e) { car = null; }
      if (!car) {
        car = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 4.3), new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.4, roughness: 0.4 }));
        car.position.y = 0.75;
      }
      car.position.x = x;
      car.position.z = z;
      g.add(car);
    }
    // target marker
    this.yardMark = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.5, 48), new THREE.MeshBasicMaterial({ color: 0x3fd0ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    this.yardMark.rotation.x = -Math.PI / 2;
    this.yardMark.position.y = 0.06;
    g.add(this.yardMark);
    this.group.add(g);
    this.yard = g;
  }

  #enterYard(kind, dltc, title = '') {
    if (!this.yard) this.#buildYard();
    this.mode = kind;
    this.testAt = dltc || null;
    this.task = 0;
    this.coneHits = 0;
    this.turnYaw = null;
    this.holdT = 0;
    this.#close();
    const O = this.yardO;
    this.#fade(title || (kind === 'lesson' ? 'DRIVING LESSON · K53 YARD' : `DRIVING TEST · ${dltc.name.toUpperCase()}`), () => {
      this.hooks.put?.(O.x + YARD.start.x, O.z + YARD.start.z, YARD.start.yaw);
      this.gps.clear?.();
      this.hud.setStreet?.('K53 Test Yard');
      this.#showTask();
    });
  }

  #showTask() {
    const t = YARD.tasks[this.task];
    this.yardMark.position.set(t.x, 0.06, t.z);
    this.hud.toast(`${this.mode === 'lesson' ? 'Lesson' : 'Test'} ${this.task + 1}/${YARD.tasks.length}: ${t.label}`, 5);
  }

  #yardTick(dt, inVehicle, vehicle) {
    if (!inVehicle) return;
    const O = this.yardO;
    const lx = vehicle.x - O.x;
    const lz = vehicle.z - O.z;
    // left the yard?
    if (Math.abs(lx) > 49 || Math.abs(lz) > 39) {
      this.hooks.put?.(O.x + YARD.start.x, O.z + YARD.start.z, YARD.start.yaw);
      this.hud.toast('Stay inside the yard.', 2);
      return;
    }
    // cones: a car is about 2 x 4.5 m; test the cone against the car's box
    const fx = Math.sin(vehicle.yaw);
    const fz = Math.cos(vehicle.yaw);
    for (const c of YARD.cones) {
      const dx = c[0] - lx;
      const dz = c[1] - lz;
      if (dx * dx + dz * dz > 16) continue;
      const along = dx * fx + dz * fz;
      const side = dx * fz - dz * fx;
      if (Math.abs(along) < 2.4 && Math.abs(side) < 1.15) {
        if (c.hitT && performance.now() - c.hitT < 2000) continue;
        c.hitT = performance.now();
        if (this.mode === 'test-yard') return this.#fail('you touched a pole');
        this.hud.toast('Pole! In the test that is an instant fail.', 2);
      }
    }
    const t = YARD.tasks[this.task];
    const kmh = Math.abs(vehicle.speedKmh || 0);
    let done = false;
    if (t.box) {
      const [x0, z0, x1, z1] = t.box;
      const inBox = lx > x0 && lx < x1 && lz > z0 && lz < z1;
      if (inBox && this.turnYaw === null) this.turnYaw = vehicle.yaw;
      if (inBox && this.turnYaw !== null) {
        const d = Math.abs(Math.atan2(Math.sin(vehicle.yaw - this.turnYaw), Math.cos(vehicle.yaw - this.turnYaw)));
        if (d > 2.6) done = true;
      }
      if (!inBox && this.turnYaw !== null && !done) this.turnYaw = null;
    } else {
      const dist = Math.hypot(lx - t.x, lz - t.z);
      let yawOk = true;
      if (t.yaw !== undefined) {
        const d = Math.abs(Math.atan2(Math.sin(vehicle.yaw - t.yaw), Math.cos(vehicle.yaw - t.yaw)));
        yawOk = d < t.yawTol || (t.either && Math.PI - d < t.yawTol);
      }
      if (dist < t.tol && yawOk && kmh < 1.5) {
        this.holdT += dt;
        if (this.holdT > 0.8) done = true;
      } else this.holdT = 0;
    }
    if (!done) return;
    this.holdT = 0;
    this.turnYaw = null;
    this.task += 1;
    if (this.task < YARD.tasks.length) return this.#showTask();
    if (this.mode === 'lesson') {
      this.L.lessons = (this.L.lessons || 0) + 1;
      this.save();
      return this.#leave('Lesson done. The instructor says: book your test when you feel ready.');
    }
    // yard passed: the road test round the testing ground
    this.hud.toast('Yard passed! Now the road test.', 3);
    this.#startRoad();
  }

  #startRoad() {
    const s = this.testAt;
    this.mode = 'test-road';
    const cps = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const r = 180 + (k % 2) * 90;
      const nr = this.roads.nearestRoad(s.x + Math.cos(a) * r, s.z + Math.sin(a) * r, 90, (q) => q.width >= 5);
      if (nr) cps.push({ x: nr.x, z: nr.z });
    }
    cps.push({ x: s.rx ?? s.x, z: s.rz ?? s.z, end: true });
    this.road = { cps, i: 0, speeding: 0 };
    this.#fade('ROAD TEST', () => {
      const yaw = s.dirX !== undefined ? Math.atan2(s.dirX, s.dirZ) : 0;
      this.hooks.put?.(s.rx ?? s.x, s.rz ?? s.z, yaw);
      this.#nextCp();
      this.hud.toast(`Road test: ${cps.length} checkpoints, under ${LIMIT} km/h, no knocks`, 5);
    });
  }

  #nextCp() {
    const cp = this.road.cps[this.road.i];
    this.cpMesh.position.set(cp.x, this.hf.heightAt(cp.x, cp.z) + 1.2, cp.z);
    this.cpMesh.visible = true;
    this.gps.setDestination(cp.x, cp.z, cp.end ? 'Back to the testing ground' : `Checkpoint ${this.road.i + 1}`);
  }

  #roadTick(dt, inVehicle, vehicle) {
    const L = this.road;
    this.cpMesh.rotation.z += dt;
    if (!inVehicle) return;
    const kmh = Math.abs(vehicle.speedKmh || 0);
    if (kmh > LIMIT + 5) {
      L.speeding += dt;
      if (L.speeding > 3) return this.#fail(`speeding (${Math.round(kmh)} km/h in a 60 zone)`);
    } else L.speeding = Math.max(0, L.speeding - dt * 0.5);
    const cp = L.cps[L.i];
    if (Math.hypot(cp.x - vehicle.x, cp.z - vehicle.z) < CP_R) {
      if (cp.end && kmh > 8) return;
      L.i += 1;
      if (L.i >= L.cps.length) return this.#pass();
      this.hud.toast(`Checkpoint ${L.i} of ${L.cps.length - 1}`, 1.4);
      this.#nextCp();
    }
  }

  onCrash(impact) {
    if (this.mode && this.mode !== 'lesson' && impact > 4) this.#fail('you hit another car');
  }

  #pass() {
    this.mode = null;
    this.cpMesh.visible = false;
    this.gps.clear?.();
    this.L.code10 = true;
    this.save();
    this.hud.toast('PASSED! Code 10: you can drive. PrDP for taxi work is here too.', 5);
  }

  #fail(why) {
    const at = this.testAt;
    this.mode = null;
    this.cpMesh.visible = false;
    this.gps.clear?.();
    this.L.retestAt = (this.now ? this.now.getTime() : Date.now()) + 2 * DAY_MS;
    this.save();
    this.#fade('FAILED', () => {
      if (at) {
        const yaw = at.dirX !== undefined ? Math.atan2(at.dirX, at.dirZ) : 0;
        this.hooks.put?.(at.rx ?? at.x, at.rz ?? at.z, yaw);
      }
      this.hud.toast(`Failed: ${why}. You can book again in 2 days.`, 6);
      this.hooks.exit?.();
    });
  }

  #leave(msg) {
    const back = this.from;
    this.mode = null;
    this.#fade('', () => {
      if (back) {
        const yaw = back.dirX !== undefined ? Math.atan2(back.dirX, back.dirZ) : 0;
        this.hooks.put?.(back.rx ?? back.x, back.rz ?? back.z, yaw);
      }
      this.hooks.exit?.();
      this.hud.toast(msg, 5);
    });
  }

  // ---------- mirrors (every car, inside view) ----------
  // Real 3D mirrors on the car (mirrors.js): the rear-view hangs from the top
  // of the windscreen, the wing mirrors sit on the door corners outside the
  // side glass, each drawn from its real place on the car (the wings show the
  // flank and tail of your own car), flipped like a mirror. Drag a mirror to
  // aim it, double-tap to reset (Bheko, 19 Nov).
  renderMirrors(renderer, scene, camera, vehicle, inVehicle, insideView) {
    // yard poles keep a minimum on-screen width: pixels per metre at 1 m
    if (this.poleU) this.poleU.uPxPerM.value = renderer.domElement.height / 1.3;
    if (!inVehicle || !insideView || this.mirrorsOff) {
      if (this.framesShown) {
        for (const d of this.mirrorFrames) d.style.display = 'none';
        this.framesShown = false;
        document.body.classList.remove('mirrors-on');
        if (this.mirrors) this.mirrors.hide();
      }
      return;
    } // every car has mirrors (Bheko, 19 Nov)
    if (!this.mirrors) {
      this.mirrors = new CarMirrors(renderer);
      if (this.lowEnd) this.mirrors.lowEnd = true;
    }
    if (!this.mirrorFrames) {
      this.mirrorFrames = [0, 1, 2].map(() => {
        const d = document.createElement('div');
        d.className = 'mirror-hit';
        d.style.cssText = 'position:fixed;z-index:5;pointer-events:auto;touch-action:none;cursor:grab;border-radius:8px;background:transparent;display:none';
        document.body.appendChild(d);
        return d;
      });
      try { this.mirrorAim = JSON.parse(localStorage.getItem('izk.mirrors.v2')) || null; } catch (e) { this.mirrorAim = null; }
      if (!this.mirrorAim || this.mirrorAim.length !== 3) this.mirrorAim = [[0, 0], [0, 0], [0, 0]];
      const save = () => { try { localStorage.setItem('izk.mirrors.v2', JSON.stringify(this.mirrorAim)); } catch (e) { /* ignore */ } };
      this.mirrorFrames.forEach((d, k) => {
        let drag = null;
        let lastTap = 0;
        d.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          e.preventDefault();
          const now = performance.now();
          if (now - lastTap < 300) {
            this.mirrorAim[k][0] = 0;
            this.mirrorAim[k][1] = 0;
            save();
            if (this.hud) this.hud.toast('Mirror reset', 1.2);
          }
          lastTap = now;
          drag = { x: e.clientX, y: e.clientY, a: this.mirrorAim[k][0], b: this.mirrorAim[k][1] };
          try { d.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        });
        d.addEventListener('pointermove', (e) => {
          if (!drag) return;
          e.stopPropagation();
          const yawMax = 0.3;
          const pitchMax = 0.15;
          this.mirrorAim[k][0] = Math.max(-yawMax, Math.min(yawMax, drag.a + (e.clientX - drag.x) * 0.004));
          this.mirrorAim[k][1] = Math.max(-pitchMax, Math.min(pitchMax, drag.b - (e.clientY - drag.y) * 0.004));
        });
        const end = (e) => {
          if (!drag) return;
          e.stopPropagation();
          drag = null;
          save();
        };
        d.addEventListener('pointerup', end);
        d.addEventListener('pointercancel', end);
      });
    }
    const cockpit = vehicle.group.getObjectByName('cockpit');
    this.mirrors.render(scene, camera, vehicle, cockpit, this.mirrorAim);
    // touch areas follow the glass on screen (a little bigger for a thumb)
    const W = renderer.domElement.clientWidth;
    const H = renderer.domElement.clientHeight;
    const boxes = this.mirrors.screenBoxes(camera, W, H);
    boxes.forEach((v, k) => {
      const st = this.mirrorFrames[k].style;
      if (!v) {
        st.display = 'none';
        return;
      }
      const pad = Math.max(6, (44 - Math.min(v.w, v.h)) / 2);
      const key = `${Math.round(v.x)}|${Math.round(v.y)}|${Math.round(v.w)}|${Math.round(v.h)}`;
      if (this.mirrorFrames[k].dataset.k === key && st.display === 'block') return;
      this.mirrorFrames[k].dataset.k = key;
      st.left = `${Math.round(v.x - pad)}px`;
      st.top = `${Math.round(v.y - pad)}px`;
      st.width = `${Math.round(v.w + pad * 2)}px`;
      st.height = `${Math.round(v.h + pad * 2)}px`;
      st.display = 'block';
    });
    if (!this.framesShown) document.body.classList.add('mirrors-on');
    this.framesShown = true;
  }

  // ---------- lesson pick-up at home ----------
  #clock(ms) {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  #pickupTick(dt, ent) {
    const P = this.L.pickup;
    const h = this.homeOf && this.homeOf();
    if (!h) {
      this.L.pickup = null;
      this.save();
      return;
    }
    const now = this.now ? this.now.getTime() : Date.now();
    if (!this.pcar) {
      if (now < P.at) return;
      // the school car (L plates, roof board) drives in from up the road
      const g = new THREE.Group();
      g.name = 'instructor-car';
      g.add(carMeshClone('polo'));
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.32, 0.08), new THREE.MeshBasicMaterial({ map: yardCanvasTex(256, 96, (c) => {
        c.fillStyle = '#ffd21a';
        c.fillRect(0, 0, 256, 96);
        c.fillStyle = '#c4161c';
        c.font = 'bold 64px sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('L', 40, 50);
        c.fillStyle = '#111';
        c.font = 'bold 26px sans-serif';
        c.fillText('DRIVING', 160, 32);
        c.fillText('SCHOOL', 160, 66);
      }) }));
      board.position.set(0, 1.62, -0.1);
      g.add(board);
      this.group.add(g);
      // stop at the kerb in front of the gate
      const ux = h.x - h.rx;
      const uz = h.z - h.rz;
      const ul = Math.hypot(ux, uz) || 1;
      const kx = h.rx + (ux / ul) * Math.max(0, ul - 5.2);
      const kz = h.rz + (uz / ul) * Math.max(0, ul - 5.2);
      const mv = new PathMover(this.roads);
      let route = null;
      const router = this.gps.router;
      for (let k = 0; k < 6 && !route && router; k++) {
        const a = k * 1.05;
        const nr = this.roads.nearestRoad(h.rx + Math.cos(a) * 220, h.rz + Math.sin(a) * 220, 120, (q) => q.width >= 5);
        if (!nr) continue;
        const r = router.route(nr.x, nr.z, nr.dirX, nr.dirZ, kx, kz);
        if (r && r.len > 60 && r.len < 900) route = r;
      }
      if (route) mv.set(route, 1.6);
      this.pcar = { g, mv, moving: !!route, told: false };
      if (!route) {
        const yaw = h.yaw + Math.PI / 2;
        g.position.set(kx, this.roads.surfaceAt(kx, kz, null).y, kz);
        g.rotation.y = yaw;
        this.pcar.x = kx;
        this.pcar.z = kz;
        this.pcar.yaw = yaw;
      }
    }
    const C = this.pcar;
    if (C.moving) {
      const m = C.mv;
      m.step(dt, m.target(9));
      C.g.position.set(m.x, m.y, m.z);
      C.g.rotation.y = m.yaw;
      C.x = m.x;
      C.z = m.z;
      C.yaw = m.yaw;
      if (m.done) C.moving = false;
    } else if (!C.told) {
      C.told = true;
      const far = Math.hypot(ent.x - C.x, ent.z - C.z) > 40;
      this.hud.toast(far ? 'Your instructor is waiting at your house' : 'Your instructor is here: ACTION to start', 3.5);
      if (far) this.gps.setDestination(h.x, h.z, 'Home');
    }
    this.pickupNear = !C.moving && Math.abs(ent.x - C.x) < 9 && Math.abs(ent.z - C.z) < 9 && Math.hypot(ent.x - C.x, ent.z - C.z) < 9;
  }

  #startPickupLesson() {
    const C = this.pcar;
    const h = this.homeOf && this.homeOf();
    if (!C || !h) return;
    this.pickupNear = false;
    this.L.pickup = null;
    this.save();
    this.group.remove(C.g);
    this.pcar = null;
    // afterwards you are dropped back at your gate (the car stays at the kerb)
    this.from = { name: 'Home', x: h.x, z: h.z, rx: C.x, rz: C.z, dirX: Math.sin(C.yaw), dirZ: Math.cos(C.yaw) };
    if (this.gps.dest && this.gps.dest.name === 'Home') this.gps.clear?.();
    this.#enterYard('lesson', null, 'DRIVING LESSON · PICKED UP AT HOME');
  }

  // ---------- panel ----------
  #panel() {
    const p = document.createElement('div');
    p.id = 'licence';
    p.className = 'izk-pop';
    p.style.display = 'none';
    // top layer, tappable, pauses game input while open (ui/dialogs.js)
    registerDialog(p);
    p.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      e.stopPropagation();
      this.#act(b.dataset.a, b.dataset.v);
    });
    p.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target && e.target.closest && e.target.closest('.izk-bribe')) {
        e.preventDefault();
        this.#bribe();
      }
    });
    this.panelEl = p;
  }

  #fader() {
    const f = document.createElement('div');
    f.style.cssText = 'position:fixed;inset:0;z-index:1100;background:#000;color:#ffd21a;display:flex;align-items:center;justify-content:center;font:800 22px system-ui,sans-serif;letter-spacing:1px;text-align:center;opacity:0;pointer-events:none;transition:opacity .45s';
    document.body.appendChild(f);
    this.faderEl = f;
  }

  #fade(title, mid) {
    const f = this.faderEl;
    f.textContent = title;
    f.style.opacity = '1';
    setTimeout(() => {
      mid();
      setTimeout(() => (f.style.opacity = '0'), title ? 1100 : 300);
    }, 480);
  }

  #btn(a, label, v = '') {
    return `<button type="button" class="pop-btn${a === 'close' ? ' dim' : ''}" data-a="${a}" data-v="${v}">${label}</button>`;
  }

  #waitText(at = this.L.retestAt) {
    const t = (at || 0) - (this.now ? this.now.getTime() : Date.now());
    if (t <= 0) return '';
    const h = Math.ceil(t / 3600000);
    return h > 24 ? `${Math.ceil(h / 24)} days` : `${h} hours`;
  }

  #open(site) {
    this.from = site;
    const L = this.L;
    let h = `<b style="color:#ffd21a">${site.name}</b>${site.at ? `<div style="opacity:.7">${site.at}</div>` : '<br>'}`;
    const wait = this.#waitText();
    if (site.kind === 'school') {
      const lw = this.#waitText(L.learnerRetestAt);
      if (!L.learner && lw) h += `<div style="margin-top:6px;color:#ff9a7a">You failed the learner's test. You can write again in ${lw}.</div>`;
      else if (!L.learner) h += `First, your learner's licence: the K53 test, ${R(LEARNERS_FEE)}. 64 questions in 3 sections (controls, road signs, rules of the road). You must pass every section.` + this.#btn('quiz', `Write learner's test ${R(LEARNERS_FEE)}`);
      else if (!L.code10) {
        h += `Learner's: passed. Lessons done: ${L.lessons || 0}.`;
        h += this.#btn('lesson', `Driving lesson in the yard ${R(LESSON_FEE)}`);
        if (L.pickup) h += `<div style="margin-top:8px;color:#9fe0b0">Instructor booked: at your door by ${this.#clock(L.pickup.at)}.</div>`;
        else if (this.homeOf && this.homeOf()) h += this.#btn('pickup', `Lesson: pick me up at home ${R(LESSON_FEE)}`);
        const dl = this.#nearest(this.dltcs, site.x, site.z);
        if (wait) h += `<div style="margin-top:8px;color:#ff9a7a">You failed your last test. Book again in ${wait}.</div>`;
        else h += this.#btn('test', `Driving test at ${dl.name} ${R(TEST_FEE)}`);
      } else h += 'You have your Code 10. Sharp!';
    } else {
      if (!L.code10) h += 'Tests are booked through a driving school. Get your learner\'s and lessons there first.';
      else if (!L.prdp) h += `PrDP (professional driving permit) to carry paying passengers, ${R(PRDP_FEE)}.` + this.#btn('prdp', `Apply for PrDP ${R(PRDP_FEE)}`);
      else h += 'Code 10 and PrDP: you can drive taxis.';
    }
    h += `<div style="margin-top:6px;opacity:.7">Wallet ${R(this.w.r)}</div>`;
    if (!(L.learner && L.code10 && L.prdp && L.code14)) h += bribeBoxHtml();
    h += this.#btn('close', 'Close');
    this.panelEl.classList.remove('k53');
    this.panelEl.innerHTML = h;
    this.panelEl.style.display = 'block';
  }

  #close() {
    this.panelEl.style.display = 'none';
    this.panelEl.classList.remove('k53');
  }

  // ---- the context ACTION button on foot (main.js) ----
  // the school / testing ground the player is standing at, or null
  deskSite() {
    return this.mode ? null : this.near;
  }

  deskLabel() {
    if (this.pickupNear) return 'Start lesson';
    const s = this.deskSite();
    if (!s) return '';
    if (s.kind === 'school') return this.L.code10 ? 'Talk' : 'Start lesson';
    return this.L.code10 && !this.L.prdp ? 'Pay' : 'Talk';
  }

  openDesk() {
    if (this.pickupNear) {
      this.#startPickupLesson();
      return true;
    }
    const s = this.deskSite();
    if (s) this.#open(s);
    return !!s;
  }

  #pay(fee) {
    if (this.w.r < fee) {
      this.hud.toast(`You need ${R(fee)}. Wallet: ${R(this.w.r)}.`, 3);
      return false;
    }
    this.w.r -= fee;
    this.save();
    this.show();
    return true;
  }

  #act(a, v) {
    if (a === 'close') return this.#close();
    if (a === 'bribe') return this.#bribe();
    if (a === 'quiz') {
      if (this.#waitText(this.L.learnerRetestAt)) return;
      if (!this.#pay(LEARNERS_FEE)) return;
      this.quiz = { qs: drawTest(), i: 0, ans: [] };
      this.panelEl.classList.add('k53');
      return this.#quizShow();
    }
    if (a === 'ans') {
      const Q = this.quiz;
      Q.ans[Q.i] = Number(v);
      Q.i += 1;
      if (Q.i < Q.qs.length) return this.#quizShow();
      return this.#quizResult();
    }
    if (a === 'qback') {
      if (this.quiz.i > 0) this.quiz.i -= 1;
      return this.#quizShow();
    }
    if (a === 'qquit') {
      this.quiz = null;
      this.hud.toast('You left the test. The fee is not refunded.', 3);
      return this.#open(this.from);
    }
    if (a === 'again') return this.#open(this.from);
    if (a === 'pickup') {
      const home = this.homeOf && this.homeOf();
      if (!home || this.L.pickup) return;
      if (!this.#pay(LESSON_FEE)) return;
      const now = this.now ? this.now.getTime() : Date.now();
      this.L.pickup = { at: now + (20 + Math.random() * 35) * 60000 };
      this.save();
      this.#close();
      this.gps.setDestination(home.x, home.z, 'Home');
      this.hud.toast(`Booked: instructor at your door by ${this.#clock(this.L.pickup.at)}`, 3.5);
      return;
    }
    if (a === 'lesson') {
      if (!this.#pay(LESSON_FEE)) return;
      return this.#enterYard('lesson', null);
    }
    if (a === 'test') {
      if (this.#waitText()) return;
      if (!this.#pay(TEST_FEE)) return;
      return this.#enterYard('test-yard', this.#nearest(this.dltcs, this.from.x, this.from.z));
    }
    if (a === 'prdp') {
      if (!this.#pay(PRDP_FEE)) return;
      this.L.prdp = true;
      this.save();
      this.#close();
      this.hud.toast('PrDP done. Go to a taxi rank: a boss there will give you a taxi to drive.', 5);
    }
  }

  #quizShow() {
    const { qs, i } = this.quiz;
    const q = qs[i];
    const si = SECTIONS.findIndex((x) => x.id === q.section);
    const sec = SECTIONS[si];
    let first = 0;
    while (qs[first].section !== q.section) first++;
    const n = i - first + 1;
    const pic = q.sign ? signSVG(q.sign) : q.cockpit ? cockpitSVG() : '';
    let h = `<div class="k53-top"><span><b>K53 learner's test</b> · Section ${si + 1} of 3: ${sec.name}</span><span class="k53-n">${n} / ${sec.n}</span></div>`;
    h += `<div class="k53-bar"><i style="width:${Math.round(((i + 1) / qs.length) * 100)}%"></i></div>`;
    h += `<div class="k53-body">${pic ? `<div class="k53-pic${q.cockpit ? ' wide' : ''}">${pic}</div>` : ''}<div class="k53-q"><div class="k53-text">${q.q}</div>`;
    q.opts.forEach((o, k) => {
      h += `<button type="button" class="pop-btn k53-opt${this.quiz.ans[i] === k ? ' picked' : ''}" data-a="ans" data-v="${k}"><b>${'ABC'[k]}</b> ${o}</button>`;
    });
    h += `<div class="k53-foot"><button type="button" class="pop-btn dim" data-a="qback"${i ? '' : ' disabled'}>◀ Back</button><button type="button" class="pop-btn dim" data-a="qquit">Leave test</button></div>${bribeBoxHtml()}</div></div>`;
    this.panelEl.innerHTML = h;
    this.panelEl.scrollTop = 0;
  }

  #quizResult() {
    const r = mark(this.quiz.qs, this.quiz.ans);
    this.quiz = null;
    if (r.ok) this.L.learner = true;
    else this.L.learnerRetestAt = (this.now ? this.now.getTime() : Date.now()) + 2 * DAY_MS;
    this.save();
    let h = `<div class="k53-top"><b style="color:${r.ok ? '#6fe08f' : '#ff8a6b'}">${r.ok ? "PASSED: learner's licence" : 'FAILED'}</b></div><table class="k53-res">`;
    for (const s of r.sections) h += `<tr class="${s.ok ? 'ok' : 'no'}"><td>${s.name}</td><td>${s.right} / ${s.n}</td><td>pass ${s.pass}</td><td>${s.ok ? '✓' : '✗'}</td></tr>`;
    h += '</table>';
    h += `<div style="margin-top:6px">${r.ok ? 'Well done. Next: driving lessons in the K53 yard, then your driving test.' : 'You must pass every section. Study and write again in 2 days.'}</div>`;
    this.panelEl.innerHTML = h + this.#btn('again', 'OK');
  }
}
