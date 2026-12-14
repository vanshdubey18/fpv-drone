const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dogApi', {
  getConfig: () => ipcRenderer.invoke('cfg:get'),
  setConfig: (patch) => ipcRenderer.invoke('cfg:set', patch),
  getSprites: () => ipcRenderer.invoke('sprites:get'),
  getCursor: () => ipcRenderer.invoke('pet:cursor'),
  setInteractive: (on) => ipcRenderer.send('pet:interactive', !!on),
  openSpritesFolder: () => ipcRenderer.send('app:openSprites'),
  command: (name) => ipcRenderer.send('app:cmd', name),
  log: (msg) => ipcRenderer.send('app:log', msg),
  smokeResult: (r) => ipcRenderer.send('smoke:result', r),
  onConfig: (cb) => ipcRenderer.on('cfg', (_e, c) => cb(c)),
  onCommand: (cb) => ipcRenderer.on('cmd', (_e, n) => cb(n)),
  onIdle: (cb) => ipcRenderer.on('idle', (_e, s) => cb(s)),
});
