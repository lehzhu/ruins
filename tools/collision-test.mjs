import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../js/story/sim.js';
import { maps } from '../js/story/map.js';

const floor = maps[0].floor;
const sprint = {forward:1, sprint:true};
function place(actor, x, z) {
  Object.assign(actor, {x,z,y:floor(x,z)});
}
function setup() {
  const game = createGame([0], () => .5);
  const p = game.state.players[0], e = game.state.enemies[0];
  place(e, p.x + 2, p.z);
  e.speed = 0;
  return {game,p,e};
}
const gap = (p,e) => Math.hypot(p.x-e.x,p.z-e.z);
const near = (v,expected) => assert.ok(Math.abs(v-expected)<1e-6, v+' ≠ '+expected);

test('Sprint stops at a live body, including a downed enemy and a larger boss', () => {
  for (const [attrs,radius] of [[{},.73],[{down:3},.56],[{boss:true,scale:1.35,special:5},.877]]) {
    const {game,p,e} = setup();
    Object.assign(e,attrs);
    game.step(.7,{0:sprint});
    near(e.x-p.x,radius);
    game.step(.1,{0:{forward:-1}});
    near(e.x-p.x,radius+.46);
  }
});

test('Defeated enemies and allies do not obstruct a survivor', () => {
  const {game,p,e} = setup();
  e.hp = 0;
  const ally = {...p,id:1,x:p.x+1};
  game.state.players.push(ally);
  const start = p.x;
  game.step(.5,{0:sprint});
  near(p.x,start+3.9);
});

test('Diagonal movement slides along the body and allows passing around it', () => {
  const {game,p,e} = setup();
  place(e,p.x+.73,p.z);
  game.step(.1,{0:{...sprint,strafe:1}});
  assert.ok(p.z>e.z+.45 && gap(p,e)>=.73-1e-7);
  game.step(.5,{0:sprint});
  assert.ok(p.x>e.x+1);
});

test('A slide into a stairwell wall cannot push through the wall or the enemy', () => {
  const {game,p,e} = setup();
  place(p,2.311,11);
  place(e,2.55,12);
  for(let i=0;i<20;i++){
    game.step(1/30,{0:{...sprint,yaw:Math.PI}});
    assert.ok(p.x>=2.31 && p.z<e.z && gap(p,e)>=.73-1e-7);
    near(p.y,floor(p.x,p.z));
  }
});

test('Running uphill stops at a zombie on a higher tread and preserves slope height', () => {
  const {game,p,e} = setup();
  place(p,5,11);
  place(e,5,13);
  game.step(.5,{0:{...sprint,yaw:Math.PI}});
  near(e.z-p.z,.73);
  near(p.y,floor(p.x,p.z));
});

test('A charging boss cannot run through an invisible co-op player', () => {
  const game = createGame([0,1]);
  const [p,other] = game.state.players, e = game.state.enemies[0];
  place(e,-10,3);
  place(p,-11,3);
  place(other,-14,3);
  Object.assign(p,{effect:'invisible',effectTime:10});
  Object.assign(e,{kind:'wrap',boss:true,scale:1.35,rush:1,special:5,yaw:-Math.PI/2});
  game.step(.1);
  near(e.x-p.x,.877);
  near(e.rush,0);
});
