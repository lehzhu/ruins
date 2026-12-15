/* station.js : underground levels for Scrawl / DYSRONTO.  Plain script, defines window.Station.  three.js r128 (global THREE or passed as T).

   Station.build({ T, scene, addVox, VT, aurl, variant, solid, onSound, renderer, seed })  ->  level object (see bottom of file)
     variant : 'bayview' (Line 4 station from the trailer, default) | 'line2' (older red-pillar platform) | 'path' (underground concourse)

   VOXEL FACE HOOK (which one: a MATERIAL hook, not overlay meshes)
     level.voxelMaterials is an array indexed by VT: [BRICK, CONC, GLASS, SNOW, METAL]. Entries are THREE materials (vertexColors on,
     no uv needed, world-space axis-projected mapping) or null where the game should keep its own material (GLASS).
       VT.BRICK = "finish": side faces are glazed wall tile (procedural grout grid + grime), TOP faces are the floor (tile / terrazzo, wet
                  puddles), bottom faces are dark soffit.  The voxel colour tints it (used for coloured tile bands).
       VT.CONC  = board-formed concrete with panel seams and tie holes.     VT.METAL = painted / stainless steel.     VT.SNOW = snow.
     While the level is active swap the game's MATS for these: MATS = level.voxelMaterials.map((m,i)=>m||MATS[i]) and rebuild chunks.

   Everything else (signs, ceiling, rails, train, gates, props) is non-voxel mesh, merged per material.
   Lighting: at most 8 real PointLights (level.lights) for characters and weapons; the level's own surfaces are lit by up to 24 analytic
   tube ("segment") lights evaluated inside the station materials, so tubes flicker and die together with the light they cast. */
(function () {
'use strict';
const Station = {}, MAXSL = 24;
let T;

// ------------------------------------------------------------------ small utils
function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, k) => a + (b - a) * k;
function rgb(c) { if (Array.isArray(c)) return c; return [(c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255] }

// ------------------------------------------------------------------ geometry batcher: everything static is merged per material key
function Batch() { this.m = {} }
Batch.prototype.buf = function (k) { return this.m[k] || (this.m[k] = { p: [], n: [], u: [], c: [], i: [] }) };
// append a BufferGeometry transformed by matrix; col = hex | [r,g,b]; grad = [mulAtBottom, mulAtTop] baked vertical AO gradient; uvr = [u0,v0,u1,v1]
Batch.prototype.add = function (k, geo, mx, col, grad, uvr) {
  const b = this.buf(k), P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, base = b.p.length / 3, c = rgb(col == null ? 0xffffff : col);
  const v = new T.Vector3(), nm = new T.Matrix3().getNormalMatrix(mx); let y0 = 1e9, y1 = -1e9; const ys = [];
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(mx); b.p.push(v.x, v.y, v.z); ys.push(v.y); if (v.y < y0) y0 = v.y; if (v.y > y1) y1 = v.y;
    v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); b.n.push(v.x, v.y, v.z);
    let uu = U ? U.getX(i) : 0, vv = U ? U.getY(i) : 0; if (uvr) { uu = uvr[0] + (uvr[2] - uvr[0]) * uu; vv = uvr[1] + (uvr[3] - uvr[1]) * vv } b.u.push(uu, vv) }
  for (let i = 0; i < P.count; i++) { const g = grad ? lerp(grad[0], grad[1], y1 > y0 ? (ys[i] - y0) / (y1 - y0) : 1) : 1; b.c.push(c[0] * g, c[1] * g, c[2] * g) }
  if (geo.index) { const I = geo.index; for (let i = 0; i < I.count; i++) b.i.push(base + I.getX(i)) } else for (let i = 0; i < P.count; i++) b.i.push(base + i);
  return { key: k, start: base, count: P.count, col: c };
};
let GBOX, GPLANE, M4a, GCYL = {};
Batch.prototype.box = function (k, x0, y0, z0, x1, y1, z1, col, grad, uvr) { M4a.makeScale(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)).setPosition((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return this.add(k, GBOX, M4a, col, grad, uvr) };
// quad centred at (x,y,z); yaw 0 faces +z, PI/2 faces +x, PI faces -z, -PI/2 faces -x; pitch -PI/2 faces up
Batch.prototype.quad = function (k, x, y, z, w, h, yaw, uvr, col, pitch, roll) { const m = new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(pitch || 0, yaw || 0, roll || 0, 'YXZ')), new T.Vector3(w, h, 1)); return this.add(k, GPLANE, m, col, null, uvr) };
Batch.prototype.cyl = function (k, ax, ay, az, bx, by, bz, r, col, seg) { seg = seg || 6; const g = GCYL[seg] || (GCYL[seg] = new T.CylinderGeometry(1, 1, 1, seg, 1, false));
  const a = new T.Vector3(ax, ay, az), d = new T.Vector3(bx - ax, by - ay, bz - az), L = d.length(); const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.clone().normalize());
  return this.add(k, g, new T.Matrix4().compose(a.addScaledVector(d, .5), q, new T.Vector3(r, L, r)), col) };
