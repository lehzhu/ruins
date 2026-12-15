// Two players in one named room: sync, summons, ownership, shared clear, host handover.
const { openPlayers } = require('../test/harness.js');
const OUT=(__dirname + '/shots/');require('fs').mkdirSync(__dirname + '/shots',{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 3, { topics: [] });
 const [a,b,c]=pages;
 const ev=(p,f,x)=>p.evaluate(f,x);
 const until=async(p,fn,ms,x)=>{const t=Date.now();while(Date.now()-t<ms){if(await p.evaluate(fn,x))return true;await sleep(80);}return false;};
 const write=async(p,w)=>{await p.keyboard.press('KeyT');await until(p,()=>document.activeElement&&document.activeElement.id==='wIn',2000);await p.keyboard.type(w);await sleep(100);await p.keyboard.press('Enter');await sleep(400);};
 const info=p=>ev(p,()=>{const s=window.__scribble;return{host:s.isHost,lbl:s.myLabel.slice(0,6),hl:(s.hostLabel||'').slice(0,6),lv:s.curLv,views:[...s.views.values()].map(v=>v.id+':'+v.P.label).join(','),bodies:s.W.bodies.size,av:document.querySelectorAll('#who span').length,feed:[...document.querySelectorAll('#feed div')].map(d=>d.textContent).slice(-3)}});
 await until(a,()=>!document.getElementById('bNew').disabled,5000);
 await a.fill('#nick','Ana');await b.fill('#nick','Ben');await c.fill('#nick','Cy');
 await a.click('#bNew');
 await until(a,()=>window.__scribble.isHost&&!!document.getElementById('roomTag').textContent,6000);
 const code=await ev(a,()=>document.getElementById('roomTag').textContent.split(': ')[1]);
 console.log('room code',code);
 await b.fill('#code',code);await b.click('#bJoin');
 const synced=await until(b,()=>!!window.__scribble.lastG,6000);
 await sleep(1500);
 console.log('A',await info(a));console.log('B',await info(b));
 console.log('B synced',synced);
 // B summons, A (host) should create it
 await ev(b,()=>{const m=window.__scribble.me;m.x=2;m.z=0;m.yaw=0;m.pitch=-.3;});
 await write(b,'bouncy crate');
 const okA=await until(a,()=>[...window.__scribble.W.bodies.values()].some(x=>x.P.label==='bouncy crate'),5000);
 const okB=await until(b,()=>[...window.__scribble.views.values()].some(x=>x.P.label==='bouncy crate'),5000);
 console.log('summon from client created on host:',okA,'visible on client:',okB);
 await ev(a,()=>{const m=window.__scribble.me;m.x=-2;m.z=0;m.yaw=0;m.pitch=-.3;});
 await write(a,'flaming drone');
 const okB2=await until(b,()=>[...window.__scribble.views.values()].some(x=>x.P.label==='flaming drone'),5000);
 console.log('host summon visible on client:',okB2);
 await sleep(800);
 console.log('A',await info(a));console.log('B',await info(b));
 // B looks at the host's drone and tries X -> refused
 await ev(b,()=>{const s=window.__scribble;const v=[...s.views.values()].find(x=>x.P.label==='flaming drone');const m=s.me;const dx=v.x-m.x,dz=v.z-m.z;m.yaw=Math.atan2(-dx,-dz);m.pitch=Math.atan2(v.y-(m.y+1.55),Math.hypot(dx,dz));});
 await b.keyboard.press('KeyX');await sleep(800);
 const stillThere=await ev(a,()=>[...window.__scribble.W.bodies.values()].some(x=>x.P.label==='flaming drone'));
 console.log('client cannot erase host drone:',stillThere);
 await a.bringToFront();await sleep(300);await a.screenshot({path:OUT+'mp_a.png'});
 await b.bringToFront();await sleep(300);await b.screenshot({path:OUT+'mp_b.png'});
 // C joins late
 await c.fill('#code',code);await c.click('#bJoin');
 await until(c,()=>!!window.__scribble.lastG,6000);await sleep(1000);
 console.log('C late join',await info(c));
 // client B reaches the star -> clears for all
 await ev(b,()=>{const s=window.__scribble;const st=s.LV[s.curLv].star;const m=s.me;m.x=st[0];m.y=st[1]-0.9;m.z=st[2];m.vx=m.vy=m.vz=0;});
 const clearA=await until(a,()=>!!window.__scribble.W.cl,4000);
 const cardC=await until(c,()=>document.getElementById('card').classList.contains('on'),4000);
 console.log('client star clears for all: host',clearA,'other client card',cardC, await ev(c,()=>document.getElementById('cdB').textContent));
 await c.bringToFront();await sleep(200);await c.screenshot({path:OUT+'mp_c_card.png'});
 const nextLv=await until(c,()=>window.__scribble.curLv===1,20000);
 console.log('page advanced for client:',nextLv);
 await sleep(1000);
 // fill some objects on page 2 then hand over
 await ev(b,()=>{const m=window.__scribble.me;m.x=0;m.y=0;m.z=2;m.yaw=0;m.pitch=-.3;});
 await write(b,'tiny raccoon');await write(b,'giant balloon');
 console.log('B civic/feed',await ev(b,()=>[document.getElementById('civic').textContent,document.getElementById('wInfo').textContent,JSON.stringify(window.__scribble.lastG&&window.__scribble.lastG.ak),window.__scribble.myLabel]));
 console.log('DBG A',await ev(a,()=>JSON.stringify(window.__scribble.DBG)),'B',await ev(b,()=>JSON.stringify(window.__scribble.DBG)),'C',await ev(c,()=>JSON.stringify(window.__scribble.DBG)));
 await until(a,()=>window.__scribble.W.bodies.size>=2,4000);await sleep(800);
 const before=await ev(b,()=>[...window.__scribble.views.keys()].sort().join(','));
 console.log('before handover (client B view ids)',before);
 await sleep(400);const stA=await ev(a,()=>{const s=window.__scribble;return JSON.stringify({un:s.W.s.un,ua:s.W.s.ua,ev:s.W.s.ev|0,fr:s.W.fresh,lex:s.W.lex.length});});
 console.log("visibility",await ev(a,()=>document.visibilityState),await ev(b,()=>document.visibilityState));
 await a.close({runBeforeUnload:true});
 const handed=await until(b,()=>window.__scribble.isHost||false,8000)||await until(c,()=>window.__scribble.isHost,3000);
 await sleep(1200);
 const hb=await info(b),hc=await info(c);
 console.log('after host left B',hb);console.log('after host left C',hc);
 const newHost=hb.host?b:c;const other=hb.host?c:b;
 const after=await ev(newHost,()=>[...window.__scribble.W.bodies.keys()].sort().join(','));
 const stN=await ev(newHost,()=>{const s=window.__scribble;return JSON.stringify({un:s.W.s.un,ua:s.W.s.ua,ev:s.W.s.ev|0,fr:s.W.fresh,lex:s.W.lex.length});});
 console.log('stamp state survives handover:',stA===stN,stA,stN);
 console.log('handover kept world:',before===after,after,'exactly one host:',hb.host!==hc.host);
 // new host still serves the other client
 await ev(other,()=>{const m=window.__scribble.me;m.x=1;m.y=0;m.z=0;m.yaw=0;m.pitch=-.3;});
 await write(other,'plank');
 const ok3=await until(newHost,()=>[...window.__scribble.W.bodies.values()].some(x=>x.P.label==='plank'),5000);
 console.log('new host processes summons:',ok3);
 const fr0=await ev(newHost,()=>window.__scribble.W.fresh);await write(other,'tiny raccoon');await until(newHost,()=>[...window.__scribble.W.bodies.values()].filter(x=>x.P.label==='tiny raccoon').length>=2,5000);
 console.log('repeat word after handover is not fresh:',(await ev(newHost,()=>window.__scribble.W.fresh))===fr0+0);
 await newHost.bringToFront();await sleep(300);await newHost.screenshot({path:OUT+'mp_after.png'});
 console.log('ERRORS',errors);
 await browser.close();
})();
