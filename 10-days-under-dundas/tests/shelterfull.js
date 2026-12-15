// Visual: full shelter (4 players + family + Mercer, tools) showing the longest event cards, on desktop, a 720px pane and a phone.
const { openPlayers } = require('../test/harness.js');
const OUT = __dirname + '/shots/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const EVS = [['cv2', {}], ['trader', {}], ['sg2', { m: 2 }], ['rd2', { m: 0 }], ['exped', { op: [0, 1, 2, 4, 5] }]];
(async () => {
  for (const vp of [{ width: 1024, height: 768 }, { width: 720, height: 800 }, { width: 390, height: 844, q: '&touch=1' }]) {
    const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { query: 'mock=noroom' + (vp.q || ''), viewport: vp });
    const p = pages[0]; p.on('console', (m) => { if (m.type() === 'warning') errors.push(m.text()); });
    await sleep(600); await p.click('#bSolo'); await p.click('#bStart'); await sleep(300);
    await p.evaluate(() => {
      const g = window.__dd.G;
      g.rs = [['solo', 'Ana', '#c8743a'], ['x2', 'Bartholomew', '#7f9bb0'], ['x3', 'Cy', '#9fae7a'], ['x4', 'Dee', '#b56a6a']];
      g.in = [1, 1, 1, 0]; g.ak = [0, 0, 0, 0]; g.sp = [0, 0, 0, 0]; g.it.forEach((it) => { it[5] = 2; });
      window.__dd.me.k = g.k; window.__dd.me.x = 855; window.__dd.me.y = 650; g.t = 0.01; g.cd = 0;
    });
    await sleep(800); await p.evaluate(() => { window.__dd.G.S.fm.forEach((m, i) => { if (m.k === 'p' && i < 3) m.st = 'in'; }); window.__dd.G.tm = 0; }); await sleep(400);
    // end day 1 so the journal shows a normal night page
    await p.click('#bEnd'); await sleep(500);
    for (const [id, extra] of EVS) {
      await p.evaluate(([id, extra]) => {
        const S = window.__dd.G.S; S.fm[1].hu = 15; S.fm[4].sk = 1; S.f.sx = 2; S.f.sr = 1; S.su.f = 14; S.su.bat = 1;
        if (!S.fm.some((m) => m.k === 'mer')) S.fm.push({ n: 'Mercer', k: 'mer', s: -1, hp: 75, hu: 40, th: 40, mo: 50, st: 'in', aw: 0, sk: 0 });
        S.jr = [['g.eat', [0, 1, 4], [0, 1, 2, 4, 5], 0], ['g.stp'], ['g.fs_th'], ['g.v1']];
        S.ev = { id, ...extra };
      }, [id, extra]);
      await sleep(300);
      await p.screenshot({ path: OUT + `shelter-${id}-${vp.width}.png` });
      if (vp.width === 390) { await p.evaluate(() => document.getElementById('shelter').scrollTo(0, 700)); await sleep(150); await p.screenshot({ path: OUT + `shelter-${id}-${vp.width}-b.png` }); await p.evaluate(() => document.getElementById('shelter').scrollTo(0, 0)); }
    }
    console.log(vp.width, 'ERR', errors);
    await browser.close();
  }
})();
