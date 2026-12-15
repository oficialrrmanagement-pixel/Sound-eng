import {createClient} from "npm:@supabase/supabase-js@2.49.4";
import {BASE,hash,newSecret,uidOk,eventIcs,parseIcs,esc,JSON_HEADERS} from './calendar.ts';
const origins=new Set(['https://technical.teamduck.pt','https://rosas-sound-eng-v3.vercel.app']);
const env=(k)=>Deno.env.get(k);
const service=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
const reply=(req,body,status=200)=>{const origin=req.headers.get('origin')||'';return new Response(JSON.stringify(body),{status,headers:{...JSON_HEADERS,...(origins.has(origin)?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{}),'Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}})};
const fail=(msg,status=400)=>Object.assign(new Error(msg),{status});
const checked=(result)=>{if(result.error)throw fail('Não foi possível concluir a operação.',503);return result.data};
const eventCols='id,title,starts_at,ends_at,location,updated_at,etag';
async function activeUser(req){
 const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];if(!token)throw fail('Inicia sessão.',401);
 const {data,error}=await service.auth.getUser(token);if(error||!data?.user)throw fail('Sessão inválida.',401);
 const p=checked(await service.from('profiles').select('id,active,role,permissions,email').eq('id',data.user.id).maybeSingle());
 if(!p?.active)throw fail('Conta inativa.',403);
 return {user:data.user,profile:p}
}
const hex=b=>Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
async function tokenKey(token){return crypto.subtle.importKey('raw',unhex(token),{name:'AES-GCM'},false,['encrypt','decrypt'])}
async function createSetup(device,secret){
 const token=newSecret(),iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},await tokenKey(token),new TextEncoder().encode(secret));
 // The URL is short-lived and single-use; the CalDAV password itself is never in the URL or stored unencrypted.
 await service.from('technical_calendar_setup').delete().lt('expires_at',new Date().toISOString());
 checked(await service.from('technical_calendar_setup').insert({token_hash:await hash(token),device_id:device.id,encrypted_secret:hex(encrypted),iv:hex(iv),expires_at:new Date(Date.now()+10*60000).toISOString()}));
 return BASE.replace('technical-device-caldav/','technical-device-link')+'?profile='+token+(device.platform==='android'?'&format=android':'')
}
function appleProfile(d,secret){
 const str=(k,v)=>'<key>'+k+'</key><string>'+esc(v)+'</string>';
 const account='pt.teamduck.technical.calendar.'+d.id;
 const principal=BASE+'u/'+d.user_id+'/principal/';
 return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>'+str('PayloadType','Configuration')+'<key>PayloadVersion</key><integer>1</integer>'+str('PayloadIdentifier',account)+str('PayloadUUID',crypto.randomUUID().toUpperCase())+str('PayloadDisplayName','Team Duck Technical · Agenda')+str('PayloadOrganization','Team Duck')+str('PayloadDescription','Associa apenas os calendários Team Duck Technical. Sem acesso ao e-mail ou gestão do dispositivo.')+'<key>PayloadContent</key><array><dict>'+str('PayloadType','com.apple.caldav.account')+'<key>PayloadVersion</key><integer>1</integer>'+str('PayloadIdentifier',account+'.caldav')+str('PayloadUUID',crypto.randomUUID().toUpperCase())+str('PayloadDisplayName','Team Duck Technical')+str('CalDAVAccountDescription','Team Duck Technical')+str('CalDAVHostName',new URL(BASE).hostname)+'<key>CalDAVPort</key><integer>443</integer><key>CalDAVUseSSL</key><true/>'+str('CalDAVPrincipalURL',principal)+str('CalDAVUsername',d.id)+str('CalDAVPassword',secret)+'</dict></array></dict></plist>';
}
async function downloadProfile(req){
 const safeHeaders={'Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
 const token=new URL(req.url).searchParams.get('profile')||'';
 if(!/^[a-f0-9]{64}$/.test(token))return new Response('Ligação inválida.',{status:404,headers:safeHeaders});
 if(req.method==='HEAD')return new Response(null,{status:200,headers:{...safeHeaders,'Content-Type':['android','bridge'].includes(new URL(req.url).searchParams.get('format'))?'application/json':'application/x-apple-aspen-config'}});
 try{
  const setup=checked(await service.from('technical_calendar_setup').delete().eq('token_hash',await hash(token)).gt('expires_at',new Date().toISOString()).select('device_id,encrypted_secret,iv').maybeSingle());
  if(!setup)return new Response('Ligação expirada ou já utilizada. Cria uma nova associação.',{status:410,headers:safeHeaders});
  const device=checked(await service.from('technical_devices').select('id,user_id,secret_hash,platform').eq('id',setup.device_id).is('revoked_at',null).maybeSingle());
  if(!device)return new Response('Dispositivo revogado.',{status:403,headers:safeHeaders});
  const profile=checked(await service.from('profiles').select('active,role').eq('id',device.user_id).maybeSingle());
  if(!profile?.active)return new Response('Conta inativa.',{status:403,headers:safeHeaders});
  const secret=new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(setup.iv)},await tokenKey(token),unhex(setup.encrypted_secret)));
  if(await hash(secret)!==device.secret_hash)return new Response('Ligação inválida.',{status:403,headers:safeHeaders});
  if(new URL(req.url).searchParams.get('format')==='bridge'&&(device.platform!=='mac'||profile.role!=='admin'))return new Response('Conector beta indisponível nesta conta.',{status:403,headers:safeHeaders});
  if(device.platform==='android'||(device.platform==='mac'&&new URL(req.url).searchParams.get('format')==='bridge'))return new Response(JSON.stringify({baseRoot:BASE,basicAuth:{username:device.id,password:secret}}),{headers:{...safeHeaders,'Content-Type':'application/json; charset=utf-8'}});
  return new Response(appleProfile(device,secret),{headers:{...safeHeaders,'Content-Type':'application/x-apple-aspen-config','Content-Disposition':'attachment; filename="Team-Duck-Technical.mobileconfig"'}});
 }catch{return new Response('Não foi possível descarregar o perfil.',{status:503,headers:safeHeaders})}
}
async function emailInvite(){throw fail('Usa a área Substituições para enviar propostas.',410);}
Deno.serve(async req=>{
 if(req.method==='GET'||req.method==='HEAD')return downloadProfile(req);
 if(req.method==='OPTIONS')return reply(req,{},200);
 if(req.method!=='POST')return reply(req,{error:'Método inválido'},405);
 try{
 const {user,profile}=await activeUser(req);const body=await req.json();const id=user.id;
 if(body.action==='list')return reply(req,{devices:checked(await service.from('technical_devices').select('id,label,platform,created_at,last_seen_at,revoked_at,calendar_mode').eq('user_id',id).order('created_at',{ascending:false})),email:profile.email||user.email||null,mail_configured:!!(env('RESEND_API_KEY')&&env('TEAM_DUCK_FROM_EMAIL'))});
 if(body.action==='pair'){
  const label=String(body.label||'').trim();if(!label||label.length>80||!['mac','iphone','ipad','android','windows','other'].includes(body.platform))throw fail('Nome ou tipo de dispositivo inválido.');
  const existing=await service.from('technical_devices').select('id',{count:'exact',head:true}).eq('user_id',id).is('revoked_at',null);if(existing.error)throw fail('Não foi possível validar dispositivos.',503);if((existing.count||0)>=15)throw fail('Limite de 15 dispositivos ativos.',409);
  const secret=newSecret(), device=checked(await service.from('technical_devices').insert({user_id:id,label,platform:body.platform,secret_hash:await hash(secret),calendar_mode:'artists'}).select('id,label,platform,calendar_mode').single());
  let profile_url=null;if(['mac','iphone','ipad','android'].includes(body.platform)){try{profile_url=await createSetup(device,secret)}catch{/* manual configuration remains available */}}
  return reply(req,{device,server:BASE,username:device.id,password:secret,profile_url});
 }
 if(body.action==='enable_artist_calendars'){
  if(!uidOk(body.id))throw fail('Identificador inválido.');
  const changed=checked(await service.from('technical_devices').update({calendar_mode:'artists'}).eq('id',body.id).eq('user_id',id).is('revoked_at',null).select('id'));
  if(!changed.length)throw fail('Dispositivo não encontrado.',404);
  return reply(req,{ok:true})
 }
 if(body.action==='revoke'){if(!uidOk(body.id))throw fail('Identificador inválido.');const changed=checked(await service.from('technical_devices').update({revoked_at:new Date().toISOString()}).eq('id',body.id).eq('user_id',id).is('revoked_at',null).select('id'));if(!changed.length)throw fail('Dispositivo não encontrado.',404);return reply(req,{ok:true})}
 if(body.action==='events')return reply(req,{events:checked(await service.from('technical_device_events').select(eventCols).eq('user_id',id).order('starts_at').limit(1000))});
 if(body.action==='save_event'){
  if(body.id&&!uidOk(body.id))throw fail('Identificador inválido.');
  const old=body.id?checked(await service.from('technical_device_events').select('id,uid,resource_name,etag').eq('user_id',id).eq('id',body.id).maybeSingle()):null;
  if(body.id&&(!old||old.etag!==body.etag))throw fail('O evento foi alterado. Atualiza antes de guardar.',409);
  const title=String(body.title||'').trim();if(!title||title.length>250)throw fail('Título inválido.');
  const uid=old?.uid||crypto.randomUUID()+'@technical.teamduck.pt',resource_name=old?.resource_name||crypto.randomUUID()+'.ics';
  const updated_at=new Date().toISOString();const ical=eventIcs({uid,title,start:body.start,end:body.end,location:String(body.location||'').slice(0,500),updated_at});const obj={...parseIcs(ical),resource_name,etag:await hash(ical),updated_at};
  let saved;if(old){saved=checked(await service.from('technical_device_events').update(obj).eq('id',old.id).eq('user_id',id).eq('etag',old.etag).select(eventCols));if(!saved.length)throw fail('O evento foi alterado.',409);saved=saved[0]}else saved=checked(await service.from('technical_device_events').insert({...obj,user_id:id}).select(eventCols).single());
  return reply(req,{event:saved});
 }
 if(body.action==='delete_event'){if(!uidOk(body.id)||typeof body.etag!=='string')throw fail('Evento inválido.');const a=checked(await service.from('technical_device_events').delete().eq('user_id',id).eq('id',body.id).eq('etag',body.etag).select('id'));if(!a.length)throw fail('O evento já foi alterado ou removido.',409);return reply(req,{ok:true})}
 if(['prepare_email','send_email'].includes(body.action))return reply(req,await emailInvite(body,user,profile));
 throw fail('Ação desconhecida.');
 }catch(e){return reply(req,{error:e.status?e.message:'Não foi possível concluir. Confirma os dados e tenta novamente.'},e.status||400)}
});

