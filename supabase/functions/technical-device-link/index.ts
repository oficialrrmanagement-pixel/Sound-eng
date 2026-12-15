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
async function emailInvite(){throw fail('Usa a área Substituições para enviar propostas.',410);}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return reply(req,{},200);
 if(req.method!=='POST')return reply(req,{error:'Método inválido'},405);
 try{
 const {user,profile}=await activeUser(req);const body=await req.json();const id=user.id;
 if(body.action==='list')return reply(req,{devices:checked(await service.from('technical_devices').select('id,label,platform,created_at,last_seen_at,revoked_at').eq('user_id',id).order('created_at',{ascending:false})),email:profile.email||user.email||null,mail_configured:!!(env('RESEND_API_KEY')&&env('TEAM_DUCK_FROM_EMAIL'))});
 if(body.action==='pair'){
  const label=String(body.label||'').trim();if(!label||label.length>80||!['mac','iphone','ipad','android','windows','other'].includes(body.platform))throw fail('Nome ou tipo de dispositivo inválido.');
  const existing=await service.from('technical_devices').select('id',{count:'exact',head:true}).eq('user_id',id).is('revoked_at',null);if(existing.error)throw fail('Não foi possível validar dispositivos.',503);if((existing.count||0)>=15)throw fail('Limite de 15 dispositivos ativos.',409);
  const secret=newSecret(), device=checked(await service.from('technical_devices').insert({user_id:id,label,platform:body.platform,secret_hash:await hash(secret)}).select('id,label,platform').single());
  return reply(req,{device,server:BASE,username:device.id,password:secret});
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
