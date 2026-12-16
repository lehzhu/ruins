import { $,names } from './hud.js';
import { colors } from './render.js';

const swatch=i=>'#'+colors[i].toString(16).padStart(6,'0');

export function lobby(show,unlock,lock,begin,disconnect) {
  let id=0, chosen=0, socket, online=false, pinger;
  function select(i) {
    id=i;
    $('colorName').textContent=names[i].toUpperCase();
    $('colorName').style.color=swatch(i);
    [...$('colors').children].forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
  }
  names.forEach((name,i)=>{
    const b=document.createElement('button');
    b.setAttribute('aria-label',name);
    b.style.setProperty('--swatch',swatch(i));
    b.onclick=()=>select(i);
    $('colors').append(b);
  });
  select(0);

  function hangUp() {
    clearInterval(pinger);
    socket?.close(); socket=null;
  }
  $('solo').onclick=()=>{ unlock(); begin(id); lock() };
  $('coop').onclick=()=>{ online=false; show('connect') };
  $('online').onclick=()=>{ online=true; show('browse'); open({browse:true}) };
  document.querySelectorAll('.back').forEach(b=>b.onclick=()=>{
    hangUp();
    if (online && b.closest('#room')) { show('browse'); open({browse:true}) }
    else show('start');
  });
  const send=msg=>{
    if (socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify(msg));
  };
  function list(rooms) {
    if ($('error').textContent==='Connecting…') $('error').textContent='';
    $('rooms').replaceChildren(...rooms.length ? rooms.map(r=>{
      const li=document.createElement('li'), b=document.createElement('button');
      b.innerHTML='<strong></strong><span></span><small></small>';
      b.querySelector('strong').textContent=r.code;
      b.querySelector('span').replaceChildren(...r.colors.map(c=>{
        const dot=document.createElement('i');
        dot.style.background=swatch(c);
        dot.title=names[c];
        return dot;
      }));
      b.querySelector('small').textContent=r.colors.length+' / 4';
      b.setAttribute('aria-label','Join room '+r.code+', '+r.colors.length+' of 4 players');
      b.onclick=()=>enter({join:r.code});
      li.append(b);
      return li;
    }) : [Object.assign(document.createElement('li'),{className:'empty',textContent:'No open rooms yet. Host one and share the code.'})]);
  }
  function room(msg) {
    select(chosen);
    show('room');
    $('roomLabel').textContent=!online?'LOCAL CO-OP':msg.public?'ONLINE  ·  PUBLIC':'ONLINE  ·  PRIVATE';
    $('pin').textContent=msg.code;
    $('slots').replaceChildren(...msg.colors.map((c,i)=>{
      const el=document.createElement('div');
      el.style.color=swatch(c);
      el.textContent='■ '+names[c]+(i===0?'  ·  HOST':'')+(c===id?'  ·  YOU':'');
      return el;
    }));
    const host=msg.colors[0]===id;
    $('launch').disabled=!host || msg.colors.length<2;
    $('launch').textContent=!host?'Waiting for host':msg.colors.length<2?'Waiting for players':'Start story';
  }
  function open(...hello) {
    hangUp();
    const url=new URL('rooms',location.href);
    url.protocol=location.protocol==='https:'?'wss:':'ws:';
    const ws=socket=new WebSocket(url);
    $('error').textContent='Connecting…';
    $('ping').textContent='';
    unlock();
    ws.onopen=()=>{
      hello.forEach(send);
      pinger=setInterval(()=>send({ping:performance.now()}),2000);
    };
    ws.onmessage=event=>{
      if (socket!==ws) return;
      const msg=JSON.parse(event.data);
      if ('pong' in msg) {
        $('ping').textContent='PING  '+Math.round(performance.now()-msg.pong)+' MS';
      } else if (msg.rooms) {
        list(msg.rooms);
      } else if (msg.error) {
        // A rejected join leaves an online browser connected so the list keeps updating.
        if (!online) hangUp();
        $('error').textContent=msg.error;
      } else if (msg.state) {
        begin(chosen,msg.state);
      } else room(msg);
    };
    ws.onclose=()=>{
      if (socket!==ws || disconnect()) return;
      hangUp();
      show(online?'browse':'connect');
      if (online) $('rooms').replaceChildren();
      $('error').textContent=online
        ? 'Online server unavailable. Check your connection, then host or join to retry.'
        : 'Room server unavailable. Run npm start and open the host’s address.';
    };
  }
  function enter(msg) {
    chosen=id;
    const hello={color:chosen,...msg};
    if (online && socket?.readyState===WebSocket.OPEN) send(hello);
    else open(...online?[{browse:true},hello]:[hello]);
  }
  $('create').onclick=()=>enter({create:true});
  $('join').onsubmit=e=>{ e.preventDefault(); enter({join:$('code').value.toUpperCase()}) };
  $('publish').onclick=()=>enter({create:true,public:true});
  $('private').onclick=()=>enter({create:true});
  $('find').onsubmit=e=>{ e.preventDefault(); enter({join:$('findCode').value.toUpperCase()}) };
  $('launch').onclick=()=>{ send({start:true}); lock() };
  return send;
}
