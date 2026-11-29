// Township streaming (data level). Keeps the township the player is in plus
// its neighbours loaded from src/data/townships/<id>.json, and drops ones that
// are far away, so a phone only holds the part of Durban around the player.
//
// OFF by default. Turn on with localStorage 'izk.stream' = '1' (or ?stream=1).
// For now it runs NEXT TO the normal loader: the full map is still built at
// boot from durban-game.json, and this only loads/unloads the per-township
// data and exposes it (window.__izkStream for testing). Building and freeing
// road/landuse meshes per township is the next step (see README "Next plan").
//
// No THREE / DOM imports, so scripts/check-split.mjs runs it in Node.

/** Nearest-centre township (the same rule scripts/build-split.mjs used to split). */
export function townshipAt(townships, x, z) {
  let best = null;
  let bd = Infinity;
  for (const t of townships) {
    const d = (t.centre.x - x) * (t.centre.x - x) + (t.centre.z - z) * (t.centre.z - z);
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return best;
}

export function streamingEnabled() {
  try {
    if (typeof location !== 'undefined' && /[?&]stream=1\b/.test(location.search || '')) return true;
    return typeof localStorage !== 'undefined' && localStorage.getItem('izk.stream') === '1';
  } catch {
    return false;
  }
}

export class TownshipStreamer {
  /**
   * @param {object} o
   * @param {(url: string) => Promise<object|null>} o.fetchJson loader (fetch in the browser, fs in tests)
   * @param {string} [o.base] data folder, default './src/data/'
   * @param {number} [o.maxLoaded] hard cap on townships held at once (oldest far ones go first)
   * @param {number} [o.keepM] a loaded township is only dropped once the player is this far past its box
   * @param {(id: string, data: object) => void} [o.onLoad]
   * @param {(id: string) => void} [o.onUnload]
   */
  constructor({ fetchJson, base = './src/data/', maxLoaded = 10, keepM = 1500, onLoad = null, onUnload = null }) {
    this.fetchJson = fetchJson;
    this.base = base;
    this.maxLoaded = maxLoaded;
    this.keepM = keepM;
    this.onLoad = onLoad;
    this.onUnload = onUnload;
    this.index = null;
    this.byId = new Map();
    this.loaded = new Map(); // id -> township data
    this.pending = new Map(); // id -> promise
    this.current = null;
    this.stats = { loads: 0, unloads: 0, failed: 0, bytes: 0 };
    this._lastCell = '';
  }

  async init() {
    const idx = await this.fetchJson(this.base + 'world/index.json');
    if (!idx || !Array.isArray(idx.townships)) throw new Error('world/index.json missing or invalid');
    this.index = idx;
    for (const t of idx.townships) this.byId.set(t.id, t);
    return this;
  }

  /** Distance (m) from a point to a township's bounding box (0 inside). */
  boxDistance(t, x, z) {
    const b = t.bbox;
    const dx = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
    const dz = z < b.minZ ? b.minZ - z : z > b.maxZ ? z - b.maxZ : 0;
    return Math.sqrt(dx * dx + dz * dz);
  }

  wanted(x, z) {
    if (!this.index) return [];
    const here = townshipAt(this.index.townships, x, z);
    if (!here) return [];
    return [here.id].concat(here.neighbours);
  }

  /** Call every frame (cheap: does nothing until the player moves ~100 m). */
  update(x, z) {
    if (!this.index) return;
    const cell = Math.floor(x / 100) + ',' + Math.floor(z / 100);
    if (cell === this._lastCell) return;
    this._lastCell = cell;
    const want = this.wanted(x, z);
    this.current = want[0] || null;
    for (const id of want) if (!this.loaded.has(id) && !this.pending.has(id)) this._load(id);
    this._unloadFar(x, z, new Set(want));
  }

  _unloadFar(x, z, want) {
    const far = [];
    for (const id of this.loaded.keys()) {
      if (want.has(id)) continue;
      const d = this.boxDistance(this.byId.get(id), x, z);
      far.push([id, d]);
    }
    far.sort((a, b) => b[1] - a[1]);
    let count = this.loaded.size;
    for (const [id, d] of far) {
      if (d > this.keepM || count > this.maxLoaded) {
        this.unload(id);
        count--;
      }
    }
  }

  _load(id) {
    const t = this.byId.get(id);
    if (!t) return null;
    const p = this.fetchJson(this.base + t.files.township)
      .then((data) => {
        this.pending.delete(id);
        if (!data) {
          this.stats.failed++;
          return null;
        }
        this.loaded.set(id, data);
        this.stats.loads++;
        this.stats.bytes += t.bytes || 0;
        if (this.onLoad) this.onLoad(id, data);
        return data;
      })
      .catch(() => {
        this.pending.delete(id);
        this.stats.failed++;
        return null;
      });
    this.pending.set(id, p);
    return p;
  }

  unload(id) {
    if (!this.loaded.has(id)) return;
    this.loaded.delete(id);
    this.stats.unloads++;
    if (this.onUnload) this.onUnload(id);
  }

  /** Resolves when every load started so far has finished. */
  settle() {
    return Promise.all([...this.pending.values()]);
  }

  /** POIs (hospital, school, fuel, taxi_rank...) in loaded townships within r metres. */
  poisNear(x, z, r, type = null) {
    const out = [];
    for (const data of this.loaded.values())
      for (const p of data.pois || []) {
        if (type && p.k !== type) continue;
        const d = Math.hypot(p.x - x, p.z - z);
        if (d <= r) out.push({ ...p, d });
      }
    out.sort((a, b) => a.d - b.d);
    return out;
  }
}
