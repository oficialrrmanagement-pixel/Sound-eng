import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
const service=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(['https://technical.teamduck.pt','https://rosas-sound-eng-v3.vercel.app']);
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const count=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
Deno.serve(async req=>{
 const origin=req.headers.get('Origin')||'';
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{
 'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin',
 ...(origins.has(origin)?{'Access-Control-Allow-Origin':origin}:{}),
 'Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}});
 if(req.method==='OPTIONS')return reply({},origins.has(origin)?200:403);
 if(req.method!=='POST'||!origins.has(origin))return reply({error:'Pedido inválido.'},403);
 try{
 const token=req.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1];
 if(!token)return reply({error:'Inicia sessão.'},401);
 const {data,error}=await service.auth.getUser(token);
 if(error||!data?.user)return reply({error:'Sessão inválida.'},401);
 const uid=data.user.id;
 const p=await service.from('profiles').select('active').eq('id',uid).maybeSingle();
 if(p.error||!p.data?.active)return reply({error:'Conta ainda não aprovada.'},403);
 const raw=await req.text();if(raw.length>8192)return reply({error:'Pedido demasiado grande.'},413);
 const b=JSON.parse(raw);
 if(b.action==='list'){
 const r=await service.rpc('technical_calendar_reset_list',{p_user:uid});
 if(r.error)return reply({error:'Não foi possível consultar as agendas.'},503);
 return reply({ok:true,groups:r.data||[]});
 }
 if(b.action!=='remove'||b.confirm!==true||!uuid(b.artist_id)||!['google','icloud','outlook'].includes(b.provider)
 ||typeof b.source_id!=='string'||!b.source_id.length||b.source_id.length>900
 ||!(b.link_id===null||uuid(b.link_id))||!count(b.removable_count)||!count(b.protected_count))
 return reply({error:'Confirma a agenda a retirar.'},400);
 const r=await service.rpc('technical_calendar_reset',{p_user:uid,p_artist:b.artist_id,p_provider:b.provider,p_source:b.source_id,
 p_expected_remove:b.removable_count,p_expected_keep:b.protected_count,p_expected_link:b.link_id});
 if(r.error){
 if(r.error.message.includes('RESET_CHANGED'))return reply({error:'A agenda mudou entretanto. Atualiza a lista e confirma novamente.'},409);
 if(r.error.message.includes('RESET_INVALID'))return reply({error:'Não tens acesso a esta agenda.'},403);
 return reply({error:'Não foi possível retirar a agenda. Nenhuma data foi retirada.'},503);
 }
 return reply({ok:true,...r.data});
 }catch{return reply({error:'Não foi possível concluir o pedido.'},400)}
});