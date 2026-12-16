// Solstice, a floating ember held in a set of ceramic orbits.
const T=THREE;
export function solstice(){
  const body=new T.Group(),orbit=new T.Group(),star=new T.Group(),trail=new T.Group();
  body.name='Solstice';
  body.add(orbit,star,trail);
  const enamel=(color,metalness=.3)=>new T.MeshStandardMaterial({
    color:new T.Color(color).convertSRGBToLinear(),roughness:.35,metalness,
    emissive:new T.Color(color).convertSRGBToLinear().multiplyScalar(.19)
  });
  const luminous=color=>new T.MeshBasicMaterial({color:new T.Color(color).convertSRGBToLinear(),toneMapped:false});
  const night=enamel(0x242239),gold=enamel(0xf49b3c,.58),ivory=enamel(0xf2e3cc),ruby=enamel(0xaa3038);
  const lava=luminous(0xff6022),sun=luminous(0xffea8b),aqua=luminous(0x53fced);
  const jewel=new T.OctahedronGeometry(1),pearl=new T.IcosahedronGeometry(1,1);
  function piece(parent,geometry,material,x,y,z,a=1,b=a,c=b){
    const m=new T.Mesh(geometry,material);
    m.position.set(x,y,z);m.scale.set(a,b,c);parent.add(m);
    return m;
  }
  function hoop(parent,r,t,material,z){
    return piece(parent,new T.TorusGeometry(r,t,8,32),material,0,0,z);
  }
  body.position.set(0,.027,0);
  piece(body,pearl,night,0,-.02,-.088,.069,.058,.155);
  for(const side of [-1,1]){
    const petal=piece(body,jewel,ivory,side*.048,-.002,-.107,.035,.048,.167);
    petal.rotation.y=side*-.13;
    piece(body,jewel,gold,side*.062,.019,-.103,.015,.023,.15).rotation.y=side*-.13;
    piece(body,jewel,ruby,side*.034,.032,-.087,.029,.028,.129).rotation.y=side*-.1;
    piece(body,jewel,lava,side*.036,.054,-.085,.008,.008,.073);
  }
  piece(body,pearl,night,0,.026,-.021,.046,.043,.094);
  const dial=new T.Group();body.add(dial);
  dial.position.set(0,.037,.047);dial.rotation.x=-.48;
  hoop(dial,.034,.006,gold,0);
  hoop(dial,.026,.002,aqua,.003);
  piece(dial,jewel,lava,0,0,.01,.013,.022,.01);
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3;
    piece(dial,jewel,sun,.033*Math.cos(a),.033*Math.sin(a),.005,.003,.004,.003);
  }
  piece(body,pearl,night,0,-.039,-.237,.048,.029,.107);
  orbit.position.z=star.position.z=-.249;
  hoop(orbit,.076,.008,gold,0);
  hoop(orbit,.067,.003,lava,0);
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3;
    piece(orbit,jewel,i%2?ruby:ivory,.078*Math.cos(a),.078*Math.sin(a),0,.017,.017,.069).rotation.z=a;
    piece(orbit,jewel,aqua,.078*Math.cos(a),.078*Math.sin(a),.066,.005,.005,.012);
  }
  piece(star,pearl,sun,0,0,0,.041,.043,.077);
  for(let i=0;i<3;i++){
    const ring=hoop(star,.049,.005,lava,0);
    ring.rotation.set(.9,i*Math.PI/3,0,'YXZ');
  }
  // The sparks exist only in the camera rig. Remote avatars clone the relic.
  for(let i=0;i<13;i++)piece(trail,i%3?jewel:pearl,[sun,lava,lava][i%3],0,0,0);
  trail.visible=false;
  trail.clone=()=>new T.Group(); // Camera-only sparks must never freeze onto a remote avatar.
  body.userData.pose=({time=0,pulse=0,charge=0})=>{
    orbit.rotation.z=.64*time+Math.PI*2*charge;
    orbit.position.z=-.249-.054*Math.sin(charge*Math.PI);
    star.rotation.z=-time*2.5;
    star.scale.setScalar(.91+.055*Math.sin(time*7)+pulse*.23-.62*Math.sin(charge*Math.PI));
    trail.visible=pulse>.01;
    if(trail.visible)trail.children.forEach((m,i)=>{
      const u=(time*3+i/13)%1,a=2.4*i+time*4;
      m.position.set(.038*Math.cos(a)*u,.035*Math.sin(a)*u+u*u*.045,-.285-u*.54);
      m.rotation.z=a;
      const size=(1-u)*(.035+.012*Math.cos(a))*pulse;
      m.scale.set(size,size,size*3.1);
    });
  };
  return body;
}
