// Scrawl: Ruins of the Six — engine v3
// Real Queen & Spadina (OSM, ODbL) as destructible PBR voxels, photoreal-leaning night lighting,
// far skyline from open-city-streets (MIT/ODbL), CC0 Poly Haven textures + HDRI.
{
'use strict';
const T = THREE, V = (x, y, z) => new T.Vector3(x, y, z), $ = id => document.getElementById(id);
const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let seed = 1337; const srnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// ---------------------------------------------------------------- settings
const RMOT = matchMedia('(prefers-reduced-motion: reduce)').matches;
const AURL = p => (window.ASSET_URLS && window.ASSET_URLS[p]) || p;
const DEF = { sens: 1, fov: 78, vol: .8, inv: 0, gfx: 'high' };
let S = Object.assign({}, DEF); try { Object.assign(S, JSON.parse(localStorage.getItem('scrawl6-settings') || '{}')) } catch (e) {}
const saveS = () => { try { localStorage.setItem('scrawl6-settings', JSON.stringify(S)) } catch (e) {} };

// ---------------------------------------------------------------- renderer
const R = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
R.outputEncoding = T.sRGBEncoding; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.15;
R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
$('view').appendChild(R.domElement);
const scene = new T.Scene();
const FOGC = new T.Color(0x141a2c);
scene.fog = new T.FogExp2(FOGC, 0.0062);
scene.background = FOGC.clone();
const cam = new T.PerspectiveCamera(S.fov, 1, 0.05, 700); scene.add(cam);
// far layer (sky dome + skyline) renders first with its own depth range, so distant faces never z-fight
const FAR = 1, farCam = new T.PerspectiveCamera(S.fov, 1, 60, 6000); farCam.layers.set(FAR);
function toFar(o) { o.traverse(c => c.layers.set(FAR)) }
const MAXANI = R.capabilities.getMaxAnisotropy();

// post-processing
const composer = new T.EffectComposer(R);
const farPass = new T.RenderPass(scene, farCam); composer.addPass(farPass);
const renderPass = new T.RenderPass(scene, cam); renderPass.clear = false; renderPass.clearDepth = true; composer.addPass(renderPass);
const ssao = null;
const bloom = new T.UnrealBloomPass(new T.Vector2(512, 512), 0.75, 0.55, 0.82); composer.addPass(bloom);
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uRes: { value: new T.Vector2(1, 1) }, uCA: { value: .9 }, uGrain: { value: .018 }, uVig: { value: .55 } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform float uT,uCA,uGrain,uVig;uniform vec2 uRes;varying vec2 vUv;
  float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
  void main(){vec2 c=vUv-.5;float d=dot(c,c);vec2 o=c*d*uCA*.02;
   vec3 col=vec3(texture2D(tDiffuse,vUv+o).r,texture2D(tDiffuse,vUv).g,texture2D(tDiffuse,vUv-o).b);
   float l=dot(col,vec3(.2126,.7152,.0722));
   col=mix(col*vec3(.9,.97,1.1),col*vec3(1.06,1.,.93),smoothstep(.1,.6,l));
   col=pow(max(col,0.),vec3(1./2.2));
   col*=1.-uVig*d*1.5;
   col+=(h(vUv*uRes+fract(uT)*91.)-.5)*uGrain;
   gl_FragColor=vec4(col,1.);}`
};
const grade = new T.ShaderPass(GradeShader); composer.addPass(grade);
const fxaa = new T.ShaderPass(T.FXAAShader); composer.addPass(fxaa);

function resize() {
  const w = innerWidth, h = innerHeight, pr = S.gfx === 'high' ? Math.min(devicePixelRatio, 1.5, Math.sqrt(2400000/(w*h))) : Math.min(1, Math.sqrt(810000/(w*h)));
  R.setPixelRatio(pr); R.setSize(w, h); composer.setPixelRatio ? composer.setPixelRatio(pr) : 0; composer.setSize(w, h);
  bloom.resolution.set(w / 2, h / 2); if (ssao) ssao.setSize(Math.round(w * pr * .6), Math.round(h * pr * .6));
  fxaa.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr)); grade.uniforms.uRes.value.set(w, h);
  cam.aspect = farCam.aspect = w / h; cam.fov = farCam.fov = S.fov; cam.updateProjectionMatrix(); farCam.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ---------------------------------------------------------------- lights
const hemi = new T.HemisphereLight(0x3a4670, 0x0a0a12, .38); scene.add(hemi);
const moon = new T.DirectionalLight(0x9fb2e8, .42); moon.castShadow = true;
moon.shadow.mapSize.set(1024, 1024); Object.assign(moon.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 300 });
moon.shadow.bias = -0.0004; moon.shadow.normalBias = .04; scene.add(moon, moon.target);
const LP = []; for (let i = 0; i < 6; i++) { const l = new T.PointLight(0xffa04a, 0, 20, 2); scene.add(l); LP.push(l) }
const flashL = new T.PointLight(0xffd08a, 0, 14, 2); scene.add(flashL);
const DYN = []; for (let i = 0; i < 2; i++) { const l = new T.PointLight(0xff7a2a, 0, 16, 2); scene.add(l); DYN.push(l) }

// sky dome: city-glow horizon under snow cloud
const sky = new T.Mesh(new T.SphereGeometry(4500, 32, 16), new T.ShaderMaterial({
  side: T.BackSide, depthWrite: false, fog: false,
  uniforms: { uT: { value: 0 } },
  vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform float uT;varying vec3 vP;
  float h(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}
  void main(){vec3 d=normalize(vP);float y=d.y;
   vec3 hor=vec3(.36,.22,.28),mid=vec3(.09,.1,.17),top=vec3(.02,.025,.05);
   vec3 c=mix(hor,mid,smoothstep(-.02,.18,y));c=mix(c,top,smoothstep(.18,.7,y));
   float cl=sin(d.x*7.+uT*.02)*sin(d.z*5.-uT*.015)*.5+.5;c+=vec3(.05,.035,.05)*cl*smoothstep(.05,.4,y)*(1.-smoothstep(.4,.9,y));
   gl_FragColor=vec4(c,1.);}`
}));
scene.add(sky); toFar(sky);

// ---------------------------------------------------------------- loading
const LOAD = { done: 0, total: 0, bytes: 0, bytesTotal: 13.7e6 };
function prog(t) { const f = LOAD.total ? LOAD.done / LOAD.total : 0, fb = Math.min(1, LOAD.bytes / LOAD.bytesTotal); $('loadbar').style.width = Math.round((f * .5 + fb * .5) * 100) + '%'; if (t) $('loadt').textContent = t }
const tl = new T.TextureLoader();
function tex(url, srgb) { LOAD.total++; return new Promise(res => tl.load(url, t => { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = MAXANI; if (srgb) t.encoding = T.sRGBEncoding; LOAD.done++; prog(); res(t) }, undefined, () => { LOAD.done++; res(null) })) }
async function texSet(id) { const [d, a, n] = await Promise.all([tex(`assets/tex/${id}_diff.jpg`), tex(`assets/tex/${id}_arm.jpg`), tex(`assets/tex/${id}_nor.jpg`)]); return { d, a, n } }

// triplanar PBR material: world-space mapping so voxel walls tile seamlessly and stay consistent after destruction
function triMat(set, o) {
  o = Object.assign({ scale: .5, snow: 0, rough: 1, metal: 0, env: .3, tint: 0xffffff, nstr: 1 }, o || {});
  const m = new T.MeshStandardMaterial({ color: o.tint, roughness: o.rough, metalness: o.metal, envMapIntensity: o.env });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { tD: { value: set.d }, tA: { value: set.a }, tN: { value: set.n }, uS: { value: o.scale }, uSnow: { value: o.snow }, uNs: { value: o.nstr } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;varying vec3 vWN;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>
      vec4 wq=vec4(transformed,1.);
      #ifdef USE_INSTANCING
      wq=instanceMatrix*wq;
      #endif
      wq=modelMatrix*wq;vWP=wq.xyz;vWN=normalize(mat3(modelMatrix)*objectNormal);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tD,tA,tN;uniform float uS,uSnow,uNs;varying vec3 vWP;varying vec3 vWN;\nfloat th(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat tn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(th(i),th(i+vec2(1,0)),f.x),mix(th(i+vec2(0,1)),th(i+vec2(1,1)),f.x),f.y);}')
      .replace('#include <map_fragment>', `vec3 tbw=pow(abs(vWN),vec3(4.));tbw/=dot(tbw,vec3(1.));
      vec2 tuX=vWP.zy*uS,tuY=vWP.xz*uS,tuZ=vWP.xy*uS;
      vec3 tcol=texture2D(tD,tuX).rgb*tbw.x+texture2D(tD,tuY).rgb*tbw.y+texture2D(tD,tuZ).rgb*tbw.z;
      vec3 tarm=texture2D(tA,tuX).rgb*tbw.x+texture2D(tA,tuY).rgb*tbw.y+texture2D(tA,tuZ).rgb*tbw.z;
      diffuseColor.rgb*=pow(tcol,vec3(2.2))*mix(1.,tarm.r,.75);
      float tsn=uSnow*smoothstep(.55,.9,vWN.y+(tn(vWP.xz*3.)-.5)*.3);
      tsn=max(tsn,uSnow*.35*smoothstep(.75,.95,tn(vWP.xz*.6+vWP.y*.2))*step(.5,vWN.y+.6));`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.66,.76),tsn);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness*tarm.g,.6,tsn);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=metalness*tarm.b*(1.-tsn);')
      .replace('#include <normal_fragment_maps>', `vec3 tN0=normalize(vWN);
      vec3 nX=texture2D(tN,tuX).xyz*2.-1.,nY=texture2D(tN,tuY).xyz*2.-1.,nZ=texture2D(tN,tuZ).xyz*2.-1.;
      nX.xy*=uNs*(1.-tsn);nY.xy*=uNs*(1.-tsn);nZ.xy*=uNs*(1.-tsn);
      nX=vec3(nX.xy+tN0.zy,abs(nX.z)*tN0.x);nY=vec3(nY.xy+tN0.xz,abs(nY.z)*tN0.y);nZ=vec3(nZ.xy+tN0.xy,abs(nZ.z)*tN0.z);
      vec3 twn=normalize(nX.zyx*tbw.x+nY.xzy*tbw.y+nZ.xyz*tbw.z);
      normal=normalize((viewMatrix*vec4(twn,0.)).xyz);`);
  };
  m.customProgramCacheKey = () => 'tri' + o.scale + o.snow + o.nstr;
  return m;
}
// glass: dark reflective panes; instance colour = interior light (emissive)
function glassMat() { return ARCH.glassMat() }

// ---------------------------------------------------------------- voxels
const VOX = new Map(), key = (x, y, z) => ((x + 512) * 1024 + (y + 16)) * 1024 + (z + 512);
const solid = (x, y, z) => y < 0 || VOX.has(key(x, y, z));
const M4 = new T.Matrix4(), ZERO = new T.Matrix4().makeScale(0, 0, 0), COL = new T.Color(), BOX = new T.BoxGeometry(1, 1, 1);
const VT = { BRICK: 0, CONC: 1, GLASS: 2, SNOW: 3, METAL: 4 };
let MATS = [];
// ---- chunked voxel meshing: only exposed faces, per-vertex ambient occlusion, chunks rebuilt when edited
const CS = 16, CHK = new Map();
const ckey = (cx, cy, cz) => ((cx + 512) * 64 + (cy + 4)) * 2048 + (cz + 512);
function chunkAt(x, y, z) { const cx = Math.floor(x / CS), cy = Math.floor(y / CS), cz = Math.floor(z / CS), k = ckey(cx, cy, cz); let c = CHK.get(k); if (!c) { c = { cx, cy, cz, keys: new Set(), mesh: null, dirty: true }; CHK.set(k, c) } return c }
function dirtyAround(x, y, z) { const m = v => ((v % CS) + CS) % CS; chunkAt(x, y, z).dirty = true; const lx = m(x), ly = m(y), lz = m(z);
  if (lx === 0) chunkAt(x - 1, y, z).dirty = true; if (lx === CS - 1) chunkAt(x + 1, y, z).dirty = true; if (lz === 0) chunkAt(x, y, z - 1).dirty = true; if (lz === CS - 1) chunkAt(x, y, z + 1).dirty = true; if (ly === 0 && y > 0) chunkAt(x, y - 1, z).dirty = true; if (ly === CS - 1) chunkAt(x, y + 1, z).dirty = true }
const B = [];
function addVox(x, y, z, t, col, b) {
  const k = key(x, y, z); if (VOX.has(k)) return false;
  VOX.set(k, { t, b, x, y, z, c: col }); chunkAt(x, y, z).keys.add(k); dirtyAround(x, y, z); if (b >= 0) B[b].keys.add(k); return true;
}
// faces: normal, tangent u, tangent v, origin corner (unit cube)
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(n => {
  const ax = n.findIndex(v => v !== 0), u = [0, 0, 0], v = [0, 0, 0]; u[(ax + 1) % 3] = 1; v[(ax + 2) % 3] = 1;
  const o = n.map(c => c > 0 ? 1 : 0); let cs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const P = cs.map(([a, b2]) => [o[0] + u[0] * a + v[0] * b2, o[1] + u[1] * a + v[1] * b2, o[2] + u[2] * a + v[2] * b2]);
  const e1 = P[1].map((q, i) => q - P[0][i]), e2 = P[2].map((q, i) => q - P[0][i]); const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) cs = [cs[0], cs[3], cs[2], cs[1]];
  return { n, u, v, o, cs };
});
const AOF = [.42, .62, .8, 1];
function buildChunk(c) {
  const per = MATS.map(() => ({ p: [], n: [], c: [], i: [] }));
  for (const k of c.keys) { const vx = VOX.get(k); if (!vx) continue; const { x, y, z } = vx; const col = COL.set(vx.c), r = col.r, g = col.g, bl = col.b;
    for (const F of FACES) { const nx = x + F.n[0], ny = y + F.n[1], nz = z + F.n[2]; if (ny >= 0 && VOX.has(key(nx, ny, nz))) continue; if (ny < 0) continue;
      const A = per[vx.t], base = A.p.length / 3, ao = [];
      for (const [a, b2] of F.cs) {
        const px = x + F.o[0] + F.u[0] * a + F.v[0] * b2, py = y + F.o[1] + F.u[1] * a + F.v[1] * b2, pz = z + F.o[2] + F.u[2] * a + F.v[2] * b2;
        A.p.push(px, py, pz); A.n.push(F.n[0], F.n[1], F.n[2]);
        let f = 1; if (vx.t !== VT.GLASS) { const su = a ? 1 : -1, sv = b2 ? 1 : -1;
          const s1 = solid(nx + F.u[0] * su, ny + F.u[1] * su, nz + F.u[2] * su) ? 1 : 0, s2 = solid(nx + F.v[0] * sv, ny + F.v[1] * sv, nz + F.v[2] * sv) ? 1 : 0, cc = solid(nx + F.u[0] * su + F.v[0] * sv, ny + F.u[1] * su + F.v[1] * sv, nz + F.u[2] * su + F.v[2] * sv) ? 1 : 0;
          const lv = s1 && s2 ? 0 : 3 - s1 - s2 - cc; f = AOF[lv]; ao.push(lv) } else ao.push(3);
        A.c.push(r * f, g * f, bl * f);
      }
      if (ao[0] + ao[2] < ao[1] + ao[3]) A.i.push(base + 1, base + 2, base + 3, base + 1, base + 3, base); else A.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } }
  const pos = [], nor = [], colr = [], idx = [], groups = []; per.forEach((A, mi) => { if (!A.i.length) return; const off = pos.length / 3, start = idx.length; pos.push(...A.p); nor.push(...A.n); colr.push(...A.c); for (const q of A.i) idx.push(q + off); groups.push([start, A.i.length, mi]) });
  if (c.mesh) { scene.remove(c.mesh); c.mesh.geometry.dispose(); c.mesh = null }
  if (!idx.length) return;
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(colr, 3));
  g.setIndex(pos.length / 3 > 65535 ? new T.Uint32BufferAttribute(idx, 1) : new T.Uint16BufferAttribute(idx, 1)); groups.forEach(([s0, n0, mi]) => g.addGroup(s0, n0, mi)); g.computeBoundingSphere();
  const m = new T.Mesh(g, MATS); m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m); c.mesh = m;
}
// facade detail tied to voxels: frames, sills, awnings, cornice ledges (hidden when their voxel is destroyed)
const DECOS = [], DECO = new Map();
function buildDecor() { ARCH.buildDecor() } // js/arch.js: window surrounds, shopfronts, cornices, snow, icicles, painted signs
// interiors: furniture from the lexicon, instanced per part; shops get shelves and stock, homes get beds and tables
const PROPS = [], FIXT = [];
function furnish() {
  const T0 = {}; ['table', 'chair', 'bed', 'desk', 'shelf', 'box', 'television', 'lamp', 'bag', 'computer', 'bottle', 'basket'].forEach(w => { const a = LIB.get(w); if (a && a.parts && a.parts.length) T0[w] = a });
  const place = {}; Object.keys(T0).forEach(w => place[w] = []);
  const add = (w, x, y, z, rot) => { if (place[w]) place[w].push([x, y, z, rot]) };
  B.forEach(b => { if (b.tall || !b.inside.size || Math.hypot((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2) > 60) return;
    const shop = b.infill ? Math.random() < .55 : b.wall.length && Math.random() < .5;
    const floors = [0]; for (let f = 4; f < b.H - 1; f += 4) floors.push(f + 1);
    const cells = [...b.inside].map(dk).filter(([x, z]) => !(b.stair && z === b.stair.z && x >= b.stair.x - 1 && x < b.stair.x + 5));
    floors.forEach((fy, fi) => { if (fi > 0) return;
      if (cells.length) { const [lx, lz] = cells[Math.floor(srnd() * cells.length)]; const cy = fi === 0 ? 3.95 : fy + 2.95; const live = srnd() < .55, cool = srnd() < .4; FIXT.push([lx + .5, cy, lz + .5, live, cool]); if (live) SPOTS.emitters.push({ p: V(lx + .5, cy - .4, lz + .5), c: cool ? 0xbfe0ff : 0xffcf90, i: 2.6, d: 15, flick: cool && srnd() < .35 }) }
      const free = cells.filter(([x, z]) => !solid(x, fy, z) && !solid(x, fy + 1, z) && (fy === 0 || solid(x, fy - 1, z)));
      const n = Math.min(free.length, Math.round(Math.sqrt(free.length) * (shop ? .9 : .6)));
      for (let i = 0; i < n; i++) { const [x, z] = free[Math.floor(srnd() * free.length)]; const rot = Math.floor(srnd() * 4) * Math.PI / 2, r = srnd();
        const wall = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => solid(x + dx, fy + 1, z + dz));
        if (shop && fi === 0) { if (wall && r < .5) add('shelf', x + .5, fy, z + .5, rot); else if (r < .75) { add('box', x + .5, fy, z + .5, rot); if (srnd() < .4) add('box', x + .5, fy + .4, z + .5, rot + .4) } else add('basket', x + .5, fy, z + .5, rot) }
        else { if (r < .14) add('bed', x + .5, fy, z + .5, rot); else if (r < .32) { add('table', x + .5, fy, z + .5, rot); add('chair', x + .5 + Math.cos(rot) * .7, fy, z + .5 + Math.sin(rot) * .7, rot + Math.PI); if (srnd() < .5) add('bottle', x + .5, fy + .78, z + .5, rot) } else if (r < .45) { add('desk', x + .5, fy, z + .5, rot); add('computer', x + .5, fy + .76, z + .5, rot) } else if (r < .55 && wall) add('shelf', x + .5, fy, z + .5, rot); else if (r < .65) add('television', x + .5, fy, z + .5, rot); else if (r < .75) add('lamp', x + .5, fy, z + .5, rot); else if (r < .85) add('bag', x + .5, fy, z + .5, rot); else add('chair', x + .5, fy, z + .5, rot) } } }) });
  const one = V(1, 1, 1), q = new T.Quaternion(), M2 = new T.Matrix4(), M3 = new T.Matrix4();
  for (const w in T0) { const list = place[w]; if (!list.length) continue; const a = T0[w];
    const ph = PHW[w] && lowOf(PHW[w]);
    if (ph) { ph.updateMatrixWorld(true); const bb = new T.Box3().setFromObject(ph); const lift = -bb.min.y;
      ph.traverse(o => { if (!o.isMesh) return; const im = new T.InstancedMesh(o.geometry, o.material, list.length); im.castShadow = false; im.receiveShadow = true; im.frustumCulled = false;
        list.forEach(([x, y, z, rot], i) => { q.setFromAxisAngle(V(0, 1, 0), rot); M2.compose(V(x, y + lift, z), q, one); M3.multiplyMatrices(M2, o.matrixWorld); im.setMatrixAt(i, M3) });
        scene.add(im); list.forEach(([x, y, z], i) => PROPS.push({ p: V(x, y + .4, z), im, i })) });
      continue }
    const tmp = buildAsset(a), bb = new T.Box3().setFromObject(tmp), sz = bb.getSize(V(0, 0, 0)), m = Math.max(sz.x, sz.y, sz.z) || 1;
    const sc = Math.min(1, Math.max(.15, a.size || 1) / m) * (w === 'bed' ? 1 : 1), lift = -bb.min.y * sc;
    tmp.children.forEach(part => { part.updateMatrix(); const im = new T.InstancedMesh(part.geometry, part.material, list.length); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      list.forEach(([x, y, z, rot], i) => { q.setFromAxisAngle(V(0, 1, 0), rot); M2.compose(V(x, y + lift, z), q, V(sc, sc, sc)); M3.multiplyMatrices(M2, part.matrix); im.setMatrixAt(i, M3) });
      scene.add(im); list.forEach(([x, y, z], i) => PROPS.push({ p: V(x, y + .4, z), im, i })) });
  }
  // ceiling fixtures: lit or dead
  const fm = new T.InstancedMesh(new T.BoxGeometry(1.1, .05, .22), new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), FIXT.length); fm.instanceColor = new T.InstancedBufferAttribute(new Float32Array(FIXT.length * 3), 3);
  FIXT.forEach(([x, y, z, live, cool], i) => { fm.setMatrixAt(i, M4.makeTranslation(x, y, z)); fm.setColorAt(i, live ? (cool ? COL.setRGB(1.8, 2.3, 2.6) : COL.setRGB(2.6, 2.1, 1.4)) : COL.setRGB(.06, .06, .07)) }); scene.add(fm);
  console.log('props', Object.values(place).reduce((a, l) => a + l.length, 0), 'fixtures', FIXT.length);
}
function remVox(x, y, z) { const dd = DECO.get(key(x, y, z)); if (dd) { dd.forEach(([im, i]) => { im.setMatrixAt(i, ZERO); im.instanceMatrix.needsUpdate = true }); DECO.delete(key(x, y, z)) }
  if (MARKS.length) { const kk = key(x, y, z); for (let i = MARKS.length - 1; i >= 0; i--) if (MARKS[i].userData.k === kk) { scene.remove(MARKS[i]); MARKS.splice(i, 1) } }
  return remVox0(x, y, z) }
function remVox0(x, y, z) { const k = key(x, y, z), c = VOX.get(k); if (!c) return null; VOX.delete(k); chunkAt(x, y, z).keys.delete(k); dirtyAround(x, y, z); if (c.b >= 0) B[c.b].keys.delete(k); return c }
function flush(all) { const t0 = performance.now(); for (const c of CHK.values()) { if (!c.dirty) continue; c.dirty = false; buildChunk(c); if (!all && performance.now() - t0 > 4) break } }

// ---------------------------------------------------------------- city build
const D = {}; // district data + derived
const SPOTS = { shards: [], lamps: [], signs: [], emitters: [] };
const BRICKS = [0xffffff, 0xf2e3c4, 0xc7b8a8, 0x9a8f8a, 0xe8d3c0, 0xb5a69a];
const LEVELS = ['bayview', 'line2', 'path', 'street'];
const LEVEL = (() => { const q = new URLSearchParams(location.search).get('level'); let l = q; try { l = l || localStorage.getItem('scrawl6-level') } catch (e) {} return LEVELS.includes(l) ? l : 'bayview' })();
const UNDER = LEVEL !== 'street'; let LVL = null, SSYN = null, liftK = 0;
const districtName = {bayview:'Bayview', line2:'Line 2', path:'The PATH', street:'Queen & Spadina'}[LEVEL];
$('route').textContent = 'Toronto  /  ' + districtName;
$('brief').textContent = UNDER
  ? 'Hold the platform for three waves. Take the stairs to the surface and bring your gear to Queen & Spadina.'
  : 'Reach wave five, call for rescue at the radio and hold the flare. Press T to write your first item for free.';
$('loadt').textContent = 'Loading ' + districtName + '…';
farPass.enabled = !UNDER;
renderPass.clear = UNDER;
const RMAX = UNDER ? 140 : 80, VRAD = 96;

function pip(x, z, pts) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c } return c }

