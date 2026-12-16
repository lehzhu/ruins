// Run with a local story server and Playwright. Uses the same wrap mesh as play.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader']});
  try {
    const page=await browser.newPage();
    await page.goto(process.env.BASE_URL || 'http://localhost:8108/');
    const result=await page.evaluate(async()=>{
      const {enemy,poseEnemy,fallenEnemies}=await import('./js/story/actors.js');
      const camera=new THREE.PerspectiveCamera(80,1.5,.1,12);
      camera.position.set(0,1.6,0);
      const bodies=fallenEnemies(), actor=enemy('wrap');
      const hit={id:1,time:0,fatal:true,dx:0,dz:-1,region:'head',
        pose:{x:0,y:0,z:-3,yaw:0,kind:'wrap',scale:1}};
      const impacts=new Map([[1,hit]]);
      let poses=0;
      function frame(time,yaw,events=impacts) {
        const live=new Set();
        camera.rotation.y=yaw;
        bodies.update(camera,time,events,(key,e)=>{
          poses++;
          actor.position.copy(e);
          poseEnemy(actor,e,time,.016,0);
          return actor;
        },live);
        return live.has('e1');
      }
      const visibility=[frame(.2,0),frame(1.2,0),frame(2,0),frame(3,Math.PI),frame(4,0)];
      bodies.clear();
      visibility.push(frame(.1,Math.PI),frame(.3,0));
      bodies.clear();
      visibility.push(frame(.2,0),frame(6,0,new Map()),frame(7,Math.PI,new Map()),frame(8,0,new Map()));
      return {visibility,poses};
    });
    assert.deepEqual(result,{visibility:[true,true,true,false,false,false,false,true,true,false,false],poses:5});
    console.log('Visible bodies persist, offscreen bodies are removed and repeated snapshots do not recreate them.');
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
