// Mobile polish (25 Nov 2026): steering choice (wheel / buttons / tilt),
// first-time tutorial, achievements, vibration, pause-menu shortcuts.
// 28 Nov 2026: the title screen, garage, daily reward and settings moved to
// the front page (src/ui/front); menus no longer show the live city behind.
//
// Loaded from index.html BEFORE main.js so the title shows at once, and it
// only talks to the game through window.__izk once the game has booted:
// nothing in main.js depends on it, so if anything here fails the game still
// runs as before.
import { prefs } from './prefs.js';
import { haptic } from './haptics.js';
import { setupControls } from './controls.js';
import { applyLook } from './garage.js';
import { Rewards, rewardsScreen } from './rewards.js';
import { Tutorial } from './tutorial.js';
// the front page and its menus (28 Nov 2026) replace the old title screen,
// garage and settings popups; this file keeps the in-game hooks
import { front, frontOn, hookWorld, frame as frontFrame, crash as frontCrash, setTutorialHook } from '../front/index.js';
import { applyLayout } from '../front/layout.js';
import { registerDialog } from '../dialogs.js';
import { toXZ } from '../../core/geo.js';
import { MABHIDA } from '../../world/landmarks.js';
import { perfPass } from '../../world/perfPass.js';
import { applyPerfPrefs } from './perfPrefs.js';

const qs = new URLSearchParams(location.search);
const robot = navigator.webdriver && qs.get('front') !== '1' && qs.get('title') !== '1';

let z = null; // window.__izk once booted
let rewards = null;
let rwScreen = null;
let tutorial = null;
let farCull = null;

function makeScreens() {
  const fares = z.fares;
  const hud = fares && fares.hud;
  const wallet = fares ? fares.wallet : { r: 0 };
  const showW = () => fares && fares.showWallet();
  const saveW = () => fares && fares.saveWallet();
  rewards = new Rewards({ wallet, saveWallet: saveW, showWallet: showW, toast: (m, t) => hud && hud.toast(m, t) });
  try {
    const [mx, mz] = toXZ(MABHIDA.lon, MABHIDA.lat);
    const [bx, bz] = toXZ(31.0376, -29.8478); // North Beach promenade
    rewards.places = [
      { id: 'stadium', x: mx, z: mz, r: 260 },
      { id: 'beach', x: bx, z: bz, r: 220 }
    ];
  } catch {}
  // achievements list (the daily reward is on the front page now); closing
  // it goes back to the pause menu, the world stays paused
  rwScreen = rewardsScreen(rewards, () => document.getElementById('menu')?.classList.add('open'));
  tutorial = new Tutorial({
    getState: tutState,
    pay: (n) => {
      wallet.r = (wallet.r || 0) + n;
      saveW();
      showW();
    }
  });
  registerDialog(rwScreen.root, { keepParent: true });
  setTutorialHook(() => setTimeout(() => tutorial.start(), 300));
}

// ---- per-frame hook (runs inside the game's own frame, never while paused)
const tut = { inVehicle: true, steer: 0, kmh: 0, brake: 0, gear: 'D', locked: false, sawR: false };
function tutState() {
  return tut;
}

let prevSpeed = 0;
let prevX = 0;
let prevZ = 0;
let nightT = 0;
let night = false;
function perFrame(dt) {
  if (farCull) farCull.update(dt);
  frontFrame(dt);
  const v = z.vehicle;
  const input = v.input;
  const st = z.state();
  const driving = st.inVehicle && !st.riding;
  const speed = v.speed || 0;
  // a sudden stop that the brakes can't do = a crash (walls, poles, cars)
  if (driving && dt > 0) {
    const moved = Math.hypot(v.x - prevX, v.z - prevZ);
    const decel = (Math.abs(prevSpeed) - Math.abs(speed)) / dt;
    if (Math.abs(prevSpeed) > 5 && decel > 28 && moved < 6) onCrash(Math.abs(prevSpeed) - Math.abs(speed));
  }
  prevSpeed = speed;
  prevX = v.x;
  prevZ = v.z;
  if ((nightT -= dt) <= 0) {
    nightT = 1;
    try {
      const h = z.gameClock.now().getHours();
      night = h < 6 || h >= 19;
    } catch {}
  }
  const trips = (z.fares && z.fares.wallet && z.fares.wallet.trips) || 0;
  rewards.track(dt, { driving, speed, night, x: v.x, z: v.z, trips });
  if (tutorial.active) {
    tut.inVehicle = st.inVehicle;
    tut.steer = input.steer;
    tut.kmh = Math.abs(speed) * 3.6;
    tut.brake = input.brake;
    tut.gear = input.gear;
    if (input.gear === 'R') tut.sawR = true;
    tut.locked = input.locked;
    tutorial.update(dt);
  }
}

