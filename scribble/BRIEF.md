# Toronto After — shared brief for every game builder

You are building ONE multiplayer browser game that will be published as a claude.ai artifact
(a single self-contained HTML page hosted at a claude.ai link). Read this whole file first.

## Shared world (all games)
Post-apocalyptic Toronto: Dundas Square, TTC stations, Eaton Centre, the PATH, the Gardiner, Yonge St, the CN Tower.
Recurring threats: raiders from the Eaton Centre, AI drones, a rogue city AI called **CIVIC**, toxic storms.
Shared lore to weave in lightly: CIVIC is the one villain; its drones are its eyes; it sweeps the city on a
**scan cycle**, which is why everything is timed. The TTC is shelter and travel. A pirate radio voice
("Radio Kensington", host calls herself **Static**) crackles in now and then. CIVIC's core is in the CN Tower.

Each game keeps its OWN visual theme (given in your task). Do not share a look with the other games.

## Originality (hard rule)
Mechanics may be inspired by genres, but never copy an existing game's name, characters, art, UI, music,
levels or look. Don't name or reference other commercial games anywhere in the page (title, text, comments,
meta tags). Toronto landmarks and the TTC are fine as real-world places. Don't use TTC's or any company's logos.

## Platform rules (the page is refused or breaks otherwise)
- One complete HTML file at `/home/user/toronto-games/<your-folder>/index.html`, starting `<!DOCTYPE html>`.
  All CSS/JS inline. No remote images/audio/fonts files except Google Fonts stylesheets. Draw art in code
  (canvas, SVG, three.js geometry, procedural canvas textures). Sound: WebAudio synthesis only, started from a click.
- Scripts may load ONLY from cdnjs.cloudflare.com (preferred), cdn.jsdelivr.net/npm/, unpkg.com. For three.js use
  exactly `https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js` (global `THREE`, r128 API:
  no addons from examples/; write your own controls). Put the page's first visible content before library scripts.
- `fetch`/WebSocket to other hosts are blocked. alert/confirm/prompt, window.open, downloads are refused:
  build dialogs into the page.
- Pointer lock and fullscreen only from a click handler, wrapped in try/catch; if refused, fall back to
  click-drag / arrow-key look. Audio only after a user gesture.
- `<title>` = the game's name. Right after it add `<meta name="claude:search" content="...">`: 2–4 plain
  sentences (<600 chars) on what the game is, how you play, how it looks, its genre. Name no other game.
- Add `<meta name="viewport" content="width=device-width, initial-scale=1">`. Must work in a ~720px-wide pane and
  on a phone (touch controls), and at desktop sizes. The game is the picture: a designed housing, characterful
  sprites/models, atmosphere. Respect prefers-reduced-motion for non-essential motion (screen shake, etc.).
- The viewer may set `data-theme="dark"|"light"` on <html>; your game can keep its own fixed palette, but the
  page must read well either way.
- Treat everything other players send as untrusted text: set it with textContent, never innerHTML; clamp numbers.
- Script last in <body>, wrapped in `{ }` or an async IIFE; never let one error kill the game loop.

## Multiplayer runtime (the only networking available)
Capabilities are reached via `const room = await claude.use("room")` (also `"db"`, `"user"`). Each may resolve
`null` (signed out, not granted, or offline) — and may take a while. **The game must be fully playable solo
from the first second** and light up multiplayer when `room` arrives. Never read `window.claude.room` directly.

### room (live, nothing persists, ~40 msgs/s total budget shared by emit+presence)
- `room.presence(patch)` — merge into MY presence object (≤4 KiB JSON total). Anyone can set presence, even
  view-only viewers. Sent coalesced ~30/s; call freely. Send absolute state, never deltas. `null` removes a key.
- `room.onPeers(fn)` — `fn({peers, joined, left, updated})`, at most once per frame. Each peer:
  `{peer, by, isMe, sameTab, kind, guest, presence, updatedAt}`. `peer` is an opaque per-tab label, same on
  every page. `room.peers()` is a synchronous getter. First delivery may show only you; others arrive within a
  second or two. Ignore peers whose `kind !== "viewer"`.
- `room.emit(topic, data)` / `room.on(topic, fn)` — moments (≤4 KiB, a few per second). Topics match
  `^[a-z][a-z0-9_.-]{0,47}$`. **Emitting is only allowed on topics the page declares** (max 16), and even then
  only for people with Contributor access or above — **plain Viewers cannot emit**. So: put essential game
  state in **presence** (works for everyone); use emit only for optional extras, and handle rejection silently.
