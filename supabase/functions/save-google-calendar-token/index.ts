import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors={
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods':'POST, OPTIONS'
}

Deno.serve(async(req)=>{
  if(req.method==='OPTIONS') return new Response('ok',{headers:cors})
  try{
    const auth=req.headers.get('Authorization')
    if(!auth) throw new Error('Sessão em falta')
    const supaUrl=Deno.env.get('SUPABASE_URL')!
    const anon=Deno.env.get('SUPABASE_ANON_KEY')!
    const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const caller=createClient(supaUrl,anon,{global:{headers:{Authorization:auth}}})
    const {data:{user},error:ue}=await caller.auth.getUser()
    if(ue||!user) throw new Error('Sessão inválida')
    const body=await req.json()
    const access=String(body?.access_token||'')
    const refresh=String(body?.refresh_token||'')
    if(!access) throw new Error('Token Google em falta')

    let email=user.email||'',expires=3000,scope=''
    const ti=await fetch('https://oauth2.googleapis.com/tokeninfo?access_token='+encodeURIComponent(access))
    if(!ti.ok) throw new Error('Token Google inválido')
    const j=await ti.json()
    email=j.email||email
    expires=Number(j.expires_in||expires)
    scope=String(j.scope||'')

    const scopes=new Set(scope.split(/\s+/).filter(Boolean))
    const hasCalendar=scopes.has('https://www.googleapis.com/auth/calendar.events') || scopes.has('https://www.googleapis.com/auth/calendar')
    if(!hasCalendar){
      return new Response(JSON.stringify({ok:false,error:'Token sem permissão de Google Calendar'}),{status:403,headers:{...cors,'Content-Type':'application/json'}})
    }

    const admin=createClient(supaUrl,service);const {data:activeProfile}=await admin.from('profiles').select('active').eq('id',user.id).maybeSingle();if(!activeProfile?.active)throw new Error('Conta inativa');
    const row={
      user_id:user.id,provider:'google',google_account_email:email,calendar_id:'primary',sync_enabled:true,
      access_token:access,refresh_token:refresh||null,token_expires_at:new Date(Date.now()+Math.max(60,expires-60)*1000).toISOString(),scopes:scope,updated_at:new Date().toISOString()
    }
    const {error}=await admin.from('calendar_connections').upsert(row,{onConflict:'user_id'})
    if(error) throw error
    return new Response(JSON.stringify({ok:true,email}),{headers:{...cors,'Content-Type':'application/json'}})
  }catch(e){
    return new Response(JSON.stringify({ok:false,error:e?.message||String(e)}),{status:400,headers:{...cors,'Content-Type':'application/json'}})
  }
})