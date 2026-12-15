import {test} from 'node:test';
import assert from 'node:assert/strict';
import ICAL from 'ical.js';
import {createAppleClient,normalizeAppleEvent} from './icloud.mjs';
import {createOutlookClient,normalizeOutlookEvent,graphPage} from './outlook.mjs';
import {normalizeInstant,normalizeAllDay} from './time.mjs';
const window=['2026-12-01T00:00:00Z','2027-12-01T00:00:00Z'];
const wrap=(body)=>`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${body}</d:multistatus>`;
const row=(href,p,status='200 OK')=>`<d:response><d:href>${href}</d:href><d:propstat><d:prop>${p}</d:prop><d:status>HTTP/1.1 ${status}</d:status></d:propstat></d:response>`;
const principal=wrap(row('/','<d:current-user-principal><d:href>/123/principal/</d:href></d:current-user-principal>'));
const home=wrap(row('/123/principal/','<c:calendar-home-set><d:href>https://p01-caldav.icloud.com/123/calendars/</d:href></c:calendar-home-set>'));
const list=wrap(row('/123/calendars/A/','<d:displayname>Artista partilhado</d:displayname><d:resourcetype><d:collection/><c:calendar/></d:resourcetype>'));
const id='https://p01-caldav.icloud.com/123/calendars/A/';
const timed='UID:one\nDTSTAMP:20261215T000000Z\nDTSTART;TZID=Europe/Lisbon:20270703T190000\nDTEND;TZID=Europe/Lisbon:20270703T200000\nSUMMARY:Som';
const cal=(...items)=>'BEGIN:VCALENDAR\nVERSION:2.0\n'+items.map(s=>'BEGIN:VEVENT\n'+s+'\nEND:VEVENT').join('\n')+'\nEND:VCALENDAR';
const event=(...items)=>wrap(row('/123/calendars/A/1.ics','<c:calendar-data>'+cal(...items)+'</c:calendar-data>'));
function appleMock(bodies,seen=[]){return async(url,opts)=>{seen.push({url,method:opts.method,body:opts.body});const x=bodies.shift();return x instanceof Response?x:new Response(x,{status:207});}}
test('Lisbon summer time conversion and date-only preserve days, ambiguous DST rejected',()=>{
 assert.equal(normalizeInstant('2027-07-03T19:00:00','Europe/Lisbon'),'2027-07-03T18:00:00.000Z');
 assert.equal(normalizeAllDay('2027-07-03'),'2027-07-03');
 assert.throws(()=>normalizeInstant('2027-10-31T01:30:00','Europe/Lisbon'),/Ambiguous/);
 assert.throws(()=>normalizeInstant('2027-03-28T01:30:00','Europe/Lisbon'),/nonexistent/);
 assert.throws(()=>normalizeAllDay('2027-02-31'));
});
test('iCloud complete shared calendar snapshot with timed, all-day and cancelled events; only PROPFIND/REPORT',async()=>{
 const seen=[];const a=createAppleClient('test@example.com','aaaa-bbbb-cccc-dddd',appleMock([principal,home,list,event(timed,'UID:day\nDTSTART;VALUE=DATE:20270704\nDTEND;VALUE=DATE:20270705\nSUMMARY:Dia inteiro','UID:cancel\nSTATUS:CANCELLED')],seen));
 const r=await a.snapshot(id,...window,'Europe/Lisbon');assert.equal(r.complete,true);assert.equal(r.events.length,3);assert.equal(r.events[0].start,'2027-07-03T18:00:00.000Z');assert.equal(r.events[1].start,'2027-07-04');assert.equal(r.events[1].allDay,true);assert.equal(r.events[2].cancelled,true);assert.deepEqual(seen.map(x=>x.method),['PROPFIND','PROPFIND','PROPFIND','REPORT']);assert.match(seen.at(-1).body,/expand start="20261201T000000Z"/);
});
test('iCloud moved recurring occurrence has stable recurrence ID',()=>{
 const original='UID:rec\nRECURRENCE-ID;TZID=Europe/Lisbon:20270703T190000\nDTSTART;TZID=Europe/Lisbon:20270703T190000\nDTEND;TZID=Europe/Lisbon:20270703T200000';
 const read=s=>normalizeAppleEvent(new ICAL.Component(ICAL.parse(cal(s))).getFirstSubcomponent('vevent'),'Europe/Lisbon');
 const a=read(original),b=read(original.replace('DTSTART;TZID=Europe/Lisbon:20270703T190000','DTSTART;TZID=Europe/Lisbon:20270703T193000'));
 assert.equal(a.id,b.id);assert.notEqual(a.start,b.start);
});
test('iCloud refuses incomplete recurrence, forbidden/missing response and credential redirects',async()=>{
 for(const bad of [event(timed+'\nRRULE:FREQ=WEEKLY'),wrap(row('/bad','', '403 Forbidden'))]){
  const client=createAppleClient('test@example.com','aaaa-bbbb-cccc-dddd',appleMock([principal,home,list,bad]));
  await assert.rejects(client.snapshot(id,...window,'Europe/Lisbon'));
 }
 const c=createAppleClient('test@example.com','aaaa-bbbb-cccc-dddd',appleMock([new Response(null,{status:302,headers:{location:'https://example.net/'}})]));await assert.rejects(c.discover(),/endereço inesperado/);
});
const graphEvent={id:'immutable-event',subject:'Som',start:{dateTime:'2027-07-03T18:00:00.0000000',timeZone:'UTC'},end:{dateTime:'2027-07-03T19:00:00.0000000',timeZone:'UTC'},isAllDay:false,isCancelled:false,originalStartTimeZone:'GMT Standard Time',location:{displayName:'Palco'}};
const getGraph=(bodies,seen=[])=>async(url,options)=>{seen.push({url:String(url),method:options.method,prefer:options.headers.Prefer});const x=bodies.shift();return x instanceof Response?x:Response.json(x);};
test('Outlook discovers and reads all pages of selected shared calendar read-only',async()=>{
 const seen=[];const c=createOutlookClient('test-token',getGraph([{value:[{id:'one',name:'Pessoal'}],'@odata.nextLink':'https://graph.microsoft.com/v1.0/me/calendars?$skiptoken=next'},{value:[{id:'shared',name:'Partilhado',canEdit:false}]},{value:[graphEvent],'@odata.nextLink':'https://graph.microsoft.com/v1.0/me/calendars/shared/calendarView?$skiptoken=next'},{value:[{id:'cancelled',isCancelled:true}]}],seen));
 const r=await c.events('shared',...window);assert.equal(r.complete,true);assert.equal(r.events.length,2);assert.equal(r.events[0].id,'immutable-event');assert.equal(r.events[1].cancelled,true);assert.ok(seen.every(x=>x.method==='GET'&&x.prefer.includes('ImmutableId')));assert.ok(seen.every(x=>new URL(x.url).hostname==='graph.microsoft.com'));
});
test('Outlook all-day event with non-UTC original time zone stays on correct local date',()=>{
 const e={...graphEvent,isAllDay:true,start:{dateTime:'2027-07-02T23:00:00.0000000',timeZone:'UTC'},end:{dateTime:'2027-07-03T23:00:00.0000000',timeZone:'UTC'}};
 const a=normalizeOutlookEvent(e);assert.equal(a.start,'2027-07-03');assert.equal(a.end,'2027-07-04');
});
test('Outlook refuses cross-host pagination and partial batches, and reports throttling',async()=>{
 const path='/v1.0/me/calendars';for(const bad of ['https://evil.example/me/calendars','https://graph.microsoft.com@evil.example/v1.0/me/calendars','https://graph.microsoft.com/v1.0/me/messages'])assert.throws(()=>graphPage(bad,path));
 const bad=createOutlookClient('token',getGraph([{value:[{id:'one',name:'A'}],'@odata.nextLink':'https://evil.example/'}]));await assert.rejects(bad.discover(),/inesperado/);
 const rate=createOutlookClient('token',getGraph([new Response('',{status:429,headers:{'Retry-After':'600'}})]));await assert.rejects(rate.discover(),e=>e.retryMinutes===10);
 const incomplete=createOutlookClient('token',getGraph([{value:[{id:'shared',name:'A'}]},{value:[graphEvent],'@odata.nextLink':'https://graph.microsoft.com/v1.0/me/calendars/shared/calendarView?$skiptoken=next'},new Response('',{status:503})]));await assert.rejects(incomplete.events('shared',...window));
});
test('Outlook never accepts calendar not listed by authenticated account',async()=>{
 const c=createOutlookClient('token',getGraph([{value:[{id:'own',name:'A'}]}]));await assert.rejects(c.events('other',...window),e=>e.status===404);
});
import {createMicrosoftAuthorization,exchangeMicrosoftCode,refreshMicrosoft} from './outlook-oauth.mjs';
const msConfig={clientId:'test-app',clientSecret:'server-only-secret',redirectUri:'https://example.test/microsoft-callback'};
const proof='a'.repeat(43),scopes='User.Read Calendars.Read Calendars.Read.Shared';
test('Microsoft requires offline read-only permissions, PKCE and no client secret in authorization URL',()=>{
 const u=new URL(createMicrosoftAuthorization(msConfig,{state:proof,challenge:proof}));
 assert.equal(u.hostname,'login.microsoftonline.com');assert.equal(u.searchParams.get('code_challenge_method'),'S256');assert.match(u.searchParams.get('scope'),/offline_access/);assert.match(u.searchParams.get('scope'),/Calendars.Read.Shared/);assert.ok(!u.href.includes('server-only-secret'));assert.ok(!u.searchParams.get('scope').includes('ReadWrite'));assert.throws(()=>createMicrosoftAuthorization(msConfig,{state:'bad',challenge:proof}));
});
test('Microsoft real-identity exchange and refresh rotation; reject missing offline authorization',async()=>{
 const seen=[];const request=async(url,o)=>{seen.push({url:String(url),method:o.method,body:o.body?.toString()});return String(url).includes('/token')?Response.json({access_token:'access',refresh_token:'refresh',scope:scopes}):Response.json({id:'subject',mail:'test@example.test'})};
 const r=await exchangeMicrosoftCode(msConfig,{code:'test-code',verifier:proof},request);assert.equal(r.account_key,'subject');assert.equal(r.credentials.refresh_token,'refresh');assert.match(seen[0].body,/code_verifier=/);assert.equal(seen[1].method,'GET');
 const rotated=await refreshMicrosoft(msConfig,'refresh',async()=>Response.json({access_token:'new',refresh_token:'rotated',scope:scopes}));assert.equal(rotated.refresh_token,'rotated');
 await assert.rejects(exchangeMicrosoftCode(msConfig,{code:'test-code',verifier:proof},async()=>Response.json({access_token:'access',scope:scopes})),/segundo plano/);
 await assert.rejects(refreshMicrosoft(msConfig,'refresh',async()=>Response.json({error:'invalid_grant'},{status:400})),e=>e.status===409);
});
import {planInbound} from './snapshot-plan.mjs';
test('only complete snapshots produce proposed actions; missing dates/cancellations and financial conflicts never delete or overwrite',()=>{
 const provider='outlook',accountId='a',calendarId='c';
 const prior={start:'2027-07-03T18:00:00.000Z',end:'2027-07-03T19:00:00.000Z',allDay:false,zone:'UTC',title:'Som',location:'Palco'};
 const existing=[{provider,accountId,calendarId,id:'moved',baseline:prior,financiallyProtected:true},{provider,accountId,calendarId,id:'gone',baseline:prior},{provider,accountId:'other',calendarId,id:'private',baseline:prior}];
 const snapshot={complete:true,window:{start:window[0],end:window[1]},events:[{id:'moved',...prior,start:'2027-07-03T17:00:00.000Z'},{id:'new',...prior}]};
 const actions=planInbound({provider,accountId,calendarId,existing,snapshot});assert.deepEqual(actions.map(a=>a.kind),['review','insert_reserved','review']);assert.ok(!JSON.stringify(actions).includes('private'));assert.throws(()=>planInbound({provider,accountId,calendarId,existing,snapshot:{...snapshot,complete:false}}));
});
