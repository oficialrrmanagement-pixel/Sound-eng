import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import {savedAccount,providerClient,readSnapshot,applySnapshot,checked,available} from './provider-service.mjs';
const service=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
async function auth(req){
 const candidate=req.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];if(!candidate)return false;
 const {data,error}=await service.from('technical_calendar_worker_keys').select('key_hash').eq('id',true).maybeSingle();if(error||!data?.key_hash)return false;
 const raw=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(candidate))),hash=Array.from(raw).map(b=>b.toString(16).padStart(2,'0')).join('');let mismatch=0;for(let i=0;i<64;i++)mismatch|=hash.charCodeAt(i)^data.key_hash.charCodeAt(i);return mismatch===0;
}
Deno.serve(async req=>{
 if(req.method!=='POST'||!await auth(req))return reply({error:'Não autorizado.'},401);
 try{
  const links=checked(await service.rpc('technical_external_claim'))||[];
  const clients=new Map();let processed=0,failed=0;
  await Promise.all(links.map(async link=>{
   try{
    if(!clients.has(link.account_id))clients.set(link.account_id,(async()=>{const account=await savedAccount(service,link.user_id,link.account_id);return {account,client:await providerClient(service,account)};})());
    const {account,client}=await clients.get(link.account_id);
    const r=await readSnapshot(client,account.provider,link.calendar_id,link.timezone);
    await applySnapshot(service,link,r);processed++;
   }catch(e){
    failed++;const delay=Math.max(5,Math.min(60,e.retryMinutes||(e.status===401||e.status===403||e.status===409?60:10)));
    const message=e.status===401||e.status===403||e.status===409?'Autorização ou acesso indisponível. Verifica a ligação.':e.status?'Não foi possível concluir a consulta. As datas existentes foram conservadas.':'Não foi possível sincronizar. Voltaremos a tentar.';
    await service.from('technical_external_calendar_links').update({last_error:message,lease_id:null,lease_until:null,next_sync_at:new Date(Date.now()+delay*60000).toISOString()}).eq('id',link.id).eq('lease_id',link.lease_id).eq('enabled',true);
   }
  }));return reply({ok:true,processed,failed,providers:available()});
 }catch{return reply({error:'Não foi possível iniciar a fila.'},503)}
});
