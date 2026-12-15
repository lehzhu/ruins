// Phone viewport 390x844 (touch UI forced with ?touch=1), solo: menu, dash w/ joystick, drones, shelter.
const { openPlayers } = require('../test/harness.js');
const OUT = __dirname + '/shots/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query: 'mock=noroom,nodb&touch=1', viewport: { width: 390, height: 844 } });
  const p = pages[0]; p.on('console', (m) => { if (m.type() === 'warning') errors.push('warn ' + m.text().slice(0, 400)); });
  await sleep(1000);
  await p.screenshot({ path: OUT + 'phone-menu.png' });
  await p.click('#bSolo'); await sleep(300);
  await p.screenshot({ path: OUT + 'phone-wait.png' });
  await p.click('#bStart'); await sleep(1200);
  await p.screenshot({ path: OUT + 'phone-countdown.png' });
  await sleep(3200);
  // joystick drag down
  await p.mouse.move(100, 650); await p.mouse.down(); await p.mouse.move(100, 700, { steps: 4 }); await sleep(800);
  await p.mouse.move(160, 680, { steps: 3 }); await sleep(600);
  await p.screenshot({ path: OUT + 'phone-dash.png' });
  await p.mouse.up();
  const me = await p.evaluate(() => ({ x: window.__dd.me.x, y: window.__dd.me.y }));
  console.log('me after joystick', me);
  await p.tap ? null : null;
  await p.click('#grab');
  await sleep(23000);
  await p.screenshot({ path: OUT + 'phone-drones.png' });
  await sleep(6000);
  await p.screenshot({ path: OUT + 'phone-sum.png' });
  await sleep(13000);
  console.log('state', await p.evaluate(() => JSON.stringify({ ph: window.__dd.G.ph, tm: window.__dd.G.tm, t: window.__dd.G.t, end: window.__dd.G.S && window.__dd.G.S.end })));
  await p.screenshot({ path: OUT + 'phone-shelter.png' });
  await p.evaluate(() => document.getElementById('shelter').scrollTo(0, 600));
  await sleep(200);
  await p.screenshot({ path: OUT + 'phone-shelter2.png' });
  console.log('ERRORS', JSON.stringify(errors));
  await browser.close();
})();
