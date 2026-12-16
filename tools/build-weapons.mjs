// Builds assets/story/weapons/*.glb from the procedural definitions in
// tools/weapon-models/. Run: node tools/build-weapons.mjs [name ...]
import {writeFileSync,mkdirSync} from 'node:fs';
import {writeGLB} from './weapon-models/kit.mjs';
const out=new URL('../assets/story/weapons/',import.meta.url);
mkdirSync(out,{recursive:true});
const all={
  sidearm:async()=>{const m=await import('./weapon-models/sidearm.mjs');return [m.buildSidearm(),m.sidearmSpec]},
  smg:async()=>{const m=await import('./weapon-models/smg.mjs');return [m.buildSmg(),m.smgSpec]},
  shotgun:async()=>{const m=await import('./weapon-models/shotgun.mjs');return [m.buildShotgun(),m.shotgunSpec]},
  grenade:async()=>{const m=await import('./weapon-models/grenade.mjs');return [m.buildGrenade(),m.grenadeSpec]},
  knife:async()=>{const m=await import('./weapon-models/knife.mjs');return [m.buildKnife(),m.knifeSpec]}
};
const names=process.argv.slice(2).length?process.argv.slice(2):Object.keys(all);
for(const name of names) {
  const [model,spec]=await all[name]();
  const {glb,triangles,nodes}=writeGLB(model,spec);
  writeFileSync(new URL(spec.file,out),glb);
  console.log(`${spec.file}: ${(glb.length/1024).toFixed(0)} KB, ${triangles} triangles, nodes ${nodes.join(' ')}`);
}