Batch.prototype.geo = function (k) { const b = this.m[k]; if (!b || !b.i.length) return null; const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(b.n, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(b.u, 2)); g.setAttribute('color', new T.Float32BufferAttribute(b.c, 3));
  g.setIndex(b.p.length / 3 > 65535 ? new T.Uint32BufferAttribute(b.i, 1) : new T.Uint16BufferAttribute(b.i, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g };
Batch.prototype.tris = function () { let n = 0; for (const k in this.m) n += this.m[k].i.length / 3; return n };

// ------------------------------------------------------------------ sign atlas (canvas): every piece of text / pictogram in the level
function Atlas(size) { const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c };
  this.S = size; this.c = mk(); this.e = mk(); this.g = this.c.getContext('2d'); this.ge = this.e.getContext('2d'); this.ge.fillStyle = '#000'; this.ge.fillRect(0, 0, size, size);
  this.g.fillStyle = '#1a1a1c'; this.g.fillRect(0, 0, size, size); this.x = 0; this.y = 0; this.rowH = 0;
  this.white = this.sign(16, 16, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h) }, 0); const W = this.white, mu = (W[0] + W[2]) / 2, mv = (W[1] + W[3]) / 2; this.white = [mu, mv, mu, mv] }
// draw(g,w,h) paints a w*h px sign; lit 0..1 = how much of it is self-lit (copied into the emissive map). returns uv rect
Atlas.prototype.sign = function (w, h, draw, lit) { const pad = 4; if (this.x + w + pad > this.S) { this.x = 0; this.y += this.rowH + pad; this.rowH = 0 } const x = this.x + 2, y = this.y + 2; this.x += w + pad; this.rowH = Math.max(this.rowH, h);
  if (y + h > this.S) { console.warn('station atlas full'); return this.white }
  const g = this.g; g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); draw(g, w, h); g.restore();
  if (lit) { this.ge.globalAlpha = lit; this.ge.drawImage(this.c, x, y, w, h, x, y, w, h); this.ge.globalAlpha = 1 }
  const S = this.S, i = .5; return [(x + i) / S, 1 - (y + h - i) / S, (x + w - i) / S, 1 - (y + i) / S] };
