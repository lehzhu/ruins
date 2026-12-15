// Event-card fit: forces every event (and every variant an event's text depends on) into the journal and checks the
// LAST choice is fully visible and clickable without scrolling, at 1280x800 and 720x560 (and reports the 390x844 phone,
// where the whole shelter page scrolls). Also checks the day's narrative keeps a readable area above the card.
const { openPlayers } = require('../test/harness.js');
const OUT = __dirname + '/shots/eventfit/';
require('fs').mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const VPS = [{ w: 1280, h: 800, tag: '1280' }, { w: 720, h: 560, tag: '720' }, { w: 390, h: 844, tag: 'phone', q: '&touch=1', soft: 1 }];
(async () => {
  for (const vp of VPS) {
    const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { query: 'mock=noroom,nodb&q=high' + (vp.q || ''), viewport: { width: vp.w, height: vp.h } });
    const p = pages[0]; p.on('console', (m) => { if (m.type() === 'warning') errors.push('warn ' + m.text().slice(0, 300)); });
    await sleep(1200);
    const res = await p.evaluate(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
      const until = async (fn) => { for (let i = 0; i < 900; i++) { if (fn()) return; await frame(); } };
      const D = window.__dd;
      document.getElementById('bSolo').click();
      await until(() => D.G.ph === 'wait'); document.getElementById('bStart').click(); await until(() => D.G.ph === 'dash');
      const g = D.G; g.rs = [g.rs[0], ['x2', 'Bartholomew', '#7f9bb0'], ['x3', 'Cy', '#9fae7a'], ['x4', 'Dee', '#b56a6a']];
      g.in = g.rs.map(() => 0); g.ak = g.rs.map(() => 0); g.sp = g.rs.map(() => 0);
      g.it.forEach((it) => { it[5] = 2; }); D.me.k = g.k; D.me.x = 855; D.me.y = 650; g.cd = 0; g.t = 0.01;
      await until(() => D.G.ph === 'sum'); D.G.S.fm.forEach((m) => { if (m.k === 'p') m.st = 'in'; }); D.G.tm = 0;
      await until(() => D.G.ph === 'shelter');
      const ids = Object.keys(D.evMeta);
      const out = [];
      const loose = document.getElementById('shelter').classList.contains('loose');
      for (const id of ids) {
        const seen = new Set();
        for (const m of [0, 1, 2, 3, 4]) {
          const S = D.G.S; S.d = id === 'last' ? 10 : 6;
          Object.assign(S.su, { f: 9, w: 6, rad: 1, fla: 1, axe: 1, bat: 1, map: 1, msk: 1, med: 1 }); S.pw = 2;
          Object.assign(S.f, { cv: 1, sb: 1, ra: 1, ct: 1 });
          S.jr = [['g.eat', [0, 1], [0, 1], 1], ['g.stp'], ['g.v3'], ['g.mark']];
          // worst case for text length: Mercer is here as CIVIC's informant (extra line in cv2), someone is away (extra line on day 10)
          if (!S.fm.some((x) => x.k === 'mer')) S.fm.push({ n: 'Mercer', k: 'mer', s: -1, hp: 75, hu: 40, th: 40, mo: 50, st: 'in', aw: 0, sk: 0 });
          S.f.sx = 2; const aw = S.fm.find((x) => x.n === 'Dee'); if (aw) aw.st = 'away';
          S.ev = { id, m, tg: 1, a: 0, b: 1, op: [0, 1, 2, 3, 4] };
          await frame(); await frame(); D.finishJournal(); await frame();
          const box = document.getElementById('evbox'); const opts = [...box.querySelectorAll('.opt')];
          const sig = box.textContent; if (seen.has(sig)) continue; seen.add(sig);
          if (!opts.length) { out.push({ id, m, n: 0, okv: false, why: 'no options' }); continue; }
          const last = opts[opts.length - 1], r = last.getBoundingClientRect(), br = box.getBoundingClientRect();
          const jt = document.getElementById('jtext'), jr = jt.getBoundingClientRect();
          const scrollNeeded = box.scrollHeight - box.clientHeight;
          let hit = true, hitEl = '';
          if (!loose) for (const [fx, fy] of [[0.5, 0.5], [0.15, 0.8], [0.85, 0.8]]) { const e = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy); if (!e || !last.contains(e)) { hit = false; hitEl = e ? (e.id || e.className || e.tagName) : 'none'; } }
          const inView = r.bottom <= innerHeight + 0.5 && r.top >= 0;
          out.push({ id, m, n: opts.length, scroll: scrollNeeded, over: Math.round(r.bottom - br.bottom), hit, hitEl, inView, jtH: Math.round(jr.height), sig: sig.slice(0, 40) });
        }
      }
      return { out, loose };
    });
    for (const id of ['cv2', 'last', 'exped', 'trader']) {
      await p.evaluate(async (id) => { const S = window.__dd.G.S; S.d = id === 'last' ? 10 : 6; S.ev = { id, m: 0, tg: 1, a: 0, b: 1, op: [0, 1, 2, 3, 4] }; await new Promise((r) => setTimeout(r, 120)); window.__dd.finishJournal(); }, id);
      await sleep(250); await p.screenshot({ path: OUT + `${vp.tag}-${id}.png` });
    }
    let worst = 0;
    for (const r of res.out) {
      if (vp.soft) continue;
      const good = r.n > 0 && r.scroll <= 1 && r.over <= 1 && r.hit && r.inView;
      worst = Math.max(worst, r.scroll || 0);
      if (!good) ok(false, `${vp.tag} ${r.id}${r.m ? '/m' + r.m : ''}: last of ${r.n} choices visible (scroll ${r.scroll}, over ${r.over}, hit ${r.hit}${r.hitEl ? ' ' + r.hitEl : ''}, inView ${r.inView})`);
    }
    const ids = new Set(res.out.map((r) => r.id));
    const minJt = Math.min(...res.out.map((r) => r.jtH));
    if (!vp.soft) {
      ok(res.out.every((r) => r.n > 0 && r.scroll <= 1 && r.over <= 1 && r.hit && r.inView), `${vp.tag}: last choice fully visible without scrolling for all ${ids.size} events (${res.out.length} variants)`);
      ok(minJt >= 60, `${vp.tag}: narrative keeps a readable area above the card (min ${minJt}px)`);
    } else console.log(`${vp.tag}: page scrolls (loose=${res.loose}); ${ids.size} events, ${res.out.length} variants rendered`);
    console.log(`${vp.tag}: choices per event max ${Math.max(...res.out.map((r) => r.n))}; min narrative height ${minJt}px`);
    ok(!errors.length, `${vp.tag}: no errors ${JSON.stringify(errors.slice(0, 4))}`);
    await browser.close();
  }
  console.log(fails ? `${fails} FAILURES` : 'ALL PASS');
})();
