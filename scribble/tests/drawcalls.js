// Draw-call / triangle budget per page and quality tier (renderer.info after a frame at the start view,
// then again with six summoned things). Usage: node tests/drawcalls.js   -> table; FAIL if high > 250 calls.
const { openPlayers } = require('../test/harness.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const rows=[];let errs=[];
 for(const q of ['high','med','low']){
  const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query:'mock=noroom,nodb&quality='+q, viewport:{width:1280,height:800} });
  const p=pages[0];await sleep(1200);await p.evaluate(()=>localStorage.setItem('scribble.tut','1'));await p.click('#bSolo');await sleep(400);
  for(let lv=0;lv<7;lv++){
   await p.evaluate(i=>window.__scribble.loadPage(i),lv);const t=Date.now();while(Date.now()-t<5000){if(await p.evaluate(i=>window.__scribble.curLv===i,lv))break;await sleep(80);}
   await sleep(2200);await p.evaluate(()=>{const s=window.__scribble;s.hideIntro();const L=s.LV[s.curLv];const m=s.me;m.x=L.start[0];m.y=L.start[1];m.z=L.start[2];m.yaw=0;m.pitch=.05;});await sleep(500);
   const a=await p.evaluate(()=>window.__scribble.info());
   await p.evaluate(()=>{const s=window.__scribble;s.W.ink=99;s.W.im=99;const L=s.LV[s.curLv];['crate','giant ladder','flaming torch','dog','balloon','frozen bouncy crate'].forEach((w,i)=>s.request('s',w,Math.round((L.start[0]-3+i*1.2)*20),Math.round((L.start[1]+1)*20),Math.round((L.start[2]-5)*20),0));});
   await sleep(2500);const b=await p.evaluate(()=>window.__scribble.info());
   rows.push({q,lv,calls:a.calls,tris:a.tris,calls6:b.calls,tris6:b.tris});
  }
  errs=errs.concat(errors);await browser.close();
 }
 console.log('q     page  calls  tris   | +6 things: calls  tris');
 rows.forEach(r=>console.log(r.q.padEnd(5),String(r.lv).padStart(4),String(r.calls).padStart(6),String(r.tris).padStart(7),'  |',String(r.calls6).padStart(15),String(r.tris6).padStart(7)));
 for(const q of ['high','med','low']){const R=rows.filter(r=>r.q===q);console.log(q,'mean calls',(R.reduce((s,r)=>s+r.calls6,0)/R.length).toFixed(1),'max',Math.max(...R.map(r=>r.calls6)),'mean tris',Math.round(R.reduce((s,r)=>s+r.tris6,0)/R.length));}
 const over=rows.filter(r=>r.q==='high'&&r.calls6>250);console.log(over.length?'FAIL draw calls over 250 on high':'PASS draw calls under 250 on high');
 console.log('ERRORS',errs);
})();
