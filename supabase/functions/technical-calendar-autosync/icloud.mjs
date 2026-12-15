import { DOMParser } from 'npm:@xmldom/xmldom@0.9.12';
import ICAL from 'npm:ical.js@2.2.1';
const DAV='DAV:', CAL='urn:ietf:params:xml:ns:caldav';
export const root='https://caldav.icloud.com/';
export const fail=(message,status=400)=>Object.assign(new Error(message),{status});
export function appleUrl(value,base=root){
 let u;try{u=new URL(value,base)}catch{throw fail('Endereço de calendário inválido.',502)}
 if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||!(/^(?:caldav|p\d{1,3}-caldav)\.icloud\.com$/i.test(u.hostname)))throw fail('O serviço devolveu um endereço inesperado.',502);
 return u.href;
}
const xml=(n)=>`<?xml version="1.0" encoding="UTF-8"?>${n}`;
const prop=(s)=>xml(`<d:propfind xmlns:d="DAV:" xmlns:c="${CAL}"><d:prop>${s}</d:prop></d:propfind>`);
const direct=(n,ns,name)=>Array.from(n?.childNodes||[]).filter(x=>x.nodeType===1&&x.namespaceURI===ns&&x.localName===name);
function parse(body){if(/<!DOCTYPE|<!ENTITY/i.test(body))throw fail('Resposta de calendário inválida.',502);let doc;try{doc=new DOMParser().parseFromString(body,'application/xml')}catch{throw fail('Resposta de calendário inválida.',502)};if(doc.documentElement?.localName!=='multistatus'||doc.documentElement?.namespaceURI!==DAV)throw fail('Resposta de calendário inesperada.',502);return direct(doc.documentElement,DAV,'response');}
const props=(r)=>direct(r,DAV,'propstat').filter(p=>/\s200(?:\s|$)/.test(direct(p,DAV,'status')[0]?.textContent||'')).flatMap(p=>direct(p,DAV,'prop'));
const field=(p,ns,local)=>p.flatMap(x=>direct(x,ns,local))[0];
const hrefs=(p,ns,local)=>direct(field(p,ns,local),DAV,'href').map(x=>x.textContent.trim()).filter(Boolean);
async function bounded(response){const reader=response.body?.getReader();if(!reader)return '';let size=0;const chunks=[];try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>2_000_000)throw fail('Calendário demasiado grande para esta pré-visualização.',413);chunks.push(r.value)}}finally{await reader.cancel().catch(()=>{})}const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}return new TextDecoder().decode(bytes);}
export function createAppleClient(email,password,fetcher=fetch){
 const auth='Basic '+btoa(String.fromCharCode(...new TextEncoder().encode(`${email}:${password}`)));
 async function request(url,method,depth,body){let target=appleUrl(url);for(let n=0;n<5;n++){
  let res;try{res=await fetcher(target,{method,headers:{Authorization:auth,Depth:String(depth),'Content-Type':'application/xml; charset=utf-8',Accept:'application/xml'},body,redirect:'manual',signal:AbortSignal.timeout(12000)})}catch{throw fail('O iCloud não respondeu. Tenta novamente mais tarde.',502)};
  if([301,302,307,308].includes(res.status)){const location=res.headers.get('location');await res.body?.cancel();if(!location)throw fail('Redirecionamento de calendário inválido.',502);target=appleUrl(location,target);continue;}
  if(res.status===401||res.status===403){await res.body?.cancel();throw fail('O iCloud recusou o acesso. Confirma o e-mail Apple e a palavra-passe específica da aplicação.',401)}
  if(res.status!==207){await res.body?.cancel();throw fail('O iCloud não devolveu a lista de calendários (HTTP '+res.status+').',502)};
  return {url:target,rows:parse(await bounded(res))};
 }throw fail('Demasiados redirecionamentos do iCloud.',502)}
 async function discover(){
  const r=await request(root,'PROPFIND',0,prop('<d:current-user-principal/>'));
  const p=r.rows.flatMap(x=>hrefs(props(x),DAV,'current-user-principal'))[0];if(!p)throw fail('O iCloud não devolveu a conta de calendário.',502);
  const principal=await request(appleUrl(p,r.url),'PROPFIND',0,prop('<c:calendar-home-set/>'));
  const homes=principal.rows.flatMap(x=>hrefs(props(x),CAL,'calendar-home-set'));if(!homes.length)throw fail('Não foi encontrada uma área de calendários iCloud.',502);
  const calendars=new Map();for(const home of homes.slice(0,5)){
   const result=await request(appleUrl(home,principal.url),'PROPFIND',1,prop('<d:displayname/><d:resourcetype/><c:supported-calendar-component-set/><d:current-user-privilege-set/>'));
   for(const row of result.rows){const p=props(row),type=field(p,DAV,'resourcetype');if(!direct(type,CAL,'calendar').length)continue;const components=field(p,CAL,'supported-calendar-component-set');if(components&&!direct(components,CAL,'comp').some(c=>c.getAttribute('name')==='VEVENT'))continue;
    const h=direct(row,DAV,'href')[0]?.textContent.trim();if(!h)continue;const id=appleUrl(h,result.url),name=field(p,DAV,'displayname')?.textContent.trim()||'Calendário sem nome';calendars.set(id,{id,name:name.slice(0,200)});}
  }return [...calendars.values()].slice(0,200).sort((a,b)=>a.name.localeCompare(b.name));
 }
 async function events(calendar){
 const list=await discover();const chosen=list.find(x=>x.id===calendar);if(!chosen)throw fail('O calendário não está disponível nesta conta.',404);
 const start=new Date(Date.now()-30*86400000),end=new Date(Date.now()+365*86400000),stamp=d=>d.toISOString().replace(/[-:]|\.\d{3}/g,'');
 const q=xml(`<c:calendar-query xmlns:d="DAV:" xmlns:c="${CAL}"><d:prop><c:calendar-data><c:expand start="${stamp(start)}" end="${stamp(end)}"/></c:calendar-data></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(start)}" end="${stamp(end)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`);
 const r=await request(chosen.id,'REPORT',1,q),events=[];let skipped=0;for(const row of r.rows){const data=field(props(row),CAL,'calendar-data')?.textContent;if(!data)continue;try{const comp=new ICAL.Component(ICAL.parse(data));for(const e of comp.getAllSubcomponents('vevent')){const event=new ICAL.Event(e);const t=event.startDate;if(!t){skipped++;continue;}const startString=t.toString();events.push({title:(event.summary||'Sem título').slice(0,250),start:startString,allDay:!!t.isDate,zone:t.zone?.tzid||null,location:(event.location||'').slice(0,200)});}}catch{skipped++}}
 events.sort((a,b)=>a.start.localeCompare(b.start));return {calendar:chosen.name,events:events.slice(0,200),total:events.length,skipped,period:'Últimos 30 dias e próximos 12 meses'};
 }
 return {discover,events};
}
