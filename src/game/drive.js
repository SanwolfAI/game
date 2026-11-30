// What the instruments show: the gear the (automatic) box is in and the
// engine revs, worked out from road speed and throttle the same way the
// engine sound does (audio.js uses GEAR_TOP from here), so the gear digit
// on the dash changes exactly when you hear the shift.
// No THREE here: scripts/check-physics.mjs can test it in node.

// km/h at the top of each gear (1st .. 6th)
export const GEAR_TOP = [0, 22, 45, 72, 105, 145, 999];

export function gearFor(kmh, maxGear = 6) {
  const v = Math.abs(kmh);
  let g = 1;
  while (g < GEAR_TOP.length - 1 && v > GEAR_TOP[g]) g++;
  return Math.min(g, maxGear);
}

// state: { rpm, gear, odo, shift } kept per cabin. car: { idle, redline,
// gears }. sel: the selector 'D' | 'R' | 'N'. Returns state.
export function driveState(state, dt, kmh, throttle, sel, car) {
  const v = Math.abs(kmh);
  const idle = car.idle || 850;
  const top = (car.redline || 6500) * 0.86;
  const gear = gearFor(v, car.gears || 5);
  let target;
  if (sel === 'N' || v < 2) target = idle + Math.max(0, throttle) * (sel === 'N' ? 3400 : 1400);
  else {
    const lo = GEAR_TOP[gear - 1];
    const hi = Math.min(GEAR_TOP[gear], 180);
    const frac = Math.max(0, Math.min(1, (v - lo) / Math.max(hi - lo, 1)));
    target = idle + 300 + frac * (top - idle - 300) + Math.max(0, throttle) * 350;
    if (gear > (state.gear | 0) && typeof state.gear === 'number') state.shift = 0.2;
  }
  if (state.shift > 0) {
    state.shift -= dt;
    target *= 0.8;
  }
  const k = 1 - Math.exp(-dt * 9);
  state.rpm = (state.rpm || idle) + (Math.min(target, car.redline || 6500) - (state.rpm || idle)) * k;
  state.gear = gear;
  state.sel = sel;
  state.odo = (state.odo || 0) + (v / 3600) * dt; // km
  return state;
}

// The big digit: R, N, or the gear number (P-style "D" is never shown;
// at a standstill in Drive it reads 1, as an automatic in first does).
export function gearLabel(state) {
  if (state.sel === 'R') return 'R';
  if (state.sel === 'N') return 'N';
  return String(state.gear || 1);
}
