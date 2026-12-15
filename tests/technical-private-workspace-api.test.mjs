import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import assert from 'node:assert/strict';
const ids=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const A=ids(1),B=ids(2),AD=ids(3),I=ids(4),JOB=ids(10),REQ=ids(11),ART=ids(12),FILE=ids(13),BAD=ids(14);
const profiles=[{id:A,full_name:'A',email:'a@example.invalid',active:true,role:'partner',private_value:5000},{id:B,full_name:'B',email:'b@example.invalid',active:true,role:'partner'},{id:AD,full_name:'Admin',email:'admin@example.invalid',active:true,role:'admin'},{id:I,full_name:'Inactive',active:false,role:'partner'}];
const row={id:REQ,source_concert_id:JOB,recipient_concert_id:ids(15),requester_id:A,recipient_id:B,artist_name:'Show',offered_fee:'350.50',currency:'EUR',status:'accepted',position:'FOH',starts_at:'2027-01-01',ends_at:'2027-01-02',fee_override:2500,principal_fee:2500};
let callback, rpcCalls=[], signedCalls=[], malformed=false;
const success=data=>({data,error:null});
const fail=()=>({data:null,error:{message:'not allowed'}});
class Query{
 constructor(table){this.table=table;this.fields='';this.filters=[]}
 select(fields){this.fields=fields;return this}eq(k,v){this.filters.push([k,v]);return this}in(k,arr){this.filters.push([k,arr]);return this}or(){return this}order(){return this}limit(){return this}
 maybeSingle(){return Promise.resolve(success(this.rows()[0]||null))}
 rows(){if(this.table==='profiles')return profiles.filter(p=>this.filters.every(([k,v])=>Array.isArray(v)?v.includes(p[k]):p[k]===v));if(this.table==='technical_presence')return [{user_id:A,last_seen_at:new Date().toISOString()}];if(this.table==='technical_substitution_requests')return [row];return []}
 then(resolve){return Promise.resolve(success(this.rows())).then(resolve)}
}
const fake={
 auth:{getUser:async token=>token==='invalid'?{data:null,error:{}}:{data:{user:{id:token}},error:null}},
 from:table=>new Query(table),
 rpc:async(name,args)=>{
  rpcCalls.push({name,args});
  if(name==='technical_workspace_shared_artist')return success(args.p_actor===B&&args.p_request===REQ?[{artist_id:ART,artist_name:'Show',photo_path:malformed?'artists/other/photo.png':'artists/'+ART+'/photo.png'}]:[]);
  if(name==='technical_workspace_shared_files')return success(args.p_actor===B&&args.p_request===REQ?[{id:FILE,file_name:'Rider.pdf',category:'rider',mime_type:'application/pdf',size_bytes:100,storage_path:ART+'/a',chunks:[ART+'/a',malformed?'other/b':ART+'/b']},{id:BAD,file_name:'Broken.pdf',category:'rider',mime_type:'application/pdf',storage_path:'other/secret',chunks:[]}]:[]);
  if(name==='technical_workspace_request')return args.p_actor===A?success(REQ):fail();
  if(name==='technical_registration_list')return success([{user_id:B,display_name:'B',email:'b@example.invalid',status:'pending',email_confirmed:true}]);
  if(name==='technical_registration_review')return args.p_actor===AD?success(args.p_action==='approve'?'approved':'rejected'):fail();
  if(name==='technical_workspace_team_directory')return success([{user_id:A,display_name:'A',positions:[],phone:null,photo_path:'profiles/'+A+'/self.png',accepts_requests:true},{user_id:B,display_name:'B',positions:[],phone:'912 345 678',photo_path:'profiles/'+B+'/photo.png',accepts_requests:true,email:'private@example.invalid',fee:1234},{user_id:AD,display_name:'Other',positions:['ROH'],phone:null,photo_path:'profiles/'+B+'/other.png',accepts_requests:false},{user_id:I,display_name:'Malformed',positions:[],phone:'javascript:123',photo_path:'artists/other/secret.png',accepts_requests:true}]);
  if(name==='technical_workspace_candidates')return args.p_actor===A?success([{user_id:B,display_name:'B',positions:['FOH'],available:true}]):fail();
  return success([]);
 },
 storage:{from:bucket=>({
  createSignedUrl:async(path,ttl)=>{signedCalls.push({bucket,path,ttl});return success({signedUrl:'https://mock.invalid/signed/photo'})},
  createSignedUrls:async(paths,ttl)=>{signedCalls.push({bucket,paths,ttl});return success([...paths].reverse().map(path=>({path,signedUrl:'https://mock.invalid/'+path})))}
 })}
};
globalThis.__fakeClient=()=>fake;
globalThis.Deno={env:{get:k=>'test'},serve:fn=>{callback=fn}};
const ts=readFileSync(new URL('../supabase/functions/technical-private-workspace/index.ts',import.meta.url),'utf8').replace(/import \{createClient\}[^\n]+/,'const createClient=globalThis.__fakeClient;').replace(/import webpush[^\n]+/,'const webpush={setVapidDetails(){},sendNotification:async()=>{}};');
const js=stripTypeScriptTypes(ts,{mode:'transform'});
await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
async function call(actor,action,body={}){const r=await callback(new Request('https://mock.invalid/',{method:'POST',headers:{'Content-Type':'application/json',...(actor?{Authorization:'Bearer '+actor}:{}),Origin:'https://technical.teamduck.pt'},body:JSON.stringify({action,...body})}));return {status:r.status,data:await r.json()}}
let groups=0;const ok=s=>{groups++;console.log('PASS '+groups+': '+s)};
assert.equal((await call(null,'shared_artist',{request_id:REQ})).status,401);assert.equal((await call('invalid','shared_artist',{request_id:REQ})).status,401);assert.equal((await call(I,'shared_artist',{request_id:REQ})).status,403);ok('missing/invalid sessions and inactive users rejected');
assert.equal((await call(AD,'shared_artist',{request_id:REQ})).status,403);assert.equal((await call(A,'shared_file',{request_id:REQ,file_id:FILE})).status,403);assert.equal(signedCalls.length,0);ok('admin or unrelated actor cannot sign files');
const artist=await call(B,'shared_artist',{request_id:REQ});assert.equal(artist.status,200);assert.deepEqual(Object.keys(artist.data.artist),['name','photo_url']);assert.deepEqual(Object.keys(artist.data.files[0]),['id','name','category','mime_type','size_bytes']);assert(!JSON.stringify(artist.data).includes('storage_path'));ok('shared artist API only exposes safe metadata and signed photo');
const urls=await call(B,'shared_file',{request_id:REQ,file_id:FILE});assert.equal(urls.status,200);assert.deepEqual(urls.data.urls,['https://mock.invalid/'+ART+'/a','https://mock.invalid/'+ART+'/b']);assert.equal(urls.data.expires_in,300);ok('storage signing preserves chunk order and short expiry');
const n=signedCalls.length;malformed=true;const badPhoto=await call(B,'shared_artist',{request_id:REQ});assert.equal(badPhoto.data.artist.photo_url,null);assert.equal((await call(B,'shared_file',{request_id:REQ,file_id:FILE})).status,404);assert.equal((await call(B,'shared_file',{request_id:REQ,file_id:BAD})).status,404);assert.equal((await call(B,'shared_file',{request_id:REQ,file_id:ids(99)})).status,404);assert.equal(signedCalls.length,n);ok('malformed/cross-artist paths and unknown files cannot be signed');
const list=await call(B,'requests');assert.equal(list.data.requests[0].offered_fee,'350.50');assert(!JSON.stringify(list.data).includes('2500'));assert(!JSON.stringify(list.data).includes(JOB));ok('incoming request only returns offered fee and recipient record ID');
const reqBody={concert_id:JOB,recipient_id:B,offered_fee:'350.50',extra_file_ids:[FILE],actor_id:AD};const req=await call(A,'request',reqBody);assert.equal(req.status,200);assert.equal(rpcCalls.at(-1).args.p_actor,A);assert.equal(rpcCalls.at(-1).args.p_offer,'350.50');assert.deepEqual(rpcCalls.at(-1).args.p_extra_files,[FILE]);const before=rpcCalls.length;for(const offered_fee of ['','-1','1.019','Infinity','1000001'])assert.equal((await call(A,'request',{...reqBody,offered_fee})).status,400);assert.equal(rpcCalls.length,before);ok('fee and file validation plus actor derived from verified session');
assert.equal((await call(B,'admin_directory')).status,403);const dir=await call(AD,'admin_directory');assert.equal(dir.status,200);assert.deepEqual(Object.keys(dir.data.users[0]),['id','name','email','active','role','online']);assert(!JSON.stringify(dir.data).includes('5000'));ok('admin directory returns accounts and estimated online status only');
const roster=await call(A,'substitute_directory',{actor_id:AD});assert.equal(roster.status,200);assert.equal(rpcCalls.at(-1).args.p_actor,A);assert.deepEqual(Object.keys(roster.data.substitutes[0]),['user_id','display_name','positions','phone','photo_url','accepts_requests','is_self']);assert.equal(roster.data.substitutes[0].is_self,true);assert.equal(roster.data.substitutes[1].phone,'+351912345678');assert(roster.data.substitutes[1].photo_url.includes('profiles/'+B+'/photo.png'));assert.equal(roster.data.substitutes[2].photo_url,null);assert.equal(roster.data.substitutes[2].accepts_requests,false);assert.equal(roster.data.substitutes[3].phone,null);assert.equal(roster.data.substitutes[3].photo_url,null);assert(!JSON.stringify(roster.data).includes('private@example.invalid'));assert(!JSON.stringify(roster.data).includes('photo_path'));assert.equal((await call(null,'substitute_directory')).status,401);assert.equal((await call(I,'substitute_directory')).status,403);const settings=await call(A,'settings');assert.equal(settings.data.settings.available_for_substitutions,true);assert.equal(settings.data.settings.share_phone,false);ok('all-account roster authenticates, limits phone/photo sharing, defaults new accounts to accepting requests');
const candidates=await call(A,'search',{concert_id:JOB});assert.equal(candidates.status,200);assert.equal(candidates.data.candidates[0].phone,'+351912345678');assert.equal(candidates.data.candidates[0].available,true);assert(candidates.data.candidates[0].photo_url.includes('profiles/'+B+'/photo.png'));assert.equal((await call(B,'search',{concert_id:JOB})).status,400);assert.equal((await call(A,'set_settings',{enabled:true,positions:[],share_phone:'yes'})).status,400);ok('search enriches only authorized candidate results; invalid settings rejected');
assert.equal((await call(A,'admin_registrations')).status,403);assert.equal((await call(A,'admin_review_registration',{user_id:B,response:'approve'})).status,403);const registrations=await call(AD,'admin_registrations');assert.equal(registrations.data.registrations[0].status,'pending');const approved=await call(AD,'admin_review_registration',{user_id:B,response:'approve',actor_id:A});assert.equal(approved.data.status,'approved');assert.equal(rpcCalls.at(-1).args.p_actor,AD);assert.equal((await call(AD,'admin_review_registration',{user_id:B,response:'promote'})).status,400);ok('direct registration is reviewed only by an authenticated administrator');
console.log('All '+groups+' API test groups passed.');
