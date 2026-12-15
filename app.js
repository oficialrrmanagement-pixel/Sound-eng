const SUPABASE_URL='https://fnuchugrbwvmmtfbpboa.supabase.co';
const SUPABASE_KEY='sb_publishable_6onPy_AryFOeIp5XGgwcQA_OrgCijmm';
const sb=supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storage:window.localStorage,storageKey:'team-duck-v5-auth'}});
const $=id=>document.getElementById(id);let artists=[],concerts=[],team=[],invites=[],files=[],me=null,currentArtist=null,appVisible=false;
const MAX_LOGICAL_FILE=500*1024*1024,PART_SIZE=20*1024*1024;
const esc=s=>String(s??'').replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));
const money=v=>new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'}).format(Number(v||0));
const dt=v=>v?new Intl.DateTimeFormat('pt-PT',{dateStyle:'medium',timeStyle:'short'}).format(new Date(v)):'';
const roleLabel=r=>({admin:'Administrador',partner:'Técnico',substitute:'Técnico'})[r]||r||'Equipa';
const can=p=>!!me?.active && (p==='team_manage'?me.role==='admin':true);
function toast(msg){const t=$('toast');if(!t)return;t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),3500)}
function showLogin(){$('manualConfirmScreen').classList.add('hidden');$('registerScreen').classList.add('hidden');me=null;artists=[];concerts=[];team=[];$('inviteScreen').classList.add('hidden');$('login').classList.remove('hidden');$('app').classList.add('hidden');appVisible=false}
async function showApp(){if(appVisible)return;await loadAll();if(!me?.active)return;appVisible=true;$('manualConfirmScreen').classList.add('hidden');$('registerScreen').classList.add('hidden');$('inviteScreen').classList.add('hidden');$('login').classList.add('hidden');$('app').classList.remove('hidden')}
async function loadAll(){const {data:{user}}=await sb.auth.getUser();if(!user){showLogin();return false}const m=await sb.from('profiles').select('*').eq('id',user.id).single();if(m.error||!m.data?.active){me=null;artists=[];concerts=[];team=[];showLogin();$('loginError').textContent='Conta inativa ou ainda a aguardar aprovação.';return false}me=m.data;const [a,c]=await Promise.all([sb.from('artists').select('*').order('name'),sb.from('concerts').select('*,artists(name)').order('starts_at')]);artists=a.data||[];concerts=c.data||[];team=[me];invites=[];render();return true}
function render(){const future=concerts.filter(c=>new Date(c.starts_at)>=new Date()&&!c.closed);$('whoami').textContent=`${me?.full_name||me?.email||'Sound Engineer Management'} · ${roleLabel(me?.role)}`;$('statConcerts').textContent=future.length;$('statArtists').textContent=artists.length;$('statDue').textContent=can('financials_view')?money(concerts.filter(c=>!c.closed).reduce((s,c)=>s+Math.max(0,Number(c.fee_override||0)-Number(c.amount_received||0)),0)):'—';const workCard=c=>`<article class="item" data-concert-id="${c.id}"><div><strong>${esc(c.artists?.name||'Trabalho')}${c.concert_type?' · '+esc(c.concert_type):''}</strong><small>${dt(c.starts_at)} · ${esc(c.city||c.venue||'Local por definir')} · ${esc(c.work_position||'')}</small></div>${can('financials_view')?`<span class="money">${money(c.fee_override)}</span>`:''}</article>`;$('nextConcerts').innerHTML=future.slice(0,5).map(workCard).join('')||'<div class="empty">Sem trabalhos futuros.</div>';$('concerts').innerHTML=concerts.filter(c=>!c.closed).map(workCard).join('')||'<div class="empty">Sem trabalhos.</div>';$('artistList').innerHTML=artists.map(a=>`<article class="item"><div><strong>${esc(a.name)}</strong><small>${esc(a.contact_email||a.contact_phone||'Sem contacto')}</small></div><div class="file-actions">${can('financials_view')?`<span class="money">${money(a.base_fee)}</span>`:''}<button type="button" class="secondary tiny" data-artist-files="${a.id}">Ficheiros</button></div></article>`).join('')||'<div class="empty">Sem artistas.</div>';document.querySelectorAll('[data-artist-files]').forEach(b=>b.onclick=()=>openArtistFiles(b.dataset.artistFiles));$('teamList').innerHTML=team.map(p=>`<article class="item clickable" data-member="${p.id}"><div><strong>${esc(p.full_name||p.email||'Membro')}</strong><small>${esc(p.email||'')} · ${roleLabel(p.role)} · ${p.active?'ativo':'inativo'}</small></div></article>`).join('')||'<div class="empty">Sem membros.</div>';document.querySelectorAll('[data-member]').forEach(x=>x.onclick=()=>openMember(x.dataset.member));$('inviteList').innerHTML=can('team_manage')?(invites.map(i=>`<article class="item"><div><strong>${esc(i.email)}</strong><small>${roleLabel(i.role)} · ${i.accepted_at?'aceite':i.revoked_at?'revogado':new Date(i.expires_at)<new Date()?'expirado':'pendente'}</small></div></article>`).join('')||'<div class="empty">Sem convites.</div>'):'<div class="empty">Só administradores podem gerir convites.</div>';$('newMember').classList.add('hidden');$('newArtist').classList.toggle('hidden',!can('artists_manage'));$('newConcert').classList.toggle('hidden',!can('concerts_manage'));$('concertArtist').innerHTML='<option value="">Selecionar</option>'+artists.map(a=>`<option value="${a.id}">${esc(a.name)}</option>`).join('')}
async function openArtistFiles(id){currentArtist=artists.find(a=>a.id===id);if(!currentArtist)return;$('artistFilesTitle').textContent='Ficheiros · '+currentArtist.name;$('artistFilesDialog').showModal();await loadArtistFiles()}
async function loadArtistFiles(){const r=await sb.from('artist_files').select('*').eq('artist_id',currentArtist.id).order('created_at',{ascending:false});files=r.data||[];$('artistFiles').innerHTML=files.map(f=>`<article class="item"><div><strong>${esc(f.file_name)}</strong><small>${esc(f.category)} · ${Math.round((f.size_bytes||0)/1048576)} MB${Array.isArray(f.chunks)&&f.chunks.length>1?' · ficheiro grande':''}</small></div><div class="file-actions"><button type="button" class="secondary tiny" data-openfile="${f.id}">Abrir</button>${can('files_manage')?`<button type="button" class="danger tiny" data-deletefile="${f.id}">Apagar</button>`:''}</div></article>`).join('')||'<div class="empty">Sem ficheiros.</div>';document.querySelectorAll('[data-openfile]').forEach(b=>b.onclick=()=>openFile(b.dataset.openfile));document.querySelectorAll('[data-deletefile]').forEach(b=>b.onclick=()=>deleteFile(b.dataset.deletefile))}
function fileParts(f){return Array.isArray(f.chunks)&&f.chunks.length?f.chunks:(f.storage_path?[f.storage_path]:[])}
async function openFile(id){const f=files.find(x=>x.id===id);if(!f)return;const parts=fileParts(f);if(!parts.length)return toast('Ficheiro sem dados.');const popup=window.open('about:blank','_blank');$('uploadProgress').classList.remove('hidden');$('uploadBar').style.width='0%';$('uploadText').textContent='A preparar ficheiro…';try{const blobs=[];for(let i=0;i<parts.length;i++){const s=await sb.storage.from('artist-files').createSignedUrl(parts[i],3600);if(s.error)throw s.error;const resp=await fetch(s.data.signedUrl);if(!resp.ok)throw new Error('Não foi possível ler uma parte do ficheiro.');blobs.push(await resp.blob());const pct=Math.round(((i+1)/parts.length)*100);$('uploadBar').style.width=pct+'%';$('uploadText').textContent=`A preparar ficheiro… ${pct}%`}const blob=new Blob(blobs,{type:f.mime_type||'application/octet-stream'}),url=URL.createObjectURL(blob);$('uploadProgress').classList.add('hidden');if(popup)popup.location.href=url;else{const a=document.createElement('a');a.href=url;a.target='_blank';a.download=f.file_name;document.body.appendChild(a);a.click();a.remove()}setTimeout(()=>URL.revokeObjectURL(url),10*60*1000)}catch(err){console.error(err);$('uploadProgress').classList.add('hidden');if(popup)popup.close();toast('Não foi possível abrir o ficheiro.') }}
async function deleteFile(id){const f=files.find(x=>x.id===id);if(!f||!confirm('Apagar '+f.file_name+'?'))return;const parts=fileParts(f);if(parts.length){const r=await sb.storage.from('artist-files').remove(parts);if(r.error)return toast(r.error.message)}await sb.from('artist_files').delete().eq('id',id);toast('Ficheiro apagado');await loadArtistFiles()}
async function uploadLargeFile(file,category){if(file.size>MAX_LOGICAL_FILE)throw new Error('Limite máximo: 500 MB.');const safe=file.name.replace(/[^A-Za-z0-9_.()'!*,&$@=;:+? -]/g,'_'),uploadId=crypto.randomUUID(),totalParts=Math.ceil(file.size/PART_SIZE),paths=[];try{for(let i=0;i<totalParts;i++){const start=i*PART_SIZE,end=Math.min(file.size,start+PART_SIZE),blob=file.slice(start,end),partPath=`${currentArtist.id}/${category}/${uploadId}/part-${String(i+1).padStart(3,'0')}-${safe}`;const r=await sb.storage.from('artist-files').upload(partPath,blob,{contentType:'application/octet-stream',cacheControl:'3600',upsert:false});if(r.error)throw r.error;paths.push(partPath);const pct=Math.round((end/file.size)*100);$('uploadBar').style.width=pct+'%';$('uploadText').textContent=`${pct}% · ${Math.round(end/1048576)} de ${Math.round(file.size/1048576)} MB`}return paths}catch(err){if(paths.length)await sb.storage.from('artist-files').remove(paths);throw err}}
$('artistFilePicker').onchange=async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;if(!can('files_manage'))return toast('Sem permissão para carregar ficheiros.');if(file.size>MAX_LOGICAL_FILE)return toast('Limite máximo: 500 MB por ficheiro.');const category=$('artistFileCategory').value;$('uploadProgress').classList.remove('hidden');$('uploadBar').style.width='0%';$('uploadText').textContent='A preparar upload…';try{const paths=await uploadLargeFile(file,category);const {data:{user}}=await sb.auth.getUser();const r=await sb.from('artist_files').insert({artist_id:currentArtist.id,file_name:file.name,storage_path:paths[0],chunks:paths,mime_type:file.type||'application/octet-stream',size_bytes:file.size,category,uploaded_by:user.id});if(r.error){await sb.storage.from('artist-files').remove(paths);throw r.error}$('uploadProgress').classList.add('hidden');toast('Ficheiro carregado');await loadArtistFiles()}catch(err){console.error(err);$('uploadProgress').classList.add('hidden');toast('Falha no upload: '+(err?.message||'erro desconhecido'))}};
function permissionDefaults(role){return role==='admin'?['artists_manage','files_manage','concerts_manage','financials_view','documents_manage','team_manage']:role==='partner'?['artists_manage','files_manage','concerts_manage','financials_view']:[]}
function setInviteDefaults(){const d=permissionDefaults($('inviteRole').value);document.querySelectorAll('[data-perm]').forEach(c=>c.checked=d.includes(c.dataset.perm))}
$('inviteRole').onchange=setInviteDefaults;setInviteDefaults();
$('newMember').onclick=()=>{$('inviteDialog').showModal();setInviteDefaults()};$('newArtist').onclick=()=>$('artistDialog').showModal();$('newConcert').onclick=()=>$('concertDialog').showModal();
$('inviteForm').onsubmit=async e=>{e.preventDefault();const permissions={};document.querySelectorAll('[data-perm]').forEach(c=>permissions[c.dataset.perm]=c.checked);const r=await sb.functions.invoke('create-team-invite',{body:{email:$('inviteMemberEmail').value.trim(),role:$('inviteRole').value,permissions}});if(r.error||!r.data?.ok)return toast(r.data?.error||r.error?.message||'Erro ao criar convite');const link=`${location.origin}${location.pathname}?invite=${encodeURIComponent(r.data.invitation.token)}`;$('inviteDialog').close();$('inviteLink').value=link;$('inviteLinkDialog').showModal();e.target.reset();setInviteDefaults();await loadAll()};
$('copyInvite').onclick=async()=>{await navigator.clipboard.writeText($('inviteLink').value);toast('Link copiado')};$('shareInvite').onclick=async()=>{const url=$('inviteLink').value;if(navigator.share)await navigator.share({title:'Convite Team Duck',text:'Cria as tuas credenciais Team Duck neste link:',url});else{await navigator.clipboard.writeText(url);toast('Link copiado')}};
// A technician edits only their own profile. The server confirms persistence.
let memberOpening=0,memberSaving=false,privateNifLoaded=false,previousNif='';
const memberStatus=(message,error=false)=>{const n=$('memberSaveStatus');n.textContent=message;n.classList.toggle('error',error);n.setAttribute('role',error?'alert':'status')};
const fieldValue=v=>String(v??'').trim();
async function edgeError(r,fallback){let message=r?.data?.error;try{message=message||(await r?.error?.context?.json())?.error}catch{}return typeof message==='string'&&message.trim()?message.slice(0,250):fallback}
async function ownPrivateNif(){const r=await sb.rpc('my_private_profile');if(r.error||!Array.isArray(r.data))throw Error('Não foi possível consultar o teu NIF.');return fieldValue(r.data[0]?.nif)}
async function openMember(id){
 const p=team.find(x=>x.id===id);if(!p||id!==me?.id||memberSaving)return;
 const nonce=++memberOpening;privateNifLoaded=false;previousNif='';
 $('memberId').value=p.id;$('memberName').value=p.full_name||'';$('memberPhone').value=p.phone||'';$('memberNif').value='';$('memberNif').disabled=true;$('memberIdNumber').value=p.identification_number||'';
 $('memberNotice').textContent='';memberStatus('A carregar os teus dados…');$('memberSave').disabled=true;
 $('memberDialog').showModal();
 try{
  const nif=await ownPrivateNif();
  if(nonce!==memberOpening||!$('memberDialog').open)return;
  previousNif=nif;privateNifLoaded=true;$('memberNif').value=nif;$('memberNif').disabled=false;memberStatus('');
 }catch{
  if(nonce!==memberOpening||!$('memberDialog').open)return;
  memberStatus('Não foi possível carregar o NIF. Podes guardar os restantes dados sem alterar o NIF.',true);
 }finally{if(nonce===memberOpening&&$('memberDialog').open)$('memberSave').disabled=false}
}
$('memberDialog').addEventListener('cancel',e=>{if(memberSaving)e.preventDefault()});
$('memberDialog').addEventListener('close',()=>{memberOpening++;privateNifLoaded=false;previousNif='';$('memberNif').value='';memberStatus('')});
$('memberForm').onsubmit=async e=>{
 e.preventDefault();const f=$('memberForm'),button=$('memberSave'),id=$('memberId').value;
 if(memberSaving||button.disabled||!$('memberDialog').open)return;
 if(!me?.active||id!==me.id){memberStatus('Só podes guardar a tua própria ficha.',true);return}
 const body={id,full_name:fieldValue($('memberName').value),phone:fieldValue($('memberPhone').value),identification_number:fieldValue($('memberIdNumber').value)};
 if(!body.full_name){memberStatus('Indica o nome completo.',true);$('memberName').focus();return}
 if(privateNifLoaded){
  const nif=fieldValue($('memberNif').value);
  if(previousNif&&!nif){memberStatus('Mantém o NIF guardado ou indica um novo NIF. A remoção não está disponível nesta ficha.',true);return}
  if(nif&&nif!==previousNif)body.nif=nif;
 }
 memberSaving=true;button.disabled=true;button.textContent='A guardar…';f.setAttribute('aria-busy','true');memberStatus('A guardar e confirmar os dados…');
 const locked=[...f.querySelectorAll('input,button')].map(x=>[x,x.disabled]);locked.forEach(([x])=>x.disabled=true);
 let saved=false;
 try{
  const r=await sb.functions.invoke('update-team-member',{body});
  if(r.error||!r.data?.ok)throw Error(await edgeError(r,'Não foi possível guardar a ficha. Verifica a ligação e tenta novamente.'));
  const p=r.data.profile;
  if(!p||p.id!==id||['full_name','phone','identification_number'].some(k=>fieldValue(p[k])!==body[k]))throw Error('A resposta do servidor não confirmou todos os dados. Tenta novamente.');
  if(body.nif){
   let persisted;try{persisted=await ownPrivateNif()}catch{throw Error('Os dados gerais foram guardados, mas não foi possível confirmar o NIF. Tenta novamente.')}
   if(persisted!==body.nif)throw Error('Os dados gerais foram guardados, mas o NIF não foi confirmado. Tenta novamente.');
  }
  // Update only the current technician's local record; never retain NIF in the public profile.
  const safeProfile={...p,nif:null};me={...me,...safeProfile};team=team.map(t=>t.id===id?{...t,...safeProfile}:t);
  saved=true;
 }catch(err){memberStatus(err?.message||'Não foi possível guardar. Os campos preenchidos foram mantidos.',true)}
 finally{locked.forEach(([x,disabled])=>x.disabled=disabled);button.disabled=false;button.textContent='Guardar';f.removeAttribute('aria-busy');memberSaving=false}
 if(!saved)return;
 $('memberDialog').close();$('memberNotice').textContent='Dados guardados e confirmados.';toast('Dados guardados e confirmados.');
 try{render();await loadAll()}catch{} // A refresh failure cannot invalidate a successful save.
};
$('artistForm').onsubmit=async e=>{e.preventDefault();if(!can('artists_manage'))return toast('Sem permissão.');const {data:{user}}=await sb.auth.getUser();const r=await sb.from('artists').insert({name:$('artistName').value.trim(),base_fee:$('artistFee').value||null,contact_phone:$('artistPhone').value||null,contact_email:$('artistEmail').value||null,notes:$('artistNotes').value||null,created_by:user.id,principal_technician_id:user.id});if(r.error)return toast(r.error.message);$('artistDialog').close();e.target.reset();toast('Artista guardado');await loadAll()};
$('concertForm').onsubmit=async e=>{e.preventDefault();if(!can('concerts_manage'))return toast('Sem permissão.');const {data:{user}}=await sb.auth.getUser();const r=await sb.from('concerts').insert({artist_id:$('concertArtist').value,concert_type:$('concertType').value.trim()||null,starts_at:new Date($('concertStart').value).toISOString(),ends_at:$('concertEnd').value?new Date($('concertEnd').value).toISOString():null,venue:$('concertVenue').value||null,city:$('concertCity').value||null,work_position:$('concertPosition').value,fee_override:$('concertFee').value||null,amount_received:$('concertReceived').value||0,notes:$('concertNotes').value||null,status:$('concertBooking').value==='cancelled'?'cancelled':'confirmed',booking_status:$('concertBooking').value,created_by:user.id,owner_id:user.id,principal_technician_id:user.id,technician_id:user.id});if(r.error)return toast(r.error.message);$('concertDialog').close();e.target.reset();toast('Trabalho guardado');await loadAll()};
function showRegister(){if(appVisible)return;$('manualConfirmScreen').classList.add('hidden');$('login').classList.add('hidden');$('inviteScreen').classList.add('hidden');$('app').classList.add('hidden');$('registerScreen').classList.remove('hidden');$('registerError').textContent='';$('loginNotice').textContent='';$('registerName').focus()}
$('openRegister').onclick=showRegister;
$('registerBack').onclick=()=>{history.replaceState({},'',location.pathname);showLogin()};
function registrationComplete(form,email,message){
 // Keep the approval state explicit: saved is not the same as active.
 form.reset();history.replaceState({},'',location.pathname);showLogin();$('email').value=email||'';$('password').value='';$('loginError').textContent='';$('loginNotice').textContent=message;
}
$('registerForm').onsubmit=async e=>{
 e.preventDefault();const form=$('registerForm'),err=$('registerError'),button=$('registerSubmit');if(button.disabled)return;err.textContent='';
 const full_name=$('registerName').value.trim(),email=$('registerEmail').value.trim(),phone=$('registerPhone').value.trim(),password=$('registerPassword').value;
 if(!full_name||password.length<8){err.textContent='Indica o nome e uma password com pelo menos oito caracteres.';return}
 if(password!==$('registerPassword2').value){err.textContent='As passwords não coincidem.';return}
 button.disabled=true;$('registerBack').disabled=true;$('registerInviteRequest').disabled=true;button.textContent='A guardar…';form.setAttribute('aria-busy','true');
 try{
  const result=await sb.auth.signUp({email,password,options:{emailRedirectTo:location.origin+'/',data:{full_name,phone,technical_registration:true}}});
  if(result.error){const code=result.error.code||'';
   if(code==='over_email_send_rate_limit'||code==='unexpected_failure'||(Number(result.error.status)>=500&&Number(result.error.status)<=599)){
    // Preserve only the contact request when the email quota or server fails. Never infer account creation.
    const queued=await sb.functions.invoke('technical-registration-backlog',{body:{action:'queue',full_name,email,phone}});
    if(!queued.error&&queued.data?.ok===true&&queued.data?.queued===true){
     registrationComplete(form,email,code==='over_email_send_rate_limit'?'Pedido de contacto guardado. A confirmação automática está indisponível. Ainda não foi criada uma conta. Aguarda um convite privado da administração; não precisas de repetir o pedido.':'Pedido de contacto guardado. Não foi possível confirmar a criação da conta. Aguarda um convite privado da administração; não precisas de repetir o pedido.');
     return;
    }
    err.textContent='O serviço está temporariamente indisponível e não foi possível guardar o pedido de contacto. Os dados continuam no formulário.';return;
   }
   err.textContent=code==='over_request_rate_limit'?'Limite temporário de pedidos. Tenta novamente mais tarde.':code==='weak_password'?'Escolhe uma password mais forte.':'Não foi possível efetuar o registo. Verifica os dados e tenta novamente.';return
  }
  const user=result.data?.user||result.data?.session?.user;
  if(!user?.id){err.textContent='O servidor não confirmou o pedido. Os dados continuam no formulário.';return}
  // Supabase may return an obfuscated user for an already registered address.
  const duplicate=Array.isArray(user.identities)&&user.identities.length===0;
  if(result.data?.session)try{await sb.auth.signOut({scope:'local'})}catch{}
  registrationComplete(form,email,duplicate?'Pedido recebido. Verifica a tua caixa de entrada. Se já tens conta, entra ou recupera a password.':'Dados guardados. Registo recebido com sucesso. Confirma o e-mail na tua caixa de entrada e aguarda a aprovação da administração.');
 }catch(_){err.textContent='Não foi possível comunicar com o servidor. Os dados continuam no formulário.'}
 finally{button.disabled=false;$('registerBack').disabled=false;$('registerInviteRequest').disabled=false;button.textContent='Guardar e pedir registo';form.removeAttribute('aria-busy')}
};
// Independent contact request when the email delivery service is unavailable.
// This sends no password and neither creates nor activates an account.
$('registerInviteRequest').onclick=async()=>{
 const form=$('registerForm'),button=$('registerInviteRequest'),err=$('registerError'),submit=$('registerSubmit'),back=$('registerBack');
 if(button.disabled||submit.disabled)return;err.textContent='';
 const full_name=$('registerName').value.trim(),email=$('registerEmail').value.trim(),phone=$('registerPhone').value.trim();
 if(!full_name){err.textContent='Indica o nome completo.';$('registerName').focus();return}
 if(!$('registerEmail').checkValidity()||!email){err.textContent='Indica um e-mail válido.';$('registerEmail').focus();return}
 button.disabled=submit.disabled=back.disabled=true;button.textContent='A guardar pedido…';form.setAttribute('aria-busy','true');
 try{
  const r=await sb.functions.invoke('technical-registration-backlog',{body:{action:'queue',full_name,email,phone}});
  if(r.error||r.data?.ok!==true||r.data?.queued!==true){err.textContent='Não foi possível guardar o pedido de convite. Os dados continuam no formulário.';return}
  registrationComplete(form,email,'Pedido de contacto guardado. Aguarda o convite privado da administração para definires a tua password e concluíres o registo. Este pedido não cria uma conta. Não precisas de repetir o pedido.');
 }catch{err.textContent='Não foi possível comunicar. Os dados continuam no formulário.'}
 finally{button.disabled=submit.disabled=back.disabled=false;button.textContent='Pedir convite à administração';form.removeAttribute('aria-busy')}
};
// Re-send only the existing signup confirmation; never create or activate an account here.
let registrationResendBusy=false,registrationResendUntil=0;
$('resendRegistration').onclick=async()=>{
 const button=$('resendRegistration'),field=$('email'),error=$('loginError'),notice=$('loginNotice');
 if(registrationResendBusy||Date.now()<registrationResendUntil)return;
 error.textContent='';notice.textContent='';
 if(!field.value.trim()||!field.checkValidity()){error.textContent='Indica o endereço de e-mail usado no registo.';field.focus();return}
 registrationResendBusy=true;button.disabled=true;button.textContent='A pedir confirmação…';
 try{
  const {error:err}=await sb.auth.resend({type:'signup',email:field.value.trim(),options:{emailRedirectTo:location.origin+'/'}});
  if(err){
   const limited=err.code==='over_email_send_rate_limit'||err.code==='over_request_rate_limit'||err.status===429;
   error.textContent=limited?'O serviço de e-mail está temporariamente limitado. O pedido de registo não foi apagado. Tenta novamente mais tarde.':'Não foi possível pedir o reenvio. Tenta novamente mais tarde.';
  }else{
   notice.textContent='Pedido de reenvio recebido. Se existir um registo por confirmar, verifica a caixa de entrada e o spam. A conta continua sujeita a aprovação.';
  }
 }catch{error.textContent='Não foi possível comunicar com o servidor. Tenta novamente.'}
 finally{
  registrationResendBusy=false;registrationResendUntil=Date.now()+60000;button.textContent='Reenviar confirmação de e-mail (1 min)';
  setTimeout(()=>{button.disabled=false;button.textContent='Reenviar confirmação de e-mail'},60000);
 }
};
$('loginForm').onsubmit=async e=>{e.preventDefault();$('loginError').textContent='';const b=e.submitter||$('loginForm').querySelector('button');b.disabled=true;b.textContent='A entrar…';try{const r=await sb.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(r.error||!r.data.session){$('loginError').textContent=r.error?.code==='email_not_confirmed'?'Confirma primeiro o teu e-mail. Se não o recebeste, usa Reenviar confirmação de e-mail.':'E-mail ou password incorretos.';return}await showApp()}finally{b.disabled=false;b.textContent='Entrar'}};
$('logout').onclick=async()=>{await sb.auth.signOut({scope:'local'});localStorage.removeItem('team-duck-v5-auth');showLogin()};document.querySelectorAll('#nav button').forEach(b=>b.onclick=()=>{document.querySelectorAll('#nav button').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.page').forEach(p=>p.classList.toggle('hidden',p.id!==b.dataset.page))});document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
async function inviteBoot(token){
 $('registerScreen').classList.add('hidden');$('login').classList.add('hidden');$('app').classList.add('hidden');$('inviteScreen').classList.remove('hidden');
 $('inviteAcceptForm').onsubmit=async e=>{
  e.preventDefault();const form=$('inviteAcceptForm'),err=$('inviteError'),button=$('inviteSubmit');if(button.disabled)return;err.textContent='';
  const full_name=$('inviteFullName').value.trim(),password=$('invitePassword').value;
  if(!full_name||password.length<8){err.textContent='Indica o nome e uma password com pelo menos oito caracteres.';return}
  if(password!==$('invitePassword2').value){err.textContent='As passwords não coincidem.';return}
  button.disabled=true;button.textContent='A guardar…';form.setAttribute('aria-busy','true');
  try{
   const r=await sb.functions.invoke('accept-team-invite',{body:{token,full_name,phone:$('invitePhone').value.trim(),nif:$('inviteNif').value.trim(),identification_number:$('inviteIdNumber').value.trim(),password}});
   if(r.error||!r.data?.ok){err.textContent=await edgeError(r,'Não foi possível aceitar o convite. Os dados continuam no formulário.');return}
   registrationComplete(form,r.data.email||'','Dados guardados. Registo recebido com sucesso. Aguarda a aprovação da administração.');
  }catch{err.textContent='Não foi possível comunicar com o servidor. Os dados continuam no formulário.'}
  finally{button.disabled=false;button.textContent='Guardar dados';form.removeAttribute('aria-busy')}
 };
}
// The manually delivered proof is a single-use token, not an Auth session.
// Keep it in memory only, and remove the fragment before any other navigation.
function manualConfirmationBoot(token){
 $('login').classList.add('hidden');$('registerScreen').classList.add('hidden');$('inviteScreen').classList.add('hidden');$('app').classList.add('hidden');$('manualConfirmScreen').classList.remove('hidden');
 history.replaceState({},'',location.pathname);
 $('manualConfirmBack').onclick=()=>{$('manualConfirmForm').reset();showLogin()};
 const form=$('manualConfirmForm'),button=$('manualConfirmSubmit'),back=$('manualConfirmBack'),err=$('manualConfirmError');
 if(!/^[a-f0-9]{64}$/.test(token)){err.textContent='Link inválido. Pede outro à administração.';button.disabled=true;return}
 form.onsubmit=async e=>{
  e.preventDefault();if(button.disabled)return;err.textContent='';
  const password=$('manualConfirmPassword').value;
  if(password.length<8||password.length>128||!/[A-Za-z]/.test(password)||!/[0-9]/.test(password)){err.textContent='Usa pelo menos oito caracteres, com letras e números.';return}
  if(password!==$('manualConfirmPassword2').value){err.textContent='As passwords não coincidem.';return}
  button.disabled=back.disabled=true;button.textContent='A confirmar…';form.setAttribute('aria-busy','true');
  try{
   const r=await sb.functions.invoke('technical-registration-confirmation',{body:{action:'redeem',token,password}});
   if(r.error||r.data?.ok!==true){err.textContent=await edgeError(r,'Não foi possível confirmar o registo.');return}
   registrationComplete(form,r.data.email||'',r.data.active===true?'Registo confirmado. A conta está ativa. Já podes entrar com a tua nova password.':'Registo confirmado. Aguarda a aprovação da administração antes de entrar.');
  }catch{err.textContent='Não foi possível comunicar. Se a operação tiver sido concluída, tenta entrar com a nova password.'}
  finally{button.disabled=back.disabled=false;button.textContent='Confirmar registo';form.removeAttribute('aria-busy')}
 };
}
(async function boot(){const proof=new URLSearchParams(location.hash.slice(1)).get('tdConfirm');if(proof){manualConfirmationBoot(proof);return}const token=new URLSearchParams(location.search).get('invite');if(token){await inviteBoot(token);return}const {data,error}=await sb.auth.getSession();if(error){localStorage.removeItem('team-duck-v5-auth');showLogin();return}if(data.session)await showApp();else if(new URLSearchParams(location.search).get('registo')==='1')showRegister();else showLogin();sb.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT')showLogin()})})();

