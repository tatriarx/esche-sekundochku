import {configureAudio,playTap} from './audio.js';
import {configureShare} from './share.js';
const $=id=>document.getElementById(id);
let state=null,anchor=0,startCounts=0,first=true,busy=false,polling=false,connected=false,lastDirection=null,zeroRequest=0,pollTimer,clockMs=0,lastFresh=0,forceFresh=false;
const nf=new Intl.NumberFormat('ru-RU'), datefmt=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const pad=n=>String(n).padStart(2,'0');
const sparkPath='M15 2l1.179 3.064c.282.734.423 1.1.642 1.409a3 3 0 0 0 .706.706c.309.22.675.36 1.409.642L22 9l-3.064 1.179c-.734.282-1.1.423-1.409.642a3 3 0 0 0-.706.706c-.22.309-.36.675-.642 1.409L15 16l-1.179-3.064c-.282-.734-.423-1.1-.642-1.409a3 3 0 0 0-.706-.706c-.309-.22-.675-.36-1.409-.642L8 9l3.064-1.179c.734-.282 1.1-.423 1.409-.642a3 3 0 0 0 .706-.706c.22-.309.36-.675.642-1.409L15 2Z';
function vectorSpark(){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','7 1 16 16');svg.setAttribute('aria-hidden','true');const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',sparkPath);path.setAttribute('fill','currentColor');svg.appendChild(path);return svg}
function write(id,value){const el=$(id),next=String(value);if(el.textContent!==next)el.textContent=next}
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
function configureMotion(){const update=()=>document.body.classList.toggle('background-still',reduced.matches);update();reduced.addEventListener('change',update)}
let reactionTimer, pulseTimer;
const pendulums=new Map();
function setDigit(id,n){const el=$(id),next=pad(n);if(el.textContent===next)return;el.textContent=next;if(!reduced.matches){el.classList.remove('tick');void el.offsetWidth;el.classList.add('tick')}}
// A rigid damped pendulum hinged at the top. Repeated taps add angular impulse
// instead of restarting an animation or stretching glass.
function swing(direction){
 const ornament=$(direction).querySelector('.ornament');if(!ornament||reduced.matches)return;
 let state=pendulums.get(direction);if(!state){state={angle:0,velocity:0,frame:0,last:0};pendulums.set(direction,state)}
 state.velocity=Math.max(-105,Math.min(105,state.velocity+(direction==='plus'?65:-65)));
 if(state.frame)return;
 const step=now=>{if(reduced.matches){state.angle=state.velocity=state.frame=state.last=0;ornament.style.transform='';return}
  const dt=state.last?Math.min((now-state.last)/1000,.025):1/60;state.last=now;
  state.velocity+=(-105*state.angle-4.8*state.velocity)*dt;state.angle+=state.velocity*dt;
  if(Math.abs(state.angle)>9){state.angle=Math.sign(state.angle)*9;state.velocity*=.54}
  ornament.style.transform='rotate('+state.angle.toFixed(3)+'deg)';
  if(Math.abs(state.angle)<.045&&Math.abs(state.velocity)<.24){state.angle=state.velocity=state.frame=state.last=0;ornament.style.transform='';return}
  state.frame=requestAnimationFrame(step);
 };
 state.frame=requestAnimationFrame(step);
}
function animateSignal(direction,local){
 const timer=document.querySelector('.timer-wrapper');
 timer.classList.remove('reaction-plus','reaction-minus');void timer.offsetWidth;timer.classList.add('reaction-'+direction);clearTimeout(reactionTimer);reactionTimer=setTimeout(()=>timer.classList.remove('reaction-plus','reaction-minus'),650);
 if(!local)return;
 const p=$('pulse');p.className='pulse '+direction;p.textContent=(direction==='plus'?'+':'−')+'1 с';void p.offsetWidth;p.classList.add('show');clearTimeout(pulseTimer);pulseTimer=setTimeout(()=>p.classList.remove('show'),900);
 if(reduced.matches)return;
 const particles=$('particles');particles.replaceChildren();
 for(let i=0;i<13;i++){const e=document.createElement('i'),a=i/13*Math.PI*2+Math.random()*.4,dist=72+Math.random()*65;if(i%3!==2)e.appendChild(vectorSpark());else e.classList.add('dot-particle');e.style.setProperty('--dx',Math.cos(a)*dist+'px');e.style.setProperty('--dy',Math.sin(a)*dist*.64+'px');e.style.setProperty('--angle',Math.round(Math.random()*150-75)+'deg');e.style.setProperty('--size',(12+Math.random()*17)+'px');e.style.setProperty('--color',direction==='plus'?(i%2?'#e1ffc5':'#b8f79c'):(i%2?'#ffe4a0':'#ffb3a5'));particles.appendChild(e);e.addEventListener('animationend',()=>e.remove(),{once:true})}
}
// Transitions.dev Number pop-in: animate only the characters that change in
// vote counters. Restore plain text after each animation for measurement and AT.
const countAnimations=new WeakMap();
function writeVote(id,value){
 const el=$(id),next=String(value),prev=el.dataset.value??el.textContent;
 if(prev===next)return;
 el.dataset.value=next;clearTimeout(countAnimations.get(el));
 if(reduced.matches||prev.length!==next.length){el.textContent=next;el.classList.remove('t-digit-group','is-animating');el.removeAttribute('aria-label');return}
 el.replaceChildren();el.classList.add('t-digit-group','is-animating');el.setAttribute('aria-label',next);
 for(let i=0;i<next.length;i++){
  const fresh=document.createElement('span');fresh.className='t-digit';fresh.textContent=next[i];fresh.setAttribute('aria-hidden','true');
  if(prev[i]===next[i]){fresh.dataset.same='';el.append(fresh);continue}
  const slot=document.createElement('span');slot.className='t-digit-slot';const old=document.createElement('span');old.className='t-digit-old';old.textContent=prev[i];old.setAttribute('aria-hidden','true');slot.append(old,fresh);el.append(slot)
 }
 countAnimations.set(el,setTimeout(()=>{el.textContent=next;el.classList.remove('t-digit-group','is-animating');el.removeAttribute('aria-label')},350))
}
function countUnit(n){let a=n%10,b=n%100;return a===1&&b!==11?'нажатие':a>=2&&a<=4&&(b<12||b>14)?'нажатия':'нажатий'}
function duration(n){n=Math.abs(n);let d=Math.floor(n/86400),h=Math.floor(n%86400/3600),m=Math.floor(n%3600/60),s=n%60;return [[d,'д'],[h,'ч'],[m,'мин'],[s,'с']].filter(([x])=>x>0).map(([x,u])=>nf.format(x)+' '+u).join(' ')||'0 с'}
function formatTarget(ms){return datefmt.format(new Date(ms))+' МСК'}
function serverNow(){return state?clockMs+performance.now()-anchor:0}
function status(on){connected=on;document.body.dataset.connection=on?'online':'offline'}
function accept(s,fresh=true){if(!s||!Number.isFinite(s.version))return;if(state&&(s.version<state.version||(s.version===state.version&&s.serverNowMs<state.serverNowMs)))return;const old=state;state=s;const now=performance.now();if(fresh||!old){clockMs=s.serverNowMs;anchor=now;lastFresh=now;}else if(s.serverNowMs>serverNow()){clockMs=s.serverNowMs;anchor=now;}if(old&&!busy&&s.offsetSec!==old.offsetSec&&s.status==='live')animateSignal(s.offsetSec>old.offsetSec?'plus':'minus',false);if(first){startCounts=s.plusCount+s.minusCount;first=false}render()}
function render(){
 if(!state)return;
 let now=serverNow(),remaining=state.status==='finished'?0:Math.max(0,Math.ceil((state.targetMs-now)/1000));
 for(const [id,n] of Object.entries({days:Math.floor(remaining/86400),hours:Math.floor(remaining%86400/3600),minutes:Math.floor(remaining%3600/60),seconds:remaining%60})) setDigit(id,n);
 let ended=state.status==='finished',after=now>=state.baseMs&&!ended&&remaining>0;
 write('calendarText',ended?(state.finishedAtMs>state.baseMs?'Мы застали 32 декабря!':'2027 наступил'):after?'Сегодня '+(32+Math.floor((now-state.baseMs)/86400000))+' декабря':'Один Новый год на весь интернет');
 let offset=state.offsetSec;
 $('balanceWrap').dataset.tone=offset>0?'plus':offset<0?'minus':'neutral';
 write('balance',remaining===0&&state.status==='live'?'Проверяем, не добавил ли кто секунду…':offset>0?'Продлили год на '+duration(offset):offset<0?'Новый год на '+duration(offset)+' раньше':'Новый год по расписанию');
 write('target',formatTarget(state.targetMs));
 write('mobileHeadline',after?'Сегодня '+(32+Math.floor((now-state.baseMs)/86400000))+' декабря':remaining===0&&!ended?'Проверяем, не добавил ли кто секунду…':offset===0?'Новый год будет по расписанию':offset>0?'Продлили год на '+duration(offset):'Новый год на '+duration(offset)+' раньше');
 write('mobileDate',formatTarget(state.targetMs));
 write('desktopStatus',offset===0?'Новый год будет по расписанию '+formatTarget(state.targetMs): (offset>0?'Продлили год на '+duration(offset):'Новый год на '+duration(offset)+' раньше')+' · '+formatTarget(state.targetMs));
 for(const direction of ['plus','minus']){const n=state[direction+'Count'];writeVote(direction+'Count',n>=10000?new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1}).format(n):nf.format(n));write(direction+'Unit',countUnit(n));const num=$(direction+'Count');num.title=nf.format(n)+' '+countUnit(n);$(direction).setAttribute('aria-label',(direction==='plus'?'Я ещё не всё успел, добавить одну секунду':'Да хватит уже, отнять одну секунду')+'. Всего '+nf.format(n)+' '+countUnit(n))}
 let diff=state.plusCount+state.minusCount-startCounts;
 write('activity',ended?'Вот чем всё закончилось.':'Нажатий с твоего прихода: '+nf.format(diff));
 $('actions').hidden=ended;$('finished').hidden=!ended;document.body.classList.toggle('is-finished',ended);
 for(const direction of ['plus','minus']){const el=$(direction);el.disabled=ended||!connected||remaining===0;el.setAttribute('aria-busy',String(busy));el.setAttribute('aria-disabled',String(el.disabled||busy));}
 if(ended){write('finalText','Наш 2027-й наступил '+formatTarget(state.finishedAtMs)+'. '+(offset===0?'Всё по расписанию.':offset>0?'Продлили 2026-й на '+duration(offset)+'.':'Закончили 2026-й на '+duration(offset)+' раньше.'));write('finalStats','Продлить: '+nf.format(state.plusCount)+' · Приблизить: '+nf.format(state.minusCount));if($('share').lastElementChild.textContent!=='Поделиться итогом')$('share').lastElementChild.textContent='Поделиться итогом'}
 if(remaining===0&&!ended&&!document.hidden&&performance.now()-zeroRequest>1200){zeroRequest=performance.now();sync(true)}
}
// A fresh clock establishes the session and excludes CDN age from countdown math.
function schedule(){clearTimeout(pollTimer);if(document.hidden||state?.status==='finished')return;
 const remaining=state?state.targetMs-serverNow():Infinity;
 const delay=!connected?3000+Math.random()*2000:remaining<=0?1200+Math.random()*800:remaining<=60_000?2500+Math.random()*1000:5000+Math.random()*2000;
 pollTimer=setTimeout(()=>sync(),delay);
}
async function sync(fresh=false){
 if(document.hidden||state?.status==='finished')return;
 if(polling||busy){forceFresh ||= fresh; schedule();return;}
 clearTimeout(pollTimer);polling=true;
 fresh ||= forceFresh||!state||!connected||performance.now()-lastFresh>=60_000||state.targetMs-serverNow()<=60_000;
 forceFresh=false;
 try{
  // Default browser cache mode permits CDN reuse; omit cookies on public reads.
  const path=fresh?'/api/state':'/api/snapshot';
  const r=await fetch(path,{cache:fresh?'no-store':'default',credentials:fresh?'same-origin':'omit',signal:AbortSignal.timeout(6000)});
  if(!r.ok)throw Error();
  const next=await r.json();if(!next||!Number.isFinite(next.version))throw Error();
  status(true);accept(next,fresh);$('feedback').textContent='';
 }catch{status(false);$('feedback').textContent='Потеряли связь с декабрём. Пробуем ещё раз.';render()}
 finally{polling=false;schedule()}
}
async function press(direction){
 if(!state||!connected||state.status==='finished')return;
 if(busy){$('feedback').textContent='Секундочку, часы догоняют.';return;}
 swing(direction);playTap(direction);busy=true;render();let actionId=crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');let result;
 for(let attempt=0;attempt<2;attempt++){try{let r=await fetch('/api/press',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actionId,direction}),signal:AbortSignal.timeout(6000)});result=await r.json();if(r.status===429){$('feedback').textContent='Секундочку, часы догоняют.';break}if(!r.ok)throw Error();break}catch{result=null}}
 if(result?.state){status(true);accept(result.state);if(['accepted','duplicate'].includes(result.result)){animateSignal(direction,true);lastDirection=direction;$('feedback').textContent=''}else if(['limited','rate_limited'].includes(result.result)){$('feedback').textContent='Секундочку, часы догоняют.'}}else{status(false);$('feedback').textContent='Потеряли связь с декабрём. Пробуем ещё раз.';sync()}
 busy=false;render();if(forceFresh||!connected)sync(true);else schedule();
}
$('plus').onclick=()=>press('plus');$('minus').onclick=()=>press('minus');
configureShare(()=>({finished:state?.status==='finished',text:state?.status==='finished'?'Наш Новый год наступил '+formatTarget(state.finishedAtMs)+'. Вот чем всё закончилось.':lastDirection==='plus'?'Я за то, чтобы продлить 2026-й. Ты со мной?':lastDirection==='minus'?'Я за то, чтобы закончить 2026-й пораньше. Ты со мной?':'Тут весь интернет решает, когда наступит Новый год. Ты за какую кнопку?'}));
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(pollTimer);return;}render();sync(true)});
configureMotion();configureAudio();setInterval(()=>{if(!document.hidden&&state?.status!=='finished')render()},150);sync(true);
