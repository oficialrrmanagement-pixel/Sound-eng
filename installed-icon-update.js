(()=>{
'use strict';
const key='td-dock-icon-20261215-technical-dock2';
const ua=navigator.userAgent;
if(!/Macintosh/.test(ua)||/Chrome|Chromium|Edg|OPR|CriOS|FxiOS/.test(ua)||navigator.maxTouchPoints>1)return;
if(!window.matchMedia('(display-mode: standalone)').matches&&!window.matchMedia('(display-mode: minimal-ui)').matches)return;
try{if(localStorage.getItem(key))return}catch{}
function show(){
 const app=document.getElementById('app');
 if(!app||app.classList.contains('hidden')||getComputedStyle(app).display==='none'||document.getElementById('tdIconNotice'))return;
 const box=document.createElement('aside');box.id='tdIconNotice';box.setAttribute('role','status');
 box.style.cssText='display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:#153b27;color:#fff;padding:13px 15px;border:1px solid #347451;border-radius:12px;margin:12px 0;font:14px/1.5 system-ui;';
 const img=new Image(48,48);img.src='/technical-icon-192.png?v=20261215-technical-dock2';img.alt='Team Duck Technical';img.style.cssText='border-radius:11px;flex-shrink:0';
 const copy=document.createElement('div');copy.style.cssText='flex:1;min-width:190px';const title=document.createElement('strong');title.textContent='Novo ícone da Team Duck Technical';
 const body=document.createElement('div');body.textContent='A aplicação já foi atualizada. Se o Dock do Mac ainda apresentar o ícone antigo, guarda o novo ícone e escolhe-o nas Definições → Geral → Ícone da aplicação.';copy.append(title,body);
 const a=document.createElement('a');a.href='/technical-icon-512.png?v=20261215-technical-dock2';a.download='Team-Duck-Technical.png';a.textContent='Guardar ícone';a.style.cssText='color:#fff;font-weight:650;border:1px solid #abcbbb;padding:8px 12px;border-radius:8px;text-decoration:none;';
 const close=document.createElement('button');close.type='button';close.className='ghost';close.textContent='Dispensar';close.onclick=()=>{try{localStorage.setItem(key,'1')}catch{}box.remove()};
 box.append(img,copy,a,close);const nav=document.getElementById('nav');if(nav)nav.after(box);else app.prepend(box);
}
const app=document.getElementById('app');if(app){new MutationObserver(show).observe(app,{attributes:true,attributeFilter:['class','style']});show()}
})();
