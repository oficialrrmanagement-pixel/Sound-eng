import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeTokenLoader,runQueue} from '../supabase/functions/technical-calendar-autosync/reliability.mjs';
test('concurrent calendars share refresh only for the same owner/account; forced refresh is shared',async()=>{
 let calls=0;const get=makeTokenLoader(async()=>{calls++;return 'token-'+calls});
 const first=await Promise.all([get(null,'user','account'),get(null,'user','account')]);assert.deepEqual(first,['token-1','token-1']);
 await get(null,'other','account');assert.equal(calls,2);
 const second=await Promise.all([get(null,'user','account',{force:true,previousToken:'token-1'}),get(null,'user','account',{force:true,previousToken:'token-1'})]);assert.deepEqual(second,['token-3','token-3']);assert.equal(calls,3);
});
test('queue drains batches, isolates failures, stops at deadline and caps work',async()=>{
 let i=0;const r=await runQueue({claim:async()=>i++<3?[1,2,3,4]:[],process:async x=>{if(x===2)throw Error('test');return true}});
 assert.deepEqual(r,{processed:9,failed:3,batches:3});
 let t=0;const budget=await runQueue({claim:async()=>[1],process:async()=>{t=41000;return true},clock:()=>t});assert.equal(budget.batches,1);
 const cap=await runQueue({claim:async()=>[1],process:async()=>true});assert.equal(cap.processed,5);
});
