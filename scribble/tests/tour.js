// Visual tour: every page at a given viewport -> intro card, gameplay, a summon mid-animation, the clear sequence.
// Usage: node tour.js [width] [height] [pages e.g. 0,1,2] ; screenshots go to the scratchpad (tour_<w>_<page>_<shot>.png)
const { openPlayers } = require('../test/harness.js');
const OUT=process.env.OUT||(__dirname + '/shots/');require('fs').mkdirSync(__dirname + '/shots',{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const W=+(process.argv[2]||1280),H=+(process.argv[3]||800);
const only=(process.argv[4]||'0,1,2,3,4,5,6').split(',').map(Number);
const WORDS=['giant ladder','long bridge','flying net','electric battery','fish','glowing lantern','frozen boat'];
const VIEW=[[0,0,6,0,.08],[0,0,4,0,.02],[0,0,5,0,.05],[0,0,4,0,.08],[0,0,4,0,.12],[0,0,5,0,0],[0,0,6,0,.02]];
(async()=>{
 const phone=W<500;
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query:'mock=noroom,nodb&quality=high'+(phone?'&touch=1':''), viewport:{width:W,height:H} });
 const p=pages[0];await sleep(1500);
 await p.evaluate(()=>{localStorage.setItem('scribble.tut','1');});
 const ev=(f,a)=>p.evaluate(f,a);
 const until=async(fn,ms,a)=>{const t=Date.now();while(Date.now()-t<ms){if(await ev(fn,a))return true;await sleep(60);}return false;};
 await p.screenshot({path:`${OUT}tour_${W}_cover.png`});
 await p.click('#bSolo');await sleep(600);
 for(const lv of only){
  if(lv!==0||true){await ev(i=>window.__scribble.loadPage(i),lv);await until(i=>window.__scribble.curLv===i,5000,lv);}
  await ev(()=>{window.__scribble.timeScale=.25;});await sleep(120);await p.screenshot({path:`${OUT}tour_${W}_${lv}_turn.png`});await ev(()=>{window.__scribble.timeScale=1;});
  await sleep(2200);await p.screenshot({path:`${OUT}tour_${W}_${lv}_intro.png`});
  await ev(()=>{document.getElementById('intro').classList.remove('on');});
  const v=VIEW[lv];await ev(([x,y,z,yaw,pitch])=>{const m=window.__scribble.me;m.x=x;m.y=y;m.z=z;m.yaw=yaw;m.pitch=pitch;},v);
  await sleep(2600);await p.screenshot({path:`${OUT}tour_${W}_${lv}_play.png`});
  await ev(([w,v])=>{const s=window.__scribble;s.W.ink=Math.max(s.W.ink,6);const m=s.me;m.pitch=-.22;const P=s.props(s.parseWord(w).t,s.parseWord(w).a);const pl=s.placement(P);s.request('s',w,Math.round(pl.x*20),Math.round(pl.y*20),Math.round(pl.z*20),pl.r);},[WORDS[lv],v]);
  await ev(()=>{window.__scribble.timeScale=.12;});await until(()=>window.__scribble.revealing,3000);await sleep(500);
  await p.screenshot({path:`${OUT}tour_${W}_${lv}_summon.png`});await ev(()=>{window.__scribble.timeScale=1;});
  await sleep(1800);
  // reach the star (reveal it first on the cat page)
  await ev(()=>{const s=window.__scribble;if(!s.S.st)s.S.st=1;const st=s.LV[s.curLv].star;const m=s.me;m.x=st[0];m.y=st[1]-.9;m.z=st[2]+.2;m.vx=m.vy=m.vz=0;});
  await until(()=>window.__scribble.cardOn,6000);await sleep(3900);
  await p.screenshot({path:`${OUT}tour_${W}_${lv}_clear.png`});
 }
 console.log('ERRORS',errors);await browser.close();
})();
