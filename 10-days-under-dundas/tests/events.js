// Many seeded shelter runs in one solo page: random/careful voting through the real UI, via the real host loop.
// Reports how often each arc beat / event / ending appears, checks cooldowns, snapshot size and errors.
const { openPlayers } = require('../test/harness.js');
const RUNS = +(process.env.RUNS || 160);
(async () => {
  const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { query: 'mock=noroom,nodb' });
  const p = pages[0]; p.on('console', (m) => { if (m.type() === 'warning' && m.text().startsWith('DD:')) errors.push('warn ' + m.text().slice(0, 300)); });
  await new Promise((r) => setTimeout(r, 800));
  const res = await p.evaluate(async (RUNS) => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
    const until = async (fn, n = 600) => { for (let i = 0; i < n; i++) { if (fn()) return true; await frame(); } return false; };
    const D = window.__dd; const meta = D.evMeta;
    function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    const out = { runs: [], cdViol: [], maxSnap: 0, stuck: 0 };
    for (let run = 0; run < RUNS; run++) {
      const R = mulberry(1000 + run); Math.random = R;
      const policy = run % 2 ? 'careful' : 'random';
      if (D.G.ph === 'menu' || D.mode === 'menu') document.getElementById('bSolo').click();
      await until(() => D.G.ph === 'wait');
      document.getElementById('bStart').click();
      await until(() => D.G.ph === 'dash');
      const g = D.G; const np = 1 + Math.floor(R() * 4);
      g.rs = [g.rs[0], ['x2', 'Bo', '#7f9bb0'], ['x3', 'Cy', '#9fae7a'], ['x4', 'Dee', '#b56a6a']].slice(0, np);
      g.in = g.rs.map(() => 0); g.ak = g.rs.map(() => 0); g.sp = g.rs.map(() => 0);
      for (const it of g.it) { const fam = it[1] >= 11; it[5] = R() < (fam ? 0.85 : (policy === 'careful' ? 0.7 : 0.5)) ? 2 : it[5]; }
      D.me.k = g.k; D.me.x = 855; D.me.y = 650; g.cd = 0; g.t = 0.01;
      await until(() => D.G.ph === 'sum');
      const S0 = D.G.S; if (S0) S0.fm.forEach((m, i) => { if (m.k === 'p' && i > 0 && R() < 0.8) m.st = 'in'; });
      D.G.tm = 0;
      await until(() => D.G.ph === 'shelter');
      const seen = [], lastSeen = {};
      let S = D.G.S, guard = 0;
      while (S && !S.end && guard++ < 14) {
        const d0 = S.d, id = S.ev ? S.ev.id : '-';
        seen.push([d0, id]);
        const m = meta[id];
        if (m && !m.arc && id !== 'last') { if (lastSeen[id] !== undefined && d0 - lastSeen[id] <= m.cd) out.cdViol.push(`${run}:${id}@${lastSeen[id]}->${d0}`); lastSeen[id] = d0; }
        out.maxSnap = Math.max(out.maxSnap, JSON.stringify(D.G).length);
        await frame();
        const eo = [...document.querySelectorAll('#evbox .opt:not(.dis)')];
        if (eo.length) { const k = policy === 'careful' ? 0 : Math.floor(R() * eo.length); eo[k].dispatchEvent(new Event('pointerdown')); }
        const ro = [...document.querySelectorAll('#ropts .opt')];
        if (ro.length) { let k = 0; if (policy === 'careful') { const j = ro.findIndex((b) => /Water for all/.test(b.textContent)); k = (d0 % 2 === 0 && j >= 0) ? j : 0; } else k = Math.floor(R() * ro.length); ro[k].dispatchEvent(new Event('pointerdown')); }
        document.getElementById('bEnd').click();
        const ok = await until(() => { const s = D.G.S; return !s || s.end || s.d !== d0; }, 300);
        if (!ok) { out.stuck++; break; }
        S = D.G.S;
      }
      out.maxSnap = Math.max(out.maxSnap, JSON.stringify(D.G).length);
      const E = D.G.S;
      const alive = E.fm.filter((m) => [1, 7].includes(m.fa)).length;
      out.runs.push({ policy, np, end: E.end, day: E.d, seen, alive, fa: E.fm.map((m) => m.k + ':' + m.fa), arcs: Object.keys(E.a), wy: E.f.wy || 0, fl: { ...E.f }, civ: E.civ });
      // walk the ending pages and press Begin again (real UI)
      await frame(); await frame();
      for (let i = 0; i < 8 && !document.getElementById('eAgain'); i++) { document.getElementById('eNext').click(); await frame(); await frame(); }
      const again = document.getElementById('eAgain'); if (!again) { out.stuck++; break; }
      again.click();
      await until(() => D.G.ph === 'wait');
    }
    return out;
  }, RUNS);
  const cnt = {}, endC = {}, endP = { random: {}, careful: {} }, arcC = {};
  const names = ['', 'Convoy', "Raiders' Deal", 'CIVIC Evacuation', 'Blind Sky', 'Staying Under', 'Long Dark', 'Alone'];
  for (const r of res.runs) {
    for (const [, id] of r.seen) cnt[id] = (cnt[id] || 0) + 1;
    endC[r.end] = (endC[r.end] || 0) + 1; endP[r.policy][r.end] = (endP[r.policy][r.end] || 0) + 1;
    for (const a of r.arcs) arcC[a] = (arcC[a] || 0) + 1;
  }
  const meta = await p.evaluate(() => window.__dd.evMeta);
  const random = Object.keys(meta).filter((k) => !meta[k].arc && k !== 'last');
  const arcBeats = Object.keys(meta).filter((k) => meta[k].arc);
  console.log('runs', res.runs.length, 'stuck', res.stuck, 'max snapshot bytes', res.maxSnap);
  console.log('random events seen:', random.filter((k) => cnt[k]).length, '/', random.length, 'defined');
  console.log('  ' + random.map((k) => `${k}:${cnt[k] || 0}`).join('  '));
  console.log('arc beats:', arcBeats.map((k) => `${k}:${cnt[k] || 0}`).join('  '));
  const dsum = {}; for (const r of res.runs) for (const [d, id] of r.seen) { (dsum[id] = dsum[id] || []).push(d); }
  console.log('arc beat avg day:', arcBeats.filter((k) => dsum[k]).map((k) => `${k}:${(dsum[k].reduce((a, b) => a + b, 0) / dsum[k].length).toFixed(1)}`).join('  '));
  console.log('arcs activated per run:', Object.entries(arcC).map(([k, v]) => `${k}:${v}`).join('  '));
  const perRun = res.runs.map((r) => r.seen.filter(([, id]) => random.includes(id)).length);
  console.log('random events per run avg', (perRun.reduce((a, b) => a + b, 0) / perRun.length).toFixed(2), ' arc beats per run avg', (res.runs.map((r) => r.seen.filter(([, id]) => arcBeats.includes(id)).length).reduce((a, b) => a + b, 0) / res.runs.length).toFixed(2));
  const fc = {}; for (const r of res.runs) for (const k of ['cv', 'rt', 'ra', 'rh', 'ct', 'ci', 'sb', 'cb', 'gn', 'sg', 'nc', 'tx', 'dg', 'tq', 'fn', 'mc']) if (r.fl[k]) { const key = k + '=' + r.fl[k]; fc[key] = (fc[key] || 0) + 1; }
  console.log('flags at the end:', Object.keys(fc).sort().map((k) => k + ':' + fc[k]).join('  '));
  console.log('avg CIVIC attention', (res.runs.reduce((a, r) => a + r.civ, 0) / res.runs.length).toFixed(1), ' avg survivors at end', (res.runs.reduce((a, r) => a + r.alive, 0) / res.runs.length).toFixed(2), 'of avg', (res.runs.reduce((a, r) => a + r.fa.length, 0) / res.runs.length).toFixed(2));
  for (const pol of ['random', 'careful']) { const rr = res.runs.filter((r) => r.policy === pol); console.log(`  ${pol}: avg deaths in the shelter`, (rr.reduce((a, r) => a + r.fa.filter((x) => /:2$/.test(x)).length, 0) / rr.length).toFixed(2), ' runs with no deaths', rr.filter((r) => !r.fa.some((x) => /:2$/.test(x))).length, '/', rr.length); }
  console.log('endings:', Object.entries(endC).map(([k, v]) => `${names[k]}:${v}`).join('  '));
  for (const pol of ['random', 'careful']) console.log(`  ${pol}:`, Object.entries(endP[pol]).map(([k, v]) => `${names[k]}:${v}`).join('  '));
  const reached10 = res.runs.filter((r) => r.end !== 7).length;
  console.log('reached day 10:', reached10, '/', res.runs.length, ' careful:', res.runs.filter((r) => r.policy === 'careful' && r.end !== 7).length, '/', res.runs.filter((r) => r.policy === 'careful').length);
  console.log('cooldown violations:', res.cdViol.length ? res.cdViol.join(', ') : 'none');
  let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
  ok(random.length >= 25 && random.filter((k) => cnt[k]).length >= 25, '25+ distinct random events occurred');
  ok(!res.cdViol.length, 'no event repeated within its cooldown');
  ok(res.maxSnap < 3000, 'snapshot well under 4 KiB (' + res.maxSnap + ')');
  ok(!res.stuck, 'no stuck runs');
  ok(!errors.length, 'no errors ' + JSON.stringify(errors.slice(0, 5)));
  console.log(fails ? `${fails} FAILURES` : 'ALL PASS');
  await browser.close();
})();
