import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import {syncPage} from './sync-worker.mjs';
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
 const {data,error}=await service.rpc('technical_calendar_claim');if(error)return reply({error:'Não foi possível iniciar.'},503);
 let processed=0,failed=0;
 // Distinct links are leased atomically; process concurrently to stay within the edge runtime window.
 await Promise.all((data||[]).map(async (link:any)=>{
   try{
    const result=await syncPage(service,link);
    if(result.reset){
      const r=await service.from('technical_cloud_calendar_links').update({sync_token:null,page_token:null,lease_id:null,lease_until:null,next_sync_at:new Date().toISOString(),last_error:'A renovar a sincronização Google, sem apagar datas.'}).eq('id',link.id).eq('lease_id',link.lease_id).eq('enabled',true);
      if(r.error)throw Error('Não foi possível renovar a sincronização.');
    }processed++;
   }catch(e:any){
     failed++;
     const message=e?.status===409?'A autorização Google expirou. Liga novamente esta conta.':e?.retryMinutes?e.message:'Não foi possível sincronizar. Voltaremos a tentar.';
     await service.from('technical_cloud_calendar_links').update({last_error:message,lease_id:null,lease_until:null,next_sync_at:new Date(Date.now()+(e?.retryMinutes||10)*60000).toISOString()}).eq('id',link.id).eq('lease_id',link.lease_id).eq('enabled',true);
   }
 }));
 return reply({ok:true,processed,failed});
});
