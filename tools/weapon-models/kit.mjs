// Shared modelling kit for the PATH 2067 weapon GLBs. Runs in Node with the
// vendored three.js r128. No DOM: textures are computed as pixel arrays and
// encoded as PNG, and the GLB is written by hand.
//
// Authoring space (metres): u = distance towards the muzzle, y = up, x = right.
// Model space: -Z is the muzzle direction, so z = -u. The origin of every gun
// is the top centre of the rear sight, so the sight line is the -Z axis.
import {readFileSync} from 'node:fs';
import {deflateSync,crc32} from 'node:zlib';
import vm from 'node:vm';

const vendor=new URL('../../js/vendor/three-r128/',import.meta.url);
if(!globalThis.THREE) {
  vm.runInThisContext(readFileSync(new URL('three.min.js',vendor),'utf8'));
  vm.runInThisContext(readFileSync(new URL('BufferGeometryUtils.js',vendor),'utf8'));
}
export const T=globalThis.THREE;
const merge=gs=>T.BufferGeometryUtils.mergeBufferGeometries(gs.map(g=>g.index?g.toNonIndexed():g));

// ---------- colour ----------
export const lin=hex=>{const c=new T.Color(hex).convertSRGBToLinear();return [c.r,c.g,c.b]};
const hash3=(x,y,z)=>{const s=Math.sin(x*127.1+y*311.7+z*74.7)*43758.5453;return s-Math.floor(s)};
function patch(x,y,z,f) {
  // Smooth value noise so wear comes in patches, not per-vertex speckle.
  x*=f;y*=f;z*=f;
  const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z);
  const a=x-i,b=y-j,c=z-k, s=t=>t*t*(3-2*t), u=s(a),v=s(b),w=s(c);
  let n=0;
  for(let d=0;d<8;d++){
    const dx=d&1,dy=d>>1&1,dz=d>>2;
    n+=hash3(i+dx,j+dy,k+dz)*(dx?u:1-u)*(dy?v:1-v)*(dz?w:1-w);
  }
  return n;
}

// ---------- finishing: wear, crease-aware normals, box-projected UVs ----------
// `edge` marks faces that belong to a bevel. Those take the bare-metal colour.
function finish(g,{color,wear=color,amount=0,edge=()=>false,crease=38,uv=16,vary=.1,grainAlong='z'}) {
  g=g.index?g.toNonIndexed():g;
  const p=g.attributes.position, n=p.count;
  const faceN=new Float32Array(n), normals=new Float32Array(n*3), colors=new Uint16Array(n*4), uvs=new Float32Array(n*2);
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),fn=new T.Vector3();
  const faces=[], byPos=new Map();
  for(let i=0;i<n;i+=3){
    a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2);
    fn.copy(b).sub(a).cross(c.clone().sub(a));
    const area=fn.length();
    if(area) fn.divideScalar(area);
    faces.push({n:fn.clone(),area,bevel:edge(fn)});
    for(let k=0;k<3;k++){
      const v=k===0?a:k===1?b:c;
      const key=Math.round(v.x*2e5)+','+Math.round(v.y*2e5)+','+Math.round(v.z*2e5);
      if(!byPos.has(key)) byPos.set(key,[]);
      byPos.get(key).push(i/3);
    }
  }
  const cosC=Math.cos(crease*Math.PI/180), sum=new T.Vector3(), v=new T.Vector3();
  for(let i=0;i<n;i++){
    const f=faces[Math.floor(i/3)];
    v.fromBufferAttribute(p,i);
    const key=Math.round(v.x*2e5)+','+Math.round(v.y*2e5)+','+Math.round(v.z*2e5);
    sum.set(0,0,0);
    let bevelNear=f.bevel;
    for(const j of byPos.get(key)) {
      const o=faces[j];
      if(o.bevel) bevelNear=true;
      if(o.n.dot(f.n)>=cosC) sum.addScaledVector(o.n,o.area);
    }
    if(!sum.lengthSq()) sum.copy(f.n);
    sum.normalize().toArray(normals,i*3);
    const tone=1+vary*(patch(v.x,v.y,v.z,90)-.5)*2;
    let k=0;
    if(amount && bevelNear) k=amount*Math.min(1,.25+1.5*patch(v.x+3,v.y,v.z,55))*(f.bevel?1:.55);
    else if(amount) k=amount*.5*Math.max(0,patch(v.x,v.y+7,v.z,38)-.62)*2.6;
    for(let ch=0;ch<3;ch++) colors[i*4+ch]=Math.max(0,Math.min(65535,Math.round(65535*(color[ch]*(1-k)+wear[ch]*k)*tone)));
    colors[i*4+3]=65535;
    const ax=Math.abs(f.n.x),ay=Math.abs(f.n.y),az=Math.abs(f.n.z);
    // Keep z (the long axis of most parts) on U so wood grain runs along the gun.
    if(az>ax && az>ay) { uvs[i*2]=v.x*uv; uvs[i*2+1]=v.y*uv }
    else if(ax>=ay) { uvs[i*2]=v.z*uv; uvs[i*2+1]=v.y*uv }
    else { uvs[i*2]=v.z*uv; uvs[i*2+1]=v.x*uv }
  }
  // Linear vertex colours, 16 bits per channel so dark blued steel does not band.
  const out=new T.BufferGeometry();
  out.setAttribute('position',p.clone());
  out.setAttribute('normal',new T.BufferAttribute(normals,3));
  out.setAttribute('uv',new T.BufferAttribute(uvs,2));
  out.setAttribute('color',new T.BufferAttribute(colors,4,true));
  return out;
}

