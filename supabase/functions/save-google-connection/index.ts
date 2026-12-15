import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors})
 try{
  const auth=req.headers.get('Authorization'); if(!auth) throw new Error('Sessão em falta')
  const url=Deno.env.get('SUPABASE_URL')!, anon=Deno.env.get('SUPABASE_ANON_KEY')!, service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const caller=createClient(url,anon,{global:{headers:{Authorization:auth}}})
  const {data:{user},error:ue}=await caller.auth.getUser(); if(ue||!user) throw new Error('Sessão inválida')
  const body=await req.json(); const access=String(body?.access_token||''); const incomingRefresh=String(body?.refresh_token||'')
  if(!access) throw new Error('Token Google em falta')
  const ti=await fetch('https://oauth2.googleapis.com/tokeninfo?access_token='+encodeURIComponent(access)); if(!ti.ok) throw new Error('Token Google inválido')
  const j=await ti.json(); const email=j.email||user.email||''; const expires=Number(j.expires_in||3000); const scope=String(j.scope||'')
  const scopes=new Set(scope.split(/\s+/).filter(Boolean));
  const hasCalendar=scopes.has('https://www.googleapis.com/auth/calendar.events')||scopes.has('https://www.googleapis.com/auth/calendar')
  const hasGmailSend=scopes.has('https://www.googleapis.com/auth/gmail.send')
  const admin=createClient(url,service);const {data:activeProfile}=await admin.from('profiles').select('active').eq('id',user.id).maybeSingle();if(!activeProfile?.active)throw new Error('Conta inativa');
  const {data:existing}=await admin.from('calendar_connections').select('refresh_token,sync_enabled,gmail_send_enabled').eq('user_id',user.id).eq('provider','google').maybeSingle()
  const refresh=incomingRefresh||existing?.refresh_token||null
  const row={user_id:user.id,provider:'google',google_account_email:email,calendar_id:'primary',sync_enabled:hasCalendar||!!existing?.sync_enabled,gmail_send_enabled:hasGmailSend||!!existing?.gmail_send_enabled,access_token:access,refresh_token:refresh,token_expires_at:new Date(Date.now()+Math.max(60,expires-60)*1000).toISOString(),scopes:scope,updated_at:new Date().toISOString(),google_connected_at:new Date().toISOString()}
  const {error}=await admin.from('calendar_connections').upsert(row,{onConflict:'user_id'}); if(error) throw error
  return new Response(JSON.stringify({ok:true,email,calendar:row.sync_enabled,gmail_send:row.gmail_send_enabled,has_refresh:!!refresh}),{headers:{...cors,'Content-Type':'application/json'}})
 }catch(e){return new Response(JSON.stringify({ok:false,error:e?.message||String(e)}),{status:400,headers:{...cors,'Content-Type':'application/json'}})}
})