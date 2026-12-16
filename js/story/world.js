import { maps } from './map.js';
import { cityboyJJ, furniture, speakerLegend } from './models.js';

function positionGuest(model,pose,dt) {
  if (!pose) return;
  const {x,y,z,yaw}=pose;
  const blend=1-Math.exp(-18*dt);
  if (Math.hypot(model.position.x-x,model.position.z-z)>3) model.position.set(x,y,z);
  else model.position.lerp(pose,blend);
  const turn=yaw-model.rotation.y;
  model.rotation.y+=Math.atan2(Math.sin(turn),Math.cos(turn))*blend;
}

function spectator(scene,camera) {
  const jj=cityboyJJ.clone(), head=jj.getObjectByName('Head');
  const legs=[-1,1].map(s=>jj.getObjectByName('leg'+s));
  jj.position.set(-12.77,1,2.69);
  jj.rotation.y=-1.05;
  scene.add(jj);
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const local=new THREE.Vector3();
  return {
    update(dt,time,pose) {
      positionGuest(jj,pose,dt);
      const stride=pose?.running && !reduce.matches ? .55*Math.sin(time*13) : 0;
      legs[0].rotation.x=stride;
      legs[1].rotation.x=-stride;
      jj.worldToLocal(local.copy(camera.position));
      const yaw=local.lengthSq()<16 && local.z>0 ? Math.atan2(local.x,local.z) : 0;
      head.rotation.y=reduce.matches ? 0 : THREE.MathUtils.damp(head.rotation.y,THREE.MathUtils.clamp(yaw,-.58,.58),5,dt);
    },
    dispose() { scene.remove(jj) }
  };
}

function streetPerformer(scene) {
  const dancer=speakerLegend.clone();
  dancer.position.set(-12.7,1,4.32);
  dancer.rotation.y=-1.97;
  scene.add(dancer);
  const torso=dancer.getObjectByName('torso'), speaker=dancer.getObjectByName('Speaker');
  const arms=[-1,1].map(s=>dancer.getObjectByName('arm'+s));
  const legs=[-1,1].map(s=>dancer.getObjectByName('leg'+s));
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  return {
    update(dt,time,pose) {
      positionGuest(dancer,pose,dt);
      // One turn per two beats. The speaker stays level as he rocks underneath it.
      const beat=reduce.matches ? .15 : time*Math.PI*1.9;
      const sway=Math.sin(beat);
      torso.rotation.z=.049*sway;
      torso.rotation.y=.18*Math.cos(beat);
      torso.position.y=-.037*sway*sway;
      speaker.rotation.set(0,beat-torso.rotation.y,-torso.rotation.z,'ZYX');
      const running=pose?.running && !reduce.matches;
      for (let i=0;i<2;i++) {
        const side=i*2-1;
        arms[i].rotation.x=-.22+.47*side*Math.sin(beat-.35);
        arms[i].rotation.z=side*(.18+.1*Math.cos(2*beat));
        legs[i].rotation.z=running?0:side*.21;
        legs[i].rotation.x=side*(running ? .55*Math.sin(time*13) : .24*sway);
        legs[i].position.y=.86+.055*Math.max(0,sway*side);
      }
    },
    dispose() { scene.remove(dancer) }
  };
}