// ---------- profiles ----------
// Round selected corners of a closed [u,y,r?] outline with short arcs.
export function outline(points,radius=0,steps=3) {
  const out=[], n=points.length;
  for(let i=0;i<n;i++){
    const [x,y,r=radius]=points[i], p=points[(i+n-1)%n], q=points[(i+1)%n];
    const ax=p[0]-x,ay=p[1]-y,bx=q[0]-x,by=q[1]-y, la=Math.hypot(ax,ay),lb=Math.hypot(bx,by);
    const d=Math.min(r,la*.45,lb*.45);
    if(d<=1e-5){out.push([x,y]);continue}
    const s=[x+ax/la*d,y+ay/la*d], e=[x+bx/lb*d,y+by/lb*d];
    for(let k=0;k<=steps;k++){
      const t=k/steps, m=1-t;
      out.push([m*m*s[0]+2*m*t*x+t*t*e[0], m*m*s[1]+2*m*t*y+t*t*e[1]]);
    }
  }
  return out;
}
export const rect=(u0,y0,u1,y1,r=0)=>outline([[u0,y0],[u1,y0],[u1,y1],[u0,y1]],r);
function densify(points,max=.009) {
  const out=[];
  points.forEach((p,i)=>{
    const q=points[(i+1)%points.length], n=Math.max(1,Math.ceil(Math.hypot(q[0]-p[0],q[1]-p[1])/max));
    for(let k=0;k<n;k++) out.push([p[0]+(q[0]-p[0])*k/n,p[1]+(q[1]-p[1])*k/n]);
  });
  return out;
}
function area(points){let s=0;points.forEach((p,i)=>{const q=points[(i+1)%points.length];s+=p[0]*q[1]-q[0]*p[1]});return s/2}

