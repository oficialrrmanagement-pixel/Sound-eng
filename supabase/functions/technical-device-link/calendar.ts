import ICAL from "npm:ical.js@2.2.1";
export const BASE="https://fnuchugrbwvmmtfbpboa.supabase.co/functions/v1/technical-device-caldav/";
export const esc=(s)=>String(s??'').replace(/[<>&"']/g,x=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&apos;"}[x]));
export const html=esc;
export const uidOk=(s)=>typeof s==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export const resourceOk=(s)=>typeof s==='string'&&s.length<=180&&/^[A-Za-z0-9_@.+-]+\.ics$/i.test(s);
export async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('')}
export function newSecret(){return Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x=>x.toString(16).padStart(2,'0')).join('')}
export const escapeIcs=(s)=>String(s??'').replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
export const stamp=(s)=>new Date(s).toISOString().replace(/[-:]|\.\d{3}/g,'');
function foldLine(line){let result='',n=0;for(const c of line){let size=new TextEncoder().encode(c).length;if(n+size>75){result+='\r\n ';n=1}result+=c;n+=size}return result}
export function eventIcs({uid,title,start,end,location='',updated_at,status='CONFIRMED',url,all_day=false}) {
 const startDate=new Date(start);const endDate=new Date(end);
 if(!Number.isFinite(+startDate)||!Number.isFinite(+endDate)||endDate<=startDate)throw Error('Horário inválido');
 const lisbonDate=d=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Lisbon',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(d)).map(p=>[p.type,p.value]));return parts.year+parts.month+parts.day};
 const isMidnight=d=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Lisbon',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(d))==='00:00:00';
 const dateOnly=all_day&&isMidnight(start)&&isMidnight(end)&&lisbonDate(start)!==lisbonDate(end);
 return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Team Duck//Technical Calendar//PT','CALSCALE:GREGORIAN','BEGIN:VEVENT','UID:'+escapeIcs(uid),'DTSTAMP:'+stamp(updated_at||new Date()),'LAST-MODIFIED:'+stamp(updated_at||new Date()),dateOnly?'DTSTART;VALUE=DATE:'+lisbonDate(start):'DTSTART:'+stamp(start),dateOnly?'DTEND;VALUE=DATE:'+lisbonDate(end):'DTEND:'+stamp(end),'SUMMARY:'+escapeIcs(title),'LOCATION:'+escapeIcs(location),'STATUS:'+status,...(url?['URL:'+url]:[]),'END:VEVENT','END:VCALENDAR',''].map(foldLine).join('\r\n');
}
function dateInZone(time,zone){
 const desired=Date.UTC(time.year,time.month-1,time.day,time.hour||0,time.minute||0,time.second||0);
 if(zone==='UTC'||zone==='Etc/UTC'||zone==='Z')return new Date(desired);
 if(!zone||zone==='floating')zone='Europe/Lisbon';
 const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 let t=desired;
 for(let i=0;i<4;i++){const p=Object.fromEntries(fmt.formatToParts(new Date(t)).map(x=>[x.type,x.value]));const actual=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);const delta=desired-actual;t+=delta;if(!delta)break}
 return new Date(t)
}
export function parseIcs(raw){
 if(typeof raw!=='string'||new TextEncoder().encode(raw).length>65536)throw Error('Evento demasiado grande');
 const calendar=new ICAL.Component(ICAL.parse(raw));
 if(calendar.name!=='vcalendar')throw Error('Calendário inválido');
 const events=calendar.getAllSubcomponents('vevent');
 if(events.length!==1)throw Error('Apenas um evento por ficheiro');
 const comp=events[0];
 if(comp.hasProperty('rrule')||comp.hasProperty('rdate')||comp.hasProperty('recurrence-id')||comp.hasProperty('exdate'))throw Error('Eventos recorrentes ainda não são suportados');
 const event=new ICAL.Event(comp), start=event.startDate, end=event.endDate;
 if(!start||!end)throw Error('Datas em falta');
 const startTz=comp.getFirstProperty('dtstart')?.getParameter('tzid')||start.zone?.tzid;
 const endTz=comp.getFirstProperty('dtend')?.getParameter('tzid')||end.zone?.tzid||startTz;
 const s=dateInZone(start,startTz),e=dateInZone(end,endTz);
 const uid=String(event.uid||''),title=String(event.summary||'Ocupado').slice(0,250).trim()||'Ocupado',location=String(event.location||'').slice(0,500);
 if(!uid||uid.length>255||!Number.isFinite(+s)||!Number.isFinite(+e)||s>=e)throw Error('Evento inválido');
 return {uid,title,starts_at:s.toISOString(),ends_at:e.toISOString(),location,ical:raw}
}
export function isAllDay(raw){return /(?:^|\r?\n)DTSTART(?:;[^:\r\n]*)?:\d{8}(?:\r?\n|$)/i.test(raw)}
export const JSON_HEADERS={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};