Atlas.prototype.tex = function () { const a = new T.CanvasTexture(this.c), b = new T.CanvasTexture(this.e); a.encoding = b.encoding = T.sRGBEncoding; a.anisotropy = b.anisotropy = 8; return [a, b] };
const FONT = '"Helvetica Neue",Helvetica,Arial,"Liberation Sans",sans-serif';
function txt(g, s, x, y, px, col, align, weight) { g.font = (weight || 700) + ' ' + px + 'px ' + FONT; g.fillStyle = col; g.textAlign = align || 'left'; g.textBaseline = 'middle'; g.fillText(s, x, y) }
function grime(g, w, h, r, n, a) { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${r() < .5 ? '20,18,14' : '70,60,45'},${(r() * a).toFixed(3)})`; const x = r() * w, y = r() * h; g.fillRect(x, y, 1 + r() * w * .08, 1 + r() * h * .5) } }
function arrow(g, x, y, s, dir, col) { g.save(); g.translate(x, y); g.rotate(dir); g.strokeStyle = col; g.lineWidth = s * .2; g.lineCap = 'square'; g.beginPath(); g.moveTo(-s * .5, 0); g.lineTo(s * .45, 0); g.moveTo(s * .05, -s * .4); g.lineTo(s * .45, 0); g.lineTo(s * .05, s * .4); g.stroke(); g.restore() }
function pictoWheel(g, x, y, s) { g.fillStyle = '#1668d8'; g.fillRect(x, y, s, s); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = s * .07; g.lineCap = 'round';
  g.beginPath(); g.arc(x + s * .46, y + s * .22, s * .07, 0, 7); g.fill(); g.beginPath(); g.moveTo(x + s * .46, y + s * .32); g.lineTo(x + s * .46, y + s * .56); g.lineTo(x + s * .66, y + s * .56); g.lineTo(x + s * .74, y + s * .78); g.stroke();
  g.beginPath(); g.moveTo(x + s * .46, y + s * .42); g.lineTo(x + s * .62, y + s * .42); g.stroke(); g.beginPath(); g.arc(x + s * .44, y + s * .64, s * .19, .5, 5.1); g.stroke() }
function pictoLift(g, x, y, s) { g.fillStyle = '#e8eaec'; g.fillRect(x, y, s, s); g.strokeStyle = '#15171a'; g.lineWidth = s * .06; g.strokeRect(x + s * .2, y + s * .3, s * .6, s * .55); g.fillStyle = '#15171a';
  [[.38], [.62]].forEach(([u]) => { g.beginPath(); g.arc(x + s * u, y + s * .48, s * .055, 0, 7); g.fill(); g.fillRect(x + s * (u - .05), y + s * .55, s * .1, s * .24) });
  g.beginPath(); g.moveTo(x + s * .4, y + s * .2); g.lineTo(x + s * .47, y + s * .09); g.lineTo(x + s * .54, y + s * .2); g.fill(); g.beginPath(); g.moveTo(x + s * .56, y + s * .1); g.lineTo(x + s * .63, y + s * .21); g.lineTo(x + s * .7, y + s * .1); g.fill() }

// ------------------------------------------------------------------ shaders: world-space surface mapping + analytic tube lights
const GL_NOISE = `
float sHash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float sVn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(sHash(i),sHash(i+vec2(1,0)),f.x),mix(sHash(i+vec2(0,1)),sHash(i+vec2(1,1)),f.x),f.y);}
float sFbm(vec2 p){return sVn(p)*.55+sVn(p*2.13+7.1)*.3+sVn(p*4.7+3.3)*.15;}`;
const GL_PARS = `
varying vec3 vWP; varying vec3 vWN;
uniform vec4 uSLa[${MAXSL}]; uniform vec4 uSLb[${MAXSL}]; uniform vec3 uSLc[${MAXSL}]; uniform vec3 uSLmn[${MAXSL}]; uniform vec3 uSLmx[${MAXSL}];
uniform sampler2D uAd,uAn,uAa,uBd,uBn,uBa,uCd,uCn,uCa;
uniform vec4 uPA,uPB,uPC; uniform vec3 uTA,uTB,uTC; uniform vec4 uTile; uniform vec3 uTileCol,uGrout; uniform vec4 uFT; uniform vec4 uWet; uniform float uRough,uMetal,uSplit,uTime;
` + GL_NOISE;
/* per-pixel surface: picks a projection from the dominant world normal axis (all station geometry is axis aligned) */
const GL_SURF = `
vec3 sN=normalize(vWN); vec3 sAn=abs(sN); vec2 suv; vec3 sU,sV; float sUp=0.;
if(sAn.y>sAn.x&&sAn.y>sAn.z){suv=vWP.xz;sU=vec3(1.,0.,0.);sV=vec3(0.,0.,1.);sUp=sign(sN.y);}
else if(sAn.x>sAn.z){suv=vWP.zy;sU=vec3(0.,0.,1.);sV=vec3(0.,1.,0.);}
else{suv=vWP.xy;sU=vec3(1.,0.,0.);sV=vec3(0.,1.,0.);}
vec3 sAlb=vec3(1.); float sR=uRough,sM=uMetal; vec2 sTn=vec2(0.); float sFw=max(fwidth(suv.x),fwidth(suv.y));
#ifdef S_MAPA
{vec2 q=suv*uPA.x;vec3 d=sRGBToLinear(texture2D(uAd,q)).rgb;vec3 arm=texture2D(uAa,q).rgb;sTn=(texture2D(uAn,q).xy*2.-1.)*uPA.w;
 d=mix(vec3(dot(d,vec3(.3333))),d,uPA.y)*uTA;sAlb=d*mix(1.,arm.r,.5);sR=clamp(arm.g*uPA.z,.03,1.);}
#endif
#ifdef S_TILE
if(sUp==0.){vec2 g=suv/uTile.xy;g.x+=uTile.z*floor(g.y)*.5;vec2 id=floor(g),f=fract(g);vec2 e=min(f,1.-f)*uTile.xy;float dd=min(e.x,e.y);
 float gr=(1.-smoothstep(.003,.003+sFw*1.2+.002,dd))*clamp(.009/(sFw+1e-5),0.,1.);
 float h=sHash(id),gl=dot(sAlb,vec3(.3333));float gm=smoothstep(.12,.5,gl);
 float st=sVn(vec2(suv.x*2.6,suv.y*.3))*.6+sVn(vec2(suv.x*9.,suv.y*.8))*.4;float low=smoothstep(1.1,.0,fract(vWP.y*.2)*5.);
 vec3 col=uTileCol*(.9+.1*h)*mix(.74,1.,gm)*mix(.72,1.,smoothstep(.2,.62,st));
 col*=1.-step(.985,h)*.55; col=mix(col,uGrout*mix(.5,1.,gm),gr);
 sAlb=col;sR=mix(mix(.34,.1,gm*smoothstep(.25,.6,st)),.92,gr);sM=0.;
 vec2 bv=vec2(smoothstep(.014,.0,e.x)*sign(f.x-.5),smoothstep(.014,.0,e.y)*sign(f.y-.5));sTn=sTn*.12+bv*.55*(1.-gr)*clamp(.02/(sFw+1e-5),0.,1.)+(h-.5)*.02;}
