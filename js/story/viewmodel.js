import {solstice} from './flame-art.js';
import {gearArt} from './gear-art.js';
import {weapons,props,rig as rigData,idle,camera as cameraSpring} from './weapon-data.js';
import {sample,spring,stepSpring,assemble,createBrass} from './weapon-kit.js';
import {gear} from './equipment.js';
import {frenzyRig} from './frenzy.js';
// Camera-space rig. Keep the sleeve within the player's collision radius so a
// nearby wall can't cover the hand. The same sidearm asset is used in Ruins.
import { grain } from './actors.js';
const T = THREE;
const { cos, sin, PI } = Math;
const colours = [0xff6620,0x398dff,0xe23134,0xa759ee];

function flashTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.translate(64,64);
  const g = ctx.createRadialGradient(0,0,1,0,0,64);
  g.addColorStop(0,'#ffffea');
  g.addColorStop(.23,'#ffe36d');
  g.addColorStop(.64,'#ff5710ad');
  g.addColorStop(1,'#df220000');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i=0;i<28;i++) {
    const a = i*PI/14;
    const r = i%2 ? 9+7*cos(4*i) : 52+12*sin(5*i);
    ctx.lineTo(r*cos(a),r*sin(a));
  }
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = .45;
  ctx.fillRect(-64,-64,128,128);
  return new T.CanvasTexture(canvas);
}

function gloveAndSleeve(rig) {
  const glove = new T.MeshStandardMaterial({color:0x54463e,roughness:.63,emissive:0x191916});
  const pad = new T.MeshStandardMaterial({color:0x2b3943,roughness:.38,emissive:0x060b11});
  const jacket = new T.MeshStandardMaterial({roughness:.91});
  const trim = new T.MeshStandardMaterial({color:0x777761,emissive:0x21221e});
  for (const mat of [glove,pad,trim,jacket]) {
    mat.map = mat.bumpMap = grain;
    mat.bumpScale = .00022;
    mat.color.convertSRGBToLinear();
    mat.emissive.multiplyScalar(.23);
  }
  const pieces = new Map();
  function form(material,x,y,z,a,b,c,roll=0,tilt=0) {
    const shape = new T.SphereGeometry(1,32,20).scale(a,b,c).rotateZ(roll).rotateX(tilt).translate(x,y,z);
    if (!pieces.has(material)) pieces.set(material,[]);
    pieces.get(material).push(shape);
  }
  form(glove,.009,-.021,.061,.044,.066,.061,.17,.37);
  form(pad,.02,-.004,.092,.033,.038,.035,.14,.37);
  for(let i=0;i<4;i++){
    form(pad,.034+i*.001,.017-i*.017,.073,.013,.008,.027,.14,.28);
  }
  for(let i=0;i<16;i++){
    const a=i*.32;
    form(trim,.02+.033*cos(a),-.003+.034*sin(a),.115-.009*sin(a),.0012,.002,.0013,a);
  }
  form(glove,-.021,.011,.048,.016,.017,.051,-.29,-.21);
  form(pad,-.024,.02,.023,.015,.015,.024,-.21,-.11);
  for(let i=0;i<3;i++) {
    form(glove,-.004,-.014-i*.018,.023,.039,.012,.018,.024,.05);
    form(pad,-.023,-.017-i*.018,.018,.019,.011,.016);
  }
  for(let i=0;i<4;i++) {
    form(glove,.011,-.005-i*.009,.119,.03,.006,.012,-.38,.24);
  }
  form(jacket,.112,-.116,.243,.071,.071,.111,.23,.52);
  for(let i=0;i<5;i++){
    const r = .053+i*.005 + (i===3 ? .004 : 0);
    form(i===0 ? pad : i===3 ? trim : jacket,.03+i*.018,-.043-i*.011,.109+i*.021,r,r,.033,-.22,.67+.08*cos(i));
  }
  for(const [mat,parts] of pieces) {
    const g = T.BufferGeometryUtils.mergeBufferGeometries(parts);
    rig.add(new T.Mesh(g.translate(0,.022,-.016),mat));
  }
  return jacket;
}

