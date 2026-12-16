# PATH 2067 weapons

How the sidearm, SMG, shotgun, sword, knife and grenade are modelled, animated and voiced. Everything here is presentation. Damage, ammunition, fire delay, reload time and prices stay in `js/story/equipment.js` and `js/story/sim.js`, and `tools/weapons-test.mjs` pins them to the values on main.

The numbers below are generated from `js/story/weapon-data.js`, which is the source of truth. That module holds only plain values, so another engine can read the same tables.

## Layers

| Layer | Files |
|---|---|
| Base: animation | `js/story/weapon-kit.js` (springs, keyframe sampling, shell-by-shell timeline assembly, GLB part binding, brass pool), the rig and event code in `js/story/viewmodel.js`, the `rig`, `idle` and `camera` tables in `weapon-data.js` |
| Base: audio | `js/story/weapon-audio.js` (recipe player, impulse response generator, compressor and ceiling), `js/story/audio.js`, the `mix` and `rooms` tables and the shared foley recipes |
| Base: models | `tools/build-weapons.mjs`, `tools/weapon-models/kit.mjs` (geometry, edge wear, generated textures, GLB writer), `js/story/gear-art.js` |
| Sidearm | `tools/weapon-models/sidearm.mjs`, `assets/story/weapons/sidearm.glb`, the `sidearm` table and the `sidearm_fire`, `pistol_*`, `mag_*`, `slide_release` recipes |
| SMG | `tools/weapon-models/smg.mjs`, `assets/story/weapons/smg.glb`, the `smg` table and the `smg_*` recipes |
| Shotgun | `tools/weapon-models/shotgun.mjs`, `assets/story/weapons/shotgun.glb`, the `shotgun` table and the `shotgun_fire`, `pump_*`, `shell_*` recipes |
| Sword, knife, grenade | the `sword` table and `props.grenade`, `tools/weapon-models/grenade.mjs`, `assets/story/weapons/grenade.glb`, the `sword_*`, `knife_*`, `grenade_toss` and `burst` recipes |

## Conventions

- **Model space.** Metres. The origin of every gun is the top centre of its rear sight and the muzzle points down −Z, so the sight line is the −Z axis. +X is the shooter's right, +Y is up. `sightLine`, `muzzle`, `eject`, `grip` and the moving-part table are also embedded in each GLB as scene `extras`.
- **Rig space.** The viewmodel root is a child of the camera with scale 0.45. The rig group inside it holds the gun, the firing hand and the off hand, so recoil and reload offsets move all three together. A model point maps to the rig as `at + scale × p`. Every gun mounts with its sight line on rig x = 0, y = 0.098.
- **Sight alignment.** The aim-down-sights pose from main puts the rig at (0, −0.098, −0.485) with no rotation, which places rig y = 0.098 on the optical axis. Because each model's sight line is its own −Z axis, mounting at y = 0.098 lines the rear and front sights up with the screen centre for every weapon. Per-weapon `view.ads` offsets may only move the gun along z.
- **Tracks.** Lists of keys `[seconds, ...values, ease?]`. `gun` is an additive rig offset `[x, y, z, pitch, yaw, roll]`. `off` is the off hand's pose in rig space with the same six values. Part tracks run 0 to 1 of the part's travel or angle. Eases: `lin`, `in` (cubic), `out` (cubic), `io` (smoothstep, the default), `back` (overshoot), `step`.
- **Cues.** `[seconds, name, {nudge, kick}]`. A name plays the recipe of that name, except `eject`, which throws brass. `nudge` is a camera impulse `[pitch, yaw, roll]` and `kick` an impulse on the gun's recoil springs.
- **Clocking.** Reloads are sampled at `gear.reload − player.reload`, the simulation's own countdown, so every client shows the same frame and the animation can never run long. The variant is chosen when the countdown starts: empty if the magazine holds no rounds, tactical otherwise.
- **Springs.** `x″ = −k·x − c·v`, stepped at 4 ms. The gun has springs for back, rise, pitch, yaw and roll. Shots and impact cues add velocity, which gives the overshoot and settle. The camera has its own softer spring (k 220, c 19) and receives impulses × 6 rad/s.
- **Idle weight.** A 0.0035-unit breathing figure at 2 rad/s, plus a spring (k 95, c 13) that drags the gun behind camera yaw and pitch, clamped to 0.06.

## Materials

