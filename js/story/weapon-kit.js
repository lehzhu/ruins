// Shared base for the weapon presentation: springs, keyframe timelines,
// GLB loading with named moving parts, and pooled brass.
// Nothing here touches the simulation.
// Springs, `sample` and `assemble` are plain maths, so the node tests import them too.
const T=globalThis.THREE;

export const ease={
  lin:t=>t,
  in:t=>t*t*t,
  out:t=>1-(1-t)**3,
  io:t=>t*t*(3-2*t),
  // Overshoot past the key and come back: for settles.
  back:t=>1+2.70158*(t-1)**3+1.70158*(t-1)**2,
  step:t=>t<1?0:1
};
// A track is a list of keys [time, ...values, ease?]. The ease names the curve
// used to arrive at that key and defaults to 'io'.
export function sample(track,t,out=[]) {
  let i=0;
  while(i<track.length-1 && track[i+1][0]<=t) i++;
  const a=track[i], b=track[Math.min(i+1,track.length-1)];
  const n=(typeof a[a.length-1]==='string'?a.length-1:a.length)-1;
  let u=b===a || t<=a[0] ? 0 : Math.min(1,(t-a[0])/(b[0]-a[0]));
  const name=typeof b[b.length-1]==='string'?b[b.length-1]:'io';
  u=ease[name](u);
  for(let k=0;k<n;k++) out[k]=a[k+1]+(b[k+1]-a[k+1])*u;
  out.length=n;
  return out;
}
export const spring=(k,c)=>({x:0,v:0,k,c});
export function stepSpring(s,dt) {
  // Semi-implicit Euler in 4 ms steps stays stable at the 100 ms test tick.
  const n=Math.max(1,Math.ceil(dt/.004)), h=dt/n;
  for(let i=0;i<n;i++){ s.v+=(-s.k*s.x-s.c*s.v)*h; s.x+=s.v*h }
  return s.x;
}

// The shotgun loads a variable number of shells in a fixed time. Assemble its
// timeline from the intro, one `shell` segment per round, an optional pump and
// the outro. Every segment's keys are relative to the segment start.
export function assemble(def,count,empty) {
  if(def.tactical) return empty && def.empty ? def.empty : def.tactical;
  const {duration,intro,shell}=def;
  const n=Math.max(1,count), outro=empty ? def.pump : def.outro;
  const tail=outro.duration;
  const each=Math.max(shell.min,Math.min(shell.max,(duration-intro.duration-tail)/n));
  const tracks={}, cues=[];
  let at=0;
  function add(seg,length,scale=1) {
    for(const [name,keys] of Object.entries(seg.tracks||{})) {
      tracks[name]??=[];
      for(const k of keys) tracks[name].push([at+k[0]*scale,...k.slice(1)]);
    }
    for(const c of seg.cues||[]) cues.push([at+c[0]*scale,...c.slice(1)]);
    at+=length;
  }
  add(intro,intro.duration);
  for(let i=0;i<n;i++) add(shell,each,each/shell.duration);
  // Hold the ready pose if the shells took less than the simulated time.
  at=duration-outro.duration;
  add(outro,outro.duration);
  return {duration,tracks,cues};
}

const fill=T && new T.Vector3(.2,.23,.27);
function finishMaterial(m) {
  if(m.userData.finished) return m;
  m.userData.finished=true;
  if(m.name==='glow') return Object.assign(new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}),{name:'glow',userData:{finished:true}});
  m.envMapIntensity=1.4;
  // The underground is nearly black. Let the weapon keep a little of its own
  // albedo so the silhouette reads with the flashlight off.
  m.onBeforeCompile=shader=>{
    shader.uniforms.selfFill={value:fill};
    shader.fragmentShader='uniform vec3 selfFill;\n'+shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n totalEmissiveRadiance+=diffuseColor.rgb*selfFill;');
  };
  return m;
}
// Bind the named nodes of a weapon GLB to animation channels.
function bind(scene,parts) {
  const channels=[], nodes=new Set();
  for(const [name,p] of Object.entries(parts||{})) {
    const node=scene.getObjectByName(p.node);
    if(!node) { console.warn('Weapon part missing: '+p.node); continue }
    node.userData.rest??={p:node.position.clone(),q:node.quaternion.clone()};
    nodes.add(node);
    channels.push({name,node,hideAbove:p.hideAbove,axis:p.axis&&new T.Vector3(...p.axis),travel:p.travel||0,hinge:p.hinge&&new T.Vector3(...p.hinge),angle:p.angle||0});
  }
  const q=new T.Quaternion();
  return function pose(values) {
    for(const n of nodes) { n.position.copy(n.userData.rest.p); n.quaternion.copy(n.userData.rest.q) }
    for(const c of channels) {
      const v=values[c.name]||0;
      // A bolt seen through a port leaves the opening instead of sliding
      // over the receiver wall.
      if(c.hideAbove!=null) c.node.visible=v<=c.hideAbove;
      if(!v) continue;
      if(c.axis) c.node.position.addScaledVector(c.axis,c.travel*v);
      if(c.hinge) c.node.quaternion.multiply(q.setFromAxisAngle(c.hinge,c.angle*v));
    }
  };
}
export function loadWeapon(loader,model,ready) {
  const holder=new T.Group();
  holder.position.set(...model.at);
  holder.scale.setScalar(model.scale);
  holder.userData.pose=()=>{};
  loader.load(new URL('../../assets/story/weapons/'+model.file,import.meta.url).href,({scene})=>{
    scene.traverse(o=>{
      if(o.isMesh) o.material=finishMaterial(o.material);
      if(model.hide?.includes(o.name)) o.visible=false;
    });
    holder.add(scene);
    holder.userData.pose=bind(scene,model.parts);
    ready?.(scene,holder);
  });
  return holder;
}
// A copy of one named node, re-centred, for props carried in the off hand
// and for ejected brass.
export function template(scene,name) {
  const source=scene.getObjectByName(name);
  if(!source) return new T.Group();
  const copy=source.clone();
  copy.position.set(0,0,0);
  copy.quaternion.identity();
  copy.visible=true;
  return copy;
}
export function createBrass(parent,size=8) {
  const pool=[];
  let next=0;
  function eject(mesh,from,velocity,spin,scale) {
    let item=pool[next];
    if(!item) { item=pool[next]={group:new T.Group(),v:new T.Vector3(),w:new T.Vector3(),life:0}; parent.add(item.group) }
    next=(next+1)%size;
    item.group.clear();
    item.group.add(mesh.clone());
    item.group.position.copy(from);
    item.group.scale.setScalar(scale);
    item.group.rotation.set(0,0,0);
    item.group.visible=true;
    item.v.copy(velocity);
    item.w.copy(spin);
    item.life=.75;
  }
  function update(dt) {
    for(const item of pool) {
      if(!item || item.life<=0) continue;
      item.life-=dt;
      item.v.y-=9.8*dt*2.2;
      item.group.position.addScaledVector(item.v,dt);
      item.group.rotation.x+=item.w.x*dt; item.group.rotation.y+=item.w.y*dt; item.group.rotation.z+=item.w.z*dt;
      item.group.visible=item.life>0;
    }
  }
  return {eject,update};
}
