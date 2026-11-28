// Front page and menus (28 Nov 2026). Loaded from src/ui/polish/index.js,
// before src/main.js.
//
// - The game starts on the front page; the city is NOT built until you pick
//   Free drive, Career or a level (window.__izkDeferWorld, main.js).
// - Going back to a menu from the game pauses the whole frame loop
//   (window.__izk.pause) and hides the 3D view, HUD and touch controls.
// - One screen at a time (screens.js); one popup at a time.
import { Screens, popupRoot, closePopup, h } from './screens.js';
import { registerDialog } from '../dialogs.js';
import { prefs } from '../polish/prefs.js';
import { setControlMode } from '../polish/controls.js';
import { TitleScreen } from '../polish/title.js';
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
if (frontOn) window.__izkDeferWorld = true;

let hasSave = false;
try {
  hasSave = !!localStorage.getItem('izk-save-v1');
} catch {}

let screens = null;
let shell = null;
let runner = null;
let loader = null; // the loading screen while the city builds
let mode = 'menu'; // 'menu' | 'loading' | 'game'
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

// leave the menus for the world; build it first if needed
function enterGame(after) {
  screens.hideAll();
  showShell(false);
  if (booted()) {
    mode = 'game';
    try {
      z().pause(false);
    } catch {}
    if (after) setTimeout(after, 60);
    return;
  }
  mode = 'loading';
  if (!loader) loader = new TitleScreen({ hasSave });
  loader.show();
  const start = window.__izkStartWorld;
  if (!start) {
    // main.js has not run yet (still downloading): it starts the world itself
    window.__izkDeferWorld = false;
  } else start().catch(() => {});
  const wait = () => {
    if (!booted()) return setTimeout(wait, 150);
    hookWorld();
    mode = 'game';
    loader.hide();
    if (after) setTimeout(after, 300);
  };
  wait();
}

function useSelectedCar() {
  try {
    const v = z().vehicle;
    const st = z().state ? z().state() : { inVehicle: true };
    const want = state().car;
    if (st.inVehicle && !st.riding && want && v.typeId !== want) v.setType(want);
  } catch (err) {
    console.warn('[IZK] car', err);
  }
}

function playStory(sel) {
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
  });
}

function startLevel(missionId, n) {
  closePopup();
  enterGame(() => {
    runner.start(missionId, n).then((ok) => {
      if (!ok) toast('Could not start that level');
    });
  });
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
  screens.add('levels', levelsScreen({ startLevel }));
  screens.add('dealer', dealerScreen({ toast }));
  screens.add('tune', tuneScreen({ toast }));
  const daily = screens.add('daily', dailyScreen());
  daily.toast = toast;
  screens.add('settings', settingsScreen({
    go,
    onTutorial: () => {
      if (booted()) {
        enterGame(() => tutorialHook && tutorialHook());
      } else {
        toast('The tutorial shows when you start driving');
      }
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
  showShell(true);
  screens.show('home', {}, { reset: true });
  // the boot loading screen (index.html) is not needed under the menus
  document.getElementById('loading')?.classList.add('done');
}

if (frontOn) {
  try {
    init();
  } catch (err) {
    console.warn('[IZK] front page failed, starting the game directly', err);
    window.__izkDeferWorld = false;
    try {
      shell && shell.remove();
      document.body.classList.remove('front-on');
    } catch {}
    if (window.__izkStartWorld) window.__izkStartWorld().catch(() => {});
  }
}