The models are built from bevelled extrusions, so every machined edge is real geometry. Bevel faces take a bare-metal vertex colour in noise-driven patches, which reads as holster wear on blued steel. Vertex colours are linear, 16 bits per channel.

| Material | Use | Maps (256 px, tiling, box-projected) |
|---|---|---|
| `blued` | slides, frames, receivers, barrels | mottled colour, fine tooling and scratch normal, roughness |
| `bare` | barrel hood, bolts, pins, triggers | brushed colour and normal |
| `polymer` | SMG grip and handguard | pebble stipple normal, roughness, cavity occlusion |
| `moulded` | SMG lower, magazine pads, shell hulls, grenade paint | sanded normal |
| `wood` | shotgun stock and fore-end | walnut grain colour, pore normal |
| `checker` | pistol grip panels, shotgun wrist panels | cut diamond checkering normal and occlusion |
| `rubber` | recoil pad, SMG butt | ribbed normal |
| `brass` | cases, shell heads, the bead | scratch normal |
| `glow` | sight dots | unlit |

At load time `weapon-kit.js` adds a little of each surface's own albedo as emission (0.20, 0.23, 0.27) so the silhouette survives with the flashlight off, and the viewmodel carries one faint key light. Those two steps are runtime choices, not part of the GLBs.

## Sidearm

A generic full-size, hammer-fired, double-stack 9 mm service pistol with a steel frame and walnut panels. 212 mm long, 148 mm tall, 27 mm slide, 32 mm across the grips, 166 mm sight radius. No maker's marks.

Nodes: `Frame` (frame, dust cover with rail lugs, trigger guard, grip panels with slotted screws, pins, takedown lever), `Slide` (three lofted sections around a real ejection port, raked serrations, notch rear sight with two dots, ramped front post with one dot, extractor, safety levers), `Barrel` (tube with bore, chamber hood, guide rod), `Hammer`, `Trigger`, `SlideStop`, `MagRelease`, `Magazine` (slanted body, witness holes, pad, top round), `Casing` (hidden template for ejected brass).

Sights: three-dot notch and post. The rear notch is 4.6 mm wide and the post 3.4 mm, which leaves a light bar on each side at the aimed eye distance.

Choreography. Tactical: the gun rolls magazine-well-in and rises, the thumb hits the release, the off hand pulls the magazine and takes it to the belt, comes back with a fresh one, lines it up, draws back a touch and seats it with a palm slap that kicks the gun and the camera. Empty: the slide starts locked back, the gun flicks the empty magazine free and it falls and hits the floor, the off hand arrives already holding the new magazine, seats it, and the firing thumb drops the slide stop so the slide slams home with a forward kick. Firing: the hammer falls, the slide cycles in 90 ms and throws a case, and the slide stays back on the last round.

- File `assets/story/weapons/sidearm.glb`, mount scale 1.15, rear sight at rig [0,0.098,0.03].
- Sight line: rear [0,0,0] to front [0,0,-0.166] (model metres). Muzzle [0,-0.014,-0.181], ejection [0.012,-0.006,-0.058], grip centre [0,-0.095,0.005].
- Moving parts:

| Channel | Node | Motion |
|---|---|---|
| slide | `Slide` | slides 42 mm along [0,0,1] |
| mag | `Magazine` | slides 130 mm along [0,-0.972,0.235] |
| magTilt | `Magazine` | turns 1 rad about [1,0,0] |
| trigger | `Trigger` | turns 0.3 rad about [1,0,0] |
| hammer | `Hammer` | turns 0.85 rad about [1,0,0] |
| stop | `SlideStop` | turns -0.16 rad about [1,0,0] |
| release | `MagRelease` | slides 1.2 mm along [1,0,0] |

- Recoil springs (stiffness, damping, impulse): back 420/24/1.5, rise 300/20/0.34, pitch 330/19/5.2, yaw ±0.9, roll ±1.3; camera punch [0.05,0.012,0.02] (times the camera gain); ×0.55 when aiming.
- Fire cycle (0.2 s, sim fire delay 0.22 s): slide 0@0 1@0.03 0@0.09; hammer 1@0 0@0.008 0@0.03 1@0.05; trigger 1@0 1@0.06 0@0.16. Cues: 0.04 s `eject`.
- Tactical reload (1.9 s): 0.10 s `mag_release` · 0.33 s `pistol_mag_out` + gun kick · 0.74 s `cloth` · 0.90 s `cloth` · 1.20 s `mag_slide` · 1.27 s `pistol_mag_in` + camera nudge + gun kick · 1.74 s `grip`.
- Empty reload (1.9 s): 0.08 s `mag_release` · 0.14 s `pistol_mag_drop` · 0.50 s `cloth` · 0.66 s `mag_floor` · 0.90 s `mag_slide` · 0.98 s `pistol_mag_in` + camera nudge + gun kick · 1.44 s `slide_release` + camera nudge + gun kick · 1.76 s `grip`.

