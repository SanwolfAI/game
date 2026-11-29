// Your car on the front page garage floor (and on the Tune page).
//
// 29 Nov 2026 (8 fps + whole-phone freeze fix): this used to be a SECOND
// Three.js WebGLRenderer with MSAA (antialias) and its own 30 fps loop. Every
// visit to the menus made a new GPU context next to the city's, uploaded the
// car a second time and kept drawing while you sat in the menu. On budget
// phones two contexts plus MSAA is exactly what hangs the GPU driver.
//
// Now there is ONE WebGL context in the whole app: the game's own renderer
// draws the car once into a picture (a 2D canvas) when the car or its paint
// changes, or while you drag to turn it. Nothing draws on its own: no loop,
// no extra context, no extra GPU memory for the car. The city is paused and
// hidden behind the menus, so borrowing its renderer for a moment is free.
//
// How the picture gets its see-through background: the car is drawn twice,
// on black and on white; where the two differ the background shows through,
// which gives the alpha (soft edges and the glass stay right).
import * as THREE from '../../../vendor/three/three.module.js';
import { loadCarModels, playerCarModel } from '../../game/carModels.js';

// picture size cap (device pixels). Debug pass 29 Nov 2026: the picture
// used to be capped at the game's own drawing buffer, which on a budget
// phone is ~1 pixel per CSS pixel (less on PowerVR): the car came out
// blocky. Now it is drawn at the screen's real resolution in tiles the size
// of that buffer (camera view offset), and at half size only while dragging.
const MAX_W = 1600;
let studio = null; // shared lights + reflections, made once with the game renderer

function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  r.addColorStop(0, 'rgba(0,0,0,0.75)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// a soft "studio" to reflect in the paint: dark room with a few light panels
function studioEnv(renderer) {
  const pm = new THREE.PMREMGenerator(renderer);
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.BoxGeometry(30, 14, 30), new THREE.MeshBasicMaterial({ color: 0x1a2230, side: THREE.BackSide })));
  const panel = (w, h, x, y, z, ry, c, rx = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    room.add(m);
  };
  panel(16, 1.2, 0, 6.5, 0, 0, new THREE.Color(5, 4.6, 4), Math.PI / 2); // ceiling strip
  panel(10, 3, 0, 3, -14.5, 0, new THREE.Color(1.6, 1.4, 1.1));
  panel(10, 3, -14.5, 3, 0, Math.PI / 2, new THREE.Color(0.7, 0.9, 1.3));
  panel(10, 3, 14.5, 3, 0, -Math.PI / 2, new THREE.Color(1.4, 1.0, 0.7));
  const tex = pm.fromScene(room, 0.04, 0.1, 50, { size: 128 }).texture;
  pm.dispose();
  room.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
  return tex;
}

function makeStudio(renderer) {
  if (studio) return studio;
  const scene = new THREE.Scene();
  try {
    scene.environment = studioEnv(renderer);
  } catch (err) {
    console.warn('[IZK] garage reflections', err);
  }
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a2018, 0.9));
  const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
  key.position.set(4, 7, 5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 1.2);
  rim.position.set(-5, 3, -6);
  scene.add(rim);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  scene.add(shadow);
  const turn = new THREE.Group();
  scene.add(turn);
  studio = { scene, shadow, turn, camera: new THREE.PerspectiveCamera(30, 2, 0.1, 100) };
  return studio;
}

const gameRenderer = () => (window.__izk && window.__izk.renderer) || null;

