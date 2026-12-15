// New-feature tests: tutorial flow + skip, settings persistence, page turn + clear sequence,
// word journal unlocks, clever stamps, quality auto-scaler. Prints PASS/FAIL per check.
const { openPlayers } = require('../test/harness.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const R={};const ok=(k,v,info)=>{R[k]=!!v;console.log((v?'PASS ':'FAIL ')+k+(info!==undefined?'  '+JSON.stringify(info):''));};
async function session(query,fn,vp){const o=await openPlayers((__dirname + '/..'),1,{topics:[],query,viewport:vp||{width:1024,height:700}});const p=o.pages[0];
 const ev=(f,a)=>p.evaluate(f,a);const until=async(f,ms,a)=>{const t=Date.now();while(Date.now()-t<ms){if(await ev(f,a))return true;await sleep(60);}return false;};
 try{await sleep(1500);await fn(p,ev,until);}catch(e){ok('exception',false,String(e).slice(0,200));}
 ok('no page errors ('+query+')',o.errors.length===0,o.errors.slice(0,3));await o.browser.close();}
(async()=>{
 // 1. tutorial: full flow
 await session('mock=noroom,nodb',async(p,ev,until)=>{
  await p.click('#bSolo');await sleep(800);
  ok('tutorial shows on first page 1 visit',await ev(()=>window.__scribble.tut.on&&document.getElementById('tut').classList.contains('on')));
  await ev(()=>window.__scribble.hideIntro());
  await p.keyboard.down('ArrowLeft');await until(()=>window.__scribble.tut.i>=1,8000);await p.keyboard.up('ArrowLeft');
  ok('lesson 1 look -> 2',await ev(()=>window.__scribble.tut.i>=1));
  await ev(()=>{const m=window.__scribble.me;m.x=0;m.z=5;m.yaw=0;});
  await p.keyboard.down('KeyW');await until(()=>window.__scribble.tut.i>=2,8000);await p.keyboard.up('KeyW');
  ok('lesson 2 walk -> 3',await ev(()=>window.__scribble.tut.i>=2));
  await p.keyboard.press('KeyT');await until(()=>window.__scribble.tut.i>=3,4000);
  ok('lesson 3 open notebook -> 4',await ev(()=>window.__scribble.tut.i>=3));
  await ev(()=>{const m=window.__scribble.me;m.x=0;m.y=0;m.z=2;m.yaw=0;m.pitch=-.35;});
  await p.keyboard.type('crate');await p.keyboard.press('Enter');await until(()=>window.__scribble.tut.i>=4,5000);
  ok('lesson 4 print -> 5',await ev(()=>window.__scribble.tut.i>=4));
  await sleep(800);await p.keyboard.press('KeyG');await until(()=>window.__scribble.tut.i>=5,5000);await p.keyboard.press('KeyG');
  ok('lesson 5 grab -> 6',await ev(()=>window.__scribble.tut.i>=5));
  await sleep(600);await p.keyboard.press('KeyX');await until(()=>window.__scribble.tut.i>=6,5000);
  ok('lesson 6 erase -> 7',await ev(()=>window.__scribble.tut.i>=6));
  await until(()=>!window.__scribble.tut.on,9000);
  ok('tutorial completes and is remembered',await ev(()=>!window.__scribble.tut.on&&localStorage.getItem('scribble.tut')==='1'));
  await p.reload();await sleep(1500);await p.click('#bSolo');await sleep(600);
  ok('tutorial does not show again',await ev(()=>!window.__scribble.tut.on));
 });
 // 2. tutorial skip + settings persistence + journal + clever stamp + clear sequence + page turn
 await session('mock=noroom,nodb&quality=high',async(p,ev,until)=>{
  await p.click('#bSolo');await sleep(800);
  await p.click('#tutSkip');await sleep(300);
  ok('skip hides the tutorial and remembers it',await ev(()=>!window.__scribble.tut.on&&localStorage.getItem('scribble.tut')==='1'));
  // settings
  await ev(()=>window.__scribble.hideIntro());await p.keyboard.press('Escape');await sleep(200);
  ok('Esc opens the pause menu',await ev(()=>window.__scribble.menuOn));
  await p.click('.tabs button[data-tab="tabSet"]');await sleep(150);
  await ev(()=>{const set=(id,v)=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('input'));};set('sSens','2.2');set('sFov','90');set('sVol','35');set('sMus','10');set('sSfx','60');const c=document.getElementById('sInv');c.checked=true;c.dispatchEvent(new Event('change'));});
  await p.click('#sQ button[data-q="low"]');await sleep(200);
  const s1=await ev(()=>window.__scribble.settings);
  ok('settings apply',s1.sens===2.2&&s1.fov===90&&s1.vol===35&&s1.mus===10&&s1.sfx===60&&s1.inv===true&&s1.q==='low',s1);
  ok('quality low applied',await ev(()=>window.__scribble.quality.tier==='low'));
  await p.click('.tabs button[data-tab="tabJr"]');await sleep(150);
  ok('journal tab renders all words',await ev(()=>document.querySelectorAll('#jr .jw span').length>=76+20));
  await p.keyboard.press('Escape');await sleep(150);
  ok('Esc closes the pause menu',await ev(()=>!window.__scribble.menuOn));
  // journal unlock via the notebook
  await ev(()=>{const m=window.__scribble.me;m.x=2;m.y=0;m.z=-9;m.yaw=0;m.pitch=-.25;});
  await p.keyboard.press('KeyT');await sleep(200);await p.keyboard.type('bouncy trampoline');await p.keyboard.press('Enter');await sleep(800);
  const j=await ev(()=>({n:window.__scribble.journal.n.slice(),a:window.__scribble.journal.a.slice(),toast:document.getElementById('toast').textContent}));
  ok('journal unlocks noun + adjective',j.n.includes('trampoline')&&j.a.includes('bouncy'),j);
  ok('journal persisted',await ev(()=>JSON.parse(localStorage.getItem('scribble.journal')).n.includes('trampoline')));
  // failed word: CIVIC sneer + ink splat
  await p.keyboard.press('KeyT');await sleep(200);await p.keyboard.type('zorbleflux');await p.keyboard.press('Enter');await sleep(300);
  ok('unknown word -> CIVIC sneer + splat',await ev(()=>document.getElementById('civic').textContent.includes('archive')&&document.getElementById('splat').classList.contains('on')));
  await p.keyboard.press('Escape');
  // clear page 1 (trampoline used -> "Boing!" stamp)
  await ev(()=>{const s=window.__scribble;const st=s.LV[0].star;const m=s.me;m.x=st[0];m.y=st[1]-.9;m.z=st[2];m.vx=m.vy=m.vz=0;});
  ok('clear card appears',await until(()=>window.__scribble.cardOn,5000));
  const cl=await ev(()=>window.__scribble.W.cl);ok('clever stamp detected on host',cl&&(cl.bx&1),cl);
  await sleep(4200);
  const card=await ev(()=>({stars:document.querySelectorAll('#cdS span.in').length,rows:document.querySelectorAll('#tally div.in').length,stamp:document.getElementById('stamp').classList.contains('in'),stampTx:document.getElementById('stamp').textContent,total:document.querySelector('#tally .tot span:last-child').textContent}));
  ok('stars awarded one by one + tally + stamp',card.stars===3&&card.rows>=4&&card.stamp&&/Boing/.test(card.stampTx),card);
  ok('stamp + best stars stored',await ev(()=>(JSON.parse(localStorage.getItem('scribble.stamps'))[0]&1)&&JSON.parse(localStorage.getItem('scribble.best'))[0]>=1));
  await p.click('#cdNext');
  let froze=0;const t0=Date.now();while(Date.now()-t0<4000){froze=await ev(()=>window.__scribble.flipFreeze(300));if(froze)break;await sleep(40);}
  ok('page turn animation runs',froze>0);await ev(()=>window.__scribble.flipResume());
  ok('next page loads',await until(()=>window.__scribble.curLv===1,5000));
  ok('intro card for the new page',await until(()=>window.__scribble.introOn,3000));
  await p.reload();await sleep(1500);
  const s2=await ev(()=>window.__scribble.settings);
  const st=await ev(()=>JSON.parse(localStorage.getItem('scribble.settings')));ok('settings persist across reload',s2.sens===2.2&&s2.fov===90&&s2.inv===true&&st.q==='low'&&s2.vol===35&&s2.mus===10,{s2,st});
  ok('cover shows collection progress',await ev(()=>/Clever stamps 1\//.test(document.getElementById('coverMeta').textContent)));
 });
 // 3. quality auto-scaler
 await session('mock=noroom,nodb&quality=auto',async(p,ev,until)=>{
  await ev(()=>localStorage.setItem('scribble.tut','1'));await p.click('#bSolo');await sleep(500);
  const q0=await ev(()=>window.__scribble.quality);
  await ev(()=>{window.__scribble.simFrame(45);});await until(()=>window.__scribble.quality.scale<1,8000);await sleep(2500);
  const q1=await ev(()=>window.__scribble.quality);
  ok('auto quality steps down under slow frames',q1.scale<q0.scale,{q0,q1});
  await ev(()=>{window.__scribble.simFrame(9);});await until(q=>window.__scribble.quality.scale>q,15000,q1.scale);
  const q2=await ev(()=>window.__scribble.quality);
  ok('auto quality steps back up when frames are fast',q2.scale>q1.scale,q2);
 });
 const f=Object.entries(R).filter(([k,v])=>!v).map(([k])=>k);
 console.log(f.length?'FAILED: '+f.join(', '):'ALL PASS',Object.keys(R).length+' checks');
})();
