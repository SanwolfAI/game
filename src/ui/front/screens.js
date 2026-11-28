// One screen at a time (28 Nov 2026, Sandile: overlapping pages glitch the
// phone). A tiny state machine: Front -> Career / Missions / Levels / Testing
// / Dealer / Tune / Daily / Settings / Layout -> Back. Only the current
// screen's DOM is shown (the rest are display:none), and at most one popup
// shows at a time (opening one closes the other).
import { haptic } from '../polish/haptics.js';

export class Screens {
  constructor(shell) {
    this.shell = shell; // #izk-front, holds every screen
    this.map = new Map();
    this.stack = []; // [{ name, params }]
    this.cur = null;
    this.onEmpty = null; // Back on the first screen (e.g. back to the game)
    this.onShow = null;
  }

  add(name, screen) {
    screen.root.classList.add('fp-screen');
    screen.root.style.display = 'none';
    screen.screens = this;
    this.shell.appendChild(screen.root);
    this.map.set(name, screen);
    return screen;
  }

  get(name) {
    return this.map.get(name);
  }

  get current() {
    return this.cur ? this.cur.name : null;
  }

  // go to a screen; reset=true starts a new history (e.g. the front page)
  show(name, params = {}, { reset = false, replace = false } = {}) {
    const next = this.map.get(name);
    if (!next) return;
    closePopup();
    if (this.cur) {
      const prev = this.map.get(this.cur.name);
      try {
        prev.leave && prev.leave();
      } catch (err) {
        console.warn('[IZK] screen leave', err);
      }
      prev.root.style.display = 'none';
    }
    if (reset) this.stack = [];
    else if (replace) this.stack.pop();
    const entry = { name, params };
    this.stack.push(entry);
    this.cur = entry;
    next.root.style.display = '';
    try {
      next.enter && next.enter(params);
    } catch (err) {
      console.warn('[IZK] screen enter', err);
    }
    this.onShow && this.onShow(name);
  }

  // show the last entry, with the ones before it as Back history
  // (entries: [[name, params], ...]); the earlier screens are not entered
  showWithHistory(entries) {
    const last = entries[entries.length - 1];
    this.show(last[0], last[1] || {}, { reset: true });
    this.stack = entries.map(([name, params]) => ({ name, params: params || {} }));
    this.cur = this.stack[this.stack.length - 1];
  }

  back() {
    haptic.tap();
    if (popupOpen()) return closePopup();
    if (this.stack.length <= 1) {
      if (this.onEmpty) this.onEmpty();
      return;
    }
    this.stack.pop();
    const prev = this.stack.pop();
    this.show(prev.name, prev.params);
  }

  // hide whatever shows (going into the game); history is kept for Back
  hideAll() {
    closePopup();
    if (this.cur) {
      const s = this.map.get(this.cur.name);
      try {
        s.leave && s.leave();
      } catch {}
      s.root.style.display = 'none';
    }
    this.cur = null;
    this.stack = [];
  }
}

// ---- one popup at a time ----
let pop = null;
let popClose = null;
export function popupRoot() {
  if (!pop) {
    pop = document.createElement('div');
    pop.id = 'izk-popup';
    pop.style.display = 'none';
    pop.addEventListener('click', (e) => {
      if (e.target === pop && pop.dataset.dismiss === '1') closePopup();
    });
    document.body.appendChild(pop);
  }
  return pop;
}

// html: the card's inner HTML. Buttons with data-act call acts[act](); a
// handler returning false keeps the popup open.
export function popup(html, acts = {}, { dismiss = true, onClose = null, cls = '' } = {}) {
  closePopup();
  const root = popupRoot();
  root.dataset.dismiss = dismiss ? '1' : '0';
  root.innerHTML = `<div class="fp-pop ${cls}">${html}</div>`;
  root.style.display = '';
  popClose = onClose;
  for (const b of root.querySelectorAll('[data-act]')) {
    b.addEventListener('click', () => {
      haptic.tap();
      const fn = acts[b.dataset.act];
      const keep = fn ? fn() === false : false;
      if (!keep) closePopup();
    });
  }
  return root;
}

export function closePopup() {
  if (!pop || pop.style.display === 'none') return;
  pop.style.display = 'none';
  pop.innerHTML = '';
  const fn = popClose;
  popClose = null;
  fn && fn();
}

export function popupOpen() {
  return !!pop && pop.style.display !== 'none';
}

// shared bits
export function h(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

// a screen with the standard top bar: Back, title, cash
export function screenShell(title, { cash = true } = {}) {
  const root = h('div', 'fp-page');
  root.innerHTML = `<div class="fp-top"><button class="fp-back" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5 8 12l7 7"/></svg></button><h2>${esc(title)}</h2><span class="fp-sp"></span>${cash ? '<span class="fp-cash" data-cash></span>' : ''}</div><div class="fp-body"></div>`;
  return root;
}

export const ICONS = {
  back: '<path d="M15 5 8 12l7 7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  flag: '<path d="M4 22V4"/><path d="M4 4h13l-2 4 2 4H4"/>',
  cone: '<path d="M9 3h6l4 16H5z"/><path d="M7.5 9h9M6.3 14h11.4"/><path d="M3 21h18"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v9H5v-9"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
  play: '<path d="M7 4v16l13-8z"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
  id: '<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="12" r="2.5"/><path d="M14 10h5M14 14h4"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
  truck: '<path d="M1 4h13v12H1z"/><path d="M14 8h4l4 4v4h-8"/><circle cx="5.5" cy="18.5" r="2"/><circle cx="17.5" cy="18.5" r="2"/>',
  bus: '<path d="M4 17V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v11"/><path d="M4 11h16"/><path d="M4 17h16"/><circle cx="7.5" cy="19" r="1.5"/><circle cx="16.5" cy="19" r="1.5"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M9 9.5c0-1.2 1.3-2 3-2s3 .8 3 2-1.3 1.8-3 2.3-3 1.1-3 2.4 1.3 2.3 3 2.3 3-.9 3-2.1M12 5.5v2M12 16.5v2"/>',
  left: '<path d="M15 5 8 12l7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>'
};

export function ico(name, cls = 'fp-ico') {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}