#endif
#ifdef S_PANEL
if(sUp==0.){vec2 ps=uTile.xy;vec2 g=suv/ps;g.y+=.5;vec2 f=fract(g);vec2 e=min(f,1.-f)*ps;float dd=min(e.x,e.y);
 float seam=(1.-smoothstep(.004,.012+sFw,dd))*clamp(.02/(sFw+1e-5),0.,1.);sAlb*=1.-.6*seam;
 vec2 hp=vec2((abs(fract(g.x*2.)-.5))*ps.x*.5,(abs(fract(g.y*2.)-.5))*ps.y*.5);sAlb*=1.-.65*smoothstep(.04,.022,length(hp))*clamp(.03/(sFw+1e-5),0.,1.);
 float st=sVn(vec2(suv.x*1.7,suv.y*.22))*.65+sVn(vec2(suv.x*7.,suv.y*.6))*.35;sAlb*=mix(.5,1.08,smoothstep(.2,.7,st));sAlb*=.86+.28*sHash(floor(g));
 sTn+=vec2(sign(f.x-.5)*smoothstep(.02,.0,e.x),sign(f.y-.5)*smoothstep(.02,.0,e.y))*.5;}
#endif
#ifdef S_FLOOR
if(sUp>0.){vec4 P;vec3 tint;vec3 d;vec3 arm;vec2 tn;
 if(vWP.y<uSplit){P=uPB;tint=uTB;vec2 q=suv*P.x;d=sRGBToLinear(texture2D(uBd,q)).rgb;arm=texture2D(uBa,q).rgb;tn=texture2D(uBn,q).xy*2.-1.;}
 else{P=uPC;tint=uTC;vec2 q=suv*P.x;d=sRGBToLinear(texture2D(uCd,q)).rgb;arm=texture2D(uCa,q).rgb;tn=texture2D(uCn,q).xy*2.-1.;}
 d=mix(vec3(dot(d,vec3(.3333))),d,P.y)*tint;sAlb=d*mix(1.,arm.r,.5);sR=clamp(arm.g*P.z,.03,1.);sTn=tn*P.w;sM=0.;
 float ts=vWP.y<uSplit?uFT.x:uFT.y; if(ts>0.){vec2 g=suv/ts;vec2 f=fract(g);vec2 e=min(f,1.-f)*ts;float dd=min(e.x,e.y);
  float gr=(1.-smoothstep(.003,.004+sFw*1.2,dd))*clamp(.01/(sFw+1e-5),0.,1.);sAlb*=(.93+.07*sHash(floor(g)))*(1.-.6*gr);sR=mix(sR,.9,gr);}
 float dirt=sFbm(vWP.xz*.21+3.);sAlb*=mix(.62,1.,smoothstep(.25,.6,dirt));}
if(sUp<0.){sAlb=vec3(.055,.058,.062);sR=.9;sTn=vec2(0.);}
#endif
#ifdef S_GRID
if(sUp!=0.){vec2 g=suv/uTile.xy;vec2 f=fract(g);vec2 e=min(f,1.-f)*uTile.xy;float dd=min(e.x,e.y);float gr=(1.-smoothstep(.006,.012+sFw,dd))*clamp(.03/(sFw+1e-5),0.,1.);
 float h=sHash(floor(g));sAlb*=(.85+.15*h)*(1.-.55*gr)*(1.-.7*step(.93,h)*smoothstep(.2,.7,sFbm(suv*1.7)));}
#endif
#ifdef S_DOME
if(sUp>0.){vec2 f=fract(suv/.06)-.5;float d=length(f);float k=clamp(.02/(sFw+1e-5),0.,1.);sTn+=normalize(f+1e-4)*smoothstep(.36,.2,d)*step(.08,d)*.9*k;sAlb*=1.-.25*smoothstep(.3,.42,d)*k;
 sAlb*=mix(.55,1.,smoothstep(.2,.65,sFbm(vWP.xz*1.3)));}
#endif
#ifdef S_WET
if(sUp>0.){float w=sFbm(vWP.xz*uWet.y)*.65+sFbm(vWP.xz*uWet.y*3.7+9.)*.35;float pud=smoothstep(uWet.x,uWet.x+.1,w)*uWet.z;
 float rp=0.; sAlb*=mix(1.,.5,pud);sR=mix(sR,.035,pud);sTn*=1.-pud*.94;
 float damp=smoothstep(uWet.x-.22,uWet.x,w)*uWet.z;sR=mix(sR,sR*.45,damp);sAlb*=mix(1.,.78,damp);}
