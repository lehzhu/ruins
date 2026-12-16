// Camera-space arcade props. Batch the coloured shells into a single mesh.
const T=THREE;
function arcade(wide) {
  const group=new T.Group(), parts=[];
  const iron=0x293341,edge=0x65717e,black=0x11151e,paint=wide?0xcc5024:0x277f87;
  function shape(g,color,x,y,z) {
    g.translate(x,y,z);
    const rgb=new T.Color(color).convertSRGBToLinear();
    const face=new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<face.length;i+=3) rgb.toArray(face,i);
    g.setAttribute('color',new T.BufferAttribute(face,3));
    parts.push(g);
  }
  function shell(x,y,z,w,h,d,c) {
    const r=Math.min(w,h)*.19, profile=new T.Shape();
    const a=w/2,b=h/2;
    profile.moveTo(-a+r,-b);
    for(const p of [[a-r,-b],[a,-b+r],[a,b-r],[a-r,b],[-a+r,b],[-a,b-r],[-a,-b+r],[-a+r,-b]]) profile.lineTo(...p);
    shape(new T.ExtrudeGeometry(profile,{depth:d,bevelEnabled:false}),c,x,y,z-d/2);
  }
  const w=wide ? .099:.074, l=wide ? .34:.25;
  shell(0,.032,-.049,w,.089,l,iron);
  shell(0,.037,.063,w*.96,.079,.034,black);
  shell(0,.053,.082,w*.82,.038,.007,paint);
  shell(0,.036,.085,w*.69,.017,.004,black);
  for(const side of [-1,1]){
    shell(w*.35*side,.078,.015,.009,.012,.12,paint);
    shell(w*.35*side,.079,.018,.01,.014,.009,edge);
    shell(w*.35*side,.079,.034,.01,.014,.009,edge);
  }
  shell(0,.074,-.048,.045,.019,l+.02,edge);
  for(let i=0;i<9;i++) shell(0,.082,.038-.013*i,.048,.008,.007,black);
  for(const s of [-1,1]) {
    shell(w*.49*s,.037,-.065,.015,.058,.149,paint);
    for(let i=0;i<6;i++) shell(s*w*.568,.042,-.012-.019*i,.005,.034,.008,black);
    shell(s*.009,.09,.063,.009,.015,.014,black);
    const line=new T.Mesh(new T.BoxGeometry(.004,.008,.108),new T.MeshBasicMaterial({color:wide?0xff8130:0x42fff1}));
    line.position.set(s*w*.593,.051,-.049);
    group.add(line);
    if(wide) {
      for(let i=0;i<6;i++) shape(new T.CylinderGeometry(.026,.026,.047,16).rotateX(Math.PI/2),i%2?paint:iron,s*.027,.037,-.225-i*.045);
    }
  }
  shell(0,.09,-.158,.007,.015,.009,black);
  if(!wide) {
    shell(0,.035,-.205,.056,.058,.108,black);
    shell(0,-.067,-.092,.049,.166,.074,black);
    shell(0,-.131,-.092,.052,.018,.078,paint);
  }
  const mat=new T.MeshStandardMaterial({vertexColors:true,metalness:.48,roughness:.34});
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n totalEmissiveRadiance+=diffuseColor.rgb*.19;');
  };
  const merged=T.BufferGeometryUtils.mergeBufferGeometries(parts.map(p=>p.index?p.toNonIndexed():p));
  group.add(new T.Mesh(merged,mat));
  const display=new T.Mesh(new T.BoxGeometry(.032,.006,.004),new T.MeshBasicMaterial({color:wide?0xffb232:0x48ffff}));
  display.position.set(0,.054,.09);
  group.add(display);
  return group;
}

export function gearArt(loader,rig,sidearm) {
  const sword=new T.Group(), smg=arcade(false), shotgun=arcade(true);
  rig.add(sword,smg,shotgun);
  loader.load(new URL('../../assets/props/antique_katana_01.glb',import.meta.url).href,({scene})=>{
    const bounds=new T.Box3().setFromObject(scene);
    const size=.86/bounds.getSize(new T.Vector3()).y;
    bounds.getCenter(scene.position).multiplyScalar(-size);
    scene.position.y+=.303;
    scene.scale.setScalar(size);
    scene.traverse(o=>{
      if(!o.isMesh) return;
      o.material.emissiveMap=o.material.map;
      o.material.emissive.setRGB(.46,.57,.74);
      o.material.roughness=.26;
    });
    sword.add(scene);
  });
  sword.rotation.set(-.72,.23,.22);
  function select(weapon) {
    sidearm.visible=weapon==='sidearm';
    sword.visible=weapon==='sword';
    smg.visible=weapon==='smg';
    shotgun.visible=weapon==='shotgun';
  }
  select.models={sidearm,smg,shotgun,sword};
  return select;
}