const ik = (x, z) => (x + 2048) * 4096 + (z + 2048), dk = c => [Math.floor(c / 4096) - 2048, (c % 4096) - 2048];
function segDist(px, pz, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1; const t = clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / L2, 0, 1); return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t) }
function buildDistrict(dist) {
  D.data = dist; const shopPts = dist.retail;
  const cells = [], stats = { wall: 0, glass: 0, floor: 0, roof: 0, infill: 0 }, occ = new Set();
  // road clearance grid (1 m): distance from the kerb line, so nothing is built on a street
  const segs = []; dist.roads.forEach(r => { const hw = Math.max(6, r.l * 3.3) / 2; for (let i = 1; i < r.pts.length; i++) segs.push([r.pts[i - 1], r.pts[i], hw]) });
  const RG = RMAX + 12, kerb = new Map();
  const kerbAt = (x, z) => { const k = ik(x, z); let v = kerb.get(k); if (v === undefined) { v = 1e9; for (const [a, b, hw] of segs) { const d = segDist(x + .5, z + .5, a, b) - hw; if (d < v) v = d } kerb.set(k, v) } return v };
  function voxelize(bd, infill) {
    const xs = bd.pts.map(p => p[0]), zs = bd.pts.map(p => p[1]);
    const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs)), z0 = Math.floor(Math.min(...zs)), z1 = Math.ceil(Math.max(...zs));
    const inside = new Set();
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) if (Math.hypot(x, z) < VRAD && !occ.has(ik(x, z)) && pip(x + .5, z + .5, bd.pts) && kerbAt(x, z) > .5) inside.add(ik(x, z));
    if (inside.size < 6) return;
    inside.forEach(c => occ.add(c));
    const area = inside.size, floors = area < 900;
    const shop = infill ? Math.random() < .55 : shopPts.some(s => s[0] >= x0 - 6 && s[0] <= x1 + 6 && s[1] >= z0 - 6 && s[1] <= z1 + 6);
    const st = ARCH.style(bd, { infill, shop, area, x0, z0 }), H = st.H, tall = st.tall; // facade style: Victorian shop row, brick loft or concrete mid-rise
    const b = B.length; B.push({ keys: new Set(), H, x0, x1, z0, z1, inside, tall, area, wall: [], infill });
    let stair = null;
    if (floors && H > 8) for (const c of inside) { const [x, z] = dk(c); let ok = true; for (let k = -1; k <= 5; k++) if (!inside.has(ik(x + k, z)) || !inside.has(ik(x + k, z - 1)) || !inside.has(ik(x + k, z + 1))) { ok = false; break } if (ok) { stair = { x, z }; break } }
    const isStair = (x, z) => stair && z === stair.z && x >= stair.x && x < stair.x + 4;
    const actx = { inside, occ, ik, kerbAt, cells, b };
    for (const c of inside) {
      const [x, z] = dk(c);
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => !inside.has(ik(x + dx, z + dz))), nb = dirs[0];
      if (nb) {
        B[b].wall.push({ x, z, nx: nb[0], nz: nb[1] });
        ARCH.column(st, x, z, dirs, actx); stats.wall++;
      } else {
        cells.push([x, H - 1, z, VT.SNOW, 0xffffff, b]); stats.roof++;
        if (floors) for (let y = 4; y < H - 1; y += 4) { if (isStair(x, z)) continue; cells.push([x, y, z, VT.CONC, 0x77736e, b]); stats.floor++ }
        if (floors && stair && isStair(x, z)) { const k = x - stair.x; for (let f = 0; f + 4 < H - 1; f += 4) cells.push([x, f + k, z, VT.CONC, 0x6c6862, b]) }
        if (Math.random() < .004 && SPOTS.shards.length < 14) SPOTS.shards.push(V(x + .5, 1.2, z + .5));
      }
    }
    B[b].stair = stair; if (infill) stats.infill++;
  }
  const OUTER = [];
  dist.buildings.forEach(bd => { const cx = bd.pts.reduce((a, p) => a + p[0], 0) / bd.pts.length, cz = bd.pts.reduce((a, p) => a + p[1], 0) / bd.pts.length; if (Math.hypot(cx, cz) < VRAD - 4) voxelize(bd, false); else OUTER.push(bd) });
  // beyond the arena: one merged static mesh with lit-window facades
  const og = []; OUTER.forEach(bd => { try { const sh = new T.Shape(bd.pts.map(p => new T.Vector2(p[0], -p[1]))); const oh = Math.max(6, bd.h || (bd.levels || 3) * 4), g = new T.ExtrudeGeometry(sh, { depth: oh, bevelEnabled: false }); g.rotateX(-Math.PI / 2); og.push(ARCH.outerAttrs(g.toNonIndexed(), bd, oh)) } catch (e) {} });
  if (og.length) { const mg = T.BufferGeometryUtils.mergeBufferGeometries(og.map(g => { g.deleteAttribute('uv'); return g })); const om = new T.Mesh(mg, facadeMat('near')); om.receiveShadow = false; scene.add(om); console.log('outer buildings', og.length) }
  // procedural infill: Victorian brick rows on empty road frontage (OSM has gaps here)
  dist.roads.forEach(r => { const hw = Math.max(6, r.l * 3.3) / 2;
    for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], bb = r.pts[i], L = Math.hypot(bb[0] - a[0], bb[1] - a[1]); if (L < 8) continue; const dx = (bb[0] - a[0]) / L, dz = (bb[1] - a[1]) / L;
      for (let t = 2; t < L - 6; t += 1) for (const side of [-1, 1]) {
        const w = 6 + Math.floor(srnd() * 5), dep = 10 + Math.floor(srnd() * 6), off = hw + 3.3;
        const fx = a[0] + dx * t - dz * side * off, fz = a[1] + dz * t + dx * side * off;
        const nx = -dz * side, nz = dx * side;
        const pts = [[fx, fz], [fx + dx * w, fz + dz * w], [fx + dx * w + nx * dep, fz + dz * w + nz * dep], [fx + nx * dep, fz + nz * dep]];
        if (pts.some(p => Math.hypot(p[0], p[1]) > VRAD - 2)) continue;
        let free = true; for (let u = 0; u <= w && free; u += 1) for (let v = 0; v <= dep && free; v += 1) { const px = Math.floor(fx + dx * u + nx * v), pz = Math.floor(fz + dz * u + nz * v); if (occ.has(ik(px, pz)) || kerbAt(px, pz) < .5) free = false }
        if (!free) continue;
        voxelize({ pts, h: pick([7, 8, 11, 12, 15]) }, true); t += w;
      } } });
  const cnt = [0, 0, 0, 0, 0]; cells.forEach(c => cnt[c[3]]++);
  console.log('voxels', cells.length, cnt, stats, 'buildings', B.length);
  cells.forEach(c => addVox(c[0], c[1], c[2], c[3], c[4], c[5]));
  flush(true);
  buildDecor();
  furnish();
}

// ribbon helper for roads, sidewalks, rails
function ribbon(pts, w, y, off) {
  const pos = [], uv = [], edge = [], idx = []; let len = 0;
  const P = pts.map(p => new T.Vector2(p[0], p[1]));
  for (let i = 0; i < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
    const d = b.clone().sub(a).normalize(), n = new T.Vector2(-d.y, d.x);
    if (i > 0) len += P[i].distanceTo(P[i - 1]);
    const c = P[i].clone().add(n.clone().multiplyScalar(off || 0));
    [[-w / 2, 0], [0, w / 2], [w / 2, 0]].forEach(([o, e], k) => { const q = c.clone().add(n.clone().multiplyScalar(o)); pos.push(q.x, y, q.y); uv.push(len, k / 2); edge.push(e) });
    if (i > 0) { const s = (i - 1) * 3; idx.push(s, s + 3, s + 1, s + 1, s + 3, s + 4, s + 1, s + 4, s + 2, s + 2, s + 4, s + 5) }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('aEdge', new T.Float32BufferAttribute(edge, 1)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function buildStreets(dist, TX) {
  // ground: snow
  const gm = Ground.material('snow');
  const ground = new T.Mesh(new T.PlaneGeometry(9000, 9000), gm); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  // roads: wet asphalt with tyre ruts + kerbed sidewalks (js/ground.js)
  // sidewalks stop where they would cross another road's carriageway
  const RSEG = []; dist.roads.forEach((r, ri) => { const hw = Math.max(6, r.l * 3.3) / 2; for (let i = 1; i < r.pts.length; i++) RSEG.push([r.pts[i - 1], r.pts[i], hw, ri]) });
  const segD = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz || 1, t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L, 0, 1); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) };
  function sidewalkRuns(pts, ri, off) { const D = []; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L)); for (let k = i === 1 ? 0 : 1; k <= n; k++) D.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]) }
    const runs = []; let cur = [];
    D.forEach((p, i) => { const q = D[Math.min(D.length - 1, i + 1)], o = D[Math.max(0, i - 1)], dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1; const sx = p[0] - dz / l * off, sz = p[1] + dx / l * off;
      const inRoad = RSEG.some(([a, b, hw, rj]) => rj !== ri && segD(sx, sz, a, b) < hw + 1.6); if (inRoad) { if (cur.length > 2) runs.push(cur); cur = [] } else cur.push(p) });
    if (cur.length > 2) runs.push(cur); return runs }
  dist.roads.forEach((r, ri) => { const w = Math.max(6, r.l * 3.3); const m = new T.Mesh(Ground.ribbon(r.pts, w, { y: .02 + ri * .002 }), Ground.material('road')); m.receiveShadow = true; scene.add(m);
    [-1, 1].forEach(s => sidewalkRuns(r.pts, ri, s * (w / 2 + 1.5)).forEach(run => { const sm = new T.Mesh(Ground.ribbon(run, 3, { offset: s * (w / 2 + 1.5), kerb: .15, side: s, y: .02 + ri * .002, back: true }), [Ground.material('sidewalk'), Ground.material('curb')]); sm.receiveShadow = true; scene.add(sm) }));
    // lamps along the road
    let acc = 0; for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
      for (let t = 0; t < L; t += 2) { acc += 2; if (acc > 30) { acc = 0; const s = SPOTS.lamps.length % 2 ? 1 : -1; const px = a[0] + dx * t - dz * s * (w / 2 + .8), pz = a[1] + dz * t + dx * s * (w / 2 + .8);
        if (Math.hypot(px, pz) < RMAX + 20 && !solid(Math.floor(px), 1, Math.floor(pz))) SPOTS.lamps.push({ x: px, z: pz, nx: dz * s, nz: -dx * s }) } } }
  });
  // streetcar rails + overhead wire
  const railM = new T.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 1, roughness: .28, envMapIntensity: 1 });
  const wireM = new T.MeshBasicMaterial({ color: 0x07080c });
  dist.rails.forEach(r => { [-.72, .72].forEach(o => { const m = new T.Mesh(ribbon(r, .09, .05, o), railM); scene.add(m) });
    const pts = r.map(p => V(p[0], 5.6, p[1])); if (pts.length > 1) scene.add(new T.Line(new T.BufferGeometry().setFromPoints(pts), new T.LineBasicMaterial({ color: 0x0a0b10 }))) });
  // lamps: poles + heads + fake volumetric cones
  const poleG = new T.CylinderGeometry(.07, .11, 7, 8), armG = new T.BoxGeometry(1.4, .08, .08), headG = new T.BoxGeometry(.6, .14, .3);
  const poleM = new T.MeshStandardMaterial({ color: 0x1a1c22, metalness: .35, roughness: .65 });
  const headM = new T.MeshBasicMaterial({ color: new T.Color(3.2, 1.7, .7), toneMapped: false });
  const coneM = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
    uniforms: { c: { value: new T.Color(1, .55, .22) } },
    vertexShader: 'varying float vY;varying vec3 vN,vV;void main(){vY=uv.y;vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}',
    fragmentShader: 'uniform vec3 c;varying float vY;varying vec3 vN,vV;void main(){float f=pow(abs(dot(vN,vV)),1.5);gl_FragColor=vec4(c*vY*vY*f*.22,1.);}' });
  const coneG = new T.ConeGeometry(2.6, 6.6, 24, 1, true); coneG.translate(0, -3.3, 0);
  const n = SPOTS.lamps.length, IP = new T.InstancedMesh(poleG, poleM, n), IA = new T.InstancedMesh(armG, poleM, n), IH = new T.InstancedMesh(headG, headM, n), IC = new T.InstancedMesh(coneG, coneM, n);
  const q = new T.Quaternion(), sc = V(1, 1, 1);
  SPOTS.lamps.forEach((l, i) => { const ang = Math.atan2(l.nx, l.nz); q.setFromAxisAngle(V(0, 1, 0), ang + Math.PI / 2);
    const hx = l.x + l.nx * 1.2, hz = l.z + l.nz * 1.2;
    IP.setMatrixAt(i, M4.compose(V(l.x, 3.5, l.z), new T.Quaternion(), sc)); IA.setMatrixAt(i, M4.compose(V(l.x + l.nx * .6, 6.95, l.z + l.nz * .6), q, sc));
    IH.setMatrixAt(i, M4.compose(V(hx, 6.9, hz), q, sc)); IC.setMatrixAt(i, M4.compose(V(hx, 6.85, hz), new T.Quaternion(), sc));
    SPOTS.emitters.push({ p: V(hx, 6.3, hz), c: 0xffa04a, i: 2.6, d: 20 }) });
  IP.castShadow = IA.castShadow = true; scene.add(IP, IA, IH, IC);
  // bare winter trees
  const barkM = triMat(TX.conc, { scale: 1.2, snow: 1, tint: 0x3a2e26, rough: 1, nstr: .5 });
  const treeGs = [0, 1, 2].map(() => tree());
  treeGs.forEach((g, k) => { const list = dist.trees.filter((t, i) => i % 3 === k && Math.hypot(t[0], t[1]) < RMAX + 30 && !solid(Math.floor(t[0]), 0, Math.floor(t[1])));
    const im = new T.InstancedMesh(g, barkM, list.length); list.forEach((t, i) => im.setMatrixAt(i, M4.compose(V(t[0], 0, t[1]), new T.Quaternion().setFromAxisAngle(V(0, 1, 0), srnd() * 6), V(1, .85 + srnd() * .4, 1).multiplyScalar(.9 + srnd() * .3))));
    im.castShadow = true; im.receiveShadow = true; scene.add(im);
    list.forEach(t => { const k2 = key(Math.floor(t[0]), 0, Math.floor(t[1])); TREES.add(k2) }) });
}
const TREES = new Set();
function tree() {
  const parts = [];
  function br(p, dir, len, r, depth) {
    const g = new T.CylinderGeometry(r * .7, r, len, 6); g.translate(0, len / 2, 0);
    const q = new T.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize()); g.applyMatrix4(new T.Matrix4().makeRotationFromQuaternion(q)); g.translate(p.x, p.y, p.z); parts.push(g);
    if (depth <= 0 || r < .025) return;
    const end = p.clone().add(dir.clone().normalize().multiplyScalar(len)); const k = depth > 2 ? 3 : 2;
    for (let i = 0; i < k; i++) { const nd = dir.clone().normalize().add(V(srnd() - .5, srnd() * .5, srnd() - .5).multiplyScalar(1.3)).normalize(); br(end, nd, len * (.62 + srnd() * .15), r * .62, depth - 1) }
  }
  br(V(0, 0, 0), V(0, 1, 0), 3.2, .22, 4);
  return T.BufferGeometryUtils.mergeBufferGeometries(parts.map(g => g.toNonIndexed ? g.toNonIndexed() : g));
}

// neon signs placed on real shop locations
const SIGNT = ['麵', '茶', '雪', '藥', '粥', '燒臘', 'PHO', 'NOODLES', 'DUMPLINGS', 'BAKERY', 'FRUIT', 'THRIFT', 'VINYL', 'PHARMACY', 'BAR', 'PAWN', 'CAFÉ', 'HOT POT', 'BUBBLE TEA', '24H', 'KARAOKE', 'HERBAL', 'NO SIGNAL', 'OPEN'];
const SIGNC = ['#ff2a6d', '#2de2e6', '#ff3df2', '#ffb347', '#7cff6a', '#ff5533'];
const SIGNS = [];
function signTex(txt, col, vert) {
  const c = document.createElement('canvas'); c.width = vert ? 128 : 512; c.height = vert ? 512 : 128; const g = c.getContext('2d');
  g.fillStyle = '#06070c'; g.fillRect(0, 0, c.width, c.height);
  g.lineWidth = 5; g.strokeStyle = col; g.shadowColor = col; g.shadowBlur = 16; g.strokeRect(10, 10, c.width - 20, c.height - 20);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (vert) { g.font = 'bold 88px "Chakra Petch", sans-serif'; [...txt].slice(0, 4).forEach((ch, i, a) => { g.shadowBlur = 22; g.fillStyle = col; g.fillText(ch, 64, 256 + (i - (a.length - 1) / 2) * 104); g.shadowBlur = 0; g.fillStyle = '#fff8'; g.fillText(ch, 64, 256 + (i - (a.length - 1) / 2) * 104) }) }
  else { g.font = `bold ${txt.length > 8 ? 54 : 70}px "Chakra Petch", sans-serif`; g.shadowBlur = 24; g.fillStyle = col; g.fillText(txt, 256, 68); g.shadowBlur = 0; g.fillStyle = '#ffffffaa'; g.fillText(txt, 256, 68) }
  const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4; return t;
}
const splashTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c) })();
function placeSigns(dist) {
  dist.retail.forEach((r, i) => {
    if (Math.hypot(r[0], r[1]) > RMAX) return;
    let best = null, bd = 14;
    B.forEach(b => b.wall.forEach(w => { const d = Math.hypot(w.x + .5 - r[0], w.z + .5 - r[1]); if (d < bd && !solid(w.x + w.nx, 1, w.z + w.nz)) { bd = d; best = w } }));
    if (!best || SIGNS.some(s => s.p.distanceTo(V(best.x, 0, best.z)) < 7)) return;
    const txt = SIGNT[(i * 7) % SIGNT.length], col = SIGNC[i % SIGNC.length], vert = txt.length <= 2 || /[^\x00-\x7F]/.test(txt) && i % 2;
    const mat = new T.MeshBasicMaterial({ map: signTex(txt, col, vert), toneMapped: false, side: T.DoubleSide, color: new T.Color(2.2, 2.2, 2.2) });
    const m = new T.Mesh(new T.PlaneGeometry(vert ? 1.3 : Math.min(6, 1.2 + txt.length * .55), vert ? 4.6 : 1.4), mat);
    const ox = best.x + .5 + best.nx * .8, oz = best.z + .5 + best.nz * .8; m.position.set(ox, vert ? 5.6 : 3.5, oz); m.lookAt(ox + best.nx, m.position.y, oz + best.nz);
    if (vert) { m.position.x += best.nx * .9; m.position.z += best.nz * .9; m.rotation.y += Math.PI / 2 }
    scene.add(m);
    const sp = new T.Mesh(new T.PlaneGeometry(7, 7), new T.MeshBasicMaterial({ map: splashTex, color: new T.Color(col).multiplyScalar(.35), transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    sp.rotation.x = -Math.PI / 2; sp.position.set(ox + best.nx * 2.5, .16, oz + best.nz * 2.5); scene.add(sp);
    const s = { p: V(ox, 3.5, oz), m: mat, flick: Math.random() < .2, col }; SIGNS.push(s);
    SPOTS.emitters.push({ p: V(ox + best.nx * 1.5, 3, oz + best.nz * 1.5), c: new T.Color(col).getHex(), i: 1.6, d: 14, sign: s });
  });
}

// far skyline: dead towers with a few survivor-lit windows
function facadeMat(kind) { return ARCH.facadeMat(kind) } // js/arch.js: anti-aliased procedural windows
function loadSkyline() {
  return new Promise(async res => {
    try {
      const r = await fetch(AURL('assets/city/skyline.glb')); const total = +r.headers.get('Content-Length') || LOAD.bytesTotal; LOAD.bytesTotal = total;
      const rd = r.body.getReader(), chunks = []; for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); LOAD.bytes += value.length; prog(`Loading the skyline… ${(LOAD.bytes / 1e6).toFixed(1)} of ${(total / 1e6).toFixed(1)} MB`) }
      const buf = new Uint8Array(LOAD.bytes); let o = 0; chunks.forEach(c => { buf.set(c, o); o += c.length });
      await MeshoptDecoder.ready;
      const gl = new T.GLTFLoader(); gl.setMeshoptDecoder(MeshoptDecoder);
      gl.parse(buf.buffer, '', g => {
        const M = { facade: facadeMat('facade'), glass: facadeMat('glass'), ground: new T.MeshStandardMaterial({ color: 0x6c7180, roughness: .95 }), water: new T.MeshStandardMaterial({ color: 0x0c1118, roughness: .12, metalness: .6, envMapIntensity: 1.2 }), cn: new T.MeshStandardMaterial({ color: 0x8b8b92, roughness: .8 }), lamp: new T.MeshBasicMaterial({ color: new T.Color(1.6, .9, .5), toneMapped: false }) };
        let cnBox = null;
        g.scene.traverse(o => { if (!o.isMesh) return; const n = (o.material && o.material.name) || '';
          if (/cnTower/.test(n)) { o.material = M.cn; cnBox = new T.Box3().setFromObject(o) }
          else if (/glass|window|mintglass|skylight|palmGlass|campusWindows/i.test(n)) o.material = M.glass;
          else if (/lake|pond|Pool|water/i.test(n)) o.material = M.water;
          else if (/asphalt|beach|sand|grass|path|parking|square|Pavers|hedge|drain|gutter|boatShadow|skates|rim|seam/i.test(n)) o.material = M.ground;
          else if (/led|beacon|Bulb|Glow|Lights|light|amber|screens/i.test(n)) o.material = M.lamp;
          else o.material = M.facade;
          o.castShadow = false; o.receiveShadow = false; o.matrixAutoUpdate = false; o.updateMatrix() });
        // merge the skyline into one mesh per material: ~5 draws instead of ~110
        g.scene.updateMatrixWorld(true); const groups = new Map();
        g.scene.traverse(o => { if (!o.isMesh) return; const src = o.geometry, pa = src.attributes.position, na = src.attributes.normal; const n = pa.count;
          const P2 = new Float32Array(n * 3), N2 = new Float32Array(n * 3); for (let i = 0; i < n; i++) { P2[i * 3] = pa.getX(i); P2[i * 3 + 1] = pa.getY(i); P2[i * 3 + 2] = pa.getZ(i); if (na) { N2[i * 3] = na.getX(i); N2[i * 3 + 1] = na.getY(i); N2[i * 3 + 2] = na.getZ(i) } }
          const ng = new T.BufferGeometry(); ng.setAttribute('position', new T.BufferAttribute(P2, 3)); ng.setAttribute('normal', new T.BufferAttribute(N2, 3)); if (src.index) ng.setIndex(new T.BufferAttribute(Uint32Array.from(src.index.array), 1)); ng.applyMatrix4(o.matrixWorld); if (!na) ng.computeVertexNormals();
          const k = o.material.uuid; if (!groups.has(k)) groups.set(k, { m: o.material, g: [] }); groups.get(k).g.push(ng) });
        groups.forEach(({ m, g: gs }) => { const mg = T.BufferGeometryUtils.mergeBufferGeometries(gs); const mesh = new T.Mesh(mg, m); mesh.matrixAutoUpdate = false; scene.add(mesh); toFar(mesh) });
        if (cnBox) { const c = cnBox.getCenter(V(0, 0, 0)); [[cnBox.max.y - 2], [cnBox.max.y * .62], [cnBox.max.y * .45], [cnBox.max.y * .25]].forEach(([y], i) => { const b = new T.Mesh(new T.SphereGeometry(i ? 1.6 : 2.2, 12, 8), new T.MeshBasicMaterial({ color: new T.Color(6, .3, .3), toneMapped: false, fog: false })); b.position.set(c.x, y, c.z); scene.add(b); toFar(b); BEACONS.push(b) }) }
        res();
      }, () => res());
    } catch (e) { console.warn('skyline failed', e); res() }
  });
}
const BEACONS = [];
let ENVT = null;
function envAll() { if (!ENVT) return; scene.traverse(o => { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { if (m && m.isMeshStandardMaterial && !m.envMap && !m.userData.noEnv && (m.metalness > .45 || m.roughness < .2)) { m.envMap = ENVT; if (m.metalness > .45 && m.roughness > .15) m.envMapIntensity = Math.min(m.envMapIntensity, .35); m.needsUpdate = true } }) }) }

// snow: two layers of soft flakes that follow the camera
const flakeTex0 = 0;
const flakeTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'); const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.4, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return new T.CanvasTexture(c) })();
const SN = 3000, snowPos = new Float32Array(SN * 3), snowVel = new Float32Array(SN);
for (let i = 0; i < SN; i++) { snowPos[i * 3] = rnd(-45, 45); snowPos[i * 3 + 1] = rnd(0, 40); snowPos[i * 3 + 2] = rnd(-45, 45); snowVel[i] = rnd(.9, 2.2) }
const snowG = new T.BufferGeometry(); snowG.setAttribute('position', new T.BufferAttribute(snowPos, 3));
const snow = new T.Points(snowG, new T.PointsMaterial({ size: .11, map: flakeTex, transparent: true, depthWrite: false, opacity: .9, color: 0xdfe8ff })); snow.frustumCulled = false; if (!UNDER) scene.add(snow);

// steam from vents
const STEAM = [];
const steamM = new T.SpriteMaterial({ map: flakeTex, color: 0x6c7488, transparent: true, opacity: .12, depthWrite: false });

// ---------------------------------------------------------------- debris
const CH = 600, chips = new T.InstancedMesh(new T.DodecahedronGeometry(.07, 0), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .9, flatShading: true }), CH);
chips.instanceColor = new T.InstancedBufferAttribute(new Float32Array(CH * 3), 3); chips.frustumCulled = false; chips.castShadow = true; scene.add(chips);
const chipD = []; for (let i = 0; i < CH; i++) { chipD.push({ l: 0, p: V(0, 0, 0), v: V(0, 0, 0) }); chips.setMatrixAt(i, ZERO) }
let chipI = 0;
const CHIPC = [0x8a5040, 0x8c8880, 0x1a2030, 0xd8dde6, 0x6a5040];
function chip(p, c, n, sc) { for (let k = 0; k < n; k++) { const d = chipD[chipI]; d.s = (sc || 1) * rnd(.6, 1.2); d.l = rnd(.8, 1.8); d.p.copy(p); d.v.set(rnd(-4, 4), rnd(1, 6), rnd(-4, 4)); chips.setColorAt(chipI, COL.set(c)); chipI = (chipI + 1) % CH } chips.instanceColor.needsUpdate = true }
const DN = 700, debM = new T.InstancedMesh(new T.DodecahedronGeometry(.6, 0), new T.MeshStandardMaterial({ color: 0x9a9a9a, roughness: .95, flatShading: true }), DN);
debM.instanceColor = new T.InstancedBufferAttribute(new Float32Array(DN * 3), 3); debM.frustumCulled = false; debM.castShadow = true; debM.receiveShadow = true; scene.add(debM);
const DEB = []; for (let i = 0; i < DN; i++) { DEB.push({ l: 0, p: V(0, 0, 0), v: V(), r: new T.Euler(), w: V() }); debM.setMatrixAt(i, ZERO) } let debI = 0;
function fallChunk(c) { const d = DEB[debI]; debI = (debI + 1) % DN; d.l = rnd(6, 10); d.p.set(c.x + .5, c.y + .5, c.z + .5); d.v.set(rnd(-1, 1), 0, rnd(-1, 1)); d.r.set(0, 0, 0); d.w.set(rnd(-2, 2), rnd(-2, 2), rnd(-2, 2)); d.s = c.t === VT.GLASS ? .3 : rnd(.55, 1); debM.setColorAt(debI ? debI - 1 : DN - 1, COL.set(c.c).multiplyScalar(c.t === VT.BRICK ? .55 : .7)); debM.instanceColor.needsUpdate = true }
// dust clouds
const DUST = [], dustM = new T.SpriteMaterial({ map: null, color: 0x8a8070, transparent: true, depthWrite: false, opacity: .5 });
function dust(p, r) { for (let i = 0; i < Math.min(9, 3 + r * 2); i++) { let d = DUST.find(d => d.l <= 0); if (!d) { if (DUST.length > 70) break; d = { s: new T.Sprite(dustM.clone()) }; d.s.material.map = flakeTex; scene.add(d.s); DUST.push(d) } d.l = d.L = rnd(3, 5.5); d.s.position.copy(p).add(V(rnd(-r, r) * .7, rnd(0, r * .6), rnd(-r, r) * .7)); d.v = V(rnd(-1, 1), rnd(.3, 1.2), rnd(-1, 1)); d.g = rnd(1.5, 3) * (r / 2 + .5); d.s.scale.setScalar(r * .6 + 1); d.s.visible = true } }

let scrap = 0;
function settle(bs) {
  bs.forEach(b => { const Sk = B[b].keys; if (!Sk.size) return; const seen = new Set(), q = [];
    Sk.forEach(k => { const c = VOX.get(k); if (c && c.y === 0) { seen.add(k); q.push(c) } });
    while (q.length) { const c = q.pop(); for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const k = key(c.x + dx, c.y + dy, c.z + dz); if (!seen.has(k) && Sk.has(k)) { seen.add(k); q.push(VOX.get(k)) } } }
    const drop = []; Sk.forEach(k => { if (!seen.has(k)) drop.push(VOX.get(k)) });
    if (drop.length) { drop.forEach(c => { remVox(c.x, c.y, c.z); fallChunk(c) }); if (drop.length > 20) { const mid = drop[Math.floor(drop.length / 2)]; dust(V(mid.x, Math.max(2, mid.y * .5), mid.z), Math.min(10, 3 + Math.sqrt(drop.length) * .4)); msg(`Collapse: ${drop.length} blocks`); noise(V(drop[0].x, drop[0].y, drop[0].z), 60); AU.boom(.6, V(drop[0].x, drop[0].y, drop[0].z)); shake(.5) } } });
}
function blast(p, r, gain) {
  if (LVL) LVL.hit(p, V(0, 1, 0), 3 * r, r * 1.6);
  const bs = new Set(); let n = 0; const R2 = r * r;
  for (let x = Math.floor(p.x - r); x <= Math.floor(p.x + r); x++) for (let y = Math.max(0, Math.floor(p.y - r)); y <= Math.floor(p.y + r); y++) for (let z = Math.floor(p.z - r); z <= Math.floor(p.z + r); z++) {
    if ((x + .5 - p.x) ** 2 + (y + .5 - p.y) ** 2 + (z + .5 - p.z) ** 2 > R2) continue; const c = remVox(x, y, z);
    if (c) { n++; if (c.b >= 0) bs.add(c.b); if (n < 40) chip(V(x + .5, y + .5, z + .5), c.t === VT.GLASS ? 0x9fb4c8 : c.t === VT.BRICK ? 0x7a4636 : 0x8c8880, c.t === VT.GLASS ? 4 : 2); if (c.t === VT.GLASS && n < 6) AU.glass(V(x, y, z)) }
  }
  if (r >= .9) PROPS.forEach(pr => { if (!pr.gone && pr.p.distanceTo(p) < r + .4) { pr.gone = 1; pr.im.setMatrixAt(pr.i, ZERO); pr.im.instanceMatrix.needsUpdate = true; if (n < 60) chip(pr.p, 0x6a5040, 2) } });
  if (gain !== false) scrap = Math.min(99, scrap + Math.ceil(n / 2)); settle(bs); return n;
}
function cast(o, d, max) {
  let x = Math.floor(o.x), y = Math.floor(o.y), z = Math.floor(o.z);
  const sx = Math.sign(d.x), sy = Math.sign(d.y), sz = Math.sign(d.z), tdx = d.x ? Math.abs(1 / d.x) : 1e9, tdy = d.y ? Math.abs(1 / d.y) : 1e9, tdz = d.z ? Math.abs(1 / d.z) : 1e9;
  let tx = d.x ? (sx > 0 ? x + 1 - o.x : o.x - x) * tdx : 1e9, ty = d.y ? (sy > 0 ? y + 1 - o.y : o.y - y) * tdy : 1e9, tz = d.z ? (sz > 0 ? z + 1 - o.z : o.z - z) * tdz : 1e9, t = 0, n = [0, 1, 0];
  for (let i = 0; i < 500 && t <= max; i++) { if (solid(x, y, z)) return { t, x, y, z, n, g: y < 0 }; if (tx < ty && tx < tz) { x += sx; t = tx; tx += tdx; n = [-sx, 0, 0] } else if (ty < tz) { y += sy; t = ty; ty += tdy; n = [0, -sy, 0] } else { z += sz; t = tz; tz += tdz; n = [0, 0, -sz] } }
  return null;
}
const los = (a, b) => { const d = b.clone().sub(a), L = d.length(); d.normalize(); const h = cast(a, d, L); return !h || h.t >= L - .3 };

