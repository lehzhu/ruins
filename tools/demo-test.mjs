import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame} from '../js/story/sim.js';
import {slots,owns} from '../js/story/equipment.js';

test('demo starts at the chosen encounter without changing regular runs',()=>{
  for (const [wave,map,boss] of [[1,0,null],[5,1,'wrap'],[8,2,'toronto'],[10,3,'bowl']]) {
    const {state}=createGame([2],Math.random,wave);
    assert.equal(state.wave,wave);
    assert.equal(state.map,map);
    assert.equal(state.enemies.find(e=>e.boss)?.kind??null,boss);
    assert.ok(slots.every(key=>owns(state.players[0],key)));
  }
  const {state}=createGame([2]);
  assert.equal(state.players[0].dose,null);
  assert.deepEqual(state.players[0].pack,{});
  assert.throws(()=>createGame([0,1],Math.random,5),/solo/);
});

test('demo replenishes gear and re-arms Frenzy after its normal duration',()=>{
  const {state,step}=createGame([2],()=>.5,8);
  const p=state.players[0];
  step(.1,{2:{fire:true,toss:true}});
  assert.equal(p.shots,1);
  assert.equal(p.tosses,1);
  assert.equal(p.ammo,15);
  assert.equal(p.grenades,3);
  step(.1,{2:{use:true}});
  assert.equal(p.effect,'frenzy');
  step(21);
  assert.equal(p.effect,null);
  assert.equal(p.hp,100);
  step(.1,{2:{use:true}});
  assert.equal(p.effect,'frenzy');
});
