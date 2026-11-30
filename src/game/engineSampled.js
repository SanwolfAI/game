// Recorded engine sound for every car except the gusheshe (which has its own
// BMW straight-six set in engineE30.js), and for nearby traffic.
//
// 1 Dec 2026: replaces the old synth engine (sawtooth + square through a
// resonant filter) and the three always-on traffic "hum" oscillators, which
// together made a constant wavering drone the owner found unsettling.
//
// Two real recordings per engine, each flattened to one steady pitch and cut
// into a seamless loop (scripts/build-car-sounds.py), crossfaded by rpm; each
// loop's playbackRate follows rpm / its recorded rpm (same idea as the E30).
//   petrol: Chevrolet Lacetti 1.4 (4-cylinder petrol, like the Polo Vivo)
//   diesel: Toyota Hilux diesel 4x4 (Quantum taxi, Hilux, SAPS van)
// Sources and licences (all CC0): CREDITS.md, src/assets/hd/CREDITS.txt.
//
// Each file holds its loop twice in a row; we loop the middle stretch so the
// AAC encoder's lead-in padding never lands inside the loop.

const BASE = './src/assets/audio/';

export const ENGINE_SETS = {
  petrol: {
    idle: 850,
    redline: 6000,
    loops: [
      { name: 'petrol_idle', rpm: 870, sec: 2.20690625 },
      { name: 'petrol_high', rpm: 3420, sec: 2.80703125 },
    ],
  },
  diesel: {
    idle: 740,
    redline: 4200,
    loops: [
      { name: 'diesel_idle', rpm: 732, sec: 1.31146875 },
      { name: 'diesel_high', rpm: 2880, sec: 3.75 },
    ],
  },
};

// player vehicle type -> engine set (gusheshe is handled by engineE30.js)
export function engineSetFor(typeId) {
  return typeId === 'quantum' || typeId === 'hilux' || typeId === 'saps' ? 'diesel' : 'petrol';
}

function decode(audio, data) {
  // callback form: older Android WebViews have no promise-based decodeAudioData
  return new Promise((resolve, reject) => {
    const p = audio.decodeAudioData(data, resolve, reject);
    if (p && p.catch) p.catch(reject);
  });
}

function fetchDecode(audio, url) {
  return fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.arrayBuffer();
    })
    .then((buf) => decode(audio, buf));
}

let formats = null;
function pickFormats() {
  if (formats) return formats;
  let opus = false;
  try {
    opus = !!document.createElement('audio').canPlayType('audio/ogg; codecs=opus');
  } catch {
    opus = false;
  }
  formats = opus ? ['.ogg', '.m4a'] : ['.m4a', '.ogg'];
  return formats;
}

// decoded loops are shared by the player engine and traffic (one copy each)
const cache = new Map();
function loadSet(audio, setName) {
  if (cache.has(setName)) return cache.get(setName);
  const [a, b] = pickFormats();
  const p = Promise.all(
    ENGINE_SETS[setName].loops.map((l) => fetchDecode(audio, BASE + l.name + a).catch(() => fetchDecode(audio, BASE + l.name + b)))
  );
  cache.set(setName, p);
  return p;
}

// Equal-power crossfade of the two loops on a log-rpm scale.
export function twoLoopWeights(set, rpm) {
  const lo = set.loops[0].rpm;
  const hi = set.loops[1].rpm;
  const r = Math.max(lo, Math.min(hi, rpm));
  const f = Math.log(r / lo) / Math.log(hi / lo);
  return [Math.cos((f * Math.PI) / 2), Math.sin((f * Math.PI) / 2)];
}

export function sampleRate(loop, rpm) {
  return Math.max(0.45, Math.min(2.2, rpm / loop.rpm));
}

// Starts both loops of a set (silent) into `dest`; returns [{src, g}] or null.
function startLoops(audio, bufs, set, dest) {
  return bufs.map((buf, i) => {
    const src = audio.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const len = set.loops[i].sec;
    src.loopStart = len * 0.5;
    src.loopEnd = len * 1.5;
    const g = audio.createGain();
    g.gain.value = 0;
    src.connect(g).connect(dest);
    // stagger the start point so two voices of one set never play in phase
    src.start(0, len * (0.5 + Math.random() * 0.9));
    return { src, g };
  });
}

// ---- Player engine (Polo, Quantum, Hilux, SAPS) ----
export function createSampledEngine(audio, out, setName) {
  const set = ENGINE_SETS[setName];
  const bus = audio.createGain();
  bus.gain.value = 0;
  const lp = audio.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2500;
  lp.Q.value = 0.5; // no resonance: a resonant peak is what made the old synth whine
  lp.connect(bus).connect(out);
  let voices = null;
  let failed = false;
  loadSet(audio, setName)
    .then((bufs) => {
      voices = startLoops(audio, bufs, set, lp);
    })
    .catch((err) => {
      failed = true;
      console.warn('engine sound not loaded', setName, err);
    });

  const st = { rpm: set.idle, load: 0 };
  function update(dt, targetRpm, throttle, on) {
    if (!voices) return false;
    const t = audio.currentTime;
    const want = Math.min(set.redline, Math.max(set.idle * 0.9, targetRpm));
    const tau = want > st.rpm ? 0.1 : 0.25; // revs climb quicker than they fall
    st.rpm += (want - st.rpm) * Math.min(1, dt / tau);
    st.load += (throttle - st.load) * Math.min(1, dt / 0.12);
    const w = twoLoopWeights(set, st.rpm);
    for (let i = 0; i < voices.length; i++) {
      voices[i].src.playbackRate.setTargetAtTime(sampleRate(set.loops[i], st.rpm), t, 0.04);
      voices[i].g.gain.setTargetAtTime(w[i], t, 0.06);
    }
    const r = st.rpm / set.redline;
    lp.frequency.setTargetAtTime(1100 + st.load * 3800 + r * 1800, t, 0.08);
    const level = on ? 0.32 + 0.4 * st.load + 0.15 * r : 0;
    bus.gain.setTargetAtTime(level, t, on ? 0.08 : 0.25);
    return true;
  }
  return {
    update,
    setName,
    get failed() {
      return failed;
    },
  };
}

