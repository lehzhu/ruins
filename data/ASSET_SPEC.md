# Lexicon asset spec

One JSON object per word. A file is a JSON array of these objects.

```json
{
  "word": "ladder",
  "kind": "tool",
  "concrete": true,
  "tier": 1,
  "tags": ["climb", "bridge"],
  "effect": "Climb 3 m or bridge a 3 m gap",
  "size": 3,
  "parts": [
    {"s":"box","p":[-0.22,1.5,0],"d":[0.06,3,0.06],"c":"#8f6a45","m":"wood"},
    {"s":"box","p":[0.22,1.5,0],"d":[0.06,3,0.06],"c":"#8f6a45","m":"wood"},
    {"s":"box","p":[0,0.3,0],"d":[0.44,0.04,0.05],"c":"#7d5a39","m":"wood"},
    {"s":"box","p":[0,0.9,0],"d":[0.44,0.04,0.05],"c":"#7d5a39","m":"wood"},
    {"s":"box","p":[0,1.5,0],"d":[0.44,0.04,0.05],"c":"#7d5a39","m":"wood"},
    {"s":"box","p":[0,2.1,0],"d":[0.44,0.04,0.05],"c":"#7d5a39","m":"wood"},
    {"s":"box","p":[0,2.7,0],"d":[0.44,0.04,0.05],"c":"#7d5a39","m":"wood"}
  ]
}
```

## Fields

| Field | Rule |
|---|---|
| `word` | Exactly as given, lowercase |
| `kind` | One of: `tool` `weapon` `food` `clothing` `vehicle` `creature` `person` `furniture` `container` `structure` `plant` `substance` `device` `place` `abstract` |
| `concrete` | `false` if it can't be held, placed or seen as one object (time, idea, government, week) |
| `tier` | `1` common survival, `2` tactical, `3` rare or powerful. `null` if `concrete` is false |
| `tags` | 0 to 4 from: `melee` `ranged` `explosive` `fire` `light` `heat` `heal` `food` `climb` `fly` `swim` `bridge` `build` `dig` `cut` `break` `shield` `noise` `decoy` `power` `water` `cold` `ride` `carry` `trade` `ammo` `armor` `stealth` |
| `effect` | What it does in the game, 60 characters max. Abstract words: a short flavour line |
| `size` | Longest dimension in metres, real-world scale |
| `parts` | 3 to 14 shapes for concrete words, `[]` for abstract ones |

## Parts

Origin is the centre of the object's base, y is up, units are metres. `p` is the centre of the shape. `r` is optional rotation in radians `[x,y,z]`.

| `s` | `d` |
|---|---|
| `box` | `[width, height, depth]` |
| `cyl` | `[radiusTop, radiusBottom, height]` (along y) |
| `sph` | `[radius]` |
| `cone` | `[radius, height]` (along y, point up) |
| `tor` | `[radius, tube]` (lies in the xy plane) |
| `cap` | `[radius, length]` (capsule along y) |

`m` material: `matte` `metal` `wood` `glass` `cloth` `rubber` `skin` `fur` `stone` `plastic` `glow` (emissive).

## Art direction

- Real-world proportions and muted, real colours. Post-apocalyptic winter Toronto: worn, patched, frosted.
- At most one `glow` part per object, only where a real light would be (lamp, screen, LED).
- Recognisable silhouette first: the parts must read as the object from 10 m away.
- No brands, logos, trademarked names or copies of specific characters or weapons from existing games or films.
