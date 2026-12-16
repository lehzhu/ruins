// Run with Playwright installed against a running local story server.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.BASE_URL || 'http://localhost:8108/';
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader']});
  try {
    const errors=[];
    const page=await browser.newPage({viewport:{width:1280,height:720}});
    page.setDefaultTimeout(90000);
    page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
    page.on('console',msg=>{
      if (msg.type()!=='error') return;
      console.error(msg.text().slice(0,400));
      // Three reports failed shader compilation to the console, without a page error.
      if (/WebGLProgram|Shader Error/i.test(msg.text())) errors.push(msg.text());
    });
    const capture=async name=>{
      if (process.env.STILLS) await page.screenshot({path:process.env.STILLS+'/'+name+'.jpg',quality:94});
    };
    await page.goto(base,{waitUntil:'networkidle',timeout:90000});
    await capture('title');
    await page.click('[aria-label=Purple]');
    await page.click('#solo');
    await page.waitForFunction(()=>document.querySelector('#film video').currentTime>.1);
    await page.keyboard.press('f');
    await page.evaluate(()=>{document.querySelector('#film video').currentTime=15});
    await page.waitForFunction(()=>document.querySelector('#film video').currentTime>15.2 &&
      document.querySelector('#transmission').textContent.includes('Shawarma Virus'));
    await capture('opening');
    assert.equal(await page.isVisible('#hud'),false);
    assert.equal(await page.textContent('#timer'),'00:00:00');
    await page.keyboard.press('Space');
    await page.waitForFunction(()=>document.querySelector('#ammo').textContent==='15 / 90');
    assert.equal(await page.isVisible('#opening'),false);
    assert.equal(await page.evaluate(()=>document.querySelector('#film video').paused),true);
    assert.match(await page.textContent('#battery'),/ON/);
    await capture('play');
    await page.mouse.click(640,360);
    await page.waitForFunction(()=>document.querySelector('#ammo').textContent==='14 / 90');
    await page.keyboard.down('e');
    await page.waitForSelector('#cross',{state:'hidden'});
    assert.equal(await page.isVisible('#shop'),false);
    await page.mouse.down({button:'right'});
    await page.keyboard.up('e');
    assert.equal(await page.isVisible('#cross'),false);
    await page.mouse.up({button:'right'});
    await page.waitForSelector('#cross:visible');
    await page.mouse.down({button:'right'});
    await page.waitForSelector('#cross',{state:'hidden'});
    await page.mouse.up({button:'right'});
    await page.waitForSelector('#cross:visible');
    await page.keyboard.press('v');
    await page.waitForSelector('#cross',{state:'hidden'});
    await page.waitForSelector('#cross:visible');
    await page.keyboard.press('f');
    await page.waitForFunction(()=>document.querySelector('#battery').textContent.includes('OFF'));
    await capture('off');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#help:visible');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#hud:visible');
    // The async release of the previous lock must not reopen the menu.
    await page.evaluate(()=>document.dispatchEvent(new Event('pointerlockchange')));
    assert.equal(await page.isVisible('#help'),false);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#help:visible');
    await page.click('#resume');
    await page.keyboard.press('r');
    await page.waitForFunction(()=>document.querySelector('#ammo').textContent==='15 / 89',null,{timeout:90000});
    // Some browsers consume Escape and report only the lost mouse lock.
    // Simulate this sequence even in headless browsers without capture.
    await page.evaluate(()=>{
      let target=document.querySelector('#view');
      Object.defineProperty(document,'pointerLockElement',{configurable:true,get:()=>target});
      document.dispatchEvent(new Event('pointerlockchange'));
      target=null;
      document.dispatchEvent(new Event('pointerlockchange'));
      delete document.pointerLockElement;
    });
    await page.waitForSelector('#help:visible');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#hud:visible');
    assert.deepEqual(errors,[]);
    console.log('Title, colour, fire, both aim controls, melee, light, Esc toggle and reload passed');
  } finally { await browser.close() }
})().catch(e=>{console.error(e);process.exitCode=1});
