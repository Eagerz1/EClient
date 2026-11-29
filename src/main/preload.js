'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (ch) => (fn) => { const h = (_e, d) => fn(d); ipcRenderer.on(ch, h); return () => ipcRenderer.off(ch, h); };

contextBridge.exposeInMainWorld('eclient', {
  listVersions: () => ipcRenderer.invoke('versions:list'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  launch: (id) => ipcRenderer.invoke('game:launch', id),
  searchModpacks: (opts) => ipcRenderer.invoke('modpacks:search', opts),
  playModpack: (projectId) => ipcRenderer.invoke('modpacks:play', projectId),
  openFolder: (which) => ipcRenderer.invoke('folder:open', which),
  window: (action) => ipcRenderer.send('window', action),
  openExternal: (url) => ipcRenderer.invoke('link:open', url),
  onProgress: on('game:progress'),
  onLog: on('game:log'),
  onStarted: on('game:started'),
  onExit: on('game:exit'),
});
