import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),js=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const wait=()=>new Promise(r=>setTimeout(r,20));
async function setup({url='/',signedIn=false,signup,invoke,nif='123456789',failNif=false,refreshFails=false}={}){
 const dom=new JSDOM(html,{url:'https://technical.teamduck.pt'+url,runScripts:'outside-only'});
 const w=dom.window,q=id=>w.document.getElementById(id),calls=[];
 const current={id:'11111111-1111-4111-8111-111111111111',full_name:'Técnico de teste',phone:'',identification_number:'',role:'partner',active:true,email:'test@example.invalid',permissions:{}};
 let reads=0,privateNif=nif;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
 w.supabase={createClient:()=>({
  auth:{getSession:async()=>({data:{session:signedIn?{user:current}:null}}),getUser:async()=>({data:{user:current}}),onAuthStateChange:()=>{},signOut:async()=>{throw Error('Network failed after successful registration')},signUp:async body=>{calls.push({name:'signup',body});return signup?signup(body):{data:{user:{id:current.id,identities:[{}]},session:null}}}},
  from:table=>({select:()=>({eq:()=>({single:async()=>{if(refreshFails&&++reads>1)throw Error('refresh failed');return {data:{...current}}}}),order:async()=>({data:[]})})}),
  rpc:async name=>{assert.equal(name,'my_private_profile');return failNif?{error:{message:'unavailable'}}:{data:privateNif?[{nif:privateNif}]:[]}},
  functions:{invoke:async(name,{body})=>{calls.push({name,body});if(invoke)return invoke(name,body,{current,setNif:v=>{privateNif=v}});if(name==='update-team-member'){Object.assign(current,body);if(body.nif)privateNif=body.nif;return {data:{ok:true,profile:{...current,nif:null}}}}return {data:{ok:true,email:'new@example.invalid'}}}}
 })};
 w.eval(js);await wait();
 const submit=id=>q(id).dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));
 const fillRegister=()=>{q('registerName').value='Técnico';q('registerEmail').value='new@example.invalid';q('registerPhone').value='912345678';q('registerPassword').value=q('registerPassword2').value='test123456'};
 const openProfile=async()=>{w.document.querySelector('#teamList [data-member]').click();await wait();assert(q('memberDialog').open)};
 return {w,q,calls,current,submit,fillRegister,openProfile,close:()=>dom.window.close()};
}
test('direct registration closes only after server confirms and shows pending approval',async()=>{
 const x=await setup({url:'/?registo=1',signup:async()=>({data:{user:{id:'test',identities:[{}]},session:{user:{id:'test'}}}})});
 try{x.fillRegister();x.submit('registerForm');x.submit('registerForm');await wait();assert.equal(x.calls.length,1);assert(x.q('registerScreen').classList.contains('hidden'));assert(x.q('loginNotice').textContent.includes('Dados guardados'));assert(x.q('loginNotice').textContent.includes('aprovação'));assert(x.q('app').classList.contains('hidden'));assert.equal(x.q('registerPassword').value,'');}finally{x.close()}
});
test('failed or unconfirmed signup retains inputs and does not display saved notice',async()=>{
 const x=await setup({url:'/?registo=1',signup:async()=>({error:{code:'over_email_send_rate_limit'}}),invoke:async()=>({error:{message:'unavailable'}})});
 try{x.fillRegister();x.submit('registerForm');await wait();assert(!x.q('registerScreen').classList.contains('hidden'));assert.equal(x.q('registerEmail').value,'new@example.invalid');assert.match(x.q('registerError').textContent,/não foi possível guardar o pedido de contacto/);assert(!x.q('registerSubmit').disabled);assert.equal(x.q('loginNotice').textContent,'')}finally{x.close()}
});
test('mail rate limit stores only contact, closes with explicit non-account status',async()=>{
 const x=await setup({url:'/?registo=1',signup:async()=>({error:{code:'over_email_send_rate_limit'}}),invoke:async()=>({data:{ok:true,queued:true}})});
 try{x.fillRegister();x.submit('registerForm');await wait();assert(x.q('registerScreen').classList.contains('hidden'));const call=x.calls.find(r=>r.name==='technical-registration-backlog');assert.deepEqual(Object.keys(call.body).sort(),['action','email','full_name','phone']);assert.match(x.q('loginNotice').textContent,/Ainda não foi criada uma conta/);assert.equal(x.q('registerPassword').value,'');}finally{x.close()}
});
test('anti-abuse request limit is not bypassed by queue',async()=>{
 const x=await setup({url:'/?registo=1',signup:async()=>({error:{code:'over_request_rate_limit'}})});
 try{x.fillRegister();x.submit('registerForm');await wait();assert.equal(x.calls.length,1);assert(!x.q('registerScreen').classList.contains('hidden'));}finally{x.close()}
});
test('duplicate address receives a neutral message rather than false validation',async()=>{
 const x=await setup({url:'/?registo=1',signup:async()=>({data:{user:{id:'obfuscated',identities:[]}}})});
 try{x.fillRegister();x.submit('registerForm');await wait();assert(!x.q('loginNotice').textContent.includes('Dados guardados'));assert.match(x.q('loginNotice').textContent,/Se já tens conta/);assert(x.q('app').classList.contains('hidden'))}finally{x.close()}
});
test('invite acceptance retains errors and returns to login after acknowledged save',async()=>{
 let attempt=0;const x=await setup({url:'/?invite=fixture',invoke:async()=>++attempt===1?{error:{context:{json:async()=>({error:'Convite temporariamente indisponível'})}}}:{data:{ok:true,email:'new@example.invalid'}}});
 try{x.q('inviteFullName').value='Técnico';x.q('invitePassword').value=x.q('invitePassword2').value='test123456';x.submit('inviteAcceptForm');await wait();assert(!x.q('inviteScreen').classList.contains('hidden'));assert.match(x.q('inviteError').textContent,/Convite temporariamente/);assert.equal(x.q('inviteFullName').value,'Técnico');x.submit('inviteAcceptForm');await wait();assert(x.q('inviteScreen').classList.contains('hidden'));assert.match(x.q('loginNotice').textContent,/Dados guardados.*aprovação/);assert.equal(x.q('invitePassword').value,'')}finally{x.close()}
});
test('profile confirms private NIF, keeps own role private and closes even if refresh fails',async()=>{
 const x=await setup({signedIn:true,refreshFails:true});
 try{await x.openProfile();assert.equal(x.q('memberNif').value,'123456789');x.q('memberName').value='Técnico atualizado';x.q('memberNif').value='987654321';x.submit('memberForm');x.submit('memberForm');await wait();assert.equal(x.calls.length,1);assert(!('role' in x.calls[0].body));assert(!('permissions' in x.calls[0].body));assert(!('active' in x.calls[0].body));assert.equal(x.calls[0].body.nif,'987654321');assert(!x.q('memberDialog').open);assert.match(x.q('memberNotice').textContent,/guardados e confirmados/);assert.equal(x.q('memberNif').value,'');}finally{x.close()}
});
test('profile save failure remains in dialog with inputs and inline error',async()=>{
 let attempt=0;const x=await setup({signedIn:true,invoke:async(_name,body,{current})=>{if(++attempt===1)throw Error('Sem ligação');Object.assign(current,body);return {data:{ok:true,profile:{...current}}}}});
 try{await x.openProfile();x.q('memberName').value='Novo nome';x.submit('memberForm');await wait();assert(x.q('memberDialog').open);assert.equal(x.q('memberName').value,'Novo nome');assert.match(x.q('memberSaveStatus').textContent,/Sem ligação/);assert(!x.q('memberSave').disabled);x.submit('memberForm');await wait();assert(!x.q('memberDialog').open);assert.match(x.q('memberNotice').textContent,/confirmados/)}finally{x.close()}
});
test('unavailable private NIF is not overwritten; general data can still be saved',async()=>{
 const x=await setup({signedIn:true,failNif:true});
 try{await x.openProfile();assert(x.q('memberNif').disabled);assert.match(x.q('memberSaveStatus').textContent,/sem alterar o NIF/);x.q('memberPhone').value='912345678';x.submit('memberForm');await wait();assert(!('nif' in x.calls[0].body));assert(!x.q('memberDialog').open)}finally{x.close()}
});
test('unconfirmed write remains open instead of falsely marking saved',async()=>{
 const x=await setup({signedIn:true,invoke:async(_name,body,{current})=>({data:{ok:true,profile:{...current}}})});
 try{await x.openProfile();x.q('memberPhone').value='912345678';x.submit('memberForm');await wait();assert(x.q('memberDialog').open);assert.match(x.q('memberSaveStatus').textContent,/não confirmou/);assert.equal(x.q('memberPhone').value,'912345678');assert.equal(x.q('memberNotice').textContent,'')}finally{x.close()}
});

