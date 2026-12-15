import {createClient} from "npm:@supabase/supabase-js@2.49.4";
import {esc,hash,uidOk,resourceOk,eventIcs,parseIcs} from './calendar.ts';
const service=createClient(Deno.env.get('SUPABASE_URL'),Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
const DAV='1, 2, calendar-access';
const headers={'Cache-Control':'no-store','DAV':DAV,'X-Content-Type-Options':'nosniff'};
const response=(body,status=200,extra={})=>new Response(body,{status,headers:{...headers,...extra}});
const unauthorized=()=>response('Autenticação do dispositivo necessária.',401,{'WWW-Authenticate':'Basic realm="Team Duck Technical", charset="UTF-8"'});
const checked=r=>{if(r.error)throw new Error('Database error');return r.data};
const xml=(body,status=207)=>response('<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/">'+body+'</d:multistatus>',status,{'Content-Type':'application/xml; charset=utf-8'});
const prop=(href,body)=>'<d:response><d:href>'+esc(href)+'</d:href><d:propstat><d:prop>'+body+'</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
const absent=href=>'<d:response><d:href>'+esc(href)+'</d:href><d:status>HTTP/1.1 404 Not Found</d:status></d:response>';
const h=v=>'<d:href>'+esc(v)+'</d:href>';
const etag=v=>'"'+v+'"';
const itemProps=(x,includeData)=>'<d:resourcetype/><d:getetag>'+esc(etag(x.etag))+'</d:getetag><d:getcontenttype>text/calendar; charset=utf-8</d:getcontenttype>'+(includeData?'<c:calendar-data>'+esc(x.ical)+'</c:calendar-data>':'');
const limits={work:1000,personal:1000};
async function identify(req){
 const auth=req.headers.get('authorization')||'';if(!/^Basic /i.test(auth))return null;
 let username,password;try{const plain=atob(auth.slice(6)),i=plain.indexOf(':');if(i<1)return null;username=plain.slice(0,i);password=plain.slice(i+1)}catch{return null}
 if(!uidOk(username)||!/^[a-f0-9]{64}$/.test(password))return null;
 const d=checked(await service.from('technical_devices').select('id,user_id,last_seen_at').eq('id',username).eq('secret_hash',await hash(password)).is('revoked_at',null).maybeSingle());
 if(!d)return null;
 const p=checked(await service.from('profiles').select('id,active').eq('id',d.user_id).maybeSingle());if(!p?.active)return null;
 if(!d.last_seen_at||Date.now()-Date.parse(d.last_seen_at)>300000)await service.from('technical_devices').update({last_seen_at:new Date().toISOString()}).eq('id',d.id).is('revoked_at',null);
 return d.user_id;
}
async function work(uid){
 // Never export cachets, financials, contacts, notes or other technicians' work.
 const fields='id,starts_at,ends_at,venue,city,status,booking_status,closed,updated_at,work_position,artists(name)';
 const direct=checked(await service.from('concerts').select(fields).or('principal_technician_id.eq.'+uid+',substitute_technician_id.eq.'+uid+',technician_id.eq.'+uid).order('starts_at').limit(limits.work));
 const assignments=checked(await service.from('concert_assignments').select('concert_id,position,technician_response').eq('technician_id',uid).limit(1000));
 const extra=assignments.map(a=>a.concert_id).filter(uidOk);const map=new Map(direct.map(c=>[c.id,c]));
 for(let i=0;i<extra.length;i+=100){const part=checked(await service.from('concerts').select(fields).in('id',extra.slice(i,i+100)));for(const c of part)map.set(c.id,c)}
 const out=[];
 for(const c of map.values()){
  const start=new Date(c.starts_at),end=new Date(c.ends_at||(+start+3600000));if(!Number.isFinite(+start)||!Number.isFinite(+end)||end<=start)continue;
  const artist=(Array.isArray(c.artists)?c.artists[0]?.name:c.artists?.name)||'Trabalho';
  const position=assignments.filter(a=>a.concert_id===c.id).map(a=>a.position).join(' + ')||c.work_position||'';
  const cancelled=c.status==='cancelled'||c.booking_status==='cancelled';
  const ical=eventIcs({uid:c.id+'@technical.teamduck.pt',title:artist+(position?' · '+position:''),start,end,location:[c.venue,c.city].filter(Boolean).join(' · '),updated_at:c.updated_at||c.starts_at,status:cancelled?'CANCELLED':c.booking_status==='reserved'||c.status==='tentative'?'TENTATIVE':'CONFIRMED',url:'https://technical.teamduck.pt'});
  out.push({resource_name:c.id+'.ics',starts_at:start.toISOString(),ends_at:end.toISOString(),ical,etag:await hash(ical)});
 }
 return out;
}
async function personal(uid){return checked(await service.from('technical_device_events').select('resource_name,starts_at,ends_at,etag,ical').eq('user_id',uid).order('starts_at').limit(limits.personal))}
function decodeXml(x){return x.replace(/&(?:lt|gt|amp|quot|apos);/g,y=>({'&lt;':'<','&gt;':'>','&amp;':'&','&quot;':'"','&apos;':"'"})[y])}
function parsePath(req){
 const u=new URL(req.url);
 const parts=u.pathname.split('/').filter(Boolean),gateway=parts.indexOf('technical-device-caldav'),proxy=parts.indexOf('caldav');
 if(gateway<0&&proxy<0)return [];
 return parts.slice((gateway>=0?gateway:proxy)+1).map(decodeURIComponent);
}
function range(body){
 const m=body.match(/<(?:[\w-]+:)?time-range\b([^>]*)>/i);if(!m)return {};
 const start=m[1].match(/\bstart=["'](\d{8}T\d{6}Z)["']/i)?.[1];
 const end=m[1].match(/\bend=["'](\d{8}T\d{6}Z)["']/i)?.[1];
 const parse=s=>s?Date.parse(s.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,'$1-$2-$3T$4:$5:$6Z')):null;return {start:parse(start),end:parse(end)}
}
function matchesRange(event,r){return (r.start===null||r.start===undefined||Date.parse(event.ends_at)>r.start)&&(r.end===null||r.end===undefined||Date.parse(event.starts_at)<r.end)}
function priv(write){return '<d:current-user-privilege-set><d:privilege><d:read/></d:privilege>'+(write?'<d:privilege><d:write/></d:privilege><d:privilege><d:write-content/></d:privilege><d:privilege><d:bind/></d:privilege><d:privilege><d:unbind/></d:privilege>':'')+'</d:current-user-privilege-set>'}
Deno.serve(async req=>{
 try{
 if(req.method==='OPTIONS')return response(null,204,{'Allow':'OPTIONS, GET, HEAD, PROPFIND, REPORT, PUT, DELETE'});
 const uid=await identify(req);if(!uid)return unauthorized();
 let parts;try{parts=parsePath(req)}catch{return response('Bad path',400)}
 const root='/caldav/',principal=root+'u/'+uid+'/principal/',home=root+'u/'+uid+'/',kind=parts[2],resource=parts[3];
 if(parts.length&&!(parts[0]==='u'&&parts[1]===uid)&&!(parts.length===0))return response('Not found',404);
 if(parts.length>4||parts.length===1)return response('Not found',404);
 const href=parts.length===0?root:kind==='principal'?principal:parts.length===2?home:home+kind+'/'+(resource?encodeURIComponent(resource):'');
 const identity='<d:current-user-principal>'+h(principal)+'</d:current-user-principal><d:principal-URL>'+h(principal)+'</d:principal-URL><c:calendar-home-set>'+h(home)+'</c:calendar-home-set>';
 const rootProps='<d:resourcetype><d:collection/></d:resourcetype><d:displayname>Team Duck Technical</d:displayname>'+identity+priv(false);
 const principalProps='<d:resourcetype><d:principal/></d:resourcetype><d:displayname>Team Duck Technical</d:displayname>'+identity+priv(false);
 const getList=k=>k==='work'?work(uid):personal(uid);
 async function calendarProps(k,list){return '<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>'+(k==='work'?'Trabalhos Team Duck':'Agenda pessoal Team Duck')+'</d:displayname><c:calendar-description>'+(k==='work'?'Datas atribuídas · editar trabalhos na aplicação':'Eventos pessoais · sincronização nos dois sentidos')+'</c:calendar-description><d:owner>'+h(principal)+'</d:owner>'+identity+priv(k==='personal')+'<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set><d:supported-report-set><d:supported-report><d:report><c:calendar-query/></d:report></d:supported-report><d:supported-report><d:report><c:calendar-multiget/></d:report></d:supported-report></d:supported-report><cs:getctag>'+await hash(list.map(e=>e.resource_name+':'+e.etag).sort().join('|'))+'</cs:getctag>'}
 if(req.method==='PROPFIND'){
  const depth=req.headers.get('depth')||'0';if(depth!=='0'&&depth!=='1')return response('Finite depth required',403);
  if(!parts.length)return xml(prop(root,rootProps)+(depth==='1'?prop(home,rootProps):''));
  if(kind==='principal'&&!resource)return xml(prop(href,principalProps));
  if(!kind){let body=prop(home,rootProps);if(depth==='1'){for(const k of ['work','personal'])body+=prop(home+k+'/',await calendarProps(k,await getList(k)))}return xml(body)}
  if(!['work','personal'].includes(kind))return response('Not found',404);
  const items=await getList(kind);if(resource){const item=items.find(x=>x.resource_name===resource);return item?xml(prop(href,itemProps(item,false))):response('Not found',404)}
  let body=prop(href,await calendarProps(kind,items));if(depth==='1')for(const x of items)body+=prop(href+encodeURIComponent(x.resource_name),itemProps(x,false));return xml(body);
 }
 if(!['work','personal'].includes(kind))return response('Not found',404);
 if(req.method==='REPORT'&&!resource){
  const body=await req.text();if(body.length>300000)return response('Too large',413);
  const items=await getList(kind);let result='';
  if(/calendar-multiget/i.test(body)){
   const hrefs=[...body.matchAll(/<(?:[\w-]+:)?href[^>]*>([^<]+)<\/(?:[\w-]+:)?href>/gi)].map(m=>decodeXml(m[1].trim())).slice(0,1500);
   for(const requested of hrefs){let r;try{let u=new URL(requested,'https://technical.teamduck.pt');if(u.origin!=='https://technical.teamduck.pt'||!u.pathname.startsWith(home+kind+'/'))continue;r=decodeURIComponent(u.pathname.slice((home+kind+'/').length))}catch{continue}if(!resourceOk(r))continue;const it=items.find(x=>x.resource_name===r);result+=it?prop(home+kind+'/'+encodeURIComponent(r),itemProps(it,true)):absent(home+kind+'/'+encodeURIComponent(r))}
  }else if(/calendar-query/i.test(body)){const r=range(body);for(const x of items.filter(x=>matchesRange(x,r)))result+=prop(home+kind+'/'+encodeURIComponent(x.resource_name),itemProps(x,true))}
  else return response('Unsupported report',403);
  return xml(result);
 }
 if(!resource||!resourceOk(resource))return response('Not found',404);
 if(req.method==='GET'||req.method==='HEAD'){
  const item=(await getList(kind)).find(x=>x.resource_name===resource);if(!item)return response('Not found',404);
  if(req.headers.get('if-none-match')===etag(item.etag))return response(null,304,{'ETag':etag(item.etag)});
  return response(req.method==='HEAD'?null:item.ical,200,{'Content-Type':'text/calendar; charset=utf-8','ETag':etag(item.etag)});
 }
 // Only personal calendar is writable: work scheduling remains the permission-controlled Team Duck workflow.
 if(kind==='work')return response('O calendário de trabalhos é editado na Team Duck Technical.',403);
 const old=checked(await service.from('technical_device_events').select('id,etag,uid').eq('user_id',uid).eq('resource_name',resource).maybeSingle());
 const match=req.headers.get('if-match'),none=req.headers.get('if-none-match');
 if(match&&(!old||(match!=='*'&&match!==etag(old.etag))))return response('Precondition failed',412);
 if(none==='*'&&old)return response('Precondition failed',412);
 if(req.method==='PUT'){
  if(old&&!match)return response('If-Match required',412);
  const raw=await req.text();let event;try{event=parseIcs(raw)}catch{return response('Evento inválido ou recorrente não suportado.',409)}
  if(old&&old.uid!==event.uid)return response('UID conflict',409);
  const tag=await hash(raw),values={...event,resource_name:resource,etag:tag,updated_at:new Date().toISOString()};
  if(old){const a=checked(await service.from('technical_device_events').update(values).eq('id',old.id).eq('user_id',uid).eq('etag',old.etag).select('id'));if(!a.length)return response('Precondition failed',412)}
  else{const r=await service.from('technical_device_events').insert({...values,user_id:uid});if(r.error){if(r.error.code==='23505')return response('UID conflict',409);throw new Error('Database error')}}
  return response(null,old?204:201,{'ETag':etag(tag)});
 }
 if(req.method==='DELETE'){if(!old)return response('Not found',404);const a=checked(await service.from('technical_device_events').delete().eq('id',old.id).eq('user_id',uid).eq('etag',old.etag).select('id'));return response(null,a.length?204:412)}
 return response('Method not allowed',405);
 }catch{return response('Serviço temporariamente indisponível.',503)}
});
