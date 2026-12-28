import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
export const BASE_MS=Date.parse('2026-12-31T21:00:00.000Z');
export class Game {
  constructor({path='data/newyear.sqlite',baseMs=BASE_MS,id='newyear-2027',clock=Date.now}={}) {
    if(path!==':memory:') mkdirSync(dirname(path),{recursive:true});
    this.db=new DatabaseSync(path);this.clock=clock;this.id=id;
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS game (id TEXT PRIMARY KEY,base INTEGER NOT NULL,plus INTEGER NOT NULL DEFAULT 0,minus INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 0,finished INTEGER); CREATE TABLE IF NOT EXISTS action (game_id TEXT NOT NULL, action_id TEXT NOT NULL, direction TEXT NOT NULL, PRIMARY KEY(game_id,action_id));');
    this.db.prepare('INSERT OR IGNORE INTO game(id,base) VALUES (?,?)').run(id,baseMs);
  }
  tx(fn){this.db.exec('BEGIN IMMEDIATE');try{let result=fn();this.db.exec('COMMIT');return result;}catch(e){this.db.exec('ROLLBACK');throw e}}
  row(){return this.db.prepare('SELECT * FROM game WHERE id=?').get(this.id)}
  target(r){return r.base+(r.plus-r.minus)*1000}
  snap(r,now){return {gameId:r.id,serverNowMs:now,baseMs:r.base,targetMs:this.target(r),offsetSec:r.plus-r.minus,plusCount:r.plus,minusCount:r.minus,version:r.version,status:r.finished===null?'live':'finished',finishedAtMs:r.finished}}
  expire(r,now){if(r.finished===null&&now>=this.target(r)){r.finished=this.target(r);r.version++;this.update(r)}return r}
  update(r){this.db.prepare('UPDATE game SET plus=?,minus=?,version=?,finished=? WHERE id=?').run(r.plus,r.minus,r.version,r.finished,r.id)}
  state(){return this.tx(()=>{let now=this.clock(),r=this.expire(this.row(),now);return this.snap(r,now)})}
  press(actionId,direction,allowed=()=>true){
    if(typeof actionId!=='string'||!/^[a-zA-Z0-9-]{16,80}$/.test(actionId)||!['plus','minus'].includes(direction)) return {code:400,result:'invalid'};
    return this.tx(()=>{
      let r=this.row(),now=this.clock();r=this.expire(r,now);
      let old=this.db.prepare('SELECT direction FROM action WHERE game_id=? AND action_id=?').get(this.id,actionId);
      if(old){return old.direction===direction?{code:200,result:'duplicate',state:this.snap(r,now)}:{code:409,result:'conflict',state:this.snap(r,now)}}
      if(r.finished!==null)return {code:200,result:'finished',state:this.snap(r,now)};
      if(!allowed())return {code:429,result:'limited',state:this.snap(r,now)};
      this.db.prepare('INSERT INTO action(game_id,action_id,direction) VALUES (?,?,?)').run(this.id,actionId,direction);
      r[direction]++;r.version++;if(now>=this.target(r)) r.finished=now;
      this.update(r);return {code:200,result:'accepted',state:this.snap(r,now)};
    })
  }
  close(){this.db.close()}
}
