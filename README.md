# PATH 2067

![The PATH food court in round one](docs/screenshots/play.jpg)

[Title screen](docs/screenshots/title.jpg) · [Aiming](docs/screenshots/aim.jpg) · [Knife swipe](docs/screenshots/swipe.jpg) · [Round 5](docs/screenshots/boss5.jpg) · [Round 10](docs/screenshots/boss10.jpg)

These browser captures place the [wrap](docs/screenshots/wrap.jpg) and [bowl](docs/screenshots/bowl.jpg) in the beam to show their surface detail. In a normal run they approach from beyond the light.

Toronto’s commuters have turned into shawarma. Pick a jacket and survive ten rounds in four fictionalized underground locations. The giant wrap charges at Bloor–Yonge. The giant bowl calls for reinforcements at Eaton Centre.

| Rounds | Location |
| --- | --- |
| 1–3 | PATH food court |
| 4–5 | Bloor–Yonge |
| 6–8 | Union |
| 9–10 | TMU / Eaton Centre |

## Start a run

Use Node.js 22 or newer and a desktop WebGL browser.

```sh
npm ci
npm start
```

Open [localhost on port 8108](http://localhost:8108). Solo also works with a plain static HTTP server. For co-op, start **one** Node server on the local network. Other players open that computer’s LAN address on port 8108. Choose different jackets, select **Co-op**, and create or join a room with a four-letter code. The host starts the game once two to four players have joined. No mid-run joining. If the lobby host leaves, the next player becomes host. The Node process must stay running.

The server listens on all interfaces by default for LAN play. Use `HOST=127.0.0.1 npm start` for this computer only. Set `PORT` to change the port.

### Play online

**Online** on the title screen plays the same co-op Story over the internet. Players see a live list of open public rooms and can join with one click. Hosts can also open a private room and share its four-letter code. Public rooms leave the list once they fill or start. The room screen shows each player's ping.

Online play needs the Node server on a public host that supports WebSockets. Everyone opens that host's address. The server serves the game and the rooms on the same port. It accepts HTTPS proxies and honours `PORT`. To build and run the container:

```sh
docker build -t path-2067 .
docker run -p 8108:8108 path-2067
```

Deploy the image to any container host, or run `npm ci --omit=dev && npm start` on a Node 22 host. Snapshots are rounded and compressed to about 1 KB each, so each player needs roughly 30 KB/s down. A heartbeat removes dropped players within 30 seconds. One server holds up to 200 rooms. Movement is server-authoritative, so higher ping delays your own movement. Aim stays local.

| Action | Control |
| --- | --- |
| Move and sprint | WASD and Shift |
| Look and fire | Mouse and left click |
| Aim down sights | Hold right click or E |
| Reload and knife swipe | R and V |
| Switch owned gear | 1 sidearm, 2 SMG, 3 shotgun, 4 sword, or mouse wheel |
| Toss grenade | G |
| Activate held dose | Q |
| Grab during Frenzy | Tap V or left click once per grab |
| Toggle flashlight | F |
| Open or close supplies | X at a lit cabinet |
| Menu | Escape toggles pause and resume. Co-op continues. |

You start with 500 points. A hit pays 10, a kill adds 100, and a headshot kill adds 200 instead. Foot hits ground regular enemies for ten seconds. Each location has two [supply cabinets](docs/screenshots/supplies.jpg). Spend 150 to refill your equipped gun, 250 for 40 health or 600, 1,200 and 2,000 for successive damage upgrades. Each weapon has its own upgrade track and ammo. Purchases equip immediately. Your gear survives transfers and respawns.

| Station item | Points | Story effect |
| --- | ---: | --- |
| SMG | 900 | Rapid fire with 32 rounds and 160 in reserve |
| Shotgun | 1,200 | Spread hits multiple targets, 6 rounds and 36 in reserve |
| Sword | 750 | Sweeping attack without ammo |
| Grenade | 300 | Start with two, carry three. The [burst](docs/screenshots/burst.jpg) clears exposed regulars within five metres after 1.2 seconds. It deals 10 damage to bosses and spares players. |
| Resistance | 500 | Halves bite damage |
| Invisibility | 500 | Enemies ignore you. [Teammates see a translucent outline](docs/screenshots/invisibility.jpg). |
| Frenzy | 4,000 | [Dim vision and a red pulse](docs/screenshots/frenzy.jpg), immunity and manual grabs. Eat a nearby regular or deal 6 damage to a boss. |

Buy doses at stations. Carry one spare and run one effect at a time. Each lasts 20 seconds. Frenzy uses Falcon Neo’s animated gloves and jaw, with separate sounds for the reach, bite and chew. See the [Frenzy asset guide](docs/falcon-frenzy.md) and [explosion sheet guide](docs/falcon-burst.md).

The flashlight reveals about ten feet ahead. Switch it off and only the nearest two or three feet remain visible. Sprinting adds strong camera bob, roll and motion blur. Hold aim to steady the view. If your browser releases the mouse on Escape, click the game to capture it again.

The minimap faces north and fills in as you explore. The long tip of the ivory arrow points where you’re looking. When anyone on the team takes bite damage, a red dot marks where the zombie was when it bit. Everyone sees the dot for three seconds before it fades. Nearby dots sit just outside the arrow to keep your heading visible.

Walk over a power bank to charge gradually. The flashlight drains faster each round. There are 15 seconds between waves. Stay alive to bring downed teammates back next round. A team wipe ends the run.

## Development

`npm test` runs the shared simulation and local WebSocket tests. The room test needs permission to listen on loopback. With Playwright and Chromium installed and the server running, run `node tools/story-browser.cjs`, `node tools/coop-browser.cjs`, `node tools/online-browser.cjs` and `node tools/campaign-test.cjs`. Set `CHROMIUM` for a custom executable or `BASE_URL` for a different host.

Run `node tools/equipment-browser.cjs` for a test of equipment, purchases, the Falcon burst, Frenzy input and the teammate outline. It injects points, positions and a fixed clock into a test browser only. Set `STILLS` to an existing folder to capture those scenes.

See the [story plan](docs/PLAN.md), [PATH references](docs/moodboards/path.md), [lighting studies](docs/moodboards/lighting.md), [explosion studies](docs/moodboards/explosions.md) and [credits](CREDITS.md).

## Scrawl: Ruins of the Six

Choose **Play Scrawl** on the title screen or open [the original campaign](scrawl.html). Existing links with a `level` query parameter still load Scrawl.

![A hooded scavenger in a red parka holds a glowing pen in a snowbound Toronto street, a raccoon on their shoulder, drones sweeping red searchlights under the CN Tower](assets/art/cover-hooded-scavenger.webp)

Wave survival in frozen, destructible Toronto. Kill the infected, earn points, write words at Chalk Shrines to summon weapons, blow buildings apart, signal for rescue.

**Play:** https://lehzhu.github.io/ruins/ · [Design](DESIGN.md) · [Lexicon vetting](lexicon.html) · [Credits](CREDITS.md)

```mermaid
flowchart LR
  W[Survive the wave] --> P[Earn points: headshots pay more]
  P --> S[Spend at stations: shrine word, ammo, heal, overcharge]
  S --> W
  W -- wave 5+ --> R[Send the signal] --> X[Survive 90 s, reach the flare]
```

Serve the repository over HTTP with `python3 -m http.server 8108` and open http://localhost:8108. Use a desktop browser with WebGL, a keyboard and a mouse.

Bayview, Line 2 and PATH each lead to Queen & Spadina. Clear three waves, follow the directions upstairs and choose Continue. The street begins at wave four with your items, points, scrap and word history. Health and ammunition refill. Choosing Street directly starts at wave one. Press T to write, E to interact and F to use an item.

With Playwright and Chromium installed, run `node tools/campaign-test.cjs` against the local server. The test simulates a cleared station and checks the handoff after navigation.
