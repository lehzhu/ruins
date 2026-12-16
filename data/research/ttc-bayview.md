# Bayview station (TTC Line 4 Sheppard): research for `js/station.js`

Compiled 2026-12-15 for the `bayview` variant of the underground level.

## How this was gathered, and how far to trust it

- This session could **search** the web but could **not open pages**: every content host (en.wikipedia.org, transittoronto.ca, ttc.ca, commons.wikimedia.org, flickr, youtube) was outside the session's network allowlist. So each fact below comes from the search engine's extract of the cited page, not from reading the full page or looking at a photograph.
- No photograph of the real station was viewed. The only images used were the four trailer frames (`ref/f1.png`, `f10.png`, `f19.png`, `f22.png`), which show a rendition of the real station.
- Each row carries a confidence tag:
  - **S** = stated by the cited source (search extract).
  - **T** = seen in the trailer frames only.
  - **M** = from the model's memory of photographs, **not verified this session**. Treat as a guess to be checked against photos.
- To verify the **M** rows, allow `en.wikipedia.org`, `commons.wikimedia.org`, `transittoronto.ca`, `www.ttc.ca`, `panya.ca`, `joeclark.org`, `cptdb.ca` and re-run the research. The most useful single page is the Commons category (`Bayview Station Platform, 2021.jpg`, `TTC Bayview Station 1.jpg`, `Bayview TTC *.jpg`).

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
| Exact position of the fare line: **not found**. Placed in the west concourse between the platform stairs and the street stairs, since the staffed entrance is there and the east entrance is "automatic". | inferred | - |

## 2. Finishes, colours, signage

