// Career taxi driver story job (part of `npm test`), no browser needed.
// Plays the 'shift' step of the story mission "Full Load" (src/story/
// missions.js, engine.js #tickShift) through the real engine with a fake
// world, and checks the owner's rules:
//  - it is a Story / Career mission after the PrDP mission (c3m2), not a
//    home-page Jobs level (src/data/missions/*.json never mention it);
//  - the player gets the Quantum and their own car back afterwards;
//  - free-roam rank queuing (fares.js) is held off the whole shift;
//  - people only get in / out while the taxi stands (door under 3 km/h);
//  - fares minus the owner's daily target are paid, bumps refund a fare,
//    and the owner's lines (good / short) are filled in;
//  - the mission HUD pill stays compact (at most 2 counters).
import { readdirSync, readFileSync } from 'node:fs';
import { StoryEngine } from '../src/story/engine.js';
import { MISSIONS, CAST, PLACES } from '../src/story/missions.js';

let fails = 0;
const ok = (cond, msg) => {
  if (!cond) {
    fails++;
    console.error('  FAIL:', msg);
  }
};

// ---------- data ----------
const idx = MISSIONS.findIndex((m) => m.id === 'c3taxi');
const m = MISSIONS[idx];
ok(m, 'Career taxi mission c3taxi exists');
if (!m) {
  console.error('check-taxi-career: mission missing');
  process.exit(1);
}
ok(m.chapter === 'c3', 'taxi job is in chapter 3');
// owner rule: the Sizwe story stays exactly as it was; the taxi job is added after it
const STORY_ORDER = ['c1m1', 'c1m2', 'c1m3', 'c1m4', 'c1m5', 'c2m1', 'c2m2', 'c2m3', 'c2m4', 'c2m5', 'c3m1', 'c3m2', 'c3m3', 'c3m4'];
ok(STORY_ORDER.every((id, i) => MISSIONS[i] && MISSIONS[i].id === id), 'existing Sizwe story missions kept in their order');
ok(idx === STORY_ORDER.length, 'taxi job is added after the last story mission');
ok(idx > MISSIONS.findIndex((q) => q.id === 'c3m2'), 'taxi job comes after the PrDP mission (c3m2)');
ok(idx > MISSIONS.findIndex((q) => q.id === 'c1m4'), 'taxi job comes after the Code 10 licence');
const shift = m.steps.find((s) => s.do === 'shift');
ok(shift, 'taxi job has a shift step');
ok(PLACES[shift.at] && PLACES[shift.at].rank, 'shift starts at a real taxi rank');
ok(shift.stops[0] >= 2 && shift.stops[1] <= 4, '2-4 drop-off stops');
ok(m.steps.some((s) => s.do === 'licence' && s.need === 'prdp'), 'PrDP checked before the shift');
for (const set of ['good', 'short']) {
  ok(Array.isArray(shift[set]) && shift[set].length >= 2, `owner lines: ${set}`);
  for (const [who, t] of shift[set] || []) {
    ok(who === 'story' || CAST[who], `${set}: unknown speaker ${who}`);
    ok(t.length > 1 && t.length < 160, `${set}: line length`);
    for (const k of t.match(/\{(\w+)\}/g) || []) ok(['{fares}', '{target}', '{keep}', '{refunds}'].includes(k), `${set}: unknown placeholder ${k}`);
  }
}
// the home-page Jobs menu is separate: its level data never names this mission
for (const f of readdirSync(new URL('../src/data/missions/', import.meta.url))) {
  const txt = readFileSync(new URL('../src/data/missions/' + f, import.meta.url), 'utf8');
  ok(!txt.includes('c3taxi') && !txt.includes('"shift"'), `Jobs data ${f} does not carry the story taxi job`);
}

