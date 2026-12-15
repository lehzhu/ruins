// Two/three players: create crew, join via lobby list + code, dash with shared items, host handover, shelter votes.
const { openPlayers } = require('../test/harness.js');
const OUT = __dirname + '/shots/';
require('fs').mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const st = (p) => p.evaluate(() => { const d = window.__dd; return { mode: d.mode, host: d.amHost, peer: d.myPeer, G: JSON.parse(JSON.stringify(d.G)), me: { x: d.me.x, y: d.me.y } }; });
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

(async () => {
  const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 4, { topics: [] });
  pages.forEach((p, i) => p.on('console', (m) => { if (m.type() === 'warning' && m.text().startsWith('DD:')) errors.push(`[p${i}] ` + m.text()); }));
  const [a, b, c, d] = pages;
  ok((await a.title()) === '10 Days Under Dundas', 'title is 10 Days Under Dundas');
  await sleep(1500);
  await a.fill('#nick', 'Ana'); await b.fill('#nick', 'Bo'); await c.fill('#nick', 'Cy');
  await a.click('#bCreate');
  await sleep(1800);
  const code = (await a.textContent('#wCode')).trim().toLowerCase();
  console.log('crew code', code);
  // B: open crew list should show it -> quick join
  await b.waitForSelector('#crews .crewb', { timeout: 5000 }).catch(() => {});
  const listed = await b.$$eval('#crews .crewb', (els) => els.map((e) => e.textContent));
  ok(listed.some((t) => t.toLowerCase().includes(code)), 'open crew listed in lobby: ' + JSON.stringify(listed));
  await b.click('#bQuick');
  // C: join by code
  await c.fill('#codeIn', code.toUpperCase()); await c.click('#bJoin');
  await sleep(2000);
  await a.screenshot({ path: OUT + 'multi-wait-host.png' });
  let sa = await st(a), sb = await st(b), sc = await st(c);
  ok(sa.host && !sb.host && !sc.host, 'A is host only');
  const members = await b.$$eval('#wMembers .mem', (els) => els.map((e) => e.textContent));
  ok(members.length === 3, 'B sees 3 members ' + JSON.stringify(members));
  ok(await b.isDisabled('#bStart'), 'non-host start disabled');
  await a.click('#bStart');
  await sleep(600);
  sb = await st(b);
  ok(sb.G.ph === 'dash' && sb.G.rs.length === 3, 'B sees dash with 3 roster');
  await sleep(4200);
  // B walks down out of the main door
  await b.keyboard.down('s'); await sleep(900); await b.keyboard.up('s');
  await sleep(400);
  sa = await st(a); sb = await st(b);
  const bSlot = sa.G.rs.findIndex((r) => r[0] === sb.peer);
  ok(sb.me.y > 330, 'B moved locally y=' + Math.round(sb.me.y));
  // host renders B position via presence: check presence p in host view
  const bp = await a.evaluate((peer) => { return null; }, sb.peer);
  // B grabs nearest item: teleport-free approach: find an item and walk to it
  async function walkTo(p, tx, ty, ms = 6000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const s = await st(p); const dx = tx - s.me.x, dy = ty - s.me.y; if (Math.hypot(dx, dy) < 14) return true;
      const ks = []; if (dx > 5) ks.push('d'); if (dx < -5) ks.push('a'); if (dy > 5) ks.push('s'); if (dy < -5) ks.push('w');
      for (const k of ks) await p.keyboard.down(k); await sleep(90); for (const k of ks) await p.keyboard.up(k);
    }
    return false;
  }
  sb = await st(b);
  const target = sb.G.it.filter((i) => i[5] === 0 && i[1] <= 10 && i[3] > 395).sort((x, y) => Math.hypot(x[2] - sb.me.x, x[3] - sb.me.y) - Math.hypot(y[2] - sb.me.x, y[3] - sb.me.y))[0];
  console.log('B target item', target, 'B at', sb.me);
  await walkTo(b, target[2], target[3]);
  await b.keyboard.press('e');
  await sleep(700);
  sa = await st(a);
  const it = sa.G.it.find((i) => i[0] === target[0]);
  ok(it[5] === 1 && it[4] === bSlot, 'host registered B pickup ' + JSON.stringify(it));
  sc = await st(c);
  ok(sc.G.it.find((i) => i[0] === target[0])[5] === 1, 'C sees B carrying');
  await c.screenshot({ path: OUT + 'multi-dash-c.png' });
  // host leaves -> next host (B) takes over mid-dash
  const tBefore = sa.G.t;
  await a.close({ runBeforeUnload: true });
  await sleep(2500);
  sb = await st(b); sc = await st(c);
  ok(sb.host && !sc.host, 'B took over as host');
  ok(sb.G.ph === 'dash' && sb.G.t < tBefore, 'dash continues after handover t=' + sb.G.t);
  ok(sb.G.it.find((i) => i[0] === target[0])[5] === 1, 'B still carrying after handover');
  ok(sc.G.t !== undefined && Math.abs(sc.G.t - sb.G.t) < 1.5, 'C follows new host timer');
  await b.screenshot({ path: OUT + 'multi-dash-b.png' });
  // B and C run to the stairs
  await Promise.all([b, c].map(async (p) => { const s = await st(p); if (s.me.y < 390) await walkTo(p, 305, 420, 4000); await walkTo(p, (await st(p)).me.x, 500, 4000); await walkTo(p, 855, 500, 8000); await walkTo(p, 855, 650, 3000); }));
  // wait end of dash
  for (let i = 0; i < 40; i++) { sb = await st(b); if (sb.G.ph !== 'dash') break; await sleep(1000); }
  await c.screenshot({ path: OUT + 'multi-sum.png' });
  for (let i = 0; i < 12; i++) { sb = await st(b); if (sb.G.ph === 'shelter') break; await sleep(1000); }
  ok(sb.G.ph === 'shelter', 'shelter reached');
  console.log('members', sb.G.S.fm.map((m) => m.n + ':' + m.st).join(', '), JSON.stringify(sb.G.S.su));
  // votes: B picks ration 0, C picks last ration option; tie -> host (B) wins
  const nR = (await b.$$('#ropts .opt')).length;
  await (await b.$$('#ropts .opt'))[0].dispatchEvent('pointerdown');
  await (await c.$$('#ropts .opt'))[nR - 1].dispatchEvent('pointerdown');
  await sleep(500);
  const dotsB = await b.$$eval('#ropts .opt', (els) => els.map((e) => e.querySelectorAll('.vd .dot').length));
  ok(nR < 2 || (dotsB[0] === 1 && dotsB[nR - 1] === 1), 'votes visible to others ' + JSON.stringify(dotsB));
  await c.screenshot({ path: OUT + 'multi-shelter-c.png' });
  const day0 = sb.G.S.d; const f0 = sb.G.S.su.f, w0 = sb.G.S.su.w;
  await b.click('#bEnd'); await sleep(300);
  sb = await st(b); ok(sb.G.S.d === day0, 'does not advance until all ready');
  await c.click('#bEnd'); await sleep(800);
  sb = await st(b); sc = await st(c);
  ok(sb.G.S.d === day0 + 1 && sc.G.S.d === day0 + 1, 'day advanced for both');
  console.log('food', f0, '->', sb.G.S.su.f, 'water', w0, '->', sb.G.S.su.w, 'journal:', sb.G.S.jr);
  await b.screenshot({ path: OUT + 'multi-shelter-day2.png' });
  // late joiner D joins mid-shelter by code and gets a vote
  await d.fill('#nick', 'Dee'); await d.fill('#codeIn', code.toUpperCase()); await d.click('#bJoin');
  await sleep(2000);
  let sd = await st(d);
  ok(sd.G.ph === 'shelter' && !sd.host, 'late joiner D sees the shelter');
  sb = await st(b);
  const dA = sb.G.S.d;
  await b.click('#bEnd'); await c.click('#bEnd'); await sleep(900);
  sb = await st(b);
  ok(sb.G.S.d === dA, 'day waits for the late joiner D to be ready');
  const wn = await b.textContent('#waitnote'); ok(/2 of 3 ready/.test(wn), 'ready count includes D: ' + wn);
  const dro = await d.$$('#ropts .opt'); if (dro.length) await dro[dro.length - 1].dispatchEvent('pointerdown');
  await d.click('#bEnd'); await sleep(900);
  sb = await st(b);
  ok(sb.G.S.d === dA + 1, 'D voting + ready lets the day advance');
  // put some storyline state on the host, then the host leaves mid-shelter
  await b.evaluate(() => { const S = window.__dd.G.S; S.f.sf = 2; S.f.rr = 1; S.f.cb = 1; S.a.st = [2, S.d + 1]; S.a.rd = [2, S.d + 1]; S.cd.leak = 1; S.su.f = 20; S.su.w = 20; S.su.rad = 1; S.pw = 2; });
  await sleep(600);
  sb = await st(b); sc = await st(c);
  const arcB = JSON.stringify([sb.G.S.d, sb.G.S.a, sb.G.S.f, sb.G.S.cd, sb.G.S.su, sb.G.S.ev]);
  ok(JSON.stringify([sc.G.S.d, sc.G.S.a, sc.G.S.f, sc.G.S.cd, sc.G.S.su, sc.G.S.ev]) === arcB, 'C mirrors the host arc state');
  await b.close({ runBeforeUnload: true });
  await sleep(2200);
  sc = await st(c); sd = await st(d);
  ok(sc.host && !sd.host && sc.G.ph === 'shelter', 'C hosts the shelter after B left');
  ok(JSON.stringify([sc.G.S.d, sc.G.S.a, sc.G.S.f, sc.G.S.cd, sc.G.S.su, sc.G.S.ev]) === arcB, 'arc/flag/cooldown state intact after handover');
  await c.screenshot({ path: OUT + 'multi-shelter-c2.png' });
  // C and D play on to day 10 and the ending
  let maxSnap = 0;
  for (let i = 0; i < 14; i++) {
    sc = await st(c); if (sc.G.S.end) break;
    maxSnap = Math.max(maxSnap, JSON.stringify(sc.G).length);
    const day = sc.G.S.d;
    for (const p of [c, d]) { const e = await p.$$('#evbox .opt:not(.dis)'); if (e.length) await e[0].dispatchEvent('pointerdown'); const r = await p.$$('#ropts .opt'); if (r.length) await r[0].dispatchEvent('pointerdown'); }
    await sleep(150);
    for (const p of [c, d]) { const on = await p.$eval('#bEnd', (b) => b.classList.contains('on')); if (!on) await p.click('#bEnd'); }
    for (let k = 0; k < 20; k++) { await sleep(150); sc = await st(c); if (sc.G.S.d !== day || sc.G.S.end) break; }
    if (day === 9) await d.screenshot({ path: OUT + 'multi-day10-d.png' });
  }
  for (let i = 0; i < 30; i++) { sc = await st(c); sd = await st(d); if (sc.G.S.end && sd.G.S.end && await d.isVisible('#ending')) break; await sleep(200); }
  ok(sc.G.S.end > 0 && sd.G.S.end === sc.G.S.end, 'both reach the same ending: ' + sc.G.S.end);
  console.log('D dbg', await d.evaluate(() => [window.__dd.G.ph, !!(window.__dd.G.S && window.__dd.G.S.end), document.getElementById('ending').className, document.hidden]));
  ok(await d.isVisible('#ending'), 'D sees the ending journal');
  for (let i = 0; i < 6 && !(await d.$('#eAgain')); i++) { await d.click('#eNext'); await sleep(200); }
  await d.screenshot({ path: OUT + 'multi-ending-d.png' });
  ok(await d.isDisabled('#eAgain'), 'non-host cannot restart');
  console.log('max host snapshot bytes during shelter', maxSnap);
  ok(maxSnap < 3000, 'snapshot well under 4 KiB');
  console.log('presence size of host g:', JSON.stringify(sb.G).length);
  console.log('ERRORS', JSON.stringify(errors, null, 1));
  console.log(fails ? `${fails} FAILURES` : 'ALL PASS');
  await browser.close();
})();
