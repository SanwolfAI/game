// The seat overlay (30 Nov 2026): a compact strip across the top of the
// screen, so the driver view stays visible while you move the seat. Three
// controls side by side (forward / back, up / down, view width), Reset and
// Done. Buttons repeat while held. 44 px+ targets for thumbs.
// It is a game popup (dialogs.js): one at a time, driving input is locked and
// the world holds still while it is open (main.js redraws only the view).
import { registerDialog } from './dialogs.js';
import { SEAT_FOV, SEAT_STEP, isDefault } from '../game/seat.js';

const CSS = `
#seat-pop { position: fixed; left: 50%; top: max(6px, env(safe-area-inset-top)); transform: translateX(-50%); 
  align-items: flex-end; gap: 10px; padding: 8px 10px 10px; border-radius: 14px; max-width: calc(100vw - 16px); box-sizing: border-box;
  background: rgba(10, 16, 24, 0.86); border: 1px solid rgba(255, 255, 255, 0.14); color: #fff;
  font: 600 12px "Trebuchet MS", system-ui, sans-serif; z-index: 1000; touch-action: none; user-select: none; -webkit-user-select: none; }
#seat-pop .sp-ctl { display: flex; flex-direction: column; align-items: center; gap: 4px; }
#seat-pop .sp-lab { color: #b9c4cf; font-size: 11px; letter-spacing: 0.3px; white-space: nowrap; }
#seat-pop .sp-row { display: flex; align-items: center; gap: 4px; }
#seat-pop .sp-val { min-width: 52px; text-align: center; font-size: 14px; font-weight: 800; color: #ffcf5c; }
#seat-pop button { min-width: 46px; min-height: 46px; padding: 0 8px; margin: 0; border: 0; border-radius: 10px; color: #fff;
  background: #2b3946; font: 800 18px system-ui, sans-serif; touch-action: none; }
#seat-pop button:active, #seat-pop button.held { background: #ffcf5c; color: #17202a; }
#seat-pop .sp-end { display: flex; gap: 6px; padding-left: 4px; border-left: 1px solid rgba(255, 255, 255, 0.14); }
#seat-pop .sp-end button { font-size: 14px; padding: 0 12px; }
#seat-pop .sp-done { background: #2e7d4f; }
#seat-pop .sp-reset[disabled] { opacity: 0.45; }
@media (max-width: 620px) { #seat-pop { gap: 6px; padding: 6px 6px 8px; } #seat-pop .sp-val { min-width: 44px; font-size: 13px; } }
`;

const cm = (m) => {
  const v = Math.round(m * 100);
  return (v > 0 ? '+' : '') + v + ' cm';
};

export class SeatPanel {
  // get(): the seat now; change(df, du, dfov): nudge it; reset(); onClose()
  constructor({ get, change, reset, onClose, lim }) {
    this.get = get;
    this.lim = lim || (() => null); // the cabin's seat limits (its own default FOV)
    this.change = change;
    this.doReset = reset;
    this.onClose = onClose;
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    const el = (this.el = document.createElement('div'));
    el.id = 'seat-pop';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Seat position');
    el.innerHTML = `
      <div class="sp-ctl"><span class="sp-lab">Seat forward / back</span><div class="sp-row">
        <button type="button" data-k="f" data-d="-1" aria-label="Seat back">&#9660;</button><b class="sp-val" data-v="f"></b>
        <button type="button" data-k="f" data-d="1" aria-label="Seat forward">&#9650;</button></div></div>
      <div class="sp-ctl"><span class="sp-lab">Seat height</span><div class="sp-row">
        <button type="button" data-k="u" data-d="-1" aria-label="Seat down">&#9660;</button><b class="sp-val" data-v="u"></b>
        <button type="button" data-k="u" data-d="1" aria-label="Seat up">&#9650;</button></div></div>
      <div class="sp-ctl"><span class="sp-lab">View width</span><div class="sp-row">
        <button type="button" data-k="fov" data-d="-1" aria-label="Narrower view">&minus;</button><b class="sp-val" data-v="fov"></b>
        <button type="button" data-k="fov" data-d="1" aria-label="Wider view">+</button></div></div>
      <div class="sp-end"><button type="button" class="sp-reset">Reset</button><button type="button" class="sp-done">Done</button></div>`;
    // dialogs.js tracks a popup through its inline display style
    el.style.display = 'none';
    registerDialog(el);
    this.vals = {};
    for (const b of el.querySelectorAll('[data-v]')) this.vals[b.dataset.v] = b;
    this.resetBtn = el.querySelector('.sp-reset');
    // press-and-hold repeats (first step at once, then every 90 ms)
    let timer = 0;
    let held = null;
    const stop = () => {
      clearTimeout(timer);
      clearInterval(timer);
      timer = 0;
      if (held) held.classList.remove('held');
      held = null;
    };
    const step = (b) => {
      const d = Number(b.dataset.d);
      const k = b.dataset.k;
      this.change(k === 'f' ? d * SEAT_STEP.move : 0, k === 'u' ? d * SEAT_STEP.move : 0, k === 'fov' ? d * SEAT_STEP.fov : 0);
      this.show();
    };
    for (const b of el.querySelectorAll('button[data-k]')) {
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        stop();
        held = b;
        b.classList.add('held');
        step(b);
        timer = setTimeout(() => (timer = setInterval(() => step(b), 90)), 380);
      });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, stop);
    }
    this.resetBtn.addEventListener('click', () => {
      this.doReset();
      this.show();
    });
    el.querySelector('.sp-done').addEventListener('click', () => this.close());
    addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      if (e.key === 'Escape' || e.key === 'Enter') this.close();
    });
    this.stop = stop;
  }

  get isOpen() {
    return this.el.style.display !== 'none';
  }

  show() {
    const s = this.get();
    this.vals.f.textContent = cm(s.f);
    this.vals.u.textContent = cm(s.u);
    this.vals.fov.textContent = s.fov + '\u00b0';
    this.resetBtn.disabled = isDefault(s, this.lim());
  }

  open() {
    this.show();
    this.el.style.display = 'flex';
  }

  close() {
    if (!this.isOpen) return;
    this.stop();
    this.el.style.display = 'none';
    if (this.onClose) this.onClose();
  }
}

export { SEAT_FOV };