// ---------- fake world ----------
function world() {
  const w = {
    me: { x: 0, z: 0, yaw: 0, kmh: 0, mode: 'car' },
    car: 'gusheshe',
    money: 1000,
    held: 0,
    released: 0,
    doors: 0,
    toasts: [],
    lines: [],
    obj: null,
    busyT: 0,
    completes: [],
    store: null,
  };
  const place = (k) => {
    const p = PLACES[k];
    return p.xz ? { x: p.xz[0], z: p.xz[1], yaw: 0, name: p.name } : { x: (p.ll[0] - 31.0218) * 96500, z: -(p.ll[1] + 29.8587) * 110574, yaw: 0, name: p.name };
  };
  w.ctx = {
    place,
    me: () => w.me,
    paused: () => false,
    licence: () => ({ learner: true, code10: true, prdp: true }),
    guideLicence: () => {},
    money: () => w.money,
    addMoney: (n) => (w.money += n),
    route: () => null,
    waypoint: () => {},
    beacon: () => {},
    pax: () => {},
    crowd: () => {},
    actor: () => null,
    removeActor: () => {},
    putCar: () => {},
    bringCar: () => {},
    giveCar: (type) => (w.car = type),
    toast: (t) => w.toasts.push(t),
    chatter: () => {},
    carType: () => w.car,
    door: () => {
      if (w.me.kmh >= 3) return false;
      w.doors++;
      return true;
    },
    holdFares: (on) => (on ? w.held++ : w.released++),
    shiftStops: (from, n) => Array.from({ length: n }, (_, k) => ({ x: from.x + 800 * (k + 1), z: from.z, yaw: 0, name: `Road ${k + 1}` })),
    riders: {
      wait: () => {},
      board: () => (w.busyT = 2.5),
      alight: () => (w.busyT = 2),
      busy: () => w.busyT > 0,
      clear: () => (w.busyT = 0),
    },
    ui: {
      offer: (o, yes) => yes(),
      scene: (lines, done) => {
        w.lines.push(...lines);
        done();
      },
      chapter: (c, done) => done(),
      objective: (o) => (w.obj = o),
      fail: () => {},
      complete: (info) => w.completes.push(info.mission.id),
      pay: (a, b, c, cb) => cb(true),
    },
    store: { get: () => (w.store ? JSON.parse(w.store) : null), set: (s) => (w.store = JSON.stringify(s)) },
  };
  return w;
}
function tick(w, eng, dt = 0.1) {
  w.busyT = Math.max(0, w.busyT - dt);
  eng.update(dt);
}
function begin(w) {
  const eng = new StoryEngine(w.ctx);
  eng.jump('c3taxi');
  Object.assign(w.me, w.ctx.place('bridgeRank'), { kmh: 0, mode: 'car' });
  eng.start('c3taxi');
  for (let i = 0; i < 50 && eng.run && eng.run.step.do !== 'shift'; i++) tick(w, eng);
  return eng;
}
// drive to the current goal and stand still until the phase moves on
function serve(w, eng, maxT = 30) {
  const st = eng.run.st;
  const ph = st.phase;
  const k = st.k;
  Object.assign(w.me, { x: st.goal.x + 3, z: st.goal.z, kmh: 0 });
  for (let t = 0; t < maxT && eng.run && eng.run.st === st && st.phase === ph && st.k === k; t += 0.1) tick(w, eng);
  for (let t = 0; t < maxT && eng.run && eng.run.st === st && (st.phase === 'load' || st.phase === 'drop'); t += 0.1) tick(w, eng);
}

