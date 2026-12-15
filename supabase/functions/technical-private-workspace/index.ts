import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
const env=(k:string)=>Deno.env.get(k)!;
const service=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(['https://technical.teamduck.pt','https://rosas-sound-eng-v3.vercel.app']);
const positions=new Set(['FOH','ROH','FOH + ROH']);
const validId=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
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
async function requestList(id:string){
 const rows=check(await service.from('technical_substitution_requests').select('id,source_concert_id,requester_id,recipient_id,starts_at,ends_at,artist_name,venue,city,position,status,recipient_concert_id,created_at,responded_at').or('requester_id.eq.'+id+',recipient_id.eq.'+id).order('created_at',{ascending:false}).limit(150));
 const people=[...new Set(rows.flatMap((r:any)=>[r.requester_id,r.recipient_id]))];
 const labels=people.length?check(await service.from('profiles').select('id,full_name').in('id',people)):[];
 const names=new Map(labels.map((p:any)=>[p.id,p.full_name]));
 return rows.map((r:any)=>({id:r.id,direction:r.requester_id===id?'outgoing':'incoming',other_name:names.get(r.requester_id===id?r.recipient_id:r.requester_id)||'Técnico',starts_at:r.starts_at,ends_at:r.ends_at,artist_name:r.artist_name,venue:r.venue,city:r.city,position:r.position,status:r.status,created_at:r.created_at,responded_at:r.responded_at,...(r.requester_id===id?{my_concert_id:r.source_concert_id}:r.recipient_concert_id?{my_concert_id:r.recipient_concert_id}:{})}));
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
  const s=check(await service.from('technical_substitute_settings').select('available_for_substitutions,positions').eq('user_id',id).maybeSingle());
  return reply(req,{settings:s||{available_for_substitutions:false,positions:[]}});
 }
 if(b.action==='set_settings'){
  if(typeof b.enabled!=='boolean'||!Array.isArray(b.positions)||b.positions.length>3||b.positions.some((x:unknown)=>typeof x!=='string'||!positions.has(x))||(b.enabled&&!b.positions.length))throw fail('Seleciona a disponibilidade e as funções.');
  const s=check(await service.from('technical_substitute_settings').upsert({user_id:id,available_for_substitutions:b.enabled,positions:[...new Set(b.positions)],updated_at:new Date().toISOString()},{onConflict:'user_id'}).select('available_for_substitutions,positions').single());
  return reply(req,{settings:s});
 }
 if(b.action==='search'){
  const rows=check(await service.rpc('technical_workspace_candidates',{p_actor:id,p_concert:requiredId(b.concert_id)}));
  return reply(req,{candidates:rows});
 }
 if(b.action==='request'){
  const rid=check(await service.rpc('technical_workspace_request',{p_actor:id,p_concert:requiredId(b.concert_id),p_recipient:requiredId(b.recipient_id)}));
  return reply(req,{id:rid});
 }
 if(b.action==='respond'){
  if(!['accept','decline','cancel'].includes(b.response))throw fail('Resposta inválida.');
  const cid=check(await service.rpc('technical_workspace_respond',{p_actor:id,p_request:requiredId(b.request_id),p_action:b.response}));
  return reply(req,{concert_id:cid});
 }
 if(b.action==='requests')return reply(req,{requests:await requestList(id)});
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
