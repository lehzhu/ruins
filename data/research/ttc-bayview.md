# Bayview station (TTC Line 4 Sheppard): research for `js/station.js`

Compiled 2026-12-15 for the `bayview` variant of the underground level.

## How this was gathered, and how far to trust it

Two passes.

- **Pass 1** could only search: every fact came from a search extract, and no photograph was seen.
- **Pass 2 (verification)** opened the pages and looked at real photographs. Read directly: the Wikipedia articles for Bayview station and the Toronto Rocket (wikitext), Transit Toronto's Bayview station page, its Toronto Rocket page, the TTC's Bayview station page, and the **TTC station plan PDF** hosted by Transit Toronto (8 pages: platform, both concourses, street).
- **Photographs viewed** (all listed in section 10): nine Transit Toronto photos of Bayview dated 19 Jan 2017, two Transit Toronto Toronto Rocket photos (a four-car Line 4 set at Don Mills, and the interior), and one Wikimedia Commons photo of the Bayview platform (2014).
- **Still not seen.** Wikimedia Commons throttled this session's shared address (HTTP 429, retry after 600 s) after one file, so 31 of the 32 files in `Category:Bayview station (Toronto)` were not downloaded, including "Station name at Bayview station" and "Bayview Station Platform, 2021". `cptdb.ca` answers with a JavaScript challenge and could not be read. No photograph of the west (fares) concourse fare line was found anywhere.

Confidence tags: **P** = seen in a photograph or the TTC plan this session (file named). **S** = stated by the cited page. **M** = memory or inference, still unverified.

## Correction to the brief

The brief names the artwork "From Here Over the Horizon". Every source found gives the title as **"From Here Right Now"** (Panya Clark Espinal, 2002). The build and this document use the verified title.

## 1. Layout

| Fact | Conf. | Source |
|---|---|---|
| Opened with the Sheppard line in November 2002. Sources differ on the day: Transit Toronto's database header and Wikidata say 22 Nov; Transit Toronto body text, Wikipedia and CPTDB say 24 Nov. | S | https://transittoronto.ca/subway/stations/004-sheppard-subway/bayview.shtml · https://en.wikipedia.org/wiki/Bayview_station_(Toronto) · https://www.wikidata.org/wiki/Q812633 |
| Address 550 Sheppard Ave E, at Bayview Ave. | S | https://en.wikipedia.org/wiki/Bayview_station_(Toronto) |
| **Three levels**: street entrance, underground concourse, platform. | S | https://www.ttc.ca/subway-stations/bayview-station · https://cptdb.ca/wiki/index.php/Toronto_Transit_Commission_Bayview_Station |
| **Single centre (island) platform**, a track on each side. | S | https://cptdb.ca/wiki/index.php/Toronto_Transit_Commission_Bayview_Station · https://transittoronto.ca/subway/5110.shtml |
| Built **cut and cover**. | S | https://cptdb.ca/wiki/index.php/Toronto_Transit_Commission_Bayview_Station |
| Architect: Stevens Group Architects. | S | https://www.stationfixation.com/2014/11/bayview.html |
| **Main entrance**: east side of Bayview Ave, 16 m north of Sheppard Ave E (the north-east corner). Stairs, escalators and elevator down to the main (west) concourse; a second elevator goes from that concourse to the platform. Fully accessible. | S | https://transittoronto.ca/subway/stations/004-sheppard-subway/bayview.shtml · https://en.wikipedia.org/wiki/Bayview_station_(Toronto) |
| **Secondary entrance**: west side of Bayview (north-west corner), stairs only. | S | same Transit Toronto page · CPTDB |
| **Automatic (unstaffed) entrance**: south side of Sheppard Ave E, 126 m east of Bayview (near Kenaston Gardens), stairs and elevator to the platform. TTC lists it as the east concourse. | S | same Transit Toronto page · https://www.ttc.ca/subway-stations/bayview-station |
| TTC lists a **west concourse and an east concourse**. | S | https://www.ttc.ca/subway-stations/bayview-station |
| **No bus terminal or loop.** Riders transfer at street stops to the 11 Bayview and 185 Sheppard Central just outside the entrances. | S | https://cptdb.ca/wiki/index.php/Toronto_Transit_Commission_Bayview_Station |
| Entrance pavilion: high ceiling, extensive glazing, angled roofs that overhang the structure, evoking mid-century architecture. | S | https://en.wikipedia.org/wiki/Bayview_station_(Toronto) |
| The station is described as capacious and overbuilt for its ridership; a contemporary review noted "unorthodox angles". | S | https://www.stationfixation.com/2014/11/bayview.html · https://transittoronto.ca/subway/5119.shtml |
| Sheppard stations were built for six-car trains; part of each platform is blocked off because only four-car trains run. | S | https://en.wikipedia.org/wiki/Line_4_Sheppard |
| Design platform length for Sheppard-line stations: **155 m**; station structure about 10 m longer. (From a 2012 City document about extension stations, taken as the line standard.) | S | https://www.toronto.ca/legdocs/mmis/2012/cc/bgrd/CC20_1_app3_9.pdf |
| Depth below grade: **not found**. | - | - |
| Fare line: across the middle of the west (fares) concourse, between the platform escalators and the street stairs; see section 3. | P | TTC station plan |

