// Run with Playwright installed and the repository served over HTTP.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM,
    args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: {width: 960, height: 600} });
    const errors = [];
    page.on('pageerror', e => { console.error(e); errors.push(e.message) });
    await page.addInitScript(() => localStorage.setItem('scrawl6-settings', '{"gfx":"low"}'));
    const entry = new URL(process.env.BASE_URL || 'http://localhost:8108/');
    entry.searchParams.set('level','bayview');
    await page.goto(entry.href, {waitUntil:'domcontentloaded', timeout:120000});
    async function ready() {
      await page.waitForFunction(() => window.__g?.state() === 'title', null, {timeout:120000});
    }
    await ready();
    await page.evaluate(() => {
      window.__freeze = true;
      document.querySelector('#go').click();
    });
    const result = await page.evaluate(() => {
      const g = window.__g;
      g.setState('play');
      Object.assign(g.G, {wave:3, left:0, queue:0, inter:.01});
      Object.assign(g.P, {pts:1840, freeWord:false, words:['ladder'], kills:33});
      g.give(g.lookup('ladder'));
      g.P.inv[0].n = 1;
      g.update(.04);
      const hint = document.querySelector('#hobj').textContent;
      g.P.p.copy(g.EX());
      g.update(.04);
      return [g.G.wave, hint, g.state()];
    });
    assert.equal(result[0],3);
    assert.match(result[1],/Stairs/);
    assert.equal(result[2],'end');
    await page.click('#continueRun');
    await page.waitForURL(/level=street/);
    await ready();
    const run = await page.evaluate(() => {
      const {P,G} = window.__g;
      return [P.pts,P.freeWord,P.words,P.inv[0].n,G.wave,P.kills];
    });
    assert.deepEqual(run,[1840,false,['ladder'],1,3,33]);
    assert.deepEqual(errors,[]);
    console.log('Station exit, navigation and persistent street handoff passed');
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 });
