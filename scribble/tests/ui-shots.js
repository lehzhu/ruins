// Screenshots of menus and moments: pause, settings, journal, tutorial note, failed-word splat, erase mid rub-out.
const { openPlayers } = require('../test/harness.js');
const OUT=process.env.OUT||(__dirname + '/shots/');require('fs').mkdirSync(__dirname + '/shots',{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const W=+(process.argv[2]||1280),H=+(process.argv[3]||800);
(async()=>{
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query:'mock=noroom,nodb&quality=high'+(W<500?'&touch=1':''), viewport:{width:W,height:H} });
 const p=pages[0];const ev=(f,a)=>p.evaluate(f,a);await sleep(1500);
 await p.click('#bSolo');await sleep(1200);await ev(()=>window.__scribble.hideIntro());await sleep(600);
 await p.screenshot({path:`${OUT}ui_${W}_tutorial.png`});
 await ev(()=>{const s=window.__scribble;s.journal.n.push('ladder','crate','dog','boat','fish');s.journal.a.push('giant','bouncy');});
 await ev(()=>window.__scribble.openMenu());await sleep(400);await p.screenshot({path:`${OUT}ui_${W}_pause.png`});
 await p.click('.tabs button[data-tab="tabSet"]');await sleep(300);await p.screenshot({path:`${OUT}ui_${W}_settings.png`});
 await p.click('.tabs button[data-tab="tabJr"]');await sleep(300);await p.screenshot({path:`${OUT}ui_${W}_journal.png`});
 await ev(()=>window.__scribble.closeMenu());await sleep(200);
 await ev(()=>{const m=window.__scribble.me;m.x=0;m.z=2;m.yaw=0;m.pitch=-.3;});
 if(W<500){await p.click('#tWrite');}else await p.keyboard.press('KeyT');await sleep(200);await p.keyboard.type('purple wibblefish');await p.keyboard.press('Enter');await sleep(260);
 await p.screenshot({path:`${OUT}ui_${W}_splat.png`});
 await p.keyboard.press('Escape');await sleep(300);
 await ev(()=>{const s=window.__scribble;const P=s.props(s.parseWord('giant crate').t,s.parseWord('giant crate').a);const pl=s.placement(P);s.request('s','giant crate',Math.round(pl.x*20),Math.round(pl.y*20),Math.round(pl.z*20),pl.r);});
 await sleep(2500);
 await ev(()=>{window.__scribble.timeScale=.15;});await p.keyboard.press('KeyX');await sleep(700);
 await p.screenshot({path:`${OUT}ui_${W}_erase.png`});await ev(()=>{window.__scribble.timeScale=1;});
 console.log('ERRORS',errors);await browser.close();
})();
