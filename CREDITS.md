# Credits and licences

| Asset | Source | Licence |
|---|---|---|
| `data/district.json` (footprints, roads, rails, trees, shops) | © OpenStreetMap contributors, via [open-city-streets](https://github.com/rami-maalouf/open-city-streets) `scene/toronto.json` | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `data/hoods/*.json` (building footprints, heights and materials, roads, sidewalks, streetcar tracks, trees, shops and street furniture), built by `tools/osm.mjs` | © OpenStreetMap contributors, ODbL 1.0, via Overpass API (or the OpenStreetMap API when no Overpass server answers) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `assets/city/skyline.glb` (cropped, rotated, compressed) | [open-city-streets](https://github.com/rami-maalouf/open-city-streets) `deck/bremner.glb` by Rami Maalouf, built from OpenStreetMap data | Code/model: MIT · map data: © OpenStreetMap contributors, ODbL 1.0 |
| `assets/tex/*` (Red Brick 03, Concrete Wall 004, Asphalt 02, Snow 02, Rusty Metal 02) | [Poly Haven](https://polyhaven.com) | CC0 |
| `assets/hdr/modern_buildings_night_1k.hdr` | [Poly Haven](https://polyhaven.com/a/modern_buildings_night) | CC0 |
| `assets/props/*.glb` (64 scanned props: furniture, street props, covered cars, tools, melee weapons, food, household items) | [Poly Haven](https://polyhaven.com/models), textures resized to 512 px and meshopt-compressed | CC0 |
| Human base mesh, rig and skin weights | [MakeHuman / MPFB](https://github.com/makehumancommunity/mpfb2) system assets | CC0 |
| Procedural infill buildings (Victorian brick rows on empty frontage) | Generated at load time to fill gaps in the OpenStreetMap footprints | Project licence |
| `assets/art/*` (cover art and references) | Supplied by the project owner | Project owner |
| `data/assets/*.json` (word and weapon proxies) | Generated for this project | Project licence |
| three.js r128 | [three.js](https://github.com/mrdoob/three.js) | MIT |

## Ground surfaces (`js/ground.js`)

1k diffuse / OpenGL normal / ARM maps, recompressed to JPEG quality 82.

| Asset | Source | Licence |
|---|---|---|
| `assets/tex/asphalt_02_{diff,nor,arm}.jpg` (road asphalt; already listed above) | [Poly Haven: Asphalt 02](https://polyhaven.com/a/asphalt_02) | CC0 |
| `assets/tex/concrete_pavement_{diff,nor,arm}.jpg` (sidewalk and plaza pavers) | [Poly Haven: Concrete Pavement](https://polyhaven.com/a/concrete_pavement) | CC0 |
| `assets/tex/concrete_floor_03_{diff,nor,arm}.jpg` (kerb stones) | [Poly Haven: Concrete Floor 03](https://polyhaven.com/a/concrete_floor_03) | CC0 |
| `assets/tex/snow_03_{diff,nor,arm}.jpg` (snow cover, trampled snow and slush) | [Poly Haven: Snow 03](https://polyhaven.com/a/snow_03) | CC0 |

### Underground (js/station.js)
| Asset | Source | License |
|---|---|---|
| `assets/station/old_mosaic_floor_*`, `dirty_tiles_*`, `painted_metal_shutter_*` | [Poly Haven](https://polyhaven.com) | CC0 |

### First-person body and weapons (js/fp.js)
| Asset | Source | Licence |
|---|---|---|
| `assets/people/fp-arms.glb` (first-person arms: hands worn as gloves, jacket sleeves, generated storm cuffs and shoulder tubes, 36-bone arm and finger rig) | [MakeHuman / MPFB](https://github.com/makehumancommunity/mpfb2) base mesh, `game_engine` rig and weights; sleeves fitted from the MakeHuman community asset `male_casualsuit05`. Built by `arms.mjs` (same pipeline as the scavengers). Fabric, leather and knit textures are generated at load time. | CC0 |
| `assets/props/sidearm.glb` (service pistol, wood grips; split at load time into frame and slide) | [Poly Haven: Service Pistol](https://polyhaven.com/a/service_pistol) by Mateusz Sadek | CC0 |
| Pump shotgun, patrol carbine, magazines, shells, muzzle flashes, smoke | Modelled procedurally in `js/fp.js` from the published dimensions of the generic types (no maker's marks). Poly Haven has no pump shotgun or carbine. | Project licence |

Weapon behaviour reference (figures used for capacity, reload steps and handling): 9 mm double-action service pistol, 8-round single-stack magazine with a heel release; 12-gauge pump-action, 18.5 in cylinder-bore barrel, 5+1, 2¾ in 00 buckshot (9 pellets, about 1,200–1,325 ft/s); 5.56 mm semi-automatic police patrol carbine, 14.5 in barrel, 30-round magazine.

### Station lettering (js/station.js)
| Asset | Source | Licence |
|---|---|---|
| `assets/station/fonts/Jost-500.woff2`, `Jost-600.woff2` (station-name lettering, stand-in for the TTC's Toronto Subway face) | [Jost](https://github.com/indestructible-type/Jost) by indestructible type, via `@fontsource/jost` 5.3.1 | SIL OFL 1.1 (`assets/station/fonts/OFL.txt`) |

The main game ships Three.js r128 and its example scripts from [three@0.128.0](https://www.npmjs.com/package/three/v/0.128.0) under the [MIT license](js/vendor/three-r128/LICENSE). The included meshoptimizer decoder is copyright 2016–2020 Arseny Kapoulkine under the [MIT license](js/vendor/three-r128/LICENSE.meshoptimizer).

## PATH 2067

- `assets/story/opening.mp4` and `opening.webp`: footage and audio recut from the project owner's `PATH-2067-share.mp4`, with a new Toronto blackout sequence. Rebuild with `uv run tools/bake-opening.py path/to/PATH-2067-share.mp4` and FFmpeg. Captions live in `js/story/opening.js`.
- The user supplied the Falcon Neo explosion flipbook at `assets/story/burst.png`. The game adds animated sparks, depth occlusion, light spill and audio. The sword uses the existing Poly Haven model in `assets/props`.
- `assets/story/weapons/sidearm.glb`, `smg.glb`, `shotgun.glb` and `grenade.glb`: original models of the generic types (full-size 9 mm service pistol, 9 mm submachine gun, 12-gauge pump-action, spherical fragmentation grenade), with no maker's marks. Geometry, edge wear and all texture maps are generated by `tools/build-weapons.mjs` from `tools/weapon-models/`. Proportions follow published figures for the types (about 210 to 220 mm overall and a 155 to 166 mm sight radius for the pistol, a 340 mm sight radius for the submachine gun, 70 mm shells). Poly Haven has no submachine gun or pump shotgun, and its service pistol scan is a single mesh, so no Poly Haven model is used for these. Project licence.
- Weapon, reload, blade and explosion sounds are synthesised at run time from the recipes in `js/story/weapon-data.js`. The reverb impulse responses are generated. No samples.
- Falcon Neo supplied the animated first-person Frenzy rig and the reach, bite and chew sounds in `assets/story/frenzy/`.
- Falcon Neo Illustration generated the original toasted pita diffuse and normal maps for the 3D wraps and both transparent boss portraits in `assets/story`. The characters are animated Three.js meshes.
- `assets/story/shawarma_maw.glb`: original Blender model and baked maps built by `tools/bake-shawarma.py` from the project owner's wrap reference and the Falcon Neo pita textures above. Project licence.
- `assets/story/food_court.glb`: original Falafel Split, Stack and Bowl Brute meshes with shared baked maps, generated locally in Blender by `tools/bake-food-court.py`. Project licence.
- `assets/story/toronto_man.glb`, `toronto_man.png`, `cityboyjj.glb` and `speaker_legend.glb`: local Blender character work from the supplied outfit, CityboyJJ and busker references, reusing the CC0 MakeHuman base and skin from `assets/people/scavenger-a.glb`. Wardrobe, speaker, textures and renders by `tools/bake-toronto-man.py`. Project licence.
- Falcon Neo also built the food court chair, café table and crinkled foil cuff in Blender. The three GLBs in `assets/story` include their own colour, normal, roughness and metallic maps. The first-person swipe uses the existing fish knife prop.
- Anton and IBM Plex Mono are bundled locally via Fontsource under the SIL Open Font License. See [Anton](assets/story/anton-LICENSE.txt) and [IBM Plex Mono](assets/story/ibm-plex-mono-LICENSE.txt).
- Story reuses the Scrawl station kit, sidearm model and audio synth. The four locations are fictionalized for play. The linked moodboard references are for study only.
