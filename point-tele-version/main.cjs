const {app, BrowserWindow, ipcMain, net, protocol, screen, session} = require('electron');
const {createRemote} = require('./remote.cjs');
const {createMacUpdater} = require('./mac-update.cjs');
const {createUpdateClient} = require('./update-client.cjs');
const {autoUpdater} = require('electron-updater');
const {join} = require('node:path');
const {pathToFileURL} = require('node:url');
protocol.registerSchemesAsPrivileged([
  {scheme:'pointtele', privileges:{standard:true, secure:true, supportFetchAPI:true, corsEnabled:true}}
]);
const base = 'pointtele://local/';
const assets = new Set(['index.html','stage.html','ltc-worklet.js','sessions.js','i18n.js','logo.png']);
let operator, stage, latest, remote, remoteState;
const settings = {contextIsolation:true, sandbox:true, nodeIntegration:false, backgroundThrottling:false};
app.whenReady().then(() => {
  protocol.handle('pointtele', request => {
    const url = new URL(request.url);
    const name = url.pathname.slice(1);
    if (url.hostname !== 'local' || !assets.has(name)) return new Response(null, {status:404});
    return net.fetch(pathToFileURL(join(__dirname,name)).href);
  });
  const audioOrigin = url => /^pointtele:\/\/local(?:\/|$)/.test(url || '');
  session.defaultSession.setPermissionCheckHandler((contents, permission, origin, details) =>
    contents === operator?.webContents && permission === 'media' && audioOrigin(origin) &&
    details.mediaType !== 'video');
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) =>
    callback(contents === operator?.webContents && permission === 'media' &&
      audioOrigin(details.requestingUrl) && details.mediaTypes?.every(type => type === 'audio')));
  operator = new BrowserWindow({title:'TeamDuck Point Tele',width:1440,height:940,backgroundColor:'#101411',
    webPreferences:{...settings, preload:join(__dirname,'preload.cjs')}});
  operator.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  operator.loadURL(base+'index.html');
  operator.on('closed', () => { operator = null; remote?.stop(); stage?.close(); app.quit(); });
});
ipcMain.on('open-stage', event => {
  if (event.sender !== operator?.webContents) return;
  if (stage) { stage.showInactive(); return; }
  const mainDisplay = screen.getDisplayMatching(operator.getBounds());
  const external = screen.getAllDisplays().find(display => display.id !== mainDisplay.id);
  const bounds = external?.bounds || {x:mainDisplay.bounds.x+30,y:mainDisplay.bounds.y+50,width:960,height:540};
  stage = new BrowserWindow({...bounds,show:false,backgroundColor:'#000',autoHideMenuBar:true,
    webPreferences:{...settings, preload:join(__dirname,'preload.cjs')}});
  stage.setMenuBarVisibility(false);
  stage.loadURL(base+'stage.html');
  stage.once('ready-to-show', () => {
    stage.showInactive();
    if (external) stage.setFullScreen(true);
    if (latest) stage.webContents.send('stage-frame',latest);
  });
  stage.on('closed', () => { stage = null; });
});
ipcMain.on('stage-frame', (event, frame) => {
  if (event.sender !== operator?.webContents) return;
  latest = frame;
  stage?.webContents.send('stage-frame',frame);
});
ipcMain.on('stage-fullscreen', event => {
  if (event.sender === stage?.webContents) stage.setFullScreen(!stage.isFullScreen());
});

const updates = process.platform === 'darwin'
  ? createMacUpdater(app,(...args)=>net.fetch(...args)) : createUpdateClient(autoUpdater);
ipcMain.handle('check-updates', async event => {
  if (event.sender !== operator?.webContents || !app.isPackaged) return {state:'unavailable'};
  const result = await updates.check();
  return result.state === 'current' ? {...result,version:app.getVersion()} : result;
});
ipcMain.handle('download-update', async event => {
  if (event.sender !== operator?.webContents || !app.isPackaged) throw Error('Update unavailable');
  return updates.download();
});
ipcMain.handle('apply-update', event => {
  if (event.sender !== operator?.webContents || !app.isPackaged) throw Error('Update unavailable');
  return updates.apply();
});

ipcMain.handle('start-remote', async event => {
  if (event.sender !== operator?.webContents || remote) return [];
  const host = createRemote({
    getState:()=>remoteState ?? null,
    command:command=>operator?.webContents.send('remote-command',command)
  });
  remote = host;
  try {
    const links = await host.start();
    if (!links.length || remote !== host || !operator) {
      host.stop();
      if (remote === host) remote = null;
      return [];
    }
    return links;
  } catch (error) {
    if (remote === host) remote = null;
    throw error;
  }
});
ipcMain.handle('stop-remote', event => {
  if (event.sender !== operator?.webContents) return;
  remote?.stop();
  remote = null;
  remoteState = null;
});
ipcMain.on('remote-state', (event,state) => {
  if (event.sender === operator?.webContents && remote) remoteState = state;
});

ipcMain.handle('app-version', event => event.sender === operator?.webContents ? app.getVersion() : null);
