import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
const env=(k:string)=>Deno.env.get(k)||'';
const service=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(['https://technical.teamduck.pt','https://rosas-sound-eng-v3.vercel.app']);
const reply=(origin:string,body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type',...(origins.has(origin)?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{})}});
const hex=(b:Uint8Array)=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
async function hash(s:string){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))))}
const uuid=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
const unavailable='Este link expirou, já foi utilizado ou não está disponível. Pede um novo à administração.';
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 if(req.method==='OPTIONS')return origins.has(origin)?reply(origin,{}):reply(origin,{error:'Origem inválida'},403);
 if(req.method!=='POST'||!origins.has(origin))return reply(origin,{error:'Pedido inválido'},403);
 try{
  if(Number(req.headers.get('content-length')||0)>4096)return reply(origin,{error:'Pedido inválido'},413);
  const raw=await req.text();if(raw.length>4096)return reply(origin,{error:'Pedido inválido'},413);
  const b=JSON.parse(raw);if(!b||typeof b!=='object'||Array.isArray(b))return reply(origin,{error:'Pedido inválido'},400);
  if(b.action==='issue'){
   if(Object.keys(b).some(k=>!['action','user_id'].includes(k))||!uuid(b.user_id))return reply(origin,{error:'Pedido inválido'},400);
   const bearer=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];if(!bearer)return reply(origin,{error:'Sem sessão'},401);
   const auth=await service.auth.getUser(bearer);if(auth.error||!auth.data.user)return reply(origin,{error:'Sessão inválida'},401);
   const actor=await service.from('profiles').select('id,role,active').eq('id',auth.data.user.id).maybeSingle();
   if(actor.error||!actor.data?.active||actor.data.role!=='admin')return reply(origin,{error:'Sem permissão'},403);
   const target=await service.auth.admin.getUserById(b.user_id);const user=target.data?.user;
   if(target.error||!user?.email||user.email_confirmed_at)return reply(origin,{error:'Só é possível criar links para registos pendentes e sem e-mail confirmado.'},409);
   const token=hex(crypto.getRandomValues(new Uint8Array(32)));
   const result=await service.rpc('technical_manual_confirmation_issue',{p_actor:actor.data.id,p_user:b.user_id,p_email:user.email,p_hash:await hash(token)});
   if(result.error||result.data!==true)return reply(origin,{error:'Pedido indisponível. Confirma o estado da conta ou tenta dentro de alguns minutos.'},409);
   return reply(origin,{ok:true,email:user.email,token});
  }
  if(b.action==='redeem'){
   if(Object.keys(b).some(k=>!['action','token','password'].includes(k))||typeof b.token!=='string'||! /^[a-f0-9]{64}$/.test(b.token)||typeof b.password!=='string'||b.password.length<8||b.password.length>128||!/[A-Za-z]/.test(b.password)||!/[0-9]/.test(b.password))return reply(origin,{error:'Link ou password inválidos. Usa pelo menos oito caracteres, com letras e números.'},400);
   // Claim exactly once before making a privileged Auth call. The token grants no session.
   const claimed=await service.rpc('technical_manual_confirmation_claim',{p_hash:await hash(b.token)});
   const row=claimed.data?.[0];if(claimed.error||!row)return reply(origin,{error:unavailable},409);
   const target=await service.auth.admin.getUserById(row.user_id);const user=target.data?.user;
   if(target.error||!user||user.email_confirmed_at||user.email?.toLowerCase()!==row.email)return reply(origin,{error:unavailable},409);
   const [profile,registration]=await Promise.all([
    service.from('profiles').select('role,active,email').eq('id',row.user_id).maybeSingle(),
    service.from('technical_registration_requests').select('status,email_confirmed_at').eq('user_id',row.user_id).maybeSingle()
   ]);
   if(profile.error||registration.error||profile.data?.active!==false||profile.data.role!=='partner'||profile.data.email?.toLowerCase()!==row.email||registration.data?.status!=='pending'||registration.data.email_confirmed_at)return reply(origin,{error:unavailable},409);
   // Recipient chooses their own new password. Never return credentials, an auth session,
   // or a recovery JWT. Existing approval trigger determines whether the account activates.
   const updated=await service.auth.admin.updateUserById(row.user_id,{password:b.password,email_confirm:true});
   if(updated.error||!updated.data?.user?.email_confirmed_at)return reply(origin,{error:'Não foi possível concluir a confirmação. Pede um novo link à administração.'},409);
   const p=await service.from('profiles').select('active').eq('id',row.user_id).maybeSingle();
   return reply(origin,{ok:true,active:p.data?.active===true,email:row.email});
  }
  return reply(origin,{error:'Ação inválida'},400);
 }catch{return reply(origin,{error:'Não foi possível concluir o pedido'},400)}
});
