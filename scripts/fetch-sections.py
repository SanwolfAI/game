#!/usr/bin/env python3
"""Township sections (KwaMashu K, Umlazi AA, Ntuzuma G ...) for the HUD badge.

OpenStreetMap has no place nodes or boundaries for Durban's township
sections (checked Dec 2026 with Overpass: no place=* / name~"Section" in
KwaMashu, Umlazi, Ntuzuma, KwaDabeka, Inanda). The Census 2011 sub-place
boundaries from Statistics South Africa do have them, so this one-off script
reads those sub-places (via Adrian Frith's Census 2011 site, which serves the
Stats SA GIS boundaries as KML), keeps the section-type ones, simplifies the
outlines (~12 m) and writes src/data/sections.json.

  python3 scripts/fetch-sections.py

Credit: Statistics South Africa, Census 2011 (sub-place boundaries).
"""
import json, re, subprocess, sys, os, xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src/data/sections.json')
BASE = 'https://census2011.adrianfrith.com/place/'

# main place code -> (township label, rule)
# Every named sub-place is kept; "<Main> K" / "Lindelani C" style names are
# shown as "K Section", the way people (and the story) say it. Census
# remainders ("... SP") are dropped, and so are sub-places that are already
# OSM suburbs of their own (the badge shows those by their place name).
MAIN = {
    '599055': ('KwaMashu', {'Besters', 'Bridge City', 'Dalefarm', 'Duffs Road', 'Mount Moriah', 'Corovoca Township'}),
    '599163': ('Umlazi', set()),
    '599056': ('Ntuzuma', set()),
    '599113': ('KwaDabeka', set()),
    '599178': ('Folweni', set()),
    '599037': ('Inanda', {'Bhambayi', 'Lindley', 'Shembes Village'}),
}

def get(url):
    return subprocess.run(['curl', '-sS', '-m', '60', url], check=True, capture_output=True, text=True).stdout

def rdp(pts, tol):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        s, e = stack.pop()
        (x1, y1), (x2, y2) = pts[s], pts[e]
        dx, dy = x2 - x1, y2 - y1; l2 = dx * dx + dy * dy
        best, bi = 0, -1
        for i in range(s + 1, e):
            x, y = pts[i]
            if l2 == 0: d = (x - x1) ** 2 + (y - y1) ** 2
            else:
                t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / l2))
                d = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2
            if d > best: best, bi = d, i
        if best > tol * tol and bi > 0:
            keep[bi] = True; stack += [(s, bi), (bi, e)]
    return [p for p, k in zip(pts, keep) if k]

NS = '{http://www.opengis.net/kml/2.2}'
def rings(kml):
    root = ET.fromstring(kml)
    out = []
    for c in root.iter(NS + 'outerBoundaryIs'):
        txt = c.find('.//' + NS + 'coordinates').text.strip()
        out.append([tuple(map(float, t.split(',')[:2])) for t in txt.split()])
    return out

def area(r):
    return abs(sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r)))) / 2

sections = []
for code, (town, rule) in MAIN.items():
    html = get(BASE + code)
    subs = re.findall(r'href="/place/(%s\d{3})">([^<]+)' % code, html)
    for sc, name in sorted(set(subs), key=lambda s: s[1]):
        name = name.strip()
        if name.endswith(' SP') or name in rule:  # 'SP' = census remainder, not a section
            continue
        m = re.fullmatch(r'(%s|Lindelani)\s+([A-Z]{1,2})' % re.escape(town), name)
        if m:
            label, t = f'{m.group(2)} Section', m.group(1)
        else:
            label, t = name, town
        rs = rings(get(BASE + sc + '/kml'))
        if not rs:
            print('no outline', name, file=sys.stderr); continue
        polys = []
        for r in sorted(rs, key=area, reverse=True):
            s = rdp(r, 0.00012)  # ~12 m
            if len(s) >= 4 and area(r) > 1e-7:
                polys.append([[round(x, 5), round(y, 5)] for x, y in s])
        big = max(rs, key=area)
        cx = sum(p[0] for p in big) / len(big); cy = sum(p[1] for p in big) / len(big)
        sections.append({'n': label, 't': t, 'src': name, 'c': [round(cx, 5), round(cy, 5)], 'p': polys})
        print(f'{t:10s} {label:16s} ({name}) rings={len(polys)} pts={sum(map(len, polys))}')

doc = {
    'v': 1,
    'attribution': 'Section boundaries: Statistics South Africa, Census 2011 sub-places (via census2011.adrianfrith.com). OpenStreetMap has no section data for these townships.',
    'note': 'n = label shown after the township ("K Section"), t = township, src = census sub-place name, c = rough centre [lon,lat], p = outline rings [lon,lat]',
    'sections': sections,
}
with open(OUT, 'w') as f:
    json.dump(doc, f, separators=(',', ':'))
print(len(sections), 'sections ->', OUT, os.path.getsize(OUT), 'bytes')
