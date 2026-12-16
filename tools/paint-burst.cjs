// Regenerate the original game atlas with Playwright. Give an output path
// explicitly to keep a custom sheet safe.
const {chromium}=require('playwright');
const {writeFileSync}=require('node:fs');
async function build(){
  if(!process.argv[2]) throw Error('Provide an output path for the PNG');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
  try {
    const page=await browser.newPage();
    const png=await page.evaluate(paint);
    writeFileSync(process.argv[2],Buffer.from(png.split(',')[1],'base64'));
  } finally {await browser.close()}
}
build().catch(err=>{console.error(err);process.exitCode=1});

function paint(){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=2048;
  const g=canvas.getContext('2d');
  const {cos,sin,PI}=Math, ink='#1b1028',hot='#ff3574',lime='#fff8c8',gold='#ffcb23',orange='#ff5917';
  let seed;
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  function fill(color,line=0,edge=ink) {
    g.fillStyle=color;
    g.fill();
    if(line){g.strokeStyle=edge;g.lineWidth=line;g.stroke()}
  }
  function disk(x,y,r,c) {
    g.beginPath();
    g.arc(x,y,r,0,PI*2);
    fill(c);
  }
  function slash(a,start,end,w,color,stroke=0) {
    g.save();
    g.rotate(a);
    g.beginPath();
    g.moveTo(start,-w);
    g.lineTo(start*.6,w*.12);
    g.lineTo(end*.67,w*.72);
    g.lineTo(end,0);
    g.closePath();
    fill(color,stroke);
    g.restore();
  }
  function star(n,r,phase,color,stroke) {
    g.beginPath();
    for(let j=0;j<n*2;j++) {
      const a=phase+PI*j/n;
      const d=r*(j%2?.26+.13*random():.45+.55*random());
      g.lineTo(cos(a)*d,sin(a)*d);
    }
    g.closePath();
    fill(color,stroke);
  }
  function cloud(x,y,r,angle,f) {
    g.save();
    g.translate(x,y);
    g.rotate(angle);
    g.scale(r/55,r/55);
    g.beginPath();
    g.moveTo(-38,-20);
    g.bezierCurveTo(-33,-52,-6,-60,13,-44);
    g.bezierCurveTo(42,-51,59,-21,48,-8);
    g.bezierCurveTo(72,21,32,50,11,41);
    g.bezierCurveTo(-19,62,-56,43,-44,19);
    g.bezierCurveTo(-68,2,-55,-18,-38,-20);
    fill(ink,4);
    g.clip();
    disk(13,-6,49,'#522452');
    disk(21,-13,32,'#853060');
    const heat=f<6?hot:'#bd386c';
    if(f<10) {
      disk(38,12,32,heat);
      disk(37,-21,30,heat);
      disk(42,7,16,f<6?orange:'#71325a');
    }
    for(let i=-55;i<50;i+=6) for(let j=-54;j<54;j+=6)
      disk(i,j,Math.max(.4,1.7-i*.029),ink);
    g.beginPath();
    g.moveTo(-20,-32); g.quadraticCurveTo(22,-41,19,-6);
    g.bezierCurveTo(14,14,-9,15,-6,-3);
    g.bezierCurveTo(-2,8,13,8,11,-8);
    g.quadraticCurveTo(12,-27,-20,-32);
    fill(ink);
    g.restore();
  }
  for(let f=0;f<15;f++) {
    seed=1967;
    g.save();
    g.translate(256+512*(f%4),256+512*Math.floor(f/4));
    const smoke=Math.min(1,(f-1)/5), fade=Math.min(1,(15-f)/6);
    g.globalAlpha=fade;
    if(f>=2) {
      for(let i=0;i<16;i++) {
        const a=i*2.4+random()*.16;
        const d=35+smoke*(56+random()*47)+(1-fade)*32;
        cloud(d*cos(a),d*sin(a)*.86-f*2,(28+random()*39)*smoke*fade,a+.12*f,f);
      }
    }
    for(let i=0;i<72;i++) {
      const a=i*2.4+.05*random(), d=(75+random()*143)*Math.min(1,.32+f*.21);
      const c=[hot,orange,lime,gold][i%4];
      slash(a,d*(.3+.62*Math.min(1,f/9)),d,(1+random()*6)*fade,c,f<6?2:0);
    }
    if(f<11) {
      const r=[66,142,212,216,188,161,137,107,73,44,21][f];
      star(17,r,.13*f,hot,7);
      star(14,r*.88,.32*f,orange,3);
      for(let i=0;i<9;i++){
        const a=i*2.4;
        disk(r*cos(a)*.27,r*sin(a)*.27,r*(.105+random()*.19),orange);
      }
      star(14,r*.82,.22*f,gold,0);
      star(9,r*.61,.4*f,lime,0);
      disk(0,0,r*.15,lime);
      if(f<3) {
        slash(.16,4,224,8,lime);
        slash(PI+.16,4,220,8,lime);
      }
    }
    for(let i=0;i<110;i++){
      const a=i*1.75,d=(32+random()*185)*Math.min(1,.18+.18*f);
      disk(cos(a)*d,sin(a)*d,(.8+random()*2.6)*fade,i%3?gold:lime);
    }
    g.restore();
  }
  return canvas.toDataURL('image/png');
}
