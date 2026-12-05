// The front page: your car in the garage in the middle, modes on the left
// (Career, Jobs, Testing Ground), shop on the right (Dealer, Tune, Daily
// Reward), Free drive at the bottom, cash and Settings at the top. Layout
// like most Android driving games (Car Parking Multiplayer, Real Racing,
// Drive Zone): landscape, big thumb buttons at the edges, car centre stage.
import { h, ico, esc } from './screens.js';
import { haptic } from '../polish/haptics.js';
import { Garage3D } from './garage3d.js';
import { state, save, rand, cash } from './store.js';
import { playableCars } from './data.js';
import { dailyStatus } from './daily.js';

export function homeScreen({ go, play, hasSave }) {
  const root = h('div', 'fp-home');
  root.innerHTML = `
    <div class="fp-garage-bg"><i class="fp-l1"></i><i class="fp-l2"></i><i class="fp-l3"></i><div class="fp-floor"></div></div>
    <div class="fp-stage"></div>
    <div class="fp-htop">
      <div class="fp-brand"><b>eThekwini</b><span>Drive <em>Simulator</em></span></div>
      <span class="fp-sp"></span>
      <span class="fp-cash" data-cash></span>
      <button class="fp-iconbtn" data-go="settings" aria-label="Settings">${ico('gear')}</button>
    </div>
    <div class="fp-col fp-left">
      <button class="fp-tile fp-career" data-go="career">${ico('book')}<b>Career</b><small>Story: Ntombi Ebomvu</small></button>
      <button class="fp-tile" data-go="missions">${ico('flag')}<b>Jobs</b><small class="fp-msub">Licence first</small></button>
      <button class="fp-tile" data-go="testing">${ico('cone')}<b>Testing Ground</b><small>100 levels</small></button>
    </div>
    <div class="fp-col fp-right">
      <button class="fp-tile" data-go="dealer">${ico('tag')}<b>Dealer</b><small>Buy a car</small></button>
      <button class="fp-tile" data-go="tune">${ico('wrench')}<b>Tune</b><small>Engine, tyres, paint</small></button>
      <button class="fp-tile fp-daily" data-go="daily">${ico('gift')}<b>Daily Reward</b><small class="fp-dsub"></small><i class="fp-dot" hidden></i></button>
    </div>
    <div class="fp-carbar">
      <button class="fp-arrow" data-car="-1" aria-label="Previous car">${ico('left')}</button>
      <div class="fp-carname"><b></b><small></small></div>
      <button class="fp-arrow" data-car="1" aria-label="Next car">${ico('right')}</button>
    </div>
    <div class="fp-by">© 2026 <span class="fp-byn">SANWOLF TECH<i>GAMES</i></span></div>
    <button class="fp-play">${ico('play')}<span>${hasSave ? 'Continue' : 'Free drive'}</span></button>`;
  const stage = root.querySelector('.fp-stage');
  let g3d = null;
  let cars = [];

  for (const b of root.querySelectorAll('[data-go]')) {
    b.addEventListener('click', () => {
      haptic.tap();
      go(b.dataset.go);
    });
  }
  root.querySelector('.fp-play').addEventListener('click', () => {
    haptic.tap();
    play();
  });
  for (const b of root.querySelectorAll('[data-car]')) {
    b.addEventListener('click', () => {
      haptic.tap();
      const st = state();
      const own = st.owned.filter((id) => cars.some((c) => c.id === id));
      if (own.length < 2) return;
      const i = own.indexOf(st.car);
      st.car = own[(i + Number(b.dataset.car) + own.length) % own.length];
      save();
      showCar();
    });
  }

  function showCar() {
    const st = state();
    const car = cars.find((c) => c.id === st.car) || cars[0];
    if (!car) return;
    if (car.id !== st.car) {
      st.car = car.id;
      save();
    }
    root.querySelector('.fp-carname b').textContent = car.name;
    const own = st.owned.filter((id) => cars.some((c) => c.id === id)).length;
    root.querySelector('.fp-carname small').textContent = `${car.stats ? car.stats.topSpeedKmh + ' km/h top · ' : ''}${own} of ${cars.length} cars owned`;
    for (const a of root.querySelectorAll('.fp-arrow')) a.style.visibility = own > 1 ? '' : 'hidden';
    if (g3d) g3d.show(car.id);
  }

  return {
    root,
    async enter() {
      const d = dailyStatus();
      root.querySelector('.fp-dot').hidden = !d.ready;
      root.querySelector('.fp-dsub').textContent = d.ready ? `Day ${d.day} ready` : 'Come back tomorrow';
      root.querySelector('[data-cash]').textContent = rand(cash());
      if (!g3d) g3d = new Garage3D(stage);
      g3d.start();
      try {
        cars = await playableCars();
      } catch {
        cars = [];
      }
      showCar();
    },
    leave() {
      // free the garage's GPU context: nothing 3D runs behind other screens
      if (g3d) g3d.dispose();
    },
    get garage() {
      return g3d;
    },
    esc
  };
}
