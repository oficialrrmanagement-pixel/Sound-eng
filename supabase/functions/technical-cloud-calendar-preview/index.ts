import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import {createAppleClient,fail} from './icloud.mjs';
import {googlePreview} from './google.mjs';
const service=createClient(Deno.env.get('SUPABASE_URL'),Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(['https://technical.teamduck.pt','https://rosas-sound-eng-v3.vercel.app']);
const reply=(req,body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin',...(origins.has(req.headers.get('Origin')||'')?{'Access-Control-Allow-Origin':req.headers.get('Origin')}:{}),'Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}});
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return reply(req,{});
 if(req.method!=='POST')return reply(req,{error:'Método inválido.'},405);
 if(!origins.has(req.headers.get('Origin')||''))return reply(req,{error:'Origem inválida.'},403);
 try{
 const token=req.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1];if(!token)throw fail('Inicia sessão.',401);
 const {data,error}=await service.auth.getUser(token);if(error||!data?.user)throw fail('Sessão inválida.',401);
 const {data:profile,error:pe}=await service.from('profiles').select('active,role').eq('id',data.user.id).maybeSingle();if(pe||!profile?.active)throw fail('Conta ainda não aprovada.',403);
 const raw=await req.text();if(raw.length>131072)throw fail('Pedido demasiado grande.',413);const body=JSON.parse(raw);
 if(body.action==='status')return reply(req,{ok:true,providers:{icloud:profile.role==='admin',google:true,outlook:false},mode:'automatic-google'});
 if(body.provider==='google'&&['links','pause','resume','sync_now'].includes(body.action)){
 const uid=data.user.id;
 if(body.action==='links'){
 const r=await service.from('technical_cloud_calendar_links').select('id,artist_id,calendar_name,enabled,last_synced_at,last_error,imported_count,updated_count,review_count').eq('user_id',uid).order('calendar_name');if(r.error)throw fail('Não foi possível consultar as ligações.',503);
 return reply(req,{ok:true,links:r.data});
 }
 if(typeof body.id!=='string'||!/^[a-f0-9-]{36}$/i.test(body.id))throw fail('Ligação inválida.');
 const changes=body.action==='pause'?{enabled:false,lease_id:null,lease_until:null}:body.action==='resume'?{enabled:true,next_sync_at:new Date().toISOString(),last_error:null}:{next_sync_at:new Date().toISOString()};
 const r=await service.from('technical_cloud_calendar_links').update(changes).eq('id',body.id).eq('user_id',uid).select('id').maybeSingle();if(r.error||!r.data)throw fail('Ligação inexistente.',404);
 return reply(req,{ok:true});
 }
 if(!['list','preview','import','link'].includes(body.action)||!['icloud','google'].includes(body.provider))throw fail('Ação inválida.');
 if(body.provider==='google')return reply(req,await googlePreview(service,data.user.id,req,body));
 if(profile.role!=='admin')throw fail('A ligação iCloud ainda está em teste.',403);
 if(['import','link'].includes(body.action))throw fail('A importação iCloud ainda não está disponível.');
 const email=typeof body.email==='string'?body.email.trim():'';const password=typeof body.password==='string'?body.password.trim():'';
 if(!/^[^\s:@]+@[^\s:@]+\.[^\s:@]+$/.test(email)||email.length>254||!/^[a-z]{4}(?:-[a-z]{4}){3}$/i.test(password))throw fail('Introduz o e-mail Apple e uma palavra-passe específica de aplicação (xxxx-xxxx-xxxx-xxxx). Nunca uses a palavra-passe principal.');
 const client=createAppleClient(email,password);
 if(body.action==='list')return reply(req,{ok:true,calendars:await client.discover()});
 if(typeof body.calendar!=='string'||body.calendar.length>800)throw fail('Seleciona um calendário.');
 return reply(req,{ok:true,...await client.events(body.calendar)});
 }catch(e){const err=e;return reply(req,{error:err.status?err.message:'Não foi possível consultar os calendários. Nenhuma data foi alterada.'},err.status||400)}
});