// ---------- primitives ----------
// Extrude a side profile across the gun's width with a real machined bevel.
export function prism(points,o={}) {
  const {w=.02,x=0,bevel=.0007,holes=[],look={}}=o;
  let pts=densify(points);
  if(area(pts)<0) pts.reverse();
  const shape=new T.Shape(pts.map(p=>new T.Vector2(p[0],p[1])));
  for(const h of holes){
    let hp=densify(h);
    if(area(hp)>0) hp.reverse();
    shape.holes.push(new T.Path(hp.map(p=>new T.Vector2(p[0],p[1]))));
  }
  const bt=Math.min(bevel,w*.45);
  const g=new T.ExtrudeGeometry(shape,{depth:w-2*bt,bevelEnabled:bt>0,bevelThickness:bt,bevelSize:bt,bevelOffset:-bt,bevelSegments:o.bevelSegments||1,curveSegments:1});
  g.translate(0,0,bt-w/2);
  g.rotateY(Math.PI/2);
  g.translate(x,0,0);
  if(o.rz) g.rotateZ(o.rz);
  return finish(g,{edge:n=>{const k=Math.abs(n.x);return k>.12&&k<.985},...look});
}
// Extrude a cross-section [x,y] along the bore from u0 to u1. Long edges come
// from chamfers in the section, the end faces get the bevel.
export function loft(section,u0,u1,o={}) {
  const {bevel=.0007,look={}}=o;
  let pts=densify(section,o.max??.006);
  if(area(pts)<0) pts.reverse();
  const shape=new T.Shape(pts.map(p=>new T.Vector2(p[0],p[1])));
  for(const h of o.holes||[]){
    let hp=densify(h,.004);
    if(area(hp)>0) hp.reverse();
    shape.holes.push(new T.Path(hp.map(p=>new T.Vector2(p[0],p[1]))));
  }
  const L=u1-u0, bt=Math.min(bevel,L*.45);
  const g=new T.ExtrudeGeometry(shape,{depth:L-2*bt,bevelEnabled:bt>0,bevelThickness:bt,bevelSize:bt,bevelOffset:-bt,bevelSegments:1,curveSegments:1});
  g.translate(0,0,bt-u1);
  return finish(g,{edge:n=>{const k=Math.abs(n.z);return (k>.12&&k<.985)||(Math.abs(n.x)>.3&&Math.abs(n.y)>.3)},...look});
}
// Mirror-symmetric section helper: give the right half from top centre to bottom centre.
export const mirrored=half=>[...half,...half.slice().reverse().map(([x,y])=>[-x,y])].filter((p,i,a)=>{const q=a[(i+1)%a.length];return Math.hypot(p[0]-q[0],p[1]-q[1])>1e-6});
export const slab=(u0,y0,u1,y1,o={})=>prism(rect(u0,y0,u1,y1,o.r??.0008),o);
// Solid of revolution about the bore axis. Points are [u,radius].
export function turned(points,o={}) {
  const {y=0,x=0,seg=24,look={}}=o;
  const g=new T.LatheGeometry(points.map(p=>new T.Vector2(Math.max(p[1],1e-5),p[0])),seg);
  g.rotateX(-Math.PI/2);
  // Lathe winding depends on point order. Make faces point away from solid.
  const p=g.attributes.position, idx=g.index.array, a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  let outward=0;
  for(let i=0;i<Math.min(idx.length,300);i+=3){
    a.fromBufferAttribute(p,idx[i]);b.fromBufferAttribute(p,idx[i+1]);c.fromBufferAttribute(p,idx[i+2]);
    const nrm=b.clone().sub(a).cross(c.clone().sub(a));
    outward+=nrm.x*(a.x+b.x+c.x)+nrm.y*(a.y+b.y+c.y);
  }
  const increasing=points[points.length-1][0]>points[0][0];
  // A profile that runs out along u and back along the bore is a closed solid.
  if(outward<0 !== !!o.inside) for(let i=0;i<idx.length;i+=3){const t=idx[i];idx[i]=idx[i+2];idx[i+2]=t}
  g.translate(x,y,0);
  void increasing;
  return finish(g,{crease:o.crease??50,edge:()=>false,...look});
}
export const rod=(u0,u1,r,o={})=>turned([[u0,0],[u0,r-(o.chamfer??.0005)],[u0+(o.chamfer??.0005),r],[u1-(o.chamfer??.0005),r],[u1,r-(o.chamfer??.0005)],[u1,0]],o);
// A tube with a visible bore, for muzzles.
export const barrel=(u0,u1,r,bore,o={})=>turned([[u0,0],[u0,r],[u1-.0006,r],[u1,r-.0006],[u1,bore],[u1-.02,bore*.96],[u1-.02,0]],o);
// Cylinder across the width (pins, screws, drums). Axis along x.
export function cross(u,y,r,o={}) {
  const {w=.004,x=0,seg=14,look={}}=o;
  const c=Math.min(o.chamfer??r*.18,w*.4);
  const pts=[[0,-w/2],[r-c,-w/2],[r,-w/2+c],[r,w/2-c],[r-c,w/2],[0,w/2]].map(([rr,h])=>new T.Vector2(Math.max(rr,1e-5),h));
  const g=new T.LatheGeometry(pts,seg);
  g.rotateZ(-Math.PI/2);
  g.translate(x,y,-u);
  const out=finish(g,{crease:40,...look});
  flipIfInward(out,new T.Vector3(x,y,-u));
  return out;
}
function flipIfInward(g,centre) {
  const p=g.attributes.position,n=g.attributes.normal, a=new T.Vector3(),m=new T.Vector3();
  let s=0;
  for(let i=0;i<p.count;i++){a.fromBufferAttribute(p,i).sub(centre);m.fromBufferAttribute(n,i);s+=a.dot(m)}
  if(s>=0) return;
  for(let i=0;i<p.count;i+=3){
    for(const attr of Object.values(g.attributes)){
      const k=attr.itemSize, arr=attr.array;
      for(let j=0;j<k;j++){const t=arr[i*k+j];arr[i*k+j]=arr[(i+2)*k+j];arr[(i+2)*k+j]=t}
    }
  }
  for(let i=0;i<n.array.length;i++) n.array[i]*=-1;
}
// A slotted screw head or a plain pin on one side of the gun (side = -1 left, 1 right).
const L=spec=>spec.look||spec;
export function screw(u,y,r,side,xface,look,slotLook) {
  const parts=[cross(u,y,r,{w:.0016,x:side*(xface+.0004),look:L(look)})];
  if(slotLook) parts.push(finishBox(.0006,r*.34,r*1.7,side*(xface+.00125),y,-u,slotLook,(u*977+y*313)%3));
  return merge(parts);
}
function finishBox(w,h,l,x,y,z,look,roll=0) {
  const g=new T.BoxGeometry(w,h,l);
  g.rotateX(roll);
  g.translate(x,y,z);
  return finish(g,L(look));
}
export const block=(w,h,l,x,y,u,look,roll=0)=>finishBox(w,h,l,x,y,-u,look,roll);
export function sphere(r,x,y,u,look,scale=[1,1,1]) {
  const g=new T.SphereGeometry(r,18,12);
  g.scale(...scale);g.translate(x,y,-u);
  return finish(g,{crease:60,...L(look)});
}
export function transform(g,m){ g.applyMatrix4(m); return g }
export function moved(g,x,y,u){ g.translate(x,y,-u); return g }
// Rotate a finished part about the x axis through (u,y). Positive tilts the
// forward end down.
export function pitched(g,angle,u=0,y=0){
  g.translate(0,-y,u); g.rotateX(angle); g.translate(0,y,-u);
  return g;
}