**`sidearm_fire`** (recipe gain 0.9, pitch ±3.5 %, level ±10 %)

| Layer | Source | Pitch | Filter | Start ms | Attack ms | Decay ms | Gain | Reverb send |
|---|---|---|---|---:|---:|---:|---:|---:|
| sub | sine | 74 → 46 Hz |  | 0 | 2 | 160 | 0.9 | 0.1 |
| body | triangle | 230 → 115 Hz |  | 0 | 1 | 90 | 0.6 | 0.25 |
| punch | noise |  | lowpass 700 → 160 Hz | 0 | 1 | 75 | 0.9 | 0.35 |
| crack | noise |  | highpass 1800 → 4200 Hz | 0 | 0.5 | 45 | 1.15 | 0.55 |
| snap | square | 2100 → 800 Hz |  | 0 | 0.3 | 14 | 0.4 | 0 |
| slide back | noise |  | bandpass 2600 Hz, Q 5 | 40 | 1 | 28 | 0.2 | 0 |
| slide ring | triangle | 3400 Hz |  | 40 | 1 | 50 | 0.04 | 0 |
| slide home | noise |  | bandpass 1900 Hz, Q 4 | 85 | 1 | 30 | 0.16 | 0 |
| slide thud | sine | 170 → 120 Hz |  | 85 | 1 | 30 | 0.12 | 0 |
| tail | noise |  | lowpass 1400 → 300 Hz | 10 | 10 | 450 | 0.12 | 0.9 |

## SMG

A generic 9 mm submachine gun: stamped tubular receiver, cocking tube over the barrel with a forward left-side charging handle, polymer lower and handguard, curved 32-round magazine ahead of the trigger guard, sliding stock retracted. 478 mm long, 343 mm sight radius.

Nodes: `Receiver` (shell with stamped ribs, ejection port, end cap, stock rails and butt, drum rear sight with aperture and ears, cocking tube and slot, front tower with hooded post, barrel with three-lug collar, handguard with ribs, lower, magazine well, grip, trigger guard, selector, push pins), `Bolt` (seen through the port, hidden while it is back), `ChargingHandle` (slides 88 mm and turns up to lock), `Trigger`, `MagRelease` (paddle), `Magazine` (curved body, ribs, floor plate, top round), `Casing`.

Sights: a 12 mm aperture ring at the eye and a 21 mm hood around the front post. At the aimed distance the hood sits just inside the aperture, so the two rings read as concentric.

Choreography. The off hand lives on the handguard. Tactical: thumb on the paddle, the old magazine is pulled and carried down, the new one comes up, slides in and is seated with a slap. Empty: the off hand first runs the charging handle back and turns it up into its notch, strips the magazine and lets it fall, seats a fresh one, then slaps the handle down so the bolt flies home, with the largest camera nudge of the reload. Firing: the bolt cycles in 60 ms inside the 85 ms fire delay.

- File `assets/story/weapons/smg.glb`, mount scale 1.15, rear sight at rig [0,0.098,0.03].
- Sight line: rear [0,0,0] to front [0,0,-0.343] (model metres). Muzzle [0,-0.05,-0.398], ejection [0.022,-0.031,-0.115], grip centre [0,-0.14,0.028].
- Moving parts:

| Channel | Node | Motion |
|---|---|---|
| bolt | `Bolt` | slides 45 mm along [0,0,1], hidden above 0.35 |
| mag | `Magazine` | slides 200 mm along [0,-0.99,-0.12] |
| magTilt | `Magazine` | turns 1 rad about [1,0,0] |
| trigger | `Trigger` | turns 0.3 rad about [1,0,0] |
| handle | `ChargingHandle` | slides 88 mm along [0,0,1] |
| handleLock | `ChargingHandle` | turns -0.75 rad about [0,0,1] |
| release | `MagRelease` | turns 0.25 rad about [1,0,0] |

