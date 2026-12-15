const { openPlayers } = require('../test/harness.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query:'mock=noroom,nodb' });
 const p=pages[0];await sleep(1500);await p.click('#bSolo');await sleep(500);
 const ev=(f,a)=>p.evaluate(f,a);
 const until=async(fn,ms,a)=>{const t=Date.now();while(Date.now()-t<ms){if(await ev(fn,a))return true;await sleep(50);}return false;};
 const tp=(x,y,z,yaw=0,pitch=0)=>ev(([x,y,z,yaw,pitch])=>{const m=window.__scribble.me;m.x=x;m.y=y;m.z=z;m.vx=m.vy=m.vz=0;m.yaw=yaw;m.pitch=pitch;},[x,y,z,yaw,pitch]);
 const write=async(w)=>{await p.keyboard.press('KeyT');await until(()=>document.activeElement.id==='wIn',2000);await p.keyboard.type(w);await p.keyboard.press('Enter');await sleep(500);};
 const goto=async(lv)=>{await ev(i=>window.__scribble.loadPage(i),lv);await until(i=>window.__scribble.curLv===i,4000,lv);await sleep(300);};
 const B=(lbl)=>ev(l=>{const b=[...window.__scribble.W.bodies.values()].find(b=>b.P.label===l);return b?{x:+b.x.toFixed(2),y:+b.y.toFixed(2),z:+b.z.toFixed(2),burn:b.burn}:null;},lbl);
 const out={};
 // trampoline bounce on page 1
 await tp(2,0,-9,0,-.25);await write('trampoline');out.tramp=await B('trampoline');
 await ev(()=>{window.__maxy=0;setInterval(()=>{window.__maxy=Math.max(window.__maxy,window.__scribble.me.y);},16);});
 await p.keyboard.down('KeyW');await until(()=>window.__scribble.me.z<-10.6,5000);await p.keyboard.press('Space');await p.keyboard.down('Space');
 await until(()=>window.__scribble.me.y>5.9&&window.__scribble.me.ground,8000);await p.keyboard.up('Space');await p.keyboard.up('KeyW');
 out.trampolineMaxY=await ev(()=>window.__maxy);out.trampolineEnd=await ev(()=>[window.__scribble.me.y,window.__scribble.me.z,!!window.__scribble.W.cl]);
 // balloon ride
 await ev(()=>window.__scribble.request('r'));await sleep(800);
 await tp(4,0,0,0,-.6);await write('balloon');const b0=await B('balloon');
 await ev(b=>{const m=window.__scribble.me;m.x=b.x;m.z=b.z;m.y=b.y+1.2;m.vy=0;},b0);
 await sleep(5000);out.balloonRide={balloon:await B('balloon'),meY:await ev(()=>window.__scribble.me.y)};
 // fire spreads to a wooden crate
 await ev(()=>window.__scribble.request('r'));await sleep(800);
 await tp(-3,0,2,0,-.5);await write('crate');const c0=await B('crate');
 await ev(c=>{window.__scribble.request('s','flaming torch',Math.round(c.x*20),Math.round((c.y+1.2)*20),Math.round(c.z*20),0);},c0);
 await sleep(1500);out.fire=await B('crate');await sleep(7500);out.fireAfter=await B('crate');
 // grab & carry: click on a box (lock fails headless -> drag mode click toggles grab)
 await ev(()=>window.__scribble.request('r'));await sleep(800);
 await tp(0,0,2,0,-.35);await write('box');await sleep(400);
 const bx0=await B('box');
 await p.mouse.click(300,300);await sleep(300);await p.mouse.move(512,384);await p.mouse.down();await sleep(400);
 out.holding=await ev(()=>document.getElementById('tip').textContent);
 await ev(()=>{window.__scribble.me.yaw=1.2;});await sleep(1500);await p.mouse.up();
 out.carry={before:bx0,after:await B('box')};
 await p.keyboard.press('KeyG');await sleep(500);
 // push a crate by walking
 await tp(5,0,4,0,-.4);await write('crate');const pc0=await B('crate');
 await p.keyboard.down('KeyW');await sleep(2500);await p.keyboard.up('KeyW');
 out.push={before:pc0,after:await B('crate')};
 // toxic: rock dissolves, ice floats
 await goto(6);
 await tp(-6,0,-1.7,0,-.6);await write('ice');await tp(6,0,-1.7,0,-.6);await write('rock');
 await sleep(4500);out.toxic={ice:await B('ice'),rock:await B('rock')};
 // key opens CN fence gate
 await goto(4);await tp(.6,0,-12.3,0,-.4);await write('key');
 await until(()=>window.__scribble.S.gt>=1,6000);out.gate=await ev(()=>window.__scribble.S.gt);
 // magnet pulls a CIVIC drone down
 await goto(2);await tp(0,0,3,0,0);await ev(()=>window.__scribble.request('s','magnet',0,10,-19*20,0));await sleep(3000);out.magnetAt=await B('magnet');
 out.magnet=await ev(()=>window.__scribble.S.dr.map(d=>d[4]));
 out.feed=await ev(()=>window.__scribble.W.feed.slice(-3).map(f=>f[2]));
 console.log(JSON.stringify(out,null,1));
 console.log('ERRORS',errors);await browser.close();
})();
