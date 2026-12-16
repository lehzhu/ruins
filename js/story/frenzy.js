// Local assets can arrive independently. No requests for missing files.
const base=new URL('../../assets/story/frenzy/',import.meta.url);
const config=await fetch(new URL('manifest.json',base)).then(r=>r.json()).catch(()=>({}));
export function frenzyRig(camera) {
  let mixer,actions,root,jacket,sequence,wasActive;
  if(config.model) new THREE.GLTFLoader().load(new URL('frenzy.glb',base).href,asset=>{
    const animations=['Idle','Reach','Eat'].map(name=>asset.animations.find(clip=>clip.name===name));
    if(animations.some(a=>!a)) {console.warn('Frenzy rig requires Idle, Reach and Eat');return}
    root=asset.scene;
    root.visible=false;
    camera.add(root);
    root.traverse(o=>{if(o.material?.name==='Jacket') jacket=o.material});
    mixer=new THREE.AnimationMixer(root);
    actions=animations.map(clip=>mixer.clipAction(clip));
    for(const action of actions.slice(1)) action.setLoop(THREE.LoopOnce,1);
  });
  return (player,dt,color)=>{
    if(!root) return;
    root.visible=player.effect==='frenzy';
    if(root.visible) {
      if(jacket) jacket.color.copy(color);
      if(!wasActive) { mixer.stopAllAction(); actions[0].play(); sequence=player.grabs }
      if(sequence!==player.grabs) {
        sequence=player.grabs;
        actions[0].stop();
        actions[player.grabbed?2:1].reset().play();
      }
      mixer.update(dt);
      if(!actions[1].isRunning() && !actions[2].isRunning()) actions[0].play();
    }
    wasActive=root.visible;
  };
}
export function frenzyAudio(ctx,master) {
  const buffers={};
  if(config.sound) for(const name of ['reach','bite','chew']) {
    fetch(new URL(name+'.wav',base)).then(r=>r.arrayBuffer()).then(data=>ctx.decodeAudioData(data))
      .then(buf=>{buffers[name]=buf}).catch(err=>console.warn(name,err));
  }
  return eat=>{
    for(const [key,offset] of [['reach',0],['bite',.40],['chew',.46]]) {
      if(!buffers[key] || (!eat && offset)) continue;
      const node=ctx.createBufferSource();
      node.buffer=buffers[key];
      node.connect(master);
      node.start(ctx.currentTime+offset);
    }
  };
}