#endif
diffuseColor.rgb*=sAlb;
vec3 sWN=normalize(sN+(sU*sTn.x+sV*sTn.y));`;
const GL_LIGHTS = `
{vec3 wN=inverseTransformDirection(geometry.normal,viewMatrix);vec3 wV=inverseTransformDirection(geometry.viewDir,viewMatrix);vec3 wR=reflect(-wV,wN);
 for(int i=0;i<${MAXSL};i++){vec3 lc=uSLc[i];if(lc.r+lc.g+lc.b<=0.)continue;
  vec3 gt=step(uSLmn[i],vWP)*step(vWP,uSLmx[i]);if(gt.x*gt.y*gt.z<.5)continue;
  vec3 A=uSLa[i].xyz,ab=uSLb[i].xyz-A;float rngv=uSLa[i].w,ab2=max(dot(ab,ab),1e-4);
  float t=clamp(dot(vWP-A,ab)/ab2,0.,1.);vec3 L=A+ab*t-vWP;float d=length(L);L/=max(d,1e-4);
  float at=pow2(clamp(1.-d/rngv,0.,1.))/(1.+d*uSLb[i].w);
  reflectedLight.directDiffuse+=lc*at*clamp(dot(wN,L)*.75+.25,0.,1.)*material.diffuseColor;
  vec3 pa=A-vWP;float rab=dot(wR,ab);float ts=clamp((dot(wR,pa)*rab-dot(ab,pa))/max(ab2-rab*rab,1e-4),0.,1.);
  vec3 Ls=A+ab*ts-vWP;float ds=length(Ls);Ls/=max(ds,1e-4);float nl=clamp(dot(wN,Ls),0.,1.);
  if(nl>0.){IncidentLight il;il.direction=Ls;il.color=lc;il.visible=true;float at2=pow2(clamp(1.-ds/(rngv*1.6),0.,1.))/(1.+ds*uSLb[i].w*.5);
   reflectedLight.directSpecular+=lc*at2*nl*PI*BRDF_Specular_GGX(il,wV,wN,material.specularColor,max(material.specularRoughness,.07));}
 }}`;

function patch(mat, defs, u, SLU) {
  mat.defines = Object.assign(mat.defines || {}, defs || {}); mat.extensions = { derivatives: true }; const surf = !!(defs && defs.S_SURF);
  mat.onBeforeCompile = sh => { for (const k in SLU) sh.uniforms[k] = SLU[k]; if (u) for (const k in u) sh.uniforms[k] = u[k];
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;varying vec3 vWN;').replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
vWP=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;vWN=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*objectNormal);
#else
vWP=(modelMatrix*vec4(transformed,1.)).xyz;vWN=normalize(mat3(modelMatrix)*objectNormal);
#endif`);
    let f = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GL_PARS).replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\n' + GL_LIGHTS);
    if (surf) f = f.replace('#include <map_fragment>', GL_SURF).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=sR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=sM;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize((viewMatrix*vec4(sWN,0.)).xyz);');
    sh.fragmentShader = f };
  return mat;
}

// ------------------------------------------------------------------ tube-light rig
function Rig() { const mk = (C, n) => { const a = []; for (let i = 0; i < n; i++) a.push(new C()); return a };
  this.U = { uSLa: { value: mk(T.Vector4, MAXSL) }, uSLb: { value: mk(T.Vector4, MAXSL) }, uSLc: { value: mk(T.Vector3, MAXSL) }, uSLmn: { value: mk(T.Vector3, MAXSL) }, uSLmx: { value: mk(T.Vector3, MAXSL) } };
  this.segs = []; this.glowAttr = null; this.dirty = false }
/* a = [x,y,z], b = [x,y,z] tube ends; col hex; inten; range m; box = [x0,y0,z0,x1,y1,z1] region the light may touch (stops leaks through walls)
   mode: 'ok' | 'buzz' | 'flick' | 'dying' | 'dead' | 'pulse' */
Rig.prototype.seg = function (a, b, col, inten, range, box, mode, fall) { const i = this.segs.length; if (i >= MAXSL) { console.warn('station: too many tube lights'); return this.segs[i - 1] }
  const U = this.U; U.uSLa.value[i].set(a[0], a[1], a[2], range); U.uSLb.value[i].set(b[0], b[1], b[2], fall == null ? .55 : fall); U.uSLmn.value[i].set(box[0], box[1], box[2]); U.uSLmx.value[i].set(box[3], box[4], box[5]);
  const c = rgb(col), s = { i, a, b, c, inten, range, mode: mode || 'ok', k: -1, kt: 1, glow: [], real: [], on: [], t: Math.random() * 9, hold: 0, alive: 1, n: 0 }; this.segs.push(s); return s };
