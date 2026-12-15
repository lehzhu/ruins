// Visual tour: screenshots of every major screen at 1280x800, 720x560 and a 390x844 phone (touch).
// title, lobby, dash start, mid-dash carrying, last 10 s with drones, gate slam, summary, three shelter days,
// event vignettes, and every ending's title card and closing card. Forces ?q=high. Fails on any page/console error.
// VPS=1280 (comma list) to limit viewports; ONLY=dash|shelter|end to limit sections.
const { openPlayers } = require('../test/harness.js');
const OUT = __dirname + '/shots/tour/';
require('fs').mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VPS = [{ w: 1280, h: 800, tag: '1280' }, { w: 720, h: 560, tag: '720' }, { w: 390, h: 844, tag: 'phone', q: '&touch=1' }].filter((v) => !process.env.VPS || process.env.VPS.split(',').includes(v.tag));
const ONLY = process.env.ONLY || '';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const ENDS = [
  ['convoy', (S) => { Object.assign(S.f, { cv: 1, tq: 1, rp: 1 }); }, /Union/],
  ['raiders', (S) => { Object.assign(S.f, { ra: 1, rx: 1 }); }, /Marrow/],
  ['civic', (S) => { Object.assign(S.f, { ct: 1, fn: 1 }); }, /Gardiner/],
  ['sky', (S) => { Object.assign(S.f, { sb: 1 }); }, /blind sky/],
  ['home', (S) => { Object.assign(S.f, { gn: 1, dg: 1 }); S.su.f = 18; S.su.w = 18; }, /Stay under/],
  ['dark', (S) => { S.su.f = 0; S.su.w = 0; S.fm.forEach((m) => { m.mo = 20; }); }, /Stay under/],
  ['alone', null, null],
];
async function toShelter(p, np) {
  await p.evaluate(async (np) => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
    const until = async (fn) => { for (let i = 0; i < 900; i++) { if (fn()) return; await frame(); } };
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
(async () => {
  for (const vp of VPS) {
    const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { query: 'mock=noroom,nodb&q=high' + (vp.q || ''), viewport: { width: vp.w, height: vp.h } });
    const p = pages[0]; p.on('console', (m) => { if (m.type() === 'warning') errors.push('warn ' + m.text().slice(0, 300)); });
    const shot = async (n) => { await p.screenshot({ path: OUT + `${vp.tag}-${n}.png` }); };
    await sleep(1400);
    if (!ONLY || ONLY === 'dash') {
      await shot('01-title');
      await p.click('#bSolo'); await sleep(700); await shot('02-lobby');
      await p.click('#bStart'); await sleep(1600); await shot('03-dash-start');
      await sleep(2800);
      // carry Theo out of the block, then a water jug
      await p.evaluate(() => { const g = window.__dd.G, th = g.it.find((i) => i[1] === 11); const m = window.__dd.me; m.x = th[2]; m.y = th[3] + 4; });
      await p.keyboard.press('e'); await sleep(350);
      await p.evaluate(() => { const m = window.__dd.me; m.x = 300; m.y = 430; });
      await p.keyboard.down('d'); await sleep(700); await p.keyboard.up('d');
      await p.keyboard.down('s'); await sleep(300); await p.keyboard.up('s');
      await shot('04-dash-carry');
      await p.evaluate(() => { window.__dd.G.t = 8.6; const m = window.__dd.me; m.x = 640; m.y = 560; });
      await sleep(1900); await shot('05-dash-drones');
      await p.evaluate(() => { const m = window.__dd.me; m.x = 855; m.y = 650; window.__dd.G.t = 0.05; });
      await sleep(330); await shot('06-gate-slam');
      await sleep(2600); await shot('07-summary');
    }
    if (!ONLY || ONLY === 'shelter') {
      if (ONLY) await toShelter(p, 3); else { await p.evaluate(() => { window.__dd.G.tm = 0; }); await sleep(600); }
      const days = [[2, 'st1', { }], [5, 'rd1', {}], [8, 'drone', {}]];
      for (const [d, id, extra] of days) {
        await p.evaluate(([d, id, extra]) => {
          const S = window.__dd.G.S; S.d = d; S.ev = { id, ...extra }; S.su.f = 9; S.su.w = 6; S.su.rad = 1; S.su.fla = 1; S.su.axe = 1; S.pw = 2;
          if (d === 5) { S.fm[1] && (S.fm[1].hu = 18); const n = S.fm.find((m) => m.k === 'nan'); if (n) { n.sk = 1; n.hp = 40; } }
          if (d === 8) { const t = S.fm.find((m) => m.k === 'theo'); if (t) { t.st = 'dead'; t.hp = 0; t.dd = 6; } const n = S.fm.find((m) => m.k === 'nan'); if (n) n.mo = 20; }
          S.jr = d === 2 ? [['g.eat', [0, 1], [0, 1], 1], ['g.stp'], ['g.v3']] : d === 5 ? [['rd1.d'], ['g.eat', [0], [0, 1], 0], ['g.nc1'], ['g.mark']] : [['drone.f'], ['g.died', [S.fm.findIndex((m) => m.k === 'theo')]], ['g.bcn'], ['g.v6']];
        }, [d, id, extra]);
        await sleep(500); await shot(`08-shelter-day${d}-writing`);
        await p.evaluate(() => window.__dd.finishJournal()); await sleep(300); await shot(`09-shelter-day${d}`);
        if (vp.tag === 'phone') { await p.evaluate(() => document.getElementById('shelter').scrollTo(0, 640)); await sleep(200); await shot(`09-shelter-day${d}-b`); await p.evaluate(() => document.getElementById('shelter').scrollTo(0, 0)); }
      }
      for (const id of ['sg1', 'cv2', 'nc2', 'dg1', 'storm', 'child', 'trader', 'last']) {
        await p.evaluate((id) => { const S = window.__dd.G.S; S.d = id === 'last' ? 10 : 6; S.ev = { id }; if (id === 'last') S.ro = [[6, [], []]]; }, id);
        await sleep(400); await p.evaluate(() => window.__dd.finishJournal()); await sleep(200);
        if (vp.tag !== 'phone') { const b = await p.$('.vig'); if (b) await b.screenshot({ path: OUT + `${vp.tag}-10-vig-${id}.png` }); }
        if (id === 'cv2' || id === 'last') await shot(`10-event-${id}`);
      }
      await p.evaluate(() => { const S = window.__dd.G.S; S.d = 6; S.ev = { id: 'quiet' }; });
    }
    if (!ONLY || ONLY === 'end') {
      for (const [id, set, way] of ENDS) {
        const ph = await p.evaluate(() => window.__dd.G.ph);
        if (ph !== 'shelter' || id === 'alone') await toShelter(p, id === 'alone' ? 1 : 3);
        if (id === 'alone') {
          await p.evaluate(() => { const S = window.__dd.G.S; S.d = 6; S.fm.forEach((m) => { if (m.st === 'in') { m.hp = 2; m.hu = 0; m.th = 0; } }); S.ev = { id: 'quiet' }; S.ro = [[4, [], []]]; });
        } else {
          await p.evaluate((src) => { const S = window.__dd.G.S; const set = eval('(' + src + ')'); S.d = 10; S.ev = { id: 'last' }; S.ro = [[6, [], []]]; set(S); }, set.toString());
          await sleep(300);
          const opts = await p.$$eval('#evbox .opt', (els) => els.map((e) => e.textContent));
          const k = opts.findIndex((t) => way.test(t)); ok(k >= 0, `${vp.tag} ${id}: option offered`);
          await (await p.$$('#evbox .opt'))[Math.max(0, k)].dispatchEvent('pointerdown');
        }
        await p.click('#bEnd'); await sleep(4600);
        await shot(`11-end-${id}-title`);
        ok(await p.isVisible('#eNext'), `${vp.tag} ${id}: title card has a way on`);
        for (let i = 0; i < 7 && !(await p.$('#eAgain')); i++) { await p.click('#eNext'); await sleep(i === 0 ? 1500 : 300); if (i === 0) await shot(`12-end-${id}-page1`); }
        await sleep(1800); await shot(`13-end-${id}-closing`);
        if (vp.tag === 'phone') { await p.evaluate(() => { const e = document.getElementById('ending'); e.scrollTo(0, e.scrollHeight); }); await sleep(200); await shot(`13-end-${id}-closing-b`); }
        await p.click('#eAgain'); await sleep(300);
      }
    }
    ok(!errors.length, `${vp.tag}: no errors ${JSON.stringify(errors.slice(0, 4))}`);
    await browser.close();
  }
  console.log(fails ? `${fails} FAILURES` : 'ALL PASS');
})();
