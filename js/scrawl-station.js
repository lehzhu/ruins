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
     train_approach train_horn train_rumble train_screech train_hiss door_chime train_doors train_depart gate_open gate_close plastic_knock wood_knock
     card_thud card_tear crate_break paper_flop bucket_slosh prop_scrape.   Station.makeSynth() plays them all.

   PHYSICS CONTRACT (for js/phys.js).  Voxels stay the only destructible structure; everything else a body can bump into is listed here.
     level.colliders   [{ min:[x,y,z], max:[x,y,z], kind, material }]  axis-aligned solids: benches, bolted cabinets, fare gate cabinets, collector booth,
                       barriers and railings, stair handrails and balustrades (stepped thin boxes), escalator sides, sign and lamp posts, curtain-wall
                       glass and mullions, grilles, fences, lift fronts.  Entries with dynamic:true are moving blockers whose min / max are GETTERS
                       refreshed every frame by level.update(): swing door leaves (two boxes per leaf), fare gate paddles (one per aisle), lift doors,
                       breakable glass panes.  While not blocking they report enabled === false and a zero-size box at y = -1000.
                       A dynamic entry may have push(px, pz, dx, dz, strength): call it when a body presses on it and the door / paddle swings that way.
     level.props       [{ id, object, shape:'box'|'cyl', half:[hx,hy,hz], mass, material:'metal'|'plastic'|'wood'|'glass'|'paper'|'cardboard', breakable, hp }]
                       object is a standalone THREE.Mesh already in the scene, geometry centred on its origin; 'cyl' = axis along local y, radius half[0].
                       After phys registers a prop it owns object.position / quaternion; this file never moves a prop.
     level.onPropEvent(id, kind, data)   phys reports what happened so the level can react (sound through onSound, spills, puddles, breakage):
                       'impact' { speed | impulse, point }   'topple'   'upright'   'shot' { point, normal, force }   'break'   'pickup'   'drop'   'throw'   'scrape' { speed }
                       Returns true when the prop is now broken (hidden; prop.broken === true): drop its body.  A topple is also detected here from the mesh tilt.
     level.hooks.propHit = (prop, point, normal, force)   optional: receive bullet / blast hits that level.hit() lands on a prop.  If unset the level
                       applies the damage itself (breakable props only) and plays the reaction.
     level.train.colliders()   current world AABBs of the car bodies: floors, roofs, walls between doorways, door leaves (the platform-side ones are
                       left out once train.doors > 0.5, so a body can step aboard), nose and cab bulkheads, gangway sides, seats, poles.  [] when away.
                       level.train.floorY = car floor height (1.03; platform is 1.0).   train.speed = m/s along x.   train.doorways() = door centre x's.
                       train.inside(x, y, z) -> boolean.
     level.surfaceAt(x, z, y)  'tile' | 'terrazzo' | 'metal_grate' | 'rubber' | 'concrete' under a point (y = feet height, optional).
     level.art         [{ name, eye:[x,y,z], look:[x,y,z] }]  where to stand to see each anamorphic drawing resolve.   level.ready  Promise (lettering font). */
(function () {
'use strict';
const Station = {}, MAXSL = 40;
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
function Atlas(size, high) { high = high || size; const mk = () => { const c = document.createElement('canvas'); c.width = size; c.height = high; return c };
  this.S = size; this.H = high; this.c = mk(); this.e = mk(); this.g = this.c.getContext('2d'); this.ge = this.e.getContext('2d'); this.ge.fillStyle = '#000'; this.ge.fillRect(0, 0, size, high);
  this.g.fillStyle = '#1a1a1c'; this.g.fillRect(0, 0, size, high); this.x = 0; this.y = 0; this.rowH = 0;
  this.white = this.sign(16, 16, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h) }, 0); const W = this.white, mu = (W[0] + W[2]) / 2, mv = (W[1] + W[3]) / 2; this.white = [mu, mv, mu, mv] }
// draw(g,w,h) paints a w*h px sign; lit 0..1 = how much of it is self-lit (copied into the emissive map). returns uv rect
Atlas.prototype.sign = function (w0, h0, draw, lit, sc) { sc = sc || 1; const w = Math.round(w0 * sc), h = Math.round(h0 * sc), pad = 4, sh = this.shelves || (this.shelves = []); let S0 = null; for (const q of sh) if (h <= q.h && h > q.h * .4 && q.x + w + pad <= this.S) { S0 = q; break }
  if (!S0) { S0 = { x: 0, y: this.y, h }; this.y += h + pad; sh.push(S0) } const x = S0.x + 2, y = S0.y + 2; S0.x += w + pad;
  if (y + h > this.H) { console.warn('station atlas full'); return this.white }
  const r = { x, y, w, h, w0, h0, draw, lit, sc }; (this.recs || (this.recs = [])).push(r); this.paint(r);
  const S = this.S, H = this.H, i = .5; return [(x + i) / S, 1 - (y + h - i) / H, (x + w - i) / S, 1 - (y + i) / H] };
Atlas.prototype.paint = function (r) { const g = this.g; g.save(); g.translate(r.x, r.y); g.beginPath(); g.rect(0, 0, r.w, r.h); g.clip(); g.scale(r.sc, r.sc); r.draw(g, r.w0, r.h0); g.restore();
  this.ge.fillStyle = '#000'; this.ge.fillRect(r.x, r.y, r.w, r.h); if (r.lit) { this.ge.globalAlpha = r.lit; this.ge.drawImage(this.c, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h); this.ge.globalAlpha = 1 } };
