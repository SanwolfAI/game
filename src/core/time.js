// Real-world Durban time, season and an approximate solar model.
// Durban is at 29.86°S, 31.02°E (SAST, UTC+2, no daylight saving).

import { clamp, smoothstep } from './utils.js';

const LAT = (-29.8587 * Math.PI) / 180;
const TZ_HOURS = 2;
const DAY_MS = 86400000;

export const SEASONS = {
  summer: {
    id: 'summer',
    name: 'Summer',
    months: 'Dec – Feb',
    sky: 0x8fc0e8,
    fog: 0xa8cfe6,
    sun: 0xfff2d0,
    ground: 0x4f6b3d,
    tint: 0xfff0c8,
    note: 'Hot and humid, afternoon thunderstorms'
  },
  autumn: {
    id: 'autumn',
    name: 'Autumn',
    months: 'Mar – May',
    sky: 0x9dc0d8,
    fog: 0xb7c8cf,
    sun: 0xffe6b8,
    ground: 0x53603d,
    tint: 0xf0d7a8,
    note: 'Warm days, golden light'
  },
  winter: {
    id: 'winter',
    name: 'Winter',
    months: 'Jun – Aug',
    sky: 0x9fc9e8,
    fog: 0xc3d8e6,
    sun: 0xfff4dd,
    ground: 0x4a5a3e,
    tint: 0xdfe8f2,
    note: 'Dry, clear and mild'
  },
  spring: {
    id: 'spring',
    name: 'Spring',
    months: 'Sep – Nov',
    sky: 0x92c4e4,
    fog: 0xaed2e8,
    sun: 0xfff0c9,
    ground: 0x547440,
    tint: 0xdaefc8,
    note: 'Green hills, warm sea breeze'
  }
};

export function seasonForDate(date) {
  const m = date.getMonth();
  if (m === 11 || m <= 1) return SEASONS.summer;
  if (m <= 4) return SEASONS.autumn;
  if (m <= 7) return SEASONS.winter;
  return SEASONS.spring;
}

// Current wall-clock time for Durban, independent of the device timezone.
export function durbanNow() {
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60000;
  return new Date(utc + TZ_HOURS * 3600000);
}

export function dayOfYear(date) {
  const start = Date.UTC(date.getFullYear(), 0, 0);
  return Math.floor((date.getTime() - start) / DAY_MS);
}

// Solar declination for the day (degrees).
function declination(date) {
  const n = dayOfYear(date);
  return 23.44 * Math.sin(((2 * Math.PI) / 365) * (n - 80)) * (Math.PI / 180);
}

export function sunTimes(date) {
  const dec = declination(date);
  const cosH0 = -Math.tan(LAT) * Math.tan(dec);
  const h0 = Math.acos(clamp(cosH0, -1, 1));
  const halfDay = (h0 * 180) / Math.PI / 15;
  const solarNoon = 12.1;
  return {
    sunrise: solarNoon - halfDay,
    sunset: solarNoon + halfDay,
    daylight: halfDay * 2
  };
}

// Returns the sun direction (world +Y up, +X east, -Z north) and lighting weights.
export function solarState(date) {
  const dec = declination(date);
  const hours = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  const H = ((hours - 12.1) * 15 * Math.PI) / 180;

  const sinDec = Math.sin(dec);
  const cosDec = Math.cos(dec);
  const sinLat = Math.sin(LAT);
  const cosLat = Math.cos(LAT);

  const up = sinLat * sinDec + cosLat * cosDec * Math.cos(H);
  const east = -cosDec * Math.sin(H);
  const north = cosLat * sinDec - sinLat * cosDec * Math.cos(H);
  const len = Math.hypot(east, up, north) || 1;

  const elevation = Math.asin(clamp(up / len, -1, 1));
  const dir = [east / len, up / len, -north / len];

  // 0 at night, 1 in full daylight, with a warm band around the horizon.
  const day = smoothstep(-0.08, 0.16, Math.sin(elevation));
  const golden = Math.exp(-Math.pow(elevation / 0.22, 2));
  const night = 1 - smoothstep(-0.18, 0.02, Math.sin(elevation));

  return { dir, elevation, day, golden, night, declination: dec };
}

