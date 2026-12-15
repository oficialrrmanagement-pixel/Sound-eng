import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import {syncPage} from './sync-worker.mjs';
import {googleAccountToken} from './google.mjs';
import {makeTokenLoader,runQueue} from './reliability.mjs';
const service=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
async function auth(req:Request){
 const candidate=req.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
 if(!candidate)return false;
 const {data,error}=await service.from('technical_calendar_worker_keys').select('key_hash').eq('id',true).maybeSingle();
 if(error||!data?.key_hash)return false;
 const raw=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(candidate)));
 const hash=Array.from(raw).map(b=>b.toString(16).padStart(2,'0')).join('');
 let mismatch=0;for(let i=0;i<64;i++)mismatch|=hash.charCodeAt(i)^data.key_hash.charCodeAt(i);
 return mismatch===0;
}
Deno.serve(async req=>{
 if(req.method!=='POST'||!await auth(req))return reply({error:'Não autorizado.'},401);
 const getToken=makeTokenLoader(googleAccountToken);
 try{
 const result=await runQueue({
  claim:async()=>{const {data,error}=await service.rpc('technical_calendar_claim');if(error)throw Error('Claim failed');return data||[];},
  process:async(link:any)=>{
   try{
    const result=await syncPage(service,link,{getToken});
    if(result.reset){
      const r=await service.from('technical_cloud_calendar_links').update({sync_token:null,page_token:null,lease_id:null,lease_until:null,next_sync_at:new Date(Date.now()+60000).toISOString(),last_error:'A renovar a sincronização Google, sem apagar datas.'}).eq('id',link.id).eq('lease_id',link.lease_id).eq('enabled',true);
      if(r.error)throw Error('Não foi possível renovar a sincronização.');
    }return true;
   }catch(e:any){
     const message=e?.status===409?'A autorização Google expirou. Liga novamente esta conta.':e?.retryMinutes?e.message:'Não foi possível sincronizar. Voltaremos a tentar.';
     const delay=Math.max(5,Math.min(60,e?.retryMinutes||10))*60000+Math.floor(Math.random()*30000);
     const saved=await service.from('technical_cloud_calendar_links').update({last_error:message,lease_id:null,lease_until:null,next_sync_at:new Date(Date.now()+delay).toISOString()}).eq('id',link.id).eq('lease_id',link.lease_id).eq('enabled',true);
     if(saved.error)console.error('technical calendar: failed to record retry');
     return false;
   }
  }
 });return reply({ok:true,...result});
 }catch{return reply({error:'Não foi possível iniciar ou concluir a fila.'},503);}
});
