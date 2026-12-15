// Two players: B watches A write (avatar raises its pencil + notebook) and sees A's print draw itself on.
const { openPlayers } = require('../test/harness.js');
const OUT=process.env.OUT||(__dirname + '/shots/');require('fs').mkdirSync(__dirname + '/shots',{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 2, { topics: [], query:'quality=high', viewport:{width:960,height:640} });
 const [a,b]=pages;const ev=(p,f,x)=>p.evaluate(f,x);
 const until=async(p,fn,ms)=>{const t=Date.now();while(Date.now()-t<ms){if(await p.evaluate(fn))return true;await sleep(80);}return false;};
 for(const p of pages)await ev(p,()=>localStorage.setItem('scribble.tut','1'));
 await until(a,()=>!document.getElementById('bNew').disabled,6000);
 await a.fill('#nick','Ana');await b.fill('#nick','Ben');
 await a.click('#bNew');await until(a,()=>window.__scribble.isHost&&!!document.getElementById('roomTag').textContent,6000);
 const code=await ev(a,()=>document.getElementById('roomTag').textContent.split(': ')[1]);
 await b.fill('#code',code);await b.click('#bJoin');await until(b,()=>!!window.__scribble.lastG,6000);await sleep(1200);
 await ev(a,()=>{const s=window.__scribble;s.hideIntro();const m=s.me;m.x=0;m.y=0;m.z=-1;m.yaw=0;m.pitch=-.35;});
 await ev(b,()=>{const s=window.__scribble;s.hideIntro();const m=s.me;m.x=-.6;m.y=0;m.z=-11;m.yaw=Math.PI-.05;m.pitch=-.12;});
 await a.bringToFront();await a.keyboard.press('KeyT');await sleep(200);await a.keyboard.type('flying crate');
 await sleep(1500);await b.bringToFront();await sleep(900);
 const av=await ev(b,()=>window.__scribble.views.size);
 await b.screenshot({path:OUT+'mpv_writing.png'});
 await ev(b,()=>{window.__scribble.timeScale=.15;});
 await a.bringToFront();await a.keyboard.press('Enter');
 await until(b,()=>window.__scribble.revealing,6000);await b.bringToFront();await sleep(500);
 await b.screenshot({path:OUT+'mpv_remote_summon.png'});
 await ev(b,()=>{window.__scribble.timeScale=1;});await sleep(1500);
 await b.screenshot({path:OUT+'mpv_after.png'});
 console.log('views on B',await ev(b,()=>[...window.__scribble.views.values()].map(v=>v.P.label)));
 console.log('ERRORS',errors);await browser.close();
})();
