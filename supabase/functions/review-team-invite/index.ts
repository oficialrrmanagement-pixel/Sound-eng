import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS') return new Response('ok',{headers:cors})
 try{
  const url=Deno.env.get('SUPABASE_URL')!,anon=Deno.env.get('SUPABASE_ANON_KEY')!,service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const auth=req.headers.get('Authorization'); if(!auth) throw new Error('Sessão em falta')
  const caller=createClient(url,anon,{global:{headers:{Authorization:auth}}})
  const {data:{user},error:ue}=await caller.auth.getUser(); if(ue||!user) throw new Error('Sessão inválida')
  const admin=createClient(url,service)
  const {data:profile,error:pe}=await admin.from('profiles').select('role,active').eq('id',user.id).single()
  if(pe||!profile||!profile.active||profile.role!=='admin') throw new Error('Sem permissão para gerir membros')
  const body=await req.json(),id=String(body.id||''),action=String(body.action||'')
  if(!id||!['approve','reject','revoke'].includes(action)) throw new Error('Pedido inválido')
  const {data:invite,error:ie}=await admin.from('team_invitations').select('*').eq('id',id).single(); if(ie||!invite) throw new Error('Convite não encontrado')
  if(invite.accepted_at||invite.approved_at||invite.revoked_at||invite.rejected_at) throw new Error('Este pedido já foi tratado')
  const now=new Date().toISOString()
  if(action==='revoke'){
    if(invite.user_id){await admin.from('profiles').update({active:false}).eq('id',invite.user_id).neq('role','admin')}
    const {error:er}=await admin.from('team_invitations').update({revoked_at:now}).eq('id',id); if(er) throw er
    return new Response(JSON.stringify({ok:true,status:'revoked'}),{headers:{...cors,'Content-Type':'application/json'}})
  }
  if(!invite.submitted_at||!invite.user_id) throw new Error('Este convite ainda não foi submetido pelo utilizador')
  if(action==='approve'){
    const {error:e1}=await admin.from('profiles').update({active:true}).eq('id',invite.user_id); if(e1) throw e1
    const {error:e2}=await admin.from('team_invitations').update({accepted_at:now,approved_at:now}).eq('id',id); if(e2) throw e2
    return new Response(JSON.stringify({ok:true,status:'approved'}),{headers:{...cors,'Content-Type':'application/json'}})
  }
  await admin.from('profiles').update({active:false}).eq('id',invite.user_id).neq('role','admin')
  const {error:e3}=await admin.from('team_invitations').update({revoked_at:now,rejected_at:now}).eq('id',id); if(e3) throw e3
  return new Response(JSON.stringify({ok:true,status:'rejected'}),{headers:{...cors,'Content-Type':'application/json'}})
 }catch(e){return new Response(JSON.stringify({ok:false,error:e?.message||'Erro'}),{status:400,headers:{...cors,'Content-Type':'application/json'}})}
})