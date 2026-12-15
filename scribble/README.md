# Scribble (reference copy)

A copy of **Scribble**, a first-person co-op word-summoning puzzle game, kept on this branch for inspiration.
Type an optional adjective and a noun ("giant ladder", "frozen bridge") and it appears in a hand-drawn,
ink-on-graph-paper Toronto. Seven puzzle pages, an ink budget, and live co-op through the claude.ai
artifact runtime.

- `index.html`: the whole game in one file (three.js r128). Open it in a browser for solo play.
- `GAME.md`: the game's spec. `BRIEF.md` and `CONTEXT.md`: the build rules and project context it was made under.
- `tests/` and `test/`: Playwright tests and an offline multiplayer harness (`npm install`, then `node tests/solo.js`; set `REAL_FONTS=1` to load the real Google Fonts).

Source of truth: lehzhu/toronto-after-scribble (private). This copy won't follow its updates.
Ideas worth borrowing: the parser and data-driven noun/adjective properties, the pencil-hatch shadow shader
and ink outlines, the live "ghost" preview while typing, and host-authoritative co-op over presence.
