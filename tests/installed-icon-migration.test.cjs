const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');
const src=fs.readFileSync(__dirname+'/../installed-icon-update.js','utf8');
function run({ua,touch=0,standalone=false,legacy=false,hidden=false,dismissed=false}){
 const els=new Map(),storage=new Map(),writes=[]; let observe,notice;
 const make=tag=>({tag,style:{},children:[],setAttribute(){},append(...nodes){this.children.push(...nodes)},remove(){els.delete(this.id);notice=undefined}});
 const app=make('app');app.classList={contains:()=>hidden}; app.prepend=box=>{els.set(box.id,box);notice=box};
 const nav={after:box=>{els.set(box.id,box);notice=box}};els.set('app',app);els.set('nav',nav);
 if(dismissed)storage.set(ua.includes('iPhone')?'td-ios-icon-20270102-sf2027':'td-dock-icon-20270101-sonicfuture1','1');
 const globals={navigator:{userAgent:ua,maxTouchPoints:touch,standalone:legacy},window:{matchMedia:()=>({matches:standalone})},document:{getElementById:id=>els.get(id),createElement:make},getComputedStyle:()=>({display:'block'}),Image:function(){return make('image')},MutationObserver:function(cb){observe=cb;this.observe=()=>{}},localStorage:{getItem:key=>storage.get(key),setItem:(k,v)=>{writes.push([k,v]);storage.set(k,v)}}};
 vm.runInNewContext(src,globals);return {get notice(){return notice},writes,observe:()=>observe&&observe(),show:()=>{hidden=false;observe&&observe()}};
}
const iphone='Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const ipad='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Safari/604.1';
const mac='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Safari/604.1';
test('iPhone standalone shows safe instructions and new asset',()=>{let x=run({ua:iphone,legacy:true,touch:5});assert.ok(x.notice);assert.match(x.notice.children[1].children[1].textContent,/antes de remover/);assert.match(x.notice.children[0].src,/sf2027/);assert.equal(x.writes.length,0);assert.equal(x.notice.children.length,3)});
test('iPad desktop UA with touch gets mobile path',()=>{assert.match(run({ua:ipad,touch:5,standalone:true}).notice.children[1].children[1].textContent,/Safari/)});
test('Safari Mac standalone retains download instructions',()=>{let x=run({ua:mac,standalone:true});assert.match(x.notice.children[1].children[1].textContent,/Dock/);assert.equal(x.notice.children[2].download,'Team-Duck-Technical.png')});
test('ordinary Safari tab, Android, Chrome Mac do not show',()=>{for(const t of [{ua:iphone},{ua:'Android Chrome',standalone:true},{ua:mac+' Chrome',standalone:true}])assert.equal(run(t).notice,undefined)});
test('hidden app waits for authenticated visible view, then only one notice',()=>{let x=run({ua:iphone,standalone:true,hidden:true});assert.equal(x.notice,undefined);x.show();let first=x.notice;x.observe();assert.equal(x.notice,first)});
test('dismiss only writes notice preference, no auth/session changes',()=>{let x=run({ua:iphone,standalone:true});x.notice.children.at(-1).onclick();assert.equal(x.notice,undefined);assert.deepEqual(x.writes,[['td-ios-icon-20270102-sf2027','1']]);assert.equal(run({ua:iphone,standalone:true,dismissed:true}).notice,undefined)});
test('manifest identity unchanged, versioned asset paths used',()=>{let m=JSON.parse(fs.readFileSync(__dirname+'/../manifest.webmanifest','utf8'));assert.equal(m.id,'/team-duck-v3');assert.equal(m.start_url,'/');assert.equal(m.scope,'/');assert.equal(m.icons.length,3);for(let i of m.icons)assert.match(i.src,/-sf2027\.png\?v=20270102-sonicfuture2$/);const h=fs.readFileSync(__dirname+'/../index.html','utf8');assert.match(h,/teamduck-release" content="20270102-sonicfuture2"/);assert.match(h,/apple-touch-icon" sizes="180x180" href="\/technical-apple-touch-180-sf2027\.png\?v=20270102-sonicfuture2"/);assert.ok(h.includes('installed-icon-update.js?v=20270102-sonicfuture2'))});
test('default iOS and favicon paths rewrite to new file aliases without caching',()=>{const v=JSON.parse(fs.readFileSync(__dirname+'/../vercel.json','utf8'));assert.equal(v.rewrites.find(r=>r.source==='/apple-touch-icon.png').destination,'/technical-apple-touch-180-sf2027.png');assert.equal(v.rewrites.find(r=>r.source==='/favicon.ico').destination,'/technical-favicon-sf2027.ico');assert.match(v.headers.find(r=>r.source==='/technical-apple-touch-180-sf2027.png').headers[0].value,/must-revalidate/)});
