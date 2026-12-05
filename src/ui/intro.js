// SANWOLF TECH start-up intro (1 Dec 2026, owner). Classic script, runs
// before the game modules. The look and timing are all CSS (src/ui/intro.css);
// this only keeps the intro unskippable and takes it away afterwards.
// - NOT skippable (owner rule): taps, keys and the Android back button do
//   nothing while it plays (back is ignored natively via IZKNative.intro).
// - It never waits for loading and loading never waits for it: the city
//   builds underneath the whole time.
(function () {
  var root = document.documentElement;
  var el = document.getElementById('izk-intro');
  if (!el) return;
  if (!root.classList.contains('izk-intro')) {
    el.parentNode.removeChild(el); // automated test rigs: no intro
    return;
  }
  var LENGTH = 4800; // ms, matches --in-all in intro.css
  var on = true;
  window.__izkIntro = true;
  try {
    if (window.IZKNative && window.IZKNative.intro) window.IZKNative.intro(LENGTH + 300);
  } catch (e) {}
  var kinds = ['pointerdown', 'pointerup', 'pointermove', 'touchstart', 'touchmove', 'touchend', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'keydown', 'keyup', 'wheel'];
  function eat(e) {
    if (!on) return;
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  }
  var opts = { capture: true, passive: false };
  for (var i = 0; i < kinds.length; i++) window.addEventListener(kinds[i], eat, opts);
  function done() {
    if (!on) return;
    on = false;
    window.__izkIntro = false;
    for (var i = 0; i < kinds.length; i++) window.removeEventListener(kinds[i], eat, opts);
    root.classList.remove('izk-intro');
    if (el.parentNode) el.parentNode.removeChild(el);
  }
  // The CSS animation ends the picture; animationend tidies up (a busy
  // loading thread may run it a little late, but the overlay is already
  // invisible by then). The clock starts when the intro first draws, not when
  // this script runs, so the timers below never cut it short.
  el.addEventListener('animationend', function (e) {
    if (e.target === el) done();
  });
  el.addEventListener('animationstart', function (e) {
    if (e.target !== el) return;
    try {
      if (window.IZKNative && window.IZKNative.intro) window.IZKNative.intro(LENGTH + 300);
    } catch (err) {}
    setTimeout(done, LENGTH + 500);
  });
  setTimeout(done, LENGTH + 5000); // last resort if animation events never fire
})();
