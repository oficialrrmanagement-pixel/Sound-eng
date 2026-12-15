import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
const defaultsFor=(role:string)=>role==='admin'?{team_manage:true,artists_manage:true,files_manage:true,concerts_manage:true,financials_view:true,documents_manage:true}:role==='partner'?{team_manage:false,artists_manage:true,files_manage:true,concerts_manage:true,financials_view:false,documents_manage:false}:{team_manage:false,artists_manage:false,files_manage:false,concerts_manage:false,financials_view:false,documents_manage:false}
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS') return new Response('ok',{headers:cors})
 try{
  const authHeader=req.headers.get('Authorization');if(!authHeader)throw new Error('Sessão em falta')
  const url=Deno.env.get('SUPABASE_URL')!,anon=Deno.env.get('SUPABASE_ANON_KEY')!,service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const caller=createClient(url,anon,{global:{headers:{Authorization:authHeader}}});const {data:{user},error:userErr}=await caller.auth.getUser();if(userErr||!user)throw new Error('Sessão inválida')
  const admin=createClient(url,service);const {data:profile}=await admin.from('profiles').select('role,active').eq('id',user.id).single();if(!profile?.active||profile.role!=='admin')throw new Error('Sem permissão para criar membros')
  const body=await req.json(),email=String(body.email||'').trim().toLowerCase();if(!email||!email.includes('@'))throw new Error('E-mail inválido')
  const role='partner'
  const {data:existing}=await admin.from('profiles').select('id').ilike('email',email).maybeSingle();if(existing)throw new Error('Este e-mail já pertence a um membro da equipa')
  const {data:pending}=await admin.from('team_invitations').select('id').eq('email',email).is('accepted_at',null).is('revoked_at',null).gt('expires_at',new Date().toISOString()).maybeSingle();if(pending)throw new Error('Já existe um convite pendente para este e-mail')
  const technicalPerms={team_manage:false,artists_manage:true,files_manage:true,concerts_manage:true,financials_view:true,documents_manage:true};
const permissions=technicalPerms
  const token=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','')
  const owner_partner_id=null
  const {data,error}=await admin.from('team_invitations').insert({token,email,role,permissions,created_by:user.id,owner_partner_id,expires_at:new Date(Date.now()+7*24*60*60*1000).toISOString()}).select('id,token,email,role,permissions,owner_partner_id,expires_at').single();if(error)throw error
  return new Response(JSON.stringify({ok:true,invitation:data}),{headers:{...cors,'Content-Type':'application/json'}})
 }catch(e){return new Response(JSON.stringify({ok:false,error:e?.message||'Erro'}),{status:400,headers:{...cors,'Content-Type':'application/json'}})}
})