- Recoil springs (stiffness, damping, impulse): back 520/30/0.95, rise 340/24/0.16, pitch 380/24/2.1, yaw ±0.7, roll ±0.9; camera punch [0.022,0.012,0.014] (times the camera gain); ×0.6 when aiming.
- Fire cycle (0.085 s, sim fire delay 0.085 s): bolt 0@0 1@0.022 0@0.06; trigger 1@0 1@0.08. Cues: 0.02 s `eject`.
- Tactical reload (1.55 s): 0.22 s `mag_release` · 0.27 s `smg_mag_out` + gun kick · 0.56 s `cloth` · 0.72 s `cloth` · 0.90 s `mag_slide` · 0.97 s `smg_mag_in` + camera nudge + gun kick · 1.36 s `grip`.
- Empty reload (1.55 s): 0.15 s `smg_bolt_back` + gun kick · 0.30 s `smg_bolt_lock` + camera nudge · 0.42 s `mag_release` · 0.45 s `smg_mag_out` + gun kick · 0.60 s `cloth` · 0.88 s `mag_slide` · 0.92 s `mag_floor` · 0.95 s `smg_mag_in` + camera nudge + gun kick · 1.17 s `smg_bolt_slap` + camera nudge + gun kick · 1.40 s `grip`.

**`smg_fire`** (recipe gain 0.8, pitch ±3.0 %, level ±8 %)

| Layer | Source | Pitch | Filter | Start ms | Attack ms | Decay ms | Gain | Reverb send |
|---|---|---|---|---:|---:|---:|---:|---:|
| sub | sine | 66 → 50 Hz |  | 0 | 1.5 | 100 | 1.2 | 0 |
| body | triangle | 260 → 150 Hz |  | 0 | 1 | 50 | 0.65 | 0.15 |
| punch | noise |  | lowpass 900 → 220 Hz | 0 | 1 | 40 | 0.8 | 0.2 |
| crack | noise |  | highpass 2400 → 5000 Hz | 0 | 0.5 | 22 | 0.7 | 0.35 |
| snap | square | 2600 → 1000 Hz |  | 0 | 0.3 | 10 | 0.22 | 0 |
| bolt back | noise |  | bandpass 3200 Hz, Q 6 | 30 | 0.5 | 18 | 0.2 | 0 |
| bolt home | noise |  | bandpass 2300 Hz, Q 5 | 55 | 0.5 | 20 | 0.16 | 0 |
| tail | noise |  | lowpass 1200 → 300 Hz | 8 | 8 | 220 | 0.07 | 0.8 |

## Shotgun

A generic 12-gauge pump-action with a walnut stock and corncob fore-end, a 16 in cylinder-bore barrel, a full-length magazine tube and a brass bead. 880 mm long.

Nodes: `Receiver` (shell, sighting groove, ejection and loading ports, pins, trigger guard, cross-bolt safety, barrel, bead, magazine tube and cap, barrel clamp, stock with checkered wrist panels, recoil pad), `Pump` (fore-end rings and action bars, 88 mm stroke), `Bolt`, `Lifter`, `Trigger`, `Shell` (hidden template for the shell in the hand and for ejected hulls).

Sights: the bead over the receiver's sighting groove. The aimed pose moves the gun 0.1 units forward so the comb does not fill the frame.

Choreography. The off hand rides the fore-end. After every shot it racks the pump back and forward inside the 0.82 s fire delay, ejecting the hull, with a camera nudge on each stop. Reloading rolls the gun loading-port-up and feeds one shell per missing round: the hand brings a shell under the port, the thumb pushes it past the lifter with a small kick, and the hand drops for the next. The simulated reload is always 2.35 s, so shell segments stretch between 0.22 s and 0.40 s to fit and the gun then holds the ready pose. From empty the sequence ends with a full pump stroke instead of the plain return.

- File `assets/story/weapons/shotgun.glb`, mount scale 1.15, rear sight at rig [0,0.098,-0.06].
- Sight line: rear [0,0,0] to front [0,0,-0.612] (model metres). Muzzle [0,-0.02,-0.625], ejection [0.024,-0.024,-0.12], grip centre [0,-0.072,0.035].
- Moving parts:

