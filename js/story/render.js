import {beamPower} from './equipment.js';
import { maps } from './map.js';
import { createWorld } from './world.js';
import {splatter} from './splatter.js';
import { enemy, survivor, poseEnemy, fallenEnemies } from './actors.js';
import { createViewmodel } from './viewmodel.js';
import { activeFlame, createFlames } from './flame-fx.js';
import { createLens } from './lens.js';
import { createFlares } from './flare-fx.js';
import { flarePower } from './abilities.js';
import { props as weaponProps } from './weapon-data.js';

const T = THREE;
export const colors = [0xff6620,0x398dff,0xe23134,0xa759ee];
const box = new T.BoxGeometry();
function block(parent, material, size, position) {
  const mesh = new T.Mesh(box,material);
  mesh.scale.set(...size);
  mesh.position.set(...position);
  parent.add(mesh);
}
function props() {
  const shell = new T.MeshStandardMaterial({color:0x243232,metalness:.38,roughness:.45});
  const trim = new T.MeshStandardMaterial({color:0x66716f,metalness:.55,roughness:.32});
  const green = new T.MeshBasicMaterial({color:0x68ffe2,toneMapped:false});
  const panel = document.createElement('canvas');
  panel.width=512; panel.height=256;
  const g = panel.getContext('2d');
  g.fillStyle='#072027'; g.fillRect(0,0,512,256);
  g.textAlign='center'; g.fillStyle='#81ffe9'; g.font='bold 76px sans-serif';
  g.fillText('SUPPLIES',256,101);
  g.font='bold 35px monospace'; g.fillText('AMMO / AID / LIGHT',256,183);
  g.fillRect(35,215,442,6);
  const map = new T.CanvasTexture(panel);
  map.encoding=T.sRGBEncoding;
  const kiosk = new T.Group(), bank = new T.Group();
  block(kiosk,shell,[.86,1.84,.44],[0,.92,0]);
  block(kiosk,trim,[.96,.12,.52],[0,.06,0]);
  block(kiosk,green,[.92,.055,.49],[0,1.8,0]);
  for (const side of [-1,1]) {
    block(kiosk,new T.MeshBasicMaterial({map}),[.82,.41,.025],[0,1.46,.22*side]);
    block(kiosk,trim,[.76,.12,.17],[0,.95,.23*side]);
    block(kiosk,green,[.49,.018,.04],[0,.95,.31*side]);
    for (let i=0;i<5;i++) block(kiosk,trim,[.58,.016,.025],[0,.3+.048*i,side*.22]);
  }
  block(bank,shell,[.32,.49,.13],[0,0,0]);
  block(bank,green,[.32,.035,.135],[0,.18,0]);
  for (let i=0;i<4;i++) block(bank,green,[.16,.04,.14],[0,.07-.07*i,0]);
  const charge=new T.Group();
  charge.add(new T.Mesh(new T.IcosahedronGeometry(.092,1),shell));
  const band=new T.MeshBasicMaterial({color:0xff5631,toneMapped:false});
  for(const y of [-.035,.035]){
    const ring=new T.Mesh(new T.TorusGeometry(.085,.009,6,18),band);
    ring.rotation.x=Math.PI/2;
    ring.position.y=y;
    charge.add(ring);
  }
  return {bank,kiosk,charge};
}

