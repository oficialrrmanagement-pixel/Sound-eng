import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
const reply=(body:any,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const idOk=(x:any)=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
Deno.serve(async req=>{
if(req.method==='OPTIONS')return reply({});
if(req.method!=='POST')return reply({ok:false,error:'Método inválido'},405);
try{const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];if(!token)return reply({ok:false,error:'Sessão em falta'},401);
const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const {data,error}=await admin.auth.getUser(token);if(error||!data?.user)return reply({ok:false,error:'Sessão inválida'},401);
const {data:p}=await admin.from('profiles').select('id,role,active').eq('id',data.user.id).maybeSingle();if(!p?.active)return reply({ok:false,error:'Conta inativa'},403);
const b=await req.json(),target=b.id||p.id;if(!idOk(target))return reply({ok:false,error:'Identificador inválido'},400);
if(target!==p.id){if(p.role!=='admin'||typeof b.active!=='boolean'||Object.keys(b).some(k=>!['id','active'].includes(k)))return reply({ok:false,error:'Só é permitida a gestão do estado da conta'},403);
const {data:t}=await admin.from('profiles').select('id,role,active').eq('id',target).maybeSingle();if(!t||t.role==='admin')return reply({ok:false,error:'Conta indisponível'},403);
const r=await admin.from('profiles').update({active:b.active}).eq('id',target).select('id,active').single();if(r.error)throw Error('Não foi possível alterar a conta');return reply({ok:true,profile:r.data});}
const fields=['full_name','phone','nif','identification_number','base_city','photo_path'];const patch:any={};
for(const k of fields)if(k in b){const val=String(b[k]??'').trim();if(val.length>500)return reply({ok:false,error:'Campo inválido'},400);if(k==='photo_path'&&val&&(!val.startsWith('profiles/'+p.id+'/')||val.split('/').includes('..')))return reply({ok:false,error:'Fotografia inválida'},400);patch[k]=val||null;}
if('email'in b&&String(b.email||'').trim().toLowerCase()!==String(data.user.email||'').toLowerCase())return reply({ok:false,error:'A alteração de e-mail necessita de validação da nova conta.'},400);
if(!Object.keys(patch).length)return reply({ok:true});
const r=await admin.from('profiles').update(patch).eq('id',p.id).select('*').single();if(r.error)throw Error('Não foi possível guardar a ficha');return reply({ok:true,profile:r.data});
}catch{return reply({ok:false,error:'Não foi possível guardar a ficha.'},400)}
});