function swipeRig(loader,root) {
  const hand=new T.Group();
  root.add(hand);
  const jacket=gloveAndSleeve(hand);
  hand.scale.x=-1;
  const blade=new T.Group();
  hand.add(blade);
  loader.load(new URL('../../assets/props/fish_knife.glb',import.meta.url).href,({scene})=>{
    const bounds=new T.Box3().setFromObject(scene);
    const size=.36/bounds.getSize(new T.Vector3()).y;
    bounds.getCenter(scene.position).multiplyScalar(-size);
    scene.scale.setScalar(size);
    scene.traverse(o=>{
      if(!o.isMesh) return;
      o.material.emissiveMap=o.material.map;
      o.material.emissive.setRGB(.58,.78,.98);
      o.material.metalness=.4;
      o.material.roughness=.23;
    });
    blade.position.set(-.003,.083,.032);
    blade.add(scene);
  });
  // A short draw, a fast arc across the centre, a catch and a longer recovery.
  const smooth=T.MathUtils.smoothstep;
  return (swing,color)=>{
    hand.visible=swing>0;
    if (!hand.visible) return;
    jacket.color.copy(color);
    jacket.emissive.copy(color).multiplyScalar(.16);
    const t=1-swing, draw=smooth(t,0,.17), cut=smooth(t,.14,.42), recover=smooth(t,.49,1);
    const extension=draw*(1-recover);
    hand.position.set(-.38+.56*cut-.48*recover,-.5+.39*extension-.07*cut,-.40-.14*extension);
    hand.rotation.set(-.42+.38*cut,-.28,.16+.98*draw-1.32*cut+.95*recover,'YXZ');
  };
}


