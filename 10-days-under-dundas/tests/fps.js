// Frame-rate probe under the headless harness (SwiftShader). Measures the dash at forced quality levels
// (?q=high|medium|low) and in auto mode (which may downgrade itself), at 1024x768 and a 390x844 phone.
const { openPlayers } = require('../test/harness.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const qs = (process.env.QS || 'high,medium,low,auto').split(',');
  for (const vp of [{ width: 1024, height: 768 }, { width: 390, height: 844 }]) {
    for (const q of qs) {
      const { browser, pages } = await openPlayers((__dirname + '/..'), 1, { query: 'mock=noroom&q=' + q, viewport: vp });
      const p = pages[0]; await sleep(800); await p.click('#bSolo'); await p.click('#bStart'); await sleep(5000);
      const fps = await p.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); function f() { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else res(n / 3); } requestAnimationFrame(f); }));
      const ql = await p.evaluate(() => window.__dd.quality); const wm = await p.evaluate(() => window.__dd.frameMs);
      console.log(vp.width, 'q=' + q, 'fps', fps.toFixed(1), 'ms/frame', (1000 / fps).toFixed(1), 'running at', ql, 'script+draw ms', wm);
      await browser.close();
    }
  }
})();
