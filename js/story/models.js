// Load the Blender assets once. Instances share their material maps and meshes.
const loader=new THREE.GLTFLoader();
async function model(name) {
  try {
    const {scene}=await loader.loadAsync(new URL('../../assets/story/'+name+'.glb',import.meta.url).href);
    scene.traverse(part=>{
      if (!part.isMesh) return;
      part.castShadow=part.receiveShadow=true;
      part.material.envMapIntensity=.7;
    });
    return scene;
  } catch (err) {
    console.warn('Using procedural geometry for '+name,err);
    return null;
  }
}
const [chair,table,maw,court,toronto,busker,jj]=await Promise.all([
  model('food_court_chair'),model('cafe_table_round'),model('shawarma_maw'),
  model('food_court'),model('toronto_man'),model('speaker_legend'),model('cityboyjj')
]);
export const furniture={chair,table};
export const speakerLegend=busker;
export const cityboyJJ=jj;
export const enemyModels={wrap:maw,toronto};
// The shared atlas ships once. Restore the common pivot names within each rig.
for (const root of court?.children || []) {
  const kind=root.name;
  root.traverse(part=>{ if (part.name.startsWith(kind+'_')) part.name=part.name.slice(kind.length+1) });
  enemyModels[kind]=root;
}
export const cuff=maw ? null : await model('shawarma_foil_cuff');
