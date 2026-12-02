import { CURATED_PLACES, toXZ } from '../core/geo.js';
import { SearchState } from './router.js';

const ARRIVE_RADIUS = 35;
// Rerouting (owner, 1 Dec 2026: "if I missed a turn it must make a new route
// plan"): a new route from where you are, facing where you face, when you
export const OFF_ROUTE = 25; // ... are this far (m) off the line
export const OFF_AFTER = 1.5; // ... for this long (s)
export const WRONG_ROAD_AFTER = 1.2; // ... or on a road the route doesn't use (and >10 m off it)
export const WRONG_WAY_AFTER = 2.0; // ... or drive against the route this long
export const REROUTE_COOLDOWN = 3; // s between reroutes, so it never thrashes
const SLICE_MS = 2.5; // a reroute searches at most this long per frame
const MAX_POPS = 200000; // search cap (the Durban graph has ~30 000 nodes)

// Navigation: a destination (tapped on the map or picked from the featured
// places) gets a real road route from Router; update() tracks progress along
// it, trims the line behind the car, reroutes when you leave it and exposes
// the next turn, distance to it and the distance remaining.
export class GPS {
  constructor(places = CURATED_PLACES) {
    this.places = places.map((p) => {
      const [x, z] = toXZ(p.lon, p.lat);
      return { name: p.name, kind: p.kind, x, z };
    });
    this.index = -1;
    this.dest = null;
    this.distance = 0;
    this.bearing = 0;
    this.router = null;
    this.route = null;
    this.progress = 0;
    this.seg = 0;
    // the car's spot projected on the route (the drawn line starts here)
    this.headX = 0;
    this.headZ = 0;
    this.offDist = 0;
    this.offTimer = 0;
    this.wrongRoadT = 0;
    this.wrongWayT = 0;
    this.cooldown = 0;
    this.reroutes = 0;
    this.job = null; // a reroute being searched over a few frames
    this.search = new SearchState();
    this.onReroute = null; // (gps) => void, e.g. the "Rerouting…" toast
    this.nextTurn = null;
    this.turnDist = Infinity;
    this.version = 0; // bumps whenever the route changes (map redraw)
    this.lastX = NaN;
    this.lastZ = NaN;
  }

  next() {
    this.index = (this.index + 1) % this.places.length;
    this.#setDest(this.places[this.index]);
    return this.dest;
  }

  setDestination(x, z, name = 'Map pin') {
    this.#setDest({ name, x, z });
    this.index = -1;
  }

