// Graphics: ONE look, "HD", on every phone. The only graphics choice is
// Settings > Picture (Sharp / Balanced / Fast, 2 Dec 2026): drawing resolution.
//
// BUDGET PHONES (owner-approved change, 28 Nov 2026, replaces the PR #8
// "never lower pixels" rule for budget phones ONLY): the game was a slideshow
// on the Hisense E32 Pro / Samsung A04. On a budget phone (safety level >= 2,
// or ?budget=1 to simulate one) the pixel ratio is capped at 1.5x, with the
// sharpen/FXAA pass kept on so edges stay clean. Strong and mid phones keep
// the native ratio (cap 3) exactly as before. ?budget=0 forces it off.
//
// FULL SHARPNESS, always (never given up, never lowered automatically):
//  - the screen's own native pixel ratio (devicePixelRatio, capped at 3),
//    on phones too: one drawing-buffer pixel per screen pixel
//  - HD 1K CC0 diffuse textures with mipmaps + the GPU's max anisotropy
//  - the sharpen/FXAA edge pass
//
// What changes between phones is invisible performance SAFETY, not the look:
// a budget phone (Hisense E32 Pro / Samsung A04 class: 2-3 GB RAM, weak GPU)
// starts with a shorter draw range, fewer people and cars, thinner grass
// tufts and trees, slower mirror refresh and no normal maps. When frames are
// slow, main.js trims, in order: draw distance, shadows, people/traffic
// density, grass tufts + tree density, mirror update rate. Resolution,
// sharpen and texture size are never touched.
//
// Freeze rescue: if the last launch froze (crash-guard flag still set, or
// ?safe=1 from the Android "Restart (safe)" button) the game quietly starts
// one safety step lighter: it cuts those same things harder and keeps full
// native resolution, HD textures and sharpen. No message.
//
// The old per-phone choice (localStorage izk.gfx.v1: auto/low/medium/high/hd)
// is ignored and removed on start.
const OLD_KEY = 'izk.gfx.v1';
try {
  localStorage.removeItem(OLD_KEY);
} catch {}

let maxAniso = 1;
function gpuName() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return '';
    const af = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
    if (af) maxAniso = Math.max(1, gl.getParameter(af.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1);
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const s = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return s;
  } catch {
    return '';
  }
}

// Known GPU families. Weak = budget phones (A04 / Hisense class).
const WEAK = /PowerVR|Mali-(4\d\d|T[678]\d\d|G31|G51|G52|G57)|Adreno \(TM\) (3\d\d|4\d\d|50\d|51\d|60\d|61\d)|Adreno.*\b(3\d\d|4\d\d|50\d|51\d|60\d|61\d)\b|SwiftShader|llvmpipe|Software/i;
const STRONG = /Adreno.*\b(6[4-9]\d|7\d\d|8\d\d)\b|Mali-G(7[1-9]|610|615|710|715|720|925)|Immortalis|Xclipse|Apple|NVIDIA|GeForce|Radeon|Intel.*(Iris|Arc)/i;

