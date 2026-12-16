// Grenade: a generic spherical fragmentation grenade with a fuze, safety
// lever and pull ring. Origin at the centre of the body, fuze towards +Y.
import {createModel,look,turned,prism,outline,T,lin} from './kit.mjs';

export function buildGrenade() {
  const m=createModel('Grenade');
  const paint=look('moulded',0x3b4a2f,0x8a9198,.7);
  const steel=look('bare',0x6b7076,0xb3b8bd,.5);
  const band=look('moulded',0xc9a227,0xd9bd5e,.3);
  const body=m.node('Body',{parent:m.root});
  // Authoring space has u forward; build along u and stand it up.
  const up=g=>g.rotateX(Math.PI/2);
  const pts=[];
  for(let i=0;i<=14;i++){const a=Math.PI*i/14;pts.push([-.032*Math.cos(a),.031*Math.sin(a)])}
  body.add(paint,up(turned(pts,{seg:24,crease:80,...paint})));
  body.add(band,up(turned([[.0235,.0212],[.0235,.0222],[.0275,.0175],[.0275,.0165]],{seg:24,...band})));
  body.add(steel,up(turned([[.029,0],[.029,.0105],[.036,.0105],[.037,.0085],[.052,.0085],[.053,.007],[.053,0]],{seg:16,...steel})));
  const spoon=m.node('Spoon',{parent:m.root,at:[0,.05,0]});
  spoon.add(steel,up(prism(outline([[.054,-.0005],[.054,.0125],[.046,.0135],[.02,.031],[-.006,.0345],[-.007,.0325],[.019,.029],[.045,.0115],[.045,-.0005]],.0008,2),{w:.012,bevel:.0006,...steel})));
  const pin=m.node('Pin',{parent:m.root,at:[.012,.045,0]});
  const ringG=new T.TorusGeometry(.011,.0011,6,18);
  ringG.rotateY(Math.PI/2); ringG.translate(.014,.045,.011);
  const c=lin(0x9aa0a6), col=new Uint16Array(ringG.attributes.position.count*4);
  for(let i=0;i<col.length;i+=4){col[i]=c[0]*65535;col[i+1]=c[1]*65535;col[i+2]=c[2]*65535;col[i+3]=65535}
  ringG.setAttribute('color',new T.BufferAttribute(col,4,true));
  pin.add(steel,ringG.toNonIndexed());
  return m;
}
