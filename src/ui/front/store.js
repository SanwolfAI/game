// Front page state kept on the phone (28 Nov 2026): owned cars, the car you
// drive, tune per car, mission stars, daily reward. One JSON blob.
//
// Money is the same rand wallet the taxi fares already pay into
// (localStorage izk.wallet.v1). Once the world has booted, fares.js holds
// that wallet in memory and saves it itself, so we change it there (never
// behind its back); before boot we read and write localStorage directly.
const KEY = 'izk.front.v1';
const WALLET_KEY = 'izk.wallet.v1';

const fresh = () => ({ v: 1, owned: ['gusheshe'], car: 'gusheshe', tune: {}, paints: {}, prog: {}, daily: { last: 0, day: 0, streak: 0 }, items: [], xp: 0 });

let cache = null;
export function state() {
  if (cache) return cache;
  let s = null;
  try {
    s = JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {}
  cache = s && s.v === 1 ? { ...fresh(), ...s } : fresh();
  if (!cache.owned.includes('gusheshe')) cache.owned.unshift('gusheshe');
  return cache;
}

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state()));
  } catch {}
  for (const fn of listeners) fn();
}

const listeners = [];
export function onChange(fn) {
  listeners.push(fn);
}

// ---- wallet ----
function fares() {
  const z = window.__izk;
  return z && z.fares && z.fares.wallet ? z.fares : null;
}

function lsWallet() {
  try {
    const w = JSON.parse(localStorage.getItem(WALLET_KEY) || 'null');
    if (w && Number.isFinite(w.r)) return w;
  } catch {}
  return { r: 0, trips: 0 };
}

export function wallet() {
  const f = fares();
  return f ? f.wallet : lsWallet();
}

export function cash() {
  return Math.floor(wallet().r || 0);
}

export function addCash(n) {
  const f = fares();
  if (f) {
    f.wallet.r = (f.wallet.r || 0) + n;
    try {
      f.saveWallet();
      f.showWallet();
    } catch {}
  } else {
    const w = lsWallet();
    w.r = (w.r || 0) + n;
    try {
      localStorage.setItem(WALLET_KEY, JSON.stringify(w));
    } catch {}
  }
  for (const fn of listeners) fn();
}

export function spend(n) {
  if (cash() < n) return false;
  addCash(-n);
  return true;
}

export function rand(n) {
  return 'R ' + Math.round(n).toLocaleString('en-ZA');
}

// ---- in-game licence (driving school in the world, licence.js) ----
export function gameLicence() {
  const l = wallet().licence || {};
  return { learner: !!l.learner, code10: !!l.code10, prdp: !!l.prdp };
}

// ---- mission stars: prog[missionId][n] = stars (1..3) ----
export function stars(mission, n) {
  const p = state().prog[mission];
  return (p && p[n]) || 0;
}

export function bestLevel(mission) {
  const p = state().prog[mission] || {};
  let n = 0;
  while (p[n + 1]) n++;
  return n;
}

export function setStars(mission, n, s) {
  const st = state();
  const p = (st.prog[mission] = st.prog[mission] || {});
  if (s > (p[n] || 0)) p[n] = s;
  save();
}

// ---- tune per car ----
export const TUNE_MAX = 5;
export function tune(id) {
  const t = state().tune[id] || {};
  return { engine: t.engine || 0, tyres: t.tyres || 0, susp: t.susp || 0, paint: t.paint || null };
}

export function setTune(id, patch) {
  const st = state();
  st.tune[id] = { ...tune(id), ...patch };
  save();
}
