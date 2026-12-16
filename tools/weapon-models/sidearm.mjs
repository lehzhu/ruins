// Sidearm: a generic full-size, hammer-fired, double-stack 9 mm service pistol
// with a steel frame and walnut grip panels. No maker's marks.
// Published envelope for the type: about 200 mm long, 140–150 mm tall, 28 mm
// slide, 34 mm across the grips, 110–120 mm barrel, 150–160 mm sight radius.
import {createModel,look,prism,loft,slab,rect,outline,mirrored,rod,barrel,turned,cross,screw,block,sphere,pitched,moved} from './kit.mjs';

export const sidearmSpec={
  file:'sidearm.glb',
  // Model-space facts another engine needs. Metres, -Z to the muzzle.
  sightLine:{rear:[0,0,0],front:[0,0,-.154]},
  muzzle:[0,-.014,-.169],
  eject:[.012,-.008,-.058],
  grip:[0,-.095,.005],
  parts:{
    Slide:{axis:[0,0,1],travel:.042},
    Magazine:{axis:[0,-.972,.235],travel:.13},
    Trigger:{hinge:[1,0,0],angle:.3},
    Hammer:{hinge:[1,0,0],angle:.85},
    SlideStop:{hinge:[1,0,0],angle:-.16},
    MagRelease:{axis:[1,0,0],travel:.0012}
  }
};

