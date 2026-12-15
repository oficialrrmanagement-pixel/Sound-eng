(()=>{
const E=s=>String(s??'').replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));
const EUR=v=>new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'}).format(Number(v||0));
const MONTHS=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
function actualRole(){try{return me?.role||null}catch(_){return null}}
function effectiveRole(){try{return window.TeamDuckRoleLayout?.effectiveRole?.()||actualRole()}catch(_){return actualRole()}}
function isPreview(){return false}
function canSee(){const r=effectiveRole();return r==='admin'||r==='partner'}
function setup(){
 const nav=document.getElementById('nav'); if(!nav)return;
 let b=document.getElementById('monthlyReportNav');
 if(!b){b=document.createElement('button');b.id='monthlyReportNav';b.dataset.page='monthlyReport';b.textContent='Relatório mensal';const closed=[...nav.querySelectorAll('button')].find(x=>x.dataset.page==='closed');nav.insertBefore(b,closed||null)}
 let s=document.getElementById('monthlyReport');
 if(!s){const app=document.getElementById('app');s=document.createElement('section');s.id='monthlyReport';s.className='page hidden';s.innerHTML='<div class="title-row"><h2>Relatório mensal</h2></div><p class="muted">Balanço mensal privado.</p><div id="monthlyReportList" class="list"></div>';app.appendChild(s)}
 b.classList.toggle('hidden',!canSee());
 b.onclick=()=>{document.querySelectorAll('#nav button').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.page').forEach(p=>p.classList.toggle('hidden',p.id!=='monthlyReport'));renderMonthly();loadCosts().catch(()=>{})};
}
function profile(id){return (team||[]).find(x=>String(x.id)===String(id))||null}
function addPerson(map,id,name,c,value,received){if(!id||value<=0)return;const key=String(id);if(!map.has(key))map.set(key,{name:name||'Técnico',items:[],total:0,received:0});const x=map.get(key);x.items.push({...c,__reportValue:value,__reportReceived:received});x.total+=value;x.received+=received}
let substitutionCosts=new Map(),costsLoaded=false;
async function loadCosts(){const r=await sb.functions.invoke('technical-private-workspace',{body:{action:'own_costs'}});if(r.error||!r.data?.costs)return;substitutionCosts=new Map(r.data.costs.map(x=>[x.source_concert_id,Number(x.offered_fee||0)]));costsLoaded=true;renderMonthly()}
function financialPeople(cs){const people=new Map(),uid=String(me?.id||'');for(const c of cs){const gross=Math.max(0,Number(c.fee_override||0)),received=Math.max(0,Number(c.amount_received||0));if(gross||received)addPerson(people,uid,me?.full_name||'Técnico',c,gross,received)}return people}
function scopedRows(){return (concerts||[]).filter(c=>c.starts_at&&c.booking_status!=='cancelled'&&c.status!=='cancelled'&&String(c.owner_id||c.principal_technician_id||c.created_by)===String(me?.id))}
function renderMonthly(){
 const root=document.getElementById('monthlyReportList');if(!root)return;
 if(!canSee()){root.innerHTML='<div class="empty">Sem permissão para ver valores.</div>';return}
 const rows=scopedRows().slice().sort((a,b)=>new Date(b.starts_at)-new Date(a.starts_at));
 if(effectiveRole()==='partner'&&isPreview()){root.innerHTML='<div class="empty">Sem dados financeiros deste Parceiro. A pré-visualização não mostra valores dos Administradores.</div>';return}
 const groups=new Map();
 rows.forEach(c=>{const d=new Date(c.starts_at),key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(c)});
 root.innerHTML=[...groups].map(([key,cs])=>{const [y,m]=key.split('-').map(Number);const people=financialPeople(cs);const grand=[...people.values()].reduce((s,x)=>s+x.total,0);const cost=cs.reduce((sum,c)=>sum+(substitutionCosts.get(c.id)??(c.substitute_technician_id?Number(c.substitute_fee||0):0)),0);return `<details class="panel" style="margin-bottom:10px"><summary style="cursor:pointer;font-weight:800">${MONTHS[m-1]} ${y} <span class="money">${EUR(grand)}</span></summary><small>Cachets brutos: ${EUR(grand)} · ${costsLoaded?`Substituições aceites: ${EUR(cost)} · Saldo antes de outras despesas: ${EUR(grand-cost)}`:"A consultar custos de substituição…"}</small><div class="list" style="margin-top:12px">${[...people.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt')).map(p=>`<details class="item"><summary style="cursor:pointer"><strong>${E(p.name)}</strong><span class="money">${EUR(p.total)}</span><small>A faturar: ${EUR(p.total)} · Recebido: ${EUR(p.received)} · Por receber: ${EUR(Math.max(0,p.total-p.received))} · ${p.items.length} trabalho${p.items.length===1?'':'s'}</small></summary><div style="margin-top:10px">${p.items.sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at)).map(c=>{const d=new Date(c.starts_at);return `<div class="item"><div><strong>${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()} · ${E(c.artists?.name||'Trabalho')}</strong><small>${E(c.city||c.venue||'Local por definir')} · ${E(c.work_position||'')}</small></div><span class="money">${EUR(c.__reportValue)}</span></div>`}).join('')}</div></details>`).join('')}</div></details>`}).join('')||'<div class="empty">Ainda não existem trabalhos para o relatório.</div>';
}
function refresh(){setup();const b=document.getElementById('monthlyReportNav');if(b)b.classList.toggle('hidden',!canSee());if(!document.getElementById('monthlyReport')?.classList.contains('hidden'))renderMonthly()}
function patchLoadAll(){if(window.__monthlyReportLoadPatched||typeof window.loadAll!=='function')return;const original=window.loadAll;window.loadAll=async function(...args){const out=await original.apply(this,args);setTimeout(refresh,0);return out};window.__monthlyReportLoadPatched=true}
if(document.readyState==='loading')addEventListener('load',()=>{patchLoadAll();setTimeout(()=>{patchLoadAll();refresh()},200);setTimeout(()=>{patchLoadAll();refresh()},800);setTimeout(refresh,1600)});else{patchLoadAll();refresh();setTimeout(refresh,500)}
window.TeamDuckMonthlyReport={refresh,render:renderMonthly};
})();
