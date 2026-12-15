import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('./technical-external-calendars.js',import.meta.url),'utf8');
test('private pilot shows configuration, no automatic consent, and is hidden for technicians',async()=>{
 const dom=new JSDOM('<dialog open><section id="tdCloudSection"></section></dialog>',{url:'https://technical.teamduck.pt',runScripts:'outside-only'});
 const w=dom.window,calls=[];
 w.me={id:'mock-admin',role:'admin'};w.artists=[{id:'a',name:'Artist'}];
 w.sb={functions:{invoke:async(name,{body})=>{calls.push(body.action);switch(body.action){
 case 'status':return {data:{ok:true,providers:{icloud:true,outlook:false}}};
 case 'accounts':return {data:{ok:true,accounts:[],pending:[]}};
 case 'links':return {data:{ok:true,links:[]}};
 default:throw Error('Unexpected request');
 }}}};
 try {
  w.eval(code);
  const dialog=w.document.querySelector('dialog');w.TeamDuckExternalCalendars.mount(dialog);
  const pilot=dialog.querySelector('#tdExternalCalendarPilot');assert.ok(pilot);
  pilot.open=true;await new Promise(r=>setTimeout(r,30));
  const buttons=[...pilot.querySelectorAll('button')];assert.ok(buttons.find(b=>b.textContent.includes('Outlook — configuração')).disabled);
  const pw=pilot.querySelector('input[type=password]');pw.value='aaaa-bbbb-cccc-dddd';
  buttons.find(b=>b.textContent==='Autorizar iCloud').click();await new Promise(r=>setTimeout(r,10));
  assert.equal(pw.value,'');assert.ok(!calls.includes('icloud_connect'));
  dialog.open=false;dialog.dispatchEvent(new w.Event('close'));assert.equal(pilot.open,false);
  w.me={id:'mock-technician',role:'technician'};w.TeamDuckExternalCalendars.mount(dialog);
  assert.equal(dialog.querySelector('#tdExternalCalendarPilot'),null);
 }finally{w.close()}
});
