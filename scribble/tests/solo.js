// Solo end-to-end (mock=noroom,nodb): solve every page through the notebook + movement keys.
const { openPlayers } = require('../test/harness.js');
const OUT=(__dirname + '/shots/');require('fs').mkdirSync(__dirname + '/shots',{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query:'mock=noroom,nodb' });
 const p=pages[0];
 await p.waitForTimeout(1500);
 await p.click('#bSolo');
 await p.waitForTimeout(800);
 const ev=(f,a)=>p.evaluate(f,a);
 const st=()=>ev(()=>{const s=window.__scribble;return{lv:s.curLv,x:+s.me.x.toFixed(2),y:+s.me.y.toFixed(2),z:+s.me.z.toFixed(2),ink:s.W.ink,cl:!!s.W.cl,S:JSON.stringify(s.S)}});
 const bodies=()=>ev(()=>[...window.__scribble.W.bodies.values()].map(b=>b.P.label+'@'+[b.x,b.y,b.z].map(v=>v.toFixed(2)).join(',')).join(' | '));
 const tp=(x,y,z,yaw=0,pitch=0)=>ev(([x,y,z,yaw,pitch])=>{const m=window.__scribble.me;m.x=x;m.y=y;m.z=z;m.vx=m.vy=m.vz=0;m.yaw=yaw;m.pitch=pitch;},[x,y,z,yaw,pitch]);
 const write=async(w)=>{await p.keyboard.press('KeyT');for(let i=0;i<20;i++){if(await ev(()=>document.activeElement&&document.activeElement.id)==='wIn')break;await sleep(50);}await p.keyboard.type(w);await sleep(100);await p.keyboard.press('Enter');await sleep(600);console.log('  wrote',w,'->',await bodies());};
 const until=async(fn,ms)=>{const t=Date.now();while(Date.now()-t<ms){if(await ev(fn))return true;await sleep(60);}return false;};
 const walk=async(cond,ms=8000,keys=['KeyW'])=>{for(const k of keys)await p.keyboard.down(k);const ok=await until(cond,ms);for(const k of keys)await p.keyboard.up(k);return ok;};
 const goto=async(lv)=>{await ev(i=>window.__scribble.loadPage(i),lv);await until(i=>window.__scribble.curLv===i,lv,4000);await until(()=>window.__scribble.curLv>=0,1000);await sleep(400);};
 const cleared=()=>until(()=>!!window.__scribble.W.cl,6000);
 const res={};
 // ---- Page 1: giant ladder against the building, climb, walk to star
 await tp(-.5,0,-11,0,0.15);
 await write('giant ladder');
 await walk(()=>window.__scribble.me.y>5.9,12000);
 console.log('L1 top',await st());
 await p.screenshot({path:OUT+'l1top.png'});
 await walk(()=>!!window.__scribble.W.cl,8000);
 res.L1=await cleared();console.log('L1',res.L1);
 await sleep(300);await p.screenshot({path:OUT+'l1clear.png'});
 // ---- Page 2: bridge + crate + jump
 await goto(1);
 await tp(0,0,-7.6,0,-.2);
 await write('bridge');
 await walk(()=>window.__scribble.me.z<-16,8000);
 console.log('L2 across',await st());
 await tp(0,0,-21,0,-0.25);
 await write('crate');
 await walk(()=>window.__scribble.me.z<-22.2,3000);
 await p.keyboard.down('KeyW');await p.keyboard.press('Space');
 await until(()=>window.__scribble.me.y>0.95&&window.__scribble.me.ground,4000);
 await p.keyboard.press('Space');
 await until(()=>window.__scribble.me.y>1.95,3000);
 await p.keyboard.up('KeyW');
 console.log('L2 after climb',await st());
 await walk(()=>!!window.__scribble.W.cl,8000);
 res.L2=await cleared();console.log('L2',res.L2);
 await p.screenshot({path:OUT+'l2.png'});
 // ---- Page 3: drones. Walk straight in -> caught. Then nets.
 await goto(2);
 await tp(0,0,-4,0,0);
 const caught=await walk(()=>window.__scribble.me.z>2,8000);
 console.log('L3 caught & sent back:',caught,await st());
 await p.screenshot({path:OUT+'l3.png'});
 await tp(0,0,-9,0,0.25);await write('flying net');await sleep(1000);
 await tp(0,0,-24,0,0.12);await write('flying net');await sleep(1200);
 console.log('L3 drones',await ev(()=>JSON.stringify(window.__scribble.S.dr.map(d=>d[4]))));
 await tp(0,0,-33,0,0);await walk(()=>!!window.__scribble.W.cl,6000);
 res.L3=await cleared();console.log('L3',res.L3);
 // ---- Page 4: battery at the socket, walk through the streetcar
 await goto(3);
 await tp(-1,0,-3.5,0,-.15);await write('battery');
 await until(()=>window.__scribble.S.sc>=1,6000);
 console.log('L4',await st());
 await p.screenshot({path:OUT+'l4.png'});
 await tp(0,0,-4.5,0,0);await walk(()=>!!window.__scribble.W.cl,12000);
 res.L4=await cleared();console.log('L4',res.L4,await st());
 // ---- Page 5: fish lure
 await goto(4);
 await tp(0,0,-11,0,-.3);await write('fish');
 await until(()=>window.__scribble.S.st===1,10000);console.log('L5',await st());
 await p.screenshot({path:OUT+'l5.png'});
 await tp(0,0,-7,0,0);await walk(()=>!!window.__scribble.W.cl,4000);
 res.L5=await cleared();console.log('L5',res.L5);
 // ---- Page 6: dark tunnel: long plank over pit, lantern at shutter
 await goto(5);
 await tp(0,0,-17.6,0,-.2);await write('long plank');
 await walk(()=>window.__scribble.me.z<-23,6000);console.log('L6 over pit',await st());
 await p.screenshot({path:OUT+'l6.png'});
 await tp(1.5,0,-35,0,-.1);await write('lantern');
 await until(()=>window.__scribble.S.gt>=1,8000);console.log('L6 gate',await st());
 await p.screenshot({path:OUT+'l6b.png'});
 await tp(0,0,-36,0,0);await walk(()=>!!window.__scribble.W.cl,8000);
 res.L6=await cleared();console.log('L6',res.L6,await st());
 // ---- Page 7: boat
 await goto(6);
 await tp(0,0,-1.2,0,-.3);await write('boat');await sleep(1500);
 console.log('L7 boat',await bodies());
 await walk(()=>window.__scribble.me.z<-2.8&&window.__scribble.me.ground,4000);
 console.log('L7 aboard?',await st());
 await until(()=>window.__scribble.me.z<-13.5,20000);
 console.log('L7 sailed',await st(),await bodies());
 await p.screenshot({path:OUT+'l7.png'});
 await p.keyboard.down('KeyW');await p.keyboard.press('Space');await until(()=>!!window.__scribble.W.cl,5000);await p.keyboard.up('KeyW');
 res.L7=await cleared();console.log('L7',res.L7,await st());
 // unknown word
 await write('flibbertigibbet');
 console.log('civic:',await ev(()=>document.getElementById('civic').textContent));
 await p.keyboard.press('Escape');await sleep(200);
 // erase refunds
 await goto(0);await tp(0,0,0,0,-.3);await write('crate');const ink1=(await st()).ink;await p.keyboard.press('KeyX');await sleep(700);console.log('erase ink',ink1,'->',(await st()).ink, await bodies());
 console.log('RESULTS',JSON.stringify(res));
 console.log('ERRORS',errors);
 await browser.close();
})();