// ---------------------------------------------------------------- audio (procedural)
const AU = {
  ctx: null, out: null, nb: null, rev: null,
  init() {
    if (this.ctx) return; try { this.ctx = new (window.AudioContext || window.webkitAudioContext)() } catch (e) { return }
    const c = this.ctx; this.out = c.createGain(); this.out.gain.value = S.vol; this.out.connect(c.destination);
    const len = c.sampleRate * 2; this.nb = c.createBuffer(1, len, c.sampleRate); const d = this.nb.getChannelData(0); let b = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = .97 * b + .03 * w; d[i] = w * .5 + b * 2 }
    const ir = c.createBuffer(2, c.sampleRate * 2.4, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const x = ir.getChannelData(ch); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, 3) }
    this.rev = c.createConvolver(); this.rev.buffer = ir; const rg = c.createGain(); rg.gain.value = .35; this.rev.connect(rg); rg.connect(this.out);
    // wind bed
    const w = c.createBufferSource(); w.buffer = this.nb; w.loop = true; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = .6;
    const g = c.createGain(); g.gain.value = .12; const lfo = c.createOscillator(); lfo.frequency.value = .07; const lg = c.createGain(); lg.gain.value = 260; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
    w.connect(f); f.connect(g); g.connect(this.out); g.connect(this.rev); w.start(); this.wind = g;
    // distant city hum
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 55; const of = c.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 120; const og = c.createGain(); og.gain.value = .018; o.connect(of); of.connect(og); og.connect(this.out); o.start();
  },
  vol(v) { if (this.out) this.out.gain.value = v },
  pan(p) { const c = this.ctx, pn = c.createPanner(); pn.panningModel = 'HRTF'; pn.distanceModel = 'inverse'; pn.refDistance = 4; pn.rolloffFactor = 1.2; pn.positionX.value = p.x; pn.positionY.value = p.y; pn.positionZ.value = p.z; pn.connect(this.out); pn.connect(this.rev); return pn },
  noise(dst, t0, dur, f0, f1, q, gain, type) { const c = this.ctx, s = c.createBufferSource(); s.buffer = this.nb; s.playbackRate.value = rnd(.8, 1.2); const f = c.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur); f.Q.value = q || 1; const g = c.createGain(); g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur); s.connect(f); f.connect(g); g.connect(dst); s.start(t0, rnd(0, 1.5)); s.stop(t0 + dur + .05) },
  tone(dst, t0, dur, f0, f1, gain, type) { const c = this.ctx, o = c.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur); const g = c.createGain(); g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur); o.connect(g); g.connect(dst); o.start(t0); o.stop(t0 + dur + .05) },
  shot(p, heavy) { if (!this.ctx) return; const t = this.ctx.currentTime, d = p ? this.pan(p) : this.out;
    this.noise(d, t, .03, 12000, 4000, .5, heavy ? 1 : .8, 'highpass'); // crack
    this.noise(d, t, heavy ? .5 : .28, 5000, 220, .7, heavy ? .95 : .7); this.tone(d, t, heavy ? .4 : .22, heavy ? 110 : 150, 38, heavy ? 1 : .75); // body + thump
    if (!p) [[.11, .22], [.24, .12], [.42, .06]].forEach(([dt, g]) => this.noise(d, t + dt, .35, 1400, 180, .6, g * (heavy ? 1.3 : 1))); // street echo
    this.tone(d, t + .02, .04, 2400, 1800, .05, 'square') }, // action
  tink(p) { if (!this.ctx) return; const t = this.ctx.currentTime, d = this.pan(p); this.tone(d, t, .09, rnd(3800, 5200), rnd(3000, 4200), .045, 'triangle'); this.tone(d, t + .07, .06, rnd(4000, 5600), 3500, .02, 'triangle') },
  zap(p) { if (!this.ctx) return; const t = this.ctx.currentTime, d = this.pan(p); this.tone(d, t, .15, 1800, 400, .12, 'square'); this.noise(d, t, .12, 4000, 1500, 3, .1, 'bandpass') },
  boom(s, p) { if (!this.ctx) return; const t = this.ctx.currentTime, d = p ? this.pan(p) : this.out; this.noise(d, t, 1.6 * s + .4, 2400, 60, .5, 1.2 * s + .2); this.tone(d, t, 1.2, 70, 25, 1 * s + .2) },
  glass(p) { if (!this.ctx) return; const t = this.ctx.currentTime, d = this.pan(p); for (let i = 0; i < 4; i++) this.tone(d, t + i * .03, .25, rnd(2500, 5200), rnd(1800, 3000), .05, 'triangle'); this.noise(d, t, .3, 9000, 3000, 1, .15, 'highpass') },
  step(snowy) { if (!this.ctx) return; const t = this.ctx.currentTime; this.noise(this.out, t, .14, snowy ? 1800 : 900, 300, 1.2, .16, 'bandpass') },
  hurt() { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(this.out, t, .35, 90, 50, .45); this.noise(this.out, t, .2, 800, 200, 1, .25) },
  chitter(p) { if (!this.ctx) return; const t = this.ctx.currentTime, d = this.pan(p); for (let i = 0; i < 5; i++) this.tone(d, t + i * .07, .06, rnd(1800, 2600), rnd(1200, 2000), .08, 'square') },
  ui(ok) { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(this.out, t, .12, ok ? 880 : 220, ok ? 1320 : 160, .12, 'triangle') },
  chalk() { if (!this.ctx) return; const t = this.ctx.currentTime; for (let i = 0; i < 6; i++) this.noise(this.out, t + i * .06, .08, 5000, 2500, 4, .12, 'bandpass'); this.tone(this.out, t + .4, .8, 220, 660, .15, 'sine') },
  spotted(p) { if (!this.ctx) return; const t = this.ctx.currentTime, d = this.pan(p); this.tone(d, t, .18, 520, 700, .22, 'sawtooth'); this.tone(d, t + .16, .28, 780, 1040, .22, 'sawtooth') },
  tick(f) { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(this.out, t, .12, 300 + f * 500, 320 + f * 520, .12, 'triangle') },
  done() { if (!this.ctx) return; const t = this.ctx.currentTime; [523, 659, 784].forEach((f, i) => this.tone(this.out, t + i * .05, 1.1, f, f, .12, 'triangle')) },
  beat() { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(this.out, t, .12, 70, 45, .55); this.tone(this.out, t + .18, .12, 62, 40, .4) },
  shiver() { if (!this.ctx) return; const t = this.ctx.currentTime; for (let i = 0; i < 6; i++) this.noise(this.out, t + i * .07, .06, 1400, 700, 2, .07, 'bandpass') },
  waveStart() { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(this.out, t, 2.2, 82, 55, .5, 'sawtooth'); this.tone(this.out, t + .1, 2, 110, 73, .3, 'sawtooth'); this.noise(this.out, t, 1.6, 300, 80, .8, .3) },
  flesh(p) { if (!this.ctx) return; const t = this.ctx.currentTime, d = this.pan(p); this.noise(d, t, .09, 900, 250, 1, .35); this.tone(d, t, .08, 160, 80, .25) },
  zdie(p) { if (!this.ctx) return; const t = this.ctx.currentTime, d = this.pan(p); this.tone(d, t, .5, 180, 60, .25, 'sawtooth'); this.noise(d, t, .3, 900, 200, 1, .2) },
  groan(p, big) { if (!this.ctx) return; const t = this.ctx.currentTime, d = this.pan(p), f = big ? 70 : rnd(95, 140); const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * .7, t + 1.1); const fl = this.ctx.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 500; fl.Q.value = 3; const g = this.ctx.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(big ? .5 : .25, t + .2); g.gain.exponentialRampToValueAtTime(.0001, t + 1.2); o.connect(fl); fl.connect(g); g.connect(d); o.start(t); o.stop(t + 1.3) },
  punch(p) { if (!this.ctx) return; const t = this.ctx.currentTime, d = this.pan(p); this.tone(d, t, .15, 120, 50, .6); this.noise(d, t, .1, 1500, 300, 1, .4) },
  thud(p) { if (!this.ctx) return; const t = this.ctx.currentTime, d = this.pan(p); this.tone(d, t, .3, 80, 40, .5); this.noise(d, t, .4, 1200, 200, 1, .35) },
  ric(p) { if (!this.ctx) return; const t = this.ctx.currentTime, d = this.pan(p); this.noise(d, t, .07, 5000, 2500, 3, .12, 'bandpass') },
  click() { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(this.out, t, .03, 2000, 1500, .1, 'square') },
  reload() { if (!this.ctx) return; const t = this.ctx.currentTime, o = this.out;
    this.noise(o, t + .3, .05, 4200, 2000, 4, .22, 'bandpass'); this.tone(o, t + .3, .03, 900, 500, .08, 'square'); // mag release
    this.noise(o, t + .95, .12, 2200, 400, 2, .3, 'bandpass'); this.tone(o, t + .95, .18, 320, 140, .18, 'triangle'); this.tone(o, t + 1.02, .08, 2600, 1900, .05, 'triangle'); // mag hits the floor
    this.noise(o, t + 1.25, .06, 3000, 900, 3, .35, 'bandpass'); this.tone(o, t + 1.25, .07, 220, 90, .3); // seat new mag (thunk)
    this.noise(o, t + 1.46, .05, 5200, 2600, 5, .28, 'bandpass'); this.noise(o, t + 1.55, .07, 3600, 1400, 4, .4, 'bandpass'); this.tone(o, t + 1.55, .06, 180, 70, .3) }, // slide back, slam forward
  cloth() { if (!this.ctx) return; const t = this.ctx.currentTime; this.noise(this.out, t, .35, 1400, 500, .7, .08, 'bandpass'); this.noise(this.out, t + .18, .12, 3000, 1800, 2, .05, 'bandpass') },
  hum(p) { if (!this.ctx) return null; const c = this.ctx, o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = rnd(170, 210); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 2; const g = c.createGain(); g.gain.value = .05; const pn = this.pan(p); o.connect(f); f.connect(g); g.connect(pn); o.start(); return { o, pn, g } },
  listen(cam) { if (!this.ctx) return; const l = this.ctx.listener, p = cam.position, f = V(0, 0, -1).applyQuaternion(cam.quaternion), u = V(0, 1, 0).applyQuaternion(cam.quaternion);
    if (l.positionX) { l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z; l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z) } }
};

// ---------------------------------------------------------------- PBR prop builder (lexicon assets)
const PMAT = {};
function pmat(m, c) {
  const k = m + c; if (PMAT[k]) return PMAT[k];
  const col = new T.Color(); try { col.set(c || '#888') } catch (e) { col.set('#888') }
  const R0 = { matte: [.85, 0], metal: [.32, .95], wood: [.7, 0], glass: [.05, .1], cloth: [.95, 0], rubber: [.9, 0], skin: [.55, 0], fur: [1, 0], stone: [.9, 0], plastic: [.4, 0], glow: [.5, 0] }[m] || [.8, 0];
  const mat = new T.MeshStandardMaterial({ color: col, roughness: R0[0], metalness: R0[1], envMapIntensity: .35, transparent: m === 'glass', opacity: m === 'glass' ? .5 : 1 });
  if (ENVT && (m === 'metal' || m === 'glass')) mat.envMap = ENVT;
  if (m === 'glow') { mat.emissive = col.clone(); mat.emissiveIntensity = 2.5; mat.toneMapped = false }
  return PMAT[k] = mat;
}
function geoOf(p) { const d = p.d || []; switch (p.s) { case 'box': return new T.BoxGeometry(d[0] || .1, d[1] || .1, d[2] || .1); case 'cyl': return new T.CylinderGeometry(d[0] ?? .05, d[1] ?? d[0] ?? .05, d[2] || .1, 16); case 'sph': return new T.SphereGeometry(d[0] || .05, 18, 12); case 'cone': return new T.ConeGeometry(d[0] || .05, d[1] || .1, 16); case 'tor': return new T.TorusGeometry(d[0] || .1, d[1] || .02, 10, 24); case 'cap': return new T.CylinderGeometry(d[0] || .05, d[0] || .05, d[1] || .1, 14); default: return new T.BoxGeometry(.1, .1, .1) } }
function buildAsset(a) {
  const g = new T.Group();
  (a.parts || []).forEach(p => { const m = pmat(p.m, p.c), me = new T.Mesh(geoOf(p), m); const P = p.p || [0, 0, 0]; me.position.set(P[0] || 0, P[1] || 0, P[2] || 0); if (p.r) me.rotation.set(p.r[0] || 0, p.r[1] || 0, p.r[2] || 0); me.castShadow = true;
    if (p.s === 'cap') { const e = new T.Mesh(new T.SphereGeometry(p.d[0], 12, 8), m); e.position.y = p.d[1] / 2; me.add(e); const e2 = e.clone(); e2.position.y = -p.d[1] / 2; me.add(e2) } g.add(me) });
  return g;
}
function fitTo(g, size) { const b = new T.Box3().setFromObject(g), s = b.getSize(V(0, 0, 0)), m = Math.max(s.x, s.y, s.z) || 1; g.scale.multiplyScalar(size / m); return g }

// ---------------------------------------------------------------- items
const ladderAsset = {
  word: 'ladder', size: 3.2, parts: [
    ...[-.34,.34].map(x => ({s:'box', d:[.075,3.2,.1], p:[x,1.6,0], m:'wood', c:'#b98048'})),
    ...Array.from({length:10}, (_,i) => ({s:'box', d:[.66,.055,.085], p:[0,.24+i*.3,0], m:'metal', c:'#9ea2a3'}))
  ]
};
const ITEMS = {
  ladder: { name:'Ladder', tier:1, uses:2, syn:['ladder','step ladder','stepladder'], b:'ladder', asset:ladderAsset },
  hockey: { name: 'Hockey Stick', tier: 1, cd: .55, syn: ['hockey stick', 'stick', 'bat', 'baseball bat', 'club', 'crowbar', 'pipe', 'lead pipe'], b: 'melee', dmg: 2, r: .7 },
  sledge: { name: 'Sledgehammer', tier: 1, cd: 1.2, syn: ['sledgehammer', 'sledge', 'hammer', 'mallet', 'pickaxe', 'pick', 'axe', 'maul'], b: 'smash' },
  flare: { name: 'Flare Gun', tier: 1, uses: 4, syn: ['flare gun', 'flare', 'flaregun', 'firework', 'fireworks', 'torch', 'signal pistol'], b: 'flare' },
  heat: { name: 'Heat Lamp', tier: 1, uses: 2, syn: ['heat lamp', 'heater', 'space heater', 'campfire', 'fire', 'bonfire', 'stove', 'brazier', 'fireplace'], b: 'heat' },
  parka: { name: 'Arctic Parka', tier: 1, passive: 'parka', syn: ['parka', 'coat', 'jacket', 'toque', 'tuque', 'sweater', 'blanket', 'scarf', 'mittens', 'hoodie', 'snowsuit'] },
  med: { name: 'Trauma Kit', tier: 1, uses: 2, syn: ['medkit', 'med kit', 'first aid kit', 'first aid', 'bandage', 'bandages', 'trauma kit', 'medicine', 'syringe'], b: 'heal', amt: 60 },
  charge: { name: 'Breaching Charge', tier: 2, uses: 3, syn: ['breaching charge', 'charge', 'dynamite', 'tnt', 'explosive', 'explosives', 'bomb', 'c4', 'grenade', 'grenades'], b: 'charge' },
  grapple: { name: 'Grappling Hook', tier: 2, cd: 1.4, syn: ['grappling hook', 'grapple', 'hook', 'rope', 'grappling gun', 'zipline', 'lasso'], b: 'grapple' },
  decoy: { name: 'Decoy Raccoon', tier: 2, uses: 2, syn: ['decoy', 'decoy raccoon', 'plush', 'toy', 'dummy', 'scarecrow', 'teddy bear'], b: 'decoy' },
  emp: { name: 'EMP Lantern', tier: 3, uses: 2, syn: ['emp', 'emp lantern', 'lantern', 'jammer', 'emp grenade', 'pulse'], b: 'emp' },
  wings: { name: 'Thermal Wings', tier: 3, cd: 3.2, syn: ['wings', 'jetpack', 'jet pack', 'glider', 'thermal wings', 'rocket boots'], b: 'wings' },
  lance: { name: 'Rail Lance', tier: 3, uses: 6, syn: ['rail lance', 'railgun', 'rail gun', 'lance', 'ray gun', 'raygun'], b: 'lance' }
};
const SYN = {}; for (const id in ITEMS) ITEMS[id].syn.forEach(s => SYN[s] = id);
const LIB = new Map(); // word -> asset
function norm(s) { return s.toLowerCase().replace(/[^a-z0-9 \-]/g, '').replace(/^(a|an|the|some) /, '').trim() }
function lookup(raw) {
  const s = norm(raw); if (!s) return { err: 'Write a word first.' };
  const cands = [s, s.replace(/ies$/, 'y'), s.replace(/es$/, ''), s.replace(/s$/, '')];
  for (const c of cands) if (SYN[c]) { const id = SYN[c], a = LIB.get(c) || LIB.get(ITEMS[id].syn[0]); return { id, def: ITEMS[id], asset: a, word: c } }
  for (const c of cands) if (LIB.has(c)) { const a = LIB.get(c); if (!a.concrete) return { err: `“${raw}” is too abstract for the chalk. Try something you could hold.` }; if ((a.size || 0) > 8) return { err: `A whole ${c} is too big for the chalk.` }; return { id: 'asset:' + c, def: genDef(a), asset: a, word: c } }
  const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length] };
  const pool = [...LIB.keys()].filter(k => LIB.get(k).concrete && (LIB.get(k).size || 0) <= 8).concat(Object.keys(SYN));
  const near = [...new Set(pool)].map(k => [k, lev(s, k)]).filter(x => x[1] <= Math.max(2, Math.floor(s.length / 3))).sort((a, b) => a[1] - b[1]).slice(0, 5).map(x => x[0]);
  return { err: `The chalk doesn’t know “${raw}”.`, near };
}
// generic behaviour from an asset's tags and stats
function genDef(a) {
  const t = new Set(a.tags || []), st = a.stats, tier = a.tier || 1;
  const d = { name: a.word.replace(/\b\w/g, c => c.toUpperCase()), tier, asset: a };
  if (st) { // weapons
    if (t.has('explosive') && t.has('ranged')) return Object.assign(d, { b: 'rocket', uses: 6 });
    if (t.has('explosive')) return Object.assign(d, { b: 'charge', uses: 3 });
    if (t.has('ranged')) return Object.assign(d, { b: 'gun', dmg: Math.max(1, Math.round(st.damage / 3)), cd: clamp(1.15 - st.rate * .095, .08, 1.4), range: Math.max(20, st.range_m || 60), uses: st.ammo === 'none' ? 0 : 40, heavy: st.damage >= 8 });
    return Object.assign(d, { b: 'melee', dmg: Math.max(1, Math.round(st.damage / 2.5)), cd: clamp(.35 + (10 - st.rate) * .08, .3, 1.4), r: st.damage >= 7 ? 1.4 : .8 });
  }
  const U = tier === 1 ? 3 : 2;
  if (t.has('heal')) return Object.assign(d, { b: 'heal', amt: 40, uses: U });
  if (t.has('food')) return Object.assign(d, { b: 'eat', uses: U });
  if (t.has('heat') || t.has('fire')) return Object.assign(d, { b: 'heat', uses: 1 });
  if (t.has('light')) return Object.assign(d, { b: 'light', uses: 2 });
  if (t.has('explosive')) return Object.assign(d, { b: 'charge', uses: 2 });
  if (t.has('fly')) return Object.assign(d, { b: 'wings', cd: 3.5 });
  if (t.has('climb')) return Object.assign(d, { b: 'ladder', uses: 2 });
  if (t.has('bridge')) return Object.assign(d, { b: 'bridge', uses: 2 });
  if (t.has('build') || t.has('shield') || t.has('armor')) return Object.assign(d, t.has('armor') ? { passive: 'armor' } : { b: 'wall', uses: 2 });
  if (t.has('melee') || t.has('cut') || t.has('break') || t.has('dig')) return Object.assign(d, { b: 'melee', dmg: 1, cd: .6, r: t.has('break') || t.has('dig') ? 1.3 : .7 });
  if (t.has('ranged')) return Object.assign(d, { b: 'gun', dmg: 1, cd: .5, range: 40, uses: 20 });
  if (t.has('decoy') || t.has('noise')) return Object.assign(d, { b: 'decoy', uses: 1 });
  if (t.has('power')) return Object.assign(d, { b: 'power', uses: 1 });
  if (t.has('cold')) return Object.assign(d, { b: 'freeze', uses: 1 });
  if (t.has('stealth')) return Object.assign(d, { passive: 'stealth' });
  if (t.has('ride')) return Object.assign(d, { passive: 'ride' });
  return Object.assign(d, { b: 'throw', uses: 1 });
}

// ---------------------------------------------------------------- player + input
const P = { sel: -1, ads: false, adsK: 0, freeWord: true, pts: 500, mag: 12, magMax: 12, res: 84, resMax: 84, rl: 0, dbl: 0, p: V(0, 0, 0), v: V(), yaw: 0, pitch: 0, gr: false, hp: 100, warm: 100, shards: 0, kills: 0, inv: [], cd: 0, grap: 0, words: [], over: 0, soak: 0, stepT: 0, ladders: [] };
let state = 'title', locked = false, firing = false, shakeA = 0;
const keys = {};
const shake = a => shakeA = Math.max(shakeA, a);
addEventListener('keydown', e => {
  keys[e.code] = true; if (state !== 'play') return;
  if (e.code === 'Space' && P.gr) { P.v.y = 6.6; P.gr = false }
  if (/^Digit[1-5]$/.test(e.code)) { const n = +e.code[5]; if (n === 1 || P.inv[n - 2]) { P.sel = n === 1 ? -1 : n - 2; showHeld(); showStrip() } }
  if (e.code === 'KeyT' && state === 'play' && !Scrawl.cardOpen()) { writeWord(); return }
  if (e.code === 'KeyE') interact(); if (e.code === 'KeyF') useItem(); if (e.code === 'KeyR') reload(); if (e.code === 'KeyG') place();
});
addEventListener('keyup', e => keys[e.code] = false);
addEventListener('wheel', e => { if (state !== 'play' || !P.inv.length) return; const n = P.inv.length + 1; P.sel = ((P.sel + 1 + (e.deltaY > 0 ? 1 : -1)) % n + n) % n - 1; showHeld(); showStrip() });
addEventListener('mousemove', e => { if (!locked) return; WA.mx += e.movementX; WA.my += e.movementY; const k = .0022 * S.sens * (1 - .45 * (P.adsK || 0)); P.yaw -= e.movementX * k; P.pitch = clamp(P.pitch - e.movementY * k * (S.inv ? -1 : 1), -1.5, 1.5) });
R.domElement.addEventListener('mousedown', e => { if (state !== 'play') return; if (!locked) { lock(); return } if (e.button === 0) firing = true; if (e.button === 2) P.ads = true });
addEventListener('mouseup', e => { if (e.button === 0) firing = false; if (e.button === 2) P.ads = false });
R.domElement.addEventListener('contextmenu', e => e.preventDefault());
function lock() { try { const r = R.domElement.requestPointerLock(); if (r && r.catch) r.catch(() => {}) } catch (e) {} }
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === R.domElement; if (locked && wantPlay) { wantPlay = false; show(null); state = 'play' } else if (!locked && state === 'play') pause() });
addEventListener('keydown', e => { if (e.code === 'Escape' && state === 'pause' && $('paused').classList.contains('on') && performance.now() - pausedAt > 600) resume() });
function pause() { state = 'pause'; firing = false; $('carry').textContent = `Wave ${G.wave} · ${P.pts} points · ${scrap} scrap`; $('resume').textContent = 'Resume'; $('pauseh').textContent = 'Paused'; pausedAt = performance.now(); show('paused') }
let pausedAt = 0;
function show(id) { ['title', 'lex', 'paused', 'settings', 'end'].forEach(p => $(p).classList.toggle('on', p === id)); const f = $(id) && $(id).querySelector('button:not([disabled]),input'); if (f) setTimeout(() => f.focus(), 30) }
let wantPlay = false;
function resume() { wantPlay = true; lock(); const fromLex = state === 'lex'; setTimeout(() => { if (wantPlay && !locked) { $('resume').textContent = fromLex ? 'Start' : 'Click to resume'; $('pauseh').textContent = fromLex ? 'Ready' : 'Paused'; $('carry').textContent = fromLex ? '' : $('carry').textContent; if (state !== 'pause') { state = 'pause'; pausedAt = performance.now(); show('paused') } } }, 600) }
$('resume').onclick = resume;
$('restart').onclick = () => { const b = $('restart'); if (b.dataset.arm) { location.reload(); return } b.dataset.arm = 1; b.textContent = 'Restart? Click again'; setTimeout(() => { delete b.dataset.arm; b.textContent = 'Restart run' }, 3000) };
$('again').onclick = () => location.reload();
let setBack = 'title';
function openSettings(back) { setBack = back; show('settings'); syncSettings() }
$('opt1').onclick = () => openSettings('title'); $('opt2').onclick = () => openSettings('paused');
$('sdone').onclick = () => { saveS(); show(setBack) };
function syncSettings() {
  [['sens', v => v.toFixed(1) + '×'], ['fov', v => v + '°'], ['vol', v => Math.round(v * 100) + '%']].forEach(([id, f]) => { $(id).value = S[id]; $(id + 'v').textContent = f(+S[id]) });
  $('inv').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === +S.inv)));
  $('gfx').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === S.gfx)));
}
['sens', 'fov', 'vol'].forEach(id => $(id).addEventListener('input', () => { S[id] = +$(id).value; syncSettings(); if (id === 'fov') resize(); if (id === 'vol') AU.vol(S.vol) }));
$('inv').onclick = e => { const b = e.target.closest('button'); if (b) { S.inv = +b.dataset.v; syncSettings() } };
$('gfx').onclick = e => { const b = e.target.closest('button'); if (b) { S.gfx = b.dataset.v; applyGfx(); syncSettings() } };
function applyGfx() { const hi = S.gfx === 'high'; bloom.enabled = hi; moon.castShadow = hi && !UNDER; R.shadowMap.enabled = hi; resize() }