/* repaint every sign (called once the bundled station typeface has loaded) */
Atlas.prototype.redraw = function () { for (const r of this.recs || []) this.paint(r); if (this.t) for (const t of this.t) t.needsUpdate = true };
Atlas.prototype.tex = function () { const a = new T.CanvasTexture(this.c), b = new T.CanvasTexture(this.e); a.encoding = b.encoding = T.sRGBEncoding; a.anisotropy = b.anisotropy = 8; this.t = [a, b]; return this.t };
const FONT = '"Helvetica Neue",Helvetica,Arial,"Liberation Sans",sans-serif';
/* station-name lettering: Jost (SIL OFL, assets/station/fonts) stands in for the TTC's Toronto Subway face; geometric fallbacks until it loads */
const SFONT = '"StationSub","Jost","Futura","Century Gothic","Avenir Next","URW Gothic",' + FONT;
function txt(g, s, x, y, px, col, align, weight) { g.font = (weight || 700) + ' ' + px + 'px ' + FONT; g.fillStyle = col; g.textAlign = align || 'left'; g.textBaseline = 'middle'; g.fillText(s, x, y) }
/* tracked capitals in the station face. tr = extra advance per letter as a fraction of px */
function stxt(g, s, x, y, px, col, align, weight, tr) { g.font = (weight || 500) + ' ' + px + 'px ' + SFONT; g.fillStyle = col; g.textBaseline = 'middle'; g.textAlign = 'left'; s = s.toUpperCase(); const sp = (tr == null ? .12 : tr) * px; let w = -sp; for (const ch of s) w += g.measureText(ch).width + sp;
  let cx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x; for (const ch of s) { g.fillText(ch, cx, y); cx += g.measureText(ch).width + sp } return w }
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
 float tz=vWP.y<uSplit?uFT.z:uFT.w; if(tz>0.){vec2 c1=suv*38.;vec2 i1=floor(c1);float h1=sHash(i1);vec2 o1=vec2(sHash(i1+7.3),sHash(i1+3.1))-.5;
  float ch=smoothstep(.36,.22,length(fract(c1)-.5-o1*.4))*step(.4,h1)*clamp(.014/(sFw+1e-5),0.,1.);vec3 cc=mix(vec3(.3,.29,.27),vec3(1.2,1.16,1.05),step(.7,h1));cc=mix(cc,vec3(.85,.55,.32),step(.94,h1));
  sAlb=mix(sAlb,dot(sAlb,vec3(.3333))*cc,ch*tz);sR=mix(sR,sR*.8,tz);}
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
function makeMaterials(aurl, rig, atlasTex, V) {
  const L = new T.TextureLoader(), cache = {}, tex = (p, srgb) => { if (cache[p]) return cache[p]; const t = L.load(aurl(p)); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; if (srgb) t.encoding = T.LinearEncoding; return cache[p] = t };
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
  M.art = std({ roughness: .32, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  M.puddle = std({ vertexColors: false, color: 0x15181b, transparent: true, opacity: .62, roughness: .05, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  M.car = std({ map: atlasTex[0], roughness: .5, metalness: .25 });
  M.paddle = std({ vertexColors: false, color: 0xbfd4dc, transparent: true, opacity: .14, roughness: .12, metalness: 0, depthWrite: false, side: T.DoubleSide });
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
  const variant = VARIANTS[o.variant] ? o.variant : 'bayview', V = VARIANTS[variant], R = rng(o.seed || 11), VT = o.VT || { BRICK: 0, CONC: 1, GLASS: 2, SNOW: 3, METAL: 4 };
  const aurl = o.aurl || (p => p), solid = o.solid || null, sound = (n, p, v) => { if (o.onSound) o.onSound(n, p, v == null ? 1 : v) };
  const root = new T.Group(); root.name = 'station-' + variant; o.scene.add(root);
  const B = new Batch(), A = new Atlas(2048, V.real ? 2048 : 4096), rig = new Rig(), M = makeMaterials(aurl, rig, A.tex(), V), W0 = A.white; B.kuv = { prop: W0, stain: W0 };
  if (typeof FontFace !== 'undefined' && typeof document !== 'undefined' && document.fonts && !Station._font) Station._font = Promise.all([500, 600].map(w => new FontFace('StationSub', 'url(' + aurl('assets/station/fonts/Jost-' + w + '.woff2') + ')', { weight: '' + w }).load().then(f => { document.fonts.add(f); return f }))).catch(e => { console.warn('station: lettering font not loaded', e); return null });
  const fontReady = (Station._font || Promise.resolve(null)).then(f => { if (f) A.redraw(); return true });
  const IA = [], UPD = [], PTS = [], DRIPS = [], REAL = [], OUT = { enemySpawns: [], waypoints: [], shopSpots: [], navBoxes: [] };
  const v3 = (x, y, z) => new T.Vector3(x, y, z);

  // ---------------- PHYSICS CONTRACT (see header): static colliders, dynamic colliders (doors, gates), surface zones, dynamic props
  const COL = [], PROPS = [], PROPMAP = {}, SURF = [], HOOK = {};
  /* static solid box for anything non-voxel a body should bump into */
  const solidBox = (x0, y0, z0, x1, y1, z1, kind, material) => { const c = { min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)], kind: kind || 'solid', material: material || 'metal' }; COL.push(c); return c };
  /* moving blocker (door leaf, gate paddle, lift door). min / max are getters over arrays rewritten every frame; while not blocking the box is
     zero-size far below the level and enabled is false.  push(px, pz, dx, dz, strength) lets a body shove it. */
  const dynBox = (kind, material) => { const mn = [0, -1e3, 0], mx = [0, -1e3, 0], c = { kind, material: material || 'metal', dynamic: true, enabled: false, disabled: true, push: null,
      set(x0, y0, z0, x1, y1, z1) { mn[0] = Math.min(x0, x1); mn[1] = Math.min(y0, y1); mn[2] = Math.min(z0, z1); mx[0] = Math.max(x0, x1); mx[1] = Math.max(y0, y1); mx[2] = Math.max(z0, z1); c.enabled = true; c.disabled = false },
      off() { mn[0] = mn[2] = mx[0] = mx[2] = 0; mn[1] = mx[1] = -1e3; c.enabled = false; c.disabled = true } };
    Object.defineProperty(c, 'min', { get: () => mn, enumerable: true }); Object.defineProperty(c, 'max', { get: () => mx, enumerable: true }); COL.push(c); return c };
  /* floor material zone for footsteps: first match wins, so register small zones before large ones */
  const surf = (x0, z0, x1, z1, y0, y1, mat) => SURF.push([Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), y0, y1, mat]);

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

  /* swing door: hinge at (x,y,z); closed leaf extends w along (cos yaw, 0, -sin yaw); pushed open by bodies and bullets, spring-closes.
     Its leaf is exported as two moving collider boxes (a.colliders) that follow the swing, so a closed door blocks and an open one does not;
     collider.push(px, pz, dx, dz, strength) shoves the leaf the way the body is moving. */
  function addDoor(x, y, z, yaw, w, h, col, opt) { opt = opt || {}; const g = new T.Group(); g.position.set(x, y, z); g.rotation.y = yaw;
    const m = part(b => { b.box('p', 0, .02, -.025, w, h, .025, col, [.75, 1], W0); b.box('p', .04, .06, -.032, w - .04, h * .44, .032, col, [.6, .85], W0); b.box('p', .04, h * .5, -.032, w - .04, h - .06, .032, col, [.8, .95], W0);
      if (opt.glass) { b.box('p', w * .2, h * .55, -.034, w * .8, h * .9, .034, 0x10161a, null, W0) } b.box('p', w - .16, h * .47, -.07, w - .05, h * .5, .07, 0xb9bcc0, null, W0); b.box('p', w - .12, h * .44, -.06, w - .09, h * .53, .06, 0xb9bcc0, null, W0);
      if (opt.bars) { for (let u = .08; u < w - .04; u += .11) b.cyl('p', u, .05, 0, u, h - .05, 0, .012, 0x8c9096, 5) }
      if (opt.kick) b.box('p', .03, .03, -.034, w - .03, .28, .034, 0xa8acb2, null, W0);
      if (opt.uv) { b.quad('p', w * .5, h * .78, .036, opt.sw || .3, opt.sh || .2, 0, opt.uv); b.quad('p', w * .5, h * .78, -.036, opt.sw || .3, opt.sh || .2, Math.PI, opt.uv) } }, opt.mat);
    g.add(m); root.add(g); const n = v3(Math.sin(yaw), 0, Math.cos(yaw)), sp = v3(Math.cos(yaw), 0, -Math.sin(yaw)), c = v3(x, y + h / 2, z).addScaledVector(sp, w / 2);
    const lim = opt.lim || [-1.55, 1.55], cb = [dynBox('door', 'metal'), dynBox('door', 'metal')];
    const a = reg({ kind: 'door', box: new T.Box3().setFromCenterAndSize(c, v3(Math.abs(sp.x) * w + .5, h, Math.abs(sp.z) * w + .5)), ang: 0, om: 0, pos: c, group: g, colliders: cb, locked: !!opt.locked,
      shove(px, pz, dx, dz, s) { if (this.locked) return; const d = dx * n.x + dz * n.z; this.om += (d < 0 ? 1 : -1) * clamp(s == null ? 1 : s, 0, 6) },
      hit(p, nn, f) { const s = (nn ? nn.dot(n) : 1) >= 0 ? 1 : -1; if (!this.locked) this.om += s * (1.2 + f * 1.6); sound('door_hit', p, .8); sparks(p, 3, nn, null, 2) },
      update(dt, t, actors) { let tg = 0, push = false; if (!this.locked) for (const q of actors) { const rx = q.x - x, rz = q.z - z, al = rx * sp.x + rz * sp.z, d = rx * n.x + rz * n.z; if (al > -.25 && al < w + .3 && Math.abs(d) < .95 && q.y - y > -1 && q.y - y < h) { tg = (d > 0 ? 1 : -1) * clamp((1 - Math.abs(d)) / .5, 0, 1) * 1.5; push = true; break } }
        const acc = push ? (tg - this.ang) * 34 - this.om * 7 : (0 - this.ang) * 5 - this.om * 1.6; const om0 = this.om, a0 = this.ang; this.om += acc * dt; this.ang += this.om * dt;
        if (this.ang < lim[0]) { this.ang = lim[0]; this.om *= -.3 } if (this.ang > lim[1]) { this.ang = lim[1]; this.om *= -.3 }
        if (Math.abs(this.om) > 1 && Math.abs(om0) <= 1) sound(push ? 'door_push' : 'door_creak', c, .7);
        if (!push && a0 * this.ang <= 0 && a0 !== 0 && Math.abs(this.om) > .5) { sound('door_slam', c, clamp(Math.abs(this.om) * .5, .2, 1)); this.om *= .25; this.ang = 0 }
        if (Math.abs(this.ang) < 1e-4 && Math.abs(this.om) < 1e-3) { this.ang = 0; this.om = 0 } g.rotation.y = yaw + this.ang; this.sync() },
      sync() { const th = yaw + this.ang, ux = Math.cos(th), uz = -Math.sin(th); for (let k = 0; k < 2; k++) { const t0 = k * w / 2, t1 = (k + 1) * w / 2; cb[k].set(x + ux * t0 - .035, y, z + uz * t0 - .035, x + ux * t1 + .035, y + h, z + uz * t1 + .035) } } });
    cb[0].push = cb[1].push = (px, pz, dx, dz, s) => a.shove(px, pz, dx, dz, s); cb[0].owner = cb[1].owner = a; a.sync(); return a }

  /* tripod turnstile across a lane running along z at (x,y,z): spins with whoever walks through, clunks at each third */
  function addTurnstile(x, y, z) { const g = new T.Group(); g.position.set(x - .32, y + .92, z); const tilt = new T.Quaternion().setFromAxisAngle(v3(0, 0, 1), -Math.PI / 4), q = new T.Quaternion();
    const m = part(b => { b.add('p', new T.CylinderGeometry(.09, .11, .14, 10), new T.Matrix4(), 0x9da1a6, null, W0); for (let i = 0; i < 3; i++) { const a = i / 3 * 6.283, d = v3(Math.cos(a) * .7071, .7071, Math.sin(a) * .7071); b.cyl('p', d.x * .06, d.y * .06, d.z * .06, d.x * .62, d.y * .62, d.z * .62, .02, 0xc9ccd0, 8) } }, M.stain);
    g.add(m); root.add(g); B.box('stain', x - .62, y, z - .55, x - .34, y + 1.0, z + .55, 0x8e9297, [.6, 1], W0); B.box('prop', x - .6, y + 1.0, z - .5, x - .36, y + 1.02, z + .5, 0x1b1d21, null, W0);
    B.quad('prop', x - .48, y + 1.025, z + .3, .14, .14, 0, SG.go, null, -Math.PI / 2);
    solidBox(x - .62, y, z - .55, x - .34, y + 1.0, z + .55, 'turnstile', 'metal'); SURF.unshift([x - .7, z - .55, x + .4, z + .55, y - .2, y + .3, 'metal_grate']); let prev = null; const c = v3(x, y + .9, z); reg({ kind: 'turnstile', box: bx3(x - .62, y, z - .55, x + .3, y + 1.15, z + .55), ang: 0, om: 0, det: 0, pos: c,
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
    const gt = (a, b) => Math.abs(b - a) < .06 ? .03 : 0, gc = dynBox('glass', 'glass'); gc.set(Math.min(x0, x1) - gt(x0, x1), y0, Math.min(z0, z1) - gt(z0, z1), Math.max(x0, x1) + gt(x0, x1), y1, Math.max(z0, z1) + gt(z0, z1));
    const a = reg({ kind: 'glass', box, hp: 2, pos: c, mesh: m, collider: gc,
      shatter(p, nn) { this.dead = true; m.visible = false; gc.off(); sound('glass_break', p || c, 1); const n = Math.min(26, Math.round(8 + area * 7)); for (let i = 0; i < n; i++) spill(v3(lerp(x0, x1, Math.random()), lerp(y0, y1, Math.random()), lerp(z0, z1, Math.random())), nn ? { x: -nn.x * .6, z: -nn.z * .6 } : {}, 1, [0xbfe0e8, 0xe6f4f8, 0x9fc4cc], .03, .11, 1.6, true); DB.forEach(d => { if (d && !d.snd) d.snd = 'glass_tinkle' }) },
      hit(p, nn, f) { if (this.dead) return; this.hp -= f >= 3 ? 2 : 1; if (this.hp <= 0) this.shatter(p, nn); else { m.material = M.glassCrack; sound('glass_crack', p, .9); spill(p, nn || {}, 3, [0xe6f4f8], .015, .04, 1.2, true) } },
      update(dt, t, actors) { if (this.dead || this.hp > 1) return; for (const q of actors) if (q.x > box.min.x - .3 && q.x < box.max.x + .3 && q.z > box.min.z - .3 && q.z < box.max.z + .3 && q.y + 1.5 > box.min.y && q.y < box.max.y) { this.shatter(v3(q.x, q.y + 1, q.z)); break } } }); return a }


  // ---------------- signage (all canvas; generic pictograms only, no transit or brand marks)
  const SG = {}, AC = V.accentCss;
  SG.go = A.sign(32, 32, (g, w, h) => { g.fillStyle = '#0a0c0d'; g.fillRect(0, 0, w, h); arrow(g, 16, 16, 20, -Math.PI / 2, '#35e07a') }, .9);
  SG.vend = A.sign(256, 500, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#2a1030'); gr.addColorStop(1, '#0a1626'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = '#05070a'; g.fillRect(14, 70, w - 70, h - 170);
    const cs = ['#d0222c', '#2a66d0', '#e0e0e4', '#e6a820', '#22a866', '#b030c0']; for (let r = 0; r < 5; r++) { g.fillStyle = '#1a2230'; g.fillRect(14, 70 + r * 66 + 56, w - 70, 6); for (let c = 0; c < 6; c++) { if (R() < .22) continue; g.fillStyle = cs[Math.floor(R() * 6)]; g.fillRect(22 + c * 29, 70 + r * 66 + 14, 20, 42); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(24 + c * 29, 70 + r * 66 + 16, 4, 38) } }
    txt(g, 'COLD DRINKS', w / 2, 36, 30, '#f4f6ff', 'center', 800); g.fillStyle = '#10141a'; g.fillRect(w - 50, 90, 38, 150); g.fillStyle = '#35e07a'; g.fillRect(w - 44, 100, 26, 12); for (let i = 0; i < 9; i++) { g.fillStyle = '#2a3038'; g.fillRect(w - 44 + (i % 3) * 9, 124 + Math.floor(i / 3) * 10, 7, 7) }
    g.fillStyle = '#05070a'; g.fillRect(30, h - 80, w - 100, 50); grime(g, w, h, R, 30, .25) }, .75, .75);
  SG.bin = A.sign(96, 96, (g, w, h) => { g.fillStyle = '#3f464e'; g.fillRect(0, 0, w, h); txt(g, 'WASTE', w / 2, h / 2, 24, '#d8dadc', 'center') }, 0);
  const bandSign = (name, l1, l2, dir) => A.sign(1024, 80, (g, w, h) => { g.fillStyle = '#14161a'; g.fillRect(0, 0, w, h); if (l1) { arrow(g, 40, h / 2, 34, dir || Math.PI, '#f2f2f2'); txt(g, l1, 78, 20, 21, '#f2f2f2', 'left', 400); txt(g, l2, 78, 52, 31, '#f2f2f2', 'left', 700) }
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
  SG.shops = V.real ? [] : [shop('KOVA COFFEE', 'espresso · pastry', '#20140c', '#f0c890', .7), shop('NORTHLIGHT PHARMACY', null, '#0c2a22', '#d8fff0', .5), shop('SIX NOODLE', 'hand pulled · open late', '#5a0c10', '#ffe9c0', .8), shop('TUCK SHOP', 'news · lotto · transit fares', '#10182a', '#e8ecff', .25),
    shop('DRY CLEAN + KEYS', null, '#e4e0d4', '#1a1a1a', .15), shop('VOLT MOBILE', 'repairs while you wait', '#1a0826', '#ff7ad8', .8), shop('HARBOUR GRILL', 'burgers · poutine', '#261a08', '#ffc23a', .6), shop('GREENHOUSE SALADS', null, '#0e2410', '#bff0a0', .3)];
  const ad = (bg0, bg1, big, small, fg) => A.sign(256, 448, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, bg0); gr.addColorStop(1, bg1); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.globalAlpha = .18; for (let i = 0; i < 9; i++) { g.fillStyle = '#fff'; g.beginPath(); g.arc(R() * w, R() * h, 20 + R() * 90, 0, 7); g.fill() } g.globalAlpha = 1;
    big.split('|').forEach((s, i) => txt(g, s, 20, 110 + i * 62, 56, fg, 'left', 800)); small.split('|').forEach((s, i) => txt(g, s, 22, h - 90 + i * 26, 20, fg, 'left', 400)); g.fillStyle = fg; g.fillRect(20, 40, 60, 8) }, 0, .75);
  SG.ads = [ad('#ff2a8a', '#3a0a5a', 'STAY|INSIDE', 'curfew 21:00|city of toronto notice', '#fff'), ad('#0a2a4a', '#06b0c0', 'HEAD|COUNT|TONIGHT', 'report to your line|bring your tag', '#f4ffff'), ad('#f0b020', '#b02a10', 'WARM|UP', 'shelter level B2|follow the lights', '#1a0a04'), ad('#101018', '#5a1a8a', 'FLOCK|WITH|US', 'homo techno|line 2 · line 4', '#ff9ae0'), ad('#e8e8ea', '#9aa0a8', 'COAL|ASH|BONE', 'ration schedule|week 51', '#16181c')];
  SG.map = A.sign(384, 256, (g, w, h) => { g.fillStyle = '#e6e4dc'; g.fillRect(0, 0, w, h); g.lineWidth = 7; g.lineCap = 'round'; [['#e8c21a', [[40, 200], [40, 70], [190, 70], [190, 200]]], ['#1f9a50', [[20, 150], [364, 150]]], ['#b0308a', [[190, 70], [350, 70]]], ['#2a7ad0', [[300, 30], [300, 230]]]].forEach(([c, p]) => { g.strokeStyle = c; g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.stroke(); g.fillStyle = '#fff'; p.forEach(q => { g.beginPath(); g.arc(q[0], q[1], 5, 0, 7); g.fill(); g.stroke() }) });
    txt(g, 'SYSTEM MAP', 16, 22, 20, '#222', 'left', 800); g.fillStyle = 'rgba(160,20,20,.85)'; g.font = '800 44px ' + FONT; g.save(); g.translate(60, 190); g.rotate(-.2); g.fillText('NO SERVICE', 0, 0); g.restore(); grime(g, w, h, R, 40, .25) }, .05, .75);
  SG.dest = A.sign(256, 48, (g, w, h) => { g.fillStyle = '#060606'; g.fillRect(0, 0, w, h); txt(g, V.dest, w / 2, h / 2 + 2, 34, '#ffa51e', 'center', 800) }, 1);
  SG.carNo = A.sign(96, 40, (g, w, h) => { g.fillStyle = '#c9ccd0'; g.fillRect(0, 0, w, h); txt(g, '5391', w / 2, h / 2 + 2, 28, '#16181b', 'center', 800) }, 0);
  SG.nameBig = V.real ? W0 : A.sign(768, 128, (g, w, h) => { g.fillStyle = V.nameBg; g.fillRect(0, 0, w, h); txt(g, V.name.toUpperCase(), w / 2, h / 2 + 4, 92, V.nameFg, 'center', 800); grime(g, w, h, R, 40, .2) }, .03);
  SG.menu = (V.real ? [] : [0, 1]).map(i => A.sign(384, 160, (g, w, h) => { g.fillStyle = '#0b0d12'; g.fillRect(0, 0, w, h); txt(g, i ? 'COMBO  1  2  3' : 'TODAY', 14, 24, 26, '#ffd27a', 'left', 800); for (let r = 0; r < 5; r++) { g.fillStyle = r % 2 ? '#c8d0e0' : '#ffffff'; g.fillRect(14, 52 + r * 21, 150 + R() * 120, 8); g.fillStyle = '#ffd27a'; g.fillRect(w - 70, 52 + r * 21, 44, 8) } }, 0));
  SG.subway = V.real ? W0 : A.sign(640, 110, (g, w, h) => { g.fillStyle = '#101216'; g.fillRect(0, 0, w, h); g.fillStyle = AC; g.fillRect(0, h - 12, w, 12); txt(g, 'SUBWAY', 28, h / 2 - 4, 64, '#f2f2f2', 'left', 800); txt(g, 'CLOSED', w - 28, h / 2 - 4, 40, '#ff3b30', 'right', 800) }, .5);

  SG.city = A.sign(640, 280, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#05060c'); gr.addColorStop(.7, '#141026'); gr.addColorStop(1, '#2a1430'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) { const bw = 24 + R() * 50, bh = 60 + R() * 190, x = R() * w; g.fillStyle = `rgb(${8 + R() * 10 | 0},${9 + R() * 10 | 0},${16 + R() * 14 | 0})`; g.fillRect(x, h - bh, bw, bh); for (let k = 0; k < bh * bw / 90; k++) { if (R() < .6) continue; g.fillStyle = ['#ffd9a0', '#9fd8ff', '#ff5ab8', '#fff2d0'][Math.floor(R() * 4)]; g.globalAlpha = .25 + R() * .6; g.fillRect(x + 3 + Math.floor(R() * (bw - 6) / 5) * 5, h - bh + 4 + Math.floor(R() * (bh - 8) / 7) * 7, 3, 4) } g.globalAlpha = 1 }
    for (let i = 0; i < 26; i++) { const c = ['255,80,180', '80,200,255', '255,170,70', '255,60,50'][Math.floor(R() * 4)], x = R() * w, y = h * (.55 + R() * .45), r = 6 + R() * 22, rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, `rgba(${c},.55)`); rg.addColorStop(1, `rgba(${c},0)`); g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2) } }, .85, .8);
  // ---- TTC-pattern signage (layout, colour and type style only; the roundel-and-wings mark is never drawn, line bullets are plain numbered discs)
  const bullet = (g, x, y, r, n) => { g.fillStyle = AC; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '700 ' + Math.round(r * 1.45) + 'px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('' + n, x, y + r * .06) };
  SG.plate = A.sign(384, 104, (g, w, h) => { g.fillStyle = '#ecece8'; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10); stxt(g, V.name, w / 2, h / 2 + 3, 56, '#111', 'center', 500, .14); grime(g, w, h, R, 30, .2) }, .04);
  SG.bandName = A.sign(1024, 80, (g, w, h) => { g.fillStyle = '#14161a'; g.fillRect(0, 0, w, h); stxt(g, V.name, w / 2, h / 2 + 2, 50, '#f4f4f4', 'center', 500, .2); bullet(g, 120, h / 2, 26, V.line || 4); bullet(g, w - 120, h / 2, 26, V.line || 4); grime(g, w, h, R, 20, .18) }, .12, .85);
  SG.epc = A.sign(96, 200, (g, w, h) => { g.fillStyle = '#b3161b'; g.fillRect(0, 0, w, h); txt(g, 'EMERGENCY', w / 2, 16, 13, '#fff', 'center', 800); txt(g, 'POWER CUT', w / 2, 32, 13, '#fff', 'center', 800); g.fillStyle = '#e8e4d8'; g.fillRect(12, 46, w - 24, 62); for (let i = 0; i < 6; i++) { g.fillStyle = '#222'; g.fillRect(18, 54 + i * 9, w - 36 - (i % 3) * 10, 3) }
    g.fillStyle = '#16181a'; g.fillRect(22, 122, w - 44, 60); g.fillStyle = '#d8d8d8'; g.beginPath(); g.arc(w / 2, 152, 17, 0, 7); g.fill(); g.fillStyle = '#b3161b'; g.beginPath(); g.arc(w / 2, 152, 11, 0, 7); g.fill(); grime(g, w, h, R, 10, .2) }, .06);
  SG.dwa = A.sign(384, 128, (g, w, h) => { g.fillStyle = '#0d0e10'; g.fillRect(0, 0, w, h); g.fillStyle = '#f2f2f2'; g.fillRect(10, 10, 150, h - 20); g.fillStyle = '#0d0e10'; g.font = '800 70px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DWA', 85, h / 2 + 4); txt(g, 'Designated', 176, 44, 30, '#f2f2f2', 'left', 700); txt(g, 'Waiting Area', 176, 84, 30, '#f2f2f2', 'left', 700) }, .3, .8);
  SG.intercom = A.sign(128, 192, (g, w, h) => { g.fillStyle = '#f2c81a'; g.fillRect(0, 0, w, h); g.fillStyle = '#b4b8be'; g.fillRect(8, 8, w - 16, h - 16); txt(g, 'PASSENGER', w / 2, 24, 13, '#111', 'center', 800); txt(g, 'ASSISTANCE', w / 2, 40, 13, '#111', 'center', 800); txt(g, 'INTERCOM', w / 2, 56, 13, '#111', 'center', 800);
    g.fillStyle = '#2a2c2e'; for (let y = 70; y < 110; y += 6) g.fillRect(34, y, 60, 3); for (const [x, c, t] of [[40, '#2a8a3a', 'INFO'], [88, '#c8202a', 'EMERG']]) { g.fillStyle = '#16181a'; g.beginPath(); g.arc(x, 136, 17, 0, 7); g.fill(); g.fillStyle = c; g.beginPath(); g.arc(x, 136, 13, 0, 7); g.fill(); txt(g, t, x, 166, 10, '#111', 'center', 800) } }, .12);
  SG.phone = A.sign(128, 192, (g, w, h) => { g.fillStyle = '#8f9396'; g.fillRect(0, 0, w, h); g.fillStyle = '#17489a'; g.fillRect(0, 0, w, 34); txt(g, 'PHONE', w / 2, 18, 18, '#fff', 'center', 800); g.fillStyle = '#16181a'; g.fillRect(14, 46, 30, 120); g.fillRect(58, 46, 56, 26); g.fillStyle = '#3ad07a'; g.fillRect(62, 50, 48, 18); for (let i = 0; i < 12; i++) { g.fillStyle = '#d8dadc'; g.fillRect(58 + (i % 3) * 20, 82 + Math.floor(i / 3) * 18, 15, 13) } g.fillStyle = '#16181a'; g.fillRect(58, 158, 56, 14); grime(g, w, h, R, 12, .3) }, .06);
  SG.next = A.sign(384, 160, (g, w, h) => { g.fillStyle = '#050505'; g.fillRect(0, 0, w, h); g.fillStyle = '#101216'; g.fillRect(0, 0, w, 34); bullet(g, 24, 17, 12, V.line || 4); txt(g, V.way2 ? V.way2[1] : 'Next train', 46, 18, 18, '#e8e8e8', 'left', 700); txt(g, 'NO SERVICE', w / 2, 78, 44, '#ffa51e', 'center', 800); txt(g, 'next train  -- min', w / 2, 124, 22, '#ffa51e', 'center', 400); for (let y = 36; y < h; y += 3) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, y, w, 1) } }, .95, .8);
  SG.hose = A.sign(128, 160, (g, w, h) => { g.fillStyle = '#a8161b'; g.fillRect(0, 0, w, h); g.fillStyle = '#1c0a0a'; g.fillRect(10, 10, w - 20, h - 20); g.fillStyle = 'rgba(190,220,230,.2)'; g.fillRect(12, 12, w - 24, h - 24); g.strokeStyle = '#c8b890'; g.lineWidth = 7; for (let r = 14; r < 44; r += 9) { g.beginPath(); g.arc(w / 2, 92, r, 0, 7); g.stroke() } g.fillStyle = '#a8161b'; g.fillRect(10, 16, w - 20, 24); txt(g, 'FIRE HOSE', w / 2, 29, 17, '#fff', 'center', 800); g.fillStyle = '#b9bcc0'; g.fillRect(w - 26, 78, 8, 26) }, .05);
  SG.tap = A.sign(64, 64, (g, w, h) => { g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, w, h); g.strokeStyle = '#3ad07a'; g.lineWidth = 5; g.beginPath(); g.arc(32, 32, 22, 0, 7); g.stroke(); g.lineWidth = 3; for (const r of [7, 13]) { g.beginPath(); g.arc(26, 38, r, -1.3, .1); g.stroke() } }, .7);
  SG.gateX = A.sign(48, 48, (g, w, h) => { g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, w, h); g.strokeStyle = '#ff3b30'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.moveTo(12, 12); g.lineTo(36, 36); g.moveTo(36, 12); g.lineTo(12, 36); g.stroke() }, 1);
  SG.transfer = A.sign(96, 110, (g, w, h) => { g.fillStyle = '#b3161b'; g.fillRect(0, 0, w, h); txt(g, 'TRANSFERS', w / 2, 16, 14, '#fff', 'center', 800); g.fillStyle = '#16181a'; g.fillRect(14, 30, w - 28, 26); g.fillStyle = '#d8d8d8'; g.beginPath(); g.arc(w / 2, 78, 14, 0, 7); g.fill(); g.fillStyle = '#16181a'; g.fillRect(20, 98, w - 40, 6) }, .05);
  SG.fvm = A.sign(160, 372, (g, w, h) => { g.fillStyle = '#17191c'; g.fillRect(0, 0, w, h); g.fillStyle = '#1f7a3a'; g.fillRect(0, 0, w, 46); txt(g, 'FARES', w / 2, 24, 26, '#fff', 'center', 800); g.fillStyle = '#050607'; g.fillRect(24, 60, w - 48, 82); g.fillStyle = '#2a2e33'; g.fillRect(24, 160, 60, 70); for (let i = 0; i < 12; i++) { g.fillStyle = '#c8cacc'; g.fillRect(30 + (i % 3) * 17, 166 + Math.floor(i / 3) * 15, 13, 11) }
    g.fillStyle = '#0a0b0c'; g.fillRect(98, 164, 40, 8); g.fillRect(98, 186, 40, 26); g.fillStyle = '#3ad07a'; g.beginPath(); g.arc(118, 240, 12, 0, 7); g.fill(); g.fillStyle = '#050607'; g.fillRect(24, 286, w - 48, 54); grime(g, w, h, R, 20, .25) }, .1);
  SG.fvmScr = A.sign(128, 96, (g, w, h) => { g.fillStyle = '#0a2a4a'; g.fillRect(0, 0, w, h); txt(g, 'OUT OF', w / 2, 34, 22, '#fff', 'center', 800); txt(g, 'SERVICE', w / 2, 62, 22, '#fff', 'center', 800) }, 1);
  SG.staff = A.sign(160, 64, (g, w, h) => { g.fillStyle = '#e6e6e2'; g.fillRect(0, 0, w, h); txt(g, 'STAFF ONLY', w / 2, 22, 20, '#111', 'center', 800); txt(g, 'Personnel seulement', w / 2, 46, 13, '#111', 'center', 400) }, 0);
  SG.closed = A.sign(384, 120, (g, w, h) => { g.fillStyle = '#e6e6e2'; g.fillRect(0, 0, w, h); g.fillStyle = '#a8161b'; g.fillRect(0, 0, w, 14); g.fillRect(0, h - 14, w, 14); txt(g, 'ENTRANCE CLOSED', w / 2, 50, 36, '#111', 'center', 800); txt(g, 'use main entrance · Bayview Ave', w / 2, 86, 18, '#111', 'center', 400); grime(g, w, h, R, 22, .3) }, .03);
  /* entrance signs as in the 2017 entrance photo: black band, white mixed-case name, pictogram squares; pylon = white panel over a black name block.  The operator's winged mark is replaced by a plain red bar. */
  SG.pav = A.sign(540, 100, (g, w, h) => { g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, w, h); txt(g, V.name, 22, h / 2 + 2, 54, '#f4f4f4', 'left', 700); pictoWheel(g, w - 150, 20, 60); pictoLift(g, w - 80, 20, 60) }, .5, .9);
  SG.pylon = A.sign(384, 300, (g, w, h) => { g.fillStyle = '#ececE8'; g.fillRect(0, 0, w, h); g.fillStyle = '#c4161c'; g.fillRect(96, 54, 192, 34); g.fillRect(150, 30, 84, 82); txt(g, 'Subway', w / 2, 142, 30, '#16181a', 'center', 400); g.fillStyle = '#0b0c0e'; g.fillRect(0, 186, w, h - 186); g.fillStyle = AC; g.fillRect(0, 186, w, 10); txt(g, V.name, 22, 244, 46, '#f4f4f4', 'left', 700); pictoWheel(g, w - 120, 216, 48); pictoLift(g, w - 64, 216, 48) }, .35, .9);
  SG.bus = A.sign(128, 136, (g, w, h) => { g.fillStyle = '#b3161b'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.fillRect(8, 8, w - 16, 52); txt(g, 'BUS STOP', w / 2, 34, 22, '#b3161b', 'center', 800); txt(g, '11  Bayview', 14, 82, 19, '#fff', 'left', 700); txt(g, '185 Sheppard', 14, 110, 19, '#fff', 'left', 700) }, .1);
  SG.wayUpE = way([[-Math.PI / 2, 'Exit  ·  Sheppard Ave East'], [-Math.PI / 2, 'south side  ·  Elevator']]); SG.wayPlat = way([[Math.PI / 2, 'Line ' + (V.line || 4) + '  ·  Trains'], [Math.PI / 2, 'Eastbound  ·  Westbound']]);
  SG.wayExit = way([[0, 'Exit  ·  Bayview Ave'], [0, 'Sheppard Ave East  ·  Buses 11, 185']], 720); SG.wayNW = way([[0, 'Exit  ·  Bayview Ave west side'], [null, 'stairs only']]);
  // ---------------- lights
  const real = (x, y, z, col, inten, dist, seg) => { if (REAL.length >= 8) return null; inten *= .5; const l = new T.PointLight(col, inten, dist, 1.6); l.position.set(x, y, z); root.add(l); REAL.push(l); if (seg) seg.real.push([l, inten]); return l };
  const COOL = [.78, .9, 1.0];
  const glowQuad = (x, y, z, s, col, k) => { for (const yaw of [0, Math.PI / 2]) B.quad('haze', x, y, z, s, s, yaw, HZ_GLOW, [col[0] * k, col[1] * k, col[2] * k]); B.quad('haze', x, y, z, s, s, 0, HZ_GLOW, [col[0] * k, col[1] * k, col[2] * k], -Math.PI / 2) };
  /* a run of fluorescent fixtures along x (or z with ax:'z').  Fixtures are grouped into tube-light segments of `seg` metres; mode(i) picks ok/flick/dying/dead per segment.
     Every tube is shootable: it pops, goes dark and takes its share of the light with it. */
  function tubeRow(s0, s1, y, c, opt) { opt = opt || {}; const ax = opt.ax || 'x', pitch = opt.pitch || 1.5, len = opt.len || 1.2, col = opt.col || COOL, P = (s, yy, cc) => ax === 'x' ? [s, yy, cc] : [cc, yy, s], segL = opt.seg || 16, nS0 = Math.max(1, Math.round((s1 - s0) / segL)), cuts = opt.cuts || Array.from({ length: nS0 + 1 }, (q, i) => i / nS0), nSeg = cuts.length - 1, out = [];
    for (let i = 0; i < nSeg; i++) { const a = s0 + (s1 - s0) * cuts[i], b = s0 + (s1 - s0) * cuts[i + 1], mode = opt.mode ? opt.mode(i) : 'ok', n = Math.max(1, Math.floor((b - a) / pitch));
      const S = rig.seg(P(a + .4, y - .05, c), P(b - .4, y - .05, c), col, opt.inten || 1.5, opt.range || 9, opt.box, mode, opt.fall); const mid = P((a + b) / 2, y, c); S.pos = v3(mid[0], mid[1], mid[2]); S.n = S.n0 = n; out.push(S);
      for (let j = 0; j < n; j++) { const m = a + (b - a) * (j + .5) / n, h = len / 2; let g, hb;
        if (opt.panel) { const w = opt.panel; g = ax === 'x' ? B.box('glow', m - h, y - .012, c - w / 2, m + h, y, c + w / 2, [col[0] * .95, col[1] * .95, col[2] * .95]) : B.box('glow', c - w / 2, y - .012, m - h, c + w / 2, y, m + h, [col[0] * .95, col[1] * .95, col[2] * .95]);
          hb = ax === 'x' ? bx3(m - h, y - .1, c - w / 2, m + h, y + .1, c + w / 2) : bx3(c - w / 2, y - .1, m - h, c + w / 2, y + .1, m + h) }
        else { const q0 = P(m - h, y + .0, c - .08), q1 = P(m + h, y + .07, c + .08); B.box('paint', q0[0], q0[1], q0[2], q1[0], q1[1], q1[2], 0xc9cdd2); if (opt.rod) for (const e of [-.8, .8]) { const r0 = P(m + e * h, y + .07, c); B.box('paint', r0[0] - .008, y + .07, r0[2] - .008, r0[0] + .008, opt.rod, r0[2] + .008, 0x8c9096) } const t0 = P(m - h + .03, y - .045, c - .025), t1 = P(m + h - .03, y, c + .025);
          g = B.box('glow', t0[0], t0[1], t0[2], t1[0], t1[1], t1[2], [col[0] * 2.1, col[1] * 2.1, col[2] * 2.1]); hb = bx3(q0[0], y - .1, q0[2], q1[0], y + .1, q1[2]) }
        S.glow.push(g); const pc = hb.getCenter(v3());
        reg({ kind: 'tube', box: hb, pos: pc, hit(p, nn, f) { if (g.dead) return; g.dead = true; rig.paint(g, .015); S.n--; S.alive = S.n / S.n0; sound('tube_pop', p, 1); sparks(pc, 16, { x: 0, y: -1, z: 0 }, [1.8, 2.2, 3], 3); spill(pc, { y: -.3 }, 9, [0xe8f0f8, 0xffffff, 0xcfd8e0], .012, .05, 1.4, true); this.dead = true } }) }
      if (mode !== 'dead' && mode !== 'dying' && opt.haze !== 0) { const hz = opt.haze || 1.7, k = (opt.hazeK || .05) * (mode === 'flick' ? .5 : 1), cc = [col[0] * k, col[1] * k, col[2] * k]; if (ax === 'x') B.quad('haze', (a + b) / 2, y - hz / 2, c, b - a, hz, 0, HZ_SHAFT, cc); else B.quad('haze', c, y - hz / 2, (a + b) / 2, b - a, hz, Math.PI / 2, HZ_SHAFT, cc);
        const d0 = P(a, y - 1.6, c - .7), d1 = P(b, y - .1, c + .7); dust(d0[0], d0[1], d0[2], d1[0], d1[1], d1[2], Math.round((b - a) * 1.6)) } }
    return out }

  // ---------------- shared set dressing
  const ACC = V.accent, RED = [2.2, .16, .1], BLUE = [.22, .45, 2.3];
  /* Bench: timber slat seat on steel pedestal legs, loop dividers between places.  back: 1 = backrest on the +side, -1 = on the
     -side, 0 = backless (island platform).  ax 'x' runs the bench along x.  Bolted down, so it is a collider, not a prop. */
  function bench(x, y, z, len, back, ax) { back = back == null ? 1 : back; ax = ax || 'x'; const h = len / 2, bb = (k, u0, y0, v0, u1, y1, v1, c, g) => ax === 'x' ? B.box(k, x + u0, y + y0, z + v0, x + u1, y + y1, z + v1, c, g) : B.box(k, x + v0, y + y0, z + u0, x + v1, y + y1, z + u1, c, g),
      cc = (u0, y0, v0, u1, y1, v1, r, c) => ax === 'x' ? B.cyl('steel', x + u0, y + y0, z + v0, x + u1, y + y1, z + v1, r, c, 6) : B.cyl('steel', x + v0, y + y0, z + u0, x + v1, y + y1, z + u1, r, c, 6), d = .23, s = back || 1;
    bb('prop', -h, .425, -d, h, .455, d, 0x8d6c48); for (const v of [-d, d]) cc(-h, .44, v, h, .44, v, .022, 0xb4b8bc);
    for (let v = -d + .075; v < d; v += .092) bb('prop', -h, .455, v - .006, h, .457, v + .006, 0x3a2a18);
    if (back) { bb('prop', -h, .56, s * (d - .02), h, .86, s * (d + .015), 0x8d6c48); cc(-h, .87, s * d, h, .87, s * d, .02, 0xb4b8bc); for (const u of [-h + .02, h - .02]) cc(u, .44, s * d, u, .87, s * d, .02, 0xb4b8bc) }
    const nl = len > 2.4 ? 3 : 2; for (let i = 0; i < nl; i++) { const u = nl === 2 ? (i ? h - .32 : -h + .32) : (i - 1) * (h - .32); bb('steel', u - .035, .03, -.05, u + .035, .425, .05, 0x5a5e64); bb('steel', u - .05, 0, -.2, u + .05, .03, .2, 0x4a4e54) }
    const np = Math.max(2, Math.round(len / .6)); for (let i = 1; i < np; i++) { const u = -h + len * i / np; cc(u, .45, -d + .03, u, .64, -d + .03, .014, 0xb4b8bc); cc(u, .64, -d + .03, u, .64, d - .08, .014, 0xb4b8bc); cc(u, .64, d - .08, u, .45, d - .08, .014, 0xb4b8bc) }
    const cb = (u0, y0, v0, u1, y1, v1) => ax === 'x' ? solidBox(x + u0, y + y0, z + v0, x + u1, y + y1, z + v1, 'bench', 'metal') : solidBox(x + v0, y + y0, z + u0, x + v1, y + y1, z + u1, 'bench', 'metal');
    cb(-h, 0, -d - .02, h, .47, d + .02); if (back) cb(-h, .47, s * (d - .04), h, .88, s * (d + .04)) }
  function cctv(x, y, z, yaw) { B.box('paint', x - .03, y - .22, z - .03, x + .03, y, z + .03, 0xd0d2d4); const dx = Math.sin(yaw), dz = Math.cos(yaw); B.box('paint', x - .07 + dx * .1, y - .34, z - .07 + dz * .1, x + .07 + dx * .1, y - .22, z + .07 + dz * .1, 0xe0e2e4); B.box('glow', x + dx * .18 - .015, y - .3, z + dz * .18 - .015, x + dx * .18 + .015, y - .27, z + dz * .18 + .015, [1.8, .1, .08]) }
  function emergency(x, y, z, box, mode, noLight) { B.box('paint', x - .1, y - .06, z - .1, x + .1, y, z + .1, 0x2a2c2e); const g = B.box('glow', x - .07, y - .15, z - .07, x + .07, y - .06, z + .07, [RED[0] * 1.2, RED[1], RED[2]]); glowQuad(x, y - .12, z, 1.0, RED, .22); if (noLight) return null; const s = rig.seg([x, y - .2, z], [x + .01, y - .2, z], RED, .9, 8, box, mode || 'pulse', .4); s.glow.push(g); s.pos = v3(x, y, z); return s }
  function litter(x0, z0, x1, z1, y, n) { for (let i = 0; i < n; i++) { const x = lerp(x0, x1, R()), z = lerp(z0, z1, R()), s = .05 + R() * .12, a = R() * 3; B.add('prop', GBOX, new T.Matrix4().compose(v3(x, y + .012, z), new T.Quaternion().setFromEuler(new T.Euler(0, a, 0)), v3(s * 1.6, .012 + R() * .03, s)), [0xb8b4a8, 0x6a5a40, 0x8a2a2a, 0x3a4a6a, 0xd8d8d0][Math.floor(R() * 5)], null, W0) } }
  function snowPile(x0, z0, x1, z1, y, h, n) { for (let i = 0; i < n; i++) { const x = lerp(x0, x1, R()), z = lerp(z0, z1, R()), r = .3 + R() * .7, hh = h * (.3 + R() * .7); B.add('snow', new T.SphereGeometry(1, 8, 5, 0, 6.283, 0, 1.5708), new T.Matrix4().compose(v3(x, y - .01, z), new T.Quaternion(), v3(r, hh, r * (.7 + R() * .6))), 0xffffff) } }
  function posterFrame(x, y, z, yaw, uv, w, h) { const dx = Math.sin(yaw), dz = Math.cos(yaw); B.quad('prop', x + dx * .012, y, z + dz * .012, w + .12, h + .12, yaw, W0, 0x1c1e22); B.quad('prop', x + dx * .02, y, z + dz * .02, w, h, yaw, uv, 0x9a9a9a) }
  const SCREENS = [];   // glitching ad panels: [x,y,z,yaw,w,h,uv,aliveProbability]
  function screen(x, y, z, yaw, w, h, uv, alive) { const dx = Math.sin(yaw), dz = Math.cos(yaw); B.quad('prop', x + dx * .02, y, z + dz * .02, w + .14, h + .14, yaw, W0, 0x0c0d10); SCREENS.push([x + dx * .035, y, z + dz * .035, yaw, w, h, uv, alive == null ? .8 : alive]);
    reg({ kind: 'screen', box: new T.Box3().setFromCenterAndSize(v3(x, y, z), v3(Math.abs(dz) * w + .2, h, Math.abs(dx) * w + .2)), pos: v3(x, y, z), hit(p, nn) { sparks(p, 12, nn, [1.6, 1.2, 3]); sound('screen_zap', p, .9); spill(p, nn || {}, 4, [0x1a1c22, 0x9fc4cc], .02, .05, 1.5, true) } }) }


  // ---------------- DYNAMIC PROPS.  Each is ONE standalone mesh (never merged), geometry centred on its own origin, described by the entry phys needs:
  //   { id, object, shape:'box'|'cyl' (cyl axis = local y, radius half[0]), half:[hx,hy,hz], mass kg, material, breakable, hp }
  // phys owns the transform once it registers the prop.  This file only reacts: level.onPropEvent(id, kind, data) plays the sound and does the spill / break.
  const MX = (x, y, z, rx, ry, rz, sx, sy, sz) => new T.Matrix4().compose(v3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0)), v3(sx || 1, sy == null ? (sx || 1) : sy, sz == null ? (sx || 1) : sz));
  SG.bag = A.sign(128, 160, (g, w, h) => { g.fillStyle = '#c9d0d2'; g.fillRect(0, 0, w, h); for (let i = 0; i < 46; i++) { g.fillStyle = ['#e8e4d8', '#7a6040', '#c8303a', '#f0f0f0', '#2a5ab0', '#d8b040', '#3a3a3a', '#e8e8e8', '#6a4a2a'][Math.floor(R() * 9)]; g.globalAlpha = .5 + R() * .4; const x = R() * w, y = h * (.25 + R() * .75), s = 6 + R() * 18; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 5; k++) g.lineTo(x + (R() - .5) * s * 2, y + (R() - .5) * s * 1.4); g.fill() }
    g.globalAlpha = .35; g.strokeStyle = '#fff'; g.lineWidth = 1.5; for (let i = 0; i < 14; i++) { const x = R() * w; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 10 - R() * 20, h * .3, x - 12 + R() * 24, h * .6, x + 8 - R() * 16, h); g.stroke() } g.globalAlpha = 1 }, 0);
  SG.lidL = A.sign(160, 40, (g, w, h) => { g.fillStyle = '#e8e8e4'; g.fillRect(0, 0, w, h); txt(g, 'LITTER', w / 2, h / 2 + 1, 24, '#1c5fae', 'center', 700) }, 0);
  SG.lidP = A.sign(160, 40, (g, w, h) => { g.fillStyle = '#e8e8e4'; g.fillRect(0, 0, w, h); txt(g, 'NEWSPAPER', w / 2, h / 2 + 1, 22, '#1c5fae', 'center', 700) }, 0);
  SG.lidR = A.sign(160, 40, (g, w, h) => { g.fillStyle = '#e8e8e4'; g.fillRect(0, 0, w, h); txt(g, 'RECYCLING', w / 2, h / 2 + 1, 22, '#1c5fae', 'center', 700) }, 0);
  SG.wet = A.sign(128, 256, (g, w, h) => { g.fillStyle = '#f2c81a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#1a1a1a'; g.lineWidth = 5; g.strokeRect(8, 8, w - 16, h - 16); txt(g, 'CAUTION', w / 2, 40, 24, '#1a1a1a', 'center', 800);
    g.fillStyle = '#1a1a1a'; g.beginPath(); g.moveTo(w / 2, 64); g.lineTo(w - 22, 150); g.lineTo(22, 150); g.closePath(); g.fill(); g.fillStyle = '#f2c81a'; g.beginPath(); g.moveTo(w / 2, 80); g.lineTo(w - 36, 142); g.lineTo(36, 142); g.closePath(); g.fill();
    g.strokeStyle = '#1a1a1a'; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.arc(70, 100, 5, 0, 7); g.stroke(); g.beginPath(); g.moveTo(66, 108); g.lineTo(56, 124); g.lineTo(74, 132); g.moveTo(56, 124); g.lineTo(46, 136); g.moveTo(62, 114); g.lineTo(78, 116); g.stroke();
    txt(g, 'WET FLOOR', w / 2, 178, 20, '#1a1a1a', 'center', 800); txt(g, 'PLANCHER', w / 2, 206, 15, '#1a1a1a', 'center', 700); txt(g, 'MOUILLÉ', w / 2, 226, 15, '#1a1a1a', 'center', 700); grime(g, w, h, R, 16, .2) }, 0);
  const newsFace = (name, sub, bg, fg) => A.sign(192, 256, (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); stxt(g, name, w / 2, 30, 30, fg, 'center', 600, .06); txt(g, sub, w / 2, 58, 13, fg, 'center', 400);
    g.fillStyle = '#0a0c0e'; g.fillRect(14, 74, w - 28, 136); g.fillStyle = '#d8d4c6'; g.fillRect(22, 82, w - 44, 120); g.fillStyle = '#16181a'; g.font = '800 22px ' + FONT; g.textAlign = 'left'; g.fillText('CURFEW HOLDS', 28, 100); g.fillRect(28, 116, 62, 46); for (let i = 0; i < 6; i++) g.fillRect(96, 118 + i * 8, 62 - (i % 3) * 9, 3); for (let i = 0; i < 4; i++) g.fillRect(28, 170 + i * 8, 130 - (i % 2) * 22, 3);
    g.fillStyle = 'rgba(180,210,220,.16)'; g.fillRect(14, 74, w - 28, 136); g.fillStyle = '#b9bcc0'; g.fillRect(w / 2 - 30, 220, 60, 10); txt(g, 'FREE', w - 34, 240, 15, fg, 'center', 800); grime(g, w, h, R, 22, .25) }, 0);
  SG.news = [newsFace('The Six', 'daily commuter paper', '#0d6b5c', '#f2f2ea'), newsFace('Night Ed.', 'city · transit · weather', '#a8201e', '#fff4e0')];
  SG.card = A.sign(128, 128, (g, w, h) => { g.fillStyle = '#b08a5a'; g.fillRect(0, 0, w, h); for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${R() < .5 ? '90,64,36' : '214,180,130'},${(R() * .16).toFixed(3)})`; g.fillRect(0, R() * h, w, 1 + R() * 2) }
    g.fillStyle = 'rgba(214,196,150,.85)'; g.fillRect(w / 2 - 11, 0, 22, h); g.strokeStyle = 'rgba(60,40,20,.5)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2); g.strokeStyle = 'rgba(40,30,20,.75)'; g.lineWidth = 3; g.strokeRect(12, 78, 34, 34); arrow(g, 29, 95, 22, -Math.PI / 2, 'rgba(40,30,20,.75)'); txt(g, 'FRAGILE', 88, 98, 13, 'rgba(120,30,24,.8)', 'center', 800); grime(g, w, h, R, 10, .2) }, 0);
  SG.crate = A.sign(128, 128, (g, w, h) => { for (let i = 0; i < 5; i++) { g.fillStyle = ['#8a6a44', '#7c5e3a', '#927248', '#84643e', '#735534'][i]; g.fillRect(0, i * h / 5, w, h / 5 - 3); g.fillStyle = '#1a140c'; g.fillRect(0, (i + 1) * h / 5 - 3, w, 3) } for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(40,26,12,${(R() * .2).toFixed(3)})`; g.fillRect(R() * w, R() * h, 8 + R() * 50, 1) }
    g.fillStyle = '#6e5232'; g.fillRect(0, 0, 14, h); g.fillRect(w - 14, 0, 14, h); g.fillStyle = '#2a2a2a'; for (const x of [7, w - 7]) for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(x, 12 + i * h / 5, 2, 0, 7); g.fill() } }, 0);
  SG.paper = A.sign(128, 96, (g, w, h) => { g.fillStyle = '#d6d2c4'; g.fillRect(0, 0, w, h); g.fillStyle = '#1c1c1c'; g.font = '800 17px ' + FONT; g.textAlign = 'left'; g.fillText('NO SERVICE', 8, 20); g.fillRect(8, 30, 48, 34); for (let i = 0; i < 8; i++) g.fillRect(62, 31 + i * 7, 58 - (i % 3) * 10, 2); for (let i = 0; i < 3; i++) g.fillRect(8, 72 + i * 7, 112 - i * 14, 2); grime(g, w, h, R, 8, .25) }, 0);
  const PCOL = [0xd8d4c8, 0x8a6a40, 0xc8202a, 0x3a3a3a, 0xe8e8e8, 0x2a62c8, 0xd8b040];
  /* reference notes for each model are in data/research/ttc-bayview.md section 6 */
  const PDEF = {
    // TTC station bin: square stainless frame, blue hood with a slot and a white label, clear bag inside (clear bags since 2005; form from the 2017 passage photo)
    bin: { shape: 'cyl', half: [.23, .46, .23], mass: 7, material: 'metal', tall: 1, snd: ['metal_ping', 'bin_crash'], spill: [12, PCOL],
      build(b, h, o) { const r = h[0] - .05, H = h[1] * 2, lid = o.litter ? 0x2b2e33 : 0x1c5fae, SS = 0xc4c8cc, uv = o.paper ? SG.lidP : o.recycle ? SG.lidR : SG.lidL;
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { b.box('p', sx * r - .012, 0, sz * r - .012, sx * r + .012, H - .2, sz * r + .012, SS); b.box('p', sx * r - .02, 0, sz * r - .02, sx * r + .02, .012, sz * r + .02, 0x151515) }
        for (const yy of [.12, H - .24]) for (const sgn of [-1, 1]) { b.box('p', -r, yy, sgn * r - .01, r, yy + .02, sgn * r + .01, SS); b.box('p', sgn * r - .01, yy, -r, sgn * r + .01, yy + .02, r, SS) }
        b.box('p', -r - .02, H - .22, -r - .02, r + .02, H, r + .02, lid, [.8, 1]); b.box('p', -.12, H - .17, r + .02, .12, H - .05, r + .024, 0x040404); b.quad('p', 0, H - .19, r + .026, r * 1.9, .05, 0, uv); b.box('p', -r - .024, H - .2, -.1, -r - .02, H - .04, .1, 0xe8e8e4); b.box('p', r + .02, H - .2, -.1, r + .024, H - .04, .1, 0xe8e8e4);
        b.box('p', -r + .03, .16, -r + .03, r - .03, H - .23, r - .03, o.litter ? 0xe6e6e0 : 0xc8dcec, [.7, 1], SG.bag) } },
    // free-daily newspaper box as stood at TTC entrances until about 2019: steel cabinet on a post and base plate, pull-down window door
    newsbox: { shape: 'box', half: [.24, .56, .21], mass: 38, material: 'metal', tall: 1, snd: ['metal_ping', 'bin_crash'], spill: [9, [0xd6d2c4, 0xe8e4d8, 0xc8c4b6]], flat: 1,
      build(b, h, o) { const c = o.col == null ? 0x0d6b5c : o.col, w = h[0], d = h[2], H = h[1] * 2; b.box('p', -w * .8, 0, -d * .8, w * .8, .03, d * .8, 0x202326); b.box('p', -.06, .03, -.06, .06, .5, .06, 0x2a2e33);
        b.box('p', -w, .48, -d, w, H - .02, d, c, [.7, 1]); b.box('p', -w - .012, H - .03, -d - .012, w + .012, H, d + .012, 0x1a1c1f); b.quad('p', 0, .48 + (H - .5) / 2, d + .004, w * 2 - .03, H - .54, 0, o.uv || SG.news[0]);
        b.cyl('p', -w * .6, .78, d + .04, w * .6, .78, d + .04, .012, 0xb9bcc0, 6); b.box('p', w - .1, H - .2, d, w - .02, H - .08, d + .03, 0x8c9096) } },
    // 710 mm PVC traffic cone, two reflective collars, square black rubber base
    cone: { shape: 'cyl', half: [.18, .355, .18], mass: 3.2, material: 'plastic', tall: 1, snd: ['plastic_knock', 'plastic_knock'],
      build(b) { const rr = y => .14 - .105 * (y / .66), O = 0xe8591a; b.box('p', -.18, 0, -.18, .18, .045, .18, 0x161616); b.add('p', new T.CylinderGeometry(rr(.66), rr(0), .66, 14), MX(0, .045 + .33, 0), O, [.75, 1]);
        for (const [y0, y1] of [[.3, .4], [.46, .52]]) b.add('p', new T.CylinderGeometry(rr(y1) + .004, rr(y0) + .004, y1 - y0, 14), MX(0, .045 + (y0 + y1) / 2, 0), 0xe6e6e6) } },
    // folding A-frame wet floor sign, two yellow polypropylene panels
    wetsign: { shape: 'box', half: [.15, .31, .2], mass: 1.3, material: 'plastic', tall: 1, snd: ['plastic_knock', 'plastic_knock'],
      build(b) { for (const s of [-1, 1]) { b.add('p', GBOX, MX(0, .305, s * .1, s * .31, 0, 0, .3, .64, .012), 0xf2c81a); b.add('p', GPLANE, MX(0, .305, s * .108, s * .31, s > 0 ? 0 : Math.PI, 0, .29, .62, 1), 0xffffff, null, SG.wet) } b.box('p', -.07, .6, -.02, .07, .64, .02, 0xd8b014) } },
    // 33 L janitor mop bucket with side-press wringer on casters, string mop standing in it
    mopbucket: { shape: 'box', half: [.27, .36, .2], mass: 16, material: 'plastic', tall: 1, snd: ['plastic_knock', 'bucket_slosh'], water: 1,
      build(b) { const Y = 0xe6b800; for (const [x, z] of [[-.2, -.14], [.2, -.14], [-.2, .14], [.2, .14]]) b.cyl('p', x, .04, z - .015, x, .04, z + .015, .04, 0x2a2a2a, 8);
        b.box('p', -.26, .08, -.19, .26, .1, .19, Y); b.box('p', -.26, .1, -.19, -.24, .44, .19, Y, [.7, 1]); b.box('p', .24, .1, -.19, .26, .44, .19, Y, [.7, 1]); b.box('p', -.26, .1, -.19, .26, .44, -.17, Y, [.7, 1]); b.box('p', -.26, .1, .17, .26, .44, .19, Y, [.7, 1]);
        b.box('p', -.24, .1, -.17, .24, .36, .17, 0x23262a); b.box('p', .04, .44, -.19, .26, .66, .19, Y, [.8, 1]); b.box('p', .07, .5, -.16, .23, .67, .16, 0x1c1c1c); b.cyl('p', .27, .56, .0, .34, .98, .0, .014, 0x9a9da0, 6); b.cyl('p', .34, .98, -.06, .34, .98, .06, .018, 0x1c1c1c, 6);
        b.cyl('p', -.1, .2, 0, -.2, 1.36, .05, .014, 0xb09a6a, 6); b.box('p', -.17, .12, -.1, -.03, .34, .1, 0x9a9484) } },
    cardbox: { shape: 'box', half: [.22, .17, .17], mass: 2.5, material: 'cardboard', breakable: 1, hp: 25, snd: ['card_thud', 'card_thud'], burst: [7, [0xb08a5a, 0x9a7648, 0xd8d4c8, 0x8a2a2a, 0x3a4a6a], 'card_tear'],
      build(b, h) { b.box('p', -h[0], 0, -h[1 + 1], h[0], h[1] * 2, h[2], 0xd8c8b0, [.75, 1], SG.card) } },
    crate: { shape: 'box', half: [.3, .3, .3], mass: 14, material: 'wood', breakable: 1, hp: 60, snd: ['wood_knock', 'wood_knock'], burst: [10, [0x8a6a44, 0x735534, 0x927248], 'crate_break'], plank: 1,
      build(b, h) { const w = h[0], H = h[1] * 2; b.box('p', -w + .02, .02, -w + .02, w - .02, H - .02, w - .02, 0xffffff, [.7, 1], SG.crate); for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box('p', x * w - .03 * (x + 1) + .0, 0, z * w - .03 * (z + 1), x * w - .03 * (x - 1), H, z * w - .03 * (z - 1), 0x6e5232, [.7, 1]) } },
    // dairy crate, HDPE
    mcrate: { shape: 'box', half: [.165, .14, .165], mass: 1.4, material: 'plastic', snd: ['plastic_knock', 'plastic_knock'],
      build(b, h, o) { const w = h[0], H = h[1] * 2, c = o.col == null ? 0x1f4fa8 : o.col; b.box('p', -w, 0, -w, w, .015, w, c); for (const s of [-1, 1]) { for (const yy of [.02, .11, .2]) { b.box('p', -w, yy, s * w - .012 * (s + 1), w, yy + .06, s * w - .012 * (s - 1), c, [.8, 1]); b.box('p', s * w - .012 * (s + 1), yy, -w, s * w - .012 * (s - 1), yy + .06, w, c, [.8, 1]) }
          for (const u of [-w + .01, 0, w - .01]) { b.box('p', u - .012, 0, s * w - .012 * (s + 1), u + .012, H, s * w - .012 * (s - 1), c); b.box('p', s * w - .012 * (s + 1), 0, u - .012, s * w - .012 * (s - 1), H, u + .012, c) } } } },
    // a bay of the linear metal ceiling that has come down: slats still clipped to two carriers
    panel: { shape: 'box', half: [.9, .035, .34], mass: 5, material: 'metal', snd: ['metal_ping', 'sign_crash'],
      build(b, h) { for (let z = -h[2]; z < h[2] - .04; z += .135) b.box('p', -h[0], .02, z, h[0], .07, z + .05, 0xa9adb3); for (const x of [-h[0] * .6, h[0] * .6]) b.box('p', x - .02, 0, -h[2], x + .02, .025, h[2], 0x18191b) } },
    // T8 fluorescent tube, 1.2 m
    tube: { shape: 'cyl', half: [.019, .6, .019], mass: .3, material: 'glass', breakable: 1, hp: 1, snd: ['glass_tinkle', 'glass_tinkle'], burst: [9, [0xe8f0f8, 0xffffff, 0xcfd8e0], 'tube_pop'], flat: 1,
      build(b, h) { b.cyl('p', 0, .02, 0, 0, h[1] * 2 - .02, 0, .017, 0xe8eef0, 8); b.cyl('p', 0, 0, 0, 0, .02, 0, .018, 0x8c9096, 8); b.cyl('p', 0, h[1] * 2 - .02, 0, 0, h[1] * 2, 0, .018, 0x8c9096, 8) } },
    // collector's task chair: five-star base on casters, gas lift, upholstered seat and back
    chair: { shape: 'cyl', half: [.29, .49, .29], mass: 9, material: 'plastic', tall: 1, snd: ['plastic_knock', 'chair_clatter'],
      build(b) { for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283, cx = Math.cos(a) * .27, cz = Math.sin(a) * .27; b.cyl('p', 0, .09, 0, cx, .07, cz, .016, 0x1a1a1c, 5); b.cyl('p', cx - .015, .03, cz, cx + .015, .03, cz, .03, 0x101010, 8) }
        b.cyl('p', 0, .08, 0, 0, .42, 0, .024, 0x8c9096, 8); b.box('p', -.23, .42, -.22, .23, .5, .22, 0x26303c, [.8, 1]); b.box('p', -.02, .45, -.25, .02, .7, -.21, 0x1a1a1c); b.box('p', -.21, .62, -.27, .21, .98, -.22, 0x26303c, [.8, 1]) } },
    // steel folding chair
    fchair: { shape: 'box', half: [.23, .4, .24], mass: 4.5, material: 'metal', tall: 1, snd: ['metal_ping', 'chair_clatter'],
      build(b, h, o) { const c = o.col == null ? 0x6a6e74 : o.col; b.box('p', -.2, .43, -.19, .2, .455, .19, c); b.box('p', -.2, .6, -.215, .2, .8, -.195, c); for (const s of [-1, 1]) { b.cyl('p', s * .21, 0, .22, s * .21, .8, -.2, .012, 0xb4b8bc, 5); b.cyl('p', s * .21, 0, -.22, s * .21, .45, .18, .012, 0xb4b8bc, 5) } b.cyl('p', -.21, .2, .1, .21, .2, .1, .01, 0xb4b8bc, 5) } },
    // queue post with retractable belt
    stanchion: { shape: 'cyl', half: [.17, .49, .17], mass: 9, material: 'metal', tall: 1, snd: ['metal_ping', 'sign_crash'],
      build(b) { b.add('p', new T.CylinderGeometry(.17, .17, .025, 16), MX(0, .0125, 0), 0x1a1a1c); b.add('p', new T.CylinderGeometry(.05, .16, .06, 16), MX(0, .055, 0), 0x202224); b.cyl('p', 0, .08, 0, 0, .9, 0, .028, 0xb9bcc0, 10); b.cyl('p', 0, .9, 0, 0, .98, 0, .04, 0x151515, 10); b.box('p', .035, .91, -.02, .06, .97, .02, 0xa8201e) } },
    bottle: { shape: 'cyl', half: [.033, .115, .033], mass: .35, material: 'glass', breakable: 1, hp: 1, tall: 1, snd: ['glass_tinkle', 'glass_tinkle'], burst: [6, [0x2d5a34, 0x3d7a48, 0xbfe0e8], 'glass_break'], flat: 1,
      build(b, h, o) { const c = o.col == null ? 0x2d5a34 : o.col; b.add('p', new T.CylinderGeometry(.032, .032, .15, 10), MX(0, .075, 0), c, [.6, 1]); b.add('p', new T.CylinderGeometry(.012, .03, .04, 10), MX(0, .17, 0), c); b.cyl('p', 0, .19, 0, 0, .23, 0, .012, c, 8) } },
    // tied bundle of newspapers
    papers: { shape: 'box', half: [.19, .09, .15], mass: 5, material: 'paper', breakable: 1, hp: 15, snd: ['paper_flop', 'paper_flop'], burst: [12, [0xd6d2c4, 0xe8e4d8, 0xc8c4b6], 'paper_flop'], flat: 1,
      build(b, h) { b.box('p', -h[0], 0, -h[2], h[0], h[1] * 2, h[2], 0xb8b4a6, [.7, 1]); for (let y = .02; y < h[1] * 2; y += .025) b.box('p', -h[0] - .002, y, -h[2] - .002, h[0] + .002, y + .004, h[2] + .002, 0x8a867a); b.quad('p', 0, h[1] * 2 + .002, 0, h[0] * 2, h[2] * 2, 0, SG.paper, 0xffffff, -Math.PI / 2); b.box('p', -.012, -.002, -h[2] - .004, .012, h[1] * 2 + .004, h[2] + .004, 0xd8c890) } },
    // abandoned cabin suitcase, ribbed hard shell
    suitcase: { shape: 'box', half: [.19, .3, .12], mass: 9, material: 'plastic', tall: 1, snd: ['plastic_knock', 'prop_bump'],
      build(b, h, o) { const c = o.col == null ? 0x7a2230 : o.col; b.box('p', -.18, .04, -.115, .18, .56, .115, c, [.7, 1]); for (const x of [-.11, -.04, .04, .11]) b.box('p', x - .012, .06, -.12, x + .012, .54, .12, c, [.55, .8]); for (const x of [-.14, .14]) b.cyl('p', x, .025, -.02, x, .025, .02, .025, 0x151515, 8); for (const x of [-.07, .07]) b.cyl('p', x, .56, -.08, x, .6, -.08, .008, 0xb9bcc0, 5); b.box('p', -.085, .59, -.09, .085, .605, -.07, 0x1a1a1c) } },
    // 5 lb ABC dry chemical extinguisher knocked out of its cabinet
    extinguisher: { shape: 'cyl', half: [.07, .25, .07], mass: 5.5, material: 'metal', tall: 1, snd: ['metal_ping', 'sign_crash'],
      build(b) { b.add('p', new T.CylinderGeometry(.065, .065, .36, 12), MX(0, .18, 0), 0xb8161c, [.7, 1]); b.add('p', new T.SphereGeometry(.065, 12, 6, 0, 6.283, 0, 1.5708), MX(0, .36, 0), 0xb8161c); b.cyl('p', 0, .4, 0, 0, .46, 0, .02, 0x8c9096, 8); b.box('p', -.012, .44, -.02, .012, .5, .09, 0x151515); b.cyl('p', .03, .42, 0, .068, .2, .01, .009, 0x151515, 5); b.add('p', new T.CylinderGeometry(.0655, .0655, .13, 12, 1, true), MX(0, .2, 0), 0xe8e4d8) } },
    pallet: { shape: 'box', half: [.6, .072, .5], mass: 20, material: 'wood', breakable: 1, hp: 80, snd: ['wood_knock', 'wood_knock'], burst: [12, [0x8a6a44, 0x735534, 0x927248], 'crate_break'], plank: 1,
      build(b, h) { for (const z of [-h[2] + .04, 0, h[2] - .04]) b.box('p', -h[0], .02, z - .04, h[0], .122, z + .04, 0x7c5e3a); for (let i = 0; i < 7; i++) { const x = -h[0] + .05 + i * (h[0] * 2 - .1) / 6; b.box('p', x - .05, .122, -h[2], x + .05, .144, h[2], [0x927248, 0x84643e, 0x8a6a44][i % 3]) } for (const x of [-h[0] + .05, 0, h[0] - .05]) b.box('p', x - .05, 0, -h[2], x + .05, .02, h[2], 0x735534) } },
    // ---- other variants
    vend: { shape: 'box', half: [.475, .93, .39], mass: 280, material: 'metal', tall: 1, snd: ['vend_hit', 'vend_crash'], spill: [14, [0xc8202a, 0x2a62c8, 0xd8d8dc, 0xe0a020, 0x20a060]],
      build(b, h, o) { const w = h[0], d = h[2], H = h[1] * 2; b.box('p', -w, 0, -d, w, H, d, o.col || 0x1c2026, [.7, 1]); b.quad('p', 0, H * .5, d + .004, w * 2 * .94, H * .96, 0, SG.vend); b.box('p', -w * .7, .12, d, w * .3, .3, d + .03, 0x08090a) } },
    kbin: { shape: 'box', half: [.25, .475, .25], mass: 12, material: 'metal', tall: 1, snd: ['metal_ping', 'bin_crash'], spill: [12, PCOL],
      build(b, h, o) { const w = h[0], H = h[1] * 2; b.box('p', -w, 0, -w, w, H * .8, w, o.col || 0x3f464e, [.55, 1]); b.box('p', -w - .02, H * .8, -w - .02, w + .02, H, w + .02, 0x2a2e33); b.quad('p', 0, H * .89, w + .024, w * 1.2, H * .1, 0, W0, 0x050505); b.quad('p', 0, H * .45, w + .004, .3, .3, 0, SG.bin) } },
    cchair: { shape: 'box', half: [.225, .425, .225], mass: 5, material: 'plastic', tall: 1, snd: ['plastic_knock', 'chair_clatter'],
      build(b, h, o) { const c = o.col || 0xb02a2a, w = h[0], H = h[1] * 2; b.box('p', -w, .42, -w, w, .46, w, c); b.box('p', -w, .46, -w, w, H, -w + .04, c); [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([i, j]) => b.cyl('p', i * (w - .03), 0, j * (w - .03), i * (w - .03), .42, j * (w - .03), .014, 0x9da1a6, 5)) } },
    table: { shape: 'cyl', half: [.4, .37, .4], mass: 16, material: 'wood', tall: 1, snd: ['wood_knock', 'table_crash'], spill: [5, [0xe8e8e8, 0x8a6a40, 0xc8202a]],
      build(b, h, o) { const w = h[0], H = h[1] * 2; b.add('p', new T.CylinderGeometry(w, w, .035, 14), MX(0, H - .018, 0), o.col || 0xd9d6cf); b.cyl('p', 0, 0, 0, 0, H - .03, 0, .035, 0x70747a, 8); b.add('p', new T.CylinderGeometry(.26, .28, .03, 12), MX(0, .015, 0), 0x70747a) } }
  };
  const _pm = new T.Matrix4();
  function propBox(p) { const o = p.object, e = _pm.makeRotationFromQuaternion(o.quaternion).elements, h = p.half, ex = Math.abs(e[0]) * h[0] + Math.abs(e[4]) * h[1] + Math.abs(e[8]) * h[2], ey = Math.abs(e[1]) * h[0] + Math.abs(e[5]) * h[1] + Math.abs(e[9]) * h[2], ez = Math.abs(e[2]) * h[0] + Math.abs(e[6]) * h[1] + Math.abs(e[10]) * h[2];
    p.ia.box.min.set(o.position.x - ex, o.position.y - ey, o.position.z - ez); p.ia.box.max.set(o.position.x + ex, o.position.y + ey, o.position.z + ez); p.up = e[5]; return ey }
  /* place a prop standing on the floor at height y.  o: { recycle, col, uv, half, mass, rx, rz (lay it down), ... } */
  function addProp(type, x, y, z, yaw, o) { o = o || {}; const D = PDEF[type], h = (o.half || D.half).slice(), id = type + '_' + (PROPS.length + 1);
    const m = part(b => D.build(b, h, o)); m.geometry.translate(0, -h[1], 0); m.geometry.computeBoundingSphere(); m.geometry.computeBoundingBox(); m.name = id; m.rotation.set(o.rx || 0, yaw || 0, o.rz || 0); root.add(m);
    const p = { id, type, object: m, shape: D.shape, half: h, mass: o.mass || D.mass, material: D.material, breakable: !!D.breakable, hp: D.hp || 0, toppled: false, broken: false, spilled: false, up: 1 };
    p.ia = reg({ kind: 'prop', prop: p, box: new T.Box3(), pos: m.position, hit(pt, nn, f) { if (HOOK.propHit) HOOK.propHit(p, pt, nn, f); else propEvent(p, 'shot', { point: pt, normal: nn, force: f, own: true }) } });
    m.position.set(x, y, z); m.position.y = y + propBox(p) + .002; propBox(p); p.lying = p.up < .6; p.home = { x: m.position.x, y: m.position.y, z: m.position.z, yaw: yaw || 0 }; PROPS.push(p); PROPMAP[id] = p; return p }
  /* growing spill on the floor (mop water) */
  let puddleMat = null; function puddle(x, y, z, r) { puddleMat = puddleMat || M.puddle; const m = new T.Mesh(new T.CircleGeometry(1, 20), puddleMat); m.rotation.x = -Math.PI / 2; m.position.set(x, y + .004, z); m.scale.setScalar(.05); m.renderOrder = 3; root.add(m); let k = 0; UPD.push({ update(dt) { if (k >= 1) return; k = Math.min(1, k + dt / 3); const s = r * (1 - Math.pow(1 - k, 3)); m.scale.set(s, s * .8, 1) } }) }
  function propFloor(p) { const o = p.object.position; let y = Math.floor(o.y); if (solid) { let n = 0; while (n++ < 4 && !solid(Math.floor(o.x), y - 1, Math.floor(o.z))) y--; } return y }
  function breakProp(p, data) { if (p.broken) return; const D = PDEF[p.type], o = p.object.position.clone(); p.broken = p.dead = true; p.hp = 0; p.object.visible = false; p.ia.dead = true; p.ia.box.makeEmpty();
    const bu = D.burst || [6, [0x70747a], 'prop_bump']; sound(bu[2], o, 1); const dir = data && data.normal ? { x: -data.normal.x * .5, y: .4, z: -data.normal.z * .5 } : { y: .5 };
    if (D.plank) for (let i = 0; i < bu[0]; i++) { spill(o, dir, 1, bu[1], .1, .2, 2.4, true); const d = DB[(dI + DN - 1) % DN]; if (d) { d.s.x *= 3.2; d.s.z = .07 } } else spill(o, dir, bu[0], bu[1], D.flat ? .05 : .04, D.flat ? .16 : .11, 2.2, !!D.flat);
    if (p.material === 'glass') DB.forEach(d => { if (d && !d.snd) d.snd = 'glass_tinkle' }); if (p.type === 'cardbox' || p.type === 'crate') spill(o, { y: .6 }, 5, PCOL, .05, .1, 1.8) }
  /* phys -> level.  kinds: 'impact' { speed m/s | impulse, point } · 'topple' · 'upright' · 'shot' { point, normal, force } · 'break' · 'pickup' · 'drop' · 'throw' · 'scrape' { speed }
     (aliases accepted: collide, bump, land, hit, fall, knock, damage, destroy, grab, release, slide).  Returns true when the prop is now broken and should be removed from the simulation. */
  function propEvent(id, kind, data) { const p = typeof id === 'string' ? PROPMAP[id] : id; if (!p || p.broken) return !!(p && p.broken); data = data || {}; const D = PDEF[p.type], o = p.object.position, pt = data.point ? (data.point.isVector3 ? data.point : v3(data.point.x != null ? data.point.x : data.point[0], data.point.y != null ? data.point.y : data.point[1], data.point.z != null ? data.point.z : data.point[2])) : o;
    const sp = data.speed != null ? data.speed : data.impulse != null ? data.impulse / p.mass : 2.5;
    switch (kind) {
      case 'impact': case 'collide': case 'bump': case 'land': if (sp > .6) sound(D.snd[0], pt, clamp(sp / 6, .12, 1)); if (sp > 4 && p.material === 'metal') sparks(pt, 3, { x: 0, y: 1, z: 0 }, null, 2); if (p.breakable && p.hp <= 1 && sp > 3) { breakProp(p, data); return true } break;
      case 'topple': case 'fall': case 'knock': if (p.toppled) break; p.toppled = true; sound(D.snd[1], o, 1);
        if (!p.spilled) { p.spilled = true; const y = propFloor(p), ux = p.object.matrixWorld.elements[4], uz = p.object.matrixWorld.elements[6], top = v3(o.x + ux * p.half[1], o.y + .15, o.z + uz * p.half[1]);
          if (D.spill) spill(top, { x: ux * .8, z: uz * .8, y: .25 }, D.spill[0], D.spill[1], .04, D.flat ? .16 : .1, 2.2, !!D.flat);
          if (D.water) { puddle(top.x, y, top.z, .95); spill(top, { x: ux, z: uz, y: .3 }, 10, [0x3a4650, 0x55626c], .02, .06, 2.6, true) } } break;
      case 'upright': p.toppled = false; break;
      case 'shot': case 'hit': case 'damage': { const nn = data.normal && data.normal.isVector3 ? data.normal : null; sound(p.material === 'glass' ? 'glass_crack' : D.snd[0], pt, .8); if (p.material === 'metal') sparks(pt, 4, nn); else spill(pt, nn ? { x: nn.x * .5, y: .3, z: nn.z * .5 } : { y: .4 }, 2, (D.burst && D.burst[1]) || [0x8a8a8a], .015, .04, 1.6, true);
        if (p.type === 'bin' && !p.spilled) spill(pt, { y: .5 }, 2, PCOL, .04, .08, 1.6); if (p.type === 'mopbucket' && !p.leak) { p.leak = true; puddle(o.x, propFloor(p), o.z, .45) }
        if (data.own && p.breakable) { p.hp -= (data.force || 1) * 12; if (p.hp <= 0) { breakProp(p, data); return true } } break }
      case 'break': case 'destroy': breakProp(p, data); return true;
      case 'pickup': case 'grab': sound(D.snd[0], o, .25); break;
      case 'drop': case 'release': case 'throw': break;
      case 'scrape': case 'slide': if (sp > .8 && (p.scr = (p.scr || 0) + 1) % 12 === 0) sound(p.material === 'metal' ? 'prop_scrape' : 'prop_rock', o, clamp(sp / 5, .1, .6)); break }
    return false }
  /* per frame: keep each prop's hit box on its mesh and notice a topple even if phys did not report one */
  function updProps() { for (const p of PROPS) { if (p.broken) continue; propBox(p); if (p.lying) continue; const D = PDEF[p.type]; if (D.tall) { if (p.up < .45 && !p.toppled) propEvent(p, 'topple', { auto: true }); else if (p.up > .92 && p.toppled) p.toppled = false } } }
  /* legacy helper used by the line2 / path layouts */
  function addKnock(kind, x, y, z, yaw, col) { return addProp(kind === 'bin' ? (variant === 'path' ? 'kbin' : 'bin') : kind === 'chair' ? 'cchair' : kind, x, y, z, yaw, { col }) }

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
    for (const sx of [-1, 1]) endWall(sx, L, W, CY, pbox); surf(-L, 0, L, W, .8, 1.3, 'tile'); surf(-63, -4, 63, 0, -.5, .6, 'concrete');
  }

  // ---------------- STAIRS / ESCALATORS.  Voxel steps are 1 m blocks every 2 m of run; the visible flight is a true 1:2 stair above them.
  // level.camLift(x,y,z) returns how far the visible tread is above the voxel step so the game can lift the camera smoothly.
  const LIFTS = [];
  function shear(k, ax, aA, aB, sA, yA, sB, yB, h0, h1, col) { const g = GBOX.clone().toNonIndexed(), p = g.attributes.position, flip = (aB - aA) * (sB - sA) < 0; for (let i = 0; i < p.count; i++) { const u = p.getX(i) + .5, v = p.getY(i) + .5, w = p.getZ(i) + .5, s = lerp(sA, sB, w), y = lerp(yA, yB, w) + lerp(h0, h1, v);
      if (ax === 'z') p.setXYZ(i, lerp(aA, aB, u), y, s); else p.setXYZ(i, s, y, lerp(aB, aA, u)) }
    if (flip) for (let i = 0; i < p.count; i += 3) { const x = p.getX(i + 1), y = p.getY(i + 1), z = p.getZ(i + 1); p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)); p.setXYZ(i + 2, x, y, z) } g.computeVertexNormals(); return B.add(k, g, new T.Matrix4(), col) }
  /* S: { ax:'z'|'x' (direction of travel), a0,a1 (width range on the other axis), s0 (low end of the footprint), y0, rise (m), esc:[[a0,a1]...],
          rev (flight climbs toward -s instead of +s), vt/vc (voxel type / colour of the solid under the flight), snow, open:[lo,hi] sides that need a balustrade collider } */
  function stairs(S) { const ax = S.ax || 'z', N = S.rise, run = N * 2, ms = s => S.rev ? 2 * S.s0 + run - s : s, P3 = (a, y, s) => ax === 'z' ? [a, y, ms(s)] : [ms(s), y, a];
    const bm = (k, a0, y0, s0, a1, y1, s1, c, g) => ax === 'z' ? B.box(k, a0, y0, ms(s0), a1, y1, ms(s1), c, g) : B.box(k, ms(s0), y0, a0, ms(s1), y1, a1, c, g);
    const sb = (a0, y0, s0, a1, y1, s1, kind) => ax === 'z' ? solidBox(a0, y0, ms(s0), a1, y1, ms(s1), kind, 'metal') : solidBox(ms(s0), y0, a0, ms(s1), y1, a1, kind, 'metal');
    const vt = S.vt == null ? VT.CONC : S.vt, vc = S.vc == null ? 0x77797c : S.vc;
    for (let s = 0; s < run; s++) { const j = Math.floor(s / 2), c = S.rev ? S.s0 + run - 1 - s : S.s0 + s; if (j > 0) { if (ax === 'z') vfill(S.a0, S.y0, c, S.a1 - 1, S.y0 + j - 1, c, vt, vc); else vfill(c, S.y0, S.a0, c, S.y0 + j - 1, S.a1 - 1, vt, vc) } }
    LIFTS.push({ ax, a0: S.a0, a1: S.a1, s0: S.s0, s1: S.s0 + run, y0: S.y0, rev: !!S.rev });
    if (ax === 'z') surf(S.a0, S.s0, S.a1, S.s0 + run, S.y0 - .5, S.y0 + N + .5, 'concrete'); else surf(S.s0, S.a0, S.s0 + run, S.a1, S.y0 - .5, S.y0 + N + .5, 'concrete');
    const flights = [[S.a0, S.a1, false]];
    (S.esc || []).forEach(e => { const f = flights.pop(); if (e[0] > f[0]) flights.push([f[0], e[0], false]); flights.push([e[0], e[1], true]); if (e[1] < f[1]) flights.push([e[1], f[1], false]); if (ax === 'z') SURF.unshift([e[0], S.s0 - 1.2, e[1], S.s0 + run + 1.2, S.y0 - .5, S.y0 + N + .5, 'metal_grate']); else SURF.unshift([S.s0 - 1.2, e[0], S.s0 + run + 1.2, e[1], S.y0 - .5, S.y0 + N + .5, 'metal_grate']) });
    const yAt = s => S.y0 + (s - S.s0) / 2, sE = S.s0 + run, cy = (p, q, r, c) => B.cyl('steel', p[0], p[1], p[2], q[0], q[1], q[2], r || .024, c || 0xc4c8cc, 6);
    /* handrail with returns at both ends, and a thin stepped collider under it (one box per metre of run) */
    const rail = (a, hh, c, r, col) => { cy(P3(a, yAt(S.s0) + hh, S.s0), P3(a, yAt(sE) + hh, sE), r, c); cy(P3(a, yAt(S.s0) + hh, S.s0 - .35), P3(a, yAt(S.s0) + hh, S.s0), r, c); cy(P3(a, yAt(sE) + hh, sE), P3(a, yAt(sE) + hh, sE + .35), r, c);
      if (col) for (let s = S.s0; s < sE; s++) sb(a - .03, yAt(s) + (col === 2 ? 0 : .78), s, a + .03, yAt(s + 1) + hh + .03, s + 1, 'handrail') };
    const openLo = !S.walls || S.walls[0] === 0, openHi = !S.walls || S.walls[1] === 0;
    for (const [a0, a1, esc] of flights) { const ia = esc ? .14 : 0;
      if (!esc && S.deck) { shear('stain', ax, a0, a1, ms(S.s0 - .9), S.y0, ms(sE + .9), S.y0 + N, 0, .96, 0xa9adb3); for (let s = S.s0 - 1; s < sE + 1; s++) sb(a0, yAt(clamp(s, S.s0, sE)), s, a1, yAt(clamp(s + 1, S.s0, sE)) + .96, s + 1, 'escalator'); continue }
      for (let i = 0; i < N * 6; i++) { const s = S.s0 + i / 3, top = S.y0 + (i + 1) / 6; bm(esc ? 'steel' : 'conc', a0 + ia, top - .5, s, a1 - ia, top, s + 1 / 3 + .01, esc ? 0x34373c : 0x8d8f92, [.55, 1]); bm('paint', a0 + ia, top, s, a1 - ia, top + .004, s + (esc ? .03 : .05), esc ? 0xc8a820 : 0x35373a) }
      if (esc) { for (const a of [a0, a1 - .14]) { shear('stain', ax, a, a + .14, ms(S.s0 - .9), S.y0, ms(sE + .9), S.y0 + N, .0, .92, 0x9da1a6); shear('paint', ax, a - .01, a + .15, ms(S.s0 - .9), S.y0, ms(sE + .9), S.y0 + N, .92, 1.0, 0x0c0c0e);
          for (let s = S.s0 - 1; s < sE + 1; s++) sb(a, yAt(clamp(s, S.s0, sE)), s, a + .14, yAt(clamp(s + 1, S.s0, sE)) + 1.0, s + 1, 'escalator') }
        bm('steel', a0 + .14, S.y0 - .0, S.s0 - 1.1, a1 - .14, S.y0 + .012, S.s0, 0x70747a); bm('steel', a0 + .14, S.y0 + N, sE, a1 - .14, S.y0 + N + .012, sE + 1.1, 0x70747a);
        for (let k = 0; k < 9; k++) { bm('paint', a0 + .14, S.y0 + .012, S.s0 - 1.05 + k * .12, a1 - .14, S.y0 + .016, S.s0 - 1.0 + k * .12, 0x2a2c30); bm('paint', a0 + .14, S.y0 + N + .012, sE + .05 + k * .12, a1 - .14, S.y0 + N + .016, sE + .1 + k * .12, 0x2a2c30) } }
      else { const lo = a0 <= S.a0 + .01, hi = a1 >= S.a1 - .01; rail(a0 + .09, .95, null, null, lo && openLo ? 2 : 1); rail(a1 - .09, .95, null, null, hi && openHi ? 2 : 1); if (a1 - a0 > 3.2) { const m = (a0 + a1) / 2; rail(m, .95, null, null, 2); rail(m, .5, 0x8c9096, .016); for (let s = S.s0 + .1; s < sE; s += 1.9) { const p = P3(m, yAt(s), s); B.cyl('steel', p[0], p[1], p[2], p[0], p[1] + .95, p[2], .022, 0xb4b8bc, 6) } }
        for (const a of [a0 + .09, a1 - .09]) { const open = a < (a0 + a1) / 2 ? (lo && openLo) : (hi && openHi); for (let s = S.s0 + .3; s < sE; s += open ? 1.2 : 2.4) { const p = P3(a, yAt(s) + .95, s), q = open ? P3(a, yAt(s), s) : P3(a + (a < (a0 + a1) / 2 ? -.09 : .09), yAt(s) + .86, s); B.cyl('steel', p[0], p[1], p[2], q[0], q[1], q[2], open ? .018 : .012, 0x9a9da0, 5) }
          if (open) { cy(P3(a, yAt(S.s0) + .5, S.s0), P3(a, yAt(sE) + .5, sE), .014, 0x9a9da0); cy(P3(a, yAt(S.s0) + .12, S.s0), P3(a, yAt(sE) + .12, sE), .014, 0x9a9da0) } } } }
    if (S.snow) for (let i = 0; i < S.snow; i++) { const s = S.s0 + run * (.35 + R() * .65), a = lerp(S.a0 + .2, S.a1 - .6, R()), ti = Math.floor((s - S.s0) * 3), top = S.y0 + (ti + 1) / 6; bm('snow', a, top, S.s0 + ti / 3 + .06, a + .25 + R() * .7, top + .015 + R() * .03, S.s0 + ti / 3 + .3, 0xffffff) }
  }
  const camLift = (x, y, z) => { for (const l of LIFTS) { const a = l.ax === 'z' ? x : z; let s = l.ax === 'z' ? z : x; if (a >= l.a0 && a < l.a1 && s >= l.s0 && s < l.s1) { if (l.rev) s = l.s0 + l.s1 - s; const d = l.y0 + (s - l.s0) / 2 - y; if (d > -.2 && d < 1.2) return clamp(d, 0, 1) } } return 0 };

  // ---------------- ELEVATOR.  Stainless front, sliding doors, call button you press by shooting it or bumping into it.
  function elevator(xc, y, zf, dz, working, box, noSign) { const yw = dz > 0 ? 0 : Math.PI, Z = d => zf + dz * d, zb = (k, x0, y0, d0, x1, y1, d1, c, g, uv) => B.box(k, x0, y0, Z(d0), x1, y1, Z(d1), c, g, uv);
    zb('stain', xc - 2.05, y, .07, xc - 1.0, y + 2.5, .11, 0xa8acb2, [.65, 1], W0); zb('stain', xc + 1.0, y, .07, xc + 2.05, y + 2.5, .11, 0xa8acb2, [.65, 1], W0); zb('stain', xc - 2.05, y + 2.1, .07, xc + 2.05, y + 2.5, .12, 0xa8acb2, null, W0);
    zb('stain', xc - 2.05, y, 0, xc - 2.0, y + 2.5, .11, 0x8c9096, null, W0); zb('stain', xc + 2.0, y, 0, xc + 2.05, y + 2.5, .11, 0x8c9096, null, W0);
    zb('prop', xc - 2.05, y + 2.5, 0, xc + 2.05, y + 3.0, .1, 0x101216, null, W0); B.quad('prop', xc - .75, y + 2.75, Z(.104), 2.3, .45, yw, SG.elev);
    zb('paint', xc - 2.05, y + 3.0, 0, xc + 2.05, y + 3.9, .06, 0x15181b); zb('glass', xc - .9, y + 3.08, .06, xc + .9, y + 3.8, .07, 0xffffff);
    const lamp = new T.Mesh(new T.PlaneGeometry(.1, .1), M.glow.clone()); lamp.material.vertexColors = false; lamp.material.color.setRGB(.1, .1, .1); lamp.position.set(xc + 1.4, y + 1.2 + .1, Z(.116)); lamp.rotation.y = yw; root.add(lamp);
    B.quad('stain', xc + 1.4, y + 1.2, Z(.112), .16, .32, yw, SG.call); const bp = v3(xc + 1.4, y + 1.2, Z(.11));
    const leaf = s => { const m = part(b => { b.box('p', 0, 0, -.02, 1.0, 2.1, .02, 0xb2b6bc, [.7, 1], W0); b.box('p', .28, .95, -.026, .72, 1.85, .026, 0x080c0f, null, W0) }, M.stain); m.position.set(s < 0 ? xc - 1 : xc, y, Z(.035)); root.add(m); return m }, lf = working ? [leaf(-1), leaf(1)] : null;
    if (!working) for (const s of [-1, 0]) { zb('stain', xc + s + .005, y, .015, xc + s + .995, y + 2.1, .055, 0xb2b6bc, [.7, 1], W0); zb('prop', xc + s + .28, y + .95, .009, xc + s + .72, y + 1.85, .061, 0x080c0f, null, W0) }
    const ec = dynBox('elevator_door', 'metal'), ecs = () => ec.set(xc - 1, y, Z(0), xc + 1, y + 2.1, Z(.1)); ecs();
    let seg = null; if (working) { SURF.unshift([xc - 1, Math.min(zf, zf - dz * 2), xc + 1, Math.max(zf, zf - dz * 2), y - .2, y + .4, 'rubber']); const C = d => zf - dz * d, cb = (k, x0, y0, d0, x1, y1, d1, c, g, uv) => B.box(k, x0, y0, C(d0), x1, y1, C(d1), c, g, uv);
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
        const e = open * open * (3 - 2 * open); if (lf) { lf[0].position.x = xc - 1 - e * .93; lf[1].position.x = xc + e * .93 } if (open > .6) { if (ec.enabled) ec.off() } else if (!ec.enabled) ecs() } });
    reg({ kind: 'elevdoor', box: bx3(xc - 2.05, y, Z(0), xc + 2.05, y + 2.5, Z(.14)), pos: v3(xc, y + 1.2, zf), hit(p, nn) { if (st !== 'idle' && open > .6) return; sound('metal_ping', p, .8); sparks(p, 5, nn) } });
    if (!noSign) B.quad('prop', xc - 2.45, y + 1.5, Z(.012), .3, .5, yw, SG.elevS);
    solidBox(xc - 2.05, y, Z(0), xc - 1, y + 2.5, Z(.12), 'elevator', 'metal'); solidBox(xc + 1, y, Z(0), xc + 2.05, y + 2.5, Z(.12), 'elevator', 'metal'); solidBox(xc - 1, y + 2.1, Z(0), xc + 1, y + 3.0, Z(.12), 'elevator', 'metal');
  }

  // ---------------- CONCOURSE: stair slot up from the lower level, mezzanine with fare line, walkway corridor, stairs to the street
  function concourse(G) { const wc = G.wallCol, y = 6, mid = (G.sx0 + G.sx1) / 2, mbox = [G.mx0 - 1.2, 5.5, 7.8, G.mx1 + 1.2, 9.6, G.mz1 + 1.2], sbox = [G.sx0 - 1.2, .4, 7.5, G.sx1 + 1.2, 9.6, 20.5];
    vfill(G.mx0, 5, 9, G.mx1 - 1, 5, G.mz1 - 1, VT.BRICK, 0xffffff); vfill(G.mx0 - 1, 9, 8, G.mx1, 9, G.mz1, VT.CONC, 0x6a6c70);
    vfill(G.mx0 - 1, 6, 8, G.mx1, 8, 8, VT.BRICK, wc); vfill(G.mx0 - 1, 6, G.mz1, G.mx1, 8, G.mz1, VT.BRICK, wc); vfill(G.mx0 - 1, 6, 9, G.mx0 - 1, 8, G.mz1 - 1, VT.BRICK, wc); vfill(G.mx1, 6, 9, G.mx1, 8, G.mz1 - 1, VT.BRICK, wc);
    vcarve(G.sx0, 5, 9, G.sx1 - 1, 5, 18); vcarve(G.sx0, 1, 8, G.sx1 - 1, 4, 8); vfill(G.sx0, 0, 8, G.sx1 - 1, 0, 18, VT.BRICK, 0xffffff);
    vfill(G.sx0 - 1, 1, 9, G.sx0 - 1, 6, 18, VT.BRICK, wc); vfill(G.sx1, 1, 9, G.sx1, 6, 18, VT.BRICK, wc); vfill(G.sx0, 1, 19, G.sx1 - 1, 4, 19, VT.CONC, 0x5a5c60);
    vfill(G.sx0 - 2, 0, 9, G.sx0 - 2, 4, 9, VT.CONC, 0x333333); // seal behind the wall return
    stairs({ a0: G.sx0, a1: G.sx1, s0: 9, y0: 1, rise: 5, esc: G.esc, snow: G.stairSnow, walls: [1, 1] }); surf(G.mx0, 9, G.cx1 + 12, G.mz1 + 1, 5.8, 6.4, 'tile');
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
    stairs({ ax: 'x', a0, a1, s0: x1, y0: 6, rise: 3, snow: 16, walls: [1, 1] });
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
    posterFrame(x0 + 6, 2.6, z1, Math.PI, SG.ads[1], 1.15, 2.0); screen(x0 + 10.5, 2.7, z1, Math.PI, 1.1, 1.95, SG.ads[4], .6); screen(x1 - 2.5, 2.7, z1, Math.PI, 1.1, 1.95, SG.ads[2], .8);
    litter(x0, -4.8, x1, z1 - .3, 1, 60); drip(x0 + 7.3, 4.7, 2.2, 3.7); drip(x1 - 9.6, 4.7, -3.1, 3.7); drip(x0 + 15.2, 4.7, 5.6, 3.7); cctv(x0 + 1, 4.7, z1 - 1, Math.PI * .75); cctv(x1 - 1, 4.7, -4, -Math.PI * .5);
    OUT.shopSpots.push({ x: x1 - .4, y: 2.4, z: -4, kind: 'wall-buy', face: [-1, 0, 0] });
  }

  // ---------------- TRAIN: Toronto Rocket style set (data/research/ttc-bayview.md section 5): 23 m x 3.14 m cars, four 1.5 m doorways a side, open gangways,
  // unpainted stainless shell with separately gasketed windows, black cab mask over a silver apron, cream interior with dark red seats, blue priority seats and maroon-sheathed poles.  No operator marks.
  // arrive() slides in, brakes, opens the platform-side doors; depart() leaves.  train.colliders() gives phys the current car bodies with gaps at open doors.
  function makeTrain(zc, stopX, nCars, ps, lim) { ps = ps || 1; lim = lim || 64; const g = new T.Group(); g.visible = false; root.add(g);
    const CL = 23, GAP = .5, total = nCars * CL + (nCars - 1) * GAP, half = total / 2, Y0 = 1.03, YC = Y0 + 2.12, YS = Y0 + 2.27, HW = 1.57, DW = 1.5, DH = 1.95, DOORS = [-8.625, -2.875, 2.875, 8.625], NOSE = .5, GW = .72, RG = .7475;
    const mk = () => { const b = new Batch(); b.duv = W0; return b }, sh = mk(), inn = mk(), gl = mk(), gs = mk(), dA = mk(), dB = mk(), SS = 0xb8bcc2, RD = 0xc4161c, BK = 0x0b0d0f, WH = 0xe6e2d6, SEAT = 0x8a1c28, PRI = 0x1b55b0, POLE = 0x7a1a26, wheelX = [], LB = [];
    const lb = (x0, y0, z0, x1, y1, z1, kind, mat, door) => LB.push([Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), kind, mat || 'metal', door | 0]);
    SG.carRed = SG.carRed || A.sign(96, 40, (g2, w, h) => { g2.fillStyle = '#b8bcc2'; g2.fillRect(0, 0, w, h); txt(g2, '6191', w / 2, h / 2 + 2, 30, '#b3161b', 'center', 700) }, 0);
    SG.route = SG.route || A.sign(512, 48, (g2, w, h) => { g2.fillStyle = '#e8e9ea'; g2.fillRect(0, 0, w, h); g2.strokeStyle = V.accentCss; g2.lineWidth = 6; g2.beginPath(); g2.moveTo(40, 20); g2.lineTo(w - 40, 20); g2.stroke(); for (let i = 0; i < 5; i++) { const x = 40 + i * (w - 80) / 4; g2.fillStyle = '#fff'; g2.beginPath(); g2.arc(x, 20, 8, 0, 7); g2.fill(); g2.strokeStyle = '#16181a'; g2.lineWidth = 3; g2.stroke(); g2.fillStyle = '#16181a'; g2.fillRect(x - 22, 36, 44, 4) } }, .25);
    for (let c = 0; c < nCars; c++) { const cx = -half + CL / 2 + c * (CL + GAP), xa = cx - CL / 2, xb = cx + CL / 2;
      // underframe, bogies (wheel 0.71 m), equipment boxes
      sh.box('p', xa + .5, .5, -1.2, xb - .5, Y0 - .1, 1.2, 0x15171a); for (const q of [-3.4, -.6, 2.6]) sh.box('p', cx + q, .32, -1.3, cx + q + 2.2, .9, 1.3, 0x1c1f23);
      for (const bq of [-7.6, 7.6]) { sh.box('p', cx + bq - 1.6, .3, -1.1, cx + bq + 1.6, .72, 1.1, 0x121315); for (const wq of [-1.0, 1.0]) { wheelX.push(cx + bq + wq); for (const zz of [-RG, RG]) sh.cyl('p', cx + bq + wq, .555, zz - .065, cx + bq + wq, .555, zz + .065, .355, 0x34363a, 14) } }
      sh.box('p', xa, Y0 - .1, -HW, xb, Y0, HW, 0x70747a); sh.box('p', xa, YS, -HW, xb, YS + .1, HW, 0x9a9ea4); sh.box('p', xa + .05, YS + .1, -HW + .2, xb - .05, YS + .2, HW - .2, 0x90949a); sh.box('p', xa + .1, YS + .2, -HW + .5, xb - .1, YS + .27, HW - .5, 0x878b91);
      for (const q of [-5.6, 5.6]) sh.box('p', cx + q - 1.7, YS + .27, -.85, cx + q + 1.7, YS + .36, .85, 0x6a6e74);
      lb(xa, .3, -HW, xb, Y0, HW, 'train_floor'); lb(xa, YS, -HW, xb, YS + .36, HW, 'train_roof');
      // interior floor, ceiling, light strips, overhead bars
      inn.box('p', xa + .02, Y0, -HW + .08, xb - .02, Y0 + .012, HW - .08, 0x6c7074); inn.box('p', xa + .02, Y0 + .012, -.035, xb - .02, Y0 + .014, .035, 0xa8201e); inn.box('p', xa + .02, YC, -HW + .08, xb - .02, YC + .04, HW - .08, WH);
      for (const zz of [-.55, .55]) { gl.box('p', xa + .6, YC - .014, zz - .09, xb - .6, YC, zz + .09, [1.3, 1.4, 1.5]); inn.cyl('p', xa + 1.2, YC - .27, zz * 1.15, xb - 1.2, YC - .27, zz * 1.15, .016, 0xc9ccd0, 6) }
      for (const sz of [-1, 1]) { const zo = sz * HW, zi = sz * (HW - .08), wb = (b, a0, y0, a1, y1, col, gr) => b.box('p', a0, y0, Math.min(zo, zi), a1, y1, Math.max(zo, zi), col, gr), il = (a0, y0, a1, y1) => inn.box('p', a0, y0, Math.min(zi, zi - sz * .012), a1, y1, Math.max(zi, zi - sz * .012), WH), spans = []; let e = xa;
        for (const d of DOORS) { spans.push([e, cx + d - DW / 2]); e = cx + d + DW / 2 } spans.push([e, xb]);
        for (const [s0, s1] of spans) { wb(sh, s0, Y0, s1, Y0 + .85, SS, [.7, 1]); wb(sh, s0, Y0 + 1.9, s1, YS, SS); const wp = s1 - s0 > 2 ? .42 : .2, wins = s1 - s0 > 3.4 ? [[s0 + wp, (s0 + s1) / 2 - .16], [(s0 + s1) / 2 + .16, s1 - wp]] : [[s0 + wp, s1 - wp]]; wb(sh, s0, Y0 + .85, s0 + wp, Y0 + 1.9, SS); wb(sh, s1 - wp, Y0 + .85, s1, Y0 + 1.9, SS); if (wins.length > 1) wb(sh, wins[0][1], Y0 + .85, wins[1][0], Y0 + 1.9, SS); wb(sh, s0, Y0 + .85, s1, Y0 + .98, SS); wb(sh, s0, Y0 + 1.8, s1, Y0 + 1.9, SS);
          for (const [w0, w1] of wins) { sh.box('p', w0 - .04, Y0 + .94, zo - .005, w1 + .04, Y0 + .98, zo + .005, BK); sh.box('p', w0 - .04, Y0 + 1.8, zo - .005, w1 + .04, Y0 + 1.84, zo + .005, BK); sh.box('p', w0 - .04, Y0 + .94, zo - .005, w0, Y0 + 1.84, zo + .005, BK); sh.box('p', w1, Y0 + .94, zo - .005, w1 + .04, Y0 + 1.84, zo + .005, BK); gs.box('p', w0, Y0 + .98, sz * (HW - .05), w1, Y0 + 1.8, sz * (HW - .03), 0xffffff) }
          for (const yy of [.2, .48, 2.05]) sh.box('p', s0, Y0 + yy, zo - .006, s1, Y0 + yy + .025, zo + .006, 0x9da1a7);
          il(s0, Y0, s1, Y0 + .98); il(s0, Y0 + 1.9, s1, YC); lb(s0, Y0, zi, s1, YS, zo, 'train_wall');
          if (s1 - s0 > 2) { const n = Math.floor((s1 - s0 - .5) / .46), u0 = (s0 + s1) / 2 - n * .23, zs0 = sz * (HW - .1), zs1 = sz * (HW - .56);
            for (let i = 0; i < n; i++) { const u = u0 + i * .46, col = (i === 0 || i === n - 1) ? PRI : SEAT; inn.box('p', u + .01, Y0 + .4, Math.min(zs0, zs1), u + .45, Y0 + .47, Math.max(zs0, zs1), col, [.75, 1]); inn.box('p', u + .01, Y0 + .5, Math.min(zs0, zs0 - sz * .09), u + .45, Y0 + .92, Math.max(zs0, zs0 - sz * .09), col, [.8, 1]) }
            inn.box('p', u0, Y0 + .3, Math.min(zs0, zs1 + sz * .03), u0 + n * .46, Y0 + .4, Math.max(zs0, zs1 + sz * .03), WH, [.7, 1]); lb(u0, Y0, zs0, u0 + n * .46, Y0 + .47, zs1, 'seat', 'plastic'); lb(u0, Y0 + .47, zs0, u0 + n * .46, Y0 + .92, zs0 - sz * .1, 'seat', 'plastic');
            for (const u of [u0 - .06, u0 + n * .46 + .06]) { inn.cyl('p', u, Y0, zs1, u, YC, zs1, .018, 0xc9ccd0, 8); inn.cyl('p', u, Y0 + .75, zs1, u, Y0 + 1.85, zs1, .023, POLE, 8); inn.box('p', u - .012, Y0 + .3, Math.min(zs0, zs1), u + .012, Y0 + 1.25, Math.max(zs0, zs1), WH); lb(u - .03, Y0, zs0, u + .03, Y0 + 1.25, zs1, 'pole') } } }
        for (const d of DOORS) { const a0 = cx + d - DW / 2, a1 = cx + d + DW / 2; wb(sh, a0, Y0 + DH, a1, YS, SS); gl.box('p', cx + d - .05, Y0 + DH + .2, zo - .006 * 1, cx + d + .05, Y0 + DH + .26, zo + .006, [1.6, .7, .1]); il(a0, Y0 + DH, a1, YC);
          inn.quad('p', cx + d, Y0 + DH + .09, zi - sz * .014, 1.3, .12, sz > 0 ? Math.PI : 0, SG.route); inn.box('p', a0, Y0 + .012, Math.min(zi, zi - sz * .18), a1, Y0 + .016, Math.max(zi, zi - sz * .18), 0xa8201e);
          lb(a0, Y0 + DH, zi, a1, YS, zo, 'train_wall'); lb(a0, Y0, sz * (HW - .07), a1, Y0 + DH, sz * (HW - .01), 'train_door', 'metal', sz === ps ? 1 : 2);
          for (const [b, l0] of sz === ps ? [[dA, a0], [dB, cx + d]] : [[sh, a0], [sh, cx + d]]) { b.box('p', l0, Y0, sz * (HW - .055), l0 + DW / 2, Y0 + DH, sz * (HW - .015), 0xa9adb3, [.75, 1]); b.box('p', l0 + .14, Y0 + .95, sz * (HW - .06), l0 + DW / 2 - .14, Y0 + 1.82, sz * (HW - .01), BK); b.box('p', l0 + (l0 < cx + d ? DW / 2 - .02 : 0), Y0, sz * (HW - .058), l0 + (l0 < cx + d ? DW / 2 : .02), Y0 + DH, sz * (HW - .012), 0x141618) } }
      }
      if (c === 0 || c === nCars - 1) for (const sz of [-1, 1]) { const xq = c === 0 ? xa + 2.5 : xb - 2.5; inn.quad('p', xq, Y0 + 1.5, sz * (HW + .006), .42, .17, sz > 0 ? 0 : Math.PI, SG.carRed); gl.box('p', xq - .03, Y0 + 1.72, sz * HW - .006, xq + .03, Y0 + 1.78, sz * HW + .006, [.3, .6, 2.4]) }
      for (const d of DOORS) { inn.cyl('p', cx + d, Y0, 0, cx + d, YC, 0, .018, 0xc9ccd0, 8); inn.cyl('p', cx + d, Y0 + .75, 0, cx + d, Y0 + 1.85, 0, .024, POLE, 8); lb(cx + d - .03, Y0, -.03, cx + d + .03, YC, .03, 'pole') }
      for (const en of [-1, 1]) { const xe = en < 0 ? xa : xb, cab = (c === 0 && en < 0) || (c === nCars - 1 && en > 0), yw = en > 0 ? Math.PI / 2 : -Math.PI / 2, X = d => xe + en * d;
        if (cab) { const lead = c === 0 && en < 0, zn = HW - .1;
          sh.box('p', X(0), Y0 - .1, -HW, X(.06), YS, HW, SS); sh.box('p', X(.06), Y0 - .32, -zn, X(NOSE), Y0 + .7, zn, 0x7c8086, [.6, 1]); sh.box('p', X(.06), Y0 + .7, -zn, X(NOSE), YS - .04, zn, BK); sh.box('p', X(.06), YS - .04, -zn, X(NOSE - .12), YS + .12, zn, 0x2a2c30); sh.box('p', X(NOSE - .02), Y0 - .42, -1.2, X(NOSE + .1), Y0 - .2, 1.2, 0x101113); sh.box('p', X(NOSE), .55, -.16, X(NOSE + .42), .8, .16, 0x2a2c30);
          for (const zz of [-1, 1]) { sh.box('p', X(NOSE), Y0 + .28, zz * 1.0, X(NOSE + .008), Y0 + .7, zz * zn, BK); sh.box('p', X(NOSE), Y0 + .5, zz * .7, X(NOSE + .008), Y0 + .7, zz * 1.0, BK); sh.box('p', X(.06), Y0 + .28, zz * (zn - .003), X(NOSE), Y0 + .7, zz * (zn + .004), BK) }
          for (const zz of [-.36, .36]) sh.box('p', X(NOSE), Y0 + .02, zz - .01, X(NOSE + .01), YS - .5, zz + .01, 0x3a3d42);
          inn.quad('p', X(NOSE + .006), Y0 + 1.36, -.94, .98, 1.02, yw, W0, 0x020405); inn.quad('p', X(NOSE + .006), Y0 + 1.36, .94, .98, 1.02, yw, W0, 0x020405); inn.quad('p', X(NOSE + .006), Y0 + 1.4, 0, .6, .86, yw, W0, 0x020405);
          inn.quad('p', X(NOSE + .008), Y0 + 2.02, 0, 1.1, .2, yw, SG.dest); inn.quad('p', X(NOSE + .012), Y0 + .36, 0, .66, .34, yw, W0, 0x9a9c9e); inn.quad('p', X(NOSE + .014), Y0 + .36, 0, .46, .1, yw, W0, 0xc4161c);
          const hc = lead ? [2.8, 2.7, 2.3] : [.25, .24, .2]; for (const zz of [-1.12, 1.12]) { gl.box('p', X(NOSE), Y0 - .02, zz - .13, X(NOSE + .016), Y0 + .14, zz + .13, hc); gl.box('p', X(NOSE), Y0 + 2.0, zz * .82 - .07, X(NOSE + .014), Y0 + 2.1, zz * .82 + .07, lead ? [.5, .9, 2.6] : [2.6, .14, .1]) }
          lb(X(0), .3, -HW, X(NOSE + .1), YS, HW, 'train_nose');
          inn.box('p', X(-1.95), Y0, -HW + .08, X(-2.0), YC, HW - .08, WH); inn.box('p', X(-1.94), Y0 + .02, -.36, X(-2.01), Y0 + 1.95, .36, 0x9a9ea4); inn.box('p', X(-1.93), Y0 + 1.0, -.24, X(-2.02), Y0 + 1.75, .24, BK); lb(X(-1.9), Y0, -HW, X(-2.05), YS, HW, 'train_wall') }
        else { for (const zz of [-1, 1]) { sh.box('p', X(0), Y0, zz * GW, X(-.1), YS, zz * HW, SS); lb(X(0), Y0, zz * GW, X(-.12), YS, zz * HW, 'train_wall') } sh.box('p', X(0), Y0 + 2.0, -GW, X(-.1), YS, GW, SS); inn.box('p', X(-.1), Y0 + .02, -GW - .03, X(-.115), Y0 + 2.03, -GW, 0xc9ccd0); inn.box('p', X(-.1), Y0 + .02, GW, X(-.115), Y0 + 2.03, GW + .03, 0xc9ccd0) } }
      // gangway bellows to the next car
      if (c < nCars - 1) { sh.box('p', xb, Y0 - .1, -GW - .14, xb + GAP, Y0, GW + .14, 0x2a2c30); sh.box('p', xb, Y0 + 2.0, -GW - .14, xb + GAP, Y0 + 2.12, GW + .14, 0x1a1c1f); for (const zz of [-1, 1]) { for (let k = 0; k < 4; k++) sh.box('p', xb + k * GAP / 4 + .01, Y0, zz * (GW + (k % 2 ? .05 : .14)), xb + (k + 1) * GAP / 4 - .01, Y0 + 2.0, zz * (GW + (k % 2 ? .0 : .04)), 0x202226); lb(xb, Y0, zz * GW, xb + GAP, YS, zz * HW, 'train_wall') }
        inn.box('p', xb - .02, Y0, -GW, xb + GAP + .02, Y0 + .014, GW, 0x55585e); lb(xb, .3, -HW, xb + GAP, Y0, HW, 'train_floor'); lb(xb, Y0 + 2.0, -HW, xb + GAP, YS + .3, HW, 'train_roof') } }
    const add = (b, m) => { const me = new T.Mesh(b.geo('p'), m); me.frustumCulled = false; g.add(me); return me }; add(sh, M.car); add(inn, M.prop); add(gl, M.glow); const gm = add(gs, M.glass); gm.renderOrder = 6; const mA = add(dA, M.car), mB = add(dB, M.car);
    const hz = new Batch(); for (const zz of [-1, 1]) { hz.quad('p', -half - NOSE - .06, Y0 + .06, zz * 1.12, .8, .8, -Math.PI / 2, HZ_GLOW, [.5, .48, .4]); hz.quad('p', -half - 3.4, Y0 + .2, zz, 6, 1.6, 0, HZ_SHAFT, [.0, .0, .0]) } add(hz, M.haze).renderOrder = 8;
    const head = REAL.length < 8 ? new T.PointLight(0xfff0d0, 0, 26, 1.5) : null; if (head) { head.position.set(-half - 1.6, 1.7, 0); g.add(head); REAL.push(head) }
    const tbox = [-lim - 8, -1, zc - 3.4, lim + 8, 5.6, zc + 3.4 + ps * 0], pbx = [-lim - 8, -1, Math.min(zc - 3.4, zc + ps * 9), lim + 8, 5.6, Math.max(zc + 3.4, zc + ps * 9)], iseg = rig.seg([0, YC - .1, zc], [1, YC - .1, zc], [.85, .93, 1], 0, 5.5, pbx, 'ok', .5), hseg = rig.seg([0, 1.5, zc], [1, 1.5, zc], [1, .93, .75], 0, 13, tbox, 'ok', .3);
    const CB = LB.map(l => ({ min: [0, 0, 0], max: [0, 0, 0], kind: l[6], material: l[7], dynamic: true, train: true })), OUTC = [];
    const TR = { state: 'away', x: 200, speed: 0, doors: 0, bounds: new T.Box3(), rumble: 0, auto: false, autoWait: 9, autoDwell: 14, group: g, length: total, stopX, z: zc, side: ps, floorY: Y0, halfWidth: HW, cars: nCars, _t: 0, _w: 4, _f: {},
      /* world AABBs of everything solid on the train right now: floors, roofs, side walls between doorways, closed door leaves (platform-side leaves vanish once
         doors > 0.5), nose and cab bulkhead, gangway sides, seats and poles.  Empty while the train is away.  Boxes are reused between calls; they move with train.x. */
      colliders() { OUTC.length = 0; if (!g.visible) return OUTC; const open = TR.doors > .5, X = TR.x; for (let i = 0; i < LB.length; i++) { const l = LB[i]; if (l[8] === 1 && open) continue; const c = CB[i]; c.min[0] = l[0] + X; c.min[1] = l[1]; c.min[2] = l[2] + zc; c.max[0] = l[3] + X; c.max[1] = l[4]; c.max[2] = l[5] + zc; OUTC.push(c) } return OUTC },
      /* world x centres of the platform-side doorways, and whether a point is inside a car */
      doorways() { const o = []; for (let c = 0; c < nCars; c++) for (const d of DOORS) o.push(TR.x - half + CL / 2 + c * (CL + GAP) + d); return o },
      inside(x, y, z) { return g.visible && Math.abs(z - zc) < HW && Math.abs(x - TR.x) < half && y > Y0 - .3 && y < YS },
      arrive() { if (TR.state !== 'away') return false; TR.state = 'arriving'; TR._t = 0; TR._f = {}; g.visible = true; sound('train_approach', v3(lim - 4, 2, zc), 1); return true },
      depart() { if (TR.state !== 'stopped') return false; TR.state = 'closing'; TR._t = 0; sound('door_chime', v3(stopX, 2, zc + ps * 1.5), 1); return true },
      update(dt, t) { const D = 118, TA = 12.5, S = TR; let X = S.x; S._t += dt;
        if (S.state === 'away') { S.speed = 0; if (S.auto) { S._w -= dt; if (S._w <= 0) S.arrive() } }
        else if (S.state === 'arriving') { const u = Math.min(1, S._t / TA); X = stopX + D * (1 - u) * (1 - u); S.speed = -2 * D * (1 - u) / TA; const f = S._f, at = (k, uu, n, vol) => { if (!f[k] && u >= uu) { f[k] = 1; sound(n, v3(clamp(X - half, -lim + 4, lim - 4), 1.5, zc), vol || 1) } };
          at('h', .16, 'train_horn'); at('r', .22, 'train_rumble'); at('s', .52, 'train_screech'); at('s2', .8, 'train_screech', .6);
          if (u > .5 && u < .97 && Math.random() < dt * 14) { const wx = X + wheelX[Math.floor(Math.random() * wheelX.length)]; if (Math.abs(wx) < lim - 2) sparks(v3(wx, .24, zc + (Math.random() < .5 ? -RG : RG)), 5, { x: -1, y: .3, z: 0 }, [2.6, 1.7, .6], 5) }
          if (u >= 1) { S.state = 'opening'; S._t = 0; S.speed = 0; sound('train_hiss', v3(stopX, 1, zc), 1) } }
        else if (S.state === 'opening') { if (S._t > .9 && !S._f.c) { S._f.c = 1; sound('door_chime', v3(stopX, 2, zc + ps * 1.5), 1); sound('train_doors', v3(stopX, 2, zc + ps * 1.5), 1) } S.doors = clamp((S._t - 1.1) / 1.1, 0, 1); if (S.doors >= 1) { S.state = 'stopped'; S._w = S.autoDwell } }
        else if (S.state === 'stopped') { if (S.auto) { S._w -= dt; if (S._w <= 0) S.depart() } }
        else if (S.state === 'closing') { S.doors = clamp(1 - (S._t - .8) / 1.1, 0, 1); if (S._t > .8 && !S._f.d) { S._f.d = 1; sound('train_doors', v3(stopX, 2, zc + ps * 1.5), 1) } if (S.doors <= 0 && S._t > 2.3) { S.state = 'departing'; S._t = 0; sound('train_depart', v3(stopX, 1.5, zc), 1) } }
        else if (S.state === 'departing') { S.speed = -Math.min(18, 1.15 * S._t); X += S.speed * dt; if (X < -half - lim - 2) { S.state = 'away'; g.visible = false; X = 200; S.speed = 0; S._w = S.autoWait } }
        S.x = X; g.position.set(X, 0, zc); const e = S.doors * S.doors * (3 - 2 * S.doors); mA.position.x = -e * .73; mB.position.x = e * .73; const vis = g.visible, sp = Math.abs(S.speed);
        S.rumble = vis ? clamp(sp / 14, 0, 1) * clamp(1 - Math.abs(X) / (lim + 26), 0, 1) : 0; M.steam.uniforms.uGust.value = lerp(M.steam.uniforms.uGust.value, vis ? sp / 18 : 0, Math.min(1, dt * 2));
        if (vis) { S.bounds.min.set(X - half - NOSE, .2, zc - HW); S.bounds.max.set(X + half + NOSE, YS + .4, zc + HW) } else S.bounds.makeEmpty();
        const a = clamp(X - half + .6, -lim, lim), b = clamp(X + half - .6, -lim, lim), on = vis && b - a > 1; iseg.inten = on ? 1.15 * Rig.K : 0; iseg.k = -1; if (on) rig.move(iseg, [a, YC - .1, zc], [b, YC - .1, zc]);
        const hx = X - half - 4.5, hon = vis && hx > -lim - 2 && hx < lim + 2; hseg.inten = hon ? .55 * Rig.K : 0; hseg.k = -1; if (hon) rig.move(hseg, [hx, 1.5, zc - .9], [hx, 1.5, zc + .9]); if (head) head.intensity = hon ? 1.1 : 0;
        if (vis && sp > 2) for (const q of IA) if (q.gust && q.zone === 'platform' && Math.random() < dt * 3) q.gust((Math.random() - .3) * sp * .035) } };
    reg({ kind: 'train', box: TR.bounds, pos: v3(stopX, 2, zc), hit(p, nn) { sound('metal_ping', p, .9); sparks(p, 6, nn) } }); return TR }

  // ================================================================== BAYVIEW (Line 4), rebuilt from data/research/ttc-bayview.md
  // Axes: +x = west (toward Bayview Ave and Sheppard-Yonge), -x = east (Don Mills), +z = north.  Island platform y = 1, concourses y = 6, street y = 11.
  // ---- anamorphic art: original line drawings (not the artist's), projected from an eye point onto the real wall / floor planes so they stretch across
  // the corner and only resolve from that spot, the technique of "From Here Right Now".  Drawings are strokes and fills in a [-1,1] image square.
  const ARC = (cx, cy, rx, ry, a0, a1, n) => { const o = []; n = n || 28; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; o.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]) } return o }, TAU = Math.PI * 2;
  const ART = {
    key: () => ({ fill: [[ARC(-.55, 0, .36, .36, 0, TAU), 1]], hole: 0, strokes: [ARC(-.55, 0, .36, .36, 0, TAU), ARC(-.55, 0, .16, .16, 0, TAU), [[-.19, .06], [.9, .06]], [[-.19, -.06], [.9, -.06]], [[.9, .06], [.9, -.06]], [[.5, -.06], [.5, -.3], [.6, -.3], [.6, -.06]], [[.7, -.06], [.7, -.22], [.8, -.22], [.8, -.06]]] }),
    kettle: () => ({ fill: [[[[-.5, -.7], [.5, -.7], [.42, .25], [-.42, .25]], 2]], strokes: [[[-.5, -.7], [.5, -.7], [.42, .25], [-.42, .25], [-.5, -.7]], ARC(0, .25, .42, .1, 0, Math.PI), ARC(0, .36, .07, .07, 0, TAU), [[.44, -.1], [.82, .2], [.9, .12], [.47, -.35]], ARC(0, .3, .56, .56, .35, Math.PI - .35), [[-.5, -.7], [-.46, -.78], [.46, -.78], [.5, -.7]]] }),
    mitten: () => ({ fill: [[[[-.3, -.8], [.3, -.8], [.3, -.1], [.36, .3]].concat(ARC(.03, .3, .33, .5, 0, Math.PI, 14), [[-.3, .0], [-.3, -.8]]), 1]], strokes: [[[-.3, -.8], [.3, -.8], [.3, -.1], [.36, .3]].concat(ARC(.03, .3, .33, .5, 0, Math.PI, 14), [[-.3, .05]]), [[-.3, .05], [-.58, .3]], ARC(-.56, .2, .13, .13, 1.6, 4.4, 10).concat([[-.3, -.3], [-.3, -.8]]), [[-.3, -.62], [.3, -.62]], [[-.3, -.52], [.3, -.52]]] }),
    boat: () => ({ fill: [[[[-.9, -.1], [.9, -.1], [.55, -.55], [-.55, -.55]], 3]], strokes: [[[-.9, -.1], [.9, -.1], [.55, -.55], [-.55, -.55], [-.9, -.1]], [[-.42, -.1], [0, .75], [.42, -.1]], [[0, .75], [0, -.55]], [[-.9, -.1], [0, -.3], [.9, -.1]]] }),
    bulb: () => ({ fill: [[ARC(0, .25, .5, .5, -.9, Math.PI + .9, 30), 1]], strokes: [ARC(0, .25, .5, .5, -1.0, Math.PI + 1.0, 30), [[-.27, -.17], [-.22, -.45], [.22, -.45], [.27, -.17]], [[-.22, -.55], [.22, -.5]], [[-.22, -.65], [.22, -.6]], [[-.2, -.75], [.2, -.7]], ARC(0, -.8, .1, .08, Math.PI, TAU, 8), [[-.12, -.2], [-.18, .25], [-.06, .12], [.06, .25], [.18, .12], [.12, -.2]]] }),
    scissors: () => ({ strokes: [ARC(-.55, -.45, .22, .22, 0, TAU), ARC(-.55, .45, .22, .22, 0, TAU), [[-.37, -.33], [.9, .3], [.2, .08], [-.4, -.26]], [[-.37, .33], [.9, -.3], [.2, -.08], [-.4, .26]], ARC(.05, 0, .05, .05, 0, TAU, 8)] }),
    wrench: () => ({ fill: [[[[-.5, -.09], [.5, -.09], [.5, .09], [-.5, .09]], 2]], strokes: [[[-.5, .09], [.5, .09]], [[-.5, -.09], [.5, -.09]], ARC(.7, 0, .24, .24, 2.6, TAU + .5, 16).concat([[.76, .1], [.62, .1], [.62, -.1], [.76, -.1]], [ARC(.7, 0, .24, .24, -.5, -.49, 1)[0]]), ARC(-.7, 0, .22, .22, .4, TAU - .4, 16), ARC(-.7, 0, .1, .1, 0, TAU, 12)] }),
    bike: () => ({ strokes: [ARC(-.58, -.35, .36, .36, 0, TAU), ARC(.58, -.35, .36, .36, 0, TAU), [[-.58, -.35], [-.15, .25], [.4, .25], [.05, -.35], [-.58, -.35]], [[-.15, .25], [.05, -.35]], [[.4, .25], [.58, -.35]], [[.4, .25], [.34, .48], [.56, .52]], [[-.15, .25], [-.2, .4]], [[-.34, .4], [-.06, .4]], ARC(.05, -.35, .08, .08, 0, TAU, 10)] }),
    chair: () => ({ fill: [[[[-.4, -.05], [.3, -.05], [.5, .12], [-.2, .12]], 3]], strokes: [[[-.4, -.05], [.3, -.05], [.5, .12], [-.2, .12], [-.4, -.05]], [[-.4, -.05], [-.4, -.85]], [[.3, -.05], [.3, -.85]], [[.5, .12], [.5, -.66]], [[-.2, .12], [-.2, .9], [.5, .9], [.5, .12]], [[-.2, .6], [.5, .6]], [[-.2, .35], [.5, .35]], [[-.2, -.05], [-.2, -.66]]] }),
    comb: () => { const s = [[[-.9, .25], [.9, .25], [.9, .02], [-.9, .02], [-.9, .25]]]; for (let x = -.84; x < .9; x += .12) s.push([[x, .02], [x, -.45]]); return { fill: [[[[-.9, .25], [.9, .25], [.9, .02], [-.9, .02]], 1]], strokes: s } },
    cube: () => ({ fill: [[[[-.5, -.6], [.2, -.6], [.2, .1], [-.5, .1]], 3]], strokes: [[[-.5, -.6], [.2, -.6], [.2, .1], [-.5, .1], [-.5, -.6]], [[-.5, .1], [-.1, .55], [.6, .55], [.2, .1]], [[.6, .55], [.6, -.15], [.2, -.6]]] }),
    ring: () => ({ strokes: [ARC(0, 0, .85, .5, 0, TAU, 40), ARC(0, .06, .5, .24, 0, TAU, 30), ARC(0, 0, .85, .62, Math.PI, TAU, 24)] }),
    cone: () => ({ fill: [[[[-.5, -.6], [0, .85], [.5, -.6]].concat(ARC(0, -.6, .5, .18, 0, -Math.PI, 14)), 1]], strokes: [[[-.5, -.6], [0, .85], [.5, -.6]], ARC(0, -.6, .5, .18, 0, TAU, 28)] }),
    spiral: () => { const p = []; for (let i = 0; i <= 90; i++) { const a = i / 90 * TAU * 3, r = .1 + .75 * i / 90; p.push([Math.cos(a) * r, Math.sin(a) * r * .8]) } return { strokes: [p] } },
    lamp: () => ({ strokes: [ARC(-.25, -.8, .42, .1, 0, TAU, 20), [[-.25, -.8], [-.4, -.05], [.25, .35]], [[.05, .62], [.62, .12], [.78, .34], [.3, .86], [.05, .62]], ARC(.52, .28, .1, .1, 0, TAU, 8), ARC(-.4, -.05, .06, .06, 0, TAU, 8)] }),
    steps: () => { const p = [[-.9, -.8]]; for (let i = 0; i < 5; i++) { p.push([-.9 + i * .36, -.8 + (i + 1) * .3]); p.push([-.9 + (i + 1) * .36, -.8 + (i + 1) * .3]) } p.push([.9, -.8], [-.9, -.8]); return { fill: [[p.slice(0, -1), 2]], strokes: [p] } }
  };
  const ARTCOL = [0x17181a, 0xf0cf1a, 0xd63f2c, 0x1d5f8f, 0x3f8a6e];
  /* project drawing `name` so that from `eye` it appears as an upright square of side `size` centred on `ctr`.  surfs: [{ ax:'x'|'y'|'z', c, lo:[a,b], hi:[a,b], n:+-1 }]
     where lo/hi bound the two other axes in xyz order.  lw = line width in image units, patch = [x, y, halfSize, rotation, colour index] in image units */
  function anam(name, eye, ctr, size, surfs, lw, patch) { const D = ART[name](), E = v3(eye[0], eye[1], eye[2]), C = v3(ctr[0], ctr[1], ctr[2]), f = C.clone().sub(E).normalize(), r = v3().crossVectors(f, v3(0, 1, 0)).normalize(), u = v3().crossVectors(r, f), h = size / 2, buf = B.buf('art'); lw = lw || .085;
    const d = v3(), o = [0, 0, 0], hit = (a, b, lift) => { d.copy(C).addScaledVector(r, a * h).addScaledVector(u, b * h).sub(E); let bt = 1e9, bs = -1;
        for (let i = 0; i < surfs.length; i++) { const S = surfs[i], k = S.ax === 'x' ? 0 : S.ax === 'y' ? 1 : 2, dk = d.getComponent(k); if (Math.abs(dk) < 1e-6) continue; const t = (S.c - E.getComponent(k)) / dk; if (t <= 0 || t >= bt) continue; const i1 = (k + 1) % 3, i2 = (k + 2) % 3, p1 = E.getComponent(i1) + d.getComponent(i1) * t, p2 = E.getComponent(i2) + d.getComponent(i2) * t, lo = S.lo, hi = S.hi, q1 = i1 < i2 ? 0 : 1, q2 = 1 - q1;
          if (p1 < lo[q1] - 1e-4 || p1 > hi[q1] + 1e-4 || p2 < lo[q2] - 1e-4 || p2 > hi[q2] + 1e-4) continue; bt = t; bs = i }
        if (bs < 0) return -1; const S = surfs[bs], k = S.ax === 'x' ? 0 : S.ax === 'y' ? 1 : 2; o[0] = E.x + d.x * bt; o[1] = E.y + d.y * bt; o[2] = E.z + d.z * bt; o[k] = S.c + S.n * lift; return bs };
    const tri = (P, col, lift, depth) => { const s = [], q = []; for (let i = 0; i < 3; i++) { s.push(hit(P[i][0], P[i][1], lift)); q.push(o[0], o[1], o[2]) } if (s[0] < 0 || s[1] < 0 || s[2] < 0) return;
        if (s[0] !== s[1] || s[1] !== s[2]) { if (depth >= 4) return; const m = [[(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2], [(P[1][0] + P[2][0]) / 2, (P[1][1] + P[2][1]) / 2], [(P[2][0] + P[0][0]) / 2, (P[2][1] + P[0][1]) / 2]]; tri([P[0], m[0], m[2]], col, lift, depth + 1); tri([m[0], P[1], m[1]], col, lift, depth + 1); tri([m[2], m[1], P[2]], col, lift, depth + 1); tri([m[0], m[1], m[2]], col, lift, depth + 1); return }
        const S = surfs[s[0]], base = buf.p.length / 3, nx = S.ax === 'x' ? S.n : 0, ny = S.ax === 'y' ? S.n : 0, nz = S.ax === 'z' ? S.n : 0, e1 = [q[3] - q[0], q[4] - q[1], q[5] - q[2]], e2 = [q[6] - q[0], q[7] - q[1], q[8] - q[2]], cr = (e1[1] * e2[2] - e1[2] * e2[1]) * nx + (e1[2] * e2[0] - e1[0] * e2[2]) * ny + (e1[0] * e2[1] - e1[1] * e2[0]) * nz;
        for (let i = 0; i < 3; i++) { buf.p.push(q[i * 3], q[i * 3 + 1], q[i * 3 + 2]); buf.n.push(nx, ny, nz); buf.u.push(W0[0], W0[1]); buf.c.push(col[0], col[1], col[2]) } if (cr >= 0) buf.i.push(base, base + 1, base + 2); else buf.i.push(base, base + 2, base + 1) };
    const big = (P, col, lift) => { const L2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), m = Math.max(L2(P[0], P[1]), L2(P[1], P[2]), L2(P[2], P[0])); if (m > .22) { const a = [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2], b = [(P[1][0] + P[2][0]) / 2, (P[1][1] + P[2][1]) / 2], c = [(P[2][0] + P[0][0]) / 2, (P[2][1] + P[0][1]) / 2]; big([P[0], a, c], col, lift); big([a, P[1], b], col, lift); big([c, b, P[2]], col, lift); big([a, b, c], col, lift) } else tri(P, col, lift, 0) };
    // a flat square of coloured tile (terrazzo on floors) set off-centre behind the drawing, as in the real installation
    if (patch) { const [px, py, ph, rot, ci] = patch, cs = Math.cos(rot), sn = Math.sin(rot), q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [px + (a * cs - b * sn) * ph, py + (a * sn + b * cs) * ph]), col = rgb(ARTCOL[ci]); big([q[0], q[1], q[2]], col, .003); big([q[0], q[2], q[3]], col, .003) }
    // outlines as loaded-brush strokes: the width swells and thins along each stroke and the ends blob
    const ink = rgb(ARTCOL[0]); let ph0 = name.length * 1.7; for (const st of D.strokes) { ph0 += 2.3; let acc = 0; const wAt = t => lw * (.78 + .34 * Math.sin(t * 7.3 + ph0) * Math.sin(t * 2.9 + ph0 * .6) + .16 * Math.sin(t * 19 + ph0 * 2));
      for (let i = 0; i < st.length - 1; i++) { const a = st[i], b = st[i + 1], L2 = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L2 < 1e-5) continue; const n = Math.max(1, Math.ceil(L2 / .07)), dx = (b[0] - a[0]) / L2, dy = (b[1] - a[1]) / L2;
        for (let k = 0; k < n; k++) { const e0 = (k === 0 ? lw * .45 : 0), e1 = (k === n - 1 ? lw * .45 : 0), t0 = k / n * L2 - e0, t1 = (k + 1) / n * L2 + e1, w0 = wAt(acc + k / n * L2) / 2 * (i === 0 && k === 0 ? 1.35 : 1), w1 = wAt(acc + (k + 1) / n * L2) / 2 * (i === st.length - 2 && k === n - 1 ? 1.35 : 1), A0 = [a[0] + dx * t0, a[1] + dy * t0], A1 = [a[0] + dx * t1, a[1] + dy * t1];
          tri([[A0[0] - dy * w0, A0[1] + dx * w0], [A0[0] + dy * w0, A0[1] - dx * w0], [A1[0] + dy * w1, A1[1] - dx * w1]], ink, .005, 0); tri([[A0[0] - dy * w0, A0[1] + dx * w0], [A1[0] + dy * w1, A1[1] - dx * w1], [A1[0] - dy * w1, A1[1] + dx * w1]], ink, .005, 0) } acc += L2 } }
    OUT.art.push({ name, eye, look: ctr }) }
  /* static glass with a collider (curtain wall, barrier infill) */
  const sglass = (x0, y0, z0, x1, y1, z1) => { B.box('glass', x0, y0, z0, x1, y1, z1, 0xffffff); const t = .03; solidBox(Math.min(x0, x1) - (Math.abs(x1 - x0) < .05 ? t : 0), y0, Math.min(z0, z1) - (Math.abs(z1 - z0) < .05 ? t : 0), Math.max(x0, x1) + (Math.abs(x1 - x0) < .05 ? t : 0), y1, Math.max(z0, z1) + (Math.abs(z1 - z0) < .05 ? t : 0), 'glass', 'glass') };
  /* stainless post-and-rail barrier with glass infill between (ax 'x' or 'z'), 1.1 m high */
  function barrier(ax, c, s0, s1, y, glass) { const n = Math.max(1, Math.round((s1 - s0) / 1.5)), P = (s, yy, off) => ax === 'x' ? [s, yy, c + (off || 0)] : [c + (off || 0), yy, s];
    for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n, p = P(s, y), q = P(s, y + 1.1); B.cyl('steel', p[0], p[1], p[2], q[0], q[1], q[2], .028, 0xc4c8cc, 8); B.add('steel', new T.CylinderGeometry(.06, .06, .012, 10), MX(p[0], y + .006, p[2]), 0x9a9da0) }
    for (const yy of glass ? [1.1] : [1.1, .6, .15]) { const p = P(s0, y + yy), q = P(s1, y + yy); B.cyl('steel', p[0], p[1], p[2], q[0], q[1], q[2], yy > 1 ? .026 : .016, 0xc4c8cc, 8) }
    if (glass) for (let i = 0; i < n; i++) { const a = s0 + (s1 - s0) * i / n + .06, b = s0 + (s1 - s0) * (i + 1) / n - .06; if (ax === 'x') B.box('glass', a, y + .12, c - .006, b, y + 1.02, c + .006, 0xffffff); else B.box('glass', c - .006, y + .12, a, c + .006, y + 1.02, b, 0xffffff) }
    if (ax === 'x') solidBox(s0, y, c - .04, s1, y + 1.13, c + .04, 'railing', 'metal'); else solidBox(c - .04, y, s0, c + .04, y + 1.13, s1, 'railing', 'metal') }
  /* fare line of paddle gates across a walkway running along x, at x, cabinets stepping along z from z0.  aisles = clear widths.
     Cabinets are bolted (colliders).  The paired glass paddles are one InstancedMesh; they swing away from whoever walks in and spring shut, and each
     aisle exports one moving collider that blocks while the paddles are nearly closed. */
  function fareGates(x, y, z0, aisles) { const CW = .26, CL = 1.9, CH = 1.02, LA = []; let z = z0;
    const cab = zc => { B.box('stain', x - CL / 2 + CW / 2, y + .03, zc - CW / 2, x + CL / 2 - CW / 2, y + CH, zc + CW / 2, 0xb4b8be, [.62, 1], W0); for (const e of [-1, 1]) B.add('stain', new T.CylinderGeometry(CW / 2, CW / 2, CH - .03, 12), MX(x + e * (CL / 2 - CW / 2), y + .03 + (CH - .03) / 2, zc), 0xb4b8be, [.62, 1], W0);
      B.box('paint', x - CL / 2 + .02, y, zc - CW / 2 + .02, x + CL / 2 - .02, y + .03, zc + CW / 2 - .02, 0x101113); B.box('prop', x - CL / 2 + .16, y + CH, zc - CW / 2 + .025, x + CL / 2 - .16, y + CH + .012, zc + CW / 2 - .025, 0x0b0c0e, null, W0);
      for (const e of [-1, 1]) { B.quad('prop', x + e * .52, y + CH + .014, zc, .19, .19, e > 0 ? Math.PI / 2 : -Math.PI / 2, SG.tap, null, -Math.PI / 2); B.quad('prop', x + e * (CL / 2 + .002), y + .74, zc, .14, .14, e > 0 ? Math.PI / 2 : -Math.PI / 2, SG.gateX) }
      solidBox(x - CL / 2, y, zc - CW / 2, x + CL / 2, y + CH, zc + CW / 2, 'faregate', 'metal') };
    cab(z + CW / 2); z += CW; for (const w of aisles) { LA.push({ z0: z, z1: z + w, ang: 0, om: 0, col: dynBox('faregate_paddle', 'glass'), open: false }); surf(x - CL / 2, z, x + CL / 2, z + w, y - .2, y + .3, 'metal_grate'); B.box('steel', x - CL / 2, y, z, x + CL / 2, y + .006, z + w, 0x5a5e64); z += w; cab(z + CW / 2); z += CW }
    const im = new T.InstancedMesh(GBOX, M.paddle, LA.length * 2); im.instanceMatrix.setUsage(T.DynamicDrawUsage); im.frustumCulled = false; im.renderOrder = 6; root.add(im); const mm = new T.Matrix4(), qq = new T.Quaternion(), UP = v3(0, 1, 0), pp = v3(), ss = v3();
    const place = () => { LA.forEach((a, i) => { const len = (a.z1 - a.z0) / 2 - .015; for (const k of [0, 1]) { const hz = k ? a.z1 : a.z0, sg = k ? -1 : 1, dx = Math.sin(a.ang), dz = Math.cos(a.ang) * sg; pp.set(x + dx * len / 2, y + .6, hz + dz * len / 2); qq.setFromAxisAngle(UP, Math.atan2(dx, dz)); ss.set(.014, .72, len); im.setMatrixAt(i * 2 + k, mm.compose(pp, qq, ss)) }
        if (Math.abs(a.ang) < .55) a.col.set(x - .05, y + .2, a.z0, x + .05, y + 1.0, a.z1); else a.col.off() }); im.instanceMatrix.needsUpdate = true };
    LA.forEach(a => { a.col.push = (px, pz, dx, dz, s) => { a.om += (dx >= 0 ? 1 : -1) * clamp(s == null ? 2 : s, 0, 8) } }); place();
    const c0 = v3(x, y + .6, (z0 + z) / 2); reg({ kind: 'faregate', box: bx3(x - CL / 2, y, z0, x + CL / 2, y + CH + .05, z), pos: c0, aisles: LA,
      hit(p, nn, f) { sound('metal_ping', p, .8); sparks(p, 4, nn); for (const a of LA) if (p.z > a.z0 - .2 && p.z < a.z1 + .2) a.om += (nn && nn.x > 0 ? -1 : 1) * (1 + f) },
      update(dt, t, actors) { let mv = false; for (const a of LA) { let tg = 0; for (const q of actors) { if (q.z > a.z0 - .05 && q.z < a.z1 + .05 && Math.abs(q.x - x) < 1.25 && q.y - y > -.6 && q.y - y < 1.6) { tg = (q.x < x ? 1 : -1) * 1.45; if (Math.abs(a.ang) > .2) tg = Math.sign(a.ang) * 1.45; break } }
          if (tg === 0 && a.ang === 0 && a.om === 0) continue; mv = true; const was = a.open; a.om += ((tg - a.ang) * (tg ? 60 : 14) - a.om * (tg ? 11 : 5)) * dt; a.ang = clamp(a.ang + a.om * dt, -1.5, 1.5); a.open = Math.abs(a.ang) > .3;
          if (a.open && !was) sound('gate_open', v3(x, y + .6, (a.z0 + a.z1) / 2), .8); if (!a.open && was) sound('gate_close', v3(x, y + .6, (a.z0 + a.z1) / 2), .6); if (!tg && Math.abs(a.ang) < .004 && Math.abs(a.om) < .02) { a.ang = 0; a.om = 0 } } if (mv) place() } }); return z }
  /* full-height rotating gate of an unstaffed entrance: bar rotor in a half cage.  Seized, so it is one solid collider. */
  function highGate(x, y, z, face) { const r = .72, H = 2.15, SS = 0xa9adb3; B.cyl('steel', x, y, z, x, y + H, z, .045, SS, 8); for (let w = 0; w < 3; w++) { const a = w / 3 * TAU + .5; for (let yy = .28; yy < H - .1; yy += .2) B.cyl('steel', x, y + yy, z, x + Math.cos(a) * r, y + yy, z + Math.sin(a) * r, .016, SS, 5) }
    for (let i = 0; i <= 14; i++) { const a = face + Math.PI / 2 + i / 14 * Math.PI; B.cyl('steel', x + Math.cos(a) * (r + .06), y, z + Math.sin(a) * (r + .06), x + Math.cos(a) * (r + .06), y + H, z + Math.sin(a) * (r + .06), .014, SS, 5) }
    B.add('steel', new T.CylinderGeometry(r + .1, r + .1, .08, 20), MX(x, y + H + .04, z), 0x8c9096); B.add('paint', new T.CylinderGeometry(r + .1, r + .1, .012, 20), MX(x, y + .006, z), 0x2a2c30); solidBox(x - r - .08, y, z - r - .08, x + r + .08, y + H + .1, z + r + .08, 'highgate', 'metal') }
  /* wall-mounted glazed frame (map, notice) */
  const wallBox = (k, x, y, z, yaw, w, h, d, col, uv) => { const dx = Math.sin(yaw), dz = Math.cos(yaw), hw = w / 2; B.box(k, x - Math.abs(dz) * hw - (dx < 0 ? d : 0), y - h / 2, z - Math.abs(dx) * hw - (dz < 0 ? d : 0), x + Math.abs(dz) * hw + (dx > 0 ? d : 0), y + h / 2, z + Math.abs(dx) * hw + (dz > 0 ? d : 0), col, [.7, 1], k === 'prop' || k === 'stain' ? W0 : undefined); if (uv) B.quad('prop', x + dx * (d + .004), y, z + dz * (d + .004), w * .92, h * .92, yaw, uv) };
  function bayview(P) { const L = 48, W = 11, CY = 5, WHT = 0xffffff, ZS = -1.67, ZN = W + 1.67, RG = .7475, XT = L + 25, pbox = [-L - 1, -1, -5, L + 1, CY + .5, W + 4.2], BR = VT.BRICK, CO = VT.CONC; OUT.art = [];
    // ---------------- voxel shell: platform box, tunnels
    vfill(-L, 0, 0, L - 1, 0, W - 1, BR, WHT); vfill(-L - 1, 0, -5, L, 4, -5, CO, 0xe2e2de); vfill(-L - 1, 0, W + 4, L, 4, W + 4, CO, 0xe2e2de); vfill(-L - 1, 5, -5, L, 5, W + 4, CO, 0x6a6c70);
    for (const x of [-L - 1, L]) { vfill(x, 0, -4, x, 4, W + 3, BR, WHT); vcarve(x, 0, -4, x, 3, -1); vcarve(x, 0, W, x, 3, W + 3); vfill(x, 4, -4, x, 4, -1, CO, 0x55585c); vfill(x, 4, W, x, 4, W + 3, CO, 0x55585c) }
    for (const s of [-1, 1]) for (const [za, zb] of [[-5, 0], [W - 1, W + 4]]) { const t0 = s > 0 ? L + 1 : -XT, t1 = s > 0 ? XT - 1 : -L - 2, xc = s > 0 ? XT : -XT - 1; vfill(t0, 0, za, t1, 3, za, CO, 0x55585c); vfill(t0, 0, zb, t1, 3, zb, CO, 0x55585c); vfill(t0, 4, za, t1, 4, zb, CO, 0x45484c); vfill(xc, 0, za, xc, 4, zb, CO, 0x18191b);
      const zm = (za + zb) / 2 + .5; OUT.enemySpawns.push({ x: s * (L + 9), y: 0, z: zm }, { x: s * (L + 20), y: 0, z: zm });
      for (let i = 0; i < 3; i++) { const x = s * (L + 5 + i * 8), zf = za < 0 ? -.06 : W - .06 + .12; B.box('glow', x - .04, 2.3, zf - .03, x + .04, 2.38, zf + .03, [BLUE[0], BLUE[1], BLUE[2] * 1.3]); glowQuad(x, 2.34, zf + (za < 0 ? -.14 : .14), .7, BLUE, .5) }
      const zs = za < 0 ? -3.88 : W + 3.88; B.box('paint', s * (L + 1.4) - .08, 2.2, zs - .08, s * (L + 1.4) + .08, 2.75, zs + .08, 0x101112); B.box('glow', s * (L + 1.4) - .05, 2.55, zs + (za < 0 ? .08 : -.1), s * (L + 1.4) + .05, 2.65, zs + (za < 0 ? .1 : -.08), s > 0 ? [2.6, .12, .08] : [.1, 2.2, .3]); glowQuad(s * (L + 1.4), 2.6, zs + (za < 0 ? .2 : -.2), .8, s > 0 ? RED : [.1, 2, .3], .45) }
    for (const s of [-1, 1]) rig.seg([s * (L + 3), 2.3, 5.5], [s * (L + 22), 2.3, 5.5], BLUE, .7, 9, [Math.min(s * L, s * XT), -1, -5, Math.max(s * L, s * XT), 5, W + 4], 'ok', .4);
    // ---------------- west concourse (over the west end of the platform), stair bank, lift
    vfill(12, 5, -4, 47, 5, W + 3, BR, WHT); vfill(11, 6, -5, 48, 9, -5, BR, WHT); vfill(11, 6, W + 4, 48, 9, W + 4, BR, WHT); vfill(48, 6, -4, 48, 9, W + 3, BR, WHT); vfill(11, 6, -4, 11, 9, W + 3, BR, WHT); vfill(11, 10, -5, 48, 10, W + 4, CO, 0x6a6c70);
    vcarve(14, 5, 3, 23, 5, 7); stairs({ ax: 'x', a0: 3, a1: 8, s0: 14, y0: 1, rise: 5, esc: [[3.5, 5.2], [5.8, 7.5]], deck: 1, vt: BR, vc: WHT });
    for (const zz of [2.955, 8.005]) shear('stain', 'x', zz, zz + .04, 14, 1, 24, 6, -1.05, .14, 0x9da1a6);
    vfill(28, 1, 4, 31, 4, 6, BR, WHT); vfill(28, 6, 4, 31, 9, 6, BR, WHT); elevator(30, 1, 7, 1, true, [26, .5, 4, 34, 4.5, 11], 1); elevator(30, 6, 7, 1, false, null, 1);
    for (const [bx, by] of [[28, 1], [28, 6], [-46, 1], [-46, 6]]) { const hh = by === 1 ? 4 : 4, P2 = (k, a0, a1, zf, d) => { B.box('stain', a0, by, zf, a1, by + hh, zf + d, 0xaeb2b8, [.7, 1], W0); for (let u = a0 + .12; u < a1 - .2; u += (a1 - a0 - .12) / (k)) for (const [y0, y1] of [[.16, 1.0], [1.1, 2.5], [2.6, hh - .12]]) B.box('prop', u, by + y0, zf + (d > 0 ? d : 2 * d), u + (a1 - a0 - .12) / k - .12, by + y1, zf + (d > 0 ? d + .006 : d), 0x1a2830, null, W0) };
      P2(3, bx, bx + 4, 4, -.03); for (const [xf, d] of [[bx, -.03], [bx + 4, .03]]) { B.box('stain', Math.min(xf, xf + d), by, 4, Math.max(xf, xf + d), by + hh, 7, 0xaeb2b8, [.7, 1], W0); for (const z0 of [4.12, 5.56]) for (const [y0, y1] of [[.16, 1.0], [1.1, 2.5], [2.6, hh - .12]]) B.box('prop', d < 0 ? xf + d - .006 : xf + d, by + y0, z0, d < 0 ? xf + d : xf + d + .006, by + y1, z0 + 1.32, 0x1a2830, null, W0) } }
    // north passage, stairs and escalator up to the main entrance pavilion
    vcarve(38, 6, W + 4, 43, 8, W + 4); vfill(38, 5, W + 4, 43, 5, 23, BR, WHT); vfill(37, 6, W + 5, 37, 10, 31, BR, WHT); vfill(44, 6, W + 5, 44, 10, 31, BR, WHT); vfill(37, 9, W + 5, 44, 9, 21, CO, 0x6a6c70);
    stairs({ ax: 'z', a0: 38, a1: 44, s0: 22, y0: 6, rise: 5, esc: [[38, 39.4], [42.6, 44]], walls: [1, 1], snow: 26 });
    for (let x = 30; x <= 51; x++) for (let z = 16; z <= 45; z++) { if (x >= 38 && x <= 43 && z >= 22 && z <= 31) continue; const inP = x >= 36 && x <= 45 && z >= 22 && z <= 39; if (!vhas(x, 10, z)) VX.set(vk(x, 10, z), [x, 10, z, inP ? BR : VT.SNOW, 0xffffff]) }
    vfill(29, 11, 15, 52, 14, 15, CO, 0x4a4c50); vfill(29, 10, 16, 29, 12, 46, VT.SNOW, WHT); vfill(52, 10, 16, 52, 12, 46, VT.SNOW, WHT); vfill(30, 10, 46, 51, 12, 46, VT.SNOW, WHT); vfill(29, 13, 15, 29, 14, 15, CO, 0x4a4c50);
    // west passage under Bayview Ave to the north-west entrance (shuttered)
    vcarve(48, 6, 4, 48, 8, 7); vfill(49, 5, 4, 57, 5, 7, BR, WHT); vfill(49, 6, 3, 58, 8, 3, BR, WHT); vfill(49, 6, 8, 58, 8, 8, BR, WHT); vfill(49, 9, 3, 58, 9, 8, CO, 0x6a6c70); vfill(58, 6, 4, 58, 8, 7, CO, 0x1c1c1e); vfill(56, 6, 4, 57, 6, 7, CO, 0x77797c); vfill(57, 7, 4, 57, 7, 7, CO, 0x77797c);
    // ---------------- east concourse (unstaffed entrance), east stairs and lift
    vfill(-48, 5, -4, -41, 5, W + 3, BR, WHT); vfill(-49, 6, -5, -40, 9, -5, BR, WHT); vfill(-49, 6, W + 4, -40, 9, W + 4, BR, WHT); vfill(-49, 6, -4, -49, 9, W + 3, BR, WHT); vfill(-40, 6, -4, -40, 9, W + 3, BR, WHT); vfill(-49, 10, -5, -40, 10, W + 4, CO, 0x6a6c70);
    vcarve(-40, 5, 4, -31, 5, 6); vfill(-39, 6, 3, -30, 9, 3, BR, WHT); vfill(-39, 6, 7, -30, 9, 7, BR, WHT); vfill(-30, 6, 4, -30, 9, 6, BR, WHT); vfill(-40, 10, 3, -30, 10, 7, CO, 0x6a6c70); vcarve(-40, 6, 4, -40, 8, 6);
    stairs({ ax: 'x', a0: 4, a1: 7, s0: -40, y0: 1, rise: 5, rev: true, vt: BR, vc: WHT });
    for (const zz of [3.955, 7.005]) shear('stain', 'x', zz, zz + .04, -30, 1, -40, 6, -1.05, .14, 0x9da1a6);
    vfill(-46, 1, 4, -43, 4, 6, BR, WHT); vfill(-46, 6, 4, -43, 9, 6, BR, WHT); elevator(-44, 1, 7, 1, false, null, 1); elevator(-44, 6, 7, 1, false, null, 1);
    // street stair of the automatic entrance (the scene in the Transit Toronto Kenaston concourse photo and trailer frame f22): two flights wide, lift on its left, rising south
    vcarve(-44, 6, -5, -41, 9, -5); vfill(-44, 5, -7, -41, 5, -5, BR, WHT); vfill(-45, 6, -17, -45, 13, -6, BR, WHT); vfill(-40, 6, -17, -40, 13, -6, BR, WHT); vfill(-45, 14, -18, -40, 14, -5, CO, 0x6a6c70); vfill(-44, 11, -5, -41, 13, -5, CO, 0x6a6c70); vfill(-44, 10, -17, -41, 10, -16, BR, WHT); vfill(-45, 6, -18, -40, 13, -18, CO, 0x1c1c1e);
    stairs({ ax: 'z', a0: -44, a1: -40, s0: -15, y0: 6, rise: 5, rev: true, walls: [1, 1], snow: 30 }); OUT.navBoxes.push({ x0: -44, z0: -15, x1: -40, z1: -5, y: 6, y1: 11, name: 'stairs-street-east' });
    // ---------------- columns: stainless clad, one row on the platform centre line, carried up through the west concourse
    const COLS = [-24, -16, -8, 0, 8, 36]; let cn = 0;
    for (const x of COLS) { vfill(x, 1, 5, x, 4, 5, VT.METAL, 0xb0b4ba); B.add('stain', new T.CylinderGeometry(.74, .74, 3.36, 28, 1, true), MX(x + .5, 2.68, 5.5), 0xcdd1d5, [.7, 1], W0); for (const yy of [1.06, 2.2, 3.3]) B.add('stain', new T.CylinderGeometry(.75, .75, yy < 1.1 ? .12 : .012, 28, 1, true), MX(x + .5, yy, 5.5), 0x7c8086, null, W0); solidBox(x - .16, 1, 4.84, x + 1.16, 4.36, 6.16, 'column', 'metal'); cn++; if (x > 40) { vfill(x, 6, 5, x, 9, 5, VT.METAL, 0xb0b4ba); B.box('paint', x - .02, 6, 4.98, x + 1.02, 6.1, 6.02, 0x1a1a1c) } }
    OUT.navBoxes.push({ x0: -L, z0: 0, x1: L, z1: W, y: 1, name: 'platform' }, { x0: -XT, z0: -4, x1: XT, z1: 0, y: 0, name: 'track-eastbound' }, { x0: -XT, z0: W, x1: XT, z1: W + 4, y: 0, name: 'track-westbound' },
      { x0: 14, z0: 3, x1: 24, z1: 8, y: 1, y1: 6, name: 'stairs-west' }, { x0: 12, z0: -4, x1: 48, z1: W + 4, y: 6, name: 'concourse-west' }, { x0: 38, z0: W + 4, x1: 44, z1: 22, y: 6, name: 'passage-north' }, { x0: 38, z0: 22, x1: 44, z1: 32, y: 6, y1: 11, name: 'stairs-street' },
      { x0: 36, z0: 22, x1: 46, z1: 40, y: 11, name: 'pavilion' }, { x0: 30, z0: 16, x1: 52, z1: 46, y: 11, name: 'surface' }, { x0: 49, z0: 4, x1: 56, z1: 8, y: 6, name: 'passage-west' },
      { x0: -40, z0: 4, x1: -30, z1: 7, y: 1, y1: 6, name: 'stairs-east' }, { x0: -48, z0: -4, x1: -40, z1: W + 4, y: 6, name: 'concourse-east' });
    // ---------------- tracks: direct-fixation slab track, 1495 mm gauge, third rail on the tunnel-wall side under a cover board
    for (const [pz, zc, far] of [[-4, ZS, -1], [W, ZN, 1]]) { B.box('conc', -XT, -.4, pz, XT, 0, pz + 4, 0x6a655c); B.box('conc', -XT, 0, zc - .22, XT, .02, zc + .22, 0x2e2c29);
      for (let x = -XT + .4; x < XT; x += .75) for (const s of [-1, 1]) B.box('conc', x - .14, 0, zc + s * RG - .3, x + .14, .07, zc + s * RG + .3, 0x57524a);
      for (const s of [-1, 1]) { const z = zc + s * RG; B.box('steel', -XT, .07, z - .07, XT, .085, z + .07, 0x55504a); B.box('steel', -XT, .085, z - .012, XT, .165, z + .012, 0x5a5550); B.box('steel', -XT, .165, z - .036, XT, .2, z + .036, 0xb8bcc2) }
      const zt = zc + far * 1.5; B.box('steel', -XT, .2, zt - .05, XT, .28, zt + .05, 0x8a8478); B.box('paint', -XT, .34, zt - .15, XT, .37, zt + .13, 0x8a7a4a); for (let x = -XT + 1; x < XT; x += 3) { B.box('steel', x - .04, 0, zt + far * .1, x + .04, .34, zt + far * .16, 0x4a4a4a); B.box('paint', x - .08, .06, zt - .06, x + .08, .2, zt + .06, 0x6a3a2a) }
      const zw = far < 0 ? pz + .08 : pz + 3.92; for (const y of [.55, .68, .81, 3.3, 3.42]) B.cyl('paint', -XT, y, zw, XT, y, zw, .028, 0x1a1a1c, 5); litter(-L, pz + .3, L, pz + 3.7, 0, 20);
      surf(-XT, pz, XT, pz + 4, -.5, .6, 'concrete');
      // platform edge on this side: yellow tactile strip, nosing, face
      const ze = far < 0 ? 0 : W, i = far < 0 ? 1 : -1; B.box('yellow', -L, 1, ze, L, 1.014, ze + i * .6, 0xffffff); B.box('paint', -L, .78, ze - i * .03, L, 1.0, ze, 0x2a2a2c); B.box('conc', -L, 0, ze - i * .02, L, .78, ze, 0x3a3a3a); SURF.unshift([-L, Math.min(ze, ze + i * .6), L, Math.max(ze, ze + i * .6), .8, 1.3, 'tile']);
      // trackside wall: exposed concrete, purple line stripe, white name plaques, warning plates
      const zf = far < 0 ? -4 : W + 4, yw = far < 0 ? 0 : Math.PI, zo = d => zf + i * d; B.box('paint', -L, 2.86, zo(0), L, 3.04, zo(.015), 0x0a0a0c); B.box('glow', -L, 3.04, zo(0), L, 3.15, zo(.025), [ACC[0] * .62, ACC[1] * .62, ACC[2] * .62]); B.box('paint', -L, 3.15, zo(0), L, 3.2, zo(.015), 0x0a0a0c);
      rig.seg([-L + 1, 3.1, zo(.3)], [L - 1, 3.1, zo(.3)], ACC, .3, 3.4, pbox, 'ok', .9);
      for (let x = -L + 7; x < L; x += 16.4) { B.box('paint', x - .82, 1.9, zo(0), x + .82, 2.4, zo(.012), 0x202224); B.quad('prop', x, 2.15, zo(.015), 1.55, .42, yw, SG.plate); B.box('glow', x + 6 - .03, 1.62, zo(0), x + 6.03, 1.68, zo(.03), [2.4, .9, .1]) }
      for (let x = -L + 3; x < L; x += 19) B.quad('prop', x, 1.55, zo(.015), .3, .4, yw, SG.danger);
      // ceiling edge: black sign band with the line stripe, continuous fluorescent strip
      const zb = far < 0 ? .36 : W - .36; B.box('paint', -L, 3.5, zb - .06, L, 4.12, zb + .06, 0x15171b); B.box('glow', -L, 4.12, zb - .075, L, 4.19, zb + .075, [ACC[0] * .6, ACC[1] * .6, ACC[2] * .6]); for (let x = -L + 2; x < L; x += 4) B.box('paint', x - .03, 4.19, zb - .03, x + .03, CY, zb + .03, 0xcfd2d6);
      for (let x = -L + 7; x < L - 4; x += 13.6) { B.quad('prop', x, 3.8, zb + i * .064, 6.6, .5, far < 0 ? 0 : Math.PI, far < 0 ? SG.band2 : SG.band); B.quad('prop', x, 3.8, zb - i * .064, 6.6, .5, far < 0 ? Math.PI : 0, SG.bandName) }
      const rows = tubeRow(-L + .5, L - .5, 4.32, zb + i * .62, { cuts: P.cuts, mode: k => (far < 0 ? P.modes : P.modesN)[k % 4], inten: 1.2, range: 10, box: far < 0 ? [-L - 1, -1, -5, L + 1, CY + .5, W / 2 + 1.5] : [-L - 1, -1, W / 2 - 1.5, L + 1, CY + .5, W + 5], hazeK: .035 }); if (far < 0) P.rows = rows; else P.rowsN = rows }
    P.steam = [[-XT, XT, .32, -4, 0], [-XT, XT, .62, -4, 0], [-XT, XT, .95, -4.0, -.4], [-XT, XT, .32, W, W + 4], [-XT, XT, .62, W, W + 4], [-XT, XT, .95, W + .4, W + 4], [34, 48, 6.3, 16, 23], [36, 46, 11.3, 30, 44]];
    surf(-L, 0, L, W, .8, 1.3, 'terrazzo');
    for (const z0 of [2.3, 8.25]) [[0, 0x6a6c70], [.15, 0x97877c], [.3, 0x6a6c70]].forEach(([d, c]) => B.box('paint', -L, 1, z0 + d, L, 1.004, z0 + d + .15, c));
    // ---------------- platform ceiling: linear metal slats between the edge bands (open over both stairwells), black plenum above
    const noSlat = (x, z) => (x > 12 && x < 24.5 && z > 2.8 && z < 8.1) || (x > -40.5 && x < -29 && z > 3.8 && z < 7.1), GONE = [[-12, -4], [20, 28]];
    for (let px = -L; px < L; px += 8) { const gone = GONE.some(g => px >= g[0] && px < g[1]); for (let z = 1.42; z < W - 1.45; z += .135) { if (gone && (z > 3.4 && z < 6.2)) continue; for (const [xa, xb] of [[px + .02, px + 3.98], [px + 4.02, px + 7.98]]) { if (noSlat(xa + .2, z) || noSlat(xb - .2, z)) continue; B.box('paint', xa, 4.36, z, xb, 4.47, z + .098, 0xd9d6cb) } }
      for (const q of [0, 4]) B.box('paint', px + q - .03, 4.47, 1.4, px + q + .03, 4.52, W - 1.4, 0x18191b) }
    B.box('paint', -L, 4.82, 1.3, 12, 4.84, W - 1.3, 0x050506); B.box('paint', 24.5, 4.82, 1.3, L, 4.84, W - 1.3, 0x050506);
    tubeRow(-L + 3, 11, 4.34, 5.5, { seg: 30, pitch: 5.4, mode: i => P.modes2[i % P.modes2.length], inten: .7, range: 8, box: pbox, haze: 1.4, hazeK: .02 });
    tubeRow(33, L - 1.2, 4.34, 5.5, { seg: 16, pitch: 3.6, mode: () => 'ok', inten: 1.5, range: 11, box: pbox, haze: 1.4, hazeK: .03 });
    P.emerg.forEach(([x, z], i) => emergency(x, CY - .02, z, pbox, 'pulse', i > 0));
    real(-22, 3.9, 5.5, 0xc4dcff, 1.0, 22, P.rows[0]); real(26, 3.9, 8.5, 0xc4dcff, 1.0, 22, P.rows[P.rows.length - 1]);
    endWall(-1, L, W, CY, pbox, true); endWall(1, L, W, CY, pbox, true);
    cctv(-L + 1.5, CY - .5, 5.5, Math.PI / 2); cctv(L - 1.5, CY - .5, 5.5, -Math.PI / 2); cctv(.5, CY - .5, 4.6, Math.PI); cctv(.5, CY - .5, 6.4, 0); litter(-L, .8, L, W - .8, 1, 40);
    drip(-L + 9.3, CY - .3, -2.6, CY - .3); drip(L - 14.2, CY - .3, W + 1.1, CY - .3); drip(-3.4, CY - .45, 3.3, CY - 1.45); drip(21.5, CY - .45, 9.2, CY - 1.45); drip(-27, CY - .45, 8.6, CY - 1.45);
    // ---------------- platform furniture.  Designated Waiting Area mid-platform: sign, benches, intercom, pay phone, camera (TTC DWA page)
    addHang(.5, CY - .16, 2.9, Math.PI / 2, 1.5, .5, .5, SG.dwa, { zone: 'platform', floor: 1 }); addHang(.5, CY - .16, 8.1, Math.PI / 2, 1.5, .5, .5, SG.dwa, { zone: 'platform', floor: 1 });
    wallBox('stain', .5, 2.35, 5, Math.PI, .42, .62, .07, 0xb4b8be, SG.intercom); solidBox(.28, 2.0, 4.92, .72, 2.7, 5, 'intercom', 'metal'); B.box('glow', .44, 2.74, 4.9, .56, 2.8, 4.98, [BLUE[0], BLUE[1], BLUE[2]]); glowQuad(.5, 2.77, 4.85, .7, BLUE, .4);
    wallBox('stain', .5, 2.3, 6, 0, .46, .7, .16, 0x9da1a6, SG.phone); solidBox(.26, 1.9, 6, .74, 2.7, 6.17, 'payphone', 'metal');
    for (const x of [-4, 4.9, -12, -20, 12, 40.5]) bench(x, 1, 5.5, 2.4, 0);
    addHang(-10, CY - .16, 5.5, Math.PI / 2, 1.5, .62, .5, SG.next, { zone: 'platform', floor: 1, depth: .14 }); addHang(34, CY - .16, 8.6, Math.PI / 2, 1.5, .62, .5, SG.next, { zone: 'platform', floor: 1, depth: .14 });
    addHang(12.6, CY - .16, 9.2, Math.PI / 2, 2.4, .48, .55, SG.wayUp, { zone: 'platform', floor: 1, uvBack: SG.wayTrains }); addHang(-28, CY - .16, 5.5, Math.PI / 2, 2.4, .48, .55, SG.wayUpE, { zone: 'platform', floor: 1, uvBack: SG.wayTrains });
    // stair block and lift block walls: system map, notice frames, fire hose cabinet (recessed, red frame)
    posterFrame(18.6, 2.3, 8, 0, SG.map, 1.8, 1.2); posterFrame(-44.5, 2.6, 4, Math.PI, SG.map, 1.8, 1.2);
    wallBox('prop', 29.5, 2.2, 4, Math.PI, .7, .9, .05, 0xa8161b, SG.hose); wallBox('prop', -36, 2.4, 7, 0, .7, .9, .05, 0xa8161b, SG.hose);
    // ---------------- WEST CONCOURSE
    const cbx = [11, 5.5, -5.2, 49, 10.3, W + 4.2]; surf(12, -4, 48, W + 4, 5.8, 6.4, 'terrazzo');
    const r1 = tubeRow(13, 47, 9.3, -.5, { seg: 40, pitch: 3.4, len: 2.3, rod: 10, mode: () => 'ok', inten: 1.3, range: 10, box: cbx, haze: 1.5, hazeK: .03 }); tubeRow(13, 47, 9.3, 5.5, { cuts: [0, .34, 1], pitch: 3.4, len: 2.3, rod: 10, mode: i => i ? 'flick' : 'buzz', inten: 1.4, range: 10, box: cbx, haze: 1.5, hazeK: .035 }); tubeRow(13, 47, 9.3, 11.5, { seg: 40, pitch: 3.4, len: 2.3, rod: 10, mode: () => 'dying', inten: 1.3, range: 10, box: cbx, haze: 1.5, hazeK: .03 });
    real(30, 8.6, 5.5, 0xc4dcff, .95, 20, r1[0]); emergency(12.6, 10, W + 3.4, cbx, 'pulse', true);
    for (const [zz, i] of [[-4, 1], [W + 4, -1]]) B.box('conc', 12, 6, zz, 48, 6.12, zz + i * .025, 0x9a9c9e);
    B.box('steel', 13, 9.42, 8.4, 47, 9.84, 9.2, 0xb4b8bc); B.box('steel', 26, 9.5, -3.2, 47, 9.84, -2.6, 0xb4b8bc); for (let x = 16; x < 47; x += 6) { B.box('steel', x - .03, 9.84, 8.5, x + .03, 10, 9.1, 0x6a6e74); B.cyl('steel', x + 2, 10, 2.6, x + 2, 9.5, 2.6, .01, 0x8c9096, 4); B.add('stain', new T.CylinderGeometry(.12, .12, .24, 12), MX(x + 2, 9.38, 2.6), 0xc4c8cc, null, W0) }
    for (const z of [.2, 3.1, 12.6]) B.cyl('paint', 12, 9.9, z, 48, 9.9, z, .03, 0x7a4a3a, 5);
    // stairwell guard: glass in stainless posts on three sides (the breakable panes also switch off their colliders)
    for (const zz of [2.92, 8.08]) { for (let i = 0; i < 4; i++) { const xa = 14 + i * 2.5; addGlass(xa + .06, 6.1, zz - .012, xa + 2.44, 7.05, zz + .012); B.cyl('steel', xa, 6, zz, xa, 7.12, zz, .03, 0xc4c8cc, 8) } B.cyl('steel', 24, 6, zz, 24, 7.12, zz, .03, 0xc4c8cc, 8); B.cyl('steel', 13.92, 7.12, zz, 24, 7.12, zz, .028, 0xc4c8cc, 8); solidBox(13.92, 6, zz - .04, 24, 6.1, zz + .04, 'railing', 'metal'); solidBox(13.92, 7.05, zz - .04, 24, 7.15, zz + .04, 'railing', 'metal') }
    for (let i = 0; i < 2; i++) { const za = 2.92 + i * 2.58; addGlass(13.92 - .012, 6.1, za + .06, 13.92 + .012, 7.05, za + 2.52) } B.cyl('steel', 13.92, 6, 5.5, 13.92, 7.12, 5.5, .03, 0xc4c8cc, 8); B.cyl('steel', 13.92, 7.12, 2.92, 13.92, 7.12, 8.08, .028, 0xc4c8cc, 8); solidBox(13.88, 7.05, 2.92, 13.96, 7.15, 8.08, 'railing', 'metal'); solidBox(13.88, 6, 2.92, 13.96, 6.1, 8.08, 'railing', 'metal');
    addHang(25.5, 10, 5.5, Math.PI / 2, 2.8, .52, 1.0, SG.wayPlat, { floor: 6, zone: 'mezz', uvBack: SG.wayUp });
    // fare line at x = 34: barrier, six paddle aisles and one wide accessible aisle, collector booth, barrier with a staff gate
    const FX = 34; barrier('z', FX, -4, .4, 6, true); const zg = fareGates(FX, 6, .4, [.62, .62, .62, .62, .62, .92]); barrier('z', FX, zg, 7.3, 6, true);
    { const x0 = 32.9, x1 = 35.1, z0 = 7.3, z1 = 10.3, y = 6, SS = 0xa4a8ae; // collector booth: stainless dado, glass above, flat canopy with sign band
      B.box('stain', x0, y, z0, x1, y + 1.05, z0 + .06, SS, [.6, 1], W0); B.box('stain', x0, y, z1 - .06, x1, y + 1.05, z1, SS, [.6, 1], W0); B.box('stain', x1 - .06, y, z0, x1, y + 1.05, z1, SS, [.6, 1], W0); B.box('stain', x0, y, z0 + 1.1, x0 + .06, y + 1.05, z1, SS, [.6, 1], W0);
      for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [x0, z0 + 1.1]]) B.box('stain', px - .04, y, pz - .04, px + .04, y + 2.2, pz + .04, 0x8c9096, null, W0);
      B.box('paint', x0 - .12, y + 2.2, z0 - .12, x1 + .12, y + 2.4, z1 + .12, 0x23262a); B.box('prop', x0 + .1, y + 2.4, z0 - .1, x1 - .1, y + 2.78, z0 - .04, 0x101216, null, W0); B.quad('prop', (x0 + x1) / 2, y + 2.59, z0 - .104, 1.9, .34, Math.PI, SG.fares);
      addGlass(x0 + .05, y + 1.06, z0 + .02, x1 - .05, y + 2.19, z0 + .04); addGlass(x0 + .05, y + 1.06, z1 - .04, x1 - .05, y + 2.19, z1 - .02); addGlass(x1 - .04, y + 1.06, z0 + .05, x1 - .02, y + 2.19, z1 - .05); addGlass(x0 + .02, y + 1.06, z0 + 1.14, x0 + .04, y + 2.19, z1 - .05);
      solidBox(x0, y, z0, x1, y + 1.05, z0 + .08, 'booth', 'metal'); solidBox(x0, y, z1 - .08, x1, y + 1.05, z1, 'booth', 'metal'); solidBox(x1 - .08, y, z0, x1, y + 1.05, z1, 'booth', 'metal'); solidBox(x0, y, z0 + 1.1, x0 + .08, y + 1.05, z1, 'booth', 'metal');
      addDoor(x0 + .03, y, z0 + 1.08, Math.PI / 2, 1.0, 2.1, 0x8c9096, { glass: 1, mat: M.stain });
      B.box('prop', x0 + .5, y + .92, z0 + .08, x1 - .08, y + .97, z0 + .6, 0x2a2e33, null, W0); B.box('prop', x1 - .62, y + .92, z0 + .6, x1 - .08, y + .97, z1 - .1, 0x2a2e33, null, W0); solidBox(x0 + .5, y, z0 + .08, x1 - .08, y + .97, z0 + .6, 'counter', 'metal'); solidBox(x1 - .62, y, z0 + .6, x1 - .08, y + .97, z1 - .1, 'counter', 'metal');
      B.box('prop', x1 - .5, y + .97, z0 + 1.3, x1 - .42, y + 1.35, z0 + 1.9, 0x15171a, null, W0); B.box('glow', x1 - .51, y + 1.02, z0 + 1.34, x1 - .5, y + 1.32, z0 + 1.86, [.25, .8, .45]); B.box('stain', x0 + 1.0, y + .97, z0 + .1, x0 + 1.35, y + 1.12, z0 + .34, 0x8c9096, null, W0);
      B.box('stain', (x0 + x1) / 2 - .2, y, z0 - .42, (x0 + x1) / 2 + .2, y + 1.08, z0 - .08, 0x9da1a6, [.6, 1], W0); B.box('prop', (x0 + x1) / 2 - .16, y + 1.08, z0 - .38, (x0 + x1) / 2 + .16, y + 1.2, z0 - .12, 0x7a1418, null, W0); solidBox((x0 + x1) / 2 - .2, y, z0 - .42, (x0 + x1) / 2 + .2, y + 1.2, z0 - .08, 'farebox', 'metal');
      addProp('chair', x0 + 1.35, y, z0 + 1.6, 2.2); OUT.shopSpots.push({ x: x1 + .6, y: 7.2, z: (z0 + z1) / 2, kind: 'ammo', face: [1, 0, 0] }); surf(x0, z0, x1, z1, 5.8, 6.4, 'rubber'); B.box('paint', x0 + .06, y, z0 + .06, x1 - .06, y + .008, z1 - .06, 0x1c1e21) }
    barrier('z', FX, 10.3, 11.6, 6, true); barrier('z', FX, 12.7, W + 4, 6, true); addDoor(FX, 6, 11.62, Math.PI / 2 * -1, 1.06, 1.1, 0xb4b8be, { bars: 1, mat: M.stain });
    addHang(FX + 1.2, 10, 3.4, Math.PI / 2, 3.0, .56, 1.0, SG.wayTrains, { floor: 6, zone: 'mezz', uvBack: SG.wayExit }); cctv(FX - 1, 10, 3.4, Math.PI / 2); cctv(46.5, 10, W + 3, Math.PI * 1.25);
    // transfer dispenser (paid side), fare machines and map on the unpaid side
    B.cyl('steel', 32.6, 6, -.3, 32.6, 6.95, -.3, .04, 0x8c9096, 8); B.box('prop', 32.42, 6.95, -.48, 32.78, 7.4, -.12, 0xb3161b, [.8, 1], W0); B.quad('prop', 32.6, 7.2, -.116, .3, .34, 0, SG.transfer); solidBox(32.42, 6, -.48, 32.78, 7.4, -.12, 'transfer_machine', 'metal');
    for (let i = 0; i < 3; i++) { const x = 38.6 + i * 1.05; B.box('prop', x - .42, 6, -4, x + .42, 7.95, -3.42, 0x16181b, [.7, 1], W0); B.quad('prop', x, 7.0, -3.416, .8, 1.86, 0, SG.fvm); screen(x, 7.45, -3.43, 0, .5, .36, SG.fvmScr, i === 1 ? .15 : .7); solidBox(x - .42, 6, -4, x + .42, 7.95, -3.42, 'fare_machine', 'metal') }
    posterFrame(45, 7.5, -4, 0, SG.map, 1.9, 1.27); posterFrame(18, 7.5, W + 4, Math.PI, SG.map, 1.9, 1.27); posterFrame(22, 7.45, -4, 0, SG.ads[0], 1.15, 2.0); screen(28, 7.4, W + 4, Math.PI, 1.1, 1.95, SG.ads[3], .55); screen(16, 7.4, -4, 0, 1.1, 1.95, SG.ads[2], .7);
    addDoor(19.5, 6, -3.97, 0, 1, 2.05, 0x4a5058, { uv: SG.staff, sw: .34, sh: .14, locked: 1, kick: 1 }); addDoor(31, 6, W + 3.97, Math.PI, 1, 2.05, 0x4a5058, { uv: SG.staff, sw: .34, sh: .14, locked: 1, kick: 1 });
    bench(24, 6, W + 3.5, 2.4, 1); bench(15, 6, -3.5, 2.4, -1); wallBox('prop', 46, 7.2, -4, 0, .7, .9, .05, 0xa8161b, SG.hose);
    elevator(46, 6, W + 4, -1, false, null, 1); litter(12, -3.5, 48, W + 3.5, 6, 34); drip(41.3, 10, 2.2, 3.98); drip(20.4, 10, 11.6, 3.98); drip(36.6, 10, 12.3, 3.98);
    OUT.enemySpawns.push({ x: 44, y: 6, z: 1 }, { x: 16, y: 6, z: 12 }); OUT.shopSpots.push({ x: 12.4, y: 7.4, z: 0, kind: 'wall-buy', face: [1, 0, 0] });
    // ---------------- north passage and stair to the pavilion
    const nbx = [36.5, 5.5, W + 3.5, 45.5, 17, 33]; SURF.unshift([38, W + 4, 44, 22, 5.8, 6.4, 'tile']); B.box('steel', 38, 6.0, 21.2, 44, 6.012, 21.9, 0x3a3d42); SURF.unshift([38, 21.2, 44, 21.9, 5.8, 6.4, 'metal_grate']); for (let x = 38.1; x < 44; x += .12) B.box('paint', x, 6.012, 21.22, x + .05, 6.016, 21.88, 0x0c0d0e);
    tubeRow(W + 5.5, 21.5, 8.5, 41, { ax: 'z', seg: 9, pitch: 3.0, len: 2.3, rod: 9, mode: () => 'flick', inten: 1.5, range: 9, box: nbx, haze: 1.4, hazeK: .04 }); addHang(41, 9, W + 6, 0, 2.8, .52, .4, SG.wayExit, { floor: 6, zone: 'mezz', uvBack: SG.wayTrains });
    posterFrame(38, 7.4, 18.5, Math.PI / 2, SG.ads[4], 1.15, 2.0);
    // ---------------- entrance pavilion (north-east corner): tall glazed box, mullions every 2 m, two tilted roof planes that overhang
    { const y = 11, x0 = 36, x1 = 46, z0 = 22, z1 = 40, H = 4.4, ST = 0x2c3036, post = (x, z) => { B.box('metal', x - .06, y, z - .06, x + .06, y + H, z + .06, ST); solidBox(x - .07, y, z - .07, x + .07, y + H, z + .07, 'mullion', 'metal') }, MISSING = { 'W3': 1, 'E6': 1, 'N1': 1, 'S2': 1 };
      for (let z = z0; z <= z1; z += 2) { post(x0, z); post(x1, z) } for (let x = x0 + 2; x < x1; x += 2) { post(x, z0); post(x, z1) }
      for (const [xa, za, xb, zb2] of [[x0, z0, x0, z1], [x1, z0, x1, z1], [x0, z0, x1, z0], [x0, z1, x1, z1]]) { B.box('metal', xa - .05, y + 2.3, za - .05, xb + .05, y + 2.4, zb2 + .05, ST); B.box('metal', xa - .07, y + H - .12, za - .07, xb + .07, y + H, zb2 + .07, ST); B.box('conc', xa - .1, y, za - .1, xb + .1, y + .22, zb2 + .1, 0x8a8c8e); if (xa === xb) solidBox(xa - .1, y, za, xa + .1, y + .22, zb2, 'curb', 'concrete') }
      for (let i = 0; i < 9; i++) { const z = z0 + i * 2; for (const [x, tag] of [[x0, 'W'], [x1, 'E']]) { if (!MISSING[tag + i]) sglass(x - .01, y + .22, z + .07, x + .01, y + 2.3, z + 1.93); B.box('glass', x - .01, y + 2.4, z + .07, x + .01, y + H - .12, z + 1.93, 0xffffff) } }
      for (let i = 0; i < 5; i++) { const x = x0 + i * 2; if (!MISSING['S' + i]) sglass(x + .07, y + .22, z0 - .01, x + 1.93, y + 2.3, z0 + .01); B.box('glass', x + .07, y + 2.4, z0 - .01, x + 1.93, y + H - .12, z0 + .01, 0xffffff); if (i !== 2) { if (!MISSING['N' + i]) sglass(x + .07, y + .22, z1 - .01, x + 1.93, y + 2.3, z1 + .01) } B.box('glass', x + .07, y + 2.4, z1 - .01, x + 1.93, y + H - .12, z1 + .01, 0xffffff) }
      B.box('conc', 40 - .1, y, z1 - .1, 42 + .1, y + .02, z1 + .1, 0x55585c); for (const x of [x0, x1 - 6]) solidBox(x, y, z1 - .1, x + (x === x0 ? 4 : 6), y + .22, z1 + .1, 'curb', 'concrete');
      addDoor(40, y, z1, 0, 1.0, 2.25, 0x2c3036, { glass: 1 }); addDoor(42, y, z1, Math.PI, 1.0, 2.25, 0x2c3036, { glass: 1 });
      // roof (Transit Toronto 2017 entrance photo): one deep flat canopy with a pale soffit that sails well past the glazing, on round concrete columns; a low buff-brick wing with its own shallow roof beside it
      shear('paint', 'z', x0 - 1.6, x1 + 1.6, z0 - 1.5, y + H, z1 + 4.2, y + H + .35, 0, .5, 0xd9d3c6); B.box('metal', x0 - 1.62, y + H + .3, z0 - 1.52, x1 + 1.62, y + H + .62, z0 - 1.44, ST);
      for (const x of [x0 - .9, x1 + .9]) { B.add('conc', new T.CylinderGeometry(.28, .28, H + .3, 16), MX(x, y + (H + .3) / 2, z1 + 3.2), 0xb9b6ae); solidBox(x - .28, y, z1 + 2.92, x + .28, y + H, z1 + 3.48, 'column', 'concrete') }
      B.box('prop', x0 + .06, y + H - .09, z0 + .06, x1 - .06, y + H - .05, z1 - .06, 0x9a7446, null, W0); for (let z = z0 + .3; z < z1; z += .3) B.box('prop', x0 + .06, y + H - .095, z - .012, x1 - .06, y + H - .09, z + .012, 0x4a3520, null, W0);
      for (const [x, z, d] of [[39.2, 26, 1.9], [42.4, 28.5, 2.4], [40.6, 30.4, 1.6]]) { B.cyl('steel', x, y + H - .1, z, x, y + H - d, z, .008, 0x8c9096, 4); B.add('stain', new T.CylinderGeometry(.13, .13, .3, 14), MX(x, y + H - d - .15, z), 0xc4c8cc, null, W0) }
      B.box('conc', 30.6, y, 25, 35.9, y + 3.1, 37, 0xb7ab94, [.75, 1]); shear('metal', 'z', 30.1, 36.4, 24.4, y + 3.1, 37.6, y + 3.45, 0, .14, 0x9a9488); solidBox(30.6, y, 25, 35.9, y + 3.2, 37, 'wall', 'concrete');
      for (const [x, z, r, hh, a] of [[47.6, 40.6, .7, 1.5, .4], [48.9, 38.4, .5, .9, 1.3], [49.4, 41.8, .9, 2.3, 2.2], [34.2, 39.6, .6, 1.2, .9], [50.6, 36.2, .55, .8, 2.9]]) { B.add('conc', new T.IcosahedronGeometry(1, 0), MX(x, y + hh * .42, z, .25, a, .12, r, hh * .62, r * .7), 0xcfc8b4); solidBox(x - r * .75, y, z - r * .6, x + r * .75, y + hh * .9, z + r * .6, 'boulder', 'concrete') }
      B.box('prop', 39.9, y + 2.42, z1 + .08, 42.1, y + 2.86, z1 + .14, 0x0b0c0e, null, W0); B.quad('prop', 41, y + 2.64, z1 + .144, 2.16, .4, 0, SG.pav); B.box('prop', 38.2, y + 3.5, z1 - .2, 43.8, y + 4.2, z1 - .12, 0x0b0c0e, null, W0); B.quad('prop', 41, y + 3.85, z1 - .204, 4.6, .6, Math.PI, SG.wayPlat);
      B.cyl('paint', 34.4, y, 43.2, 34.4, y + 3.1, 43.2, .07, 0x101113, 8); B.box('prop', 33.5, y + 3.1, 43.12, 35.3, y + 4.5, 43.28, 0xe9e9e6, null, W0); B.quad('prop', 34.4, y + 3.8, 43.284, 1.74, 1.36, 0, SG.pylon); B.quad('prop', 34.4, y + 3.8, 43.116, 1.74, 1.36, Math.PI, SG.pylon); solidBox(34.3, y, 43.1, 34.5, y + 4.5, 43.3, 'sign_post', 'metal');
      // guard round the stair opening, lift front, fare notice
      barrier('z', 37.95, 22.1, 32, y, true); barrier('z', 44.05, 22.1, 32, y, true); barrier('x', 22.1, 37.95, 44.05, y, true);
      B.box('stain', 44.6, y, 34, 45.9, y + 2.5, 36, 0xa8acb2, [.65, 1], W0); B.box('stain', 44.58, y + .02, 34.3, 44.6, y + 2.1, 35.7, 0x8c9096, null, W0); B.box('prop', 44.5, y + 2.5, 33.9, 45.9, y + 2.95, 36.1, 0x101216, null, W0); B.quad('prop', 44.494, y + 2.72, 35, 1.9, .38, -Math.PI / 2, SG.elev); solidBox(44.58, y, 34, 45.9, y + 2.95, 36, 'elevator', 'metal');
      surf(x0, z0, x1, z1, 10.8, 11.4, 'terrazzo'); const pbx2 = [30, 10.5, 16, 52, 18, 46];
      const pr = tubeRow(33.5, 38.5, y + H - .2, 41, { ax: 'z', seg: 6, pitch: 2.5, mode: () => 'flick', inten: 1.3, range: 10, box: [x0 - 2, 5.5, z0 - 2, x1 + 2, 18, z1 + 4], haze: 0 }); real(41, 13.6, 35, 0x9db8ff, 1.0, 18, pr[0]);
      rig.seg([34, 14.5, 43.5], [48, 14.5, 43.5], [.5, .68, 1.25], 1.25, 16, [28, 5.5, 14, 54, 20, 48], 'buzz', .2);
      // street: snow, a bus stop pole for the 11 and 185, sodium lamp, the dark city beyond
      B.cyl('steel', 47.5, y, 43.5, 47.5, y + 2.9, 43.5, .04, 0x8c9096, 8); B.box('prop', 47.2, y + 2.2, 43.47, 47.8, y + 2.85, 43.53, 0xb3161b, null, W0); B.quad('prop', 47.5, y + 2.52, 43.534, .56, .6, 0, SG.bus); B.quad('prop', 47.5, y + 2.52, 43.466, .56, .6, Math.PI, SG.bus); solidBox(47.44, y, 43.44, 47.56, y + 2.9, 43.56, 'sign_post', 'metal');
      B.cyl('steel', 33, y, 42, 33, y + 6.5, 42, .07, 0x4a4e54, 8); B.cyl('steel', 33, y + 6.5, 42, 34.6, y + 6.7, 42, .05, 0x4a4e54, 6); B.box('glow', 34.3, y + 6.6, 41.85, 34.9, y + 6.66, 42.15, [2.6, 1.5, .5]); glowQuad(34.6, y + 6.5, 42, 5, [2.2, 1.1, .3], .16); solidBox(32.92, y, 41.92, 33.08, y + 6.5, 42.08, 'lamp_post', 'metal');
      for (const [x, z, yw] of [[41, 46.99, Math.PI], [51.99, 31, -Math.PI / 2], [29.01, 31, Math.PI / 2]]) B.quad('prop', x, y + 6.4, z, 34, 12, yw, SG.city, 0x6a6a6a);
      snowIn(30, y + 9, 16, 52, 46, 9, 260, -1.6, .5); snowIn(38.5, y + 4.2, 23, 43.5, 31, 9.6, 120, 0, -.6); snowIn(39, y + 2.2, 38, 43, 40.5, 2.2, 40, 0, -1.5);
      snowPile(38.2, 28, 43.8, 32, 10.2, .25, 0); snowPile(39, 39, 43, 44, y, .28, 12); snowPile(30.5, 17, 51.5, 45.5, y, .34, 46); snowPile(38.4, 32.2, 43.6, 36, y, .1, 7); snowPile(36.3, 26.5, 37.9, 30.5, y, .12, 4);
      OUT.waypoints.push({ id: 'surface', x: 41, y: 11, z: 43.5, label: 'REACH THE SURFACE' }); OUT.enemySpawns.push({ x: 47, y: 11, z: 36 }, { x: 34, y: 11, z: 36 }) }
    // ---------------- west passage: roll-down grille, the stair beyond drifted in
    { const wbx = [48, 5.5, 2.8, 59.2, 10, 9.2]; SURF.unshift([48, 4, 58, 8, 5.8, 6.4, 'tile']); tubeRow(49.5, 54.5, 8.5, 6, { seg: 6, pitch: 2.5, len: 2.3, rod: 9, mode: () => 'dying', inten: 1.3, range: 8, box: wbx, haze: 1.4, hazeK: .04 });
      for (let yy = 6.05; yy < 8.6; yy += .1) B.cyl('steel', 55, yy, 4, 55, yy, 8, .012, 0x8c9096, 5); for (let z = 4.12; z < 8; z += .24) B.cyl('steel', 55, 6, z, 55, 8.6, z, .008, 0x8c9096, 4); B.box('steel', 54.94, 8.5, 4, 55.06, 8.72, 8, 0x5a5e64); B.box('steel', 54.96, 6, 4, 55.04, 6.08, 8, 0x5a5e64); solidBox(54.95, 6, 4, 55.05, 8.72, 8, 'grille', 'metal');
      reg({ kind: 'shutter', box: bx3(54.9, 6, 4, 55.1, 8.7, 8), pos: v3(55, 7, 6), hit(p, nn, f) { sound('shutter_rattle', p, clamp(.5 + f * .2, 0, 1)); sparks(p, 5, nn) } }); B.quad('prop', 54.98, 7.6, 6, 1.6, .5, -Math.PI / 2, SG.closed);
      snowPile(55.2, 4.2, 57.8, 7.8, 6, .5, 9); snowPile(55.6, 4.2, 57.9, 7.8, 7, .4, 6); snowIn(55.5, 8.6, 4.2, 57.8, 7.8, 2.4, 40, -.6, 0); rig.seg([57.6, 8.3, 4.5], [57.6, 8.3, 7.5], [.5, .68, 1.25], .8, 7, wbx, 'buzz', .3); addHang(51, 9, 6, Math.PI / 2, 2.4, .5, .45, SG.wayNW, { floor: 6, zone: 'mezz', uvBack: SG.wayTrains }); OUT.enemySpawns.push({ x: 53, y: 6, z: 6 }) }
    // ---------------- EAST (pedestrian) CONCOURSE.  The TTC plan puts the unstaffed entrance's fare gates at street level, so this level has none: stair and lift up to the street, stair and lift down to the platform
    { const ebx = [-49.2, 5.5, -18.2, -29, 15, W + 4.2]; surf(-48, -4, -40, W + 4, 5.8, 6.4, 'terrazzo'); 
      const er = tubeRow(-3, W + 3, 9.3, -44, { ax: 'z', seg: 14, pitch: 3.4, len: 2.3, rod: 10, mode: () => 'flick', inten: 1.5, range: 10, box: ebx, haze: 1.5, hazeK: .04 }); real(-44, 8.6, 6, 0xc4dcff, .9, 16, er[0]); emergency(-41, 10, W + 3.4, ebx, 'pulse');
      // top of the street stair: roll-down grille across the landing, snow drifted down the flight, cold light from the entrance beyond
      for (let yy = 11.05; yy < 13.9; yy += .1) B.cyl('steel', -44, yy, -16.2, -40, yy, -16.2, .012, 0x8c9096, 5); for (let x = -43.88; x < -40; x += .24) B.cyl('steel', x, 11, -16.2, x, 13.9, -16.2, .008, 0x8c9096, 4); B.box('steel', -44, 11, -16.24, -40, 11.08, -16.16, 0x5a5e64); solidBox(-44, 11, -16.25, -40, 14, -16.15, 'grille', 'metal');
      reg({ kind: 'shutter', box: bx3(-44, 11, -16.3, -40, 13.9, -16.1), pos: v3(-42, 12, -16.2), hit(p, nn, f) { sound('shutter_rattle', p, clamp(.5 + f * .2, 0, 1)); sparks(p, 5, nn) } }); B.quad('prop', -42, 12.6, -16.18, 1.6, .5, 0, SG.closed);
      snowPile(-43.8, -16, -40.2, -15.2, 11, .45, 7); snowPile(-43.8, -12.5, -40.2, -11, 9, .3, 5); snowPile(-43.6, -8, -40.4, -6.6, 7, .18, 4); snowIn(-43.8, 13.7, -16, -40.2, -6, 7, 110, 0, .8); rig.seg([-43.5, 13.3, -17.2], [-40.5, 13.3, -17.2], [.5, .68, 1.25], 1.2, 13, ebx, 'buzz', .22);
      // lift to the street, left of the stair: stainless frame, glazed doors
      B.box('stain', -47.9, 6, -4, -45.1, 8.7, -3.9, 0xaeb2b8, [.65, 1], W0); for (const x of [-47.2, -46.45]) B.box('prop', x, 6.2, -3.9, x + .65, 8.1, -3.894, 0x1a2830, null, W0); B.box('prop', -47.9, 8.7, -4, -45.1, 9.15, -3.88, 0x101216, null, W0); B.quad('prop', -46.5, 8.92, -3.876, 2.3, .4, 0, SG.elev); solidBox(-47.9, 6, -4, -45.1, 9.15, -3.88, 'elevator', 'metal');
      addHang(-42, 10, -2.4, 0, 2.6, .5, 1.0, SG.wayUpE, { floor: 6, zone: 'mezz', uvBack: SG.wayPlat }); addProp('chair', -47.1, 6, -.6, .9);
      posterFrame(-48, 7.5, 8.5, Math.PI / 2, SG.map, 1.9, 1.27); screen(-48, 7.4, 5.2, Math.PI / 2, 1.1, 1.95, SG.ads[2], .5); for (const [zz, i] of [[-4, 1], [W + 4, -1]]) B.box('conc', -48, 6, zz, -40, 6.12, zz + i * .025, 0x9a9c9e);
      litter(-48, -3.5, -40, W + 3.5, 6, 14); drip(-42.3, 10, 9.4, 3.98); OUT.enemySpawns.push({ x: -44, y: 6, z: -2 }, { x: -44, y: 6, z: 11 }) }
    // ---------------- public art in the manner of "From Here Right Now": each drawing only reads from its own eye point (level.art lists them)
    { const FL = (y, x0, z0, x1, z1) => ({ ax: 'y', c: y, lo: [x0, z0], hi: [x1, z1], n: 1 }), WX = (x, n, y0, z0, y1, z1) => ({ ax: 'x', c: x, lo: [y0, z0], hi: [y1, z1], n }), WZ = (z, n, x0, y0, x1, y1) => ({ ax: 'z', c: z, lo: [x0, y0], hi: [x1, y1], n });
      const PF = FL(1, -L + .1, .66, L - .1, W - .66), CF = FL(6, 12.1, -3.9, 47.9, W + 3.9), EY = 2.62, EC = 7.62;
      const Y = 1, R2 = 2, BL = 3, G = 4, FE = FL(6, -47.9, -3.9, -40.1, W + 3.9);
      anam('boat', [37, EY, 3.4], [47.6, 2.25, 9.0], 2.3, [WX(48, -1, 1.14, 7.5, 4.9, 10.95), PF], 0, [.5, .35, .42, .3, R2]);
      anam('mitten', [17.2, EY, .8], [22.0, 2.2, 3.0], 1.5, [WZ(3, -1, 20.05, 1, 24, 4.9), PF], 0, [-.45, .3, .4, .5, Y]);
      anam('chair', [26.2, EY, 10.3], [22.3, 2.15, 8.0], 1.5, [WZ(8, 1, 20.05, 1, 24, 4.9), PF], 0, [.5, .45, .38, -.3, R2]);
      anam('bulb', [28.4, EY, 9.9], [24, 2.5, 5.4], 1.9, [WX(24, 1, 1, 3.05, 4.9, 7.95), PF], 0, [-.5, .3, .42, .25, Y]);
      anam('key', [39.2, EC, 15.3], [44, 7.4, 19.7], 2.2, [WX(44, -1, 6.14, 16.05, 8.9, 21.9), FL(6, 38.1, 15.1, 43.9, 21.9)], 0, [.1, .45, .34, .3, R2]);
      anam('bike', [-14, EY, 2.2], [-19.5, 1.25, 3.4], 1.9, [PF], .06); anam('ring', [4.5, EY, 9.6], [-.5, 1.1, 8.4], 1.7, [PF], 0, [.6, .1, .5, .2, G]); anam('scissors', [-28, EY, 8.9], [-23.4, 1.2, 8.3], 1.6, [PF]); anam('spiral', [31, EY, 1.6], [35.6, 1.2, 2.6], 1.6, [PF], .06); anam('cone', [10.5, EY, 1.4], [6.2, 1.2, 2.5], 1.5, [PF], 0, [-.6, 0, .45, .4, G]);
      anam('wrench', [22.5, EC, 3.2], [30, 7.55, -4], 2.6, [WZ(-4, 1, 24.2, 6.14, 35.5, 8.75), CF], 0, [-.4, .25, .34, .3, R2]); anam('comb', [21, EC, 13.2], [12, 7.7, 9.2], 2.6, [WX(12, 1, 6.14, -3.9, 8.75, 14.9), CF], 0, [.5, -.2, .34, .6, Y]); anam('cube', [26, EC, 9.6], [29.4, 6.2, 12.4], 1.8, [CF], 0, [.7, .3, .5, .15, G]); anam('steps', [45.8, EC, 3], [41.5, 6.2, 9.5], 1.7, [CF]);
      anam('kettle', [21.5, EC, 9.4], [14.6, 7.55, 15], 2.4, [WZ(15, -1, 12.1, 6.14, 17.4, 8.75), CF], 0, [.45, .35, .36, .4, BL]);
      anam('boat', [-41.4, EC, 12.5], [-48, 7.6, 12.2], 2.0, [WX(-48, 1, 6.14, 10.2, 8.9, 14.9), FE], 0, [-.5, .4, .36, .3, BL]);
      anam('lamp', [-42.6, EC, 3.2], [-48, 7.5, -1.3], 2.3, [WX(-48, 1, 6.14, -3.9, 8.9, 2.4), FE], 0, [.55, .25, .4, .2, Y]) }
    // ---------------- loose props (phys owns them once registered).  Bins are TTC clear-bag frames in litter / recycling pairs.
    { const p = addProp, PI = Math.PI;
      for (const [x, z, yw] of [[19.2, 2.7, Math.PI], [-36.4, 7.3, 0], [15.0, 8.3, 0]]) { p('bin', x, 1, z, yw, { litter: 1 }); p('bin', x + .5, 1, z, yw, { recycle: 1 }); p('bin', x + 1.0, 1, z, yw, { paper: 1 }) }
      p('panel', -9, 1, 4.2, .4); p('panel', -6.2, 1, 6.7, -.9); p('panel', 25, 1, 9.2, .2); p('tube', -7.6, 1, 3.5, .8, { rz: PI / 2 }); p('tube', 26.1, 1, 2.3, -.3, { rz: PI / 2 });
      p('wetsign', -3.0, 1, 2.5, .5); p('cone', -4.3, 1, 3.6, 0); p('cone', -2.5, 1, 4.0, 0); p('wetsign', 20.9, 1, 9.9, 1.4); p('cone', 22.5, 1, 9.0, 0);
      p('mopbucket', -46.4, 1, 3.0, 1.2); p('extinguisher', -47.1, 1, 6.6, .7, { rz: PI / 2 }); p('pallet', -44.8, 1, 8.9, .12); p('cardbox', -45.7, 1, 10.1, .2); p('cardbox', -44.2, 1, 10.1, 1.1, { half: [.26, .2, .2], mass: 3.5 }); p('crate', -46.8, 1, 8.3, .3); p('mcrate', -43.3, 1, 7.7, .5); p('mcrate', -43.1, 1, 8.3, 1.2, { col: 0xa8201e });
      p('suitcase', -11.1, 1, 6.5, .3); p('bottle', 4.3, 1, 6.4, 0); p('bottle', -19.2, 1, 4.9, 0, { col: 0x5a3a1a }); p('papers', 1.7, 1, 7.1, .4); p('bottle', 40.2, 1, 6.3, 0);
      for (const [x, z, yw] of [[36.2, -3.7, 0], [32.4, 14.7, Math.PI]]) { p('bin', x, 6, z, yw, { litter: 1 }); p('bin', x + .5, 6, z, yw, { recycle: 1 }); p('bin', x + 1.0, 6, z, yw, { paper: 1 }) }
      p('newsbox', 36.25, 6, 14.74, PI); p('newsbox', 37.0, 6, 14.74, PI, { col: 0xa8201e, uv: SG.news[1] }); p('papers', 36.4, 6, 13.9, .7); p('stanchion', 35.9, 6, 6.6, 0); p('stanchion', 37.2, 6, 6.6, 0); p('stanchion', 38.5, 6, 6.7, 0);
      p('mopbucket', 21.2, 6, -3.2, -.4); p('wetsign', 22.4, 6, -2.2, .3); p('cardbox', 32.2, 6, 11.0, .1); p('cardbox', 32.3, 6, 11.6, .5, { half: [.18, .14, .15], mass: 1.6 }); p('crate', 31.4, 6, 11.2, .2); p('cone', 40.6, 6, 1.7, 0); p('cone', 42.0, 6, 2.8, 0); p('wetsign', 41.3, 6, 3.3, 1.2);
      p('fchair', 42.6, 6, -3.2, 2.5); p('suitcase', 45.4, 6, 9.2, 1.9, { col: 0x26384a }); p('bottle', 14.6, 6, -2.9, 0); p('panel', 20.2, 6, 11.4, .7);
      p('cone', 38.9, 11, 33.2, 0); p('cone', 43.2, 11, 33.5, 0); p('newsbox', 38.5, 11, 41.4, 0); p('newsbox', 43.6, 11, 41.4, 0, { col: 0xa8201e, uv: SG.news[1] }); p('bin', 36.6, 11, 38.9, 0, { litter: 1 }); p('cardbox', 45.2, 11, 31.2, .6);
      p('fchair', -41.2, 6, 1.4, -.6); p('cardbox', -44.9, 6, -3.3, .1); p('cardbox', -44.8, 6, -2.6, .9, { half: [.26, .2, .2], mass: 3.5 }); p('bin', -47.5, 6, 2.6, Math.PI / 2, { litter: 1 }); p('bin', -47.5, 6, 3.1, Math.PI / 2, { recycle: 1 }); p('mcrate', -47.3, 6, 13.2, .2); p('crate', -41.2, 6, 13.6, .4); p('panel', -44.4, 6, 10.6, 1.1); p('bottle', -47.2, 6, 9.2, 0); p('bottle', -40.6, 6, -3.4, 0, { col: 0x5a3a1a }); p('cone', -42.6, 6, -6.2, 0); p('cone', -41.2, 6, -6.4, 0);
      p('cone', 51.8, 6, 5.2, 0); p('cardbox', 53.6, 6, 7.4, .4); p('mcrate', 53.9, 6, 4.5, .2) }
    for (let x = -L + 4; x < L; x += 9.5) { dust(x - 3, 1.2, 1, x + 3, 4.2, W - 1, 8) } snowIn(14.2, 9.2, 3.2, 23.8, 7.8, 8.0, 30, 0, 0);
  }
  /* platform end wall (also used by the older layouts): service door, window to a dark staff room, emergency power cut and fire cabinets under blue
     lamps (TTC marks the power cut with a blue light at each end of every platform), steel cabinet, vents, conduit */
  function endWall(sx, L, W, CY, pbox, north) { const xf = sx < 0 ? -L : L, nx = -sx, yw = nx > 0 ? Math.PI / 2 : -Math.PI / 2, off = d => xf + nx * d, xw = sx < 0 ? -L - 1 : L;
    const wb = (k, d0, y0, z0, d1, y1, z1, c, g, uv) => B.box(k, off(d0), y0, z0, off(d1), y1, z1, c, g, uv);
    vcarve(xw, 1, 1, xw, 2, 1); vfill(xw + sx, 1, 1, xw + sx, 2, 1, VT.CONC, 0x1c1c1e);
    addDoor(xf + nx * .03, 1, 2, Math.PI / 2, 1, 2, 0x2b2f34, { uv: SG.danger, sw: .22, sh: .3 }); wb('paint', 0, 1, .93, .05, 3.08, 1.0, 0x1a1c1f); wb('paint', 0, 1, 2.0, .05, 3.08, 2.07, 0x1a1c1f); wb('paint', 0, 3.0, .93, .05, 3.08, 2.07, 0x1a1c1f);
    B.quad('prop', off(.012), 1.62, .5, .28, .38, yw, SG.danger);
    for (const z of [2.75, 6.45]) { wb('prop', 0, 1.72, z - .18, .13, 2.48, z + .18, 0x9a1418, null, W0); B.quad('prop', off(.134), 2.1, z, .34, .74, yw, z < 4 ? SG.epc : SG.fire); wb('paint', 0, 2.72, z - .05, .06, 2.82, z + .05, 0x202226); wb('glow', .06, 2.73, z - .04, .11, 2.81, z + .04, [BLUE[0] * 1.2, BLUE[1] * 1.3, BLUE[2] * 1.3]); glowQuad(off(.14), 2.77, z, 1.15, BLUE, .55); solidBox(off(0), 1.72, z - .18, off(.13), 2.48, z + .18, 'cabinet', 'metal') }
    rig.seg([off(.5), 2.77, 2.75], [off(.5), 2.77, 6.45], BLUE, north ? .55 : 1.25, north ? 3.6 : 4.6, pbox, 'buzz', .8);
    wb('stain', 0, 1.2, 3.28, .16, 2.5, 3.6, 0x9da1a6, [.7, 1], W0); wb('stain', 0, 2.1, 3.7, .06, 2.4, 3.86, 0x5a5e62, null, W0); solidBox(off(0), 1.2, 3.28, off(.16), 2.5, 3.6, 'cabinet', 'metal');
    wb('paint', 0, 1.95, 3.98, .06, 3.15, 4.05, 0x16181a); wb('paint', 0, 1.95, 5.6, .06, 3.15, 5.67, 0x16181a); wb('paint', 0, 3.1, 3.98, .06, 3.17, 5.67, 0x16181a); wb('paint', 0, 1.93, 3.98, .08, 2.0, 5.67, 0x16181a); wb('paint', .0, 2.0, 4.8, .05, 3.1, 4.86, 0x16181a);
    B.quad('prop', off(.008), 2.55, 4.83, 1.6, 1.12, yw, W0, 0x020304); addGlass(off(.03), 2.0, 4.05, off(.042), 3.1, 5.6);
    B.quad('prop', off(.01), 3.75, 6.3, .75, .52, yw, SG.vent); B.quad('prop', off(.01), 3.7, 2.4, .36, .48, yw, SG.panel);
    B.cyl('paint', off(.05), CY, 3.44, off(.05), 2.5, 3.44, .022, 0x9a9da0, 5); B.cyl('paint', off(.05), CY, 3.52, off(.05), 2.5, 3.52, .022, 0x9a9da0, 5); B.cyl('paint', off(.05), 4.25, 0.3, off(.05), 4.25, W - .1, .03, 0x8a8d90, 5);
    wb('paint', 0, 3.4, 7.1, .16, 3.66, 7.4, 0xd0d2d4); wb('paint', 0, 1, 0, .02, 1.12, W, 0x151515);
    wb('paint', 0, 0, -4, .25, 4.0, -3.9, 0x08080a); wb('paint', 0, 3.9, -4, .25, 4.0, 0, 0x08080a); wb('paint', 0, 0, -.1, .25, 4.0, 0, 0x08080a);
    if (north) { wb('paint', 0, 0, W + 3.9, .25, 4.0, W + 4, 0x08080a); wb('paint', 0, 3.9, W, .25, 4.0, W + 4, 0x08080a); wb('paint', 0, 0, W, .25, 4.0, W + .1, 0x08080a) } }

  // ---------------- assemble the chosen variant
  if (V.real) bayview(V.real); else { if (V.plat) platform(V.plat); if (V.hall) hall(V.hall); concourse(V.geo) }
  const G = V.geo;
  const train = V.real ? makeTrain(-1.67, V.real.stopX || 0, 4, 1, 72) : V.plat ? makeTrain(-1.8, V.plat.stopX || 0, 2, 1, 64) : { state: 'none', x: 0, speed: 0, doors: 0, rumble: 0, floorY: 0, bounds: new T.Box3(), auto: false, arrive() { return false }, depart() { return false }, update() {}, colliders() { return [] }, doorways() { return [] }, inside() { return false } };
  train.auto = !!V.trainAuto; if (V.trainAuto) train._w = 3;
  // low fog: track pit, and cold air rolling in at the foot of the street stairs
  const SB = new Batch(), steam = V.real ? V.real.steam : (V.plat && V.plat.steam ? V.plat.steam : []).concat([[G.cx1 - 12, G.cx1 + 5, 6.28, G.cz0, G.cz1], [G.cx1 - 7, G.cx1 + 6, 6.6, G.cz0, G.cz1]]);
  steam.forEach(([xa, xb, y, za, zb]) => SB.add('s', new T.PlaneGeometry(xb - xa, zb - za), new T.Matrix4().compose(v3((xa + xb) / 2, y, (za + zb) / 2), new T.Quaternion().setFromEuler(new T.Euler(-Math.PI / 2, 0, 0)), v3(1, 1, 1))));
  const steamM = new T.Mesh(SB.geo('s'), M.steam); steamM.renderOrder = 7; root.add(steamM);
  // static meshes, one per material
  const KM = { conc: M.conc, steel: M.steel, metal: M.metal, paint: M.paint, yellow: M.yellow, snow: M.snow, shutter: M.shutter, ceil: M.ceil, prop: M.prop, stain: M.stain, glow: M.glow, haze: M.haze, glass: M.glass, art: M.art };
  for (const k in B.m) { const geo = B.geo(k); if (!geo) continue; const m = new T.Mesh(geo, KM[k]); m.name = 'station-' + k; m.matrixAutoUpdate = false; m.frustumCulled = false; if (k === 'haze') m.renderOrder = 8; if (k === 'glass') m.renderOrder = 6; if (k === 'glow') rig.glowAttr = geo.attributes.color; root.add(m) }
  if (SCREENS.length) { const p = [], u = [], r = [], c = [], ix = [], m = new T.Matrix4(), v = v3(0, 0, 0);
    SCREENS.forEach(([x, y, z, yaw, w, h, uv, alive], n) => { m.compose(v3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(0, yaw, 0)), v3(w, h, 1)); const sd = R(); [[-.5, -.5, 0, 0], [.5, -.5, 1, 0], [.5, .5, 1, 1], [-.5, .5, 0, 1]].forEach(q => { v.set(q[0], q[1], 0).applyMatrix4(m); p.push(v.x, v.y, v.z); u.push(q[2], q[3]); r.push(uv[0], uv[1], uv[2], uv[3]); c.push(sd, h, alive) }); ix.push(n * 4, n * 4 + 1, n * 4 + 2, n * 4, n * 4 + 2, n * 4 + 3) });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); g.setAttribute('aR', new T.Float32BufferAttribute(r, 4)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); g.setIndex(ix); const sm = new T.Mesh(g, M.screen); sm.frustumCulled = false; root.add(sm) }
  { const n = PTS.length, p = new Float32Array(n * 3), a = new Float32Array(n * 4), b = new Float32Array(n * 3); PTS.forEach((q, i) => { p.set([q[0], q[1], q[2]], i * 3); a.set([q[3], q[4], q[5], q[6]], i * 4); b.set([q[7], q[8], q[9]], i * 3) });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('aP', new T.BufferAttribute(a, 4)); g.setAttribute('aB', new T.BufferAttribute(b, 3)); const pm = new T.Points(g, M.pts); pm.frustumCulled = false; pm.renderOrder = 9; root.add(pm) }
  let nVox = 0; for (const e of VX.values()) { if (o.addVox) o.addVox(e[0], e[1], e[2], e[3], e[4], -1); nVox++ }
  rig.update(0, 0, null);

  // ---------------- runtime
  let envs = null, envZone = -1; const one = [];
  const level = Object.assign(OUT, {
    variant, root, spawn: V.spawn, lights: REAL, train, interactables: IA, voxelCount: nVox, triangles: Math.round(B.tris()),
    bounds: V.bounds || { min: { x: -64, y: 0, z: -10 }, max: { x: 70, y: 13, z: 31 } },
    /* ---- physics contract (js/phys.js) ---- */
    colliders: COL,              // [{ min:[x,y,z], max:[x,y,z], kind, material }]; entries with dynamic:true move (doors, gate paddles, lift doors, breakable glass): read min / max every frame, skip when enabled === false, call push(px, pz, dx, dz, strength) to shove
    props: PROPS,                // [{ id, object, shape, half, mass, material, breakable, hp }] standalone meshes; phys owns object.position / quaternion
    onPropEvent: propEvent,      // (id | prop, kind, data) -> true if the prop is now broken.  kinds: impact topple upright shot break pickup drop throw scrape
    hooks: HOOK,                 // phys may set hooks.propHit = (prop, point, normal, force) to receive bullet / blast hits on props from level.hit(); unset, the level handles them itself
    propById: id => PROPMAP[id] || null,
    /* material underfoot: 'tile' | 'terrazzo' | 'metal_grate' | 'rubber' | 'concrete'.  y is the feet height (optional) */
    surfaceAt(x, z, y) { if (train.inside(x, (y == null ? train.floorY : y) + .3, z)) return 'rubber'; for (const s of SURF) if (x >= s[0] && x < s[2] && z >= s[1] && z < s[3] && (y == null || (y >= s[4] && y <= s[5]))) return s[6]; return V.surface || 'concrete' },
    ready: fontReady,            // resolves once the station lettering font is in and the sign atlas has been repainted
    voxelMaterials: [M.finish, M.conc, null, M.snow, M.metal], materials: M,
    env: { background: 0x020304, fog: [0x05070b, .011], hemisphere: [0x2c3444, 0x0b0a09, .1], exposure: 1.15, note: 'disable the moon/sun and the street while the level is active' },
    camLift,
    /* per frame. actors: the player position object first, then any other bodies ({x,y,z}, same object each frame). */
    update(dt, t, actors) { dt = Math.min(dt, .1); M.uTime.value = t; const A2 = actors ? (Array.isArray(actors) ? actors : (one[0] = actors, one)) : one.length ? (one.length = 0, one) : one;
      rig.update(dt, t, sound); train.update(dt, t); for (const u of UPD) u.update(dt, t, A2); updProps(); updDebris(dt); updSparks(dt);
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
    bakeEnv(renderer, scene) { scene = scene || o.scene; const pm = new T.PMREMGenerator(renderer), out = []; for (const p of V.probe) { const rt = new T.WebGLCubeRenderTarget(256), cc = new T.CubeCamera(.1, 120, rt); cc.position.set(p[0], p[1], p[2]); scene.add(cc); cc.update(renderer, scene); scene.remove(cc); out.push(pm.fromCubemap(rt.texture).texture); rt.dispose() } pm.dispose();
      envs = out; envZone = -1; for (const m of M.all) { m.envMap = out[0]; m.envMapIntensity = m === M.glass ? .5 : .65; m.needsUpdate = true } return out },
    setPointScale(viewportHeightPx, fovDeg) { M.pts.uniforms.uScale.value = viewportHeightPx * .5 / Math.tan((fovDeg || 70) * Math.PI / 360) },
    dispose() { o.scene.remove(root); root.traverse(q => { if (q.geometry) q.geometry.dispose() }) }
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
  /* Bayview is built by bayview() from data/research/ttc-bayview.md; `real` holds its tunable parts.  Line 4 purple from Wikipedia's TTC template (#A21A68). */
  bayview: { name: 'Bayview', line: 4, way: ['Sheppard Subway', 'West to Sheppard-Yonge'], way2: ['Sheppard Subway', 'East to Don Mills'], street: 'Bayview Ave', dest: 'DON MILLS', accent: [1.8, .16, 1.0], accentCss: '#a21a68', triCss: '#3fae49', nameBg: '#e9e9e6', nameFg: '#111',
    split: 3, tile: [.2, .2, 0, 0], tileCol: [.9, .9, .88], grout: [.42, .43, .43], wet: [.66, .3, .7, 0],
    floors: { B: ['cfloor', .4, 0, .45, .2, [3.9, 3.86, 3.78]], C: ['cfloor', .4, 0, .45, .2, [3.9, 3.86, 3.78]], joint: [.75, .75, .7, .7] },
    real: { cuts: [0, .26, .36, .7, 1], modes: ['ok', 'flick', 'buzz', 'ok'], modesN: ['ok', 'buzz', 'ok', 'dying'], modes2: ['buzz', 'dying'], emerg: [[-12, 5.5], [10.5, 5.5]], stopX: 0 },
    spawn: { x: 44.5, y: 1, z: 7.6, yaw: Math.PI / 2 }, probe: [[-10, 2.5, 5.5], [30, 7.5, 3]], trainAuto: false,
    bounds: { min: { x: -74, y: 0, z: -13 }, max: { x: 74, y: 18, z: 47 } } },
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
    bin_crash: v => { N(v * .8, 520, 1.5, .002, .35); O(v * .3, 240, .002, .4, 'triangle', 120) }, chair_clatter: v => { for (let i = 0; i < 3; i++) setTimeout(() => N(v * .5, 1200 + i * 300, 3, .001, .06), i * 80) }, table_crash: v => { N(v * .8, 330, 1, .002, .3); O(v * .3, 520, .001, .4, 'triangle', 200) }, prop_bump: v => N(v * .4, 260, 1, .002, .12, 'lowpass'), prop_rock: v => N(v * .3, 200, 1, .002, .1, 'lowpass'), prop_scrape: v => N(v * .25, 1800, 3, .02, .22, 'bandpass', 900),
    gate_open: v => { N(v * .3, 900, 2, .01, .18, 'bandpass', 1600); O(v * .12, 1320, .002, .09, 'square') }, gate_close: v => { N(v * .4, 500, 1.5, .002, .08); O(v * .15, 180, .002, .08) },
    plastic_knock: v => { N(v * .45, 700, 2.5, .001, .07); O(v * .2, 260, .001, .08, 'triangle', 150) }, wood_knock: v => { N(v * .5, 420, 2, .001, .08); O(v * .3, 170, .001, .12, 'triangle', 110) }, card_thud: v => N(v * .5, 220, .9, .002, .12, 'lowpass'),
    card_tear: v => { N(v * .6, 1500, .8, .004, .22, 'bandpass', 600); N(v * .4, 240, 1, .002, .14, 'lowpass') }, crate_break: v => { N(v * .9, 520, .8, .002, .3); for (let i = 0; i < 4; i++) setTimeout(() => N(v * .4, 700 + Math.random() * 900, 3, .001, .06), 40 + i * 55) },
    paper_flop: v => N(v * .35, 2400, .7, .01, .14, 'bandpass', 1200), bucket_slosh: v => { N(v * .5, 320, 1.2, .002, .16); N(v * .5, 1400, .6, .05, .7, 'bandpass', 500) },
    button_click: v => { O(v * .3, 1900, .001, .03, 'square'); N(v * .2, 3000, 3, .001, .02) }, elevator_ding: v => { O(v * .3, 1318, .003, .9); O(v * .2, 1046, .003, 1.1) }, elevator_door: v => N(v * .25, 500, 1.5, .25, 1.0, 'bandpass', 260), elevator_thud: v => N(v * .5, 120, .8, .003, .2, 'lowpass'), elevator_dead: v => O(v * .2, 98, .01, .5, 'sawtooth'),
    shutter_rattle: v => { for (let i = 0; i < 6; i++) setTimeout(() => N(v * .5, 900 + Math.random() * 1400, 4, .001, .07), i * 45) }, screen_zap: v => { N(v * .5, 5000, 2, .001, .15, 'highpass'); O(v * .15, 60, .001, .25, 'sawtooth') }, drip: v => O(v * .08, 1500, .001, .05, 'sine', 700),
    train_approach: v => N(v * .35, 90, .7, 2.5, 6, 'lowpass', 240), train_horn: v => { O(v * .16, 311, .05, 1.1, 'sawtooth'); O(v * .16, 370, .05, 1.1, 'sawtooth') }, train_rumble: v => { N(v * .8, 70, .6, 1.5, 7, 'lowpass', 140); O(v * .3, 42, 1, 6, 'sine') }, train_screech: v => { O(v * .09, 2900, .4, 3.2, 'sawtooth', 2100); N(v * .2, 3400, 9, .3, 3, 'bandpass', 2500) },
    train_hiss: v => N(v * .4, 5200, .6, .03, 1.4, 'highpass'), door_chime: v => { O(v * .2, 880, .004, .28); setTimeout(() => O(v * .2, 698, .004, .28), 260); setTimeout(() => O(v * .2, 587, .004, .5), 520) }, train_doors: v => { N(v * .4, 700, 1.2, .1, .9, 'bandpass', 380); setTimeout(() => N(v * .5, 150, 1, .002, .14, 'lowpass'), 1000) }, train_depart: v => { N(v * .6, 80, .7, 1.2, 8, 'lowpass', 300); O(v * .12, 190, .8, 6, 'sawtooth', 640) } };
  return function (name, pos, vol) { if (!P[name] || ctx.state !== 'running') return; let v = vol == null ? 1 : vol; if (listener && pos) { const l = listener(), d = Math.hypot(pos.x - l.x, pos.y - l.y, pos.z - l.z); v *= 1 / (1 + d * d / 90) } if (v > .01) P[name](v) } };

window.Station = Station;
})();
