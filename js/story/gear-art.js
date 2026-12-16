// Camera-space weapon models. The guns are GLBs built by tools/build-weapons.mjs
// with named moving parts. The sword is the Poly Haven katana scan.
import {weapons} from './weapon-data.js';
import {loadWeapon,template} from './weapon-kit.js';
const T=THREE;

export function gearArt(loader,rig) {
  const models={}, props={};
  for(const [key,def] of Object.entries(weapons)) {
    if(!def.model.file) continue;
    models[key]=loadWeapon(loader,def.model,(scene,holder)=>{
      // Templates for the magazine or shell in the off hand and for brass.
      const {held,brass}=def.model;
      props[key]={
        held:held&&template(scene,held.node),
        brass:brass&&template(scene,brass.node)
      };
      holder.userData.ready?.(props[key]);
    });
    rig.add(models[key]);
  }
  const sword=models.sword=new T.Group();
  rig.add(sword);
  loader.load(new URL('../../assets/props/antique_katana_01.glb',import.meta.url).href,({scene})=>{
    const bounds=new T.Box3().setFromObject(scene);
    const size=.86/bounds.getSize(new T.Vector3()).y;
    bounds.getCenter(scene.position).multiplyScalar(-size);
    scene.position.y+=.303;
    scene.scale.setScalar(size);
    scene.traverse(o=>{
      if(!o.isMesh) return;
      o.material.emissiveMap=o.material.map;
      o.material.emissive.setRGB(.3,.37,.48);
      o.material.roughness=.24;
      o.material.metalness=.72;
      o.material.envMapIntensity=1.6;
    });
    sword.add(scene);
  });
  sword.rotation.set(...weapons.sword.view.blade);
  function select(weapon) {
    for(const [key,model] of Object.entries(models)) model.visible=key===weapon;
  }
  select.models=models;
  select.props=props;
  return select;
}