// ---------- textures ----------
function fbm(size,seed,from=4,to=size,gain=n=>1) {
  const h=new Float32Array(size*size);
  let s=seed;
  for(let n=from;n<=to;n*=2){
    const f=Float32Array.from({length:n*n},()=>((s=s*48271%2147483647)/2147483647)-.5);
    const at=(u,v)=>f[u%n+(v%n)*n], k=gain(n);
    for(let i=0;i<h.length;i++){
      const x=(i%size)*n/size,y=Math.floor(i/size)*n/size,u=Math.floor(x),v=Math.floor(y);
      const sx=x-u,sy=y-v;
      h[i]+=k*((at(u,v)*(1-sx)+at(u+1,v)*sx)*(1-sy)+(at(u,v+1)*(1-sx)+at(u+1,v+1)*sx)*sy);
    }
  }
  return h;
}
function normalMap(h,size,strength) {
  const px=new Uint8Array(size*size*3);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++){
    const at=(a,b)=>h[(a+size)%size+((b+size)%size)*size];
    const dx=(at(x+1,y)-at(x-1,y))*strength, dy=(at(x,y+1)-at(x,y-1))*strength;
    const l=Math.hypot(dx,dy,1), i=(x+y*size)*3;
    // glTF normal maps are +Y up; image rows run downwards.
    px[i]=Math.round(127.5-127.5*dx/l); px[i+1]=Math.round(127.5+127.5*dy/l); px[i+2]=Math.round(127.5+127.5/l);
  }
  return px;
}
function rgb(size,fn){
  const px=new Uint8Array(size*size*3);
  for(let i=0;i<size*size;i++){
    const c=fn(i%size,Math.floor(i/size),i);
    for(let k=0;k<3;k++) px[i*3+k]=Math.max(0,Math.min(255,Math.round(c[k]*255)));
  }
  return px;
}
function png(px,size) {
  const raw=Buffer.alloc((size*3+1)*size);
  for(let y=0;y<size;y++) Buffer.from(px.buffer,y*size*3,size*3).copy(raw,y*(size*3+1)+1);
  const chunk=(type,data)=>{
    const len=Buffer.alloc(4);len.writeUInt32BE(data.length);
    const body=Buffer.concat([Buffer.from(type),data]), crc=Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body)>>>0);
    return Buffer.concat([len,body,crc]);
  };
  const head=Buffer.alloc(13);
  head.writeUInt32BE(size,0);head.writeUInt32BE(size,4);head[8]=8;head[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}