const look = () => V(0, 0, -1).applyQuaternion(cam.quaternion);
const eye = () => P.p.clone().add(V(0, 1.62, 0));
function hitAt(px, py, pz) { const r = .3; for (let x = Math.floor(px - r); x <= Math.floor(px + r); x++) for (let y = Math.floor(py); y <= Math.floor(py + 1.7); y++) for (let z = Math.floor(pz - r); z <= Math.floor(pz + r); z++) if (solid(x, y, z) || (y < 3 && TREES.has(key(x, 0, z))) || (y < 1 && PCOL.has(key(x, 0, z)))) return true; return false }

// viewmodel: gloved hand + compact sidearm
const VM = new T.Group(); cam.add(VM);
const gun = new T.Group(); VM.add(gun); gun.position.set(.22, -.22, -.5);
{ const m = (c, r, me) => new T.MeshStandardMaterial({ color: c, roughness: r, metalness: me, envMapIntensity: 1 });
  const add = (g, mat, x, y, z) => { const o = new T.Mesh(g, mat); o.position.set(x, y, z); gun.add(o); return o };
  const steel = m(0x2a2c32, .38, .85), poly = m(0x121316, .7, 0), glove = m(0x2b2620, .9, 0), cuff = m(0x6b2a22, .95, 0); [steel, poly, glove, cuff].forEach(x => x.userData.noEnv = true);
  add(new T.BoxGeometry(.034, .046, .2), steel, 0, .02, -.02); add(new T.BoxGeometry(.03, .03, .17), poly, 0, -.012, -.01);
  add(new T.BoxGeometry(.03, .1, .05), poly, 0, -.07, .06).rotation.x = .25; add(new T.CylinderGeometry(.008, .008, .05, 8), steel, 0, .022, -.14).rotation.x = Math.PI / 2;
  const strip = new T.MeshBasicMaterial({ color: new T.Color(.4, 2.4, 2.5), toneMapped: false }); add(new T.BoxGeometry(.035, .004, .12), strip, 0, .045, -.02);
  const hand = add(new T.BoxGeometry(.07, .08, .09), glove, 0, -.075, .075); hand.rotation.x = .25; hand.userData.hand = true; const cf = add(new T.CylinderGeometry(.04, .045, .12, 10), cuff, .01, -.11, .15); cf.rotation.x = 1.2; cf.userData.hand = true;
  gun.traverse(o => { if (o.isMesh) o.renderOrder = 10 }) }
const breath = new T.Sprite(new T.SpriteMaterial({ map: flakeTex, color: 0xb8c4d8, transparent: true, opacity: 0, depthWrite: false })); breath.scale.set(.5, .35, 1); breath.position.set(0, -.12, -.45); breath.renderOrder = 11; cam.add(breath); let breathT = 2;
const muzzle = new T.Sprite(new T.SpriteMaterial({ map: flakeTex, color: new T.Color(4, 2.6, 1.2), toneMapped: false, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
muzzle.scale.set(.18, .18, 1); muzzle.position.set(0, .02, -.2); muzzle.visible = false; gun.add(muzzle);

// weighted viewmodel: spring-damped sway, breathing idle, walk/sprint, landing, recoil, draw, reload, inspect
const WA = { p: V(), v: V(), r: V(), rv: V(), mx: 0, my: 0, draw: 1, idle: 0, insp: 0, runK: 0, rack: 0, mag: null, mag2: null, lastSel: -1 };
const _wt = V(), _wr = V();
function springTo(x, v, t, k, c, dt) { v.x += ((t.x - x.x) * k - v.x * c) * dt; v.y += ((t.y - x.y) * k - v.y * c) * dt; v.z += ((t.z - x.z) * k - v.z * c) * dt; x.addScaledVector(v, dt) }
const ease = u => u < 0 ? 0 : u > 1 ? 1 : u * u * (3 - 2 * u), bump = (u, a, b) => u <= a || u >= b ? 0 : Math.sin((u - a) / (b - a) * Math.PI);
function vmAnimate(dt, tt, moving, run, landVy) {
  if (P.sel !== WA.lastSel) { WA.draw = 0; WA.lastSel = P.sel; AU.cloth && AU.cloth() }
  WA.draw = Math.min(1, WA.draw + dt * 2.2);
  const mvx = clamp(WA.mx * .0016, -1.2, 1.2), mvy = clamp(WA.my * .0016, -1.2, 1.2); WA.mx *= .3; WA.my *= .3;
  const ads = P.adsK, hip = 1 - ads, still = !moving && P.rl <= 0 && !firing;
  WA.runK += ((run && moving && !P.ads ? 1 : 0) - WA.runK) * Math.min(1, dt * 6);
  WA.idle = still ? WA.idle + dt : 0; if (WA.idle > 11 && !P.ads && P.sel < 0) { WA.insp = 2.8; WA.idle = -6; AU.cloth && AU.cloth() }
  WA.insp = Math.max(0, WA.insp - dt); const iu = WA.insp > 0 ? 1 - WA.insp / 2.8 : 0, ik = bump(iu, 0, 1);
  // breathing + hand tremor (hefty, slow), damped when aiming
  const br = Math.sin(tt * 1.55), br2 = Math.sin(tt * 1.55 + .9), tr = Math.sin(tt * 7.3) * Math.sin(tt * 3.1) * .0012;
  const bx = moving ? Math.cos(bob * .5) * .016 : 0, by = moving ? -Math.abs(Math.sin(bob * .5)) * .022 : 0;
  _wt.set(bx * (1 - .7 * ads) - .24 * ads - mvx * .03 * hip + tr, by * (1 - .7 * ads) + .07 * ads + br * .0045 * hip - mvy * .02 * hip - WA.runK * .07, 0);
  _wr.set(br2 * .012 * hip + mvy * .07 - WA.runK * .25, -mvx * .09 + WA.runK * .55 + ik * 1.25, mvx * .1 + (moving ? Math.cos(bob * .5) * .025 : 0) + WA.runK * .3 + ik * .5);
  // reload choreography: tilt out, mag drop, new mag, slide rack
  if (P.rl > 0 && P.sel < 0) { const u = 1 - P.rl / RLT; const tilt = ease(u / .18) * (1 - ease((u - .82) / .18));
    _wr.z += tilt * .75; _wr.x += tilt * .25 + bump(u, .48, .62) * .22; _wt.y -= tilt * .05 + bump(u, .48, .6) * .03; _wt.x -= tilt * .04;
    if (u > .76 && !WA.rack) { WA.rack = 1; WA.v.z += 1.4; WA.rv.x -= 6 } magAnim(u) } else magAnim(-1);
  if (landVy < -4) { WA.v.y += Math.max(-2.2, landVy * .12); WA.rv.x -= Math.min(4, -landVy * .25) }
  springTo(WA.p, WA.v, _wt, 140, 15, dt); springTo(WA.r, WA.rv, _wr, 110, 13, dt);
  const dr = 1 - ease(WA.draw);
  VM.position.set(WA.p.x, WA.p.y - dr * .32, WA.p.z + recoilK * .15);
  VM.rotation.set(WA.r.x - dr * 1.1 + (swingT > 0 ? -Math.sin((1 - swingT / .25) * Math.PI) * .9 : 0), WA.r.y + dr * .3, WA.r.z);
}
function magAnim(u) { if (!WA.mag) return; const m = WA.mag, m2 = WA.mag2, h = m.userData.home;
  if (u < 0) { m.visible = false; m2.visible = false; return }
  if (u > .2 && u < .55) { m.visible = true; const f = (u - .2) / .35; m.position.set(h.x, h.y - f * f * .5, h.z + f * .02); m.rotation.x = f * .6 } else m.visible = false;
  if (u > .4 && u < .76) { m2.visible = true; const f = ease((u - .4) / .3); m2.position.set(h.x, h.y - (1 - f) * .22, h.z) } else m2.visible = false }
let held = null;
function showHeld() {
  if (held) { VM.remove(held); held = null }
  const it = P.sel >= 0 && P.inv[P.sel]; if (!it || it.def.passive) return;
  const a = it.def.asset || (LIB.get(it.def.syn ? it.def.syn[0] : '') || null);
  if (it.def.b === 'shark') { held = new T.Group(); const g = Scrawl.makeShark(); g.position.fromArray(Scrawl.SHARK_VM.pos); g.rotation.fromArray(Scrawl.SHARK_VM.rot); g.scale.setScalar(.8); g.position.x += .03; g.position.y -= .01; held.add(g); held.userData.shark = g; g.userData.drawT = .9; VM.add(held); return }
  held = new T.Group(); const mdl = phFor(it) || (a && a.parts && a.parts.length ? buildAsset(a) : new T.Mesh(new T.BoxGeometry(.1, .1, .1), pmat('plastic', '#888')));
  const wpn = WEAP.has(it.def.b); held.add(fitTo(mdl, wpn ? .62 : .3)); if (wpn) { held.position.set(.26, -.26, -.55); held.rotation.set(0, Math.PI / 2, 0) } else { held.position.set(-.26, -.3, -.55); held.rotation.set(.1, .5, 0) }
  held.traverse(o => { if (o.isMesh) o.renderOrder = 10 }); VM.add(held);
}

// ---------------------------------------------------------------- entities
const drones = [], rivals = [], coons = [], shots = [], heatSrc = [], decoys = [], INT = [];
const dm = { body: new T.MeshStandardMaterial({ color: 0x15171d, roughness: .35, metalness: .8, envMapIntensity: 1.2 }), plate: new T.MeshStandardMaterial({ color: 0x3a3e48, roughness: .5, metalness: .7 }), rot: new T.MeshStandardMaterial({ color: 0x0c0d10, roughness: .6, metalness: .3, transparent: true, opacity: .55 }) };
const beamM = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, uniforms: { c: { value: new T.Color(1, .15, .2) } },
  vertexShader: 'varying float vY;varying vec3 vN,vV;void main(){vY=uv.y;vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}',
  fragmentShader: 'uniform vec3 c;varying float vY;varying vec3 vN,vV;void main(){float f=pow(abs(dot(vN,vV)),2.);gl_FragColor=vec4(c*pow(vY,3.)*f*.5,1.);}' });
function makeDrone(p) {
  const G = new T.Group(); G.position.copy(p); scene.add(G);
  const body = new T.Mesh(new T.SphereGeometry(.42, 24, 16), dm.body); body.scale.y = .62; G.add(body);
  const ring = new T.Mesh(new T.TorusGeometry(.6, .05, 10, 40), dm.plate); ring.rotation.x = Math.PI / 2; G.add(ring);
  const eyeM = new T.MeshBasicMaterial({ color: new T.Color(4, .3, .4), toneMapped: false }); const eye = new T.Mesh(new T.SphereGeometry(.09, 12, 8), eyeM); eye.position.set(0, -.06, .37); G.add(eye);
  const rots = [[.62, .62], [-.62, .62], [.62, -.62], [-.62, -.62]].map(([x, z]) => { const arm = new T.Mesh(new T.BoxGeometry(.05, .04, .5), dm.plate); arm.position.set(x * .55, .12, z * .55); arm.lookAt(0, .12, 0); G.add(arm);
    const r = new T.Mesh(new T.CylinderGeometry(.27, .27, .01, 20), dm.rot); r.position.set(x, .2, z); G.add(r); return r });
  const cone = new T.Mesh(new T.ConeGeometry(2.2, 9, 24, 1, true), beamM.clone()); cone.geometry.translate(0, -4.5, 0); cone.rotation.x = -.55; cone.position.set(0, -.1, .3); G.add(cone);
  body.castShadow = true;
  const d = { g: G, hp: 4, alert: 0, last: p.clone(), cd: rnd(1, 2), wp: p.clone(), vel: V(), dis: 0, see: null, lt: 0, eyeM, rots, cone, snd: AU.hum(p) };
  drones.push(d); return d;
}
const cm = c => new T.MeshStandardMaterial({ color: c, roughness: .92, metalness: 0, envMapIntensity: .5 });
function human(coat) {
  const G = new T.Group(), skin = cm(0xb88a6c), pants = cm(0x1d1f26), boot = cm(0x15120f), coatM = cm(coat), trim = cm(0x8a8070);
  const add = (g, m, x, y, z, par) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; (par || G).add(o); return o };
  const legs = [-.11, .11].map(x => { const hip = new T.Group(); hip.position.set(x, .95, 0); G.add(hip); add(new T.CylinderGeometry(.085, .07, .5, 10), pants, 0, -.25, 0, hip); add(new T.CylinderGeometry(.07, .06, .42, 10), pants, 0, -.68, 0, hip); add(new T.BoxGeometry(.13, .1, .26), boot, 0, -.9, .05, hip); return hip });
  add(new T.CylinderGeometry(.24, .3, .78, 14), coatM, 0, 1.28, 0); add(new T.CylinderGeometry(.3, .34, .28, 14), coatM, 0, .9, 0);
  add(new T.TorusGeometry(.2, .06, 8, 18), trim, 0, 1.66, 0).rotation.x = Math.PI / 2;
  const arms = [-.32, .32].map(x => { const sh = new T.Group(); sh.position.set(x, 1.6, 0); G.add(sh); add(new T.CylinderGeometry(.075, .065, .62, 10), coatM, 0, -.31, 0, sh); add(new T.SphereGeometry(.055, 10, 8), cm(0x2b2620), 0, -.64, 0, sh); return sh });
  add(new T.SphereGeometry(.13, 16, 12), skin, 0, 1.79, 0); add(new T.SphereGeometry(.17, 16, 12), coatM, 0, 1.83, -.03).scale.set(1, 1.08, 1.05);
  const visor = add(new T.BoxGeometry(.22, .055, .06), new T.MeshBasicMaterial({ color: new T.Color(.4, 2.6, 2.8), toneMapped: false }), 0, 1.8, .13);
  const gunM = add(new T.BoxGeometry(.06, .09, .5), cm(0x15161a), .32, 1.2, -.3); arms[1].rotation.x = -1.2;
  return { G, legs, arms };
}
const PEOPLE = [];
// CC0 Poly Haven scans: word -> model file
const PHW = { table: 'WoodenTable_01', chair: 'WoodenChair_01', bed: 'old_bed_frame', desk: 'metal_office_desk', shelf: 'wooden_bookshelf_worn', bookshelf: 'wooden_bookshelf_worn', box: 'cardboard_box_01', television: 'Television_01', tv: 'Television_01', lamp: 'desk_lamp_arm_01', bag: 'trashbag', trash: 'trashbag', garbage: 'trashbag', basket: 'wicker_basket_01', crate2: 'plastic_crate_01', bottle: 'plastic_bottle_gallon', hydrant: 'fire_hydrant', 'fire hydrant': 'fire_hydrant', can: 'metal_trash_can', bin: 'metal_trash_can', tire: 'old_tyre', tyre: 'old_tyre', crate: 'wooden_crate_01', barrel: 'barrel_03', propane: 'propane_tank', sledgehammer: 'sledgehammer_01', hammer: 'sledgehammer_01', axe: 'wooden_axe', ladder: 'wooden_ladder', flashlight: 'signal_flashlight', torch: 'signal_flashlight', lantern: 'Lantern_01', emp: 'Lantern_01', medkit: 'medical_box', 'first aid kit': 'medical_box', medicine: 'medical_box', jerrycan: 'metal_jerrycan', fuel: 'metal_jerrycan', gasoline: 'metal_jerrycan', ammo: 'ammo_box', ammunition: 'ammo_box', 'gas mask': 'old_gas_mask', mask: 'old_gas_mask', generator: 'portable_generator', wrench: 'pipe_wrench', bucket: 'wooden_bucket_01', binoculars: 'binoculars', radio: 'boombox', boombox: 'boombox', stereo: 'boombox', __sidearm: 'sidearm', crowbar: 'crowbar_01', 'pry bar': 'crowbar_01', machete: 'machete', bat: 'baseball_bat', 'baseball bat': 'baseball_bat', club: 'baseball_bat', katana: 'antique_katana_01', sword: 'antique_katana_01', mace: 'ornate_medieval_mace', dagger: 'ornate_medieval_dagger', knife: 'fish_knife', 'combat knife': 'ornate_medieval_dagger', 'adjustable wrench': 'adjustable_wrench', mallet: 'cross_pein_hammer', car: 'covered_car', vehicle: 'covered_car', book: 'book_encyclopedia_set_01', novel: 'book_encyclopedia_set_01', light: 'caged_hanging_light', oil: 'oil_tin', picture: 'fancy_picture_frame_01', frame: 'fancy_picture_frame_01', painting: 'fancy_picture_frame_01', apple: 'food_apple_01', food: 'food_apple_01', bowl: 'wooden_bowl_01', plate: 'carved_wooden_plate', wheel: 'rusted_wheel_rim_01', hat: 'fishermans_hat', glove: 'garden_gloves_01', gloves: 'garden_gloves_01', mittens: 'garden_gloves_01', tool: 'metal_tool_chest', toolbox: 'metal_tool_chest', camera: 'Camera_01', toy: 'rubber_duck_toy', duck: 'rubber_duck_toy', chess: 'chess_set', cake: 'carrot_cake', banana: 'bananas', clock: 'alarm_clock_01', alarm: 'alarm_clock_01', cart: 'industrial_storage_cart', pump: 'tire_pump', lemon: 'lemon' };
const PHM = {}, PHL = {};
const LODS = ['cardboard_box_01', 'WoodenChair_01', 'old_bed_frame', 'wicker_basket_01', 'desk_lamp_arm_01', 'wooden_bookshelf_worn', 'plastic_bottle_gallon', 'metal_office_desk', 'trashbag', 'Television_01', 'WoodenTable_01', 'covered_car', 'fire_hydrant', 'wooden_crate_01', 'metal_trash_can', 'barrel_03', 'utility_box_01', 'old_tyre', 'propane_tank', 'cement_bag'];
const lowOf = id => PHL[id] || PHM[id];
function phModel(word) { const id = PHW[word]; return id && PHM[id] ? PHM[id].clone(true) : null }
function phFor(it) { const d = it.def; const ws = [it.id.replace(/^asset:/, ''), d.asset && d.asset.word, ...(d.syn || [])].filter(Boolean); for (const w of ws) { const m = phModel(w); if (m) return m } return null }
function personModel(zed) {
  if (!PEOPLE.length) return null;
  const src = pick(PEOPLE), m = T.SkeletonUtils.clone(src), bones = {}; m.position.y = src.userData.lift || 0;
  m.traverse(o => { if (o.isBone) bones[o.name] = o; if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; if (o.material) { o.material = o.material.clone(); if (/casualsuit/.test(o.material.name)) o.material.color.multiplyScalar(rnd(.55, .9)) } } });
  if (zed) { if (bones.upperarm_l) bones.upperarm_l.rotation.z = -1.15; if (bones.upperarm_r) bones.upperarm_r.rotation.z = 1.15; return { m, bones } }
  // knit toque + scarf (rigid, on the head and neck bones)
  const knit = new T.MeshStandardMaterial({ color: pick([0x7a2420, 0x2a3a4a, 0x3a3a2a, 0x5a4a3a, 0x222226]), roughness: 1 });
  if (bones.head) { const tq = new T.Mesh(new T.SphereGeometry(.105, 16, 10, 0, Math.PI * 2, 0, Math.PI * .55), knit); tq.position.set(0, .115, -.005); tq.scale.set(1, 1.05, 1.12); tq.castShadow = true; bones.head.add(tq); const cuff = new T.Mesh(new T.TorusGeometry(.098, .018, 8, 24), knit); cuff.rotation.x = Math.PI / 2; cuff.position.set(0, .085, -.005); cuff.scale.z = 1.1; bones.head.add(cuff) }
  if (bones.neck_01) { const sc = new T.Mesh(new T.TorusGeometry(.07, .035, 10, 24), new T.MeshStandardMaterial({ color: pick([0x8a2a22, 0x3a4a3a, 0x8a7a5a, 0x2a2a3a]), roughness: 1 })); sc.rotation.x = Math.PI / 2; sc.position.set(0, .02, .005); sc.castShadow = true; bones.neck_01.add(sc) }
  if (bones.hand_r) { const gn = new T.Mesh(new T.BoxGeometry(.035, .06, .28), new T.MeshStandardMaterial({ color: 0x16171b, roughness: .5, metalness: .7 })); gn.position.set(0, -.06, .08); bones.hand_r.add(gn) }
  if (bones.upperarm_l) bones.upperarm_l.rotation.z = -1.15; if (bones.upperarm_r) bones.upperarm_r.rotation.z = 1.15;
  return { m, bones };
}
function makeRival(p) {
  const pm = personModel();
  if (pm) { const G = new T.Group(); G.add(pm.m); G.position.copy(p); scene.add(G); const b = pm.bones;
    const r = { G, bones: b, legs: [b.thigh_l, b.thigh_r], calves: [b.calf_l, b.calf_r], arms: [b.upperarm_l, b.upperarm_r], hp: 6, dir: rnd(0, 7), t: rnd(1, 4), cd: 2, carry: 0, dead: 0, see: false, lt: 0, stun: 0, ph: 0, real: true }; rivals.push(r); return r }
 const h = human(pick([0x5a2430, 0x2c4a5a, 0x4a3a22, 0x3d3d44])); h.G.position.copy(p); scene.add(h.G); const r = Object.assign(h, { hp: 6, dir: rnd(0, 7), t: rnd(1, 4), cd: 2, carry: 0, dead: 0, see: false, lt: 0, stun: 0, ph: 0 }); rivals.push(r); return r }
function makeCoon(p) {
  const G = new T.Group(); G.position.copy(p); scene.add(G); const fur = cm(0x6c6670), light = cm(0x9a939c), dark = cm(0x221e22);
  const add = (g, m, x, y, z) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; G.add(o); return o };
  add(new T.SphereGeometry(.26, 16, 12), fur, 0, .3, 0).scale.set(1, .85, 1.5); add(new T.SphereGeometry(.16, 14, 10), light, 0, .44, .36); add(new T.ConeGeometry(.07, .14, 10), light, 0, .4, .52).rotation.x = Math.PI / 2;
  add(new T.BoxGeometry(.28, .06, .1), dark, 0, .47, .44); [-.08, .08].forEach(x => { add(new T.ConeGeometry(.05, .1, 8), fur, x, .6, .32); add(new T.SphereGeometry(.025, 8, 6), new T.MeshBasicMaterial({ color: new T.Color(2.4, 2, .9), toneMapped: false }), x * .9, .49, .5) });
  for (let i = 0; i < 5; i++) add(new T.SphereGeometry(.085 - i * .008, 10, 8), i % 2 ? dark : light, 0, .36 + i * .035, -.4 - i * .12);
  [-.12, .12].forEach(x => [-.2, .2].forEach(z => add(new T.CylinderGeometry(.04, .035, .2, 8), dark, x, .1, z)));
  coons.push({ g: G, dir: rnd(0, 7), t: 2, traded: 0 });
}

// ---------------------------------------------------------------- world spots
const PCOL = new Set();
function streetProps() {
  if (PHM.covered_car) { const cars = []; D.data.roads.forEach(r => { if (cars.length > 14) return; const hw = Math.max(6, r.l * 3.3) / 2; for (let i = 1; i < r.pts.length && cars.length < 15; i++) { const a = r.pts[i - 1], b = r.pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 14 || srnd() < .4) continue; const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, side = srnd() < .5 ? -1 : 1, t = 4 + srnd() * (L - 8); const x = a[0] + dx * t - dz * side * (hw - 1.3), z = a[1] + dz * t + dx * side * (hw - 1.3); if (Math.hypot(x, z) > RMAX - 6 || solid(Math.floor(x), 0, Math.floor(z))) continue; cars.push([x, z, Math.atan2(dx, dz)]) } });
    const ph = lowOf('covered_car'); ph.updateMatrixWorld(true); const bb = new T.Box3().setFromObject(ph), sz = bb.getSize(V(0, 0, 0)); const rot0 = sz.x > sz.z ? Math.PI / 2 : 0, lift = -bb.min.y; const q2 = new T.Quaternion(), M5 = new T.Matrix4(), M6 = new T.Matrix4();
    ph.traverse(o => { if (!o.isMesh) return; const im = new T.InstancedMesh(o.geometry, o.material, cars.length); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; cars.forEach(([x, z, r], i) => { q2.setFromAxisAngle(V(0, 1, 0), r + rot0); M5.compose(V(x, lift, z), q2, V(1, 1, 1)); M6.multiplyMatrices(M5, o.matrixWorld); im.setMatrixAt(i, M6) }); scene.add(im) });
    cars.forEach(([x, z, r]) => { const fx = Math.sin(r), fz = Math.cos(r); for (let u = -2; u <= 2; u++) for (let v = -1; v <= 0; v++) PCOL.add(key(Math.floor(x + fx * u * .9 + fz * (v + .5)), 0, Math.floor(z + fz * u * .9 - fx * (v + .5)))) }) }
  const kinds = ['fire_hydrant', 'metal_trash_can', 'utility_box_01', 'old_tyre', 'wooden_crate_01', 'barrel_03', 'propane_tank', 'cement_bag', 'trashbag'].filter(k => lowOf(k));
  if (!kinds.length) return; const place = {}; kinds.forEach(k => place[k] = []);
  SPOTS.lamps.forEach((l, i) => { if (srnd() < .55) return; const k = kinds[Math.floor(srnd() * kinds.length)]; const off = (srnd() - .5) * 6, along = V(-l.nz, 0, l.nx);
    const x = l.x + along.x * off + l.nx * .4, z = l.z + along.z * off + l.nz * .4; if (solid(Math.floor(x), 0, Math.floor(z))) return; place[k].push([x, z, srnd() * 6.28]); if (k !== 'trashbag' && k !== 'cement_bag') PCOL.add(key(Math.floor(x), 0, Math.floor(z))) });
  const one = V(1, 1, 1), q = new T.Quaternion(), M2 = new T.Matrix4(), M3 = new T.Matrix4();
  kinds.forEach(k => { const list = place[k]; if (!list.length) return; const ph = lowOf(k); ph.updateMatrixWorld(true); const lift = -new T.Box3().setFromObject(ph).min.y + .14;
    ph.traverse(o => { if (!o.isMesh) return; const im = new T.InstancedMesh(o.geometry, o.material, list.length); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      list.forEach(([x, z, r], i) => { q.setFromAxisAngle(V(0, 1, 0), r); M2.compose(V(x, lift, z), q, one); M3.multiplyMatrices(M2, o.matrixWorld); im.setMatrixAt(i, M3) }); scene.add(im);
      list.forEach(([x, z], i) => PROPS.push({ p: V(x, .5, z), im, i })) }) });
}
function freeCell(x, z, r) { for (let k = 0; k < 400; k++) { const a = k * 2.399, d = Math.sqrt(k) * (r || 1.2); const px = Math.floor(x + Math.cos(a) * d), pz = Math.floor(z + Math.sin(a) * d); if (Math.hypot(px, pz) < RMAX - 4 && !solid(px, 0, pz) && !solid(px, 1, pz) && !solid(px, 2, pz) && !TREES.has(key(px, 0, pz))) return V(px + .5, 0, pz + .5) } return V(x, 0, z) }
let EXB = null, EX = V(0, 0, 140), SPAWN = V(-130, 0, 0);
function roadPoint(name, far) { const r = D.data.roads.filter(r => r.n === name).flatMap(r => r.pts).filter(p => Math.hypot(p[0], p[1]) < RMAX - 12); if (!r.length) return null; r.sort((a, b) => far(b) - far(a)); return r[0] }

