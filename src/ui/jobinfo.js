// The running mission / job, written out in full in the pause menu.
//
// 1 Dec 2026 (owner): the driving HUD only shows a compact one-line pill
// (icon · distance · time · counters). The full instruction lives here, in
// the pause menu, and in the Story journal / Jobs level card. Written only
// when the mission or step changes, never per frame.

const CSS = `
#m-job{display:none;margin:0 0 12px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.07);border-left:4px solid #ffcf5c;text-align:left}
#m-job.on{display:block}
#m-job .mj-k{font:800 10.5px system-ui,sans-serif;letter-spacing:.6px;text-transform:uppercase;opacity:.75}
#m-job .mj-t{font:800 15px/1.25 system-ui,sans-serif;color:#fff;margin:2px 0}
#m-job .mj-x{font:500 13px/1.35 system-ui,sans-serif;color:#dfe5ea}
`;

let el = null;
let last = '';

function box() {
  if (el && el.isConnected) return el;
  const panel = typeof document !== 'undefined' && document.querySelector('#menu .panel');
  if (!panel) return null;
  if (!document.getElementById('m-job-style')) {
    const st = document.createElement('style');
    st.id = 'm-job-style';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  el = document.createElement('div');
  el.id = 'm-job';
  el.innerHTML = '<div class="mj-k"></div><div class="mj-t"></div><div class="mj-x"></div>';
  const h = panel.querySelector('h3');
  const after = h && h.nextElementSibling && h.nextElementSibling.tagName === 'P' ? h.nextElementSibling : h;
  if (after) after.after(el);
  else panel.prepend(el);
  return el;
}

// info: { kicker, title, text, color } or null (no mission running)
export function setJobInfo(info) {
  const key = info ? `${info.kicker}|${info.title}|${info.text}|${info.color}` : '';
  if (key === last) return;
  const e = box();
  if (!e) return;
  last = key;
  if (!info) {
    e.classList.remove('on');
    return;
  }
  e.children[0].textContent = info.kicker || '';
  e.children[1].textContent = info.title || '';
  e.children[2].textContent = info.text || '';
  e.style.borderLeftColor = info.color || '#ffcf5c';
  e.classList.add('on');
}
