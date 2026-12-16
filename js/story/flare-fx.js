// Road flares for the Flare dose. The simulation only says who is burning
// and for how long. Everything here is derived from that and the clock, so
// every client draws the same flare for the same player.
import {flarePower} from './abilities.js';

const T=THREE;
// Every flare gets a stick, sparks, smoke and the lens glow. Only the
// nearest few get a real light, allocated once so shaders never recompile.
export const flareSlots=4, flareLights=2;
const sparks=30, puffs=12;
const tint=0xff3a12;

const vertex=`
  attribute vec4 trait;
  uniform float pixels;
  varying vec2 look;
  void main(){
    vec4 p=modelViewMatrix*vec4(position,1.);
    look=trait.yz;
    gl_PointSize=min(240.,trait.x*pixels/max(.05,-p.z));
    gl_Position=projectionMatrix*p;
  }`;
function cloud(count,fragment,extra){
  const geo=new T.BufferGeometry();
  const position=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const trait=new T.BufferAttribute(new Float32Array(count*4),4).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position',position);
  geo.setAttribute('trait',trait);
  const material=new T.ShaderMaterial({uniforms:{pixels:{value:600}},vertexShader:vertex,fragmentShader:fragment,
    transparent:true,toneMapped:false,...extra});
  const points=new T.Points(geo,material);
  points.frustumCulled=points.visible=false;
  points.renderOrder=51;
  return {points,position,trait,material,geo};
}

export function createFlares(scene){
  const lights=Array.from({length:flareLights},()=>{
    const light=new T.PointLight(tint,0,26,1.35);
    scene.add(light);
    return light;
  });
  const stick=new T.Mesh(new T.CylinderGeometry(.014,.014,.2,7).translate(0,-.1,0),
    new T.MeshBasicMaterial({color:0xb3261c}));
  const sticks=Array.from({length:flareSlots},()=>{
    const mesh=stick.clone();
    mesh.visible=false;
    scene.add(mesh);
    return mesh;
  });
  // Sparks write depth. The lens then finds them inside the flare's own
  // glow, even against an unlit corridor.
  const spark=cloud(flareSlots*sparks,`
    varying vec2 look;
    void main(){
      vec2 q=gl_PointCoord*2.-1.;
      float r=dot(q,q);
      if(r>1.)discard;
      gl_FragColor=vec4(mix(vec3(1.,.2,.03),vec3(1.,.86,.55),look.x)*look.y*(1.6-r),1.);
    }`,{blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor,
      blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor});
  // Smoke is premultiplied and leaves the buffer's alpha to the flamethrower.
  const smoke=cloud(flareSlots*puffs,`
    varying vec2 look;
    void main(){
      vec2 q=gl_PointCoord*2.-1.;
      float a=look.y*smoothstep(1.,.15,dot(q,q));
      gl_FragColor=vec4(mix(vec3(.95,.3,.12),vec3(.34,.3,.3),look.x)*a,a);
    }`,{depthWrite:false,blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,
      blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor});
  scene.add(spark.points,smoke.points);
  const flares=Array.from({length:flareSlots},()=>({position:new T.Vector3(),power:0}));
  const data={flares,count:0};
  const forward=new T.Vector3(), right=new T.Vector3(), up=new T.Vector3(), pos=new T.Vector3();
  const order=[];
  function update(players,viewer,camera,t,height){
    data.count=0;
    order.length=0;
    for(const p of players) if(flarePower(p)>0) order.push(p);
    // The local flare first, then the closest.
    const rank=p=>p.id===viewer?.id?-1:camera.position.distanceToSquared(p);
    order.sort((a,b)=>rank(a)-rank(b));
    let s=0, k=0;
    camera.updateMatrixWorld();
    for(const p of order.slice(0,flareSlots)){
      const local=p.id===viewer.id, i=data.count++, flare=flares[i];
      const phase=t+p.id*2.713;
      // Two incommensurate sines and a fast sputter read as burning magnesium.
      const flicker=.83+.09*Math.sin(phase*23.1)+.05*Math.sin(phase*57.7)+.03*Math.sin(phase*131);
      flare.power=flarePower(p)*flicker;
      if(local){
        // Held low and left, clear of the weapon and the centre of the sight.
        flare.position.set(-.31,-.2,-.62).applyMatrix4(camera.matrixWorld);
        forward.set(0,0,-1).transformDirection(camera.matrixWorld);
        right.set(1,0,0).transformDirection(camera.matrixWorld);
      } else {
        forward.set(-Math.sin(p.yaw),0,-Math.cos(p.yaw));
        right.set(Math.cos(p.yaw),0,-Math.sin(p.yaw));
        flare.position.set(p.x,p.y+1.52,p.z).addScaledVector(right,-.3).addScaledVector(forward,.34);
      }
      up.set(0,1,0).addScaledVector(forward,.45).addScaledVector(right,-.2).normalize();
      const mesh=sticks[i];
      mesh.visible=true;
      mesh.position.copy(flare.position);
      mesh.quaternion.setFromUnitVectors(T.Object3D.DefaultUp,up);
      for(let n=0;n<sparks;n++){
        const u=(phase*(1.1+.9*((n*7)%5)/5)+n*.618034)%1, a=n*2.399;
        const spread=.5+.5*Math.sin(n*12.9898);
        pos.copy(flare.position).addScaledVector(up,u*(.5+.45*spread))
          .addScaledVector(right,Math.cos(a)*u*.34*spread).addScaledVector(forward,Math.sin(a)*u*.34*spread);
        pos.y-=u*u*.62;
        spark.position.setXYZ(s,pos.x,pos.y,pos.z);
        spark.trait.setXYZW(s++,.014+.012*spread*(1-u),1-u,flare.power*(1-u*u),0);
      }
      for(let n=0;n<puffs;n++){
        const u=(phase*.42+n/puffs)%1, a=n*2.399+u*3;
        pos.copy(flare.position);
        pos.y+=.05+u*1.9;
        pos.x+=Math.sin(a)*u*.3;
        pos.z+=Math.cos(a)*u*.3;
        smoke.position.setXYZ(k,pos.x,pos.y,pos.z);
        smoke.trait.setXYZW(k++,.1+u*.62,Math.min(1,u*3),flare.power*.34*Math.sin(Math.PI*Math.min(1,u*1.05))**.7,0);
      }
    }
    for(let i=data.count;i<flareSlots;i++) sticks[i].visible=false;
    lights.forEach((light,i)=>{
      const flare=i<data.count && flares[i];
      light.intensity=flare?5.2*flare.power:0;
      // Raised a little so the hand does not shadow the whole floor in red.
      if(flare) light.position.copy(flare.position).y+=.22;
    });
    for(const [layer,used] of [[spark,s],[smoke,k]]){
      layer.points.visible=used>0;
      layer.geo.setDrawRange(0,used);
      if(!used) continue;
      layer.position.needsUpdate=layer.trait.needsUpdate=true;
      layer.material.uniforms.pixels.value=height/(2*Math.tan(T.MathUtils.degToRad(camera.fov*.5)));
    }
    return data;
  }
  return update;
}
