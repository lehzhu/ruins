// Audio levels: taps the game's final output (everything the game connects to the AudioDestinationNode, i.e. after its
// master bus and compressor/limiter) with a ScriptProcessor meter injected by an init script -- no change to the game.
// Plays title, lobby, the dash (with grabs, drops and deposits), the last 10 seconds, the gate slam, the summary, a shelter
// day (votes, page turn) and an ending (title card and pages), and logs per-section sample peak, RMS, and the loudest and
// median 100 ms short-term RMS. Runs three passes: full mix, music only (sfx 0), effects only (music 0).
// Fails on clipping (sample peak >= -0.2 dBFS), music silence (> 2 s of < -60 dBFS 100 ms windows in music sections),
// one-shots more than 18 dB above the bed (short-term max vs median), and section medians jumping by more than 14 dB.
const { openPlayers } = require('../test/harness.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const METER = `(() => {
  const AN = window.AudioNode; if (!AN) return;
  const orig = AN.prototype.connect;
  window.__meter = { sec: 'boot', data: {}, sr: 48000 };
  function mk(ac) {
    window.__meter.sr = ac.sampleRate;
    const tap = ac.createGain(); orig.call(tap, ac.destination);
    const sp = ac.createScriptProcessor(1024, 2, 2); orig.call(tap, sp); orig.call(sp, ac.destination);
    let wss = 0, wn = 0; const W = Math.round(ac.sampleRate * 0.1);
    sp.onaudioprocess = (e) => {
      const M = window.__meter, d = M.data[M.sec] || (M.data[M.sec] = { peak: 0, ss: 0, n: 0, wins: [] });
      const b = e.inputBuffer; const L = b.getChannelData(0), R = b.numberOfChannels > 1 ? b.getChannelData(1) : L;
      for (let i = 0; i < L.length; i++) { const a = Math.abs(L[i]), c = Math.abs(R[i]); const pk = a > c ? a : c; if (pk > d.peak) d.peak = pk; const s = (L[i] * L[i] + R[i] * R[i]) / 2; d.ss += s; d.n++; wss += s; if (++wn >= W) { d.wins.push(Math.sqrt(wss / wn)); wss = 0; wn = 0; } }
    };
    return tap;
  }
  AN.prototype.connect = function (dest, ...r) {
    if (window.AudioDestinationNode && dest instanceof AudioDestinationNode) { const ac = this.context; if (!ac.__tap) ac.__tap = mk(ac); return orig.call(this, ac.__tap, ...r); }
    return orig.call(this, dest, ...r);
  };
})();`;
const db = (x) => x > 0 ? 20 * Math.log10(x) : -Infinity;
const f1 = (x) => isFinite(x) ? x.toFixed(1) : '-inf';
const until = (p, src) => p.evaluate((src) => new Promise((r) => { const fn = eval(src); let n = 0; const f = () => (fn() || ++n > 3000) ? r() : requestAnimationFrame(f); f(); }), src);
async function pass(label, set) {
  const { browser, context, pages, errors } = await openPlayers((__dirname + '/..'), 1, { query: 'mock=noroom,nodb', viewport: { width: 1280, height: 800 } });
  const prep = `try { localStorage.setItem('dd_set', ${JSON.stringify(JSON.stringify(set))}); localStorage.setItem('dd_tut', 'done'); localStorage.setItem('dd_snd', '1'); } catch (e) {}`;
  await context.addInitScript({ content: METER + '\n' + prep });
  const p = pages[0]; p.on('console', (m) => { if (m.type() === 'warning' && !/ScriptProcessorNode/.test(m.text())) errors.push('warn ' + m.text().slice(0, 300)); });
  await p.reload(); await sleep(800);
  const sec = (s) => p.evaluate((s) => { window.__meter.sec = s; }, s);
  const D = (f, a) => p.evaluate(f, a);
  await p.click('#nick'); await sleep(300);
  await sec('title'); await sleep(9000);
  await p.click('#bSolo'); await sec('lobby'); await sleep(5000);
  await p.click('#bStart'); await sec('dash countdown+gate');
  await until(p, '() => window.__dd.G.ph === "dash" && !(window.__dd.G.cd > 0)');
  await sec('dash');
  for (let k = 0; k < 5; k++) {
    await D((k) => { const g = window.__dd.G, its = g.it.filter((i) => i[5] === 0); const it = its[k % its.length]; if (it) { const m = window.__dd.me; m.x = it[2]; m.y = it[3] + 4; } }, k);
    await sleep(250); await p.keyboard.press('e'); await sleep(500);
    await p.keyboard.down('d'); await sleep(600); await p.keyboard.up('d');
    if (k % 2) { await D(() => { const m = window.__dd.me; m.x = 855; m.y = 650; }); await sleep(1300); }
  }
  await p.keyboard.press('e'); await sleep(400);
  await D(() => { window.__dd.G.t = Math.max(10.6, Math.min(window.__dd.G.t, 11)); });
  await sleep(700); await sec('dash final 10 s');
  await D(() => { const m = window.__dd.me; m.x = 640; m.y = 560; });
  await p.keyboard.down('a'); await sleep(1500); await p.keyboard.up('a');
  await D(() => { const m = window.__dd.me; m.x = 855; m.y = 650; });
  await until(p, '() => window.__dd.G.ph !== "dash"');
  await sec('gate slam'); await sleep(2500);
  await sec('summary'); await sleep(3500);
  await D(() => { window.__dd.G.tm = 0; }); await until(p, '() => window.__dd.G.ph === "shelter"');
  await sec('shelter'); await sleep(3000);
  for (let k = 0; k < 3; k++) { const o = await p.$$('#evbox .opt:not(.dis)'); if (o.length) await o[k % o.length].dispatchEvent('pointerdown'); await sleep(900); }
  await p.click('#bEnd'); await sleep(5000);
  await sec('shelter->ending');
  await D(() => { const S = window.__dd.G.S; S.d = 10; S.ev = { id: 'last' }; S.ro = [[6, [], []]]; Object.assign(S.f, { cv: 1, tq: 1, rp: 1 }); });
  await sleep(500);
  { const o = await p.$$('#evbox .opt'); if (o[0]) await o[0].dispatchEvent('pointerdown'); }
  await p.click('#bEnd');
  await until(p, '() => window.__dd.G.S && window.__dd.G.S.end');
  await sec('ending title card'); await sleep(8000);
  await sec('ending pages'); for (let i = 0; i < 4 && await p.isVisible('#eNext'); i++) { await p.click('#eNext'); await sleep(2500); }
  await sec('end');
  const out = await D(() => { const o = {}; for (const [k, v] of Object.entries(window.__meter.data)) o[k] = { peak: v.peak, rms: Math.sqrt(v.ss / Math.max(1, v.n)), wins: v.wins }; return o; });
  ok(Object.keys(out).length > 5, `${label}: audio ran and was metered (${Object.keys(out).length} sections)`);
  ok(!errors.length, `${label}: no errors ${JSON.stringify(errors.slice(0, 4))}`);
  await browser.close();
  return out;
}
(async () => {
  const base = { master: 0.8, music: 0.65, sfx: 0.85, text: 'fast', q: 'auto', hc: false, cb: false };
  const ONLYFULL = !!process.env.FULLONLY;
  const runs = { full: await pass('full mix', base) };
  if (!ONLYFULL) { runs.music = await pass('music only', { ...base, sfx: 0 }); runs.sfx = await pass('effects only', { ...base, music: 0 }); }
  const order = ['title', 'lobby', 'dash countdown+gate', 'dash', 'dash final 10 s', 'gate slam', 'summary', 'shelter', 'shelter->ending', 'ending title card', 'ending pages'];
  const medOf = (d) => { const w = d.wins.slice().sort((a, b) => a - b); return w[Math.floor(w.length / 2)] || 1e-9; };
  for (const [name, r] of Object.entries(runs)) {
    console.log(`\n== ${name} ==   section: sample peak dBFS | RMS dBFS | short-term (100 ms) max / median / min dBFS`);
    for (const s of order) {
      const d = r[s]; if (!d) { console.log(`  ${s}: no data`); continue; }
      const w = d.wins.slice().sort((a, b) => a - b);
      console.log(`  ${s.padEnd(20)} ${f1(db(d.peak)).padStart(6)} | ${f1(db(d.rms)).padStart(6)} | ${f1(db(w[w.length - 1] || 0)).padStart(6)} / ${f1(db(medOf(d))).padStart(6)} / ${f1(db(w[0] || 0)).padStart(6)}`);
    }
  }
  console.log('');
  for (const s of order) { const d = runs.full[s]; if (d) ok(db(d.peak) < -0.2, `full mix ${s}: no clipping (peak ${f1(db(d.peak))} dBFS)`); }
  if (runs.music) for (const s of ['title', 'lobby', 'dash', 'dash final 10 s', 'summary', 'shelter', 'ending title card', 'ending pages']) {
    const d = runs.music[s]; if (!d) { ok(false, `music ${s}: measured`); continue; }
    let run = 0, worst = 0; for (const x of d.wins) { if (db(x) < -60) { run++; worst = Math.max(worst, run); } else run = 0; }
    ok(worst * 0.1 <= 2, `music ${s}: no silent stretch over 2 s (longest ${(worst * 0.1).toFixed(1)} s)`);
  }
  if (runs.sfx) for (const s of ['dash', 'dash final 10 s', 'gate slam', 'shelter', 'ending pages']) {
    const fx = runs.sfx[s], bed = runs.music[s] || runs.full[s]; if (!bed || !fx) continue;
    const mx = Math.max(...fx.wins), m = medOf(runs.full[s]);
    ok(db(mx) - db(m) <= 18, `${s}: loudest one-shot within 18 dB of the mix bed (${f1(db(mx))} vs bed ${f1(db(m))} dBFS)`);
  }
  const seq = ['title', 'lobby', 'dash', 'dash final 10 s', 'summary', 'shelter', 'ending title card', 'ending pages'];
  for (let i = 1; i < seq.length; i++) { const a = runs.full[seq[i - 1]], b = runs.full[seq[i]]; if (!a || !b) continue; const j = db(medOf(b)) - db(medOf(a)); ok(Math.abs(j) <= 14, `level step ${seq[i - 1]} -> ${seq[i]}: ${j >= 0 ? '+' : ''}${j.toFixed(1)} dB`); }
  console.log(fails ? `${fails} FAILURES` : 'ALL PASS');
})();
