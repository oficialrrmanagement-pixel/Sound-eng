(() => {
  'use strict';
  // Decorative, local-only animation. No data or calendar access.
  const key = 'team-duck-crew-animations-v1';
  const scenes = [
    {name:'flight-case', className:'td-crew-cross', duration:8200},
    {name:'mistura', className:'td-crew-right', duration:7300},
    {name:'cabos', className:'td-crew-left', duration:7100},
  ];
  const url = name => 'crew/' + name + '.webp?v=20261215-crew1';
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  const random=(min,max)=>min+Math.floor(Math.random()*(max-min+1));
  let app, layer, toggle, timer, endTimer, safetyTimer, sceneIndex=0, signedIn=false, visibleScene=false;
  let enabled=true;
  try { enabled=localStorage.getItem(key)!=='off'; } catch {}
  const isLoggedIn=()=>!!app&&!app.hidden&&!app.classList.contains('hidden');
  const editing=()=>!!document.activeElement?.closest?.('input,textarea,select,[contenteditable="true"],[role="textbox"]');
  const canShow=()=>enabled&&!media.matches&&isLoggedIn()&&!document.hidden&&!editing()&&!document.querySelector('dialog[open],[aria-modal="true"]:not([hidden])');
  function clearScene(){
    clearTimeout(endTimer);clearInterval(safetyTimer);visibleScene=false;
    if(layer){layer.replaceChildren();layer.hidden=true;layer.className='td-crew-layer';}
  }
  function stop(){
    clearTimeout(timer);timer=null;clearScene();
  }
  function schedule(delay=random(75000,150000)){
    clearTimeout(timer);timer=null;
    if(!enabled||media.matches||!isLoggedIn()||document.hidden)return;
    timer=setTimeout(()=>{timer=null;if(canShow())play();else schedule(random(6000,10000));},delay);
  }
  function play(){
    if(!canShow()){schedule(random(6000,10000));return;}
    clearScene();
    const scene=scenes[sceneIndex%scenes.length];sceneIndex++;
    const img=document.createElement('img');img.className='td-crew-actor';img.alt='';img.draggable=false;img.decoding='async';
    // Avoid a partial/blank entrance if the small image has not loaded yet.
    img.onload=()=>{
      if(!layer.contains(img))return;
      if(!canShow()){clearScene();schedule();return;}
      layer.hidden=false;layer.className='td-crew-layer '+scene.className;layer.style.setProperty('--td-crew-duration',scene.duration+'ms');visibleScene=true;
      endTimer=setTimeout(()=>{clearScene();schedule();},scene.duration+100);
      safetyTimer=setInterval(()=>{if(!canShow()){clearScene();schedule();}},200);
    };
    img.onerror=()=>{if(layer.contains(img)){clearScene();schedule();}};
    layer.append(img);img.src=url(scene.name);
  }
  function refreshPreference(){
    if(!toggle)return;
    toggle.textContent=media.matches?'Animações desativadas pelo dispositivo':enabled?'Animações: ligadas':'Animações: desligadas';
    toggle.setAttribute('aria-pressed',String(enabled&&!media.matches));
    toggle.disabled=media.matches;
    toggle.title=media.matches?'Respeita a preferência de movimento reduzido do dispositivo.':'Ligar ou desligar as aparições dos técnicos neste dispositivo.';
  }
  function interrupt(){
    if(visibleScene){clearScene();schedule();}
  }
  function reconcile(){
    const active=isLoggedIn();
    if(!active||document.hidden){stop();signedIn=active;return;}
    if(!enabled||media.matches){stop();signedIn=active;return;}
    if(active&&!signedIn){sceneIndex=0;signedIn=true;schedule(random(9000,14000));}
    else if(!timer&&!visibleScene){schedule(random(10000,18000));}
  }
  function boot(){
    app=document.getElementById('app');if(!app||document.getElementById('tdCrewLayer'))return;
    layer=document.createElement('div');layer.id='tdCrewLayer';layer.className='td-crew-layer';layer.hidden=true;layer.setAttribute('aria-hidden','true');layer.inert=true;document.body.append(layer);
    const footer=document.createElement('div');footer.className='td-crew-preference';
    toggle=document.createElement('button');toggle.type='button';toggle.className='td-crew-toggle';toggle.addEventListener('click',()=>{
      if(media.matches)return;enabled=!enabled;try{localStorage.setItem(key,enabled?'on':'off');}catch{}
      refreshPreference();stop();if(enabled&&isLoggedIn()){sceneIndex=0;schedule(1800);}
    });footer.append(toggle);app.append(footer);refreshPreference();
    new MutationObserver(reconcile).observe(app,{attributes:true,attributeFilter:['class','hidden']});
    document.addEventListener('visibilitychange',reconcile);
    document.addEventListener('focusin',()=>{if(editing())interrupt();});
    document.addEventListener('pointerdown',interrupt,{passive:true,capture:true});
    document.addEventListener('keydown',interrupt,{capture:true});
    const motionChange=()=>{refreshPreference();stop();reconcile();};
    if(media.addEventListener)media.addEventListener('change',motionChange);else media.addListener(motionChange);
    reconcile();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
