# Toronto After: full project context

This file is a hand-off for anyone (person or AI agent) joining the project. It is the same in all five repos.
Last updated: 2026-12-15.

## 1. What this is

**Toronto After** is a series of five small browser games set in one shared post-apocalyptic Toronto.
Each game has its own repo, its own visual theme and its own genre, and each is multiplayer.
They are built as single self-contained HTML pages and deployed as **claude.ai artifacts** (pages hosted
at claude.ai links), using the artifact runtime's `room` (live multiplayer) and `db` (saved data) capabilities.

| Repo | Game | Genre | Look | Multiplayer |
|---|---|---|---|---|
| `lehzhu/toronto-after-dundas-dash` | Dundas Dash | Scavenge-then-survive | Grim, realistic, 4:3 frame | Co-op dash, pooled supplies, ration and event votes |
| `lehzhu/toronto-after-homestead` | Homestead | Farming + light automation + colony needs (three.js) | Moody night farm, lanterns, drifting light patches | Co-op night shifts, shared colony saved in db |
| `lehzhu/toronto-after-wasteland-racer` | Wasteland Racer | Two-button gravity racer | Neon vector lines on black | Live races: lobby, countdown, live standings |
| `lehzhu/toronto-after-escape-protocol` | Escape Protocol | First-person escape rooms (three.js) | Clinical surveillance horror | Co-op through 4 rooms, some two-person puzzles |
| `lehzhu/toronto-after-scribble` | Scribble | First-person word-summoning puzzles (three.js) | Hand-drawn ink sketchbook | Co-op, summoned objects shared by all |

## 2. Shared world

- Setting: post-apocalyptic Toronto: Dundas Square, TTC stations, Eaton Centre, the PATH, the Gardiner, Yonge St, CN Tower.
- Recurring threats: raiders from the Eaton Centre, AI drones, the rogue city AI **CIVIC**, toxic storms.
- Most games are multiplayer: co-op or shared worlds.
- Threads tying them together (agreed in brainstorming):
  - **CIVIC is the one villain** across all games. Its drones are its eyes. Its core is in the CN Tower
    (Escape Protocol ends there: the natural finale of the universe).
  - **CIVIC's scan cycle** is the in-world reason for every timer: Dundas Dash's 35 s is the gap between sweeps,
    Homestead's night shift ends at the dawn scan, Wasteland Racer's neon is CIVIC's grid overlay.
  - The **TTC** is the shelter and travel network. Idea (not built): a TTC map as the hub/menu, one station per game.
  - A pirate radio voice, **Static** on "Radio Kensington", appears across games (racer's between-lap story,
    shelter radio, Escape Protocol's honest hint-giver vs CIVIC's lies).
  - Eaton Centre raiders: human wildcard who fear CIVIC but sometimes trade with it.
  - Scribble lore: the survivors stole CIVIC's matter printer; that is why typed words become things.
  - Ideas not built yet: shared resource (batteries/fuses) and cross-game progression (Dash supplies feeding the
    Homestead colony, racers carrying cargo, escape rooms unlocking map areas). This needs one shared backend.

## 3. Open questions / decisions still to make

- **Falcon Neo**: a sixth idea from Faraz; nobody has explained it yet. Not built. Decide whether it's a game,
  a faction, a vehicle or a station once Faraz explains.
- **Art styles** deliberately differ per game (user asked for "separate themes"). A unifying framing could be
  "each game seen through different eyes".
- **Cross-game shared saves**: would need one backend for accounts and world state; artifacts' `db` is per artifact.
- Naming: one early working title reused an existing commercial game's name; the game is **Dundas Dash**.
  Rule for all games: borrow mechanics from genres, never other games' names, characters, art, UI, levels or look,
  and don't name other commercial games anywhere in the code, pages or meta tags.

## 4. Status (as of the date above)

**Active games (three).** Built, tested and deployed as private claude.ai artifacts (owner shares them from each page):

| Game | Artifact | Multiplayer declaration |
|---|---|---|
| 10 Days Under Dundas (was Dundas Dash) | https://claude.ai/artifact/3c52AMq8W5cWVBHD1ZYxs9 | room (presence only), ui |
| Wasteland Racer | https://claude.ai/artifact/5zpRW3jZqD8mVgtNisfWHw | room (presence only), ui |
| Scribble | https://claude.ai/artifact/Uw1CTxPV5oqNkxGDqoadQU | room (presence only), ui |

