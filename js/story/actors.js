// Metres, local +Z faces the target. Cache a template per costume so waves
// share buffers. Each moving limb is a single batch of vertex-coloured parts.
import { cuff, enemyModels } from './models.js';
import { surfaceDepth, wetSurface } from './relief.js';
const T = THREE;
const { sin, cos, PI } = Math;
const templates = new Map();
const criticalEyes = new WeakMap();
// A shared, tileable multiscale height field breaks up highlights on wet
// ingredients, foil creases and woven clothing at a fraction of the mesh cost.
function grainTexture() {
  let seed = 1891;
  const size = 256, pixels = new Uint8Array(size*size*4);
  const height = new Float32Array(size*size);
  for (let n=4; n<=size; n*=2) {
    const field = Float32Array.from({length:n*n},()=>((seed=seed*48271%2147483647)/2147483647)-.5);
    const at = (u,v) => field[u%n + v%n*n];
    for (let i=0; i<height.length; i++) {
      const x = i%size*n/size, y = Math.floor(i/size)*n/size;
      const u = Math.floor(x), v = Math.floor(y);
      const a = at(u,v)*(u+1-x)+at(u+1,v)*(x-u);
      const b = at(u,v+1)*(u+1-x)+at(u+1,v+1)*(x-u);
      height[i] += a*(v+1-y)+b*(y-v);
    }
  }
  for (let i=0;i<height.length;i++) {
    const value = Math.max(48,Math.min(255,201+height[i]*64));
    pixels.set([value,value,value,255],4*i);
  }
  const texture = new T.DataTexture(pixels,size,size,T.RGBAFormat);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
export const grain = grainTexture();
function finish(roughness,bumpScale,metalness=0) {
  return new T.MeshStandardMaterial({ vertexColors:true, roughness, metalness, map:grain,
    roughnessMap:grain, bumpMap:grain, bumpScale });
}
const wet = wetSurface(finish(.53,.0021));
const cloth = finish(.97,.0011);
const foil = finish(.4,.018,.54);
const glow = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
const up = new T.Vector3(0,1,0);
const vector = (a) => new T.Vector3(...a);
const sides = [-1,1];

function batch(depth=0) {
  const parts = [];
  function add(g, color, amount=depth) {
    if (depth) surfaceDepth(g,amount);
    const c = new T.Color(color).convertSRGBToLinear();
    const colors = new Float32Array(3*g.attributes.position.count);
    for (let i=0; i<colors.length; i+=3) c.toArray(colors, i);
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    parts.push(g);
  }
  function oval(c, x,y,z, w,h,d, tilt=0, yaw=0, amount=depth) {
    const segments=Math.max(w,h,d)>.1 ? 22 : 14;
    add(new T.SphereGeometry(1,segments,segments/2+1).scale(w,h,d).rotateZ(tilt).rotateY(yaw).translate(x,y,z), c, amount);
  }
  function box(c, x,y,z, w,h,d, tilt=0, yaw=0) {
    add(new T.BoxGeometry(w,h,d).rotateZ(tilt).rotateY(yaw).translate(x,y,z), c);
  }
  function link(c, start,end, r,s=r, amount=depth) {
    const a = vector(start), b = vector(end), v = b.clone().sub(a);
    const g = new T.CylinderGeometry(s,r,v.length(),Math.max(r,s)>.05 ? 20 : 12);
    g.applyMatrix4(new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromUnitVectors(up, v.normalize())));
    a.lerp(b,.5);
    add(g.translate(a.x,a.y,a.z), c, amount);
  }
  function mesh(material, x=0,y=0,z=0) {
    const g = T.BufferGeometryUtils.mergeBufferGeometries(parts);
    g.translate(-x,-y,-z);
    const m = new T.Mesh(g,material);
    m.position.set(x,y,z);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
  return { add, oval, box, link, mesh };
}

// Off-centre rings break the silhouette of the folded pita and crimped foil.
// Align the texture seam to the spine of the figure.
function rings(profile, wrinkle) {
  const g = new T.LatheGeometry(profile.map(([r,y]) => new T.Vector2(r,y)), 84, PI);
  const p = g.attributes.position;
  for (let i=0; i<p.count; i++) {
    const a = g.attributes.uv.getX(i) * 2*PI, y = p.getY(i);
    const f = 1 + wrinkle*(sin(11*a+6*y) + .7*cos(17*a-15*y) + cos(3*a-2*y));
    p.setXYZ(i, f*p.getX(i), y+wrinkle*.44*sin(5*a+y), f*p.getZ(i));
  }
  g.computeVertexNormals();
  return g;
}

function garnish(body, bowl, boss) {
  let seed = 31;
  function rand() {
    seed = (seed*16807)%2147483647;
    return seed/2147483647;
  }
  const ingredients = [0x944326, 0xb26232, 0xe8aa51, 0x72891e, 0xd53118, 0x7b2530, 0x9bb82e, 0xeac980];
  for (let i=0; i<85; i++) {
    const a = i*2.4, r = Math.sqrt(rand())*(bowl ? .43 : .28);
    const y = (bowl ? 1.79-1.05*r : 1.76-.38*r)+.126*rand();
    const x = sin(a)*r, z = cos(a)*r;
    if (bowl && z>.19 && y<1.69) continue;
    const color = ingredients[i%ingredients.length];
    if (i%3===0) body.oval(color,x,y,z,.029,.064,.039,a*3,a);
    else body.oval(color,x,y,z,.068+rand()*.053,.034+rand()*.022,.06,a*3,a);
    if (i%7===0) body.oval(0xffebb4, x,y+.04,z, .064,.032,.043, a);
  }
  for(let i=0;i<8;i++) {
    const a = i*2.4, r = bowl ? .339 : .239;
    const x = sin(a)*r, z = cos(a)*r;
    const y = bowl ? 1.624 : 1.752;
    const pickle = [0x859738,0xe55971,0x56801e,0xf2b85b][i%4];
    body.oval(pickle,x,y,z,.042,.157,.037,-.75+sin(a),a);
    body.oval(0xffdc9e,x*.95,y+.027,z*.95,.113,.023,.022,.25,a);
  }
  if (boss) crown(body);
}

function crown(body) {
  for (let i=-2; i<=2; i++) {
    const tip = [.168*i, 2.14-.065*Math.abs(i), -.04];
    body.link(0xd9a767, [.076*i,1.6,-.09], tip, .021,.004);
    body.box(0xfb396a, .13*i,1.91-.048*Math.abs(i),-.055, .084,.16,.08, -.4*i, .5*i);
  }
}

function face(body, bowl, boss) {
  const eyes = batch();
  const z = bowl ? .395 : .341;
  // Dark bruised sockets, pinprick pupils, hanging tendons and broken teeth.
  for (const s of sides) {
    const x = .135*s, y = 1.534+s*.022;
    body.oval(0x67251d, x,y,z-.046, .157,.115,.085, .38*s,.34*s);
    body.oval(0x1c0b0c, x,y,z, .127,.082,.065, .44*s,.35*s,.06);
    eyes.oval(boss ? 0xff2459 : 0xe5ec36, x,y,z+.049, .057,.05,.029,.44*s,.38*s);
    eyes.oval(0xfffce7, x,y,z+.072, .031,.036,.016);
    body.oval(0x83321d, x,1.62,z+.027, .145,.028,.049, .36*s,.34*s);
    body.oval(0x5e1d1a, x,1.665,z+.003, .147,.016,.032,.39*s,.34*s);
    body.link(0xaf2014,[s*.16,y-.038,z+.011],[s*.17,1.24,z+.051], .019,.003);
  }
  const lip = bowl ? .455 : .355;
  body.oval(0x6a1e16,0,1.287,lip-.022, .212,.142,.063,-.11);
  body.oval(0x17080c,0,1.29,lip+.007,.185,.12,.047,-.11,0,.02);
  for (let i=-4; i<=4; i++) {
    const x = .036*i;
    const edge = .094-2*x*x;
    for (const s of sides) {
      const y = 1.3+edge*s-.121*x;
      body.link(0xf7ce90, [x,y,lip+.039], [x+.008*sin(i),y-s*(.056+.033*cos(i*8+s)),lip+.061], .019,.003,.12);
    }
  }
  for (const i of [-2,0,1]) {
    const x = i*.046;
    const low = 1.02+.11*cos(i*1.7);
    body.link(0xc03017,[x,1.19,lip+.021],[x,low,lip+.008],.012,.004);
    body.oval(0x98291a,x,low,lip+.009,.012,.022,.012);
  }
  return eyes.mesh(glow);
}

function appendages(root, torso, human, color) {
  for (const s of sides) {
    const arm = batch(human ? 0 : 1), leg = batch(human ? 0 : 1);
    const hip = human ? .85 : .52;
    const x = .14*s;
    const knee = [x*1.17, hip*.5+.045, .044];
    leg.link(human ? 0x29323d : 0x893420, [x,hip+.06,0], knee, human ? .128 : .096, .078);
    leg.link(human ? 0x354052 : 0xc38354, knee,[x,.095,-.035],.082,.066);
    leg.oval(0x22232b,x,.09,.035,.103,.102,.17);
    leg.box(0x12121a,x,.028,.039,.178,.052,.286);
    leg.oval(0x28212a, x,.156,-.024, .098,.067,.104);
    leg.oval(human ? 0x202836 : 0x59241c,...knee,.093,.083,.085);
    for (let i=0;i<3;i++) leg.box(0x645550,x,.163-i*.021,.143+i*.024,.119,.012,.024);
    if (human) leg.box(0x4e5868,x*1.17,.48,.115,.126,.127,.041);
    const foot = leg.mesh(human ? cloth : wet, x,hip,0);
    foot.name = 'leg'+s;
    root.add(foot);

    const sh = human ? .245 : .327, y = human ? 1.406 : 1.14;
    const elbow = [s*(sh+.117), y-.285, .156];
    const wrist = human ? [.102*s,1.29,.49] : [.417*s,y-.33+.109*s,.453];
    arm.oval(human ? color : 0x76271a,sh*s,y,0,.112,.116,.117);
    arm.link(human ? color : 0xb45f39,[s*sh,y,0],elbow,.11,.066);
    arm.link(human ? color : 0xc9804d,elbow,wrist,.076,.049);
    const [a,b,c] = wrist;
    arm.oval(human ? 0x19191d : 0x391d1d,a,b,c,.079,.081,.095);
    arm.oval(human ? color : 0x64231f,...elbow,.088,.089,.089);
    if (human) {
      arm.link(0xd3d6d6,[s*(sh+.028),y-.068,.039],[s*(sh+.044),y-.108,.06],.107,.097);
      for(let i=0;i<3;i++) arm.oval(0x2e2a26,a,b+.049-i*.042,c+.052,.065,.023,.054,.05);
    } else {
      arm.link(0x8c3424,[elbow[0]+s*.046,elbow[1]+.019,elbow[2]],[a+s*.039,b+.014,c],.044,.018);
      arm.link(0x74311f,[elbow[0],elbow[1]-.051,elbow[2]],[a,b-.037,c],.032,.022);
      for (let i=-1; i<3; i++) {
        const knuckle = [a+s*i*.045,b-.015,c+.108-.016*i*i];
        arm.link(0x913b2c,[a,b,c],knuckle,.028,.018);
        arm.link(0xefbb73,knuckle,[knuckle[0]-.023*s,b-.092+i*.012,c+.135],.019,.001,.16);
      }
    }
    const m = arm.mesh(human ? cloth : wet, sh*s,y,0);
    m.name = 'arm'+s;
    torso.add(m);
  }
}

let bread;
if (!enemyModels.wrap) {
  const loader = new T.TextureLoader();
  const albedo = loader.load(new URL('../../assets/story/pita_toasted_diffuse_1024.webp',import.meta.url).href);
  const normal = loader.load(new URL('../../assets/story/pita_toasted_normal_1024.png',import.meta.url).href);
  albedo.encoding = T.sRGBEncoding;
  albedo.anisotropy = normal.anisotropy = 4;
  bread = wetSurface(new T.MeshStandardMaterial({ map:albedo, normalMap:normal, normalScale:new T.Vector2(.5,.5),
    roughnessMap:grain, roughness:.45 }));
}

function food(torso, bowl, boss) {
  const body = batch(1), wrapper = batch(bowl ? .23 : 0);
  if (bowl) {
    // Fluted takeout bowl, rolled lip and a striped paper sleeve.
    wrapper.add(rings([[0,.42],[.24,.42],[.25,.48],[.454,1.14],[.451,1.29],[.417,1.32],[0,1.32]],.009), 0xe6c696);
    wrapper.add(rings([[.263,.48],[.45,1.069]],.008), boss ? 0x9b1734 : 0xc32e20);
    for (let i=0; i<24; i++){
      const a = i*PI/12;
      wrapper.box(0xfce6bb,.366*sin(a),.844,.366*cos(a),.058,.121,.044,PI/4,a);
    }
    for (const y of [1.14,1.216,1.30]) wrapper.add(new T.TorusGeometry(.454,.021,12,84).rotateX(PI/2).translate(0,y,0),0x30202a);
    body.oval(0x762516,0,1.415,0,.45,.319,.45);
    for(let i=0;i<14;i++) {
      const a = 2.4*i;
      body.oval(i%2 ? 0x903919 : 0xb1471b,.269*sin(a),1.6,.26*cos(a)-.09,.137,.128,.143,a,a);
    }
  } else {
    const pita = new T.Mesh(rings([[.21,.49],[.263,.62],[.27,.88],[.322,1.14],[.343,1.37],[.34,1.62],[.349,1.71],[.309,1.72],[.304,1.63]],.022),bread);
    surfaceDepth(pita.geometry,1);
    pita.castShadow = pita.receiveShadow = true;
    torso.add(pita);
    if (cuff) {
      const sleeve=cuff.clone();
      sleeve.position.y=.42;
      torso.add(sleeve);
    } else {
      wrapper.add(rings([[0,.412],[.223,.424],[.251,.46],[.26,.54],[.27,.56],[.285,.61],[.292,.675],[.307,.718],[.297,.769],[.313,.885],[.256,.882]],.03),0xa4aab1);
      wrapper.add(rings([[.294,.582],[.306,.652]],.03),boss ? 0xf02671 : 0xdb4032);
    }
    // A glistening seam of oil, hot sauce and tahini runs down the fold.
    for (let i=0; i<11; i++){
      const a = .806+.47*i;
      const len = .12+.243*Math.abs(sin(i*7));
      const c = i%2 ? 0xc83b12 : 0xffe4ae;
      body.oval(c,.337*sin(a),1.739-len*.5,.337*cos(a),.036,len*.57,.031,.048,a);
      body.oval(c,.33*sin(a),1.747-len,.33*cos(a),.026,.046,.03);
    }
  }
  garnish(body,bowl,boss);
  if (bowl || !cuff) torso.add(wrapper.mesh(bowl ? wet : foil));
  torso.add(face(body,bowl,boss),body.mesh(wet));
}

function scavenger(torso, color) {
  const b = batch();
  b.link(color,[0,.798,0],[0,1.38,0],.253,.294);
  b.oval(color,0,1.392,0,.308,.154,.251);
  b.oval(color,0,1.674,-.052,.22,.236,.214);
  b.add(new T.TorusGeometry(.176,.042,9,22).scale(1,1.12,1).translate(0,1.666,.079),color);
  b.oval(0x181a20,0,1.663,.062,.174,.194,.16);
  b.oval(0x364b50,0,1.705,.159,.151,.071,.076);
  b.box(0x99cbc4,0,1.73,.225,.183,.011,.01);
  for(const s of sides) {
    b.box(0x192027,s*.151,1.243,.19,.064,.466,.073,-s*.19);
    b.box(0xd4d0a9,s*.144,1.209,.219,.065,.045,.046);
    b.box(0x252530,s*.12,.951,.209,.155,.178,.08,.05*s);
    b.box(0x262e33,s*.114,1.195,-.398,.052,.49,.023);
  }
  b.box(0x312e2a,0,1.183,-.26,.41,.514,.268);
  b.box(color,0,1.395,-.268,.437,.143,.284);
  b.box(0xdadac1,0,1.328,-.403,.154,.038,.024);
  b.oval(0x22242b,0,1.528,.057,.24,.102,.234);
  b.box(0x29272c,0,1.135,.278,.026,.596,.032);
  b.oval(0x34313b,0,1.555,.076,.224,.074,.219,.096);
  b.oval(0x27262c,0,1.514,.076,.24,.064,.216,-.067);
  b.link(0x242739,[0,.787,0],[0,.867,0],.268,.272);
  torso.add(b.mesh(cloth));
}

function actorTemplate(human, color, kind, boss) {
  const model=enemyModels[kind] || (!human && kind!=='bowl' && enemyModels.wrap);
  if (model) {
    const template = model.clone();
    const eyes = template.getObjectByName('Ember');
    eyes.material = eyes.material.clone();
    if (boss && kind!=='toronto') {
      eyes.material.emissive.setHex(0xff2459);
      const spikes=batch(1);
      crown(spikes);
      template.getObjectByName('torso').add(spikes.mesh(wet));
    }
    eyes.material.emissiveIntensity = boss ? 3 : 1.6;
    return template;
  }
  const template = new T.Group(), torso = new T.Group();
  torso.name = 'torso';
  template.add(torso);
  if (human) scavenger(torso,color);
  else food(torso,kind==='bowl',boss);
  appendages(template,torso,human,color);
  return template;
}

function actor(key, human, color, kind, boss) {
  if (!templates.has(key)) templates.set(key,actorTemplate(human,color,kind,boss));
  const root = templates.get(key).clone();
  const torso = root.getObjectByName('torso');
  const arms = sides.map(s=>root.getObjectByName('arm'+s));
  const legs = sides.map(s=>root.getObjectByName('leg'+s));
  if (!human || boss) {
    const eyes=root.getObjectByName('Ember');
    if (eyes) {
      // Share the two materials across every clone of this costume.
      const normal=eyes.material;
      if (!criticalEyes.has(normal)) {
        const lit=normal.clone();
        lit.emissive.setHex(0xffc54b);
        lit.emissiveIntensity=5;
        criticalEyes.set(normal,lit);
      }
      root.userData.signalHead=active=>{eyes.material=active?criticalEyes.get(normal):normal};
    }
  }
  const offset = Math.random()*2*PI;
  const upright = human || kind==='toronto';
  const hip = legs[0].position.y;
  const frequency = boss ? 5.7 : human ? 8.4 : kind==='falafel' ? 12 : kind==='stack' ? 7 : 9.6;
  root.userData.animate = (time,speed=0,hurt=0,attacking=0) => {
    const t = frequency*time + offset;
    const step = sin(t)*speed;
    const breath = sin(time*3+offset);
    torso.rotation.x = (upright ? .024 : .115 + breath*.026 + .18*attacking) - .22*hurt;
    torso.rotation.z = step*(human ? -.028 : -.05) + (human ? 0 : .016*sin(t*.31));
    torso.rotation.y = step*.083;
    torso.position.y = -.053*Math.abs(step) + .009*breath;
    for(let i=0;i<2;i++) {
      const s = sides[i];
      legs[i].rotation.x = s*step*(upright ? .39 : .54);
      legs[i].position.y = hip + .07*Math.max(0,s*cos(t))*speed-.041*step*step;
      arms[i].rotation.x = human ? -.04*attacking : kind==='toronto' ? -.25*s*step-1.3*attacking :
        -.28 - .26*s*step - .56*attacking - .16*sin(t*.51+s);
      arms[i].rotation.z = human ? 0 : s*(.13+.12*breath+.29*hurt);
    }
  };
  return root;
}

export function enemy(kind,boss=false) {
  return actor(kind+boss,kind==='toronto',0x14141c,kind,boss);
}

export function survivor(color) {
  return actor('player'+color,true,color,false,false);
}

// Client-only joint responses. Use simulation time so a missed packet cannot
// restart a fall and the visual corpse never obstructs navigation.
export function poseEnemy(root,e,time,dt,speed) {
  const u=root.userData, hit=e.impact, dead=hit?.fatal;
  const age=hit ? Math.max(0,time-hit.time) : 10;
  u.signalHead?.(hit?.region==='head' && age<.19);
  const kick=Math.sin(Math.min(1,age/.31)*PI)*Math.exp(-age*5);
  const wind=dead?0:e.anticipation||0;
  const side=hit ? Math.sign(hit.dx*cos(e.yaw)-hit.dz*sin(e.yaw))||1 : 1;
  const prone=dead ? hit.pose?.down : e.down;
  const fall=dead ? (prone?1:Math.min(1,.4*age+2.9*age*age)) :
    T.MathUtils.damp(u.fall||0,e.down?1:0,19,dt);
  u.fall=fall;
  const bounce=dead && age>.52 ? Math.abs(sin((age-.52)*16))*Math.exp(-9*(age-.52)) : 0;
  const push=dead ? .45*(1-Math.exp(-5*age)) : .17*kick;
  root.scale.setScalar(e.scale);
  root.position.y=e.y+e.scale*(.42*fall+.18*bounce);
  root.position.x+=(hit?.dx||0)*push;
  root.position.z+=(hit?.dz||0)*push;
  const heading=dead && !prone ? Math.atan2(-hit.dx,-hit.dz) : e.yaw;
  const twist=Math.atan2(sin(heading-e.yaw),cos(heading-e.yaw));
  root.rotation.set(-fall*PI/2+.12*bounce,e.yaw+twist*fall,side*(.12*kick+.12*fall),'YXZ');
  u.animate(time,dead?0:speed,Math.max(kick,u.hurt||0),e.windup?1:e.attack||0);
  const torso=root.getObjectByName('torso');
  torso.rotation.x-=.31*wind+.22*kick;
  torso.rotation.z+=side*(.12*wind+.2*kick);
  torso.position.y-=.1*wind;
  for (const s of sides) {
    const arm=root.getObjectByName('arm'+s), leg=root.getObjectByName('leg'+s);
    const flop=dead?sin(age*12+s)*Math.exp(-age*2.9):0;
    arm.rotation.z+=s*(.46*wind+.51*fall+.31*kick);
    arm.rotation.x+=.48*wind+.9*flop;
    leg.rotation.x+=s*(.24*kick+.28*flop);
    leg.rotation.z=s*.16*fall;
  }
  if (dead && age>=1.1) {
    // Settle once against the floor using the posed mesh, including loose limbs.
    root.updateMatrixWorld(true);
    const v=new T.Vector3();
    let bottom=Infinity;
    root.traverse(part=>{
      if (!part.isMesh) return;
      const points=part.geometry.attributes.position;
      for (let i=0;i<points.count;i++) {
        v.fromBufferAttribute(points,i).applyMatrix4(part.matrixWorld);
        bottom=Math.min(bottom,v.y);
      }
    });
    if (Number.isFinite(bottom)) root.position.y+=e.y-bottom;
  }
}

// Bodies live only on this client. Remember discarded IDs just while their
// fatal events are being repeated in snapshots, so turning back cannot revive them.
export function fallenEnemies() {
  const bodies=new Map(), discarded=new Set();
  const frustum=new T.Frustum(), matrix=new T.Matrix4();
  function clear() {
    bodies.clear();
    discarded.clear();
  }
  function update(camera,time,impacts,pose,live) {
    for (const id of discarded) if (!impacts.has(id)) discarded.delete(id);
    for (const hit of impacts.values()) {
      if (hit.fatal && !discarded.has(hit.id) && !bodies.has(hit.id)) {
        bodies.set(hit.id,{...hit.pose,impact:hit,bounds:new T.Box3()});
      }
    }
    if (!bodies.size) return;
    // The camera moved since the last render, including during spectator changes.
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    for (const [id,e] of bodies) {
      const key='e'+id;
      if (!e.settled) {
        const body=pose(key,e);
        body.updateMatrixWorld(true);
        e.bounds.setFromObject(body);
        if (time-e.impact.time>=1.1) {
          e.settled=true;
          body.traverse(part=>{
            part.castShadow=false;
            part.matrixAutoUpdate=false;
          });
        }
      }
      // Check the whole posed model so a visible limb keeps its body alive.
      if (frustum.intersectsBox(e.bounds)) live.add(key);
      else {
        live.delete(key);
        bodies.delete(id);
        if (impacts.has(id)) discarded.add(id);
      }
    }
  }
  return {clear,update};
}
