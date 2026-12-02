// Playing a mission / Testing Ground level in the world.
//
// PLACEHOLDER (28 Nov 2026): the real level logic (K53 quiz, yard skills,
// Uber pick-ups and ratings, truck cargo, taxi rank loading, slalom cones...)
// is not built yet. Every level is, for now, "drive this distance before the
// time runs out" in free drive, with crashes counted against the level's
// fault limit. Distances, time limits, star times, fault limits and rewards
// come from the level data, so stars and unlocking already work as they will.
import { popup, esc, ico } from './screens.js';
import { setJobInfo } from '../jobinfo.js';
import { haptic } from '../polish/haptics.js';
import { setStars, addCash, rand, state } from './store.js';
import { MISSIONS, TESTING, missionData } from './data.js';

const REAL = {
  licence: { quiz: 'K53 learner quiz', yard: 'yard test (alley docking, parking, three-point turn)', road: 'road test with an examiner', advanced: 'advanced test (Code 14 truck test up to level 80)' },
  uber: 'Uber pick-up, drop-off and rating',
  truck: 'truck cargo delivery',
  taxi: 'taxi rank loading and stops',
  testing: 'cone course'
};

// what the level asks for (placeholder rule) and its star times (seconds)
export function objective(missionId, L) {
  let dist = L.distanceM || 0;
  let limit = L.timeLimitS || 300;
  let stars = L.stars ? { ...L.stars } : null;
  if (missionId === 'testing') {
    const target = L.targetTimeS || 60;
    dist = Math.round((target * (8 + (L.difficulty || 1) * 1.6)) / 10) * 10;
    limit = Math.round(target * 1.5);
    stars = { three: target, two: Math.round(target * 1.25), one: limit };
  } else if (!dist) {
    dist = 300 + L.n * 15; // quiz / yard levels have no road distance yet
  }
  if (!stars) stars = { three: Math.round(limit * 0.6), two: Math.round(limit * 0.8), one: limit };
  const faults = L.maxFaults ?? L.maxBumps ?? null;
  const km = dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : dist + ' m';
  const t = Math.floor(limit / 60) + ':' + String(limit % 60).padStart(2, '0');
  const real = missionId === 'licence' ? REAL.licence[L.stage] || 'licence test' : REAL[missionId];
  return {
    dist,
    limit,
    stars,
    faults,
    real,
    text: `Drive ${km} in ${t}${faults != null ? `, at most ${faults} crash${faults === 1 ? '' : 'es'}` : ''}.`
  };
}

// which car a mission puts you in (placeholder for truck: no truck model yet)
function missionCar(missionId, L) {
  if (missionId === 'taxi') return 'quantum';
  if (missionId === 'truck') return 'hilux';
  // the Code 14 truck test (Licence levels 61-80) is taken in a truck
  if (missionId === 'licence' && L && L.n > 60 && L.n <= 80) return 'hilux';
  return null; // your own car (front page selection)
}

export class Runner {
  constructor({ onMenu, onNext }) {
    this.onMenu = onMenu; // (missionId) -> back to the level grid
    this.onNext = onNext; // (missionId, n) -> start the next level
    this.run = null;
    this.chip = document.createElement('div');
    this.chip.id = 'izk-run';
    this.chip.style.display = 'none';
    // compact one-line pill (1 Dec 2026): icon · distance to go · time left ·
    // crashes, a thin progress line, and quit. The full level text is on the
    // level card before you start and in the pause menu.
    this.chip.innerHTML = '<span class="r-i"></span><span class="r-d"></span><span class="r-time"></span><span class="r-f"></span><button class="r-x" aria-label="Quit level">✕</button><i class="r-bar"></i>';
    document.body.appendChild(this.chip);
    this.el = {
      i: this.chip.querySelector('.r-i'),
      d: this.chip.querySelector('.r-d'),
      t: this.chip.querySelector('.r-time'),
      f: this.chip.querySelector('.r-f'),
      bar: this.chip.querySelector('.r-bar')
    };
    this.shown = {};
    this.chip.querySelector('.r-x').addEventListener('click', () => {
      haptic.tap();
      if (this.run) this.end(false, 'You quit the level.');
    });
  }

  get active() {
    return !!this.run;
  }

  async start(missionId, n) {
    const z = window.__izk;
    if (!z) return false;
    const m = [...MISSIONS, TESTING].find((x) => x.id === missionId);
    const d = await missionData(m);
    const L = d.levels.find((x) => x.n === n);
    if (!L) return false;
    const o = objective(missionId, L);
    try {
      if (z.story && z.story.state && z.story.state().active) z.story.quit();
    } catch {}
    try {
      z.seatInCar && z.seatInCar();
      const want = missionCar(missionId, L) || state().car;
      if (want && z.vehicle.typeId !== want) z.vehicle.setType(want);
    } catch (err) {
      console.warn('[IZK] mission car', err);
    }
    this.run = { missionId, n, L, o, title: (m.id === 'testing' ? 'Testing Ground' : m.short) + ' · Level ' + n, t: 0, dist: 0, crashes: 0, px: z.vehicle.x, pz: z.vehicle.z, done: false };
    this.el.i.innerHTML = ico(m.icon, 'fp-ico');
    this.shown = {};
    setJobInfo({ kicker: 'Jobs · Level ' + n, title: m.id === 'testing' ? 'Testing Ground' : m.short, text: o.text, color: '#ffcf5c' });
    this.chip.style.display = '';
    this.draw();
    return true;
  }

