import { $,names } from './hud.js';
import { colors } from './render.js';

const swatch=i=>'#'+colors[i].toString(16).padStart(6,'0');

export function lobby(show,unlock,lock,begin,disconnect) {
  let id=0, socket;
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

  $('solo').onclick=()=>{ unlock(); begin(id); lock() };
  $('coop').onclick=()=>show('connect');
  document.querySelectorAll('.back').forEach(b=>b.onclick=()=>{
    socket?.close(); socket=null;
    show('start');
  });
  const send=msg=>{
    if (socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify(msg));
  };
  function connect(join) {
    socket?.close();
    const chosen=id;
    const url=new URL('rooms',location.href);
    url.protocol=location.protocol==='https:'?'wss:':'ws:';
    const ws=socket=new WebSocket(url);
    $('error').textContent='Connecting…';
    unlock();
    ws.onopen=()=>ws.send(JSON.stringify({color:chosen,create:!join,join}));
    ws.onmessage=event=>{
      if (socket!==ws) return;
      const msg=JSON.parse(event.data);
      if (msg.error) {
        socket=null;
        ws.close();
        $('error').textContent=msg.error;
      } else if (msg.state) {
        begin(chosen,msg.state);
      } else {
        select(chosen);
        show('room');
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
    };
    ws.onclose=()=>{
      if (socket!==ws || disconnect()) return;
      socket=null;
      show('connect');
      $('error').textContent='Room server unavailable. Run npm start and open the host’s address.';
    };
  }
  $('create').onclick=()=>connect('');
  $('join').onsubmit=e=>{ e.preventDefault(); connect($('code').value.toUpperCase()) };
  $('launch').onclick=()=>{ send({start:true}); lock() };
  return send;
}