// ---------------------------------------------------------------- waves of infected
const ZED = [], SPAWNS = [], PUPS = [];
const G = { wave: 0, left: 0, queue: 0, alive: 0, inter: 6, signal: 0, sigT: 0, extractOpen: false, best: 0 };
function zHP() { return 2 + G.wave * .55 }
function zSpeed() { return Math.min(3.6, 1.15 + G.wave * .13) }
function makeZombie(p, brute) {
  const pm = personModel(true); if (!pm) return null;
  pm.m.traverse(o => { if (o.isMesh && o.material) { const n = o.material.name || ''; if (/skin/.test(n)) o.material.color.setRGB(.6, .68, .58); else if (!/eye/.test(n)) o.material.color.multiplyScalar(.55) } });
  const Gp = new T.Group(); Gp.add(pm.m); Gp.position.copy(p); if (brute) Gp.scale.setScalar(1.35); scene.add(Gp);
  const b = pm.bones; if (b.upperarm_l) b.upperarm_l.rotation.set(-1.3 + rnd(-.2, .2), 0, -.3); if (b.upperarm_r) b.upperarm_r.rotation.set(-1.2 + rnd(-.2, .2), 0, .3); if (b.head) b.head.rotation.set(rnd(-.1, .3), 0, rnd(-.3, .3));
  const hp = zHP() * (brute ? 7 : 1); const runner = !brute && G.wave >= 4 && Math.random() < Math.min(.55, (G.wave - 3) * .12);
  pm.m.traverse(o => { if (o.isMesh && /eye/i.test(o.material.name || '')) { o.material.emissive = new T.Color(.6, 2.6, 3); o.material.color.setRGB(.5, .9, 1) } });
  const z = { runner, flinch: 0, G: Gp, b, hp, max: hp, spd: zSpeed() * (brute ? .75 : runner ? 1.75 : rnd(.85, 1.15)), atk: .5, ph: rnd(0, 6), dead: 0, brute, stuck: 0, fall: 0, groan: rnd(2, 8) };
  ZED.push(z); return z;
}
function startWave() {
  G.wave++; const n = 5 + G.wave * 3; G.queue = n; G.left = n; G.inter = 0;
  if (G.wave % 5 === 0) { G.queue++; G.left++; G.brute = 1 } else G.brute = 0;
  bannerWave(); AU.waveStart();
  if (G.wave >= 3 && drones.filter(d => !d.dead).length < Math.min(3, Math.floor(G.wave / 3))) { const a = rnd(0, 6.28); const d = makeDrone(UNDER ? pick(SPAWNS).clone().add(V(0, 3, 0)) : V(Math.cos(a) * 70, 30, Math.sin(a) * 70)); d.alert = 10; d.last.copy(P.p) }
}
function spawnTick(dt) {
  G.sp = (G.sp || 0) - dt; if (G.queue <= 0 || G.sp > 0 || ZED.filter(z => !z.dead).length >= 18) return;
  G.sp = Math.max(.35, 1.6 - G.wave * .08);
  const far = SPAWNS.filter(s => s.distanceTo(P.p) > 22); const sp = (far.length ? pick(far) : pick(SPAWNS)).clone().add(UNDER ? V(rnd(-.4, .4), 0, rnd(-.4, .4)) : V(rnd(-2, 2), 0, rnd(-2, 2)));
  const brute = G.brute && G.queue === 1; if (makeZombie(sp, brute)) G.queue--;
}
function killZombie(z, head) { z.dead = 1; z.fall = 0; G.left--; P.kills++; const pts = z.brute ? 500 : head ? 100 : 60; addPts(pts * (P.dbl > 0 ? 2 : 1), head); AU.zdie(z.G.position);
  if (Math.random() < .04) dropPowerup(z.G.position.clone()); if (G.left <= 0 && G.queue <= 0) { G.inter = 12; msg(`Wave ${G.wave} cleared`); AU.done() } }
function dropPowerup(p) { const kind = pick(['ammo', 'double', 'heal']); const col = { ammo: [2.6, 2.2, .6], double: [.5, 2.6, 1.2], heal: [2.6, .5, .6] }[kind];
  const s = new T.Sprite(new T.SpriteMaterial({ map: flakeTex, color: new T.Color(...col), toneMapped: false, blending: T.AdditiveBlending, transparent: true, depthWrite: false })); s.scale.setScalar(1.4); s.position.copy(p).add(V(0, 1, 0)); scene.add(s);
  PUPS.push({ s, kind, t: 20 }) }
function addPts(n, head) { P.pts += n; const e = document.createElement('div'); e.className = 'pop' + (head ? ' head' : ''); e.textContent = `+${n}${head ? ' headshot' : ''}`; $('pops').appendChild(e); setTimeout(() => e.remove(), 900) }
function spend(n) { if (P.pts < n) { msg(`Need ${n} points`); AU.ui(false); return false } P.pts -= n; AU.ui(true); return true }
function bannerWave() { const e = $('wavebig'); e.textContent = `Wave ${G.wave}`; e.style.transition = 'none'; e.style.opacity = 1; setTimeout(() => { e.style.transition = 'opacity 1s'; e.style.opacity = 0 }, 2200) }
function buyStation(p, label, cost, act) { const s = { p: p.clone(), r: 2.6, label: () => `${label} · ${cost}`, act: () => { if (spend(cost)) act() } }; INT.push(s); return s }
function wallBuy(p, word, cost, title) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#14181c'; g.fillRect(0, 0, 512, 256); g.strokeStyle = '#e8ecf4'; g.lineWidth = 6; g.strokeRect(14, 14, 484, 228);
  g.fillStyle = '#e8ecf4'; g.font = 'bold 64px "Chakra Petch", sans-serif'; g.textAlign = 'center'; g.fillText(title.toUpperCase(), 256, 120); g.font = '600 44px "Chakra Petch", sans-serif'; g.fillStyle = '#ffd27a'; g.fillText(cost + ' points', 256, 196);
  const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding;
  const board = new T.Mesh(new T.PlaneGeometry(1.6, .8), new T.MeshBasicMaterial({ map: t, toneMapped: false, color: new T.Color(1.4, 1.4, 1.4) })); board.position.copy(p).add(V(0, 1.6, 0)); board.lookAt(0, 1.6, 0); scene.add(board);
  const post = new T.Mesh(new T.BoxGeometry(.08, 1.6, .08), new T.MeshStandardMaterial({ color: 0x222428, metalness: .6, roughness: .5 })); post.position.copy(p).add(V(0, .8, 0)); scene.add(post);
  SPOTS.emitters.push({ p: p.clone().add(V(0, 2.2, 0)), c: 0xe8ecf4, i: 1, d: 6 });
  buyStation(p, `Buy ${title}`, cost, () => { const r = lookup(word); if (r && !r.err) { give(r); msg(r.def.name) } });
}
function ammoCrate(p) { const m = phModel('ammo') || new T.Mesh(new T.BoxGeometry(.8, .5, .5), new T.MeshStandardMaterial({ color: 0x4a5a3a })); m.position.copy(p); m.traverse(o => { if (o.isMesh) o.castShadow = true }); scene.add(m);
  SPOTS.emitters.push({ p: p.clone().add(V(0, 1.5, 0)), c: 0xffd27a, i: 1.2, d: 6 });
  buyStation(p, 'Buy ammo', 400, () => { P.res = P.resMax; P.inv.forEach(i => { if (i.def.b === 'gun' && i.def.uses) i.n = Math.max(i.n, i.def.uses) }); msg('Ammo refilled') }) }
function radio(p) { const m = phModel('radio') || new T.Mesh(new T.BoxGeometry(.6, .4, .3), new T.MeshStandardMaterial({ color: 0x333 })); m.position.copy(p).add(V(0, .8, 0)); scene.add(m);
  const t = new T.Mesh(new T.BoxGeometry(1, .8, .6), new T.MeshStandardMaterial({ color: 0x2a2c30, roughness: .6 })); t.position.copy(p).add(V(0, .4, 0)); t.castShadow = true; scene.add(t);
  const glow = new T.Mesh(new T.PlaneGeometry(.5, .25), new T.MeshBasicMaterial({ color: new T.Color(.4, 2.4, 2.4), toneMapped: false })); glow.position.copy(p).add(V(0, .65, .31)); scene.add(glow); G.radioGlow = glow; G.radio = p.clone();
  INT.push({ p: p.clone(), r: 2.4, label: () => G.signal ? '' : G.wave >= 5 ? 'Send the signal' : `Signal (from wave 5)`, act: () => { if (G.signal) return; if (G.wave < 5) { msg('The relay needs more power. Survive to wave 5.'); AU.ui(false); return } G.signal = 1; G.sigT = 90; msg('Signal sent. Rescue in 90 s. Hold out.'); AU.done() } }) }
function setupWorld() {
  const q = roadPoint('Queen Street West', p => -p[0]); SPAWN = freeCell(0, 0, 1);
  const s = roadPoint('Spadina Avenue', p => p[1]) || roadPoint('Spadina Avenue', p => -p[1]); EX = freeCell(s ? s[0] : 0, s ? s[1] : 60, 1);
  P.p.copy(SPAWN); P.yaw = 0;
  // spawn points: road ends at the arena edge
  D.data.roads.forEach(r => r.pts.forEach(p => { const d = Math.hypot(p[0], p[1]); if (d > RMAX - 14 && d < RMAX - 2) SPAWNS.push(freeCell(p[0], p[1], 1)) }));
  if (SPAWNS.length < 4) for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; SPAWNS.push(freeCell(Math.cos(a) * (RMAX - 8), Math.sin(a) * (RMAX - 8), 1)) }
  // extraction flare (hidden until the rescue arrives)
  EXB = new T.Mesh(new T.CylinderGeometry(1.3, 1.3, 120, 24, 1, true), new T.MeshBasicMaterial({ color: new T.Color(2.4, .2, .3), transparent: true, opacity: .2, side: T.DoubleSide, depthWrite: false, toneMapped: false, blending: T.AdditiveBlending })); EXB.position.set(EX.x, 60, EX.z); EXB.visible = false; scene.add(EXB);
  const r = new T.Mesh(new T.RingGeometry(3.6, 4, 48), new T.MeshBasicMaterial({ color: new T.Color(3, .3, .4), side: T.DoubleSide, toneMapped: false })); r.rotation.x = -Math.PI / 2; r.position.set(EX.x, .2, EX.z); r.visible = false; scene.add(r); G.exRing = r;
  // buy stations near the start
  shrine(freeCell(4, -6, 1)); shrine(freeCell(-40, 10, 1));
  ammoCrate(freeCell(-5, 4, 1)); radio(freeCell(6, 6, 1));
  wallBuy(freeCell(-9, -4, 1), 'shotgun', 1250, 'Shotgun'); wallBuy(freeCell(10, -3, 1), 'assault rifle', 1000, 'Rifle');
  streetcars(); streetProps();
  transformer(freeCell(30, -8, 1)); cooler(freeCell(-22, -8, 1));
  vent(freeCell(14, 3, 1)); vent(freeCell(-30, 2, 1));
  for (let i = 0; i < 4; i++) makeCoon(freeCell(rnd(-60, 60), rnd(-60, 60), 2));
}
const shardM = new T.MeshStandardMaterial({ color: 0x2de2e6, emissive: new T.Color(.2, 1.6, 1.7), roughness: .1, metalness: .2, toneMapped: false });
const SH = [];
function shard(p) { const m = new T.Mesh(new T.OctahedronGeometry(.28), shardM); m.position.copy(p); m.castShadow = true; scene.add(m); SH.push({ m, taken: 0 }); SPOTS.emitters.push({ p: p.clone(), c: 0x2de2e6, i: .9, d: 6 }) }
function dirTo(p) { const d = p.clone().sub(P.p); const f = V(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); const a = Math.atan2(f.x * d.z - f.z * d.x, f.x * d.x + f.z * d.z) * 180 / Math.PI; const w = Math.abs(a) < 30 ? 'ahead' : Math.abs(a) > 150 ? 'behind you' : a > 0 ? 'to your right' : 'to your left'; return `${Math.round(d.length())} m ${w}` }
function shrine(p) {
  const G = new T.Group(); G.position.copy(p); scene.add(G); const chalk = new T.MeshStandardMaterial({ color: 0x9a9eaa, roughness: .95 });
  const o = new T.Mesh(new T.BoxGeometry(.9, 3, .9), chalk); o.position.y = 1.5; o.castShadow = true; G.add(o); const base = new T.Mesh(new T.BoxGeometry(1.5, .3, 1.5), new T.MeshStandardMaterial({ color: 0x8a90a0, roughness: .9 })); base.position.y = .15; G.add(base);
  const rm = new T.MeshBasicMaterial({ color: new T.Color(.5, 2.8, 3), toneMapped: false });
  const rings = [0, 1].map(i => { const r = new T.Mesh(new T.TorusGeometry(1 + i * .35, .025, 8, 48), rm); r.rotation.x = Math.PI / 2; r.position.y = 1.8 + i * .5; G.add(r); return r });
  SPOTS.emitters.push({ p: p.clone().add(V(0, 2.5, 0)), c: 0x2de2e6, i: 2.4, d: 16 });
  const s = { p: p.clone(), G, rings, rm, spent: 0, r: 3, label: () => P.freeWord ? 'Write your free word' : 'Write a word at the shrine · 950', act: () => { if (!P.freeWord && !spend(950)) return; AU.chalk(); openLex(P.freeWord ? 'free' : 'shrine') } };
  INT.push(s);
}
function transformer(p) { const G = new T.Group(); G.position.copy(p); scene.add(G); const box = new T.Mesh(new T.BoxGeometry(1.3, 1.5, .9), new T.MeshStandardMaterial({ color: 0x3c5a48, roughness: .6, metalness: .5 })); box.position.y = .75; box.castShadow = true; G.add(box);
  const warn = new T.Mesh(new T.BoxGeometry(.4, .3, .02), new T.MeshBasicMaterial({ color: new T.Color(2.5, 2, .2), toneMapped: false })); warn.position.set(0, 1.1, .46); G.add(warn);
  const spark = new T.Sprite(new T.SpriteMaterial({ map: flakeTex, color: new T.Color(3, 3, 1.4), toneMapped: false, blending: T.AdditiveBlending, transparent: true })); spark.position.set(.4, 1.6, 0); spark.scale.setScalar(.5); G.add(spark);
  const s = { p: p.clone(), cd: 0, r: 2.6, spark, label: () => s.cd > 0 ? '' : 'Overcharge your shots · 1500', act: () => { if (s.cd > 0 || !spend(1500)) return; s.cd = 60; P.over = 30; msg('Overcharged. Every shot blows out blocks.'); AU.zap(p); noise(p, 45) } }; INT.push(s) }
function cooler(p) { const G = new T.Group(); G.position.copy(p); scene.add(G); const b = new T.Mesh(new T.BoxGeometry(1, 2, .8), new T.MeshStandardMaterial({ color: 0xd8dde6, roughness: .4, metalness: .3 })); b.position.y = 1; b.castShadow = true; G.add(b);
  const door = new T.Mesh(new T.BoxGeometry(.82, 1.6, .04), new T.MeshBasicMaterial({ color: new T.Color(1.2, 2.2, 2.4), toneMapped: false })); door.position.set(0, 1.05, .41); G.add(door);
  SPOTS.emitters.push({ p: p.clone().add(V(0, 1.5, 1)), c: 0xbfefff, i: 1, d: 6 });
  const s = { p: p.clone(), used: 0, r: 2.4, label: () => 'Patch up to full health · 500', act: () => { if (P.hp >= 100) { msg('Already at full health'); return } if (!spend(500)) return; P.hp = 100; msg('Patched up.') } }; INT.push(s) }
function vent(p) { const G = new T.Group(); G.position.copy(p); scene.add(G); const g = new T.Mesh(new T.CylinderGeometry(.6, .6, .05, 24), new T.MeshStandardMaterial({ color: 0x2a2c30, roughness: .6, metalness: .8 })); g.position.y = .03; G.add(g);
  const glow = new T.Mesh(new T.CircleGeometry(.5, 24), new T.MeshBasicMaterial({ color: new T.Color(2.2, .7, .2), toneMapped: false })); glow.rotation.x = -Math.PI / 2; glow.position.y = .06; G.add(glow);
  for (let i = 0; i < 18; i++) { const s = new T.Sprite(steamM); s.position.set(p.x, rnd(0, 4), p.z); s.scale.setScalar(rnd(.8, 2)); scene.add(s); STEAM.push({ s, o: p, v: rnd(.6, 1.4) }) }
  heatSrc.push({ p: p.clone(), r: 3.4 }); SPOTS.emitters.push({ p: p.clone().add(V(0, .8, 0)), c: 0xff7a2a, i: 1.4, d: 7 });
  }

// derelict streetcars frozen on the real Queen St / Spadina tracks (generic livery, destructible voxels)
function streetcars() {
  const rails = D.data.rails; let placed = 0; const used = [];
  for (const r of rails) for (let i = 1; i < r.length && placed < 4; i++) {
    const a = r[i - 1], b = r[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 18) continue;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2; if (Math.hypot(mx, mz) > RMAX - 30 || Math.hypot(mx, mz) < 25 || used.some(u => Math.hypot(u[0] - mx, u[1] - mz) < 35)) continue;
    const ax = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]); used.push([mx, mz]); placed++;
    const len = 15, w = 3, cx = Math.round(mx), cz = Math.round(mz), RED = 0xb8352c, CREAM = 0xd9cfb8;
    for (let u = -7; u < len - 7; u++) for (let v = -1; v < w - 1; v++) for (let y = 0; y < 4; y++) {
      const x = ax ? cx + u : cx + v, z = ax ? cz + v : cz + u, side = v === -1 || v === w - 2, end = u === -7 || u === len - 8;
      if (!side && !end && y > 0 && y < 3) continue; // hollow interior
      if (!side && !end && y === 0) { addVox(x, y, z, VT.METAL, 0x4a3a32, -1); continue }
      if (y === 3) { addVox(x, y, z, VT.SNOW, 0xffffff, -1); continue }
      if (y === 2) { if (Math.random() < .3) continue; addVox(x, y, z, VT.GLASS, Math.random() < .08 ? 0x8a2a20 : 0, -1); continue }
      addVox(x, y, z, VT.METAL, y === 0 ? 0x3a3434 : (u % 5 === 0 ? CREAM : RED), -1);
    }
    if (Math.random() < .7) shard(V(cx + .5, 1.2, cz + .5));
  }
}
function noise(p, r) { drones.forEach(d => { if (!d.dead && d.g.position.distanceTo(p) < r) { d.alert = Math.max(d.alert, 6); d.last.copy(p) } }) }

// ---------------------------------------------------------------- combat
function shoot(from, dir, speed, col, dmg, owner, opt) { const m = new T.Mesh(new T.BoxGeometry(.05, .05, .9), new T.MeshBasicMaterial({ color: new T.Color(col).multiplyScalar(3), toneMapped: false })); m.position.copy(from); m.lookAt(from.clone().add(dir)); scene.add(m); shots.push(Object.assign({ m, v: dir.clone().multiplyScalar(speed), dmg, owner, l: 3 }, opt || {})) }
function tracer(a, b, col) { const g = new T.BufferGeometry().setFromPoints([a, b]); const l = new T.Line(g, new T.LineBasicMaterial({ color: new T.Color(col).multiplyScalar(2.5), toneMapped: false, transparent: true, opacity: .8 })); scene.add(l); setTimeout(() => { scene.remove(l); g.dispose() }, 50) }
function hurt(n, why, from) {
  if (P.armor) n *= .5; P.hp -= n; flash('hurt', .7); AU.hurt(); shake(.25);
  if (from) { const d = from.clone().sub(P.p); const f = V(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); const a = Math.atan2(f.x * d.z - f.z * d.x, f.x * d.x + f.z * d.z); const i = $('dir').firstChild; i.style.transform = `rotate(${a}rad)`; i.style.opacity = 1; clearTimeout(i._t); i._t = setTimeout(() => i.style.opacity = 0, 700) }
  if (P.hp <= 0) die(why);
}
function raySphere(o, d, c, r) { const oc = o.clone().sub(c), b = oc.dot(d), q = oc.lengthSq() - r * r, h = b * b - q; if (h < 0) return null; const t = -b - Math.sqrt(h); return t > 0 ? t : null }
function entHit(o, d, max) { let best = null;
  drones.forEach(e => { if (e.dead) return; const t = raySphere(o, d, e.g.position, .75); if (t !== null && t < max && (!best || t < best.t)) best = { t, e, k: 'd' } });
  rivals.forEach(e => { if (e.dead) return; const t = raySphere(o, d, e.G.position.clone().add(V(0, 1.15, 0)), .6); if (t !== null && t < max && (!best || t < best.t)) best = { t, e, k: 'r' } });
  ZED.forEach(e => { if (e.dead) return; const sc = e.brute ? 1.35 : 1, b = e.G.position;
    const th = raySphere(o, d, b.clone().add(V(0, 1.68 * sc, 0)), .17 * sc); if (th !== null && th < max && (!best || th < best.t)) best = { t: th, e, k: 'z', head: 1 };
    const tb = raySphere(o, d, b.clone().add(V(0, 1.1 * sc, 0)), .42 * sc); if (tb !== null && tb < max && (!best || tb < best.t)) best = { t: tb, e, k: 'z', head: 0 };
    const tl = raySphere(o, d, b.clone().add(V(0, .5 * sc, 0)), .3 * sc); if (tl !== null && tl < max && (!best || tl < best.t)) best = { t: tl, e, k: 'z', head: 0 } });
  return best }
function damage(h, n) { const e = h.e; if (h.k === 'z') { const dmg = n * (h.head ? 2.6 : 1); e.hp -= dmg; hitmark(e.hp <= 0); addPts(10); const bp = e.G.position.clone().add(V(0, (h.head ? 1.65 : 1.1) * (e.brute ? 1.35 : 1), 0)); blood(bp); puff(bp, h.head ? 1.4 : .8); FX.mist(bp, e.dir || look()); AU.flesh(bp);
    if (h.dir) { e.G.position.x += h.dir.x * (h.head ? .3 : .18) * (e.brute ? .3 : 1); e.G.position.z += h.dir.z * (h.head ? .3 : .18) * (e.brute ? .3 : 1) } e.flinch = .35;
    if (e.hp <= 0) { if (h.head && e.b.head) { e.b.head.scale.setScalar(.001); puff(bp, 2.4); chip(bp, 0x6a0a0a, 14) } killZombie(e, h.head) } else e.stag = e.brute ? .1 : .3; return } e.hp -= n; hitmark(e.hp <= 0); if (h.k === 'd') { e.alert = 8; e.last.copy(P.p); if (e.hp <= 0) killDrone(e) } else { e.see = true; if (e.hp <= 0) killRival(e) } }