## 2. Finishes, colours, signage (verified against photographs)

| Fact | Conf. | Source |
|---|---|---|
| "Glass and concrete predominate, with ceramic tiles and terrazzo covering the public areas. The station walls are bare concrete with the station names mounted on plastic panels on the wall." Platforms are described as deep. | S | https://transittoronto.ca/subway/stations/004-sheppard-subway/bayview.shtml |
| **Trackside walls**: board-formed grey concrete in vertical panels about 1.2 m wide, with one continuous magenta band about 0.15 m deep, roughly 1.6 m above platform level. Framed advertising panels and small yellow notices are fixed to it. | P | `ttc-bayview-westbound-platform-20170119.jpg`, `ttc-bayview-eastbound-platform-20170119.jpg`, Commons `Bayview_TTC_platform_16020054658.jpg` |
| **Station name on the wall**: a pale grey panel with a thin dark frame and black capitals in the Toronto Subway face, mounted just under the magenta band. Seen clearly at Don Mills on the same line; at Bayview the panel is visible but in shadow. | P (Don Mills), partly P (Bayview) | `ttc-6171-don-mills-20170408.jpg` |
| **Platform edge band**: a charcoal fascia hung at the ceiling edge with a magenta stripe along its top, white Helvetica-style text ("Sheppard Subway" small, "West to Sheppard-Yonge" large and bold, arrow at left), the station name repeated in mixed case, and a continuous row of fluorescent fixtures behind it. | P | `ttc-bayview-westbound-platform-20170119.jpg`, `ttc-6171-don-mills-20170408.jpg` |
| **Platform ceiling**: cream-white linear metal slats running the length of the platform, slats roughly 0.1 m wide with narrow dark gaps. Over the tracks the soffit is bare concrete. Above the central structures it is open to black steel framing. | P | same three platform photos |
| **Platform floor**: pale grey-white terrazzo tiles about 0.6 m square, glossy. A dark three-stripe guide band (dark, brown-grey, dark) runs lengthwise beside the central structures. Yellow tactile strip about 0.6 m wide at each edge. | P | `ttc-bayview-westbound-platform-20170119.jpg`, Commons 2014 photo |
| **Central structures** (stair enclosures, service rooms): white square glazed tile about 0.2 m, grey grout, low stone base, stainless or aluminium bulkheads above about 2.4 m. | P | platform and concourse photos |
| **Columns**: a large round column clad in polished stainless steel stands by the stairs. Large flat stainless panels clad piers in the east concourse. | P | Commons 2014 photo, `ttc-bayview-stairs-and-watch-20170119.jpg` |
| **Concourse and passage ceilings**: exposed painted concrete soffit, with twin-tube fluorescent fixtures hung on rods, galvanised ducts, conduit, and cylindrical stainless pendants. No lay-in grid. | P | `ttc-bayview-optical-stair-20170119.jpg`, `ttc-bayview-stairs-and-watch-20170119.jpg`, `ttc-bayview-kenaston-concourse-20170119.jpg` |
| **Concourse floors**: large pale terrazzo tiles with metal expansion strips; flat coloured terrazzo patches (green) are part of the artwork. Walls are the same 0.2 m white tile to about 3 m. | P | same |
| **Wayfinding signs**: black, a thin red or magenta line along the top, white pictogram squares, white Helvetica-style text; EXIT in a red box. Wall-mounted versions on tile. "DWA Designated Waiting Area" hangs as a black sign with white lettering. | P | concourse photos, Commons 2014 photo |
| **Lifts**: stainless frames with glazed doors and glazed sides, a black "Elevator" header with blue pictograms, and a round orange lamp at the head on the platform. | P | `ttc-bayview-eastbound-platform-20170119.jpg`, `ttc-bayview-stairs-and-watch-20170119.jpg` |
| **Line 4 colour** `#A21A68` in Wikipedia's line template; the Bayview article's map marker uses `#B32078`. Neither is an official TTC value. | S | https://en.wikipedia.org/wiki/Bayview_station_(Toronto) |
| Station names from 2002 use the Toronto Subway face; directional signs use a Helvetica-like face. | S | https://en.wikipedia.org/wiki/Toronto_Subway_(typeface) · https://joeclark.org/design/signage/TTC/TPB/ |

