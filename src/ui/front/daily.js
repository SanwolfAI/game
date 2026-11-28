// Daily reward: the 30-day cycle in src/data/rewards/daily.json. One claim
// per calendar day on the phone clock; missing a whole day starts again at
// day 1; after day 30 the cycle starts again. Saved in izk.front.v1.
import { screenShell, ico } from './screens.js';
import { haptic } from '../polish/haptics.js';
import { state, save, addCash, rand } from './store.js';
import { dailyData } from './data.js';

function dayKey(d = new Date()) {
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}
function dayNum(key) {
  return Math.round(Date.UTC(Math.floor(key / 10000), (Math.floor(key / 100) % 100) - 1, key % 100) / 86400000);
}

// { ready, day (the day you can claim, or the one you claimed today), streak }
export function dailyStatus() {
  const d = state().daily;
  const today = dayKey();
  if (d.last === today) return { ready: false, day: d.day, streak: d.streak, today };
  const gap = d.last ? dayNum(today) - dayNum(d.last) : 99;
  const keep = gap === 1;
  const day = keep ? (d.day % 30) + 1 : 1;
  return { ready: true, day, streak: keep ? d.streak : 0, today };
}

export async function claimDaily() {
  const s = dailyStatus();
  if (!s.ready) return null;
  const data = await dailyData();
  const r = data.days.find((x) => x.day === s.day) || { cash: 100, item: null, xp: 0 };
  const st = state();
  st.daily = { last: s.today, day: s.day, streak: s.streak + 1 };
  st.xp = (st.xp || 0) + (r.xp || 0);
  if (r.item && !st.items.includes(r.item)) st.items.push(r.item);
  save();
  addCash(r.cash || 0);
  haptic.reward();
  // the old 'Daily driver' achievement (7 days in a row) still pays
  try {
    if (st.daily.streak >= 7) window.__izk?.polish?.rewards?.unlock('week');
  } catch {}
  return r;
}

export function dailyScreen() {
  const root = screenShell('Daily Reward');
  const body = root.querySelector('.fp-body');
  const render = async () => {
    let data;
    try {
      data = await dailyData();
    } catch {
      body.innerHTML = '<p class="fp-note">Could not load the rewards.</p>';
      return;
    }
    const s = dailyStatus();
    const done = s.ready ? s.day - 1 : s.day; // days already collected in this cycle
    let cells = '';
    for (const d of data.days) {
      const got = d.day <= done;
      const now = s.ready && d.day === s.day;
      const big = d.day % 7 === 0 || d.day === 30;
      cells += `<div class="fp-day${got ? ' got' : ''}${now ? ' now' : ''}${big ? ' big' : ''}"><small>Day ${d.day}</small><b>${rand(d.cash)}</b>${d.item ? `<em>${d.item}</em>` : ''}${got ? '<i>✓</i>' : ''}</div>`;
    }
    body.innerHTML = `
      <div class="fp-dhead">
        <div><b>${s.ready ? `Day ${s.day} is ready` : `Collected day ${s.day} today`}</b><small>Come back every day. Miss a whole day and you start again at day 1.${s.streak ? ` Streak: ${s.streak} day${s.streak === 1 ? '' : 's'}.` : ''}</small></div>
        ${s.ready ? `<button class="fp-btn fp-claim">${ico('gift')}Collect</button>` : '<button class="fp-btn" disabled>Come back tomorrow</button>'}
      </div>
      <div class="fp-cal">${cells}</div>`;
    body.querySelector('.fp-claim')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      const r = await claimDaily();
      if (r) toast(`+${rand(r.cash)}${r.item ? ' and ' + r.item : ''}`);
      render();
    });
    const now = body.querySelector('.fp-day.now') || body.querySelector('.fp-day:not(.got)');
    if (now) now.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  let toast = () => {};
  return {
    root,
    set toast(fn) {
      toast = fn;
    },
    enter() {
      render();
    }
  };
}