// Build the Station shell as a single indexed batch per material. Adjacent
// solids hide faces and darken the corners of the remaining ones.
function meshShell(level, voxels, solid) {
  const T = THREE;
  const buckets = level.voxelMaterials.map(() => ({ position: [], normal: [], color: [], index: [] }));
  const tint = new T.Color();
  for (const [x, y, z, type, color] of voxels) {
    tint.setHex(color);
    const mesh = buckets[type];
    for (let axis = 0; axis < 3; axis++) for (const side of [1, -1]) {
      const n = [0, 0, 0];
      n[axis] = side;
      const neighbour = [x + n[0], y + n[1], z + n[2]];
      if (solid(...neighbour)) continue;
      const u = (axis + (side === 1 ? 1 : 2)) % 3;
      const v = (axis + (side === 1 ? 2 : 1)) % 3;
      const start = mesh.position.length / 3, shade = [];
      for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const p = [x, y, z];
        p[axis] += side > 0 ? 1 : 0;
        p[u] += a;
        p[v] += b;
        mesh.position.push(...p);
        mesh.normal.push(...n);
        const q = neighbour.slice();
        q[u] += a * 2 - 1;
        const left = solid(...q);
        q[v] += b * 2 - 1;
        const corner = solid(...q);
        q[u] = neighbour[u];
        const right = solid(...q);
        const ao = left && right ? 0.28 : 1 - 0.23 * (left + right + corner);
        shade.push(ao);
        mesh.color.push(tint.r * ao, tint.g * ao, tint.b * ao);
      }
      const flip = shade[0] + shade[2] < shade[1] + shade[3];
      for (const i of flip ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3]) mesh.index.push(start + i);
    }
  }
  buckets.forEach((data, type) => {
    if (!data.index.length) return;
    const g = new T.BufferGeometry();
    for (const k of ['position', 'normal', 'color']) g.setAttribute(k, new T.Float32BufferAttribute(data[k], 3));
    g.setIndex(data.index);
    level.root.add(new T.Mesh(g, level.voxelMaterials[type] || level.materials.glass));
  });
}

// Use the station's own atlas and batching so signs, fixtures and suspended
// cables pick up the same light as the food court, without extra draw calls.
function dressPath({ batch, atlas, signs, rig, addHang, shop, ad, dust, glowQuad, grime, txt, arrow, random }) {
  const directory = (title, line, dir) => atlas.sign(800, 146, (g, w, h) => {
    g.fillStyle = '#0c151b';
    g.fillRect(0, 0, w, h);
    ['#d33838', '#f39b36', '#337ccc', '#ffcf3b'].forEach((color, i) => {
      g.fillStyle = color;
      g.fillRect(i * 45 + 16, 20, 44, 10);
    });
    txt(g, 'PATH', 16, 76, 61, '#f1eee5', 'left', 800);
    txt(g, 'T O R O N T O', 19, 119, 18, '#bdd8d7', 'left', 500);
    g.fillStyle = '#6c767b';
    g.fillRect(218, 20, 2, h - 40);
    txt(g, title, 250, 48, 49, '#f8fff5', 'left', 700);
    txt(g, line, 252, 106, 33, '#b9d6dc', 'left', 400);
    arrow(g, 738, 73, 57, dir, '#fafdf2');
    grime(g, w, h, random, 45, 0.15);
  }, 0.76, 0.75);
  signs.wayUp = directory('King St W', 'Street level', -Math.PI / 2);
  signs.wayTrains = directory('Union Station', 'Food court  /  B2', -Math.PI / 2);
  signs.wayWalk = directory('Eaton Centre', 'TMU Station', 0);
  signs.shops[5] = shop('416 SHAWARMA', 'garlic  •  hot  •  extra turnip', '#621709', '#ffe7a2', 0.95);
  signs.ads[1] = ad('#c4a538', '#ce592b', 'DO NOT|EAT', 'outbreak advisory|toronto • 2067', '#200e03');

  addHang(-7.4, 4.71, 4.55, -Math.PI / 2, 4.3, 0.78, 0.37, signs.wayUp,
    { uvBack: signs.wayTrains, floor: 1, zone: 'hall' });
  addHang(7.8, 4.71, 3.5, -Math.PI / 2, 3.1, 0.56, 0.35, signs.wayWalk,
    { uvBack: signs.wayTrains, floor: 1, zone: 'hall' });

  const hall = [-22, 1, -8, 14, 5, 8];
  const amber = [1.85, 0.54, 0.14];
  rig.seg([-13.7, 3.5, -4.8], [-8.4, 3.5, -4.8], amber, 4.5, 8, hall, 'buzz');
  glowQuad(-11.2, 3.7, -4.9, 3.2, amber, 0.12);
  dust(-18, 1.2, -4, 13, 4.2, 7, 180);

  // Cable trays run parallel to the main aisle. Broken clips leave wire
  // hanging in short arcs, with dirt collecting around the repair plates.
  for (const [start, end, y, z] of [[-22, 14, 4.62, 6.87], [17, 57, 8.62, 24.7]]) {
    for (let k = 0; k < 3; k++) {
      const r = k === 0 ? 0.047 : 0.024;
      const zp = z + k * 0.12;
      batch.cyl('steel', start, y, zp, end, y, zp, r, k === 1 ? 0x7e2620 : 0x586367);
    }
    for (let x = start + 1; x < end; x += 3) {
      batch.box('stain', x, y - 0.06, z - 0.08, x + 0.055, y + 0.08, z + 0.3, 0x737679);
      if (x + 3 > end || random() < 0.45) continue;
      const sag = 0.16 + random() * 0.8;
      const wire = t => [x + 3 * t, y - 4 * sag * t * (1 - t), z - 0.05 - t * 0.12];
      for (let i = 0; i < 9; i++) batch.cyl('paint', ...wire(i / 9), ...wire((i + 1) / 9), 0.014, 0x181716);
    }
  }
  for (const x of [-19, -13, -7, -1, 12]) {
    batch.quad('prop', x, 4.18, 7.985, 1.24, 0.55, Math.PI, signs.vent);
    batch.box('paint', x - 2.95, 3.67, 7.98, x + 2.95, 3.84, 8, 0x1b5251);
  }
}