test('SMTP 535 mapped to unexpected_failure preserves only contact and states account creation is unconfirmed',async()=>{
 const x=await setup({url:'/?registo=1',signup:async()=>({error:{code:'unexpected_failure',status:500,message:'Error sending confirmation email'}}),invoke:async()=>({data:{ok:true,queued:true}})});
 try{x.fillRegister();x.submit('registerForm');await wait();assert(x.q('registerScreen').classList.contains('hidden'));const call=x.calls.find(r=>r.name==='technical-registration-backlog');assert.deepEqual(Object.keys(call.body).sort(),['action','email','full_name','phone']);assert.match(x.q('loginNotice').textContent,/Não foi possível confirmar a criação da conta/);assert.equal(x.q('registerPassword').value,'');}finally{x.close()}
});
test('SMTP failure and failed contact queue leaves form open and never says saved',async()=>{
 const x=await setup({url:'/?registo=1',signup:async()=>({error:{status:503}}),invoke:async()=>({error:{message:'unavailable'}})});
 try{x.fillRegister();x.submit('registerForm');await wait();assert(!x.q('registerScreen').classList.contains('hidden'));assert.equal(x.q('registerEmail').value,'new@example.invalid');assert.match(x.q('registerError').textContent,/não foi possível guardar o pedido de contacto/);assert.equal(x.q('loginNotice').textContent,'')}finally{x.close()}
});

