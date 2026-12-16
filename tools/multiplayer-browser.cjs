// Two browsers against a running server: join a private room by code, leave,
// then find a public room in the list, join it and start the run.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader']});
  const errors=[];
  try {
    async function client(color) {
      const page=await b.newPage({viewport:{width:800,height:520}});
      page.setDefaultTimeout(90000);
      page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
      await page.goto(process.env.BASE_URL || 'http://localhost:8108/',{waitUntil:'networkidle'});
      assert.equal(await page.locator('.actions button:visible').count(),2);
      await page.click('#multi');
      await page.click('[aria-label='+color+']');
      return page;
    }
    const [host,guest]=await Promise.all([client('Red'),client('Blue')]);
    await guest.waitForSelector('#rooms li');

    await host.click('#private');
    await host.waitForFunction(()=>!document.querySelector('#room').hidden);
    const secret=await host.textContent('#pin');
    assert.match(await host.textContent('#roomLabel'),/PRIVATE/);
    assert.equal(await guest.locator('#rooms button',{hasText:secret}).count(),0);
    await guest.fill('#findCode',secret.toLowerCase());
    await guest.click('#find button');
    await guest.waitForFunction(()=>!document.querySelector('#room').hidden);
    assert.equal(await guest.textContent('#pin'),secret);
    assert.match(await host.textContent('#slots'),/Blue/);
    for (const page of [guest,host]) {
      await page.click('#room .back');
      await page.waitForSelector('#rooms li');
    }

    await host.click('#publish');
    await host.waitForFunction(()=>!document.querySelector('#room').hidden);
    const code=await host.textContent('#pin');
    assert.match(await host.textContent('#roomLabel'),/PUBLIC/);
    await host.waitForFunction(()=>/PING\s+\d+ MS/.test(document.querySelector('#ping').textContent));
    const row=guest.locator('#rooms button',{hasText:code});
    await row.waitFor();
    if (process.env.STILLS) await guest.screenshot({path:process.env.STILLS+'/multiplayer-rooms.png'});
    await row.click();
    await guest.waitForFunction(()=>!document.querySelector('#room').hidden);
    assert.equal(await guest.textContent('#pin'),code);
    assert.equal(await guest.isDisabled('#launch'),true);
    if (process.env.STILLS) await host.screenshot({path:process.env.STILLS+'/multiplayer-room.png'});
    await host.click('#launch');
    for (const page of [host,guest]) {
      await page.waitForFunction(()=>document.querySelector('#team').textContent.length);
      console.log(await page.textContent('#team'),await page.textContent('#round'));
    }
    assert.match(await host.textContent('#team'),/Blue/);
    assert.match(await guest.textContent('#team'),/Red/);
    assert.deepEqual(errors,[]);
    console.log('Private code join, leave, public list join and start passed');
  } finally { await b.close() }
})().catch(e=>{console.error(e);process.exitCode=1});
