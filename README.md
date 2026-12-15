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

Single `index.html`. Open it in a browser.
