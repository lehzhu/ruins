# PATH 2067 · Explosion artwork

Story plays the Falcon Neo sheet over two seconds after detonation. See the [impact](screenshots/burst.jpg) and [smoke](screenshots/smoke.jpg) in the game. The prompt below is for further iterations.

The renderer scales the square uniformly to fit below the local ceiling. It keeps the base at the detonation height and compensates for camera roll. The [corridor example](screenshots/corridor.jpg) shows two overlapping bursts beneath the lower ceiling.

## Prompt for Falcon Neo

> Draw one original, hand-inked comic explosion for a dark Toronto underground horror game. Produce a single coherent flipbook with 16 consecutive animation frames. Use chunky black contour lines, jagged asymmetric shapes, stepped curls of smoke, thin speed lines and printed halftone shadows. Let the graphic read clearly at a distance against nearly black tile.
>
> Frames 1–2 show a short slash of garlic cream (#FFF7CB) and yolk yellow (#FFC928). Frames 3–6 expand rapidly into an uneven chili-orange (#FF5110) bloom with sharp pickled-turnip pink (#FF287E) accents. Frames 7–11 break the bloom apart into scalloped mulberry (#46214F) plumes with inky shadows (#141022). Frames 12–16 leave increasingly sparse flecks of ink and fading embers. End transparent.
>
> Export burst.png, 2048 × 2048 pixels, RGBA with true transparency. Place exactly sixteen 512 × 512 cells in a 4 × 4 grid, left to right then top to bottom. Keep the point of origin fixed at the centre of each cell. Keep at least 24 transparent pixels of margin inside every cell. Never resize or centre the frames individually. No background, checkerboard, cast light, scenery, lettering, logos or grid lines. Verify registration and transparency by playing the frames in order. Also keep individual 512 × 512 RGBA PNG files named 00.png through 15.png.

## Import

From the `ruins` directory, place the finished sheet at `assets/story/burst.png` and reload the game. Keep a copy of the previous sheet if you want to switch back.

If you have individual frames, install ImageMagick 7 and run the following command from `ruins` with the folder containing the frames.

```sh
node tools/pack-burst.mjs /path/to/frames assets/story/burst.png
```

The packer checks size and alpha before writing. The runtime handles position, timing, light and sound separately.

For a separate procedural alternative, run `node tools/paint-burst.cjs alternate.png` with Playwright installed. The output path is explicit to preserve the Falcon original.
