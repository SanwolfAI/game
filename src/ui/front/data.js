// Front page data: cars, missions and daily rewards from src/data (PR #24).
// Small JSON files, fetched once when a screen first needs them.
import { VEHICLE_TYPES } from '../../game/models.js';
import { stars, bestLevel, gameLicence } from './store.js';
import { bribedAll } from '../../game/bribe.js';

const cache = new Map();
export function json(path) {
  if (!cache.has(path)) {
    cache.set(
      path,
      fetch(path).then((r) => {
        if (!r.ok) throw new Error(path + ' ' + r.status);
        return r.json();
      })
    );
  }
  return cache.get(path);
}

// Dealer prices: cars.json prices are real-world rand placeholders
// (R85 000 for the gusheshe) while the game pays R15 to R35 a taxi fare, so
// the dealer charges 1/100 of them (rounded to R50) for now.
export const PRICE_SCALE = 0.01;
export const gamePrice = (car) => Math.max(0, Math.round(((car.price || 0) * PRICE_SCALE) / 50) * 50);

// Only cars the game can actually put on the road: a player car with a model
// in the game today (glTF or the HD built-in cars), never police.
let carsP = null;
export function playableCars() {
  if (!carsP) {
    carsP = json('./src/data/cars.json').then((d) =>
      (d.cars || []).filter((c) => c.player && /^in game/.test(c.status || '') && VEHICLE_TYPES.some((t) => t.id === c.id))
    );
  }
  return carsP;
}

export const MISSIONS = [
  { id: 'licence', file: 'licence', short: 'Licence', icon: 'id', blurb: 'Learner, driving test (Code 10), PrDP and Code 14 (truck test). Comes first: it unlocks the jobs.' },
  { id: 'uber', file: 'uber', short: 'Uber driver', icon: 'phone', blurb: 'Pick up riders around Durban and keep your rating high.' },
  { id: 'truck', file: 'truck', short: 'Truck driver', icon: 'truck', blurb: 'Deliver cargo without bumps. Bigger loads, longer trips.' },
  { id: 'taxi', file: 'taxi', short: 'Minibus taxi driver', icon: 'bus', blurb: 'Load at the rank, drop stop to stop, hit the owner\u2019s target.' }
];
export const TESTING = { id: 'testing', file: 'testing', short: 'Testing Ground', icon: 'cone', blurb: 'Slalom, braking, top speed, drift, parking and more. Always open.' };

export function missionData(m) {
  return json('./src/data/missions/' + m.file + '.json');
}

export function dailyData() {
  return json('./src/data/rewards/daily.json');
}

// Licence gates (licence.json rules.gates): learner 10, driving 30, PrDP 60,
// code C 80. Passing the real test in the world (driving school) counts too.
// SA licence codes: Code 10 from the first driving test; the Truck job needs
// Code 14, a separate later test taken in a truck (Licence level 80)
const GATES = { learner: 10, driving: 30, prdp: 60, code14: 80 };
function reqMet(req) {
  if (bribedAll()) return true; // "The Bribe" ALL code: Uber, Truck and Taxi open
  const [mission, what] = req.split(':');
  if (mission === 'licence') {
    const gl = gameLicence();
    if (what === 'driving' && gl.code10) return true;
    if (what === 'learner' && (gl.learner || gl.code10)) return true;
    if (what === 'prdp' && gl.prdp) return true;
    if (what === 'code14' && gl.code14) return true;
    return bestLevel('licence') >= (GATES[what] || 999);
  }
  return bestLevel(mission) >= Number(what || 1);
}

// requirement text in plain words
const REQ_TEXT = {
  'licence:driving': 'Pass the driving test, Code 10 (Licence level 30)',
  'licence:learner': 'Pass the learner test (Licence level 10)',
  'licence:prdp': 'Get your PrDP (Licence level 60)',
  'licence:code14': 'Get Code 14 (truck test)'
};
export function reqText(req) {
  if (REQ_TEXT[req]) return REQ_TEXT[req];
  const [m, n] = req.split(':');
  const mm = MISSIONS.find((x) => x.id === m);
  return `Finish ${mm ? mm.short : m} level ${n}`;
}

// { open, missing: [text] } for a mission file's unlock block
export function unlockState(d) {
  const reqs = (d && d.unlock && d.unlock.requires) || [];
  const missing = reqs.filter((r) => !reqMet(r)).map(reqText);
  return { open: missing.length === 0, missing };
}

export function levelOpen(missionId, n) {
  return n === 1 || stars(missionId, n - 1) > 0;
}