function scratches(size,seed,count,len) {
  const h=new Float32Array(size*size);
  let s=seed;
  const r=()=>(s=s*48271%2147483647)/2147483647;
  for(let i=0;i<count;i++){
    let x=r()*size,y=r()*size;
    const a=(r()-.5)*.7+(r()<.2?1.4:0), l=len*(.3+r()), d=.3+r()*.7;
    for(let k=0;k<l;k++){
      h[(Math.floor(x)+size)%size+((Math.floor(y)+size)%size)*size]=d;
      x+=Math.cos(a);y+=Math.sin(a);
    }
  }
  return h;
}
const S=256;
const cache=new Map();
// Each entry returns {color?,normal,orm} as PNG buffers. ORM follows glTF:
// R occlusion, G roughness, B metalness.
const textures={
  steel(){ // blued steel: fine tooling marks, handling scratches, a few pits
    const fine=fbm(S,11,32,S,n=>n>=64?1:.4), mott=fbm(S,5,4,32), sc=scratches(S,91,70,46);
    const h=fine.map((v,i)=>v*.5-sc[i]*.8);
    return {
      color:rgb(S,(x,y,i)=>{const m=.86+mott[i]*.38+sc[i]*.5;return [m,m,m*1.02]}),
      normal:normalMap(h,S,1.6),
      orm:rgb(S,(x,y,i)=>[1,.46+mott[i]*.35+fine[i]*.2-sc[i]*.22,1])
    };
  },
  bare(){ // brushed bare steel for barrels, bolts and worn internals
    const fine=fbm(S,23,64,S), sc=scratches(S,17,130,90), streak=new Float32Array(S*S);
    let s=7;
    for(let y=0;y<S;y++){const v=((s=s*48271%2147483647)/2147483647)-.5;for(let x=0;x<S;x++) streak[x+y*S]=v}
    return {
      color:rgb(S,(x,y,i)=>{const m=.9+streak[i]*.16+sc[i]*.1;return [m,m,m]}),
      normal:normalMap(streak.map((v,i)=>v*.5+fine[i]*.3-sc[i]*.4),S,1.2),
      orm:rgb(S,(x,y,i)=>[1,.3+streak[i]*.2+fine[i]*.15,1])
    };
  },
  polymer(){ // moulded polymer with a pebble stipple
    const h=new Float32Array(S*S), mott=fbm(S,3,8,64);
    let s=41;
    const r=()=>(s=s*48271%2147483647)/2147483647;
    for(let i=0;i<1500;i++){
      const cx=r()*S,cy=r()*S,rad=2.1+r()*1.9;
      for(let y=-5;y<=5;y++) for(let x=-5;x<=5;x++){
        const d=Math.hypot(x,y)/rad;
        if(d<1){const j=(Math.floor(cx+x)+S)%S+((Math.floor(cy+y)+S)%S)*S;h[j]=Math.max(h[j],Math.sqrt(1-d*d))}
      }
    }
    return {
      color:rgb(S,(x,y,i)=>{const m=.84+mott[i]*.3+h[i]*.14;return [m,m,m]}),
      normal:normalMap(h,S,3.2),
      orm:rgb(S,(x,y,i)=>[1-.25*(1-h[i]),.62+mott[i]*.2-h[i]*.14,0])
    };
  },
  smooth(){ // matte moulded polymer without stipple, light sanding marks
    const fine=fbm(S,57,32,S), mott=fbm(S,9,4,32);
    return {
      color:rgb(S,(x,y,i)=>{const m=.88+mott[i]*.26;return [m,m,m]}),
      normal:normalMap(fine,S,.9),
      orm:rgb(S,(x,y,i)=>[1,.58+mott[i]*.25+fine[i]*.12,0])
    };
  },
  wood(){ // oiled walnut, grain along U
    const warp=fbm(S,13,4,16), fine=fbm(S,29,64,S), pores=scratches(S,77,260,14);
    const ring=(x,y,i)=>.5+.5*Math.sin((y/S*9+warp[i]*3.4+.35*Math.sin(x/S*Math.PI*2))*Math.PI*2);
    return {
      color:rgb(S,(x,y,i)=>{
        const g=ring(x,y,i)**1.6, d=1-pores[i]*.35+fine[i]*.25;
        return [(.33+.4*g)*d,(.17+.2*g)*d,(.075+.075*g)*d];
      }),
      normal:normalMap(fine.map((v,i)=>v*.5-pores[i]*.7+ring(i%S,Math.floor(i/S),i)*.25),S,1.5),
      orm:rgb(S,(x,y,i)=>[1,.42+.2*ring(x,y,i)+pores[i]*.25,0])
    };
  },
  checker(){ // cut checkering for grip panels and the fore-end: pointed diamonds
    const n=16, wood=textures.wood();
    const h=Float32Array.from({length:S*S},(_,i)=>{
      const x=i%S,y=Math.floor(i/S), a=((x+y)*n/S)%1, b=((x-y+S)*n/S)%1;
      return Math.min(1-Math.abs(a*2-1),1-Math.abs(b*2-1));
    });
    return {
      color:rgb(S,(x,y,i)=>[0,1,2].map(k=>wood.color[i*3+k]/255*(.55+.6*h[i]))),
      normal:normalMap(h,S,5),
      orm:rgb(S,(x,y,i)=>[.55+.45*h[i],.6-.15*h[i],0])
    };
  },
  ribbed(){ // rubber with fine ribs across the grip
    const fine=fbm(S,61,64,S);
    const h=Float32Array.from({length:S*S},(_,i)=>{const x=(i%S)*12/S%1;return Math.sin(x*Math.PI)**.6+fine[i]*.15});
    return {
      color:rgb(S,(x,y,i)=>{const m=.7+.3*h[i];return [m,m,m]}),
      normal:normalMap(h,S,4),
      orm:rgb(S,(x,y,i)=>[.6+.4*h[i],.78-.1*h[i],0])
    };
  },
  brass(){
    const fine=fbm(S,83,32,S), sc=scratches(S,31,40,30);
    return {
      normal:normalMap(fine.map((v,i)=>v*.4-sc[i]*.5),S,1),
      orm:rgb(S,(x,y,i)=>[1,.3+fine[i]*.25+sc[i]*.2,1])
    };
  },
  leather(){ // wrapped handle cord / leather
    const fine=fbm(S,19,16,S,n=>n>=64?1:.5);
    const h=Float32Array.from({length:S*S},(_,i)=>{
      const x=i%S,y=Math.floor(i/S), a=((x+y*.5)*10/S)%1;
      return Math.sin(a*Math.PI)**.5*.8+fine[i]*.4;
    });
    return {
      color:rgb(S,(x,y,i)=>{const m=.62+.45*h[i];return [m,m,m]}),
      normal:normalMap(h,S,3.4),
      orm:rgb(S,(x,y,i)=>[.5+.5*h[i],.72+fine[i]*.2,0])
    };
  }
};
const texture=name=>{
  if(!cache.has(name)){
    const t=textures[name](), out={};
    for(const k in t) out[k]=png(t[k],S);
    cache.set(name,out);
  }
  return cache.get(name);
};

