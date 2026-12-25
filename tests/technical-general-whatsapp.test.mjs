import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const OWNER='0c4622e8-5a4e-48c8-b2c4-5e0dbbfa6936';
let handler,active=true,role='admin',directoryCalls=0;
const data=[{id:'one',full_name:'A',phone:'912 345 678'},{id:'two',full_name:'B',phone:'+351912345678'},{id:'three',full_name:'C',phone:'0034612345678'},{id:'four',full_name:'D',phone:null},{id:'five',full_name:'E',phone:'invalid'}];
globalThis.Deno={env:{get:()=>''},serve:f=>handler=f};
globalThis.mockClient=()=>({
 auth:{getUser:async token=>token==='bad'?{error:true}:{data:{user:{id:token}}}},
 from:()=>({
  select(fields){
   if(fields==='id,role,active')return {eq:(key,val)=>({maybeSingle:async()=>({data:{id:val,active,role}})})};
   const chain={
    eq(key,value){assert.equal(key,'active');assert.equal(value,true);return chain},
    neq(key,id){assert.equal(key,'id');assert.equal(id,OWNER);return chain},
    order(){return chain},
    async range(){directoryCalls++;return {data}}
   };
   return chain;
  }
 })
});
const file=new URL('../supabase/functions/technical-general-whatsapp/index.ts',import.meta.url);
const source=(await fs.readFile(file,'utf8')).replace(/^import .*?;\n/,'const createClient=globalThis.mockClient;\n');
const {stripTypeScriptTypes}=await import('node:module');
await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source)).toString('base64'));
const req=(token,origin='https://technical.teamduck.pt')=>new Request('https://example.invalid',{method:'POST',headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{})}});
assert.equal((await handler(req())).status,401);
assert.equal((await handler(req('bad'))).status,401);
assert.equal((await handler(req('other-admin'))).status,403);
assert.equal(directoryCalls,0);
active=false;assert.equal((await handler(req(OWNER))).status,403);
active=true;role='partner';assert.equal((await handler(req(OWNER))).status,403);
role='admin';assert.equal((await handler(req(OWNER,'https://evil.invalid'))).status,403);
assert.equal(directoryCalls,0);
const valid=await handler(req(OWNER));assert.equal(valid.status,200);assert.equal(valid.headers.get('cache-control'),'no-store');
assert.deepEqual(await valid.json(),{ok:true,total:5,recipients:[{id:'one',name:'A',number:'351912345678'},{id:'three',name:'C',number:'34612345678'}]});
assert.equal(directoryCalls,1);
console.log('PASS: owner-only auth, active admin role, origin, private contact format, dedupe and filtering');
