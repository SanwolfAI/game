// Frame-rate cap and Safe mode settings (Freeze fix 2, 11 Dec 2026).
//
// Owner's Hisense E32 Pro (PowerVR GE8322) froze the WHOLE phone: the GPU was
// asked for a full frame every screen refresh and never got a break. Now the
// game draws at most 40 frames a second by default (Settings > Frame rate:
// 30 / 40 / 60, saved under its own key izk.fps.v1) and the GPU idles in the
// gaps: main.js still wakes on every requestAnimationFrame but skips the whole
// frame (no simulation, no drawing) until the next 1/fps slot is due.
//
// Safe mode (Settings > Safe mode: Auto / On / Off, key izk.safemode.v1):
// Auto = a GPU watchdog in main.js steps the picture down when frames get very
// slow; On = start one step down and keep the watchdog; Off = no watchdog
// (the normal quiet quality trimming in main.js gfxAdapt still runs).
//
// No THREE / DOM needed: scripts/check-fps.mjs runs the pacer in Node.

export const FPS_KEY = 'izk.fps.v1';
export const FPS_CHOICES = [30, 40, 60];
export const FPS_DEFAULT = 40;
export const SAFE_KEY = 'izk.safemode.v1';
export const SAFE_CHOICES = ['auto', 'on', 'off'];

const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);

let fps = FPS_DEFAULT;
try {
  const v = Number(store()?.getItem(FPS_KEY));
  if (FPS_CHOICES.includes(v)) fps = v;
} catch {}
let safe = 'auto';
try {
  const v = store()?.getItem(SAFE_KEY);
  if (SAFE_CHOICES.includes(v)) safe = v;
} catch {}

export function getFps() {
  return fps;
}
export function setFps(v) {
  v = Number(v);
  if (!FPS_CHOICES.includes(v)) return;
  fps = v;
  try {
    store()?.setItem(FPS_KEY, String(v));
  } catch {}
}
export function getSafeMode() {
  return safe;
}
export function setSafeMode(v) {
  if (!SAFE_CHOICES.includes(v)) return;
  safe = v;
  try {
    store()?.setItem(SAFE_KEY, v);
  } catch {}
  if (typeof window !== 'undefined' && window.__izkSafeMode) {
    try {
      window.__izkSafeMode(v); // main.js applies it to the running game
    } catch {}
  }
}

/**
 * Decides, on each requestAnimationFrame tick, whether this tick draws.
 * Keeps an even pace (40 fps on a 60 Hz screen = draw 2 ticks of every 3)
 * and never bursts to catch up after a slow frame.
 */
export class FramePacer {
  constructor(getRate = getFps) {
    this.getRate = getRate;
    this.next = -1;
  }
  reset() {
    this.next = -1;
  }
  /** t: the rAF timestamp in ms. */
  shouldDraw(t) {
    const iv = 1000 / this.getRate();
    if (this.next < 0) {
      this.next = t + iv;
      return true;
    }
    if (t < this.next - 2) return false; // 2 ms slack for rAF jitter
    // behind by more than a whole frame (a slow frame, a stall): start again
    // from now instead of drawing extra frames to catch up
    if (t - this.next > iv) this.next = t;
    this.next += iv;
    return true;
  }
}
