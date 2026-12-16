# Toronto 2067 • PATH story mode

## The run

The lunchtime crowd has turned into walking shawarma. Up to four survivors enter a darkened concourse. Choose one colour of the same outfit, take a first-person camera into the PATH and survive ten rounds.

| Rounds | Pacing |
| --- | --- |
| 1–3 | Learn to fight wraps and bowls in the PATH. Find the two supply cabinets and collect power banks. |
| 4–5 | Move to Bloor–Yonge. Sidestep the giant wrap's telegraphed rush in round 5. |
| 6–8 | Hold Union as battery drain rises. Use the 15-second breaks for purchases. |
| 9–10 | Fight into TMU / Eaton Centre. Clear the giant bowl and all reinforcements to win. |

Losing all active survivors at the same moment ends the run. Otherwise a downed player watches a living teammate through a personal respawn countdown of 60, 120 and then 240 seconds. A restart clears inventory, score, timers and enemies. Story includes four equipment slots, grenades and three timed consumables. [Explosion studies](moodboards/explosions.md) informed the Falcon flipbook. Endless play and classes remain future work.

## Simulation and co-op

- **One world per room.** One authority handles the round clock, movement constraints, spawn queue, enemy targets, damage, score, upgrades, item claims and random rolls. Solo can run locally on a static host. Networked play requires a room service that distinct browsers can reach.
- **Player state.** Assign a unique orange, blue, red or purple slot. Keep health, points, upgrade level, power-up timers, beam switch, remaining charge and pending recharge per player. Keep camera motion and audio local.
- **Input and updates.** Convert keyboard and pointer input to commands. Resolve commands once in the simulation. Replicate player, enemy and drop state by stable ID. Reuse scene objects between snapshots. Cancel held inputs on focus loss and release slots on disconnect.
- **Enemy state.** Keep variant, boss status, pose, health and hit regions in agreement. Test the nearest unobstructed hit against the visible filling, body and feet. Award the headshot premium once to the scoring player.
- **Battery economy.** Drain only while lit, with a rising rate each round. Roll once per death for a 5–10% bank chance. Weight small capacities more heavily than large ones. Transfer a finite partial charge over time and cap the gauge at full. Only one survivor can claim each drop.

## Rendering contract

Keep the existing Three.js r128 browser stack and legacy campaign accessible. Separate the story rules from the old three-wave exit and street handoff. The map supplies collision, spawn points and lines of sight in world units. First-person camera height follows the player's feet. The view direction drives both the beam and the aiming ray. Swap materials, level dressing and HUD without changing hit tests or simulation timing.

Use the [lighting board](moodboards/lighting.md) for the five shot targets and the [PATH board](moodboards/path.md) for local details.

| Shot | Art direction |
| --- | --- |
| A · floor | Texture the tile with grout, damp patches and dry wear. Use roughness and normal variation, contact shadows and interrupted reflections. |
| B · junction | Frame dark forms against amber signs. Batch repeated shutters and props. Give every turn a landmark. |
| C · beam | Fade even lit signs into darkness past two or three feet. The narrow flashlight reveals about ten feet with a little spill on nearby tile. |
| D · recording | Use fisheye distortion, scanlines, colour fringing and grain. Give the glowing corner readouts a bend. Keep REC and the round count legible through fast turns, sprint roll and motion blur. |
| E · encounter | Give each food silhouette distinct proportions. Use Falcon Neo artwork for crust, filling and surface details. Moving highlights should separate wet sauce from bread. Feet should plant and alternate. |

## Checks and escalation

| Trigger | Next action |
| --- | --- |
| The last enemy stalls | Walk each spawn route, inspect collision against props and correct navigation or spawn placement. |
| Clients disagree on score or a bank | Test concurrent claims in separate browsers. Reconcile from the authority and check rejection of a fifth player and duplicate colours. |
| A head or foot hit fails at close range | Compare hit regions against animated poses, including both bosses. Check for nearer walls. |
| Empty batteries strand a player | Test with no drops for a full round. Adjust ambient landmarks and the drain curve. |
| Crowds cost too many frames | Profile draw calls, then share materials, batch scenery and cap dynamic shadows. Preserve the local beam. |
| Campaign state leaks into story | Run the legacy station-to-street test from the original campaign entry and replay a fresh story. |
