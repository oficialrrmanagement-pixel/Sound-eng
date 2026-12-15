const encoder=new TextEncoder(),decoder=new TextDecoder();
const b64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const un64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
export const random=()=>b64url(crypto.getRandomValues(new Uint8Array(32)));
export const isToken=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
export const sha=async s=>b64url(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s))));
async function key(secret){if(!secret||secret.length<20)throw Error('Missing encryption configuration');const material=await crypto.subtle.importKey('raw',encoder.encode(secret),'HKDF',false,['deriveKey']);return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode('pt.teamduck.technical.external.calendar.v1'),info:encoder.encode('account-credential-encryption')},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
export async function seal(secret,owner,subject,value){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(owner+'|external|'+subject)},await key(secret),encoder.encode(JSON.stringify(value)));return 'v1.'+b64url(iv)+'.'+b64url(new Uint8Array(data));}
export async function open(secret,owner,subject,sealed){const [version,iv,value]=sealed.split('.');if(version!=='v1')throw Error('Unknown encryption format');const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(iv),additionalData:encoder.encode(owner+'|external|'+subject)},await key(secret),un64(value));return JSON.parse(decoder.decode(data));}
