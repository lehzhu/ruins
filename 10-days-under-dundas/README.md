# 10 Days Under Dundas (reference copy)

A copy of **10 Days Under Dundas**, a co-op survival story game, kept on this branch for inspiration.
Thirty-five seconds to grab family and supplies in a rain-soaked Dundas Square before CIVIC's scan,
then ten days in the station below: ration, vote on events, and find one of seven ways out.
One to four players, live co-op through the claude.ai artifact runtime.

- `index.html`: the whole game in one file (2D canvas, no libraries). Open it in a browser for solo play.
- `GAME.md`: the game's spec. `BRIEF.md` and `CONTEXT.md`: the build rules and project context it was made under.
- `tests/` and `test/`: Playwright tests and an offline multiplayer harness (`npm install`, then `node tests/solo.js`;
  set `REAL_FONTS=1` to load the real Google Fonts).

Source of truth: lehzhu/toronto-after-dundas-dash (private). This copy won't follow its updates.
Ideas worth borrowing: the seeded event deck with cooldowns and storyline arcs, the self-writing journal
and per-event painted vignettes, the seven ending title cards, the dash's lighting and rain layers cached
to offscreen canvases, the auto quality scaler, and host-authoritative co-op over presence with handover.
