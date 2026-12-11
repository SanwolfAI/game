# eThekwini Drive Simulator

eThekwini Drive Simulator, by SANWOLF TECH, is a 3D driving game set in real Durban, built from open map data (OpenStreetMap, ODbL) and running in the browser and as an Android APK.

- Play in the browser: https://sanwolfai.github.io/game/
- Android APK (rebuilt on every push to main): https://github.com/SanwolfAI/game/releases/download/apk-latest/eThekwini-Drive.apk

New name (1 Dec 2026): the game used to be called Izinja zase Kasi (IZK). Its selling name is now **eThekwini Drive Simulator**. The APK file (`eThekwini-Drive.apk`), the download link above and the Android app id stay the same, so links and installed copies keep working. Saves are kept.

## The game

Version 1 is driving only. You drive real Durban streets, from the CBD and beachfront out to Umlazi, Pinetown, Hillcrest, KwaMashu, Inanda, Phoenix, Verulam, Umhlanga, La Mercy and south to Winklespruit. The world is generated from map data, so the APK stays small (about 16 MB).

What's in the world:

- Real roads with their names, avenue streets on urban residential streets, and the raised median island with street lights on Umgeni Road.
- Buildings from OSM footprints, hospitals (ward blocks, clinics, EMERGENCY canopies), 464 schools (named boards, learners on school days, scholar transport), 13 SAPS police stations (face-brick, razor-wire palisade, vans), spaza shops, the harbour, trains, beaches.
- Day and night, with weather that's random but follows the season.
- Traffic, pedestrians, police, and taxi ranks you can work from.

## How a game starts (latest, 19 Nov 2026)

1. **R25,000 and a house.** A new player starts with R25,000 and first picks a cheap township home: Inanda Newtown (R12,000), Ntuzuma G (R13,500), KwaMashu K Section (R17,500), Umlazi V Section (R18,000), Lamontville (R19,500), Phoenix Westham (R20,000) or Chatsworth Unit 3 (R21,000). You spawn at your front door and the rest of the money is for driving school.
2. **Driving school before any driving.** You start on foot. Every township mall has a driving school (Siyaqhuba at Midway Crossing, Phakama at KwaMnyandu, Sharp Sharp at Phoenix Plaza, Hamba Kahle at Woodview and more), plus Bho's Driving Academy on Queen Nandi Drive, KwaMashu. Learner's licence R110: the full K53 test, 64 questions in three sections (vehicle controls 8, pass 6; road signs, signals and markings 28, pass 23; rules of the road 28, pass 22), and you must pass every section (fail = write again after 2 game days). Lessons R300 in the K53 yard, driving test R450 at the nearest testing ground (Umbilo Motor Licensing or Amanzimtoti). Fail and you come back after 2 game days. PrDP R250 for taxi work.
3. **Driver's seat only for lessons and tests.** The camera locks to the inside view: a proper car interior (dash, console, gear lever, doors, seats, roof) with rear-view and wing mirrors. Drag a mirror to aim it, double-tap to reset.
4. **You can buy a car without a licence, but you can't drive it** until you pass.
5. **Work for a boss, then be the boss.** Drive a boss's Quantum with a daily target of R700 to R1,000; anything above it is yours. Save for your own Quantum (R150,000 plus R30,000 association fee), become an owner, then grow a fleet (R220,000 per taxi, up to 20) with drivers paid every evening.

On foot (20 Nov): a left-thumb joystick (light push walks, full push jogs), a RUN button to sprint with a stamina bar, and one ACTION button that changes with what is nearby (Enter car, Start lesson, Talk, Pay, Board taxi). The steering wheel and pedals only show in a car. Popups sit on top, pause your controls while open, and their buttons are big enough to tap.

Other recent changes: traffic cars' wheels roll, all cars have mirrors, the K53 yard sits on a flat pad.

## Still to come

In progress now:

- **Real people.** Replacing the round-face pedestrians and player with real human models (Quaternius, CC0) that walk, idle, run and wave, with skin tones from Durban's mix and random clothes.
- **Real traffic driving.** Cars steer through turns instead of sliding sideways; they overtake you if you stop with hazards or an indicator on, and rear-end you if you don't. Crashes call the cops.
- **Damage and the mechanic.** Dents build up, a damaged car loses speed and power, and a mechanic fixes it for a fee.
- **Hit-and-run and your record.** Drive off from an accident and the cops keep searching until they find you; when they catch you, every past fault counts toward the fine and licence points, and too many points suspends your licence.

