// Builds assets/story/weapons/*.glb from the procedural definitions in
// tools/weapon-models/. Run: node tools/build-weapons.mjs [name ...]
// The mount, sight line and moving-part table of each model come from
// js/story/weapon-data.js and are embedded in the GLB as scene extras.
import {writeFileSync,mkdirSync} from 'node:fs';
import {writeGLB} from './weapon-models/kit.mjs';
import {weapons,props} from '../js/story/weapon-data.js';
const out=new URL('../assets/story/weapons/',import.meta.url);
mkdirSync(out,{recursive:true});
const all={
  sidearm:async()=>[(await import('./weapon-models/sidearm.mjs')).buildSidearm(),weapons.sidearm.model],
  smg:async()=>[(await import('./weapon-models/smg.mjs')).buildSmg(),weapons.smg.model],
  shotgun:async()=>[(await import('./weapon-models/shotgun.mjs')).buildShotgun(),weapons.shotgun.model],
  grenade:async()=>[(await import('./weapon-models/grenade.mjs')).buildGrenade(),props.grenade]
};
const names=process.argv.slice(2).length?process.argv.slice(2):Object.keys(all);
for(const name of names) {
  const [model,spec]=await all[name]();
  const {glb,triangles,nodes}=writeGLB(model,{units:'metres',forward:'-Z',...spec});
  writeFileSync(new URL(spec.file,out),glb);
  console.log(`${spec.file}: ${(glb.length/1024).toFixed(0)} KB, ${triangles} triangles, nodes ${nodes.join(' ')}`);
}
