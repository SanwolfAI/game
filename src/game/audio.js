import { createE30Engine, E30_IDLE, E30_REDLINE } from './engineE30.js';
import { createSampledEngine, createRoadAndTraffic, engineSetFor } from './engineSampled.js';
import { GEAR_TOP } from './drive.js';

let ctx = null;
// One output node for every sound, so Settings can set the volume (28 Nov
// 2026, front page): 'all' = everything, 'engine' = engines and road noise.
let out = null;
const readVol = (k) => {
  try {
    const v = parseFloat(localStorage.getItem(k));
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
  } catch {
    return 1;
  }
};
const vols = { all: readVol('izk-vol'), engine: readVol('izk-vol-engine') };

function context() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  out = ctx.createGain();
  out.gain.value = muted ? 0 : vols.all;
  out.connect(ctx.destination);
  return ctx;
}
const dest = (audio) => out || audio.destination;

export function getVolume(kind = 'all') {
  return vols[kind] ?? 1;
}

export function setVolume(kind, v) {
  if (!(kind in vols)) return;
  vols[kind] = Math.max(0, Math.min(1, Number(v) || 0));
  try {
    localStorage.setItem(kind === 'all' ? 'izk-vol' : 'izk-vol-engine', String(vols[kind]));
  } catch {}
  if (kind === 'all' && out) out.gain.setTargetAtTime(muted ? 0 : vols.all, ctx.currentTime, 0.05);
  if (kind === 'engine' && engine) engine.master.gain.setTargetAtTime(vols.engine, engine.audio.currentTime, 0.05);
}

export function honk() {
  const audio = context();
  if (!audio || pausedAudio) return;
  if (audio.state === 'suspended') audio.resume();
  const t = audio.currentTime;
  for (const freq of [392, 494]) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.1, t + 0.02);
    gain.gain.setValueAtTime(0.1, t + 0.28);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    osc.connect(gain).connect(dest(audio));
    osc.start(t);
    osc.stop(t + 0.44);
  }
}

// Pause: silence everything (menu open, phone locked, app in background).
let pausedAudio = false;
export function pauseAudio(on) {
  pausedAudio = on;
  if (!ctx) return;
  if (on && ctx.state === 'running') ctx.suspend();
  else if (!on && ctx.state === 'suspended') ctx.resume();
}

export function unlockAudio() {
  if (pausedAudio) return;
  const audio = context();
  if (audio && audio.state === 'suspended') audio.resume();
}

