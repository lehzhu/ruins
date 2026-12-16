// Static game host and authoritative, in-memory LAN rooms.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { randomInt } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import {prices,slots} from './js/story/equipment.js';
import { createGame } from './js/story/sim.js';

const mime = {'.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.json':'application/json',
  '.glb':'model/gltf-binary', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp', '.svg':'image/svg+xml',
  '.wav':'audio/wav', '.mp4':'video/mp4', '.woff2':'font/woff2', '.txt':'text/plain'};
async function serve(req,res) {
  try {
    if (req.url==='/' && process.argv.includes('--demo')) {
      return res.writeHead(302,{Location:'/?demo'}).end();
    }
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice(1) || 'index.html';
    if (!/^(?:(?:assets|data|js)\/[\w .\/-]+|[\w-]+\.html)$/.test(path) ||
        path.split('/').some(part => part.startsWith('.'))) throw Error();
    const file = await readFile(new URL(path, import.meta.url));
    if (extname(path)==='.mp4') {
      res.setHeader('Accept-Ranges','bytes');
      const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
      if (range) {
        const start=Number(range[1]), end=Math.min(Number(range[2] || file.length-1),file.length-1);
        if (start>end) return res.writeHead(416,{'Content-Range':`bytes */${file.length}`}).end();
        res.writeHead(206,{'Content-Type':'video/mp4','Content-Range':`bytes ${start}-${end}/${file.length}`,
          'Content-Length':end-start+1});
        return res.end(file.subarray(start,end+1));
      }
    }
    res.writeHead(200, {'Content-Type': mime[extname(path)] || 'application/octet-stream'});
    res.end(file);
  } catch {
    res.writeHead(404).end();
  }
}
// Millimetre precision is plenty for rendering and shrinks snapshots by a quarter before compression.
const json = message => JSON.stringify(message,(_,v) => typeof v === 'number' ? Math.round(v*1000)/1000 : v);
const send = (socket,message) => socket.send(json(message));
const reject = (socket,error) => send(socket,{error});
const broadcast = (room, message) => {
  const data = json(message);
  // Skip stale frames on slow links, but always deliver the final result.
  for (const peer of room.peers.values()) if (room.ended || peer.bufferedAmount < 128000) peer.send(data);
};
const keys = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const code = () => Array.from({length:4},()=>keys[randomInt(keys.length)]).join('');
const clamp = (n,limit) => Number.isFinite(n) ? Math.max(-limit,Math.min(n,limit)) : 0;
const sameHost = req => {
  // Behind an HTTPS proxy the page origin is https:// while the request arrives as plain HTTP.
  try { return !req.headers.origin || new URL(req.headers.origin).host === req.headers.host } catch { return false }
};

export function createHost({maxRooms = 200} = {}) {
  const server = createServer(serve);
  const sockets = new WebSocketServer({server,path:'/rooms',maxPayload:2048,perMessageDeflate:{threshold:256}});
  const rooms = new Map(), browsers = new Set();
  const listing = () => ({rooms:[...rooms.values()]
    .filter(r => r.public && !r.game && r.peers.size < 4)
    .map(r => ({code:r.code,colors:[...r.peers.keys()]}))});
  const publish = () => {
    if (!browsers.size) return;
    const data = json(listing());
    for (const socket of browsers) socket.send(data);
  };
  const lobby = room => {
    broadcast(room,{code:room.code,colors:[...room.peers.keys()],public:room.public});
    if (room.public) publish();
  };
  sockets.on('connection',(socket,req) => {
    if (!sameHost(req)) return socket.close();
    let room, id;
    socket.alive = true;
    socket.on('pong',() => socket.alive = true);
    socket.on('message', bytes => {
      let m;
      try { m = JSON.parse(bytes.toString()) } catch { return socket.close() }
      if (!m || typeof m !== 'object') return;
      if (typeof m.ping === 'number') return send(socket,{pong:m.ping});
      if (!room && m.browse) {
        browsers.add(socket);
        return send(socket,listing());
      }
      if (!room) {
        if (!Number.isInteger(m.color) || m.color < 0 || m.color > 3) return;
        let target;
        if (m.create) {
          if (rooms.size >= maxRooms) return reject(socket,'The server is full. Try again in a few minutes.');
          let key = code();
          while (rooms.has(key)) key = code();
          target = {code:key,peers:new Map(),inputs:{},public:!!m.public};
          rooms.set(key,target);
        } else target = rooms.get(typeof m.join === 'string' ? m.join.toUpperCase() : '');
        if (!target) return reject(socket,'Room not found. Check the four letters.');
        if (target.game) return reject(socket,'This run has already started.');
        if (target.peers.size === 4) return reject(socket,'This room is full.');
        if (target.peers.has(m.color)) return reject(socket,'Colour taken. Pick another jacket.');
        id = m.color;
        room = target;
        room.peers.set(id,socket);
        browsers.delete(socket);
        lobby(room);
      } else if (!room.game) {
        if (!m.start || id !== room.peers.keys().next().value || room.peers.size < 2) return;
        room.game = createGame([...room.peers.keys()]);
        broadcast(room,{state:room.game.state});
        if (room.public) publish();
      } else {
        const prev = room.inputs[id] || {};
        // Keep short clicks and key taps until the next simulation tick.
        room.inputs[id] = {
          yaw:clamp(m.yaw,1e6), pitch:clamp(m.pitch,1.5),
          forward:clamp(m.forward,1), strafe:clamp(m.strafe,1), sprint:!!m.sprint,
          fire:!!m.fire || prev.fire, reload:!!m.reload || prev.reload,
          light:!!m.light || prev.light, melee:!!m.melee || prev.melee,
          toss:!!m.toss || prev.toss, grab:!!m.grab || prev.grab, use:!!m.use || prev.use,
          equip:slots.includes(m.equip)?m.equip:prev.equip,
          buy:typeof m.buy==='string' && Object.hasOwn(prices,m.buy) ? m.buy : prev.buy,
          received:performance.now()
        };
      }
    });
    socket.on('close',() => {
      browsers.delete(socket);
      if (!room) return;
      room.peers.delete(id);
      delete room.inputs[id];
      if (!room.peers.size) {
        rooms.delete(room.code);
        if (room.public && !room.game) publish();
      } else if (!room.game) lobby(room);
      else room.game.remove(id);
    });
    socket.on('error',()=>socket.terminate());
  });
  const timer = setInterval(()=>{
    for (const room of rooms.values()) {
      if (!room.game || room.ended) continue;
      for (const [id,i] of Object.entries(room.inputs)) {
        if (performance.now()-i.received > 400) delete room.inputs[id];
      }
      room.game.step(1/30,room.inputs);
      for (const i of Object.values(room.inputs)) {
        i.equip=i.buy=undefined;
        i.toss=i.grab=i.use=false;
        i.reload = i.melee = i.light = i.fire = false;
      }
      const {state} = room.game;
      room.ended = ['lost','won'].includes(state.phase);
      broadcast(room,{state});
    }
  },1000/30).unref();
  // Internet links drop without a close frame. Evict silent peers so their rooms don't linger.
  const heartbeat = setInterval(()=>{
    for (const socket of sockets.clients) {
      if (!socket.alive) socket.terminate();
      else { socket.alive = false; socket.ping() }
    }
  },15000).unref();
  server.on('close',()=>{ clearInterval(timer); clearInterval(heartbeat) });
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8108);
  createHost().listen(port,process.env.HOST || '0.0.0.0',()=>console.log('PATH 2067  http://localhost:'+port));
}
