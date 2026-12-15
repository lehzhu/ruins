const { openPlayers } = require('../test/harness.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query:'mock=nodb' });
 const p=pages[0];await sleep(1500);await p.click('#bNew');await sleep(2500);
 const r=await p.evaluate(async()=>{const s=window.__scribble;s.W.ink=999;s.W.im=999;const words=['giant flaming ladder','tiny angry raccoon','long wooden bridge','frozen bouncy crate','glowing flying platform','electric metal pipe','friendly fast dog','sticky golden balloon'];
  for(let i=0;i<30;i++){s.request('s',words[i%words.length],(i%6)*40-100,200,-(i/6|0)*40,0);await new Promise(r=>setTimeout(r,60));}
  await new Promise(r=>setTimeout(r,2500));
  const g=s.W.bodies.size;return{bodies:g,ids:[...s.W.bodies.keys()].slice(0,3)};});
 console.log(r);
 const size=await p.evaluate(()=>{const s=window.__scribble;return 0;});
 // measure presence JSON size as sent
 const pres=await p.evaluate(()=>new Promise(res=>{const s=window.__scribble;setTimeout(()=>res(1),300);}));
 console.log('snapshot bytes',await p.evaluate(()=>window.__scribble.gsize));console.log('feed', await p.evaluate(()=>window.__scribble.W.feed.slice(-2)));
 console.log('DBG', await p.evaluate(()=>JSON.stringify(window.__scribble.DBG)));
 console.log('ERRORS',errors);await browser.close();
})();