| Channel | Node | Motion |
|---|---|---|
| pump | `Pump` | slides 88 mm along [0,0,1] |
| bolt | `Bolt` | slides 70 mm along [0,0,1], hidden above 0.3 |
| lifter | `Lifter` | turns -0.35 rad about [1,0,0] |
| trigger | `Trigger` | turns 0.3 rad about [1,0,0] |

- Recoil springs (stiffness, damping, impulse): back 230/19/2.6, rise 210/17/0.7, pitch 190/15/7.5, yaw ±1.4, roll ±2.2; camera punch [0.11,0.02,0.035] (times the camera gain); ×0.7 when aiming.
- Fire cycle (0.66 s, sim fire delay 0.82 s): pump 0@0 0@0.19 1@0.3 1@0.35 0@0.46; bolt 0@0 0@0.19 1@0.3 1@0.35 0@0.46; trigger 1@0 1@0.12 0@0.2. Cues: 0.20 s `pump_back` · 0.30 s `eject` + camera nudge + gun kick · 0.45 s `pump_forward` + camera nudge + gun kick.
- Reload (2.35 s): intro 0.34 s, one shell segment per round (nominal 0.3 s, stretched between 0.22 and 0.4 s), then outro 0.3 s or, from empty, pump 0.58 s. Shell segment cues: 0.14 s `shell_slide` · 0.20 s `shell_insert` + camera nudge + gun kick. Pump cues: 0.20 s `pump_back` · 0.30 s (impact) + camera nudge + gun kick · 0.42 s `pump_forward` + camera nudge + gun kick.
  - 6 shells from empty: 0.06 s `cloth` · 0.26 s `grip` · 0.45 s `shell_slide` · 0.50 s `shell_insert` + camera nudge + gun kick · 0.69 s `shell_slide` · 0.74 s `shell_insert` + camera nudge + gun kick · 0.93 s `shell_slide` · 0.98 s `shell_insert` + camera nudge + gun kick · 1.17 s `shell_slide` · 1.21 s `shell_insert` + camera nudge + gun kick · 1.40 s `shell_slide` · 1.45 s `shell_insert` + camera nudge + gun kick · 1.64 s `shell_slide` · 1.69 s `shell_insert` + camera nudge + gun kick · 1.97 s `pump_back` · 2.07 s (impact) + camera nudge + gun kick · 2.19 s `pump_forward` + camera nudge + gun kick.
  - 6 shells: 0.06 s `cloth` · 0.26 s `grip` · 0.47 s `shell_slide` · 0.53 s `shell_insert` + camera nudge + gun kick · 0.76 s `shell_slide` · 0.82 s `shell_insert` + camera nudge + gun kick · 1.04 s `shell_slide` · 1.10 s `shell_insert` + camera nudge + gun kick · 1.33 s `shell_slide` · 1.39 s `shell_insert` + camera nudge + gun kick · 1.61 s `shell_slide` · 1.67 s `shell_insert` + camera nudge + gun kick · 1.90 s `shell_slide` · 1.96 s `shell_insert` + camera nudge + gun kick · 2.25 s `grip`.
  - 2 shells: 0.06 s `cloth` · 0.26 s `grip` · 0.53 s `shell_slide` · 0.61 s `shell_insert` + camera nudge + gun kick · 0.93 s `shell_slide` · 1.01 s `shell_insert` + camera nudge + gun kick · 2.25 s `grip`.

**`shotgun_fire`** (recipe gain 1, pitch ±4.0 %, level ±8 %)

| Layer | Source | Pitch | Filter | Start ms | Attack ms | Decay ms | Gain | Reverb send |
|---|---|---|---|---:|---:|---:|---:|---:|
| sub | sine | 56 → 34 Hz |  | 0 | 3 | 300 | 1 | 0.15 |
| floor | sine | 44 → 30 Hz |  | 0 | 4 | 220 | 0.5 | 0 |
| body | triangle | 150 → 68 Hz |  | 0 | 1.5 | 170 | 0.75 | 0.3 |
| boom | noise |  | lowpass 520 → 90 Hz | 0 | 2 | 240 | 1 | 0.5 |
| crack | noise |  | highpass 1300 → 3000 Hz | 0 | 0.5 | 60 | 1 | 0.6 |
| snap | square | 1500 → 500 Hz |  | 0 | 0.3 | 20 | 0.25 | 0 |
| air | noise |  | bandpass 900 → 300 Hz, Q 0.8 | 20 | 20 | 500 | 0.16 | 1 |

