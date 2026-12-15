import {createAppleClient,fail} from './icloud.mjs';
import {createOutlookClient} from './outlook.mjs';
import {refreshMicrosoft} from './outlook-oauth.mjs';
import {seal,open,sha} from './crypto.mjs';
export const config=()=>({clientId:Deno.env.get('MICROSOFT_CLIENT_ID'),clientSecret:Deno.env.get('MICROSOFT_CLIENT_SECRET'),redirectUri:Deno.env.get('SUPABASE_URL')+'/functions/v1/technical-external-calendars'});
export const encryptionKey=()=>Deno.env.get('TECHNICAL_CLOUD_KEY');
export const available=()=>({icloud:!!encryptionKey()&&encryptionKey().length>=20,outlook:!!encryptionKey()&&encryptionKey().length>=20&&!!config().clientId&&!!config().clientSecret});
export const checked=r=>{if(r.error)throw fail('Não foi possível concluir a operação.',503);return r.data};
export async function savedAccount(service,user,id){
 const r=checked(await service.from('technical_external_calendar_accounts').select('id,user_id,provider,account_key,account_email,credentials_ciphertext').eq('id',id).eq('user_id',user).maybeSingle());
 if(!r?.credentials_ciphertext)throw fail('Conta indisponível. Liga-a novamente.',409);return r;
}
export async function providerClient(service,account){
 let cred;try{cred=await open(encryptionKey(),account.user_id,account.provider+'|'+account.account_key,account.credentials_ciphertext)}catch{throw fail('Autorização indisponível. Liga novamente a conta.',409)}
 if(account.provider==='icloud')return createAppleClient(cred.email,cred.password);
 if(account.provider!=='outlook')throw fail('Fornecedor inválido.');
 if(!cred.expires_at||cred.expires_at<Date.now()+120000){
  cred=await refreshMicrosoft(config(),cred.refresh_token);
  const ciphertext=await seal(encryptionKey(),account.user_id,account.provider+'|'+account.account_key,cred);
  checked(await service.from('technical_external_calendar_accounts').update({credentials_ciphertext:ciphertext,updated_at:new Date().toISOString()}).eq('id',account.id).eq('user_id',account.user_id).eq('credentials_ciphertext',account.credentials_ciphertext));
 }
 return createOutlookClient(cred.access_token);
}
export function syncWindow(){return {start:new Date(Date.now()-30*86400000).toISOString(),end:new Date(Date.now()+365*86400000).toISOString()}}
export async function readSnapshot(client,provider,calendar,zone,window=syncWindow()){
 const r=provider==='icloud'?await client.snapshot(calendar,window.start,window.end,zone):await client.events(calendar,window.start,window.end);
 if(r.complete!==true||!Array.isArray(r.events)||r.events.length>2000)throw fail('A consulta não foi completada. As datas existentes foram conservadas.',503);
 return r;
}
export async function applySnapshot(service,link,r){
 if(r?.complete!==true||!Array.isArray(r.events)||r.events.length>2000)throw fail('Consulta incompleta.',503);
 const events=await Promise.all(r.events.map(async e=>({...e,key:await sha(JSON.stringify(['external',link.id,e.id]))})));
 return checked(await service.rpc('technical_external_apply',{p_id:link.id,p_lease:link.lease_id,p_start:r.window.start,p_end:r.window.end,p_events:events}));
}
