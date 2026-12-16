import {clear} from './nav.js';

// Burn envelope of the Flare dose, shared by the lights, lens and audio:
// it catches in a fifth of a second and gutters out over the last one.
export const flareSeconds=20;
export function flarePower(p) {
  if (!(p.hp>0) || p.effect!=='flare') return 0;
  return Math.max(0,Math.min(1,(flareSeconds-p.effectTime)*5,p.effectTime*1.2));
}

export function grab(p,state,random,floor,damage) {
  if (p.cooldown) return;
  p.cooldown=.62;
  p.grabs++;
  p.grabbed=null;
  let victim, best=Infinity;
  for (const e of state.enemies) {
    const d=Math.hypot(e.x-p.x,e.y-p.y,e.z-p.z);
    const forward=-(e.x-p.x)*Math.sin(p.yaw)-(e.z-p.z)*Math.cos(p.yaw);
    if (d>2.35 || forward<.64*d || !clear(floor,p,e,true)) continue;
    const cost=d+(d-forward)*3;
    if (cost<best) { best=cost; victim=e }
  }
  if (!victim) return;
  p.lastGain=0;
  // Preserve the eaten actor's pose during the first-person pull.
  if (!victim.boss) p.grabbed={...victim};
  damage(p,state,victim,victim.boss?'strike':'eat',victim.boss?6:victim.hp,random);
}

export function toss(p,state) {
  p.grenades--;
  p.tosses++;
  p.tossDelay=.55;
  const speed=4.25*Math.cos(p.pitch);
  state.grenades.push({
    id:p.id+'-'+p.tosses,owner:p.id,x:p.x,y:p.y+1.26,z:p.z,
    vx:-Math.sin(p.yaw)*speed,vz:-Math.cos(p.yaw)*speed,vy:1.75+3*Math.sin(p.pitch),fuse:1.2
  });
}

export function ordnance(state,dt,floor,random,damage) {
  state.bursts=state.bursts.filter(b=>state.time-b.time<2);
  for(let i=state.grenades.length-1;i>=0;i--) {
    const g=state.grenades[i];
    g.fuse=Math.max(0,g.fuse-dt);
    const x=g.x+dt*g.vx,z=g.z+dt*g.vz;
    const h=floor(x,z);
    if(h==null || h>g.y+.12) {
      g.vx*=-.24; g.vz*=-.24;
    } else { g.x=x; g.z=z }
    g.vy-=12*dt;
    g.y+=g.vy*dt;
    const ground=floor(g.x,g.z);
    if (g.y<=ground+.09) {
      g.y=ground+.09;
      g.vy=g.vy < -2 ? -g.vy*.2 : 0;
      g.vx*=.2; g.vz*=.2;
    }
    if (g.fuse>1e-8) continue;
    state.grenades.splice(i,1);
    const p=state.players.find(p=>p.id===g.owner);
    if (!p) continue;
    state.bursts.push({id:g.id,x:g.x,y:g.y,z:g.z,time:state.time});
    let count=0;
    for(const e of [...state.enemies]) {
      if(Math.hypot(g.x-e.x,g.y-e.y,g.z-e.z)>5 || !clear(floor,g,{...e,y:e.y+.8})) continue;
      if(!count++) p.lastGain=0;
      damage(p,state,e,'blast',e.boss?10:e.hp,random);
    }
  }
}
