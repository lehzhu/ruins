// Model gallery: prints every noun, six at a time, and screenshots them (gal_<n>.png). Also checks every adjective once.
const { openPlayers } = require('../test/harness.js');
const OUT=process.env.OUT||(__dirname + '/shots/');require('fs').mkdirSync(__dirname + '/shots',{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query:'mock=noroom,nodb&quality=high', viewport:{width:960,height:600} });
 const p=pages[0];await sleep(1500);await p.evaluate(()=>localStorage.setItem('scribble.tut','1'));await p.click('#bSolo');await sleep(2500);
 const nouns=await p.evaluate(()=>window.__scribble.DEF.map(d=>d.name));
 const adjs=await p.evaluate(()=>window.__scribble.ADJL.map(a=>a.n));
 const sets=[];for(let i=0;i<nouns.length;i+=6)sets.push(nouns.slice(i,i+6));
 const extra=process.argv[2]==='adj';
 const list=extra?[]:sets;
 if(extra){const base=['crate','dog','lamp','ladder','balloon','robot'];for(let i=0;i<adjs.length;i+=6)list.push(adjs.slice(i,i+6).map((a,k)=>a+' '+base[k]));}
 let n=0;
 for(const set of list){
  await p.evaluate((set)=>{const s=window.__scribble;s.request('r');},set);await sleep(700);
  await p.evaluate((set)=>{const s=window.__scribble;s.W.ink=999;s.W.im=999;document.getElementById('intro').classList.remove('on');const m=s.me;m.x=0;m.y=0;m.z=6;m.yaw=0;m.pitch=-.1;
   set.forEach((w,i)=>{s.request('s',w,Math.round((-6.5+i*2.6)*20),Math.round(1.5*20),Math.round(0*20),12);});},set);
  await sleep(2000);await p.evaluate(()=>{window.__scribble.timeScale=.03;document.getElementById('hud').style.visibility='hidden';});
  await p.evaluate(()=>{const s=window.__scribble;s.hideIntro();const m=s.me;m.x=0;m.y=0;m.z=6.5;m.yaw=0;m.pitch=-.16;});await sleep(900);
  await p.screenshot({path:`${OUT}gal_${extra?'a':''}${n++}.png`});
  console.log(n-1,set.join(', '));await p.evaluate(()=>{window.__scribble.timeScale=1;document.getElementById('hud').style.visibility='';});
 }
 console.log('ERRORS',errors);await browser.close();
})();