test('direct invite request sends no password, closes after saving, and never creates an account',async()=>{
 const x=await setup({url:'/?registo=1',invoke:async()=>({data:{ok:true,queued:true}})});
 try{x.fillRegister();x.q('registerPassword').value=x.q('registerPassword2').value='';x.q('registerInviteRequest').click();x.q('registerInviteRequest').click();await wait();assert.equal(x.calls.length,1);assert.equal(x.calls[0].name,'technical-registration-backlog');assert.deepEqual(Object.keys(x.calls[0].body).sort(),['action','email','full_name','phone']);assert.match(x.q('loginNotice').textContent,/Este pedido não cria uma conta/);assert(x.q('app').classList.contains('hidden'));assert(x.q('registerScreen').classList.contains('hidden'));}finally{x.close()}
});
test('failed invite request retains contact details and does not show success',async()=>{
 const x=await setup({url:'/?registo=1',invoke:async()=>({error:{message:'unavailable'}})});
 try{x.fillRegister();x.q('registerInviteRequest').click();await wait();assert(!x.q('registerScreen').classList.contains('hidden'));assert.equal(x.q('registerName').value,'Técnico');assert.match(x.q('registerError').textContent,/Não foi possível guardar/);assert.equal(x.q('loginNotice').textContent,'');}finally{x.close()}
});

test('manual confirmation opens with token in memory and activates only on server acknowledgement',async()=>{
 const token='c'.repeat(64);const x=await setup({url:'/#tdConfirm='+token,invoke:async()=>({data:{ok:true,active:true,email:'new@example.invalid'}})});
 try{assert(!x.q('manualConfirmScreen').classList.contains('hidden'));assert.equal(x.w.location.hash,'');x.q('manualConfirmPassword').value=x.q('manualConfirmPassword2').value='Password9';x.submit('manualConfirmForm');await wait();assert.equal(x.calls.length,1);assert.equal(x.calls[0].name,'technical-registration-confirmation');assert.equal(x.calls[0].body.token,token);assert.equal(x.calls[0].body.action,'redeem');assert.match(x.q('loginNotice').textContent,/A conta está ativa/);assert(x.q('manualConfirmScreen').classList.contains('hidden'));assert.equal(x.q('manualConfirmPassword').value,'');}finally{x.close()}
});