Next, in order:

1. **Start page:** username, boy or girl, pick a character, a Houses tab (buy and see your homes), a Garage tab (your cars, paint, rims, lowering, engine), then Start.
2. **Jobs without a licence** to pay for driving school: car guard at the malls, car wash at the ranks, taxi rank marshal, street vendor at the robots.
3. Garages (canopy, pumps, shop, attendants, brand colours without logos) and malls (Gateway, Pavilion, Musgrave).
4. Road taxis that follow the same routes as their rank.
5. The south extension to Umzinto and Malangeni.
6. Hospital hero builds (Addington, then KZN Children's), notable buildings with balconies (City Hall, Greyville, ICC, Suncoast, beachfront hotels).
7. Car sounds, and car unlocks paid from the wallet.
8. Sibhudu Cave with the Tongaat map extension.

Version 2 adds on-foot careers (nurse, doctor, security, cop), health and hunger.

## Next plan

The plan, in order. **After each finished step, update its status and % here.**

Status: ✅ Done · 🟡 In progress · ⬜ Not started

| # | Step | Status |
|---|------|--------|
| 1 | **HD small player car.** Low Poly Small car by scailman (CC BY 4.0) as the HD player car (in the Polo Vivo slot): opening doors, rolling and steering wheels, turning steering wheel, rain wipers, own interior. Merged (PR #25); not yet phone-tested. Next: move these parts onto a better-looking car (BMW E30). | ✅ Done 100% (looks upgrade next) |
| 2 | **JSON data split.** The map split into 58 small township files plus places, cars, missions and daily-reward files, so phones can load only what is nearby. Files and loader are in. Merged (PR #24). Since Freeze fix 2 (row 21) streaming is ON by default (`?stream=0` turns it off): road and landuse meshes are added and freed per township. Still to do: build the other map parts (blocks, detail, props) per township instead of at start. | 🟡 In progress 75% |
| 3 | **Front page.** One screen at a time: garage with your car, Career (opens its own clean story-mode page), Jobs, Testing Ground, Dealer (buy cars), Tune (only here), Daily Reward, Settings. Merged (PR #26). Since the freeze fix: one plain loading screen builds the city once, then the front page; Play / Career / a level start straight away; the pause menu has a big Home button. | 🟡 In progress 90% |
| 4 | **Jobs** (was "Missions"). Licence first (it locks the rest; Truck needs Code 14, a separate truck test), then Job 1 Uber driver, Job 2 Truck driver, Job 3 Minibus taxi driver, 100 levels each; Testing Ground with 100 levels; daily rewards. Level data in `src/data/missions/` and `src/data/rewards/`. Merged with the front page: job menus, locks, level grids with stars, rewards and the 30-day daily reward work; every level is still a placeholder ("drive this distance in time"), the real quiz / yard / Uber / truck / taxi / cone logic is still to do. | 🟡 In progress 30% (draft PR) |
| 5 | **Controls.** Bigger steering wheel by default, resize and drag the controls, choose wheel / buttons / tilt, all saved on the phone. Done in the front-page draft PR (Settings > Controls > Edit layout); not yet tested on a phone. | 🟡 In progress 80% (draft PR) |
| 6 | **Performance / freeze fix** (8 fps and whole-phone freeze on the Hisense E32 Pro, 29 Nov 2026). One WebGL context for the whole app (the front-page garage no longer makes a second one with antialiasing), nothing drawn behind menus, city built once at start, lower drawing resolution on budget / PowerVR phones, no blur / heavy shadows in menus and HUD, CPU copies of big city meshes freed after upload, free starter car, Career and Licence playable from the start. Draft PR; measured in a headless browser only, **not yet tested on a phone**. | 🟡 In progress 70% (draft PR, needs phone test) |
| 7 | **Other backlog.** Mall interiors, houses for Umlazi, Chatsworth, Clermont, Lamontville and Wentworth, fence collision, Durban North wall texture, credits screen (car sounds: see step 11). | ⬜ Not started 0% |
| 8 | **Full debug pass** (29 Nov 2026). Tested the live web build in a headless phone-sized browser: every front-page button, Jobs and Licence levels, Testing Ground, Dealer, Tune, Daily Reward, Settings, the pause menu and Home, the driving school desk and The Bribe. Fixed: popups stacking on top of each other (school desk, house picker, pause menu), a house picker with no way out, the front-page garage drawing two cars at once and looking blocky, the picture too soft on PowerVR phones, cars sinking into bridges and raised roads, and slow frames in townships and the driver view (city-wide fences, barriers and ground split into map tiles; lighter mirrors and no FXAA pass on PowerVR). Draft PR; **not yet tested on a phone**. | 🟡 In progress 70% (draft PR, needs phone test) |
| 9 | **Car interiors (per car)** (30 Nov 2026). Each car has its own driver-view cabin with live gauges (speed, revs, a big gear digit; fuel is shown but stays still, the game has no fuel use yet): BMW E30 gusheshe with amber-lit dials, a live amber display and check cloth seats; Polo Vivo modern cabin with blue-lit dials, a centre display with the gear and a touchscreen showing the live map and your GPS route; Quantum taxi cab (route card, coin tray, dash mat, air freshener); Hilux bakkie (hard grey plastics, rubber mats, 4x4 lever; the SAPS van uses it too). Right-hand drive, built in code with Poly Haven photo textures (CC0); no Sketchfab interior model was good and legal enough yet. Each cabin is about 11-12k triangles and 12-15 draw calls; the outside car and its see-through glass are no longer drawn in the driver view. Driver view fix (30 Nov, owner: "you can't even see a tiny bit of the front of the car"): every car now shows a strip of its own glossy bonnet over the dash (a fake sky reflection, no extra render pass): long red bonnet on the E30, short sloping one on the Polo, the Quantum's flat nose and wiper cowl, the Hilux's long flat bonnet. The cluster hoods sit lower, the camera looks less far down (horizon a little above the middle, dash top about 62-67% down the screen), thinner A-pillars, binnacle hoods with side cheeks and shaded dashes, glowing amber/white dials on the Quantum and Hilux, and a small damped head sway when you accelerate, brake or corner. Same draw calls and about the same triangles as before. Closer, sim-style driver view and adjustable seat (30 Nov, owner: "it's like I'm far from the windscreen ... not like any other games"): the default eye now sits right behind the wheel like Real Driving Sim / Car Parking Multiplayer (6-15 cm closer to the windscreen per car, a little lower, top of the wheel rim and the gauges at the bottom edge, dash top about 2/3 down, field of view 65° instead of 72-78°). A seat icon in the ☰ drawer (driver view only) or Settings > Seat position opens a small strip at the top: seat forward/back and up/down (a few cm each way, never into the wheel, dash or roof) and view width 55-75°, saved per car on the phone, with Reset. Only the camera moves; the world holds still while it is open. Checked in a headless browser only, **not yet tested on a phone**. | 🟡 In progress 85% (needs phone test) |
| 10 | **Police cars (AI models)** (30 Nov 2026). The SAPS cops in traffic now drive a police VW Polo sedan or a Toyota Hilux with canopy (made with Microsoft TRELLIS.2, MIT; clean painted "POLICE" lettering, blue band with yellow edges, plain gold star, not the official SAPS emblem). About a third patrol with the blue light bar flashing. Parked at police stations too. Only the nearest 2 (budget / PowerVR phones) or 4 draw the full model. Cops obey robots, never stop in a live lane, and now and then pull a car over: both move fully onto the left shoulder first, one pull-over at a time. Static wheels; checked in a headless browser only, **not yet tested on a phone**. | 🟡 In progress 80% (needs phone test) |
| 11 | **Natural engine and road sound** (1 Dec 2026, owner: "there's this sound, don't know if it's the car or wind, but it's unsettling"). The unsettling sound was the old made-up engine: three always-on traffic "hum" tones (plain buzzing notes that drifted against each other, so they wavered like wind) that played whenever any car was within 60 m, even when you were walking, plus a buzzy synth engine with a ringing filter for every car except the gusheshe. Now: the Polo plays a real 1.4 petrol 4-cylinder recording (Chevrolet Lacetti 1.4), the Quantum taxi, Hilux and SAPS van play a real Toyota Hilux diesel recording, both rising in pitch and loudness with the revs like the gusheshe's BMW sound; passing cars are soft tyre noise plus a quiet recorded engine that fades to silence past 30 m; your own tyres hiss a little with speed; no steady tones anywhere. Rain hiss now plays only while it is really raining (it used to stay on faintly in dry weather); thunder kept. Settings: Sound on/off, Sound volume, Engine volume (in the small in-game Settings too). Sounds are CC0 (public domain) from Freesound, under 50 KB each. Checked in a headless browser only (silent on foot with no cars near, silent past 30 m, silent after getting out, no hiss in dry weather), **not yet listened to on a phone**. Not done: no city or wind background (silence sounds more natural than a fake one), the Polo and Quantum use the closest free recordings (a Lacetti and a Hilux), not their own engines. | 🟡 In progress 80% (needs phone listen) |
| 12 | **Night headlights, street lights, cat's eyes, day/night and cabin daylight** (1 Dec 2026). Owner: "the headlights make me not see oncoming cars ... dim and bright light up the same distance and width", "street lights are not shining enough", "why is there never sun in the game, it's always dark". Headlights: one button by the indicators cycles **Off → Dim → Bright** (green dipped icon / blue high-beam icon on the button and next to the speed). Dim = warm, short (~45 m), aimed down and a little left with a cut-off on the right so oncoming drivers are not blinded (SA keeps left); Bright = cooler, narrow and long (~130 m). The road light is softer so it no longer washes out the scene. Other cars' headlights now show as bright points with a soft halo, tail lights red. Street lights: bigger, brighter warm pools on the road and bigger lamp glows. Cat's eyes on main roads (white centre / lane lines, red left edge, yellow right edge of one-way roads) that shine back only when your headlights hit them, further on bright lights. Day/night: 1 h 30 min of real play for the day and 1 h 30 min for the night (was 4 real hours per game day with ~10 dark hours); Settings has **Time of day**: Auto (day/night), Always day, Sunset, Night. Cabin: the dash, seats and wheel are lit by daylight (and the sun on the faces turned to it); at night only the dials glow. No new lights, shadows or render passes (+1 draw call for the cat's eyes). Thunder in storms checked. Checked in a headless browser only, **not yet tested on a phone**. | 🟡 In progress 80% (needs phone test) |
| 13 | **SANWOLF TECH start-up intro** (1 Dec 2026). Every start now opens with a 3.5 s company intro, like the Unity / Gameloft logos: the owner's gold low-poly SANWOLF TECH wolf fades and scales in with a gold light sweep, "SANWOLF TECH" rises in letter by letter (real text, Montserrat with a champagne-to-amber gold gradient, sharp at any size), then the Beehive Hub bee flies in on a short curve and lands on the O, hold, fade out. Not skippable (owner rule): taps, keys and the Android back button do nothing while it plays. It is only a layer over the screen: the city keeps loading underneath, so it adds no load time; if loading takes longer you go straight to the usual loading screen, otherwise to the front page. Only transform/opacity animations (no repaints), about 145 KB of art and font. Reduced-motion phones get a plain fade of the same length. The Android icon label is back to "eThekwini Drive" (the full name was cut off under the icon); the game is still called eThekwini Drive Simulator everywhere else. Checked in a headless browser only, **not yet seen on a phone**. | ✅ Done 100% (needs phone look) |
| 14 | **Compact mission HUD** (1 Dec 2026, owner: the mission card in the top middle was too long and covered the road). While driving, a Story mission or a Job now shows only a small one-line pill under the top bar: the mission icon, distance left and time left (both counting down), and the mission's counters the same compact way (bumps 1/3, crashes, spins, ring 2/5, max speed...). About 40% of the old card's width; the time turns red under 1:00 and bumps / crashes turn red at the last one allowed. No long white sentence on the driving HUD: the full instruction shows once for 4 s under the pill when a step starts (hidden behind any popup, never together with a chat line), and stays readable in the pause menu (new "current job" box) and the Story journal ("Now: ..."). Jobs show it on the level card before you start. The pill only rewrites text that changed, so it costs nothing per frame. The GPS turn banner is unchanged. Checked in a headless browser at 1600x720 and 800x360, chase and driver view, **not yet seen on a phone**. | ✅ Done 100% (needs phone look) |
| 15 | **Accurate GPS line + auto reroute** (1 Dec 2026, owner: "fix the map GPS line please, to be accurate, and if I missed a turn it must make a new route plan"). The blue line on the minimap, the big map and the Polo's dash screen now follows every bend of the real roads, from the car's own spot on its road to the road spot closest to the pin (a short dashed line shows the last bit off the road). Before, the line started and ended at the nearest junction and drew straight lines across blocks from the car and to the pin, and about 650 side streets that touch their main road without a shared OpenStreetMap point could not be routed into at all (long detours or straight lines through houses). The route planner now joins those streets (only at the same height, so a bridge never joins the road under it), keeps one-way streets the right way, and starts on the road and level you are actually driving. Missed a turn, drove onto a road the route doesn't use, went more than 25 m off the line for 1.5 s, or drove the wrong way for 2 s: a "Rerouting…" message shows and a new route is planned from where you are and the way you face (at most once every 3 s). The line is trimmed behind the car as you drive. The new route is searched over a few frames (at most ~2.5 ms a frame) and the road graph is built once while the city loads. `npm test` checks routes between Durban spots stay on the roads and that a missed turn and a wrong-way drive both reroute (scripts/check-route.mjs). No voice turn-by-turn yet. Checked in a headless browser only, **not yet tested on a phone**. | 🟡 In progress 90% (needs phone test) |
| 16 | **Road names: township sections, old street names, junction name signs** (1 Dec 2026, Sandile: "Durban CBD names are long"). The road badge never cuts a name any more: long names wrap to 2-3 lines and shrink a little, and the old (pre-2008) name shows under the new one in grey, e.g. **Dr Pixley Kaseme Street (West Street)** (OSM `old_name` first, then a curated list of the eThekwini renamings, limited by area so a reused name elsewhere gets none). In townships the badge adds the section, e.g. **KwaMashu · K Section** (85 sections in Umlazi, KwaDabeka, KwaMashu, Inanda, Ntuzuma, Folweni and Lindelani, from Statistics South Africa Census 2011 sub-places, since OpenStreetMap has none). A small **Next:** hint under the minimap names the roads at the junction ahead within 100 m with left / ahead / right arrows. Green SA-style street name blades on poles at junction corners, just before the stop line, with the old name in brackets (2 draw calls in total, one shared text atlas, only near poles drawn, fade in, no pop). `npm test` checks sections, old names and junction left/ahead/right (scripts/check-names.mjs). Census sub-place names do not always match what people call a place (e.g. Ma's house sits in the census sub-place 'Emlandweni', not K Section; left as the census has it). Checked in a headless browser only, **not yet tested on a phone**. | 🟡 In progress 90% (needs phone test) |
| 17 | **Sharper picture + auto resolution** (2 Dec 2026, owner on the Hisense E32 Pro: "the whole game is too fuzzy/blurry"). Cause: since the freeze fix, budget / PowerVR phones drew the 3D view at 1 pixel per screen point, so on the Hisense's 2x screen (1600x720) the game drew an 800x360 picture and the phone stretched it to fill the screen (and could drop it to 0.6x when slow). Now budget phones draw up to the full screen resolution: the PowerVR starts at 1.7x (1360x612, 85% of native) and climbs to native 2x (1600x720) when there is room. **Dynamic resolution**: if the frame rate stays under ~28 fps for 3 s the picture steps down a little (5% at a time, to 80% of native at most); above ~36 fps it steps back up. It only goes lower (to 67%) after every cheaper saving (draw distance, people, traffic, grass, trees, mirrors) is used up. New **Settings > Picture: Sharp / Balanced / Fast** (front page and the small in-game Settings; default Balanced): Sharp = always native, never lowered; Balanced = native with the auto steps above; Fast = 75% of native, down to 50% (the old look) at worst. Saved under its own key (`izk.picture.v1`), no old save key changed. PowerVR: 4x texture filtering (anisotropic) on roads and ground instead of the GPU max, still no extra full-screen pass. Checked in a headless browser posing as the PowerVR GE8322 at 800x360 on a 2x screen, **not yet tested on a phone**. | 🟡 In progress 90% (needs phone test) |
| 18 | **No more flicking cop cars or popping traffic** (2 Dec 2026, owner: "the cop cars keep glitching, turning to the new model then back to the boxed cop car" and "at almost every robot cars appear and disappear again and again"). Cause 1: only the nearest 2 (budget / PowerVR phones) or 4 cops got the real police Polo / Hilux model; every other cop, and any cop that dropped out of that nearest few, was drawn as the old code-made box van, so cops swapped back and forth. Now every cop and every parked police car draws the real model: the nearest few at full detail, the rest as a lighter copy made from the same model file at load time (same texture, about a fifth of the triangles), and the nearest few are sticky so they don't trade places every frame. The police models load on the loading screen; the box van is only used if the model files fail to load. Cause 2: to keep 60 fps the game skips drawing a share of far traffic, cut at a fixed 110 m line, and that share goes up and down every few seconds with the frame rate, so cars queued at robots kept vanishing and coming back. Now a car only joins or leaves that share out of the camera view (past 200 m to hide, back inside 170 m or always inside 130 m), and cars respawn only out of view, at least 150 m away and never in a queue at a robot (also wrecks and stuck cops). Same draw calls as before. `npm test` runs `check-police`. Checked in a headless browser only, **not yet tested on a phone**. | 🟡 In progress 90% (needs phone test) |
| 19 | **Traffic: spinning wheels, smooth turns, auto lights, taxi doors** (3 Dec 2026). Traffic speeds up and brakes smoothly (no instant stops; it still brakes hard at once when closing on a car or a stopped queue close ahead, so queues don't pile up) and shows red **brake lights** when braking or held at a stop. Traffic switches its **headlights on by itself** at dusk, at night and in heavy rain. Cars far away (over 230 m) think every other frame to save time on budget phones. Hailed taxi rides take rounder paths through corners. The Quantum taxi (HiAce model) now has **wheels that spin and steer**, cut out of the model when it loads (the model file is not changed). **Sliding taxi door**: traffic taxis open it at taxi stops and ranks; a hailed taxi opens it when it pulls up for you, shuts it once you're in, opens it again at the drop-off and shuts it before it drives away; your own Quantum opens it when passengers get on or off. The **police Polo and Hilux** (nearest few, full model) now roll and steer their wheels too, cut from the same model at load; far cops and the police model files are unchanged. `npm test` runs `check-traffic`. Checked in a headless browser only, **not yet tested on a phone**. | 🟡 In progress 90% (needs phone test) |
| 20 | **Golf 7 with AI-made dashboard** (2 Dec 2026). A new player car, the **Golf 7 Sport** hot hatch, in the Dealer for R2 500 (like the other mid cars; not free, not in traffic). Exterior and the right-hand-drive dashboard were made with Microsoft TRELLIS.2 (MIT) from AI-made, badge-free pictures (no VW logos, no number plates), then cut down and re-baked: body 17.8k triangles with a separate tinted glass and four wheels that roll and steer, 4.26 m long; Tune recolours only the paint (a mask in the texture, so lights, grille and trim keep their colour). Driver view: the generated dash, console and pedals, with the game's own live speed/rev needles, gear digit and odometer, flat-bottomed sport wheel and hands, tartan seats and a glossy bonnet strip; seat adjust works as on the other cars. Both files together about 0.65 MB, one 1024 texture each, 6 draw calls outside and the usual cabin count inside. No other car, model or light was changed. Checked in a headless browser only, **not yet tested on a phone**. | 🟡 In progress 90% (needs phone test) |
| 21 | **Freeze fix 2** (12 Dec 2026, owner: phone screen freezes, only power and volume work). Frame-rate cap, default **40 fps** (Settings > Frame rate 30 / 40 / 60); nothing is drawn while paused, on the front page, on the big map or with the app in the background, so the GPU rests. Map streaming on by default (row 2). **Safe mode** (Settings > Safe mode Auto / On / Off, default Auto): when frames get slow it lowers resolution, draw distance, traffic, people, grass and shadows and shows "Safe mode on". `npm test` runs `check-fps`. Uber job untouched. Checked in a headless browser only, **not yet tested on a phone**. | 🟡 In progress 85% (needs phone test) |
| 22 | **Career: taxi driver story job** (12 Dec 2026). A new Story / Career mission **3.5 "Full Load"**, added after the last Sizwe mission (Wash & Go); every existing story mission, line and character is unchanged and the home-page Jobs (Uber, truck, taxi, licence, testing levels) are untouched. Baba Mthembu lends Sizwe his white Quantum for a Saturday shift at **Bridge City taxi rank** (a real rank bay). Stop in the bay: the sliding door opens and people walk up and get in (up to 4 reused animated people, capsule bodies if the models are not loaded); 14 on board at R18. The GPS takes you to 2-4 drop-off stops on real roads near KwaMashu (named after the road or the township section); stop within 15 m under 8 km/h, the door opens, people get out and sometimes 1-2 more get in and pay. Nobody gets in or out while the taxi moves ("Wait!"). Bumps make a passenger ask for their fare back. Then back to the rank: Baba Mthembu takes his R220 daily target and you keep the rest, with his own lines for a good day or a short one, plus a R300 bonus. You get your own car back after the shift (also if you quit or reload). Free-roam rank queuing is held off during the shift. The HUD pill stays small: stop 1/3 and R fares / R target. A PrDP is needed (checked at the start). `npm test` runs `check-taxi-career`. Checked in a headless browser at 800x360 only, **not yet tested on a phone**. | 🟡 In progress 90% (needs phone test) |

### Step 2 in detail: split world data

Done:

- `npm run build:split` (`scripts/build-split.mjs`) writes, from the data already in the repo:
  - `src/data/world/index.json`: 58 townships (Umlazi, KwaMashu, Chatsworth, Clermont, Lamontville, Wentworth, Durban CBD, Durban North, Phoenix, Inanda, Pinetown and more) with name, centre, bounding box, neighbours and file name. A spot belongs to the township whose centre is nearest.
  - `src/data/world/global.json`: the coastline (shared by all townships).
  - `src/data/townships/<id>.json`: each township's roads, rail, beaches, residential areas, place names and points of interest (biggest file about 390 KB, against 4.4 MB for the whole map). Put back together they equal `durban-game.json` exactly; `npm test` checks this.
  - `src/data/places/index.json`: 1,128 hospitals, clinics, schools, police and fire stations, malls, taxi ranks, fuel stations, train and bus stations. Still missing from the map data: pharmacies, banks/ATMs, car dealers, mechanics, car washes, tyre shops, post offices, churches, hotels, restaurants/shisanyamas/taverns, courts.
  - `src/data/cars.json`: 274 cars (the 5 in the game, the HD small car (merged in PR #25), and the 268-car SA catalogue) with make, model, type, model file, placeholder price, stats, paint colours, licence code and model credit.
  - `src/data/missions/` (licence, uber, truck, taxi, testing; 100 levels each) and `src/data/rewards/daily.json` (30-day cycle). Data only for now.
- `src/world/streamer.js`: keeps the township you are in plus its neighbours loaded and drops far ones. **Off by default.** Turn it on with `?stream=1` in the address, or `localStorage.setItem('izk.stream', '1')`.

Next for step 2:

1. Build and remove road, landuse and label meshes per township as the streamer loads and drops them, so the phone stops building the whole map at start-up (this is where load time and memory actually drop).
2. Split `durban-detail.json` (2.8 MB) and `durban-buildings.bin` (10 MB) per township the same way.
3. Measure on the Hisense E32 Pro and Samsung A04, then switch streaming on by default and stop shipping `durban-game.json` (today both are in the APK, about 4.5 MB extra before compression).
4. Note: the road data has nothing west of Pinetown (Kloof, Hillcrest, Botha's Hill) or at La Mercy, so those townships hold only points of interest for now.

## Controls (keyboard)

| Key | Action |
|---|---|
| W / Up | Accelerate |
| S / Down | Brake |
| A D / Left Right | Steer |
| Shift | Boost (on foot: sprint) |
| Space | Handbrake |
| C | Camera |
| H | Hooter |
| E or F | Get in / out; on foot, the nearby action (start lesson, enter car...) |
| V | Change car |
| G / X | Set / clear GPS destination |
| R / N | Reverse / neutral |
| L | Lights |
| Q or comma, full stop | Left, right indicator |
| K | Hazards |
| M | Big map |
| U | Mute |

On foot, W jogs, Shift+W sprints, A/D turn. On the phone, use the on-screen controls.

## Taxi ranks: how to work a taxi

1. Drive to a taxi rank. The rank has a yellow loading bay, a TAXI RANK shelter and people queueing. When you pull in, a message shows that rank's routes.
2. Stop in the yellow bay. You join the queue ("In the queue: 2 taxis ahead of you") and wait for your turn.
3. When it's your turn, passengers load for the next route on that rank's list. Ranks take their routes in turn, one load at a time. A Quantum carries 14 passengers; any other car carries 3.
4. Follow the GPS. You're paid in rand into the wallet as passengers get off.
5. Leave the taxi and the passengers get out, and the trip is cancelled.

Fare per passenger: R10 plus R1.10 per km (straight-line distance between rank and destination), never less than R15 or more than R35. Finish faster than the estimate and passengers tip.

The wallet is saved on the phone. Car purchases from the wallet are still to come.

### Two kinds of route

Rank to rank (destination is another rank, for example Durban to Umzinto). You load at the rank, drive straight to the other rank, and everyone gets off there. No pick-ups on the road.

Township routes (destination is a township or suburb, for example Durban to Amaoti, Inanda or KwaMashu):

1. Load at the city rank.
2. Drive out and drop stop to stop in the township (three drops). People going to town get on at some of the drops.
3. Two roadside pick-ups in the township, where people wait to go to town, if there are free seats.
4. Drive back to the same rank. On north-corridor routes (Amaoti, Inanda, KwaMashu, Phoenix, Verulam and others north of Durban), some people get off before the rank at Red Hill shelter, Mabhida and Home Affairs on Umgeni Road.
5. Everyone left gets off at the rank. Then queue again for your next turn.

### Ranks and their routes

Each CBD rank holds its own 5 to 7 routes; no rank does everything.

| Rank | Routes (in turn) |
|---|---|
| Soldiers Way | Inanda, Amaoti, Ntuzuma, Phoenix, KwaMashu, Newlands, Verulam |
| Centenary (ML Sultan Rd, the Inanda rank) | Inanda, Amaoti, KwaMashu, Ntuzuma, Bridge City rank |
| Durban Station Taxi Rank 1 | Umhlanga Rocks, Durban North, Phoenix, Verulam, La Mercy rank, Brookdale rank |
| Durban Station Taxi Rank 2 | Sydenham, Overport, Sea Cow Lake, Greenwood Park, Avoca, Newlands |
| Durban Central (Market, Warwick) | Umlazi, Chatsworth, KwaMashu, Pinetown rank, Cato Manor, Chesterville |
| No. 1 (Berea side) | Berea, Glenwood, Mayville, Umbilo, Wentworth, Bluff |
| Taxi to Pinetown, Minibuses to PMB | Pinetown rank, Westville, Clermont, KwaDabeka, Kloof, Hillcrest rank |
| South Beach | Umlazi, Isipingo, Lamontville, Amanzimtoti, Winklespruit rank |
| Pinetown | Westmead, KwaMashu, Durban Central rank, Clermont, New Germany, Kloof, Hillcrest rank |
| Hillcrest | Pinetown rank, Kloof, Westmead, Durban Central rank |
| Bridge City, Redfern | KwaMashu, Inanda, Ntuzuma, Phoenix, Centenary rank, Umhlanga Rocks |
| Brookdale | Phoenix, Bridge City rank, Durban Station rank 1, Verulam, Inanda |
| La Lucia, Somerset Park | Umhlanga Rocks, Durban Station rank 1, Phoenix, Bridge City rank, Durban North |
| La Mercy | Verulam, Umhlanga Rocks, Durban Station rank 1, Phoenix |
| Winklespruit | Amanzimtoti, Isipingo, Umlazi, South Beach rank |
| Any other rank | Runs to the nearest CBD rank |

Destinations ending in "rank" are rank-to-rank routes. The rest are township routes.

Sources: East Coast Radio (Soldiers Way serves Inanda, Ntuzuma, Phoenix), IOL (the Inanda rank on ML Sultan Rd), Taxis To Anywhere rank pages (Pinetown, KwaMashu, Durban Central Market), the ShiftMate Durban CBD taxi guide, SABC's day with a Cato Manor driver, and local knowledge from Bheko (route types and the stops before the rank). Where a source names a corridor but not a rank, the nearest OSM rank on that corridor carries it. Rank positions come from OpenStreetMap (amenity=taxi).

The routes live in the `ROUTES` table at the top of `src/game/fares.js`; the stops before the rank are in `NORTH_CITY_STOPS`. To add a route, add the destination name (a rank name or a suburb name from the map) to that rank's list.

Coming next: AI taxis on the road follow these same routes, and Umzinto, Malangeni and the south coast ranks once the map extends south.

## Buses

Every OSM bus station and depot is in the game (25 sites): city bus stations and depots like Alice Street Bus Depot, Warwick Avenue, Pinetown, Malandela and the rest get a canopy, a platform, a name board and city buses at the bays. Durban Station Coach Terminal (Masabalala Yengwa Ave), where long-distance coaches leave for Johannesburg, Pretoria, Cape Town, Bloemfontein, Gqeberha, East London and Mthatha, gets a long canopy, coaches nose-in at the bays and DEPARTURES boards. The south-coast coach stops get a shelter and sign. Liveries are plain colours with no operator names or logos.

## Running it yourself

```bash
npm install
npm test        # syntax check, import paths
npm start       # local server, then open the address it prints
```

Test hooks in the URL: `?time=7.2` sets the hour, `?wx=clear` sets the weather, `?safe=1` starts in safe mode (lighter scene, used after a crash).

## Licences and credits

The game earns ad revenue, so every asset is commercial-friendly: CC0, CC BY, CC BY-SA, public domain, or ODbL only. Map data © OpenStreetMap contributors (ODbL). Street imagery attributes derived from Mapillary (CC BY-SA): house wall colours, roofs and fences per area (`src/data/durban-house-styles.json`, no photos stored). Model credits are listed in the game's big map screen (`src/ui/bigmap.js`). No real brand logos are used.
