// Assemble sixteen exported animation frames without changing their registration.
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { writeFileSync } from 'node:fs';

const [source,output='burst.png']=process.argv.slice(2);
if(!source) throw Error('Usage: node tools/pack-burst.mjs frame-directory [output.png]');
const frames=Array.from({length:16},(_,i)=>join(resolve(source),String(i).padStart(2,'0')+'.png'));
const sizes=execFileSync('magick',['identify','-format','%w %h %[channels]\\n',...frames],{encoding:'utf8'}).trim().split('\n');
if(sizes.length!==16) throw Error('Expected sixteen still images');
for(const [i,size] of sizes.entries()){
  if(!/^512 512 (s?rgba|graya)/i.test(size)) throw Error(frames[i]+' must be 512×512 with alpha. Found '+size);
}
const sheet=execFileSync('magick',['montage',...frames,'-tile','4x4','-background','none',
  '-geometry','512x512+0+0','PNG32:-'],{maxBuffer:32*1024*1024});
writeFileSync(output,sheet);
console.log('Saved 4 × 4 sheet to '+output);
