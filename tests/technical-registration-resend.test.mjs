import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
async function boot(result){
 const dom=new JSDOM(html,{url:'https://technical.teamduck.pt/',runScripts:'outside-only'});
 const w=dom.window,q=id=>w.document.getElementById(id);let calls=[];
 w.supabase={createClient:()=>({auth:{
  getSession:async()=>({data:{session:null},error:null}),
  onAuthStateChange:()=>{},
  resend:async body=>{calls.push(body);return typeof result==='function'?result():result},
  signUp:()=>{throw Error('must never sign up')},
  signInWithPassword:()=>{throw Error('must never sign in')}
 }})};
 w.eval(app);await new Promise(r=>setTimeout(r,5));
 return {dom,q,calls,click:async()=>{q('resendRegistration').click();await new Promise(r=>setTimeout(r,5))}};
}
test('invalid email blocks resend and focuses address field',async()=>{
 const x=await boot({error:null});try{await x.click();assert.equal(x.calls.length,0);assert.match(x.q('loginError').textContent,/Indica/);assert.equal(x.q('resendRegistration').disabled,false)}finally{x.dom.window.close()}
});
test('existing signup resend uses only email and generic acknowledgement; cooldown blocks repeats',async()=>{
 const x=await boot({error:null});try{x.q('email').value='tech@example.invalid';x.q('password').value='private-not-sent';await x.click();assert.equal(x.calls.length,1);assert.equal(x.calls[0].type,'signup');assert.equal(x.calls[0].email,'tech@example.invalid');assert.equal(x.calls[0].options.emailRedirectTo,'https://technical.teamduck.pt/');assert.equal(Object.hasOwn(x.calls[0],'password'),false);assert.match(x.q('loginNotice').textContent,/Se existir um registo/);assert.equal(x.q('resendRegistration').disabled,true);await x.click();assert.equal(x.calls.length,1)}finally{x.dom.window.close()}
});
test('provider quota failure does not display successful send',async()=>{
 const x=await boot({error:{code:'over_email_send_rate_limit',status:429}});try{x.q('email').value='tech@example.invalid';await x.click();assert.match(x.q('loginError').textContent,/temporariamente limitado/);assert.equal(x.q('loginNotice').textContent,'')}finally{x.dom.window.close()}
});
test('network failure shows error without clearing address',async()=>{
 const x=await boot(()=>{throw Error('offline')});try{x.q('email').value='tech@example.invalid';await x.click();assert.match(x.q('loginError').textContent,/comunicar/);assert.equal(x.q('email').value,'tech@example.invalid')}finally{x.dom.window.close()}
});
