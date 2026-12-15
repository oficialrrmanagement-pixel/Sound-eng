(()=>{
'use strict';
// Compatibility for devices with a cached HTML page: the old Google menu
// now opens the device calendar dialog, without OAuth or automatic sync.
if(window.TeamDuckLegacyCalendarRedirect){window.TeamDuckLegacyCalendarRedirect.prepare().catch(()=>{});return;}
let pending=null;
function removeOld(){
 const b=document.getElementById('googleCalendarBtn');if(b)b.remove();
 const d=document.getElementById('googleCalendarSyncDialog');if(d){if(d.open&&typeof d.close==='function')d.close();d.remove();}
}
function prepare(){
 removeOld();
 if(window.TeamDuckDevices?.open)return Promise.resolve(window.TeamDuckDevices);
 if(pending)return pending;
 pending=new Promise((resolve,reject)=>{
  const finish=()=>window.TeamDuckDevices?.open?resolve(window.TeamDuckDevices):reject(Error('Não foi possível carregar a ligação de agendas.'));
  const s=document.createElement('script');s.id='tdCalendarCompatibilityScript';s.src='/technical-device.js?v=20261215-calendar-unified3';s.async=true;
  s.onload=finish;s.onerror=()=>reject(Error('Não foi possível carregar a ligação de agendas.'));document.head.appendChild(s);
 }).finally(()=>{pending=null;});
 return pending;
}
async function open(){try{const api=await prepare();return api.open();}catch(e){if(typeof toast==='function')toast(e.message);else alert('Fecha e volta a abrir a Team Duck Technical para atualizar a agenda.');}}
window.TeamDuckLegacyCalendarRedirect={prepare};
window.TeamDuckGoogleConnect={connect:open,status:async()=>false};
window.TeamDuckGoogleCalendarSync={open,syncNow:async()=>false};
function start(){
 removeOld();const nav=document.getElementById('nav');if(nav)new MutationObserver(removeOld).observe(nav,{childList:true});
 prepare().catch(()=>{});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
