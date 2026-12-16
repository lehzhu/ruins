import { $ } from './hud.js';

// Start time, still index, transmission. The recording goes quiet for the reveal.
const cues=[
  [0,0,''],
  [4.6,1,'First the streetcars stopped. Tonight, the lights went out.'],
  [9.6,2,'City Hall told us to shelter in the PATH.'],
  [12.4,2,'Then they sealed the exits.'],
  [14.6,3,'The Shawarma Virus hit at noon.'],
  [17.2,3,'By one, the lunch crowd had turned.'],
  [20,4,''],
  [23.1,5,'I used to ride the train with those two.'],
  [26,6,''],
  [28.5,7,''],
  [32.77,8,'Get through Bloor-Yonge. Keep going to Union.'],
  [35.9,8,'The last outbreak is at Eaton Centre.'],
  [38.77,9,''],
  [40.97,10,'Survive ten rounds. Clear the outbreak.'],
  [44.9,10,'']
];

export function playOpening(done) {
  const film=$('film'), video=film.querySelector('video');
  let time=0, cue, waiting=0, closed=false;
  function stills() {
    if (closed || video.hidden) return;
    video.hidden=true;
    video.pause();
    film.classList.add('stills');
    cue=null;
  }
  function play() {
    if (!video.hidden) video.play().catch(error=>{
      if (error.name!=='AbortError') stills();
    });
  }
  function skip() {
    if (closed) return;
    closed=true;
    removeEventListener('focus',play);
    removeEventListener('blur',pause);
    video.onerror=null;
    video.removeAttribute('src');
    video.load();
    done();
  }
  function pause() { video.pause() }
  addEventListener('blur',pause);
  addEventListener('focus',play);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) stills();
  else {
    video.onerror=stills;
    video.src='assets/story/opening.mp4';
    play();
  }
  function update(dt) {
    if (video.hidden) {
      if (document.hasFocus()) time+=dt;
      if (time>=45.47) return skip();
    } else {
      if (video.ended) return skip();
      // Follow the media clock, not the frame rate or time spent buffering.
      waiting=!video.paused && video.currentTime===time ? waiting+dt : 0;
      time=video.currentTime;
      if (waiting>5) stills();
    }
    const next=cues.findLast(([start])=>start<=time);
    if (cue===next) return;
    cue=next;
    $('transmission').textContent=cue[2];
    if (video.hidden) film.style.backgroundPositionY=cue[1]*10+'%';
  }
  return {skip,update};
}
