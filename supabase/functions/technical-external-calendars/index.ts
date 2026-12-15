import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import {createAppleClient,fail} from './icloud.mjs';
import {config,encryptionKey,available,checked,savedAccount,providerClient,readSnapshot} from './provider-service.mjs';
import {createMicrosoftAuthorization,exchangeMicrosoftCode} from './outlook-oauth.mjs';
import {random,sha,isToken,seal} from './crypto.mjs';
const service=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(['https://technical.teamduck.pt','https://rosas-sound-eng-v3.vercel.app']);
const safe={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const reply=(req,body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...safe,'Content-Type':'application/json','Vary':'Origin',...(origins.has(req.headers.get('origin'))?{'Access-Control-Allow-Origin':req.headers.get('origin')}:{}),'Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}});
const cbPage=ok=>new Response(null,{status:303,headers:{...safe,Location:'https://technical.teamduck.pt/'+(ok?'calendar-auth-complete':'calendar-auth-error')}});
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
async function admin(user){const p=checked(await service.from('profiles').select('active,role').eq('id',user).maybeSingle());return p?.active===true&&p.role==='admin';}
async function user(req){const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];if(!token)throw fail('Inicia sessão.',401);const a=await service.auth.getUser(token);if(a.error||!a.data.user)throw fail('Sessão inválida.',401);if(!await admin(a.data.user.id))throw fail('A integração está em validação privada.',403);return a.data.user.id;}
async function confirmAccount(uid,provider,accountKey,email,cipher){
 return checked(await service.from('technical_external_calendar_accounts').upsert({user_id:uid,provider,account_key:accountKey,account_email:email,credentials_ciphertext:cipher,updated_at:new Date().toISOString()},{onConflict:'user_id,provider,account_key'}).select('id,provider,account_email').single());
}
async function callback(req){
 const u=new URL(req.url),state=u.searchParams.get('state');if(!isToken(state)||!available().outlook)return cbPage(false);
 const hash=await sha(state);
 const row=checked(await service.from('technical_external_oauth_pending').update({status:'processing'}).eq('state_hash',hash).eq('status','pending').gt('expires_at',new Date().toISOString()).select('*').maybeSingle());
 if(!row)return cbPage(false);
 try{
  if(u.searchParams.has('error')||!await admin(row.user_id))throw fail('Cancelado.');
  const result=await exchangeMicrosoftCode(config(),{code:u.searchParams.get('code'),verifier:row.verifier});
  const cipher=await seal(encryptionKey(),row.user_id,'outlook|'+result.account_key,result.credentials);
  checked(await service.from('technical_external_oauth_pending').update({status:'ready',verifier:'',account_key:result.account_key,account_email:result.account_email,sealed_credentials:cipher}).eq('state_hash',hash).eq('status','processing'));
  return cbPage(true);
 }catch{await service.from('technical_external_oauth_pending').update({status:'failed',verifier:''}).eq('state_hash',hash);return cbPage(false);}
}
Deno.serve(async req=>{
 if(req.method==='GET'){try{return await callback(req)}catch{return cbPage(false)}}
 if(req.method==='OPTIONS')return reply(req,{});
 if(req.method!=='POST'||!origins.has(req.headers.get('origin')))return reply(req,{error:'Pedido inválido.'},403);
 try{
  const uid=await user(req),raw=await req.text();if(raw.length>16000)throw fail('Pedido demasiado grande.',413);const b=JSON.parse(raw);
  if(b.action==='status')return reply(req,{ok:true,providers:available(),pilot:true});
  if(b.action==='accounts'){const accounts=checked(await service.from('technical_external_calendar_accounts').select('id,provider,account_email,updated_at').eq('user_id',uid).not('credentials_ciphertext','is',null).order('account_email'));const pending=checked(await service.from('technical_external_oauth_pending').select('state_hash,account_email').eq('user_id',uid).eq('status','ready').gt('expires_at',new Date().toISOString()));return reply(req,{ok:true,accounts,pending:pending.map(x=>({id:x.state_hash,email:x.account_email}))});}
  if(b.action==='icloud_connect'){
   if(!available().icloud)throw fail('A chave de proteção iCloud ainda não está configurada.',503);
   const email=typeof b.email==='string'?b.email.trim():'',password=typeof b.password==='string'?b.password.trim():'';
   if(b.consent!==true||!/^[^\s:@]+@[^\s:@]+\.[^\s:@]+$/.test(email)||email.length>254||!/^[a-z]{4}(?:-[a-z]{4}){3}$/i.test(password))throw fail('Usa uma palavra-passe específica da aplicação e autoriza a leitura em segundo plano.');
   await createAppleClient(email,password).discover();
   const key=await sha(email.toLowerCase()),cipher=await seal(encryptionKey(),uid,'icloud|'+key,{email,password});
   return reply(req,{ok:true,account:await confirmAccount(uid,'icloud',key,email,cipher)});
  }
  if(b.action==='outlook_begin'){
   if(!available().outlook)throw fail('O registo Microsoft ainda não está configurado.',503);
   await service.from('technical_external_oauth_pending').delete().lt('expires_at',new Date().toISOString());
   const limit=await service.from('technical_external_oauth_pending').select('state_hash',{head:true,count:'exact'}).eq('user_id',uid);if(limit.error||(limit.count||0)>=5)throw fail('Demasiadas autorizações pendentes.',429);
   const state=random(),poll=random(),verifier=random();
   checked(await service.from('technical_external_oauth_pending').insert({state_hash:await sha(state),poll_hash:await sha(poll),verifier,user_id:uid,expires_at:new Date(Date.now()+600000).toISOString()}));
   return reply(req,{ok:true,poll,url:createMicrosoftAuthorization(config(),{state,challenge:await sha(verifier)})});
  }
  if(['outlook_poll','outlook_confirm','outlook_confirm_ready','outlook_cancel'].includes(b.action)){
   const ready=b.action==='outlook_confirm_ready';if(!isToken(ready?b.id:b.poll))throw fail('Autorização inválida.');
   const key=ready?'state_hash':'poll_hash',value=ready?b.id:await sha(b.poll);
   const row=checked(await service.from('technical_external_oauth_pending').select('*').eq(key,value).eq('user_id',uid).gt('expires_at',new Date().toISOString()).maybeSingle());
   if(!row)throw fail('A autorização expirou. Inicia novamente.',410);
   if(b.action==='outlook_poll')return reply(req,{ok:true,status:row.status,...(row.status==='ready'?{email:row.account_email}:{})});
   if(b.action==='outlook_cancel'){checked(await service.from('technical_external_oauth_pending').delete().eq(key,value).eq('user_id',uid));return reply(req,{ok:true});}
   if(row.status!=='ready'||!row.sealed_credentials)throw fail('Conta ainda não autorizada.',409);
   const saved=await confirmAccount(uid,'outlook',row.account_key,row.account_email,row.sealed_credentials);
   checked(await service.from('technical_external_oauth_pending').delete().eq('user_id',uid).eq('state_hash',row.state_hash));return reply(req,{ok:true,account:saved});
  }
  if(b.action==='links'){
   const links=checked(await service.from('technical_external_calendar_links').select('id,account_id,artist_id,calendar_name,enabled,last_synced_at,last_error,next_sync_at,lease_until,imported_count,updated_count,review_count').eq('user_id',uid).order('calendar_name'));
   return reply(req,{ok:true,links});
  }
  if(['pause','resume','sync_now'].includes(b.action)){
   if(!uuid(b.id))throw fail('Ligação inválida.');
   const patch=b.action==='pause'?{enabled:false,lease_id:null,lease_until:null}:b.action==='resume'?{enabled:true,next_sync_at:new Date().toISOString(),last_error:null}:{next_sync_at:new Date().toISOString()};
   const row=checked(await service.from('technical_external_calendar_links').update(patch).eq('id',b.id).eq('user_id',uid).select('id').maybeSingle());if(!row)throw fail('Ligação indisponível.',404);return reply(req,{ok:true});
  }
  if(b.action==='disconnect'){
   if(!uuid(b.accountId))throw fail('Conta inválida.');
   // Disconnect locally, conserve all work (and cancel active leases). User can revoke provider access separately.
   const account=checked(await service.from('technical_external_calendar_accounts').update({credentials_ciphertext:null,updated_at:new Date().toISOString()}).eq('id',b.accountId).eq('user_id',uid).select('id').maybeSingle());if(!account)throw fail('Conta indisponível.',404);
   checked(await service.from('technical_external_calendar_links').update({enabled:false,lease_id:null,lease_until:null,last_error:'Autorização removida.'}).eq('account_id',account.id).eq('user_id',uid));return reply(req,{ok:true});
  }
  if(!['list','preview','link'].includes(b.action)||!uuid(b.accountId))throw fail('Pedido inválido.');
  const account=await savedAccount(service,uid,b.accountId),client=await providerClient(service,account);
  if(b.action==='list')return reply(req,{ok:true,calendars:await client.discover()});
  if(typeof b.calendar!=='string'||!b.calendar||b.calendar.length>800)throw fail('Seleciona uma agenda.');
  const zone=typeof b.zone==='string'&&b.zone.length<100?b.zone:'Europe/Lisbon';try{new Intl.DateTimeFormat('en',{timeZone:zone}).format(0)}catch{throw fail('Fuso horário inválido.')}
  const snapshot=await readSnapshot(client,account.provider,b.calendar,zone);
  if(b.action==='preview')return reply(req,{ok:true,calendar:snapshot.calendar,total:snapshot.events.length,events:snapshot.events.slice(0,200),window:snapshot.window});
  if(!uuid(b.artistId)||!['FOH','ROH','FOH + ROH'].includes(b.position)||b.confirm!==true)throw fail('Confirma o artista e a associação.');
  // A complete read must succeed before the new calendar can be enabled.
  const link=checked(await service.rpc('technical_external_link',{p_user:uid,p_account:account.id,p_artist:b.artistId,p_calendar:b.calendar,p_name:snapshot.calendar,p_zone:zone,p_position:b.position}));return reply(req,{ok:true,link});
 }catch(e){return reply(req,{error:e.status?e.message:'Não foi possível concluir. As datas existentes foram conservadas.'},e.status||503)}
});