## Sword, knife and grenade

- **Sword.** The Poly Haven antique katana scan, with higher metalness and environment reflection. The slash is a 0.56 s track: wind-up to the right by 0.10 s, sweep across by 0.24 s, follow-through to 0.33 s, then recovery, with camera nudges at 0.12 s and 0.25 s. `sword_whoosh` plays on the swing and `sword_hit` when the simulation reports the hit.
- **Knife.** The existing fish knife scan and swipe. It gains `knife_whoosh` and `knife_hit`.
- **Grenade.** `assets/story/weapons/grenade.glb`: spherical body with a painted band, fuze, safety lever (`Spoon`) and pull ring (`Pin`). The off hand brings it up, cocks back and releases at 0.20 s of a 0.40 s throw. The same model, scaled 1.6, is the thrown object in the world.

## Sound

Every gun is a stack of short synthesised layers summed on one bus: a sub-bass sine that drops in pitch, a body tone, a lowpassed noise punch, a highpassed noise crack, a square-wave snap, the action, and a dark tail that lives mostly in the reverb. Envelopes are a linear attack and an exponential fall to −60 dB over the decay time. Each shot draws one random pitch factor and one level factor for the whole stack, plus ±6 % per layer.

Signal path: layers → bus (gain 0.68) → compressor (−15 dB, 3.5:1, knee 10 dB, 4 ms attack, 160 ms release) → trim 0.5 → limiter (−3 dB, 12:1, 1 ms attack, 90 ms release) → soft ceiling (linear to 0.70, tanh to 0.885, which is −1.06 dBFS) → output. Each layer's `wet` share also feeds a send → pre-delay → convolver → lowpass → wet gain 0.5 → bus. The station synth, the Frenzy samples and the hum join the same bus at their old level. Web Audio compressors add their own make-up gain, about +6.4 dB and +1.7 dB at these settings, which the trim accounts for.

Impulse responses are generated per location: stereo noise through a one-pole lowpass whose cutoff falls from `bright` to `dark` as it decays, plus a low bloom and three slapback taps.

| Location | RT60 s | Pre-delay ms | Tail lowpass Hz | Low bloom | Slapbacks (s, level) |
|---|---:|---:|---|---:|---|
| PATH food court | 1.5 | 14 | 3600 → 500 | 1.6 | 0.021 0.5, 0.037 0.3, 0.058 0.22 |
| Bloor–Yonge platform | 2.7 | 22 | 2600 → 320 | 2.4 | 0.045 0.45, 0.092 0.4, 0.187 0.22 |
| Union | 3.3 | 30 | 3000 → 380 | 2 | 0.06 0.35, 0.11 0.3, 0.21 0.2 |
| TMU / Eaton Centre | 2.2 | 18 | 4200 → 600 | 1.3 | 0.03 0.4, 0.07 0.3, 0.13 0.2 |

Measured offline at 48 kHz through the full chain (PATH room unless noted):

| Sound | Peak dBFS | Energy 40–70 Hz | Energy below 120 Hz | Energy 100–250 Hz | Spectral centroid |
|---|---:|---:|---:|---:|---:|
| `sidearm_fire` | -6.42 | 47.6 % | 63.9 % | 16.9 % | 588 Hz |
| `mag_floor` | -14.97 | 4.2 % | 46.5 % | 70 % | 143 Hz |
| `pistol_mag_in` | -10.97 | 2 % | 41.5 % | 75.9 % | 147 Hz |
| `slide_release` | -8.07 | 0.4 % | 5.9 % | 92 % | 178 Hz |
| `smg_fire` | -7.37 | 26.9 % | 39 % | 28.5 % | 564 Hz |
| `smg_mag_in` | -9.6 | 3.5 % | 69.2 % | 49.1 % | 125 Hz |
| `smg_bolt_slap` | -7.29 | 2.7 % | 52.5 % | 67.4 % | 142 Hz |
| `shotgun_fire` | -3.46 | 58.5 % | 72.7 % | 25.3 % | 224 Hz |
| `pump_back` | -7.61 | 6.5 % | 79.4 % | 42.1 % | 106 Hz |
| `pump_forward` | -6.92 | 1.1 % | 43 % | 79.1 % | 140 Hz |
| `knife_hit` | -10.62 | 3.2 % | 70.7 % | 52.7 % | 133 Hz |
| `sword_whoosh` | -12.97 | 16.8 % | 78.4 % | 0.9 % | 653 Hz |
| `sword_hit` | -6.3 | 8.4 % | 85.8 % | 19.3 % | 134 Hz |
| `burst` | -1.82 | 61.2 % | 94.3 % | 5.4 % | 86 Hz |
| `shotgun_fire` in Bloor–Yonge platform | -2.33 | 55.5 % | 72.1 % | 32 % | 146 Hz |
| `shotgun_fire` in Union | -3.93 | 51.2 % | 70.2 % | 34.4 % | 163 Hz |
| `shotgun_fire` in TMU / Eaton Centre | -4.53 | 53.3 % | 68.1 % | 30.7 % | 226 Hz |
| 14 SMG rounds at 85 ms with the hum | -5.36 | 33.4 % | 52.7 % | 24.9 % | 575 Hz |
| all three guns, grenade, sword hit and pump at once (Union) | -1.38 | 65.2 % | 86.5 % | 14.9 % | 96 Hz |
| grenade, shotgun and 14 SMG rounds (Bloor–Yonge) | -1.41 | 65.6 % | 85.9 % | 13.8 % | 126 Hz |

