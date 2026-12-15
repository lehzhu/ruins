// Visual checks: carry family, drones, crowded HUD. Moves the local survivor directly for framing.
const { openPlayers } = require('../test/harness.js');
const OUT = __dirname + '/shots/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { query: 'mock=noroom' });
  const p = pages[0]; p.on('console', (m) => { if (m.type() === 'warning') errors.push(m.text()); });
  await sleep(800); await p.click('#bSolo'); await p.click('#bStart'); await sleep(4500);
  await p.evaluate(() => { const m = window.__dd.me; m.x = 150; m.y = 175; });
  await p.keyboard.press('e'); await sleep(300);
  await p.evaluate(() => { const m = window.__dd.me; m.x = 300; m.y = 420; });
  await p.keyboard.down('d'); await sleep(900); await p.keyboard.up('d');
  await p.screenshot({ path: OUT + 'vis-theo.png' });
  const G = await p.evaluate(() => window.__dd.G);
  console.log('carried', G.it.filter((i) => i[5] === 1).map((i) => i[1]));
  await sleep(23500);
  await p.evaluate(() => { const m = window.__dd.me; m.x = 700; m.y = 560; });
  await sleep(1500);
  await p.screenshot({ path: OUT + 'vis-drones.png' });
  console.log('ERR', errors);
  await browser.close();
})();