export function buildSidearm() {
  const m=createModel('Sidearm');
  const steel=look('blued',0x1c2027,0x9aa1a8,.85);
  const frameSteel=look('blued',0x21252c,0x8f969d,.8);
  const control=look('blued',0x121418,0x858c93,.7);
  const bare=look('bare',0xa3a8ad,0xd2d6da,.3);
  const dull=look('bare',0x5b6066,0xa3a8ad,.5);
  const walnut=look('checker',0xd8d2cc,0xfff4e6,.25);
  const brass=look('brass',0xc49a3c,0xe8c66a,.3);
  const copper=look('brass',0xb5683a,0xd08a5a,.2);
  const pit=look('dark',0x030405);
  const white=look('glow',0xdfffe9), amber=look('glow',0xffb53a);

  // ---- frame, dust cover, trigger guard and grip: one side profile ----
  const frame=m.node('Frame',{parent:m.root});
  const profile=outline([
    [-.031,-.0215,.002],[-.017,-.0265,.004],[.152,-.0265,.001],[.153,-.036,.004],[.108,-.0405,.003],
    [.106,-.072,.011],[.052,-.0835,.007],[.0345,-.086,.003],[.0105,-.140,.004],[-.044,-.1385,.005],
    [-.0235,-.050,.012],[-.0315,-.031,.004]
  ],0,4);
  const guard=outline([[.0405,-.0465],[.0975,-.0455],[.098,-.068],[.054,-.0765],[.0405,-.070]],.0065,4);
  frame.add(frameSteel,prism(profile,{w:.025,bevel:.0014,holes:[guard],...frameSteel}));
  // Accessory rail lugs under the dust cover.
  for(let i=0;i<3;i++) frame.add(frameSteel,slab(.118+i*.011,-.0425,.124+i*.011,-.0375,{w:.019,bevel:.0006,r:.0006,...frameSteel}));
  // Front and back strap serrations.
  for(let i=0;i<9;i++) {
    const y=-.094-i*.0048;
    frame.add(control,pitched(slab(.0318,y-.0011,.0336,y+.0011,{w:.018,bevel:.0004,r:.0003,...control}),0));
  }
  for(const s of [-1,1]) {
    // Walnut panels with cut checkering and two slotted screws each.
    frame.add(walnut,prism(outline([[.0265,-.0525],[-.0205,-.0505],[-.0375,-.1315],[.009,-.134]],.006,4),{w:.0042,x:s*.0143,bevel:.0016,bevelSegments:2,...walnut}));
    frame.add(bare,screw(.004,-.064,.0026,s,.0162,dull,pit));
    frame.add(bare,screw(-.012,-.121,.0026,s,.0162,dull,pit));
    // Trigger and hammer pins.
    frame.add(dull,cross(.0625,-.0375,.0016,{w:.0258,...dull}));
    frame.add(dull,cross(-.0115,-.0325,.0019,{w:.0258,...dull}));
  }
  // Takedown lever, left.
  frame.add(control,cross(.088,-.0325,.0031,{w:.003,x:-.0135,...control}),
    slab(.088,-.0345,.101,-.0305,{w:.0022,x:-.0142,bevel:.0006,...control}));
  // Lanyard staple under the backstrap.
  frame.add(dull,slab(-.040,-.1445,-.030,-.1375,{w:.006,bevel:.0008,r:.002,...dull}));

  const stop=m.node('SlideStop',{parent:m.root,at:[-.0138,-.0305,.058]});
  stop.add(control,prism(outline([[.030,-.0335],[.060,-.0325],[.060,-.0285],[.040,-.0285],[.036,-.0255],[.030,-.0255]],.0008),{w:.0026,x:-.0138,bevel:.0007,...control}),
    cross(.058,-.0305,.0022,{w:.0034,x:-.0138,...dull}));
  const release=m.node('MagRelease',{parent:m.root,at:[-.0135,-.0545,.031]});
  release.add(control,cross(.031,-.0545,.0036,{w:.0044,x:-.0135,seg:16,...control}));

  // ---- slide: three lofted sections so the ejection port is a real opening ----
  const slide=m.node('Slide',{parent:m.root});
  const top=-.0035, bot=-.0265, hw=.0136, ch=.0034;
  const full=mirrored([[0,top],[hw-ch,top],[hw,top-ch],[hw,bot+.0012],[hw-.0012,bot],[0,bot]]);
  // Port section: left wall and roof, right rail only.
  const ported=[[-.004,top],[-.004,-.012],[.0095,-.0165],[hw,-.0165],[hw,bot+.0012],[hw-.0012,bot],[-hw+.0012,bot],[-hw,bot+.0012],[-hw,top-ch],[-hw+ch,top]];
  slide.add(steel,loft(full,-.014,.0412,{bevel:.0012,...steel}),loft(full,.0748,.166,{bevel:.0012,...steel}),loft(ported,.040,.076,{bevel:0,...steel}));
  // Cocking serrations, both sides, raked.
  for(let i=0;i<10;i++) slide.add(control,pitched(slab(-.0105+i*.0036,-.0245,-.0091+i*.0036,-.0085,{w:.0279,bevel:.0005,r:.0003,...control}),-.14,-.0105+i*.0036,-.0165));
  // Rear sight: dovetailed notch blade, two dots. Front sight: ramped post, one dot.
  slide.add(control,
    prism(outline([[-.002,-.0035],[-.002,0,.0004],[.004,0,.0004],[.011,-.0035]],0),{w:.0052,x:.0048,bevel:.0004,...control}),
    prism(outline([[-.002,-.0035],[-.002,0,.0004],[.004,0,.0004],[.011,-.0035]],0),{w:.0052,x:-.0048,bevel:.0004,...control}),
    slab(-.002,-.0038,.011,-.0023,{w:.0148,bevel:.0004,r:.0002,...control}),
    prism(outline([[.150,-.0035],[.150,0,.0003],[.1535,0,.0003],[.161,-.0035]],0),{w:.0034,bevel:.0004,...control}));
  slide.add(white,sphere(.00095,.0048,-.0013,-.0021,white,[1,1,.35]),sphere(.00095,-.0048,-.0013,-.0021,white,[1,1,.35]));
  slide.add(amber,sphere(.00105,0,-.0013,.1499,amber,[1,1,.35]));
  // Extractor on the right, firing pin stop, safety levers on both sides.
  slide.add(dull,slab(.020,-.0125,.040,-.0098,{w:.0012,x:.0137,bevel:.0004,...dull}));
  slide.add(control,block(.006,.007,.0006,0,-.016,-.0142,control));
  for(const s of [-1,1]) slide.add(control,cross(.0035,-.0205,.0029,{w:.0026,x:s*.0143,...control}),
    pitched(slab(-.006,-.0218,.0035,-.0192,{w:.0024,x:s*.0152,bevel:.0007,r:.0009,...control}),.25,.0035,-.0205));

  // ---- barrel: static in this rig; the hood fills the port in battery ----
  const barrelNode=m.node('Barrel',{parent:m.root});
  barrelNode.add(bare,barrel(.046,.1685,.0068,.0046,{y:-.014,...bare}),
    loft(mirrored([[0,-.0037],[.0095,-.0037],[.0128,-.0068],[.0128,-.0185],[0,-.0185]]),.0416,.0744,{bevel:.0006,...bare}));
  barrelNode.add(pit,rod(.1475,.1482,.0045,{y:-.014,...pit}));
  // Recoil spring guide under the muzzle.
  barrelNode.add(dull,rod(.10,.1668,.0031,{y:-.0228,...dull}));

  // ---- hammer: ring spur, pivots on the frame ----
  const hammer=m.node('Hammer',{parent:m.root,at:[0,-.0325,-.0115]});
  hammer.add(control,prism(outline([[-.0085,-.0345],[-.0145,-.0345],[-.0165,-.020],[-.0245,-.0115,.002],[-.0235,-.0065,.002],[-.0165,-.0085],[-.0142,-.010],[-.0142,-.026],[-.0085,-.030]],.0006),
    {w:.0072,bevel:.0008,holes:[outline([[-.0178,-.0165],[-.0215,-.0122],[-.0205,-.0098],[-.0166,-.0118]],.0008,2)],...control}));

  // ---- trigger ----
  const trigger=m.node('Trigger',{parent:m.root,at:[0,-.0405,.0625]});
  trigger.add(dull,prism(outline([[.0595,-.039],[.066,-.039],[.0672,-.053,.004],[.0625,-.0685,.002],[.0595,-.0675,.001],[.0628,-.054,.004]],.0006,3),{w:.0066,bevel:.0012,...dull}));

  // ---- magazine: slanted double-stack box with a pad and a visible top round ----
  const mag=m.node('Magazine',{parent:m.root,at:[0,-.095,-.0105]});
  const slant=y=>.026+(y+.050)*(.022/.091);      // front face u at height y
  const body=[[slant(-.031),-.031],[slant(-.031)-.030,-.031],[slant(-.141)-.030,-.141],[slant(-.141),-.141]];
  mag.add(dull,prism(outline(body,.0012),{w:.0205,bevel:.0018,...look('blued',0x2a2e34,0xa9afb5,.9)}));
  mag.add(control,prism(outline([[slant(-.139)+.006,-.139],[slant(-.139)-.035,-.139],[slant(-.148)-.035,-.1485],[slant(-.148)+.007,-.1485]],.0022,3),{w:.027,bevel:.0022,bevelSegments:2,...look('moulded',0x15171a,0x3a3d42,.5)}));
  // Witness holes down the rear right side.
  for(let i=0;i<4;i++) { const y=-.066-i*.017; mag.add(pit,cross(slant(y)-.0235,y,.0014,{w:.0208,...pit})) }
  // Top round, tilted up a little for feeding.
  const round=[rod(-.0005,.0145,.0049,{y:0,chamfer:.0007,...brass})];
  const bullet=[turned([[.0145,.0045],[.019,.0044],[.0235,.0034],[.0262,.0016],[.0268,0]],{y:0,...copper})];
  for(const g of [...round,...bullet]) pitched(moved(g,0,-.0295,slant(-.0295)-.0275),-.08,slant(-.0295)-.015,-.0295);
  mag.add(brass,round); mag.add(copper,bullet);

  // ---- spent case template, hidden at runtime and cloned for ejection ----
  const casing=m.node('Casing',{parent:m.root,at:[.004,-.011,.058]});
  casing.add(brass,turned([[-.0095,0],[-.0095,.0047],[-.0085,.0049],[-.008,.0044],[-.0075,.0049],[.0095,.0049],[.0095,.0043],[.002,.0041],[.002,0]],{x:.004,y:-.011,...brass}).translate(0,0,-.058));
  return m;
}
