# PATH 2067 • Explosion studies

The key image is a yellow food-court shutter in silhouette. Light spills through the slats, races along a wet floor and breaks into ink dots. A till receipt hangs in the air after the light disappears. The [Falcon sheet](../falcon-burst.md) supplies the burst and smoke in Story.

## Reference shelf

| Study | What to look for | Direction for the concourse |
| --- | --- | --- |
| [Akira • official trailer](https://www.youtube.com/watch?v=vvnNpjH93NU) and [The Japan Times on the opening flash](https://features.japantimes.co.jp/akira-new/) | One strong light shape changes how an entire city reads. | Give the burst one dominant shape. Let the nearest pillars, grille and suspended signs cut into it. |
| [Akira • production drawings and cels](https://features.japantimes.co.jp/akiraweek-art/) | In the collapsing advertisement, the surroundings carry the weight of the action. | Stagger the effects. A crooked sign rocks long after the light fades. Scattered receipts turn over at different speeds. |
| [Sony Pictures Imageworks • Designing FX](https://www.imageworks.com/our-craft/feature-animation/movies/spider-man-spider-verse) | Drawn elements, stepped animation, hatching and halftones coexist with 3D motion. | Draw the smoke in a few decisive poses. Hold each for about 83 ms. Run the camera and particles at the normal frame rate. |
| [FX team breakdown • Volumetrics](https://www.fxphd.com/fxblog/spider-verse-at-siggraph/) | Separate sprite layers give the effect depth. Geometric streaks show fast motion. | Put the brightest shape behind a dark scalloped edge. Place the streaks in world space so each teammate sees a different overlap. |

## Proposed colour keys

| Time | Shape and colour | What remains visible |
| --- | --- | --- |
| 0–80 ms | A slanted slash of garlic cream `#FFF7CB` with a yolk-yellow edge `#FFC928` | A sharp black interruption at each column |
| 80–250 ms | An uneven fan of chili orange `#FF511C` and pickled turnip pink `#FF287E` | Gaps between lobes reveal enemies |
| 250–550 ms | Mulberry smoke `#46214F` curls into patches of ink `#141022` | The floor reflection trails the light and leads back to the exit |
| 550–1100 ms | Torn paper and pinpricks of mint `#78FAD5` fade under the station lights | The fluorescent colour cast has returned |

Test the silhouettes in greyscale, with the flashlight off and through the camcorder scanlines. Keep dots large enough to avoid shimmer. Limit the bloom to the core, preserve the reticle and player labels, and disable shake and abrupt flashes for reduced motion. All timing and colour choices above are proposals. Use original artwork for every frame.
