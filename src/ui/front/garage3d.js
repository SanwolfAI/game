// Your car on a turntable in the front page garage. A small, separate
// Three.js view: made when the front page shows and thrown away (GPU memory
// given back) when play starts, so menus and the city never draw at once.
// The garage walls, lights and floor are CSS (front.css); this canvas only
// draws the car, its floor glow and shadow. ~30 fps, pixel ratio <= 1.5.
import * as THREE from '../../../vendor/three/three.module.js';
import { loadCarModels, playerCarModel } from '../../game/carModels.js';

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,214,140,0.55)');
  r.addColorStop(0.45, 'rgba(255,170,80,0.18)');
  r.addColorStop(1, 'rgba(255,150,60,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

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
  const panel = (w, h, x, y, z, ry, c) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    room.add(m);
  };
  panel(16, 1.2, 0, 6.5, 0, 0, new THREE.Color(5, 4.6, 4)); // long ceiling strips
  room.children[room.children.length - 1].rotation.x = Math.PI / 2;
  panel(10, 3, 0, 3, -14.5, 0, new THREE.Color(1.6, 1.4, 1.1));
  panel(10, 3, -14.5, 3, 0, Math.PI / 2, new THREE.Color(0.7, 0.9, 1.3));
  panel(10, 3, 14.5, 3, 0, -Math.PI / 2, new THREE.Color(1.4, 1.0, 0.7));
  const tex = pm.fromScene(room, 0.04).texture;
  pm.dispose();
  room.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
  return tex;
}

export class Garage3D {
  constructor(host) {
    this.host = host;
    this.renderer = null;
    this.car = null;
    this.typeId = null;
    this.raf = 0;
    this.angle = 0.7;
    this.drag = null;
    this.lastT = 0;
    this.acc = 0;
    this.ready = loadCarModels().catch(() => 0);
    host.addEventListener('pointerdown', (e) => {
      this.drag = { x: e.clientX, a: this.angle };
      try {
        host.setPointerCapture(e.pointerId);
      } catch {}
    });
    host.addEventListener('pointermove', (e) => {
      if (this.drag) this.angle = this.drag.a + (e.clientX - this.drag.x) * 0.012;
    });
    const up = () => (this.drag = null);
    host.addEventListener('pointerup', up);
    host.addEventListener('pointercancel', up);
  }

  #make() {
    if (this.renderer) return true;
    let r;
    try {
      r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch (err) {
      console.warn('[IZK] garage view unavailable', err);
      return false;
    }
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.setClearColor(0x000000, 0);
    this.renderer = r;
    this.host.appendChild(r.domElement);
    const scene = new THREE.Scene();
    scene.environment = studioEnv(r);
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a2018, 0.9));
    const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
    key.position.set(4, 7, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 1.2);
    rim.position.set(-5, 3, -6);
    scene.add(rim);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false }));
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.005;
    scene.add(glow);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.01;
    scene.add(this.shadow);
    this.turn = new THREE.Group();
    scene.add(this.turn);
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    this.resize();
    this.onResize = () => this.resize();
    addEventListener('resize', this.onResize);
    if (this.typeId) this.#placeCar(this.typeId);
    return true;
  }

  resize() {
    if (!this.renderer) return;
    const w = Math.max(2, this.host.clientWidth);
    const h = Math.max(2, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.#frame();
  }

  // camera distance so the car fills the view whatever the screen shape
  #frame() {
    const len = this.size ? Math.max(this.size.z, this.size.x) : 4.4;
    const hgt = this.size ? this.size.y : 1.4;
    const fovH = 2 * Math.atan(Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect);
    const fit = Math.max((len * 0.62) / Math.tan(fovH / 2), (hgt * 1.4) / Math.tan((this.camera.fov * Math.PI) / 360));
    const d = Math.max(4, fit);
    this.camera.position.set(0, hgt * 0.95 + d * 0.22, d);
    this.camera.lookAt(0, hgt * 0.38, 0);
    this.camera.updateProjectionMatrix();
  }

  async show(typeId) {
    this.typeId = typeId;
    await this.ready;
    if (this.typeId !== typeId) return;
    if (this.renderer) this.#placeCar(typeId);
  }

  #placeCar(typeId) {
    if (this.car) this.turn.remove(this.car);
    this.car = null;
    let src = null;
    try {
      src = playerCarModel(typeId);
    } catch (err) {
      console.warn('[IZK] garage car', err);
    }
    if (!src) return;
    // a clone shares geometry and materials with the game car (paint shows here too)
    const car = src.clone(true);
    car.position.set(0, 0, 0);
    car.rotation.set(0, 0, 0);
    const box = new THREE.Box3().setFromObject(car);
    this.size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    car.position.set(-c.x, -box.min.y, -c.z);
    this.car = new THREE.Group();
    this.car.add(car);
    this.turn.add(this.car);
    this.shadow.scale.set(this.size.x * 1.5, this.size.z * 1.25, 1);
    this.#frame();
  }

  start() {
    if (!this.#make()) return;
    if (this.raf) return;
    this.lastT = performance.now();
    const loop = (t) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (t - this.lastT) / 1000);
      this.lastT = t;
      this.acc += dt;
      if (this.acc < 1 / 31) return; // ~30 fps is plenty for a turntable
      const step = this.acc;
      this.acc = 0;
      if (!this.drag) this.angle += step * 0.25;
      this.turn.rotation.y = this.angle;
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  // free the GPU context (before the city loads, or when play starts)
  dispose() {
    this.stop();
    if (!this.renderer) return;
    removeEventListener('resize', this.onResize);
    try {
      if (this.scene.environment) this.scene.environment.dispose();
      for (const o of [this.shadow, this.scene.children.find((x) => x.isMesh && x !== this.shadow)]) {
        if (!o) continue;
        o.geometry.dispose();
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
      this.renderer.dispose();
      this.renderer.forceContextLoss();
    } catch {}
    this.renderer.domElement.remove();
    this.renderer = null;
    this.car = null;
    this.scene = null;
  }
}
