import {fail} from './icloud.mjs';
const base='https://www.googleapis.com/calendar/v3/';
export async function googlePreview(service,userId,req,body){
 let {data:c,error}=await service.from('calendar_connections').select('access_token,token_expires_at').eq('user_id',userId).eq('provider','google').maybeSingle();
 if(error||!c?.access_token)throw fail('Ainda não tens uma conta Google autorizada. A ligação independente de novas contas está em preparação.',409);
 if(!c.token_expires_at||Date.parse(c.token_expires_at)<Date.now()+120000){
 const refresh=await fetch(Deno.env.get('SUPABASE_URL')+'/functions/v1/google-calendar-token-refresh',{method:'POST',headers:{Authorization:req.headers.get('Authorization'),apikey:Deno.env.get('SUPABASE_ANON_KEY'),'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(12000)});
 const result=await refresh.json().catch(()=>({}));if(!refresh.ok||!result.ok)throw fail(result.server_config_required?'Falta configurar a autorização Google no servidor. Nenhuma data foi alterada.':'A autorização Google anterior expirou ou deixou de ser válida. A nova ligação está em preparação.',409);
 const r=await service.from('calendar_connections').select('access_token,token_expires_at').eq('user_id',userId).eq('provider','google').maybeSingle();c=r.data;if(r.error||!c?.access_token)throw fail('Não foi possível renovar a autorização Google.',502);
 }
 async function get(path,params){const url=new URL(path,base);for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));const r=await fetch(url,{headers:{Authorization:'Bearer '+c.access_token},redirect:'error',signal:AbortSignal.timeout(12000)});if(!r.ok)throw fail('O Google recusou a consulta do calendário (HTTP '+r.status+').',502);return await r.json();}
 async function calendars(){let pageToken,rows=[];for(let page=0;page<4;page++){const r=await get('users/me/calendarList',{maxResults:100,showHidden:true,...(pageToken?{pageToken}:{})});rows.push(...(r.items||[]).filter(x=>x.accessRole!=='freeBusyReader').map(x=>({id:x.id,name:x.summaryOverride||x.summary||'Sem nome'})));pageToken=r.nextPageToken;if(!pageToken)break;}return rows.sort((a,b)=>a.name.localeCompare(b.name));}
 const list=await calendars();if(body.action==='list')return {ok:true,calendars:list};const selected=list.find(c=>c.id===body.calendar);if(!selected)throw fail('O calendário não está disponível nesta conta Google.',404);
 const r=await get('calendars/'+encodeURIComponent(selected.id)+'/events',{timeMin:new Date(Date.now()-30*86400000).toISOString(),timeMax:new Date(Date.now()+365*86400000).toISOString(),singleEvents:true,orderBy:'startTime',showDeleted:false,maxResults:200});
 const events=(r.items||[]).filter(e=>e.status!=='cancelled'&&e.start&&(e.start.date||e.start.dateTime)).map(e=>({title:e.summary||'Sem título',start:e.start.dateTime||e.start.date,allDay:!!e.start.date,zone:e.start.timeZone||null,location:e.location||''}));return {ok:true,calendar:selected.name,events,total:events.length,more:!!r.nextPageToken,skipped:0,period:'Últimos 30 dias e próximos 12 meses'};
}
