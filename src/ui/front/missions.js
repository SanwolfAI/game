// Jobs (shown to the player as "Jobs" since 29 Nov 2026; the code and files
// still say missions): Licence first (it unlocks the jobs), then Job 1 Uber
// driver, Job 2 Truck driver, Job 3 Minibus taxi driver. Each has 100 levels
// read from src/data/missions/*.json; the level grid shows locked / open /
// stars. Testing Ground uses the same grid (always open).
import { screenShell, esc, ico, popup } from './screens.js';
import { haptic } from '../polish/haptics.js';
import { MISSIONS, TESTING, missionData, unlockState, levelOpen } from './data.js';
import { stars, bestLevel, rand, setStars, addCash } from './store.js';
import { bribeKind, bribeBoxHtml, setBribedAll, BRIBE_OK, BRIBE_NO } from '../../game/bribe.js';
import { objective } from './run.js';

export function missionsScreen({ go }) {
  const root = screenShell('Jobs');
  const body = root.querySelector('.fp-body');
  const render = async () => {
    body.innerHTML = '<p class="fp-note">Loading…</p>';
    const all = await Promise.all(MISSIONS.map((m) => missionData(m).catch(() => null)));
    let html = '<div class="fp-mgrid">';
    MISSIONS.forEach((m, i) => {
      const d = all[i];
      const u = d ? unlockState(d) : { open: false, missing: ['Could not load the levels'] };
      const best = bestLevel(m.id);
      const total = d ? d.levels.length : 100;
      html += `<button class="fp-mcard${u.open ? '' : ' locked'}" data-i="${i}">
        <span class="fp-mnum">${i === 0 ? 'First' : 'Job ' + i}</span>
        ${ico(m.icon, 'fp-ico big')}
        <b>${esc(m.short)}</b>
        <small>${u.open ? esc(m.blurb) : ico('lock', 'fp-ico tiny') + esc(u.missing[0])}</small>
        <span class="fp-prog"><i style="width:${(best / total) * 100}%"></i></span>
        <em>${best} / ${total} levels</em>
      </button>`;
    });
    html += '</div>';
    body.innerHTML = html;
    for (const b of body.querySelectorAll('.fp-mcard')) {
      b.addEventListener('click', () => {
        haptic.tap();
        const i = Number(b.dataset.i);
        const d = all[i];
        if (!d) return;
        const u = unlockState(d);
        if (!u.open) {
          popup(`<h3>${ico('lock')} ${esc(MISSIONS[i].short)} is locked</h3><p>To open it:</p><ul>${u.missing.map((t) => `<li>${esc(t)}</li>`).join('')}</ul><div class="fp-prow"><button class="fp-btn" data-act="ok">OK</button></div>`);
          return;
        }
        go('levels', { mission: MISSIONS[i].id });
      });
    }
  };
  return { root, enter: render };
}

export function levelsScreen({ startLevel, toast = () => {} }) {
  const root = screenShell('Levels');
  const title = root.querySelector('h2');
  const body = root.querySelector('.fp-body');
  let cur = null;
  const render = async (params) => {
    const m = [...MISSIONS, TESTING].find((x) => x.id === params.mission) || TESTING;
    cur = m;
    title.textContent = m.id === 'testing' ? 'Testing Ground' : m.short;
    body.innerHTML = '<p class="fp-note">Loading…</p>';
    let d;
    try {
      d = await missionData(m);
    } catch {
      body.innerHTML = '<p class="fp-note">Could not load the levels.</p>';
      return;
    }
    if (cur !== m) return;
    const best = bestLevel(m.id);
    let cells = '';
    for (const L of d.levels) {
      const open = levelOpen(m.id, L.n);
      const s = stars(m.id, L.n);
      cells += `<button class="fp-lv${open ? '' : ' locked'}${s ? ' won' : ''}${L.n === best + 1 ? ' next' : ''}" data-n="${L.n}" aria-label="Level ${L.n}">
        <b>${L.n}</b>${open ? `<span class="fp-st">${[1, 2, 3].map((k) => `<i class="${k <= s ? 'on' : ''}">★</i>`).join('')}</span>` : ico('lock', 'fp-ico tiny')}</button>`;
    }
    body.innerHTML = `<div class="fp-lhead"><span>${esc(m.blurb)}</span><em>${best} / ${d.levels.length} done</em></div><div class="fp-lgrid">${cells}</div>`;
    for (const b of body.querySelectorAll('.fp-lv')) {
      b.addEventListener('click', () => {
        haptic.tap();
        const n = Number(b.dataset.n);
        if (!levelOpen(m.id, n)) {
          popup(`<h3>${ico('lock')} Level ${n} is locked</h3><p>Finish level ${n - 1} first.</p><div class="fp-prow"><button class="fp-btn" data-act="ok">OK</button></div>`);
          return;
        }
        const L = d.levels.find((x) => x.n === n);
        const o = objective(m.id, L);
        const s = stars(m.id, n);
        popup(
          `<h3>${esc(m.id === 'testing' ? 'Testing Ground' : m.short)} · Level ${n}</h3>
          <p class="fp-tier">${esc(L.tier || '')}${L.skill ? ' · ' + esc(L.skill) : ''}${L.challenge ? ' · ' + esc(L.challenge) : ''}${L.cargo ? ' · ' + esc(L.cargo) : ''}</p>
          <p class="fp-obj">${esc(o.text)}</p>
          <p class="fp-stars3">★★★ under ${fmt(o.stars.three)} · ★★ under ${fmt(o.stars.two)} · ★ under ${fmt(o.stars.one)}</p>
          <p>Reward: <b>${rand((L.reward && L.reward.cash) || 0)}</b>${s ? ` · best so far ${'★'.repeat(s)}` : ''}</p>
          <p class="fp-ph">Placeholder: the real ${esc(o.real)} for this level is still to be built. For now you drive the distance in time.</p>
          <div class="fp-prow"><button class="fp-btn ghost" data-act="no">Back</button><button class="fp-btn" data-act="go">${ico('play')}Start</button></div>
          ${m.id === 'licence' ? bribeBoxHtml('bribe', 'data-act') : ''}`,
          {
            go: () => startLevel(m.id, n),
            // "The Bribe" (src/game/bribe.js): quiz code passes a questionnaire
            // level with full marks; the ALL code passes every licence
            bribe: () => {
              const inp = document.querySelector('#izk-popup .izk-bribe input');
              const kind = bribeKind(inp && inp.value);
              if (!kind) {
                toast(BRIBE_NO);
                if (inp) inp.value = '';
                return false;
              }
              if (kind === 'quiz') {
                if (L.stage !== 'quiz') {
                  toast('That code only passes a questionnaire level.');
                  return false;
                }
                const had = stars(m.id, n);
                setStars(m.id, n, 3);
                if (!had && L.reward && L.reward.cash) addCash(L.reward.cash);
              } else {
                setBribedAll();
                try {
                  window.__izk?.fares?.licence?.passAll();
                } catch {}
              }
              toast(BRIBE_OK);
              render(params);
            }
          }
        );
        const bi = document.querySelector('#izk-popup .izk-bribe input');
        if (bi) bi.addEventListener('keydown', (e) => e.key === 'Enter' && document.querySelector('#izk-popup .izk-bribe [data-act="bribe"]')?.click());
      });
    }
    const nx = body.querySelector('.fp-lv.next');
    if (nx) nx.scrollIntoView({ block: 'center' });
  };
  return { root, enter: render };
}

export function fmt(s) {
  s = Math.max(0, Math.round(s));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
