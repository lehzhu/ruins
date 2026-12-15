/* Scrawl: Ruins of the Six - dynamic ground surfaces (three.js r128, plain script, no modules).
 *
 *   await Ground.init({ renderer, scene, THREE, texBase: 'assets/tex/', aurl: p => p });
 *   mesh.material = Ground.material('road');            // 'road' | 'sidewalk' | 'snow' | 'plaza' | 'curb' | 'cobble' | 'park'
 *   ('cobble' and 'park' have no texture sets of their own yet: they reuse the paver and snow sets, retinted.)
 *   Ground.stamp(x, z, 'foot', 0.16, heading);          // 'foot' | 'scorch' | 'blood' | 'clear' | 'tyre' | 'drag' | 'hit'
 *   Ground.update(dt, player.position);                 // once per frame, before the main render
 *
 * Every material maps its textures from world-space XZ, so meshes need positions and normals only.
 *
 * Tyre ruts on 'road' need to know where the centreline is. Two ways (pick one per material):
 *   1. per-vertex attribute `aRoad` (vec2: signed lateral offset from the centreline in metres, road half-width
 *      in metres). Ground.ribbon() writes it. This is the default for kind 'road'.
 *   2. opts.dir = [dx, dz] (+ opts.origin = [x, z] on the centreline, opts.halfWidth) for one straight road
 *      whose mesh has no attribute.
 *   A road mesh with neither just gets no ruts.
 *
 * Trail maps (what Ground.stamp draws into), RGBA8: R snow pressed down, G snow removed, B soot, A blood.
 *   near: 1024 x 1024 over 24 m (2.3 cm per texel), follows the player, scrolls in whole texels.
 *   far : 512 x 512 over the whole map (opts.worldRadius, default 128 m: 50 cm per texel), fixed.
 *   Stamps are also kept in a ring buffer and redrawn into the near map when the player comes back.
 */
