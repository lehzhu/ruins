// Shotgun: a generic 12-gauge pump-action with a walnut stock and corncob
// fore-end, a 16 in cylinder-bore barrel, a full-length magazine tube and a
// brass bead. No maker's marks.
// Envelope for the type: 215 mm receiver, 25 mm barrel, 24 mm magazine tube,
// about 90 mm pump stroke, 70 mm (2 3/4 in) shells.
import {createModel,look,prism,loft,slab,outline,mirrored,rod,barrel,turned,cross,sphere,pitched} from './kit.mjs';

export function buildShotgun() {
  const m=createModel('Shotgun');
  const steel=look('blued',0x2b3038,0xa4abb2,.9);
  const dark=look('blued',0x1a1d22,0x8a9198,.75);
  const bare=look('bare',0x9da2a7,0xd2d6da,.3);
  const dull=look('bare',0x565b61,0xa3a8ad,.5);
  const walnut=look('wood',0x77706a,0xb0a89e,.3);
  const checker=look('checker',0x6e6862,0xa8a096,.25);
  const rubber=look('rubber',0x1b1c1e,0x35373a,.4);
  const brass=look('brass',0xc49a3c,0xe8c66a,.3);
  const hull=look('moulded',0xb3261c,0xd4574c,.4);
  const pit=look('dark',0x030405);

  // ---- receiver ----
  const body=m.node('Receiver',{parent:m.root});
  const shell=mirrored([[0,-.002],[.0115,-.002],[.0185,-.008],[.0205,-.019],[.0205,-.050],[.0165,-.058],[0,-.058]]);
  body.add(steel,loft(shell,0,.215,{bevel:.0018,...steel}));
  // Sighting groove along the top, ejection port right, loading port below.
  body.add(dark,slab(.004,-.0022,.211,-.0016,{w:.006,bevel:0,r:.0003,...dark}));
  body.add(pit,slab(.084,-.0345,.158,-.0135,{w:.0006,x:.0205,bevel:0,r:.003,...pit}),
    slab(.028,-.0586,.112,-.0578,{w:.024,bevel:0,r:.0002,...pit}));
  for(const s of [-1,1]) body.add(dull,cross(.058,-.043,.0028,{w:.0418,...dull}),cross(.022,-.046,.0028,{w:.0418,...dull}));
  // Trigger guard and cross-bolt safety.
  body.add(dark,prism(outline([[.004,-.056],[.088,-.056],[.086,-.085],[.022,-.090],[.004,-.074]],.009,4),
    {w:.0125,bevel:.0015,holes:[outline([[.012,-.060],[.082,-.060],[.0805,-.0805],[.024,-.085],[.012,-.072]],.007,4)],...dark}));
  body.add(dull,cross(.0125,-.0655,.0033,{w:.017,...dull}));

  // ---- barrel, bead, magazine tube and clamp ----
  body.add(steel,barrel(.205,.625,.0125,.0096,{y:-.020,seg:28,...steel}));
  body.add(pit,rod(.604,.6046,.0095,{y:-.020,...pit}));
  body.add(steel,rod(.213,.566,.0118,{y:-.046,seg:24,...steel}),rod(.566,.582,.0132,{y:-.046,chamfer:.003,seg:24,...dark}));
  body.add(dark,prism(outline([[.498,-.0605],[.498,-.006],[.512,-.006],[.512,-.0605]],.004,3),{w:.017,bevel:.002,...dark}));
  body.add(dull,cross(.505,-.033,.003,{w:.019,...dull}));
  body.add(dark,slab(.609,-.0085,.6155,-.0032,{w:.003,bevel:.0006,r:.0006,...dark}));
  body.add(brass,sphere(.0024,0,-.0022,.6122,brass));

  // ---- walnut stock with a pistol-grip wrist, and a rubber pad ----
  body.add(walnut,prism(outline([[.006,-.012],[-.04,-.03,.012],[-.238,-.07,.004],[-.240,-.165,.006],[-.105,-.1,.03],[-.062,-.072,.02],[-.03,-.098,.012],[-.008,-.094,.008],[.006,-.060]],.004,4),
    {w:.037,bevel:.009,bevelSegments:3,...walnut}));
  for(const s of [-1,1]) body.add(checker,prism(outline([[-.012,-.046],[-.046,-.04],[-.058,-.066],[-.03,-.09],[-.012,-.086]],.006,3),{w:.0025,x:s*.0182,bevel:.001,...checker}));
  body.add(rubber,prism(outline([[-.238,-.066],[-.254,-.069,.004],[-.256,-.165,.005],[-.240,-.168]],.002),{w:.038,bevel:.006,bevelSegments:2,...rubber}));

  // ---- trigger ----
  const trigger=m.node('Trigger',{parent:m.root,at:[0,-.058,.046]});
  trigger.add(dull,prism(outline([[.043,-.0575],[.050,-.0575],[.051,-.068,.004],[.0465,-.079,.002],[.0435,-.078,.001],[.0465,-.068,.004]],.0006,3),{w:.0065,bevel:.0012,...dull}));

  // ---- bolt in the ejection port and the shell lifter ----
  const bolt=m.node('Bolt',{parent:m.root,at:[.0203,-.024,.12]});
  bolt.add(bare,slab(.086,-.0335,.156,-.0145,{w:.0008,x:.0204,bevel:0,r:.002,...bare}));
  bolt.add(dull,slab(.132,-.027,.14,-.021,{w:.0006,x:.0209,bevel:0,r:.001,...dull}));
  const lifter=m.node('Lifter',{parent:m.root,at:[0,-.0575,.11]});
  lifter.add(bare,slab(.032,-.0585,.108,-.0572,{w:.0205,bevel:.0004,r:.003,...dull}));

  // ---- pump: corncob fore-end with action bars ----
  const pump=m.node('Pump',{parent:m.root});
  const fore=mirrored([[0,-.0295],[.0135,-.0295],[.0205,-.037],[.0225,-.050],[.019,-.064],[.0105,-.071],[0,-.0725]]);
  pump.add(walnut,loft(fore,.31,.478,{bevel:.004,...walnut}));
  const ring=fore.map(([x,y])=>[x*1.07,(y+.05)*1.05-.05]);
  for(let i=0;i<8;i++) pump.add(walnut,loft(ring,.3205+i*.0195,.3315+i*.0195,{bevel:.0022,...walnut}));
  for(const s of [-1,1]) pump.add(bare,slab(.17,-.0515,.315,-.0445,{w:.0016,x:s*.0126,bevel:.0004,r:.0006,...dull}));

  // ---- shell: used in the hand, on the lifter and as an ejected hull ----
  const shell12=m.node('Shell',{parent:m.root,at:[0,-.07,.07]});
  shell12.add(hull,rod(.047,.099,.0102,{y:-.07,chamfer:.0016,seg:18,...hull}));
  shell12.add(brass,turned([[.035,0],[.035,.0112],[.0365,.0112],[.037,.0104],[.0475,.0104],[.0475,0]],{y:-.07,seg:18,...brass}));
  return m;
}
