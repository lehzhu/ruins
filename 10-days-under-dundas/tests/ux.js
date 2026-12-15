// UX checks: settings persistence (localStorage), reduced-motion default, first-run tutorial flow and skip,
// solo pause menu, and auto quality: downgrade when frame times rise, recovery with hysteresis when they fall. Solo, mock=noroom.
const { openPlayers } = require('../test/harness.js');
const OUT = __dirname + '/shots/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const D = (p, f) => p.evaluate(f);
async function open(q = '') { const r = await openPlayers((__dirname + '/..'), 1, { query: 'mock=noroom,nodb' + q }); r.pages[0].on('console', (m) => { if (m.type() === 'warning') r.errors.push('warn ' + m.text().slice(0, 300)); }); await sleep(900); return r; }
(async () => {
  // ---------- settings persist across a reload ----------
  {
    const { browser, pages, errors } = await open();
    const p = pages[0];
    ok((await D(p, () => window.__dd.settings.text)) === 'fast', 'default text speed is fast');
    await p.click('#bSet'); await sleep(200);
    ok(await p.isVisible('#settings'), 'settings panel opens from the HUD');
    await p.$eval('#sMaster', (e) => { e.value = 35; e.dispatchEvent(new Event('input')); });
    await p.$eval('#sMusic', (e) => { e.value = 10; e.dispatchEvent(new Event('input')); });
    await p.click('#sText button[data-v="normal"]'); await p.click('#sQual button[data-v="low"]');
    await p.click('#sHc'); await p.click('#sCb'); await p.click('#sRm');
    await p.screenshot({ path: OUT + 'ux-settings.png' });
    await p.click('#sClose'); await sleep(150);
    ok(!(await p.isVisible('#settings')), 'settings panel closes');
    await p.reload(); await sleep(900);
    const s = await D(p, () => ({ ...window.__dd.settings, q: window.__dd.quality, hc: document.documentElement.classList.contains('hc'), cb: document.documentElement.classList.contains('cb'), rmc: document.documentElement.classList.contains('rm') }));
    ok(Math.abs(s.master - 0.35) < 0.01 && Math.abs(s.music - 0.1) < 0.01, 'volumes persisted ' + JSON.stringify([s.master, s.music]));
    ok(s.text === 'normal' && s.q === 'low', 'text speed and quality persisted');
    ok(s.hc && s.cb && s.rm === true && s.rmc, 'high contrast, colour-blind markers and reduced motion persisted and applied');
    await p.click('#bSet2'); await sleep(150);
    ok((await p.$eval('#sMaster', (e) => e.value)) === '35' && await p.$eval('#sHc', (e) => e.classList.contains('on')), 'settings panel reflects saved values');
    await p.keyboard.press('Escape'); await sleep(100); ok(!(await p.isVisible('#settings')), 'Escape closes settings');
    ok(!errors.length, 'settings: no errors ' + JSON.stringify(errors));
    await browser.close();
  }
  // ---------- reduced motion follows the OS by default ----------
  {
    const { browser, pages } = await openPlayers((__dirname + '/..'), 1, { query: 'mock=noroom,nodb' });
    const p = pages[0]; await p.emulateMedia({ reducedMotion: 'reduce' }); await p.reload(); await sleep(700);
    ok((await D(p, () => window.__dd.settings.rm)) === true, 'prefers-reduced-motion turns reduced motion on by default');
    await browser.close();
  }
  // ---------- tutorial: full flow, then it stays done ----------
  {
    const { browser, pages, errors } = await open();
    const p = pages[0];
    await p.click('#bSolo'); await p.click('#bStart'); await sleep(900);
    let t = await D(p, () => window.__dd.tut);
    ok(t.visible && t.step === 0, 'tutorial shows during the countdown ' + JSON.stringify(t));
    await sleep(3600);
    t = await D(p, () => window.__dd.tut); ok(t.step === 1 && /Move|move/.test(await p.textContent('#tutT')), 'step: move');
    await p.screenshot({ path: OUT + 'ux-tutorial.png' });
    await p.keyboard.down('s'); await sleep(700); await p.keyboard.up('s'); await sleep(200);
    t = await D(p, () => window.__dd.tut); ok(t.step === 2, 'step: grab, after moving ' + t.step);
    const it = await D(p, () => { const g = window.__dd.G; const i = g.it.find((x) => x[5] === 0 && x[1] <= 10 && x[3] > 400); const m = window.__dd.me; m.x = i[2]; m.y = i[3]; return i[0]; });
    await sleep(100); await p.keyboard.press('e'); await sleep(500);
    t = await D(p, () => window.__dd.tut); ok(t.step === 3, 'step: carry it to the stairs, after grabbing ' + t.step);
    await D(p, () => { const m = window.__dd.me; m.x = 855; m.y = 650; }); await sleep(600);
    t = await D(p, () => window.__dd.tut); ok(t.step === 4, 'step: drones, after a drop-off ' + t.step);
    await D(p, () => { window.__dd.G.t = 9; }); await sleep(5600);
    t = await D(p, () => window.__dd.tut); ok(t.done && !t.visible, 'tutorial completes on its own');
    ok((await D(p, () => localStorage.getItem('dd_tut'))) === 'done', 'tutorial completion is remembered');
    await D(p, () => { window.__dd.G.t = 0.01; }); await sleep(300); await D(p, () => { window.__dd.G.tm = 0; }); await sleep(500);
    // second run: no tutorial
    await p.evaluate(() => { document.getElementById('pQuit'); });
    ok(!errors.length, 'tutorial: no errors ' + JSON.stringify(errors));
    await browser.close();
  }
  {
    const { browser, pages, errors } = await open();
    const p = pages[0];
    await p.click('#bSolo'); await p.click('#bStart'); await sleep(1200);
    ok(await p.isVisible('#tutSkip'), 'skip button visible');
    await p.click('#tutSkip'); await sleep(200);
    const t = await D(p, () => window.__dd.tut); ok(t.done && !t.visible, 'skip hides the tutorial for good');
    ok(await p.isVisible('#toast'), 'skip explains how to replay');
    await p.reload(); await sleep(800); await p.click('#bSolo'); await p.click('#bStart'); await sleep(1200);
    ok(!(await D(p, () => window.__dd.tut.visible)), 'no tutorial on later runs');
    await p.click('#bSet'); await sleep(100); await p.click('#sClose');
    // replay from the title
    ok(!errors.length, 'skip: no errors ' + JSON.stringify(errors));
    await browser.close();
  }
  // ---------- pause (solo only) ----------
  {
    const { browser, pages, errors } = await open();
    const p = pages[0]; await D(p, () => localStorage.setItem('dd_tut', 'done')); await p.reload(); await sleep(800);
    await p.click('#bSolo'); await p.click('#bStart'); await sleep(4600);
    ok(await p.isVisible('#bPause'), 'pause button shows in a solo dash');
    await p.keyboard.press('Escape'); await sleep(200);
    ok(await D(p, () => window.__dd.paused) && await p.isVisible('#pause'), 'Escape pauses');
    const t0 = await D(p, () => window.__dd.G.t); const x0 = await D(p, () => window.__dd.me.x);
    await p.keyboard.down('d'); await sleep(1200); await p.keyboard.up('d');
    const t1 = await D(p, () => window.__dd.G.t); const x1 = await D(p, () => window.__dd.me.x);
    ok(t1 === t0 && x1 === x0, `time and movement stop while paused (t ${t0}->${t1})`);
    await p.screenshot({ path: OUT + 'ux-pause.png' });
    await p.click('#pResume'); await sleep(800);
    ok(!(await D(p, () => window.__dd.paused)) && (await D(p, () => window.__dd.G.t)) < t0, 'resume continues the clock');
    await p.click('#bPause'); await sleep(150); await p.click('#pQuit'); await sleep(300);
    ok((await D(p, () => window.__dd.mode)) === 'menu' && await p.isVisible('#menu'), 'quit to title from the pause menu');
    ok(!errors.length, 'pause: no errors ' + JSON.stringify(errors));
    await browser.close();
  }
  // ---------- auto quality downgrade ----------
  {
    const { browser, pages, errors } = await open();
    const p = pages[0];
    ok((await D(p, () => window.__dd.quality)) === 'high', 'auto starts at high');
    await D(p, () => { window.__dd.debugSlow = 45; });
    let q = 'high'; for (let i = 0; i < 30 && q !== 'low'; i++) { await sleep(500); q = await D(p, () => window.__dd.quality); }
    const log = await D(p, () => window.__dd.qlog);
    ok(q === 'low' && log.length === 2, 'slow frames step quality down to low ' + JSON.stringify(log));
    // recovery: once frames are fast again for a while, quality climbs back (never straight away)
    await D(p, () => { window.__dd.debugSlow = 0; });
    await sleep(2500); ok((await D(p, () => window.__dd.quality)) === 'low', 'no instant climb back after one fast moment');
    for (let i = 0; i < 40 && q === 'low'; i++) { await sleep(500); q = await D(p, () => window.__dd.quality); }
    let log2 = await D(p, () => window.__dd.qlog);
    ok(q !== 'low' && log2.some((e) => e.dir === 'up'), 'fast frames step quality back up ' + JSON.stringify(log2.slice(2)));
    // hysteresis: a level that proved slow right after the climb needs a longer fast streak next time, so no flapping
    await D(p, () => { window.__dd.debugSlow = 45; });
    for (let i = 0; i < 30 && q !== 'low'; i++) { await sleep(500); q = await D(p, () => window.__dd.quality); }
    await D(p, () => { window.__dd.debugSlow = 0; });
    const n0 = (await D(p, () => window.__dd.qlog)).length; await sleep(9000);
    log2 = await D(p, () => window.__dd.qlog);
    ok(q === 'low' && log2.length === n0, 'after a failed climb the next one waits longer (no flapping) ' + JSON.stringify(log2.slice(n0)));
    await browser.close();
    const r2 = await open('&q=high'); const p2 = r2.pages[0];
    await D(p2, () => { window.__dd.debugSlow = 45; }); await sleep(6000);
    ok((await D(p2, () => window.__dd.quality)) === 'high', 'a forced quality level is never auto-downgraded');
    await D(p2, () => { window.__dd.debugSlow = 0; });
    ok(!errors.length && !r2.errors.length, 'quality: no errors');
    await r2.browser.close();
  }
  console.log(fails ? `${fails} FAILURES` : 'ALL PASS');
})();
