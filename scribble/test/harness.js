// Test harness: serve a game folder offline, inject the mock runtime, open N players.
// Usage from a test script:
//   const { openPlayers } = require('./test/harness.js');
//   const { browser, pages, errors } = await openPlayers(__dirname + '/..', 2, { topics: ['ready','vote'] });
//   ... drive pages (keyboard/mouse), page.screenshot({path}) ...
//   await browser.close();
// - Pages share one browser context, so their mock rooms and mock db connect.
// - The game is served at https://game.test/index.html (+ any sibling files).
// - Requests to cdnjs/jsdelivr/unpkg for three.js r128 are served from _vendor.
//   Any other CDN URL is reported in `errors` (the container cannot reach CDNs).
// - `topics`: the room event topics you will declare; emitting any other one fails, like production.
// - `query`: extra query string, e.g. 'mock=noroom' to test solo fallback.
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const VENDOR = process.env.VENDOR || (fs.existsSync(path.join(__dirname, '..', 'node_modules', 'three')) ? path.join(__dirname, '..', 'node_modules') : '/home/user/toronto-games/_vendor/node_modules');
const MOCK = fs.readFileSync(path.join(__dirname, 'mockclaude.js'), 'utf8');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };

function vendorFor(url) {
  // three.js r128 / 0.128.0 UMD builds
  if (/three(\.js)?[@/]r?0?\.?128(\.0)?\/.*three\.min\.js/.test(url) || /three\.js\/r128\/three\.min\.js/.test(url)) return path.join(VENDOR, 'three/build/three.min.js');
  if (/three@0\.128\.0\/build\/three\.js/.test(url)) return path.join(VENDOR, 'three/build/three.js');
  const m = url.match(/(?:cdn\.jsdelivr\.net\/npm|unpkg\.com)\/(@?[^@]+)@([^/]+)\/(.+)$/);
  if (m) { const f = path.join(VENDOR, m[1], m[3]); if (fs.existsSync(f)) return f; }
  return null;
}

async function openPlayers(dir, n = 1, opts = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1024, height: 768 }, deviceScaleFactor: 1 });
  const errors = [];
  await context.addInitScript({ content: `window.__MOCK_TOPICS__=${JSON.stringify(opts.topics || null)};\n` + MOCK });
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith('https://game.test/')) {
      const rel = decodeURIComponent(new URL(url).pathname.slice(1)) || 'index.html';
      const f = path.join(dir, rel);
      if (fs.existsSync(f)) return route.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' });
      errors.push('404 ' + url); return route.fulfill({ status: 404, body: '' });
    }
    if (url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    const v = vendorFor(url);
    if (v) return route.fulfill({ body: fs.readFileSync(v), contentType: 'text/javascript' });
    if (/fonts\.(googleapis|gstatic)\.com/.test(url) && process.env.REAL_FONTS) return route.continue();
    if (/fonts\.(googleapis|gstatic)\.com/.test(url)) return route.fulfill({ status: 200, body: '', contentType: 'text/css' });
    errors.push('blocked external request (not vendored, may also be blocked by CSP in production): ' + url);
    return route.fulfill({ status: 404, body: '' });
  });
  const pages = [];
  for (let i = 0; i < n; i++) {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`[p${i}] pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`[p${i}] console.error: ${m.text()}`); });
    await page.goto('https://game.test/index.html' + (opts.query ? '?' + opts.query : ''));
    pages.push(page);
  }
  return { browser, context, pages, errors };
}

module.exports = { openPlayers };
