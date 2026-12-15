# Dundas Dash: game spec
Co-op survival-scarcity game, two phases:
1. **The Dash (35 seconds)**: CIVIC's scan sirens sound over Dundas Square. Each player (1–4) controls a survivor in a 3/4 top-down view of a ruined apartment block and the square, grabbing family members and supplies (water, canned food, med kit, radio, gas mask, flashlight, map, axe, batteries…). Limited carry slots (heavy items take 2), so they run items to the TTC station entrance (Dundas station stairs) and go back. When the timer ends anyone not inside is lost ("missing", may return via an event). Drones sweep in the last 10 seconds.
2. **The Shelter (days)**: in the TTC station. Each day: a short, simply written story card (shelter journal), each family member's hunger, thirst, health and morale, and the shared supply shelf. Players **vote** on rations and on event choices (raiders at the gate, a drone scouting the tunnel, a toxic storm, a stranger asking for help, an expedition to the Eaton Centre…). Majority wins; host breaks ties. Expeditions send one survivor away for days with risk/reward. Survive until a rescue convoy (~20 days; Static's radio gives hints) or everyone perishes.
## Multiplayer
Co-op in a shared named room (create/join crew code, plus auto-join of the open crew). Host-authoritative via presence: host owns timer, item spawns, carrying, shelter state; clients send position, pickup/drop requests and votes. Solo: one survivor, fewer required items.
## Theme
Realistic and grim in a 4:3 frame filling the screen (letterboxed, fullscreen button). Muted ash grey, sodium-orange streetlight glow, flickering ruined billboards (made-up ads), rain/ash particles, soft light masks. Painterly 2D canvas, not cartoon. Shelter looks like a worn paper journal on tiled station walls (generic signage, no real logos). Serif for the journal, condensed sans for HUD.
## Controls
WASD/arrows move, E/Space grab/drop; touch joystick + grab button; click/tap vote cards. No db (rooms only).