// Each station borrows the structural kit, with a private copy of the
// platform because the kit adds references to lights and steam at build time.
function profileFor(map) {
  const base = Station.variants[map.variant];
  const geo = { ...base.geo, ...map.geo };
  const profile = { ...base, geo, spawn: map.home, patina: true, power: 0.28 };
  if (base.hall) return {
    ...profile, hall: { ...base.hall, pillars: map.columns, planters: map.planters },
    accent: [1.85, 0.17, 0.07], accentCss: '#ed4d2c',
    fluorescent: [0.38, 0.78, 0.79], tile: [0.6, 0.3, 1, 0], wet: [0.42, 0.25, 1, 0],
  };

  const plat = { ...base.plat, L: map.lower[2], cols: map.columns };
  const station = { ...profile, plat, trainAuto: true, name: map.name, power: 0.4 };
  if (plat.old) {
    plat.benches = [-16, 10, 26];
    plat.hangs = [[-14, 5, 'wayTrains'], [1, 5, 'wayUp'], [22, 3.5, 'wayUp']];
    plat.posters = [-27, -15, 9, 20, 30];
    return {
      ...station, street: 'Bloor St E', dest: 'KENNEDY', accent: [0.18, 1.4, 0.51],
      fluorescent: [0.64, 0.91, 0.74], tileCol: [0.78, 0.74, 0.54],
    };
  }
  if (geo.gate) {
    Object.assign(plat, {
      posters: [-28, -10, 11, 25], skip: [-7, 10],
      hangs: [[-12, 4.8, 'wayUp'], [10, 4.5, 'wayUp']],
      bins: [[-27, 7.5], [21, 7.5]], bands: [[4, 0x9b9184]],
    });
    return {
      ...station, street: 'Front St W', dest: 'FINCH', accent: [1.5, 0.84, 0.2],
      accentCss: '#e9af30', triCss: '#f1b730', tile: [1.25, 0.63, 1, 0],
      way: ['Line 1', 'Northbound to Finch'], way2: ['Line 1', 'Via University'],
      tileCol: [0.89, 0.8, 0.65], fluorescent: [0.74, 0.87, 0.97],
    };
  }
  Object.assign(plat, {
    posters: [-13, -5, 10, 16], benches: [-16, 17], vends: [19.5], bins: [[-19, 7], [8, 7]],
    hangs: [[-7, 5, 'wayUp'], [14, 2, 'wayUp']], skip: [-1, 7], bands: [[4, 0x201f1c]],
  });
  Object.assign(geo, { shopLit: 0.95, stairSnow: 0, corrSigns: 1 });
  return {
    ...station, name: 'TMU', street: 'Yonge St', dest: 'VIA UNION', accent: [1.6, 1.05, 0.08],
    accentCss: '#ffd351', triCss: '#ffca23', tile: [0.24, 0.14, 0, 0],
    way: ['TMU', 'Southbound to Union'], way2: ['TMU', 'Northbound to Finch'],
    tileCol: [0.92, 0.67, 0.15], fluorescent: [0.57, 0.86, 1.0],
    probe: [[-6, 2.45, 4], [33, 7.5, 25]],
  };
}

