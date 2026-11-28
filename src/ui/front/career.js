// Career: the story mode (Ntombi Ebomvu - The Red Lady, and the chapters
// after it) on its own clean page. Progress is read from the story's own
// save (izk.story.v1); Play hands over to the story in the world
// (src/story/story.js, window.__izk.story): drive to the next mission's
// start, or replay a finished one.
import { screenShell, esc, ico } from './screens.js';
import { haptic } from '../polish/haptics.js';
import { MISSIONS as STORY, CHAPTERS, STORY_VERSION } from '../../story/missions.js';

function storySave() {
  try {
    const s = JSON.parse(localStorage.getItem('izk.story.v1') || 'null');
    if (s && s.v === STORY_VERSION && s.done) return s;
  } catch {}
  return { done: {} };
}

export function careerScreen({ playStory }) {
  const root = screenShell('Career');
  root.classList.add('fp-careerpage');
  const body = root.querySelector('.fp-body');
  const render = () => {
    const s = storySave();
    const next = STORY.find((m) => !s.done[m.id]) || null;
    const nDone = STORY.filter((m) => s.done[m.id]).length;
    const pct = Math.round((nDone / STORY.length) * 100);
    let html = `<div class="fp-chero">
      <div><small>Story mode</small><b>${esc(CHAPTERS[0].title)} <em>· ${esc(CHAPTERS[0].sub)}</em></b><p>${esc(CHAPTERS[0].blurb || '')}</p>
      <div class="fp-prog"><i style="width:${pct}%"></i></div><small>${nDone} of ${STORY.length} story missions done (${pct}%)</small></div>
      <button class="fp-btn big fp-cplay">${ico('play')}${next ? (nDone ? 'Continue story' : 'Start story') : 'Story finished: free drive'}</button>
    </div>`;
    for (const c of CHAPTERS) {
      const list = STORY.filter((m) => m.chapter === c.id);
      if (!list.length) continue;
      html += `<div class="fp-chap"><h3 style="--c:${c.color || '#ffcf5c'}">Chapter ${c.n}: ${esc(c.title)} <small>${esc(c.sub)}</small></h3><div class="fp-mlist">`;
      for (const m of list) {
        const done = !!s.done[m.id];
        const isNext = next && next.id === m.id;
        const st = done ? 'done' : isNext ? 'next' : 'locked';
        html += `<button class="fp-mrow ${st}" data-id="${m.id}" ${st === 'locked' ? 'disabled' : ''}>
          <span class="fp-mst">${done ? '✓' : isNext ? ico('play') : ico('lock')}</span>
          <span class="fp-mt"><b>${esc(m.title)}</b><small>${esc(m.blurb || '')}</small></span>
          <span class="fp-mgo">${done ? 'Replay' : isNext ? 'Play' : ''}</span></button>`;
      }
      html += '</div></div>';
    }
    body.innerHTML = html;
    body.querySelector('.fp-cplay').addEventListener('click', () => {
      haptic.tap();
      playStory(next ? { id: next.id, replay: false } : null);
    });
    for (const b of body.querySelectorAll('.fp-mrow:not(.locked)')) {
      b.addEventListener('click', () => {
        haptic.tap();
        const done = b.classList.contains('done');
        playStory({ id: b.dataset.id, replay: done });
      });
    }
  };
  return { root, enter: render };
}