- `room.join(name)` → named room with the same calls (+ `leave()`); use for lobbies/matches, e.g. `race-k3f9`.
  Names match `^[a-z0-9][a-z0-9_.-]{0,47}$`. The lobby room (the `room` object itself) is shared by everyone.
- `room.connected()`, `room.onConnection(fn)`.
- Recommended pattern — **host-authoritative via presence**: among peers in the same (named) room who are
  "in the game", the host is the one with the lexicographically smallest `peer` label (re-elect when they
  leave). The host simulates shared state (enemies, timers, world objects, scores) and publishes a compact
  snapshot in ITS presence (e.g. `presence({g: {...}})`, stay well under 4 KiB; quantize numbers, short keys).
  Everyone publishes their own avatar/input/requests in their own presence (e.g. `{n:"nick", c:"#hex",
  x, y, a, req:{id:7, act:"pickup", item:12}}` with an increasing request id the host acknowledges in its
  snapshot). Interpolate remote positions. Late joiners just read presence. If the host leaves, the next one
  takes over from the last snapshot it saw.
- Player names: let each player type a nickname (default like "Survivor 42") and pick/get a colour; keep it in
  presence. Escape it on render.

### db (optional; persistent shared documents)
`const db = await claude.use("db")` (null when signed out). `db.doc("colony/main")` (even segment count) /
`db.collection("scores")` (odd). Doc ref: `get()`, `set(obj)`, `update(obj)`, `delete()`, `onSnapshot(fn)`.
Collection: `doc(id)`, `where(f,op,v)`, `orderBy(f,"desc")`, `limit(n)`, `get()`, `onSnapshot(fn)`.
Snapshot: `snap.exists` (boolean), `snap.data()` (frozen — copy before editing), `snap.metadata.fromCache`;
query snapshot has `docs`. Never write starter data on load or after a read that timed out/errored. One write
at a time per doc, only on change. Keep one doc per item for edited lists (docs are size-capped, keep each small,
< ~50 KB). Only Contributors+ can write by default; handle refused writes gracefully (play continues, show a
quiet "progress not saved" note). Use db only if your task says so.

### ui
The page will declare `ui: {claims: "all"}`, which removes the platform's Share/Comment/People row. Put these
custom elements somewhere tasteful in your HUD/menu (they render nothing when not offered; no script needed):
`<claude-people></claude-people> <claude-share></claude-share>`.

### What you must report back (top of index.html as an HTML comment AND in your final message)
```
<!-- CAPABILITIES: {"room":{"topics":{"<topic>":"interact", ...}}, "db":{...rules or {}}, "ui":{"claims":"all"}} -->
```
List every room topic you emit (or `"topics":{}` if presence only). Include db only if used; if used, give
rules, e.g. `{"rules":[{"path":"colony","read":"view","write":"interact"}]}`.

## Testing (required before you finish)
The container has no CDN access; use the harness, which serves your folder offline, vendors three.js r128,
and injects a faithful mock of `claude.use` (rooms via BroadcastChannel, db via localStorage):
```js
const { openPlayers } = require('/home/user/toronto-games/_test/harness.js');
const { browser, pages, errors } = await openPlayers('/home/user/toronto-games/<folder>', 2, { topics: [/* your topics */] });
// opts.query: 'mock=noroom,nodb' tests the solo fallback
```
Read `/home/user/toronto-games/_test/harness.js` and `mockclaude.js` (do not modify them; never ship the mock).
Write your test scripts in `/home/user/toronto-games/<folder>/tests/` (they won't be published). Playwright
headless chromium is preinstalled (`require('playwright')`); WebGL works via SwiftShader (slow but fine).
Verify at least: (1) zero page errors/console errors, (2) solo play with `mock=noroom,nodb` works end to end,
(3) two players in one room see each other and shared state syncs (host + client), (4) host leaving hands over,
(5) a 390×844 phone viewport is usable. Take screenshots (deviceScaleFactor 1) and LOOK at them with the Read
tool; fix anything ugly or broken. Iterate until it's genuinely fun and polished, not a stub.

Do NOT publish anything, do not call artifact tools. Do not touch other games' folders.
Final message: folder path, CAPABILITIES JSON, controls summary, what multiplayer does, test results, known limits.
