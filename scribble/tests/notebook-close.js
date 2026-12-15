// Notebook closes with Esc, Enter on empty, click on the view, and T when the text box isn't focused.
const { openPlayers } = require('../test/harness.js');
(async () => {
  const { browser, pages, errors } = await openPlayers(__dirname + '/..', 1, { query: 'mock=noroom,nodb' });
  const p = pages[0]; await p.waitForTimeout(2500);
  const isOpen = () => p.evaluate(() => document.getElementById('write').classList.contains('on'));
  // get into play mode from the cover
  const start = await p.$('#bSolo') || await p.$('button:has-text("solo")') || await p.$('button:has-text("Draw")');
  if (start) await start.click(); await p.waitForTimeout(2500);
  const results = {};
  const open = async () => { await p.keyboard.press('KeyT'); await p.waitForTimeout(300); return isOpen(); };
  results.openT = await open();
  await p.keyboard.type('tiny'); results.typedT = await p.evaluate(() => document.getElementById('wIn').value);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200); results.esc = !(await isOpen());
  await open(); await p.keyboard.press('Enter'); await p.waitForTimeout(200); results.enterEmpty = !(await isOpen());
  await open(); await p.mouse.click(500, 300); await p.waitForTimeout(200); results.clickView = !(await isOpen());
  await open(); await p.evaluate(() => document.getElementById('wIn').blur()); await p.keyboard.press('KeyT'); await p.waitForTimeout(200); results.tUnfocused = !(await isOpen());
  console.log(results, 'errors:', errors);
  await browser.close();
})();
