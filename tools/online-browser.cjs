// Host a public online room, find it in a second browser's room list, join and start.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader']});
  const errors=[];
  try {
    async function client(color) {
      const page=await b.newPage({viewport:{width:1100,height:720}});
      page.setDefaultTimeout(90000);
      page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
      await page.goto(process.env.BASE_URL || 'http://localhost:8108/',{waitUntil:'networkidle'});
      await page.click('#online');
      await page.click('[aria-label='+color+']');
      return page;
    }
    const [host,guest]=await Promise.all([client('Red'),client('Blue')]);
    await guest.waitForSelector('#rooms li');
    await host.click('#publish');
    await host.waitForSelector('#pin');
    const code=await host.textContent('#pin');
    assert.match(await host.textContent('#roomLabel'),/PUBLIC/);
    await host.waitForFunction(()=>/PING\s+\d+ MS/.test(document.querySelector('#ping').textContent));
    const row=guest.locator('#rooms button',{hasText:code});
    await row.waitFor();
    if (process.env.STILLS) await guest.screenshot({path:process.env.STILLS+'/online-rooms.png'});
    await row.click();
    await guest.waitForFunction(()=>!document.querySelector('#room').hidden);
    assert.equal(await guest.textContent('#pin'),code);
    assert.equal(await guest.isDisabled('#launch'),true);
    if (process.env.STILLS) await host.screenshot({path:process.env.STILLS+'/online-room.png'});
    await host.click('#launch');
    for (const page of [host,guest]) {
      await page.waitForFunction(()=>document.querySelector('#team').textContent.length);
      console.log(await page.textContent('#team'),await page.textContent('#round'));
    }
    assert.match(await host.textContent('#team'),/Blue/);
    assert.match(await guest.textContent('#team'),/Red/);
    assert.deepEqual(errors,[]);
  } finally { await b.close() }
})().catch(e=>{console.error(e);process.exitCode=1});
