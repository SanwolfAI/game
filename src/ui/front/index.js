// Front page and menus (28 Nov 2026). Loaded from src/ui/polish/index.js,
// before src/main.js.
//
// Load order (29 Nov 2026, owner): app opens -> ONE plain loading screen
// builds the whole city -> front page -> Play / Career / a level starts at
// once (no second load).
// - window.__izkFrontHold tells main.js to draw one frame and then idle:
//   while a menu shows nothing moves and nothing is drawn.
// - Going back to a menu from the game pauses the whole frame loop
//   (window.__izk.pause) and hides the 3D view, HUD and touch controls.
// - One screen at a time (screens.js); one popup at a time.
// - One WebGL context for the whole app (garage3d.js borrows the game's).
import { Screens, popupRoot, closePopup, h } from './screens.js';
import { registerDialog } from '../dialogs.js';
import { prefs } from '../polish/prefs.js';
import { setControlMode } from '../polish/controls.js';
import { onChange, cash, rand, state } from './store.js';
import { homeScreen } from './home.js';
import { careerScreen } from './career.js';
import { missionsScreen, levelsScreen } from './missions.js';
import { dealerScreen } from './dealer.js';
import { tuneScreen, applyTune, applyPaint } from './tune.js';
import { dailyScreen } from './daily.js';
import { settingsScreen } from './settings.js';
import { layoutScreen, applyLayout } from './layout.js';
import { Runner } from './run.js';

const qs = new URLSearchParams(location.search);
// automated rigs (screenshots, physics checks) start straight in the game
// unless they ask for the menus with ?front=1 (or the old ?title=1)
const robot = navigator.webdriver && qs.get('front') !== '1' && qs.get('title') !== '1';
export const frontOn = !(robot || prefs().titleSkip || qs.get('notitle') === '1' || qs.get('nofront') === '1');
if (frontOn) window.__izkFrontHold = true;

let hasSave = false;
try {
  hasSave = !!localStorage.getItem('izk-save-v1');
} catch {}

let screens = null;
let shell = null;
let runner = null;
let mode = 'loading'; // 'loading' | 'menu' | 'game'
let firstPlay = null; // runs once, the first time you drive (tutorial)
let toastEl = null;
let toastT = 0;
let tutorialHook = null;

const z = () => window.__izk;
const booted = () => !!window.__izkBooted && !!z();

function toast(msg) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

function showCash() {
  if (!shell) return;
  const t = rand(cash());
  for (const e of shell.querySelectorAll('[data-cash]')) e.textContent = t;
}

function showShell(on) {
  shell.style.display = on ? '' : 'none';
  document.body.classList.toggle('front-on', on);
}

// ---- menus <-> game ----
function openMenu(name = 'home', params = {}, history = null) {
  if (runner) runner.abandon();
  if (booted()) {
    try {
      z().pause(true);
    } catch {}
  }
  document.getElementById('menu')?.classList.remove('open'); // the pause menu
  closeDrawer();
  mode = 'menu';
  screens.onEmpty = null;
  showShell(true);
  if (history) screens.showWithHistory(history);
  else screens.show(name, params, { reset: true });
}

// a screen opened from the in-game pause menu: Back returns to that menu
function openFromGame(name, params = {}) {
  document.getElementById('menu')?.classList.remove('open');
  closeDrawer();
  if (booted()) {
    try {
      z().pause(true);
    } catch {}
  }
  mode = 'menu';
  showShell(true);
  screens.show(name, params, { reset: true });
  screens.onEmpty = () => {
    screens.hideAll();
    showShell(false);
    mode = 'game';
    document.getElementById('menu')?.classList.add('open'); // still paused there
  };
}

function closeDrawer() {
  const dr = document.getElementById('t-drawer');
  const mb = document.getElementById('t-menu');
  if (dr && dr.classList.contains('open')) {
    dr.classList.remove('open');
    dr.setAttribute('aria-hidden', 'true');
    mb?.classList.remove('open');
  }
}

// the licence rule in the world (licence.js canDrive): Free drive and the
// Missions / Testing Ground levels put you in your own car; Career (story)
// keeps the real rule, because the story itself teaches the licence
function setFreePass(on) {
  try {
    const lic = z().fares && z().fares.licence;
    if (lic) lic.freePass = !!on;
  } catch {}
}

// leave the menus for the world: it is already built, so just resume
// kind: 'free' | 'career' | 'level'
function enterGame(after, kind = 'free') {
  if (!booted()) return; // menus only show once the city is built
  screens.hideAll();
  showShell(false);
  mode = 'game';
  setFreePass(kind !== 'career');
  try {
    z().pause(false);
  } catch {}
  // a new game picks a house first, but never over a level
  let picking = false;
  if (kind !== 'level') {
    try {
      picking = !!(z().homePick && z().homePick());
    } catch {}
  }
  if (!picking && kind === 'free' && firstPlay) {
    const f = firstPlay;
    firstPlay = null;
    setTimeout(f, 1200);
  }
  if (after) setTimeout(after, 60);
}

export function onFirstPlay(fn) {
  firstPlay = fn;
}

function useSelectedCar() {
  try {
    const v = z().vehicle;
    // Free drive: behind the wheel of the car picked on the front page
    if (z().seatInCar) z().seatInCar();
    const st = z().state ? z().state() : { inVehicle: true };
    const want = state().car;
    if (st.inVehicle && !st.riding && want && v.typeId !== want) v.setType(want);
  } catch (err) {
    console.warn('[IZK] car', err);
  }
}