// Indicator relay click (tick on / tock off).
export function tick(on = true) {
  const audio = context();
  if (!audio || audio.state !== 'running') return;
  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'square';
  osc.frequency.value = on ? 1900 : 1400;
  gain.gain.setValueAtTime(0.06, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
  osc.connect(gain).connect(dest(audio));
  osc.start(t);
  osc.stop(t + 0.03);
}

// ---- Engine and road sound ----
// 1 Dec 2026 (owner: "there's this sound, don't know if it's the car or wind,
// but it's unsettling"): the old synth engine (sawtooth + square through a
// resonant lowpass) and three always-on traffic hum oscillators made a
// constant wavering drone whenever any car was within 60 m, even on foot.
// Now every car plays recorded engine loops (engineE30.js for the gusheshe,
// engineSampled.js for the rest), traffic is tyre noise plus quiet recorded
// engines that fade to nothing past 30 m, and there are no steady tones.
let engine = null;
let muted = false;
try {
  muted = localStorage.getItem('izk-mute') === '1';
} catch {
  muted = false;
}

// Last resort if no recording loads (offline first run, broken decoder):
// a soft, filtered engine-ish tone with no resonance, only while driving.
function makeFallback(audio, out) {
  const osc = audio.createOscillator();
  osc.type = 'sawtooth';
  const filter = audio.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 300;
  filter.Q.value = 0.5;
  const gain = audio.createGain();
  gain.gain.value = 0;
  osc.connect(filter).connect(gain).connect(out);
  osc.start();
  return { osc, filter, gain };
}

function ensureEngine() {
  if (engine) return engine;
  const audio = context();
  if (!audio || audio.state !== 'running') return null;
  const master = audio.createGain();
  master.gain.value = vols.engine;
  master.connect(dest(audio));
  // recorded BMW straight-six for the gusheshe (loads in the background)
  let e30 = null;
  try {
    e30 = createE30Engine(audio, master);
  } catch (err) {
    console.warn('E30 engine sound unavailable', err);
  }
  let road = null;
  try {
    road = createRoadAndTraffic(audio, master);
  } catch (err) {
    console.warn('road sound unavailable', err);
  }
  engine = { audio, master, e30, road, sets: {}, fallback: null, gear: 1, shift: 0 };
  return engine;
}

// the player's recorded engine for this car type (made the first time it is driven)
function sampledFor(e, setName) {
  if (!e.sets[setName]) {
    try {
      e.sets[setName] = createSampledEngine(e.audio, e.master, setName);
    } catch (err) {
      console.warn('engine sound unavailable', err);
      e.sets[setName] = { update: () => false, failed: true };
    }
  }
  return e.sets[setName];
}

export function isMuted() {
  return muted;
}

export function toggleMute() {
  muted = !muted;
  try {
    localStorage.setItem('izk-mute', muted ? '1' : '0');
  } catch {
    /* ignore */
  }
  if (out) out.gain.setTargetAtTime(muted ? 0 : vols.all, ctx.currentTime, 0.05);
  return muted;
}

// km/h per gear: shared with the dashboard gear digit (drive.js)

// kmh: player speed, throttle 0..1, running: engine on (in a vehicle),
// cars: [{d, v}] nearest traffic (distance m, speed m/s),
// typeId: the player's vehicle type ('gusheshe' gets the recorded E30 engine).
export function updateEngine(dt, kmh, throttle, running, cars, typeId) {
  const e = ensureEngine();
  if (!e) return;
  const t = e.audio.currentTime;
  const v = Math.abs(kmh);
  let g = 1;
  while (g < GEAR_TOP.length - 1 && v > GEAR_TOP[g]) g++;
  if (g !== e.gear) {
    if (g > e.gear) e.shift = 0.18; // brief dip on upshift
    e.gear = g;
  }
  if (e.shift > 0) e.shift -= dt;
  const lo = GEAR_TOP[g - 1];
  const hi = Math.min(GEAR_TOP[g], 180);
  const frac = Math.max(0, Math.min(1, (v - lo) / Math.max(hi - lo, 1)));
  // gusheshe: recorded M20-style straight-six, revs ~820 idle to 6500 redline
  let e30rpm = v < 2 ? E30_IDLE + throttle * 2600 : 1100 + frac * 4700 + throttle * 400;
  if (e.shift > 0) e30rpm *= 0.8;
  e30rpm = Math.min(E30_REDLINE, e30rpm);
  const isE30 = typeId === 'gusheshe';
  const e30On = e.e30 ? e.e30.update(dt, e30rpm, throttle, running, isE30) : false;

  // every other car: recorded petrol or diesel 4-cylinder
  const setName = engineSetFor(typeId);
  let rpm;
  if (setName === 'diesel') rpm = v < 2 ? 740 + throttle * 1900 : 950 + frac * 2900 + throttle * 300;
  else rpm = v < 2 ? 850 + throttle * 2800 : 1100 + frac * 4300 + throttle * 500;
  if (e.shift > 0) rpm *= 0.82;
  let sampledOn = false;
  for (const name in e.sets) {
    // other sets (a car you just left) fade out
    if (name !== setName || isE30 || !running) e.sets[name].update(dt, rpm, 0, false);
  }
  if (!isE30 && running) {
    const s = sampledFor(e, setName);
    sampledOn = s.update(dt, rpm, throttle, true);
  }
  // fallback tone only while driving and only if no recording is playing
  const needFallback = running && !(isE30 ? e30On : sampledOn) && (isE30 ? e.e30 && e.e30.failed : e.sets[setName] && e.sets[setName].failed);
  if (needFallback && !e.fallback) e.fallback = makeFallback(e.audio, e.master);
  if (e.fallback) {
    const f = ((isE30 ? e30rpm : rpm) / 60) * 2;
    e.fallback.osc.frequency.setTargetAtTime(f, t, 0.05);
    e.fallback.filter.frequency.setTargetAtTime(220 + throttle * 600, t, 0.08);
    e.fallback.gain.gain.setTargetAtTime(needFallback ? 0.025 + throttle * 0.035 : 0, t, 0.1);
  }
  if (e.road) e.road.update(dt, kmh, running, cars);
}

// Another driver's hooter, quieter with distance (impatient traffic).
export function honkFar(dist = 10, pitch = 1, long = false) {
  const audio = context();
  if (!audio || muted) return;
  if (audio.state === 'suspended') return;
  const vol = Math.min(0.09, 0.9 / Math.max(6, dist));
  if (vol < 0.006) return;
  const t = audio.currentTime;
  const len = long ? 0.75 : 0.32;
  const beeps = long ? 1 : 2;
  for (let b = 0; b < beeps; b++) {
    const t0 = t + b * 0.42;
    for (const freq of [370 * pitch, 466 * pitch]) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'square';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
      gain.gain.setValueAtTime(vol, t0 + len - 0.1);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
      osc.connect(gain).connect(dest(audio));
      osc.start(t0);
      osc.stop(t0 + len + 0.02);
    }
  }
}