Font decision is unchanged: **Jost** (SIL OFL 1.1) stands in for the Toronto Subway face.

## 3. Layout from the TTC station plan

Source for every row: https://transittoronto.ca/subway/stations/images/ttc-bayview-plan-20170101.pdf (conf. P), with the TTC and Transit Toronto pages for the text.

| Fact |
|---|
| Platform, west to east: lift to the fares concourse, a bank of **two escalators**, a bank of **two stair flights**, lift to the pedestrian concourse. Eastbound track on the south side, westbound on the north. |
| **West (fares) concourse**: an irregular, angled room. Two escalators and a lift go down to the platform at its south-east end. The fare line (collector booth, fare gate, accessible fare gate) crosses the middle. At the north-west end a bank of escalator, stair, escalator and a lift go up to the main entrance; a separate stair goes to the west side of Bayview Ave. |
| **East (pedestrian) concourse**: stairs and a lift down to the platform, and stairs and a lift up to the street. **The automatic entrance's fare gates are at street level**, so this concourse has none. |
| **Street**: main entrance building at the north-east corner, at an angle to the streets, with accessible doors; a small stair entrance on the west side of Bayview; the automatic entrance on the south side of Sheppard near Kenaston Gardens. |
| Four lifts in total. Escalators run both ways between the main entrance and the concourse, and both ways between the concourse and the platform. Source: https://www.ttc.ca/subway-stations/bayview-station |
| The unused east end of the platform shell was made into a control room for the crossover east of the station. Source: https://transittoronto.ca/subway/stations/004-sheppard-subway/bayview.shtml |
| Main entrance: flat, deep canopy roof with a pale soffit sailing past tall glazing, round concrete columns, a lower wing in buff brick with a shallow overhanging roof, limestone boulders in the planting, a black name band over the doors and a pylon sign. Inside, the stairwell has white tile, a **timber slat ceiling** and hanging cylindrical lights. Photos: `ttc-bayview-station-entrance-20170119.jpg`, `ttc-bayview-station-entrance-moth-20170119.jpg` |

## 4. Public art (verified)

| Fact | Conf. | Source |
|---|---|---|
| "From Here Right Now", Panya Clark Espinal, 2002; 24 anamorphic images of everyday objects (the article names a ladder, pocket watch, apple and stairway); installed by Gem Campbell Terrazzo & Tile; rendered in porcelain tile and terrazzo. | S | https://en.wikipedia.org/wiki/Bayview_station_(Toronto) · https://transittoronto.ca/subway/stations/004-sheppard-subway/bayview.shtml |
| **Line style**: thick black outlines like loaded brush strokes, width swelling and thinning, with drips and blobs; not a thin even line. On walls the black is cut into the white tile; on floors it continues in dark terrazzo. | P | all five interior photos |
| **Colour**: each piece has one flat tilted square of coloured tile beside or behind it (yellow, red, blue on walls; green terrazzo on floors). The shapes themselves are not filled. | P | `ttc-bayview-kenaston-concourse-20170119.jpg` (yellow, green), `ttc-bayview-stairs-and-watch-20170119.jpg` (red), `ttc-bayview-station-entrance-moth-20170119.jpg` (blue) |
| **Placement**: on tiled structure walls beside the platform edge and spilling onto the floor; on concourse and passage walls and floors; high on the entrance stairwell walls across an inside corner. | P | same, plus both platform photos |
| Subjects seen: stairs, pocket watch, ladder, a figure with a round head, a pear or apple, a moth, an animal shape on the floor. | P | same |

