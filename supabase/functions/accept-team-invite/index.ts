import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS') return new Response('ok',{headers:cors})
 try{
  const url=Deno.env.get('SUPABASE_URL')!,service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const admin=createClient(url,service),body=await req.json()
  const token=String(body.token||'').trim(),full_name=String(body.full_name||'').trim(),password=String(body.password||'')
  if(!token||!full_name||password.length<8) throw new Error('Dados incompletos. A password deve ter pelo menos 8 caracteres.')
  const {data:invite,error:ie}=await admin.from('team_invitations').select('*').eq('token',token).single()
  if(ie||!invite) throw new Error('Convite inválido')
  if(invite.accepted_at||invite.approved_at||invite.revoked_at||invite.rejected_at) throw new Error('Este convite já não está disponível')
  if(invite.submitted_at) throw new Error('Este pedido já foi enviado para validação do administrador')
  if(new Date(invite.expires_at).getTime()<Date.now()) throw new Error('Este convite expirou')
  const {data:created,error:ce}=await admin.auth.admin.createUser({email:invite.email,password,email_confirm:true,user_metadata:{full_name}})
  if(ce||!created.user) throw ce||new Error('Não foi possível criar a conta')
  const {error:pe}=await admin.from('profiles').upsert({id:created.user.id,full_name,email:invite.email,phone:body.phone||null,nif:body.nif||null,identification_number:body.identification_number||null,role:'partner',permissions:{team_manage:false,artists_manage:true,files_manage:true,concerts_manage:true,financials_view:true,documents_manage:true},active:false,owner_partner_id:null})
  if(pe){await admin.auth.admin.deleteUser(created.user.id);throw pe}
  const now=new Date().toISOString()
  const {error:ue}=await admin.from('team_invitations').update({user_id:created.user.id,submitted_at:now}).eq('id',invite.id)
  if(ue){await admin.from('profiles').delete().eq('id',created.user.id);await admin.auth.admin.deleteUser(created.user.id);throw ue}
  return new Response(JSON.stringify({ok:true,pending_approval:true,email:invite.email}),{headers:{...cors,'Content-Type':'application/json'}})
 }catch(e){return new Response(JSON.stringify({ok:false,error:e?.message||'Erro'}),{status:400,headers:{...cors,'Content-Type':'application/json'}})}
})