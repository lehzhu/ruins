// SMG: a generic 9 mm submachine gun with a stamped tubular receiver, a
// cocking tube over the barrel with a forward left-side charging handle, a
// polymer lower and handguard, a curved 32-round magazine ahead of the
// trigger guard and a retracted sliding stock. No maker's marks.
// Envelope for the type: about 490 mm with the stock retracted, 225 mm barrel,
// 340 mm sight radius, 2.5 kg.
import {createModel,look,prism,loft,slab,outline,mirrored,rod,barrel,turned,cross,block,pitched} from './kit.mjs';

export function buildSmg() {
  const m=createModel('Smg');
  const steel=look('blued',0x2a2f37,0xa1a8af,.9);
  const dark=look('blued',0x1a1d22,0x8a9198,.75);
  const bare=look('bare',0x9da2a7,0xd2d6da,.3);
  const dull=look('bare',0x565b61,0xa3a8ad,.5);
  const poly=look('polymer',0x121416,0x34383d,.6);
  const smooth=look('moulded',0x141618,0x363a3f,.6);
  const rubber=look('rubber',0x1b1c1e,0x35373a,.4);
  const magSteel=look('blued',0x30343a,0xaab0b6,.95);
  const brass=look('brass',0xc49a3c,0xe8c66a,.3);
  const pit=look('dark',0x030405);
  const red=look('glow',0xff5a3c);

  // ---- receiver: stamped shell with a rounded top ----
  const body=m.node('Receiver',{parent:m.root});
  const shell=mirrored([[0,-.012],[.011,-.0135],[.0185,-.020],[.0205,-.030],[.0205,-.061],[.018,-.066],[0,-.066]]);
  body.add(steel,loft(shell,-.045,.205,{bevel:.0015,...steel}));
  // Stamped reinforcing ribs and weld seam along the sides.
  for(const s of [-1,1]) body.add(steel,slab(-.03,-.047,.19,-.0435,{w:.0014,x:s*.0208,bevel:.0006,r:.001,...steel}),
    slab(.02,-.0335,.075,-.0305,{w:.0012,x:s*.0207,bevel:.0005,r:.001,...steel}));
  // Ejection port, right side.
  body.add(pit,slab(.088,-.0405,.142,-.0215,{w:.0006,x:.0205,bevel:0,r:.002,...pit}));
  // End cap and retracted sliding stock: two rails and a rubber butt.
  body.add(dark,rod(-.056,-.045,.0215,{y:-.039,chamfer:.002,...dark}));
  for(const s of [-1,1]) body.add(dull,rod(-.064,.13,.0036,{x:s*.0245,y:-.052,...dull}));
  body.add(rubber,prism(outline([[-.064,-.046],[-.076,-.05,.004],[-.078,-.108,.006],[-.064,-.112]],.002),{w:.036,bevel:.005,bevelSegments:2,...rubber}));
  // Rear sight: aperture ring between protective ears on a drum base.
  body.add(dark,slab(-.009,-.0135,.013,-.009,{w:.027,bevel:.001,...dark}),
    turned([[-.0025,.006],[-.0025,.0095],[.003,.0095],[.003,.006],[-.0025,.006]],{y:0,seg:24,...dark}),
    cross(.016,-.0085,.0055,{w:.026,seg:16,...dark}));
  for(const s of [-1,1]) body.add(dark,prism(outline([[-.008,-.012],[-.008,.008,.003],[.011,.008,.003],[.013,-.012]],0),{w:.0022,x:s*.0125,bevel:.0006,...dark}));
  // Cocking tube with its slot, front sight tower, hooded post.
  body.add(steel,rod(.203,.347,.0105,{y:-.0245,chamfer:.001,...steel}));
  body.add(pit,slab(.236,-.0262,.338,-.0228,{w:.0006,x:-.0104,bevel:0,r:.0015,...pit}));
  body.add(dark,slab(.334,-.037,.350,-.010,{w:.011,bevel:.001,...dark}),
    turned([[.336,.0102],[.336,.0126],[.349,.0126],[.349,.0102],[.336,.0102]],{y:0,seg:24,...dark}),
    slab(.3415,-.0105,.3445,0,{w:.0017,bevel:.0003,r:.0002,...dark}));
  body.add(red,block(.0017,.0016,.0002,0,-.0009,.3414,red));
  // Barrel with three-lug collar.
  body.add(steel,barrel(.203,.398,.0075,.0046,{y:-.050,...steel}),rod(.362,.374,.0096,{y:-.050,chamfer:.001,...steel}));
  body.add(pit,rod(.377,.3776,.0045,{y:-.050,...pit}));

  // ---- handguard: moulded polymer with grip ribs ----
  const guard=mirrored([[0,-.031],[.0135,-.031],[.021,-.039],[.0225,-.068],[.016,-.081],[0,-.0835]]);
  body.add(poly,loft(guard,.207,.332,{bevel:.002,...poly}));
  for(let i=0;i<6;i++) body.add(smooth,slab(.222+i*.018,-.074,.2275+i*.018,-.045,{w:.0462,bevel:.0012,r:.002,...smooth}));

  // ---- lower: trigger housing, magazine well, grip ----
  body.add(smooth,prism(outline([[-.046,-.064],[.118,-.064],[.118,-.09,.004],[.018,-.091],[.004,-.094],[-.04,-.092,.006]],.002),{w:.036,bevel:.003,bevelSegments:2,...smooth}));
  body.add(smooth,prism(outline([[.116,-.064],[.169,-.064],[.169,-.105,.004],[.116,-.110,.004]],.002),{w:.037,bevel:.003,bevelSegments:2,...smooth}));
  body.add(poly,prism(outline([[.010,-.088],[-.040,-.088],[-.050,-.102,.008],[-.064,-.184,.009],[-.019,-.190,.009],[.003,-.110,.006]],.003,4),{w:.033,bevel:.005,bevelSegments:3,...poly}));
  body.add(smooth,prism(outline([[.008,-.087],[.114,-.087],[.114,-.119],[.03,-.119],[.008,-.105]],.008,4),
    {w:.013,bevel:.0015,holes:[outline([[.013,-.091],[.110,-.091],[.110,-.1145],[.032,-.1145],[.013,-.103]],.006,4)],...smooth}));
  for(const s of [-1,1]) {
    body.add(dull,cross(.100,-.071,.0032,{w:.0372,...dull}),cross(-.032,-.071,.0032,{w:.0372,...dull}));
    body.add(dark,cross(.0,-.0755,.0052,{w:.003,x:s*.0188,seg:16,...dark}),
      pitched(slab(.0,-.0772,.022,-.0738,{w:.0026,x:s*.0204,bevel:.0008,r:.0012,...dark}),-.5,0,-.0755));
  }
  const release=m.node('MagRelease',{parent:m.root,at:[0,-.094,.114]});
  release.add(dark,slab(.107,-.116,.1155,-.094,{w:.02,bevel:.0015,r:.002,...dark}));

  // ---- trigger ----
  const trigger=m.node('Trigger',{parent:m.root,at:[0,-.0895,.051]});
  trigger.add(dull,prism(outline([[.0475,-.089],[.0545,-.089],[.0555,-.101,.004],[.0505,-.112,.002],[.0475,-.111,.001],[.0508,-.101,.004]],.0006,3),{w:.007,bevel:.0012,...dull}));

  // ---- bolt, seen through the port ----
  const bolt=m.node('Bolt',{parent:m.root,at:[.0203,-.031,.115]});
  bolt.add(bare,slab(.090,-.0395,.140,-.0225,{w:.0008,x:.0204,bevel:0,r:.0015,...bare}));
  bolt.add(dull,slab(.118,-.035,.124,-.027,{w:.0006,x:.0209,bevel:0,r:.001,...dull}));

  // ---- charging handle: rides the cocking tube, turns up to lock back ----
  const handle=m.node('ChargingHandle',{parent:m.root,at:[0,-.0245,.326]});
  handle.add(dull,cross(.326,-.0245,.0036,{w:.016,x:-.016,...dull}));
  handle.add(smooth,cross(.326,-.0245,.0062,{w:.016,x:-.029,seg:16,chamfer:.0015,...smooth}));

  // ---- magazine: curved steel body, side ribs, floor plate, top round ----
  const mag=m.node('Magazine',{parent:m.root,at:[0,-.165,.150]});
  const curve=(s,off)=>[.142+.030*s*s+off,-.070-.200*s];
  const front=[],back=[];
  for(let i=0;i<=8;i++){front.push(curve(i/8,.0165));back.push(curve(i/8,-.0165))}
  mag.add(magSteel,prism([...front,...back.reverse()],{w:.0235,bevel:.0018,...magSteel}));
  const rib=[],ribBack=[];
  for(let i=1;i<=7;i++){rib.push(curve(i/8,.006));ribBack.push(curve(i/8,-.006))}
  mag.add(magSteel,prism([...rib,...ribBack.reverse()],{w:.0252,bevel:.0008,...magSteel}));
  mag.add(dark,prism(outline([[curve(1,.020)[0],-.268],[curve(1,-.020)[0],-.268],[curve(1,-.021)[0]+.002,-.277],[curve(1,.021)[0]+.002,-.277]],.002),{w:.0275,bevel:.002,...dark}));
  mag.add(brass,rod(.132,.151,.0049,{y:-.0715,chamfer:.0007,...brass}));
  mag.add(look('brass',0xb5683a),turned([[.151,.0045],[.155,.0044],[.1595,.0034],[.162,.0016],[.1626,0]],{y:-.0715,...look('brass',0xb5683a,0xd08a5a,.2)}));

  const casing=m.node('Casing',{parent:m.root,at:[.012,-.031,.115]});
  casing.add(brass,turned([[-.0095,0],[-.0095,.0047],[-.0085,.0049],[-.008,.0044],[-.0075,.0049],[.0095,.0049],[.0095,.0043],[.002,.0041],[.002,0]],{x:.012,y:-.031,...brass}).translate(0,0,-.115));
  return m;
}
