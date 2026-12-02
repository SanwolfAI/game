import { placeAt, toLonLat } from '../core/geo.js';
import { sectionAt } from '../core/sections.js';
import { displayName, shortName } from '../core/junctionExits.js';
import { formatDurbanDate, formatDurbanTime } from '../core/time.js';
import { formatDistance } from '../game/gps.js';

const KIND_LABEL = {
  city: 'City Centre',
  beach: 'Beachfront',
  landmark: 'Landmark',
  suburb: 'Suburb',
  township: 'Township',
  neighbourhood: 'Neighbourhood',
  quarter: 'Quarter',
  town: 'Town',
  village: 'Village',
  wild: 'eThekwini'
};

export class HUD {
  constructor() {
    this.placeName = document.getElementById('place-name');
    this.placeKind = document.getElementById('place-kind');
    this.coords = document.getElementById('coords');
    this.street = document.getElementById('street');
    this.clock = document.getElementById('clock');
    this.clockLabel = document.getElementById('clock-label');
    this.dateEl = document.getElementById('date');
    this.seasonEl = document.getElementById('season');
    this.speedVal = document.getElementById('speed-val');
    this.speedFill = document.getElementById('speed-fill');
    this.help = document.getElementById('help');
    this.toastEl = document.getElementById('toast');
    this.destEl = document.getElementById('dest');
    this.destName = document.getElementById('dest-name');
    this.destDistance = document.getElementById('dest-distance');
    this.destArrow = document.getElementById('dest-arrow');

    this.acc = 0;
    this.toastTimer = 0;
    this.lastPlace = null;
    this.helpHidden = false;
    this.lastSpeed = -1;
  }

  // Road badge: the new name on the main line, the old (pre-2008) name under
  // it smaller and grey. Never cut: long names wrap and get a smaller font.
  setStreet(name, road = null) {
    if (!this.street || !name) return;
    const main = displayName(road && road.newName ? road.newName : name);
    const old = road && road.newName && road.oldName ? displayName(road.oldName) : '';
    this.street.textContent = '';
    this.street.append(main);
    if (old) {
      const o = document.createElement('span');
      o.className = 'st-old';
      o.textContent = `(${old})`;
      this.street.append(o);
    }
    this.street.classList.toggle('long', main.length > 20 && main.length <= 28);
    this.street.classList.toggle('vlong', main.length > 28);
    this.street.title = old ? `${main} (${old})` : main;
  }

  // "Next: <- Joe Slovo St (Field St) ->" for the junction ahead; null hides it.
  // next = { dist, parts: [{ dir: 'left'|'ahead'|'right'|'both', name, old }] }
  setNext(next) {
    if (!this.nextEl) this.nextEl = document.getElementById('next-road');
    const el = this.nextEl;
    if (!el) return;
    const key = next ? next.parts.map((p) => p.dir + p.name + p.old).join('|') : '';
    if (key === this._nextKey) return;
    this._nextKey = key;
    if (!next) {
      el.classList.remove('show');
      el.textContent = '';
      return;
    }
    el.textContent = '';
    const span = (cls, txt) => {
      const s = document.createElement('span');
      s.className = cls;
      s.textContent = txt;
      return s;
    };
    el.append(span('nr-lbl', 'Next:'));
    next.parts.forEach((p, i) => {
      if (i) el.append(span('nr-sep', '·'));
      const pre = p.dir === 'left' ? '← ' : p.dir === 'both' ? '↔ ' : '';
      const post = p.dir === 'right' ? ' →' : p.dir === 'ahead' ? ' ↑' : '';
      if (pre) el.append(span('nr-arr', pre));
      el.append(shortName(p.name));
      if (p.old) el.append(' ', span('nr-old', `(${shortName(p.old)})`));
      if (post) el.append(span('nr-arr', post));
    });
    el.classList.add('show');
  }

  updateGear(g) {
    if (!this.gearEl) this.gearEl = document.getElementById('speed-gear');
    if (this.gearEl && this._gear !== g) {
      this._gear = g;
      this.gearEl.textContent = g;
    }
  }

  setClock(seconds) {
    const total = Math.floor(seconds) % 86400;
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    this.clock.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  updateTime(date, season, night, weather = '') {
    this.clock.textContent = formatDurbanTime(date);
    if (this.clockLabel) this.clockLabel.textContent = (night ? 'Durban · night' : 'Durban · day') + (weather ? ` · ${weather}` : '');
    if (this.dateEl) this.dateEl.textContent = formatDurbanDate(date);
    if (this.seasonEl) this.seasonEl.textContent = `${season.name} · ${season.months}`;
  }

  // Short, at the top, gone on its own: the hold grows with the length but
  // never past 4.5 s (CSS clamps it to two lines).
  toast(text, hold = 2.4) {
    if (text === this.lastToast && this.toastTimer > 0.5) return;
    this.lastToast = text;
    this.toastEl.textContent = text;
    hold = Math.min(hold, 4.5, 1.4 + text.length / 22);
    this.toastEl.classList.add('show');
    this.toastTimer = hold;
  }

  hideHelp() {
    if (this.helpHidden) return;
    this.helpHidden = true;
    this.help.classList.add('hidden');
  }

  updateDestination(gps) {
    if (!this.destEl) return;
    if (!gps.dest) {
      this.destEl.classList.remove('show');
      return;
    }
    this.destEl.classList.add('show');
    const t = gps.nextTurn;
    if (t && gps.turnDist < 300) {
      const icon = t.dir === 'left' ? '↰' : t.dir === 'right' ? '↱' : '⮌';
      const word = t.dir === 'uturn' ? 'U-turn' : `${t.sharp ? 'Sharp ' : 'Turn '}${t.dir}`;
      this.destArrow.textContent = icon;
      this.destArrow.style.transform = 'none';
      this.destArrow.classList.add('turn');
      this.destName.textContent = `${word} in ${formatDistance(gps.turnDist)}`;
      this.destDistance.textContent = `${t.name ? t.name + ' · ' : ''}${formatDistance(gps.distance)} to ${gps.dest.name}`;
    } else {
      this.destArrow.textContent = '▲';
      this.destArrow.classList.remove('turn');
      this.destArrow.style.transform = `rotate(${(gps.bearing * 180) / Math.PI}deg)`;
      this.destName.textContent = gps.dest.name;
      this.destDistance.textContent = gps.route ? `${formatDistance(gps.distance)} by road` : formatDistance(gps.distance);
    }
  }

  update(dt, vehicle) {
    this.acc += dt;
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('show');
    }
    if (this.acc < 0.08) return;
    this.acc = 0;

    const speed = Math.round(vehicle.speedKmh);
    if (speed !== this.lastSpeed) {
      this.speedVal.textContent = speed;
      this.speedFill.style.width = `${Math.min(100, (speed / 240) * 100)}%`;
      this.lastSpeed = speed;
    }

    // area line: the township section when inside one ("KwaMashu · K
    // Section"), else the place; sections are looked up twice a second
    this.secAcc = (this.secAcc || 0) + 1;
    if (this.secAcc >= 6 || this.sec === undefined) {
      this.secAcc = 0;
      this.sec = sectionAt(vehicle.x, vehicle.z);
    }
    const place = this.sec || placeAt(vehicle.x, vehicle.z);
    if (place !== this.lastPlace) {
      this.lastPlace = place;
      this.placeName.textContent = place.label || place.name;
      this.placeKind.textContent = place.label ? 'Township' : KIND_LABEL[place.kind] || 'Area';
    }

    const [lon, lat] = toLonLat(vehicle.x, vehicle.z);
    this.coords.textContent = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  }
}
