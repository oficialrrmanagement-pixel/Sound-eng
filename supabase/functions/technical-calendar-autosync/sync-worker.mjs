import {googleAccountToken} from './google.mjs';
import {sha} from './oauth/crypto.mjs';
export async function syncPage(service,link,{getToken=googleAccountToken,request=fetch}={}){
 const token=await getToken(service,link.user_id,link.account_id);
 const url=new URL('https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(link.calendar_id)+'/events');
 const params={singleEvents:'true',showDeleted:'true',maxResults:'100',...(link.sync_token?{syncToken:link.sync_token}:{timeMin:link.initial_since}),...(link.page_token?{pageToken:link.page_token}:{})};
 for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 const res=await request(url,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(12000)});
 if(res.status===410)return {reset:true};
 if(!res.ok){const e=new Error(res.status===401||res.status===403||res.status===404?'Acesso ao calendário indisponível. Verifica a autorização no Google.':'Não foi possível consultar o Google. Voltaremos a tentar.');e.retryMinutes=res.status===401||res.status===403||res.status===404?60:10;throw e;}
 const data=await res.json();
 if(!data.nextPageToken&&!data.nextSyncToken)throw Error('O Google não concluiu a página. Voltaremos a tentar.');
 const events=await Promise.all((data.items||[]).filter(e=>typeof e.id==='string'&&e.id.length<=1024&&(e.status==='cancelled'||e.start?.date||e.start?.dateTime)).map(async e=>({id:e.id,key:await sha(JSON.stringify([link.calendar_id,e.id])),cancelled:e.status==='cancelled',title:e.summary||'Sem título',start:e.start?.dateTime||e.start?.date||null,end:e.end?.dateTime||e.end?.date||null,allDay:!!e.start?.date,zone:e.start?.timeZone||data.timeZone||link.timezone,location:e.location||''})));
 const r=await service.rpc('technical_calendar_apply',{p_id:link.id,p_lease:link.lease_id,p_events:events,p_next_page:data.nextPageToken||null,p_next_sync:data.nextPageToken?null:data.nextSyncToken});
 if(r.error)throw Error('Não foi possível guardar a página. Voltaremos a tentar.');
 return r.data;
}
