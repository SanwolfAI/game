// Touch control layout: size and position of each driving control, saved on
// the phone (izk.layout.v1). Applied with CSS variables (--lx, --ly, --ls)
// that front.css turns into a transform, so input.js (which measures the
// wheel and pedals with getBoundingClientRect) keeps working unchanged.
//
// Edit layout: the real controls show over a dark screen; drag one to move
// it, tap it to select it, and the slider sets its size.
import { h } from './screens.js';
import { haptic } from '../polish/haptics.js';
import { ensureSteerButtons } from '../polish/controls.js';
import { prefs } from '../polish/prefs.js';

const KEY = 'izk.layout.v1';
export const CONTROLS = [
  { id: 't-wheel', name: 'Steering wheel', steer: 'wheel' },
  { id: 'izk-steer-btns', name: 'Left / right buttons', steer: 'buttons' },
  { id: 't-gas', name: 'Accelerator' },
  { id: 't-brake', name: 'Brake' },
  { id: 't-gear', name: 'Gears R / N / D' },
  { id: 't-signals', name: 'Indicators' }
];
const MIN = 0.6;
const MAX = 1.8;

let saved = null;
function load() {
  if (saved) return saved;
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || 'null') || {};
  } catch {
    saved = {};
  }
  return saved;
}
function store() {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {}
}

export function applyLayout() {
  const L = load();
  for (const c of CONTROLS) {
    const el = document.getElementById(c.id);
    if (!el) continue;
    const v = L[c.id] || {};
    el.style.setProperty('--lx', (v.x || 0) + 'px');
    el.style.setProperty('--ly', (v.y || 0) + 'px');
    el.style.setProperty('--ls', String(v.s || 1));
    el.classList.add('izk-lay');
  }
}

export function resetLayout() {
  saved = {};
  store();
  applyLayout();
}

const hudZoom = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hud-z')) || 1;

export function layoutScreen({ done }) {
  const root = h('div', 'fp-layout');
  root.innerHTML = `<div class="fp-lbar"><b>Drag a control to move it. Tap one, then set its size.</b>
    <div class="fp-lsize"><span class="fp-lname">Steering wheel</span><input type="range" min="${MIN}" max="${MAX}" step="0.05" value="1" aria-label="Size"><em>100%</em></div>
    <button class="fp-btn ghost fp-lreset">Reset</button><button class="fp-btn fp-ldone">Done</button></div>
    <div class="fp-lhandles"></div>`;
  const handles = root.querySelector('.fp-lhandles');
  const slider = root.querySelector('input');
  let sel = 't-wheel';
  let saveClasses = null;
  let raf = 0;

  const visible = () => CONTROLS.filter((c) => !c.steer || c.steer === (prefs().controls === 'buttons' ? 'buttons' : 'wheel'));

  function place() {
    // one handle over each control, following its on-screen box
    for (const c of visible()) {
      const el = document.getElementById(c.id);
      const hd = handles.querySelector(`[data-id="${c.id}"]`);
      if (!el || !hd) continue;
      const r = el.getBoundingClientRect();
      hd.style.left = r.left + 'px';
      hd.style.top = r.top + 'px';
      hd.style.width = r.width + 'px';
      hd.style.height = r.height + 'px';
      hd.classList.toggle('on', c.id === sel);
    }
  }

  function select(id) {
    sel = id;
    const c = CONTROLS.find((x) => x.id === id);
    root.querySelector('.fp-lname').textContent = c ? c.name : id;
    const v = load()[id] || {};
    slider.value = String(v.s || 1);
    root.querySelector('.fp-lsize em').textContent = Math.round((v.s || 1) * 100) + '%';
    place();
  }

  function build() {
    handles.innerHTML = '';
    for (const c of visible()) {
      const hd = h('div', 'fp-lh');
      hd.dataset.id = c.id;
      hd.innerHTML = `<span>${c.name}</span>`;
      handles.appendChild(hd);
      let start = null;
      hd.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        haptic.tap();
        select(c.id);
        const v = load()[c.id] || {};
        start = { x: e.clientX, y: e.clientY, vx: v.x || 0, vy: v.y || 0, z: hudZoom() };
        try {
          hd.setPointerCapture(e.pointerId);
        } catch {}
      });
      hd.addEventListener('pointermove', (e) => {
        if (!start) return;
        const L = load();
        const v = (L[c.id] = L[c.id] || {});
        // #touch is zoomed by --hud-z: screen px / zoom = layout px
        v.x = Math.round(start.vx + (e.clientX - start.x) / start.z);
        v.y = Math.round(start.vy + (e.clientY - start.y) / start.z);
        applyLayout();
        place();
      });
      const up = () => {
        if (!start) return;
        start = null;
        keepOnScreen(c.id);
        store();
      };
      hd.addEventListener('pointerup', up);
      hd.addEventListener('pointercancel', up);
    }
  }

  // never lose a control off the edge of the screen
  function keepOnScreen(id) {
    const el = document.getElementById(id);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const z = hudZoom();
    const v = load()[id];
    if (!v) return;
    const W = innerWidth;
    const H = innerHeight;
    if (r.left < 0) v.x += Math.ceil(-r.left / z);
    if (r.top < 0) v.y += Math.ceil(-r.top / z);
    if (r.right > W) v.x -= Math.ceil((r.right - W) / z);
    if (r.bottom > H) v.y -= Math.ceil((r.bottom - H) / z);
    applyLayout();
    place();
  }

  slider.addEventListener('input', () => {
    const L = load();
    const v = (L[sel] = L[sel] || {});
    v.s = Math.round(Number(slider.value) * 100) / 100;
    root.querySelector('.fp-lsize em').textContent = Math.round(v.s * 100) + '%';
    applyLayout();
    place();
  });
  slider.addEventListener('change', () => {
    keepOnScreen(sel);
    store();
  });
  root.querySelector('.fp-lreset').addEventListener('click', () => {
    haptic.tap();
    resetLayout();
    select(sel);
  });
  root.querySelector('.fp-ldone').addEventListener('click', () => {
    haptic.tap();
    done();
  });

  return {
    root,
    enter() {
      ensureSteerButtons();
      applyLayout();
      // show the driving controls as they are in a car, whatever the player was doing
      const b = document.body.classList;
      saveClasses = ['on-foot', 'riding', 'dialog-open'].filter((k) => b.contains(k));
      for (const k of saveClasses) b.remove(k);
      b.add('izk-layout-edit');
      build();
      requestAnimationFrame(() => select(visible().some((c) => c.id === sel) ? sel : visible()[0].id));
      // place the handles again once the controls have settled (no per-frame loop)
      raf = setTimeout(place, 300);
      addEventListener('resize', place);
    },
    leave() {
      clearTimeout(raf);
      removeEventListener('resize', place);
      const b = document.body.classList;
      b.remove('izk-layout-edit');
      for (const k of saveClasses || []) b.add(k);
      store();
    }
  };
}
