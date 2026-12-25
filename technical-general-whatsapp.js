/* Team Duck Technical · mensagem geral exclusiva do proprietário */
(()=>{
'use strict';
const OWNER='0c4622e8-5a4e-48c8-b2c4-5e0dbbfa6936';
const allowed=()=>{try{return me?.id===OWNER&&me?.active===true&&me?.role==='admin'&&!document.getElementById('app')?.classList.contains('hidden')}catch{return false}};
const element=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
const button=(text,action,cls='secondary')=>{const b=element('button',text);b.type='button';b.className=cls;b.onclick=action;return b};
let dialog,navButton,messageInput,status,list,prepare,summary,contactRows=[],queue=[],generation=0;
function reset(){generation++;contactRows=[];queue=[];if(messageInput)messageInput.value='';if(list)list.replaceChildren();if(status)status.textContent='';if(summary)summary.textContent='';if(prepare)prepare.disabled=true}
function close(){if(dialog?.open)dialog.close();reset()}
function synchronize(){if(navButton)navButton.hidden=!allowed();if(!allowed()&&dialog?.open)close()}
async function fetchRecipients(){
 const {data,error}=await sb.functions.invoke('technical-general-whatsapp',{body:{}});
 if(error||!data?.ok)throw Error('Não foi possível consultar os contactos registados.');
 if(!Array.isArray(data.recipients))throw Error('Lista de contactos inválida.');
 return data;
}
function build(){
 if(dialog)return;
 dialog=element('dialog');dialog.id='tdGeneralWhatsAppDialog';dialog.setAttribute('aria-labelledby','tdGeneralWhatsAppTitle');
 const style=element('style');style.textContent='#tdGeneralWhatsAppDialog{width:min(580px,94vw);max-height:88dvh;overflow:auto;box-sizing:border-box;padding:20px;border-radius:16px;background:#fff;color:#123924}#tdGeneralWhatsAppDialog::backdrop{background:#10291e99}#tdGeneralWhatsAppDialog header,#tdGeneralWhatsAppDialog .td-general-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}#tdGeneralWhatsAppDialog header h2{margin:0;font-size:1.35rem}#tdGeneralWhatsAppDialog textarea{width:100%;min-height:120px;box-sizing:border-box;color:#123924;background:#fff;border:1px solid #abc0b0;border-radius:8px;padding:12px;font:inherit;resize:vertical}#tdGeneralWhatsAppDialog button,#tdGeneralWhatsAppDialog a{min-height:38px;white-space:normal}#tdGeneralWhatsAppDialog .td-general-row{padding:10px 0;border-bottom:1px solid #d5e5d6}#tdGeneralWhatsAppDialog .td-general-row span{overflow-wrap:anywhere;flex:1}#tdGeneralWhatsAppDialog a{display:inline-flex;align-items:center;padding:0 12px;border-radius:8px;color:#fff;background:#176d43;text-decoration:none;font-weight:600}';
 document.head.append(style);
 const h=element('header'),title=element('h2','Mensagem geral · WhatsApp');title.id='tdGeneralWhatsAppTitle';h.append(title,button('Fechar',close));
 summary=element('p','');summary.setAttribute('aria-live','polite');
 const label=element('label','Mensagem para todos os contactos registados');label.htmlFor='tdGeneralWhatsAppText';
 messageInput=element('textarea');messageInput.id='tdGeneralWhatsAppText';messageInput.maxLength=2000;messageInput.placeholder='Escreve aqui a mensagem geral…';
 messageInput.oninput=()=>{queue=[];list.replaceChildren();prepare.disabled=!messageInput.value.trim()||!contactRows.length;status.textContent=''};
 prepare=button('Preparar mensagem geral',prepareQueue,'');prepare.disabled=true;
 status=element('p','');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 list=element('div');
 const hint=element('p','A mensagem abre preenchida em cada conversa. Confirma o envio no WhatsApp e assinala-o aqui. Os técnicos não recebem os números uns dos outros.');
 const preset=button('Usar aviso de Natal e contactos',()=>{messageInput.value="🎄🐥 Feliz Natal, família Team Duck!\n\nDesejo a todos vocês e às vossas famílias um Santo e Feliz Natal, repleto de saúde, amor, alegria e bons momentos junto daqueles que mais amam.\n\nQue continuemos a crescer juntos, unidos pela nossa paixão pelo som, pelo companheirismo e pela entreajuda. Obrigado por fazerem parte desta família!\n\nUm pequeno aviso importante:\n\nPedimos a todos os membros que confirmem e atualizem o contacto telefónico na aplicação Team Duck Technical.\n\nO contacto telefónico é essencial para facilitar a partilha de datas, a comunicação, a gestão de disponibilidades e a organização de substituições entre todos os membros da nossa família.\n\nUm enorme abraço a todos e boas festas!\n\nRicardo Rosa\nTEAM DUCK 🐥";messageInput.oninput()});
 dialog.append(h,summary,preset,label,messageInput,prepare,hint,status,list);
 dialog.addEventListener('close',reset);document.body.append(dialog);
}
async function open(){
 if(!allowed())return;
 build();if(dialog.open)return;reset();dialog.showModal();const g=generation;
 summary.textContent='A consultar os contactos ativos…';
 try{
  const data=await fetchRecipients();if(g!==generation||!allowed()||!dialog.open)return;
  contactRows=data.recipients.filter(r=>typeof r.number==='string'&&/^[1-9]\d{7,14}$/.test(r.number));
  summary.textContent=contactRows.length+' contacto(s) com telefone, de '+data.total+' contas ativas (excluindo a tua). As restantes não têm telefone válido ou têm número repetido.';
  prepare.disabled=!contactRows.length||!messageInput.value.trim();
 }catch(e){if(g===generation)summary.textContent=e.message}
}
async function prepareQueue(){
 if(!allowed()||!dialog.open||!messageInput.value.trim())return;
 const text=messageInput.value.trim(),g=++generation;prepare.disabled=true;list.replaceChildren();status.textContent='A confirmar os destinatários…';
 try{
  const data=await fetchRecipients();if(g!==generation||!allowed()||!dialog.open||messageInput.value.trim()!==text)return;
  contactRows=data.recipients.filter(r=>typeof r.number==='string'&&/^[1-9]\d{7,14}$/.test(r.number));
  summary.textContent=contactRows.length+' contacto(s) com telefone, de '+data.total+' contas ativas (excluindo a tua).';
  queue=contactRows.map(r=>({...r,sent:false}));renderQueue(text);
 }catch(e){if(g===generation)status.textContent=e.message}
 finally{if(g===generation)prepare.disabled=!contactRows.length||!messageInput.value.trim()}
}
function renderQueue(text){
 list.replaceChildren();status.textContent=queue.filter(r=>r.sent).length+' de '+queue.length+' envio(s) confirmados por ti.';
 for(const r of queue){
  const row=element('div');row.className='td-general-row';
  const name=element('span',r.name+(r.sent?' · confirmado':''));const link=element('a','Abrir WhatsApp');
  link.href='https://wa.me/'+r.number+'?text='+encodeURIComponent(text);link.target='_blank';link.rel='noopener noreferrer';
  link.onclick=e=>{if(!allowed()||!dialog.open||r.sent){e.preventDefault();return}};
  const mark=button(r.sent?'Desmarcar':'Confirmar envio',()=>{if(!allowed())return;r.sent=!r.sent;renderQueue(text)});
  row.append(name);if(!r.sent)row.append(link);row.append(mark);list.append(row);
 }
}
function start(){const nav=document.getElementById('nav');if(!nav)return;navButton=button('Mensagem geral',open,'');navButton.id='tdGeneralWhatsAppNav';navButton.hidden=true;nav.append(navButton);document.getElementById('logout')?.addEventListener('click',close);setInterval(synchronize,500);synchronize()}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
