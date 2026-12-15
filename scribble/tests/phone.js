const { openPlayers } = require('../test/harness.js');
const OUT=(__dirname + '/shots/');require('fs').mkdirSync(__dirname + '/shots',{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query:'mock=noroom,nodb&touch=1', viewport:{width:390,height:844} });
 const p=pages[0];await sleep(1800);
 await p.screenshot({path:OUT+'ph_cover.png'});
 await p.click('#bSolo');await sleep(1200);
 await p.screenshot({path:OUT+'ph_play.png'});
 await p.click('#tWrite');await sleep(300);
 await p.click('#chips button:not(.adj)');await sleep(200);
 await p.screenshot({path:OUT+'ph_write.png'});
 await p.click('#tWrite');await sleep(1200);
 console.log('bodies',await p.evaluate(()=>[...window.__scribble.W.bodies.values()].map(b=>b.P.label)));
 // joystick drag via mouse emulated touch is not available; move via touch events
 const box=await p.$eval('#joy',e=>{const r=e.getBoundingClientRect();return[r.left+r.width/2,r.top+r.height/2];});
 await p.evaluate(([x,y])=>{const el=document.getElementById('joy');const mk=(type,yy)=>{const t=new Touch({identifier:1,target:el,clientX:x,clientY:yy});el.dispatchEvent(new TouchEvent(type,{touches:[t],changedTouches:[t],bubbles:true,cancelable:true}));};mk('touchstart',y);mk('touchmove',y-60);},box);
 const z0=await p.evaluate(()=>window.__scribble.me.z);await sleep(1500);const z1=await p.evaluate(()=>window.__scribble.me.z);
 console.log('joystick moved forward',z0,'->',z1);
 await p.evaluate(()=>{const el=document.getElementById('joy');const t=new Touch({identifier:1,target:el,clientX:0,clientY:0});el.dispatchEvent(new TouchEvent('touchend',{touches:[],changedTouches:[t],bubbles:true}));});
 await p.screenshot({path:OUT+'ph_after.png'});
 console.log('ERRORS',errors);await browser.close();
})();