export function createRenderer(canvas,onSound) {
  const renderer = new T.WebGLRenderer({canvas,antialias:true});
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(72,1,.03,160);
  scene.add(camera);
  const splash=splatter(scene);
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.5,1600/innerWidth));
    renderer.setSize(innerWidth,innerHeight,false);
    camera.aspect=innerWidth/innerHeight;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize',resize);
  resize();
  const view = createViewmodel(camera,name=>onSound(name));
  const expose = createLens(renderer);
  const flames=createFlames(scene,view.root);
  const flares=createFlares(scene);
  const size=new T.Vector2();
  const {bank,kiosk,charge} = props();
  // Thrown grenades use the same GLB as the one in the off hand, enlarged to read at range.
  let grenade=charge;
  new T.GLTFLoader().load(new URL('../../assets/story/weapons/'+weaponProps.grenade.file,import.meta.url).href,({scene})=>{
    scene.scale.setScalar(weaponProps.grenade.world);
    grenade=new T.Group().add(scene);
  });
  const ghost=new T.ShaderMaterial({
    transparent:true,depthWrite:true,
    vertexShader:`varying vec3 n,v;
      void main(){
        n=normalMatrix*normal;
        vec4 pos=modelViewMatrix*vec4(position,1.);
        v=-pos.xyz;
        gl_Position=projectionMatrix*pos;
      }`,
    fragmentShader:`varying vec3 n,v;
      void main(){
        float rim=pow(1.-max(0.,dot(normalize(n),normalize(v))),2.);
        gl_FragColor=vec4(mix(vec3(.13,.46,.55),vec3(.67,1.,1.),rim),.23+.76*rim);
      }`
  });
  const actors = new Map(), terminals = new T.Group();
  scene.add(terminals);
  let world, index, time=0, zoom=0;
  // Keep poses locally after the network impact window expires.
  const fallen=fallenEnemies();
  function load(i) {
    fallen.clear();
    index=i;
    world?.dispose();
    world=createWorld(renderer,scene,camera,onSound,i);
    actors.forEach(o=>scene.remove(o));
    actors.clear();
    terminals.clear();
    for (const s of maps[i].stations) {
      const o=kiosk.clone();
      o.position.copy(s);
      terminals.add(o);
    }
  }
  load(0);

  const poster = new T.Group(), wrap=enemy('wrap'), bowl=enemy('bowl');
  poster.add(wrap,bowl);
  const rim = new T.PointLight(0xff5034,2.3,5);
  scene.add(rim);
  scene.add(poster);
  function title(dt) {
    time+=dt;
    view.root.visible=false;
    flames([],null,camera,time);
    flares([],null,camera,time,1);
    const h=maps[0].home;
    camera.position.set(h.x,2.22,h.z);
    camera.rotation.set(-.07,h.yaw+.015*Math.sin(time*.25),0,'YXZ');
    const z=h.z+Math.min(1.36,.72*camera.aspect);
    wrap.position.set(h.x+2,1,z);
    wrap.rotation.y=-1.96;
    bowl.position.set(h.x+6,1,h.z+.25);
    bowl.rotation.y=-1.66;
    rim.position.set(h.x+2.9,2.7,z+.6);
    wrap.userData.animate(time*.34,.45);
    bowl.userData.animate(time,0);
    world.flash.target.position.set(3.5,-.25,-8);
    world.update(dt,time,[wrap.position,bowl.position]);
    renderer.render(scene,camera);
  }
  function updateEntities(state,dt,viewer) {
    const live = new Set();
    function pose(key, data, create, type) {
      live.add(key);
      let o=actors.get(key);
      const target=new T.Vector3(data.x,data.y,data.z);
      if (!o) {
        o=create();
        actors.set(key,o);
        scene.add(o);
        o.position.copy(target);
      }
      if (type==='grenade') {
        o.position.copy(target);
        o.rotation.set(data.fuse*9,data.fuse*5,.25);
        return;
      }
      if (type==='bank') {
        o.position.y=data.y+.46+Math.sin(time*3)*.05;
        o.rotation.y=time*2;
        return;
      }
      const u=o.userData;
      if (data.hp<u.hp) u.hurt=1;
      u.hp=data.hp;
      u.hurt=Math.max(0,(u.hurt||0)-dt*5);
      const speed=Math.min(1,o.position.distanceTo(target)*9);
      if (type==="enemy" && data.impact) o.position.copy(target);
      else o.position.lerp(target,1-Math.exp(-dt*32));
      if (type==='enemy') {
        poseEnemy(o,data,state.time,dt,speed);
      } else {
        const hidden=data.effect==='invisible';
        const weapon=data.effect==='frenzy'?null:data.weapon;
        const model=view.models[weapon];
        if(u.weapon!==weapon || (model && !u.prop && model.children.length)) {
          const arm=o.getObjectByName('arm1');
          if(u.prop) arm.remove(u.prop);
          u.weapon=weapon;
          u.prop=null;
          if(model?.children.length) {
            const prop=u.prop=model.clone();
            prop.position.add(new T.Vector3(-.14,-.095,.49));
            prop.rotation.y+=Math.PI;
            prop.visible=true;
            arm.add(prop);
            if(hidden && u.hidden) prop.traverse(m=>{
              if(m.isMesh) {m.original=m.material; m.material=ghost}
            });
          }
        }
        if(hidden!==!!u.hidden) {
          u.hidden=hidden;
          o.traverse(m=>{
            if(!m.isMesh) return;
            if(hidden) { m.original=m.material; m.material=ghost }
            else m.material=m.original;
          });
        }
        o.rotation.y=data.yaw+Math.PI;
        u.animate(time,speed,u.hurt,0);
      }
    }
    for (const p of state.players) if (p.hp && p!==viewer) pose('p'+p.id,p,()=>survivor(colors[p.id]),'player');
    splash(state);
    const impacts=new Map();
    for (const hit of state.impacts) impacts.set(hit.id,hit);
    fallen.update(camera,state.time,impacts,(key,e)=>{
      pose(key,e,()=>enemy(e.kind,e.boss),'enemy');
      return actors.get(key);
    },live);
    for (const e of state.enemies) pose('e'+e.id,{...e,impact:impacts.get(e.id)},()=>enemy(e.kind,e.boss),'enemy');
    for(const g of state.grenades) pose('g'+g.id,g,()=>grenade.clone(),'grenade');
    const meal=viewer.grabbed, elapsed=.62-viewer.cooldown;
    if(meal && viewer.effect==='frenzy' && elapsed<.40) {
      const key='e'+meal.id;
      pose(key,meal,()=>enemy(meal.kind), 'enemy');
      const o=actors.get(key), pull=T.MathUtils.smoothstep(elapsed,.09,.4);
      const toMouth=new T.Vector3(0,-1.37-.21*pull,-.73).applyQuaternion(camera.quaternion).add(camera.position);
      o.position.set(meal.x,meal.y,meal.z).lerp(toMouth,pull);
      o.rotation.z+=pull*.28;
    }
    for (const d of state.drops) pose('d'+d.id,d,()=>bank.clone(),'bank');
    for (const [key,o] of actors) if (!live.has(key)) {
      scene.remove(o);
      actors.delete(key);
    }
  }
  // Use travelled distance, not held keys, so the gait stops at walls
  // and follows the surviving teammate while spectating.
  let lastPose, phase=0, gait=0, sprint=0, bankAngle=0;
  function draw(state,dt,player,aim,feedback) {
    time+=dt;
    const reload=index!==state.map || state.time<lastPose?.time;
    const reset=!lastPose || lastPose.id!==player.id || reload;
    if (reload) load(state.map);
    poster.visible=false;
    view.root.visible=true;
    if(reset) {
      zoom=gait=sprint=bankAngle=phase=0;
      // The lens blacks out every surface beyond the beam. Cull those
      // surfaces before shading, especially the detailed food court props.
      camera.far=4.6;
      world.flash.angle=.68;
      world.flash.distance=5.4;
      world.flash.penumbra=.68;
      scene.background.setHex(0x010203);
    }
    const damp=(x,y,k)=>T.MathUtils.damp(x,y,k,dt);
    const distance=reset?0:Math.hypot(player.x-lastPose.x,player.z-lastPose.z);
    const elapsed=reset?0:state.time-lastPose.time;
    if (elapsed>0 || reset) {
      const speed=elapsed>0 ? distance/elapsed : 0;
      gait=damp(gait,Math.min(1,speed/4.6),16);
      sprint=damp(sprint,T.MathUtils.smoothstep(speed,5,7.6),11);
      const turn=reset?0:(aim.yaw-lastPose.yaw)/Math.max(.01,elapsed);
      bankAngle=damp(bankAngle,T.MathUtils.clamp(-turn*.027,-.19,.19),10);
      // Heel strikes coincide with the low points of the camera bounce.
      const step=Math.floor(phase/Math.PI+.5);
      phase+=Math.min(.8,distance)*(1.73-.35*sprint);
      if(player.hp && distance<2 && Math.floor(phase/Math.PI+.5)!==step)
        onSound?.('wet_step',null,.7+.3*sprint);
      lastPose={id:player.id,x:player.x,z:player.z,yaw:aim.yaw,time:state.time};
    }
    const frenzy=player.effect==='frenzy';
    const pulse=frenzy ? .76+.24*Math.cos(state.time*10) : 0;
    const ads=!frenzy && player.weapon!=='sword' && aim.zoom && !player.reload && !feedback.swing;
    zoom=damp(zoom,ads?1:0,19);
    const intensity=gait*(1-zoom);
    const cycle=Math.sin(phase), bounce=Math.cos(phase*2);
    const side=cycle*intensity*(.034+.057*sprint);
    const lift=bounce*intensity*(.036+.067*sprint);
    const roll=cycle*intensity*(.026+.058*sprint)+bankAngle*(1-zoom);
    camera.fov=86+6*sprint*(1-zoom)-40*zoom;
    const light=beamPower(player);
    const burning=state.players.some(p=>flarePower(p)>0);
    camera.far=frenzy?95:burning?30:state.bursts.length || state.players.some(activeFlame)?26:4.6*Math.max(1,light);
    camera.fov-=frenzy?7*Math.cos(state.time*10):0;
    camera.updateProjectionMatrix();
    camera.position.set(player.x+side*Math.cos(aim.yaw),player.y+1.62+lift,player.z-side*Math.sin(aim.yaw));
    camera.rotation.set(aim.pitch+lift*.27,aim.yaw,roll,'YXZ');
    world.flash.target.position.set(0,-.65+.56*zoom,-2.6);
    world.flash.distance=5.4*Math.max(1,light);
    world.flash.intensity=light*2.45;
    view(dt,player,gait,zoom,feedback.kick,feedback.swing,phase,sprint,feedback.slash,feedback.toss);
    updateEntities(state,dt,player);
    const streams=flames(state.players,player,camera,time);
    // Reuse the title light so firing never changes shader light counts.
    rim.intensity=0;
    if (streams.count) {
      const source=streams.streams[0];
      rim.position.lerpVectors(source.start,source.end,.41);
      rim.color.setHex(0xff882f);
      rim.distance=7.5;
      rim.intensity=4.4*source.power;
    }
    const lit=flares(state.players,player,camera,time,renderer.getDrawingBufferSize(size).y);
    world.update(dt,time,[...state.players,...state.enemies],state.guests);
    expose(scene,camera,dt,light,zoom,reset,state,pulse,streams,lit);
    return zoom;
  }
  return {draw,title,camera};
}
