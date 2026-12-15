import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';
const env=(k:string)=>Deno.env.get(k)!;
const service=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(['https://technical.teamduck.pt','https://rosas-sound-eng-v3.vercel.app']);
const positions=new Set(['FOH','ROH','FOH + ROH']);
const validId=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const safePath=(path:unknown,prefix:string):path is string=>typeof path==='string'&&path.startsWith(prefix)&&!/[\\%\x00-\x1f]/.test(path)&&!path.split('/').some(z=>z==='..'||z==='.');
const requiredId=(x:unknown)=>{if(!validId(x))throw Object.assign(Error('Identificador inválido.'),{status:400});return x};
const fail=(msg:string,status=400)=>Object.assign(Error(msg),{status});
const check=(r:any)=>{if(r.error)throw fail('Não foi possível concluir a operação.',400);return r.data};
const reply=(req:Request,body:unknown,status=200)=>{const origin=req.headers.get('origin')||'';return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type',...(origins.has(origin)?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{})}})};
async function active(req:Request){
 const token=req.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1];
 if(!token)throw fail('Sessão em falta.',401);
 const {data,error}=await service.auth.getUser(token);
 if(error||!data?.user)throw fail('Sessão inválida.',401);
 const p=check(await service.from('profiles').select('id,role,active').eq('id',data.user.id).maybeSingle());
 if(!p?.active)throw fail('Conta inativa.',403);
 return p;
}
// Send only a generic, credential-free notification to the intended account.
async function notify(target:string,title:string,body:string,tag:string){
 try{
  const [subs,keys]=await Promise.all([service.from('push_subscriptions').select('id,endpoint,p256dh,auth').eq('user_id',target).limit(20),service.from('app_secrets').select('key,value').in('key',['vapid_public_key','vapid_private_key'])]);
  if(subs.error||keys.error||!subs.data?.length)return;
  const key=Object.fromEntries((keys.data||[]).map((x:any)=>[x.key,x.value]));
  if(!key.vapid_public_key||!key.vapid_private_key)return;
  webpush.setVapidDetails('mailto:oficialrrmanagement@gmail.com',key.vapid_public_key,key.vapid_private_key);
  const payload=JSON.stringify({title,body,tag,icon:'/technical-icon-192.png',badge:'/technical-icon-192.png',url:'/?substitutions=1'});
  await Promise.allSettled(subs.data.map(async(s:any)=>{try{await webpush.sendNotification({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth}},payload,{TTL:86400,timeout:7000})}catch(e:any){if([404,410].includes(Number(e.statusCode)))await service.from('push_subscriptions').delete().eq('id',s.id).eq('user_id',target)}}));
 }catch{}
}
function background(task:Promise<void>){const runtime=(globalThis as any).EdgeRuntime;if(runtime?.waitUntil)runtime.waitUntil(task);else task.catch(()=>{})}
function contactPhone(value:unknown){
 if(typeof value!=='string'||!/^\+?[0-9 .()/-]+$/.test(value.trim()))return null;
 const raw=value.trim(),digits=raw.replace(/\D/g,'');
 const intl=raw.startsWith('+')?digits:digits.startsWith('00')?digits.slice(2):digits.length===9?'351'+digits:/^351\d{9}$/.test(digits)?digits:'';
 return /^[1-9]\d{7,14}$/.test(intl)?'+'+intl:null;
}
async function substitutes(actor:string){
 const rows=check(await service.rpc('technical_workspace_team_directory',{p_actor:actor}))||[];
 const paths=rows.filter((r:any)=>safePath(r.photo_path,'profiles/'+r.user_id+'/')).map((r:any)=>r.photo_path);
 const signed=new Map<string,string>();
 // Batch-sign only each profile's own photo. Unavailable photos use initials.
 for(let i=0;i<paths.length;i+=100){
  const pic=await service.storage.from('team-images').createSignedUrls(paths.slice(i,i+100),300);
  if(!pic.error)for(const item of pic.data||[])if(item.path&&item.signedUrl&&!item.error)signed.set(item.path,item.signedUrl);
 }
 return rows.map((r:any)=>({user_id:r.user_id,display_name:r.display_name,positions:r.positions,phone:contactPhone(r.phone),photo_url:safePath(r.photo_path,'profiles/'+r.user_id+'/')?signed.get(r.photo_path)||null:null,accepts_requests:!!r.accepts_requests,is_self:r.user_id===actor}));
}
async function requestList(id:string){
 const rows=check(await service.from('technical_substitution_requests').select('id,source_concert_id,requester_id,recipient_id,starts_at,ends_at,artist_name,venue,city,position,offered_fee,currency,status,recipient_concert_id,created_at,responded_at').or('requester_id.eq.'+id+',recipient_id.eq.'+id).order('created_at',{ascending:false}).limit(150));
 const people=[...new Set(rows.flatMap((r:any)=>[r.requester_id,r.recipient_id]))];
 const labels=people.length?check(await service.from('profiles').select('id,full_name').in('id',people)):[];
 const names=new Map(labels.map((p:any)=>[p.id,p.full_name]));
 return rows.map((r:any)=>({id:r.id,direction:r.requester_id===id?'outgoing':'incoming',other_name:names.get(r.requester_id===id?r.recipient_id:r.requester_id)||'Técnico',starts_at:r.starts_at,ends_at:r.ends_at,artist_name:r.artist_name,venue:r.venue,city:r.city,position:r.position,offered_fee:r.offered_fee,currency:r.currency,status:r.status,created_at:r.created_at,responded_at:r.responded_at,...(r.requester_id===id?{my_concert_id:r.source_concert_id}:r.recipient_concert_id?{my_concert_id:r.recipient_concert_id}:{})}));
}
Deno.serve(async(req:Request)=>{
 if(req.method==='OPTIONS')return reply(req,{},200);
 if(req.method!=='POST')return reply(req,{error:'Método inválido.'},405);
 try{
 const p=await active(req),id=p.id;
 const b=await req.json();
 if(b.action==='presence'){
  check(await service.from('technical_presence').upsert({user_id:id,last_seen_at:new Date().toISOString()},{onConflict:'user_id'}));
  return reply(req,{ok:true});
 }
 if(b.action==='settings'){
  const s=check(await service.from('technical_substitute_settings').select('available_for_substitutions,positions,share_phone').eq('user_id',id).maybeSingle());
  return reply(req,{settings:s||{available_for_substitutions:true,positions:[],share_phone:false}});
 }
 if(b.action==='set_settings'){
  if(typeof b.enabled!=='boolean'||!Array.isArray(b.positions)||b.positions.length>3||b.positions.some((x:unknown)=>typeof x!=='string'||!positions.has(x))||(b.share_phone!==undefined&&typeof b.share_phone!=='boolean'))throw fail('Seleciona a disponibilidade e as funções.');
  const s=check(await service.from('technical_substitute_settings').upsert({user_id:id,available_for_substitutions:b.enabled,positions:[...new Set(b.positions)],...(b.share_phone!==undefined?{share_phone:b.share_phone}:{}),updated_at:new Date().toISOString()},{onConflict:'user_id'}).select('available_for_substitutions,positions,share_phone').single());
  return reply(req,{settings:s});
 }
 if(b.action==='substitute_directory')return reply(req,{substitutes:await substitutes(id)});
 if(b.action==='search'){
  const rows=check(await service.rpc('technical_workspace_candidates',{p_actor:id,p_concert:requiredId(b.concert_id)}));
  const contacts=new Map((await substitutes(id)).map((r:any)=>[r.user_id,r]));
  return reply(req,{candidates:rows.map((r:any)=>({user_id:r.user_id,display_name:r.display_name,positions:r.positions,available:r.available,phone:contacts.get(r.user_id)?.phone||null,photo_url:contacts.get(r.user_id)?.photo_url||null}))});
 }
 if(b.action==='proposal_files'){
  const files=check(await service.rpc('technical_workspace_proposal_files',{p_actor:id,p_concert:requiredId(b.concert_id)}));
  return reply(req,{files});
 }
 if(b.action==='request'){
  const fee=String(b.offered_fee??'');
  if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(fee)||Number(fee)>1000000)throw fail('Indica o cachet proposto, em euros, com até duas casas decimais.');
  const extras=b.extra_file_ids??[];
  if(!Array.isArray(extras)||extras.length>100||extras.some((x:unknown)=>!validId(x)))throw fail('Materiais inválidos.');
  const rid=check(await service.rpc('technical_workspace_request',{p_actor:id,p_concert:requiredId(b.concert_id),p_recipient:requiredId(b.recipient_id),p_offer:fee,p_extra_files:[...new Set(extras)]}));
  background(notify(String(b.recipient_id),'Team Duck Technical','Tens uma nova proposta de substituição. Abre a aplicação para consultar.','td-sub-'+rid));
  return reply(req,{id:rid});
 }
 if(b.action==='respond'){
  if(!['accept','decline','cancel','withdraw'].includes(b.response))throw fail('Resposta inválida.');
  const rid=requiredId(b.request_id);
  const before=check(await service.from('technical_substitution_requests').select('requester_id,recipient_id').eq('id',rid).maybeSingle());
  const cid=check(await service.rpc('technical_workspace_respond',{p_actor:id,p_request:rid,p_action:b.response}));
  if(before&&(id===before.requester_id||id===before.recipient_id)){const other=id===before.requester_id?before.recipient_id:before.requester_id;background(notify(other,'Team Duck Technical','Um pedido de substituição foi atualizado. Abre a aplicação para consultar.','td-sub-reply-'+rid))}
  return reply(req,{concert_id:cid});
 }
 if(b.action==='requests')return reply(req,{requests:await requestList(id)});
 if(b.action==='shared_artist'||b.action==='shared_file'){
  const requestId=requiredId(b.request_id);
  const grant=check(await service.rpc('technical_workspace_shared_artist',{p_actor:id,p_request:requestId}))?.[0];
  if(!grant)throw fail('O acesso aos materiais desta substituição não está ativo.',403);
  const files=check(await service.rpc('technical_workspace_shared_files',{p_actor:id,p_request:requestId}));
  if(b.action==='shared_artist'){
   let photo_url=null;
   if(safePath(grant.photo_path,'artists/'+grant.artist_id+'/')){const pic=await service.storage.from('team-images').createSignedUrl(grant.photo_path,300);if(!pic.error)photo_url=pic.data.signedUrl}
   return reply(req,{artist:{name:grant.artist_name,photo_url},files:files.map((f:any)=>({id:f.id,name:f.file_name,category:f.category,mime_type:f.mime_type,size_bytes:f.size_bytes}))});
  }
  const f=files.find((x:any)=>x.id===requiredId(b.file_id));
  if(!f)throw fail('Ficheiro indisponível.',404);
  const paths=Array.isArray(f.chunks)&&f.chunks.length?f.chunks:(f.storage_path?[f.storage_path]:[]);
  // Avoid signing a path from any other artist, even if a stored row is malformed.
  const prefix=String(grant.artist_id)+'/';
  if(!paths.length||paths.length>100||paths.some((x:unknown)=>!safePath(x,prefix)))throw fail('Ficheiro indisponível.',404);
  const signed=await service.storage.from('artist-files').createSignedUrls(paths,300);
  if(signed.error||!signed.data||signed.data.length!==paths.length||signed.data.some((x:any)=>!x.signedUrl||x.error))throw fail('Não foi possível preparar o ficheiro.',503);
  // Preserve chunk order; never send raw storage path.
  const urls=paths.map((path:string)=>signed.data.find((x:any)=>x.path===path)?.signedUrl);
  if(urls.some((x:unknown)=>!x))throw fail('Não foi possível preparar o ficheiro.',503);
  return reply(req,{name:f.file_name,mime_type:f.mime_type,urls,expires_in:300});
 }
 if(b.action==='own_costs'){
  const costs=[];for(let start=0;;start+=500){const rows=check(await service.from('technical_substitution_requests').select('source_concert_id,offered_fee').eq('requester_id',id).eq('status','accepted').order('id').range(start,start+499));costs.push(...rows);if(rows.length<500)break;}
  return reply(req,{costs});
 }
 if(b.action==='admin_registrations'){
  if(p.role!=='admin')throw fail('Sem permissão.',403);
  const rows=check(await service.rpc('technical_registration_list',{p_actor:id}));
  return reply(req,{registrations:rows});
 }
 if(b.action==='admin_review_registration'){
  if(p.role!=='admin')throw fail('Sem permissão.',403);
  if(!['approve','reject'].includes(b.response))throw fail('Ação inválida.');
  const target=requiredId(b.user_id);
  const result=check(await service.rpc('technical_registration_review',{p_actor:id,p_user:target,p_action:b.response}));
  if(result==='unlock_required'){
   // The request and administrator's decision are saved first. The Auth flag
   // unlocks password sign-in only; registration metadata does not claim email ownership.
   const account=check(await service.auth.admin.getUserById(target));
   if(!account?.user)throw fail('Aprovação guardada. Não foi possível consultar a conta.',503);
   const request=check(await service.from('technical_registration_requests').select('status,reviewed_by,approval_mode').eq('user_id',target).maybeSingle());
   const profile=check(await service.from('profiles').select('role,active,email').eq('id',target).maybeSingle());
   if(request?.status!=='pending'||request.reviewed_by!==id||request.approval_mode!=='administration'||profile?.role!=='partner'||profile.active||String(account.user.email||'').toLowerCase()!==String(profile.email||'').toLowerCase())throw fail('O estado do pedido mudou. Atualiza a lista.',409);
   if(!account.user.email_confirmed_at){const auth=await service.auth.admin.updateUserById(target,{email_confirm:true});if(auth.error||!auth.data.user?.email_confirmed_at)throw fail('Aprovação guardada. Não foi possível ativar a conta; tenta novamente.',503);}
   const finished=check(await service.rpc('technical_registration_finalize_admin',{p_actor:id,p_user:target}));
   return reply(req,{status:finished});
  }
  return reply(req,{status:result});
 }
 if(b.action==='admin_invitations'){
  if(p.role!=='admin')throw fail('Sem permissão.',403);
  const rows=check(await service.from('team_invitations').select('id,email,submitted_at,accepted_at,revoked_at,rejected_at,approved_at,expires_at,created_at').order('created_at',{ascending:false}).limit(150));
  return reply(req,{invitations:rows.map((r:any)=>({id:r.id,email:r.email,status:r.approved_at||r.accepted_at?'approved':r.revoked_at||r.rejected_at?'revoked':r.submitted_at?'pending_approval':Date.parse(r.expires_at)<Date.now()?'expired':'invited'}))});
 }
 if(b.action==='admin_directory'){
  if(p.role!=='admin')throw fail('Sem permissão.',403);
  const profiles=check(await service.from('profiles').select('id,full_name,email,active,role,created_at').order('full_name').limit(1000));
  const signals=check(await service.from('technical_presence').select('user_id,last_seen_at').limit(1000));
  const presence=new Map(signals.map((s:any)=>[s.user_id,Date.parse(s.last_seen_at)]));
  const now=Date.now();
  return reply(req,{users:profiles.map((x:any)=>({id:x.id,name:x.full_name,email:x.email,active:x.active,role:x.role==='admin'?'Administrador':'Técnico',created_at:x.created_at,online:!!x.active&&now-Number(presence.get(x.id)||0)<=180000}))});
 }
 throw fail('Ação desconhecida.');
 }catch(e:any){return reply(req,{error:e.status?e.message:'Não foi possível concluir.'},e.status||400)}
});
