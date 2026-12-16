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
   Lighting: at most 8 real PointLights (level.lights) for characters and weapons; the level's own surfaces are lit by up to 32 analytic
   tube ("segment") lights evaluated inside the station materials, so tubes flicker and die together with the light they cast.

   LEVEL OBJECT
     spawn {x,y,z,yaw}            enemySpawns [{x,y,z}]        waypoints [{id:'surface',x,y,z,label}]      shopSpots [{x,y,z,kind,face}]
     navBoxes [{x0,z0,x1,z1,y,name}]   bounds {min,max}        lights [THREE.PointLight] (already in the scene, <= 8)
     voxelMaterials [5]            env {background, fog:[hex,density], hemisphere:[sky,ground,intensity], exposure}   (suggested scene settings)
     update(dt, t, actors)         actors = [playerPos, ...otherBodies] ({x,y,z} feet positions; pass the SAME objects every frame)
     hit(point, normal, force[, radius])   bullet / blast impact -> kind of thing that reacted or null       (also Station.hit)
     raycast(origin, dir, max)     nearest interactable on a ray -> {dist, point, normal, kind} | null;  shoot(origin, dir, max, force) = both
     camLift(x, y, z)              0..1 m to add to the camera (and enemy visuals) on stairs: voxel steps are 1 m blocks, the visible flight is smooth
     bakeEnv(renderer)             call once after the voxel chunk meshes exist: two reflection probes of the level for the wet floors
     train { state:'away|arriving|opening|stopped|closing|departing|none', arrive(), depart(), auto, x, speed, doors 0..1, rumble 0..1, bounds:Box3 }
     interactables [...]           doors, turnstiles, hanging signs/lamps, glass, tubes, vending machines, bins, chairs, tables, elevator button, shutters, screens
     dispose()
   SOUND EVENTS  onSound(name, pos:Vector3, volume 0..1).  Names: tube_pop tube_buzz glass_crack glass_break glass_tinkle metal_ping door_hit
     door_push door_creak door_slam turnstile sign_creak sign_snap sign_fall sign_crash vend_hit vend_clunk vend_crash bin_crash chair_clatter
     table_crash prop_bump prop_rock button_click elevator_ding elevator_door elevator_thud elevator_dead shutter_rattle screen_zap drip
     train_approach train_horn train_rumble train_screech train_hiss door_chime train_doors train_depart.   Station.makeSynth() plays them all. */
