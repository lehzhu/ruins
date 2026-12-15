// Frame-time comparison. Usage: node perf.js [folder] [quality]
// Measures mean frame interval (ms) over a fixed camera view with a handful of objects, at 1280x800.
const { openPlayers } = require('../test/harness.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const dir=process.argv[2]||(__dirname + '/..');
const q=process.argv[3]||'';
(async()=>{
 const { browser, pages, errors } = await openPlayers(dir, 1, { topics: [], query:'mock=noroom,nodb'+(q?'&quality='+q:''), viewport:{width:1280,height:800} });
 const p=pages[0];await sleep(1500);
 await p.evaluate((ps)=>{try{localStorage.setItem('scribble.tut','1');if(ps)localStorage.setItem('scribble.settings',ps);}catch(e){}},process.env.PERF_SET||'');if(process.env.PERF_SET){await p.reload();await sleep(1500);}
 await p.click('#bSolo');await sleep(800);
 const res=[];
 for(const lv of [0,1,5]){
  await p.evaluate(i=>window.__scribble.loadPage(i),lv);
  const t=Date.now();while(Date.now()-t<5000){if(await p.evaluate(i=>window.__scribble.curLv===i,lv))break;await sleep(80);}
  await sleep(2500);
  await p.evaluate(()=>{const s=window.__scribble;s.W.ink=99;s.W.im=99;const L=s.LV[s.curLv];const m=s.me;m.x=L.start[0];m.y=L.start[1];m.z=L.start[2];m.yaw=0;m.pitch=-.12;
   ['crate','giant ladder','flaming torch','dog','balloon','frozen bouncy crate'].forEach((w,i)=>s.request('s',w,Math.round((L.start[0]-3+i*1.2)*20),Math.round((L.start[1]+1)*20),Math.round((L.start[2]-5)*20),0));});
  await sleep(3000);
  if(process.env.PERF_EVAL)await p.evaluate(process.env.PERF_EVAL);
  const ms=await p.evaluate(()=>new Promise(r=>{let n=0;const t0=performance.now();function f(){n++;if(performance.now()-t0<6000)requestAnimationFrame(f);else r((performance.now()-t0)/n);}requestAnimationFrame(f);}));
  const calls=await p.evaluate(()=>window.__scribble.info?window.__scribble.info():null);
  res.push({lv,ms:+ms.toFixed(1),calls});
 }
 console.log(JSON.stringify({dir,q,res,mean:+(res.reduce((a,b)=>a+b.ms,0)/res.length).toFixed(1)}));
 console.log('ERRORS',errors);await browser.close();
})();
