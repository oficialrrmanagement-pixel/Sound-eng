const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('pointTele', {
  startRemote: () => ipcRenderer.invoke('start-remote'),
  stopRemote: () => ipcRenderer.invoke('stop-remote'),
  publishRemote: state => ipcRenderer.send('remote-state',state),
  onRemoteCommand: handler => ipcRenderer.on('remote-command',(_event,command)=>handler(command)),
  checkUpdates: () => ipcRenderer.invoke('check-updates'),
  appVersion: () => ipcRenderer.invoke('app-version'),
  applyUpdate: () => ipcRenderer.invoke('apply-update'),
  downloadUpdate: () => ipcRenderer.invoke('download-update'),
  openStage: () => ipcRenderer.send('open-stage'),
  publish: frame => ipcRenderer.send('stage-frame',frame),
  fullscreen: () => ipcRenderer.send('stage-fullscreen'),
  onFrame: handler => ipcRenderer.on('stage-frame',(_event,frame) => handler(frame))
});