function killDrone(e) { e.dead = 1; P.kills++; chip(e.g.position, 0xff2a3d, 8); chip(e.g.position, 0x15171d, 14); AU.boom(.4, e.g.position); if (e.snd) { e.snd.o.stop() } scene.remove(e.g); scrap = Math.min(99, scrap + 3); msg('Drone down · +3 scrap') }
function killRival(e) { e.dead = 1; e.G.rotation.x = -Math.PI / 2; e.G.position.y = .25; scrap = Math.min(99, scrap + 4); if (e.carry) { P.shards += e.carry; flash('pick'); msg(`Rival down. You take ${e.carry} shard${e.carry > 1 ? 's' : ''}.`) } else msg('Rival down · +4 scrap'); e.carry = 0; setTimeout(() => scene.remove(e.G), 20000) }
// ---------------------------------------------------------------- gunfire FX: flash, tracers, sparks, dust, holes, brass, smoke
const FX = (() => {
  const cv = (n, draw) => { const c = document.createElement('canvas'); c.width = c.height = n; draw(c.getContext('2d'), n); const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t };
  const starTex = cv(128, (g, n) => { const h = n / 2; const gr = g.createRadialGradient(h, h, 0, h, h, h); gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(.18, 'rgba(255,214,140,.95)'); gr.addColorStop(.45, 'rgba(255,140,40,.35)'); gr.addColorStop(1, 'rgba(255,90,20,0)'); g.fillStyle = gr; g.fillRect(0, 0, n, n);
    g.globalCompositeOperation = 'lighter'; for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2 + Math.random() * .4, L = h * (.6 + Math.random() * .4); g.save(); g.translate(h, h); g.rotate(a); const lg = g.createLinearGradient(0, 0, L, 0); lg.addColorStop(0, 'rgba(255,230,170,.9)'); lg.addColorStop(1, 'rgba(255,120,30,0)'); g.fillStyle = lg; g.beginPath(); g.moveTo(0, -5); g.lineTo(L, 0); g.lineTo(0, 5); g.fill(); g.restore() } });
  const sideTex = cv(128, (g, n) => { g.translate(0, n); g.rotate(-Math.PI / 2); const lg = g.createLinearGradient(0, 0, n, 0); lg.addColorStop(0, 'rgba(255,240,200,1)'); lg.addColorStop(.35, 'rgba(255,170,70,.7)'); lg.addColorStop(1, 'rgba(255,90,20,0)'); g.fillStyle = lg; g.beginPath(); g.moveTo(0, n * .38); g.quadraticCurveTo(n * .5, n * .1, n, n * .5); g.quadraticCurveTo(n * .5, n * .9, 0, n * .62); g.fill() });
  const dotTex = cv(32, (g, n) => { const h = n / 2, gr = g.createRadialGradient(h, h, 0, h, h, h); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.4, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, n, n) });
  const smokeTex = cv(64, (g, n) => { for (let i = 0; i < 14; i++) { const x = n * (.3 + Math.random() * .4), y = n * (.3 + Math.random() * .4), r = n * (.12 + Math.random() * .2), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, n, n) } });
  const holeTex = cv(64, (g, n) => { const h = n / 2; let gr = g.createRadialGradient(h, h, 0, h, h, h); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(.16, 'rgba(10,8,6,1)'); gr.addColorStop(.26, 'rgba(60,52,44,.9)'); gr.addColorStop(.5, 'rgba(40,34,28,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, n, n);
    g.strokeStyle = 'rgba(15,12,10,.7)'; g.lineWidth = 1.2; for (let i = 0; i < 6; i++) { const a = Math.random() * 6.28; g.beginPath(); g.moveTo(h + Math.cos(a) * 6, h + Math.sin(a) * 6); g.lineTo(h + Math.cos(a + .3) * h * .55, h + Math.sin(a - .2) * h * .55); g.stroke() } });
  holeTex.encoding = T.LinearEncoding;
  const add = (map, col) => new T.MeshBasicMaterial({ map, color: col || 0xffffff, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, side: T.DoubleSide, fog: false });
  // muzzle: camera-facing star + two crossed side petals along the barrel
  const mz = new T.Group(); mz.visible = false;
  const mzStar = new T.Sprite(new T.SpriteMaterial({ map: starTex, color: new T.Color(3, 2.2, 1.4), transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false })); mzStar.scale.setScalar(.16); mz.add(mzStar);
  const petM = add(sideTex, new T.Color(2.6, 1.7, 1)); [0, Math.PI / 2].forEach(r => { const g = new T.PlaneGeometry(.075, .2); g.translate(0, .1, 0); g.rotateX(-Math.PI / 2); g.rotateZ(r); mz.add(new T.Mesh(g, petM)) });
  mz.traverse(o => { o.renderOrder = 12 });
  let mzT = 0, lightT = 0;
  // pools
  const SPN = 96, spark = new T.InstancedMesh(new T.PlaneGeometry(.018, 1).translate(0, -.5, 0), add(dotTex, new T.Color(3.2, 2, .9)), SPN); spark.frustumCulled = false; scene.add(spark);
  const SP = []; for (let i = 0; i < SPN; i++) { SP.push({ l: 0, p: V(), v: V() }); spark.setMatrixAt(i, ZERO) } let spI = 0;
  const SHN = 24, shellG = new T.CylinderGeometry(.0048, .0048, .019, 8); shellG.rotateZ(Math.PI / 2);
  const shell = new T.InstancedMesh(shellG, new T.MeshStandardMaterial({ color: 0xc8963c, metalness: 1, roughness: .28, envMapIntensity: 1.4 }), SHN); shell.frustumCulled = false; shell.castShadow = false; scene.add(shell);
  const SH = []; for (let i = 0; i < SHN; i++) { SH.push({ l: 0, p: V(), v: V(), r: new T.Euler(), w: V(), b: 0 }); shell.setMatrixAt(i, ZERO) } let shI = 0;
  const TRN = 8, TR = []; const trM = add(dotTex, new T.Color(3, 2.4, 1.5)); for (let i = 0; i < TRN; i++) { const m = new T.Mesh(new T.PlaneGeometry(.025, 1).translate(0, .5, 0), trM); m.visible = false; m.frustumCulled = false; scene.add(m); TR.push({ m, l: 0, a: V(), d: V(), len: 0, t: 0 }) } let trI = 0;
  const PFN = 24, PF = []; for (let i = 0; i < PFN; i++) { const s = new T.Sprite(new T.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0 })); s.visible = false; scene.add(s); PF.push({ s, l: 0, L: 1, v: V(), g: 1, o: .5 }) } let pfI = 0;
  const holeM = new T.MeshBasicMaterial({ map: holeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const _q = new T.Quaternion(), _s = V(), _y = V(0, 1, 0), _m = new T.Matrix4();
  function sparks(p, n, dirN, speed, col) { for (let k = 0; k < n; k++) { const d = SP[spI]; spI = (spI + 1) % SPN; d.l = rnd(.12, .38); d.p.copy(p); d.v.set(rnd(-1, 1), rnd(-.4, 1), rnd(-1, 1)).normalize().multiplyScalar(.55).add(dirN).normalize().multiplyScalar(speed * rnd(.5, 1.2)) } }
  function puffAt(p, col, size, life, vy, op) { const d = PF[pfI]; pfI = (pfI + 1) % PFN; d.s.material.color.set(col); d.s.position.copy(p); d.s.scale.setScalar(size); d.s.material.rotation = rnd(0, 6); d.l = d.L = life; d.v.set(rnd(-.2, .2), vy, rnd(-.2, .2)); d.g = size * 1.8; d.o = op; d.s.visible = true }
  return {
    attach(gunGroup, pos) { mz.position.copy(pos); gunGroup.add(mz) },
    muzzle(worldTip, dir) { mzT = .05; mz.visible = true; mz.rotation.z = rnd(0, 6); mz.scale.setScalar(rnd(.8, 1.25)); mzStar.material.rotation = rnd(0, 6);
      flashL.position.copy(worldTip); flashL.color.setHSL(.09, 1, .62); flashL.intensity = 3.5; flashL.distance = 9; lightT = .06;
      puffAt(worldTip.clone().addScaledVector(dir, .15), 0x9aa0aa, .12, .9, .35, .22) },
    tracer(a, b) { const t = TR[trI]; trI = (trI + 1) % TRN; t.a.copy(a); t.d.copy(b).sub(a); t.len = t.d.length(); t.d.normalize(); t.t = 0; t.l = 1; t.m.visible = true; t.m.quaternion.setFromUnitVectors(_y, t.d) },
    shell(worldPos, camQ) { const d = SH[shI]; shI = (shI + 1) % SHN; d.l = 4; d.b = 0; d.p.copy(worldPos); d.v.set(rnd(1.6, 2.4), rnd(1.8, 2.6), rnd(-.3, .4)).applyQuaternion(camQ).add(P.v.clone().multiplyScalar(.8)); d.r.set(rnd(0, 6), rnd(0, 6), 0); d.w.set(rnd(-25, 25), rnd(-25, 25), rnd(-25, 25)) },
    impact(p, n, kind) { const N = V(n[0], n[1], n[2]);
      const col = kind === 'snow' || kind === 'ground' ? 0xdfe6ef : kind === 'brick' ? 0x8a5a48 : kind === 'glass' ? 0xbfd8e8 : kind === 'metal' ? 0x9aa0a8 : 0xa49c90;
      if (kind !== 'snow' && kind !== 'ground') sparks(p, kind === 'metal' ? 10 : 5, N, kind === 'metal' ? 9 : 6);
      puffAt(p.clone().addScaledVector(N, .08), col, kind === 'snow' || kind === 'ground' ? .5 : .3, .7, .25, kind === 'snow' || kind === 'ground' ? .7 : .55);
      puffAt(p.clone().addScaledVector(N, .25), col, .18, .45, .6, .4) },
    hole(p, n) { const m = new T.Mesh(new T.PlaneGeometry(.09, .09), holeM); const N = V(n[0], n[1], n[2]); m.position.copy(p).addScaledVector(N, .01); m.lookAt(p.clone().add(N)); m.rotateZ(rnd(0, 6)); m.scale.setScalar(rnd(.8, 1.3)); return m },
    mist(p, dir) { puffAt(p, 0x5a0808, .35, .5, .1, .75); puffAt(p.clone().addScaledVector(dir, .3), 0x3a0505, .25, .6, -.2, .6) },
    update(dt) {
      if (mzT > 0) { mzT -= dt; if (mzT <= 0) mz.visible = false }
      if (lightT > 0) { lightT -= dt; flashL.intensity = Math.max(0, lightT / .06) * 3.5 } else flashL.intensity = 0;
      let any = false; for (let i = 0; i < SPN; i++) { const d = SP[i]; if (d.l <= 0) continue; any = true; d.l -= dt; d.v.y -= 9.8 * dt; d.p.addScaledVector(d.v, dt);
        const sp = d.v.length(); _q.setFromUnitVectors(_y, _s.copy(d.v).divideScalar(-sp || 1)); _m.compose(d.p, _q, _s.set(1, Math.min(.22, sp * .018), 1)); spark.setMatrixAt(i, d.l > 0 ? _m : ZERO) } if (any) spark.instanceMatrix.needsUpdate = true;
      any = false; for (let i = 0; i < SHN; i++) { const d = SH[i]; if (d.l <= 0) continue; any = true; d.l -= dt; d.v.y -= 9.8 * dt; d.p.addScaledVector(d.v, dt); d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
        const gy = solid(Math.floor(d.p.x), Math.floor(d.p.y - .01), Math.floor(d.p.z)) ? Math.floor(d.p.y - .01) + 1 : .02; if (d.p.y < gy + .005) { d.p.y = gy + .005; if (d.v.y < -.6) { d.b++; if (d.b < 3) AU.tink && AU.tink(d.p) } d.v.y = -d.v.y * .35; d.v.x *= .55; d.v.z *= .55; d.w.multiplyScalar(.5) }
        _m.compose(d.p, _q.setFromEuler(d.r), _s.set(1, 1, 1)); shell.setMatrixAt(i, d.l > 0 ? _m : ZERO) } if (any) shell.instanceMatrix.needsUpdate = true;
      TR.forEach(t => { if (t.l <= 0) return; t.t += dt * 340; const head = Math.min(t.len, t.t), tail = Math.max(0, head - 4.5); if (tail >= t.len - .01) { t.l = 0; t.m.visible = false; return } t.m.position.copy(t.a).addScaledVector(t.d, tail); t.m.scale.set(1, head - tail, 1) });
      PF.forEach(d => { if (d.l <= 0) return; d.l -= dt; d.s.position.addScaledVector(d.v, dt); d.s.scale.addScalar(d.g * dt); const k = d.l / d.L; d.s.material.opacity = d.o * k * k; if (d.l <= 0) d.s.visible = false });
    }
  };
})();
const MARKS = []; const markM = new T.MeshBasicMaterial({ color: 0x0a0806, transparent: true, opacity: .8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
function impact(p, h) { const vx = h.g ? null : VOX.get(key(h.x, h.y, h.z)); const kind = h.g ? 'ground' : !vx ? 'concrete' : ['brick', 'concrete', 'glass', 'snow', 'metal'][vx.t] || 'concrete';
  FX.impact(p, h.n, kind); if (h.g) Ground.stamp(p.x, p.z, 'hit', .12, Math.random() * 6.28); if (kind !== 'ground' && kind !== 'snow') chip(p, kind === 'brick' ? 0x6a4034 : 0x8a8070, 2, .6);
  if (MARKS.length > 80) scene.remove(MARKS.shift()); const m = FX.hole(p, h.n); m.userData.k = key(h.x, h.y, h.z); scene.add(m); MARKS.push(m); AU.ric && AU.ric(p) }
const PUFF = []; const puffMat = new T.SpriteMaterial({ color: 0x7a0a0a, transparent: true, depthWrite: false, opacity: .8 });
function puff(p, s) { let d = PUFF.find(d => d.l <= 0); if (!d) { if (PUFF.length > 30) return; d = { s: new T.Sprite(puffMat.clone()) }; d.s.material.map = flakeTex; scene.add(d.s); PUFF.push(d) } d.l = .45; d.s.position.copy(p); d.s.scale.setScalar(.3 * s); d.g = 1.6 * s; d.s.visible = true }
function blood(p) { chip(p, 0x3a0606, 7, .35); if (Math.random() < .5) Ground.stamp(p.x + rnd(-.6, .6), p.z + rnd(-.6, .6), 'blood', .2 + Math.random() * .2, Math.random() * 6.28) }
function hitmark(kill) { const h = $('hit'); h.className = 'hud' + (kill ? ' kill' : ''); h.style.opacity = 1; clearTimeout(h._t); h._t = setTimeout(() => h.style.opacity = 0, 140) }
const WEAP = new Set(['shark', 'gun', 'melee', 'smash', 'rocket', 'flare', 'charge', 'lance', 'grapple']);
function primary() { const it = P.sel >= 0 && P.inv[P.sel]; if (it && WEAP.has(it.def.b)) { if (!(it.cd > 0)) useItem() } else if (P.sel < 0) fire() }
const RLT = 1.9; function reload() { if (P.rl > 0 || P.mag >= P.magMax || P.res <= 0 || P.sel >= 0) return; P.rl = RLT; WA.rack = 0; AU.reload(); WA.idle = 0 }
function fire() {
  if (P.cd > 0 || P.rl > 0) return; if (P.mag <= 0) { P.cd = .3; AU.click(); reload(); return } P.mag--; P.cd = P.over > 0 ? .16 : .22; const sp1 = .016 * (1 - .8 * P.adsK) + (P.v.lengthSq() > 4 ? .01 : 0); const o = eye(), d = look().add(V(rnd(-sp1, sp1), rnd(-sp1, sp1), rnd(-sp1, sp1))).normalize();
  recoil(.05); muzzleFlash(d); AU.shot(null, false); FX.shell(gun.localToWorld(V(.03, .05, -.04)), cam.quaternion);
  const h = cast(o, d, 120), e0 = entHit(o, d, h ? h.t : 120), sh = LVL && LVL.raycast(o, d, e0 ? e0.t : h ? h.t : 120), e = sh ? null : e0, end = sh ? sh.point.clone() : o.clone().add(d.clone().multiplyScalar(e ? e.t : (h ? h.t : 120)));
  if (sh) { LVL.hit(sh.point, sh.normal, 1); FX.impact(sh.point, [sh.normal.x, sh.normal.y, sh.normal.z], sh.kind === 'glass' ? 'glass' : 'metal') }
  FX.tracer(muzzleTip(), end);
  if (sh) {} else if (e) { e.dir = d; damage(e, P.over > 0 ? 2 : 1) } else if (h) { if (P.over > 0 && !h.g) blast(end, 1.6); else impact(end, h) }
  noise(P.p, 22);
}
let recoilK = 0; function recoil(k) { recoilK = Math.min(.12, recoilK + k); P.pitch = Math.min(1.5, P.pitch + k * .25); P.yaw += rnd(-1, 1) * k * .06; WA.v.z += 26 * k; WA.v.y += 6 * k; WA.rv.x += 190 * k; WA.rv.z += rnd(-1, 1) * 60 * k; WA.rv.y += rnd(-1, 1) * 30 * k; WA.idle = 0; WA.insp = 0 }
let MZ = V(0, .03, -.2); function muzzleTip() { return P.sel < 0 ? gun.localToWorld(MZ.clone()) : cam.localToWorld(V(.2 - .2 * P.adsK, -.16 + .06 * P.adsK, -.9)) }
function muzzleFlash(d) { d = d || look(); FX.muzzle(muzzleTip(), d); if (P.sel >= 0) FX.attach(cam, cam.worldToLocal(muzzleTip())); else FX.attach(gun, MZ) }
function place() { if (scrap < 1) { msg('No scrap. Shoot a wall to salvage some.'); AU.ui(false); return } const h = cast(eye(), look(), 6); if (!h) return; const x = h.x + h.n[0], y = h.y + h.n[1], z = h.z + h.n[2];
  const px = P.p.x, pz = P.p.z; if (x + 1 > px - .3 && x < px + .3 && z + 1 > pz - .3 && z < pz + .3 && y + 1 > P.p.y && y < P.p.y + 1.8) return; if (y < 0 || solid(x, y, z)) return; addVox(x, y, z, VT.CONC, 0x9a7a5a, -1); scrap--; AU.step(false) }

// ---------------------------------------------------------------- item use
let inscribe = null;
function strip() { return `<div class="${P.sel < 0 ? 'on' : ''}"><small>1</small><em>Sidearm</em></div>` + [0, 1, 2, 3].map(i => { const it = P.inv[i]; if (!it) return `<div><small>${i + 2} · empty</small></div>`; const d = it.def; return `<div class="${i === P.sel ? 'on' : ''}"><small>${i + 2} · ${d.passive ? 'always on' : WEAP.has(d.b) ? (it.n ? it.n + ' left' : 'click') : it.n ? '×' + it.n + ' · F' : 'F to use'}</small><em>${esc(d.name)}</em></div>` }).join('') }
function showStrip() { const s = $('strip'); s.innerHTML = strip(); s.style.opacity = 1; clearTimeout(s._t); s._t = setTimeout(() => s.style.opacity = 0, 2200) }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])) }
function placePoint(maxd) { const h = cast(eye(), look(), maxd || 6); return h ? V(h.x + h.n[0] + .5, h.y + h.n[1], h.z + h.n[2] + .5) : P.p.clone().add(V(-Math.sin(P.yaw) * 2, 0, -Math.cos(P.yaw) * 2)) }
function propAt(p, it, size) { const a = it.def.asset; const ph = phFor(it); if (!ph && (!a || !a.parts || !a.parts.length)) return null; const g = ph ? (size ? fitTo(ph, size) : ph) : fitTo(buildAsset(a), size || Math.min(3, Math.max(.4, a.size || 1))); g.position.copy(p); scene.add(g); return g }
function useItem() {
  if (P.sel < 0) { if (P.inv.length) msg('Pick an item with 2–5'); return }
  const it = P.inv[P.sel]; if (!it) { msg('Empty slot. Earn words at Chalk Shrines.'); AU.ui(false); return } const D0 = it.def;
  if (D0.passive) { msg(`${D0.name} is always on.`); return } if (it.cd > 0) return;
  const o = eye(), d = look(); let used = true;
  switch (D0.b) {
    case 'melee': { swing(); let any = false; ZED.forEach(z => { if (z.dead) return; const c = z.G.position.clone().add(V(0, 1.1, 0)); if (c.distanceTo(o) < 3 && c.clone().sub(o).normalize().dot(d) > .5) { any = true; damage({ e: z, k: 'z', head: 0 }, (D0.dmg || 2) * 1.5); z.G.position.add(V(d.x, 0, d.z).multiplyScalar(.8)) } }); drones.concat(rivals).forEach(e => { if (e.dead) return; const c = (e.g || e.G).position.clone().add(V(0, e.G ? 1 : 0, 0)); if (c.distanceTo(o) < 3.4 && c.clone().sub(o).normalize().dot(d) > .55) { any = true; e.hp -= D0.dmg || 2; hitmark(e.hp <= 0); if (e.vel) e.vel.add(d.clone().multiplyScalar(14)); if (e.hp <= 0) (e.vel ? killDrone : killRival)(e) } });
      if (!any) { const h = cast(o, d, 3); if (h && !h.g) { blast(V(h.x + .5, h.y + .5, h.z + .5), D0.r || .7); AU.noise && AU.ctx && AU.noise(AU.out, AU.ctx.currentTime, .2, 1200, 200, 1, .5) } } break }
    case 'smash': { swing(); const h = cast(o, d, 4.2); if (h && !h.g) { blast(V(h.x + .5, h.y + .5, h.z + .5), 2); noise(P.p, 30); shake(.3); AU.boom(.25) } else used = false; break }
    case 'gun': { AU.shot(null, D0.heavy || D0.pellets); recoil(D0.pellets ? .12 : D0.heavy ? .09 : .05); muzzleFlash(d); FX.shell(cam.localToWorld(V(.3, -.1, -.5)), cam.quaternion); const sp0 = (D0.pellets ? .06 : .015) * (1 - .75 * P.adsK);
      for (let pi = 0; pi < (D0.pellets || 1); pi++) { const dd = d.clone().add(V(rnd(-sp0, sp0), rnd(-sp0, sp0), rnd(-sp0, sp0))).normalize(); const hh = cast(o, dd, D0.range), e = entHit(o, dd, hh ? hh.t : D0.range), end = o.clone().add(dd.clone().multiplyScalar(e ? e.t : hh ? hh.t : D0.range)); if (pi < 3) FX.tracer(muzzleTip(), end); if (e) { e.dir = dd; damage(e, D0.dmg) } else if (hh) impact(end, hh) } noise(P.p, 30); break }
    case 'gunOld': { const hh = cast(o, d, D0.range), e = entHit(o, d, hh ? hh.t : D0.range), end = o.clone().add(d.clone().multiplyScalar(e ? e.t : hh ? hh.t : D0.range));
      if (e) damage(e, D0.dmg); else if (hh) { if (D0.heavy && !hh.g) blast(V(hh.x + .5, hh.y + .5, hh.z + .5), 1.2); else impact(o.clone().add(d.clone().multiplyScalar(hh.t)), hh) } noise(P.p, 30); break }
    case 'shark': { const g = held && held.userData.shark; const mz = g ? g.userData.muzzle.getWorldPosition(V()) : o.clone(); const hh = cast(o, d, 80), e = entHit(o, d, hh ? hh.t : 80), end = o.clone().add(d.clone().multiplyScalar(e ? e.t : hh ? hh.t : 80));
      Scrawl.sharkFire(mz, d, e || hh ? end : null, { normal: hh ? V(hh.n[0], hh.n[1], hh.n[2]) : null, floorY: 0 }); if (g) g.userData.fireK = 1; recoil(.14); shake(.18); WA.v.z += 1.2;
      if (e) { e.dir = d; damage(e, 3.2) } else if (hh) { impact(end, hh); if (!hh.g) blast(V(hh.x + .5, hh.y + .5, hh.z + .5), 1.1) } ZED.forEach(z => { if (!z.dead && z.G.position.distanceTo(end) < 2.2 && z !== (e && e.e)) damage({ e: z, k: 'z', head: 0 }, 1.2) }); noise(P.p, 40); break }
    case 'rocket': shoot(o.add(d.clone().multiplyScalar(.8)), d, 45, 0xffb060, 0, 'p', { rocket: 1, l: 4 }); AU.boom(.25); recoil(.1); shake(.2); break;
    case 'flare': shoot(o.add(d.clone().multiplyScalar(.6)), d, 34, 0xff7a2a, 4, 'p', { grav: 9, flare: 1 }); AU.shot(null, false); break;
    case 'charge': shoot(o.add(d.clone().multiplyScalar(.6)), d.clone().add(V(0, .25, 0)).normalize(), 16, 0xff2a3d, 0, 'p', { grav: 14, charge: 1, l: 8 }); msg('Charge out. Two seconds.'); break;
    case 'grapple': { const h = cast(o, d, 45); if (!h) { used = false; msg('Nothing to hook.'); break } const tp = o.clone().add(d.clone().multiplyScalar(h.t)); tracer(o.clone().add(V(0, -.2, 0)), tp, 0xb8c0cc); P.v.copy(tp.sub(o).normalize().multiplyScalar(24)).add(V(0, 4, 0)); P.grap = .55; P.gr = false; break }
    case 'heat': { const p = placePoint(5); propAt(p, it, 1.2); heatSrc.push({ p, r: 6 }); const l = DYN.find(l => !l.intensity); if (l) { l.intensity = 2.2; l.position.copy(p).add(V(0, 1.4, 0)); l.life = 1e9 } msg('A pocket of warmth in the dark.'); break }
    case 'light': { const p = placePoint(5); propAt(p, it); burn(p, 40); msg('Light. Drones will notice.'); noise(p, 30); break }
    case 'heal': P.hp = Math.min(100, P.hp + (D0.amt || 40)); msg(`+${D0.amt || 40} health`); AU.ui(true); break;
    case 'eat': P.hp = Math.min(100, P.hp + 20); P.warm = Math.min(100, P.warm + 15); msg('+20 health · +15 warmth'); AU.ui(true); break;
    case 'decoy': { const p = placePoint(6); const m = propAt(p, it, .8) || fitTo(buildAsset({ parts: [{ s: 'sph', p: [0, .3, 0], d: [.3], c: '#77707a', m: 'fur' }] }), .8); if (!m.parent) { m.position.copy(p); scene.add(m) } decoys.push({ p: p.clone().add(V(0, .5, 0)), m, l: 14 }); drones.forEach(dd => { if (dd.g.position.distanceTo(p) < 60) dd.alert = 14 }); msg('Every drone nearby wants it.'); break }
    case 'emp': { let n = 0; drones.forEach(e => { if (!e.dead && e.g.position.distanceTo(P.p) < 20) { e.dis = 8; n++ } }); rivals.forEach(r => { if (!r.dead && r.G.position.distanceTo(P.p) < 20) r.stun = 4 }); ring(P.p, 0x2de2e6); AU.zap(P.p); msg(`EMP: ${n} drone${n === 1 ? '' : 's'} down.`); break }
    case 'freeze': { let n = 0; drones.forEach(e => { if (!e.dead && e.g.position.distanceTo(P.p) < 14) { e.dis = 5; n++ } }); ring(P.p, 0xbfe8ff); msg(`Frost burst: ${n} frozen.`); break }
    case 'power': P.over = 20; msg('Overcharged for 20 s.'); AU.zap(P.p); break;
    case 'wings': P.v.y = 12; P.v.add(V(d.x, 0, d.z).normalize().multiplyScalar(8)); P.gr = false; P.grap = .3; chip(P.p, 0xff8a2a, 8); AU.boom(.15); break;
    case 'lance': { const end = o.clone().add(d.clone().multiplyScalar(60)); tracer(o.clone().add(V(-.2, -.2, 0)), end, 0x2de2e6); AU.zap(o); for (let t = 1; t < 60; t += .5) blast(o.clone().add(d.clone().multiplyScalar(t)), .9);
      ZED.forEach(z => { if (z.dead) return; const c = z.G.position.clone().add(V(0, 1.1, 0)); const t = c.clone().sub(o).dot(d); if (t > 0 && t < 60 && o.clone().add(d.clone().multiplyScalar(t)).distanceTo(c) < 1.2) damage({ e: z, k: 'z', head: 0 }, 8) });
      drones.concat(rivals).forEach(e => { if (e.dead) return; const c = (e.g || e.G).position.clone().add(V(0, e.G ? 1.1 : 0, 0)); const t = c.clone().sub(o).dot(d); if (t > 0 && t < 60 && o.clone().add(d.clone().multiplyScalar(t)).distanceTo(c) < 1.2) { e.hp -= 6; if (e.hp <= 0) (e.vel ? killDrone : killRival)(e) } }); noise(P.p, 60); shake(.4); break }
    case 'ladder': { const p = placePoint(4); const g = propAt(p, it, 3.2); P.ladders.push(new T.Box3(V(p.x - .8, p.y, p.z - .8), V(p.x + .8, p.y + 3.6, p.z + .8))); msg('Hold W against it to climb.'); break }
    case 'bridge': { const f = V(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); const y = Math.floor(P.p.y) - 1; for (let i = 1; i < 6; i++) { const x = Math.floor(P.p.x + f.x * i), z = Math.floor(P.p.z + f.z * i); if (y >= 0) addVox(x, y, z, VT.CONC, 0x8a6a4a, -1) } msg('A span appears underfoot.'); break }
    case 'wall': { const f = V(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)), r = V(-f.z, 0, f.x), c = P.p.clone().add(f.multiplyScalar(2.5)); for (let i = -1; i <= 1; i++) for (let y = 0; y < 2; y++) addVox(Math.floor(c.x + r.x * i), Math.floor(P.p.y) + y, Math.floor(c.z + r.z * i), VT.CONC, 0x8a8278, -1); msg('Cover.'); break }
    case 'throw': { const p = placePoint(8); propAt(p, it); noise(p, 25); msg('It clatters. Drones turn toward the sound.'); break }
    default: used = false;
  }
  if (!used) return; if (D0.cd) it.cd = D0.cd; if (it.n) { it.n--; if (it.n <= 0) { P.inv.splice(P.sel, 1); P.sel = P.inv.length ? Math.min(P.sel, P.inv.length - 1) : -1; msg(`${D0.name} used up.`); showHeld() } } showStrip();
}
let swingT = 0; function swing() { swingT = .25; AU.ctx && AU.noise(AU.out, AU.ctx.currentTime, .18, 2200, 400, 1.5, .25, 'bandpass') }
function ring(p, c) { const m = new T.Mesh(new T.RingGeometry(.5, 1, 48), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(2), transparent: true, side: T.DoubleSide, toneMapped: false })); m.rotation.x = -Math.PI / 2; m.position.set(p.x, p.y + .5, p.z); scene.add(m); let s = 1; const iv = setInterval(() => { s += 1.4; m.scale.setScalar(s); m.material.opacity = 1 - s / 22; if (s > 22) { clearInterval(iv); scene.remove(m) } }, 16) }
function explode(p, r, dmg) { ZED.forEach(z => { if (!z.dead && z.G.position.distanceTo(p) < r + 2.5) damage({ e: z, k: 'z', head: 0 }, dmg * 3) }); dust(p, r * .6); blast(p, r); Ground.stamp(p.x, p.z, 'scorch', r * .9, Math.random() * 6.28); chip(p, 0xff7a2a, 24); noise(p, 70); AU.boom(1, p); burn(p, 1.2); const pd = P.p.distanceTo(p); shake(clamp(1.2 - pd / 30, .1, 1));
  drones.forEach(e => { if (!e.dead && e.g.position.distanceTo(p) < r + 2) { e.hp -= dmg; if (e.hp <= 0) killDrone(e) } }); rivals.forEach(e => { if (!e.dead && e.G.position.distanceTo(p) < r + 1.5) { e.hp -= dmg; if (e.hp <= 0) killRival(e) } });
  if (pd < r + 1) hurt(Math.round(dmg * 8 * (1 - pd / (r + 1))), 'Caught in your own blast.', p) }
function burn(p, life) { const l = DYN.find(l => !l.intensity) || DYN[0]; l.position.copy(p).add(V(0, .6, 0)); l.life = life || 20; l.intensity = 2.2; chip(p, 0xff7a2a, 8) }

