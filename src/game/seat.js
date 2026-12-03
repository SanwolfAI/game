// Adjustable driver seat (30 Nov 2026, Sandile: "can I get the seat to go
// back/front and up/down to get my own comfortable view ... which goes with
// the cam"). Only the driver's eye (the camera) moves: the wheel, hands and
// cabin stay fixed to the car. Each car keeps its own seat, saved on the
// phone (localStorage), with a Reset back to the cabin's default.
//
// An offset is { f, u, fov }: f metres forward (+) / back (-), u metres up (+)
// / down (-) from the cabin's default eye, and the driver-view field of view
// in degrees (vertical, like the rest of the game's cameras).

const KEY = 'izk-seat-v1';
export const SEAT_FOV = { min: 55, max: 75, def: 65 };
export const SEAT_STEP = { move: 0.01, fov: 1 };
// a cabin without its own limits (the generic one) gets these
const DEFAULT_LIMITS = { fwd: 0.06, back: 0.14, up: 0.06, down: 0.08 };

let store = null;
function load() {
  if (store) return store;
  store = {};
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (raw && typeof raw === 'object') store = raw;
  } catch {}
  return store;
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {}
}

const num = (v, d) => (Number.isFinite(v) ? v : d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// the cabin's own default field of view (lim.fov, e.g. the Golf 7: 70), else 65
export function defFov(lim) {
  return lim && Number.isFinite(lim.fov) ? lim.fov : SEAT_FOV.def;
}

// lim: the cabin's { fwd, back, up, down } in metres (all positive): the eye
// never reaches the wheel, the dash, the windscreen or the roof lining
export function clampSeat(s, lim) {
  const L = lim || DEFAULT_LIMITS;
  return {
    f: Math.round(clamp(num(s && s.f, 0), -L.back, L.fwd) * 1000) / 1000,
    u: Math.round(clamp(num(s && s.u, 0), -L.down, L.up) * 1000) / 1000,
    fov: Math.round(clamp(num(s && s.fov, defFov(lim)), SEAT_FOV.min, SEAT_FOV.max))
  };
}

export function seatFor(car, lim) {
  const s = load()[car];
  return clampSeat(s, lim);
}

export function setSeat(car, s, lim) {
  const c = clampSeat(s, lim);
  load()[car] = c;
  save();
  return c;
}

export function resetSeat(car, lim) {
  delete load()[car];
  save();
  return clampSeat(null, lim);
}

export function isDefault(s, lim) {
  return Math.abs(s.f) < 1e-4 && Math.abs(s.u) < 1e-4 && s.fov === defFov(lim);
}

export { DEFAULT_LIMITS };
