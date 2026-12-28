// Native share on touch devices; a consistent, accessible dialog elsewhere.
// Social links are opened only when the visitor chooses them.
const $=id=>document.getElementById(id);
function publicLink(){const u=new URL(location.href);u.search='';u.hash='';return u.href}
function localLink(url){const h=new URL(url).hostname;return /^(localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1\]|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(h)||h.endsWith('.local')}
export function configureShare(getDetails){
 const button=$('share'),dialog=$('shareDialog'),copy=$('shareCopy'),input=$('shareUrl');
 const touch=matchMedia('(pointer:coarse)');
 let currentUrl='',currentText='',busy=false;
 function open(details){
  currentUrl=details.url;currentText=details.text;
  $('shareTitle').textContent=details.finished?'Поделиться итогом':'Позвать подмогу';
  $('shareMessage').textContent=currentText;
  $('shareTelegram').href='https://t.me/share/url?'+new URLSearchParams({url:currentUrl,text:currentText});
  $('shareVK').href='https://vk.com/share.php?'+new URLSearchParams({url:currentUrl,title:currentText});
  input.value=currentUrl;
  $('shareLocal').hidden=!localLink(currentUrl);
  $('copyText').textContent='Копировать ссылку';copy.dataset.copied='false';$('shareStatus').textContent='';
  if(!dialog.open)dialog.showModal();
 }
 button.addEventListener('click',async()=>{
  if(busy)return;
  const details={...getDetails(),url:publicLink()},data={title:'Ещё секундочку!',text:details.text,url:details.url};
  let native=false;
  try{native=touch.matches&&typeof navigator.share==='function'&&(!navigator.canShare||navigator.canShare(data))}catch{}
  if(native){
   busy=true;
   try{await navigator.share(data);return}catch(e){if(e.name==='AbortError')return}finally{busy=false}
  }
  open(details);
 });
 $('shareClose').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}});
 dialog.addEventListener('close',()=>button.focus({preventScroll:true}));
 copy.addEventListener('click',async()=>{
  let copied=false;
  try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(currentUrl);copied=true}}catch{}
  if(!copied){input.focus();input.select();input.setSelectionRange(0,input.value.length);try{copied=document.execCommand('copy')}catch{}}
  $('shareStatus').textContent=copied?'Ссылка скопирована!':'Ссылка выделена. Скопируй её вручную.';
  if(copied){$('copyText').textContent='Скопировано';copy.dataset.copied='true'}
 });
}
