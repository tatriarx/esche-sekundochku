import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {resolve,extname,dirname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Game,BASE_MS} from './game.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'public');
const game=new Game({path:process.env.DB_PATH||'data/newyear.sqlite',baseMs:process.env.BASE_AT?Date.parse(process.env.BASE_AT):BASE_MS,id:process.env.GAME_ID||'newyear-2027'});
const sessions=new Map(),network=new Map();
const limit=(map,id,max,now=Date.now())=>{const key=map.get(id)||[];while(key.length&&key[0]<=now-1000)key.shift();if(key.length>=max)return false;key.push(now);map.set(id,key);return true};
setInterval(()=>{let t=Date.now()-2000;for(let map of [sessions,network])for(let [k,v]of map)if(v.at(-1)<t)map.delete(k)},10000).unref();
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.mp3':'audio/mpeg','.ogg':'audio/ogg','.wav':'audio/wav'};
function json(res,code,body){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...(code===429?{'Retry-After':'1'}:{})});res.end(JSON.stringify(body))}
const server=http.createServer(async(req,res)=>{
  let url=new URL(req.url,'http://localhost'), p=url.pathname;
  try{
    if(p==='/api/snapshot'&&req.method==='GET'){
      // Local preview does not have a CDN. Same anonymous response contract.
      return json(res,200,game.state());
    }
    if(p==='/api/state'&&req.method==='GET'){
      let sid=/sek_sid=([a-f0-9-]{36})/.exec(req.headers.cookie||'')?.[1];
      if(!sid){sid=randomUUID();res.setHeader('Set-Cookie','sek_sid='+sid+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800')}
      return json(res,200,game.state());
    }
    if(p==='/api/press'&&req.method==='POST'){
      let sid=/sek_sid=([a-f0-9-]{36})/.exec(req.headers.cookie||'')?.[1]||req.socket.remoteAddress;
      let body='';for await(const chunk of req){body+=chunk;if(body.length>2048)return json(res,413,{result:'invalid'})}
      let data;try{data=JSON.parse(body)}catch{return json(res,400,{result:'invalid'})}
      const r=game.press(data?.actionId,data?.direction,()=>limit(network,req.socket.remoteAddress,30)&&limit(sessions,sid,3));
      const {code,...output}=r;return json(res,code,output)
    }
    if(p.startsWith('/api/'))return json(res,404,{result:'not_found'});
    const file=resolve(root,'.'+(p==='/'?'/index.html':decodeURIComponent(p)));
    if(!file.startsWith(root+sep)||!types[extname(file)]){res.writeHead(404);return res.end('Not found')}
    const buf=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)],'Cache-Control':extname(file)==='.woff2'?'public, max-age=86400':'no-cache','X-Content-Type-Options':'nosniff'});res.end(buf);
  }catch(e){if(e.code==='ENOENT'){res.writeHead(404);res.end('Not found')}else{console.error(e);if(!res.headersSent)json(res,500,{result:'error'});else res.end()}}
});
server.on('error', e=>{if(e.code==='EADDRINUSE'){console.error('Port '+(process.env.PORT||3000)+' is already in use. Stop the previous server or set PORT to another available port.');game.close();process.exitCode=1}else{console.error(e);game.close();process.exitCode=1}});
server.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>console.log('Ещё секундочку! http://localhost:'+server.address().port));
for (const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>{game.close();process.exit()}));
