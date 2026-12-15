// Storyline path through the real UI: a solo run with the radio, where Static's arc is played out by votes
// (listen all night, then listen to the end), which unlocks the convoy on day 10 and the Convoy ending.
const { openPlayers } = require('../test/harness.js');
const OUT = __dirname + '/shots/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { query: 'mock=noroom' });
  const p = pages[0]; p.on('console', (m) => { if (m.type() === 'warning') errors.push(m.text()); });
  await sleep(600); await p.click('#bSolo'); await p.click('#bStart'); await sleep(300);
  await p.evaluate(() => { const g = window.__dd.G; g.it.forEach((it) => { it[5] = 2; }); const D = window.__dd; D.me.k = g.k; D.me.x = 855; D.me.y = 650; g.t = 0.01; g.cd = 0; });
  await sleep(500); await p.evaluate(() => { window.__dd.G.tm = 0; }); await sleep(400);
  const S0 = await p.evaluate(() => window.__dd.G.S);
  ok(S0 && S0.a.st && S0.su.rad === 1, 'radio saved: Static arc is active ' + JSON.stringify(S0.a));
  const seen = [];
  for (let d = 0; d < 12; d++) {
    const S = await p.evaluate(() => window.__dd.G.S); if (S.end) break;
    const id = S.ev && S.ev.id; seen.push(S.d + ':' + id);
    const opts = await p.$$('#evbox .opt:not(.dis)');
    const labels = await p.$$eval('#evbox .opt:not(.dis)', (els) => els.map((e) => e.textContent));
    let k = 0;
    if (id === 'st1') k = labels.findIndex((t) => /Listen all night/.test(t));
    if (id === 'st2') k = labels.findIndex((t) => /Listen to the end|transit map/.test(t));
    if (id === 'last') k = labels.findIndex((t) => /Union/.test(t));
    if (id === 'cv2' || id === 'cv3') k = labels.findIndex((t) => /Ignore|not going/.test(t));
    if (k < 0) k = 0;
    if (opts.length) await opts[k].dispatchEvent('pointerdown');
    const r = await p.$$('#ropts .opt'); if (r.length) await r[S.d % 2 ? 0 : Math.min(1, r.length - 1)].dispatchEvent('pointerdown');
    if (id === 'st2' || id === 'last') await p.screenshot({ path: OUT + `rescue-${id}.png` });
    await p.click('#bEnd'); await sleep(350);
  }
  const S = await p.evaluate(() => window.__dd.G.S);
  console.log('days:', seen.join('  '));
  console.log('flags:', JSON.stringify(S.f), 'end', S.end);
  ok(seen.some((x) => /st1/.test(x)) && seen.some((x) => /st2/.test(x)), "Static's two broadcasts happened");
  ok(S.f.cv === 1, 'coordinates decoded');
  ok(S.end === 1, 'Convoy ending reached through play');
  await p.screenshot({ path: OUT + 'rescue-after.png' });
  ok(!errors.length, 'no errors ' + JSON.stringify(errors));
  console.log(fails ? `${fails} FAILURES` : 'ALL PASS');
  await browser.close();
})();