  // every game frame (only while the world runs, never while paused)
  update(dt) {
    const r = this.run;
    if (!r || r.done) return;
    const z = window.__izk;
    const st = z.state ? z.state() : { inVehicle: true };
    const v = z.vehicle;
    const moved = Math.hypot(v.x - r.px, v.z - r.pz);
    r.px = v.x;
    r.pz = v.z;
    if (st.inVehicle && !st.riding && moved < 60) r.dist += moved; // a teleport is not driving
    // a popup is open (home picker, tutorial...): the clock waits
    if (!v.input || !v.input.locked) r.t += dt;
    if ((r.drawT = (r.drawT || 0) + dt) > 0.25) {
      r.drawT = 0;
      this.draw();
    }
    if (r.dist >= r.o.dist) this.end(true);
    else if (r.t > r.o.limit) this.end(false, 'Out of time.');
  }

  crash() {
    const r = this.run;
    if (!r || r.done) return;
    r.crashes++;
    this.draw();
    if (r.o.faults != null && r.crashes > r.o.faults) this.end(false, 'Too many crashes.');
  }

  // only writes what changed (4x a second at most): no layout thrash
  draw() {
    const r = this.run;
    if (!r) return;
    const left = Math.max(0, r.o.limit - r.t);
    const togo = Math.max(0, r.o.dist - r.dist);
    const sh = this.shown;
    const put = (k, el, txt, cls, on) => {
      const key = txt + (on ? '!' : '');
      if (sh[k] === key) return;
      sh[k] = key;
      el.textContent = txt;
      if (cls) el.classList.toggle(cls, !!on);
    };
    put('d', this.el.d, togo >= 1000 ? (togo / 1000).toFixed(1) + ' km' : Math.round(togo / 10) * 10 + ' m');
    put('t', this.el.t, Math.floor(left / 60) + ':' + String(Math.floor(left % 60)).padStart(2, '0'), 'low', left < 60);
    // red at the last allowed crash: one more fails the level
    put('f', this.el.f, r.o.faults != null ? `crashes ${r.crashes}/${r.o.faults}` : '', 'low', r.o.faults != null && r.crashes >= r.o.faults);
    const p = Math.round(Math.min(1, r.dist / r.o.dist) * 100);
    if (sh.p !== p) {
      sh.p = p;
      this.el.bar.style.transform = `scaleX(${p / 100})`;
    }
  }

  end(won, why = '') {
    const r = this.run;
    if (!r || r.done) return;
    r.done = true;
    this.chip.style.display = 'none';
    setJobInfo(null);
    let s = 0;
    let pay = 0;
    if (won) {
      s = r.t <= r.o.stars.three ? 3 : r.t <= r.o.stars.two ? 2 : 1;
      setStars(r.missionId, r.n, s);
      pay = (r.L.reward && r.L.reward.cash) || 0;
      if (pay) addCash(pay);
      haptic.reward();
    }
    const time = Math.floor(r.t / 60) + ':' + String(Math.floor(r.t % 60)).padStart(2, '0');
    const last = r.n >= 100;
    const acts = {
      next: () => this.onNext(r.missionId, r.n + 1),
      retry: () => this.onNext(r.missionId, r.n),
      menu: () => this.onMenu(r.missionId),
      drive: () => {}
    };
    this.run = null;
    popup(
      `<h3>${won ? 'Level complete' : 'Level failed'}</h3>
      <p class="fp-bigstars">${[1, 2, 3].map((k) => `<i class="${k <= s ? 'on' : ''}">★</i>`).join('')}</p>
      <p>${esc(r.title)}</p>
      <p>${won ? `Time ${time}${pay ? ` · +${rand(pay)}` : ''}` : esc(why)}</p>
      <div class="fp-prow">
        <button class="fp-btn ghost" data-act="menu">Levels</button>
        <button class="fp-btn ghost" data-act="drive">Keep driving</button>
        ${won && !last ? '<button class="fp-btn" data-act="next">Next level</button>' : '<button class="fp-btn" data-act="retry">Try again</button>'}
      </div>`,
      acts,
      { dismiss: false, cls: 'fp-result' }
    );
  }

  // leaving to the menus mid-level abandons it
  abandon() {
    if (!this.run) return;
    this.run = null;
    this.chip.style.display = 'none';
    setJobInfo(null);
  }
}