Rig.prototype.move = function (s, a, b) { this.U.uSLa.value[s.i].set(a[0], a[1], a[2], s.range); const w = this.U.uSLb.value[s.i].w; this.U.uSLb.value[s.i].set(b[0], b[1], b[2], w) };
Rig.prototype.update = function (dt, t, sound) { for (const s of this.segs) { let k = 1; const m = s.mode;
    if (m === 'dead') k = 0; else if (m === 'pulse') k = .35 + .65 * Math.pow(.5 + .5 * Math.sin(t * 2.2 + s.i), 2); else if (m === 'buzz') k = .94 + .06 * Math.sin(t * 37 + s.i * 3) * Math.sin(t * 13.3);
    else if (m === 'flick' || m === 'dying') { s.hold -= dt; if (s.hold <= 0) { const on = s.kt > .5; const r = Math.random();
        if (m === 'flick') { s.kt = on ? (r < .5 ? .08 : .3) : 1; s.hold = on ? .03 + r * .09 : (Math.random() < .35 ? .04 + r * .1 : .4 + r * r * 5) }
        else { s.kt = on ? 0 : (r < .5 ? 1 : .5); s.hold = on ? .8 + r * 6 : .03 + r * .12 }
        if (s.kt > .5 && sound && s.pos) sound('tube_buzz', s.pos, .4) } k = s.kt }
    else if (typeof m === 'function') k = m(t);
    k *= s.alive; if (Math.abs(k - s.k) < .004) continue; s.k = k; const v = s.inten * k; this.U.uSLc.value[s.i].set(s.c[0] * v, s.c[1] * v, s.c[2] * v);
    for (const g of s.glow) if (!g.dead) this.paint(g, .06 + .94 * k); for (const r of s.real) r[0].intensity = r[1] * k; for (const f of s.on) f(k) }
  if (this.dirty && this.glowAttr) { this.glowAttr.needsUpdate = true; this.dirty = false } };
Rig.prototype.paint = function (g, k) { const A = this.glowAttr; if (!A) return; for (let j = g.start; j < g.start + g.count; j++) A.setXYZ(j, g.col[0] * k, g.col[1] * k, g.col[2] * k); this.dirty = true };