Built: 17 placements of 15 **original** drawings (key, kettle, mitten, paper boat, light bulb, scissors, wrench, bicycle, chair, comb, cube, ring, cone, spiral, desk lamp, stepped block). None reproduce the artist's drawings; the real count is 24. After this pass the strokes are brush-like, shape fills are gone, and each piece has one tilted coloured square, as photographed.

## 5. Rolling stock (verified)

| Fact | Conf. | Source |
|---|---|---|
| Four-car Toronto Rocket sets on Line 4; Bombardier Movia family, built in Thunder Bay, in service from 2011. | S | https://en.wikipedia.org/wiki/Toronto_Rocket |
| **Sides**: unpainted stainless steel with **no stripe**. Each window sits in its own black gasket with rounded corners. Red fleet number beside the cab door. Blue light and wheelchair symbol at the accessible doorway. Dark roof. | P | `ttc-6171-don-mills-20170408.jpg` |
| **Front**: a black mask covers the windscreen and upper nose and sweeps down the corners; silver apron below with the operator's mark on a plate; headlights low at the corners; marker lights at the roof line (blue-white leading, red trailing); amber LED destination at top centre. | P | `ttc-bayview-eastbound-platform-20170119.jpg`, `ttc-bayview-westbound-platform-20170119.jpg` |
| **Interior**: cream-white walls and ceiling; dark red fabric seats on white shells, both transverse and longitudinal; blue fold-down priority seats; stainless poles with maroon sheaths; yellow hand straps; grey floor with red guide lines; open gangways the length of the train. | P | `toronto-rocket-interior-20170119.jpg` |
| Dimensions as in pass 1: 23.19 / 22.86 m long, 3.137 m wide, about 3.65 m high, four 1.5 m doorways a side, 1,495 mm gauge. | S | https://en.wikipedia.org/wiki/Toronto_Rocket · https://transittoronto.ca/subway/5511.shtml |

Built differences that remain: the nose is a flat-faced box, not the real curved cab; seats are all longitudinal; the operator's mark is a plain red bar.

## 6. Furniture and equipment

| Fact | Conf. | Source |
|---|---|---|
| DWA: intercom, benches, brighter light, cameras, payphone; black and white "DWA" sign. | S, sign P | https://www.ttc.ca/riding-the-ttc/safety-and-security/Designated-Waiting-Area-DWA · Commons 2014 photo |
| Emergency power cut at each platform end under a blue light. | S | http://www.ttc.ca/Riding_the_TTC/Safety_and_Security/Travelling_Safely.jsp |
| **Bins**: a row of square steel-frame units with blue hoods and white labels, standing against the wall of the passage. | P | `ttc-bayview-optical-stair-20170119.jpg` |
| **Bench**: one bench by the stairs with a brown seat and back on a grey base (small in frame). Street bench is grey metal slats. | P, low detail | Commons 2014 photo, `ttc-bayview-station-entrance-20170119.jpg` |
| A grey task chair stands abandoned in the east concourse in the 2017 photo. | P | `ttc-bayview-kenaston-concourse-20170119.jpg` |
| A lit retail kiosk faces the east concourse. | P | `ttc-bayview-stairs-and-watch-20170119.jpg` |
| Stairs: two flights wide with stainless handrails and a centre rail; escalators have round stainless newel drums and stainless balustrades. | P | concourse photos |
| **Fare gates and collector booth**: the plan confirms a booth, a fare gate and an accessible gate on the west concourse fare line. No photograph was found, so their form in the build (paddle gates, stainless and glass booth) is still from memory. | S for existence, **M** for form | plan PDF |
| Newspaper boxes at the entrance: none visible in the 2017 entrance photo. Kept as dressing, unverified. | **M** | - |

## 7. What changed in the build after verification