// ---------------------------------------------------------------- lexicon UI
let lexMode = 'free';
const STARTERS = ['parka', 'crowbar', 'flare', 'shotgun', 'ladder', 'medkit'];
function openLex(mode) {
  lexMode = mode; state = 'lex'; try { document.exitPointerLock() } catch (e) {}
  $('lext').textContent = mode === 'free' ? 'Your first word' : 'The shrine answers';
  $('lexmsg').textContent = mode === 'free' ? 'One free item. Rare items come from shrines.' : 'Rare items allowed.';
  $('lexmsg').style.color = 'var(--dim)';
  sugg(mode === 'free' ? STARTERS : ['railgun', 'jetpack', 'emp', 'grenade launcher', 'sledgehammer', 'medkit']);
  show('lex'); $('lexw').value = '';
}
function sugg(list) { $('sugg').innerHTML = list.map(w => `<button type="button" data-w="${esc(w)}">${esc(w)}</button>`).join('') }
$('sugg').onclick = e => { const b = e.target.closest('button'); if (b) { $('lexw').value = b.dataset.w; $('lexf').requestSubmit() } };
$('lexf').addEventListener('submit', e => {
  e.preventDefault(); const w = $('lexw').value.trim(); const r = lookup(w);
  const bad = (t, near) => { $('lexmsg').textContent = t; $('lexmsg').style.color = 'var(--amber)'; AU.ui(false); const base = lexMode === 'free' ? STARTERS : ['railgun', 'jetpack', 'emp', 'grenade launcher', 'sledgehammer', 'medkit']; sugg([...new Set((near || []).concat(base))].slice(0, 6)) };
  if (r.err) return bad(r.err, r.near);
  if (lexMode === 'free' && (r.def.tier || 1) >= 3) return bad(`\u201c${w}\u201d = ${r.def.name}: too heavy for a first word. Earn it at a Chalk Shrine.`);
  give(r); P.freeWord = false; P.words.push(r.def.name); AU.chalk(); resume(); msg(r.def.name); showStrip(); 
});
// write a word anywhere: first is free, then it costs points (risk = time spent fighting for them)
const WORD_COST = 950;
function writeWord() {
  if (!P.freeWord && P.pts < WORD_COST) { AU.ui(false); msg('Earn ' + (WORD_COST - P.pts) + ' more points to write'); return }
  firing = false;
  Scrawl.openCard({
    to: V(.18, -.18, -.5),
    onSubmit: w => { w = (w || '').toUpperCase(); if (w === 'SHARK') return 'shark'; if (/^(FLOCK|CRANES?|BIRDS?)$/.test(w)) return 'flock';
      const r = lookup(w.toLowerCase()); if (r.err) return false; if (P.freeWord && (r.def.tier || 1) >= 3) return false; writeWord.r = r; return 'item' },
    onDone: (kind, w) => {
      if (!P.freeWord) spend(WORD_COST); P.freeWord = false; P.words.push(w);
      if (kind === 'shark') give({ id: 'shark', def: { name: 'Shark', b: 'shark', cd: .45, uses: 40, tier: 3 }, word: 'shark' });
      else if (kind === 'flock') { const o = cam.localToWorld(V(0, -.1, -1)); Scrawl.flock({ origin: o, dir: look(), targets: () => ZED.filter(z => !z.dead).map(z => z.G).concat(drones.filter(d => !d.dead).map(d => d.g)), aimY: 1.2,
          onHit: g => { const z = ZED.find(z => z.G === g); if (z) { z.dir = look(); damage({ e: z, k: 'z', head: 0 }, 1.6) } const dr = drones.find(d => d.g === g); if (dr) { dr.hp -= 1; if (dr.hp <= 0 && !dr.dead) killDrone(dr) } } }) }
      else if (writeWord.r) give(writeWord.r);
    }
  });
}
function give(r) { const d = r.def; if (!d.cd && !d.passive) d.cd = { rocket: .9, charge: .8, flare: .6, lance: .8, emp: 1, smash: 1.2, melee: .5, gun: .25 }[d.b] || .35; if (d.b === 'gun' && /shotgun|blunderbuss/.test(r.word || '')) { d.pellets = 8; d.cd = Math.max(d.cd, .75); d.dmg = Math.max(1, d.dmg * .6); d.uses = 24 } if (d.passive === 'parka') P.parka = true; if (d.passive === 'armor') P.armor = true; if (d.passive === 'stealth') P.stealth = true; if (d.passive === 'ride') P.ride = true;
  const ex = P.inv.find(i => i.id === r.id); if (ex && d.uses) { ex.n += d.uses } else if (!ex) { const it = { id: r.id, def: Object.assign({}, d, { asset: d.asset || r.asset }), n: d.uses || 0, cd: 0 }; if (P.inv.length >= 4) P.inv[Math.max(0, P.sel)] = it; else P.inv.push(it); P.sel = P.inv.indexOf(it) } showHeld() }

// ---------------------------------------------------------------- HUD helpers
let sayT = 0; function msg(t) { const e = $('say'); e.textContent = t; e.style.opacity = 1; clearTimeout(sayT); sayT = setTimeout(() => e.style.opacity = 0, 2600) }
function fx(id, v) { const e = $(id), t = (+v).toFixed(2); if (e.style.opacity !== t) e.style.opacity = t }
function flash(id, v) { $(id).style.opacity = v || 1 }
function ringP(f) { $('ring').setAttribute('stroke-dashoffset', (113 * (1 - Math.min(1, f))).toFixed(1)); $('trk').style.opacity = f > 0 ? 1 : 0 }
function edgeTex(kind) {
  const w = 480, h = 270, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), im = g.createImageData(w, h), Dd = im.data;
  const N = 32, G = []; for (let i = 0; i < (N + 1) * (N + 1); i++) G.push(Math.random()); const sm = t => t * t * (3 - 2 * t);
  const vn = (x, y) => { x = (x % 1) * N; y = (y % 1) * N; const xi = x | 0, yi = y | 0, xf = sm(x - xi), yf = sm(y - yi), i = yi * (N + 1) + xi, a = G[i], b = G[i + 1], cc = G[i + N + 1], d = G[i + N + 2]; return a + (b - a) * xf + (cc - a) * yf + (a - b - cc + d) * xf * yf };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = x / w, v = y / h; const n = vn(u, v) * .5 + vn(u * 2.3 + .1, v * 2.3 + .3) * .3 + vn(u * 5.1 + .7, v * 5.1 + .2) * .2; let A, Rr, Gc, Bb;
    if (kind === 'frost') { const cd = Math.min(Math.hypot(u, v), Math.hypot(1 - u, v), Math.hypot(u, 1 - v), Math.hypot(1 - u, 1 - v)); const f = Math.max((.42 - cd) * 2.4, (v - .83) * 4) + (n - .5) * .55; A = clamp(f * 1.8, 0, .9); const fine = vn(u * 9.7 + .3, v * 9.7 + .6); A = Math.min(1, A * (.75 + fine * .5)); Rr = 210 + fine * 45; Gc = 228 + fine * 27; Bb = 255 }
    else { const dr = vn(u * 3.1 + .5, .37) * .6 + vn(u * 11.7 + .2, .61) * .4, dl = .04 + vn(u * 2.3 + .9, .2) * .08; const top = v < dl && dr > .62 ? (dl - v) / dl * (dr - .62) * 6 : 0; const side = Math.abs(u - .5) * 2, mid = 1 - Math.abs(v - .45) * 1.2; const f = (side - .76) * 3.4 * clamp(mid, .2, 1) + (n - .5) * .7 + top; A = clamp(f * 2.2, 0, .92); Rr = 55 + n * 80; Gc = n * 6; Bb = 6 + n * 8 }
    const k = (y * w + x) * 4; Dd[k] = Rr; Dd[k + 1] = Gc; Dd[k + 2] = Bb; Dd[k + 3] = A * 255 }
  g.putImageData(im, 0, 0);
  if (kind === 'frost') { g.strokeStyle = 'rgba(235,245,255,.35)'; g.lineWidth = 1; for (let i = 0; i < 70; i++) { const side = i % 4; let x = side === 0 ? 0 : side === 1 ? w : Math.random() * w, y = side < 2 ? Math.random() * h : side === 2 ? 0 : h; let a = Math.atan2(h / 2 - y, w / 2 - x) + rnd(-.6, .6), L = rnd(20, 70); g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 4; j++) { x += Math.cos(a) * L / 4; y += Math.sin(a) * L / 4; g.lineTo(x, y); a += rnd(-.5, .5) } g.stroke() } }
  return c.toDataURL();
}
$('frost').style.backgroundImage = `url(${edgeTex('frost')})`; $('blood').style.backgroundImage = `url(${edgeTex('blood')})`;
function interact() { const n = P.near; if (n && n.label()) n.act() }
function die(why) { if (state === 'end') return; state = 'end'; try { document.exitPointerLock() } catch (e) {} $('endt').textContent = 'Lost in the snow'; $('endd').textContent = `${why} The ${P.shards} shard${P.shards === 1 ? '' : 's'} you carried are gone. Drones\u00a0downed:\u00a0${P.kills}.`; show('end') }
function extract() { state = 'end'; try { document.exitPointerLock() } catch (e) {} let best = 0; try { best = +localStorage.getItem('scrawl6-best') || 0; if (P.shards > best) localStorage.setItem('scrawl6-best', P.shards) } catch (e) {}
  $('endt').textContent = 'Extracted'; $('endd').textContent = `Rescued after wave ${G.wave}. Infected killed: ${P.kills} · points ${P.pts}. Words: ${P.words.join(', ') || 'none'}.`; show('end') }


// ---------------------------------------------------------------- underground levels (js/station.js): bayview | line2 | path
function buildUnder() {
  LVL = Station.build({ T, scene, addVox, VT, aurl: AURL, variant: LEVEL, solid, renderer: R, onSound: (n, q, v) => SSYN && SSYN(n, q, v) });
  MATS = LVL.voxelMaterials.map((m, i) => m || MATS[i]);
  const e = LVL.env || {}; if (e.background != null) scene.background = new T.Color(e.background); if (e.fog) scene.fog = new T.FogExp2(e.fog[0], e.fog[1]);
  if (e.hemisphere) { hemi.color.set(e.hemisphere[0]); hemi.groundColor.set(e.hemisphere[1]); hemi.intensity = e.hemisphere[2] } if (e.exposure) R.toneMappingExposure = e.exposure;
  moon.intensity = 0; moon.castShadow = false; LP.forEach(l => l.intensity = 0); sky.visible = false;
  const s = LVL.spawn; SPAWN = V(s.x, s.y, s.z); P.p.copy(SPAWN); P.yaw = s.yaw || 0;
  LVL.enemySpawns.forEach(q => SPAWNS.push(V(q.x, q.y, q.z)));
  const w = LVL.waypoints[0]; EX = V(w.x, w.y, w.z);
  if (LVL.train && LVL.train.state !== 'none') LVL.train.auto = true;
  $('hobj').textContent = '01 · REACH THE SURFACE';
}
const ACT = [];
function underTick(dt) {
  ACT.length = 0; ACT.push(P.p); for (const z of ZED) if (!z.dead) ACT.push(z.G.position);
  LVL.update(dt, tt, ACT);
  const tr = LVL.train; if (tr && tr.state !== 'none') {
    if (tr.rumble > .05) shake(Math.max(shakeA, tr.rumble * .35));
    if (Math.abs(tr.speed) > 2) { const b = tr.bounds; for (const z of ZED) if (!z.dead && b.containsPoint(z.G.position.clone().add(V(0, 1, 0)))) { z.dir = V(Math.sign(tr.speed), .3, 0); damage({ e: z, k: 'z', head: 0 }, 99) }
      if (b.containsPoint(P.p.clone().add(V(0, 1, 0)))) hurt(200, 'The train.') } }
  navTick(dt);
}
function surfaceOpen() { return UNDER && G.wave >= 3 && G.left === 0 && G.queue === 0 }
function objective() {
  if (!UNDER) {
    if (G.extractOpen) return exT ? 'Hold the flare' : 'Red flare · ' + dirTo(EX);
    if (G.signal) return 'Rescue in ' + Math.ceil(G.sigT) + ' s';
    return G.wave >= 5 ? 'Radio · ' + dirTo(G.radio) : 'Radio unlocks at wave 5';
  }
  if (!surfaceOpen()) return districtName + ' · Hold through wave 3';
  const box = name => LVL.navBoxes.find(b => b.name === name);
  const stairs = box('stairs'), hall = box('corridor');
  if (P.p.y < 5.9) {
    const x = (stairs.x0 + stairs.x1) / 2;
    return 'Stairs · ' + dirTo(V(x, P.p.y, clamp(P.p.z + 3, stairs.z0 + 1, stairs.z1)));
  }
  if (P.p.x < hall.x0) return 'Concourse · ' + dirTo(V(hall.x0, 6, (hall.z0 + hall.z1) / 2));
  return 'Surface · ' + dirTo(EX);
}
// Transfer only run data. A fresh street scene owns its own geometry, AI and timers.
const carriedFields = ['inv','sel','words','pts','kills','freeWord','armor','parka','stealth','ride','shards'];
const transferKey = 'scrawl6-transfer';
function surface() {
  if (state === 'end') return;
  state = 'end'; document.exitPointerLock?.();
  $('endt').textContent = 'Platform clear';
  $('endd').textContent = districtName + ' · ' + P.kills + ' kills · ' + P.pts + ' points. Continue with your items and points. Health and ammo refill at the surface.';
  $('continueRun').hidden = false; show('end');
}
$('continueRun').onclick = () => {
  const payload = { scrap };
  for (const k of carriedFields) payload[k] = P[k];
  try { sessionStorage.setItem(transferKey, JSON.stringify(payload)) }
  catch { $('endd').textContent = 'Allow session storage to carry your items to the surface.'; return }
  const url = new URL(location.href);
  url.searchParams.set('level','street'); url.searchParams.set('continue','1');
  location.replace(url);
};
function receiveRun() {
  const url = new URL(location.href);
  if (UNDER || !url.searchParams.has('continue')) return;
  url.searchParams.delete('continue'); history.replaceState(null,'',url);
  try {
    const run = JSON.parse(sessionStorage.getItem(transferKey));
    sessionStorage.removeItem(transferKey);
    if (!run) return;
    scrap = run.scrap;
    for (const k of carriedFields) {
      if (k in run) P[k] = run[k];
    }
    G.wave = 3;
    $('brief').textContent = 'Wave 4 · ' + P.pts + ' points · ' + P.inv.length + ' items. Send the radio signal at wave five.';
    $('go').textContent = 'Enter Queen & Spadina';
  } catch { $('brief').textContent = 'The previous run could not be restored. Start a fresh street run.' }
}
// flow field over walkable voxel cells (step up/down 1), rebuilt as the player moves
const NAV = { m: new Map(), cell: '', t: 0 };
const walk = (x, y, z) => !solid(x, y, z) && !solid(x, y + 1, z) && solid(x, y - 1, z);
function navTick(dt) {
  NAV.t -= dt; const px = Math.floor(P.p.x), pz = Math.floor(P.p.z); let py = Math.round(P.p.y); while (py > 0 && !solid(px, py - 1, pz)) py--;
  const c = px + ',' + py + ',' + pz; if (NAV.t > 0 || c === NAV.cell) return; NAV.t = .5; NAV.cell = c;
  const m = new Map(), q = [[px, py, pz]]; m.set(c, null); let qi = 0;
  while (qi < q.length && q.length < 26000) { const [x, y, z] = q[qi++];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const dy of [0, 1, -1]) { const nx = x + dx, ny = y + dy, nz = z + dz, k = nx + ',' + ny + ',' + nz; if (m.has(k)) continue;
      if (!walk(nx, ny, nz)) continue; if (dy === 1 && solid(x, y + 2, z)) continue; if (dy === -1 && solid(nx, y + 1, nz)) continue;
      m.set(k, [x - nx, y - ny, z - nz]); q.push([nx, ny, nz]); break } }
  NAV.m = m;
}
function navDir(pos) { const x = Math.floor(pos.x), z = Math.floor(pos.z); let y = Math.round(pos.y);
  for (const yy of [y, y + 1, y - 1]) { const d = NAV.m.get(x + ',' + yy + ',' + z); if (d) { const t = V(x + d[0] + .5 - pos.x, 0, z + d[2] + .5 - pos.z); return t.lengthSq() > 1e-4 ? t.normalize() : null } }
  return null }

