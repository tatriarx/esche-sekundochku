import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {makeHandler} from './lib/vercel-api.mjs';

const schema = await readFile(new URL('./supabase/schema.sql',import.meta.url),'utf8');

test('production SQL and Vercel HTTP entry points on embedded Postgres',async(t)=>{
  const db=new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role;');
  await db.exec(schema);
  const base=Date.now()+3600_000;
  const key='sb_secret_test-not-real';
  const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_SECRET_KEY:key,SESSION_SECRET:'a'.repeat(64),GAME_ID:'test-http',BASE_AT:new Date(base).toISOString(),VERCEL:'1'};
  const network='a'.repeat(64), session='b'.repeat(64);
  const pressSQL=async(game,at,dir='plus',id=randomUUID(),n=network,s=session)=>(await db.query('select public.sek_press($1,$2,$3,$4,$5,$6) as result',[game,at,id,dir,n,s])).rows[0].result;
  const stateSQL=async(game,at)=>(await db.query('select public.sek_state($1,$2) as result',[game,at])).rows[0].result;
  await db.exec('set role service_role');
  let calls=0;
  // Simulated Supabase wire transport, executing the actual RPC functions in
  // Postgres. Test the same HTTP handlers used by Vercel, not merely helpers.
  const fetcher=async(url,opt)=>{
    assert.match(url,/^https:\/\/test\.supabase\.co\/rest\/v1\/rpc\/sek_(state|press)$/);
    assert.equal(opt.headers.apikey,key);
    assert.equal(opt.headers.Authorization,undefined); // sb_secret is not a JWT
    calls++;
    const p=JSON.parse(opt.body);
    const value=url.endsWith('sek_state')?await stateSQL(p.p_game_id,p.p_base_ms)
      :await pressSQL(p.p_game_id,p.p_base_ms,p.p_direction,p.p_action_id,p.p_network_key,p.p_session_key);
    return new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
  };
  const handlers={state:makeHandler('state',{env,fetcher}),press:makeHandler('press',{env,fetcher}),snapshot:makeHandler('snapshot',{env,fetcher})};
  const server=createServer((req,res)=>handlers[req.url.split('/')[2]](req,res));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port;
  const get=async(ip='203.0.113.1',cookie)=> {
    const r=await fetch(url+'/api/state',{headers:{'x-vercel-forwarded-for':ip,...(cookie?{cookie}:{})}});
    return {r,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]||cookie};
  };
  const click=async(cookie,dir='plus',id=randomUUID(),ip='203.0.113.1',extra={})=>{
    const r=await fetch(url+'/api/press',{method:'POST',headers:{'content-type':'application/json','x-vercel-forwarded-for':ip,...(cookie?{cookie}:{}),...extra},body:JSON.stringify({actionId:id,direction:dir})});
    return {r,body:await r.json()};
  };
  try {
    await t.test('two browser sessions share one state; signed Secure cookie; no caching/secrets',async()=>{
      const a=await get(),b=await get();
      assert.equal(a.r.status,200);assert.equal(a.body.gameId,'test-http');
      assert.equal(a.body.baseMs,base);
      assert.match(a.r.headers.get('cache-control'),/no-store/);
      assert.match(a.r.headers.get('set-cookie'),/HttpOnly; SameSite=Lax; Max-Age=604800; Secure/);
      assert.notEqual(a.cookie,b.cookie);
      assert(!JSON.stringify(a.body).includes(key));
      const p=await click(a.cookie,'plus');
      assert.equal(p.body.result,'accepted');assert.equal(p.body.state.offsetSec,1);
      const shared=await get('203.0.113.1',b.cookie);
      assert.equal(shared.body.plusCount,1);assert.equal(shared.body.targetMs,base+1000);
      assert.equal(shared.r.headers.get('set-cookie'),null);
      const id=randomUUID();
      const retry=await Promise.all([click(b.cookie,'minus',id),click(b.cookie,'minus',id)]);
      assert.deepEqual(new Set(retry.map(x=>x.body.result)),new Set(['accepted','duplicate']));
      assert.equal((await get()).body.offsetSec,0);
      const conflict=await click(b.cookie,'plus',id);
      assert.equal(conflict.r.status,409);assert.equal(conflict.body.result,'conflict');
    });
    await t.test('shared CDN snapshot has no cookies, credentials or identity and exits cache near deadline',async()=>{
      const a=await get();
      const snap=await fetch(url+'/api/snapshot',{headers:{cookie:a.cookie}});
      assert.equal(snap.status,200);
      assert.equal(snap.headers.get('set-cookie'),null);
      assert.equal(snap.headers.get('vary'),null);
      assert.equal(snap.headers.get('vercel-cdn-cache-control'),'public, s-maxage=2');
      assert.equal(snap.headers.get('cache-control'),'public, max-age=0, must-revalidate');
      const shared=await snap.json();
      assert.equal(shared.gameId,a.body.gameId);
      assert.equal(shared.version,a.body.version);
      assert.equal(shared.plusCount,a.body.plusCount);
      assert.equal(a.r.headers.get('vercel-cdn-cache-control'),null);
      const p=await click(a.cookie,'plus');
      assert.equal(p.r.headers.get('vercel-cdn-cache-control'),null);
      assert.match(p.r.headers.get('cache-control'),/no-store/);
      const closeEnv={...env,GAME_ID:'near-deadline',BASE_AT:new Date(Date.now()+40_000).toISOString()};
      handlers.snapshot=makeHandler('snapshot',{env:closeEnv,fetcher});
      const near=await fetch(url+'/api/snapshot');
      assert.match(near.headers.get('cache-control'),/no-store/);
      assert.equal(near.headers.get('vercel-cdn-cache-control'),null);
      const finishedEnv={...env,GAME_ID:'finished-snapshot',BASE_AT:new Date(Date.now()-1000).toISOString()};
      handlers.snapshot=makeHandler('snapshot',{env:finishedEnv,fetcher});
      const final=await fetch(url+'/api/snapshot');
      assert.equal((await final.json()).status,'finished');
      assert.match(final.headers.get('cache-control'),/no-store/);
      assert.equal(final.headers.get('vercel-cdn-cache-control'),null);
      assert.equal(final.headers.get('set-cookie'),null);
      handlers.snapshot=makeHandler('snapshot',{env:{...env,STATE_CDN_CACHE:'0'},fetcher});
      const disabled=await fetch(url+'/api/snapshot');
      assert.match(disabled.headers.get('cache-control'),/no-store/);
      assert.equal(disabled.headers.get('vercel-cdn-cache-control'),null);
      handlers.snapshot=makeHandler('snapshot',{env,fetcher:async()=>new Response('private failure',{status:500})});
      const failed=await fetch(url+'/api/snapshot');
      assert.equal(failed.status,503);
      assert.equal(failed.headers.get('set-cookie'),null);
      assert.equal(failed.headers.get('vercel-cdn-cache-control'),null);
      handlers.snapshot=makeHandler('snapshot',{env,fetcher});
    });
    await t.test('durable sliding limit, retry and new function instance',async()=>{
      const a=await get('203.0.113.2');
      const first=await click(a.cookie,'plus');
      assert.equal(first.body.result,'accepted');
      assert.equal((await click(a.cookie)).body.result,'accepted');
      assert.equal((await click(a.cookie)).body.result,'accepted');
      // Regenerate the function handler: limits live in DB, not in this instance.
      handlers.press=makeHandler('press',{env,fetcher});
      const limit=await click(a.cookie);
      assert.equal(limit.r.status,429);assert.equal(limit.r.headers.get('retry-after'),'1');
      assert.equal(limit.body.result,'limited');
      await delay(1050);
      assert.equal((await click(a.cookie)).body.result,'accepted');
    });
    await t.test('network limit across many independent signed sessions',async()=>{
      // One SQL transaction with fast statements so all clicks fall within one second.
      for(let i=0;i<30;i++){
        const s=i.toString(16).padStart(64,'0');
        const x=await pressSQL('network-limit',base,'plus',randomUUID(),network,s);
        assert.equal(x.result,'accepted');
      }
      const blocked=await pressSQL('network-limit',base,'plus',randomUUID(),network,'c'.repeat(64));
      assert.equal(blocked.code,429);
      assert.equal(blocked.state.plusCount,30);
    });
    await t.test('bad methods, origin, JSON and IDs are rejected before reaching RPC',async()=>{
      const before=calls;
      let r=await fetch(url+'/api/state',{method:'POST'});assert.equal(r.status,405);
      const malicious=await click(null,'plus',randomUUID(),'203.0.113.1',{origin:'https://another-site.example'});
      assert.equal(malicious.r.status,403);
      assert.equal((await click(null,'bad')).r.status,400);
      assert.equal((await click(null,'plus','short')).r.status,400);
      r=await fetch(url+'/api/press',{method:'POST',headers:{'content-type':'application/json'},body:'{'});assert.equal(r.status,400);
      r=await fetch(url+'/api/press',{method:'POST',headers:{'content-type':'application/json'},body:'x'.repeat(2100)});assert.equal(r.status,413);
      assert.equal(calls,before);
    });
    await t.test('late plus cannot revive; preserved action ID and forced crossing',async()=>{
      const elapsed=Date.now()-200;
      const expired=await pressSQL('already-expired',elapsed);
      assert.equal(expired.result,'finished');assert.equal(expired.state.finishedAtMs,elapsed);
      assert.equal(expired.state.version,1);assert.equal(expired.state.plusCount,0);
      assert.equal((await stateSQL('already-expired',Date.now()+1000_000)).baseMs,elapsed); // env change never resets
      const soon=Date.now()+700,id=randomUUID();
      const crossed=await pressSQL('crossed',soon,'minus',id);
      assert.equal(crossed.result,'accepted');assert.equal(crossed.state.status,'finished');
      assert.equal(crossed.state.finishedAtMs,crossed.state.serverNowMs);
      assert.equal(crossed.state.minusCount,1);
      assert.equal((await pressSQL('crossed',soon,'minus',id)).result,'duplicate');
      assert.equal((await pressSQL('crossed',soon)).result,'finished');
    });
    await t.test('virtual 32 December remains live after original time, then archives once',async()=>{
      const deadline=Date.now()+700;
      let x=await pressSQL('virtual-date',deadline);
      assert.equal(x.result,'accepted');assert.equal(x.state.targetMs,deadline+1000);
      await delay(800);
      x=await stateSQL('virtual-date',deadline);
      assert.equal(x.status,'live');assert(x.serverNowMs>=deadline);
      await delay(Math.max(0,x.targetMs-Date.now())+120);
      x=await stateSQL('virtual-date',deadline);
      assert.equal(x.status,'finished');assert.equal(x.finishedAtMs,deadline+1000);
      const old=x.version;
      x=await stateSQL('virtual-date',deadline);
      assert.equal(x.version,old);
    });
    await t.test('public anon/authenticated cannot mutate or read; service role only RPC',async()=>{
      await assert.rejects(db.query('select * from sek_private.game'),/permission denied/);
      await db.exec('reset role; set role anon');
      await assert.rejects(stateSQL('bad-anon',base),/permission denied/);
      await assert.rejects(pressSQL('bad-anon',base),/permission denied/);
      await db.exec('reset role; set role authenticated');
      await assert.rejects(pressSQL('bad-auth',base),/permission denied/);
      await db.exec('reset role');
      // Applying migrations again preserves existing data and accepted IDs.
      await db.exec(schema);
      await db.exec('set role service_role');
      assert((await stateSQL('test-http',base)).plusCount>0);
    });
    await t.test('database failure is sanitized, no false increment',async()=>{
      handlers.state=makeHandler('state',{env,fetcher:async()=>new Response('secret upstream detail',{status:500})});
      const r=await get();assert.equal(r.r.status,503);assert.deepEqual(r.body,{result:'error'});
    });
  } finally {
    server.close();await once(server,'close');await db.close();
  }
});