const zero6=[0,0,0,0,0,0];
export function createViewmodel(camera,onCue=()=>{}) {
  const root=new T.Group(), rig = new T.Group();
  camera.add(root);
  root.scale.setScalar(rigData.scale);
  root.add(rig);
  // Firing hand, off hand and gun share the rig, so the hands stay glued to
  // the weapon through recoil and reload offsets.
  const hand=new T.Group(), off=new T.Group(), wrist=new T.Group(), offGlove=new T.Group(), carried=new T.Group();
  rig.add(hand,off);
  const jacket = gloveAndSleeve(hand);
  const offJacket = gloveAndSleeve(offGlove);
  offGlove.scale.x=-1;
  offGlove.position.z=-.03;
  // The wrist turns the glove. Carried props keep the gun's axes so a magazine
  // stays lined up with its well whatever the arm does.
  wrist.add(offGlove);
  off.add(wrist,carried);
  const loader = new T.GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const swipe=swipeRig(loader,root);
  const select=gearArt(loader,rig), frenzy=frenzyRig(camera);
  select.models.flame=solstice();
  rig.add(select.models.flame);
  const brass=createBrass(root);
  const grenade=new T.Group();
  grenade.scale.setScalar(props.grenade.scale);
  grenade.position.y=.05;
  grenade.visible=false;
  off.add(grenade);
  loader.load(new URL('../../assets/story/weapons/'+props.grenade.file,import.meta.url).href,({scene})=>grenade.add(scene));

  const flash = new T.Sprite(new T.SpriteMaterial({
    map:flashTexture(), transparent:true, blending:T.AdditiveBlending, toneMapped:false, depthWrite:false
  }));
  flash.visible = false;
  rig.add(flash);
  const light = new T.PointLight(0xffc181,0,3.7,2);
  rig.add(light);
  // A faint key from above the bore gives the steel something to reflect.
  const key = new T.PointLight(0xbfd4ee,1.1,.7,2);
  key.position.set(-.2,.36,-.3);
  root.add(key);

  const gun={z:spring(1,1),y:spring(1,1),pitch:spring(1,1),yaw:spring(1,1),roll:spring(1,1)};
  const cam={pitch:spring(cameraSpring.k,cameraSpring.c),yaw:spring(cameraSpring.k,cameraSpring.c),roll:spring(cameraSpring.k,cameraSpring.c)};
  const lag={yaw:spring(idle.lag.k,idle.lag.c),pitch:spring(idle.lag.k,idle.lag.c)};
  const offPose=[...rigData.stowed], g=[], c=[], o=[], one=[], from=new T.Vector3(), velocity=new T.Vector3(), spinV=new T.Vector3();
  let t = 0, id, lastWeapon, change=0, def=weapons.sidearm, shots=0, shotClock=9, locked=false;
  let timeline=null, timelineTime=0, lastReload=0, lastYaw=0, lastPitch=0, heldFor, slashClock=9, tossClock=9, lastSlash=0, lastToss=0;

  function impulse(kick={},scale=1) {
    for(const axis in kick) if(gun[axis]) gun[axis].v+=kick[axis]*scale;
  }
  function cue([,name,extra]) {
    if(name==='eject') {
      const b=def.model.brass, mesh=select.props[lastWeapon]?.brass;
      if(!b || !mesh) return;
      const m=def.model;
      from.set(...m.eject).multiplyScalar(m.scale).add(new T.Vector3(...m.at));
      rig.updateMatrix();
      from.applyMatrix4(rig.matrix);
      const r=()=>.8+.4*Math.random();
      velocity.set(b.velocity[0]*r(),b.velocity[1]*r(),b.velocity[2]*r());
      spinV.set(b.spin[0]*r(),b.spin[1]*r(),b.spin[2]*r());
      brass.eject(mesh,from,velocity,spinV,m.scale);
      if(b.land) setTimeout(()=>onCue(b.land),b.delay*1000*(.85+.3*Math.random()));
    } else if(name) onCue(name);
    if(extra?.nudge) { cam.pitch.v+=extra.nudge[0]*cameraSpring.gain; cam.yaw.v+=extra.nudge[1]*cameraSpring.gain; cam.roll.v+=extra.nudge[2]*cameraSpring.gain }
    if(extra?.kick) impulse(extra.kick);
  }
  function play(line,from,to) {
    for(const k of line.cues||[]) if(k[0]>=from && k[0]<to) cue(k);
  }
  function equip(weapon,player) {
    lastWeapon=weapon;
    def=weapons[weapon];
    select(weapon);
    for(const axis in gun) {
      const r=def.recoil?.[axis] || {k:300,c:20};
      Object.assign(gun[axis],{k:r.k,c:r.c,x:0,v:0});
    }
    hand.position.set(...def.view.hand);
    shots=player.shots;
    shotClock=9;
    timeline=null;
    lastReload=player.reload;
    locked=!!def.lockOpen && !player.ammo && !!gear[weapon].mag;
    const m=def.model;
    if(m.muzzle) {
      flash.position.set(...m.muzzle).multiplyScalar(m.scale).add(new T.Vector3(...m.at));
      flash.position.z-=.05;
      flash.scale.set(def.view.flash,def.view.flash,1);
      light.position.copy(flash.position);
    }
  }

  function update(dt,player,moving,zoom,kick,swing,travel,sprint,slash=0,toss=0) {
    if (id!==player.id) {
      id = player.id;
      jacket.color.setHex(colours[id]).convertSRGBToLinear();
      jacket.emissive.copy(jacket.color).multiplyScalar(.095);
      offJacket.color.copy(jacket.color);
      offJacket.emissive.copy(jacket.emissive);
      lastWeapon=null;
    }
    frenzy(player,dt,jacket.color);
    root.visible=player.effect!=='frenzy';
    if (!root.visible) return;
    if(lastWeapon!==player.weapon) {
      change=lastWeapon?1:0;
      equip(player.weapon,player);
    }
    change=Math.max(0,change-dt*4);
    t += dt;
    swipe(swing,jacket.color);

    // ---- events from the replicated player state ----
    if(player.shots>shots) {
      shotClock=0;
      const r=def.recoil, aimed=1-(1-(r?.ads??1))*zoom;
      if(r) {
        for(const axis in gun) {
          const hit=r[axis]?.hit||0;
          gun[axis].v+=hit*aimed*(r[axis].random ? Math.random()*2-1 : .85+.3*Math.random());
        }
        cam.pitch.v+=r.camera[0]*cameraSpring.gain*aimed;
        cam.yaw.v+=r.camera[1]*cameraSpring.gain*(Math.random()*2-1);
        cam.roll.v+=r.camera[2]*cameraSpring.gain*(Math.random()*2-1);
      }
      locked=!!def.lockOpen && !player.ammo;
      if(def.fire) play(def.fire,0,1e-9);
    }
    shots=player.shots;
    if(player.ammo) locked=false;
    const values={...def.idleParts};
    if(locked) Object.assign(values,def.lockOpen);
    for(let k=0;k<6;k++) g[k]=c[k]=0;
    let offTarget=def.view.rest, offRate=13, held=0, riding=true;

    // ---- fire cycle: slide, bolt or pump ----
    const fire=def.fire;
    if(fire && shotClock<fire.duration) {
      const before=shotClock;
      shotClock+=dt;
      play(fire,Math.max(before,1e-9),shotClock);
      for(const [name,track] of Object.entries(fire.tracks)) {
        if(name==='gun') sample(track,shotClock,c);
        else if(name==='off') { offTarget=sample(track,shotClock,o); offRate=1e4; riding=false }
        else values[name]=Math.max(locked && def.lockOpen[name] || 0,sample(track,shotClock,one)[0]);
      }
    } else shotClock=9;

    // ---- reload timeline, clocked by the simulation's own countdown ----
    if(player.reload>0 && def.reload) {
      if(!timeline || player.reload>lastReload+1e-6) {
        const item=gear[player.weapon];
        timeline=assemble(def.reload,Math.min(item.mag-player.ammo,player.reserve),!player.ammo);
        timelineTime=0;
      }
      const now=Math.max(timelineTime,timeline.duration-player.reload);
      play(timeline,timelineTime,now);
      timelineTime=now;
      for(const [name,track] of Object.entries(timeline.tracks)) {
        if(name==='gun') sample(track,now,g);
        else if(name==='off') { offTarget=sample(track,now,o); offRate=1e4; riding=false }
        else if(name==='held') held=sample(track,now,one)[0];
        else values[name]=sample(track,now,one)[0];
      }
      shotClock=9;
    } else if(timeline) {
      // Fire any cue that the last coarse tick stepped over.
      play(timeline,timelineTime,timeline.duration+1);
      timeline=null;
    }
    lastReload=player.reload;

    // ---- blade and grenade: short timelines started by the sim's counters ----
    if(slash>lastSlash) slashClock=0;
    if(toss>lastToss) tossClock=0;
    lastSlash=slash; lastToss=toss;
    const cut=def.slash, lob=props.grenade.toss;
    if(cut && slashClock<cut.duration) {
      play(cut,slashClock,slashClock+dt);
      slashClock+=dt;
      sample(cut.tracks.gun,slashClock,c);
    }
    grenade.visible=false;
    if(tossClock<lob.duration) {
      play(lob,tossClock,tossClock+dt);
      tossClock+=dt;
      offTarget=sample(lob.tracks.off,tossClock,o); offRate=1e4; riding=false;
      grenade.visible=tossClock<lob.release;
    }

    // ---- moving parts ----
    const model=select.models[player.weapon];
    if(player.weapon==='flame') values.time=t;
    model.userData.pose?.(values);
    const magazine=def.model.parts?.mag && model.getObjectByName(def.model.parts.mag.node);
    if(magazine) magazine.visible=!values.magOut;
    const prop=select.props[player.weapon]?.held;
    if(prop && heldFor!==prop) {
      carried.clear();
      const copy=prop.clone();
      copy.position.set(...def.model.held.at);
      copy.scale.setScalar(def.model.scale);
      if(def.model.held.rot) copy.rotation.set(...def.model.held.rot);
      carried.add(copy);
      heldFor=prop;
    }
    carried.visible=held>.5 && heldFor===prop && !!prop;

    // ---- springs: recoil, camera nudge, and the gun trailing the view ----
    for(const axis in gun) stepSpring(gun[axis],dt);
    for(const axis in cam) stepSpring(cam[axis],dt);
    const yawStep=Math.atan2(Math.sin(camera.rotation.y-lastYaw),Math.cos(camera.rotation.y-lastYaw)), pitchStep=camera.rotation.x-lastPitch;
    lastYaw=camera.rotation.y; lastPitch=camera.rotation.x;
    if(Math.abs(yawStep)<.5) { lag.yaw.v+=yawStep*idle.lag.k*idle.lag.yaw; lag.pitch.v+=pitchStep*idle.lag.k*idle.lag.pitch }
    stepSpring(lag.yaw,dt); stepSpring(lag.pitch,dt);
    const limit=idle.lag.limit, lagYaw=T.MathUtils.clamp(lag.yaw.x,-limit,limit), lagPitch=T.MathUtils.clamp(lag.pitch.x,-limit,limit);
    camera.rotation.x+=cam.pitch.x;
    camera.rotation.y+=cam.yaw.x;
    camera.rotation.z+=cam.roll.x;

    // ---- pose ----
    const sway = moving*(1-zoom)*(1+sprint);
    const dip=sin(PI*change)+.45*sin(PI*toss);
    const lunge = sin(PI*swing);
    const hip = 1-zoom, view=def.view;
    const mix=k=>view.hip[k]*hip+view.ads[k]*zoom+g[k]+c[k];
    const breath=idle.breath[0]*hip, rate=idle.breath[1];
    const x = .172*hip + .013*cos(travel)*sway + .16*lunge + mix(0) + breath*.6*sin(t*rate*.5) - lagYaw*.5*hip;
    const y = -.098 - .084*hip + breath*sin(t*rate) - .016*Math.abs(sin(travel))*sway -.26*lunge + mix(1) + gun.y.x*.1 + lagPitch*.4*hip;
    const z = -.438 - .047*zoom - .174*lunge + mix(2) + gun.z.x*.1;
    rig.position.set(x,y-.19*dip,z);
    rig.rotation.set(.06*hip - .32*lunge + mix(3) + gun.pitch.x*.1 + breath*1.4*cos(t*rate) - lagPitch*.6*hip,
      .136*hip + mix(4) + gun.yaw.x*.1 + lagYaw*hip, -.08*hip + .037*sway*sin(travel) -.42*lunge + mix(5) + gun.roll.x*.1 + lagYaw*.7*hip);
    rig.rotation.z-=.62*dip;

    // ---- off hand ----
    const ride=def.view.ride;
    if(ride && riding && offTarget) {
      // The support hand stays on the fore-end through the pump stroke.
      const d=(values[ride.part]||0)*ride.travel;
      offTarget=offTarget.map((value,k)=>k<3 ? value+ride.axis[k]*d : value);
      if(d) offRate=1e4;
    }
    if(!offTarget || swing>0 || change>0) { offTarget=rigData.stowed; if(offRate<1e4) offRate=18 }
    const blend=1-Math.exp(-dt*offRate);
    for(let k=0;k<6;k++) offPose[k]+=(offTarget[k]-offPose[k])*blend;
    off.position.set(offPose[0],offPose[1],offPose[2]);
    wrist.rotation.set(offPose[3],offPose[4],offPose[5]);
    off.visible=offPose[1]>rigData.stowed[1]+.02;

    brass.update(dt);
    flash.visible=player.weapon!=='flame' && shotClock<.045 && !!def.fire;
    flash.material.rotation = t*56;
    light.intensity = .13 + (shotClock<.07 ? 4*(1-shotClock/.07) : 0);
    if(player.weapon==='flame') light.intensity=.21+1.4*(values.pulse||0);
    void kick;
  }
  update.root = root;
  update.models = select.models;
  return update;
}