function dressStation(profile, { atlas, batch, signs, shop, txt, arrow, random, grime, rig }) {
  const { geo, plat, name, accentCss } = profile;
  // A single old gig bill occasionally survives the outbreak at Union.
  if (geo.gate && !plat.old && Math.random()<.2) {
    const bill=atlas.sign(256,448,(g,w,h)=>{
      g.fillStyle='#10121b';
      g.fillRect(0,0,w,h);
      txt(g,'TORONTO   /   2067',16,26,18,'#f9d598','left',700);
      for (let i=0;i<22;i++) {
        g.fillStyle=i%2 ? '#ff5429' : '#db2727';
        const dx=Math.sqrt(1-((i-10.5)/11)**2)*106;
        g.fillRect(128-dx,57+9*i,dx*2,7);
      }
      g.fillStyle='#10121b';
      for (let i=0;i<20;i++) g.fillRect(12*i,220-36*Math.sin(i*7)**2,12,76);
      g.fillRect(142,102,5,142);
      g.fillRect(134,145,21,9);
      txt(g,'DRAKE',13,276,61,'#f4ead8','left',900);
      txt(g,'THE WEEKND',15,328,32,'#f4ead8','left',900);
      txt(g,'ONE NIGHT   /   SKYDOME',15,378,17,'#f9d598','left',700);
      txt(g,'CANCELLED',15,418,32,'#ff5429','left',900);
    },.45,.75);
    batch.quad('prop',-21,2.47,7.91,1.15,2,Math.PI,bill);
  }
  const panel = (headline, sub) => atlas.sign(752, 132, (g, w, h) => {
    g.fillStyle = '#0a0e11';
    g.fillRect(0, 0, w, h);
    g.fillStyle = accentCss;
    g.fillRect(0, 0, w, 12);
    arrow(g, 58, 71, 42, -Math.PI / 2, '#f6f3ea');
    txt(g, headline, 118, 51, 48, '#f6f3ea', 'left', 700);
    txt(g, sub, 120, 103, 30, '#d5dbd4', 'left', 400);
    grime(g, w, h, random, 40, 0.17);
  }, 0.82, 0.75);
  signs.wayTrains = panel(name, profile.way[1]);
  if (plat.old) {
    signs.wayUp = panel('Bloor–Yonge', 'Transfer  /  Line 1');
    signs.wayTrains = panel('Transfer to Line 1', 'Yonge  /  University');
    signs.wayWalk = panel('Bloor St E', 'Yonge St  /  Exit');
    for (const x of [-21, -9, 3, 15, 27]) {
      batch.quad('prop', x, 3.44, 7.965, 3.7, 0.62, Math.PI, signs.nameBig);
      batch.box('paint', x - 5.98, 3.86, 7.965, x + 5.98, 3.93, 8, 0xe8bd35);
    }
  } else if (geo.gate) {
    signs.wayUp = panel('Union Station', 'GO Trains  /  Via Rail');
    signs.wayWalk = panel('Front St W', 'Great Hall');
    // Backlit silhouettes behind glass, faint enough to be mistaken for
    // waiting passengers when seen through a moving train.
    const crowd = atlas.sign(768, 232, (g, w, h) => {
      const light = g.createLinearGradient(0, 0, 0, h);
      light.addColorStop(0, '#4e8083');
      light.addColorStop(0.8, '#adc7bc');
      light.addColorStop(1, '#446061');
      g.fillStyle = light;
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 36; i++) {
        const x = random() * w, y = 41 + random() * 65, size = 12 + random() * 12;
        g.fillStyle = 'rgba(23,41,46,' + (0.15 + random() * 0.4) + ')';
        g.beginPath();
        g.ellipse(x, y, size * 0.81, size, random() * 0.4, 0, Math.PI * 2);
        g.moveTo(x - size * 2, h);
        g.quadraticCurveTo(x - size * 2.3, y + size, x, y + size);
        g.quadraticCurveTo(x + size * 2.3, y + size, x + size * 2, h);
        g.fill();
      }
      grime(g, w, h, random, 140, 0.13);
    }, 0.51, 0.75);
    for (let x = -32; x < 32; x += 8) {
      batch.quad('prop', x + 4, 1.58, -3.95, 7.98, 2.32, 0, crowd);
      for (let j = 0; j < 8; j += 2) {
        batch.box('stain', x + j, 0.4, -3.91, x + j + 0.055, 2.8, -3.87, 0x849495);
        batch.box('glass', x + j, 0.4, -3.94, x + j + 2, 2.78, -3.92, 0xffffff);
      }
    }
  } else {
    signs.wayUp = panel('TMU Station', 'Eaton Centre  /  Yonge St');
    signs.wayWalk = panel('Eaton Centre', 'TMU Station  /  Line 1');
    signs.wayTrains = panel('TMU Station', 'Line 1  /  Eaton Centre');
    signs.shops[0] = shop('YONGE ARCADE', 'tokens only', '#112e45', '#82f3ff', 0.96);
    signs.shops[1] = shop('DUNDAS AUDIO', 'buy  •  sell  •  trade', '#3a122c', '#ff8aaa', 0.88);
    for (const [z, color] of [[21.2, [0.21, 0.95, 1.8]], [28.8, [1.6, 0.22, 0.45]]]) {
      rig.seg([19, 8.4, z], [53, 8.4, z], color, 1.8, 7, [18, 5.9, 21, 54, 9, 29], 'buzz');
      batch.box('glow', 19, 8.62, z - 0.02, 53, 8.65, z + 0.02, color);
    }
  }
}

