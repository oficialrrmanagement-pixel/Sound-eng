import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors})
 try{
  const authHeader=req.headers.get('Authorization'); if(!authHeader) throw new Error('Sessão em falta')
  const url=Deno.env.get('SUPABASE_URL')!, anon=Deno.env.get('SUPABASE_ANON_KEY')!, service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const caller=createClient(url,anon,{global:{headers:{Authorization:authHeader}}})
  const {data:{user},error:userErr}=await caller.auth.getUser(); if(userErr||!user) throw new Error('Sessão inválida')
  const admin=createClient(url,service)
  const {data:me}=await admin.from('profiles').select('role,active').eq('id',user.id).single(); if(!me?.active) throw new Error('Conta inativa')
  const body=await req.json(); const targetId=String(body.user_id||user.id)
  const {data:target}=await admin.from('profiles').select('role,active').eq('id',targetId).single(); if(!target?.active) throw new Error('Membro inválido')
  if(!['partner','admin'].includes(target.role)) throw new Error('Dados de faturação indisponíveis')
  if(targetId!==user.id) throw new Error('Sem permissão')
  const row={user_id:targetId,billing_name:body.billing_name||null,company_name:body.company_name||null,tax_id:body.tax_id||null,address:body.address||null,postal_code:body.postal_code||null,city:body.city||null,country:body.country||'Portugal',billing_email:body.billing_email||null,billing_phone:body.billing_phone||null,updated_at:new Date().toISOString()}
  const {data,error}=await admin.from('billing_details').upsert(row,{onConflict:'user_id'}).select('*').single(); if(error) throw error
  return new Response(JSON.stringify({ok:true,billing:data}),{headers:{...cors,'Content-Type':'application/json'}})
 }catch(e){return new Response(JSON.stringify({ok:false,error:e?.message||'Erro'}),{status:400,headers:{...cors,'Content-Type':'application/json'}})}
})