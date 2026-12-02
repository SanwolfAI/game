// Road-name checks (part of `npm test`), no browser needed:
//  1. township sections: src/data/sections.json loads, KwaMashu K / Umlazi AA /
//     Ntuzuma G are found at their centres, the CBD is in no section, and the
//     badge label reads "KwaMashu · K Section";
//  2. old street names: OSM old_name + the curated eThekwini renamings give the
//     CBD's long names their old names (West Street, Smith Street, Field
//     Street, Pine Street, Victoria Embankment, Prince Alfred Street ...), and
//     a reused name elsewhere (King Dinuzulu Road in Umlazi) gets none;
//  3. junction exits: left / ahead / right by angle for T, Y, 4-way and 5-way
//     junctions, unnamed and service roads skipped, the same road left and
//     right shown once (both ways), "ahead" only when the name changes.
import fs from 'node:fs';
import { toXZ } from '../src/core/geo.js';
import { configureSections, sectionAt, sectionCount } from '../src/core/sections.js';
import { curatedOldName } from '../src/world/renamedStreets.js';
import { classifyExits, hintParts, displayName, shortName } from '../src/core/junctionExits.js';

let fails = 0;
const ok = (cond, msg) => {
  if (!cond) {
    fails++;
    console.error('  FAIL:', msg);
  }
};

// ---------- 1. sections ----------
const doc = JSON.parse(fs.readFileSync('src/data/sections.json', 'utf8'));
const n = configureSections(doc);
ok(n >= 60 && n === sectionCount(), `sections loaded (${n})`);
const find = (t, name) => doc.sections.find((s) => s.t === t && s.n === name);
for (const [t, name] of [['KwaMashu', 'K Section'], ['Umlazi', 'AA Section'], ['Ntuzuma', 'G Section'], ['Umlazi', 'V Section']]) {
  const s = find(t, name);
  ok(!!s, `${t} ${name} in sections.json`);
  if (!s) continue;
  const [x, z] = toXZ(s.c[0], s.c[1]);
  const got = sectionAt(x, z);
  ok(got && got.town === t && got.name === name, `${t} ${name} found at its centre (got ${got ? got.label : 'none'})`);
}
const k = sectionAt(...toXZ(find('KwaMashu', 'K Section').c[0], find('KwaMashu', 'K Section').c[1]));
ok(k && k.label === 'KwaMashu · K Section', `badge label "KwaMashu · K Section" (got ${k && k.label})`);
ok(sectionAt(...toXZ(31.0218, -29.8587)) === null, 'Durban CBD is in no township section');
ok(!doc.sections.some((s) => / SP$/.test(s.src) || s.n === 'SP Section'), 'no census remainder ("SP") sub-places');
ok(/Statistics South Africa/.test(doc.attribution), 'sections credit Stats SA');

// ---------- 2. old names ----------
const game = JSON.parse(fs.readFileSync('src/data/durban-game.json', 'utf8'));
const oldOf = (newName) => {
  const olds = new Set();
  for (const r of game.roads) {
    if (r.n !== newName) continue;
    olds.add(r.on || curatedOldName(r.n, r.p[0][0], r.p[0][1]));
  }
  return olds;
};
for (const [nu, old] of [
  ['Doctor Pixley Kaseme Street', 'West Street'],
  ['Anton Lembede Street', 'Smith Street'],
  ['Joe Slovo Street', 'Field Street'],
  ['Monty Naicker Road', 'Pine Street'],
  ['Margaret Mncadi Avenue', 'Victoria Embankment'],
  ['Florence Nzama Street', 'Prince Alfred Street'],
  ['Mahatma Gandhi Road', 'Point Road'],
  ['Julius Nyerere Avenue', 'Warwick Avenue'],
  ['Harry Gwala Road', 'Booth Road']
]) {
  const o = oldOf(nu);
  ok(o.size > 0 && o.has(old) && !o.has(''), `${nu}: old name ${old} on every piece (got ${[...o].join(', ') || 'none'})`);
}
ok(curatedOldName('King Dinuzulu Road', 30.87, -29.98) === '', 'King Dinuzulu Road in Umlazi is not Berea Road');
ok(curatedOldName('King Dinuzulu Road', 31.0, -29.85) === 'Berea Road', 'King Dinuzulu Road on the Berea was Berea Road');
ok(curatedOldName('Solomon Mahlangu Road', 30.9, -29.96) === '', 'Solomon Mahlangu Road (not Drive) gets no old name');
ok(displayName('Doctor Pixley Kaseme Street') === 'Dr Pixley Kaseme Street', 'Doctor -> Dr on badge and signs');
ok(shortName('Joe Slovo Street') === 'Joe Slovo St' && shortName('Margaret Mncadi Avenue') === 'Margaret Mncadi Ave', 'short names for the hint');

