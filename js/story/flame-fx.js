// The gameplay simulation supplies the unobstructed length. All flamelets,
// sparks and light spill use that same segment, including for observers.
const T=THREE;
const slots=4, tongues=62, sparks=37, count=tongues+sparks;
const capacity=count*slots;
export const activeFlame=p=>p.hp>0 && p.weapon==='flame' && p.flameTime>0 && p.flameReach>0;

function turbulence(){
  const n=128, pixels=new Uint8Array(n*n);
  let seed=337;
  for(let cells=4;cells<=n;cells*=2){
    const grid=new Float32Array(cells*cells);
    for(let i=0;i<grid.length;i++){
      seed=seed*16807%2147483647;
      grid[i]=seed/2147483647;
    }
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const u=x*cells/n,v=y*cells/n,i=u|0,j=v|0,k=(i+1)%cells;
      const a=j*cells,b=(j+1)%cells*cells;
      const s=u-i,t=v-j;
      pixels[y*n+x]+=Math.pow(4/cells,.5)*84*((1-t)*((1-s)*grid[a+i]+s*grid[a+k])+t*((1-s)*grid[b+i]+s*grid[b+k]));
    }
  }
  const tex=new T.DataTexture(pixels,n,n,T.LuminanceFormat);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.magFilter=tex.minFilter=T.LinearFilter;
  tex.needsUpdate=true;
  return tex;
}

export function createFlames(scene,root){
  const streams=Array.from({length:slots},()=>({start:new T.Vector3(),end:new T.Vector3(),power:0}));
  const data={streams,count:0};
  const geo=new T.InstancedBufferGeometry(),quad=new T.PlaneGeometry(1,1);
  geo.index=quad.index;
  geo.setAttribute('position',quad.attributes.position);
  const centres=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage);
  const traits=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('centre',centres);
  geo.setAttribute('trait',traits);
  const material=new T.ShaderMaterial({
    uniforms:{curl:{value:turbulence()},seconds:{value:0}},
    transparent:true,depthWrite:false,toneMapped:false,
    // Preserve the depth of the room. Alpha records where the additive
    // light actually passed the depth test for the final lens composite.
    blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor,
    vertexShader:`
      attribute vec3 centre;
      attribute vec4 trait;
      varying vec2 q;
      varying vec3 energy;
      void main(){
        vec4 p=modelViewMatrix*vec4(centre,1.);
        float a=trait.z;
        q=position.xy*2.;
        vec2 offset=position.xy*vec2(1.,trait.x<0.?3.9:1.28);
        p.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*offset*abs(trait.x);
        energy=vec3(trait.x,trait.y,trait.w);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec2 q;
      varying vec3 energy;
      uniform sampler2D curl;
      uniform float seconds;
      void main(){
        float r=dot(q,q);
        if(r>1.)discard;
        if(energy.x<0.){
          float spark=(1.-r)*energy.z;
          gl_FragColor=vec4(vec3(1.,.54,.09)*spark,spark);
          return;
        }
        vec2 uv=q*vec2(.34,.26)+vec2(energy.y*3.,-seconds*.8);
        float n=texture2D(curl,uv).r;
        float detail=texture2D(curl,uv*2.72+vec2(n,seconds*.52)).r;
        float heat=(1.-r)*(.12+n*.96+detail*.72);
        float mask=smoothstep(.48,.95,heat);
        float bright=smoothstep(.7,1.18,heat)*(1.-energy.y*.77);
        vec3 tint=mix(vec3(1.,.091,.003),vec3(1.,.59,.055),bright);
        float alpha=energy.z*(.073*(1.-r)+mask);
        gl_FragColor=vec4(tint*alpha,alpha*1.8);
      }`
  });
  const plume=new T.Mesh(geo,material);
  plume.visible=plume.frustumCulled=false;
  plume.renderOrder=50;
  scene.add(plume);
  // The rig's flash anchor follows the same recoil, gait and zoom offsets.
  const anchor=root.getObjectByProperty('isSprite',true);
  const pos=new T.Vector3(),right=new T.Vector3(),forward=new T.Vector3();
  function update(players,viewer,camera,t){
    data.count=0;
    let used=0;
    // Prioritize the local light when several streams share one scene.
    for(let j=-1;j<players.length;j++){
      const p=j<0?viewer:players[j];
      if(!p || (j>=0 && p.id===viewer.id))continue;
      if(!activeFlame(p) || data.count===slots)continue;
      const local=p.id===viewer.id,reach=Math.min(7,p.flameReach);
      if(camera.position.distanceToSquared(p)>24*24)continue;
      const {start,end}=streams[data.count];
      const cp=Math.cos(p.pitch);
      forward.set(-Math.sin(p.yaw)*cp,Math.sin(p.pitch),-Math.cos(p.yaw)*cp);
      right.set(Math.cos(p.yaw),0,-Math.sin(p.yaw));
      end.set(p.x,p.y+1.62,p.z).addScaledVector(forward,Math.max(.04,reach-.08));
      if(local && anchor)anchor.getWorldPosition(start);
      else start.set(p.x,p.y+1.36,p.z).addScaledVector(right,.22).addScaledVector(forward,.48);
      const phase=t+p.id*4.381;
      const power=Math.min(1,p.flameTime*26)*(.9+.06*Math.sin(phase*31)+.04*Math.cos(phase*48));
      streams[data.count++].power=power;
      const scale=Math.min(1,reach*.52);
      for(let i=0;i<count;i++){
        const spark=i>=tongues;
        const u=spark?(phase*1.73+i*.618034)%1:(phase*2.39+i/tongues)%1;
        const angle=i*2.39+u*4.2;
        const width=(.023+u*(spark?.48:.163))*scale;
        const rise=u*u*(spark?.79:.29+.178*Math.sin(i*.23))*scale;
        pos.lerpVectors(start,end,u).addScaledVector(right,width*Math.sin(angle));
        pos.y+=rise+width*Math.cos(angle*1.26);
        if(spark)pos.y+=Math.sin(i*19)*u*.43*scale;
        const radius=spark?-.009-u*.01:(.091+u*(.77+.18*Math.sin(i*7)))*scale;
        const fade=(1-u**5)*power;
        const alpha=spark?fade:fade*(local?.168:.292)*Math.min(1,reach*.65);
        centres.setXYZ(used,pos.x,pos.y,pos.z);
        traits.setXYZW(used++,radius,u,(spark?.4:1.2)*Math.sin(angle),alpha);
      }
    }
    geo.instanceCount=used;
    plume.visible=used>0;
    if(used){
      centres.needsUpdate=traits.needsUpdate=true;
      material.uniforms.seconds.value=t;
    }
    return data;
  }
  return update;
}