let crashCd = 0;
function onCrash(impact) {
  const now = performance.now();
  if (now - crashCd < 400) return;
  crashCd = now;
  haptic.crash(impact);
  rewards && rewards.crashed();
  frontCrash(impact);
}

function hookGame() {
  const input = z.vehicle.input;
  setupControls(input);
  input.gearListeners.push(() => haptic.gear());
  if (z.traffic) {
    const prev = z.traffic.onCrash;
    z.traffic.onCrash = (impact, car) => {
      if (prev) prev(impact, car);
      if (impact > 2) onCrash(impact);
    };
  }
  if (z.streetLife && z.streetLife.update) {
    // parked-car bumps come through streetLife's onCrash argument; the
    // sudden-stop check in perFrame covers them
  }
  const orig = input.update.bind(input);
  input.update = (dt, speed) => {
    const r = orig(dt, speed);
    try {
      perFrame(dt);
    } catch (err) {
      if (!perFrame.warned) console.warn('[IZK] polish frame', err);
      perFrame.warned = true;
    }
    return r;
  };
}

// pause menu: Tune / Achievements / Settings / Main menu next to Resume.
// They open over the paused game (it stays paused); Back returns here.
function extendPauseMenu() {
  const panel = document.querySelector('#menu .panel');
  const resume = document.getElementById('m-resume');
  if (!panel || !resume || panel.querySelector('.izk-pm')) return;
  const box = document.createElement('div');
  box.className = 'izk-pm';
  box.innerHTML = '<button type="button" data-k="tune">Tune</button><button type="button" data-k="rewards">Achievements</button><button type="button" data-k="settings">Settings</button><button type="button" data-k="title">Main menu</button>';
  resume.after(box);
  box.addEventListener('click', (e) => {
    const k = e.target && e.target.dataset && e.target.dataset.k;
    if (!k) return;
    haptic.tap();
    if (k === 'rewards') {
      document.getElementById('menu')?.classList.remove('open');
      rwScreen.open();
      return;
    }
    if (!frontOn) {
      // test rigs without the front page: the old behaviour (resume)
      resume.click();
      return;
    }
    if (k === 'tune') front.openFromGame('tune');
    else if (k === 'settings') front.openFromGame('settings');
    else if (k === 'title') front.openMenu('home');
  });
}

// a Tune icon in the in-game drawer (next to map, camera, settings)
function addDrawerButton() {
  const grid = document.querySelector('#t-drawer .dr-grid');
  if (!grid || document.getElementById('t-garage') || !frontOn) return;
  const b = document.createElement('div');
  b.className = 'tbtn small';
  b.id = 't-garage';
  b.setAttribute('aria-label', 'Tune: upgrades and paint');
  b.innerHTML = '<svg class="ico" viewBox="0 0 24 24"><path d="M3 21v-9l9-6 9 6v9"/><path d="M7 21v-6h10v6"/><path d="M7 18h10"/></svg>';
  grid.appendChild(b);
  b.addEventListener('pointerup', (e) => {
    e.preventDefault();
    haptic.tap();
    // pause the game the same way the pause menu does, then open Tune
    document.getElementById('t-pause')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    front.openFromGame('tune');
  });
}

function onBooted() {
  z = window.__izk;
  if (!z || !z.vehicle || !z.vehicle.input) return;
  try {
    applyLook(); // saved paint / rims (gusheshe)
  } catch {}
  try {
    const pp = perfPass(z);
    farCull = pp.cull;
    z.perf = pp;
  } catch (err) {
    console.warn('[IZK] perf pass', err);
  }
  makeScreens();
  try {
    applyPerfPrefs(); // Mirrors on/off, FPS counter
  } catch {}
  hookGame();
  try {
    hookWorld(); // tune, paint, owned cars (front page)
  } catch (err) {
    console.warn('[IZK] front hooks', err);
  }
  applyLayout();
  extendPauseMenu();
  addDrawerButton();
  window.__izk.polish = { rewards, tutorial, rwScreen, front };
  if (!prefs().tutorialDone && !robot) setTimeout(() => tutorial.start(), 1500);
}

(function wait() {
  if (window.__izkBooted) {
    try {
      onBooted();
    } catch (err) {
      console.warn('[IZK] polish not started', err);
    }
    return;
  }
  setTimeout(wait, 200);
})();
