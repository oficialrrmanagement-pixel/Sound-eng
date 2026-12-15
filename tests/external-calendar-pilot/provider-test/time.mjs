// Convert wall time only when it has a unique, valid interpretation.
// All-day values must remain calendar dates, never shifted through UTC.
const wall=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,7}))?$/;
const utcPattern=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?(?:Z|[+-]\d{2}:\d{2})$/i;
const aliases={'UTC':'UTC','Etc/UTC':'UTC','GMT Standard Time':'Europe/Lisbon','W. Europe Standard Time':'Europe/Berlin','Romance Standard Time':'Europe/Paris','Eastern Standard Time':'America/New_York','Pacific Standard Time':'America/Los_Angeles','Central Standard Time':'America/Chicago','Mountain Standard Time':'America/Denver'};
export function ianaZone(zone){const z=aliases[zone]||zone;new Intl.DateTimeFormat('en',{timeZone:z}).format(0);return z;}
const format=(ms,zone)=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms)).reduce((o,p)=>(o[p.type]=p.value,o),{});
export function zonedParts(ms,zone){const a=format(ms,aliases[zone]||zone);return {date:a.year+'-'+a.month+'-'+a.day,time:a.hour+':'+a.minute+':'+a.second};}
export function normalizeInstant(value,zone){
 if(typeof value!=='string')throw Error('Missing date/time');
 if(utcPattern.test(value)){const d=new Date(value);if(!Number.isFinite(d.getTime()))throw Error('Invalid timestamp');return d.toISOString()}
 const m=value.match(wall);if(!m||!zone)throw Error('Missing or invalid time zone');
 const base=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+m[6],Number((m[7]||'').padEnd(3,'0').slice(0,3)));
 const wanted=value.slice(0,19);const offsets=new Set();
 for(const delta of [-172800000,-86400000,0,86400000,172800000]){
  const t=base+delta,z=zonedParts(t,zone);const local=Date.parse(z.date+'T'+z.time+'Z');offsets.add(local-(Math.floor(t/1000)*1000));
 }
 const options=[...offsets].map(o=>base-o).filter(t=>{const z=zonedParts(t,zone);return z.date+'T'+z.time===wanted});
 if(options.length!==1)throw Error('Ambiguous or nonexistent calendar local time');
 return new Date(options[0]).toISOString();
}
export function normalizeAllDay(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('Invalid all-day date');const t=Date.parse(value+'T00:00:00Z');if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==value)throw Error('Invalid all-day date');return value}
export function validWindow(start,end){const a=new Date(start),b=new Date(end);if(!Number.isFinite(+a)||!Number.isFinite(+b)||+a>=+b||+b-+a>400*86400000)throw Error('Invalid calendar window');return {start:a.toISOString(),end:b.toISOString()}}