### Foley and impact recipes

| Recipe | Gain | Layers (source, pitch or filter, start, decay, gain) |
|---|---:|---|
| `mag_release` | 1 | square 2400→1800 Hz, 12 ms, 0.12; noise bandpass 3800 Hz, 15 ms, 0.16 |
| `pistol_mag_out` | 1 | noise bandpass 1800→900 Hz, 70 ms, 0.22; sine 190→120 Hz @20 ms, 50 ms, 0.25 |
| `pistol_mag_drop` | 1 | noise bandpass 2200→1000 Hz, 50 ms, 0.2; sine 210→140 Hz, 40 ms, 0.16 |
| `mag_floor` | 0.3 | sine 140→80 Hz, 80 ms, 0.5; noise bandpass 2400 Hz, 50 ms, 0.3; sine 130→90 Hz @160 ms, 50 ms, 0.2; noise bandpass 2900 Hz @160 ms, 40 ms, 0.18; noise bandpass 3100 Hz @270 ms, 30 ms, 0.1 |
| `mag_slide` | 1 | noise bandpass 1200→2600 Hz, 50 ms, 0.14 |
| `pistol_mag_in` | 0.42 | sine 150→72 Hz, 110 ms, 0.8; triangle 420→260 Hz, 40 ms, 0.35; noise bandpass 2100 Hz, 30 ms, 0.5; noise highpass 4500 Hz, 12 ms, 0.25 |
| `slide_release` | 0.5 | noise bandpass 2400 Hz, 20 ms, 0.35; sine 180→85 Hz @22 ms, 100 ms, 0.85; noise bandpass 1700 Hz @22 ms, 40 ms, 0.6; triangle 2950 Hz @22 ms, 90 ms, 0.06; noise highpass 5000 Hz @22 ms, 12 ms, 0.3 |
| `cloth` | 1 | noise lowpass 900→400 Hz, 140 ms, 0.09 |
| `grip` | 1 | noise lowpass 380 Hz, 60 ms, 0.22; sine 120→90 Hz, 50 ms, 0.18 |
| `casing_floor` | 1 | triangle 5200 Hz, 90 ms, 0.07; triangle 7300 Hz, 60 ms, 0.045; noise bandpass 6000 Hz, 20 ms, 0.08; triangle 5600 Hz @90 ms, 70 ms, 0.04; noise bandpass 6400 Hz @90 ms, 20 ms, 0.05; triangle 5000 Hz @160 ms, 60 ms, 0.022 |
| `smg_mag_out` | 0.6 | noise bandpass 1500→800 Hz, 90 ms, 0.3; sine 170→110 Hz @20 ms, 60 ms, 0.35; square 2000 Hz, 10 ms, 0.1 |
| `smg_mag_in` | 0.45 | sine 135→66 Hz, 120 ms, 0.85; triangle 380→240 Hz, 50 ms, 0.35; noise bandpass 1800 Hz, 35 ms, 0.55; noise highpass 4000 Hz, 12 ms, 0.25; noise bandpass 2600 Hz @30 ms, 30 ms, 0.12 |
| `smg_bolt_back` | 0.6 | noise bandpass 1400→2600 Hz, 70 ms, 0.32; sine 160→110 Hz @70 ms, 50 ms, 0.35; noise bandpass 3000 Hz @75 ms, 20 ms, 0.3 |
| `smg_bolt_lock` | 1 | noise bandpass 2800 Hz, 22 ms, 0.34; triangle 520→380 Hz, 30 ms, 0.2; sine 190→130 Hz, 40 ms, 0.25 |
| `smg_bolt_slap` | 0.55 | sine 150→64 Hz, 130 ms, 0.95; noise bandpass 1500 Hz, 45 ms, 0.7; noise highpass 4200 Hz, 14 ms, 0.35; triangle 2300→2200 Hz, 120 ms, 0.07; noise bandpass 2600→1400 Hz @12 ms, 50 ms, 0.2 |
| `pump_back` | 0.55 | noise bandpass 900→1900 Hz, 60 ms, 0.4; sine 130→64 Hz @60 ms, 110 ms, 0.9; noise bandpass 1300 Hz @60 ms, 40 ms, 0.6; noise highpass 3800 Hz @60 ms, 12 ms, 0.25 |
| `pump_forward` | 0.6 | noise bandpass 1900→1000 Hz, 50 ms, 0.4; sine 150→70 Hz @50 ms, 120 ms, 1; noise bandpass 1700 Hz @50 ms, 40 ms, 0.65; triangle 1900 Hz @50 ms, 100 ms, 0.06; noise highpass 4200 Hz @50 ms, 12 ms, 0.25 |
| `shell_slide` | 1 | noise bandpass 900→1700 Hz, 40 ms, 0.2 |
| `shell_insert` | 0.7 | sine 210→120 Hz, 50 ms, 0.5; noise bandpass 2500 Hz, 18 ms, 0.3; triangle 620→480 Hz, 25 ms, 0.14 |
| `shell_floor` | 0.55 | sine 520→380 Hz, 50 ms, 0.2; noise bandpass 3300 Hz, 30 ms, 0.16; triangle 4100 Hz, 60 ms, 0.05; sine 120→80 Hz, 40 ms, 0.15; sine 560→420 Hz @130 ms, 40 ms, 0.11; noise bandpass 3600 Hz @130 ms, 25 ms, 0.09; sine 500→400 Hz @220 ms, 30 ms, 0.06; noise bandpass 3000 Hz @220 ms, 20 ms, 0.05 |
| `hit` | 1 | sine 160→70 Hz, 70 ms, 0.4; noise lowpass 1600→400 Hz, 50 ms, 0.45 |
| `knife_whoosh` | 1 | noise bandpass 900→3200 Hz, 120 ms, 0.32; noise lowpass 260→140 Hz, 140 ms, 0.35; sine 110→70 Hz, 120 ms, 0.25 |
| `knife_hit` | 0.5 | sine 130→60 Hz, 120 ms, 0.7; noise lowpass 1200→300 Hz, 70 ms, 0.6; noise highpass 3000 Hz, 15 ms, 0.2 |
| `sword_whoosh` | 0.7 | noise bandpass 600→2400 Hz, 200 ms, 0.5; noise lowpass 300→120 Hz, 220 ms, 0.55; sine 95→52 Hz, 220 ms, 0.5; noise highpass 3000→6000 Hz, 120 ms, 0.1 |
| `sword_hit` | 0.75 | sine 110→48 Hz, 200 ms, 1; triangle 240→120 Hz, 80 ms, 0.5; noise lowpass 1400→250 Hz, 100 ms, 0.8; triangle 3150 Hz, 350 ms, 0.05; triangle 4720 Hz, 250 ms, 0.03; noise highpass 3500 Hz, 20 ms, 0.3 |
| `grenade_toss` | 1 | square 2800 Hz, 8 ms, 0.1; triangle 4300 Hz, 80 ms, 0.04; noise bandpass 700→1800 Hz @120 ms, 140 ms, 0.2; sine 100→70 Hz @120 ms, 120 ms, 0.2 |
| `burst` | 1 | sine 60→26 Hz, 900 ms, 1; sine 38→24 Hz, 700 ms, 0.6; triangle 130→45 Hz, 300 ms, 0.6; noise lowpass 900→60 Hz, 700 ms, 1; noise highpass 1500→3500 Hz, 90 ms, 0.6; noise bandpass 2500→700 Hz @120 ms, 900 ms, 0.12 |
