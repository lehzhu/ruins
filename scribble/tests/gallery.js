const { openPlayers } = require('../test/harness.js');
const OUT=(__dirname + '/shots/');require('fs').mkdirSync(__dirname + '/shots',{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query:'mock=noroom,nodb', viewport:{width:720,height:560} });
 const p=pages[0];await sleep(1500);await p.click('#bSolo');await sleep(600);
 const views=[[0,0,-4,0,.25],[1,0,0,0,0],[2,0,2,0,.02],[3,0,0,0,.05],[4,0,-6,0,.35],[5,0,2,0,0],[6,0,4,0,-.05]];
 for(const [lv,x,z,yaw,pitch] of views){
  await p.evaluate(i=>window.__scribble.loadPage(i),lv);
  const t=Date.now();while(Date.now()-t<4000){if(await p.evaluate(i=>window.__scribble.curLv===i,lv))break;await sleep(80);}
  await sleep(300);
  await p.evaluate(([x,z,yaw,pitch])=>{const m=window.__scribble.me;m.x=x;m.z=z;m.y=0;m.yaw=yaw;m.pitch=pitch;document.getElementById('intro').classList.remove('on');},[x,z,yaw,pitch]);
  await sleep(4200);
  await p.screenshot({path:OUT+'g'+lv+'.png'});
 }
 console.log('ERRORS',errors);await browser.close();
})();
