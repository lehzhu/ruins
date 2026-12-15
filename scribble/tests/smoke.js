const { openPlayers } = require('../test/harness.js');
const OUT=(__dirname + '/shots/');require('fs').mkdirSync(__dirname + '/shots',{recursive:true});
(async()=>{
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query:'mock=noroom,nodb' });
 const p=pages[0];
 await p.waitForTimeout(2500);
 await p.screenshot({path:OUT+'cover.png'});
 await p.click('#bSolo');
 await p.waitForTimeout(1500);
 await p.screenshot({path:OUT+'play1.png'});
 // summon via notebook
 await p.keyboard.press('KeyT');
 await p.waitForTimeout(200);
 await p.keyboard.type('giant ladder');
 await p.waitForTimeout(400);
 await p.screenshot({path:OUT+'typing.png'});
 await p.keyboard.press('Enter');
 await p.waitForTimeout(1500);
 await p.screenshot({path:OUT+'ladder.png'});
 const st=await p.evaluate(()=>{const s=window.__scribble;return {n:s.W.bodies.size, ink:s.W.ink, b:[...s.W.bodies.values()].map(b=>[b.P.label,b.x.toFixed(2),b.y.toFixed(2),b.z.toFixed(2)])};});
 console.log(JSON.stringify(st));
 console.log('ERRORS',errors);
 await browser.close();
})();
