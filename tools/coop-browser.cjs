// Exercise two independent browser contexts against the LAN server.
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
      await page.click('#coop');
      await page.click('[aria-label='+color+']');
      return page;
    }
    const [host,guest]=await Promise.all([client('Red'),client('Blue')]);
    await host.click('#create');
    await host.waitForSelector('#pin');
    await guest.fill('#code',await host.textContent('#pin'));
    await guest.click('#join button');
    await guest.waitForSelector('#pin');
    assert.equal(await guest.isDisabled('#launch'),true);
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