// Internal safety level from device signals: 0 = strong, 1 = mid,
// 2 = budget. Never shown to the player.
export function detectSafety(mobile) {
  // (guarded: node test scripts import this file without a window)
  const dpr = (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1;
  const nav = typeof navigator === 'object' && navigator ? navigator : {};
  const scr = typeof screen === 'object' && screen ? screen : {};
  const mem = nav.deviceMemory || 0; // GB, Chrome/WebView only
  const cores = nav.hardwareConcurrency || 0;
  const px = (scr.width || (typeof innerWidth === 'number' ? innerWidth : 0)) * (scr.height || (typeof innerHeight === 'number' ? innerHeight : 0)) * dpr * dpr;
  const gpu = gpuName();
  const signals = { dpr, mem, cores, px: Math.round(px), gpu };
  let level;
  if (!mobile) level = WEAK.test(gpu) ? 1 : 0;
  else if (WEAK.test(gpu) || (mem && mem <= 3) || (cores && cores <= 4)) level = 2;
  else if (STRONG.test(gpu) && (!mem || mem >= 6) && cores >= 8) level = 0;
  else level = 1;
  return { level, signals };
}

// Native pixel ratio of this screen (capped at 3). Read live: it changes
// when a window moves between screens or the page is zoomed.
export const PX_CAP = 3;
export const BUDGET_PX_CAP = 1.5;
// 2 Dec 2026 (owner on the Hisense E32 Pro: "the whole game is too
// fuzzy/blurry"). The perf fix drew budget / PowerVR phones at 1 drawing
// pixel per CSS pixel: on a 2x screen (1600x720) that is an 800x360 picture
// stretched to the screen. Budget phones now draw up to 2 pixels per CSS
// pixel (native on a 720p phone) and the PICTURE setting below scales that,
// with dynamic resolution in main.js (gfxAdapt) instead of a fixed low scale.
export const MOBILE_BUDGET_PX = 2;
export const MIN_PX = 0.5; // absolute floor of the drawing pixel ratio
// Picture setting (Settings > Picture), saved under its own key. Scales are
// a share of the native ratio above: max = highest it climbs to, start =
// first frame, soft = how low dynamic resolution goes on its own when frames
// fall under ~28 fps, floor = lowest, only after every cheaper saving
// (draw distance, people, traffic, grass, trees, mirrors) is used up.
export const PICTURE_KEY = 'izk.picture.v1';
export const PICTURES = {
  sharp: { max: 1, start: 1, soft: 1, floor: 1 }, // always native, never lowered
  balanced: { max: 1, start: 1, soft: 0.8, floor: 0.67 }, // sharp + dynamic
  fast: { max: 0.75, start: 0.75, soft: 0.6, floor: 0.5 } // old budget look at worst
};
let picture = 'balanced';
try {
  const v = localStorage.getItem(PICTURE_KEY);
  if (v && PICTURES[v]) picture = v;
} catch {}
let pxCap = PX_CAP; // lowered below on budget phones
let pxFixed = 0; // ?px= test override: one fixed ratio, no dynamic resolution
let scaleLive = null; // dynamic resolution's current scale (null = the start)
let startScale = null; // per-phone start (PowerVR / after a freeze), set below
let pictureDirty = false;
const lim = () => PICTURES[picture];
function baseDpr() {
  const dpr = (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1;
  return Math.min(pxCap, dpr);
}
export function pxScale() {
  const L = lim();
  // the start never draws fewer than 1 pixel per CSS pixel (the old budget look)
  const st = startScale == null ? L.start : Math.max(L.soft, Math.min(L.start, Math.max(startScale, 1 / baseDpr())));
  return Math.min(safeCap, scaleLive == null ? Math.min(L.max, st) : scaleLive);
}
// Safe mode (main.js GPU watchdog, Freeze fix 2): a ceiling on the drawing
// scale that holds over every Picture setting (Sharp included). 1 = no cap.
let safeCap = 1;
export function setSafeScaleCap(v) {
  safeCap = Math.max(MIN_PX / 3, Math.min(1, Number(v) || 1));
}
export function nativePx() {
  if (pxFixed) return pxFixed;
  return Math.max(MIN_PX, baseDpr() * pxScale());
}
// dynamic resolution (main.js gfxAdapt): set the scale, kept inside the
// Picture setting's floor..max
export function setPxScale(s) {
  const L = lim();
  scaleLive = Math.max(L.floor, Math.min(L.max, s));
}
export function pictureLimits() {
  return pxFixed ? { max: 1, start: 1, soft: 1, floor: 1 } : lim();
}
export function getPicture() {
  return picture;
}
export function setPicture(v) {
  if (!PICTURES[v]) return;
  picture = v;
  scaleLive = null;
  pictureDirty = true; // main.js resizes the canvas on the next drawn frame
  try {
    localStorage.setItem(PICTURE_KEY, v);
  } catch {}
}
export function takePictureDirty() {
  const d = pictureDirty;
  pictureDirty = false;
  return d;
}

// The HD look plus the safety budget for a level (0..3; 3 = budget phone
// after a freeze). Pixels are ALWAYS the screen's native ratio.
export function hdCaps(level) {
  const L = Math.max(0, Math.min(3, level | 0));
  const px = nativePx();
  return {
    tier: 'hd',
    safety: L,
    hd: true, // HD diffuse textures: always
    sharpen: true, // sharpen/FXAA pass: always
    nativePx: true, // full native resolution: always
    normals: L === 0, // normal maps are a start-up extra only (diffuse stays HD)
    aniso: 16, // three clamps to the GPU's own max
    maxPx: px,
    startPx: px,
    minPx: px, // the resolution floor IS native: never lowered
    humanCap: [30, 22, 12, 6][L],
    range: [1, 1, 0.65, 0.5][L],
    tufts: [1, 1, 0.6, 0.35][L], // grass tuft density
    trees: [1, 1, 0.8, 0.6][L], // tree draw distance / far density
    traffic: [1, 1, 0.75, 0.5][L], // share of far traffic cars drawn
    mirrorEvery: [1, 1, 3, 3][L], // mirrors redraw every N frames (budget: every 3rd, staggered)
    budget: L >= 2, // budget phone: 1.5x pixel cap + the lighter extras below
    mirrorScale: L >= 2 ? 0.5 : 1, // mirror picture size vs the glass on screen
    hdCars: L >= 2 ? 4 : 0, // full-detail traffic cars: only the nearest N (0 = no limit)
    smallProps: L >= 2 ? 120 : 0, // benches / bins / planters / bushes: draw range (m), 0 = default
    skyLite: L >= 2, // one cloud layer instead of two
    blobs: L < 3, // soft ground shadows
    streetLife: L < 3
  };
}

function frozeLastTime() {
  try {
    const q = new URLSearchParams(location.search);
    return q.get('safe') === '1' || (q.get('safe') !== '0' && localStorage.getItem('izk-boot') === 'running');
  } catch {
    return false;
  }
}

const NAV = typeof navigator === 'object' && navigator ? navigator : {};
const MOBILE_UA = /Android|Mobi|iPhone|iPad/i.test(NAV.userAgent || '') || ((NAV.maxTouchPoints || 0) > 0 && typeof screen === 'object' && Math.min(screen.width, screen.height) < 900);
const det = detectSafety(MOBILE_UA);
const rescued = frozeLastTime();
let level = Math.min(3, det.level + (rescued ? 1 : 0));
// ?budget=1 simulates a budget phone on any device (perf tests); ?budget=0 off
let budgetQ = null;
try {
  budgetQ = new URLSearchParams(location.search).get('budget');
} catch {}
if (budgetQ === '1') level = Math.max(2, level);
else if (budgetQ === '0') level = Math.min(1, level);
const POWERVR = /PowerVR|GE83\d\d|Rogue/i.test(det.signals.gpu || '');
if (level >= 2) pxCap = MOBILE_UA ? MOBILE_BUDGET_PX : BUDGET_PX_CAP;
// PowerVR (the slowest family) and a budget phone after a freeze begin a little
// under native (0.85: still sharp); dynamic resolution climbs to native when
// the frame rate has room
if ((MOBILE_UA && POWERVR) || (rescued && level >= 2)) startScale = 0.85;
// PowerVR: 4x anisotropic filtering is plenty on roads / ground and cheaper
// than the GPU's 16x max
if (MOBILE_UA && POWERVR) maxAniso = Math.min(maxAniso, 4);
// ?px=0.75 forces one fixed drawing pixel ratio (perf tests / screenshots)
try {
  const q = Number(new URLSearchParams(location.search).get('px'));
  if (q > 0) pxFixed = Math.max(MIN_PX, Math.min(PX_CAP, q));
} catch {}
export const GFX = {
  setting: 'hd',
  detected: det.level,
  rescued,
  signals: det.signals,
  maxAniso, // the GPU's max anisotropic filtering (every texture uses it)
  // a PowerVR phone starts with the lightest safety budget (shorter draw
  // range, fewer people / cars, thinner grass and trees, no blob shadows) but
  // keeps street life; main.js still restores with headroom
  // (debug pass, 30 Nov 2026: 7 fps in the driver view in KwaMashu) the
  // three car mirrors take turns redrawing every 6th frame instead of every 3rd
  caps: MOBILE_UA && POWERVR ? { ...hdCaps(3), streetLife: true, mirrorEvery: 6, aniso: 4 } : hdCaps(level),
  budget: level >= 2,
  powervr: POWERVR,
  // live safety values read by other modules each frame (main.js sets them)
  live: { mirrorEvery: 1 }
};
GFX.live.mirrorEvery = GFX.caps.mirrorEvery;
