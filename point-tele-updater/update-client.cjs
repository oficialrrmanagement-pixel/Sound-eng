function createUpdateClient(updater){
  updater.autoDownload=false;
  updater.autoInstallOnAppQuit=false;
  updater.allowDowngrade=false;
  updater.allowPrerelease=false;
  let checking, downloading, available, ready;
  updater.on('error',()=>{});
  updater.on('update-downloaded',info=>{ready=info.version;});
  async function check(){
    if(ready)return {state:'ready',version:ready};
    if(downloading)return {state:'downloading',version:available?.version};
    if(checking)return checking;
    checking=(async()=>{
      try{
        const result=await updater.checkForUpdates();
        if(!result)return {state:'unavailable'};
        available=result.isUpdateAvailable ? result.updateInfo : null;
        return available ? {state:'available',version:available.version,
          notes:typeof available.releaseNotes==='string' ? available.releaseNotes.slice(0,800) : ''}
          : {state:'current'};
      }catch{return {state:'unavailable'};}
    })();
    try{return await checking;}finally{checking=null;}
  }
  async function download(){
    if(ready)return {state:'ready',version:ready};
    if(!available)throw Error('No update selected');
    if(downloading)return downloading;
    downloading=(async()=>{
      await updater.downloadUpdate();
      if(!ready)throw Error('Update was not staged');
      return {state:'ready',version:ready};
    })();
    try{return await downloading;}finally{downloading=null;}
  }
  function apply(){
    if(!ready)throw Error('No staged update');
    updater.quitAndInstall(true,true);
  }
  return {check,download,apply};
}
module.exports={createUpdateClient};
