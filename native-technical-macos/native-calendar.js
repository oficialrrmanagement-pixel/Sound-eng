(()=>{
'use strict';
if(window.TeamDuckNativeCalendar)return;
const handler=window.webkit?.messageHandlers?.teamDuckNativeCalendar;
if(!handler||location.origin!=='https://technical.teamduck.pt'||window.top!==window)return;
let resumeOwner='',inFlight=false,pairInProgress=false;
const post=body=>handler.postMessage(body);
const visible=()=>{const app=document.getElementById('app');return app&&!app.classList.contains('hidden')&&!app.hidden};
const notice=message=>{if(typeof toast==='function')toast(message);else alert(message)};
async function activeUser(){
 const r=await sb.auth.getUser();
 if(r.error||!r.data?.user?.id||!visible())throw Error('Entra na tua conta Team Duck primeiro.');
 return r.data.user;
}
async function request(action,body={}){
 const r=await sb.functions.invoke('technical-device-link',{body:{action,...body}});
 if(r.error||r.data?.error){let m=r.data?.error;try{m=m||(await r.error.context.json()).error}catch{}throw Error(m||'Não foi possível comunicar com a Team Duck.')}
 return r.data;
}
async function open(show=true){
 if(inFlight){if(show)notice('A verificar a ligação. Aguarda um momento.');return;}
 if(!visible())return;
 inFlight=true;
 try{
  const user=await activeUser();
  if(!show&&resumeOwner===user.id)return;
  // Beta limited to the administrator until physical Mac calendar tests pass.
  if(typeof me==='undefined'||me?.role!=='admin'){
   if(show)window.TeamDuckDevices?.open();return;
  }
  const r=await request('list');
  if(!visible()||(await activeUser()).id!==user.id)return;
  const deviceIDs=(r.devices||[]).filter(d=>!d.revoked_at&&d.platform==='mac').map(d=>d.id);
  resumeOwner=user.id;
  post({type:show?'open':'resume',owner:user.id,deviceIDs});
 }catch(e){if(show)notice(e.message||'Não foi possível abrir os calendários.');}
 finally{inFlight=false;}
}
async function pair(owner,nonce){
 if(pairInProgress){post({type:'pairError',owner,nonce,message:'Uma ligação já está em curso.'});return;}
 pairInProgress=true;
 try{
  const user=await activeUser();
  if(user.id!==owner||typeof me==='undefined'||me?.role!=='admin')throw Error('A sessão mudou. Entra novamente na Team Duck.');
  const r=await request('pair',{label:'Mac · Team Duck Technical',platform:'mac'});
  if(!visible()||(await activeUser()).id!==owner)throw Error('A sessão mudou. Volta a entrar.');
  const u=new URL(r.profile_url);
  if(u.protocol!=='https:'||u.host!=='fnuchugrbwvmmtfbpboa.supabase.co'||u.pathname!=='/functions/v1/technical-device-link'||!/^([a-f0-9]{64})$/.test(u.searchParams.get('profile')||''))throw Error('A ligação recebida não é válida.');
  u.searchParams.set('format','bridge');
  post({type:'setup',owner,nonce,config:u.toString()});
 }catch(e){post({type:'pairError',owner,nonce,message:e.message||'Não foi possível criar a ligação.'});}
 finally{pairInProgress=false;}
}
function signOut(){resumeOwner='';post({type:'signOut'})}
function wire(){
 const app=document.getElementById('app');
 if(!app)return;
 new MutationObserver(()=>{if(visible())open(false);else signOut()}).observe(app,{attributes:true,attributeFilter:['class','hidden']});
 document.addEventListener('click',event=>{
  if(event.target?.closest?.('#logout')){signOut();return;}
  if(event.target?.closest?.('#tdDeviceNav')){
   event.preventDefault();event.stopImmediatePropagation();open(true);
  }
 },true);
 try{sb.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT')signOut();else if(resumeOwner&&session?.user?.id!==resumeOwner)signOut()})}catch{}
 if(visible())open(false);
}
window.TeamDuckNativeCalendar={open,pair};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wire,{once:true});else wire();
})();
