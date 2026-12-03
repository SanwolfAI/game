// Traffic motion check (npm test), no browser: the same maths the AI cars and
// the taxi rides use.
//  1. a car stopping at a red robot from 50 km/h brakes progressively (jerk
//     limited), stops at the line (not metres past it) and never lurches;
//  2. pulling off on green eases onto the gas and settles at the limit;
//  3. following a car that brakes hard never closes the gap to contact;
//  4. the taxi sliding door goes out, then back, and shuts exactly;
//  5. a taxi ride (PathMover) round a 90° corner turns along a curve: its
//     heading follows the way it moves (no sideways drag) and it stops
//     exactly at the end of the route.
import { easeAccel, JERK_UP, JERK_DOWN, STOP_PREVIEW, BRAKE_COMFORT } from '../src/game/traffic.js';
import { slideOffset, HIACE_DOOR } from '../src/game/bakedParts.js';
import { PathMover } from '../src/game/taxiRide.js';

let fails = 0;
const ok = (cond, msg) => {
  if (!cond) {
    fails++;
    console.error('  FAIL:', msg);
  }
};
const DT = 1 / 60;
const ACC = 2.2;
const BRAKE = 8;

// traffic.js #drive: target speed for a stop point `stop` m ahead
const stopSpeed = (stop) => (stop < 0.4 ? 0 : Math.sqrt(2 * 3.4 * stop));

// 1. red robot: the stop line 80 m ahead, cruising at 50 km/h
{
  let v = 50 / 3.6;
  let a = 0;
  let x = 0;
  const line = 80 - 2.6; // #drive stops 2.6 m before the junction edge
  let maxDec = 0;
  let maxJerk = 0;
  let lastDec = 0;
  for (let t = 0; t < 30; t += DT) {
    const desired = Math.min(50 / 3.6, stopSpeed(line - x - v * STOP_PREVIEW));
    const urgent = v - desired > 6;
    const na = easeAccel(a, v, desired, ACC, BRAKE, urgent, DT);
    if (!urgent) maxJerk = Math.max(maxJerk, Math.abs(na - a) / DT);
    a = na;
    v += a * DT;
    if (v <= 0.02 && desired < 0.05) {
      v = 0;
      if (a < 0) a = 0;
    }
    if (v < 0) v = 0;
    x += v * DT;
    maxDec = Math.max(maxDec, -a);
    if (v > 0 && v < 1) lastDec = Math.max(lastDec, -a);
    if (v === 0 && t > 2) break;
  }
  ok(v === 0, `red robot: car did not stop (v ${v.toFixed(2)})`);
  ok(x - line < 1.2, `red robot: stopped ${(x - line).toFixed(2)} m past the stop point`);
  ok(maxDec <= BRAKE_COMFORT + 0.05, `red robot: braked at ${maxDec.toFixed(2)} m/s² (harder than comfortable)`);
  ok(x - line > -1.5, `red robot: stopped ${(line - x).toFixed(2)} m short of the stop point`);
  ok(maxJerk <= Math.max(JERK_DOWN, JERK_UP) * 6.5, `red robot: jerk ${maxJerk.toFixed(1)} m/s³`);
  ok(lastDec < 2.6, `red robot: still braking ${lastDec.toFixed(2)} m/s² in the last metre (lurch)`);
  console.log(`robot stop: ${(x - line).toFixed(2)} m from the point, max decel ${maxDec.toFixed(2)} m/s², last ${lastDec.toFixed(2)}`);
}

// 2. green: pull off from rest to 50 km/h
{
  let v = 0;
  let a = 0;
  let a01 = null;
  let tReach = null;
  let over = 0;
  for (let t = 0; t < 20; t += DT) {
    a = easeAccel(a, v, 50 / 3.6, ACC, BRAKE, false, DT);
    v += a * DT;
    if (a01 === null && t >= 0.1) a01 = a;
    if (tReach === null && v > 50 / 3.6 - 0.5) tReach = t;
    over = Math.max(over, v - 50 / 3.6);
  }
  ok(a01 <= JERK_UP * 0.15 + 1e-6, `green: jumped to ${a01.toFixed(2)} m/s² in 0.1 s`);
  ok(tReach !== null && tReach < 12, `green: took ${tReach} s to reach 50 km/h`);
  ok(over < 0.6, `green: overshot the limit by ${over.toFixed(2)} m/s`);
  console.log(`pull off: ${a01.toFixed(2)} m/s² after 0.1 s, 50 km/h after ${tReach.toFixed(1)} s`);
}