export function formatDurbanTime(date) {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function formatDurbanDate(date) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[date.getDay()]} ${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

export function isNight(date) {
  const { sunrise, sunset } = sunTimes(date);
  const h = date.getHours() + date.getMinutes() / 60;
  return h < sunrise || h > sunset;
}

// ---------------------------------------------------------------------------
// Accelerated game clock. Day and night each last 1 h 30 min of real play
// (owner, 1 Dec 2026: "let the night be 1:30 same as day"), so a full
// 24-hour Durban day takes 3 real hours. Daylight (sunrise -> sunset) runs a
// bit faster in summer when the days are long, night a bit faster in winter
// when the nights are long; dawn and dusk sit inside those halves.
// A fresh game starts at 08:00 so play begins in daylight.
// The clock is persist-friendly: `snapshot()` returns a plain number (the
// in-game epoch ms) that can be stored and passed back as `resumeAt`.
// `scale` is a speed multiplier on top of that (the x4 / x6 ride skip).
//
// Time of day setting (pause menu): 'auto' runs the cycle; 'day', 'sunset'
// and 'night' hold the sky at one time so it never changes.
export const DAY_REAL_MIN = 90;
export const NIGHT_REAL_MIN = 90;
export const GAME_DAY_REAL_HOURS = (DAY_REAL_MIN + NIGHT_REAL_MIN) / 60;
export const GAME_TIME_SCALE = 24 / GAME_DAY_REAL_HOURS; // average speed (8x)

// game ms per real ms at this moment: daylight hours / 1.5 h by day,
// night hours / 1.5 h by night
export function cycleRate(date) {
  const { sunrise, sunset, daylight } = sunTimes(date);
  const h = date.getHours() + date.getMinutes() / 60;
  const isDay = h >= sunrise && h < sunset;
  return isDay ? (daylight * 60) / DAY_REAL_MIN : ((24 - daylight) * 60) / NIGHT_REAL_MIN;
}

export const TIME_MODES = ['auto', 'day', 'sunset', 'night'];
const MODE_KEY = 'izk.timeOfDay.v1';
// hour held by each fixed mode (sunset: a little before the sun goes down)
export function modeHour(mode, date) {
  if (mode === 'day') return 10;
  if (mode === 'night') return 22;
  if (mode === 'sunset') return sunTimes(date).sunset - 0.3;
  return null;
}

const CLOCK_KEY = 'izk.gameClock.v1';

export class GameClock {
  constructor({ startHour = 8, resumeAt = null, scale = 1, mode = null } = {}) {
    this.scale = scale;
    this.paused = false;
    let start;
    if (Number.isFinite(resumeAt)) {
      start = new Date(resumeAt);
    } else {
      start = durbanNow();
      const h = Math.floor(startHour);
      start.setHours(h, Math.round((startHour - h) * 60), 0, 0);
    }
    this.gameMs = start.getTime();
    this.lastReal = performance.now();
    this.mode = 'auto';
    this.setMode(mode || GameClock.savedMode());
  }

  // Advance by real elapsed time; call once per frame (dt-free so tab switches
  // and frame spikes are handled by wall-clock time, capped at 1 real minute).
  tick() {
    const real = performance.now();
    const elapsed = Math.min(60000, Math.max(0, real - this.lastReal));
    this.lastReal = real;
    if (!this.paused && this.mode === 'auto') this.gameMs += elapsed * cycleRate(new Date(this.gameMs)) * this.scale;
    return this.now();
  }

  now() {
    return new Date(this.gameMs);
  }

  setHour(hour) {
    const d = new Date(this.gameMs);
    const h = Math.floor(hour);
    d.setHours(h, Math.round((hour - h) * 60), 0, 0);
    this.gameMs = d.getTime();
  }

  // 'auto' | 'day' | 'sunset' | 'night'; fixed modes jump to their hour and hold
  setMode(mode) {
    if (!TIME_MODES.includes(mode)) mode = 'auto';
    this.mode = mode;
    const h = modeHour(mode, this.now());
    if (h !== null) this.setHour(h);
    try {
      localStorage.setItem(MODE_KEY, mode);
    } catch {}
    return mode;
  }

  static savedMode() {
    try {
      const m = localStorage.getItem(MODE_KEY);
      return TIME_MODES.includes(m) ? m : 'auto';
    } catch {
      return 'auto';
    }
  }

  snapshot() {
    return this.gameMs;
  }

  // localStorage helpers (silently ignored where storage is unavailable).
  save() {
    try {
      localStorage.setItem(CLOCK_KEY, JSON.stringify({ gameMs: this.gameMs, savedAt: Date.now() }));
    } catch {}
  }

  static load(opts = {}) {
    try {
      const raw = JSON.parse(localStorage.getItem(CLOCK_KEY) || 'null');
      if (raw && Number.isFinite(raw.gameMs)) return new GameClock({ ...opts, resumeAt: raw.gameMs });
    } catch {}
    return new GameClock(opts);
  }
}

// Back-compat with the function-style clock used on main (2892d63).
export function createGameClock(opts) {
  const clock = new GameClock(opts);
  return () => clock.tick();
}
