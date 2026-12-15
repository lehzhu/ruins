# Scrawl: Ruins of the Six

First-person survival extraction in a frozen, neon-lit Toronto at night. Write a word, get an item.

## Pillars

```mermaid
mindmap
  root((Ruins of the Six))
    World
      Toronto, winter, night
      Destructible voxels
      Akira / GitS-inspired neon
    Threats
      Hunter drones
      Cold
      PVP players
    Friends
      Raccoon traders
    Loop
      Extraction raids
      Mine, salvage, build
    Lexicon
      1 free word
      More words = more risk
      Every item hand-vetted
    Feel
      First person
      MMO-grade characters
```

## Core loop

```mermaid
flowchart LR
  A[Drop in] --> B[Write free word]
  B --> C[Loot shards<br/>salvage scrap]
  C --> D{Shrine?}
  D -- risk it --> E[Hold 10s<br/>drone surge] --> F[New word] --> C
  D -- no --> G[Extraction flare]
  C --> G
  G --> H[Hold 8s<br/>surge] --> I((Keep loot))
  C -. die .-> J((Lose loot))
```

## Getting items

```mermaid
flowchart LR
  W[Word typed] --> S{Synonym<br/>in catalog?}
  S -- no --> X[Chalk refuses]
  S -- yes --> T{Tier}
  T -- 1-2 --> OK[Item]
  T -- 3 --> Q{Shrine word?}
  Q -- yes --> OK
  Q -- no --> X2[Earn it at a shrine]
```

| Tier | Role | Items |
|:-:|---|---|
| 1 | Survive | Hockey Stick · Sledgehammer · Flare Gun · Heat Lamp · Arctic Parka · Trauma Kit |
| 2 | Tactics | Breaching Charge · Grappling Hook · Decoy Raccoon |
| 3 | Wonder weapon | Rail Lance · EMP Lantern · Thermal Wings |

## Vetting every item

```mermaid
flowchart LR
  D[Draft] --> G1{Design<br/>budget + counterplay} --> G2{Art<br/>silhouette + accent} --> G3{Synonyms<br/>no power creep} --> A((Approved))
  G1 -- fail --> D
  G2 -- fail --> D
  G3 -- fail --> D
```

```yaml
id: charge
tier: 2
synonyms: [breaching charge, dynamite, tnt, c4, bomb]
charges: 3
budget: { destruction_m3: 45, damage: 5, noise_m: 60 }
counterplay: visible fuse, 2 s, beeps
art: { accent: red, silhouette: brick-with-straps }
status: approved
```

## Powerups (no currency, the cost is noise)

```mermaid
flowchart LR
  T[Live transformer] --> T2[Overcharge 30s]
  V[Steam vent] --> V2[No cold 60s]
  C[Pharmacy cooler] --> C2[+50 health]
  T2 & V2 & C2 --> N[Noise pulls drones in]
```

## Destruction

```mermaid
flowchart LR
  H[Hit] --> R[Remove voxels] --> F[Flood-fill from ground] --> U{Connected?}
  U -- yes --> S[Stays]
  U -- no --> P[Falls as debris<br/>crushes, makes noise]
```

## Drones

```mermaid
stateDiagram-v2
  [*] --> Patrol
  Patrol --> Alert: noise
  Patrol --> Hunt: sees target
  Alert --> Hunt: sees target
  Hunt --> Alert: loses sight
  Alert --> Patrol: 6s pass
  Hunt --> Grounded: EMP
  Grounded --> Patrol: 8s pass
  Hunt --> Decoyed: decoy raccoon
  Decoyed --> Patrol: 14s pass
```

## Survival

```mermaid
flowchart LR
  O[Outdoors] -- drains --> W[Warmth]
  Heat[Vent / lamp / flare] -- fills --> W
  W -- at 0 --> HP[Health drains]
```

## Art

| | |
|:-:|:-:|
| ![Cover: hooded scavenger](assets/art/cover-hooded-scavenger.webp) **Cover.** Red parka, glowing pen as the chalk, raccoon companion, drone searchlights, snowed-in streetcars | ![Flooded subway](assets/art/ref-flooded-subway.webp) **First person.** Fingerless gloves, red surveillance light, teal tunnel fluorescents |
| ![Rooftop garden](assets/art/ref-rooftop-garden.webp) **Hope.** Rooftop greenhouses and cargo drones: a possible daytime or late-game palette | ![Elevated line](assets/art/ref-elevated-line.webp) **Skyline.** Elevated rail, red tower beacon, blue night |


| | |
|---|---|
| Danger | red `#FF2A3D` |
| Value | cyan `#2DE2E6` |
| Streetlight | amber `#FFB347` |
| Night | blue-black |

Inspired by, never copied from: no characters, vehicles, logos or shots taken from those films.

## Build status

```mermaid
flowchart LR
  subgraph Built
    A[Real Queen & Spadina<br/>OSM footprints + infill] --> B[Destructible PBR voxels<br/>~217k blocks]
    C[Far skyline<br/>cropped city mesh] --> D[Night lighting<br/>lamps, neon, bloom, shadows]
    E[1100 lexicon assets] --> F[Generic item behaviours]
    G[MakeHuman CC0 people] --> H[Skinned rivals]
  end
  subgraph Next
    I[Networked PVP]
    J[Production art for vetted items]
    K[Interiors + subway level]
  end
  Built --> Next
```

## Production stack

```mermaid
flowchart LR
  E[UE5 client<br/>MMO-style characters] <--> S[Dedicated server<br/>authoritative]
  S --> V[Voxel destruction<br/>as edit events]
  S --> L[Lexicon catalog<br/>validated server-side]
```

## Open questions

1. Do shrines ping other players too?
2. Squad size and raid length?
3. Community word submissions through the vetting pipeline?
