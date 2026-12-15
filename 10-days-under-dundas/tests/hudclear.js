// HUD clearance: the DOM HUD buttons (pause / settings / sound / fullscreen) must never sit on the scene.
// For 720x560, 1024x768, 1280x800, 1920x1080 and a 390x844 touch phone, walks title -> lobby -> dash (incl. the drone
// phase with the camera in the lower square) -> summary -> shelter -> ending and checks the HUD's box never intersects
// the game frame (or, on the phone's scrolling shelter page, the band and the journal). Screenshots the drone phase.
const { openPlayers } = require('../test/harness.js');
const OUT = __dirname + '/shots/hud/';
require('fs').mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const VPS = [[720, 560], [1024, 768], [1280, 800], [1920, 1080], [390, 844, '&touch=1']];
(async () => {
  for (const [w, h, q] of VPS) {
    const tag = `${w}x${h}`;
    const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { query: 'mock=noroom,nodb' + (q || ''), viewport: { width: w, height: h } });
    const p = pages[0]; await sleep(1000);
    const check = async (where, extraSel) => {
      const r = await p.evaluate((extraSel) => {
        const hb = [...document.querySelectorAll('#hud > *')].filter((e) => e.offsetWidth && getComputedStyle(e).display !== 'none').map((e) => e.getBoundingClientRect());
        const hit = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
        const targets = [];
        const loose = document.getElementById('menu').classList.contains('loose');
        const fr = document.getElementById('frame').getBoundingClientRect();
        targets.push(['frame', fr]);
        for (const sel of extraSel) for (const e of document.querySelectorAll(sel)) if (e.offsetWidth) targets.push([sel, e.getBoundingClientRect()]);
        const bad = []; for (const b of hb) for (const [n, t] of targets) if (hit(b, t)) bad.push(n);
        return { n: hb.length, bad, loose, hudBottom: Math.max(0, ...hb.map((b) => b.bottom)), frameTop: fr.top };
      }, extraSel || []);
      ok(r.n > 0 && !r.bad.length, `${tag} ${where}: ${r.n} HUD buttons clear of the scene${r.bad.length ? ' (overlaps ' + r.bad.join(',') + ')' : ''}`);
    };
    await check('title');
    await p.click('#bSolo'); await sleep(500); await check('lobby');
    await p.click('#bStart'); await sleep(4300); await check('dash');
    await p.evaluate(() => { window.__dd.G.t = 8.6; const m = window.__dd.me; m.x = 640; m.y = 600; });
    await sleep(1500); await check('drone phase, lower square'); await p.screenshot({ path: OUT + tag + '-drones.png' });
    await p.evaluate(() => { const m = window.__dd.me; m.x = 120; m.y = 640; }); await sleep(900); await check('drone phase, lower-left corner');
    await p.evaluate(() => { const m = window.__dd.me; m.x = 900; m.y = 120; }); await sleep(900); await check('top-right corner');
    await p.evaluate(() => { const m = window.__dd.me; m.x = 855; m.y = 650; window.__dd.G.t = 0.05; }); await sleep(2600); await check('summary');
    await p.evaluate(() => { window.__dd.G.tm = 0; }); await sleep(1200);
    const loose = await p.evaluate(() => document.getElementById('shelter').classList.contains('loose'));
    await check('shelter', loose ? ['#shelter .band', '#journal'] : []);
    await p.screenshot({ path: OUT + tag + '-shelter.png' });
    ok(!errors.length, `${tag}: no errors ${JSON.stringify(errors.slice(0, 4))}`);
    await browser.close();
  }
  console.log(fails ? `${fails} FAILURES` : 'ALL PASS');
})();
