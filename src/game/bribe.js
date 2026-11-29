// "The Bribe" (owner request, 29 Nov 2026): a small code box on the K53
// questionnaire, on the driving-school / testing-ground desk and on the
// Licence mission levels. Both codes are checked case-insensitively.
//  - QUIZ code: passes the learner's questionnaire you are writing, full marks.
//    It does not skip any driving part.
//  - ALL code: passes everything licence-related at once: learner's,
//    driving test (Code 10), PrDP and Code 14 (truck), the story's licence state and
//    every Licence mission level (so Uber, Truck and Taxi unlock).
// Change a code here and nowhere else.
export const BRIBE_QUIZ_CODE = 'Honeycomb5555';
export const BRIBE_ALL_CODE = 'Ziyanda';

export const BRIBE_OK = 'Bribe accepted. Licence in your pocket.';
export const BRIBE_NO = 'The officer wants more.';

const norm = (s) => String(s || '').trim().toLowerCase();

// 'quiz' | 'all' | null
export function bribeKind(text) {
  const t = norm(text);
  if (!t) return null;
  if (t === norm(BRIBE_ALL_CODE)) return 'all';
  if (t === norm(BRIBE_QUIZ_CODE)) return 'quiz';
  return null;
}

// the little box (HTML); the page wires the OK button / Enter key itself
export function bribeBoxHtml(act = 'bribe', attr = 'data-a') {
  return `<div class="izk-bribe"><span>The Bribe</span><input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="24" aria-label="The Bribe"><button type="button" class="pop-btn dim" ${attr}="${act}">OK</button></div>`;
}

// what the front page counts as "all licence levels passed" (store.js reads it)
export const BRIBE_FLAG = 'izk.bribe.all';
export function bribedAll() {
  try {
    return localStorage.getItem(BRIBE_FLAG) === '1';
  } catch {
    return false;
  }
}
export function setBribedAll() {
  try {
    localStorage.setItem(BRIBE_FLAG, '1');
  } catch {}
}
