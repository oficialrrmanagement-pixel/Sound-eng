import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
const env=(key:string)=>Deno.env.get(key)||'';
const service=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
const recipient='oficialrrmanagement@gmail.com';
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const idOk=(id:unknown)=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
async function authorized(req:Request){
 const header=req.headers.get('x-teamduck-secret')||'';
 if(!header)return false;
 const r=await service.from('app_secrets').select('value').eq('key','push_dispatch_secret').maybeSingle();
 if(r.error||!r.data?.value)return false;
 const enc=new TextEncoder(),a=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(header))),b=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(r.data.value)));
 let same=0;for(let i=0;i<a.length;i++)same|=a[i]^b[i];return same===0;
}
Deno.serve(async req=>{
 if(req.method!=='POST')return json({error:'Método inválido'},405);
 if(!await authorized(req))return json({error:'Sem permissão'},403);
 let body;try{body=await req.json()}catch{return json({error:'Pedido inválido'},400)}
 const configured=!!(env('RESEND_API_KEY')&&env('TEAM_DUCK_FROM_EMAIL'));
 if(body.action==='probe')return json({configured});
 if(!idOk(body.user_id))return json({error:'Pedido inválido'},400);
 const claim=await service.rpc('technical_registration_claim_notification',{p_user:body.user_id});
 if(claim.error)return json({error:'Pedido indisponível'},503);
 const row=claim.data?.[0];if(!row)return json({ok:true,skipped:true});
 if(!configured){await service.from('technical_registration_requests').update({notification_error:'provider_not_configured'}).eq('user_id',row.user_id);return json({ok:false,configured:false},503)}
 const subject='Team Duck Technical · Novo pedido de registo';
 const bodyText='Olá, Ricardo.\n\nHá um novo pedido de registo na Team Duck Technical a aguardar aprovação. Verifica a identidade do técnico antes de ativar a conta.\n\nNome: '+row.display_name+'\nE-mail: '+row.email+'\n\nAbre a aplicação e entra em Administração → Pedidos de registo direto:\nhttps://technical.teamduck.pt/\n\nReferência: '+row.user_id;
 try{
  const result=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env('RESEND_API_KEY'),'Content-Type':'application/json','Idempotency-Key':'technical-registration-'+row.user_id},body:JSON.stringify({from:env('TEAM_DUCK_FROM_EMAIL'),to:[recipient],subject,text:bodyText}),signal:AbortSignal.timeout(10000)});
  if(!result.ok){await service.from('technical_registration_requests').update({notification_error:'provider_http_'+result.status}).eq('user_id',row.user_id);return json({ok:false},503)}
  const data=await result.json();const mark=await service.from('technical_registration_requests').update({notification_sent_at:new Date().toISOString(),notification_error:null,notification_provider_id:String(data.id||'')}).eq('user_id',row.user_id);if(mark.error)return json({ok:false},503);return json({ok:true});
 }catch{await service.from('technical_registration_requests').update({notification_error:'provider_unavailable'}).eq('user_id',row.user_id);return json({ok:false},503)}
});
