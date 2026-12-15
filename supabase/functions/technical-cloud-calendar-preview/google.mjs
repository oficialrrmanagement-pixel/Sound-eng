import {fail} from './icloud.mjs';
import {seal,open,sha,isToken} from './oauth/crypto.mjs';
const base='https://www.googleapis.com/calendar/v3/';
export async function googleAccountToken(service,userId,accountId,{force=false,request=fetch}={}){
 if(typeof accountId!=='string'||!/^([a-f0-9-]{36})$/i.test(accountId))throw fail('Conta inválida.');
 const r=await service.from('technical_cloud_accounts').select('id,user_id,account_key,credentials_ciphertext').eq('id',accountId).eq('provider','google').eq('user_id',userId).maybeSingle();
 if(r.error)throw Object.assign(fail('Não foi possível consultar a autorização Google. Tentaremos novamente.',503),{retryMinutes:5});
 if(!r.data)throw fail('Conta Google não encontrada.',404);
 const row=r.data,key=Deno.env.get('TECHNICAL_CLOUD_KEY')||Deno.env.get('GOOGLE_CLIENT_SECRET');let token;
 try{token=await open(key,userId,row.account_key,row.credentials_ciphertext)}catch{throw fail('A autorização tem de ser renovada.',409)}
 if(force||!token.expires_at||token.expires_at<Date.now()+120000){
  let refresh;try{refresh=await request('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:Deno.env.get('GOOGLE_CLIENT_ID'),client_secret:Deno.env.get('GOOGLE_CLIENT_SECRET'),grant_type:'refresh_token',refresh_token:token.refresh_token}),redirect:'error',signal:AbortSignal.timeout(12000)});}catch{throw Object.assign(fail('Google temporariamente indisponível. Tentaremos novamente.',503),{retryMinutes:5});}
  const t=await refresh.json().catch(()=>({}));
  if(!refresh.ok||!t.access_token){
   if(t.error==='invalid_grant'||t.error==='interaction_required')throw Object.assign(fail('A autorização Google expirou ou foi revogada. Liga novamente esta conta.',409),{retryMinutes:60});
   if(t.error==='invalid_client'||t.error==='unauthorized_client')throw Object.assign(fail('A ligação Google necessita de revisão no servidor.',503),{retryMinutes:60});
   throw Object.assign(fail('Google temporariamente indisponível. Tentaremos novamente.',503),{retryMinutes:Math.max(5,Math.min(60,Math.ceil((Number(refresh.headers.get('Retry-After'))||0)/60)))});
  }
  token={...token,access_token:t.access_token,refresh_token:t.refresh_token||token.refresh_token,expires_at:Date.now()+Math.max(60,Number(t.expires_in||3600)-60)*1000};
  const box=await seal(key,userId,row.account_key,token);
  const saved=await service.from('technical_cloud_accounts').update({credentials_ciphertext:box,updated_at:new Date().toISOString()}).eq('id',row.id).eq('user_id',userId).eq('credentials_ciphertext',row.credentials_ciphertext);
  if(saved.error)throw Object.assign(fail('Não foi possível guardar a renovação. Tentaremos novamente.',503),{retryMinutes:5});
 }
 return token.access_token;
}
export async function googlePreview(service,userId,req,body){
 let c,error; if(body.accountId){c={access_token:await googleAccountToken(service,userId,body.accountId)};}else {const legacy=await service.from('calendar_connections').select('access_token,token_expires_at').eq('user_id',userId).eq('provider','google').maybeSingle(); c=legacy.data;error=legacy.error;
 if(error||!c?.access_token)throw fail('Ainda não tens uma conta Google autorizada. A ligação independente de novas contas está em preparação.',409);
 if(!c.token_expires_at||Date.parse(c.token_expires_at)<Date.now()+120000){
 const refresh=await fetch(Deno.env.get('SUPABASE_URL')+'/functions/v1/google-calendar-token-refresh',{method:'POST',headers:{Authorization:req.headers.get('Authorization'),apikey:Deno.env.get('SUPABASE_ANON_KEY'),'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(12000)});
 const result=await refresh.json().catch(()=>({}));if(!refresh.ok||!result.ok)throw fail(result.server_config_required?'Falta configurar a autorização Google no servidor. Nenhuma data foi alterada.':'A autorização Google anterior expirou ou deixou de ser válida. A nova ligação está em preparação.',409);
 const r=await service.from('calendar_connections').select('access_token,token_expires_at').eq('user_id',userId).eq('provider','google').maybeSingle();c=r.data;if(r.error||!c?.access_token)throw fail('Não foi possível renovar a autorização Google.',502);
 }
 }
 async function get(path,params){const url=new URL(path,base);for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));const r=await fetch(url,{headers:{Authorization:'Bearer '+c.access_token},redirect:'error',signal:AbortSignal.timeout(12000)});if(!r.ok)throw fail('O Google recusou a consulta do calendário (HTTP '+r.status+').',502);return await r.json();}
 async function calendars(){let pageToken,rows=[];for(let page=0;page<20;page++){const r=await get('users/me/calendarList',{maxResults:100,showHidden:true,...(pageToken?{pageToken}:{})});rows.push(...(r.items||[]).filter(x=>x.accessRole!=='freeBusyReader').map(x=>({id:x.id,name:x.summaryOverride||x.summary||'Sem nome',zone:x.timeZone||null})));pageToken=r.nextPageToken;if(!pageToken)break;}return rows.sort((a,b)=>a.name.localeCompare(b.name));}
 const list=await calendars();if(body.action==='list')return {ok:true,calendars:list.map(({id,name})=>({id,name}))};const selected=list.find(c=>c.id===body.calendar);if(!selected)throw fail('O calendário não está disponível nesta conta Google.',404);
 if(body.action==='link'){
 if(!body.accountId||typeof body.artistId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.artistId)||!['FOH','ROH','FOH + ROH'].includes(body.position))throw fail('Seleciona a conta e o artista.');
 const link=await service.rpc('technical_calendar_link',{p_user_id:userId,p_account_id:body.accountId,p_artist_id:body.artistId,p_calendar_id:selected.id,p_calendar_name:selected.name,p_timezone:selected.zone||'Europe/Lisbon',p_position:body.position});
 if(link.error)throw fail('Não foi possível associar. Verifica se o artista é teu e se o calendário não está associado a outro artista.',409);
 return {ok:true,link:link.data};
 }
 const r=await get('calendars/'+encodeURIComponent(selected.id)+'/events',{timeMin:new Date(Date.now()-30*86400000).toISOString(),timeMax:new Date(Date.now()+365*86400000).toISOString(),singleEvents:true,orderBy:'startTime',showDeleted:false,maxResults:200});
 const events=await Promise.all((r.items||[]).filter(e=>e.status!=='cancelled'&&e.start&&(e.start.date||e.start.dateTime)).map(async e=>{const event={id:typeof e.id==='string'&&e.id.length<=1024?e.id:null,title:e.summary||'Sem título',start:e.start.dateTime||e.start.date,end:e.end?.dateTime||e.end?.date||null,allDay:!!e.start.date,zone:e.start.timeZone||selected.zone||null,location:e.location||''};return {...event,fingerprint:event.id?await sha(JSON.stringify(event)):null};}));
 if(body.action==='import'){
  if(!body.accountId||!Array.isArray(body.items)||!body.items.length||body.items.length>200||typeof body.artistId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.artistId)||!['FOH','ROH','FOH + ROH'].includes(body.position))throw fail('Seleciona o artista e as datas a importar.');
  const ids=new Set(),chosen=[];for(const item of body.items){if(!item||typeof item.id!=='string'||ids.has(item.id)||!isToken(item.fingerprint))throw fail('Seleção de datas inválida.');ids.add(item.id);const match=events.find(e=>e.id===item.id&&e.fingerprint===item.fingerprint);if(!match)throw fail('Uma ou mais datas mudaram no calendário original. Volta a consultar antes de importar.',409);chosen.push({id:match.id,key:await sha(JSON.stringify([selected.id,match.id])),title:match.title,start:match.start,end:match.end,zone:match.zone,allDay:match.allDay,location:match.location});}
  const out=await service.rpc('technical_import_google_dates',{p_user_id:userId,p_artist_id:body.artistId,p_calendar_id:selected.id,p_work_position:body.position,p_events:chosen});if(out.error)throw fail('Não foi possível guardar a importação (o artista deve pertencer à tua área). Nenhuma data foi alterada.',409);return {ok:true,...out.data};
 }
 return {ok:true,calendar:selected.name,events,total:events.length,more:!!r.nextPageToken,skipped:0,period:'Últimos 30 dias e próximos 12 meses'};
}
