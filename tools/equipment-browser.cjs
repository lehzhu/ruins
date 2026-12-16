// Drive the real Story controls with a fixed clock and a funded test player.
// The test-only state hooks are injected in this browser context.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader']});
try{
 const p=await b.newPage({viewport:{width:1080,height:680}});
 const errors=[];
 p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
 p.on('console',m=>{if(m.type()==='error'){console.log(m.text().slice(-2200));errors.push(m.text())}});
 p.on('response',r=>{if(r.status()>=400)errors.push(r.url())});
 p.setDefaultTimeout(90000);
 await p.route('**/js/story/main.js',async route=>{
   const r=await route.fetch();
   await route.fulfill({response:r,body:(await r.text()).replaceAll('requestAnimationFrame(frame);','')+`
     let testNow=performance.now();
     window.tick=(n=1,ms=100)=>{for(let i=0;i<n;i++) frame(testNow+=ms);return state?.players[0]};
     window.test=()=>({p:state.players[0],state,maps,renderer});
   `});
 });
 await p.goto(process.env.BASE_URL || 'http://localhost:8108/',{waitUntil:'networkidle'});
 await p.waitForFunction(()=>typeof window.tick==="function");
 const snap=async name=>{if(process.env.STILLS) await p.screenshot({path:process.env.STILLS+'/fx-'+name+'.png'}); console.log(name)};
 const tick=(n=1,ms=100)=>p.evaluate(([n,m])=>tick(n,m),[n,ms]);
 const press=k=>p.keyboard.press(k);
 await tick();
 await p.click('#solo');
 await press('Space');
 await p.evaluate(()=>{const {p,state,maps}=test(),s=maps[0].stations[0];Object.assign(p,{...s,x:s.x+1,points:18000});state.enemies[0].speed=0});
 await tick();
 await press('x');
 await snap('shop');
 for(const key of ['smg','shotgun','flame','sword','damage','frenzy','grenade']) await p.click('[data-buy='+key+']');
 await press('x');
 await p.evaluate(()=>{const {p,maps}=test();Object.assign(p,maps[0].home)});
 await tick(3);
 await snap('sword');
 await press('5');
 assert.equal((await tick(3)).weapon,'flame');
 await press('f');
 await p.mouse.down();
 const lit=await tick(2);
 await p.mouse.up();
 assert.ok(!lit.light && lit.flameTime>0 && lit.ammo<60);
 assert.ok(await p.evaluate(()=>test().renderer.camera.far>7));
 await snap('flame');
 assert.equal((await tick(2)).flameTime,0);
 await press('f');
 await press('2');assert.equal((await tick(3)).weapon,'smg');await snap('smg');
 await p.mouse.wheel(0,100);
 await p.waitForTimeout(120);
 assert.equal((await tick(3)).weapon,'shotgun');await snap('shotgun');
 await p.keyboard.down('e');await tick(4);await snap('aim');await p.keyboard.up('e');
 await press('g');assert.equal((await tick(17)).grenades,2);
 assert.equal(await p.evaluate(()=>test().state.bursts.length),1);
 await snap('blast');
 await tick(6);await snap('smoke');
 await tick(11);
 assert.equal(await p.evaluate(()=>test().state.bursts.length),0);
 await press('q');assert.equal((await tick()).effect,'frenzy');await snap('frenzy');
 await p.evaluate(()=>{const {p,state}=test();Object.assign(state.enemies[0],{x:p.x+1.6,z:p.z});});
 await press('v');assert.ok((await tick()).grabbed);
 await tick(2);await snap('grab');
 await tick();await snap('bite');
 await tick(5);
 await p.evaluate(()=>{const {p,state}=test();Object.assign(state.enemies[0],{x:p.x+1.6,z:p.z})});
 await p.mouse.down();
 const afterClick=await tick(8);
 await p.mouse.up();
 assert.equal(afterClick.grabs,2);
 await p.evaluate(()=>{const {p,state}=test();p.effect=null;p.effectTime=0;state.players.push({...p,x:p.x+2,id:2,effect:'invisible',effectTime:10})});
 await tick(2);await snap('ghost');
 assert.deepEqual(errors,[]);
} finally {await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
