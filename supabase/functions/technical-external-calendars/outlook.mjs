// Microsoft Graph delegated, read-only client. Tokens stay on the server.
// A complete bounded snapshot is required; incomplete pages never advance sync.
import {normalizeInstant,normalizeAllDay,zonedParts,validWindow,ianaZone} from './time.mjs';
const ROOT='https://graph.microsoft.com/v1.0/';
const fail=(message,status=502,retryMinutes=5)=>Object.assign(Error(message),{status,retryMinutes});
const text=(x,max)=>typeof x==='string'?x.slice(0,max):'';
export function graphPage(value,expected){
 let u;try{u=new URL(value,ROOT)}catch{throw fail('Endereço Microsoft inesperado.')}
 if(u.origin!=='https://graph.microsoft.com'||u.protocol!=='https:'||u.username||u.password||u.hash||u.pathname!==expected)throw fail('Endereço Microsoft inesperado.');
 return u;
}
export function normalizeOutlookEvent(e){
 if(!e||typeof e.id!=='string'||!e.id||e.id.length>1024)throw fail('Evento Microsoft sem identidade válida.');
 const id=e.id;
 if(e.isCancelled===true)return {id,cancelled:true};
 if(!e.start?.dateTime||!e.end?.dateTime)throw fail('Evento Microsoft sem datas.');
 const allDay=e.isAllDay===true;
 let start=normalizeInstant(e.start.dateTime,e.start.timeZone),end=normalizeInstant(e.end.dateTime,e.end.timeZone);
 if(allDay){
  // The endpoint is requested in UTC. Reconstruct the originating calendar
  // date to avoid shifting all-day events to the previous day.
  const zone=e.originalStartTimeZone||e.start.timeZone;
  start=normalizeAllDay(zonedParts(Date.parse(start),zone).date);
  end=normalizeAllDay(zonedParts(Date.parse(end),zone).date);
 }
 if(end<=start)throw fail('Evento Microsoft com duração inválida.');
 return {id,cancelled:false,title:text(e.subject,500)||'Sem título',start,end,allDay,zone:allDay?ianaZone(e.originalStartTimeZone||e.start.timeZone):'UTC',location:text(e.location?.displayName,500)};
}
export function createOutlookClient(accessToken,request=fetch){
 if(typeof accessToken!=='string'||!accessToken)throw fail('Autorização Microsoft em falta.',401,60);
 async function pages(path,params){
  const first=new URL(path,ROOT),expected=first.pathname;
  for(const [k,v] of Object.entries(params))first.searchParams.set(k,String(v));
  let next=first.href,rows=[],seen=new Set();
  for(let page=0;page<100;page++){
   const url=graphPage(next,expected);if(seen.has(url.href))throw fail('Paginação Microsoft incompleta.');seen.add(url.href);
   let res;try{res=await request(url,{method:'GET',headers:{Authorization:'Bearer '+accessToken,Accept:'application/json',Prefer:'outlook.timezone="UTC", IdType="ImmutableId"'},redirect:'error',signal:AbortSignal.timeout(12000)})}catch{throw fail('Microsoft temporariamente indisponível.')}
   if(!res.ok){
    if(res.status===401||res.status===403)throw fail('Acesso Microsoft não autorizado.',res.status,60);
    if(res.status===429||res.status>=500)throw fail('Microsoft temporariamente indisponível.',503,Math.max(5,Math.min(60,Math.ceil((Number(res.headers.get('Retry-After'))||0)/60))));
    throw fail('Não foi possível consultar a agenda Microsoft.',res.status);
   }
   const data=await res.json();if(!Array.isArray(data.value))throw fail('Resposta Microsoft inválida.');
   rows.push(...data.value);if(rows.length>20000)throw fail('Agenda demasiado grande para uma consulta segura.',413);
   next=data['@odata.nextLink'];if(!next)return rows;
   if(typeof next!=='string')throw fail('Paginação Microsoft inválida.');
  }
  throw fail('Paginação Microsoft incompleta.');
 }
 async function discover(){
  const rows=await pages('me/calendars',{'$select':'id,name,canEdit,canViewPrivateItems,owner','$top':100});
  return rows.filter(x=>typeof x.id==='string'&&x.id&&x.id.length<=800).map(x=>({id:x.id,name:text(x.name,300)||'Sem nome',canEdit:x.canEdit===true})).sort((a,b)=>a.name.localeCompare(b.name));
 }
 async function events(calendarId,start,end){
  const window=validWindow(start,end),calendar=(await discover()).find(x=>x.id===calendarId);if(!calendar)throw fail('Calendário Microsoft indisponível.',404,60);
  const items=await pages('me/calendars/'+encodeURIComponent(calendar.id)+'/calendarView',{startDateTime:window.start,endDateTime:window.end,'$top':100,'$select':'id,subject,start,end,isAllDay,isCancelled,originalStartTimeZone,location'});
  const byId=new Map();for(const e of items){const event=normalizeOutlookEvent(e);if(byId.has(event.id)&&JSON.stringify(byId.get(event.id))!==JSON.stringify(event))throw fail('Evento Microsoft repetido com dados divergentes.');byId.set(event.id,event);}
  return {calendar:calendar.name,events:[...byId.values()],complete:true,window};
 }
 return {discover,events};
}