export class Garage3D {
  constructor(host) {
    this.host = host;
    this.canvas = null;
    this.typeId = null;
    this.car = null;
    this.size = null;
    this.angle = 0.7;
    this.drag = null;
    this.on = false;
    this.pending = 0;
    this.lastDraw = 0;
    this.ready = loadCarModels().catch(() => 0);
    host.addEventListener('pointerdown', (e) => {
      this.drag = { x: e.clientX, a: this.angle };
      try {
        host.setPointerCapture(e.pointerId);
      } catch {}
    });
    host.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      this.angle = this.drag.a + (e.clientX - this.drag.x) * 0.012;
      this.#request(70); // at most ~14 pictures a second while dragging
    });
    const up = () => {
      if (!this.drag) return;
      this.drag = null;
      this.#request(80); // full-size picture once you let go
    };
    host.addEventListener('pointerup', up);
    host.addEventListener('pointercancel', up);
    this.onResize = () => this.on && this.#request(150);
  }

  async show(typeId) {
    this.typeId = typeId;
    this.#dropCar(); // re-clone: the paint may have changed
    await this.ready;
    if (this.typeId !== typeId) return;
    this.#request(0);
  }

  start() {
    if (this.on) return;
    this.on = true;
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'fp-carpic';
      this.canvas.style.cssText = 'width:100%;height:100%;display:block;pointer-events:none';
      this.host.appendChild(this.canvas);
    }
    addEventListener('resize', this.onResize);
    this.#request(0);
  }

  stop() {
    this.on = false;
    clearTimeout(this.pending);
    this.pending = 0;
    removeEventListener('resize', this.onResize);
  }

  // nothing on the GPU belongs to this view; drop the picture
  dispose() {
    this.stop();
    if (this.canvas) {
      this.canvas.width = this.canvas.height = 1;
      this.canvas.remove();
      this.canvas = null;
    }
    this.#dropCar();
  }

  // take our car off the shared studio turntable. Debug pass 29 Nov 2026:
  // the old car was only forgotten, never removed, and the studio is shared
  // by the front page and Tune, so every car you had looked at stayed in the
  // picture (the Polo and the gusheshe drawn on top of each other)
  #dropCar() {
    if (this.car && this.car.parent) this.car.parent.remove(this.car);
    this.car = null;
  }

  #request(wait) {
    if (!this.on || this.pending) return;
    const due = Math.max(0, this.lastDraw + wait - performance.now());
    this.pending = setTimeout(() => {
      this.pending = 0;
      if (!this.on) return;
      try {
        this.#draw();
      } catch (err) {
        console.warn('[IZK] garage picture', err);
      }
    }, due);
  }

  #placeCar(st) {
    if (this.car && this.car.userData.typeId === this.typeId && this.car.parent === st.turn) return true;
    this.#dropCar();
    // anything another garage view (front page / Tune) left behind
    for (const o of [...st.turn.children]) st.turn.remove(o);
    let src = null;
    try {
      src = playerCarModel(this.typeId);
    } catch (err) {
      console.warn('[IZK] garage car', err);
    }
    if (!src) return false;
    // a clone shares geometry and materials with the game car: no new GPU memory
    const car = src.clone(true);
    car.position.set(0, 0, 0);
    car.rotation.set(0, 0, 0);
    car.visible = true;
    const box = new THREE.Box3().setFromObject(car);
    this.size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    car.position.set(-c.x, -box.min.y, -c.z);
    const g = new THREE.Group();
    g.add(car);
    g.userData.typeId = this.typeId;
    st.turn.add(g);
    this.car = g;
    st.shadow.scale.set(this.size.x * 1.5, this.size.z * 1.25, 1);
    return true;
  }

  // camera distance so the car fills the picture whatever its shape
  #frame(cam) {
    const len = this.size ? Math.max(this.size.z, this.size.x) : 4.4;
    const hgt = this.size ? this.size.y : 1.4;
    const fovH = 2 * Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect);
    const fit = Math.max((len * 0.62) / Math.tan(fovH / 2), (hgt * 1.4) / Math.tan((cam.fov * Math.PI) / 360));
    const d = Math.max(4, fit);
    cam.position.set(0, hgt * 0.95 + d * 0.22, d);
    cam.lookAt(0, hgt * 0.38, 0);
    cam.updateProjectionMatrix();
  }

  #draw() {
    const r = gameRenderer();
    if (!r || !this.canvas || !this.typeId) return;
    const st = makeStudio(r);
    if (!this.#placeCar(st)) return;
    const gl = r.domElement;
    const pr = r.getPixelRatio();
    const dpr = Math.max(1, Math.min(3, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1));
    const cssW = Math.max(2, this.host.clientWidth);
    const cssH = Math.max(2, this.host.clientHeight);
    // picture size in screen pixels (half while dragging: quick to redraw)
    const scale = Math.min(1, MAX_W / (cssW * dpr)) * (this.drag ? 0.5 : 1);
    const w = Math.max(2, Math.floor(cssW * dpr * scale));
    const h = Math.max(2, Math.floor(cssH * dpr * scale));
    st.camera.aspect = w / h;
    this.#frame(st.camera);
    st.turn.rotation.y = this.angle;
    // tiles no bigger than the game's drawing buffer
    const bw = Math.max(2, Math.floor(gl.width));
    const bh = Math.max(2, Math.floor(gl.height));

    // borrow the game renderer for a few quick draws, then put everything back
    const prevTarget = r.getRenderTarget();
    const prevVp = r.getViewport(new THREE.Vector4());
    const prevSc = r.getScissor(new THREE.Vector4());
    const prevScOn = r.getScissorTest();
    const prevClear = r.getClearColor(new THREE.Color());
    const prevAlpha = r.getClearAlpha();
    const prevAuto = r.autoClear;
    const shots = [];
    try {
      r.setRenderTarget(null);
      r.autoClear = true;
      r.setScissorTest(true);
      for (const bg of [0x000000, 0xffffff]) {
        r.setClearColor(bg, 1);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d', { willReadFrequently: true });
        for (let y = 0; y < h; y += bh) {
          for (let x = 0; x < w; x += bw) {
            const tw = Math.min(bw, w - x);
            const th = Math.min(bh, h - y);
            st.camera.setViewOffset(w, h, x, y, tw, th);
            r.setViewport(0, 0, tw / pr, th / pr);
            r.setScissor(0, 0, tw / pr, th / pr);
            r.render(st.scene, st.camera);
            // read it back before the browser shows or clears the buffer
            g.drawImage(gl, 0, gl.height - th, tw, th, x, y, tw, th);
          }
        }
        shots.push(g.getImageData(0, 0, w, h));
      }
    } finally {
      st.camera.clearViewOffset();
      r.setRenderTarget(prevTarget);
      r.setViewport(prevVp);
      r.setScissor(prevSc);
      r.setScissorTest(prevScOn);
      r.setClearColor(prevClear, prevAlpha);
      r.autoClear = prevAuto;
    }
    // alpha from the black / white difference
    const [b, wh] = shots;
    const out = new ImageData(w, h);
    const B = b.data;
    const W = wh.data;
    const O = out.data;
    for (let i = 0; i < O.length; i += 4) {
      const diff = (W[i] - B[i] + W[i + 1] - B[i + 1] + W[i + 2] - B[i + 2]) / 3;
      const a = Math.max(0, Math.min(255, 255 - diff));
      if (a < 2) continue;
      const k = 255 / a;
      O[i] = Math.min(255, B[i] * k);
      O[i + 1] = Math.min(255, B[i + 1] * k);
      O[i + 2] = Math.min(255, B[i + 2] * k);
      O[i + 3] = a;
    }
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.getContext('2d').putImageData(out, 0, 0);
    this.lastDraw = performance.now();
  }
}