// ---------- 3. junction exits ----------
// heading north = (0, -1); an exit at `deg` degrees to the LEFT of straight on
const H = [0, -1];
const ex = (deg, name, extra = {}) => {
  const r = (deg * Math.PI) / 180;
  // rotate (0,-1) left by r: west is (-1,0) at 90 degrees
  return { dx: -Math.sin(r), dz: -Math.cos(r), name, old: '', cls: 'residential', ...extra };
};
const names = (l) => l.map((e) => e.name).join(',');
// T junction (you arrive on the stem): left and right only
let c = classifyExits(H[0], H[1], [ex(90, 'Joe Slovo Street', { old: 'Field Street' }), ex(-90, 'Joe Slovo Street', { old: 'Field Street' })]);
ok(names(c.left) === 'Joe Slovo Street' && names(c.right) === 'Joe Slovo Street' && !c.ahead.length, 'T: left + right');
let h = hintParts(c, 'Anton Lembede Street');
ok(h.length === 1 && h[0].dir === 'both' && h[0].old === 'Field Street', 'T: same road both ways shown once (<->) with its old name');
// T junction arriving on the bar: ahead (same road, hidden) + right
c = classifyExits(H[0], H[1], [ex(0, 'West Street'), ex(-90, 'Gardiner Street')]);
h = hintParts(c, 'West Street');
ok(names(c.ahead) === 'West Street' && names(c.right) === 'Gardiner Street', 'T from the bar: ahead + right');
ok(h.length === 1 && h[0].dir === 'right', 'ahead hidden when it keeps your road name');
// 4-way crossroads, crossing road changes name across the junction
c = classifyExits(H[0], H[1], [ex(92, 'Pine Street'), ex(-88, 'Monty Naicker Road', { old: 'Pine Street' }), ex(2, 'Dr Langalibalele Dube Street')]);
h = hintParts(c, 'Aliwal Street');
ok(h.map((p) => p.dir).join(',') === 'left,ahead,right', `4-way: left, ahead (new name), right (got ${h.map((p) => p.dir)})`);
// Y junction: two forks inside the ahead cone -> nearest straight stays ahead, the other bends
c = classifyExits(H[0], H[1], [ex(22, 'Fork Left Road'), ex(-12, 'Fork Right Road')]);
ok(names(c.ahead) === 'Fork Right Road' && names(c.left) === 'Fork Left Road', 'Y: nearest straight is ahead, the other goes left');
c = classifyExits(H[0], H[1], [ex(28, 'A Road'), ex(-28.5, 'B Road')]);
ok(c.ahead.length === 1 && c.left.length + c.right.length === 1, 'Y: symmetric fork still gives one ahead and one side');
// 5-way: two exits to the left, one ahead, one right, plus an unnamed and a named service road
c = classifyExits(H[0], H[1], [ex(45, 'Diagonal Road'), ex(100, 'Side Street'), ex(5, 'Main Road'), ex(-80, 'Right Street'), ex(-130, ''), ex(60, 'Parking Lane', { cls: 'service' })]);
ok(names(c.left) === 'Side Street,Diagonal Road' && names(c.ahead) === 'Main Road' && names(c.right) === 'Right Street', `5-way grouped (L ${names(c.left)} | A ${names(c.ahead)} | R ${names(c.right)})`);
// U-turn arm ignored
c = classifyExits(H[0], H[1], [ex(178, 'Back Road'), ex(-90, 'Cross Street')]);
ok(!c.left.length && names(c.right) === 'Cross Street', 'the arm behind you (U-turn) is skipped');
// direction maths in world terms: heading east (1,0), exit north (0,-1) is a LEFT turn
c = classifyExits(1, 0, [{ dx: 0, dz: -1, name: 'North Street' }, { dx: 0, dz: 1, name: 'South Street' }]);
ok(names(c.left) === 'North Street' && names(c.right) === 'South Street', 'heading east: north is left, south is right');

if (fails) {
  console.error(`check-names: ${fails} failure(s)`);
  process.exit(1);
}
console.log(`Names OK: ${n} township sections, old names for CBD streets, junction exits (T, Y, 4-way, 5-way)`);
