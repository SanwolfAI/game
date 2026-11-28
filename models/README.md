# IZK downloaded vehicle models

Place the three Sketchfab ZIP downloads in `models/import/` using these exact filenames:

- `gusheshe.zip` — 1991 BMW 325i (E30) — Pink Slip Kings
- `bmw-lowpoly.zip` — Low-Poly BMW
- `hiace.zip` — Toyota HiAce 2004

The GitHub Actions build extracts them into `src/assets/vehicles/`. Each ZIP must contain `scene.gltf`, its referenced `scene.bin`, and any referenced `textures/` files.

All three supplied models are CC BY 4.0. Keep their original `license.txt` files with the extracted assets and retain the creator/source credits in the game:

- 1991 BMW 325i E30 — micorlov: https://sketchfab.com/3d-models/1991-bmw-325i-e30-pink-slip-kings-f0399f2b18394643bf57d20ba3b72a98
- Low-Poly BMW — Luka.Fox: https://sketchfab.com/3d-models/low-poly-bmw-8dd6a439eed349b9a4d073ca20166ac3
- Toyota HiAce 2004 — Abdelrahman Elbaqsawi: https://sketchfab.com/3d-models/toyota-hiace-2004-0b7aa3f313e5469f83d6bf03a88299d1

CC BY 4.0 requires attribution. The game must make these credits accessible to players.

Also in `src/assets/vehicles/` (shipped as the original GLB, no ZIP step):

- `small-car.glb` — "Low Poly Small car" by scailman, CC BY 4.0: https://sketchfab.com/3d-models/low-poly-small-car-ebe7c5e98a7448b5abb2eaf0cb22b766 (licence in `small-car-license.txt`; see CREDITS.md)