  #setDest(d) {
    this.dest = d;
    this.route = null;
    this.job = null;
    this.needRoute = true;
    this.distance = Infinity;
    this.bearing = 0;
    this.cooldown = 0;
  }

  clear() {
    this.dest = null;
    this.index = -1;
    this.route = null;
    this.job = null;
    this.nextTurn = null;
    this.version++;
  }

  #resetTracking() {
    this.seg = 0;
    this.progress = 0;
    this.offTimer = 0;
    this.wrongRoadT = 0;
    this.wrongWayT = 0;
    const r = this.route;
    if (r) {
      this.headX = r.pts[0][0];
      this.headZ = r.pts[0][1];
    }
  }

  // First route for a new destination: computed at once (the player just
  // tapped the map), not on the per-frame path.
  #routeNow(x, z, yaw, y, road) {
    this.needRoute = false;
    this.job = null;
    if (!this.router || !this.dest) return;
    this.route = this.router.route(x, z, Math.sin(yaw), Math.cos(yaw), this.dest.x, this.dest.z, { onRoad: true, y, road });
    this.#resetTracking();
    this.version++;
  }

  // Missed a turn: search a new route from here over a few frames.
  #startReroute(x, z, yaw, y, road) {
    if (!this.router || !this.dest) return;
    this.job = this.router.begin(x, z, Math.sin(yaw), Math.cos(yaw), this.dest.x, this.dest.z, { onRoad: true, y, road, state: this.search });
    this.cooldown = REROUTE_COOLDOWN;
    this.offTimer = 0;
    this.wrongRoadT = 0;
    this.wrongWayT = 0;
    this.reroutes++;
    if (this.onReroute) this.onReroute(this);
  }

  #stepReroute() {
    const job = this.job;
    if (!this.router.step(job, SLICE_MS, MAX_POPS)) return;
    this.job = null;
    if (job.result) {
      this.route = job.result;
      this.#resetTracking();
      this.version++;
    }
  }

  // Call once per frame. y / road (the road the car stands on, if known) keep
  // a new route on the car's own level and road. Returns an arrival event once
  // when the player reaches the destination.
  update(x, z, yaw, dt = 1 / 60, y = null, road = null) {
    if (!this.dest) return null;
    if (!(dt > 0) || dt > 0.25) dt = Math.min(0.25, dt > 0 ? dt : 1 / 60);
    if (this.needRoute) this.#routeNow(x, z, yaw, y, road);
    else if (this.job) this.#stepReroute();
    if (this.cooldown > 0) this.cooldown -= dt;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = -fz;
    const rz = fx;
    // speed and travel direction from the last frame (not the nose: reversing)
    let vx = 0;
    let vz = 0;
    if (Number.isFinite(this.lastX)) {
      vx = (x - this.lastX) / dt;
      vz = (z - this.lastZ) / dt;
    }
    this.lastX = x;
    this.lastZ = z;
    const speed = Math.hypot(vx, vz);
    let tx = this.dest.x;
    let tz = this.dest.z;
    const r = this.route;
    if (r) {
      // progress: nearest point on the route near the last known segment
      // (wider window when you are off the line)
      const pts = r.pts;
      let best = this.seg;
      let bd = Infinity;
      let bt = 0;
      const wide = this.offDist > 15;
      const i0 = Math.max(0, this.seg - (wide ? 30 : 3));
      const i1 = Math.min(pts.length - 2, this.seg + (wide ? 160 : 60));
      for (let i = i0; i <= i1; i++) {
        const ax = pts[i][0];
        const az = pts[i][1];
        const dx = pts[i + 1][0] - ax;
        const dz = pts[i + 1][1] - az;
        const l2 = dx * dx + dz * dz || 1;
        let t = ((x - ax) * dx + (z - az) * dz) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
        // never jump far ahead along the line (a loop passing close by)
        if (d < bd - 0.01 && (r.cum[i] - r.cum[this.seg] < 300 || d < 4)) {
          bd = d;
          best = i;
          bt = t;
        }
      }
      this.seg = best;
      const a = pts[best];
      const b = pts[best + 1];
      this.headX = a[0] + (b[0] - a[0]) * bt;
      this.headZ = a[1] + (b[1] - a[1]) * bt;
      this.offDist = bd;
      this.progress = r.cum[best] + (r.cum[best + 1] - r.cum[best]) * bt;
      this.distance = Math.max(0, r.len - this.progress);

      if (!this.job) {
        // 1. off the line
        if (bd > OFF_ROUTE) this.offTimer += dt;
        else this.offTimer = 0;
        // 2. on a road the route doesn't use (a missed turn), or on another
        //    level of it (a bridge over the route)
        const segRoad = r.roads ? r.roads[best + 1] : null;
        if (road && segRoad && !r.roadSet.has(road) && (bd > 10 || !!road.bridge !== !!segRoad.bridge) && speed > 1) this.wrongRoadT += dt;
        else this.wrongRoadT = 0;
        // 3. driving against the route
        const sl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const along = speed > 3 ? ((b[0] - a[0]) * vx + (b[1] - a[1]) * vz) / (sl * speed) : 0;
        if (along < -0.5 && bd < OFF_ROUTE) this.wrongWayT += dt;
        else this.wrongWayT = 0;
        if (this.cooldown <= 0 && this.distance > 15 && (this.offTimer >= OFF_AFTER || this.wrongRoadT >= WRONG_ROAD_AFTER || this.wrongWayT >= WRONG_WAY_AFTER)) {
          this.#startReroute(x, z, yaw, y, road);
        }
      }
      // steer the arrow at a point ~25 m further along the route
      const ahead = this.progress + 25;
      let j = best;
      while (j < pts.length - 1 && r.cum[j] < ahead) j++;
      tx = pts[j][0];
      tz = pts[j][1];
      this.nextTurn = null;
      this.turnDist = Infinity;
      for (const t of r.turns) {
        if (t.d > this.progress + 3) {
          this.nextTurn = t;
          this.turnDist = t.d - this.progress;
          break;
        }
      }
    } else {
      this.distance = Math.hypot(this.dest.x - x, this.dest.z - z);
    }
    const dx = tx - x;
    const dz = tz - z;
    const len = Math.hypot(dx, dz) || 1;
    this.bearing = Math.atan2((dx * rx + dz * rz) / len, (dx * fx + dz * fz) / len);
    if (Math.hypot(this.dest.x - x, this.dest.z - z) < ARRIVE_RADIUS || (r && this.distance < 12 && this.offDist < OFF_ROUTE)) {
      const name = this.dest.name;
      this.clear();
      return { arrived: true, name };
    }
    return null;
  }
}

export function formatDistance(metres) {
  if (!Number.isFinite(metres)) return '--';
  if (metres < 1000) return `${Math.round(metres / 10) * 10} m`;
  return `${(metres / 1000).toFixed(1)} km`;
}
