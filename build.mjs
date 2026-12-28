import {cpSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
const configured=process.env.PUBLIC_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://'+process.env.VERCEL_PROJECT_PRODUCTION_URL : process.env.VERCEL_URL ? 'https://'+process.env.VERCEL_URL : '');
let origin='';
if(configured){const url=new URL(configured);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new Error('PUBLIC_URL must be an HTTPS origin');origin=url.origin}
rmSync('dist',{recursive:true,force:true});cpSync('public','dist',{recursive:true});
if(origin){const p='dist/index.html';let html=readFileSync(p,'utf8');html=html.replaceAll('content="/assets/og.png"','content="'+origin+'/assets/og.png"').replace('property="og:url" content="/"','property="og:url" content="'+origin+'/"');writeFileSync(p,html)}
console.log('Static site built'+(origin?' with production preview URL':' (relative preview URLs)'));