(function () {
  'use strict';
  var T = null, R = null, SC = null, AURL = function (p) { return p; };
  var TX = {};            // loaded texture sets by asset id: {d, n, a}
  var MATS = [];          // every material handed out
  var CACHE = {};
  var ENV = null;
  var ready = false;

  // ---------------------------------------------------------------- shared uniforms (same objects in every material)
  var U = {
    gTN: { value: null }, gTF: { value: null },   // near / far trail maps
    gTrN: { value: null }, gTrF: { value: null }, // xy = world centre, z = 1 / span in metres
    gTe: { value: 1.25 / 1024 }, gNz: { value: null },                         // tiling noise
    gSnow: { value: 0.55 },                       // global accumulation 0..1
    gWetK: { value: 1 },                          // global wetness 0..1
    gCity: { value: null }                        // city glow colour that bleeds into wet ground
  };

  // per-kind look. set: base texture set. s: tiles per metre. bias: added to snow cover. wet/pud: how wet it gets
  // where the snow is gone and how readily it puddles.
  var KINDS = {
    road:     { set: 'asphalt_02',        s: 0.28, tint: [0.52, 0.53, 0.57], desat: 0.6, bias: -0.75, wet: 1.0,  pud: 1.0,  rough: 1.0, ns: 1.0,  road: true, dirty: 0.55 },
    sidewalk: { set: 'concrete_pavement', s: 0.52, tint: [0.72, 0.73, 0.76], desat: 0.75, bias: -0.32, wet: 0.6,  pud: 0.25, rough: 1.0, ns: 1.0,  dirty: 0.25 },
    plaza:    { set: 'concrete_pavement', s: 0.26, tint: [0.62, 0.63, 0.68], desat: 0.6, bias: -0.25, wet: 0.75, pud: 0.6,  rough: 0.95, ns: 1.0, dirty: 0.2 },
    curb:     { set: 'concrete_floor_03', s: 0.9,  tint: [0.5, 0.51, 0.55], desat: 0.95, bias: -0.2, wet: 0.25, pud: 0.0,  rough: 1.0, ns: 0.8,  dirty: 0.2 },
    snow:     { set: 'snow_03',           s: 0.27, tint: [0.30, 0.30, 0.32], bias: 0.55,  wet: 0.3,  pud: 0.1,  rough: 1.0, ns: 0.8,  dirty: 0.0, noSlush: true },
    // optional kinds: no dedicated texture sets yet, they reuse the ones above with a different tint and scale
    cobble:   { set: 'concrete_pavement', s: 0.95, tint: [0.62, 0.40, 0.34], bias: -0.10, wet: 0.9,  pud: 0.7,  rough: 0.95, ns: 1.3, dirty: 0.3 },
    park:     { set: 'snow_03',           s: 0.22, tint: [0.34, 0.36, 0.27], bias: 0.75,  wet: 0.4,  pud: 0.2,  rough: 1.0, ns: 0.9,  dirty: 0.0, noSlush: true }
  };

  // ---------------------------------------------------------------- textures
  function blank(r, g, b) {
    var t = new T.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, T.RGBAFormat);
    t.wrapS = t.wrapT = T.RepeatWrapping; t.needsUpdate = true; return t;
  }
  function loadTex(loader, url, fallback) {
    return new Promise(function (res) {
      loader.load(AURL(url), function (t) {
        t.wrapS = t.wrapT = T.RepeatWrapping;
        t.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy());
        res(t);
      }, undefined, function () { console.warn('Ground: missing texture ' + url); res(fallback); });
    });
  }
  function loadSet(loader, base, id, maps) {
    var fb = { d: blank(128, 128, 128), n: blank(128, 128, 255), a: blank(255, 230, 0) };
    return Promise.all(maps.split('').map(function (m) {
      var suffix = m === 'd' ? 'diff' : m === 'n' ? 'nor' : 'arm';
      return loadTex(loader, base + id + '_' + suffix + '.jpg', fb[m]).then(function (t) { fb[m] = t; });
    })).then(function () { TX[id] = fb; });
  }

  // tiling noise, 256 x 256. R, G, B: smooth noise with 4, 8 and 32 cells across; A: white noise.
  function makeNoise() {
    var N = 256, d = new Uint8Array(N * N * 4), seed = 1337;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    function layer(cells, octaves) {
      var out = new Float32Array(N * N), amp = 1, c = cells;
      for (var o = 0; o < octaves && c <= N; o++) {
        var lat = new Float32Array(c * c); for (var i = 0; i < lat.length; i++) lat[i] = rnd();
        for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
          var fx = x / N * c, fy = y / N * c, x0 = Math.floor(fx), y0 = Math.floor(fy);
          var tx = fx - x0, ty = fy - y0; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
          var x1 = (x0 + 1) % c, y1 = (y0 + 1) % c;
          var a = lat[y0 * c + x0], b = lat[y0 * c + x1], e = lat[y1 * c + x0], f = lat[y1 * c + x1];
          out[y * N + x] += amp * (a + (b - a) * tx + (e - a) * ty + (a - b - e + f) * tx * ty);
        }
        amp *= 0.5; c *= 2;
      }
      var mn = Infinity, mx = -Infinity;
      for (var k = 0; k < out.length; k++) { if (out[k] < mn) mn = out[k]; if (out[k] > mx) mx = out[k]; }
      for (k = 0; k < out.length; k++) out[k] = (out[k] - mn) / (mx - mn);
      return out;
    }
    var r = layer(4, 4), g = layer(8, 4), b = layer(32, 3);
    for (var i = 0; i < N * N; i++) { d[i * 4] = r[i] * 255; d[i * 4 + 1] = g[i] * 255; d[i * 4 + 2] = b[i] * 255; d[i * 4 + 3] = rnd() * 255; }
    var t = new T.DataTexture(d, N, N, T.RGBAFormat);
    t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter;
    t.generateMipmaps = true; t.needsUpdate = true; return t;
  }

  // ---------------------------------------------------------------- ground material
  var FRAG_PARS = [
    'uniform sampler2D gD,gN,gA,gSN,gLD,gNz,gTN,gTF;',
    'uniform vec3 gTrN,gTrF,gCity,gTint,gSnowTint;',
    'uniform float gTe,gSnow,gWetK,gS,gSS,gBias,gWet,gPudK,gRough,gNs,gBump,gDirty,gDesat,gEnvDry,gEnvWet,gIbl;',
    'uniform vec2 gDir,gOrg;uniform float gHWu;',
    'varying vec3 vWP;varying vec3 vWN;varying vec2 vRoad;',
    'float gAO=1.,gWetF=0.,gPudF=0.;vec3 gNw=vec3(0.,1.,0.);',
    'vec3 gLin(vec3 c){return pow(c,vec3(2.2));}'
  ].join('\n');

  var FRAG_MAP = [
    'vec2 gW=vWP.xz;',
    'vec3 gNg=normalize(vWN);',
    'float gUp=smoothstep(.5,.9,gNg.y);',
    'vec3 gV=normalize(cameraPosition-vWP);',
    // two noise lookups: district scale and footstep scale
    'vec4 gNA=texture2D(gNz,gW*.0157);',
    'vec4 gNB=texture2D(gNz,gW*.137+gNA.yx*.35);',
    // trail: near map inside its window, far map outside
    'vec2 gtn=(gW-gTrN.xy)*gTrN.z+.5,gtf=(gW-gTrF.xy)*gTrF.z+.5;',
    'vec2 gte=abs(gtn-.5);float gIn=1.-smoothstep(.43,.495,max(gte.x,gte.y));',
    'gte=abs(gtf-.5);float gIf=1.-smoothstep(.47,.5,max(gte.x,gte.y));',
    'vec4 gT=mix(texture2D(gTF,gtf)*gIf,texture2D(gTN,gtn),gIn)*gUp;',
    // two more near taps 1.5 texels away: slope of the pressed-in snow (smooth, unlike screen-space derivatives)
    'vec2 gTx=texture2D(gTN,gtn+vec2(gTe,0.)).rg,gTz=texture2D(gTN,gtn+vec2(0.,gTe)).rg;',
    'float gP0=min(1.,gT.r*.85+gT.g);',
    'vec2 gDP=(vec2(min(1.,gTx.r*.85+gTx.g),min(1.,gTz.r*.85+gTz.g))-gP0)*gIn*gUp/(gTe/gTrN.z);',
    'float gPress=gT.r,gClear=gT.g,gSc=gT.b,gBl=smoothstep(.12,.55,gT.a);',
    // road: lateral position gives wheel ruts and the ploughed bank at the kerb
    '#ifdef G_ROAD',
    ' #ifdef G_DIR',
    '  float gLat=dot(gW-gOrg,vec2(-gDir.y,gDir.x)),gHW=gHWu;',
    ' #else',
    '  float gLat=vRoad.x,gHW=vRoad.y;',
    ' #endif',
    ' float gHas=step(.5,gHW);',
    ' float gEdge=gHW-abs(gLat);',
    ' float gNL=max(1.,floor(gHW*2./3.4+.5));float gLW=gHW*2./max(gNL,1.);',
    ' float gM=(fract((gLat+gHW)/max(gLW,.01))-.5)*gLW+(gNA.g-.5)*.5+(gNA.r-.5)*.9;',
    ' float gRut=(1.-smoothstep(.12,mix(.3,.8,gNB.g),abs(abs(gM)-.82)))*gHas;',
    ' gRut*=.25+.75*smoothstep(.25,.6,gNA.b);',
    ' float gBank=(1.-smoothstep(.15,1.7,gEdge+(gNB.r-.5)*.8))*gHas;',
    '#else',
    ' float gRut=0.,gBank=0.;',
    '#endif',
    // surface textures (vertical faces map along the wall instead of top-down)
    'vec2 gBU=mix(vec2(gW.x+gW.y,vWP.y),gW,step(.5,gNg.y))*gS;',
    'vec3 gBd=gLin(texture2D(gD,gBU).rgb),gBa=texture2D(gA,gBU).rgb,gBn=texture2D(gN,gBU).xyz*2.-1.;',
    '#ifdef G_NOSLUSH',
    ' vec3 gLd=gBd;',
    '#else',
    ' vec3 gLd=gLin(texture2D(gLD,gW*gSS).rgb);',
    '#endif',
    // lumps of the trampled-snow photo break up every snow edge
    'float gLm=smoothstep(.06,.38,dot(gLd,vec3(.333)));',
    // snow cover: global level + noise at three scales, minus ruts and whatever the trail map removed
    'float gCovS=gSnow*1.65-.6+gBias+(gNA.r-.5)*.9+(gNB.r-.5)*.55+gBank*.85-gRut*(.75+.5*gNB.g);',
    'float gCov=gCovS+(gLm-.5)*.4;',
    'float gTr=gPress*.42+gClear*3.+gSc*2.;',
    'float gC2=gCov-gTr,gC2s=gCovS-gTr;',
    'float gSn=smoothstep(.0,.16,gC2)*gUp;',
    'float gTh=clamp(gC2,0.,1.3);',
    'float gSl=clamp(smoothstep(-.45,.0,gC2+(gLm-.5)*.25)*(1.-gSn),0.,1.)*gUp;',
    // wet ground and puddles where the snow is gone
    'float gEx=1.-gSn;',
    'gWetF=clamp(gWetK*gWet*(.55+(.55-gNB.r)*1.5+gSl*.7+gRut*.5),0.,1.)*gEx*(1.-gSc)*gUp;',
    'gPudF=gWetK*gPudK*gEx*(1.-gSc)*gUp*smoothstep(.46,.36,gNB.r*.55+gNA.g*.45-gRut*.05-gClear*.02);',
    'gPudF*=(1.-.7*gSl*gLm)*(1.-gPress);',
    // parallax: push the snow texture away from the eye where it is pressed in
    'float gDep=gSn*gPress*gTh*.11;',
    'vec2 gSU=(gW-gV.xz/max(gV.y,.3)*gDep)*gSS;',
    'vec3 gSnn=texture2D(gSN,gSU).xyz*2.-1.;',
    'vec3 gSd=vec3(.9+.1*gLm);',
    'gBd=mix(gBd,vec3(dot(gBd,vec3(.3,.5,.2))),gDesat);',
    'vec3 gBase=gBd*gTint*(.82+.36*gNA.b);',
    'gBase*=mix(1.,.6,gWetF);gBase*=mix(1.,.45,gPudF);',
    'vec3 gSlC=mix(gBase*.75,gSnowTint*.5,gLm*gLm);',
    'gBase=mix(gBase,gSlC,gSl);',
    'vec3 gSC=gSd*gSnowTint*(.9+.2*gNA.g);',
    'gSC=mix(gSC,vec3(.1,.095,.09),gDirty*(.25+.5*(1.-gLm))*clamp(gRut+gPress*.6+(1.-smoothstep(.2,.7,gC2))*.5,0.,1.));',
    'gSC*=mix(vec3(1.),vec3(.46,.47,.5),gPress);',
    'vec3 gCol=mix(gBase,gSC,gSn);',
    'gCol*=1.-.9*gSc;',
    'gCol=mix(gCol,mix(vec3(.09,.003,.003),vec3(.36,.012,.014),gSn),gBl*.94);',
    'diffuseColor.rgb*=gCol;',
    'gAO=mix(mix(gBa.r,1.,.25),1.,gSn)*(1.-.4*gPress*gSn);',
    // sparkle: a few snow grains face the light
    'vec4 gSp=texture2D(gNz,gW*2.37);',
    'float gSpk=smoothstep(.975,1.,gSp.a)*gSn*(1.-gPress);',
    'float gRf=gRough*gBa.g;',
    'gRf=mix(gRf,gRf*.4+.07,gWetF);gRf=mix(gRf,.03,gPudF);gRf=mix(gRf,.5,gSl*gLm*(1.-gPudF));',
    'gRf=mix(gRf,mix(.88,.72,gPress),gSn);gRf=mix(gRf,.22,gSpk);gRf=mix(gRf,.96,gSc);gRf=mix(gRf,.2,gBl*.8);',
    // normal: height of the snow layer (screen-space derivatives, no extra samples) + detail normal maps
    // (uses the cover without the photo lumps: derivatives of anything that sharp turn to speckle)
    'float gCn=gCovS-gSc*2.,gSm=smoothstep(-.1,.45,gCn)*gUp;',
    'float gH=gSm*(clamp(gCn,0.,1.3)*.1+.012+gNB.b*.02+gNB.g*.06+gNA.b*.16);',
    'vec3 gdx=dFdx(vWP),gdy=dFdy(vWP);',
    'vec3 gR1=cross(gdy,gNg),gR2=cross(gNg,gdx);float gDet=dot(gdx,gR1);',
    'vec3 gGr=sign(gDet)*(dFdx(gH)*gR1+dFdy(gH)*gR2);',
    'float gBk=gBump*clamp(.05/(length(gdx)+length(gdy)),0.,1.);',
    'gNw=normalize(abs(gDet)*gNg-gGr*gBk);',
    'float gDk=gSm*(clamp(gCn,0.,1.3)*.1+.02);',
    'vec2 gFg=clamp(gDP*gDk,-.6,.6)*gBump;',
    'gNw=normalize(gNw+vec3(gFg.x,0.,gFg.y));',
    'vec2 gDn=gBn.xy*gNs*(1.-gSn)*(1.-gPudF)*(1.-.5*gSl)+gSnn.xy*gSn*.28*(1.-.6*gPress)+(gSp.rg-.5)*gSpk*1.6;',
    'gNw=normalize(gNw+vec3(gDn.x,0.,gDn.y)*gUp);'
  ].join('\n');

  function makeMaterial(kind, opts) {
    var K = KINDS[kind]; if (!K) throw new Error('Ground.material: unknown kind ' + kind);
    var o = {}; var k;
    for (k in K) o[k] = K[k];
    for (k in (opts || {})) o[k] = opts[k];
    var base = TX[o.set] || TX.asphalt_02, slush = TX.snow_03;
    var useDir = !!(o.road && o.dir);
    var m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, envMapIntensity: 1 });
    m.extensions = { derivatives: true };
    if (ENV) m.envMap = ENV;
    var tint = o.tint instanceof T.Color ? o.tint : (Array.isArray(o.tint) ? new T.Color(o.tint[0], o.tint[1], o.tint[2]) : new T.Color(o.tint));
    var uni = {
      gD: { value: base.d }, gN: { value: base.n }, gA: { value: base.a },
      gSN: { value: slush.n }, gLD: { value: slush.d },
      gTint: { value: tint }, gSnowTint: { value: new T.Color(0.27, 0.31, 0.40) }, gDesat: { value: o.desat || 0 },
      gS: { value: o.s }, gSS: { value: 0.37 }, gBias: { value: o.bias }, gWet: { value: o.wet }, gPudK: { value: o.pud },
      gRough: { value: o.rough }, gNs: { value: o.ns }, gBump: { value: o.bump === undefined ? 1 : o.bump }, gDirty: { value: o.dirty },
      gEnvDry: { value: o.env === undefined ? 0.05 : o.env }, gEnvWet: { value: o.envWet === undefined ? 0.28 : o.envWet }, gIbl: { value: o.ibl === undefined ? 0.08 : o.ibl },
      gDir: { value: new T.Vector2(1, 0) }, gOrg: { value: new T.Vector2(0, 0) }, gHWu: { value: o.halfWidth || 3.5 }
    };
    if (useDir) { uni.gDir.value.set(o.dir[0], o.dir[1]).normalize(); if (o.origin) uni.gOrg.value.set(o.origin[0], o.origin[1]); }
    for (k in U) uni[k] = U[k];
    m.userData.ground = { kind: kind, uniforms: uni };
    m.userData.noEnv = true; // game.js envAll(): leave this material alone, Ground.setEnvMap() handles it
    m.onBeforeCompile = function (s) {
      for (var n in uni) s.uniforms[n] = uni[n];
      var defs = (o.road ? '#define G_ROAD\n' : '') + (useDir ? '#define G_DIR\n' : '') + (o.noSlush ? '#define G_NOSLUSH\n' : '');
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\n' + defs + 'varying vec3 vWP;varying vec3 vWN;varying vec2 vRoad;\n#if defined(G_ROAD) && !defined(G_DIR)\nattribute vec2 aRoad;\n#endif')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;vWN=normalize(mat3(modelMatrix)*objectNormal);\n#if defined(G_ROAD) && !defined(G_DIR)\nvRoad=aRoad;\n#else\nvRoad=vec2(0.);\n#endif');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\n' + defs + FRAG_PARS)
        .replace('#include <map_fragment>', FRAG_MAP)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(gRf,.03,1.);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=0.;')
        .replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gNw,0.)).xyz);')
        // city glow caught by wet ground at grazing angles (works with or without an envMap)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat gFr=pow(1.-clamp(dot(gNw,gV),0.,1.),4.);totalEmissiveRadiance+=gCity*(gPudF*.9+gWetF*.22)*gFr*(.45+gNA.r);')
        .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nradiance*=mix(gEnvDry,gEnvWet,max(gPudF,gWetF*.6));iblIrradiance*=gIbl*gAO;irradiance*=gAO;');
    };
    m.customProgramCacheKey = function () { return 'ground:' + (o.road ? 'r' : '') + (useDir ? 'd' : '') + (o.noSlush ? 'n' : ''); };
    MATS.push(m);
    return m;
  }

  // ---------------------------------------------------------------- trail maps
  var NEAR = 1024, NEAR_SPAN = 24, SNAP_TEXELS = 32;
  var FAR = 512, FAR_SPAN = 256;
  var rtA, rtB, rtF, fsScene, fsCam, fsQuad, copyMat, fadeMat, stampMat, stampGeo, stampMesh, stampScene;
  var nearC = { x: 0, z: 0 }, farC = { x: 0, z: 0 };
  var MAXB = 256;                         // stamps per draw call
  var pending = [];
  var RING = 3000, ring = [], ringI = 0, clock = 0;
  var snowfall = 0.35, accumTime = 300;
  var fadeAcc = [0, 0, 0, 0], fadeT = 0;
  var tmpColor = null;

  // name: [shape, press, clear, soot, blood, default radius]
  var TYPES = {
    foot:   [1, 1.0, 0.0, 0.0, 0.0, 0.18],
    tyre:   [2, 0.9, 0.3, 0.0, 0.0, 0.14],
    clear:  [0, 1.0, 1.0, 0.0, 0.0, 0.5],
    scorch: [3, 1.0, 1.0, 1.0, 0.0, 1.5],
    blood:  [4, 0.12, 0.0, 0.0, 1.0, 0.4],
    drag:   [5, 0.85, 0.12, 0.0, 0.0, 0.25],
    hit:    [0, 1.0, 1.0, 0.45, 0.0, 0.09]
  };

  function makeRT(n) {
    var rt = new T.WebGLRenderTarget(n, n, { minFilter: T.LinearFilter, magFilter: T.LinearFilter, format: T.RGBAFormat, type: T.UnsignedByteType, depthBuffer: false, stencilBuffer: false });
    rt.texture.generateMipmaps = false; rt.texture.wrapS = rt.texture.wrapT = T.ClampToEdgeWrapping;
    return rt;
  }

  function initTrail() {
    rtA = makeRT(NEAR); rtB = makeRT(NEAR); rtF = makeRT(FAR);
    tmpColor = new T.Color();
    fsCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    fsScene = new T.Scene();
    copyMat = new T.ShaderMaterial({
      uniforms: { tPrev: { value: null }, uShift: { value: new T.Vector2() } },
      vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: 'uniform sampler2D tPrev;uniform vec2 uShift;varying vec2 vUv;void main(){vec2 u=vUv+uShift;vec2 e=step(vec2(0.),u)*step(u,vec2(1.));gl_FragColor=texture2D(tPrev,u)*e.x*e.y;}',
      depthTest: false, depthWrite: false
    });
    // fade: dst - src, so no ping-pong is needed
    fadeMat = new T.ShaderMaterial({
      uniforms: { uDec: { value: new T.Vector4() } },
      vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: 'uniform vec4 uDec;void main(){gl_FragColor=uDec;}',
      depthTest: false, depthWrite: false, transparent: true, blending: T.CustomBlending,
      blendEquation: T.ReverseSubtractEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor,
      blendEquationAlpha: T.ReverseSubtractEquation, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor
    });
    fsQuad = new T.Mesh(new T.PlaneGeometry(2, 2), copyMat); fsQuad.frustumCulled = false; fsScene.add(fsQuad);

    stampGeo = new T.BufferGeometry();
    var idx = new Uint16Array(MAXB * 6);
    for (var i = 0; i < MAXB; i++) { idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6); }
    stampGeo.setIndex(new T.BufferAttribute(idx, 1));
    stampGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(MAXB * 4 * 3), 3).setUsage(T.DynamicDrawUsage));
    stampGeo.setAttribute('aUv', new T.BufferAttribute(new Float32Array(MAXB * 4 * 2), 2).setUsage(T.DynamicDrawUsage));
    stampGeo.setAttribute('aCh', new T.BufferAttribute(new Float32Array(MAXB * 4 * 4), 4).setUsage(T.DynamicDrawUsage));
    stampGeo.setAttribute('aSh', new T.BufferAttribute(new Float32Array(MAXB * 4 * 2), 2).setUsage(T.DynamicDrawUsage));
    stampMat = new T.ShaderMaterial({
      uniforms: { uC: { value: new T.Vector3() } },
      vertexShader: [
        'attribute vec2 aUv;attribute vec4 aCh;attribute vec2 aSh;uniform vec3 uC;varying vec2 vP;varying vec4 vCh;varying vec2 vSh;',
        'void main(){vP=aUv;vCh=aCh;vSh=aSh;gl_Position=vec4((position.xz-uC.xy)*uC.z*2.,0.,1.);}'
      ].join('\n'),
      fragmentShader: [
        'varying vec2 vP;varying vec4 vCh;varying vec2 vSh;',
        'float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
        'float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}',
        'void main(){',
        ' vec2 p=vP;float sh=vSh.x,sd=vSh.y;float d=length(p);float m=0.,mi=0.;',
        ' if(sh<.5){', // soft round blob
        '  m=1.-smoothstep(.5,1.,d+(n(p*3.+sd)-.5)*.35);mi=m;',
        ' }else if(sh<1.5){', // boot print: sole + heel with a gap at the arch
        '  vec2 q=vec2(p.x*1.9,p.y);',
        '  float d1=length((q-vec2(.1*(fract(sd)-.5),.3))/vec2(.86,.66)),d2=length((q-vec2(0.,-.66))/vec2(.7,.3));',
        '  m=max(1.-smoothstep(.76,1.,d1),1.-smoothstep(.74,1.,d2));',
        '  m*=.9+.1*n(p*vec2(3.,6.)+sd);mi=m;',
        ' }else if(sh<2.5){', // tyre: a band with chevron tread, continuous along y
        '  float b=1.-smoothstep(.72,.98,abs(p.x));',
        '  m=b*(.62+.38*smoothstep(.35,.55,abs(fract(p.y*2.+abs(p.x)*1.4)-.5)*2.));mi=m*(1.-smoothstep(.3,.8,abs(p.x)));',
        ' }else if(sh<3.5){', // scorch: melted core, ragged soot halo with rays
        '  float a=atan(p.y,p.x);float ray=n(vec2(a*3.+sd,sd))*.35+n(vec2(a*9.,sd*2.))*.18;',
        '  float dd=d*(1.+(n(p*2.6+sd)-.5)*.5)-ray*.3;',
        '  m=(1.-smoothstep(.25,.95,dd))*(1.-smoothstep(.9,1.,d));mi=(1.-smoothstep(.38,.62,dd))*(1.-smoothstep(.9,1.,d));',
        ' }else if(sh<4.5){', // blood: pooled blob with a ragged edge and flung droplets
        '  float e=(.5-d)+(n(p*3.5+sd)-.5)*.7;',
        '  m=smoothstep(.0,.1,e);',
        '  float dr=n(p*9.+sd*3.);m=max(m,smoothstep(.74,.8,dr)*(1.-smoothstep(.55,.98,d)));mi=m;',
        ' }else{', // drag mark: long soft ellipse along y
        '  m=(1.-smoothstep(.45,1.,abs(p.x)+(n(p*vec2(6.,1.5)+sd)-.5)*.3))*(1.-smoothstep(.75,1.,abs(p.y)));mi=m;',
        ' }',
        ' gl_FragColor=vec4(vCh.rg*mi,vCh.ba*m);',
        '}'
      ].join('\n'),
      depthTest: false, depthWrite: false, transparent: true, side: T.DoubleSide, blending: T.CustomBlending,
      blendEquation: T.MaxEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor,
      blendEquationAlpha: T.MaxEquation, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor
    });
    stampMesh = new T.Mesh(stampGeo, stampMat); stampMesh.frustumCulled = false;
    stampScene = new T.Scene(); stampScene.add(stampMesh);

    U.gTN.value = rtA.texture; U.gTF.value = rtF.texture;
    U.gTrN.value = new T.Vector3(0, 0, 1 / NEAR_SPAN); U.gTrF.value = new T.Vector3(farC.x, farC.z, 1 / FAR_SPAN);
    withRenderer(function () {
      [rtA, rtB, rtF].forEach(function (rt) { R.setRenderTarget(rt); R.setClearColor(0x000000, 0); R.clear(true, false, false); });
    });
  }

  // run fn with the renderer state saved, then put it back
  function withRenderer(fn) {
    var prevRT = R.getRenderTarget(), prevAuto = R.autoClear, prevAlpha = R.getClearAlpha();
    R.getClearColor(tmpColor);
    var prevXR = R.xr.enabled, prevShadow = R.shadowMap.autoUpdate;
    R.autoClear = false; R.xr.enabled = false; R.shadowMap.autoUpdate = false;
    try { fn(); } finally {
      R.setRenderTarget(prevRT); R.setClearColor(tmpColor, prevAlpha); R.autoClear = prevAuto;
      R.xr.enabled = prevXR; R.shadowMap.autoUpdate = prevShadow;
    }
  }

  // write stamps[from..to) into the batch geometry. far: stamps smaller than a far texel become faint blobs.
  function fillBatch(list, from, to, far) {
    var P = stampGeo.attributes.position.array, UV = stampGeo.attributes.aUv.array, CH = stampGeo.attributes.aCh.array, SH = stampGeo.attributes.aSh.array;
    var minR = FAR_SPAN / FAR * 1.1, n = 0;
    for (var i = from; i < to; i++) {
      var s = list[i], ty = TYPES[s.t], r = s.r, k = s.k, shape = ty[0];
      if (far && r < minR) { k *= Math.max(0.3, Math.min(1, r / minR * 1.6)); r = minR; shape = 0; }
      var fx = Math.sin(s.a), fz = Math.cos(s.a), rx = fz, rz = -fx;
      for (var c = 0; c < 4; c++) {
        var u = (c === 0 || c === 3) ? -1 : 1, v = c < 2 ? -1 : 1, o = n * 4 + c;
        P[o * 3] = s.x + (rx * u + fx * v) * r; P[o * 3 + 1] = 0; P[o * 3 + 2] = s.z + (rz * u + fz * v) * r;
        UV[o * 2] = u; UV[o * 2 + 1] = v;
        CH[o * 4] = ty[1] * k; CH[o * 4 + 1] = ty[2] * k; CH[o * 4 + 2] = ty[3] * k; CH[o * 4 + 3] = ty[4] * k;
        SH[o * 2] = shape; SH[o * 2 + 1] = s.s;
      }
      n++;
    }
    stampGeo.attributes.position.needsUpdate = stampGeo.attributes.aUv.needsUpdate = stampGeo.attributes.aCh.needsUpdate = stampGeo.attributes.aSh.needsUpdate = true;
    stampGeo.setDrawRange(0, n * 6);
  }
  function drawStamps(list, rt, cx, cz, span, far) {
    stampMat.uniforms.uC.value.set(cx, cz, 1 / span);
    R.setRenderTarget(rt);
    for (var i = 0; i < list.length; i += MAXB) { fillBatch(list, i, Math.min(list.length, i + MAXB), far); R.render(stampScene, fsCam); }
  }
  function inWin(s, cx, cz, half) { return Math.abs(s.x - cx) < half + s.r && Math.abs(s.z - cz) < half + s.r; }
  function fadeRates() { // per second: press, clear, soot, blood
    return [snowfall / 70 + 1 / 1200, snowfall / 170 + 1 / 3000, snowfall / 200 + 1 / 900, snowfall / 260 + 1 / 1200];
  }

  function updateTrail(dt, px, pz) {
    clock += dt; fadeT += dt;
    var rates = fadeRates(), i;
    for (i = 0; i < 4; i++) fadeAcc[i] += rates[i] * dt * 255;
    var texel = NEAR_SPAN / NEAR, snap = texel * SNAP_TEXELS;
    var nx = Math.round(px / snap) * snap, nz = Math.round(pz / snap) * snap;
    var moved = nx !== nearC.x || nz !== nearC.z;
    var doFade = fadeT > 0.25 && (fadeAcc[0] >= 1 || fadeAcc[1] >= 1 || fadeAcc[2] >= 1 || fadeAcc[3] >= 1);
    if (!moved && !doFade && !pending.length) return;
    withRenderer(function () {
      if (moved) {
        // scroll: copy the old map into the other target shifted by a whole number of texels
        copyMat.uniforms.tPrev.value = rtA.texture;
        copyMat.uniforms.uShift.value.set((nx - nearC.x) / NEAR_SPAN, (nz - nearC.z) / NEAR_SPAN);
        fsQuad.material = copyMat; R.setRenderTarget(rtB); R.render(fsScene, fsCam);
        var t = rtA; rtA = rtB; rtB = t; U.gTN.value = rtA.texture;
        // redraw remembered stamps that have just come back into view, weakened by their age
        var back = [], half = NEAR_SPAN / 2, ox = nearC.x, oz = nearC.z;
        for (i = 0; i < ring.length; i++) {
          var s = ring[i];
          if (!inWin(s, nx, nz, half) || (Math.abs(s.x - ox) < half - s.r && Math.abs(s.z - oz) < half - s.r)) continue;
          var ty = TYPES[s.t], ch = ty[4] ? 3 : ty[3] ? 2 : ty[2] > 0.5 ? 1 : 0;
          var k = s.k0 - (clock - s.time) * rates[ch];
          if (k > 0.05) back.push({ x: s.x, z: s.z, t: s.t, r: s.r, a: s.a, s: s.s, k: k });
        }
        nearC.x = nx; nearC.z = nz; U.gTrN.value.set(nx, nz, 1 / NEAR_SPAN);
        if (back.length) drawStamps(back, rtA, nx, nz, NEAR_SPAN, false);
      }
      if (doFade) {
        var d = fadeMat.uniforms.uDec.value, q = [0, 0, 0, 0];
        for (i = 0; i < 4; i++) { q[i] = Math.floor(fadeAcc[i]); fadeAcc[i] -= q[i]; }
        d.set(q[0] / 255, q[1] / 255, q[2] / 255, q[3] / 255);
        fsQuad.material = fadeMat; fadeT = 0;
        R.setRenderTarget(rtA); R.render(fsScene, fsCam);
        R.setRenderTarget(rtF); R.render(fsScene, fsCam);
      }
      if (pending.length) {
        var near = pending.filter(function (s) { return inWin(s, nearC.x, nearC.z, NEAR_SPAN / 2); });
        if (near.length) drawStamps(near, rtA, nearC.x, nearC.z, NEAR_SPAN, false);
        drawStamps(pending, rtF, farC.x, farC.z, FAR_SPAN, true);
        pending.length = 0;
      }
    });
  }

  // ---------------------------------------------------------------- geometry helpers
  // offset polyline: per-point left normal with mitre scale
  function frames(points) {
    var n = points.length, out = [], len = 0;
    for (var i = 0; i < n; i++) {
      var p = points[i], a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)];
      var d0x = p[0] - a[0], d0z = p[1] - a[1], d1x = b[0] - p[0], d1z = b[1] - p[1];
      var l0 = Math.hypot(d0x, d0z), l1 = Math.hypot(d1x, d1z);
      if (l0 < 1e-6) { d0x = d1x; d0z = d1z; l0 = l1; } if (l1 < 1e-6) { d1x = d0x; d1z = d0z; l1 = l0; }
      if (l0 < 1e-6) { d0x = d1x = 1; d0z = d1z = 0; l0 = l1 = 1; }
      d0x /= l0; d0z /= l0; d1x /= l1; d1z /= l1;
      var n0x = -d0z, n0z = d0x, mx = n0x - d1z, mz = n0z + d1x, ml = Math.hypot(mx, mz);
      if (ml < 1e-6) { mx = n0x; mz = n0z; ml = 1; }
      mx /= ml; mz /= ml;
      var sc = Math.min(2.5, 1 / Math.max(0.2, mx * n0x + mz * n0z));
      if (i > 0) len += Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]);
      out.push({ x: p[0], z: p[1], nx: mx * sc, nz: mz * sc, len: len });
    }
    return out;
  }
  // sweep cross-section strips along a polyline. strip: {o0,y0,o1,y1, n:[lateral,up], g: material group}
  // lateral offsets are measured to the left of travel; aRoad = (offset - centre, halfWidth).
  function sweep(points, strips, centre, halfWidth) {
    var F = frames(points), pos = [], nor = [], road = [], groups = {}, vi = 0;
    strips.forEach(function (st) {
      var idx = groups[st.g || 0] || (groups[st.g || 0] = []);
      for (var i = 0; i < F.length; i++) {
        var f = F[i], nl = st.n[0], nlen = Math.hypot(f.nx, f.nz) || 1;
        pos.push(f.x + f.nx * st.o0, st.y0, f.z + f.nz * st.o0, f.x + f.nx * st.o1, st.y1, f.z + f.nz * st.o1);
        nor.push(f.nx / nlen * nl, st.n[1], f.nz / nlen * nl, f.nx / nlen * nl, st.n[1], f.nz / nlen * nl);
        road.push(st.o0 - centre, halfWidth, st.o1 - centre, halfWidth);
        if (i > 0) {
          var a = vi + (i - 1) * 2, b = a + 1, c = a + 2, d = a + 3;
          // pick the winding whose face normal agrees with the strip normal
          var ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
          var ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az, wx = pos[c * 3] - ax, wy = pos[c * 3 + 1] - ay, wz = pos[c * 3 + 2] - az;
          var fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx;
          if (fx * nor[a * 3] + fy * nor[a * 3 + 1] + fz * nor[a * 3 + 2] >= 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
        }
      }
      vi += F.length * 2;
    });
    var g = new T.BufferGeometry(), all = [], keys = Object.keys(groups).sort();
    keys.forEach(function (k) { g.addGroup(all.length, groups[k].length, +k); all = all.concat(groups[k]); });
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    g.setAttribute('aRoad', new T.Float32BufferAttribute(road, 2));
    g.setIndex(all);
    if (keys.length < 2) g.clearGroups();
    return g;
  }

  function ribbon(points, width, opts) {
    opts = opts || {};
    var y = opts.y === undefined ? 0.02 : opts.y, off = opts.offset || 0, hw = width / 2;
    var kerb = opts.kerb === true ? 0.15 : (opts.kerb || 0);
    if (!kerb) return sweep(points, [{ o0: off - hw, y0: y, o1: off + hw, y1: y, n: [0, 1] }], off, hw);
    // kerbed strip (a sidewalk): vertical kerb face + kerb stone on the road side (group 1), pavers (group 0).
    // opts.side: +1 if the road is to the right of this strip (strip offset to the left), -1 otherwise.
    var side = opts.side || (off >= 0 ? 1 : -1), kw = opts.kerbWidth === undefined ? 0.28 : opts.kerbWidth, top = y + kerb;
    var inner = off - side * hw, outer = off + side * hw, stone = inner + side * kw;
    var strips = [
      { o0: inner, y0: opts.roadY === undefined ? 0 : opts.roadY, o1: inner, y1: top, n: [-side, 0], g: 1 },
      { o0: inner, y0: top, o1: stone, y1: top, n: [0, 1], g: 1 },
      { o0: stone, y0: top, o1: outer, y1: top, n: [0, 1], g: 0 }
    ];
    if (opts.back) strips.push({ o0: outer, y0: top, o1: outer, y1: 0, n: [side, 0], g: 1 });
    return sweep(points, strips, off, hw);
  }

  function polygon(pts, opts) {
    opts = opts || {};
    var kerb = opts.kerb === true ? 0.15 : (opts.kerb || 0), y = (opts.y === undefined ? 0.02 : opts.y) + kerb;
    var P = pts.slice();
    if (P.length > 2 && P[0][0] === P[P.length - 1][0] && P[0][1] === P[P.length - 1][1]) P.pop();
    var contour = P.map(function (p) { return new T.Vector2(p[0], p[1]); });
    var tris = T.ShapeUtils.triangulateShape(contour, []);
    var pos = [], nor = [], idx = [], i;
    for (i = 0; i < P.length; i++) { pos.push(P[i][0], y, P[i][1]); nor.push(0, 1, 0); }
    tris.forEach(function (t) {
      var a = P[t[0]], b = P[t[1]], c = P[t[2]];
      var up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
      if (up >= 0) idx.push(t[0], t[1], t[2]); else idx.push(t[0], t[2], t[1]);
    });
    var g = new T.BufferGeometry(), topCount = idx.length;
    if (kerb) { // vertical skirt down to the ground
      var area = T.ShapeUtils.area(contour), sgn = area > 0 ? 1 : -1;
      for (i = 0; i < P.length; i++) {
        var a = P[i], b = P[(i + 1) % P.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
        var nx = dz / l * sgn, nz = -dx / l * sgn, v = pos.length / 3;
        pos.push(a[0], y, a[1], b[0], y, b[1], a[0], 0, a[1], b[0], 0, b[1]);
        nor.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
        var fx = 0 * (0 - a[1]) - dz * (-y), fz = dx * (-y) - 0; // (b-a) x (down): sign test only
        if (fx * nx + fz * nz >= 0) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); else idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      }
      g.addGroup(0, topCount, 0); g.addGroup(topCount, idx.length - topCount, 1);
    }
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    return g;
  }

  function finish(mesh) { mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.updateMatrix(); return mesh; }

  // ---------------------------------------------------------------- public API
  var Ground = {
    ready: false,
    kinds: Object.keys(KINDS),
    uniforms: U,

    /** Ground.init({renderer, scene, THREE, texBase, aurl, worldRadius, center, snow, snowfall, envMap}) -> Promise<Ground> */
    init: function (o) {
      o = o || {};
      T = o.THREE || window.THREE; R = o.renderer; SC = o.scene || null;
      AURL = o.aurl || function (p) { return p; };
      var base = o.texBase === undefined ? 'assets/tex/' : o.texBase;
      if (o.worldRadius) FAR_SPAN = o.worldRadius * 2;
      if (o.center) { farC.x = o.center[0]; farC.z = o.center[1]; }
      if (o.snow !== undefined) U.gSnow.value = o.snow;
      if (o.snowfall !== undefined) snowfall = o.snowfall;
      U.gCity.value = new T.Color(1.0, 0.5, 0.2).multiplyScalar(0.05);
      U.gNz.value = makeNoise();
      initTrail();
      if (o.envMap) ENV = o.envMap;
      var loader = new T.TextureLoader();
      return Promise.all([
        loadSet(loader, base, 'asphalt_02', 'dna'), loadSet(loader, base, 'concrete_pavement', 'dna'),
        loadSet(loader, base, 'concrete_floor_03', 'dna'), loadSet(loader, base, 'snow_03', 'dna')
      ]).then(function () { ready = Ground.ready = true; return Ground; });
    },

    /** Ground.material(kind, opts) -> THREE.MeshStandardMaterial. Cached per kind when opts is omitted.
     *  opts: tint, s (tiles per metre), bias (snow cover offset), wet, pud, rough, ns (normal strength), bump,
     *        dirty, env, envWet, ibl, and for roads dir:[dx,dz], origin:[x,z], halfWidth. */
    material: function (kind, opts) {
      if (!ready) throw new Error('Ground.material: call after Ground.init() has resolved');
      if (!opts) return CACHE[kind] || (CACHE[kind] = makeMaterial(kind));
      return makeMaterial(kind, opts);
    },

    /** Ground.stamp(x, z, type, radius, angle, strength)
     *  type: 'foot' | 'scorch' | 'blood' | 'clear' | 'tyre' | 'drag' | 'hit'. radius in metres (half the stamp's
     *  length; omit for the type's default). angle: heading in radians, Math.atan2(dirX, dirZ). strength 0..1. */
    stamp: function (x, z, type, radius, angle, strength) {
      var ty = TYPES[type]; if (!ty || !T) return;
      var s = { x: x, z: z, t: type, r: radius || ty[5], a: angle || 0, s: Math.random() * 37, k: strength === undefined ? 1 : strength, time: clock };
      s.k0 = s.k;
      pending.push(s);
      if (ring.length < RING) ring.push(s); else { ring[ringI] = s; ringI = (ringI + 1) % RING; }
    },

    /** Ground.update(dt, playerPos): call once per frame before rendering. playerPos: anything with .x and .z. */
    update: function (dt, p) {
      if (!ready) return;
      if (snowfall > 0 && U.gSnow.value < 1) U.gSnow.value = Math.min(1, U.gSnow.value + snowfall * dt / accumTime);
      updateTrail(dt, p ? p.x : nearC.x, p ? p.z : nearC.z);
    },

    /** Ground.setSnowfall(k): 0..1. Drives how fast snow builds up and how fast tracks fill back in. */
    setSnowfall: function (k) { snowfall = Math.max(0, Math.min(1, k)); },
    /** Ground.setSnow(level): set the accumulated snow level directly, 0 (bare, wet) .. 1 (deep). */
    setSnow: function (v) { U.gSnow.value = Math.max(0, Math.min(1, v)); },
    getSnow: function () { return U.gSnow.value; },
    /** Ground.setWetness(k): 0 (dry) .. 1 (soaked). */
    setWetness: function (k) { U.gWetK.value = Math.max(0, Math.min(1, k)); },
    /** Ground.setCityLight(color, intensity): glow that wet ground picks up at grazing angles. */
    setCityLight: function (color, intensity) { U.gCity.value.set(color).multiplyScalar(intensity === undefined ? 0.05 : intensity); },
    /** Ground.setEnvMap(pmremTexture): reflections for every ground material, current and future. */
    setEnvMap: function (t) { ENV = t; MATS.forEach(function (m) { m.envMap = t; m.needsUpdate = true; }); },
    /** Ground.clearTrails(): wipe every footprint, scorch and blood mark. */
    clearTrails: function () {
      pending.length = 0; ring.length = 0; ringI = 0;
      withRenderer(function () { [rtA, rtB, rtF].forEach(function (rt) { R.setRenderTarget(rt); R.setClearColor(0x000000, 0); R.clear(true, false, false); }); });
    },

    /** Ground.ribbon(points, width, opts) -> BufferGeometry (position, normal, aRoad).
     *  points [[x,z],...] in metres. opts: y (0.02), offset (lateral shift, + = left of travel),
     *  kerb (true = 0.15 m: raised strip with a vertical face and kerb stone on the road side; geometry then has
     *  material groups 0 = pavers, 1 = kerb), kerbWidth (0.28), side, back, roadY. */
    ribbon: ribbon,
    /** Ground.polygon(pts, opts) -> BufferGeometry. opts: y (0.02), kerb (raise by this much, with a skirt in group 1). */
    polygon: polygon,

    /** Ground.makeMesh(kind, shape, opts) -> THREE.Mesh
     *  shape: [[x,z],...] for a polygon, or {points:[[x,z],...], width, offset, kerb, ...} for a ribbon.
     *  opts: material options (see Ground.material) plus y / kerb for polygons. Added to the scene if init got one
     *  and opts.add !== false. */
    makeMesh: function (kind, shape, opts) {
      opts = opts || {};
      var geo, kerbed;
      if (Array.isArray(shape)) { geo = polygon(shape, opts); kerbed = !!opts.kerb; }
      else { geo = ribbon(shape.points, shape.width, shape); kerbed = !!shape.kerb; }
      var mo = null, k;
      for (k in opts) if (k !== 'y' && k !== 'kerb' && k !== 'add') { mo = mo || {}; mo[k] = opts[k]; }
      var mat = Ground.material(kind, mo);
      var mesh = finish(new T.Mesh(geo, kerbed ? [mat, Ground.material('curb')] : mat));
      if (SC && opts.add !== false) SC.add(mesh);
      return mesh;
    },

    /** Ground.street(points, roadWidth, opts) -> THREE.Group: road + kerbed sidewalk on each side.
     *  opts: sidewalk (width, 3; 0 = none), kerb (0.15), y (road surface height, 0.02), add. */
    street: function (points, width, opts) {
      opts = opts || {};
      var g = new T.Group(), y = opts.y === undefined ? 0.02 : opts.y, sw = opts.sidewalk === undefined ? 3 : opts.sidewalk, kerb = opts.kerb === undefined ? 0.15 : opts.kerb;
      g.add(finish(new T.Mesh(ribbon(points, width, { y: y }), Ground.material('road'))));
      if (sw > 0) [-1, 1].forEach(function (s) {
        g.add(finish(new T.Mesh(ribbon(points, sw, { y: y, roadY: y - 0.02, offset: s * (width / 2 + sw / 2), kerb: kerb, side: s, back: opts.back }), [Ground.material('sidewalk'), Ground.material('curb')])));
      });
      if (SC && opts.add !== false) SC.add(g);
      return g;
    },

    /** Debug: the two trail textures. */
    trailTextures: function () { return { near: rtA.texture, far: rtF.texture }; },
    /** Debug: near trail render target and its world centre. */
    trailState: function () { return { near: rtA, far: rtF, centre: [nearC.x, nearC.z], span: NEAR_SPAN }; }
  };
  window.Ground = Ground;
})();
