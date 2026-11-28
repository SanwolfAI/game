// Tune: upgrade engine, tyres and suspension, and pick the paint, per car
// (saved in izk.front.v1, the gusheshe's paint and rims in the garage save
// izk.garage.v1 so the old garage and Tune agree).
//
// Physics hook: vehicle.setType() builds vehicle.phys from the car's spec
// (carPhysics.js physicsFor). applyTune() scales that object right after:
//   engine  +6 % pull and +3 % top speed per level
//   tyres   +5 % grip per level
//   suspension +2 % grip per level (body roll is not changed yet)
import { screenShell, esc, ico, popup } from './screens.js';
import { haptic } from '../polish/haptics.js';
import { Garage3D } from './garage3d.js';
import { playableCars } from './data.js';
import { state, save, tune, setTune, spend, cash, rand, TUNE_MAX } from './store.js';
import { PAINTS, RIMS, garageState, ownsLook, setLook, applyLook } from '../polish/garage.js';
import { setPlayerPaint } from '../../game/carModels.js';

const PARTS = [
  { k: 'engine', name: 'Engine', what: 'More pull and a higher top speed' },
  { k: 'tyres', name: 'Tyres', what: 'More grip in corners' },
  { k: 'susp', name: 'Suspension', what: 'A little more grip' }
];
export const partCost = (lvl) => 150 * (lvl + 1);

export function applyTune(vehicle) {
  if (!vehicle || !vehicle.phys) return;
  const t = tune(vehicle.typeId);
  const p = vehicle.phys;
  if (p._izkTuned) return;
  const e = t.engine;
  p.a0 *= 1 + 0.06 * e;
  p.vk *= 1 + 0.04 * e;
  p.vmax *= 1 + 0.03 * e;
  p.vmaxBoost = p.vmax * 1.25;
  // keep full power balanced against drag at the new top speed (physicsFor)
  p.drag = Math.max(0.00005, (p.a0 * (p.vk / p.vmax) - p.roll) / (p.vmax * p.vmax));
  p.grip *= (1 + 0.05 * t.tyres) * (1 + 0.02 * t.susp);
  p._izkTuned = true;
}

// paint for one car type; returns true when the HD model had to be rebuilt
export function applyPaint(id) {
  if (id === 'gusheshe') {
    try {
      applyLook();
    } catch {}
    return false;
  }
  const pid = tune(id).paint;
  const it = PAINTS.find((x) => x.id === pid);
  return setPlayerPaint(id, it && it.id !== 'red' ? it.hex : null);
}

// put tune + paint on the car you are driving now (world booted)
export function refreshGameCar(id) {
  const v = window.__izk && window.__izk.vehicle;
  if (!v || (id && v.typeId !== id)) return;
  try {
    v.setType(v.typeId); // rebuilds phys (tune) and the mesh (HD paint)
  } catch {}
}

