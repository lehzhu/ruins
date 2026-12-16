# Scrawl: Ruins of the Six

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