function playStory(sel) {
  closePopup();
  enterGame(() => {
    const s = z() && z().story;
    if (!s) return toast('Story mode is not available');
    try {
      if (!sel) return;
      s.goto(sel.id);
      if (sel.replay) setTimeout(() => s.start(sel.id, { replay: true }), 400);
      else setTimeout(() => z().fares?.hud?.toast('Story: drive into the marker to start the mission', 4), 2200);
    } catch (err) {
      console.warn('[IZK] story', err);
    }
  }, 'career');
}

function startLevel(missionId, n) {
  closePopup();
  enterGame(() => {
    runner.start(missionId, n).then((ok) => {
      if (!ok) toast('Could not start that level');
    });
  }, 'level');
}

// ---- once the world exists: tune on the physics, paint, owned cars ----
let hooked = false;
export function hookWorld() {
  if (hooked || !booted()) return;
  hooked = true;
  const v = z().vehicle;
  if (!v) return;
  for (const id of state().owned) {
    try {
      applyPaint(id);
    } catch {}
  }
  const setType = v.setType.bind(v);
  v.setType = (id) => {
    setType(id);
    try {
      applyTune(v);
    } catch (err) {
      console.warn('[IZK] tune', err);
    }
  };
  // the change-car button cycles through the cars you own (Dealer)
  const cycle = v.cycleType.bind(v);
  v.cycleType = () => {
    const own = state().owned;
    if (own.length < 2) {
      z().fares?.hud?.toast('Buy more cars at the Dealer (Main menu)', 2.5);
      return v.typeName;
    }
    const i = own.indexOf(v.typeId);
    const next = own[(i + 1) % own.length];
    try {
      v.setType(next);
    } catch {
      return cycle();
    }
    return v.typeName;
  };
  try {
    v.setType(v.typeId); // tune + paint on the car you are in now
  } catch {}
  if (mode === 'game') useSelectedCar();
}

// polish/index.js calls these from the game frame and its crash check
export function frame(dt) {
  if (runner && runner.active) runner.update(dt);
}
export function crash(impact) {
  if (runner) runner.crash(impact);
}
export function setTutorialHook(fn) {
  tutorialHook = fn;
}

export const front = { openMenu, openFromGame, enterGame, toast, get mode() { return mode; } };

function init() {
  shell = h('div', '');
  shell.id = 'izk-front';
  document.body.appendChild(shell);
  toastEl = h('div', 'fp-toast');
  document.body.appendChild(toastEl);
  screens = new Screens(shell);
  const go = (name, params) => screens.show(name, params);
  screens.add('home', homeScreen({
    go,
    hasSave,
    play: () => enterGame(useSelectedCar)
  }));
  screens.add('career', careerScreen({ playStory }));
  screens.add('missions', missionsScreen({ go }));
  screens.add('levels', levelsScreen({ startLevel, toast }));
  screens.add('dealer', dealerScreen({ toast }));
  screens.add('tune', tuneScreen({ toast }));
  const daily = screens.add('daily', dailyScreen());
  daily.toast = toast;
  screens.add('settings', settingsScreen({
    go,
    onTutorial: () => {
      if (booted()) enterGame(() => tutorialHook && tutorialHook());
      else toast('The tutorial shows when you start driving');
    }
  }));
  screens.add('layout', layoutScreen({ done: () => screens.back() }));
  // Testing Ground goes straight to its level grid
  const origShow = screens.show.bind(screens);
  screens.show = (name, params = {}, opts) => (name === 'testing' ? origShow('levels', { mission: 'testing' }, opts) : origShow(name, params, opts));
  screens.onShow = showCash;
  onChange(showCash);
  for (const b of [shell]) {
    b.addEventListener('click', (e) => {
      if (e.target.closest && e.target.closest('.fp-back')) screens.back();
    });
  }
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && shell.style.display !== 'none') screens.back();
  });
  runner = new Runner({
    onMenu: (mid) => openMenu('levels', { mission: mid }, mid === 'testing' ? [['home'], ['levels', { mission: mid }]] : [['home'], ['missions'], ['levels', { mission: mid }]]),
    onNext: (mid, n) => startLevel(mid, n)
  });
  // the shell and the popup count as game popups: input locks, touch
  // controls hide (dialogs.js) whenever either shows
  registerDialog(shell, { keepParent: true });
  registerDialog(popupRoot(), { keepParent: true });
  setControlMode(prefs().controls);
  applyLayout();
  window.__izkFront = front;
  // the plain loading screen (index.html #loading, main.js fills its bar)
  // stays up while the city builds; the front page shows once it is ready
  showShell(false);
  document.body.classList.add('front-on'); // 3D view, HUD and controls hidden
  const wait = () => {
    if (!booted()) return setTimeout(wait, 150);
    hookWorld();
    try {
      z().pause(true); // main.js already idles after its first frame
    } catch {}
    mode = 'menu';
    showShell(true);
    screens.show('home', {}, { reset: true });
    document.getElementById('loading')?.classList.add('done');
  };
  wait();
}

if (frontOn) {
  try {
    init();
  } catch (err) {
    console.warn('[IZK] front page failed, starting the game directly', err);
    window.__izkFrontHold = false;
    try {
      shell && shell.remove();
      document.body.classList.remove('front-on');
      document.getElementById('loading')?.classList.add('done');
      if (window.__izk && window.__izk.pause) window.__izk.pause(false);
    } catch {}
  }
}
