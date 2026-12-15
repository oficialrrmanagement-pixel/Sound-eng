const {t}=pointTeleI18n;
const el=id=>document.getElementById(id);
const token=location.hash.slice(1);
const auth=token ? {Authorization:'Bearer '+token} : {};
let state, online=false;
function status(text){el('status').textContent=text;}
function paint(){
  if(!state)return;
  const {frame,cues,index,clock,playing,canPlay,ltc,canFollow}=state;
  const script=el('script');
  if(script.textContent!==frame.text)script.textContent=frame.text;
  script.style.fontSize=frame.size+'cqw';
  const range=Math.max(0,script.offsetHeight-el('screen').clientWidth*.09-parseFloat(getComputedStyle(script).lineHeight));
  script.style.transform='translateY('+(-range*frame.position)+'px)';
  el('alert').hidden=!frame.message;
  el('alert').textContent=frame.message;
  el('summary').textContent=[cues[index],clock,cues[index+1] && t('A seguir · ')+cues[index+1]].filter(Boolean).join(' · ');
  el('play').textContent=playing?t('Pausar'):t('Iniciar');
  el('play').disabled=!canPlay;
  el('ltc').textContent=ltc?t('Assumir controlo manual'):t('Seguir LTC');
  el('ltc').disabled=!canFollow;
  const picker=el('cues');
  if(picker.options.length!==cues.length || cues.some((label,i)=>picker.options[i]?.text!==label)){
    picker.replaceChildren(...cues.map((label,i)=>new Option(label,i)));
    picker.value=String(index);
  }
}
async function refresh(){
  if(!token){status(t('Abre uma ligação criada na régie.'));return;}
  try{
    const response=await fetch('/state',{headers:auth,signal:AbortSignal.timeout(2500)});
    if(response.status===401){status(t('Ligação expirada. Abre o novo endereço da régie.'));el('controls').hidden=true;online=false;return;}
    if(!response.ok)throw Error();
    const data=await response.json();
    online=true;
    el('controls').hidden=!data.controller;
    status(data.controller?t('Controlo remoto'):t('Vista remota'));
    state=data.state;
    paint();
  }catch{online=false;status(t('Sem ligação à régie'));el('controls').hidden=true;}
  setTimeout(refresh,240);
}
async function send(action,value){
  if(!online)return false;
  try{
    const response=await fetch('/command',{method:'POST',headers:{...auth,'Content-Type':'application/json'},
      body:JSON.stringify({action,value}),signal:AbortSignal.timeout(2500)});
    if(!response.ok)throw Error();
    return true;
  }catch{status(t('Comando não enviado'));return false;}
}
document.querySelectorAll('[data-action]').forEach(button=>button.onclick=()=>send(button.dataset.action));
el('take').onclick=()=>send('cue',Number(el('cues').value));
el('send').onsubmit=async event=>{event.preventDefault();if(await send('alert',el('message').value)) el('message').value='';};
window.addEventListener('resize',paint);
const localePicker=el('language');
localePicker.value=pointTeleI18n.language;
localePicker.onchange=()=>{pointTeleI18n.setLanguage(localePicker.value);paint();};
pointTeleI18n.apply();
refresh();
