// Settings. The in-game pause menu opens a SMALL version (29 Nov 2026, owner):
// sound on/off, sound volume, engine volume, vibration, Picture, Frame rate, Safe mode, steering type, sensitivity and control size /
// place only. The front page shows the full screen below:
// General - sound, volumes, vibration, Picture (Sharp / Balanced / Fast), mirrors, FPS counter, sensitivity,
// tutorial, safe mode; Controls - steering type (wheel / buttons / tilt),
// tilt centre and amount, and Edit layout (size + position of each control).
import { screenShell, esc } from './screens.js';
import { haptic, buzz } from '../polish/haptics.js';
import { prefs, setPref } from '../polish/prefs.js';
import { setControlMode, askTiltPermission, centreTilt, tiltWorking } from '../polish/controls.js';
import { toggleMute, isMuted, getVolume, setVolume } from '../../game/audio.js';
import { setPerfPref } from '../polish/perfPrefs.js';
import { resetLayout } from './layout.js';
import { getPicture, setPicture } from '../../core/gfx.js';
import { getFps, setFps, getSafeMode, setSafeMode } from '../../core/frameCap.js';

// Picture: drawing resolution (src/core/gfx.js, own key izk.picture.v1)
const PIC_NOTE = 'how crisp the 3D view is';
// Frame rate cap and Safe mode (src/core/frameCap.js, keys izk.fps.v1 / izk.safemode.v1)
const FPS_NOTE = 'lower = cooler phone, longer battery';
const SAFE_NOTE = 'Auto steps the picture down if the phone struggles';
const fpsRow = (seg, row) => row('Frame rate', seg('fpscap', [['30', '30'], ['40', '40', 'default'], ['60', '60']], String(getFps())), FPS_NOTE);
const safeRow = (seg, row) => row('Safe mode', seg('safemode', [['auto', 'Auto'], ['on', 'On', 'lighter'], ['off', 'Off']], getSafeMode()), SAFE_NOTE);
const SENS_KEY = 'izk-steer-sens'; // same key main.js and the pause menu use

function sens() {
  try {
    return Number(localStorage.getItem(SENS_KEY)) || 1;
  } catch {
    return 1;
  }
}
function setSens(v) {
  v = Math.round(Math.max(0.5, Math.min(2.5, v)) * 10) / 10;
  try {
    localStorage.setItem(SENS_KEY, String(v));
  } catch {}
  const input = window.__izk && window.__izk.vehicle && window.__izk.vehicle.input;
  if (input) input.steerSens = v;
  const pm = document.getElementById('m-sval');
  if (pm) pm.textContent = v.toFixed(1) + '×';
}