// 3. following: the car ahead brakes at 6 m/s² from 50 km/h to a stop
{
  let lv = 50 / 3.6;
  let lx = 30;
  let v = 50 / 3.6;
  let a = 0;
  let x = 0;
  let minGap = Infinity;
  for (let t = 0; t < 20; t += DT) {
    if (t > 2) lv = Math.max(0, lv - 6 * DT);
    lx += lv * DT;
    const gap = lx - x - 4.5; // bumper to bumper
    // traffic.js #drive follow rule (headway 1.6 s)
    const safe = 2.2 + v * 1.6;
    const room = gap - 2.0;
    const vFollow = room <= 0 ? 0 : Math.sqrt(lv * lv + 2 * 4.5 * room);
    let desired = 50 / 3.6;
    if (gap < safe) desired = Math.min(desired, lv + (gap - safe) * 0.6, vFollow);
    else desired = Math.min(desired, vFollow);
    if (desired < 0) desired = 0;
    const urgent = (gap < 4 + v * 0.5 && desired < v - 1) || v - desired > 6;
    a = easeAccel(a, v, desired, ACC, BRAKE, urgent, DT);
    v += a * DT;
    if (v < 0) v = 0;
    x += v * DT;
    minGap = Math.min(minGap, lx - x - 4.5);
  }
  ok(minGap > 0.5, `follow: closed to ${minGap.toFixed(2)} m behind a braking car`);
  console.log(`follow: closest ${minGap.toFixed(2)} m behind a car braking at 6 m/s²`);
}

// 4. taxi sliding door
{
  const o = [0, 0];
  slideOffset(0, HIACE_DOOR, o);
  ok(o[0] === 0 && o[1] === 0, 'door: not shut at 0');
  slideOffset(1, HIACE_DOOR, o);
  ok(Math.abs(o[0] - HIACE_DOOR.out * HIACE_DOOR.side) < 1e-9 && Math.abs(o[1] + HIACE_DOOR.back) < 1e-9, 'door: not fully open at 1');
  let prevB = 0;
  let mono = true;
  for (let k = 0; k <= 50; k++) {
    slideOffset(k / 50, HIACE_DOOR, o);
    if (o[1] > prevB + 1e-9) mono = false;
    prevB = o[1];
  }
  ok(mono, 'door: slides back and forth while opening');
}

// 5. taxi ride round a 90° corner
{
  const roads = { surfaceAt: () => ({ y: 0 }) };
  const pts = [[0, 0], [0, 60], [60, 60]];
  const cum = [0, 60, 120];
  const m = new PathMover(roads);
  m.set({ pts, cum, len: 120 });
  let maxSlip = 0;
  let maxYawRate = 0;
  let px = m.x;
  let pz = m.z;
  let py = m.yaw;
  for (let t = 0; t < 60 && !m.done; t += DT) {
    m.step(DT, m.target(13.9));
    const dx = m.x - px;
    const dz = m.z - pz;
    // sideways movement relative to the heading (lane offset easing aside)
    const slip = Math.abs(dx * Math.cos(m.yaw) - dz * Math.sin(m.yaw)) / DT;
    if (Math.hypot(dx, dz) > 1e-4) maxSlip = Math.max(maxSlip, slip);
    let dy = m.yaw - py;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    maxYawRate = Math.max(maxYawRate, Math.abs(dy) / DT);
    px = m.x;
    pz = m.z;
    py = m.yaw;
  }
  ok(m.done, 'ride: did not reach the end of the route');
  ok(maxSlip < 0.9, `ride: slides sideways at ${maxSlip.toFixed(2)} m/s round the corner`);
  ok(maxYawRate < 1.6, `ride: heading snaps (${maxYawRate.toFixed(2)} rad/s)`);
  console.log(`ride corner: max sideways ${maxSlip.toFixed(2)} m/s, max turn rate ${maxYawRate.toFixed(2)} rad/s`);
}

if (fails) {
  console.error(`check-traffic: ${fails} failure(s)`);
  process.exit(1);
}
console.log('check-traffic: OK');
