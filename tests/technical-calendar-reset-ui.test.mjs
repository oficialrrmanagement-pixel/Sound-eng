import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../technical-device.js',import.meta.url),'utf8');
const delay=()=>new Promise(r=>setTimeout(r,15));
function setup(){
 const dom=new JSDOM('<nav id="nav"></nav><button id="logout"></button>',{url:'https://technical.teamduck.pt/',runScripts:'outside-only'});
 const w=dom.window;w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
 w.HTMLElement.prototype.scrollIntoView=function(){};w.me={id:'mock',role:'technician'};w.artists=[];
 const groups=[{provider:'google',artist_id:'a',source_id:'calendar-1',link_id:'link-1',calendar_name:'Agenda <script>',artist_name:'Artista A',removable_count:8,protected_count:2},{provider:'outlook',artist_id:'b',source_id:'external:link-2',link_id:'link-2',calendar_name:'Outra agenda',artist_name:'Artista B',removable_count:4,protected_count:0}];
 let remaining=[...groups],refreshes=0,stale=false;const calls=[];w.loadAll=async()=>refreshes++;w.confirm=()=>true;
 w.sb={functions:{invoke:async(name,{body})=>{
 calls.push({name,body});
 if(name==='technical-calendar-reset'){
  if(body.action==='list')return {data:{ok:true,groups:remaining}};
  if(stale)return {data:{error:'A agenda mudou entretanto.'}};
  remaining=remaining.filter(g=>g.source_id!==body.source_id);
  return {data:{ok:true,removed:body.removable_count,kept:body.protected_count,unlinked:true}};
 }
 if(name==='technical-device-link')return {data:body.action==='list'?{devices:[]}:body.action==='events'?{events:[]}:null};
 if(name==='technical-calendar-oauth')return {data:{accounts:[],pending:[]}};
 return {data:{ok:true,links:[]}};
 }}};
 w.eval(src);w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
 return {w,q:id=>w.document.getElementById(id),calls,groups,refreshes:()=>refreshes,stale:()=>stale=true};
}
test('lists all providers safely and requires confirmation; removes only the chosen group and refreshes agenda',async()=>{
 const {w,q,calls,refreshes}=setup();
 try{await w.TeamDuckDevices.open();await delay();
 const list=q('tdCalendarResetList');
 assert.match(list.textContent,/Agenda <script>/);assert.equal(list.querySelector('script'),null);assert.match(list.textContent,/2 trabalho\(s\) protegido/);
 assert.equal(list.querySelectorAll('button').length,2);
 let confirmation='';w.confirm=m=>{confirmation=m;return false};list.querySelector('button').click();await delay();
 assert.match(confirmation,/8 data\(s\)/);assert.match(confirmation,/2 trabalho\(s\)/);assert.ok(!calls.some(c=>c.body.action==='remove'));
 w.confirm=()=>true;list.querySelector('button').click();await delay();
 const writes=calls.filter(c=>c.body.action==='remove');assert.equal(writes.length,1);assert.equal(writes[0].body.source_id,'calendar-1');assert.equal(writes[0].body.artist_id,'a');assert.equal(writes[0].body.removable_count,8);assert.equal(writes[0].body.protected_count,2);assert.equal(refreshes(),1);
 assert.match(q('tdCalendarResetStatus').textContent,/8 data\(s\) removida/);assert.match(q('tdCalendarResetStatus').textContent,/2 trabalho\(s\)/);
 assert.equal(list.querySelectorAll('button').length,1);assert.match(list.textContent,/Outra agenda/);
 }finally{w.close()}
});
test('stale preview shows error and refreshes without claiming removal',async()=>{
 const {w,q,stale,refreshes}=setup();try{await w.TeamDuckDevices.open();await delay();stale();q('tdCalendarResetList').querySelector('button').click();await delay();assert.match(q('tdCalendarResetStatus').textContent,/mudou entretanto/);assert.equal(refreshes(),0);assert.equal(q('tdCalendarResetList').querySelectorAll('button').length,2);}finally{w.close()}
});
