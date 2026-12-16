import {gearArt} from './gear-art.js';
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

export function createViewmodel(camera) {
  const root=new T.Group(), rig = new T.Group();
  camera.add(root);
  root.scale.setScalar(.45);
  root.add(rig);
  const jacket = gloveAndSleeve(rig);
  const model = new T.Group();
  rig.add(model);
  const loader = new T.GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const swipe=swipeRig(loader,root);
  const select=gearArt(loader,rig,model), frenzy=frenzyRig(camera);
  const markers=new T.Group();
  rig.add(markers);
  loader.load(new URL('../../assets/props/sidearm.glb',import.meta.url).href, ({scene})=>{
    scene.rotation.y = PI/2;
    // Measure in local space before inheriting the moving camera's transform.
    const bounds = new T.Box3().setFromObject(scene);
    model.add(scene);
    const size = bounds.getSize(new T.Vector3());
    const scale = .248 / Math.max(size.x,size.y,size.z);
    model.scale.setScalar(scale);
    bounds.getCenter(model.position).multiplyScalar(-scale);
    model.position.add(new T.Vector3(0,.024,-.028));
    scene.traverse(part=>{
      if(!part.isMesh) return;
      const m = part.material;
      m.metalness = .53;
      m.emissiveMap = m.map;
      m.emissive.setRGB(.27,.33,.41);
    });
  });
  const dot=new T.SphereGeometry(.00125,16,10);
  for(const side of [-1,0,1]){
    const marker=new T.Mesh(dot,new T.MeshBasicMaterial({color:side?0x9de5d5:0xffbd38,toneMapped:false}));
    marker.position.set(.0027*side,side ? .094 : .098,side ? .084 : -.132);
    if (!side) marker.scale.setScalar(1.45);
    markers.add(marker);
  }

  const flash = new T.Sprite(new T.SpriteMaterial({
    map:flashTexture(), transparent:true, blending:T.AdditiveBlending, toneMapped:false, depthWrite:false
  }));
  flash.scale.set(.31,.31,1);
  flash.position.set(0,.076,-.166);
  flash.visible = false;
  rig.add(flash);
  const light = new T.PointLight(0xffc181,0,3.7,2);
  light.position.copy(flash.position);
  rig.add(light);

  let t = 0, id, lastWeapon, change=0;
  function update(dt,player,moving,zoom,kick,swing,travel,sprint,slash=0,toss=0) {
    if (id!==player.id) {
      id = player.id;
      jacket.color.setHex(colours[id]).convertSRGBToLinear();
      jacket.emissive.copy(jacket.color).multiplyScalar(.095);
    }
    frenzy(player,dt,jacket.color);
    root.visible=player.effect!=='frenzy';
    if (!root.visible) return;
    if(lastWeapon!==player.weapon) {
      change=lastWeapon?1:0;
      lastWeapon=player.weapon;
      select(lastWeapon);
    }
    change=Math.max(0,change-dt*4);
    const sword=player.weapon==='sword';
    markers.visible=!sword;
    kick*=sword?0:player.weapon==='smg' ? .54:player.weapon==='shotgun'?1.52:1;
    t += dt;
    swipe(swing,jacket.color);
    const sway = moving*(1-zoom)*(1+sprint);
    const reload = player.reload ? sin(PI*player.reload/gear[player.weapon].reload) : 0;
    const arc=sword ? sin(PI*slash)**2 : 0;
    const dip=sin(PI*change)+sin(PI*toss);
    const heavy=player.weapon==='shotgun';
    const lunge = sin(PI*swing);
    const hip = 1-zoom;
    const x = .172*hip + .013*cos(travel)*sway - .085*reload + .16*lunge;
    const y = -.098 - .084*hip + .0035*sin(t*2)*hip - .016*Math.abs(sin(travel))*sway - .09*reload + .025*kick -.26*lunge;
    const z = -.438 - .047*zoom + .052*kick + .07*reload - .174*lunge;
    rig.position.set(x-.31*arc,y-.19*dip+.16*arc,z+.07*arc);
    flash.position.z=heavy?-.42:player.weapon==='smg'?-.27:-.166;
    rig.rotation.set(.06*hip + .19*kick + .56*reload - .32*lunge,
      .136*hip + .27*reload, -.08*hip + .037*sway*sin(travel) + .83*reload-.42*lunge);
    rig.rotation.z+=arc*1.25-.62*dip;
    rig.rotation.y+=arc*.65;
    if(heavy) rig.rotation.x+=.085*kick;
    flash.visible=kick>(player.weapon==='smg' ? .26:.7);
    flash.material.rotation = t*56;
    light.intensity = .13 + Math.max(0,kick-.66)*5;
  }
  update.root = root;
  update.models = select.models;
  return update;
}
