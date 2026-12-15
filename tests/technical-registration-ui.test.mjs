import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM(readFileSync(new URL('../index.html',import.meta.url),'utf8'),{url:'https://technical.teamduck.pt/?registo=1',runScripts:'outside-only'});
const w=dom.window,d=w.document;const q=id=>d.getElementById(id);
let signups=[];let listeners=[];
w.supabase={createClient:()=>({auth:{
 getSession:async()=>({data:{session:null},error:null}),
 onAuthStateChange:fn=>{listeners.push(fn);fn('INITIAL_SESSION',null)},
 signUp:async()=>{throw Error('must not use email signup')},
 signOut:async()=>({error:null})
},functions:{invoke:async(name,{body})=>{assert.equal(name,'technical-registration-direct');signups.push(body);return {data:{ok:true,received:true}}}}})};
w.eval(readFileSync(new URL('../app.js',import.meta.url),'utf8'));
await new Promise(r=>setTimeout(r,15));
assert(!q('registerScreen').classList.contains('hidden'));assert(q('app').classList.contains('hidden'));
q('registerName').value='Técnico de teste';q('registerEmail').value='test@example.invalid';q('registerPhone').value='912345678';q('registerPassword').value='test_password_1';q('registerPassword2').value='different_password';
q('registerForm').dispatchEvent(new w.Event('submit',{cancelable:true}));await new Promise(r=>setTimeout(r,10));assert.equal(signups.length,0);assert(q('registerError').textContent.includes('coincidem'));
q('registerPassword2').value='test_password_1';q('registerForm').dispatchEvent(new w.Event('submit',{cancelable:true}));await new Promise(r=>setTimeout(r,10));
assert.equal(signups.length,1);assert.equal(signups[0].full_name,'Técnico de teste');assert.equal(signups[0].email,'test@example.invalid');assert(!('role' in signups[0]));assert(!('active' in signups[0]));assert.equal(q('registerInviteRequest'),null);assert(q('registerScreen').classList.contains('hidden'));assert(!q('login').classList.contains('hidden'));assert(q('loginNotice').textContent.includes('aprovação'));assert(q('app').classList.contains('hidden'));assert.equal(q('registerPassword').value,'');
console.log('PASS direct registration link, client validation, direct server registration without email and pending approval notice');
dom.window.close();
