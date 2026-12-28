const $=id=>document.getElementById(id);
let sfxOn=true,musicOn=true,started=false;
try{sfxOn=localStorage.getItem('sek-sfx')!=='off';musicOn=localStorage.getItem('sek-music')!=='off'}catch{}
const music=new Audio('/assets/winter-loop.mp3');
music.id='winterMusic';music.loop=true;music.preload='none';music.volume=.21;music.hidden=true;document.body.appendChild(music);
const pools={};
for(const direction of ['plus','minus']){
  pools[direction]=[0,1,2].map((i)=>{const a=new Audio('/assets/'+direction+'.mp3');a.preload='auto';a.volume=direction==='plus'?.67:.72;a.id='sfx-'+direction+'-'+i;a.hidden=true;document.body.appendChild(a);return a});
}
const indices={plus:0,minus:0};
function persist(){try{localStorage.setItem('sek-sfx',sfxOn?'on':'off');localStorage.setItem('sek-music',musicOn?'on':'off')}catch{}}
function refresh(){const on=sfxOn||musicOn;const btn=$('soundButton');btn.setAttribute('aria-pressed',String(on));const label=on?'Выключить звуки и музыку':'Включить звуки и музыку';btn.setAttribute('aria-label',label);btn.title=label;if(!musicOn||document.hidden)music.pause();if(!sfxOn)for(const pool of Object.values(pools))for(const a of pool)a.pause()}
function tryMusic(){if(!started||!musicOn||document.hidden||!music.paused)return;music.play().catch(()=>{/* user can retry with a gesture */})}
export function configureAudio(){refresh();$('soundButton').addEventListener('click',()=>{const on=!(sfxOn||musicOn);sfxOn=musicOn=on;started=true;persist();refresh();tryMusic()});document.addEventListener('visibilitychange',()=>{if(document.hidden)music.pause();else tryMusic()})}
export function playTap(direction){started=true;if(sfxOn){const wave=pools[direction][indices[direction]++%3];try{wave.currentTime=0}catch{}wave.play().catch(()=>{})}tryMusic()}
