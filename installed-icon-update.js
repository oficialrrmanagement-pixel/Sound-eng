(()=>{
'use strict';
const ua=navigator.userAgent||'';
const ios=/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1);
const mac=/Macintosh/.test(ua)&&!ios&&!/Chrome|Chromium|Edg|OPR|CriOS|FxiOS/.test(ua);
const standalone=navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches||window.matchMedia('(display-mode: minimal-ui)').matches;
if((!ios&&!mac)||!standalone)return;
const key=ios?'td-ios-icon-20270102-sf2027':'td-dock-icon-20270101-sonicfuture1';
try{if(localStorage.getItem(key))return}catch{}
function show(){
 const app=document.getElementById('app');
 if(!app||app.classList.contains('hidden')||getComputedStyle(app).display==='none'||document.getElementById('tdIconNotice'))return;
 const box=document.createElement('aside');box.id='tdIconNotice';box.setAttribute('role','status');
 box.style.cssText='display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:#153b27;color:#fff;padding:13px 15px;border:1px solid #347451;border-radius:12px;margin:12px 0;font:14px/1.5 system-ui;';
 const img=new Image(48,48);img.src='/technical-icon-192-sf2027.png?v=20270102-sonicfuture2';img.alt='Team Duck Technical';img.style.cssText='border-radius:11px;flex-shrink:0';
 const copy=document.createElement('div');copy.style.cssText='flex:1;min-width:190px';const title=document.createElement('strong');title.textContent='Novo ícone Team Duck 2027';
 const body=document.createElement('div');body.textContent=ios?'Se o ecrã principal ainda mostrar o ícone antigo, guarda o trabalho e abre technical.teamduck.pt no Safari. Em Partilhar, escolhe Adicionar ao ecrã principal e Abrir como aplicação web. Confirma a tua conta e os dados no novo atalho antes de remover o antigo. O iOS não permite à aplicação substituir diretamente o ícone de um atalho já instalado.':'A imagem 2027 está disponível. Se o Dock do Mac apresentar o ícone antigo, guarda o novo ícone e escolhe-o nas Definições → Geral → Ícone da aplicação.';copy.append(title,body);
 const a=document.createElement('a');a.href='/technical-icon-512-sf2027.png?v=20270102-sonicfuture2';a.download='Team-Duck-Technical.png';a.textContent='Guardar ícone';a.style.cssText='color:#fff;font-weight:650;border:1px solid #abcbbb;padding:8px 12px;border-radius:8px;text-decoration:none;';
 const close=document.createElement('button');close.type='button';close.className='ghost';close.textContent='Dispensar';close.onclick=()=>{try{localStorage.setItem(key,'1')}catch{}box.remove()};
 box.append(img,copy);if(mac)box.append(a);box.append(close);const nav=document.getElementById('nav');if(nav)nav.after(box);else app.prepend(box);
}
const app=document.getElementById('app');if(app){new MutationObserver(show).observe(app,{attributes:true,attributeFilter:['class','style']});show()}
})();
