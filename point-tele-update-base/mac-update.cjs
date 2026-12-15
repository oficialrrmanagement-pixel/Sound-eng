const {createHash} = require('node:crypto');
const {execFile} = require('node:child_process');
const fs = require('node:fs/promises');
const {constants} = require('node:fs');
const {createWriteStream} = require('node:fs');
const {homedir} = require('node:os');
const {join,dirname,basename} = require('node:path');
const {Readable,Transform} = require('node:stream');
const {pipeline} = require('node:stream/promises');
const {promisify} = require('node:util');
const exec = promisify(execFile);
const repo = 'oficialrrmanagement-pixel/Sound-eng';
const tag = /^point-tele-v(\d{1,5}\.\d{1,5}\.\d{1,5})$/;
function compare(a,b) {
  const values = b.split('.').map(Number);
  return a.split('.').map((n,i)=>Number(n)-values[i]).find(Boolean) || 0;
}
function findRelease(releases,installed) {
  return releases.flatMap(release=>{
    const version=tag.exec(release.tag_name)?.[1];
    if(!version || release.draft || release.prerelease || compare(version,installed)<=0)return [];
    const name='TeamDuck_Point_Tele_macOS_'+version+'_Universal.dmg';
    const url='https://github.com/'+repo+'/releases/download/'+release.tag_name+'/'+name;
    const asset=release.assets?.find(a=>a.name===name && a.browser_download_url===url &&
      /^sha256:[a-f0-9]{64}$/.test(a.digest || '') && Number.isSafeInteger(a.size) && a.size>0 && a.size<500000000);
    return asset ? [{version,url,size:asset.size,digest:asset.digest.slice(7)}] : [];
  }).sort((a,b)=>compare(b.version,a.version))[0];
}
function createMacUpdater(app,fetch) {
  let available, prepared, pending;
  async function check() {
    if(prepared)return {state:'ready',version:prepared.version};
    if(pending)return {state:'downloading',version:available?.version};
    try {
      const response=await fetch('https://api.github.com/repos/'+repo+'/releases?per_page=100',
        {signal:AbortSignal.timeout(10000),headers:{Accept:'application/vnd.github+json'}});
      if(!response.ok)throw Error('Release feed unavailable');
      const release=findRelease(await response.json(),app.getVersion());
      if(!release){available=null;return {state:'current',version:app.getVersion()};}
      available=release;
      return {state:'available',version:release.version};
    } catch {return {state:'unavailable'};}
  }
  async function stage(release) {
    const target=await fs.realpath(dirname(dirname(dirname(process.execPath))));
    const parent=dirname(target);
    const allowed=(await Promise.allSettled(['/Applications',join(homedir(),'Applications')].map(p=>fs.realpath(p))))
      .filter(x=>x.status==='fulfilled').map(x=>x.value);
    if(basename(target)!=='TeamDuck Point Tele.app' || !allowed.includes(parent))throw Error('Install Point Tele in Applications.');
    await fs.access(parent,constants.W_OK);
    const directory=await fs.mkdtemp(join(parent,'.pointtele-update-'));
    const image=join(directory,'update.dmg'), volume=join(directory,'mount'), candidate=join(directory,basename(target));
    let mounted=false;
    try {
      const response=await fetch(release.url,{signal:AbortSignal.timeout(180000)});
      if(!response.ok || !response.body)throw Error('Update download failed');
      const hash=createHash('sha256');let bytes=0;
      const validate=new Transform({transform(chunk,_encoding,callback){
        bytes+=chunk.length;
        if(bytes>release.size){callback(Error('Update exceeds published size'));return;}
        hash.update(chunk);callback(null,chunk);
      }});
      await pipeline(Readable.fromWeb(response.body),validate,createWriteStream(image,{flags:'wx',mode:0o600}));
      if(bytes!==release.size || hash.digest('hex')!==release.digest)throw Error('Update integrity check failed');
      await fs.mkdir(volume);
      await exec('/usr/bin/hdiutil',['attach','-readonly','-nobrowse','-noautoopen','-mountpoint',volume,image],{timeout:60000});
      mounted=true;
      const source=join(volume,basename(target));
      if(!(await fs.lstat(source)).isDirectory())throw Error('Invalid application');
      await exec('/usr/bin/ditto',[source,candidate],{timeout:90000});
      const plist=join(candidate,'Contents','Info.plist');
      const field=async name=>(await exec('/usr/bin/plutil',['-extract',name,'raw','-o','-',plist],{timeout:5000})).stdout.trim();
      if(await field('CFBundleIdentifier')!=='pt.teamduck.pointtele' || await field('CFBundleShortVersionString')!==release.version)throw Error('Update identity does not match');
      await exec('/usr/bin/codesign',['--verify','--deep','--strict',candidate],{timeout:45000});
      await exec('/usr/bin/hdiutil',['detach',volume],{timeout:30000});
      mounted=false;
      return {directory,candidate,target,version:release.version};
    }catch(error){
      if(mounted){
        try{await exec('/usr/bin/hdiutil',['detach',volume],{timeout:30000});mounted=false;}catch{}
      }
      if(!mounted)await fs.rm(directory,{recursive:true,force:true}).catch(()=>{});
      throw error;
    }
  }
  async function download() {
    if(prepared)return {state:'ready',version:prepared.version};
    if(!available)throw Error('No update selected');
    if(!pending)pending=stage(available).then(result=>{prepared=result;return {state:'ready',version:result.version};})
      .finally(()=>{pending=null;});
    return pending;
  }
  async function apply() {
    if(!prepared)throw Error('No staged update');
    const {candidate,target,directory}=prepared;
    await exec(join(process.resourcesPath,'point-tele-swap'),[candidate,target],{timeout:10000});
    prepared=null;
    app.relaunch();
    await fs.rm(directory,{recursive:true,force:true}).catch(()=>{});
    app.quit();
  }
  return {check,download,apply};
}
module.exports={createMacUpdater,findRelease};