(function () {
'use strict';
const Station = {}, MAXSL = 32;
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
  uvr = uvr || this.duv || (this.kuv && this.kuv[k]); const b = this.buf(k), P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, base = b.p.length / 3, c = rgb(col == null ? 0xffffff : col);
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
Atlas.prototype.sign = function (w0, h0, draw, lit, sc) { sc = sc || 1; const w = Math.round(w0 * sc), h = Math.round(h0 * sc), pad = 4, sh = this.shelves || (this.shelves = []); let S0 = null; for (const q of sh) if (h <= q.h && h > q.h * .4 && q.x + w + pad <= this.S) { S0 = q; break }
  if (!S0) { S0 = { x: 0, y: this.y, h }; this.y += h + pad; sh.push(S0) } const x = S0.x + 2, y = S0.y + 2; S0.x += w + pad;
  if (y + h > this.S) { console.warn('station atlas full'); return this.white }
  const g = this.g; g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); g.scale(sc, sc); draw(g, w0, h0); g.restore();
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
 float gr=(1.-smoothstep(.0015,.003+sFw,dd))*clamp(.006/(sFw+1e-5),0.,1.);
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
#ifdef S_PATINA
if (sUp == 0.) {
  float high = vWP.y - (vWP.y < 5. ? 1. : 6.);
  float stain = sFbm(suv*vec2(5.,.65));
  float foot = 1.-smoothstep(.1, .3 + stain*.85, high);
  float leak = smoothstep(1.2, 3., high)*smoothstep(.48,.84,stain);
  float weather = clamp(foot + leak + .23*sVn(suv*13.), 0., 1.);
  sAlb *= mix(vec3(1.),vec3(.4,.3,.2),weather);
  sR = mix(sR,.57,weather);
}
#endif
#ifdef S_DOME
if(sUp>0.){vec2 f=fract(suv/.06)-.5;float d=length(f);float k=clamp(.02/(sFw+1e-5),0.,1.);sTn+=normalize(f+1e-4)*smoothstep(.36,.2,d)*step(.08,d)*.9*k;sAlb*=1.-.25*smoothstep(.3,.42,d)*k;
 sAlb*=mix(.55,1.,smoothstep(.2,.65,sFbm(vWP.xz*1.3)));}
#endif
#ifdef S_WET
if(sUp>0.){float w=sFbm(vWP.xz*uWet.y)*.65+sFbm(vWP.xz*uWet.y*3.7+9.)*.35;float pud=smoothstep(uWet.x,uWet.x+.1,w)*uWet.z;
 #ifdef S_PATINA
 pud *= smoothstep(.24,.54,sVn(vWP.xz*2.2)+.14*sVn(vWP.xz*14.));
 #endif
 float rp=0.; sAlb*=mix(1.,.5,pud);sR=mix(sR,.09,pud);sTn*=1.-pud*.94;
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
   reflectedLight.directSpecular+=lc*at2*nl*.6*BRDF_Specular_GGX(il,wV,wN,material.specularColor,max(material.specularRoughness,.2));}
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
  inten *= Rig.K; const c = rgb(col), s = { i, a, b, c, inten, range, mode: mode || 'ok', k: -1, kt: 1, glow: [], real: [], on: [], t: Math.random() * 9, hold: 0, alive: 1, n: 0 }; this.segs.push(s); return s };
Rig.K = .42;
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
function makeMaterials(aurl, rig, atlasTex, V, manager) {
  const L = new T.TextureLoader(manager), cache = {}, tex = (p, srgb) => { if (cache[p]) return cache[p]; const t = L.load(aurl(p)); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; if (srgb) t.encoding = T.LinearEncoding; return cache[p] = t };
  const set = (dir, n) => ({ d: tex(`assets/${dir}/${n}_diff.jpg`, 1), n: tex(`assets/${dir}/${n}_nor.jpg`), a: tex(`assets/${dir}/${n}_arm.jpg`) });
  const S = { wall: set('tex', 'concrete_wall_004'), cfloor: set('tex', 'concrete_floor_03'), mosaic: set('station', 'old_mosaic_floor'), dtile: set('station', 'dirty_tiles'), shutter: set('station', 'painted_metal_shutter'), snow: set('tex', 'snow_02') };
  const uT = { value: 0 }, M = { uTime: uT, all: [] };
  // slot: [set, scale, saturation, roughMul, normalStr, tint]
  const U = (A, B, C, x) => { const u = { uTime: uT, uRough: { value: .6 }, uMetal: { value: 0 }, uSplit: { value: V.split }, uTile: { value: new T.Vector4(1 / 3, 1 / 3, 0, 0) }, uTileCol: { value: new T.Color(.86, .87, .86) }, uGrout: { value: new T.Color(.2, .2, .19) }, uFT: { value: new T.Vector4(0, 0, 0, 0) }, uWet: { value: new T.Vector4(.52, .3, 1, 0) } };
    [['A', A], ['B', B], ['C', C]].forEach(([k, s]) => { if (!s) return; u['u' + k + 'd'] = { value: s[0].d }; u['u' + k + 'n'] = { value: s[0].n }; u['u' + k + 'a'] = { value: s[0].a }; u['uP' + k] = { value: new T.Vector4(s[1], s[2], s[3], s[4]) }; u['uT' + k] = { value: new T.Color().setRGB(...(s[5] || [1, 1, 1])) } });
    if (x) for (const k in x) { if (u[k] && Array.isArray(x[k])) { if (u[k].value.isColor) u[k].value.setRGB(...x[k]); else u[k].value.set(...x[k]) } else u[k] = { value: x[k] } } return u };
  const std = (o, defs, u) => { const m = patch(new T.MeshStandardMaterial(Object.assign({ vertexColors: true }, o)), defs, u, rig.U); M.all.push(m); return m };
  const F = V.floors;
  M.finish = std({}, { S_SURF: 1, S_MAPA: 1, S_TILE: 1, S_FLOOR: 1, S_WET: 1 }, U([S.wall, .22, 0, 1, .5], [S[F.B[0]], ...F.B.slice(1)], [S[F.C[0]], ...F.C.slice(1)], { uTile: V.tile, uTileCol: V.tileCol, uGrout: V.grout, uFT: F.joint, uWet: V.wet }));
  if (V.patina) M.finish.defines.S_PATINA = 1;
  M.conc = std({}, { S_SURF: 1, S_MAPA: 1, S_PANEL: 1, S_WET: 1 }, U([S.wall, .3, .35, 1.05, .9, [1.25, 1.25, 1.27]], null, null, { uTile: [2, 2, 0, 0], uWet: [.6, .35, 1, 0] }));
  M.metal = std({}, { S_SURF: 1, S_MAPA: 1 }, U([S.cfloor, .6, 0, .85, .25, [2.1, 2.1, 2.1]], null, null, { uMetal: .45 }));
  M.steel = std({}, { S_SURF: 1, S_MAPA: 1 }, U([S.shutter, .9, .1, .55, .35, [1.5, 1.5, 1.5]], null, null, { uMetal: .9 }));
  M.shutter = std({}, { S_SURF: 1, S_MAPA: 1 }, U([S.shutter, .55, .5, .8, 1.2, [1.1, 1.12, 1.15]], null, null, { uMetal: .55 }));
  M.snow = std({}, { S_SURF: 1, S_MAPA: 1 }, U([S.snow, .5, .3, 1, .8, [1.5, 1.55, 1.65]]));
  M.yellow = std({}, { S_SURF: 1, S_MAPA: 1, S_DOME: 1, S_WET: 1 }, U([S.cfloor, .5, 0, .8, .4, [3.2, 2.35, .25]], null, null, { uWet: [.6, .5, .8, 0] }));
  M.ceil = std({}, { S_SURF: 1, S_GRID: 1 }, U(null, null, null, { uTile: [.6, .6, 0, 0], uRough: .85 }));
  M.paint = std({}, { S_SURF: 1, S_MAPA: 1 }, U([S.wall, .35, 0, 1, .5, [2.3, 2.3, 2.3]], null, null, {}));
  M.prop = std({ map: atlasTex[0], emissiveMap: atlasTex[1], emissive: 0xffffff, emissiveIntensity: 1.15, roughness: .55, metalness: .15 });
  M.stain = std({ map: atlasTex[0], roughness: .34, metalness: .85 });
  M.debris = std({ vertexColors: false, roughness: .4, metalness: .3 });
  M.glass = std({ vertexColors: false, color: 0x3a5058, transparent: true, opacity: .22, roughness: .16, metalness: 0, depthWrite: false, side: T.DoubleSide });
  M.glassCrack = std({ vertexColors: false, color: 0xffffff, transparent: true, opacity: .95, map: crackTex(), roughness: .2, metalness: .1, depthWrite: false, side: T.DoubleSide });
  M.glow = new T.MeshBasicMaterial({ vertexColors: true, fog: false });
  M.hazeTex = hazeTex();
  M.haze = new T.MeshBasicMaterial({ map: M.hazeTex, vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false, side: T.DoubleSide });
  // dead digital ad panels: atlas image torn by scanline glitches, blackouts and RGB split
  M.screen = new T.ShaderMaterial({ extensions: { derivatives: true }, uniforms: { uMap: { value: atlasTex[0] }, uTime: uT }, vertexShader: 'attribute vec4 aR;attribute vec3 color;varying vec2 vUv;varying vec4 vR;varying vec3 vC;void main(){vUv=uv;vR=aR;vC=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: GL_NOISE + `uniform sampler2D uMap;uniform float uTime;varying vec2 vUv;varying vec4 vR;varying vec3 vC;
void main(){float sd=vC.r*17.;float t=uTime+sd;float tk=floor(t*9.);float big=step(.82,sHash(vec2(tk*.13,sd)));float band=floor(vUv.y*(8.+10.*sHash(vec2(tk,sd+1.))));
 float sh=(sHash(vec2(band,tk+sd))-.5)*.35*big*step(.5,sHash(vec2(band*3.,tk)));vec2 u=vec2(fract(vUv.x+sh),vUv.y);
 float roll=fract(vUv.y-t*.07);vec2 a=vR.xy+(vR.zw-vR.xy)*u;vec2 a2=vR.xy+(vR.zw-vR.xy)*vec2(clamp(u.x+.012+.03*big,0.,1.),u.y);
 vec3 c=vec3(texture2D(uMap,a2).r,texture2D(uMap,a).g,texture2D(uMap,vec2(a.x,a.y)).b);
 float ph=vUv.y*vC.g*150.;float px=mix(.88,.76+.24*sin(ph*6.2832),clamp(1.-fwidth(ph)*2.2,0.,1.));float dead=step(vC.b,sHash(vec2(floor(t*.6),sd)));float fl=.55+.45*sHash(vec2(tk,sd+4.));
 c=c*px*fl*(1.-dead*.93)+vec3(.02,.03,.05)+smoothstep(.96,1.,roll)*.12;c+=big*step(.97,sHash(vec2(band,tk)))*vec3(.5,.1,.6);
 gl_FragColor=vec4(c*1.15,1.);}` });
  // drifting ground fog in the track pit
  M.steam = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: uT, uCol: { value: new T.Color(.42, .5, .62) }, uGust: { value: 0 } }, vertexShader: 'varying vec3 vP;varying vec2 vUv;void main(){vUv=uv;vP=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}',
    fragmentShader: GL_NOISE + `uniform float uTime,uGust;uniform vec3 uCol;varying vec3 vP;varying vec2 vUv;
void main(){vec2 p=vP.xz*vec2(.18,.42)+vP.y*3.;float n=sFbm(p+vec2(uTime*(.06+uGust*.6),uTime*.015))*sFbm(p*2.3-vec2(uTime*.04,-uTime*.03)+5.);
 float a=smoothstep(.1,.42,n)*smoothstep(0.,.18,vUv.y)*smoothstep(1.,.82,vUv.y)*smoothstep(0.,.05,vUv.x)*smoothstep(1.,.95,vUv.x);
 float d=gl_FragCoord.z/gl_FragCoord.w;gl_FragColor=vec4(uCol*(.35+.5*n),a*.2*smoothstep(.4,3.,d)*smoothstep(70.,25.,d));}` });
  // ambient particles: dust motes in the light, snow drifting in at exits, ceiling drips
  M.pts = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: uT, uScale: { value: 520 } }, vertexShader: `attribute vec4 aP;attribute vec3 aB;uniform float uTime,uScale;varying vec4 vC;
void main(){vec3 p=position;float t=uTime*aP.y+aP.z*37.;float a=1.;vec3 c=vec3(.75,.82,.95);float sz=aP.w;
 if(aP.x<.5){p+=vec3(sin(t*.7+aP.z*70.),sin(t*.5+aP.z*30.)*.6,cos(t*.6+aP.z*50.))*aB;a=.3+.25*sin(t*2.+aP.z*90.);}
 else if(aP.x<1.5){float f=fract(t/aB.y);p.y-=f*aB.y;p.x+=sin(t*1.3+aP.z*90.)*.22+f*aB.x;p.z+=cos(t*1.1+aP.z*50.)*.22+f*aB.z;a=smoothstep(0.,.06,f)*smoothstep(1.,.8,f)*.85;c=vec3(.9,.94,1.);}
 else{float f=fract(t);float ff=clamp(f/.25,0.,1.);p.y-=ff*ff*aB.y;a=step(f,.25)*.8;c=vec3(.6,.72,.85);}
 vec4 mv=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(sz*uScale/max(-mv.z,.1),1.,14.);vC=vec4(c,a*clamp(sz*uScale/max(-mv.z,.1),.25,1.));}`,
    fragmentShader: 'varying vec4 vC;void main(){vec2 d=gl_PointCoord-.5;float r=dot(d,d)*4.;if(r>1.)discard;gl_FragColor=vec4(vC.rgb,vC.a*(1.-r));}' });
  M.textures = Object.values(cache).concat(atlasTex, M.hazeTex, M.glassCrack.map);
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

// ================================================================== BUILD
Station.build = function (o) {
  T = o.T || window.THREE; GBOX = new T.BoxGeometry(1, 1, 1); GPLANE = new T.PlaneGeometry(1, 1); M4a = new T.Matrix4(); GCYL = {};
  const variant = VARIANTS[o.variant] ? o.variant : 'bayview', V = o.profile || VARIANTS[variant], R = rng(o.seed || 11), VT = o.VT || { BRICK: 0, CONC: 1, GLASS: 2, SNOW: 3, METAL: 4 };
  const aurl = o.aurl || (p => p), solid = o.solid || null, sound = (n, p, v) => { if (o.onSound) o.onSound(n, p, v == null ? 1 : v) };
  const root = new T.Group(); root.name = 'station-' + variant; o.scene.add(root);
  const B = new Batch(), A = new Atlas(2048), rig = new Rig(), M = makeMaterials(aurl, rig, A.tex(), V, o.manager), W0 = A.white; B.kuv = { prop: W0, stain: W0 };
  const IA = [], UPD = [], PTS = [], DRIPS = [], REAL = [], OUT = { enemySpawns: [], waypoints: [], shopSpots: [], navBoxes: [] };
  const v3 = (x, y, z) => new T.Vector3(x, y, z);

  // ---------------- voxels (collected first so openings can be carved, then emitted through addVox)
  const VX = new Map(), vk = (x, y, z) => x + ',' + y + ',' + z;
  const vfill = (x0, y0, z0, x1, y1, z1, t, c) => { for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) if (y >= 0) VX.set(vk(x, y, z), [x, y, z, t, c]) };
  const vcarve = (x0, y0, z0, x1, y1, z1) => { for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) VX.delete(vk(x, y, z)) };
  const vhas = (x, y, z) => VX.has(vk(x, y, z));
  // hollow room: interior [x0,x1) x [y0,y1) x [z0,z1); floor voxel layer y0-1, ceiling y1, walls one thick
  const vroom = (x0, y0, z0, x1, y1, z1, wt, wc, ft, fc, ct, cc) => { vfill(x0, y0 - 1, z0, x1 - 1, y0 - 1, z1 - 1, ft, fc); vfill(x0 - 1, y1, z0 - 1, x1, y1, z1, ct, cc);
    vfill(x0 - 1, y0, z0 - 1, x1, y1 - 1, z0 - 1, wt, wc); vfill(x0 - 1, y0, z1, x1, y1 - 1, z1, wt, wc); vfill(x0 - 1, y0, z0, x0 - 1, y1 - 1, z1 - 1, wt, wc); vfill(x1, y0, z0, x1, y1 - 1, z1 - 1, wt, wc) };

  // ---------------- particles / debris / sparks
  const pt = (type, x, y, z, speed, size, bx, by, bz) => PTS.push([x, y, z, type, speed, R(), size, bx, by, bz]);
  const dust = (x0, y0, z0, x1, y1, z1, n) => { for (let i = 0; i < n; i++) pt(0, lerp(x0, x1, R()), lerp(y0, y1, R()), lerp(z0, z1, R()), .15 + R() * .3, .012 + R() * .014, .25, .2, .25) };
  const snowIn = (x0, y, z0, x1, z1, fall, n, dx, dz) => { for (let i = 0; i < n; i++) pt(1, lerp(x0, x1, R()), y, lerp(z0, z1, R()), .7 + R() * .8, .02 + R() * .03, dx || 0, fall * (.7 + R() * .3), dz || 0) };
  const drip = (x, y, z, fall) => { const rate = .25 + R() * .5, ph = R(); PTS.push([x, y, z, 2, rate, ph, .035, 0, fall, 0]); DRIPS.push({ p: v3(x, y - fall, z), rate, ph: ph * 37, n: -1 }) };
  const DN = 150, debris = new T.InstancedMesh(GBOX, M.debris, DN), DB = [], dM = new T.Matrix4(), dQ = new T.Quaternion(), dE = new T.Euler(), dC = new T.Color(); let dI = 0;
  debris.instanceMatrix.setUsage(T.DynamicDrawUsage); debris.frustumCulled = false; for (let i = 0; i < DN; i++) { debris.setMatrixAt(i, dM.makeScale(0, 0, 0)); debris.setColorAt(i, dC.setRGB(1, 1, 1)); DB.push(null) } root.add(debris);
  function spill(p, dir, n, cols, s0, s1, speed, flat) { for (let i = 0; i < n; i++) { const c = cols[Math.floor(Math.random() * cols.length)], s = lerp(s0, s1, Math.random());
      DB[dI] = { p: v3(p.x + (Math.random() - .5) * .3, p.y + (Math.random() - .5) * .3, p.z + (Math.random() - .5) * .3), v: v3((dir.x || 0) * speed + (Math.random() - .5) * speed, (dir.y || 0) * speed + Math.random() * speed * .8, (dir.z || 0) * speed + (Math.random() - .5) * speed),
        r: v3(Math.random() * 6, Math.random() * 6, Math.random() * 6), w: v3((Math.random() - .5) * 14, (Math.random() - .5) * 14, (Math.random() - .5) * 14), s: flat ? v3(s, s * .12, s * (.4 + Math.random())) : v3(s, s * (1 + Math.random() * .9), s), life: 26, fy: Math.floor(p.y - .05), rest: false };
      debris.setColorAt(dI, dC.setHex(c)); dI = (dI + 1) % DN } debris.instanceColor.needsUpdate = true }
  function updDebris(dt) { let ch = false; for (let i = 0; i < DN; i++) { const d = DB[i]; if (!d) continue; d.life -= dt; if (d.life <= 0) { DB[i] = null; debris.setMatrixAt(i, dM.makeScale(0, 0, 0)); ch = true; continue } if (d.rest && d.life > 1) continue; ch = true;
      if (!d.rest) { d.v.y -= 16 * dt; d.p.addScaledVector(d.v, dt); d.r.addScaledVector(d.w, dt); const h = d.s.y * .5; let fl = d.fy;
        if (solid) { const fx = Math.floor(d.p.x), fz = Math.floor(d.p.z), yy = Math.floor(d.p.y - h); fl = solid(fx, yy, fz) ? yy + 1 : -99; if (d.p.y < 0) fl = 0 }
        if (d.p.y - h < fl && d.v.y < 0) { d.p.y = fl + h; if (d.v.y < -2.5 && d.snd) sound(d.snd, d.p, .3); d.v.y *= -.32; d.v.x *= .55; d.v.z *= .55; d.w.multiplyScalar(.5); if (Math.abs(d.v.y) < .6 && d.v.x * d.v.x + d.v.z * d.v.z < .05) { d.rest = true; d.r.x = 0; d.r.z = 0 } } }
      const k = d.life < 1 ? d.life : 1; debris.setMatrixAt(i, dM.compose(d.p, dQ.setFromEuler(dE.set(d.r.x, d.r.y, d.r.z)), v3(d.s.x * k, d.s.y * k, d.s.z * k))) } if (ch) debris.instanceMatrix.needsUpdate = true }
  const SN = 110, spP = new Float32Array(SN * 3), spC = new Float32Array(SN * 3), SP = []; let spI = 0, spLive = 0;
  const spG = new T.BufferGeometry(); spG.setAttribute('position', new T.BufferAttribute(spP, 3).setUsage(T.DynamicDrawUsage)); spG.setAttribute('color', new T.BufferAttribute(spC, 3).setUsage(T.DynamicDrawUsage));
  const sparksM = new T.Points(spG, new T.PointsMaterial({ size: .06, vertexColors: true, blending: T.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); sparksM.frustumCulled = false; root.add(sparksM);
  for (let i = 0; i < SN; i++) { SP.push({ life: 0, p: v3(0, -99, 0), v: v3(0, 0, 0), c: [1, 1, 1] }); spP[i * 3 + 1] = -99 }
  function sparks(p, n, dir, col, speed) { col = col || [2.6, 1.6, .6]; for (let i = 0; i < n; i++) { const s = SP[spI]; spI = (spI + 1) % SN; s.life = .35 + Math.random() * .8; s.p.copy(p); const sp = (speed || 4) * (.3 + Math.random()); s.v.set((dir ? dir.x : 0) * sp * .6 + (Math.random() - .5) * sp, (dir ? dir.y : 0) * sp * .6 + (Math.random() - .2) * sp, (dir ? dir.z : 0) * sp * .6 + (Math.random() - .5) * sp); s.c = col } spLive = 1.3 }
  function updSparks(dt) { if (spLive <= 0) return; spLive -= dt; for (let i = 0; i < SN; i++) { const s = SP[i]; if (s.life <= 0) { if (spP[i * 3 + 1] !== -99) spP[i * 3 + 1] = -99; continue } s.life -= dt; s.v.y -= 9 * dt; s.p.addScaledVector(s.v, dt); if (s.p.y < 0) { s.p.y = 0; s.v.y *= -.4 }
      const k = clamp(s.life * 2.5, 0, 1); spP[i * 3] = s.p.x; spP[i * 3 + 1] = s.life > 0 ? s.p.y : -99; spP[i * 3 + 2] = s.p.z; spC[i * 3] = s.c[0] * k; spC[i * 3 + 1] = s.c[1] * k; spC[i * 3 + 2] = s.c[2] * k } spG.attributes.position.needsUpdate = true; spG.attributes.color.needsUpdate = true }

  // ---------------- interactables.  Each: { kind, box:Box3, hit(point, normal, force), update(dt, t, actors), dead }
  const part = (fn, mat) => { const b = new Batch(); b.duv = W0; fn(b); const m = new T.Mesh(b.geo('p'), mat || M.prop); return m };
  const reg = a => { IA.push(a); if (a.update) UPD.push(a); return a };
  const bx3 = (x0, y0, z0, x1, y1, z1) => new T.Box3(v3(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), v3(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)));
  const near = (actors, x, y, z, r) => { for (const a of actors) { const dx = a.x - x, dz = a.z - z, dy = a.y - y; if (dx * dx + dz * dz < r * r && dy > -2.2 && dy < 1.5) return a } return null };

  /* swing door: hinge at (x,y,z); closed leaf extends w along (cos yaw, 0, -sin yaw); pushed open by bodies and bullets, spring-closes */
  function addDoor(x, y, z, yaw, w, h, col, opt) { opt = opt || {}; const g = new T.Group(); g.position.set(x, y, z); g.rotation.y = yaw;
    const m = part(b => { b.box('p', 0, .02, -.025, w, h, .025, col, [.75, 1], W0); b.box('p', .04, .06, -.032, w - .04, h * .44, .032, col, [.6, .85], W0); b.box('p', .04, h * .5, -.032, w - .04, h - .06, .032, col, [.8, .95], W0);
      if (opt.glass) { b.box('p', w * .2, h * .55, -.034, w * .8, h * .9, .034, 0x10161a, null, W0) } b.box('p', w - .16, h * .47, -.07, w - .05, h * .5, .07, 0xb9bcc0, null, W0); b.box('p', w - .12, h * .44, -.06, w - .09, h * .53, .06, 0xb9bcc0, null, W0);
      if (opt.uv) { b.quad('p', w * .5, h * .78, .036, opt.sw || .3, opt.sh || .2, 0, opt.uv); b.quad('p', w * .5, h * .78, -.036, opt.sw || .3, opt.sh || .2, Math.PI, opt.uv) } }, opt.mat);
    g.add(m); root.add(g); const n = v3(Math.sin(yaw), 0, Math.cos(yaw)), sp = v3(Math.cos(yaw), 0, -Math.sin(yaw)), c = v3(x, y + h / 2, z).addScaledVector(sp, w / 2);
    const lim = opt.lim || [-1.55, 1.55]; const a = reg({ kind: 'door', box: new T.Box3().setFromCenterAndSize(c, v3(Math.abs(sp.x) * w + .5, h, Math.abs(sp.z) * w + .5)), ang: 0, om: 0, pos: c, group: g,
      hit(p, nn, f) { const s = (nn ? nn.dot(n) : 1) >= 0 ? 1 : -1; this.om += s * (1.2 + f * 1.6); sound('door_hit', p, .8); sparks(p, 3, nn, null, 2) },
      update(dt, t, actors) { let tg = 0, push = false; for (const q of actors) { const rx = q.x - x, rz = q.z - z, al = rx * sp.x + rz * sp.z, d = rx * n.x + rz * n.z; if (al > -.25 && al < w + .3 && Math.abs(d) < .95 && q.y - y > -1 && q.y - y < h) { tg = (d > 0 ? 1 : -1) * clamp((1 - Math.abs(d)) / .5, 0, 1) * 1.5; push = true; break } }
        const acc = push ? (tg - this.ang) * 34 - this.om * 7 : (0 - this.ang) * 5 - this.om * 1.6; const om0 = this.om, a0 = this.ang; this.om += acc * dt; this.ang += this.om * dt;
        if (this.ang < lim[0]) { this.ang = lim[0]; this.om *= -.3 } if (this.ang > lim[1]) { this.ang = lim[1]; this.om *= -.3 }
        if (Math.abs(this.om) > 1 && Math.abs(om0) <= 1) sound(push ? 'door_push' : 'door_creak', c, .7);
        if (!push && a0 * this.ang <= 0 && a0 !== 0 && Math.abs(this.om) > .5) { sound('door_slam', c, clamp(Math.abs(this.om) * .5, .2, 1)); this.om *= .25; this.ang = 0 }
        if (Math.abs(this.ang) < 1e-4 && Math.abs(this.om) < 1e-3) { this.ang = 0; this.om = 0 } g.rotation.y = yaw + this.ang } }); return a }

  /* tripod turnstile across a lane running along z at (x,y,z): spins with whoever walks through, clunks at each third */
  function addTurnstile(x, y, z) { const g = new T.Group(); g.position.set(x - .32, y + .92, z); const tilt = new T.Quaternion().setFromAxisAngle(v3(0, 0, 1), -Math.PI / 4), q = new T.Quaternion();
    const m = part(b => { b.add('p', new T.CylinderGeometry(.09, .11, .14, 10), new T.Matrix4(), 0x9da1a6, null, W0); for (let i = 0; i < 3; i++) { const a = i / 3 * 6.283, d = v3(Math.cos(a) * .7071, .7071, Math.sin(a) * .7071); b.cyl('p', d.x * .06, d.y * .06, d.z * .06, d.x * .62, d.y * .62, d.z * .62, .02, 0xc9ccd0, 8) } }, M.stain);
    g.add(m); root.add(g); B.box('stain', x - .62, y, z - .55, x - .34, y + 1.0, z + .55, 0x8e9297, [.6, 1], W0); B.box('prop', x - .6, y + 1.0, z - .5, x - .36, y + 1.02, z + .5, 0x1b1d21, null, W0);
    B.quad('prop', x - .48, y + 1.025, z + .3, .14, .14, 0, SG.go, null, -Math.PI / 2);
    let prev = null; const c = v3(x, y + .9, z); reg({ kind: 'turnstile', box: bx3(x - .62, y, z - .55, x + .3, y + 1.15, z + .55), ang: 0, om: 0, det: 0, pos: c,
      hit(p, nn, f) { this.om += (Math.random() < .5 ? -1 : 1) * (3 + f * 3); sound('metal_ping', p, .7); sparks(p, 4, nn) },
      update(dt, t, actors) { let dr = false; const qa = near(actors, x + .05, y, z, .55); if (qa) { if (prev && prev.a === qa) { const vz = (qa.z - prev.z) / Math.max(dt, 1e-3); if (Math.abs(vz) > .2) { this.om = lerp(this.om, -vz / .38, Math.min(1, dt * 14)); dr = true } } prev = { a: qa, z: qa.z } } else prev = null;
        const third = 2.0944; if (!dr) { const tgt = Math.round(this.ang / third) * third; this.om += ((tgt - this.ang) * 30 - this.om * 5) * dt } this.ang += this.om * dt;
        const d = Math.floor(this.ang / third + .5); if (d !== this.det) { this.det = d; if (Math.abs(this.om) > .6) sound('turnstile', c, clamp(Math.abs(this.om) * .2, .3, 1)) }
        g.quaternion.copy(tilt).multiply(q.setFromAxisAngle(v3(0, 1, 0), this.ang)) } }); }

  /* hanging sign / pendant light: anchor (x,y,z) at the ceiling, panel w*h hanging `drop` below on two rods, faces +-normal(yaw).
     sways when shot, gusts from the train; a rod snaps, then it falls. opt.lamp = { col, seg } makes it a pendant tube light */
  function addHang(x, y, z, yaw, w, h, drop, uv, opt) { opt = opt || {}; const g = new T.Group(); g.position.set(x, y, z); g.rotation.order = 'YXZ'; g.rotation.y = yaw; const d = opt.depth || .07;
    const m = part(b => { b.cyl('p', -w * .38, 0, 0, -w * .38, -drop, 0, .012, 0x8c9096, 5); b.cyl('p', w * .38, 0, 0, w * .38, -drop, 0, .012, 0x8c9096, 5);
      b.box('p', -w / 2, -drop - h, -d / 2, w / 2, -drop, d / 2, opt.col == null ? 0x14161a : opt.col, null, W0); if (uv) { b.quad('p', 0, -drop - h / 2, d / 2 + .004, w * .97, h * .9, 0, uv); b.quad('p', 0, -drop - h / 2, -d / 2 - .004, w * .97, h * .9, Math.PI, opt.uvBack || uv) } });
    g.add(m); let gl = null; if (opt.lamp) { const lb = new Batch(); lb.box('p', -w / 2 + .04, -drop - h - .035, -.03, w / 2 - .04, -drop - h, .03, opt.lamp.col); gl = new T.Mesh(lb.geo('p'), M.glow); g.add(gl); if (opt.lamp.seg) opt.lamp.seg.on.push(k => { gl.visible = k > .35 && !a.fallen }) }
    root.add(g); const n = v3(Math.sin(yaw), 0, Math.cos(yaw)), c = v3(x, y - drop - h / 2, z), Lp = drop + h / 2;
    const a = reg({ kind: opt.lamp ? 'lamp' : 'sign', box: new T.Box3().setFromCenterAndSize(c, v3(Math.abs(Math.cos(yaw)) * w + .3, h + .25, Math.abs(Math.sin(yaw)) * w + .3)), ph: 0, om: 0, roll: 0, rv: 0, hp: opt.hp || 3, fallen: false, vy: 0, pos: c, zone: opt.zone, group: g,
      gust(f) { this.om += f },
      hit(p, nn, f) { if (this.fallen) { sound('metal_ping', p, .5); return } const s = (nn ? nn.dot(n) : 1) >= 0 ? -1 : 1; this.om += s * (1.5 + f * 1.3) / Math.max(.6, Lp); this.rv += (Math.random() - .5) * 2 * f; this.hp -= f >= 3 ? 3 : 1; sparks(p, opt.lamp ? 10 : 4, nn);
        if (opt.lamp && gl && gl.visible && (this.hp <= 1)) { gl.visible = false; if (opt.lamp.seg) { opt.lamp.seg.alive = 0 } sound('tube_pop', p, 1); spill(p, { y: -.2 }, 8, [0xdfe8f0, 0xffffff], .015, .05, 1.5, true) }
        if (this.hp === 1) { this.snap = (Math.random() < .5 ? -1 : 1); sound('sign_snap', p, .9) } else if (this.hp <= 0) { this.fallen = true; this.vy = 0; this.fy = y - drop - h; sound('sign_fall', p, 1) } else sound('sign_creak', p, .7) },
      update(dt) { if (this.fallen) { if (this.done) return; this.vy -= 18 * dt; g.position.y += this.vy * dt; g.rotation.z += this.rv * dt * .4; const fl = opt.floor == null ? y - drop - h - 2.3 : opt.floor;
          if (g.position.y - drop - h <= fl) { this.done = true; g.rotation.set(Math.PI / 2 * (this.ph >= 0 ? 1 : -1) * .98, yaw, 0); g.position.y = fl + d / 2 + .012; sound('sign_crash', g.position, 1); spill(v3(g.position.x, fl + .3, g.position.z), { y: .3 }, 6, [0x202428, 0x8c9096], .03, .08, 2); this.box.setFromObject(g) } return }
        this.om += (-(9.8 / Lp) * Math.sin(this.ph) - this.om * .35) * dt; this.ph += this.om * dt; const tr = this.snap ? this.snap * .42 : 0; this.rv += ((tr - this.roll) * 22 - this.rv * 1.4) * dt; this.roll += this.rv * dt;
        if (Math.abs(this.ph) < 1e-4 && Math.abs(this.om) < 1e-4 && Math.abs(this.roll - tr) < 1e-4) return; g.rotation.x = this.ph; g.rotation.z = this.roll } }); return a }

  /* glass pane (axis aligned thin box): first hit cracks, second shatters; a blast or a body through cracked glass shatters it */
  function addGlass(x0, y0, z0, x1, y1, z1) { const m = new T.Mesh(GBOX, M.glass); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); m.scale.set(Math.max(.012, Math.abs(x1 - x0)), Math.abs(y1 - y0), Math.max(.012, Math.abs(z1 - z0))); m.renderOrder = 5; root.add(m);
    const box = bx3(x0, y0, z0, x1, y1, z1).expandByScalar(.06), c = m.position.clone(), area = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0)) * Math.abs(y1 - y0);
    const a = reg({ kind: 'glass', box, hp: 2, pos: c, mesh: m,
      shatter(p, nn) { this.dead = true; m.visible = false; sound('glass_break', p || c, 1); const n = Math.min(26, Math.round(8 + area * 7)); for (let i = 0; i < n; i++) spill(v3(lerp(x0, x1, Math.random()), lerp(y0, y1, Math.random()), lerp(z0, z1, Math.random())), nn ? { x: -nn.x * .6, z: -nn.z * .6 } : {}, 1, [0xbfe0e8, 0xe6f4f8, 0x9fc4cc], .03, .11, 1.6, true); DB.forEach(d => { if (d && !d.snd) d.snd = 'glass_tinkle' }) },
      hit(p, nn, f) { if (this.dead) return; this.hp -= f >= 3 ? 2 : 1; if (this.hp <= 0) this.shatter(p, nn); else { m.material = M.glassCrack; sound('glass_crack', p, .9); spill(p, nn || {}, 3, [0xe6f4f8], .015, .04, 1.2, true) } },
      update(dt, t, actors) { if (this.dead || this.hp > 1) return; for (const q of actors) if (q.x > box.min.x - .3 && q.x < box.max.x + .3 && q.z > box.min.z - .3 && q.z < box.max.z + .3 && q.y + 1.5 > box.min.y && q.y < box.max.y) { this.shatter(v3(q.x, q.y + 1, q.z)); break } } }); return a }

  /* knock-over props: 'vend' vending machine, 'bin' trash can, 'chair', 'table'.  Rock when nudged, topple when hit hard, spill contents */
  const KDEF = { vend: { w: .95, h: 1.86, d: .78, mass: 3.2, cols: [0xc8202a, 0x2a62c8, 0xd8d8dc, 0xe0a020, 0x20a060], n: 14, snd: 'vend_crash' }, bin: { w: .5, h: .95, d: .5, mass: 1, cols: [0xd8d4c8, 0x8a6a40, 0xc8202a, 0x3a3a3a, 0xe8e8e8, 0x2a62c8], n: 12, snd: 'bin_crash' },
    chair: { w: .45, h: .85, d: .45, mass: .5, cols: [], n: 0, snd: 'chair_clatter' }, table: { w: .8, h: .74, d: .8, mass: 1.6, cols: [0xe8e8e8, 0x8a6a40, 0xc8202a], n: 5, snd: 'table_crash' } };
  function addKnock(kind, x, y, z, yaw, col) { const K = KDEF[kind], g = new T.Group(), inner = new T.Group(); g.add(inner); g.position.set(x, y, z); root.add(g); const w = K.w / 2, dd = K.d / 2, h = K.h;
    const m = o.furniture?.[kind]?.clone() || part(b => {
      if (kind === 'vend') { b.box('p', -w, 0, -dd, w, h, dd, col || 0x1c2026, [.7, 1], W0); b.quad('p', 0, h * .5, dd + .004, K.w * .94, h * .96, 0, SG.vend); b.box('p', -w * .7, .12, dd, w * .3, .3, dd + .03, 0x08090a, null, W0) }
      else if (kind === 'bin') { b.box('p', -w, 0, -dd, w, h * .8, dd, col || 0x3f464e, [.55, 1], W0); b.box('p', -w - .02, h * .8, -dd - .02, w + .02, h, dd + .02, 0x2a2e33, null, W0); b.quad('p', 0, h * .89, dd + .024, K.w * .6, h * .1, 0, [W0[0], W0[1], W0[2], W0[3]], 0x050505); b.quad('p', 0, h * .45, dd + .004, .3, .3, 0, SG.bin) }
      else if (kind === 'chair') { const c = col || 0xb02a2a; b.box('p', -w, .42, -dd, w, .46, dd, c, null, W0); b.box('p', -w, .46, -dd, w, h, -dd + .04, c, null, W0); [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([i, j]) => b.cyl('p', i * (w - .03), 0, j * (dd - .03), i * (w - .03), .42, j * (dd - .03), .014, 0x9da1a6, 5)) }
      else { b.add('p', new T.CylinderGeometry(w, w, .035, 14), new T.Matrix4().setPosition(0, h, 0), col || 0xd9d6cf, null, W0); b.cyl('p', 0, 0, 0, 0, h, 0, .035, 0x70747a, 8); b.add('p', new T.CylinderGeometry(.26, .28, .03, 12), new T.Matrix4().setPosition(0, .015, 0), 0x70747a, null, W0) } });
    if (V.hall && V.patina && kind==='table' && z < 3 && Math.floor(x)%3!==0) {
      // Abandoned takeout travels with its table when the furniture tips.
      const tray = part(b=>{
        b.box('p',-.21,h+.019,-.15,.19,h+.042,.13,0x762b22,null,W0);
        b.box('p',-.17,h+.043,-.12,.09,h+.049,.11,0xddd3b9,null,W0);
        b.cyl('p',.14,h+.043,0,.14,h+.23,0,.054,0xc3361b,10);
        b.cyl('p',.14,h+.23,0,.14,h+.25,0,.059,0xeee1b7,10);
        b.cyl('p',.14,h+.25,0,.115,h+.34,0,.006,0xeee1b7);
      });
      tray.rotation.y=x;
      inner.add(tray);
    }
    m.rotation.y = yaw || 0; inner.add(m); const base = v3(x, y, z), rad = Math.max(w, dd), prevA = new WeakMap();
    const a = reg({ kind, box: bx3(x - rad, y, z - rad, x + rad, y + h, z + rad), th: 0, om: 0, dir: null, down: false, pos: v3(x, y + h / 2, z), group: g, sharedModel: o.furniture?.[kind] ? m : null, hits: 0,
      knock(dx, dz, s) { if (this.down) return; const L = Math.hypot(dx, dz) || 1; if (!this.dir || this.th < .02) { this.dir = v3(dx / L, 0, dz / L); g.position.copy(base).addScaledVector(this.dir, rad); inner.position.copy(this.dir).multiplyScalar(-rad); this.ax = v3(0, 1, 0).cross(this.dir).normalize() } this.om += s / K.mass },
      hit(p, nn, f) { this.hits++; const dx = nn ? -nn.x : Math.random() - .5, dz = nn ? -nn.z : Math.random() - .5; if (this.down) { sound('metal_ping', p, .6); sparks(p, 3, nn); if (K.n && this.hits < 8) spill(p, { y: .5 }, 2, K.cols, .05, .1, 2); return }
        this.knock(dx, dz, .9 + f * 1.1); sparks(p, kind === 'vend' ? 7 : 3, nn); sound(kind === 'vend' ? 'vend_hit' : 'metal_ping', p, .8);
        if (kind === 'vend') { spill(v3(x, y + .25, z).addScaledVector(v3(Math.sin(yaw || 0), 0, Math.cos(yaw || 0)), dd + .1), { x: Math.sin(yaw || 0) * .4, z: Math.cos(yaw || 0) * .4 }, 1, K.cols, .06, .07, 1.6); sound('vend_clunk', p, .8) } else if (K.n) spill(v3(x, y + h, z), { y: .6 }, 1, K.cols, .04, .09, 1.6) },
      update(dt, t, actors) { if (this.down) return; for (const q of actors) { const dx = x - q.x, dz = z - q.z, d2 = dx * dx + dz * dz; if (d2 < (rad + .42) * (rad + .42) && q.y - y > -.6 && q.y - y < h) { const pv = prevA.get(q); if (pv) { const sp = Math.hypot(q.x - pv[0], q.z - pv[1]) / Math.max(dt, 1e-3); if (sp > 1.5 && this.th < .05 && this.om < .2) { this.knock(dx, dz, sp * .34); sound(kind === 'vend' ? 'vend_hit' : 'prop_bump', this.pos, .6) } } } prevA.set(q, [q.x, q.z]) }
        if (!this.dir || (this.th === 0 && this.om === 0)) return; const crit = Math.atan2(rad, h / 2);
        this.om += (this.th > crit ? 11 * Math.sin(this.th) + 2 : -5) * dt; this.th += this.om * dt;
        if (this.th <= 0) { this.th = 0; if (this.om < -.8) sound('prop_rock', this.pos, .5); this.om = this.om < -.8 ? -this.om * .3 : 0 }
        if (this.th >= Math.PI / 2) { this.th = Math.PI / 2; if (this.om > 1.2 && !this.b1) { this.b1 = true; this.om *= -.22 } else { this.down = true; this.om = 0 } if (!this.sp) { this.sp = true; sound(K.snd, this.pos, 1); const top = base.clone().addScaledVector(this.dir, h * .9); top.y += .25; if (K.n) spill(top, { x: this.dir.x * .7, z: this.dir.z * .7, y: .2 }, K.n, K.cols, .05, .1, 2.4); sparks(top, kind === 'vend' ? 12 : 0) } }
        inner.parent.quaternion.setFromAxisAngle(this.ax, this.th); if (this.down) this.box.setFromObject(g) } }); return a }

  // ---------------- signage (all canvas; generic pictograms only, no transit or brand marks)
  const SG = {}, AC = V.accentCss;
  SG.go = A.sign(32, 32, (g, w, h) => { g.fillStyle = '#0a0c0d'; g.fillRect(0, 0, w, h); arrow(g, 16, 16, 20, -Math.PI / 2, '#35e07a') }, .9);
  SG.vend = A.sign(256, 500, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#2a1030'); gr.addColorStop(1, '#0a1626'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = '#05070a'; g.fillRect(14, 70, w - 70, h - 170);
    const cs = ['#d0222c', '#2a66d0', '#e0e0e4', '#e6a820', '#22a866', '#b030c0']; for (let r = 0; r < 5; r++) { g.fillStyle = '#1a2230'; g.fillRect(14, 70 + r * 66 + 56, w - 70, 6); for (let c = 0; c < 6; c++) { if (R() < .22) continue; g.fillStyle = cs[Math.floor(R() * 6)]; g.fillRect(22 + c * 29, 70 + r * 66 + 14, 20, 42); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(24 + c * 29, 70 + r * 66 + 16, 4, 38) } }
    txt(g, 'COLD DRINKS', w / 2, 36, 30, '#f4f6ff', 'center', 800); g.fillStyle = '#10141a'; g.fillRect(w - 50, 90, 38, 150); g.fillStyle = '#35e07a'; g.fillRect(w - 44, 100, 26, 12); for (let i = 0; i < 9; i++) { g.fillStyle = '#2a3038'; g.fillRect(w - 44 + (i % 3) * 9, 124 + Math.floor(i / 3) * 10, 7, 7) }
    g.fillStyle = '#05070a'; g.fillRect(30, h - 80, w - 100, 50); grime(g, w, h, R, 30, .25) }, .75, .75);
  SG.bin = A.sign(96, 96, (g, w, h) => { g.fillStyle = '#3f464e'; g.fillRect(0, 0, w, h); txt(g, 'WASTE', w / 2, h / 2, 24, '#d8dadc', 'center') }, 0);
  const bandSign = (name, l1, l2, dir) => A.sign(1024, 80, (g, w, h) => { g.fillStyle = '#14161a'; g.fillRect(0, 0, w, h); if (l1) { arrow(g, 40, h / 2, 34, dir || Math.PI, '#f2f2f2'); txt(g, l1, 78, 24, 26, '#f2f2f2', 'left', 700); txt(g, l2, 78, 56, 26, '#f2f2f2', 'left', 400) }
    txt(g, name, 700, h / 2 + 2, 50, '#f4f4f4', 'center', 700); g.fillStyle = V.triCss; g.beginPath(); g.moveTo(950, 62); g.lineTo(976, 14); g.lineTo(1002, 62); g.fill(); grime(g, w, h, R, 20, .18) }, .12, .85);
  SG.band = bandSign(V.name, V.way[0], V.way[1]); SG.band2 = bandSign(V.name, V.way2[0], V.way2[1], 0);
  SG.plate = A.sign(384, 104, (g, w, h) => { g.fillStyle = '#e9e9e6'; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(5, 5, w - 10, h - 10); txt(g, V.name.toUpperCase(), w / 2, h / 2 + 3, 58, '#111', 'center', 800); grime(g, w, h, R, 30, .2) }, .04);
  SG.num = [1, 2, 3, 4, 5, 6].map(n => A.sign(64, 96, (g, w, h) => { g.fillStyle = '#0c0d0f'; g.fillRect(0, 0, w, h); txt(g, '' + n, w / 2, h / 2 + 4, 72, '#e8e8e8', 'center', 400) }, .05));
  SG.elev = A.sign(512, 100, (g, w, h) => { g.fillStyle = '#101216'; g.fillRect(0, 0, w, h); txt(g, 'Elevator', 22, h / 2 + 2, 52, '#f2f2f2', 'left', 700); pictoWheel(g, 300, 12, 76); pictoLift(g, 392, 12, 76) }, .45);
  SG.elevS = A.sign(96, 160, (g, w, h) => { g.fillStyle = '#17489a'; g.fillRect(0, 0, w, h); txt(g, 'Elevator', w / 2, 22, 18, '#fff', 'center'); pictoWheel(g, 22, 44, 52); g.fillStyle = '#fff'; g.fillRect(14, 112, w - 28, 3); g.fillRect(14, 124, w - 40, 3); g.fillRect(14, 136, w - 34, 3) }, .1);
  SG.exit = A.sign(200, 80, (g, w, h) => { g.fillStyle = '#16090a'; g.fillRect(0, 0, w, h); txt(g, 'EXIT', w / 2, h / 2 + 3, 62, '#ff3b30', 'center', 800) }, 1);
  SG.danger = A.sign(96, 128, (g, w, h) => { g.fillStyle = '#e8c21a'; g.fillRect(0, 0, w, h); g.fillStyle = '#111'; g.fillRect(6, 6, w - 12, 34); txt(g, 'DANGER', w / 2, 24, 19, '#e8c21a', 'center', 800); g.beginPath(); g.moveTo(w / 2, 50); g.lineTo(w - 22, 96); g.lineTo(22, 96); g.closePath(); g.fill(); txt(g, '!', w / 2, 80, 30, '#e8c21a', 'center', 800); txt(g, 'KEEP OUT', w / 2, 112, 14, '#111', 'center', 800) }, .05);
  SG.fire = A.sign(96, 200, (g, w, h) => { g.fillStyle = '#b3161b'; g.fillRect(0, 0, w, h); g.fillStyle = '#2a0607'; g.fillRect(12, 40, w - 24, h - 56); g.fillStyle = 'rgba(190,220,230,.18)'; g.fillRect(14, 42, w - 28, h - 60); g.fillStyle = '#c8242a'; g.fillRect(34, 84, 28, 84); g.fillStyle = '#111'; g.fillRect(42, 70, 12, 16); txt(g, 'FIRE', w / 2, 22, 22, '#fff', 'center', 800) }, .06);
  SG.vent = A.sign(128, 96, (g, w, h) => { g.fillStyle = '#9a9c9e'; g.fillRect(0, 0, w, h); for (let y = 8; y < h - 6; y += 9) { g.fillStyle = '#1a1b1c'; g.fillRect(8, y, w - 16, 4); g.fillStyle = '#c8cacc'; g.fillRect(8, y + 4, w - 16, 2) } grime(g, w, h, R, 20, .3) }, 0);
  SG.panel = A.sign(96, 128, (g, w, h) => { g.fillStyle = '#8f9396'; g.fillRect(0, 0, w, h); g.strokeStyle = '#4a4d50'; g.lineWidth = 3; g.strokeRect(5, 5, w - 10, h - 10); g.fillStyle = '#e8c21a'; g.fillRect(30, 20, 36, 26); txt(g, '!', 48, 34, 22, '#111', 'center', 800); g.fillStyle = '#2a2c2e'; g.fillRect(70, 60, 10, 18); grime(g, w, h, R, 14, .3) }, 0);
  SG.call = A.sign(64, 128, (g, w, h) => { g.fillStyle = '#a9adb1'; g.fillRect(0, 0, w, h); g.strokeStyle = '#5c6064'; g.lineWidth = 3; g.strokeRect(3, 3, w - 6, h - 6); g.fillStyle = '#16181b'; g.beginPath(); g.arc(w / 2, 46, 15, 0, 7); g.fill(); g.fillStyle = '#17489a'; g.fillRect(16, 84, 32, 30); txt(g, '↕', w / 2, 100, 24, '#fff', 'center') }, 0);
  const way = (lines, wpx) => A.sign(wpx || 640, 128, (g, w, h) => { g.fillStyle = '#101216'; g.fillRect(0, 0, w, h); g.fillStyle = AC; g.fillRect(0, 0, w, 10); lines.forEach((L, i) => { const y = 44 + i * 50; if (L[0] != null) arrow(g, 40, y, 34, L[0], '#f2f2f2'); txt(g, L[1], 76, y + 2, 34, '#f2f2f2', 'left', i ? 400 : 700) }) }, .55, .8);
  SG.wayUp = way([[-Math.PI / 2, 'Exit  ·  Street'], [-Math.PI / 2, 'Elevator']]); SG.waySurf = way([[0, 'Street level'], [0, V.street]]); SG.wayTrains = way([[Math.PI, 'Trains'], [Math.PI, V.way[1] || 'Platform']]);
  SG.wayWalk = way([[0, 'Underground walkway'], [0, 'Exit to street']]); SG.fares = way([[null, 'Fares'], [null, 'Collector on duty: NO']], 512);
  const shop = (name, sub, bg, fg, lit) => A.sign(640, 96, (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); txt(g, name, 28, h / 2 - (sub ? 10 : 0), 46, fg, 'left', 800); if (sub) txt(g, sub, 30, h - 20, 18, fg, 'left', 400); grime(g, w, h, R, 16, .2) }, lit, .7);
  SG.shops = [shop('KOVA COFFEE', 'espresso · pastry', '#20140c', '#f0c890', .7), shop('NORTHLIGHT PHARMACY', null, '#0c2a22', '#d8fff0', .5), shop('SIX NOODLE', 'hand pulled · open late', '#5a0c10', '#ffe9c0', .8), shop('TUCK SHOP', 'news · lotto · transit fares', '#10182a', '#e8ecff', .25),
    shop('DRY CLEAN + KEYS', null, '#e4e0d4', '#1a1a1a', .15), shop('VOLT MOBILE', 'repairs while you wait', '#1a0826', '#ff7ad8', .8), shop('HARBOUR GRILL', 'burgers · poutine', '#261a08', '#ffc23a', .6), shop('GREENHOUSE SALADS', null, '#0e2410', '#bff0a0', .3)];
  const ad = (bg0, bg1, big, small, fg) => A.sign(256, 448, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, bg0); gr.addColorStop(1, bg1); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.globalAlpha = .18; for (let i = 0; i < 9; i++) { g.fillStyle = '#fff'; g.beginPath(); g.arc(R() * w, R() * h, 20 + R() * 90, 0, 7); g.fill() } g.globalAlpha = 1;
    big.split('|').forEach((s, i) => txt(g, s, 20, 110 + i * 62, 56, fg, 'left', 800)); small.split('|').forEach((s, i) => txt(g, s, 22, h - 90 + i * 26, 20, fg, 'left', 400)); g.fillStyle = fg; g.fillRect(20, 40, 60, 8) }, 0, .75);
  SG.ads = [ad('#ff2a8a', '#3a0a5a', 'STAY|INSIDE', 'curfew 21:00|city of toronto notice', '#fff'), ad('#0a2a4a', '#06b0c0', 'HEAD|COUNT|TONIGHT', 'report to your line|bring your tag', '#f4ffff'), ad('#f0b020', '#b02a10', 'WARM|UP', 'shelter level B2|follow the lights', '#1a0a04'), ad('#101018', '#5a1a8a', 'FLOCK|WITH|US', 'homo techno|line 2 · line 4', '#ff9ae0'), ad('#e8e8ea', '#9aa0a8', 'COAL|ASH|BONE', 'ration schedule|week 51', '#16181c')];
  SG.map = A.sign(384, 256, (g, w, h) => { g.fillStyle = '#e6e4dc'; g.fillRect(0, 0, w, h); g.lineWidth = 7; g.lineCap = 'round'; [['#e8c21a', [[40, 200], [40, 70], [190, 70], [190, 200]]], ['#1f9a50', [[20, 150], [364, 150]]], ['#b0308a', [[190, 70], [350, 70]]], ['#2a7ad0', [[300, 30], [300, 230]]]].forEach(([c, p]) => { g.strokeStyle = c; g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.stroke(); g.fillStyle = '#fff'; p.forEach(q => { g.beginPath(); g.arc(q[0], q[1], 5, 0, 7); g.fill(); g.stroke() }) });
    txt(g, 'SYSTEM MAP', 16, 22, 20, '#222', 'left', 800); g.fillStyle = 'rgba(160,20,20,.85)'; g.font = '800 44px ' + FONT; g.save(); g.translate(60, 190); g.rotate(-.2); g.fillText('NO SERVICE', 0, 0); g.restore(); grime(g, w, h, R, 40, .25) }, .05, .75);
  SG.dest = A.sign(256, 48, (g, w, h) => { g.fillStyle = '#060606'; g.fillRect(0, 0, w, h); txt(g, V.dest, w / 2, h / 2 + 2, 34, '#ffa51e', 'center', 800) }, 1);
  SG.carNo = A.sign(96, 40, (g, w, h) => { g.fillStyle = '#c9ccd0'; g.fillRect(0, 0, w, h); txt(g, '5391', w / 2, h / 2 + 2, 28, '#16181b', 'center', 800) }, 0);
  SG.nameBig = A.sign(768, 128, (g, w, h) => { g.fillStyle = V.nameBg; g.fillRect(0, 0, w, h); txt(g, V.name.toUpperCase(), w / 2, h / 2 + 4, 92, V.nameFg, 'center', 800); grime(g, w, h, R, 40, .2) }, .03);
  SG.menu = [0, 1].map(i => A.sign(384, 160, (g, w, h) => { g.fillStyle = '#0b0d12'; g.fillRect(0, 0, w, h); txt(g, i ? 'COMBO  1  2  3' : 'TODAY', 14, 24, 26, '#ffd27a', 'left', 800); for (let r = 0; r < 5; r++) { g.fillStyle = r % 2 ? '#c8d0e0' : '#ffffff'; g.fillRect(14, 52 + r * 21, 150 + R() * 120, 8); g.fillStyle = '#ffd27a'; g.fillRect(w - 70, 52 + r * 21, 44, 8) } }, 0));
  SG.subway = A.sign(640, 110, (g, w, h) => { g.fillStyle = '#101216'; g.fillRect(0, 0, w, h); g.fillStyle = AC; g.fillRect(0, h - 12, w, 12); txt(g, 'SUBWAY', 28, h / 2 - 4, 64, '#f2f2f2', 'left', 800); txt(g, 'CLOSED', w - 28, h / 2 - 4, 40, '#ff3b30', 'right', 800) }, .5);

  SG.city = A.sign(640, 280, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#05060c'); gr.addColorStop(.7, '#141026'); gr.addColorStop(1, '#2a1430'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) { const bw = 24 + R() * 50, bh = 60 + R() * 190, x = R() * w; g.fillStyle = `rgb(${8 + R() * 10 | 0},${9 + R() * 10 | 0},${16 + R() * 14 | 0})`; g.fillRect(x, h - bh, bw, bh); for (let k = 0; k < bh * bw / 90; k++) { if (R() < .6) continue; g.fillStyle = ['#ffd9a0', '#9fd8ff', '#ff5ab8', '#fff2d0'][Math.floor(R() * 4)]; g.globalAlpha = .25 + R() * .6; g.fillRect(x + 3 + Math.floor(R() * (bw - 6) / 5) * 5, h - bh + 4 + Math.floor(R() * (bh - 8) / 7) * 7, 3, 4) } g.globalAlpha = 1 }
    for (let i = 0; i < 26; i++) { const c = ['255,80,180', '80,200,255', '255,170,70', '255,60,50'][Math.floor(R() * 4)], x = R() * w, y = h * (.55 + R() * .45), r = 6 + R() * 22, rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, `rgba(${c},.55)`); rg.addColorStop(1, `rgba(${c},0)`); g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2) } }, .85, .8);
  // ---------------- lights
  const real = (x, y, z, col, inten, dist, seg) => { if (REAL.length >= 8) return null; inten *= .5; const l = new T.PointLight(col, inten, dist, 1.6); l.position.set(x, y, z); root.add(l); REAL.push(l); if (seg) seg.real.push([l, inten]); return l };
  const COOL = V.fluorescent || [.78, .9, 1.0];
  const glowQuad = (x, y, z, s, col, k) => { for (const yaw of [0, Math.PI / 2]) B.quad('haze', x, y, z, s, s, yaw, HZ_GLOW, [col[0] * k, col[1] * k, col[2] * k]); B.quad('haze', x, y, z, s, s, 0, HZ_GLOW, [col[0] * k, col[1] * k, col[2] * k], -Math.PI / 2) };
  /* a run of fluorescent fixtures along x (or z with ax:'z').  Fixtures are grouped into tube-light segments of `seg` metres; mode(i) picks ok/flick/dying/dead per segment.
     Every tube is shootable: it pops, goes dark and takes its share of the light with it. */
  function tubeRow(s0, s1, y, c, opt) { opt = opt || {}; const ax = opt.ax || 'x', pitch = opt.pitch || 1.5, len = opt.len || 1.2, col = opt.col || COOL, P = (s, yy, cc) => ax === 'x' ? [s, yy, cc] : [cc, yy, s], segL = opt.seg || 16, nS0 = Math.max(1, Math.round((s1 - s0) / segL)), cuts = opt.cuts || Array.from({ length: nS0 + 1 }, (q, i) => i / nS0), nSeg = cuts.length - 1, out = [];
    for (let i = 0; i < nSeg; i++) { const a = s0 + (s1 - s0) * cuts[i], b = s0 + (s1 - s0) * cuts[i + 1], mode = opt.mode ? opt.mode(i) : 'ok', n = Math.max(1, Math.floor((b - a) / pitch));
      const S = rig.seg(P(a + .4, y - .05, c), P(b - .4, y - .05, c), col, opt.inten || 1.5, opt.range || 9, opt.box, mode, opt.fall); const mid = P((a + b) / 2, y, c); S.pos = v3(mid[0], mid[1], mid[2]); S.n = S.n0 = n; out.push(S);
      for (let j = 0; j < n; j++) { const m = a + (b - a) * (j + .5) / n, h = len / 2; let g, hb;
        if (opt.panel) { const w = opt.panel; g = ax === 'x' ? B.box('glow', m - h, y - .012, c - w / 2, m + h, y, c + w / 2, [col[0] * .95, col[1] * .95, col[2] * .95]) : B.box('glow', c - w / 2, y - .012, m - h, c + w / 2, y, m + h, [col[0] * .95, col[1] * .95, col[2] * .95]);
          hb = ax === 'x' ? bx3(m - h, y - .1, c - w / 2, m + h, y + .1, c + w / 2) : bx3(c - w / 2, y - .1, m - h, c + w / 2, y + .1, m + h) }
        else { const q0 = P(m - h, y + .0, c - .08), q1 = P(m + h, y + .07, c + .08); B.box('paint', q0[0], q0[1], q0[2], q1[0], q1[1], q1[2], 0xc9cdd2); const t0 = P(m - h + .03, y - .045, c - .025), t1 = P(m + h - .03, y, c + .025);
          g = B.box('glow', t0[0], t0[1], t0[2], t1[0], t1[1], t1[2], [col[0] * 2.1, col[1] * 2.1, col[2] * 2.1]); hb = bx3(q0[0], y - .1, q0[2], q1[0], y + .1, q1[2]) }
        S.glow.push(g); const pc = hb.getCenter(v3());
        reg({ kind: 'tube', box: hb, pos: pc, hit(p, nn, f) { if (g.dead) return; g.dead = true; rig.paint(g, .015); S.n--; S.alive = S.n / S.n0; sound('tube_pop', p, 1); sparks(pc, 16, { x: 0, y: -1, z: 0 }, [1.8, 2.2, 3], 3); spill(pc, { y: -.3 }, 9, [0xe8f0f8, 0xffffff, 0xcfd8e0], .012, .05, 1.4, true); this.dead = true } }) }
      if (mode !== 'dead' && mode !== 'dying' && opt.haze !== 0) { const hz = opt.haze || 1.7, k = (opt.hazeK || .05) * (mode === 'flick' ? .5 : 1), cc = [col[0] * k, col[1] * k, col[2] * k]; if (ax === 'x') B.quad('haze', (a + b) / 2, y - hz / 2, c, b - a, hz, 0, HZ_SHAFT, cc); else B.quad('haze', c, y - hz / 2, (a + b) / 2, b - a, hz, Math.PI / 2, HZ_SHAFT, cc);
        const d0 = P(a, y - 1.6, c - .7), d1 = P(b, y - .1, c + .7); dust(d0[0], d0[1], d0[2], d1[0], d1[1], d1[2], Math.round((b - a) * 1.6)) } }
    return out }

  // ---------------- shared set dressing
  const ACC = V.accent, RED = [2.2, .16, .1], BLUE = [.22, .45, 2.3];
  function bench(x, y, z, len) { B.box('steel', x - len / 2, y + .42, z - .22, x + len / 2, y + .47, z + .22, 0x8a8e94); B.box('steel', x - len / 2, y + .47, z + .17, x + len / 2, y + .86, z + .22, 0x8a8e94); for (const s of [-1, 1]) { B.box('steel', x + s * (len / 2 - .15) - .03, y, z - .2, x + s * (len / 2 - .15) + .03, y + .42, z + .2, 0x5a5e64) } }
  function cctv(x, y, z, yaw) { B.box('paint', x - .03, y - .22, z - .03, x + .03, y, z + .03, 0xd0d2d4); const dx = Math.sin(yaw), dz = Math.cos(yaw); B.box('paint', x - .07 + dx * .1, y - .34, z - .07 + dz * .1, x + .07 + dx * .1, y - .22, z + .07 + dz * .1, 0xe0e2e4); B.box('glow', x + dx * .18 - .015, y - .3, z + dz * .18 - .015, x + dx * .18 + .015, y - .27, z + dz * .18 + .015, [1.8, .1, .08]) }
  function emergency(x, y, z, box, mode, noLight) { B.box('paint', x - .1, y - .06, z - .1, x + .1, y, z + .1, 0x2a2c2e); const g = B.box('glow', x - .07, y - .15, z - .07, x + .07, y - .06, z + .07, [RED[0] * 1.2, RED[1], RED[2]]); glowQuad(x, y - .12, z, 1.0, RED, .22); if (noLight) return null; const s = rig.seg([x, y - .2, z], [x + .01, y - .2, z], RED, .9, 8, box, mode || 'pulse', .4); s.glow.push(g); s.pos = v3(x, y, z); return s }
  function litter(x0, z0, x1, z1, y, n) { for (let i = 0; i < n; i++) { const x = lerp(x0, x1, R()), z = lerp(z0, z1, R()), s = .05 + R() * .12, a = R() * 3; B.add('prop', GBOX, new T.Matrix4().compose(v3(x, y + .012, z), new T.Quaternion().setFromEuler(new T.Euler(0, a, 0)), v3(s * 1.6, .012 + R() * .03, s)), [0xb8b4a8, 0x6a5a40, 0x8a2a2a, 0x3a4a6a, 0xd8d8d0][Math.floor(R() * 5)], null, W0) } }
  function snowPile(x0, z0, x1, z1, y, h, n) { for (let i = 0; i < n; i++) { const x = lerp(x0, x1, R()), z = lerp(z0, z1, R()), r = .3 + R() * .7, hh = h * (.3 + R() * .7); B.add('snow', new T.SphereGeometry(1, 8, 5, 0, 6.283, 0, 1.5708), new T.Matrix4().compose(v3(x, y - .01, z), new T.Quaternion(), v3(r, hh, r * (.7 + R() * .6))), 0xffffff) } }
  function posterFrame(x, y, z, yaw, uv, w, h) { const dx = Math.sin(yaw), dz = Math.cos(yaw); B.quad('prop', x + dx * .012, y, z + dz * .012, w + .12, h + .12, yaw, W0, 0x1c1e22); B.quad('prop', x + dx * .02, y, z + dz * .02, w, h, yaw, uv, 0x9a9a9a) }
  const SCREENS = [];   // glitching ad panels: [x,y,z,yaw,w,h,uv,aliveProbability]
  function screen(x, y, z, yaw, w, h, uv, alive) { const dx = Math.sin(yaw), dz = Math.cos(yaw); B.quad('prop', x + dx * .02, y, z + dz * .02, w + .14, h + .14, yaw, W0, 0x0c0d10); SCREENS.push([x + dx * .035, y, z + dz * .035, yaw, w, h, uv, alive == null ? .8 : alive]);
    reg({ kind: 'screen', box: new T.Box3().setFromCenterAndSize(v3(x, y, z), v3(Math.abs(dz) * w + .2, h, Math.abs(dx) * w + .2)), pos: v3(x, y, z), hit(p, nn) { sparks(p, 12, nn, [1.6, 1.2, 3]); sound('screen_zap', p, .9); spill(p, nn || {}, 4, [0x1a1c22, 0x9fc4cc], .02, .05, 1.5, true) } }) }

  // ---------------- PLATFORM (bayview, line2)
  function platform(P) { const L = P.L, W = P.W, H = P.H, CY = 1 + H, wc = P.wallCol, pbox = [-L - 1, -1, -5, L + 1, CY + .5, W + .2];
    vfill(-L, 0, 0, L - 1, 0, W - 1, VT.BRICK, 0xffffff);
    vfill(-L, 0, -5, L - 1, H, -5, P.old ? VT.BRICK : VT.CONC, P.old ? wc : 0xb4b6b8); vfill(-L, 1, W, L - 1, H, W, VT.BRICK, wc);
    for (const x of [-L - 1, L]) vfill(x, 0, -5, x, H, W, VT.BRICK, wc);
    vfill(-L - 1, H + 1, -5, L, H + 1, W, VT.CONC, 0x6a6c70);
    for (const s of [-1, 1]) { const xa = s > 0 ? L : -L - 1, t0 = s > 0 ? L + 1 : -63, t1 = s > 0 ? 62 : -L - 2, xc = s > 0 ? 63 : -64; vcarve(xa, 0, -4, xa, 3, -1);
      vfill(t0, 0, -5, t1, 3, -5, VT.CONC, 0x55585c); vfill(t0, 0, 0, t1, 3, 0, VT.CONC, 0x55585c); vfill(t0, 4, -5, t1, 4, 0, VT.CONC, 0x45484c); vfill(xc, 0, -5, xc, 4, 0, VT.CONC, 0x18191b);
      OUT.enemySpawns.push({ x: s * (L + 8), y: 0, z: -2 }, { x: s * (L + 20), y: 0, z: -2 });
      // tunnel: blue marker lights receding, a red signal, a faint work light deep inside
      for (let i = 0; i < 3; i++) { const x = s * (L + 5 + i * 9); B.box('glow', x - .04, 2.3, -.12, x + .04, 2.38, -.06, [BLUE[0], BLUE[1], BLUE[2] * 1.3]); glowQuad(x, 2.34, -.2, .7, BLUE, .5) }
      B.box('paint', s * (L + 1.4) - .08, 2.2, -3.95, s * (L + 1.4) + .08, 2.75, -3.8, 0x101112); B.box('glow', s * (L + 1.4) - .05, 2.55, -3.8, s * (L + 1.4) + .05, 2.65, -3.78, [2.6, .12, .08]); glowQuad(s * (L + 1.4), 2.6, -3.7, .8, RED, .45);
      rig.seg([s * (L + 3), 2.3, -.5], [s * (L + 24), 2.3, -.5], BLUE, .55, 6, [Math.min(s * L, s * 63), -1, -5, Math.max(s * L, s * 63), 5, 0.01], 'ok', .5);
    }
    if (P.bands) for (const e of VX.values()) if (e[3] === VT.BRICK && e[1] >= 1) for (const [y, c] of P.bands) if (e[1] === y) e[4] = c;
    OUT.navBoxes.push({ x0: -L, z0: 0, x1: L, z1: W, y: 1, name: 'platform' }, { x0: -63, z0: -4, x1: 63, z1: 0, y: 0, name: 'track' });
    // track bed, ties, running rails, third rail
    B.box('conc', -63, -.4, -4, 63, 0, 0, 0x6a655c); B.box('conc', -63, 0, -2.2, 63, .03, -1.4, 0x3a3834);
    for (let x = -62.6; x < 63; x += .68) B.box('conc', x - .12, 0, -3.05, x + .12, .13, -.55, 0x4a4238);
    for (const z of [-1.8 - .7175, -1.8 + .7175]) { B.box('steel', -63, .13, z - .06, 63, .16, z + .06, 0x55504a); B.box('steel', -63, .16, z - .012, 63, .27, z + .012, 0x5a5550); B.box('steel', -63, .27, z - .036, 63, .31, z + .036, 0xb8bcc2) }
    B.box('steel', -63, .3, -3.62, 63, .38, -3.52, 0x8a8478); B.box('paint', -63, .44, -3.74, 63, .47, -3.44, 0x8a7a4a); for (let x = -62; x < 63; x += 3) { B.box('steel', x - .04, 0, -3.72, x + .04, .44, -3.66, 0x4a4a4a); B.box('paint', x - .08, .12, -3.64, x + .08, .3, -3.5, 0x6a3a2a) }
    for (const y of [.55, .68, .81]) B.cyl('paint', -63, y, -3.92, 63, y, -3.92, .028, 0x1a1a1c, 5);
    litter(-L, -3.8, L, -.3, .0, 26);
    // pit haze
    P.steam = [[-63, 63, .32, -4, 0], [-63, 63, .62, -4, 0], [-63, 63, .95, -4.0, -.4]];
    drip(-L + 9.3, CY - .3, -2.6, CY - .3); drip(L - 14.2, CY - .3, -1.1, CY - .3); drip(-3.4, CY - .45, 3.3, CY - 1.45); drip(L - 4.5, CY - .45, 6.2, CY - 1.45);
    // platform edge
    B.box('yellow', -L, 1, 0, L, 1.014, .62, 0xffffff); B.box('paint', -L, .78, -.03, L, 1.0, 0, 0x2a2a2c); B.box('conc', -L, .0, -.02, L, .78, .0, 0x3a3a3a);
    // far wall
    if (!P.old) { B.box('paint', -L, 2.86, -4, L, 3.04, -3.985, 0x0a0a0c); B.box('glow', -L, 3.04, -4, L, 3.15, -3.975, [ACC[0] * .62, ACC[1] * .62, ACC[2] * .62]); B.box('paint', -L, 3.15, -4, L, 3.2, -3.985, 0x0a0a0c);
      rig.seg([-L + 1, 3.1, -3.7], [L - 1, 3.1, -3.7], ACC, .3, 3.4, pbox, 'ok', .9);
      for (let x = -L + 9; x < L; x += 16.5) { B.quad('prop', x, 2.15, -3.985, 1.55, .42, 0, SG.plate); B.box('glow', x + 6 - .03, 1.62, -4, x + 6.03, 1.68, -3.97, [2.4, .9, .1]) }
      for (let x = -L + 3; x < L; x += 22) B.quad('prop', x, 1.55, -3.985, .3, .4, 0, SG.danger) }
    else { for (let x = -L + 8; x < L - 3; x += 13) { B.quad('prop', x, 2.75, -3.985, 3.2, .53, 0, SG.nameBig); posterFrame(x + 6.5, 2.35, -4, 0, SG.ads[Math.floor(R() * SG.ads.length)], 1.25, 2.1) }
      B.box('paint', -L, 1.0, -4, L, 1.12, -3.98, 0x151515) }
    // ceiling and lighting
    const modeA = i => P.modes[i % P.modes.length];
    if (!P.old) { B.box('paint', -L, 3.5, .3, L, 4.12, .42, 0x15171b); B.box('glow', -L, 4.12, .285, L, 4.19, .435, [ACC[0] * .6, ACC[1] * .6, ACC[2] * .6]); for (let x = -L + 2; x < L; x += 4) B.box('paint', x - .03, 4.19, .33, x + .03, CY, .39, 0xcfd2d6);
      for (let x = -L + 7; x < L - 4; x += 13.6) { B.quad('prop', x, 3.8, .424, 6.6, .5, 0, SG.band); B.quad('prop', x, 3.8, .296, 6.6, .5, Math.PI, SG.band2) }
      P.rows = tubeRow(-L + .5, L - .5, 4.32, .98, { cuts: P.cuts, mode: modeA, inten: 1.2, range: 10, box: [-L - 1, -1, -1.3, L + 1, CY + .5, W + .2], hazeK: .035 });
      tubeRow(-L + 3, L - 3, 4.34, 5.6, { seg: 31, pitch: 5.2, mode: i => P.modes2[i % P.modes2.length], inten: .8, range: 8, box: pbox, haze: 1.4, hazeK: .02 });
      for (let px = -L; px < L; px += 4) { const gone = R() < .07; for (let z = 1.42; z < W - .12; z += .135) { if (gone && R() < .8) continue; if ((z > 5.45 && z < 5.75)) continue; B.box('steel', px + .02, 4.36, z, px + 3.98, 4.47, z + .05, 0xa9adb3) } B.box('paint', px - .03, 4.47, 1.4, px + .03, 4.52, W - .1, 0x18191b) }
      B.box('paint', -L, 4.82, 1.3, L, 4.84, W, 0x050506) }
    else { for (let x = -L + 1.5; x < L; x += 3) B.box('conc', x - .22, CY - .5, -4, x + .22, CY, W, 0x8a8c8e, [.75, 1]);
      P.rows = tubeRow(-L + .5, L - .5, CY - .56, 1.3, { cuts: P.cuts, pitch: 3, len: 2.4, mode: modeA, inten: 1.55, range: 10, box: pbox, hazeK: .06 });
      tubeRow(-L + 2, L - 2, CY - .56, W - 2.8, { seg: 32, pitch: 3, len: 2.4, mode: i => P.modes2[i % P.modes2.length], inten: 1.2, range: 9, box: pbox, hazeK: .04 });
      for (const z of [2.9, 3.05, W - 1.2]) B.cyl('paint', -L, CY - .58, z, L, CY - .58, z, .03, 0x7a7c80, 5);
      for (let x = -30; x <= 30; x += 6) { vfill(x, 1, 2, x, H, 2, VT.METAL, 0xa01616); B.box('metal', x - .09, 1, 1.91, x + 1.09, 1.25, 3.09, 0x7a1010); B.box('metal', x - .09, CY - .75, 1.91, x + 1.09, CY - .5, 3.09, 0x7a1010);
        for (const yy of [1.4, 2.4, 3.4, 4.3]) for (const q of [.15, .85]) { B.box('metal', x + q - .03, yy, 1.975, x + q + .03, yy + .06, 3.025, 0x8a1212); B.box('metal', x - .025, yy, 2 + q - .03, x + 1.025, yy + .06, 2 + q + .03, 0x8a1212) }
        if ((x / 6) % 2 === 0) B.quad('prop', x + .5, 2.6, 3.004, .26, .4, 0, SG.num[Math.abs(x / 6) % 6]) } }
    // red emergency fittings + accent
    P.emerg.forEach(([x, z], i) => emergency(x, CY - .02, z, pbox, 'pulse', i > 0));
    // back wall dressing
    B.box('paint', -L, 1, W - .02, L, 1.12, W, 0x151515);
    if (!P.old) { let n = 0; for (let x = -L + 5.5; x < L; x += 11.5) { if (x > P.skip[0] && x < P.skip[1]) continue; B.box('stain', x - .55, 1, W - .2, x + .55, 4.3, W, 0xa4a8ae, [.6, 1], W0); B.quad('prop', x, 2.55, W - .204, .26, .4, Math.PI, SG.num[n++ % 6]) }
      for (const [x, z] of P.cols) { vfill(x, 1, z, x, H, z, VT.METAL, 0xb0b4ba); B.quad('prop', x + 1.004, 2.5, z + .5, .3, .46, Math.PI / 2, SG.num[2]); B.quad('prop', x - .004, 2.5, z + .5, .3, .46, -Math.PI / 2, SG.num[2]); B.box('paint', x - .02, 1, z - .02, x + 1.02, 1.1, z + 1.02, 0x1a1a1c) } }
    P.posters.forEach(x => { if (R() < .5) posterFrame(x, 2.5, W, Math.PI, SG.map, 1.8, 1.2); else posterFrame(x, 2.45, W, Math.PI, SG.ads[Math.floor(R() * SG.ads.length)], 1.15, 2.0) });
    P.benches.forEach(x => bench(x, 1, W - .45, 2.2)); P.bins.forEach(([x, z]) => addKnock('bin', x, 1, z, R() * 6)); P.vends.forEach(x => addKnock('vend', x, 1, W - .45, Math.PI));
    P.hangs.forEach(([x, z, uv]) => addHang(x, CY - (P.old ? .5 : .16), z, Math.PI / 2, 2.4, .48, P.old ? .5 : .55, SG[uv], { zone: 'platform', floor: 1, uvBack: SG.wayTrains }));
    const rl = P.rows; real(-L * .5, 3.9, 3.6, 0xc4dcff, 1.0, 20, rl[0]); real(L * .5, 3.9, 3.6, 0xc4dcff, 1.0, 20, rl[rl.length - 1]);
    cctv(-L + 1.5, CY - (P.old ? .5 : .5), 4.5, Math.PI / 2); cctv(L - 1.5, CY - .5, 4.5, -Math.PI / 2); cctv(P.skip[0] - 1, CY - .5, W - .6, Math.PI);
    litter(-L, .8, L, W - .3, 1, 34);
    // end walls: service door, window to a dark control room, extinguisher cabinets under blue lamps, steel cabinet, vents, conduit
    for (const sx of [-1, 1]) { const xf = sx < 0 ? -L : L, nx = -sx, yw = nx > 0 ? Math.PI / 2 : -Math.PI / 2, off = d => xf + nx * d, xw = sx < 0 ? -L - 1 : L;
      const wb = (k, d0, y0, z0, d1, y1, z1, c, g, uv) => B.box(k, off(d0), y0, z0, off(d1), y1, z1, c, g, uv);
      vcarve(xw, 1, 1, xw, 2, 1); vfill(xw + sx, 1, 1, xw + sx, 2, 1, VT.CONC, 0x1c1c1e);
      addDoor(xf + nx * .03, 1, 2, Math.PI / 2, 1, 2, 0x2b2f34, { uv: SG.danger, sw: .22, sh: .3 }); wb('paint', 0, 1, .93, .05, 3.08, 1.0, 0x1a1c1f); wb('paint', 0, 1, 2.0, .05, 3.08, 2.07, 0x1a1c1f); wb('paint', 0, 3.0, .93, .05, 3.08, 2.07, 0x1a1c1f);
      B.quad('prop', off(.012), 1.62, .5, .28, .38, yw, SG.danger);
      for (const z of [2.75, 6.45]) { wb('prop', 0, 1.72, z - .18, .13, 2.48, z + .18, 0x9a1418, null, W0); B.quad('prop', off(.134), 2.1, z, .34, .74, yw, SG.fire); wb('paint', 0, 2.72, z - .05, .06, 2.82, z + .05, 0x202226); wb('glow', .06, 2.73, z - .04, .11, 2.81, z + .04, [BLUE[0] * 1.2, BLUE[1] * 1.3, BLUE[2] * 1.3]); glowQuad(off(.14), 2.77, z, 1.15, BLUE, .55) }
      rig.seg([off(.5), 2.77, 2.75], [off(.5), 2.77, 6.45], BLUE, 1.25, 4.6, pbox, 'buzz', .8);
      wb('stain', 0, 1.2, 3.28, .16, 2.5, 3.6, 0x9da1a6, [.7, 1], W0); wb('stain', 0, 2.1, 3.7, .06, 2.4, 3.86, 0x5a5e62, null, W0);
      wb('paint', 0, 1.95, 3.98, .06, 3.15, 4.05, 0x16181a); wb('paint', 0, 1.95, 5.6, .06, 3.15, 5.67, 0x16181a); wb('paint', 0, 3.1, 3.98, .06, 3.17, 5.67, 0x16181a); wb('paint', 0, 1.93, 3.98, .08, 2.0, 5.67, 0x16181a); wb('paint', .0, 2.0, 4.8, .05, 3.1, 4.86, 0x16181a);
      B.quad('prop', off(.008), 2.55, 4.83, 1.6, 1.12, yw, W0, 0x020304); addGlass(off(.03), 2.0, 4.05, off(.042), 3.1, 5.6);
      B.quad('prop', off(.01), 3.75, 6.3, .75, .52, yw, SG.vent); B.quad('prop', off(.01), 3.7, 2.4, .36, .48, yw, SG.panel);
      B.cyl('paint', off(.05), CY, 3.44, off(.05), 2.5, 3.44, .022, 0x9a9da0, 5); B.cyl('paint', off(.05), CY, 3.52, off(.05), 2.5, 3.52, .022, 0x9a9da0, 5); B.cyl('paint', off(.05), 4.25, 0.3, off(.05), 4.25, W - .1, .03, 0x8a8d90, 5);
      wb('paint', 0, 3.4, 7.1, .16, 3.66, 7.4, 0xd0d2d4); wb('paint', 0, 1, 0, .02, 1.12, W, 0x151515);
      wb('paint', 0, 0, -4, .25, 4.0, -3.9, 0x08080a); wb('paint', 0, 3.9, -4, .25, 4.0, 0, 0x08080a); wb('paint', 0, 0, -.1, .25, 4.0, 0, 0x08080a);
    }
  }

  // ---------------- STAIRS / ESCALATORS.  Voxel steps are 1 m blocks every 2 m of run; the visible flight is a true 1:2 stair above them.
  // level.camLift(x,y,z) returns how far the visible tread is above the voxel step so the game can lift the camera smoothly.
  const LIFTS = [];
  function shear(k, ax, aA, aB, sA, yA, sB, yB, h0, h1, col) { const g = GBOX.clone().toNonIndexed(), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) + .5, v = p.getY(i) + .5, w = p.getZ(i) + .5, s = lerp(sA, sB, w), y = lerp(yA, yB, w) + lerp(h0, h1, v);
      if (ax === 'z') p.setXYZ(i, lerp(aA, aB, u), y, s); else p.setXYZ(i, s, y, lerp(aB, aA, u)) } g.computeVertexNormals(); return B.add(k, g, new T.Matrix4(), col) }
  function stairs(S) { const ax = S.ax || 'z', N = S.rise, run = N * 2, P3 = (a, y, s) => ax === 'z' ? [a, y, s] : [s, y, a];
    const bm = (k, a0, y0, s0, a1, y1, s1, c, g) => ax === 'z' ? B.box(k, a0, y0, s0, a1, y1, s1, c, g) : B.box(k, s0, y0, a0, s1, y1, a1, c, g);
    for (let s = 0; s < run; s++) { const j = Math.floor(s / 2); if (j > 0) { if (ax === 'z') vfill(S.a0, S.y0, S.s0 + s, S.a1 - 1, S.y0 + j - 1, S.s0 + s, VT.CONC, 0x77797c); else vfill(S.s0 + s, S.y0, S.a0, S.s0 + s, S.y0 + j - 1, S.a1 - 1, VT.CONC, 0x77797c) } }
    LIFTS.push({ ax, a0: S.a0, a1: S.a1, s0: S.s0, s1: S.s0 + run, y0: S.y0 });
    const isEsc = a => (S.esc || []).some(e => a >= e[0] && a < e[1]), flights = [[S.a0, S.a1, false]];
    (S.esc || []).forEach(e => { const f = flights.pop(); if (e[0] > f[0]) flights.push([f[0], e[0], false]); flights.push([e[0], e[1], true]); if (e[1] < f[1]) flights.push([e[1], f[1], false]) });
    const yAt = s => S.y0 + (s - S.s0) / 2, sE = S.s0 + run, rail = (a, hh, c, r) => { const p = P3(a, yAt(S.s0) + hh, S.s0), q = P3(a, yAt(sE) + hh, sE); B.cyl('steel', p[0], p[1], p[2], q[0], q[1], q[2], r || .024, c || 0xc4c8cc, 6); const p2 = P3(a, yAt(S.s0) + hh, S.s0 - .35), q2 = P3(a, yAt(sE) + hh, sE + .35); B.cyl('steel', p2[0], p2[1], p2[2], p[0], p[1], p[2], r || .024, c || 0xc4c8cc, 6); B.cyl('steel', q[0], q[1], q[2], q2[0], q2[1], q2[2], r || .024, c || 0xc4c8cc, 6) };
    for (const [a0, a1, esc] of flights) { const ia = esc ? .14 : 0;
      for (let i = 0; i < N * 6; i++) { const s = S.s0 + i / 3, top = S.y0 + (i + 1) / 6; bm(esc ? 'steel' : 'conc', a0 + ia, top - .5, s, a1 - ia, top, s + 1 / 3 + .01, esc ? 0x34373c : 0x8d8f92, [.55, 1]); bm('paint', a0 + ia, top, s, a1 - ia, top + .004, s + (esc ? .03 : .05), esc ? 0xc8a820 : 0x35373a) }
      if (esc) { for (const a of [a0, a1 - .14]) { shear('stain', ax, a, a + .14, S.s0 - .9, S.y0, sE + .9, S.y0 + N, .0, .92, 0x9da1a6); shear('paint', ax, a - .01, a + .15, S.s0 - .9, S.y0, sE + .9, S.y0 + N, .92, 1.0, 0x0c0c0e) }
        bm('steel', a0 + .14, S.y0 - .0, S.s0 - 1.1, a1 - .14, S.y0 + .012, S.s0, 0x70747a); bm('steel', a0 + .14, S.y0 + N, sE, a1 - .14, S.y0 + N + .012, sE + 1.1, 0x70747a) }
      else { rail(a0 + .09, .95); rail(a1 - .09, .95); if (a1 - a0 > 3.2) { const m = (a0 + a1) / 2; rail(m, .95); rail(m, .5, 0x8c9096, .016); for (let s = S.s0 + .1; s < sE; s += 1.9) { const p = P3(m, yAt(s), s); B.cyl('steel', p[0], p[1], p[2], p[0], p[1] + .95, p[2], .022, 0xb4b8bc, 6) } }
        for (const a of [a0 + .09, a1 - .09]) for (let s = S.s0 + .3; s < sE; s += 2.4) { const p = P3(a, yAt(s) + .95, s), q = P3(a + (a < (a0 + a1) / 2 ? -.09 : .09), yAt(s) + .86, s); B.cyl('steel', p[0], p[1], p[2], q[0], q[1], q[2], .012, 0x9a9da0, 5) } } }
    if (S.snow) for (let i = 0; i < S.snow; i++) { const s = S.s0 + run * (.35 + R() * .65), a = lerp(S.a0 + .2, S.a1 - .6, R()), ti = Math.floor((s - S.s0) * 3), top = S.y0 + (ti + 1) / 6; bm('snow', a, top, S.s0 + ti / 3 + .06, a + .25 + R() * .7, top + .015 + R() * .03, S.s0 + ti / 3 + .3, 0xffffff) }
  }
  const camLift = (x, y, z) => { for (const l of LIFTS) { const a = l.ax === 'z' ? x : z, s = l.ax === 'z' ? z : x; if (a >= l.a0 && a < l.a1 && s >= l.s0 && s < l.s1) { const d = l.y0 + (s - l.s0) / 2 - y; if (d > -.2 && d < 1.2) return clamp(d, 0, 1) } } return 0 };

  // ---------------- ELEVATOR.  Stainless front, sliding doors, call button you press by shooting it or bumping into it.
  function elevator(xc, y, zf, dz, working, box) { const yw = dz > 0 ? 0 : Math.PI, Z = d => zf + dz * d, zb = (k, x0, y0, d0, x1, y1, d1, c, g, uv) => B.box(k, x0, y0, Z(d0), x1, y1, Z(d1), c, g, uv);
    zb('stain', xc - 2.05, y, .07, xc - 1.0, y + 2.5, .11, 0xa8acb2, [.65, 1], W0); zb('stain', xc + 1.0, y, .07, xc + 2.05, y + 2.5, .11, 0xa8acb2, [.65, 1], W0); zb('stain', xc - 2.05, y + 2.1, .07, xc + 2.05, y + 2.5, .12, 0xa8acb2, null, W0);
    zb('stain', xc - 2.05, y, 0, xc - 2.0, y + 2.5, .11, 0x8c9096, null, W0); zb('stain', xc + 2.0, y, 0, xc + 2.05, y + 2.5, .11, 0x8c9096, null, W0);
    zb('prop', xc - 2.05, y + 2.5, 0, xc + 2.05, y + 3.0, .1, 0x101216, null, W0); B.quad('prop', xc - .75, y + 2.75, Z(.104), 2.3, .45, yw, SG.elev);
    zb('paint', xc - 2.05, y + 3.0, 0, xc + 2.05, y + 3.9, .06, 0x15181b); zb('glass', xc - .9, y + 3.08, .06, xc + .9, y + 3.8, .07, 0xffffff);
    const lamp = new T.Mesh(new T.PlaneGeometry(.1, .1), M.glow.clone()); lamp.material.vertexColors = false; lamp.material.color.setRGB(.1, .1, .1); lamp.position.set(xc + 1.4, y + 1.2 + .1, Z(.116)); lamp.rotation.y = yw; root.add(lamp);
    B.quad('stain', xc + 1.4, y + 1.2, Z(.112), .16, .32, yw, SG.call); const bp = v3(xc + 1.4, y + 1.2, Z(.11));
    const leaf = s => { const m = part(b => { b.box('p', 0, 0, -.02, 1.0, 2.1, .02, 0xb2b6bc, [.7, 1], W0); b.box('p', .28, .95, -.026, .72, 1.85, .026, 0x080c0f, null, W0) }, M.stain); m.position.set(s < 0 ? xc - 1 : xc, y, Z(.035)); root.add(m); return m }, lf = [leaf(-1), leaf(1)];
    let seg = null; if (working) { const C = d => zf - dz * d, cb = (k, x0, y0, d0, x1, y1, d1, c, g, uv) => B.box(k, x0, y0, C(d0), x1, y1, C(d1), c, g, uv);
      vcarve(xc - 1, y, Math.floor(Math.min(zf, C(1.99))), xc, y + 1, Math.floor(Math.max(zf - .01, C(1.99))));
      cb('stain', xc - 1, y, 1.94, xc + 1, y + 2, 1.98, 0x7c8086, [.6, 1], W0); cb('stain', xc - 1, y, 0, xc - .97, y + 2, 1.98, 0x7c8086, [.6, 1], W0); cb('stain', xc + .97, y, 0, xc + 1, y + 2, 1.98, 0x7c8086, [.6, 1], W0); cb('paint', xc - 1, y, 0, xc + 1, y + .01, 1.98, 0x202224); cb('paint', xc - 1, y + 1.985, 0, xc + 1, y + 2, 1.98, 0x2a2c2e);
      const gg = cb('glow', xc - .6, y + 1.975, .5, xc + .6, y + 1.985, 1.5, [1.5, 1.7, 1.9]); B.cyl('steel', xc - .9, y + .95, C(1.9), xc + .9, y + .95, C(1.9), .02, 0xc4c8cc, 6);
      seg = rig.seg([xc - .4, y + 1.9, C(1)], [xc + .4, y + 1.9, C(1)], COOL, 1.6, 5.5, box, 'dead', .5); seg.glow.push(gg); seg.pos = v3(xc, y + 1.9, C(1)) }
    let st = 'idle', tm = 0, open = 0, k = 0; const press = p => { if (st !== 'idle') return; st = 'called'; tm = 0; lamp.material.color.setRGB(2.4, 1.5, .3); sound('button_click', bp, 1) };
    reg({ kind: 'button', box: new T.Box3().setFromCenterAndSize(bp, v3(.3, .45, .3)), pos: bp, hit(p, nn) { press(p); sparks(p, 2, nn) },
      update(dt, t, actors) { if (st === 'idle') { if (near(actors, bp.x, y, Z(.45), .42)) press(bp); return } tm += dt;
        if (st === 'called' && tm > (working ? 1.7 : 1.2)) { if (working) { st = 'opening'; tm = 0; seg.mode = () => k; sound('elevator_ding', bp, 1); sound('elevator_door', bp, .8) } else { st = 'idle'; lamp.material.color.setRGB(.1, .1, .1); sound('elevator_dead', bp, .8) } }
        else if (st === 'opening') { open = Math.min(1, tm / 1.3); k = 1; if (open >= 1) { st = 'open'; tm = 0; lamp.material.color.setRGB(.1, .1, .1) } }
        else if (st === 'open' && tm > 7) { st = 'closing'; tm = 0; sound('elevator_door', bp, .8) }
        else if (st === 'closing') { open = Math.max(0, 1 - tm / 1.3); if (open <= 0) { st = 'idle'; k = 0; sound('elevator_thud', bp, .6) } }
        const e = open * open * (3 - 2 * open); lf[0].position.x = xc - 1 - e * .93; lf[1].position.x = xc + e * .93 } });
    reg({ kind: 'elevdoor', box: bx3(xc - 2.05, y, Z(0), xc + 2.05, y + 2.5, Z(.14)), pos: v3(xc, y + 1.2, zf), hit(p, nn) { if (st !== 'idle' && open > .6) return; sound('metal_ping', p, .8); sparks(p, 5, nn) } });
    B.quad('prop', xc - 2.45, y + 1.5, Z(.012), .3, .5, yw, SG.elevS);
  }

  // ---------------- CONCOURSE: stair slot up from the lower level, mezzanine with fare line, walkway corridor, stairs to the street
  function concourse(G) { const wc = G.wallCol, y = 6, mid = (G.sx0 + G.sx1) / 2, mbox = [G.mx0 - 1.2, 5.5, 7.8, G.mx1 + 1.2, 9.6, G.mz1 + 1.2], sbox = [G.sx0 - 1.2, .4, 7.5, G.sx1 + 1.2, 9.6, 20.5];
    vfill(G.mx0, 5, 9, G.mx1 - 1, 5, G.mz1 - 1, VT.BRICK, 0xffffff); vfill(G.mx0 - 1, 9, 8, G.mx1, 9, G.mz1, VT.CONC, 0x6a6c70);
    vfill(G.mx0 - 1, 6, 8, G.mx1, 8, 8, VT.BRICK, wc); vfill(G.mx0 - 1, 6, G.mz1, G.mx1, 8, G.mz1, VT.BRICK, wc); vfill(G.mx0 - 1, 6, 9, G.mx0 - 1, 8, G.mz1 - 1, VT.BRICK, wc); vfill(G.mx1, 6, 9, G.mx1, 8, G.mz1 - 1, VT.BRICK, wc);
    vcarve(G.sx0, 5, 9, G.sx1 - 1, 5, 18); vcarve(G.sx0, 1, 8, G.sx1 - 1, 4, 8); vfill(G.sx0, 0, 8, G.sx1 - 1, 0, 18, VT.BRICK, 0xffffff);
    vfill(G.sx0 - 1, 1, 9, G.sx0 - 1, 6, 18, VT.BRICK, wc); vfill(G.sx1, 1, 9, G.sx1, 6, 18, VT.BRICK, wc); vfill(G.sx0, 1, 19, G.sx1 - 1, 4, 19, VT.CONC, 0x5a5c60);
    vfill(G.sx0 - 2, 0, 9, G.sx0 - 2, 4, 9, VT.CONC, 0x333333); // seal behind the wall return
    stairs({ a0: G.sx0, a1: G.sx1, s0: 9, y0: 1, rise: 5, esc: G.esc, snow: G.stairSnow });
    OUT.navBoxes.push({ x0: G.sx0, z0: 9, x1: G.sx1, z1: 19, y: 1, y1: 6, name: 'stairs' }, { x0: G.mx0, z0: 19, x1: G.mx1, z1: G.mz1, y: 6, name: 'mezzanine' });
    OUT.enemySpawns.push({ x: mid, y: 6, z: 20.5 });
    // parapet glass over the stair well
    for (const px of [G.sx0 - .5, G.sx1 + .5]) { for (let i = 0; i < 4; i++) { const z0 = 9.1 + i * 2.46; addGlass(px - .012, 7.02, z0, px + .012, 7.72, z0 + 2.36); B.box('stain', px - .03, 7, z0 - .1, px + .03, 7.78, z0, 0xa8acb2, null, W0) } B.cyl('steel', px, 7.78, 9, px, 7.78, 19, .028, 0xc4c8cc, 6); B.box('stain', px - .5, 7, 9, px + .5, 7.02, 19, 0x8c9096, null, W0) }
    // ceiling + light
    B.box('ceil', G.mx0, 8.72, 9, G.mx1, 8.76, G.mz1, 0xb9bcc0);
    const md = i => G.mezzModes[i % G.mezzModes.length];
    tubeRow(9.6, 18.6, 8.712, mid, { ax: 'z', seg: 9, pitch: 2.4, panel: .6, mode: () => G.stairMode, inten: 2.5, range: 12, box: sbox, fall: .32, haze: 2.4, hazeK: .05 });
    const r1 = tubeRow(G.mx0 + 1, G.mx1 - 1, 8.712, 21.3, { seg: 40, pitch: 2.4, panel: .6, mode: md, inten: 1.4, range: 9, box: mbox, haze: 1.5, hazeK: .035 });
    tubeRow(G.mx0 + 1, G.mx1 - 1, 8.712, G.mz1 - 2.3, { seg: 40, pitch: 2.4, panel: .6, mode: i => md(i + 1), inten: 1.4, range: 9, box: mbox, haze: 1.5, hazeK: .035 });
    real((G.mx0 + G.mx1) / 2, 8.2, 22, 0xc4dcff, .9, 16, r1[0]); real(mid, 5.2, 13, 0xc4dcff, .8, 14);
    emergency(G.mx0 + .6, 8.7, G.mz1 - .6, mbox, 'pulse', true);
    // walls
    B.box('paint', G.mx0, 6, 9, G.mx1, 6.12, 9.02, 0x151515); B.box('paint', G.mx0, 6, G.mz1 - .02, G.mx1, 6.12, G.mz1, 0x151515); B.box('paint', G.mx0, 6, 9, G.mx0 + .02, 6.12, G.mz1, 0x151515);
    B.box('glow', G.mx0, 8.5, G.mz1 - .03, G.mx1, 8.56, G.mz1, [ACC[0] * .5, ACC[1] * .5, ACC[2] * .5]);
    posterFrame(G.mx0 + 3, 7.4, G.mz1, Math.PI, SG.map, 1.9, 1.27); screen(G.mx0 + 6.5, 7.35, G.mz1, Math.PI, 1.1, 1.95, SG.ads[0], .75); if (G.mx1 - G.mx0 > 16) screen(G.mx0 + 9.5, 7.35, G.mz1, Math.PI, 1.1, 1.95, SG.ads[3], .5);
    addKnock('vend', G.mx0 + .5, 6, 21.5, Math.PI / 2); if (G.mx1 - G.mx0 > 16) addKnock('vend', G.mx0 + .5, 6, 20.3, Math.PI / 2, 0x2a1030); addKnock('bin', G.mx0 + .6, 6, G.mz1 - 2, 0); addKnock('bin', G.sx1 + 1.4, 6, 19.6, 0);
    OUT.shopSpots.push({ x: G.mx0 + .4, y: 7.4, z: G.mz1 - 4, kind: 'wall-buy', face: [1, 0, 0] });
    // fare line
    if (G.gate) { const gz = G.gz, g0 = G.gate[0], g1 = G.gate[1], bxq = G.booth;
    vfill(G.mx0, 6, gz, g0 - 1, 6, gz, VT.METAL, 0xa9adb3); vfill(g1, 6, gz, G.mx1 - 1, 6, gz, VT.METAL, 0xa9adb3);
    vfill(bxq, 6, gz - 1, bxq + 2, 6, gz, VT.METAL, 0x8c9096); const lanes = Math.floor((g1 - g0) / 1.2), lw = (g1 - g0) / lanes; for (let i = 0; i < lanes; i++) addTurnstile(g0 + lw * (i + .5) + .12, 6, gz + .5);
    B.box('stain', g1 - .28, 6, gz - .05, g1, 7, gz + 1.05, 0x8e9297, [.6, 1], W0);
    for (let x = G.mx0; x < g0 - .5; x += 2) { if (x + 2 > g0) break; addGlass(x + .06, 7.02, gz + .49, x + 1.94, 7.9, gz + .51); B.box('stain', x - .03, 7, gz + .46, x + .03, 7.95, gz + .54, 0xa8acb2, null, W0) }
    // collector booth
    B.box('paint', bxq - .06, 8.05, gz - 1.06, bxq + 3.06, 8.2, gz + 1.06, 0x23262a); B.box('prop', bxq, 7, gz - 1, bxq + 3, 7.03, gz + 1, 0x33373c, null, W0); for (const [px, pz] of [[0, -1], [3, -1], [0, 1], [3, 1]]) B.box('stain', bxq + px - .04, 7, gz + pz - .04, bxq + px + .04, 8.05, gz + pz + .04, 0x8c9096, null, W0);
    addGlass(bxq + .05, 7.04, gz - 1.01, bxq + 2.95, 8.04, gz - .99); addGlass(bxq + .05, 7.04, gz + .99, bxq + 2.95, 8.04, gz + 1.01); addGlass(bxq - .01, 7.04, gz - .95, bxq + .01, 8.04, gz + .95);
    B.quad('prop', bxq + 1.5, 8.38, gz - 1.07, 2.4, .34, Math.PI, SG.fares); B.box('prop', bxq + .3, 8.2, gz - 1.06, bxq + 2.7, 8.56, gz - 1.0, 0x101216, null, W0);
    B.box('glow', bxq + 1.2, 7.25, gz - .2, bxq + 1.6, 7.5, gz - .17, [.3, .9, .5]); B.box('prop', bxq + 1.1, 7.03, gz - .3, bxq + 1.7, 7.55, gz - .2, 0x15171a, null, W0);
    OUT.shopSpots.push({ x: bxq + 1.5, y: 7.2, z: gz + 1.6, kind: 'ammo', face: [0, 0, 1] });
    addHang((g0 + g1) / 2, 8.7, gz - 1.6, 0, 2.6, .52, .35, SG.waySurf, { uvBack: SG.wayTrains, floor: 6, zone: 'mezz' }); }
    else { bench(G.mx0 + 8, 6, G.mz1 - .5, 2.2); bench(G.mx0 + 11, 6, G.mz1 - .5, 2.2); vfill(G.mx1 - 5, 6, 21, G.mx1 - 5, 8, 21, VT.BRICK, wc); screen(G.mx1 - 4.5, 7.4, 21, Math.PI, .8, 1.5, SG.ads[2], .7); screen(G.mx1 - 5, 7.4, 21.5, -Math.PI / 2, .8, 1.5, SG.ads[4], .5); addKnock('table', G.mx0 + 3, 6, 23.5, 0); addKnock('chair', G.mx0 + 3.9, 6, 23.6, 1.2, 0x2a2e36); addKnock('chair', G.mx0 + 2.2, 6, 23.2, -1.5, 0xb02a2a);
      addHang(G.mx1 - 6, 8.7, 24.5, Math.PI / 2, 2.6, .52, .35, SG.wayWalk, { uvBack: SG.wayUp, floor: 6, zone: 'mezz' }) }
    addHang(mid, 8.7, 19.6, 0, 2.6, .52, .3, SG.wayTrains, { uvBack: SG.wayUp, floor: 6, zone: 'mezz' });
    cctv(G.mx0 + 1, 8.7, 20, Math.PI * .25); bench(G.mx0 + 3.4, 6, G.mz1 - .5, 2.2); litter(G.mx0, 19, G.mx1, G.mz1, 6, 22); drip(G.mx0 + 4.7, 8.7, 23.6, 2.7); drip(mid + .8, 8.7, 14, 6.5);
    if (G.elevX) { elevator(G.elevX, 1, 8, -1, true, [G.elevX - 4, .5, 4, G.elevX + 4, 4.5, 10.5]); vfill(G.elevX - 2, 1, 9, G.elevX + 1, 4, 10, VT.CONC, 0x55585c); vcarve(G.elevX - 1, 1, 8, G.elevX, 2, 9); vfill(G.elevX - 1, 0, 8, G.elevX, 0, 9, VT.CONC, 0x55585c); B.quad('prop', G.elevX + 3.6, 2.6, 7.99, 1.5, 1.5, Math.PI, W0, 0xd9a514, 0, Math.PI / 4); elevator(G.elevX, 6, 9, 1, false) }
    // ---- corridor
    const x0 = G.mx1 + 1, x1 = G.cx1, z0 = G.cz0, z1 = G.cz1, zc = (z0 + z1) / 2, cbox = [x0 - 2, 5.5, z0 - 1.2, x1 + 1, 9.6, z1 + 1.2], wc2 = G.corrCol;
    vcarve(G.mx1, 6, z0, G.mx1, 8, z1 - 1); vfill(G.mx1, 5, z0, G.mx1, 5, z1 - 1, VT.BRICK, 0xffffff);
    vfill(x0, 5, z0, x1 - 1, 5, z1 - 1, VT.BRICK, 0xffffff); vfill(x0, 6, z0 - 1, x1 - 1, 8, z0 - 1, VT.BRICK, wc2); vfill(x0, 6, z1, x1 - 1, 8, z1, VT.BRICK, wc2); vfill(x0 - 1, 9, z0 - 1, x1 - 1, 9, z1, VT.CONC, 0x6a6c70);
    OUT.navBoxes.push({ x0: G.mx1, z0, x1, z1, y: 6, name: 'corridor' });
    B.box('ceil', x0 - 1, 8.72, z0, x1, 8.76, z1, 0xb9bcc0);
    const cr = tubeRow(x0, x1 - .5, 8.712, zc, { cuts: G.corrCuts, pitch: 2.4, panel: .6, mode: i => G.corrModes[i % G.corrModes.length], inten: 1.5, range: 9.5, box: cbox, haze: 1.6, hazeK: .045 });
    real(x0 + (x1 - x0) * .25, 8.2, zc, 0xc4dcff, .9, 16, cr[0]); if (cr.length > 2) real(x0 + (x1 - x0) * .75, 8.2, zc, 0xc4dcff, .9, 16, cr[cr.length - 1]);
    for (const zz of [z0 + .03, z1 - .03]) B.box('glow', x0, 8.5, zz - .02, x1, 8.56, zz + .02, [ACC[0] * .5, ACC[1] * .5, ACC[2] * .5]);
    emergency(x1 - 1.5, 8.7, z0 + .5, cbox); emergency((x0 + x1) / 2, 8.7, z1 - .5, cbox, 'pulse', true);
    const nb = Math.floor((x1 - x0) / 5); let si = 0;
    for (let i = 0; i < nb; i++) for (const side of [0, 1]) { const bx = x0 + Math.floor((x1 - x0 - nb * 5) / 2) + i * 5, zf = side ? z1 : z0, dz = side ? -1 : 1, zw = side ? z1 : z0 - 1, yw = side ? Math.PI : 0, Z = d => zf + dz * d, kind = G.bay(i, side), zb = (k, a, y0, d0, b, y1, d1, c, g, uv) => B.box(k, a, y0, Z(d0), b, y1, Z(d1), c, g, uv);
      if (kind === 'blank') { screen(bx + 2, 7.3, zf, yw, 1.1, 1.95, SG.ads[(i + side) % SG.ads.length], .7); if (R() < .6) bench(bx + .2, 6, Z(.45), 1.8); continue }
      if (kind === 'screen') { screen(bx + 1, 7.3, zf, yw, 1.1, 1.95, SG.ads[(i * 2 + side) % SG.ads.length], .8); screen(bx + 3, 7.3, zf, yw, 1.1, 1.95, SG.ads[(i * 2 + side + 2) % SG.ads.length], .35); continue }
      const sg = SG.shops[si++ % SG.shops.length]; zb('prop', bx - .1, 8.04, 0, bx + 4.1, 8.6, .09, 0x15171a, null, W0); B.quad('prop', bx + 2, 8.32, Z(.094), 3.9, .5, yw, sg);
      zb('stain', bx - .1, 6, 0, bx, 8.04, .09, 0x8c9096, [.6, 1], W0); zb('stain', bx + 4, 6, 0, bx + 4.1, 8.04, .09, 0x8c9096, [.6, 1], W0);
      if (kind === 'shutter') { const up = R() < .3 ? .25 + R() * .5 : 0; zb('shutter', bx, 6 + up, .02, bx + 4, 8.04, .06, 0xb4b8be, [.7, 1]); zb('steel', bx, 6 + up, .02, bx + 4, 6.09 + up, .08, 0x5a5e64); if (up) zb('prop', bx, 6, .0, bx + 4, 6 + up, .012, 0x030303, null, W0);
        reg({ kind: 'shutter', box: bx3(bx, 6, Z(0), bx + 4, 8.04, Z(.1)), pos: v3(bx + 2, 7, zf), hit(p, nn, f) { sound('shutter_rattle', p, clamp(.5 + f * .2, 0, 1)); sparks(p, 5, nn) } }) }
      else { vcarve(bx, 6, zw, bx + 3, 7, zw); vfill(bx, 5, zw, bx + 3, 5, zw, VT.CONC, 0x55585c); vfill(bx - 1, 6, zw - dz, bx + 4, 8, zw - dz, VT.CONC, 0x242628); const D = d => zf - dz * d; B.box('paint', bx, 6, D(.98), bx + 4, 6.02, D(0), 0x2a2622);
        const lit = R() < G.shopLit; if (lit) { const c = [[2.1, .25, 1.2], [.4, 1.5, 1.9], [2.0, 1.2, .4]][Math.floor(R() * 3)]; B.box('glow', bx + .2, 7.9, D(.3), bx + 3.8, 7.94, D(.26), c); glowQuad(bx + 2, 7.5, D(.4), 2.6, c, .09) }
        for (let j = 0; j < 4; j++) { const sx = bx + .35 + j * 1.0 + R() * .2, hh = .4 + R() * 1.0, c = [0x8a6a4a, 0x3a4a5a, 0x7a2a3a, 0x9a9a8a, 0x2a2a2a][Math.floor(R() * 5)]; B.box('prop', sx, 6.02, D(.75), sx + .5, 6.02 + hh, D(.4), c, [.5, 1], W0); if (R() < .5) B.box('prop', sx + .1, 6.02 + hh, D(.7), sx + .4, 6.3 + hh, D(.45), lit ? 0xd8d0c0 : 0x5a5650, null, W0) }
        B.box('stain', bx + 1.97, 6, Z(-.04), bx + 2.03, 8.0, Z(.03), 0x8c9096, null, W0); addGlass(bx + .02, 6.04, Z(-.02), bx + 1.96, 7.98, Z(-.005)); addGlass(bx + 2.04, 6.04, Z(-.02), bx + 3.98, 7.98, Z(-.005)) } }
    for (let i = 1; i <= G.corrSigns; i++) { const x = x0 + (x1 - x0) * i / (G.corrSigns + 1); addHang(x, 8.7, zc, Math.PI / 2, 2.6, .52, .3, i % 2 ? SG.wayWalk : SG.waySurf, { uvBack: SG.wayTrains, floor: 6, zone: 'corridor' }) }
    for (let x = x0 + 4; x < x1 - 3; x += 11) addKnock('bin', x, 6, R() < .5 ? z0 + .5 : z1 - .5, R() * 6); litter(x0, z0 + .2, x1, z1 - .2, 6, 40); for (let i = 0; i < 4; i++) drip(lerp(x0 + 2, x1 - 2, R()), 8.7, lerp(z0 + .6, z1 - .6, R()), 2.7);
    OUT.shopSpots.push({ x: x0 + (x1 - x0) * .5, y: 7.3, z: z0 + .3, kind: 'wall-buy', face: [0, 0, 1] }, { x: x1 - 2.5, y: 6, z: z1 - 1, kind: 'shrine', face: [-1, 0, 0] });
    OUT.enemySpawns.push({ x: x1 - 2, y: 6, z: zc });
    // ---- stairs to the street
    const a0 = z0 + 1, a1 = z1 - 1, ex = x1 + 6, dx = x1 + 10, ebox = [x1 - 6, 5.5, z0 - .2, dx + 4, 12.6, z1 + .2];
    vfill(x1, 6, z0, dx - 1, 11, z0, VT.BRICK, wc2); vfill(x1, 6, z1 - 1, dx - 1, 11, z1 - 1, VT.BRICK, wc2); vfill(x1, 5, a0, ex - 1, 5, a1 - 1, VT.BRICK, 0xffffff); vfill(ex, 6, a0, dx - 1, 7, a1 - 1, VT.CONC, 0x55585c); vfill(ex, 8, a0, dx - 1, 8, a1 - 1, VT.BRICK, 0xffffff);
    vfill(x1, 12, z0, dx, 12, z1 - 1, VT.CONC, 0x6a6c70); vfill(x1 - 1, 10, z0 - 1, x1 - 1, 12, z1, VT.CONC, 0x6a6c70); vfill(dx, 9, z0, dx, 11, z1 - 1, VT.BRICK, wc2); vcarve(dx, 9, a0, dx, 10, a1 - 1);
    vfill(dx, 8, z0 - 2, dx + 2, 8, z1 + 1, VT.SNOW, 0xffffff); vfill(dx + 2, 9, z0 - 2, dx + 2, 10, z1 + 1, VT.SNOW, 0xffffff); vfill(dx + 1, 9, z0 - 2, dx + 1, 10, z0 - 2, VT.SNOW, 0xffffff); vfill(dx + 1, 9, z1 + 1, dx + 1, 10, z1 + 1, VT.SNOW, 0xffffff); vfill(dx, 9, z0 - 2, dx, 11, z0 - 1, VT.CONC, 0x55585c); vfill(dx, 9, z1, dx, 11, z1 + 1, VT.CONC, 0x55585c); vfill(dx, 6, z0, dx, 7, z1 - 1, VT.CONC, 0x55585c);
    stairs({ ax: 'x', a0, a1, s0: x1, y0: 6, rise: 3, snow: 16 });
    OUT.navBoxes.push({ x0: x1, z0: a0, x1: ex, z1: a1, y: 6, y1: 9, name: 'exit-stairs' }, { x0: ex, z0: a0, x1: dx + 3, z1: a1, y: 9, name: 'surface' });
    OUT.waypoints.push({ id: 'surface', x: dx + 1.5, y: 9, z: zc, label: 'REACH THE SURFACE' }); OUT.enemySpawns.push({ x: dx + 1.5, y: 9, z: zc });
    addDoor(dx + .5, 9, a0, -Math.PI / 2, (a1 - a0) / 2, 2, 0x3a3f46, { glass: 1 }); addDoor(dx + .5, 9, a1, Math.PI / 2, (a1 - a0) / 2, 2, 0x3a3f46, { glass: 1 });
    B.box('paint', dx, 9, a0 - .04, dx + 1, 11.05, a0 + .03, 0x1a1c1f); B.box('paint', dx, 9, a1 - .03, dx + 1, 11.05, a1 + .04, 0x1a1c1f); B.box('paint', dx, 11, a0, dx + 1, 11.08, a1, 0x1a1c1f);
    B.quad('prop', dx - .01, 11.5, zc, 1.0, .4, -Math.PI / 2, SG.exit); addHang(x1 - 2.5, 8.7, zc, Math.PI / 2, 1.0, .4, .18, SG.exit, { floor: 6, zone: 'corridor', hp: 2 });
    const er = tubeRow(x1 + 1, dx - 1, 11.93, zc, { seg: 9, pitch: 3, mode: () => 'flick', inten: 1.0, range: 9, box: ebox, haze: 0 });
    const cold = rig.seg([dx + 1.6, 11.2, a0], [dx + 1.6, 11.2, a1], [.5, .68, 1.25], 1.35, 13, ebox, 'buzz', .22); real(dx - 1, 10.6, zc, 0x9db8ff, 1.1, 15);
    B.quad('haze', dx - 2.2, 10.2, zc, 7, 2.6, 0, HZ_SHAFT, [.05, .07, .13]); B.quad('haze', dx - 2.2, 10.2, zc - .9, 7, 2.6, 0, HZ_SHAFT, [.03, .045, .09]); glowQuad(dx + 2.6, 11.6, zc - 3, 5, [2.2, 1.1, .3], .16); B.box('glow', dx + 2.9, 11.8, zc - 3.1, dx + 3.1, 11.9, zc - 2.9, [2.6, 1.5, .5]);
    B.quad('prop', dx + 2.99, 13.4, zc, 22, 9.6, -Math.PI / 2, SG.city, 0x6a6a6a);
    snowIn(dx - 7, 11.9, a0, dx + 3, a1, 5.6, 170, -2.6, 0); snowIn(dx, 12.5, z0 - 2, dx + 3, z1 + 2, 4, 90, -1, .4);
    snowPile(ex - .5, a0 + .1, dx + .8, a1 - .1, 9, .22, 12); snowPile(dx + .6, z0 - 1.5, dx + 2.9, z1 + 1, 9, .3, 14); snowPile(x1 + 3, a0 + .1, ex, a1 - .1, 8, .1, 0);
    if (G.stairSnow) snowIn(G.sx0 + .3, 8.6, 9.5, G.sx1 - .3, 18.5, 6, 46, 0, 0);
  }

  // ---------------- PATH lower hall: food court
  function hall(Hc) { const x0 = Hc.x0, x1 = Hc.x1, z0 = -8, z1 = 8, wc = Hc.wallCol, hbox = [x0 - 1.2, .4, z0 - 1.2, x1 + 1.2, 5.6, z1 + .2];
    vroom(x0, 1, z0, x1, 5, z1, VT.BRICK, wc, VT.BRICK, 0xffffff, VT.CONC, 0x6a6c70);
    OUT.navBoxes.push({ x0, z0: -6, x1, z1, y: 1, name: 'food-court' });
    B.box('ceil', x0, 4.72, z0 + 2, x1, 4.76, z1, 0xb9bcc0);
    const rows = tubeRow(x0 + 1, x1 - 1, 4.712, 3.4, { cuts: [0, .3, .42, 1], pitch: 2.4, panel: .6, mode: i => ['ok', 'flick', 'ok'][i], inten: 1.5, range: 10, box: hbox, haze: 1.7, hazeK: .05 });
    tubeRow(x0 + 1, x1 - 1, 4.712, -2.2, { cuts: [0, .55, 1], pitch: 2.4, panel: .6, mode: i => ['buzz', 'dying'][i], inten: 1.4, range: 10, box: hbox, haze: 1.7, hazeK: .05 });
    real(x0 + 9, 4.2, 0, 0xc4dcff, 1.0, 18, rows[0]); real(x1 - 8, 4.2, 1, 0xc4dcff, 1.0, 18, rows[2]);
    emergency(x0 + .7, 4.7, z1 - .7, hbox); emergency(x1 - .7, 4.7, -5, hbox, 'pulse', true);
    for (let i = 0; i < 3; i++) { const x = x0 + 8 + i * 9, sg = rig.seg([x - .5, 3.6, .5], [x + .5, 3.6, .5], [1.0, .82, .6], 1.1, 6, hbox, i === 1 ? 'flick' : 'buzz', .5); sg.pos = v3(x, 3.6, .5); addHang(x, 4.72, .5, 0, 1.3, .07, 1.0, null, { lamp: { col: [2.3, 1.9, 1.3], seg: sg }, col: 0x26282c, depth: .14, floor: 1, zone: 'hall', hp: 2 }) }
    // stalls along the far wall
    const ns = Math.floor((x1 - x0 - 1) / 7);
    for (let i = 0; i < ns; i++) { const xs = x0 + 1 + i * 7, shut = Hc.shut(i), sg = SG.shops[(i * 3 + 2) % SG.shops.length];
      vfill(xs, 1, -6, xs + 4, 1, -6, VT.METAL, 0x9da1a6); vfill(xs + 6, 1, -8, xs + 6, 4, -6, VT.BRICK, wc); if (i === 0) vfill(xs - 1, 1, -8, xs - 1, 4, -6, VT.BRICK, wc);
      B.box('stain', xs - .02, 2, -6.02, xs + 5.02, 2.04, -4.9, 0xb2b6bc); B.box('prop', xs, 3.7, -5.2, xs + 6, 4.72, -5.0, 0x121418); B.quad('prop', xs + 3, 4.15, -4.995, 4.6, .58, 0, sg); B.box('paint', xs, 4.5, -8, xs + 6, 4.72, -5.2, 0x0a0a0b);
      B.box('glow', xs + .3, 3.68, -5.15, xs + 5.7, 3.7, -5.05, i % 2 ? [ACC[0] * .6, ACC[1] * .6, ACC[2] * .6] : [1.6, 1.2, .7]);
      screen(xs + 1.6, 3.25, -8, 0, 1.9, .8, SG.menu[0], .6); screen(xs + 4.1, 3.25, -8, 0, 1.9, .8, SG.menu[1], .35);
      B.box('stain', xs + .3, 1, -7.95, xs + 5.6, 1.9, -7.3, 0x7c8086); B.box('prop', xs + .6, 1.9, -7.9, xs + 1.5, 2.5, -7.4, 0x2a2c30); B.box('prop', xs + 3.4, 1.9, -7.9, xs + 4.6, 2.2, -7.4, 0x3a3c40);
      if (shut) { B.box('shutter', xs, 2.04 + shut, -5.1, xs + 5, 3.7, -5.06, 0xb4b8be, [.7, 1]); reg({ kind: 'shutter', box: bx3(xs, 2, -5.2, xs + 5, 3.7, -5), pos: v3(xs + 2.5, 2.8, -5.1), hit(p, nn, f) { sound('shutter_rattle', p, .8); sparks(p, 5, nn) } }) }
      else { addGlass(xs + .2, 2.05, -5.0, xs + 2.3, 2.6, -4.98); addGlass(xs + 2.5, 2.05, -5.0, xs + 4.8, 2.6, -4.98) }
      OUT.enemySpawns.push({ x: xs + 2.5, y: 1, z: -7 }) }
    // seating
    for (let x = x0 + 5; x < x1 - 4; x += 4.6) for (const z of [-2.6, 1.3, 5.2]) { if (x > Hc.clear[0] && x < Hc.clear[1] && z > 3) continue; const tx = x + (R() - .5), tz = z + (R() - .5) * .8; addKnock('table', tx, 1, tz, 0); const a = R() * 6; if (IA.length < 95) { addKnock('chair', tx + Math.cos(a) * .85, 1, tz + Math.sin(a) * .85, -a + Math.PI / 2, [0xb02a2a, 0x2a2e36, 0xc8881a][Math.floor(R() * 3)]) } }
    Hc.pillars.forEach(([x, z], i) => { vfill(x, 1, z, x, 4, z, VT.BRICK, wc); screen(x + .5, 2.65, z + 1, 0, .8, 1.5, SG.ads[i % SG.ads.length], .7); screen(x, 2.65, z + .5, -Math.PI / 2, .8, 1.5, SG.ads[(i + 2) % SG.ads.length], .45); B.box('stain', x - .02, 1, z - .02, x + 1.02, 1.3, z + 1.02, 0x8c9096) });
    // closed subway entrance on the -x wall, vending and map on the +x wall
    B.box('shutter', x0, 1, -3, x0 + .05, 3.6, 3, 0xb4b8be, [.7, 1]); B.box('prop', x0, 3.6, -3.2, x0 + .1, 4.3, 3.2, 0x101216); B.quad('prop', x0 + .104, 3.95, 0, 4, .62, Math.PI / 2, SG.subway); for (const z of [-3.1, 3]) B.box('stain', x0, 1, z, x0 + .1, 3.6, z + .1, 0x8c9096);
    reg({ kind: 'shutter', box: bx3(x0, 1, -3, x0 + .1, 3.6, 3), pos: v3(x0, 2.3, 0), hit(p, nn) { sound('shutter_rattle', p, .9); sparks(p, 5, nn) } });
    B.box('glow', x0 + .02, 3.5, -3.2, x0 + .06, 3.56, 3.2, [ACC[0] * .7, ACC[1] * .7, ACC[2] * .7]); rig.seg([x0 + .5, 3.5, -3], [x0 + .5, 3.5, 3], ACC, .8, 5.5, hbox, 'ok', .7);
    addKnock('vend', x1 - .45, 1, -1, -Math.PI / 2); addKnock('vend', x1 - .45, 1, .1, -Math.PI / 2, 0x2a1030); posterFrame(x1, 2.6, 3.5, -Math.PI / 2, SG.map, 1.9, 1.27);
    for (const [x, z] of Hc.bins) addKnock('bin', x, 1, z, 0);
    for (const [x, z] of Hc.planters) { B.box('conc', x, 1, z, x + 2.4, 1.55, z + .8, 0x9a9c9e); B.box('paint', x + .08, 1.5, z + .08, x + 2.32, 1.56, z + .72, 0x2a2018); for (let i = 0; i < 9; i++) { const px = x + .2 + R() * 2, pz = z + .2 + R() * .4; B.cyl('paint', px, 1.55, pz, px + (R() - .5) * .5, 1.9 + R() * .7, pz + (R() - .5) * .3, .008, 0x4a3a22, 4) } }
    B.box('paint', x0, 1, z1 - .02, x1, 1.14, z1, 0x151515); B.quad('prop', Hc.signX, 4.3, z1 - .02, 2.6, .52, Math.PI, SG.wayUp);
    posterFrame(x0 + 6, 2.6, z1, Math.PI, SG.ads[1], 1.15, 2.0);
    if (V.patina) posterFrame(x0 + 10.5, 2.7, z1, Math.PI, SG.ads[1], 1.1, 1.95);
    else screen(x0 + 10.5, 2.7, z1, Math.PI, 1.1, 1.95, SG.ads[4], .6);
    screen(x1 - 2.5, 2.7, z1, Math.PI, 1.1, 1.95, SG.ads[2], .8);
    litter(x0, -4.8, x1, z1 - .3, 1, 60); drip(x0 + 7.3, 4.7, 2.2, 3.7); drip(x1 - 9.6, 4.7, -3.1, 3.7); drip(x0 + 15.2, 4.7, 5.6, 3.7); cctv(x0 + 1, 4.7, z1 - 1, Math.PI * .75); cctv(x1 - 1, 4.7, -4, -Math.PI * .5);
    OUT.shopSpots.push({ x: x1 - .4, y: 2.4, z: -4, kind: 'wall-buy', face: [-1, 0, 0] });
  }

  // ---------------- TRAIN: generic stainless car set with a red stripe; arrive() slides in, brakes, opens doors; depart() leaves
  function makeTrain(zc, stopX, nCars) { const g = new T.Group(); g.visible = false; root.add(g); const CL = 22, GAP = .7, total = nCars * CL + (nCars - 1) * GAP, half = total / 2, Y0 = 1.08, Y1 = 3.62, HW = 1.55, DW = 1.3, DOORS = [-8.2, -2.75, 2.75, 8.2];
    const mk = () => { const b = new Batch(); b.duv = W0; return b }, sh = mk(), inn = mk(), gl = mk(), gs = mk(), dA = mk(), dB = mk(), SS = 0xb4b8be, RD = 0xb3161b, wheelX = [];
    for (let c = 0; c < nCars; c++) { const cx = -half + CL / 2 + c * (CL + GAP), xa = cx - CL / 2, xb = cx + CL / 2;
      sh.box('p', xa + .4, .55, -1.3, xb - .4, Y0 - .06, 1.3, 0x1c1e21); for (const bq of [-7.3, 7.3]) { sh.box('p', cx + bq - 1.5, .2, -1.2, cx + bq + 1.5, .6, 1.2, 0x141517); for (const wq of [-.95, .95]) { wheelX.push(cx + bq + wq); for (const zz of [-.7175, .7175]) sh.cyl('p', cx + bq + wq, .7, zz - .07, cx + bq + wq, .7, zz + .07, .39, 0x3a3c40, 12) } }
      sh.box('p', xa, Y0 - .06, -HW, xb, Y0, HW, 0x7c8086); sh.box('p', xa, Y1, -HW, xb, Y1 + .05, HW, SS); sh.box('p', xa + .1, Y1 + .05, -HW + .2, xb - .1, Y1 + .17, HW - .2, 0x9a9ea4);
      inn.box('p', xa + .06, Y0, -HW + .07, xb - .06, Y0 + .015, HW - .07, 0x2c2e33); inn.box('p', xa + .06, Y1 - .05, -HW + .07, xb - .06, Y1 - .01, HW - .07, 0xc9ccd0);
      for (const zz of [-.7, .7]) gl.box('p', xa + .8, Y1 - .075, zz - .09, xb - .8, Y1 - .05, zz + .09, [1.25, 1.36, 1.5]);
      for (const sz of [-1, 1]) { const zo = sz * HW, zi = sz * (HW - .07), wb = (b, a0, y0, a1, y1, col, gr) => b.box('p', a0, y0, Math.min(zo, zi), a1, y1, Math.max(zo, zi), col, gr), spans = []; let e = xa;
        for (const d of DOORS) { spans.push([e, cx + d - DW / 2]); e = cx + d + DW / 2 } spans.push([e, xb]);
        for (const [s0, s1] of spans) { wb(sh, s0, Y0, s1, 1.95, SS, [.72, 1]); wb(sh, s0, 3.0, s1, Y1, SS); wb(sh, s0, 1.95, s0 + .14, 3.0, SS); wb(sh, s1 - .14, 1.95, s1, 3.0, SS); sh.box('p', s0, 1.72, zo - .004, s1, 1.9, zo + .004, RD); for (let yy = 1.22; yy < 1.65; yy += .16) sh.box('p', s0, yy, zo - .012, s1, yy + .07, zo + .012, 0xa6aab0);
          gs.box('p', s0 + .14, 1.95, sz * (HW - .045), s1 - .14, 3.0, sz * (HW - .03), 0xffffff);
          if (s1 - s0 > 2) { inn.box('p', s0 + .3, Y0 + .02, sz * (HW - .55), s1 - .3, Y0 + .46, sz * (HW - .08), 0x8f1418, [.6, 1]); inn.box('p', s0 + .3, Y0 + .46, sz * (HW - .16), s1 - .3, Y0 + .9, sz * (HW - .08), 0xa0181c) } }
        for (const d of DOORS) { wb(sh, cx + d - DW / 2, 3.1, cx + d + DW / 2, Y1, SS); if (sz < 0) { wb(sh, cx + d - DW / 2, Y0, cx + d + DW / 2, 3.1, 0xa4a8ae, [.75, 1]); for (const q of [-1, 1]) sh.box('p', cx + d + q * .33 - .2, 1.95, zo - .01, cx + d + q * .33 + .2, 2.95, zo + .01, 0x06090b) }
          else { for (const [b, a0] of [[dA, cx + d - DW / 2], [dB, cx + d]]) { b.box('p', a0, Y0, zo - .05, a0 + DW / 2, 3.1, zo - .01, 0xa4a8ae, [.75, 1]); b.box('p', a0 + .12, 1.95, zo - .056, a0 + DW / 2 - .12, 2.95, zo - .004, 0x06090b); b.box('p', a0, 1.72, zo - .008, a0 + DW / 2, 1.9, zo - .004, RD) } }
          inn.cyl('p', cx + d, Y0, 0, cx + d, Y1 - .05, 0, .022, 0xd8c040, 6) } }
      for (const en of [-1, 1]) { const xe = en < 0 ? xa : xb, cab = (c === 0 && en < 0) || (c === nCars - 1 && en > 0), yw = en > 0 ? Math.PI / 2 : -Math.PI / 2; sh.box('p', xe - (en > 0 ? .08 : 0), Y0, -HW, xe + (en < 0 ? .08 : 0), Y1, HW, SS, [.75, 1]);
        if (cab) { sh.box('p', xe + en * .0, Y0, -HW - .004, xe + en * .012, 1.95, HW + .004, RD); inn.box('p', xe + en * .001, 2.0, -1.3, xe + en * .014, 3.05, 1.3, 0x05080a); inn.quad('p', xe + en * .02, 3.32, 0, 1.5, .28, yw, SG.dest); inn.quad('p', xe + en * .02, 1.75, -.9, .42, .17, yw, SG.carNo);
          const hc = (c === 0 && en < 0) ? [2.7, 2.6, 2.2] : [2.3, .14, .1]; for (const zz of [-1.0, 1.0]) gl.box('p', xe + en * .012, 1.35, zz - .13, xe + en * .03, 1.57, zz + .13, hc) }
        else inn.box('p', xe + en * .001, Y0 + .1, -.45, xe + en * .012, 3.0, .45, 0x101214) } }
    const add = (b, m) => { const me = new T.Mesh(b.geo('p'), m); me.frustumCulled = false; g.add(me); return me }; add(sh, M.stain); add(inn, M.prop); add(gl, M.glow); const gm = add(gs, M.glass); gm.renderOrder = 6; const mA = add(dA, M.stain), mB = add(dB, M.stain);
    const hz = new Batch(); for (const zz of [-1, 1]) { hz.quad('p', -half - .1, 1.46, zz, 2.2, 2.2, -Math.PI / 2, HZ_GLOW, [.5, .48, .4]); hz.quad('p', -half - 3, 1.3, zz, 6, 1.6, 0, HZ_SHAFT, [.0, .0, .0]) } add(hz, M.haze).renderOrder = 8;
    const head = REAL.length < 8 ? new T.PointLight(0xfff0d0, 0, 26, 1.5) : null; if (head) { head.position.set(-half - 1.6, 1.7, 0); g.add(head); REAL.push(head) }
    const tbox = [-70, -1, -5.2, 70, 5.6, 9.5], iseg = rig.seg([0, 3.3, zc], [1, 3.3, zc], [.85, .93, 1], 0, 5.5, tbox, 'ok', .5), hseg = rig.seg([0, 1.5, zc], [1, 1.5, zc], [1, .93, .75], 0, 13, tbox, 'ok', .3);
    const TR = { state: 'away', x: 200, speed: 0, doors: 0, bounds: new T.Box3(), rumble: 0, auto: false, autoWait: 9, autoDwell: 14, group: g, length: total, stopX, _t: 0, _w: 4, _f: {},
      arrive() { if (TR.state !== 'away') return false; TR.state = 'arriving'; TR._t = 0; TR._f = {}; g.visible = true; sound('train_approach', v3(60, 2, zc), 1); return true },
      depart() { if (TR.state !== 'stopped') return false; TR.state = 'closing'; TR._t = 0; sound('door_chime', v3(stopX, 2, zc + 1.5), 1); return true },
      update(dt, t) { const D = 118, TA = 12.5, S = TR; let X = S.x; S._t += dt;
        if (S.state === 'away') { S.speed = 0; if (S.auto) { S._w -= dt; if (S._w <= 0) S.arrive() } }
        else if (S.state === 'arriving') { const u = Math.min(1, S._t / TA); X = stopX + D * (1 - u) * (1 - u); S.speed = -2 * D * (1 - u) / TA; const f = S._f, at = (k, uu, n, vol) => { if (!f[k] && u >= uu) { f[k] = 1; sound(n, v3(clamp(X - half, -60, 60), 1.5, zc), vol || 1) } };
          at('h', .16, 'train_horn'); at('r', .22, 'train_rumble'); at('s', .52, 'train_screech'); at('s2', .8, 'train_screech', .6);
          if (u > .5 && u < .97 && Math.random() < dt * 14) { const wx = X + wheelX[Math.floor(Math.random() * wheelX.length)]; if (Math.abs(wx) < 62) sparks(v3(wx, .32, zc + (Math.random() < .5 ? -.72 : .72)), 5, { x: -1, y: .3, z: 0 }, [2.6, 1.7, .6], 5) }
          if (u >= 1) { S.state = 'opening'; S._t = 0; S.speed = 0; sound('train_hiss', v3(stopX, 1, zc), 1) } }
        else if (S.state === 'opening') { if (S._t > .9 && !S._f.c) { S._f.c = 1; sound('door_chime', v3(stopX, 2, zc + 1.5), 1); sound('train_doors', v3(stopX, 2, zc + 1.5), 1) } S.doors = clamp((S._t - 1.1) / 1.1, 0, 1); if (S.doors >= 1) { S.state = 'stopped'; S._w = S.autoDwell } }
        else if (S.state === 'stopped') { if (S.auto) { S._w -= dt; if (S._w <= 0) S.depart() } }
        else if (S.state === 'closing') { S.doors = clamp(1 - (S._t - .8) / 1.1, 0, 1); if (S._t > .8 && !S._f.d) { S._f.d = 1; sound('train_doors', v3(stopX, 2, zc + 1.5), 1) } if (S.doors <= 0 && S._t > 2.3) { S.state = 'departing'; S._t = 0; sound('train_depart', v3(stopX, 1.5, zc), 1) } }
        else if (S.state === 'departing') { S.speed = -Math.min(18, 1.15 * S._t); X += S.speed * dt; if (X < -half - 66) { S.state = 'away'; g.visible = false; X = 200; S.speed = 0; S._w = S.autoWait } }
        S.x = X; g.position.set(X, 0, zc); const e = S.doors * S.doors * (3 - 2 * S.doors); mA.position.x = -e * .64; mB.position.x = e * .64; const vis = g.visible, sp = Math.abs(S.speed);
        S.rumble = vis ? clamp(sp / 14, 0, 1) * clamp(1 - Math.abs(X) / 90, 0, 1) : 0; M.steam.uniforms.uGust.value = lerp(M.steam.uniforms.uGust.value, vis ? sp / 18 : 0, Math.min(1, dt * 2));
        if (vis) { S.bounds.min.set(X - half, .2, zc - HW); S.bounds.max.set(X + half, Y1 + .2, zc + HW) } else S.bounds.makeEmpty();
        const a = clamp(X - half + .6, -64, 64), b = clamp(X + half - .6, -64, 64), on = vis && b - a > 1; iseg.inten = on ? 1.15 * Rig.K : 0; iseg.k = -1; if (on) rig.move(iseg, [a, 3.3, zc], [b, 3.3, zc]);
        const hx = X - half - 1.5, hon = vis && hx > -66 && hx < 66; hseg.inten = hon ? .55 * Rig.K : 0; hseg.k = -1; if (hon) rig.move(hseg, [hx, 1.5, zc - .9], [hx, 1.5, zc + .9]); if (head) head.intensity = hon ? 1.1 : 0;
        if (vis && sp > 2) for (const q of IA) if (q.gust && q.zone === 'platform' && Math.random() < dt * 3) q.gust((Math.random() - .3) * sp * .035) } };
    reg({ kind: 'train', box: TR.bounds, pos: v3(stopX, 2, zc), hit(p, nn) { sound('metal_ping', p, .9); sparks(p, 6, nn) } }); return TR }

  // ---------------- assemble the chosen variant
  if (o.dress) o.dress({ batch: B, atlas: A, signs: SG, rig, addHang, shop, ad, dust, glowQuad, grime, txt, arrow, random: R });
  if (V.plat) platform(V.plat); if (V.hall) hall(V.hall); concourse(V.geo);
  const G = V.geo;
  const train = V.plat ? makeTrain(-1.8, V.plat.stopX || 0, 2) : { state: 'none', x: 0, speed: 0, doors: 0, rumble: 0, bounds: new T.Box3(), auto: false, arrive() { return false }, depart() { return false }, update() {} };
  train.auto = !!V.trainAuto; if (V.trainAuto) train._w = 3;
  // low fog: track pit, and cold air rolling in at the foot of the street stairs
  const SB = new Batch(), steam = (V.plat && V.plat.steam ? V.plat.steam : []).concat([[G.cx1 - 12, G.cx1 + 5, 6.28, G.cz0, G.cz1], [G.cx1 - 7, G.cx1 + 6, 6.6, G.cz0, G.cz1]]);
  steam.forEach(([xa, xb, y, za, zb]) => SB.add('s', new T.PlaneGeometry(xb - xa, zb - za), new T.Matrix4().compose(v3((xa + xb) / 2, y, (za + zb) / 2), new T.Quaternion().setFromEuler(new T.Euler(-Math.PI / 2, 0, 0)), v3(1, 1, 1))));
  const steamM = new T.Mesh(SB.geo('s'), M.steam); steamM.renderOrder = 7; root.add(steamM);
  // static meshes, one per material
  const KM = { conc: M.conc, steel: M.steel, metal: M.metal, paint: M.paint, yellow: M.yellow, snow: M.snow, shutter: M.shutter, ceil: M.ceil, prop: M.prop, stain: M.stain, glow: M.glow, haze: M.haze, glass: M.glass };
  for (const k in B.m) { const geo = B.geo(k); if (!geo) continue; const m = new T.Mesh(geo, KM[k]); m.name = 'station-' + k; m.matrixAutoUpdate = false; m.frustumCulled = false; if (k === 'haze') m.renderOrder = 8; if (k === 'glass') m.renderOrder = 6; if (k === 'glow') rig.glowAttr = geo.attributes.color; root.add(m) }
  if (SCREENS.length) { const p = [], u = [], r = [], c = [], ix = [], m = new T.Matrix4(), v = v3(0, 0, 0);
    SCREENS.forEach(([x, y, z, yaw, w, h, uv, alive], n) => { m.compose(v3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(0, yaw, 0)), v3(w, h, 1)); const sd = R(); [[-.5, -.5, 0, 0], [.5, -.5, 1, 0], [.5, .5, 1, 1], [-.5, .5, 0, 1]].forEach(q => { v.set(q[0], q[1], 0).applyMatrix4(m); p.push(v.x, v.y, v.z); u.push(q[2], q[3]); r.push(uv[0], uv[1], uv[2], uv[3]); c.push(sd, h, alive) }); ix.push(n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3) });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); g.setAttribute('aR', new T.Float32BufferAttribute(r, 4)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); g.setIndex(ix); const sm = new T.Mesh(g, M.screen); sm.frustumCulled = false; root.add(sm) }
  { const n = PTS.length, p = new Float32Array(n * 3), a = new Float32Array(n * 4), b = new Float32Array(n * 3); PTS.forEach((q, i) => { p.set([q[0], q[1], q[2]], i * 3); a.set([q[3], q[4], q[5], q[6]], i * 4); b.set([q[7], q[8], q[9]], i * 3) });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('aP', new T.BufferAttribute(a, 4)); g.setAttribute('aB', new T.BufferAttribute(b, 3)); const pm = new T.Points(g, M.pts); pm.frustumCulled = false; pm.renderOrder = 9; root.add(pm) }
  let nVox = 0; for (const e of VX.values()) { if (o.addVox) o.addVox(e[0], e[1], e[2], e[3], e[4], -1); nVox++ }
  if (V.power != null) {
    for (const s of rig.segs) {
      s.inten *= V.power;
      for (const binding of s.real) binding[1] *= V.power;
    }
    for (const light of REAL) light.intensity *= V.power;
  }
  rig.update(0, 0, null);

  // ---------------- runtime
  let envs = null, envZone = -1; const one = [], probes = [];
  const level = Object.assign(OUT, {
    variant, root, spawn: V.spawn, lights: REAL, train, interactables: IA, voxelCount: nVox, triangles: Math.round(B.tris()),
    bounds: { min: { x: -64, y: 0, z: -10 }, max: { x: 70, y: 13, z: 31 } },
    voxelMaterials: [M.finish, M.conc, null, M.snow, M.metal], materials: M,
    env: { background: 0x020304, fog: [0x05070b, .011], hemisphere: [0x2c3444, 0x0b0a09, .1], exposure: 1.15, note: 'disable the moon/sun and the street while the level is active' },
    camLift,
    /* per frame. actors: the player position object first, then any other bodies ({x,y,z}, same object each frame). */
    update(dt, t, actors) { dt = Math.min(dt, .1); M.uTime.value = t; const A2 = actors ? (Array.isArray(actors) ? actors : (one[0] = actors, one)) : one.length ? (one.length = 0, one) : one;
      rig.update(dt, t, sound); train.update(dt, t); for (const u of UPD) u.update(dt, t, A2); updDebris(dt); updSparks(dt);
      for (const d of DRIPS) { const n = Math.floor(t * d.rate + d.ph + .75); if (n !== d.n) { if (d.n >= 0) sound('drip', d.p, .5); d.n = n } }
      if (envs && A2[0]) { const z = A2[0].y > 4.5 ? 1 : 0; if (z !== envZone) { envZone = z; for (const m of M.all) m.envMap = envs[z] } } },
    /* bullet / blast impact. point, normal: THREE.Vector3 (normal faces the shooter, may be null). force ~1 bullet, 3+ shotgun/explosion.
       radius (optional) hits everything within it. Returns the kind of thing that reacted, or null. */
    hit(point, normal, force, radius) { force = force == null ? 1 : force; let best = null, bd = radius || .14, any = null; for (const a of IA) { if (a.dead || !a.hit || a.box.isEmpty()) continue; const d = a.box.distanceToPoint(point); if (radius) { if (d < radius) { a.hit(a.pos || point, normal, force * (1 - d / radius * .5)); any = a.kind } } else if (d < bd) { bd = d; best = a } }
      if (best) { best.hit(point, normal, force); return best.kind } return any },
    /* nearest interactable along a ray (bullets do not stop on non-voxel meshes otherwise): returns { dist, point, normal, kind } or null */
    raycast(origin, dir, maxDist) { const ray = new T.Ray(origin, dir), p = v3(0, 0, 0); let best = null, bd = maxDist || 200; for (const a of IA) { if (a.dead || !a.hit || a.box.isEmpty()) continue; if (ray.intersectBox(a.box, p)) { const d = p.distanceTo(origin); if (d < bd) { bd = d; const c = a.box.getCenter(v3(0, 0, 0)), s = a.box.getSize(v3(0, 0, 0)), q = p.clone().sub(c); q.x /= s.x || 1; q.y /= s.y || 1; q.z /= s.z || 1; const ax = Math.abs(q.x), ay = Math.abs(q.y), az = Math.abs(q.z);
            best = { dist: d, point: p.clone(), normal: ax > ay && ax > az ? v3(Math.sign(q.x), 0, 0) : ay > az ? v3(0, Math.sign(q.y), 0) : v3(0, 0, Math.sign(q.z)), kind: a.kind } } } } return best },
    /* raycast + hit in one call; returns the raycast result (or null) */
    shoot(origin, dir, maxDist, force) { const h = level.raycast(origin, dir, maxDist); if (h) level.hit(h.point, h.normal, force); return h },
    /* reflections: renders two cube probes of the level itself (call after the voxel chunks exist) so wet floors mirror the tubes */
    bakeEnv(renderer, scene) { scene = scene || o.scene; const pm = new T.PMREMGenerator(renderer), out = [];
      for (const probe of probes) probe.dispose();
      probes.length = 0;
      for (const p of V.probe) {
        const rt = new T.WebGLCubeRenderTarget(256), cc = new T.CubeCamera(.1, 120, rt);
        cc.position.set(...p); scene.add(cc); cc.update(renderer, scene); scene.remove(cc);
        const probe = pm.fromCubemap(rt.texture);
        probes.push(probe); out.push(probe.texture); rt.dispose();
      }
      pm.dispose();
      envs = out; envZone = -1; for (const m of M.all) { m.envMap = out[0]; m.envMapIntensity = m === M.glass ? .5 : .65; m.needsUpdate = true } return out },
    setPointScale(viewportHeightPx, fovDeg) { M.pts.uniforms.uScale.value = viewportHeightPx * .5 / Math.tan((fovDeg || 70) * Math.PI / 360) },
    dispose() {
      o.scene.remove(root);
      if (Station.current === level) Station.current = null;
      const materials = new Set(M.all), textures = new Set(M.textures);
      // Story furniture shares GLB buffers and textures across locations.
      for (const a of IA) if (a.sharedModel) a.sharedModel.parent.remove(a.sharedModel);
      root.traverse(q => {
        if (q.geometry) q.geometry.dispose();
        if (q.isInstancedMesh) q.dispose();
        if (q.material) materials.add(q.material);
      });
      for (const m of materials) {
        if (m.map) textures.add(m.map);
        m.dispose();
      }
      for (const texture of textures) texture.dispose();
      for (const probe of probes) probe.dispose();
    }
  });
  Station.current = level;
  return level;
};
/* conveniences that forward to the level built last: Station.hit(point, normal, force[, radius]), Station.update(dt, t, actors), Station.raycast(origin, dir, max) */
Station.current = null;
Station.hit = (p, n, f, r) => Station.current ? Station.current.hit(p, n, f, r) : null;
Station.update = (dt, t, a) => { if (Station.current) Station.current.update(dt, t, a) };
Station.raycast = (o, d, m) => Station.current ? Station.current.raycast(o, d, m) : null;

// ------------------------------------------------------------------ variants: one kit, three places
const bayPat = (i, s) => s ? ['shutter', 'glass', 'shutter', 'screen', 'shutter', 'glass', 'shutter', 'shutter'][i % 8] : ['glass', 'shutter', 'blank', 'shutter', 'glass', 'shutter', 'screen', 'shutter'][i % 8];
const VARIANTS = Station.variants = {
  bayview: { name: 'Bayview', way: ['Sheppard Subway', 'Westbound to Sheppard-Yonge'], way2: ['Sheppard Subway', 'Eastbound to Don Mills'], street: 'Bayview Ave', dest: 'SHEPPARD-YONGE', accent: [1.9, .12, .85], accentCss: '#c2187f', triCss: '#3fae49', nameBg: '#e9e9e6', nameFg: '#111',
    split: 3, tile: [1 / 3, 1 / 3, 0, 0], tileCol: [.8, .81, .82], grout: [.4, .41, .41], wet: [.5, .3, 1, 0],
    floors: { B: ['cfloor', .4, 0, .5, .3, [2.3, 2.33, 2.38]], C: ['mosaic', .3, .2, .45, .3, [1.55, 1.52, 1.46]], joint: [.5, 0, 0, 0] },
    plat: { L: 34, W: 8, H: 4, old: false, wallCol: 0xffffff, cuts: [0, .3, .38, .72, 1], modes: ['ok', 'flick', 'buzz', 'ok'], modes2: ['buzz', 'dying'], emerg: [[-12, 7.5], [22, 7.5]], skip: [2, 17], cols: [[-23, 2], [-9, 2], [22, 2]], posters: [-27, -15, 20, 28], benches: [-19, 25], bins: [[-13, 7.5], [18.5, 7.5], [-30, 7.4]], vends: [28.5], hangs: [[-3, 3.6, 'wayUp'], [16, 3.6, 'wayUp']] },
    geo: { sx0: 4, sx1: 9, esc: [[4, 6]], elevX: 12, mx0: -4, mx1: 16, mz1: 29, gz: 23, gate: [4, 10], booth: 11, cz0: 24, cz1: 29, cx1: 57, wallCol: 0xffffff, corrCol: 0xf4f4f0, mezzModes: ['ok'], stairMode: 'buzz', corrCuts: [0, .3, .42, .75, 1], corrModes: ['ok', 'flick', 'ok', 'dying'], corrSigns: 2, shopLit: .4, stairSnow: 10, bay: bayPat },
    spawn: { x: -24, y: 1, z: 4, yaw: -Math.PI / 2 }, probe: [[-10, 2.5, 4], [30, 7.5, 26.5]], trainAuto: false },
  line2: { name: 'Chester', way: ['Bloor–Danforth', 'Eastbound to Kennedy'], way2: ['Bloor–Danforth', 'Westbound to Kipling'], street: 'Chester Ave', dest: 'KENNEDY', accent: [2.1, .2, .14], accentCss: '#1f9a50', triCss: '#1f9a50', nameBg: '#efe9d2', nameFg: '#1d5a34',
    split: 3, tile: [.3, .15, 1, 0], tileCol: [.86, .82, .66], grout: [.42, .4, .34], wet: [.47, .3, 1, 0],
    floors: { B: ['dtile', .5, .65, .75, .7, [3.0, 2.3, 2.05]], C: ['mosaic', .3, .2, .5, .3, [1.4, 1.38, 1.3]], joint: [0, 0, 0, 0] },
    plat: { L: 34, W: 8, H: 4, old: true, wallCol: 0xfff8ea, bands: [[4, 0x4fae70], [1, 0xc8c2b0]], cuts: [0, .22, .3, .6, .7, 1], modes: ['ok', 'flick', 'ok', 'dying', 'buzz'], modes2: ['buzz'], emerg: [[1, 5], [-20, 7.5], [23, 7.5]], skip: [2, 10], cols: [], posters: [-28, -20, -11, 14, 22, 29], benches: [-16, -5, 19], bins: [[-10, 7.5], [13, 7.5], [27, 6]], vends: [-24], hangs: [[-15, 5, 'wayUp'], [11.5, 5, 'wayUp'], [-27, 5, 'wayTrains']] },
    geo: { sx0: 4, sx1: 8, esc: [], elevX: 0, mx0: -2, mx1: 12, mz1: 25, gz: 21, gate: [4, 9], booth: 9, cz0: 20, cz1: 25, cx1: 28, wallCol: 0xfff8ea, corrCol: 0xfff8ea, mezzModes: ['buzz'], stairMode: 'ok', corrCuts: [0, 1], corrModes: ['flick'], corrSigns: 1, shopLit: .3, stairSnow: 14, bay: (i, s) => s ? (i % 2 ? 'blank' : 'shutter') : (i % 2 ? 'shutter' : 'screen') },
    spawn: { x: -22, y: 1, z: 5, yaw: -Math.PI / 2 }, probe: [[-6, 2.5, 5], [18, 7.5, 22.5]], trainAuto: true },
  path: { name: 'Concourse', way: ['Underground walkway', 'Street level'], way2: ['Underground walkway', 'Food court'], street: 'King St W', dest: '', accent: [1.9, .12, .85], accentCss: '#c2187f', triCss: '#c2187f', nameBg: '#e9e9e6', nameFg: '#111',
    split: 3, tile: [1.0, .5, 1, 0], tileCol: [.74, .7, .64], grout: [.3, .28, .25], wet: [.45, .22, 1, 0],
    floors: { B: ['mosaic', .22, .3, .3, .22, [2.3, 2.2, 2.05]], C: ['mosaic', .22, .3, .3, .22, [2.3, 2.2, 2.05]], joint: [1, 1, 0, 0] },
    hall: { x0: -22, x1: 14, wallCol: 0xf2ece0, shut: i => [0, .5, 0, 1.2, 0][i % 5], clear: [0, 11], pillars: [[-11, -4], [3, -4]], bins: [[-21.5, 7.5], [13.4, 4.5], [-6, 7.5]], planters: [[-20, 6.9], [10.5, 6.9]], signX: 5.5 },
    geo: { sx0: 2, sx1: 9, esc: [[2, 4], [7, 9]], elevX: 0, mx0: -6, mx1: 16, mz1: 29, gate: null, cz0: 24, cz1: 29, cx1: 57, wallCol: 0xf2ece0, corrCol: 0xf2ece0, mezzModes: ['ok'], stairMode: 'ok', corrCuts: [0, .22, .34, .62, .74, 1], corrModes: ['ok', 'flick', 'ok', 'dying', 'buzz'], corrSigns: 3, shopLit: .7, stairSnow: 0,
      bay: (i, s) => s ? ['glass', 'glass', 'screen', 'glass', 'shutter', 'glass', 'glass', 'blank'][i % 8] : ['glass', 'shutter', 'glass', 'glass', 'screen', 'glass', 'shutter', 'glass'][i % 8] },
    spawn: { x: -15, y: 1, z: 3.5, yaw: -Math.PI / 2 }, probe: [[-6, 2.5, 2], [30, 7.5, 26.5]], trainAuto: false }
};

/* optional: tiny procedural WebAudio synth for the onSound events, so every interaction has a sound even before real samples exist.
   const snd = Station.makeSynth(audioCtx, destinationNode, () => listenerPosition);  then pass onSound: snd */
Station.makeSynth = function (ctx, dest, listener) { dest = dest || ctx.destination; let nb = null;
  const noise = () => { if (!nb) { nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1 } const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true; return s };
  const env = (g, t, a, d, v) => { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0005, t + a + d) };
  const N = (v, f, q, a, d, type, f2) => { const t = ctx.currentTime, s = noise(), fl = ctx.createBiquadFilter(), g = ctx.createGain(); fl.type = type || 'bandpass'; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + a + d); fl.Q.value = q; env(g, t, a, d, v); s.connect(fl); fl.connect(g); g.connect(dest); s.start(t); s.stop(t + a + d + .05) };
  const O = (v, f, a, d, type, f2) => { const t = ctx.currentTime, s = ctx.createOscillator(), g = ctx.createGain(); s.type = type || 'sine'; s.frequency.setValueAtTime(f, t); if (f2) s.frequency.exponentialRampToValueAtTime(f2, t + a + d); env(g, t, a, d, v); s.connect(g); g.connect(dest); s.start(t); s.stop(t + a + d + .05) };
  const P = { tube_pop: v => { N(v * .7, 3200, 1, .002, .12, 'highpass'); O(v * .3, 180, .002, .18, 'square', 60) }, tube_buzz: v => O(v * .05, 120, .005, .12, 'sawtooth'), glass_crack: v => { N(v * .5, 5200, 3, .001, .07); O(v * .15, 2400, .001, .05, 'triangle', 900) }, glass_break: v => { N(v * .9, 4200, .8, .002, .5, 'highpass'); N(v * .5, 900, 1, .002, .2); for (let i = 0; i < 5; i++) setTimeout(() => O(v * .1, 2500 + Math.random() * 4000, .001, .09, 'triangle'), 60 + i * 70) },
    glass_tinkle: v => O(v * .12, 3000 + Math.random() * 4000, .001, .08, 'triangle'), metal_ping: v => { O(v * .25, 1400 + Math.random() * 900, .001, .35, 'triangle'); N(v * .3, 2600, 6, .001, .06) }, door_hit: v => { N(v * .6, 300, 1.2, .002, .16); O(v * .3, 95, .002, .2) }, door_push: v => N(v * .3, 420, 4, .04, .35, 'bandpass', 700), door_creak: v => O(v * .06, 310, .05, .5, 'sawtooth', 520),
    door_slam: v => { N(v * .9, 180, .9, .002, .22, 'lowpass'); O(v * .5, 70, .002, .25) }, turnstile: v => { N(v * .5, 1500, 5, .001, .05); O(v * .25, 210, .001, .09, 'square') }, sign_creak: v => O(v * .07, 640, .03, .4, 'sawtooth', 470), sign_snap: v => { N(v * .6, 2400, 2, .001, .05); O(v * .3, 500, .001, .12, 'square', 200) }, sign_fall: v => N(v * .25, 700, .7, .08, .35, 'bandpass', 1600),
    sign_crash: v => { N(v, 420, .7, .002, .4, 'lowpass'); O(v * .4, 880, .001, .5, 'triangle', 300) }, vend_hit: v => { N(v * .6, 240, 1, .002, .2, 'lowpass'); O(v * .2, 130, .002, .3, 'square') }, vend_clunk: v => { setTimeout(() => { N(v * .5, 600, 2, .002, .08); O(v * .3, 160, .002, .1) }, 180) }, vend_crash: v => { N(v, 160, .6, .003, .7, 'lowpass'); O(v * .6, 55, .003, .6); N(v * .5, 3200, 1, .002, .3, 'highpass') },
    bin_crash: v => { N(v * .8, 520, 1.5, .002, .35); O(v * .3, 240, .002, .4, 'triangle', 120) }, chair_clatter: v => { for (let i = 0; i < 3; i++) setTimeout(() => N(v * .5, 1200 + i * 300, 3, .001, .06), i * 80) }, table_crash: v => { N(v * .8, 330, 1, .002, .3); O(v * .3, 520, .001, .4, 'triangle', 200) }, prop_bump: v => N(v * .4, 260, 1, .002, .12, 'lowpass'), prop_rock: v => N(v * .3, 200, 1, .002, .1, 'lowpass'),
    button_click: v => { O(v * .3, 1900, .001, .03, 'square'); N(v * .2, 3000, 3, .001, .02) }, elevator_ding: v => { O(v * .3, 1318, .003, .9); O(v * .2, 1046, .003, 1.1) }, elevator_door: v => N(v * .25, 500, 1.5, .25, 1.0, 'bandpass', 260), elevator_thud: v => N(v * .5, 120, .8, .003, .2, 'lowpass'), elevator_dead: v => O(v * .2, 98, .01, .5, 'sawtooth'),
    shutter_rattle: v => { for (let i = 0; i < 6; i++) setTimeout(() => N(v * .5, 900 + Math.random() * 1400, 4, .001, .07), i * 45) }, screen_zap: v => { N(v * .5, 5000, 2, .001, .15, 'highpass'); O(v * .15, 60, .001, .25, 'sawtooth') }, drip: v => O(v * .08, 1500, .001, .05, 'sine', 700),
    train_approach: v => N(v * .35, 90, .7, 2.5, 6, 'lowpass', 240), train_horn: v => { O(v * .16, 311, .05, 1.1, 'sawtooth'); O(v * .16, 370, .05, 1.1, 'sawtooth') }, train_rumble: v => { N(v * .8, 70, .6, 1.5, 7, 'lowpass', 140); O(v * .3, 42, 1, 6, 'sine') }, train_screech: v => { O(v * .09, 2900, .4, 3.2, 'sawtooth', 2100); N(v * .2, 3400, 9, .3, 3, 'bandpass', 2500) },
    train_hiss: v => N(v * .4, 5200, .6, .03, 1.4, 'highpass'), door_chime: v => { O(v * .2, 880, .004, .28); setTimeout(() => O(v * .2, 698, .004, .28), 260); setTimeout(() => O(v * .2, 587, .004, .5), 520) }, train_doors: v => { N(v * .4, 700, 1.2, .1, .9, 'bandpass', 380); setTimeout(() => N(v * .5, 150, 1, .002, .14, 'lowpass'), 1000) }, train_depart: v => { N(v * .6, 80, .7, 1.2, 8, 'lowpass', 300); O(v * .12, 190, .8, 6, 'sawtooth', 640) } };
  return function (name, pos, vol) { if (!P[name] || ctx.state !== 'running') return; let v = vol == null ? 1 : vol; if (listener && pos) { const l = listener(), d = Math.hypot(pos.x - l.x, pos.y - l.y, pos.z - l.z); v *= 1 / (1 + d * d / 90) } if (v > .01) P[name](v) } };

window.Station = Station;
})();
