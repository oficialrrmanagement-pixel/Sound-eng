// Plan a read-only inbound synchronization of a fully retrieved time window.
// A plan is not a DB mutation. The production integration must apply it within
// the account-owner transaction and preserve local/financial fields.
import {validWindow} from './time.mjs';
export function planInbound({provider,accountId,calendarId,snapshot,existing}){
 if(!['icloud','outlook'].includes(provider)||!accountId||!calendarId||snapshot.complete!==true||!Array.isArray(snapshot.events))throw Error('Incomplete or unowned snapshot');
 const window=validWindow(snapshot.window?.start,snapshot.window?.end);
 const sourceKey=id=>JSON.stringify([provider,accountId,calendarId,id]);
 const old=new Map(existing.filter(e=>e.provider===provider&&e.accountId===accountId&&e.calendarId===calendarId).map(e=>[e.id,e]));
 const seen=new Set(),actions=[];
 for(const event of snapshot.events){
  if(typeof event.id!=='string'||!event.id||seen.has(event.id))throw Error('Duplicate or invalid event identity');
  seen.add(event.id);const match=old.get(event.id);
  if(event.cancelled){if(match)actions.push({kind:'review',key:sourceKey(event.id),reason:'Original event cancelled'});continue;}
  if(typeof event.start!=='string')throw Error('Missing start');
  const source={start:event.start,end:event.end??null,allDay:!!event.allDay,zone:event.zone??null,title:event.title??'Sem título',location:event.location??''};
  if(!match){actions.push({kind:'insert_reserved',key:sourceKey(event.id),source});continue;}
  if(JSON.stringify(match.baseline)===JSON.stringify(source))continue;
  if(match.locallyEdited||match.financiallyProtected||match.closed){actions.push({kind:'review',key:sourceKey(event.id),reason:'Local or financial data protected'});continue;}
  actions.push({kind:'update_calendar_fields',key:sourceKey(event.id),source});
 }
 // Missing in a bounded window can mean reassigned, moved outside the window
 // or access changed. Never delete or cancel automatically.
 for(const e of old.values()){
  const start=Date.parse(e.baseline?.start);if(!seen.has(e.id)&&Number.isFinite(start)&&start>=Date.parse(window.start)&&start<Date.parse(window.end))actions.push({kind:'review',key:sourceKey(e.id),reason:'Original not found in current window'});
 }
 return actions;
}
