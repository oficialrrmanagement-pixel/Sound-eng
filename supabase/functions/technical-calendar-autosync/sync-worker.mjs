import {googleAccountToken} from './google.mjs';
import {sha} from './oauth/crypto.mjs';
export async function syncPage(service,link,{getToken=googleAccountToken,request=fetch}={}){
 let token=await getToken(service,link.user_id,link.account_id);
 const url=new URL('https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(link.calendar_id)+'/events');
 const params={singleEvents:'true',showDeleted:'true',maxResults:'100',...(link.sync_token?{syncToken:link.sync_token}:{timeMin:link.initial_since}),...(link.page_token?{pageToken:link.page_token}:{})};
 for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 const read=()=>request(url,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(12000)});
 let res=await read();
 if(res.status===401){token=await getToken(service,link.user_id,link.account_id,{force:true,previousToken:token});res=await read();}
 if(res.status===410)return {reset:true};
 if(!res.ok){
 const detail=await res.json().catch(()=>({}));const reasons=(detail?.error?.errors||[]).map(x=>x.reason);
 const limited=res.status===429||reasons.some(x=>['rateLimitExceeded','userRateLimitExceeded','quotaExceeded','calendarUsageLimitsExceeded'].includes(x));
 const denied=!limited&&[401,403,404].includes(res.status);
 const retryAfter=Math.ceil((Number(res.headers.get('Retry-After'))||0)/60);
 const e=new Error(denied?'Acesso ao calendário indisponível. Verifica a autorização no Google.':limited?'Google limitou temporariamente os pedidos. Voltaremos a tentar.':'Não foi possível consultar o Google. Voltaremos a tentar.');
 e.retryMinutes=denied?60:Math.max(5,Math.min(60,retryAfter));throw e;
 }
 const data=await res.json();
 if(!data.nextPageToken&&!data.nextSyncToken)throw Error('O Google não concluiu a página. Voltaremos a tentar.');
 const events=await Promise.all((data.items||[]).filter(e=>typeof e.id==='string'&&e.id.length<=1024&&(e.status==='cancelled'||e.start?.date||e.start?.dateTime)).map(async e=>({id:e.id,key:await sha(JSON.stringify([link.calendar_id,e.id])),cancelled:e.status==='cancelled',title:e.summary||'Sem título',start:e.start?.dateTime||e.start?.date||null,end:e.end?.dateTime||e.end?.date||null,allDay:!!e.start?.date,zone:e.start?.timeZone||data.timeZone||link.timezone,location:e.location||''})));
 const r=await service.rpc('technical_calendar_apply',{p_id:link.id,p_lease:link.lease_id,p_events:events,p_next_page:data.nextPageToken||null,p_next_sync:data.nextPageToken?null:data.nextSyncToken});
 if(r.error)throw Error('Não foi possível guardar a página. Voltaremos a tentar.');
 return r.data;
}