// ---------- materials ----------
// uv = tiles per metre. Colours are multiplied by the vertex colours.
export const materials={
  blued:{tex:'steel',metal:1,rough:1,uv:15,normal:.8},
  bare:{tex:'bare',metal:1,rough:1,uv:22,normal:.6},
  polymer:{tex:'polymer',metal:0,rough:1,uv:30,normal:1},
  moulded:{tex:'smooth',metal:0,rough:1,uv:14,normal:.6},
  wood:{tex:'wood',metal:0,rough:1,uv:9,normal:.7},
  checker:{tex:'checker',metal:0,rough:1,uv:36,normal:1},
  rubber:{tex:'ribbed',metal:0,rough:1,uv:34,normal:1},
  brass:{tex:'brass',metal:1,rough:1,uv:30,normal:.5},
  leather:{tex:'leather',metal:0,rough:1,uv:40,normal:1},
  dark:{metal:0,rough:.9,uv:1},
  glow:{metal:0,rough:.6,uv:1,emissive:[1,1,1]}
};
// A `look` binds a material to a base colour and its edge wear.
export const look=(material,color,wear,amount=0,extra={})=>({material,look:{color:lin(color),wear:lin(wear??color),amount,uv:materials[material].uv,...extra}});

// ---------- scene graph + GLB ----------
export function createModel(name) {
  const nodes=[];
  function node(name,{parent=null,at=[0,0,0],rotation}={}) {
    // `at` is [x,y,u] in authoring space. Geometry added to the node is given
    // in gun space and moved into the node's frame here, so pivots stay exact.
    const n={name,parent,position:[at[0],at[1],-at[2]],rotation,parts:new Map(),origin:[at[0],at[1],-at[2]]};
    if(parent){ n.origin=[parent.origin[0]+n.position[0],parent.origin[1]+n.position[1],parent.origin[2]+n.position[2]] }
    n.add=(spec,...geoms)=>{
      for(const g of geoms.flat()) {
        g.translate(-n.origin[0],-n.origin[1],-n.origin[2]);
        if(!n.parts.has(spec.material)) n.parts.set(spec.material,[]);
        n.parts.get(spec.material).push(g);
      }
      return n;
    };
    nodes.push(n);
    return n;
  }
  const root=node(name);
  return {root,node,nodes,name};
}