**Dropped (2026-12-15): Homestead and Escape Protocol.** The owner chose not to continue them. Their artifacts
were deleted; their repos keep the finished code for reference only. Don't work on them unless the owner asks.

All multiplayer runs on presence, so plain Viewers can play. Each game ships a small read-only debug hook
(`window.__dd`, `__wr`, `__scribble`) used by its tests; it would let a player cheat.
The `checkpoints` branch holds the work-in-progress history from the build.

## 5. Platform: how a game page must be built

Full rules: `BRIEF.md`. Key points:
- One self-contained `index.html`, inline CSS/JS, starting `<!DOCTYPE html>`. Art drawn in code; WebAudio synth only.
- Scripts only from cdnjs.cloudflare.com, cdn.jsdelivr.net/npm/, unpkg.com. three.js is pinned to
  `https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js` (global `THREE`, no examples/ addons).
- No fetch/WebSocket to other hosts, no alert/confirm/prompt, no window.open, no downloads.
  Pointer lock / fullscreen / audio only from a click, in try/catch, with fallbacks.
- `<title>` plus `<meta name="claude:search">` (2–4 sentences describing the page, naming no other game).
- Must work solo with no multiplayer, in a ~720px pane, and on phones (touch controls).
- Everything from other players is untrusted text: textContent only, clamp numbers.

## 6. Multiplayer runtime (artifact capabilities)

Reached with `await claude.use("room" | "db" | "user")`; each may resolve `null`. Games light up multiplayer
when it arrives and stay playable without it.
- **room** (live, nothing persists): `presence(patch)` (my state, ≤4 KiB, anyone can set it, even view-only
  viewers), `onPeers(fn)`/`peers()`, `emit/on(topic)` (only on declared topics, only for Contributor access and up,
  max 16 topics), `join(name)` for named rooms (matches/crews).
- Pattern used everywhere: **host-authoritative via presence**. Host = smallest `peer` label among players in
  the named room; host simulates shared state and publishes a compact snapshot in its own presence; clients publish
  avatar + input + requests (with increasing request ids) in theirs. Host handover when the host leaves.
- **db** (persistent docs, Homestead's colony): `db.doc(path)` / `db.collection(path)`, `get/set/update/onSnapshot`.
  Rules decide who writes; Viewers can't write by default. Never seed data on load.
- **ui**: games declare `ui: {claims: "all"}` and place `<claude-people>` / `<claude-share>` in their own HUD.
- Each `index.html` starts with a comment `<!-- CAPABILITIES: {...} -->` giving the exact declaration to apply
  when deploying (room topics, db rules, ui).

## 7. Testing

`test/harness.js` + `test/mockclaude.js`: an offline Playwright harness that serves the game folder at
`https://game.test/`, vendors three.js r128 from `node_modules`, and injects a mock of `claude.use`
(rooms over BroadcastChannel, db over localStorage) so N tabs in one browser context play together.
```bash
npm install            # installs playwright + three@0.128.0 (see package.json)
node tests/<test>.js   # per-game tests, if present
```
In the repos, `test/harness.js` uses the repo's own `node_modules` (or `$VENDOR`); call
`openPlayers(<repo root>, n, opts)`. Test scripts written during the original build used absolute paths under
`/home/user/toronto-games/<game>/`; adjust those to your checkout. Check: zero console errors, solo mode with
`?mock=noroom,nodb`, two players syncing, host handover, phone viewport 390×844.

## 8. Deploying (claude.ai artifacts)

With the claude-artifacts MCP tools (owner's account):
1. `publish_files` with `index.html` (title = game name, icon e.g. "game"). New artifacts start private.
2. `read_declaration` then `declare_capabilities` with the JSON from the `CAPABILITIES` comment.
3. To update: republish with `slug` + `base_version` (from the last publish), then re-declare only if the
   capabilities changed (gaining one: declare first, then publish).
Sharing (people, org, public link) is done by the owner on the artifact's page on claude.ai.

## 9. Collaboration conventions

- Work on branches, open PRs into `main`. Keep the game a single `index.html` unless there's a strong reason.
- Keep `CONTEXT.md` identical across repos; update the date and status when things change.
- Don't commit secrets; there are none needed.