export function settingsScreen({ go, onTutorial }) {
  const root = screenShell('Settings', { cash: false });
  const body = root.querySelector('.fp-body');
  let tab = 'general';
  let lite = false; // the small in-game version

  const seg = (name, opts, cur) =>
    `<div class="fp-seg" data-name="${name}">${opts.map(([v, label, sub]) => `<button data-v="${v}" class="${v === cur ? 'on' : ''}">${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</button>`).join('')}</div>`;
  const row = (label, ctl, note = '') => `<div class="fp-set"><span>${label}${note ? `<small>${note}</small>` : ''}</span>${ctl}</div>`;
  const range = (name, v) => `<div class="fp-range"><input type="range" min="0" max="100" step="5" value="${Math.round(v * 100)}" data-vol="${name}"><em>${Math.round(v * 100)}%</em></div>`;

  function render() {
    const p = prefs();
    let html = '';
    if (lite) {
      html += '<div class="fp-setlist">';
      html += row('Sound', seg('sound', [['on', 'On'], ['off', 'Off']], isMuted() ? 'off' : 'on'));
      html += row('Sound volume', range('all', getVolume('all')));
      html += row('Engine volume', range('engine', getVolume('engine')), 'engines and road noise');
      html += row('Vibration', seg('haptics', [['on', 'On'], ['off', 'Off']], p.haptics ? 'on' : 'off'));
      html += row('Picture', seg('picture', [['sharp', 'Sharp', 'full detail'], ['balanced', 'Balanced', 'auto'], ['fast', 'Fast', 'smoother']], getPicture()), PIC_NOTE);
      html += fpsRow(seg, row);
      html += safeRow(seg, row);
      html += row('Steering', seg('controls', [['wheel', 'Wheel'], ['buttons', 'Buttons'], ['tilt', 'Tilt']], p.controls));
      if (p.controls === 'tilt') html += row('Tilt', '<button class="fp-btn small" data-x="centre">Centre</button>');
      html += row('Steering sensitivity', `<div class="fp-step" data-step="sens"><button data-d="-0.1">−</button><b>${sens().toFixed(1)}×</b><button data-d="0.1">+</button></div>`);
      html += row('Control size', '<div class="fp-inline"><button class="fp-btn small" data-x="layout">Edit layout</button><button class="fp-btn small ghost" data-x="reset">Reset</button></div>');
      html += '</div>';
    }
    if (!lite) html += `<div class="fp-tabs"><button data-tab="general" class="${tab === 'general' ? 'on' : ''}">General</button><button data-tab="controls" class="${tab === 'controls' ? 'on' : ''}">Controls</button></div><div class="fp-setlist">`;
    if (lite) {
      // (built above)
    } else if (tab === 'general') {
      html += row('Sound', seg('sound', [['on', 'On'], ['off', 'Off']], isMuted() ? 'off' : 'on'));
      html += row('Sound volume', range('all', getVolume('all')));
      html += row('Engine volume', range('engine', getVolume('engine')), 'engines and road noise');
      html += row('Vibration', seg('haptics', [['on', 'On'], ['off', 'Off']], p.haptics ? 'on' : 'off'));
      html += row('Picture', seg('picture', [['sharp', 'Sharp', 'full detail'], ['balanced', 'Balanced', 'auto'], ['fast', 'Fast', 'smoother']], getPicture()), PIC_NOTE);
      html += fpsRow(seg, row);
      html += safeRow(seg, row);
      html += row('Mirrors', seg('mirrors', [['on', 'On'], ['off', 'Off', 'faster']], p.mirrors === false ? 'off' : 'on'));
      html += row('FPS counter', seg('fps', [['on', 'On'], ['off', 'Off']], p.fps ? 'on' : 'off'));
      html += row('Learn to drive', '<button class="fp-btn small ghost" data-x="tut">Show the tutorial again</button>');
      html += row('Phone struggling?', '<button class="fp-btn small ghost" data-x="safe">Restart in safe mode</button>', 'lighter graphics, keeps your save');
    } else {
      const tiltNote = tiltWorking() ? 'Hold the phone the way you like, then tap Centre.' : 'Turn the phone a little. If nothing moves, this phone has no tilt sensor.';
      html += row('Steering', seg('controls', [['wheel', 'Wheel', 'turn it'], ['buttons', 'Buttons', '◀ ▶'], ['tilt', 'Tilt', 'turn the phone']], p.controls));
      if (p.controls === 'tilt') {
        html += row('Tilt', `<div class="fp-inline"><button class="fp-btn small" data-x="centre">Centre</button><small>${tiltNote}</small></div>`);
        html += row('Tilt amount', `<div class="fp-step" data-step="tilt"><button data-d="4">−</button><b>${p.tiltRange <= 20 ? 'Quick' : p.tiltRange >= 36 ? 'Gentle' : 'Normal'}</b><button data-d="-4">+</button></div>`);
      }
      html += row('Steering sensitivity', `<div class="fp-step" data-step="sens"><button data-d="-0.1">−</button><b>${sens().toFixed(1)}×</b><button data-d="0.1">+</button></div>`);
      html += row('Control layout', '<div class="fp-inline"><button class="fp-btn small" data-x="layout">Edit layout</button><button class="fp-btn small ghost" data-x="reset">Reset</button></div>', 'size and place of the wheel, pedals, gears');
    }
    if (!lite) html += '</div>';
    body.innerHTML = html;

    for (const b of body.querySelectorAll('[data-tab]')) {
      b.addEventListener('click', () => {
        haptic.tap();
        tab = b.dataset.tab;
        render();
      });
    }
    for (const s of body.querySelectorAll('.fp-seg')) {
      for (const b of s.querySelectorAll('button')) {
        b.addEventListener('click', async () => {
          haptic.tap();
          const v = b.dataset.v;
          const name = s.dataset.name;
          if (name === 'controls') {
            if (v === 'tilt') await askTiltPermission();
            setControlMode(v);
            if (v === 'tilt') setTimeout(() => (centreTilt(), render()), 400);
          } else if (name === 'haptics') {
            setPref('haptics', v === 'on');
            if (v === 'on') buzz(30, 0);
          } else if (name === 'picture') {
            setPicture(v);
          } else if (name === 'fpscap') {
            setFps(Number(v));
          } else if (name === 'safemode') {
            setSafeMode(v);
          } else if (name === 'mirrors' || name === 'fps') {
            setPerfPref(name, v === 'on');
          } else if (name === 'sound') {
            if ((v === 'off') !== isMuted()) {
              const m = toggleMute();
              document.getElementById('t-mute')?.classList.toggle('muted', m);
            }
          }
          render();
        });
      }
    }
    for (const r of body.querySelectorAll('[data-vol]')) {
      r.addEventListener('input', () => {
        setVolume(r.dataset.vol, Number(r.value) / 100);
        r.nextElementSibling.textContent = r.value + '%';
      });
    }
    for (const st of body.querySelectorAll('.fp-step')) {
      for (const b of st.querySelectorAll('button')) {
        b.addEventListener('click', () => {
          haptic.tap();
          const d = Number(b.dataset.d);
          if (st.dataset.step === 'sens') setSens(sens() + d);
          else setPref('tiltRange', Math.max(16, Math.min(40, prefs().tiltRange + d)));
          render();
        });
      }
    }
    const x = (k, fn) => body.querySelector(`[data-x="${k}"]`)?.addEventListener('click', () => (haptic.tap(), fn()));
    x('tut', () => {
      setPref('tutorialDone', false);
      onTutorial && onTutorial();
    });
    x('safe', () => (location.href = location.pathname + '?safe=1'));
    x('centre', () => {
      centreTilt();
      render();
    });
    x('layout', () => go('layout'));
    x('reset', () => resetLayout());
  }

  return {
    root,
    enter(params = {}) {
      if (params.tab) tab = params.tab;
      // the pause menu asks for the small version; Back from Edit layout
      // comes back here without params and keeps it
      if (params.lite !== undefined) lite = !!params.lite;
      else if (!params.keep) lite = false;
      render();
    }
  };
}
