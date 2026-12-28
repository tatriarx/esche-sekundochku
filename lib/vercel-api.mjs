import {createHmac, randomUUID, timingSafeEqual} from 'node:crypto';
import {isIP} from 'node:net';

const DEFAULT_BASE = Date.parse('2026-12-31T21:00:00.000Z');
const GAME_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const ACTION_RE = /^[a-zA-Z0-9-]{16,80}$/;
const SID_RE = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const COOKIE = 'sek_sid';

function config(env) {
  const url = new URL(env.SUPABASE_URL || '');
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';
  const sessionSecret = env.SESSION_SECRET || '';
  const gameId = env.GAME_ID || 'newyear-2027';
  const baseMs = env.BASE_AT ? Date.parse(env.BASE_AT) : DEFAULT_BASE;
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
      || !key || !(key.startsWith('sb_secret_') || key.startsWith('eyJ'))
      || sessionSecret.length < 32 || !GAME_RE.test(gameId)
      || !Number.isSafeInteger(baseMs) || baseMs <= 0) throw new Error('incomplete server configuration');
  return {url: url.origin, key, sessionSecret, gameId, baseMs, hosted: env.VERCEL === '1'};
}

const header = (req, key) => {
  const val = req.headers?.[key];
  return Array.isArray(val) ? val[0] : (val || '');
};
const hash = (secret, label, value) => createHmac('sha256', secret).update(label+'\0'+value).digest('hex');
function verifiedSession(secret, cookie) {
  const value = cookie.split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  if (!value) return null;
  const [id,sig,...rest] = value.split('.');
  if (rest.length || !SID_RE.test(id) || !/^[0-9a-f]{64}$/.test(sig || '')) return null;
  const expected = hash(secret,'cookie',id);
  return timingSafeEqual(Buffer.from(sig,'hex'),Buffer.from(expected,'hex')) ? id : null;
}
function identity(req,res,c,forPress) {
  const old = verifiedSession(c.sessionSecret, header(req,'cookie'));
  const sessionId = old || randomUUID();
  if (!old) {
    const sig = hash(c.sessionSecret,'cookie',sessionId);
    res.setHeader('Set-Cookie', COOKIE+'='+sessionId+'.'+sig+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800'+(c.hosted ? '; Secure' : ''));
  }
  let ip = c.hosted
    ? header(req,'x-vercel-forwarded-for') || header(req,'x-forwarded-for')
    : req.socket?.remoteAddress || '';
  ip = ip.split(',')[0].trim();
  if (ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4) ip = ip.slice(7);
  if (!isIP(ip)) ip = 'unknown';
  const networkKey = hash(c.sessionSecret,'net',ip);
  // Posts without a verified cookie share the tighter session limit of that
  // network; forging/replacing cookies cannot bypass the 30/s network limit.
  const sessionKey = forPress && !old
    ? hash(c.sessionSecret,'fallback',ip)
    : hash(c.sessionSecret,'session',sessionId);
  return {networkKey,sessionKey};
}
function send(res,code,body,publicSnapshot=false) {
  res.statusCode=code;
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','no-store, max-age=0');
  // Only the cookie-free snapshot can be served by Vercel CDN; never cache errors.
  if(publicSnapshot && code===200) {
    const ttl=body.status==='live'&&body.targetMs-body.serverNowMs>60_000?2:0;
    if(ttl){res.setHeader('Cache-Control','public, max-age=0, must-revalidate');res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage='+ttl);}
  }
  if (code===429) res.setHeader('Retry-After','1');
  return res.end(JSON.stringify(body));
}
function sameOrigin(req) {
  if (header(req,'sec-fetch-site')==='cross-site') return false;
  const origin=header(req,'origin');
  if (!origin) return true;
  try {return new URL(origin).host===header(req,'host')} catch{return false}
}
async function body(req) {
  if (Number(header(req,'content-length'))>2048) return {code:413};
  if (!/^application\/json(?:\s*;|$)/i.test(header(req,'content-type'))) return {code:400};
  try {
    let v=req.body; // Vercel can supply a pre-parsed body; raw Node HTTP can stream it.
    if (v===undefined) {
      let n=0, parts=[];
      for await (const chunk of req) {
        const buf=Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        n+=buf.length; if(n>2048) return {code:413};
        parts.push(buf);
      }
      v=Buffer.concat(parts);
    }
    if(Buffer.isBuffer(v)) {
      if(v.length>2048) return {code:413};
      v=v.toString('utf8');
    }
    if(typeof v==='string') {
      if(Buffer.byteLength(v)>2048) return {code:413};
      v=JSON.parse(v);
    } else if (Buffer.byteLength(JSON.stringify(v) || '')>2048) return {code:413};
    if (!v || typeof v.actionId!=='string' || !ACTION_RE.test(v.actionId) || !['plus','minus'].includes(v.direction)) return {code:400};
    return {actionId:v.actionId,direction:v.direction};
  } catch {return {code:400}}
}
async function rpc(c,fn,params,fetcher) {
  const headers={'Content-Type':'application/json','apikey':c.key,'Accept':'application/json','User-Agent':'sek-server/1'};
  // Modern secret keys are API keys, not JWTs. Legacy service-role JWT needs
  // Authorization as well as apikey (still server-only).
  if(c.key.startsWith('eyJ')) headers.Authorization='Bearer '+c.key;
  const r=await fetcher(c.url+'/rest/v1/rpc/'+fn,{
    method:'POST',headers,body:JSON.stringify(params),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(4500)
  });
  if(!r.ok) throw new Error('database request failed ('+r.status+')');
  return r.json();
}
function validState(s) {
  return s && typeof s.gameId==='string' && ['live','finished'].includes(s.status)
    && ['serverNowMs','baseMs','targetMs','offsetSec','plusCount','minusCount','version'].every(k=>Number.isSafeInteger(s[k]))
    && (s.finishedAtMs===null || Number.isSafeInteger(s.finishedAtMs));
}

// factory supports a local HTTP entry point with a test-only RPC transport;
// production exports call the exact same handlers with global fetch + env.
export function makeHandler(kind,{env=process.env,fetcher=globalThis.fetch}={}) {
  if(!['state','snapshot','press'].includes(kind)) throw Error('unknown endpoint');
  return async function handler(req,res) {
    const expected=kind==='press'?'POST':'GET';
    if(req.method!==expected){res.setHeader('Allow',expected);return send(res,405,{result:'invalid'})}
    if(kind==='press'&&!sameOrigin(req))return send(res,403,{result:'invalid'});
    const data=kind==='press'?await body(req):null;
    if(data?.code)return send(res,data.code,{result:'invalid'});
    try {
      const c=config(env);
      const ids=kind==='snapshot'?null:identity(req,res,c,kind==='press');
      const params={p_game_id:c.gameId,p_base_ms:c.baseMs};
      if(kind!=='press') {
        const state=await rpc(c,'sek_state',params,fetcher);
        if(!validState(state))throw Error('invalid state response');
        return send(res,200,state,kind==='snapshot'&&env.STATE_CDN_CACHE!=='0');
      }
      const result=await rpc(c,'sek_press',{...params,p_action_id:data.actionId,p_direction:data.direction,
        p_network_key:ids.networkKey,p_session_key:ids.sessionKey},fetcher);
      const {code,...output}=result || {};
      if(![200,400,409,429].includes(code) || !['accepted','duplicate','conflict','finished','limited','invalid'].includes(output.result)
          || (code!==400&&!validState(output.state)))throw Error('invalid press response');
      return send(res,code,output);
    } catch {
      // Avoid leaking database credentials, cookie signatures or upstream
      // response bodies in public responses or application logs.
      console.warn('sek database unavailable: '+kind);
      return send(res,503,{result:'error'});
    }
  };
}
