// Server-only Microsoft OAuth transport. Session/state/PKCE ownership must
// be persisted by the authenticated Team Duck route before these are used.
const tenant='https://login.microsoftonline.com/common/oauth2/v2.0/';
const scope='openid email profile offline_access User.Read Calendars.Read Calendars.Read.Shared';
const required=['Calendars.Read','Calendars.Read.Shared'];
const fail=(msg,status=400)=>Object.assign(Error(msg),{status});
function checkConfig(config){
 if(!config?.clientId||!config?.clientSecret||!config?.redirectUri)throw fail('Microsoft ainda não foi configurado no servidor.',503);
 const url=new URL(config.redirectUri);if(url.protocol!=='https:'||url.username||url.password||url.hash||url.search)throw fail('Redirecionamento Microsoft inválido.',503);
 return config;
}
const isProof=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43,128}$/.test(x);
export function createMicrosoftAuthorization(config,{state,challenge}){
 const c=checkConfig(config);if(!isProof(state)||!isProof(challenge))throw fail('Estado ou prova de autorização inválida.');
 const url=new URL('authorize',tenant);
 for(const [k,v] of Object.entries({client_id:c.clientId,redirect_uri:c.redirectUri,response_type:'code',response_mode:'query',scope,state,code_challenge:challenge,code_challenge_method:'S256',prompt:'select_account'}))url.searchParams.set(k,v);
 return url.href;
}
async function tokenRequest(config,params,request){
 const c=checkConfig(config);let response;
 try{response=await request(new URL('token',tenant),{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:c.clientId,client_secret:c.clientSecret,...params}),redirect:'error',signal:AbortSignal.timeout(12000)});}catch{throw fail('Microsoft temporariamente indisponível.',503);}
 const data=await response.json().catch(()=>({}));
 if(!response.ok||!data.access_token){
  if(data.error==='invalid_grant'||data.error==='interaction_required')throw fail('A autorização Microsoft tem de ser renovada.',409);
  if(data.error==='invalid_client'||data.error==='unauthorized_client')throw fail('A ligação Microsoft necessita de configuração no servidor.',503);
  throw fail('Não foi possível concluir a autorização Microsoft.',503);
 }
 if(!data.scope&&params.grant_type==='authorization_code')throw fail('Microsoft não devolveu a lista de permissões.',403);
 if(data.scope){
  const granted=new Set(data.scope.split(/\s+/).map(s=>s.toLowerCase()));
  if(!required.every(s=>granted.has(s.toLowerCase())||granted.has('https://graph.microsoft.com/'+s.toLowerCase())))throw fail('Não foram autorizadas as agendas Microsoft pessoais e partilhadas.',403);
 }
 if(typeof data.access_token!=='string')throw fail('Autorização Microsoft inválida.',502);
 return {access_token:data.access_token,refresh_token:data.refresh_token,expires_at:Date.now()+Math.max(60,Number(data.expires_in||3600)-60)*1000};
}
export async function exchangeMicrosoftCode(config,{code,verifier},request=fetch){
 const c=checkConfig(config);if(!isProof(verifier)||typeof code!=='string'||!code||code.length>8192)throw fail('Pedido Microsoft inválido.');
 const t=await tokenRequest(c,{grant_type:'authorization_code',code,code_verifier:verifier,redirect_uri:c.redirectUri},request);
 if(typeof t.refresh_token!=='string'||!t.refresh_token)throw fail('Microsoft não devolveu uma autorização de acesso em segundo plano.',403);
 // Obtain the account identity only from the authorized Microsoft Graph /me.
 let me;try{me=await request('https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName',{method:'GET',headers:{Authorization:'Bearer '+t.access_token},redirect:'error',signal:AbortSignal.timeout(12000)});}catch{throw fail('Não foi possível consultar a identidade Microsoft.',503);}
 const profile=await me.json().catch(()=>({}));if(!me.ok||typeof profile.id!=='string'||!profile.id||!(profile.mail||profile.userPrincipalName))throw fail('Não foi possível identificar a conta Microsoft.',403);
 return {account_key:profile.id,account_email:profile.mail||profile.userPrincipalName,credentials:t};
}
export async function refreshMicrosoft(config,refreshToken,request=fetch){
 if(typeof refreshToken!=='string'||!refreshToken)throw fail('A autorização Microsoft tem de ser renovada.',409);
 const t=await tokenRequest(config,{grant_type:'refresh_token',refresh_token:refreshToken,scope},request);
 return {...t,refresh_token:t.refresh_token||refreshToken};
}