| Topic | Before | After |
|---|---|---|
| Wall tile | 0.33 m | 0.2 m, whiter |
| Platform and concourse floor | grey, wet | paler 0.75 m terrazzo tiles, guide band added |
| Trackside concrete | dark | lighter grey |
| Platform slats | grey steel, narrow | cream, 0.1 m wide |
| Columns | square voxel piers with numerals | round polished stainless cladding (collider added) |
| Concourse ceilings | lay-in grid with troffers | bare soffit, twin-tube pendants on rods, ducts |
| Concourse walls | magenta line | none; stone base |
| Edge band text | "Line 4 Sheppard / Westbound to..." | "Sheppard Subway / West to Sheppard-Yonge" |
| West platform bank | escalator and stair | two escalators with stainless decks |
| Street stair | escalator and stair | escalator, stair, escalator |
| East concourse | rotating gates and a grille in a passage | no gates; lift and a two-flight stair to the street, grille at the top |
| Lifts | tiled blocks | stainless and glass cladding |
| Pavilion | two tilted dark roofs | one deep pale canopy on round columns, timber slat ceiling, brick wing, boulders, name band and pylon |
| Art | thin even lines, filled shapes | brush strokes, one tilted colour square each |
| Bins | round hoop frames in pairs | square frames with blue hoods in rows of three |
| Bench | perforated stainless | timber slats on steel legs |
| Train | red roof-line stripe, black window band, white interior, red nose | plain stainless, gasketed windows, black mask over silver apron, cream interior, maroon poles and seats |

Still different from reality, by choice or limit: the west concourse sits over the west end of the platform and is rectangular (the real one is an angled room west of it); the game keeps night, snow and failing tubes; the pit is 1 m deep.

## 8. Dimensions used in the build

All in metres; game units are metres and voxels are 1 m.

| Item | Value | Basis |
|---|---|---|
| Layout as built | +x is west. Island platform x -48..48, z 0..11, y 1. West concourse x 12..48 at y 6 (stair and escalator bank x 14..24, lift x 28..32, fare line x 34). North passage and street stair x 38..44, z 15..32. Pavilion x 36..46, z 22..40 at y 11. East concourse x -48..-40 at y 6. | section 1 |
| Usable platform length | 96 | four cars of 23.19 / 22.86 = 92.1, plus margin; real platform shell is 155 with the rest walled off |
| Platform width | 11 | not found; sized so 3 m remains each side of the stair bank |
| Platform to ceiling slats | 3.36 | trailer proportion |
| Track pit depth | 1.0 | voxel grid (real about 1.1 plus track slab) |
| Gap, platform edge to car side | 0.10 | - |
| Tactile edge strip | 0.60 | TTC standard is about 0.6; width not confirmed |
| Car | 23.0 long, 3.14 wide, floor at +1.03, roof at +3.60 | section 5 |
| Doorway | 1.5 wide, 1.95 high, four per side at 5.75 centres | section 5 |
| Fare gate cabinet | 1.9 x 0.26 x 1.02 high, 0.62 clear aisle (0.92 accessible) | memory, unverified |
| Bin | 0.36 square frame, 0.92 high | 2017 passage photo, size estimated |
| Bench | 2.4 x 0.46, seat at 0.45 | size estimated |
| Wall tile module | 0.2 | photographs |
| Terrazzo tile | 0.75 | photographs (about 0.6 to 0.9) |

## 9. Comparison sheets

Real photograph on the left, build on the right, in `/tmp/claude-0/s/585740958060/scratchpad/station3/`: `cmp-platform.png`, `cmp-concourse.png`, `cmp-entrance-train.png`.

## 10. Photographs and documents viewed

| File | Page |
|---|---|
| `ttc-bayview-eastbound-platform-20170119.jpg`, `ttc-bayview-westbound-platform-20170119.jpg`, `ttc-bayview-optical-stair-20170119.jpg`, `ttc-bayview-stairs-and-watch-20170119.jpg`, `ttc-bayview-kenaston-concourse-20170119.jpg`, `ttc-bayview-station-entrance-20170119.jpg`, `ttc-bayview-station-entrance-moth-20170119.jpg` (James Bow, Transit Toronto collection) | https://transittoronto.ca/subway/stations/004-sheppard-subway/bayview.shtml (images under https://transittoronto.ca/photos/images/) |
| `ttc-6171-don-mills-20170408.jpg` (Robert Lubinski), `toronto-rocket-interior-20170119.jpg` (James Bow) | https://transittoronto.ca/subway/5511.shtml |
| `Bayview_TTC_platform_16020054658.jpg` | https://commons.wikimedia.org/wiki/File:Bayview_TTC_platform_16020054658.jpg |
| TTC station plan, 8 pages | https://transittoronto.ca/subway/stations/images/ttc-bayview-plan-20170101.pdf |

Downloaded but not viewed: `ttc-bayview-bicycle-20170119.jpg`, `ttc-bayview-station-westentrance-20170119.jpg`, `ttc-5381-6-sb-from-glencairn-20170920.jpg`.
