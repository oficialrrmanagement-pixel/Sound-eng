import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
const env=(k:string)=>Deno.env.get(k)||'';
const serviceKey=env('SUPABASE_SERVICE_ROLE_KEY');
const service=createClient(env('SUPABASE_URL'),serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(['https://technical.teamduck.pt','https://rosas-sound-eng-v3.vercel.app']);
const reply=(origin:string,body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type',...(origins.has(origin)?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{})}});
async function bucket(req:Request){
 // Do not store raw network addresses. Platform forwarding is only a secondary
 // anti-flood control; no authorization decision is based on this value.
 const source=(req.headers.get('x-real-ip')||req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()||'unknown').slice(0,200);
 const enc=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',enc.encode(serviceKey),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('technical-backlog:'+source))),v=>v.toString(16).padStart(2,'0')).join('');
}
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 if(req.method==='OPTIONS')return origins.has(origin)?reply(origin,{}):reply(origin,{error:'Origem inválida'},403);
 if(req.method!=='POST'||!origins.has(origin))return reply(origin,{error:'Pedido inválido'},403);
 try{
  // Reject unexpected/large input, including passwords.
  if(Number(req.headers.get('content-length')||0)>4096)return reply(origin,{error:'Pedido inválido'},413);
  const raw=await req.text();if(raw.length>4096)return reply(origin,{error:'Pedido inválido'},413);
  const b=JSON.parse(raw);
  if(!b||typeof b!=='object'||Array.isArray(b))return reply(origin,{error:'Pedido inválido'},400);
  if(b.action==='queue'){
   if(Object.keys(b).some(k=>!['action','full_name','email','phone'].includes(k)))return reply(origin,{error:'Pedido inválido'},400);
   const name=typeof b.full_name==='string'?b.full_name.trim():'',email=typeof b.email==='string'?b.email.trim().toLowerCase():'',phone=typeof b.phone==='string'?b.phone.trim():'';
   if(!name||name.length>120||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||phone.length>40||/[\x00-\x1f]/.test(name+email+phone))return reply(origin,{error:'Dados inválidos'},400);
   const result=await service.rpc('technical_registration_backlog_enqueue',{p_email:email,p_name:name,p_phone:phone,p_bucket:await bucket(req)});
   if(result.error)return reply(origin,{error:'Não foi possível guardar o pedido'},503);
   if(result.data!==true)return reply(origin,{error:'Demasiados pedidos nesta ligação. Tenta mais tarde.'},429);
   return reply(origin,{ok:true,queued:true});
  }
  if(b.action==='list'){
   const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
   if(!token)return reply(origin,{error:'Sem sessão'},401);
   const auth=await service.auth.getUser(token);if(auth.error||!auth.data.user)return reply(origin,{error:'Sessão inválida'},401);
   const p=await service.from('profiles').select('id,role,active').eq('id',auth.data.user.id).maybeSingle();
   if(p.error||!p.data?.active||p.data.role!=='admin')return reply(origin,{error:'Sem permissão'},403);
   const rows=[];for(let start=0;;start+=500){
    const res=await service.rpc('technical_registration_backlog_list',{p_actor:p.data.id}).range(start,start+499);
    if(res.error)return reply(origin,{error:'Não foi possível consultar os pedidos'},503);
    rows.push(...(res.data||[]));if((res.data||[]).length<500)break;
   }
   return reply(origin,{ok:true,requests:rows});
  }
  return reply(origin,{error:'Ação inválida'},400);
 }catch{return reply(origin,{error:'Não foi possível concluir o pedido'},400)}
});
