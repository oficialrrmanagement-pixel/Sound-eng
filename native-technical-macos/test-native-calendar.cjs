const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(require('node:path').join(__dirname,'native-calendar.js'),'utf8');
const owner='a0b1c2d3-1111-2222-3333-aabbccddeeff';const other='a0b1c2d3-1111-2222-3333-aabbccddff00';
const active='a0b1c2d3-1111-2222-3333-aabbccdd0001',revoked='a0b1c2d3-1111-2222-3333-aabbccdd0002',phone='a0b1c2d3-1111-2222-3333-aabbccdd0003';
const tick=()=>new Promise(r=>setTimeout(r,5));
function fixture({role='admin',origin='https://technical.teamduck.pt',framed=false,badLink=false}={}){
 const messages=[],calls=[],events={},notices=[];let user=owner,opened=0,authListener,observer,hidden=false;
 const app={get hidden(){return hidden},classList:{contains:()=>hidden}};
 const env={location:{origin},URL,document:{readyState:'complete',getElementById:id=>id==='app'?app:null,addEventListener:(event,fn)=>events[event]=fn},
  MutationObserver:class{constructor(f){observer=f}observe(){}},
  me:{role},webkit:{messageHandlers:{teamDuckNativeCalendar:{postMessage:x=>messages.push(JSON.parse(JSON.stringify(x)))}}},
  toast:m=>notices.push(m),alert:m=>notices.push(m),TeamDuckDevices:{open:()=>opened++},
  sb:{auth:{getUser:async()=>({data:{user:{id:user}}}),onAuthStateChange:f=>authListener=f},functions:{invoke:async(n,{body})=>{
   assert.equal(n,'technical-device-link');calls.push(body);
   if(body.action==='list')return {data:{devices:[{id:active,platform:'mac'},{id:revoked,platform:'mac',revoked_at:'date'},{id:phone,platform:'iphone'}]}};
   if(body.action==='pair')return {data:{profile_url:badLink?'https://untrusted.example/?profile='+'a'.repeat(64):'https://fnuchugrbwvmmtfbpboa.supabase.co/functions/v1/technical-device-link?profile='+'a'.repeat(64)}};
   throw Error('unapproved action');
  }}}
 };
 env.window=env;env.top=framed?{}:env;vm.createContext(env);vm.runInContext(src,env);
 return {env,messages,calls,events,notices,get opened(){return opened},setUser:v=>user=v,signOut:()=>authListener('SIGNED_OUT',null),hide:()=>{hidden=true;observer()}};
}
(async()=>{
 const t=fixture();await tick();
 assert.equal(t.messages[0].type,'resume');assert.deepEqual(t.messages[0].deviceIDs,[active]);assert(t.calls.every(c=>c.action==='list'));
 let intercepted=false;t.events.click({target:{closest:s=>s==='#tdDeviceNav'?{}:null},preventDefault:()=>intercepted=true,stopImmediatePropagation(){}});
 await tick();assert(intercepted);assert.equal(t.messages.at(-1).type,'open');assert.equal(t.messages.at(-1).owner,owner);
 await t.env.TeamDuckNativeCalendar.pair(owner,'nonce');const m=t.messages.at(-1);assert.equal(m.type,'setup');assert.equal(m.owner,owner);assert.equal(m.nonce,'nonce');assert.equal(new URL(m.config).searchParams.get('format'),'bridge');
 assert(t.calls.filter(c=>c.action==='pair').length===1);assert(!JSON.stringify(t.messages).includes('password'));
 t.setUser(other);await t.env.TeamDuckNativeCalendar.pair(owner,'mismatch');assert.equal(t.messages.at(-1).type,'pairError');assert.equal(t.calls.filter(c=>c.action==='pair').length,1);
 t.signOut();assert.equal(t.messages.at(-1).type,'signOut');t.hide();await t.env.TeamDuckNativeCalendar.open(true);assert.equal(t.messages.at(-1).type,'signOut');
 const bad=fixture({badLink:true});await tick();await bad.env.TeamDuckNativeCalendar.pair(owner,'invalid');assert.equal(bad.messages.at(-1).type,'pairError');
 const tech=fixture({role:'partner'});await tick();await tech.env.TeamDuckNativeCalendar.open(true);assert.equal(tech.opened,1);assert.equal(tech.messages.length,0);assert.equal(tech.calls.length,0);
 for(const opts of [{origin:'https://other.invalid'},{framed:true}]){const e=fixture(opts);assert(!e.env.TeamDuckNativeCalendar);assert.equal(e.messages.length,0)}
 assert(!/signInWithOAuth|google-calendar-sync|teamduckcalendar:\/\//.test(src));
 console.log('PASS: authenticated native menu, active devices only, one-use native setup, account switch/logout, rejected external origins and frames, technician fallback, no OAuth or external connector')
})().catch(e=>{console.error(e);process.exit(1)});
