// Audio level check: taps the game's master bus (pre-limiter) and final output (post-limiter) with a
// ScriptProcessor via the __scribble.audioDebug() hook, plays through the menu and several pages
// (summons, erase, failed word, page clear, page turn, pause) and logs peak / RMS per section in dBFS.
// Usage: node tests/audio-levels.js [pages e.g. 0,3,4] [bed]   ('bed' = only measure each page's music bed)
const { openPlayers } = require('../test/harness.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const only=(process.argv[2]||'0,3,4').split(',').map(Number);
const WORDS=[['giant ladder','bouncy crate','flaming torch'],['long bridge','dog','balloon'],['flying net','raccoon','tall lamp'],['electric battery','metal pipe','tire'],['fish','giant ladder','kite'],['glowing lantern','torch','crate'],['frozen boat','wooden raft','balloon']];
(async()=>{
 const { browser, pages, errors } = await openPlayers((__dirname + '/..'), 1, { topics: [], query:'mock=noroom,nodb&quality=low', viewport:{width:960,height:640} });
 const p=pages[0];const ev=(f,a)=>p.evaluate(f,a);
 const until=async(fn,ms,a)=>{const t=Date.now();while(Date.now()-t<ms){if(await ev(fn,a))return true;await sleep(60);}return false;};
 await sleep(1500);await ev(()=>localStorage.setItem('scribble.tut','1'));
 await p.click("#nick");await sleep(300); // first gesture on the cover starts the audio
 const ok=await ev(()=>{if(!window.__scribble.audio)return false;const d=window.__scribble.audioDebug();if(!d)return false;const ctx=d.ctx;
  const R=window.__AL={sec:'boot',data:{}};const mk=(node,key)=>{const sp=ctx.createScriptProcessor(2048,2,2);const z=ctx.createGain();z.gain.value=0;node.connect(sp);sp.connect(z);z.connect(ctx.destination);
   let win=0,wn=0;sp.onaudioprocess=e=>{const D=R.data[R.sec]||(R.data[R.sec]={});const o=D[key]||(D[key]={pk:0,ss:0,n:0,stMax:0,stMin:1,clip:0});
    for(let c=0;c<e.inputBuffer.numberOfChannels;c++){const a=e.inputBuffer.getChannelData(c);for(let i=0;i<a.length;i++){const v=Math.abs(a[i]);if(v>o.pk)o.pk=v;if(v>=.999)o.clip++;o.ss+=a[i]*a[i];o.n++;win+=a[i]*a[i];wn++;}}
    if(wn>=ctx.sampleRate*.4*2){const r=Math.sqrt(win/wn);if(r>o.stMax)o.stMax=r;if(r<o.stMin)o.stMin=r;win=0;wn=0;}};R[key]=sp;};
  mk(d.pre,'pre');mk(d.post,'out');return true;});
 if(!ok){console.log('no audio hook');await browser.close();return;}
 const sec=async(name,ms,fn)=>{await ev(n=>{window.__AL.sec=n;},name);if(fn)await fn();await sleep(ms);};
 await sec('menu (cover)',6000);
 await p.click('#bSolo');await sleep(400);
 for(const lv of only){
  if(await ev(()=>window.__scribble.curLv)!==lv){await sec(`p${lv} page turn`,0,()=>ev(i=>window.__scribble.loadPage(i),lv));await until(i=>window.__scribble.curLv===i,5000,lv);await sleep(3000);}
  await ev(()=>window.__scribble.hideIntro());
  await sec(`p${lv} music bed`,process.argv[3]==='bed'?9000:6000);if(process.argv[3]==='bed')continue;
  await sec(`p${lv} summons x3`,4500,()=>ev(ws=>{const s=window.__scribble;s.W.ink=99;s.W.im=99;const L=s.LV[s.curLv];const m=s.me;m.x=L.start[0];m.y=L.start[1];m.z=L.start[2];m.yaw=0;m.pitch=-.3;
   ws.forEach((w,i)=>setTimeout(()=>{const P=s.props(s.parseWord(w).t,s.parseWord(w).a);const pl=s.placement(P);s.request('s',w,Math.round((pl.x-2+i*2)*20),Math.round(pl.y*20),Math.round(pl.z*20),pl.r);},i*900));},WORDS[lv]));
  await sec(`p${lv} erase`,2500,async()=>{await ev(()=>{const m=window.__scribble.me;m.pitch=-.3;});await p.keyboard.press('KeyX');});
  await sec(`p${lv} failed word`,3000,async()=>{await p.keyboard.press('KeyT');await sleep(150);await p.keyboard.type('purple wibblefish');await p.keyboard.press('Enter');await sleep(300);await p.keyboard.press('Escape');});
  await sec(`p${lv} pause menu`,3000,()=>ev(()=>window.__scribble.openMenu()));await ev(()=>window.__scribble.closeMenu());
  await sec(`p${lv} page clear`,6500,()=>ev(()=>{const s=window.__scribble;if(!s.S.st)s.S.st=1;const st=s.LV[s.curLv].star;const m=s.me;m.x=st[0];m.y=st[1]-.9;m.z=st[2]+.2;m.vx=m.vy=m.vz=0;}));
 }
 const res=await ev(()=>{const db=v=>v>0?+(20*Math.log10(v)).toFixed(1):-120;const out={};for(const[k,D]of Object.entries(window.__AL.data)){out[k]={};for(const[t,o]of Object.entries(D))out[k][t]={peak:db(o.pk),rms:db(Math.sqrt(o.ss/Math.max(1,o.n))),st400max:db(o.stMax),st400min:o.stMin<1?db(o.stMin):null,clip:o.clip};}return out;});
 console.log('section'.padEnd(22),'| out peak  rms  stMax stMin clip | pre peak  rms');
 for(const[k,v]of Object.entries(res)){if(k==='boot')continue;const o=v.out||{},q=v.pre||{};console.log(k.padEnd(22),'|',String(o.peak).padStart(8),String(o.rms).padStart(6),String(o.st400max).padStart(6),String(o.st400min).padStart(6),String(o.clip).padStart(4),' |',String(q.peak).padStart(7),String(q.rms).padStart(6));}
 console.log('ERRORS',errors);await browser.close();
})();
