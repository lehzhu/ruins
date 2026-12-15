// Solo fallback test: mock=noroom,nodb. Plays a dash with a scripted bot, then the shelter to the end.
const { openPlayers } = require('../test/harness.js');
const OUT = __dirname + '/shots/';
require('fs').mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function bot(page, seconds) {
  // walk to nearest item, grab, walk to stairs, repeat. Uses the debug hook only for reading state.
  const t0 = Date.now();
  while (Date.now() - t0 < seconds * 1000) {
    const st = await page.evaluate(() => { const g = window.__dd.G; const me = window.__dd.me; return { ph: g.ph, t: g.t, cd: g.cd, it: g.it, me: { x: me.x, y: me.y }, slot: (g.rs || []).findIndex((r) => r[0] === window.__dd.myPeer) }; });
    if (st.ph !== 'dash') return st.ph;
    if (st.cd > 0) { await sleep(200); continue; }
    const mine = st.it.filter((i) => i[5] === 1 && i[4] === st.slot);
    const used = mine.length;
    let target;
    if (used >= 2 || st.t < 9) target = st.me.y <= 380 ? [305, 420] : (Math.abs(st.me.x - 855) > 15 ? (st.me.y < 497 ? [Math.max(430, st.me.x), 505] : [855, 505]) : [855, 650]);
    else { const free = st.it.filter((i) => i[5] === 0 && i[3] > 400 && i[1] < 11); free.sort((a, b) => Math.hypot(a[2] - st.me.x, a[3] - st.me.y) - Math.hypot(b[2] - st.me.x, b[3] - st.me.y)); target = free[0] ? [free[0][2], free[0][3]] : [855, 650]; }
    const dx = target[0] - st.me.x, dy = target[1] - st.me.y; if (process.env.DBG) console.log(Math.round(st.t), Math.round(st.me.x), Math.round(st.me.y), used, target);
    const keys = [];
    if (dx > 6) keys.push('d'); if (dx < -6) keys.push('a'); if (dy > 6) keys.push('s'); if (dy < -6) keys.push('w');
    for (const k of keys) await page.keyboard.down(k);
    await sleep(120);
    for (const k of keys) await page.keyboard.up(k);
    if (Math.hypot(dx, dy) < 30 && used < 2 && st.t >= 9) await page.keyboard.press('e');
  }
}

(async () => {
  const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query: 'mock=noroom,nodb' });
  const p = pages[0];
  page_warn(p, errors);
  await sleep(1200);
  console.log('title:', await p.title(), '| menu:', (await p.textContent('.title')).trim());
  await p.screenshot({ path: OUT + 'solo-menu.png' });
  await p.click('#bSolo');
  await sleep(400);
  await p.screenshot({ path: OUT + 'solo-wait.png' });
  await p.click('#bStart');
  await sleep(1500);
  await p.screenshot({ path: OUT + 'solo-countdown.png' });
  await sleep(3000);
  // move out of the block: go down through main door
  await p.keyboard.down('s'); await sleep(700); await p.keyboard.up('s');
  await bot(p, 12);
  await p.screenshot({ path: OUT + 'solo-dash.png' });
  const ph = await bot(p, 40);
  await p.screenshot({ path: OUT + 'solo-after.png' });
  console.log('after dash phase', ph);
  await sleep(7000);
  await p.screenshot({ path: OUT + 'solo-shelter1.png' });
  let G = await p.evaluate(() => window.__dd.G);
  console.log('phase', G.ph, 'members', G.S && G.S.fm.map((m) => m.n + ':' + m.st).join(', '), 'su', JSON.stringify(G.S && G.S.su));
  // play days
  for (let d = 0; d < 14; d++) {
    G = await p.evaluate(() => window.__dd.G);
    if (G.ph !== 'shelter' || G.S.end) break;
    const r = await p.$$('#ropts .opt:not(.dis)'); if (r.length) await r[0].dispatchEvent('pointerdown');
    const e = await p.$$('#evbox .opt:not(.dis)'); if (e.length) await e[0].dispatchEvent('pointerdown');
    await sleep(60);
    if (d === 2) await p.screenshot({ path: OUT + 'solo-shelter3.png' });
    await p.click('#bEnd');
    await sleep(120);
  }
  G = await p.evaluate(() => window.__dd.G);
  console.log('end', G.S && G.S.end, 'day', G.S && G.S.d, 'fates', G.S && G.S.fm.map((m) => m.n + ':' + m.fa).join(', '));
  await p.screenshot({ path: OUT + 'solo-end.png' });
  for (let i = 0; i < 6 && !(await p.$('#eAgain')); i++) { await p.click('#eNext'); await sleep(200); }
  await p.screenshot({ path: OUT + 'solo-end-card.png' });
  console.log(G.S.end >= 1 && (G.S.end === 7 || G.S.d === 10) ? 'PASS solo run reached an ending' : 'FAIL no ending');
  console.log('ERRORS', JSON.stringify(errors, null, 1));
  await browser.close();
})();
function page_warn(p, errors) { p.on('console', (m) => { if (m.type() === 'warning' && m.text().startsWith('DD:')) errors.push('warn ' + m.text()); }); }
