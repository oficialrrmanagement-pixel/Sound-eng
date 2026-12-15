import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
const env=(k:string)=>Deno.env.get(k)||'';
const serviceKey=env('SUPABASE_SERVICE_ROLE_KEY');
const service=createClient(env('SUPABASE_URL'),serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(['https://technical.teamduck.pt','https://rosas-sound-eng-v3.vercel.app']);
const reply=(origin:string,body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type',...(origins.has(origin)?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{})}});
async function bucket(req:Request){
 const source=(req.headers.get('x-real-ip')||req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()||'unknown').slice(0,200);
 const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(serviceKey),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('technical-direct:'+source))),v=>v.toString(16).padStart(2,'0')).join('');
}
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 if(req.method==='OPTIONS')return origins.has(origin)?reply(origin,{}):reply(origin,{error:'Origem inválida'},403);
 if(req.method!=='POST'||!origins.has(origin))return reply(origin,{error:'Pedido inválido'},403);
 try{
  if(Number(req.headers.get('content-length')||0)>4096)return reply(origin,{error:'Pedido inválido'},413);
  const raw=await req.text();if(raw.length>4096)return reply(origin,{error:'Pedido inválido'},413);
  const b=JSON.parse(raw);
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!['full_name','email','phone','password'].includes(k)))return reply(origin,{error:'Pedido inválido'},400);
  const name=typeof b.full_name==='string'?b.full_name.trim():'',email=typeof b.email==='string'?b.email.trim().toLowerCase():'',phone=typeof b.phone==='string'?b.phone.trim():'',password=typeof b.password==='string'?b.password:'';
  if(!name||name.length>120||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||phone.length>40||/[\x00-\x1f]/.test(name+email+phone)||password.length<8||password.length>128)return reply(origin,{error:'Verifica os dados e a password (8 a 128 caracteres).'},400);
  const limit=await service.rpc('technical_registration_allow_attempt',{p_bucket:await bucket(req)});
  if(limit.error)return reply(origin,{error:'Serviço temporariamente indisponível.'},503);
  if(limit.data!==true)return reply(origin,{error:'Demasiadas tentativas nesta ligação. Tenta novamente mais tarde.'},429);
  // No SMTP or daily email quota. Server-side Admin API creates an unconfirmed,
  // inactive account. Supabase hashes the password; no session/token is returned.
  const result=await service.auth.admin.createUser({email,password,email_confirm:false,user_metadata:{full_name:name,phone,technical_registration:true}});
  if(result.error){
   if(['email_exists','user_already_exists','identity_already_exists'].includes(result.error.code||''))return reply(origin,{ok:true,received:true});
   if(result.error.code==='weak_password')return reply(origin,{error:'Escolhe uma password mais forte.'},400);
   return reply(origin,{error:'Não foi possível guardar o registo. Tenta novamente.'},503);
  }
  const user=result.data.user;
  if(!user?.id||user.email_confirmed_at)return reply(origin,{error:'Não foi possível confirmar o registo.'},503);
  const [p,r]=await Promise.all([service.from('profiles').select('active,role').eq('id',user.id).maybeSingle(),service.from('technical_registration_requests').select('status,email_confirmed_at').eq('user_id',user.id).maybeSingle()]);
  if(p.error||r.error||p.data?.active!==false||p.data?.role!=='partner'||r.data?.status!=='pending'||r.data?.email_confirmed_at)return reply(origin,{error:'Não foi possível confirmar o registo.'},503);
  return reply(origin,{ok:true,received:true});
 }catch{return reply(origin,{error:'Não foi possível concluir o pedido.'},503)}
});