// Soft ambient shadows for the overhead lighting. Follow each prop's
// centre of mass as it tips without adding another pass per room light.
function contactShadows(level) {
  const T = THREE;
  const props = level.interactables.filter(a => ['table', 'chair', 'bin', 'vend'].includes(a.kind));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d'), ramp = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  ramp.addColorStop(0, 'rgba(0,0,0,0.89)');
  ramp.addColorStop(0.37, 'rgba(0,0,0,0.53)');
  ramp.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = ramp;
  g.fillRect(0, 0, 64, 64);
  const material = new T.MeshBasicMaterial({ map: new T.CanvasTexture(canvas), transparent: true, depthWrite: false });
  const shadows = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material, props.length+24);
  shadows.frustumCulled = false;
  level.root.add(shadows);
  const m = new T.Matrix4(), p = new T.Vector3();
  return (actors=[]) => {
    props.forEach((a, i) => {
      const size = a.kind === 'chair' ? 1.15 : 1.68;
      p.copy(a.pos);
      if (a.dir) p.addScaledVector(a.dir, Math.sin(a.th) * (p.y - a.group.position.y));
      m.makeScale(size, 1, size).setPosition(p.x, a.group.position.y + 0.006, p.z);
      shadows.setMatrixAt(i, m);
    });
    shadows.count=props.length;
    for (const actor of actors) {
      if (actor.hp===0) continue;
      const r=(actor.scale || 1)*1.45;
      m.makeScale(r,1,r).setPosition(actor.x, actor.y+.012, actor.z);
      shadows.setMatrixAt(shadows.count++, m);
    }
    shadows.instanceMatrix.needsUpdate = true;
  };
}