export function tuneScreen({ toast }) {
  const root = screenShell('Tune');
  root.classList.add('fp-tunepage');
  const body = root.querySelector('.fp-body');
  body.innerHTML = '<div class="fp-tstage"><div class="fp-garage-bg small"><i class="fp-l1"></i><i class="fp-l2"></i><div class="fp-floor"></div></div><div class="fp-stage"></div><div class="fp-carbar small"><button class="fp-arrow" data-car="-1" aria-label="Previous car">' + ico('left') + '</button><div class="fp-carname"><b></b></div><button class="fp-arrow" data-car="1" aria-label="Next car">' + ico('right') + '</button></div></div><div class="fp-tpanel"></div>';
  const panel = body.querySelector('.fp-tpanel');
  const stage = body.querySelector('.fp-stage');
  let g3d = null;
  let cars = [];
  let id = 'gusheshe';
  let tab = 'perf';
  let pick = null; // paint / rim being previewed

  for (const b of body.querySelectorAll('[data-car]')) {
    b.addEventListener('click', () => {
      haptic.tap();
      const own = owned();
      const i = own.indexOf(id);
      id = own[(i + Number(b.dataset.car) + own.length) % own.length];
      pick = null;
      showCar();
      render();
    });
  }
  const owned = () => state().owned.filter((x) => cars.some((c) => c.id === x));

  function showCar() {
    const c = cars.find((x) => x.id === id);
    body.querySelector('.fp-carname b').textContent = c ? c.name : id;
    for (const a of body.querySelectorAll('.fp-arrow')) a.style.visibility = owned().length > 1 ? '' : 'hidden';
    if (g3d) g3d.show(id);
  }

  const paintList = () => PAINTS.map((p) => (id !== 'gusheshe' && p.id === 'red' ? { ...p, name: 'Factory colour', hex: null } : p));
  const ownsPaint = (p) => (id === 'gusheshe' ? ownsLook('paint', p) : p.price === 0 || (state().paints[id] || []).includes(p.id));
  const curPaint = () => (id === 'gusheshe' ? garageState().paint : tune(id).paint || 'red');

  function preview(kind, itemId) {
    if (id === 'gusheshe') {
      const gs = garageState();
      applyLook(kind === 'paint' ? itemId : gs.paint, kind === 'rims' ? itemId : gs.rims);
    } else if (kind === 'paint') {
      const it = paintList().find((x) => x.id === itemId);
      if (setPlayerPaint(id, it ? it.hex : null) && g3d) g3d.show(id);
    }
  }
  function dropPreview() {
    pick = null;
    if (applyPaint(id) && g3d) g3d.show(id);
  }

  function render() {
    const t = tune(id);
    let html = `<div class="fp-tabs"><button data-tab="perf" class="${tab === 'perf' ? 'on' : ''}">Performance</button><button data-tab="paint" class="${tab === 'paint' ? 'on' : ''}">Paint</button>${id === 'gusheshe' ? `<button data-tab="rims" class="${tab === 'rims' ? 'on' : ''}">Rims</button>` : ''}</div>`;
    if (tab === 'perf') {
      for (const p of PARTS) {
        const lvl = t[p.k];
        const max = lvl >= TUNE_MAX;
        const cost = partCost(lvl);
        html += `<div class="fp-part"><div><b>${p.name}</b><small>${p.what}</small><span class="fp-pips">${Array.from({ length: TUNE_MAX }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span></div>
          <button class="fp-btn ${max ? 'ghost' : ''}" data-up="${p.k}" ${max ? 'disabled' : ''}>${max ? 'Max' : ico('coin') + rand(cost)}</button></div>`;
      }
      html += '<p class="fp-note">Upgrades change how the car drives (speed and grip). Saved for this car.</p>';
    } else {
      const list = tab === 'paint' ? paintList() : RIMS;
      const cur = tab === 'paint' ? curPaint() : garageState().rims;
      const sel = pick || cur;
      html += '<div class="fp-sw">';
      for (const it of list) {
        const have = tab === 'paint' ? ownsPaint(it) : ownsLook('rims', it);
        const col = it.hex || (tab === 'paint' ? (id === 'gusheshe' ? '#8f1418' : '#7d8794') : '#c7c9cc');
        html += `<button class="fp-swb${it.id === sel ? ' on' : ''}${tab === 'rims' ? ' rim' : ''}${it.finish === 'metal' ? ' metal' : ''}" data-it="${it.id}" style="--c:${col}" aria-label="${esc(it.name)}"><i></i><small>${it.id === cur ? 'ON CAR' : have ? (it.price ? 'OWNED' : 'FREE') : rand(it.price)}</small></button>`;
      }
      html += '</div>';
      const it = list.find((x) => x.id === sel) || list[0];
      const have = tab === 'paint' ? ownsPaint(it) : ownsLook('rims', it);
      const using = it.id === cur;
      html += `<div class="fp-swfoot"><span><b>${esc(it.name)}</b>${id !== 'gusheshe' && it.finish !== 'gloss' && tab === 'paint' ? '<small> (colour only on this car)</small>' : ''}</span><button class="fp-btn" data-use="1" ${using ? 'disabled' : ''}>${using ? 'On your car' : have ? 'Use this' : ico('coin') + 'Buy ' + rand(it.price)}</button></div>`;
    }
    panel.innerHTML = html;
    for (const b of panel.querySelectorAll('[data-tab]')) {
      b.addEventListener('click', () => {
        haptic.tap();
        if (pick) dropPreview();
        tab = b.dataset.tab;
        render();
      });
    }
    for (const b of panel.querySelectorAll('[data-up]')) {
      b.addEventListener('click', () => {
        haptic.tap();
        const k = b.dataset.up;
        const lvl = tune(id)[k];
        const cost = partCost(lvl);
        if (!spend(cost)) {
          popup(`<h3>Not enough cash</h3><p>This upgrade costs ${rand(cost)}. You have ${rand(cash())}.</p><div class="fp-prow"><button class="fp-btn" data-act="ok">OK</button></div>`);
          return;
        }
        setTune(id, { [k]: lvl + 1 });
        haptic.reward();
        toast(`${PARTS.find((p) => p.k === k).name} level ${lvl + 1}`);
        refreshGameCar(id);
        render();
      });
    }
    for (const b of panel.querySelectorAll('[data-it]')) {
      b.addEventListener('click', () => {
        haptic.tap();
        pick = b.dataset.it;
        preview(tab, pick);
        render();
      });
    }
    panel.querySelector('[data-use]')?.addEventListener('click', () => {
      haptic.tap();
      const list = tab === 'paint' ? paintList() : RIMS;
      const it = list.find((x) => x.id === (pick || '')) || list.find((x) => x.id === (tab === 'paint' ? curPaint() : garageState().rims));
      if (!it) return;
      const have = tab === 'paint' ? ownsPaint(it) : ownsLook('rims', it);
      if (!have && !spend(it.price)) {
        popup(`<h3>Not enough cash</h3><p>${esc(it.name)} costs ${rand(it.price)}. You have ${rand(cash())}.</p><div class="fp-prow"><button class="fp-btn" data-act="ok">OK</button></div>`);
        return;
      }
      if (id === 'gusheshe') {
        setLook({ [tab]: it.id, own: have ? null : tab + ':' + it.id });
        try {
          if (!have) window.__izk?.polish?.rewards?.unlock('look');
        } catch {}
      } else {
        const st = state();
        if (!have) {
          st.paints[id] = st.paints[id] || [];
          st.paints[id].push(it.id);
          save();
        }
        setTune(id, { paint: it.id });
        applyPaint(id);
        refreshGameCar(id);
      }
      pick = null;
      haptic.reward();
      render();
    });
  }

  return {
    root,
    async enter(params = {}) {
      tab = 'perf';
      pick = null;
      try {
        cars = await playableCars();
      } catch {
        cars = [];
      }
      id = params.car || state().car;
      if (!owned().includes(id)) id = owned()[0] || 'gusheshe';
      if (!g3d) g3d = new Garage3D(stage);
      g3d.start();
      showCar();
      render();
    },
    leave() {
      if (pick) dropPreview();
      if (g3d) g3d.dispose();
    }
  };
}