// ------------------------------------------------------------------ materials
function makeMaterials(aurl, rig, atlasTex, V) {
  const L = new T.TextureLoader(), cache = {}, tex = (p, srgb) => { if (cache[p]) return cache[p]; const t = L.load(aurl(p)); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; if (srgb) t.encoding = T.LinearEncoding; return cache[p] = t };
  const set = (dir, n) => ({ d: tex(`assets/${dir}/${n}_diff.jpg`, 1), n: tex(`assets/${dir}/${n}_nor.jpg`), a: tex(`assets/${dir}/${n}_arm.jpg`) });
  const S = { wall: set('tex', 'concrete_wall_004'), cfloor: set('tex', 'concrete_floor_03'), mosaic: set('station', 'old_mosaic_floor'), dtile: set('station', 'dirty_tiles'), shutter: set('station', 'painted_metal_shutter'), snow: set('tex', 'snow_02') };
  const uT = { value: 0 }, M = { uTime: uT, all: [] };
  // slot: [set, scale, saturation, roughMul, normalStr, tint]
  const U = (A, B, C, x) => { const u = { uTime: uT, uRough: { value: .6 }, uMetal: { value: 0 }, uSplit: { value: V.split }, uTile: { value: new T.Vector4(1 / 3, 1 / 3, 0, 0) }, uTileCol: { value: new T.Color(.86, .87, .86) }, uGrout: { value: new T.Color(.2, .2, .19) }, uFT: { value: new T.Vector4(0, 0, 0, 0) }, uWet: { value: new T.Vector4(.52, .3, 1, 0) } };
    [['A', A], ['B', B], ['C', C]].forEach(([k, s]) => { if (!s) return; u['u' + k + 'd'] = { value: s[0].d }; u['u' + k + 'n'] = { value: s[0].n }; u['u' + k + 'a'] = { value: s[0].a }; u['uP' + k] = { value: new T.Vector4(s[1], s[2], s[3], s[4]) }; u['uT' + k] = { value: new T.Color().setRGB(...(s[5] || [1, 1, 1])) } });
    if (x) for (const k in x) { if (u[k] && u[k].value.set && Array.isArray(x[k])) u[k].value.set(...x[k]); else u[k] = { value: x[k] } } return u };
  const std = (o, defs, u) => { const m = patch(new T.MeshStandardMaterial(Object.assign({ vertexColors: true }, o)), defs, u, rig.U); M.all.push(m); return m };
  const F = V.floors;
  M.finish = std({}, { S_SURF: 1, S_MAPA: 1, S_TILE: 1, S_FLOOR: 1, S_WET: 1 }, U([S.wall, .22, 0, 1, .5], [S[F.B[0]], ...F.B.slice(1)], [S[F.C[0]], ...F.C.slice(1)], { uTile: V.tile, uTileCol: V.tileCol, uGrout: V.grout, uFT: F.joint, uWet: V.wet }));
  M.conc = std({}, { S_SURF: 1, S_MAPA: 1, S_PANEL: 1, S_WET: 1 }, U([S.wall, .3, .35, 1.05, .9, [1.25, 1.25, 1.27]], null, null, { uTile: [2, 2, 0, 0], uWet: [.6, .35, 1, 0] }));
  M.metal = std({}, { S_SURF: 1, S_MAPA: 1 }, U([S.cfloor, .6, 0, .62, .25, [2.1, 2.1, 2.1]], null, null, { uMetal: .7 }));
  M.steel = std({}, { S_SURF: 1, S_MAPA: 1 }, U([S.shutter, .9, .1, .55, .35, [1.5, 1.5, 1.5]], null, null, { uMetal: .9 }));
  M.shutter = std({}, { S_SURF: 1, S_MAPA: 1 }, U([S.shutter, .55, .5, .8, 1.2, [1.1, 1.12, 1.15]], null, null, { uMetal: .55 }));
  M.snow = std({}, { S_SURF: 1, S_MAPA: 1 }, U([S.snow, .5, .3, 1, .8, [1.5, 1.55, 1.65]]));
  M.yellow = std({}, { S_SURF: 1, S_MAPA: 1, S_DOME: 1, S_WET: 1 }, U([S.cfloor, .5, 0, .8, .4, [3.2, 2.35, .25]], null, null, { uWet: [.6, .5, .8, 0] }));
  M.ceil = std({}, { S_SURF: 1, S_GRID: 1 }, U(null, null, null, { uTile: [.6, .6, 0, 0], uRough: .85 }));
  M.paint = std({}, { S_SURF: 1, S_MAPA: 1 }, U([S.wall, .35, 0, 1, .5, [2.3, 2.3, 2.3]], null, null, {}));
  M.prop = std({ map: atlasTex[0], emissiveMap: atlasTex[1], emissive: 0xffffff, emissiveIntensity: 1.15, roughness: .55, metalness: .15 });
  M.stain = std({ map: atlasTex[0], roughness: .34, metalness: .85 });
  M.debris = std({ vertexColors: false, roughness: .4, metalness: .3 });
  M.glass = std({ vertexColors: false, color: 0x9fc4cc, transparent: true, opacity: .22, roughness: .04, metalness: .2, depthWrite: false, side: T.DoubleSide });
  M.glassCrack = std({ vertexColors: false, color: 0xffffff, transparent: true, opacity: .95, map: crackTex(), roughness: .2, metalness: .1, depthWrite: false, side: T.DoubleSide });
  M.glow = new T.MeshBasicMaterial({ vertexColors: true, fog: false });
  M.hazeTex = hazeTex();
  M.haze = new T.MeshBasicMaterial({ map: M.hazeTex, vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false, side: T.DoubleSide });
  // dead digital ad panels: atlas image torn by scanline glitches, blackouts and RGB split
  M.screen = new T.ShaderMaterial({ uniforms: { uMap: { value: atlasTex[0] }, uTime: uT }, vertexShader: 'attribute vec4 aR;attribute vec3 color;varying vec2 vUv;varying vec4 vR;varying vec3 vC;void main(){vUv=uv;vR=aR;vC=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: GL_NOISE + `uniform sampler2D uMap;uniform float uTime;varying vec2 vUv;varying vec4 vR;varying vec3 vC;
void main(){float sd=vC.r*17.;float t=uTime+sd;float tk=floor(t*9.);float big=step(.82,sHash(vec2(tk*.13,sd)));float band=floor(vUv.y*(8.+10.*sHash(vec2(tk,sd+1.))));
 float sh=(sHash(vec2(band,tk+sd))-.5)*.35*big*step(.5,sHash(vec2(band*3.,tk)));vec2 u=vec2(fract(vUv.x+sh),vUv.y);
 float roll=fract(vUv.y-t*.07);vec2 a=vR.xy+(vR.zw-vR.xy)*u;vec2 a2=vR.xy+(vR.zw-vR.xy)*vec2(clamp(u.x+.012+.03*big,0.,1.),u.y);
 vec3 c=vec3(texture2D(uMap,a2).r,texture2D(uMap,a).g,texture2D(uMap,vec2(a.x,a.y)).b);
 float px=.75+.25*sin(vUv.y*vC.g*900.);float dead=step(vC.b,sHash(vec2(floor(t*.6),sd)));float fl=.55+.45*sHash(vec2(tk,sd+4.));
 c=c*px*fl*(1.-dead*.93)+vec3(.02,.03,.05)+smoothstep(.96,1.,roll)*.12;c+=big*step(.97,sHash(vec2(band,tk)))*vec3(.5,.1,.6);
 gl_FragColor=vec4(c*1.15,1.);}` });
  // drifting ground fog in the track pit
  M.steam = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: uT, uCol: { value: new T.Color(.42, .5, .62) }, uGust: { value: 0 } }, vertexShader: 'varying vec3 vP;varying vec2 vUv;void main(){vUv=uv;vP=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}',
    fragmentShader: GL_NOISE + `uniform float uTime,uGust;uniform vec3 uCol;varying vec3 vP;varying vec2 vUv;
void main(){vec2 p=vP.xz*vec2(.18,.42)+vP.y*3.;float n=sFbm(p+vec2(uTime*(.06+uGust*.6),uTime*.015))*sFbm(p*2.3-vec2(uTime*.04,-uTime*.03)+5.);
 float a=smoothstep(.1,.42,n)*smoothstep(0.,.18,vUv.y)*smoothstep(1.,.82,vUv.y)*smoothstep(0.,.05,vUv.x)*smoothstep(1.,.95,vUv.x);
 float d=gl_FragCoord.z/gl_FragCoord.w;gl_FragColor=vec4(uCol*(.55+.6*n),a*.5*smoothstep(.4,2.5,d)*smoothstep(70.,25.,d));}` });
  // ambient particles: dust motes in the light, snow drifting in at exits, ceiling drips
  M.pts = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: uT, uScale: { value: 520 } }, vertexShader: `attribute vec4 aP;attribute vec3 aB;uniform float uTime,uScale;varying vec4 vC;
void main(){vec3 p=position;float t=uTime*aP.y+aP.z*37.;float a=1.;vec3 c=vec3(.75,.82,.95);float sz=aP.w;
 if(aP.x<.5){p+=vec3(sin(t*.7+aP.z*70.),sin(t*.5+aP.z*30.)*.6,cos(t*.6+aP.z*50.))*aB;a=.3+.25*sin(t*2.+aP.z*90.);}
 else if(aP.x<1.5){float f=fract(t/aB.y);p.y-=f*aB.y;p.x+=sin(t*1.3+aP.z*90.)*.22+f*aB.x;p.z+=cos(t*1.1+aP.z*50.)*.22+f*aB.z;a=smoothstep(0.,.06,f)*smoothstep(1.,.8,f)*.85;c=vec3(.9,.94,1.);}
 else{float f=fract(t);float ff=clamp(f/.25,0.,1.);p.y-=ff*ff*aB.y;a=step(f,.25)*.8;c=vec3(.6,.72,.85);}
 vec4 mv=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(sz*uScale/max(-mv.z,.1),1.,14.);vC=vec4(c,a*clamp(sz*uScale/max(-mv.z,.1),.25,1.));}`,
    fragmentShader: 'varying vec4 vC;void main(){vec2 d=gl_PointCoord-.5;float r=dot(d,d)*4.;if(r>1.)discard;gl_FragColor=vec4(vC.rgb,vC.a*(1.-r));}' });
  return M;
}
function crackTex() { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = 'rgba(150,190,200,.2)'; g.fillRect(0, 0, 256, 256); const r = rng(77);
  for (let k = 0; k < 3; k++) { const cx = 40 + r() * 176, cy = 40 + r() * 176; g.strokeStyle = 'rgba(235,245,250,.9)'; for (let i = 0; i < 13; i++) { let a = i / 13 * 6.283 + r() * .3, x = cx, y = cy; g.lineWidth = .6 + r() * 1.2; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 7; j++) { const L = 10 + r() * 34; a += (r() - .5) * .6; x += Math.cos(a) * L; y += Math.sin(a) * L; g.lineTo(x, y) } g.stroke() }
    for (let q = 1; q < 4; q++) { g.lineWidth = .6; g.beginPath(); for (let i = 0; i <= 13; i++) { const a = i / 13 * 6.283, R = q * 14 * (.8 + r() * .4); const x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R; i ? g.lineTo(x, y) : g.moveTo(x, y) } g.stroke() }
    g.fillStyle = 'rgba(255,255,255,.75)'; g.beginPath(); g.arc(cx, cy, 5, 0, 7); g.fill() }
  const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t }
function hazeTex() { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d'), im = g.createImageData(128, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) { let v; if (x < 64) { const u = (x + .5) / 64, w = (y + .5) / 64; v = Math.pow(Math.sin(u * Math.PI), 1.5) * Math.pow(1 - w, 1.8) * Math.min(1, w * 14) } else { const dx = (x - 96 + .5) / 32, dy = (y - 32 + .5) / 32, r = Math.min(1, Math.hypot(dx, dy)); v = Math.pow(1 - r, 2.2) }
    const i = (y * 128 + x) * 4, b = Math.round(v * 255); im.data[i] = im.data[i + 1] = im.data[i + 2] = b; im.data[i + 3] = 255 } g.putImageData(im, 0, 0); const t = new T.CanvasTexture(c); return t }
const HZ_SHAFT = [.01, .02, .49, .98], HZ_GLOW = [.51, .02, .99, .98];
