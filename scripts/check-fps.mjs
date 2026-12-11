// Frame-rate cap check (part of `npm test`, Freeze fix 2). Runs the pacer from
// src/core/frameCap.js against simulated screen refresh ticks, no browser:
//  - 40 fps on a 60 Hz and a 120 Hz screen, 30 and 60 on 60 Hz, hold their cap
//  - gaps between drawn frames are even (no 3-tick holes at 40 on 60 Hz)
//  - after a stall (a slow frame) it does not burst frames to catch up
//  - the streamer reports the townships it holds (wanted + loaded) to main.js
import { FramePacer, FPS_DEFAULT, FPS_CHOICES } from '../src/core/frameCap.js';
import { TownshipStreamer } from '../src/world/streamer.js';
import fs from 'node:fs';
import path from 'node:path';

let fails = 0;
const ok = (cond, msg) => {
  if (!cond) {
    fails++;
    console.error('  FAIL:', msg);
  }
};

function run(cap, hz, secs = 10, stallAt = -1, stallMs = 0) {
  const p = new FramePacer(() => cap);
  const tick = 1000 / hz;
  let drawn = 0;
  let maxGap = 0;
  let last = -1;
  let burst = 0; // drawn frames closer than 0.6 of the interval after a stall
  let afterStall = false;
  let t = 0;
  while (t < secs * 1000) {
    if (stallAt >= 0 && t >= stallAt && !afterStall) {
      t += stallMs;
      afterStall = true;
    }
    if (p.shouldDraw(t)) {
      if (last >= 0) {
        const gap = t - last;
        if (gap > maxGap && !(afterStall && gap > stallMs * 0.5)) maxGap = gap;
        if (afterStall && gap < (1000 / cap) * 0.6) burst++;
      }
      drawn++;
      last = t;
    }
    t += tick;
  }
  return { fps: drawn / secs, maxGap, burst };
}

ok(FPS_DEFAULT === 40, 'default cap is 40 fps');
ok(JSON.stringify(FPS_CHOICES) === '[30,40,60]', 'choices are 30 / 40 / 60');
const r40 = run(40, 60);
ok(Math.abs(r40.fps - 40) <= 1, `40 cap on 60 Hz draws ~40 fps (got ${r40.fps})`);
ok(r40.maxGap < 34, `40 cap on 60 Hz: no gap over 2 ticks (max ${r40.maxGap.toFixed(1)} ms)`);
const r40b = run(40, 120);
ok(Math.abs(r40b.fps - 40) <= 1, `40 cap on 120 Hz draws ~40 fps (got ${r40b.fps})`);
const r30 = run(30, 60);
ok(Math.abs(r30.fps - 30) <= 1, `30 cap on 60 Hz draws ~30 fps (got ${r30.fps})`);
const r60 = run(60, 60);
ok(r60.fps >= 59, `60 cap on 60 Hz draws every tick (got ${r60.fps})`);
const rs = run(40, 60, 10, 3000, 700);
ok(rs.burst === 0, `no catch-up burst after a 700 ms stall (${rs.burst} short gaps)`);

// streamer -> held set (what main.js uses to pick road cells / landuse)
const DATA = path.resolve('src/data') + '/';
const st = new TownshipStreamer({
  base: DATA,
  fetchJson: async (u) => JSON.parse(fs.readFileSync(u, 'utf8')),
  maxLoaded: 8,
  onChange: (ids) => held.push(new Set(ids))
});
const held = [];
await st.init();
const cbd = st.byId.get('durban-cbd');
st.update(cbd.centre.x, cbd.centre.z);
ok(held.length === 1 && held[0].has('durban-cbd'), 'held set reported at once (index only, before the JSON loads)');
ok(held[0].size === 1 + cbd.neighbours.length, `held = CBD + its ${cbd.neighbours.length} neighbours (got ${held[0] ? held[0].size : 0})`);
ok(held[0].size < st.index.townships.length / 3, 'start-up holds well under a third of the map');
await st.settle();
st.update(cbd.centre.x + 1, cbd.centre.z + 1); // same cell: no new report
ok(held.length === 1, 'no report when nothing changed');

if (fails) {
  console.error(`check-fps: ${fails} failure(s)`);
  process.exit(1);
}
console.log(`check-fps: OK (40 cap: ${r40.fps} fps on 60 Hz, ${r40b.fps} on 120 Hz; 30 -> ${r30.fps}; 60 -> ${r60.fps}; start-up holds ${held[0].size} of ${st.index.townships.length} townships)`);
