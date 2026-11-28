// Dealer: buy cars with your cash. Lists only the cars from cars.json that
// the game can put on the road today (see data.js playableCars). Bought cars
// show in the front page garage (arrows) and in the in-game change-car button.
import { screenShell, esc, ico, popup } from './screens.js';
import { haptic } from '../polish/haptics.js';
import { playableCars, gamePrice } from './data.js';
import { state, save, spend, cash, rand } from './store.js';

const bar = (label, v, max) => `<span class="fp-stat"><small>${label}</small><span class="fp-sbar"><i style="width:${Math.min(100, (v / max) * 100)}%"></i></span></span>`;

export function dealerScreen({ toast }) {
  const root = screenShell('Dealer');
  const body = root.querySelector('.fp-body');
  const render = async () => {
    let cars = [];
    try {
      cars = await playableCars();
    } catch {
      body.innerHTML = '<p class="fp-note">Could not load the cars.</p>';
      return;
    }
    const st = state();
    let html = '<div class="fp-cars">';
    for (const c of cars) {
      const owned = st.owned.includes(c.id);
      const price = gamePrice(c);
      const colours = (c.paint || []).slice(0, 6).map((p) => `<i style="background:${esc(p)}"></i>`).join('');
      html += `<div class="fp-car${owned ? ' owned' : ''}${st.car === c.id ? ' using' : ''}">
        <div class="fp-carhead"><b>${esc(c.name)}</b><small>${esc(c.make)} · ${esc(c.type)} · licence ${esc(c.licence || 'B')}</small></div>
        <div class="fp-swrow">${colours}</div>
        ${c.stats ? bar('Top speed ' + c.stats.topSpeedKmh + ' km/h', c.stats.topSpeedKmh, 230) + bar('Acceleration', c.stats.accel, 100) + bar('Handling', c.stats.handling, 2) : ''}
        <div class="fp-carfoot">${owned ? (st.car === c.id ? '<button class="fp-btn ghost" disabled>Driving this</button>' : `<button class="fp-btn ghost" data-use="${c.id}">Drive this</button>`) : `<button class="fp-btn" data-buy="${c.id}" ${cash() < price ? 'data-short="1"' : ''}>${ico('coin')}${rand(price)}</button>`}</div>
      </div>`;
    }
    html += '</div><p class="fp-note">Prices are placeholders for now. More cars arrive as their 3D models are added.</p>';
    body.innerHTML = html;
    for (const b of body.querySelectorAll('[data-use]')) {
      b.addEventListener('click', () => {
        haptic.tap();
        st.car = b.dataset.use;
        save();
        render();
      });
    }
    for (const b of body.querySelectorAll('[data-buy]')) {
      b.addEventListener('click', () => {
        haptic.tap();
        const c = cars.find((x) => x.id === b.dataset.buy);
        const price = gamePrice(c);
        if (cash() < price) {
          popup(`<h3>Not enough cash</h3><p>The ${esc(c.name)} costs ${rand(price)}. You have ${rand(cash())}.</p><p>Earn more with missions, taxi fares and the daily reward.</p><div class="fp-prow"><button class="fp-btn" data-act="ok">OK</button></div>`);
          return;
        }
        popup(`<h3>Buy the ${esc(c.name)}?</h3><p>${rand(price)} from your ${rand(cash())}.</p><div class="fp-prow"><button class="fp-btn ghost" data-act="no">Not now</button><button class="fp-btn" data-act="yes">${ico('coin')}Buy</button></div>`, {
          yes: () => {
            if (!spend(price)) return;
            st.owned.push(c.id);
            st.car = c.id;
            save();
            haptic.reward();
            toast(`The ${c.name} is yours`);
            render();
          }
        });
      });
    }
  };
  return { root, enter: render };
}
