// Reach every ending through the real day-10 vote (state forced via the debug hook), screenshot epilogue pages + closing card.
// Also checks the priority rules (trusting CIVIC overrides "stay"), on desktop, a 720px pane and a 390x844 phone.
const { openPlayers } = require('../test/harness.js');
const OUT = __dirname + '/shots/';
require('fs').mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const CASES = [
  { id: 'convoy', want: 1, way: /Union/, set: (S) => { Object.assign(S.f, { cv: 1, nc: 2, tq: 1, rp: 1, rh: 1 }); } },
  { id: 'raiders', want: 2, way: /Marrow/, set: (S) => { Object.assign(S.f, { ra: 1, rx: 1, mk: 1 }); } },
  { id: 'civic', want: 3, way: /Gardiner/, set: (S) => { Object.assign(S.f, { ct: 1, fn: 1 }); } },
  { id: 'sky', want: 4, way: /blind sky/, set: (S) => { Object.assign(S.f, { sb: 1, ra: 1 }); } },
  { id: 'home', want: 5, way: /Stay under/, set: (S) => { Object.assign(S.f, { gn: 1, dg: 1 }); S.su.f = 18; S.su.w = 18; } },
  { id: 'dark', want: 6, way: /Stay under/, set: (S) => { S.su.f = 0; S.su.w = 0; S.fm.forEach((m) => { m.mo = 20; }); } },
  { id: 'civicforced', want: 3, way: /Stay under/, set: (S) => { Object.assign(S.f, { ct: 1 }); } },
  { id: 'alone', want: 7, way: null, set: (S) => { S.d = 6; S.fm.forEach((m) => { if (m.st === 'in') { m.hp = 2; m.hu = 0; m.th = 0; } }); S.ev = { id: 'quiet' }; S.ro = [[4, [], []]]; } },
];
async function toShelter(p, np) {
  await p.evaluate(async (np) => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
    const until = async (fn) => { for (let i = 0; i < 600; i++) { if (fn()) return; await frame(); } };
    const D = window.__dd;
    if (D.mode === 'menu') document.getElementById('bSolo').click();
    await until(() => D.G.ph === 'wait'); document.getElementById('bStart').click(); await until(() => D.G.ph === 'dash');
    const g = D.G; g.rs = [g.rs[0], ['x2', 'Bartholomew', '#7f9bb0'], ['x3', 'Cy', '#9fae7a'], ['x4', 'Dee', '#b56a6a']].slice(0, np);
    g.in = g.rs.map(() => 0); g.ak = g.rs.map(() => 0); g.sp = g.rs.map(() => 0);
    g.it.forEach((it) => { it[5] = 2; }); D.me.k = g.k; D.me.x = 855; D.me.y = 650; g.cd = 0; g.t = 0.01;
    await until(() => D.G.ph === 'sum'); D.G.S.fm.forEach((m) => { if (m.k === 'p') m.st = 'in'; }); D.G.tm = 0;
    await until(() => D.G.ph === 'shelter');
  }, np);
}
async function play(p, c, tag, shots) {
  await toShelter(p, c.id === 'alone' ? 1 : 3);
  await p.evaluate((src) => {
    const S = window.__dd.G.S; const set = eval('(' + src + ')'); S.d = 10; S.ev = { id: 'last' }; S.ro = [[6, [], []]]; set(S);
    if (S.f.nc === 2) { const n = S.fm.find((m) => m.k === 'nan'); if (n) n.hp = 30; }
  }, c.set.toString());
  await sleep(250);
  if (c.way) {
    const opts = await p.$$eval('#evbox .opt', (els) => els.map((e) => e.textContent));
    const k = opts.findIndex((t) => c.way.test(t));
    ok(k >= 0, `${tag}: day-10 option offered ${JSON.stringify(opts.map((t) => t.slice(0, 40)))}`);
    if (shots) await p.screenshot({ path: OUT + `end-${tag}-day10.png` });
    await (await p.$$('#evbox .opt'))[k].dispatchEvent('pointerdown');
  }
  await p.click('#bEnd'); await sleep(500);
  const S = await p.evaluate(() => window.__dd.G.S);
  ok(S.end === c.want, `${tag}: ending ${S.end} (want ${c.want})`);
  ok(await p.isVisible('#ending'), `${tag}: ending overlay visible`);
  let n = 0; const texts = [];
  for (; n < 6; n++) {
    texts.push(await p.textContent('#etext'));
    if (shots) await p.screenshot({ path: OUT + `end-${tag}-p${n + 1}.png` });
    if (await p.$('#eAgain')) break;
    await p.click('#eNext'); await sleep(250);
  }
  ok(n >= 2 && n <= 5, `${tag}: ${n} epilogue pages then closing card`);
  ok(!texts.some((t) => /undefined|NaN|\[object/.test(t)), `${tag}: no broken text`);
  const fates = await p.$$eval('.fate', (els) => els.map((e) => e.textContent));
  ok(fates.length >= 3 && fates.every((f) => f.length > 10), `${tag}: fates ${JSON.stringify(fates)}`);
  if (process.env.SHOWTEXT) console.log(texts.join('\n---\n'));
  if (shots && tag.includes('phone')) { await p.evaluate(() => { const e = document.getElementById('ending'); e.scrollTo(0, e.scrollHeight); }); await sleep(150); await p.screenshot({ path: OUT + `end-${tag}-card-bottom.png` }); }
  await p.click('#eAgain'); await sleep(300);
  ok((await p.evaluate(() => window.__dd.G.ph)) === 'wait', `${tag}: replay returns to the crew screen`);
}
(async () => {
  for (const vp of [{ w: 1024, h: 768, q: '', all: true }, { w: 720, h: 800, q: '', all: false }, { w: 390, h: 844, q: '&touch=1', all: false }]) {
    const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { query: 'mock=noroom,nodb' + vp.q, viewport: { width: vp.w, height: vp.h } });
    const p = pages[0]; p.on('console', (m) => { if (m.type() === 'warning' && m.text().startsWith('DD:')) errors.push('warn ' + m.text().slice(0, 300)); });
    await sleep(700);
    const list = vp.all ? CASES : CASES.filter((c) => ['convoy', 'civic', 'alone'].includes(c.id));
    for (const c of list) await play(p, c, vp.w === 1024 ? c.id : `${c.id}-${vp.w === 390 ? 'phone' : '720'}`, true);
    ok(!errors.length, `${vp.w}px: no errors ${JSON.stringify(errors.slice(0, 4))}`);
    await browser.close();
  }
  console.log(fails ? `${fails} FAILURES` : 'ALL PASS');
})();
