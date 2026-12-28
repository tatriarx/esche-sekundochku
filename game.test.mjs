import test from 'node:test';
import assert from 'node:assert/strict';
import {Game,BASE_MS} from './game.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
let i=0;const id=()=>String(++i).padStart(16,'0');
function fixture(t=BASE_MS-10000,path=':memory:'){let now=t;const g=new Game({path,clock:()=>now});return{g,set:x=>now=x}}
test('shared counts and idempotence',()=>{let {g}=fixture();const action=id();assert.equal(g.press(action,'plus').state.targetMs,BASE_MS+1000);assert.equal(g.press(action,'plus').result,'duplicate');assert.equal(g.press(action,'minus').code,409);assert.equal(g.press(id(),'minus').state.offsetSec,0);assert.equal(g.state().plusCount,1);g.close()});
test('minus crosses zero: finishes exactly at accepted click',()=>{let {g,set}=fixture();set(BASE_MS-500);let s=g.press(id(),'minus').state;assert.equal(s.finishedAtMs,BASE_MS-500);assert.equal(s.status,'finished');assert.equal(g.press(id(),'plus').result,'finished');g.close()});
test('no revival at deadline and initial archive',()=>{let {g,set}=fixture();set(BASE_MS);assert.equal(g.press(id(),'plus').result,'finished');assert.equal(g.state().finishedAtMs,BASE_MS);set(BASE_MS+10000);assert.equal(g.state().finishedAtMs,BASE_MS);g.close()});
test('32 December survives archive',()=>{let {g,set}=fixture();g.press(id(),'plus');set(BASE_MS);assert.equal(g.state().status,'live');set(BASE_MS+1000);assert.equal(g.state().finishedAtMs,BASE_MS+1000);g.close()});
test('duplicate remains duplicate after final',()=>{let {g,set}=fixture();const action=id();g.press(action,'plus');set(BASE_MS+2000);assert.equal(g.press(action,'plus').result,'duplicate');assert.equal(g.state().plusCount,1);g.close()});
test('reopen same database retains vote and original target',()=>{let dir=mkdtempSync(join(tmpdir(),'sek-test-'));let path=join(dir,'db.sqlite');let {g}=fixture(BASE_MS-30000,path);g.press(id(),'plus');g.close();let h=fixture(BASE_MS-20000,path).g;assert.equal(h.state().offsetSec,1);h.close();rmSync(dir,{recursive:true,force:true})});
test('invalid input and rate limit cannot change state',()=>{let {g}=fixture();assert.equal(g.press('a','plus').code,400);assert.equal(g.press(id(),'plus',()=>false).code,429);assert.equal(g.state().offsetSec,0);g.close()});