| Fact | Conf. | Source |
|---|---|---|
| Sheppard-line style is spartan: **glass and concrete predominate, with ceramic tile and terrazzo** in public areas. Line-wide review mentions warm coloured tile and patterned terrazzo floors. | S | https://transittoronto.ca/subway/stations/004-sheppard-subway/bayview.shtml · https://transittoronto.ca/subway/5110.shtml |
| Sheppard station names are **not sandblasted into tile**: the name is on **concrete** walls. | S | https://joeclark.org/appearances/atypi/2007/TTC/transcript/ |
| Trackside walls: board-formed exposed concrete with a continuous magenta-purple stripe, and a small white plaque reading BAYVIEW in black capitals. | T | `ref/f1.png` |
| Enclosure and end walls: white square glazed tile, roughly 0.3 m module, dark grout. | T | `ref/f10.png`, `ref/f19.png` |
| Platform floor: pale, glossy, large-module finish; continuous yellow tactile strip at the platform edge. | T | `ref/f1.png`, `ref/f10.png` |
| All subway platforms have a **yellow tactile edge**; do not stand on it except to board. Width: not found (0.6 m used). | S | https://cdn.ttc.ca/-/media/Project/TTC/DevProto/Documents/Home/FAQ/Accessible_Travel.pdf |
| Ceiling over the platform: linear metal slat ceiling running along the platform; a continuous strip of fluorescent light above each platform edge beside a black sign band with a magenta top stripe. | T | `ref/f1.png`, `ref/f10.png` |
| Columns and elevator fronts clad in stainless steel; a numeral on a black plate on the column. | T | `ref/f10.png`, `ref/f22.png` |
| **Line 4 colour**: purple. Wikipedia's TTC template uses `#A21A68`. Not an official TTC value; forum posts say printed guides and station signs use slightly different purples. | S | https://wikipedia.com/wiki/Module:Adjacent_stations/TTC · https://urbantoronto.ca/forum/threads/sheppard-line-purple.5806/ |
| Lines were numbered in 2014; Sheppard became Line 4. | S | https://www.ttc.ca/news/2014/March/New-TTC-signage-colour-coded-line-numbers-to-ease-subway-station-navigation |
| **Station-name typeface**: the Toronto Subway face, a geometric sans from 1954 (capitals, numerals, ampersand, period, apostrophe, arrow; designer unknown). Used for station names at stations built from 2002, including Line 4. The only digital version is commercial (Quadrat, David Vereschagin). | S | https://en.wikipedia.org/wiki/Toronto_Subway_(typeface) · https://joeclark.org/appearances/atypi/2007/TTC/inscribed/ |
| **Directional signs** on the Sheppard line use a Helvetica-like face ("fake Helvetica" in Joe Clark's words); older directional signs use white characters on a dark ground. | S | https://joeclark.org/design/signage/TTC/TPB/ |
| Overhead band signs: black, white mixed-case text, magenta stripe along the top edge, green triangle marker. | T | `ref/f10.png` |
| Signage at Bayview is consistent with the other Sheppard stations. | S | https://transittoronto.ca/subway/stations/004-sheppard-subway/bayview.shtml |

Font decision: **Jost** (SIL OFL 1.1, by indestructible type) is bundled as the stand-in for the Toronto Subway face, set in tracked capitals. It is a geometric sans in the same Futura family of forms. Files: `assets/station/fonts/Jost-500.woff2`, `Jost-600.woff2`, licence `OFL.txt`. Directional text uses the system Helvetica/Arial stack.

## 3. Public art

| Fact | Conf. | Source |
|---|---|---|
| **"From Here Right Now"**, Panya Clark Espinal, 2002, commissioned by the TTC under the Sheppard Subway public art programme. | S | https://panya.ca/works_from_here_right_now.php · https://en.wikipedia.org/wiki/Bayview_station_(Toronto) |
| **Twenty-four images** of everyday objects (the artist names a ladder, a stopwatch and an umbrella; titles also include a waterlily and stairs) and simple geometric shapes, on walls and floors throughout the station. | S | https://panya.ca/works_from_here_right_now.php |
| Technique is **anamorphosis**: each image was hand-drawn, then projected onto the walls and floors of a 3D computer model of the station from a chosen viewpoint. Seen head on it is distorted; from one position it resumes normal proportions. Images spill over corners and from wall to floor. | S | https://panya.ca/works_from_here_right_now.php · https://weburbanist.com/2010/05/08/perspective-puzzle-anamorphic-art-in-the-toronto-subway/ |
| Materials: **waterjet-cut porcelain tile** on walls and **custom terrazzo** in floors, installed by Gem Campbell Terrazzo & Tile. | S | https://en.wikipedia.org/wiki/Bayview_station_(Toronto) · https://en.wikipedia.org/wiki/Toronto_subway_public_art |
| The artist's intent: to heighten awareness of movement and travel through everyday spaces. | S | https://panya.ca/works_from_here_right_now.php |
| The work put the station on BootsnAll's 2011 list of the world's most beautiful subway stops. | S | https://en.wikipedia.org/wiki/Bayview_station_(Toronto) |
| A flat ochre-yellow shape on a white tile wall beside the stairs. | T | `ref/f22.png`, `ref/f1.png` |
| Line style is a dark outline, some shapes filled with flat colour. | M | - |

What the build does: 17 placements of 15 original line drawings (key, kettle, mitten, paper boat, light bulb, scissors, wrench, bicycle, chair, comb, cube, ring, cone, spiral, steps), drawn procedurally in `station.js`. None reproduce the artist's drawings, and the real station has 24. Each is projected from a chosen eye point onto the real wall and floor planes, so it is stretched across the corner and resolves only from that spot, as in the original technique. `level.art` lists each eye point.

## 4. Lighting and ceiling

| Fact | Conf. | Source |
|---|---|---|
| Designated Waiting Areas have **brighter lighting** than the rest of the platform; the design standard also asks for the platform edge to be lit to a higher level than the waiting area. | S | https://www.ttc.ca/riding-the-ttc/safety-and-security/Designated-Waiting-Area-DWA · https://assets.metrolinx.com/image/upload/v1743184391/Documents/Engineering/Subway_Station_Architecture_Design_Standard_DS-09_v2_1.pdf |
| Continuous fluorescent strip over each platform edge; slat ceiling between. | T | `ref/f1.png`, `ref/f10.png` |
| Concourse ceiling type: not found. A lay-in metal panel ceiling with recessed fluorescent troffers is used. | M | - |

## 5. Rolling stock

| Fact | Conf. | Source |
|---|---|---|
| Line 4 runs **four-car Toronto Rocket** sets (Bombardier, built in Thunder Bay). T1 cars ran before. | S | https://en.wikipedia.org/wiki/Toronto_Rocket · https://en.wikipedia.org/wiki/Line_4_Sheppard |
| Car length **23.190 m** (cab car), **22.860 m** (intermediate cars). | S | https://cptdb.ca/wiki/index.php/Bombardier_Toronto_Rocket · https://www.ttc.ca/transparency-and-accountability/Operating-Statistics/operating-statistics-2014/toronto-rocket-subway-trains |
| Width **3.137 m**. (A TTC statistics page prints 3.137 m under "height", and one table gives 2.620 m; 3.137 m matches the 3.14 m width of the earlier H and M cars and the CPTDB infobox, so it is taken as the width.) | S, reconciled | https://en.wikipedia.org/wiki/Toronto_Rocket · https://cptdb.ca/wiki/index.php/Bombardier_Toronto_Rocket |
| Height about **3.65 m** over rail (T1-based figure). | S | https://transittoronto.ca/subway/5511.shtml |
| Track gauge **1,495 mm**. | S | https://en.wikipedia.org/wiki/Toronto_Rocket |
| **Four doorways per side**, each 1.5 m wide with a stanchion either side. | S | https://en.wikipedia.org/wiki/Toronto_Rocket · https://www.ttc.ca/transparency-and-accountability/Operating-Statistics/operating-statistics-2014/toronto-rocket-subway-trains |
| The train is one continuous space: **open gangways** between cars. | S | http://www.railpictures.ca (Toronto Rocket interior photo caption) · https://urbantoronto.ca/news/2010/10/articulated-toronto-rocket-ttc-subway-trains-unveiled-downsview-station.4789 |
| Seats: 64 in a cab car, 68 in an intermediate car; two multi-purpose areas per car with three fold-down seats each. | S | https://www.ttc.ca/transparency-and-accountability/Operating-Statistics/operating-statistics-2014/toronto-rocket-subway-trains |
| Streamlined nose, the first on the system; welded smooth body sides without rivets. | S | https://urbantoronto.ca/news/2011/05/doors-open-ttcs-new-toronto-rocket.941 |
| Destination and run-number signs are orange LED. | S | https://cptdb.ca/wiki/index.php/Bombardier_Toronto_Rocket |
| Interior: **white walls and ceiling**, silver doors, grey floor with red textured markings; red sheaths on stanchions (mock-up); blue light marking multi-purpose areas (mock-up). | S | https://transittoronto.ca/subway/5512.shtml |
| Seat colour: red fabric, blue for priority seats (the T1 used red velour and blue velour at wheelchair positions). | S for T1, M for TR | https://en.wikipedia.org/wiki/T_series_(Toronto_subway) |
| Exterior livery: unpainted stainless body, dark window band, thin red stripe at the roof line, cab mask black above and red below. | M | - |
| Floor height above rail: not found; about 1.1 m assumed. In the game the pit is one voxel (1 m) deep, so the rail head sits at 0.2 m and the car floor at 1.03 m. | - | - |

## 6. Station furniture and safety equipment

| Fact | Conf. | Source |
|---|---|---|
| **Designated Waiting Area (DWA)** on every platform: a Passenger Assistance Intercom, benches, enhanced lighting, CCTV watched by station staff, and a payphone. | S | https://www.ttc.ca/riding-the-ttc/safety-and-security/Designated-Waiting-Area-DWA |
| The DWA sign is **black and white and reads "DWA"**; the intercom has **two buttons**. | S | https://staging2.ttc.ca/-/media/Project/TTC/DevProto/Documents/Home/Wheel-Trans/FOS_Travelling_Handbook_Accessible_2022-01-11_R3.pdf |
| **Emergency power cut** cabinet at **each end of every platform, marked by a blue light**; cuts traction power in both directions. | S | http://www.ttc.ca/Riding_the_TTC/Safety_and_Security/Travelling_Safely.jsp · https://en.wikipedia.org/wiki/Toronto_subway |
| Intercoms are also at every elevator. | S | https://www.ttc.ca/riding-the-ttc/safety-and-security/Designated-Waiting-Area-DWA |
| Blue lamps above red wall cabinets on the platform end wall; a grey service door; a dark window to a staff room. | T | `ref/f10.png`, `ref/f19.png` |
| **Waste bins**: in 2005 the TTC removed about 1,600 garbage cans and 400 recycling bins from platforms as a security measure and bought 375 containers with **stainless steel frames holding clear plastic bags**, placed at entrances and on mezzanines. By 2008 it was reconsidering platform bins; commentators describe open-top clear-bag bins in stations. | S | https://www.securityinfowatch.com/critical-infrastructure/news/10608683/toronto-transit-removes-subway-garbage-cans-to-protect-against-terror-strike · https://spacing.ca/toronto/2009/01/14/trash-bins-on-subway-platforms/ · https://stevemunro.ca/2008/03/08/the-look-of-the-ttc/ |
| **Fare gates**: Scheidt & Bachmann paddle gates were installed system-wide from 2016 (paused in 2018 over motor failures, later completed). Before that, stations used tripod turnstiles and a collector booth. Dimensions: not found. | S | https://www.blogto.com/city/2015/12/new_fare_gates_coming_to_the_ttc_this_february/ · https://dailyhive.com/toronto/ttc-stop-installation-new-fare-gates-2018 |
| Fare gate cabinet about 1.0 m high, 0.2 to 0.3 m wide, 1.9 m long, with a pair of glass paddles and a coloured status light; one wider accessible aisle. | M | - |
| Collector booth of 2002: stainless steel and glass kiosk on the fare line. | M | - |
| Unstaffed entrances used full-height rotating gates. | M | - |
| Benches: stainless steel, perforated seat and back with dividers. | M | - |
| Free daily newspaper boxes stood at many station entrances until the papers folded (2019 to 2020). | M | - |
| 2014 wayfinding: black signs, white text, numbered line bullet in the line colour. | S | https://www.ttc.ca/news/2014/March/New-TTC-signage-colour-coded-line-numbers-to-ease-subway-station-navigation |

## 7. Where the research and the trailer disagree, and what was built

| Topic | Trailer | Reality | Built |
|---|---|---|---|
| Platform | Looks like one platform against a wall | Island platform, track both sides | Island, 96 m long (a four-car Rocket is 92 m), 11 m wide |
| Concourse | Shop-lined corridor in the previous build | No retail found; west concourse with fare line, east concourse unstaffed | Two concourses, no shops |
| Street | A short stair to a door | Glazed pavilion with angled overhanging roof at the north-east corner | Pavilion over the stairwell; north-west and south-east entrances exist but are shuttered and snowed in |
| Bins | Square steel can in the previous build | Stainless hoop frames with clear bags | Clear-bag frames, in pairs (litter, recycling) |
| Train | Two short generic cars | Four-car Toronto Rocket, open gangways | Four cars, 23 m each, 3.14 m wide, walk-through |
| Mood | Night, snow, dead tubes | - | Kept |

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
| Clear-bag bin | 0.46 diameter, 0.92 high | memory, unverified |
| Bench | 1.8 x 0.5, seat at 0.45 | memory, unverified |
| Wall tile module | 0.333 | trailer |
| Terrazzo panel | 1.5 | assumed |

## 9. Reference viewpoints for comparison screenshots

No real photographs could be opened, so comparisons use the trailer frames, which depict the real station, plus the views named in the sources.

| View | Reference | Test-page view name |
|---|---|---|
| Along the platform edge, concrete trackside wall with BAYVIEW plaque | `ref/f1.png` | `f1` |
| Platform end wall: tile, blue lamps over red cabinets, door, window | `ref/f10.png`, `ref/f19.png` | `f10`, `f19` |
| Foot of the stairs with elevator front and yellow art on tile | `ref/f22.png` | `f22` |
| Platform, looking along the island (Commons "Bayview Station Platform, 2021") | not viewable | `plat` |
| Mezzanine and main entrance stairwell (Station Fixation photos) | not viewable | `mezz`, `exitstair` |
| Entrance pavilion (Wikipedia description) | not viewable | `pavilion` |
| An anamorphic drawing from its sweet spot and from the side | panya.ca description | `art1`, `art1side` |
