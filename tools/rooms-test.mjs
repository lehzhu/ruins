import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createHost } from '../server.mjs';

test('Room admission, migration, authority and shared snapshots', { timeout:10000 }, async t=>{
  const server=createHost();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const clients=[];
  t.after(()=>{
    clients.forEach(ws=>ws.terminate());
    server.close();
  });
  const send=(ws,msg)=>ws.send(JSON.stringify(msg));
  const next=async ws=>JSON.parse((await once(ws,'message'))[0].toString());
  async function enter(msg) {
    const ws=new WebSocket('ws://127.0.0.1:'+server.address().port+'/rooms');
    clients.push(ws);
    await once(ws,'open');
    send(ws,msg);
    return [ws,await next(ws)];
  }
  const [host,{code}]=await enter({color:2,create:true});
  assert.match(code,/^[A-Z]{4}$/);
  const join=color=>enter({color,join:code});
  assert.match((await join(2))[1].error,/taken/);
  const [guest]=await join(0);
  const [second]=await join(1);
  const [third,full]=await join(3);
  assert.deepEqual(full.colors,[2,0,1,3]);
  assert.match((await join(2))[1].error,/full/);
  send(third,{start:true});
  const transfer=Promise.all([guest,second,third].map(next));
  host.close();
  for (const update of await transfer) assert.deepEqual(update.colors,[0,1,3]);
  const start=Promise.all([guest,second,third].map(next));
  send(guest,{start:true});
  const [a,b,c]=await start;
  assert.deepEqual(a.state,b.state);
  assert.deepEqual(b.state,c.state);
  assert.equal(a.state.remaining,12);
  assert.match((await join(2))[1].error,/started/);
  send(second,{light:true,fire:true,yaw:-Math.PI/2,pitch:0});
  let shared;
  do { shared=(await next(guest)).state.players.find(p=>p.id===1) } while(shared.light);
  assert.equal(shared.ammo,14);
  send(second,{toss:true,equip:'smg',use:true,yaw:-Math.PI/2});
  let snapshot;
  do {snapshot=(await next(guest)).state} while(!snapshot.grenades.length);
  const owner=snapshot.players.find(p=>p.id===1);
  assert.equal(owner.grenades,1);
  assert.equal(owner.effect,null);
  assert.equal(owner.weapon,'sidearm');
  assert.equal(snapshot.grenades.length,1);
  const charge=snapshot.grenades[0];
  do {snapshot=(await next(third)).state} while(!snapshot.bursts.length);
  assert.equal(snapshot.bursts[0].id,charge.id);
  assert.equal(snapshot.grenades.length,0);
  assert.equal(snapshot.players.find(p=>p.id===1).grenades,1);
  second.close();
  while ((await next(third)).state.players.length===3) {}
});