// ---- Shared road-noise loop (tyres on tar) ----
// Brown-ish noise with a slow random swell, built once at 16 kHz. Noise, not a
// tone: there is no pitch for the ear to lock onto, so it never drones.
let roadBuf = null;
function roadNoise(audio) {
  if (roadBuf) return roadBuf;
  const rate = 16000;
  const len = rate * 3;
  roadBuf = audio.createBuffer(1, len, rate);
  const d = roadBuf.getChannelData(0);
  let v = 0;
  for (let i = 0; i < len; i++) {
    v = v * 0.96 + (Math.random() * 2 - 1) * 0.2;
    d[i] = v;
  }
  let sum = 0;
  for (let i = 0; i < len; i++) sum += d[i] * d[i];
  const k = 0.3 / Math.sqrt(sum / len || 1);
  for (let i = 0; i < len; i++) d[i] *= k;
  // seamless: fade the last 0.2 s into the first
  const x = Math.floor(rate * 0.2);
  for (let i = 0; i < x; i++) {
    const f = i / x;
    d[len - x + i] = d[len - x + i] * (1 - f) + d[i] * f;
  }
  return roadBuf;
}

// ---- Traffic: tyre roll + quiet engines of the nearest cars ----
// Two engine voices (nearest two cars) share one muffling filter, plus one
// road-noise source for the player's own tyres and one for passing cars.
// Everything fades to silence when no car is within NEAR metres.
export const TRAFFIC_NEAR = 30;

export function trafficLevel(d) {
  if (!(d < TRAFFIC_NEAR)) return 0;
  const k = 1 - d / TRAFFIC_NEAR;
  return k * k;
}

export function createRoadAndTraffic(audio, out) {
  const set = ENGINE_SETS.petrol;
  // road noise: one looped source, two filtered taps (player tyres, traffic tyres)
  const noise = audio.createBufferSource();
  noise.buffer = roadNoise(audio);
  noise.loop = true;
  const lpMe = audio.createBiquadFilter();
  lpMe.type = 'lowpass';
  lpMe.frequency.value = 500;
  lpMe.Q.value = 0.4;
  const gMe = audio.createGain();
  gMe.gain.value = 0;
  const lpCars = audio.createBiquadFilter();
  lpCars.type = 'lowpass';
  lpCars.frequency.value = 700;
  lpCars.Q.value = 0.4;
  const gCars = audio.createGain();
  gCars.gain.value = 0;
  noise.connect(lpMe).connect(gMe).connect(out);
  noise.connect(lpCars).connect(gCars).connect(out);
  noise.start();

  const engLp = audio.createBiquadFilter();
  engLp.type = 'lowpass';
  engLp.frequency.value = 900; // distance muffles the top end
  engLp.Q.value = 0.4;
  engLp.connect(out);
  let cars = null; // [{loops:[{src,g},{src,g}], out: GainNode}]
  loadSet(audio, 'petrol')
    .then((bufs) => {
      cars = [];
      for (let k = 0; k < 2; k++) {
        const g = audio.createGain();
        g.gain.value = 0;
        g.connect(engLp);
        cars.push({ loops: startLoops(audio, bufs, set, g), out: g });
      }
    })
    .catch(() => {});

  let acc = 1;
  // kmh: player speed; driving: player is in a vehicle; near: [{d, v}] nearest cars
  function update(dt, kmh, driving, near) {
    const t = audio.currentTime;
    // player tyres: rises with speed, a bit brighter when fast
    const sp = Math.min(1, Math.abs(kmh) / 100);
    gMe.gain.setTargetAtTime(driving ? 0.22 * sp * sp + (Math.abs(kmh) > 3 ? 0.015 : 0) : 0, t, 0.2);
    lpMe.frequency.setTargetAtTime(380 + sp * 520, t, 0.3);
    // traffic, ~10 times a second (cheap on budget phones)
    acc += dt;
    if (acc < 0.1) return;
    acc = 0;
    let roll = 0;
    for (let k = 0; k < 2; k++) {
      const c = near && k < near.length ? near[k] : null;
      const lv = c ? trafficLevel(c.d) : 0;
      if (c) roll += lv * Math.min(1, c.v / 12);
      if (!cars) continue;
      const car = cars[k];
      const v = c ? c.v : 0;
      const rpm = v < 1 ? 870 : 1100 + Math.min(v, 22) * 95;
      const w = twoLoopWeights(set, rpm);
      for (let i = 0; i < 2; i++) {
        car.loops[i].src.playbackRate.setTargetAtTime(sampleRate(set.loops[i], rpm), t, 0.15);
        car.loops[i].g.gain.setTargetAtTime(w[i], t, 0.15);
      }
      car.out.gain.setTargetAtTime(0.16 * lv, t, 0.2);
    }
    gCars.gain.setTargetAtTime(Math.min(0.2, 0.16 * roll), t, 0.2);
  }
  return { update };
}
