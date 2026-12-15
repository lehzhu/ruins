# Map 2: Under Toronto, Dundas

Source: Faraz's Under Toronto design sheet (Dundas Sq group). Export its frames as PNGs into this folder.

## Scope
- Dundas TTC station: platforms, concourse, stairs, turnstiles.
- PATH link from Dundas to the Eaton Centre.
- Locked exit toward Queen station. Fixing Dundas station unlocks it.

## Core loop
Scavenge, get back to cover before CIVIC's next drone scan, survive. Fix the station to open the next stop.

## Look
- Always dark underground. A few strong lights carry each scene: emergency lights, flickering neon, flashlights.
- One look and one set of UI rules on every screen.
- Minimal, plain text. Phone and keyboard.

## HUD
- Scan timer: time left until CIVIC's next scan.
- Wrist map: small map of the current station module, locked areas greyed.
- Carry slots shown as objects, not numbers.

## Unlock screen
Shown when the Dundas fix goal is complete. Opens Queen.

## Files
- data/maps/dundas.json: rooms, links, spawns, unlock rule.
- js/hud/: scan timer and wrist map (next PR).
- js/unlock.js: reads the goal from the map file (next PR).

## Open
- Colours and type: copy exact values from the design sheet.
