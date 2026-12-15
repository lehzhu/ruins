const { openPlayers } = require('../test/harness.js');
const OUT=(__dirname + '/shots/');require('fs').mkdirSync(__dirname + '/shots',{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query:'mock=noroom,nodb' });
 const p=pages[0];await sleep(1500);await p.click('#bSolo');await sleep(500);
 const ev=(f,a)=>p.evaluate(f,a);
 const until=async(fn,ms)=>{const t=Date.now();while(Date.now()-t<ms){if(await ev(fn))return true;await sleep(60);}return false;};
 await ev(()=>window.__scribble.loadPage(6));await until(()=>window.__scribble.curLv===6,4000);await sleep(500);
 await ev(()=>{const m=window.__scribble.me;m.x=0;m.y=0;m.z=-1.2;m.yaw=0;m.pitch=-.3;});
 await p.keyboard.press('KeyT');await until(()=>document.activeElement.id==='wIn',2000);await p.keyboard.type('boat');await p.keyboard.press('Enter');
 await sleep(1500);
 const B=()=>ev(()=>[...window.__scribble.W.bodies.values()].map(b=>b.P.label+'@'+[b.x,b.y,b.z,b.y+b.he.y].map(v=>v.toFixed(2)).join(',')).join(' | ')+' me '+['x','y','z'].map(k=>window.__scribble.me[k].toFixed(2)).join(','));
 console.log('placed',await B());
 await ev(()=>{window.__tr=[];setInterval(()=>{const m=window.__scribble.me;if(window.__tr.length<80)window.__tr.push([m.x,m.y,m.z,m.vy,m.ground?1:0].map(v=>+(+v).toFixed(2)).join(','));},50);});await p.keyboard.down('KeyW');await until(()=>window.__scribble.me.z<-2.8&&window.__scribble.me.ground,3000);await p.keyboard.up('KeyW');
 console.log('aboard?',await B());console.log(await ev(()=>window.__tr.join(' / ')));
 for(let i=0;i<8;i++){await sleep(1000);console.log(i,await B());}
 await p.screenshot({path:OUT+'boat.png'});
 console.log(errors);await browser.close();
})();
