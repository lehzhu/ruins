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

**Play solo** opens with a 45-second recording of the outbreak. Press Space or click to skip. Round one waits for the recording to finish. Reduced motion uses still frames with the same captions. Multiplayer and the solo demo start immediately.

### Solo demo

Run `npm run demo` instead of `npm start`, open http://localhost:8108 and choose **Play demo**. On an existing server, open `/?demo` instead.

- **J** pauses and opens the round picker. Choose any round (including bosses 5, 8 and 10) to start it fresh, or press **J** again to go back.
- **1–5** or the wheel switches between all five weapons. Health, armour, ammo, grenades, flashlight power and spending points replenish automatically.
- **Q** activates Frenzy for 20 seconds. Click or press **V** to grab. Frenzy reloads when it expires.

Co-op and online rooms always use normal rules.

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
| Switch owned gear | 1 sidearm, 2 SMG, 3 shotgun, 4 sword, 5 flamethrower, or mouse wheel |
| Toss grenade | G |
| Activate held dose | Q |
| Grab during Frenzy | Tap V or left click once per grab |
| Toggle flashlight | F |
| Open or close supplies | X at a lit cabinet |
| Menu | Escape toggles pause and resume. Co-op continues. |

You start with 500 points. A hit pays 10, a kill adds 100, and a headshot kill adds 200 instead. Foot hits ground regular enemies for ten seconds. Each location has two [supply cabinets](docs/screenshots/supplies.jpg). Healing costs 250 for 40 HP. Damage upgrades cost 200, 500 and 1,000 per weapon. Flashlight upgrades cost 250, 500, 1,000, 2,000 and 3,000 points for 1.35×, 1.70×, 2.05×, 2.20× and 2.35× brightness and reach.

Each gear unlock adds 150 points to remaining gear prices. Purchased guns come loaded with one magazine and no reserve. Buy up to one magazine for your equipped gun at a time. Ammo starts at 75 points per gun and rises by 10 per purchase to 175. The cabinet tops off the magazine first and stows the rest. Purchases, tiers and price history persist through transfers and respawns.

| Station item | Points | Story effect |
| --- | ---: | --- |
| SMG | 300+ | 32 rounds |
| Shotgun | 400+ | 6 rounds |
| Sword | 250+ | Sweeping attack without ammo |
| Flamethrower | 1,800+ | Hold fire to light nearby surfaces and damage groups. Starts with 60 fuel. |
| Grenade | 300 | Start with two, carry three. The [burst](docs/screenshots/burst.jpg) clears exposed regulars within five metres after 1.2 seconds. It deals 10 damage to bosses and spares players. |
| Flare | 400 | A blazing red-orange road flare lights the station far past the flashlight. Teammates see its light too. |
| Resistance | 500 | Halves bite damage |
| Invisibility | 500 | Enemies ignore you. [Teammates see a translucent outline](docs/screenshots/invisibility.jpg). |
| Frenzy | 4,000 | [Dim vision and a red pulse](docs/screenshots/frenzy.jpg), immunity and manual grabs. Eat a nearby regular or deal 6 damage to a boss. |

Buy doses at stations. Carry one spare and run one effect at a time. Each lasts 20 seconds. Frenzy uses Falcon Neo’s animated gloves and jaw, with separate sounds for the reach, bite and chew. See the [Frenzy asset guide](docs/falcon-frenzy.md) and [explosion sheet guide](docs/falcon-burst.md).

The flashlight reveals about ten feet ahead. Switch it off and only the nearest two or three feet remain visible. Sprinting adds strong camera bob, roll and motion blur. Hold aim to steady the view. If your browser releases the mouse on Escape, click the game to capture it again.

Living enemies block movement. Fallen bodies leave the scene after you look away.

The minimap faces north and fills in as you explore. The long tip of the ivory arrow points where you’re looking. When anyone on the team takes bite damage, a red dot marks where the zombie was when it bit. Everyone sees the dot for three seconds before it fades. Nearby dots sit just outside the arrow to keep your heading visible.

The yellow bolt shows power armour. Start with 15 protection and upgrade to 20, 25 and 30 for 300, 700 and 1,400 points. After five seconds without damage, armour restores 10 per second and health restores 5 per second up to 25 HP. A power bank instantly restores armour and charges the flashlight gradually. The base beam consumes exactly the passive 1 charge/s on every wave. Press F to switch it off and recharge. Each flashlight tier draws an extra 0.2/s. Each battery regen tier adds 0.2/s even with the beam off. Matching tiers sustain the beam indefinitely. There are 15 seconds between waves.

A downed player respawns on a personal countdown: 60 seconds after the first death, 120 after the second and 240 after every later one. The count lasts the whole run. The downed player sees a large timer while watching a teammate, and teammates see the seconds left in the team list and beside a cross on the minimap. Players return at the map's home spawn with full health and a loaded sidearm, or beside a teammate if enemies are within six metres of home. Purchases are kept. The run ends only when every player is down at the same moment. In solo you are the whole team, so death ends the run.

Enemies more than 10 metres from their target close in fast, up to 2.75× speed for regulars and 1.6× for bosses, and ease back to normal speed between 12 and 10 metres.

## Development

`npm test` runs the shared simulation and local WebSocket tests. The room test needs permission to listen on loopback. With Playwright and Chromium installed and the server running, run `node tools/story-browser.cjs`, `node tools/coop-browser.cjs` and `node tools/online-browser.cjs`. Set `CHROMIUM` for a custom executable or `BASE_URL` for a different host.

Run `node tools/equipment-browser.cjs` for a test of equipment, purchases, the Falcon burst, Frenzy input and the teammate outline. It injects points, positions and a fixed clock into a test browser only. Set `STILLS` to an existing folder to capture those scenes.

See the [story plan](docs/PLAN.md), [PATH references](docs/moodboards/path.md), [lighting studies](docs/moodboards/lighting.md), [explosion studies](docs/moodboards/explosions.md) and [credits](CREDITS.md).
