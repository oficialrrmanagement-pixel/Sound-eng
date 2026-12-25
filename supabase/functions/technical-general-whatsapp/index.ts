import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
const OWNER='0c4622e8-5a4e-48c8-b2c4-5e0dbbfa6936';
const origins=new Set(['https://technical.teamduck.pt','https://rosas-sound-eng-v3.vercel.app']);
const service=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
function reply(req:Request,body:unknown,status=200){
 const origin=req.headers.get('origin')||'';
 return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type',...(origins.has(origin)?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{})}});
}
function phone(value:unknown){
 if(typeof value!=='string'||!/^\+?[0-9 .()/-]+$/.test(value.trim()))return null;
 const raw=value.trim(),digits=raw.replace(/\D/g,'');
 const intl=raw.startsWith('+')?digits:digits.startsWith('00')?digits.slice(2):digits.length===9?'351'+digits:/^351\d{9}$/.test(digits)?digits:'';
 return /^[1-9]\d{7,14}$/.test(intl)?intl:null;
}
Deno.serve(async(req:Request)=>{
 if(req.method==='OPTIONS')return reply(req,{});
 if(req.method!=='POST')return reply(req,{error:'Método inválido.'},405);
 const origin=req.headers.get('origin');
 if(origin&&!origins.has(origin))return reply(req,{error:'Origem inválida.'},403);
 try{
  const token=req.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if(!token)return reply(req,{error:'Sessão em falta.'},401);
  const {data,error}=await service.auth.getUser(token);
  if(error||!data?.user)return reply(req,{error:'Sessão inválida.'},401);
  if(data.user.id!==OWNER)return reply(req,{error:'Sem permissão.'},403);
  const profile=await service.from('profiles').select('id,role,active').eq('id',OWNER).maybeSingle();
  if(profile.error||!profile.data?.active||profile.data.role!=='admin')return reply(req,{error:'Sem permissão.'},403);
  // Private owner-only administrative directory. The public roster's share_phone
  // preference continues to control disclosure to other technicians independently.
  const rows:any[]=[];
  for(let offset=0;;offset+=500){
   const result=await service.from('profiles').select('id,full_name,phone').eq('active',true).neq('id',OWNER).order('id').range(offset,offset+499);
   if(result.error||!Array.isArray(result.data))return reply(req,{error:'Não foi possível consultar os destinatários.'},503);
   rows.push(...result.data);if(result.data.length<500)break;
  }
  const seen=new Set<string>(),recipients=[];
  for(const r of rows){
   const number=phone(r.phone);
   if(!number||seen.has(number))continue;
   seen.add(number);recipients.push({id:r.id,name:r.full_name||'Técnico',number});
  }
  return reply(req,{ok:true,total:rows.length,recipients});
 }catch{return reply(req,{error:'Não foi possível consultar os destinatários.'},503)}
});