// ---------- a clean shift ----------
{
  const w = world();
  const eng = begin(w);
  ok(eng.run && eng.run.step.do === 'shift', 'shift step running');
  const st = eng.run.st;
  ok(w.car === 'quantum', 'player gets the Quantum for the shift');
  ok(w.held > 0, 'free-roam rank queuing held off');
  ok(JSON.parse(w.store).active.car === 'gusheshe', "player's own car remembered in the save");
  ok(st.stops.length >= 2 && st.stops.length <= 4, `2-4 stops (${st.stops.length})`);
  // stopping in the bay too fast does nothing
  Object.assign(w.me, { x: st.goal.x + 3, z: st.goal.z, kmh: 25 });
  for (let i = 0; i < 20; i++) tick(w, eng);
  ok(st.phase === 'rank', 'rolling through the bay at 25 km/h does not load');
  ok(w.obj.parts.some((p) => p.t === 'stop here'), 'pill says stop here');
  // stand in the bay: door opens, people board
  w.me.kmh = 0;
  for (let i = 0; i < 10 && st.phase === 'rank'; i++) tick(w, eng);
  ok(st.phase === 'load', 'standing in the bay starts loading');
  // driving off while loading: nobody gets in, the pill says wait
  w.me.kmh = 12;
  const d0 = w.doors;
  for (let i = 0; i < 30; i++) tick(w, eng);
  ok(st.phase === 'load' && st.onboard === 0, 'no boarding while the taxi moves');
  ok(w.doors === d0, 'door does not open while moving');
  ok(w.obj.parts.some((p) => p.t === 'wait'), 'pill says wait while moving');
  w.me.kmh = 0;
  for (let i = 0; i < 200 && st.phase === 'load'; i++) tick(w, eng);
  ok(st.phase === 'drive' && st.onboard === 14, '14 on board, off to stop 1');
  ok(st.fares === 14 * 18, 'fares collected: R252');
  ok(w.doors > d0, 'sliding door opened for boarding');
  ok(w.obj.parts.length <= 2, `pill stays compact (${w.obj.parts.length} counters)`);
  let guard = 0;
  while (eng.run && eng.run.st === st && st.phase !== 'back' && guard++ < 20) serve(w, eng);
  ok(st.phase === 'back' && st.onboard === 0, 'everyone dropped, heading back to the rank');
  const fares = st.fares;
  const money0 = w.money;
  guard = 0;
  while (eng.run && eng.run.step.do === 'shift' && guard++ < 5) serve(w, eng);
  ok(w.completes.includes('c3taxi'), 'clean shift completes the mission');
  const keep = fares - shift.target;
  ok(w.money - money0 === keep + m.reward.money, `kept fares above target + bonus (${w.money - money0} = ${keep} + ${m.reward.money})`);
  ok(w.lines.some((l) => l[1].includes(`R${keep}`)), "owner's good lines name what you keep");
  ok(!w.lines.some((l) => /\{\w+\}/.test(l[1])), 'all placeholders filled');
  ok(w.car === 'gusheshe', 'own car back after the shift');
  ok(w.released > 0, 'rank queuing released after the shift');
}

// ---------- a bumpy shift: refunds, short of the target, still finishes ----------
{
  const w = world();
  const eng = begin(w);
  const st = eng.run.st;
  serve(w, eng); // load
  for (let i = 0; i < 6; i++) {
    eng.onCrash(10);
    for (let k = 0; k < 20; k++) tick(w, eng);
  }
  ok(st.refunds === 6 && st.fares === 14 * 18 - 6 * 18, `bumps refund fares (${st.refunds} refunds, R${st.fares})`);
  ok(w.toasts.some((t) => /wants R18 back/.test(t)), 'bump toast');
  let guard = 0;
  while (eng.run && eng.run.step.do === 'shift' && guard++ < 25) serve(w, eng);
  if (st.fares < shift.target) ok(w.lines.some((l) => l[1].includes('not a toy')), 'short of target: owner is not happy');
  ok(w.completes.includes('c3taxi'), 'a bumpy shift still finishes the story mission');
}

// ---------- quitting mid-shift gives your car back ----------
{
  const w = world();
  const eng = begin(w);
  serve(w, eng);
  ok(w.car === 'quantum', 'in the Quantum mid-shift');
  eng.quit(true);
  ok(w.car === 'gusheshe', 'quit: own car back');
  ok(!eng.run && !eng.isDone('c3taxi'), 'quit leaves the mission open');
}

// ---------- reload mid-shift: resumes and still knows your car ----------
{
  const w = world();
  const eng = begin(w);
  serve(w, eng);
  const eng2 = new StoryEngine(w.ctx);
  ok(eng2.resume() && eng2.run && eng2.run.m.id === 'c3taxi', 'shift resumes after a reload');
  for (let i = 0; i < 20 && eng2.run.step.do !== 'shift'; i++) tick(w, eng2);
  eng2.quit(true);
  ok(w.car === 'gusheshe', 'resumed shift still gives your own car back');
}

if (fails) {
  console.error(`check-taxi-career: ${fails} problem(s)`);
  process.exit(1);
}
console.log('check-taxi-career: OK');
