import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
const json=(body:any,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}})
const env=(...names:string[])=>{for(const n of names){const v=Deno.env.get(n);if(v)return v}return ''}
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors})
 try{
  const auth=req.headers.get('Authorization');if(!auth)return json({ok:false,error:'Sessão em falta'},401)
  const url=Deno.env.get('SUPABASE_URL')!,anon=Deno.env.get('SUPABASE_ANON_KEY')!,service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const caller=createClient(url,anon,{global:{headers:{Authorization:auth}}});const {data:{user},error:ue}=await caller.auth.getUser();if(ue||!user)return json({ok:false,error:'Sessão inválida'},401)
  const admin=createClient(url,service);const {data:activeProfile}=await admin.from('profiles').select('active').eq('id',user.id).maybeSingle();if(!activeProfile?.active)throw new Error('Conta inativa');;const {data:conn,error:ce}=await admin.from('calendar_connections').select('*').eq('user_id',user.id).eq('provider','google').maybeSingle();if(ce)throw ce
  if(!conn?.access_token)return json({ok:false,error:'Google Calendar não está ligado',reconnect_required:true},400)
  const expires=conn.token_expires_at?new Date(conn.token_expires_at).getTime():0
  if(expires>Date.now()+120000)return json({ok:true,refreshed:false,token_expires_at:conn.token_expires_at})
  if(!conn.refresh_token)return json({ok:false,error:'A ligação Google não tem refresh token. É necessário autorizar uma última vez.',reconnect_required:true},401)
  const clientId=env('GOOGLE_CLIENT_ID','GOOGLE_OAUTH_CLIENT_ID','GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID')
  const clientSecret=env('GOOGLE_CLIENT_SECRET','GOOGLE_OAUTH_CLIENT_SECRET','GOTRUE_EXTERNAL_GOOGLE_SECRET')
  if(!clientId)return json({ok:false,error:'Falta configurar GOOGLE_CLIENT_ID no servidor.',server_config_required:true},500)
  const params=new URLSearchParams({grant_type:'refresh_token',refresh_token:String(conn.refresh_token),client_id:clientId});if(clientSecret)params.set('client_secret',clientSecret)
  const rr=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:params});const text=await rr.text();let tok:any={};try{tok=JSON.parse(text)}catch{}
  if(!rr.ok||!tok.access_token){const invalid=tok?.error==='invalid_grant';return json({ok:false,error:invalid?'A autorização Google foi revogada. É necessário autorizar novamente uma vez.':'Não foi possível renovar automaticamente o Google Calendar.',reconnect_required:invalid,google_error:tok?.error||null},invalid?401:502)}
  const expiresIn=Math.max(60,Number(tok.expires_in||3600)-60);const patch:any={access_token:String(tok.access_token),token_expires_at:new Date(Date.now()+expiresIn*1000).toISOString(),updated_at:new Date().toISOString()};if(tok.refresh_token)patch.refresh_token=String(tok.refresh_token);if(tok.scope)patch.scopes=String(tok.scope)
  const {error:up}=await admin.from('calendar_connections').update(patch).eq('user_id',user.id).eq('provider','google');if(up)throw up
  return json({ok:true,refreshed:true,token_expires_at:patch.token_expires_at})
 }catch(e){return json({ok:false,error:(e as any)?.message||String(e)},400)}
})