export function createWorld(renderer, scene, camera, onSound, mapIndex = 0) {
  const T = THREE, map = maps[mapIndex], profile = profileFor(map);
  const voxels = new Map();
  const key = (x, y, z) => (x * 32 + y) * 64 + z;
  const solid = (x, y, z) => y < 0 || voxels.has(key(x, y, z));
  const addVox = (x, y, z, type, color) => voxels.set(key(x, y, z), [x, y, z, type, color]);
  const manager = new T.LoadingManager();
  const dress = profile.hall ? dressPath : kit => dressStation(profile, kit);
  const level = Station.build({ T, scene, variant: map.variant, profile, solid, addVox, onSound,
    manager, dress, furniture, seed: 2067 + mapIndex });
  meshShell(level, voxels.values(), solid);
  const updateShadows = contactShadows(level);
  const performer=speakerLegend ? streetPerformer(scene) : null;
  const guest=cityboyJJ ? spectator(scene,camera) : null;
  if (mapIndex===0 && (performer || guest)) {
    const downlight=new T.PointLight(0xffe2c4,6,3.5,1.5);
    downlight.position.set(-13.84,3.32,3.5);
    level.root.add(downlight);
  }
  if (mapIndex===0) {
    const chair=level.interactables.find(a=>a.kind==='chair' && a.pos.x>-12 && a.pos.x<-6 && a.pos.z<2);
    if (chair) { chair.knock(1,0,4); chair.update(.1,0,[]); chair.update(.1,.1,[]) }
  }
  updateShadows();
  level.root.traverse(object => {
    if (!object.isMesh || !object.material.isMeshStandardMaterial || object.material.transparent) return;
    object.receiveShadow = true;
    object.castShadow = true;
  });
  scene.background = new T.Color(0x040b0e);
  scene.fog = new T.FogExp2(0x0c1a1f, 0.039);
  const fill = new T.HemisphereLight(0x91cbdb, 0x604334, 0.047);
  level.root.add(fill);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;

  const flash = new T.SpotLight(0xfff1d5, 2.8, 26, 0.49, 0.72, 1.35);
  flash.position.set(0.13, -0.12, -0.18);
  flash.target.position.set(0, 0, -9);
  flash.castShadow = true;
  flash.shadow.mapSize.set(512, 512);
  flash.shadow.camera.near = 0.12;
  flash.shadow.bias = -0.0003;
  flash.shadow.normalBias = 0.025;
  camera.add(flash, flash.target);

  // Capture the empty concourse when its texture set has finished loading.
  // Exclude camera lights, other players and transient effects from the probes.
  manager.onLoad = () => {
    const empty = new T.Scene();
    empty.background = scene.background;
    empty.fog = scene.fog;
    empty.add(level.root);
    try {
      scene.environment=level.bakeEnv(renderer, empty)[0];
      for (const m of level.materials.all) m.envMapIntensity = m === level.materials.finish ? 0.46 : 0.18;
    } finally {
      scene.add(level.root);
    }
  };
  function update(dt, time, players, guests) {
    performer?.update(dt,time,guests?.[1]);
    guest?.update(dt,time,guests?.[0]);
    level.setPointScale(renderer.domElement.height, camera.fov);
    level.update(dt, time, players);
    scene.environment=level.materials.finish.envMap || null;
    updateShadows(players);
  }
  function dispose() {
    performer?.dispose();
    guest?.dispose();
    // The user can switch levels before the texture loader finishes.
    manager.onLoad = null;
    scene.environment=null;
    camera.remove(flash, flash.target);
    flash.shadow.map?.dispose();
    level.dispose();
  }
  return { update, level, flash, dispose };
}