export function writeGLB(model,extras={}) {
  const json={asset:{version:'2.0',generator:'PATH 2067 tools/build-weapons.mjs'},scene:0,scenes:[{nodes:[0]}],
    nodes:[],meshes:[],materials:[],textures:[],images:[],samplers:[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}],
    accessors:[],bufferViews:[],buffers:[{}],extras};
  const chunks=[]; let offset=0;
  function view(buf,target) {
    const pad=(4-buf.length%4)%4;
    json.bufferViews.push({buffer:0,byteOffset:offset,byteLength:buf.length,...(target?{target}:{})});
    chunks.push(buf,Buffer.alloc(pad));
    offset+=buf.length+pad;
    return json.bufferViews.length-1;
  }
  const matIndex=new Map(), texIndex=new Map();
  function tex(buf) {
    if(!texIndex.has(buf)) {
      json.images.push({mimeType:'image/png',bufferView:view(buf)});
      json.textures.push({sampler:0,source:json.images.length-1});
      texIndex.set(buf,json.textures.length-1);
    }
    return {index:texIndex.get(buf)};
  }
  function material(name) {
    if(matIndex.has(name)) return matIndex.get(name);
    const m=materials[name], t=m.tex&&texture(m.tex);
    const out={name,pbrMetallicRoughness:{baseColorFactor:[1,1,1,1],metallicFactor:m.metal,roughnessFactor:m.rough},extras:{uvPerMetre:m.uv}};
    if(t?.color) out.pbrMetallicRoughness.baseColorTexture=tex(t.color);
    if(t?.orm) { out.pbrMetallicRoughness.metallicRoughnessTexture=tex(t.orm); out.occlusionTexture=tex(t.orm) }
    if(t?.normal) out.normalTexture={...tex(t.normal),scale:m.normal};
    if(m.emissive) out.emissiveFactor=m.emissive;
    json.materials.push(out);
    matIndex.set(name,json.materials.length-1);
    return json.materials.length-1;
  }
  const accessor=(array,type,componentType,target,extra={})=>{
    json.accessors.push({bufferView:view(Buffer.from(array.buffer,array.byteOffset,array.byteLength),target),componentType,count:array.length/{SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[type],type,...extra});
    return json.accessors.length-1;
  };
  let triangles=0;
  model.nodes.forEach((n,i)=>{
    const out={name:n.name};
    if(n.position.some(v=>v)) out.translation=n.position;
    if(n.rotation) out.rotation=n.rotation;
    const kids=model.nodes.map((c,j)=>c.parent===n?j:-1).filter(j=>j>=0);
    if(kids.length) out.children=kids;
    if(n.parts.size) {
      const primitives=[];
      for(const [name,geoms] of n.parts) {
        const g=T.BufferGeometryUtils.mergeVertices(merge(geoms),1e-6);
        g.computeBoundingBox();
        const b=g.boundingBox, idx=g.index.array;
        triangles+=idx.length/3;
        primitives.push({material:material(name),indices:accessor(g.attributes.position.count>65535?new Uint32Array(idx):new Uint16Array(idx),'SCALAR',g.attributes.position.count>65535?5125:5123,34963),
          attributes:{
            POSITION:accessor(g.attributes.position.array,'VEC3',5126,34962,{min:b.min.toArray(),max:b.max.toArray()}),
            NORMAL:accessor(g.attributes.normal.array,'VEC3',5126,34962),
            TEXCOORD_0:accessor(g.attributes.uv.array,'VEC2',5126,34962),
            COLOR_0:accessor(g.attributes.color.array,'VEC4',5123,34962,{normalized:true})
          }});
      }
      json.meshes.push({name:n.name,primitives});
      out.mesh=json.meshes.length-1;
    }
    json.nodes.push(out);
  });
  const bin=Buffer.concat(chunks);
  json.buffers[0].byteLength=bin.length;
  let text=Buffer.from(JSON.stringify(json));
  text=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,32)]);
  const head=Buffer.alloc(12), jh=Buffer.alloc(8), bh=Buffer.alloc(8);
  head.writeUInt32LE(0x46546C67,0);head.writeUInt32LE(2,4);head.writeUInt32LE(28+text.length+bin.length,8);
  jh.writeUInt32LE(text.length,0);jh.writeUInt32LE(0x4E4F534A,4);
  bh.writeUInt32LE(bin.length,0);bh.writeUInt32LE(0x004E4942,4);
  return {glb:Buffer.concat([head,jh,text,bh,bin]),triangles,nodes:model.nodes.map(n=>n.name)};
}
export {merge};