// Crash: a low thump plus a burst of crunching noise. intensity 0..1.
const crashBufs = [];
let lastCrash = 0;
export function crashSound(intensity = 0.5, dist = 0) {
  const audio = context();
  if (!audio || muted) return;
  if (audio.state === 'suspended') return;
  const t = audio.currentTime;
  if (t - lastCrash < 0.25) return;
  lastCrash = t;
  const vol = Math.min(0.5, (0.12 + intensity * 0.38) * Math.min(1, 12 / Math.max(12, dist)));
  if (vol < 0.01) return;
  // 4 crash sounds built once at 16 kHz and reused (was a new full-rate
  // buffer for every bump: memory churn on budget phones)
  const k = Math.max(0, Math.min(3, Math.round(intensity * 3)));
  let buf = crashBufs[k];
  if (!buf) {
    const len = 0.35 + (k / 3) * 0.5;
    const rate = 16000;
    buf = crashBufs[k] = audio.createBuffer(1, Math.floor(rate * len), rate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      const f = i / d.length;
      // crunchy: random noise with clicky debris near the start
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - f, 2.2) * (Math.random() < 0.02 ? 1.6 : 1);
    }
  }
  const src = audio.createBufferSource();
  src.buffer = buf;
  const lp = audio.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1800 + intensity * 2500;
  const g = audio.createGain();
  g.gain.value = vol;
  src.connect(lp).connect(g).connect(dest(audio));
  src.start(t);
  const osc = audio.createOscillator();
  const og = audio.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(95, t);
  osc.frequency.exponentialRampToValueAtTime(38, t + 0.25);
  og.gain.setValueAtTime(vol * 1.4, t);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
  osc.connect(og).connect(dest(audio));
  osc.start(t);
  osc.stop(t + 0.32);
}

// Thunder: low rolling noise, delayed/quieter with distance (0..1 near..far).
const thunderBufs = [null, null, null];
export function thunderSound(far = 0.5) {
  const audio = context();
  if (!audio || muted || audio.state === 'suspended') return;
  const t = audio.currentTime + far * 2.5;
  // Build each thunder roll once and reuse it: making a fresh 4 s buffer on
  // every bolt stalled budget phones during storms (28 Nov 2026). Low rate:
  // thunder is all bass, so 16 kHz sounds the same at a third of the work.
  const kind = far < 0.34 ? 0 : far < 0.67 ? 1 : 2;
  let buf = thunderBufs[kind];
  if (!buf) {
    const rate = 16000;
    const len = 2.8 + (kind * 0.33 + 0.17) * 1.5;
    buf = thunderBufs[kind] = audio.createBuffer(1, Math.floor(rate * len), rate);
    const d = buf.getChannelData(0);
    let v = 0;
    for (let i = 0; i < d.length; i++) {
      const f = i / d.length;
      v = v * 0.985 + (Math.random() * 2 - 1) * 0.15; // brown-ish noise
      const env = Math.min(1, f * 18) * Math.pow(1 - f, 1.4) * (0.7 + 0.3 * Math.sin(f * 23 + Math.random()));
      d[i] = v * env * 3;
    }
  }
  const src = audio.createBufferSource();
  src.buffer = buf;
  const lp = audio.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 420 - far * 250;
  const g = audio.createGain();
  g.gain.value = 0.55 * (1 - far * 0.6);
  src.connect(lp).connect(g).connect(dest(audio));
  src.start(t);
}

let rain = null;
// Rain hiss loop, level 0..1. Only while it is actually raining (the same
// 0.03 the rain streaks use): the weather blend never reaches exactly 0, so
// before 1 Dec 2026 a faint hiss stayed on in dry weather.
export const RAIN_ON = 0.03;
export function rainGain(level) {
  return level > RAIN_ON ? Math.min(1, (level - RAIN_ON) / (1 - RAIN_ON)) * 0.16 : 0;
}
export function setRainLevel(level) {
  const audio = context();
  if (!audio || audio.state === 'suspended') return;
  if (!rain) {
    if (level <= RAIN_ON) return;
    const buf = audio.createBuffer(1, 16000 * 2, 16000); // hiss loop at 16 kHz: less to build
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.004 ? 2.5 : 1);
    const src = audio.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const bp = audio.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 0.5;
    const g = audio.createGain();
    g.gain.value = 0;
    src.connect(bp).connect(g).connect(dest(audio));
    src.start();
    rain = { g };
  }
  rain.g.gain.setTargetAtTime(muted ? 0 : rainGain(level), audio.currentTime, 0.4);
}
