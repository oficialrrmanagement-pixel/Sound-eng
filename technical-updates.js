(()=>{
'use strict';
const release=doc=>doc.querySelector('meta[name="teamduck-release"]')?.content||'';
const current=release(document);
let checking=false,last=0;
function notice(){
 if(document.getElementById('tdUpdateNotice'))return;
 const box=document.createElement('aside');box.id='tdUpdateNotice';box.setAttribute('role','status');
 box.style.cssText='position:fixed;bottom:16px;right:16px;z-index:10000;max-width:min(360px,calc(100vw - 32px));box-sizing:border-box;padding:14px 16px;border:1px solid #347451;border-radius:12px;background:#153b27;color:white;box-shadow:0 6px 20px #0005;font:14px/1.5 system-ui;';
 const title=document.createElement('strong');title.textContent='Atualização disponível';
 const info=document.createElement('p');info.textContent='Guarda o trabalho em curso antes de atualizar.';info.style.margin='6px 0 12px';
 const button=document.createElement('button');button.type='button';button.textContent='Atualizar aplicação';button.style.cssText='background:#00843d;color:white;border:1px solid #65b488;border-radius:8px;padding:8px 14px;font-weight:650;cursor:pointer;';
 button.onclick=()=>{const url=new URL(location.href);url.searchParams.set('td_refresh',String(Date.now()));location.replace(url.href)};
 box.append(title,info,button);document.body.append(box);
}
async function check(){
 if(document.visibilityState==='hidden'||checking||Date.now()-last<15000||document.getElementById('tdUpdateNotice'))return;
 checking=true;last=Date.now();
 try{
  const path=new URL('/',location.origin);path.searchParams.set('td_check',String(Date.now()));
  const r=await fetch(path,{cache:'no-store',credentials:'same-origin',headers:{Accept:'text/html'},signal:AbortSignal.timeout(10000)});
  if(!r.ok)return;const html=await r.text();const next=new DOMParser().parseFromString(html,'text/html');
  const latest=release(next);if(latest&&latest!==current)notice();
 }catch{}finally{checking=false;}
}
window.addEventListener('focus',check);window.addEventListener('pageshow',check);document.addEventListener('visibilitychange',check);
setInterval(check,90000);check();
})();