// ---------------------------------------------------------------- main loop
let last = performance.now(), tt = 0, exT = 0, surged = false, diffT = 0, lightT = 0, bob = 0;
const tmpQ = new T.Quaternion();
function update(dt) {
  tt += dt;
  // movement
  cam.rotation.set(P.pitch, P.yaw, 0, 'YXZ');
  const f = V(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)), r = V(-f.z, 0, f.x), wish = V();
  if (keys.KeyW) wish.add(f); if (keys.KeyS) wish.sub(f); if (keys.KeyD) wish.add(r); if (keys.KeyA) wish.sub(r);
  const run = keys.ShiftLeft || keys.ShiftRight, sp = (run ? 7.8 : 4.6) * (P.ride ? 1.5 : 1); if (wish.lengthSq()) wish.normalize().multiplyScalar(sp);
  const k = P.gr ? 1 : (P.grap > 0 ? 0 : .15); P.v.x += (wish.x - P.v.x) * Math.min(1, k * 11 * dt); P.v.z += (wish.z - P.v.z) * Math.min(1, k * 11 * dt);
  const onLadder = P.ladders.some(b => b.containsPoint(P.p.clone().add(V(0, .5, 0))));
  P.grap -= dt; if (onLadder && keys.KeyW) { P.v.y = 3.2 } else P.v.y -= (P.grap > 0 ? 6 : 20) * dt; if (P.v.y < -40) P.v.y = -40;
  const p = P.p;
  let nx = p.x + P.v.x * dt; if (!hitAt(nx, p.y, p.z)) p.x = nx; else if (P.gr && !hitAt(nx, p.y + 1.02, p.z)) { p.x = nx; p.y += 1.02 } else P.v.x = 0;
  let nz = p.z + P.v.z * dt; if (!hitAt(p.x, p.y, nz)) p.z = nz; else if (P.gr && !hitAt(p.x, p.y + 1.02, nz)) { p.z = nz; p.y += 1.02 } else P.v.z = 0;
  const wasAir = !P.gr, vy = P.v.y;
  let ny = p.y + P.v.y * dt; if (!hitAt(p.x, ny, p.z)) { p.y = ny; P.gr = false } else { if (P.v.y < 0) { P.gr = true; p.y = Math.floor(ny) + 1; if (hitAt(p.x, p.y, p.z)) p.y = ny - P.v.y * dt; if (wasAir && vy < -12) { hurt(Math.round((-vy - 12) * 3), 'The fall finished you.'); shake(.4) } } P.v.y = 0 }
  const dc = Math.hypot(p.x, p.z); if (dc > RMAX) { p.x *= RMAX / dc; p.z *= RMAX / dc }
  // camera: bob, recoil, shake
  const moving = P.gr && wish.lengthSq() > 0; bob += dt * (moving ? (run ? 13 : 9) : 0);
  P.stepT -= dt * (moving ? (run ? 1.6 : 1) : 0); if (moving && P.stepT <= 0) { P.stepT = .42; AU.step(true); P.foot = -(P.foot || 1); const cy = Math.cos(P.yaw), sy = Math.sin(P.yaw); Ground.stamp(P.p.x + cy * P.foot * .11, P.p.z - sy * P.foot * .11, 'foot', .18, Math.atan2(-sy, -cy) + P.foot * .12) }
  shakeA = Math.max(0, shakeA - dt * 1.8); const sh = shakeA * shakeA;
  cam.position.set(p.x + rnd(-1, 1) * sh * .08, p.y + 1.62 + (moving ? Math.sin(bob) * .045 : 0) + rnd(-1, 1) * sh * .08, p.z);
  if (LVL) { liftK += (LVL.camLift(p.x, p.y, p.z) - liftK) * Math.min(1, dt * 12); cam.position.y += liftK; underTick(dt) }
  recoilK *= Math.exp(-dt * 9); FX.update(dt); Ground.update(dt, P.p);
  for (const z of ZED) { if (z.dead) continue; const zp = z.G.position; if (z.lp) { z.fd = (z.fd || 0) + Math.hypot(zp.x - z.lp.x, zp.z - z.lp.z); if (z.fd > .7 && zp.y < .3) { z.fd = 0; z.ft = -(z.ft || 1); const a = Math.atan2(zp.x - z.lp.x, zp.z - z.lp.z); Ground.stamp(zp.x + Math.cos(a) * z.ft * .12, zp.z - Math.sin(a) * z.ft * .12, 'foot', z.brute ? .24 : .18, a) } z.lp.copy(zp) } else z.lp = zp.clone() }
  P.adsK += ((P.ads ? 1 : 0) - P.adsK) * Math.min(1, dt * 12); const fv = S.fov * (1 - .3 * P.adsK); if (Math.abs(cam.fov - fv) > .05) { cam.fov = fv; cam.updateProjectionMatrix() }
  gun.visible = P.sel < 0; $('cross').style.opacity = 1 - P.adsK;
  vmAnimate(dt, tt, moving, run, wasAir && P.gr ? vy : 0); swingT = Math.max(0, swingT - dt);
  Scrawl.update(dt); if (held && held.userData.shark) { const g = held.userData.shark; let st = 'idle'; if (g.userData.drawT > 0) { g.userData.drawT -= dt; st = 'draw' } if (g.userData.fireK) { st = 'fire'; g.userData.fireK = 0 } else if (WA.insp > 0) st = 'inspect'; Scrawl.sharkAnim(g, st, dt, { mx: WA.mx, my: WA.my, move: moving, run }) }
  if (held) held.rotation.z = swingT > 0 ? Math.sin((1 - swingT / .25) * Math.PI) * 1.2 : 0;
  // timers
  P.cd -= dt; P.over -= dt; P.soak -= dt; P.inv.forEach(i => { if (i.cd > 0) i.cd -= dt });
  if (firing) primary();
  if (P.rl > 0) { P.rl -= dt; if (P.rl <= 0) { const n = Math.min(P.magMax - P.mag, P.res); P.mag += n; P.res -= n } }
  P.dbl -= dt;
  // waves
  if (surfaceOpen()) { $('nextw').style.opacity = 0 }
  else if (G.inter > 0) { const b0 = Math.ceil(G.inter); G.inter -= dt; const nw = $('nextw'); nw.textContent = `Next wave in ${Math.max(1, b0)}`; nw.style.opacity = 1; if (G.inter <= 0) { nw.style.opacity = 0; startWave() } } else spawnTick(dt);
  ZED.forEach((z, zi) => { const pos = z.G.position;
    if (z.dead) { z.fall += dt; z.G.rotation.x = -Math.min(1.45, z.fall * 4.5); if (z.fall > 6) { pos.y -= dt * .4 } if (z.fall > 8) { scene.remove(z.G); z.gone = 1 } return }
    const to = P.p.clone().sub(pos); to.y = 0; const dist = to.length(); to.normalize(); if (UNDER) { const nd = navDir(pos); if (nd && dist > 2.2) to.copy(nd) }
    z.G.rotation.y = Math.atan2(to.x, to.z);
    const mv = V(); if (z.stag > 0) z.stag -= dt; else if (dist > 1.1) mv.copy(to).multiplyScalar(z.spd * (dist < 3.5 ? 1.45 : 1) * dt);
    for (const o2 of ZED) { if (o2 === z || o2.dead) continue; const dx = pos.x - o2.G.position.x, dz = pos.z - o2.G.position.z, dd = dx * dx + dz * dz; if (dd < .55 && dd > 1e-4) { mv.x += dx / dd * .03; mv.z += dz / dd * .03 } }
    const nx = pos.x + mv.x, nz = pos.z + mv.z, bx = Math.floor(nx + to.x * .3), bz = Math.floor(nz + to.z * .3);
    const zy = Math.round(pos.y), up = UNDER && solid(bx, zy, bz) && !solid(bx, zy + 1, bz) && !solid(bx, zy + 2, bz) && !solid(Math.floor(pos.x), zy + 2, Math.floor(pos.z));
    const blocked = UNDER ? (!up && (solid(bx, zy, bz) || solid(bx, zy + 1, bz))) : solid(bx, 0, bz) || solid(bx, 1, bz) || PCOL.has(key(bx, 0, bz)) || TREES.has(key(bx, 0, bz));
    if (!blocked) { pos.x = nx; pos.z = nz; z.stuck = 0 } else {
      const side = V(-to.z, 0, to.x).multiplyScalar((zi % 2 ? 1 : -1) * z.spd * dt), sx = Math.floor(pos.x + side.x + to.x * .3), sz = Math.floor(pos.z + side.z + to.z * .3);
      if (!solid(sx, UNDER ? Math.round(pos.y) : 0, sz) && !solid(sx, UNDER ? Math.round(pos.y) + 1 : 1, sz)) { pos.x += side.x; pos.z += side.z }
      z.stuck += dt; if (z.stuck > (UNDER ? 4 : 1.5)) { z.stuck = 0; const bs = new Set(); for (let y = 0; y < 2; y++) { const c = remVox(bx, y, bz); if (c) { chip(V(bx + .5, y + .5, bz + .5), CHIPC[c.t] || 0x888888, 4); if (c.b >= 0) bs.add(c.b) } } settle(bs); AU.thud(pos) } }
    if (UNDER) { let gy = Math.round(pos.y); const cx = Math.floor(pos.x), cz = Math.floor(pos.z); if (up && Math.floor(pos.x) === bx && Math.floor(pos.z) === bz) gy++; while (gy > 0 && !solid(cx, gy - 1, cz)) gy--; while (solid(cx, gy, cz) && gy < 30) gy++; z.gy = gy; pos.y += (gy + LVL.camLift(pos.x, gy, pos.z) - pos.y) * Math.min(1, dt * 10) } else pos.y = 0;
    z.ph += dt * z.spd * 3.2; const zb = z.b; if (zb.thigh_l) { zb.thigh_l.rotation.x = Math.sin(z.ph) * .45; zb.thigh_r.rotation.x = -Math.sin(z.ph) * .45; if (zb.calf_l) zb.calf_l.rotation.x = Math.max(0, -Math.sin(z.ph)) * .7; if (zb.calf_r) zb.calf_r.rotation.x = Math.max(0, Math.sin(z.ph)) * .7 } z.flinch = Math.max(0, z.flinch - dt); if (zb.spine_02) { zb.spine_02.rotation.z = Math.sin(z.ph * .5) * .14; zb.spine_02.rotation.x = .18 + z.flinch * 1.6 } if (zb.head) zb.head.rotation.z = Math.sin(z.ph * .5 + 1) * .2; if (z.runner && zb.upperarm_l) { zb.upperarm_l.rotation.x = -.6 + Math.sin(z.ph) * .9; zb.upperarm_r.rotation.x = -.6 - Math.sin(z.ph) * .9 }
    z.atk -= dt; if (dist < 1.35 && Math.abs(P.p.y - pos.y) < 1.6 && z.atk <= 0) { z.atk = z.brute ? 1.3 : .95; hurt(z.brute ? 28 : 12, z.brute ? 'The brute tore through you.' : 'The infected dragged you down.', pos); AU.punch(pos); if (zb.upperarm_r) zb.upperarm_r.rotation.x = -.4 }
    else if (zb.upperarm_r && z.atk < .6) zb.upperarm_r.rotation.x = -1.2;
    z.groan -= dt; if (z.groan <= 0) { z.groan = rnd(4, 9); if (dist < 30) AU.groan(pos, z.brute) } });
  for (let i = ZED.length - 1; i >= 0; i--) if (ZED[i].gone) ZED.splice(i, 1);
  for (let i = PUPS.length - 1; i >= 0; i--) { const u = PUPS[i]; u.t -= dt; u.s.position.y = 1 + Math.sin(tt * 3) * .15; if (u.s.position.distanceTo(p.clone().add(V(0, 1, 0))) < 1.6) { if (u.kind === 'ammo') { P.res = P.resMax; P.mag = P.magMax; msg('Max ammo') } else if (u.kind === 'double') { P.dbl = 30; msg('Double points · 30 s') } else { P.hp = 100; msg('Health restored') } AU.done(); u.t = 0 } if (u.t <= 0) { scene.remove(u.s); PUPS.splice(i, 1) } }
  if (G.signal && !G.extractOpen) { G.sigT -= dt; if (G.radioGlow) G.radioGlow.material.color.setRGB(2.6, Math.sin(tt * 6) > 0 ? 1.4 : .2, .2); if (G.sigT <= 0) { G.extractOpen = true; EXB.visible = true; G.exRing.visible = true; msg('Rescue is here. Get to the red flare.'); AU.done() } }
  if (surfaceOpen() && Math.hypot(p.x - EX.x, p.z - EX.z) < 3 && Math.abs(p.y - EX.y) < 3) surface();
  const nearHeat = false, edge = 0; P.warm = 100;
  // visible breath in the cold
  breathT -= dt * (run ? 1.6 : 1); if (breathT <= 0) { breathT = run ? 1.4 : 2.6; breath.material.opacity = clamp((80 - P.warm) / 60, .12, .45); breath.scale.set(.35, .25, 1) } breath.material.opacity = Math.max(0, breath.material.opacity - dt * .35); breath.scale.x += dt * .35; breath.scale.y += dt * .25; breath.position.y = -.12 + (.45 - breath.material.opacity) * .1;
  // Wrap flakes in world space so walking no longer drags the snowfall along.
  if (!UNDER) {
    const gust = RMOT ? .2 : (.5 + .5 * Math.sin(tt * .26)) ** 3;
    const wind = 1 + 4 * gust;
    scene.fog.density = .0062 + .004 * gust;
    snow.material.opacity = .66 + .28 * gust;
    for (let i = 0; i < SN; i++) {
      const k = i * 3;
      snowPos[k] += dt * (wind * snowVel[i] + Math.sin(tt + i) * .4);
      snowPos[k+1] -= dt * snowVel[i];
      if (snowPos[k+1] < 0) snowPos[k+1] += 40;
      snowPos[k] -= 90 * Math.round((snowPos[k] - p.x) / 90);
      snowPos[k+2] -= 90 * Math.round((snowPos[k+2] - p.z) / 90);
    }
    snowG.attributes.position.needsUpdate = true;
    STEAM.forEach(s => {
      s.s.position.y += dt * s.v; s.s.position.x += dt * wind * .3;
      if (s.s.position.y > 5) s.s.position.set(s.o.x + rnd(-.3,.3), 0, s.o.z + rnd(-.3,.3));
    });
  }
  BEACONS.forEach((b, i) => b.visible = Math.sin(tt * 1.6 + i * 1.3) > -.3);
  SIGNS.forEach(s => { if (s.flick) s.m.color.setScalar(Math.random() < .93 ? 2.2 : .3) });
  // nearest lights
  lightT -= dt; if (lightT <= 0) { lightT = .35; const em = SPOTS.emitters.map(e => [e, e.p.distanceToSquared(p)]).sort((a, b) => a[1] - b[1]).slice(0, LP.length); LP.forEach((l, i) => { const e = em[i]; if (e) { l.position.copy(e[0].p); l.color.setHex(e[0].c); l.intensity = e[0].i; l.distance = e[0].d; l.userData.e = e[0] } else { l.intensity = 0; l.userData.e = null } }) }
  LP.forEach(l => { const e = l.userData.e; if (e && e.flick) l.intensity = Math.random() < .88 ? e.i : .1 });
  // eye adaptation: brighter exposure under a roof
  let roof = false; for (let yy = Math.floor(p.y) + 2; yy < Math.floor(p.y) + 9 && !roof; yy++) if (solid(Math.floor(p.x), yy, Math.floor(p.z))) roof = true;
  R.toneMappingExposure += ((roof ? 2.1 : 1.15) - R.toneMappingExposure) * Math.min(1, dt * 1.2);
  moon.position.set(p.x - 40, 90, p.z + 30); moon.target.position.set(p.x, 0, p.z);
  // drones
  const seeR = P.stealth ? 22 : 38;
  drones.forEach(d => { if (d.dead) return; const G = d.g, pos = G.position;
    d.rots.forEach((r, i) => r.rotation.y += dt * 40 * (i % 2 ? 1 : -1));
    if (d.snd) { d.snd.pn.positionX.value = pos.x; d.snd.pn.positionY.value = pos.y; d.snd.pn.positionZ.value = pos.z; d.snd.o.frequency.value = (d.alert > 0 ? 230 : 180) + Math.sin(tt * 3) * 6 }
    if (d.dis > 0) { d.dis -= dt; pos.y = Math.max(.6, pos.y - dt * 6); d.eyeM.color.setRGB(.2, .2, .2); d.cone.visible = false; return } d.cone.visible = true;
    d.eyeM.color.setRGB(d.alert > 0 ? 4 : 3, d.alert > 0 ? .3 : 1.6, d.alert > 0 ? .4 : .4); d.cone.material.uniforms.c.value.setRGB(d.alert > 0 ? 1 : .9, d.alert > 0 ? .15 : .8, d.alert > 0 ? .2 : .6);
    const dec = decoys.find(x => x.p.distanceTo(pos) < 60); let tg = dec ? dec.p : null, tr = null;
    if (!tg) { d.lt -= dt; if (d.lt <= 0) { d.lt = .25; d.see = null; let bd = seeR; const cands = [{ p: eye(), pl: 1 }].concat(rivals.filter(r => !r.dead).map(r => ({ p: r.G.position.clone().add(V(0, 1.2, 0)), r }))); cands.forEach(c => { const dd = c.p.distanceTo(pos); if (dd < bd && los(pos, c.p)) { bd = dd; d.see = c } }) }
      if (d.see) { d.alert = 6; d.last.copy(d.see.pl ? eye() : d.see.p); tg = d.last; tr = d.see } }
    d.alert -= dt;
    let goal; if (tg) goal = tg.clone().add(V(Math.cos(tt * .6 + pos.x) * 10, 8, Math.sin(tt * .6 + pos.z) * 10)); else if (d.alert > 0) goal = d.last.clone().add(V(0, 8, 0)); else { if (pos.distanceTo(d.wp) < 4) d.wp.set(rnd(-140, 140), rnd(24, 40), rnd(-140, 140)); goal = d.wp }
    const want = goal.clone().sub(pos); const spd = d.alert > 0 || tg ? 9 : 4; if (want.length() > 1) want.normalize().multiplyScalar(spd); else want.set(0, 0, 0);
    d.vel.lerp(want, Math.min(1, dt * 2)); const np = pos.clone().add(d.vel.clone().multiplyScalar(dt));
    if (solid(Math.floor(np.x), Math.floor(np.y), Math.floor(np.z))) { pos.y += 7 * dt; d.vel.multiplyScalar(.5) } else pos.copy(np); pos.y = Math.max(2, pos.y);
    G.rotation.y = Math.atan2(d.vel.x, d.vel.z); G.rotation.z = -d.vel.x * .03; G.rotation.x = d.vel.z * .03;
    d.cd -= dt; if (tr && d.cd <= 0) { d.cd = rnd(1.1, 1.7); const aim = tr.p.clone().add(V(rnd(-1.3, 1.3), rnd(-.7, .7), rnd(-1.3, 1.3))).sub(pos).normalize(); shoot(pos.clone(), aim, 36, 0xff2a3d, 7, 'd'); AU.zap(pos) } });
  // rivals
  rivals.forEach(rv => { if (rv.dead) return; const pos = rv.G.position; if (rv.stun > 0) { rv.stun -= dt; return }
    rv.lt -= dt; if (rv.lt <= 0) { rv.lt = .3; rv.see = pos.distanceTo(P.p) < 28 && los(pos.clone().add(V(0, 1.6, 0)), eye()) }
    let walking = false;
    if (rv.see) { const to = P.p.clone().sub(pos); rv.G.rotation.y = Math.atan2(to.x, to.z); rv.cd -= dt; if (rv.cd <= 0) { rv.cd = rnd(.9, 1.5); const o = pos.clone().add(V(0, 1.3, 0)); const aim = eye().add(V(rnd(-.9, .9), rnd(-.6, .4), rnd(-.9, .9))).sub(o).normalize(); shoot(o.add(aim.clone().multiplyScalar(.8)), aim, 42, 0x2de2e6, 6, 'r'); AU.shot(o, false) } }
    else { rv.t -= dt; if (rv.t <= 0) { rv.t = rnd(2, 5); rv.dir = rnd(0, Math.PI * 2); const s = SH.find(s => !s.taken && s.m.position.y < 2 && s.m.position.distanceTo(pos) < 35); if (s) { const to = s.m.position.clone().sub(pos); rv.dir = Math.atan2(to.x, to.z) } }
      const st = V(Math.sin(rv.dir), 0, Math.cos(rv.dir)).multiplyScalar(2.6 * dt), np = pos.clone().add(st);
      if (solid(Math.floor(np.x), 0, Math.floor(np.z)) || solid(Math.floor(np.x), 1, Math.floor(np.z)) || Math.hypot(np.x, np.z) > RMAX - 5) rv.t = 0; else { pos.copy(np); rv.G.rotation.y = rv.dir; walking = true }
      SH.forEach(s => { if (!s.taken && s.m.position.distanceTo(pos.clone().add(V(0, 1.2, 0))) < 1.4) { s.taken = 1; scene.remove(s.m); rv.carry++; msg('A rival grabbed a shard.') } }) }
    rv.ph += dt * (walking ? 7 : 0); rv.legs[0].rotation.x = Math.sin(rv.ph) * .5; rv.legs[1].rotation.x = -Math.sin(rv.ph) * .5; rv.arms[0].rotation.x = -Math.sin(rv.ph) * .4;
    if (rv.real) { rv.calves[0].rotation.x = Math.max(0, -Math.sin(rv.ph)) * .8; rv.calves[1].rotation.x = Math.max(0, Math.sin(rv.ph)) * .8; rv.arms[1].rotation.x = rv.see ? -1.35 : Math.sin(rv.ph) * .4; if (rv.bones.spine_02) rv.bones.spine_02.rotation.y = rv.see ? .25 : 0 } });
  coons.forEach(c => { c.t -= dt; if (c.t <= 0) { c.t = rnd(1, 4); c.dir = rnd(0, 7) } const np = c.g.position.clone().add(V(Math.sin(c.dir), 0, Math.cos(c.dir)).multiplyScalar(1.3 * dt)); if (!solid(Math.floor(np.x), 0, Math.floor(np.z)) && Math.hypot(np.x, np.z) < RMAX - 5) { c.g.position.copy(np); c.g.rotation.y = c.dir } else c.t = 0 });
  for (let i = decoys.length - 1; i >= 0; i--) { const dc2 = decoys[i]; dc2.l -= dt; dc2.m.rotation.y += dt * 3; if (dc2.l <= 0) { chip(dc2.p, 0x77707a, 10); scene.remove(dc2.m); decoys.splice(i, 1) } }
  // projectiles
  for (let i = shots.length - 1; i >= 0; i--) { const s = shots[i]; s.l -= dt; if (s.grav) s.v.y -= s.grav * dt; const o = s.m.position.clone(), st = s.v.clone().multiplyScalar(dt), L = st.length(), dir = st.clone().normalize(); let end = false;
    if (s.stuck) { s.fuse -= dt; if (s.fuse <= 0) { explode(s.m.position, 3.4, 5); end = true } }
    else { const h = cast(o, dir, L);
      if (s.owner !== 'p' && o.distanceTo(P.p.clone().add(V(0, 1, 0))) < .9) { hurt(s.dmg, s.owner === 'd' ? 'A hunter drone found you.' : 'A rival scavenger got the drop on you.', s.m.position); end = true }
      else if (s.owner === 'p' && !s.charge) { const e = entHit(o, dir, L); if (e) { if (s.rocket) explode(o, 4.4, 6); else damage(e, s.dmg); end = true; if (s.flare) burn(o) } }
      if (!end && h) { const hp = o.clone().add(dir.clone().multiplyScalar(h.t)); if (s.charge) { s.stuck = 1; s.fuse = 2; s.m.position.copy(hp); s.v.set(0, 0, 0); continue } if (s.rocket) { explode(hp, 5, 6) } else if (s.flare) { blast(hp, 1.4); burn(hp) } else if (s.owner === 'd' && !h.g && Math.random() < .3) blast(V(h.x + .5, h.y + .5, h.z + .5), .5, false); end = true }
      if (!end) { s.m.position.add(st); s.m.lookAt(s.m.position.clone().add(dir)) } }
    if (end || s.l <= 0 && !s.stuck) { scene.remove(s.m); shots.splice(i, 1) } }
  let dAny = false; for (let i = 0; i < DN; i++) { const d = DEB[i]; if (d.l <= 0) continue; dAny = true; d.l -= dt;
    if (d.p.y > .48 || d.v.y > 0) { d.v.y -= 20 * dt; d.p.addScaledVector(d.v, dt); d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt; if (d.p.y < .48) { d.p.y = .48; d.v.y *= -.2; d.v.x *= .5; d.v.z *= .5; d.w.multiplyScalar(.4); if (d.s > .9 && d.p.distanceTo(P.p.clone().add(V(0, .9, 0))) < 1 && d.v.y < -5) hurt(6, 'Crushed by falling brick.', d.p) } }
    M4.compose(d.p, tmpQ.setFromEuler(d.r), V(d.s, d.s, d.s).multiplyScalar(d.l < 1 ? d.l : 1)); debM.setMatrixAt(i, d.l > 0 ? M4 : ZERO) } if (dAny) debM.instanceMatrix.needsUpdate = true;
  PUFF.forEach(d => { if (d.l <= 0) return; d.l -= dt; d.s.scale.addScalar(d.g * dt); d.s.position.y -= dt * .4; d.s.material.opacity = Math.max(0, d.l / .45) * .8; if (d.l <= 0) d.s.visible = false });
  DUST.forEach(d => { if (d.l <= 0) return; d.l -= dt; d.s.position.addScaledVector(d.v, dt); d.v.multiplyScalar(1 - dt * .6); d.s.scale.addScalar(d.g * dt); const cd = d.s.position.distanceTo(cam.position); d.s.material.opacity = .26 * Math.min(1, d.l / d.L * 1.6) * clamp((cd - 2) / 6, 0, 1); if (d.l <= 0) d.s.visible = false });
  let any = false; for (let i = 0; i < CH; i++) { const d = chipD[i]; if (d.l <= 0) continue; any = true; d.l -= dt; d.v.y -= 18 * dt; d.p.add(d.v.clone().multiplyScalar(dt)); if (d.p.y < .1) { d.p.y = .1; d.v.multiplyScalar(.4) } M4.makeScale(d.s, d.s, d.s).setPosition(d.p); chips.setMatrixAt(i, d.l > 0 ? M4 : ZERO) } if (any) chips.instanceMatrix.needsUpdate = true;
  SH.forEach(s => { if (s.taken) return; s.m.rotation.y += dt * 2; if (s.m.position.distanceTo(p.clone().add(V(0, 1, 0))) < 1.5) { s.taken = 1; scene.remove(s.m); P.shards++; flash('pick'); AU.ui(true); msg(`Shard ${P.shards}`) } });
  DYN.forEach(l => { if (l.life !== undefined) { l.life -= dt; l.intensity = l.life > 0 ? 2 + Math.random() * .4 : 0; if (l.life <= 0) l.life = undefined } });
  INT.forEach(s => { if (s.cd > 0) s.cd -= dt; if (s.spark) s.spark.visible = s.cd <= 0 && Math.random() < .5; if (s.rings) s.rings.forEach((r, i) => r.rotation.z += dt * (i ? -1 : 1) * (s.spent ? .2 : 1.2)) });
  let near = null, nd = 9; const fw = V(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); INT.forEach(s => { const to = s.p.clone().sub(p); to.y = 0; const dd = to.length(); const facing = dd < 1.2 || to.normalize().dot(fw) > .82; if (dd < s.r && dd < nd && facing) { nd = dd; near = s } }); P.near = near;
  const pr = $('prompt'), lb = near && !inscribe ? near.label() : ''; if (lb) { pr.style.display = 'flex'; pr.lastChild.textContent = lb } else pr.style.display = 'none';
  if (inscribe) { const s = inscribe.s; if (s.p.distanceTo(p) > 6) { inscribe = null; msg('You left the shrine. The inscription breaks.'); ringP(0); AU.ui(false) } else { const before = Math.ceil(10 - inscribe.t); inscribe.t += dt; ringP(inscribe.t / 10); const left = Math.ceil(10 - inscribe.t); if (left !== before && left > 0) { msg(`Stay close · ${left} s`); AU.tick(1 - left / 10) } if (inscribe.t >= 10) { s.spent = 1; s.rm.color.setRGB(.15, .3, .3); inscribe = null; ringP(0); AU.done(); openLex('shrine') } } }
  if (EXB) { const de = Math.hypot(p.x - EX.x, p.z - EX.z); EXB.material.opacity = .2 * clamp((de - 5) / 10, 0, 1) }
  if (G.extractOpen && p.distanceTo(EX) < 4) { const before = Math.ceil(8 - exT); if (exT > 0 && Math.ceil(8 - exT - dt) !== before && before > 1) { msg(`Stay in the ring · ${before - 1} s`); AU.tick(exT / 8) } if (!surged) { surged = true; msg('Flare lit. Stay in the ring for 8 s.'); for (let i = 0; i < 2; i++) { const d = makeDrone(V(EX.x + rnd(-30, 30), 26, EX.z - 30)); d.alert = 12; d.last.copy(P.p) } } exT += dt; ringP(exT / 8); if (exT >= 8) { AU.done(); extract() } } else if (exT > 0) { exT = 0; msg('You left the flare. Timer reset.'); AU.ui(false); if (!inscribe) ringP(0) }
  // screen-edge status effects
  const seen = drones.some(d => !d.dead && d.see && d.see.pl);
  fx('frost', clamp((65 - P.warm) / 55, 0, 1)); fx('blood', clamp((75 - P.hp) / 65, 0, 1) ** .8); $('blood').classList.toggle('low', P.hp < 30 && !RMOT);
  fx('hurt', Math.max(0, +$('hurt').style.opacity - dt * 1.8)); fx('pick', Math.max(0, +$('pick').style.opacity - dt * 1.5));
  const seer = drones.find(d => !d.dead && d.see && d.see.pl); const spEl = $('spot').firstChild; if (seer) { const d = seer.g.position.clone().sub(P.p), f2 = V(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); spEl.style.transform = `rotate(${Math.atan2(f2.x * d.z - f2.z * d.x, f2.x * d.x + f2.z * d.z)}rad)`; spEl.style.opacity = RMOT ? .95 : (.8 + Math.sin(tt * 6) * .2).toFixed(2); if (!P.wasSeen) AU.spotted(seer.g.position) } else spEl.style.opacity = 0; P.wasSeen = !!seer;
  fx('volt', P.over > 0 ? (RMOT ? .45 : .4 + Math.sin(tt * 3) * .12) : 0); fx('glow', nearHeat || P.soak > 0 ? .6 : 0);
  if (AU.wind) AU.wind.gain.value = .1 + edge * .3;
  P.beatT = (P.beatT || 0) - dt; if (P.hp < 30 && P.beatT <= 0) { P.beatT = .55 + P.hp / 60; AU.beat() }
  P.shivT = (P.shivT || 0) - dt; if (P.warm < 25 && P.shivT <= 0) { P.shivT = 3.2; AU.shiver() }
  drones.forEach(d => { if (d.snd && !d.dead) d.snd.g.gain.value = d.alert > 0 ? .08 : .05 });
  $('hw').textContent = String(G.wave).padStart(2, '0'); $('hl').textContent = G.wave === 0 ? 'get ready' : G.inter > 0 ? 'cleared' : `${Math.max(0, G.left)} infected`;
  $('hp').textContent = P.pts; $('hd').textContent = P.dbl > 0 ? `×2 · ${Math.ceil(P.dbl)} s` : '';
  $('hh').textContent = Math.max(0, Math.round(P.hp)); $('hbar').style.width = Math.max(0, P.hp) + '%';
  const it = P.sel >= 0 && P.inv[P.sel]; if (it) { $('hm').textContent = it.def.uses ? it.n : '∞'; $('hr').textContent = it.def.uses ? it.def.uses : '∞'; $('hwn').textContent = it.def.name } else { $('hm').textContent = P.rl > 0 ? '··' : P.mag; $('hr').textContent = P.res; $('hwn').textContent = P.rl > 0 ? 'Reloading' : P.mag === 0 ? 'Press R to reload' : 'Sidearm' }
  $('hobj').textContent = objective();
  $('hs').textContent = P.freeWord ? 'T · Free word' : P.pts >= WORD_COST ? 'T · Write 950' : '';
  AU.listen(cam);
}

let perfAcc = 0, perfN = 0, perfDone = false;
function perfCheck(ms) { if (perfDone || S.gfx !== 'high' || ms <= 0 || ms > 1000) return; perfAcc += ms; perfN++; if (perfAcc > 8000) { const fps = 1000 * perfN / perfAcc; if (fps < 28) { perfDone = true; S.gfx = 'low'; saveS(); applyGfx(); msg(`Switched to Fast graphics (${Math.round(fps)} fps). Change it in Settings.`) } else perfDone = true } }
function frame(t) {
  const dt = Math.min(.05, (t - last) / 1000); last = t;
  if (state !== 'play') {
    requestAnimationFrame(frame); frame.prev = 0; return;
  }
  if (state === 'play' && !window.__freeze) { update(dt); perfCheck(t - (frame.prev || t)) }

  frame.prev = t;
  sky.material.uniforms.uT.value = t / 1000; grade.uniforms.uT.value = t / 1000;
  flush(); farCam.position.copy(cam.position); farCam.quaternion.copy(cam.quaternion); if (farCam.fov !== cam.fov) { farCam.fov = cam.fov; farCam.updateProjectionMatrix() } composer.render(); requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- boot
async function boot() {
  if (!window.ARCH) await new Promise(res => { const sc = document.createElement('script'); sc.src = 'js/arch.js'; sc.onload = sc.onerror = res; document.head.appendChild(sc) });
  ARCH.init({ T, scene, VOX, key, DECOS, DECO, VT });
  resize(); applyGfx(); state = 'loading'; requestAnimationFrame(frame);
  const env = new Promise(res => { LOAD.total++; tl.load(AURL('assets/hdr/modern_buildings_night_1k_rgbe.png'), h => { h.encoding = T.RGBEEncoding; h.minFilter = h.magFilter = T.NearestFilter; h.generateMipmaps = false; h.mapping = T.EquirectangularReflectionMapping; const pm = new T.PMREMGenerator(R); ENVT = pm.fromEquirectangular(h).texture; h.dispose(); pm.dispose(); LOAD.done++; prog(); res() }, undefined, () => { LOAD.done++; res() }) });
  const TXP = Promise.all(['red_brick_03', 'concrete_wall_004', 'snow_02', 'asphalt_02', 'rusty_metal_02'].map(texSet));
  if (UNDER) window.Ground = { stamp() {}, update() {}, setEnvMap() {}, material() {}, ribbon() {}, init() { return Promise.resolve() } };
  const GRP = Ground.init({ renderer: R, scene, THREE: T, aurl: AURL, worldRadius: 128 });
  const distP = UNDER ? Promise.resolve(null) : fetch('data/hoods/queen-spadina.json').then(r => r.ok ? r.json() : Promise.reject()).catch(() => fetch('data/district.json').then(r => r.json()));
  const phIds = [...new Set(Object.values(PHW))];
  const phP = Promise.all(phIds.map(id => new Promise(res => { LOAD.total++; const gl = new T.GLTFLoader(); gl.setMeshoptDecoder(MeshoptDecoder); gl.load(AURL(`assets/props/${id}.glb`), g => { g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true } }); PHM[id] = g.scene; LOAD.done++; prog(); res() }, undefined, () => { LOAD.done++; res() }) })));
  const lodP = Promise.all((UNDER ? [] : LODS).map(id => new Promise(res => { LOAD.total++; const gl = new T.GLTFLoader(); gl.setMeshoptDecoder(MeshoptDecoder); gl.load(AURL(`assets/props-lod/${id}.glb`), g => { PHL[id] = g.scene; LOAD.done++; prog(); res() }, undefined, () => { LOAD.done++; res() }) })));
  const pplP = Promise.all(['a', 'b', 'c'].map(k => new Promise(res => { LOAD.total++; new T.GLTFLoader().load(AURL(`assets/people/scavenger-${k}.glb`), g => { const bb = new T.Box3().setFromObject(g.scene); g.scene.userData.lift = -bb.min.y; PEOPLE.push(g.scene); LOAD.done++; prog(); res() }, undefined, () => { LOAD.done++; res() }) })));
  const libP = Promise.all(['nouns-01', 'nouns-02', 'nouns-03', 'nouns-04', 'nouns-05', 'nouns-06', 'nouns-07', 'nouns-08', 'nouns-09', 'nouns-10', 'weapons'].map(f => fetch(`data/assets/${f}.json`).then(r => r.json()).catch(() => [])));
  await MeshoptDecoder.ready;
  const [tx, dist, lib] = await Promise.all([TXP, distP, libP, pplP, phP, lodP, GRP]);
  const TX = { brick: tx[0], conc: tx[1], snow: tx[2], asph: tx[3], metal: tx[4] };
  lib.flat().forEach(a => { if (a && a.word && !LIB.has(a.word)) LIB.set(a.word, a) });
  MATS = [ARCH.wallify(triMat(TX.brick, { scale: .55, snow: 1 })), ARCH.wallify(triMat(TX.conc, { scale: .45, snow: 1, nstr: .8 })), glassMat(), triMat(TX.snow, { scale: .4, snow: 0, rough: .9, nstr: .5 }), triMat(TX.metal, { scale: .5, snow: .8, metal: 1, rough: 1 })];
  MATS.forEach(m => m.vertexColors = true);
  prog(UNDER ? 'Going underground…' : 'Building Queen & Spadina…');
  await new Promise(r => setTimeout(r, 20));
  if (UNDER) buildUnder(); else { buildDistrict(dist); buildStreets(dist, TX); placeSigns(dist); setupWorld() }
  await env;
  if (PHM.sidearm) { const sp = PHM.sidearm.clone(true); sp.rotation.y = Math.PI / 2; const wrap = new T.Group(); wrap.add(sp); fitTo(wrap, .2); const bb = new T.Box3().setFromObject(wrap); wrap.position.set(-(bb.min.x + bb.max.x) / 2, .03 - (bb.min.y + bb.max.y) / 2, -.05 - (bb.min.z + bb.max.z) / 2);
    gun.children.forEach(c => { if (c.isMesh) c.visible = false }); { wrap.updateMatrixWorld(true); const lb = gun.userData.lb = new T.Box3().setFromObject(wrap); MZ = V((lb.min.x + lb.max.x) / 2, lb.max.y - .022, lb.min.z - .01); FX.attach(gun, MZ) }
    { const lb = gun.userData.lb; const mm = new T.MeshStandardMaterial({ color: 0x1a1a1c, metalness: .8, roughness: .45 }), mg = new T.BoxGeometry(.022, .075, .034); const home = V((lb.min.x + lb.max.x) / 2, lb.min.y + .03, lb.max.z - (lb.max.z - lb.min.z) * .22); WA.mag = new T.Mesh(mg, mm); WA.mag2 = new T.Mesh(mg, mm); [WA.mag, WA.mag2].forEach(m => { m.userData.home = home; m.visible = false; m.renderOrder = 10; gun.add(m) }) }
    wrap.traverse(o => { if (o.isMesh) { o.renderOrder = 10; o.material.envMapIntensity = .15; o.material.color.multiplyScalar(.6) } }); gun.add(wrap) }
  if (ENVT) Ground.setEnvMap(ENVT);
  if (!UNDER) await loadSkyline(); scene.traverse(o => { if (o.isLight) o.layers.enable(FAR) });
  envAll(); if (LVL) { flush(true); LVL.bakeEnv(R) }
  receiveRun(); prog('Ready.'); $('loadbar').style.width = '100%';
  state = 'title'; if (matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches) { $('go').hidden = true; $('touchnote').hidden = false } else { $('go').disabled = false; $('go').focus() }
}
$('go').onclick = () => { AU.init(); if (!Scrawl._inited) { Scrawl.init({ T, scene, camera: cam, renderer: R, audio: AU.ctx, audioDest: AU.out }); Scrawl._inited = 1 } if (UNDER && !SSYN) SSYN = Station.makeSynth(AU.ctx, AU.out, () => cam.position); resume(); G.inter = 8; showHeld(); tips() };
function tips() { const T0 = ['T · write a word']; T0.forEach((t, i) => setTimeout(() => msg(t), 600 + i * 3200)) }
let objShown = false; function showObjective() { if (objShown) return; objShown = true; const e = $('obj'); e.style.transition = 'none'; e.style.opacity = 1; setTimeout(() => { e.style.transition = 'opacity .8s'; e.style.opacity = 0 }, 6000) }
document.querySelectorAll('#lvls button').forEach(b => { b.classList.toggle('on', b.dataset.l === LEVEL); b.onclick = () => { try { localStorage.setItem('scrawl6-level', b.dataset.l) } catch (e) {} const u = new URL(location.href); u.searchParams.set('level', b.dataset.l); location.href = u.toString() } });
boot().catch(error => {
  console.error(error);
  $('loadt').textContent = 'Could not load ' + districtName + '. Check your connection and retry.';
  $('go').textContent = 'Retry'; $('go').disabled = false; $('go').onclick = () => location.reload();
});
window.__g = { LVL: () => LVL, NAV, navDir: q => navDir(q), cast, FX, look, writeWord: () => writeWord(), useItem: () => useItem(), reload, flush, composer, fire: () => fire(), G, ZED, startWave, INT, AU, P, ITEMS, give, useItem, update, drones, rivals, blast, VOX, LIB, lookup, state: () => state, setState: s => state = s, cam, scene, R, B, SPAWN: () => SPAWN, EX: () => EX };
}
