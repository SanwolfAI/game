# Credits: eThekwini Drive Simulator

Developer and publisher: **SANWOLF TECH**. © 2026 SANWOLF TECH.

Third-party assets used in eThekwini Drive Simulator. The full list is also in the
game: open the map and tap **Credits** (`src/ui/bigmap.js`, `#model-credits`).
Texture and plant credits: `src/assets/hd/CREDITS.txt`.

## Start-up intro (SANWOLF TECH)

| Asset | Owner / author | Licence | Used for |
|---|---|---|---|
| SANWOLF TECH gold wolf logo | SANWOLF TECH (owner's own art) | All rights reserved, used by the owner | Start-up intro, `src/assets/brand/sanwolf-wolf.webp` (+ `sanwolf-wolf-mask.webp` for the light sweep) |
| Beehive Hub gold bee | Beehive Hub (owner's company) | All rights reserved, used by the owner | Start-up intro, `src/assets/brand/beehive-bee.webp` |
| Montserrat (weight 500, subset to the intro's letters) | The Montserrat Project Authors (https://github.com/JulietaUla/Montserrat) | SIL Open Font License 1.1, `src/assets/brand/Montserrat-OFL.txt` | "SANWOLF TECH" text, `src/assets/brand/montserrat-500-sanwolf.woff2` |

## Vehicles (Sketchfab, CC BY 4.0)

| Model | Author | Source | Used for |
|---|---|---|---|
| "Low Poly Small car" | scailman | https://sketchfab.com/3d-models/low-poly-small-car-ebe7c5e98a7448b5abb2eaf0cb22b766 | The player's HD car (Polo Vivo slot) with rolling wheels, opening doors and steering wheel. Mirrored to right-hand drive, repainted, wipers added in code. `src/assets/vehicles/small-car.glb` |
| "1991 BMW 325i (E30) — Pink Slip Kings" | micorlov | https://sketchfab.com/3d-models/1991-bmw-325i-e30-pink-slip-kings-f0399f2b18394643bf57d20ba3b72a98 | Player Gusheshe (optimised) |
| "Low-Poly BMW" | Luka.Fox | https://sketchfab.com/3d-models/low-poly-bmw-8dd6a439eed349b9a4d073ca20166ac3 | Traffic |
| "Toyota HiAce 2004" | Abdelrahman Elbaqsawi | https://sketchfab.com/3d-models/toyota-hiace-2004-0b7aa3f313e5469f83d6bf03a88299d1 | Quantum taxi |

Licence: Creative Commons Attribution 4.0, http://creativecommons.org/licenses/by/4.0/.
Each model's licence file sits next to it in `src/assets/vehicles/`.

Credit line for the small car: "Low Poly Small car" by scailman, CC BY 4.0, Sketchfab.

## Police cars (AI-generated)

Police Polo and Hilux models generated with Microsoft TRELLIS.2 (MIT licence).

| Model | Made with | Licence | Used for |
|---|---|---|---|
| Police VW Polo sedan | Microsoft TRELLIS.2 (image-to-3D, https://github.com/microsoft/TRELLIS.2) from the owner's own reference renders | MIT (https://github.com/microsoft/TRELLIS.2/blob/main/LICENSE) | Police cars in traffic and at police stations. `src/assets/vehicles/police-polo.glb` |
| Police Toyota Hilux single cab with canopy | same | same | same, `src/assets/vehicles/police-hilux.glb` |

Re-baked for the game (18.8k / 26.3k triangles, 1024 colour map). The generated
lettering and badges were garbled, so "POLICE", the blue band with yellow edges
and a plain gold star badge were painted over them. The official SAPS star
emblem is a state insignia and is deliberately **not** copied.

## Golf 7 Sport (AI-generated)

Golf 7 model generated with Microsoft TRELLIS.2 (MIT licence).

| Model | Made with | Licence | Used for |
|---|---|---|---|
| Golf 7 Sport hatchback, exterior | Microsoft TRELLIS.2 (image-to-3D, https://github.com/microsoft/TRELLIS.2) from an AI-made, badge-free reference picture (no logos, no number plates) | MIT (https://github.com/microsoft/TRELLIS.2/blob/main/LICENSE) | Player car sold in the Dealer. `src/assets/vehicles/golf7.glb` |
| Golf 7 Sport dashboard, console and pedals (right-hand drive) | same, from an AI-made, badge-free cabin picture | same | Driver view of that car. `src/assets/vehicles/golf7-cabin.glb` |

Decimated and re-baked for the game (exterior 17.8k triangles, dashboard 6.6k,
one 1024 colour map each). The dashboard's own steering wheel and pillars were
cut out: the game draws its own wheel, hands, live dials, gear digit and
odometer over it. Not affiliated with or endorsed by Volkswagen; no VW logos or
badges are used.

## Car interiors (driver view)

Built in code for this game (`src/game/cockpit.js`, `src/game/cabins.js`,
`src/game/cabinKit.js`): the E30, Polo Vivo, Quantum taxi and Hilux cabins, their
live dials and displays, and the Polo's map screen. Seat cloth, carpet, rubber
mats and the plastic / leather grain are Poly Haven textures (CC0):
leather_white, dirty_carpet, rubber_tiles, poly_wool_herringbone, jersey_melange,
fabric_pattern_05 (https://polyhaven.com, CC0). Details:
`src/assets/interior/CREDITS.txt`.

Sketchfab interior models checked and **not** used (30 Nov 2026): "BMW M3 E30"
by WolfGames36 (CC BY, but its parts are named like a racing game's car files,
so it may be ripped from a game); "BMW E30" by emilisbrz (CC BY, but no
textured interior).

## Engine sounds (Freesound)

| Sound | Author | Source | Licence | Used for |
|---|---|---|---|---|
| "car, engine, start, Chevrolet Lacetti 1.4" | AlexanderChe | https://freesound.org/people/AlexanderChe/sounds/362942/ | CC0 1.0 | Petrol idle loop (Polo Vivo, traffic). `src/assets/audio/petrol_idle.*` |
| "car, driving, Chevrolet Lacetti 1.4" | AlexanderChe | https://freesound.org/people/AlexanderChe/sounds/362945/ | CC0 1.0 | Petrol driving loop (Polo Vivo, traffic). `src/assets/audio/petrol_high.*` |
| "4WD Engine & Rev.wav" (Toyota Hilux diesel) | Alex_hears_things (Alex Fitzwater) | https://freesound.org/people/Alex_hears_things/sounds/379914/ | CC0 1.0 | Diesel idle and rev loops (Quantum taxi, Hilux, SAPS van). `src/assets/audio/diesel_*.*` |
| "car-start.mp3" (BMW Z3) | Erdie | https://freesound.org/people/Erdie/sounds/21741/ | CC BY 4.0 | Gusheshe start-up and idle |
| "BMWM3_01.wav" | ikbenraar | https://freesound.org/people/ikbenraar/sounds/415276/ | CC BY 4.0 | Gusheshe driving loops |

CC0: https://creativecommons.org/publicdomain/zero/1.0/ (no attribution needed; credited anyway).
Trimmed, pitch-flattened, looped, level-matched and re-encoded by `scripts/build-car-sounds.py`
and `scripts/build-engine-sound.py`. Tyre / road noise and rain hiss are made in code (CC0, this project).

## Map data

© OpenStreetMap contributors (ODbL).

Township sections (KwaMashu K Section, Umlazi AA, Ntuzuma G ...): Statistics South Africa,
Census 2011 sub-place boundaries (via census2011.adrianfrith.com), simplified into
`src/data/sections.json` by `scripts/fetch-sections.py`. OpenStreetMap has no section data
for these townships.

Old (pre-2008) street names: eThekwini Municipality street renaming list (2007-2008),
curated in `src/world/renamedStreets.js`; an OpenStreetMap `old_name` tag always wins.
